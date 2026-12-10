import json
import sqlite3
import time
from datetime import date, timedelta
from functools import wraps

from flask import Flask, jsonify, request, session
from werkzeug.exceptions import HTTPException

from config import Config
from database import db_session, init_db
from layer1_edge import (
    EdgeValidationError,
    cancel_beacon,
    create_otp,
    deliver_otp,
    generate_user_alias,
    list_beacons,
    normalize_category,
    prepare_quarantine_images,
    register_silent_radar_beacon,
    save_quarantine_files,
    delete_quarantine_files,
    verify_otp_and_get_user,
)
from layer2_compilers import (
    AttributeGrammarMCQSynthesizer,
    ClaimGuardCompiler,
    CompilerError,
    OnePassDFASanitizer,
)
from layer3_qubo import extract_multi_angle_traits, solve_qubo_question_selector
from layer4_crypto_handover import (
    VaultSecurityError,
    confirm_mutual_handover,
    generate_my_handover_credentials,
    get_alias_chat,
    insert_sealed_question,
    issue_claim_challenge,
    normalize_answer,
    post_alias_chat_message,
    prepare_sealed_question,
    resolve_dispute,
    verify_claim_submission,
    withdraw_item,
)

STATUS_LABEL = {
    "REPORTED": "Available",
    "ALIAS_CHAT": "Claim in progress",
    "DISPUTE_FROZEN": "Claim in progress",
    "CLOSED": "Returned",
}
ITEM_COLS = (
    "id, finder_id, claimant_id, title, category, campus_zone, vague_description, found_date, "
    "fsm_state, finder_alias, owner_alias, finder_confirmed, owner_confirmed, created_at, expires_at"
)


# ------------------------------------------------------------------ helpers
def _text(value, label: str, lo: int, hi: int) -> str:
    if not isinstance(value, str):
        raise EdgeValidationError(f"{label} is required.")
    v = " ".join(value.split())
    if len(v) < lo or len(v) > hi:
        raise EdgeValidationError(f"{label} must be {lo} to {hi} characters.")
    return v


def _parse_found_date(raw) -> str:
    today = date.today()
    if raw in (None, ""):
        d = today
    else:
        try:
            d = date.fromisoformat(str(raw).strip()[:10])
        except ValueError:
            raise EdgeValidationError("found_date must be in YYYY-MM-DD format.")
    if d > today + timedelta(days=1):
        raise EdgeValidationError("Found date cannot be in the future.")
    if d < today - timedelta(days=365):
        raise EdgeValidationError("Found date is more than a year old.")
    return d.isoformat()


def _display_date(iso: str) -> str:
    d = date.fromisoformat(iso)
    return f"{d.day} {d.strftime('%B %Y')}"


def _public_item(r) -> dict:
    return {
        "id": r["id"],
        "title": r["title"],
        "categorySlug": r["category"],
        "vagueDescription": r["vague_description"],
        "place": r["campus_zone"],
        "date": r["found_date"],
        "dateDisplay": _display_date(r["found_date"]),
        "status": STATUS_LABEL.get(r["fsm_state"], "Available"),
        "fsmState": r["fsm_state"],
        "finderAlias": r["finder_alias"],
        "createdAt": r["created_at"],
        "expiresAt": r["expires_at"],
    }


def _user_json(u) -> dict:
    return {
        "id": u["id"],
        "identifier": u["identifier"],
        "alias": u["display_alias"],
        "role": u["role"],
        "karmaPoints": u["karma_points"],
    }


def _notif_json(n) -> dict:
    return {
        "id": n["id"],
        "itemId": n["item_id"],
        "eventType": n["event_type"],
        "message": n["message"],
        "isRead": bool(n["is_read"]),
        "createdAt": n["created_at"],
    }


def _like(s: str) -> str:
    return "%" + s.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


def _int_arg(name: str, default: int, lo: int, hi: int) -> int:
    try:
        v = int(request.args.get(name, default))
    except (TypeError, ValueError):
        v = default
    return max(lo, min(hi, v))


def get_payload() -> dict:
    if request.is_json:
        data = request.get_json(silent=True)
        return data if isinstance(data, dict) else {}
    return request.form.to_dict()


