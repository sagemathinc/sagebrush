// restic v2. See rustic_core (MIT OR Apache-2.0), repofile/{packfile,
// indexfile} and backend/decrypt. What enters the reader is a complete,
// hash-checked pack, whose authenticated header must agree with the index as
// well, or a range of one: of that, only blobs that carry the repository's
// MAC and are what their id says, as restic itself reads them.
use crate::{Error::*, Fetch, Key, Result, hash, keys::Keys, valid_id};
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    io::Read,
};

mod trim;
pub use trim::{Room, Used};
mod proof;
pub use proof::{End, Proof};

pub const MIB: usize = 1 << 20;
pub const TREE_LIMIT: usize = 64 * MIB;
const PACK_TARGET: usize = 16 * MIB;
// A pack this small is fetched whole: one answer either way.
const WHOLE: u32 = 256 * 1024;
// So is a pack of trees that so many were asked of one by one: a listing wants most of them.
const TREES: u32 = 8;
// Whole packs kept during one operation: a diff goes back and forth between those of its two sides.
const KEPT: usize = 2;
// The commit validator's limits (cloud-core.ts MAX_STAGED_PACKS, MAX_INDEX_FILES).
pub const MAX_STAGED_PACKS: usize = 1000;
pub const MAX_INDEX_FILES: usize = 1000;

#[derive(Clone, Copy, Debug, Serialize, Deserialize, Hash, Eq, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Data,
    Tree,
}

impl Kind {
    fn limit(self) -> usize {
        match self {
            Self::Data => 8 * MIB,
            Self::Tree => TREE_LIMIT,
        }
    }
}

#[derive(Serialize, Deserialize, PartialEq, Debug)]
struct Blob {
    id: String,
    #[serde(rename = "type")]
    kind: Kind,
    offset: u32,
    length: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    uncompressed_length: Option<u32>,
}

impl Blob {
    fn end(&self) -> Result<u32> {
        let end = self.offset.checked_add(self.length).ok_or(CorruptBlob)?;
        let stored = self.length.checked_sub(32).ok_or(CorruptBlob)? as usize;
        let limit = self.kind.limit();
        if !valid_id(&self.id) || self.uncompressed_length == Some(0) {
            return Err(CorruptBlob);
        }
        // Compressible or not, zstd's compressBound for these sizes is n + n/256.
        if self.uncompressed_length.map_or(stored, |n| n as usize) > limit
            || stored > limit + limit / 256
        {
            return Err(TooLarge);
        }
        Ok(end)
    }
}

#[derive(Serialize, Deserialize)]
struct Pack {
    id: String,
    // The number of its key, where that isn't the index file's own: one made of older ones is under the newest key.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    key: Option<u64>,
    blobs: Vec<Blob>,
}
#[derive(Default, Serialize, Deserialize)]
struct IndexFile {
    packs: Vec<Pack>,
}
#[derive(Default)]
pub struct Index {
    pub ids: Vec<String>,
    entries: HashMap<(Kind, String), (String, Blob)>,
    // Where each pack's last blob ends: its size, but for its header.
    ends: HashMap<String, u32>,
    // How long each pack is. (Listed in part by more than one index file: as long as the most of it says)
    sizes: HashMap<String, u64>,
    // The number of each pack's key.
    numbers: HashMap<String, u64>,
}
impl Pack {
    // Its length: the blobs, then the sealed header, one entry a blob, and the header's length.
    fn size(&self) -> Result<u64> {
        let (mut end, mut header) = (0, 32 + 4);
        for b in &self.blobs {
            end = end.max(b.end()?);
            header += if b.uncompressed_length.is_some() {
                41
            } else {
                37
            };
        }
        Ok(u64::from(end) + header)
    }
}

pub async fn checked(fetch: &mut impl Fetch, prefix: &str, id: &str) -> Result<Vec<u8>> {
    if !valid_id(id) {
        return Err(CorruptBlob);
    }
    let data = fetch(format!("{prefix}/{id}")).await?;
    if hash(&data) != id {
        return Err(CorruptBlob);
    }
    Ok(data)
}

