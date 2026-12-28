# ATLAS TechFlow (TechTrack)

A team-productivity scorecard system for **Atlas SkillTech University**. Each team logs its
work (tickets, bugs, work items, projects…), and TechFlow turns those logs into KPIs,
scorecards, a productivity matrix and trends. It keeps the KPI model, targets, weights,
SLAs, rating bands and dropdown lists of the original Excel scorecards, and can export
live data back into those workbooks with formulas, validations and formatting intact.

It is a full-stack **Next.js** app: the UI and the API (Route Handlers) run in one Node.js
process, data is stored in **MySQL**, sign-in is **Google only**, and the work of the
Software Development team is pulled in automatically from the other ATLAS portals and GitHub.

---

## Tech stack

| Area | Choice |
| --- | --- |
| Framework | Next.js 16 (App Router, Turbopack), React 19 |
| Language | TypeScript (strict) |
| Styling | Tailwind CSS v4 (the only stylesheet is `app/globals.css`) |
| Database | MySQL (`mysql2`), MongoDB read-only for the CRM sync |
| Auth | Google OAuth 2.0 + a signed, HTTP-only session cookie |
| Charts | Recharts |
| Excel | ExcelJS |
| Email | SendGrid (optional, for invite emails) |
| Icons | lucide-react |
| Tests | Vitest |
| Hosting | EC2 + PM2, deployed by GitHub Actions |

---

## Getting started

```bash
npm install
cp .env.example .env   # or create .env by hand, see "Configuration"
npm run dev
```

Open http://localhost:3000 and sign in with Google. The app creates its own tables
(`*_techtrack`) on first use; `scripts/db-migrate.mjs` does the same explicitly.

### Scripts

```bash
npm run dev                 # dev server
npm run build               # production build
npm run start               # serve the production build
npm run lint                # ESLint
npm run test                # unit + export tests (Vitest)
npm run test:watch          # tests in watch mode
npm run templates:sanitize  # regenerate the ExcelJS-safe templates (see "Excel export")
node scripts/db-migrate.mjs # create / verify the database tables
```

Quality gates (also run by CI before every deploy):

```bash
npm run lint && npx tsc --noEmit && npm run test && npm run build
```

---

## Configuration (server `.env`)

```
# App
APP_URL=https://techtrack.atlasskilltech.app
AUTH_SECRET=<long random string>       # REQUIRED in production — signs sessions, encrypts saved keys
COOKIE_SECURE=true

# MySQL
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=...
DB_PASSWORD=...
DB_NAME=...
# optional: DB_CONNECTION_LIMIT=10, DB_QUEUE_LIMIT=0, DB_CONNECT_TIMEOUT_MS=10000

# Google sign-in
GOOGLE_CLIENT_ID=...apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=...
# optional: GOOGLE_REDIRECT_URI (defaults to ${APP_URL}/auth/google/callback)
# optional: GOOGLE_ALLOWED_DOMAIN=atlasuniversity.edu.in
ADMIN_EMAIL=you@example.com            # first Super Admin, seeded on first sign-in
SUPER_ADMIN_EMAILS=                    # optional: comma list, always Super Admin when they sign in

# Google Calendar in the right sidebar (optional) — see "Google Calendar" below
GOOGLE_SERVICE_ACCOUNT_JSON=           # the service account's JSON key, as is or base64

# Invite emails (optional)
EMAIL_PROVIDER=sendgrid
SENDGRID_API_KEY=...
EMAIL_FROM=no-reply@example.com
EMAIL_FROM_NAME=ATLAS TechTrack

# Brand assets (optional)
NEXT_PUBLIC_BRAND_BASE=https://<bucket>.s3.amazonaws.com/brand
```

### Google Calendar

The right sidebar (bell in the header) has a **Calendar** tab that shows each person
their **own** Google Calendar for the next 7 days, read-only. Nobody has to press
"Allow": a service account reads the calendar on the signed-in person's behalf.

1. Google Cloud console → create a service account → create a JSON key. Put the whole
   JSON (or its base64) in `GOOGLE_SERVICE_ACCOUNT_JSON`. Enable the **Google Calendar API**
   in that project.
2. Google Admin console (a Workspace super admin) → Security → Access and data control →
   API controls → **Domain-wide delegation** → Add new: the service account's
   **Client ID**, scope `https://www.googleapis.com/auth/calendar.readonly`.
3. Set `GOOGLE_ALLOWED_DOMAIN=atlasuniversity.edu.in` so only university accounts are
   looked up.

