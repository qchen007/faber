import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vitest'
import { createDesktopHost } from '@desktop/runtime/bootstrap/execution'
import { SqliteRunStore } from '@faber/adapters/storage'
import { createClient } from '@faber/sdk'
import { initialSchema } from '../../../packages/adapters/storage/sqlite/migrations/initial'

test('旧库没有修订表时保留原始历史，新增草稿可在同一库中重启恢复', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'faber-migration-'))
  const file = join(dir, 'history.sqlite')
  const taskId = crypto.randomUUID()
  const runId = crypto.randomUUID()
  const old = new DatabaseSync(file)
  try {
    old.exec(initialSchema)
    old.prepare('INSERT INTO tasks VALUES (?, ?, ?, ?)').run(taskId, crypto.randomUUID(), '/version', 1)
    old.prepare('INSERT INTO runs VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(runId, taskId, crypto.randomUUID(), 'start', 'completed', 'Faber v0.1', 3, 3)
    for (const [index, status] of ['queued', 'running', 'completed'].entries()) {
      old.prepare('INSERT INTO events VALUES (?, ?, ?, ?)').run(runId, index + 1, status, index + 1)
    }
  } finally {
    old.close()
  }

  let store = new SqliteRunStore(file)
  try {
    const host = createDesktopHost(store)
    const client = createClient({ request: async command => host.request(command) })
    const original = await client.read(runId)
    expect((await client.workspace()).chats[0]?.title).toBe('/version')
    expect(original.artifactId).toBeUndefined()
    expect(original.run.text).toBe('Faber v0.1')
    const started = await client.start('/plugin create 兼容')
    const entry = await client.read(started.run.runId)
    const versions = await client.revisions(entry.artifactId!)
    store.close()
    store = new SqliteRunStore(file)
    expect(store.history()).toEqual([original, entry])
    expect(store.events(runId, 0)).toHaveLength(3)
    expect(store.revisions(entry.artifactId!)).toEqual(versions)
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
test('T18 旧版两类修订迁移与重复打开不破坏已有内容',()=>{
 const fileDir=mkdtempSync(join(tmpdir(),'faber-migrate-doc-'))
 const file=join(fileDir,'db.sqlite')
 const task=crypto.randomUUID(),run=crypto.randomUUID(),artifact=crypto.randomUUID()
 try {
   const old=new DatabaseSync(file)
   old.exec(initialSchema)
   old.exec(`CREATE TABLE revisions (revisionId TEXT PRIMARY KEY,artifactId TEXT NOT NULL,runId TEXT NOT NULL,
     version INTEGER NOT NULL,kind TEXT NOT NULL CHECK (kind IN ('skill','plugin')),content TEXT NOT NULL,createdAt INTEGER NOT NULL) STRICT`)
   old.prepare('INSERT INTO tasks VALUES (?,?,?,?)').run(task,crypto.randomUUID(),'/help',1)
   old.prepare('INSERT INTO runs VALUES (?,?,?,?,?,?,?,?)').run(run,task,crypto.randomUUID(),'start','completed','result',3,2)
   old.prepare('INSERT INTO revisions VALUES (?,?,?,?,?,?,?)').run(crypto.randomUUID(),artifact,run,1,'skill','old',2)
   old.close()
   for(let i=0;i<2;i++){
     const store=new SqliteRunStore(file)
     try {expect(store.revisions(artifact)).toMatchObject([{kind:'skill',content:'old',version:1}])}
     finally {store.close()}
   }
 } finally {rmSync(fileDir,{recursive:true,force:true})}
})
