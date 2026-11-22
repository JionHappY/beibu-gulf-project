/**
 * business/manifest.ts — 业务注册清单门面。
 *
 * 具体模块声明在 `business/<id>/module.ts`；清单由 `tools/gen-business-manifest.mjs`
 * 扫描目录生成到 `manifest.generated.ts`。本文件只保留路由构造与登出重置，
 * 供 `router/index.ts` 与 `App.vue` 消费；不要在这里直接追加模块。
 */
import type { RouteRecordRaw } from 'vue-router'

import { logger } from '@/shared'

import { businessModules } from './manifest.generated'
import type { BusinessModule } from './module'

export { businessModules }
export type { BusinessModule } from './module'

/** 由清单生成业务路由（meta.engine/title 自动带；component 为 null 的占位模块跳过） */
export function buildBusinessRoutes(): RouteRecordRaw[] {
  return businessModules
    .filter(
      (m): m is BusinessModule & { component: () => Promise<unknown> } => m.component !== null
    )
    .map(
      (m) =>
        ({
          path: m.path,
          name: m.name,
          component: m.component,
          meta: { engine: m.engine, title: m.title },
        }) as RouteRecordRaw
    )
}

/** 登出时批量执行各业务模块声明的登出重置（App.vue 登出重置链调用） */
export function runBusinessLogoutReset(): void {
  for (const m of businessModules) {
    try {
      m.reset()
    } catch (e) {
      // 单个模块失败不得跳过后续模块，也不能吞掉清理缺口
      logger.error('[business/manifest] 登出重置失败', {
        module: m.name,
        error: e instanceof Error ? e.message : String(e),
      })
    }
  }
}
