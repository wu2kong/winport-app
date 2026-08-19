use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkInterface {
    pub name: String,
    pub mac: String,
    pub ipv4: Vec<String>,
    pub ipv6: Vec<String>,
    pub status: String,
    #[serde(rename = "type")]
    pub interface_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostInfo {
    pub hostname: String,
    pub interfaces: Vec<NetworkInterface>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListeningPort {
    pub protocol: String,
    pub local_address: String,
    pub local_port: u16,
    pub pid: u32,
    pub process_name: String,
    pub state: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManualPortEntry {
    pub id: String,
    pub port: u16,
    pub protocol: String,
    pub service_name: String,
    pub account: String,
    pub notes: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TunnelConfig {
    pub id: String,
    pub name: String,
    #[serde(rename = "type")]
    pub tunnel_type: String,
    pub local_port: u16,
    pub remote_host: String,
    pub remote_port: u16,
    pub ssh_host: String,
    pub ssh_port: u16,
    pub ssh_user: String,
    pub ssh_key_path: String,
    pub status: String,
    pub pid: Option<u32>,
    pub error_message: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
struct AppData {
    manual_ports: Vec<ManualPortEntry>,
    tunnels: Vec<TunnelConfig>,
    #[serde(default)]
    sites: Vec<crate::web::WebSiteConfig>,
    /// 用于生成站点外网访问链接的公网 IP / 域名。
    #[serde(default)]
    external_access_ip: String,
}

pub struct AppState {
    pub data: Mutex<AppData>,
    pub tunnel_pids: Mutex<HashMap<String, u32>>,
    pub sites: crate::web::SiteManager,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            data: Mutex::new(AppData::default()),
            tunnel_pids: Mutex::new(HashMap::new()),
            sites: crate::web::SiteManager::default(),
        }
    }
}

fn data_file(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("winport-data.json"))
}

fn load_data(app: &AppHandle, state: &State<AppState>) -> Result<(), String> {
    let path = data_file(app)?;
    if path.exists() {
        let content = fs::read_to_string(&path).map_err(|e| e.to_string())?;
        let data: AppData = serde_json::from_str(&content).map_err(|e| e.to_string())?;
        *state.data.lock().unwrap() = data;
    }
    Ok(())
}

fn save_data(app: &AppHandle, state: &State<AppState>) -> Result<(), String> {
    let path = data_file(app)?;
    let data = state.data.lock().unwrap().clone();
    let content = serde_json::to_string_pretty(&data).map_err(|e| e.to_string())?;
    fs::write(path, content).map_err(|e| e.to_string())
}

/// Rank IPv4 by network "proximity": local first, public last.
/// 127 → 192.168 → 172.16–31 → 10 / 100.64–127(CGNAT/VPN) → 169.254 → other
pub(crate) fn ipv4_proximity_rank(ip: &str) -> u8 {
    if ip.starts_with("127.") {
        return 0;
    }
    if ip.starts_with("192.168.") {
        return 1;
    }
    if let Some(rest) = ip.strip_prefix("172.") {
        if let Some(second) = rest.split('.').next() {
            if let Ok(n) = second.parse::<u8>() {
                if (16..=31).contains(&n) {
                    return 2;
                }
            }
        }
    }
    if ip.starts_with("10.") {
        return 3;
    }
    if crate::network::is_cgnat_v4(ip) {
        return 3;
    }
    if ip.starts_with("169.254.") {
        return 4;
    }
    5
}

pub(crate) fn interface_proximity_rank(iface: &NetworkInterface) -> u8 {
    iface
        .ipv4
        .iter()
        .map(|ip| ipv4_proximity_rank(ip))
        .min()
        .unwrap_or(u8::MAX)
}

#[tauri::command]
fn get_host_info() -> Result<HostInfo, String> {
    let hostname = hostname::get()
        .map(|h| h.to_string_lossy().to_string())
        .unwrap_or_else(|_| "Unknown".to_string());

    let mut interfaces: Vec<NetworkInterface> = Vec::new();

    if let Ok(addrs) = get_if_addrs::get_if_addrs() {
        let mut grouped: HashMap<String, NetworkInterface> = HashMap::new();

        for addr in addrs {
            let name = addr.name.clone();
            let entry = grouped.entry(name.clone()).or_insert_with(|| NetworkInterface {
                name: name.clone(),
                mac: String::new(),
                ipv4: Vec::new(),
                ipv6: Vec::new(),
                status: if addr.is_loopback() {
                    "loopback".to_string()
                } else {
                    "up".to_string()
                },
                interface_type: if addr.is_loopback() {
                    "Loopback".to_string()
                } else {
                    "Ethernet/WiFi".to_string()
                },
            });

            match addr.ip() {
                std::net::IpAddr::V4(v4) => {
                    let ip = v4.to_string();
                    if !entry.ipv4.contains(&ip) {
                        entry.ipv4.push(ip);
                    }
                }
                std::net::IpAddr::V6(v6) => {
                    let ip = v6.to_string();
                    if !v6.is_loopback() && !v6.is_unicast_link_local() && !entry.ipv6.contains(&ip)
                    {
                        entry.ipv6.push(ip);
                    }
                }
            }
        }

        interfaces = grouped.into_values().collect();
        for iface in &mut interfaces {
            iface
                .ipv4
                .sort_by(|a, b| ipv4_proximity_rank(a).cmp(&ipv4_proximity_rank(b)).then_with(|| a.cmp(b)));
        }
        interfaces.sort_by(|a, b| {
            interface_proximity_rank(a)
                .cmp(&interface_proximity_rank(b))
                .then_with(|| a.name.cmp(&b.name))
        });
    }

    #[cfg(windows)]
    {
        if let Ok(output) = Command::new("getmac").args(["/v", "/fo", "list"]).output() {
            let text = String::from_utf8_lossy(&output.stdout);
            let mut current_name = String::new();
            let mut current_mac = String::new();
            for line in text.lines() {
                if line.starts_with("Connection Name:") {
                    if !current_name.is_empty() && !current_mac.is_empty() {
                        for iface in &mut interfaces {
                            if iface.mac.is_empty()
                                && (iface.name.eq_ignore_ascii_case(&current_name)
                                    || current_name.contains(&iface.name)
                                    || iface.name.contains(&current_name))
                            {
                                iface.mac = current_mac.clone();
                            }
                        }
                    }
                    current_name = line.replace("Connection Name:", "").trim().to_string();
                    current_mac = String::new();
                } else if line.starts_with("Physical Address:") {
                    current_mac = line.replace("Physical Address:", "").trim().to_string();
                }
            }
            if !current_name.is_empty() && !current_mac.is_empty() {
                for iface in &mut interfaces {
                    if iface.mac.is_empty()
                        && (iface.name.eq_ignore_ascii_case(&current_name)
                            || current_name.contains(&iface.name))
                    {
                        iface.mac = current_mac.clone();
                    }
                }
            }
        }
    }

    #[cfg(windows)]
    crate::windows_network::supplement_interfaces(&mut interfaces);

    #[cfg(target_os = "macos")]
    crate::macos_network::supplement_interfaces(&mut interfaces);

    interfaces.retain(|iface| {
        iface.status == "loopback"
            || !iface.ipv4.is_empty()
            || !iface.ipv6.is_empty()
    });

    Ok(HostInfo {
        hostname,
        interfaces,
    })
}

#[cfg(windows)]
fn get_process_name(pid: u32) -> String {
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;
    use windows::Win32::Foundation::{CloseHandle, MAX_PATH};
    use windows::Win32::System::ProcessStatus::GetModuleBaseNameW;
    use windows::Win32::System::Threading::{
        OpenProcess, PROCESS_QUERY_INFORMATION, PROCESS_VM_READ,
    };

    unsafe {
        if let Ok(h) = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, false, pid) {
            let mut buf = vec![0u16; MAX_PATH as usize];
            let len = GetModuleBaseNameW(h, None, &mut buf);
            let _ = CloseHandle(h);
            if len > 0 {
                return OsString::from_wide(&buf[..len as usize])
                    .to_string_lossy()
                    .to_string();
            }
        }
    }
    format!("PID:{}", pid)
}

#[cfg(not(windows))]
#[allow(dead_code)]
fn get_process_name(pid: u32) -> String {
    let output = Command::new("ps")
        .args(["-p", &pid.to_string(), "-o", "comm="])
        .output();
    if let Ok(output) = output {
        let name = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if !name.is_empty() {
            return name;
        }
    }
    format!("PID:{}", pid)
}

fn ssh_bin() -> &'static str {
    #[cfg(target_os = "macos")]
    {
        "/usr/bin/ssh"
    }
    #[cfg(not(target_os = "macos"))]
    {
        "ssh"
    }
}

