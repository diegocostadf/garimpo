import * as fs from 'fs'
import { join } from 'path'
import { app, safeStorage } from 'electron'
import type { TidalCredentials } from './streamReaders'

// The person's Tidal developer keys (Client ID and Secret from
// developer.tidal.com), used only to read public Tidal playlists, albums and
// tracks for conversion. Stored encrypted with the system keychain.

const file = () => join(app.getPath('userData'), 'garimpo-tidal.bin')
let cached: TidalCredentials | null | undefined

export function getTidalCredentials(): TidalCredentials | null {
  if (cached !== undefined) return cached
  try {
    const raw = fs.readFileSync(file())
    const json = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf8')
    const c = JSON.parse(json)
    cached = c?.clientId && c?.clientSecret ? { clientId: String(c.clientId), clientSecret: String(c.clientSecret) } : null
  } catch {
    cached = null
  }
  return cached
}

export function setTidalCredentials(c: TidalCredentials | null): void {
  cached = c && c.clientId.trim() && c.clientSecret.trim() ? { clientId: c.clientId.trim(), clientSecret: c.clientSecret.trim() } : null
  try {
    if (!cached) { fs.rmSync(file(), { force: true }); return }
    const json = JSON.stringify(cached)
    fs.writeFileSync(file(), safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(json) : Buffer.from(json, 'utf8'), { mode: 0o600 })
  } catch (e) {
    console.error('[Tidal] could not save keys', (e as Error).message)
  }
}
