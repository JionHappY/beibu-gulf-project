import { ENDPOINTS, useApiRequest } from '@/shared'
import { poiService } from '@/services/poiService'
import type { RoutePathParams } from '@/types'
import {
  type PoiSearchItemParsed,
  type RoutePathResponseParsed,
  routePathResponseSchema,
} from '@/types/schemas'

/** 返回契约（显式化，防重构时签名静默漂移） */
interface UseRouteApiReturn {
  /** 名称关键词搜索（选点辅助）：服务端多源点集合并（港口/淹没设施点/小区/POI），limit 1..200；
   *  signal 供调用方卸载/抢占取消（审查 M-6：挂载兜底请求此前不可取消） */
  searchPois: (
    keyword: string,
    limit?: number,
    signal?: AbortSignal
  ) => Promise<PoiSearchItemParsed[]>
  /** 单段同步寻路（时间可达设施逐点计算）：与任务域 route-path 同一端点、同一响应契约 */
  findPath: (params: RoutePathParams, signal?: AbortSignal) => Promise<RoutePathResponseParsed>
}

export function useRouteApi(): UseRouteApiReturn {
  const { apiRequest } = useApiRequest()

  /** 名称关键词搜索（选点辅助）：keyword 空返回兜底列表；limit 服务端钳制 1..200 */
  const searchPois = poiService.searchPois

  /**
   * 单段寻路：时间可达设施对每个候选点调一次。
   * 显式 15s 超时、不重试——生产寻路单次可到秒级；失败按候选点计入 partial，不阻塞整轮。
   */
  function findPath(
    params: RoutePathParams,
    signal?: AbortSignal
  ): Promise<RoutePathResponseParsed> {
    return apiRequest<RoutePathResponseParsed>(ENDPOINTS.route.path, {
      params: {
        fromLng: params.fromLng,
        fromLat: params.fromLat,
        toLng: params.toLng,
        toLat: params.toLat,
        mode: params.mode ?? 'time',
      },
      schema: routePathResponseSchema,
      signal,
      timeoutMs: 15000,
      retry: false,
    })
  }

  return { searchPois, findPath }
}
