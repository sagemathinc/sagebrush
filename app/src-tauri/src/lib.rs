// Sagebrush as an app (desktop, and Android/iOS from the same code): the sagebrush.space notebook (../dist, from
// app/build-frontend.mjs) in the system's web view, where Python and the
// engines run as WebAssembly, as on the site.  This shell adds what a page
// cannot do: open and save files on the computer (on the desktop, its own
// dialogs and commands, by grants for the files the person picks, disk.rs;
// on a phone, the dialog and fs plugins), and open the files the system hands
// it (double-clicked .ipynb files, or paths on the command line).
//
// The page is served from http://127.0.0.1:<a free port> (serve_page, below,
// on a listener the app holds before its window exists) with COOP/COEP
// headers, not from tauri://: WebKit (macOS, Linux) makes a page cross-origin
// isolated only on http(s) or localhost, and the
// notebook needs that for SharedArrayBuffer (Stop interrupts Python and keeps
// its variables).  The port serves only the app's own (public) page files;
// the computer's files are reached through Tauri's IPC, which is allowed for
// this window and origin only (capabilities/default.json).
//
// SAGEBRUSH_APP_SELFTEST=<notebook.ipynb>: the page opens that notebook,
// runs it, saves it, and reports (see selftest() in web/index.html); the
// report is printed and the app exits (0 if every check passed).
// (src/main.rs is the desktop entry; on Android and iOS, Tauri calls run()
// through mobile_entry_point.  desktop and mobile are tauri-build's cfgs.)
use std::sync::Mutex;
#[cfg(desktop)]
mod disk;
#[cfg(desktop)]
mod engine;
#[cfg(desktop)]
mod windows;
#[cfg(desktop)]
mod leave;
#[cfg(desktop)]
mod signer;
// (fleet signing and the device key, N1 part 2: nothing calls them yet but their tests; the signer's commands use them
//  in part 3)
#[allow(dead_code)]
mod fleet_sig;
// (the browser lane's frames, browser lane 3 (c): nothing routes them yet but their tests; the session's launcher
//  and router come next)
#[allow(dead_code)]
mod browser_frames;
#[allow(dead_code)]
mod browser_launch;
#[cfg(desktop)]
#[allow(dead_code)]
mod device_key;
// (what build.rs refuses to build: its rows run here)
#[cfg(test)]
mod build_guard;
// (the agent the app hosts, desktop only: its owned child and bundle check, for the agents page's launcher, which
//  comes next; until then only its tests and the self-test's bundle report call it)
#[cfg(desktop)]
#[allow(dead_code)]
mod agent_host;
// (the tools the app connects, chosen by the person: the checks, before the agents page offers them)
#[cfg(desktop)]
#[allow(dead_code)]
mod tools;
// (connecting Claude Code, part A: the person's choice, checked, confirmed and kept; the agents page offers it)
#[cfg(desktop)]
#[cfg_attr(not(unix), allow(dead_code, unused_imports))]
mod connect;
// (Native (Python), the machine's own CPython as a kernel: choosing the interpreter and running the kernel, before the
//  kernel menu offers it)
#[cfg(all(desktop, unix))]
#[allow(dead_code)]
mod pykernel;
mod nav;
mod version;
use tauri::{Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

// the Terminal's shell worker's Content-Security-Policy (shell/worker-boot.js), the site's own
const SHELL_WORKER_CSP: &str = "default-src 'none'; script-src 'self' blob:; connect-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'none'";

// files to open, until the page asks for them
// (each for the window that is to open it, #1541: the first window's at launch; then the one files_target chose)
struct Pending(Mutex<Vec<(String, String)>>);

// (on the desktop, each granted (disk.rs grant): the page gets {grant, name, path}, never a path it can use; a file
// that can't be granted is said and left out.  Only the files for the asking window (#1541), each once: the first
// window's at launch, then those files_target chose it for; no other window's page gets them, nor their grants)
#[cfg(desktop)]
#[tauri::command]
fn startup_files(app: tauri::AppHandle, webview: tauri::Webview, state: tauri::State<Pending>) -> Vec<serde_json::Value> {
    let files: Vec<String> = take_pending(&mut state.0.lock().unwrap(), webview.label());
    files.iter().filter_map(|p| disk::grant(&app, std::path::Path::new(p)).map_err(|e| eprintln!("[app] {p}: {e}")).ok()).collect()
}
#[cfg(mobile)]
#[tauri::command]
fn startup_files(state: tauri::State<Pending>) -> Vec<String> {
    state.0.lock().unwrap().drain(..).map(|(_, p)| p).collect()
}
/// The pending files for window `label` (a notebook page, the only page that asks), taken, with the unassigned ones
/// (files_target: none waiting for a window that opens files), each once; the others left.
#[allow(dead_code)]
fn take_pending(pending: &mut Vec<(String, String)>, label: &str) -> Vec<String> {
    let (mine, rest): (Vec<_>, Vec<_>) = pending.drain(..).partition(|(to, _)| to == label || to == UNASSIGNED);
    *pending = rest;
    mine.into_iter().map(|(_, p)| p).collect()
}

/// The self-test's notebook (SAGEBRUSH_APP_SELFTEST), granted as a picked one would be.
#[cfg(desktop)]
#[tauri::command]
fn selftest_open(app: tauri::AppHandle) -> Result<Option<serde_json::Value>, String> {
    selftest_file(app.clone()).map(|p| disk::grant(&app, std::path::Path::new(&p))).transpose()
}

#[tauri::command]
fn selftest_file(app: tauri::AppHandle) -> Option<String> {
    if let Some(path) = std::env::var("SAGEBRUSH_APP_SELFTEST").ok().filter(|s| !s.is_empty()) {
        return Some(path);
    }
    mobile_selftest_dir(&app).map(|d| d.join("selftest.ipynb").to_string_lossy().into_owned())
}

// the self-test directory on a phone (debug builds only; see below), or None
fn mobile_selftest_dir(app: &tauri::AppHandle) -> Option<std::path::PathBuf> {
    android_selftest_dir(app).or_else(|| ios_selftest_dir(app))
}

// Android has no environment for SAGEBRUSH_APP_SELFTEST: in a DEBUG build
// only, a self-test notebook placed in the app's own files directory (by
// `adb shell run-as`, which works only for a debuggable APK) is run instead,
// and its report is written next to it (stdout goes nowhere on Android).
// .github/workflows/app-mobile-selftest.yml does this on an emulator.  A
// release build has none of it.
#[cfg(all(target_os = "android", debug_assertions))]
fn android_selftest_dir(app: &tauri::AppHandle) -> Option<std::path::PathBuf> {
    let dir = std::path::PathBuf::from(format!("/data/user/0/{}/files/selftest", app.config().identifier));
    dir.join("selftest.ipynb").is_file().then_some(dir)
}

#[cfg(not(all(target_os = "android", debug_assertions)))]
fn android_selftest_dir(_app: &tauri::AppHandle) -> Option<std::path::PathBuf> {
    None
}

// iOS, the same: in a DEBUG build only, a self-test notebook placed in the
// app's own Documents/selftest (by `xcrun simctl get_app_container <udid>
// space.sagebrush.notebook data` in CI) is run, and its report is written
// next to it.  A release build has none of it: Documents is the user's
// (shared with the Files app), so a release build must never pick up a
// notebook from there by itself.
#[cfg(all(target_os = "ios", debug_assertions))]
fn ios_selftest_dir(app: &tauri::AppHandle) -> Option<std::path::PathBuf> {
    let dir = app.path().document_dir().ok()?.join("selftest");
    dir.join("selftest.ipynb").is_file().then_some(dir)
}

#[cfg(not(all(target_os = "ios", debug_assertions)))]
fn ios_selftest_dir(_app: &tauri::AppHandle) -> Option<std::path::PathBuf> {
    None
}

// A DEBUG build logs the first LOG_REQUESTS requests the page's server
// answers, for the self-test's diagnosis of cross-origin isolation
// (app/selftest/coi-reading.py): the plugin's hook sees only the URL (no
// method or Sec-Fetch headers) and runs only for a file it serves, so each
// line is that URL (the path and query of one of the app's own files), whether
// it carries the self-test's ?sb-diag= marker, the two headers the hook set,
// and the milliseconds since the server started.
// A desktop RELEASE build logs them too, but only during its self-test
// (SAGEBRUSH_APP_SELFTEST set), at most SELFTEST_LOG_REQUESTS: whether a
// request reached the server at all (the self-test's module import is now and
// then never answered).  Without that variable it logs nothing.  A phone's
// release build has none of it (app-mobile.yml checks its library).
#[cfg(any(debug_assertions, desktop))]
const LOG_REQUESTS: usize = 40;
#[cfg(any(debug_assertions, desktop))]
const SELFTEST_LOG_REQUESTS: usize = 200;

/// How many requests this run logs: a debug build's LOG_REQUESTS; a desktop release build's SELFTEST_LOG_REQUESTS
/// during its self-test, else none.
#[cfg(any(debug_assertions, desktop))]
fn request_log_cap() -> usize {
    static CAP: std::sync::OnceLock<usize> = std::sync::OnceLock::new();
    *CAP.get_or_init(|| {
        if cfg!(debug_assertions) {
            LOG_REQUESTS
        } else if std::env::var_os("SAGEBRUSH_APP_SELFTEST").is_some() {
            SELFTEST_LOG_REQUESTS
        } else {
            0
        }
    })
}

#[cfg(any(debug_assertions, desktop))]
fn log_request(url: &str, started: std::time::Instant) {
    let cap = request_log_cap();
    if cap == 0 {
        return;
    }
    static SEEN: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
    let n = SEEN.fetch_add(1, std::sync::atomic::Ordering::Relaxed) + 1;
    if n <= cap {
        let diag = if url.contains("sb-diag=") { "yes" } else { "no" };
        let ms = started.elapsed().as_millis();
        eprintln!("[localhost] #{n} url={url:?} diag={diag} dest=unavailable mode=unavailable status=200(served) set: COOP=same-origin COEP=require-corp t={ms}ms");
    } else if n == cap + 1 {
        eprintln!("[localhost] cap reached; later requests not logged");
    }
}

// the page's console during a self-test (it has no other window to the outside)
#[tauri::command]
fn app_log(message: String) {
    eprintln!("[page] {message}");
}

#[tauri::command]
fn selftest_report(app: tauri::AppHandle, report: String, ok: bool) {
    println!("{report}");
    // (written whole, then renamed into place: a reader polling for
    // report.txt never sees half of it)
    if let Some(dir) = mobile_selftest_dir(&app) {
        let tmp = dir.join("report.txt.tmp");
        if std::fs::write(&tmp, format!("{report}\n")).is_ok() {
            let _ = std::fs::rename(&tmp, dir.join("report.txt"));
        }
    }
    app.exit(if ok { 0 } else { 1 });
}

/// The type a file of the app's is served with: the one Tauri's resolver gave it (tauri-utils MimeType::parse), except
/// an XML document's.  That resolver knows XML only by a leading `<?xml`, and its table of extensions has no `xml` (nor
/// `xhtml`, `rss`, ..., and is case-sensitive: `.SVG`), so anything else it can't place is "text/html": `<item/>` in
/// bare.xml was served as a page, with the page's policy (#4117).  Such a file gets its XML type by its extension, and
/// with it PageCsp::for_response's policy that runs nothing.  Only that fallback is corrected: a file whose `content`
/// the resolver recognized as HTML (a doctype, `<html`, ...) stays "text/html", whatever its name (an HTML page named
/// legacy.xhtml isn't well-formed XML, and as XML it wouldn't show at all).
fn served_type(path: &str, guessed: &str, content: &[u8]) -> String {
    use tauri::utils::mime_type::MimeType;
    if !guessed.split(';').next().unwrap_or("").trim().eq_ignore_ascii_case("text/html") || MimeType::parse_with_fallback(content, path, MimeType::OctetStream) == "text/html" {
        return guessed.to_string();
    }
    let ext = path.rsplit('/').next().unwrap_or("").rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default();
    match ext.as_str() {
        "xml" | "xsd" => "application/xml",
        "xsl" | "xslt" => "application/xslt+xml",
        "xhtml" | "xht" => "application/xhtml+xml",
        "svg" => "image/svg+xml",
        "rss" => "application/rss+xml",
        "atom" => "application/atom+xml",
        "rdf" => "application/rdf+xml",
        "mml" | "mathml" => "application/mathml+xml",
        _ => guessed,
    }
    .to_string()
}

/// The page's listener can't be had: no window, and the app says why and stops (a self-test, which has no one to
/// read a dialog, prints it and exits 3 at once: no window was made, nothing is left to save).
fn fail_closed(app: &tauri::AppHandle, why: String) {
    eprintln!("[app] {why}");
    if std::env::var_os("SAGEBRUSH_APP_SELFTEST").is_some() {
        std::process::exit(3);
    }
    use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
    let handle = app.clone();
    app.dialog().message(why).title("Sagebrush can't start").kind(MessageDialogKind::Error).show(move |_| handle.exit(1));
}

/// Each page's Content-Security-Policy, by its file ("index.html", "board/index.html"), and "*" for a page with none:
/// app/dist/page-csp.json (app/page-csp.ts: the site's page policy with Tauri's IPC, web/csp-policy.mts appPolicy, and
/// the page's own inline scripts' hashes), read once.  Without it (a build that didn't write it), every page gets
/// FALLBACK_PAGE_CSP, which runs no script at all: the page doesn't work, and no script runs that shouldn't.
struct PageCsp(std::collections::HashMap<String, String>);
const FALLBACK_PAGE_CSP: &str = "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
impl PageCsp {
    fn from_json(bytes: &[u8]) -> PageCsp {
        let map = serde_json::from_slice::<std::collections::HashMap<String, String>>(bytes).unwrap_or_default();
        PageCsp(map)
    }
    /// The policy of the page served at `path` ("/", "/board/", "/examples/x/index.html"), or of a page with no entry.
    fn of(&self, path: &str) -> &str {
        let file = if path.is_empty() || path.ends_with('/') { format!("{}index.html", path.trim_start_matches('/')) } else { path.trim_start_matches('/').to_string() };
        self.0.get(&file).map(String::as_str).unwrap_or_else(|| self.other())
    }
    /// The policy of a page with no entry (the server's own 404 page).
    fn other(&self) -> &str {
        self.0.get("*").map(String::as_str).unwrap_or(FALLBACK_PAGE_CSP)
    }
    /// The policy a response of type `mime` at `path` carries: a page its own; a document that isn't HTML but could
    /// still run script if a window were sent to it (SVG, XML), the policy that runs nothing; anything else none.
    fn for_response(&self, path: &str, mime: &str) -> Option<&str> {
        let m = mime.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
        if m == "text/html" {
            Some(self.of(path))
        } else if m == "image/svg+xml" || m == "application/xml" || m == "text/xml" || m == "application/xhtml+xml" || m.ends_with("+xml") {
            Some(FALLBACK_PAGE_CSP)
        } else {
            None
        }
    }
    /// The navigation self-test's launch (SAGEBRUSH_APP_PERSIST=nav:<origin>, app/selftest/run.mjs): the other local
    /// server's frame is what that test loads, to show the window's navigation guard and the exact-origin capability
    /// refusing it, so every page's frame-src admits that one origin, only when it is exactly http://127.0.0.1:<port>.
    /// Any other launch: the policies as built.
    fn with_nav_selftest_frame(mut self, persist: Option<&str>) -> PageCsp {
        let Some(origin) = persist.and_then(|p| p.strip_prefix("nav:")) else { return self };
        let port = origin.strip_prefix("http://127.0.0.1:").unwrap_or("");
        if port.is_empty() || port.len() > 5 || !port.bytes().all(|b| b.is_ascii_digit()) {
            return self;
        }
        for v in self.0.values_mut() {
            *v = v.replace("frame-src 'self'", &format!("frame-src 'self' {origin}"));
        }
        self
    }
}

/// The app's own page files, from `listener`: each with its type, a page its CSP (PageCsp), no-cache, COOP/COEP
/// (cross-origin isolation, for SharedArrayBuffer), and the Terminal's shell worker its own policy.  Only the files
/// the app has (`files`, the embedded ones' paths), "/" and a folder's index.html: Tauri's own resolver answers any
/// other path with the notebook's index.html, so a page the app doesn't have (/board/ before the app had it,
/// /agents/) loaded the notebook at that path, and each of its relative loads (the analyzer's worker, KaTeX) got
/// that index.html too, until the app was restarted.  Any other path: 404, and a page asked for (a link to one of
/// the site's own pages) a short one with a way back.  A response that can't be sent is logged, never the end of the
/// server, which serves until the app exits (answer_each).
fn serve_page(app: &tauri::AppHandle, listener: std::net::TcpListener, files: std::collections::HashSet<String>) -> Result<(), Box<dyn std::error::Error>> {
    let assets = app.asset_resolver();
    let csp = PageCsp::from_json(&assets.get("/page-csp.json".into()).map(|a| a.bytes).unwrap_or_default()).with_nav_selftest_frame(selftest_persist().as_deref());
    #[cfg(any(debug_assertions, desktop))]
    let started = std::time::Instant::now();
    #[cfg(any(debug_assertions, desktop))]
    if request_log_cap() > 0 {
        let port = listener.local_addr().map_or(0, |a| a.port());
        let build = if cfg!(debug_assertions) { "debug build" } else { "release build, self-test" };
        eprintln!("[localhost] logger start port={port} cap={} ({build}; \"set:\" is what this server put on the response, not what the web view received)", request_log_cap());
    }
    let answer = move |req: tiny_http::Request| {
        let path = req.url().split(['?', '#']).next().unwrap_or("").to_string();
        // (the approvals window's page is shown on the app protocol only: never at the page's origin, signer.rs)
        let known = !path.starts_with("/signer/") && (path == "/" || files.contains(&path) || (path.ends_with('/') && files.contains(&format!("{path}index.html"))));
        let Some(asset) = assets.get(path.clone()).filter(|_| known) else {
            let page = req.headers().iter().any(|h| {
                (h.field.equiv("Sec-Fetch-Dest") && h.value.as_str() == "document") || (h.field.equiv("Accept") && h.value.as_str().contains("text/html"))
            });
            let resp = if page {
                tiny_http::Response::from_string(NOT_IN_APP)
                    .with_status_code(404)
                    .with_header(tiny_http::Header::from_bytes(&b"Content-Type"[..], &b"text/html; charset=utf-8"[..]).unwrap())
                    .with_header(tiny_http::Header::from_bytes(&b"Content-Security-Policy"[..], csp.other().as_bytes()).unwrap())
            } else {
                tiny_http::Response::from_string("").with_status_code(404)
            };
            let _ = req.respond(resp);
            return;
        };
        let mime = served_type(&path, &asset.mime_type, &asset.bytes);
        let mut headers = vec![("Content-Type", mime.clone())];
        // (every page its policy: the site's, with Tauri's IPC and the page's own inline scripts by hash, so a
        // script a sanitizer let slip into the page never runs; a worker's script has its own response, and policy)
        if let Some(policy) = csp.for_response(&path, &mime) {
            headers.push(("Content-Security-Policy", policy.to_string()));
        }
        headers.push(("Cache-Control", "no-cache".into()));
        headers.push(("Cross-Origin-Opener-Policy", "same-origin".into()));
        headers.push(("Cross-Origin-Embedder-Policy", "require-corp".into()));
        // (File > Examples… shows an example's page in an <iframe sandbox>, an opaque origin: what that page loads from
        // here (KaTeX's style and fonts) is cross-origin to it, so needs CORP, as the site's web/_headers gives it)
        // (and the self-test's output frame's script, which such a frame loads: web/workspace/ipc-probe-frame.js)
        if path.starts_with("/katex/") || path.starts_with("/examples/") || path == "/sagebrush-ipc-probe.js" {
            headers.push(("Cross-Origin-Resource-Policy", "cross-origin".into()));
        }
        // (the Terminal's shell worker, with its own policy as the site serves it (no network connections, no
        // eval, no further workers, scripts from this origin and blob: only: web/csp-policy.mts
        // shellWorkerPolicy, checked equal by web/test-app-frontend.mjs))
        if path == "/shell/worker-boot.js" {
            headers.retain(|(h, _)| *h != "Content-Security-Policy");
            headers.push(("Content-Security-Policy", SHELL_WORKER_CSP.into()));
        }
        #[cfg(any(debug_assertions, desktop))]
        log_request(req.url(), started);
        let mut resp = tiny_http::Response::from_data(asset.bytes);
        for (h, v) in headers {
            if let Ok(h) = tiny_http::Header::from_bytes(h.as_bytes(), v.as_bytes()) {
                resp.add_header(h);
            }
        }
        if let Err(e) = req.respond(resp) {
            eprintln!("[app] a page file wasn't sent in full: {path} ({e})");
        }
    };
    answer_each(listener, answer)
}

/// Serves `listener` until the app exits, each request answered by `answer` on its connection's own thread, one at a
/// time for each connection: a web view that stops reading a response (it can, for as long as it likes) holds up that
/// connection only, with that one response in memory.  A connection that failed is logged, never the server's end.
fn answer_each(listener: std::net::TcpListener, answer: impl Fn(tiny_http::Request) + Send + Sync + 'static) -> Result<(), Box<dyn std::error::Error>> {
    let failed = std::sync::atomic::AtomicUsize::new(0);
    let server = tiny_http::Server::answering(listener, move |req| match req {
        Ok(req) => answer(req),
        Err(e) => {
            if failed.fetch_add(1, std::sync::atomic::Ordering::Relaxed) < 20 {
                eprintln!("[app] a connection to the page server failed ({e})");
            }
        }
    })
    .map_err(|e| e.to_string())?;
    // (dropping it would end it)
    std::mem::forget(server);
    Ok(())
}

// (a page the app doesn't have: the person can always get back to their files)
const NOT_IN_APP: &str = "<!doctype html><meta charset=utf-8><meta name=viewport content=\"width=device-width\"><title>Not in the app · Sagebrush</title><body style=\"font:16px system-ui,sans-serif;margin:3em auto;max-width:36em;padding:0 1em\"><h1 style=\"font-size:1.3em\">This page isn't part of the Sagebrush app</h1><p>It's on the website, <a href=\"https://sagebrush.space/\">sagebrush.space</a>.</p><p><a href=\"/\">Back to your files</a></p>";

// SAGEBRUSH_APP_PERSIST=write:<token> or check:<token>, in a desktop self-test: instead of the notebook's self-test, the
// page's two-launch check of the workspace on disk (persistProbe in web/index.html; app/selftest/run.mjs)
#[tauri::command]
fn selftest_persist() -> Option<String> {
    std::env::var("SAGEBRUSH_APP_PERSIST").ok().filter(|s| !s.is_empty() && std::env::var_os("SAGEBRUSH_APP_SELFTEST").is_some())
}

// Closing a window and quitting (desktop, #1541): the person's close of a window, or quit, is held and the pages
// asked to write what they haven't yet to disk (web/workspace/disk-mirror.ts drainOnQuit): one window's close asks
// that window ("sb-close"), destroyed once it is done; the last window's close, or quit, asks every window ("sb-quit"),
// and the app exits once each is done; a window that doesn't answer is asked about, natively (leave.rs decides, from
// their answers).  The self-test's own exits (app.exit with
// a code) aren't held.
#[cfg(desktop)]
static EXITING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
#[cfg(desktop)]
struct Leaving(Mutex<leave::Leave>);

/// The windows a close or a quit asks to write what they have: every window of the app's page (the approvals window has
/// nothing to write, and closes at once: signer.rs).
#[cfg(desktop)]
fn window_labels(app: &tauri::AppHandle) -> Vec<String> {
    app.webview_windows().keys().filter(|l| l.as_str() != signer::LABEL).cloned().collect()
}
/// What leave.rs decided, done (never under its lock: a window destroyed here tells it so, on this thread).
#[cfg(desktop)]
fn leave_do(app: &tauri::AppHandle, acts: Vec<leave::Act>) {
    for a in acts {
        match a {
            leave::Act::Exit => {
                EXITING.store(true, std::sync::atomic::Ordering::SeqCst);
                app.exit(0);
            }
            leave::Act::Destroy(label) => {
                if let Some(w) = app.get_webview_window(&label) {
                    let _ = w.destroy();
                }
            }
            leave::Act::AskQuit(_) => {
                let _ = app.emit("sb-quit", ());
            }
            leave::Act::AskClose(label) => {
                let _ = app.emit("sb-close", serde_json::json!({ "label": label }));
            }
            leave::Act::Watch(label) => {
                let app = app.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(leave::ANSWER);
                    let acts = app.state::<Leaving>().0.lock().unwrap().answer_timeout(&label);
                    leave_do(&app, acts);
                });
            }
            // (a window that hasn't said it is writing: never given up on silently, since it may hold unsaved changes;
            // the person chooses, in a native dialog over it)
            leave::Act::Stalled(label) => {
                use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
                let mut d = app
                    .dialog()
                    .message("This window isn't responding. Close it anyway? Unsaved changes in it will be lost.")
                    .title("Sagebrush")
                    .kind(MessageDialogKind::Warning)
                    .buttons(MessageDialogButtons::OkCancelCustom("Close anyway".into(), "Wait".into()));
                if let Some(w) = app.get_webview_window(&label) {
                    let _ = w.set_focus();
                    d = d.parent(&w);
                }
                let app = app.clone();
                d.show(move |close_anyway| {
                    let acts = app.state::<Leaving>().0.lock().unwrap().stalled(&label, close_anyway);
                    leave_do(&app, acts);
                });
            }
        }
    }
}

