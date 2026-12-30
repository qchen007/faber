import type { DatabaseSync } from 'node:sqlite'
import { projectProgress } from '@faber/runtime/events'
import type { ActionRecord, Run, StepRecord } from '@faber/runtime/domain'
import { isActive, UserError } from '@faber/runtime/domain'

function requireOne(changes: number | bigint) {
  if (changes !== 1) throw new Error('调用状态或批准已变更')
}

export function recordStep(db: DatabaseSync, run: Run, record: StepRecord = {}) {
  if (!run.agent) return
  db.prepare(
    'INSERT INTO agent_runs VALUES (?,?) ON CONFLICT(runId) DO UPDATE SET snapshot=excluded.snapshot',
  ).run(run.runId, JSON.stringify(run.agent))
  db.prepare('INSERT INTO agent_steps VALUES (?,?,?,?,?)').run(
    run.runId,
    run.sequence,
    run.agent.turn,
    JSON.stringify(projectProgress(run)),
    JSON.stringify(record),
  )
  if (record.control)
    db.prepare('INSERT INTO control_requests VALUES (?,?,?,?)').run(
      record.control.requestId,
      run.runId,
      record.control.type,
      record.control.expectedControlVersion,
    )
  if (record.action) saveCall(db, run, record.action)
  if (!isActive(run.status)) {
    db.prepare(`UPDATE approval_requests SET state='voided' WHERE state IN ('pending','approved')
      AND callId IN (SELECT callId FROM action_calls WHERE runId=?)`).run(run.runId)
    db.prepare(
      `UPDATE action_calls SET state='voided' WHERE runId=? AND state IN ('proposed','awaitingApproval','authorized')`,
    ).run(run.runId)
    if (run.status === 'interrupted')
      db.prepare("UPDATE action_calls SET state='unknown' WHERE runId=? AND state='dispatchCommitted'").run(
        run.runId,
      )
  }
}

function saveCall(db: DatabaseSync, run: Run, a: ActionRecord) {
  const { callId, state, approvalId, dispatchId } = a
  if (state === 'proposed') {
    db.prepare(`INSERT INTO action_calls (callId,runId,stepKey,operation,digest,target,state)
      VALUES (?,?,?,?,?,?,?)`).run(callId, run.runId, a.key, a.operation, a.digest, a.target, state)
    return
  }
  const prev = db
    .prepare('SELECT * FROM action_calls WHERE runId=? AND callId=? AND digest=?')
    .get(run.runId, callId, a.digest)
  if (!prev || prev.target !== a.target || prev.operation !== a.operation) throw new Error('调用不匹配')
  if (state === 'awaitingApproval') {
    if (prev.state === 'awaitingApproval') {
      db.prepare("UPDATE approval_requests SET state='voided' WHERE callId=? AND state='pending'").run(callId)
    }
    if ((prev.state !== 'proposed' && prev.state !== 'awaitingApproval') || !approvalId || !a.expiresAt)
      throw new Error('申请不匹配')
    db.prepare("INSERT INTO approval_requests VALUES (?,?,?,'pending',NULL)").run(
      approvalId,
      callId,
      a.expiresAt,
    )
  } else if (state === 'authorized' || state === 'rejected' || state === 'voided') {
    if (prev.state !== 'proposed' && prev.state !== 'awaitingApproval') throw new Error('决定不匹配')
    if (prev.state === 'awaitingApproval') {
      requireOne(
        db
          .prepare("UPDATE approval_requests SET state=? WHERE callId=? AND approvalId=? AND state='pending'")
          .run(state === 'authorized' ? 'approved' : state, callId, approvalId ?? '').changes,
      )
    }
  } else if (state === 'dispatchCommitted') {
    if (
      prev.state !== 'authorized' ||
      !dispatchId ||
      !isActive(run.status) ||
      run.agent!.deadlineAt <= Date.now()
    ) {
      throw new Error('不能登记派发')
    }
    const approval = db
      .prepare("SELECT * FROM approval_requests WHERE callId=? AND state IN ('pending','approved')")
      .get(callId)
    if (approval || approvalId) {
      requireOne(
        db
          .prepare(`UPDATE approval_requests SET state='consumed',consumedBy=?
        WHERE callId=? AND approvalId=? AND state='approved' AND expiresAt>?`)
          .run(dispatchId, callId, approvalId ?? '', Date.now()).changes,
      )
    }
    if (
      a.operation === 'write' &&
      db
        .prepare(`SELECT 1 FROM action_calls WHERE target=? AND operation='write'
      AND state IN ('dispatchCommitted','unknown')`)
        .get(a.target)
    )
      throw new UserError('目标存在未核对写入，请先核对上次操作。')
  } else if (
    !dispatchId ||
    prev.dispatchId !== dispatchId ||
    (prev.state !== 'dispatchCommitted' && prev.state !== 'unknown')
  )
    throw new Error('回执不匹配')
  db.prepare('UPDATE action_calls SET state=?, dispatchId=?, evidence=? WHERE callId=?').run(
    state,
    dispatchId ?? null,
    a.evidence ?? null,
    callId,
  )
}
