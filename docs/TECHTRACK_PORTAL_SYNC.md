# TechTrack ⇄ Portal ticket sync (contract v2)

TechTrack (atlas-techflow) and every connected portal (CRM, Career Service,
International, HRMS, ATLAS Dashboard, Procurement) keep ONE ticket in step, both ways.

- A Work Item raised in TechTrack whose **Platform** names a connected portal is
  also created as a support ticket **on that portal** (one ticket per connected
  portal chosen). A platform that is not connected stays TechTrack-only.
- A ticket raised on a portal reaches TechTrack (the existing feed, contract v1,
  plus an instant webhook) and can be edited from TechTrack.
- Every later change — status, assignee, priority, title / description, comments,
  attachments, TechTrack fields — is sent to the other side straight away.
- While someone has the ticket open for editing on one side, the other side
  cannot edit it (an edit lock held on the portal, per ticket).
- E-mails go from where the ticket was **created** only: a TechTrack-born ticket
  never triggers the portal's ticket e-mails, a portal-born ticket never
  triggers TechTrack's.

Auth for every portal endpoint below: the SAME connector key TechTrack already
uses for the v1 feed (`Authorization: Bearer <key>`, CRM/Career/International
`/api/intos/v1`, HRMS/Dashboard/Procurement `/agent-api`). `{base}` = the address saved in
TechTrack → Portal Activity → Connections.

## Common status (both sides use only these on the wire)

| canonical     | TechTrack Work Item | meaning                   |
|---------------|---------------------|---------------------------|
| `open`        | To do               | raised, nobody started    |
| `in_progress` | In progress / In review | being worked          |
| `on_hold`     | On hold             | waiting                   |
| `resolved`    | Done                | fixed, may be re-opened   |
| `closed`      | Done                | finished                  |
| `reopened`    | To do (Reworked = Yes) | opened again after resolve |

Each portal maps these onto its own enum (and back) and answers
`status` = canonical plus `statusLabel` = its own word.

## Portal endpoints (new)

### `POST {base}/techtrack/connect`
Body `{ "callbackUrl": "https://techtrack…/api/inbound/portal/crm", "secret": "<random>" }`.
Store both (secret encrypted or at least not shown). The portal then POSTs
every ticket change to `callbackUrl` (see Webhook). 200 `{ ok: true }`.

### `POST {base}/techtrack/users/check`
Body `{ "email": "a@b" }` → 200 `{ ok: true, user: { id, name, email, role } }`
when an ACTIVE portal user has that e-mail (case-insensitive), else
404 `{ ok: false, code: "USER_NOT_FOUND", message: "No active <Portal> account for a@b." }`.

### `POST {base}/techtrack/tickets/upsert`
Create (no `portalTicketId`, none linked to `techtrackId` yet) or update one ticket.
Body (`TicketIn`):
```json
{
  "techtrackId": "workItems_abc",          // TechTrack record id (the link)
  "portalTicketId": "665f…" | null,         // set once linked
  "origin": "techtrack" | "portal",         // who created the ticket
  "raisedBy": { "name": "", "email": "" },  // creator — ticket is raised in THEIR name (must exist, else 404 USER_NOT_FOUND)
  "actor":    { "name": "", "email": "" },  // who made THIS change in TechTrack
  "title": "", "description": "",
  "status": "open|in_progress|on_hold|resolved|closed|reopened",
  "priority": "low|medium|high|critical" | null,
  "assignees": [{ "name": "", "email": "" }],
  "requester": { "name": "", "email": "", "department": "" },
  "committedDate": "YYYY-MM-DD" | null,
  "techtrackFields": [{ "label": "Work type", "value": "Bug fix" }],   // every TechTrack field, shown on the portal ticket
  "techtrackUrl": "https://techtrack…/internal/logs/workItems?id=…",
  "changedAt": "ISO",                       // newest change wins
  "lockToken": "…" | null,                  // the lock TechTrack holds, if any
  "comments":    [{ "key": "techtrack:comment:<id>", "author": {"name":"","email":""}, "body": "", "createdAt": "ISO" }],
  "attachments": [{ "key": "techtrack:att:<id>", "name": "", "type": "image/png", "size": 123, "dataBase64": "…" }]
}
```
Rules:
- Create: ticket raised as `raisedBy` (its portal account), assignee = first
  `assignees[]` e-mail that is a portal user; store `techtrackId` + `origin`.
  No daily/raise limit for `origin: "techtrack"`. **No portal ticket e-mails /
  notifications** for a ticket whose origin is techtrack (any event).
