import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  ARTIFACTS_DIR,
  MAIN_REPO,
  centroidKm,
  fetchUniverse,
  loadScoring,
  withDb,
} from './lib.mjs'

const { cellScore } = loadScoring()
const { rows, kdeP99, weights } = await withDb(fetchUniverse)
const detail = await withDb(async (pool) => {
  const { rows: result } = await pool.query(
    `WITH flood8 AS (
       SELECT ST_Union(ST_MakeValid(geom)) AS g FROM flood_levels WHERE level = 8.0 AND geom IS NOT NULL
     )
     SELECT id, ST_AsGeoJSON(ST_Transform(c.geom, 4326)) AS geometry,
            COALESCE(ST_Intersects(c.geom, flood8.g), false) AS flood8
       FROM suitability_cells c LEFT JOIN flood8 ON TRUE
      WHERE land_frac >= 0.5 AND land_frac <= 0.99 AND dist_port_m <= 50000
      ORDER BY id`
  )
  return result
})
const detailById = new Map(detail.map((r) => [Number(r.id), r]))

const basemap = await withDb(async (pool) => {
  const specs = [
    {
      layer: 'admin_boundary',
      sql: `SELECT ST_AsGeoJSON(ST_SimplifyPreserveTopology(geom, 0.0002)) AS geometry
            FROM admin_boundary
            WHERE geom && ST_MakeEnvelope(107.4, 20.8, 109.8, 22.5, 4326)`,
    },
    {
      layer: 'roads',
      sql: `SELECT ST_AsGeoJSON(ST_SimplifyPreserveTopology(ST_Transform(geom, 4326), 0.0002)) AS geometry
            FROM roads
            WHERE geom && ST_Transform(ST_MakeEnvelope(107.4, 20.8, 109.8, 22.5, 4326), 4490)`,
    },
    {
      layer: 'railways',
      sql: `SELECT ST_AsGeoJSON(ST_SimplifyPreserveTopology(ST_Transform(geom, 4326), 0.0002)) AS geometry
            FROM railways
            WHERE geom && ST_Transform(ST_MakeEnvelope(107.4, 20.8, 109.8, 22.5, 4326), 4490)`,
    },
    {
      layer: 'canal',
      sql: `SELECT ST_AsGeoJSON(ST_SimplifyPreserveTopology(ST_Transform(geom, 4326), 0.0002)) AS geometry
            FROM canal
            WHERE geom && ST_Transform(ST_MakeEnvelope(107.4, 20.8, 109.8, 22.5, 4326), 4490)`,
    },
  ]
  const features = []
  for (const spec of specs) {
    const { rows: result } = await pool.query(spec.sql)
    for (const row of result) {
      if (!row.geometry) continue
      features.push({ type: 'Feature', geometry: JSON.parse(row.geometry), properties: { layer: spec.layer } })
    }
  }
  return features
})

const cargo = JSON.parse(readFileSync(join(MAIN_REPO, 'backend/data/forecast/cargo.json'), 'utf8'))
const ports = Object.entries(cargo.data).map(([id, p]) => {
  const f = p.spatial.features[0]
  return { id, name: f.properties.portName, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] }
})
const lisaById = new Map(
  readFileSync(join(ARTIFACTS_DIR, 'lisa.csv'), 'utf8')
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((line) => {
      const [id, , , , , , cluster] = line.split(',')
      return [Number(id), cluster]
    })
)

const cells = rows.map((r) => {
  const id = Number(r.id)
  const d = detailById.get(id)
  if (!d) throw new Error(`格 ${id} 缺几何或8m淹没对照`)
  const base = {
    id,
    meanElevM: r.mean_elev_m,
    meanSlopeDeg: r.mean_slope_deg,
    landClass: r.land_class,
    distPortM: r.dist_port_m,
    distRoadM: r.dist_road_m,
    kdeMass: r.kde_mass,
  }
  const s5 = cellScore({ ...base, floodExposed: r.flood_exposed === true }, weights, kdeP99)
  const s8 = cellScore({ ...base, floodExposed: d.flood8 === true }, weights, kdeP99)
  return {
    id,
    lon: r.lon,
    lat: r.lat,
    geometry: JSON.parse(d.geometry),
    score5: s5.score,
    score8: s8.score,
    sub5: s5.sub,
    lisa: lisaById.get(id) ?? 'NS',
  }
})

const byScore = [...cells].sort((a, b) => a.score5 - b.score5 || a.id - b.id)
byScore.forEach((c, i) => {
  c.class5 = Math.min(5, Math.floor((i * 5) / cells.length) + 1)
})
const high20Count = Math.round(cells.length * 0.2)
const high5 = new Set([...cells].sort((a, b) => b.score5 - a.score5 || a.id - b.id).slice(0, high20Count).map((c) => c.id))
const high8 = new Set([...cells].sort((a, b) => b.score8 - a.score8 || a.id - b.id).slice(0, high20Count).map((c) => c.id))
const top50_5 = new Set([...cells].sort((a, b) => b.score5 - a.score5 || a.id - b.id).slice(0, 50).map((c) => c.id))
const top50_8 = new Set([...cells].sort((a, b) => b.score8 - a.score8 || a.id - b.id).slice(0, 50).map((c) => c.id))

for (const c of cells) {
  c.high20_5 = high5.has(c.id)
  c.high20_8 = high8.has(c.id)
  c.top50_5 = top50_5.has(c.id)
  c.top50_8 = top50_8.has(c.id)
}