// Reject a giant decoder history before ruzstd constructs its first frame.
// A single-segment frame uses its declared content size as the window.
fn decompress(bytes: &[u8], limit: usize, expected: Option<u32>) -> Result<Vec<u8>> {
    let d = *bytes.get(4).ok_or(CorruptBlob)?;
    let single = d & 32 != 0;
    let wd = *bytes.get(5).ok_or(CorruptBlob)? as u64;
    let base = 1u64 << (10 + (wd >> 3));
    if !single && base + base / 8 * (wd & 7) > limit as u64 {
        return Err(TooLarge);
    }
    let start = 5 + usize::from(!single) + [0, 1, 2, 4][(d & 3) as usize];
    let len = [usize::from(single), 2, 4, 8][(d >> 6) as usize];
    let mut size = [0; 8];
    size[..len].copy_from_slice(bytes.get(start..start + len).ok_or(CorruptBlob)?);
    let declared = u64::from_le_bytes(size) + if len == 2 { 256 } else { 0 };
    let cap = expected.map_or(limit, |n| n as usize);
    if cap > limit || declared > cap as u64 {
        return Err(TooLarge);
    }
    let mut decoder = ruzstd::decoding::StreamingDecoder::new(bytes).map_err(|_| CorruptBlob)?;
    let mut out = Vec::new();
    decoder
        .by_ref()
        .take(cap as u64)
        .read_to_end(&mut out)
        .map_err(|_| CorruptBlob)?;
    if decoder.read(&mut [0]).map_err(|_| CorruptBlob)? != 0 {
        return Err(TooLarge);
    }
    if !decoder.get_ref().is_empty()
        || (len != 0 && out.len() as u64 != declared)
        || expected.is_some_and(|n| out.len() != n as usize)
        || (d & 4 != 0
            && decoder.decoder.get_checksum_from_data()
                != decoder.decoder.get_calculated_checksum())
    {
        return Err(CorruptBlob);
    }
    Ok(out)
}

pub async fn metadata<T: serde::de::DeserializeOwned>(
    key: &Key,
    fetch: &mut impl Fetch,
    prefix: &str,
    id: &str,
) -> Result<T> {
    json(&key.unseal(&checked(fetch, prefix, id).await?)?)
}

pub fn json<T: serde::de::DeserializeOwned>(plain: &[u8]) -> Result<T> {
    Ok(match plain.first() {
        Some(2) => serde_json::from_slice(&decompress(&plain[1..], TREE_LIMIT, None)?)?,
        Some(b'{') => serde_json::from_slice(plain)?,
        _ => return Err(CorruptBlob),
    })
}

impl Index {
    // An index file, each of its packs with the number of its key.
    async fn file(keys: &Keys, fetch: &mut impl Fetch, id: &str) -> Result<Vec<(Pack, u64)>> {
        let of = keys.of_index(id);
        let file: IndexFile = metadata(keys.numbered_key(of)?, fetch, "index", id).await?;
        file.packs
            .into_iter()
            .map(|p| {
                let number = p.key.unwrap_or(of);
                // (an older index file knows no newer key)
                if number > of {
                    return Err(CorruptBlob);
                }
                keys.numbered_key(number)?;
                Ok((p, number))
            })
            .collect()
    }

    // Every pack that these index files list, once, as the newest key's own index file would.
    async fn packs(keys: &Keys, fetch: &mut impl Fetch, ids: &[String]) -> Result<IndexFile> {
        let mut all = IndexFile::default();
        let mut seen: HashMap<String, usize> = HashMap::new();
        for id in ids {
            for (mut pack, number) in Self::file(keys, fetch, id).await? {
                pack.key = (number != keys.number()).then_some(number);
                let Some(&at) = seen.get(&pack.id) else {
                    seen.insert(pack.id.clone(), all.packs.len());
                    all.packs.push(pack);
                    continue;
                };
                if all.packs[at].key != pack.key {
                    return Err(CorruptBlob);
                }
                // (listed twice, by another program not to the same blobs: all that either says)
                let blobs = &mut all.packs[at].blobs;
                if *blobs != pack.blobs {
                    let had: HashSet<String> = blobs.iter().map(|b| format!("{b:?}")).collect();
                    let more = |b: &Blob| !had.contains(&format!("{b:?}"));
                    blobs.extend(pack.blobs.into_iter().filter(more));
                }
            }
        }
        Ok(all)
    }

