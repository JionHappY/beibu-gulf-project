<script setup lang="ts">
import { useSecondaryConsole } from '../useSecondaryConsole'

const { openConsole } = useSecondaryConsole()
</script>

<template>
  <div class="land-dem-panel" data-testid="land-dem-panel">
    <div class="panel-header">
      <span class="panel-title">陆地 DEM 参考</span>
      <button type="button" class="back-btn" @click="openConsole('layers')">返回图层</button>
    </div>
    <p class="panel-note">陆地剖面高程使用 EGM96 正高，不叠加海洋深度基准 +2.5m 偏移。</p>
    <p class="panel-note">水位滑块 0m 表示平均海平面；海洋 6 档反演表仅用于海洋水深参考。</p>
  </div>
</template>

<style scoped>
.land-dem-panel {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 8px 10px;
  box-sizing: border-box;
  color: var(--GCS-text-regular);
  font-size: 12px;
  line-height: 1.5;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.panel-title {
  color: var(--GCS-text-primary);
  font-size: 13px;
  font-weight: 600;
}

.back-btn {
  flex-shrink: 0;
  height: 20px;
  padding: 0 6px;
  border: 1px solid var(--GCS-border-default);
  border-radius: var(--GCS-radius-sm);
  background: var(--GCS-bg-panel);
  color: var(--GCS-text-regular);
  font-size: 10px;
  cursor: pointer;
}

.back-btn:hover {
  border-color: var(--GCS-color-primary);
  color: var(--GCS-color-primary);
}

.panel-note {
  margin: 0;
  color: var(--GCS-text-secondary);
}
</style>
