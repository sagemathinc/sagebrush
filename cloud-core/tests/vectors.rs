//! The volumes kept in tests/vectors, which released cores sealed, opened natively: byte for byte, and what is damaged refused.
//! The built .wasm opens the same ones (web/workspace/test-cloud-core-vectors.mjs). VECTORS_OUT=DIR: one that this build seals,
//! with a file over 64 MiB, for that suite to open. VECTORS=DIR: those there are opened as well (that suite's `make`).
use base64::{Engine, engine::general_purpose::STANDARD};
use sagebrush_cloud_core::{Change, Error, Key, Object, Pieces, Repo, Result, hash};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    fs,
    future::Future,
    path::Path,
    pin::pin,
    task::{Context, Poll, Waker},
};

const MIB: usize = 1 << 20;
type Objects = BTreeMap<String, Vec<u8>>;

fn run<T>(f: impl Future<Output = Result<T>>) -> Result<T> {
    let Poll::Ready(r) = pin!(f).poll(&mut Context::from_waker(Waker::noop())) else {
        panic!("pending fetch")
    };
    r
}
/// A file's bytes: no piece of any is like another. Its first four say which file it is, and which piece of that.
fn made(n: usize, file: usize) -> Vec<u8> {
    let byte = |i: usize| match i % MIB {
        0 => (i / MIB) as u8,
        1 => (i / MIB >> 8) as u8,
        2 => file as u8,
        3 => 7,
        at => (at * 17 % 251) as u8,
    };
    (0..n).map(byte).collect()
}
fn get(objects: &Objects, key: &str) -> Result<Vec<u8>> {
    let (key, range) = key.split_once('#').unwrap_or((key, ""));
    let b = objects.get(key).ok_or(Error::MissingBlob)?;
    Ok(match range.split_once('-') {
        None => b.clone(),
        Some((a, z)) => {
            let (a, z): (usize, usize) = (a.parse().unwrap(), z.parse().unwrap());
            b[a.min(b.len())..(z + 1).min(b.len())].to_vec()
        }
    })
}

struct Volume {
    said: Value,
    config: Vec<u8>,
    key: Vec<u8>,
    objects: Objects,
}
fn load(json: &Path) -> Volume {
    let said: Value = serde_json::from_slice(&fs::read(json).unwrap()).unwrap();
    let bin = fs::read(json.with_extension("bin")).unwrap();
    let mut objects = Objects::new();
    for o in said["objects"].as_array().unwrap() {
        let at = o["at"].as_u64().unwrap() as usize;
        let b = &bin[at..at + o["bytes"].as_u64().unwrap() as usize];
        assert_eq!(hash(b), o["sha256"], "{o}");
        objects.insert(o["key"].as_str().unwrap().into(), b.to_vec());
    }
    let bytes = |name: &str| STANDARD.decode(said[name].as_str().unwrap()).unwrap();
    let (config, key) = (bytes("config"), bytes("key"));
    Volume {
        said,
        config,
        key,
        objects,
    }
}
/// What the volume says its links and folders are (those of one without any: nothing).
fn nodes(v: &Volume) {
    let mut fetch = async |key: String| get(&v.objects, &key);
    let mut repo = Repo::new(Key::from_master(&v.config, &v.key).unwrap());
    let index = serde_json::from_value(v.said["index"].clone()).unwrap();
    run(repo.load_index(index, &mut fetch)).unwrap();
    let id = v.said["snapshot"].as_str().unwrap();
    let snap = run(repo.snapshot(id, &mut fetch)).unwrap();
    assert_eq!(snap["whole"] == true, v.said["nodes"].is_object());
    for (path, is) in v.said["nodes"].as_object().into_iter().flatten() {
        let n = run(repo.node(id, path, &mut fetch)).unwrap().unwrap();
        for what in ["type", "mode", "mtime_ms", "target"] {
            assert_eq!(n[what], is[what], "{path}: {what}");
        }
    }
}
/// Per file: the SHA-256 of its bytes, or why not.
fn read(v: &Volume, objects: &Objects, key: &[u8]) -> Result<BTreeMap<String, Result<String>>> {
    let mut fetch = async |key: String| get(objects, &key);
    let mut repo = Repo::new(Key::from_master(&v.config, key)?);
    let index = serde_json::from_value(v.said["index"].clone()).unwrap();
    run(repo.load_index(index, &mut fetch))?;
    let id = v.said["snapshot"].as_str().unwrap();
    run(repo.snapshot(id, &mut fetch))?;
    let mut out = BTreeMap::new();
    for (path, f) in v.said["files"].as_object().unwrap() {
        let bytes = if f["size"].as_u64().unwrap() <= 64 * MIB as u64 {
            run(repo.read(id, path, &mut fetch))
        } else {
            run(repo.pieces(id, path, &mut fetch)).and_then(|all| {
                let ids: Vec<String> = all.into_iter().map(|p| p.id).collect();
                let mut bytes = Vec::new();
                for some in ids.chunks(16) {
                    bytes.extend(run(repo.part(some, &mut fetch))?);
                }
                Ok(bytes)
            })
        };
        out.insert(path.clone(), bytes.map(|b| hash(&b)));
    }
    Ok(out)
}

