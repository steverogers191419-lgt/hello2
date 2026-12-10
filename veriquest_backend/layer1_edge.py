import hashlib
import hmac
import math
import os
import re
import secrets
import smtplib
import time
from dataclasses import dataclass
from email.message import EmailMessage
from typing import List, Optional, Tuple

from PIL import Image, ImageOps

from config import Config

Image.MAX_IMAGE_PIXELS = Config.MAX_IMAGE_PIXELS

USN_PATTERN = re.compile(r"^1DS\d{2}[A-Z]{2}\d{3}$", re.IGNORECASE)
EMAIL_PATTERN = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")


class EdgeValidationError(Exception):
    pass


# =============================================================================
# IDENTITY & OTP
# =============================================================================
def _domain_allowed(email: str) -> bool:
    domain = email.rsplit("@", 1)[-1].lower()
    return any(domain == d or domain.endswith("." + d) for d in Config.ALLOWED_EMAIL_DOMAINS)


def normalize_identifier(raw) -> str:
    if not isinstance(raw, str):
        raise EdgeValidationError("Identifier must be text.")
    val = raw.strip()
    if EMAIL_PATTERN.match(val):
        if not _domain_allowed(val):
            raise EdgeValidationError(
                "Please use your college email (" + ", ".join("@" + d for d in Config.ALLOWED_EMAIL_DOMAINS) + ")."
            )
        return val.lower()
    if USN_PATTERN.match(val):
        return val.upper()
    raise EdgeValidationError(
        "Invalid credentials: provide a valid college email or USN (e.g., 1DS25IC017). No ID card upload required."
    )


def delivery_email(identifier: str) -> str:
    if "@" in identifier:
        return identifier
    return Config.USN_EMAIL_TEMPLATE.format(usn=identifier.lower())


def role_for_identifier(identifier: str) -> str:
    key = identifier.lower()
    if key in Config.SECURITY_DESK_IDENTIFIERS:
        return "security_desk"
    if key in Config.STAFF_IDENTIFIERS:
        return "staff"
    return "student"


def generate_user_alias(prefix: str = "User") -> str:
    return f"{prefix} #{secrets.token_hex(2).upper()}"


def _otp_digest(identifier: str, otp_code: str) -> str:
    return hmac.new(Config.PEPPER, f"{identifier}:{otp_code}".encode("utf-8"), hashlib.sha256).hexdigest()


def create_otp(conn, raw_identifier) -> Tuple[str, str]:
    """
    Stores a hashed OTP. Returns (otp_code, email_to_deliver_to).
    Delivery (SMTP) must be done by the caller AFTER the DB session closes.
    """
    identifier = normalize_identifier(raw_identifier)
    now = time.time()

    recent = conn.execute(
        "SELECT COUNT(*) AS c FROM otp_codes WHERE identifier = ? AND created_at >= ?",
        (identifier, now - Config.OTP_REQUEST_WINDOW_SECONDS),
    ).fetchone()["c"]
    if recent >= Config.OTP_MAX_REQUESTS_PER_WINDOW:
        raise EdgeValidationError("Too many OTP requests. Please wait a few minutes and try again.")

    conn.execute("UPDATE otp_codes SET used = 1 WHERE identifier = ? AND used = 0", (identifier,))
    otp_code = f"{secrets.randbelow(900000) + 100000}"
    conn.execute(
        "INSERT INTO otp_codes (identifier, otp_hash, expires_at, created_at, attempts, used) VALUES (?, ?, ?, ?, 0, 0)",
        (identifier, _otp_digest(identifier, otp_code), now + Config.OTP_TTL_SECONDS, now),
    )
    return otp_code, delivery_email(identifier)


def deliver_otp(to_email: str, otp_code: str) -> bool:
    """Returns True only if an email was actually handed to the SMTP server."""
    if not Config.SMTP_HOST:
        return False
    try:
        msg = EmailMessage()
        msg["Subject"] = "VeriQuest Campus Login OTP"
        msg["From"] = Config.SMTP_USER
        msg["To"] = to_email
        msg.set_content(
            f"Your VeriQuest one-time verification code is: {otp_code} "
            f"(valid for {Config.OTP_TTL_SECONDS // 60} minutes). Do not share it."
        )
        with smtplib.SMTP(Config.SMTP_HOST, Config.SMTP_PORT, timeout=8) as server:
            server.starttls()
            server.login(Config.SMTP_USER, Config.SMTP_PASS)
            server.send_message(msg)
        return True
    except Exception:
        return False