#[cfg(target_os = "macos")]
fn inherit_macos_ssh_env(cmd: &mut Command) {
    if let Ok(output) = Command::new("/bin/launchctl")
        .args(["getenv", "SSH_AUTH_SOCK"])
        .output()
    {
        let sock = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if !sock.is_empty() {
            cmd.env("SSH_AUTH_SOCK", sock);
        }
    }
}

#[tauri::command]
fn get_listening_ports() -> Result<Vec<ListeningPort>, String> {
    #[cfg(not(windows))]
    {
        return crate::macos_network::get_listening_ports();
    }

    #[cfg(windows)]
    get_listening_ports_windows()
}

#[cfg(windows)]
fn get_listening_ports_windows() -> Result<Vec<ListeningPort>, String> {
    let output = Command::new("netstat")
        .args(["-ano"])
        .output()
        .map_err(|e| format!("无法执行 netstat: {}", e))?;

    let text = String::from_utf8_lossy(&output.stdout);
    let mut ports = Vec::new();

    for line in text.lines() {
        let line = line.trim();
        if !line.starts_with("TCP") && !line.starts_with("UDP") {
            continue;
        }

        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() < 4 {
            continue;
        }

        let protocol = parts[0].to_string();
        let local = parts[1];
        let state = if protocol == "TCP" && parts.len() >= 5 {
            parts[3].to_string()
        } else {
            String::new()
        };

        if protocol == "TCP" && state != "LISTENING" {
            continue;
        }

        let pid_str = parts.last().copied().unwrap_or("0");
        let pid: u32 = pid_str.parse().unwrap_or(0);

        let (addr, port) = if let Some(idx) = local.rfind(':') {
            let (a, p) = local.split_at(idx);
            let addr = a.trim_start_matches('[').trim_end_matches(']');
            let port: u16 = p.trim_start_matches(':').parse().unwrap_or(0);
            (addr.to_string(), port)
        } else {
            continue;
        };

        if port == 0 {
            continue;
        }

        ports.push(ListeningPort {
            protocol,
            local_address: addr,
            local_port: port,
            pid,
            process_name: if pid > 0 {
                get_process_name(pid)
            } else {
                "-".to_string()
            },
            state,
        });
    }

    ports.sort_by_key(|p| p.local_port);
    Ok(ports)
}

