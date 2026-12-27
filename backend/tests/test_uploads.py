"""Uploaded images are public, but nothing outside the uploads folder may be."""
import pytest


@pytest.mark.parametrize("path", ["%2e%2e/server.py", "%2e%2e/.env", "%2e%2e/uploads", "nobody/missing.jpg"])
def test_only_uploaded_files_are_served(site, path):
    assert site.browser().get(f"/api/uploads/files/{path}").status_code == 404


def test_uploaded_image_is_served(site, tmp_path, monkeypatch):
    monkeypatch.setattr(site.server, "UPLOAD_DIR", tmp_path)
    (tmp_path / "someone").mkdir()
    (tmp_path / "someone" / "photo.jpg").write_bytes(b"image")
    reply = site.browser().get("/api/uploads/files/someone/photo.jpg")
    assert (reply.status_code, reply.content) == (200, b"image")
