import { defineBusinessModule } from '../module'

export default defineBusinessModule({
  name: 'RouteAnalysis',
  path: '/route-analysis',
  engine: '3d',
  title: '航线分析',
  navLabel: '航线分析',
  navIcon: 'route',
  order: 40,
  component: () => import('./index').then((m) => m.RouteAnalysisPage),
  // 页面状态为本地 ref（起终点/结果），无持久 store；登出时路由保留、图层由页面清理，
  // reset 声明为 no-op 以维持“已实现模块必须声明 reset”的契约不变量。
  reset: () => {},
})