/// A new window is about to be built (windows.rs window_open): whether it may (not once a quit has begun), reserved.
#[cfg(desktop)]
pub(crate) fn leave_begin_open(app: &tauri::AppHandle) -> bool {
    app.state::<Leaving>().0.lock().unwrap().begin_open()
}
/// Window `label`, reserved, was built: destroyed at once if a quit began meanwhile; whether it was.
#[cfg(desktop)]
pub(crate) fn leave_opened(app: &tauri::AppHandle, label: &str) -> bool {
    let acts = app.state::<Leaving>().0.lock().unwrap().opened(label);
    let destroyed = !acts.is_empty();
    leave_do(app, acts);
    destroyed
}
/// A reserved window wasn't built after all.
#[cfg(desktop)]
pub(crate) fn leave_open_failed(app: &tauri::AppHandle) {
    let acts = app.state::<Leaving>().0.lock().unwrap().open_failed();
    leave_do(app, acts);
}

/// The asking window is writing what it has to disk before it goes.
#[cfg(desktop)]
#[tauri::command]
fn app_quit_hold(webview: tauri::Webview, leaving: tauri::State<Leaving>) {
    leaving.0.lock().unwrap().hold(webview.label());
}

/// The asking window has written what it has (or the person chose to go anyway): it goes, and the app with it if it
/// was quitting and every window is done.
#[cfg(desktop)]
#[tauri::command]
fn app_quit_now(app: tauri::AppHandle, webview: tauri::Webview) {
    let acts = app.state::<Leaving>().0.lock().unwrap().done(webview.label());
    leave_do(&app, acts);
}

