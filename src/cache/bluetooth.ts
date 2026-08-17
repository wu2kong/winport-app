import type { BluetoothInfo } from '../types'
import { api } from '../api'

const STALE_MS = 30_000

let cache: BluetoothInfo | null = null
let lastFetched = 0
let inflight: Promise<BluetoothInfo> | null = null

export function getCachedBluetoothInfo(): BluetoothInfo | null {
  return cache
}

export function isBluetoothInfoStale(): boolean {
  return !cache || Date.now() - lastFetched > STALE_MS
}

export async function loadBluetoothInfo(options?: {
  force?: boolean
}): Promise<BluetoothInfo> {
  const force = options?.force ?? false

  if (!force && cache && !isBluetoothInfoStale()) {
    return cache
  }

  if (inflight) {
    return inflight
  }

  inflight = api
    .getBluetoothInfo()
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
