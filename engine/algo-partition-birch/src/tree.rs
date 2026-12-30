//! The CF-tree: insertion, splits, rebuild, labels.

use crate::cf::{sqdist_low, Cf, FeatureForm};
use crate::error::BirchError;
use crate::input::{filled, Points};
use crate::nearest::{label_points, pack};

/// Most threshold-raising rounds in one limited insertion step.
pub const MAX_ROUNDS: usize = 4096;
/// Most insertions between two cancel polls.
const POLL: usize = 256;
/// Work (coordinate differences) after which cancel is polled before the next step.
const POLL_WORK: u64 = 1 << 23;

/// Bytes of a tree with these counts, leaf and non-leaf entries alike. Counted per node: its
/// slot (three times, for the moment in which the node list grows) and an entry list of at
/// least 4; per entry: its slot twice (spare capacity), and two vectors of `d` numbers with
/// 32 bytes of allocator overhead each; per id: 8 bytes, three times for growth.
fn tree_bytes(nodes: usize, entries: usize, ids: usize, d: usize) -> u64 {
    let node = 3 * size_of::<Node>() as u64 + 4 * size_of::<Entry>() as u64 + 32;
    let entry = (d as u64).saturating_mul(16).saturating_add(2 * size_of::<Entry>() as u64 + 64);
    (nodes as u64).saturating_mul(node).saturating_add((entries as u64).saturating_mul(entry)).saturating_add(24 * ids as u64)
}

/// Append; the capacity stays at most twice the length (at least 4).
fn push_entry(v: &mut Vec<Entry>, e: Entry) {
    if v.len() == v.capacity() {
        v.reserve_exact(v.len().max(4));
    }
    v.push(e);
}

/// Decides when to ask the cancel callback: at the first step, after POLL steps, or as soon
/// as POLL_WORK coordinate differences were computed since the last question.
struct Poller<'a> {
    cancel: &'a dyn Fn() -> bool,
    steps: usize,
    work: u64,
}

impl<'a> Poller<'a> {
    fn new(cancel: &'a dyn Fn() -> bool) -> Self {
        Poller { cancel, steps: POLL, work: 0 }
    }
    /// Count one step; true if the caller must stop.
    fn stop(&mut self) -> bool {
        if self.steps >= POLL || self.work >= POLL_WORK {
            self.steps = 0;
            self.work = 0;
            if (self.cancel)() {
                return true;
            }
        }
        self.steps += 1;
        false
    }
}

/// Tree parameters.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Params {
    pub threshold: f64,
    pub branching: usize,
    pub form: FeatureForm,
}

impl Default for Params {
    fn default() -> Self {
        Params { threshold: 0.5, branching: 50, form: FeatureForm::Betula }
    }
}

/// An entry: a feature and, in a leaf, the entry id; in a non-leaf node, the child index.
#[derive(Debug, Clone)]
pub struct Entry {
    pub cf: Cf,
    pub link: usize,
}

/// A node of the tree.
#[derive(Debug, Clone)]
pub struct Node {
    pub leaf: bool,
    pub entries: Vec<Entry>,
    /// Next leaf in the leaf chain (leaves only).
    pub next_leaf: Option<usize>,
}

/// One leaf entry as reported.
#[derive(Debug, Clone, PartialEq)]
pub struct LeafEntry {
    pub id: usize,
    pub n: f64,
    /// The mean, rounded to double.
    pub mean: Vec<f64>,
    /// What the rounding left out: the tree computes with `mean + low` (empty means zero).
    pub low: Vec<f64>,
    pub s: f64,
    pub radius: f64,
}

/// What the global step should do with the leaf entries.
#[derive(Debug, Clone)]
pub enum Global {
    Identity,
    Caller(Vec<usize>),
    Ward { k: usize, weighted: bool },
}

/// Result of a limited insertion.
#[derive(Debug, Clone)]
pub struct LimitedReport {
    pub ids: Vec<usize>,
    pub rebuilds: usize,
}

