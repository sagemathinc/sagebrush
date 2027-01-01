use super::*;
use crate::hash;
use std::{
    cell::RefCell,
    future::Future,
    pin::pin,
    task::{Context, Poll, Waker},
};

type Store = HashMap<String, Vec<u8>>;
const PART: usize = 16 * MIB;

fn run<T>(f: impl Future<Output = Result<T>>) -> Result<T> {
    let Poll::Ready(r) = pin!(f).poll(&mut Context::from_waker(Waker::noop())) else {
        panic!("a fetch from memory never waits")
    };
    r
}
fn at(store: &Store) -> impl Fetch {
    async move |key: String| -> Result<Vec<u8>> {
        let (key, part) = key.split_once('#').unwrap_or((&key, ""));
        let bytes = store.get(key).ok_or(MissingBlob)?;
        let Some((a, b)) = part.split_once('-') else {
            return Ok(bytes.clone());
        };
        Ok(bytes[a.parse().unwrap()..=b.parse().unwrap()].to_vec())
    }
}
fn put(store: &mut Store, objects: &[Object]) {
    for o in objects {
        assert_eq!(hash(&o.bytes), o.sha256);
        store.insert(o.key.clone(), o.bytes.clone());
    }
}
fn new() -> Repo {
    Repo::new(Key::alone(&[1; 64]).unwrap())
}
/// Bytes of which no two pieces are the same.
fn made(size: usize, seed: u64) -> Vec<u8> {
    let mut v: Vec<u8> = (0..size.div_ceil(8) as u64)
        .flat_map(|i| (i ^ (seed << 40)).to_le_bytes())
        .collect();
    v.truncate(size);
    v
}
fn change(path: &str) -> Change {
    Change {
        path: path.into(),
        mtime_ms: 5,
        mode: Some(0o600),
        from: None,
        of: None,
        bytes: None,
        pieces: None,
        link: None,
        dir: None,
        mark: None,
        folder: None,
    }
}
fn whole(path: &str, bytes: &[u8]) -> Change {
    Change {
        bytes: Some(bytes.into()),
        ..change(path)
    }
}
fn of(path: &str, ids: &[String], size: usize) -> Change {
    Change {
        pieces: Some(Pieces {
            ids: ids.into(),
            size: size as u64,
        }),
        ..change(path)
    }
}
fn save(repo: &mut Repo, store: &mut Store, base: Option<&str>, change: Change) -> Result<Staged> {
    let staged = run(repo.edit(base, vec![change], "", 0, &mut at(store)))?;
    put(store, &staged.objects);
    Ok(staged)
}
/// Its parts added, a step after every `every` of them and at the end.
fn sent(repo: &mut Repo, store: &mut Store, bytes: &[u8], every: usize) -> (Vec<String>, Staged) {
    let (mut ids, mut last) = (Vec::new(), None);
    for (i, part) in bytes.chunks(PART).enumerate() {
        let a = repo.add(part).unwrap();
        put(store, &a.objects);
        ids.extend(a.ids);
        last = None;
        if (i + 1) % every == 0 {
            last = Some(stepped(repo, store));
        }
    }
    let last = last.unwrap_or_else(|| stepped(repo, store));
    (ids, last)
}
fn stepped(repo: &mut Repo, store: &mut Store) -> Staged {
    let head = repo.index.ids.clone();
    let s = repo.step(&head).unwrap();
    assert_eq!(s.snapshot, "", "a step makes no version");
    assert!(s.objects.iter().all(|o| o.role != "snapshot"));
    put(store, &s.objects);
    s
}
/// The file as another process reads it, part by part.
fn back(store: &Store, index: &[String], id: &str, path: &str) -> Result<Vec<u8>> {
    let mut repo = new();
    run(repo.load_index(index.to_vec(), &mut at(store)))?;
    let pieces = run(repo.pieces(id, path, &mut at(store)))?;
    let mut out = Vec::new();
    for some in pieces.chunks(16) {
        let ids: Vec<String> = some.iter().map(|p| p.id.clone()).collect();
        let bytes = run(repo.part(&ids, &mut at(store)))?;
        assert_eq!(
            bytes.len() as u64,
            some.iter().map(|p| p.bytes).sum::<u64>()
        );
        out.extend(bytes);
    }
    Ok(out)
}