Without the key the tab says the calendar isn't connected. Everything else works.

### Notifications

When a ticket (Work Item) is raised, each assignee and requester gets an in-app
notification (not the person who raised it). New ones pop up top-right, one at a time,
for 5 seconds, and stay in the sidebar's **Notifications** tab; a click opens the ticket.
They are stored in `notifications_techtrack`, keyed by e-mail.

Ticket **e-mails** (Work Item Log) are not sent while a ticket is **To do**: not when it is
raised, not for files added, not when it is moved back to To do. The first mail goes when
its status moves on (In progress, Done …).

### TARA finding your open work

"What are my open work items?" searches the work-item log with `mine` + `open`: every status
that is not done (To do, In progress, In review, On hold …) — no entry has the status "open" —
and "mine" matches the person's roster name OR their account name in any person field
(Assigned to, Requested by …). Portal tickets are asked with `open` too. Every entry found is
listed under TARA's reply as a link that opens it (`/<team type>/logs/<log>?open=<id>`; a
portal ticket opens its own portal URL). Links are kept with the message (`links` column) and
returned to IntelligenceOS as absolute URLs.

### TARA's page (ATLAS Agent Page Standard)

`/<team type>/agent` (sidebar: **TARA**) is TARA's full page: the shared ATLAS agent page kit
(`public/agent-ui/atlas-agent-ui.js|css`, copied **unchanged** from atlas-Intelligence-os — never
edit them here; re-copy to update) mounted from a small React wrapper
(`components/agent/agent-page.tsx`) inside TechTrack's own layout. Every other page shows the kit's
floating launcher, which opens the page as a slide-over (`?embed=1`). Deep links: `?chat=<id>`,
`?open=waiting`.

The page reads the contract at **`/<team type>/agent/ui/…`** (`lib/agent/page/adapter.ts`, mapped
onto TARA's chat engine, chats, cards / proposals, owner rule, missions, activity, brain, memory and
notifications, with the same permission checks as `/api/agent/*`): `boot`, `status`, `prefs`, `ask`,
`proposals/:id/confirm|cancel`, `feedback`, `history`, `waiting`, `inbox`, `missions`, `automations`,
`activity`, `memory`, `noticed`, `transcript`, plus `policy` (owner / backup / Super Admin) and
`page-mode`. New tables: `agent_prefs_techtrack` (per-person mode, Ask me first / Just do it, reply
and speech language, speed), `agent_memory_techtrack` (What I remember: about you / rules for
everyone), `agent_feedback_techtrack` (👍 / 👎; a correction is also kept in the person's memory);
new columns `agent_chats_techtrack.kind|pinned`, `agent_missions_techtrack.may_prepare`.

- **Rollback (one release)**: `AGENT_PAGE_CLASSIC=1` shows the classic floating chat panel on every
  page again (the page then points to it).
- No AI key → **Basic mode** (fixed answer + setup steps for admins); key refused / AI unreachable →
  **Offline** (probe cached 60 s).
- Chats are kept until the person deletes them; Admins can read anyone's chat (read-only).
- Missions on the page: hourly, every day or weekdays (Mon–Fri, IST); weekly / monthly are refused.

### TARA's brief on the Productivity Matrix

One AI call per period writes a brief on the whole team and a next step for every member
(`lib/kpi/insights.ts`, `/api/workspace/<type>/insights`), shown on the Matrix, in its drill-down and
on the Individual Scorecard. It is written by itself when a manager opens the Matrix and there is no
brief yet, or the numbers changed since an earlier day; **Update** rewrites it. It is saved in
`agent_settings_techtrack` (`matrix_ai:…`).

- The KPI engine computes every figure. A sentence with a figure that is not in the data is dropped.
- People are sent to the AI as M1, M2 …, never by name.
- Admins and Managers see everyone's advice; a Standard User sees only their own (like reviews).
- A score resting on under half of its KPI weight is marked **Thin data** and not judged. "Bugs
  resolved" below target with no open bugs assigned is reported as a target to review.
- No AI key: the same places show a next step worked out from the numbers alone.

### Remarks written by AI

In the Work Item Log form, **Write with AI** under Remarks drafts them from the work item title, or
tidies what is already typed (**Improve with AI**); **Undo** brings the old text back. Nothing is saved
until the person saves the entry. The AI gets the title, the typed remarks, platform, work type and
status, no names from other fields. A line with a number or link that is not in the entry is dropped (`lib/log/remarks-ai.ts`).

### TARA raising a ticket

TARA (**T**echnology **A**ssistant for **R**equests & **A**ctions) is the TechTrack agent,
named and drawn like the other ATLAS agents on IntelligenceOS (AILA, KAIRO, VOYA, NOVA,
MIRA, SAGE, ARYA, ORIN, IRIS, LYRA, NEXUS). Avatar: `public/agents/tara.svg` (the same file is
in `atlas-Intelligence-os/public/agents`). Her voice defaults to OpenAI `nova` (`AI_TTS_VOICE`).

She raises a ticket the way AILA raises a CRM support ticket: the person just describes the
issue, and TARA decides the details — a clear title (system first), structured remarks
(Issue / Expected / Details, also from a screenshot), the work type, and the platform when the
system is named (matched word for word against the Platform list). **Requested by** is the
person themself, found in HRMS by e-mail (else exact name) with their department, unless they
say it is for someone else. She asks only what she can't work out — usually just the Platform,
with tap-to-answer buttons. It is always raised in the team type the person is on, in that
type's ticket / work-item log, as a **card the person confirms** — like every other change
(ATLAS Agent Page Standard B1; until Dec 2026 a new ticket was saved with no Confirm). Only when
the person chose **Just do it** on TARA's page *and* the page policy lets their role (Manage →
IntelligenceOS → "TARA's page: Just do it and daily limits"; nobody by default) is a new ticket
saved straight away. Today's date, status
**To do** and **Assigned to** = the person themself are set by the app. Spelling mistakes,
initials and first names are matched to the real choices (`lib/agent/fuzzy.ts`). Since the
ticket starts as To do, no e-mail goes out until its status moves on. Updates and deletes
still need Confirm. The Add form also starts with **Assigned to** = the person adding the entry.

