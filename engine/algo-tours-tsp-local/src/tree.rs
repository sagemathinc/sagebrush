//! A static k-d tree over the points, and a pool of cities that can shrink.

use crate::metric::{norm, Metric, Num, NONE};
use std::cell::Cell;

const LEAF: usize = 8;

pub struct Node {
    pub lo: [f64; 3],
    pub hi: [f64; 3],
    parent: u32,
    /// Children are `left` and `left + 1`; 0 for a leaf.
    left: u32,
    from: u32,
    to: u32,
    min: u32,
    max: u32,
}

impl Node {
    /// Computed distance from p to the box: a lower bound up to rounding.
    #[inline]
    pub fn near(&self, p: &[f64; 3]) -> f64 {
        let g = |a: usize| (self.lo[a] - p[a]).max(p[a] - self.hi[a]).max(0.0);
        norm(g(0), g(1), g(2))
    }
    /// Computed distance to the farthest corner of the box.
    pub fn far(&self, p: &[f64; 3]) -> f64 {
        let g = |a: usize| (p[a] - self.lo[a]).max(self.hi[a] - p[a]);
        norm(g(0), g(1), g(2))
    }
}

pub struct Tree {
    nodes: Vec<Node>,
    perm: Vec<u32>,
    leaf: Vec<u32>,
}

impl Tree {
    /// None if cancelled.
    pub fn new(p: &[[f64; 3]], tick: &mut dyn FnMut(usize) -> bool) -> Option<Tree> {
        let mut t = Tree { nodes: vec![], perm: (0..p.len() as u32).collect(), leaf: vec![0; p.len()] };
        if p.is_empty() {
            return Some(t);
        }
        t.push(p, 0, p.len(), NONE);
        let mut at = 0;
        while at < t.nodes.len() {
            let (from, to) = (t.nodes[at].from as usize, t.nodes[at].to as usize);
            if to - from > LEAF {
                let (lo, hi) = (t.nodes[at].lo, t.nodes[at].hi);
                let width = |a: usize| hi[a] / 2.0 - lo[a] / 2.0;
                let mut axis = 0;
                for a in 1..3 {
                    if width(a) > width(axis) {
                        axis = a;
                    }
                }
                let mid = (from + to) / 2;
                // splitting by index too keeps equal points in index order
                t.perm[from..to].select_nth_unstable_by(mid - from, |&i, &j| {
                    p[i as usize][axis].total_cmp(&p[j as usize][axis]).then(i.cmp(&j))
                });
                t.nodes[at].left = t.nodes.len() as u32;
                t.push(p, from, mid, at as u32);
                t.push(p, mid, to, at as u32);
            } else {
                for k in from..to {
                    t.leaf[t.perm[k] as usize] = at as u32;
                }
            }
            at += 1;
            if tick(to - from) {
                return None;
            }
        }
        Some(t)
    }

    fn push(&mut self, p: &[[f64; 3]], from: usize, to: usize, parent: u32) {
        let mut n = Node {
            lo: [f64::INFINITY; 3],
            hi: [f64::NEG_INFINITY; 3],
            parent,
            left: 0,
            from: from as u32,
            to: to as u32,
            min: NONE,
            max: 0,
        };
        for &i in &self.perm[from..to] {
            for a in 0..3 {
                n.lo[a] = n.lo[a].min(p[i as usize][a]);
                n.hi[a] = n.hi[a].max(p[i as usize][a]);
            }
            n.min = n.min.min(i);
            n.max = n.max.max(i);
        }
        self.nodes.push(n);
    }

    /// Calls `f` for every city in a box that `open` lets through.
    pub fn visit(&self, open: impl Fn(&Node) -> bool, mut f: impl FnMut(u32)) -> usize {
        let mut stack = vec![0u32];
        let mut steps = 0;
        while let Some(at) = stack.pop() {
            let Some(n) = self.nodes.get(at as usize) else { continue };
            steps += 1;
            if !open(n) {
                continue;
            }
            if n.left != 0 {
                stack.push(n.left);
                stack.push(n.left + 1);
            } else {
                self.perm[n.from as usize..n.to as usize].iter().for_each(|&c| f(c));
                steps += (n.to - n.from) as usize;
            }
        }
        steps
    }
}

/// Cities that are still available, with a search for the best one.
pub struct Pool<'t> {
    tree: Option<&'t Tree>,
    alive: Vec<bool>,
    /// Per tree node: the smallest available index.
    min: Vec<u32>,
    list: Vec<u32>,
    place: Vec<u32>,
    /// Work done by the searches, for the cancel polling.
    pub steps: Cell<usize>,
}

impl<'t> Pool<'t> {
    pub fn new(n: usize, tree: Option<&'t Tree>) -> Self {
        let all: Vec<u32> = (0..n as u32).collect();
        Pool {
            tree,
            alive: vec![true; n],
            min: tree.map_or(vec![], |t| t.nodes.iter().map(|n| n.min).collect()),
            place: if tree.is_some() { vec![] } else { all.clone() },
            list: if tree.is_some() { vec![] } else { all },
            steps: Cell::new(0),
        }
    }

    /// A pool over the tree without any city yet.
    pub fn empty(n: usize, tree: &'t Tree) -> Self {
        let min = vec![NONE; tree.nodes.len()];
        Pool { tree: Some(tree), alive: vec![false; n], min, list: vec![], place: vec![], steps: Cell::new(0) }
    }

    /// Adds a city to a pool over a tree.
    pub fn insert(&mut self, c: u32) {
        let Some(t) = self.tree else { return };
        self.alive[c as usize] = true;
        let mut at = t.leaf[c as usize];
        while at != NONE && self.min[at as usize] > c {
            self.min[at as usize] = c;
            at = t.nodes[at as usize].parent;
        }
    }

