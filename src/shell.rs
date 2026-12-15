//! The window: a tao window with the page in WebView2, served from the `fmp`
//! custom protocol (no TCP port), off the window's thread:
//!   /audio/<id>  a library track (byte ranges)
//!   /wave/<id>   its colour waveform
//!   /cover/<id>  its album art
//!   POST /rec    16-bit PCM from the master output while recording

use std::borrow::Cow;
use std::sync::{mpsc, Arc, Mutex};

use tao::dpi::LogicalSize;
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder};
use tao::platform::windows::{IconExtWindows, WindowExtWindows};
use tao::window::{Icon, WindowBuilder};
use wry::http::{Request, Response};
use wry::{WebContext, WebViewBuilder, WebViewBuilderExtWindows};

use crate::core::Core;
use crate::library::{Library, Notify};
use crate::native::{self, NativeHost};

const ORIGIN: &str = "http://fmp.localhost/";

#[derive(Debug)]
enum Ev {
    Js(String),
    Zoom(f64),
}

const CSP: &str = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; media-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";

fn empty(status: u16) -> Response<Cow<'static, [u8]>> {
    Response::builder().status(status).body(Cow::Borrowed(&b""[..])).unwrap()
}

fn ctype(p: &std::path::Path) -> &'static str {
    match p.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).as_deref() {
        Some("mp3") => "audio/mpeg",
        Some("m4a") | Some("aac") | Some("alac") => "audio/mp4",
        Some("flac") => "audio/flac",
        Some("wav") => "audio/wav",
        Some("ogg") | Some("opus") => "audio/ogg",
        _ => "application/octet-stream",
    }
}

fn whole(p: &std::path::Path, ct: &'static str) -> Response<Cow<'static, [u8]>> {
    match std::fs::read(p) {
        Ok(b) => Response::builder().header("Content-Type", ct).header("Cache-Control", "no-store").body(Cow::Owned(b)).unwrap(),
        Err(_) => empty(404),
    }
}

fn serve(lib: &Library, rec: &Arc<Mutex<Option<Arc<crate::mixrec::MixRec>>>>, req: Request<Vec<u8>>) -> Response<Cow<'static, [u8]>> {
    let path = req.uri().path().trim_start_matches('/').to_string();
    if req.method() == "POST" {
        if path == "rec" {
            return match Core::rec_chunk(rec, req.body()) {
                Ok(secs) => Response::builder().header("Content-Type", "text/plain").body(Cow::Owned(format!("{secs:.3}").into_bytes())).unwrap(),
                Err(e) => Response::builder().status(409).body(Cow::Owned(e.into_bytes())).unwrap(),
            };
        }
        return empty(404);
    }
    if let Some(id) = path.strip_prefix("audio/") {
        return match lib.path_of(id) {
            Some(p) => whole(&p, ctype(&p)),
            None => empty(404),
        };
    }
    if let Some(id) = path.strip_prefix("wav/") {
        return match lib.wav_of(id) {
            Some(b) => Response::builder().header("Content-Type", "audio/wav").body(Cow::Owned(b)).unwrap(),
            None => empty(404),
        };
    }
    if let Some(id) = path.strip_prefix("cover/") {
        if id.chars().all(|c| c.is_ascii_hexdigit()) {
            return whole(&lib.cover_path(id), "image/jpeg");
        }
        return empty(404);
    }
    if let Some(id) = path.strip_prefix("wave/") {
        if id.chars().all(|c| c.is_ascii_hexdigit()) {
            return whole(&lib.wave_path(id), "application/octet-stream");
        }
        return empty(404);
    }
    let path = if path.is_empty() { "index.html".to_string() } else { path };
    match crate::web_file(&path) {
        Some((b, ct)) => Response::builder()
            .header("Content-Type", ct)
            .header("Content-Security-Policy", CSP)
            .header("X-Content-Type-Options", "nosniff")
            .header("Cache-Control", "no-store")
            .body(Cow::Borrowed(b))
            .unwrap(),
        None => empty(404),
    }
}

fn data_dir() -> std::path::PathBuf {
    std::env::var_os("LOCALAPPDATA").map(std::path::PathBuf::from).unwrap_or_else(std::env::temp_dir).join("FusionMusic")
}

fn tools_dir() -> std::path::PathBuf {
    std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.join("tools"))).unwrap_or_else(|| "tools".into())
}