### TARA on ATLAS IntelligenceOS (Agent API)

TARA is a portal agent of ATLAS IntelligenceOS, like AILA (CRM) or MIRA (HRMS). TechTrack serves
the ATLAS Agent API (`atlas-agent-api/1`) at **`${APP_URL}/agent-api`**:

| Action | Route | Scope | What it does |
|---|---|---|---|
| `ask_tara` | `POST /ask` `{ question, teamType? }` | ask | TARA answers / raises a ticket as the named person |
| `tara_brain` | `GET /brain` | read | Open / overdue / unassigned work per team type, who holds it, this week's flow, open portal tickets, observations |
| `tara_memory` | `GET /memory` | read | Team types, logs, fields, dropdown values (no personal values) and TARA's rules |
| `tara_activity` | `GET /activity` | read | Status, today's counts, recent activity (Admins: org view; others: their own) |
| `search_work_items` / `count_work_items` | `GET /work-items`, `/work-items/count` | read | TARA's own search / count tools |
| `list_pending_actions` | `GET /actions/pending` | approve | What TARA's missions prepared by herself and still waits, that the named person may decide |
| `approve_action` / `reject_action` | `POST /actions/{actionId}/approve` · `/reject` `{ note? }` | approve | Decide one AS the named person (owner / backup / Super Admin); 403 / 409 / 404 |

- **Keys**: a Super Admin creates them on **Manage → IntelligenceOS** (`atl_…`, shown once, only
  the sha256 kept; scopes `read`, `ask` and `approve`; optional expiry; revoke at once). Then in
  IntelligenceOS → Connectors → Connect project pick **ATLAS TechTrack · TARA** and paste it.
- **Always a person**: every call except `/manifest` and `/health` must carry
  `X-IntelligenceOS-User` (403 `USER_REQUIRED` otherwise; unknown e-mail → plain 403). The work
  runs inside `runAs(person)` (`lib/intos/acting.ts`), so `currentUser()` is that person and every
  route it reaches applies their own role rules — never an admin, never the key's issuer.
- Every change asked for through IntelligenceOS — a new ticket too, unless the person's Just do it
  is on — becomes a card in the person's TARA chats ("IntelligenceOS: …") to confirm in TechTrack;
  the answer's `link` opens that chat (`/<team type>/agent?chat=<id>`).
- TARA's activity (`agent_activity_techtrack`, 7 days, no personal values in titles) records
  every answered question and raised / prepared entry, from the chat and from IntelligenceOS.
