// The desktop app's windows after the first (#1541: several documents at once, each in its own window).  Each is the
// app's own page, as "main" is (lib.rs page_window: the same navigation guard, the same initialization scripts,
// incognito), with:
//   - its label made here, "doc-<n>", never by a page;
//   - its own web view data folder, <app data>/webviews/<label>, so that each window's storage is its own on every
//     platform (WebKitGTK and WKWebView give each incognito web view its own store; WebView2 shares one per data folder,
//     and Tauri 2.12 doesn't pass a WebView2 profile name): removed when the window closes, and all of them at launch
//     (one still held then: again for a while, clear_webview_dirs);
//   - its engine (engine.rs, one per window).
// A document is open in one window at a time: the page claims it (window_claim, by its workspace path) when it opens
// it, and a document another window holds focuses that window instead.  Paths here are workspace paths
// ("/a/b.ipynb", disk_fs.rs components), never a computer's.
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::Url;

/// The page's port, for the windows opened after the first.
pub struct PagePort(pub u16);

/// The longest page address a window is opened at (a document's query, its path in it).
const AT_MAX: usize = 8192;

/// The address of window page `at` ("/?wsopen=%2Fa.ipynb", "/board/?doc=…"): this page's origin only, an absolute
/// path, nothing else (no other origin, scheme, user or "//host").
pub fn page_target(port: u16, at: &str) -> Result<Url, String> {
    if at.len() > AT_MAX || !at.starts_with('/') || at.starts_with("//") || at.contains('\\') || at.chars().any(|c| c.is_control()) {
        return Err("not one of this app's pages".into());
    }
    let base: Url = format!("http://127.0.0.1:{port}/").parse().map_err(|_| "no page address")?;
    let u = base.join(at).map_err(|_| "not one of this app's pages")?;
    if u.scheme() != "http" || !crate::nav::may_load(&u, port) {
        return Err("not one of this app's pages".into());
    }
    Ok(u)
}

/// Whether `label` is one this module made ("doc-" and a number).
pub fn is_doc_label(label: &str) -> bool {
    label.strip_prefix("doc-").is_some_and(|n| !n.is_empty() && n.len() <= 9 && n.bytes().all(|b| b.is_ascii_digit()))
}

/// The web view data folder of window `label`, under `data`; none for any label this module didn't make ("main"
/// keeps the default).
pub fn webview_dir(data: &Path, label: &str) -> Option<PathBuf> {
    is_doc_label(label).then(|| data.join("webviews").join(label))
}

/// Which window holds which document, by workspace path: one window per document.
#[derive(Default)]
pub struct Docs(Mutex<HashMap<String, String>>);

/// What a claim found.
#[derive(Debug, PartialEq)]
pub enum Claim {
    /// The document is this window's now (no other window holds it).
    Mine,
    /// Another window holds it: that window's label.
    Elsewhere(String),
}

impl Docs {
    /// Window `label` claims document `doc`: it holds it from now, unless another window holds it that still exists
    /// (`alive`; a window that doesn't loses its claims).  A window shows one document: its other claims end with a
    /// new one.
    pub fn claim(&self, doc: &str, label: &str, alive: impl Fn(&str) -> bool) -> Claim {
        let mut m = self.0.lock().unwrap();
        if let Some(holder) = m.get(doc) {
            if holder != label && alive(holder) {
                return Claim::Elsewhere(holder.clone());
            }
        }
        m.retain(|_, l| l != label);
        m.insert(doc.to_string(), label.to_string());
        Claim::Mine
    }
    /// The window that holds document `doc`, if it still exists (`alive`).
    pub fn holder_alive(&self, doc: &str, alive: impl Fn(&str) -> bool) -> Option<String> {
        self.0.lock().unwrap().get(doc).filter(|l| alive(l)).cloned()
    }
    /// Every claim of window `label` ends (it closed).
    pub fn release_window(&self, label: &str) {
        self.0.lock().unwrap().retain(|_, l| l != label);
    }
    #[cfg(test)]
    pub fn holder(&self, doc: &str) -> Option<String> {
        self.0.lock().unwrap().get(doc).cloned()
    }
}

