import { useFloodStore } from '@/stores'

import { defineBusinessModule } from '../module'

export default defineBusinessModule({
  name: 'FloodAnalysis',
  path: '/flood-analysis',
  engine: '3d',
  title: '浸没分析',
  navLabel: '浸没分析',
  navIcon: 'flood',
  order: 30,
  component: () => import('./index').then((m) => m.FloodAnalysisPage),
  reset: () => useFloodStore().clearState(),
})
