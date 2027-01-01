// Project metadata outlives chat history. With temporary chats only the catalog is on disk.
export const workspaceSchema = (catalog: 'main' | 'catalog') => `
  CREATE TABLE IF NOT EXISTS ${catalog}.projects (
    id TEXT PRIMARY KEY, name TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS ${catalog}.project_directories (
    projectId TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    bindingId TEXT NOT NULL UNIQUE, generation INTEGER NOT NULL, identity TEXT NOT NULL,
    root TEXT NOT NULL, name TEXT NOT NULL, branch TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS chats (
    id TEXT PRIMARY KEY, title TEXT, projectId TEXT ${catalog === 'main' ? 'REFERENCES projects(id) ON DELETE SET NULL' : ''},
    pinned INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0, updatedAt INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS chat_settings (
    sessionId TEXT PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
    preferences TEXT, contextStartTaskId TEXT, contextStartRunId TEXT, updatedAt INTEGER NOT NULL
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

  -- Older repository tasks had session ids but no chat. Keep renamed/moved chats intact.
  INSERT OR IGNORE INTO chats(id, title, updatedAt, projectId)
  SELECT t.sessionId, substr(t.input, 1, 50), t.createdAt, (
    SELECT p.id FROM runs r JOIN work_runs w USING(runId) JOIN projects p ON p.id=w.projectId
    WHERE r.taskId=t.taskId LIMIT 1
  ) FROM tasks t ORDER BY t.rowid;
  UPDATE chats SET updatedAt = max(updatedAt, coalesce((
    SELECT max(r.updatedAt) FROM runs r JOIN tasks t USING(taskId) WHERE t.sessionId = chats.id
  ), updatedAt));
`
