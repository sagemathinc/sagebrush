//! The four constructions. Each returns the nodes in tour order, the joint included for a path.

use crate::metric::{Closed, Key, Metric, Num, Ticker, NONE};
use crate::tree::{Node, Pool};
use std::cmp::Reverse;
use std::collections::BinaryHeap;

type Points<'a> = Option<&'a [[f64; 3]]>;

/// Up to this many cities greedy and savings sort all pairs, also for points.
const SORT_PAIRS: usize = 2000;

pub fn nearest_neighbor<M: Metric>(
    t: &Closed<M>,
    points: Points,
    from: u32,
    ticker: &mut Ticker,
) -> Option<Vec<u32>> {
    let n = t.m.n();
    let mut pool = Pool::new(n, t.m.tree());
    let mut out = Vec::with_capacity(n + 1);
    if t.joint != NONE {
        out.push(t.joint);
    }
    let last = if t.end != NONE && n > 1 { Some(t.end) } else { None };
    if let Some(e) = last {
        pool.remove(e);
    }
    let mut cur = from;
    pool.remove(cur);
    out.push(cur);
    loop {
        let near = |b: &Node| points.map_or(M::C::ZERO, |p| t.m.lo(b.near(&p[cur as usize])));
        let Some((_, c)) = pool.best(None, near, |c| Some(t.m.d(cur, c))) else { break };
        cur = c;
        pool.remove(cur);
        out.push(cur);
        if ticker.tick(pool.steps.take()) {
            return None;
        }
    }
    out.extend(last);
    Some(out)
}

/// The path fragments of a growing tour. `next` and `prev` are kept for arcs; undirected edges
/// use them as two unordered slots.
struct Fragments {
    link: Vec<[u32; 2]>,
    /// For the end of a fragment: its other end.
    other: Vec<u32>,
    directed: bool,
    start: u32,
    end: u32,
    edges: usize,
    target: usize,
}

impl Fragments {
    /// Can city i get one more edge? For arcs: slot 0 leaves, slot 1 enters.
    fn open(&self, i: u32, slot: usize) -> bool {
        let l = self.link[i as usize];
        if self.directed {
            l[slot] == NONE && i != [self.end, self.start][slot]
        } else {
            l[1] == NONE && !((i == self.start || i == self.end) && l[0] != NONE)
        }
    }
    fn allowed(&self, i: u32, j: u32) -> bool {
        if !self.open(i, 0) || !self.open(j, 1) || i == j || self.other[i as usize] == j {
            return false;
        }
        // the fragments of the two fixed ends meet last
        let (a, b) = (self.other[i as usize], self.other[j as usize]);
        let ends = self.start != NONE && self.end != NONE && (a, b) == (self.start, self.end)
            || (!self.directed && self.start != NONE && self.end != NONE && (a, b) == (self.end, self.start));
        !ends || self.edges + 1 == self.target
    }
    fn join(&mut self, i: u32, j: u32) {
        if self.directed {
            self.link[i as usize][0] = j;
            self.link[j as usize][1] = i;
        } else {
            for (x, y) in [(i, j), (j, i)] {
                let l = &mut self.link[x as usize];
                l[(l[0] != NONE) as usize] = y;
            }
        }
        let (a, b) = (self.other[i as usize], self.other[j as usize]);
        self.other[a as usize] = b;
        self.other[b as usize] = a;
        self.edges += 1;
    }
}

