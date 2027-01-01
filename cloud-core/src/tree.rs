use crate::{
    Error::*,
    Fetch, Key, Result,
    keys::{FIRST, Keys, Said},
    pack::{self, Cache, End, Index, Kind, MIB, Proof, Small, Staged, Writer},
    valid_id,
};
use base64::{Engine, engine::general_purpose::STANDARD as BASE64};
use jiff::Timestamp;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::ops::Range;
use std::sync::{Arc, Mutex, PoisonError};

mod parts;
pub use parts::{Added, Piece, Pieces};
mod trim;

const VOLUME: &str = "/volume";
/// What a snapshot says it is of once a link, or the rights and time of a folder, were put in it by name (Change). A core that
/// doesn't know those refuses it by this (Unsupported), where it would have left them out without a word.
const FOLDER: &str = "/folder";
const FILE_LIMIT: usize = 64 * MIB; // cloud-core.ts MAX_FILE_BYTES

fn time(ms: i64) -> Result<String> {
    Ok(Timestamp::from_millisecond(ms)
        .map_err(|_| Unsupported)?
        .to_string())
}
fn millis(s: &str) -> Result<i64> {
    Ok(s.parse::<Timestamp>()
        .map_err(|_| CorruptBlob)?
        .as_millisecond())
}
// Modes as restic stores them: Go's os.FileMode, whose setuid, setgid and sticky
// bits differ from Unix's (rustic_core backend/ignore/mapper, MIT OR Apache-2.0).
const GO_DIR: u32 = 1 << 31;
const GO_LINK: u32 = 1 << 27;
const SPECIAL: [(u32, u32); 3] = [(0o4000, 1 << 23), (0o2000, 1 << 22), (0o1000, 1 << 20)];
fn to_go(unix: u32) -> u32 {
    SPECIAL
        .iter()
        .filter(|(u, _)| unix & u != 0)
        .fold(unix & 0o777, |m, (_, g)| m | g)
}
fn from_go(go: u32) -> u32 {
    SPECIAL
        .iter()
        .filter(|(_, g)| go & g != 0)
        .fold(go & 0o777, |m, (u, _)| m | u)
}
fn segment(s: &str) -> bool {
    !matches!(s, "" | "." | "..") && !s.contains(['/', '\0'])
}
fn check(path: &str) -> Result<()> {
    if path.split('/').all(segment) {
        Ok(())
    } else {
        Err(Unsupported)
    }
}

// Tree names are Go quoted strings *inside* JSON strings. As in
// rustic_core backend/node (MIT OR Apache-2.0), preserve literal slashes
// of escape sequences. Non-UTF8 filenames can't cross the JS interface.
fn escape(name: &str) -> String {
    let s = serde_json::to_string(name).unwrap();
    s[1..s.len() - 1].to_owned()
}
fn unescape(name: &str) -> Result<String> {
    let mut out = String::new();
    let mut chars = name.chars();
    while let Some(c) = chars.next() {
        if c != '\\' {
            out.push(c);
            continue;
        }
        out.push(match chars.next().ok_or(CorruptBlob)? {
            c @ ('\\' | '"' | '\'') => c,
            'a' => '\x07',
            'b' => '\x08',
            'f' => '\x0c',
            'n' => '\n',
            'r' => '\r',
            't' => '\t',
            'v' => '\x0b',
            code @ ('x' | 'u' | 'U') => {
                let mut n = 0;
                for _ in 0..match code {
                    'x' => 2,
                    'u' => 4,
                    _ => 8,
                } {
                    n = n * 16
                        + chars
                            .next()
                            .and_then(|c| c.to_digit(16))
                            .ok_or(CorruptBlob)?;
                }
                if code == 'x' && n >= 128 {
                    return Err(Unsupported);
                }
                char::from_u32(n).ok_or(CorruptBlob)?
            }
            _ => return Err(CorruptBlob),
        });
    }
    if !segment(&out) {
        return Err(CorruptBlob);
    }
    Ok(out)
}