    /// One index file that says what all of these say. Nothing in memory changes.
    pub async fn merge(keys: &Keys, fetch: &mut impl Fetch, ids: &[String]) -> Result<Vec<u8>> {
        let plain = serde_json::to_vec(&Self::packs(keys, fetch, ids).await?)?;
        // (what couldn't be read again isn't written)
        if plain.len() > TREE_LIMIT - MIB {
            return Err(TooLarge);
        }
        keys.current().seal(&plain)
    }

    pub async fn load(keys: &Keys, fetch: &mut impl Fetch, ids: Vec<String>) -> Result<Self> {
        let mut index = Self::default();
        for id in &ids {
            for (pack, number) in Self::file(keys, fetch, id).await? {
                if !valid_id(&pack.id) {
                    return Err(CorruptBlob);
                }
                index.add(pack, number)?;
            }
        }
        index.ids = ids;
        Ok(index)
    }

    fn add(&mut self, pack: Pack, number: u64) -> Result<()> {
        if *self.numbers.entry(pack.id.clone()).or_insert(number) != number {
            return Err(CorruptBlob);
        }
        let size = self.sizes.entry(pack.id.clone()).or_default();
        *size = pack.size()?.max(*size);
        for b in pack.blobs {
            let end = self.ends.entry(pack.id.clone()).or_default();
            *end = b.end()?.max(*end);
            self.entries
                .insert((b.kind, b.id.clone()), (pack.id.clone(), b));
        }
        Ok(())
    }
}

impl Blob {
    // Its contents, from its bytes in a pack: authentic, and what its id says.
    fn open(&self, key: &Key, sealed: &[u8]) -> Result<Vec<u8>> {
        let mut plain = key.unseal(sealed)?;
        if self.uncompressed_length.is_some() {
            plain = decompress(&plain, self.kind.limit(), self.uncompressed_length)?;
        }
        if hash(&plain) != self.id {
            return Err(CorruptBlob);
        }
        Ok(plain)
    }
}

/// What a pack's own table, opened, says is in it: each blob by where it begins. They fill the pack up to `end`.
fn table(plain: &[u8], end: usize) -> Result<HashMap<u32, Blob>> {
    let mut entries = plain;
    let mut header = HashMap::new();
    let mut offset = 0;
    while !entries.is_empty() {
        let tag = entries[0];
        if tag > 3 {
            return Err(CorruptBlob);
        }
        let (entry, rest) = entries
            .split_at_checked(if tag < 2 { 37 } else { 41 })
            .ok_or(CorruptBlob)?;
        let blob = Blob {
            kind: if tag & 1 == 0 { Kind::Data } else { Kind::Tree },
            length: u32::from_le_bytes(entry[1..5].try_into().unwrap()),
            uncompressed_length: (tag >= 2)
                .then(|| u32::from_le_bytes(entry[5..9].try_into().unwrap())),
            id: hex::encode(&entry[entry.len() - 32..]),
            offset,
        };
        offset = blob.end()?;
        header.insert(blob.offset, blob);
        entries = rest;
    }
    if offset as usize != end {
        return Err(CorruptBlob);
    }
    Ok(header)
}

struct Verified {
    id: String,
    data: Vec<u8>,
    header: HashMap<u32, Blob>,
}

impl Verified {
    fn parse(key: &Key, id: &str, mut data: Vec<u8>) -> Result<Self> {
        let footer = data.len().checked_sub(4).ok_or(CorruptBlob)?;
        let len = u32::from_le_bytes(data[footer..].try_into().unwrap()) as usize;
        let start = footer.checked_sub(len).ok_or(CorruptBlob)?;
        let header = table(&key.unseal(&data[start..footer])?, start)?;
        data.truncate(start);
        Ok(Self {
            id: id.into(),
            data,
            header,
        })
    }

