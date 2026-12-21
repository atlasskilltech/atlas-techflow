-- ATLAS TechTrack — database schema.
--
-- IMPORTANT: this database is shared with other projects. Every table here is
-- suffixed `_techtrack` and created with `CREATE TABLE IF NOT EXISTS`, so no
-- other project's tables are ever read, altered or dropped. Only add tables
-- that belong to this project, and always keep the `_techtrack` suffix.
--
-- JSON-shaped values are stored as LONGTEXT (JSON.stringify) so the schema works
-- on older MySQL/MariaDB that lack a native JSON type.

CREATE TABLE IF NOT EXISTS workspaces_techtrack (
  workspace_id      VARCHAR(32)  NOT NULL,
  config            LONGTEXT     NULL,
  period            LONGTEXT     NULL,
  scorecard         LONGTEXT     NULL,
  trend_first_month VARCHAR(32)  NULL,
  created_at        TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (workspace_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS records_techtrack (
  record_id    VARCHAR(128) NOT NULL,
  workspace_id VARCHAR(32)  NOT NULL,
  log_key      VARCHAR(64)  NOT NULL,
  source       VARCHAR(16)  NOT NULL DEFAULT 'manual',
  data         LONGTEXT     NULL,
  created_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (record_id),
  KEY idx_records_ws_log (workspace_id, log_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS roster_techtrack (
  member_id    VARCHAR(128) NOT NULL,
  workspace_id VARCHAR(32)  NOT NULL,
  name         VARCHAR(255) NULL,
  title        VARCHAR(255) NULL,
  role_group   VARCHAR(255) NULL,
  shift_area   VARCHAR(255) NULL,
  notes        TEXT         NULL,
  email        VARCHAR(255) NULL,
  sort_order   INT          NULL,
  team_label   VARCHAR(255) NULL,
  created_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (member_id),
  KEY idx_roster_ws (workspace_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS users_techtrack (
  id            VARCHAR(128) NOT NULL,
  email         VARCHAR(255) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  name          VARCHAR(255) NULL,
  role          VARCHAR(16)  NOT NULL DEFAULT 'Member',
  manager_id    VARCHAR(128) NULL,
  picture       VARCHAR(1024) NULL,
  workspace     VARCHAR(32)  NULL,
  team_id       VARCHAR(128) NULL,
  active        TINYINT(1)   NOT NULL DEFAULT 1,
  created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  KEY idx_users_manager (manager_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- A team belongs to one workspace and has at most one Manager, and a Manager
-- leads at most one team. Employees (users_techtrack.team_id) belong to one.
CREATE TABLE IF NOT EXISTS teams_techtrack (
  team_id      VARCHAR(128) NOT NULL,
  name         VARCHAR(255) NOT NULL,
  workspace    VARCHAR(32)  NOT NULL,
  manager_id   VARCHAR(128) NULL,
  created_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (team_id),
  UNIQUE KEY uq_teams_manager (manager_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Team types made by an Admin in the Team Type Builder (logs, fields, KPIs as JSON).
CREATE TABLE IF NOT EXISTS team_types_techtrack (
  type_id      VARCHAR(32)  NOT NULL,
  name         VARCHAR(255) NOT NULL,
  definition   LONGTEXT     NOT NULL,
  created_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (type_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS reviews_techtrack (
  review_id    VARCHAR(128) NOT NULL,
  workspace_id VARCHAR(32)  NOT NULL,
  member_id    VARCHAR(128) NULL,
  period_start VARCHAR(32)  NULL,
  period_end   VARCHAR(32)  NULL,
  strengths    TEXT         NULL,
  improve      TEXT         NULL,
  actions      TEXT         NULL,
  focus        TEXT         NULL,
  comments     TEXT         NULL,
  reviewer     VARCHAR(255) NULL,
  updated_at   VARCHAR(40)  NULL,
  created_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (review_id),
  KEY idx_reviews_ws (workspace_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ── Portal sync (Software Development) ─────────────────────────────────
-- Work the Software Development team did in other ATLAS portals (support
-- tickets) and on GitHub, pulled READ-ONLY by lib/sync. One row per
-- (item, team member) — everyone who worked an item is credited here.
CREATE TABLE IF NOT EXISTS activity_techtrack (
  activity_id  VARCHAR(191) NOT NULL,
  item_key     VARCHAR(160) NOT NULL,
  workspace_id VARCHAR(32)  NOT NULL,
  source       VARCHAR(32)  NOT NULL,
  kind         VARCHAR(16)  NOT NULL,
  ref          VARCHAR(120) NULL,
  title        VARCHAR(500) NULL,
  item_type    VARCHAR(64)  NULL,
  category     VARCHAR(120) NULL,
  priority     VARCHAR(32)  NULL,
  status       VARCHAR(32)  NULL,
  member_email VARCHAR(255) NOT NULL,
  member_name  VARCHAR(255) NULL,
  roles        VARCHAR(120) NULL,
  requester    VARCHAR(255) NULL,
  url          VARCHAR(600) NULL,
  event_at     DATETIME     NULL,
  acted_at     DATETIME     NULL,
  resolved_at  DATETIME     NULL,
  synced_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (activity_id),
  KEY idx_activity_item (item_key),
  KEY idx_activity_member (workspace_id, member_email, event_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Every ticket from every connected portal, whoever worked it (lib/tickets).
-- Read by the Portal Tickets page, which shows each person only the tickets
-- they may see (lib/tickets/visibility.ts). KPIs never read this table.
CREATE TABLE IF NOT EXISTS portal_tickets_techtrack (
  item_key        VARCHAR(160) NOT NULL,
  source          VARCHAR(32)  NOT NULL,
  external_id     VARCHAR(100) NOT NULL,
  ref             VARCHAR(120) NULL,
  title           VARCHAR(500) NULL,
  item_type       VARCHAR(64)  NULL,
  category        VARCHAR(255) NULL,
  priority        VARCHAR(32)  NULL,
  status          VARCHAR(32)  NULL,
  requester       VARCHAR(255) NULL,
  requester_email VARCHAR(255) NULL,
  requester_dept  VARCHAR(255) NULL,
  assignee_name   VARCHAR(255) NULL,
  assignee_email  VARCHAR(255) NULL,
  resolver_name   VARCHAR(255) NULL,
  people_json     TEXT         NULL,
  url             VARCHAR(600) NULL,
  reopen_count    INT          NULL,
  csat            DECIMAL(3,1) NULL,
  created_at      DATETIME     NULL,
  updated_at      DATETIME     NULL,
  resolved_at     DATETIME     NULL,
  due_at          DATETIME     NULL,
  synced_at       TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (item_key),
  KEY idx_ptickets_source (source, updated_at),
  KEY idx_ptickets_updated (updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Files attached to a log entry (a reference screenshot when a ticket is raised,
-- a screenshot of the fix when it is done). The bytes live here so they need no
-- other storage. A file is uploaded first (record_id NULL, owned by its
-- uploader) and joined to its entry when the entry is saved. One left behind
-- by a cancelled form is removed after a day (lib/attachments/store.ts).
CREATE TABLE IF NOT EXISTS attachments_techtrack (
  attachment_id VARCHAR(64)  NOT NULL,
  workspace_id  VARCHAR(64)  NOT NULL,
  record_id     VARCHAR(128) NULL,
  file_name     VARCHAR(255) NOT NULL,
  mime_type     VARCHAR(128) NOT NULL,
  size_bytes    INT          NOT NULL,
  stage         VARCHAR(32)  NULL,
  uploaded_by   VARCHAR(64)  NOT NULL,
  uploaded_name VARCHAR(255) NULL,
  created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  data          LONGBLOB     NOT NULL,
  PRIMARY KEY (attachment_id),
  KEY idx_attach_record (workspace_id, record_id),
  KEY idx_attach_pending (record_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- One row per portal / source: where the last sync got to and how it went.
CREATE TABLE IF NOT EXISTS sync_state_techtrack (
  source       VARCHAR(32)  NOT NULL,
  cursor_value VARCHAR(64)  NULL,
  last_run_at  DATETIME     NULL,
  last_ok_at   DATETIME     NULL,
  last_error   TEXT         NULL,
  last_count   INT          NOT NULL DEFAULT 0,
  PRIMARY KEY (source)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Extra names a team member appears under in a portal (a GitHub login, a
-- display name on the Dashboard) → the member's TechTrack email.
CREATE TABLE IF NOT EXISTS sync_identity_techtrack (
  identity_id  VARCHAR(128) NOT NULL,
  source       VARCHAR(32)  NOT NULL DEFAULT '*',
  alias        VARCHAR(255) NOT NULL,
  member_email VARCHAR(255) NOT NULL,
  created_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (identity_id),
  UNIQUE KEY uq_identity_alias (source, alias)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Portal connector addresses + API keys (encrypted), set on the Portal Activity page.
CREATE TABLE IF NOT EXISTS sync_connections_techtrack (
  source       VARCHAR(32)   NOT NULL,
  base_url     VARCHAR(600)  NULL,
  secret_enc   TEXT          NULL,
  enabled      TINYINT(1)    NOT NULL DEFAULT 1,
  updated_by   VARCHAR(255)  NULL,
  updated_at   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (source)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Dropdown choices a user added themselves with "Other" (only that user sees them).
CREATE TABLE IF NOT EXISTS user_options_techtrack (
  user_id      VARCHAR(128)  NOT NULL,
  workspace_id VARCHAR(64)   NOT NULL,
  list_key     VARCHAR(64)   NOT NULL,
  value        VARCHAR(255)  NOT NULL,
  created_at   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, workspace_id, list_key, value)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Claude Projects: accounts that work is read from, the projects, their activity, and Claude Code usage.
CREATE TABLE IF NOT EXISTS claude_accounts_techtrack (
  account_id   VARCHAR(64)  NOT NULL,
  name         VARCHAR(255) NOT NULL,
  kind         VARCHAR(16)  NOT NULL,
  owner        VARCHAR(255) NULL,
  repos        TEXT         NULL,
  secret       TEXT         NULL,
  push_key_hash VARCHAR(64) NULL,
  enabled      TINYINT(1)   NOT NULL DEFAULT 1,
  cursor_at    VARCHAR(64)  NULL,
  last_sync_at DATETIME     NULL,
  last_status  VARCHAR(16)  NULL,
  last_message TEXT         NULL,
  created_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (account_id),
  KEY idx_claude_acct_push (push_key_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS claude_projects_techtrack (
  project_id     VARCHAR(255) NOT NULL,
  account_id     VARCHAR(64)  NULL,
  source         VARCHAR(16)  NOT NULL,
  full_name      VARCHAR(255) NULL,
  name           VARCHAR(255) NOT NULL,
  display_name   VARCHAR(255) NULL,
  description    TEXT         NULL,
  kind           VARCHAR(16)  NOT NULL DEFAULT 'repo',
  managed_mode   VARCHAR(16)  NOT NULL DEFAULT 'auto',
  url            VARCHAR(1024) NULL,
  homepage       VARCHAR(1024) NULL,
  language       VARCHAR(64)  NULL,
  default_branch VARCHAR(255) NULL,
  notes          TEXT         NULL,
  hidden         TINYINT(1)   NOT NULL DEFAULT 0,
  created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (project_id),
  KEY idx_claude_proj_acct (account_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS claude_events_techtrack (
  event_id    VARCHAR(255) NOT NULL,
  project_id  VARCHAR(255) NOT NULL,
  kind        VARCHAR(16)  NOT NULL,
  title       VARCHAR(500) NULL,
  author      VARCHAR(255) NULL,
  at          DATETIME     NULL,
  url         VARCHAR(1024) NULL,
  is_claude   TINYINT(1)   NOT NULL DEFAULT 0,
  sessions    TEXT         NULL,
  state       VARCHAR(16)  NULL,
  branch      VARCHAR(255) NULL,
  PRIMARY KEY (event_id),
  KEY idx_claude_ev_proj (project_id, at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS claude_usage_techtrack (
  account_id    VARCHAR(64)  NOT NULL,
  day           DATE         NOT NULL,
  actor         VARCHAR(255) NOT NULL,
  sessions      INT          NOT NULL DEFAULT 0,
  lines_added   INT          NOT NULL DEFAULT 0,
  lines_removed INT          NOT NULL DEFAULT 0,
  commits       INT          NOT NULL DEFAULT 0,
  prs           INT          NOT NULL DEFAULT 0,
  cost_cents    DECIMAL(14,2) NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, day, actor)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Uptime history built from Atlas Web Insights' site monitor (it only keeps each
-- site's current state). Every sync adds the time since the last look to the
-- state seen then. One row per monitored site per month (YYYY-MM).
CREATE TABLE IF NOT EXISTS uptime_techtrack (
  asset_id     VARCHAR(191) NOT NULL,
  month        CHAR(7)      NOT NULL,
  name         VARCHAR(255) NULL,
  url          VARCHAR(600) NULL,
  platform     VARCHAR(255) NOT NULL,
  up_ms        BIGINT       NOT NULL DEFAULT 0,
  down_ms      BIGINT       NOT NULL DEFAULT 0,
  incidents    INT          NOT NULL DEFAULT 0,
  last_state   VARCHAR(16)  NULL,
  last_seen_at DATETIME(3)  NULL,
  PRIMARY KEY (asset_id, month),
  KEY idx_uptime_month (month)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Comment thread on a Work Item. Work items whose Platform includes "Procurement"
-- sync two-way with the Procurement app's Support Tickets (lib/procurement/sync.ts):
-- a comment written here is sent there (synced_at is set once it arrived), and a
-- comment written in Procurement arrives here with origin = 'procurement' and its
-- key ("procurement:comment:<id>") in external_key, so it is stored only once.
CREATE TABLE IF NOT EXISTS work_item_comments_techtrack (
  comment_id    VARCHAR(64)  NOT NULL,
  workspace_id  VARCHAR(32)  NOT NULL,
  record_id     VARCHAR(128) NOT NULL,
  author_name   VARCHAR(255) NULL,
  author_email  VARCHAR(255) NULL,
  body          TEXT         NOT NULL,
  origin        VARCHAR(16)  NOT NULL DEFAULT 'techtrack',
  external_key  VARCHAR(128) NULL,
  synced_at     DATETIME     NULL,
  created_at    DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (comment_id),
  UNIQUE KEY uq_wicomments_external (external_key),
  KEY idx_wicomments_record (workspace_id, record_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- TARA (the TechTrack agent): each person's saved conversations,
-- typed or spoken. A chat belongs to one user and only they read it.
CREATE TABLE IF NOT EXISTS agent_chats_techtrack (
  id          VARCHAR(64)  NOT NULL,
  user_id     VARCHAR(128) NOT NULL,
  title       VARCHAR(255) NOT NULL,
  created_at  DATETIME(3)  NOT NULL,
  updated_at  DATETIME(3)  NOT NULL,
  PRIMARY KEY (id),
  KEY idx_agent_chats_user (user_id, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- One message of a chat. images = JSON list of the pictures attached (data URLs),
-- cards = JSON list of the changes TARA prepared and what became of them,
-- via = text or voice.
CREATE TABLE IF NOT EXISTS agent_messages_techtrack (
  id          BIGINT       NOT NULL AUTO_INCREMENT,
  chat_id     VARCHAR(64)  NOT NULL,
  role        VARCHAR(16)  NOT NULL,
  content     MEDIUMTEXT   NOT NULL,
  images      MEDIUMTEXT   NULL,
  cards       MEDIUMTEXT   NULL,
  notes       MEDIUMTEXT   NULL,
  links       MEDIUMTEXT   NULL,
  via         VARCHAR(8)   NOT NULL DEFAULT 'text',
  created_at  DATETIME(3)  NOT NULL,
  PRIMARY KEY (id),
  KEY idx_agent_messages_chat (chat_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- In-app notifications (the bell / right sidebar). One row per person per event,
-- keyed by e-mail so a requester who signs in later still finds theirs.
-- kind = ticket_raised …, and workspace / log_key / record_id point at the entry.
CREATE TABLE IF NOT EXISTS notifications_techtrack (
  id          BIGINT        NOT NULL AUTO_INCREMENT,
  user_email  VARCHAR(255)  NOT NULL,
  kind        VARCHAR(32)   NOT NULL,
  workspace   VARCHAR(32)   NOT NULL,
  log_key     VARCHAR(64)   NOT NULL,
  record_id   VARCHAR(128)  NOT NULL,
  title       VARCHAR(255)  NOT NULL,
  body        VARCHAR(1024) NOT NULL,
  actor       VARCHAR(255)  NULL,
  created_at  DATETIME(3)   NOT NULL,
  read_at     DATETIME(3)   NULL,
  PRIMARY KEY (id),
  KEY idx_notifications_user (user_email, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- TechTrack ⇄ portal ticket sync (lib/portalsync, docs/TECHTRACK_PORTAL_SYNC.md):
-- the secret each portal signs its change webhooks with, and the address it
-- was told to post them to. One row per portal source.
CREATE TABLE IF NOT EXISTS portal_callbacks_techtrack (
  source        VARCHAR(32)   NOT NULL,
  secret_enc    TEXT          NOT NULL,
  callback_url  VARCHAR(600)  NOT NULL,
  registered_at DATETIME(3)   NULL,
  last_error    VARCHAR(500)  NULL,
  PRIMARY KEY (source)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- IntelligenceOS keys (Agent API, /agent-api). Only sha256(key) is kept, and the key is shown once.
-- scopes = comma list: read (brain, memory, activity, search) and ask (ask_tara).
CREATE TABLE IF NOT EXISTS intos_keys_techtrack (
  id            VARCHAR(64)  NOT NULL,
  name          VARCHAR(120) NOT NULL,
  key_hash      CHAR(64)     NOT NULL,
  last4         VARCHAR(8)   NOT NULL,
  scopes        VARCHAR(255) NOT NULL,
  created_by    VARCHAR(255) NOT NULL,
  created_at    DATETIME(3)  NOT NULL,
  expires_at    DATETIME(3)  NULL,
  revoked_at    DATETIME(3)  NULL,
  last_used_at  DATETIME(3)  NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_intos_keys_hash (key_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- What TARA did (ask answered, ticket raised …), for IntelligenceOS's Agent Network
-- (tara_activity). Titles carry no personal values. Kept 7 days.
CREATE TABLE IF NOT EXISTS agent_activity_techtrack (
  id           VARCHAR(64)  NOT NULL,
  kind         VARCHAR(16)  NOT NULL,
  state        VARCHAR(16)  NOT NULL,
  title        VARCHAR(160) NOT NULL,
  ref          VARCHAR(64)  NULL,
  item_count   INT          NULL,
  duration_ms  INT          NULL,
  actor_role   VARCHAR(32)  NULL,
  user_id      VARCHAR(128) NULL,
  source       VARCHAR(16)  NULL,
  mission      VARCHAR(160) NULL,
  started_at   DATETIME(3)  NOT NULL,
  ended_at     DATETIME(3)  NULL,
  PRIMARY KEY (id),
  KEY idx_agent_activity_time (started_at),
  KEY idx_agent_activity_user (user_id, started_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- TARA's settings (one row per key, JSON value). agent_owner = { owner, backup } —
-- who approves the work TARA does by herself (ATLAS Agent Owner Standard v1).
CREATE TABLE IF NOT EXISTS agent_settings_techtrack (
  setting_key  VARCHAR(64)   NOT NULL,
  value        MEDIUMTEXT    NOT NULL,
  updated_by   VARCHAR(255)  NULL,
  updated_at   DATETIME(3)   NOT NULL,
  PRIMARY KEY (setting_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- TARA's missions (ATLAS Agent Autonomy Standard v1): scheduled work she does by herself —
-- the daily analysis, the hourly watcher, the nightly eval. mission_key is a fixed key for
-- a seeded mission (seeded once, idempotently). A run is CLAIMED by moving next_run_at
-- forward with a conditional UPDATE, so several server processes never run it twice.
CREATE TABLE IF NOT EXISTS agent_missions_techtrack (
  id             VARCHAR(64)   NOT NULL,
  mission_key    VARCHAR(64)   NULL,
  name           VARCHAR(160)  NOT NULL,
  kind           VARCHAR(16)   NOT NULL,
  prompt         MEDIUMTEXT    NULL,
  schedule       VARCHAR(16)   NOT NULL,
  at_minute      INT           NULL,
  enabled        TINYINT(1)    NOT NULL DEFAULT 1,
  run_as_user_id VARCHAR(128)  NULL,
  created_by     VARCHAR(255)  NULL,
  next_run_at    DATETIME(3)   NOT NULL,
  last_run_at    DATETIME(3)   NULL,
  last_ok        TINYINT(1)    NULL,
  last_summary   MEDIUMTEXT    NULL,
  last_alert_key VARCHAR(128)  NULL,
  created_at     DATETIME(3)   NOT NULL,
  updated_at     DATETIME(3)   NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_agent_missions_key (mission_key),
  KEY idx_agent_missions_due (enabled, next_run_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Changes TARA prepared by herself (origin agent — a mission) and what became of them:
-- pending (waiting for her owner), done (approved, or auto-run), cancelled, expired, failed.
-- Never deleted: expiry only sets status = expired.
-- dedupe_key: the same fix on the same record(s) (a person's rejection is not proposed again for 14 days);
-- decision_note: what the person wrote when deciding (a reject note is what TARA learns from);
-- meta: the IntelligenceOS Approvals labels (audience, evidence, preview) fixed when it was proposed.
CREATE TABLE IF NOT EXISTS agent_proposals_techtrack (
  id            VARCHAR(64)   NOT NULL,
  origin        VARCHAR(8)    NOT NULL,
  source        VARCHAR(16)   NOT NULL,
  status        VARCHAR(16)   NOT NULL,
  kind          VARCHAR(16)   NOT NULL,
  title         VARCHAR(255)  NOT NULL,
  card          MEDIUMTEXT    NOT NULL,
  action        MEDIUMTEXT    NOT NULL,
  mission_id    VARCHAR(64)   NULL,
  mission_name  VARCHAR(160)  NULL,
  run_as_user_id VARCHAR(128) NULL,
  created_at    DATETIME(3)   NOT NULL,
  expires_at    DATETIME(3)   NOT NULL,
  decided_at    DATETIME(3)   NULL,
  decided_by    VARCHAR(255)  NULL,
  decided_as    VARCHAR(16)   NULL,
  note          VARCHAR(500)  NULL,
  dedupe_key    VARCHAR(200)  NULL,
  decision_note VARCHAR(500)  NULL,
  meta          MEDIUMTEXT    NULL,
  PRIMARY KEY (id),
  KEY idx_agent_proposals_status (status, expires_at),
  KEY idx_agent_proposals_time (created_at),
  KEY idx_agent_proposals_dedupe (dedupe_key, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- The shared agent page (atlas-agent-ui, docs/AGENT_PAGE_STANDARD.md): each person's own
-- page preferences — prefs = JSON { mode, act, replyLang, speechLang, rate }.
CREATE TABLE IF NOT EXISTS agent_prefs_techtrack (
  user_id     VARCHAR(128) NOT NULL,
  prefs       MEDIUMTEXT   NOT NULL,
  updated_at  DATETIME(3)  NOT NULL,
  PRIMARY KEY (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- What TARA remembers ("What I remember"): scope me = about one person (user_id), scope org =
-- a rule for everyone (Admins add / forget those). Read into every turn of that person.
CREATE TABLE IF NOT EXISTS agent_memory_techtrack (
  id          VARCHAR(64)  NOT NULL,
  scope       VARCHAR(8)   NOT NULL,
  user_id     VARCHAR(128) NULL,
  text        VARCHAR(500) NOT NULL,
  created_by  VARCHAR(255) NULL,
  created_at  DATETIME(3)  NOT NULL,
  PRIMARY KEY (id),
  KEY idx_agent_memory_user (scope, user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 👍 / 👎 on an answer (and the person's correction, which is also kept in their memory).
CREATE TABLE IF NOT EXISTS agent_feedback_techtrack (
  id          BIGINT       NOT NULL AUTO_INCREMENT,
  user_id     VARCHAR(128) NOT NULL,
  chat_id     VARCHAR(64)  NULL,
  msg_index   INT          NULL,
  up          TINYINT(1)   NOT NULL,
  answer      MEDIUMTEXT   NULL,
  correction  VARCHAR(1000) NULL,
  created_at  DATETIME(3)  NOT NULL,
  PRIMARY KEY (id),
  KEY idx_agent_feedback_time (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ── Stakeholder surveys of the portals (lib/survey) ─────────────────────
-- One row per survey (its definition and the last AI analysis), and one row
-- per response. An invited person has one response row (answering again replaces it).
CREATE TABLE IF NOT EXISTS surveys_techtrack (
  survey_id     VARCHAR(64)   NOT NULL,
  workspace_id  VARCHAR(32)   NOT NULL,
  title         VARCHAR(255)  NOT NULL,
  status        VARCHAR(16)   NOT NULL,
  definition    MEDIUMTEXT    NOT NULL,
  analysis      MEDIUMTEXT    NULL,
  analysed_at   DATETIME(3)   NULL,
  created_at    TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (survey_id),
  KEY idx_surveys_ws (workspace_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS survey_responses_techtrack (
  response_id   VARCHAR(64)   NOT NULL,
  survey_id     VARCHAR(64)   NOT NULL,
  department    VARCHAR(160)  NULL,
  data          MEDIUMTEXT    NOT NULL,
  submitted_at  DATETIME(3)   NOT NULL,
  PRIMARY KEY (response_id),
  KEY idx_survey_responses (survey_id, submitted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
