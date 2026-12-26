//! A tree as plain arrays and back, so that a caller can keep it between two batches.

use crate::cf::{Cf, FeatureForm};
use crate::error::BirchError;
use crate::tree::{Entry, Node, Params, Tree};

/// A tree of the default form.  The leaves come first, in the order of their chain, and the root last; the entries stand
/// node after node.  So the first entries are the leaf entries in leaf order.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Parts {
    pub dim: usize,
    pub leaves: usize,
    /// the number of entries of each node
    pub counts: Vec<u32>,
    /// the child of each entry of the non-leaf nodes: a node's number
    pub links: Vec<u32>,
    pub n: Vec<f64>,
    pub s: Vec<f64>,
    /// `dim` numbers for each entry
    pub mean: Vec<f64>,
    pub low: Vec<f64>,
}

const BAD: BirchError = BirchError::Internal("the parts are not those of a tree");

impl Tree {
    /// The tree as arrays, all in one pass.  The entries' ids are not kept.
    pub fn to_parts(&self, cancel: &dyn Fn() -> bool) -> Result<Parts, BirchError> {
        if self.broken {
            return Err(BirchError::Broken);
        }
        if self.params.form != FeatureForm::Betula {
            return Err(BirchError::BadShape("only the default form has parts".into()));
        }
        let Some(d) = self.dim else { return Ok(Parts::default()) };
        if self.nodes.len() > u32::MAX as usize || self.params.branching.min(self.entry_count) > u32::MAX as usize {
            return Err(BirchError::TooLarge("nodes".into()));
        }
        let mut order: Vec<usize> = Vec::with_capacity(self.nodes.len());
        let mut cur = Some(self.first_leaf);
        while let Some(i) = cur {
            if order.len() == self.nodes.len() {
                return Err(BirchError::Internal("leaf chain cycle"));
            }
            order.push(i);
            cur = self.nodes[i].next_leaf;
        }
        let leaves = order.len();
        order.extend((0..self.nodes.len()).filter(|&i| !self.nodes[i].leaf && i != self.root));
        if !self.nodes[self.root].leaf {
            order.push(self.root);
        }
        let mut number = vec![0u32; self.nodes.len()];
        for (new, &old) in order.iter().enumerate() {
            number[old] = new as u32;
        }
        let e = self.entry_count;
        let mut p = Parts {
            dim: d,
            leaves,
            counts: Vec::with_capacity(order.len()),
            links: Vec::with_capacity(e - self.leaf_entry_count),
            n: Vec::with_capacity(e),
            s: Vec::with_capacity(e),
            mean: Vec::with_capacity(e * d),
            low: Vec::with_capacity(e * d),
        };
        let mut work = 0usize;
        for &i in &order {
            let node = &self.nodes[i];
            work += node.entries.len() * d;
            if work >= 1 << 22 {
                work = 0;
                if cancel() {
                    return Err(BirchError::Cancelled { inserted: 0 });
                }
            }
            p.counts.push(node.entries.len() as u32);
            for x in &node.entries {
                if !node.leaf {
                    p.links.push(number[x.link]);
                }
                p.n.push(x.cf.n);
                p.s.push(x.cf.s);
                p.mean.extend_from_slice(&x.cf.mean);
                // (a feature of one point has no low part)
                p.low.extend_from_slice(&x.cf.low);
                p.low.resize(p.mean.len(), 0.0);
            }
        }
        Ok(p)
    }

    /// The tree that `to_parts` was asked of, to the bit in everything that later insertions compute.  Its leaf entries get
    /// new ids, their places in leaf order.
    pub fn from_parts(params: Params, p: &Parts, cancel: &dyn Fn() -> bool) -> Result<Tree, BirchError> {
        let mut t = Tree::new(params)?;
        if params.form != FeatureForm::Betula {
            return Err(BirchError::BadShape("only the default form has parts".into()));
        }
        if p.counts.is_empty() {
            return Ok(t);
        }
        let (d, e, nodes) = (p.dim, p.n.len(), p.counts.len());
        let entries: u64 = p.counts.iter().map(|&c| c as u64).sum();
        let leaf_entries: u64 = p.counts.iter().take(p.leaves).map(|&c| c as u64).sum();
        let numbers = e.checked_mul(d).ok_or(BAD)?;
        if d == 0 || p.leaves == 0 || p.leaves > nodes || entries != e as u64 || p.s.len() != e || p.mean.len() != numbers || p.low.len() != numbers || p.links.len() as u64 != entries - leaf_entries {
            return Err(BAD);
        }
        if p.counts.iter().any(|&c| c == 0 || c as usize > params.branching) {
            return Err(BAD);
        }
        // every node but the last, the root, is the child of one entry
        let mut child = vec![false; nodes];
        for &l in &p.links {
            match child.get_mut(l as usize) {
                Some(c) if !*c => *c = true,
                _ => return Err(BAD),
            }
        }
        if child.pop() != Some(false) || child.contains(&false) {
            return Err(BAD);
        }
        let (mut at, mut links) = (0usize, p.links.iter());
        t.nodes = Vec::with_capacity(nodes);
        let mut work = 0usize;
        for (i, &c) in p.counts.iter().enumerate() {
            work += c as usize * d;
            if work >= 1 << 22 {
                work = 0;
                if cancel() {
                    return Err(BirchError::Cancelled { inserted: 0 });
                }
            }
            let leaf = i < p.leaves;
            let mut list = Vec::with_capacity(c as usize);
            for _ in 0..c {
                let link = if leaf { at } else { *links.next().ok_or(BAD)? as usize };
                let row = at * d..(at + 1) * d;
                list.push(Entry { cf: Cf { n: p.n[at], mean: p.mean[row.clone()].to_vec(), low: p.low[row].to_vec(), s: p.s[at], ls: Vec::new() }, link });
                at += 1;
            }
            t.nodes.push(Node { leaf, entries: list, next_leaf: (i + 1 < p.leaves).then_some(i + 1) });
        }
        t.root = nodes - 1;
        t.first_leaf = 0;
        // (a circle of non-leaf nodes beside the tree would not be reached from the root: the leaves' depth is walked to)
        let mut node = t.root;
        while !t.nodes[node].leaf {
            t.height += 1;
            node = t.nodes[node].entries[0].link;
            if t.height > nodes {
                return Err(BAD);
            }
        }
        t.dim = Some(d);
        t.entry_count = e;
        t.leaf_entry_count = leaf_entries as usize;
        t.forward = (0..t.leaf_entry_count).collect();
        Ok(t)
    }
}
