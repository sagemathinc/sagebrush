//! The three clustering algorithms.

use crate::{check_condensed, check_entries, pair, pow2, row, Error, Merge, Ticker, Tree, MAX_LEAVES, MAX_POINTS, STEPS};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Method {
    Single,
    Complete,
    Average,
    Weighted,
    Centroid,
    Median,
    Ward,
}

/// Merges clusters of n points with the condensed distances d.
pub fn linkage(n: usize, d: Vec<f64>, method: Method, cancel: &mut dyn FnMut() -> bool) -> Result<Tree, Error> {
    check_count(n, MAX_POINTS.min(MAX_LEAVES))?;
    let mut ticker = Ticker::new(cancel);
    check_condensed(n, &d, limit(method), &mut ticker)?;
    match method {
        Method::Single => single(n, |x, i| d[pair(n, x, i)], 1, &mut ticker),
        Method::Centroid | Method::Median => generic(n, d, method, &mut ticker),
        _ => chain(n, d, method, &mut ticker),
    }
}

/// The same with Euclidean distances between points of `dim` coordinates each.
pub fn linkage_points(
    dim: usize,
    x: &[f64],
    method: Method,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Tree, Error> {
    if dim == 0 || x.len() % dim != 0 {
        return Err(Error::BadShape);
    }
    let n = x.len() / dim;
    // (single linkage keeps no table of the pairs)
    check_count(n, if method == Method::Single { MAX_LEAVES } else { MAX_POINTS.min(MAX_LEAVES) })?;
    let mut ticker = Ticker::new(cancel);
    check_entries(x, f64::is_finite, &mut ticker)?;
    let limit = limit(method);
    let point = |i: usize| &x[i * dim..(i + 1) * dim];
    if method == Method::Single {
        let tree = single(n, |i, j| euclid(point(i), point(j)), dim, &mut ticker)?;
        // a distance that overflows is inf; it matters only if the tree needs it
        return if tree.merges.iter().all(|m| m.height <= limit) { Ok(tree) } else { Err(Error::TooLarge) };
    }
    let mut d = Vec::with_capacity(n * (n - 1) / 2);
    for i in 0..n {
        for j in i + 1..n {
            let v = euclid(point(i), point(j));
            if v > limit {
                return Err(Error::TooLarge);
            }
            d.push(v);
            ticker.tick(dim)?;
        }
    }
    match method {
        Method::Centroid | Method::Median => generic(n, d, method, &mut ticker),
        _ => chain(n, d, method, &mut ticker),
    }
}

fn check_count(n: usize, most: usize) -> Result<(), Error> {
    match n {
        0 | 1 => Err(Error::TooFew),
        _ if n > most => Err(Error::TooMany),
        _ => Ok(()),
    }
}

/// The largest distance admitted.
fn limit(method: Method) -> f64 {
    match method {
        Method::Centroid | Method::Median | Method::Ward => pow2(1000),
        _ => f64::MAX,
    }
}

fn euclid(p: &[f64], q: &[f64]) -> f64 {
    let sum = |f: f64| -> f64 { p.iter().zip(q).map(|(a, b)| (a * f - b * f) * (a * f - b * f)).sum() };
    let s = sum(1.0);
    if s >= pow2(-900) && s <= pow2(900) {
        s.sqrt()
    } else if s > 1.0 {
        // also where a difference overflowed
        sum(pow2(-600)).sqrt() * pow2(600)
    } else {
        // the differences are small, the coordinates may be large
        let f = pow2(600);
        let s: f64 = p.iter().zip(q).map(|(a, b)| ((a - b) * f) * ((a - b) * f)).sum();
        s.sqrt() * pow2(-600)
    }
}

/// The distance from the union of x (nx points) and y (ny) to i (ni), given d_xi, d_yi, d_xy.
fn update(method: Method, a: f64, b: f64, c: f64, nx: usize, ny: usize, ni: usize) -> f64 {
    let (x, y, i) = (nx as f64, ny as f64, ni as f64);
    // the order of operations is SciPy's
    let square = |a: f64, b: f64, c: f64| match method {
        Method::Centroid => (((x * a * a + y * b * b) - (x * y * c * c) / (x + y)) / (x + y)).sqrt(),
        Method::Median => (0.5 * (a * a + b * b) - 0.25 * c * c).sqrt(),
        _ => {
            let t = 1.0 / (x + y + i);
            ((i + x) * t * a * a + (i + y) * t * b * b - i * t * c * c).sqrt()
        }
    };
    match method {
        Method::Single => a.min(b),
        Method::Complete => a.max(b),
        Method::Average => {
            let v = (x * a + y * b) / (x + y);
            if v.is_finite() {
                v
            } else {
                let f = pow2(-30);
                (x * (a * f) + y * (b * f)) / (x + y) / f
            }
        }
        Method::Weighted => {
            let s = a + b;
            if s.is_finite() {
                0.5 * s
            } else {
                0.5 * a + 0.5 * b
            }
        }
        _ => {
            // c <= a, b
            let m = a.max(b);
            if m < pow2(-450) {
                let f = pow2(600);
                square(a * f, b * f, c * f) / f
            } else if m > pow2(450) {
                let f = pow2(-600);
                square(a * f, b * f, c * f) / f
            } else {
                square(a, b, c)
            }
        }
    }
}

/// A merge of the clusters that hold the points x and y, still without ids and sizes.
struct Raw {
    x: usize,
    y: usize,
    height: f64,
}

/// Sorts by height and finds ids and sizes by union-find.
fn label(n: usize, mut raw: Vec<Raw>) -> Tree {
    raw.sort_by(|p, q| p.height.partial_cmp(&q.height).unwrap_or(std::cmp::Ordering::Equal));
    let mut parent: Vec<usize> = (0..2 * n - 1).collect();
    let mut merges: Vec<Merge> = Vec::with_capacity(n - 1);
    for r in raw {
        let [p, q] = [r.x, r.y].map(|c| {
            let mut root = c;
            while parent[root] != root {
                root = parent[root];
            }
            let mut c = c;
            while parent[c] != root {
                c = std::mem::replace(&mut parent[c], root);
            }
            root
        });
        let new = n + merges.len();
        (parent[p], parent[q]) = (new, new);
        let size = [p, q].map(|c| if c < n { 1 } else { merges[c - n].size });
        merges.push(Merge { a: p.min(q), b: p.max(q), height: r.height, size: size[0] + size[1] });
    }
    Tree { merges }
}

/// Prim's minimum spanning tree from point 0. `work` is the cost of one distance.
fn single(n: usize, d: impl Fn(usize, usize) -> f64, work: usize, ticker: &mut Ticker) -> Result<Tree, Error> {
    // the points outside the tree in index order, with their distances to it
    let mut out: Vec<(usize, f64)> = (1..n).map(|i| (i, f64::INFINITY)).collect();
    let mut raw = Vec::with_capacity(n - 1);
    let mut x = 0;
    let batch = (STEPS / work).clamp(1, 1024);
    while !out.is_empty() {
        let mut best = (0, f64::INFINITY);
        for from in (0..out.len()).step_by(batch) {
            let part = &mut out[from..];
            let len = part.len().min(batch);
            for (k, (i, v)) in part[..len].iter_mut().enumerate() {
                let e = d(x, *i);
                if e < *v {
                    *v = e;
                }
                if *v < best.1 {
                    best = (from + k, *v);
                }
            }
            ticker.tick(len * work)?;
        }
        let (y, height) = out.remove(best.0);
        raw.push(Raw { x, y, height });
        x = y;
    }
    Ok(label(n, raw))
}

/// Live clusters by index, with their sizes and the condensed distances.
struct State {
    n: usize,
    d: Vec<f64>,
    live: Vec<usize>,
    size: Vec<usize>,
    method: Method,
}

impl State {
    /// Merges x < y at height h. The union keeps the index y.
    fn merge(&mut self, x: usize, y: usize, h: f64) {
        let (nx, ny) = (self.size[x], self.size[y]);
        if let Ok(at) = self.live.binary_search(&x) {
            self.live.remove(at);
        }
        for &i in &self.live {
            if i != y {
                let (at_x, at_y) = (pair(self.n, x, i), pair(self.n, y, i));
                self.d[at_y] = update(self.method, self.d[at_x], self.d[at_y], h, nx, ny, self.size[i]);
            }
        }
        self.size[y] = nx + ny;
    }
}

/// The nearest-neighbour chain.
fn chain(n: usize, d: Vec<f64>, method: Method, ticker: &mut Ticker) -> Result<Tree, Error> {
    let mut s = State { n, d, live: (0..n).collect(), size: vec![1; n], method };
    let mut chain: Vec<usize> = Vec::with_capacity(n);
    let mut raw = Vec::with_capacity(n - 1);
    while s.live.len() > 1 {
        if chain.is_empty() {
            chain.push(s.live[0]);
        }
        let end = chain.len() - 1;
        let x = chain[end];
        let before = (end > 0).then(|| chain[end - 1]);
        let mut best = match before {
            Some(p) => (s.d[pair(n, x, p)], p),
            None => (f64::INFINITY, x),
        };
        let place = s.live.partition_point(|&i| i < x);
        for &i in &s.live[..place] {
            let v = s.d[row(n, i) + x - 1];
            if v < best.0 {
                best = (v, i);
            }
        }
        if place + 1 < s.live.len() {
            let r = &s.d[row(n, x)..];
            for &i in &s.live[place + 1..] {
                let v = r[i - 1];
                if v < best.0 {
                    best = (v, i);
                }
            }
        }
        let (height, y) = best;
        if !height.is_finite() {
            return Err(Error::TooLarge);
        }
        ticker.tick(2 * s.live.len())?;
        if before != Some(y) {
            chain.push(y);
            continue;
        }
        chain.truncate(end - 1);
        s.merge(x.min(y), x.max(y), height);
        raw.push(Raw { x: x.min(y), y: x.max(y), height });
    }
    Ok(label(n, raw))
}

/// A binary heap of values with fixed keys 0, 1, .. The arrangement decides ties, so its steps are part of
/// the contract: children of place p are 2p + 1 and 2p + 2, the left one is preferred, moves need a strict <.
struct Heap {
    value: Vec<f64>,
    key: Vec<usize>,
    place: Vec<usize>,
}

impl Heap {
    fn new(value: Vec<f64>) -> Heap {
        let n = value.len();
        let mut h = Heap { value, key: (0..n).collect(), place: (0..n).collect() };
        (0..n / 2).rev().for_each(|p| h.down(p));
        h
    }
    fn swap(&mut self, p: usize, q: usize) {
        self.value.swap(p, q);
        self.key.swap(p, q);
        self.place[self.key[p]] = p;
        self.place[self.key[q]] = q;
    }
    fn down(&mut self, mut p: usize) {
        loop {
            let mut c = 2 * p + 1;
            if c >= self.value.len() {
                return;
            }
            if c + 1 < self.value.len() && self.value[c + 1] < self.value[c] {
                c += 1;
            }
            if !(self.value[c] < self.value[p]) {
                return;
            }
            self.swap(p, c);
            p = c;
        }
    }
    fn pop(&mut self) {
        let last = self.value.len() - 1;
        self.swap(0, last);
        self.value.pop();
        self.key.pop();
        self.down(0);
    }
    fn set(&mut self, key: usize, v: f64) {
        let mut p = self.place[key];
        let old = std::mem::replace(&mut self.value[p], v);
        if v < old {
            while p > 0 && v < self.value[(p - 1) / 2] {
                self.swap(p, (p - 1) / 2);
                p = (p - 1) / 2;
            }
        } else {
            self.down(p);
        }
    }
}

/// The generic algorithm: `low[x]` is a lower bound of the distances from x to larger live indices, and equal to
/// d(x, near[x]) if that candidate is up to date.
fn generic(n: usize, d: Vec<f64>, method: Method, ticker: &mut Ticker) -> Result<Tree, Error> {
    let mut s = State { n, d, live: (0..n).collect(), size: vec![1; n], method };
    // the nearest larger index: first smallest
    let nearest = |s: &State, x: usize| {
        let r = &s.d[row(n, x)..];
        let mut best = (x, f64::INFINITY);
        for &i in &s.live[s.live.partition_point(|&i| i <= x)..] {
            if r[i - 1] < best.1 {
                best = (i, r[i - 1]);
            }
        }
        best
    };
    let mut near = Vec::with_capacity(n - 1);
    let mut low = Vec::with_capacity(n - 1);
    for x in 0..n - 1 {
        let (y, v) = nearest(&s, x);
        near.push(y);
        low.push(v);
        ticker.tick(n - x)?;
    }
    let mut heap = Heap::new(low.clone());
    let mut id: Vec<usize> = (0..n).collect();
    let mut merges = Vec::with_capacity(n - 1);
    while s.live.len() > 1 {
        let (x, y, h) = loop {
            let (x, v) = (heap.key[0], heap.value[0]);
            let y = near[x];
            if !v.is_finite() || y == x {
                return Err(Error::TooLarge);
            }
            if v == s.d[pair(n, x, y)] {
                break (x, y, v);
            }
            let (y, v) = nearest(&s, x);
            (near[x], low[x]) = (y, v);
            heap.set(x, v);
            ticker.tick(s.live.len())?;
        };
        heap.pop();
        s.merge(x, y, h);
        merges.push(Merge { a: id[x].min(id[y]), b: id[x].max(id[y]), height: h, size: s.size[y] });
        id[y] = n + merges.len() - 1;
        for &z in s.live.iter().take_while(|&&z| z < y) {
            if z < x && near[z] == x {
                near[z] = y;
            }
            let v = s.d[row(n, z) + y - 1];
            if v < low[z] {
                (near[z], low[z]) = (y, v);
                heap.set(z, v);
            }
        }
        if y < n - 1 {
            let (z, v) = nearest(&s, y);
            (near[y], low[y]) = (z, v);
            heap.set(y, v);
        }
        ticker.tick(3 * s.live.len())?;
    }
    Ok(Tree { merges })
}
