import io
import json
import os
import sqlite3
import tempfile
import time
import unittest

# ---- isolate EVERYTHING before config is imported ---------------------------
_TMP = tempfile.mkdtemp(prefix="veriquest_test_")
os.environ["VERIQUEST_SECRETS_FILE"] = os.path.join(_TMP, "secrets.json")
os.environ["VERIQUEST_DEV"] = "1"
os.environ["VERIQUEST_DESK_IDS"] = "desk@dsce.edu.in"

from PIL import Image  # noqa: E402
from config import Config  # noqa: E402

Config.DB_PATH = os.path.join(_TMP, "test_vq.db")
Config.QUARANTINE_DIR = os.path.join(_TMP, "quarantine")
Config.MIN_CHALLENGE_LATENCY_SEC = 0.05
Config.PBKDF2_ITERATIONS = 2000  # speed only; production value stays 600_000
Config.REQUIRE_BLIND_QUESTIONS = True  # existing tests cover legacy (all questions) mode

from app import create_app  # noqa: E402
from database import get_connection  # noqa: E402
from layer4_crypto_handover import derive_salted_peppered_hash  # noqa: E402

COLORS = [(20, 40, 140), (200, 60, 40), (40, 180, 60)]
CUSTOM = [
    {"question": "What sticker is inside the case?", "answer": "Linux Tux"},
    {"question": "Approximate purchase value?", "answer": "2500"},
]
CUSTOM_ANSWERS = ["Linux Tux", "2500"]


def make_jpeg(color, seed):
    img = Image.new("RGB", (160, 120), color=color)
    for x in range(10 + seed * 15, 60 + seed * 15):
        for y in range(10 + seed * 10, 50 + seed * 10):
            img.putpixel((x % 160, y % 120), (255 - color[0], (color[1] + 80) % 256, color[2]))
    buf = io.BytesIO()
    img.save(buf, format="JPEG")
    buf.seek(0)
    return buf


class Api:
    """Test client that always sends the CSRF header (unless told otherwise)."""

    def __init__(self, app):
        self.c = app.test_client()

    def _h(self, kw):
        kw.setdefault("headers", {})["X-VQ-Client"] = "web"
        return kw

    def get(self, url, **kw):
        return self.c.get(url, **kw)

    def post(self, url, **kw):
        return self.c.post(url, **self._h(kw))


def db_all(sql, params=()):
    conn = get_connection()
    try:
        return conn.execute(sql, params).fetchall()
    finally:
        conn.close()


