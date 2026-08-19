use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::net::{Shutdown, SocketAddr, TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WebSiteConfig {
    pub id: String,
    pub name: String,
    pub root_dir: String,
    pub listen_addr: String,
    pub listen_port: u16,
    /// When true, directories without index.html show a file listing.
    #[serde(default = "default_true")]
    pub list_dir: bool,
    pub status: String,
    pub error_message: Option<String>,
    pub created_at: String,
}

pub struct SiteRuntime {
    stop: Arc<AtomicBool>,
    list_dir: Arc<AtomicBool>,
}

#[derive(Default)]
pub struct SiteManager {
    runtimes: Mutex<HashMap<String, SiteRuntime>>,
}

impl SiteManager {
    pub fn is_running(&self, id: &str) -> bool {
        self.runtimes.lock().unwrap().contains_key(id)
    }

    pub fn stop(&self, id: &str) {
        if let Some(runtime) = self.runtimes.lock().unwrap().remove(id) {
            runtime.stop.store(true, Ordering::SeqCst);
            thread::sleep(Duration::from_millis(80));
        }
    }

    pub fn set_list_dir(&self, id: &str, enabled: bool) {
        if let Some(runtime) = self.runtimes.lock().unwrap().get(id) {
            runtime.list_dir.store(enabled, Ordering::SeqCst);
        }
    }

    pub fn start(&self, site: &WebSiteConfig) -> Result<(), String> {
        if self.is_running(&site.id) {
            return Ok(());
        }

        let root = PathBuf::from(&site.root_dir);
        if !root.is_dir() {
            return Err(format!("站点目录不存在: {}", site.root_dir));
        }
        let root = root
            .canonicalize()
            .map_err(|e| format!("无法解析站点目录: {}", e))?;

        let addr: SocketAddr = format!("{}:{}", site.listen_addr, site.listen_port)
            .parse()
            .map_err(|e| format!("无效监听地址: {}", e))?;

        let listener = TcpListener::bind(addr)
            .map_err(|e| format!("绑定 {} 失败: {}（端口可能已被占用）", addr, e))?;
        listener
            .set_nonblocking(true)
            .map_err(|e| format!("设置非阻塞失败: {}", e))?;

        let stop = Arc::new(AtomicBool::new(false));
        let list_dir = Arc::new(AtomicBool::new(site.list_dir));
        let stop_flag = Arc::clone(&stop);
        let list_dir_flag = Arc::clone(&list_dir);
        let root_dir = root;

        thread::Builder::new()
            .name(format!("web-{}", site.listen_port))
            .spawn(move || serve_loop(listener, root_dir, stop_flag, list_dir_flag))
            .map_err(|e| format!("启动服务线程失败: {}", e))?;

        thread::sleep(Duration::from_millis(30));
        if let Err(e) = probe_local(site.listen_addr.as_str(), site.listen_port) {
            stop.store(true, Ordering::SeqCst);
            return Err(format!("服务已绑定但自检失败: {}", e));
        }

        self.runtimes.lock().unwrap().insert(
            site.id.clone(),
            SiteRuntime { stop, list_dir },
        );
        Ok(())
    }
}

fn probe_local(listen_addr: &str, port: u16) -> Result<(), String> {
    let host = if listen_addr == "0.0.0.0" || listen_addr == "::" {
        "127.0.0.1"
    } else {
        listen_addr
    };
    let mut stream = TcpStream::connect_timeout(
        &format!("{host}:{port}")
            .parse()
            .map_err(|e| format!("{e}"))?,
        Duration::from_millis(500),
    )
    .map_err(|e| e.to_string())?;
    stream
        .set_read_timeout(Some(Duration::from_millis(800)))
        .ok();
    stream
        .set_write_timeout(Some(Duration::from_millis(800)))
        .ok();
    let req = format!(
        "HEAD / HTTP/1.1\r\nHost: {host}:{port}\r\nConnection: close\r\n\r\n"
    );
    stream.write_all(req.as_bytes()).map_err(|e| e.to_string())?;
    let mut buf = [0u8; 128];
    let n = stream.read(&mut buf).map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&buf[..n]);
    if text.starts_with("HTTP/1.") {
        Ok(())
    } else {
        Err(format!(
            "意外响应: {}",
            text.chars().take(40).collect::<String>()
        ))
    }
}