    fn get(&self, key: &Key, b: &Blob) -> Result<Vec<u8>> {
        let end = b.end()? as usize;
        if self.header.get(&b.offset) != Some(b) {
            return Err(CorruptBlob);
        }
        b.open(
            key,
            self.data.get(b.offset as usize..end).ok_or(CorruptBlob)?,
        )
    }
}

impl Index {
    // The pack that holds a blob, and how long it is.
    pub fn pack(&self, kind: Kind, id: &str) -> Result<(String, u64)> {
        let (pack, _) = self.entries.get(&(kind, id.into())).ok_or(MissingBlob)?;
        Ok((pack.clone(), *self.sizes.get(pack).ok_or(CorruptBlob)?))
    }
    fn key<'a>(&self, keys: &'a Keys, pack: &str) -> Result<&'a Key> {
        keys.numbered_key(*self.numbers.get(pack).ok_or(CorruptBlob)?)
    }
    pub fn knows(&self, kind: Kind, id: &str) -> bool {
        self.entries.contains_key(&(kind, id.into()))
    }
    // A blob's length in the clear, by the index's word.
    pub fn plain_len(&self, kind: Kind, id: &str) -> Result<usize> {
        let (_, b) = self.entries.get(&(kind, id.into())).ok_or(MissingBlob)?;
        b.uncompressed_length
            .or(b.length.checked_sub(32))
            .map(|n| n as usize)
            .ok_or(CorruptBlob)
    }
}

// What one operation has fetched. No stale cross-call cache.
#[derive(Default)]
pub struct Cache {
    packs: Vec<Verified>,
    // The last range: its pack, where in it, its bytes.
    range: Option<(String, u32, Vec<u8>)>,
    // Of each pack, how many ranges.
    asked: HashMap<String, u32>,
}

/// The small packs one operation fetched, for the next one to begin with: a file of a few bytes shares its pack with many
/// others, and it's fetched whole. (Each is named by what's in it, so it's never out of date; KEPT of WHOLE at most.)
#[derive(Default)]
pub struct Small(Vec<Verified>);

impl Cache {
    pub fn with(small: Small) -> Self {
        Self {
            packs: small.0,
            ..Self::default()
        }
    }
    pub fn small(self) -> Small {
        let mut packs = self.packs;
        packs.retain(|p| p.data.len() <= WHOLE as usize);
        Small(packs)
    }

    pub async fn get(
        &mut self,
        keys: &Keys,
        index: &Index,
        fetch: &mut impl Fetch,
        kind: Kind,
        id: &str,
    ) -> Result<Vec<u8>> {
        self.next(keys, index, fetch, kind, &[id.into()]).await
    }

    /// The first of these blobs, which are asked for in turn: those that follow it in its pack come with it.
    pub async fn next(
        &mut self,
        keys: &Keys,
        index: &Index,
        fetch: &mut impl Fetch,
        kind: Kind,
        ids: &[String],
    ) -> Result<Vec<u8>> {
        let find = |id: &String| {
            if !valid_id(id) {
                return Err(CorruptBlob);
            }
            index.entries.get(&(kind, id.clone())).ok_or(MissingBlob)
        };
        let (pack, blob) = find(ids.first().ok_or(MissingBlob)?)?;
        let key = index.key(keys, pack)?;
        if let Some(p) = self.packs.iter().find(|p| p.id == *pack) {
            return p.get(key, blob);
        }
        let prefix = format!("data/{}", &pack[..2]);
        let asked = self.asked.entry(pack.clone()).or_default();
        if index.ends.get(pack).is_none_or(|end| *end <= WHOLE)
            || (kind == Kind::Tree && *asked >= TREES)
        {
            let bytes = checked(fetch, &prefix, pack).await?;
            if self.packs.len() == KEPT {
                self.packs.remove(0);
            }
            self.packs.push(Verified::parse(key, pack, bytes)?);
            return self.packs.last().unwrap().get(key, blob);
        }
        let end = blob.end()?;
        let cut = |(p, start, bytes): &(String, u32, Vec<u8>)| -> Option<Vec<u8>> {
            let from = blob.offset.checked_sub(*start).filter(|_| p == pack)?;
            let part = bytes.get(from as usize..(end - start) as usize)?;
            Some(part.to_vec())
        };
        let mut sealed = self.range.as_ref().and_then(cut);
        if sealed.is_none() {
            let mut last = end;
            for id in &ids[1..] {
                let (p, b) = find(id)?;
                if p != pack || b.offset != last {
                    break;
                }
                last = b.end()?;
            }
            *asked += 1;
            self.range = None; // (let go of before the next one comes)
            let part = format!("{prefix}/{pack}#{}-{}", blob.offset, last - 1);
            let bytes = fetch(part).await?;
            if bytes.len() != (last - blob.offset) as usize {
                return Err(CorruptBlob);
            }
            self.range = Some((pack.clone(), blob.offset, bytes));
            sealed = self.range.as_ref().and_then(cut);
        }
        blob.open(key, &sealed.ok_or(CorruptBlob)?)
    }
}

