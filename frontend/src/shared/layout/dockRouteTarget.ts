/**
 * 拖放落点的导航路径查询。
 *
 * 物理命中只能走 elementFromPoint（没有纯组件契约能替代屏幕坐标），但属性名、
 * 选择器与 dataset 读取此前在 App.vue / AppLayout.vue 各写一份，导航项改属性时
 * 两个消费点会各自漂移。这里收成唯一读取口，写入侧仍由 NavButton 外层的
 * data-dock-route 提供；将来换成拖放目标注册表时只替换本文件实现。
 */
const DOCK_ROUTE_SELECTOR = '[data-dock-route]'

export function dockRouteAt(x: number, y: number): string | null {
  const hit = document.elementFromPoint(x, y)
  const target = hit instanceof Element ? hit.closest<HTMLElement>(DOCK_ROUTE_SELECTOR) : null
  return target?.dataset.dockRoute || null
}
