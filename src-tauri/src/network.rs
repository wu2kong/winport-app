/// Rank CGNAT / shared-address space (100.64.0.0/10), commonly used by Tailscale.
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

pub fn detect_interface_type(name: &str, ip: &str) -> String {
    let lower = name.to_lowercase();
    if lower.contains("loopback")
        || lower == "lo"
        || lower == "lo0"
        || ip.starts_with("127.")
    {
        return "Loopback".to_string();
    }
    if is_cgnat_v4(ip)
        || ip.starts_with("198.18.")
        || ip.starts_with("198.19.")
        || lower.contains("tailscale")
        || lower.contains("wireguard")
        || lower.contains("zerotier")
        || lower.contains("nodebaby")
        || lower.contains("wintun")
        || lower.contains("vpn")
        || lower.contains("vethernet")
        || lower.contains("hyper-v")
        || lower.starts_with("utun")
        || lower.starts_with("ipsec")
        || lower.starts_with("ppp")
        || lower.contains("tun")
        || lower.contains("tap")
    {
        return "VPN/虚拟网卡".to_string();
    }
    if ip.starts_with("10.") && (lower.contains("virtual") || lower.contains("vethernet")) {
        return "VPN/虚拟网卡".to_string();
    }
    if lower.starts_with("awdl") || lower.starts_with("llw") {
        return "隔空投送".to_string();
    }
    if lower.starts_with("bridge")
        || lower.starts_with("gif")
        || lower.starts_with("stf")
        || lower.starts_with("anpi")
        || lower.starts_with("vmenet")
        || lower.starts_with("ap")
    {
        return "VPN/虚拟网卡".to_string();
    }
    if lower.contains("wi-fi") || lower.contains("wifi") {
        return "Wi-Fi".to_string();
    }
    if lower.contains("ethernet") || lower.contains("thunderbolt") {
        return "Ethernet".to_string();
    }
    "Ethernet/WiFi".to_string()
}