fn serve_loop(
    listener: TcpListener,
    root_dir: PathBuf,
    stop: Arc<AtomicBool>,
    list_dir: Arc<AtomicBool>,
) {
    while !stop.load(Ordering::SeqCst) {
        match listener.accept() {
            Ok((stream, _)) => {
                let root = root_dir.clone();
                let list_dir = Arc::clone(&list_dir);
                let _ = thread::Builder::new()
                    .name("web-conn".into())
                    .spawn(move || {
                        if let Err(e) =
                            handle_client(stream, &root, list_dir.load(Ordering::SeqCst))
                        {
                            eprintln!("[web] client error: {e}");
                        }
                    });
            }
            Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                thread::sleep(Duration::from_millis(40));
            }
            Err(ref e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(e) => {
                eprintln!("[web] accept error: {e}");
                thread::sleep(Duration::from_millis(80));
            }
        }
    }
}

enum Resolved {
    File(PathBuf),
    Directory { path: PathBuf, url_path: String },
}

fn handle_client(
    mut stream: TcpStream,
    root_dir: &Path,
    list_dir: bool,
) -> Result<(), String> {
    stream
        .set_read_timeout(Some(Duration::from_secs(8)))
        .ok();
    stream
        .set_write_timeout(Some(Duration::from_secs(8)))
        .ok();

    let mut buffer = Vec::with_capacity(4096);
    let mut chunk = [0u8; 2048];
    loop {
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                buffer.extend_from_slice(&chunk[..n]);
                if buffer.windows(4).any(|w| w == b"\r\n\r\n") || buffer.len() > 64 * 1024 {
                    break;
                }
            }
            Err(ref e)
                if e.kind() == std::io::ErrorKind::WouldBlock
                    || e.kind() == std::io::ErrorKind::TimedOut =>
            {
                break;
            }
            Err(e) => return Err(e.to_string()),
        }
    }

    if buffer.is_empty() {
        return Ok(());
    }

    let header_text = String::from_utf8_lossy(&buffer);
    let request_line = header_text.lines().next().unwrap_or("");
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("GET").to_ascii_uppercase();
    let raw_path = parts.next().unwrap_or("/");

    if method != "GET" && method != "HEAD" {
        write_response(
            &mut stream,
            405,
            "text/plain; charset=utf-8",
            b"Method Not Allowed",
            false,
        )?;
        return Ok(());
    }

    let url_path = raw_path.split('?').next().unwrap_or("/");
    let decoded = percent_decode(url_path);
    let rel = decoded.trim_start_matches('/');

    match resolve_path(root_dir, rel, list_dir) {
        Ok(Resolved::File(file_path)) => match fs::read(&file_path) {
            Ok(body) => {
                let mime = mime_for_path(&file_path);
                write_response(&mut stream, 200, &mime, &body, method == "HEAD")?;
            }
            Err(_) => write_response(
                &mut stream,
                404,
                "text/plain; charset=utf-8",
                b"Not Found",
                false,
            )?,
        },
        Ok(Resolved::Directory { path, url_path }) => {
            let html = render_directory_listing(&path, &url_path);
            write_response(
                &mut stream,
                200,
                "text/html; charset=utf-8",
                html.as_bytes(),
                method == "HEAD",
            )?;
        }
        Err(_) => write_response(
            &mut stream,
            404,
            "text/plain; charset=utf-8",
            b"Not Found",
            false,
        )?,
    }

    let _ = stream.shutdown(Shutdown::Both);
    Ok(())
}

