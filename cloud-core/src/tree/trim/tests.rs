use super::*;
use crate::{Change, hash};
use std::{
    future::Future,
    pin::pin,
    rc::Rc,
    task::{Context, Poll, Waker},
};

type Store = HashMap<String, Vec<u8>>;
fn run<T>(f: impl Future<Output = Result<T>>) -> Result<T> {
    let Poll::Ready(r) = pin!(f).poll(&mut Context::from_waker(Waker::noop())) else {
        panic!("a fetch from memory never waits")
    };
    r
}
/// The store, which fails at its request number `at`.
fn fails(store: &Store, at: usize) -> impl Fetch + use<> {
    let (mut n, store) = (0, Rc::new(store.clone()));
    async move |key: String| -> Result<Vec<u8>> {
        n += 1;
        if n == at {
            return Err(MissingBlob);
        }
        let (key, part) = key.split_once('#').unwrap_or((&key, ""));
        let bytes = store.get(key).ok_or(MissingBlob)?;
        let Some((a, b)) = part.split_once('-') else {
            return Ok(bytes.clone());
        };
        Ok(bytes[a.parse().unwrap()..=b.parse().unwrap()].to_vec())
    }
}
fn from(store: &Store) -> impl Fetch + use<> {
    fails(store, 0)
}
fn put(store: &mut Store, staged: &Staged) {
    for o in &staged.objects {
        assert_eq!(hash(&o.bytes), o.sha256);
        store.insert(o.key.clone(), o.bytes.clone());
    }
}
fn alone(seed: u8) -> Key {
    Key::alone(&[seed; 64]).unwrap()
}
/// Bytes that no other call gives, so that each is a piece of its own.
fn text(seed: u64, len: usize) -> Vec<u8> {
    let mut x = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) | 1;
    let mut next = || {
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        x as u8
    };
    (0..len).map(|_| next()).collect()
}
type Files = BTreeMap<String, Vec<u8>>;

