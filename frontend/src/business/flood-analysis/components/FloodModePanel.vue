<script setup lang="ts">
/**
 * FloodModePanel — 浸没分析页右上主面板。
 *
 * 三层结构（从下往上）：
 *   · 底部入口行：图层控制 / 剖面分析两个二级控制台入口（1.8×0.8，打开右下槽位面板）；
 *   · DEM 基准行：海洋 DEM / 陆地 DEM 互斥选择（规格同入口行；状态在 floodStore.demMode，
 *     当前仅驱动 DEM 参考标注口径，分析请求的后端通道未建立——见 floodStore.demMode 注）；
 *   · 港口表单行（4×1）：把剖面分析面板的港口剖面选择重写为三格港口直选 + 一格预留空位，
 *     点击港口经父级转发为剖面线选择（映射见 FloodAnalysisPage 的 PORT_PROFILE_MAP）。
 */
import { GCSButton } from '@/core'
import { useGCS } from '@/shared'
import { useFloodStore } from '@/stores'

type PanelMode = 'layers' | 'profile'

/** 港口表单的港口键：与剖面线 id 的映射在父级（PORT_PROFILE_MAP） */
export type FloodPortKey = 'qz' | 'fcg' | 'bh'

const props = withDefaults(
  defineProps<{
    /** 当前显示的面板：图层控制 / 剖面分析；null = 两个都收起 */
    mode?: PanelMode | null
    /** 当前选中的港口（表单格 active 判据）；null = 尚未选择 */
    activePort?: FloodPortKey | null
  }>(),
  { mode: 'layers', activePort: null }
)

const emit = defineEmits<{
  (e: 'update:mode', mode: PanelMode | null): void
  (e: 'select-port', port: FloodPortKey): void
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

/** 港口表单三格（第 4 格为预留空位）；钦州港含码头/红树林两条剖面，默认码头主剖面。 */
const PORT_OPTIONS: Array<{ key: FloodPortKey; label: string }> = [
  { key: 'qz', label: '钦州港' },
  { key: 'fcg', label: '防城港' },
  { key: 'bh', label: '北海' },
]

function selectPort(port: FloodPortKey): void {
  emit('select-port', port)
}
</script>

<template>
  <div class="flood-mode-panel">
    <!-- DEM 基准行 + 港口表单行：唯一在流内的内容区，入口行固定底部 -->
    <div class="console-body">
      <!-- 港口表单（4×1）：三格港口直选 + 第 4 格预留空位（占位样式，无事件） -->
      <div class="port-form" role="group" aria-label="港口剖面选择">
        <button
          v-for="option in PORT_OPTIONS"
          :key="option.key"
          type="button"
          class="port-cell"
          :class="{ 'port-cell--active': props.activePort === option.key }"
          @click="selectPort(option.key)"
        >
          {{ option.label }}
        </button>
        <div class="port-cell port-cell--empty" aria-hidden="true"></div>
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
  justify-content: flex-end;
  gap: v-bind(cell8px);
}

/* 港口表单（4×1）：四格等宽一行；空位格保留网格节奏（虚框示意待接入功能） */
.port-form {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: v-bind(cell8px);
}

.port-cell {
  height: calc(0.8 * var(--GCS-cell));
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  padding: 2px;
  border: 1px solid var(--GCS-border-default);
  border-radius: var(--GCS-radius-lg);
  background: var(--GCS-bg-panel);
  color: var(--GCS-text-regular);
  font-size: var(--GCS-font-size-body);
  line-height: 1.2;
  text-align: center;
  cursor: pointer;
}

.port-cell--active {
  background: var(--GCS-color-primary);
  border-color: var(--GCS-color-primary);
  color: var(--GCS-text-inverse);
}

/* 预留空位：虚框无事件，不进无障碍树 */
.port-cell--empty {
  border-style: dashed;
  cursor: default;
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
