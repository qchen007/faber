import type { DatabaseSync } from 'node:sqlite'
import {
  UserError,
  workspace,
  schedule,
  chatPreferences,
  type ChatPreferences,
  type WorkspaceChange,
} from '@faber/runtime/domain'

export function readPreferences(row: Record<string, unknown>) {
  return {
    ...(row.preferences ? { preferences: chatPreferences.parse(JSON.parse(String(row.preferences))) } : {}),
    ...(row.contextStartTaskId ? { contextStartTaskId: String(row.contextStartTaskId) } : {}),
    ...(row.contextStartRunId ? { contextStartRunId: String(row.contextStartRunId) } : {}),
  }
}

export function savePreferences(db: DatabaseSync, id: string, preferences: ChatPreferences) {
  db.prepare(`INSERT INTO chat_settings(sessionId, preferences, updatedAt) VALUES (?, ?, ?)
    ON CONFLICT(sessionId) DO UPDATE SET preferences=excluded.preferences, updatedAt=excluded.updatedAt`).run(
    id,
    JSON.stringify(preferences),
    Date.now(),
  )
}

export function hasActivePrompt(db: DatabaseSync, id: string) {
  return !!db
    .prepare(`SELECT 1 FROM tasks t JOIN runs USING(taskId)
    WHERE sessionId=? AND status IN ('queued','running') AND substr(t.input,1,1)<>'/' LIMIT 1`)
    .get(id)
}

export function schedules(db: DatabaseSync) {
  return db
    .prepare(`SELECT s.*, c.projectId FROM schedules s JOIN chats c USING(id) ORDER BY s.rowid DESC`)
    .all()
    .map(({ lastSlot, ...row }) => ({
      ...schedule.parse({ ...row, enabled: !!row.enabled }),
      lastSlot: lastSlot === null ? null : String(lastSlot),
    }))
}

export function readWorkspace(db: DatabaseSync) {
  const active = activeChats(db)
  const chats = db
    .prepare(`SELECT id, coalesce(title, '新聊天') title, projectId, pinned, archived, c.updatedAt,
    s.preferences, s.contextStartTaskId, s.contextStartRunId FROM chats c LEFT JOIN chat_settings s ON s.sessionId=c.id
    ORDER BY pinned DESC, c.updatedAt DESC, c.rowid DESC`)
    .all()
  // Only summaries cross IPC. Project files and the two creator libraries share these references.
  const drafts = db
    .prepare(`SELECT v.artifactId, t.sessionId, v.kind, t.input, v.version, v.createdAt
    FROM revisions v JOIN runs r ON r.runId=v.runId JOIN tasks t ON t.taskId=r.taskId
    WHERE v.version=(SELECT max(version) FROM revisions WHERE artifactId=v.artifactId)
    ORDER BY v.createdAt DESC, v.rowid DESC`)
    .all()
  return workspace.parse({
    projects: db
      .prepare('SELECT id, name, pinned FROM projects ORDER BY pinned DESC, rowid DESC')
      .all()
      .map((row) => ({ id: String(row.id), name: String(row.name), pinned: !!row.pinned })),
    chats: chats.map(({ preferences, contextStartTaskId, contextStartRunId, ...row }) => ({
      ...row,
      ...readPreferences({ preferences, contextStartTaskId, contextStartRunId }),
      pinned: !!row.pinned,
      archived: !!row.archived,
      ...(active.has(row.id) && { activity: active.get(row.id) }),
    })),
    schedules: schedules(db).map(({ lastSlot: _slot, ...item }) => item),
    drafts,
  })
}

export function searchChats(db: DatabaseSync, query: string) {
  return db
    .prepare(`SELECT c.id FROM chats c WHERE instr(lower(c.title), lower(?)) > 0
    OR EXISTS (SELECT 1 FROM tasks t JOIN runs r USING(taskId)
      WHERE t.sessionId=c.id AND (instr(lower(t.input), lower(?)) > 0 OR instr(lower(r.text), lower(?)) > 0))`)
    .all(query, query, query)
    .map((row) => String(row.id))
}

function checkProject(db: DatabaseSync, id?: string | null) {
  if (id && !db.prepare('SELECT 1 FROM projects WHERE id=?').get(id)) throw new UserError('找不到项目。')
}

