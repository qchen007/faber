import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { safeStorage } from 'electron'
import { z } from 'zod'

export class Vault {
  private readonly memory = new Map<string, string>()
  constructor(
    private readonly directory: string,
    readonly available: boolean,
  ) {}

  static async open(directory: string) {
    let available = false
    try {
      available =
        (await safeStorage.isAsyncEncryptionAvailable()) &&
        !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
    } catch {
      /* Allow an explicitly session-only credential. */
    }
    return new Vault(join(directory, 'credentials'), available)
  }

  private path(ref: string) {
    return join(this.directory, z.uuid().parse(ref) + '.bin')
  }

  async save(target: string, key: string, sessionOnly: boolean) {
    const ref = randomUUID()
    const raw = JSON.stringify({ target, key })
    if (sessionOnly) this.memory.set(ref, raw)
    else {
      if (!this.available) throw new Error('NO_VAULT')
      const encrypted = await safeStorage.encryptStringAsync(raw)
      await mkdir(this.directory, { recursive: true })
      await writeFile(this.path(ref), encrypted, { mode: 0o600, flag: 'wx' })
    }
    return ref
  }

  async read(ref: string, target: string, sessionOnly: boolean) {
    let raw = this.memory.get(ref)
    if (!raw && !sessionOnly && this.available) {
      raw = (await safeStorage.decryptStringAsync(await readFile(this.path(ref)))).result
    }
    if (!raw) throw new Error('MISSING')
    const decoded = JSON.parse(raw)
    if (decoded.target !== target || typeof decoded.key !== 'string' || !decoded.key)
      throw new Error('MISMATCH')
    return decoded.key as string
  }

  async remove(ref: string) {
    this.memory.delete(ref)
    await rm(this.path(ref), { force: true })
  }
}