/// Greedy matching of fragments by the smallest (cost, i, j) until `target` edges are placed.
/// `skip` is left out (the hub of savings).
#[allow(clippy::too_many_arguments)]
fn greedy_edges<M: Metric>(
    t: &Closed<M>,
    directed: bool,
    skip: u32,
    cost: impl Fn(u32, u32) -> M::C,
    bound: impl Fn(u32, &Node) -> M::C,
    ticker: &mut Ticker,
) -> Option<Fragments> {
    let n = t.m.n();
    let cities = n - (skip != NONE) as usize;
    let mut f = Fragments {
        link: vec![[NONE; 2]; n],
        other: (0..n as u32).collect(),
        directed,
        start: t.start,
        end: t.end,
        edges: 0,
        target: cities.saturating_sub(1),
    };
    let sorted = t.m.tree().is_none() || n <= SORT_PAIRS;
    let mut heap: BinaryHeap<Reverse<(Key<M::C>, u32, u32)>> = BinaryHeap::new();
    let mut rows: Vec<Vec<u16>> = vec![];
    let mut at = vec![0usize; if sorted { n } else { 0 }];
    let mut pool = match t.m.tree() {
        Some(tree) if !sorted => Pool::empty(n, tree),
        _ => Pool::new(0, None),
    };
    if sorted {
        let mut row: Vec<(Key<M::C>, u16)> = vec![];
        for i in 0..n as u32 {
            row.clear();
            if i != skip {
                let from = if directed { 0 } else { i + 1 };
                row.extend((from..n as u32).filter(|&j| j != i && j != skip).map(|j| (Key(cost(i, j)), j as u16)));
                row.sort_unstable();
            }
            rows.push(row.iter().map(|r| r.1).collect());
            if let Some(r) = row.first() {
                heap.push(Reverse((r.0, i, r.1 as u32)));
            }
            if ticker.tick(8 * n) {
                return None;
            }
        }
    } else {
        // downwards, so that the pool holds just the cities above i
        for i in (0..n as u32).rev().filter(|&i| i != skip) {
            if let Some((c, j)) = pool.best(Some(i), |b| bound(i, b), |j| Some(cost(i, j))) {
                heap.push(Reverse((Key(c), i, j)));
            }
            pool.insert(i);
            if ticker.tick(1 + pool.steps.take()) {
                return None;
            }
        }
    }
    while f.edges < f.target {
        let Some(Reverse((_, i, j))) = heap.pop() else { break };
        if f.allowed(i, j) {
            f.join(i, j);
            if !sorted {
                for x in [i, j] {
                    if !f.open(x, 0) {
                        pool.remove(x);
                    }
                }
            }
        }
        let mut steps = 1;
        if f.open(i, 0) {
            if sorted {
                let row = &rows[i as usize];
                let k = &mut at[i as usize];
                while *k < row.len() && !f.allowed(i, row[*k] as u32) {
                    *k += 1;
                    steps += 1;
                }
                if let Some(&j) = row.get(*k) {
                    heap.push(Reverse((Key(cost(i, j as u32)), i, j as u32)));
                }
            } else {
                let key = |j: u32| f.allowed(i, j).then(|| cost(i, j));
                if let Some((c, j)) = pool.best(Some(i), |b| bound(i, b), key) {
                    heap.push(Reverse((Key(c), i, j)));
                }
                steps = pool.steps.take();
            }
        }
        if ticker.tick(steps) {
            return None;
        }
    }
    if f.edges < f.target {
        // only the fragments of the two fixed ends are left
        let (i, j) = (f.other[f.start as usize], f.other[f.end as usize]);
        f.join(i, j);
    }
    Some(f)
}

/// Reads the single remaining path from its beginning.
fn walk(f: &Fragments, first: u32, out: &mut Vec<u32>) {
    let (mut prev, mut cur) = (NONE, first);
    while cur != NONE {
        out.push(cur);
        let l = f.link[cur as usize];
        let next = if f.directed || l[0] != prev { l[0] } else { l[1] };
        prev = cur;
        cur = next;
    }
}

pub fn greedy<M: Metric>(
    t: &Closed<M>,
    points: Points,
    symmetric: bool,
    ticker: &mut Ticker,
) -> Option<Vec<u32>> {
    let n = t.m.n();
    let bound = |i: u32, b: &Node| points.map_or(M::C::ZERO, |p| t.m.lo(b.near(&p[i as usize])));
    let f = greedy_edges(t, !symmetric, NONE, |i, j| t.m.d(i, j), bound, ticker)?;
    let mut out = Vec::with_capacity(n + 1);
    if t.joint != NONE {
        out.push(t.joint);
    }
    let first = if t.start != NONE {
        t.start
    } else if t.end != NONE {
        f.other[t.end as usize]
    } else {
        (0..n as u32).find(|&i| f.link[i as usize][1] == NONE).unwrap_or(0)
    };
    walk(&f, first, &mut out);
    Some(out)
}

