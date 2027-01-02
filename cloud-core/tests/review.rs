// The TESTS review of #13552: its native oracle rows, folded in.  rustic_core (the fork, a dev-dependency) is the
// oracle both ways; nothing written by the code under test stands in for the reverse direction.
//   - boundaries (0, 1, 1 MiB - 1, 1 MiB, 1 MiB + 1, a 20 MiB file crossing data packs) restored by rustic;
//   - an uncompressed rustic volume read by the core;
//   - interop with the BUILT .wasm, run when CLOUD_CORE_INTEROP names a directory (ci.yml's cloud-core job):
//     web/workspace/test-cloud-core-interop.mjs `write` puts a repository written by the .wasm there, which
//     interop_rustic_restores_wasm_repository checks and restores with rustic; interop_export_rustic_repositories
//     writes rustic repositories (compression on and off) there, which the script's `read` reads with the .wasm.
use rustic_backend::LocalBackend;
use rustic_core::{
    BackupOptions, CheckOptions, ConfigOptions, Credentials, KeyOptions, LocalDestination,
    LsOptions, PathList, Repository, RepositoryBackends, RepositoryOptions, RestoreOptions,
    repofile::SnapshotFile,
};
use sagebrush_cloud_core::{Change, Error, Kdf, Key, Pieces, Repo, Staged, hash};
use serde_json::json;
use std::{
    cell::{Cell, RefCell},
    collections::BTreeMap,
    fs,
    future::Future,
    path::Path,
    sync::Arc,
    task::{Context, Poll, Waker},
};
use tempfile::tempdir;

// An object, or the bytes `#a-b` of it, both included.
fn disk(root: impl AsRef<Path>, key: &str) -> sagebrush_cloud_core::Result<Vec<u8>> {
    let (key, range) = key.split_once('#').unwrap_or((key, ""));
    let bytes = fs::read(root.as_ref().join(key)).map_err(|_| Error::MissingBlob)?;
    let Some((a, b)) = range.split_once('-') else {
        return Ok(bytes);
    };
    Ok(bytes[a.parse().unwrap()..=b.parse().unwrap()].to_vec())
}
// Disk fetch never yields.
fn run<T>(f: impl Future<Output = sagebrush_cloud_core::Result<T>>) -> T {
    let Poll::Ready(r) = std::pin::pin!(f).poll(&mut Context::from_waker(Waker::noop())) else {
        panic!("pending disk fetch")
    };
    r.unwrap()
}

fn backend(path: &Path) -> RepositoryBackends {
    RepositoryBackends::new(
        Arc::new(LocalBackend::new(path.to_str().unwrap(), None).unwrap()),
        None,
    )
}

fn save(root: &Path, staged: &Staged) {
    for o in &staged.objects {
        assert_eq!(hash(&o.bytes), o.sha256);
        let path = root.join(&o.key);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, &o.bytes).unwrap();
    }
}

fn files(dir: &Path) -> BTreeMap<String, Vec<u8>> {
    let mut out = BTreeMap::new();
    for entry in fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        let name = path.file_name().unwrap().to_str().unwrap().to_owned();
        if path.is_dir() {
            for (k, v) in files(&path) {
                out.insert(format!("{name}/{k}"), v);
            }
        } else {
            out.insert(name, fs::read(path).unwrap());
        }
    }
    out
}

fn pattern(n: usize, seed: u32) -> Vec<u8> {
    let mut x = seed;
    (0..n)
        .map(|_| {
            x ^= x << 13;
            x ^= x >> 17;
            x ^= x << 5;
            (x >> 24) as u8
        })
        .collect()
}

// Every pack that `path` needs is there, and as long as the index says.
fn packs(core: &Repo, root: &Path, snapshot: &str, path: &str) {
    let mut fetch = async |key: String| disk(root, &key);
    let packs = run(core.packs(snapshot, path, &mut fetch)).unwrap();
    assert!(!packs.is_empty());
    for p in packs {
        let id = p["id"].as_str().unwrap();
        let file = fs::metadata(root.join(format!("data/{}/{id}", &id[..2]))).unwrap();
        assert_eq!(p["bytes"], file.len(), "{path}");
    }
}

fn change(path: &str, bytes: Option<Vec<u8>>) -> Change {
    Change {
        path: path.into(),
        mtime_ms: 1234567890123,
        mode: Some(0o640),
        from: None,
        of: None,
        pieces: None,
        link: None,
        dir: None,
        mark: None,
        folder: None,
        bytes,
    }
}

#[test]
fn review_browser_boundaries_and_multiple_packs() {
    let dir = tempdir().unwrap();
    let root = dir.path();
    let password = hex::encode(getrandom::u64().unwrap().to_le_bytes());
    let (key, config) = Key::create().unwrap();
    let file = key
        .wrap(
            password.as_bytes(),
            Kdf {
                n: 1 << 17,
                r: 8,
                p: 1,
            },
        )
        .unwrap();
    fs::write(root.join("config"), &config).unwrap();
    fs::create_dir(root.join("keys")).unwrap();
    fs::write(root.join("keys").join(hash(&file)), &file).unwrap();
    let mut core = Repo::new(Key::open(&config, &file, password.as_bytes()).unwrap());
    let mut fetch = async |key: String| disk(root, &key);
    let mut expected = BTreeMap::new();
    let mut rounds = Vec::new();
    let mut base = None;
    for changes in [
        vec![
            change("a", Some(b"old".to_vec())),
            change("dir/β", Some(vec![42; 2_500_000])),
            change("empty", Some(vec![])),
            change("one", Some(pattern(1, 11))),
            change("below", Some(pattern((1 << 20) - 1, 12))),
            change("exact", Some(pattern(1 << 20, 13))),
            change("above", Some(pattern((1 << 20) + 1, 14))),
            change("multipack", Some(pattern(20 * (1 << 20) + 1, 15))),
        ],
        vec![
            change("a", Some(b"new".to_vec())),
            change("nested/quote\"\\", Some(b"new".to_vec())),
        ],
        vec![change("dir/β", None), change("a", None)],
        vec![],
    ] {
        for c in &changes {
            match &c.bytes {
                Some(b) => {
                    expected.insert(c.path.clone(), b.clone());
                }
                None => {
                    expected.remove(&c.path);
                }
            }
        }
        let staged = run(core.edit(base.as_deref(), changes, "", 1234567890123, &mut fetch));
        assert_eq!(
            staged.declared_bytes,
            expected.values().map(|v| v.len() as u64).sum::<u64>()
        );
        if base.is_none() {
            assert!(staged.packs.len() >= 3, "must cross data pack boundary");
        }
        save(root, &staged);
        run(core.load_index(staged.index, &mut fetch));
        for path in expected.keys() {
            packs(&core, root, &staged.snapshot, path);
        }
        for path in ["nowhere", "nested", "one/more"] {
            assert_eq!(run(core.packs(&staged.snapshot, path, &mut fetch)), None);
        }
        base = Some(staged.snapshot.clone());
        rounds.push((staged.snapshot, expected.clone()));
    }
    let repo = Repository::new(&RepositoryOptions::default().no_cache(true), &backend(root))
        .unwrap()
        .open(&Credentials::password(password))
        .unwrap();
    repo.check(CheckOptions::default().read_data(true))
        .unwrap()
        .is_ok()
        .unwrap();
    let indexed = repo.to_indexed().unwrap();
    for (id, expected) in rounds {
        let snap = indexed.get_snapshot_from_str(&id, |_| true).unwrap();
        assert_eq!(
            serde_json::to_value(snap.paths).unwrap(),
            json!(["/volume"])
        );
        let node = indexed.node_from_snapshot_path(&id, |_| true).unwrap();
        let ls = indexed.ls(&node, &LsOptions::default()).unwrap();
        let restore = tempdir().unwrap();
        let dest = LocalDestination::new(restore.path().to_str().unwrap(), true, false).unwrap();
        let opts = RestoreOptions::default();
        let plan = indexed
            .prepare_restore(&opts, ls.clone(), &dest, false)
            .unwrap();
        indexed.restore(plan, &opts, ls, &dest).unwrap();
        assert_eq!(fs::read_dir(restore.path()).unwrap().count(), 1);
        let actual = files(&restore.path().join("volume"));
        assert_eq!(
            actual.keys().collect::<Vec<_>>(),
            expected.keys().collect::<Vec<_>>()
        );
        for (path, data) in expected {
            assert!(actual[&path] == data, "{path}");
        }
    }
}

