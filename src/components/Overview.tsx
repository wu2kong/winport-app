import { useCallback, useEffect, useRef, useState } from 'react'
import { RefreshCw, Monitor, Wifi, Globe, Cloud } from 'lucide-react'
import {
  getCachedHostInfo,
  isHostInfoStale,
  loadHostInfo,
} from '../cache/hostInfo'
import {
  getCachedPublicIp,
  isPublicIpStale,
  loadPublicIp,
} from '../cache/publicIp'
import CopyButton from './CopyButton'
import { CopyableField } from './CopyableText'
import type { HostInfo, PublicIpInfo } from '../types'

export default function Overview({ visible }: { visible: boolean }) {
  const [info, setInfo] = useState<HostInfo | null>(() => getCachedHostInfo())
  const [publicIp, setPublicIp] = useState<PublicIpInfo | null>(() => getCachedPublicIp())
  const [loading, setLoading] = useState(() => !getCachedHostInfo())
  const [refreshing, setRefreshing] = useState(false)
  const [publicIpLoading, setPublicIpLoading] = useState(false)
  const mounted = useRef(true)

  const refreshPublicIp = useCallback(async (options?: { force?: boolean; background?: boolean }) => {
    if (!options?.background) setPublicIpLoading(true)
    try {
      const data = await loadPublicIp({ force: options?.force })
      if (mounted.current) setPublicIp(data)
    } catch (e) {
      console.error(e)
    } finally {
      if (mounted.current) setPublicIpLoading(false)
    }
  }, [])

  const refresh = useCallback(async (options?: { force?: boolean; background?: boolean }) => {
    const hasCache = !!getCachedHostInfo()
    const background = options?.background ?? hasCache

    if (background) {
      setRefreshing(true)
    } else {
      setLoading(true)
    }

    try {
      const data = await loadHostInfo(options)
      if (mounted.current) setInfo(data)
      refreshPublicIp({ background: true, force: options?.force })
    } catch (e) {
      console.error(e)
    } finally {
      if (mounted.current) {
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [refreshPublicIp])

  useEffect(() => {
    if (!visible) return

    mounted.current = true

    const cached = getCachedHostInfo()
    const cachedPublic = getCachedPublicIp()
    if (cachedPublic) setPublicIp(cachedPublic)

    if (cached) {
      setInfo(cached)
      setLoading(false)
      if (isHostInfoStale()) {
        refresh({ background: true })
      } else if (isPublicIpStale()) {
        refreshPublicIp({ background: true })
      }
    } else {
      refresh()
    }

    return () => {
      mounted.current = false
    }
  }, [visible, refresh, refreshPublicIp])

  const primaryIp = info?.interfaces
    .flatMap((i) => i.ipv4)
    .find((ip) => ip.startsWith('192.168.') || ip.startsWith('10.'))

  const vpnIp = info?.interfaces
    .flatMap((i) => i.ipv4)
    .find((ip) => {
      if (!ip.startsWith('100.')) return false
      const second = parseInt(ip.split('.')[1], 10)
      return second >= 64 && second <= 127
    })

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-semibold text-slate-800">网络概览</h2>
          <p className="text-sm text-slate-500 mt-1">
            本机网络接口与地址信息
            {refreshing && (
              <span className="ml-2 text-blue-500">· 更新中...</span>
            )}
          </p>
        </div>
        <button
          onClick={() => refresh({ force: true, background: !!info })}
          disabled={loading || refreshing}
          className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 rounded-lg text-sm text-slate-600 hover:bg-slate-50 transition-colors disabled:opacity-50"
        >
          <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
          刷新
        </button>
      </div>

      {info && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
          <SummaryCard icon={<Monitor size={20} />} label="主机名" value={info.hostname} copyable />
          <SummaryCard
            icon={<Globe size={20} />}
            label="内网 IPv4"
            value={primaryIp || vpnIp || '未检测到'}
            copyable={!!(primaryIp || vpnIp)}
          />
          <SummaryCard
            icon={<Cloud size={20} />}
            label="外网 IPv4"
            value={
              publicIpLoading && !publicIp?.ipv4
                ? '查询中...'
                : publicIp?.ipv4 || '未检测到'
            }
            copyable={!!publicIp?.ipv4}
          />
          <SummaryCard
            icon={<Wifi size={20} />}
            label="网络接口"
            value={`${info.interfaces.length} 个`}
          />
        </div>
      )}

      {vpnIp && primaryIp && vpnIp !== primaryIp && (
        <div className="mb-6 bg-white rounded-xl border border-indigo-100 p-4 shadow-sm">
          <CopyableField label="VPN / Tailscale (100.x)" value={vpnIp} mono />
        </div>
      )}

      {publicIp?.ipv6 && (
        <div className="mb-6 bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
          <CopyableField label="外网 IPv6" value={publicIp.ipv6} mono />
        </div>
      )}

      {loading && !info ? (
        <div className="text-center py-20 text-slate-400">加载中...</div>
      ) : (
        <div className={`space-y-4 transition-opacity ${refreshing ? 'opacity-80' : ''}`}>
          {info?.interfaces.map((iface) => (
            <div
              key={iface.name}
              className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm"
            >
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-blue-50 flex items-center justify-center">
                    <Wifi size={18} className="text-blue-500" />
                  </div>
                  <div>
                    <h3 className="font-medium text-slate-800">{iface.name}</h3>
                    <p className="text-xs text-slate-400">{iface.type}</p>
                  </div>
                </div>
                <span
                  className={`text-xs px-2.5 py-1 rounded-full font-medium ${
                    iface.status === 'up'
                      ? 'bg-green-50 text-green-600'
                      : iface.status === 'loopback'
                        ? 'bg-slate-100 text-slate-500'
                        : 'bg-red-50 text-red-500'
                  }`}
                >
                  {iface.status === 'up' ? '已连接' : iface.status === 'loopback' ? '回环' : '断开'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
                <CopyableField label="MAC 地址" value={iface.mac || '—'} mono />
                <CopyableField
                  label="IPv4"
                  value={iface.ipv4.length ? iface.ipv4.join(', ') : '—'}
                  mono
                />
                <CopyableField
                  label="IPv6"
                  value={iface.ipv6.length ? iface.ipv6.join(', ') : '—'}
                  mono
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function SummaryCard({
  icon,
  label,
  value,
  copyable,
}: {
  icon: React.ReactNode
  label: string
  value: string
  copyable?: boolean
}) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm">
      <div className="flex items-center gap-2 text-slate-400 mb-2">
        {icon}
        <span className="text-xs font-medium">{label}</span>
      </div>
      <div className="flex items-center gap-1 min-w-0">
        <p className="text-lg font-semibold text-slate-800 truncate flex-1">{value}</p>
        {copyable && <CopyButton value={value} size={16} />}
      </div>
    </div>
  )
}