#[tauri::command]
fn kill_process(pid: u32) -> Result<(), String> {
    if pid == 0 {
        return Err("无效的 PID".to_string());
    }
    if pid == std::process::id() {
        return Err("不能结束 WinPort 自身进程".to_string());
    }

    #[cfg(windows)]
    {
        let output = Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/F"])
            .output()
            .map_err(|e| format!("执行 taskkill 失败: {}", e))?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            let stdout = String::from_utf8_lossy(&output.stdout);
            let msg = if !stderr.trim().is_empty() {
                stderr.trim().to_string()
            } else {
                stdout.trim().to_string()
            };
            return Err(if msg.is_empty() {
                format!("结束进程 {} 失败", pid)
            } else {
                format!("结束进程失败: {}", msg)
            });
        }
    }

    #[cfg(not(windows))]
    {
        let output = Command::new("kill")
            .args(["-9", &pid.to_string()])
            .output()
            .map_err(|e| format!("执行 kill 失败: {}", e))?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            let stdout = String::from_utf8_lossy(&output.stdout);
            let msg = if !stderr.trim().is_empty() {
                stderr.trim().to_string()
            } else {
                stdout.trim().to_string()
            };
            return Err(if msg.is_empty() {
                format!("结束进程 {} 失败", pid)
            } else {
                format!("结束进程失败: {}", msg)
            });
        }
    }

    Ok(())
}

#[tauri::command]
fn get_manual_ports(state: State<AppState>) -> Result<Vec<ManualPortEntry>, String> {
    Ok(state.data.lock().unwrap().manual_ports.clone())
}

