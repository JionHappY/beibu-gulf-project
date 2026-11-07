// T4b · 敏感性全量批量（正本 §2.1 D3：权重 OFAT ±50% + 阈值扫描 + 组合扰动 100 组
// + 熵权交叉；CRITIC 已砍；另含后端注释承诺的 6 个评分阈值 ±50% OFAT）。
//
// 双通道互证守卫：阈值扰动不能走 cellScore（其内部固定 DEFAULT_THRESHOLDS，
// scoring.ts:78-81），必须以编译子函数直调重建加权和（altScore）。altScore 在
// DEFAULT_THRESHOLDS 下必须与 cellScore 逐位一致，否则 FAIL——这是本脚本的阳性对照。
//
// 口径（D3 锁定）：排序全集 = 过滤谓词全集（N 为输出）；统计量 = Spearman /
// top-50 Jaccard / 质心位移；组合扰动 = ahp × exp(N(0,0.35)) 等比缩放保持和=1，
// 种子 20261107（确定性复算）。
//
// 用法（worktree 根）：
//   NODE_PATH=<主仓>/backend/node_modules node tools/thesis/run-sensitivity.mjs
// 输出：<主仓>/thesis-defense/artifacts/sensitivity.{json,csv}

import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import {
  withDb,
  fetchUniverse,
  loadScoring,
  BUILD_DIR,
  ARTIFACTS_DIR,
  CELLS_SQL,
  centroidKm,
  weightedCentroid,
  spearman,
  jaccardTopK,
} from './lib.mjs'

const { cellScore, DEFAULT_THRESHOLDS } = loadScoring()
const req = createRequire(join(BUILD_DIR, 'index.js'))
const { inundationScore, terrainScore, accessScore, LAND_CLASS_SCORE } = req(
  join(BUILD_DIR, 'modules/site-suitability/constants/score.constants.js')
)

