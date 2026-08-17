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
  const [protocolFilter, setProtocolFilter] = useState<ProtocolFilter>('ALL')
  const [addressFilter, setAddressFilter] = useState<string[]>([])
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
    <div className="h-full overflow-y-auto p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-semibold text-slate-800">端口管理</h2>
          <p className="text-sm text-slate-500 mt-1">查看监听端口，手动记录服务信息</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={load}
            disabled={loading}
            className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 rounded-lg text-sm text-slate-600 hover:bg-slate-50 transition-colors disabled:opacity-50"
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            刷新
          </button>
          <button
            onClick={openAdd}
            className="flex items-center gap-2 px-4 py-2 bg-accent text-white rounded-lg text-sm hover:bg-accentHover transition-colors"
          >
            <Plus size={16} />
            添加记录
          </button>
        </div>
      </div>

      {publicIp?.ipv4 && (
        <div className="mb-4 flex items-center gap-2 px-4 py-3 bg-blue-50 border border-blue-100 rounded-xl text-sm">
          <Cloud size={16} className="text-blue-500 shrink-0" />
          <span className="text-slate-600">外网 IPv4:</span>
          <CopyableText value={publicIp.ipv4} display={publicIp.ipv4} inline mono />
          <span className="text-slate-400 text-xs ml-2">监听 0.0.0.0 的端口可通过此外网地址访问（需路由器映射）</span>
        </div>
      )}

      {/* Listening ports */}
      <section className="mb-8">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-3">
          <h3 className="text-sm font-medium text-slate-500 uppercase tracking-wide">
            系统监听端口
            {!loading && listening.length > 0 && (
              <span className="ml-2 text-slate-400 normal-case tracking-normal font-normal">
                {filteredListening.length === listening.length
                  ? `共 ${listening.length} 条`
                  : `${filteredListening.length} / ${listening.length} 条`}
              </span>
            )}
          </h3>

          <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
            <div className="flex rounded-lg border border-slate-200 bg-white p-0.5 shrink-0">
              {(['ALL', 'TCP', 'UDP'] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setProtocolFilter(item)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    protocolFilter === item
                      ? item === 'TCP'
                        ? 'bg-blue-500 text-white'
                        : item === 'UDP'
                          ? 'bg-purple-500 text-white'
                          : 'bg-slate-700 text-white'
                      : 'text-slate-500 hover:text-slate-700 hover:bg-slate-50'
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
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索地址或端口..."
                className="pl-9 pr-8 py-1.5 w-full sm:w-52 text-sm border border-slate-200 rounded-lg bg-white outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600"
                  title="清除搜索"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-50 text-slate-500 text-left">
                <th className="px-4 py-3 font-medium w-10"></th>
                <th className="px-4 py-3 font-medium">协议</th>
                <th className="px-4 py-3 font-medium">地址</th>
                <th className="px-4 py-3 font-medium">端口</th>
                <th className="px-4 py-3 font-medium">外网访问</th>
                <th className="px-4 py-3 font-medium">进程</th>
                <th className="px-4 py-3 font-medium">PID</th>
                <th className="px-4 py-3 font-medium">状态</th>
                <th className="px-4 py-3 font-medium w-20">操作</th>
              </tr>
            </thead>
            <tbody>
              {loading && listening.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                    加载中...
                  </td>
                </tr>
              ) : listening.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
                    未检测到监听端口
                  </td>
                </tr>
              ) : filteredListening.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-slate-400">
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
                    className="border-t border-slate-100 hover:bg-slate-50 group"
                  >
                    <td className="px-2 py-2.5">
                      <CopyButton
                        value={addrPort}
                        title="复制地址:端口"
                        className="opacity-60 hover:opacity-100"
                      />
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`text-xs font-medium px-2 py-0.5 rounded ${
                          p.protocol === 'TCP'
                            ? 'bg-blue-50 text-blue-600'
                            : 'bg-purple-50 text-purple-600'
                        }`}
                      >
                        {p.protocol}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <CopyableText value={p.localAddress} display={p.localAddress} inline mono />
                    </td>
                    <td className="px-4 py-2.5">
                      <CopyableText value={String(p.localPort)} display={String(p.localPort)} inline mono />
                    </td>
                    <td className="px-4 py-2.5">
                      {ext ? (
                        <CopyableText value={ext} display={ext} inline mono />
                      ) : (
                        <span className="text-slate-300 text-xs">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">{p.processName}</td>
                    <td className="px-4 py-2.5">
                      {p.pid ? (
                        <CopyableText value={String(p.pid)} display={String(p.pid)} inline />
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      {p.state && (
                        <span className="text-xs text-green-600 bg-green-50 px-2 py-0.5 rounded">
                          {p.state}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        disabled={!p.pid}
                        onClick={() => setKilling(p)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs text-red-600 hover:bg-red-50 rounded-md transition-colors disabled:opacity-30 disabled:pointer-events-none"
                        title="结束进程"
                      >
                        <Ban size={13} />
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
        <h3 className="text-sm font-medium text-slate-500 mb-3 uppercase tracking-wide">
          手动记录 ({manual.length})
        </h3>
        {manual.length === 0 ? (
          <div className="bg-white rounded-xl border border-dashed border-slate-300 p-8 text-center">
            <p className="text-slate-400 text-sm">暂无手动记录，点击「添加记录」开始</p>
          </div>
        ) : (
          <div className="grid gap-3">
            {manual.map((entry) => (
              <div
                key={entry.id}
                className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm flex items-start justify-between"
              >
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-2">
                    <CopyableText
                      value={String(entry.port)}
                      display={`:${entry.port}`}
                      inline
                      className="font-mono font-semibold text-slate-800"
                    />
                    <span className="text-xs bg-slate-100 text-slate-500 px-2 py-0.5 rounded">
                      {entry.protocol}
                    </span>
                    {entry.serviceName && (
                      <span className="text-sm font-medium text-slate-700">
                        {entry.serviceName}
                      </span>
                    )}
                  </div>
                  <div className="flex gap-6 text-xs text-slate-500 flex-wrap">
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
                    className="p-2 text-slate-400 hover:text-blue-500 hover:bg-blue-50 rounded-lg transition-colors"
                  >
                    <Edit2 size={16} />
                  </button>
                  <button
                    onClick={() => handleDelete(entry.id)}
                    className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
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
        <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm mx-4 p-6">
            <h3 className="text-lg font-semibold text-slate-800 mb-2">确认结束进程</h3>
            <p className="text-sm text-slate-500 mb-1">
              将强制结束以下进程，占用端口会被释放：
            </p>
            <div className="mt-3 mb-6 rounded-lg bg-slate-50 border border-slate-100 px-3 py-2.5 text-sm space-y-1">
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">进程</span>
                <span className="text-slate-700 font-medium truncate">
                  {killing.processName || '未知'}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">PID</span>
                <span className="font-mono text-slate-700">{killing.pid}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-slate-400">端口</span>
                <span className="font-mono text-slate-700">
                  {killing.protocol} {killing.localAddress}:{killing.localPort}
                </span>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setKilling(null)}
                disabled={killLoading}
                className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg disabled:opacity-50"
              >
                取消
              </button>
              <button
                onClick={confirmKill}
                disabled={killLoading}
                className="px-4 py-2 text-sm bg-red-500 text-white rounded-lg hover:bg-red-600 disabled:opacity-50"
              >
                {killLoading ? '结束中…' : '确认结束'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md mx-4 p-6">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-lg font-semibold">
                {editing ? '编辑记录' : '添加端口记录'}
              </h3>
              <button
                onClick={() => setShowForm(false)}
                className="p-1 text-slate-400 hover:text-slate-600"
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
                className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                取消
              </button>
              <button
                onClick={handleSave}
                className="flex items-center gap-2 px-4 py-2 bg-accent text-white text-sm rounded-lg hover:bg-accentHover"
              >
                <Check size={16} />
                保存
              </button>
            </div>
          </div>
        </div>
      )}

      <style>{`
        .input {
          width: 100%;
          padding: 0.5rem 0.75rem;
          border: 1px solid #e2e8f0;
          border-radius: 0.5rem;
          font-size: 0.875rem;
          outline: none;
          transition: border-color 0.15s;
        }
        .input:focus {
          border-color: #3b82f6;
          box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.15);
        }
      `}</style>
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
            : 'border-slate-200 text-slate-600 hover:bg-slate-50'
        }`}
      >
        <span className="max-w-[10rem] truncate font-mono text-xs">{label}</span>
        <ChevronDown size={14} className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-1 z-30 w-64 bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden">
          <div className="flex items-center justify-between px-3 py-2 border-b border-slate-100 bg-slate-50">
            <span className="text-xs text-slate-500">按地址筛选（可多选）</span>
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
                className="text-xs text-slate-500 hover:text-slate-700"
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
                  className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-slate-50"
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
                  <span className="font-mono text-xs text-slate-700 truncate">{addr}</span>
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
      <label className="block text-xs font-medium text-slate-500 mb-1">{label}</label>
      {children}
    </div>
  )
}
