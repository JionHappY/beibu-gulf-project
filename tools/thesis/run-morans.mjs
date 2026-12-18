// T9 · 空间自相关（Moran's I 全局 + LISA 局部，置换检验）。
// 空间权重：排序全集内 k=8 近邻（球面距离）二值权重（格网行列号无权威派生，
// KNN 为标准替代；口径登记于产物）。999 次置换检验，确定性种子。
// 用法（worktree 根）：
//   NODE_PATH=<主仓>/backend/node_modules node tools/thesis/run-morans.mjs
// 输出：<主仓>/thesis-defense/artifacts/morans.json + lisa.csv

import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { withDb, fetchUniverse, loadScoring, ARTIFACTS_DIR, lisaCluster } from './lib.mjs'

const SEED = 20261107
const K = 8
const PERMS = 999
const ALPHA = 0.05

function mulberry32(seed) {
  return function () {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const { cellScore } = loadScoring()
const { rows, omitted, kdeP99, weights } = await withDb(fetchUniverse)
const cells = rows.map((r) => {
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
    weights,
    kdeP99
  )
  return { id: cs.id, score: cs.score, lon: r.lon, lat: r.lat }
})
const n = cells.length
console.log(`N=${n}（omitted=${omitted}）`)

// —— KNN k=8 二值权重（球面距离，自除外）——
function hav(a, b) {
  const rad = (d) => (d * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLon = rad(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * 6371 * Math.asin(Math.sqrt(h))
}
const W = new Array(n)
for (let i = 0; i < n; i++) {
  const dists = []
  for (let j = 0; j < n; j++) {
    if (i === j) continue
    dists.push([hav(cells[i], cells[j]), j])
  }
  dists.sort((a, b) => a[0] - b[0])
  W[i] = new Set(dists.slice(0, K).map((d) => d[1]))
}
const S0 = W.reduce((a, s) => a + s.size, 0)

const mean = cells.reduce((a, c) => a + c.score, 0) / n
const z = cells.map((c) => c.score - mean)
const m2 = z.reduce((a, v) => a + v * v, 0) / n

function globalI(zz) {
  let num = 0
  for (let i = 0; i < n; i++) {
    if (!zz[i]) continue
    let s = 0
    for (const j of W[i]) s += zz[j]
    num += zz[i] * s
  }
  return (n / S0) * (num / (m2 * n))
}
const I = globalI(z)
const EI = -1 / (n - 1)

// —— 同一组随机置换供全局与局部检验复用，避免逐格重复洗牌 ——
const rng = mulberry32(SEED)
function shuffled(values) {
  const out = [...values]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}
const permutations = Array.from({ length: PERMS }, () => shuffled(z))
let ge = 0
for (const perm of permutations) if (Math.abs(globalI(perm)) >= Math.abs(I)) ge++
const pGlobal = (1 + ge) / (PERMS + 1)

// —— LISA（局部 I_i + 逐点置换 p 值 + 聚类）——
function localI(zz, i) {
  let s = 0
  for (const j of W[i]) s += zz[j]
  return (zz[i] / m2) * (s / K) // 行标准化后的局部统计量
}
const lisa = cells.map((c, i) => ({ id: c.id, lon: c.lon, lat: c.lat, z: +z[i].toFixed(6) }))
for (let i = 0; i < n; i++) lisa[i].Ii = +localI(z, i).toFixed(6)
let sigCount = 0
for (let i = 0; i < n; i++) {
  let ge = 0
  for (const perm of permutations) {
    if (Math.abs(localI(perm, i)) >= Math.abs(lisa[i].Ii)) ge++
  }
  lisa[i].p = +((1 + ge) / (PERMS + 1)).toFixed(4)
  if (lisa[i].p < ALPHA) {
    sigCount++
    lisa[i].cluster = lisaCluster(z[i], [...W[i]].map((j) => z[j]))
  } else lisa[i].cluster = 'NS'
}

const clusterCounts = {}
for (const l of lisa) clusterCounts[l.cluster] = (clusterCounts[l.cluster] ?? 0) + 1

mkdirSync(ARTIFACTS_DIR, { recursive: true })
writeFileSync(
  join(ARTIFACTS_DIR, 'morans.json'),
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      method: 'Moran I global + LISA local, k=8 球面 KNN 二值权重（格网行列号无权威派生，KNN 为登记的替代口径）',
      n,
      k: K,
      permutations: PERMS,
      permutationDesign: '全局与全部局部检验共享同一组确定性随机置换',
      clusterDefinition: '按格自身z值与k=8邻居z值均值的符号划分HH/HL/LH/LL',
      seed: SEED,
      globalI: +I.toFixed(6),
      expectedI: +EI.toFixed(6),
      pValue: pGlobal,
      significant: pGlobal < ALPHA,
      clusterCounts,
    },
    null,
    1
  )
)
writeFileSync(
  join(ARTIFACTS_DIR, 'lisa.csv'),
  ['id,lon,lat,z,Ii,p,cluster'].concat(lisa.map((l) => `${l.id},${l.lon},${l.lat},${l.z},${l.Ii},${l.p},${l.cluster}`)).join('\n')
)
console.log(`全局 Moran I=${I.toFixed(4)}（E[I]=${EI.toFixed(4)}）p=${pGlobal} → ${pGlobal < ALPHA ? '显著空间自相关' : '不显著'}`)
console.log('聚类计数:', JSON.stringify(clusterCounts))
