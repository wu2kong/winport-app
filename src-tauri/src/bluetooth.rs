use serde::{Deserialize, Serialize};
#[cfg(windows)]
use std::collections::HashMap;
#[cfg(windows)]
use std::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BluetoothAdapter {
    pub name: String,
    pub status: String,
    pub enabled: bool,
    pub instance_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BluetoothDevice {
    pub name: String,
    pub mac: String,
    pub status: String,
    pub connected: bool,
    pub device_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BluetoothInfo {
    pub adapter: Option<BluetoothAdapter>,
    pub devices: Vec<BluetoothDevice>,
}

#[cfg(windows)]
#[derive(Debug, Deserialize)]
struct PnpRow {
    #[serde(rename = "FriendlyName")]
    friendly_name: Option<String>,
    #[serde(rename = "Status")]
    status: Option<String>,
    #[serde(rename = "InstanceId")]
    instance_id: Option<String>,
}

#[cfg(windows)]
fn decode_powershell_output(bytes: &[u8]) -> String {
    if let Ok(text) = std::str::from_utf8(bytes) {
        return text.trim().to_string();
    }
    let (decoded, _, _) = encoding_rs::GBK.decode(bytes);
    decoded.trim().to_string()
}

#[cfg(windows)]
fn run_powershell(script: &str) -> Result<String, String> {
    let output = Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            script,
        ])
        .output()
        .map_err(|e| format!("无法执行 PowerShell: {}", e))?;

    if !output.status.success() {
        let stderr = decode_powershell_output(&output.stderr);
        return Err(format!("PowerShell 执行失败: {}", stderr));
    }

    Ok(decode_powershell_output(&output.stdout))
}

/// 通过 Base64 传输 UTF-8 JSON，避免中文 Windows 控制台编码问题
#[cfg(windows)]
fn run_powershell_json(script_body: &str) -> Result<String, String> {
    let script = format!(
        r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
{script_body}
$bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
[Convert]::ToBase64String($bytes)
"#
    );

    let b64 = run_powershell(&script)?;
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64.trim())
        .map_err(|e| format!("解码蓝牙数据失败: {}", e))?;
    String::from_utf8(bytes).map_err(|e| format!("蓝牙数据非 UTF-8: {}", e))
}

#[cfg(windows)]
fn format_mac(raw: &str) -> String {
    if raw.len() != 12 {
        return raw.to_string();
    }
    raw.chars()
        .collect::<Vec<_>>()
        .chunks(2)
        .map(|c| c.iter().collect::<String>())
        .collect::<Vec<_>>()
        .join(":")
        .to_uppercase()
}

#[cfg(windows)]
fn extract_mac(instance_id: &str) -> Option<String> {
    let upper = instance_id.to_uppercase();
    for marker in ["\\DEV_", "BLUETOOTHDEVICE_"] {
        if let Some(idx) = upper.find(marker) {
            let start = idx + marker.len();
            let hex: String = upper[start..]
                .chars()
                .take_while(|c| c.is_ascii_hexdigit())
                .collect();
            if hex.len() == 12 {
                return Some(format_mac(&hex));
            }
        }
    }
    None
}

#[cfg(windows)]
fn device_type_from_id(instance_id: &str) -> &'static str {
    if instance_id.starts_with("BTHLE\\") {
        "BLE"
    } else {
        "Classic"
    }
}

#[cfg(windows)]
fn is_adapter(name: &str) -> bool {
    name.contains("Wireless Bluetooth") || name.contains("Bluetooth Radio")
}

#[cfg(windows)]
fn is_noise_device(name: &str, instance_id: &str) -> bool {
    if is_adapter(name) {
        return true;
    }
    if !instance_id.contains("\\DEV_") {
        return true;
    }
    false
}

#[cfg(target_os = "macos")]
mod macos_bt {
    use super::{BluetoothAdapter, BluetoothDevice, BluetoothInfo};
    use serde_json::Value;
    use std::collections::HashMap;
    use std::process::Command;
    use std::time::Duration;

    #[link(name = "IOBluetooth", kind = "framework")]
    extern "C" {
        fn IOBluetoothPreferenceGetControllerPowerState() -> i32;
        fn IOBluetoothPreferenceSetControllerPowerState(state: i32);
    }

