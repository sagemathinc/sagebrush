//! Old versions taken out of a volume. Only who has the key can say what a version needs, so it is found out here: every
//! version that stays is looked through, to its last folder, and then a new state of the volume is written whose index names
//! only what those need. Nothing is deleted by it. The caller stores it as any save, and has the names of what is left over.
//!
//! The new state says, sealed, which version is the oldest that was left. A reader that comes to that one and finds none
//! before it knows that they were taken away. Where no newer version says so, one that is missing is a fault.
use super::*;
use crate::pack::{Room, Used};
use std::collections::HashSet;

/// What the versions looked through so far need. What a stop half way left to be read is read with the next version, whichever
/// that is: a folder that is known is never looked into again, so nothing may be let go of here.
#[derive(Default)]
pub struct Walk {
    used: Used,
    // Where the links lead.
    links: HashSet<String>,
    // Folders still to be read.
    todo: Vec<String>,
    // The versions looked through whole, each with the one before it.
    whole: BTreeMap<String, Option<String>>,
    // How many files are in a folder, and how large they are.
    sums: HashMap<String, (u64, u64)>,
}

/// How much is in a version, and how much of that another one hasn't got.
#[derive(Serialize, Default, Debug, PartialEq)]
pub struct Less {
    pub files: u64,
    pub bytes: u64,
    pub less_files: u64,
    pub less_bytes: u64,
}

/// Files, and links, that only versions that go have, by the topmost folder that is gone with them, or the folder they were in.
#[derive(Serialize, Default, Debug, PartialEq)]
pub struct Lost {
    pub place: String,
    pub files: u64,
    pub bytes: u64,
}

#[derive(Serialize)]
pub struct Trimmed {
    #[serde(flatten)]
    pub staged: Staged,
    /// The packs that the new state doesn't name any more.
    pub gone: Vec<Room>,
    /// The oldest version left, if there were any before it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub oldest: Option<String>,
}

impl Node {
    /// Where it leads, if it is a link.
    fn leads(&self) -> Option<&str> {
        self.extra.get("linktarget").and_then(Value::as_str)
    }
    /// What is in it: a file's pieces, or where a link leads (which no piece's name can be taken for).
    fn what(&self) -> Vec<String> {
        match self.leads() {
            Some(to) => vec![format!("to {to}")],
            None => self.content.clone().unwrap_or_default(),
        }
    }
}

impl Repo {
    /// This version looked through: all it needs is known from then on, and is in the index.
    pub async fn look(&mut self, id: &str, fetch: &mut impl Fetch) -> Result<()> {
        if self.walk.whole.contains_key(id) {
            return Ok(());
        }
        let s = self.load(id, fetch).await?;
        let mut cache = Cache::default();
        self.root(&s, fetch, &mut cache).await?;
        self.walk.todo.push(s.tree);
        while let Some(tree) = self.walk.todo.last().cloned() {
            let name = (Kind::Tree, tree);
            if !self.walk.used.contains(&name) {
                let nodes = self.tree(&name.1, fetch, &mut cache).await?;
                // (from here to the end of this step nothing is awaited: a folder is known only with all that's in it)
                let mut data = Vec::new();
                let links = nodes.values().filter_map(Node::leads);
                self.walk.links.extend(links.map(str::to_owned));
                for id in nodes.values().flat_map(|n| n.content.iter().flatten()) {
                    if !self.index.has(Kind::Data, id) {
                        return Err(MissingBlob);
                    }
                    data.push((Kind::Data, id.clone()));
                }
                self.walk.todo.pop();
                self.walk
                    .todo
                    .extend(nodes.into_values().filter_map(|n| n.subtree));
                self.walk.used.extend(data);
                self.walk.used.insert(name);
            } else {
                self.walk.todo.pop();
            }
        }
        self.walk.whole.insert(id.into(), s.parent);
        Ok(())
    }