/// A BIRCH CF-tree.
#[derive(Debug, Clone)]
pub struct Tree {
    pub(crate) params: Params,
    pub(crate) dim: Option<usize>,
    pub(crate) nodes: Vec<Node>,
    pub(crate) root: usize,
    pub(crate) first_leaf: usize,
    pub(crate) height: usize,
    pub(crate) leaf_entry_count: usize,
    /// Entries of all nodes, leaf and non-leaf.
    pub(crate) entry_count: usize,
    pub(crate) forward: Vec<usize>,
    max_bytes: u64,
    /// An insertion ended in the middle of a point: the entries above it don't count it.
    pub(crate) broken: bool,
    /// Coordinate differences computed so far (for the cancel polls).
    work: u64,
}

fn nearest(entries: &[Entry], x: &Cf) -> Option<usize> {
    let mut best: Option<(usize, f64)> = None;
    for (i, e) in entries.iter().enumerate() {
        let d = sqdist_low(&e.cf.mean, &e.cf.low, &x.mean, &x.low);
        match best {
            Some((_, bd)) if !(d < bd) => {}
            _ => best = Some((i, d)),
        }
    }
    best.map(|b| b.0)
}

fn check_params(p: &Params) -> Result<(), BirchError> {
    if !p.threshold.is_finite() || !(p.threshold > 0.0) {
        return Err(BirchError::BadThreshold);
    }
    if p.branching < 2 {
        return Err(BirchError::BadBranching);
    }
    Ok(())
}

impl Tree {
    /// An empty tree.
    pub fn new(params: Params) -> Result<Tree, BirchError> {
        check_params(&params)?;
        Ok(Tree {
            params,
            dim: None,
            nodes: vec![Node { leaf: true, entries: Vec::new(), next_leaf: None }],
            root: 0,
            first_leaf: 0,
            height: 1,
            leaf_entry_count: 0,
            entry_count: 0,
            forward: Vec::new(),
            max_bytes: u64::MAX,
            broken: false,
            work: 0,
        })
    }

    /// Set the caller's bound on the tree's memory, as `counted_bytes` counts it (there is none by default).
    pub fn set_max_bytes(&mut self, v: u64) {
        self.max_bytes = v;
    }
    /// The tree's memory in bytes, as the bound counts it.
    pub fn counted_bytes(&self) -> u64 {
        tree_bytes(self.nodes.len(), self.entry_count, self.forward.len(), self.dim.unwrap_or(0))
    }

    pub fn params(&self) -> Params {
        self.params
    }
    pub fn dim(&self) -> Option<usize> {
        self.dim
    }
    pub fn height(&self) -> usize {
        self.height
    }
    pub fn root(&self) -> usize {
        self.root
    }
    pub fn first_leaf(&self) -> usize {
        self.first_leaf
    }
    pub fn nodes(&self) -> &[Node] {
        &self.nodes
    }
    pub fn leaf_entry_count(&self) -> usize {
        self.leaf_entry_count
    }

    /// (leaf nodes, non-leaf nodes).
    pub fn node_counts(&self) -> (usize, usize) {
        let leaves = self.nodes.iter().filter(|n| n.leaf).count();
        (leaves, self.nodes.len() - leaves)
    }

    /// Total feature (n, mean, S) of everything inserted; None when empty.
    pub fn root_feature(&self) -> Option<(f64, Vec<f64>, f64)> {
        let f = self.params.form;
        let c = Cf::merge_all(self.nodes.get(self.root)?.entries.iter().map(|e| &e.cf), f)?;
        Some((c.n, c.mean.clone(), c.sum_sq_dev(f)))
    }

    /// Leaf entries in leaf-chain order.
    pub fn leaf_entries(&self) -> Vec<LeafEntry> {
        let f = self.params.form;
        let mut out = Vec::with_capacity(self.leaf_entry_count);
        let mut cur = Some(self.first_leaf);
        let mut guard = 0usize;
        while let Some(i) = cur {
            guard += 1;
            if guard > self.nodes.len() {
                break;
            }
            let Some(node) = self.nodes.get(i) else { break };
            for e in &node.entries {
                out.push(LeafEntry { id: e.link, n: e.cf.n, mean: e.cf.mean.clone(), low: e.cf.low.clone(), s: e.cf.sum_sq_dev(f), radius: e.cf.radius(f) });
            }
            cur = node.next_leaf;
        }
        out
    }

    fn alloc_id(&mut self) -> usize {
        let id = self.forward.len();
        self.forward.push(id);
        id
    }