pub fn run() -> Result<(), String> {
    for (k, _) in std::env::vars_os() {
        if k.to_string_lossy().to_ascii_uppercase().starts_with("WEBVIEW2_") {
            std::env::remove_var(&k);
        }
    }
    if !native::single_instance() {
        return Ok(());
    }
    let dir = data_dir();
    let _ = std::fs::create_dir_all(&dir);

    let event_loop = EventLoopBuilder::<Ev>::with_user_event().build();
    let proxy = event_loop.create_proxy();
    let icon = Icon::from_resource(1, None).ok();
    let window = WindowBuilder::new()
        .with_title("Fusion Music Pro")
        .with_resizable(true)
        .with_inner_size(LogicalSize::new(1440.0, 900.0))
        .with_min_inner_size(LogicalSize::new(960.0, 620.0))
        .with_maximized(true)
        .with_window_icon(icon)
        .with_visible(false)
        .build(&event_loop)
        .map_err(|e| e.to_string())?;
    let hwnd = window.hwnd() as isize;
    let (ground, saved_dark, zoom) = crate::look::startup(&dir, "fusionmusic");
    let dark = saved_dark.unwrap_or(true);
    native::style_window(hwnd, dark);
    let bg = ground.map(|(r, g, b)| (r, g, b, 255)).unwrap_or((14, 22, 34, 255));

    let np = Mutex::new(proxy.clone());
    let notify: Notify = Arc::new(move |v: serde_json::Value| {
        let _ = np.lock().unwrap().send_event(Ev::Js(format!("window.fmpEvent({v})")));
    });
    let core = Core::new(Box::new(NativeHost { hwnd }), tools_dir(), dir.clone(), notify);
    let (lib, rec) = (core.lib.clone(), core.rec.clone());

    let (tx, rx) = mpsc::channel::<(u64, String, serde_json::Value)>();
    let wp = Mutex::new(proxy.clone());
    let quit_rec = core.rec.clone();
    let quit_lib = core.lib.clone();
    std::thread::spawn(move || {
        let mut core = core;
        for (id, cmd, args) in rx {
            let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| core.handle(&cmd, &args)));
            if id == 0 {
                continue;
            }
            let js = match r {
                Ok(Ok(v)) => format!("window.fmpReply({id},true,{v})"),
                Ok(Err(e)) => format!("window.fmpReply({id},false,{})", serde_json::Value::String(e)),
                Err(_) => format!("window.fmpReply({id},false,\"Something went wrong. Try again.\")"),
            };
            let _ = wp.lock().unwrap().send_event(Ev::Js(js));
        }
    });

    let mut ctx = WebContext::new(Some(dir.join("WebView2")));
    let drop_tx = Mutex::new(tx.clone());
    let ipc_tx = Mutex::new(tx);
    let zoom_proxy = Mutex::new(proxy.clone());
    #[allow(unused_mut)]
    let mut args = String::from("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,AutofillServerCommunication --autoplay-policy=no-user-gesture-required");
    #[cfg(feature = "test-hooks")]
    if let Some(p) = std::env::var("FMP_DEBUG_PORT").ok().and_then(|p| p.parse::<u16>().ok()) {
        args.push_str(&format!(" --remote-debugging-port={p} --remote-debugging-address=127.0.0.1"));
    }
    let webview = WebViewBuilder::new(&window)
        .with_additional_browser_args(args)
        .with_web_context(&mut ctx)
        .with_incognito(true)
        .with_asynchronous_custom_protocol("fmp".into(), move |req, responder| {
            let (lib, rec) = (lib.clone(), rec.clone());
            std::thread::spawn(move || responder.respond(serve(&lib, &rec, req)));
        })
        .with_initialization_script(&crate::look::init_script(&dir, "fusionmusic"))
        .with_url(format!("{ORIGIN}index.html"))
        .with_browser_accelerator_keys(false)
        .with_devtools(false)
        .with_hotkeys_zoom(false)
        .with_background_color(bg)
        .with_ipc_handler(move |req: Request<String>| {
            if !req.uri().to_string().starts_with(ORIGIN) {
                return;
            }
            let Ok(v) = serde_json::from_str::<serde_json::Value>(req.body()) else { return };
            let id = v.get("id").and_then(|x| x.as_u64()).unwrap_or(0);
            let cmd = v.get("cmd").and_then(|x| x.as_str()).unwrap_or("").to_string();
            let args = v.get("args").cloned().unwrap_or(serde_json::json!({}));
            if cmd.is_empty() || cmd == "import_paths" {
                // Dropped files only arrive through the drop handler below.
                return;
            }
            if cmd == "look_window" {
                if let Some(z) = args.get("zoom").and_then(|z| z.as_f64()).filter(|z| (0.5..=2.0).contains(z)) {
                    let _ = zoom_proxy.lock().unwrap().send_event(Ev::Zoom(z));
                }
            }
            let _ = ipc_tx.lock().unwrap().send((id, cmd, args));
        })
        .with_navigation_handler(|u: String| u.starts_with(ORIGIN))
        .with_new_window_req_handler(|_| false)
        .with_download_started_handler(|_, _| false)
        .build()
        .map_err(|e| format!("Couldn't start the Microsoft Edge WebView2 runtime. Install it from Microsoft and try again.\n\n{e}"))?;
    listen_for_dropped_files(&webview, drop_tx, Mutex::new(proxy.clone()));
    if zoom != 1.0 {
        let _ = webview.zoom(zoom);
    }
    window.set_visible(true);

    event_loop.run(move |event, _, flow| {
        *flow = ControlFlow::Wait;
        match event {
            Event::WindowEvent { event: WindowEvent::CloseRequested, .. } => {
                // A mix being recorded is finished properly; the library is saved.
                window.set_visible(false);
                if let Some(r) = quit_rec.lock().unwrap().take() {
                    let _ = r.stop();
                }
                quit_lib.save_if_dirty();
                std::process::exit(0);
            }
            Event::UserEvent(Ev::Zoom(z)) => {
                let _ = webview.zoom(z);
            }
            Event::UserEvent(Ev::Js(js)) => {
                let _ = webview.evaluate_script(&js);
            }
            _ => {}
        }
    });
}

