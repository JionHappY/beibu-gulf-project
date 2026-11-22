import { useSiteSuitabilityStore } from '@/stores'

import { defineBusinessModule } from '../module'

export default defineBusinessModule({
  name: 'SiteSuitability',
  path: '/site-suitability',
  engine: '2d',
  title: '选址分析',
  navLabel: '选址分析',
  navIcon: 'site-suitability',
  order: 10,
  component: () => import('./index').then((m) => m.SiteSuitabilityPage),
  reset: () => useSiteSuitabilityStore().reset(),
})
