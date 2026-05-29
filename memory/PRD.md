# Engine DB Agent — PRD

## Original Problem Statement
AI engine database management & engineering research agent connected to a Google Sheets database of small single-cylinder engine parts (79cc–420cc). Goal: analyze, validate, correct, expand, organize the data while preserving verified info.

Sheet: `1Yy3Sblxt0tOSUo_8f3i7hunRjY0I4ruoWlyCDSFovY0` · 22 tabs.

## Tech Stack
- Backend: FastAPI + Motor (Mongo) + Google Sheets API + `emergentintegrations` (Claude Sonnet 4.5) + APScheduler
- Frontend: React 19 + Tailwind + Phosphor Icons + Recharts
- Auth: Google OAuth 2.0 + PKCE (Sheets scope)

## Implemented (current state)
- Landing + Google OAuth (PKCE) + auto-iframe escape
- Connect sheet step
- Dashboard with sidebar (22 tabs, searchable)
- **Sheet Viewer**:
  - Paginated, filterable, sortable
  - Double-click cell editing → approval queue
  - Auto-image rendering for image columns
  - Click-to-enlarge lightbox
  - **Drag-drop photo upload onto image cells** → uploaded to local bucket → stages approval
  - "Find images" button per tab (bulk image scrape)
  - Per-row 🪄 Deep Research modal
- **Dyno Chart auto-render** — tabs with RPM + HP/Torque columns auto-show a Recharts curve with peak markers
- **AI Audit panel** with single-tab + **BULK audit-all-tabs** runs
- **Chat Assistant** (Ask + Architect modes)
- **Build Lab** with full coverage of 15 sheet-tab slots + 4 preset slots:
  - block · crankshaft · rod · piston · camshaft · head · valves · rockers · valve_springs · pushrods · ignition · flywheel · clutch · torque_converter · stage_kit · carburetor · exhaust · fuel · use_case · notes
- **Autonomous Curator Agent** (APScheduler) with target tabs, web-research toggle, run history
- **Trusted Sources** (OEM/MFR/Vendor/Community tiers, seed defaults included)
- **Architect endpoints** for natural-language schema mutation
- **Image scraping** from product pages (OG/Twitter/JSON-LD/img heuristics)
- **File uploads** (8 MB cap, jpeg/png/webp/gif), served via `/api/uploads/files/...`
- Approval queue, graceful 402 on LLM budget exhaustion

## Backlog (next sessions)
- P0: Anthropic SDK migration (for home-server deploy without Emergent key)
- P1: Inline source citations on every cell
- P1: Cam categorization tags (torque/street/race/drag/oval) bulk pass
- P1: Source-list import/export
- P2: Stripe/team multi-user
- P2: Compatibility matrix auto-generator
- P2: Apps Script self-host bridge

## Setup Notes
- Google Cloud OAuth client configured for `https://dyno-parts-lab.preview.emergentagent.com`
- OAuth in "Testing" mode → add Test Users in Google Cloud Console
- App name in OAuth consent screen must NOT contain "Emergent", "Google", etc.