/// A volume, and what each of its versions has: the test's own word for it.
struct Volume {
    store: Store,
    repo: Repo,
    now: Staged,
    versions: Vec<(String, Files)>,
    ms: i64,
}
impl Volume {
    fn new() -> Self {
        let (store, repo) = (Store::new(), Repo::new(alone(1)));
        let mut v = Self {
            store,
            repo,
            now: Staged::default(),
            versions: Vec::new(),
            ms: 0,
        };
        v.save(&[("first", Some(text(1, 1000)))]);
        v
    }
    fn save(&mut self, changes: &[(&str, Option<Vec<u8>>)]) {
        self.ms += 1000;
        let base = self.versions.last();
        let mut files = base.map(|x| x.1.clone()).unwrap_or_default();
        let base = base.map(|x| x.0.clone());
        let mut list = Vec::new();
        for (path, bytes) in changes {
            match bytes {
                Some(b) => files.insert((*path).into(), b.clone()),
                None => files.remove(*path),
            };
            list.push(Change {
                path: (*path).into(),
                mtime_ms: 0,
                bytes: bytes.clone(),
                ..Change::default()
            });
        }
        let mut fetch = from(&self.store);
        let edit = self
            .repo
            .edit(base.as_deref(), list, "d", self.ms, &mut fetch);
        let now = run(edit).unwrap();
        put(&mut self.store, &now);
        self.versions.push((now.snapshot.clone(), files));
        self.now = now;
    }
    /// The newest `n` versions, the newest first.
    fn newest(&self, n: usize) -> Vec<String> {
        let ids = self.versions.iter().rev().take(n);
        ids.map(|x| x.0.clone()).collect()
    }
    fn look(&mut self, ids: &[String]) {
        for id in ids {
            run(self.repo.look(id, &mut from(&self.store))).unwrap();
        }
    }
    fn trim(&mut self, stays: &[String], rewrite: &[String]) -> Result<Trimmed> {
        self.ms += 1000;
        let rewrite = rewrite.iter().cloned().collect();
        let mut fetch = from(&self.store);
        run(self.repo.trim(stays, &rewrite, "d", self.ms, &mut fetch))
    }
    /// Stored, and what it left out deleted, with the versions that don't stay: the volume as its next reader finds it.
    fn done(&mut self, t: &Trimmed, stays: usize) {
        put(&mut self.store, &t.staged);
        for r in &t.gone {
            let name = format!("data/{}/{}", &r.id[..2], r.id);
            assert_eq!(self.store.remove(&name).unwrap().len() as u64, r.bytes);
        }
        let away = self.versions.len() - stays;
        for (id, _) in self.versions.drain(..away) {
            self.store.remove(&format!("snapshots/{id}")).unwrap();
        }
        let index = |name: &String| name.strip_prefix("index/").map(str::to_owned);
        let old = self.store.keys().filter_map(index);
        let old: Vec<String> = old.filter(|id| !t.staged.index.contains(id)).collect();
        for id in old {
            self.store.remove(&format!("index/{id}"));
        }
        let files = self.versions.last().unwrap().1.clone();
        self.versions.push((t.staged.snapshot.clone(), files));
        self.now.index = t.staged.index.clone();
        self.now.snapshot = t.staged.snapshot.clone();
    }
    /// Every version that is there opens whole for a reader who comes new, `key` the volume's.
    fn whole(&self, mut repo: Repo) {
        let mut fetch = from(&self.store);
        if repo.numbers().0 != FIRST {
            run(repo.newest(&self.now.snapshot, &mut fetch)).unwrap();
        }
        run(repo.load_index(self.now.index.clone(), &mut fetch)).unwrap();
        for (id, files) in &self.versions {
            let added = run(repo.diff(None, id, &mut fetch)).unwrap();
            let paths: Vec<&str> = added.iter().map(|r| r["path"].as_str().unwrap()).collect();
            assert_eq!(paths, files.keys().map(String::as_str).collect::<Vec<_>>());
            for (path, bytes) in files {
                assert!(
                    run(repo.read(id, path, &mut fetch)).unwrap() == *bytes,
                    "{path}"
                );
            }
        }
    }
}
/// Six versions: small files that share packs, a large one, folders, and a file taken away and put back.
fn made() -> Volume {
    let mut v = Volume::new();
    let many: Vec<(String, Vec<u8>)> = (0..20)
        .map(|i| (format!("d/{i}"), text(100 + i, 3000)))
        .collect();
    let many: Vec<_> = many.iter().map(|(p, b)| (&**p, Some(b.clone()))).collect();
    v.save(&many);
    v.save(&[
        ("d/3", None),
        ("big", Some(text(7, MIB + 5))),
        ("h/i/j", Some(text(10, 9))),
    ]);
    v.save(&[("d/4", Some(text(8, 100))), ("e/f/g", Some(text(9, 10)))]);
    v.save(&[
        ("big", None),
        ("d/3", Some(text(103, 3000))),
        ("h/k/l", Some(text(11, 9))),
    ]);
    v.save(&[("d/5", None), ("empty", Some(Vec::new()))]);
    v
}
fn partly(room: &[Room]) -> Vec<String> {
    let some = room.iter().filter(|r| r.used > 0 && r.used < r.blobs);
    some.map(|r| r.id.clone()).collect()
}