    pub fn has(&self, c: u32) -> bool {
        self.alive[c as usize]
    }

    pub fn remove(&mut self, c: u32) {
        if !std::mem::replace(&mut self.alive[c as usize], false) {
            return;
        }
        let Some(t) = self.tree else {
            let at = self.place[c as usize] as usize;
            self.list.swap_remove(at);
            if let Some(&moved) = self.list.get(at) {
                self.place[moved as usize] = at as u32;
            }
            return;
        };
        let mut at = t.leaf[c as usize];
        while at != NONE {
            let n = &t.nodes[at as usize];
            let m = if n.left != 0 {
                self.min[n.left as usize].min(self.min[n.left as usize + 1])
            } else {
                let cities = &t.perm[n.from as usize..n.to as usize];
                cities.iter().copied().filter(|&x| self.alive[x as usize]).min().unwrap_or(NONE)
            };
            if self.min[at as usize] == m {
                break;
            }
            self.min[at as usize] = m;
            at = n.parent;
        }
    }

    /// The available city c > `above` with the smallest (key(c), c), where key may refuse with None.
    /// `bound` is a lower bound of key over a box.
    pub fn best<C: Num>(
        &self,
        above: Option<u32>,
        bound: impl Fn(&Node) -> C,
        key: impl Fn(u32) -> Option<C>,
    ) -> Option<(C, u32)> {
        let mut best: Option<(C, u32)> = None;
        let better = |k: C, c: u32, best: &Option<(C, u32)>| match *best {
            None => true,
            Some((b, i)) => k < b || (k == b && c < i),
        };
        let mut steps = 0;
        let allowed = |c: u32| above.map_or(true, |a| c > a);
        // the smallest index that a box can offer
        let least = |at: u32| self.min[at as usize].max(above.map_or(0, |a| a + 1));
        if let Some(t) = self.tree {
            let mut stack: Vec<(C, u32)> = Vec::with_capacity(64);
            if let Some(r) = t.nodes.first() {
                stack.push((bound(r), 0));
            }
            while let Some((b, at)) = stack.pop() {
                let n = &t.nodes[at as usize];
                steps += 1;
                if self.min[at as usize] == NONE || !allowed(n.max) || !better(b, least(at), &best) {
                    continue;
                }
                if n.left != 0 {
                    let (l, r) = (n.left, n.left + 1);
                    let (kl, kr) = (bound(&t.nodes[l as usize]), bound(&t.nodes[r as usize]));
                    let left_first = kl < kr || (kl == kr && least(l) < least(r));
                    if left_first {
                        stack.push((kr, r));
                        stack.push((kl, l));
                    } else {
                        stack.push((kl, l));
                        stack.push((kr, r));
                    }
                } else {
                    for &c in &t.perm[n.from as usize..n.to as usize] {
                        steps += 1;
                        if self.alive[c as usize] && allowed(c) {
                            if let Some(k) = key(c) {
                                if better(k, c, &best) {
                                    best = Some((k, c));
                                }
                            }
                        }
                    }
                }
            }
        } else {
            steps = self.list.len();
            for &c in &self.list {
                if allowed(c) {
                    if let Some(k) = key(c) {
                        if better(k, c, &best) {
                            best = Some((k, c));
                        }
                    }
                }
            }
        }
        self.steps.set(self.steps.get() + steps);
        best
    }
}

/// The k nearest cities of every city, by (cost, index), as one flat table; None if cancelled.
pub fn neighbor_lists<M: Metric>(
    m: &M,
    points: Option<&[[f64; 3]]>,
    k: usize,
    tick: &mut dyn FnMut(usize) -> bool,
) -> Option<Vec<u32>> {
    use crate::metric::Key;
    let n = m.n();
    let mut out = Vec::with_capacity(n * k);
    let mut row: Vec<(Key<M::C>, u32)> = Vec::new();
    for i in 0..n as u32 {
        row.clear();
        let mut steps = n;
        match (m.tree(), points) {
            (Some(t), Some(p)) if k < n / 8 => {
                let mut heap = std::collections::BinaryHeap::with_capacity(k + 1);
                steps = 0;
                let mut stack = vec![(M::C::ZERO, 0u32)];
                let p = &p[i as usize];
                while let Some((b, at)) = stack.pop() {
                    let node = &t.nodes[at as usize];
                    steps += 1;
                    if heap.len() == k && heap.peek().is_some_and(|w| (Key(b), node.min) > *w) {
                        continue;
                    }
                    if node.left != 0 {
                        let mut two = [node.left, node.left + 1].map(|c| {
                            let q = &t.nodes[c as usize];
                            (Key(m.lo(q.near(p))), q.min, c)
                        });
                        if two[0] < two[1] {
                            two.swap(0, 1);
                        }
                        stack.extend(two.map(|(b, _, c)| (b.0, c)));
                    } else {
                        for &c in &t.perm[node.from as usize..node.to as usize] {
                            steps += 1;
                            if c != i {
                                heap.push((Key(m.d(i, c)), c));
                                if heap.len() > k {
                                    heap.pop();
                                }
                            }
                        }
                    }
                }
                row.extend(heap);
            }
            _ => {
                row.extend((0..n as u32).filter(|&c| c != i).map(|c| (Key(m.d(i, c)), c)));
                if k < row.len() {
                    row.select_nth_unstable(k);
                    row.truncate(k);
                }
            }
        }
        row.sort_unstable();
        out.extend(row.iter().map(|r| r.1));
        if tick(steps) {
            return None;
        }
    }
    Some(out)
}
