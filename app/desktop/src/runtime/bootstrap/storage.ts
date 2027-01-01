import { SqliteRunStore } from '@faber/adapters/storage'

export function openStore(file?: string, projectFile?: string) {
  return new SqliteRunStore(file, projectFile)
}
