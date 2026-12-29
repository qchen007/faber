import { SqliteRunStore } from '@faber/adapters/storage'

export function openStore(file?: string) {
  return new SqliteRunStore(file)
}
