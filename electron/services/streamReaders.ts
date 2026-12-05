import { request, finalUrl, walk, nextData, metaContent, decodeEntities } from './webFetch'
import type { LinkKind, SourcePlaylist, SourceTrack } from './importTypes'

// Readers for links from streaming services that Garimpo converts to Deezer:
// Spotify (public player page, no login needed), Tidal (official API with the
// person's developer keys), Beatport (public store pages) and Qobuz (signed-in
// account). Each returns the same SourcePlaylist shape the converter uses.
// Parsing is kept in pure functions (parse*) so it can be tested offline.

// ---------------------------------------------------------------- Spotify

export interface SpotifyRef { kind: LinkKind; id: string }

/**
 * Accepts every shape Spotify hands out: open.spotify.com/track/ID,
 * open.spotify.com/intl-pt/album/ID, .../embed/playlist/ID, ?si= tracking,
 * spotify:track:ID URIs. Short links (spotify.link) need resolveSpotifyRef.
 */
export function parseSpotifyRef(input: string): SpotifyRef | null {
  const s = input.trim()
  const uri = /^spotify:(track|album|playlist|artist):([A-Za-z0-9]{10,40})$/.exec(s)
  if (uri) return { kind: uri[1] as LinkKind, id: uri[2] }
  const user = /^spotify:user:[^:]+:playlist:([A-Za-z0-9]{10,40})$/.exec(s)
  if (user) return { kind: 'playlist', id: user[1] }
  const m = /^(?:https?:\/\/)?(?:open|play)\.spotify\.com\/(?:intl-[a-z0-9-]+\/)?(?:embed\/)?(?:user\/[^/]+\/)?(track|album|playlist|artist)\/([A-Za-z0-9]{10,40})/i.exec(s)
  if (m) return { kind: m[1].toLowerCase() as LinkKind, id: m[2] }
  return null
}

export async function resolveSpotifyRef(input: string): Promise<SpotifyRef> {
  const direct = parseSpotifyRef(input)
  if (direct) return direct
  if (/^https:\/\/(?:spotify\.link|spotify\.app\.link)\//i.test(input.trim())) {
    const ref = parseSpotifyRef(await finalUrl(input.trim()))
    if (ref) return ref
  }
  throw new Error('E_LINK')
}

/** The entity object inside a Spotify embed page's __NEXT_DATA__. */
function spotifyEntity(data: any): any | null {
  const direct = data?.props?.pageProps?.state?.data?.entity
  if (direct && typeof direct === 'object') return direct
  let found: any = null
  walk(data, o => {
    if (found) return
    if (Array.isArray(o.trackList) && typeof (o.name ?? o.title) === 'string') found = o
    else if (typeof o.uri === 'string' && /^spotify:(track|album|playlist|artist):/.test(o.uri) && typeof (o.name ?? o.title) === 'string' && o.type) found = o
  })
  return found
}

function splitArtists(subtitle: unknown): string {
  return typeof subtitle === 'string' ? subtitle.split(/,\s*| · /)[0].replace(/ /g, ' ').trim() : ''
}

/** Parse the HTML of open.spotify.com/embed/{kind}/{id}. */
export function parseSpotifyEmbed(html: string, kind: LinkKind): SourcePlaylist {
  const data = nextData(html)
  const e = spotifyEntity(data)
  if (!e) throw new Error('E_PRIVATE')
  const name = String(e.name ?? e.title ?? '')
  const cover: string | undefined =
    e.coverArt?.sources?.slice().sort((a: any, b: any) => (b.width || 0) - (a.width || 0))[0]?.url ||
    e.visualIdentity?.image?.slice().sort((a: any, b: any) => (b.maxWidth || 0) - (a.maxWidth || 0))[0]?.url ||
    metaContent(html, 'og:image')
  if (kind === 'artist') return { service: 'spotify', kind, name, cover, tracks: [] }
  if (kind === 'track') {
    const artist = Array.isArray(e.artists) ? String(e.artists[0]?.name || '') : splitArtists(e.subtitle)
    const durationMs = typeof e.duration === 'number' ? e.duration : undefined
    return { service: 'spotify', kind, name, cover, subtitle: artist, tracks: [{ title: name, artist, durationMs }] }
  }
  const list: any[] = Array.isArray(e.trackList) ? e.trackList : []
  const tracks: SourceTrack[] = list
    .filter(t => t && typeof (t.title ?? t.name) === 'string')
    .map(t => ({
      ...(typeof t.uri === 'string' && /^spotify:track:/.test(t.uri) ? { sourceId: t.uri.split(':')[2] } : {}),
      title: String(t.title ?? t.name),
      artist: Array.isArray(t.artists) ? String(t.artists[0]?.name || '') : splitArtists(t.subtitle),
      album: kind === 'album' ? name : undefined,
      durationMs: typeof t.duration === 'number' ? t.duration : undefined
    }))
  if (!tracks.length) throw new Error('E_PRIVATE')
  const subtitle = typeof e.subtitle === 'string' ? e.subtitle.replace(/ /g, ' ') : undefined
  return { service: 'spotify', kind, name, cover, subtitle, tracks }
}

