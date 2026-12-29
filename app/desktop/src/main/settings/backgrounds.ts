import { randomUUID } from 'node:crypto'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { dialog, nativeImage, protocol, type BrowserWindow } from 'electron'
import { backgroundFile, type SettingsStore } from './store'

const limit = 12 * 1024 * 1024

function validSize(width: number, height: number) {
  return width > 0 && height > 0 && width <= 8192 && height <= 8192 && width * height <= 24_000_000
}

// Check dimensions before allocating a decoded bitmap, even for small compressed files.
function fitsImageLimit(data: Buffer) {
  if (data.length < 24 || data.length > limit) return false
  if (data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') {
    return validSize(data.readUInt32BE(16), data.readUInt32BE(20))
  }
  if (data.readUInt16BE(0) !== 0xffd8) return false
  // JPEG frame header follows a variable number of length-prefixed segments.
  let offset = 2
  while (offset + 9 < data.length && data[offset] === 0xff) {
    while (data[offset] === 0xff) offset++
    const marker = data[offset++]
    if (!marker || marker === 0xda || marker === 0xd9 || offset + 7 > data.length) return false
    const length = data.readUInt16BE(offset)
    if (length < 2 || offset + length > data.length) return false
    if (marker >= 0xc0 && marker <= 0xc3) {
      return validSize(data.readUInt16BE(offset + 5), data.readUInt16BE(offset + 3))
    }
    offset += length
  }
  return false
}

export async function selectBackground(window: BrowserWindow, store: SettingsStore) {
  const selection = await dialog.showOpenDialog(window, {
    title: '选择背景图片',
    properties: ['openFile'],
    filters: [{ name: 'PNG 或 JPEG 图片', extensions: ['png', 'jpg', 'jpeg'] }],
  })
  const path = selection.filePaths[0]
  if (selection.canceled || !path || window.isDestroyed()) return store.read()
  const file = await stat(path)
  if (!file.isFile() || file.size > limit) throw new Error()
  const data = await readFile(path)
  if (!fitsImageLimit(data)) throw new Error()
  const image = nativeImage.createFromBuffer(data)
  const { width, height } = image.getSize()
  if (image.isEmpty() || !validSize(width, height)) throw new Error()

  const scaled = Math.max(width, height) > 2560
    ? image.resize(width >= height ? { width: 2560 } : { height: 2560 }) : image
  const id = randomUUID()
  const target = backgroundFile(store.directory, id)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, scaled.toPNG(), { flag: 'wx', mode: 0o600 })
  return store.replaceImage(id)
}

// Only serve the active, re-encoded copy. No renderer-supplied file paths.
export function serveBackground(store: SettingsStore) {
  protocol.handle('faber-background', async request => {
    const id = store.current.appearance.background.imageId
    if (request.method !== 'GET' || !id || request.url !== 'faber-background://local/' + id) {
      return new Response(null, { status: 404 })
    }
    try {
      const bytes = await readFile(backgroundFile(store.directory, id))
      return new Response(bytes, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' } })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
}
