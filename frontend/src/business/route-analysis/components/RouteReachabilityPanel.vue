<script setup lang="ts">
/**
 * 时间可达设施面板（二级控制台业务面板，owner='business'）。
 * 后端只有单段 /route/path，没有服务区面；先按直线距离预筛（60km/h 折算，直线距离必不大于路网距离），
 * 再逐点调路网时间，按 durationMin <= 阈值留点。限制候选 40 个、并发 4、整轮可中止。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import { poiService } from '@/services/poiService'
import type { RouteOrigin, RouteReachableItem } from '@/types'
import type { PoiSearchItemParsed } from '@/types/schemas'

import { useRouteApi } from '../composables/useRouteApi'

const props = defineProps<{
  origin: RouteOrigin | null
}>()

const emit = defineEmits<{
  back: []
  results: [items: RouteReachableItem[]]
  select: [item: RouteReachableItem]
}>()

const MINUTE_OPTIONS = [15, 30, 45] as const
const CANDIDATE_LIMIT = 40
const CONCURRENCY = 4
const KM_PER_MINUTE = 1

const minutes = ref<number>(30)
const loading = ref(false)
const error = ref<string | null>(null)
const items = ref<RouteReachableItem[]>([])
const failedCount = ref(0)
const truncated = ref(false)

let controller: AbortController | null = null
let runId = 0

const { findPath } = useRouteApi()

const originLabel = computed(() => {
  const origin = props.origin
  if (!origin) return '未选择起点'
  if (origin.name) return origin.name
  return origin.lng.toFixed(4) + ', ' + origin.lat.toFixed(4)
})

const SOURCE_LABELS: Record<string, string> = {
  port: '港口',
  facility: '设施',
  poi: '兴趣点',
  xiaoqu: '小区',
}

function haversineKm(aLng: number, aLat: number, bLng: number, bLat: number): number {
  const rad = Math.PI / 180
  const dLat = (bLat - aLat) * rad
  const dLng = (bLng - aLng) * rad
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.asin(Math.sqrt(h))
}

interface Candidate {
  poi: PoiSearchItemParsed
  km: number
}

async function run(): Promise<void> {
  const origin = props.origin
  controller?.abort()
  const active = new AbortController()
  controller = active
  const current = ++runId

  items.value = []
  error.value = null
  failedCount.value = 0
  truncated.value = false
  emit('results', [])

  if (!origin || !Number.isFinite(origin.lng) || !Number.isFinite(origin.lat)) {
    loading.value = false
    return
  }

  loading.value = true
  try {
    const list = await poiService.searchPois('', 200, active.signal)
    if (active.signal.aborted || current !== runId) return

    const radiusKm = minutes.value * KM_PER_MINUTE
    const candidates: Candidate[] = []
    for (const poi of list) {
      if (poi.source === 'xiaoqu') continue
      if (!Number.isFinite(poi.lng) || !Number.isFinite(poi.lat)) continue
      const km = haversineKm(origin.lng, origin.lat, poi.lng, poi.lat)
      if (km <= radiusKm) candidates.push({ poi, km })
    }
    candidates.sort((a, b) => a.km - b.km)
    truncated.value = candidates.length > CANDIDATE_LIMIT
    const picked = candidates.slice(0, CANDIDATE_LIMIT)

    if (picked.length === 0) {
      loading.value = false
      return
    }

    const reachable: RouteReachableItem[] = []
    let failed = 0
    let cursor = 0
    const worker = async (): Promise<void> => {
      while (!active.signal.aborted) {
        const index = cursor++
        if (index >= picked.length) return
        const item = picked[index]
        try {
          const path = await findPath(
            {
              fromLng: origin.lng,
              fromLat: origin.lat,
              toLng: item.poi.lng,
              toLat: item.poi.lat,
              mode: 'time',
            },
            active.signal
          )
          if (active.signal.aborted) return
          if (path.found && path.durationMin <= minutes.value) {
            reachable.push({
              id: item.poi.id,
              name: item.poi.name,
              source: item.poi.source,
              type: item.poi.type,
              lng: item.poi.lng,
              lat: item.poi.lat,
              minutes: path.durationMin,
              distanceM: path.distanceM,
            })
          }
        } catch {
          if (!active.signal.aborted) failed++
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, picked.length) }, () => worker()))
    if (active.signal.aborted || current !== runId) return

    reachable.sort((a, b) => a.minutes - b.minutes)
    items.value = reachable
    failedCount.value = failed
    if (reachable.length === 0 && failed === picked.length) {
      error.value = '候选设施的路网时间均计算失败，请重试。'
    }
    emit('results', reachable)
  } catch {
    if (active.signal.aborted || current !== runId) return
    error.value = '可达设施计算失败，请重试。'
    items.value = []
    emit('results', [])
  } finally {
    if (current === runId) loading.value = false
  }
}

function setMinutes(next: number): void {
  if (minutes.value === next) return
  minutes.value = next
  void run()
}

function retry(): void {
  void run()
}

watch(
  () => props.origin,
  () => {
    if (!props.origin) {
      controller?.abort()
      runId++
      loading.value = false
      items.value = []
      error.value = null
      emit('results', [])
      return
    }
    void run()
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  controller?.abort()
})
</script>

<template>
  <div class="reach" data-testid="route-reachable-panel">
    <div class="reach__header">
      <span class="reach__title">时间可达设施</span>
      <button type="button" class="reach__back" @click="emit('back')">返回图层</button>
    </div>

    <div class="reach__origin">
      <span class="reach__origin-label">起点</span>
      <strong class="reach__origin-name" :title="originLabel">{{ originLabel }}</strong>
    </div>

    <div class="reach__modes" role="group" aria-label="可达时间">
      <button
        v-for="option in MINUTE_OPTIONS"
        :key="option"
        type="button"
        class="reach__mode"
        :class="{ 'reach__mode--active': minutes === option }"
        :aria-pressed="minutes === option"
        :disabled="loading"
        @click="setMinutes(option)"
      >
        {{ option }} 分钟
      </button>
    </div>

    <div v-if="loading" class="reach__status">
      正在计算路网时间…（候选上限 {{ CANDIDATE_LIMIT }} 个）
    </div>

    <div v-else-if="error" class="reach__error" role="alert">
      <span>{{ error }}</span>
      <button type="button" class="reach__retry" @click="retry">重试</button>
    </div>

    <div v-else-if="items.length === 0" class="reach__empty">
      <span class="reach__empty-title">没有可达设施</span>
      <p class="reach__empty-hint">
        起点周边 {{ minutes }} 分钟车程内没有候选设施；可放宽时间档或更换起点。
      </p>
    </div>

    <template v-else>
      <div class="reach__summary">
        {{ minutes }} 分钟内可达 <strong>{{ items.length }}</strong> 个设施
        <span v-if="failedCount > 0"> · {{ failedCount }} 个计算失败</span>
        <span v-if="truncated"> · 仅取最近 {{ CANDIDATE_LIMIT }} 个候选</span>
      </div>
      <div class="reach__list" role="list" aria-label="可达设施列表">
        <button
          v-for="item in items"
          :key="item.id"
          type="button"
          class="reach__row"
          @click="emit('select', item)"
        >
          <span class="reach__row-main">
            <span class="reach__name" :title="item.name">{{ item.name }}</span>
            <span class="reach__minutes">{{ item.minutes.toFixed(0) }} 分钟</span>
          </span>
          <span class="reach__meta">
            {{ SOURCE_LABELS[item.source] ?? item.source }} ·
            {{ (item.distanceM / 1000).toFixed(1) }} km
          </span>
        </button>
      </div>
    </template>

    <p class="reach__foot">按路网时间计算，非等时圈面；候选按直线距离预筛。</p>
  </div>
</template>

<style scoped>
.reach {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  padding: 8px 10px;
  overflow: hidden;
  color: var(--GCS-text-regular);
  font-size: 10px;
  line-height: 1.3;
}

.reach__header {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.reach__title {
  color: var(--GCS-text-primary);
  font-size: 13px;
  font-weight: 600;
}

.reach__back,
.reach__retry {
  flex-shrink: 0;
  height: 20px;
  padding: 0 6px;
  border: 1px solid var(--GCS-border-default);
  border-radius: var(--GCS-radius-sm);
  background: var(--GCS-bg-panel);
  color: var(--GCS-text-regular);
  font: inherit;
  cursor: pointer;
}

.reach__back:hover,
.reach__retry:hover {
  border-color: var(--GCS-color-primary);
  color: var(--GCS-color-primary);
}

.reach__origin {
  display: flex;
  flex: 0 0 auto;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}

.reach__origin-label {
  flex: 0 0 auto;
  color: var(--GCS-text-muted);
}

.reach__origin-name {
  min-width: 0;
  overflow: hidden;
  color: var(--GCS-text-primary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.reach__modes {
  display: grid;
  flex: 0 0 auto;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
}

.reach__mode {
  height: 22px;
  border: 1px solid var(--GCS-border-default);
  border-radius: var(--GCS-radius-sm);
  background: var(--GCS-bg-panel);
  color: var(--GCS-text-regular);
  font: inherit;
  cursor: pointer;
}

.reach__mode:hover:not(:disabled) {
  border-color: var(--GCS-color-primary);
  color: var(--GCS-color-primary);
}

.reach__mode--active {
  border-color: var(--GCS-color-primary);
  background: var(--GCS-bg-hover);
  color: var(--GCS-color-primary);
  font-weight: 600;
}

.reach__mode:disabled {
  color: var(--GCS-text-disabled);
  cursor: not-allowed;
}

.reach__status,
.reach__empty,
.reach__error {
  flex: 1 1 auto;
  min-height: 0;
  padding: 8px 4px;
  color: var(--GCS-text-secondary);
}

.reach__error {
  display: flex;
  flex-direction: column;
  gap: 6px;
  color: var(--GCS-color-danger);
}

.reach__empty {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.reach__empty-title {
  color: var(--GCS-text-primary);
  font-size: 12px;
  font-weight: 600;
}

.reach__empty-hint {
  margin: 0;
  color: var(--GCS-text-muted);
  line-height: 1.5;
}

.reach__summary {
  flex: 0 0 auto;
  color: var(--GCS-text-secondary);
}

.reach__summary strong {
  color: var(--GCS-color-primary);
}

.reach__list {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 3px;
  min-height: 0;
  overflow-y: auto;
}

.reach__row {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  padding: 4px 6px;
  border: 1px solid var(--GCS-border-light);
  border-radius: var(--GCS-radius-sm);
  background: var(--GCS-bg-panel);
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.reach__row:hover {
  border-color: var(--GCS-color-primary);
  background: var(--GCS-bg-hover);
}

.reach__row-main {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
}

.reach__name {
  min-width: 0;
  overflow: hidden;
  color: var(--GCS-text-primary);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.reach__minutes {
  flex: 0 0 auto;
  color: var(--GCS-color-primary);
  font-weight: 600;
}

.reach__meta {
  color: var(--GCS-text-muted);
}

.reach__foot {
  flex: 0 0 auto;
  margin: 0;
  color: var(--GCS-text-muted);
  font-size: 9px;
  line-height: 1.4;
}
</style>
