import { useEffect, useMemo, useState } from 'react'
import {
  Plus,
  Play,
  Square,
  Trash2,
  Edit2,
  X,
  Check,
  FolderOpen,
  ExternalLink,
  RotateCcw,
  Globe,
  Search,
  ListTree,
} from 'lucide-react'
import CopyableText from './CopyableText'
import { api } from '../api'
import type { WebSiteConfig } from '../types'

const LISTEN_PRESETS = ['127.0.0.1', '0.0.0.0'] as const

const emptySite = (): WebSiteConfig => ({
  id: crypto.randomUUID(),
  name: '',
  rootDir: '',
  listenAddr: '127.0.0.1',
  listenPort: 8080,
  listDir: true,
  status: 'stopped',
  createdAt: new Date().toISOString(),
})

function normalizeSite(site: WebSiteConfig): WebSiteConfig {
  return { ...site, listDir: site.listDir !== false }
}

export default function Web() {
  const [sites, setSites] = useState<WebSiteConfig[]>([])
  const [query, setQuery] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<WebSiteConfig | null>(null)
  const [form, setForm] = useState<WebSiteConfig>(emptySite())
  const [actionLoading, setActionLoading] = useState<string | null>(null)
  const [bulkLoading, setBulkLoading] = useState(false)
  const [addrOptions, setAddrOptions] = useState<string[]>([...LISTEN_PRESETS])
  const [deleting, setDeleting] = useState<WebSiteConfig | null>(null)

  const load = async () => {
    try {
      const data = await api.getSites()
      setSites(data.map(normalizeSite))
    } catch (e) {
      console.error(e)
    }
  }

  useEffect(() => {
    load()
    api
      .getHostInfo()
      .then((info) => {
        const ips = info.interfaces.flatMap((i) => i.ipv4)
        const merged = Array.from(new Set([...LISTEN_PRESETS, ...ips]))
        setAddrOptions(merged)
      })
      .catch(() => {})
  }, [])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return sites
    return sites.filter((site) => {
      const hay = [
        site.name,
        site.rootDir,
        site.listenAddr,
        String(site.listenPort),
        siteUrl(site),
      ]
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [sites, query])

  const openAdd = () => {
    setForm(emptySite())
    setEditing(null)
    setShowForm(true)
  }

  const openEdit = (site: WebSiteConfig) => {
    if (site.status === 'running') return
    setForm(normalizeSite({ ...site }))
    setEditing(site)
    setShowForm(true)
  }

  const handleSave = async () => {
    if (!form.rootDir.trim()) {
      alert('请选择站点目录')
      return
    }
    if (!form.listenPort || form.listenPort < 1 || form.listenPort > 65535) {
      alert('请填写有效端口')
      return
    }
    const payload = {
      ...form,
      name: form.name.trim() || `${form.listenAddr}:${form.listenPort}`,
      rootDir: form.rootDir.trim(),
      listenAddr: form.listenAddr.trim() || '127.0.0.1',
      listDir: form.listDir !== false,
    }
    try {
      await api.saveSite(payload)
      setShowForm(false)
      load()
    } catch (e) {
      alert(String(e))
    }
  }

  const withAction = async (id: string, fn: () => Promise<unknown>) => {
    setActionLoading(id)
    try {
      await fn()
      await load()
    } catch (e) {
      alert(String(e))
      await load()
    } finally {
      setActionLoading(null)
    }
  }

  const selectDirectory = async () => {
    const path = await api.selectDirectory()
    if (path) setForm({ ...form, rootDir: path })
  }

  const askDelete = (site: WebSiteConfig) => {
    if (site.status === 'running') return
    setDeleting(site)
  }

  const confirmDelete = async () => {
    if (!deleting) return
    const id = deleting.id
    setDeleting(null)
    await withAction(id, () => api.deleteSite(id))
  }

  const toggleListDir = async (site: WebSiteConfig) => {
    await withAction(site.id, () => api.setSiteListDir(site.id, !site.listDir))
  }

  const startAll = async () => {
    const targets = sites.filter((s) => s.status !== 'running')
    if (targets.length === 0) return
    setBulkLoading(true)
    const errors: string[] = []
    try {
      for (const site of targets) {
        try {
          await api.startSite(site.id)
        } catch (e) {
          errors.push(`${site.name || site.listenPort}: ${String(e)}`)
        }
      }
      await load()
      if (errors.length) alert(`部分站点启动失败：\n${errors.join('\n')}`)
    } finally {
      setBulkLoading(false)
    }
  }

  const stopAll = async () => {
    const targets = sites.filter((s) => s.status === 'running')
    if (targets.length === 0) return
    setBulkLoading(true)
    try {
      for (const site of targets) {
        try {
          await api.stopSite(site.id)
        } catch (e) {
          console.error(e)
        }
      }
      await load()
    } finally {
      setBulkLoading(false)
    }
  }

  const anyRunning = sites.some((s) => s.status === 'running')
  const anyStopped = sites.some((s) => s.status !== 'running')
  const busy = bulkLoading || actionLoading !== null

  const formAddrOptions = useMemo(() => {
    if (form.listenAddr && !addrOptions.includes(form.listenAddr)) {
      return [form.listenAddr, ...addrOptions]
    }
    return addrOptions
  }, [addrOptions, form.listenAddr])

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="flex items-center justify-between gap-4 mb-4">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold text-slate-800">Web 站点</h2>
          <p className="text-sm text-slate-500 mt-0.5">托管本地静态站点（HTML / CSS / JS）</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {sites.length > 0 && (
            <>
              <button
                onClick={startAll}
                disabled={busy || !anyStopped}
                className="flex items-center gap-1.5 px-3 py-2 bg-white border border-green-200 text-green-700 rounded-lg text-sm hover:bg-green-50 transition-colors disabled:opacity-40 disabled:pointer-events-none"
              >
                <Play size={15} />
                启动全部
              </button>
              <button
                onClick={stopAll}
                disabled={busy || !anyRunning}
                className="flex items-center gap-1.5 px-3 py-2 bg-white border border-orange-200 text-orange-600 rounded-lg text-sm hover:bg-orange-50 transition-colors disabled:opacity-40 disabled:pointer-events-none"
              >
                <Square size={15} />
                停止全部
              </button>
            </>
          )}
          <button
            onClick={openAdd}
            className="flex items-center gap-2 px-4 py-2 bg-accent text-white rounded-lg text-sm hover:bg-accentHover transition-colors"
          >
            <Plus size={16} />
            新建站点
          </button>
        </div>
      </div>

      {sites.length > 0 && (
        <div className="relative mb-4">
          <Search
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索名称、目录、端口、地址…"
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-500/15"
          />
        </div>
      )}

      {sites.length === 0 ? (
        <div className="bg-white rounded-xl border border-dashed border-slate-300 p-12 text-center">
          <Globe size={36} className="mx-auto text-slate-300 mb-3" />
          <p className="text-slate-400 mb-2">暂无静态站点</p>
          <p className="text-slate-400 text-sm">手动添加站点目录后即可启动本地访问</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-xl border border-dashed border-slate-300 p-10 text-center">
          <p className="text-slate-400 text-sm">没有匹配「{query}」的站点</p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((site) => {
            const busy = bulkLoading || actionLoading === site.id
            const running = site.status === 'running'
            const url = siteUrl(site)
            return (
              <div
                key={site.id}
                className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden"
              >
                <div className="px-4 py-3">
                  <div className="flex items-center gap-2 mb-2 min-w-0">
                    <h3 className="font-medium text-slate-800 truncate text-sm">
                      {site.name || `${site.listenAddr}:${site.listenPort}`}
                    </h3>
                    <StatusBadge status={site.status} />
                    {site.listDir && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 shrink-0">
                        目录浏览
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,1fr)] gap-x-4 gap-y-1 text-xs text-slate-500">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="shrink-0 text-slate-400">目录</span>
                      <CopyableText value={site.rootDir} mono className="min-w-0" />
                    </div>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="shrink-0 text-slate-400">监听</span>
                      <CopyableText
                        value={`${site.listenAddr}:${site.listenPort}`}
                        display={`${site.listenAddr}:${site.listenPort}`}
                        inline
                        mono
                      />
                    </div>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="shrink-0 text-slate-400">访问</span>
                      <CopyableText value={url} mono className="min-w-0" />
                    </div>
                  </div>

                  {site.errorMessage && (
                    <p className="text-xs text-red-500 mt-1.5">{site.errorMessage}</p>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5 px-3 py-2 border-t border-slate-100 bg-slate-50/80">
                  <ActionButton
                    icon={<FolderOpen size={13} />}
                    label="打开目录"
                    disabled={busy}
                    onClick={() => withAction(site.id, () => api.openSiteDir(site.id))}
                  />
                  <ActionButton
                    icon={<ExternalLink size={13} />}
                    label="打开 Web"
                    disabled={busy || !running}
                    onClick={() => withAction(site.id, () => api.openSiteWeb(site.id))}
                  />
                  {running ? (
                    <ActionButton
                      icon={<Square size={13} />}
                      label="停止"
                      tone="warn"
                      disabled={busy}
                      onClick={() => withAction(site.id, () => api.stopSite(site.id))}
                    />
                  ) : (
                    <ActionButton
                      icon={<Play size={13} />}
                      label="启动"
                      tone="success"
                      disabled={busy}
                      onClick={() => withAction(site.id, () => api.startSite(site.id))}
                    />
                  )}
                  <ActionButton
                    icon={<RotateCcw size={13} />}
                    label="重启"
                    disabled={busy}
                    onClick={() => withAction(site.id, () => api.restartSite(site.id))}
                  />
                  <ActionButton
                    icon={<ListTree size={13} />}
                    label={site.listDir ? '目录浏览·开' : '目录浏览·关'}
                    tone={site.listDir ? 'success' : 'default'}
                    disabled={busy}
                    onClick={() => toggleListDir(site)}
                  />
                  <ActionButton
                    icon={<Edit2 size={13} />}
                    label="编辑"
                    disabled={running}
                    onClick={() => openEdit(site)}
                  />
                  <ActionButton
                    icon={<Trash2 size={13} />}
                    label="删除"
                    tone="danger"
                    disabled={busy || running}
                    onClick={() => askDelete(site)}
                  />
                </div>
              </div>
            )
          })}
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-lg mx-4 p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-lg font-semibold">{editing ? '编辑站点' : '新建站点'}</h3>
              <button
                onClick={() => setShowForm(false)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X size={20} />
              </button>
            </div>

            <div className="space-y-4">
              <Field label="站点名称">
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="例如：文档站 / 演示页"
                  className="input"
                />
              </Field>

              <Field label="站点目录">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={form.rootDir}
                    onChange={(e) => setForm({ ...form, rootDir: e.target.value })}
                    placeholder="选择静态文件所在目录"
                    className="input flex-1"
                  />
                  <button
                    onClick={selectDirectory}
                    className="px-3 border border-slate-200 rounded-lg hover:bg-slate-50"
                    title="选择目录"
                  >
                    <FolderOpen size={16} className="text-slate-400" />
                  </button>
                </div>
              </Field>

              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <Field label="监听地址">
                    <select
                      value={form.listenAddr}
                      onChange={(e) => setForm({ ...form, listenAddr: e.target.value })}
                      className="input"
                    >
                      {formAddrOptions.map((addr) => (
                        <option key={addr} value={addr}>
                          {addr}
                          {addr === '0.0.0.0'
                            ? '（所有网卡）'
                            : addr === '127.0.0.1'
                              ? '（本机）'
                              : ''}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                <Field label="监听端口">
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={form.listenPort}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        listenPort: parseInt(e.target.value) || 0,
                      })
                    }
                    className="input"
                  />
                </Field>
              </div>

              <label className="flex items-start gap-3 p-3 rounded-lg border border-slate-200 bg-slate-50 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.listDir !== false}
                  onChange={(e) => setForm({ ...form, listDir: e.target.checked })}
                  className="mt-0.5"
                />
                <span>
                  <span className="block text-sm font-medium text-slate-700">启用目录浏览</span>
                  <span className="block text-xs text-slate-500 mt-0.5">
                    无 index.html 时列出目录中的文件，用作静态文件服务器
                  </span>
                </span>
              </label>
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

      {deleting && (
        <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm mx-4 p-6">
            <h3 className="text-lg font-semibold text-slate-800 mb-2">确认删除</h3>
            <p className="text-sm text-slate-500 mb-6">
              确定删除站点「{deleting.name || `${deleting.listenAddr}:${deleting.listenPort}`}」吗？此操作不可恢复。
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setDeleting(null)}
                className="px-4 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                取消
              </button>
              <button
                onClick={confirmDelete}
                className="px-4 py-2 text-sm bg-red-500 text-white rounded-lg hover:bg-red-600"
              >
                删除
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
        }
        .input:focus {
          border-color: #3b82f6;
          box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.15);
        }
      `}</style>
    </div>
  )
}

function siteUrl(site: WebSiteConfig): string {
  const host = site.listenAddr === '0.0.0.0' ? '127.0.0.1' : site.listenAddr
  return `http://${host}:${site.listenPort}`
}

function ActionButton({
  icon,
  label,
  onClick,
  disabled,
  tone = 'default',
}: {
  icon: React.ReactNode
  label: string
  onClick: () => void
  disabled?: boolean
  tone?: 'default' | 'success' | 'warn' | 'danger'
}) {
  const tones: Record<string, string> = {
    default: 'text-slate-600 hover:bg-white hover:text-slate-800 border-slate-200',
    success: 'text-green-700 hover:bg-green-50 border-green-200',
    warn: 'text-orange-600 hover:bg-orange-50 border-orange-200',
    danger: 'text-red-600 hover:bg-red-50 border-red-200',
  }
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border bg-white transition-colors disabled:opacity-40 disabled:pointer-events-none ${tones[tone]}`}
    >
      {icon}
      {label}
    </button>
  )
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    running: 'bg-green-50 text-green-600',
    stopped: 'bg-slate-100 text-slate-500',
    error: 'bg-red-50 text-red-500',
  }
  const labels: Record<string, string> = {
    running: '运行中',
    stopped: '已停止',
    error: '错误',
  }
  return (
    <span
      className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium shrink-0 ${styles[status] || styles.stopped}`}
    >
      {labels[status] || status}
    </span>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mb-3">
      <label className="block text-xs font-medium text-slate-500 mb-1">{label}</label>
      {children}
    </div>
  )
}
