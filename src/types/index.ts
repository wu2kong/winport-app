export interface NetworkInterface {
  name: string
  mac: string
  ipv4: string[]
  ipv6: string[]
  status: string
  type: string
}

export interface HostInfo {
  hostname: string
  interfaces: NetworkInterface[]
}

export interface PublicIpInfo {
  ipv4: string | null
  ipv6: string | null
}

export interface ListeningPort {
  protocol: string
  localAddress: string
  localPort: number
  pid: number
  processName: string
  state: string
}

export interface ManualPortEntry {
  id: string
  port: number
  protocol: 'TCP' | 'UDP'
  serviceName: string
  account: string
  notes: string
  createdAt: string
}

export interface TunnelConfig {
  id: string
  name: string
  type: 'ssh-local' | 'ssh-remote' | 'ssh-dynamic'
  localPort: number
  remoteHost: string
  remotePort: number
  sshHost: string
  sshPort: number
  sshUser: string
  sshKeyPath: string
  status: 'stopped' | 'running' | 'error'
  pid?: number
  errorMessage?: string
  createdAt: string
}

export interface WebSiteConfig {
  id: string
  name: string
  rootDir: string
  listenAddr: string
  listenPort: number
  /** 无 index 时是否显示目录列表 */
  listDir: boolean
  status: 'stopped' | 'running' | 'error'
  errorMessage?: string
  createdAt: string
}

export type TabId = 'overview' | 'ports' | 'forwarding' | 'web' | 'bluetooth'

export interface BluetoothAdapter {
  name: string
  status: string
  enabled: boolean
  instanceId: string
}

export interface BluetoothDevice {
  name: string
  mac: string
  status: string
  connected: boolean
  deviceType: string
}

export interface BluetoothInfo {
  adapter: BluetoothAdapter | null
  devices: BluetoothDevice[]
}
