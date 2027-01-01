//! Links, and the rights and times of folders (Change.link, Change.dir).
use sagebrush_cloud_core::{Change, Error, Key, Repo, Result, Staged};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    future::Future,
    pin::pin,
    task::{Context, Poll, Waker},
};

type Store = BTreeMap<String, Vec<u8>>;
fn run<T>(f: impl Future<Output = Result<T>>) -> Result<T> {
    let Poll::Ready(r) = pin!(f).poll(&mut Context::from_waker(Waker::noop())) else {
        panic!("a fetch from memory never waits")
    };
    r
}
fn get(store: &Store, key: &str) -> Result<Vec<u8>> {
    let (key, part) = key.split_once('#').unwrap_or((key, ""));
    let b = store.get(key).ok_or(Error::MissingBlob)?;
    Ok(match part.split_once('-') {
        None => b.clone(),
        Some((a, z)) => b[a.parse().unwrap()..=z.parse().unwrap()].to_vec(),
    })
}

struct Volume {
    repo: Repo,
    store: Store,
    head: Option<String>,
}
impl Volume {
    fn new() -> Self {
        Self {
            repo: Repo::new(Key::alone(&[1; 64]).unwrap()),
            store: Store::new(),
            head: None,
        }
    }
    fn edit(&mut self, changes: Vec<Change>) -> Result<Staged> {
        let (store, head) = (&self.store, self.head.clone());
        let mut fetch = async |key: String| get(store, &key);
        let edit = self.repo.edit(head.as_deref(), changes, "", 0, &mut fetch);
        run(edit)
    }
    fn save(&mut self, changes: Vec<Change>) {
        let staged = self.edit(changes).unwrap();
        for o in staged.objects {
            self.store.insert(o.key, o.bytes);
        }
        self.head = Some(staged.snapshot);
        // (as another process finds it)
        let mut repo = Repo::new(Key::alone(&[1; 64]).unwrap());
        let mut fetch = async |key: String| get(&self.store, &key);
        run(repo.load_index(staged.index, &mut fetch)).unwrap();
        self.repo = repo;
    }
    fn whole(&self) -> bool {
        let mut fetch = async |key: String| get(&self.store, &key);
        let id = self.head.as_deref().unwrap();
        run(self.repo.snapshot(id, &mut fetch)).unwrap()["whole"] == true
    }
    fn node(&self, path: &str) -> Option<Value> {
        let mut fetch = async |key: String| get(&self.store, &key);
        run(self
            .repo
            .node(self.head.as_deref().unwrap(), path, &mut fetch))
        .unwrap()
    }
    /// Every path there is, a folder's with a / after it.
    fn all(&self) -> Vec<String> {
        let mut fetch = async |key: String| get(&self.store, &key);
        let (mut out, mut dirs) = (Vec::new(), vec![String::new()]);
        while let Some(dir) = dirs.pop() {
            let id = self.head.as_deref().unwrap();
            for n in run(self.repo.list(id, &dir, &mut fetch)).unwrap() {
                let path = format!("{dir}{}", n["name"].as_str().unwrap());
                assert_eq!(self.node(&path).as_ref(), Some(&n), "{path}");
                if n["type"] == "dir" {
                    dirs.push(format!("{path}/"));
                    out.push(format!("{path}/"));
                } else {
                    out.push(path);
                }
            }
        }
        out.sort();
        out
    }
}
fn gone(path: &str) -> Change {
    Change {
        path: path.into(),
        mtime_ms: 5,
        mode: None,
        from: None,
        of: None,
        pieces: None,
        link: None,
        dir: None,
        mark: None,
        folder: None,
        bytes: None,
    }
}
fn file(path: &str) -> Change {
    Change {
        bytes: Some(path.into()),
        ..gone(path)
    }
}
fn link(path: &str, to: &str) -> Change {
    Change {
        link: Some(to.into()),
        ..gone(path)
    }
}
fn dir(path: &str, there: bool) -> Change {
    Change {
        dir: Some(there),
        ..gone(path)
    }
}
fn with(path: &str, mode: u32, mtime_ms: i64) -> Change {
    Change {
        mode: Some(mode),
        mtime_ms,
        ..dir(path, true)
    }
}

