# Engine DB Agent — PRD

## Original Problem Statement
An advanced AI engine database management and engineering research agent that connects to an existing Google Sheets database of small single-cylinder engine parts (79cc–420cc) — mini bikes, go-karts, drag, oval, racing. The agent must analyze, validate, correct, expand, organize, and maintain the database while preserving verified data. Confidence levels: OEM Verified / Manufacturer Verified / Dyno Verified / Community Verified / Estimated / Unverified.

User-supplied Google Sheet (master):
- ID: `1Yy3Sblxt0tOSUo_8f3i7hunRjY0I4ruoWlyCDSFovY0`
- 22 tabs: 00-Compatibility_matrix, 01_Blocks, 02_Crankshafts, 03_Rods ARC Master, 04_Pistons_Wiseco, 05_Camshafts, 06_Heads, 07_Valves, 08_Rockers, 09_Valve Springs, 10_Pushrods, 11_Ignition Coils, 12_Flywheels, 13_Clutches, 14_Torque Converters, 15_Stage Kit, 16_Safe RPM Chart, 17_Combo Calculator, 18_Deck Height Calc, 19_Hemi VS Non Hemi, 20_Build_combos, 21_Notes_Sources

## User Choices (explicit)
- Google OAuth login (Sheets API access)
- AI: **Claude Sonnet 4.5** (`claude-sonnet-4-5-20250929`) via emergentintegrations + Emergent Universal LLM Key
- Web research: enabled, prioritizing trusted vendor/OEM sites
- UI: dashboard + chat + approval queue + autonomous curator (BOTH + AGENT)
- Approval workflow: stage all changes first → approve → write to sheet
- Build Lab: dropdown selections sourced from the user's sheet tabs

## Architecture
- Backend: FastAPI + MongoDB + Google Sheets API + `emergentintegrations` (Claude Sonnet 4.5) + APScheduler
- Frontend: React 19 + Tailwind + shadcn primitives + Phosphor Icons
- Auth: Google OAuth 2.0 + PKCE (Sheets scope), session signed via itsdangerous, http-only cookie
- Data flow: live read from user's sheet → cache → AI ops → approval queue → write-back

## Implemented (current state)
- Landing page with Google OAuth sign-in (Sheets read+write)
- PKCE-compliant OAuth callback handling
- Connect sheet step (URL or ID, one-click default)
- Dashboard with sidebar listing all 22 tabs, searchable
- Sheet viewer: paginated, filterable rows; double-click cell editing → approval queue; one-click "Deep research this row" with optional URL paste-in
- AI Audit panel: per-tab issue detection with severity + 6-level confidence + one-click stage-fix
- AI Chat assistant with engineering quick-starts and current-tab context awareness
- **Build Lab with DROPDOWNS sourced from the user's actual sheet tabs**
  - block/crank/rod/piston/camshaft/head/ignition pulled from corresponding sheet tabs
  - carb/exhaust/fuel/use-case pulled from curated presets
  - Each option shows a 4-spec summary inline
- **Autonomous Curator Agent** (APScheduler-driven, 1-min tick):
  - Power toggle, custom schedule, max approvals/run, web-research toggle, target-tab selection
  - Round-robin tab selection based on least-recently-curated
  - Per-run: refresh tab → identify top issue → research → synthesize → stage approval
  - Full run history with action-level diff and source URLs
- **Trusted Sources system** (NEW):
  - User-managed list of vendor/OEM/manufacturer domains
  - 4-tier classification (OEM / Manufacturer / Vendor / Community)
  - Tier directly maps to confidence stamp on approvals
  - Seed defaults (ARC Racing, Wiseco, Mikuni, Honda Engines, GoPowerSports, BMI Karts, NR Racing, 4Cycle.com, etc.)
  - `site:` filter restricts DDG search to enabled trusted domains
  - Highest-tier match wins the confidence stamp automatically
- **Deep-research a specific row** (NEW): user can paste specific product URLs for direct scraping, or let the agent search trusted sources, then auto-stage all supported field-level updates
- Approval Queue with pending/applied/rejected filters → approval writes back to Google Sheet
- Graceful error handling for LLM budget exhaustion (402 instead of 500)

## Backlog (next sessions)
- P0: Dyno log visualization (Recharts HP/torque curves)
- P0: Cross-tab AI relationships / compatibility matrix generator
- P1: Per-tab schema definitions (typed columns, validation)
- P1: Bulk audit across all 22 tabs in one run
- P1: Cam categorization tags (torque/street/race/drag/oval/etc.)
- P1: Source-list import/export (share trusted-source lists between users)
- P2: Stripe/team multi-user
- P2: Export tables to CSV/PDF
- P2: Inline source citations on every cell
- P2: Dyno-vs-prediction delta tracking
- P2: Apps Script bridge for users who don't want Google OAuth

## Setup Notes
- `EMERGENT_LLM_KEY` set in backend .env (Universal key — user must top up when budget exhausts)
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `OAUTH_REDIRECT_URI` set in backend .env
- Redirect URI registered in Google Cloud Console: `https://dyno-parts-lab.preview.emergentagent.com/api/oauth/sheets/callback`
- App is in OAuth "Testing" mode — user must be added as Test User in Google Cloud Console
