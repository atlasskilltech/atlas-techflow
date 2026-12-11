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
