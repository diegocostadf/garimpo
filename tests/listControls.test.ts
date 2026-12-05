import { describe, expect, test } from 'bun:test'
import { arrangeRows } from '../src/composables/useTrackListControls'

type T = { title: string; artist: string; album: string; duration: number; added: number; rank: number; done?: boolean }
const items: T[] = [
  { title: 'Envolver', artist: 'Anitta', album: 'Versions of Me', duration: 193, added: 30, rank: 900 },
  { title: 'água', artist: 'Djavan', album: 'Luz', duration: 260, added: 10, rank: 500, done: true },
  { title: 'Baby 95', artist: 'Liniker', album: 'Caju', duration: 201, added: 20, rank: 700 },
  { title: 'Ária 2', artist: 'Anitta', album: 'Funk', duration: 150, added: 40, rank: 100 }
]
const get = { title: (t: T) => t.title, artist: (t: T) => t.artist, album: (t: T) => t.album, duration: (t: T) => t.duration, added: (t: T) => t.added, rank: (t: T) => t.rank }
const titles = (r: ReturnType<typeof arrangeRows<T>>) => r.map(x => x.item.title)

describe('list sort and filter', () => {
  test('original order keeps positions', () => {
    const r = arrangeRows(items, get, {})
    expect(r.map(x => x.position)).toEqual([1, 2, 3, 4])
  })
  test('title A to Z ignores accents and case, Z to A reverses', () => {
    expect(titles(arrangeRows(items, get, { sortKey: 'title' }))).toEqual(['água', 'Ária 2', 'Baby 95', 'Envolver'])
    expect(titles(arrangeRows(items, get, { sortKey: 'title', sortDir: 'desc' }))).toEqual(['Envolver', 'Baby 95', 'Ária 2', 'água'])
  })
  test('artist then title', () => {
    expect(titles(arrangeRows(items, get, { sortKey: 'artist' }))).toEqual(['Ária 2', 'Envolver', 'água', 'Baby 95'])
  })
  test('numbers: duration, date added, popularity', () => {
    expect(titles(arrangeRows(items, get, { sortKey: 'duration' }))[0]).toBe('Ária 2')
    expect(titles(arrangeRows(items, get, { sortKey: 'added', sortDir: 'desc' }))[0]).toBe('Ária 2')
    expect(titles(arrangeRows(items, get, { sortKey: 'rank', sortDir: 'desc' }))[0]).toBe('Envolver')
  })
  test('search words across title, artist and album, without accents', () => {
    expect(titles(arrangeRows(items, get, { query: 'anitta funk' }))).toEqual(['Ária 2'])
    expect(titles(arrangeRows(items, get, { query: 'AGUA' }))).toEqual(['água'])
  })
  test('status filter keeps the original position number', () => {
    const r = arrangeRows(items, get, { status: { key: 'done', test: t => !!t.done } })
    expect(r).toEqual([{ item: items[1], position: 2 }])
  })
})
