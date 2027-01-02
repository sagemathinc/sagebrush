use super::*;
use crate::{Change, Error, Repo};
use serde_json::{Value, json};
use std::{
    pin::pin,
    task::{Context, Poll, Waker},
};

type Store = HashMap<String, Vec<u8>>;
fn run<T>(f: impl Future<Output = Result<T>>) -> Result<T> {
    let Poll::Ready(r) = pin!(f).poll(&mut Context::from_waker(Waker::noop())) else {
        panic!("a fetch from memory never waits")
    };
    r
}
fn from(store: &Store) -> impl Fetch + use<'_> {
    async |key: String| store.get(&key).cloned().ok_or(MissingBlob)
}
fn key() -> Key {
    Key::alone(&[1; 64]).unwrap()
}
/// A volume of two versions, its store and its index files.
fn made() -> (Store, Vec<String>) {
    let (mut store, mut repo, mut base) = (Store::new(), Repo::new(key()), None::<String>);
    let mut index = Vec::new();
    for v in 0..2u8 {
        let file = |i: u8| Change {
            path: format!("d/{i}"),
            bytes: Some(vec![v * 9 + i + 1; 1000 + usize::from(i)]),
            ..Change::default()
        };
        let list = (0..3).map(file).collect();
        let s = run(repo.edit(base.as_deref(), list, "d", 1, &mut from(&store))).unwrap();
        store.extend(s.objects.into_iter().map(|o| (o.key, o.bytes)));
        (base, index) = (Some(s.snapshot), s.index);
    }
    (store, index)
}
/// Which packs don't agree, as a host asks: the places first, then every end as they say it, all at once; or each by itself,
/// and all there is of it.
fn ask(store: &Store, index: &[String], at_once: bool) -> Result<(usize, Vec<String>)> {
    let mut repo = Repo::new(key());
    run(repo.load_index(index.to_vec(), &mut from(store)))?;
    let ends = run(repo.tables(&mut from(store)))?;
    let cut = |e: &End| {
        let pack = &store[&format!("data/{}/{}", &e.id[..2], e.id)];
        let to = if at_once {
            e.bytes as usize
        } else {
            usize::MAX
        };
        let to = pack.len().min(to);
        (e.id.clone(), pack[to.min(e.from as usize)..to].to_vec())
    };
    let packs: Vec<_> = ends.iter().map(cut).collect();
    let mut not = Vec::new();
    for some in packs.chunks(if at_once { packs.len() } else { 1 }) {
        not.extend(repo.ends(some)?);
    }
    // (one that agreed is dealt with, any other can be asked of again)
    for p in &packs {
        let again = repo.ends(std::slice::from_ref(p));
        assert_eq!(again.is_ok(), not.contains(&p.0));
    }
    Ok((ends.len(), not))
}
/// The first index file as `f` would have it, sealed as a true one.
fn other(store: &mut Store, index: &[String], f: impl Fn(&mut Value)) -> Vec<String> {
    let plain = key()
        .unseal(&store[&format!("index/{}", index[0])])
        .unwrap();
    let mut file: Value = json(&plain).unwrap();
    f(&mut file);
    let sealed = key().seal(&serde_json::to_vec(&file).unwrap()).unwrap();
    let id = hash(&sealed);
    store.insert(format!("index/{id}"), sealed);
    vec![id, index[1].clone()]
}

#[test]
fn each_pack_says_of_itself_what_the_index_says() {
    let (mut store, index) = made();
    // (two versions, each with a pack of contents and one of folders)
    for at_once in [false, true] {
        assert_eq!(ask(&store, &index, at_once).unwrap(), (4, vec![]));
    }
    // One index file made of both, as after many saves
    let mut repo = Repo::new(key());
    run(repo.load_index(index.clone(), &mut from(&store))).unwrap();
    let one = run(repo.merge_index(&index, &mut from(&store))).unwrap();
    let id = hash(&one);
    store.insert(format!("index/{id}"), one);
    assert_eq!(ask(&store, &[id], true).unwrap(), (4, vec![]));
}

#[test]
fn whatever_differs_on_either_side_is_found() {
    let (mut store, index) = made();
    let file: Value = json(
        &key()
            .unseal(&store[&format!("index/{}", index[0])])
            .unwrap(),
    )
    .unwrap();
    let packs = file["packs"].as_array().unwrap();
    let at = packs
        .iter()
        .position(|p| p["blobs"].as_array().unwrap().len() == 3)
        .unwrap();
    let pack = vec![packs[at]["id"].as_str().unwrap().to_owned()];
    type Change = fn(&mut Vec<Value>);
    let changes: [(&str, Change); 8] = [
        ("one missing in the middle", |b| {
            b.remove(1);
        }),
        ("the last one missing", |b| {
            b.pop();
        }),
        ("one more", |b| {
            let mut more = b[2].clone();
            more["offset"] = json!(more["offset"].as_u64().unwrap() + 1034);
            more["id"] = json!("ab".repeat(32));
            b.push(more);
        }),
        ("one twice, in another's stead", |b| b[1] = b[0].clone()),
        ("another name", |b| b[1]["id"] = json!("ab".repeat(32))),
        ("a little beside", |b| {
            b[1]["offset"] = json!(b[1]["offset"].as_u64().unwrap() + 1)
        }),
        ("shorter", |b| {
            b[1]["length"] = json!(b[1]["length"].as_u64().unwrap() - 1)
        }),
        ("a folder", |b| b[1]["type"] = json!("tree")),
    ];
    for (what, f) in changes {
        let index = other(&mut store, &index, |file| {
            f(file["packs"][at]["blobs"].as_array_mut().unwrap())
        });
        for at_once in [true, false] {
            let is = ask(&store, &index, at_once).unwrap();
            assert_eq!(is, (4, pack.clone()), "{what}");
        }
    }
    // The store's side: another byte in the table, a pack cut short, and one that is no pack
    let name = format!("data/{}/{}", &pack[0][..2], pack[0]);
    let good = store[&name].clone();
    let mut bad = [good.clone(), good[..good.len() - 1].to_vec(), Vec::new()];
    let last = good.len() - 20;
    bad[0][last] ^= 1;
    for bytes in bad {
        store.insert(name.clone(), bytes);
        assert_eq!(ask(&store, &index, true).unwrap().1, pack);
    }
    // An index file that can't be read proves nothing.
    store.insert(name, good);
    let mut repo = Repo::new(key());
    run(repo.load_index(index.clone(), &mut from(&store))).unwrap();
    store.remove(&format!("index/{}", index[1]));
    assert_eq!(
        run(repo.tables(&mut from(&store))).err(),
        Some(Error::MissingBlob)
    );
    assert_eq!(
        repo.ends(&[(pack[0].clone(), Vec::new())]),
        Err(Error::MissingBlob)
    );
}