    /// The files that only versions of `go` have: of every version looked through none has their contents, and neither the
    /// newest that stays nor the oldest has a file of that name. So one that was changed or moved isn't among them. Only
    /// folders are read, each once.
    pub async fn lost(
        &self,
        go: &[String],
        newest: &str,
        oldest: &str,
        fetch: &mut impl Fetch,
    ) -> Result<Vec<Lost>> {
        let whole = |id: &str| self.walk.whole.contains_key(id);
        if !whole(newest) || !whole(oldest) {
            return Err(Unsupported);
        }
        let mut cache = Cache::default();
        let stays = [
            Some(self.load(newest, fetch).await?.tree),
            Some(self.load(oldest, fetch).await?.tree),
        ];
        let (mut seen, mut had) = (HashSet::new(), BTreeMap::<String, (u64, String)>::new());
        for id in go {
            let s = self.load(id, fetch).await?;
            self.root(&s, fetch, &mut cache).await?;
            // A folder, those of its name in the two that stay, its path, and the topmost folder on the way that they lack.
            let mut todo = vec![(s.tree, stays.clone(), String::new(), None::<String>)];
            while let Some((tree, beside, dir, top)) = todo.pop() {
                // (all in a folder that a version that stays needs is needed with it)
                if self.walk.used.contains(&(Kind::Tree, tree.clone()))
                    || !seen.insert((tree.clone(), dir.clone()))
                {
                    continue;
                }
                let mut others = Vec::new();
                for id in beside.iter().flatten() {
                    others.push(self.tree(id, fetch, &mut cache).await?);
                }
                for (name, n) in self.tree(&tree, fetch, &mut cache).await? {
                    let path = if dir.is_empty() {
                        name.clone()
                    } else {
                        format!("{dir}/{name}")
                    };
                    let same = || others.iter().filter_map(|t| t.get(&name));
                    if let Some(sub) = n.subtree {
                        let mut next = same().map(|o| o.subtree.clone());
                        let next = [next.next().flatten(), next.next().flatten()];
                        let top = top
                            .clone()
                            .or_else(|| next.iter().all(Option::is_none).then(|| path.clone()));
                        todo.push((sub, next, path, top));
                    } else if same().all(|o| o.kind != n.kind)
                        && (n
                            .content
                            .iter()
                            .flatten()
                            .any(|id| !self.walk.used.contains(&(Kind::Data, id.clone())))
                            || n.leads().is_some_and(|to| !self.walk.links.contains(to)))
                    {
                        let place = top.clone().unwrap_or_else(|| dir.clone());
                        let x = had.entry(path).or_insert((0, place));
                        x.0 = x.0.max(n.size);
                    }
                }
            }
        }
        let mut by = BTreeMap::<String, Lost>::new();
        for (size, place) in had.into_values() {
            let x = by.entry(place).or_default();
            x.files += 1;
            x.bytes += size;
        }
        // (a volume's tree is one folder, which no path names)
        Ok(by
            .into_iter()
            .map(|(place, x)| Lost {
                place: place
                    .strip_prefix("volume")
                    .unwrap_or(&place)
                    .trim_start_matches('/')
                    .into(),
                ..x
            })
            .collect())
    }

    // The files in a folder and all below it.
    async fn sum(
        &mut self,
        top: &str,
        fetch: &mut impl Fetch,
        cache: &mut Cache,
    ) -> Result<(u64, u64)> {
        let mut todo = vec![top.to_owned()];
        while let Some(id) = todo.last().cloned() {
            if !self.walk.sums.contains_key(&id) {
                let (mut n, mut below) = ((0u64, 0u64), Vec::new());
                for x in self.tree(&id, fetch, cache).await?.into_values() {
                    let more = match x.subtree {
                        Some(sub) => match self.walk.sums.get(&sub) {
                            Some(had) => *had,
                            None => {
                                below.push(sub);
                                continue;
                            }
                        },
                        None => (1, x.size),
                    };
                    n.0 = n.0.saturating_add(more.0);
                    n.1 = n.1.saturating_add(more.1);
                }
                if !below.is_empty() {
                    todo.extend(below);
                    continue;
                }
                self.walk.sums.insert(id, n);
            }
            todo.pop();
        }
        Ok(self.walk.sums[top])
    }

