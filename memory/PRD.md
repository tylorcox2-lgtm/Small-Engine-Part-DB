# Engine DB Agent — PRD

## Original Problem Statement
An advanced AI engine database management and engineering research agent connected to an existing Google Sheets database of small single-cylinder engine parts (79cc–420cc) — mini bikes, go-karts, drag, oval, racing. The agent analyzes, validates, corrects, expands, organizes, and maintains the database while preserving verified data.

User-supplied Google Sheet (master):
- ID: `1Yy3Sblxt0tOSUo_8f3i7hunRjY0I4ruoWlyCDSFovY0`
- 22 tabs

## Implemented (current state)
- Landing page with Google OAuth sign-in (Sheets read+write, PKCE-compliant)
- Dashboard with sidebar (22 tabs, searchable)
- **Sheet viewer**: paginated, filterable rows, double-click cell editing → approval queue
  - **Auto-image rendering** — any column whose name contains image/photo/picture/img renders thumbnails with click-to-enlarge lightbox
  - "Find images" header button — scans rows, finds product images on trusted sources, stages updates
  - Per-row 🪄 Deep Research with paste-in URLs
- AI Audit panel (per-tab issue detection, one-click stage-fix)
- **Chat Assistant** with two modes:
  - **Ask mode** — engineering Q&A with current-tab context
  - **Architect mode** — natural-language commands → planned operations → approve & execute
- **Build Lab with dropdowns** sourced from the actual sheet tabs
- **Autonomous Curator Agent** (APScheduler) with target tabs, web-research toggle, run history
- **Trusted Sources system** with 4 tiers (OEM / Manufacturer / Vendor / Community), tier maps to confidence stamp, includes seed-defaults button
- **Schema mutation endpoints**: `/api/sheets/add_column`, `/api/sheets/add_tab` (insert anywhere or append)
- **Image scraping**: extracts OG image, Twitter card, JSON-LD product image, and best `<img>` from any product page, with filtering (logos/icons skipped)
- **Architect endpoints**: `/api/architect/plan` (NL → JSON ops plan), `/api/architect/execute` (runs all ops)
- Approval Queue with pending/applied/rejected
- Graceful 402 error on LLM budget exhaustion

## Architect operations supported
- `add_column { tab, header, after_column? }`
- `add_tab { name, headers }`
- `find_images { tab, image_column?, max_rows, only_empty }`
- `research_row { tab, row_index, extra_query?, specific_urls? }`

## Backlog (next sessions)
- P0: Dyno log Recharts visualization
- P0: Cross-tab compatibility-matrix auto-generator
- P1: Bulk audit across all 22 tabs in one run
- P1: Cam categorization tags (torque/street/race/drag/oval)
- P1: File upload (drop a photo onto image cell → store + autopopulate URL)
- P2: Stripe/team multi-user
- P2: Source-list import/export
- P2: Apps Script self-host bridge
- P2: Anthropic SDK migration (for home-server deployment)

## Setup Notes
- `EMERGENT_LLM_KEY` set in backend .env (Universal key)
- Google Cloud OAuth client configured for `https://dyno-parts-lab.preview.emergentagent.com`
- OAuth in "Testing" mode; add Test Users in Google Cloud Console
