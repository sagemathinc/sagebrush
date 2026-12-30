//! k-d tree with tight boxes. All distances use the same operations in the same order, so by
//! monotonicity of rounding the box distances bound the computed point distances without slack.
use crate::exact::{cmp_distances, cmp_radius};
use crate::fmath::{pow2, Scaled, U};
use crate::{Cancel, Error, MAX_DIM, MAX_POINTS};
use std::cell::Cell;
use std::cmp::Ordering;

pub const LEAF: usize = 32;
/// Marks a leaf.
pub const NONE: u32 = u32::MAX;
/// Largest size of a coordinate, and range of bandwidths.
pub const BIG_EXP: i64 = 990;

#[derive(Clone, Copy, Debug)]
pub struct Node {
    pub start: u32,
    pub end: u32,
    pub left: u32,
    pub right: u32,
}

impl Node {
    pub fn is_leaf(&self) -> bool {
        self.left == NONE
    }
    pub fn len(&self) -> usize {
        (self.end - self.start) as usize
    }
}

/// Counts work and asks the cancel function now and then.
pub struct Work<'a> {
    cancel: Cancel<'a>,
    left: Cell<u32>,
    /// What a unit counts: more in high dimensions, where a point takes longer.
    unit: usize,
}

impl<'a> Work<'a> {
    pub fn new(cancel: Cancel<'a>, d: usize) -> Self {
        Work { cancel, left: Cell::new(0), unit: 1 + d / 64 }
    }
    #[inline]
    pub fn tick(&self, k: usize) -> Result<(), Error> {
        let l = self.left.get();
        let k = k.saturating_mul(self.unit);
        if (l as usize) > k {
            self.left.set(l - k as u32);
            return Ok(());
        }
        self.left.set(4096);
        if (self.cancel)() { Err(Error::Cancelled) } else { Ok(()) }
    }
}

/// A vector with room for n values, or an error instead of an abort.
pub fn room<T>(n: usize) -> Result<Vec<T>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| Error::TooLarge)?;
    Ok(v)
}

/// Appends x, or gives an error instead of an abort.
pub fn push<T>(v: &mut Vec<T>, x: T) -> Result<(), Error> {
    v.try_reserve(1).map_err(|_| Error::TooLarge)?;
    v.push(x);
    Ok(())
}

/// n zeros (or what `T` has for them), or an error instead of an abort.
pub fn zeros<T: Clone + Default>(n: usize) -> Result<Vec<T>, Error> {
    let mut v = room(n)?;
    v.resize(n, T::default());
    Ok(v)
}

/// Rows sorted at once; more are sorted in such pieces and merged, so that the cancel function is asked in between.
const PIECE: usize = 1 << 16;

/// Sorts row numbers by a total order without ties.
pub fn sort(v: &mut Vec<u32>, work: &Work, mut order: impl FnMut(u32, u32) -> Ordering) -> Result<(), Error> {
    let n = v.len();
    for piece in v.chunks_mut(PIECE) {
        work.tick(piece.len())?;
        piece.sort_unstable_by(|&a, &b| order(a, b));
    }
    if n <= PIECE {
        return Ok(());
    }
    let mut to: Vec<u32> = room(n)?;
    let mut size = PIECE;
    while size < n {
        to.clear();
        for pair in v.chunks(2 * size) {
            let (a, b) = pair.split_at(size.min(pair.len()));
            let (mut i, mut j) = (0, 0);
            while i < a.len() && j < b.len() {
                work.tick(1)?;
                if order(b[j], a[i]) == Ordering::Less {
                    to.push(b[j]);
                    j += 1;
                } else {
                    to.push(a[i]);
                    i += 1;
                }
            }
            to.extend_from_slice(&a[i..]);
            to.extend_from_slice(&b[j..]);
        }
        std::mem::swap(v, &mut to);
        size *= 2;
    }
    Ok(())
}

