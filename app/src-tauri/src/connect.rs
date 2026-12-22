// Connecting Claude Code in the app, part A (design/app-connect-tools.md §1, §2, §4): the person's own copy, chosen in
// the app's own file picker, checked (tools.rs choose), shown, and kept only once the person confirms it; then looked
// at again (tools.rs recheck) every time the page asks how it stands. Nothing here searches PATH, downloads anything
// or picks a file on its own, and the page never names a path: it can only ask the app to open its picker, confirm
// the one choice the app is holding for it, forget the kept one, or ask for the status.
//
// - The supported versions: the verified agent bundle's own pin (agent/package/lib/claude-pin.json, exactly
//   {"claudeCodeVersion": "<MAJOR.MINOR.PATCH>"}), read once verify_bundle has passed, and held for the app's life.
//   A build with no agent bundled has none: the status is "unavailable" and nothing can be chosen. (When the Download
//   step comes, the pins arrive through the agent's --claude-versions, §3; until then the pin's one version is the set.)
// - The pending choice: choose() holds the checked choice under a fresh 128-bit id, one at a time (a new choice
//   replaces it); confirm(id) takes it only by that id, checks it again (recheck, and its version still supported)
//   and keeps it. The page gets the id, the path to show and the version; never anything it can hand back as a path.
// - What's kept: <app data>/tools.json, only the app's: {"v":1,"claude":{"path","dev","ino","size","mtime_ns",
//   "mode","version","confirmed_ms"}}, a closed schema (anything else in it reads as unreadable, never as a choice),
//   at most TOOLS_MAX bytes, written whole (a fresh .part beside it, created new with mode 0600 and no link followed,
//   fsynced, renamed over), never through a link. It keeps no copy of the file and nothing from the person's login.
// - The status: unavailable (no bundle, or not on this platform); not_set_up (nothing kept); ready (path, version);
//   needs_attention (path if known, and one reason code: a tools.rs refusal such as identity_changed or
//   version_mismatch, or "unreadable" for a tools.json that doesn't parse). The page says each in plain words.
//
// The working folder for the version run is <app data>/tools/, the app's own (0700, no link; the data folder above it
// the person's and not writable by others), and HOME is the person's (Claude Code's login lives there; nothing here
// reads it).

use crate::tools::{canonical_version, Chosen, Identity, ToolRefusal};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub const TOOLS_FILE: &str = "tools.json";
pub const TOOLS_MAX: u64 = 16 * 1024;
/// The bundle's pin file, at most.
pub const PIN_MAX: u64 = 4 * 1024;
/// Where the pin is, under the app's resources (the agent's package, as app/engine/agent-bundle.mjs lays it out).
pub const PIN_PATH: &str = "agent/package/lib/claude-pin.json";