#[test]
fn of_every_size_as_it_was() {
    let mut store = Store::new();
    let mut repo = new();
    let (mut base, mut all) = (None::<Staged>, Vec::new());
    for (i, size) in [
        0,
        1,
        MIB,
        MIB + 1,
        PART,
        FILE_LIMIT,
        FILE_LIMIT + 1,
        5 * PART + 7,
    ]
    .into_iter()
    .enumerate()
    {
        let (path, bytes) = (format!("f{i}"), made(size, i as u64));
        let (ids, _) = sent(&mut repo, &mut store, &bytes, 2);
        assert_eq!(ids.len(), size.div_ceil(MIB), "{size}");
        let from = base.as_ref().map(|s| s.snapshot.as_str());
        let s = save(&mut repo, &mut store, from, of(&path, &ids, size)).unwrap();
        base = Some(s);
        all.push((path, bytes));
    }
    let s = base.unwrap();
    assert_eq!(
        s.declared_bytes,
        all.iter().map(|x| x.1.len() as u64).sum::<u64>()
    );
    for (path, bytes) in &all {
        assert!(
            back(&store, &s.index, &s.snapshot, path).unwrap() == *bytes,
            "{path}"
        );
    }
    // Each is what it would be if it were written whole, and what was always read is read as ever.
    let mut repo = new();
    run(repo.load_index(s.index.clone(), &mut at(&store))).unwrap();
    for (path, bytes) in all.iter().filter(|x| x.1.len() <= FILE_LIMIT) {
        assert!(run(repo.read(&s.snapshot, path, &mut at(&store))).unwrap() == *bytes);
        assert!(run(repo.holds(&s.snapshot, path, bytes, &mut at(&store))).unwrap());
    }
}

#[test]
fn a_step_at_any_moment() {
    let (mut store, mut repo) = (Store::new(), new());
    // Nothing added: nothing to store, and HEAD's list stays.
    let s = stepped(&mut repo, &mut store);
    assert!(s.objects.is_empty() && s.index.is_empty());
    let a = repo.add(&made(MIB, 1)).unwrap();
    assert!(
        a.objects.is_empty(),
        "a pack isn't handed out before it is full"
    );
    let s = stepped(&mut repo, &mut store);
    assert_eq!((s.packs.len(), s.index.len()), (1, 1));
    assert!(repo.missing(&a.ids).is_empty());
    let again = stepped(&mut repo, &mut store);
    assert!(again.objects.is_empty());
    assert_eq!(again.index, s.index);
}

#[test]
fn a_piece_that_is_there_is_not_stored_again() {
    let (mut store, mut repo) = (Store::new(), new());
    let bytes = made(3 * PART, 1);
    let small = save(
        &mut repo,
        &mut store,
        None,
        whole("small", &bytes[..2 * MIB]),
    )
    .unwrap();
    // The same piece twice in one file, and one that a small file has.
    let mut twice = bytes.clone();
    twice.extend(&bytes[5 * MIB..6 * MIB]);
    let (ids, s) = sent(&mut repo, &mut store, &twice, 1);
    assert_eq!(ids[5], ids[48]);
    let stored: usize = store
        .iter()
        .filter(|(k, _)| k.starts_with("data/"))
        .map(|(_, v)| v.len())
        .sum();
    assert!(stored < bytes.len() + MIB, "{stored}");
    // And twice within one step, in two parts of a file.
    let same = made(MIB, 5);
    let a = repo.add(&same).unwrap();
    let b = repo.add(&[&same[..], &same].concat()).unwrap();
    assert_eq!(
        [&a.ids[..], &b.ids].concat(),
        [hash(&same), hash(&same), hash(&same)]
    );
    let step = stepped(&mut repo, &mut store);
    let one = step.objects.iter().find(|o| o.role == "data").unwrap();
    assert!(one.bytes.len() < MIB + 4096, "{}", one.bytes.len());
    let v = of("large", &ids, twice.len());
    let v = save(&mut repo, &mut store, Some(&small.snapshot), v).unwrap();
    assert!(back(&store, &v.index, &v.snapshot, "large").unwrap() == twice);
    // Grown at its end, and changed in one place: only that is new.
    assert!(s.packs.is_empty());
    twice[20 * MIB] ^= 1;
    twice.extend(made(MIB, 9));
    let (_, s) = sent(&mut repo, &mut store, &twice, 9);
    let new: usize = s
        .objects
        .iter()
        .filter(|o| o.role == "data")
        .map(|o| o.bytes.len())
        .sum();
    assert!(new > 2 * MIB && new < 2 * MIB + 4096, "{new}");
}