#[test]
fn what_stays_opens_whole_and_what_no_version_needs_is_named() {
    for stays in 1..=6 {
        for anew in [false, true] {
            let mut v = made();
            let ids = v.newest(stays);
            v.look(&ids);
            let rewrite = if anew {
                partly(&v.repo.room().unwrap())
            } else {
                Vec::new()
            };
            let before: u64 = v.repo.room().unwrap().iter().map(|r| r.bytes).sum();
            let t = v.trim(&ids, &rewrite).unwrap();
            assert_eq!(t.gone.is_empty(), stays == 6, "{stays}");
            assert_eq!(t.oldest, (stays < 6).then(|| ids[stays - 1].clone()));
            assert!(anew || t.staged.packs.is_empty());
            v.done(&t, stays);
            v.whole(Repo::new(alone(1)));
            // Nothing is left over: all that is there now is needed, where packs were written anew.
            let mut next = Volume {
                repo: Repo::new(alone(1)),
                ..v
            };
            run(next
                .repo
                .load_index(next.now.index.clone(), &mut from(&next.store)))
            .unwrap();
            let ids = next.newest(stays + 1);
            next.look(&ids);
            let room = next.repo.room().unwrap();
            assert!(room.iter().all(|r| r.used > 0));
            if anew {
                assert!(partly(&room).is_empty());
                assert!(stays == 6 || room.iter().map(|r| r.bytes).sum::<u64>() < before);
            }
            // …and it goes on: a save, and another round.
            next.save(&[("d/6", Some(text(55, 4000)))]);
            next.whole(Repo::new(alone(1)));
            let ids = next.newest(1);
            next.look(&ids);
            assert!(next.trim(&ids, &[]).is_ok());
        }
    }
}

#[test]
fn stopped_anywhere_it_forgets_nothing() {
    let made = made();
    let again = || {
        let mut repo = Repo::new(alone(1));
        run(repo.load_index(made.now.index.clone(), &mut from(&made.store))).unwrap();
        Volume {
            store: made.store.clone(),
            repo,
            now: Staged {
                snapshot: made.now.snapshot.clone(),
                index: made.now.index.clone(),
                ..Staged::default()
            },
            versions: made.versions.clone(),
            ms: made.ms,
        }
    };
    let whole = {
        let mut v = again();
        let ids = v.newest(2);
        v.look(&ids);
        v.repo.room().unwrap()
    };
    let used = |r: &[Room]| r.iter().map(|r| (r.id.len(), r.used)).collect::<Vec<_>>();
    let mut stops = 0;
    for at in 1.. {
        let mut v = again();
        let ids = v.newest(2);
        // (the newest stops twice at this request, and the one before it is looked through meanwhile)
        let mut cut = false;
        for (id, at) in ids.iter().zip([at, 0]) {
            for at in [at, at] {
                cut |= run(v.repo.look(id, &mut fails(&v.store, at))).is_err();
            }
        }
        if cut {
            stops += 1;
        }
        // (a version looked through half way isn't one that may stay)
        let half = v.repo.walk.whole.len() < 2;
        assert!(!half || v.trim(&ids, &[]).is_err());
        v.look(&ids);
        let mut got = used(&v.repo.room().unwrap());
        let mut all = used(&whole);
        got.sort();
        all.sort();
        assert_eq!(got, all, "stopped at request {at}");
        let t = v.trim(&ids, &[]).unwrap();
        v.done(&t, 2);
        v.whole(Repo::new(alone(1)));
        if !cut {
            break;
        }
    }
    assert!(stops > 4, "{stops}");
}

#[test]
fn a_missing_piece_or_version_stops_all_of_it() {
    let mut v = made();
    let ids = v.newest(3);
    // A version nobody looked through; one left out in between; one that isn't the newest's.
    assert_eq!(v.trim(&ids, &[]).err(), Some(Unsupported));
    v.look(&ids);
    let gap = [ids[0].clone(), ids[2].clone()];
    assert_eq!(v.trim(&gap, &[]).err(), Some(Unsupported));
    assert_eq!(v.trim(&[], &[]).err(), Some(Unsupported));
    assert_eq!(v.trim(&ids, &["0".repeat(64)]).err(), Some(Unsupported));
    // An index that doesn't have what a version needs: nothing is said to be left over.
    let index = v.now.index.clone();
    for i in 0..index.len() {
        let mut less = index.clone();
        less.remove(i);
        run(v.repo.load_index(less, &mut from(&v.store))).unwrap();
        let r = v.trim(&ids, &[]).err();
        assert!(matches!(r, Some(MissingBlob)), "{i} {r:?}");
        assert!(v.repo.room().is_err());
        let mut new = Repo::new(alone(1));
        let mut less = index.clone();
        less.remove(i);
        run(new.load_index(less, &mut from(&v.store))).unwrap();
        let looked = ids.iter().map(|id| run(new.look(id, &mut from(&v.store))));
        assert!(looked.collect::<Result<Vec<_>>>().is_err(), "{i}");
    }
}

