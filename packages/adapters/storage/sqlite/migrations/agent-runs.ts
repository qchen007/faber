// Additive tables keep legacy runs readable. No user file contents in the journal.
export const agentSchema = `
  CREATE TABLE IF NOT EXISTS agent_runs (
    runId TEXT PRIMARY KEY REFERENCES runs ON DELETE CASCADE, snapshot TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS agent_steps (
    runId TEXT NOT NULL REFERENCES agent_runs ON DELETE CASCADE,
    sequence INTEGER NOT NULL, turn INTEGER NOT NULL, progress TEXT NOT NULL, record TEXT NOT NULL,
    PRIMARY KEY(runId, sequence)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS action_calls (
    callId TEXT PRIMARY KEY, runId TEXT NOT NULL REFERENCES agent_runs ON DELETE CASCADE,
    stepKey TEXT NOT NULL, operation TEXT NOT NULL, digest TEXT NOT NULL, target TEXT NOT NULL,
    state TEXT NOT NULL, dispatchId TEXT UNIQUE, evidence TEXT, UNIQUE(runId,stepKey)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS unresolved_calls ON action_calls(target,state);
  CREATE TABLE IF NOT EXISTS approval_requests (
    approvalId TEXT PRIMARY KEY, callId TEXT NOT NULL REFERENCES action_calls ON DELETE CASCADE,
    expiresAt INTEGER NOT NULL, state TEXT NOT NULL, consumedBy TEXT UNIQUE
  ) STRICT;
  CREATE TABLE IF NOT EXISTS control_requests (
    requestId TEXT PRIMARY KEY, runId TEXT NOT NULL REFERENCES agent_runs ON DELETE CASCADE,
    operation TEXT NOT NULL, expected INTEGER NOT NULL
  ) STRICT;
`