#[test]
fn goes_on_in_another_process() {
    let (mut store, bytes) = (Store::new(), made(6 * PART + 5, 1));
    let mut one = new();
    let (mut ids, s) = sent(&mut one, &mut store, &bytes[..2 * PART], 1);
    // Cut off with a part added and no step: what was stored of it is named by nothing.
    let a = one.add(&bytes[2 * PART..3 * PART]).unwrap();
    put(&mut store, &a.objects);
    drop(one);
    let mut two = new();
    run(two.load_index(s.index, &mut at(&store))).unwrap();
    assert!(two.missing(&ids).is_empty());
    assert_eq!(two.missing(&a.ids), (0..16).collect::<Vec<_>>());
    let (rest, _) = sent(&mut two, &mut store, &bytes[2 * PART..], 2);
    ids.extend(rest);
    let v = save(&mut two, &mut store, None, of("f", &ids, bytes.len())).unwrap();
    assert!(back(&store, &v.index, &v.snapshot, "f").unwrap() == bytes);
}

#[test]
fn a_save_of_other_files_between_two_steps() {
    let (mut store, bytes) = (Store::new(), made(4 * PART, 1));
    let mut repo = new();
    let first = save(&mut repo, &mut store, None, whole("a", b"one")).unwrap();
    let (mut ids, s) = sent(&mut repo, &mut store, &bytes[..2 * PART], 1);
    let mut other = new();
    run(other.load_index(s.index, &mut at(&store))).unwrap();
    let second = save(
        &mut other,
        &mut store,
        Some(&first.snapshot),
        whole("a", b"two"),
    )
    .unwrap();
    assert!(run(other.pieces(&second.snapshot, "f", &mut at(&store))).is_err());
    let mut repo = new();
    run(repo.load_index(second.index, &mut at(&store))).unwrap();
    assert!(
        repo.missing(&ids).is_empty(),
        "a save leaves out nothing that a step stored"
    );
    ids.extend(sent(&mut repo, &mut store, &bytes[2 * PART..], 1).0);
    let v = of("f", &ids, bytes.len());
    let v = save(&mut repo, &mut store, Some(&second.snapshot), v).unwrap();
    assert!(back(&store, &v.index, &v.snapshot, "f").unwrap() == bytes);
    assert_eq!(
        run(repo.read(&v.snapshot, "a", &mut at(&store))).unwrap(),
        b"two"
    );
}

/// Old versions are taken out between two steps: what no version names goes from the index, and its packs later.
#[test]
fn pieces_taken_away_between_two_steps() {
    let (mut store, bytes) = (Store::new(), made(4 * PART, 1));
    let mut repo = new();
    let first = save(&mut repo, &mut store, None, whole("a", b"one")).unwrap();
    let (mut ids, s) = sent(&mut repo, &mut store, &bytes[..2 * PART], 1);
    run(repo.load_index(first.index.clone(), &mut at(&store))).unwrap();
    assert_eq!(repo.missing(&ids), (0..32).collect::<Vec<_>>());
    let early = of("f", &ids, 2 * PART);
    assert_eq!(
        save(&mut repo, &mut store, Some(&first.snapshot), early).err(),
        Some(MissingBlob)
    );
    let (anew, _) = sent(&mut repo, &mut store, &bytes[..2 * PART], 1);
    assert_eq!(anew, ids);
    ids.extend(sent(&mut repo, &mut store, &bytes[2 * PART..], 1).0);
    let v = of("f", &ids, bytes.len());
    let v = save(&mut repo, &mut store, Some(&first.snapshot), v).unwrap();
    // (the seven days are over)
    for id in s.index.iter().filter(|id| !first.index.contains(id)) {
        assert!(!v.index.contains(id));
        store.remove(&format!("index/{id}"));
    }
    let mut old = new();
    let had: Vec<String> = store
        .keys()
        .filter(|k| k.starts_with("data/"))
        .cloned()
        .collect();
    run(old.load_index(v.index.clone(), &mut at(&store))).unwrap();
    let mut need = BTreeSet::new();
    for path in ["a", "f"] {
        for p in run(old.packs(&v.snapshot, path, &mut at(&store)))
            .unwrap()
            .unwrap()
        {
            let id = p["id"].as_str().unwrap();
            need.insert(format!("data/{}/{id}", &id[..2]));
        }
    }
    let gone: Vec<_> = had.iter().filter(|k| !need.contains(*k)).collect();
    assert!(gone.len() >= 2, "the first two steps' packs");
    for k in gone {
        store.remove(k);
    }
    assert!(back(&store, &v.index, &v.snapshot, "f").unwrap() == bytes);
}