    /// Final entry id that `id` was merged into (through rebuilds).
    fn final_id(&self, mut id: usize) -> Option<usize> {
        for _ in 0..=self.forward.len() {
            let nx = *self.forward.get(id)?;
            if nx == id {
                return Some(id);
            }
            id = nx;
        }
        None
    }

    /// Leaf-order index of the entry that now holds entry id `id`.
    pub fn resolve(&self, id: usize) -> Option<usize> {
        self.resolve_all(&[id]).ok()?.first().copied().flatten()
    }

    /// `resolve` for many ids at once (one pass over the leaves).
    pub fn resolve_all(&self, ids: &[usize]) -> Result<Vec<Option<usize>>, BirchError> {
        let mut pos: Vec<Option<usize>> = vec![None; self.forward.len()];
        for (k, e) in self.leaf_entries().iter().enumerate() {
            if let Some(p) = pos.get_mut(e.id) {
                *p = Some(k);
            }
        }
        // the final position of every id, each forwarding chain followed from its start (not compressed)
        let mut fin: Vec<Option<usize>> = vec![None; self.forward.len()];
        for i in 0..self.forward.len() {
            fin[i] = self.final_id(i).and_then(|f| pos.get(f).copied().flatten());
        }
        Ok(ids.iter().map(|&i| fin.get(i).copied().flatten()).collect())
    }

    /// Whether the tree stays within its memory bound when an entry is appended to `leaf`
    /// (reached by `path`), with every split and new root that follows from it.
    fn append_fits(&self, path: &[(usize, usize)], leaf: usize, new_id: bool) -> bool {
        let b = self.params.branching;
        let (mut nodes, mut entries) = (self.nodes.len(), self.entry_count + 1);
        let mut above = path.iter().rev();
        let mut cur = leaf;
        while self.nodes.get(cur).is_some_and(|n| n.entries.len() >= b) {
            nodes += 1;
            entries += 1;
            match above.next() {
                Some(&(parent, _)) => cur = parent,
                None => {
                    // a new root with two entries
                    nodes += 1;
                    entries += 1;
                    break;
                }
            }
        }
        tree_bytes(nodes, entries, self.forward.len() + new_id as usize, self.dim.unwrap_or(0)) <= self.max_bytes
    }

    /// Insert one feature. Returns the id of the leaf entry that absorbed or received it.
    /// `TreeFull` comes before any change of the tree.
    fn insert_cf(&mut self, p: Cf, keep_id: Option<usize>, cancel: &dyn Fn() -> bool) -> Result<usize, BirchError> {
        let form = self.params.form;
        let b = self.params.branching;
        let t2 = self.params.threshold * self.params.threshold;
        let d = p.mean.len() as u64;
        self.work += d;
        let mut path: Vec<(usize, usize)> = Vec::with_capacity(self.height);
        let mut node = self.root;
        loop {
            let nd = self.nodes.get(node).ok_or(BirchError::Internal("node index"))?;
            self.work += nd.entries.len() as u64 * d;
            if nd.leaf {
                break;
            }
            let idx = nearest(&nd.entries, &p).ok_or(BirchError::Internal("empty non-leaf node"))?;
            path.push((node, idx));
            node = nd.entries[idx].link;
            if path.len() > self.height {
                return Err(BirchError::Internal("path longer than height"));
            }
        }
        // leaf
        let absorbed;
        let merged_into = {
            let leaf = &self.nodes[node];
            match nearest(&leaf.entries, &p) {
                Some(i) => {
                    let r2 = leaf.entries[i].cf.merged_sq_radius(&p, form);
                    if !r2.is_finite() {
                        return Err(BirchError::Overflow);
                    }
                    (r2 <= t2).then_some(i)
                }
                None => None,
            }
        };
        match merged_into {
            Some(i) => {
                let e = &mut self.nodes[node].entries[i];
                e.cf.merge(&p, form, true);
                if !e.cf.n.is_finite() || !e.cf.s.is_finite() {
                    return Err(BirchError::Overflow);
                }
                absorbed = e.link;
            }
            None => {
                if !self.append_fits(&path, node, keep_id.is_none()) {
                    return Err(BirchError::TreeFull { inserted: 0 });
                }
                let id = match keep_id {
                    Some(k) => k,
                    None => self.alloc_id(),
                };
                push_entry(&mut self.nodes[node].entries, Entry { cf: p.clone(), link: id });
                self.leaf_entry_count += 1;
                self.entry_count += 1;
                absorbed = id;
            }
        }
        let mut split = if self.nodes[node].entries.len() > b { Some(self.split_node(node, cancel)?) } else { None };
        for &(pn, pi) in path.iter().rev() {
            match split {
                Some((n1, n2)) => {
                    let cf1 = self.node_cf(n1)?;
                    let cf2 = self.node_cf(n2)?;
                    let parent = &mut self.nodes[pn];
                    let slot = parent.entries.get_mut(pi).ok_or(BirchError::Internal("path index"))?;
                    slot.cf = cf1;
                    push_entry(&mut parent.entries, Entry { cf: cf2, link: n2 });
                    self.entry_count += 1;
                    split = if parent.entries.len() > b { Some(self.split_node(pn, cancel)?) } else { None };
                }
                None => {
                    let slot = self.nodes[pn].entries.get_mut(pi).ok_or(BirchError::Internal("path index"))?;
                    slot.cf.merge(&p, form, false);
                    if !slot.cf.n.is_finite() || !slot.cf.s.is_finite() {
                        return Err(BirchError::Overflow);
                    }
                }
            }
        }
        if let Some((n1, n2)) = split {
            let cf1 = self.node_cf(n1)?;
            let cf2 = self.node_cf(n2)?;
            self.nodes.push(Node { leaf: false, entries: vec![Entry { cf: cf1, link: n1 }, Entry { cf: cf2, link: n2 }], next_leaf: None });
            self.entry_count += 2;
            self.root = self.nodes.len() - 1;
            self.height += 1;
        }
        Ok(absorbed)
    }

