import { safeStorage } from 'electron'
import { readFile, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { join } from 'node:path'

export async function workKey(directory: string) {
  if (
    !(await safeStorage.isAsyncEncryptionAvailable()) ||
    (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
  )
    return
  const path = join(directory, 'workbench.key')
  try {
    const value = await safeStorage.decryptStringAsync(await readFile(path))
    return Buffer.from(value.result, 'base64')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    const key = randomBytes(32)
    await writeFile(path, await safeStorage.encryptStringAsync(key.toString('base64')), {
      flag: 'wx',
      mode: 0o600,
    })
    return key
  }
}