/// A window of the app's page (the first, "main", and on the desktop those after it, windows.rs): it loads only this
/// page's origin, the port just bound, and its own frames (nav.rs; `open`, a self-test's control, leaves that out).
fn page_window<'a, M: Manager<tauri::Wry>>(app: &'a M, label: &str, url: tauri::Url, port: u16, open: bool) -> WebviewWindowBuilder<'a, tauri::Wry, M> {
    let window = WebviewWindowBuilder::new(app, label, WebviewUrl::External(url)).on_navigation(move |u| {
        let yes = open || nav::may_load(u, port);
        if !yes {
            eprintln!("[app] refused to load {}", u.origin().ascii_serialization());
        }
        yes
    });
    // (a phone's window is the screen: no title, size or drag-and-drop; and the page learns it is in the
    // desktop app, before its own script runs, from __SB_DESKTOP_APP__: window.__TAURI__ is there on phones
    // too, and what only the desktop app offers (the LaTeX editor, web/latex/boot.ts latexHereFor) asks this)
    #[cfg(desktop)]
    let window = window
        .title("Sagebrush")
        .inner_size(1100.0, 860.0)
        .min_inner_size(480.0, 400.0)
        .disable_drag_drop_handler()
        // (nothing kept by the web view between launches: the workspace and the settings are files on disk,
        // the page's IndexedDB a cache of them for one launch, disk.rs)
        .incognito(true)
        .initialization_script("window.__SB_DESKTOP_APP__ = true;")
        .initialization_script(&version::page_script())
        .initialization_script(&disk::settings_script(app.app_handle()));
    // (a self-test's control of the workspace on disk: its import or its write-through left out, run.mjs)
    #[cfg(desktop)]
    let window = match std::env::var("SAGEBRUSH_APP_DISK_CONTROL").ok().filter(|_| std::env::var_os("SAGEBRUSH_APP_SELFTEST").is_some()).as_deref() {
        Some(c @ ("no-import" | "no-write")) => window.initialization_script(&format!("window.__SB_DISK_CONTROL__ = {c:?};")),
        _ => window,
    };
    // (in a self-test, how far each window's page got: a window that is never heard from didn't get its page, or got it
    // and didn't run it)
    #[cfg(desktop)]
    let window = if std::env::var_os("SAGEBRUSH_APP_SELFTEST").is_some() {
        window.on_page_load(|w, p| eprintln!("[window] {} page {}", w.label(), if matches!(p.event(), tauri::webview::PageLoadEvent::Started) { "started" } else { "finished" }))
    } else {
        window
    };
    window
}