export function applyChange(db: DatabaseSync, change: WorkspaceChange) {
  switch (change.type) {
    case 'saveProject': {
      const { id, name, pinned } = change.project
      if (db.prepare('SELECT 1 FROM projects WHERE name=? COLLATE NOCASE AND id<>?').get(name, id)) {
        throw new UserError('已有同名项目。')
      }
      if (!db.prepare('UPDATE projects SET name=?, pinned=? WHERE id=?').run(name, Number(pinned), id).changes)
        throw new UserError('请先选择本地文件夹创建项目。')
      return
    }
    case 'removeProject':
      // SQLite foreign keys cannot span the temporary chat DB and the project catalog.
      db.prepare('UPDATE chats SET projectId=NULL WHERE projectId=?').run(change.id)
      db.prepare('DELETE FROM projects WHERE id=?').run(change.id)
      return
    case 'archiveProject':
      checkProject(db, change.id)
      db.prepare(`UPDATE chats SET archived=? WHERE projectId=?
        AND id NOT IN (SELECT id FROM schedules)`).run(Number(change.archived), change.id)
      return
    case 'createChat':
      checkProject(db, change.projectId)
      db.prepare('INSERT INTO chats(id, projectId, updatedAt) VALUES (?, ?, ?)').run(
        change.id,
        change.projectId,
        Date.now(),
      )
      return
    case 'saveSchedule': {
      const { id, projectId, name, command, frequency, weekday, time, enabled } = change.schedule
      checkProject(db, projectId)
      if (db.prepare('SELECT 1 FROM schedules WHERE id=?').get(id)) {
        db.prepare('UPDATE chats SET title=?, projectId=? WHERE id=?').run(name, projectId, id)
      } else {
        db.prepare('INSERT INTO chats(id, title, projectId, updatedAt) VALUES (?,?,?,?)').run(
          id,
          name,
          projectId,
          Date.now(),
        )
      }
      db.prepare(`INSERT INTO schedules(id, name, command, frequency, weekday, time, enabled)
        VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, command=excluded.command,
        frequency=excluded.frequency, weekday=excluded.weekday, time=excluded.time, enabled=excluded.enabled`).run(
        id,
        name,
        command,
        frequency,
        weekday,
        time,
        Number(enabled),
      )
      return
    }
    case 'removeSchedule':
      if (db.prepare('DELETE FROM schedules WHERE id=?').run(change.id).changes) {
        db.prepare('DELETE FROM chats WHERE id=? AND NOT EXISTS (SELECT 1 FROM tasks WHERE sessionId=?)').run(
          change.id,
          change.id,
        )
      }
      return
    case 'configureChat':
    case 'resetContext':
    case 'updateChat':
    case 'deleteChat': {
      const id = change.id
      if (db.prepare('SELECT 1 FROM schedules WHERE id=?').get(id))
        throw new UserError('请从定时任务管理该记录。')
      if (change.type === 'configureChat' || change.type === 'resetContext') {
        if (!db.prepare('SELECT 1 FROM chats WHERE id=?').get(id)) throw new UserError('找不到聊天。')
        if (change.type === 'configureChat') return savePreferences(db, id, change.preferences)
        if (hasActivePrompt(db, id)) throw new UserError('请等模型回复结束后再重置上下文。')
        // A follow-up to an older task is a new conversation turn, unlike an ordinary retry.
        const last = db
          .prepare(`SELECT taskId, (SELECT r.runId FROM runs r JOIN tasks t USING(taskId)
          WHERE t.sessionId=? ORDER BY r.rowid DESC LIMIT 1) runId
          FROM tasks WHERE sessionId=? ORDER BY rowid DESC LIMIT 1`)
          .get(id, id)
        if (last)
          db.prepare(`INSERT INTO chat_settings(sessionId, contextStartTaskId, contextStartRunId, updatedAt) VALUES (?, ?, ?, ?)
          ON CONFLICT(sessionId) DO UPDATE SET contextStartTaskId=excluded.contextStartTaskId,
          contextStartRunId=excluded.contextStartRunId, updatedAt=excluded.updatedAt`).run(
            id,
            String(last.taskId),
            String(last.runId),
            Date.now(),
          )
        return
      }
      if (change.type === 'updateChat') {
        checkProject(db, change.projectId)
        if (
          change.projectId !== undefined &&
          db
            .prepare(`SELECT 1 FROM tasks JOIN runs USING(taskId)
          JOIN project_runs USING(runId) LEFT JOIN action_calls a USING(runId) WHERE sessionId=? AND
          (status IN ('queued','running') OR (a.operation='write' AND a.state IN ('unknown','dispatchCommitted')))`)
            .get(id)
        )
          throw new UserError('请先结束项目任务并核对文件写入。')
        const result = db
          .prepare(`UPDATE chats SET title=coalesce(?,title), pinned=coalesce(?,pinned),
          archived=coalesce(?,archived), projectId=CASE WHEN ? THEN ? ELSE projectId END WHERE id=?`)
          .run(
            change.title ?? null,
            change.pinned == null ? null : Number(change.pinned),
            change.archived == null ? null : Number(change.archived),
            Number(change.projectId !== undefined),
            change.projectId ?? null,
            id,
          )
        if (!result.changes) throw new UserError('找不到聊天。')
        return
      }
      const runs = 'SELECT runId FROM runs JOIN tasks USING(taskId) WHERE sessionId=?'
      if (db.prepare(runs + " AND status IN ('queued','running')").get(id)) {
        throw new UserError('请等运行结束后再删除聊天。')
      }
      if (
        db
          .prepare(
            "SELECT 1 FROM action_calls WHERE state IN ('unknown','dispatchCommitted') AND operation='write' AND runId IN (" +
              runs +
              ')',
          )
          .get(id)
      )
        throw new UserError('请先核对未确认的文件写入。')
      db.prepare('DELETE FROM revisions WHERE runId IN (' + runs + ')').run(id)
      db.prepare('DELETE FROM events WHERE runId IN (' + runs + ')').run(id)
      db.prepare('DELETE FROM runs WHERE taskId IN (SELECT taskId FROM tasks WHERE sessionId=?)').run(id)
      db.prepare('DELETE FROM tasks WHERE sessionId=?').run(id)
      db.prepare('DELETE FROM chats WHERE id=?').run(id)
    }
  }
}

function activeChats(db: DatabaseSync) {
  return new Map(
    db
      .prepare(`SELECT t.sessionId, CASE
    WHEN json_extract(a.snapshot,'$.approvalId') IS NOT NULL THEN 'approval'
    WHEN json_extract(a.snapshot,'$.phase')='paused' THEN 'paused'
    ELSE 'running' END activity FROM runs r JOIN tasks t USING(taskId)
    LEFT JOIN agent_runs a USING(runId) WHERE r.status IN ('queued','running')`)
      .all()
      .map((row) => [row.sessionId, row.activity]),
  )
}
