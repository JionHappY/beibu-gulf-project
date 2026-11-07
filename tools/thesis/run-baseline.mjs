// T4 生死门：零扰动基线对照。
// 离线复跑（本仓 SQL 镜像 + 编译后的评分纯函数） vs 现网实现（临时起服的
// 当前栈后端 /nest-api/site-suitability/map，ahp-default 权重）逐位对账。
// 不一致 => FAIL，禁止运行任何批量实验（正本 §三 T4 卡「整卡生死门」）。
//
// 用法（在 worktree 根）：
//   NODE_PATH=<主仓>/backend/node_modules node tools/thesis/run-baseline.mjs \
//     --api http://localhost:3100/nest-api
// 输出：<主仓>/thesis-defense/artifacts/baseline-{offline,parity}.json + stdout 摘要。

import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { withDb, fetchUniverse, loadScoring, ARTIFACTS_DIR, UNIVERSE } from './lib.mjs'

const argv = process.argv.slice(2)
const api = argv.includes('--api') ? argv[argv.indexOf('--api') + 1] : 'http://localhost:3100/nest-api'

const { cellScore } = loadScoring()

const { rows, omitted, kdeP99, weights } = await withDb(fetchUniverse)

// —— 离线评分（与 service.compute 逐行同构：FactorCell 组装 + cellScore）——
const offline = rows.map((r) => {
  const cell = {
    id: Number(r.id),
    meanElevM: r.mean_elev_m,
    meanSlopeDeg: r.mean_slope_deg,
    landFrac: r.land_frac,
    landClass: r.land_class,
    distPortM: r.dist_port_m,
    distRoadM: r.dist_road_m,
    kdeMass: r.kde_mass,
    floodExposed: r.flood_exposed === true, // service.ts:104 同款；漏了它浸没子分全错
  }
  const cs = cellScore(cell, weights, kdeP99)
  return { id: cs.id, score: cs.score, sub: cs.sub, lon: r.lon, lat: r.lat }
})

mkdirSync(ARTIFACTS_DIR, { recursive: true })
writeFileSync(
  join(ARTIFACTS_DIR, 'baseline-offline.json'),
  JSON.stringify(
    { generatedAt: new Date().toISOString(), universe: UNIVERSE, omitted, kdeP99, weights, n: offline.length, cells: offline },
    null,
    1
  )
)

// —— 现网对照（无 w_* 入参 => ahp-default 权重，与离线同源）——
const url = `${api}/site-suitability/map`
const res = await fetch(url)
if (!res.ok) throw new Error(`API ${res.status}: ${(await res.text()).slice(0, 200)}`)
const body = await res.json()
const remote = body.data ?? body // 全局响应包装 {code,data}；直连时无包装
const remoteById = new Map(remote.features.map((f) => [f.properties.id, f.properties]))

let maxScoreDiff = 0
let maxSubDiff = 0
let missing = 0
let compared = 0
for (const o of offline) {
  const p = remoteById.get(o.id)
  if (!p) {
    missing++
    continue
  }
  compared++
  maxScoreDiff = Math.max(maxScoreDiff, Math.abs(p.score - o.score))
  for (const k of Object.keys(o.sub)) {
    maxSubDiff = Math.max(maxSubDiff, Math.abs((p[k] ?? NaN) - o.sub[k]))
  }
}
const extra = remote.features.length - compared

const PASS = missing === 0 && extra === 0 && maxScoreDiff <= 1e-9 && maxSubDiff <= 1e-9
const report = {
  generatedAt: new Date().toISOString(),
  api: url,
  remoteCount: remote.features.length,
  offlineCount: offline.length,
  compared,
  missing,
  extra,
  maxScoreDiff,
  maxSubDiff,
  remoteMetadata: remote.metadata,
  verdict: PASS ? 'PASS' : 'FAIL',
}
writeFileSync(join(ARTIFACTS_DIR, 'baseline-parity.json'), JSON.stringify(report, null, 1))
console.log(
  `基线对照 ${PASS ? 'PASS' : 'FAIL'} | offline=${offline.length} remote=${remote.features.length} ` +
    `compared=${compared} missing=${missing} extra=${extra} maxScoreDiff=${maxScoreDiff} maxSubDiff=${maxSubDiff} ` +
    `omitted=${omitted} kdeP99=${kdeP99}`
)
if (!PASS) process.exit(1)
