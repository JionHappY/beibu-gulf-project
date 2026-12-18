// T4c · 251 档选址稳定性曲面（正本 §2.1 D9：唯一新意载体）。
//
// 问题：设计水位从 5m 抬到 Xm，top-K 候选格有多少被翻盘？权重扰动下曲线形状稳不稳？
// 方法：flood_levels 251 档（0–25m，0.1m 步长）对连通域淹没单调嵌套（抽查实证见产物
// monotonicity 字段）→ 逐档取「排序全集内被淹格集」→ 以 cellScore 纯函数在
// (水位档 × 权重情景) 网格上重算排名 → 与同情景 5.0m 基线比 Spearman / top-50
// Jaccard / 质心位移。
//
// 口径（D3 锁定）：排序全集 = land_frac∈[0.5,0.99] AND dist_port_m≤50km 的全集，
// N 为输出；基线档 = 5.0m（现网 flood_exposed 同款，见 lib.mjs CELLS_SQL）。
//
// 用法（worktree 根）：
//   NODE_PATH=<主仓>/backend/node_modules node tools/thesis/run-levels.mjs
// 输出：<主仓>/thesis-defense/artifacts/level-surface.{json,csv} + first-flood.csv

import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  withDb,
  fetchUniverse,
  loadScoring,
  ARTIFACTS_DIR,
  centroidKm,
  weightedCentroid,
  spearmanById,
  topKStats,
} from './lib.mjs'

const { cellScore } = loadScoring()

const LEVEL_STEP = 0.1
const LEVELS = []
for (let l = 0; l <= 25 + 1e-9; l += LEVEL_STEP) LEVELS.push(Math.round(l * 10) / 10)

const { rows, omitted, kdeP99, weights: ahp } = await withDb(fetchUniverse)
const cells = rows.map((r) => ({
  id: Number(r.id),
  meanElevM: r.mean_elev_m,
  meanSlopeDeg: r.mean_slope_deg,
  landClass: r.land_class,
  distPortM: r.dist_port_m,
  distRoadM: r.dist_road_m,
  kdeMass: r.kde_mass,
  lon: r.lon,
  lat: r.lat,
}))
console.log(`排序全集 N=${cells.length}（omitted=${omitted}）kdeP99=${kdeP99}`)

// —— 逐档被淹格集（只查全集 1384 格；每档一次 CTE 查询，与 repository 同款 flood 口径）——
const floodedByLevel = new Map() // level -> Set(id)
await withDb(async (pool) => {
  const CONC = 8
  let done = 0
  const queue = [...LEVELS]
  async function worker() {
    while (queue.length) {
      const level = queue.shift()
      const { rows } = await pool.query(
        `SELECT c.id FROM (
           SELECT id, geom FROM suitability_cells
            WHERE land_frac >= $2 AND land_frac <= $3 AND dist_port_m <= $4
         ) c
         WHERE ST_Intersects(c.geom, (
           SELECT ST_Union(ST_MakeValid(geom)) FROM flood_levels
            WHERE level = $1 AND geom IS NOT NULL))`,
        [level, 0.5, 0.99, 50000]
      )
      floodedByLevel.set(level, new Set(rows.map((r) => Number(r.id))))
      done++
      if (done % 50 === 0) console.log(`  档位进度 ${done}/${LEVELS.length}`)
    }
  }
  await Promise.all(Array.from({ length: CONC }, worker))
})

// —— 单调性抽查：低档淹而高档不淹应为 0（连通域淹没的理论性质，实证登记）——
let monoViolations = 0
const monoViolationIds = new Set()
for (let i = 0; i + 1 < LEVELS.length; i++) {
  const lo = floodedByLevel.get(LEVELS[i])
  const hi = floodedByLevel.get(LEVELS[i + 1])
  for (const id of lo) {
    if (!hi.has(id)) {
      monoViolations++
      monoViolationIds.add(id)
    }
  }
}

