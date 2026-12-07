// System-browser Firebase sign-in. The loopback secret and credential are never
// persisted. The credential is accepted once, on a random path, from this origin.
use crate::storage::{Failure, Result};
use serde_json::{json, Value};
use std::{
    io::{Read, Write},
    net::{TcpListener, TcpStream},
    process::Command,
    sync::{Arc, Mutex, OnceLock},
    time::{Duration, Instant},
};
struct Flow {
    secret: String,
    result: Arc<Mutex<Value>>,
    cancel: Arc<std::sync::atomic::AtomicBool>,
}
static FLOW: OnceLock<Mutex<Option<Flow>>> = OnceLock::new();
fn failure(message: &str) -> Failure {
    Failure::new("AuthenticationError", message)
}
fn open(url: &str) -> Result<()> {
    #[cfg(target_os = "macos")]
    let status = Command::new("open").arg(url).status()?;
    #[cfg(target_os = "windows")]
    let status = Command::new("rundll32")
        .args(["url.dll,FileProtocolHandler", url])
        .status()?;
    #[cfg(target_os = "linux")]
    let status = Command::new("xdg-open").arg(url).status()?;
    if !status.success() {
        return Err(failure("Could not open the system browser."));
    }
    Ok(())
}
fn respond(stream: &mut TcpStream, code: &str, mime: &str, body: &[u8]) {
    let header=format!("HTTP/1.1 {code}\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n",body.len());
    let _ = stream.write_all(header.as_bytes());
    let _ = stream.write_all(body);
}
fn serve(
    mut stream: TcpStream,
    port: u16,
    secret: &str,
    mode: &str,
    auth_port: u16,
    result: &Arc<Mutex<Value>>,
) -> bool {
    // BSD/macOS accept() may inherit O_NONBLOCK from our polling listener.
    // Browsers can preconnect before sending HTTP: WouldBlock is not EOF.
    if stream.set_nonblocking(false).is_err() {
        return false;
    }
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    let mut data = Vec::new();
    let mut buffer = [0u8; 4096];
    let header_end;
    loop {
        match stream.read(&mut buffer) {
            Ok(0) | Err(_) => return false,
            Ok(n) => data.extend_from_slice(&buffer[..n]),
        };
        if data.len() > 32000 {
            return false;
        }
        if let Some(at) = data.windows(4).position(|part| part == b"\r\n\r\n") {
            header_end = at + 4;
            break;
        }
    }
    let header = String::from_utf8_lossy(&data[..header_end]).to_string();
    let first = header.lines().next().unwrap_or("");
    if !header
        .lines()
        .any(|line| line.eq_ignore_ascii_case(&format!("Host: 127.0.0.1:{port}")))
    {
        return false;
    }
    let base = format!("/{secret}");
    if first == format!("GET {base}/ HTTP/1.1") {
        let html = format!(
            r#"<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>ScribeForge sign in</title><style>body{{font:17px system-ui;max-width:500px;margin:12vh auto;padding:24px}}button{{padding:12px;background:#49339A;color:white;border:0;border-radius:6px}}button:disabled{{opacity:.6}}</style><h1>Sign in to ScribeForge</h1><button id="google" disabled>Continue with Google</button> <button id="cancel">Cancel</button><p id="state" role="status">Preparing secure Google sign-in…</p><script type="module">
let cancelled=false;
document.querySelector('#cancel').onclick=async()=>{{cancelled=true;try{{await fetch('./cancel',{{method:'POST'}});}}finally{{document.querySelector('#state').textContent='Sign-in cancelled. Return to ScribeForge.';}}}};
import('./bridge.mjs').then(module=>cancelled?null:module.startGoogleBridge({{mode:{mode_json},authPort:{auth_port}}})).catch(error=>{{if(cancelled)return;document.querySelector('#state').textContent='Could not load secure sign-in. Return to ScribeForge and try again. '+error.message;}});
</script>"#,
            mode_json = serde_json::to_string(mode).unwrap()
        );
        respond(
            &mut stream,
            "200 OK",
            "text/html; charset=utf-8",
            html.as_bytes(),
        );
    } else if first == format!("GET {base}/bridge.mjs HTTP/1.1") {
        respond(
            &mut stream,
            "200 OK",
            "text/javascript",
            include_bytes!("../../js/forge/google-auth-bridge.js"),
        );
    } else if first == format!("GET {base}/forge-config.js HTTP/1.1") {
        respond(
            &mut stream,
            "200 OK",
            "text/javascript",
            if cfg!(debug_assertions) { include_bytes!("../../js/forge/forge-config.js") } else { include_bytes!("../../js/forge/forge-config.production.js") },
        );
    } else if first == format!("GET {base}/production-config.js HTTP/1.1") {
        respond(&mut stream, "200 OK", "text/javascript", include_bytes!("../../js/forge/production-config.js"));
    } else if first == format!("GET {base}/sdk.js HTTP/1.1") {
        respond(
            &mut stream,
            "200 OK",
            "text/javascript",
            include_bytes!("../../vendor/firebase/sdk.mjs"),
        );
    } else if first == format!("POST {base}/cancel HTTP/1.1") {
        if header
            .lines()
            .any(|line| line.eq_ignore_ascii_case(&format!("Origin: http://127.0.0.1:{port}")))
        {
            if let Ok(mut slot) = result.lock() {
                *slot = json!({"error":"Google sign-in cancelled."});
            }
            respond(&mut stream, "200 OK", "application/json", b"{}");
            return true;
        }
    } else if first == format!("POST {base}/credential HTTP/1.1") {
        if !header
            .lines()
            .any(|line| line.eq_ignore_ascii_case(&format!("Origin: http://127.0.0.1:{port}")))
        {
            return false;
        }
        let length = header
            .lines()
            .find_map(|line| {
                line.split_once(':')
                    .filter(|(key, _)| key.eq_ignore_ascii_case("content-length"))
                    .and_then(|(_, value)| value.trim().parse::<usize>().ok())
            })
            .unwrap_or(0);
        if length == 0 || length > 16000 {
            return false;
        }
        while data.len() < header_end + length {
            match stream.read(&mut buffer) {
                Ok(0) | Err(_) => return false,
                Ok(n) => data.extend_from_slice(&buffer[..n]),
            };
            if data.len() > header_end + 16000 {
                return false;
            }
        }
        if let Ok(value) = serde_json::from_slice::<Value>(&data[header_end..header_end + length]) {
            if value
                .get("idToken")
                .and_then(Value::as_str)
                .is_some_and(|token| !token.is_empty() && token.len() < 15000)
            {
                if let Ok(mut slot) = result.lock() {
                    *slot = json!({"idToken":value["idToken"]});
                }
                respond(&mut stream, "200 OK", "application/json", b"{}");
                return true;
            }
        }
    } else {
        respond(&mut stream, "404 Not Found", "text/plain", b"Unavailable");
    }
    false
}
pub fn run(action: &str, body: &Value, development: bool) -> Result<Value> {
    if action == "open-external" {
        let url = body["url"]
            .as_str()
            .ok_or_else(|| failure("Missing link."))?;
        if !(url == "https://forgestudios.web.app"
            || url.starts_with("https://forgestudios.web.app/#/"))
        {
            return Err(failure("Unsupported external link."));
        }
        open(url)?;
        return Ok(json!({}));
    }
    let mut flow = FLOW
        .get_or_init(|| Mutex::new(None))
        .lock()
        .map_err(|_| failure("Sign-in is unavailable."))?;
    if action == "google-auth-start" {
        let mode = body["mode"].as_str().unwrap_or("emulator");
        if !["emulator", "live", "production"].contains(&mode)
            || (!development && mode != "production")
        {
            return Err(failure("Unsupported authentication mode."));
        }
        if let Some(previous) = flow.take() {
            previous
                .cancel
                .store(true, std::sync::atomic::Ordering::SeqCst);
        }
        let auth_port = body["authPort"].as_u64().unwrap_or(9099);
        if !(1024..=65535).contains(&auth_port) {
            return Err(failure("Invalid local Auth emulator port."));
        }
        let auth_port = auth_port as u16;
        let listener = TcpListener::bind("127.0.0.1:0")?;
        listener.set_nonblocking(true)?;
        let port = listener.local_addr()?.port();
        let secret = uuid::Uuid::new_v4().to_string();
        let result = Arc::new(Mutex::new(json!({})));
        let cancel = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let url = format!("http://127.0.0.1:{port}/{secret}/");
        let thread_secret = secret.clone();
        let thread_result = result.clone();
        let thread_cancel = cancel.clone();
        let mode = mode.to_string();
        std::thread::spawn(move || {
            let started = Instant::now();
            while started.elapsed() < Duration::from_secs(180)
                && !thread_cancel.load(std::sync::atomic::Ordering::SeqCst)
            {
                match listener.accept() {
                    Ok((stream, _)) => {
                        if serve(
                            stream,
                            port,
                            &thread_secret,
                            &mode,
                            auth_port,
                            &thread_result,
                        ) {
                            return;
                        }
                    }
                    Err(_) => std::thread::sleep(Duration::from_millis(80)),
                }
            }
            if let Ok(mut slot) = thread_result.lock() {
                *slot = json!({"error":"Google sign-in expired."});
            }
        });
        *flow = Some(Flow {
            secret: secret.clone(),
            result,
            cancel,
        });
        if let Err(error) = open(&url) {
            if let Some(failed) = flow.take() {
                failed
                    .cancel
                    .store(true, std::sync::atomic::Ordering::SeqCst);
            }
            return Err(error);
        }
        return Ok(json!({"state":secret}));
    }
    let current = flow.as_ref().ok_or_else(|| failure("Sign-in expired."))?;
    if body["state"].as_str() != Some(current.secret.as_str()) {
        return Err(failure("Invalid sign-in state."));
    }
    if action == "google-auth-cancel" {
        current
            .cancel
            .store(true, std::sync::atomic::Ordering::SeqCst);
        *flow = None;
        return Ok(json!({}));
    }
    if action == "google-auth-result" {
        let mut result = current
            .result
            .lock()
            .map_err(|_| failure("Sign-in is unavailable."))?;
        return Ok(std::mem::replace(&mut *result, json!({})));
    }
    Err(failure("Unsupported sign-in action."))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn exchange(path: &str, origin: &str) -> (bool, Value) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let result = Arc::new(Mutex::new(json!({})));
        let slot = result.clone();
        let worker = std::thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            serve(stream, port, "secret", "emulator", 9099, &slot)
        });
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(4)))
            .unwrap();
        let body = r#"{"idToken":"test-only-credential"}"#;
        let origin = if origin == "same" {
            format!("http://127.0.0.1:{port}")
        } else {
            origin.to_string()
        };
        write!(stream,"POST {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nOrigin: {origin}\r\nContent-Length: {}\r\n\r\n{body}",body.len()).unwrap();
        let mut response = String::new();
        let _ = stream.read_to_string(&mut response);
        let accepted = worker.join().unwrap();
        let value = result.lock().unwrap().clone();
        (accepted, value)
    }
    #[test]
    fn loopback_credential_requires_both_secret_path_and_origin() {
        assert!(!exchange("/wrong/credential", "same").0);
        assert!(!exchange("/secret/credential", "https://example.test").0);
        let (accepted, value) = exchange("/secret/credential", "same");
        assert!(accepted);
        assert_eq!(value["idToken"], "test-only-credential");
    }
    #[test]
    fn unsupported_external_links_and_auth_modes_are_rejected() {
        assert!(run(
            "open-external",
            &json!({"url":"https://example.test"}),
            true
        )
        .is_err());
        assert!(run("google-auth-start", &json!({"mode":"live"}), false).is_err());
    }
    #[test]
    fn cancellation_requires_secret_and_same_origin() {
        assert!(!exchange("/wrong/cancel", "same").0);
        assert!(!exchange("/secret/cancel", "https://example.test").0);
        let (accepted, value) = exchange("/secret/cancel", "same");
        assert!(accepted);
        assert_eq!(value["error"], "Google sign-in cancelled.");
    }
    #[test]
    fn accepted_nonblocking_socket_waits_for_the_http_request() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let (ready, accepted) = std::sync::mpsc::channel();
        let worker = std::thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            // BSD/macOS may inherit the listener's nonblocking flag. Force it
            // here so the regression is deterministic on every test platform.
            stream.set_nonblocking(true).unwrap();
            ready.send(()).unwrap();
            serve(
                stream,
                port,
                "secret",
                "emulator",
                9099,
                &Arc::new(Mutex::new(json!({}))),
            );
        });
        let mut client = TcpStream::connect(("127.0.0.1", port)).unwrap();
        accepted.recv().unwrap();
        std::thread::sleep(Duration::from_millis(80));
        let _ = write!(
            client,
            "GET /secret/ HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\r\n"
        );
        let mut response = String::new();
        let _ = client.read_to_string(&mut response);
        worker.join().unwrap();
        assert!(
            response.starts_with("HTTP/1.1 200 OK"),
            "The callback closed a preconnected socket before its HTTP request arrived."
        );
    }
    #[test]
    #[ignore]
    fn browser_bridge_fixture() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let port = listener.local_addr().unwrap().port();
        println!("AUTH_TEST_URL=http://127.0.0.1:{port}/test-only-secret/");
        if std::env::var_os("SCRIBEFORGE_AUTH_TEST_OPEN_BROWSER").is_some() {
            open(&format!("http://127.0.0.1:{port}/test-only-secret/")).unwrap();
            println!("AUTH_TEST_BROWSER_OPENED");
        }
        let slot = Arc::new(Mutex::new(json!({})));
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(120) {
            if let Ok((stream, _)) = listener.accept() {
                if serve(
                    stream,
                    port,
                    "test-only-secret",
                    &std::env::var("SCRIBEFORGE_AUTH_TEST_MODE").unwrap_or("emulator".into()),
                    std::env::var("SCRIBEFORGE_AUTH_TEST_PORT")
                        .ok()
                        .and_then(|s| s.parse().ok())
                        .unwrap_or(19099),
                    &slot,
                ) {
                    return;
                }
            } else {
                std::thread::sleep(Duration::from_millis(20));
            }
        }
        panic!("Browser bridge fixture timed out");
    }
}