    pub fn power_on() -> bool {
        unsafe { IOBluetoothPreferenceGetControllerPowerState() != 0 }
    }

    pub fn set_power(on: bool) {
        unsafe {
            IOBluetoothPreferenceSetControllerPowerState(if on { 1 } else { 0 });
        }
    }

    fn json_str(value: &Value, keys: &[&str]) -> Option<String> {
        for key in keys {
            if let Some(s) = value.get(*key).and_then(|v| v.as_str()) {
                if !s.is_empty() {
                    return Some(s.to_string());
                }
            }
        }
        None
    }

    fn attrib_on(value: &str) -> bool {
        let lower = value.to_ascii_lowercase();
        lower.contains("attrib_on") || lower == "on" || lower == "1" || lower == "true"
    }

    fn parse_adapter(entry: &Value) -> Option<BluetoothAdapter> {
        if let Some(props) = entry.get("controller_properties") {
            let address = json_str(props, &["controller_address"]).unwrap_or_default();
            let chipset = json_str(props, &["controller_chipset"]).unwrap_or_default();
            let state = json_str(props, &["controller_state"]).unwrap_or_else(|| "Unknown".to_string());
            let enabled = attrib_on(&state) || power_on();
            let name = if chipset.is_empty() {
                "蓝牙适配器".to_string()
            } else {
                format!("蓝牙适配器 ({chipset})")
            };
            return Some(BluetoothAdapter {
                name,
                status: if enabled { "OK".to_string() } else { state },
                enabled,
                instance_id: address,
            });
        }

        if let Some(local) = entry.get("local_device_title") {
            let address = json_str(local, &["general_address", "device_address"]).unwrap_or_default();
            let state = json_str(local, &["general_autoseek_radio", "controller_state"])
                .unwrap_or_else(|| "Unknown".to_string());
            let name = json_str(local, &["general_name", "device_name"])
                .unwrap_or_else(|| "蓝牙适配器".to_string());
            let enabled = attrib_on(&state) || power_on();
            return Some(BluetoothAdapter {
                name,
                status: if enabled { "OK".to_string() } else { state },
                enabled,
                instance_id: address,
            });
        }

        None
    }

    fn device_type_from(props: &Value) -> String {
        let minor = json_str(props, &["device_minorType", "device_type"]).unwrap_or_default();
        let services = json_str(props, &["device_services"]).unwrap_or_default();
        let ble = services.contains("BLE") || services.contains("LE");
        if !minor.is_empty() && ble {
            format!("{minor} / BLE")
        } else if !minor.is_empty() {
            minor
        } else if ble {
            "BLE".to_string()
        } else {
            "Classic".to_string()
        }
    }

    fn upsert_device(
        grouped: &mut HashMap<String, BluetoothDevice>,
        name: String,
        mac: String,
        connected: bool,
        device_type: String,
    ) {
        if name.is_empty() || mac.is_empty() {
            return;
        }
        let status = if connected {
            "OK".to_string()
        } else {
            "Disconnected".to_string()
        };
        grouped
            .entry(mac.clone())
            .and_modify(|d| {
                if name.len() > d.name.len() {
                    d.name = name.clone();
                }
                if connected {
                    d.connected = true;
                    d.status = status.clone();
                }
                if !d.device_type.contains(&device_type) && !device_type.is_empty() {
                    if d.device_type.is_empty() {
                        d.device_type = device_type.clone();
                    } else {
                        d.device_type = format!("{} / {}", d.device_type, device_type);
                    }
                }
            })
            .or_insert(BluetoothDevice {
                name,
                mac,
                status,
                connected,
                device_type,
            });
    }

    fn parse_device_list(value: Option<&Value>, connected: bool, grouped: &mut HashMap<String, BluetoothDevice>) {
        let Some(Value::Array(items)) = value else {
            return;
        };
        for item in items {
            let Some(obj) = item.as_object() else {
                continue;
            };
            if let (Some(title), Some(addr)) = (
                json_str(item, &["device_title", "name"]),
                json_str(item, &["device_addr", "device_address"]),
            ) {
                upsert_device(grouped, title, addr.to_uppercase(), connected, device_type_from(item));
                continue;
            }
            for (name, props) in obj {
                let mac = json_str(props, &["device_address", "device_addr"])
                    .unwrap_or_default()
                    .to_uppercase();
                upsert_device(
                    grouped,
                    name.clone(),
                    mac,
                    connected,
                    device_type_from(props),
                );
            }
        }
    }