/// Puts the row numbers that come before the one at place `mid` in a total order without ties before it, the others after it.
/// Long lists are parted here, so that the cancel function is asked in between; the rest is the library's.
fn part(mut v: &mut [u32], mut mid: usize, work: &Work, mut order: impl FnMut(u32, u32) -> Ordering) -> Result<(), Error> {
    // (a run of bad pivots ends with the library's selection, which is linear whatever the data)
    for _ in 0..64 {
        let n = v.len();
        if n <= PIECE {
            break;
        }
        // the middle one of nine
        let mut some: [u32; 9] = std::array::from_fn(|i| v[n / 9 * i + n / 18]);
        some.sort_unstable_by(|&a, &b| order(a, b));
        let pivot = some[4];
        let mut less = 0;
        for a in (0..n).step_by(LEAF * LEAF) {
            work.tick(LEAF * LEAF)?;
            for i in a..n.min(a + LEAF * LEAF) {
                if order(v[i], pivot) == Ordering::Less {
                    v.swap(i, less);
                    less += 1;
                }
            }
        }
        if mid < less {
            v = &mut v[..less];
        } else {
            v = &mut v[less..];
            mid -= less;
        }
    }
    v.select_nth_unstable_by(mid, |&a, &b| order(a, b));
    Ok(())
}

/// Checks row-major points; returns their number.
pub fn check_points(data: &[f64], d: usize) -> Result<usize, Error> {
    if d == 0 || d > MAX_DIM || data.len() % d != 0 {
        return Err(Error::Shape);
    }
    if data.is_empty() {
        return Err(Error::Empty);
    }
    if data.len() / d > MAX_POINTS {
        return Err(Error::TooLarge);
    }
    check_values(data)?;
    Ok(data.len() / d)
}

pub fn check_values(data: &[f64]) -> Result<(), Error> {
    if data.iter().any(|x| !x.is_finite()) {
        return Err(Error::NotFinite);
    }
    let big = pow2(BIG_EXP);
    if data.iter().any(|x| x.abs() > big) {
        return Err(Error::Range);
    }
    Ok(())
}

/// h = m 2^e; distances are multiplied by 2^-e before squaring.
#[derive(Clone, Copy, Debug)]
pub struct Unit {
    pub h: f64,
    /// h 2^-e, in [1, 2)
    pub m: f64,
    pub e: i64,
    /// 2^-e
    pub s: f64,
}

impl Unit {
    pub fn new(h: f64) -> Result<Unit, Error> {
        if h.is_nan() || h <= 0.0 {
            return Err(Error::BadBandwidth);
        }
        if h > pow2(BIG_EXP) || h < pow2(-BIG_EXP) {
            return Err(Error::Range);
        }
        let x = Scaled::new(h);
        Ok(Unit { h, m: x.m, e: x.e, s: pow2(-x.e) })
    }
}

pub struct Tree {
    pub d: usize,
    pub n: usize,
    /// Coordinate j of the point at place p is cols[j*n + p].
    pub cols: Vec<f64>,
    /// Original index of the point at a place.
    pub idx: Vec<u32>,
    pub nodes: Vec<Node>,
    /// Per node: d lower ends, then d upper ends.
    boxes: Vec<f64>,
    pub depth: usize,
}

impl Tree {
    /// `data` has passed `check_points`; `idx` lists the rows to use (nonempty).
    pub fn new(data: &[f64], d: usize, mut idx: Vec<u32>, work: &Work) -> Result<Tree, Error> {
        let n = idx.len();
        if n == 0 {
            return Err(Error::Empty);
        }
        let mut nodes = room(4 * (n / LEAF + 1))?;
        let mut boxes = room(8 * (n / LEAF + 1) * d)?;
        let mut depth = 0;
        // (parent, is right child, start, end, level)
        let mut todo = vec![(NONE, false, 0usize, n, 1usize)];
        while let Some((parent, right, a, b, level)) = todo.pop() {
            depth = depth.max(level);
            let me = nodes.len() as u32;
            if let Some(p) = nodes.get_mut(parent as usize) {
                let p: &mut Node = p;
                if right { p.right = me } else { p.left = me }
            }
            let at = boxes.len();
            boxes.resize(at + d, f64::INFINITY);
            boxes.resize(at + 2 * d, f64::NEG_INFINITY);
            let (lo, hi) = boxes[at..].split_at_mut(d);
            for piece in idx[a..b].chunks(PIECE) {
                work.tick(piece.len())?;
                for &i in piece {
                    let row = &data[i as usize * d..][..d];
                    for j in 0..d {
                        lo[j] = lo[j].min(row[j]);
                        hi[j] = hi[j].max(row[j]);
                    }
                }
            }
            nodes.push(Node { start: a as u32, end: b as u32, left: NONE, right: NONE });
            if b - a <= LEAF {
                idx[a..b].sort_unstable();
                continue;
            }
            let mut j = 0;
            for k in 1..d {
                if hi[k] - lo[k] > hi[j] - lo[j] {
                    j = k;
                }
            }
            // a left part of full leaves, close to the middle
            let mid = (((b - a) / 2).div_ceil(LEAF) * LEAF).min(b - a - 1);
            part(&mut idx[a..b], mid, work, |p, q| {
                let (x, y) = (data[p as usize * d + j], data[q as usize * d + j]);
                x.partial_cmp(&y).unwrap_or(Ordering::Equal).then(p.cmp(&q))
            })?;
            todo.push((me, true, a + mid, b, level + 1));
            todo.push((me, false, a, a + mid, level + 1));
        }
        let mut cols = room(n * d)?;
        for j in 0..d {
            // (the rows lie scattered: 4 million of them take a quarter of a second)
            for piece in idx.chunks(PIECE) {
                work.tick(piece.len())?;
                cols.extend(piece.iter().map(|&i| data[i as usize * d + j] + 0.0));
            }
        }
        Ok(Tree { d, n, cols, idx, nodes, boxes, depth })
    }

