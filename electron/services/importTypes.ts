// Shared types for playlist import and link conversion.

export type ImportService =
  | 'spotify' | 'deezer' | 'timmusic' | 'applemusic' | 'youtubemusic' | 'youtube'
  | 'tidal' | 'beatport' | 'qobuz' | 'text'

/** What a link points at. */
export type LinkKind = 'track' | 'album' | 'playlist' | 'artist'

export interface SourceTrack {
  /** The track's id on the source service, when known (keeps sync diffs stable). */
  sourceId?: string
  title: string
  artist: string
  album?: string
  isrc?: string
  durationMs?: number
}

export interface SourcePlaylist {
  service: ImportService
  /** Playlist, album or track name; for an artist link, the artist name. */
  name: string
  kind?: LinkKind
  cover?: string
  /** Album artist or playlist owner, when known. */
  subtitle?: string
  /** Album barcode, when the source gives it (exact Deezer album match). */
  upc?: string
  tracks: SourceTrack[]
  truncated?: boolean
}
