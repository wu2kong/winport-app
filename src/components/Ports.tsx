import { useEffect, useMemo, useRef, useState } from 'react'
import {
  RefreshCw,
  Plus,
  Trash2,
  Edit2,
  X,
  Check,
  Cloud,
  Search,
  ChevronDown,
  Ban,
} from 'lucide-react'
import CopyableText from './CopyableText'
import CopyButton from './CopyButton'
import { api } from '../api'
import { getCachedPublicIp, loadPublicIp } from '../cache/publicIp'
import type { ListeningPort, ManualPortEntry, PublicIpInfo } from '../types'

function isLoopbackAddress(addr: string): boolean {
  return addr === '127.0.0.1' || addr === '::1' || addr === '[::1]'
}

function externalAccess(publicIpv4: string | null, port: ListeningPort): string | null {
  if (!publicIpv4 || isLoopbackAddress(port.localAddress)) {
    return null
  }
  return `${publicIpv4}:${port.localPort}`
}

function addressSortKey(addr: string): number {
  if (addr === '0.0.0.0' || addr === '::') return 0
  if (addr === '127.0.0.1' || addr === '::1' || addr === '[::1]') return 1
  if (addr.startsWith('192.168.')) return 2
  if (addr.startsWith('10.')) return 3
  return 4
}

type ProtocolFilter = 'ALL' | 'TCP' | 'UDP'

const DEFAULT_ADDRESS_FILTER = ['0.0.0.0', '127.0.0.1'] as const

function matchesSearch(
  port: ListeningPort,
  query: string,
  publicIpv4: string | null,
): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true

  const ext = externalAccess(publicIpv4, port)
  const addrPort =
    port.localAddress === '0.0.0.0' || port.localAddress === '::'
      ? `:${port.localPort}`
      : `${port.localAddress}:${port.localPort}`

  const haystack = [
    port.localAddress,
    String(port.localPort),
    addrPort,
    ext ?? '',
  ]
    .join(' ')
    .toLowerCase()

  return haystack.includes(q)
}

const emptyEntry = (): ManualPortEntry => ({
  id: crypto.randomUUID(),
  port: 8080,
  protocol: 'TCP',
  serviceName: '',
  account: '',
  notes: '',
  createdAt: new Date().toISOString(),
})

