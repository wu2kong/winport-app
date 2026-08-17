use serde::Serialize;
use std::process::Command;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PublicIpInfo {
    pub ipv4: Option<String>,
    pub ipv6: Option<String>,
}

fn curl_fetch(url: &str, ip_version: u8) -> Option<String> {
    let ip_flag = match ip_version {
        4 => "-4",
        6 => "-6",
        _ => "",
    };

    let mut args = vec!["-s", "--max-time", "5"];
    if !ip_flag.is_empty() {
        args.push(ip_flag);
    }
    args.push(url);

    let output = Command::new("curl").args(&args).output().ok()?;
    if !output.status.success() {
        return None;
    }

    let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if text.is_empty() || text.contains('<') {
        return None;
    }

    let ip = text.lines().next()?.trim().to_string();
    if ip.len() > 64 {
        return None;
    }
    Some(ip)
}

fn fetch_ipv4() -> Option<String> {
    const URLS: &[&str] = &[
        "https://api.ipify.org",
        "https://icanhazip.com",
        "https://ifconfig.me/ip",
    ];
    for url in URLS {
        if let Some(ip) = curl_fetch(url, 4) {
            if ip.contains('.') {
                return Some(ip);
            }
        }
    }
    None
}

fn fetch_ipv6() -> Option<String> {
    const URLS: &[&str] = &["https://api6.ipify.org", "https://v6.ident.me"];
    for url in URLS {
        if let Some(ip) = curl_fetch(url, 6) {
            if ip.contains(':') {
                return Some(ip);
            }
        }
    }
    None
}

pub fn fetch_public_ips() -> PublicIpInfo {
    PublicIpInfo {
        ipv4: fetch_ipv4(),
        ipv6: fetch_ipv6(),
    }
}
