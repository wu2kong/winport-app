import {
  LayoutDashboard,
  Network,
  ArrowLeftRight,
  Globe,
  Bluetooth,
} from 'lucide-react'
import type { TabId } from '../types'
import appIcon from '../../app-icon.png'

interface SidebarProps {
  activeTab: TabId
  onTabChange: (tab: TabId) => void
}

const tabs: {
  id: TabId
  label: string
  description: string
  icon: React.ReactNode
  tint: string
}[] = [
  {
    id: 'overview',
    label: '概览',
    description: '主机与网络',
    icon: <LayoutDashboard size={18} strokeWidth={1.75} />,
    tint: 'bg-[#e8f3ff] text-[#005fb8]',
  },
  {
    id: 'ports',
    label: '端口',
    description: '监听与记录',
    icon: <Network size={18} strokeWidth={1.75} />,
    tint: 'bg-[#e8f8ef] text-[#0f7b0f]',
  },
  {
    id: 'forwarding',
    label: '转发',
    description: 'SSH 隧道',
    icon: <ArrowLeftRight size={18} strokeWidth={1.75} />,
    tint: 'bg-[#fff4e5] text-[#9d5d00]',
  },
  {
    id: 'web',
    label: 'Web',
    description: '静态站点',
    icon: <Globe size={18} strokeWidth={1.75} />,
    tint: 'bg-[#f3e8ff] text-[#6b2d9b]',
  },
  {
    id: 'bluetooth',
    label: '蓝牙',
    description: '适配器与设备',
    icon: <Bluetooth size={18} strokeWidth={1.75} />,
    tint: 'bg-[#e8f3ff] text-[#005fb8]',
  },
]

export default function Sidebar({ activeTab, onTabChange }: SidebarProps) {
  return (
    <aside className="w-[260px] shrink-0 flex flex-col border-r border-fluent-stroke bg-white/55 backdrop-blur-xl">
      <div className="px-4 pt-5 pb-4">
        <div className="flex items-center gap-3 px-2">
          <img
            src={appIcon}
            alt=""
            className="w-11 h-11 rounded-fluent shadow-fluent object-cover"
          />
          <div className="min-w-0">
            <h1 className="text-[15px] font-semibold text-fluent-text truncate">WinPort</h1>
            <p className="text-xs text-fluent-textSecondary truncate">网络管理工具</p>
          </div>
        </div>
      </div>

      <nav className="flex-1 px-3 pb-3 space-y-0.5 overflow-y-auto">
        {tabs.map((tab) => {
          const active = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              className={`relative w-full flex items-center gap-3 px-3 py-2.5 rounded-fluent text-left transition-colors ${
                active
                  ? 'bg-fluent-press text-fluent-text'
                  : 'text-fluent-textSecondary hover:bg-fluent-hover hover:text-fluent-text'
              }`}
            >
              {active && (
                <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-r-full bg-fluent-accent" />
              )}
              <span className={`fluent-icon-tile ${tab.tint}`}>{tab.icon}</span>
              <span className="min-w-0">
                <span className="block text-sm font-medium truncate">{tab.label}</span>
                <span className="block text-[11px] text-fluent-textTertiary truncate">
                  {tab.description}
                </span>
              </span>
            </button>
          )
        })}
      </nav>

      <div className="px-5 py-4 border-t border-fluent-stroke">
        <p className="text-[11px] text-fluent-textTertiary">v1.0.0 · Tauri 2</p>
      </div>
    </aside>
  )
}
