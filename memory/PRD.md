# Engine DB Agent — PRD

## Status: v0.2 (Multi-user gating + feedback systems)

## Auth & Roles
- **Admin (single user):** `tylorcox2@gmail.com` — hardcoded in `ADMIN_EMAIL` env var
- **Viewer (everyone else):** read-only access to admin's connected sheet + cached data
- **Auth methods:** Google OAuth (Sheets scope) + Email/Password (bcrypt + signed session cookie)
- **Email verification** via `/api/auth/verify?token=…` — link logged for now; Resend integration pending API key
- **Brute force protection:** 5 fails → 15 min lockout per email

## Capabilities by role
| Capability | Admin | Viewer |
|---|---|---|
| View all 22 tabs | ✅ | ✅ (admin's data) |
| Confidence heat-map | ✅ | ✅ |
| Compatibility matrix view | ✅ | ✅ |
| Build Lab (compose + estimate) | ✅ | ✅ |
| Save personal builds | ✅ | ✅ (per-user) |
| AI Chat (Ask mode) | ✅ | ✅ |
| Submit suggestions (≤500 chars) | ✅ | ✅ |
| Rating popup after 10 min (1-5 stars + ≤200-char review) | ✅ | ✅ |
| Report wrong/missing data (Corrections) | ✅ | ✅ |
| Edit cells / approve / reject / curator / audit / Architect / research / sources | ❌ | ❌ |
| Same — only admin | ✅ | ❌ |
| Admin Inbox (suggestions/ratings/corrections) | ✅ | ❌ |

## Implemented in this iteration
- `role` field on users; auto-assigned `admin` for ADMIN_EMAIL, else `viewer`
- Google OAuth callback stamps role + provider
- Email/Password endpoints: `/api/auth/register`, `/api/auth/login`, `/api/auth/verify`, `/api/auth/resend_verification`
- `require_admin` dependency applied to ALL 23 mutating endpoints (sheet writes, audits, curator, sources, architect, image find, file upload, etc.)
- `data_owner_id()` helper — viewers automatically read admin's sheet/cache/metadata/compatibility/parts options
- Suggestions endpoints (`/api/suggestions`, mark/status)
- Ratings endpoints (`/api/ratings`) — admin sees aggregate + reviews
- Corrections endpoints (`/api/corrections`) — anyone reports, admin manages
- User Builds endpoints (`/api/user_builds`) — per-user save/list/delete
- Frontend: Landing now has Google AND Email signup/login tabs + verification messaging
- Dashboard: admin-only sidebar items hidden from viewers; admin badge (👑 ADMIN) next to name
- `SuggestionBox` floating bottom-right (all pages)
- `RatingPopup` triggered at 10 min, persisted via localStorage
- `AdminInbox` new sidebar item for admin — suggestions/ratings/corrections with status mgmt

## Backlog (next sessions)
- Resend integration for actual verification emails
- Password reset flow
- Stripe + tier gating for monetization
- Capacitor iOS wrapper
- Affiliate URL rewriter for vendor links
- Backfill existing cells as "Unverified" so heatmap reflects whole DB
- Build saving UI in Build Lab + browse-my-builds page for viewers
- "Report incorrect" button on each cell that opens correction form

## Setup Notes
- `ADMIN_EMAIL=tylorcox2@gmail.com` in /app/backend/.env
- `JWT_SECRET` set (unused yet — sessions remain itsdangerous-signed)
- Google OAuth client configured for `https://minibike-social-beta.preview.emergentagent.com`
- App in OAuth "Testing" mode → add Test Users in Google Cloud Console

---

## CHANGELOG

### 2026-06-01 — Email-only auth (Google login removed)
- **Removed Google login:** deleted the "Continue with Google" button + OR divider from the login page; removed `GoogleLogo`/`signIn`/`googleSignIn` from `Landing.jsx`. Backend Google OAuth endpoints remain but are dormant/unused.
- **Any-email signup, instant login:** `POST /api/auth/register` now creates an auto-verified account and sets the `edb_session` cookie immediately (no email-verification step, since no email provider is wired). Frontend register + login both `refresh()` and land on `/`.
- **Admin email/password:** added `ADMIN_PASSWORD` env + `_seed_admin_password` startup hook that ensures the `ADMIN_EMAIL` account exists with a password, admin role, and verified — so the admin (previously Google-only) can log in with email/password. Creds in `/app/memory/test_credentials.md`.
- **Tradeoff (accepted):** without Google OAuth the admin can no longer live-sync the Google Sheet; the Build DB serves the already-cached data (read-only).
- **Tests:** updated `test_throttle_social.py` (register-instant-login replaces verification-gate test); all 35 pass. Verified admin login, instant register (curl + UI end-to-end).
- **DEPLOY BLOCKER (pre-existing, #8):** admin image upload still writes to pod-local disk (`uploads/`). Fine in preview, but must move to Emergent object storage before deploying.

### 2026-06-01 — Responsive layout (phone + desktop)
- **Mobile-friendly Dashboard:** the fixed `w-72` sidebar (which previously ate the whole phone screen and pushed content off-screen) is now a slide-in **drawer** on screens `<lg`, with a hamburger top app bar (logo + Sign in), a dimmed backdrop, and a close (X) button. Selecting a nav item or tab auto-closes the drawer. Desktop (`lg+`) is unchanged — sidebar stays static/visible, top bar hidden.
- Main content gets `pt-14 lg:pt-0` to clear the fixed mobile bar; `min-w-0` prevents overflow. Verified across Community, Build Lab, Build DB, and the login page on a 390px phone and 1920px desktop.
- Interior grids already carry responsive breakpoints; SheetViewer table scrolls inside `overflow-auto`. New data-testids: `sidebar-toggle`, `sidebar-close`, `sidebar-backdrop`, `topbar-signin-btn`.

## CHANGELOG (earlier)

### 2026-06-01 — Guest mode + code-review batch (backend #2–#7, UI #9–#11)
- **Guest access (no account required):** entire app is browsable without login. Guests land on Community; can browse Build DB (22 tabs), Community, Confidence, Compatibility, Build Lab (compose + estimate). Login gated only for: save/publish builds, My Profile, follow, AI Assistant chat. Backend: new `optional_user` dependency + `data_owner_id(None)->admin`; ~12 GET endpoints made public; writes stay on `current_user`. Routing: `/`=app, `/login`=auth, `/dashboard`->`/`. Sidebar shows "Sign in" for guests. AI Assistant shows a login-gated teaser with example Q&A cards (`AssistantTeaser.jsx`).
- **#2 AI viewer context:** `ai_chat` now uses `data_owner_id` so logged-in viewers get the admin's Build DB context.
- **#3 Multi-turn chat memory:** `LlmChat` was stateless per request; now replays persisted session history via `initial_messages`. Verified (assistant recalls prior turn).
- **#4 Security:** removed `verify_link_dev` leak from `POST /api/auth/register` response (prevented registering+self-verifying someone else's email). Tests updated to read token from DB.
- **#5 Security:** brute-force lockout now keyed on email+client IP (was email-only → account-lockout DoS).
- **#6 CORS:** default origin now `FRONTEND_URL` instead of `"*"` (wildcard+credentials is invalid; matters at deploy).
- **#7 Data-integrity:** `PUT /api/profile/me` uses `exclude_unset` so partial updates don't clobber list fields.
- **#9 UI:** Build Lab shows guests a "Sign in to save & publish" hint upfront.
- **#10 UI:** Architect mode toggle hidden from non-admins (was 403 on use).
- **#11 UI:** replaced 5 native `alert()` calls with `sonner` toasts; `<Toaster>` mounted in `App.js`.
- **Tests:** `test_throttle_social.py` (35 incl. guest_access) all pass. No regressions.

### KNOWN / DEFERRED (from analysis, not yet done)
- **#1 Google OAuth** `redirect_uri_mismatch` — USER must add the current preview callback URL in Google Cloud Console (config, not code).
- **#8** Uploads stored on local container disk (ephemeral) — move to object storage when needed.
- **#12** Chat history not restored across reloads (new sessionId each mount).
- **#13** ~12 strict-lint cosmetic warnings (do not break CRA build).
- **#14** `server.py` (~3,450 lines) monolith — split into routers before Phase 2 (high-risk refactor).

### 2026-06-01 — Theme consistency + viewer routing + route-ordering fix (validated)- **Rebrand recolor completed:** Converted ALL interior components (Dashboard, Social, Build Lab, Sheet Viewer, Chat, Audit, Curator, Compatibility, Confidence, etc.) from the old blue palette to the neon-green/black/grey/yellow "Throttle Link" aesthetic. No leftover blue accents (DOM color audit confirmed).
- **Sidebar branding:** Replaced generic blue engine icon with the custom `ThrottleLinkLogo` SVG; brand name now neon.
- **Viewer routing fix:** Standard (viewer) users now default to the **Community** view and never see the admin "Connect Your Sheet" screen (`needsConnect` only triggers for admins). `Dashboard.jsx`.
- **Backend route-ordering bug fixed:** `/api/profile/browse` was being shadowed by `/api/profile/{uid}` (returned 404). Moved `browse` route declaration above the `{uid}` catch-all. Regression test added.
- **Validation:** testing agent — 100% backend (18/18 pytest in `/app/backend/tests/test_throttle_social.py`), 100% frontend viewer journey. No critical/UI bugs.

### Known minor items (non-blocking, from validation)
- Brute-force lockout keyed only on email (targeted-lockout DoS possible) — consider email+IP.
- `verify_link_dev` still returned by `/api/auth/register` — remove once email-send (Resend) is wired.
- `PUT /api/profile/me` does full overwrite; a future partial-PATCH client could clobber list fields.
- `server.py` is ~3411 lines — split into routers (auth/profile/builds/social/sheets/ai/agent) before adding Phase 2+ features.

## Throttle Link social roadmap (pending user go-ahead per phase)
- **Phase 2 (P0):** Build-Help Posts + Community Q&A (post problem w/ photos/budget, community + AI respond)
- **Phase 3 (P1):** Map + Local Discovery (opt-in location, local chat rooms)
- **Phase 4 (P1):** Rides + Route Tracking (GPS ride tracking, group ride planning)
- **Phase 5 (P1):** Clubs + Events (club pages, members, RSVPs)
- **Phase 6 (P2):** Marketplace (user-to-user parts trading w/ reputation gates)
- **Phase 7 (P2):** Reputation, Badges, Calculators (gear ratio, jetting, top speed)
- **Phase 8 (P2):** Mobile app via Capacitor; Monetization (Stripe Pro tiers + affiliate rewriter)

## Test account (verified viewer)
- `rider@throttle.test` / `Throttle123!` — see `/app/memory/test_credentials.md`

## 2026-06 — Mobile Tab Bar + Build-Help Posts (Phase 2)
- Mobile bottom tab bar (Community, Build Help, Build Lab, Assistant), hidden on desktop; suggestion button and toasts sit above it on phones.
- Build-Help posts: title, category tag, problem text, up to 10 photos OR 1 video (Emergent Object Storage). Private to the poster by default; the poster can share/unshare it with the community. Community replies on shared posts.
- AI answer generated once when a post is created (Claude, looks at the first 4 photos, one short paragraph explaining what the part does and why it's needed).
- Endpoints: POST /api/help/media, GET /api/help/tags, GET/POST /api/help/posts, GET/PATCH/DELETE /api/help/posts/{id}, POST /api/help/posts/{id}/replies
- Tested with curl + a mobile/desktop screenshot (testing agent skipped to stay within the 40-credit cap).
- Known: tests/test_engine_db_agent.py has 2 stale asserts expecting /sheets/tabs to require login (it's public now for guest browsing).
- Next: fine-tune existing features (user directive: no new features).

## 2026-06 — Fine-tune pass
- Build-Help AI answer: 2-3 sentences, ≤60 words (max_tokens 160). Verified 57 words.
- Open site: account needed ONLY for saving/sharing builds (+ profile editing/following, which need an identity). Guests can use the AI Assistant (20 msgs/hr/IP), post Build-Help (always community-visible, "Guest rider", 5 posts/hr/IP), upload media (30/hr) and reply (20/hr). Limits in db.guest_usage.
- Mobile polish: SheetViewer + Compatibility headers wrap on phones; admin-only buttons (Find images, New row, cell edit, research wand, Build matrix) hidden from non-admins.
- Stale tests updated; backend suite 53 passed.

## 2026-06 — Code review fixes
- Guest AI chats are now isolated per browser (httponly tl_guest cookie, user_id guest-<token>). Chat client session id uses crypto.randomUUID.
- Build-Help media ids are validated by regex (blocks ../). Media of private posts returns 404 to anyone except the owner until the post is shared.
- CRITICAL: claude-sonnet-4-5-20250929 was retired by the provider, so every AI feature was failing. Switched CLAUDE_MODEL to claude-sonnet-4-6.
- AI failures now return 503 (Cloudflare was swallowing 502 bodies). Chat turns are saved only after the AI succeeds.
- New tests: backend/tests/test_build_help.py. Testing agent iteration_4: 58/58 backend, frontend 100%.
