import { useEffect, useState } from 'react'
import {
  Plus,
  Play,
  Square,
  Trash2,
  Edit2,
  X,
  Check,
  FolderOpen,
} from 'lucide-react'
import CopyButton from './CopyButton'
import CopyableText from './CopyableText'
import { api } from '../api'
import type { TunnelConfig } from '../types'

const emptyTunnel = (): TunnelConfig => ({
  id: crypto.randomUUID(),
  name: '',
  type: 'ssh-local',
  localPort: 8080,
  remoteHost: '127.0.0.1',
  remotePort: 80,
  sshHost: '',
  sshPort: 22,
  sshUser: 'root',
  sshKeyPath: '',
  status: 'stopped',
  createdAt: new Date().toISOString(),
})

const typeLabels: Record<string, string> = {
  'ssh-local': '本地转发 (-L)',
  'ssh-remote': '远程转发 (-R)',
  'ssh-dynamic': '动态代理 (-D)',
}

function buildSshCommand(tunnel: TunnelConfig): string {
  const parts = ['ssh', '-N', '-p', String(tunnel.sshPort)]
  if (tunnel.sshKeyPath) parts.push('-i', tunnel.sshKeyPath)
  if (tunnel.type === 'ssh-local') {
    parts.push('-L', `${tunnel.localPort}:${tunnel.remoteHost}:${tunnel.remotePort}`)
  } else if (tunnel.type === 'ssh-remote') {
    parts.push('-R', `${tunnel.localPort}:${tunnel.remoteHost}:${tunnel.remotePort}`)
  } else {
    parts.push('-D', String(tunnel.localPort))
  }
  parts.push(`${tunnel.sshUser}@${tunnel.sshHost}`)
  return parts.join(' ')
}

