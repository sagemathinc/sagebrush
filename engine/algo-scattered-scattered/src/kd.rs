//! Nearest data point: a k-d tree whose pruning is conservative and whose comparisons are exact (`Space::nearer`).

use crate::space::{Pt, Space};
use crate::{Error, Meter, WIDE};
use std::cmp::Ordering;

const LEAF: usize = 8;

#[derive(Clone, Debug)]
pub struct Tree<const D: usize> {
    /// vertices in tree order, with their coordinates
    id: Vec<u32>,
    p: Vec<[f64; D]>,
    /// in heap order: the splitting axis and value; the points left of the middle are <= it, the others >= it
    cut: Vec<(u8, f64)>,
    /// the box of all points
    lo: [f64; D],
    hi: [f64; D],
}

impl<const D: usize> Tree<D> {
    pub fn new(sp: &Space<D>, stop: &Meter) -> Result<Tree<D>, Error> {
        let n = sp.s.len();
        let mut id: Vec<u32> = (0..n as u32).collect();
        let mut cut = Vec::new();
        let mut todo = vec![(0usize, 0usize, n)];
        while let Some((node, lo, hi)) = todo.pop() {
            if hi - lo <= LEAF {
                continue;
            }
            stop.spend(2 * (hi - lo))?;
            let (mut a, mut b) = ([f64::INFINITY; D], [f64::NEG_INFINITY; D]);
            for &i in &id[lo..hi] {
                for x in 0..D {
                    a[x] = a[x].min(sp.s[i as usize][x]);
                    b[x] = b[x].max(sp.s[i as usize][x]);
                }
            }
            if hi - lo > 1 << 14 {
                stop.ask()?;
            }
            let ax = (0..D).max_by(|&x, &y| (b[x] / 2.0 - a[x] / 2.0).total_cmp(&(b[y] / 2.0 - a[y] / 2.0))).unwrap_or(0);
            let mid = (hi - lo) / 2;
            let (_, &mut m, _) = id[lo..hi].select_nth_unstable_by(mid, |&i, &j| sp.s[i as usize][ax].total_cmp(&sp.s[j as usize][ax]));
            if cut.len() <= node {
                cut.resize(node + 1, (0, 0.0));
            }
            cut[node] = (ax as u8, sp.s[m as usize][ax]);
            todo.push((2 * node + 1, lo, lo + mid));
            todo.push((2 * node + 2, lo + mid, hi));
        }
        stop.ask()?;
        Ok(Self::with(sp, id, cut))
    }

    fn with(sp: &Space<D>, id: Vec<u32>, cut: Vec<(u8, f64)>) -> Tree<D> {
        let p = id.iter().map(|&i| sp.s[i as usize]).collect();
        let (mut lo, mut hi) = ([f64::INFINITY; D], [f64::NEG_INFINITY; D]);
        for s in &sp.s {
            for x in 0..D {
                lo[x] = lo[x].min(s[x]);
                hi[x] = hi[x].max(s[x]);
            }
        }
        Tree { id, p, cut, lo, hi }
    }

    /// The vertices in tree order; the axes and the values of the cuts.
    pub fn parts(self) -> (Vec<u32>, Vec<u8>, Vec<f64>) {
        let (axis, value) = self.cut.into_iter().unzip();
        (self.id, axis, value)
    }

    /// The tree from its parts, if they fit the points.
    pub fn again(sp: &Space<D>, id: Vec<u32>, axis: &[u8], value: &[f64]) -> Option<Tree<D>> {
        let n = sp.s.len();
        // (as `new` splits them)
        let mut inner = 0;
        let mut todo = vec![(0usize, n)];
        while let Some((node, k)) = todo.pop() {
            if k > LEAF {
                inner = inner.max(node + 1);
                todo.push((2 * node + 1, k / 2));
                todo.push((2 * node + 2, k - k / 2));
            }
        }
        let ok = id.len() == n && id.iter().all(|&i| (i as usize) < n) && axis.len() == inner && value.len() == inner && axis.iter().all(|&x| (x as usize) < D);
        ok.then(|| Self::with(sp, id, axis.iter().copied().zip(value.iter().copied()).collect()))
    }