#[tauri::command]
fn save_manual_port(
    app: AppHandle,
    state: State<AppState>,
    entry: ManualPortEntry,
) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    if let Some(existing) = data.manual_ports.iter_mut().find(|p| p.id == entry.id) {
        *existing = entry;
    } else {
        data.manual_ports.push(entry);
    }
    drop(data);
    save_data(&app, &state)
}

#[tauri::command]
fn delete_manual_port(app: AppHandle, state: State<AppState>, id: String) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    data.manual_ports.retain(|p| p.id != id);
    drop(data);
    save_data(&app, &state)
}

#[tauri::command]
fn get_tunnels(state: State<AppState>) -> Result<Vec<TunnelConfig>, String> {
    Ok(state.data.lock().unwrap().tunnels.clone())
}

#[tauri::command]
fn save_tunnel(
    app: AppHandle,
    state: State<AppState>,
    tunnel: TunnelConfig,
) -> Result<(), String> {
    let mut data = state.data.lock().unwrap();
    if let Some(existing) = data.tunnels.iter_mut().find(|t| t.id == tunnel.id) {
        *existing = tunnel;
    } else {
        data.tunnels.push(tunnel);
    }
    drop(data);
    save_data(&app, &state)
}

#[tauri::command]
fn delete_tunnel(app: AppHandle, state: State<AppState>, id: String) -> Result<(), String> {
    let _ = stop_tunnel_internal(&state, &id);
    let mut data = state.data.lock().unwrap();
    data.tunnels.retain(|t| t.id != id);
    drop(data);
    save_data(&app, &state)
}

fn stop_tunnel_internal(state: &State<AppState>, id: &str) -> Option<u32> {
    let pid = state.tunnel_pids.lock().unwrap().remove(id)?;
    #[cfg(windows)]
    {
        let _ = Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/F"])
            .output();
    }
    #[cfg(not(windows))]
    {
        let _ = Command::new("kill")
            .args(["-9", &pid.to_string()])
            .output();
    }
    Some(pid)
}

#[tauri::command]
fn start_tunnel(
    app: AppHandle,
    state: State<AppState>,
    id: String,
) -> Result<TunnelConfig, String> {
    let tunnel = {
        let data = state.data.lock().unwrap();
        data.tunnels
            .iter()
            .find(|t| t.id == id)
            .cloned()
            .ok_or("隧道不存在")?
    };

    if tunnel.status == "running" {
        return Ok(tunnel);
    }

    let mut args = vec![
        "-N".to_string(),
        "-o".to_string(),
        "StrictHostKeyChecking=no".to_string(),
        "-o".to_string(),
        "ExitOnForwardFailure=yes".to_string(),
        "-p".to_string(),
        tunnel.ssh_port.to_string(),
    ];

    if !tunnel.ssh_key_path.is_empty() {
        args.push("-i".to_string());
        args.push(tunnel.ssh_key_path.clone());
    }

    match tunnel.tunnel_type.as_str() {
        "ssh-local" => {
            args.push("-L".to_string());
            args.push(format!(
                "{}:{}:{}",
                tunnel.local_port, tunnel.remote_host, tunnel.remote_port
            ));
        }
        "ssh-remote" => {
            args.push("-R".to_string());
            args.push(format!(
                "{}:{}:{}",
                tunnel.local_port, tunnel.remote_host, tunnel.remote_port
            ));
        }
        "ssh-dynamic" => {
            args.push("-D".to_string());
            args.push(tunnel.local_port.to_string());
        }
        _ => return Err("不支持的隧道类型".to_string()),
    }

    args.push(format!("{}@{}", tunnel.ssh_user, tunnel.ssh_host));

    let mut cmd = Command::new(ssh_bin());
    cmd.args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());

    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    #[cfg(target_os = "macos")]
    inherit_macos_ssh_env(&mut cmd);

    let child = cmd
        .spawn()
        .map_err(|e| format!("启动 SSH 失败，请确保已安装 OpenSSH: {}", e))?;

    let pid = child.id();
    state.tunnel_pids.lock().unwrap().insert(id.clone(), pid);

    let mut data = state.data.lock().unwrap();
    if let Some(t) = data.tunnels.iter_mut().find(|t| t.id == id) {
        t.status = "running".to_string();
        t.pid = Some(pid);
        t.error_message = None;
        let result = t.clone();
        drop(data);
        save_data(&app, &state)?;
        return Ok(result);
    }

    Err("隧道更新失败".to_string())
}