def _require_desk(conn):
    row = conn.execute("SELECT role FROM users WHERE id = ?", (session["user_id"],)).fetchone()
    if not row or row["role"] != "security_desk":
        raise VaultSecurityError("Campus Security Desk privileges required.", 403)


def _owner_view(r, role: str) -> dict:
    out = _public_item(r)
    out.update({
        "myRole": role,
        "ownerAlias": r["owner_alias"],
        "claimAttempts": r["attempt_count"],
        "failedAttempts": r["failed_count"],
        "finderConfirmed": bool(r["finder_confirmed"]),
        "ownerConfirmed": bool(r["owner_confirmed"]),
        "canWithdraw": role == "FINDER" and r["fsm_state"] == "REPORTED",
        "chatOpen": r["fsm_state"] == "ALIAS_CHAT",
    })
    return out  # never contains questions or answers


_SUMMARY_SQL = (
    "SELECT i.*, "
    "(SELECT COUNT(*) FROM claims_attempts a WHERE a.item_id = i.id) AS attempt_count, "
    "(SELECT COUNT(*) FROM claims_attempts a WHERE a.item_id = i.id AND a.success = 0) AS failed_count "
    "FROM items i WHERE {where} ORDER BY i.id DESC"
)


def create_app() -> Flask:
    app = Flask(__name__)
    app.secret_key = Config.FLASK_SECRET_KEY
    app.config.update(
        SESSION_COOKIE_HTTPONLY=Config.SESSION_COOKIE_HTTPONLY,
        SESSION_COOKIE_SAMESITE=Config.SESSION_COOKIE_SAMESITE,
        SESSION_COOKIE_SECURE=Config.SESSION_COOKIE_SECURE,
        PERMANENT_SESSION_LIFETIME=timedelta(seconds=Config.SESSION_LIFETIME_SECONDS),
        MAX_CONTENT_LENGTH=Config.MAX_CONTENT_LENGTH,
    )
    init_db()

    # ---------------------------------------------------------- guards
    @app.before_request
    def csrf_guard():
        if request.method in ("POST", "PUT", "PATCH", "DELETE"):
            if request.headers.get("X-VQ-Client") != "web":
                return jsonify({"error": "Missing X-VQ-Client header."}), 403

    @app.after_request
    def security_headers(resp):
        resp.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["X-Frame-Options"] = "DENY"
        resp.headers["Referrer-Policy"] = "no-referrer"
        resp.headers["Cache-Control"] = "no-store"
        return resp

    def login_required(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            if "user_id" not in session:
                return jsonify({"error": "Authentication required. Sign in with your college email or USN OTP."}), 401
            return fn(*args, **kwargs)
        return wrapper

    # ---------------------------------------------------------- errors
    @app.errorhandler(VaultSecurityError)
    def _vault_error(e):
        payload = {"error": e.message, "dispute_frozen": e.frozen}
        payload.update(e.extra)
        return jsonify(payload), e.status_code

    @app.errorhandler(EdgeValidationError)
    def _edge_error(e):
        return jsonify({"error": str(e)}), 400

    @app.errorhandler(CompilerError)
    def _compiler_error(e):
        app.logger.exception("Policy compiler error")
        return jsonify({"error": "Server policy configuration error."}), 500

    @app.errorhandler(sqlite3.OperationalError)
    def _db_busy(e):
        app.logger.exception("Database busy")
        return jsonify({"error": "Server is busy. Please retry in a moment."}), 503

    @app.errorhandler(HTTPException)
    def _http_error(e):
        msg = "Upload too large." if e.code == 413 else (e.description or e.name)
        return jsonify({"error": msg}), e.code

    @app.errorhandler(Exception)
    def _unexpected(e):
        app.logger.exception("Unhandled error")
        return jsonify({"error": "Internal server error."}), 500

    @app.get("/api/health")
    def health():
        return jsonify({"status": "ok", "devMode": Config.DEV_MODE})

    # ================================================================ AUTH
    @app.post("/api/auth/request-otp")
    def request_otp():
        data = get_payload()
        with db_session() as conn:
            otp, email = create_otp(conn, data.get("identifier", ""))
        sent = deliver_otp(email, otp)  # SMTP happens after the DB session is closed
        if not sent and not Config.DEV_MODE:
            return jsonify({"error": "Could not send the OTP email. Please try again later."}), 502
        resp = {"status": "OTP_SENT", "message": "6-digit OTP issued to your college email.", "emailSent": sent}
        if Config.DEV_MODE:
            resp["dev_otp_preview"] = otp
        return jsonify(resp)

    @app.post("/api/auth/verify-otp")
    def verify_otp():
        data = get_payload()
        with db_session() as conn:
            user, err = verify_otp_and_get_user(conn, data.get("identifier", ""), data.get("otp", ""))
        if err:
            return jsonify({"error": err}), 401  # attempt counter was committed
        session.clear()
        session["user_id"] = user["id"]
        session.permanent = True
        return jsonify({"status": "AUTHENTICATED", "user": _user_json(user)})

    @app.post("/api/auth/logout")
    def logout():
        session.clear()
        return jsonify({"status": "LOGGED_OUT"})

    @app.get("/api/me")
    @login_required
    def me():
        with db_session(write=False) as conn:
            user = conn.execute("SELECT * FROM users WHERE id = ?", (session["user_id"],)).fetchone()
            if not user:
                session.clear()
                return jsonify({"error": "Authentication required."}), 401
            notifs = conn.execute(
                "SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 30", (user["id"],)
            ).fetchall()
            unread = conn.execute(
                "SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0", (user["id"],)
            ).fetchone()["c"]
        return jsonify({"user": _user_json(user), "unreadCount": unread,
                        "notifications": [_notif_json(n) for n in notifs]})

    @app.post("/api/notifications/read")
    @login_required
    def mark_notifications_read():
        data = get_payload()
        with db_session() as conn:
            if data.get("all") in (True, "true", "1", 1):
                conn.execute("UPDATE notifications SET is_read = 1 WHERE user_id = ?", (session["user_id"],))
            else:
                ids = data.get("ids")
                if not isinstance(ids, list):
                    raise EdgeValidationError("Provide 'ids' as a list or set 'all' to true.")
                for nid in ids[:200]:
                    if isinstance(nid, int) and not isinstance(nid, bool):
                        conn.execute("UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?",
                                     (nid, session["user_id"]))
        return jsonify({"status": "OK"})

    # ======================================================= SILENT RADAR
    @app.post("/api/radar/ring")
    @login_required
    def ring_silent_radar():
        data = get_payload()
        with db_session() as conn:
            beacon = register_silent_radar_beacon(
                conn, session["user_id"], data.get("category", ""),
                data.get("campus_zone") or data.get("place") or "", data.get("loss_timestamp"),
            )
        return jsonify({"status": "BEACON_ACTIVE", "beacon": beacon}), 201

    @app.get("/api/radar")
    @login_required
    def my_beacons():
        with db_session(write=False) as conn:
            return jsonify({"beacons": list_beacons(conn, session["user_id"])})

    @app.post("/api/radar/<int:beacon_id>/cancel")
    @login_required
    def cancel_my_beacon(beacon_id: int):
        with db_session() as conn:
            ok = cancel_beacon(conn, session["user_id"], beacon_id)
        if not ok:
            return jsonify({"error": "Active beacon not found."}), 404
        return jsonify({"status": "CANCELLED", "beacon_id": beacon_id})

    # ========================================================= REPORT ITEM
    @app.post("/api/items/report")
    @login_required
    def report_found_item():
        form = request.form
        title = _text(form.get("title"), "Title", 3, 80)
        category = normalize_category(form.get("category", ""))
        place_raw = _text(form.get("place") or form.get("campus_zone"), "Place", 3, 80)
        vague_raw = _text(form.get("vague_description"), "Description", 10, Config.MAX_TEXT_LEN)
        found_date = _parse_found_date(form.get("found_date"))

        tap_xy = None
        if form.get("defect_x") not in (None, "") and form.get("defect_y") not in (None, ""):
            try:
                tx, ty = float(form["defect_x"]), float(form["defect_y"])
            except ValueError:
                raise EdgeValidationError("Invalid Tap-the-Mark coordinates.")
            if not (0.0 <= tx <= 1.0 and 0.0 <= ty <= 1.0):
                raise EdgeValidationError("Tap-the-Mark coordinates must be between 0 and 1.")
            tap_xy = (tx, ty)

        lo, hi = Config.MIN_FINDER_CUSTOM_QUESTIONS, Config.MAX_FINDER_CUSTOM_QUESTIONS
        try:
            parsed = json.loads(form.get("custom_questions") or "[]")
        except ValueError:
            raise EdgeValidationError("custom_questions must be valid JSON.")
        if not isinstance(parsed, list) or not (lo <= len(parsed) <= hi):
            raise EdgeValidationError(f"Provide {lo} to {hi} private question/answer pairs.")
        seen, custom_pairs = set(), []
        for cq in parsed:
            if not isinstance(cq, dict):
                raise EdgeValidationError("Each custom question must be an object with 'question' and 'answer'.")
            q, a = cq.get("question"), cq.get("answer")
            if not isinstance(q, str) or isinstance(a, bool) or not isinstance(a, (str, int, float)):
                raise EdgeValidationError("Every custom question must include both question and answer.")
            key = normalize_answer(q)
            if not key or key in seen:
                raise EdgeValidationError("Private questions must be non-empty and unique.")
            seen.add(key)
            custom_pairs.append((q, a))

        photos = request.files.getlist("photos")
        max_per_day = int(getattr(Config, "MAX_REPORTS_PER_DAY", 10))

        # --- Stage 1: read-only checks + in-memory image processing -------------
        with db_session(write=False) as conn:
            recent = conn.execute(
                "SELECT COUNT(*) AS c FROM items WHERE finder_id = ? AND created_at >= ?",
                (session["user_id"], time.time() - 86400),
            ).fetchone()["c"]
            if recent >= max_per_day:
                raise VaultSecurityError("Daily report limit reached. Please try again tomorrow.", 429)
            processed = prepare_quarantine_images(conn, photos)

        # --- Stage 2: CPU work with NO DB lock (traits, QUBO, PBKDF2 seals) ------
        policy = ClaimGuardCompiler.compile_for_category(category)
        candidates = extract_multi_angle_traits([p.image for p in processed], defect_tap_xy=tap_xy)
        selected, qubo_metrics = solve_qubo_question_selector(
            candidates, target_k=policy["k"], sensor_floor=policy["sensor_floor"]
        )
        sealed = []
        for rank, trait in enumerate(selected):
            q_text, options = AttributeGrammarMCQSynthesizer.synthesize_mcq(trait.trait_key, trait.value)
            sealed.append(prepare_sealed_question("SYS_BLIND", q_text, trait.value, options, round(1.0 / (rank + 1), 3)))
        for q, a in custom_pairs:
            sealed.append(prepare_sealed_question("USR_CUSTOM", q, a, None, 0.5))

        safe_title = OnePassDFASanitizer.sanitize(title)
        safe_zone = OnePassDFASanitizer.sanitize(place_raw)
        safe_vague = OnePassDFASanitizer.sanitize(vague_raw)

        # --- Stage 3: write files, then one atomic DB transaction ---------------
        written = save_quarantine_files(processed)
        try:
            with db_session() as conn:
                now = time.time()
                cur = conn.execute(
                    """
                    INSERT INTO items
                    (finder_id, title, category, campus_zone, vague_description, found_date, fsm_state,
                     finder_alias, policy_bytecode_json, qubo_metrics_json, created_at, expires_at)
                    VALUES (?, ?, ?, ?, ?, ?, 'REPORTED', ?, ?, ?, ?, ?)
                    """,
                    (session["user_id"], safe_title, category, safe_zone, safe_vague, found_date,
                     generate_user_alias("Finder"), json.dumps(policy), json.dumps(qubo_metrics),
                     now, now + policy["expiry_seconds"]),
                )
                item_id = cur.lastrowid
                for idx, p in enumerate(processed):
                    conn.execute(
                        """
                        INSERT INTO item_images (item_id, quarantine_filename, phash_hex, color_sig, angle_index, purged)
                        VALUES (?, ?, ?, ?, ?, 0)
                        """,
                        (item_id, p.q_name, p.phash, ",".join(str(c) for c in p.color_sig), idx),
                    )
                for s in sealed:
                    insert_sealed_question(conn, item_id, s)
                row = conn.execute(f"SELECT {ITEM_COLS} FROM items WHERE id = ?", (item_id,)).fetchone()
                public = _public_item(row)
        except BaseException:
            delete_quarantine_files(written)
            raise

        return jsonify({
            "status": "PUBLISHED",
            "item": public,
            "photosPublic": False,
            "security_summary": {
                "blind_system_questions_sealed": len(selected),
                "finder_custom_questions_sealed": len(custom_pairs),
                "finder_can_view_blind_questions": False,
                "qubo_solve_time_ms": qubo_metrics["solve_time_ms"],
            },
        }), 201

    # ======================================================== PUBLIC FEED
    @app.get("/api/items")
    def list_public_items():
        q = (request.args.get("q") or "").strip().lower()[:80]
        place = (request.args.get("place") or request.args.get("zone") or "").strip().lower()[:80]
        cat_raw = (request.args.get("category") or "").strip()

        sql = f"SELECT {ITEM_COLS} FROM items WHERE fsm_state = 'REPORTED' AND expires_at >= ?"
        params: list = [time.time()]
        if cat_raw:
            try:
                slug = normalize_category(cat_raw)
                sql += " AND category = ?"
                params.append(slug)
            except EdgeValidationError:  # unknown value ("all", typos) -> behave like All
                pass
        if place:
            sql += " AND LOWER(campus_zone) LIKE ? ESCAPE '\\'"
            params.append(_like(place))
        if q:
            sql += (" AND (LOWER(title) LIKE ? ESCAPE '\\' OR LOWER(vague_description) LIKE ? ESCAPE '\\'"
                    " OR LOWER(campus_zone) LIKE ? ESCAPE '\\' OR category LIKE ? ESCAPE '\\')")
            params.extend([_like(q)] * 4)
        sql += " ORDER BY id DESC LIMIT ? OFFSET ?"
        params.extend([_int_arg("limit", 100, 1, 200), _int_arg("offset", 0, 0, 100000)])

        with db_session(write=False) as conn:
            rows = conn.execute(sql, params).fetchall()
        return jsonify({"count": len(rows), "items": [_public_item(r) for r in rows]})

    @app.get("/api/categories")
    def category_counts():
        with db_session(write=False) as conn:
            rows = conn.execute(
                "SELECT category, COUNT(*) AS c FROM items WHERE fsm_state = 'REPORTED' AND expires_at >= ? "
                "GROUP BY category", (time.time(),)
            ).fetchall()
        counts = {s: 0 for s in Config.CATEGORY_SLUGS}
        for r in rows:
            if r["category"] in counts:
                counts[r["category"]] = r["c"]
        return jsonify({"categories": [{"slug": s, "count": counts[s]} for s in Config.CATEGORY_SLUGS]})

    @app.get("/api/items/<int:item_id>")
    def item_detail(item_id: int):
        uid = session.get("user_id")
        with db_session(write=False) as conn:
            r = conn.execute(f"SELECT {ITEM_COLS} FROM items WHERE id = ?", (item_id,)).fetchone()
        if not r:
            raise VaultSecurityError("Item not found.", 404)
        out = _public_item(r)
        out["viewer"] = {
            "loggedIn": uid is not None,
            "isFinder": uid is not None and uid == r["finder_id"],
            "isClaimant": uid is not None and uid == r["claimant_id"],
        }
        out["canClaim"] = (r["fsm_state"] == "REPORTED" and r["expires_at"] >= time.time()
                           and uid != r["finder_id"])
        return jsonify(out)

    # ===================================================== MY DASHBOARD
    @app.get("/api/my/items")
    @login_required
    def my_reported_items():
        with db_session(write=False) as conn:
            rows = conn.execute(_SUMMARY_SQL.format(where="i.finder_id = ?"), (session["user_id"],)).fetchall()
        return jsonify({"items": [_owner_view(r, "FINDER") for r in rows]})

    @app.get("/api/my/claims")
    @login_required
    def my_claims():
        with db_session(write=False) as conn:
            rows = conn.execute(_SUMMARY_SQL.format(where="i.claimant_id = ?"), (session["user_id"],)).fetchall()
        return jsonify({"items": [_owner_view(r, "OWNER") for r in rows]})

    @app.post("/api/items/<int:item_id>/withdraw")
    @login_required
    def withdraw(item_id: int):
        with db_session() as conn:
            return jsonify(withdraw_item(conn, item_id, session["user_id"]))

    # ============================================== CLAIM / VERIFY (L4)
    @app.post("/api/items/<int:item_id>/challenge/start")
    @login_required
    def start_claim_challenge(item_id: int):
        with db_session() as conn:
            return jsonify(issue_claim_challenge(conn, item_id, session["user_id"]))

    @app.post("/api/items/<int:item_id>/challenge/verify")
    @login_required
    def submit_claim_challenge(item_id: int):
        data = get_payload()
        answers = data.get("answers") or {}
        if isinstance(answers, str):
            try:
                answers = json.loads(answers)
            except ValueError:
                raise EdgeValidationError("answers must be valid JSON.")
        if not isinstance(answers, dict):
            raise EdgeValidationError("answers must be an object of question_id -> answer.")
        status, payload = verify_claim_submission(item_id, session["user_id"], data.get("challenge_token", ""), answers)
        return jsonify(payload), status

    # ======================================================= ALIAS CHAT
    @app.get("/api/items/<int:item_id>/chat")
    @login_required
    def read_alias_chat(item_id: int):
        with db_session(write=False) as conn:
            return jsonify(get_alias_chat(conn, item_id, session["user_id"], _int_arg("after", 0, 0, 2**31)))

    @app.post("/api/items/<int:item_id>/chat")
    @login_required
    def send_alias_chat(item_id: int):
        data = get_payload()
        with db_session() as conn:
            msg = post_alias_chat_message(conn, item_id, session["user_id"], data.get("message", ""))
        return jsonify(msg), 201

    # ===================================================== QR HANDOVER
    @app.get("/api/items/<int:item_id>/handover/token")
    @login_required
    def get_handover_token(item_id: int):
        with db_session(write=False) as conn:
            return jsonify(generate_my_handover_credentials(conn, item_id, session["user_id"]))

    @app.post("/api/items/<int:item_id>/handover/confirm")
    @login_required
    def confirm_handover(item_id: int):
        data = get_payload()
        with db_session() as conn:  # wrong-code failures are RETURNED so they commit (brute-force lock)
            status, payload = confirm_mutual_handover(
                conn, item_id, session["user_id"], data.get("peer_code", ""), data.get("handover_mode", "DIRECT")
            )
        return jsonify(payload), status

    # =========================================== CAMPUS SECURITY DESK
    @app.get("/api/security-desk/disputes")
    @login_required
    def list_frozen_disputes():
        with db_session(write=False) as conn:
            _require_desk(conn)
            rows = conn.execute(
                f"SELECT {ITEM_COLS}, dispute_reason FROM items WHERE fsm_state = 'DISPUTE_FROZEN' ORDER BY id DESC"
            ).fetchall()
            out = []
            for r in rows:
                attempts = conn.execute(
                    """
                    SELECT ca.attempted_at, ca.success, ca.anomaly_score, ca.latency_sec, u.display_alias
                    FROM claims_attempts ca JOIN users u ON u.id = ca.claimant_id
                    WHERE ca.item_id = ? ORDER BY ca.id DESC LIMIT 20
                    """,
                    (r["id"],),
                ).fetchall()
                d = _public_item(r)
                d["disputeReason"] = r["dispute_reason"]
                d["attempts"] = [
                    {"at": a["attempted_at"], "success": bool(a["success"]), "anomalyScore": a["anomaly_score"],
                     "latencySec": round(a["latency_sec"], 2), "claimantAlias": a["display_alias"]}
                    for a in attempts
                ]
                out.append(d)
        return jsonify({"disputes": out})

    @app.post("/api/security-desk/disputes/<int:item_id>/resolve")
    @login_required
    def resolve_frozen_dispute(item_id: int):
        data = get_payload()
        with db_session() as conn:
            _require_desk(conn)
            result = resolve_dispute(conn, item_id, session["user_id"], data.get("target_state"), data.get("note"))
        return jsonify(result)

    return app


if __name__ == "__main__":
    application = create_app()
    application.run(host="127.0.0.1", port=5000, debug=False)
