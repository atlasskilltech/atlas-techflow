# ATLAS TechFlow

A team-productivity scorecard system for **Atlas SkillTech University**, tracking the
**IT Team** and the **Internal Tech Team**. It reproduces — exactly — the KPI model,
targets, weights, SLAs, rating bands, status colours and dropdown lists from the two
source Excel scorecards, and can export the live data back into those same workbooks
with every formula, validation and conditional-format intact.

This is a **frontend-only, demo-ready** application. There is no backend: all data lives
in the browser (localStorage) behind a swappable repository layer, and authentication is
a demo provider behind a swappable auth interface. Both are designed so a real MySQL/API
backend and real Google sign-in can be dropped in without touching the UI.

> Built with Next.js (App Router) + TypeScript + Tailwind CSS. Clean, responsive,
> light/dark, accessible.

---

## Tech stack

| Area | Choice |
| --- | --- |
| Framework | Next.js 16 (App Router, Turbopack) |
| Language | TypeScript (strict, no `any`) |
| Styling | Tailwind CSS v4 (the only stylesheet is `app/globals.css`) |
| Charts | Recharts |
| Excel | ExcelJS (client-side) |
| Icons | lucide-react |
| Tests | Vitest |

All application code is `.ts` / `.tsx`. The only CSS file is `app/globals.css`
(the Tailwind import plus the design-token layer). Config files are framework-generated.

---

## Getting started

```bash
npm install
npm run dev
```

Open http://localhost:3000 — you land on the **IT Team** dashboard after signing in.

### Scripts

```bash
npm run dev                 # start the dev server
npm run build               # production build
npm run start               # serve the production build
npm run lint                # ESLint
npm run test                # unit + export-verification tests (Vitest)
npm run test:watch          # tests in watch mode
npm run templates:sanitize  # regenerate the ExcelJS-safe templates (see "Excel export")
```

Quality gates — all pass clean:

```bash
npm run lint && npx tsc --noEmit && npm run build && npm run test
```

---

## Sign-in (Google only)

There are no passwords. Everyone signs in with **Continue with Google**, and only emails
that already exist in `users_techtrack` are let in (anyone else sees "no access").

- **Existing users** sign in with the Google account for their email.
- **New users**: an Admin (any role) or a Manager (own employees) adds the email on the
  **Users** page and picks the role — that person can then sign in with Google straight away.
- The first admin is seeded from `ADMIN_EMAIL` (no password needed).

Server `.env`:

```
GOOGLE_CLIENT_ID=...apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=...
APP_URL=https://techtrack.atlasskilltech.app
# optional: GOOGLE_REDIRECT_URI (defaults to ${APP_URL}/auth/google/callback)
# optional: GOOGLE_ALLOWED_DOMAIN=atlasuniversity.edu.in
ADMIN_EMAIL=you@example.com
AUTH_SECRET=<long random string>
COOKIE_SECURE=true
```

Authorized redirect URI in Google Cloud: `https://techtrack.atlasskilltech.app/auth/google/callback`.

--- | --- | --- | --- |
| `admin@atlas.test` | `Admin@123` | **Admin** | Everything |
| `manager@atlas.test` | `Manager@123` | **Manager** | Edit logs, roster, targets & settings |
| `member@atlas.test` | `Member@123` | **Member** | Add own entries, view everything |

Roles are enforced in the UI only (this is a demo). **Continue with Google** is present,
styled and wired to a stub provider behind the `NEXT_PUBLIC_ENABLE_GOOGLE_AUTH` flag
(off by default, shows a "Coming soon" tooltip).

---

## Portal sync (Software Development)

TechTrack pulls the work the **Software Development** team does in the other
ATLAS portals into the Software Development workspace, automatically, every
2 minutes. It only ever **reads** other projects' data — no code or table of
another project is changed.

**What is read**

