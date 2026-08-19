use crate::app::{interface_proximity_rank, ipv4_proximity_rank, ListeningPort, NetworkInterface};
use crate::network::detect_interface_type;
use std::collections::HashMap;
use std::path::Path;
use std::process::Command;

#[derive(Default, Clone)]
struct IfaceMeta {
    mac: String,
    status: String,
    friendly_name: String,
}

fn run_cmd(bin: &str, args: &[&str]) -> Result<String, String> {
    let output = Command::new(bin)
        .args(args)
        .output()
        .map_err(|e| format!("无法执行 {bin}: {e}"))?;
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

fn first_existing(candidates: &[&'static str]) -> Option<&'static str> {
    candidates.iter().copied().find(|p| *p == "lsof" || Path::new(p).exists())
}

fn parse_ifconfig(text: &str) -> HashMap<String, IfaceMeta> {
    let mut map: HashMap<String, IfaceMeta> = HashMap::new();
    let mut current = String::new();

    for line in text.lines() {
        if !line.starts_with('\t') && !line.starts_with(' ') {
            if let Some(name) = line.split(':').next() {
                if !name.is_empty() {
                    current = name.to_string();
                    map.entry(current.clone()).or_default();
                }
            }
            continue;
        }
        if current.is_empty() {
            continue;
        }
        let trimmed = line.trim();
        if let Some(mac) = trimmed.strip_prefix("ether ") {
            let mac = mac.split_whitespace().next().unwrap_or(mac).to_uppercase();
            map.entry(current.clone()).or_default().mac = mac;
        } else if let Some(status) = trimmed.strip_prefix("status: ") {
            map.entry(current.clone()).or_default().status = status.trim().to_string();
        }
    }
    map
}

fn parse_networksetup(text: &str) -> HashMap<String, IfaceMeta> {
    let mut map: HashMap<String, IfaceMeta> = HashMap::new();
    let mut port = String::new();
    let mut device = String::new();

    let flush = |map: &mut HashMap<String, IfaceMeta>, port: &str, device: &str, mac: &str| {
        if device.is_empty() {
            return;
        }
        let friendly = if port.is_empty() {
            device.to_string()
        } else if port.contains(device) {
            port.to_string()
        } else {
            format!("{port} ({device})")
        };
        let entry = map.entry(device.to_string()).or_default();
        entry.friendly_name = friendly;
        if !mac.is_empty() {
            entry.mac = mac.to_uppercase();
        }
    };

    let mut mac = String::new();
    for line in text.lines() {
        let line = line.trim();
        if line.starts_with("Hardware Port:") {
            if !device.is_empty() {
                flush(&mut map, &port, &device, &mac);
            }
            port = line.replacen("Hardware Port:", "", 1).trim().to_string();
            device.clear();
            mac.clear();
        } else if line.starts_with("Device:") {
            device = line.replacen("Device:", "", 1).trim().to_string();
        } else if line.starts_with("Ethernet Address:") {
            mac = line.replacen("Ethernet Address:", "", 1).trim().to_string();
        }
    }
    if !device.is_empty() {
        flush(&mut map, &port, &device, &mac);
    }
    map
}

fn bsd_name(iface: &NetworkInterface) -> String {
    if let Some(start) = iface.name.rfind('(') {
        if let Some(end) = iface.name.rfind(')') {
            if end > start {
                return iface.name[start + 1..end].to_string();
            }
        }
    }
    iface.name.split_whitespace().last().unwrap_or(&iface.name).to_string()
}

/// Fill MAC / friendly names / types from ifconfig + networksetup.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn supplement_interfaces(interfaces: &mut Vec<NetworkInterface>) {
    let mut meta = parse_ifconfig(
        &run_cmd("/sbin/ifconfig", &["-a"]).unwrap_or_default(),
    );
    let setup = parse_networksetup(
        &run_cmd("/usr/sbin/networksetup", &["-listallhardwareports"]).unwrap_or_default(),
    );
    for (device, info) in setup {
        let entry = meta.entry(device).or_default();
        if !info.friendly_name.is_empty() {
            entry.friendly_name = info.friendly_name;
        }
        if !info.mac.is_empty() {
            entry.mac = info.mac;
        }
    }

    for iface in interfaces.iter_mut() {
        let key = bsd_name(iface);
        if let Some(info) = meta.get(&key) {
            if iface.mac.is_empty() && !info.mac.is_empty() {
                iface.mac = info.mac.clone();
            }
            if !info.friendly_name.is_empty() {
                iface.name = info.friendly_name.clone();
            }
            if info.status == "active" {
                iface.status = "up".to_string();
            }
        }
        if let Some(ip) = iface.ipv4.first().or(iface.ipv6.first()) {
            iface.interface_type = detect_interface_type(&iface.name, ip);
        } else if key == "lo0" || iface.name.to_lowercase().contains("loopback") {
            iface.interface_type = "Loopback".to_string();
            iface.status = "loopback".to_string();
        } else {
            iface.interface_type = detect_interface_type(&iface.name, "");
        }
    }

    for iface in interfaces.iter_mut() {
        iface.ipv4.sort_by(|a, b| {
            ipv4_proximity_rank(a)
                .cmp(&ipv4_proximity_rank(b))
                .then_with(|| a.cmp(b))
        });
    }
    interfaces.sort_by(|a, b| {
        interface_proximity_rank(a)
            .cmp(&interface_proximity_rank(b))
            .then_with(|| a.name.cmp(&b.name))
    });
}

fn parse_lsof_endpoint(name: &str, addr_type: &str) -> Option<(String, u16)> {
    let name = name.split_whitespace().next().unwrap_or(name);
    if name.is_empty() || name == "*:*" {
        return None;
    }

    let (addr_raw, port_raw) = if let Some(rest) = name.strip_prefix('[') {
        let (host, port) = rest.split_once("]:")?;
        (host, port)
    } else {
        let idx = name.rfind(':')?;
        (&name[..idx], &name[idx + 1..])
    };

    let port: u16 = port_raw.parse().ok()?;
    if port == 0 {
        return None;
    }

    let addr = if addr_raw == "*" {
        if addr_type.eq_ignore_ascii_case("IPv6") {
            "::".to_string()
        } else {
            "0.0.0.0".to_string()
        }
    } else {
        addr_raw.trim_matches(['[', ']']).to_string()
    };
    Some((addr, port))
}

fn parse_lsof_output(text: &str, default_state: &str) -> Vec<ListeningPort> {
    let mut ports = Vec::new();
    let mut pid: u32 = 0;
    let mut command = String::new();
    let mut proto = String::new();
    let mut addr_type = String::new();
    let mut name = String::new();

    let flush = |ports: &mut Vec<ListeningPort>,
                 pid: u32,
                 command: &str,
                 proto: &str,
                 addr_type: &str,
                 name: &str| {
        if pid == 0 || proto.is_empty() || name.is_empty() {
            return;
        }
        let Some((local_address, local_port)) = parse_lsof_endpoint(name, addr_type) else {
            return;
        };
        let protocol = proto.to_uppercase();
        let state = if protocol == "TCP" {
            if default_state.is_empty() {
                "LISTEN".to_string()
            } else {
                default_state.to_string()
            }
        } else {
            String::new()
        };
        let process_name = if command.is_empty() {
            format!("PID:{pid}")
        } else {
            command.to_string()
        };
        ports.push(ListeningPort {
            protocol,
            local_address,
            local_port,
            pid,
            process_name,
            state,
        });
    };

    for line in text.lines() {
        if line.is_empty() {
            continue;
        }
        let (tag, value) = line.split_at(1);
        match tag {
            "p" => {
                flush(&mut ports, pid, &command, &proto, &addr_type, &name);
                pid = value.parse().unwrap_or(0);
                command.clear();
                proto.clear();
                addr_type.clear();
                name.clear();
            }
            "c" => command = value.to_string(),
            "t" => addr_type = value.to_string(),
            "P" => proto = value.to_string(),
            "f" => {
                flush(&mut ports, pid, &command, &proto, &addr_type, &name);
                proto.clear();
                addr_type.clear();
                name.clear();
            }
            "n" => name = value.to_string(),
            _ => {}
        }
    }
    flush(&mut ports, pid, &command, &proto, &addr_type, &name);
    ports
}

fn run_lsof(extra: &[&str]) -> Result<String, String> {
    let bin = first_existing(&["/usr/sbin/lsof", "/usr/bin/lsof", "lsof"])
        .ok_or_else(|| "未找到 lsof".to_string())?;
    let mut args = vec!["-nP", "+c", "0", "-F", "pctPn"];
    args.extend_from_slice(extra);
    run_cmd(bin, &args)
}

pub fn get_listening_ports() -> Result<Vec<ListeningPort>, String> {
    let tcp = run_lsof(&["-iTCP", "-sTCP:LISTEN"])?;
    let udp = run_lsof(&["-iUDP"]).unwrap_or_default();

    let mut ports = parse_lsof_output(&tcp, "LISTENING");
    ports.extend(parse_lsof_output(&udp, ""));

    let mut seen = std::collections::HashSet::new();
    ports.retain(|p| {
        seen.insert((
            p.protocol.clone(),
            p.local_address.clone(),
            p.local_port,
            p.pid,
        ))
    });
    ports.sort_by_key(|p| p.local_port);
    Ok(ports)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_lsof_tcp_wildcard() {
        let text = "p755\ncControlCenter\nf11\ntIPv4\nPTCP\nn*:7000\n";
        let ports = parse_lsof_output(text, "LISTENING");
        assert_eq!(ports.len(), 1);
        assert_eq!(ports[0].local_address, "0.0.0.0");
        assert_eq!(ports[0].local_port, 7000);
        assert_eq!(ports[0].pid, 755);
        assert_eq!(ports[0].process_name, "ControlCenter");
        assert_eq!(ports[0].state, "LISTENING");
    }

    #[test]
    fn parse_lsof_ipv6_and_udp_skip_star() {
        let text = "\
p674\n\
crapportd\n\
f10\n\
tIPv6\n\
PTCP\n\
n*:60489\n\
f7\n\
tIPv4\n\
PUDP\n\
n*:*\n\
f23\n\
tIPv4\n\
PUDP\n\
n*:3722\n";
        let ports = parse_lsof_output(text, "LISTENING");
        assert_eq!(ports.len(), 2);
        assert_eq!(ports[0].local_address, "::");
        assert_eq!(ports[0].local_port, 60489);
        assert_eq!(ports[0].protocol, "TCP");
        assert_eq!(ports[1].protocol, "UDP");
        assert_eq!(ports[1].local_port, 3722);
        assert_eq!(ports[1].state, "");
    }

    #[test]
    fn parse_networksetup_wifi() {
        let text = "\
Hardware Port: Wi-Fi\n\
Device: en0\n\
Ethernet Address: 60:3e:5f:84:61:bc\n";
        let map = parse_networksetup(text);
        let en0 = map.get("en0").expect("en0");
        assert_eq!(en0.friendly_name, "Wi-Fi (en0)");
        assert_eq!(en0.mac, "60:3E:5F:84:61:BC");
    }

    #[test]
    fn listening_ports_from_system() {
        let ports = get_listening_ports().expect("lsof");
        assert!(
            ports.iter().any(|p| p.protocol == "TCP" && p.local_port > 0),
            "should find at least one TCP listen port"
        );
    }
}
