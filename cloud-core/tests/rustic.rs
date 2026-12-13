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

fn change(path: &str, bytes: Option<Vec<u8>>) -> Change {
    Change {
        path: path.into(),
        mtime_ms: 1234567890123,
        mode: Some(0o640),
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
    let mut fetch = async |key: String| fs::read(root.join(key)).map_err(|_| Error::MissingBlob);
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
    let mut fetch = async |key: String| fs::read(root.join(key)).map_err(|_| Error::MissingBlob);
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
