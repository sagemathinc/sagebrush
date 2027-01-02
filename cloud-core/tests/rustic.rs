// Native oracle: both directions use the fork on disk. No fixtures produced
// by the implementation under test stand in for the reverse direction.
use rustic_backend::LocalBackend;
use rustic_core::{
    BackupOptions, CheckOptions, ConfigOptions, Credentials, KeyOptions, LocalDestination,
    LsOptions, PathList, Repository, RepositoryBackends, RepositoryOptions, RestoreOptions,
    repofile::SnapshotFile,
};
use sagebrush_cloud_core::{Change, Error, Kdf, Key, Repo, Staged, hash};
use serde_json::json;
use std::{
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
fn rustic_checks_and_restores_every_snapshot() {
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
        save(root, &staged);
        run(core.load_index(staged.index, &mut fetch));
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

// Links, and folders' rights and times, by another program of the format.
#[cfg(unix)]
#[test]
fn rustic_restores_a_whole_folder() {
    use std::os::unix::fs::{MetadataExt, PermissionsExt};
    let dir = tempdir().unwrap();
    let root = dir.path();
    let (key, config) = Key::create().unwrap();
    let kdf = Kdf {
        n: 1 << 17,
        r: 8,
        p: 1,
    };
    let file = key.wrap(b"made up", kdf).unwrap();
    fs::write(root.join("config"), &config).unwrap();
    fs::create_dir(root.join("keys")).unwrap();
    fs::write(root.join("keys").join(hash(&file)), &file).unwrap();
    let mut core = Repo::new(Key::open(&config, &file, b"made up").unwrap());
    let link = |path: &str, to: &str| Change {
        link: Some(to.into()),
        ..change(path, None)
    };
    let folder = |path: &str, mode, mtime_ms| Change {
        dir: Some(true),
        mode: Some(mode),
        mtime_ms,
        ..change(path, None)
    };
    let changes = vec![
        folder("shut", 0o555, -1_500),
        change("shut/a file", Some(b"in it".to_vec())),
        link("shut/inside", "a file"),
        folder("empty", 0o700, 1_700_000_000_000),
        link("outside", "../../elsewhere"),
        link("nothing", "no such file"),
    ];
    let mut fetch = async |key: String| disk(root, &key);
    let staged = run(core.edit(None, changes, "", 1234567890123, &mut fetch));
    save(root, &staged);
    let id = staged.snapshot;
    let repo = Repository::new(&RepositoryOptions::default().no_cache(true), &backend(root))
        .unwrap()
        .open(&Credentials::password("made up"))
        .unwrap();
    repo.check(CheckOptions::default().read_data(true))
        .unwrap()
        .is_ok()
        .unwrap();
    let indexed = repo.to_indexed().unwrap();
    let node = indexed.node_from_snapshot_path(&id, |_| true).unwrap();
    let ls = indexed.ls(&node, &LsOptions::default()).unwrap();
    let restore = tempdir().unwrap();
    let dest = LocalDestination::new(restore.path().to_str().unwrap(), true, false).unwrap();
    let opts = RestoreOptions::default();
    let plan = indexed
        .prepare_restore(&opts, ls.clone(), &dest, false)
        .unwrap();
    indexed.restore(plan, &opts, ls, &dest).unwrap();
    let at = restore.path().join("volume");
    for (path, to) in [
        ("shut/inside", "a file"),
        ("outside", "../../elsewhere"),
        ("nothing", "no such file"),
    ] {
        assert_eq!(fs::read_link(at.join(path)).unwrap(), Path::new(to));
    }
    assert_eq!(fs::read(at.join("shut/inside")).unwrap(), b"in it");
    for (path, mode, seconds) in [("shut", 0o555, -2), ("empty", 0o700, 1_700_000_000)] {
        let m = fs::metadata(at.join(path)).unwrap();
        assert_eq!(
            (m.permissions().mode() & 0o7777, m.mtime()),
            (mode, seconds),
            "{path}"
        );
    }
    fs::set_permissions(at.join("shut"), fs::Permissions::from_mode(0o755)).unwrap();
}

#[test]
fn compressed_rustic_volume() {
    let dir = tempdir().unwrap();
    let root = dir.path();
    let password = hex::encode(getrandom::u64().unwrap().to_le_bytes());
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
}

// Codex review of #13552 at ccbdaf4, findings 1 and 2: a directory keeps its node (mode,
// mtime) whatever the order of a delete and an add inside it, and setuid, setgid and
// sticky survive both directions (restic stores Go's FileMode bits for them).
#[cfg(unix)]
#[test]
fn rustic_modes_and_directories() {
    use std::os::unix::fs::PermissionsExt;
    let mode = |p: &Path| fs::metadata(p).unwrap().permissions().mode() & 0o7777;
    let dir = tempdir().unwrap();
    let root = dir.path();
    let password = hex::encode(getrandom::u64().unwrap().to_le_bytes());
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
    fs::create_dir(path.join("private")).unwrap();
    fs::write(path.join("private/item"), b"x").unwrap();
    fs::write(path.join("s"), b"sticky").unwrap();
    fs::set_permissions(path.join("s"), fs::Permissions::from_mode(0o1755)).unwrap();
    fs::set_permissions(path.join("private"), fs::Permissions::from_mode(0o700)).unwrap();
    let backup = || {
        repo.backup(
            &BackupOptions::default().as_path(std::path::PathBuf::from("/volume")),
            &PathList::from_iter([path]),
            SnapshotFile::default(),
        )
        .unwrap()
        .id
        .to_hex()
        .as_str()
        .to_owned()
    };
    let one = backup();
    fs::set_permissions(path.join("s"), fs::Permissions::from_mode(0o755)).unwrap();
    let two = backup();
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
        .collect::<Vec<_>>();
    run(core.load_index(ids.clone(), &mut fetch));
    let list = |core: &Repo, id: &str, fetch: &mut _| {
        run(core.list(id, "", fetch))
            .into_iter()
            .map(|n| (n["name"].as_str().unwrap().to_owned(), n))
            .collect::<BTreeMap<_, _>>()
    };
    let base = list(&core, &one, &mut fetch);
    assert_eq!(base["private"]["mode"], json!(0o700));
    assert_eq!(base["s"]["mode"], json!(0o1755));
    assert_eq!(list(&core, &two, &mut fetch)["s"]["mode"], json!(0o755));
    let diff = run(core.diff(Some(&one), &two, &mut fetch));
    assert_eq!(
        (&diff[0]["path"], &diff[0]["kind"]),
        (&json!("s"), &json!("changed"))
    );
    // Delete then add, and add then delete, in the 0700 directory: the same tree.
    let mut add = change("private/new", Some(b"new".to_vec()));
    add.mode = Some(0o4755);
    let orders = [
        vec![change("private/item", None), add],
        vec![
            Change {
                mode: Some(0o4755),
                ..change("private/new", Some(b"new".to_vec()))
            },
            change("private/item", None),
        ],
    ];
    let mut snaps = Vec::new();
    for changes in orders {
        let staged = run(core.edit(Some(&one), changes, "", 1, &mut fetch));
        save(root, &staged);
        run(core.load_index(staged.index, &mut fetch));
        let after = list(&core, &staged.snapshot, &mut fetch);
        assert_eq!(after["private"]["mode"], json!(0o700));
        assert_eq!(after["private"]["mtime_ms"], base["private"]["mtime_ms"]);
        snaps.push(staged.snapshot);
        run(core.load_index(ids.clone(), &mut fetch)); // (each order from the same base)
    }
    let indexed = Repository::new(&RepositoryOptions::default().no_cache(true), &backend(root))
        .unwrap()
        .open(&Credentials::password(&password))
        .unwrap()
        .to_indexed()
        .unwrap();
    let trees: Vec<_> = snaps
        .iter()
        .map(|id| indexed.get_snapshot_from_str(id, |_| true).unwrap().tree)
        .collect();
    assert_eq!(
        trees[0], trees[1],
        "the result doesn't depend on the order of the changes"
    );
    let node = indexed
        .node_from_snapshot_path(&snaps[0], |_| true)
        .unwrap();
    let ls = indexed.ls(&node, &LsOptions::default()).unwrap();
    let restore = tempdir().unwrap();
    let dest = LocalDestination::new(restore.path().to_str().unwrap(), true, false).unwrap();
    let opts = RestoreOptions::default();
    let plan = indexed
        .prepare_restore(&opts, ls.clone(), &dest, false)
        .unwrap();
    indexed.restore(plan, &opts, ls, &dest).unwrap();
    let out = restore.path().join("volume");
    assert_eq!(mode(&out.join("private")), 0o700);
    assert_eq!(mode(&out.join("s")), 0o1755);
    assert_eq!(mode(&out.join("private/new")), 0o4755);
    assert!(!out.join("private/item").exists());
}

// Codex review of #13552 at ccbdaf4, finding 5: the last change per path wins before
// any change is checked, and deletes apply before writes.
#[test]
fn coalesced_changes() {
    let (key, config) = Key::create().unwrap();
    let file = key
        .wrap(
            b"pw",
            Kdf {
                n: 1 << 17,
                r: 8,
                p: 1,
            },
        )
        .unwrap();
    let mut core = Repo::new(Key::open(&config, &file, b"pw").unwrap());
    let dir = tempdir().unwrap();
    let root = dir.path();
    let mut fetch = async |key: String| disk(root, &key);
    let base = run(core.edit(
        None,
        vec![change("d/a", Some(b"1".to_vec()))],
        "",
        1,
        &mut fetch,
    ));
    save(root, &base);
    let flip = vec![
        change("d", Some(b"f".to_vec())),
        change("d/a", None),
        change("d", Some(b"g".to_vec())),
    ];
    let staged = run(core.edit(Some(&base.snapshot), flip, "", 2, &mut fetch));
    save(root, &staged);
    assert_eq!(run(core.read(&staged.snapshot, "d", &mut fetch)), b"g");
    let over = vec![
        change("f", Some(vec![0; 64 * 1024 * 1024 + 1])),
        change("f", Some(b"1".to_vec())),
    ];
    let staged = run(core.edit(Some(&base.snapshot), over, "", 3, &mut fetch));
    save(root, &staged);
    assert_eq!(run(core.read(&staged.snapshot, "f", &mut fetch)), b"1");
}
