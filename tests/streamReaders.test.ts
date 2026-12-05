import { describe, expect, test, mock } from 'bun:test'
mock.module('electron', () => ({ app: { getPath: () => '/tmp', getVersion: () => '0.0.0', isPackaged: false }, safeStorage: {} }))
const R = await import('../electron/services/streamReaders')
const { linkKind, normalizeName } = await import('../electron/services/linkResolver')
const { saveDeezerPlaylist } = await import('../electron/services/deezerPlaylistSave')
const { detectService } = await import('../electron/services/playlistImport')

const page = (data: unknown, extra = '') =>
  `<html><head>${extra}</head><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script></body></html>`

describe('Spotify links', () => {
  test('every link shape', () => {
    expect(R.parseSpotifyRef('https://open.spotify.com/intl-pt/track/4iV5W9uYEdYUVa79Axb7Rh?si=abc')).toEqual({ kind: 'track', id: '4iV5W9uYEdYUVa79Axb7Rh' })
    expect(R.parseSpotifyRef('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M')).toEqual({ kind: 'playlist', id: '37i9dQZF1DXcBWIGoYBM5M' })
    expect(R.parseSpotifyRef('open.spotify.com/embed/album/1DFixLWuPkv3KT3TnV35m3')).toEqual({ kind: 'album', id: '1DFixLWuPkv3KT3TnV35m3' })
    expect(R.parseSpotifyRef('https://open.spotify.com/intl-es-419/artist/0TnOYISbd1XYRBk9myaseg')).toEqual({ kind: 'artist', id: '0TnOYISbd1XYRBk9myaseg' })
    expect(R.parseSpotifyRef('spotify:track:4iV5W9uYEdYUVa79Axb7Rh')).toEqual({ kind: 'track', id: '4iV5W9uYEdYUVa79Axb7Rh' })
    expect(R.parseSpotifyRef('spotify:user:someone:playlist:37i9dQZF1DXcBWIGoYBM5M')).toEqual({ kind: 'playlist', id: '37i9dQZF1DXcBWIGoYBM5M' })
    expect(R.parseSpotifyRef('https://evil.com/open.spotify.com/track/4iV5W9uYEdYUVa79Axb7Rh')).toBeNull()
  })

  test('public player page: playlist', () => {
    const html = page({ props: { pageProps: { state: { data: { entity: {
      type: 'playlist', name: 'Top 50 Brasil', subtitle: 'Spotify',
      coverArt: { sources: [{ url: 'small.jpg', width: 60 }, { url: 'big.jpg', width: 640 }] },
      trackList: [
        { uri: 'spotify:track:1', title: 'Envolver', subtitle: 'Anitta', duration: 193000 },
        { uri: 'spotify:track:2', title: 'Dai Dai', subtitle: 'Shakira, Burna Boy', duration: 240000 }
      ]
    } } } } } })
    const p = R.parseSpotifyEmbed(html, 'playlist')
    expect(p.name).toBe('Top 50 Brasil')
    expect(p.cover).toBe('big.jpg')
    expect(p.tracks).toEqual([
      { sourceId: '1', title: 'Envolver', artist: 'Anitta', album: undefined, durationMs: 193000 },
      { sourceId: '2', title: 'Dai Dai', artist: 'Shakira', album: undefined, durationMs: 240000 }
    ])
  })

  test('public player page: track and artist', () => {
    const t = R.parseSpotifyEmbed(page({ props: { pageProps: { state: { data: { entity: {
      type: 'track', name: 'Baby 95', uri: 'spotify:track:x', artists: [{ name: 'Liniker' }], duration: 201000
    } } } } } }), 'track')
    expect(t.tracks).toEqual([{ title: 'Baby 95', artist: 'Liniker', durationMs: 201000 }])
    const a = R.parseSpotifyEmbed(page({ props: { pageProps: { state: { data: { entity: { type: 'artist', name: 'Anitta', uri: 'spotify:artist:y' } } } } } }), 'artist')
    expect(a.name).toBe('Anitta')
  })

  test('a page without data is reported as private', () => {
    expect(() => R.parseSpotifyEmbed('<html></html>', 'playlist')).toThrow('E_PRIVATE')
  })
})

