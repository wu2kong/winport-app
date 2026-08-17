import { useCallback, useEffect, useRef, useState } from 'react'
import {
  RefreshCw,
  Bluetooth,
  BluetoothOff,
  ExternalLink,
  Radio,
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
      setInfo((prev) =>
        prev ? { ...prev, adapter } : prev,
      )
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
    <div className="h-full overflow-y-auto p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-semibold text-slate-800">蓝牙管理</h2>
          <p className="text-sm text-slate-500 mt-1">
            查看适配器与已配对设备
            {refreshing && <span className="ml-2 text-blue-500">· 更新中...</span>}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={openSettings}
            className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 rounded-lg text-sm text-slate-600 hover:bg-slate-50 transition-colors"
          >
            <ExternalLink size={16} />
            系统设置
          </button>
          <button
            onClick={() => refresh({ force: true, background: !!info })}
            disabled={loading || refreshing}
            className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 rounded-lg text-sm text-slate-600 hover:bg-slate-50 transition-colors disabled:opacity-50"
          >
            <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
            刷新
          </button>
        </div>
      </div>

      {loading && !info ? (
        <div className="text-center py-20 text-slate-400">加载中...</div>
      ) : (
        <>
          {/* Adapter */}
          <section className="mb-6">
            <h3 className="text-sm font-medium text-slate-500 mb-3 uppercase tracking-wide">
              蓝牙适配器
            </h3>
            {info?.adapter ? (
              <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-4 flex-1 min-w-0">
                    <div
                      className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${
                        info.adapter.enabled ? 'bg-blue-50' : 'bg-slate-100'
                      }`}
                    >
                      {info.adapter.enabled ? (
                        <Bluetooth size={22} className="text-blue-500" />
                      ) : (
                        <BluetoothOff size={22} className="text-slate-400" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <h3 className="font-medium text-slate-800 truncate">
                          {info.adapter.name}
                        </h3>
                        <span
                          className={`text-xs px-2 py-0.5 rounded-full font-medium shrink-0 ${
                            info.adapter.enabled
                              ? 'bg-green-50 text-green-600'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {info.adapter.enabled ? '已启用' : '已禁用'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400">
                        状态: {info.adapter.status} · 已连接设备 {connectedCount} 个
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={toggleAdapter}
                    disabled={toggling}
                    className={`shrink-0 px-4 py-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-50 ${
                      info.adapter.enabled
                        ? 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        : 'bg-accent text-white hover:bg-accentHover'
                    }`}
                  >
                    {toggling ? '处理中...' : info.adapter.enabled ? '禁用' : '启用'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-dashed border-slate-300 p-8 text-center">
                <p className="text-slate-400 text-sm">未检测到蓝牙适配器</p>
              </div>
            )}
          </section>

          {/* Devices */}
          <section>
            <h3 className="text-sm font-medium text-slate-500 mb-3 uppercase tracking-wide">
              已配对设备 ({info?.devices.length ?? 0})
            </h3>
            {!info?.devices.length ? (
              <div className="bg-white rounded-xl border border-dashed border-slate-300 p-8 text-center">
                <p className="text-slate-400 text-sm">暂无已配对设备</p>
              </div>
            ) : (
              <div className="space-y-3">
                {info.devices.map((device) => (
                  <div
                    key={device.mac}
                    className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm"
                  >
                    <div className="flex items-start gap-4">
                      <div
                        className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                          device.connected ? 'bg-blue-50' : 'bg-slate-50'
                        }`}
                      >
                        <Radio
                          size={18}
                          className={device.connected ? 'text-blue-500' : 'text-slate-400'}
                        />
                      </div>
                      <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div>
                          <p className="text-xs text-slate-400 mb-1">设备名称</p>
                          <div className="flex items-center gap-1">
                            <span className="font-medium text-slate-800 truncate">
                              {device.name}
                            </span>
                            <CopyButton value={device.name} />
                          </div>
                        </div>
                        <CopyableField label="MAC 地址" value={device.mac} mono />
                        <div>
                          <p className="text-xs text-slate-400 mb-1">类型 / 状态</p>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs bg-slate-100 text-slate-500 px-2 py-0.5 rounded">
                              {device.deviceType}
                            </span>
                            <span
                              className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                                device.connected
                                  ? 'bg-green-50 text-green-600'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {device.connected ? '已连接' : device.status}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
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
