import random
import re
from dataclasses import dataclass, field
from functools import lru_cache
from typing import Dict, List, Tuple

from config import Config


class CompilerError(Exception):
    pass


# ==============================================================================
# 1. ONE-PASS TOKEN SANITIZER
#    Tokenizes once (O(n)); every token is checked with constant-size lookups
#    (plus a bounded look-ahead of at most 4 tokens for split phone numbers).
# ==============================================================================
class OnePassDFASanitizer:
    SPAM_WORDS = {"whatsapp", "telegram", "insta", "instagram", "snapchat", "paytm", "gpay", "phonepe"}
    SPAM_PAIRS = {"dm me", "call me", "text me", "msg me", "message me"}
    UPI_HANDLES = {"okaxis", "okicici", "oksbi", "okhdfcbank", "ybl", "ibl", "axl", "paytm", "upi"}
    TLDS = {"com", "in", "org", "net", "io", "co", "xyz", "me", "ly", "edu", "gov", "app", "dev"}

    _TOKEN_RE = re.compile(r"\s+|\S+")
    _STRIP = ".,!?;:\"'()[]{}<>"

    @classmethod
    def sanitize(cls, text) -> str:
        if not text or not isinstance(text, str):
            return ""

        parts = cls._TOKEN_RE.findall(text)
        n = len(parts)
        out: List[str] = []
        i = 0

        while i < n:
            tok = parts[i]
            if tok.isspace():
                out.append(tok)
                i += 1
                continue

            low = tok.lower().strip(cls._STRIP)

            # Phone numbers (also split like "98765 43210" or "+91 98765 43210")
            if cls._digit_ish(low):
                end = cls._phone_group_end(parts, i)
                if end is not None:
                    out.append("[PHONE_BLOCKED]")
                    i = end + 1
                    continue

            if cls._is_url_or_domain(low):
                out.append("[LINK_BLOCKED]")
            elif cls._is_upi_or_email(low):
                out.append("[UPI_BLOCKED]")
            elif low.startswith("@") and len(low) > 2:
                out.append("[CONTACT_BLOCKED]")
            elif low in cls.SPAM_WORDS:
                out.append("[CONTACT_BLOCKED]")
            else:
                # Two-word spam phrases ("dm me", "call me")
                j = i + 1
                while j < n and parts[j].isspace():
                    j += 1
                if j < n:
                    nxt = parts[j].lower().strip(cls._STRIP)
                    if f"{low} {nxt}" in cls.SPAM_PAIRS:
                        out.append("[CONTACT_BLOCKED]")
                        i = j + 1
                        continue
                out.append(tok)
            i += 1

        return "".join(out)

    @classmethod
    def _is_url_or_domain(cls, low: str) -> bool:
        if low.startswith(("http://", "https://", "www.")):
            return True
        if "@" in low or "." not in low:
            return False
        host = low.split("/")[0]
        parts = host.split(".")
        return len(parts) >= 2 and parts[-1] in cls.TLDS and len(parts[-2]) >= 2

    @classmethod
    def _is_upi_or_email(cls, low: str) -> bool:
        if "@" not in low:
            return False
        user_part, _, domain_part = low.partition("@")
        if not user_part or not domain_part:
            return False
        if domain_part in cls.UPI_HANDLES:
            return True
        return "." in domain_part  # emails are blocked too

    @staticmethod
    def _digit_ish(low: str) -> bool:
        return bool(low) and any(c.isdigit() for c in low) and all(c.isdigit() or c in "+-()" for c in low)

    @staticmethod
    def _valid_phone(d: str) -> bool:
        if len(d) == 10 and d[0] in "6789":
            return True
        if len(d) == 11 and d[0] == "0" and d[1] in "6789":
            return True
        if len(d) == 12 and d.startswith("91") and d[2] in "6789":
            return True
        return False

    @classmethod
    def _phone_group_end(cls, parts: List[str], start: int):
        digits = ""
        used = 0
        j = start
        while j < len(parts) and used < 4:
            if parts[j].isspace():
                j += 1
                continue
            low = parts[j].lower().strip(cls._STRIP)
            if not cls._digit_ish(low):
                return None
            digits += "".join(c for c in low if c.isdigit())
            used += 1
            if cls._valid_phone(digits):
                return j
            if len(digits) > 12:
                return None
            j += 1
        return None


# ==============================================================================
# 2. CLAIMGUARD POLICY DSL  (Lexer -> recursive-descent parser -> AST -> validator)
# ==============================================================================
def _policy_block(name: str, questions: int, entropy: float, expiry: int) -> str:
    return f"""
POLICY {name} {{
    questions: {questions};
    min_entropy: {entropy};
    sensor_floor: 4;
    max_attempts: 3;
    lock_minutes: 15;
    expiry_days: {expiry};
}}
"""


