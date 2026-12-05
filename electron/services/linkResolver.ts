import { fetchDeezerPublicJson } from './deezerPublicApi'
import { detectService, matchTrack, readSource } from './playlistImport'
import { parseSpotifyRef, parseTidalRef, parseBeatportRef, parseQobuzRef, resolveSpotifyRef } from './streamReaders'
import { finalUrl } from './webFetch'
import type { ImportService, LinkKind, SourcePlaylist } from './importTypes'

// Search box conversion: a link from another service (Spotify, Apple Music,
// YouTube, Tidal, Beatport, Qobuz) becomes the same item on Deezer, ready to
// download. Playlists go to the converter (they can be long); songs, albums
// and artists are matched here.

export interface ResolvedLink {
  service: ImportService
  kind: LinkKind
  /** The link as read from the source (title, artist, cover), when it was read. */
  source?: Pick<SourcePlaylist, 'name' | 'subtitle' | 'cover'> & { trackCount: number }
  /** The Deezer item, or null when nothing close enough was found. */
  deezer: { type: LinkKind; id: number; track?: any } | null
  /** For playlists: the link the converter should read. */
  url?: string
  /** Text to search for when there was no match. */
  query?: string
}

/** What a link points at, from the URL alone (short links are followed). */
export async function linkKind(url: string): Promise<{ service: ImportService; kind: LinkKind } | null> {
  const service = detectService(url)
  if (!service || service === 'text') return null
  let kind: LinkKind | null = null
  switch (service) {
    case 'spotify': kind = (parseSpotifyRef(url) || await resolveSpotifyRef(url).catch(() => null))?.kind || null; break
    case 'tidal': kind = parseTidalRef(url)?.kind || null; break
    case 'beatport': kind = parseBeatportRef(url)?.kind || null; break
    case 'qobuz': kind = parseQobuzRef(url)?.kind || null; break
    case 'applemusic':
      kind = /\/song\//.test(url) || /[?&]i=\d+/.test(url) ? 'track' : /\/album\//.test(url) ? 'album' : /\/artist\//.test(url) ? 'artist' : /\/playlist\//.test(url) ? 'playlist' : null
      break
    case 'youtube':
    case 'youtubemusic': {
      try {
        const u = new URL(url)
        const list = u.searchParams.get('list')
        kind = list && !/^RD/.test(list) ? 'playlist' : (u.searchParams.get('v') || u.hostname.endsWith('youtu.be')) ? 'track' : list ? 'playlist' : null
      } catch { kind = null }
      break
    }
    case 'deezer':
    case 'timmusic': {
      const m = /deezer\.com\/(?:[\w-]+\/)?(playlist|album|track|artist)\/\d+/.exec(url)
      kind = (m?.[1] as LinkKind) || 'playlist'
      break
    }
  }
  return kind ? { service, kind } : null
}

export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/\s*[([](?:feat|ft|with|com|part)\.?[^)\]]*[)\]]/g, '')
    .replace(/\s*[-–]\s*(?:remaster(?:ed)?|deluxe|expanded|edition|single|ep)\b.*$/g, '')
    .replace(/\s*[([](?:remaster(?:ed)?|deluxe|expanded|edition|ao vivo|live)[^)\]]*[)\]]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function similar(a: string, b: string): boolean {
  const x = normalizeName(a)
  const y = normalizeName(b)
  return !!x && !!y && (x === y || x.startsWith(y) || y.startsWith(x))
}