/// Files dragged in from File Explorer. The page can't see where a dropped
/// file lives on disk, so it hands the dropped File objects to WebView2
/// (`chrome.webview.postMessageWithAdditionalObjects`), which gives us their
/// real paths. The page's own drag and drop (songs onto playlists) is
/// untouched, because the window's drop target stays WebView2's.
fn listen_for_dropped_files(webview: &wry::WebView, tx: Mutex<mpsc::Sender<(u64, String, serde_json::Value)>>, proxy: Mutex<tao::event_loop::EventLoopProxy<Ev>>) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2File, ICoreWebView2WebMessageReceivedEventArgs2};
    use webview2_com::{take_pwstr, WebMessageReceivedEventHandler};
    use windows::core::{Interface, PWSTR};
    use wry::WebViewExtWindows;
    let Ok(core) = (unsafe { webview.controller().CoreWebView2() }) else { return };
    let mut seen = std::collections::HashSet::<u64>::new();
    let handler = WebMessageReceivedEventHandler::create(Box::new(move |_, args| {
        let Some(args) = args else { return Ok(()) };
        #[cfg(feature = "test-hooks")]
        if let Ok(d) = std::env::var("FMP_TEST_SAVE") {
            use std::io::Write;
            let mut b = PWSTR::null();
            let body = if unsafe { args.TryGetWebMessageAsString(&mut b) }.is_ok() { take_pwstr(b) } else { "?".into() };
            if body.contains("fmpDrop") {
                if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(std::path::Path::new(&d).join("drops.log")) {
                    let _ = writeln!(f, "msg {body}");
                }
            }
        }
        let mut src = PWSTR::null();
        unsafe { args.Source(&mut src)? };
        if !take_pwstr(src).starts_with(ORIGIN) {
            return Ok(());
        }
        let mut body = PWSTR::null();
        if unsafe { args.TryGetWebMessageAsString(&mut body) }.is_err() {
            return Ok(());
        }
        let Ok(v) = serde_json::from_str::<serde_json::Value>(&take_pwstr(body)) else { return Ok(()) };
        let Some(id) = v.get("fmpDrop").and_then(|x| x.as_u64()) else { return Ok(()) };
        // Tell the page it arrived, so it stops sending it again.
        let _ = proxy.lock().unwrap().send_event(Ev::Js(format!("window.fmpDropAck && window.fmpDropAck({id})")));
        if !seen.insert(id) {
            return Ok(()); // sent again while the first one was on its way
        }
        let mut paths: Vec<String> = Vec::new();
        if let Ok(a2) = args.cast::<ICoreWebView2WebMessageReceivedEventArgs2>() {
            if let Ok(objs) = unsafe { a2.AdditionalObjects() } {
                let mut n = 0u32;
                let _ = unsafe { objs.Count(&mut n) };
                for i in 0..n.min(10000) {
                    let Ok(o) = (unsafe { objs.GetValueAtIndex(i) }) else { continue };
                    let Ok(f) = o.cast::<ICoreWebView2File>() else { continue };
                    let mut p = PWSTR::null();
                    if unsafe { f.Path(&mut p) }.is_ok() {
                        let p = take_pwstr(p);
                        if !p.is_empty() {
                            paths.push(p);
                        }
                    }
                }
            }
        }
        #[cfg(feature = "test-hooks")]
        if let Ok(d) = std::env::var("FMP_TEST_SAVE") {
            use std::io::Write;
            if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(std::path::Path::new(&d).join("drops.log")) {
                let _ = writeln!(f, "drop {id} {paths:?}");
            }
        }
        let _ = tx.lock().unwrap().send((id, "import_paths".into(), serde_json::json!({"paths": paths})));
        Ok(())
    }));
    let mut token = Default::default();
    let _ = unsafe { core.add_WebMessageReceived(&handler, &mut token) };
}
