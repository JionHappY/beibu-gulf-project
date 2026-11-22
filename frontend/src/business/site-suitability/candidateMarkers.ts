/**
 * 选址评分格 → 精确候选点标记。
 *
 * 点几何保留评价单元的经纬度，不再用大面积蓝色方块遮住底图；颜色仍按本次结果
 * 分位（rank）切五档，候选名单与地图继续读同一份 score。低分格不滤掉，避免把
 * 「分数低」误读成「没有数据」。
 */
import type { Feature, FeatureCollection, Point } from 'geojson'

import { SCORE_MARKER_GRADIENT } from '@/shared'

/** 档位数（0..4） */
const BIN_COUNT = 5

/** 分档色由渲染色板单源提供；函数只负责夹取合法档位。 */

/** 一个格点在图层里的最小信息：分数 + 经纬度（几何其余字段不参与着色） */
export interface ScoredPoint {
  lng: number
  lat: number
  score: number
}

/** 档位下标 → 高对比定位点颜色 */
export function binColor(index: number): string {
  const last = SCORE_MARKER_GRADIENT.length - 1
  return SCORE_MARKER_GRADIENT[Math.min(Math.max(index, 0), last)]
}

/**
 * 按秩分配档位：升序第 rank 个格落进 floor(rank * 5 / n) 档。
 *
 * 并列值的处理：先按分数、再按坐标排序（后者只为确定性——同分格谁高谁低
 * 不影响结论，但保证两次请求渲染一致，截图可比）。
 */
function assignBins(points: readonly ScoredPoint[]): number[] {
  const order = points
    .map((p, i) => ({ i, p }))
    .sort((a, b) => a.p.score - b.p.score || a.p.lng - b.p.lng || a.p.lat - b.p.lat)
  const bins = new Array<number>(points.length).fill(0)
  const n = order.length
  order.forEach(({ i }, rank) => {
    bins[i] = Math.min(BIN_COUNT - 1, Math.floor((rank * BIN_COUNT) / n))
  })
  return bins
}

/** 每个要素只带 score/bin；Point 坐标就是候选评价单元的精确锚点。 */
export function candidatePointFeatures(
  points: readonly ScoredPoint[]
): FeatureCollection<Point, { score: number; bin: number }> {
  const valid = points.filter((p) => Number.isFinite(p.lng) && Number.isFinite(p.lat))
  const bins = assignBins(valid)
  const features: Array<Feature<Point, { score: number; bin: number }>> = valid.map((p, i) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
    properties: { score: p.score, bin: bins[i] },
  }))
  return { type: 'FeatureCollection', features }
}