/** The Deezer album for a source album: barcode first, then its songs, then a title search. */
export async function findDeezerAlbum(src: SourcePlaylist): Promise<number | null> {
  if (src.upc) {
    try {
      const a: any = await fetchDeezerPublicJson(`https://api.deezer.com/album/upc:${encodeURIComponent(src.upc)}`)
      if (a?.id) return a.id
    } catch { /* not found by barcode */ }
  }
  const votes = new Map<number, number>()
  for (const t of src.tracks.slice(0, 3)) {
    try {
      const m = await matchTrack(t)
      const album: any = (m.deezer as any)?.album
      if (album?.id && (!src.name || similar(album.title || '', src.name))) votes.set(album.id, (votes.get(album.id) || 0) + 1)
    } catch { /* next song */ }
  }
  const best = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]
  if (best) return best[0]
  const artist = src.subtitle || src.tracks[0]?.artist || ''
  try {
    const q = artist ? `artist:"${artist}" album:"${src.name}"` : src.name
    const r: any = await fetchDeezerPublicJson(`https://api.deezer.com/search/album?q=${encodeURIComponent(q)}&limit=10`)
    const hits: any[] = r?.data || []
    const hit = hits.find(h => similar(h.title, src.name) && (!artist || similar(h.artist?.name || '', artist)))
    return hit?.id ?? null
  } catch {
    return null
  }
}

export async function findDeezerArtist(name: string): Promise<number | null> {
  if (!name.trim()) return null
  try {
    const r: any = await fetchDeezerPublicJson(`https://api.deezer.com/search/artist?q=${encodeURIComponent(name)}&limit=10`)
    const hits: any[] = r?.data || []
    const exact = hits.find(h => normalizeName(h.name || '') === normalizeName(name))
    return (exact || hits[0])?.id ?? null
  } catch {
    return null
  }
}

/** Deezer (and TIM Music) links already point at a Deezer item; short links are followed. */
async function resolveDeezerLink(url: string, service: ImportService): Promise<ResolvedLink> {
  const pattern = /deezer\.com\/(?:[\w-]+\/)?(playlist|album|track|artist)\/(\d+)/
  let m = pattern.exec(url)
  if (!m) m = pattern.exec(await finalUrl(url))
  if (!m) throw new Error('E_LINK')
  const kind = m[1] as LinkKind
  const id = Number(m[2])
  if (kind === 'track') {
    const track: any = await fetchDeezerPublicJson(`https://api.deezer.com/track/${id}`)
    if (!track?.id) throw new Error('E_PRIVATE')
    return {
      service, kind, deezer: { type: 'track', id, track },
      source: { name: track.title, subtitle: track.artist?.name, cover: track.album?.cover_medium, trackCount: 1 }
    }
  }
  return { service, kind, deezer: { type: kind, id } }
}

export async function resolveLink(url: string): Promise<ResolvedLink> {
  const k = await linkKind(url)
  if (!k) throw new Error('E_LINK')
  if (k.service === 'deezer' || k.service === 'timmusic') return resolveDeezerLink(url, k.service)
  if (k.kind === 'playlist') return { service: k.service, kind: 'playlist', deezer: null, url }
  const src = await readSource({ url })
  const kind = src.kind || k.kind
  const source = { name: src.name, subtitle: src.subtitle, cover: src.cover, trackCount: src.tracks.length }
  if (kind === 'artist') {
    const id = await findDeezerArtist(src.name)
    return { service: k.service, kind, source, deezer: id ? { type: 'artist', id } : null, query: src.name }
  }
  if (kind === 'album') {
    const id = await findDeezerAlbum(src)
    return { service: k.service, kind, source, deezer: id ? { type: 'album', id } : null, query: `${src.subtitle || src.tracks[0]?.artist || ''} ${src.name}`.trim() }
  }
  if (kind === 'track' && src.tracks[0]) {
    const m = await matchTrack(src.tracks[0])
    const t: any = m.deezer
    const query = `${src.tracks[0].artist} ${src.tracks[0].title}`.trim()
    return { service: k.service, kind, source, deezer: t?.id && m.confidence >= 55 ? { type: 'track', id: t.id, track: t } : null, query }
  }
  // A playlist that only turned out to be one when read (e.g. an Apple Music link without a type in the path).
  return { service: k.service, kind: 'playlist', deezer: null, url }
}
