// 本文件由 tools/gen-business-manifest.mjs 生成，勿手改。
// 新增/删除模块请改 frontend/src/business/<id>/module.ts，然后运行 npm run gen:business。
import floodAnalysis from './flood-analysis/module'
import forecast from './forecast/module'
import type { BusinessModule } from './module'
import routeAnalysis from './route-analysis/module'
import siteSuitability from './site-suitability/module'

export const businessModules: BusinessModule[] = [
  floodAnalysis,
  forecast,
  routeAnalysis,
  siteSuitability,
].sort((a, b) => a.order - b.order)
