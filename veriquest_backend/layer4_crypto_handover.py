import hashlib
import hmac
import json
import math
import random
import re
import secrets
import time
import unicodedata
from typing import Dict, List, Optional, Tuple

from config import Config
from database import db_session
from layer1_edge import (
    find_conflicting_beacon,
    generate_user_alias,
    purge_quarantined_images,
    zones_match,
)
from layer2_compilers import CompilerError, OnePassDFASanitizer, ProtocolFSM
from layer3_qubo import compute_bot_anomaly_score

MAX_CHAT_LEN = 600
CHAT_MAX_PER_MINUTE = 20


class VaultSecurityError(Exception):
    def __init__(self, message: str, status_code: int = 400, frozen: bool = False, extra: Optional[dict] = None):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.frozen = frozen
        self.extra = extra or {}


def _assert_transition(current: str, nxt: str):
    try:
        ProtocolFSM.assert_transition(current, nxt)
    except CompilerError as exc:
        raise VaultSecurityError(str(exc), 409)


def _notify(conn, user_id: int, item_id: Optional[int], event_type: str, message: str):
    conn.execute(
        "INSERT INTO notifications (user_id, item_id, event_type, message, created_at) VALUES (?, ?, ?, ?, ?)",
        (user_id, item_id, event_type, message, time.time()),
    )


# ==============================================================================
# ANSWER NORMALISATION & SEALED HASHES
# ==============================================================================
_STRIP_CHARS = str.maketrans("", "", ",₹$€£")


def normalize_answer(raw) -> str:
    """Lower-case, NFKC, collapse spaces; '2,500' / '₹2500' / 'Rs. 2500' all normalise to '2500'."""
    if raw is None:
        s = ""
    elif isinstance(raw, str):
        s = raw
    else:
        s = str(raw)
    s = unicodedata.normalize("NFKC", s).translate(_STRIP_CHARS).lower().strip()
    s = re.sub(r"^(?:rs\.?|inr)(?=\s|\d)\s*", "", s)
    s = " ".join(s.split())
    return s.strip(" .!?;:'\"")


def derive_salted_peppered_hash(answer, salt_hex: str) -> str:
    """PBKDF2-HMAC-SHA256 (600k iterations), per-question 128-bit salt + off-DB pepper."""
    norm = normalize_answer(answer)[: Config.MAX_TEXT_LEN].encode("utf-8")
    material = norm + b"||" + Config.PEPPER
    return hashlib.pbkdf2_hmac(
        "sha256", material, bytes.fromhex(salt_hex), Config.PBKDF2_ITERATIONS, dklen=Config.PBKDF2_DKLEN
    ).hex()


def prepare_sealed_question(
    source_type: str,
    question_text: str,
    plain_answer,
    options: Optional[List[str]] = None,
    priority_weight: float = 1.0,
) -> dict:
    """CPU-heavy step (PBKDF2). Call this BEFORE opening a write DB session."""
    if source_type not in ("SYS_BLIND", "USR_CUSTOM"):
        raise VaultSecurityError("Invalid question source.", 400)
    if not isinstance(question_text, str) or not isinstance(plain_answer, (str, int, float)):
        raise VaultSecurityError("Every custom question must include both question and answer.", 400)

    q = question_text if source_type == "SYS_BLIND" else OnePassDFASanitizer.sanitize(question_text)
    q = q.strip()
    if not q or not normalize_answer(plain_answer):
        raise VaultSecurityError("Every custom question must include both question and answer.", 400)
    if len(q) > Config.MAX_TEXT_LEN or len(normalize_answer(plain_answer)) > Config.MAX_TEXT_LEN:
        raise VaultSecurityError(f"Questions and answers must be at most {Config.MAX_TEXT_LEN} characters.", 400)

    salt_hex = secrets.token_hex(16)
    return {
        "source_type": source_type,
        "question_text": q,
        "options_json": json.dumps(options) if options else None,
        "salt_hex": salt_hex,
        "answer_hash": derive_salted_peppered_hash(plain_answer, salt_hex),
        "priority_weight": priority_weight,
    }