/** Reads any public Spotify link without a Spotify account or developer keys. */
export async function readSpotifyPublic(ref: SpotifyRef): Promise<SourcePlaylist> {
  const { body } = await request(`https://open.spotify.com/embed/${ref.kind}/${ref.id}`)
  return parseSpotifyEmbed(body, ref.kind)
}

// ---------------------------------------------------------------- Tidal

export interface TidalRef { kind: LinkKind; id: string }

export function parseTidalRef(input: string): TidalRef | null {
  const m = /^(?:https?:\/\/)?(?:www\.|listen\.|embed\.)?tidal\.com\/(?:browse\/)?(?:[a-z]{2}\/)?(?:album\/\d+\/)?(track|album|playlist|artist|mix)s?\/([0-9a-f-]{6,40})/i.exec(input.trim())
  if (!m || m[1].toLowerCase() === 'mix') return null
  return { kind: m[1].toLowerCase() as LinkKind, id: m[2] }
}

export interface TidalCredentials { clientId: string; clientSecret: string }

let tidalToken: { token: string; expires: number; key: string } | null = null

async function tidalAccessToken(c: TidalCredentials): Promise<string> {
  const key = c.clientId
  if (tidalToken && tidalToken.key === key && Date.now() < tidalToken.expires) return tidalToken.token
  let res
  try {
    res = await request('https://auth.tidal.com/v1/oauth2/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${c.clientId}:${c.clientSecret}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: 'grant_type=client_credentials'
    })
  } catch (e: any) {
    throw new Error(e?.message === 'E_NETWORK' ? 'E_NETWORK' : 'E_TIDALKEYS')
  }
  const j = JSON.parse(res.body)
  if (!j.access_token) throw new Error('E_TIDALKEYS')
  tidalToken = { token: j.access_token, expires: Date.now() + Math.max(60, (Number(j.expires_in) || 3600) - 120) * 1000, key }
  return j.access_token
}

/** "PT3M25S" → 205000 */
export function isoDurationMs(v: unknown): number | undefined {
  if (typeof v === 'number') return v > 10000 ? v : v * 1000
  if (typeof v !== 'string') return undefined
  const m = /^P(?:T)?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(v)
  if (!m) return undefined
  return Math.round(((Number(m[1] || 0) * 60 + Number(m[2] || 0)) * 60 + Number(m[3] || 0)) * 1000)
}

/** Track from a JSON:API "tracks" resource; artist names come from `artists` (id → name). */
export function tidalTrack(res: any, artists: Map<string, string>): SourceTrack | null {
  const a = res?.attributes
  if (!a || typeof a.title !== 'string') return null
  const ids: any[] = res.relationships?.artists?.data || []
  const artist = ids.map(x => artists.get(String(x.id))).find(Boolean) || ''
  const title = a.version && !a.title.includes(a.version) ? `${a.title} (${a.version})` : a.title
  return { title, artist, isrc: typeof a.isrc === 'string' ? a.isrc : undefined, durationMs: isoDurationMs(a.duration) }
}

/** Collects tracks, artists and the next page link from one JSON:API document. */
export function parseTidalDocument(doc: any): { order: string[]; tracks: Map<string, any>; artists: Map<string, string>; next: string | null } {
  const tracks = new Map<string, any>()
  const artists = new Map<string, string>()
  for (const inc of doc?.included || []) {
    if (inc?.type === 'tracks') tracks.set(String(inc.id), inc)
    if (inc?.type === 'artists' && typeof inc.attributes?.name === 'string') artists.set(String(inc.id), inc.attributes.name)
  }
  const rel = Array.isArray(doc?.data) ? doc : doc?.data?.relationships?.items
  const order = (rel?.data || []).filter((x: any) => x?.type === 'tracks').map((x: any) => String(x.id))
  const next = rel?.links?.next || doc?.links?.next || null
  return { order, tracks, artists, next: typeof next === 'string' ? next : null }
}

const TIDAL_API = 'https://openapi.tidal.com/v2'