/// How Claude Code stands, as the page shows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Status {
    Unavailable(&'static str),
    NotSetUp,
    Ready { path: PathBuf, version: String },
    NeedsAttention { path: Option<PathBuf>, reason: &'static str },
}

impl Status {
    pub fn json(&self) -> serde_json::Value {
        use serde_json::json;
        match self {
            Status::Unavailable(why) => json!({ "state": "unavailable", "reason": why }),
            Status::NotSetUp => json!({ "state": "not_set_up" }),
            Status::Ready { path, version } => json!({ "state": "ready", "path": path.to_string_lossy(), "version": version }),
            Status::NeedsAttention { path, reason } => json!({ "state": "needs_attention", "path": path.as_ref().map(|p| p.to_string_lossy()), "reason": reason }),
        }
    }
}

/// The pin's bytes: exactly {"claudeCodeVersion": "<canonical version>"}, nothing else; the supported set.
pub fn supported_from_pin(bytes: &[u8]) -> Option<Vec<String>> {
    if bytes.len() as u64 > PIN_MAX {
        return None;
    }
    let v: serde_json::Value = serde_json::from_slice(bytes).ok()?;
    let o = v.as_object()?;
    if o.len() != 1 {
        return None;
    }
    let ver = o.get("claudeCodeVersion")?.as_str()?;
    canonical_version(ver).then(|| vec![ver.to_string()])
}

/// tools.json's bytes for `c`, confirmed at `confirmed_ms`.
pub fn record_bytes(c: &Chosen, confirmed_ms: u64) -> Vec<u8> {
    let i = &c.identity;
    let v = serde_json::json!({ "v": 1, "claude": {
        "path": c.path.to_str().unwrap_or_default(), "dev": i.dev, "ino": i.ino, "size": i.size,
        "mtime_ns": i.mtime_ns.to_string(), "mode": i.mode, "version": c.version, "confirmed_ms": confirmed_ms } });
    serde_json::to_vec(&v).unwrap_or_default()
}

/// tools.json's bytes, read back: the kept choice, or None for anything but exactly what record_bytes writes (an
/// absolute UTF-8 path, the identity's numbers, a canonical version).
pub fn parse_record(bytes: &[u8]) -> Option<Chosen> {
    if bytes.len() as u64 > TOOLS_MAX {
        return None;
    }
    let v: serde_json::Value = serde_json::from_slice(bytes).ok()?;
    let o = v.as_object()?;
    if o.len() != 2 || o.get("v")?.as_u64()? != 1 {
        return None;
    }
    let c = o.get("claude")?.as_object()?;
    const KEYS: [&str; 8] = ["path", "dev", "ino", "size", "mtime_ns", "mode", "version", "confirmed_ms"];
    if c.len() != KEYS.len() || !KEYS.iter().all(|k| c.contains_key(*k)) {
        return None;
    }
    let path = PathBuf::from(c.get("path")?.as_str()?);
    let version = c.get("version")?.as_str()?.to_string();
    c.get("confirmed_ms")?.as_u64()?;
    let mode = u32::try_from(c.get("mode")?.as_u64()?).ok()?;
    let identity = Identity { dev: c.get("dev")?.as_u64()?, ino: c.get("ino")?.as_u64()?, size: c.get("size")?.as_u64()?, mtime_ns: c.get("mtime_ns")?.as_str()?.parse().ok()?, mode };
    (path.is_absolute() && canonical_version(&version)).then_some(Chosen { path, identity, version })
}

/// How the kept choice stands now: `kept` is tools.json's bytes (None: there is none); `recheck` looks at the bound
/// file again (tools.rs recheck); `supported` the versions the bundle's pin names.
pub fn status_of(kept: Option<&[u8]>, supported: &[String], recheck: impl Fn(&Chosen) -> Result<(), ToolRefusal>) -> Status {
    let Some(bytes) = kept else { return Status::NotSetUp };
    let Some(c) = parse_record(bytes) else { return Status::NeedsAttention { path: None, reason: "unreadable" } };
    if let Err(e) = recheck(&c) {
        return Status::NeedsAttention { path: Some(c.path), reason: e.code() };
    }
    if !supported.iter().any(|v| *v == c.version) {
        return Status::NeedsAttention { path: Some(c.path), reason: ToolRefusal::VersionMismatch.code() };
    }
    Status::Ready { path: c.path, version: c.version }
}

/// The choice the app holds for the page until it is confirmed: its id and the checked choice.
#[derive(Default)]
pub struct HeldChoice(Mutex<Option<(String, Chosen)>>);

impl HeldChoice {
    /// Hold `c` under a fresh id (replacing any held before); the id.
    pub fn hold(&self, c: Chosen) -> Result<String, String> {
        let mut b = [0u8; 16];
        getrandom::fill(&mut b).map_err(|_| "no randomness".to_string())?;
        let id: String = b.iter().map(|x| format!("{x:02x}")).collect();
        *self.0.lock().map_err(|_| "the pending choice".to_string())? = Some((id.clone(), c));
        Ok(id)
    }
    /// The held choice, taken, if `id` is its id (a wrong id leaves it held; an empty one never matches).
    pub fn take(&self, id: &str) -> Option<Chosen> {
        let mut g = self.0.lock().ok()?;
        match g.as_ref() {
            Some((k, _)) if !id.is_empty() && k == id => g.take().map(|(_, c)| c),
            _ => None,
        }
    }
}

/// `dir` made if missing (0700), and then a real folder of the person's (no link) with none of `open` in its mode:
/// own_dir (the app's data folder: not writable by group or others) and private_dir (its tools/: 0700).
#[cfg(unix)]
fn checked_dir(dir: &Path, open: u32) -> Result<(), String> {
    use std::os::unix::fs::{DirBuilderExt, MetadataExt};
    match std::fs::symlink_metadata(dir) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            std::fs::DirBuilder::new().mode(0o700).create(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
        }
        Err(e) => return Err(format!("{}: {e}", dir.display())),
        Ok(_) => {}
    }
    let m = std::fs::symlink_metadata(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    if m.file_type().is_symlink() || !m.is_dir() || m.uid() != crate::tools::my_uid() || m.mode() & open != 0 {
        return Err(format!("{} isn't the app's own folder", dir.display()));
    }
    Ok(())
}
#[cfg(unix)]
pub fn own_dir(dir: &Path) -> Result<(), String> {
    checked_dir(dir, 0o022)
}
#[cfg(unix)]
pub fn private_dir(dir: &Path) -> Result<(), String> {
    checked_dir(dir, 0o077)
}

/// tools.json in `dir`: its bytes, None if there is none; a link, anything but a regular file (a folder, a FIFO), or
/// more than TOOLS_MAX bytes is an error.
#[cfg(unix)]
pub fn read_kept(dir: &Path) -> Result<Option<Vec<u8>>, String> {
    use std::io::Read;
    use std::os::unix::fs::OpenOptionsExt;
    let p = dir.join(TOOLS_FILE);
    // (no link followed; non-blocking, so a FIFO put there opens at once and is refused below, never waited on)
    let f = match std::fs::OpenOptions::new().read(true).custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK).open(&p) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err("tools.json can't be read".into()),
        Ok(f) => f,
    };
    let m = f.metadata().map_err(|_| "tools.json can't be read".to_string())?;
    if !m.is_file() || m.len() > TOOLS_MAX {
        return Err("tools.json isn't the app's".into());
    }
    let mut b = Vec::new();
    f.take(TOOLS_MAX + 1).read_to_end(&mut b).map_err(|_| "tools.json can't be read".to_string())?;
    Ok(Some(b))
}

