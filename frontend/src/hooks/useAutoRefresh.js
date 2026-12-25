import { useCallback, useEffect, useRef, useState } from 'react'

export const ADMIN_AUTO_REFRESH_MS = 120000

export function formatTimeHHMMSS(date) {
  if (!date) return '—'
  const pad = (n) => String(n).padStart(2, '0')
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/**
 * Shared 2-minute (120000ms) auto-refresh hook for Admin Portal pages.
 * - Prevents overlapping refresh requests via an in-flight guard.
 * - Skips automatic background polls when the browser tab is hidden.
 * - Cleans up the interval and aborts any in-flight request on unmount.
 */
export function useAutoRefresh(refreshFn, { intervalMs = ADMIN_AUTO_REFRESH_MS, enabled = true } = {}) {
  const [lastUpdated, setLastUpdated] = useState(null)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [refreshError, setRefreshError] = useState('')

  const refreshFnRef = useRef(refreshFn)
  const inFlightRef = useRef(false)
  const abortRef = useRef(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    refreshFnRef.current = refreshFn
  }, [refreshFn])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (abortRef.current) {
        abortRef.current.abort()
        abortRef.current = null
      }
    }
  }, [])

  const markUpdated = useCallback((date = new Date()) => {
    if (mountedRef.current) {
      setLastUpdated(date)
      setRefreshError('')
    }
  }, [])

  const triggerRefresh = useCallback(async ({ fromInterval = false } = {}) => {
    if (!enabled) return
    if (fromInterval && typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return
    }
    if (inFlightRef.current) {
      return
    }

    inFlightRef.current = true
    const controller = new AbortController()
    abortRef.current = controller
    if (mountedRef.current) {
      setIsRefreshing(true)
      if (!fromInterval) {
        setRefreshError('')
      }
    }

    try {
      await refreshFnRef.current(controller.signal)
      if (mountedRef.current) {
        setLastUpdated(new Date())
        setRefreshError('')
      }
    } catch (err) {
      if (err?.isAborted) return
      if (mountedRef.current) {
        setRefreshError(err?.message || 'Unable to refresh data.')
      }
    } finally {
      inFlightRef.current = false
      if (abortRef.current === controller) {
        abortRef.current = null
      }
      if (mountedRef.current) {
        setIsRefreshing(false)
      }
    }
  }, [enabled])

  useEffect(() => {
    if (!enabled || intervalMs <= 0) return undefined
    const id = setInterval(() => {
      triggerRefresh({ fromInterval: true })
    }, intervalMs)
    return () => clearInterval(id)
  }, [enabled, intervalMs, triggerRefresh])

  return {
    lastUpdated,
    lastUpdatedText: formatTimeHHMMSS(lastUpdated),
    isRefreshing,
    refreshError,
    markUpdated,
    triggerRefresh,
  }
}
