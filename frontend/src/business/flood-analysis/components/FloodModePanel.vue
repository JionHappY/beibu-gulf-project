<script setup lang="ts">
/**
 * FloodModePanel — 浸没分析页右上主面板（排版逐行复刻 RouteControlPanel）。
 *
 * 四行结构（从上往下，样式参数逐字复用 RouteControlPanel 的 .route-btn/.mode-seg/.mode-btn）：
 *   · 港口表单：可输入过滤的剖面线选择（两行下拉浮层；点选经父级 setConsoleProfile 注入剖面面板）；
 *   · 预留行：两枚无功能占位钮（复刻 +起点/+终点 观感，点击无反应——待接入功能后接 handler）；
 *   · DEM 基准行：海洋/陆地 DEM 互斥分段（复刻最短/最快 mode-seg）+ 无功能灰钮（复刻开始查询 disabled 态）；
 *   · 入口行：图层控制 / 剖面分析（二级控制台入口，复刻收起图层/清除全部行位）。
 */
import { computed, onMounted, ref, watch } from 'vue'

import { SecondaryConsoleEntry } from '@/core'
import { useTerrainProfiles } from '../composables/useTerrainProfiles'
import { ROW_HEIGHT_CELL, useGCS } from '@/shared'
import { useFloodStore } from '@/stores'

type PanelMode = 'layers' | 'profile'

const props = withDefaults(
  defineProps<{
    /** 当前显示的面板：图层控制 / 剖面分析；null = 两个都收起 */
    mode?: PanelMode | null
    /** 当前选中的剖面线 id（列表项 active 判据）；id 口径 = terrainProfile.json profiles[].id */
    activeProfileId?: string | null
  }>(),
  { mode: 'layers', activeProfileId: null }
)

const emit = defineEmits<{
  (e: 'update:mode', mode: PanelMode | null): void
  (e: 'select-profile', profileId: string): void
}>()

const store = useFloodStore()
const { cell8px, cell16px, cellPixel } = useGCS()

/** 行高与入口行字号（对齐 RouteControlPanel 口径：ROW_HEIGHT_CELL=0.8 cell / 0.175 cell） */
const btnHeightCss = computed(() => `${cellPixel.value * ROW_HEIGHT_CELL}px`)
const labelFontSizeCss = computed(() => `${cellPixel.value * 0.175}px`)

function setPanelMode(mode: PanelMode): void {
  emit('update:mode', props.mode === mode ? null : mode)
}

/** 剖面线列表数据（loadProfiles 走后端 /flood/terrain-profiles；按数据顺序全量/过滤） */
const { profiles, loadProfiles } = useTerrainProfiles()
onMounted(() => {
  void loadProfiles()
})

/** 输入过滤：按剖面名/港口过滤（空关键词 = 全量，等价原下拉展开态） */
const profileKeyword = ref('')
const listOpen = ref(false)
let blurTimer: ReturnType<typeof setTimeout> | null = null

/** 当前选中剖面名（失焦/点选后回显在输入框，= select 组件标准态） */
const currentProfileName = computed(
  () => profiles.value.find((p) => p.id === props.activeProfileId)?.name ?? ''
)

const matchedProfiles = computed(() => {
  const kw = profileKeyword.value.trim()
  if (!kw) return profiles.value
  return profiles.value.filter((p) => p.name.includes(kw) || (p.port ?? '').includes(kw))
})

/** 外部（父级）切换 activeProfileId 且非编辑态时，回显跟随新选中 */
watch(
  () => props.activeProfileId,
  (id) => {
    if (!listOpen.value && id) {
      profileKeyword.value = profiles.value.find((p) => p.id === id)?.name ?? ''
    }
  }
)

/** 聚焦：清空进入编辑 + 展开浮层 */
function onFocus(): void {
  profileKeyword.value = ''
  if (blurTimer) {
    clearTimeout(blurTimer)
    blurTimer = null
  }
  listOpen.value = true
}

/** 失焦：回显选中名 + 延迟收起浮层（给列表项 mousedown/click 留时序） */
function onBlur(): void {
  profileKeyword.value = currentProfileName.value
  if (blurTimer) clearTimeout(blurTimer)
  blurTimer = setTimeout(() => {
    listOpen.value = false
    blurTimer = null
  }, 150)
}