function nearestPort(c) {
  return [...ports].sort((a, b) => centroidKm(c, a) - centroidKm(c, b))[0]
}
function directionName(c, p) {
  const ns = c.lat >= p.lat ? '北' : '南'
  const ew = c.lon >= p.lon ? '东' : '西'
  return `${ns}${ew}侧`
}

const hh = cells.filter((c) => c.lisa === 'HH')
const parent = new Map(hh.map((c) => [c.id, c.id]))
function find(id) {
  let root = id
  while (parent.get(root) !== root) root = parent.get(root)
  while (parent.get(id) !== id) {
    const next = parent.get(id)
    parent.set(id, root)
    id = next
  }
  return root
}
for (let i = 0; i < hh.length; i++) {
  for (let j = i + 1; j < hh.length; j++) {
    if (centroidKm(hh[i], hh[j]) <= 0.75) {
      const a = find(hh[i].id)
      const b = find(hh[j].id)
      if (a !== b) parent.set(b, a)
    }
  }
}
const components = new Map()
for (const c of hh) {
  const root = find(c.id)
  if (!components.has(root)) components.set(root, [])
  components.get(root).push(c)
}

const contributionLabels = {
  inundation: '浸没安全',
  terrain: '地形施工',
  land: '土地适宜',
  access: '交通可达',
  demand: '需求引力',
}
const rawClusters = [...components.values()].map((items) => {
  items.sort((a, b) => a.id - b.id)
  const lon = items.reduce((a, c) => a + c.lon * c.score5, 0) / items.reduce((a, c) => a + c.score5, 0)
  const lat = items.reduce((a, c) => a + c.lat * c.score5, 0) / items.reduce((a, c) => a + c.score5, 0)
  const p = nearestPort({ lon, lat })
  const contributions = Object.fromEntries(
    Object.keys(contributionLabels).map((k) => [
      k,
      items.reduce((a, c) => a + weights[k] * c.sub5[k], 0) / items.length,
    ])
  )
  const dominant = Object.entries(contributions).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => contributionLabels[k])
  return {
    cellIds: items.map((c) => c.id),
    cellCount: items.length,
    nominalGridAreaKm2: +(items.length * 0.2304).toFixed(4),
    lon,
    lat,
    portId: p.id,
    portName: p.name,
    direction: directionName({ lon, lat }, p),
    meanScore5: +(items.reduce((a, c) => a + c.score5, 0) / items.length).toFixed(4),
    meanScore8: +(items.reduce((a, c) => a + c.score8, 0) / items.length).toFixed(4),
    high20RetainedAt8m: items.filter((c) => c.high20_5 && c.high20_8).length,
    high20At5m: items.filter((c) => c.high20_5).length,
    dominantContributions: dominant,
  }
})
rawClusters.sort((a, b) => b.cellCount - a.cellCount || a.lon - b.lon)
const labelCounters = new Map()
const clusters = rawClusters.map((c, i) => {
  const baseLabel = `${c.portName}域${c.direction}`
  const count = (labelCounters.get(baseLabel) ?? 0) + 1
  labelCounters.set(baseLabel, count)
  return { clusterId: `C${String(i + 1).padStart(2, '0')}`, label: `${baseLabel}${count > 1 ? `（${count}）` : ''}`, ...c }
})
const clusterByCell = new Map(clusters.flatMap((c) => c.cellIds.map((id) => [id, c.clusterId])))

mkdirSync(ARTIFACTS_DIR, { recursive: true })
writeFileSync(
  join(ARTIFACTS_DIR, 'spatial-cells.geojson'),
  JSON.stringify({
    type: 'FeatureCollection',
    features: cells.map((c) => ({
      type: 'Feature',
      id: c.id,
      geometry: c.geometry,
      properties: {
        id: c.id,
        score5: c.score5,
        score8: c.score8,
        class5: c.class5,
        high20_5: c.high20_5,
        high20_8: c.high20_8,
        top50_5: c.top50_5,
        top50_8: c.top50_8,
        lisa: c.lisa,
        clusterId: clusterByCell.get(c.id) ?? null,
      },
    })),
  })
)
writeFileSync(join(ARTIFACTS_DIR, 'spatial-clusters.json'), JSON.stringify({ naming: '港域+相对方位的描述性命名，非官方地名', adjacencyKm: 0.75, clusters }, null, 2))
writeFileSync(
  join(ARTIFACTS_DIR, 'spatial-clusters.csv'),
  ['clusterId,label,cellCount,nominalGridAreaKm2,lon,lat,meanScore5,meanScore8,high20At5m,high20RetainedAt8m,dominantContributions']
    .concat(clusters.map((c) => [c.clusterId, c.label, c.cellCount, c.nominalGridAreaKm2, c.lon, c.lat, c.meanScore5, c.meanScore8, c.high20At5m, c.high20RetainedAt8m, c.dominantContributions.join('+')].join(',')))
    .join('\n')
)
writeFileSync(
  join(ARTIFACTS_DIR, 'ports.json'),
  JSON.stringify(ports, null, 2)
)
writeFileSync(
  join(ARTIFACTS_DIR, 'spatial-basemap.geojson'),
  JSON.stringify({ type: 'FeatureCollection', features: basemap })
)
console.log(`格网=${cells.length} LISA-HH=${hh.length} 连通集聚区=${clusters.length} 底图要素=${basemap.length}`)
for (const c of clusters.filter((x) => x.cellCount >= 3).slice(0, 12)) {
  console.log(`${c.clusterId} ${c.label}: ${c.cellCount}格 ${c.nominalGridAreaKm2}km² score5=${c.meanScore5} score8=${c.meanScore8} 主导=${c.dominantContributions.join('/')}`)
}