def insert_sealed_question(conn, item_id: int, sealed: dict) -> int:
    cur = conn.execute(
        """
        INSERT INTO questions
        (item_id, source_type, question_text, options_json, salt_hex, answer_hash, priority_weight)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (
            item_id, sealed["source_type"], sealed["question_text"], sealed["options_json"],
            sealed["salt_hex"], sealed["answer_hash"], sealed["priority_weight"],
        ),
    )
    return cur.lastrowid


def seal_question_record(
    conn, item_id: int, source_type: str, question_text: str, plain_answer,
    options: Optional[List[str]] = None, priority_weight: float = 1.0,
) -> int:
    """Convenience wrapper (hashes inside the caller's session; fine for tests, not for hot paths)."""
    return insert_sealed_question(
        conn, item_id, prepare_sealed_question(source_type, question_text, plain_answer, options, priority_weight)
    )


# ==============================================================================
# POLICY / LOCKOUT HELPERS
# ==============================================================================
def _policy_for_item(item) -> dict:
    try:
        p = json.loads(item["policy_bytecode_json"])
    except (TypeError, ValueError, KeyError):
        p = {}
    return {
        "max_attempts": int(p.get("max_attempts", Config.MAX_FAILED_ATTEMPTS)),
        "lock_seconds": int(p.get("lock_seconds", Config.LOCKOUT_SECONDS)),
    }


def _recent_failures(conn, item, claimant_id: int) -> List[float]:
    pol = _policy_for_item(item)
    rows = conn.execute(
        """
        SELECT attempted_at FROM claims_attempts
        WHERE item_id = ? AND claimant_id = ? AND success = 0 AND attempted_at >= ?
        ORDER BY attempted_at DESC
        """,
        (item["id"], claimant_id, time.time() - pol["lock_seconds"]),
    ).fetchall()
    return [r["attempted_at"] for r in rows]


def _enforce_lockout_guard(conn, item, claimant_id: int):
    pol = _policy_for_item(item)
    fails = _recent_failures(conn, item, claimant_id)
    if len(fails) >= pol["max_attempts"]:
        # Lock lifts when the max-th most recent failure leaves the window.
        retry_after = int(fails[pol["max_attempts"] - 1] + pol["lock_seconds"] - time.time())
        retry_after = max(1, retry_after)
        raise VaultSecurityError(
            f"Too many failed attempts. Claims locked for {max(1, math.ceil(retry_after / 60))} minute(s).",
            status_code=429,
            extra={"locked": True, "attempts_remaining": 0, "retry_after_seconds": retry_after},
        )


def _attempts_remaining(conn, item, claimant_id: int) -> int:
    pol = _policy_for_item(item)
    return max(0, pol["max_attempts"] - len(_recent_failures(conn, item, claimant_id)))


# ==============================================================================
# CLAIM CHALLENGE (needs a write session: inserts a session row)
# ==============================================================================
def issue_claim_challenge(conn, item_id: int, claimant_id: int) -> dict:
    item = conn.execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone()
    if not item:
        raise VaultSecurityError("Item not found.", 404)
    if item["finder_id"] == claimant_id:
        raise VaultSecurityError("Finders cannot claim or view verification questions for their own listing.", 403)
    if item["fsm_state"] != "REPORTED":
        raise VaultSecurityError(f"Claims are closed for this item (current state: {item['fsm_state']}).", 409)
    if item["expires_at"] < time.time():
        raise VaultSecurityError("This listing has expired.", 410)

    _enforce_lockout_guard(conn, item, claimant_id)

    q_sql = "SELECT id, question_text, options_json FROM questions WHERE item_id = ?"
    if not bool(getattr(Config, "REQUIRE_BLIND_QUESTIONS", False)):
        q_sql += " AND source_type = 'USR_CUSTOM'"
    q_rows = conn.execute(q_sql, (item_id,)).fetchall()
    if not q_rows:
        raise VaultSecurityError("Corrupted item vault: no questions configured.", 500)

    # Source type (blind vs custom) is deliberately NOT exposed to the claimant.
    q_list = [
        {
            "question_id": r["id"],
            "question_text": r["question_text"],
            "question_type": "MCQ" if r["options_json"] else "TEXT",
            "options": json.loads(r["options_json"]) if r["options_json"] else [],
        }
        for r in q_rows
    ]
    random.SystemRandom().shuffle(q_list)

    now = time.time()
    conn.execute(
        "UPDATE challenge_sessions SET used = 1 WHERE item_id = ? AND claimant_id = ? AND used = 0",
        (item_id, claimant_id),
    )
    token = secrets.token_urlsafe(24)
    conn.execute(
        """
        INSERT INTO challenge_sessions (token, item_id, claimant_id, question_order_json, issued_at, used)
        VALUES (?, ?, ?, ?, ?, 0)
        """,
        (token, item_id, claimant_id, json.dumps([q["question_id"] for q in q_list]), now),
    )

    pol = _policy_for_item(item)
    return {
        "challenge_token": token,
        "item_id": item_id,
        "total_questions": len(q_list),
        "questions": q_list,
        "max_attempts": pol["max_attempts"],
        "attempts_remaining": _attempts_remaining(conn, item, claimant_id),
        "min_seconds_before_submit": Config.MIN_CHALLENGE_LATENCY_SEC,
        "expires_in_seconds": Config.CHALLENGE_TTL_SECONDS,
    }


def _clean_answers(submitted) -> Dict[str, str]:
    if not isinstance(submitted, dict):
        return {}
    out: Dict[str, str] = {}
    for k, v in submitted.items():
        if v is None:
            val = ""
        elif isinstance(v, (str, int, float)):
            val = str(v)
        else:
            val = ""
        out[str(k)] = val[: Config.MAX_TEXT_LEN]
    return out


def verify_claim_submission(
    item_id: int, claimant_id: int, challenge_token, submitted_answers
) -> Tuple[int, dict]:
    """
    Returns (http_status, payload). Expected failures are RETURNED (not raised) so the attempt
    log, lockout counter and any DISPUTE_FROZEN update are really committed.
    Opens its own DB sessions so the slow PBKDF2 work runs with NO database lock held.
    Raises VaultSecurityError only for problems that need nothing persisted.
    """
    token = challenge_token if isinstance(challenge_token, str) else ""
    answers = _clean_answers(submitted_answers)

    # ---- Stage 1: read-only validation --------------------------------------
    with db_session(write=False) as conn:
        now = time.time()
        item_row = conn.execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone()
        if not item_row:
            raise VaultSecurityError("Item not found.", 404)
        item = dict(item_row)
        if item["finder_id"] == claimant_id:
            raise VaultSecurityError("Finders cannot claim their own item.", 403)
        if item["fsm_state"] != "REPORTED":
            raise VaultSecurityError(f"Item is unavailable for claims ({item['fsm_state']}).", 409)
        if item["expires_at"] < now:
            raise VaultSecurityError("This listing has expired.", 410)

        _enforce_lockout_guard(conn, item, claimant_id)

        sess = conn.execute(
            """
            SELECT issued_at FROM challenge_sessions
            WHERE token = ? AND item_id = ? AND claimant_id = ? AND used = 0
            """,
            (token, item_id, claimant_id),
        ).fetchone()
        if not sess:
            raise VaultSecurityError("Invalid or already-used challenge session. Request a fresh challenge.", 400)
        latency = now - sess["issued_at"]
        if latency > Config.CHALLENGE_TTL_SECONDS:
            raise VaultSecurityError("Challenge expired. Request a fresh challenge.", 400)
        if latency < Config.MIN_CHALLENGE_LATENCY_SEC:
            raise VaultSecurityError("Automated submission rejected by bot-latency guard.", 429)

        v_sql = "SELECT id, source_type, salt_hex, answer_hash FROM questions WHERE item_id = ?"
        if not bool(getattr(Config, "REQUIRE_BLIND_QUESTIONS", False)):
            v_sql += " AND source_type = 'USR_CUSTOM'"
        v_sql += " ORDER BY id ASC"
        q_rows = [dict(r) for r in conn.execute(v_sql, (item_id,)).fetchall()]
        if not q_rows:
            raise VaultSecurityError("Corrupted item vault: no questions configured.", 500)

    # ---- Stage 2: CPU-heavy hashing, no DB lock held -------------------------
    custom_ok = True
    blind_misses = 0
    parts: List[str] = []
    for q in q_rows:                                   # always checks ALL questions (no early exit)
        qid = str(q["id"])
        ans = answers.get(qid, "")
        parts.append(f"{qid}:{normalize_answer(ans)}")
        ok = hmac.compare_digest(derive_salted_peppered_hash(ans, q["salt_hex"]), q["answer_hash"])
        if not ok:
            if q["source_type"] == "USR_CUSTOM":
                custom_ok = False
            else:
                blind_misses += 1
    tolerance = int(getattr(Config, "BLIND_MISS_TOLERANCE", 0))
    passed = custom_ok and blind_misses <= tolerance
    non_trivial = all(not p.endswith(":") for p in parts)

    vector_hmac = hmac.new(Config.PEPPER, "|".join(parts).encode("utf-8"), hashlib.sha256).hexdigest()
    anomaly = compute_bot_anomaly_score(latency, list(answers.values()))

    # ---- Stage 3: atomic write session ---------------------------------------
    with db_session(write=True) as conn:
        now = time.time()
        row = conn.execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone()
        if not row or row["fsm_state"] != "REPORTED":
            return 409, {"error": "Item is no longer available for claims.", "dispute_frozen": False}
        item = dict(row)

        try:
            _enforce_lockout_guard(conn, item, claimant_id)
        except VaultSecurityError as exc:
            return exc.status_code, {"error": exc.message, "dispute_frozen": False, **exc.extra}

        consumed = conn.execute(
            "UPDATE challenge_sessions SET used = 1 WHERE token = ? AND used = 0", (token,)
        ).rowcount
        if consumed != 1:
            return 400, {"error": "Invalid or already-used challenge session. Request a fresh challenge.",
                         "dispute_frozen": False}

        if passed:
            owner_alias = generate_user_alias("Owner")
            won = conn.execute(
                """
                UPDATE items SET fsm_state = 'ALIAS_CHAT', claimant_id = ?, owner_alias = ?
                WHERE id = ? AND fsm_state = 'REPORTED'
                """,
                (claimant_id, owner_alias, item_id),
            ).rowcount
            if won != 1:   # someone else verified first
                return 409, {"error": "Another claimant was verified first.", "dispute_frozen": False}

            conn.execute(
                """
                INSERT INTO claims_attempts
                (item_id, claimant_id, success, answer_vector_hmac, latency_sec, anomaly_score, attempted_at)
                VALUES (?, ?, 1, ?, ?, ?, ?)
                """,
                (item_id, claimant_id, vector_hmac, latency, anomaly, now),
            )
            for b in conn.execute(
                "SELECT id, campus_zone FROM silent_radar_beacons WHERE owner_id = ? AND status = 'ACTIVE' AND category = ?",
                (claimant_id, item["category"]),
            ).fetchall():
                if zones_match(b["campus_zone"], item["campus_zone"]):
                    conn.execute("UPDATE silent_radar_beacons SET status = 'MATCHED' WHERE id = ?", (b["id"],))

            _notify(conn, item["finder_id"], item_id, "CLAIM_VERIFIED",
                    f"Ownership verified by {owner_alias}! Anonymous Alias Chat and Mutual QR Handover are now active.")
            return 200, {
                "verified": True,
                "fsm_state": "ALIAS_CHAT",
                "finder_alias": item["finder_alias"],
                "owner_alias": owner_alias,
                "message": "All verification answers matched. Anonymous Alias Chat is unlocked.",
            }

        # ---- Failed attempt (persisted because we RETURN) ---------------------
        conn.execute(
            """
            INSERT INTO claims_attempts
            (item_id, claimant_id, success, answer_vector_hmac, latency_sec, anomaly_score, attempted_at)
            VALUES (?, ?, 0, ?, ?, ?, ?)
            """,
            (item_id, claimant_id, vector_hmac, latency, anomaly, now),
        )

        colluders = conn.execute(
            """
            SELECT COUNT(DISTINCT claimant_id) AS cnt FROM claims_attempts
            WHERE item_id = ? AND success = 0 AND answer_vector_hmac = ?
            """,
            (item_id, vector_hmac),
        ).fetchone()["cnt"]
        radar_id = find_conflicting_beacon(conn, claimant_id, item["category"], item["campus_zone"], item["created_at"])

        if (non_trivial and colluders >= 2) or radar_id is not None:
            _assert_transition("REPORTED", "DISPUTE_FROZEN")
            reason = (
                "Silent Radar pre-loss beacon conflicted with failed claim verification (possible poisoned listing)."
                if radar_id is not None
                else "Multiple distinct accounts submitted identical failed answer vectors (collusion probing detected)."
            )
            froze = conn.execute(
                "UPDATE items SET fsm_state = 'DISPUTE_FROZEN', dispute_reason = ? WHERE id = ? AND fsm_state = 'REPORTED'",
                (reason, item_id),
            ).rowcount
            if froze == 1:
                if radar_id is not None:
                    conn.execute("UPDATE silent_radar_beacons SET status = 'MATCHED' WHERE id = ?", (radar_id,))
                for du in conn.execute("SELECT id FROM users WHERE role = 'security_desk'").fetchall():
                    _notify(conn, du["id"], item_id, "DISPUTE_FROZEN",
                            f"Item #{item_id} frozen for security review: {reason}")
                _notify(conn, item["finder_id"], item_id, "DISPUTE_FROZEN",
                        f"Item #{item_id} was paused for routine Campus Security Desk verification. "
                        "Good-Samaritan Safe Harbor active.")
            return 423, {
                "error": "Verification anomaly detected: listing has been frozen and routed to the Campus Security Desk.",
                "dispute_frozen": True,
            }

        remaining = _attempts_remaining(conn, item, claimant_id)
        lock_min = _policy_for_item(item)["lock_seconds"] // 60
        return 401, {
            "error": (
                "Verification failed: one or more answers did not match. "
                f"{remaining} attempt(s) remaining before {lock_min}-minute lockout."
                if remaining > 0
                else f"Verification failed. Claims are now locked for {lock_min} minutes."
            ),
            "dispute_frozen": False,
            "attempts_remaining": remaining,
            "locked": remaining == 0,
        }


# ==============================================================================
# MASKED ALIAS CHAT
# ==============================================================================
def post_alias_chat_message(conn, item_id: int, sender_id: int, raw_body) -> dict:
    item = conn.execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone()
    if not item:
        raise VaultSecurityError("Item not found.", 404)
    if item["fsm_state"] != "ALIAS_CHAT":
        raise VaultSecurityError("Alias chat is only available after ownership verification.", 403)
    if sender_id not in (item["finder_id"], item["claimant_id"]):
        raise VaultSecurityError("Access denied: you are not a participant in this handover.", 403)
    if not isinstance(raw_body, str):
        raise VaultSecurityError("Message must be text.", 400)
    if len(raw_body) > MAX_CHAT_LEN:
        raise VaultSecurityError(f"Message is too long (max {MAX_CHAT_LEN} characters).", 400)

    sanitized = OnePassDFASanitizer.sanitize(raw_body).strip()
    if not sanitized:
        raise VaultSecurityError("Message cannot be empty.", 400)

    now = time.time()
    recent = conn.execute(
        "SELECT COUNT(*) AS c FROM alias_messages WHERE sender_id = ? AND sent_at >= ?", (sender_id, now - 60)
    ).fetchone()["c"]
    if recent >= CHAT_MAX_PER_MINUTE:
        raise VaultSecurityError("You are sending messages too quickly. Please slow down.", 429)

    sender_alias = item["finder_alias"] if sender_id == item["finder_id"] else item["owner_alias"]
    cur = conn.execute(
        "INSERT INTO alias_messages (item_id, sender_id, sender_alias, sanitized_body, sent_at) VALUES (?, ?, ?, ?, ?)",
        (item_id, sender_id, sender_alias, sanitized, now),
    )
    return {"message_id": cur.lastrowid, "sender_alias": sender_alias, "body": sanitized, "sent_at": now}


def get_alias_chat(conn, item_id: int, user_id: int, after_id: int = 0) -> dict:
    item = conn.execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone()
    if not item:
        raise VaultSecurityError("Item not found.", 404)
    if user_id not in (item["finder_id"], item["claimant_id"]):
        raise VaultSecurityError("Unauthorized chat access.", 403)
    msgs = conn.execute(
        """
        SELECT id, sender_id, sender_alias, sanitized_body, sent_at FROM alias_messages
        WHERE item_id = ? AND id > ? ORDER BY id ASC
        """,
        (item_id, max(0, int(after_id))),
    ).fetchall()
    return {
        "item_id": item_id,
        "fsm_state": item["fsm_state"],
        "my_role": "FINDER" if user_id == item["finder_id"] else "OWNER",
        "finder_alias": item["finder_alias"],
        "owner_alias": item["owner_alias"],
        "finder_confirmed": bool(item["finder_confirmed"]),
        "owner_confirmed": bool(item["owner_confirmed"]),
        "messages": [
            {"id": m["id"], "sender_alias": m["sender_alias"], "body": m["sanitized_body"],
             "sent_at": m["sent_at"], "mine": m["sender_id"] == user_id}
            for m in msgs
        ],
    }


# ==============================================================================
# 120-SECOND MUTUAL HMAC QR + 6-DIGIT OFFLINE TOTP HANDOVER
# ==============================================================================
def _compute_handover_tokens(item_id: int, role: str, user_id: int, window: int) -> Tuple[str, str]:
    msg = f"{item_id}:{role}:{user_id}:{window}".encode("utf-8")
    digest = hmac.new(Config.QR_HMAC_SECRET, msg, hashlib.sha256).hexdigest()
    qr_token = f"VQ1.{item_id}.{role}.{window}.{digest[:32]}"
    offline_totp = f"{int(digest[:8], 16) % 1_000_000:06d}"
    return qr_token, offline_totp


def generate_my_handover_credentials(conn, item_id: int, user_id: int) -> dict:
    item = conn.execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone()
    if not item:
        raise VaultSecurityError("Item not found.", 404)
    if user_id == item["finder_id"]:
        role = "FINDER"
    elif user_id == item["claimant_id"]:
        role = "OWNER"
    else:
        raise VaultSecurityError("Unauthorized participant.", 403)
    if item["fsm_state"] != "ALIAS_CHAT":
        raise VaultSecurityError("Handover tokens are active only in ALIAS_CHAT state.", 409)

    now = time.time()
    window = int(now) // Config.QR_WINDOW_SECONDS
    qr_token, offline_totp = _compute_handover_tokens(item_id, role, user_id, window)
    return {
        "item_id": item_id,
        "role": role,
        "qr_payload": qr_token,
        "offline_totp": offline_totp,
        "expires_in_seconds": Config.QR_WINDOW_SECONDS - (int(now) % Config.QR_WINDOW_SECONDS),
    }


def _karma_for_close(conn, finder_id: int, mode: str, now: float) -> int:
    base = Config.KARMA_DROPBOX_RELAY if mode == "DROP_BOX" else Config.KARMA_PER_RETURN
    cap = int(getattr(Config, "KARMA_DAILY_CAP", 3))
    recent = conn.execute(
        "SELECT COUNT(*) AS c FROM items WHERE finder_id = ? AND fsm_state = 'CLOSED' AND closed_at >= ?",
        (finder_id, now - 86400),
    ).fetchone()["c"]
    return base if recent < cap else 0


def confirm_mutual_handover(
    conn, item_id: int, user_id: int, peer_code, handover_mode: str = "DIRECT"
) -> Tuple[int, dict]:
    """Returns (http_status, payload); wrong-code failures are logged and COMMITTED (brute-force lock)."""
    item = conn.execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone()
    if not item:
        raise VaultSecurityError("Item not found.", 404)

    if user_id == item["finder_id"]:
        my_role, peer_role, peer_id = "FINDER", "OWNER", item["claimant_id"]
    elif user_id == item["claimant_id"]:
        my_role, peer_role, peer_id = "OWNER", "FINDER", item["finder_id"]
    else:
        raise VaultSecurityError("Unauthorized participant.", 403)
    if item["fsm_state"] != "ALIAS_CHAT":
        raise VaultSecurityError(f"Cannot confirm handover in state {item['fsm_state']}.", 409)

    already = item["finder_confirmed"] if my_role == "FINDER" else item["owner_confirmed"]
    if already:
        return 200, {"fsm_state": "ALIAS_CHAT", "mutual_verified": False,
                     "finder_confirmed": bool(item["finder_confirmed"]),
                     "owner_confirmed": bool(item["owner_confirmed"]),
                     "message": f"{my_role} confirmation already recorded. Waiting for peer."}

    now = time.time()
    fails = conn.execute(
        "SELECT COUNT(*) AS c FROM handover_failures WHERE item_id = ? AND user_id = ? AND attempted_at >= ?",
        (item_id, user_id, now - Config.HANDOVER_LOCK_SECONDS),
    ).fetchone()["c"]
    if fails >= Config.HANDOVER_MAX_FAILED:
        raise VaultSecurityError(
            "Too many wrong handover codes. Try again in a few minutes.", 429, extra={"locked": True}
        )

    clean_code = peer_code.strip() if isinstance(peer_code, str) else ""
    curr_win = int(now) // Config.QR_WINDOW_SECONDS
    valid = False
    if clean_code and clean_code.isascii() and len(clean_code) <= 80:
        code_b = clean_code.encode("ascii")
        for w in (curr_win, curr_win - 1):          # 1-window clock-drift grace
            exp_qr, exp_totp = _compute_handover_tokens(item_id, peer_role, peer_id, w)
            ok_qr = hmac.compare_digest(code_b, exp_qr.encode("ascii"))
            ok_totp = hmac.compare_digest(code_b, exp_totp.encode("ascii"))
            if ok_qr or ok_totp:
                valid = True
    if not valid:
        conn.execute(
            "INSERT INTO handover_failures (item_id, user_id, attempted_at) VALUES (?, ?, ?)",
            (item_id, user_id, now),
        )
        left = max(0, Config.HANDOVER_MAX_FAILED - fails - 1)
        return 401, {"error": "Invalid or expired peer QR code / 6-digit offline TOTP.", "attempts_remaining": left}

    mode = "DROP_BOX" if (my_role == "FINDER" and handover_mode == "DROP_BOX") else None
    if my_role == "FINDER":
        conn.execute(
            "UPDATE items SET finder_confirmed = 1, handover_mode = COALESCE(?, handover_mode) WHERE id = ?",
            (mode, item_id),
        )
    else:
        conn.execute("UPDATE items SET owner_confirmed = 1 WHERE id = ?", (item_id,))

    updated = conn.execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone()
    if updated["finder_confirmed"] == 1 and updated["owner_confirmed"] == 1:
        _assert_transition(updated["fsm_state"], "CLOSED")
        karma = _karma_for_close(conn, updated["finder_id"], updated["handover_mode"], now)
        closed = conn.execute(
            "UPDATE items SET fsm_state = 'CLOSED', closed_at = ? WHERE id = ? AND fsm_state = 'ALIAS_CHAT'",
            (now, item_id),
        ).rowcount
        if closed != 1:
            return 409, {"error": "Handover was already completed."}
        if karma:
            conn.execute("UPDATE users SET karma_points = karma_points + ? WHERE id = ?", (karma, updated["finder_id"]))
        purged = purge_quarantined_images(conn, item_id)
        _notify(conn, updated["finder_id"], item_id, "ITEM_CLOSED",
                f"Handover complete! +{karma} Campus Karma awarded and {purged} quarantined photos purged.")
        if updated["claimant_id"]:
            _notify(conn, updated["claimant_id"], item_id, "ITEM_CLOSED",
                    "Handover complete. Your item has been marked as returned.")
        return 200, {"fsm_state": "CLOSED", "mutual_verified": True, "karma_awarded": karma, "photos_purged": purged}

    return 200, {
        "fsm_state": "ALIAS_CHAT",
        "mutual_verified": False,
        "finder_confirmed": bool(updated["finder_confirmed"]),
        "owner_confirmed": bool(updated["owner_confirmed"]),
        "message": f"{my_role} confirmation recorded. Waiting for peer scan & confirmation.",
    }


# ==============================================================================
# FINDER WITHDRAW & SECURITY-DESK DISPUTE RESOLUTION
# ==============================================================================
def withdraw_item(conn, item_id: int, finder_id: int) -> dict:
    item = conn.execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone()
    if not item:
        raise VaultSecurityError("Item not found.", 404)
    if item["finder_id"] != finder_id:
        raise VaultSecurityError("Only the finder can withdraw this listing.", 403)
    if item["fsm_state"] != "REPORTED":
        raise VaultSecurityError("Only listings that are still open can be withdrawn.", 409)
    _assert_transition("REPORTED", "CLOSED")
    changed = conn.execute(
        "UPDATE items SET fsm_state = 'CLOSED', closed_at = ?, resolution_note = 'WITHDRAWN_BY_FINDER' "
        "WHERE id = ? AND fsm_state = 'REPORTED'",
        (time.time(), item_id),
    ).rowcount
    if changed != 1:
        raise VaultSecurityError("Listing changed state; please refresh.", 409)
    purged = purge_quarantined_images(conn, item_id)
    return {"item_id": item_id, "fsm_state": "CLOSED", "photos_purged": purged}


def resolve_dispute(conn, item_id: int, desk_user_id: int, target_state, note=None) -> dict:
    if target_state not in ("REPORTED", "CLOSED"):
        raise VaultSecurityError("target_state must be REPORTED (unfreeze) or CLOSED.", 400)
    item = conn.execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone()
    if not item:
        raise VaultSecurityError("Item not found.", 404)
    if item["fsm_state"] != "DISPUTE_FROZEN":
        raise VaultSecurityError("Only frozen items can be resolved.", 409)
    _assert_transition("DISPUTE_FROZEN", target_state)

    clean_note = (note.strip()[: Config.MAX_TEXT_LEN] if isinstance(note, str) else "") or None
    now = time.time()
    changed = conn.execute(
        """
        UPDATE items SET fsm_state = ?, closed_at = ?, resolution_note = ?
        WHERE id = ? AND fsm_state = 'DISPUTE_FROZEN'
        """,
        (target_state, now if target_state == "CLOSED" else None, clean_note, item_id),
    ).rowcount
    if changed != 1:
        raise VaultSecurityError("Item state changed; please refresh.", 409)

    purged = purge_quarantined_images(conn, item_id) if target_state == "CLOSED" else 0
    _notify(conn, item["finder_id"], item_id, "DISPUTE_RESOLVED",
            "Security Desk reopened your listing." if target_state == "REPORTED"
            else "Security Desk closed this listing after review.")
    return {"item_id": item_id, "fsm_state": target_state, "photos_purged": purged}
