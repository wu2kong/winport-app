import { useState } from 'react'
import Sidebar from './components/Sidebar'
import Overview from './components/Overview'
import Ports from './components/Ports'
import Forwarding from './components/Forwarding'
import Web from './components/Web'
import BluetoothPage from './components/Bluetooth'
import type { TabId } from './types'

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('overview')

  return (
    <div className="flex h-screen">
      <Sidebar activeTab={activeTab} onTabChange={setActiveTab} />
      <main className="flex-1 overflow-hidden relative bg-transparent">
        <div className={activeTab === 'overview' ? 'h-full' : 'hidden'}>
          <Overview visible={activeTab === 'overview'} />
        </div>
        <div className={activeTab === 'ports' ? 'h-full' : 'hidden'}>
          <Ports />
        </div>
        <div className={activeTab === 'forwarding' ? 'h-full' : 'hidden'}>
          <Forwarding />
        </div>
        <div className={activeTab === 'web' ? 'h-full' : 'hidden'}>
          <Web />
        </div>
        <div className={activeTab === 'bluetooth' ? 'h-full' : 'hidden'}>
          <BluetoothPage visible={activeTab === 'bluetooth'} />
        </div>
      </main>
    </div>
  )
}