/// The next window's number, never one of a folder left at launch (whatever its size): a folder waiting to be removed
/// is no new window's.
#[derive(Default)]
pub struct NextWindow {
    last: AtomicU32,
    left: OnceLock<HashSet<u32>>,
}
impl NextWindow {
    /// The folders left at launch, told once, before any window opens.
    pub fn skip(&self, left: &[FoundDir]) {
        let _ = self.left.set(left.iter().filter_map(|d| d.path.file_name()?.to_str()?.strip_prefix("doc-")?.parse().ok()).collect());
    }
    /// The next window's label.
    pub fn take(&self) -> String {
        loop {
            let n = self.last.fetch_add(1, Ordering::SeqCst) + 1;
            if !self.left.get().is_some_and(|l| l.contains(&n)) {
                return format!("doc-{n}");
            }
        }
    }
}

/// Which folder is at a path: another one made there later is not the same.
#[derive(Debug, Clone, PartialEq)]
struct FolderId(u64, u64, Option<std::time::SystemTime>);

/// (the time it was made too: a file system may give a removed folder's inode to the next one)
#[cfg(unix)]
fn folder_id(dir: &Path) -> std::io::Result<FolderId> {
    use std::os::unix::fs::MetadataExt;
    let m = std::fs::symlink_metadata(dir)?;
    Ok(FolderId(m.dev(), m.ino(), m.created().ok()))
}

/// The volume and the file id, never the time it was made: Windows may give a name made again within some seconds the
/// time of the one removed (file system tunneling).  Opened for no access, so a folder in use can be asked about; no
/// link is followed.
#[cfg(windows)]
fn folder_id(dir: &Path) -> std::io::Result<FolderId> {
    use std::os::windows::fs::OpenOptionsExt;
    const BACKUP_SEMANTICS: u32 = 0x0200_0000; // (needed to open a folder)
    const OPEN_REPARSE_POINT: u32 = 0x0020_0000;
    let f = std::fs::OpenOptions::new().access_mode(0).custom_flags(BACKUP_SEMANTICS | OPEN_REPARSE_POINT).open(dir)?;
    let i = winapi_util::file::information(&f)?;
    Ok(FolderId(i.volume_serial_number(), i.file_index(), None))
}

/// A window's folder as it was found: its path, and which folder was there (none if that couldn't be read: such a
/// folder is never removed, only waited for).
#[derive(Debug, Clone, PartialEq)]
pub struct FoundDir {
    pub path: PathBuf,
    id: Option<FolderId>,
}
impl FoundDir {
    fn at(path: PathBuf) -> FoundDir {
        let id = folder_id(&path).ok();
        FoundDir { path, id }
    }
}

/// Removes the web view data folders of windows no longer there, one by one (remove_found: none whose web view runs):
/// at launch, before any window opens, and at the exit.  Gives those still there: on Windows the last launch's web view
/// may hold its folder for a while after the app quit.  Only folders this module names; a `webviews` that is no real
/// folder goes itself (a link is removed, never followed).
pub fn clear_webview_dirs(data: &Path) -> Vec<FoundDir> {
    let root = data.join("webviews");
    if !std::fs::symlink_metadata(&root).is_ok_and(|m| m.file_type().is_dir()) {
        let _ = std::fs::remove_dir_all(&root);
        return Vec::new();
    }
    let labels = std::fs::read_dir(&root).into_iter().flatten().flatten().filter_map(|x| x.file_name().into_string().ok());
    let found = labels.filter_map(|l| webview_dir(data, &l)).map(FoundDir::at).collect();
    let left = remove_left(found, Duration::ZERO, Duration::ZERO, remove_found).into_iter().map(|(d, _)| d).collect();
    // (the folder of them all, when it is empty)
    let _ = std::fs::remove_dir(&root);
    left
}