#[test]
fn a_piece_in_two_packs_stays_where_it_is_looked_for() {
    let mut v = made();
    // The same text saved by a browser that didn't have the newest index: in a pack of its own.
    let mut other = Repo::new(alone(1));
    let base = v.versions.last().unwrap().0.clone();
    run(other.load_index(v.now.index[..2].to_vec(), &mut from(&v.store))).unwrap();
    let again = Change {
        path: "x".into(),
        mtime_ms: 0,
        bytes: Some(text(8, 100)),
        ..Change::default()
    };
    let first = v.versions[0].0.clone();
    let twice = run(other.edit(Some(&first), vec![again], "d", 9, &mut from(&v.store))).unwrap();
    put(&mut v.store, &twice);
    let added = twice.index.last().unwrap().clone();
    for at in [0, v.now.index.len()] {
        let mut ids = v.now.index.clone();
        ids.insert(at, added.clone());
        let mut repo = Repo::new(alone(1));
        run(repo.load_index(ids.clone(), &mut from(&v.store))).unwrap();
        let stays = vec![base.clone()];
        run(repo.look(&base, &mut from(&v.store))).unwrap();
        let none = BTreeSet::new();
        let t = run(repo.trim(&stays, &none, "d", 99, &mut from(&v.store))).unwrap();
        let mut w = Volume {
            store: v.store.clone(),
            repo,
            now: Staged::default(),
            versions: v.versions.clone(),
            ms: 0,
        };
        w.done(&t, 1);
        w.whole(Repo::new(alone(1)));
    }
}

#[test]
fn under_a_later_key_with_versions_of_both() {
    for stays in 1..=5 {
        for anew in [false, true] {
            let mut v = made();
            let older = v.newest(6);
            v.repo
                .turn(alone(2), 2, "second".into(), "first", &older)
                .unwrap();
            v.save(&[("late", Some(text(77, 5000))), ("d/7", None)]);
            v.save(&[("late", Some(text(78, 5000)))]);
            let mut repo = Repo::numbered(alone(2), 2, "second".into()).unwrap();
            run(repo.newest(&v.now.snapshot, &mut from(&v.store))).unwrap();
            run(repo.load_index(v.now.index.clone(), &mut from(&v.store))).unwrap();
            v.repo = repo;
            let ids = v.newest(stays);
            v.look(&ids);
            let rewrite = if anew {
                partly(&v.repo.room().unwrap())
            } else {
                Vec::new()
            };
            let t = v.trim(&ids, &rewrite).unwrap();
            assert_eq!(t.staged.key_gen, Some(2));
            v.done(&t, stays);
            v.whole(Repo::numbered(alone(2), 2, "second".into()).unwrap());
        }
    }
}