#[derive(Serialize)]
pub struct Object {
    pub key: String,
    pub sha256: String,
    pub role: &'static str,
    #[serde(skip)]
    pub bytes: Vec<u8>,
}

#[derive(Default, Serialize)]
pub struct Staged {
    pub objects: Vec<Object>,
    pub snapshot: String,
    pub index: Vec<String>,
    pub packs: Vec<String>,
    pub declared_bytes: u64,
    // The number of the key it is under, and the list of what was before: for a volume with its first key, neither.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key_gen: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub before: Option<String>,
}

impl Staged {
    fn add(&mut self, role: &'static str, bytes: Vec<u8>) -> String {
        let sha256 = hash(&bytes);
        let prefix = match role {
            "data" => format!("data/{}", &sha256[..2]),
            "snapshot" => "snapshots".into(),
            "before" => "before".into(),
            _ => "index".into(),
        };
        self.objects.push(Object {
            key: format!("{prefix}/{sha256}"),
            sha256: sha256.clone(),
            role,
            bytes,
        });
        sha256
    }
}

#[derive(Default)]
pub struct Writer {
    staged: Staged,
    new: HashSet<(Kind, String)>,
    index: IndexFile,
    blobs: Vec<Blob>,
    data: Vec<u8>,
}

impl Writer {
    pub fn push(&mut self, key: &Key, index: &Index, kind: Kind, plain: &[u8]) -> Result<String> {
        if plain.len() > kind.limit() {
            return Err(TooLarge);
        }
        let id = hash(plain);
        let name = (kind, id.clone());
        if index.entries.contains_key(&name) || !self.new.insert(name) {
            return Ok(id);
        }
        if self.blobs.first().is_some_and(|b| b.kind != kind)
            || self.data.len() + plain.len() + 32 > PACK_TARGET
        {
            self.flush(key)?;
        }
        let bytes = key.seal(plain)?;
        self.blobs.push(Blob {
            id: id.clone(),
            kind,
            offset: self.data.len() as u32,
            length: bytes.len() as u32,
            uncompressed_length: None,
        });
        self.data.extend(bytes);
        Ok(id)
    }

    fn flush(&mut self, key: &Key) -> Result<()> {
        if self.blobs.is_empty() {
            return Ok(());
        }
        let mut header = Vec::new();
        for b in &self.blobs {
            header.push(b.kind as u8);
            header.extend(b.length.to_le_bytes());
            header.extend(hex::decode(&b.id).map_err(|_| CorruptBlob)?);
        }
        let encrypted = key.seal(&header)?;
        self.data.extend_from_slice(&encrypted);
        self.data.extend((encrypted.len() as u32).to_le_bytes());
        let id = self.staged.add("data", std::mem::take(&mut self.data));
        self.staged.packs.push(id.clone());
        self.index.packs.push(Pack {
            id,
            key: None,
            blobs: std::mem::take(&mut self.blobs),
        });
        Ok(())
    }

