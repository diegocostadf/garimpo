<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { SortDir, SortKey } from '../composables/useTrackListControls'

// Toolbar above a song list: search inside the list, status chips, sort field
// and direction (A to Z / Z to A, shortest / longest, oldest / newest...).
const props = defineProps<{
  query: string
  sortKey: SortKey
  sortDir: SortDir
  status: string
  sorts: SortKey[]
  statuses?: Array<{ key: string; count: number }>
  shown: number
  total: number
}>()
const emit = defineEmits<{
  'update:query': [string]
  'update:status': [string]
  sort: [SortKey]
  'update:sortDir': [SortDir]
  clear: []
}>()
const { t } = useI18n()

const numeric = computed(() => ['duration', 'added', 'rank', 'match'].includes(props.sortKey))
const dirLabel = computed(() => {
  if (props.sortKey === 'position') return props.sortDir === 'asc' ? t('listControls.dir.firstLast') : t('listControls.dir.lastFirst')
  if (props.sortKey === 'duration') return props.sortDir === 'asc' ? t('listControls.dir.shortest') : t('listControls.dir.longest')
  if (props.sortKey === 'added') return props.sortDir === 'asc' ? t('listControls.dir.oldest') : t('listControls.dir.newest')
  if (numeric.value) return props.sortDir === 'asc' ? t('listControls.dir.lowest') : t('listControls.dir.highest')
  return props.sortDir === 'asc' ? t('listControls.dir.az') : t('listControls.dir.za')
})
const filtered = computed(() => !!props.query.trim() || props.status !== 'all')

function onSelect(e: Event) {
  const key = (e.target as HTMLSelectElement).value as SortKey
  emit('sort', key)
}
</script>

<template>
  <div class="flex flex-col gap-3" data-testid="list-controls">
    <div class="flex flex-wrap items-center gap-2">
      <label class="flex items-center gap-2 h-11 pl-4 pr-2 rounded-full bg-surface border border-line focus-within:border-foreground flex-1 min-w-[220px]">
        <svg class="w-4 h-4 text-foreground-muted flex-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input
          :value="query"
          @input="emit('update:query', ($event.target as HTMLInputElement).value)"
          type="search"
          :placeholder="t('listControls.search')"
          :aria-label="t('listControls.search')"
          class="flex-1 min-w-0 bg-transparent outline-none text-sm placeholder:text-foreground-muted"
          data-testid="list-search"
        />
        <button v-if="query" type="button" @click="emit('update:query', '')" :aria-label="t('listControls.clearSearch')" class="w-8 h-8 rounded-full flex items-center justify-center text-foreground-muted hover:bg-hover">
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
        </button>
      </label>

      <label class="flex items-center gap-2 h-11 pl-4 pr-3 rounded-full bg-surface border border-line">
        <span class="text-xs text-foreground-muted whitespace-nowrap">{{ t('listControls.sortBy') }}</span>
        <select :value="sortKey" @change="onSelect" class="bg-transparent outline-none text-sm pr-1 cursor-pointer" data-testid="list-sort" :aria-label="t('listControls.sortBy')">
          <option v-for="k in sorts" :key="k" :value="k" class="bg-background-main text-foreground">{{ t(`listControls.sort.${k}`) }}</option>
        </select>
      </label>

      <button
        type="button"
        @click="emit('update:sortDir', sortDir === 'asc' ? 'desc' : 'asc')"
        class="flex items-center gap-2 h-11 px-4 rounded-full border border-line-strong text-sm hover:bg-hover"
        :aria-label="t('listControls.toggleDir', { dir: dirLabel })"
        data-testid="list-dir"
      >
        <svg class="w-4 h-4 transition-transform" :class="sortDir === 'desc' ? 'rotate-180' : ''" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
        <span class="whitespace-nowrap">{{ dirLabel }}</span>
      </button>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <template v-if="statuses?.length">
        <button
          v-for="s in [{ key: 'all', count: total }, ...statuses]"
          :key="s.key"
          type="button"
          :aria-pressed="status === s.key"
          @click="emit('update:status', s.key)"
          class="h-9 px-3.5 rounded-full border text-xs"
          :class="status === s.key ? 'bg-foreground text-background-main border-foreground' : 'border-line-strong text-foreground-muted hover:text-foreground'"
          :data-testid="`list-status-${s.key}`"
        >{{ t(`listControls.status.${s.key}`) }} <span class="font-mono">{{ s.count }}</span></button>
      </template>
      <span class="ml-auto text-xs text-foreground-muted" aria-live="polite" data-testid="list-count">
        {{ filtered ? t('listControls.showing', { shown, total }) : t('listControls.total', { total }, total) }}
      </span>
      <button v-if="filtered" type="button" @click="emit('clear')" class="h-9 px-3.5 rounded-full text-xs underline underline-offset-4 text-foreground-muted hover:text-foreground">{{ t('listControls.clear') }}</button>
    </div>
  </div>
</template>