#[test]
fn review_uncompressed_rustic_volume() {
    let dir = tempdir().unwrap();
    let root = dir.path();
    let password = hex::encode(getrandom::u64().unwrap().to_le_bytes());
    let repo = Repository::new(&RepositoryOptions::default().no_cache(true), &backend(root))
        .unwrap()
        .init(
            &Credentials::password(&password),
            &KeyOptions::default(),
            &ConfigOptions::default().set_compression(0),
        )
        .unwrap()
        .to_indexed_ids()
        .unwrap();
    let source = tempdir().unwrap();
    let path = source.path();
    fs::create_dir(path.join("d")).unwrap();
    fs::write(path.join("a"), b"first").unwrap();
    let large = vec![5u8; 9 * 1024 * 1024];
    fs::write(path.join("d/b"), &large).unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink("b", path.join("d/link")).unwrap();
    let backup = || {
        repo.backup(
            &BackupOptions::default().as_path(std::path::PathBuf::from("/volume")),
            &PathList::from_iter([path]),
            SnapshotFile::default(),
        )
        .unwrap()
    };
    let one = backup();
    assert_eq!(serde_json::to_value(one.paths).unwrap(), json!(["/volume"]));
    fs::write(path.join("a"), b"second").unwrap();
    fs::write(path.join("empty"), []).unwrap();
    let two = backup();
    let a = one.id.to_hex().as_str().to_owned();
    let b = two.id.to_hex().as_str().to_owned();
    let key_file = fs::read_dir(root.join("keys"))
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path();
    let bytes = fs::read(key_file).unwrap();
    let params: Kdf = serde_json::from_slice(&bytes).unwrap();
    assert_eq!((params.n, params.r, params.p), (1 << 17, 8, 1));
    let key = Key::open(
        &fs::read(root.join("config")).unwrap(),
        &bytes,
        password.as_bytes(),
    )
    .unwrap();
    // The large regular file must actually have been compressed.
    let stored: u64 = fs::read_dir(root.join("data"))
        .unwrap()
        .flat_map(|d| fs::read_dir(d.unwrap().path()).unwrap())
        .map(|f| f.unwrap().metadata().unwrap().len())
        .sum();
    assert!(
        stored >= large.len() as u64,
        "compression must actually be off"
    );
    let mut core = Repo::new(key);
    let mut fetch = async |key: String| disk(root, &key);
    let ids = fs::read_dir(root.join("index"))
        .unwrap()
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .collect();
    run(core.load_index(ids, &mut fetch));
    let mut names = |s: &str| {
        run(core.list(&a, s, &mut fetch))
            .into_iter()
            .map(|n| n["name"].as_str().unwrap().to_owned())
            .collect::<Vec<_>>()
    };
    assert_eq!(names(""), ["a", "d"]);
    #[cfg(unix)]
    {
        assert_eq!(names("d"), ["b", "link"]);
        let link = &run(core.list(&a, "d", &mut fetch))[1];
        assert_eq!(link["type"], "symlink");
        assert_eq!(link["target"], "b");
    }
    #[cfg(not(unix))]
    assert_eq!(names("d"), ["b"]);
    assert_eq!(run(core.read(&a, "a", &mut fetch)), b"first");
    assert!(run(core.read(&a, "d/b", &mut fetch)) == large);
    packs(&core, root, &a, "a");
    packs(&core, root, &a, "d/b");
    let diff = run(core.diff(Some(&a), &b, &mut fetch));
    assert_eq!(diff.len(), 2);
    assert_eq!(
        (&diff[0]["path"], &diff[0]["kind"]),
        (&json!("a"), &json!("changed"))
    );
    assert_eq!(
        (&diff[1]["path"], &diff[1]["kind"]),
        (&json!("empty"), &json!("added"))
    );
    assert_eq!(run(core.read(&b, "a", &mut fetch)), b"second");
    assert!(run(core.read(&b, "empty", &mut fetch)).is_empty());
    let unchanged = run(core.edit(
        Some(&b),
        vec![change("d/absent", None)],
        "",
        122,
        &mut fetch,
    ));
    assert!(unchanged.packs.is_empty());
    let staged = run(core.edit(Some(&b), vec![change("a", None)], "", 123, &mut fetch));
    assert_eq!(staged.declared_bytes, large.len() as u64);
    save(root, &staged);
    run(core.load_index(staged.index, &mut fetch));
    assert!(run(core.read(&staged.snapshot, "d/b", &mut fetch)) == large);
    Repository::new(&RepositoryOptions::default().no_cache(true), &backend(root))
        .unwrap()
        .open(&Credentials::password(password))
        .unwrap()
        .check(CheckOptions::default().read_data(true))
        .unwrap()
        .is_ok()
        .unwrap();
}

fn interop() -> Option<std::path::PathBuf> {
    match std::env::var_os("CLOUD_CORE_INTEROP") {
        Some(d) if !d.is_empty() => Some(d.into()),
        _ => {
            eprintln!("skipped: CLOUD_CORE_INTEROP is unset (ci.yml's cloud-core job sets it)");
            None
        }
    }
}
fn export_dir(src: &Path, dst: &Path) {
    fs::create_dir_all(dst).unwrap();
    for e in fs::read_dir(src).unwrap() {
        let e = e.unwrap();
        let (p, q) = (e.path(), dst.join(e.file_name()));
        if p.is_dir() {
            export_dir(&p, &q);
        } else {
            fs::copy(&p, &q).unwrap();
        }
    }
}
const INTEROP_PASSWORD: &str = "public-review-fixture-password";

#[test]
fn interop_rustic_restores_wasm_repository() {
    let Some(dir) = interop() else { return };
    let root = dir.join("wasm-repo");
    let repo = Repository::new(
        &RepositoryOptions::default().no_cache(true),
        &backend(&root),
    )
    .unwrap()
    .open(&Credentials::password(INTEROP_PASSWORD))
    .unwrap();
    repo.check(CheckOptions::default().read_data(true))
        .unwrap()
        .is_ok()
        .unwrap();
    let indexed = repo.to_indexed().unwrap();
    let id = fs::read_to_string(dir.join("wasm-head")).unwrap();
    let node = indexed
        .node_from_snapshot_path(id.trim(), |_| true)
        .unwrap();
    let ls = indexed.ls(&node, &LsOptions::default()).unwrap();
    let restore = tempdir().unwrap();
    let dest = LocalDestination::new(restore.path().to_str().unwrap(), true, false).unwrap();
    let opts = RestoreOptions::default();
    let plan = indexed
        .prepare_restore(&opts, ls.clone(), &dest, false)
        .unwrap();
    indexed.restore(plan, &opts, ls, &dest).unwrap();
    assert_eq!(
        files(&restore.path().join("volume")),
        files(&dir.join("wasm-expected"))
    );
}

