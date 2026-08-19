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
  Settings2,
} from 'lucide-react'
import CopyableText from './CopyableText'
import { api } from '../api'
import { getCachedPublicIp, loadPublicIp } from '../cache/publicIp'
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

function isLoopback(addr: string): boolean {
  return addr === '127.0.0.1' || addr === '::1' || addr === 'localhost'
}

function isUnspecified(addr: string): boolean {
  return addr === '0.0.0.0' || addr === '::' || addr === '*'
}

function pickLanIpv4(ips: string[]): string | null {
  const rank = (ip: string): number => {
    if (ip.startsWith('127.')) return 99
    if (ip.startsWith('192.168.')) return 1
    if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)) return 2
    if (ip.startsWith('10.')) return 3
    if (/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ip)) return 4
    if (ip.startsWith('169.254.')) return 5
    return 6
  }
  const usable = ips.filter((ip) => rank(ip) < 99)
  usable.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
  return usable[0] ?? null
}

function normalizeExternalHost(raw: string): string {
  let value = raw.trim()
  value = value.replace(/^https?:\/\//i, '')
  value = value.split('/')[0] ?? value
  if (/^\[[^\]]+\]:\d+$/.test(value)) {
    return value.replace(/:\d+$/, '')
  }
  if ((value.match(/:/g) ?? []).length === 1 && !value.startsWith('[')) {
    const [host] = value.split(':')
    return host ?? value
  }
  return value
}

function localAccessUrl(site: WebSiteConfig): string {
  const host =
    isUnspecified(site.listenAddr) || isLoopback(site.listenAddr)
      ? '127.0.0.1'
      : site.listenAddr
  return `http://${host}:${site.listenPort}`
}

function lanAccessUrl(site: WebSiteConfig, lanIp: string | null): string | null {
  if (!lanIp) return null
  if (isLoopback(site.listenAddr)) {
    return `http://${lanIp}:${site.listenPort}`
  }
  if (!isUnspecified(site.listenAddr)) {
    return `http://${site.listenAddr}:${site.listenPort}`
  }
  return `http://${lanIp}:${site.listenPort}`
}

