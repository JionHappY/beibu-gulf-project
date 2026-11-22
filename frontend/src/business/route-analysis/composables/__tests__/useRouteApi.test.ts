import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ErrorCode } from '@/shared'

// 部分 mock @/shared: 保留真实 useApiRequest,替换副作用函数
vi.mock('@/shared', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/shared')>()
  return {
    ...actual,
    handleAuthError: vi.fn(),
    showError: vi.fn(),
  }
})

import { useRouteApi } from '../useRouteApi'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

describe('useRouteApi — searchPois 取消语义（审查 M-6 回归）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.stubGlobal('fetch', mockFetch)
  })

  it('findPath 复用 /route/path，默认 time，并透传外部 signal', async () => {
    mockFetch.mockResolvedValueOnce({
      status: 200,
      ok: true,
      text: async () =>
        JSON.stringify({
          code: 200,
          data: {
            found: true,
            mode: 'time',
            distanceM: 9000,
            durationMin: 12,
            snapDistanceM: { from: 0, to: 0 },
            edgeCount: 4,
            coordinates: [
              [108.5, 21.5],
              [108.6, 21.5],
            ],
          },
        }),
    })
    const ac = new AbortController()
    const { findPath } = useRouteApi()
    const result = await findPath(
      { fromLng: 108.5, fromLat: 21.5, toLng: 108.6, toLat: 21.5 },
      ac.signal
    )

    expect(result).toMatchObject({ found: true, durationMin: 12 })
    const [url, init] = mockFetch.mock.calls[0] as [string, RequestInit]
    const params = new URL(url, 'http://localhost').searchParams
    expect(params.get('fromLng')).toBe('108.5')
    expect(params.get('toLat')).toBe('21.5')
    expect(params.get('mode')).toBe('time')
    expect(init.signal).toBeDefined()
  })

  it('searchPois 透传 signal：卸载/抢占可中止兜底 POI 请求', async () => {
    let capturedSignal: AbortSignal | null | undefined
    mockFetch.mockImplementationOnce(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          capturedSignal = init.signal
          init.signal?.addEventListener('abort', () =>
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))
          )
        })
    )
    const ac = new AbortController()
    const { searchPois } = useRouteApi()
    const pending = searchPois('', 30, ac.signal)

    ac.abort()
    await expect(pending).rejects.toMatchObject({ code: ErrorCode.REQUEST_FAILED })
    expect(capturedSignal?.aborted).toBe(true)
  })
})
