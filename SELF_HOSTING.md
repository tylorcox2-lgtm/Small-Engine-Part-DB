# Running TorqueTutor yourself (without Emergent)

This `self-host` branch runs the same site that Emergent built, on hardware you control: your Mac
for testing, a home server (the Toshiba laptop) or a small rented server.

## What changed from the Emergent version
| Before (Emergent) | Now |
|---|---|
| AI through Emergent's Universal Key (`emergentintegrations`, billed by Emergent) | `backend/llm.py`: Anthropic's official library + your own `ANTHROPIC_API_KEY`. Same features, nothing else in `server.py` changed. Model set by `CLAUDE_MODEL` (default `claude-sonnet-5-5`; Emergent used Sonnet 4.5). |
| 132-package install list incl. Emergent downloads | `backend/requirements.txt`: the ~20 packages the server really uses |
| Emergent script, "Made with Emergent" badge, PostHog session recording | removed from `frontend/public/index.html`; title is now TorqueTutor |
| `@emergentbase/visual-edits` editor plugin | removed (`package.json`, `craco.config.js`) |
| Emergent hosted the database and server | `docker-compose.yml`: MongoDB + back end + Caddy web server (+ optional Cloudflare Tunnel) |

## Hosted setup (Vercel + Render + MongoDB Atlas, no server of your own)
- **Vercel** serves the website and builds it on every push to `first-`.
- **Render** runs the back end from `render.yaml` (New > Blueprint). It asks for the secret values once.
- **MongoDB Atlas** (Free cluster, AWS N. Virginia) holds the data. Its connection string is `MONGO_URL`.
- Vercel must forward `/api/...` to the Render address, so visitors only ever use the website's address.
  Without that, browsers won't send the sign-in cookie. The website's `REACT_APP_BACKEND_URL` is its own address.

Free-plan limits: Render sleeps after 15 quiet minutes (the next visit takes about a minute), the curator
schedule doesn't run while it sleeps, and uploaded photos are lost on every sleep or redeploy.

The rest of this file is for running everything on your own machine with Docker.

## The pieces
- **mongo**: the database (data kept in a Docker volume; never reachable from outside).
- **backend**: the FastAPI server. Runs as **one** copy on purpose (the curator scheduler is inside it).
- **web**: Caddy serves the React app and forwards `/api/...` to the back end. It gets HTTPS certificates automatically on a rented server.
- **tunnel** (home server only): Cloudflare Tunnel, so visitors reach the site through Cloudflare and nothing on your home network is opened to the internet.

## First-time setup
1. Install Docker (Docker Desktop on a Mac; Docker Engine on Ubuntu Server).
2. Copy the two templates and fill them in:
   - `.env.example` → `.env` (public address, server mode, tunnel token)
   - `backend/.env.example` → `backend/.env` (Anthropic key, Google OAuth client, Resend key, admin email, session secret)
3. Start everything: `docker compose up -d --build`
   (home server with Cloudflare Tunnel: `docker compose --profile tunnel up -d --build`)
4. Open the site and check `https://<your address>/api/health`.

### Testing on the Mac
In `.env`: `PUBLIC_URL=http://localhost` and `SITE_ADDRESS=localhost`. In `backend/.env`: `FRONTEND_URL=http://localhost`,
`OAUTH_REDIRECT_URI=http://localhost/api/oauth/sheets/callback`, `CORS_ORIGINS=http://localhost`. Then open http://localhost.

### Google sign-in
Make a new OAuth client ("Web application") for the website in Google Cloud, with:
- Authorized JavaScript origin: `https://torquetutor.org`
- Authorized redirect URI: `https://torquetutor.org/api/oauth/sheets/callback` (plus the `http://localhost` versions for testing)

In the same Google Cloud project, also:
- Turn on the **Google Sheets API**.
- On the consent screen, add the scopes `spreadsheets`, `userinfo.email`, `userinfo.profile` and `openid`.
- While the app is in "Testing", add the admin's Google address (and any other tester) under **Test users**.

### Admin access: do this before relying on the site
Admin works **only** through Google sign-in with the address in `ADMIN_EMAIL`. A password never gives admin.
1. Set `ADMIN_EMAIL` to the exact address of the Google account you will use.
2. Fill in `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `OAUTH_REDIRECT_URI` (it must match Google Cloud exactly).
3. Restart, choose "Continue with Google", allow the Sheets permission, and check that the ADMIN badge shows.

If you get locked out, nothing is lost: fix those settings on the server and restart. `docker compose logs backend`
says "Nobody can be admin" when one is missing.

### Sign-up emails (Resend)
Verify your domain at resend.com, create an API key that can only send, and set `RESEND_API_KEY` and `EMAIL_FROM`
in `backend/.env`. Until both are set, password sign-up is refused; Google sign-in still works.

To test sign-up on your own computer without Resend:
`LOCAL_EMAIL_MODE=true docker compose -f docker-compose.yml -f docker-compose.local.yml up -d --build`,
then read the email with `docker compose logs backend`. The server refuses to start in this mode on a real address.

### Home server with Cloudflare Tunnel
1. In Cloudflare, add `torquetutor.org`, then Zero Trust → Networks → Tunnels → create a tunnel.
2. Public hostname `torquetutor.org` → service `http://web:80`.
3. Put the tunnel token in `.env` as `CLOUDFLARE_TUNNEL_TOKEN`, set `SITE_ADDRESS=:80`, and start with `--profile tunnel`.

## Everyday commands
- See what's running: `docker compose ps`
- Logs (e.g. the back end): `docker compose logs -f backend`
- Update after code changes: `git pull && docker compose up -d --build`
- Back up the database: `docker compose exec mongo mongodump --archive > backup-$(date +%F).archive`

## Known limits (same as on Emergent)
- There is no password reset yet.
- Uploaded files live in the `uploads` volume: include it in backups.
- The AI features cost money per use: set a monthly limit on the website's Anthropic key.