/// What a file had once is saved again while the pack it was in waits to be deleted.
#[test]
fn a_piece_that_is_about_to_go_is_stored_again() {
    let mut v = made();
    let bytes = text(70, MIB + 5);
    v.save(&[("once", Some(bytes.clone()))]);
    v.save(&[("once", None)]);
    let old = v.now.index.clone();
    let ids = v.newest(1);
    v.look(&ids);
    let t = v.trim(&ids, &[]).unwrap();
    put(&mut v.store, &t.staged);
    let save = |index: &[String]| {
        let mut repo = Repo::new(alone(1));
        run(repo.load_index(index.to_vec(), &mut from(&v.store))).unwrap();
        let change = Change {
            path: "again".into(),
            mtime_ms: 0,
            bytes: Some(bytes.clone()),
            ..Change::default()
        };
        let base = Some(t.staged.snapshot.as_str());
        run(repo.edit(base, vec![change], "d", 99, &mut from(&v.store))).unwrap()
    };
    let size = |s: &Staged| s.objects.iter().map(|o| o.bytes.len()).sum::<usize>();
    // By the index that is in force: all of it goes up, and nothing of the old index is named.
    let right = save(&t.staged.index);
    assert!(size(&right) > MIB);
    assert!(right.index.starts_with(&t.staged.index));
    // By the one from before: the piece is there already, and the commit names index files that aren't in force.
    let late = save(&old);
    assert!(size(&late) < MIB);
    assert!(late.index.starts_with(&old) && !old.iter().all(|id| t.staged.index.contains(id)));

    put(&mut v.store, &right);
    put(&mut v.store, &late);
    for r in &t.gone {
        let name = format!("data/{}/{}", &r.id[..2], r.id);
        assert!(v.store.remove(&name).is_some());
    }
    let read = |s: &Staged| {
        let mut repo = Repo::new(alone(1));
        run(repo.load_index(s.index.clone(), &mut from(&v.store)))?;
        run(repo.read(&s.snapshot, "again", &mut from(&v.store)))
    };
    assert!(read(&right).unwrap() == bytes);
    assert_eq!(read(&late).err(), Some(MissingBlob));
}

/// Files that are in no version that stays, neither by name nor by contents, are told; the others aren't.
#[test]
fn what_only_the_versions_that_go_have() {
    let mut v = Volume::new();
    let (kept, moved) = (text(80, 3000), text(81, 3000));
    v.save(&[
        ("big/a", Some(text(82, 5000))),
        ("big/deep/b", Some(text(83, 6000))),
        ("here/gone", Some(text(84, 700))),
        ("here/kept", Some(kept)),
        ("here/changed", Some(text(85, 800))),
        ("from", Some(moved.clone())),
        ("back", Some(text(86, 900))),
        ("late", Some(text(87, 900))),
    ]);
    v.save(&[("big/a", Some(text(88, 100)))]); // (counted once, as long as it ever was)
    v.save(&[
        ("big/a", None),
        ("big/deep/b", None),
        ("here/gone", None),
        ("here/changed", Some(text(89, 800))),
        ("from", None),
        ("to", Some(moved)),
        ("back", None),
        ("late", Some(text(90, 10))),
    ]);
    v.save(&[("back", Some(text(91, 10))), ("late", None)]);
    let (stay, all) = (v.newest(2), v.newest(5));
    let lost =
        |v: &Volume, go: &[String]| run(v.repo.lost(go, &stay[0], &stay[1], &mut from(&v.store)));
    assert_eq!(lost(&v, &all[2..]).err(), Some(Unsupported));
    v.look(&stay);
    let is = |place: &str, files, bytes| Lost {
        place: place.into(),
        files,
        bytes,
    };
    assert_eq!(
        lost(&v, &all[2..]).unwrap(),
        [is("big", 2, 11_000), is("here", 1, 700)]
    );
    assert_eq!(lost(&v, &stay).unwrap(), []);
    assert_eq!(lost(&v, &[]).unwrap(), []);
    // One that can't be read is an error.
    let id = &all[3];
    v.store.remove(&format!("snapshots/{id}")).unwrap();
    assert_eq!(lost(&v, &all[2..]).err(), Some(MissingBlob));
}