#[test]
fn each_comes_back_as_it_was() {
    let mut v = Volume::new();
    v.save(vec![
        // (a folder nobody may write in: said before what is in it, all the same)
        with("shut", 0o555, -1_500),
        file("shut/in it"),
        with("empty", 0o700, 1_700_000_000_123),
        with("", 0o1777, -86_400_001),
        link("shut/beside", "in it"),
        link("out", "../../elsewhere/\u{fc} \"x\"\\n"),
        link("root", "/"),
        Change {
            mtime_ms: -1,
            ..link("nothing", "no such file")
        },
    ]);
    assert!(v.whole());
    assert_eq!(
        v.all(),
        [
            "empty/",
            "nothing",
            "out",
            "root",
            "shut/",
            "shut/beside",
            "shut/in it"
        ]
    );
    let is = |path: &str, mode: u32, ms: i64| {
        let n = v.node(path).unwrap();
        assert_eq!(
            (&n["type"], &n["mode"], &n["mtime_ms"]),
            (&json!("dir"), &json!(mode), &json!(ms)),
            "{path}"
        );
    };
    is("", 0o1777, -86_400_001);
    is("shut", 0o555, -1_500);
    is("empty", 0o700, 1_700_000_000_123);
    for (path, to, ms) in [
        ("shut/beside", "in it", 5),
        ("out", "../../elsewhere/\u{fc} \"x\"\\n", 5),
        ("root", "/", 5),
        ("nothing", "no such file", -1),
    ] {
        let n = v.node(path).unwrap();
        assert_eq!(
            (&n["type"], &n["target"], &n["mtime_ms"]),
            (&json!("symlink"), &json!(to), &json!(ms)),
            "{path}"
        );
    }
    assert_eq!(v.node("shut/no"), None);
    assert_eq!(v.node("out/no"), None);
    // (a link has no bytes: what it leads to is never read for it)
    let id = v.head.clone().unwrap();
    let mut fetch = async |key: String| get(&v.store, &key);
    assert_eq!(
        run(v.repo.read(&id, "shut/beside", &mut fetch)),
        Err(Error::Unsupported)
    );
}

#[test]
fn a_volume_says_so_from_the_first_one_on() {
    let mut v = Volume::new();
    v.save(vec![file("a"), file("d/b")]);
    assert!(!v.whole());
    v.save(vec![dir("no such folder", false), gone("a")]);
    assert!(!v.whole());
    v.save(vec![link("l", "d")]);
    assert!(v.whole());
    v.save(vec![gone("l"), file("c")]);
    assert!(v.whole());
    let mut v = Volume::new();
    v.save(vec![file("a")]);
    v.save(vec![dir("e", true)]);
    assert!(v.whole());
}

#[test]
fn folders_go_and_stay() {
    let mut v = Volume::new();
    v.save(vec![
        file("a/x"),
        file("b/x"),
        dir("c/d", true),
        dir("c", true),
        file("e/f/x"),
    ]);
    // (emptied: it goes with its last file unless it's said to be there)
    v.save(vec![
        gone("a/x"),
        gone("b/x"),
        with("b", 0o750, 7),
        gone("e/f/x"),
        dir("e", true),
    ]);
    assert_eq!(v.all(), ["b/", "c/", "c/d/", "e/"]);
    assert_eq!(v.node("b").unwrap()["mode"], 0o750);
    // (one that isn't empty isn't taken away; and as one batch, whatever its order, both go)
    assert!(matches!(
        v.edit(vec![dir("c", false)]),
        Err(Error::Unsupported)
    ));
    v.save(vec![dir("c", false), dir("c/d", false)]);
    assert_eq!(v.all(), ["b/", "e/"]);
    v.save(vec![file("b/new")]);
    assert_eq!(v.node("b").unwrap()["mode"], 0o750);
    assert!(matches!(
        v.edit(vec![dir("b", false)]),
        Err(Error::Unsupported)
    ));
    v.save(vec![
        gone("b/new"),
        dir("b", false),
        dir("e", false),
        dir("never", false),
    ]);
    assert_eq!(v.all(), Vec::<String>::new());
}

#[test]
fn one_becomes_another() {
    let mut v = Volume::new();
    v.save(vec![
        file("a"),
        link("l", "a"),
        dir("d", true),
        dir("e/f", true),
        file("g/x"),
        link("m", "a"),
    ]);
    v.save(vec![
        dir("a", true),
        file("a/x"),
        dir("l", true),
        link("d", "a"),
        dir("e/f", false),
        file("e"),
        gone("g/x"),
        link("g", "a"),
        file("m"),
    ]);
    assert_eq!(v.all(), ["a/", "a/x", "d", "e", "g", "l/", "m"]);
    let kind = |p: &str| v.node(p).unwrap()["type"].clone();
    assert_eq!(
        [kind("d"), kind("e"), kind("g"), kind("m")],
        ["symlink", "file", "symlink", "file"]
    );
    // (what is still in a folder never goes for a file, a link or a word)
    for c in [file("a"), link("a", "x"), gone("a")] {
        assert!(matches!(v.edit(vec![c]), Err(Error::Unsupported)));
    }
    // (nor is anything put in what a link leads to)
    assert!(matches!(v.edit(vec![file("d/x")]), Err(Error::Unsupported)));
    assert!(matches!(
        v.edit(vec![dir("d/x", true)]),
        Err(Error::Unsupported)
    ));
}