/// Window `to`'s page told that files wait for it (it asks for them: startup_files, which gives each window only its
/// own).  Told in that window alone, by a fixed call evaluated there that carries nothing: not an event, which every
/// window's page would hear (a page's listener for any target hears an event sent to one window too).  A window
/// that isn't there: nothing told, the files kept for it (or for the window its own goes to, when it closes).
fn files_waiting(app: &tauri::AppHandle, to: &str) {
    if let Some(w) = app.get_webview_window(to) {
        let _ = w.eval("window.__sbFilesWaiting && window.__sbFilesWaiting()");
    }
}

/// The window to open the files the system hands over (#1541): of `windows` (label, its page's path, focused), the
/// focused one whose page is the notebook's ("/", which opens files: web/index.html), else "main" if its page is the
/// notebook's, else another whose page is, else none (UNASSIGNED: no window's page opens files now, main gone or on a
/// board; the first notebook page to ask takes them, startup_files).  Never a board's page, which has nothing that
/// opens them.
pub(crate) const UNASSIGNED: &str = "";
#[allow(dead_code)]
fn files_target(windows: Vec<(String, String, bool)>) -> String {
    let notebook = |p: &str| p == "/" || p == "/index.html";
    windows
        .iter()
        .find(|(_, p, f)| *f && notebook(p))
        .or_else(|| windows.iter().find(|(l, p, _)| l == "main" && notebook(p)))
        .or_else(|| windows.iter().find(|(_, p, _)| notebook(p)))
        .map(|(l, _, _)| l.clone())
        .unwrap_or_else(|| UNASSIGNED.into())
}

/// Window `gone` closed: the files still waiting for it, and any waiting for a window no longer among `left` (an
/// orphan), go to the window files_target chooses among `left`, or become unassigned if it chooses none; returned: that
/// window, if any file moved to one (to be told).  Files already unassigned are never moved here: they wait for the
/// first notebook page that asks (startup_files).  With no window left, everything stays as it is.
#[allow(dead_code)]
fn retarget(pending: &mut [(String, String)], gone: &str, left: Vec<(String, String, bool)>) -> Option<String> {
    if left.is_empty() {
        return None;
    }
    let alive: Vec<String> = left.iter().map(|(l, _, _)| l.clone()).collect();
    let to = files_target(left);
    let mut moved = false;
    for e in pending.iter_mut().filter(|(t, _)| t == gone || (t != UNASSIGNED && !alive.contains(t))) {
        e.0 = to.clone();
        moved = true;
    }
    (moved && to != UNASSIGNED).then_some(to)
}

// the page's commands: the engine's on the desktop too
// (on the desktop each request's grants, as Tauri resolved them from its URL, are noted first for a signing command:
//  signer.rs note_caller, N1)
#[cfg(desktop)]
fn handlers() -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static {
    let commands: Box<dyn Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync> = Box::new(tauri::generate_handler![startup_files, selftest_file, selftest_open, selftest_persist, selftest_report, app_log, disk::file_open_dialog, disk::file_save_dialog, disk::file_read_text, disk::file_write_text, disk::folder_list, disk::folder_read, disk::folder_write, engine::engine_start, engine::engine_send, engine::engine_ack, engine::engine_stop, windows::window_open, windows::window_claim, disk::disk_list, disk::disk_stat, disk::disk_read, disk::disk_write, disk::disk_mkdir, disk::disk_rename, disk::disk_remove, disk::disk_where, disk::disk_reveal, disk::settings_write, disk::settings_read, disk::grants_read, disk::grants_write, app_quit_hold, app_quit_now, signer::signer_probe_sign, connect::connect_claude_status, connect::connect_claude_choose, connect::connect_claude_confirm, connect::connect_claude_forget]);
    move |invoke| {
        signer::note_caller(invoke.message.command(), invoke.acl.as_deref());
        commands(invoke)
    }
}
#[cfg(mobile)]
fn handlers() -> impl Fn(tauri::ipc::Invoke<tauri::Wry>) -> bool + Send + Sync + 'static {
    tauri::generate_handler![startup_files, selftest_file, selftest_persist, selftest_report, app_log]
}