#[test]
fn interop_export_rustic_repository_compression_on() {
    let Some(out) = interop() else { return };
    let dir = tempdir().unwrap();
    let root = dir.path();
    let password = "public-review-fixture-password".to_string();
    let repo = Repository::new(&RepositoryOptions::default().no_cache(true), &backend(root))
        .unwrap()
        .init(
            &Credentials::password(&password),
            &KeyOptions::default(),
            &ConfigOptions::default(),
        )
        .unwrap()
        .to_indexed_ids()
        .unwrap();
    let source = tempdir().unwrap();
    let path = source.path();
    fs::create_dir(path.join("d")).unwrap();
    fs::write(path.join("a"), b"first").unwrap();
    let large = vec![5u8; 9 * 1024 * 1024];
    fs::write(path.join("d/b"), &large).unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink("b", path.join("d/link")).unwrap();
    let backup = || {
        repo.backup(
            &BackupOptions::default().as_path(std::path::PathBuf::from("/volume")),
            &PathList::from_iter([path]),
            SnapshotFile::default(),
        )
        .unwrap()
    };
    let one = backup();
    assert_eq!(serde_json::to_value(one.paths).unwrap(), json!(["/volume"]));
    fs::write(path.join("a"), b"second").unwrap();
    fs::write(path.join("empty"), []).unwrap();
    let two = backup();
    let a = one.id.to_hex().as_str().to_owned();
    let b = two.id.to_hex().as_str().to_owned();
    let key_file = fs::read_dir(root.join("keys"))
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path();
    let bytes = fs::read(key_file).unwrap();
    let params: Kdf = serde_json::from_slice(&bytes).unwrap();
    assert_eq!((params.n, params.r, params.p), (1 << 17, 8, 1));
    let key = Key::open(
        &fs::read(root.join("config")).unwrap(),
        &bytes,
        password.as_bytes(),
    )
    .unwrap();
    // The large regular file must actually have been compressed.
    let stored: u64 = fs::read_dir(root.join("data"))
        .unwrap()
        .flat_map(|d| fs::read_dir(d.unwrap().path()).unwrap())
        .map(|f| f.unwrap().metadata().unwrap().len())
        .sum();
    assert!(stored < large.len() as u64);
    let mut core = Repo::new(key);
    let mut fetch = async |key: String| disk(root, &key);
    let ids = fs::read_dir(root.join("index"))
        .unwrap()
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .collect();
    run(core.load_index(ids, &mut fetch));
    let mut names = |s: &str| {
        run(core.list(&a, s, &mut fetch))
            .into_iter()
            .map(|n| n["name"].as_str().unwrap().to_owned())
            .collect::<Vec<_>>()
    };
    assert_eq!(names(""), ["a", "d"]);
    #[cfg(unix)]
    {
        assert_eq!(names("d"), ["b", "link"]);
        let link = &run(core.list(&a, "d", &mut fetch))[1];
        assert_eq!(link["type"], "symlink");
        assert_eq!(link["target"], "b");
    }
    #[cfg(not(unix))]
    assert_eq!(names("d"), ["b"]);
    assert_eq!(run(core.read(&a, "a", &mut fetch)), b"first");
    assert!(run(core.read(&a, "d/b", &mut fetch)) == large);
    packs(&core, root, &a, "a");
    packs(&core, root, &a, "d/b");
    let diff = run(core.diff(Some(&a), &b, &mut fetch));
    assert_eq!(diff.len(), 2);
    assert_eq!(
        (&diff[0]["path"], &diff[0]["kind"]),
        (&json!("a"), &json!("changed"))
    );
    assert_eq!(
        (&diff[1]["path"], &diff[1]["kind"]),
        (&json!("empty"), &json!("added"))
    );
    assert_eq!(run(core.read(&b, "a", &mut fetch)), b"second");
    assert!(run(core.read(&b, "empty", &mut fetch)).is_empty());
    let unchanged = run(core.edit(
        Some(&b),
        vec![change("d/absent", None)],
        "",
        122,
        &mut fetch,
    ));
    assert!(unchanged.packs.is_empty());
    let staged = run(core.edit(Some(&b), vec![change("a", None)], "", 123, &mut fetch));
    assert_eq!(staged.declared_bytes, large.len() as u64);
    save(root, &staged);
    run(core.load_index(staged.index, &mut fetch));
    assert!(run(core.read(&staged.snapshot, "d/b", &mut fetch)) == large);
    Repository::new(&RepositoryOptions::default().no_cache(true), &backend(root))
        .unwrap()
        .open(&Credentials::password(password))
        .unwrap()
        .check(CheckOptions::default().read_data(true))
        .unwrap()
        .is_ok()
        .unwrap();
    export_dir(root, &out.join("rustic-on"));
    fs::write(
        out.join("rustic-on.heads"),
        serde_json::to_vec(&vec![a, b]).unwrap(),
    )
    .unwrap();
}
#[test]
fn interop_export_rustic_repository_compression_off() {
    let Some(out) = interop() else { return };
    let dir = tempdir().unwrap();
    let root = dir.path();
    let password = "public-review-fixture-password".to_string();
    let repo = Repository::new(&RepositoryOptions::default().no_cache(true), &backend(root))
        .unwrap()
        .init(
            &Credentials::password(&password),
            &KeyOptions::default(),
            &ConfigOptions::default().set_compression(0),
        )
        .unwrap()
        .to_indexed_ids()
        .unwrap();
    let source = tempdir().unwrap();
    let path = source.path();
    fs::create_dir(path.join("d")).unwrap();
    fs::write(path.join("a"), b"first").unwrap();
    let large = vec![5u8; 9 * 1024 * 1024];
    fs::write(path.join("d/b"), &large).unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink("b", path.join("d/link")).unwrap();
    let backup = || {
        repo.backup(
            &BackupOptions::default().as_path(std::path::PathBuf::from("/volume")),
            &PathList::from_iter([path]),
            SnapshotFile::default(),
        )
        .unwrap()
    };
    let one = backup();
    assert_eq!(serde_json::to_value(one.paths).unwrap(), json!(["/volume"]));
    fs::write(path.join("a"), b"second").unwrap();
    fs::write(path.join("empty"), []).unwrap();
    let two = backup();
    let a = one.id.to_hex().as_str().to_owned();
    let b = two.id.to_hex().as_str().to_owned();
    let key_file = fs::read_dir(root.join("keys"))
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path();
    let bytes = fs::read(key_file).unwrap();
    let params: Kdf = serde_json::from_slice(&bytes).unwrap();
    assert_eq!((params.n, params.r, params.p), (1 << 17, 8, 1));
    let key = Key::open(
        &fs::read(root.join("config")).unwrap(),
        &bytes,
        password.as_bytes(),
    )
    .unwrap();
    // The large regular file must actually have been compressed.
    let stored: u64 = fs::read_dir(root.join("data"))
        .unwrap()
        .flat_map(|d| fs::read_dir(d.unwrap().path()).unwrap())
        .map(|f| f.unwrap().metadata().unwrap().len())
        .sum();
    assert!(stored >= large.len() as u64);
    let mut core = Repo::new(key);
    let mut fetch = async |key: String| disk(root, &key);
    let ids = fs::read_dir(root.join("index"))
        .unwrap()
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .collect();
    run(core.load_index(ids, &mut fetch));
    let mut names = |s: &str| {
        run(core.list(&a, s, &mut fetch))
            .into_iter()
            .map(|n| n["name"].as_str().unwrap().to_owned())
            .collect::<Vec<_>>()
    };
    assert_eq!(names(""), ["a", "d"]);
    #[cfg(unix)]
    {
        assert_eq!(names("d"), ["b", "link"]);
        let link = &run(core.list(&a, "d", &mut fetch))[1];
        assert_eq!(link["type"], "symlink");
        assert_eq!(link["target"], "b");
    }
    #[cfg(not(unix))]
    assert_eq!(names("d"), ["b"]);
    assert_eq!(run(core.read(&a, "a", &mut fetch)), b"first");
    assert!(run(core.read(&a, "d/b", &mut fetch)) == large);
    packs(&core, root, &a, "a");
    packs(&core, root, &a, "d/b");
    let diff = run(core.diff(Some(&a), &b, &mut fetch));
    assert_eq!(diff.len(), 2);
    assert_eq!(
        (&diff[0]["path"], &diff[0]["kind"]),
        (&json!("a"), &json!("changed"))
    );
    assert_eq!(
        (&diff[1]["path"], &diff[1]["kind"]),
        (&json!("empty"), &json!("added"))
    );
    assert_eq!(run(core.read(&b, "a", &mut fetch)), b"second");
    assert!(run(core.read(&b, "empty", &mut fetch)).is_empty());
    let unchanged = run(core.edit(
        Some(&b),
        vec![change("d/absent", None)],
        "",
        122,
        &mut fetch,
    ));
    assert!(unchanged.packs.is_empty());
    let staged = run(core.edit(Some(&b), vec![change("a", None)], "", 123, &mut fetch));
    assert_eq!(staged.declared_bytes, large.len() as u64);
    save(root, &staged);
    run(core.load_index(staged.index, &mut fetch));
    assert!(run(core.read(&staged.snapshot, "d/b", &mut fetch)) == large);
    Repository::new(&RepositoryOptions::default().no_cache(true), &backend(root))
        .unwrap()
        .open(&Credentials::password(password))
        .unwrap()
        .check(CheckOptions::default().read_data(true))
        .unwrap()
        .is_ok()
        .unwrap();
    export_dir(root, &out.join("rustic-off"));
    fs::write(
        out.join("rustic-off.heads"),
        serde_json::to_vec(&vec![a, b]).unwrap(),
    )
    .unwrap();
}

