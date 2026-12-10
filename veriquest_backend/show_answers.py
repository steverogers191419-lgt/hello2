import json, sys
from database import get_connection
from layer4_crypto_handover import derive_salted_peppered_hash
item = int(sys.argv[1])
conn = get_connection()
for r in conn.execute("SELECT id, question_text, options_json, salt_hex, answer_hash FROM questions WHERE item_id=? ORDER BY id", (item,)):
    if r["options_json"]:
        for o in json.loads(r["options_json"]):
            if derive_salted_peppered_hash(o, r["salt_hex"]) == r["answer_hash"]:
                print(r["question_text"], "->", o)
    else:
        print(r["question_text"], "-> (wahi likho jo report karte waqt likha tha)")