/// `bytes` as tools.json in `dir`, whole: a fresh .part (created new, 0600, no link followed), fsynced, renamed over
/// tools.json (a link there is replaced, never followed), and the folder fsynced. `None` removes tools.json.
#[cfg(unix)]
pub fn write_kept(dir: &Path, bytes: Option<&[u8]>) -> Result<(), String> {
    use std::io::Write;
    use std::os::unix::fs::OpenOptionsExt;
    let target = dir.join(TOOLS_FILE);
    match bytes {
        None => match std::fs::remove_file(&target) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(format!("tools.json: {e}")),
            _ => {}
        },
        Some(bytes) => {
            let mut r = [0u8; 8];
            getrandom::fill(&mut r).map_err(|_| "no randomness".to_string())?;
            let part = dir.join(format!(".{TOOLS_FILE}.{}.part", r.iter().map(|x| format!("{x:02x}")).collect::<String>()));
            let mut f = std::fs::OpenOptions::new().write(true).create_new(true).mode(0o600).custom_flags(libc::O_NOFOLLOW).open(&part).map_err(|e| format!("tools.json: {e}"))?;
            let w = f.write_all(bytes).and_then(|_| f.sync_all()).and_then(|_| std::fs::rename(&part, &target));
            if let Err(e) = w {
                let _ = std::fs::remove_file(&part);
                return Err(format!("tools.json: {e}"));
            }
        }
    }
    std::fs::File::open(dir).and_then(|d| d.sync_all()).map_err(|e| format!("the app's folder: {e}"))
}

// ---- the page's commands (the app's windows: capabilities/default.json)

/// The supported versions, found once for the app's life: the bundle verified, then its pin read; Err with the reason
/// the status gives ("not_bundled", "bundle_refused", "pin_unreadable", "unsupported_platform").
#[derive(Default)]
pub struct Supported(Mutex<Option<Result<Vec<String>, &'static str>>>);

#[cfg(all(unix, desktop))]
fn supported(app: &tauri::AppHandle) -> Result<Vec<String>, &'static str> {
    use tauri::Manager;
    let state = app.state::<Supported>();
    let mut g = state.0.lock().map_err(|_| "bundle_refused")?;
    if let Some(r) = g.as_ref() {
        return r.clone();
    }
    let r = (|| {
        let res = app.path().resource_dir().map_err(|_| "bundle_refused")?;
        let node = crate::agent_host::shipped_node().ok_or("bundle_refused")?;
        match crate::agent_host::verify_bundle(&res, &node, env!("SAGEBRUSH_AGENT_MANIFEST_SHA256"), crate::agent_host::node_check()) {
            Err(crate::agent_host::BundleError::NotBundled) => return Err("not_bundled"),
            Err(_) => return Err("bundle_refused"),
            Ok(_) => {}
        }
        let pin = std::fs::symlink_metadata(res.join(PIN_PATH)).ok().filter(|m| m.is_file() && m.len() <= PIN_MAX).and_then(|_| std::fs::read(res.join(PIN_PATH)).ok());
        pin.as_deref().and_then(supported_from_pin).ok_or("pin_unreadable")
    })();
    *g = Some(r.clone());
    r
}

#[cfg(all(unix, desktop))]
fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

