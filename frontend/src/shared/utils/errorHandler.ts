/**
 * 统一错误提示出口：集中管理错误提示，替换分散的 ElMessage.error / console.error。
 * 上报是**另一条通道**，已落在 ./errorReporting.ts（由 main.ts 三个全局钩子接入，z021）——
 * 本文件只负责"给用户看什么"，不负责"上报到哪"。
 */

import type { Router } from 'vue-router'

import {
  ApiError,
  DEFAULT_ERROR_FALLBACK,
  ErrorCode,
  SERVER_UNREACHABLE_MESSAGE,
} from '../composables/useApiRequest'

import { showModal, showToast } from './gcsFeedback'
import { logger } from './logger'

/**
 * 统一错误提示：silent 仅记日志不弹窗；提供 retry 回调时用确认弹窗（带"重试"按钮）替代普通 toast
 */
export function showError(
  error: unknown,
  options: { fallback?: string; silent?: boolean; retry?: () => void } = {}
): void {
  const { fallback = DEFAULT_ERROR_FALLBACK, silent = false, retry } = options

  // 用户主动取消（新请求 abort 旧请求等）→ 静默：被取消请求转为 ApiError(REQUEST_FAILED, '请求已取消')，高频场景必须在此吞掉
  if (
    error instanceof ApiError &&
    error.code === ErrorCode.REQUEST_FAILED &&
    error.message === '请求已取消'
  ) {
    return
  }

  let message: string = fallback

  // 消息无害化——堆栈/超长/纯英文技术串一律回退 fallback，不会原文上屏（原始串仅 DEV 日志可见）
  if (error instanceof ApiError) {
    // 错误码 → 成因文案：服务器无响应 ≠ 服务器错误 ≠ 请求失败，用户提示不笼统化
    message = describeError(error, fallback)
  } else if (typeof error === 'string') {
    message = sanitizeMessage(error, fallback)
  } else if (error instanceof Error) {
    // 过滤 AbortError（用户主动取消，不需要提示）
    if (error.name === 'AbortError') return
    message = sanitizeMessage(error.message, fallback)
  } else if (error && typeof error === 'object' && (error as { message?: unknown }).message) {
    message = sanitizeMessage(String((error as { message: unknown }).message), fallback)
  }

  logger.error('[ErrorHandler]', error)

  if (!silent) {
    if (retry) {
      // 有重试回调用确认弹窗替代 toast
      showModal({ message, mode: 'error', onConfirm: retry })
    } else {
      showToast(message, 'error')
    }
  }
}

/**
 * 未处理 Promise rejection 的用户出口。
 *
 * 顶层钩子（main.ts 的 window.onunhandledrejection）负责日志/性能计数/上报，
 * 但此前没有用户可见出口；这里把“给用户看什么”收回统一错误提示，
 * 取消类错误仍由 showError 静默（离页/AbortController 的高频场景）。
 */
export function notifyUnhandledRejection(reason: unknown): void {
  showError(reason, { fallback: '页面发生未处理错误，请刷新后重试' })
}

/** 错误消息无害化：堆栈特征（换行）/超长（>120）/纯英文技术串 → 回退 fallback。
 *  导出供内联错误条（如 PlansPanel .plans-error）复用同一口径 */
export function sanitizeMessage(raw: string, fallback: string): string {
  if (!raw) return fallback
  const trimmed = raw.trim()
  if (trimmed.length > 120) return fallback
  if (trimmed.includes('\n')) return fallback
  // 纯 ASCII 技术串（如 "fetch failed"、路径/异常类名）对中文 UI 无意义 → 回退
  if (/^[\x20-\x7E]+$/.test(trimmed)) return fallback
  return trimmed
}

/**
 * 统一 401 认证失效处理：请求层不主动 redirect，由调用方识别 401 后调用——
 * 清理认证状态 + GCSModal（login 模式）引导前往登录（复用收藏未登录引导范式），
 * 用户确认后落点个人中心未登录态（内嵌登录面板，ProfilePage 渲染），
 * 原页面路径随 redirect 参数带回，登录成功后返回继续操作。
 * router 必选（调用方 useRouter 传入），移除动态 import 兜底避免
 * errorHandler→router→business→errorHandler 循环依赖；useAuth 侧保留动态 import 以打破静态循环。
 */
export async function handleAuthError(router: Router): Promise<void> {
  const { useAuth } = await import('@/shared/composables/useAuth')
  const auth = useAuth()
  await auth.logout()

  const current = router.currentRoute.value
  // 个人中心未登录态自带登录面板；已在个人中心时就地 toast（面板可见，弹 modal 反而挡表单）
  if (current.path === '/profile') {
    showWarning('该操作需要先登录')
    return
  }
  showModal({
    message: '该操作需要先登录，是否前往登录？',
    mode: 'login',
    onConfirm: () => {
      void router.push({ path: '/profile', query: { redirect: current.fullPath } })
    },
  })
}

/** 判断错误是否为 401 认证失效 */
export function isAuthError(error: unknown): boolean {
  if (!error) return false
  if (error instanceof Error) {
    return (
      (error as Error & { code?: string }).code === ErrorCode.UNAUTHORIZED ||
      error.message.includes('请先登录')
    )
  }
  return false
}

/**
 * 按错误码区分真实成因的用户文案（分工：具体情形上屏，错误码/原始串进日志）：
 * 后端没请求到（NETWORK_ERROR/TIMEOUT）→「服务器无响应」，不往「登录」上引；
 * 服务器 5xx：有可读中文错误透传（描述具体情况），技术串/HTML 回退「服务器无响应」；
 * 其余按调用方 fallback 无害化。非 ApiError 的 Error 同样经 sanitizeMessage。
 */
export function describeError(err: unknown, fallback = DEFAULT_ERROR_FALLBACK): string {
  if (!(err instanceof ApiError)) {
    return err instanceof Error ? sanitizeMessage(err.message, fallback) : fallback
  }
  if (err.code === ErrorCode.NETWORK_ERROR || err.code === ErrorCode.TIMEOUT) {
    return SERVER_UNREACHABLE_MESSAGE
  }
  if (err.code === ErrorCode.SERVER_ERROR) {
    return sanitizeMessage(err.message, SERVER_UNREACHABLE_MESSAGE)
  }
  return sanitizeMessage(err.message, fallback)
}

/** 统一警告提示（非阻塞） */
export function showWarning(message: string): void {
  logger.warn('[ErrorHandler:Warning]', message)

  showToast(message, 'warning')
}