pub fn savings<M: Metric>(t: &Closed<M>, points: Points, hub: u32, ticker: &mut Ticker) -> Option<Vec<u32>> {
    let n = t.m.n();
    let to_hub: Vec<M::C> = (0..n as u32).map(|i| t.m.d(i, hub)).collect();
    let cost = |i: u32, j: u32| t.m.d(i, j) - (to_hub[i as usize] + to_hub[j as usize]);
    let bound = |i: u32, b: &Node| {
        points.map_or(M::C::ZERO, |p| {
            let far = to_hub[i as usize] + t.m.hi(b.far(&p[hub as usize]));
            let near = t.m.lo(b.near(&p[i as usize]));
            near - far - M::C::slack(near + far)
        })
    };
    let f = greedy_edges(t, false, hub, cost, bound, ticker)?;
    let mut out = Vec::with_capacity(n);
    out.push(hub);
    if let Some(first) = (0..n as u32).find(|&i| i != hub && f.link[i as usize][1] == NONE) {
        walk(&f, first, &mut out);
    }
    Some(out)
}

/// The growing cycle of cheapest insertion. Each edge u -> next[u] has a birth number.
struct Cycle {
    next: Vec<u32>,
    birth: Vec<u32>,
    births: u32,
}
impl Cycle {
    /// Sets the edge u -> v, the newest one.
    fn link(&mut self, u: u32, v: u32) {
        self.next[u as usize] = v;
        self.births += 1;
        self.birth[u as usize] = self.births;
    }
}

pub fn cheapest_insertion<M: Metric>(
    t: &Closed<M>,
    points: Points,
    from: u32,
    ticker: &mut Ticker,
) -> Option<Vec<u32>> {
    let n = t.m.n();
    // the first small cycle
    let mut first = vec![];
    if t.joint != NONE {
        first.push(t.joint);
    }
    if t.start == NONE && t.end == NONE {
        first.push(from);
    } else {
        first.extend([t.start, t.end].iter().filter(|&&c| c != NONE));
    }
    let mut cycle = Cycle { next: vec![NONE; n + 1], birth: vec![0; n + 1], births: 0 };
    for (at, &c) in first.iter().enumerate() {
        cycle.link(c, first[(at + 1) % first.len()]);
    }
    let done = match points {
        Some(p) => insert_by_edge(t, p, &first, &mut cycle, ticker),
        None => insert_by_city(t, &first, &mut cycle, ticker),
    };
    done?;
    let mut out = Vec::with_capacity(n + 1);
    let mut c = first[0];
    loop {
        out.push(c);
        c = cycle.next[c as usize];
        if c == first[0] {
            return Some(out);
        }
    }
}

fn edge_cost<M: Metric>(t: &Closed<M>, i: u32, j: u32) -> M::C {
    if i == j {
        M::C::ZERO
    } else {
        t.d(i, j)
    }
}