    /// How much is in the version `of`, and how much of that `other` hasn't got, by any name: what was changed, and what was
    /// deleted. Only folders are read, and of those that both have none, unless it seems to be more than half.
    pub async fn less(&mut self, of: &str, other: &str, fetch: &mut impl Fetch) -> Result<Less> {
        let (a, b) = (
            self.load(of, fetch).await?.tree,
            self.load(other, fetch).await?.tree,
        );
        let mut cache = Cache::default();
        let (files, bytes) = self.sum(&a, fetch, &mut cache).await?;
        let (mut gone, mut came) = (Vec::new(), HashSet::new());
        let mut todo = vec![(Some(a), Some(b.clone()))];
        while let Some((a, b)) = todo.pop() {
            if a == b {
                continue;
            }
            let mut had = match &a {
                Some(id) => self.tree(id, fetch, &mut cache).await?,
                None => Tree::new(),
            };
            let has = match &b {
                Some(id) => self.tree(id, fetch, &mut cache).await?,
                None => Tree::new(),
            };
            for (name, n) in has {
                let was = had.remove(&name);
                let same = was
                    .as_ref()
                    .is_some_and(|w| w.kind == n.kind && w.what() == n.what());
                if n.subtree.is_none() && !same {
                    came.insert(n.what());
                }
                let sub = was.as_ref().and_then(|w| w.subtree.clone());
                if sub.is_some() || n.subtree.is_some() {
                    todo.push((sub, n.subtree));
                }
                if let Some(w) = was.filter(|w| w.subtree.is_none() && !same) {
                    gone.push((w.what(), w.size));
                }
            }
            for w in had.into_values() {
                if w.subtree.is_some() {
                    todo.push((w.subtree, None));
                } else {
                    gone.push((w.what(), w.size));
                }
            }
        }
        let count = |gone: &[(Vec<String>, u64)]| {
            let bytes = gone.iter().fold(0u64, |n, x| n.saturating_add(x.1));
            (gone.len() as u64, bytes)
        };
        gone.retain(|x| !came.contains(&x.0));
        let mut less = count(&gone);
        if less.0 > files / 2 || less.1 > bytes / 2 {
            // (the same contents may be at a place where they were before, too)
            let (mut seen, mut todo) = (HashSet::new(), vec![b]);
            while let Some(id) = todo.pop() {
                for n in self.tree(&id, fetch, &mut cache).await?.into_values() {
                    if let Some(sub) = n.subtree {
                        if seen.insert(sub.clone()) {
                            todo.push(sub);
                        }
                    } else {
                        came.insert(n.what());
                    }
                }
            }
            gone.retain(|x| !came.contains(&x.0));
            less = count(&gone);
        }
        Ok(Less {
            files,
            bytes,
            less_files: less.0,
            less_bytes: less.1,
        })
    }

    /// Every pack that the index names, with how much of it the versions looked through need.
    pub fn room(&self) -> Result<Vec<Room>> {
        self.index.room(&self.walk.used)
    }

    /// The volume as it is in its newest version, `stays[0]`, with those of `stays` alone before it: each looked through, and
    /// each the one before the last. `rewrite`: packs of which only what is needed goes on, in new ones. `load_index` with the
    /// new state's list is the caller's, once it is stored.
    pub async fn trim(
        &mut self,
        stays: &[String],
        rewrite: &BTreeSet<String>,
        device: &str,
        ms: i64,
        fetch: &mut impl Fetch,
    ) -> Result<Trimmed> {
        // (pieces that were added and not stored yet are in no index file)
        self.closed()?;
        let base = stays.first().ok_or(Unsupported)?;
        let mut before = None;
        for (i, id) in stays.iter().enumerate() {
            before = self.walk.whole.get(id).ok_or(Unsupported)?.clone();
            if i + 1 < stays.len() && before.as_ref() != stays.get(i + 1) {
                return Err(Unsupported);
            }
        }
        let oldest = before.and(stays.last().cloned());
        let s = self.load(base, fetch).await?;
        let size = match s.summary.as_ref().and_then(|x| x.total_bytes_processed) {
            Some(n) => n,
            None => {
                let mut cache = Cache::default();
                let root = self.root(&s, fetch, &mut cache).await?;
                self.size(&root, fetch, &mut cache).await?
            }
        };
        let used = &self.walk.used;
        let (mut staged, gone) = self.index.trim(&self.keys, fetch, used, rewrite).await?;
        let mut snapshot = json!({"time":time(ms)?,"tree":s.tree,"paths":[if s.whole() { FOLDER } else { VOLUME }],
            "hostname":device,"username":"","parent":base,"summary":{"total_bytes_processed":size}});
        if let Some(id) = &oldest {
            snapshot["sagebrush_oldest"] = json!(id);
        }
        if let Some(said) = self.keys.say() {
            snapshot["sagebrush_key"] = json!(said);
        }
        staged.close(&self.keys, &serde_json::to_vec(&snapshot)?, size)?;
        Ok(Trimmed {
            staged,
            gone,
            oldest,
        })
    }
}

#[cfg(test)]
mod tests;
