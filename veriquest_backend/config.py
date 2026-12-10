import json
import os
import secrets

BASE_DIR = os.path.abspath(os.path.dirname(__file__))

_SECRET_NAMES = {
    "FLASK": "VERIQUEST_FLASK_SECRET",
    "PEPPER": "VERIQUEST_PEPPER",
    "QR": "VERIQUEST_QR_SECRET",
    "RADAR": "VERIQUEST_RADAR_SECRET",
}


def _load_secrets() -> dict:
    """
    Order: environment variable -> .vq_secrets.json -> generate once and persist.
    Secrets are never hard-coded in source. Add .vq_secrets.json to .gitignore.
    """
    path = os.environ.get("VERIQUEST_SECRETS_FILE", os.path.join(BASE_DIR, ".vq_secrets.json"))
    stored: dict = {}
    if os.path.exists(path):
        try:
            with open(path, "r", encoding="utf-8") as fh:
                stored = json.load(fh)
        except (OSError, ValueError):
            stored = {}

    changed = False
    result = {}
    for key, env_name in _SECRET_NAMES.items():
        val = os.environ.get(env_name) or stored.get(key)
        if not val:
            val = secrets.token_hex(32)
            stored[key] = val
            changed = True
        result[key] = val

    if changed:
        try:
            fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump(stored, fh)
        except OSError:
            pass  # Secrets then live only for this process (answers sealed now will not verify after restart)
    return result


def _env_set(name: str, default: str = "") -> set:
    return {x.strip().lower() for x in os.environ.get(name, default).split(",") if x.strip()}


_S = _load_secrets()


class Config:
    # ---- Mode -------------------------------------------------------------
    # DEV_MODE=1 returns the OTP in the API response (no SMTP needed for demos).
    # Set VERIQUEST_DEV=0 in production.
    DEV_MODE = os.environ.get("VERIQUEST_DEV", "1") == "1"

    # ---- Secrets (off-DB) -------------------------------------------------
    FLASK_SECRET_KEY = _S["FLASK"]
    PEPPER = _S["PEPPER"].encode("utf-8")
    QR_HMAC_SECRET = _S["QR"].encode("utf-8")
    RADAR_HMAC_SECRET = _S["RADAR"].encode("utf-8")

    # ---- Flask session / upload hardening --------------------------------
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = "Lax"
    SESSION_COOKIE_SECURE = not DEV_MODE
    SESSION_LIFETIME_SECONDS = 8 * 3600
    MAX_CONTENT_LENGTH = 16 * 1024 * 1024  # 16 MB per request
    MAX_IMAGE_PIXELS = 24_000_000

    # ---- Storage ----------------------------------------------------------
    BASE_DIR = BASE_DIR
    DB_PATH = os.environ.get("VERIQUEST_DB_PATH", os.path.join(BASE_DIR, "veriquest.db"))
    QUARANTINE_DIR = os.environ.get(
        "VERIQUEST_QUARANTINE_DIR", os.path.join(BASE_DIR, "quarantine_uploads")
    )

    # ---- Identity ---------------------------------------------------------
    ALLOWED_EMAIL_DOMAINS = tuple(sorted(_env_set("VERIQUEST_ALLOWED_DOMAINS", "dsce.edu.in")))
    # Where a USN's OTP is mailed. ASSUMPTION: adjust to your college's real format.
    USN_EMAIL_TEMPLATE = os.environ.get("VERIQUEST_USN_EMAIL_TEMPLATE", "{usn}@dsce.edu.in")
    # Roles come ONLY from server config, never from the client.
    SECURITY_DESK_IDENTIFIERS = _env_set("VERIQUEST_DESK_IDS")
    STAFF_IDENTIFIERS = _env_set("VERIQUEST_STAFF_IDS")

    # ---- OTP --------------------------------------------------------------
    OTP_TTL_SECONDS = 300
    OTP_MAX_ATTEMPTS = 5
    OTP_MAX_REQUESTS_PER_WINDOW = 3
    OTP_REQUEST_WINDOW_SECONDS = 600

    # ---- Crypto & anti-brute-force ---------------------------------------
    PBKDF2_ITERATIONS = 600_000
    PBKDF2_DKLEN = 32
    MAX_FAILED_ATTEMPTS = 3
    LOCKOUT_SECONDS = 15 * 60
    MIN_CHALLENGE_LATENCY_SEC = 2.0
    CHALLENGE_TTL_SECONDS = 15 * 60  # a challenge must be answered within 15 min

    # ---- Photos & questions ----------------------------------------------
    MIN_PHOTOS = 1
    MAX_PHOTOS = 1
    ALLOWED_EXTENSIONS = {"png", "jpg", "jpeg", "webp"}
    ALLOWED_IMAGE_FORMATS = {"JPEG", "PNG", "WEBP"}
    PHASH_DUP_THRESHOLD = 4        # max Hamming distance to call two hashes similar
    COLOR_DUP_THRESHOLD = 30.0     # max mean-RGB distance to call two images similar
    MIN_FINDER_CUSTOM_QUESTIONS = 2
    MAX_FINDER_CUSTOM_QUESTIONS = 5
    MAX_TEXT_LEN = 300
    # Claimant sees ALL questions, but only the finder's own questions decide the result.
    REQUIRE_BLIND_QUESTIONS = True
    BLIND_MISS_TOLERANCE = 99  # photo-question mistakes never block a claim

    CATEGORY_SLUGS = ("electronics", "wallets", "bags", "documents", "keys", "accessories")

    # ---- Handover & karma -------------------------------------------------
    QR_WINDOW_SECONDS = 120
    HANDOVER_MAX_FAILED = 5
    HANDOVER_LOCK_SECONDS = 10 * 60
    KARMA_PER_RETURN = 50
    KARMA_DROPBOX_RELAY = 30

    # ---- Silent Radar -----------------------------------------------------
    BEACON_TTL_SECONDS = 72 * 3600
    MAX_ACTIVE_BEACONS_PER_USER = 3

    # ---- Optional SMTP ----------------------------------------------------
    SMTP_HOST = os.environ.get("SMTP_HOST", "")
    SMTP_PORT = int(os.environ.get("SMTP_PORT", "587"))
    SMTP_USER = os.environ.get("SMTP_USER", "")
    SMTP_PASS = os.environ.get("SMTP_PASS", "")