    fn node_cf(&self, i: usize) -> Result<Cf, BirchError> {
        let nd = self.nodes.get(i).ok_or(BirchError::Internal("node index"))?;
        let c = Cf::merge_all(nd.entries.iter().map(|e| &e.cf), self.params.form).ok_or(BirchError::Internal("empty node"))?;
        if !c.n.is_finite() || !c.s.is_finite() {
            return Err(BirchError::Overflow);
        }
        Ok(c)
    }

    /// Split node `i` (which has B+1 entries) into `i` and a new node placed after it.
    /// Cancelled in the search for the seeds, it leaves the node as it was.
    fn split_node(&mut self, i: usize, cancel: &dyn Fn() -> bool) -> Result<(usize, usize), BirchError> {
        let entries = &self.nodes[i].entries;
        let m = entries.len();
        if m < 2 {
            return Err(BirchError::Internal("split of a node with < 2 entries"));
        }
        let d = entries[0].cf.mean.len() as u64;
        self.work += m as u64 * m as u64 / 2 * d;
        let mut asked = 0u64;
        let (mut si, mut sj, mut best) = (0usize, 1usize, f64::NEG_INFINITY);
        for a in 0..m {
            asked += (m - a) as u64 * d;
            if asked >= POLL_WORK {
                asked = 0;
                if cancel() {
                    return Err(BirchError::Cancelled { inserted: 0 });
                }
            }
            for b in (a + 1)..m {
                let d = sqdist_low(&entries[a].cf.mean, &entries[a].cf.low, &entries[b].cf.mean, &entries[b].cf.low);
                if d > best {
                    best = d;
                    si = a;
                    sj = b;
                }
            }
        }
        let (ci, cj) = (&entries[si].cf, &entries[sj].cf);
        let first: Vec<bool> = entries.iter().enumerate().map(|(k, e)| k == si || sqdist_low(&e.cf.mean, &e.cf.low, &ci.mean, &ci.low) < sqdist_low(&e.cf.mean, &e.cf.low, &cj.mean, &cj.low)).collect();
        let entries = std::mem::take(&mut self.nodes[i].entries);
        let n1 = first.iter().filter(|&&x| x).count();
        let (mut g1, mut g2) = (Vec::with_capacity(n1), Vec::with_capacity(m - n1));
        for (e, &to_first) in entries.into_iter().zip(&first) {
            if to_first {
                g1.push(e);
            } else {
                g2.push(e);
            }
        }
        if g1.is_empty() || g2.is_empty() {
            return Err(BirchError::Internal("empty split half"));
        }
        let leaf = self.nodes[i].leaf;
        let next = self.nodes[i].next_leaf;
        let new_idx = self.nodes.len();
        self.nodes[i].entries = g1;
        if leaf {
            self.nodes[i].next_leaf = Some(new_idx);
        }
        self.nodes.push(Node { leaf, entries: g2, next_leaf: if leaf { next } else { None } });
        Ok((i, new_idx))
    }