    /// The staged push. Refused with TooLarge past the commit validator's limits, before anything is uploaded. On
    /// success the new index file counts as loaded: a next edit names it and dedups against its blobs (until the
    /// next load_index replaces the set), so two pushes in a row never drop the first one's index.
    pub fn finish(
        mut self,
        keys: &Keys,
        index: &mut Index,
        snapshot: &[u8],
        size: u64,
    ) -> Result<Staged> {
        self.listed(keys.current(), index)?;
        self.staged.close(keys, snapshot, size)?;
        self.known(keys, index)
    }

    /// The last pack, and the index file for all of them.
    fn listed(&mut self, key: &Key, index: &Index) -> Result<()> {
        self.flush(key)?;
        let added = usize::from(!self.index.packs.is_empty());
        if self.staged.packs.len() > MAX_STAGED_PACKS || index.ids.len() + added > MAX_INDEX_FILES {
            return Err(TooLarge);
        }
        let s = &mut self.staged;
        s.index = index.ids.clone();
        // (no new blobs, no index file: HEAD keeps the old list)
        if added == 1 {
            let id = s.add("index", key.seal(&serde_json::to_vec(&self.index)?)?);
            s.index.push(id);
        }
        Ok(())
    }
    /// The new index file counts as loaded.
    fn known(self, keys: &Keys, index: &mut Index) -> Result<Staged> {
        for pack in self.index.packs {
            index.add(pack, keys.number())?;
        }
        index.ids = self.staged.index.clone();
        Ok(self.staged)
    }