#[test]
fn nonsense_is_refused() {
    let mut v = Volume::new();
    let both = |f: fn(&mut Change)| {
        let mut c = link("a", "b");
        f(&mut c);
        c
    };
    for c in [
        link("a", ""),
        link("a", "b\0c"),
        link("", "a"),
        dir("", false),
        file(""),
        dir("a/../b", true),
        with("a", 0o10000, 0),
        both(|c| c.dir = Some(true)),
        both(|c| c.bytes = Some(vec![])),
        both(|c| c.from = Some("x".into())),
    ] {
        assert!(matches!(v.edit(vec![c]), Err(Error::Unsupported)));
    }
}

#[test]
fn a_file_s_mark() {
    let mut v = Volume::new();
    let mark = "0083;5f1d2c3b;Browser;";
    let marked = |path: &str, mark: &str| Change {
        mark: Some(mark.into()),
        ..file(path)
    };
    let of = |v: &Volume, path: &str| {
        let mut fetch = async |key: String| get(&v.store, &key);
        let id = v.head.as_deref().unwrap();
        let n = run(v.repo.node(id, path, &mut fetch)).unwrap().unwrap();
        let (dir, name) = path.rsplit_once('/').unwrap_or(("", path));
        let listed = run(v.repo.list(id, dir, &mut fetch)).unwrap();
        assert!(listed.iter().any(|x| x["name"] == name && *x == n));
        n["mark"].as_str().map(str::to_owned)
    };
    let from = |path: &str, from: &str, mark: Option<&str>| Change {
        path: path.into(),
        from: Some(from.into()),
        mark: mark.map(Into::into),
        ..Change::default()
    };
    v.save(vec![marked("d/a", mark), file("b")]);
    assert_eq!((of(&v, "d/a").as_deref(), of(&v, "b")), (Some(mark), None));
    // (it goes along with a file that moves, unless something else is said of it; and not with a new one there)
    v.save(vec![
        from("c", "d/a", None),
        from("e", "d/a", Some("")),
        from("b", "b", Some("x")),
        file("d/a"),
    ]);
    let now = ["c", "e", "b", "d/a"].map(|p| of(&v, p));
    let now = now.each_ref().map(|m| m.as_deref());
    assert_eq!(now, [Some(mark), None, Some("x"), None]);
    assert!(v.edit(vec![marked("f", &"m".repeat(1024))]).is_ok());
    for bad in [
        marked("f", &"m".repeat(1025)),
        Change {
            mark: Some("m".into()),
            ..link("f", "a")
        },
        Change {
            mark: Some("m".into()),
            ..dir("g", true)
        },
        Change {
            mark: Some("m".into()),
            ..gone("b")
        },
    ] {
        assert_eq!(v.edit(vec![bad]).err(), Some(Error::Unsupported));
    }
}

// A `folder` says nothing of rights and times: not in a whole volume, nor in the batch that makes it one.
#[test]
fn the_other_kind_of_folder_stays_out() {
    let folder = |path: &str, there: bool| Change {
        folder: Some(there),
        ..gone(path)
    };
    let mut v = Volume::new();
    v.save(vec![file("a/x"), folder("e", true)]);
    assert!(!v.whole());
    assert_eq!(v.all(), ["a/", "a/x", "e/"]);
    for batch in [
        vec![folder("n", true), with("m", 0o700, 1)],
        vec![folder("n", true), link("l", "x")],
        vec![Change {
            dir: Some(true),
            ..folder("n", true)
        }],
    ] {
        assert!(matches!(v.edit(batch), Err(Error::Unsupported)));
    }
    v.save(vec![with("m", 0o700, 1)]);
    assert!(v.whole());
    assert_eq!(v.all(), ["a/", "a/x", "e/", "m/"]);
    for there in [true, false] {
        assert!(matches!(
            v.edit(vec![folder("e", there)]),
            Err(Error::Unsupported)
        ));
    }
}
