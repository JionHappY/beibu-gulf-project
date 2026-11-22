import './style.css'
// Element Plus 暗色主题变量（html.dark 钩子由 useTheme 同步切换；按需引入组件不含 dark 变量）
import 'element-plus/theme-chalk/dark/css-vars.css'
// EP 变量 → GCS token 映射（须在 EP dark css-vars 之后加载，见文件头注释）
import './assets/element-plus-overrides.css'
import { createPinia } from 'pinia'
import type { ComponentPublicInstance } from 'vue'
import { createApp } from 'vue'

import { preloadCesium } from '@/core'
import {
  captureError,
  initErrorReporting,
  initPerfReporter,
  logger,
  notifyUnhandledRejection,
  perfReportError,
  useTheme,
} from '@/shared'

import App from './App.vue'
import router from './router'

/** 启动时校验关键环境变量：必需项缺失报错，非必需项缺失告警不阻断 */
function validateEnv(): void {
  const warnings: string[] = []
  const errors: string[] = []

  // 必需：天地图 KEY，缺失则底图无法加载
  if (!import.meta.env.VITE_TIANDITU_KEY) {
    errors.push('VITE_TIANDITU_KEY 缺失：地图底图无法加载，请在 .env 文件中配置')
  }

  // 非必需：后端基址（有 fallback '/nest-api'）。D1a 收口后为单前缀，原 VITE_API_BASE 已退役。
  if (!import.meta.env.VITE_NEST_API_BASE) {
    warnings.push('VITE_NEST_API_BASE 未配置，使用默认值 /nest-api')
  }

  warnings.forEach((msg: string) => logger.warn(`[env] ${msg}`))
  errors.forEach((msg: string) => logger.error(`[env] ${msg}`))
}

validateEnv()

// z037：3D 直链首屏不做「首帧后错峰」——首屏本身就是 3D 页时，Cesium（5.8 MB）的下载
// 必须从启动即与路由 chunk 并行，而不是等壳首帧画完才起步（实测后者把 /flood-analysis
// 直链压到 A-6 预算 5000 ms 的边缘：4535/4535/4536 ms）。判据取自路由表 meta.engine
// （单一来源 = business/<id>/module.ts，经 manifest.generated.ts 派生），不写死路径清单；2D 直链不受影响，仍走
// App.vue 的 warmupAfterFirstFrame 空闲预热（不与首屏抢带宽）。
if (router.resolve(window.location.pathname).meta?.engine === '3d') {
  preloadCesium()
}

// 尽早挂载性能观察者，捕获 FCP/LCP/TTI/longtask。
// 开关口径（2026-10-12 修，原注释「dev-only，不进生产包」失实）：
// **dev 恒开；生产仅当显式注入 VITE_PERF_ENABLED=true 才开**——`perfReporter.ts` 的
// `resolvePerfEnabled(IS_DEV, flag)` 即此口径，且该文件头部已点名本条注释自相矛盾。
initPerfReporter()

// 错误上报（z021）：仅当 VITE_SENTRY_DSN 配置时初始化；未配置为 no-op，本地/CI 零影响
void initErrorReporting()

// 2026-09-10（阶段 4）：floodAdapter 的 fetch/calculate 双模式已收敛为单模式
//（algorithm-service 退役，能力由 Nest+PostGIS 覆盖），VITE_DATA_SOURCE 环境变量
// 与 setDataSource 初始化一并移除。

const app = createApp(App)

app.use(createPinia())
app.use(router)

// 主题初始化（mount 前应用 data-theme，避免首帧闪白/闪黑）
useTheme().initTheme()

/**
 * 顶层兜底的公共收口：日志 → 性能计数 → 上报，三处（Vue / window.onerror /
 * unhandledrejection）必须同一条链路。原先各写三行，任一处置漏掉 `perfReportError`
 * 都不会有人发现（面板上看不出「少了一种错误源」）。
 *
 * `tag` 与 `ctx` 由调用方给，**刻意不统一成同一字面量**——`captureError` 的
 * `source` 与日志 tag 是排障时定位「谁抓到的」的唯一线索。
 */
function reportTopLevel(
  kind: 'vue' | 'script' | 'promise',
  tag: string,
  logPayload: unknown,
  err: unknown,
  ctx: Record<string, unknown>
): void {
  logger.error(tag, logPayload)
  perfReportError(kind)
  captureError(err, ctx)
}

// 全局错误处理，给用户反馈
app.config.errorHandler = (
  err: unknown,
  instance: ComponentPublicInstance | null,
  info: string
): void => {
  // 单条日志带全量上下文：原实现连打两条（'[Global Error]' + '错误详情:'），
  // 第二条注释自称「生产显示友好提示」但代码未门控 ⇒ 生产同样重复打印。D21 批 3 合并。
  reportTopLevel('vue', '[Global Error]', { err, instance, info }, err, {
    source: 'vue.errorHandler',
    info,
  })
}

// 窗口级兜底——捕获未被 Vue errorHandler 覆盖的错误
window.onerror = (message, source, lineno, colno, error) => {
  reportTopLevel(
    'script',
    '[window.onerror]',
    { message, source, lineno, colno, error },
    error ?? new Error(String(message)),
    { source: 'window.onerror', sourceUrl: source, lineno, colno }
  )
}
window.onunhandledrejection = (event: PromiseRejectionEvent) => {
  reportTopLevel('promise', '[unhandledrejection]', event.reason, event.reason, {
    source: 'window.onunhandledrejection',
  })
  // 日志/计数/上报之外必须有用户出口：否则页面静默失效，用户只看到“点了没反应”
  notifyUnhandledRejection(event.reason)
}
// 资源加载错误（script/link/img 不冒泡到 window.onerror）——
// 捕获 Cesium.js / 天地图瓦片 / JS chunk 加载失败，统一 trace（本地日志 + perf 计数，
// 不上报 Sentry：瓦片失败是高频事件，上报会淹没真错误；上报口径见 errorReporting.ts）
window.addEventListener(
  'error',
  (event) => {
    const target = event.target as HTMLElement | null
    if (
      target &&
      (target.tagName === 'SCRIPT' || target.tagName === 'LINK' || target.tagName === 'IMG')
    ) {
      logger.error('[resource error]', {
        tag: target.tagName,
        src:
          (target as HTMLScriptElement | HTMLImageElement).src || (target as HTMLLinkElement).href,
      })
      perfReportError('resource')
    }
  },
  true
)

app.mount('#app')