DEFAULT_CLAIMGUARD_DSL = "".join(
    [
        _policy_block("Electronics", 5, 1.8, 30),
        _policy_block("Wallets", 5, 1.8, 30),
        _policy_block("Bags", 4, 1.6, 30),
        _policy_block("Documents", 4, 1.6, 21),
        _policy_block("Keys", 4, 1.6, 30),
        _policy_block("Accessories", 4, 1.6, 30),
        _policy_block("Default", 4, 1.6, 30),
    ]
)


@dataclass
class Token:
    kind: str
    value: str
    line: int


@dataclass
class PolicyASTNode:
    category: str
    rules: Dict[str, float] = field(default_factory=dict)


class ClaimGuardCompiler:
    TOKEN_SPEC = [
        ("POLICY", r"\bPOLICY\b"),
        ("IDENT", r"[A-Za-z_][A-Za-z0-9_]*"),
        ("NUMBER", r"\d+(?:\.\d+)?"),
        ("LBRACE", r"\{"),
        ("RBRACE", r"\}"),
        ("COLON", r":"),
        ("SEMI", r";"),
        ("SKIP", r"[ \t\r]+"),
        ("NEWLINE", r"\n"),
        ("MISMATCH", r"."),
    ]
    MASTER_RE = re.compile("|".join(f"(?P<{name}>{pattern})" for name, pattern in TOKEN_SPEC))

    @classmethod
    def lex(cls, source: str) -> List[Token]:
        tokens: List[Token] = []
        line = 1
        for m in cls.MASTER_RE.finditer(source):
            kind = m.lastgroup
            val = m.group()
            if kind == "NEWLINE":
                line += 1
            elif kind == "SKIP":
                continue
            elif kind == "MISMATCH":
                raise CompilerError(f"Lexer error at line {line}: unexpected character '{val}'")
            else:
                tokens.append(Token(kind, val, line))
        tokens.append(Token("EOF", "", line))
        return tokens

    @classmethod
    def parse(cls, tokens: List[Token]) -> List[PolicyASTNode]:
        pos = 0

        def peek() -> Token:
            return tokens[pos]

        def consume(expected_kind: str) -> Token:
            nonlocal pos
            tok = tokens[pos]
            if tok.kind != expected_kind:
                raise CompilerError(
                    f"Parser error at line {tok.line}: expected {expected_kind}, got {tok.kind} ('{tok.value}')"
                )
            pos += 1
            return tok

        policies: List[PolicyASTNode] = []
        while peek().kind != "EOF":
            consume("POLICY")
            cat_tok = consume("IDENT")
            consume("LBRACE")
            rules: Dict[str, float] = {}
            while peek().kind != "RBRACE":
                key_tok = consume("IDENT")
                consume("COLON")
                num_tok = consume("NUMBER")
                consume("SEMI")
                rules[key_tok.value] = float(num_tok.value)
            consume("RBRACE")
            policies.append(PolicyASTNode(category=cat_tok.value, rules=rules))
        return policies

    @classmethod
    def validate_and_emit(cls, ast_nodes: List[PolicyASTNode]) -> Dict[str, dict]:
        table: Dict[str, dict] = {}
        required = {"questions", "min_entropy", "sensor_floor", "max_attempts", "lock_minutes", "expiry_days"}

        for node in ast_nodes:
            missing = required - set(node.rules.keys())
            if missing:
                raise CompilerError(f"Policy '{node.category}' missing required fields: {sorted(missing)}")

            k = int(node.rules["questions"])
            k_sys = int(node.rules["sensor_floor"])
            min_h = float(node.rules["min_entropy"])
            max_att = int(node.rules["max_attempts"])
            lock_min = int(node.rules["lock_minutes"])
            exp_days = int(node.rules["expiry_days"])

            if k < 4 or k > 5:
                raise CompilerError(f"Policy '{node.category}' rejected: blind question count k={k} must be 4 or 5.")
            if k_sys < 4 or k_sys > k:
                raise CompilerError(f"Policy '{node.category}' rejected: sensor_floor={k_sys} must be >= 4 and <= k.")
            if min_h <= 0:
                raise CompilerError(f"Policy '{node.category}' rejected: min_entropy must be positive.")
            if max_att < 1 or max_att > 5 or lock_min < 5:
                raise CompilerError(f"Policy '{node.category}' rejected: weak brute-force lockout parameters.")
            if exp_days < 1 or exp_days > 365:
                raise CompilerError(f"Policy '{node.category}' rejected: expiry_days must be 1..365.")

            table[node.category.lower()] = {
                "category": node.category,
                "k": k,
                "min_entropy": min_h,
                "sensor_floor": k_sys,
                "max_attempts": max_att,
                "lock_seconds": lock_min * 60,
                "expiry_seconds": exp_days * 86400,
            }
        if "default" not in table:
            raise CompilerError("Policy table must define a 'Default' policy.")
        return table

    @classmethod
    @lru_cache(maxsize=8)
    def _compile_table(cls, dsl_source: str) -> Tuple[Tuple[str, Tuple[Tuple[str, float], ...]], ...]:
        # Cached (immutable) so we never re-lex the same DSL per request.
        table = cls.validate_and_emit(cls.parse(cls.lex(dsl_source)))
        return tuple((key, tuple(sorted(val.items()))) for key, val in table.items())

    @classmethod
    def compile_for_category(cls, category: str, dsl_source: str = DEFAULT_CLAIMGUARD_DSL) -> dict:
        frozen = {key: dict(items) for key, items in cls._compile_table(dsl_source)}
        key = re.sub(r"[^a-z0-9]", "", (category or "").lower())
        chosen = frozen.get(key, frozen["default"])
        return dict(chosen)