describe('Tidal', () => {
  test('links', () => {
    expect(R.parseTidalRef('https://tidal.com/browse/playlist/1b418bb8-90a7-4f87-901d-707993838346')).toEqual({ kind: 'playlist', id: '1b418bb8-90a7-4f87-901d-707993838346' })
    expect(R.parseTidalRef('https://listen.tidal.com/album/251380836')).toEqual({ kind: 'album', id: '251380836' })
    expect(R.parseTidalRef('https://tidal.com/track/251380837/u')).toEqual({ kind: 'track', id: '251380837' })
    expect(R.parseTidalRef('https://tidal.com/album/251380836/track/251380837')).toEqual({ kind: 'track', id: '251380837' })
  })
  test('durations', () => {
    expect(R.isoDurationMs('PT3M25S')).toBe(205000)
    expect(R.isoDurationMs('PT1H2M')).toBe(3720000)
  })
  test('JSON:API document', () => {
    const doc = {
      data: { id: 'p', type: 'playlists', attributes: { name: 'Mix' }, relationships: { items: { data: [{ id: '1', type: 'tracks' }, { id: '2', type: 'videos' }], links: { next: '/playlists/p/relationships/items?page[cursor]=abc' } } } },
      included: [
        { id: '1', type: 'tracks', attributes: { title: 'Envolver', version: 'Remix', isrc: 'BRWMB2100001', duration: 'PT3M13S' }, relationships: { artists: { data: [{ id: '9' }] } } },
        { id: '9', type: 'artists', attributes: { name: 'Anitta' } }
      ]
    }
    const d = R.parseTidalDocument(doc)
    expect(d.order).toEqual(['1'])
    expect(d.next).toContain('cursor]=abc')
    expect(R.tidalTrack(d.tracks.get('1'), d.artists)).toEqual({ title: 'Envolver (Remix)', artist: 'Anitta', isrc: 'BRWMB2100001', durationMs: 193000 })
  })
  test('without keys it asks for them', async () => {
    await expect(R.readTidal({ kind: 'playlist', id: 'x' }, null)).rejects.toThrow('E_TIDAL')
  })
})

describe('Beatport', () => {
  test('links', () => {
    expect(R.parseBeatportRef('https://www.beatport.com/track/strobe/1696999')).toEqual({ kind: 'track', id: '1696999', path: 'track/strobe/1696999' })
    expect(R.parseBeatportRef('https://www.beatport.com/release/for-lack/123')?.kind).toBe('album')
    expect(R.parseBeatportRef('https://www.beatport.com/chart/top-10/456')?.kind).toBe('playlist')
    expect(R.parseBeatportRef('https://www.beatport.com/pt/artist/deadmau5/26182')?.kind).toBe('artist')
  })
  test('chart page', () => {
    const html = page({ props: { pageProps: { dehydratedState: { queries: [
      { state: { data: { id: 456, name: 'Top 10 Techno' } } },
      { state: { data: { results: [
        { id: 1, name: 'Strobe', mix_name: 'Original Mix', artists: [{ name: 'deadmau5' }], isrc: 'USUS10900001', length_ms: 637000, release: { name: 'For Lack' } },
        { id: 2, name: 'Losing It', mix_name: 'Extended Mix', artists: [{ name: 'FISHER' }], length_ms: 380000 },
        { id: 1, name: 'Strobe', mix_name: 'Original Mix', artists: [{ name: 'deadmau5' }] }
      ] } } }
    ] } } } }, '<meta property="og:title" content="Top 10 Techno | Beatport" />')
    const p = R.parseBeatportPage(html, { kind: 'playlist', id: '456' })
    expect(p.name).toBe('Top 10 Techno')
    expect(p.tracks.map(t => t.title)).toEqual(['Strobe', 'Losing It (Extended Mix)'])
    expect(p.tracks[0]).toMatchObject({ artist: 'deadmau5', isrc: 'USUS10900001', durationMs: 637000, album: 'For Lack' })
  })
  test('track page keeps the linked track', () => {
    const html = page({ props: { pageProps: { track: { id: 7, name: 'Main', mix_name: 'Original Mix', artists: [{ name: 'A' }] }, related: [{ id: 8, name: 'Other', mix_name: 'Dub', artists: [{ name: 'B' }] }] } } })
    expect(R.parseBeatportPage(html, { kind: 'track', id: '7' }).tracks).toEqual([{ title: 'Main', artist: 'A', isrc: undefined, durationMs: undefined }])
  })
})