    pub fn fetch() -> Result<BluetoothInfo, String> {
        let output = Command::new("/usr/sbin/system_profiler")
            .args(["SPBluetoothDataType", "-json"])
            .output()
            .map_err(|e| format!("无法读取蓝牙信息: {e}"))?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!("读取蓝牙信息失败: {}", stderr.trim()));
        }
        let json = String::from_utf8_lossy(&output.stdout);
        let root: Value =
            serde_json::from_str(&json).map_err(|e| format!("解析蓝牙数据失败: {e}"))?;
        let entry = root
            .get("SPBluetoothDataType")
            .and_then(|v| v.as_array())
            .and_then(|arr| arr.first())
            .cloned()
            .unwrap_or(Value::Null);

        let mut adapter = parse_adapter(&entry);
        if let Some(ref mut adapter) = adapter {
            adapter.enabled = power_on() || adapter.enabled;
            if adapter.enabled {
                adapter.status = "OK".to_string();
            }
        } else if power_on() {
            adapter = Some(BluetoothAdapter {
                name: "蓝牙适配器".to_string(),
                status: "OK".to_string(),
                enabled: true,
                instance_id: String::new(),
            });
        }

        let mut grouped: HashMap<String, BluetoothDevice> = HashMap::new();
        parse_device_list(entry.get("device_connected"), true, &mut grouped);
        parse_device_list(entry.get("device_not_connected"), false, &mut grouped);
        parse_device_list(entry.get("devices_list"), false, &mut grouped);

        let mut devices: Vec<BluetoothDevice> = grouped.into_values().collect();
        devices.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(BluetoothInfo { adapter, devices })
    }

    pub fn set_enabled(enabled: bool) -> Result<BluetoothAdapter, String> {
        set_power(enabled);
        std::thread::sleep(Duration::from_millis(500));
        if power_on() != enabled {
            return Err(
                "无法切换蓝牙。macOS 可能需要在「系统设置」中授权，或手动开关蓝牙。".to_string(),
            );
        }
        fetch()?
            .adapter
            .ok_or_else(|| "操作完成，但无法读取适配器状态".to_string())
    }

    pub fn open_settings() -> Result<(), String> {
        let result = Command::new("/usr/bin/open")
            .arg("x-apple.systempreferences:com.apple.BluetoothSettings")
            .status();
        match result {
            Ok(status) if status.success() => Ok(()),
            _ => {
                Command::new("/usr/bin/open")
                    .arg("/System/Applications/System Settings.app")
                    .spawn()
                    .map_err(|e| format!("无法打开系统蓝牙设置: {e}"))?;
                Ok(())
            }
        }
    }
}