// —— 与现网 flood_exposed 一致性：5.0 档集合必须等于 CELLS_SQL 里的 flood_exposed=true ——
const exposedBySql = new Set(
  await withDb(async (pool) => {
    const { rows } = await pool.query(
      `WITH flood AS (SELECT ST_Union(ST_MakeValid(geom)) AS g FROM flood_levels WHERE level = 5.0 AND geom IS NOT NULL)
       SELECT id FROM suitability_cells c LEFT JOIN flood ON TRUE
        WHERE land_frac >= 0.5 AND land_frac <= 0.99 AND dist_port_m <= 50000
          AND COALESCE(ST_Intersects(c.geom, flood.g), false)`
    )
    return rows.map((r) => Number(r.id))
  })
)
const set50 = floodedByLevel.get(5)
let baselineMismatch = 0
for (const id of exposedBySql) if (!set50.has(id)) baselineMismatch++
for (const id of set50) if (!exposedBySql.has(id)) baselineMismatch++

// —— 逐格首淹水位 L*（产物之一；单调性成立时 = 最低被淹档）——
const firstFlood = new Map()
for (const level of LEVELS) for (const id of floodedByLevel.get(level)) if (!firstFlood.has(id)) firstFlood.set(id, level)

// —— 权重情景：ahp 定稿 + 关键准则 ±50%（等比缩放保持和=1）——
function scaleWeight(base, key, factor) {
  const w = { ...base }
  w[key] = w[key] * factor
  const s = Object.values(w).reduce((a, b) => a + b, 0)
  return Object.fromEntries(Object.entries(w).map(([k, v]) => [k, v / s]))
}
const scenarios = {
  ahp: ahp,
  inund_x050: scaleWeight(ahp, 'inundation', 0.5),
  inund_x150: scaleWeight(ahp, 'inundation', 1.5),
  demand_x050: scaleWeight(ahp, 'demand', 0.5),
  demand_x150: scaleWeight(ahp, 'demand', 1.5),
}

function scoreAll(scenarioWeights, level) {
  const flooded = floodedByLevel.get(level)
  return cells.map((c) => {
    const cs = cellScore(
      { ...c, floodExposed: flooded.has(c.id) },
      scenarioWeights,
      kdeP99
    )
    return { id: c.id, score: cs.score, lon: c.lon, lat: c.lat }
  })
}

// 基线 = 每情景在 5.0m 档的排名
const baselineByScenario = Object.fromEntries(
  Object.entries(scenarios).map(([name, w]) => [name, scoreAll(w, 5)])
)

const surface = []
for (const [name, w] of Object.entries(scenarios)) {
  for (const level of LEVELS) {
    const cur = scoreAll(w, level)
    const base = baselineByScenario[name]
    const cenA = weightedCentroid(cur)
    const cenB = weightedCentroid(base)
    const top50 = topKStats(cur, base, 50)
    const high20 = topKStats(cur, base, Math.round(cells.length * 0.2))
    surface.push({
      scenario: name,
      level,
      spearman: +spearmanById(cur, base).toFixed(6),
      top50Intersection: top50.intersection,
      replacementRate50: +top50.replacementRate.toFixed(6),
      jaccard50: +top50.jaccard.toFixed(6),
      oneMinusJaccard50: +top50.oneMinusJaccard.toFixed(6),
      high20Intersection: high20.intersection,
      high20ReplacementRate: +high20.replacementRate.toFixed(6),
      high20Jaccard: +high20.jaccard.toFixed(6),
      centroidKm: +centroidKm(cenB, cenA).toFixed(4),
    })
  }
}

