// 论文实验共用库（T4 骨架）。只读 DB + 加载编译后的评分纯函数；零写入。
//
// 权威源与防漂移（正本 §2.1 D3/D8）：
// - 本文件里的两条 SQL 是 backend/src/modules/site-suitability/repositories/
//   site-suitability.repository.ts 的镜像（fetchCellsAt resolution=0 分支 + fetchKdeP99）。
//   镜像关系由 run-baseline.mjs 的零扰动基线对照守卫盯住：离线复跑与现网实现
//   逐位不一致即 FAIL，禁止继续任何批量实验。
// - 评分函数不手抄：tsc 编译 worktree 的 scoring.ts/score.constants.ts/dto 到
//   .local/thesis-build（构建目录带 {"type":"commonjs"} 的 package.json），
//   本库用 createRequire 加载编译产物。
//
// 编译命令（在主仓根执行，产物进主仓 .local，不入库）：
//   mkdir -p .local/thesis-build
//   backend/node_modules/.bin/tsc --module commonjs --target es2022 \
//     --moduleResolution node --esModuleInterop --skipLibCheck \
//     --outDir .local/thesis-build \
//     ../beibu-thesis/backend/src/modules/site-suitability/services/scoring.ts \
//     ../beibu-thesis/backend/src/modules/site-suitability/constants/score.constants.ts \
//     ../beibu-thesis/backend/src/common/constants/site-ahp.constants.ts \
//     ../beibu-thesis/backend/src/modules/site-suitability/dto/site-suitability.dto.ts
//   echo '{"type":"commonjs"}' > .local/thesis-build/package.json
//
// 运行前置：NODE_PATH=<主仓>/backend/node_modules（business-error 等依赖解析）；
// DB 连接参数读 backend/.env 的 PG_*（路径可用 THESIS_ENV_FILE 覆盖，默认主仓）。

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))

/** 主仓路径（worktree 的 _sibling_，.env 与 node_modules 都在主仓） */
export const MAIN_REPO = process.env.THESIS_MAIN_REPO ?? 'C:/workspace/beibu-gulf-project'
/** 编译产物目录（见文件头编译命令） */
export const BUILD_DIR = process.env.THESIS_BUILD_DIR ?? join(MAIN_REPO, '.local/thesis-build')
/** 产物输出目录（正本 T4 卡：落 thesis-defense/artifacts） */
export const ARTIFACTS_DIR = process.env.THESIS_ARTIFACTS ?? join(MAIN_REPO, 'thesis-defense/artifacts')

// pg 从主仓 backend/node_modules 显式加载（ESM import 不吃 NODE_PATH，
// worktree 自己也没有 node_modules）
const requireFromHere = createRequire(pathToFileURL(join(HERE, 'package.json')))
const pg = requireFromHere(join(MAIN_REPO, 'backend/node_modules/pg'))

/** 阈值口径（与后端 dto 缺省单源同值，正本 §2.1 D3 锁定；改动须先改 dto 再同步此处） */
export const UNIVERSE = {
  minLandFrac: 0.5,
  maxLandFrac: 0.99,
  maxPortDistanceKm: 50,
  resolution: 0,
}

/** 解析 backend/.env 形式的 KEY=VALUE 文件（只取 PG_*） */
export function readPgEnv(envFile = join(MAIN_REPO, 'backend/.env')) {
  const out = {}
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^\s*(PG_[A-Z_]+)\s*=\s*(.*)\s*$/.exec(line)
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
  for (const k of ['PG_HOST', 'PG_PORT', 'PG_USER', 'PG_PASSWORD', 'PG_DATABASE']) {
    if (!out[k]) throw new Error(`env 缺 ${k}（读自 ${envFile}）`)
  }
  return out
}

export async function withDb(fn) {
  const env = readPgEnv()
  const pool = new pg.Pool({
    host: env.PG_HOST,
    port: Number(env.PG_PORT),
    user: env.PG_USER,
    password: env.PG_PASSWORD,
    database: env.PG_DATABASE,
  })
  try {
    return await fn(pool)
  } finally {
    await pool.end()
  }
}

/**
 * 镜像 fetchCellsAt（resolution=0 分支）：flood CTE = level 5.0 档 ST_Union。
 * 基线对照守卫：若 repository 的该 SQL 改动而本串未同步，零扰动对照必红。
 */
export const CELLS_SQL = `WITH flood AS (
   SELECT ST_Union(ST_MakeValid(geom)) AS g
     FROM flood_levels
    WHERE level = 5.0 AND geom IS NOT NULL
 )
 SELECT id,
        ST_X(ST_Transform(geom, 4326)) AS lon,
        ST_Y(ST_Transform(geom, 4326)) AS lat,
        mean_elev_m, mean_slope_deg, land_frac,
        land_class, dist_port_m, dist_road_m, kde_mass,
        COALESCE(ST_Intersects(c.geom, flood.g), false) AS flood_exposed
   FROM suitability_cells c LEFT JOIN flood ON TRUE
  WHERE land_frac >= $1 AND land_frac <= $2 AND dist_port_m <= $3
  ORDER BY id`

