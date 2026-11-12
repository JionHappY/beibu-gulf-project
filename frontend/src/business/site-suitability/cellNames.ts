/**
 * 候选格取「附近地名 + 方位」的可读名字。
 *
 * 为什么需要：格网 id（格 #442372）对用户没有任何空间含义，看不出在哪。
 * 做法是拿最近的**具名地点**（港口/堆场/物流园…，来自 /route/pois）当锚点，
 * 按候选格相对锚点的八向方位拼成「XX东块 / XX西南块」；同一锚点同方位撞名时
 * 追加「一号/二号」。
 *
 * 为什么不在后端做：这是一层纯展示命名，不参与选址计算，也不需要入库；
 * 放前端能随地名数据变化即时重算，且不必新增接口/契约。
 */

/** 具名地点（/route/pois 的最小投影） */
export interface NamedPlace {
  name: string
  lng: number
  lat: number
}

/** 只需坐标的候选格 */
export interface CellPoint {
  lng: number
  lat: number
}

/** 八向方位，按正北起顺时针 */
const DIRECTIONS = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'] as const
/** 中文序号（撞名时追加） */
const ORDINALS = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'] as const

const EARTH_RADIUS_KM = 6371

function toRad(deg: number): number {
  return (deg * Math.PI) / 180
}

/** 球面距离（km）：只用于「找最近锚点」，几十公里量级足够，不必上测地线 */
export function distanceKm(a: CellPoint, b: CellPoint): number {
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const lat1 = toRad(a.lat)
  const lat2 = toRad(b.lat)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)))
}

/**
 * 相对锚点的八向方位：以正北为 0°、顺时针。
 * 经度差要乘 cos(lat) 换算成同一尺度，否则高纬度会整体偏东。
 */
export function directionOf(origin: CellPoint, target: CellPoint): string {
  const dLng = (target.lng - origin.lng) * Math.cos(toRad(origin.lat))
  const dLat = target.lat - origin.lat
  const bearing = (Math.atan2(dLng, dLat) * 180) / Math.PI
  const index = Math.round(((bearing + 360) % 360) / 45) % 8
  return DIRECTIONS[index]
}

/**
 * 生成候选格名字，返回与入参同序的数组。
 * 无锚点数据时退回空字符串（调用方保留原始标识，不编造地名）。
 */
export function cellNames(cells: CellPoint[], places: NamedPlace[]): string[] {
  if (places.length === 0) return cells.map(() => '')
  const used = new Map<string, number>()
  return cells.map((cell) => {
    let best = places[0]
    let bestKm = Number.POSITIVE_INFINITY
    for (const p of places) {
      const km = distanceKm(cell, p)
      if (km < bestKm) {
        bestKm = km
        best = p
      }
    }
    const base = `${best.name}${directionOf(best, cell)}块`
    const seq = (used.get(base) ?? 0) + 1
    used.set(base, seq)
    return seq === 1 ? base : `${base}${ORDINALS[seq - 1] ?? seq}号`
  })
}