/// The agent bundle's check, on this app's own resources, Node and compiled-in values, as one log line for the
/// self-test's judge: "[agent] bundle: ok ...", "[agent] bundle: not_bundled", or "[agent] bundle: refused <why>".
#[cfg(desktop)]
fn selftest_agent_bundle(app: &tauri::AppHandle) {
    use tauri::Manager;
    let check = agent_host::node_check();
    let how = match check {
        agent_host::NodeCheck::Bytes => "bytes",
        agent_host::NodeCheck::TeamSignature(_) => "signature",
    };
    let r = match (app.path().resource_dir().ok(), agent_host::shipped_node()) {
        (Some(res), Some(node)) => agent_host::verify_bundle(&res, &node, env!("SAGEBRUSH_AGENT_MANIFEST_SHA256"), check),
        _ => Err(agent_host::BundleError::Missing),
    };
    match r {
        Ok(v) => eprintln!("[agent] bundle: ok agent={} node={} claude_code={} node_check={how}", v.agent, v.node, v.claude_code.as_deref().unwrap_or("not_bundled")),
        Err(agent_host::BundleError::NotBundled) => eprintln!("[agent] bundle: not_bundled"),
        Err(e) => eprintln!("[agent] bundle: refused {e:?} node_check={how}"),
    }
}

/// Whether this build has the self-test's controls (C1, the native signing design note): the guards a control leaves
/// out (SAGEBRUSH_APP_SIGNER_CONTROL, SAGEBRUSH_APP_NAV_CONTROL), the stand-in signing command and the approvals
/// window's probe.  Only the self-test's build has them (the cargo feature selftest-controls); a release build has
/// none, whatever its environment, and says so in a self-test ("[app] self-test controls: compiled out").
pub const SELFTEST_CONTROLS: bool = cfg!(feature = "selftest-controls");

