use serde::{Deserialize, Serialize};
use std::collections::HashMap;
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

#[derive(Debug, Deserialize)]
struct PnpRow {
    #[serde(rename = "FriendlyName")]
    friendly_name: Option<String>,
    #[serde(rename = "Status")]
    status: Option<String>,
    #[serde(rename = "InstanceId")]
    instance_id: Option<String>,
}

fn decode_powershell_output(bytes: &[u8]) -> String {
    if let Ok(text) = std::str::from_utf8(bytes) {
        return text.trim().to_string();
    }
    let (decoded, _, _) = encoding_rs::GBK.decode(bytes);
    decoded.trim().to_string()
}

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

fn device_type_from_id(instance_id: &str) -> &'static str {
    if instance_id.starts_with("BTHLE\\") {
        "BLE"
    } else {
        "Classic"
    }
}

fn is_adapter(name: &str) -> bool {
    name.contains("Wireless Bluetooth") || name.contains("Bluetooth Radio")
}

fn is_noise_device(name: &str, instance_id: &str) -> bool {
    if is_adapter(name) {
        return true;
    }
    if !instance_id.contains("\\DEV_") {
        return true;
    }
    false
}

pub fn fetch_bluetooth_info() -> Result<BluetoothInfo, String> {
    #[cfg(not(windows))]
    {
        return Err("蓝牙管理仅支持 Windows".to_string());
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
    #[cfg(not(windows))]
    {
        let _ = enabled;
        return Err("蓝牙管理仅支持 Windows".to_string());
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

    #[cfg(not(windows))]
    Err("蓝牙管理仅支持 Windows".to_string())
}
