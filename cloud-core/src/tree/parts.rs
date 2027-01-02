//! A file of any size, a part at a time: its pieces are stored in several steps, and a version names the file only when all
//! of them are there. Brought back a part at a time too. At no moment is more of a file here than about a pack of it.
use super::*;
use crate::pack::{MAX_INDEX_FILES, MAX_STAGED_PACKS, Object};

/// A file by its pieces, in their order: each of `MIB` bytes but the last.
#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
pub struct Pieces {
    pub ids: Vec<String>,
    pub size: u64,
}

/// What a part of a file gave: its pieces, and the packs that are full, for the caller to store.
#[derive(Serialize)]
pub struct Added {
    pub ids: Vec<String>,
    pub objects: Vec<Object>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Piece {
    pub id: String,
    pub bytes: u64,
}

/// The pieces that go up with a version, each with its length.
pub(super) type Lengths = HashMap<String, usize>;

/// How many pieces are taken or handed out at once.
const PART: usize = 16;

impl Pieces {
    /// Whether they are a file of that size: each is known, and each but the last is whole.
    fn check(&self, index: &Index, added: &Lengths) -> Result<()> {
        let (mut size, mut short) = (0u64, false);
        for id in &self.ids {
            let len = match added.get(id) {
                Some(len) => *len,
                None => index.plain_len(Kind::Data, id)?,
            };
            if short || len == 0 || len > MIB {
                return Err(BadPieces);
            }
            short = len < MIB;
            size += len as u64;
        }
        if size == self.size {
            Ok(())
        } else {
            Err(BadPieces)
        }
    }
    /// The file, at a place of that name.
    pub(super) fn node(
        self,
        index: &Index,
        added: &Lengths,
        name: &str,
        c: (Option<u32>, i64),
    ) -> Result<Node> {
        self.check(index, added)?;
        Ok(Node {
            name: escape(name),
            kind: "file".into(),
            size: self.size,
            mode: Some(to_go(c.0.unwrap_or(0o644))),
            mtime: Some(time(c.1)?),
            content: Some(self.ids),
            ..Node::default()
        })
    }
}

impl Repo {
    /// Nothing that was added is still open: another index, or a version, would lose it without a word.
    pub(super) fn closed(&self) -> Result<()> {
        if self.open.open() {
            Err(BadPieces)
        } else {
            Ok(())
        }
    }
    /// The next part of a file: whole pieces, but for the end of the file, `PART` at most. One that the index knows, or that
    /// was added before, isn't stored again.
    pub fn add(&mut self, part: &[u8]) -> Result<Added> {
        // (the volume has a new key, and its newest version doesn't say so yet: a step would leave an index file there that no
        //  reader can open)
        if self.keys.unstored().is_some() {
            return Err(OtherKey);
        }
        Self::take(&mut self.open, &self.keys, &self.index, part)
    }
    /// The same, for a file that goes up in one push with its version: the next edit, which names its pieces and has the packs
    /// and the index file for them. No step comes between. Another index or key, and what was added is gone (the edit says
    /// MissingBlob then).
    pub fn add_whole(&mut self, part: &[u8]) -> Result<Added> {
        Self::take(&mut self.whole, &self.keys, &self.index, part)
    }
    fn take(to: &mut Writer, keys: &Keys, index: &Index, part: &[u8]) -> Result<Added> {
        // (refused here, before anything is taken: also where the push would have too many packs or index files)
        if part.len() > PART * MIB
            || to.packs() + 2 > MAX_STAGED_PACKS
            || index.ids.len() >= MAX_INDEX_FILES
        {
            return Err(TooLarge);
        }
        let mut push = |piece| to.push(keys.current(), index, Kind::Data, piece);
        let ids = part.chunks(MIB).map(&mut push).collect::<Result<_>>()?;
        Ok(Added {
            ids,
            objects: to.full(),
        })
    }
    /// What was added since the last step, stored so that another process finds it: the last pack, an index file, and which
    /// index files HEAD is to name. No version comes of it (`snapshot` is empty). `head`: those it names now. Are they others than
    /// the ones loaded here, HEAD would lose an index file by this, or get one back: OtherIndex, and what was added stays open.
    pub fn step(&mut self, head: &[String]) -> Result<Staged> {
        let set = |ids: &[String]| ids.iter().cloned().collect::<BTreeSet<_>>();
        if set(head) != set(&self.index.ids) {
            return Err(OtherIndex);
        }
        std::mem::take(&mut self.open).step(&self.keys, &mut self.index)
    }
    /// What was added since the last step let go of. Until this or a step, an edit or another index is refused (BadPieces).
    pub fn let_go(&mut self) {
        self.open = Writer::default();
    }
    /// What `add_whole` was given let go of.
    pub fn let_go_whole(&mut self) {
        self.whole = Writer::default();
    }
    /// Which of these pieces the index doesn't know: their places, all of them.
    pub fn missing(&self, ids: &[String]) -> Vec<usize> {
        let not = |id: &String| !self.index.knows(Kind::Data, id);
        (0..ids.len()).filter(|i| not(&ids[*i])).collect()
    }
    /// The pieces of the file at `path`.
    pub async fn pieces(&self, id: &str, path: &str, fetch: &mut impl Fetch) -> Result<Vec<Piece>> {
        check(path)?;
        let (dir, name) = path.rsplit_once('/').unwrap_or(("", path));
        let mut cache = Cache::default();
        let beside = self.beside(id, dir, fetch, &mut cache).await?;
        let beside = beside.ok_or(Unsupported)?;
        let n = beside.0.get(name).ok_or(MissingBlob)?;
        if n.kind != "file" {
            return Err(Unsupported);
        }
        let piece = |id: &String| {
            let bytes = self.index.plain_len(Kind::Data, id)? as u64;
            Ok(Piece {
                id: id.clone(),
                bytes,
            })
        };
        let all: Vec<Piece> = n
            .content
            .iter()
            .flatten()
            .map(piece)
            .collect::<Result<_>>()?;
        if all.iter().map(|p| p.bytes).sum::<u64>() != n.size {
            return Err(CorruptBlob);
        }
        Ok(all)
    }
    /// The bytes of these pieces, one after the other, each of them what its name says. At most `PART` at once.
    pub async fn part(&self, ids: &[String], fetch: &mut impl Fetch) -> Result<Vec<u8>> {
        if ids.len() > PART {
            return Err(TooLarge);
        }
        let mut cache = Cache::default();
        let mut out = Vec::new();
        for i in 0..ids.len() {
            let kind = Kind::Data;
            out.extend(
                cache
                    .next(&self.keys, &self.index, fetch, kind, &ids[i..])
                    .await?,
            );
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests;