    fn check_batch(&mut self, points: &Points, weights: Option<&[f64]>, cancel: &dyn Fn() -> bool) -> Result<usize, BirchError> {
        if self.broken {
            return Err(BirchError::Broken);
        }
        let d = points.cols();
        if let Some(dd) = self.dim {
            if dd != d {
                return Err(BirchError::DimensionMismatch { expected: dd, got: d });
            }
        }
        points.validate(weights, cancel)?;
        if points.rows() > 0 && self.dim.is_none() {
            self.dim = Some(d);
        }
        Ok(d)
    }

    /// Insert a batch of points in order. Returns the absorbing entry id of every point.
    pub fn insert_batch(&mut self, points: Points, weights: Option<&[f64]>, cancel: &dyn Fn() -> bool) -> Result<Vec<usize>, BirchError> {
        let r = self.insert_impl(points, weights, None, cancel)?;
        Ok(r.ids)
    }

    /// Insert a batch; whenever there are more than `max_entries` leaf entries, raise the
    /// threshold and rebuild until there are at most `max_entries`.
    pub fn insert_batch_limited(&mut self, points: Points, weights: Option<&[f64]>, max_entries: usize, cancel: &dyn Fn() -> bool) -> Result<LimitedReport, BirchError> {
        if max_entries == 0 {
            return Err(BirchError::BadLimit);
        }
        self.insert_impl(points, weights, Some(max_entries), cancel)
    }

    fn insert_impl(&mut self, points: Points, weights: Option<&[f64]>, limit: Option<usize>, cancel: &dyn Fn() -> bool) -> Result<LimitedReport, BirchError> {
        let d = self.check_batch(&points, weights, cancel)?;
        let n = points.rows();
        let mut ids = Vec::new();
        ids.try_reserve_exact(n).map_err(|_| BirchError::TooLarge("id buffer".into()))?;
        let mut buf = filled(0.0, d)?;
        let mut rebuilds = 0usize;
        let mut poll = Poller::new(cancel);
        for i in 0..n {
            if poll.stop() {
                return Err(BirchError::Cancelled { inserted: i });
            }
            let before = self.work;
            points.row_into(i, &mut buf);
            let w = weights.and_then(|w| w.get(i).copied()).unwrap_or(1.0);
            let id = self.insert_cf(Cf::point(self.params.form, w, &buf), None, cancel).map_err(|e| match e {
                BirchError::TreeFull { .. } => BirchError::TreeFull { inserted: i },
                e => {
                    self.broken = true;
                    if matches!(e, BirchError::Cancelled { .. }) { BirchError::Cancelled { inserted: i } } else { e }
                }
            })?;
            poll.work += self.work - before;
            ids.push(id);
            if let Some(lim) = limit {
                let mut rounds = 0usize;
                while self.leaf_entry_count > lim {
                    rounds += 1;
                    if rounds > MAX_ROUNDS {
                        return Err(BirchError::TooLarge("threshold rounds".into()));
                    }
                    self.next_threshold(cancel).and_then(|t| self.rebuild(t, cancel)).map_err(|e| match e {
                        BirchError::Cancelled { .. } => BirchError::Cancelled { inserted: i + 1 },
                        BirchError::TreeFull { .. } => BirchError::TreeFull { inserted: i + 1 },
                        e => e,
                    })?;
                    rebuilds += 1;
                }
            }
        }
        Ok(LimitedReport { ids, rebuilds })
    }

