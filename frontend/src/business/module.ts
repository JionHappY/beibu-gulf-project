import type { IconName } from '@/shared'

/**
 * 业务模块契约。
 *
 * 每个 `business/<id>/module.ts` 默认导出一个本对象；清单由
 * `tools/gen-business-manifest.mjs` 扫描目录生成，路由/导航/登出重置都从这里派生。
 * 本文件只定义形状，不引入运行时行为。
 */
export interface BusinessModule {
  /** 唯一标识（即路由 name） */
  name: string
  /** 路由路径 */
  path: string
  /** 地图引擎（路由 meta.engine，驱动 2D/3D 切换） */
  engine: '2d' | '3d'
  /** 路由标题（meta.title，页面标题/面板标题） */
  title: string
  /** 底部导航显示名 */
  navLabel: string
  /** 底部导航图标（@/shared 图标名表中的登记名，由 AppIcon 渲染内联 SVG） */
  navIcon: IconName
  /** 底部导航顺序（升序；重复值由模块契约测试报错） */
  order: number
  /** 路由懒加载组件；null = 模块未实现（仅占位导航，不注册路由） */
  component: (() => Promise<unknown>) | null
  /** 登出时执行的业务状态重置（已实现模块必填；无状态模块也显式写 no-op） */
  reset: () => void
}

/** 仅用于类型收窄的恒等函数；不改变对象，也不注册任何东西。 */
export function defineBusinessModule<T extends BusinessModule>(module: T): T {
  return module
}