function externalAccessUrl(site: WebSiteConfig, externalIp: string): string | null {
  if (!externalIp) return null
  return `http://${externalIp}:${site.listenPort}`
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
  const [lanIp, setLanIp] = useState<string | null>(null)
  const [externalIp, setExternalIp] = useState('')
  const [showExternalForm, setShowExternalForm] = useState(false)
  const [externalDraft, setExternalDraft] = useState('')
  const [externalSaving, setExternalSaving] = useState(false)
  const [detectedPublicIp, setDetectedPublicIp] = useState(
    () => getCachedPublicIp()?.ipv4 ?? '',
  )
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
      .getExternalAccessIp()
      .then(setExternalIp)
      .catch(() => {})
    api
      .getHostInfo()
      .then((info) => {
        const ips = info.interfaces.flatMap((i) => i.ipv4)
        const merged = Array.from(new Set([...LISTEN_PRESETS, ...ips]))
        setAddrOptions(merged)
        setLanIp(pickLanIpv4(ips))
      })
      .catch(() => {})
    loadPublicIp()
      .then((info) => {
        if (info.ipv4) setDetectedPublicIp(info.ipv4)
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
        localAccessUrl(site),
        lanAccessUrl(site, lanIp) ?? '',
        externalAccessUrl(site, externalIp) ?? '',
      ]
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [sites, query, lanIp, externalIp])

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

  const openExternalEditor = () => {
    setExternalDraft(externalIp)
    setShowExternalForm(true)
  }

  const saveExternalIp = async (value: string) => {
    setExternalSaving(true)
    try {
      const saved = await api.setExternalAccessIp(normalizeExternalHost(value))
      setExternalIp(saved)
      setShowExternalForm(false)
    } catch (e) {
      alert(String(e))
    } finally {
      setExternalSaving(false)
    }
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
    <div className="fluent-page">
      <div className="fluent-page-header">
        <div className="min-w-0">
          <h2 className="fluent-title">Web 站点</h2>
          <p className="fluent-subtitle">托管本地静态站点（HTML / CSS / JS）</p>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
          {sites.length > 0 && (
            <>
              <button
                onClick={startAll}
                disabled={busy || !anyStopped}
                className="flex items-center gap-1.5 px-3 py-2 bg-white border border-green-200 text-green-700 rounded-fluent text-sm hover:bg-green-50 transition-colors disabled:opacity-40 disabled:pointer-events-none"
              >
                <Play size={15} />
                启动全部
              </button>
              <button
                onClick={stopAll}
                disabled={busy || !anyRunning}
                className="flex items-center gap-1.5 px-3 py-2 bg-white border border-orange-200 text-orange-600 rounded-fluent text-sm hover:bg-orange-50 transition-colors disabled:opacity-40 disabled:pointer-events-none"
              >
                <Square size={15} />
                停止全部
              </button>
            </>
          )}
          <button
            type="button"
            onClick={openExternalEditor}
            className="fluent-btn-secondary max-w-[16rem]"
            title="设置本机外网访问 IP"
          >
            <Settings2 size={15} />
            {externalIp ? (
              <span className="truncate">
                <span className="font-mono text-xs">{externalIp}</span>
              </span>
            ) : (
              '设置外网 IP'
            )}
          </button>
          <button
            onClick={openAdd}
            className="fluent-btn-primary"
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
            className="absolute left-3 top-1/2 -translate-y-1/2 text-fluent-textTertiary pointer-events-none"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索名称、目录、端口、地址…"
            className="fluent-search"
          />
        </div>
      )}

      {sites.length === 0 ? (
        <div className="fluent-empty">
          <Globe size={36} className="mx-auto text-fluent-textTertiary mb-3" />
          <p className="text-fluent-textTertiary mb-2">暂无静态站点</p>
          <p className="text-fluent-textTertiary text-sm">手动添加站点目录后即可启动本地访问</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="fluent-empty">
          <p className="text-fluent-textTertiary text-sm">没有匹配「{query}」的站点</p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((site) => {
            const busy = bulkLoading || actionLoading === site.id
            const running = site.status === 'running'
            const localUrl = localAccessUrl(site)
            const lanUrl = lanAccessUrl(site, lanIp)
            const extUrl = externalAccessUrl(site, externalIp)
            return (
              <div
                key={site.id}
                className="fluent-card overflow-hidden"
              >
                <div className="px-4 py-3">
                  <div className="flex items-center gap-2 mb-2 min-w-0">
                    <h3 className="font-medium text-fluent-text truncate text-sm">
                      {site.name || `${site.listenAddr}:${site.listenPort}`}
                    </h3>
                    <StatusBadge status={site.status} />
                    {site.listDir && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-fluent-press text-fluent-textSecondary shrink-0">
                        目录浏览
                      </span>
                    )}
                  </div>

                  <div className="space-y-2 text-xs text-fluent-textSecondary">
                    <div className="grid grid-cols-1 gap-1.5 pt-1">
                      <AccessLink label="所在目录" url={site.rootDir} />
                      <AccessLink label="监听地址" url={`${site.listenAddr}:${site.listenPort}`} />
                      <AccessLink label="本机访问" url={localUrl} />
                      <AccessLink
                        label="局域网访问"
                        url={lanUrl}
                        empty="未检测到局域网 IP"
                      />
                      <AccessLink
                        label="外网访问"
                        url={extUrl}
                        empty="未设置外网 IP"
                      />
                    </div>
                  </div>

                  {site.errorMessage && (
                    <p className="text-xs text-red-500 mt-1.5">{site.errorMessage}</p>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5 px-3 py-2 border-t border-fluent-stroke bg-fluent-surface/80">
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
        <div className="fluent-modal-backdrop">
          <div className="fluent-modal max-w-lg">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-lg font-semibold">{editing ? '编辑站点' : '新建站点'}</h3>
              <button
                onClick={() => setShowForm(false)}
                className="p-1 text-fluent-textTertiary hover:text-fluent-textSecondary"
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
                    className="px-3 border border-fluent-strokeStrong rounded-fluent hover:bg-fluent-hover"
                    title="选择目录"
                  >
                    <FolderOpen size={16} className="text-fluent-textTertiary" />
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

              <label className="flex items-start gap-3 p-3 rounded-fluent border border-fluent-strokeStrong bg-fluent-surface cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.listDir !== false}
                  onChange={(e) => setForm({ ...form, listDir: e.target.checked })}
                  className="mt-0.5"
                />
                <span>
                  <span className="block text-sm font-medium text-fluent-text">启用目录浏览</span>
                  <span className="block text-xs text-fluent-textSecondary mt-0.5">
                    无 index.html 时列出目录中的文件，用作静态文件服务器
                  </span>
                </span>
              </label>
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

      {showExternalForm && (
        <div className="fluent-modal-backdrop">
          <div className="fluent-modal max-w-md">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-lg font-semibold">本机外网访问 IP</h3>
              <button
                onClick={() => setShowExternalForm(false)}
                className="p-1 text-fluent-textTertiary hover:text-fluent-textSecondary"
              >
                <X size={20} />
              </button>
            </div>
            <p className="text-sm text-fluent-textSecondary mb-4">
              用于生成站点的外网访问链接。需路由器做端口映射，且站点监听 0.0.0.0 才能从外网访问。
            </p>
            <Field label="外网 IP 或域名">
              <input
                type="text"
                value={externalDraft}
                onChange={(e) => setExternalDraft(e.target.value)}
                placeholder="例如 203.0.113.10"
                className="input font-mono"
                autoFocus
              />
            </Field>
            {detectedPublicIp && detectedPublicIp !== externalDraft && (
              <button
                type="button"
                onClick={() => setExternalDraft(detectedPublicIp)}
                className="mb-4 text-xs text-fluent-accent hover:underline"
              >
                填入检测到的公网 IP：{detectedPublicIp}
              </button>
            )}
            <div className="flex justify-end gap-2 mt-2">
              <button
                onClick={() => saveExternalIp('')}
                disabled={externalSaving || !externalIp}
                className="fluent-btn-ghost mr-auto"
              >
                清除
              </button>
              <button
                onClick={() => setShowExternalForm(false)}
                disabled={externalSaving}
                className="fluent-btn-ghost"
              >
                取消
              </button>
              <button
                onClick={() => saveExternalIp(externalDraft)}
                disabled={externalSaving}
                className="fluent-btn-primary"
              >
                <Check size={16} />
                保存
              </button>
            </div>
          </div>
        </div>
      )}

      {deleting && (
        <div className="fluent-modal-backdrop">
          <div className="fluent-modal max-w-sm">
            <h3 className="text-lg font-semibold text-fluent-text mb-2">确认删除</h3>
            <p className="text-sm text-fluent-textSecondary mb-6">
              确定删除站点「{deleting.name || `${deleting.listenAddr}:${deleting.listenPort}`}」吗？此操作不可恢复。
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setDeleting(null)}
                className="fluent-btn-ghost"
              >
                取消
              </button>
              <button
                onClick={confirmDelete}
                className="fluent-btn-danger"
              >
                删除
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}

function AccessLink({
  label,
  url,
  empty,
}: {
  label: string
  url: string | null
  empty?: string
}) {
  return (
    <div className="flex items-start gap-2 min-w-0">
      <span className="shrink-0 w-[4.5rem] text-fluent-textTertiary pt-px">{label}</span>
      {url ? (
        <CopyableText value={url} mono className="min-w-0 flex-1" />
      ) : (
        <span className="text-fluent-textTertiary">{empty || '—'}</span>
      )}
    </div>
  )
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
    default: 'text-fluent-textSecondary hover:bg-white hover:text-fluent-text border-fluent-strokeStrong',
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
    running: 'fluent-badge-ok',
    stopped: 'fluent-badge-muted',
    error: 'fluent-badge-danger',
  }
  const labels: Record<string, string> = {
    running: '运行中',
    stopped: '已停止',
    error: '错误',
  }
  return (
    <span
      className={`text-[10px] shrink-0 ${styles[status] || styles.stopped}`}
    >
      {labels[status] || status}
    </span>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mb-3">
      <label className="block text-xs font-medium text-fluent-textSecondary mb-1">{label}</label>
      {children}
    </div>
  )
}
