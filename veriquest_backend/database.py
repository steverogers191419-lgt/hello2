import sqlite3
from contextlib import contextmanager

from config import Config


SCHEMA_SQL = """
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    identifier TEXT NOT NULL UNIQUE,
    display_alias TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'student',      -- 'student' | 'staff' | 'security_desk'
    karma_points INTEGER NOT NULL DEFAULT 0,
    created_at REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS otp_codes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    identifier TEXT NOT NULL,
    otp_hash TEXT NOT NULL,
    expires_at REAL NOT NULL,
    created_at REAL NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    used INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_otp_identifier ON otp_codes(identifier, used, expires_at);

CREATE TABLE IF NOT EXISTS silent_radar_beacons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    category TEXT NOT NULL,
    campus_zone TEXT NOT NULL,
    zone_anchor_hmac TEXT NOT NULL,
    loss_timestamp REAL NOT NULL,
    created_at REAL NOT NULL,
    expires_at REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE',     -- 'ACTIVE' | 'MATCHED' | 'CANCELLED'
    FOREIGN KEY (owner_id) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_beacon_owner ON silent_radar_beacons(owner_id, status);

CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    finder_id INTEGER NOT NULL,
    claimant_id INTEGER,
    title TEXT NOT NULL,
    category TEXT NOT NULL,                    -- slug: electronics, wallets, ...
    campus_zone TEXT NOT NULL,
    vague_description TEXT NOT NULL,
    found_date TEXT NOT NULL,                  -- ISO yyyy-mm-dd
    fsm_state TEXT NOT NULL DEFAULT 'REPORTED',-- 'REPORTED' | 'ALIAS_CHAT' | 'CLOSED' | 'DISPUTE_FROZEN'
    finder_alias TEXT NOT NULL,
    owner_alias TEXT,
    policy_bytecode_json TEXT NOT NULL,
    qubo_metrics_json TEXT NOT NULL,
    handover_mode TEXT NOT NULL DEFAULT 'DIRECT',
    finder_confirmed INTEGER NOT NULL DEFAULT 0,
    owner_confirmed INTEGER NOT NULL DEFAULT 0,
    dispute_reason TEXT,
    resolution_note TEXT,
    created_at REAL NOT NULL,
    expires_at REAL NOT NULL,
    closed_at REAL,
    FOREIGN KEY (finder_id) REFERENCES users(id),
    FOREIGN KEY (claimant_id) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_items_state ON items(fsm_state, created_at);
CREATE INDEX IF NOT EXISTS idx_items_finder ON items(finder_id);
CREATE INDEX IF NOT EXISTS idx_items_claimant ON items(claimant_id);

CREATE TABLE IF NOT EXISTS item_images (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL,
    quarantine_filename TEXT NOT NULL,
    phash_hex TEXT NOT NULL,
    color_sig TEXT NOT NULL,                   -- "r,g,b" mean colour (duplicate disambiguation)
    angle_index INTEGER NOT NULL,
    purged INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (item_id) REFERENCES items(id)
);
CREATE INDEX IF NOT EXISTS idx_images_item ON item_images(item_id, purged);

CREATE TABLE IF NOT EXISTS questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL,
    source_type TEXT NOT NULL,                 -- 'SYS_BLIND' | 'USR_CUSTOM'
    question_text TEXT NOT NULL,
    options_json TEXT,
    salt_hex TEXT NOT NULL,
    answer_hash TEXT NOT NULL,
    priority_weight REAL NOT NULL DEFAULT 1.0,
    FOREIGN KEY (item_id) REFERENCES items(id)
);
CREATE INDEX IF NOT EXISTS idx_questions_item ON questions(item_id);

CREATE TRIGGER IF NOT EXISTS prevent_question_update
BEFORE UPDATE ON questions
BEGIN
    SELECT RAISE(ABORT, 'IMMUTABLE_VAULT: Sealed verification questions and hashes cannot be modified');
END;

CREATE TRIGGER IF NOT EXISTS prevent_question_delete
BEFORE DELETE ON questions
BEGIN
    SELECT RAISE(ABORT, 'IMMUTABLE_VAULT: Sealed verification questions cannot be deleted');
END;

CREATE TABLE IF NOT EXISTS challenge_sessions (
    token TEXT PRIMARY KEY,
    item_id INTEGER NOT NULL,
    claimant_id INTEGER NOT NULL,
    question_order_json TEXT NOT NULL,
    issued_at REAL NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (item_id) REFERENCES items(id),
    FOREIGN KEY (claimant_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS claims_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL,
    claimant_id INTEGER NOT NULL,
    success INTEGER NOT NULL,
    answer_vector_hmac TEXT NOT NULL,
    latency_sec REAL NOT NULL,
    anomaly_score REAL NOT NULL,
    attempted_at REAL NOT NULL,
    FOREIGN KEY (item_id) REFERENCES items(id),
    FOREIGN KEY (claimant_id) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_attempts_lookup ON claims_attempts(item_id, claimant_id, success, attempted_at);
CREATE INDEX IF NOT EXISTS idx_attempts_vector ON claims_attempts(item_id, success, answer_vector_hmac);

CREATE TABLE IF NOT EXISTS handover_failures (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    attempted_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_handover_fail ON handover_failures(item_id, user_id, attempted_at);

CREATE TABLE IF NOT EXISTS alias_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id INTEGER NOT NULL,
    sender_id INTEGER NOT NULL,
    sender_alias TEXT NOT NULL,
    sanitized_body TEXT NOT NULL,
    sent_at REAL NOT NULL,
    FOREIGN KEY (item_id) REFERENCES items(id),
    FOREIGN KEY (sender_id) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_chat_item ON alias_messages(item_id, id);

CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    item_id INTEGER,
    event_type TEXT NOT NULL,
    message TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at REAL NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, is_read, id);
"""


def get_connection() -> sqlite3.Connection:
    # isolation_level=None -> autocommit; db_session() controls transactions explicitly.
    conn = sqlite3.connect(Config.DB_PATH, timeout=15.0, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.execute("PRAGMA busy_timeout = 15000;")
    return conn


@contextmanager
def db_session(write: bool = True):
    """
    write=True  -> BEGIN IMMEDIATE (takes the write lock up front; no read-then-write races).
    write=False -> plain deferred BEGIN (read-only snapshot).
    Keep CPU-heavy work (PBKDF2, SMTP, image processing) OUTSIDE write sessions.
    Anything that must persist even when the request fails must be RETURNED, not raised.
    """
    conn = get_connection()
    try:
        conn.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield conn
        conn.execute("COMMIT")
    except BaseException:
        try:
            conn.execute("ROLLBACK")
        except sqlite3.Error:
            pass
        raise
    finally:
        conn.close()


def init_db():
    conn = get_connection()
    try:
        conn.executescript(SCHEMA_SQL)
        conn.execute("PRAGMA journal_mode = WAL;")
    finally:
        conn.close()
