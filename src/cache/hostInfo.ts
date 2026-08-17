import type { HostInfo } from '../types'
import { api } from '../api'

const STALE_MS = 60_000

let cache: HostInfo | null = null
let lastFetched = 0
let inflight: Promise<HostInfo> | null = null

export function getCachedHostInfo(): HostInfo | null {
  return cache
}

export function isHostInfoStale(): boolean {
  return !cache || Date.now() - lastFetched > STALE_MS
}

/** 有缓存则立即返回；后台异步刷新，多个调用共享同一 in-flight 请求 */
export async function loadHostInfo(options?: {
  force?: boolean
  background?: boolean
}): Promise<HostInfo> {
  const force = options?.force ?? false
  const background = options?.background ?? false

  if (!force && cache && !isHostInfoStale()) {
    return cache
  }

  if (inflight) {
    return inflight
  }

  inflight = api
    .getHostInfo()
    .then((data) => {
      cache = data
      lastFetched = Date.now()
      return data
    })
    .finally(() => {
      inflight = null
    })

  return inflight
}

export function peekHostInfo(): HostInfo | null {
  return cache
}
