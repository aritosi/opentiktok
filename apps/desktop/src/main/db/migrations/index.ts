export interface Migration {
  version: number
  name: string
  sql: string
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'init',
    sql: `
CREATE TABLE IF NOT EXISTS workspace (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS account (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT '',
  open_id TEXT,
  nickname TEXT,
  avatar_url TEXT,
  auth_dir TEXT,
  last_status_json TEXT,
  missing_scopes_json TEXT NOT NULL DEFAULT '[]',
  reauth_required INTEGER NOT NULL DEFAULT 0,
  last_checked_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_account_open_id ON account(workspace_id, open_id);

CREATE TABLE IF NOT EXISTS cli_installation (
  id TEXT PRIMARY KEY,
  path TEXT NOT NULL,
  version TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'cli',
  platform TEXT NOT NULL,
  arch TEXT NOT NULL,
  help_fingerprint TEXT,
  last_verified_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS job (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  account_id TEXT,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  input_json TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  state_json TEXT NOT NULL DEFAULT '{}',
  result_json TEXT,
  error_code TEXT,
  error_message TEXT,
  log_id TEXT,
  retry_of TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  finished_at INTEGER
);
CREATE INDEX IF NOT EXISTS ix_job_idem ON job(idempotency_key, created_at);
CREATE INDEX IF NOT EXISTS ix_job_status ON job(status, updated_at);
CREATE INDEX IF NOT EXISTS ix_job_account ON job(workspace_id, account_id, created_at);

CREATE TABLE IF NOT EXISTS job_step (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES job(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  name TEXT NOT NULL,
  label TEXT NOT NULL,
  status TEXT NOT NULL,
  request_json TEXT,
  response_json TEXT,
  request_summary TEXT,
  response_summary TEXT,
  error_code TEXT,
  error_message TEXT,
  log_id TEXT,
  started_at INTEGER,
  finished_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_step_seq ON job_step(job_id, seq);

CREATE TABLE IF NOT EXISTS approval (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL REFERENCES job(id) ON DELETE CASCADE,
  payload_hash TEXT NOT NULL,
  summary_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  approved_at INTEGER,
  expires_at INTEGER NOT NULL,
  approved_by TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_approval_job ON approval(job_id);

CREATE TABLE IF NOT EXISTS media (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  account_id TEXT,
  kind TEXT NOT NULL,
  path TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  duration_ms INTEGER,
  probe_json TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_media_hash ON media(workspace_id, sha256);

CREATE TABLE IF NOT EXISTS publish_record (
  id TEXT PRIMARY KEY,
  job_id TEXT,
  account_id TEXT NOT NULL,
  media_id TEXT,
  media_sha256 TEXT,
  remote_media_id TEXT,
  cover_image_id TEXT,
  video_id TEXT,
  text TEXT NOT NULL,
  private_status INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  response_json TEXT,
  created_at INTEGER NOT NULL,
  verified_at INTEGER
);
CREATE INDEX IF NOT EXISTS ix_publish_media ON publish_record(account_id, media_sha256, created_at);
CREATE INDEX IF NOT EXISTS ix_publish_video ON publish_record(account_id, video_id);

CREATE TABLE IF NOT EXISTS comment_snapshot (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  video_id TEXT NOT NULL,
  comment_id TEXT NOT NULL,
  parent_id TEXT,
  text TEXT NOT NULL,
  user_json TEXT,
  created_at INTEGER NOT NULL,
  raw_json TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_comment ON comment_snapshot(account_id, comment_id);

CREATE TABLE IF NOT EXISTS reply_draft (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  video_id TEXT NOT NULL,
  comment_id TEXT NOT NULL,
  root_comment_id TEXT,
  reply_to_reply_id TEXT,
  text TEXT NOT NULL,
  target_text TEXT NOT NULL DEFAULT '',
  target_author TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_draft_account ON reply_draft(account_id, updated_at);

CREATE TABLE IF NOT EXISTS search_query (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  keyword TEXT NOT NULL,
  params_json TEXT NOT NULL,
  search_id TEXT,
  cursor TEXT,
  has_more INTEGER NOT NULL DEFAULT 1,
  total INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS search_result (
  id TEXT PRIMARY KEY,
  query_id TEXT NOT NULL REFERENCES search_query(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL,
  item_id TEXT NOT NULL,
  rank INTEGER NOT NULL,
  title TEXT,
  author_json TEXT,
  stats_json TEXT,
  raw_json TEXT,
  mark TEXT,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_search_item ON search_result(query_id, item_id);

CREATE TABLE IF NOT EXISTS avatar_state (
  account_id TEXT PRIMARY KEY,
  has_avatar INTEGER,
  biz_json TEXT,
  profile TEXT,
  voice_json TEXT,
  publish_json TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  workspace_id TEXT,
  account_id TEXT,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  request_hash TEXT,
  result TEXT NOT NULL,
  detail_json TEXT
);
CREATE INDEX IF NOT EXISTS ix_audit_ts ON audit_log(ts);
CREATE INDEX IF NOT EXISTS ix_audit_account ON audit_log(account_id, ts);

CREATE TABLE IF NOT EXISTS invocation_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  log_id TEXT NOT NULL,
  command TEXT NOT NULL,
  args_redacted TEXT NOT NULL,
  account_id TEXT,
  job_id TEXT,
  exit_code INTEGER,
  duration_ms INTEGER NOT NULL,
  error_code TEXT,
  timed_out INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_invocation_ts ON invocation_log(ts);

CREATE TABLE IF NOT EXISTS setting (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL
);
`
  },
  {
    version: 2,
    name: 'agent_and_sync',
    sql: `
ALTER TABLE account ADD COLUMN unique_id TEXT;
ALTER TABLE account ADD COLUMN signature TEXT;
ALTER TABLE account ADD COLUMN follower_count INTEGER;
ALTER TABLE account ADD COLUMN following_count INTEGER;
ALTER TABLE account ADD COLUMN total_favorited INTEGER;
ALTER TABLE account ADD COLUMN aweme_count INTEGER;
ALTER TABLE account ADD COLUMN synced_at INTEGER;

CREATE TABLE IF NOT EXISTS video (
  account_id TEXT NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  video_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  description TEXT,
  caption TEXT,
  cover_url TEXT,
  share_url TEXT,
  create_time INTEGER,
  duration_ms INTEGER,
  media_type TEXT NOT NULL DEFAULT 'unknown',
  digg_count INTEGER NOT NULL DEFAULT 0,
  comment_count INTEGER NOT NULL DEFAULT 0,
  share_count INTEGER NOT NULL DEFAULT 0,
  collect_count INTEGER,
  play_count INTEGER,
  is_private INTEGER,
  author_name TEXT,
  raw_json TEXT,
  synced_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, video_id)
);
CREATE INDEX IF NOT EXISTS ix_video_time ON video(account_id, create_time DESC);

CREATE TABLE IF NOT EXISTS video_sync_state (
  account_id TEXT PRIMARY KEY REFERENCES account(id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'idle',
  last_synced_at INTEGER,
  last_error TEXT,
  remote_video_count INTEGER,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_thread (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  account_id TEXT,
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_agent_thread ON agent_thread(workspace_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS agent_message (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES agent_thread(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  tool_calls_json TEXT,
  tool_call_id TEXT,
  tool_name TEXT,
  status TEXT,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_agent_message_seq ON agent_message(thread_id, seq);

CREATE TABLE IF NOT EXISTS agent_run (
  id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES agent_thread(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  error TEXT,
  provider TEXT,
  model TEXT,
  steps INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER NOT NULL,
  finished_at INTEGER
);
CREATE INDEX IF NOT EXISTS ix_agent_run_thread ON agent_run(thread_id, started_at DESC);

CREATE TABLE IF NOT EXISTS content_item (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  account_id TEXT,
  kind TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  meta_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'idea',
  source TEXT NOT NULL DEFAULT 'manual',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_content_kind ON content_item(workspace_id, kind, updated_at DESC);

CREATE TABLE IF NOT EXISTS memory_item (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  account_id TEXT,
  kind TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  content TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'user',
  confidence REAL NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_memory_account ON memory_item(account_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS model_config (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  label TEXT NOT NULL,
  base_url TEXT NOT NULL,
  model TEXT NOT NULL,
  key_cipher TEXT,
  key_hint TEXT,
  is_default INTEGER NOT NULL DEFAULT 0,
  tools INTEGER NOT NULL DEFAULT 1,
  last_test_at INTEGER,
  last_test_ok INTEGER,
  last_test_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_model_workspace ON model_config(workspace_id, is_default DESC);

CREATE TABLE IF NOT EXISTS automation_task (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  account_id TEXT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  interval_minutes INTEGER NOT NULL,
  prompt TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_run_at INTEGER,
  next_run_at INTEGER,
  last_status TEXT,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_automation_next ON automation_task(enabled, next_run_at);
`
  },
  {
    version: 3,
    name: 'agent_usage',
    sql: `
ALTER TABLE agent_run ADD COLUMN prompt_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE agent_run ADD COLUMN completion_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE agent_run ADD COLUMN total_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE agent_message ADD COLUMN attachments_json TEXT;
`
  }
]