// sagebrush#13615: a file replaces a directory that this batch's deletes emptied, nested ones included (d/e/a deleted,
// then d written: d holds only e, itself emptied), in either order; rustic restores d as that file.
#[test]
fn emptied_nested_directory_becomes_a_file() {
    for order in [false, true] {
        let dir = tempdir().unwrap();
        let root = dir.path();
        let password = "nested-emptied".to_string();
        let (key, config) = Key::create().unwrap();
        let file = key
            .wrap(
                password.as_bytes(),
                Kdf {
                    n: 1 << 17,
                    r: 8,
                    p: 1,
                },
            )
            .unwrap();
        fs::write(root.join("config"), &config).unwrap();
        fs::create_dir(root.join("keys")).unwrap();
        fs::write(root.join("keys").join(hash(&file)), &file).unwrap();
        let mut core = Repo::new(Key::open(&config, &file, password.as_bytes()).unwrap());
        let mut fetch = async |key: String| disk(root, &key);
        let first = run(core.edit(
            None,
            vec![
                change("d/e/a", Some(b"a".to_vec())),
                change("keep", Some(b"k".to_vec())),
            ],
            "",
            1,
            &mut fetch,
        ));
        save(root, &first);
        run(core.load_index(first.index.clone(), &mut fetch));
        let mut batch = vec![
            change("d", Some(b"now a file".to_vec())),
            change("d/e/a", None),
        ];
        if order {
            batch.reverse();
        }
        let second = run(core.edit(Some(&first.snapshot), batch, "", 2, &mut fetch));
        save(root, &second);
        let repo = Repository::new(&RepositoryOptions::default().no_cache(true), &backend(root))
            .unwrap()
            .open(&Credentials::password(password))
            .unwrap();
        repo.check(CheckOptions::default().read_data(true))
            .unwrap()
            .is_ok()
            .unwrap();
        let indexed = repo.to_indexed().unwrap();
        let node = indexed
            .node_from_snapshot_path(&second.snapshot, |_| true)
            .unwrap();
        let ls = indexed.ls(&node, &LsOptions::default()).unwrap();
        let restore = tempdir().unwrap();
        let dest = LocalDestination::new(restore.path().to_str().unwrap(), true, false).unwrap();
        let opts = RestoreOptions::default();
        let plan = indexed
            .prepare_restore(&opts, ls.clone(), &dest, false)
            .unwrap();
        indexed.restore(plan, &opts, ls, &dest).unwrap();
        let got = files(&restore.path().join("volume"));
        assert_eq!(
            got.keys().collect::<Vec<_>>(),
            vec!["d", "keep"],
            "order {order}"
        );
        assert_eq!(got["d"], b"now a file", "order {order}");
    }
}

// ... but never a directory still holding something this batch didn't empty: base d/e/a and d/f/x, deleting d/e/a and
// writing d is refused, since d/f (not loaded, untouched) still holds x.
#[test]
fn directory_with_untouched_contents_never_becomes_a_file() {
    let (key, config) = Key::create().unwrap();
    let file = key
        .wrap(
            b"untouched",
            Kdf {
                n: 1 << 17,
                r: 8,
                p: 1,
            },
        )
        .unwrap();
    let mut core = Repo::new(Key::open(&config, &file, b"untouched").unwrap());
    let dir = tempdir().unwrap();
    let root = dir.path();
    let mut fetch = async |key: String| disk(root, &key);
    let first = run(core.edit(
        None,
        vec![
            change("d/e/a", Some(b"a".to_vec())),
            change("d/f/x", Some(b"x".to_vec())),
        ],
        "",
        1,
        &mut fetch,
    ));
    save(root, &first);
    run(core.load_index(first.index.clone(), &mut fetch));
    for batch in [
        vec![change("d/e/a", None), change("d", Some(b"file".to_vec()))],
        vec![change("d", Some(b"file".to_vec())), change("d/e/a", None)],
    ] {
        let refused = std::pin::pin!(core.edit(Some(&first.snapshot), batch, "", 2, &mut fetch))
            .poll(&mut Context::from_waker(Waker::noop()));
        assert!(
            matches!(refused, Poll::Ready(Err(Error::Unsupported))),
            "a directory with untouched contents was replaced"
        );
    }
    assert_eq!(run(core.read(&first.snapshot, "d/f/x", &mut fetch)), b"x");
}

// sagebrush#13606: a file rustic stored under its own content-defined chunks, rewritten by the core with the same
// bytes, mode and mtime under fixed 1 MiB chunks, is no change in diff; one byte different still is.
#[test]
fn same_bytes_under_other_chunk_boundaries_is_no_change() {
    let dir = tempdir().unwrap();
    let root = dir.path();
    let password = "chunk-boundaries".to_string();
    let repo = Repository::new(&RepositoryOptions::default().no_cache(true), &backend(root))
        .unwrap()
        .init(
            &Credentials::password(&password),
            &KeyOptions::default(),
            &ConfigOptions::default(),
        )
        .unwrap()
        .to_indexed_ids()
        .unwrap();
    let source = tempdir().unwrap();
    let data = pattern(5 * (1 << 20) + 12345, 99);
    fs::create_dir(source.path().join("d")).unwrap();
    fs::write(source.path().join("d/b"), &data).unwrap();
    let snap = repo
        .backup(
            &BackupOptions::default().as_path(std::path::PathBuf::from("/volume")),
            &PathList::from_iter([source.path()]),
            SnapshotFile::default(),
        )
        .unwrap();
    let id = snap.id.to_hex().as_str().to_owned();
    let key_file = fs::read_dir(root.join("keys"))
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path();
    let key = Key::open(
        &fs::read(root.join("config")).unwrap(),
        &fs::read(key_file).unwrap(),
        password.as_bytes(),
    )
    .unwrap();
    let mut core = Repo::new(key);
    let mut fetch = async |key: String| disk(root, &key);
    let ids = fs::read_dir(root.join("index"))
        .unwrap()
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .collect();
    run(core.load_index(ids, &mut fetch));
    let listed = run(core.list(&id, "d", &mut fetch));
    let node = listed.iter().find(|n| n["name"] == "b").unwrap();
    let (mode, mtime_ms) = (
        node["mode"].as_u64().unwrap() as u32,
        node["mtime_ms"].as_i64().unwrap(),
    );
    let rewrite = |bytes: Vec<u8>| Change {
        path: "d/b".into(),
        bytes: Some(bytes),
        mtime_ms,
        mode: Some(mode),
        from: None,
        of: None,
        pieces: None,
        link: None,
        dir: None,
        mark: None,
        folder: None,
    };
    let same = run(core.edit(Some(&id), vec![rewrite(data.clone())], "", 1, &mut fetch));
    save(root, &same);
    run(core.load_index(same.index.clone(), &mut fetch));
    assert_eq!(run(core.read(&same.snapshot, "d/b", &mut fetch)), data);
    assert!(
        run(core.diff(Some(&id), &same.snapshot, &mut fetch)).is_empty(),
        "identical bytes under other chunks read as changed"
    );
    let mut other = data.clone();
    other[3 << 20] ^= 1;
    let changed = run(core.edit(Some(&id), vec![rewrite(other)], "", 2, &mut fetch));
    save(root, &changed);
    run(core.load_index(changed.index.clone(), &mut fetch));
    let rows = run(core.diff(Some(&id), &changed.snapshot, &mut fetch));
    assert_eq!(rows.len(), 1);
    assert_eq!(
        (rows[0]["path"].as_str(), rows[0]["kind"].as_str()),
        (Some("d/b"), Some("changed"))
    );
}

fn fresh_core(password: &[u8]) -> (Repo, Vec<u8>, Vec<u8>) {
    let (key, config) = Key::create().unwrap();
    let file = key
        .wrap(
            password,
            Kdf {
                n: 1 << 17,
                r: 8,
                p: 1,
            },
        )
        .unwrap();
    (
        Repo::new(Key::open(&config, &file, password).unwrap()),
        config,
        file,
    )
}