def verify_otp_and_get_user(conn, raw_identifier, otp_code) -> Tuple[Optional[dict], Optional[str]]:
    """
    Returns (user, None) on success or (None, error_message) on failure.
    Failure is RETURNED (not raised) so the attempt counter commits.
    Role is derived from server config only.
    """
    identifier = normalize_identifier(raw_identifier)
    clean_otp = (otp_code if isinstance(otp_code, str) else str(otp_code or "")).strip()
    now = time.time()

    row = conn.execute(
        """
        SELECT id, otp_hash, attempts FROM otp_codes
        WHERE identifier = ? AND used = 0 AND expires_at >= ?
        ORDER BY id DESC LIMIT 1
        """,
        (identifier, now),
    ).fetchone()
    if not row:
        return None, "Invalid or expired OTP."

    if row["attempts"] >= Config.OTP_MAX_ATTEMPTS:
        conn.execute("UPDATE otp_codes SET used = 1 WHERE id = ?", (row["id"],))
        return None, "Too many wrong attempts. Request a new OTP."

    if not clean_otp.isascii() or not hmac.compare_digest(row["otp_hash"], _otp_digest(identifier, clean_otp)):
        new_attempts = row["attempts"] + 1
        burned = 1 if new_attempts >= Config.OTP_MAX_ATTEMPTS else 0
        conn.execute("UPDATE otp_codes SET attempts = ?, used = ? WHERE id = ?", (new_attempts, burned, row["id"]))
        return None, "Invalid or expired OTP."

    conn.execute("UPDATE otp_codes SET used = 1 WHERE id = ?", (row["id"],))

    role = role_for_identifier(identifier)
    user = conn.execute("SELECT * FROM users WHERE identifier = ?", (identifier,)).fetchone()
    if not user:
        alias = generate_user_alias("Desk" if role == "security_desk" else "Campus")
        cur = conn.execute(
            "INSERT INTO users (identifier, display_alias, role, karma_points, created_at) VALUES (?, ?, ?, 0, ?)",
            (identifier, alias, role, now),
        )
        user = conn.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone()
    elif user["role"] != role:
        conn.execute("UPDATE users SET role = ? WHERE id = ?", (role, user["id"]))
        user = conn.execute("SELECT * FROM users WHERE id = ?", (user["id"],)).fetchone()

    return dict(user), None


# =============================================================================
# CATEGORY NORMALISATION
# =============================================================================
_CATEGORY_SYNONYMS = {
    "electronic": "electronics", "electronics": "electronics", "phone": "electronics", "gadget": "electronics",
    "wallet": "wallets", "wallets": "wallets",
    "bag": "bags", "bags": "bags", "backpack": "bags",
    "document": "documents", "documents": "documents", "idcard": "documents", "id": "documents", "card": "documents",
    "key": "keys", "keys": "keys",
    "accessory": "accessories", "accessories": "accessories", "watch": "accessories",
}


def normalize_category(raw) -> str:
    if not isinstance(raw, str):
        raise EdgeValidationError("Category must be text.")
    key = re.sub(r"[^a-z]", "", raw.lower())
    slug = _CATEGORY_SYNONYMS.get(key)
    if slug not in Config.CATEGORY_SLUGS:
        raise EdgeValidationError(f"Unknown category. Allowed: {', '.join(Config.CATEGORY_SLUGS)}.")
    return slug


# =============================================================================
# IMAGES: EXIF STRIP, pHASH, DUPLICATE BLOCKING, QUARANTINE
# =============================================================================
_COS = [[math.cos(((2 * x + 1) * u * math.pi) / 64.0) for x in range(32)] for u in range(8)]