#[tauri::command]
fn stop_tunnel(
    app: AppHandle,
    state: State<AppState>,
    id: String,
) -> Result<TunnelConfig, String> {
    stop_tunnel_internal(&state, &id);

    let mut data = state.data.lock().unwrap();
    if let Some(t) = data.tunnels.iter_mut().find(|t| t.id == id) {
        t.status = "stopped".to_string();
        t.pid = None;
        t.error_message = None;
        let result = t.clone();
        drop(data);
        save_data(&app, &state)?;
        return Ok(result);
    }

    Err("隧道不存在".to_string())
}

#[tauri::command]
fn get_bluetooth_info() -> Result<crate::bluetooth::BluetoothInfo, String> {
    crate::bluetooth::fetch_bluetooth_info()
}

#[tauri::command]
fn set_bluetooth_enabled(enabled: bool) -> Result<crate::bluetooth::BluetoothAdapter, String> {
    crate::bluetooth::set_adapter_enabled(enabled)
}

#[tauri::command]
fn open_bluetooth_settings() -> Result<(), String> {
    crate::bluetooth::open_bluetooth_settings()
}

#[tauri::command]
fn get_public_ips() -> Result<crate::public_ip::PublicIpInfo, String> {
    Ok(crate::public_ip::fetch_public_ips())
}

#[tauri::command]
fn get_external_access_ip(state: State<AppState>) -> Result<String, String> {
    Ok(state.data.lock().unwrap().external_access_ip.clone())
}

#[tauri::command]
fn set_external_access_ip(
    app: AppHandle,
    state: State<AppState>,
    ip: String,
) -> Result<String, String> {
    let trimmed = ip.trim().to_string();
    state.data.lock().unwrap().external_access_ip = trimmed.clone();
    save_data(&app, &state)?;
    Ok(trimmed)
}

#[tauri::command]
fn get_sites(state: State<AppState>) -> Result<Vec<crate::web::WebSiteConfig>, String> {
    let mut sites = state.data.lock().unwrap().sites.clone();
    for site in &mut sites {
        if state.sites.is_running(&site.id) {
            site.status = "running".to_string();
        } else if site.status == "running" {
            site.status = "stopped".to_string();
        }
    }
    Ok(sites)
}

#[tauri::command]
fn save_site(
    app: AppHandle,
    state: State<AppState>,
    site: crate::web::WebSiteConfig,
) -> Result<(), String> {
    if state.sites.is_running(&site.id) {
        return Err("运行中的站点无法编辑，请先停止".to_string());
    }
    let mut data = state.data.lock().unwrap();
    if let Some(existing) = data.sites.iter_mut().find(|s| s.id == site.id) {
        let mut updated = site;
        updated.status = "stopped".to_string();
        updated.error_message = None;
        *existing = updated;
    } else {
        let mut created = site;
        created.status = "stopped".to_string();
        created.error_message = None;
        data.sites.push(created);
    }
    drop(data);
    save_data(&app, &state)
}

#[tauri::command]
fn delete_site(app: AppHandle, state: State<AppState>, id: String) -> Result<(), String> {
    if state.sites.is_running(&id) {
        return Err("运行中的站点不可删除，请先停止".to_string());
    }
    let mut data = state.data.lock().unwrap();
    data.sites.retain(|s| s.id != id);
    drop(data);
    save_data(&app, &state)
}

#[tauri::command]
fn set_site_list_dir(
    app: AppHandle,
    state: State<AppState>,
    id: String,
    enabled: bool,
) -> Result<crate::web::WebSiteConfig, String> {
    let mut data = state.data.lock().unwrap();
    let site = data
        .sites
        .iter_mut()
        .find(|s| s.id == id)
        .ok_or_else(|| "站点不存在".to_string())?;
    site.list_dir = enabled;
    let result = site.clone();
    drop(data);
    state.sites.set_list_dir(&id, enabled);
    save_data(&app, &state)?;
    Ok(result)
}

fn update_site_status(
    app: &AppHandle,
    state: &State<AppState>,
    id: &str,
    status: &str,
    error: Option<String>,
) -> Result<crate::web::WebSiteConfig, String> {
    let mut data = state.data.lock().unwrap();
    if let Some(site) = data.sites.iter_mut().find(|s| s.id == id) {
        site.status = status.to_string();
        site.error_message = error;
        let result = site.clone();
        drop(data);
        save_data(app, state)?;
        Ok(result)
    } else {
        Err("站点不存在".to_string())
    }
}