// `from`: a path takes the contents, time and mode of a file of the base, none of its data fetched. A folder moved whole,
// two names swapped, a file that moves where a folder was and one copied; what isn't a file there is refused. Each result
// is checked and read back by rustic.
#[test]
fn from_moves_without_the_contents() {
    let password = b"from";
    let (mut core, config, file) = fresh_core(password);
    let dir = tempdir().unwrap();
    let root = dir.path();
    fs::write(root.join("config"), config).unwrap();
    fs::create_dir(root.join("keys")).unwrap();
    fs::write(root.join("keys").join(hash(&file)), file).unwrap();
    let mut asked = Vec::new();
    let mut fetch = async |key: String| {
        asked.push(key.clone());
        disk(root, &key)
    };
    let moved = |path: &str, from: &str| Change {
        path: path.into(),
        mtime_ms: 7,
        mode: None,
        from: Some(from.into()),
        of: None,
        pieces: None,
        link: None,
        dir: None,
        mark: None,
        folder: None,
        bytes: None,
    };
    let big = pattern(3 << 20, 5);
    let first = run(core.edit(
        None,
        vec![
            change("a", Some(b"a".to_vec())),
            change("b", Some(b"bee".to_vec())),
            change("old/big", Some(big.clone())),
            change("old/in/deep", Some(b"deep".to_vec())),
            change("was/x", Some(b"x".to_vec())),
        ],
        "",
        1,
        &mut fetch,
    ));
    save(root, &first);
    run(core.load_index(first.index.clone(), &mut fetch));
    let second = run(core.edit(
        Some(&first.snapshot),
        vec![
            moved("a", "b"),
            moved("b", "a"),
            moved("new\"/big", "old/big"),
            moved("new\"/copy", "old/big"),
            moved("new\"/in/deep", "old/in/deep"),
            change("old/big", None),
            change("old/in/deep", None),
            change("was/x", None),
            moved("was", "was/x"),
        ],
        "",
        2,
        &mut fetch,
    ));
    let data = &first.objects[0].key;
    assert!(
        data.starts_with("data/") && !asked.contains(data),
        "contents were fetched"
    );
    assert_eq!(second.packs.len(), 1, "only trees are written");
    save(root, &second);
    let repo = Repository::new(&RepositoryOptions::default().no_cache(true), &backend(root))
        .unwrap()
        .open(&Credentials::password("from"))
        .unwrap();
    repo.check(CheckOptions::default().read_data(true))
        .unwrap()
        .is_ok()
        .unwrap();
    let repo = repo.to_indexed().unwrap();
    let out = tempdir().unwrap();
    let node = repo
        .node_from_snapshot_path(&second.snapshot, |_| true)
        .unwrap();
    let ls = repo.ls(&node, &LsOptions::default()).unwrap();
    let dest = LocalDestination::new(out.path().to_str().unwrap(), true, false).unwrap();
    let opts = RestoreOptions::default();
    let plan = repo
        .prepare_restore(&opts, ls.clone(), &dest, false)
        .unwrap();
    repo.restore(plan, &opts, ls, &dest).unwrap();
    let mut fetch = async |key: String| disk(root, &key);
    run(core.load_index(second.index.clone(), &mut fetch));
    for (path, want) in [
        ("a", b"bee".to_vec()),
        ("b", b"a".to_vec()),
        ("new\"/big", big.clone()),
        ("new\"/copy", big),
        ("new\"/in/deep", b"deep".to_vec()),
        ("was", b"x".to_vec()),
    ] {
        assert!(
            run(core.read(&second.snapshot, path, &mut fetch)) == want,
            "{path}"
        );
        assert!(
            fs::read(out.path().join("volume").join(path)).unwrap() == want,
            "{path} by rustic"
        );
    }
    for row in run(core.list(&second.snapshot, "", &mut fetch)) {
        assert_ne!(row["name"], "old");
        if row["type"] == "file" {
            assert_eq!(
                (&row["mode"], &row["mtime_ms"]),
                (&json!(0o640), &json!(1234567890123i64))
            );
        }
    }
    // (a file of an earlier snapshot, gone since)
    let back = Change {
        of: Some(first.snapshot.clone()),
        ..moved("back", "old/big")
    };
    let third = run(core.edit(Some(&second.snapshot), vec![back], "", 3, &mut fetch));
    save(root, &third);
    run(core.load_index(third.index.clone(), &mut fetch));
    assert!(run(core.read(&third.snapshot, "back", &mut fetch)) == pattern(3 << 20, 5));
    // (no such snapshot; and one whose packs only its own index names, which isn't loaded: refused before anything is
    // staged, and taken once that one is loaded too)
    let old = || Change {
        of: Some(first.snapshot.clone()),
        ..moved("c", "old/big")
    };
    let own: Vec<String> = third
        .index
        .iter()
        .filter(|i| !first.index.contains(i))
        .cloned()
        .collect();
    assert!(own.len() < third.index.len());
    run(core.load_index(own, &mut fetch));
    for nowhere in [
        Change {
            of: Some("0".repeat(64)),
            ..moved("c", "a")
        },
        Change {
            of: Some("missing".into()),
            ..moved("c", "a")
        },
        old(),
    ] {
        let refused =
            std::pin::pin!(core.edit(Some(&third.snapshot), vec![nowhere], "", 3, &mut fetch))
                .poll(&mut Context::from_waker(Waker::noop()));
        assert!(matches!(refused, Poll::Ready(Err(Error::MissingBlob))));
    }
    run(core.load_index(third.index.clone(), &mut fetch));
    let fourth = run(core.edit(Some(&third.snapshot), vec![old()], "", 3, &mut fetch));
    save(root, &fourth);
    run(core.load_index(fourth.index.clone(), &mut fetch));
    assert!(run(core.read(&fourth.snapshot, "c", &mut fetch)) == pattern(3 << 20, 5));
    // (its folder can be read, and only an index file that isn't loaded names its contents)
    let own: Vec<String> = fourth
        .index
        .iter()
        .filter(|i| !third.index.contains(i))
        .cloned()
        .collect();
    run(core.load_index(own, &mut fetch));
    let refused = std::pin::pin!(core.edit(
        Some(&fourth.snapshot),
        vec![moved("d", "c")],
        "",
        4,
        &mut fetch
    ))
    .poll(&mut Context::from_waker(Waker::noop()));
    assert!(matches!(refused, Poll::Ready(Err(Error::MissingBlob))));
    run(core.load_index(fourth.index.clone(), &mut fetch));
    run(core.edit(
        Some(&fourth.snapshot),
        vec![moved("d", "c")],
        "",
        4,
        &mut fetch,
    ));
    let both = Change {
        bytes: Some(vec![]),
        ..moved("c", "a")
    };
    for (base, bad) in [
        (Some(second.snapshot.as_str()), moved("c", "missing")),
        (Some(second.snapshot.as_str()), moved("c", "new\"")),
        (
            Some(second.snapshot.as_str()),
            moved("c", "new\"/in/deep/er"),
        ),
        (Some(second.snapshot.as_str()), moved("c", "../a")),
        (Some(second.snapshot.as_str()), both),
        (None, moved("c", "a")),
    ] {
        let refused = std::pin::pin!(core.edit(base, vec![bad], "", 3, &mut fetch))
            .poll(&mut Context::from_waker(Waker::noop()));
        assert!(matches!(refused, Poll::Ready(Err(Error::Unsupported))));
    }
}

// A replacement 65,536 directories deep (the folder-replace check walks the whole emptied subtree): no stack
// overflow and no trap, the file replaces the chain, and the core keeps answering afterwards.
#[test]
fn deep_emptied_chain_replaced_without_overflow() {
    std::thread::Builder::new()
        .stack_size(1 << 20)
        .spawn(|| {
            let (mut core, _, _) = fresh_core(b"deep");
            let dir = tempdir().unwrap();
            let root = dir.path();
            let mut fetch = async |key: String| disk(root, &key);
            let deep = format!("{}a", "d/".repeat(65536));
            let first = run(core.edit(None, vec![change(&deep, Some(vec![1]))], "", 1, &mut fetch));
            save(root, &first);
            run(core.load_index(first.index.clone(), &mut fetch));
            let second = run(core.edit(
                Some(&first.snapshot),
                vec![change(&deep, None), change("d", Some(vec![2]))],
                "",
                2,
                &mut fetch,
            ));
            save(root, &second);
            run(core.load_index(second.index.clone(), &mut fetch));
            assert_eq!(run(core.read(&second.snapshot, "d", &mut fetch)), vec![2]);
            assert_eq!(run(core.read(&first.snapshot, &deep, &mut fetch)), vec![1]);
        })
        .unwrap()
        .join()
        .unwrap();
}

