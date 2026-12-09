CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE user_role AS ENUM ('USER','ADMIN');
CREATE TYPE analysis_status AS ENUM ('queued','running','completed','failed','cancelled','timed_out');
CREATE TYPE result_category AS ENUM ('metadata','hidden_data','integrity','embedded_files');
CREATE TYPE result_status AS ENUM ('completed','failed','skipped','not_installed');
CREATE TYPE log_severity AS ENUM ('info','warn','error');

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          varchar(100) NOT NULL,
  email         varchar(254) NOT NULL,
  password_hash text NOT NULL,
  role          user_role NOT NULL DEFAULT 'USER',
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_lower CHECK (email = lower(email))
);
CREATE UNIQUE INDEX users_email_uq ON users (email);
CREATE INDEX users_role_idx ON users (role);
CREATE INDEX users_created_idx ON users (created_at DESC);
CREATE TRIGGER users_updated BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE sessions (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id          uuid NOT NULL,
  refresh_token_hash text NOT NULL,
  user_agent         varchar(255),
  ip                 inet,
  expires_at         timestamptz NOT NULL,
  revoked_at         timestamptz,
  replaced_by        uuid REFERENCES sessions(id) ON DELETE SET NULL,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX sessions_token_uq ON sessions (refresh_token_hash);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_family_idx ON sessions (family_id);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);

CREATE TABLE password_reset_tokens (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX prt_token_uq ON password_reset_tokens (token_hash);
CREATE INDEX prt_user_idx ON password_reset_tokens (user_id);

CREATE TABLE files (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  original_filename varchar(255) NOT NULL,
  stored_name       varchar(80) NOT NULL,
  detected_type     varchar(20) NOT NULL,
  mime_type         varchar(100) NOT NULL,
  size_bytes        bigint NOT NULL CHECK (size_bytes > 0),
  sha256            char(64) NOT NULL,
  expires_at        timestamptz NOT NULL,
  deleted_at        timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX files_stored_name_uq ON files (stored_name);
CREATE INDEX files_user_idx ON files (user_id, created_at DESC);
CREATE INDEX files_expires_idx ON files (expires_at) WHERE deleted_at IS NULL;

CREATE TABLE analyses (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file_id            uuid REFERENCES files(id) ON DELETE SET NULL,
  original_filename  varchar(255) NOT NULL,
  detected_file_type varchar(20) NOT NULL,
  file_size          bigint NOT NULL CHECK (file_size > 0),
  status             analysis_status NOT NULL DEFAULT 'queued',
  error_code         varchar(50),
  started_at         timestamptz,
  completed_at       timestamptz,
  expires_at         timestamptz NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX analyses_user_created_idx ON analyses (user_id, created_at DESC);
CREATE INDEX analyses_user_status_idx ON analyses (user_id, status);
CREATE INDEX analyses_status_idx ON analyses (status);
CREATE INDEX analyses_type_idx ON analyses (detected_file_type);
CREATE INDEX analyses_expires_idx ON analyses (expires_at);
CREATE TRIGGER analyses_updated BEFORE UPDATE ON analyses
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE analysis_results (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  analysis_id uuid NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
  tool_name   varchar(60) NOT NULL,
  category    result_category NOT NULL,
  status      result_status NOT NULL,
  summary     text,
  result_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  duration_ms integer CHECK (duration_ms >= 0),
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT analysis_results_tool_uq UNIQUE (analysis_id, tool_name)
);
CREATE INDEX analysis_results_analysis_idx ON analysis_results (analysis_id);
CREATE INDEX analysis_results_category_idx ON analysis_results (analysis_id, category);

CREATE TABLE analysis_events (
  id          bigserial PRIMARY KEY,
  analysis_id uuid NOT NULL REFERENCES analyses(id) ON DELETE CASCADE,
  stage       varchar(60) NOT NULL,
  status      varchar(30) NOT NULL,
  message     text,
  payload     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX analysis_events_analysis_idx ON analysis_events (analysis_id, id);

CREATE TABLE application_logs (
  id         bigserial PRIMARY KEY,
  user_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  action     varchar(80) NOT NULL,
  severity   log_severity NOT NULL DEFAULT 'info',
  message    text NOT NULL,
  ip         inet,
  request_id varchar(64),
  metadata   jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX app_logs_created_idx ON application_logs (created_at DESC);
CREATE INDEX app_logs_severity_idx ON application_logs (severity, created_at DESC);
CREATE INDEX app_logs_user_idx ON application_logs (user_id, created_at DESC);
CREATE INDEX app_logs_action_idx ON application_logs (action);