- Update: apply status (with the portal's normal side effects: resolved_at,
  TAT stop, reopen count…, but no e-mail when origin = techtrack), assignee,
  priority, committed date → due date if the portal has one. Title/description
  are applied only when `origin = techtrack`. `techtrackFields` / `techtrackUrl`
  are stored and shown on the portal ticket detail ("TechTrack" box with a link).
- Stale: if `changedAt` is older than the ticket's last change made on the portal, answer
  200 with `stale: true` and the current ticket (do not apply).
- Locked: if the ticket is locked by a portal user (not `lockToken`) → 409
  `{ code: "LOCKED", lock }`.
- Comments / attachments are idempotent by `key` (store the key; skip if seen).
  Max 10 MB per file; refuse other files silently (listed in `skipped`).
- Must NOT fire the webhook back for a change it received here (loop guard).
- 200 `{ ok: true, ticket: TicketOut, stale?: bool, skipped?: [] }`.

### `GET {base}/techtrack/tickets/:id`
200 `{ ok: true, ticket: TicketOut }` (404 if unknown).

### `POST {base}/techtrack/tickets/:id/lock`
Body `{ "holder": "techtrack:<userId>", "holderName": "Faizan", "ttlSec": 120, "release": false, "token": "…"|null }`.
- Acquire / renew: if free, expired, or already held by the same holder → 200
  `{ ok: true, token, until }`. Held by someone else → 409
  `{ ok: false, code: "LOCKED", lock: { holder, holderName, until } }`.
- `release: true` + token → frees it.
The portal's OWN UI takes the same lock (holder `portal:<userId>`) while a user
has an edit / status dialog open on the ticket, renews it while open, releases on
close, and its write routes refuse (409/423 with a clear message "Being edited in
TechTrack by X") while TechTrack holds it.

## `TicketOut` (portal → TechTrack: upsert answer, GET, webhook)
```json
{
  "id": "", "ref": "", "url": "https://portal/…open-this-ticket",
  "techtrackId": "" | null, "origin": "techtrack" | "portal",
  "title": "", "description": "",
  "status": "<canonical>", "statusLabel": "<portal word>",
  "priority": "", "type": "", "category": "",
  "requester": { "name": "", "email": "", "department": "" },
  "raisedBy": { "name": "", "email": "" },
  "assignee": { "name": "", "email": "" } | null,
  "createdAt": "", "updatedAt": "", "resolvedAt": "", "dueAt": "",
  "reopenCount": 0, "csat": null,
  "fields": [{ "label": "Category", "value": "Lead Management" }],   // the portal's own fields, shown in TechTrack
  "comments": [{ "key": "portal:<id>", "author": {"name":"","email":""}, "body": "", "createdAt": "", "internal": false }],
  "attachments": [{ "key": "portal:<id>", "name": "", "size": 0, "url": "" }],
  "lock": { "holder": "", "holderName": "", "until": "" } | null
}
```
`comments` exclude system notes; keys of comments that came FROM TechTrack keep
their `techtrack:` key (TechTrack skips those).

## Webhook (portal → TechTrack, instant)
On every ticket change made ON THE PORTAL (create, status, assignee, priority,
reply/comment, attachment, CSAT) — detached, best effort, never blocking the
portal request — POST `callbackUrl`:
```
Content-Type: application/json
X-Atlas-Timestamp: <ms>
X-Atlas-Signature: sha256=<hex HMAC-SHA256 of "<timestamp>.<raw body>" with secret>
{ "type": "ticket.upsert", "ticket": TicketOut }
```
No callback registered → do nothing. The v1 feed (`GET …/techtrack/tickets`)
stays and additionally carries `techtrackId` and `origin` on each item, so
TechTrack catches anything a webhook missed within ~2 minutes.

## TechTrack side
- `POST /api/inbound/portal/[source]` verifies the signature with the secret
  it registered for that source and applies the ticket to the linked Work Item
  (or creates/updates the synced record for a portal-born ticket).
- Work Item fields: `portalLinks` = JSON `{ "<source>": { id, ref, url, sync: "synced"|"failed", error, changedAt } }`,
  `portalFields` = JSON `{ "<source>": [{label,value}] }`.
- Before saving a new Work Item with connected platforms, TechTrack checks the
  creator's e-mail on each portal (`users/check`); a missing account stops the
  save with "Your account (x) is not in CRM".
- Failed pushes retry every 5 minutes; old Work Items whose platform is
  connected are sent once (backfill).