/// The self-test's navigation control (run.mjs "nav"): "open" leaves out the window's navigation guard, "wide" that and
/// the commands for every http://127.0.0.1 port; in a self-test of a build with the controls only.
#[cfg(feature = "selftest-controls")]
fn nav_control() -> Option<String> {
    std::env::var("SAGEBRUSH_APP_NAV_CONTROL").ok().filter(|_| std::env::var_os("SAGEBRUSH_APP_SELFTEST").is_some())
}
#[cfg(not(feature = "selftest-controls"))]
fn nav_control() -> Option<String> {
    None
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // (the self-test's tier probe: prints whether this build may enroll as native, then exits, before any window)
    #[cfg(desktop)]
    device_key::tier_probe();
    let args: Vec<String> = std::env::args()
        .skip(1)
        .filter(|a| !a.starts_with('-'))
        .collect();
    // WebKitGTK (Linux) leaves SharedArrayBuffer out of workers even in a
    // cross-origin isolated page (Ubuntu 22.04's, at least); JavaScriptCore
    // takes its options from JSC_* variables, which its web process inherits
    #[cfg(target_os = "linux")]
    if std::env::var_os("JSC_useSharedArrayBuffer").is_none() {
        std::env::set_var("JSC_useSharedArrayBuffer", "1");
    }
    let builder = tauri::Builder::default().plugin(tauri_plugin_dialog::init());
    // (the fs plugin on a phone only, whose pickers hand over what only it reads; the desktop page has none, disk.rs)
    #[cfg(mobile)]
    let builder = builder.plugin(tauri_plugin_fs::init());
    let builder = builder.manage(Pending(Mutex::new(args.into_iter().map(|p| ("main".to_string(), p)).collect()))).invoke_handler(handlers());
    #[cfg(desktop)]
    let builder = builder.manage(disk::Grants::default());
    // (connecting Claude Code: the choice held for confirm, and the bundle's supported versions once found, connect.rs)
    #[cfg(desktop)]
    let builder = builder.manage(connect::HeldChoice::default()).manage(connect::Supported::default());
    // (the engine subprocess, on the desktop only: phones run the page's own worker, design/native-desktop.md §5)
    #[cfg(desktop)]
    let builder = builder.manage(engine::Engine::default());
    // (the windows after the first, and which document each shows, windows.rs)
    #[cfg(desktop)]
    let builder = builder.manage(windows::Docs::default()).manage(windows::NextWindow::default()).manage(Leaving(Mutex::new(leave::Leave::default())));
    // (the paths of the app's own page files, as serve_page answers them: "/index.html", "/board/board.js")
    let context = tauri::generate_context!();
    let files: std::collections::HashSet<String> = context
        .assets()
        .iter()
        .map(|(k, _)| if k.starts_with('/') { k.into_owned() } else { format!("/{k}") })
        .collect();
    // (macOS's menu bar: Tauri's default, with About naming the commit, version.rs)
    #[cfg(target_os = "macos")]
    let builder = builder.menu(version::menu).on_menu_event(|app, e| {
        // (Approvals…: the approvals window, from the app's own menu: no page can open it, signer.rs)
        if e.id() == version::APPROVALS {
            if let Err(why) = signer::open(app) {
                eprintln!("[app] {why}");
            }
        }
    });
    builder
        .setup(move |app| {
            // (a self-test reports the agent bundle's check, as the launcher will run it: app/selftest/run-judge.mjs)
            #[cfg(desktop)]
            if std::env::var_os("SAGEBRUSH_APP_SELFTEST").is_some() {
                selftest_agent_bundle(app.handle());
            }
            // (the page's server, listening before the window exists: the window never loads a page from a port
            // this app doesn't hold)
            // (a free port; in a self-test, SAGEBRUSH_APP_PORT, so two launches can be made to differ: the workspace
            // never depends on the page's origin, web/workspace/disk-mirror.ts)
            let ask = std::env::var("SAGEBRUSH_APP_PORT").ok().filter(|_| std::env::var_os("SAGEBRUSH_APP_SELFTEST").is_some()).and_then(|p| p.parse::<u16>().ok()).unwrap_or(0);
            let listener = match std::net::TcpListener::bind(("127.0.0.1", ask)) {
                Ok(l) => l,
                Err(e) => {
                    fail_closed(app.handle(), format!("Sagebrush couldn't listen on 127.0.0.1 ({e})"));
                    return Ok(());
                }
            };
            let port = listener.local_addr()?.port();
            if std::env::var("SAGEBRUSH_APP_SELFTEST").is_ok() {
                eprintln!("[app] the page is at http://127.0.0.1:{port}/");
                eprintln!("[app] self-test controls: {}", if SELFTEST_CONTROLS { "compiled in" } else { "compiled out" });
            }
            serve_page(app.handle(), listener, files.clone())?;
            // (a self-test's controls, run.mjs: "open" leaves out the window's navigation guard; "wide" that and gives
            // the commands to every http://127.0.0.1 port, as before nav.rs, so the check must see a page reach them)
            let control = nav_control();
            let open = matches!(control.as_deref(), Some("open" | "wide"));
            // (the app's commands for this page's exact origin only, nav.rs page_capability; before the window exists)
            let page_cap = nav::page_capability(port);
            #[cfg(feature = "selftest-controls")]
            let page_cap = if control.as_deref() == Some("wide") { page_cap.replace(&format!("\"http://127.0.0.1:{port}\""), "\"http://127.0.0.1:*\"") } else { page_cap };
            // (a self-test's signer controls, signer.rs: the signing command in the page's capability too, so the check
            // must see the command's own caller check hold, or with it left out, sign)
            #[cfg(all(desktop, feature = "selftest-controls"))]
            let page_cap = if matches!(signer::control().as_deref(), Some("cap" | "cap+check")) {
                let mut c: serde_json::Value = serde_json::from_str(&page_cap)?;
                if let Some(p) = c["permissions"].as_array_mut() {
                    p.push("allow-signer-probe-sign".into());
                }
                c.to_string()
            } else {
                page_cap
            };
            app.add_capability(page_cap)?;
            // (the signer's frame+cap control, signer.rs: the signing command in the signer window's capability for the
            // other local server's origin too, so a frame of it in the signer's page reaches the command, whose check of
            // the calling document's origin must refuse it)
            #[cfg(all(desktop, feature = "selftest-controls"))]
            if signer::control().as_deref() == Some("frame+cap") {
                if let Some(other) = std::env::var("SAGEBRUSH_APP_PERSIST").ok().and_then(|p| p.strip_prefix("signer:").map(str::to_owned)) {
                    let cap = serde_json::json!({ "identifier": "signer-frame-control", "windows": [signer::LABEL], "permissions": ["allow-signer-probe-sign"], "remote": { "urls": [format!("{other}/*")] } });
                    app.add_capability(cap.to_string())?;
                }
            }
            // (the web view data folders of the last launch's other windows, gone before any window opens, windows.rs)
            #[cfg(desktop)]
            if let Ok(d) = disk::data_dir(app.handle()) {
                let left = windows::clear_webview_dirs(&d);
                // (one its web view still holds: again for up to a minute, beside the app's start; no new window gets
                // its number)
                if !left.is_empty() {
                    app.state::<windows::NextWindow>().skip(&left);
                    std::thread::spawn(move || {
                        let t = std::time::Instant::now();
                        let still = windows::remove_left(left, std::time::Duration::from_secs(60), std::time::Duration::from_millis(250), windows::remove_found);
                        let why: Vec<String> = still.iter().map(|(d, e)| format!("{}: {e}", d.path.file_name().unwrap_or_default().to_string_lossy())).collect();
                        eprintln!("[windows] the last launch's web view data folders: {} after {} ms", if why.is_empty() { "removed".into() } else { format!("left ({})", why.join("; ")) }, t.elapsed().as_millis());
                    });
                }
                // (and a previous launch's approvals window folder, before that window can open: signer.rs)
                eprintln!("[signer] startup data folder: {}", signer::startup_cleanup(&d).code());
            }
            #[cfg(desktop)]
            app.manage(windows::PagePort(port));
            let url = format!("http://127.0.0.1:{port}/").parse().unwrap();
            let window = page_window(app, "main", url, port, open);
            window.build()?;
            // (a self-test's probe of the approvals window, run.mjs "signer": the window opened as the menu opens it)
            #[cfg(all(desktop, feature = "selftest-controls"))]
            if std::env::var("SAGEBRUSH_APP_PERSIST").is_ok_and(|p| p.starts_with("signer:")) && std::env::var_os("SAGEBRUSH_APP_SELFTEST").is_some() {
                signer::open(app.handle())?;
            }
            Ok(())
        })
        .build(context)
        .expect("error while starting Sagebrush")
        .run(|_app, _event| {
            // (an exit: the approvals window, and only it, closed first, and an exit with a code held until its folder
            //  is removed: signer.rs)
            #[cfg(desktop)]
            if let tauri::RunEvent::ExitRequested { api, code, .. } = &_event {
                signer::on_exit_requested(_app, *code, api);
            }
            // (a window closed or the app quit by the person: held until the page has written its changes to disk)
            #[cfg(desktop)]
            match &_event {
                tauri::RunEvent::ExitRequested { api, code: None, .. } if !EXITING.load(std::sync::atomic::Ordering::SeqCst) => {
                    api.prevent_exit();
                    let acts = _app.state::<Leaving>().0.lock().unwrap().quit(window_labels(_app));
                    leave_do(_app, acts);
                }
                tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::CloseRequested { api, .. }, .. } if !EXITING.load(std::sync::atomic::Ordering::SeqCst) && label != signer::LABEL => {
                    api.prevent_close();
                    let acts = _app.state::<Leaving>().0.lock().unwrap().close(label, window_labels(_app));
                    leave_do(_app, acts);
                }
                _ => {}
            }
            // (a window's engine ends with its window (#1541), and every engine with the app)
            #[cfg(desktop)]
            if let tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::Destroyed, .. } = &_event {
                _app.state::<engine::Engine>().stop_window(label);
                windows::closed(_app, label);
                // (files still waiting for that window: for another that opens files, told; with none left, they wait)
                let left: Vec<(String, String, bool)> = _app.webview_windows().iter().filter(|(l, _)| *l != label).map(|(l, w)| (l.clone(), w.url().map(|u| u.path().to_string()).unwrap_or_default(), w.is_focused().unwrap_or(false))).collect();
                let pending = _app.state::<Pending>();
                let to = retarget(&mut pending.0.lock().unwrap(), label, left);
                if let Some(to) = to {
                    files_waiting(_app, &to);
                }
                let acts = _app.state::<Leaving>().0.lock().unwrap().destroyed(label);
                leave_do(_app, acts);
            }
            #[cfg(desktop)]
            if let tauri::RunEvent::Exit = _event {
                _app.state::<engine::Engine>().stop();
                // (and the later windows' web view data folders: an exit (a quit, the self-test's) destroys no window
                // one by one, so windows::closed never ran for them; what a web view still holds waits for the next
                // launch's clear, windows.rs)
                if let Ok(d) = disk::data_dir(_app) {
                    windows::clear_webview_dirs(&d);
                    // (the approvals window's too, if it was opened in this session: signer.rs; up to 10 s on Windows)
                    if let Some(gone) = signer::remove_at_exit(&d, _app.get_webview_window(signer::LABEL).is_some()) {
                        eprintln!("[signer] data folder removed: {}", if gone { "yes" } else { "no" });
                    }
                }
            }
            // macOS hands over files (Finder, `open -a Sagebrush f.ipynb`) as an event: kept for startup_files, each for
            // the window that is to open it (files_target: a notebook page's, never a board's), and that window alone
            // told to ask for them (files_waiting).
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            if let tauri::RunEvent::Opened { urls } = _event {
                let files: Vec<String> = urls
                    .iter()
                    .filter_map(|u| u.to_file_path().ok())
                    .map(|p| p.to_string_lossy().into_owned())
                    .collect();
                #[cfg(target_os = "ios")]
                let to = "main".to_string();
                #[cfg(target_os = "macos")]
                let to = files_target(_app.webview_windows().iter().map(|(l, w)| (l.clone(), w.url().map(|u| u.path().to_string()).unwrap_or_default(), w.is_focused().unwrap_or(false))).collect());
                _app.state::<Pending>().0.lock().unwrap().extend(files.into_iter().map(|p| (to.clone(), p)));
                // (unassigned: no window to tell; the next notebook page asks as it starts)
                if to != UNASSIGNED {
                    files_waiting(_app, &to);
                }
            }
        });
}

#[cfg(test)]
mod tests {
    // (a web view keeps its connections open, and a second window opens several at once: each must be answered, however
    // few of the server's threads are idle.  tiny_http 0.12.0 as published fails here: vendor/tiny_http/VENDORED.md)
    #[test]
    fn connections_opened_together_are_all_answered() {
        use std::io::{Read, Write};
        use std::net::TcpStream;
        use std::time::Duration;
        let get = |c: &mut TcpStream| -> std::io::Result<usize> {
            c.set_read_timeout(Some(Duration::from_secs(5)))?;
            c.write_all(b"GET / HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n")?;
            c.read(&mut [0u8; 256])
        };
        // (held open, then opened together: with the pool's four threads, one idle thread is left for the first pairs)
        for (held, together) in [(3, 2), (2, 3), (3, 3), (1, 4), (2, 4)].into_iter().cycle().take(20) {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let at = listener.local_addr().unwrap();
            let server = std::sync::Arc::new(tiny_http::Server::from_listener(listener, None).unwrap());
            let serving = server.clone();
            let thread = std::thread::spawn(move || {
                for r in serving.incoming_requests() {
                    let _ = r.respond(tiny_http::Response::from_string("ok"));
                }
            });
            let open = |n: usize| -> Vec<TcpStream> { (0..n).map(|_| TcpStream::connect(at).unwrap()).collect() };
            let mut first = open(held);
            for c in &mut first {
                assert!(get(c).unwrap() > 0);
            }
            let mut second = open(together);
            for (i, c) in second.iter_mut().enumerate() {
                assert!(matches!(get(c), Ok(n) if n > 0), "{held} connections open, {together} more together: number {} was never answered", i + 1);
            }
            server.unblock();
            thread.join().unwrap();
        }
    }

    // (whether `at` answers a new connection's request with its page, whole, in 5 s)
    fn served(at: std::net::SocketAddr) -> bool {
        use std::io::{Read, Write};
        let get = || -> std::io::Result<String> {
            let mut c = std::net::TcpStream::connect(at)?;
            c.set_read_timeout(Some(std::time::Duration::from_secs(5)))?;
            c.write_all(b"GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n")?;
            let mut all = String::new();
            c.read_to_string(&mut all)?;
            Ok(all)
        };
        matches!(get(), Ok(all) if all.starts_with("HTTP/1.1 200 ") && all.ends_with("\r\n\r\nthe page"))
    }