describe('Qobuz', () => {
  test('links', () => {
    expect(R.parseQobuzRef('https://open.qobuz.com/playlist/1234567')).toEqual({ kind: 'playlist', id: '1234567' })
    expect(R.parseQobuzRef('https://www.qobuz.com/br-pt/album/album-name/abc123xyz')).toEqual({ kind: 'album', id: 'abc123xyz' })
    expect(R.parseQobuzRef('https://play.qobuz.com/track/987')).toEqual({ kind: 'track', id: '987' })
  })
  test('needs a signed-in account', async () => {
    const api = { isLoggedIn: () => false, getTrack: async () => ({}), getAlbum: async () => ({}), getPlaylist: async () => ({}) }
    await expect(R.readQobuz({ kind: 'album', id: '1' }, api)).rejects.toThrow('E_QOBUZ')
  })
})

describe('link conversion', () => {
  test('services', () => {
    expect(detectService('https://tidal.com/browse/playlist/abc')).toBe('tidal')
    expect(detectService('https://www.beatport.com/chart/x/1')).toBe('beatport')
    expect(detectService('https://open.qobuz.com/playlist/1')).toBe('qobuz')
  })
  test('kind from the link', async () => {
    expect(await linkKind('https://open.spotify.com/intl-pt/album/1DFixLWuPkv3KT3TnV35m3')).toEqual({ service: 'spotify', kind: 'album' })
    expect(await linkKind('https://music.apple.com/br/album/x/123?i=456')).toEqual({ service: 'applemusic', kind: 'track' })
    expect(await linkKind('https://music.youtube.com/watch?v=abcdefghijk')).toEqual({ service: 'youtubemusic', kind: 'track' })
    expect(await linkKind('https://www.youtube.com/playlist?list=PL123')).toEqual({ service: 'youtube', kind: 'playlist' })
    expect(await linkKind('https://www.deezer.com/br/track/123')).toEqual({ service: 'deezer', kind: 'track' })
  })
  test('name comparison ignores accents, features and edition tags', () => {
    expect(normalizeName('Álbum Bom (Deluxe Edition)')).toBe('album bom')
    expect(normalizeName('Envolver (feat. Alguém)')).toBe('envolver')
    expect(normalizeName('Song - Remastered 2011')).toBe('song')
  })
})

describe('save to Deezer', () => {
  test('creates the playlist and adds the rest in batches', async () => {
    const calls: any[] = []
    const api = { apiCall: async (m: string, p: any) => { calls.push([m, p]); return m === 'playlist.create' ? { error: [], results: 555 } : { error: [], results: true } } }
    const ids = Array.from({ length: 450 }, (_, i) => i + 1)
    const r = await saveDeezerPlaylist(api, 'Minha lista', [...ids, 1, 0, -3])
    expect(r).toEqual({ id: 555, added: 450 })
    expect(calls[0][0]).toBe('playlist.create')
    expect(calls[0][1].songs.length).toBe(200)
    expect(calls[0][1].status).toBe(1)
    expect(calls.slice(1).map(c => c[1].songs.length)).toEqual([200, 50])
    expect(calls[1][1].songs[0]).toEqual([201, 200])
  })
  test('reports a Deezer error', async () => {
    const api = { apiCall: async () => ({ error: { REQUEST_ERROR: 'nope' } }) }
    await expect(saveDeezerPlaylist(api, 'x', [1])).rejects.toThrow('E_DEEZERSAVE')
  })
})