#[test]
fn a_file_is_named_only_if_all_of_it_is_there() {
    let (mut store, bytes) = (Store::new(), made(2 * PART + 3, 1));
    let mut repo = new();
    let base = save(&mut repo, &mut store, None, whole("f", b"before")).unwrap();
    let (ids, _) = sent(&mut repo, &mut store, &bytes, 9);
    let mut try_ = |ids: &[String], size: usize| {
        save(
            &mut repo,
            &mut store,
            Some(&base.snapshot),
            of("f", ids, size),
        )
        .err()
    };
    let mut other = ids.clone();
    other[7] = hash(b"none has this");
    assert_eq!(try_(&other, bytes.len()), Some(MissingBlob));
    for size in [0, bytes.len() - 1, bytes.len() + 1] {
        assert_eq!(try_(&ids, size), Some(BadPieces), "{size}");
    }
    assert_eq!(try_(&ids[1..], bytes.len()), Some(BadPieces));
    other[7] = "no name".into();
    assert!(try_(&other, bytes.len()).is_some());
    // The short one anywhere but last: places are counted in whole pieces.
    let mut order = ids.clone();
    order.rotate_right(1);
    assert_eq!(try_(&order, bytes.len()), Some(BadPieces));
    // Both contents and pieces, or a move with pieces: no.
    for c in [
        Change {
            bytes: Some(vec![1]),
            ..of("f", &ids, bytes.len())
        },
        Change {
            from: Some("f".into()),
            ..of("g", &ids, bytes.len())
        },
    ] {
        assert_eq!(
            save(&mut repo, &mut store, Some(&base.snapshot), c).err(),
            Some(Unsupported)
        );
    }
    assert_eq!(
        run(repo.read(&base.snapshot, "f", &mut at(&store))).unwrap(),
        b"before"
    );
    assert!(
        save(
            &mut repo,
            &mut store,
            Some(&base.snapshot),
            of("f", &ids, bytes.len())
        )
        .is_ok()
    );
}

#[test]
fn nothing_open_is_lost_without_a_word() {
    let (mut store, mut repo) = (Store::new(), new());
    let first = save(&mut repo, &mut store, None, whole("a", b"one")).unwrap();
    let base = Some(first.snapshot.as_str());
    let a = repo.add(&made(MIB, 1)).unwrap();
    let e = save(&mut repo, &mut store, base, whole("a", b"two"));
    assert_eq!(e.err(), Some(BadPieces));
    let e = run(repo.load_index(first.index.clone(), &mut at(&store)));
    assert_eq!(e.err(), Some(BadPieces));
    let s = stepped(&mut repo, &mut store);
    assert_eq!(s.index.len(), first.index.len() + 1);
    assert!(repo.missing(&a.ids).is_empty());
    let b = repo.add(&made(MIB, 2)).unwrap();
    repo.let_go();
    assert_eq!(repo.missing(&b.ids), [0]);
    assert!(stepped(&mut repo, &mut store).objects.is_empty());
    assert!(save(&mut repo, &mut store, base, whole("a", b"two")).is_ok());
}

#[test]
fn a_part_is_whole_pieces() {
    let mut repo = new();
    assert_eq!(repo.add(&made(PART + 1, 1)).err(), Some(TooLarge));
    // A short piece ends its file: the next one begins with the next `add`.
    let a = repo.add(&made(MIB + 9, 2)).unwrap();
    let b = repo.add(&made(3, 3)).unwrap();
    assert_eq!((a.ids.len(), b.ids.len()), (2, 1));
    assert!(repo.add(&[]).unwrap().ids.is_empty());
}