| Portal | What | Who gets credit |
| --- | --- | --- |
| CRM (MongoDB) | Support tickets | assignee, agents who replied, who resolved |
| Career Service | Support tickets | assignee, agents who replied, who resolved |
| ATLAS International | Support tickets | assignee, agents who replied, who resolved |
| HRMS | Support tickets | assignee, staff who commented, who resolved |
| ATLAS Dashboard | Staff support tickets | who resolved / acted (status history, by name) |
| GitHub | Commits & pull requests | the author — only people who commit from their own GitHub account |

Only work since **1 July 2026** (`SYNC_SINCE`) by people on the Software
Development roster (matched by email, then name, then the aliases set on the
page) is kept. Everything else is ignored.

**Where it shows**

- **Portal Activity** page (Software Development menu): per-member totals and
  every ticket / commit / PR, with everyone who worked it. Admins and Managers
  also see the sync status of each portal and can link other names / GitHub
  logins to a member.
- Tickets also become rows in the **Bug & Incident Log** (bugs, errors,
  access, untyped issues) or the **Work Item Log** (features, enhancements,
  config, data, integration), badged **Portal sync**, so the existing KPIs,
  scorecards and trends include them. A log row is credited to one person
  (who resolved it, else the assignee, else the latest replier). Hand-entered
  fields on a synced row (story points, ratings) are kept on re-sync.
  Synced rows can't be deleted (they come from the portal).

**Server `.env`**

```
# Turn the background sync on/off and pace it
SYNC_ENABLED=true
SYNC_INTERVAL_MIN=2
SYNC_SINCE=2026-07-01

# READ-ONLY MySQL user for the portals (same server). Falls back to DB_* if unset.
SYNC_DB_HOST=127.0.0.1
SYNC_DB_USER=techtrack_ro
SYNC_DB_PASSWORD=...
# Portal databases (defaults shown)
SYNC_CAREER_DB=atlas_career
SYNC_INTERNATIONAL_DB=diceapp_adobe
SYNC_HR_DB=diceapp_adobe
SYNC_DASHBOARD_DB=atlas

# CRM (MongoDB) — a user with the `read` role on the CRM database
SYNC_CRM_MONGO_URI=mongodb://techtrack_ro:...@127.0.0.1:27017/atlas_crm?authSource=atlas_crm
SYNC_CRM_DB=atlas_crm

# GitHub (read-only token; commits/PRs are read every 15 min)
SYNC_GITHUB_TOKEN=...
SYNC_GITHUB_ORG=atlasskilltech
```

Create the read-only MySQL user once (as a MySQL admin):

```sql
CREATE USER 'techtrack_ro'@'localhost' IDENTIFIED BY '<password>';
GRANT SELECT ON atlas_career.* TO 'techtrack_ro'@'localhost';
GRANT SELECT ON diceapp_adobe.* TO 'techtrack_ro'@'localhost';
GRANT SELECT ON atlas.* TO 'techtrack_ro'@'localhost';
```

A portal whose settings are missing shows **Not connected** and is skipped;
the others keep working. Every portal connection is also switched to
`READ ONLY` and every query has a time limit (`SYNC_QUERY_MS`, 15 s).

**After adding a team member or an alias**, press **Re-sync from start** on the
Portal Activity page so their past work since 1 July is credited.

