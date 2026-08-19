import { invoke } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import type {
  HostInfo,
  ListeningPort,
  ManualPortEntry,
  TunnelConfig,
  WebSiteConfig,
  BluetoothInfo,
  BluetoothAdapter,
  PublicIpInfo,
} from './types'

export const api = {
  getHostInfo: () => invoke<HostInfo>('get_host_info'),
  getPublicIps: () => invoke<PublicIpInfo>('get_public_ips'),
  getListeningPorts: () => invoke<ListeningPort[]>('get_listening_ports'),
  killProcess: (pid: number) => invoke<void>('kill_process', { pid }),
  getManualPorts: () => invoke<ManualPortEntry[]>('get_manual_ports'),
  saveManualPort: (entry: ManualPortEntry) =>
    invoke<void>('save_manual_port', { entry }),
  deleteManualPort: (id: string) => invoke<void>('delete_manual_port', { id }),
  getTunnels: () => invoke<TunnelConfig[]>('get_tunnels'),
  saveTunnel: (tunnel: TunnelConfig) => invoke<void>('save_tunnel', { tunnel }),
  deleteTunnel: (id: string) => invoke<void>('delete_tunnel', { id }),
  startTunnel: (id: string) => invoke<TunnelConfig>('start_tunnel', { id }),
  stopTunnel: (id: string) => invoke<TunnelConfig>('stop_tunnel', { id }),
  getExternalAccessIp: () => invoke<string>('get_external_access_ip'),
  setExternalAccessIp: (ip: string) =>
    invoke<string>('set_external_access_ip', { ip }),
  getSites: () => invoke<WebSiteConfig[]>('get_sites'),
  saveSite: (site: WebSiteConfig) => invoke<void>('save_site', { site }),
  deleteSite: (id: string) => invoke<void>('delete_site', { id }),
  setSiteListDir: (id: string, enabled: boolean) =>
    invoke<WebSiteConfig>('set_site_list_dir', { id, enabled }),
  startSite: (id: string) => invoke<WebSiteConfig>('start_site', { id }),
  stopSite: (id: string) => invoke<WebSiteConfig>('stop_site', { id }),
  restartSite: (id: string) => invoke<WebSiteConfig>('restart_site', { id }),
  openSiteDir: (id: string) => invoke<void>('open_site_dir', { id }),
  openSiteWeb: (id: string) => invoke<void>('open_site_web', { id }),
  getBluetoothInfo: () => invoke<BluetoothInfo>('get_bluetooth_info'),
  setBluetoothEnabled: (enabled: boolean) =>
    invoke<BluetoothAdapter>('set_bluetooth_enabled', { enabled }),
  openBluetoothSettings: () => invoke<void>('open_bluetooth_settings'),
  selectFile: async () => {
    const result = await open({
      multiple: false,
      filters: [{ name: 'All Files', extensions: ['*'] }],
    })
    return typeof result === 'string' ? result : null
  },
  selectDirectory: async () => {
    const result = await open({
      directory: true,
      multiple: false,
    })
    return typeof result === 'string' ? result : null
  },
}
