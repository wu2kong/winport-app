import { useCallback, useEffect, useRef, useState } from 'react'
import { RefreshCw, Monitor, Wifi, Globe, Cloud, ChevronRight } from 'lucide-react'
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
    <div className="fluent-page">
      <div className="fluent-page-header">
        <div>
          <h2 className="fluent-title">概览</h2>
          <p className="fluent-subtitle">
            本机网络接口与地址信息
            {refreshing && <span className="ml-2 text-fluent-accent">· 更新中…</span>}
          </p>
        </div>
        <button
          onClick={() => refresh({ force: true, background: !!info })}
          disabled={loading || refreshing}
          className="fluent-btn-secondary"
        >
          <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
          刷新
        </button>
      </div>

      {info && (
        <div className="fluent-card mb-5 overflow-hidden">
          <div className="px-5 py-4 border-b border-fluent-stroke flex items-center gap-4">
            <div className="fluent-icon-tile bg-[#e8f3ff] text-fluent-accent">
              <Monitor size={20} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs text-fluent-textSecondary">设备</p>
              <div className="flex items-center gap-1.5 min-w-0">
                <h3 className="text-lg font-semibold text-fluent-text truncate">{info.hostname}</h3>
                <CopyButton value={info.hostname} size={15} />
              </div>
            </div>
            <span className="fluent-badge-muted shrink-0">{info.interfaces.length} 个接口</span>
          </div>

          <div className="divide-y divide-fluent-stroke">
            <SummaryRow
              icon={<Wifi size={18} />}
              tint="bg-[#e8f8ef] text-[#0f7b0f]"
              label="内网 IPv4"
              value={primaryIp || vpnIp || '未检测到'}
              copyable={!!(primaryIp || vpnIp)}
            />
            <SummaryRow
              icon={<Cloud size={18} />}
              tint="bg-[#e8f3ff] text-fluent-accent"
              label="外网 IPv4"
              value={
                publicIpLoading && !publicIp?.ipv4
                  ? '查询中…'
                  : publicIp?.ipv4 || '未检测到'
              }
              copyable={!!publicIp?.ipv4}
            />
            {publicIp?.ipv6 && (
              <SummaryRow
                icon={<Globe size={18} />}
                tint="bg-[#f3e8ff] text-[#6b2d9b]"
                label="外网 IPv6"
                value={publicIp.ipv6}
                copyable
                mono
              />
            )}
            {vpnIp && primaryIp && vpnIp !== primaryIp && (
              <SummaryRow
                icon={<Globe size={18} />}
                tint="bg-[#fff4e5] text-[#9d5d00]"
                label="VPN / Tailscale"
                value={vpnIp}
                copyable
                mono
              />
            )}
          </div>
        </div>
      )}

      {loading && !info ? (
        <div className="text-center py-20 text-fluent-textTertiary text-sm">加载中…</div>
      ) : (
        <section className={`transition-opacity ${refreshing ? 'opacity-80' : ''}`}>
          <h3 className="fluent-section-title">网络适配器</h3>
          <div className="space-y-3">
            {info?.interfaces.map((iface) => (
              <div key={iface.name} className="fluent-card overflow-hidden">
                <div className="flex items-center gap-3 px-4 py-3 border-b border-fluent-stroke">
                  <div className="fluent-icon-tile bg-[#e8f3ff] text-fluent-accent">
                    <Wifi size={18} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="font-medium text-fluent-text truncate">{iface.name}</h3>
                    <p className="text-xs text-fluent-textTertiary">{iface.type}</p>
                  </div>
                  <StatusPill status={iface.status} />
                  <ChevronRight size={16} className="text-fluent-textTertiary shrink-0" />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-0 divide-y sm:divide-y-0 sm:divide-x divide-fluent-stroke">
                  <div className="px-4 py-3">
                    <CopyableField label="MAC 地址" value={iface.mac || '—'} mono />
                  </div>
                  <div className="px-4 py-3">
                    <CopyableField
                      label="IPv4"
                      value={iface.ipv4.length ? iface.ipv4.join(', ') : '—'}
                      mono
                    />
                  </div>
                  <div className="px-4 py-3">
                    <CopyableField
                      label="IPv6"
                      value={iface.ipv6.length ? iface.ipv6.join(', ') : '—'}
                      mono
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

function SummaryRow({
  icon,
  tint,
  label,
  value,
  copyable,
  mono,
}: {
  icon: React.ReactNode
  tint: string
  label: string
  value: string
  copyable?: boolean
  mono?: boolean
}) {
  return (
    <div className="fluent-list-row">
      <div className={`fluent-icon-tile ${tint}`}>{icon}</div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-fluent-text">{label}</p>
        <p
          className={`text-xs text-fluent-textSecondary truncate ${mono ? 'font-mono' : ''}`}
        >
          {value}
        </p>
      </div>
      {copyable && <CopyButton value={value} size={15} />}
      <ChevronRight size={16} className="text-fluent-textTertiary shrink-0" />
    </div>
  )
}

function StatusPill({ status }: { status: string }) {
  if (status === 'up') return <span className="fluent-badge-ok">已连接</span>
  if (status === 'loopback') return <span className="fluent-badge-muted">回环</span>
  return <span className="fluent-badge-danger">断开</span>
}
