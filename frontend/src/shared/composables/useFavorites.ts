/**
 * useFavorites - 全局收藏状态单例（module 级，与 useAuth/useTheme 同模式）
 * 唯一事实源：后端 /api/favorites（用户数据，登录态绑定）；同用户下 itemType + itemId 全局唯一。
 * 登录后自动拉取；登出清空；未登录期的收藏意图（pendingFavorite）在登录成功后自动补完——
 * 用户点收藏 → 登录 → 无需再点一次。
 */
import type { Ref } from 'vue'
import { ref, watch } from 'vue'

import { ENDPOINTS } from '@/shared/constants'
import type { FavoriteAddInput, FavoriteItem, FavoriteItemType } from '@/types'
import {
  favoriteAddResponseSchema,
  favoriteRemoveResponseSchema,
  favoritesArraySchema,
} from '@/types/schemas'

import { showError } from '../utils/errorHandler'
import { showModal, showToast } from '../utils/gcsFeedback'

import { useApiRequest } from './useApiRequest'
import { isAuthRestoreDone, useAuth } from './useAuth'

const favorites = ref<FavoriteItem[]>([])

/**
 * 账号代次：登录账号变化即自增。收藏请求都是账号私有数据，旧账号的迟到响应
 * 不能写进新账号的全局数组，写回前必须比对发起时的代次与用户 id。
 */
let accountGeneration = 0
let accountUserId: string | null = null
/** 当前代次下所有收藏请求共用的取消信号；账号变化时整体中止 */
let accountAbort = new AbortController()
let fetchInFlight = false
/** 在途期间又有登录态变化：置脏，本次结束后补拉一次（在途置脏重放） */
let fetchDirty = false
/** 拉取序号：旧请求的 finally 不得清掉新请求的在途标记 */
let fetchSeq = 0
/** 未登录时的收藏意图：登录成功后自动补完 */
let pendingFavorite: FavoriteAddInput | null = null

const { apiRequest } = useApiRequest()
const { user, token } = useAuth()

/** 发起收藏请求时的账号上下文；未登录返回 null */
function currentAccount(): { generation: number; userId: string } | null {
  const userId = user.value?.id
  return userId ? { generation: accountGeneration, userId } : null
}

function isCurrentAccount(context: { generation: number; userId: string }): boolean {
  return context.generation === accountGeneration && user.value?.id === context.userId
}

/** 返回契约（对齐 显式化，防签名静默漂移） */
interface UseFavoritesReturn {
  favorites: Readonly<Ref<FavoriteItem[]>>
  isFavorite: (itemType: FavoriteItemType, itemId: string) => boolean
  addFavorite: (input: FavoriteAddInput) => Promise<{ existed: boolean }>
  removeFavorite: (itemType: FavoriteItemType, itemId: string) => Promise<boolean>
  promptLoginForFavorite: (input: FavoriteAddInput) => void
}

async function fetchFavorites(
  context: { generation: number; userId: string },
  signal: AbortSignal
): Promise<void> {
  const items = await apiRequest<FavoriteItem[]>(ENDPOINTS.favorites.root, {
    schema: favoritesArraySchema,
    signal,
  })
  if (isCurrentAccount(context)) {
    favorites.value = items
  }
}

/** 拉取收藏（含在途合并与错误分级）：在途时置脏不丢事件，结束后补拉一次 */
async function loadFavorites(): Promise<void> {
  if (fetchInFlight) {
    fetchDirty = true
    return
  }
  const context = currentAccount()
  if (!context) return

  fetchInFlight = true
  const seq = ++fetchSeq
  const signal = accountAbort.signal
  try {
    await fetchFavorites(context, signal)
  } catch (error) {
    // 账号已切换/代次已失效：旧账号的失败不再提示，也不触碰新账号状态
    if (signal.aborted || !isCurrentAccount(context)) return
    if (!isAuthRestoreDone()) {
      // 恢复期（/auth/me 未完成）：stale localStorage user 的 401 可能随后被 restore
      // 清场，此刻提示多为误报 → 静默；恢复成功路径 user 会重新赋值，本 watch 自动重拉
      if (import.meta.env.DEV) {
        // eslint-disable-next-line no-console -- DEV 门控诊断（logger.debug 级别语义不同）
        console.debug('[useFavorites] 恢复期拉取收藏失败（静默，待恢复后重判）:', error)
      }
    } else {
      // 恢复完成后仍失败：显式可见（原实现一律静默 → 收藏面板空白且无解释，审查 L-3）
      showError(error, { fallback: '收藏列表加载失败，请稍后重试' })
    }
  } finally {
    // 只有最新一次拉取能清在途标记；旧请求的 finally 不得打断新账号的请求
    if (seq === fetchSeq) {
      fetchInFlight = false
      if (fetchDirty) {
        fetchDirty = false
        void loadFavorites()
      }
    }
  }
}

