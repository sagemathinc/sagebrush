//! The keys of one volume. A volume begins with key 1, and has a new one, with a higher number, each time its owner's keys
//! change: what is written from then on is sealed with that one, and what was there stays as it is, under the key it had.
//!
//! Every snapshot written under a key after the first says so, inside its sealed part: the key's number, its print, and
//! the name of one sealed list of what was before. That list holds the older keys themselves, each with its number and
//! print, and by name every older index file and snapshot with the number of its key. So which key opens an object is
//! always said by the volume's newest snapshot, never found out by trying one key after another: an object under an older
//! key that the list doesn't name isn't the volume's.
//!
//! A print is the caller's: what it knows a key by, compared here and never made.
use crate::{Error::*, Fetch, Key, Result, hash, pack, valid_id};
use base64::{Engine, engine::general_purpose::STANDARD as BASE64};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use zeroize::{Zeroize, Zeroizing};

/// The number a volume's first key has: what says nothing of its key is under this one.
pub const FIRST: u64 = 1;
/// A list is filled up to a multiple of this, so that its size tells little of how much was before.
const EVEN: usize = 64 * 1024;

/// What a snapshot says of its key.
#[derive(Clone, Deserialize, Serialize)]
pub struct Said {
    number: u64,
    print: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    before: Option<String>,
}

// A key as text, cleared when it is let go of.
#[derive(Deserialize, Serialize)]
struct Secret(String);
impl Drop for Secret {
    fn drop(&mut self) {
        self.0.zeroize();
    }
}

#[derive(Deserialize, Serialize)]
struct Older {
    number: u64,
    print: String,
    key: Secret,
    index: BTreeSet<String>,
    snapshots: BTreeSet<String>,
}
#[derive(Deserialize, Serialize)]
struct List {
    version: u32,
    keys: Vec<Older>,
}

struct Known {
    key: Key,
    print: String,
}

pub struct Keys {
    key: Key,
    number: u64,
    print: Option<String>,
    older: BTreeMap<u64, Known>,
    // Of each older index file and snapshot, the number of its key.
    index: HashMap<String, u64>,
    snapshots: HashMap<String, u64>,
    // The name of the list; and its bytes, until the volume's newest snapshot is found to name it.
    before: Option<String>,
    made: Option<Vec<u8>>,
    // Whether the newest snapshot's word on all this was read (the first key has none).
    read: bool,
}

impl Keys {
    pub fn first(key: Key) -> Self {
        Self::at(key, FIRST, None)
    }
    pub fn numbered(key: Key, number: u64, print: String) -> Result<Self> {
        if number < FIRST || print.is_empty() {
            return Err(BadKey);
        }
        Ok(Self::at(key, number, Some(print)))
    }
    fn at(key: Key, number: u64, print: Option<String>) -> Self {
        Self {
            key,
            number,
            print,
            older: BTreeMap::new(),
            index: HashMap::new(),
            snapshots: HashMap::new(),
            before: None,
            made: None,
            read: number == FIRST,
        }
    }

    /// What is written is sealed with this one.
    pub fn current(&self) -> &Key {
        &self.key
    }
    pub fn number(&self) -> u64 {
        self.number
    }
    pub fn numbered_key(&self, number: u64) -> Result<&Key> {
        if number == self.number {
            return Ok(&self.key);
        }
        Ok(&self.older.get(&number).ok_or(OtherKey)?.key)
    }
    pub fn of_index(&self, id: &str) -> u64 {
        self.index.get(id).copied().unwrap_or(self.number)
    }
    pub fn of_snapshot(&self, id: &str) -> u64 {
        self.snapshots.get(id).copied().unwrap_or(self.number)
    }
    /// The older keys, by number, each with its print.
    pub fn before(&self) -> impl Iterator<Item = (u64, &str)> {
        self.older.iter().map(|(n, k)| (*n, k.print.as_str()))
    }
    /// Index files are read only once it is known which are older.
    pub fn ready(&self) -> Result<()> {
        if self.read { Ok(()) } else { Err(Unsupported) }
    }