- Rate limit: `INTOS_RATE_PER_MIN` per key (default 120).
- **Approvals (IntelligenceOS §2d)**: only `agent_proposals_techtrack` rows are proposals — the
  changes a mission prepared by itself that wait for TARA's owner (a chat card is the asker's own
  Confirm and is not listed). Their deep link is `/<team type>/agent?open=waiting` (the old
  `/<team type>/intelligence-os?proposal=<id>` redirects there). IntelligenceOS lists them and
  decides them through `decideProposal` — the same path as the IntelligenceOS page in TechTrack —
  AS the named person. Signed `action.proposed` / `action.decided` events go out (detached) when a
  proposal is created, decided (here or there), expired or done. Labels (`lib/agent/proposal-wire.ts`):
  new entry `task`, assignee-only change `assign`, status change `stage`, other change `update`,
  delete `delete`; `external` + not reversible when the entry is pushed to a connected portal;
  `count` 1. A reject note is kept (`decision_note`); the same fix (`dedupe_key`) is not proposed
  again while one waits or for 14 days after a person rejected it.
- **Goal missions**: TARA's standing missions are the daily analysis (07:00 IST; may prepare
  changes — auto-run or waiting, per the Autonomy setting), the hourly watcher (alerts) and the
  nightly eval (no data). The hourly watcher also PROPOSES the one clear fix it can see — an open
  entry with nobody assigned, on one platform whose Platform owner is in the Platform Health Log →
  assign that owner (`lib/agent/watcher-fixes.ts`; origin `watcher`, one proposal per entry, always
  waiting for a person). The daily analysis gets the last 14 days' rejections, with their notes, in
  its context before it proposes.
- **Email Log & Block List (contract v1)**: IntelligenceOS registers with `POST /connect`
  `{ callbackUrl, webhookSecret }` (stored in `agent_settings_techtrack` key `intos_events`, the
  secret encrypted) and then receives signed `email.sent` events (`x-atlas-signature: sha256=<hex
  HMAC of the raw body>`) for every e-mail TechTrack sends — batched every ~30 s / 50 rows, no
  bodies, never blocking a send. It pushes its block list to `POST /email-blocklist`
  `{ version, blocked: [{ email, reason, by, at }] }` (the IntelligenceOS key, no person needed);
  the push REPLACES the list (key `email_blocklist`). Every send goes through ONE choke point,
  `guardedSend` in `lib/email/sendgrid.ts`: blocked addresses are removed from to / bcc (the Tech
  copy included), and a mail with nobody left is not sent (logged `blocked`). Reads fail open.