/// Whether the web view of folder `dir` runs: Chromium's lock file is there then, held by its process, and goes with it.
/// One nothing holds was left by a computer that stopped (a power cut): Windows gives it for deletion then (asked, not
/// done), and refuses while Chromium has it.  Any other error counts as running.
#[cfg(windows)]
fn web_view_runs(dir: &Path) -> bool {
    use std::os::windows::fs::OpenOptionsExt;
    const DELETE: u32 = 0x0001_0000;
    let lock = std::fs::OpenOptions::new().access_mode(DELETE).open(dir.join("EBWebView").join("lockfile"));
    lock.is_err_and(|e| e.kind() != std::io::ErrorKind::NotFound)
}

/// (only WebView2 makes one)
#[cfg(not(windows))]
fn web_view_runs(dir: &Path) -> bool {
    std::fs::symlink_metadata(dir.join("EBWebView").join("lockfile")).is_ok()
}

/// Removes a window's folder left by another run of the app: the one that was found, not one made at its path since (by
/// this app started twice), and not while its web view runs.
pub fn remove_found(dir: &FoundDir) -> std::io::Result<()> {
    let now = match folder_id(&dir.path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        r => r?,
    };
    match &dir.id {
        None => return Err(std::io::Error::other("which folder it was couldn't be read")),
        // (the one found is gone)
        Some(id) if *id != now => return Ok(()),
        Some(_) => {}
    }
    if web_view_runs(&dir.path) {
        return Err(std::io::Error::other("its web view is still running"));
    }
    std::fs::remove_dir_all(&dir.path)
}

/// Removes `dirs`, trying again every `every` until all are gone or `within` has passed: what is left, each with why.
/// A folder that is gone is never tried again.
pub fn remove_left(mut dirs: Vec<FoundDir>, within: Duration, every: Duration, remove: impl Fn(&FoundDir) -> std::io::Result<()>) -> Vec<(FoundDir, std::io::Error)> {
    let deadline = Instant::now() + within;
    loop {
        let mut left = Vec::new();
        for d in dirs {
            match remove(&d) {
                Ok(()) => {}
                Err(e) if e.kind() == std::io::ErrorKind::NotFound && std::fs::symlink_metadata(&d.path).is_err() => {}
                Err(e) => left.push((d, e)),
            }
        }
        if left.is_empty() || Instant::now() >= deadline {
            return left;
        }
        dirs = left.into_iter().map(|(d, _)| d).collect();
        std::thread::sleep(every);
    }
}

// ---- the page's commands (capabilities/default.json: "main" and "doc-*")

/// A new window at this app's page `at` (lib.rs page_window, its own data folder): File ▸ New window, or a workspace
/// document `doc` opened in a window of its own (at "/?wsopen=<doc>", or the board's page).  A document another window
/// shows brings that window to the front instead, and no window opens; else the new window holds it from the start
/// (its page's own claim then finds it its own).  {label, opened}.  Async: a window made in a synchronous command
/// deadlocks on Windows (WebView2 waits on the thread the command holds; Tauri's own warning), which the self-test's
/// two-window probe hit there.
#[cfg(desktop)]
#[tauri::command]
pub async fn window_open(app: tauri::AppHandle, port: tauri::State<'_, PagePort>, next: tauri::State<'_, NextWindow>, docs: tauri::State<'_, Docs>, at: String, doc: Option<String>) -> Result<serde_json::Value, String> {
    use tauri::Manager;
    let url = page_target(port.0, &at)?;
    if let Some(d) = &doc {
        crate::disk::workspace_path(d)?;
        if let Some(holder) = docs.holder_alive(d, |l| app.get_webview_window(l).is_some()) {
            focus(&app, &holder);
            return Ok(serde_json::json!({ "label": holder, "opened": false }));
        }
    }
    // (none once a quit has begun, which asked only the windows there were; one being built is reserved first, so a
    // quit beginning meanwhile waits for it, and it is destroyed as soon as it exists, before its page can take an
    // edit: leave.rs begin_open, opened, open_failed)
    if !crate::leave_begin_open(&app) {
        return Err("the app is quitting".into());
    }
    let label = next.take();
    let built = crate::disk::data_dir(&app).and_then(|data| webview_dir(&data, &label).ok_or_else(|| "no window label".to_string())).and_then(|dir| {
        crate::page_window(&app, &label, url, port.0, false).data_directory(dir).build().map(|_| ()).map_err(|e| format!("the window didn't open: {e}"))
    });
    if let Err(e) = built {
        crate::leave_open_failed(&app);
        return Err(e);
    }
    if crate::leave_opened(&app, &label) {
        return Err("the app is quitting".into());
    }
    if let Some(d) = &doc {
        docs.claim(d, &label, |l| app.get_webview_window(l).is_some());
    }
    Ok(serde_json::json!({ "label": label, "opened": true }))
}