    /// All rows of `data`.
    pub fn all(data: &[f64], d: usize, work: &Work) -> Result<Tree, Error> {
        let n = data.len() / d;
        let mut idx = room(n)?;
        idx.extend(0..n as u32);
        Tree::new(data, d, idx, work)
    }

    #[inline]
    pub fn node(&self, k: u32) -> Node {
        self.nodes[k as usize]
    }

    pub fn point(&self, p: usize) -> impl Iterator<Item = f64> + '_ {
        (0..self.d).map(move |j| self.cols[j * self.n + p])
    }

    /// Computed squared distances (times s^2) from q to the nearest and farthest point of the box.
    #[inline]
    pub fn box_range(&self, k: u32, q: &[f64], s: f64) -> (f64, f64) {
        let d = self.d;
        let b = &self.boxes[k as usize * 2 * d..][..2 * d];
        let (lo, hi) = b.split_at(d);
        let (mut near, mut far) = (0.0, 0.0);
        for j in 0..d {
            let a = lo[j] - q[j];
            let c = q[j] - hi[j];
            let x = a.max(c).max(0.0) * s;
            let y = a.abs().max(c.abs()) * s;
            near += x * x;
            far += y * y;
        }
        (near, far)
    }

    /// Computed squared distances (times s^2) from q to the points of a leaf.
    #[inline]
    pub fn leaf_dist(&self, node: Node, q: &[f64], s: f64, r2: &mut [f64; LEAF]) -> usize {
        let len = node.len().min(LEAF);
        let r2 = &mut r2[..len];
        r2.fill(0.0);
        for (j, &c) in q.iter().enumerate().take(self.d) {
            let col = &self.cols[j * self.n + node.start as usize..][..len];
            for (r, &x) in r2.iter_mut().zip(col) {
                let t = (x - c) * s;
                *r += t * t;
            }
        }
        len
    }

    /// Relative slack beyond which a computed squared distance decides a comparison.
    /// The computed value has a relative error of at most (d+3)u, h^2 one of u.
    pub fn slack(&self) -> f64 {
        8.0 * (self.d as f64 + 8.0) * U
    }

    /// Smallest computed squared distance to a point other than the one at place `skip`.
    pub fn nearest_r2(&self, q: &[f64], s: f64, skip: usize, work: &Work) -> Result<f64, Error> {
        let mut best = f64::INFINITY;
        self.nearest_rec(0, q, s, skip, &mut best, work)?;
        Ok(best)
    }

    fn nearest_rec(
        &self,
        k: u32,
        q: &[f64],
        s: f64,
        skip: usize,
        best: &mut f64,
        work: &Work,
    ) -> Result<(), Error> {
        let node = self.node(k);
        work.tick(1)?;
        if node.is_leaf() {
            work.tick(LEAF)?;
            let mut r2 = [0.0; LEAF];
            let len = self.leaf_dist(node, q, s, &mut r2);
            for (i, &r) in r2[..len].iter().enumerate() {
                if r < *best && node.start as usize + i != skip {
                    *best = r;
                }
            }
            return Ok(());
        }
        let a = self.box_range(node.left, q, s).0;
        let b = self.box_range(node.right, q, s).0;
        let order = if a <= b {
            [(node.left, a), (node.right, b)]
        } else {
            [(node.right, b), (node.left, a)]
        };
        for (c, near) in order {
            if near < *best {
                self.nearest_rec(c, q, s, skip, best, work)?;
            }
        }
        Ok(())
    }

    /// The nearest point by exact comparison; the smallest original index wins ties. Returns its place.
    pub fn nearest_exact(&self, q: &[f64], s: f64, work: &Work) -> Result<usize, Error> {
        let mut best = (f64::INFINITY, usize::MAX);
        self.nearest_exact_rec(0, q, s, &mut best, work)?;
        if best.1 == usize::MAX {
            // every distance overflowed: measure in units of the largest coordinate instead of h
            let big = self.cols.iter().chain(q).fold(f64::MIN_POSITIVE, |a, x| a.max(x.abs()));
            let s = pow2(-Scaled::new(big).e.clamp(-BIG_EXP, BIG_EXP + 1));
            work.tick(self.n)?;
            self.nearest_exact_rec(0, q, s, &mut best, work)?;
        }
        Ok(best.1)
    }

    fn closer(&self, p: usize, b: usize, q: &[f64]) -> bool {
        cmp_distances(self.point(p), self.point(b), q).then(self.idx[p].cmp(&self.idx[b]))
            == Ordering::Less
    }

    fn nearest_exact_rec(
        &self,
        k: u32,
        q: &[f64],
        s: f64,
        best: &mut (f64, usize),
        work: &Work,
    ) -> Result<(), Error> {
        let e = self.slack();
        // below this, underflow may have spoilt the relative error
        let tiny = pow2(-900);
        let node = self.node(k);
        work.tick(1)?;
        if node.is_leaf() {
            work.tick(LEAF)?;
            let mut r2 = [0.0; LEAF];
            let len = self.leaf_dist(node, q, s, &mut r2);
            for (i, &r) in r2[..len].iter().enumerate() {
                let p = node.start as usize + i;
                if r < best.0 * (1.0 - e) - tiny
                    || (r <= best.0 * (1.0 + e) + tiny && best.1 != usize::MAX && self.closer(p, best.1, q))
                {
                    *best = (r, p);
                }
            }
            return Ok(());
        }
        let a = self.box_range(node.left, q, s).0;
        let b = self.box_range(node.right, q, s).0;
        let order = if a <= b {
            [(node.left, a), (node.right, b)]
        } else {
            [(node.right, b), (node.left, a)]
        };
        for (c, near) in order {
            if near <= best.0 * (1.0 + e) + tiny {
                self.nearest_exact_rec(c, q, s, best, work)?;
            }
        }
        Ok(())
    }

    /// Whether the point at place p, at computed squared distance r2, has |x - q| <= h; exact.
    #[inline]
    pub fn within(&self, p: usize, r2: f64, q: &[f64], unit: &Unit) -> bool {
        let hh = unit.m * unit.m;
        let e = self.slack();
        if r2 <= hh * (1.0 - e) {
            true
        } else if r2 >= hh * (1.0 + e) {
            false
        } else {
            cmp_radius(self.point(p), q, unit.h) != Ordering::Greater
        }
    }

    /// Calls `f` with the place of every point within h of q (exact).
    pub fn for_each_within(
        &self,
        q: &[f64],
        unit: &Unit,
        work: &Work,
        f: &mut dyn FnMut(usize),
    ) -> Result<(), Error> {
        let far = unit.m * unit.m * (1.0 + self.slack());
        let mut stack = vec![0u32];
        while let Some(k) = stack.pop() {
            let node = self.node(k);
            work.tick(1)?;
            if self.box_range(k, q, unit.s).0 >= far {
                continue;
            }
            if node.is_leaf() {
                work.tick(LEAF)?;
                let mut r2 = [0.0; LEAF];
                let len = self.leaf_dist(node, q, unit.s, &mut r2);
                for (i, &r) in r2[..len].iter().enumerate() {
                    let p = node.start as usize + i;
                    if self.within(p, r, q, unit) {
                        f(p);
                    }
                }
            } else {
                stack.push(node.right);
                stack.push(node.left);
            }
        }
        Ok(())
    }
}
