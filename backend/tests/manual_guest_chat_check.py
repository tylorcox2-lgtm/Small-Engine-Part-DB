# Manual check: guest chat isolation (FIX 1) - one live AI call
import os, uuid, requests
BASE = os.environ["REACT_APP_BACKEND_URL"].rstrip("/") + "/api"
a, b, c = requests.Session(), requests.Session(), requests.Session()
sid = f"chat-{uuid.uuid4()}"
r = a.post(f"{BASE}/ai/chat", json={"session_id": sid, "message": "Reply with just the word OK."}, timeout=120)
print("chat status", r.status_code, r.text[:300])
print("cookies A", {k: v for k, v in a.cookies.items()})
ck = a.cookies.get("tl_guest")
print("cookie hex32:", bool(ck) and len(ck) == 32)
for h in r.headers.get("set-cookie", "").split(","):
    if "tl_guest" in h:
        print("set-cookie:", h)
print("A history", len(a.get(f"{BASE}/ai/chat/{sid}").json()["messages"]))
print("B (no cookie) history", b.get(f"{BASE}/ai/chat/{sid}").json()["messages"])
c.cookies.set("tl_guest", uuid.uuid4().hex)
print("C (other cookie) history", c.get(f"{BASE}/ai/chat/{sid}").json()["messages"])
d = requests.Session(); d.cookies.set("tl_guest", "../junk")
print("D (junk cookie) history", d.get(f"{BASE}/ai/chat/{sid}").json()["messages"])
