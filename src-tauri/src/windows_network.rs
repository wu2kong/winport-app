use crate::app::{NetworkInterface, ipv4_proximity_rank, interface_proximity_rank};
use base64::Engine;
use serde::Deserialize;
use std::process::Command;

#[derive(Debug, Deserialize)]
struct AddressRow {
    #[serde(rename = "Name")]
    name: String,
    #[serde(rename = "Address")]
    address: String,
    #[serde(rename = "Family")]
    family: String,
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
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64.trim())
        .map_err(|e| format!("解码网络地址失败: {}", e))?;
    String::from_utf8(bytes).map_err(|e| format!("网络地址非 UTF-8: {}", e))
}

pub fn is_cgnat_v4(ip: &str) -> bool {
    let Some(rest) = ip.strip_prefix("100.") else {
        return false;
    };
    let Some(second) = rest.split('.').next() else {
        return false;
    };
    second
        .parse::<u8>()
        .map(|n| (64..=127).contains(&n))
        .unwrap_or(false)
}

fn is_guid_like(name: &str) -> bool {
    name.contains('{') || (name.len() > 36 && name.chars().filter(|c| *c == '-').count() >= 4)
}

pub fn detect_interface_type(name: &str, ip: &str) -> String {
    let lower = name.to_lowercase();
    if lower.contains("loopback") || ip.starts_with("127.") {
        return "Loopback".to_string();
    }
    if is_cgnat_v4(ip)
        || lower.contains("tailscale")
        || lower.contains("wireguard")
        || lower.contains("zerotier")
        || lower.contains("nodebaby")
        || lower.contains("wintun")
        || lower.contains("tun")
        || lower.contains("tap")
        || lower.contains("vpn")
        || lower.contains("vethernet")
        || lower.contains("hyper-v")
    {
        return "VPN/虚拟网卡".to_string();
    }
    if ip.starts_with("10.") && (lower.contains("virtual") || lower.contains("vethernet")) {
        return "VPN/虚拟网卡".to_string();
    }
    "Ethernet/WiFi".to_string()
}

fn parse_address_rows(json: &str) -> Vec<AddressRow> {
    if json.is_empty() || json == "null" {
        return vec![];
    }
    if json.starts_with('[') {
        serde_json::from_str(json).unwrap_or_default()
    } else {
        serde_json::from_str::<AddressRow>(json)
            .map(|row| vec![row])
            .unwrap_or_default()
    }
}

pub fn supplement_interfaces(interfaces: &mut Vec<NetworkInterface>) {
    let script = r#"
$rows = @()
Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | ForEach-Object {
  $rows += [PSCustomObject]@{ Name = $_.InterfaceAlias; Address = $_.IPAddress; Family = 'IPv4' }
}
Get-NetIPAddress -AddressFamily IPv6 -ErrorAction SilentlyContinue | Where-Object {
  $_.IPAddress -notlike 'fe80:*' -and $_.IPAddress -ne '::1'
} | ForEach-Object {
  $rows += [PSCustomObject]@{ Name = $_.InterfaceAlias; Address = $_.IPAddress; Family = 'IPv6' }
}
$json = @($rows) | ConvertTo-Json -Compress
"#;

    let Ok(json) = run_powershell_json(script) else {
        return;
    };

    for row in parse_address_rows(&json) {
        if row.name.is_empty() || row.address.is_empty() {
            continue;
        }

        let by_name = interfaces.iter().position(|i| i.name == row.name);
        let by_ip = interfaces.iter().position(|i| {
            i.ipv4.contains(&row.address) || i.ipv6.contains(&row.address)
        });

        if let Some(idx) = by_name {
            let iface = &mut interfaces[idx];
            if row.family == "IPv4" {
                if !iface.ipv4.contains(&row.address) {
                    iface.ipv4.push(row.address.clone());
                }
            } else if !iface.ipv6.contains(&row.address) {
                iface.ipv6.push(row.address.clone());
            }
            iface.interface_type = detect_interface_type(&iface.name, &row.address);
            if row.address.starts_with("127.") {
                iface.status = "loopback".to_string();
            } else {
                iface.status = "up".to_string();
            }
        } else if let Some(idx) = by_ip {
            let iface = &mut interfaces[idx];
            if is_guid_like(&iface.name) || iface.name.len() < row.name.len() {
                iface.name = row.name.clone();
            }
            if row.family == "IPv4" {
                if !iface.ipv4.contains(&row.address) {
                    iface.ipv4.push(row.address.clone());
                }
            } else if !iface.ipv6.contains(&row.address) {
                iface.ipv6.push(row.address.clone());
            }
            iface.interface_type = detect_interface_type(&iface.name, &row.address);
        } else {
            let mut iface = NetworkInterface {
                name: row.name.clone(),
                mac: String::new(),
                ipv4: Vec::new(),
                ipv6: Vec::new(),
                status: if row.address.starts_with("127.") {
                    "loopback".to_string()
                } else {
                    "up".to_string()
                },
                interface_type: detect_interface_type(&row.name, &row.address),
            };
            if row.family == "IPv4" {
                iface.ipv4.push(row.address);
            } else {
                iface.ipv6.push(row.address);
            }
            interfaces.push(iface);
        }
    }

    for iface in interfaces.iter_mut() {
        iface.ipv4.sort_by(|a, b| {
            ipv4_proximity_rank(a)
                .cmp(&ipv4_proximity_rank(b))
                .then_with(|| a.cmp(b))
        });
        if let Some(ip) = iface.ipv4.first().or(iface.ipv6.first()) {
            iface.interface_type = detect_interface_type(&iface.name, ip);
        }
    }

    interfaces.sort_by(|a, b| {
        interface_proximity_rank(a)
            .cmp(&interface_proximity_rank(b))
            .then_with(|| a.name.cmp(&b.name))
    });
}