    /// Whether a snapshot's own word on its key is that of the key that opened it.
    pub fn check(&self, number: u64, said: Option<&Said>) -> Result<()> {
        let print = if number == self.number {
            self.print.as_deref()
        } else {
            self.older.get(&number).map(|k| k.print.as_str())
        };
        let right = match said {
            None => number == FIRST,
            Some(s) => s.number == number && number != FIRST && print == Some(s.print.as_str()),
        };
        if right { Ok(()) } else { Err(OtherKey) }
    }
    /// What a snapshot written now has to say.
    pub fn say(&self) -> Option<Said> {
        (self.number != FIRST).then(|| Said {
            number: self.number,
            print: self.print.clone().unwrap_or_default(),
            before: self.before.clone(),
        })
    }
    /// The same in the clear, for the store: the key's number, and the list's name.
    pub fn named(&self) -> Option<(u64, Option<String>)> {
        (self.number != FIRST).then(|| (self.number, self.before.clone()))
    }
    /// The list, for as long as it may not be stored yet.
    pub fn unstored(&self) -> Option<&[u8]> {
        self.made.as_deref()
    }

    /// The volume's newest snapshot: the only one whose word on the older keys counts. It has to be under the current key.
    pub async fn newest(&mut self, id: &str, fetch: &mut impl Fetch) -> Result<()> {
        #[derive(Deserialize)]
        struct Newest {
            sagebrush_key: Option<Said>,
        }
        let data = pack::checked(fetch, "snapshots", id).await?;
        // (whole, by its name, and not this key's: another's)
        let plain = self.key.unseal(&data).map_err(|_| OtherKey)?;
        let said = pack::json::<Newest>(&plain)?.sagebrush_key;
        self.check(self.number, said.as_ref())?;
        let before = said.and_then(|s| s.before);
        if self.read && before == self.before {
            self.made = None;
            return Ok(());
        }
        let (mut older, mut index, mut snapshots) =
            (BTreeMap::new(), HashMap::new(), HashMap::new());
        if let Some(id) = &before {
            let data = pack::checked(fetch, "before", id).await?;
            let plain = Zeroizing::new(self.key.unseal(&data)?);
            let list: List = serde_json::from_slice(&plain)?;
            if list.version != 1 {
                return Err(Unsupported);
            }
            for k in list.keys {
                let master = Zeroizing::new(BASE64.decode(&k.key.0).map_err(|_| CorruptBlob)?);
                let known = Known {
                    key: Key::alone(&master).map_err(|_| CorruptBlob)?,
                    print: k.print,
                };
                let mut fits = k.number >= FIRST && k.number < self.number;
                fits &= !known.print.is_empty() && older.insert(k.number, known).is_none();
                for (all, ids) in [(&mut index, k.index), (&mut snapshots, k.snapshots)] {
                    for id in ids {
                        fits &= valid_id(&id) && all.insert(id, k.number).is_none();
                    }
                }
                if !fits {
                    return Err(CorruptBlob);
                }
            }
        }
        (self.older, self.index, self.snapshots) = (older, index, snapshots);
        (self.before, self.made, self.read) = (before, None, true);
        Ok(())
    }