    #[test]
    fn a_window_that_stops_reading_holds_up_no_other_and_one_response_at_a_time_is_ready_for_it() {
        use std::io::{Read, Write};
        use std::sync::atomic::{AtomicUsize, Ordering};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let at = listener.local_addr().unwrap();
        let ready = std::sync::Arc::new(AtomicUsize::new(0));
        let made = ready.clone();
        // (/large: more than the system keeps for a connection nobody reads)
        super::answer_each(listener, move |r| {
            let body = if r.url() == "/large" { made.fetch_add(1, Ordering::SeqCst); vec![b'x'; 16 << 20] } else { b"the page".to_vec() };
            drop(r.respond(tiny_http::Response::from_data(body)));
        })
        .unwrap();
        // (four requests at once on each of six connections, as many as a web view opens)
        let mut stopped: Vec<_> = (0..6).map(|_| std::net::TcpStream::connect(at).unwrap()).collect();
        for c in &mut stopped {
            c.write_all("GET /large HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n".repeat(4).as_bytes()).unwrap();
        }
        std::thread::sleep(std::time::Duration::from_millis(500));
        assert_eq!(ready.load(Ordering::SeqCst), 6, "responses made ready for six connections nobody reads");
        assert!(served(at), "a window got no page while others didn't read");
        // (and one that reads again gets all four, whole)
        let c = &mut stopped[0];
        c.set_read_timeout(Some(std::time::Duration::from_secs(5))).unwrap();
        let (mut buf, mut xs) = (vec![0u8; 1 << 16], 0);
        while xs < 4 * (16 << 20) {
            let n = c.read(&mut buf).expect("the rest of the four responses");
            assert!(n > 0, "the connection ended early");
            // (no header here has an x)
            xs += buf[..n].iter().filter(|b| **b == b'x').count();
        }
        assert_eq!(ready.load(Ordering::SeqCst), 9);
    }

