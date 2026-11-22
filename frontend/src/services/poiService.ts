import { ENDPOINTS, useApiRequest } from '@/shared'
import type { PoiSearchItemParsed } from '@/types/schemas'
import { poiSearchResponseSchema } from '@/types/schemas'

/**
 * /route/pois 的唯一前端取数口。
 *
 * 选址页（挂载时批量取地名锚点）与航线选点（关键词搜索）消费同一端点，
 * 此前各自拼 params/schema，改默认 limit 或错误处理时会漏一边。
 * 两处只传关键词、limit 与取消信号，端点与会话细节留在这里。
 */
export const poiService = {
  async searchPois(
    keyword: string,
    limit = 50,
    signal?: AbortSignal
  ): Promise<PoiSearchItemParsed[]> {
    const { apiRequest } = useApiRequest()
    return apiRequest<PoiSearchItemParsed[]>(ENDPOINTS.route.pois, {
      params: { keyword: keyword || undefined, limit },
      schema: poiSearchResponseSchema,
      signal,
    })
  },
}