// A delete of a path that isn't there removes nothing, so it never makes an untouched directory replaceable:
// rustic-made empty directories d/e and z, with d/f beside e.  Writing d after deleting d/e/absent is refused, also
// with d/f really deleted in the same batch; writing z after deleting z/e/absent is refused.  Nothing is lost.
#[test]
fn missing_delete_never_widens_a_replacement() {
    let dir = tempdir().unwrap();
    let root = dir.path();
    let password = "missing-delete".to_string();
    let repo = Repository::new(&RepositoryOptions::default().no_cache(true), &backend(root))
        .unwrap()
        .init(
            &Credentials::password(&password),
            &KeyOptions::default(),
            &ConfigOptions::default(),
        )
        .unwrap()
        .to_indexed_ids()
        .unwrap();
    let source = tempdir().unwrap();
    fs::create_dir_all(source.path().join("d/e")).unwrap();
    fs::write(source.path().join("d/f"), b"f").unwrap();
    fs::create_dir(source.path().join("z")).unwrap();
    let snap = repo
        .backup(
            &BackupOptions::default().as_path(std::path::PathBuf::from("/volume")),
            &PathList::from_iter([source.path()]),
            SnapshotFile::default(),
        )
        .unwrap();
    let id = snap.id.to_hex().as_str().to_owned();
    let key_file = fs::read_dir(root.join("keys"))
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path();
    let key = Key::open(
        &fs::read(root.join("config")).unwrap(),
        &fs::read(key_file).unwrap(),
        password.as_bytes(),
    )
    .unwrap();
    let mut core = Repo::new(key);
    let mut fetch = async |key: String| disk(root, &key);
    let ids = fs::read_dir(root.join("index"))
        .unwrap()
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .collect();
    run(core.load_index(ids, &mut fetch));
    for batch in [
        vec![change("d/e/absent", None), change("d", Some(vec![2]))],
        vec![change("d", Some(vec![2])), change("d/e/absent", None)],
        vec![
            change("d/f", None),
            change("d/e/absent", None),
            change("d", Some(vec![2])),
        ],
        vec![change("z/e/absent", None), change("z", Some(vec![2]))],
        vec![change("z", Some(vec![2]))],
    ] {
        let what = format!(
            "{:?}",
            batch.iter().map(|c| c.path.clone()).collect::<Vec<_>>()
        );
        let refused = std::pin::pin!(core.edit(Some(&id), batch, "", 2, &mut fetch))
            .poll(&mut Context::from_waker(Waker::noop()));
        assert!(
            matches!(refused, Poll::Ready(Err(Error::Unsupported))),
            "an untouched directory was replaced: {what}"
        );
    }
    assert_eq!(run(core.read(&id, "d/f", &mut fetch)), b"f");
    let listed = run(core.list(&id, "d", &mut fetch));
    assert!(
        listed
            .iter()
            .any(|n| n["name"] == "e" && n["type"] == "dir")
    );
}

// Of a large pack only what is asked for is fetched, and it is believed no more than a whole one.
#[test]
fn ranges_of_a_large_pack() {
    let dir = tempdir().unwrap();
    let root = dir.path();
    let (key, config) = Key::create().unwrap();
    let file = key
        .wrap(
            b"ranges",
            Kdf {
                n: 1 << 17,
                r: 8,
                p: 1,
            },
        )
        .unwrap();
    let mut core = Repo::new(Key::open(&config, &file, b"ranges").unwrap());
    let log = RefCell::new(Vec::<(String, usize)>::new());
    // (what is made of an answer to a range)
    let spoil = Cell::new(None::<fn(Vec<u8>) -> Vec<u8>>);
    let mut fetch = async |key: String| {
        let mut bytes = disk(root, &key)?;
        log.borrow_mut().push((key.clone(), bytes.len()));
        if let (Some(f), true) = (spoil.get(), key.contains('#')) {
            bytes = f(bytes);
        }
        Ok(bytes)
    };
    let mut files = vec![
        ("little", pattern(4000, 21)),
        ("middle", pattern(1 << 20, 22)),
        ("big", pattern(9 << 20, 23)),
        ("last", pattern(5, 24)),
    ];
    // (folders enough for a pack of trees that is large too)
    let names: Vec<_> = (0..40)
        .map(|i| format!("d{i}/{}", "n".repeat(200)))
        .collect();
    let many: Vec<_> = (0..40 * 60)
        .map(|i| (format!("{}{i}", names[i % 40]), pattern(3, 100 + i as u32)))
        .collect();
    files.extend(many.iter().map(|(p, b)| (p.as_str(), b.clone())));
    let changes = files
        .iter()
        .map(|(p, b)| change(p, Some(b.clone())))
        .collect();
    let staged = run(core.edit(None, changes, "", 1, &mut fetch));
    save(root, &staged);
    run(core.load_index(staged.index.clone(), &mut fetch));
    let head = staged.snapshot.as_str();
    let packs: BTreeMap<_, _> = staged
        .objects
        .iter()
        .filter(|o| o.key.starts_with("data/"))
        .map(|o| (o.key.clone(), o.bytes.len()))
        .collect();
    assert!(packs.values().any(|n| *n > 9 << 20));
    let data = |log: &RefCell<Vec<(String, usize)>>| -> Vec<(String, usize)> {
        log.take()
            .into_iter()
            .filter(|(k, _)| k.starts_with("data/"))
            .collect()
    };
    data(&log);
    for (path, bytes) in &files[..4] {
        assert!(run(core.read(head, path, &mut fetch)) == *bytes);
        let got = data(&log);
        assert!(
            got.iter().map(|(_, n)| n).sum::<usize>() < bytes.len() + bytes.len() / 100 + 300_000,
            "{path}: {got:?}"
        );
        // (a file's parts beside each other in one answer)
        assert!(got.len() <= 3, "{path}: {got:?}");
    }
    // (nor is one of its parts that comes again asked for again)
    let (a, b, c) = (
        pattern(1 << 20, 31),
        pattern(1 << 20, 32),
        pattern(1 << 20, 33),
    );
    let turns = [&a[..], &c, &a, &c, &a, &c, &a, &c].concat();
    let staged = run(core.edit(
        Some(head),
        vec![
            change("abc", Some([&a[..], &b, &c].concat())),
            change("turns", Some(turns.clone())),
        ],
        "",
        2,
        &mut fetch,
    ));
    save(root, &staged);
    run(core.load_index(staged.index.clone(), &mut fetch));
    data(&log);
    assert!(run(core.read(&staged.snapshot, "turns", &mut fetch)) == turns);
    let got = data(&log);
    assert!(
        got.iter().filter(|(_, n)| *n >= 1 << 20).count() == 2,
        "{got:?}"
    );
    // (a list read whole doesn't ask for each folder's by itself)
    assert_eq!(run(core.diff(None, head, &mut fetch)).len(), files.len());
    let got = data(&log);
    assert!(got.len() < 20, "{} answers", got.len());
    // (an answer that is short, longer, changed, or of another place)
    let bad: [fn(Vec<u8>) -> Vec<u8>; 4] = [
        |mut b| {
            b.pop();
            b
        },
        |mut b| {
            b.push(0);
            b
        },
        |mut b| {
            let n = b.len() / 2;
            b[n] ^= 1;
            b
        },
        |mut b| {
            b.rotate_left(1);
            b
        },
    ];
    for f in bad {
        spoil.set(Some(f));
        for path in ["little", "big"] {
            let mut read = std::pin::pin!(core.read(head, path, &mut fetch));
            let Poll::Ready(r) = read.as_mut().poll(&mut Context::from_waker(Waker::noop())) else {
                panic!("pending disk fetch")
            };
            assert_eq!(r.err(), Some(Error::CorruptBlob));
        }
    }
    spoil.set(None);
    assert!(run(core.read(head, "little", &mut fetch)) == files[0].1);
}

