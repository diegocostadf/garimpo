// Saves a converted playlist to the signed-in Deezer account (Deezer's own
// web API: playlist.create, then playlist.addSongs in batches).

export interface GwApi { apiCall(method: string, params: Record<string, any>): Promise<any> }

const BATCH = 200
const MAX = 2000

function gwError(res: any): string | null {
  const e = res?.error
  if (!e || (Array.isArray(e) && !e.length) || (typeof e === 'object' && !Object.keys(e).length)) return null
  return typeof e === 'string' ? e : JSON.stringify(e).slice(0, 200)
}

export async function saveDeezerPlaylist(api: GwApi, name: string, trackIds: number[], opts: { public?: boolean } = {}): Promise<{ id: number; added: number }> {
  const ids = [...new Set(trackIds.filter(n => Number.isInteger(n) && n > 0))].slice(0, MAX)
  if (!ids.length) throw new Error('E_EMPTY')
  const title = (name || 'Garimpo').trim().slice(0, 100)
  const created = await api.apiCall('playlist.create', {
    title,
    description: 'Convertida pelo Garimpo',
    status: opts.public ? 0 : 1,
    songs: ids.slice(0, BATCH).map((id, i) => [id, i])
  })
  const err = gwError(created)
  if (err) throw new Error(`E_DEEZERSAVE:${err}`)
  const id = Number(created?.results)
  if (!id) throw new Error('E_DEEZERSAVE')
  let added = Math.min(BATCH, ids.length)
  for (let at = BATCH; at < ids.length; at += BATCH) {
    const chunk = ids.slice(at, at + BATCH)
    const r = await api.apiCall('playlist.addSongs', { playlist_id: id, songs: chunk.map((sid, i) => [sid, at + i]), offset: -1 })
    if (gwError(r)) break
    added += chunk.length
  }
  return { id, added }
}