/// Points: every edge knows its best city, found in the k-d tree and looked up again if it is taken.
fn insert_by_edge<M: Metric>(
    t: &Closed<M>,
    p: &[[f64; 3]],
    first: &[u32],
    cycle: &mut Cycle,
    ticker: &mut Ticker,
) -> Option<()> {
    let mut pool = Pool::new(t.m.n(), t.m.tree());
    first.iter().filter(|&&c| c != t.joint).for_each(|&c| pool.remove(c));
    // (cost, newest edge, city, first node of the edge)
    let mut heap: BinaryHeap<Reverse<(Key<M::C>, Reverse<u32>, u32, u32)>> = BinaryHeap::new();
    let offer = |i: u32, cycle: &Cycle, pool: &Pool, heap: &mut BinaryHeap<_>| {
        let j = cycle.next[i as usize];
        if t.fixed_arc(i, j) {
            return;
        }
        let base = edge_cost(t, i, j);
        let key = |k: u32| Some(t.d(i, k) + t.d(k, j) - base);
        let bound = |b: &Node| {
            let part = |c: u32| if c == t.joint { M::C::ZERO } else { t.m.lo(b.near(&p[c as usize])) };
            let sum = part(i) + part(j);
            sum - base - M::C::slack(sum + base)
        };
        if let Some((c, k)) = pool.best(None, bound, key) {
            heap.push(Reverse((Key(c), Reverse(cycle.birth[i as usize]), k, i)));
        }
    };
    for &c in first {
        offer(c, cycle, &pool, &mut heap);
    }
    while let Some(Reverse((_, Reverse(birth), k, i))) = heap.pop() {
        if cycle.birth[i as usize] != birth {
            continue;
        }
        if pool.has(k) {
            pool.remove(k);
            let j = cycle.next[i as usize];
            cycle.link(i, k);
            cycle.link(k, j);
            offer(k, cycle, &pool, &mut heap);
        }
        offer(i, cycle, &pool, &mut heap);
        if ticker.tick(1 + pool.steps.take()) {
            return None;
        }
    }
    Some(())
}

/// Matrices: every city outside knows its best edge. When that edge goes, one of the two new
/// edges takes its place if it costs no more; otherwise all edges are looked at again.
fn insert_by_city<M: Metric>(t: &Closed<M>, first: &[u32], cycle: &mut Cycle, ticker: &mut Ticker) -> Option<()> {
    let cost = |k: u32, i: u32, j: u32| t.d(i, k) + t.d(k, j) - edge_cost(t, i, j);
    let mut inside = first.to_vec();
    let mut outside: Vec<u32> = (0..t.m.n() as u32).filter(|c| !first.contains(c)).collect();
    // cost, birth and first node of the best edge
    type Best<C> = (C, u32, u32);
    let search = |k: u32, inside: &[u32], cycle: &Cycle| -> Option<Best<M::C>> {
        let mut best: Option<Best<M::C>> = None;
        for &i in inside {
            let j = cycle.next[i as usize];
            if t.fixed_arc(i, j) {
                continue;
            }
            let (c, birth) = (cost(k, i, j), cycle.birth[i as usize]);
            if best.map_or(true, |b| c < b.0 || (c == b.0 && birth > b.1)) {
                best = Some((c, birth, i));
            }
        }
        best
    };
    let mut best: Vec<Option<Best<M::C>>> = outside.iter().map(|&k| search(k, &inside, cycle)).collect();
    loop {
        let mut take: Option<(usize, Best<M::C>)> = None;
        for (at, b) in best.iter().enumerate() {
            let &Some(b) = b else { continue };
            let better = take.map_or(true, |(w, x)| {
                b.0 < x.0 || (b.0 == x.0 && (b.1 > x.1 || (b.1 == x.1 && outside[at] < outside[w])))
            });
            if better {
                take = Some((at, b));
            }
        }
        let Some((at, (_, _, i))) = take else { return Some(()) };
        let k = outside.swap_remove(at);
        best.swap_remove(at);
        let j = cycle.next[i as usize];
        let gone = cycle.birth[i as usize];
        cycle.link(i, k);
        cycle.link(k, j);
        inside.push(k);
        let mut steps = 2 * outside.len();
        for (b, &c) in best.iter_mut().zip(&outside) {
            let old = b.filter(|b| b.1 != gone);
            let limit = b.map(|b| b.0);
            let mut new = old;
            for (u, v) in [(i, k), (k, j)] {
                let x = cost(c, u, v);
                if new.map_or(limit.map_or(true, |l| x <= l), |n| x <= n.0) {
                    new = Some((x, cycle.birth[u as usize], u));
                }
            }
            if new.is_none() {
                steps += inside.len();
                new = search(c, &inside, cycle);
            }
            *b = new;
        }
        if ticker.tick(steps) {
            return None;
        }
    }
}