#[test]
fn damaged_or_gone_nothing_of_it_is_handed_out() {
    let (mut store, bytes) = (Store::new(), made(3 * PART, 1));
    let mut repo = new();
    let (ids, _) = sent(&mut repo, &mut store, &bytes, 1);
    let v = save(&mut repo, &mut store, None, of("f", &ids, bytes.len())).unwrap();
    let key = {
        let mut asked = RefCell::new(Vec::new());
        let mut fetch = async |key: String| {
            asked.borrow_mut().push(key.clone());
            at(&store)(key).await
        };
        assert!(run(repo.part(&ids[20..22], &mut fetch)).unwrap() == bytes[20 * MIB..22 * MIB]);
        let all = asked.get_mut();
        assert_eq!(
            all.len(),
            1,
            "two pieces side by side are one request: {all:?}"
        );
        all[0].split('#').next().unwrap().to_owned()
    };
    let good = store[&key].clone();
    for i in [0, good.len() / 2, good.len() - 60] {
        let mut bad = good.clone();
        bad[i] ^= 1;
        store.insert(key.clone(), bad);
        let read: Vec<_> = (0..48)
            .map(|i| run(repo.part(&ids[i..=i], &mut at(&store))))
            .collect();
        let failed = read.iter().filter(|r| **r == Err(CorruptBlob)).count();
        assert!(
            failed <= 1,
            "only the piece that is damaged, if any is: {failed}"
        );
        for (i, r) in read.iter().enumerate() {
            assert!(
                r.as_ref()
                    .map_or(true, |b| *b == bytes[i * MIB..(i + 1) * MIB])
            );
        }
    }
    store.remove(&key);
    assert_eq!(
        back(&store, &v.index, &v.snapshot, "f").err(),
        Some(MissingBlob)
    );
    store.insert(key, good);
    assert!(back(&store, &v.index, &v.snapshot, "f").unwrap() == bytes);
    assert_eq!(
        run(repo.part(&ids[..17], &mut at(&store))).err(),
        Some(TooLarge)
    );
}

/// The volume's key is changed between two steps.
#[test]
fn a_new_key_in_the_middle() {
    let (mut store, bytes) = (Store::new(), made(4 * PART, 1));
    let mut repo = new();
    let first = save(&mut repo, &mut store, None, whole("a", b"one")).unwrap();
    let (mut ids, _) = sent(&mut repo, &mut store, &bytes[..2 * PART], 1);
    let older = [first.snapshot.clone()];
    repo.turn(
        Key::alone(&[2; 64]).unwrap(),
        2,
        "second".into(),
        "first",
        &older,
    )
    .unwrap();
    assert!(repo.missing(&ids).is_empty());
    // (first a version under the new key, that says which files are under the one before)
    assert_eq!(repo.add(&bytes[..MIB]).err(), Some(OtherKey));
    let second = save(
        &mut repo,
        &mut store,
        Some(&first.snapshot),
        whole("a", b"two"),
    )
    .unwrap();
    run(repo.newest(&second.snapshot, &mut at(&store))).unwrap();
    ids.extend(sent(&mut repo, &mut store, &bytes[2 * PART..], 1).0);
    let v = of("f", &ids, bytes.len());
    let v = save(&mut repo, &mut store, Some(&second.snapshot), v).unwrap();
    let mut other = Repo::numbered(Key::alone(&[2; 64]).unwrap(), 2, "second".into()).unwrap();
    run(other.newest(&v.snapshot, &mut at(&store))).unwrap();
    run(other.load_index(v.index, &mut at(&store))).unwrap();
    for i in [0, 31, 32, 63] {
        let b = run(other.part(&ids[i..=i], &mut at(&store))).unwrap();
        assert!(b == bytes[i * MIB..(i + 1) * MIB]);
    }
}

