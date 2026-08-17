import type { PublicIpInfo } from '../types'
import { api } from '../api'

const STALE_MS = 5 * 60_000

let cache: PublicIpInfo | null = null
let lastFetched = 0
let inflight: Promise<PublicIpInfo> | null = null

export function getCachedPublicIp(): PublicIpInfo | null {
  return cache
}

export function isPublicIpStale(): boolean {
  return !cache || Date.now() - lastFetched > STALE_MS
}

export async function loadPublicIp(options?: { force?: boolean }): Promise<PublicIpInfo> {
  const force = options?.force ?? false

  if (!force && cache && !isPublicIpStale()) {
    return cache
  }

  if (inflight) {
    return inflight
  }

  inflight = api
    .getPublicIps()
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
