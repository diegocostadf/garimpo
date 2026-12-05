import { computed, ref, watch, type Ref } from 'vue'

// Search, status filter and sorting for a list of songs (playlist page and
// playlist converter). The chosen sort is remembered per list type.

export type SortKey = 'position' | 'title' | 'artist' | 'album' | 'duration' | 'added' | 'rank' | 'match'
export type SortDir = 'asc' | 'desc'

export interface ListAccessors<T> {
  title: (t: T) => string
  artist: (t: T) => string
  album?: (t: T) => string
  /** Seconds. */
  duration?: (t: T) => number
  /** When the song was added (any comparable number). */
  added?: (t: T) => number
  /** Popularity (higher = more popular). */
  rank?: (t: T) => number
  /** Match confidence (converter). */
  match?: (t: T) => number
}

export interface StatusFilter<T> { key: string; test: (t: T) => boolean }

export interface ListRow<T> { item: T; position: number }

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

function fold(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
}

function readSaved(key: string | undefined): { sortKey: SortKey; sortDir: SortDir } | null {
  if (!key) return null
  try {
    const v = JSON.parse(localStorage.getItem(`garimpo-sort:${key}`) || 'null')
    return v && typeof v.sortKey === 'string' && (v.sortDir === 'asc' || v.sortDir === 'desc') ? v : null
  } catch {
    return null
  }
}

/** Sorts and filters `items`; pure so it can be tested. Ties keep the original order. */
export function arrangeRows<T>(
  items: T[],
  get: ListAccessors<T>,
  opts: { query?: string; sortKey?: SortKey; sortDir?: SortDir; status?: StatusFilter<T> | null }
): ListRow<T>[] {
  const q = fold((opts.query || '').trim())
  let rows: ListRow<T>[] = items.map((item, i) => ({ item, position: i + 1 }))
  if (opts.status) rows = rows.filter(r => opts.status!.test(r.item))
  if (q) {
    const words = q.split(/\s+/)
    rows = rows.filter(r => {
      const hay = fold(`${get.title(r.item)} ${get.artist(r.item)} ${get.album?.(r.item) || ''}`)
      return words.every(w => hay.includes(w))
    })
  }
  const key = opts.sortKey || 'position'
  const dir = opts.sortDir === 'desc' ? -1 : 1
  const num = (f?: (t: T) => number) => (a: ListRow<T>, b: ListRow<T>) => ((f?.(a.item) || 0) - (f?.(b.item) || 0))
  const txt = (f?: (t: T) => string) => (a: ListRow<T>, b: ListRow<T>) => collator.compare(f?.(a.item) || '', f?.(b.item) || '')
  const cmp: Record<SortKey, (a: ListRow<T>, b: ListRow<T>) => number> = {
    position: (a, b) => a.position - b.position,
    title: txt(get.title),
    artist: (a, b) => txt(get.artist)(a, b) || txt(get.title)(a, b),
    album: (a, b) => txt(get.album)(a, b) || a.position - b.position,
    duration: num(get.duration),
    added: num(get.added),
    rank: num(get.rank),
    match: num(get.match)
  }
  const c = cmp[key] || cmp.position
  return rows.slice().sort((a, b) => c(a, b) * dir || a.position - b.position)
}

export function useTrackListControls<T>(
  items: Ref<T[]>,
  get: ListAccessors<T>,
  options: { storageKey?: string; statuses?: StatusFilter<T>[] } = {}
) {
  const saved = readSaved(options.storageKey)
  const query = ref('')
  const sortKey = ref<SortKey>(saved?.sortKey || 'position')
  const sortDir = ref<SortDir>(saved?.sortDir || 'asc')
  const status = ref<string>('all')

  watch([sortKey, sortDir], () => {
    if (!options.storageKey) return
    try { localStorage.setItem(`garimpo-sort:${options.storageKey}`, JSON.stringify({ sortKey: sortKey.value, sortDir: sortDir.value })) } catch { /* not remembered */ }
  })

  const rows = computed(() => arrangeRows(items.value, get, {
    query: query.value,
    sortKey: sortKey.value,
    sortDir: sortDir.value,
    status: options.statuses?.find(s => s.key === status.value) || null
  }))

  const counts = computed(() => {
    const out: Record<string, number> = { all: items.value.length }
    for (const s of options.statuses || []) out[s.key] = items.value.filter(s.test).length
    return out
  })

  const filtered = computed(() => !!query.value.trim() || status.value !== 'all')

  /** Picking the current field again flips the direction. Text starts A to Z, numbers start highest first. */
  function setSort(key: SortKey) {
    if (key === sortKey.value) { sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'; return }
    sortKey.value = key
    sortDir.value = key === 'duration' || key === 'added' || key === 'rank' || key === 'match' ? 'desc' : 'asc'
  }

  function clear() {
    query.value = ''
    status.value = 'all'
  }

  return { query, sortKey, sortDir, status, rows, counts, filtered, setSort, clear }
}