// mulberry32：确定性随机（种子固定，复算一致）
function mulberry32(seed) {
  return function () {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const gauss = (rng) => {
  // Box-Muller
  const u = Math.max(rng(), 1e-12)
  const v = rng()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}
function renorm(w) {
  const s = Object.values(w).reduce((a, b) => a + b, 0)
  return Object.fromEntries(Object.entries(w).map(([k, v]) => [k, v / s]))
}

const { rows, omitted, kdeP99, weights: ahp } = await withDb(fetchUniverse)
const cells = rows.map((r) => ({
  id: Number(r.id),
  meanElevM: r.mean_elev_m,
  meanSlopeDeg: r.mean_slope_deg,
  landClass: r.land_class,
  distPortM: r.dist_port_m,
  distRoadM: r.dist_road_m,
  kdeMass: r.kde_mass,
  floodExposed: r.flood_exposed === true,
  lon: r.lon,
  lat: r.lat,
}))
console.log(`排序全集 N=${cells.length}（omitted=${omitted}）`)

function scoreWithCellScore(w) {
  return cells.map((c) => {
    const cs = cellScore(c, w, kdeP99)
    return { id: c.id, score: cs.score, lon: c.lon, lat: c.lat }
  })
}

// —— 双通道：altScore（阈值可注入）——
function altScore(c, w, t) {
  const sInundation = c.floodExposed ? 0.05 : inundationScore(c.meanElevM, t)
  const sTerrain = terrainScore(c.meanSlopeDeg, t)
  const sLand = c.landClass != null ? (LAND_CLASS_SCORE[c.landClass] ?? 0.5) : 0.5
  const sAccess = accessScore(c.distPortM, c.distRoadM, t)
  const sDemand = c.kdeMass != null ? Math.min(1, c.kdeMass / kdeP99) : 0 // demandScore 两行复刻，双通道互证盯住
  return Math.round(
    (w.inundation * sInundation +
      w.terrain * sTerrain +
      w.land * sLand +
      w.access * sAccess +
      w.demand * sDemand) *
      10000
  ) / 10000 // cellScore 同款：终分四舍五入 4 位（scoring.ts:88）
}
function scoreWithAlt(w, t = DEFAULT_THRESHOLDS) {
  return cells.map((c) => ({ id: c.id, score: altScore(c, w, t), lon: c.lon, lat: c.lat }))
}

const base = scoreWithCellScore(ahp)
const baseAlt = scoreWithAlt(ahp)
const altById = new Map(baseAlt.map((x) => [x.id, x.score]))
let altParityDiff = 0
for (const b of base) altParityDiff = Math.max(altParityDiff, Math.abs(altById.get(b.id) - b.score))
console.log(`双通道互证（altScore@默认阈值 vs cellScore）: maxDiff=${altParityDiff}（应为 0）`)

function stats(cur, baseArr, label, extra = {}) {
  const cenA = weightedCentroid(cur)
  const cenB = weightedCentroid(baseArr)
  return {
    label,
    ...extra,
    n: cur.length,
    spearman: +spearman(cur.map((x) => x.score), baseArr.map((x) => x.score)).toFixed(6),
    jaccard50: +jaccardTopK(cur, baseArr, 50).toFixed(6),
    centroidKm: +centroidKm(cenB, cenA).toFixed(4),
  }
}

const results = []
results.push(stats(base, base, 'baseline(ahp)'))

// —— ① 权重 OFAT ±50%（cellScore 通道）——
for (const key of ['inundation', 'terrain', 'land', 'access', 'demand']) {
  for (const f of [0.5, 1.5]) {
    const w = renorm(Object.fromEntries(Object.entries(ahp).map(([k, v]) => [k, k === key ? v * f : v])))
    results.push(stats(scoreWithCellScore(w), base, `weight:${key}x${f}`, { perturbation: 'ofat' }))
  }
}

// —— ② 评分阈值 OFAT ±50%（altScore 通道，6 维）——
for (const key of Object.keys(DEFAULT_THRESHOLDS)) {
  for (const f of [0.5, 1.5]) {
    const t = { ...DEFAULT_THRESHOLDS, [key]: DEFAULT_THRESHOLDS[key] * f }
    results.push(stats(scoreWithAlt(ahp, t), base, `threshold:${key}x${f}`, { perturbation: 'ofat' }))
  }
}

// —— ③ 过滤阈值扫描（重查全集，交集上对账）——
const baseById = new Map(base.map((x) => [x.id, x]))
for (const km of [30, 40, 60, 70]) {
  const { rows: rs } = await withDb((pool) =>
    pool.query(CELLS_SQL, [0.5, 0.99, km * 1000]).then((r) => r)
  )
  const scored = rows2Score(rs, ahp)
  const inter = scored.filter((x) => baseById.has(x.id))
  const baseInter = inter.map((x) => ({ ...baseById.get(x.id) }))
  results.push({ ...stats(inter, baseInter, `filter:maxPortKm=${km}`, { perturbation: 'filter', universeN: inter.length }), note: 'Spearman/Jaccard 在交集上对账' })
}
for (const lf of [0.95, 0.999]) {
  const { rows: rs } = await withDb((pool) => pool.query(CELLS_SQL, [0.5, lf, 50000]).then((r) => r))
  const scored = rows2Score(rs, ahp)
  const inter = scored.filter((x) => baseById.has(x.id))
  const baseInter = inter.map((x) => ({ ...baseById.get(x.id) }))
  results.push({ ...stats(inter, baseInter, `filter:maxLandFrac=${lf}`, { perturbation: 'filter', universeN: inter.length }), note: 'Spearman/Jaccard 在交集上对账' })
}
function rows2Score(rs, w) {
  return rs.map((r) => {
    const cs = cellScore(
      {
        id: Number(r.id),
        meanElevM: r.mean_elev_m,
        meanSlopeDeg: r.mean_slope_deg,
        landClass: r.land_class,
        distPortM: r.dist_port_m,
        distRoadM: r.dist_road_m,
        kdeMass: r.kde_mass,
        floodExposed: r.flood_exposed === true,
      },
      w,
      kdeP99
    )
    return { id: cs.id, score: cs.score, lon: r.lon, lat: r.lat }
  })
}

// —— ④ 组合扰动 100 组（ahp × exp(N(0,0.35)) 等比缩放）——
const rng = mulberry32(20261107)
const comboStats = []
for (let i = 0; i < 100; i++) {
  const w = renorm(Object.fromEntries(Object.entries(ahp).map(([k, v]) => [k, v * Math.exp(gauss(rng) * 0.35)])))
  const st = stats(scoreWithCellScore(w), base, `combo#${i + 1}`, { perturbation: 'combo' })
  comboStats.push(st)
  results.push(st)
}
const sp = comboStats.map((r) => r.spearman).sort((a, b) => a - b)
const jc = comboStats.map((r) => r.jaccard50).sort((a, b) => a - b)
console.log(
  `组合扰动100组: spearman min=${sp[0]} p5=${sp[4]} median=${sp[49]} | jaccard50 min=${jc[0]} p5=${jc[4]} median=${jc[49]}`
)

// —— ⑤ 熵权交叉（CRITIC 已砍）——
// 因子矩阵 = 默认阈值下的五子分；min-max 归一 → 信息熵 → 客观权重
function subScores(c) {
  return {
    inundation: c.floodExposed ? 0.05 : inundationScore(c.meanElevM, DEFAULT_THRESHOLDS),
    terrain: terrainScore(c.meanSlopeDeg, DEFAULT_THRESHOLDS),
    land: c.landClass != null ? (LAND_CLASS_SCORE[c.landClass] ?? 0.5) : 0.5,
    access: accessScore(c.distPortM, c.distRoadM, DEFAULT_THRESHOLDS),
    demand: c.kdeMass != null ? Math.min(1, c.kdeMass / kdeP99) : 0,
  }
}
const keys = ['inundation', 'terrain', 'land', 'access', 'demand']
const mat = cells.map(subScores)
const colMin = Object.fromEntries(keys.map((k) => [k, Math.min(...mat.map((m) => m[k]))]))
const colMax = Object.fromEntries(keys.map((k) => [k, Math.max(...mat.map((m) => m[k]))]))
const norm = mat.map((m) => Object.fromEntries(keys.map((k) => [k, (m[k] - colMin[k]) / (colMax[k] - colMin[k] || 1)])))
const entropyW = {}
for (const k of keys) {
  const sum = norm.reduce((a, m) => a + m[k], 0)
  let e = 0
  for (const m of norm) {
    const p = (m[k] + 1e-12) / (sum + 1e-12)
    if (p > 0) e -= p * Math.log(p)
  }
  e /= Math.log(norm.length)
  entropyW[k] = 1 - e
}
const eSum = Object.values(entropyW).reduce((a, b) => a + b, 0)
for (const k of keys) entropyW[k] = +(entropyW[k] / eSum).toFixed(6)
const entropyScored = cells
  .map((c, i) => ({ id: c.id, score: keys.reduce((a, k) => a + entropyW[k] * norm[i][k], 0), lon: c.lon, lat: c.lat }))
  .sort((a, b) => b.score - a.score)
const baseSorted = [...base].sort((a, b) => b.score - a.score)
results.push({
  ...stats(baseSorted, baseSorted, 'entropy:vs-ahp', { perturbation: 'entropy' }),
  entropyWeights: entropyW,
  note: '熵权基于默认阈值子分矩阵；与 AHP 排名对比',
})
const entSt = { ...stats(entropyScored, baseSorted, 'entropy:vs-ahp', { perturbation: 'entropy' }), entropyWeights: entropyW, note: '熵权基于默认阈值子分矩阵；与 AHP 排名对比' }
results[results.length - 1] = entSt
console.log(`熵权交叉: weights=${JSON.stringify(entropyW)} spearman=${entSt.spearman} jaccard50=${entSt.jaccard50}`)

mkdirSync(ARTIFACTS_DIR, { recursive: true })
writeFileSync(
  join(ARTIFACTS_DIR, 'sensitivity.json'),
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      n: cells.length,
      kdeP99,
      ahpWeights: ahp,
      altChannelParityMaxDiff: altParityDiff,
      comboSeed: 20261107,
      comboSigma: 0.35,
      results,
    },
    null,
    1
  )
)
writeFileSync(
  join(ARTIFACTS_DIR, 'sensitivity.csv'),
  ['label,perturbation,n,spearman,jaccard50,centroidKm']
    .concat(results.filter((r) => r.label && !r.label.startsWith('combo#')).map((r) => `${r.label},${r.perturbation ?? ''},${r.n},${r.spearman},${r.jaccard50},${r.centroidKm}`))
    .join('\n')
)

// —— OFAT 摘要（B-3 素材：哪个参数最能动排名）——
const ofat = results.filter((r) => r.perturbation === 'ofat')
const worst = [...ofat].sort((a, b) => a.jaccard50 - b.jaccard50).slice(0, 5)
console.log('最能动 top-50 的 OFAT（jaccard50 升序）:')
for (const r of worst) console.log(`  ${r.label}: jaccard50=${r.jaccard50} spearman=${r.spearman} 质心=${r.centroidKm}km`)
console.log(`双通道互证 maxDiff=${altParityDiff}（应为 0）`)
if (altParityDiff > 0) process.exit(1)