Portal-sync settings are listed under [Portal sync](#portal-sync-software-development).

> If `AUTH_SECRET` is missing in production, the server refuses to sign or accept
> sessions (everyone is signed out) instead of falling back to a public default key.

---

## Sign-in (Google only)

There are no passwords. Everyone signs in with **Continue with Google**, and only emails
that already exist in `users_techtrack` are let in (anyone else sees "no access").

- **New users**: an Admin (any role) or a Manager (their own employees) adds the email on
  the **Users & Teams** page; that person can then sign in with Google straight away. An
  invite email is sent when SendGrid is configured.
- The first Super Admin is seeded from `ADMIN_EMAIL`; anyone in `SUPER_ADMIN_EMAILS` is made Super Admin when they sign in.
- Authorized redirect URI in Google Cloud: `${APP_URL}/auth/google/callback`.

Flow: `app/auth/google/route.ts` starts sign-in → `app/auth/google/callback/route.ts`
checks the email in MySQL and sets the signed session cookie (`lib/auth/session.ts`).
Every API call re-reads the user from the database (`lib/auth/guard.ts`), so role changes
and deletions take effect immediately.

---

## Roles, teams and team types

| Role | Can do |
| --- | --- |
| **Admin** | Everything, in every team: users, teams, team types, portal connections, clearing data |
| **Manager** | Leads one team: edits its logs, roster, targets and reviews; adds/edits/removes their employees |
| **Employee** (`Member`) | Works in their own team: adds and edits **their own** log entries, sees the team dashboards |

- **Teams** — an Admin creates any number of teams and gives each one a Manager.
- **Team types** — each team has a type, which decides its KPIs, logs and targets. Two are
  built in (**IT Team** `/it/...` and **Internal Tech Team** / Software Development
  `/internal/...`, defined in `lib/config/*.ts`); Admins create more without code in the
  **Team Type Builder** (`/[type]/team-types`, stored in `team_types_techtrack`).
- Managers and employees are locked to their own team's pages and data.

**Enforced on the server**, in the Route Handlers under `app/api` (the UI hides the same
things, but the API is the real check):

- every route requires a valid session; Admin-only actions return 403 for others;
- a non-Admin can only read or change their own team type's data;
- employees can only add entries credited to themselves and edit their own entries, can't
  import, delete, change the roster, targets or reviews, and only receive their own
  performance reviews;
- an entry's `source` can't be faked: portal-synced rows stay synced and can't be deleted.

### Pages (per team type)

Dashboard · Productivity Matrix · Team Actuals · Individual Scorecard · Trends ·
Portal Activity (Software Development) · Logs (one page per log) · Team Roster ·
KPI Targets & Settings · Claude Projects · Export · Users & Teams · Team Types (Admin).

Employees land on their team's main log and don't see the Manage pages.

---

## Portal sync (Software Development)

TechTrack pulls the work the **Software Development** team does in the other ATLAS portals
into its workspace, automatically, every 2 minutes. It only ever **reads** other projects'
data — no code or table of another project is changed.

| Portal | What | Who gets credit |
| --- | --- | --- |
| CRM (MongoDB) | Support tickets | assignee, agents who replied, who resolved |
| Career Service | Support tickets | assignee, agents who replied, who resolved |
| ATLAS International | Support tickets | assignee, agents who replied, who resolved |
| HRMS | Support tickets | assignee, staff who commented, who resolved |
| ATLAS Dashboard | Staff support tickets | who resolved / acted (status history, by name) |
| GitHub | Commits & pull requests | the author (people who commit from their own GitHub account) |

Only work since **1 July 2026** (`SYNC_SINCE`) by people on the Software Development roster
(matched by email, then name, then aliases) is kept.

**Two ways to connect a portal**

1. **Connector API (preferred)** — an Admin enters the portal's API address and key on
   **Portal Activity → Connections** (GitHub: organisation + token). Keys are stored
   encrypted with `AUTH_SECRET` (AES-256-GCM) and never sent back to the browser.
2. **Read-only database (fallback)** — used for a portal with no saved connection, from the
   `SYNC_*` settings below. Every connection is set to `READ ONLY` and every query has a time
   limit.

**Attachments on log entries**

Any log entry (e.g. a Work Item) can carry files: a reference screenshot or document when it
is raised, a screenshot of the fix when it is done. In the entry form, choose files, drag them
in, or paste a screenshot (Ctrl+V). Images, PDF, Word, Excel, PowerPoint, text, CSV and ZIP,
up to 50 MB each, 10 per save, 30 per entry. Files are stored in MySQL
(`attachments_techtrack`, `lib/attachments/`) and are uploaded first, then joined to the entry
when it is saved (a file left behind by a cancelled form is removed after a day). On the Work
Item Log, the files added in a save go out with that save's ticket mail as attachments (up to
about 18 MB per mail; anything larger is listed by name, to open in TechTrack). Adding files
without changing the status sends a "Files added" mail. Anyone who can open the workspace can
view the files; the person who attached a file, or a manager, can remove it. A 📎 count shows
next to the entry in the table. If a proxy sits in front of the app, its request size limit
must allow 50 MB uploads (e.g. nginx `client_max_body_size 52m;`). Files sent to a portal by the two-way ticket sync stay at 10 MB each (the portal contract).

**Where it shows**

- **Portal Tickets** page: every ticket from every connected portal, whoever worked it and
  whatever its status (stored in `portal_tickets_techtrack`; KPIs never read it). The server
  decides who sees what (`lib/tickets/visibility.ts`): Super Admin and Admin see all; a Manager
  sees their team's tickets (worked by or raised by a team member, whoever assigned them) and
  their own; a Standard User sees tickets assigned to them and the ones they raised. Filters:
  view (Assigned to me / Raised by me / My team), portal, status, priority, type, assignee,
  requester, date range, overdue, unassigned — remembered per person on the device.
- **Log filters**: every log (Work Item Log included) filters on any dropdown field, source,
  a date range and red rows, with removable filter chips; remembered per person and log.
- **Portal Activity** page: per-member totals and every ticket / commit / PR; Admins and
  Managers also see each portal's sync status and can link other names / GitHub logins.
- Tickets also become rows in the **Bug & Incident Log** or **Work Item Log**, badged
  **Portal sync**, so the KPIs include them. Hand-entered fields (story points, ratings) are
  kept on re-sync.
- A ticket's due date (TAT) becomes the work item's **Committed date**, so *Work items on
  time* is measured for synced work too.
