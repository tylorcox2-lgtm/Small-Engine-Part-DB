# Manual check: FIX 2/3 + guest post regression (non-chat)
import os, io, uuid, requests
from PIL import Image
BASE = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
API = BASE + "/api"
def jpg():
    b = io.BytesIO(); Image.new("RGB", (64, 64), (200, 10, 10)).save(b, "JPEG"); return b.getvalue()
rider = requests.Session()
r = rider.post(f"{API}/auth/register", json={"email": f"TEST_fix_{uuid.uuid4().hex[:8]}@example.com", "password": "TestPass123!", "name": "TEST_Fix Rider"})
print("register", r.status_code)
me = rider.get(f"{API}/auth/me").json(); uid = me["user_id"]
pre = f"{BASE}/api/uploads/files/{uid}/"
# FIX 2 variants
for bad in [pre + "../other/x.jpg", pre + "abc.jpg", pre + f"{uuid.uuid4()}.jpg?x=1", pre + f"{uuid.uuid4()}.exe", pre + f"sub/{uuid.uuid4()}.jpg", pre + f"{uuid.uuid4()}.JPG"]:
    r = rider.post(f"{API}/help/posts", json={"title": "TEST_bad", "body": "bad media", "tag": "Engine", "media": [{"url": bad, "type": "image"}]})
    print("bad media", bad[len(pre):], r.status_code)
# media not attached -> public
up = rider.post(f"{API}/help/media", files={"file": ("t.jpg", jpg(), "image/jpeg")}).json()
print("upload", up.get("url"))
print("unattached media guest GET", requests.get(up["url"]).status_code)
# private post
r = rider.post(f"{API}/help/posts", json={"title": "TEST_private", "body": "TEST private body", "tag": "Engine", "media": [{"url": up["url"], "type": "image"}]}, timeout=120)
print("create private", r.status_code); post = r.json(); pid = post["id"]
print("shared", post["shared"], "ai_answer", bool(post.get("ai_answer")))
print("guest detail", requests.get(f"{API}/help/posts/{pid}").status_code)
print("owner detail", rider.get(f"{API}/help/posts/{pid}").status_code)
print("guest media", requests.get(up["url"]).status_code, "owner media", rider.get(up["url"]).status_code)
other = requests.Session(); other.post(f"{API}/auth/register", json={"email": f"TEST_o_{uuid.uuid4().hex[:8]}@example.com", "password": "TestPass123!", "name": "TEST_Other"})
print("other-user media", other.get(up["url"]).status_code, "other detail", other.get(f"{API}/help/posts/{pid}").status_code)
print("other user patch", other.patch(f"{API}/help/posts/{pid}", json={"shared": True}).status_code)
print("share", rider.patch(f"{API}/help/posts/{pid}", json={"shared": True}).status_code)
print("guest media after share", requests.get(up["url"]).status_code, "guest detail", requests.get(f"{API}/help/posts/{pid}").status_code)
print("unshare", rider.patch(f"{API}/help/posts/{pid}", json={"shared": False}).status_code, "guest media", requests.get(up["url"]).status_code)
# guest post
g = requests.Session()
r = g.post(f"{API}/help/posts", json={"title": "TEST_guest", "body": "TEST guest body", "tag": "Engine", "media": [], "shared": False}, timeout=120)
print("guest create", r.status_code, r.text[:200])
gp = r.json() if r.status_code == 200 else None
if gp:
    d = requests.get(f"{API}/help/posts/{gp['id']}").json()
    print("guest post shared", gp["shared"], "author", {k: v for k, v in d.items() if k in ("author", "author_name", "user_name", "user")})
    lst = requests.get(f"{API}/help/posts").json()
    items = lst if isinstance(lst, list) else lst.get("posts", lst.get("items", []))
    print("in public list", any(p["id"] == gp["id"] for p in items))
print("delete private", rider.delete(f"{API}/help/posts/{pid}").status_code)
print("GUEST_POST_ID", gp and gp["id"])