export default function Forwarding() {
  const [tunnels, setTunnels] = useState<TunnelConfig[]>([])
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<TunnelConfig | null>(null)
  const [form, setForm] = useState<TunnelConfig>(emptyTunnel())
  const [actionLoading, setActionLoading] = useState<string | null>(null)

  const load = async () => {
    try {
      const data = await api.getTunnels()
      setTunnels(data)
    } catch (e) {
      console.error(e)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const openAdd = () => {
    setForm(emptyTunnel())
    setEditing(null)
    setShowForm(true)
  }

  const openEdit = (tunnel: TunnelConfig) => {
    if (tunnel.status === 'running') return
    setForm({ ...tunnel })
    setEditing(tunnel)
    setShowForm(true)
  }

  const handleSave = async () => {
    if (!form.name.trim()) {
      form.name = `${form.sshHost}:${form.localPort}`
    }
    await api.saveTunnel(form)
    setShowForm(false)
    load()
  }

  const handleDelete = async (id: string) => {
    setActionLoading(id)
    try {
      await api.deleteTunnel(id)
      load()
    } finally {
      setActionLoading(null)
    }
  }

  const handleStart = async (id: string) => {
    setActionLoading(id)
    try {
      await api.startTunnel(id)
      load()
    } catch (e) {
      alert(String(e))
    } finally {
      setActionLoading(null)
    }
  }

  const handleStop = async (id: string) => {
    setActionLoading(id)
    try {
      await api.stopTunnel(id)
      load()
    } finally {
      setActionLoading(null)
    }
  }

  const selectKeyFile = async () => {
    const path = await api.selectFile()
    if (path) setForm({ ...form, sshKeyPath: path })
  }

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-semibold text-slate-800">端口转发</h2>
          <p className="text-sm text-slate-500 mt-1">通过 SSH 隧道进行端口转发</p>
        </div>
        <button
          onClick={openAdd}
          className="flex items-center gap-2 px-4 py-2 bg-accent text-white rounded-lg text-sm hover:bg-accentHover transition-colors"
        >
          <Plus size={16} />
          新建隧道
        </button>
      </div>

      {tunnels.length === 0 ? (
        <div className="bg-white rounded-xl border border-dashed border-slate-300 p-12 text-center">
          <p className="text-slate-400 mb-2">暂无转发隧道</p>
          <p className="text-slate-400 text-sm">
            需要系统已安装 OpenSSH 客户端（Windows 10+ 自带）
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {tunnels.map((tunnel) => (
            <div
              key={tunnel.id}
              className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm"
            >
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <div className="flex items-center gap-3 mb-2">
                    <h3 className="font-medium text-slate-800">
                      {tunnel.name || `${tunnel.sshHost}:${tunnel.localPort}`}
                    </h3>
                    <StatusBadge status={tunnel.status} />
                    <span className="text-xs bg-slate-100 text-slate-500 px-2 py-0.5 rounded">
                      {typeLabels[tunnel.type]}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-x-8 gap-y-1.5 text-xs text-slate-500">
                    <div className="flex items-center gap-1">
                      <span>SSH:</span>
                      <CopyableText
                        value={`${tunnel.sshUser}@${tunnel.sshHost}:${tunnel.sshPort}`}
                        display={`${tunnel.sshUser}@${tunnel.sshHost}:${tunnel.sshPort}`}
                        inline
                        mono
                      />
                    </div>
                    <div className="flex items-center gap-1">
                      <span>本地端口:</span>
                      <CopyableText
                        value={String(tunnel.localPort)}
                        display={String(tunnel.localPort)}
                        inline
                        mono
                      />
                    </div>
                    {tunnel.type !== 'ssh-dynamic' && (
                      <>
                        <div className="flex items-center gap-1">
                          <span>远程主机:</span>
                          <CopyableText value={tunnel.remoteHost} display={tunnel.remoteHost} inline mono />
                        </div>
                        <div className="flex items-center gap-1">
                          <span>远程端口:</span>
                          <CopyableText
                            value={String(tunnel.remotePort)}
                            display={String(tunnel.remotePort)}
                            inline
                            mono
                          />
                        </div>
                      </>
                    )}
                    {tunnel.sshKeyPath && (
                      <div className="col-span-2 flex items-center gap-1 min-w-0">
                        <span className="shrink-0">密钥:</span>
                        <CopyableText value={tunnel.sshKeyPath} mono className="flex-1 min-w-0" />
                      </div>
                    )}
                    <div className="col-span-2 flex items-center gap-1 mt-1 pt-1 border-t border-slate-100">
                      <span className="shrink-0 text-slate-400">命令:</span>
                      <CopyableText
                        value={buildSshCommand(tunnel)}
                        mono
                        className="flex-1 min-w-0"
                      />
                    </div>
                  </div>

                  {tunnel.errorMessage && (
                    <p className="text-xs text-red-500 mt-2">{tunnel.errorMessage}</p>
                  )}
                </div>

                <div className="flex gap-1 ml-4 shrink-0">
                  <CopyButton
                    value={buildSshCommand(tunnel)}
                    title="复制 SSH 命令"
                    className="text-slate-400"
                  />
                  {tunnel.status === 'running' ? (
                    <button
                      onClick={() => handleStop(tunnel.id)}
                      disabled={actionLoading === tunnel.id}
                      className="p-2 text-orange-500 hover:bg-orange-50 rounded-lg transition-colors disabled:opacity-50"
                      title="停止"
                    >
                      <Square size={16} />
                    </button>
                  ) : (
                    <button
                      onClick={() => handleStart(tunnel.id)}
                      disabled={actionLoading === tunnel.id}
                      className="p-2 text-green-500 hover:bg-green-50 rounded-lg transition-colors disabled:opacity-50"
                      title="启动"
                    >
                      <Play size={16} />
                    </button>
                  )}
                  <button
                    onClick={() => openEdit(tunnel)}
                    disabled={tunnel.status === 'running'}
                    className="p-2 text-slate-400 hover:text-blue-500 hover:bg-blue-50 rounded-lg transition-colors disabled:opacity-30"
                  >
                    <Edit2 size={16} />
                  </button>
                  <button
                    onClick={() => handleDelete(tunnel.id)}
                    disabled={actionLoading === tunnel.id}
                    className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors disabled:opacity-50"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 bg-black/30 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-lg mx-4 p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-lg font-semibold">
                {editing ? '编辑隧道' : '新建转发隧道'}
              </h3>
              <button
                onClick={() => setShowForm(false)}
                className="p-1 text-slate-400 hover:text-slate-600"
              >
                <X size={20} />
              </button>
            </div>

            <div className="space-y-4">
              <Field label="名称">
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="给隧道起个名字"
                  className="input"
                />
              </Field>

              <Field label="转发类型">
                <select
                  value={form.type}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      type: e.target.value as TunnelConfig['type'],
                    })
                  }
                  className="input"
                >
                  <option value="ssh-local">本地转发 (-L)</option>
                  <option value="ssh-remote">远程转发 (-R)</option>
                  <option value="ssh-dynamic">动态代理 (-D)</option>
                </select>
              </Field>

              <div className="border-t border-slate-100 pt-4">
                <p className="text-xs font-medium text-slate-400 mb-3 uppercase">
                  SSH 连接
                </p>
                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2">
                    <Field label="SSH 主机">
                      <input
                        type="text"
                        value={form.sshHost}
                        onChange={(e) =>
                          setForm({ ...form, sshHost: e.target.value })
                        }
                        placeholder="example.com"
                        className="input"
                      />
                    </Field>
                  </div>
                  <Field label="SSH 端口">
                    <input
                      type="number"
                      value={form.sshPort}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          sshPort: parseInt(e.target.value) || 22,
                        })
                      }
                      className="input"
                    />
                  </Field>
                </div>
                <Field label="SSH 用户">
                  <input
                    type="text"
                    value={form.sshUser}
                    onChange={(e) =>
                      setForm({ ...form, sshUser: e.target.value })
                    }
                    className="input"
                  />
                </Field>
                <Field label="SSH 密钥（可选）">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={form.sshKeyPath}
                      onChange={(e) =>
                        setForm({ ...form, sshKeyPath: e.target.value })
                      }
                      placeholder="私钥文件路径"
                      className="input flex-1"
                    />
                    <button
                      onClick={selectKeyFile}
                      className="px-3 border border-slate-200 rounded-lg hover:bg-slate-50"
                    >
                      <FolderOpen size={16} className="text-slate-400" />
                    </button>
                  </div>
                </Field>
              </div>

              <div className="border-t border-slate-100 pt-4">
                <p className="text-xs font-medium text-slate-400 mb-3 uppercase">
                  转发配置
                </p>
                <Field label="本地端口">
                  <input
                    type="number"
                    value={form.localPort}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        localPort: parseInt(e.target.value) || 0,
                      })
                    }
                    className="input"
                  />
                </Field>
                {form.type !== 'ssh-dynamic' && (
                  <div className="grid grid-cols-3 gap-3">
                    <div className="col-span-2">
                      <Field label="远程主机">
                        <input
                          type="text"
                          value={form.remoteHost}
                          onChange={(e) =>
                            setForm({ ...form, remoteHost: e.target.value })
                          }
                          className="input"
                        />
                      </Field>
                    </div>
                    <Field label="远程端口">
                      <input
                        type="number"
                        value={form.remotePort}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            remotePort: parseInt(e.target.value) || 0,
                          })
                        }
                        className="input"
                      />
                    </Field>
                  </div>
                )}
              </div>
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
        }
        .input:focus {
          border-color: #3b82f6;
          box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.15);
        }
      `}</style>
    </div>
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
    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${styles[status] || styles.stopped}`}>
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
