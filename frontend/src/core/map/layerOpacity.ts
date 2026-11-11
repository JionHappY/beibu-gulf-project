/** 只依赖最小结构，不 import MapRenderer —— 否则与基类形成循环依赖（cruise 判红） */
export function applyLayerOpacity(
  layers: Map<string, { instance: unknown }>,
  id: string,
  opacity: number
): boolean {
  const entry = layers.get(id)
  if (!entry) return false
  const layer = entry.instance as { setOpacity?: (value: number) => void }
  if (typeof layer.setOpacity !== 'function') return false
  layer.setOpacity(Math.max(0, Math.min(1, opacity)))
  return true
}
