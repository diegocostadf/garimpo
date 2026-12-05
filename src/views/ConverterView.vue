<script setup lang="ts">
import { ref, computed, onBeforeUnmount, onMounted, nextTick, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { apiGet, apiPost } from '../utils/api'
import { useDownloadStore } from '../stores/downloadStore'
import { usePlayerStore } from '../stores/playerStore'
import { useToastStore } from '../stores/toastStore'
import ChannelFader from '../components/ChannelFader.vue'
import TrackListControls from '../components/TrackListControls.vue'
import { useTrackListControls, type SortKey } from '../composables/useTrackListControls'

// Playlist conversion in three steps, like a transfer service:
// 1. where it comes from (any streaming service, or a pasted list),
// 2. review the songs found on Deezer and pick which to keep,
// 3. where it goes (download in Garimpo, save to your Deezer, or a CSV file).
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const downloadStore = useDownloadStore()
const player = usePlayerStore()
const toast = useToastStore()

type Service = 'spotify' | 'applemusic' | 'youtubemusic' | 'youtube' | 'tidal' | 'beatport' | 'qobuz' | 'deezer' | 'timmusic' | 'text'
interface SourceTrack { title: string; artist: string; album?: string; isrc?: string; durationMs?: number }
interface SourcePlaylist { service: Service; kind?: string; name: string; cover?: string; subtitle?: string; tracks: SourceTrack[]; truncated?: boolean }
interface Match {
  source: SourceTrack
  deezer: { id: number; title: string; artist: { name: string }; album: { title: string; cover_medium: string }; duration: number; preview: string } | null
  matchType: 'isrc' | 'search' | 'none'
  confidence: number
}

const SOURCES: Array<{ id: Service; label: string; hint: string; mark: string }> = [
  { id: 'spotify', label: 'Spotify', hint: 'https://open.spotify.com/playlist/…', mark: 'S' },
  { id: 'applemusic', label: 'Apple Music', hint: 'https://music.apple.com/br/playlist/…', mark: 'A' },
  { id: 'youtubemusic', label: 'YouTube Music', hint: 'https://music.youtube.com/playlist?list=…', mark: 'Y' },
  { id: 'youtube', label: 'YouTube', hint: 'https://www.youtube.com/playlist?list=…', mark: 'Y' },
  { id: 'tidal', label: 'Tidal', hint: 'https://tidal.com/browse/playlist/…', mark: 'T' },
  { id: 'beatport', label: 'Beatport', hint: 'https://www.beatport.com/chart/…', mark: 'B' },
  { id: 'qobuz', label: 'Qobuz', hint: 'https://open.qobuz.com/playlist/…', mark: 'Q' },
  { id: 'deezer', label: 'Deezer', hint: 'https://www.deezer.com/br/playlist/…', mark: 'D' },
  { id: 'timmusic', label: 'TIM Music', hint: 'https://www.deezer.com/br/playlist/…', mark: 'T' },
  { id: 'text', label: '', hint: '', mark: '≡' }
]
const serviceName = (s: Service) => SOURCES.find(x => x.id === s)?.label || t('convert.textSource')

const mode = ref<Service>('spotify')
const link = ref('')
const pasted = ref('')
const reading = ref(false)
const error = ref('')
const playlist = ref<SourcePlaylist | null>(null)
const results = ref<Match[]>([])
const jobId = ref<string | null>(null)
const matching = ref(false)
const selected = ref<Set<number>>(new Set())
const saving = ref(false)
const savedPlaylistId = ref<number | null>(null)
const linkInput = ref<HTMLInputElement | null>(null)
let poll: ReturnType<typeof setTimeout> | null = null

// Tidal keys (developer.tidal.com), asked only when a Tidal link needs them.
const tidalConfigured = ref(false)
const tidalId = ref('')
const tidalSecret = ref('')
const savingTidal = ref(false)

const placeholder = computed(() => SOURCES.find(s => s.id === mode.value)?.hint || '')
const found = computed(() => results.value.filter(r => r.deezer))
const missing = computed(() => results.value.filter(r => !r.deezer))
const progress = computed(() => playlist.value?.tracks.length ? Math.round((results.value.length / playlist.value.tracks.length) * 100) : 0)
const errorText = computed(() => {
  if (!error.value) return ''
  const code = error.value.split(':')[0]
  return /^E_[A-Z]+$/.test(code) ? t(`convert.errors.${code}`) : error.value
})
const needsTidal = computed(() => error.value === 'E_TIDAL' || error.value === 'E_TIDALKEYS')
const needsQobuz = computed(() => error.value === 'E_QOBUZ')
const chosen = computed(() => results.value.filter((r, i) => r.deezer && selected.value.has(i)))
const finished = computed(() => !matching.value && results.value.length > 0)

// Search, filter and sort inside the results.
const list = useTrackListControls(results, {
  title: r => r.source.title,
  artist: r => r.source.artist,
  album: r => r.deezer?.album.title || r.source.album || '',
  duration: r => Math.round((r.source.durationMs || (r.deezer?.duration || 0) * 1000) / 1000),
  match: r => (r.deezer ? (r.matchType === 'isrc' ? 101 : r.confidence) : 0)
}, {
  storageKey: 'converter',
  statuses: [
    { key: 'found', test: r => !!r.deezer },
    { key: 'review', test: r => !!r.deezer && r.matchType !== 'isrc' && r.confidence < 85 },
    { key: 'missing', test: r => !r.deezer }
  ]
})
const sortKeys: SortKey[] = ['position', 'title', 'artist', 'album', 'duration', 'match']

function detect(v: string): Service | null {
  const s = v.trim()
  if (/^spotify:|(?:^|\/\/|\.)spotify\.(?:com|link|app\.link)\b/i.test(s)) return 'spotify'
  if (/music\.apple\.com|itunes\.apple\.com|\/\/apple\.co\//i.test(s)) return 'applemusic'
  if (/music\.youtube\.com/i.test(s)) return 'youtubemusic'
  if (/youtube\.com|youtu\.be/i.test(s)) return 'youtube'
  if (/tidal\.com/i.test(s)) return 'tidal'
  if (/beatport\.com/i.test(s)) return 'beatport'
  if (/qobuz\.com/i.test(s)) return 'qobuz'
  if (/timmusic|tim\.com\.br/i.test(s)) return 'timmusic'
  if (/deezer/i.test(s)) return 'deezer'
  return null
}
function onLinkInput() {
  const s = detect(link.value)
  if (s) mode.value = s
}
function onPaste() {
  // Paste a link and the reading starts by itself.
  nextTick(() => { if (detect(link.value)) read() })
}
function pick(id: Service) {
  mode.value = id
  error.value = ''
  if (id !== 'text') nextTick(() => linkInput.value?.focus())
}

async function read() {
  error.value = ''
  reset(false)
  reading.value = true
  try {
    const p = mode.value === 'text'
      ? await apiPost<SourcePlaylist>('/api/import/read', { text: pasted.value, name: t('convert.pastedName') })
      : await apiPost<SourcePlaylist>('/api/import/read', { url: link.value.trim() })
    if (p.kind === 'artist' || !p.tracks?.length) throw new Error('E_KIND')
    playlist.value = p
    reading.value = false
    match()
  } catch (e: any) {
    error.value = e?.message || 'E_NETWORK'
    if (needsTidal.value) loadTidalStatus()
  } finally {
    reading.value = false
  }
}

async function match() {
  if (!playlist.value) return
  results.value = []
  selected.value = new Set()
  matching.value = true
  try {
    const { jobId: id } = await apiPost<{ jobId: string }>('/api/import/match', { tracks: playlist.value.tracks })
    jobId.value = id
    tick()
  } catch (e: any) {
    matching.value = false
    error.value = e?.message || t('convert.matchError')
  }
}

async function tick() {
  if (!jobId.value) return
  try {
    const s = await apiGet<{ finished: boolean; results: Match[] }>(`/api/import/status?id=${jobId.value}&from=${results.value.length}`)
    const start = results.value.length
    results.value.push(...s.results)
    // New matches start selected.
    const next = new Set(selected.value)
    s.results.forEach((r, i) => { if (r.deezer) next.add(start + i) })
    selected.value = next
    if (s.finished) { matching.value = false; jobId.value = null; return }
  } catch { /* keep polling */ }
  poll = setTimeout(tick, 700)
}

async function cancel() {
  if (jobId.value) await apiPost('/api/import/cancel', { id: jobId.value }).catch(() => {})
  matching.value = false
  jobId.value = null
  if (poll) clearTimeout(poll)
}

function reset(clearInput = true) {
  cancel()
  playlist.value = null
  results.value = []
  selected.value = new Set()
  savedPlaylistId.value = null
  list.clear()
  if (clearInput) { link.value = ''; pasted.value = '' }
}

function indexOf(r: Match) { return results.value.indexOf(r) }
function toggle(r: Match) {
  const i = indexOf(r)
  if (!r.deezer || i < 0) return
  const next = new Set(selected.value)
  next.has(i) ? next.delete(i) : next.add(i)
  selected.value = next
}
/** Select or clear the songs currently shown (respects search and filters). */
function selectShown(on: boolean) {
  const next = new Set(selected.value)
  for (const row of list.rows.value) {
    const i = indexOf(row.item)
    if (!row.item.deezer) continue
    on ? next.add(i) : next.delete(i)
  }
  selected.value = next
}
const allShownSelected = computed(() => {
  const shown = list.rows.value.filter(r => r.item.deezer)
  return shown.length > 0 && shown.every(r => selected.value.has(indexOf(r.item)))
})

// ---- destinations ----

async function downloadChosen() {
  if (!playlist.value || !chosen.value.length) return
  await downloadStore.addBatchDownload({
    trackIds: chosen.value.map(r => r.deezer!.id),
    playlistName: playlist.value.name,
    title: playlist.value.name,
    cover: playlist.value.cover,
    totalTracks: chosen.value.length
  })
  toast.success(t('convert.queued', { n: chosen.value.length }))
}

async function saveToDeezer() {
  if (!playlist.value || !chosen.value.length || saving.value) return
  saving.value = true
  try {
    const r = await apiPost<{ id: number; added: number }>('/api/import/save-deezer', {
      name: playlist.value.name,
      trackIds: chosen.value.map(m => m.deezer!.id)
    })
    savedPlaylistId.value = r.id
    toast.success(t('convert.dest.saved', { n: r.added }))
  } catch (e: any) {
    const code = String(e?.message || 'E_DEEZERSAVE')
    toast.error(t(`convert.errors.${/^E_[A-Z]+$/.test(code) ? code : 'E_DEEZERSAVE'}`))
  } finally {
    saving.value = false
  }
}

function csvCell(v: unknown): string {
  const s = String(v ?? '')
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
function exportCsv() {
  if (!playlist.value) return
  const rows = [['Track Name', 'Artist Name', 'Album', 'ISRC', 'Duration (ms)', 'Deezer ID', 'Deezer Title', 'Deezer Artist', 'Match']]
  results.value.forEach((r, i) => {
    if (r.deezer && !selected.value.has(i)) return
    rows.push([
      r.source.title, r.source.artist, r.source.album || r.deezer?.album.title || '', r.source.isrc || '',
      String(r.source.durationMs || ''), r.deezer ? String(r.deezer.id) : '', r.deezer?.title || '', r.deezer?.artist.name || '',
      r.deezer ? (r.matchType === 'isrc' ? 'ISRC' : `${r.confidence}%`) : ''
    ])
  })
  const blob = new Blob(['﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${(playlist.value.name || 'playlist').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'playlist'}.csv`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

// ---- helpers ----

function preview(r: Match) {
  if (!r.deezer) return
  const asTrack = (m: Match) => ({ ...m.deezer!, album: { ...m.deezer!.album, cover_small: m.deezer!.album.cover_medium } }) as any
  player.play(asTrack(r), found.value.map(asTrack))
}

function searchFor(r: Match) {
  router.push({ path: '/search', query: { q: `${r.source.artist} ${r.source.title}`.trim() } })
}

async function loadTidalStatus() {
  try { tidalConfigured.value = (await apiGet<{ configured: boolean }>('/api/import/tidal-keys')).configured } catch { /* unknown */ }
}
async function saveTidalKeys() {
  if (!tidalId.value.trim() || !tidalSecret.value.trim()) return
  savingTidal.value = true
  try {
    await apiPost('/api/import/tidal-keys', { clientId: tidalId.value.trim(), clientSecret: tidalSecret.value.trim() })
    tidalSecret.value = ''
    tidalConfigured.value = true
    await read()
  } finally {
    savingTidal.value = false
  }
}
function openTidalDev() {
  const url = 'https://developer.tidal.com/dashboard'
  if (window.electronAPI?.openExternal) window.electronAPI.openExternal(url)
  else window.open(url, '_blank', 'noopener')
}

const fmt = (ms?: number) => {
  if (!ms) return ''
  const s = Math.round(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// A link sent from the search box (?url=…) is read straight away.
function fromQuery() {
  const url = typeof route.query.url === 'string' ? route.query.url : ''
  if (!url) return
  link.value = url
  mode.value = detect(url) || mode.value
  read()
}
onMounted(fromQuery)
watch(() => route.query.url, (v, old) => { if (v && v !== old) fromQuery() })
onBeforeUnmount(() => { if (poll) clearTimeout(poll) })
</script>

<template>
  <div class="max-w-[1080px] flex flex-col gap-8">
    <header class="flex flex-col gap-2">
      <span class="font-mono text-[11px] uppercase text-foreground-muted">{{ t('nav.groups.tools') }}</span>
      <h1 class="font-display">{{ t('convert.title') }}</h1>
      <p class="text-foreground-muted max-w-[640px]">{{ t('convert.subtitle') }}</p>
    </header>

    <!-- Step 1: where it comes from -->
    <section v-if="!playlist" class="flex flex-col gap-5" data-testid="convert-source">
      <h2 class="text-lg font-semibold"><span class="font-mono text-primary-400 mr-2">01</span>{{ t('convert.whereFrom') }}</h2>
      <div class="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2" role="radiogroup" :aria-label="t('convert.from')">
        <button
          v-for="s in SOURCES"
          :key="s.id"
          type="button"
          role="radio"
          :aria-checked="mode === s.id"
          @click="pick(s.id)"
          class="flex items-center gap-3 min-h-[56px] px-3 py-2 rounded-[18px] border text-left transition-colors"
          :class="mode === s.id ? 'border-foreground bg-surface' : 'border-line hover:bg-hover'"
          :data-testid="`source-${s.id}`"
        >
          <span class="w-8 h-8 flex-none rounded-lg flex items-center justify-center text-sm font-bold" :class="mode === s.id ? 'bg-primary-500 text-white' : 'bg-background-tertiary text-foreground-muted'" aria-hidden="true">{{ s.mark }}</span>
          <span class="text-[13px] font-medium leading-tight">{{ s.label || t('convert.textSource') }}</span>
        </button>
      </div>

      <form v-if="mode !== 'text'" class="flex items-center gap-2 h-16 pl-6 pr-2 rounded-full bg-surface border border-line focus-within:border-foreground" @submit.prevent="read">
        <svg class="w-5 h-5 text-foreground-muted flex-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" /><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" /></svg>
        <input
          ref="linkInput"
          v-model="link"
          @input="onLinkInput"
          @paste="onPaste"
          type="url"
          :placeholder="placeholder"
          :aria-label="t('convert.linkLabel')"
          class="flex-1 min-w-0 bg-transparent outline-none text-[15px] placeholder:text-foreground-muted"
          data-testid="convert-link"
        />
        <button type="submit" :disabled="!link.trim() || reading" class="h-12 px-6 rounded-full bg-primary-500 text-white font-mono text-[11px] uppercase disabled:opacity-40">
          {{ reading ? t('convert.reading') : t('convert.read') }}
        </button>
      </form>

      <form v-else class="flex flex-col gap-3" @submit.prevent="read">
        <textarea
          v-model="pasted"
          rows="9"
          :placeholder="t('convert.textPlaceholder')"
          :aria-label="t('convert.textSource')"
          class="w-full p-5 rounded-[24px] bg-surface border border-line outline-none font-mono text-[13px] leading-relaxed placeholder:text-foreground-muted resize-y"
        />
        <div class="flex items-center justify-between gap-3">
          <p class="text-xs text-foreground-muted">{{ t('convert.textHint') }}</p>
          <button type="submit" :disabled="!pasted.trim() || reading" class="h-12 px-6 rounded-full bg-primary-500 text-white font-mono text-[11px] uppercase disabled:opacity-40">
            {{ reading ? t('convert.reading') : t('convert.read') }}
          </button>
        </div>
      </form>

      <p class="text-xs text-foreground-muted -mt-2">{{ t(`convert.hint.${mode}`) }}</p>

      <div v-if="error" class="flex flex-col gap-4 p-5 rounded-[20px] border border-primary-500/50 text-sm" role="alert" data-testid="convert-error">
        <div class="flex items-start gap-3">
          <span class="w-2 h-2 mt-1.5 rounded-full bg-primary-500 flex-none" aria-hidden="true" />
          <span class="flex-1">{{ errorText }}</span>
          <router-link v-if="needsQobuz" to="/settings" class="h-9 px-4 rounded-full border border-line-strong font-mono text-[11px] uppercase hover:bg-hover flex items-center">{{ t('convert.connectQobuz') }}</router-link>
        </div>
        <!-- Tidal keys -->
        <form v-if="needsTidal" class="flex flex-col gap-3" @submit.prevent="saveTidalKeys" data-testid="tidal-keys">
          <ol class="list-decimal pl-5 text-foreground-muted space-y-1">
            <li>{{ t('convert.tidal.step1') }} <button type="button" @click="openTidalDev" class="underline underline-offset-4 text-foreground">developer.tidal.com</button></li>
            <li>{{ t('convert.tidal.step2') }}</li>
            <li>{{ t('convert.tidal.step3') }}</li>
          </ol>
          <div class="grid sm:grid-cols-2 gap-2">
            <input v-model="tidalId" type="text" autocomplete="off" :placeholder="t('convert.tidal.clientId')" :aria-label="t('convert.tidal.clientId')" class="h-12 px-5 rounded-full bg-surface border border-line outline-none focus:border-foreground font-mono text-[13px]" />
            <input v-model="tidalSecret" type="password" autocomplete="off" :placeholder="t('convert.tidal.clientSecret')" :aria-label="t('convert.tidal.clientSecret')" class="h-12 px-5 rounded-full bg-surface border border-line outline-none focus:border-foreground font-mono text-[13px]" />
          </div>
          <div class="flex items-center gap-3">
            <button type="submit" :disabled="savingTidal || !tidalId.trim() || !tidalSecret.trim()" class="h-11 px-5 rounded-full bg-primary-500 text-white font-mono text-[11px] uppercase disabled:opacity-40">{{ t('convert.tidal.save') }}</button>
            <span v-if="tidalConfigured" class="text-xs text-foreground-muted">{{ t('convert.tidal.saved') }}</span>
          </div>
        </form>
      </div>

      <ol class="grid sm:grid-cols-3 gap-3 pt-2">
        <li v-for="n in 3" :key="n" class="p-5 rounded-[20px] bg-surface border border-line flex flex-col gap-2">
          <span class="font-display text-[28px] leading-none text-primary-400">0{{ n }}</span>
          <span class="text-sm font-semibold">{{ t(`convert.step${n}Title`) }}</span>
          <span class="text-xs text-foreground-muted leading-relaxed">{{ t(`convert.step${n}Body`) }}</span>
        </li>
      </ol>
    </section>

    <!-- Step 2: review -->
    <section v-else class="flex flex-col gap-6" data-testid="convert-review">
      <div class="flex flex-wrap items-center gap-5 p-5 rounded-[28px] bg-surface border border-line">
        <img v-if="playlist.cover" :src="playlist.cover" alt="" class="w-24 h-24 rounded-[20px] object-cover" />
        <span v-else class="w-24 h-24 rounded-[20px] bg-background-tertiary flex items-center justify-center font-display text-[28px]">{{ playlist.tracks.length }}</span>
        <div class="flex-1 min-w-[200px] flex flex-col gap-1">
          <span class="font-mono text-[11px] uppercase text-foreground-muted">{{ serviceName(playlist.service) }} · {{ t('convert.trackCount', { n: playlist.tracks.length }) }}</span>
          <h2 class="text-2xl font-semibold leading-tight">{{ playlist.name }}</h2>
          <span v-if="playlist.subtitle" class="text-sm text-foreground-muted">{{ playlist.subtitle }}</span>
          <span v-if="playlist.truncated" class="text-xs text-foreground-muted">{{ t('convert.truncated') }}</span>
        </div>
        <div class="flex flex-wrap gap-2">
          <button v-if="matching" type="button" @click="cancel" class="h-11 px-5 rounded-full border border-line-strong font-mono text-[11px] uppercase hover:bg-hover">{{ t('convert.stop') }}</button>
          <button type="button" @click="reset()" class="h-11 px-5 rounded-full border border-line-strong font-mono text-[11px] uppercase hover:bg-hover">{{ t('convert.another') }}</button>
        </div>
      </div>

      <div class="flex flex-col gap-3">
        <div class="flex items-end justify-between gap-4 flex-wrap">
          <h2 class="text-lg font-semibold"><span class="font-mono text-primary-400 mr-2">02</span>{{ t('convert.review') }}</h2>
          <div class="flex items-baseline gap-4">
            <span class="font-display text-[44px] leading-none">{{ progress }}%</span>
            <span class="font-mono text-[11px] uppercase text-foreground-muted">
              {{ t('convert.found', { n: found.length }) }} · {{ t('convert.missing', { n: missing.length }) }}
            </span>
          </div>
        </div>
        <ChannelFader :value="progress" orientation="horizontal" :label="t('convert.progress')" :active="matching" />
      </div>

      <TrackListControls
        v-if="results.length"
        v-model:query="list.query.value"
        v-model:status="list.status.value"
        v-model:sort-dir="list.sortDir.value"
        :sort-key="list.sortKey.value"
        :sorts="sortKeys"
        :statuses="[
          { key: 'found', count: list.counts.value.found },
          { key: 'review', count: list.counts.value.review },
          { key: 'missing', count: list.counts.value.missing }
        ]"
        :shown="list.rows.value.length"
        :total="results.length"
        @sort="list.setSort"
        @clear="list.clear"
      />

      <div v-if="results.length" class="flex items-center justify-between gap-3 text-sm">
        <label class="flex items-center gap-3 cursor-pointer min-h-[44px]">
          <input type="checkbox" class="w-5 h-5 accent-[rgb(var(--primary-500))]" :checked="allShownSelected" @change="selectShown(($event.target as HTMLInputElement).checked)" data-testid="select-shown" />
          <span>{{ t('convert.selectShown') }}</span>
        </label>
        <span class="text-foreground-muted" data-testid="chosen-count">{{ t('convert.chosen', { n: chosen.length }, chosen.length) }}</span>
      </div>

      <ul v-if="results.length" class="flex flex-col gap-1.5">
        <li v-for="row in list.rows.value" :key="row.position" class="flex items-center gap-3 pl-3 pr-4 py-2.5 rounded-full bg-surface border border-line" :class="row.item.deezer && !selected.has(indexOf(row.item)) ? 'opacity-60' : ''">
          <label class="w-11 h-11 flex items-center justify-center flex-none" :class="row.item.deezer ? 'cursor-pointer' : 'opacity-30'">
            <input type="checkbox" class="w-5 h-5 accent-[rgb(var(--primary-500))]" :disabled="!row.item.deezer" :checked="!!row.item.deezer && selected.has(indexOf(row.item))" @change="toggle(row.item)" :aria-label="t('convert.keep', { title: row.item.source.title })" />
          </label>
          <span class="font-mono text-[11px] w-8 text-foreground-muted text-right">{{ String(row.position).padStart(2, '0') }}</span>
          <div class="flex-1 min-w-0 grid grid-cols-2 gap-4 items-center">
            <div class="min-w-0">
              <p class="text-sm truncate">{{ row.item.source.title }}</p>
              <p class="text-xs text-foreground-muted truncate">{{ row.item.source.artist || t('common.unknownArtist') }} <span v-if="row.item.source.durationMs" class="font-mono">· {{ fmt(row.item.source.durationMs) }}</span></p>
            </div>
            <div v-if="row.item.deezer" class="min-w-0 flex items-center gap-3">
              <button type="button" @click="preview(row.item)" :aria-label="t('player.play')" class="relative w-10 h-10 rounded-full overflow-hidden flex-none group">
                <img :src="row.item.deezer.album.cover_medium" alt="" class="w-full h-full object-cover" loading="lazy" />
                <span class="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100" :class="player.isTrackPlaying(row.item.deezer.id) ? 'opacity-100' : ''">
                  <svg v-if="player.isTrackPlaying(row.item.deezer.id)" class="w-4 h-4 text-white" viewBox="0 0 24 24" fill="currentColor"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /></svg>
                  <svg v-else class="w-4 h-4 text-white" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l12.5-7.5z" /></svg>
                </span>
              </button>
              <div class="min-w-0">
                <p class="text-sm font-medium truncate">{{ row.item.deezer.title }}</p>
                <p class="text-xs text-foreground-muted truncate">{{ row.item.deezer.artist.name }} · {{ row.item.deezer.album.title }}</p>
              </div>
            </div>
            <div v-else class="text-sm text-foreground-muted">{{ t('convert.notFound') }}</div>
          </div>
          <span
            v-if="row.item.deezer"
            class="text-sm px-2.5 py-1 rounded-full border"
            :class="row.item.matchType === 'isrc' || row.item.confidence >= 85 ? 'border-line-strong text-foreground' : 'border-primary-500 text-primary-400'"
            :title="t('convert.confidenceHint')"
          >{{ row.item.matchType === 'isrc' ? 'ISRC' : row.item.confidence + '%' }}</span>
          <button v-else type="button" @click="searchFor(row.item)" class="h-9 px-3 rounded-full border border-line-strong font-mono text-[10px] uppercase hover:bg-hover">{{ t('convert.search') }}</button>
        </li>
        <li v-if="!list.rows.value.length" class="py-10 text-center text-foreground-muted">{{ t('listControls.empty') }}</li>
      </ul>

      <ul v-else-if="!matching" class="flex flex-col gap-1.5">
        <li v-for="(s, i) in playlist.tracks.slice(0, 200)" :key="i" class="flex items-center gap-4 px-4 py-3 rounded-full bg-surface border border-line">
          <span class="font-mono text-[11px] w-8 text-foreground-muted text-right">{{ String(i + 1).padStart(2, '0') }}</span>
          <div class="flex-1 min-w-0">
            <p class="text-sm truncate">{{ s.title }}</p>
            <p class="text-xs text-foreground-muted truncate">{{ s.artist || t('common.unknownArtist') }}</p>
          </div>
          <span class="font-mono text-[11px] text-foreground-muted">{{ fmt(s.durationMs) }}</span>
        </li>
      </ul>

      <!-- Step 3: where it goes -->
      <section v-if="results.length" class="sticky bottom-4 z-10 flex flex-wrap items-center gap-3 px-5 py-3 rounded-[28px] bg-background-secondary border border-line-strong shadow-2xl" data-testid="convert-destination">
        <div class="flex flex-col mr-auto min-w-[160px]">
          <h2 class="font-semibold"><span class="font-mono text-primary-400 mr-2">03</span>{{ t('convert.whereTo') }}</h2>
          <span class="text-xs text-foreground-muted">{{ finished ? t('convert.chosen', { n: chosen.length }, chosen.length) : t('convert.stillMatching') }}</span>
        </div>
        <button type="button" @click="exportCsv" :title="t('convert.dest.csvHint')" class="h-12 px-5 rounded-full border border-line-strong text-sm hover:bg-hover" data-testid="dest-csv">{{ t('convert.dest.csv') }}</button>
        <button v-if="!savedPlaylistId" type="button" @click="saveToDeezer" :disabled="!chosen.length || saving" :title="t('convert.dest.deezerHint')" class="h-12 px-5 rounded-full border border-line-strong text-sm hover:bg-hover disabled:opacity-40" data-testid="dest-deezer">{{ saving ? t('convert.dest.saving') : t('convert.dest.deezer') }}</button>
        <router-link v-else :to="`/playlist/${savedPlaylistId}`" :title="t('convert.dest.openSavedHint')" class="h-12 px-5 rounded-full border border-foreground text-sm hover:bg-hover flex items-center">{{ t('convert.dest.openSaved') }}</router-link>
        <button type="button" @click="downloadChosen" :disabled="!chosen.length" :title="t('convert.dest.downloadHint')" class="h-12 px-6 rounded-full bg-primary-500 text-white text-sm font-semibold disabled:opacity-40" data-testid="dest-download">{{ t('convert.dest.download', { n: chosen.length }, chosen.length) }}</button>
      </section>
    </section>
  </div>
</template>