export default function Ports() {
  const [listening, setListening] = useState<ListeningPort[]>([])
  const [manual, setManual] = useState<ManualPortEntry[]>([])
  const [publicIp, setPublicIp] = useState<PublicIpInfo | null>(() => getCachedPublicIp())
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<ManualPortEntry | null>(null)
  const [form, setForm] = useState<ManualPortEntry>(emptyEntry())
  const [protocolFilter, setProtocolFilter] = useState<ProtocolFilter>('TCP')
  const [addressFilter, setAddressFilter] = useState<string[]>([...DEFAULT_ADDRESS_FILTER])
  const [searchQuery, setSearchQuery] = useState('')
  const [killing, setKilling] = useState<ListeningPort | null>(null)
  const [killLoading, setKillLoading] = useState(false)

  const addressOptions = useMemo(() => {
    const set = new Set(listening.map((p) => p.localAddress).filter(Boolean))
    return Array.from(set).sort((a, b) => {
      const ka = addressSortKey(a)
      const kb = addressSortKey(b)
      if (ka !== kb) return ka - kb
      return a.localeCompare(b)
    })
  }, [listening])

  // Drop selected addresses that no longer exist after refresh
  useEffect(() => {
    if (addressFilter.length === 0) return
    const valid = new Set(addressOptions)
    setAddressFilter((prev) => {
      const next = prev.filter((a) => valid.has(a))
      return next.length === prev.length ? prev : next
    })
  }, [addressOptions, addressFilter.length])

  const filteredListening = useMemo(() => {
    return listening.filter((p) => {
      if (protocolFilter !== 'ALL' && p.protocol !== protocolFilter) {
        return false
      }
      if (addressFilter.length > 0 && !addressFilter.includes(p.localAddress)) {
        return false
      }
      return matchesSearch(p, searchQuery, publicIp?.ipv4 ?? null)
    })
  }, [listening, protocolFilter, addressFilter, searchQuery, publicIp?.ipv4])

  const load = async () => {
    setLoading(true)
    try {
      const [ports, entries] = await Promise.all([
        api.getListeningPorts(),
        api.getManualPorts(),
      ])
      setListening(ports)
      setManual(entries)
    } catch (e) {
      console.error(e)
    } finally {
      setLoading(false)
    }

    loadPublicIp()
      .then(setPublicIp)
      .catch(console.error)
  }

  useEffect(() => {
    load()
  }, [])

  const openAdd = () => {
    setForm(emptyEntry())
    setEditing(null)
    setShowForm(true)
  }

  const openEdit = (entry: ManualPortEntry) => {
    setForm({ ...entry })
    setEditing(entry)
    setShowForm(true)
  }

  const handleSave = async () => {
    await api.saveManualPort(form)
    setShowForm(false)
    load()
  }

  const handleDelete = async (id: string) => {
    await api.deleteManualPort(id)
    load()
  }

  const confirmKill = async () => {
    if (!killing || !killing.pid) return
    setKillLoading(true)
    try {
      await api.killProcess(killing.pid)
      setKilling(null)
      await load()
    } catch (e) {
      alert(String(e))
    } finally {
      setKillLoading(false)
    }
  }

  const toggleAddress = (addr: string) => {
    setAddressFilter((prev) =>
      prev.includes(addr) ? prev.filter((a) => a !== addr) : [...prev, addr],
    )
  }

  return (
    <div className="fluent-page !py-4">
      <div className="fluent-page-header !mb-4">
        <div>
          <h2 className="fluent-title">端口管理</h2>
          <p className="fluent-subtitle">查看监听端口，手动记录服务信息</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={load}
            disabled={loading}
            className="fluent-btn-secondary"
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            刷新
          </button>
          <button
            onClick={openAdd}
            className="fluent-btn-primary"
          >
            <Plus size={16} />
            添加记录
          </button>
        </div>
      </div>

      {publicIp?.ipv4 && (
        <div className="mb-3 flex items-center gap-2 px-3 py-2 fluent-card text-xs bg-fluent-accentSoft border-transparent">
          <Cloud size={16} className="text-fluent-accent shrink-0" />
          <span className="text-fluent-textSecondary">外网 IPv4:</span>
          <CopyableText value={publicIp.ipv4} display={publicIp.ipv4} inline mono />
          <span className="text-fluent-textTertiary text-xs ml-2">监听 0.0.0.0 的端口可通过此外网地址访问（需路由器映射）</span>
        </div>
      )}

      {/* Listening ports */}
      <section className="mb-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-2">
          <h3 className="fluent-section-title">
            系统监听端口
            {!loading && listening.length > 0 && (
              <span className="ml-2 text-fluent-textTertiary normal-case tracking-normal font-normal">
                {filteredListening.length === listening.length
                  ? `共 ${listening.length} 条`
                  : `${filteredListening.length} / ${listening.length} 条`}
              </span>
            )}
          </h3>

          <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
            <div className="flex rounded-fluent border border-fluent-strokeStrong bg-white p-0.5 shrink-0">
              {(['ALL', 'TCP', 'UDP'] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setProtocolFilter(item)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-fluent-sm transition-colors ${
                    protocolFilter === item
                      ? 'bg-fluent-accent text-white'
                      : 'text-fluent-textSecondary hover:text-fluent-text hover:bg-fluent-hover'
                  }`}
                >
                  {item === 'ALL' ? '全部' : item}
                </button>
              ))}
            </div>

            <AddressMultiSelect
              options={addressOptions}
              selected={addressFilter}
              onToggle={toggleAddress}
              onClear={() => setAddressFilter([])}
              onSelectAll={() => setAddressFilter([...addressOptions])}
            />

            <div className="relative">
              <Search
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-fluent-textTertiary pointer-events-none"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索地址或端口..."
                className="fluent-search sm:w-52"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-fluent-textTertiary hover:text-fluent-textSecondary"
                  title="清除搜索"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="fluent-card overflow-hidden max-h-[min(560px,calc(100vh-15rem))] overflow-y-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 z-10 bg-fluent-surface shadow-[0_1px_0_var(--fluent-stroke)]">
              <tr className="text-fluent-textSecondary text-left">
                <th className="px-2 py-1.5 font-medium w-8"></th>
                <th className="px-2 py-1.5 font-medium">协议</th>
                <th className="px-2 py-1.5 font-medium">地址</th>
                <th className="px-2 py-1.5 font-medium">端口</th>
                <th className="px-2 py-1.5 font-medium">外网访问</th>
                <th className="px-2 py-1.5 font-medium">进程</th>
                <th className="px-2 py-1.5 font-medium">PID</th>
                <th className="px-2 py-1.5 font-medium">状态</th>
                <th className="px-2 py-1.5 font-medium w-16">操作</th>
              </tr>
            </thead>
            <tbody>
              {loading && listening.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-3 py-6 text-center text-fluent-textTertiary">
                    加载中...
                  </td>
                </tr>
              ) : listening.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-3 py-6 text-center text-fluent-textTertiary">
                    未检测到监听端口
                  </td>
                </tr>
              ) : filteredListening.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-3 py-6 text-center text-fluent-textTertiary">
                    没有匹配的端口，请调整筛选条件
                  </td>
                </tr>
              ) : (
                filteredListening.map((p, i) => {
                  const addrPort =
                    p.localAddress === '0.0.0.0' || p.localAddress === '::'
                      ? `:${p.localPort}`
                      : `${p.localAddress}:${p.localPort}`
                  const ext = externalAccess(publicIp?.ipv4 ?? null, p)
                  return (
                  <tr
                    key={`${p.protocol}-${p.localPort}-${p.pid}-${i}`}
                    className="border-t border-fluent-stroke hover:bg-fluent-hover group leading-tight"
                  >
                    <td className="px-1 py-1">
                      <CopyButton
                        value={addrPort}
                        title="复制地址:端口"
                        size={12}
                        className="opacity-60 hover:opacity-100"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <span
                        className={`text-[10px] px-1.5 py-0 leading-4 ${
                          p.protocol === 'TCP' ? 'fluent-badge-accent' : 'fluent-badge-warn'
                        }`}
                      >
                        {p.protocol}
                      </span>
                    </td>
                    <td className="px-2 py-1">
                      <CopyableText value={p.localAddress} display={p.localAddress} inline mono />
                    </td>
                    <td className="px-2 py-1 font-mono tabular-nums">
                      <CopyableText value={String(p.localPort)} display={String(p.localPort)} inline mono />
                    </td>
                    <td className="px-2 py-1">
                      {ext ? (
                        <CopyableText value={ext} display={ext} inline mono />
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                    <td className="px-2 py-1 max-w-[9rem] truncate" title={p.processName}>
                      {p.processName}
                    </td>
                    <td className="px-2 py-1 font-mono tabular-nums">
                      {p.pid ? (
                        <CopyableText value={String(p.pid)} display={String(p.pid)} inline />
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-2 py-1">
                      {p.state && (
                        <span className="text-[10px] px-1.5 py-0 leading-4 fluent-badge-ok">
                          {p.state}
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-1">
                      <button
                        type="button"
                        disabled={!p.pid}
                        onClick={() => setKilling(p)}
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[11px] text-red-600 hover:bg-red-50 rounded transition-colors disabled:opacity-30 disabled:pointer-events-none"
                        title="结束进程"
                      >
                        <Ban size={12} />
                        结束
                      </button>
                    </td>
                  </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Manual entries */}
      <section>
        <h3 className="text-sm font-medium text-fluent-textSecondary mb-3 uppercase tracking-wide">
          手动记录 ({manual.length})
        </h3>
        {manual.length === 0 ? (
          <div className="fluent-empty">
            <p className="text-fluent-textTertiary text-sm">暂无手动记录，点击「添加记录」开始</p>
          </div>
        ) : (
          <div className="grid gap-3">
            {manual.map((entry) => (
              <div
                key={entry.id}
                className="fluent-card-pad flex items-start justify-between"
              >
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-2">
                    <CopyableText
                      value={String(entry.port)}
                      display={`:${entry.port}`}
                      inline
                      className="font-mono font-semibold text-fluent-text"
                    />
                    <span className="text-xs bg-fluent-press text-fluent-textSecondary px-2 py-0.5 rounded">
                      {entry.protocol}
                    </span>
                    {entry.serviceName && (
                      <span className="text-sm font-medium text-fluent-text">
                        {entry.serviceName}
                      </span>
                    )}
                  </div>
                  <div className="flex gap-6 text-xs text-fluent-textSecondary flex-wrap">
                    {entry.account && (
                      <CopyableText
                        value={entry.account}
                        display={`账号: ${entry.account}`}
                        inline
                      />
                    )}
                    {entry.notes && (
                      <CopyableText
                        value={entry.notes}
                        display={`备注: ${entry.notes}`}
                        inline
                      />
                    )}
                  </div>
                </div>
                <div className="flex gap-1 ml-4">
                  <button
                    onClick={() => openEdit(entry)}
                    className="fluent-icon-btn"
                  >
                    <Edit2 size={16} />
                  </button>
                  <button
                    onClick={() => handleDelete(entry.id)}
                    className="fluent-icon-btn hover:text-fluent-danger"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Form modal */}
      {killing && (
        <div className="fluent-modal-backdrop">
          <div className="fluent-modal max-w-sm">
            <h3 className="text-lg font-semibold text-fluent-text mb-2">确认结束进程</h3>
            <p className="text-sm text-fluent-textSecondary mb-1">
              将强制结束以下进程，占用端口会被释放：
            </p>
            <div className="mt-3 mb-6 rounded-lg bg-fluent-surface border border-fluent-stroke px-3 py-2.5 text-sm space-y-1">
              <div className="flex justify-between gap-3">
                <span className="text-fluent-textTertiary">进程</span>
                <span className="text-fluent-text font-medium truncate">
                  {killing.processName || '未知'}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-fluent-textTertiary">PID</span>
                <span className="font-mono text-fluent-text">{killing.pid}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-fluent-textTertiary">端口</span>
                <span className="font-mono text-fluent-text">
                  {killing.protocol} {killing.localAddress}:{killing.localPort}
                </span>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setKilling(null)}
                disabled={killLoading}
                className="fluent-btn-ghost"
              >
                取消
              </button>
              <button
                onClick={confirmKill}
                disabled={killLoading}
                className="fluent-btn-danger"
              >
                {killLoading ? '结束中…' : '确认结束'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showForm && (
        <div className="fluent-modal-backdrop">
          <div className="fluent-modal max-w-md">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-lg font-semibold">
                {editing ? '编辑记录' : '添加端口记录'}
              </h3>
              <button
                onClick={() => setShowForm(false)}
                className="p-1 text-fluent-textTertiary hover:text-fluent-textSecondary"
              >
                <X size={20} />
              </button>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <Field label="端口">
                  <input
                    type="number"
                    value={form.port}
                    onChange={(e) =>
                      setForm({ ...form, port: parseInt(e.target.value) || 0 })
                    }
                    className="input"
                  />
                </Field>
                <Field label="协议">
                  <select
                    value={form.protocol}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        protocol: e.target.value as 'TCP' | 'UDP',
                      })
                    }
                    className="input"
                  >
                    <option value="TCP">TCP</option>
                    <option value="UDP">UDP</option>
                  </select>
                </Field>
              </div>
              <Field label="服务名称">
                <input
                  type="text"
                  value={form.serviceName}
                  onChange={(e) => setForm({ ...form, serviceName: e.target.value })}
                  placeholder="如 MySQL、Redis"
                  className="input"
                />
              </Field>
              <Field label="账号">
                <input
                  type="text"
                  value={form.account}
                  onChange={(e) => setForm({ ...form, account: e.target.value })}
                  placeholder="登录账号（可选）"
                  className="input"
                />
              </Field>
              <Field label="备注">
                <textarea
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="其他说明..."
                  rows={3}
                  className="input resize-none"
                />
              </Field>
            </div>

            <div className="flex justify-end gap-2 mt-6">
              <button
                onClick={() => setShowForm(false)}
                className="fluent-btn-ghost"
              >
                取消
              </button>
              <button
                onClick={handleSave}
                className="fluent-btn-primary"
              >
                <Check size={16} />
                保存
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}

function AddressMultiSelect({
  options,
  selected,
  onToggle,
  onClear,
  onSelectAll,
}: {
  options: string[]
  selected: string[]
  onToggle: (addr: string) => void
  onClear: () => void
  onSelectAll: () => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open])

  const label =
    selected.length === 0
      ? '全部地址'
      : selected.length === 1
        ? selected[0]
        : `已选 ${selected.length} 个地址`

  return (
    <div className="relative shrink-0" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        disabled={options.length === 0}
        className={`flex items-center gap-1.5 px-3 py-1.5 text-sm border rounded-lg bg-white transition-colors disabled:opacity-50 ${
          selected.length > 0
            ? 'border-blue-300 text-blue-700'
            : 'border-fluent-strokeStrong text-fluent-textSecondary hover:bg-fluent-surface'
        }`}
      >
        <span className="max-w-[10rem] truncate font-mono text-xs">{label}</span>
        <ChevronDown size={14} className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-1 z-30 w-64 bg-white border border-fluent-strokeStrong rounded-lg shadow-lg overflow-hidden">
          <div className="flex items-center justify-between px-3 py-2 border-b border-fluent-stroke bg-fluent-surface">
            <span className="text-xs text-fluent-textSecondary">按地址筛选（可多选）</span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onSelectAll}
                className="text-xs text-blue-600 hover:text-blue-700"
              >
                全选
              </button>
              <button
                type="button"
                onClick={onClear}
                className="text-xs text-fluent-textSecondary hover:text-fluent-text"
              >
                清空
              </button>
            </div>
          </div>
          <div className="max-h-56 overflow-y-auto py-1">
            {options.map((addr) => {
              const checked = selected.includes(addr)
              return (
                <button
                  key={addr}
                  type="button"
                  onClick={() => onToggle(addr)}
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-fluent-surface"
                >
                  <span
                    className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                      checked
                        ? 'bg-blue-500 border-blue-500 text-white'
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    {checked && <Check size={11} strokeWidth={3} />}
                  </span>
                  <span className="font-mono text-xs text-fluent-text truncate">{addr}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-medium text-fluent-textSecondary mb-1">{label}</label>
      {children}
    </div>
  )
}
