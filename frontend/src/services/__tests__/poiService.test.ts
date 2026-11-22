import { describe, expect, it, vi } from 'vitest'

const { apiRequest } = vi.hoisted(() => ({ apiRequest: vi.fn() }))

vi.mock('@/shared', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/shared')>()
  return { ...actual, useApiRequest: () => ({ apiRequest }) }
})

import { poiService } from '../poiService'

describe('poiService.searchPois', () => {
  it('两个业务共用同一端点、schema 与参数口径', async () => {
    apiRequest.mockResolvedValueOnce([])
    const ac = new AbortController()

    await expect(poiService.searchPois('港口', 200, ac.signal)).resolves.toEqual([])

    expect(apiRequest).toHaveBeenCalledWith(
      '/route/pois',
      expect.objectContaining({
        params: { keyword: '港口', limit: 200 },
        signal: ac.signal,
      })
    )
  })

  it('空关键词不发送 keyword 参数', async () => {
    apiRequest.mockResolvedValueOnce([])

    await poiService.searchPois('')

    expect(apiRequest).toHaveBeenCalledWith(
      '/route/pois',
      expect.objectContaining({ params: { keyword: undefined, limit: 50 } })
    )
  })
})