#[test]
fn how_much_the_next_version_has_not_got_is_counted_by_contents() {
    let mut v = made();
    // moved to another name, a copy left where one was, a folder in a file's place and the reverse, an empty file
    let of = |v: &Volume, p: &str| v.versions.last().unwrap().1[p].clone();
    let (a, b) = (of(&v, "d/1"), of(&v, "d/2"));
    v.save(&[("d/1", None), ("m/n/1", Some(a)), ("twice", Some(b))]);
    v.save(&[("d/2", None), ("empty", None), ("h/i/j", None)]);
    v.save(&[("h/i", Some(text(20, 40))), ("e/f/g", None)]);
    v.save(&[("h/i", None), ("h/i/z", Some(text(21, 40)))]);
    let all: Vec<(String, Option<Vec<u8>>)> = v
        .versions
        .last()
        .unwrap()
        .1
        .keys()
        .map(|p| (p.clone(), None))
        .collect();
    let all: Vec<_> = all.iter().map(|(p, b)| (&**p, b.clone())).collect();
    v.save(&all);
    let mut more = 0;
    for (of, had) in &v.versions {
        for (other, has) in &v.versions {
            let less = run(v.repo.less(of, other, &mut from(&v.store))).unwrap();
            let size = |x: &[&Vec<u8>]| {
                (
                    x.len() as u64,
                    x.iter().map(|b| b.len() as u64).sum::<u64>(),
                )
            };
            let there: HashSet<&Vec<u8>> = has.values().collect();
            let gone: Vec<_> = had.values().filter(|b| !there.contains(b)).collect();
            let (all, gone) = (size(&had.values().collect::<Vec<_>>()), size(&gone));
            assert_eq!((less.files, less.bytes), all);
            // (up to half, contents that are at a second place of old too may be counted: never fewer than are gone)
            let half = |n: (u64, u64)| n.0 > all.0 / 2 || n.1 > all.1 / 2;
            let said = (less.less_files, less.less_bytes);
            assert!(said.0 >= gone.0 && said.1 >= gone.1, "{said:?} {gone:?}");
            assert_eq!(half(said), half(gone));
            assert!(!half(said) || said == gone);
            more += usize::from(half(said));
        }
    }
    assert!(more > 10, "{more}");
    let (last, one) = (
        v.versions.last().unwrap().0.clone(),
        v.versions[1].0.clone(),
    );
    for at in 1..4 {
        let mut new = Repo::new(alone(1));
        run(new.load_index(v.now.index.clone(), &mut from(&v.store))).unwrap();
        assert!(run(new.less(&one, &last, &mut fails(&v.store, at))).is_err());
    }
}