class VeriQuestTests(unittest.TestCase):
    def setUp(self):
        for suffix in ("", "-wal", "-shm"):
            if os.path.exists(Config.DB_PATH + suffix):
                os.remove(Config.DB_PATH + suffix)
        self.app = create_app()

    # ---------------------------------------------------------------- helpers
    def client(self):
        return Api(self.app)

    def login(self, api, identifier, extra=None):
        r1 = api.post("/api/auth/request-otp", json={"identifier": identifier})
        self.assertEqual(r1.status_code, 200)
        body = {"identifier": identifier, "otp": r1.get_json()["dev_otp_preview"]}
        body.update(extra or {})
        r2 = api.post("/api/auth/verify-otp", json=body)
        self.assertEqual(r2.status_code, 200)
        return r2.get_json()["user"]

    def report(self, api, category="electronics", zone="CSE Block Lab 3",
               desc="Found a small gadget near desk, call me 9876543210",
               custom=None, n_photos=1):
        data = {
            "title": "Found item", "category": category, "place": zone, "vague_description": desc,
            "custom_questions": json.dumps(CUSTOM if custom is None else custom),
            "photos": [(make_jpeg(c, i), f"angle{i}.jpg") for i, c in enumerate(COLORS[:n_photos])],
        }
        return api.post("/api/items/report", data=data, content_type="multipart/form-data")

    def correct_answers(self, item_id):
        rows = db_all(
            "SELECT id, options_json, salt_hex, answer_hash FROM questions WHERE item_id = ?", (item_id,)
        )
        answers = {}
        for r in rows:
            candidates = json.loads(r["options_json"]) if r["options_json"] else CUSTOM_ANSWERS
            for cand in candidates:
                if derive_salted_peppered_hash(cand, r["salt_hex"]) == r["answer_hash"]:
                    answers[str(r["id"])] = cand
        self.assertEqual(len(answers), len(rows), "could not recover every correct answer")
        return answers

    def start_and_verify(self, api, item_id, answers=None, fill=None):
        chal = api.post(f"/api/items/{item_id}/challenge/start")
        self.assertEqual(chal.status_code, 200, chal.get_json())
        data = chal.get_json()
        if fill is not None:
            answers = {str(q["question_id"]): fill for q in data["questions"]}
        time.sleep(0.1)
        return api.post(f"/api/items/{item_id}/challenge/verify",
                        json={"challenge_token": data["challenge_token"], "answers": answers})

    def verified_item(self):
        finder, owner = self.client(), self.client()
        self.login(finder, "1DS25IC017")
        self.login(owner, "owner@dsce.edu.in")
        item_id = self.report(finder).get_json()["item"]["id"]
        res = self.start_and_verify(owner, item_id, self.correct_answers(item_id))
        self.assertEqual(res.status_code, 200, res.get_json())
        return finder, owner, item_id

    # ------------------------------------------------------------------ tests
    def test_full_flow_report_verify_chat_handover(self):
        finder, owner = self.client(), self.client()
        self.login(finder, "1DS25IC017")
        self.login(owner, "owner@dsce.edu.in")

        rep = self.report(finder)
        self.assertEqual(rep.status_code, 201, rep.get_json())
        body = rep.get_json()
        item_id = body["item"]["id"]
        self.assertFalse(body["security_summary"]["finder_can_view_blind_questions"])
        self.assertEqual(body["security_summary"]["blind_system_questions_sealed"], 5)
        self.assertIn("[PHONE_BLOCKED]", body["item"]["vagueDescription"])
        self.assertNotIn("9876543210", body["item"]["vagueDescription"])
        self.assertEqual(body["item"]["status"], "Available")

        conn = get_connection()
        with self.assertRaises(sqlite3.IntegrityError):
            conn.execute("UPDATE questions SET answer_hash = 'x' WHERE item_id = ?", (item_id,))
        conn.close()

        feed = owner.get("/api/items").get_json()
        self.assertEqual(feed["count"], 1)
        for banned in ("photos", "answers", "questions", "options"):
            self.assertNotIn(banned, feed["items"][0])

        own = finder.post(f"/api/items/{item_id}/challenge/start")
        self.assertEqual(own.status_code, 403)

        chal = owner.post(f"/api/items/{item_id}/challenge/start").get_json()
        self.assertEqual(chal["total_questions"], 7)
        self.assertNotIn("source_type", chal["questions"][0])

        files = [r["quarantine_filename"] for r in db_all(
            "SELECT quarantine_filename FROM item_images WHERE item_id = ?", (item_id,))]
        self.assertEqual(len(files), 1)

        time.sleep(0.1)
        ver = owner.post(f"/api/items/{item_id}/challenge/verify",
                         json={"challenge_token": chal["challenge_token"], "answers": self.correct_answers(item_id)})
        self.assertEqual(ver.status_code, 200, ver.get_json())
        self.assertEqual(ver.get_json()["fsm_state"], "ALIAS_CHAT")

        post = owner.post(f"/api/items/{item_id}/chat",
                          json={"message": "UPI test@okaxis link https://evil.com"})
        self.assertEqual(post.status_code, 201)
        self.assertIn("[UPI_BLOCKED]", post.get_json()["body"])
        self.assertIn("[LINK_BLOCKED]", post.get_json()["body"])
        self.assertEqual(finder.get(f"/api/items/{item_id}/chat").get_json()["messages"][0]["mine"], False)

        f_tok = finder.get(f"/api/items/{item_id}/handover/token").get_json()
        o_tok = owner.get(f"/api/items/{item_id}/handover/token").get_json()
        c1 = finder.post(f"/api/items/{item_id}/handover/confirm", json={"peer_code": o_tok["qr_payload"]}).get_json()
        self.assertFalse(c1["mutual_verified"])
        c2 = owner.post(f"/api/items/{item_id}/handover/confirm", json={"peer_code": f_tok["offline_totp"]}).get_json()
        self.assertTrue(c2["mutual_verified"])
        self.assertEqual(c2["fsm_state"], "CLOSED")
        self.assertEqual(c2["karma_awarded"], 50)
        self.assertEqual(c2["photos_purged"], 1)
        for name in files:
            self.assertFalse(os.path.exists(os.path.join(Config.QUARANTINE_DIR, name)))
        self.assertEqual(finder.get("/api/me").get_json()["user"]["karmaPoints"], 50)
        self.assertEqual(owner.get(f"/api/items/{item_id}").get_json()["status"], "Returned")

    def test_failed_attempts_persist_and_lock_out(self):
        finder, owner = self.client(), self.client()
        self.login(finder, "1DS25IC017")
        self.login(owner, "owner@dsce.edu.in")
        item_id = self.report(finder).get_json()["item"]["id"]

        codes = []
        for _ in range(3):
            res = self.start_and_verify(owner, item_id, fill="Wrong Guess")
            codes.append(res.status_code)
        self.assertEqual(codes, [401, 401, 401])
        self.assertTrue(res.get_json()["locked"])
        # Regression for the rollback bug: failures must really be stored.
        self.assertEqual(db_all("SELECT COUNT(*) AS c FROM claims_attempts WHERE success = 0")[0]["c"], 3)
        blocked = owner.post(f"/api/items/{item_id}/challenge/start")
        self.assertEqual(blocked.status_code, 429)
        self.assertTrue(blocked.get_json()["locked"])

    def test_radar_conflict_freezes_persists_and_desk_can_unfreeze(self):
        finder, owner, desk = self.client(), self.client(), self.client()
        self.login(finder, "1DS25IC017")
        self.login(owner, "real.owner@dsce.edu.in")
        desk_user = self.login(desk, "desk@dsce.edu.in")
        self.assertEqual(desk_user["role"], "security_desk")

        ring = owner.post("/api/radar/ring", json={"category": "wallets", "campus_zone": "Library"})
        self.assertEqual(ring.status_code, 201)
        item_id = self.report(finder, category="wallets", zone="Library 2nd Floor",
                              desc="Found leather wallet near reading table").get_json()["item"]["id"]

        res = self.start_and_verify(owner, item_id, fill="Wrong Guess")
        self.assertEqual(res.status_code, 423)
        self.assertTrue(res.get_json()["dispute_frozen"])
        self.assertEqual(db_all("SELECT fsm_state FROM items WHERE id = ?", (item_id,))[0]["fsm_state"],
                         "DISPUTE_FROZEN")

        disputes = desk.get("/api/security-desk/disputes").get_json()["disputes"]
        self.assertEqual(len(disputes), 1)
        notifs = desk.get("/api/me").get_json()["notifications"]
        self.assertTrue(any(n["eventType"] == "DISPUTE_FROZEN" for n in notifs))
        self.assertEqual(owner.get("/api/items").get_json()["count"], 0)

        out = desk.post(f"/api/security-desk/disputes/{item_id}/resolve",
                        json={"target_state": "REPORTED", "note": "False alarm"})
        self.assertEqual(out.status_code, 200)
        self.assertEqual(owner.get("/api/items").get_json()["count"], 1)

    def test_collusion_probing_freezes(self):
        finder, a1, a2 = self.client(), self.client(), self.client()
        self.login(finder, "1DS25IC017")
        self.login(a1, "attacker1@dsce.edu.in")
        self.login(a2, "attacker2@dsce.edu.in")
        item_id = self.report(finder).get_json()["item"]["id"]
        self.assertEqual(self.start_and_verify(a1, item_id, fill="same").status_code, 401)
        res = self.start_and_verify(a2, item_id, fill="same")
        self.assertEqual(res.status_code, 423)
        self.assertEqual(db_all("SELECT fsm_state FROM items WHERE id = ?", (item_id,))[0]["fsm_state"],
                         "DISPUTE_FROZEN")

    def test_second_claimant_blocked_after_verification(self):
        _, _, item_id = self.verified_item()
        late = self.client()
        self.login(late, "late@dsce.edu.in")
        self.assertEqual(late.post(f"/api/items/{item_id}/challenge/start").status_code, 409)

    def test_role_escalation_blocked(self):
        api = self.client()
        user = self.login(api, "student1@dsce.edu.in", extra={"role": "security_desk"})
        self.assertEqual(user["role"], "student")
        self.assertEqual(api.get("/api/security-desk/disputes").status_code, 403)

    def test_otp_hardening(self):
        api = self.client()
        bad = api.post("/api/auth/request-otp", json={"identifier": "someone@gmail.com"})
        self.assertEqual(bad.status_code, 400)

        ident = "1DS25IC030"
        r = api.post("/api/auth/request-otp", json={"identifier": ident})
        real_otp = r.get_json()["dev_otp_preview"]
        for _ in range(5):
            w = api.post("/api/auth/verify-otp", json={"identifier": ident, "otp": "000000"})
            self.assertEqual(w.status_code, 401)
        burned = api.post("/api/auth/verify-otp", json={"identifier": ident, "otp": real_otp})
        self.assertEqual(burned.status_code, 401)

    def test_csrf_header_required(self):
        raw = self.app.test_client()
        r = raw.post("/api/auth/request-otp", json={"identifier": "1DS25IC017"})
        self.assertEqual(r.status_code, 403)

    def test_report_validation(self):
        anon = self.client()
        self.assertEqual(self.report(anon).status_code, 401)

        finder = self.client()
        self.login(finder, "1DS25IC017")
        single_photo_report = self.report(finder)
        self.assertEqual(single_photo_report.status_code, 201, single_photo_report.get_json())
        self.assertEqual(
            db_all("SELECT COUNT(*) AS c FROM item_images")[0]["c"], 1
        )
        self.assertEqual(self.report(finder, n_photos=2).status_code, 400)
        self.assertEqual(self.report(finder, n_photos=0).status_code, 400)
        self.assertEqual(self.report(finder, custom=CUSTOM[:1]).status_code, 400)
        self.assertEqual(self.report(finder, category="spaceships").status_code, 400)
        dup_q = [CUSTOM[0], {"question": "what sticker is inside the case", "answer": "x"}]
        self.assertEqual(self.report(finder, custom=dup_q).status_code, 400)
        self.assertEqual(db_all("SELECT COUNT(*) AS c FROM items")[0]["c"], 1)

    def test_withdraw_purges_photos_and_delists(self):
        finder, other = self.client(), self.client()
        self.login(finder, "1DS25IC017")
        self.login(other, "other@dsce.edu.in")
        item_id = self.report(finder).get_json()["item"]["id"]
        self.assertEqual(other.post(f"/api/items/{item_id}/withdraw").status_code, 403)
        res = finder.post(f"/api/items/{item_id}/withdraw")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.get_json()["photos_purged"], 1)
        self.assertEqual(other.get("/api/items").get_json()["count"], 0)

    def test_handover_wrong_code_lockout_persists(self):
        finder, _, item_id = self.verified_item()
        codes = [finder.post(f"/api/items/{item_id}/handover/confirm", json={"peer_code": "111111"}).status_code
                 for _ in range(6)]
        self.assertEqual(codes, [401, 401, 401, 401, 401, 429])
        self.assertEqual(db_all("SELECT COUNT(*) AS c FROM handover_failures")[0]["c"], 5)


    def test_custom_only_mode(self):
        Config.REQUIRE_BLIND_QUESTIONS = False
        try:
            finder, owner = self.client(), self.client()
            self.login(finder, "1DS25IC017")
            self.login(owner, "owner@dsce.edu.in")
            item_id = self.report(finder).get_json()["item"]["id"]

            chal = owner.post(f"/api/items/{item_id}/challenge/start").get_json()
            self.assertEqual(chal["total_questions"], 2)
            self.assertTrue(all(q["question_type"] == "TEXT" for q in chal["questions"]))

            wrong = {str(q["question_id"]): "nope" for q in chal["questions"]}
            time.sleep(0.1)
            bad = owner.post(f"/api/items/{item_id}/challenge/verify",
                             json={"challenge_token": chal["challenge_token"], "answers": wrong})
            self.assertEqual(bad.status_code, 401)

            chal2 = owner.post(f"/api/items/{item_id}/challenge/start").get_json()
            good = {}
            for q in chal2["questions"]:
                good[str(q["question_id"])] = "  LINUX tux " if "sticker" in q["question_text"].lower() else "2,500"
            time.sleep(0.1)
            ok = owner.post(f"/api/items/{item_id}/challenge/verify",
                            json={"challenge_token": chal2["challenge_token"], "answers": good})
            self.assertEqual(ok.status_code, 200, ok.get_json())
            self.assertEqual(ok.get_json()["fsm_state"], "ALIAS_CHAT")
        finally:
            Config.REQUIRE_BLIND_QUESTIONS = True


    def test_finder_questions_decide_result(self):
        had = hasattr(Config, "REQUIRE_BLIND_QUESTIONS")
        old = getattr(Config, "REQUIRE_BLIND_QUESTIONS", None)
        Config.REQUIRE_BLIND_QUESTIONS = True
        try:
            finder, owner = self.client(), self.client()
            self.login(finder, "1DS25IC017")
            self.login(owner, "owner@dsce.edu.in")
            item_id = self.report(finder).get_json()["item"]["id"]
            good = self.correct_answers(item_id)

            # 1) every photo question WRONG, finder's own questions RIGHT -> must pass
            chal = owner.post(f"/api/items/{item_id}/challenge/start").get_json()
            self.assertEqual(chal["total_questions"], 7)
            mixed = {}
            for q in chal["questions"]:
                qid = str(q["question_id"])
                mixed[qid] = good[qid] if q["question_type"] == "TEXT" else "zzz wrong"
            time.sleep(0.1)
            ok = owner.post(f"/api/items/{item_id}/challenge/verify",
                            json={"challenge_token": chal["challenge_token"], "answers": mixed})
            self.assertEqual(ok.status_code, 200, ok.get_json())
            self.assertEqual(ok.get_json()["fsm_state"], "ALIAS_CHAT")
        finally:
            if had:
                Config.REQUIRE_BLIND_QUESTIONS = old
            else:
                del Config.REQUIRE_BLIND_QUESTIONS

    def test_wrong_finder_answer_fails_even_if_photo_answers_right(self):
        finder, owner = self.client(), self.client()
        self.login(finder, "1DS25IC017")
        self.login(owner, "owner@dsce.edu.in")
        item_id = self.report(finder).get_json()["item"]["id"]
        good = self.correct_answers(item_id)
        chal = owner.post(f"/api/items/{item_id}/challenge/start").get_json()
        bad = {}
        for q in chal["questions"]:
            qid = str(q["question_id"])
            bad[qid] = "nope" if q["question_type"] == "TEXT" else good[qid]
        time.sleep(0.1)
        res = owner.post(f"/api/items/{item_id}/challenge/verify",
                         json={"challenge_token": chal["challenge_token"], "answers": bad})
        self.assertEqual(res.status_code, 401)


if __name__ == "__main__":
    unittest.main()