#[tauri::command]
fn start_site(
    app: AppHandle,
    state: State<AppState>,
    id: String,
) -> Result<crate::web::WebSiteConfig, String> {
    let site = {
        let data = state.data.lock().unwrap();
        data.sites
            .iter()
            .find(|s| s.id == id)
            .cloned()
            .ok_or_else(|| "站点不存在".to_string())?
    };

    if state.sites.is_running(&id) {
        return update_site_status(&app, &state, &id, "running", None);
    }

    match state.sites.start(&site) {
        Ok(()) => update_site_status(&app, &state, &id, "running", None),
        Err(e) => {
            let _ = update_site_status(&app, &state, &id, "error", Some(e.clone()));
            Err(e)
        }
    }
}

#[tauri::command]
fn stop_site(
    app: AppHandle,
    state: State<AppState>,
    id: String,
) -> Result<crate::web::WebSiteConfig, String> {
    state.sites.stop(&id);
    update_site_status(&app, &state, &id, "stopped", None)
}

#[tauri::command]
fn restart_site(
    app: AppHandle,
    state: State<AppState>,
    id: String,
) -> Result<crate::web::WebSiteConfig, String> {
    state.sites.stop(&id);
    // Brief pause so the port can be released
    std::thread::sleep(std::time::Duration::from_millis(200));
    start_site(app, state, id)
}

#[tauri::command]
fn open_site_dir(state: State<AppState>, id: String) -> Result<(), String> {
    let root_dir = {
        let data = state.data.lock().unwrap();
        data.sites
            .iter()
            .find(|s| s.id == id)
            .map(|s| s.root_dir.clone())
            .ok_or_else(|| "站点不存在".to_string())?
    };
    crate::web::open_directory(&root_dir)
}

#[tauri::command]
fn open_site_web(state: State<AppState>, id: String) -> Result<(), String> {
    let site = {
        let data = state.data.lock().unwrap();
        data.sites
            .iter()
            .find(|s| s.id == id)
            .cloned()
            .ok_or_else(|| "站点不存在".to_string())?
    };
    if !state.sites.is_running(&id) && site.status != "running" {
        return Err("站点未启动".to_string());
    }
    let url = crate::web::site_url(&site.listen_addr, site.listen_port);
    crate::web::open_url(&url)
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::default())
        .setup(|app| {
            let state = app.state::<AppState>();
            let _ = load_data(&app.handle(), &state);
            // Mark persisted running sites as stopped (process state is not restored)
            {
                let mut data = state.data.lock().unwrap();
                for site in &mut data.sites {
                    if site.status == "running" {
                        site.status = "stopped".to_string();
                    }
                }
            }
            let _ = save_data(&app.handle(), &state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_host_info,
            get_listening_ports,
            kill_process,
            get_manual_ports,
            save_manual_port,
            delete_manual_port,
            get_tunnels,
            save_tunnel,
            delete_tunnel,
            start_tunnel,
            stop_tunnel,
            get_bluetooth_info,
            set_bluetooth_enabled,
            open_bluetooth_settings,
            get_public_ips,
            get_external_access_ip,
            set_external_access_ip,
            get_sites,
            save_site,
            delete_site,
            set_site_list_dir,
            start_site,
            stop_site,
            restart_site,
            open_site_dir,
            open_site_web,
        ])
        .run(tauri::generate_context!())
        .expect("启动 WinPort 失败");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn host_info_has_named_interface_and_mac() {
        let info = get_host_info().expect("host info");
        assert!(!info.hostname.is_empty());
        assert!(
            info.interfaces.iter().any(|i| !i.ipv4.is_empty()),
            "should have at least one IPv4 interface"
        );
        let lan = info.interfaces.iter().find(|i| {
            i.ipv4.iter().any(|ip| ip.starts_with("192.168.") || ip.starts_with("10."))
        });
        if let Some(iface) = lan {
            assert!(
                !iface.mac.is_empty() && iface.mac.contains(':'),
                "LAN interface {} should have a MAC, got {:?}",
                iface.name,
                iface.mac
            );
        }
    }
}