    /// From here on what is written is under `key`. `was`: the print of the key until now. `index`, `snapshots`: all of
    /// the volume's that are there now.
    pub fn turn(
        &mut self,
        key: Key,
        number: u64,
        print: String,
        was: &str,
        index: &[String],
        snapshots: &[String],
    ) -> Result<()> {
        self.ready()?;
        if number <= self.number
            || print.is_empty()
            || was.is_empty()
            || self.print.as_deref().is_some_and(|p| p != was)
        {
            return Err(BadKey);
        }
        if !index.iter().chain(snapshots).all(|id| valid_id(id)) {
            return Err(Unsupported);
        }
        let mut next = Self::at(key, number, Some(print));
        let numbers = |had: &HashMap<String, u64>, now: &[String]| {
            let mut all = had.clone();
            for id in now {
                all.entry(id.clone()).or_insert(self.number);
            }
            all
        };
        next.index = numbers(&self.index, index);
        next.snapshots = numbers(&self.snapshots, snapshots);
        let names = |all: &HashMap<String, u64>, n: u64| -> BTreeSet<String> {
            let its = all.iter().filter(|(_, m)| **m == n);
            its.map(|(id, _)| id.clone()).collect()
        };
        let row = |n: u64, print: &str, key: &Key| Older {
            number: n,
            print: print.into(),
            key: Secret(BASE64.encode(&*key.master())),
            index: names(&next.index, n),
            snapshots: names(&next.snapshots, n),
        };
        let mut keys: Vec<Older> = self
            .older
            .iter()
            .map(|(n, k)| row(*n, &k.print, &k.key))
            .collect();
        keys.push(row(self.number, was, &self.key));
        let mut plain = Zeroizing::new(serde_json::to_vec(&List { version: 1, keys })?);
        let even = plain.len().next_multiple_of(EVEN);
        plain.resize(even, b' ');
        let sealed = next.key.seal(&plain)?;
        next.before = Some(hash(&sealed));
        next.made = Some(sealed);
        next.read = true;
        // (nothing fails from here on)
        next.older = std::mem::take(&mut self.older);
        let (number, was) = (self.number, was.to_owned());
        let old = std::mem::replace(self, next);
        let known = Known {
            key: old.key,
            print: was,
        };
        self.older.insert(number, known);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Change, Repo, Staged};
    use serde_json::{Value, json};
    use std::{
        future::Future,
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
    fn put(store: &mut Store, staged: &Staged) {
        for o in &staged.objects {
            assert_eq!(hash(&o.bytes), o.sha256);
            store.insert(o.key.clone(), o.bytes.clone());
        }
    }
    fn alone(seed: u8) -> Key {
        Key::alone(&[seed; 64]).unwrap()
    }
    fn write(
        repo: &mut Repo,
        store: &mut Store,
        base: Option<&str>,
        path: &str,
        text: &str,
    ) -> Staged {
        let change = Change {
            path: path.into(),
            mtime_ms: 0,
            mode: None,
            from: None,
            of: None,
            pieces: None,
            link: None,
            dir: None,
            mark: None,
            folder: None,
            bytes: Some(text.into()),
        };
        let staged = run(repo.edit(base, vec![change], "", 0, &mut at(store))).unwrap();
        put(store, &staged);
        staged
    }
    fn read(repo: &Repo, store: &Store, id: &str, path: &str) -> Result<String> {
        Ok(String::from_utf8(run(repo.read(id, path, &mut at(store)))?).unwrap())
    }
    /// The volume as another browser opens it.
    fn opened(store: &Store, key: Key, number: u64, print: &str, now: &Staged) -> Result<Repo> {
        let mut repo = Repo::numbered(key, number, print.into())?;
        run(repo.newest(&now.snapshot, &mut at(store)))?;
        run(repo.load_index(now.index.clone(), &mut at(store)))?;
        Ok(repo)
    }
    fn role<'a>(staged: &'a Staged, role: &str) -> Vec<&'a str> {
        let its = staged.objects.iter().filter(|o| o.role == role);
        its.map(|o| o.sha256.as_str()).collect()
    }
    fn plain(store: &Store, key: &Key, name: &str) -> Value {
        serde_json::from_slice(&key.unseal(&store[name]).unwrap()).unwrap()
    }

    /// Two saves under the first key, then one under the second.
    fn turned() -> (Store, Repo, [Staged; 3]) {
        let mut store = Store::new();
        let mut repo = Repo::new(alone(1));
        let a = write(&mut repo, &mut store, None, "a", "one");
        let b = write(&mut repo, &mut store, Some(&a.snapshot), "a", "two");
        let older = [a.snapshot.clone(), b.snapshot.clone()];
        repo.turn(alone(2), 2, "second".into(), "first", &older)
            .unwrap();
        let c = write(&mut repo, &mut store, Some(&b.snapshot), "b", "three");
        (store, repo, [a, b, c])
    }

    #[test]
    fn what_was_before_opens_and_what_comes_after_needs_the_new_key() {
        let (store, _, [a, b, c]) = turned();
        let repo = opened(&store, alone(2), 2, "second", &c).unwrap();
        assert_eq!(repo.numbers(), (2, vec![(1, "first".into())]));
        assert_eq!(read(&repo, &store, &a.snapshot, "a").unwrap(), "one");
        assert_eq!(read(&repo, &store, &b.snapshot, "a").unwrap(), "two");
        assert_eq!(read(&repo, &store, &c.snapshot, "a").unwrap(), "two");
        assert_eq!(read(&repo, &store, &c.snapshot, "b").unwrap(), "three");
        let diff = run(repo.diff(Some(&b.snapshot), &c.snapshot, &mut at(&store))).unwrap();
        assert_eq!((diff.len(), &diff[0]["path"]), (1, &json!("b")));
        let snapshot = |id| run(repo.snapshot(id, &mut at(&store))).unwrap();
        assert_eq!(snapshot(&c.snapshot)["key"], json!(2));
        assert_eq!(snapshot(&b.snapshot).get("key"), None);
        // Who has the first key alone: nothing of what was written after it.
        let mut old = Repo::new(alone(1));
        assert_eq!(run(old.newest(&c.snapshot, &mut at(&store))), Err(OtherKey));
        assert!(run(old.load_index(c.index.clone(), &mut at(&store))).is_err());
        run(old.load_index(b.index.clone(), &mut at(&store))).unwrap();
        assert!(read(&old, &store, &c.snapshot, "b").is_err());
        for (name, bytes) in &store {
            let id = name.rsplit('/').next().unwrap();
            let after = c.objects.iter().any(|o| o.sha256 == id);
            if !name.starts_with("data/") {
                assert_eq!(alone(1).unseal(bytes).is_err(), after, "{name}");
            }
        }
    }

    #[test]
    fn a_volume_that_never_turned_says_nothing_of_keys() {
        let (store, _, [a, b, c]) = turned();
        assert_eq!([&a, &b, &c].map(|s| role(s, "before").len()), [0, 0, 1]);
        assert_eq!([&a, &b, &c].map(|s| s.key_gen), [None, None, Some(2)]);
        assert_eq!(a.before, None);
        assert_eq!(c.before.as_deref(), Some(role(&c, "before")[0]));
        for s in [&a, &b] {
            let said = plain(&store, &alone(1), &format!("snapshots/{}", s.snapshot));
            assert_eq!(said.get("sagebrush_key"), None);
        }
    }

    #[test]
    fn another_number_or_print_is_refused() {
        let (store, _, [_, b, c]) = turned();
        for (number, print) in [(3, "second"), (2, "other")] {
            let r = opened(&store, alone(2), number, print, &c);
            assert_eq!(r.err(), Some(OtherKey), "{number} {print}");
        }
        assert_eq!(
            opened(&store, alone(3), 2, "second", &c).err(),
            Some(OtherKey)
        );
        assert_eq!(Repo::numbered(alone(2), 0, "x".into()).err(), Some(BadKey));
        // A newest snapshot under an older key, made by who has only that one, is never taken for the newest.
        assert_eq!(
            opened(&store, alone(2), 2, "second", &b).err(),
            Some(OtherKey)
        );
        // Nothing is read before the newest snapshot has said what is older.
        let mut repo = Repo::numbered(alone(2), 2, "second".into()).unwrap();
        let ids = c.index.clone();
        assert_eq!(run(repo.load_index(ids, &mut at(&store))), Err(Unsupported));
        let r = run(repo.snapshot(&c.snapshot, &mut at(&store)));
        assert_eq!(r.err(), Some(Unsupported));
    }

    #[test]
    fn an_older_object_the_list_leaves_out_is_not_opened() {
        let mut store = Store::new();
        let mut repo = Repo::new(alone(1));
        let a = write(&mut repo, &mut store, None, "a", "one");
        let b = write(&mut repo, &mut store, Some(&a.snapshot), "a", "two");
        // Made by who has the old key, after the turn.
        let mut theirs = Repo::new(alone(1));
        let forged = write(&mut theirs, &mut store, None, "a", "forged");
        repo.turn(alone(2), 2, "second".into(), "first", &[b.snapshot.clone()])
            .unwrap();
        let mut c = write(&mut repo, &mut store, Some(&b.snapshot), "b", "three");
        let repo = opened(&store, alone(2), 2, "second", &c).unwrap();
        assert_eq!(read(&repo, &store, &b.snapshot, "a").unwrap(), "two");
        for id in [&a.snapshot, &forged.snapshot] {
            assert_eq!(read(&repo, &store, id, "a"), Err(CorruptBlob));
        }
        c.index.extend(forged.index);
        let r = opened(&store, alone(2), 2, "second", &c);
        assert_eq!(r.err(), Some(CorruptBlob));
    }

    #[test]
    fn the_list_goes_with_each_save_until_one_is_the_newest() {
        let (mut store, mut repo, [_, b, c]) = turned();
        // (the first one didn't get through: the same turn once more, on the same base)
        let again = write(&mut repo, &mut store, Some(&b.snapshot), "b", "again");
        assert_eq!(role(&again, "before"), role(&c, "before"));
        run(repo.newest(&again.snapshot, &mut at(&store))).unwrap();
        let more = write(&mut repo, &mut store, Some(&again.snapshot), "d", "four");
        assert!(role(&more, "before").is_empty());
        let repo = opened(&store, alone(2), 2, "second", &more).unwrap();
        assert_eq!(read(&repo, &store, &b.snapshot, "a").unwrap(), "two");
        assert_eq!(read(&repo, &store, &more.snapshot, "d").unwrap(), "four");
        let name = format!("before/{}", role(&c, "before")[0]);
        assert_eq!((store[&name].len() - 32) % EVEN, 0);
    }

    // Three keys, and all index files made one: each pack is still opened with its own.
    #[test]
    fn twice_and_with_one_index() {
        let (mut store, _, [a, b, c]) = turned();
        let mut repo = opened(&store, alone(2), 2, "second", &c).unwrap();
        for (number, was) in [(2, "second"), (5, "other")] {
            let r = repo.turn(alone(5), number, "fifth".into(), was, &[]);
            assert_eq!(r, Err(BadKey));
        }
        let older = [c.snapshot.clone()];
        repo.turn(alone(5), 5, "fifth".into(), "second", &older)
            .unwrap();
        let d = write(&mut repo, &mut store, Some(&c.snapshot), "d", "four");
        let mut repo = opened(&store, alone(5), 5, "fifth", &d).unwrap();
        let before = vec![(1, "first".into()), (2, "second".into())];
        assert_eq!(repo.numbers(), (5, before));
        let one = run(repo.merge_index(&d.index, &mut at(&store))).unwrap();
        let id = hash(&one);
        store.insert(format!("index/{id}"), one);
        run(repo.load_index(vec![id.clone()], &mut at(&store))).unwrap();
        let e = write(&mut repo, &mut store, Some(&d.snapshot), "e", "five");
        assert_eq!(e.index[0], id);
        let repo = opened(&store, alone(5), 5, "fifth", &e).unwrap();
        for (path, text) in [("a", "two"), ("b", "three"), ("d", "four"), ("e", "five")] {
            assert_eq!(read(&repo, &store, &e.snapshot, path).unwrap(), text);
        }
        for (s, text) in [(&a, "one"), (&b, "two"), (&c, "two")] {
            assert_eq!(read(&repo, &store, &s.snapshot, "a").unwrap(), text);
        }
    }

    // An older index file can't say that a pack is under a newer key than its own.
    #[test]
    fn an_index_file_names_no_newer_key() {
        let mut store = Store::new();
        let bytes = alone(1)
            .seal(
                json!({"packs": [{"id": hash(b"p"), "key": 2, "blobs": []}]})
                    .to_string()
                    .as_bytes(),
            )
            .unwrap();
        let id = hash(&bytes);
        store.insert(format!("index/{id}"), bytes);
        let mut repo = Repo::new(alone(1));
        let r = run(repo.load_index(vec![id], &mut at(&store)));
        assert_eq!(r, Err(CorruptBlob));
    }

    // A list is refused whole when any of it can't be right.
    #[test]
    fn a_bad_list() {
        let (mut store, _, [_, _, c]) = turned();
        let name = format!("before/{}", role(&c, "before")[0]);
        let good = plain(&store, &alone(2), &name);
        let snapshot = plain(&store, &alone(2), &format!("snapshots/{}", c.snapshot));
        let row = good["keys"][0].clone();
        let with = |field: &str, value: Value| {
            let mut row = row.clone();
            row[field] = value;
            json!({"version": 1, "keys": [row]})
        };
        for (list, error) in [
            (good.clone(), None),
            (json!({"version": 2, "keys": []}), Some(Unsupported)),
            (json!({"version": 1, "keys": [row, row]}), Some(CorruptBlob)),
            (with("number", json!(0)), Some(CorruptBlob)),
            (with("number", json!(2)), Some(CorruptBlob)),
            (with("print", json!("")), Some(CorruptBlob)),
            (with("key", json!("AAAA")), Some(CorruptBlob)),
            (with("index", json!(["../x"])), Some(CorruptBlob)),
        ] {
            let bytes = alone(2).seal(list.to_string().as_bytes()).unwrap();
            let mut snapshot = snapshot.clone();
            snapshot["sagebrush_key"]["before"] = json!(hash(&bytes));
            store.insert(format!("before/{}", hash(&bytes)), bytes);
            let bytes = alone(2).seal(snapshot.to_string().as_bytes()).unwrap();
            let id = hash(&bytes);
            store.insert(format!("snapshots/{id}"), bytes);
            let mut repo = Repo::numbered(alone(2), 2, "second".into()).unwrap();
            let r = run(repo.newest(&id, &mut at(&store)));
            assert_eq!(r.err(), error, "{list}");
        }
    }

    #[test]
    fn an_empty_volume_turns() {
        let mut store = Store::new();
        let mut repo = Repo::new(alone(1));
        repo.turn(alone(2), 2, "second".into(), "first", &[])
            .unwrap();
        let a = write(&mut repo, &mut store, None, "a", "one");
        let repo = opened(&store, alone(2), 2, "second", &a).unwrap();
        assert_eq!(read(&repo, &store, &a.snapshot, "a").unwrap(), "one");
    }
}