#[test]
fn its_older_versions_and_its_name_are_kept_as_any_file_s() {
    let (mut store, mut repo) = (Store::new(), new());
    let (one, two) = (made(5 * PART, 1), made(5 * PART + 1, 2));
    let (ids, _) = sent(&mut repo, &mut store, &one, 9);
    let a = save(&mut repo, &mut store, None, of("d/f", &ids, one.len())).unwrap();
    let (ids, _) = sent(&mut repo, &mut store, &two, 9);
    let b = of("d/f", &ids, two.len());
    let b = save(&mut repo, &mut store, Some(&a.snapshot), b).unwrap();
    let moved = Change {
        from: Some("d/f".into()),
        ..change("g")
    };
    let c = save(&mut repo, &mut store, Some(&b.snapshot), moved).unwrap();
    let d = save(&mut repo, &mut store, Some(&c.snapshot), change("d/f")).unwrap();
    assert!(back(&store, &d.index, &a.snapshot, "d/f").unwrap() == one);
    assert!(back(&store, &d.index, &d.snapshot, "g").unwrap() == two);
    let diff = run(repo.diff(Some(&a.snapshot), &b.snapshot, &mut at(&store))).unwrap();
    assert_eq!((diff.len(), &diff[0]["kind"]), (1, &json!("changed")));
    assert_eq!(diff[0]["node"]["size"], json!(two.len()));
    assert_eq!(d.declared_bytes, two.len() as u64);
    // Read whole it is refused, as ever: nobody takes all of it into memory unasked.
    let r = run(repo.read(&d.snapshot, "g", &mut at(&store)));
    assert_eq!(r.err(), Some(TooLarge));
}

/// HEAD's index files are the ones loaded, or no step: it would leave one out, or bring one back.
#[test]
fn a_step_is_onto_the_index_that_head_names() {
    let (mut store, mut repo) = (Store::new(), new());
    let first = save(&mut repo, &mut store, None, whole("a", b"one")).unwrap();
    let second = save(
        &mut repo,
        &mut store,
        Some(&first.snapshot),
        whole("a", b"two"),
    )
    .unwrap();
    assert_eq!(second.index.len(), 2);
    let bytes = made(MIB, 1);
    let refused = |repo: &mut Repo, head: &[String]| {
        assert_eq!(repo.step(head).err(), Some(OtherIndex));
        assert!(repo.closed().is_err(), "what was added is still there");
    };
    // No index was loaded at all.
    let mut none = new();
    none.add(&bytes).unwrap();
    refused(&mut none, &second.index);
    // One that couldn't be: what was loaded before stays, and isn't HEAD's.
    let mut old = new();
    run(old.load_index(first.index.clone(), &mut at(&store))).unwrap();
    let kept = store.remove(&format!("index/{}", second.index[1])).unwrap();
    let e = run(old.load_index(second.index.clone(), &mut at(&store)));
    assert_eq!(e.err(), Some(MissingBlob));
    store.insert(format!("index/{}", second.index[1]), kept);
    old.add(&bytes).unwrap();
    refused(&mut old, &second.index);
    // HEAD names fewer than it did, or others: old versions were taken out.
    let a = repo.add(&bytes).unwrap();
    refused(&mut repo, &second.index[1..]);
    refused(&mut repo, &[second.index[1].clone(), hash(b"made one")]);
    refused(&mut repo, &[]);
    // The way on.
    repo.let_go();
    run(repo.load_index(second.index[1..].to_vec(), &mut at(&store))).unwrap();
    assert_eq!(repo.missing(&a.ids), [0]);
    repo.add(&bytes).unwrap();
    let s = repo.step(&second.index[1..]).unwrap();
    assert_eq!((s.index.len(), &s.index[0]), (2, &second.index[1]));
    // (in whatever order HEAD names them)
    repo.add(&made(MIB, 2)).unwrap();
    let turned: Vec<String> = s.index.iter().rev().cloned().collect();
    assert!(repo.step(&turned).is_ok());
}

/// Too much for one step is said before anything is taken: what was added can still be stored.
#[test]
fn no_part_is_taken_that_a_step_could_not_store() {
    let mut repo = new();
    let a = repo.add(&made(MIB, 1)).unwrap();
    repo.open.as_if(MAX_STAGED_PACKS - 2);
    assert_eq!(repo.add(&made(MIB, 2)).err(), Some(TooLarge));
    assert!(repo.step(&[]).is_ok());
    assert!(repo.missing(&a.ids).is_empty());
    assert!(repo.add(&made(MIB, 2)).is_ok());
    repo.let_go();
    repo.index.ids = vec![String::new(); MAX_INDEX_FILES];
    assert_eq!(repo.add(&made(MIB, 3)).err(), Some(TooLarge));
    assert!(repo.closed().is_ok());
}