# ==============================================================================
# 3. PROTOCOL FINITE STATE MACHINE
# ==============================================================================
class ProtocolFSM:
    TRANSITIONS = {
        "REPORTED": {"ALIAS_CHAT", "DISPUTE_FROZEN", "CLOSED"},   # CLOSED = finder withdraw
        "ALIAS_CHAT": {"CLOSED"},
        "DISPUTE_FROZEN": {"REPORTED", "CLOSED"},                 # desk: unfreeze or close
        "CLOSED": set(),
    }

    @classmethod
    def assert_transition(cls, current_state: str, next_state: str):
        allowed = cls.TRANSITIONS.get(current_state, set())
        if next_state not in allowed:
            raise CompilerError(
                f"Protocol FSM violation: illegal state transition {current_state} -> {next_state}"
            )


# ==============================================================================
# 4. ATTRIBUTE-GRAMMAR MCQ SYNTHESIZER (no LLM, no hallucination)
# ==============================================================================
_COLOR_POOL = [
    "Matte Black", "Jet Black", "Charcoal Grey", "Silver Grey", "Pearl White", "Ivory White",
    "Navy Blue", "Sky Blue", "Crimson Red", "Maroon", "Forest Green", "Olive Green",
    "Mustard Yellow", "Bright Orange", "Tan Brown", "Royal Purple", "Metallic Gold",
]


class AttributeGrammarMCQSynthesizer:
    # Colour questions share ONE pool containing every colour the extractor can emit,
    # so the correct answer can never be spotted as "the option missing from the pool".
    DECOY_POOLS = {
        "primary_color": _COLOR_POOL,
        "secondary_color": _COLOR_POOL,
        "surface_finish": [
            "Glossy / Reflective", "Matte / Textured", "Brushed Metallic",
            "Woven Fabric / Canvas", "Smooth Leatherette", "Rubberised / Soft-Touch",
        ],
        "defect_zone": [
            "Top-Left Corner", "Top-Right Corner", "Center Body",
            "Bottom-Left Edge", "Bottom-Right Corner", "No Visible Scratch / Clean",
        ],
        "form_aspect": [
            "Compact Square / Palm-Sized", "Slim Rectangular / Bar-Shaped",
            "Wide Landscape / Folio", "Cylindrical / Bottle-Profile",
            "Flat Card-Shaped / Thin", "Round / Disc-Shaped",
        ],
        "edge_detail": [
            "Printed Text / Sticker Emblem", "Plain Unmarked Surface",
            "Heavy Stitching / Seams", "Port / Zipper Cutout Detail",
            "Visible Logo / Brand Mark", "Strap / Keychain Attached",
        ],
    }

    QUESTION_TEMPLATES = {
        "primary_color": "What is the dominant exterior color of the item?",
        "secondary_color": "Which secondary accent, trim, or border shade appears on the item?",
        "surface_finish": "How would you best describe the outer material finish of the item?",
        "defect_zone": "Where is the most noticeable scratch, scuff, or wear mark located?",
        "form_aspect": "Which physical proportions best match the item across angles?",
        "edge_detail": "Which distinguishing surface detail is visible upon close inspection?",
    }

    NUM_OPTIONS = 5  # 1 correct + 4 decoys => 1/5 blind-guess chance per question

    @classmethod
    def synthesize_mcq(cls, trait_key: str, correct_value: str, seed_token: str = "") -> Tuple[str, List[str]]:
        question = cls.QUESTION_TEMPLATES.get(
            trait_key, f"Which detail accurately matches the item's {trait_key.replace('_', ' ')}?"
        )
        pool = [opt for opt in cls.DECOY_POOLS.get(trait_key, []) if opt.lower() != correct_value.lower()]
        # SystemRandom: decoys/order are unpredictable, so the answer cannot be recomputed from public values.
        rng = random.SystemRandom()
        decoys = rng.sample(pool, min(cls.NUM_OPTIONS - 1, len(pool)))
        options = [correct_value] + decoys
        rng.shuffle(options)
        return question, options