fn write_response(
    stream: &mut TcpStream,
    status: u16,
    content_type: &str,
    body: &[u8],
    head_only: bool,
) -> Result<(), String> {
    let reason = match status {
        200 => "OK",
        404 => "Not Found",
        405 => "Method Not Allowed",
        _ => "Error",
    };
    let header = format!(
        "HTTP/1.1 {status} {reason}\r\n\
Content-Type: {content_type}\r\n\
Content-Length: {}\r\n\
Connection: close\r\n\
Cache-Control: no-cache\r\n\
Access-Control-Allow-Origin: *\r\n\
\r\n",
        body.len()
    );
    stream
        .write_all(header.as_bytes())
        .map_err(|e| e.to_string())?;
    if !head_only {
        stream.write_all(body).map_err(|e| e.to_string())?;
    }
    stream.flush().map_err(|e| e.to_string())?;
    Ok(())
}

fn resolve_path(root: &Path, rel: &str, list_dir: bool) -> Result<Resolved, String> {
    let mut joined = root.to_path_buf();
    if !rel.is_empty() {
        for component in Path::new(rel).components() {
            match component {
                Component::Normal(part) => joined.push(part),
                Component::CurDir => {}
                Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                    return Err("非法路径".to_string());
                }
            }
        }
    }

    let canonical = if joined.exists() {
        joined
            .canonicalize()
            .map_err(|e| format!("路径无效: {}", e))?
    } else {
        return Err("不存在".to_string());
    };

    if !path_is_within(&canonical, root) {
        return Err("非法路径".to_string());
    }

    if canonical.is_dir() {
        for name in ["index.html", "index.htm"] {
            let index = canonical.join(name);
            if index.is_file() {
                return Ok(Resolved::File(index));
            }
        }
        if list_dir {
            let url_path = if rel.is_empty() {
                "/".to_string()
            } else {
                format!("/{}/", rel.trim_matches('/'))
            };
            return Ok(Resolved::Directory {
                path: canonical,
                url_path,
            });
        }
        return Err("目录无 index".to_string());
    }

    if canonical.is_file() {
        Ok(Resolved::File(canonical))
    } else {
        Err("不是文件".to_string())
    }
}