#[test]
fn what_released_cores_sealed_opens() {
    let mut n = 0;
    let kept = Some(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/vectors").into());
    let dirs = [kept, std::env::var_os("VECTORS")];
    let all = dirs
        .into_iter()
        .flatten()
        .flat_map(|d| fs::read_dir(d).unwrap());
    for f in all {
        let path = f.unwrap().path();
        if path.extension().is_none_or(|x| x != "json") {
            continue;
        }
        n += 1;
        let v = load(&path);
        let whole = |out: &BTreeMap<String, Result<String>>, but: Option<Error>| {
            let mut refused = 0;
            for (path, got) in out {
                match got {
                    Ok(is) => assert_eq!(*is, v.said["files"][path]["sha256"], "{path}"),
                    Err(e) => {
                        assert_eq!(Some(*e), but, "{path}");
                        refused += 1;
                    }
                }
            }
            assert_eq!(refused > 0, but.is_some());
        };
        whole(&read(&v, &v.objects, &v.key).unwrap(), None);
        nodes(&v);
        let pack = v.objects.iter().filter(|(k, _)| k.starts_with("data/"));
        let pack = pack.max_by_key(|(_, b)| b.len()).unwrap().0.clone();
        let index = format!("index/{}", v.said["index"][0].as_str().unwrap());
        let mut hurt = v.objects.clone();
        hurt.get_mut(&pack).unwrap()[20] ^= 1;
        whole(&read(&v, &hurt, &v.key).unwrap(), Some(Error::CorruptBlob));
        let mut without = v.objects.clone();
        without.remove(&pack);
        whole(
            &read(&v, &without, &v.key).unwrap(),
            Some(Error::MissingBlob),
        );
        let mut hurt = v.objects.clone();
        hurt.get_mut(&index).unwrap()[40] ^= 1;
        assert_eq!(read(&v, &hurt, &v.key), Err(Error::CorruptBlob));
        let mut other = v.key.clone();
        other[6] ^= 1;
        assert_eq!(read(&v, &v.objects, &other), Err(Error::BadKey));
    }
    assert!(n > 0, "no volumes are kept");
}

#[test]
fn what_this_build_seals_opens() {
    let (key, config) = Key::create().unwrap();
    let master = key.master().to_vec();
    let (mut repo, mut objects) = (Repo::new(key), Objects::new());
    let mut keep = |l: Vec<Object>| objects.extend(l.into_iter().map(|o| (o.key, o.bytes)));
    let (size, mut ids) = (65 * MIB + 1, Vec::new());
    let large = made(size, 4);
    for part in large.chunks(16 * MIB) {
        let added = repo.add(part).unwrap();
        keep(added.objects);
        ids.extend(added.ids);
    }
    keep(repo.step(&[]).unwrap().objects);
    let files = [
        ("empty", 0),
        ("small", 5),
        ("dir/one piece", MIB),
        ("dir/ü one byte more", MIB + 1),
    ];
    let change = |path: &str, bytes, pieces| Change {
        path: path.into(),
        mtime_ms: 1_700_000_000_000,
        mode: None,
        from: None,
        of: None,
        pieces,
        link: None,
        dir: None,
        folder: None,
        mark: None,
        bytes,
    };
    let small = |(i, &(path, n)): (usize, &(&str, usize))| change(path, Some(made(n, i)), None);
    let mut changes: Vec<Change> = files.iter().enumerate().map(small).collect();
    let pieces = Pieces {
        ids,
        size: size as u64,
    };
    changes.push(change("large", None, Some(pieces)));
    let mut none = async |_: String| Err(Error::MissingBlob);
    let staged = run(repo.edit(None, changes, "vectors", 1_700_000_001_000, &mut none)).unwrap();
    keep(staged.objects);
    let all: serde_json::Map<String, Value> = files
        .iter()
        .chain(&[("large", size)])
        .enumerate()
        .map(|(i, &(path, n))| (path.into(), json!({"size": n, "sha256": hash(&made(n, i))})))
        .collect();
    let said = json!({"snapshot": staged.snapshot, "index": staged.index, "files": all});
    kept("native", said, config, master, objects);
}

/// The volume opens; and it is written down, where that is asked for.
fn kept(name: &str, mut said: Value, config: Vec<u8>, key: Vec<u8>, objects: Objects) {
    let (mut bin, mut rows) = (Vec::new(), Vec::new());
    for (key, b) in &objects {
        rows.push(json!({"key": key, "at": bin.len(), "bytes": b.len(), "sha256": hash(b)}));
        bin.extend(b);
    }
    let what = "a made-up volume, its key made up with it (cloud-core/tests/vectors.rs)";
    said["what"] = json!(what);
    said["core"] = json!("native");
    said["config"] = json!(STANDARD.encode(&config));
    said["key"] = json!(STANDARD.encode(&key));
    said["objects"] = json!(rows);
    if let Some(dir) = std::env::var_os("VECTORS_OUT") {
        let at = Path::new(&dir).join(format!("{name}.json"));
        fs::create_dir_all(&dir).unwrap();
        fs::write(at.with_extension("bin"), &bin).unwrap();
        fs::write(&at, serde_json::to_string_pretty(&said).unwrap() + "\n").unwrap();
        load(&at);
    }
    let v = Volume {
        said,
        config,
        key,
        objects,
    };
    for (path, got) in read(&v, &v.objects, &v.key).unwrap() {
        assert_eq!(got.unwrap(), v.said["files"][&path]["sha256"], "{path}");
    }
    nodes(&v);
}

#[test]
fn a_whole_folder_opens() {
    let (key, config) = Key::create().unwrap();
    let master = key.master().to_vec();
    let mut repo = Repo::new(key);
    let link = |path: &str, to: &str, ms: i64| {
        (
            path.to_owned(),
            json!({"type": "symlink", "target": to, "mode": 0o777, "mtime_ms": ms}),
        )
    };
    let dir = |path: &str, mode: u32, ms: i64| {
        (
            path.to_owned(),
            json!({"type": "dir", "mode": mode, "mtime_ms": ms}),
        )
    };
    let nodes = [
        dir("", 0o750, 1_700_000_000_123),
        dir("shut", 0o555, -1_500),
        dir("shut/empty", 0o700, -86_400_001),
        link("shut/inside", "a file", -1),
        link(
            "outside",
            "../../elsewhere/\u{fc} \"x\"\\n",
            1_700_000_000_999,
        ),
        link("nothing", "no such file", 0),
        link("root", "/", 1),
    ];
    let file = |path: &str, bytes: Vec<u8>, mode: u32, ms: i64| {
        let is = json!({"type": "file", "mode": mode, "mtime_ms": ms});
        ((path.to_owned(), is), (path.to_owned(), bytes))
    };
    let files = [
        file("shut/a file", b"in it\n".to_vec(), 0o444, -1_234),
        file("run", b"#!/bin/sh\n".to_vec(), 0o755, 1_234_567_890_123),
    ];
    let bytes: BTreeMap<String, Vec<u8>> = files.iter().map(|(_, b)| b.clone()).collect();
    let nodes: BTreeMap<String, Value> = nodes.into_iter().chain(files.map(|(n, _)| n)).collect();
    let changes = nodes.iter().map(|(path, n)| Change {
        path: path.clone(),
        mtime_ms: n["mtime_ms"].as_i64().unwrap(),
        mode: Some(n["mode"].as_u64().unwrap() as u32),
        from: None,
        of: None,
        pieces: None,
        link: n["target"].as_str().map(Into::into),
        dir: (n["type"] == "dir").then_some(true),
        folder: None,
        mark: None,
        bytes: bytes.get(path).cloned(),
    });
    let mut none = async |_: String| Err(Error::MissingBlob);
    let staged = run(repo.edit(None, changes.collect(), "vectors", -1, &mut none)).unwrap();
    let objects = staged
        .objects
        .into_iter()
        .map(|o| (o.key, o.bytes))
        .collect();
    let files: BTreeMap<_, _> = bytes
        .iter()
        .map(|(p, b)| (p, json!({"size": b.len(), "sha256": hash(b)})))
        .collect();
    let said =
        json!({"snapshot": staged.snapshot, "index": staged.index, "files": files, "nodes": nodes});
    kept("native-folder", said, config, master, objects);
}