- **Releases = UAT → Production.** Every successful run of a repo's **Promote to Production**
  workflow (`promote-to-prod.yml` in the `uat-*` repos, which pushes `staging` to the
  production repo) becomes a **Release Log** row: released by whoever ran it, developers =
  team members whose commits it shipped (since the previous promotion), platform = the portal
  the repo serves (`uat-crm` → CRM, `uat-hr` → HRMS, … see `REPO_PLATFORMS` in
  `lib/sync/map.ts`). `SYNC_RELEASE_WORKFLOW` (a regex) overrides which workflow counts.
  Repos that are **live straight from `staging`** (`uat-hr`, `uat-international`,
  `uat-webinsight`; add more with `SYNC_DIRECT_DEPLOY_REPOS`) have no promotion step, so each
  successful run of their deploy workflow started by a push is a release. Push deploys of any
  other repo are not releases. The GitHub token
  needs read access to **Actions**; the Connections **Test** button checks it. Type and outcome
  are only filled while blank.
- **Platform uptime from Web Insights.** Connect **Web Insights (uptime)** on Portal Activity →
  Connections with its Agent API address (`https://<host>/api/agent-api`) and a key with the
  `operations.read` scope. Web Insights only keeps each site's current state, so every sync
  TechTrack reads it and adds the time since its last look to the state it saw then
  (`uptime_techtrack`, one row per site per month; degraded counts as up). Each month every
  platform gets a **Platform Health Log** row with uptime, unplanned incidents and downtime
  minutes, credited to the owner set in **KPI Targets & Settings → Platform owners**. Only
  monitored production sites count (not UAT / staging). Backups, patches and cost: next item. A row with none of them is "no data" for compliance, not a fail.
  **Productivity Matrix → Set up platforms** does both in one place: each platform's owner
  (suggested from the last 90 days' releases and work) and the month's backup / patch / cost
  checks. An owner set late is also credited with earlier months nobody owned. A month's row counts
  whenever the month overlaps the chosen period (the exported workbook's own formulas still need
  the 1st of the month to be inside it).
- **No reading = taken as up** (`lib/sync/uptime-fill.ts`). Every platform with an owner gets an
  uptime for the current month. A site filed under another spelling ("admission_portal" /
  "Admission Portal") gives its reading; with none, the platform is taken as up: 100%, marked
  *Taken as up* and in the row's remarks. A real reading, or one typed by hand, replaces it. Earlier
  months are not filled. Portal Activity → Connections lists which platforms are read and which assumed.
- **Backups, patches and cost from AWS and GitHub** (`lib/sync/infra-*.ts`), once a day and on **Sync
  now**, for every platform that has an owner. What can't be read stays blank, and a value a person
  changed is kept. The last check and its problems are listed under Portal Activity → Connections.
  - *Backups verified*: every volume (EBS snapshot, AWS Backup included) and RDS database of the
    platform was backed up in the last 8 days. A backup exists; it is not a restore test. A dump
    copied to S3 is not seen: confirm those by hand.
  - *Patches on time*: no critical Dependabot alert open over 7 days and no high one over 30, and no
    security patch missing on servers that report to Systems Manager Patch Manager.
  - *Cloud cost*: the month so far by the `Platform` cost tag, before credits. The budget is typed
    once and carried to the next month.
  - **AWS set-up**: an IAM user with only this policy, its access key saved on Connections → AWS:
    ```json
    { "Version": "2012-10-17", "Statement": [{ "Effect": "Allow", "Resource": "*", "Action": [
      "ec2:DescribeInstances", "ec2:DescribeSnapshots", "rds:DescribeDBInstances", "rds:DescribeDBClusters",
      "ssm:DescribeInstancePatchStates", "ce:GetCostAndUsage" ] }] }
    ```
    Tag servers and databases `Platform` = the platform's name here; `CRM + HRMS` when two share it
    (cost split equally), `Shared` for one every owned platform uses. Switch the tag on under
    Billing → Cost allocation tags. Each cost read costs about US$0.01.
  - **GitHub set-up**: turn on Dependabot alerts in the repos and give the saved token read access to
    *Dependabot alerts*.
- **Platform owners** come from the HRMS employee master, one or several per platform, each credited.
  Someone who is not on the team roster can own a platform but has no matrix row to score.

**Settings**

```
SYNC_ENABLED=true
SYNC_INTERVAL_MIN=2
SYNC_SINCE=2026-07-01
# optional: SYNC_SOURCES=crm,github   (only these), SYNC_BATCH, SYNC_MAX_BATCHES, SYNC_QUERY_MS=15000

# Database fallback — READ-ONLY MySQL user (falls back to DB_* if unset)
SYNC_DB_HOST=127.0.0.1
SYNC_DB_USER=techtrack_ro
SYNC_DB_PASSWORD=...
SYNC_CAREER_DB=atlas_career
SYNC_INTERNATIONAL_DB=diceapp_adobe
SYNC_HR_DB=diceapp_adobe
SYNC_DASHBOARD_DB=atlas

# CRM (MongoDB) — a user with the `read` role
SYNC_CRM_MONGO_URI=mongodb://techtrack_ro:...@127.0.0.1:27017/atlas_crm?authSource=atlas_crm
SYNC_CRM_DB=atlas_crm

# TARA (the TechTrack agent: chat + raise tickets by talking) — OpenAI
AI_API_KEY=sk-...          # OPENAI_API_KEY is read too
# optional: AI_MODEL=gpt-4o-mini; AI_VISION_MODEL=gpt-4o-mini is used for a question with a picture when AI_MODEL is text-only
# Pictures (PNG, JPG, WebP, GIF — never SVG): at most 4 a question, 8 MB each; read in memory, never stored
# Voice (the orb screen): AI_TTS_MODEL=gpt-4o-mini-tts, AI_TTS_VOICE=nova, AI_STT_MODEL=whisper-1
# Chats are saved per user in agent_chats_techtrack / agent_messages_techtrack.

# GitHub (if not set in the UI) — read-only token; read every 15 min
SYNC_GITHUB_TOKEN=...
SYNC_GITHUB_ORG=atlasskilltech
# optional: SYNC_GITHUB_REPOS=repo-a,repo-b, SYNC_GITHUB_INTERVAL_MIN=15
# Commits come from the default branch only, except ATLAS_DASHBOARD (every branch);
# optional: SYNC_GITHUB_ALL_BRANCH_REPOS=repo-c adds more every-branch repos
```

Read-only MySQL user (run once as a MySQL admin):

```sql
CREATE USER 'techtrack_ro'@'localhost' IDENTIFIED BY '<password>';
GRANT SELECT ON atlas_career.* TO 'techtrack_ro'@'localhost';
GRANT SELECT ON diceapp_adobe.* TO 'techtrack_ro'@'localhost';
GRANT SELECT ON atlas.* TO 'techtrack_ro'@'localhost';
```

**After adding a team member or an alias**, press **Re-sync from start** on the Portal
Activity page so their past work is credited.

---

## Database

All tables belong to this project and end in `_techtrack` (schema: `lib/db/schema.sql`):

| Table | Holds |
| --- | --- |
| `users_techtrack` | users, role, team |
| `teams_techtrack` | teams and their manager |
| `team_types_techtrack` | custom team types from the builder |
| `workspaces_techtrack` | per team type: settings, targets, lists, period |
| `records_techtrack` | every log entry (`source`: manual / claude / sync) |
| `roster_techtrack` | team roster (linked to users by email) |
| `reviews_techtrack` | individual performance reviews |
| `activity_techtrack` | synced portal tickets / commits / PRs |
| `sync_state_techtrack`, `sync_identity_techtrack`, `sync_connections_techtrack` | sync cursors, aliases, saved connections |

Writes go through `POST /api/workspace/[id]` as **one small change at a time**
(`lib/repo/ops.ts`), so people working at the same time never overwrite each other.

---

## KPI model

The engine is pure, framework-free TypeScript in `lib/kpi/*` and is unit-tested.

- **Attainment** per KPI = `min(1, actual / target)` when `target > 0`. A KPI with
  `weight = 0` is **N/A** and excluded; a KPI with **no data** is left out and the score
  **re-weights** over the remaining KPIs (exactly as the workbook does).
- **Switching KPIs on/off**: in KPI Targets & Settings each KPI has an *Applies* switch per
  role. Off = weight 0 (N/A); its weight is shared out over the KPIs still on so the role stays
  at 100%, and switching it back on restores its weight (`lib/kpi/weights.ts`).
- **N/A for one person**: *Not applicable — by person* has a switch per team member and KPI
  (stored as `memberNa` in the workspace config). Off shows N/A for that person only and their
  score re-weights over the rest.
- **Score** = Σ(attainment × weight) ÷ Σ(weight of KPIs that have data).
- **Rating bands**: Excellent ≥ 90%, Good ≥ 75%, Needs improvement ≥ 60%, else Critical focus.
- **KPI status colours**: green ≥ 90% attainment, amber ≥ 70%, red below.
- **Stakeholder rating** = the average requester rating (1-5) of the work items completed and
  bugs / incidents resolved in the period. A resolved ticket nobody rated counts as **5/5**
  (problem resolved), old tickets included. Portal ratings (CSAT) are kept on bug rows too, and
  both logs show the number used in a *Rating counted* column. Tickets a portal closed as
  invalid are not counted.
- **Rating request e-mail** (going forward; needs SendGrid and `APP_URL`; `RATING_MAILS=false`
  turns it off): when a portal ticket is resolved, its requester gets one "How did we do?" mail
  with 1-5 links (address from the portal, else HRMS by name). A Work Item marked **Done** in
  TechTrack adds the same links to the requester's "Ticket resolved" mail. The links open
  `/rate/<token>` (no sign-in; the link is signed with `AUTH_SECRET` and works 30 days), where
  they confirm the score and can add a comment. Only tickets resolved in the last 24 hours are
  asked, each once.
- **Filled automatically after every sync** (`lib/kpi/autofill.ts`), for synced and typed
  entries alike; a value someone changes by hand is kept:
  - Work Item **Story points** and, when there is no due date, **Committed date** (date
    created + turnaround days), both from the work type (**KPI Targets & Settings → Work type
    rules**).
  - Release **Post-release defects (7 days)** and **Critical defect within 7 days**: bugs on
    the release's platform reported in the 7 days after it went live (P1 = critical; "No"
    once the 7 days are over).