pub fn fetch_bluetooth_info() -> Result<BluetoothInfo, String> {
    #[cfg(target_os = "macos")]
    {
        return macos_bt::fetch();
    }

    #[cfg(not(any(windows, target_os = "macos")))]
    {
        return Err("当前系统暂不支持蓝牙管理".to_string());
    }

    #[cfg(windows)]
    {
        let script = r#"
$rows = Get-PnpDevice -Class Bluetooth -ErrorAction SilentlyContinue
$adapter = $rows | Where-Object { $_.FriendlyName -like '*Wireless Bluetooth*' -or $_.FriendlyName -like '*Bluetooth Radio*' } | Select-Object -First 1 FriendlyName, Status, InstanceId
$devices = $rows | Where-Object { $_.InstanceId -match 'BTHENUM\\DEV_|BTHLE\\DEV_' } | Select-Object FriendlyName, Status, InstanceId
$json = [PSCustomObject]@{ adapter = $adapter; devices = @($devices) } | ConvertTo-Json -Depth 4 -Compress
"#;

        let json = run_powershell_json(script)?;
        #[derive(Deserialize)]
        struct Payload {
            adapter: Option<PnpRow>,
            devices: Option<serde_json::Value>,
        }

        let payload: Payload = serde_json::from_str(&json).map_err(|e| format!("解析蓝牙数据失败: {}", e))?;

        let adapter = payload.adapter.and_then(|row| {
            let name = row.friendly_name?;
            let status = row.status.unwrap_or_else(|| "Unknown".to_string());
            let instance_id = row.instance_id?;
            Some(BluetoothAdapter {
                enabled: status.eq_ignore_ascii_case("OK"),
                name,
                status,
                instance_id,
            })
        });

        let device_rows = match payload.devices {
            Some(v) if v.is_array() => serde_json::from_value::<Vec<PnpRow>>(v).unwrap_or_default(),
            Some(v) if v.is_object() => {
                vec![serde_json::from_value(v).unwrap_or(PnpRow {
                    friendly_name: None,
                    status: None,
                    instance_id: None,
                })]
            }
            _ => vec![],
        };

        let mut grouped: HashMap<String, BluetoothDevice> = HashMap::new();

        for row in device_rows {
            let name = row.friendly_name.unwrap_or_default();
            let instance_id = row.instance_id.unwrap_or_default();
            let status = row.status.unwrap_or_else(|| "Unknown".to_string());

            if name.is_empty() || is_noise_device(&name, &instance_id) {
                continue;
            }

            let Some(mac) = extract_mac(&instance_id) else {
                continue;
            };

            let device_type = device_type_from_id(&instance_id).to_string();
            let connected = status.eq_ignore_ascii_case("OK");

            grouped
                .entry(mac.clone())
                .and_modify(|d| {
                    let new_name_better = name.chars().any(|c| c as u32 > 127)
                        || (d.name.contains('?') && !name.contains('?'))
                        || name.len() > d.name.len();
                    if new_name_better {
                        d.name = name.clone();
                    }
                    if connected {
                        d.connected = true;
                        d.status = status.clone();
                    }
                    if !d.device_type.contains(&device_type) {
                        if d.device_type.is_empty() {
                            d.device_type = device_type.clone();
                        } else if d.device_type != device_type {
                            d.device_type = format!("{} / {}", d.device_type, device_type);
                        }
                    }
                })
                .or_insert(BluetoothDevice {
                    name,
                    mac,
                    status,
                    connected,
                    device_type,
                });
        }

        let mut devices: Vec<BluetoothDevice> = grouped.into_values().collect();
        devices.sort_by(|a, b| a.name.cmp(&b.name));

        Ok(BluetoothInfo { adapter, devices })
    }
}

pub fn set_adapter_enabled(enabled: bool) -> Result<BluetoothAdapter, String> {
    #[cfg(target_os = "macos")]
    {
        return macos_bt::set_enabled(enabled);
    }

    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = enabled;
        return Err("当前系统暂不支持蓝牙管理".to_string());
    }

    #[cfg(windows)]
    {
        let info = fetch_bluetooth_info()?;
        let adapter = info.adapter.ok_or("未找到蓝牙适配器")?;
        let action = if enabled { "Enable-PnpDevice" } else { "Disable-PnpDevice" };
        let script = format!(
            r#"{0} -InstanceId '{1}' -Confirm:$false"#,
            action, adapter.instance_id.replace('\'', "''")
        );
        run_powershell(&script)?;

        fetch_bluetooth_info()?
            .adapter
            .ok_or_else(|| "操作完成，但无法读取适配器状态".to_string())
    }
}

pub fn open_bluetooth_settings() -> Result<(), String> {
    #[cfg(windows)]
    {
        Command::new("cmd")
            .args(["/C", "start", "ms-settings:bluetooth"])
            .spawn()
            .map_err(|e| format!("无法打开系统蓝牙设置: {}", e))?;
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        return macos_bt::open_settings();
    }

    #[cfg(not(any(windows, target_os = "macos")))]
    Err("当前系统暂不支持蓝牙管理".to_string())
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    #[test]
    fn fetch_bluetooth_from_system_profiler() {
        let info = super::fetch_bluetooth_info().expect("bluetooth");
        assert!(
            info.adapter.is_some() || !info.devices.is_empty(),
            "should detect bluetooth adapter or paired devices"
        );
    }
}
