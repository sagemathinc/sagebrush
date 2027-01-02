//! The index held against each pack's own table: every pack ends with a sealed list of what is in it and where, which was made
//! with it. Only that end of a pack is needed, and nothing is taken from the index in memory.
use super::*;

/// The end of a pack, by its index file's word: its bytes from `from` on, `bytes` being how long the pack is.
#[derive(Serialize, Debug, PartialEq)]
pub struct End {
    pub id: String,
    pub from: u32,
    pub bytes: u64,
}

/// The packs whose tables weren't seen yet, or didn't agree.
#[derive(Default)]
pub struct Proof(HashMap<String, Pack>);

impl Index {
    /// All packs of the loaded index files, which are read anew.
    pub async fn proof(&self, keys: &Keys, fetch: &mut impl Fetch) -> Result<Proof> {
        let all = Self::packs(keys, fetch, &self.ids).await?.packs;
        let named = |mut p: Pack| {
            p.key = Some(p.key.unwrap_or(keys.number())); // (whatever key comes next)
            (p.id.clone(), p)
        };
        Ok(Proof(all.into_iter().map(named).collect()))
    }
}

impl Proof {
    pub fn ends(&self) -> Result<Vec<End>> {
        let end = |p: &Pack| {
            let ends = p.blobs.iter().map(Blob::end);
            Ok(End {
                id: p.id.clone(),
                from: ends
                    .collect::<Result<Vec<_>>>()?
                    .into_iter()
                    .max()
                    .unwrap_or(0),
                bytes: p.size()?,
            })
        };
        let mut all = self.0.values().map(end).collect::<Result<Vec<_>>>()?;
        all.sort_by(|a, b| a.id.cmp(&b.id));
        Ok(all)
    }
    /// Whether the pack's table, in its last bytes from `End::from` on, and the index say the same: the same blobs, each of that
    /// kind and length, at that place, and no other on either side. One that does is no longer among `ends`.
    pub fn agrees(&mut self, keys: &Keys, id: &str, end: &[u8]) -> Result<bool> {
        let pack = self.0.get(id).ok_or(MissingBlob)?;
        let key = keys.numbered_key(pack.key.ok_or(CorruptBlob)?)?;
        let same = || -> Result<bool> {
            let from = pack
                .blobs
                .iter()
                .map(Blob::end)
                .collect::<Result<Vec<_>>>()?;
            let from = from.into_iter().max().unwrap_or(0) as usize;
            let (sealed, len) = end.split_last_chunk::<4>().ok_or(CorruptBlob)?;
            if u32::from_le_bytes(*len) as usize != sealed.len() {
                return Err(CorruptBlob);
            }
            let mut table = table(&key.unseal(sealed)?, from)?;
            // (each place once: a blob named twice doesn't stand for another)
            let each = |b: &Blob| table.remove(&b.offset).as_ref() == Some(b);
            Ok(pack.blobs.iter().all(each) && table.is_empty())
        };
        let same = same().unwrap_or(false);
        if same {
            self.0.remove(id);
        }
        Ok(same)
    }
}

#[cfg(test)]
mod tests;
