# Engine DB Agent — PRD

## Original Problem Statement
AI engine database management & engineering research agent connected to a Google Sheets database of small single-cylinder engine parts (79cc–420cc). Goal: analyze, validate, correct, expand, organize the data while preserving verified info.

Sheet: `1Yy3Sblxt0tOSUo_8f3i7hunRjY0I4ruoWlyCDSFovY0` · 22 tabs.

## Tech Stack
- Backend: FastAPI + Motor (Mongo) + Google Sheets API + `emergentintegrations` (Claude Sonnet 4.5) + APScheduler
- Frontend: React 19 + Tailwind + Phosphor Icons + Recharts
- Auth: Google OAuth 2.0 + PKCE (Sheets scope), iframe-escape on signin

## Implemented (current state)
- Landing + Google OAuth (with iframe-break)
- Connect sheet step
- Dashboard nav: Database, **Confidence (NEW)**, **Compatibility (NEW)**, AI Audit, Curator Agent, Build Lab, Approvals, Assistant
- **Sheet Viewer**:
  - Paginated, filterable, sortable
  - Auto-image rendering + drag-drop photo upload + click-to-enlarge lightbox
  - "Find images" bulk + per-row 🪄 Deep Research
  - **Per-cell confidence borders** (color-coded left border by tier) + hover tooltip with source URL / set-by / set-at / prior values
  - **Confidence-level filter dropdown** (all / weak only / unverified only)
  - **Confidence legend strip** above the table with per-tier counts
- **Dyno Chart** auto-render on RPM+HP/TQ tabs
- **AI Audit** single + bulk-all-tabs
- **Chat Assistant** (Ask + Architect modes)
- **Build Lab** with 15 sheet-tab dropdowns + 4 preset slots
- **Autonomous Curator** prioritizes Unverified/Estimated cells based on cell-metadata
- **Trusted Sources** (OEM/MFR/Vendor/Community tiers + seed defaults)
- **Architect mode** for natural-language schema mutation
- **File uploads** for images
- **Cell metadata system** (Mongo `cell_metadata` collection)
  - Records every approved cell update with confidence + source URL + set_by + set_at
  - Preserves last 5 prior values for audit-trail
  - Endpoints: `/api/sheets/cell_metadata`, `/api/sheets/cell_history`, `/api/sheets/confidence_heatmap`
- **Confidence Heat-Map page**: per-tab × per-column average confidence visualization with tier color blocks + total tracked counts per tier
- **Compatibility Matrix page**: Claude-driven pairwise checks across block/crank/rod/piston/cam/head/valves/springs with 4 statuses (compatible / marginal / incompatible / unknown) and required-mods notes
  - Endpoints: `POST /api/compatibility/build`, `GET /api/compatibility/matrix`
- Graceful 402 on LLM budget exhaustion across all AI endpoints

## Backlog (next sessions)
- P0: Anthropic SDK migration (for home-server deploy without Emergent key)
- P1: Backfill cell metadata for cells that already exist (one-time stamp as "Unverified")
- P1: Cell history modal (click any cell to see prior values + roll-back)
- P1: Write compatibility checks back to `00-Compatibility_matrix` sheet tab
- P1: Cam categorization tags bulk pass
- P1: Build Cost Estimator
- P2: Cam Profile Visualizer (polar chart)
- P2: Engine Failure Forensics chat mode
- P2: Multi-user / team workspaces
- P2: Apps Script self-host bridge

## Setup Notes
- Google Cloud OAuth client configured for `https://dyno-parts-lab.preview.emergentagent.com`
- OAuth in "Testing" mode → add Test Users in Google Cloud Console
- App name in consent screen must NOT contain "Emergent", "Google", etc.
