# Throttle Link — Move & Self-Host Guide

Use this file when moving Throttle Link off Emergent. You can paste it into Claude (or Claude Code) along with the code, then ask:
**"Follow MIGRATION_GUIDE.md and make this project run outside Emergent."**

---

## 1. What the project is
- **Frontend:** React (CRA + craco), Tailwind, shadcn/ui, `frontend/`
- **Backend:** Python FastAPI, one file: `backend/server.py` (all routes start with `/api`)
- **Database:** MongoDB (collections: users, profiles, user_builds, help_posts, help_replies, sheet_cache, user_sheets, chat_messages, uploads, approvals, guest_usage, etc.)
- **Auth:** Email + password (bcrypt hashing, signed session cookie). This is your own code, so it **moves with you**.

## 2. What you must replace (Emergent-only pieces)

### A. AI (Claude) — `emergentintegrations` + `EMERGENT_LLM_KEY`
The Emergent key works only on Emergent. Get your own key at https://console.anthropic.com and use the official SDK (`pip install anthropic`).

Where it's used in `backend/server.py`:
- Line ~38: `from emergentintegrations.llm.chat import LlmChat, UserMessage`
- Line ~3524: `from emergentintegrations.llm.chat import ImageContent`
- `_make_chat(...)` helper (~line 655) creates every AI chat
- About 12 `await chat.send_message(UserMessage(...))` calls (chat, audit, build, research, curator, compatibility, architect, Build-Help)
- `_help_ai_answer(...)` sends photos as base64 images

Easiest swap: rewrite `_make_chat` to return a tiny wrapper class with an async `send_message(msg)` that calls
`anthropic.AsyncAnthropic().messages.create(model="claude-sonnet-4-5", system=..., messages=[...history, {"role":"user","content":...}], max_tokens=...)`
and returns the text. Image messages use content blocks: `{"type":"image","source":{"type":"base64","media_type":"image/jpeg","data":...}}`.
Then all 12 call sites keep working unchanged. Rename the env var to `ANTHROPIC_API_KEY`.

### B. Photo/video storage — Emergent Object Storage
Code: `_storage_init`, `_storage_put`, `_storage_get` (~lines 2578–2615 of `server.py`).
Replace them with any S3-compatible free tier (**Cloudflare R2** recommended: 10 GB free, no egress fees) using `boto3`:
- `_storage_put(path, data, content_type)` → `s3.put_object(Bucket=..., Key=path, Body=data, ContentType=content_type)`
- `_storage_get(path)` → `obj = s3.get_object(Bucket=..., Key=path)`; return `(obj["Body"].read(), obj["ContentType"])`
New env vars: `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_BUCKET`. Delete `_storage_init`.
Note: photos already uploaded on Emergent stay there. Re-upload any you need.

### C. Database
Create a free **MongoDB Atlas** cluster (M0 free tier) and put its connection string in `MONGO_URL`.
To keep your existing data, run `mongodump` on Emergent (from the VS Code terminal), then `mongorestore --uri "<atlas-uri>"`.

### D. Google Sheets sync (optional)
Only the admin's sheet connection uses Google. The cached Build DB still works without it. To keep live sync, create your own Google Cloud OAuth client and set the redirect URI to `https://<your-backend>/api/oauth/sheets/callback`.

## 3. Environment variables
**backend/.env**
```
MONGO_URL=<atlas connection string>
DB_NAME=throttle_link
CORS_ORIGINS=https://<your-frontend-domain>
FRONTEND_URL=https://<your-frontend-domain>
SESSION_SECRET=<long random string>
JWT_SECRET=<long random string>
ADMIN_EMAIL=<your admin email>
ADMIN_PASSWORD=<your admin password>
ANTHROPIC_API_KEY=<your key>          # replaces EMERGENT_LLM_KEY
S3_ENDPOINT= / S3_ACCESS_KEY= / S3_SECRET_KEY= / S3_BUCKET=
GOOGLE_CLIENT_ID= / GOOGLE_CLIENT_SECRET= / OAUTH_REDIRECT_URI= / DEFAULT_SHEET_ID=   # optional
```
**frontend/.env**
```
REACT_APP_BACKEND_URL=https://<your-backend-domain>
```
Remove the dev-only keys `WDS_SOCKET_PORT` and `ENABLE_HEALTH_CHECK`.

Important: `FRONTEND_URL` is used to build photo links (`{FRONTEND_URL}/api/uploads/files/...`). If the frontend and backend live on different domains, set it to the **backend** domain instead.

## 4. Free hosting
| Part | Free option | Settings |
|---|---|---|
| Frontend | Vercel / Netlify / Cloudflare Pages | Root: `frontend`, build: `yarn build`, output: `build` |
| Backend | Render (free web service) / Fly.io / Railway trial | Root: `backend`, start: `uvicorn server:app --host 0.0.0.0 --port $PORT` |
| Database | MongoDB Atlas M0 | — |
| Storage | Cloudflare R2 | — |

Notes:
- Login uses cookies across domains. Keep `CORS_ORIGINS` set to the exact frontend URL. If login fails, make sure the session cookie is set with `SameSite=None; Secure` (search `set_cookie` in `server.py`).
- Render's free tier sleeps when idle, so the first request after a while takes about 30 seconds.
- `requirements.txt`: remove `emergentintegrations`, then add `anthropic` and `boto3`.
- The curator agent's scheduler (APScheduler) runs inside the backend process, so it only runs while the server is awake.

## 5. Run locally
```
cd backend && pip install -r requirements.txt && uvicorn server:app --reload --port 8001
cd frontend && yarn install && yarn start
```

## 6. Checklist
- [ ] Swap `_make_chat` / `ImageContent` to the Anthropic SDK
- [ ] Swap `_storage_*` to R2/S3
- [ ] Update `requirements.txt`
- [ ] Create Atlas DB and restore data
- [ ] Set env vars on the hosts
- [ ] Deploy the backend, then the frontend with `REACT_APP_BACKEND_URL`
- [ ] Test: register, log in, save a build, post Build-Help with a photo, ask the assistant