// A folder's list is read once for all the files read of it in turn, and never stands in for another folder's, or for the
// same one's in another version.
#[test]
fn a_folder_is_read_once_for_its_files() {
    let dir = tempdir().unwrap();
    let root = dir.path();
    let (mut core, _, _) = fresh_core(b"beside");
    let asked = Cell::new(0);
    let mut fetch = async |key: String| {
        asked.set(asked.get() + disk(root, &key)?.len());
        disk(root, &key)
    };
    let names = |at: &str| -> Vec<String> { (0..1500).map(|i| format!("{at}/f{i}")).collect() };
    // (each a file of 300 bytes: the packs they're in are large enough that only the parts asked for are fetched)
    let write = |at: &str, seed: u32| -> Vec<Change> {
        let of = |(i, p): (usize, &String)| change(p, Some(pattern(300, seed + i as u32)));
        names(at).iter().enumerate().map(of).collect()
    };
    let first = run(core.edit(None, write("a/b", 0), "", 1, &mut fetch));
    save(root, &first);
    let changes = write("a/b", 5000)
        .into_iter()
        .chain(write("c", 9000))
        .collect();
    let second = run(core.edit(Some(&first.snapshot), changes, "", 2, &mut fetch));
    save(root, &second);
    run(core.load_index(second.index.clone(), &mut fetch));
    let (one, two) = (first.snapshot.as_str(), second.snapshot.as_str());
    // (a list of 1,500 files is some 250 kB)
    asked.set(0);
    for (i, p) in names("a/b").iter().enumerate() {
        assert!(run(core.read(one, p, &mut fetch)) == pattern(300, i as u32));
    }
    assert!(asked.get() < 1_500_000, "{} bytes", asked.get());
    asked.set(0);
    for (i, p) in names("a/b").iter().enumerate() {
        assert!(run(core.holds(
            two,
            p,
            &pattern(300, 5000 + i as u32),
            &mut fetch
        )));
        assert!(!run(core.holds(
            two,
            p,
            &pattern(300, i as u32),
            &mut fetch
        )));
    }
    assert!(asked.get() < 1_000_000, "{} bytes", asked.get());
    // (by turns: another version, another folder, one that isn't there, and a file in a folder's place)
    for i in 0..3 {
        let (p, c) = (format!("a/b/f{i}"), format!("c/f{i}"));
        assert!(run(core.read(one, &p, &mut fetch)) == pattern(300, i));
        assert!(run(core.read(two, &p, &mut fetch)) == pattern(300, 5000 + i));
        assert!(run(core.read(two, &c, &mut fetch)) == pattern(300, 9000 + i));
        assert!(!run(core.holds(
            one,
            &c,
            &pattern(300, 9000 + i),
            &mut fetch
        )));
        assert!(!run(core.holds(one, &format!("{p}/x"), &[], &mut fetch)));
        assert!(run(core.holds(one, &p, &pattern(300, i), &mut fetch)));
    }
}

// Small files share a pack that's fetched whole: once for all that are read in turn. And what's kept between reads leaves a
// repository one that another thread may have.
#[test]
fn a_small_pack_is_read_once_for_its_files() {
    fn anywhere<T: Send + Sync>() {}
    anywhere::<sagebrush_cloud_core::Repo>();
    let dir = tempdir().unwrap();
    let root = dir.path();
    let (mut core, _, _) = fresh_core(b"small");
    let asked = Cell::new(0);
    let mut fetch = async |key: String| {
        asked.set(asked.get() + disk(root, &key)?.len());
        disk(root, &key)
    };
    let mut per = Vec::new();
    for n in [100, 1000] {
        let of = |i: u32| change(&format!("d/f{i}"), Some(pattern(150, n + i)));
        let one = run(core.edit(None, (0..n).map(of).collect(), "", 1, &mut fetch));
        save(root, &one);
        run(core.load_index(one.index.clone(), &mut fetch));
        asked.set(0);
        for i in 0..n {
            let p = format!("d/f{i}");
            assert!(run(core.read(&one.snapshot, &p, &mut fetch)) == pattern(150, n + i));
        }
        per.push(asked.get() / n as usize);
    }
    assert!(per[1] < per[0] + 500, "{per:?} bytes for each");
}

// Many index files made one: rustic finds the repository whole by that one alone, and every version reads as before.
#[test]
fn many_index_files_made_one() {
    let (mut core, config, file) = fresh_core(b"merge");
    let dir = tempdir().unwrap();
    let root = dir.path();
    fs::write(root.join("config"), &config).unwrap();
    fs::create_dir(root.join("keys")).unwrap();
    fs::write(root.join("keys").join(hash(&file)), &file).unwrap();
    let mut fetch = async |key: String| fs::read(root.join(key)).map_err(|_| Error::MissingBlob);
    let mut heads: Vec<(String, u32)> = Vec::new();
    let mut index = Vec::new();
    for i in 0..12u32 {
        let base = heads.last().map(|h| h.0.clone());
        let staged = run(core.edit(
            base.as_deref(),
            vec![
                change(&format!("d{}/f{i}", i % 3), Some(pattern(5000, i))),
                change("same", Some(pattern(3000, i))),
            ],
            "",
            i64::from(i) + 1,
            &mut fetch,
        ));
        save(root, &staged);
        index = staged.index;
        heads.push((staged.snapshot, i));
    }
    assert_eq!(index.len(), 12);
    let (old, kept) = index.split_at(9);
    // (one of them twice: a pack is listed once)
    let twice: Vec<_> = old.iter().chain(&old[..1]).cloned().collect();
    let one = run(core.merge_index(&twice, &mut fetch));
    let again = run(core.merge_index(old, &mut fetch));
    assert_eq!(one.len(), again.len());
    let bad = std::pin::pin!(core.merge_index(&["0".repeat(64)], &mut fetch))
        .poll(&mut Context::from_waker(Waker::noop()));
    assert!(matches!(bad, Poll::Ready(Err(Error::MissingBlob))));
    fs::write(root.join("index").join(hash(&one)), &one).unwrap();
    for id in old {
        fs::remove_file(root.join("index").join(id)).unwrap();
    }
    let mut ids = kept.to_vec();
    ids.push(hash(&one));
    run(core.load_index(ids.clone(), &mut fetch));
    for (id, i) in &heads {
        assert!(run(core.read(id, "same", &mut fetch)) == pattern(3000, *i));
        assert!(run(core.read(id, &format!("d{}/f{i}", i % 3), &mut fetch)) == pattern(5000, *i));
    }
    // (and what is written next goes on from it)
    let next = run(core.edit(
        Some(&heads[11].0),
        vec![change("next", Some(pattern(5000, 3)))],
        "",
        99,
        &mut fetch,
    ));
    assert_eq!(next.index[..4], ids[..]);
    save(root, &next);
    let repo = Repository::new(&RepositoryOptions::default().no_cache(true), &backend(root))
        .unwrap()
        .open(&Credentials::password("merge"))
        .unwrap();
    repo.check(CheckOptions::default().read_data(true))
        .unwrap()
        .is_ok()
        .unwrap();
}

// The packs of every file of a folder are told from one reading of its list, and by turns with another folder's or another
// version's they are each one's own.
#[test]
fn the_packs_of_a_folders_files_are_told_from_one_reading() {
    let dir = tempdir().unwrap();
    let root = dir.path();
    let (mut core, _, _) = fresh_core(b"packs");
    let asked = Cell::new(0);
    let mut fetch = async |key: String| {
        asked.set(asked.get() + 1);
        disk(root, &key)
    };
    let write = |at: &str, seed: u32| -> Vec<Change> {
        let of = |i: u32| change(&format!("{at}/f{i}"), Some(pattern(300, seed + i)));
        (0..1500).map(of).collect()
    };
    let first = run(core.edit(None, write("a/b", 0), "", 1, &mut fetch));
    save(root, &first);
    let changes = write("a/b", 5000)
        .into_iter()
        .chain(write("c", 9000))
        .collect();
    let second = run(core.edit(Some(&first.snapshot), changes, "", 2, &mut fetch));
    save(root, &second);
    run(core.load_index(second.index.clone(), &mut fetch));
    let (one, two) = (first.snapshot.as_str(), second.snapshot.as_str());
    let whole: Vec<_> = (0..1500)
        .map(|i| run(core.packs(two, &format!("a/b/f{i}"), &mut fetch)).unwrap())
        .collect();
    assert!(asked.get() < 40, "{} parts", asked.get());
    for i in [0, 7, 1499] {
        let p = format!("a/b/f{i}");
        // (another folder's read in between: nothing of this one's is kept)
        assert_eq!(run(core.packs(two, "c/none", &mut fetch)), None);
        assert_eq!(
            run(core.packs(two, &p, &mut fetch)).as_ref(),
            Some(&whole[i])
        );
        assert_ne!(
            run(core.packs(one, &p, &mut fetch)).as_ref(),
            Some(&whole[i])
        );
        assert_eq!(run(core.packs(one, &format!("c/f{i}"), &mut fetch)), None);
        assert_eq!(run(core.packs(two, &format!("{p}/x"), &mut fetch)), None);
    }
}