fn render_directory_listing(dir: &Path, url_path: &str) -> String {
    let title = html_escape(url_path);
    let mut entries: Vec<(String, bool, u64)> = Vec::new();

    if let Ok(read_dir) = fs::read_dir(dir) {
        for entry in read_dir.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.starts_with('.') {
                continue;
            }
            let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
            let size = if is_dir {
                0
            } else {
                entry.metadata().map(|m| m.len()).unwrap_or(0)
            };
            entries.push((name, is_dir, size));
        }
    }

    entries.sort_by(|a, b| match (a.1, b.1) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.0.to_ascii_lowercase().cmp(&b.0.to_ascii_lowercase()),
    });

    let mut rows = String::new();
    if url_path != "/" {
        let parent = parent_url(url_path);
        rows.push_str(&format!(
            r#"<tr><td><a href="{parent}">../</a></td><td></td><td>上级目录</td></tr>"#
        ));
    }

    for (name, is_dir, size) in entries {
        let href_name = percent_encode(&name);
        let display = html_escape(&name);
        let (href, label, size_label) = if is_dir {
            (
                format!("{url_path}{href_name}/"),
                format!("{display}/"),
                "-".to_string(),
            )
        } else {
            (
                format!("{url_path}{href_name}"),
                display,
                format_size(size),
            )
        };
        rows.push_str(&format!(
            r#"<tr><td><a href="{href}">{label}</a></td><td class="size">{size_label}</td><td>{}</td></tr>"#,
            if is_dir { "目录" } else { "文件" }
        ));
    }

    format!(
        r#"<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>Index of {title}</title>
<style>
  body {{ font-family: ui-sans-serif, system-ui, sans-serif; margin: 2rem; color: #0f172a; background: #f8fafc; }}
  h1 {{ font-size: 1.25rem; font-weight: 600; margin-bottom: 1rem; }}
  table {{ width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #e2e8f0; border-radius: 0.75rem; overflow: hidden; }}
  th, td {{ text-align: left; padding: 0.6rem 0.9rem; border-bottom: 1px solid #f1f5f9; font-size: 0.875rem; }}
  th {{ background: #f8fafc; color: #64748b; font-weight: 500; }}
  tr:last-child td {{ border-bottom: none; }}
  a {{ color: #2563eb; text-decoration: none; }}
  a:hover {{ text-decoration: underline; }}
  .size {{ color: #64748b; font-variant-numeric: tabular-nums; white-space: nowrap; }}
</style>
</head>
<body>
  <h1>Index of {title}</h1>
  <table>
    <thead><tr><th>名称</th><th>大小</th><th>类型</th></tr></thead>
    <tbody>{rows}</tbody>
  </table>
</body>
</html>"#
    )
}

fn parent_url(url_path: &str) -> String {
    let trimmed = url_path.trim_end_matches('/');
    if trimmed.is_empty() || trimmed == "/" {
        return "/".to_string();
    }
    match trimmed.rsplit_once('/') {
        Some(("", _)) => "/".to_string(),
        Some((parent, _)) if parent.is_empty() => "/".to_string(),
        Some((parent, _)) => format!("{parent}/"),
        None => "/".to_string(),
    }
}

fn format_size(size: u64) -> String {
    const UNITS: [&str; 4] = ["B", "KB", "MB", "GB"];
    let mut value = size as f64;
    let mut unit = 0;
    while value >= 1024.0 && unit < UNITS.len() - 1 {
        value /= 1024.0;
        unit += 1;
    }
    if unit == 0 {
        format!("{size} B")
    } else {
        format!("{value:.1} {}", UNITS[unit])
    }
}

fn html_escape(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn percent_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for b in input.as_bytes() {
        match *b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*b as char);
            }
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

fn path_is_within(path: &Path, root: &Path) -> bool {
    #[cfg(windows)]
    {
        let normalize = |p: &Path| {
            p.to_string_lossy()
                .trim_start_matches(r"\\?\")
                .replace('/', "\\")
                .to_ascii_lowercase()
        };
        let path_s = normalize(path);
        let root_s = normalize(root);
        path_s == root_s || path_s.starts_with(&(root_s + "\\"))
    }
    #[cfg(not(windows))]
    {
        path.starts_with(root)
    }
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (from_hex(bytes[i + 1]), from_hex(bytes[i + 2])) {
                out.push((h << 4) | l);
                i += 3;
                continue;
            }
        }
        out.push(if bytes[i] == b'+' { b' ' } else { bytes[i] });
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn from_hex(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn mime_for_path(path: &Path) -> String {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "html" | "htm" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "txt" | "md" => "text/plain; charset=utf-8",
        "wasm" => "application/wasm",
        "map" => "application/json",
        "xml" => "application/xml",
        "pdf" => "application/pdf",
        _ => "application/octet-stream",
    }
    .to_string()
}

pub fn open_directory(path: &str) -> Result<(), String> {
    let p = Path::new(path);
    if !p.exists() {
        return Err(format!("目录不存在: {}", path));
    }
    #[cfg(windows)]
    {
        std::process::Command::new("explorer")
            .arg(path)
            .spawn()
            .map_err(|e| format!("打开目录失败: {}", e))?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("/usr/bin/open")
            .arg(path)
            .spawn()
            .map_err(|e| format!("打开目录失败: {}", e))?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(path)
            .spawn()
            .map_err(|e| format!("打开目录失败: {}", e))?;
    }
    Ok(())
}

pub fn open_url(url: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", url])
            .spawn()
            .map_err(|e| format!("打开浏览器失败: {}", e))?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("/usr/bin/open")
            .arg(url)
            .spawn()
            .map_err(|e| format!("打开浏览器失败: {}", e))?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(url)
            .spawn()
            .map_err(|e| format!("打开浏览器失败: {}", e))?;
    }
    Ok(())
}

pub fn site_url(listen_addr: &str, listen_port: u16) -> String {
    let host = if listen_addr == "0.0.0.0" || listen_addr == "::" {
        "127.0.0.1"
    } else {
        listen_addr
    };
    format!("http://{}:{}", host, listen_port)
}
