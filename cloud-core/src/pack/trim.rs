//! What of a volume's packs is still needed, and the same volume without the rest.
use super::*;
use std::collections::BTreeSet;

/// A pack: how long it is, how much of it its blobs are, and how much of that is needed.
#[derive(Serialize)]
pub struct Room {
    pub id: String,
    pub bytes: u64,
    pub blobs: u64,
    pub used: u64,
}
pub type Used = HashSet<(Kind, String)>;

/// An index file's text is no longer than about this: a browser opens it in one go.
const PART: usize = 8 * MIB;

impl Index {
    /// Whether the index knows where a blob is.
    pub fn has(&self, kind: Kind, id: &str) -> bool {
        self.entries.contains_key(&(kind, id.into()))
    }

    /// Every pack, by name. A blob that is in two is needed only where a reader looks for it. One that is needed and in none
    /// is an error, and nothing is said of the others.
    pub fn room(&self, used: &Used) -> Result<Vec<Room>> {
        let mut by: HashMap<&str, u64> = HashMap::new();
        for name in used {
            let (pack, b) = self.entries.get(name).ok_or(MissingBlob)?;
            *by.entry(pack).or_default() += u64::from(b.length);
        }
        let mut all = Vec::new();
        for (id, &bytes) in &self.sizes {
            all.push(Room {
                id: id.clone(),
                bytes,
                blobs: self.ends.get(id).copied().unwrap_or(0).into(),
                used: by.get(id.as_str()).copied().unwrap_or(0),
            });
        }
        all.sort_by(|a, b| a.id.cmp(&b.id));
        Ok(all)
    }

    /// Index files, and the packs written anew for them, that have all that is `used`: the packs without anything of it are left
    /// out, and of those in `rewrite` only what is used goes on, in new packs under the current key. The other packs stay as
    /// they are. Also the names of all that are left out. Nothing in memory changes.
    pub async fn trim(
        &self,
        keys: &Keys,
        fetch: &mut impl Fetch,
        used: &Used,
        rewrite: &BTreeSet<String>,
    ) -> Result<(Staged, Vec<Room>)> {
        let mut room = self.room(used)?;
        if !rewrite.iter().all(|id| self.sizes.contains_key(id)) {
            return Err(Unsupported);
        }
        let (mut stay, mut anew) = (Vec::new(), Vec::new());
        let gone: BTreeSet<&str> = room
            .iter()
            .filter(|r| r.used == 0 || rewrite.contains(&r.id))
            .map(|r| r.id.as_str())
            .collect();
        for p in Self::packs(keys, fetch, &self.ids).await?.packs {
            if !gone.contains(p.id.as_str()) {
                stay.push(p);
                continue;
            }
            for b in p.blobs {
                let name = (b.kind, b.id.clone());
                // (needed, and here that it is looked for)
                if used.contains(&name)
                    && self
                        .entries
                        .get(&name)
                        .is_some_and(|(q, c)| *q == p.id && *c == b)
                {
                    anew.push((b.kind == Kind::Tree, p.id.clone(), b.offset, b.id));
                }
            }
        }
        // (a pack has one kind, and what lies side by side is read in one go)
        anew.sort();
        let mut writer = Writer::default();
        let (mut cache, none) = (Cache::default(), Self::default());
        let ids: Vec<String> = anew.iter().map(|x| x.3.clone()).collect();
        for (i, (tree, ..)) in anew.iter().enumerate() {
            let kind = if *tree { Kind::Tree } else { Kind::Data };
            let to = anew[i..].iter().take_while(|x| x.0 == *tree).count();
            let plain = cache.next(keys, self, fetch, kind, &ids[i..i + to]).await?;
            if writer.push(keys.current(), &none, kind, &plain)? != ids[i] {
                return Err(CorruptBlob);
            }
        }
        writer.flush(keys.current())?;
        let mut staged = writer.staged;
        stay.extend(writer.index.packs);

        // The index files, and then all of them read as a reader would: nothing that is needed may be missing.
        let mut after = Self::default();
        let mut part = (IndexFile::default(), 0);
        let mut packs = stay.into_iter().peekable();
        while let Some(p) = packs.next() {
            part.1 += 100 + 170 * p.blobs.len();
            part.0.packs.push(p);
            if part.1 < PART && packs.peek().is_some() {
                continue;
            }
            let (file, _) = std::mem::replace(&mut part, (IndexFile::default(), 0));
            let id = staged.add("index", keys.current().seal(&serde_json::to_vec(&file)?)?);
            staged.index.push(id);
            for p in file.packs {
                let number = p.key.unwrap_or(keys.number());
                after.add(p, number)?;
            }
        }
        if staged.packs.len() > MAX_STAGED_PACKS || staged.index.len() > MAX_INDEX_FILES {
            return Err(TooLarge);
        }
        // (a pack that stays is listed whole, as it was, with what no version needs of it)
        for (id, n) in &self.numbers {
            if !gone.contains(id.as_str())
                && (after.numbers.get(id) != Some(n)
                    || after.sizes.get(id) != self.sizes.get(id)
                    || after.ends.get(id) != self.ends.get(id))
            {
                return Err(CorruptBlob);
            }
        }
        for (kind, id) in used {
            let (pack, _) = after.pack(*kind, id)?;
            if gone.contains(pack.as_str())
                || after.plain_len(*kind, id)? != self.plain_len(*kind, id)?
            {
                return Err(CorruptBlob);
            }
        }
        let gone: BTreeSet<String> = gone.into_iter().map(str::to_owned).collect();
        room.retain(|r| gone.contains(&r.id));
        Ok((staged, room))
    }
}

impl Staged {
    /// A snapshot added, the last thing of a push, with the list of older keys if it may not be stored yet.
    pub fn close(&mut self, keys: &Keys, snapshot: &[u8], size: u64) -> Result<()> {
        if let Some(list) = keys.unstored() {
            self.add("before", list.to_vec());
        }
        self.snapshot = self.add("snapshot", keys.current().seal(snapshot)?);
        self.declared_bytes = size;
        if let Some((number, before)) = keys.named() {
            self.key_gen = Some(number);
            self.before = before;
        }
        Ok(())
    }
}