const nonmonotonicSensitivity = []
for (const [name, level] of [
  ['ahp', 6],
  ['ahp', 7],
  ['ahp', 8],
  ['ahp', 10],
  ['inund_x150', 8],
]) {
  const cur = scoreAll(scenarios[name], level).filter((x) => !monoViolationIds.has(x.id))
  const base = baselineByScenario[name].filter((x) => !monoViolationIds.has(x.id))
  const top50 = topKStats(cur, base, 50)
  const high20 = topKStats(cur, base, Math.round(cur.length * 0.2))
  nonmonotonicSensitivity.push({
    scenario: name,
    level,
    excludedCellCount: monoViolationIds.size,
    n: cur.length,
    spearman: +spearmanById(cur, base).toFixed(6),
    top50Intersection: top50.intersection,
    replacementRate50: +top50.replacementRate.toFixed(6),
    high20ReplacementRate: +high20.replacementRate.toFixed(6),
  })
}

mkdirSync(ARTIFACTS_DIR, { recursive: true })
writeFileSync(
  join(ARTIFACTS_DIR, 'level-surface.json'),
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      n: cells.length,
      kdeP99,
      ahpWeights: ahp,
      scenarios,
      monotonicityViolations: monoViolations,
      monotonicityViolationCellCount: monoViolationIds.size,
      nonmonotonicSensitivity,
      baselineMismatchVsFloodExposed: baselineMismatch,
      metricDefinition: {
        replacementRate50: '1 - |top50_current ∩ top50_baseline| / 50',
        jaccard50: '|top50_current ∩ top50_baseline| / |top50_current ∪ top50_baseline|',
        high20: '各方案内部按得分降序的前20%格集',
      },
      surface,
    },
    null,
    1
  )
)
const surfaceColumns = [
  'scenario',
  'level',
  'spearman',
  'top50Intersection',
  'replacementRate50',
  'jaccard50',
  'oneMinusJaccard50',
  'high20Intersection',
  'high20ReplacementRate',
  'high20Jaccard',
  'centroidKm',
]
writeFileSync(
  join(ARTIFACTS_DIR, 'level-surface.csv'),
  [surfaceColumns.join(',')]
    .concat(surface.map((r) => surfaceColumns.map((k) => r[k]).join(',')))
    .join('\n')
)
writeFileSync(
  join(ARTIFACTS_DIR, 'first-flood.csv'),
  ['id,lon,lat,firstFloodLevel']
    .concat(
      cells.map((c) => `${c.id},${c.lon},${c.lat},${firstFlood.has(c.id) ? firstFlood.get(c.id) : ''}`)
    )
    .join('\n')
)

writeFileSync(
  join(ARTIFACTS_DIR, 'monotonicity-violation-ids.csv'),
  ['id', ...[...monoViolationIds].sort((a, b) => a - b)].join('\n')
)

// —— 一句话结论素材（stdout 摘要 = 验收证据）——
const pick = (name, level) => surface.find((r) => r.scenario === name && Math.abs(r.level - level) < 1e-9)
console.log(`单调性违例=${monoViolations}（理论应为 0）| 与现网 flood_exposed 基线不一致=${baselineMismatch}（应为 0）`)
for (const lv of [6, 7, 8, 10]) {
  const r = pick('ahp', lv)
  console.log(
    `ahp: 5m→${lv}m  top50保留=${r.top50Intersection} 替换率=${(r.replacementRate50 * 100).toFixed(1)}%  ` +
      `Jaccard=${r.jaccard50}  spearman=${r.spearman}  高适宜前20%替换率=${(r.high20ReplacementRate * 100).toFixed(1)}%  质心位移=${r.centroidKm}km`
  )
}
const ri = pick('inund_x150', 8)
console.log(`inund_x150: 5m→8m  top50保留=${ri.top50Intersection} 替换率=${(ri.replacementRate50 * 100).toFixed(1)}%（权重交互对照）`)
const clean8 = nonmonotonicSensitivity.find((r) => r.scenario === 'ahp' && r.level === 8)
console.log(
  `剔除相邻档非单调涉及格后5m→8m: N=${clean8.n} top50替换率=${(clean8.replacementRate50 * 100).toFixed(1)}% ` +
    `spearman=${clean8.spearman} 高适宜前20%替换率=${(clean8.high20ReplacementRate * 100).toFixed(1)}%`
)
