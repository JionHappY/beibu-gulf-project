<script setup lang="ts">
/**
 * FloodModePanel — 浸没分析页右上主面板。
 *
 * 三层结构（从下往上）：
 *   · 底部入口行：图层控制 / 剖面分析两个二级控制台入口（1.8×0.8，打开右下槽位面板）；
 *   · DEM 基准行：海洋 DEM / 陆地 DEM 互斥选择（规格同入口行；状态在 floodStore.demMode，
 *     当前仅驱动 DEM 参考标注口径，分析请求的后端通道未建立——见 floodStore.demMode 注）；
 *   · 港口表单行（4×1）：可输入过滤的剖面线选择（交互观感对齐航线分析 POI 搜索框，
 *     列表项两行：剖面名 + 「港口 · port」副行；原剖面面板内下拉已上移至此并删除）。
 *     点选经父级 setConsoleProfile 注入剖面面板，面板下拉换选反向回写 activeProfileId。
 */
import { computed, onMounted, ref, watch } from 'vue'

import { GCSButton } from '@/core'
import { useGCS } from '@/shared'
import { useFloodStore } from '@/stores'

import { useTerrainProfiles } from '../composables/useTerrainProfiles'

type PanelMode = 'layers' | 'profile'

const props = withDefaults(
  defineProps<{
    /** 当前显示的面板：图层控制 / 剖面分析；null = 两个都收起 */
    mode?: PanelMode | null
    /** 当前选中的剖面线 id（港口选项接入后作列表项 active 判据；现暂无视觉消费，父级契约保留） */
    activeProfileId?: string | null
  }>(),
  { mode: 'layers', activeProfileId: null }
)

const emit = defineEmits<{
  (e: 'update:mode', mode: PanelMode | null): void
  (e: 'select-profile', profileId: string): void
}>()

const store = useFloodStore()
const { cell8px, cell16px } = useGCS()

/** 蓝→白收起；白→蓝显示。两个入口各自独立，同一时刻只亮一个。 */
function toggleLayers(): void {
  emit('update:mode', props.mode === 'layers' ? null : 'layers')
}

function toggleProfile(): void {
  emit('update:mode', props.mode === 'profile' ? null : 'profile')
}

/** DEM 互斥：点击已选中的一格不重复发射（保持互斥态）。 */
function selectDem(mode: 'ocean' | 'land'): void {
  if (store.demMode === mode) return
  store.setDemMode(mode)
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
</script>

<template>
  <div class="flood-mode-panel">
    <!-- DEM 基准行 + 港口表单行：唯一在流内的内容区，入口行固定底部 -->
    <div class="console-body">
      <!-- 港口表单（4×1）：可输入过滤的剖面线选择（两行列表项，交互对齐 POI 搜索框） -->
      <div class="port-form" role="group" aria-label="港口剖面选择">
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

      <!-- DEM 基准行：互斥选择，规格对齐底部入口行（1.8×0.8 GCSButton） -->
      <div class="dem-row" role="group" aria-label="DEM 基准选择">
        <GCSButton
          :w="1.8"
          :h="0.8"
          label="海洋 DEM"
          icon="🌊"
          :active="store.demMode === 'ocean'"
          @click="selectDem('ocean')"
        />
        <GCSButton
          :w="1.8"
          :h="0.8"
          label="陆地 DEM"
          icon="⛰"
          :active="store.demMode === 'land'"
          @click="selectDem('land')"
        />
      </div>
    </div>

    <div class="action-row">
      <GCSButton
        :w="1.8"
        :h="0.8"
        label="图层控制"
        icon="🗺"
        :active="props.mode === 'layers'"
        @click="toggleLayers"
      />
      <GCSButton
        :w="1.8"
        :h="0.8"
        label="剖面分析"
        icon="📈"
        :active="props.mode === 'profile'"
        @click="toggleProfile"
      />
    </div>
  </div>
</template>

<style scoped>
.flood-mode-panel {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  padding: v-bind(cell8px);
  gap: v-bind(cell8px);
  background: var(--GCS-bg-panel-translucent);
  border-radius: var(--GCS-radius-md);
  box-sizing: border-box;
}

/* 内容区压在入口行上方：入口行 margin-top:auto 固定底部，本区占据其余空间 */
.console-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;

  /* 表单在最上（紧贴把手避让下方），DEM 行、入口行依次向下 */
  gap: v-bind(cell8px);

  /* 顶部避让 TaskPanelSlot 拖拽把手（把手覆盖面板首行，实测 0.5cell 起内容不被盖） */
  padding-top: calc(0.5 * var(--GCS-cell));
}

/* 港口表单（4×1 长条输入 + 过滤列表）：观感对齐航线分析 POI 搜索框 */
.port-form {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: v-bind(cell8px);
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
  font-size: var(--GCS-font-size-body);
  outline: none;
  transition: border-color var(--GCS-duration-base) ease;
}

.profile-search:focus {
  border-color: var(--GCS-color-primary);
}

.profile-search::placeholder {
  color: var(--GCS-text-muted);
}

/* 两行列表项：主行剖面名 + 副行「港口 · port」灰字（观感对齐 POI 搜索下拉） */

/* 下拉浮层：覆盖 DEM/入口行（POI 搜索同款），限高滚动；mousedown.prevent 保证点选先于 blur 收起 */
.profile-list {
  position: absolute;
  top: calc(100% + v-bind(cell8px));
  left: 0;
  right: 0;
  max-height: 170px;

  /* 展开时覆盖入口/DEM 行（POI 下拉正常行为）；刻度 token 出 stylelint 白名单 */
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

/* DEM 行与底部入口行同宽对齐（两枚 1.8cell + 同款间距） */
.dem-row {
  display: flex;
  gap: v-bind(cell16px);
}

/* 入口行固定底部（原布局保留） */
.action-row {
  flex: 0 0 auto;
  display: flex;
  gap: v-bind(cell16px);
}
</style>