def compute_phash_64(img: Image.Image) -> str:
    """64-bit DCT perceptual hash (top-left 8x8 low-frequency block)."""
    gray = img.convert("L").resize((32, 32), Image.Resampling.LANCZOS)
    data = list(gray.getdata())
    rows = [data[r * 32:(r + 1) * 32] for r in range(32)]

    # Separable DCT: transform columns of each row, then rows.
    tmp = [[sum(rows[r][c] * _COS[v][c] for c in range(32)) for v in range(8)] for r in range(32)]
    dct_vals: List[float] = []
    for u in range(8):
        cu = 1.0 / math.sqrt(2.0) if u == 0 else 1.0
        for v in range(8):
            cv = 1.0 / math.sqrt(2.0) if v == 0 else 1.0
            total = sum(tmp[r][v] * _COS[u][r] for r in range(32))
            dct_vals.append(0.25 * cu * cv * total)

    ac_vals = dct_vals[1:]
    median = sorted(ac_vals)[len(ac_vals) // 2]
    bits = "".join("1" if val > median else "0" for val in dct_vals)
    return f"{int(bits, 2):016x}"


def hamming_distance_hex(hex1: str, hex2: str) -> int:
    return bin(int(hex1, 16) ^ int(hex2, 16)).count("1")


def mean_color(img: Image.Image) -> Tuple[int, int, int]:
    r, g, b = img.convert("RGB").resize((1, 1), Image.Resampling.BOX).getpixel((0, 0))
    return int(r), int(g), int(b)


def _color_distance(a: Tuple[int, int, int], b: Tuple[int, int, int]) -> float:
    return math.sqrt(sum((x - y) ** 2 for x, y in zip(a, b)))


def _parse_sig(sig: str) -> Tuple[int, int, int]:
    r, g, b = (int(x) for x in sig.split(","))
    return r, g, b


def _looks_duplicate(h1: str, c1, h2: str, c2) -> bool:
    return (
        hamming_distance_hex(h1, h2) <= Config.PHASH_DUP_THRESHOLD
        and _color_distance(c1, c2) <= Config.COLOR_DUP_THRESHOLD
    )


@dataclass
class ProcessedImage:
    q_name: str
    phash: str
    color_sig: Tuple[int, int, int]
    image: Image.Image


def prepare_quarantine_images(conn, file_storages: list) -> List[ProcessedImage]:
    """
    Validates, EXIF-strips (pixel rebuild) and dedups 3-4 photos IN MEMORY.
    Nothing is written to disk here; call save_quarantine_files() after DB rows exist.
    """
    files = [f for f in (file_storages or []) if f is not None and (getattr(f, "filename", "") or "")]
    if not (Config.MIN_PHOTOS <= len(files) <= Config.MAX_PHOTOS):
        raise EdgeValidationError("Exactly one item photo is required.")

    existing = [
        (r["phash_hex"], _parse_sig(r["color_sig"]))
        for r in conn.execute(
            """
            SELECT ii.phash_hex, ii.color_sig FROM item_images ii
            JOIN items i ON i.id = ii.item_id
            WHERE ii.purged = 0 AND i.fsm_state IN ('REPORTED', 'ALIAS_CHAT', 'DISPUTE_FROZEN')
            """
        ).fetchall()
    ]

    processed: List[ProcessedImage] = []
    for idx, fobj in enumerate(files):
        filename = fobj.filename or ""
        ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
        if ext not in Config.ALLOWED_EXTENSIONS:
            raise EdgeValidationError(f"Unsupported image format at slot {idx + 1}.")

        try:
            raw_img = Image.open(getattr(fobj, "stream", fobj))
            if raw_img.format not in Config.ALLOWED_IMAGE_FORMATS:
                raise EdgeValidationError(f"Unsupported image content at slot {idx + 1}.")
            if raw_img.width * raw_img.height > Config.MAX_IMAGE_PIXELS:
                raise EdgeValidationError(f"Image at slot {idx + 1} is too large.")
            raw_img.load()
            raw_img = ImageOps.exif_transpose(raw_img)
        except EdgeValidationError:
            raise
        except Exception:
            raise EdgeValidationError(f"Corrupted or unreadable image at slot {idx + 1}.")

        # Rebuild pixel buffer => drops EXIF/GPS/serial metadata completely.
        rgb = raw_img.convert("RGB")
        clean = Image.new("RGB", rgb.size)
        clean.paste(rgb)
        clean.thumbnail((1600, 1600))

        phash = compute_phash_64(clean)
        sig = mean_color(clean)

        for prev in processed:
            if _looks_duplicate(phash, sig, prev.phash, prev.color_sig):
                raise EdgeValidationError(
                    f"Photo #{idx + 1} is too similar to another uploaded angle. Capture distinct angles."
                )
        for db_hash, db_sig in existing:
            if _looks_duplicate(phash, sig, db_hash, db_sig):
                raise EdgeValidationError(
                    "Duplicate item image detected: this item has already been reported on campus."
                )

        q_name = f"q_{int(time.time())}_{idx}_{secrets.token_hex(8)}.jpg"
        processed.append(ProcessedImage(q_name=q_name, phash=phash, color_sig=sig, image=clean))

    return processed


def save_quarantine_files(processed: List[ProcessedImage]) -> List[str]:
    """Writes sanitized JPEGs to the NON-public quarantine dir. Returns file names written."""
    os.makedirs(Config.QUARANTINE_DIR, exist_ok=True)
    written: List[str] = []
    try:
        for p in processed:
            path = os.path.join(Config.QUARANTINE_DIR, p.q_name)
            p.image.save(path, format="JPEG", quality=88, optimize=True)
            written.append(p.q_name)
    except Exception:
        delete_quarantine_files(written)
        raise EdgeValidationError("Could not store photos securely. Please try again.")
    return written


def delete_quarantine_files(names: List[str]) -> None:
    """Used to clean up orphan files when the DB transaction fails."""
    for name in names:
        path = os.path.join(Config.QUARANTINE_DIR, name)
        try:
            if os.path.exists(path):
                os.remove(path)
        except OSError:
            pass


def purge_quarantined_images(conn, item_id: int) -> int:
    rows = conn.execute(
        "SELECT id, quarantine_filename FROM item_images WHERE item_id = ? AND purged = 0",
        (item_id,),
    ).fetchall()
    purged_count = 0
    for r in rows:
        path = os.path.join(Config.QUARANTINE_DIR, r["quarantine_filename"])
        try:
            if os.path.exists(path):
                os.remove(path)
        except OSError:
            pass
        conn.execute("UPDATE item_images SET purged = 1 WHERE id = ?", (r["id"],))
        purged_count += 1
    return purged_count


# =============================================================================
# SILENT RADAR ("RING A BELL") BEACONS
# =============================================================================
def _norm_zone(zone: str) -> str:
    return " ".join(re.sub(r"[^a-z0-9 ]", " ", (zone or "").lower()).split())


def zones_match(a: str, b: str) -> bool:
    """'Library' matches 'Library 2nd Floor' (either contains the other)."""
    na, nb = _norm_zone(a), _norm_zone(b)
    if len(na) < 3 or len(nb) < 3:
        return False
    return na == nb or na in nb or nb in na


def register_silent_radar_beacon(
    conn, owner_id: int, category, campus_zone, loss_timestamp=None
) -> dict:
    slug = normalize_category(category)
    zone = " ".join((campus_zone or "").split()) if isinstance(campus_zone, str) else ""
    if len(zone) < 3 or len(zone) > 80:
        raise EdgeValidationError("Campus zone must be 3 to 80 characters.")

    now = time.time()
    try:
        loss_ts = float(loss_timestamp) if loss_timestamp not in (None, "") else now
    except (TypeError, ValueError):
        raise EdgeValidationError("Invalid loss_timestamp.")
    if loss_ts > now + 60:
        raise EdgeValidationError("Loss time cannot be in the future.")

    active = conn.execute(
        """
        SELECT COUNT(*) AS c FROM silent_radar_beacons
        WHERE owner_id = ? AND status = 'ACTIVE' AND expires_at >= ?
        """,
        (owner_id, now),
    ).fetchone()["c"]
    if active >= Config.MAX_ACTIVE_BEACONS_PER_USER:
        raise EdgeValidationError(
            f"You can have at most {Config.MAX_ACTIVE_BEACONS_PER_USER} active radar beacons. Cancel one first."
        )

    payload = f"{owner_id}:{slug}:{_norm_zone(zone)}:{int(loss_ts // 3600)}".encode("utf-8")
    anchor = hmac.new(Config.RADAR_HMAC_SECRET, payload, hashlib.sha256).hexdigest()

    cur = conn.execute(
        """
        INSERT INTO silent_radar_beacons
        (owner_id, category, campus_zone, zone_anchor_hmac, loss_timestamp, created_at, expires_at, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE')
        """,
        (owner_id, slug, zone, anchor, loss_ts, now, now + Config.BEACON_TTL_SECONDS),
    )
    return {
        "beacon_id": cur.lastrowid,
        "category": slug,
        "campus_zone": zone,
        "status": "ACTIVE",
        "expires_at": now + Config.BEACON_TTL_SECONDS,
    }


def list_beacons(conn, owner_id: int) -> List[dict]:
    rows = conn.execute(
        """
        SELECT id, category, campus_zone, status, created_at, expires_at
        FROM silent_radar_beacons WHERE owner_id = ? ORDER BY id DESC
        """,
        (owner_id,),
    ).fetchall()
    return [dict(r) for r in rows]


def cancel_beacon(conn, owner_id: int, beacon_id: int) -> bool:
    cur = conn.execute(
        "UPDATE silent_radar_beacons SET status = 'CANCELLED' WHERE id = ? AND owner_id = ? AND status = 'ACTIVE'",
        (beacon_id, owner_id),
    )
    return cur.rowcount == 1


def find_conflicting_beacon(
    conn, claimant_id: int, category_slug: str, campus_zone: str, item_created_at: float
) -> Optional[int]:
    """
    A beacon counts as a pre-loss conflict only if:
      active + not expired + same category + overlapping zone
      AND it was created BEFORE the listing (so ringing the bell after seeing a listing proves nothing).
    """
    now = time.time()
    rows = conn.execute(
        """
        SELECT id, campus_zone FROM silent_radar_beacons
        WHERE owner_id = ? AND status = 'ACTIVE' AND expires_at >= ?
          AND category = ? AND created_at < ?
        """,
        (claimant_id, now, category_slug, item_created_at),
    ).fetchall()
    for r in rows:
        if zones_match(r["campus_zone"], campus_zone):
            return r["id"]
    return None