/// Window `label` to the front.
#[cfg(desktop)]
fn focus(app: &tauri::AppHandle, label: &str) {
    use tauri::Manager;
    if let Some(w) = app.get_webview_window(label) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// The asking window opens workspace document `doc`: null if it's this window's now, else the label of the window
/// that has it, which is brought to the front.
#[cfg(desktop)]
#[tauri::command]
pub fn window_claim(app: tauri::AppHandle, webview: tauri::Webview, docs: tauri::State<Docs>, doc: String) -> Result<Option<String>, String> {
    use tauri::Manager;
    crate::disk::workspace_path(&doc)?;
    match docs.claim(&doc, webview.label(), |l| app.get_webview_window(l).is_some()) {
        Claim::Mine => Ok(None),
        Claim::Elsewhere(holder) => {
            focus(&app, &holder);
            Ok(Some(holder))
        }
    }
}

/// Window `label` closed: its claims end, and its data folder goes (best effort; what a web view still holds open is
/// left for the next launch's clear_webview_dirs).
#[cfg(desktop)]
pub fn closed(app: &tauri::AppHandle, label: &str) {
    use tauri::Manager;
    app.state::<Docs>().release_window(label);
    if let Ok(data) = crate::disk::data_dir(app) {
        if let Some(dir) = webview_dir(&data, label) {
            let _ = std::fs::remove_dir_all(dir);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A new data folder with these windows' folders in it, each with a file.
    fn data_with(name: &str, labels: &[&str]) -> PathBuf {
        let data = std::env::temp_dir().join(format!("sb-webviews-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&data);
        std::fs::create_dir_all(&data).unwrap();
        for l in labels {
            make(&data.join("webviews").join(l), "Cookies");
        }
        data
    }
    fn make(dir: &Path, file: &str) {
        std::fs::create_dir_all(dir.join("EBWebView")).unwrap();
        std::fs::write(dir.join("EBWebView").join(file), "x").unwrap();
    }
    /// The lock file of folder `dir`'s web view, held as Chromium holds it: others may read it, not remove it.
    fn lock(dir: &Path) -> std::fs::File {
        let mut o = std::fs::OpenOptions::new();
        #[cfg(windows)]
        std::os::windows::fs::OpenOptionsExt::share_mode(&mut o, 1);
        o.write(true).create(true).truncate(true).open(dir.join("EBWebView/lockfile")).unwrap()
    }
    /// The web view ends: its lock file goes with it.
    fn unlock(dir: &Path, held: std::fs::File) {
        drop(held);
        std::fs::remove_file(dir.join("EBWebView/lockfile")).unwrap();
    }
    const MS: Duration = Duration::from_millis(1);

    #[test]
    fn a_folder_still_held_at_launch_is_removed_later() {
        let data = data_with("held", &["doc-1", "doc-7", "doc-8"]);
        let dirs: Vec<FoundDir> = ["doc-1", "doc-7", "doc-8"].iter().map(|l| FoundDir::at(webview_dir(&data, l).unwrap())).collect();
        // (doc-7 held for the first two tries; a folder already gone isn't tried again)
        let tried = std::cell::RefCell::new(Vec::new());
        let held = |n: usize| {
            let tried = &tried;
            move |d: &FoundDir| {
                tried.borrow_mut().push(d.path.file_name().unwrap().to_str().unwrap().to_string());
                let times = tried.borrow().iter().filter(|x| *x == "doc-7").count();
                if d.path.ends_with("doc-7") && times <= n { Err(std::io::Error::from_raw_os_error(32)) } else { std::fs::remove_dir_all(&d.path) }
            }
        };
        assert!(remove_left(dirs.clone(), Duration::from_secs(60), MS, held(2)).is_empty());
        assert_eq!(*tried.borrow(), ["doc-1", "doc-7", "doc-8", "doc-7", "doc-7"]);
        assert!(dirs.iter().all(|d| !d.path.exists()));
        // (held to the end: said, with why; one not there is gone)
        make(&dirs[1].path, "Cookies");
        tried.borrow_mut().clear();
        let left = remove_left(dirs.clone(), Duration::ZERO, MS, held(usize::MAX));
        assert_eq!(left.iter().map(|(d, e)| (d.clone(), e.raw_os_error())).collect::<Vec<_>>(), [(dirs[1].clone(), Some(32))]);
        std::fs::remove_dir_all(&data).unwrap();
    }

    #[test]
    fn a_retry_removes_only_the_folder_it_found() {
        let data = data_with("same", &["doc-1", "doc-2"]);
        let locks = ["doc-1", "doc-2"].map(|l| lock(&data.join("webviews").join(l)));
        let mut found = clear_webview_dirs(&data);
        found.sort_by(|a, b| a.path.cmp(&b.path));
        assert_eq!(found.len(), 2);
        for (d, l) in found.iter().zip(locks) {
            unlock(&d.path, l);
        }
        // (doc-1 goes and a window of the app started twice makes it again, its lock file not there yet; made before the
        // old one goes, so that it can't get its inode)
        let new = data.join("new");
        make(&new, "Cookies");
        std::fs::remove_dir_all(&found[0].path).unwrap();
        std::fs::rename(&new, &found[0].path).unwrap();
        assert!(remove_left(found.clone(), Duration::ZERO, MS, remove_found).is_empty());
        assert!(found[0].path.join("EBWebView/Cookies").exists());
        assert!(!found[1].path.exists());
        // (one that couldn't be told apart is left, with why)
        let unread = FoundDir { path: found[0].path.clone(), id: None };
        assert_eq!(remove_left(vec![unread], Duration::ZERO, MS, remove_found).len(), 1);
        assert!(found[0].path.join("EBWebView/Cookies").exists());
        std::fs::remove_dir_all(&data).unwrap();
    }

    #[test]
    fn the_clear_at_launch_leaves_a_folder_whose_web_view_runs() {
        let data = data_with("clear", &["doc-1", "doc-2", "doc-999999999", "other"]);
        assert!(clear_webview_dirs(&data.join("none")).is_empty());
        let (one, web) = (data.join("webviews/doc-1"), data.join("webviews"));
        let held = lock(&one);
        let left = clear_webview_dirs(&data);
        assert_eq!(left.iter().map(|d| d.path.clone()).collect::<Vec<_>>(), [one.clone()]);
        assert!(one.join("EBWebView/Cookies").exists(), "a file of a web view that runs was removed");
        assert!(!web.join("doc-2").exists() && !web.join("doc-999999999").exists() && web.join("other").exists());
        // (its web view gone: removed, and `webviews` with the last)
        unlock(&one, held);
        std::fs::remove_dir_all(web.join("other")).unwrap();
        assert!(clear_webview_dirs(&data).is_empty());
        assert!(!web.exists());
        // (a lock file nothing holds, left by a power cut: the folder is removed)
        #[cfg(windows)]
        {
            make(&one, "lockfile");
            assert!(clear_webview_dirs(&data).is_empty());
            assert!(!one.exists());
        }
        // (a link in the place of `webviews` or of a window's folder: removed, never followed)
        #[cfg(unix)]
        {
            let to = data.join("elsewhere");
            make(&to.join("doc-1"), "Cookies");
            std::os::unix::fs::symlink(&to, &web).unwrap();
            assert!(clear_webview_dirs(&data).is_empty());
            assert!(std::fs::symlink_metadata(&web).is_err());
            std::fs::create_dir(&web).unwrap();
            std::os::unix::fs::symlink(to.join("doc-1"), &one).unwrap();
            assert!(clear_webview_dirs(&data).is_empty());
            assert!(std::fs::symlink_metadata(&one).is_err());
            assert!(to.join("doc-1/EBWebView/Cookies").exists());
        }
        std::fs::remove_dir_all(&data).unwrap();
    }

    #[test]
    fn a_new_window_never_has_a_waiting_folders_number() {
        let next = NextWindow::default();
        assert_eq!((next.take(), next.take()), ("doc-1".into(), "doc-2".into()));
        let next = NextWindow::default();
        let left: Vec<FoundDir> = ["doc-1", "doc-2", "doc-4", "doc-999999", "doc-1000000", "doc-999999999"].iter().map(|l| FoundDir { path: Path::new("/data/webviews").join(l), id: None }).collect();
        next.skip(&left);
        assert_eq!([next.take(), next.take(), next.take()], ["doc-3", "doc-5", "doc-6"]);
        next.last.store(999_997, Ordering::SeqCst);
        assert_eq!([next.take(), next.take()], ["doc-999998", "doc-1000001"]);
    }

    #[test]
    fn a_window_opens_only_this_apps_pages() {
        for at in ["/", "/?wsopen=%2Fa%20b.ipynb", "/board/?doc=local:abc", "/?tex=0123abcd"] {
            let u = page_target(49214, at).unwrap();
            assert_eq!(u.origin().ascii_serialization(), "http://127.0.0.1:49214", "{at}");
        }
        for at in ["", "?x", "//evil.example/", "/\\evil.example", "https://evil.example/", "javascript:alert(1)", "file:///etc/passwd", "/\n", &format!("/{}", "a".repeat(AT_MAX))] {
            assert!(page_target(49214, at).is_err(), "{at:?} accepted");
        }
    }

    #[test]
    fn only_this_modules_labels_get_a_folder() {
        let d = Path::new("/data");
        assert_eq!(webview_dir(d, "doc-1"), Some(PathBuf::from("/data/webviews/doc-1")));
        assert_eq!(webview_dir(d, "doc-123456789"), Some(PathBuf::from("/data/webviews/doc-123456789")));
        for l in ["main", "doc-", "doc-x", "doc-1/../..", "doc-../x", "doc-1234567890", "../doc-1", "doc-1 "] {
            assert_eq!(webview_dir(d, l), None, "{l:?}");
        }
    }

    #[test]
    fn a_document_is_open_in_one_window() {
        let docs = Docs::default();
        let all = |_: &str| true;
        assert_eq!(docs.claim("/a.ipynb", "main", all), Claim::Mine);
        // (another window: the holder's label, nothing taken)
        assert_eq!(docs.claim("/a.ipynb", "doc-1", all), Claim::Elsewhere("main".into()));
        assert_eq!(docs.holder("/a.ipynb").as_deref(), Some("main"));
        // (the holder claiming again: still its)
        assert_eq!(docs.claim("/a.ipynb", "main", all), Claim::Mine);
        // (a window opening another document lets its first one go)
        assert_eq!(docs.claim("/b.ipynb", "main", all), Claim::Mine);
        assert_eq!(docs.holder("/a.ipynb"), None);
        assert_eq!(docs.claim("/a.ipynb", "doc-1", all), Claim::Mine);
        assert_eq!(docs.holder("/a.ipynb").as_deref(), Some("doc-1"));
        // (a holder that no longer exists loses its claim)
        assert_eq!(docs.claim("/c.ipynb", "doc-2", all), Claim::Mine);
        assert_eq!(docs.claim("/c.ipynb", "doc-3", |l| l != "doc-2"), Claim::Mine);
        assert_eq!(docs.holder("/c.ipynb").as_deref(), Some("doc-3"));
        // (who holds it, if it still exists: what opening it in a new window asks first)
        assert_eq!(docs.holder_alive("/c.ipynb", |_| true).as_deref(), Some("doc-3"));
        assert_eq!(docs.holder_alive("/c.ipynb", |l| l != "doc-3"), None);
        assert_eq!(docs.holder_alive("/none.ipynb", |_| true), None);
        // (a closed window's claims all end)
        docs.release_window("doc-3");
        assert_eq!(docs.holder("/c.ipynb"), None);
        assert_eq!(docs.holder("/b.ipynb").as_deref(), Some("main"));
    }
}