    #[test]
    fn a_failed_connection_is_not_the_servers_last() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let at = listener.local_addr().unwrap();
        // (a listener that doesn't wait: each accept with no connection there fails at once)
        let same = listener.try_clone().unwrap();
        same.set_nonblocking(true).unwrap();
        super::answer_each(listener, |r| drop(r.respond(tiny_http::Response::from_string("the page")))).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(200));
        same.set_nonblocking(false).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(200));
        assert!(served(at), "no window got its page after one connection failed");
    }

    #[test]
    fn each_page_gets_its_own_policy_and_any_other_the_one_without_hashes() {
        let csp = super::PageCsp::from_json(br#"{"*": "base", "index.html": "notebook", "board/index.html": "board", "examples/a/index.html": "example"}"#);
        // (the notebook at "/" and at its file's path, a folder's page at its folder's path and its file's)
        assert_eq!(csp.of("/"), "notebook");
        assert_eq!(csp.of("/index.html"), "notebook");
        assert_eq!(csp.of("/board/"), "board");
        assert_eq!(csp.of("/board/index.html"), "board");
        assert_eq!(csp.of("/examples/a/index.html"), "example");
        // (a page with no entry, and the server's own 404 page: the policy without a hash)
        assert_eq!(csp.of("/examples/b/"), "base");
        assert_eq!(csp.other(), "base");
        // (no page-csp.json, or one that isn't the map: no script runs anywhere)
        for bad in [&b""[..], b"[]", b"{\"index.html\": 1}"] {
            let none = super::PageCsp::from_json(bad);
            assert_eq!(none.of("/"), super::FALLBACK_PAGE_CSP);
            assert_eq!(none.other(), super::FALLBACK_PAGE_CSP);
        }
        assert!(!super::FALLBACK_PAGE_CSP.contains("script-src") && super::FALLBACK_PAGE_CSP.starts_with("default-src 'none'"));
    }

    #[test]
    fn a_page_its_policy_a_script_capable_document_the_one_that_runs_nothing_anything_else_none() {
        let csp = super::PageCsp::from_json(br#"{"*": "base", "index.html": "notebook"}"#);
        assert_eq!(csp.for_response("/", "text/html"), Some("notebook"));
        assert_eq!(csp.for_response("/index.html", "text/html; charset=utf-8"), Some("notebook"));
        assert_eq!(csp.for_response("/other.html", "TEXT/HTML"), Some("base"));
        for m in ["image/svg+xml", "application/xml", "text/xml", "application/xhtml+xml", "application/rss+xml", "image/svg+xml; charset=utf-8"] {
            assert_eq!(csp.for_response("/x", m), Some(super::FALLBACK_PAGE_CSP), "{m}");
        }
        for m in ["text/javascript", "application/wasm", "image/png", "text/css", "application/json", "font/woff2"] {
            assert_eq!(csp.for_response("/x", m), None, "{m}");
        }
    }

    #[test]
    fn an_xml_document_tauri_took_for_html_is_served_as_xml_with_the_policy_that_runs_nothing() {
        let csp = super::PageCsp::from_json(br#"{"*": "base", "index.html": "notebook"}"#);
        // (#4117: Tauri's resolver gives "text/html" to XML without `<?xml`, and to any extension it doesn't know)
        for (path, want) in [
            ("/bare.xml", "application/xml"),
            ("/a/B.XML", "application/xml"),
            ("/s.xsd", "application/xml"),
            ("/t.xsl", "application/xslt+xml"),
            ("/t.xslt", "application/xslt+xml"),
            ("/p.xhtml", "application/xhtml+xml"),
            ("/p.xht", "application/xhtml+xml"),
            ("/i.SVG", "image/svg+xml"),
            ("/feed.rss", "application/rss+xml"),
            ("/feed.atom", "application/atom+xml"),
            ("/d.rdf", "application/rdf+xml"),
            ("/m.mml", "application/mathml+xml"),
            ("/m.mathml", "application/mathml+xml"),
        ] {
            for guessed in ["text/html", "text/html; charset=utf-8", "TEXT/HTML"] {
                let mime = super::served_type(path, guessed, b"<item/>");
                assert_eq!(mime, want, "{path} {guessed}");
                assert_eq!(csp.for_response(path, &mime), Some(super::FALLBACK_PAGE_CSP), "{path} {guessed}");
            }
        }
        // (a type Tauri did find is kept: a declared XML file's, an SVG's, a page's, anything else's)
        for (path, guessed) in [("/decl.xml", "text/xml"), ("/i.svg", "image/svg+xml"), ("/x.xml", "application/octet-stream"), ("/f.xhtml", "application/xhtml+xml")] {
            assert_eq!(super::served_type(path, guessed, b"<item/>"), guessed, "{path}");
        }
        // (a page, and a file with no XML extension, keep "text/html" and the page's policy)
        for path in ["/", "/index.html", "/board/", "/x.xml/", "/notes.md", "/xml", "/a.xml.d/page"] {
            assert_eq!(super::served_type(path, "text/html", b"<item/>"), "text/html", "{path}");
        }
        assert_eq!(csp.for_response("/", &super::served_type("/", "text/html", b"<!doctype html>")), Some("notebook"));
        // (content Tauri recognized as HTML stays a page with the page's policy, whatever its extension: an HTML page
        // named .xhtml isn't well-formed XML (`<br>`), and as XML it wouldn't show at all)
        let page = b"<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\"/><title>Example</title></head><body><p>One<br>Two</p></body></html>";
        for path in ["/legacy.xhtml", "/legacy.XHT", "/legacy.xml"] {
            let mime = super::served_type(path, "text/html", page);
            assert_eq!(mime, "text/html", "{path}");
            assert_eq!(csp.for_response(path, &mime), Some("base"), "{path}");
        }
        assert_eq!(super::served_type("/b.xml", "text/html", b"  <html>x</html>"), "text/html");
    }

    #[test]
    fn the_nav_selftest_launch_admits_its_other_server_s_frame_and_nothing_else() {
        let built = || super::PageCsp::from_json(br#"{"*": "script-src 'self'; frame-src 'self'; object-src 'none'", "index.html": "frame-src 'self'; x"}"#);
        // (the nav launch: its other server's exact origin, in every page's frame-src)
        let nav = built().with_nav_selftest_frame(Some("nav:http://127.0.0.1:41234"));
        assert_eq!(nav.of("/"), "frame-src 'self' http://127.0.0.1:41234; x");
        assert_eq!(nav.other(), "script-src 'self'; frame-src 'self' http://127.0.0.1:41234; object-src 'none'");
        // (any other launch, or an origin that isn't exactly the loopback address and a port: the policies as built)
        for p in [None, Some("write:t"), Some("signer:http://127.0.0.1:41234"), Some("nav:http://127.0.0.1:"), Some("nav:http://localhost:41234"), Some("nav:http://127.0.0.1:41234; script-src *"), Some("nav:http://127.0.0.1:123456"), Some("nav:https://127.0.0.1:41234")] {
            let c = built().with_nav_selftest_frame(p);
            assert_eq!(c.of("/"), "frame-src 'self'; x", "{p:?}");
            assert_eq!(c.other(), "script-src 'self'; frame-src 'self'; object-src 'none'", "{p:?}");
        }
    }

    #[test]
    fn files_go_to_a_window_that_opens_them() {
        let w = |l: &str, p: &str, f: bool| (l.to_string(), p.to_string(), f);
        // (the focused notebook window)
        assert_eq!(super::files_target(vec![w("main", "/", false), w("doc-1", "/", true)]), "doc-1");
        // (a board focused: never it; the first window)
        assert_eq!(super::files_target(vec![w("main", "/", false), w("doc-1", "/board/", true)]), "main");
        // (no notebook page at all, main on a board: unassigned, for the first notebook page that asks)
        assert_eq!(super::files_target(vec![w("main", "/board/", false), w("doc-2", "/board/", true)]), super::UNASSIGNED);
        // (none focused)
        assert_eq!(super::files_target(vec![w("doc-3", "/index.html", false)]), "doc-3");
        assert_eq!(super::files_target(vec![w("doc-3", "/index.html", true)]), "doc-3");
        // (main on a board, a board focused: the notebook window, never main (a review's row))
        assert_eq!(super::files_target(vec![w("main", "/board/", false), w("doc-1", "/board/", true), w("doc-2", "/", false)]), "doc-2");
        // (main gone: another notebook window; only boards, or none: unassigned, never the closed main)
        assert_eq!(super::files_target(vec![w("doc-4", "/board/", true), w("doc-5", "/", false)]), "doc-5");
        assert_eq!(super::files_target(vec![w("doc-4", "/board/", true)]), super::UNASSIGNED);
        assert_eq!(super::files_target(vec![]), super::UNASSIGNED);
    }

    #[test]
    fn a_closed_window_s_files_go_to_another_that_opens_them() {
        let w = |l: &str, p: &str, f: bool| (l.to_string(), p.to_string(), f);
        let mut p = vec![("doc-1".to_string(), "/a.ipynb".to_string()), ("main".to_string(), "/b.ipynb".to_string())];
        // (doc-1 closed: its file for the notebook window left, told; main's own file stays main's)
        assert_eq!(super::retarget(&mut p, "doc-1", vec![w("main", "/board/", false), w("doc-2", "/", false)]), Some("doc-2".into()));
        assert_eq!(p, vec![("doc-2".to_string(), "/a.ipynb".to_string()), ("main".to_string(), "/b.ipynb".to_string())]);
        // (a window with no files waiting closed: nothing moved, nobody told)
        assert_eq!(super::retarget(&mut p, "doc-9", vec![w("main", "/", false), w("doc-2", "/", false)]), None);
        // (the last window closed: they stay, nobody told)
        assert_eq!(super::retarget(&mut p, "doc-2", vec![]), None);
        assert_eq!(p[0].0, "doc-2");
    }

    #[test]
    fn a_window_takes_only_its_own_files() {
        let mut p = vec![("main".to_string(), "/a.ipynb".to_string()), ("doc-1".to_string(), "/b.ipynb".to_string()), ("main".to_string(), "/c.ipynb".to_string())];
        // (another window asking: nothing of main's)
        assert_eq!(super::take_pending(&mut p, "doc-2"), Vec::<String>::new());
        assert_eq!(super::take_pending(&mut p, "main"), vec!["/a.ipynb", "/c.ipynb"]);
        // (each once)
        assert_eq!(super::take_pending(&mut p, "main"), Vec::<String>::new());
        assert_eq!(super::take_pending(&mut p, "doc-1"), vec!["/b.ipynb"]);
        assert!(p.is_empty());
    }

    #[test]
    fn a_file_opened_with_main_closed_and_only_a_board_left_goes_to_the_next_notebook_window_once() {
        let w = |l: &str, p: &str, f: bool| (l.to_string(), p.to_string(), f);
        // (main closed, a board left: the system hands over a file; no window opens files: unassigned, nobody told)
        let to = super::files_target(vec![w("doc-1", "/board/", true)]);
        assert_eq!(to, super::UNASSIGNED);
        let mut p = vec![(to, "/x.ipynb".to_string())];
        // (the board asking, as no board does, or closing changes nothing of it)
        assert_eq!(super::retarget(&mut p, "doc-1", vec![w("doc-2", "/board/", false)]), None);
        assert_eq!(p[0].0, super::UNASSIGNED);
        // (a new notebook window, doc-3, its page asking as it starts: it takes it, once; another window then nothing)
        assert_eq!(super::take_pending(&mut p, "doc-3"), vec!["/x.ipynb"]);
        assert_eq!(super::take_pending(&mut p, "doc-3"), Vec::<String>::new());
        assert_eq!(super::take_pending(&mut p, "doc-4"), Vec::<String>::new());
        assert!(p.is_empty());
    }

    #[test]
    fn unassigned_files_are_never_moved_by_a_close() {
        let w = |l: &str, p: &str, f: bool| (l.to_string(), p.to_string(), f);
        // (a close with a notebook window left moves the closed window's own file there, told; the unassigned one stays)
        let mut p = vec![(super::UNASSIGNED.to_string(), "/u.ipynb".to_string()), ("doc-1".to_string(), "/d.ipynb".to_string())];
        assert_eq!(super::retarget(&mut p, "doc-1", vec![w("doc-2", "/", true)]), Some("doc-2".into()));
        assert_eq!(p, vec![(super::UNASSIGNED.to_string(), "/u.ipynb".to_string()), ("doc-2".to_string(), "/d.ipynb".to_string())]);
        // (only unassigned files: nothing moves, nobody told)
        let mut q = vec![(super::UNASSIGNED.to_string(), "/u.ipynb".to_string())];
        assert_eq!(super::retarget(&mut q, "doc-3", vec![w("doc-2", "/", true)]), None);
        assert_eq!(q[0].0, super::UNASSIGNED);
    }

    #[test]
    fn files_waiting_for_a_window_that_is_gone_are_re_homed_at_the_next_close() {
        let w = |l: &str, p: &str, f: bool| (l.to_string(), p.to_string(), f);
        // (a file waiting for doc-7, which is gone without its close moving it: the next close re-homes it too)
        let mut p = vec![("doc-7".to_string(), "/o.ipynb".to_string()), ("main".to_string(), "/m.ipynb".to_string())];
        assert_eq!(super::retarget(&mut p, "doc-8", vec![w("main", "/", false), w("doc-9", "/", true)]), Some("doc-9".into()));
        assert_eq!(p, vec![("doc-9".to_string(), "/o.ipynb".to_string()), ("main".to_string(), "/m.ipynb".to_string())]);
        // (re-homed to none, with no notebook page left: unassigned, nobody told)
        let mut q = vec![("doc-7".to_string(), "/o.ipynb".to_string())];
        assert_eq!(super::retarget(&mut q, "doc-8", vec![w("doc-1", "/board/", false)]), None);
        assert_eq!(q[0].0, super::UNASSIGNED);
    }
}

#[cfg(test)]
mod entry_point_tests {
    // (the mobile build's entry point is the attribute on run(): an item inserted between them would take it, and
    // the phone apps would have no entry point while the desktop build stays green)
    #[test]
    fn the_mobile_entry_point_attribute_is_on_run() {
        let src = include_str!("lib.rs");
        let attr = concat!("#[cfg_attr(mobile, tauri::", "mobile_entry_point)]");
        let at: Vec<usize> = src.lines().enumerate().filter(|(_, l)| l.trim() == attr).map(|(i, _)| i).collect();
        assert_eq!(at.len(), 1, "the attribute appears once");
        assert_eq!(src.lines().nth(at[0] + 1).map(str::trim), Some("pub fn run() {"), "the line after it is run()'s");
    }
}
