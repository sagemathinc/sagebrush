// Connecting Claude Code, part A: the pin, what's kept and how it reads back, the status, the held choice, and the
// app's folders, on real files in a private folder per test.

use super::*;
use crate::tools::{self, my_uid, VersionRun};
use std::fs;
use std::os::unix::fs::PermissionsExt;

struct Tmp(PathBuf);
impl Tmp {
    fn new(name: &str) -> Tmp {
        let mut r = [0u8; 8];
        getrandom::fill(&mut r).unwrap();
        let d = std::env::temp_dir().join(format!("sb-connect-{name}-{}-{}", std::process::id(), r.iter().map(|x| format!("{x:02x}")).collect::<String>()));
        fs::create_dir(&d).unwrap();
        fs::set_permissions(&d, fs::Permissions::from_mode(0o700)).unwrap();
        Tmp(fs::canonicalize(d).unwrap())
    }
}
impl Drop for Tmp {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// A script standing for Claude Code, written by a child process (tools_tests.rs write_exec: no descriptor for an
/// executable is ever held here, so no "text file busy").
fn claude(dir: &Path, answer: &str) -> PathBuf {
    use std::io::Write;
    let p = dir.join("claude");
    let mut c = std::process::Command::new("/bin/sh")
        .args(["-c", "cat > \"$1\" && chmod 755 \"$1\"", "sh"])
        .arg(&p)
        .stdin(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    c.stdin.take().unwrap().write_all(format!("#!/bin/sh\nprintf '{answer}\\n'\n").as_bytes()).unwrap();
    assert!(c.wait().unwrap().success());
    p
}
const V: &str = "2.1.330";
fn supported() -> Vec<String> {
    vec![V.to_string()]
}
fn chosen(path: &str, version: &str) -> Chosen {
    Chosen { path: PathBuf::from(path), identity: Identity { dev: 1, ino: 2, size: 3, mtime_ns: -4_000_000_001, mode: 0o100755 }, version: version.to_string() }
}

#[test]
fn the_pin_is_exactly_one_canonical_version() {
    assert_eq!(supported_from_pin(br#"{"claudeCodeVersion":"2.1.330"}"#), Some(supported()));
    assert_eq!(supported_from_pin(b"{\n  \"claudeCodeVersion\": \"2.1.330\"\n}\n"), Some(supported()), "the agent's file as written");
    for bad in [
        &br#"{"claudeCodeVersion":"2.1.330","x":1}"#[..],
        br#"{}"#,
        br#"{"claudeCodeVersion":"2.1"}"#,
        br#"{"claudeCodeVersion":"2.1.0330"}"#,
        br#"{"claudeCodeVersion":"02.1.330"}"#,
        br#"{"claudeCodeVersion":"2.1.330 "}"#,
        br#"{"claudeCodeVersion":"2.1.1234567"}"#,
        br#"{"claudeCodeVersion":2}"#,
        br#"["2.1.330"]"#,
        b"not json",
    ] {
        assert_eq!(supported_from_pin(bad), None, "{}", String::from_utf8_lossy(bad));
    }
    let big = format!(r#"{{"claudeCodeVersion":"2.1.330"{}}}"#, " ".repeat(PIN_MAX as usize));
    assert_eq!(supported_from_pin(big.as_bytes()), None, "over PIN_MAX");
}

#[test]
fn what_is_kept_reads_back_exactly() {
    let c = chosen("/opt/claude/bin/claude", V);
    assert_eq!(parse_record(&record_bytes(&c, 1_764_000_000_000)), Some(c));
}

#[test]
fn a_kept_file_in_any_other_form_is_not_a_choice() {
    let good: serde_json::Value = serde_json::from_slice(&record_bytes(&chosen("/a/claude", V), 5)).unwrap();
    let with = |f: &dyn Fn(&mut serde_json::Value)| {
        let mut v = good.clone();
        f(&mut v);
        serde_json::to_vec(&v).unwrap()
    };
    let cases: Vec<(&str, Vec<u8>)> = vec![
        ("an extra key in claude", with(&|v| v["claude"]["x"] = 1.into())),
        ("an extra key at the top", with(&|v| v["x"] = 1.into())),
        ("a key missing", with(&|v| { v["claude"].as_object_mut().unwrap().remove("ino"); })),
        ("another v", with(&|v| v["v"] = 2.into())),
        ("a relative path", with(&|v| v["claude"]["path"] = "claude".into())),
        ("a non-canonical version", with(&|v| v["claude"]["version"] = "2.1.0330".into())),
        ("mtime_ns as a number", with(&|v| v["claude"]["mtime_ns"] = 5.into())),
        ("mtime_ns not a number", with(&|v| v["claude"]["mtime_ns"] = "soon".into())),
        ("a mode past u32", with(&|v| v["claude"]["mode"] = (u32::MAX as u64 + 1).into())),
        ("a negative size", with(&|v| v["claude"]["size"] = (-1).into())),
        ("not JSON", b"{".to_vec()),
    ];
    for (what, bytes) in cases {
        assert_eq!(parse_record(&bytes), None, "{what}");
    }
    let mut big = record_bytes(&chosen("/a/claude", V), 5);
    big.extend(std::iter::repeat_n(b' ', TOOLS_MAX as usize));
    assert_eq!(parse_record(&big), None, "over TOOLS_MAX");
}

#[test]
fn the_status_says_how_the_kept_choice_stands() {
    let ok = |_: &Chosen| Ok(());
    assert_eq!(status_of(None, &supported(), ok), Status::NotSetUp);
    assert_eq!(status_of(Some(b"{"), &supported(), ok), Status::NeedsAttention { path: None, reason: "unreadable" });
    let kept = record_bytes(&chosen("/a/claude", V), 5);
    assert_eq!(status_of(Some(&kept), &supported(), ok), Status::Ready { path: "/a/claude".into(), version: V.into() });
    assert_eq!(
        status_of(Some(&kept), &supported(), |_| Err(ToolRefusal::IdentityChanged)),
        Status::NeedsAttention { path: Some("/a/claude".into()), reason: "identity_changed" }
    );
    assert_eq!(
        status_of(Some(&kept), &supported(), |_| Err(ToolRefusal::ParentWritable)),
        Status::NeedsAttention { path: Some("/a/claude".into()), reason: "parent_writable" }
    );
    // (the bundle's pin moved on: the kept version is no longer supported)
    assert_eq!(
        status_of(Some(&kept), &["2.1.400".to_string()], ok),
        Status::NeedsAttention { path: Some("/a/claude".into()), reason: "version_mismatch" }
    );
    assert_eq!(Status::Unavailable("not_bundled").json(), serde_json::json!({ "state": "unavailable", "reason": "not_bundled" }));
}

#[test]
fn a_kept_choice_whose_file_changed_needs_choosing_again() {
    let t = Tmp::new("swap");
    let bin = Tmp::new("swap-bin");
    let p = claude(&bin.0, &format!("{V} (Claude Code)"));
    let vs = [V];
    let c = tools::choose(&p, my_uid(), &VersionRun { home: &t.0, cwd: &t.0, supported: &vs }).unwrap();
    let kept = record_bytes(&c, 5);
    let recheck = |c: &Chosen| tools::recheck(c, my_uid());
    assert_eq!(status_of(Some(&kept), &supported(), recheck), Status::Ready { path: p.clone(), version: V.into() });
    // (another file put in its place: same name, another inode)
    fs::remove_file(&p).unwrap();
    claude(&bin.0, &format!("{V} (Claude Code)"));
    assert_eq!(status_of(Some(&kept), &supported(), recheck), Status::NeedsAttention { path: Some(p.clone()), reason: "identity_changed" });
    // (gone)
    fs::remove_file(&p).unwrap();
    assert_eq!(status_of(Some(&kept), &supported(), recheck), Status::NeedsAttention { path: Some(p), reason: "identity_changed" });
}

#[test]
fn the_held_choice_is_taken_once_and_only_by_its_id() {
    let h = HeldChoice::default();
    let a = h.hold(chosen("/a/claude", V)).unwrap();
    assert_eq!(a.len(), 32);
    assert!(h.take("").is_none(), "an empty id never matches");
    assert!(h.take("0".repeat(32).as_str()).is_none(), "a wrong id");
    assert!(h.take(&a[..31]).is_none(), "a prefix of it");
    // (a newer choice replaces it: the old id takes nothing)
    let b = h.hold(chosen("/b/claude", V)).unwrap();
    assert_ne!(a, b);
    assert!(h.take(&a).is_none());
    assert_eq!(h.take(&b).map(|c| c.path), Some(PathBuf::from("/b/claude")));
    assert!(h.take(&b).is_none(), "taken once");
}

#[test]
fn tools_json_is_written_whole_and_read_back_never_through_a_link() {
    let t = Tmp::new("kept");
    assert_eq!(read_kept(&t.0).unwrap(), None);
    write_kept(&t.0, Some(b"one")).unwrap();
    assert_eq!(read_kept(&t.0).unwrap().as_deref(), Some(&b"one"[..]));
    let mode = fs::metadata(t.0.join(TOOLS_FILE)).unwrap().permissions().mode() & 0o777;
    assert_eq!(mode, 0o600);
    write_kept(&t.0, Some(b"two")).unwrap();
    assert_eq!(read_kept(&t.0).unwrap().as_deref(), Some(&b"two"[..]));
    let names: Vec<String> = fs::read_dir(&t.0).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
    assert_eq!(names, vec![TOOLS_FILE.to_string()], "no .part left");
    write_kept(&t.0, None).unwrap();
    assert_eq!(read_kept(&t.0).unwrap(), None);
    write_kept(&t.0, None).unwrap();

    // (a link at tools.json: never read through, and a write replaces the link, never its target)
    let other = t.0.join("other");
    fs::write(&other, b"theirs").unwrap();
    std::os::unix::fs::symlink(&other, t.0.join(TOOLS_FILE)).unwrap();
    assert!(read_kept(&t.0).is_err());
    write_kept(&t.0, Some(b"mine")).unwrap();
    assert_eq!(fs::read(&other).unwrap(), b"theirs");
    assert!(!fs::symlink_metadata(t.0.join(TOOLS_FILE)).unwrap().file_type().is_symlink());

    // (too big, or not a file)
    fs::write(t.0.join(TOOLS_FILE), vec![b' '; TOOLS_MAX as usize + 1]).unwrap();
    assert!(read_kept(&t.0).is_err());
    fs::remove_file(t.0.join(TOOLS_FILE)).unwrap();
    fs::create_dir(t.0.join(TOOLS_FILE)).unwrap();
    assert!(read_kept(&t.0).is_err());
    // (a FIFO: refused at once, never waited on for a writer)
    fs::remove_dir(t.0.join(TOOLS_FILE)).unwrap();
    assert!(std::process::Command::new("mkfifo").arg(t.0.join(TOOLS_FILE)).status().unwrap().success());
    let started = std::time::Instant::now();
    assert!(read_kept(&t.0).is_err());
    assert!(started.elapsed() < std::time::Duration::from_secs(2));
}

#[test]
fn the_app_s_folders_are_its_own() {
    let t = Tmp::new("dirs");
    let d = t.0.join("tools");
    private_dir(&d).unwrap();
    assert_eq!(fs::metadata(&d).unwrap().permissions().mode() & 0o777, 0o700, "made 0700");
    fs::set_permissions(&d, fs::Permissions::from_mode(0o755)).unwrap();
    assert!(private_dir(&d).is_err(), "0755 isn't private");
    assert!(own_dir(&d).is_ok(), "0755 is the person's own");
    fs::set_permissions(&d, fs::Permissions::from_mode(0o775)).unwrap();
    assert!(own_dir(&d).is_err(), "group-writable");
    fs::set_permissions(&d, fs::Permissions::from_mode(0o700)).unwrap();
    let link = t.0.join("link");
    std::os::unix::fs::symlink(&d, &link).unwrap();
    assert!(private_dir(&link).is_err() && own_dir(&link).is_err(), "a link");
    let file = t.0.join("file");
    fs::write(&file, b"").unwrap();
    assert!(own_dir(&file).is_err(), "not a folder");
}

// The bundle app/engine/bundle.mjs built beside this crate (CI runs it before these tests; agent_host_tests.rs
// the_bundle_bundle_mjs_built_passes): the pin is one of the files its manifest lists, so the bytes read after
// verify_bundle are the ones the build's manifest hash covers, and they parse as the supported set.
#[test]
fn the_pin_read_is_a_file_of_the_verified_bundle() {
    use crate::agent_host::{verify_bundle, BundleError, NodeCheck};
    let sha = env!("SAGEBRUSH_AGENT_MANIFEST_SHA256");
    if sha.is_empty() {
        assert!(std::env::var_os("CI").is_none(), "CI bundles the agent (app/engine/bundle.mjs) before the app's tests");
        return;
    }
    let dir = Path::new(env!("CARGO_MANIFEST_DIR"));
    let nodes: Vec<_> = fs::read_dir(dir.join("binaries")).unwrap().map(|e| e.unwrap().path()).filter(|p| p.file_name().unwrap().to_string_lossy().starts_with("sagebrush-node-")).collect();
    assert_eq!(nodes.len(), 1, "one Node in binaries/: {nodes:?}");
    let agent = verify_bundle(dir, &nodes[0], sha, NodeCheck::Bytes).unwrap().agent;
    let m: serde_json::Value = serde_json::from_slice(&fs::read(dir.join("agent/MANIFEST.json")).unwrap()).unwrap();
    let listed = PIN_PATH.strip_prefix("agent/").unwrap();
    let in_manifest = m["files"].as_array().unwrap().iter().any(|f| f["path"] == listed);
    // (the agent ships lib/claude-pin.json from 0.8.17 on; a bundle of an older one has none, so connect reports
    //  unavailable, pin_unreadable: closed, never a guess)
    let v: Vec<u64> = agent.split('.').map(|p| p.parse().unwrap()).collect();
    if v < vec![0, 8, 17] {
        assert!(!in_manifest && !dir.join(PIN_PATH).exists(), "agent {agent}: no pin");
        return;
    }
    assert!(in_manifest, "{listed} is in the manifest");
    let pin = dir.join(PIN_PATH);
    let orig = fs::read(&pin).unwrap();
    assert!(supported_from_pin(&orig).is_some(), "the bundled pin is the supported set");
    // (one byte of it changed: the bundle is refused, so no pin is read)
    let mut b = orig.clone();
    let at = b.iter().position(|c| c.is_ascii_digit()).unwrap();
    b[at] = if b[at] == b'9' { b'8' } else { b[at] + 1 };
    fs::write(&pin, &b).unwrap();
    let r = verify_bundle(dir, &nodes[0], sha, NodeCheck::Bytes);
    fs::write(&pin, &orig).unwrap();
    assert_eq!(r.unwrap_err(), BundleError::Hash);
    assert!(verify_bundle(dir, &nodes[0], sha, NodeCheck::Bytes).is_ok(), "restored");
}