async function tidalGet(path: string, token: string): Promise<any> {
  const url = path.startsWith('http') ? path : `${TIDAL_API}${path.startsWith('/') ? '' : '/'}${path}`
  const { body } = await request(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.api+json' } })
  return JSON.parse(body)
}

export async function readTidal(ref: TidalRef, creds: TidalCredentials | null, country = 'BR'): Promise<SourcePlaylist> {
  if (!creds?.clientId || !creds.clientSecret) throw new Error('E_TIDAL')
  const token = await tidalAccessToken(creds)
  const q = `countryCode=${country}`
  if (ref.kind === 'artist') {
    const doc = await tidalGet(`/artists/${ref.id}?${q}`, token)
    return { service: 'tidal', kind: 'artist', name: String(doc?.data?.attributes?.name || ''), tracks: [] }
  }
  if (ref.kind === 'track') {
    const doc = await tidalGet(`/tracks/${ref.id}?${q}&include=artists`, token)
    const { artists } = parseTidalDocument(doc)
    const t = tidalTrack(doc?.data, artists)
    if (!t) throw new Error('E_PRIVATE')
    return { service: 'tidal', kind: 'track', name: t.title, subtitle: t.artist, tracks: [t] }
  }
  const type = ref.kind === 'album' ? 'albums' : 'playlists'
  const first = await tidalGet(`/${type}/${ref.id}?${q}&include=items`, token)
  const attrs = first?.data?.attributes || {}
  const name = String(attrs.name ?? attrs.title ?? '')
  const upc = typeof attrs.barcodeId === 'string' ? attrs.barcodeId : undefined
  const order: string[] = []
  const trackRes = new Map<string, any>()
  const artists = new Map<string, string>()
  let page = parseTidalDocument(first)
  let pages = 0
  for (;;) {
    order.push(...page.order)
    page.tracks.forEach((v, k) => trackRes.set(k, v))
    page.artists.forEach((v, k) => artists.set(k, v))
    if (!page.next || pages >= 50) break
    pages++
    const next = page.next.includes('include=') ? page.next : `${page.next}${page.next.includes('?') ? '&' : '?'}include=items`
    page = parseTidalDocument(await tidalGet(next, token))
  }
  // Artist names, a few tracks at a time; best effort (ISRC alone finds the song).
  const missing = order.filter(id => trackRes.has(id) && !(trackRes.get(id).relationships?.artists?.data || []).some((a: any) => artists.has(String(a.id))))
  for (let i = 0; i < missing.length && i < 1000; i += 20) {
    try {
      const doc = await tidalGet(`/tracks?${q}&include=artists&filter[id]=${missing.slice(i, i + 20).join(',')}`, token)
      for (const r of doc?.data || []) trackRes.set(String(r.id), r)
      parseTidalDocument(doc).artists.forEach((v, k) => artists.set(k, v))
    } catch { break }
  }
  const tracks = order.map(id => tidalTrack(trackRes.get(id), artists)).filter((t): t is SourceTrack => !!t)
  if (!tracks.length) throw new Error('E_PRIVATE')
  return { service: 'tidal', kind: ref.kind, name, upc, tracks, truncated: pages >= 50 }
}

// ---------------------------------------------------------------- Beatport

export interface BeatportRef { kind: LinkKind; id: string; path: string }

export function parseBeatportRef(input: string): BeatportRef | null {
  const m = /^(?:https?:\/\/)?(?:www\.)?beatport\.com\/(?:[a-z]{2}\/)?(track|release|chart|artist|playlists\/share)\/(?:([^/?#]+)\/)?(\d+)/i.exec(input.trim())
  if (!m) return null
  const raw = m[1].toLowerCase()
  const kind: LinkKind = raw === 'track' ? 'track' : raw === 'release' ? 'album' : raw === 'artist' ? 'artist' : 'playlist'
  const path = raw === 'playlists/share' ? `playlists/share/${m[3]}` : `${raw}/${m[2] || 'x'}/${m[3]}`
  return { kind, id: m[3], path }
}

function beatportTitle(t: any): string {
  const mix = typeof t.mix_name === 'string' ? t.mix_name.trim() : ''
  return mix && !/^original mix$/i.test(mix) ? `${t.name} (${mix})` : String(t.name)
}

/** Beatport pages are Next.js: tracks sit in __NEXT_DATA__ with name, mix_name and artists. */
export function parseBeatportPage(html: string, ref: Pick<BeatportRef, 'kind' | 'id'>): SourcePlaylist {
  const data = nextData(html)
  const ogTitle = metaContent(html, 'og:title') || ''
  const cover = metaContent(html, 'og:image')
  if (ref.kind === 'artist') {
    let name = ''
    walk(data, o => { if (!name && String(o.id) === ref.id && typeof o.name === 'string' && o.slug !== undefined && !o.mix_name) name = o.name })
    return { service: 'beatport', kind: 'artist', name: name || ogTitle.split(/\s+[|:]\s+/)[0], cover, tracks: [] }
  }
  const tracks: SourceTrack[] = []
  const seen = new Set<string>()
  let name = ''
  walk(data, o => {
    if (typeof o.name === 'string' && typeof o.mix_name === 'string' && Array.isArray(o.artists)) {
      const key = String(o.id ?? `${o.name}|${o.mix_name}`)
      if (seen.has(key)) return
      seen.add(key)
      tracks.push({
        title: beatportTitle(o),
        artist: String(o.artists[0]?.name || ''),
        album: typeof o.release?.name === 'string' ? o.release.name : undefined,
        isrc: typeof o.isrc === 'string' && o.isrc ? o.isrc : undefined,
        durationMs: typeof o.length_ms === 'number' ? o.length_ms : undefined
      })
    } else if (!name && String(o.id) === ref.id && typeof o.name === 'string' && !o.mix_name) {
      name = o.name
    }
  })
  if (ref.kind === 'track') {
    // A track page also lists related tracks; keep the one the link points at.
    let main: any = null
    walk(data, o => { if (!main && String(o.id) === ref.id && typeof o.mix_name === 'string') main = o })
    if (main) {
      const t = { title: beatportTitle(main), artist: String(main.artists?.[0]?.name || ''), isrc: main.isrc || undefined, durationMs: main.length_ms }
      return { service: 'beatport', kind: 'track', name: t.title, subtitle: t.artist, cover, tracks: [t] }
    }
    if (tracks[0]) return { service: 'beatport', kind: 'track', name: tracks[0].title, subtitle: tracks[0].artist, cover, tracks: [tracks[0]] }
  }
  if (!tracks.length) throw new Error('E_PRIVATE')
  return { service: 'beatport', kind: ref.kind, name: name || ogTitle.split(/\s+[|:]\s+/)[0] || 'Beatport', cover, tracks }
}

export async function readBeatport(ref: BeatportRef): Promise<SourcePlaylist> {
  const { body } = await request(`https://www.beatport.com/${ref.path}`)
  return parseBeatportPage(body, ref)
}

// ---------------------------------------------------------------- Qobuz

export interface QobuzRef { kind: LinkKind; id: string }

export function parseQobuzRef(input: string): QobuzRef | null {
  const m = /^(?:https?:\/\/)?(?:open|play|www)\.qobuz\.com\/(?:[a-z]{2}-[a-z]{2}\/)?(track|album|playlist|artist|interpreter)\/(?:[^/?#]+\/)*?([A-Za-z0-9]+)(?:[/?#]|$)/i.exec(input.trim())
  if (!m) return null
  const raw = m[1].toLowerCase()
  return { kind: (raw === 'interpreter' ? 'artist' : raw) as LinkKind, id: m[2] }
}

export function qobuzTrack(t: any, albumTitle?: string): SourceTrack {
  const title = t.version ? `${t.title} (${t.version})` : String(t.title || '')
  return {
    title,
    artist: String(t.performer?.name || t.album?.artist?.name || ''),
    album: albumTitle || t.album?.title,
    isrc: typeof t.isrc === 'string' ? t.isrc : undefined,
    durationMs: typeof t.duration === 'number' ? t.duration * 1000 : undefined
  }
}

export interface QobuzApi {
  isLoggedIn(): boolean
  getTrack(id: string): Promise<any>
  getAlbum(id: string): Promise<any>
  getPlaylist(id: string): Promise<any>
}

export async function readQobuz(ref: QobuzRef, api: QobuzApi): Promise<SourcePlaylist> {
  if (!api.isLoggedIn()) throw new Error('E_QOBUZ')
  if (ref.kind === 'track') {
    const t = await api.getTrack(ref.id)
    const s = qobuzTrack(t)
    return { service: 'qobuz', kind: 'track', name: s.title, subtitle: s.artist, cover: t.album?.image?.large, tracks: [s] }
  }
  if (ref.kind === 'album') {
    const a = await api.getAlbum(ref.id)
    return {
      service: 'qobuz', kind: 'album', name: a.title, subtitle: a.artist?.name, cover: a.image?.large, upc: a.upc,
      tracks: (a.tracks?.items || []).map((t: any) => qobuzTrack({ ...t, album: a }, a.title))
    }
  }
  if (ref.kind === 'playlist') {
    const p = await api.getPlaylist(ref.id)
    return {
      service: 'qobuz', kind: 'playlist', name: p.name, subtitle: p.owner?.name, cover: p.images300?.[0] || p.image_rectangle?.[0],
      tracks: (p.tracks?.items || []).map((t: any) => qobuzTrack(t))
    }
  }
  throw new Error('E_KIND')
}

// ---------------------------------------------------------------- helpers

export { decodeEntities }
