/**
 * OL 渲染器坐标变换单点（EPSG:4326 经纬度 ↔ EPSG:3857 Web 墨卡托）。
 *
 * 考古 K1-1（2026-10-11，dup 棘轮最大单点群）：此前 7 处 `fromLonLat([p.lng, p.lat])`
 * 与 3 处 `toLonLat(...)` 散落 OLRenderer 各要素构造/事件回传点，换投影口径要改十处。
 * 按 z016 裁定（渲染器不拆分 ⇒ 新增内容另开文件）落在本文件。
 * 返回值一律收窄为二元组，免去各调用点的 `as [number, number]`。
 */
import Point from 'ol/geom/Point'
import { fromLonLat, toLonLat } from 'ol/proj'

/** 经纬度 → OL 投影坐标（要素几何/视图中心构造共用；重载支持直接吃二元组）。 */
export function toMapCoord(lng: number, lat: number): [number, number]
export function toMapCoord(coord: readonly [number, number]): [number, number]
export function toMapCoord(
  lngOrCoord: number | readonly [number, number],
  lat?: number
): [number, number] {
  const pair = typeof lngOrCoord === 'number' ? [lngOrCoord, lat] : lngOrCoord
  return fromLonLat(pair as [number, number]) as [number, number]
}

/** OL 投影坐标 → 经纬度（toMapCoord 的逆变换；点击/悬停事件回传与气泡锚点共用）。 */
export function toGeoCoord(coord: number[]): [number, number] {
  return toLonLat(coord) as [number, number]
}

/** 经纬度点 → OL Point 几何（散点/港口/设施等要素构造共用）。 */
export function toPointGeometry(lng: number, lat: number): Point {
  return new Point(toMapCoord(lng, lat))
}

/**
 * 几何是否为「点」——`core/map` 内判定点/面的**唯一出处**。
 *
 * 三处消费方（`perf/areaLayer.ts` 选图层类、`renderers/OLRenderer.ts` 的港口命中与
 * 气泡样式）原本各写 `getType() === 'Point'` 或 `!== 'Point'`，正负两个方向混用；
 * 取反时 `undefined` 的归属最容易写反。这里定死「无几何（undefined/null）不算点」，
 * 与三处原有行为一致（原先 `undefined !== 'Point'` 也归到面）。
 *
 * 入参按**结构**收（只要 `getType()`）：OL 的 `getGeometry()` 返回
 * `RenderFeature | Geometry | undefined`，两者都有 `getType()`；钉死 `Geometry` 会让
 * 渲染器侧的调用点各自断言一次，正是本单点要消灭的形态。
 */
export function isPointGeometry(geometry: { getType: () => string } | null | undefined): boolean {
  return geometry?.getType() === 'Point'
}