/** 补完未登录期的收藏意图：须在 loadFavorites 之后（先拉后补）；成功清意图，失败回滚待下次登录重试 */
async function flushPendingFavorite(): Promise<void> {
  if (!pendingFavorite) return
  const context = currentAccount()
  if (!context) return
  const input = pendingFavorite
  pendingFavorite = null
  try {
    const { existed } = await commitFavorite(input)
    if (isCurrentAccount(context)) {
      showToast(existed ? '已在收藏中' : `已收藏：${input.name}`, 'success')
    }
  } catch (error) {
    // 账号已切换：输入和错误提示都属于旧账号，丢弃而不是回滚到新账号
    if (!isCurrentAccount(context)) return
    pendingFavorite = input
    // 走 showError 区分真实成因（服务器无响应 ≠ 笼统失败），与收藏面板同口径
    showError(error, { fallback: '收藏失败，请稍后重试' })
  }
}

/** 登录态驱动：登录 → 拉取 + 补完未登录期的收藏意图；登出 → 清空。
 *  源含 token：restore 以「保留临时登录态」收场时（后端不可达 ≠ 未登录）user 不变，
 *  仅 token 置位 —— 监听 token 空→非空让该路径也能触发重拉（恢复期分级） */
watch(
  [user, token],
  async ([u]) => {
    const nextUserId = u?.id ?? null
    if (nextUserId !== accountUserId) {
      accountUserId = nextUserId
      accountGeneration += 1
      // 旧账号所有在途请求（GET/POST/DELETE）一起作废，避免它们回写新账号数组
      accountAbort.abort()
      accountAbort = new AbortController()
      fetchInFlight = false
      fetchDirty = false
    }
    if (!u) {
      favorites.value = []
      // 1004-06：登出必须同时丢弃未登录期的收藏意图——否则跨账号登录时会把上一账号
      // 的收藏意图补到新账号名下（pendingFavorite 是模块级单例，登出不清即跨会话残留）
      pendingFavorite = null
      return
    }
    const context = currentAccount()
    if (!context) return
    await loadFavorites()
    if (!isCurrentAccount(context)) return
    await flushPendingFavorite()
  },
  { immediate: true }
)

async function commitFavorite(input: FavoriteAddInput): Promise<{ existed: boolean }> {
  const context = currentAccount()
  if (!context) throw new Error('请先登录')
  const res = await apiRequest<{ favorite: FavoriteItem; existed: boolean }>(
    ENDPOINTS.favorites.root,
    {
      method: 'POST',
      body: JSON.stringify(input),
      schema: favoriteAddResponseSchema,
      signal: accountAbort.signal,
    }
  )
  // 本地态同步：已存在不重复插入（幂等）；账号已切换则不写入新账号数组
  if (
    isCurrentAccount(context) &&
    !favorites.value.some((f) => f.itemType === input.itemType && f.itemId === input.itemId)
  ) {
    favorites.value = [res.favorite, ...favorites.value]
  }
  return { existed: res.existed }
}

export function useFavorites(): UseFavoritesReturn {
  function isFavorite(itemType: FavoriteItemType, itemId: string): boolean {
    return favorites.value.some((f) => f.itemType === itemType && f.itemId === itemId)
  }

  async function addFavorite(input: FavoriteAddInput): Promise<{ existed: boolean }> {
    if (!user.value) {
      throw new Error('请先登录')
    }
    return commitFavorite(input)
  }

  async function removeFavorite(itemType: FavoriteItemType, itemId: string): Promise<boolean> {
    const context = currentAccount()
    if (!context) {
      throw new Error('请先登录')
    }
    const res = await apiRequest<{ removed: boolean }>(ENDPOINTS.favorites.item(itemType, itemId), {
      method: 'DELETE',
      schema: favoriteRemoveResponseSchema,
      signal: accountAbort.signal,
    })
    if (res.removed && isCurrentAccount(context)) {
      favorites.value = favorites.value.filter(
        (f) => !(f.itemType === itemType && f.itemId === itemId)
      )
    }
    return res.removed
  }

  /**
   * 未登录收藏引导：同一入口完成「记录收藏意图 + 弹登录引导」两步。
   * 拆成两个公开方法时，两处收藏入口各自手抄这两步：漏掉第一步 ⇒ 用户点收藏、去登录、
   * 回来发现没收藏（静默丢失）；文案各写一份 ⇒ 改一处漏一处。
   * 「去登录」的跳转走 GCSModal 的 login 默认分支（未注入 onConfirm → push('/profile')）。
   */
  function promptLoginForFavorite(input: FavoriteAddInput): void {
    pendingFavorite = input
    showModal({ message: '收藏功能需要登录，是否前往登录？', mode: 'login' })
  }

  return { favorites, isFavorite, addFavorite, removeFavorite, promptLoginForFavorite }
}