Tables used (TechTrack's own): `activity_techtrack`, `sync_state_techtrack`,
`sync_identity_techtrack` (plus `records_techtrack` rows with source `sync`).

---

## The two workspaces

A top-level switcher toggles between **IT Team** (`/it/...`) and **Internal Tech Team**
(`/internal/...`). Both share the same page structure and component code; each has its own
data model, KPIs, role groups, logs and targets, mirroring its source workbook.

### Pages (per workspace)

Login · Dashboard · Productivity Matrix · Team Actuals · Individual Scorecard · Trends ·
Logs (one page per log) · Roster · KPI Targets & Settings · Claude Projects · Export.

---

## KPI model

The engine is pure, framework-free TypeScript in `lib/kpi/*` and is unit-tested.

- **Attainment** per KPI = `min(1, actual / target)` when `target > 0`. A KPI with
  `weight = 0` is **N/A** and excluded; a KPI with **no data** is left out and the score
  **re-weights** over the remaining KPIs (exactly as the workbook does).
- **Score** = Σ(attainment × weight) ÷ Σ(weight of KPIs that have data).
- **Rating bands**: Excellent ≥ 90%, Good ≥ 75%, Needs improvement ≥ 60%, else Critical focus.
- **KPI status colours**: green ≥ 90% attainment, amber ≥ 70%, red below.
- **SLA hours**, dropdown **Lists**, targets and weights **per role group and whole team**
  are all seeded from the workbooks and editable in **KPI Targets & Settings**.

The targets/weights/thresholds/SLA tables live in `lib/seed/defaults.ts`; the per-workspace
KPI definitions and log schemas live in `lib/config/it.ts` and `lib/config/internal.ts`.

---

## Architecture: swapping in a real backend

Everything that touches storage or identity is behind an interface, so the UI never changes.

### Data → repository layer (`lib/repo`)

- `lib/repo/types.ts` — the `Repository` interface (get/set per workspace).
- `lib/repo/local.ts` — `LocalStorageRepository`, the demo implementation, exported as the
  `repository` singleton.

To move to **MySQL + an API** (e.g. a CodeIgniter/Node service): implement the same
`Repository` interface with `fetch` calls to your endpoints and export that instance instead.
No page or component imports localStorage directly — they all go through the
`WorkspaceStoreProvider`, which reads/writes via the repository.

### Identity → auth layer (`lib/auth`)

- `lib/auth/google.ts` — Google OAuth (authorization-code flow): builds the consent URL,
  exchanges the code and validates the ID token.
- `app/auth/google/route.ts` → starts sign-in; `app/auth/google/callback/route.ts` → looks the
  email up in MySQL and sets the signed session cookie (`lib/auth/session.ts`).
- `lib/auth/api-provider.ts` — client side: `signIn()` redirects to Google, `currentUser()` reads `/api/auth/me`.

---

## Excel export

Export (from each workspace's **Export** page, or the header button) loads the matching
workbook template, writes the app's data into the **yellow input cells only**, and leaves
all formulas, styling, data validations, conditional formatting and dropdown **Lists**
untouched. Example rows are removed, and the period/scorecard selections are filled in.

- Filenames: `ATLAS_TechFlow_IT_Team_Scorecard_YYYY-MM-DD.xlsx` /
  `ATLAS_TechFlow_Internal_Tech_Team_Scorecard_YYYY-MM-DD.xlsx`.
- A **Download both** option exports both workspaces.
- Pipeline code: `lib/export/excel.ts`. It accepts an injected template loader, so the same
  code is verified in Node by `tests/export.test.ts` (round-trips the file and asserts sheet
  preservation, example-row removal, formula integrity and that real data landed).

### Templates & the ExcelJS chart caveat — important

The source workbooks contain dashboard **charts**, and **ExcelJS cannot read or round-trip
charts** (it throws on load). So there are two copies of each template:

- `templates/*.xlsx` — the **pristine originals** (charts included), kept for provenance.
- `public/templates/*.xlsx` — the **app-served copies**, with chart/drawing parts removed so
  ExcelJS can load them. Everything else is byte-for-byte identical.

`scripts/sanitize-templates.mjs` (run via `npm run templates:sanitize`) performs the
removal surgically at the zip level — it strips only `xl/charts/*` and `xl/drawings/*`
and the references to them, preserving styles, validations, conditional formatting and
every formula. **Re-run it whenever the originals change.**

**Known export limitations**

- Charts are not present in the exported file (see above). The app provides its own
  interactive charts (Recharts) for the on-screen experience.
- ExcelJS writes values, not a live recalculation; formula **cells** are preserved and Excel
  recalculates them on open.

---

## Demo readiness

Seeded demo data, loading skeletons, empty states, toasts, form validation, confirm dialogs
for deletes, a responsive sidebar that becomes a drawer on mobile, the workspace switcher, a
user menu, breadcrumbs, and **Reset demo data** in Settings. The brand wordmark is
**ATLAS TechFlow** with the tagline *Atlas SkillTech University*, in a blue/indigo palette.

### Seed data

Seed JSON is served from `public/seed/{it,internal}.json` (kept out of the JS bundle) and
built into per-workspace state by `lib/seed/seed.ts`. The demo period is **November 2026**
(data spans Jul–Nov 2026). Every third item in each workspace's primary project log is
marked **Claude-managed** so the Claude Projects page and source badges have content.

---

## Responsive & accessible

Laid out for 360 / 768 / 1280 px. Tables scroll horizontally (and collapse to cards where it
helps) on small screens; the nav becomes a drawer; forms are touch-friendly. Inputs have
labels, focus states and ARIA attributes; light and dark themes are both first-class and
there is no flash of the wrong theme on load.

---

## Folder structure

```
app/
  layout.tsx                 root layout (theme script, providers)
  page.tsx                   redirect → /it/dashboard
  globals.css                the only stylesheet (Tailwind + design tokens)
  login/page.tsx
  [workspace]/               it | internal
    layout.tsx               auth guard + app shell
    dashboard, matrix, actuals, scorecard, trends,
    logs/[log], roster, targets, claude, export
components/
  ui/                        button, card, badge, field, modal, confirm, toast, misc
  providers/                 theme, auth, workspace-store, index
  layout/                    app-shell, nav, workspace-switcher, user-menu, theme-toggle
  kpi/                       score-ring, controls, format
  charts/                    Recharts wrappers
  logs/                      log-table, log-form, csv-import
  brand.tsx, export/header-export.tsx
lib/
  types.ts, utils.ts
  kpi/                       calc, derive, engine, periods, context (+ tests)
  config/                    it, internal, index (KPI + log schemas)
  seed/                      defaults, seed
  repo/                      types (interface), api (MySQL via /api/workspace), ops (per-entry changes)
  auth/                      types, test-provider, google, permissions, accounts, index
  log/                       describe, csv
  export/                    excel (ExcelJS pipeline)
scripts/
  sanitize-templates.mjs     makes the ExcelJS-safe public/templates copies
templates/                   pristine source workbooks (with charts)
public/
  templates/                 ExcelJS-safe workbook templates (served)
  seed/                      it.json, internal.json
tests/                       seed + export verification (Vitest)
```

---

## Design decisions & notes

- **Hard constraints over stated stack.** The project brief fixed the stack as
  Next.js + TypeScript + Tailwind, frontend-only. The separately stated preference
  (Node / PHP CodeIgniter / MySQL) is accommodated by the swappable repository and auth
  interfaces above, which a CodeIgniter+MySQL API can implement without UI changes.
- **Repository + AuthProvider interfaces** were chosen specifically so the demo (localStorage
  / test auth) and a real backend are interchangeable.
- **Seed as static JSON** in `public/` keeps the ~0.9 MB of demo rows out of the JS bundle.
- **Demo period = Nov 2026** because the seeded rows span Jul–Nov 2026; trends show the
  12-month window and a month's score appears only once the month is complete.
- **Charts stripped from export templates** — unavoidable with ExcelJS; documented above and
  reproducible via `npm run templates:sanitize`.
- **Seed remarks cleared** — the source workbooks tag every sample row's Remarks with
  `EXAMPLE - delete`; that marker is stripped from the seed so it neither shows in the UI nor
  re-appears on export.
- **UI-only role enforcement** — appropriate for a frontend demo; a real backend must enforce
  authorization server-side.

---

## Testing

```bash
npm run test
```

Covers the KPI engine (attainment, re-weighting, rating/status thresholds), the derived-field
and red-row rules, seed integrity, and a full Excel export round-trip (`tests/export.test.ts`).