/// A file's parts, for the next version.
fn whole_sent(repo: &mut Repo, store: &mut Store, bytes: &[u8]) -> Vec<String> {
    let mut ids = Vec::new();
    for part in bytes.chunks(PART) {
        let a = repo.add_whole(part).unwrap();
        put(store, &a.objects);
        ids.extend(a.ids);
    }
    ids
}

#[test]
fn whole_in_one_push_with_its_version() {
    let (mut store, mut repo) = (Store::new(), new());
    let bytes = made(5 * PART + 7, 3);
    let first = save(&mut repo, &mut store, None, whole("a", &bytes[..MIB])).unwrap();
    // (its first piece is there already; and it's under a new key, whose first version it is)
    repo.turn(
        Key::alone(&[2; 64]).unwrap(),
        2,
        "second".into(),
        "first",
        &[first.snapshot.clone()],
    )
    .unwrap();
    let ids = whole_sent(&mut repo, &mut store, &bytes);
    assert_eq!(
        repo.missing(&ids).len(),
        80,
        "none is known before the version"
    );
    let v = save(
        &mut repo,
        &mut store,
        Some(&first.snapshot),
        of("f", &ids, bytes.len()),
    )
    .unwrap();
    assert_eq!((v.index.len(), v.key_gen), (2, Some(2)));
    assert!(v.before.is_some());
    let stored: BTreeSet<&str> = v.packs.iter().map(String::as_str).collect();
    let there = store.keys().filter_map(|k| k.strip_prefix("data/"));
    let there: BTreeSet<&str> = there.map(|k| k.rsplit('/').next().unwrap()).collect();
    let before: BTreeSet<&str> = first.packs.iter().map(String::as_str).collect();
    assert_eq!(&stored | &before, there, "each pack is named by the push");
    let mut other = Repo::numbered(Key::alone(&[2; 64]).unwrap(), 2, "second".into()).unwrap();
    run(other.newest(&v.snapshot, &mut at(&store))).unwrap();
    run(other.load_index(v.index, &mut at(&store))).unwrap();
    let mut out = Vec::new();
    for some in ids.chunks(16) {
        out.extend(run(other.part(some, &mut at(&store))).unwrap());
    }
    assert!(out == bytes);
}

#[test]
fn whole_and_not_named_after_all() {
    let (mut store, mut repo) = (Store::new(), new());
    let bytes = made(2 * PART, 4);
    let first = save(&mut repo, &mut store, None, whole("a", b"one")).unwrap();
    let index = first.index.clone();
    let named = |repo: &mut Repo, ids: &[String]| {
        let v = vec![of("f", ids, bytes.len())];
        run(repo.edit(Some(&first.snapshot), v, "", 0, &mut at(&store))).map(|s| s.packs.len())
    };
    // (a refused edit, another index, or a word: gone, all of it, and a version that would name it is refused)
    let ids: Vec<String> = whole_sent(&mut repo, &mut Store::new(), &bytes);
    let bad = vec![of("f", &ids, bytes.len() - 1)];
    let got = run(repo.edit(Some(&first.snapshot), bad, "", 0, &mut at(&store)));
    assert_eq!(got.err(), Some(BadPieces));
    assert_eq!(named(&mut repo, &ids), Err(MissingBlob));
    whole_sent(&mut repo, &mut Store::new(), &bytes);
    run(repo.load_index(index.clone(), &mut at(&store))).unwrap();
    assert_eq!(named(&mut repo, &ids), Err(MissingBlob));
    whole_sent(&mut repo, &mut Store::new(), &bytes);
    repo.let_go_whole();
    assert_eq!(named(&mut repo, &ids), Err(MissingBlob));
    // (what another file has open by steps is its own)
    repo.add(&made(MIB, 5)).unwrap();
    whole_sent(&mut repo, &mut Store::new(), &bytes);
    assert_eq!(repo.step(&index).unwrap().packs.len(), 1);
    assert_eq!(named(&mut repo, &ids), Ok(4));
}
