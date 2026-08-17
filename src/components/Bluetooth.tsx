import { useCallback, useEffect, useRef, useState } from 'react'
import {
  RefreshCw,
  Bluetooth,
  BluetoothOff,
  ExternalLink,
  Radio,
  MoreHorizontal,
} from 'lucide-react'
import { api } from '../api'
import {
  getCachedBluetoothInfo,
  isBluetoothInfoStale,
  loadBluetoothInfo,
} from '../cache/bluetooth'
import CopyButton from './CopyButton'
import { CopyableField } from './CopyableText'
import type { BluetoothInfo } from '../types'

export default function BluetoothPage({ visible }: { visible: boolean }) {
  const [info, setInfo] = useState<BluetoothInfo | null>(() => getCachedBluetoothInfo())
  const [loading, setLoading] = useState(() => !getCachedBluetoothInfo())
  const [refreshing, setRefreshing] = useState(false)
  const [toggling, setToggling] = useState(false)
  const mounted = useRef(true)

  const refresh = useCallback(async (options?: { force?: boolean; background?: boolean }) => {
    const hasCache = !!getCachedBluetoothInfo()
    const background = options?.background ?? hasCache

    if (background) setRefreshing(true)
    else setLoading(true)

    try {
      const data = await loadBluetoothInfo({ force: options?.force })
      if (mounted.current) setInfo(data)
    } catch (e) {
      console.error(e)
    } finally {
      if (mounted.current) {
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [])

  useEffect(() => {
    if (!visible) return

    mounted.current = true
    const cached = getCachedBluetoothInfo()
    if (cached) {
      setInfo(cached)
      setLoading(false)
      if (isBluetoothInfoStale()) refresh({ background: true })
    } else {
      refresh()
    }

    return () => {
      mounted.current = false
    }
  }, [visible, refresh])

  const toggleAdapter = async () => {
    if (!info?.adapter || toggling) return
    setToggling(true)
    try {
      const adapter = await api.setBluetoothEnabled(!info.adapter.enabled)
      setInfo((prev) => (prev ? { ...prev, adapter } : prev))
      await refresh({ force: true, background: true })
    } catch (e) {
      alert(String(e))
    } finally {
      setToggling(false)
    }
  }

  const openSettings = () => {
    api.openBluetoothSettings().catch((e) => alert(String(e)))
  }

  const connectedCount = info?.devices.filter((d) => d.connected).length ?? 0

  return (
    <div className="fluent-page">
      <div className="fluent-page-header">
        <div>
          <h2 className="fluent-title">蓝牙</h2>
          <p className="fluent-subtitle">
            查看适配器与已配对设备
            {refreshing && <span className="ml-2 text-fluent-accent">· 更新中…</span>}
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={openSettings} className="fluent-btn-secondary">
            <ExternalLink size={16} />
            系统设置
          </button>
          <button
            onClick={() => refresh({ force: true, background: !!info })}
            disabled={loading || refreshing}
            className="fluent-btn-secondary"
          >
            <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
            刷新
          </button>
        </div>
      </div>

      {loading && !info ? (
        <div className="text-center py-20 text-fluent-textTertiary text-sm">加载中…</div>
      ) : (
        <>
          <section className="mb-6">
            <h3 className="fluent-section-title">蓝牙适配器</h3>
            {info?.adapter ? (
              <div className="fluent-card overflow-hidden">
                <div className="fluent-list-row">
                  <div
                    className={`fluent-icon-tile ${
                      info.adapter.enabled
                        ? 'bg-[#e8f3ff] text-fluent-accent'
                        : 'bg-fluent-press text-fluent-textTertiary'
                    }`}
                  >
                    {info.adapter.enabled ? (
                      <Bluetooth size={20} />
                    ) : (
                      <BluetoothOff size={20} />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <h3 className="font-medium text-fluent-text truncate">
                        {info.adapter.name}
                      </h3>
                      <span
                        className={
                          info.adapter.enabled ? 'fluent-badge-ok' : 'fluent-badge-muted'
                        }
                      >
                        {info.adapter.enabled ? '已启用' : '已禁用'}
                      </span>
                    </div>
                    <p className="text-xs text-fluent-textTertiary">
                      状态: {info.adapter.status} · 已连接 {connectedCount} 个设备
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={info.adapter.enabled}
                    disabled={toggling}
                    onClick={toggleAdapter}
                    className={`fluent-toggle ${
                      info.adapter.enabled ? 'bg-fluent-accent' : 'bg-[#929292]'
                    }`}
                    title={info.adapter.enabled ? '禁用' : '启用'}
                  >
                    <span
                      className={`fluent-toggle-knob ${
                        info.adapter.enabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>
            ) : (
              <div className="fluent-empty">未检测到蓝牙适配器</div>
            )}
          </section>

          <section>
            <h3 className="fluent-section-title">
              已配对设备 ({info?.devices.length ?? 0})
            </h3>
            {!info?.devices.length ? (
              <div className="fluent-empty">暂无已配对设备</div>
            ) : (
              <div className="fluent-list">
                {info.devices.map((device) => (
                  <div key={device.mac} className="fluent-list-row">
                    <div
                      className={`fluent-icon-tile ${
                        device.connected
                          ? 'bg-[#e8f3ff] text-fluent-accent'
                          : 'bg-fluent-press text-fluent-textTertiary'
                      }`}
                    >
                      <Radio size={18} />
                    </div>
                    <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <p className="text-xs text-fluent-textTertiary mb-0.5">设备名称</p>
                        <div className="flex items-center gap-1">
                          <span className="font-medium text-fluent-text truncate text-sm">
                            {device.name}
                          </span>
                          <CopyButton value={device.name} />
                        </div>
                      </div>
                      <CopyableField label="MAC 地址" value={device.mac} mono />
                      <div>
                        <p className="text-xs text-fluent-textTertiary mb-0.5">类型 / 状态</p>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="fluent-badge-muted">{device.deviceType}</span>
                          <span
                            className={
                              device.connected ? 'fluent-badge-ok' : 'fluent-badge-muted'
                            }
                          >
                            {device.connected ? '已连接' : device.status}
                          </span>
                        </div>
                      </div>
                    </div>
                    <button type="button" className="fluent-icon-btn" title="更多">
                      <MoreHorizontal size={18} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}
