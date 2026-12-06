import io
import os
import uuid

import pytest
import requests
from PIL import Image, ImageDraw

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "").rstrip("/") or open("/app/frontend/.env").read().split("REACT_APP_BACKEND_URL=")[1].split()[0]
API = f"{BASE_URL}/api"


def _jpg() -> bytes:
    im = Image.new("RGB", (300, 200), (40, 40, 40))
    d = ImageDraw.Draw(im)
    d.ellipse((60, 30, 240, 190), outline=(220, 220, 220), width=6)
    d.rectangle((130, 90, 170, 130), fill=(190, 30, 30))
    buf = io.BytesIO()
    im.save(buf, "JPEG")
    return buf.getvalue()


@pytest.fixture(scope="module")
def rider():
    s = requests.Session()
    r = s.post(f"{API}/auth/register", json={"email": f"help_{uuid.uuid4().hex[:8]}@example.com", "password": "TestPass123!", "name": "Help Rider"})
    assert r.status_code == 200, r.text
    return s


@pytest.fixture(scope="module")
def private_post(rider):
    up = rider.post(f"{API}/help/media", files={"file": ("t.jpg", _jpg(), "image/jpeg")})
    assert up.status_code == 200, up.text
    media = up.json()
    r = rider.post(f"{API}/help/posts", json={"title": "Governor removed", "body": "Stock flywheel still in, revving to 6500", "tag": "Engine", "media": [{"url": media["url"], "type": "image"}]}, timeout=120)
    assert r.status_code == 200, r.text
    post = r.json()
    yield post
    rider.delete(f"{API}/help/posts/{post['id']}")


def test_private_post_hidden_from_guest(private_post):
    assert private_post["shared"] is False
    assert private_post["ai_answer"]
    print("AI_ANSWER_WORDS", len(private_post["ai_answer"].split()), repr(private_post["ai_answer"]))
    assert requests.get(f"{API}/help/posts/{private_post['id']}").status_code == 404


def test_private_media_gated_until_shared(rider, private_post):
    url = private_post["media"][0]["url"]
    assert requests.get(url).status_code == 404
    assert rider.get(url).status_code == 200
    assert rider.patch(f"{API}/help/posts/{private_post['id']}", json={"shared": True}).status_code == 200
    assert requests.get(url).status_code == 200
    assert requests.get(f"{API}/help/posts/{private_post['id']}").status_code == 200


def test_path_traversal_media_rejected(rider):
    me = rider.get(f"{API}/auth/me").json()
    bad = f"{BASE_URL}/api/uploads/files/{me['user_id']}/../other/x.jpg"
    r = rider.post(f"{API}/help/posts", json={"title": "bad media", "body": "bad media", "tag": "Engine", "media": [{"url": bad, "type": "image"}]})
    assert r.status_code == 400


def test_more_than_one_video_or_mixed_rejected(rider):
    me = rider.get(f"{API}/auth/me").json()
    pre = f"{BASE_URL}/api/uploads/files/{me['user_id']}/"
    media = [{"url": pre + f"{uuid.uuid4()}.mp4", "type": "video"}, {"url": pre + f"{uuid.uuid4()}.jpg", "type": "image"}]
    r = rider.post(f"{API}/help/posts", json={"title": "mixed", "body": "mixed media", "tag": "Engine", "media": media})
    assert r.status_code == 400


def test_guest_chat_sessions_isolated():
    a, b = requests.Session(), requests.Session()
    sid = f"chat-{uuid.uuid4()}"
    r = a.post(f"{API}/ai/chat", json={"session_id": sid, "message": "Reply with just the word OK."}, timeout=90)
    assert r.status_code == 200, r.text
    assert len(a.get(f"{API}/ai/chat/{sid}").json()["messages"]) == 2
    assert b.get(f"{API}/ai/chat/{sid}").json()["messages"] == []