/** 点选：回显选中名 + 收浮层 + 发射（父级 setConsoleProfile 换线） */
function selectProfile(profileId: string): void {
  profileKeyword.value = profiles.value.find((p) => p.id === profileId)?.name ?? ''
  listOpen.value = false
  emit('select-profile', profileId)
}

/** DEM 互斥分段：写 floodStore.demMode（同一格重复点击不重复写） */
function selectDem(mode: 'ocean' | 'land'): void {
  if (store.demMode === mode) return
  store.setDemMode(mode)
}
</script>

<template>
  <div class="flood-mode-panel">
    <!-- 行 1：港口剖面搜索（可输入过滤，两行下拉浮层；原剖面面板下拉已上移至此） -->
    <div class="route-grid">
      <div class="port-form span-2" role="group" aria-label="港口剖面选择">
        <input
          v-model="profileKeyword"
          class="profile-search"
          type="text"
          :placeholder="
            listOpen
              ? '搜索港口剖面（名称过滤）…'
              : currentProfileName || '搜索港口剖面（名称过滤）…'
          "
          aria-label="搜索港口剖面"
          @focus="onFocus"
          @blur="onBlur"
        />
        <div v-show="listOpen" class="profile-list">
          <div v-if="matchedProfiles.length === 0" class="profile-item profile-item--none">
            无匹配剖面
          </div>
          <button
            v-for="profile in matchedProfiles"
            :key="profile.id"
            type="button"
            class="profile-item"
            :class="{ 'profile-item--active': props.activeProfileId === profile.id }"
            @mousedown.prevent
            @click="selectProfile(profile.id)"
          >
            <span class="profile-item-name">{{ profile.name }}</span>
            <span class="profile-item-sub">港口 · {{ profile.port }}</span>
          </button>
        </div>
      </div>

      <!-- 预留位（两枚无功能钮，复刻 +起点/+终点 观感；接入功能后补 handler） -->
      <button type="button" class="route-btn" aria-label="预留按钮一">
        <span class="btn-text">+ 预留</span>
      </button>
      <button type="button" class="route-btn" aria-label="预留按钮二">
        <span class="btn-text">+ 预留</span>
      </button>
      <!-- 海洋/陆地 DEM 互斥分段（复刻最短/最快）+ 无功能灰钮（复刻开始查询 disabled 态） -->
      <div class="mode-seg" role="group" aria-label="DEM 基准选择">
        <button
          type="button"
          class="mode-btn"
          :class="{ on: store.demMode === 'ocean' }"
          @click="selectDem('ocean')"
        >
          海洋 DEM
        </button>
        <button
          type="button"
          class="mode-btn"
          :class="{ on: store.demMode === 'land' }"
          @click="selectDem('land')"
        >
          陆地 DEM
        </button>
      </div>
      <button type="button" class="route-btn primary" disabled aria-label="预留按钮三">
        <span class="btn-text">待接入</span>
      </button>
      <!-- 二级控制台入口：图层控制复用全站唯一 SecondaryConsoleEntry（自治单例态），剖面分析直切 -->
      <SecondaryConsoleEntry />
      <button
        type="button"
        class="route-btn entry-btn"
        :class="{ active: props.mode === 'profile' }"
        @click="setPanelMode('profile')"
      >
        <span class="btn-text">剖面分析</span>
        <span class="btn-icon">📈</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.flood-mode-panel {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: v-bind(cell8px);
  width: 100%;
  height: 100%;
  padding: v-bind(cell8px);

  /* 实底对齐 route 页面板（TaskPanelSlot 的 GCS-panel 底为 0.92 半透明，直接透出会灰一个度） */
  background: var(--GCS-bg-panel);
  box-sizing: border-box;
}

/* 行 1：港口剖面搜索（观感对齐 POI 搜索框；浮层下拉覆盖下方行，z 用面板浮层刻度） */
.port-form {
  position: relative;
  grid-column: span 2;
}

.profile-search {
  height: calc(0.8 * var(--GCS-cell));
  width: 100%;
  box-sizing: border-box;
  padding: 0 10px;
  background: var(--GCS-bg-panel);
  border: 1px solid var(--GCS-border-default);
  border-radius: var(--GCS-radius-lg);
  color: var(--GCS-text-primary);
  font-size: v-bind(labelFontSizeCss);
  outline: none;
  transition: border-color var(--GCS-duration-base) ease;
}