    /// The vertex nearest to q; among equally near ones, the one with the smallest `rank`.
    pub fn nearest(&self, sp: &Space<D>, q: &Pt<D>, rank: &[u32], stop: &Meter) -> Result<u32, Error> {
        let half = (0..D).map(|x| self.hi[x] / 2.0 - self.lo[x] / 2.0).fold(0.0, f64::max);
        let away = (0..D).map(|x| (q.s[x] - self.lo[x]).abs()).fold(0.0, f64::max);
        if away > 1e3 * half {
            return self.farthest_along(sp, q, rank, stop);
        }
        let mut best = self.id[0];
        let mut d = f64::INFINITY; // an upper bound of the squared distance to `best`, in f64 with its error
        let mut todo = vec![(0usize, 0usize, self.id.len(), [0.0f64; D])];
        let work = if q.wide { 16 * WIDE } else { 16 };
        while let Some((node, lo, hi, off)) = todo.pop() {
            stop.spend(1)?;
            // the box of this node is at least |off| away; (1 - 16 u) covers the rounding here and in d
            if off.iter().map(|x| x * x).sum::<f64>() * (1.0 - 2e-15) > d {
                continue;
            }
            if hi - lo <= LEAF {
                stop.spend(work)?;
                for k in lo..hi {
                    let mut e = 0.0;
                    for x in 0..D {
                        e += (q.s[x] - self.p[k][x]) * (q.s[x] - self.p[k][x]);
                    }
                    if e * (1.0 - 2e-15) > d || self.id[k] == best && d < f64::INFINITY {
                        continue;
                    }
                    let i = self.id[k];
                    let better = match sp.nearer(q, i, best) {
                        Ordering::Less => true,
                        Ordering::Equal => rank[i as usize] <= rank[best as usize],
                        Ordering::Greater => false,
                    };
                    if better {
                        best = i;
                        d = e * (1.0 + 2e-15) + q.abs;
                    }
                }
                continue;
            }
            let (ax, c) = self.cut[node];
            let ax = ax as usize;
            let mid = lo + (hi - lo) / 2;
            let t = q.s[ax] - c;
            let mut far = off;
            far[ax] = far[ax].max(t.abs());
            let (l, r) = ((2 * node + 1, lo, mid), (2 * node + 2, mid, hi));
            let (near, away) = if t < 0.0 { (l, r) } else { (r, l) };
            todo.push((away.0, away.1, away.2, far));
            todo.push((near.0, near.1, near.2, off));
        }
        Ok(best)
    }

    /// The same for a query far from all points, where f64 can't tell the distances apart. With c the centre of the box, r = q - c and
    /// u = p - c, |q - p|^2 = |r|^2 - 2 r.u + |u|^2: compared are the values |u|^2 / (2 R) - u.(r / R), R = max |r_x|. As |u| is below
    /// R / 500, each has an error of less than 16 2^-53 sum |u_x| (the rounding of r / R included), plus what underflow costs.
    fn farthest_along(&self, sp: &Space<D>, q: &Pt<D>, rank: &[u32], stop: &Meter) -> Result<u32, Error> {
        let c: [f64; D] = std::array::from_fn(|x| self.lo[x] / 2.0 + self.hi[x] / 2.0);
        let mut r: [f64; D] = std::array::from_fn(|x| q.s[x] - c[x]);
        let mut big = r.iter().fold(0.0f64, |a, x| a.max(x.abs()));
        if !big.is_finite() {
            // q overflows in scaled coordinates; c and |u|^2 / R are then far below the rounding
            r = q.o;
            big = r.iter().fold(0.0f64, |a, x| a.max(x.abs()));
            r = r.map(|x| x / big);
            big = f64::INFINITY;
        } else {
            r = r.map(|x| x / big);
        }
        let score = |t: f64, x: usize| t * (t / big / 2.0 - r[x]);
        let err = (0..D).map(|x| self.hi[x] - self.lo[x]).sum::<f64>() * 16.0 * 1.2e-16 + 1e-321;
        let mut best = self.id[0];
        let mut d = f64::INFINITY;
        let mut todo = vec![(0usize, 0usize, self.id.len(), self.lo, self.hi)];
        let work = if q.wide { 16 * WIDE } else { 16 };
        while let Some((node, lo, hi, a, b)) = todo.pop() {
            stop.spend(1)?;
            // along each axis the score is convex, with its minimum at r[x]
            let least: f64 = (0..D).map(|x| {
                let (s, t) = (a[x] - c[x], b[x] - c[x]);
                let inner = (r[x] * big).clamp(s, t);
                let m = score(s, x).min(score(t, x));
                if inner.is_finite() { m.min(score(inner, x)) } else { m }
            }).sum();
            if least > d + 2.0 * err {
                continue;
            }
            if hi - lo <= LEAF {
                stop.spend(work)?;
                for k in lo..hi {
                    let e: f64 = (0..D).map(|x| score(self.p[k][x] - c[x], x)).sum();
                    let i = self.id[k];
                    if e > d + 2.0 * err || i == best && d < f64::INFINITY {
                        continue;
                    }
                    let better = match sp.nearer(q, i, best) {
                        Ordering::Less => true,
                        Ordering::Equal => rank[i as usize] <= rank[best as usize],
                        Ordering::Greater => false,
                    };
                    if better {
                        best = i;
                        d = e;
                    }
                }
                continue;
            }
            let (ax, t) = self.cut[node];
            let ax = ax as usize;
            let mid = lo + (hi - lo) / 2;
            let (mut bl, mut ar) = (b, a);
            bl[ax] = t;
            ar[ax] = t;
            let (l, g) = ((2 * node + 1, lo, mid, a, bl), (2 * node + 2, mid, hi, ar, b));
            let (near, away) = if r[ax] < 0.0 { (l, g) } else { (g, l) };
            todo.push(away);
            todo.push(near);
        }
        Ok(best)
    }
}
