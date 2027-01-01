export const workspaceSchema = `
  CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY, name TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS chats (
    id TEXT PRIMARY KEY, title TEXT, projectId TEXT REFERENCES projects(id) ON DELETE SET NULL,
    pinned INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0, updatedAt INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS chat_settings (
    sessionId TEXT PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
    preferences TEXT, contextStartTaskId TEXT, updatedAt INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS run_contexts (
    runId TEXT PRIMARY KEY REFERENCES runs(runId) ON DELETE CASCADE,
    snapshot TEXT, options TEXT
  ) STRICT;
  CREATE TABLE IF NOT EXISTS schedules (
    id TEXT PRIMARY KEY REFERENCES chats(id), name TEXT NOT NULL, command TEXT NOT NULL,
    frequency TEXT NOT NULL, weekday INTEGER NOT NULL, time TEXT NOT NULL, enabled INTEGER NOT NULL,
    lastSlot TEXT
  ) STRICT;
  CREATE INDEX IF NOT EXISTS tasks_by_session ON tasks(sessionId);
  CREATE INDEX IF NOT EXISTS revisions_by_run ON revisions(runId);

  INSERT OR IGNORE INTO chats(id, title, updatedAt)
  SELECT sessionId, substr(input, 1, 50), createdAt FROM tasks t WHERE NOT EXISTS (
    SELECT 1 FROM runs r JOIN work_runs w USING(runId) WHERE r.taskId=t.taskId
  ) ORDER BY rowid;
  UPDATE chats SET updatedAt = max(updatedAt, coalesce((
    SELECT max(r.updatedAt) FROM runs r JOIN tasks t USING(taskId) WHERE t.sessionId = chats.id
  ), updatedAt));
`