    /// Whether something was pushed that no index file says yet.
    pub fn open(&self) -> bool {
        !self.blobs.is_empty() || !self.index.packs.is_empty()
    }
    /// How many packs there are, with the one that isn't full.
    pub fn packs(&self) -> usize {
        self.staged.packs.len() + usize::from(!self.blobs.is_empty())
    }
    /// The files' pieces that were pushed, each with its length.
    pub fn pieces(&self) -> HashMap<String, usize> {
        let packed = self.index.packs.iter().flat_map(|p| &p.blobs);
        let data = packed.chain(&self.blobs).filter(|b| b.kind == Kind::Data);
        data.map(|b| (b.id.clone(), b.length as usize - 32))
            .collect()
    }
    #[cfg(test)]
    pub fn as_if(&mut self, packs: usize) {
        self.staged.packs = vec![String::new(); packs];
    }
    /// The packs that are full by now, which aren't kept here.
    pub fn full(&mut self) -> Vec<Object> {
        std::mem::take(&mut self.staged.objects)
    }
    /// What was pushed, without a snapshot.
    pub fn step(mut self, keys: &Keys, index: &mut Index) -> Result<Staged> {
        self.listed(keys.current(), index)?;
        self.known(keys, index)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn untrusted_sizes_and_offsets() {
        let mut b = Blob {
            id: hash(b""),
            kind: Kind::Data,
            offset: 0,
            length: 8 * 1024 * 1024 + 32,
            uncompressed_length: None,
        };
        assert_eq!(b.end(), Ok(b.length));
        b.length += 1;
        assert_eq!(b.end(), Err(TooLarge));
        b.length = 32;
        b.uncompressed_length = Some(8 * 1024 * 1024 + 1);
        assert_eq!(b.end(), Err(TooLarge));
        b.kind = Kind::Tree;
        b.uncompressed_length = Some(64 * 1024 * 1024 + 1);
        assert_eq!(b.end(), Err(TooLarge));
        b.uncompressed_length = None;
        b.offset = u32::MAX;
        assert_eq!(b.end(), Err(CorruptBlob));
        b.offset = 0;
        b.length = 31;
        assert_eq!(b.end(), Err(CorruptBlob));
    }

    #[test]
    fn zstd_bounds_before_and_during_decode() {
        let data = vec![5; 8192];
        let frame = zstd::stream::encode_all(data.as_slice(), 0).unwrap();
        assert_eq!(decompress(&frame, 8 * MIB, Some(8192)), Ok(data));
        assert_eq!(decompress(&frame, 8 * MIB, Some(8191)), Err(TooLarge));
        assert_eq!(decompress(&frame, 8 * MIB, Some(8193)), Err(CorruptBlob));
        assert!(decompress(&frame[..frame.len() - 1], 8 * MIB, None).is_err());
        let mut trailing = frame.clone();
        trailing.push(0);
        assert_eq!(decompress(&trailing, 8 * MIB, None), Err(CorruptBlob));
        // Single segment with huge content size, then a huge window descriptor.
        for desc in [0xe0, 0] {
            let mut bytes = vec![0x28, 0xb5, 0x2f, 0xfd, desc];
            bytes.extend([0xff; 8]);
            assert_eq!(decompress(&bytes, 8 * MIB, None), Err(TooLarge));
        }
    }

    #[test]
    fn authenticated_wrong_plaintext_id_and_out_of_pack() {
        let (key, _) = Key::create().unwrap();
        let mut writer = Writer::default();
        writer
            .push(&key, &Index::default(), Kind::Data, b"data")
            .unwrap();
        // Valid MACs, same wrong id in the header and the index.
        writer.blobs[0].id = hash(b"other");
        writer.flush(&key).unwrap();
        let data = writer.staged.objects.pop().unwrap().bytes;
        let p = Verified::parse(&key, &hash(&data), data).unwrap();
        let mut b = writer.index.packs.pop().unwrap().blobs.pop().unwrap();
        assert_eq!(p.get(&key, &b), Err(CorruptBlob));
        b.offset = 1;
        assert_eq!(p.get(&key, &b), Err(CorruptBlob));
    }

    #[test]
    fn pack_header_footer() {
        let (key, _) = Key::create().unwrap();
        let mut w = Writer::default();
        for data in [b"one", b"two"] {
            w.push(&key, &Index::default(), Kind::Data, data).unwrap();
        }
        w.flush(&key).unwrap();
        let data = &w.staged.objects[0].bytes;
        let footer = data.len() - 4;
        assert_eq!(
            u32::from_le_bytes(data[footer..].try_into().unwrap()),
            2 * 37 + 32
        );
        assert_ne!(&data[..16], &data[35..51]);
        assert_ne!(&data[..16], &data[70..86]);
    }

    // A pack that one index file lists in part and another whole, or each in another part: the one made of them lists
    // all of it, each blob once.
    #[test]
    fn merged_indexes_keep_what_either_lists() {
        use std::future::Future;
        let (key, _) = Key::create().unwrap();
        let blob = |n: u32| serde_json::json!({"id": hash(&[n as u8]), "type": "data", "offset": n * 40, "length": 40});
        let file = |packs: serde_json::Value| key.seal(packs.to_string().as_bytes()).unwrap();
        let (p, q) = (hash(b"p"), hash(b"q"));
        let files: HashMap<String, Vec<u8>> = [
            serde_json::json!({"packs": [{"id": p, "blobs": [blob(1)]}]}),
            serde_json::json!({"packs": [{"id": q, "blobs": [blob(4)]}, {"id": p, "blobs": [blob(0), blob(1)]}]}),
            serde_json::json!({"packs": [{"id": p, "blobs": [blob(2), blob(1)]}, {"id": q, "blobs": [blob(4)]}]}),
        ]
        .map(&file)
        .map(|b| (hash(&b), b))
        .into();
        let ids: Vec<String> = files.keys().cloned().collect();
        let keys = Keys::first(key);
        let mut fetch = async |k: String| Ok(files[&k["index/".len()..]].clone());
        let made = std::pin::pin!(Index::merge(&keys, &mut fetch, &ids));
        let mut cx = std::task::Context::from_waker(std::task::Waker::noop());
        let std::task::Poll::Ready(Ok(made)) = made.poll(&mut cx) else {
            panic!()
        };
        let one: IndexFile =
            serde_json::from_slice(&keys.current().unseal(&made).unwrap()).unwrap();
        let mut got: Vec<(String, Vec<u32>)> = one
            .packs
            .into_iter()
            .map(|p| (p.id, p.blobs.iter().map(|b| b.offset / 40).collect()))
            .collect();
        for g in &mut got {
            g.1.sort_unstable();
        }
        got.sort();
        let mut want = vec![(p, vec![0, 1, 2]), (q, vec![4])];
        want.sort();
        assert_eq!(got, want);
    }
}
