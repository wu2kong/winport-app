import { LayoutDashboard, Network, ArrowLeftRight, Globe, Bluetooth } from 'lucide-react'
import type { TabId } from '../types'

interface SidebarProps {
  activeTab: TabId
  onTabChange: (tab: TabId) => void
}

const tabs: { id: TabId; label: string; icon: React.ReactNode }[] = [
  { id: 'overview', label: '概览', icon: <LayoutDashboard size={20} /> },
  { id: 'ports', label: '端口', icon: <Network size={20} /> },
  { id: 'forwarding', label: '转发', icon: <ArrowLeftRight size={20} /> },
  { id: 'web', label: 'Web', icon: <Globe size={20} /> },
  { id: 'bluetooth', label: '蓝牙', icon: <Bluetooth size={20} /> },
]

export default function Sidebar({ activeTab, onTabChange }: SidebarProps) {
  return (
    <aside className="w-56 bg-sidebar flex flex-col shrink-0">
      <div className="px-5 py-6 border-b border-slate-700/50">
        <h1 className="text-white text-lg font-semibold tracking-tight">WinPort</h1>
        <p className="text-slate-400 text-xs mt-1">网络管理工具</p>
      </div>

      <nav className="flex-1 py-4 px-3">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => onTabChange(tab.id)}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors mb-1 ${
              activeTab === tab.id
                ? 'bg-accent text-white'
                : 'text-slate-300 hover:bg-sidebarHover hover:text-white'
            }`}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </nav>

      <div className="px-5 py-4 border-t border-slate-700/50">
        <p className="text-slate-500 text-xs">v1.0.0 · Tauri</p>
      </div>
    </aside>
  )
}
