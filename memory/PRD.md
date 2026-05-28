# Engine DB Agent — PRD

## Original Problem Statement
An advanced AI engine database management and engineering research agent that connects to an existing Google Sheets database of small single-cylinder engine parts (79cc–420cc) — mini bikes, go-karts, drag, oval, racing. The agent must analyze, validate, correct, expand, organize, and maintain the database while preserving verified data. Confidence levels: OEM Verified / Manufacturer Verified / Dyno Verified / Community Verified / Estimated / Unverified.

User-supplied Google Sheet (master):
- ID: `1Yy3Sblxt0tOSUo_8f3i7hunRjY0I4ruoWlyCDSFovY0`
- 22 tabs: 00-Compatibility_matrix, 01_Blocks, 02_Crankshafts, 03_Rods ARC Master, 04_Pistons_Wiseco, 05_Camshafts, 06_Heads, 07_Valves, 08_Rockers, 09_Valve Springs, 10_Pushrods, 11_Ignition Coils, 12_Flywheels, 13_Clutches, 14_Torque Converters, 15_Stage Kit, 16_Safe RPM Chart, 17_Combo Calculator, 18_Deck Height Calc, 19_Hemi VS Non Hemi, 20_Build_combos, 21_Notes_Sources

## User Choices (explicit)
- Google OAuth login (Sheets API access)
- AI: **Claude Sonnet 4.5** (`claude-sonnet-4-5-20250929`) via emergentintegrations + Emergent Universal LLM Key
- Web research: enabled (DuckDuckGo + scraping + LLM synthesis)
- UI: dashboard + chat + approval queue (BOTH)
- Approval workflow: stage all changes first → approve → write to sheet

## User Personas
- Race/performance builder (kart, mini bike, drag, oval)
- Engine machinist
- Database curator wanting precise, sourced specs

## Architecture
- Backend: FastAPI + MongoDB + Google Sheets API + `emergentintegrations` (Claude Sonnet 4.5)
- Frontend: React 19 + Tailwind + shadcn primitives + Phosphor Icons
- Auth: Google OAuth 2.0 (Sheets scope), session signed via itsdangerous, http-only cookie
- Data flow: live read from user's sheet → cache → AI ops → approval queue → write-back

## Endpoints (key)
- `GET /api/health`
- `GET /api/auth/login` → Google OAuth URL
- `GET /api/oauth/sheets/callback` → handles OAuth, sets session cookie, redirects
- `POST /api/auth/logout`
- `GET /api/auth/me`
- `POST /api/sheets/connect { spreadsheet_id_or_url }`
- `GET /api/sheets/tabs`
- `GET /api/sheets/data?tab=...`
- `POST /api/sheets/write_cell`
- `POST /api/sheets/append`
- `POST /api/ai/chat`
- `POST /api/ai/audit { tab_name }`
- `POST /api/ai/build { ... }`
- `POST /api/ai/research { query }`
- `GET /api/approvals?status=...`
- `POST /api/approvals` (create)
- `POST /api/approvals/{id}/approve`
- `POST /api/approvals/{id}/reject`

## Implemented (MVP, 2026-01)
- Landing page with Google OAuth sign-in (Connect Google Sheet)
- Connect sheet step (URL or ID)
- Dashboard with sidebar listing all 22 tabs, searchable
- Sheet viewer: paginated, filterable, sortable rows; double-click cell to edit → stages to approval queue
- AI Audit panel: per-tab issue detection (missing/duplicate/inconsistent/suspicious) with severity + confidence; one-click stage fix
- AI Chat assistant with quick-starts, tab context awareness
- Build Lab: compose engine spec → HP/torque/RPM/reliability estimate with compatibility warnings
- Approval Queue with pending/applied/rejected filters; approve writes back to Google Sheet
- Web Research integration (DuckDuckGo + scraping + Claude synthesis)
- 6 confidence levels surfaced consistently as badges
- Engineering-grade dark UI (Chivo/IBM Plex/Mono, blue-volt + red accents, sharp edges, grain hero)

## Backlog (next sessions)
- P0: Dyno log visualization (Recharts HP/torque curves)
- P0: Cross-tab AI relationships / compatibility matrix generator
- P1: Per-tab schema definitions (typed columns, validation)
- P1: Bulk audit across all 22 tabs in one run
- P1: Research → auto-stage findings as approvals
- P1: Cam categorization tags (torque/street/race/drag/oval/etc.)
- P2: Stripe/team multi-user
- P2: Export tables to CSV/PDF
- P2: Inline source citations on every cell
- P2: Dyno-vs-prediction delta tracking

## Setup Notes
- `EMERGENT_LLM_KEY` set in backend .env (universal key)
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `OAUTH_REDIRECT_URI` set in backend .env
- Redirect URI registered in Google Cloud Console: `https://3ab86c07-d16d-44c4-a91a-32897f2b0a76.preview.emergentagent.com/api/oauth/sheets/callback`
- App is in OAuth "Testing" mode — user must be added as Test User in Google Cloud Console