#[cfg(all(unix, desktop))]
fn status_now(app: &tauri::AppHandle) -> Result<Status, String> {
    let supported = match supported(app) {
        Ok(s) => s,
        Err(why) => return Ok(Status::Unavailable(why)),
    };
    let data = crate::disk::data_dir(app)?;
    let kept = read_kept(&data)?;
    let me = crate::tools::my_uid();
    Ok(status_of(kept.as_deref(), &supported, |c| crate::tools::recheck(c, me)))
}

/// How Claude Code stands: {state, path?, version?, reason?}.
#[tauri::command]
pub fn connect_claude_status(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    #[cfg(all(unix, desktop))]
    return status_now(&app).map(|s| s.json());
    #[cfg(not(all(unix, desktop)))]
    {
        let _ = app;
        Ok(Status::Unavailable(ToolRefusal::UnsupportedPlatform.code()).json())
    }
}

/// The app's file picker, over its window: the file picked, checked (tools.rs choose) and held for confirm():
/// {pending, path, version}; {refused: <code>} if it fails a check; None if the person cancelled.
#[tauri::command]
pub async fn connect_claude_choose(app: tauri::AppHandle) -> Result<Option<serde_json::Value>, String> {
    #[cfg(all(unix, desktop))]
    {
        use tauri::Manager;
        use tauri_plugin_dialog::DialogExt;
        let supported = supported(&app).map_err(|why| why.to_string())?;
        let mut b = app.dialog().file().set_title("Choose Claude Code");
        if let Some(w) = app.get_webview_window("main") {
            b = b.set_parent(&w);
        }
        let Some(p) = b.blocking_pick_file() else { return Ok(None) };
        let picked = p.into_path().map_err(|e| e.to_string())?;
        let data = crate::disk::data_dir(&app)?;
        let cwd = data.join("tools");
        own_dir(&data)?;
        private_dir(&cwd)?;
        let home = app.path().home_dir().map_err(|e| format!("the home folder: {e}"))?;
        let vs: Vec<&str> = supported.iter().map(String::as_str).collect();
        let run = crate::tools::VersionRun { home: &home, cwd: &cwd, supported: &vs };
        match crate::tools::choose(&picked, crate::tools::my_uid(), &run) {
            Err(e) => Ok(Some(serde_json::json!({ "refused": e.code() }))),
            Ok(c) => {
                let shown = serde_json::json!({ "path": c.path.to_string_lossy(), "version": c.version });
                let id = app.state::<HeldChoice>().hold(c)?;
                Ok(Some(serde_json::json!({ "pending": id, "path": shown["path"], "version": shown["version"] })))
            }
        }
    }
    #[cfg(not(all(unix, desktop)))]
    {
        let _ = app;
        Err(ToolRefusal::UnsupportedPlatform.code().to_string())
    }
}

/// The held choice `pending`, confirmed: checked again and kept; the status after. A wrong id keeps nothing.
#[tauri::command]
pub fn connect_claude_confirm(app: tauri::AppHandle, pending: String) -> Result<serde_json::Value, String> {
    #[cfg(all(unix, desktop))]
    {
        use tauri::Manager;
        let supported = supported(&app).map_err(|why| why.to_string())?;
        let c = app.state::<HeldChoice>().take(&pending).ok_or("not a choice this app is holding")?;
        // (tools.json keeps the path as text: one that isn't UTF-8 can't be kept, so it isn't confirmed)
        if c.path.to_str().is_none() {
            return Err("a path that isn't UTF-8 can't be kept: move Claude Code to a folder with a plainer name".into());
        }
        crate::tools::recheck(&c, crate::tools::my_uid()).map_err(|e| e.code().to_string())?;
        if !supported.iter().any(|v| *v == c.version) {
            return Err(ToolRefusal::VersionMismatch.code().into());
        }
        let data = crate::disk::data_dir(&app)?;
        own_dir(&data)?;
        write_kept(&data, Some(&record_bytes(&c, now_ms())))?;
        status_now(&app).map(|s| s.json())
    }
    #[cfg(not(all(unix, desktop)))]
    {
        let _ = (app, pending);
        Err(ToolRefusal::UnsupportedPlatform.code().to_string())
    }
}

/// The kept choice forgotten (tools.json removed); the status after.
#[tauri::command]
pub fn connect_claude_forget(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    #[cfg(all(unix, desktop))]
    {
        let data = crate::disk::data_dir(&app)?;
        write_kept(&data, None)?;
        status_now(&app).map(|s| s.json())
    }
    #[cfg(not(all(unix, desktop)))]
    {
        let _ = app;
        Err(ToolRefusal::UnsupportedPlatform.code().to_string())
    }
}

#[cfg(test)]
#[cfg(unix)]
#[path = "connect_tests.rs"]
mod tests;