    /// The next threshold of the memory control: max(2T, smallest merged radius of two
    /// entries of one leaf node). `Overflow` if that is infinite (T above about 9e307).
    pub fn next_threshold(&self, cancel: &dyn Fn() -> bool) -> Result<f64, BirchError> {
        if self.broken {
            return Err(BirchError::Broken);
        }
        let f = self.params.form;
        let mut poll = Poller::new(cancel);
        let mut best = f64::INFINITY;
        for nd in self.nodes.iter().filter(|n| n.leaf) {
            for a in 0..nd.entries.len() {
                if poll.stop() {
                    return Err(BirchError::Cancelled { inserted: 0 });
                }
                poll.work += ((nd.entries.len() - a) * self.dim.unwrap_or(0)) as u64;
                for b in (a + 1)..nd.entries.len() {
                    let r = nd.entries[a].cf.merged_sq_radius(&nd.entries[b].cf, f).max(0.0).sqrt();
                    if r < best {
                        best = r;
                    }
                }
            }
        }
        let t = 2.0 * self.params.threshold;
        let t = if best.is_finite() && best > t { best } else { t };
        if !t.is_finite() {
            return Err(BirchError::Overflow);
        }
        Ok(t)
    }

    /// Rebuild from the leaf entries with threshold `new_t >= T`. On error the tree is unchanged.
    pub fn rebuild(&mut self, new_t: f64, cancel: &dyn Fn() -> bool) -> Result<(), BirchError> {
        if self.broken {
            return Err(BirchError::Broken);
        }
        if !new_t.is_finite() || !(new_t >= self.params.threshold) {
            return Err(BirchError::BadThreshold);
        }
        let mut nt = Tree::new(Params { threshold: new_t, ..self.params })?;
        nt.dim = self.dim;
        nt.forward = self.forward.clone();
        nt.max_bytes = self.max_bytes;
        let mut cur = Some(self.first_leaf);
        let mut poll = Poller::new(cancel);
        let mut guard = 0usize;
        while let Some(li) = cur {
            guard += 1;
            if guard > self.nodes.len() {
                return Err(BirchError::Internal("leaf chain cycle"));
            }
            let node = self.nodes.get(li).ok_or(BirchError::Internal("leaf index"))?;
            for e in &node.entries {
                if poll.stop() {
                    return Err(BirchError::Cancelled { inserted: 0 });
                }
                let before = nt.work;
                let got = nt.insert_cf(e.cf.clone(), Some(e.link), cancel)?;
                poll.work += nt.work - before;
                if got != e.link {
                    if let Some(f) = nt.forward.get_mut(e.link) {
                        *f = got;
                    }
                }
            }
            cur = node.next_leaf;
        }
        *self = nt;
        Ok(())
    }

    /// For each point, the leaf-order index of the nearest leaf mean `mean + low` (first on ties).
    /// Empty tree: every label is None.
    pub fn nearest_labels(&self, points: Points, cancel: &dyn Fn() -> bool) -> Result<Vec<Option<usize>>, BirchError> {
        let d = points.cols();
        if let Some(dd) = self.dim {
            if dd != d {
                return Err(BirchError::DimensionMismatch { expected: dd, got: d });
            }
        }
        points.validate(None, cancel)?;
        let le = self.leaf_entries();
        let packed = pack(le.iter().map(|e| (&e.mean[..], &e.low[..])), le.len(), d);
        let m = le.len();
        drop(le);
        label_points(points, &packed, m, d, cancel)
    }

    /// Cluster label of every leaf entry (leaf order).
    pub fn global_labels(&self, g: &Global, cancel: &dyn Fn() -> bool) -> Result<Vec<usize>, BirchError> {
        let le = self.leaf_entries();
        let m = le.len();
        match g {
            Global::Identity => Ok((0..m).collect()),
            Global::Caller(l) => {
                if l.len() != m {
                    return Err(BirchError::BadLabels(format!("{} labels for {} leaf entries", l.len(), m)));
                }
                Ok(l.clone())
            }
            Global::Ward { k, weighted } => {
                if *k == 0 {
                    return Err(BirchError::BadK);
                }
                let d = self.dim.unwrap_or(1);
                let mut means = Vec::with_capacity(m * d);
                let mut low = vec![0.0; m * d];
                for (i, e) in le.iter().enumerate() {
                    means.extend_from_slice(&e.mean);
                    for (k, &v) in e.low.iter().enumerate() {
                        low[i * d + k] = v;
                    }
                }
                let sizes: Vec<f64> = if *weighted { le.iter().map(|e| e.n).collect() } else { vec![1.0; m] };
                crate::ward::ward_core(means, low, &sizes, d, *k, cancel)
            }
        }
    }
}