.profile-search:focus {
  border-color: var(--GCS-color-primary);
}

.profile-search::placeholder {
  color: var(--GCS-text-muted);
}

/* 下拉浮层与列表项：参数逐字复用 RouteControlPanel 的 .poi-drop/.poi-item/.poi-name/.poi-meta */
.profile-list {
  position: absolute;
  top: calc(100% + v-bind(cell8px));
  left: 0;
  right: 0;

  /* 展开时覆盖下方行（POI 下拉正常行为）；刻度 token 出 stylelint 白名单 */
  z-index: var(--GCS-z-panel-float);
  overflow-y: auto;
  background: var(--GCS-bg-panel);
  border: 1px solid var(--GCS-border-default);
  border-radius: var(--GCS-radius-lg);
  box-shadow: var(--GCS-shadow-float);
  padding: 4px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
}

.profile-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  padding: 6px 8px;
  border: none;
  border-radius: var(--GCS-radius-sm);
  background: transparent;
  color: var(--GCS-text-primary);
  text-align: left;
  cursor: pointer;
}

.profile-item:hover {
  background: var(--GCS-bg-hover);
}

.profile-item--active {
  background: var(--GCS-bg-hover);
  border-left: 2px solid var(--GCS-color-primary);
}

.profile-item-name {
  font-size: 12px;
  font-weight: 500;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.profile-item-sub {
  font-size: var(--GCS-font-size-xs);
  color: var(--GCS-text-muted);
}

.profile-item--none {
  cursor: default;
  color: var(--GCS-text-muted);
}

/* 行容器：两列等宽（对齐 RouteControlPanel 的入口行 1.8×0.8 + 0.2cell 间距） */
.route-grid {
  display: grid;
  grid-template-columns: repeat(2, 1.8fr);
  grid-auto-rows: v-bind(btnHeightCss);
  gap: v-bind(cell16px);
  flex: 0 0 auto;
  align-content: start;
}

/* route-btn 系：参数逐字复用 RouteControlPanel（底/描边/圆角/字号/过渡） */
.route-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  box-sizing: border-box;
  background: var(--GCS-bg-panel);
  border: 1px solid var(--GCS-border-default);
  border-radius: var(--GCS-radius-lg);
  color: var(--GCS-text-regular);
  font-size: v-bind(labelFontSizeCss);
  cursor: pointer;
  transition:
    background-color var(--GCS-duration-base) ease,
    border-color var(--GCS-duration-base) ease;
}

.route-btn:hover {
  border-color: var(--GCS-color-primary);
  background: var(--GCS-bg-hover);
}

.route-btn.active {
  border-color: var(--GCS-color-primary);
  color: var(--GCS-color-primary);
}

.route-btn.primary {
  background: var(--GCS-color-primary);
  border-color: var(--GCS-color-primary);
  color: var(--GCS-text-inverse);
}

.route-btn.primary:disabled {
  background: var(--GCS-bg-container);
  border-color: var(--GCS-border-default);
  color: var(--GCS-text-disabled);
  cursor: not-allowed;
}

/* DEM 互斥分段：参数逐字复用 .mode-seg/.mode-btn（与查询按钮同高同规格） */
.mode-seg {
  display: flex;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  overflow: hidden;
  background: var(--GCS-bg-panel);
  border: 1px solid var(--GCS-border-default);
  border-radius: var(--GCS-radius-lg);
}

.mode-btn {
  flex: 1;
  min-width: 0;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--GCS-text-regular);
  font-size: v-bind(labelFontSizeCss);
  cursor: pointer;
  transition:
    background-color var(--GCS-duration-base) ease,
    color var(--GCS-duration-base) ease;
}

.mode-btn + .mode-btn {
  border-left: 1px solid var(--GCS-border-default);
}

.mode-btn:hover {
  background: var(--GCS-bg-hover);
}

.mode-btn.on {
  background: var(--GCS-color-primary);
  color: var(--GCS-text-inverse);
}

.btn-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  text-align: center;
}

.btn-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 18px;
}
</style>
