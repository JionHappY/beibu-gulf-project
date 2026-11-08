/**
 * 业务图层管理器（BLM）的类型元数据：data 保持 unknown 由 adapter 按业务契约收窄；
 * LayerType 与 LAYER_ADAPTERS 注册表 key 对齐。
 */

/** 业务图层类型，对应 LAYER_ADAPTERS 注册表 key（改这里 = 改图层能力清单） */
export type LayerType =
  | 'heatmap'
  | 'geojson'
  | 'points'
  | 'polygon'
  | 'waterSurface'
  | 'geotiff'
  | '3dtiles'
  | 'imageOverlay'
  | 'terrain'

/** 图层组规格：多个图层共用面板上的**一个**开关（层级可分、控制合一）。
 * 成员必须是有 layerType 的业务图层（base 类互斥单选不可入组）。 */
export interface LayerGroupSpec {
  key: string
  label: string
  memberKeys: string[]
}

/**
 * 图层控制面板的入参契约（`LayerControlPanel` 与二级控制台槽位共用同一份）。
 *
 * why 抽到 types 里：槽位只做透传，却手抄了完全相同的三字段接口；面板改一个 prop
 * 名，槽位不跟着改就静默丢 Prop（Vue 只告警不报错）。这里是**唯一**定义点。
 */
export interface LayerPanelProps {
  /** 图层显示顺序（由业务页注入，core 不硬编码业务 key） */
  layerOrder?: string[]
  /** 图层组（一钮控多层的合并行，渲染在单层行之后） */
  layerGroups?: LayerGroupSpec[]
  /** 从面板隐藏的 key（组内成员/自动管理层；隐藏≠删除，BLM 条目仍在） */
  excludeKeys?: string[]
}

/** 水面图层数据载荷（3D Only，waterSurface adapter 入参，业务层构造 payload 时复用） */
export interface WaterSurfaceData {
  /** 水面边界多边形坐标环（[lng, lat][]） */
  coordinates: [number, number][]
  /** 水面高程（米） */
  height: number
}

/** 3D Tiles 图层数据载荷（3D Only，3dtiles adapter 入参） */
export interface Tiles3DData {
  /** tileset.json 地址（同源路径，如 /static/pinglu/tiles/tileset.json） */
  url: string
  /**
   * 瓦片集最大屏误差（像素）：越小越清晰、加载越多。
   * 缺省交给 Cesium 默认值 16；大场景可调到 32 换取更少瓦片。
   */
  maximumScreenSpaceError?: number
}
