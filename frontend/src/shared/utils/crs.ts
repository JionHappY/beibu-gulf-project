/**
 * CRS 运行时常量与工具：从 types/crs 移入 shared，保持 types 为纯类型层
 * （原 types 混入运行时逻辑并反向依赖 shared，违反分层）。
 *
 * 坐标系纪律（2026-09-08 数据平面大换代固化）：
 *   应用层流通坐标恒为 EPSG:4326（84）；渲染器（OL/Cesium）内部按 EPSG:3857 处理，
 *   对外经 fromLonLat/toLonLat 转换；EPSG:4490/4547 仅用于数据库存储层与 SQL/导入工具，
 *   一经出口必须转 4326（如各域 repository 的 ST_Transform），禁止进入业务流通。
 */
import type { CRS, GeoPoint, LaxPoint } from '@/types/crs'

import { logger } from './logger'

/** 默认 CRS：业务数据统一使用 WGS84 */
const DEFAULT_CRS: CRS = 'EPSG:4326'

/**
 * 归一化宽松坐标点为标准 GeoPoint（优先级 lng > lon > longitude）。
 * 坐标字段缺失时返回 null 并 dev 告警——调用方应跳过该要素（skip），
 * 不再回退 (0,0) 哨兵（哨兵点会被渲染到几内亚湾，是数据缺陷的掩盖）。
 */
export function normalizePoint(input: LaxPoint): GeoPoint<CRS> | null {
  const lng = input.lng ?? input.lon ?? input.longitude
  const lat = input.lat ?? input.latitude

  if (lng === undefined || lat === undefined) {
    logger.debug('[crs] 坐标字段缺失，已跳过该要素:', input)
    return null
  }

  // 数值有限性与区域边界：错坐标不能以「能算出数」为由进入渲染链
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || !isInBeibuGulf({ lng, lat })) {
    logger.warn(`[crs] 拒绝非法/越界坐标进入流通：lng=${lng}, lat=${lat}，已跳过该要素`)
    return null
  }

  // 运行时 CRS 硬守卫：声明的非 84 坐标系一律拒绝进入流通（含 4490/3857/4547）。
  // 数据必须先在出口转成 4326 再来（渲染层 3857 是 OL/Cesium 内部处理，业务侧不感知）。
  if (input.crs && input.crs !== DEFAULT_CRS) {
    logger.warn(
      `[crs] 拒绝非 84 坐标进入流通：疑似 crs=${input.crs}，坐标系纪律要求流通前先转 4326，已跳过该要素`
    )
    return null
  }

  return {
    lng,
    lat,
    crs: input.crs,
  }
}

/** 北部湾业务区域边界（EPSG:4326），用于数据入口校验、过滤明显越界的异常坐标。
 *  权威 = 后端 `backend/src/common/constants/gis.constants.ts` 的 `GULF_BOUNDS`（8-8 统一：
 *  原 112/23.5 收紧于后端 115/25）；本副本由 `tools/v3-guard/constants-audit.mjs` 逐字段对账
 *  （d036：注释不是判据，双份手抄必须有能红的一致性守卫）。 */
export const BEIBU_GULF_BBOX = {
  minLng: 105.0,
  maxLng: 115.0,
  minLat: 18.0,
  maxLat: 25.0,
} as const

/** 坐标（lng,lat）必须在北部湾业务区域内，否则抛出——数据入口守卫用。
 *  与 normalizePoint 的「跳过」不同：入口守卫要把坏数据变成调用方可见的失败，
 *  由图层管理器回滚并提示，而不是静默少画一批要素。 */
export function assertBeibuGulfPoint(lng: number, lat: number, label = '坐标'): void {
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || !isInBeibuGulf({ lng, lat })) {
    throw new Error(`[crs] ${label}非法或越出北部湾范围：lng=${lng}, lat=${lat}`)
  }
}

/** 递归校验 GeoJSON 坐标树（Point/LineString/Polygon/Multi*）：每个坐标对都要是区域内有限数。
 *  非数组或空数组直接报错；坐标对允许携带高程（第三位），只校验前两位。 */
export function assertBeibuGulfCoordinates(value: unknown, label = '坐标'): void {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`[crs] ${label}坐标形状非法`)
  }
  if (typeof value[0] === 'number') {
    if (value.length < 2) throw new Error(`[crs] ${label}坐标对不完整`)
    assertBeibuGulfPoint(value[0], value[1] as number, label)
    return
  }
  for (const child of value) assertBeibuGulfCoordinates(child, label)
}

/** 校验数据声明的 CRS 只能是 EPSG:4326（GeoJSON 顶层 crs 或点位 crs 字段）。
 *  未声明时放行——生产链路只产裸 4326 坐标；一旦声明就必须可验证，
 *  否则「可选 CRS 字段」等于没有契约。 */
export function assertWgs84Crs(crs: unknown, label = '数据'): void {
  if (crs === undefined || crs === null) return
  let declared: unknown = crs
  if (typeof crs === 'object') {
    const properties = (crs as { properties?: { name?: unknown } }).properties
    declared = properties?.name ?? '<未命名>'
  }
  if (declared !== DEFAULT_CRS) {
    throw new Error(`[crs] ${label}声明了非 4326 坐标系：${String(declared)}，流通前必须先转 4326`)
  }
}

/** 校验坐标点是否在北部湾业务区域内 */
export function isInBeibuGulf(point: GeoPoint): boolean {
  return (
    point.lng >= BEIBU_GULF_BBOX.minLng &&
    point.lng <= BEIBU_GULF_BBOX.maxLng &&
    point.lat >= BEIBU_GULF_BBOX.minLat &&
    point.lat <= BEIBU_GULF_BBOX.maxLat
  )
}
