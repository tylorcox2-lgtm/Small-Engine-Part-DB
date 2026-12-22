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

## The pieces
- **mongo**: the database (data kept in a Docker volume; never reachable from outside).
- **backend**: the FastAPI server. Runs as **one** copy on purpose (the curator scheduler is inside it).
- **web**: Caddy serves the React app and forwards `/api/...` to the back end. It gets HTTPS certificates automatically on a rented server.
- **tunnel** (home server only): Cloudflare Tunnel, so visitors reach the site through Cloudflare and nothing on your home network is opened to the internet.

## First-time setup
1. Install Docker (Docker Desktop on a Mac; Docker Engine on Ubuntu Server).
2. Copy the two templates and fill them in:
   - `.env.example` → `.env` (public address, server mode, tunnel token)
   - `backend/.env.example` → `backend/.env` (Anthropic key, Google OAuth client, session secret)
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
- **Sign-up verification emails are not actually sent:** the link is only written to the back end's log
  (`docker compose logs backend | grep VERIFY`). Real email sending is a later improvement.
- Uploaded files live in the `uploads` volume: include it in backups.
- The AI features cost money per use: set a monthly limit on the website's Anthropic key.