/** 镜像 fetchKdeP99：全局 p99，无 land_frac 过滤（权威源 repository.ts:99-105） */
export const KDE_P99_SQL = `SELECT percentile_cont(0.99) WITHIN GROUP (ORDER BY kde_mass)::double precision AS p99
   FROM suitability_cells WHERE kde_mass IS NOT NULL`

/** 加载 tsc 编译产物（评分纯函数 + AHP 定稿权重派生） */
export function loadScoring() {
  const req = createRequire(join(BUILD_DIR, 'index.js'))
  const scoring = req(join(BUILD_DIR, 'modules/site-suitability/services/scoring.js'))
  const dto = req(join(BUILD_DIR, 'modules/site-suitability/dto/site-suitability.dto.js'))
  return {
    cellScore: scoring.cellScore,
    defaultWeights: dto.defaultWeights,
    DEFAULT_THRESHOLDS: req(join(BUILD_DIR, 'modules/site-suitability/constants/score.constants.js'))
      .DEFAULT_THRESHOLDS,
  }
}

/** 服务端同款过滤：缺高程/坡度的格不参与排序（service.ts:70-77 口径） */
export function scorable(rows) {
  return rows.filter(
    (r) => Number.isFinite(r.mean_elev_m) && Number.isFinite(r.mean_slope_deg)
  )
}

/** 拉排序全集 + kdeP99 + 定稿权重，返回 { rows, kdeP99, weights } */
export async function fetchUniverse(pool) {
  const { rows } = await pool.query(CELLS_SQL, [
    UNIVERSE.minLandFrac,
    UNIVERSE.maxLandFrac,
    UNIVERSE.maxPortDistanceKm * 1000,
  ])
  const kde = await pool.query(KDE_P99_SQL)
  const kdeP99 = kde.rows[0]?.p99 ?? 0
  const { defaultWeights } = loadScoring()
  return { rows: scorable(rows), omitted: rows.length - scorable(rows).length, kdeP99, weights: defaultWeights() }
}

/** 球面质心位移（km）：得分加权的经纬均值 → haversine */
export function centroidKm(a, b) {
  const R = 6371
  const rad = (d) => (d * Math.PI) / 180
  const dLat = rad(b.lat - a.lat)
  const dLon = rad(b.lon - a.lon)
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

export function weightedCentroid(items) {
  let w = 0, lon = 0, lat = 0
  for (const it of items) {
    w += it.score
    lon += it.lon * it.score
    lat += it.lat * it.score
  }
  return w > 0 ? { lon: lon / w, lat: lat / w } : { lon: NaN, lat: NaN }
}

/** Spearman 秩相关（并列取平均秩） */
export function spearman(xs, ys) {
  if (xs.length !== ys.length || xs.length < 2) throw new Error('Spearman 需要等长且至少两对数值')
  const rank = (arr) => {
    const idx = arr.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0])
    const r = new Array(arr.length)
    let i = 0
    while (i < idx.length) {
      let j = i
      while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++
      const avg = (i + j) / 2 + 1
      for (let k = i; k <= j; k++) r[idx[k][1]] = avg
      i = j + 1
    }
    return r
  }
  const rx = rank(xs)
  const ry = rank(ys)
  const n = xs.length
  let s = 0
  for (let i = 0; i < n; i++) s += (rx[i] - ry[i]) ** 2
  return 1 - (6 * s) / (n * (n * n - 1))
}

export function spearmanById(a, b) {
  if (a.length !== b.length) throw new Error(`逐格秩相关要求同一全集：${a.length} != ${b.length}`)
  const bById = new Map(b.map((x) => [x.id, x]))
  if (bById.size !== b.length) throw new Error('对照组存在重复格 ID')
  const aIds = new Set(a.map((x) => x.id))
  if (aIds.size !== a.length) throw new Error('实验组存在重复格 ID')
  const xs = []
  const ys = []
  for (const x of a) {
    const y = bById.get(x.id)
    if (!y) throw new Error(`对照组缺格 ${x.id}`)
    xs.push(x.score)
    ys.push(y.score)
  }
  return spearman(xs, ys)
}

export function topKStats(a, b, k = 50) {
  const top = (arr) =>
    new Set(
      [...arr]
        .sort((x, y) => y.score - x.score || String(x.id).localeCompare(String(y.id)))
        .slice(0, k)
        .map((it) => it.id)
    )
  const A = top(a)
  const B = top(b)
  let intersection = 0
  for (const id of A) if (B.has(id)) intersection++
  const union = A.size + B.size - intersection
  return {
    intersection,
    jaccard: union > 0 ? intersection / union : 1,
    oneMinusJaccard: union > 0 ? 1 - intersection / union : 0,
    replacementRate: A.size > 0 ? (A.size - intersection) / A.size : 0,
  }
}

export function lisaCluster(zValue, neighborValues) {
  if (neighborValues.length === 0) throw new Error('LISA 聚类需要空间邻接')
  const neighborMean = neighborValues.reduce((a, b) => a + b, 0) / neighborValues.length
  if (zValue > 0) return neighborMean > 0 ? 'HH' : 'HL'
  return neighborMean > 0 ? 'LH' : 'LL'
}