- **SLA hours**, dropdown **Lists**, targets and weights **per role group and whole team**
  are all seeded from the workbooks and editable in **KPI Targets & Settings**.

The targets/weights/thresholds/SLA tables live in `lib/seed/defaults.ts`; the per-workspace
KPI definitions and log schemas live in `lib/config/it.ts` and `lib/config/internal.ts`.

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

## Deployment

`.github/workflows/work.yml` runs on every push to `main`:

1. **checks** — `npm ci`, lint, type check, tests and build. If any fails, nothing is deployed.
2. **deploy** — SSHes to EC2, pulls `main`, `npm ci`, `npm run build`, `pm2 restart atlas-techflow`.

Other workflows (manual): **DB Migrate** (`db-migrate.yml`) and **Upload brand assets**
(`upload-brand.yml`).

Repository secrets: `EC2_HOST`, `EC2_USER`, `EC2_SSH_KEY`, and — recommended —
`EC2_KNOWN_HOSTS`, the server's host key (output of `ssh-keyscan -t ed25519 <EC2 host>`).
With it, the workflows verify the server's identity; without it they still work but log a
warning.

---

## Folder structure

```
app/
  layout.tsx, page.tsx, globals.css
  login/                     Google sign-in page
  auth/google/               OAuth start + callback
  api/                       Route Handlers: auth, users, teams, team-types, workspace, sync
  [workspace]/               one team type (it | internal | custom id)
    layout.tsx               auth guard + app shell
    start, dashboard, matrix, actuals, scorecard, trends, activity,
    logs/[log], roster, targets, claude, export, users, team-types
components/                  ui, providers, layout, kpi, charts, logs, export, brand
lib/
  auth/                      google, session, secret, guard, permissions, api-provider
  db/                        mysql pool, schema.sql, users, teams, team-types, workspace
  repo/                      client API repository + per-entry ops
  kpi/                       KPI engine (pure, unit-tested)
  config/                    built-in team types (KPIs + log schemas)
  teamtypes/                 Team Type Builder definitions
  sync/                      portal sync engine, sources, scheduler, store
  seed/                      default targets/settings, empty state
  email/                     SendGrid invites
  export/                    ExcelJS pipeline
  log/                       describe, CSV import
scripts/                     db-migrate, sanitize-templates, upload-brand-to-s3
templates/                   pristine source workbooks (with charts)
public/templates/            ExcelJS-safe workbook templates (served)
public/seed/                 sample data used by the tests
tests/                       seed, export, team types, sync integration (Vitest)
instrumentation.ts           starts the background portal sync on the server
```

---

## Testing

```bash
npm run test
```

Covers the KPI engine (attainment, re-weighting, rating/status thresholds), derived-field
and red-row rules, seed integrity, team-type definitions, sync mapping / GitHub / portal API
parsing, and a full Excel export round-trip (`tests/export.test.ts`).

`tests/sync.integration.test.ts` runs against real portal databases and is **skipped**
unless `SYNC_IT=1` (plus `DB_*` and `SYNC_DB_*`) is set; run it on a machine that can reach
those databases:

```bash
SYNC_IT=1 npm run test -- tests/sync.integration.test.ts
```