#[derive(Default, Deserialize)]
pub struct Change {
    pub path: String,
    pub mtime_ms: i64,
    pub mode: Option<u32>,
    // A file of the snapshot `of` (the base when there is none) that this path is to have the contents, time and mode of,
    // none of them fetched.
    #[serde(default)]
    pub from: Option<String>,
    #[serde(default)]
    pub of: Option<String>,
    // The file is these pieces, which are all stored (tree/parts.rs).
    #[serde(default)]
    pub pieces: Option<Pieces>,
    // A symbolic link to this, whatever that is or whether it's there.
    #[serde(default)]
    pub link: Option<String>,
    // The path is a folder. true: it has this mode and time, is there also with nothing in it, and stays when it's emptied by
    // the same batch. false: it goes, if nothing is left in it.
    #[serde(default)]
    pub dir: Option<bool>,
    // A file's mark, `MARK`: "" is none. Without it a `from`'s is the source's, and another file has none.
    #[serde(default)]
    pub mark: Option<String>,
    // The path is a folder's, not a file's: true, it's there, with nothing in it unless other changes or the base put
    // something there; false, it goes, if nothing is in it. Not in a whole volume, whose folders are `dir`s.
    #[serde(default)]
    pub folder: Option<bool>,
    #[serde(skip)]
    pub bytes: Option<Vec<u8>>,
}
impl Change {
    fn gone(path: String) -> Self {
        Self {
            path,
            mtime_ms: 0,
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
    /// A mark is a file's alone, and short.
    fn marks_well(&self) -> bool {
        let file = self.bytes.is_some() || self.from.is_some() || self.pieces.is_some();
        self.mark
            .as_ref()
            .is_none_or(|m| file && m.len() <= MARK_LIMIT)
    }
    fn writes(&self) -> bool {
        self.bytes.is_some()
            || self.from.is_some()
            || self.pieces.is_some()
            || self.link.is_some()
            || self.dir == Some(true)
            || self.folder == Some(true)
    }
    /// At most one thing is to be there.
    fn one(&self) -> bool {
        let said = [
            self.bytes.is_some(),
            self.from.is_some(),
            self.pieces.is_some(),
            self.link.is_some(),
            self.dir.is_some(),
            self.folder.is_some(),
        ];
        said.into_iter().filter(|x| *x).count() <= 1
    }
    /// Its turn: what goes (files, then folders, the deepest first), what comes, and last what folders are.
    fn turn(&self) -> (u8, usize) {
        match self.dir {
            Some(false) => (1, usize::MAX - self.path.split('/').count()),
            Some(true) => (3, 0),
            None => (if self.writes() { 2 } else { 0 }, 0),
        }
    }
}

#[derive(Deserialize)]
struct Snapshot {
    tree: String,
    time: String,
    parent: Option<String>,
    paths: Vec<String>,
    summary: Option<Summary>,
    sagebrush_key: Option<Said>,
    // The oldest version that was left when those before it were taken away (tree/trim.rs).
    sagebrush_oldest: Option<String>,
}
impl Snapshot {
    fn whole(&self) -> bool {
        self.paths == [FOLDER]
    }
}
#[derive(Deserialize)]
struct Summary {
    total_bytes_processed: Option<u64>,
}

#[derive(Clone, Default, Serialize, Deserialize)]
struct Node {
    name: String,
    #[serde(rename = "type")]
    kind: String,
    #[serde(default)]
    size: u64,
    mode: Option<u32>,
    mtime: Option<String>,
    content: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    subtree: Option<String>,
    // Retain CLI metadata on siblings and on directories we modify.
    #[serde(flatten)]
    extra: BTreeMap<String, Value>,
    #[serde(skip)]
    child: Option<usize>,
    #[serde(skip)]
    pending: Option<Vec<u8>>,
}
type Tree = BTreeMap<String, Node>;
#[derive(Deserialize)]
struct TreeFile {
    // rustic accepts null for an empty directory, but a missing field is corrupt.
    #[serde(deserialize_with = "Option::deserialize")]
    nodes: Option<Vec<Node>>,
}

/// The one attribute of a file that is written and shown: where macOS says that it was downloaded. It lies where every
/// restic repository has a file's attributes, so rustic brings it back too.
const MARK: &str = "com.apple.quarantine";
const MARK_LIMIT: usize = 1024;
const ATTRIBUTES: &str = "extended_attributes";

impl Node {
    fn mark(&self) -> Option<String> {
        let all = self.extra.get(ATTRIBUTES)?.as_array()?;
        let value = all.iter().find(|a| a["name"] == MARK)?["value"].as_str()?;
        String::from_utf8(BASE64.decode(value).ok()?).ok()
    }
    /// Its other attributes stay.
    fn set_mark(&mut self, mark: &str) {
        let mut all = match self.extra.remove(ATTRIBUTES) {
            Some(Value::Array(all)) => all,
            _ => Vec::new(),
        };
        all.retain(|a| a["name"] != MARK);
        if !mark.is_empty() {
            all.push(json!({"name": MARK, "value": BASE64.encode(mark)}));
        }
        if !all.is_empty() {
            self.extra.insert(ATTRIBUTES.into(), Value::Array(all));
        }
    }
    fn dir(name: &str) -> Self {
        Self {
            name: escape(name),
            kind: "dir".into(),
            mode: Some(GO_DIR | 0o755),
            ..Self::default()
        }
    }
    fn view(&self, name: &str) -> Result<Value> {
        let mut node = json!({"name":name,"type":self.kind,"size":self.size,
            "mode":from_go(self.mode.unwrap_or(0)),
            "mtime_ms":self.mtime.as_deref().map(millis).transpose()?.unwrap_or(0)});
        if let Some(mark) = self.mark().filter(|_| self.kind == "file") {
            node["mark"] = json!(mark);
        }
        if self.kind == "symlink" {
            if self.extra.contains_key("linktarget_raw") {
                return Err(Unsupported);
            }
            node["target"] = json!(
                self.extra
                    .get("linktarget")
                    .and_then(Value::as_str)
                    .ok_or(CorruptBlob)?
            );
        }
        Ok(node)
    }
    fn dir_id(&self) -> Result<&str> {
        if self.kind != "dir" {
            return Err(Unsupported);
        }
        self.subtree.as_deref().ok_or(CorruptBlob)
    }
}

// What a repository keeps between two reads: held for a moment only, never while something is fetched.
fn held<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

// What's in a folder, and the tree blobs down to it.
type Beside = Arc<(Tree, Vec<String>)>;
pub struct Repo {
    keys: Keys,
    index: Index,
    // The folder a file was read of last: its snapshot, its path, and what's in it. A folder's list is one blob, however
    // many files it has: read again for each of them, a large folder's would take days. (A snapshot never changes, so it's
    // never out of date.)
    last: Mutex<Option<(String, String, Beside)>>,
    // …and the small packs its files were in.
    small: Mutex<Small>,
    // What was added of a large file since the last step (tree/parts.rs).
    open: Writer,
    // What was added of files that go up with the next version, in one push (`add_whole`).
    whole: Writer,
    // What the versions looked through so far need (tree/trim.rs).
    walk: trim::Walk,
    // The index as its files say it, less the packs whose own tables say the same.
    proof: Proof,
}
impl Repo {
    pub fn new(key: Key) -> Self {
        Self::with(Keys::first(key))
    }
    /// A volume by one of its later keys. (`print`: what the caller knows that key by)
    pub fn numbered(key: Key, number: u64, print: String) -> Result<Self> {
        Ok(Self::with(Keys::numbered(key, number, print)?))
    }
    fn with(keys: Keys) -> Self {
        Self {
            keys,
            index: Index::default(),
            last: Mutex::default(),
            small: Mutex::default(),
            open: Writer::default(),
            whole: Writer::default(),
            walk: trim::Walk::default(),
            proof: Proof::default(),
        }
    }
    /// The volume's newest snapshot, before its index files: which of them, and of the older snapshots, are under which of
    /// its older keys. (One with its first key alone has none, and needs no asking.)
    pub async fn newest(&mut self, id: &str, fetch: &mut impl Fetch) -> Result<()> {
        self.keys.newest(id, fetch).await
    }
    /// The number of the key that what is written is sealed with, and the older ones with their prints.
    pub fn numbers(&self) -> (u64, Vec<(u64, String)>) {
        let before = self.keys.before().map(|(n, p)| (n, p.to_owned()));
        (self.keys.number(), before.collect())
    }
    /// From the next edit on, what is written is under `key`: with the first one goes the list of what was before.
    /// `snapshots`: every older one still to be read, as many as weren't under an older key already.
    pub fn turn(
        &mut self,
        key: Key,
        number: u64,
        print: String,
        was: &str,
        snapshots: &[String],
    ) -> Result<()> {
        self.closed()?;
        self.whole = Writer::default();
        self.keys
            .turn(key, number, print, was, &self.index.ids, snapshots)
    }
    pub async fn load_index(&mut self, ids: Vec<String>, fetch: &mut impl Fetch) -> Result<()> {
        self.keys.ready()?;
        self.closed()?;
        self.whole = Writer::default(); // (what the index before knew wasn't stored with it)
        self.proof = Proof::default();
        held(&self.last).take();
        *held(&self.small) = Small::default();
        self.index = Index::load(&self.keys, fetch, ids).await?;
        Ok(())
    }
    /// These index files as one: its bytes, for the caller to store and name in their place.
    pub async fn merge_index(&self, ids: &[String], fetch: &mut impl Fetch) -> Result<Vec<u8>> {
        Index::merge(&self.keys, fetch, ids).await
    }
    async fn load(&self, id: &str, fetch: &mut impl Fetch) -> Result<Snapshot> {
        self.keys.ready()?;
        let number = self.keys.of_snapshot(id);
        let key = self.keys.numbered_key(number)?;
        let s: Snapshot = pack::metadata(key, fetch, "snapshots", id).await?;
        self.keys.check(number, s.sagebrush_key.as_ref())?;
        if !valid_id(&s.tree) || s.parent.as_ref().is_some_and(|p| !valid_id(p)) {
            return Err(CorruptBlob);
        }
        if s.paths != [VOLUME] && !s.whole() {
            return Err(Unsupported);
        }
        millis(&s.time)?;
        Ok(s)
    }
    pub async fn snapshot(&self, id: &str, fetch: &mut impl Fetch) -> Result<Value> {
        let s = self.load(id, fetch).await?;
        let mut out = json!({"id":id,"tree":s.tree,"time_ms":millis(&s.time)?});
        if s.whole() {
            out["whole"] = json!(true);
        }
        if let Some(parent) = s.parent {
            out["parent"] = json!(parent);
        }
        if let Some(oldest) = s.sagebrush_oldest {
            out["oldest"] = json!(oldest);
        }
        let number = self.keys.of_snapshot(id);
        if number != FIRST {
            out["key"] = json!(number);
        }
        Ok(out)
    }

    async fn tree(&self, id: &str, fetch: &mut impl Fetch, cache: &mut Cache) -> Result<Tree> {
        let bytes = cache
            .get(&self.keys, &self.index, fetch, Kind::Tree, id)
            .await?;
        let file: TreeFile = serde_json::from_slice(&bytes)?;
        let mut tree = Tree::new();
        for n in file.nodes.unwrap_or_default() {
            let name = unescape(&n.name)?;
            match n.kind.as_str() {
                "dir" => {
                    if !n.subtree.as_deref().is_some_and(valid_id) {
                        return Err(CorruptBlob);
                    }
                }
                "file" | "symlink" => {
                    if n.subtree.is_some() || n.content.iter().flatten().any(|id| !valid_id(id)) {
                        return Err(CorruptBlob);
                    }
                }
                _ => return Err(Unsupported),
            }
            if tree.insert(name, n).is_some() {
                return Err(CorruptBlob);
            }
        }
        Ok(tree)
    }
    async fn root(&self, s: &Snapshot, fetch: &mut impl Fetch, cache: &mut Cache) -> Result<Tree> {
        let tree = self.tree(&s.tree, fetch, cache).await?;
        if tree.len() != 1 || !tree.contains_key("volume") {
            return Err(CorruptBlob);
        }
        tree["volume"].dir_id()?;
        Ok(tree)
    }
    // What's in a folder: nothing when there's none; None when something on the way to it is no folder. `way`: the tree blobs
    // read down to it.
    async fn folder(
        &self,
        id: &str,
        path: &str,
        fetch: &mut impl Fetch,
        cache: &mut Cache,
        way: &mut Vec<String>,
    ) -> Result<Option<Tree>> {
        let s = self.load(id, fetch).await?;
        let root = self.root(&s, fetch, cache).await?;
        way.extend([s.tree.clone(), root["volume"].dir_id()?.into()]);
        let mut tree = self.tree(root["volume"].dir_id()?, fetch, cache).await?;
        if !path.is_empty() {
            check(path)?;
            for part in path.split('/') {
                let Some(n) = tree.get(part) else {
                    return Ok(Some(Tree::new()));
                };
                if n.kind != "dir" {
                    return Ok(None);
                }
                way.push(n.dir_id()?.into());
                tree = self.tree(n.dir_id()?, fetch, cache).await?;
            }
        }
        Ok(Some(tree))
    }
    async fn dir(
        &self,
        id: &str,
        path: &str,
        fetch: &mut impl Fetch,
        cache: &mut Cache,
    ) -> Result<Tree> {
        self.folder(id, path, fetch, cache, &mut Vec::new())
            .await?
            .ok_or(Unsupported)
    }
    // The folder a file is in, kept for the next one that's read of it.
    async fn beside(
        &self,
        id: &str,
        path: &str,
        fetch: &mut impl Fetch,
        cache: &mut Cache,
    ) -> Result<Option<Beside>> {
        if let Some((of, at, tree)) = &*held(&self.last)
            && of == id
            && at == path
        {
            return Ok(Some(tree.clone()));
        }
        held(&self.last).take(); // (let go of before the next one comes)
        let mut way = Vec::new();
        let tree = self.folder(id, path, fetch, cache, &mut way).await?;
        let tree = tree.map(|t| Arc::new((t, way)));
        if let Some(tree) = &tree {
            *held(&self.last) = Some((id.into(), path.into(), tree.clone()));
        }
        Ok(tree)
    }
    /// Where each pack's own table lies, for `ends`: of all packs that the loaded index names. The index files are read anew.
    pub async fn tables(&mut self, fetch: &mut impl Fetch) -> Result<Vec<End>> {
        self.proof = self.index.proof(&self.keys, fetch).await?;
        self.proof.ends()
    }
    /// Which of these packs, each with its last bytes, don't say of themselves what the index says of them.
    pub fn ends(&mut self, packs: &[(String, Vec<u8>)]) -> Result<Vec<String>> {
        let mut not = Vec::new();
        for (id, end) in packs {
            if !self.proof.agrees(&self.keys, id, end)? {
                not.push(id.clone());
            }
        }
        Ok(not)
    }
    pub async fn list(&self, id: &str, dir: &str, fetch: &mut impl Fetch) -> Result<Vec<Value>> {
        let path = dir.strip_suffix('/').unwrap_or(dir);
        if dir.starts_with('/') {
            return Err(Unsupported);
        }
        self.dir(id, path, fetch, &mut Cache::default())
            .await?
            .iter()
            .map(|(k, n)| n.view(k))
            .collect()
    }
    /// What is at `path`, as list has it; at "", the volume itself. Nothing there: None.
    pub async fn node(
        &self,
        id: &str,
        path: &str,
        fetch: &mut impl Fetch,
    ) -> Result<Option<Value>> {
        let mut cache = Cache::default();
        if path.is_empty() {
            let s = self.load(id, fetch).await?;
            let root = self.root(&s, fetch, &mut cache).await?;
            return root["volume"].view("").map(Some);
        }
        check(path)?;
        let (dir, name) = path.rsplit_once('/').unwrap_or(("", path));
        let Some(beside) = self.beside(id, dir, fetch, &mut cache).await? else {
            return Ok(None);
        };
        beside.0.get(name).map(|n| n.view(name)).transpose()
    }
    pub async fn read(&self, id: &str, path: &str, fetch: &mut impl Fetch) -> Result<Vec<u8>> {
        check(path)?;
        let mut cache = Cache::with(std::mem::take(&mut *held(&self.small)));
        let (dir, name) = path.rsplit_once('/').unwrap_or(("", path));
        let tree = self
            .beside(id, dir, fetch, &mut cache)
            .await?
            .ok_or(Unsupported)?;
        let n = tree.0.get(name).ok_or(MissingBlob)?;
        if n.kind != "file" {
            return Err(Unsupported);
        }
        let bytes = self.bytes(n.size, &n.content, fetch, &mut cache).await?;
        *held(&self.small) = cache.small();
        Ok(bytes)
    }

    // Whether the snapshot has a file at `path` with exactly these bytes: its chunk list is that of `bytes`, cut where
    // it says. No data pack is fetched, and nothing there is an answer (false), not an error.
    pub async fn holds(
        &self,
        id: &str,
        path: &str,
        bytes: &[u8],
        fetch: &mut impl Fetch,
    ) -> Result<bool> {
        check(path)?;
        let mut cache = Cache::default();
        let (dir, name) = path.rsplit_once('/').unwrap_or(("", path));
        let Some(tree) = self.beside(id, dir, fetch, &mut cache).await? else {
            return Ok(false);
        };
        let Some(n) = tree.0.get(name) else {
            return Ok(false);
        };
        if n.kind != "file" || n.size != bytes.len() as u64 {
            return Ok(false);
        }
        let mut rest = bytes;
        for id in n.content.iter().flatten() {
            let len = self.index.plain_len(Kind::Data, id)?;
            let Some((part, after)) = rest.split_at_checked(len) else {
                return Ok(false);
            };
            if crate::hash(part) != *id {
                return Ok(false);
            }
            rest = after;
        }
        Ok(rest.is_empty())
    }

    // The packs that hold the file at `path`, each with its length by the index: those of its data, and of every folder down
    // to it. No data pack is fetched. No file there: None.
    pub async fn packs(
        &self,
        id: &str,
        path: &str,
        fetch: &mut impl Fetch,
    ) -> Result<Option<Vec<Value>>> {
        check(path)?;
        let (dir, name) = path.rsplit_once('/').unwrap_or(("", path));
        let mut cache = Cache::default();
        let Some(beside) = self.beside(id, dir, fetch, &mut cache).await? else {
            return Ok(None);
        };
        let (tree, way) = &*beside;
        let Some(n) = tree.get(name).filter(|n| n.kind == "file") else {
            return Ok(None);
        };
        let mut packs = BTreeMap::new();
        for id in way {
            packs.extend([self.index.pack(Kind::Tree, id)?]);
        }
        for id in n.content.iter().flatten() {
            packs.extend([self.index.pack(Kind::Data, id)?]);
        }
        let row = |(id, bytes)| json!({"id": id, "bytes": bytes});
        Ok(Some(packs.into_iter().map(row).collect()))
    }

    // A file's bytes from its chunk list, each chunk checked, the total exactly its size.
    async fn bytes(
        &self,
        size: u64,
        content: &Option<Vec<String>>,
        fetch: &mut impl Fetch,
        cache: &mut Cache,
    ) -> Result<Vec<u8>> {
        if size > FILE_LIMIT as u64 {
            return Err(TooLarge);
        }
        let mut out = Vec::new();
        let ids = content.as_deref().unwrap_or_default();
        // (where each chunk is in the file: one that comes again isn't asked for again)
        let mut had = HashMap::<&String, Range<usize>>::new();
        for (i, id) in ids.iter().enumerate() {
            if let Some(at) = had.get(id) {
                if out.len() + at.len() > size as usize {
                    return Err(CorruptBlob);
                }
                out.extend_from_within(at.clone());
                continue;
            }
            let part = cache
                .next(&self.keys, &self.index, fetch, Kind::Data, &ids[i..])
                .await?;
            if out.len() + part.len() > size as usize {
                return Err(CorruptBlob);
            }
            had.insert(id, out.len()..out.len() + part.len());
            out.extend(part);
        }
        if out.len() != size as usize {
            return Err(CorruptBlob);
        }
        Ok(out)
    }

    pub async fn diff(
        &self,
        base: Option<&str>,
        head: &str,
        fetch: &mut impl Fetch,
    ) -> Result<Vec<Value>> {
        let mut cache = Cache::default();
        let mut sides = [None, None];
        for (slot, id) in sides.iter_mut().zip([base, Some(head)]) {
            if let Some(id) = id {
                let s = self.load(id, fetch).await?;
                *slot = self.root(&s, fetch, &mut cache).await?["volume"]
                    .subtree
                    .clone();
            }
        }
        let mut pending = vec![(String::new(), sides)];
        let mut result = Vec::new();
        while let Some((prefix, ids)) = pending.pop() {
            if ids[0] == ids[1] {
                continue;
            }
            let mut pairs: BTreeMap<String, [Option<Node>; 2]> = BTreeMap::new();
            for (i, id) in ids.into_iter().enumerate() {
                if let Some(id) = id {
                    for (name, n) in self.tree(&id, fetch, &mut cache).await? {
                        pairs.entry(name).or_default()[i] = Some(n);
                    }
                }
            }
            for (name, pair) in pairs {
                let path = format!("{prefix}{name}");
                let mut leaves = [None, None];
                let mut dirs = [None, None];
                for (i, n) in pair.into_iter().enumerate() {
                    if let Some(n) = n {
                        if n.kind == "dir" {
                            dirs[i] = n.subtree;
                        } else {
                            leaves[i] = Some((n.view(&name)?, n.content, n.size, n.kind == "file"));
                        }
                    }
                }
                if dirs[0] != dirs[1] {
                    pending.push((format!("{path}/"), dirs));
                }
                if leaves[0] == leaves[1] {
                    continue;
                }
                // The same file under other chunk boundaries (another writer's chunker: the CLI's content-defined
                // chunks against this core's fixed 1 MiB ones) is no change: with equal metadata and size, compare
                // the bytes (sagebrush#13606).  Any error reading either is the diff's error, never "unchanged"; a file
                // over the read limit isn't compared and stays "changed", as before.
                if let [Some((v0, c0, s0, true)), Some((v1, c1, s1, true))] = &leaves
                    && v0 == v1
                    && s0 == s1
                    && c0 != c1
                    && *s0 <= FILE_LIMIT as u64
                {
                    let a = self.bytes(*s0, c0, fetch, &mut cache).await?;
                    if a == self.bytes(*s1, c1, fetch, &mut cache).await? {
                        continue;
                    }
                }
                let kind = if leaves[0].is_none() {
                    "added"
                } else if leaves[1].is_none() {
                    "removed"
                } else {
                    "changed"
                };
                let mut row = json!({"path":path,"kind":kind});
                if let Some((node, ..)) = leaves[1].take() {
                    row["node"] = node;
                }
                result.push(row);
            }
        }
        result.sort_by(|a, b| a["path"].as_str().cmp(&b["path"].as_str()));
        Ok(result)
    }

    // Old snapshots without a summary need one walk for the initial total.
    async fn size(&self, tree: &Tree, fetch: &mut impl Fetch, cache: &mut Cache) -> Result<u64> {
        let mut stack = vec![tree["volume"].dir_id()?.to_owned()];
        let mut size = 0u64;
        while let Some(id) = stack.pop() {
            for node in self.tree(&id, fetch, cache).await?.into_values() {
                if let Some(id) = node.subtree {
                    stack.push(id);
                } else if node.kind == "file" {
                    size = size.checked_add(node.size).ok_or(TooLarge)?;
                }
            }
        }
        Ok(size)
    }

    /// A new version. What was given to `add_whole` before it is in the same push, whether or not something names it; if this
    /// fails, it is let go of.
    pub async fn edit(
        &mut self,
        base: Option<&str>,
        changes: Vec<Change>,
        device: &str,
        ms: i64,
        fetch: &mut impl Fetch,
    ) -> Result<Staged> {
        self.closed()?;
        let mut writer = std::mem::take(&mut self.whole);
        let added = writer.pieces();
        let mut cache = Cache::default();
        let mut whole = changes
            .iter()
            .any(|c| c.link.is_some() || c.dir == Some(true));
        let (mut root, volume, mut size, original) = if let Some(id) = base {
            let s = self.load(id, fetch).await?;
            whole |= s.whole();
            let root = self.root(&s, fetch, &mut cache).await?;
            let size = match s.summary.and_then(|x| x.total_bytes_processed) {
                Some(n) => n,
                None => self.size(&root, fetch, &mut cache).await?,
            };
            let volume = self
                .tree(root["volume"].dir_id()?, fetch, &mut cache)
                .await?;
            (root, volume, size, Some(s.tree))
        } else {
            (
                Tree::from([("volume".into(), Node::dir("volume"))]),
                Tree::new(),
                0,
                None,
            )
        };
        // (a folder in a whole volume has rights and a time, which only `dir` says)
        if whole && changes.iter().any(|c| c.folder.is_some()) {
            return Err(Unsupported);
        }
        // One final change per path (the last wins), then every delete before every
        // write, so the result never depends on the order of distinct paths. A folder's
        // are beside the file's: one may go for the other to come.
        let mut last: BTreeMap<(String, bool), usize> = BTreeMap::new();
        // (paths this batch wrote before its final change to them: a final delete of one undoes the batch's own
        // file, so over a directory it leaves the directory alone, sagebrush#13581)
        let mut wrote_before: BTreeSet<String> = BTreeSet::new();
        for (i, c) in changes.iter().enumerate() {
            // (the volume itself is a folder too, at "")
            if !(c.path.is_empty() && c.dir == Some(true)) {
                check(&c.path)?;
            }
            if !c.one()
                || !c.marks_well()
                || c.link
                    .as_ref()
                    .is_some_and(|to| to.is_empty() || to.contains('\0'))
            {
                return Err(Unsupported);
            }
            if c.mode.is_some_and(|m| m > 0o7777) {
                return Err(Unsupported);
            }
            if c.folder.is_some() && (c.bytes.is_some() || c.from.is_some() || c.mode.is_some()) {
                return Err(Unsupported);
            }
            let at = (c.path.clone(), c.folder.is_some());
            if let Some(&j) = last.get(&at) {
                if c.folder.is_none() && changes[j].writes() {
                    wrote_before.insert(c.path.clone());
                }
            }
            last.insert(at, i);
        }
        let mut changes: Vec<(usize, Change)> = changes
            .into_iter()
            .enumerate()
            .filter(|(i, c)| last[&(c.path.clone(), c.folder.is_some())] == *i)
            .collect();
        // (where a folder is to be, a file or link goes first, like any that is deleted; a folder that's there already stays)
        for i in 0..changes.len() {
            let (at, c) = &changes[i];
            if c.dir == Some(true) && !c.path.is_empty() {
                wrote_before.insert(c.path.clone());
                changes.push((*at, Change::gone(c.path.clone())));
            }
        }
        changes.sort_by_key(|(i, c)| (c.turn(), *i));
        // What each `from` names, looked up before anything is changed: a batch may delete the file, write it anew, or
        // swap two names. Each directory is read once, however many of its files move.
        let mut sources: BTreeMap<(String, String), Tree> = BTreeMap::new();
        let mut moved: BTreeMap<String, Node> = BTreeMap::new();
        for (_, c) in &changes {
            let Some(from) = &c.from else { continue };
            check(from)?;
            let (dir, name) = from.rsplit_once('/').unwrap_or(("", from));
            let id = c.of.as_deref().or(base).ok_or(Unsupported)?;
            if c.of.is_some() && !valid_id(id) {
                return Err(MissingBlob);
            }
            let at = (id.to_owned(), dir.to_owned());
            if !sources.contains_key(&at) {
                let tree = self.dir(id, dir, fetch, &mut cache).await?;
                sources.insert(at.clone(), tree);
            }
            let mut node = match sources[&at].get(name) {
                Some(n) if n.kind == "file" => n.clone(),
                _ => return Err(Unsupported),
            };
            // (an earlier snapshot's file may be in packs that only its own index names: without that one loaded, the new
            // snapshot would have a file nobody can read)
            for id in node.content.iter().flatten() {
                self.index.plain_len(Kind::Data, id)?;
            }
            node.name = escape(c.path.rsplit('/').next().unwrap());
            if let Some(mark) = &c.mark {
                node.set_mark(mark);
            }
            moved.insert(c.path.clone(), node);
        }
        // Parents precede children. Only traverse each changed directory once,
        // then emit in reverse order. Untouched siblings keep their subtree ids.
        root.get_mut("volume").unwrap().child = Some(1);
        struct Branch {
            parent: usize,
            name: String,
            tree: Tree,
            dirty: bool,
            removed: bool,
            // (there by a change of its own, whatever was taken out of it)
            stays: bool,
        }
        let mut dirs = vec![
            Branch {
                parent: 0,
                name: String::new(),
                tree: root,
                dirty: false,
                removed: false,
                stays: false,
            },
            Branch {
                parent: 0,
                name: "volume".into(),
                tree: volume,
                dirty: base.is_none(),
                removed: false,
                stays: false,
            },
        ];
        'changes: for (_, c) in changes {
            let writes = c.writes();
            let mut parts = c.path.split('/');
            if c.path.is_empty() {
                parts.next();
            }
            let name = match c.dir.or(c.folder) {
                None => parts.next_back().unwrap(),
                Some(_) => "", // (of a folder all of its path is gone down)
            };
            let mut at = 1;
            for part in parts {
                if !dirs[at].tree.contains_key(part) {
                    if !writes {
                        continue 'changes;
                    }
                    dirs[at].tree.insert(part.into(), Node::dir(part));
                }
                let next = dirs.len();
                let node = dirs[at].tree.get_mut(part).unwrap();
                if node.kind != "dir" {
                    // (a delete under a file is a delete of a missing path: nothing to do, as in the stand-in)
                    if !writes {
                        continue 'changes;
                    }
                    return Err(Unsupported);
                }
                if let Some(child) = node.child {
                    at = child;
                    continue;
                }
                let tree = match &node.subtree {
                    Some(id) => self.tree(id, fetch, &mut cache).await?,
                    None => Tree::new(),
                };
                node.child = Some(next);
                dirs.push(Branch {
                    parent: at,
                    name: part.into(),
                    tree,
                    dirty: false,
                    removed: false,
                    stays: false,
                });
                at = next;
            }
            if let Some(there) = c.folder {
                let dir = &mut dirs[at];
                if there {
                    dir.stays = true;
                    // (new, so it has no tree yet)
                    let parent = dir.parent;
                    let name = dir.name.clone();
                    let new = dirs[parent].tree[&name].subtree.is_none();
                    dirs[at].dirty |= new;
                } else if dir.tree.is_empty() {
                    dir.removed = true;
                }
                continue;
            }
            // A directory this batch emptied may become a file; any other directory may not.  Emptied counts
            // nested directories too: what's left in it is only directories this batch emptied (sagebrush#13615).
            // An empty directory counts only if this batch removed something from it: a delete of a missing
            // path loads the directories on its way without touching them, and an untouched empty directory
            // is still content.  Iterative, so any nesting depth is a plain loop, never a stack overflow.
            fn hollow(dirs: &[Branch], i: usize) -> bool {
                let mut stack = vec![i];
                while let Some(i) = stack.pop() {
                    if dirs[i].stays || (dirs[i].tree.is_empty() && !dirs[i].removed) {
                        return false;
                    }
                    for n in dirs[i].tree.values() {
                        match (n.kind == "dir", n.child) {
                            (true, Some(j)) => stack.push(j),
                            _ => return false,
                        }
                    }
                }
                true
            }
            if let Some(there) = c.dir {
                if !there {
                    dirs[at].removed |= dirs[at].tree.is_empty();
                    if !hollow(&dirs, at) {
                        return Err(Unsupported);
                    }
                    dirs[at].dirty = true;
                    continue;
                }
                let (up, name) = (dirs[at].parent, dirs[at].name.clone());
                let node = dirs[up].tree.get_mut(&name).unwrap();
                node.mode = Some(GO_DIR | to_go(c.mode.unwrap_or(0o755)));
                node.mtime = Some(time(c.mtime_ms)?);
                dirs[at].dirty |= node.subtree.is_none();
                dirs[at].stays = true;
                dirs[up].dirty = true;
                continue;
            }
            // (in a whole folder one with nothing in it is no surprise: whoever says what is there now has seen it go)
            let emptied = match dirs[at].tree.get(name) {
                Some(n) if n.kind == "dir" => match (n.child, &n.subtree) {
                    (Some(i), _) => hollow(&dirs, i) || (whole && dirs[i].tree.is_empty()),
                    (None, Some(id)) if whole && writes => {
                        self.tree(id, fetch, &mut cache).await?.is_empty()
                    }
                    _ => false,
                },
                _ => false,
            };
            let tree = &mut dirs[at].tree;
            if let Some(old) = tree.get(name) {
                if old.kind == "dir" && !(emptied && writes) {
                    // (this batch wrote a file here first, and the delete only undoes it: the directory stays)
                    if !writes && wrote_before.contains(&c.path) {
                        continue 'changes;
                    }
                    // (a directory is deleted file by file: deleting its path is refused, never a silent no-op)
                    return Err(Unsupported);
                }
                if old.kind == "file" {
                    size = size.checked_sub(old.size).ok_or(CorruptBlob)?;
                }
            }
            if let Some(node) = moved.remove(&c.path) {
                size = size.checked_add(node.size).ok_or(TooLarge)?;
                tree.insert(name.into(), node);
                dirs[at].dirty = true;
            } else if let Some(pieces) = c.pieces {
                let mut node = pieces.node(&self.index, &added, name, (c.mode, c.mtime_ms))?;
                node.set_mark(c.mark.as_deref().unwrap_or(""));
                size = size.checked_add(node.size).ok_or(TooLarge)?;
                tree.insert(name.into(), node);
                dirs[at].dirty = true;
            } else if let Some(to) = c.link {
                let node = Node {
                    name: escape(name),
                    kind: "symlink".into(),
                    mode: Some(GO_LINK | to_go(c.mode.unwrap_or(0o777))),
                    mtime: Some(time(c.mtime_ms)?),
                    extra: BTreeMap::from([("linktarget".into(), json!(to))]),
                    ..Node::default()
                };
                tree.insert(name.into(), node);
                dirs[at].dirty = true;
            } else if let Some(bytes) = c.bytes {
                if bytes.len() > FILE_LIMIT {
                    return Err(TooLarge);
                }
                size = size.checked_add(bytes.len() as u64).ok_or(TooLarge)?;
                let mut node = Node {
                    name: escape(name),
                    kind: "file".into(),
                    size: bytes.len() as u64,
                    mode: Some(to_go(c.mode.unwrap_or(0o644))),
                    mtime: Some(time(c.mtime_ms)?),
                    pending: Some(bytes),
                    ..Node::default()
                };
                node.set_mark(c.mark.as_deref().unwrap_or(""));
                tree.insert(name.into(), node);
                dirs[at].dirty = true;
            } else if tree.remove(name).is_some() {
                dirs[at].removed = true;
                dirs[at].dirty = true;
            }
        }
        // Only now drop the directories the deletes emptied (children come after
        // their parents), so a later add in the batch keeps the directory's node,
        // its mode and its mtime, whatever the order of the changes.
        for i in (2..dirs.len()).rev() {
            let (parent, name) = (dirs[i].parent, dirs[i].name.clone());
            if dirs[i].removed
                && !dirs[i].stays
                && dirs[i].tree.is_empty()
                && dirs[parent].tree.get(&name).and_then(|n| n.child) == Some(i)
            {
                dirs[parent].tree.remove(&name);
                dirs[parent].removed = true;
                dirs[parent].dirty = true;
            }
        }
        for branch in &mut dirs {
            for node in branch.tree.values_mut() {
                if let Some(bytes) = node.pending.take() {
                    node.content = Some(
                        bytes
                            .chunks(MIB)
                            .map(|chunk| {
                                writer.push(self.keys.current(), &self.index, Kind::Data, chunk)
                            })
                            .collect::<Result<_>>()?,
                    );
                }
            }
        }
        let tree = loop {
            let Branch {
                parent,
                name,
                tree,
                dirty,
                ..
            } = dirs.pop().unwrap();
            if !dirty {
                if dirs.is_empty() {
                    break original.ok_or(CorruptBlob)?;
                }
                continue;
            }
            if dirs.len() > 1
                && dirs[parent].tree.get(&name).and_then(|n| n.child) != Some(dirs.len())
            {
                continue; // detached by a delete
            }
            #[derive(Serialize)]
            struct File {
                nodes: Vec<Node>,
            }
            let mut bytes = serde_json::to_vec(&File {
                nodes: tree.into_values().collect(),
            })?;
            bytes.push(b'\n');
            let id = writer.push(self.keys.current(), &self.index, Kind::Tree, &bytes)?;
            if dirs.is_empty() {
                break id;
            }
            dirs[parent].tree.get_mut(&name).unwrap().subtree = Some(id);
            dirs[parent].dirty = true;
        };
        let mut snapshot = json!({"time":time(ms)?,"tree":tree,"paths":[if whole { FOLDER } else { VOLUME }],
            "hostname":device,"username":"","summary":{"total_bytes_processed":size}});
        if let Some(id) = base {
            snapshot["parent"] = json!(id);
        }
        if let Some(said) = self.keys.say() {
            snapshot["sagebrush_key"] = json!(said);
        }
        writer.finish(
            &self.keys,
            &mut self.index,
            &serde_json::to_vec(&snapshot)?,
            size,
        )
    }
}