/// A folder's volume, with all that is only there: what stays keeps it, and the new state is one of a folder too.
#[test]
fn a_whole_volume_stays_one() {
    let mut v = Volume::new();
    let at = |path: &str| Change {
        path: path.into(),
        ..Change::default()
    };
    let link = |path: &str, to: &str| Change {
        link: Some(to.into()),
        ..at(path)
    };
    let dir = |path: &str, mode| Change {
        dir: Some(true),
        mode: Some(mode),
        mtime_ms: 4000,
        ..at(path)
    };
    let edit = |v: &mut Volume, list: Vec<Change>| {
        v.ms += 1000;
        let base = v.versions.last().unwrap().0.clone();
        let mut fetch = from(&v.store);
        let now = v.repo.edit(Some(&base), list, "d", v.ms, &mut fetch);
        let now = run(now).unwrap();
        put(&mut v.store, &now);
        v.versions.push((now.snapshot.clone(), Files::new()));
        v.now = now;
    };
    let large = |v: &mut Volume, path: &str, seeds: [u64; 2]| {
        let (mut ids, mut size) = (Vec::new(), 0);
        for seed in seeds {
            let part = text(seed, if seed == seeds[1] { 9 } else { MIB });
            let added = v.repo.add_whole(&part).unwrap();
            for o in &added.objects {
                v.store.insert(o.key.clone(), o.bytes.clone());
            }
            ids.extend(added.ids);
            size += part.len() as u64;
        }
        Change {
            pieces: Some(crate::tree::Pieces { ids, size }),
            mark: Some("0081;x".into()),
            ..at(path)
        }
    };
    // two large files; the one that goes shares its first piece with none, the other's first is in both versions
    let (goes, stays) = (
        large(&mut v, "goes", [201, 202]),
        large(&mut v, "stays", [203, 204]),
    );
    let old = vec![
        goes,
        stays,
        link("old link", "no such place"),
        link("moved link", "over there"),
        link("other link", "a"),
        dir("shut", 0o555),
        dir("", 0o1777),
    ];
    edit(&mut v, old);
    let next = large(&mut v, "stays", [203, 205]);
    let new = vec![
        next,
        at("goes"),
        at("old link"),
        at("moved link"),
        link("new link", "over there"),
        link("other link", "b"),
        dir("empty", 0o700),
    ];
    edit(&mut v, new);
    let (stay, all) = (v.newest(1), v.newest(3));
    v.look(&stay);
    // gone for good: the large file by the length of its pieces, and the one link that leads where no other does
    let lost = run(v
        .repo
        .lost(&all[1..2], &stay[0], &stay[0], &mut from(&v.store)));
    let is = [Lost {
        place: String::new(),
        files: 2,
        bytes: MIB as u64 + 9,
    }];
    assert_eq!(lost.unwrap(), is);
    // (first, goes, stays and three links; not there any more: goes, stays as it was, and the links to two places)
    let less = run(v.repo.less(&all[1], &all[0], &mut from(&v.store)));
    let is = Less {
        files: 6,
        bytes: 1000 + 2 * (MIB as u64 + 9),
        less_files: 4,
        less_bytes: 2 * (MIB as u64 + 9),
    };
    assert_eq!(less.unwrap(), is);

    let view = |v: &Volume, repo: &Repo, id: &str| {
        let mut fetch = from(&v.store);
        let mut all = vec![run(repo.node(id, "", &mut fetch)).unwrap().unwrap()];
        for path in ["stays", "new link", "other link", "shut", "empty", "first"] {
            all.push(run(repo.node(id, path, &mut fetch)).unwrap().expect(path));
        }
        (
            all,
            run(repo.read(id, "stays", &mut fetch)).unwrap(),
            run(repo.snapshot(id, &mut fetch)).unwrap()["whole"].clone(),
        )
    };
    let before = view(&v, &v.repo, &stay[0]);
    assert_eq!(before.2, true);
    assert_eq!(before.0[1]["mark"], "0081;x");
    let rewrite = partly(&v.repo.room().unwrap());
    assert!(!rewrite.is_empty());
    let t = v.trim(&stay, &rewrite).unwrap();
    v.done(&t, 1);
    let mut repo = Repo::new(alone(1));
    run(repo.load_index(v.now.index.clone(), &mut from(&v.store))).unwrap();
    for (id, _) in &v.versions {
        assert_eq!(view(&v, &repo, id), before);
    }
    // the piece that only the old version had is gone, and the one it shared with what stays is there
    let name = |seed, len| hash(&text(seed, len));
    assert_eq!(
        repo.missing(&[name(201, MIB), name(203, MIB), name(204, 9), name(205, 9)]),
        [0, 2]
    );
    // (with a part of a file on its way none of it is done)
    v.repo = repo;
    v.look(&stay);
    v.repo.add(&text(206, 5)).unwrap();
    assert_eq!(v.trim(&stay, &[]).err(), Some(BadPieces));
    v.repo.let_go();
    assert!(v.trim(&stay, &[]).is_ok());

    // My files' own volume stays what it is
    let mut v = made();
    let ids = v.newest(2);
    v.look(&ids);
    let t = v.trim(&ids, &[]).unwrap();
    v.done(&t, 2);
    let now = v.now.snapshot.clone();
    assert_eq!(
        run(v.repo.snapshot(&now, &mut from(&v.store))).unwrap()["whole"],
        Value::Null
    );
}
