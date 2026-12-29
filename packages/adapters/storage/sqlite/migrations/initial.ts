export const initialSchema = `
  CREATE TABLE IF NOT EXISTS tasks (
    taskId TEXT PRIMARY KEY,
    sessionId TEXT NOT NULL,
    input TEXT NOT NULL,
    createdAt INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS runs (
    runId TEXT PRIMARY KEY,
    taskId TEXT NOT NULL REFERENCES tasks(taskId),
    requestId TEXT NOT NULL UNIQUE,
    operation TEXT NOT NULL,
    status TEXT NOT NULL,
    text TEXT NOT NULL,
    sequence INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS runs_by_task ON runs(taskId);
  CREATE UNIQUE INDEX IF NOT EXISTS active_task ON runs(taskId)
    WHERE status IN ('queued', 'running');

  CREATE TABLE IF NOT EXISTS run_models (
    runId TEXT PRIMARY KEY REFERENCES runs(runId) ON DELETE CASCADE,
    selection TEXT NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS events (
    runId TEXT NOT NULL REFERENCES runs(runId),
    sequence INTEGER NOT NULL,
    status TEXT NOT NULL,
    updatedAt INTEGER NOT NULL,
    PRIMARY KEY (runId, sequence)
  ) STRICT;
`