/// A file stored in parts, over several steps, is a file like any other to restic's readers.
#[test]
fn rustic_restores_a_file_stored_in_parts() {
    let (mut core, config, file) = fresh_core(b"parts");
    let dir = tempdir().unwrap();
    let root = dir.path();
    fs::write(root.join("config"), config).unwrap();
    fs::create_dir(root.join("keys")).unwrap();
    fs::write(root.join("keys").join(hash(&file)), file).unwrap();
    let mut fetch = async |key: String| disk(root, &key);
    let large = pattern(70 * (1 << 20) + 3, 21);
    let (mut ids, mut index) = (Vec::new(), Vec::new());
    for part in large.chunks(16 << 20) {
        let added = core.add(part).unwrap();
        ids.extend(added.ids);
        save(
            root,
            &Staged {
                objects: added.objects,
                ..Staged::default()
            },
        );
        let step = core.step(&index).unwrap();
        save(root, &step);
        index = step.index;
    }
    let size = large.len() as u64;
    let staged = run(core.edit(
        None,
        vec![Change {
            pieces: Some(Pieces { ids, size }),
            ..change("d/large", None)
        }],
        "",
        1,
        &mut fetch,
    ));
    save(root, &staged);
    let repo = Repository::new(&RepositoryOptions::default().no_cache(true), &backend(root))
        .unwrap()
        .open(&Credentials::password("parts"))
        .unwrap();
    repo.check(CheckOptions::default().read_data(true))
        .unwrap()
        .is_ok()
        .unwrap();
    let repo = repo.to_indexed().unwrap();
    let out = tempdir().unwrap();
    let node = repo
        .node_from_snapshot_path(&staged.snapshot, |_| true)
        .unwrap();
    let ls = repo.ls(&node, &LsOptions::default()).unwrap();
    let dest = LocalDestination::new(out.path().to_str().unwrap(), true, false).unwrap();
    let opts = RestoreOptions::default();
    let plan = repo
        .prepare_restore(&opts, ls.clone(), &dest, false)
        .unwrap();
    repo.restore(plan, &opts, ls, &dest).unwrap();
    let back = files(&out.path().join("volume"));
    assert!(back.len() == 1 && back["d/large"] == large);
}

fn folder(path: &str, there: bool) -> Change {
    Change {
        folder: Some(there),
        mode: None,
        ..change(path, None)
    }
}

// Folders with nothing in them: made and taken out by a change of their own, kept by any other, read by rustic, and
// brought back by it.
#[test]
fn empty_folders() {
    let dir = tempdir().unwrap();
    let root = dir.path();
    let (mut core, config, key_file) = fresh_core(b"empty-folders");
    fs::write(root.join("config"), &config).unwrap();
    fs::create_dir_all(root.join("keys")).unwrap();
    fs::write(root.join("keys").join(hash(&key_file)), &key_file).unwrap();
    let mut fetch = async |key: String| disk(root, &key);
    let mut now = 0;
    let mut edit = |core: &mut Repo, base: Option<&str>, changes: Vec<Change>| {
        let mut fetch = async |key: String| disk(root, &key);
        now += 1;
        let s = run(core.edit(base, changes, "", now, &mut fetch));
        save(root, &s);
        run(core.load_index(s.index.clone(), &mut fetch));
        s.snapshot
    };
    let names = |core: &Repo, id: &str, dir: &str| -> Vec<String> {
        let mut fetch = async |key: String| disk(root, &key);
        let mut l: Vec<String> = run(core.list(id, dir, &mut fetch))
            .iter()
            .map(|n| {
                format!(
                    "{}{}",
                    n["name"].as_str().unwrap(),
                    if n["type"] == "dir" { "/" } else { "" }
                )
            })
            .collect();
        l.sort();
        l
    };
    let a = edit(
        &mut core,
        None,
        vec![
            folder("r/refs/heads", true),
            folder("r/refs/tags", true),
            change("r/HEAD", Some(b"x".to_vec())),
            folder("alone", true),
        ],
    );
    assert_eq!(names(&core, &a, ""), ["alone/", "r/"]);
    assert!(names(&core, &a, "alone").is_empty());
    assert_eq!(names(&core, &a, "r"), ["HEAD", "refs/"]);
    assert_eq!(names(&core, &a, "r/refs"), ["heads/", "tags/"]);
    // (the same said again is no other version; a file beside them leaves them)
    let same = edit(
        &mut core,
        Some(&a),
        vec![folder("alone", true), folder("r/refs", true)],
    );
    let tree = |core: &Repo, id: &str| {
        let mut fetch = async |key: String| disk(root, &key);
        run(core.snapshot(id, &mut fetch))["tree"].clone()
    };
    assert_eq!(tree(&core, &a), tree(&core, &same));
    // its last file gone: the folder goes, unless it's said to stay, whatever the order
    let f = edit(
        &mut core,
        Some(&a),
        vec![change("d/x", Some(vec![1])), change("e/x", Some(vec![1]))],
    );
    let g = edit(
        &mut core,
        Some(&f),
        vec![folder("d", true), change("d/x", None), change("e/x", None)],
    );
    assert_eq!(names(&core, &g, ""), ["alone/", "d/", "r/"]);
    // taken out: only an empty one, and what's left empty above it; one that isn't there, or has something, is as it was
    let h = edit(
        &mut core,
        Some(&g),
        vec![
            folder("r/refs/heads", false),
            folder("r/refs/tags", false),
            folder("d", false),
            folder("r", false),
            folder("no/such", false),
        ],
    );
    assert_eq!(names(&core, &h, ""), ["alone/", "r/"]);
    assert_eq!(names(&core, &h, "r"), ["HEAD"]);
    let up = edit(
        &mut core,
        Some(&g),
        vec![
            folder("r/refs/heads", false),
            folder("r/refs/tags", false),
            folder("r/refs", true),
        ],
    );
    assert_eq!(names(&core, &up, "r"), ["HEAD", "refs/"]);
    // a file where a folder was, and a folder where a file was, in one batch each
    let i = edit(
        &mut core,
        Some(&h),
        vec![
            change("alone", Some(vec![2])),
            folder("alone", false),
            folder("r/HEAD", true),
            change("r/HEAD", None),
        ],
    );
    assert_eq!(names(&core, &i, ""), ["alone", "r/"]);
    assert_eq!(names(&core, &i, "r"), ["HEAD/"]);
    // refused: over a file that stays, a file over a folder that stays, and a folder with what only a file has
    for batch in [
        vec![folder("alone", true)],
        vec![folder("alone/in", true)],
        vec![change("r/HEAD", Some(vec![1]))],
        vec![Change {
            folder: Some(true),
            ..change("n", Some(vec![1]))
        }],
        vec![folder("", true)],
        vec![folder("a/..", true)],
    ] {
        let refused = std::pin::pin!(core.edit(Some(&i), batch, "", 99, &mut fetch))
            .poll(&mut Context::from_waker(Waker::noop()));
        assert!(matches!(refused, Poll::Ready(Err(Error::Unsupported))));
    }
    // rustic reads all of it, and makes them
    let repo = Repository::new(&RepositoryOptions::default().no_cache(true), &backend(root))
        .unwrap()
        .open(&Credentials::password("empty-folders"))
        .unwrap();
    repo.check(CheckOptions::default().read_data(true))
        .unwrap()
        .is_ok()
        .unwrap();
    let indexed = repo.to_indexed().unwrap();
    let node = indexed.node_from_snapshot_path(&a, |_| true).unwrap();
    let ls = indexed.ls(&node, &LsOptions::default()).unwrap();
    let to = tempdir().unwrap();
    let dest = LocalDestination::new(to.path().to_str().unwrap(), true, false).unwrap();
    let opts = RestoreOptions::default();
    let plan = indexed
        .prepare_restore(&opts, ls.clone(), &dest, false)
        .unwrap();
    indexed.restore(plan, &opts, ls, &dest).unwrap();
    for d in ["alone", "r/refs/heads", "r/refs/tags"] {
        assert!(to.path().join("volume").join(d).is_dir(), "{d}");
    }
}
