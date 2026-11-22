import { useForecastStore } from '@/stores'

import { defineBusinessModule } from '../module'

export default defineBusinessModule({
  name: 'Forecast',
  path: '/forecast',
  engine: '2d',
  title: '预测分析',
  navLabel: '预测分析',
  navIcon: 'forecast',
  order: 20,
  component: () => import('./index').then((m) => m.ForecastPage),
  // 登出须清快照：reset() 刻意不清快照（保卸载重置链路），clearState 兜底清登出前旧会话
  reset: () => {
    useForecastStore().reset()
    useForecastStore().clearState()
  },
})
