# Engine DB Agent — PRD

## Status: v0.2 (Multi-user gating + feedback systems)

## Auth & Roles
- **Admin (single user):** `tylorcox2@gmail.com` — hardcoded in `ADMIN_EMAIL` env var
- **Viewer (everyone else):** read-only access to admin's connected sheet + cached data
- **Auth methods:** Google OAuth (Sheets scope) + Email/Password (bcrypt + signed session cookie)
- **Email verification:** link sent by Resend to `/verify`, confirmed with the sign-up password. Never returned or logged
- **Admin sign-in:** Google only; rechecked against `ADMIN_EMAIL` on every request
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
- Role worked out per request: `admin` for ADMIN_EMAIL through Google, else `viewer`
- Google OAuth callback stamps provider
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
- Google OAuth client configured for `https://dyno-parts-lab.preview.emergentagent.com`
- App in OAuth "Testing" mode → add Test Users in Google Cloud Console
