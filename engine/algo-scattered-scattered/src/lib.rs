//! Interpolation of scattered data in the plane and in space, on exact Delaunay triangulations. SPEC.md says what each result is.
//!
//! ```
//! use scattered::{Interp2, Options, Outside, OUT_NAN};
//! let p = [[0.0, 0.0], [1.0, 0.0], [0.0, 1.0], [1.0, 1.0]];
//! let f = Interp2::new(&p, &[0.0, 1.0, 1.0, 2.0], 1, &Options::default(), &|| false)?;
//! assert_eq!(f.linear(&[[0.25, 0.5]], &OUT_NAN, &|| false)?, [0.75]);
//! # Ok::<(), scattered::Error>(())
//! ```

mod big;
mod cubic;
#[allow(dead_code)] // (kept as it is; not all of it is used here)
mod dd;
mod exp;
mod kd;
mod kept;
mod mesh;
mod natural;
mod space;

pub use cubic::Gradients;
pub use kept::{Kept, KeptTree};
use mesh::{Mesh, INF};
use space::{scale2, Geo, Geometry, Pt, Space};
use std::cell::Cell;
use std::cmp::{Ordering, Reverse};
use std::collections::{BinaryHeap, HashSet};
use std::sync::OnceLock;

/// Asked every few milliseconds, by the work done and not by the number of queries (SPEC.md, "Input"): true = give up with
/// `Error::Interrupted`.
pub type Stop<'a> = &'a dyn Fn() -> bool;

/// Asks `stop` whenever a fixed amount of work is done. The count goes on from one query, walk or search to the next: many of them,
/// each too short to ask, are as long as a long one.
struct Meter<'a> {
    stop: Stop<'a>,
    left: Cell<usize>,
}

/// The work for a point whose signs need integers, against 1 for others.
const WIDE: usize = 64;

impl<'a> Meter<'a> {
    /// In units of some 10 to 100 ns: about a step of a walk, or an element of a plain loop with an access to memory.
    const BUDGET: usize = 1 << 15;

    fn new(stop: Stop<'a>) -> Self {
        Meter { stop, left: Cell::new(0) }
    }

    fn ask(&self) -> Result<(), Error> {
        self.left.set(Self::BUDGET);
        if (self.stop)() {
            Err(Error::Interrupted)
        } else {
            Ok(())
        }
    }

    #[inline]
    fn spend(&self, work: usize) -> Result<(), Error> {
        match self.left.get().checked_sub(work) {
            Some(left) => {
                self.left.set(left);
                Ok(())
            }
            None => self.ask(),
        }
    }
}

/// Sorts, asking `stop` between pieces: a merge sort over sorted blocks.
fn sort<T: Copy>(v: &mut Vec<T>, cmp: impl Fn(&T, &T) -> Ordering, stop: &Meter) -> Result<(), Error> {
    const BLOCK: usize = 1 << 14;
    for b in v.chunks_mut(BLOCK) {
        stop.ask()?;
        b.sort_unstable_by(&cmp);
    }
    let (mut half, mut out) = (BLOCK, Vec::new());
    while half < v.len() {
        out.clear();
        out.reserve_exact(v.len());
        for two in v.chunks(2 * half) {
            let (a, b) = two.split_at(half.min(two.len()));
            let (mut i, mut j) = (0, 0);
            while i < a.len() && j < b.len() {
                if out.len() % BLOCK == 0 {
                    stop.ask()?;
                }
                if cmp(&b[j], &a[i]) == Ordering::Less {
                    out.push(b[j]);
                    j += 1;
                } else {
                    out.push(a[i]);
                    i += 1;
                }
            }
            out.extend_from_slice(&a[i..]);
            out.extend_from_slice(&b[j..]);
        }
        std::mem::swap(v, &mut out);
        half *= 2;
    }
    Ok(())
}

#[derive(Clone, Debug, PartialEq)]
pub enum Error {
    /// no data points
    Empty,
    /// the number of values isn't the number of points times nv, or nv = 0
    Length,
    /// data point number .0 has a NaN or infinite coordinate
    NonFinite(usize),
    /// data points .0 < .1 coincide, and `Duplicates::Refuse` was asked for
    Duplicate(usize, usize),
    /// the points lie in a space of dimension `rank`, less than D: there is no triangulation
    Degenerate { rank: usize },
    /// more than 2^28 points, more cells than `Options::max_cells` or more results than `Options::max_results`
    TooLarge,
    /// no memory for the cells or the results
    Memory,
    /// a tolerance out of range, or `rescale` with coordinates whose sum or range overflows
    Option(&'static str),
    Interrupted,
    /// can't happen
    Internal(&'static str),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Empty => write!(f, "no data points"),
            Error::Length => write!(f, "different number of values and points"),
            Error::NonFinite(i) => write!(f, "data point {i} is not finite"),
            Error::Duplicate(i, j) => write!(f, "data points {i} and {j} coincide"),
            Error::Degenerate { rank } => write!(f, "the data points span only {rank} dimension(s)"),
            Error::TooLarge => write!(f, "the triangulation or the result is too large"),
            Error::Memory => write!(f, "out of memory"),
            Error::Option(s) => write!(f, "{s}"),
            Error::Interrupted => write!(f, "interrupted"),
            Error::Internal(s) => write!(f, "internal error: {s}"),
        }
    }
}

impl std::error::Error for Error {}

/// What becomes of coincident data points.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Duplicates {
    /// the values of the one with the smallest index are used
    #[default]
    First,
    /// the mean of their values (MATLAB)
    Mean,
    /// an error
    Refuse,
}

#[derive(Clone, Debug)]
pub struct Options {
    pub duplicates: Duplicates,
    /// SciPy's `rescale`: subtract the mean and divide by the range, axis by axis, first
    pub rescale: bool,
    /// give up beyond this many cells (32 bytes each in space, 24 in the plane; about 1.3 times as much while it is built). Counted are also
    /// the cells at infinity, one for each facet of the hull, and those being replaced by an insertion: in the plane 2 n - 2 for n points,
    /// and some more. Cells are numbered below 2^29, which is the default.
    pub max_cells: usize,
    /// take the room for `max_cells` cells at the start and none later, so that the memory a triangulation takes is known beforehand
    pub at_once: bool,
    /// give up when a call would return more than this many numbers (a natural neighbour and its weight count as two); no limit by default
    pub max_results: usize,
}

impl Default for Options {
    fn default() -> Self {
        Options { duplicates: Duplicates::First, rescale: false, max_cells: 1 << 29, at_once: false, max_results: usize::MAX }
    }
}

/// The value at a query outside the hull.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Rule {
    Fill(f64),
    /// the nearest data point's
    Nearest,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Outside {
    pub rule: Rule,
    /// a query outside the hull still counts as inside if some cell gives it barycentric coordinates all >= -tol (between 0 and 0.01);
    /// the nearest such cell is used. SciPy's own tolerance is `SCIPY_TOL`.
    pub tol: f64,
}

pub const SCIPY_TOL: f64 = 100.0 * f64::EPSILON;
/// NaN outside the hull, exactly.
pub const OUT_NAN: Outside = Outside { rule: Rule::Fill(f64::NAN), tol: 0.0 };

/// Distinct data points in lexicographic order, with their values.
#[derive(Clone, Debug)]
struct Data<const D: usize> {
    space: Space<D>,
    /// vertex of each input point, and the first input point of each vertex
    vertex: Vec<u32>,
    first: Vec<u32>,
    nv: usize,
    val: Vec<f64>,
    /// per column: the largest finite value, sign dropped
    top: Vec<f64>,
    frame: Option<([f64; D], [f64; D])>,
    max: usize,
}

fn data<const D: usize, const K: usize>(points: &[[f64; D]], values: &[f64], nv: usize, opt: &Options, stop: &Meter) -> Result<Data<D>, Error>
where
    Geo: Geometry<D, K>,
{
    let n = points.len();
    if n == 0 {
        return Err(Error::Empty);
    }
    if n > 1 << 28 {
        return Err(Error::TooLarge);
    }
    if nv == 0 || n.checked_mul(nv) != Some(values.len()) {
        return Err(Error::Length);
    }
    if let Some(i) = points.iter().position(|p| p.iter().any(|x| !x.is_finite())) {
        return Err(Error::NonFinite(i));
    }
    stop.ask()?;
    let frame: Option<([f64; D], [f64; D])> = opt.rescale.then(|| {
        let mut o = [0.0; D];
        let mut s = [0.0; D];
        for x in 0..D {
            o[x] = points.iter().map(|p| p[x]).sum::<f64>() / n as f64;
            let (lo, hi) = points.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), p| (a.min(p[x]), b.max(p[x])));
            s[x] = if hi - lo > 0.0 { hi - lo } else { 1.0 };
        }
        (o, s)
    });
    if frame.is_some_and(|(o, s)| o.iter().chain(&s).any(|x| !x.is_finite())) {
        return Err(Error::Option("rescale: the sum or the range of the coordinates overflows"));
    }
    stop.ask()?;
    // (+ 0.0 turns -0.0 into 0.0)
    let pts: Vec<[f64; D]> = points.iter().map(|p| to_frame(&frame, p).map(|x| x + 0.0)).collect();
    if let Some(i) = pts.iter().position(|p| p.iter().any(|x| !x.is_finite())) {
        return Err(Error::NonFinite(i));
    }
    let mut ord: Vec<u32> = (0..n as u32).collect();
    let cmp = |a: &[f64; D], b: &[f64; D]| (0..D).fold(Ordering::Equal, |o, x| o.then(a[x].total_cmp(&b[x])));
    sort(&mut ord, |&i, &j| cmp(&pts[i as usize], &pts[j as usize]).then(i.cmp(&j)), stop)?;
    stop.ask()?;
    let mut vertex = vec![0u32; n];
    stop.ask()?;
    let (mut first, mut o, mut val) = (Vec::new(), Vec::new(), Vec::new());
    let mut k = 0;
    while k < n {
        let i = ord[k] as usize;
        let mut e = k + 1;
        while e < n && pts[ord[e] as usize] == pts[i] {
            e += 1;
        }
        if e - k > 1 && opt.duplicates == Duplicates::Refuse {
            return Err(Error::Duplicate(i, ord[k + 1] as usize));
        }
        stop.spend((e - k) * (1 + nv))?;
        for &j in &ord[k..e] {
            vertex[j as usize] = first.len() as u32;
        }
        first.push(i as u32);
        o.push(pts[i]);
        for c in 0..nv {
            let v = |j: u32| values[j as usize * nv + c];
            val.push(if opt.duplicates == Duplicates::Mean { mean(ord[k..e].iter().map(|&j| v(j)), stop)? } else { v(ord[k]) });
        }
        k = e;
    }
    let mut top = vec![0.0f64; nv];
    for row in val.chunks(nv) {
        stop.spend(nv)?;
        for (t, x) in top.iter_mut().zip(row) {
            *t = if x.is_finite() { t.max(x.abs()) } else { *t };
        }
    }
    stop.ask()?;
    Ok(Data { space: Space::new::<K>(o), vertex, first, nv, val, top, frame, max: opt.max_results })
}

/// The mean, within two units in the last place (the sum is exact) and between the least and the largest value; if some values
/// aren't finite, their sum.
fn mean(x: impl Iterator<Item = f64> + Clone, stop: &Meter) -> Result<f64, Error> {
    let (mut lo, mut hi, mut n) = (f64::INFINITY, f64::NEG_INFINITY, 0usize);
    let mut bad: Option<f64> = None;
    for y in x.clone() {
        (lo, hi, n) = (lo.min(y), hi.max(y), n + 1);
        if !y.is_finite() {
            bad = Some(bad.unwrap_or(0.0) + y);
        }
    }
    if let Some(y) = bad {
        return Ok(y);
    }
    if lo == hi {
        return Ok(lo);
    }
    // the sum of 2^28 values of this size can't overflow; what the smaller ones lose is below the last place of the result
    let k = if hi.abs().max(lo.abs()) > 2f64.powi(900) { 2f64.powi(-30) } else { 1.0 };
    let (mut s, mut t): (Vec<f64>, Vec<f64>) = (Vec::new(), Vec::new());
    for y in x {
        stop.spend(4)?;
        t.clear();
        t.resize(s.len() + 1, 0.0);
        let len = exp::sum(&s, &[y * k], 1.0, &mut t);
        t.truncate(len);
        std::mem::swap(&mut s, &mut t);
    }
    Ok((exp::estimate(&s) / n as f64 / k).clamp(lo, hi))
}

fn to_frame<const D: usize>(f: &Option<([f64; D], [f64; D])>, p: &[f64; D]) -> [f64; D] {
    match f {
        Some((o, s)) => std::array::from_fn(|x| (p[x] - o[x]) / s[x]),
        None => *p,
    }
}

impl<const D: usize> Data<D> {
    fn row(&self, v: u32) -> &[f64] {
        &self.val[v as usize * self.nv..(v as usize + 1) * self.nv]
    }

    fn room(&self, m: usize) -> Result<Vec<f64>, Error> {
        match m.checked_mul(self.nv) {
            Some(k) if k <= self.max => {
                let mut r = Vec::new();
                r.try_reserve_exact(k).map_err(|_| Error::Memory)?;
                Ok(r)
            }
            _ => Err(Error::TooLarge),
        }
    }

    /// Appends the sum of w_i times the values of the vertices v_i, for weights of sum 1: exact for constants and for a single vertex;
    /// a vertex of weight 0 takes no part, whatever its value.
    fn combine(&self, vw: &[(u32, f64)], out: &mut Vec<f64>) {
        let b = vw.iter().fold((0, f64::NEG_INFINITY), |b, &(v, w)| if w > b.1 { (v, w) } else { b }).0;
        for c in 0..self.nv {
            let f = |v: u32| self.val[v as usize * self.nv + c];
            let b0 = f(b);
            let mut s = 0.0;
            for &(v, w) in vw {
                if v != b && w != 0.0 {
                    s += w * (f(v) - b0);
                }
            }
            let mut r = b0 + s;
            if !r.is_finite() {
                r = vw.iter().filter(|t| t.1 != 0.0).map(|&(v, w)| w * f(v)).sum();
            }
            out.push(r);
        }
    }
}

/// Nearest-neighbour interpolation. Works for any points, collinear, coplanar or a single one.
#[derive(Clone, Debug)]
pub struct Nearest<const D: usize> {
    d: Data<D>,
    t: kd::Tree<D>,
}

pub type Nearest2 = Nearest<2>;
pub type Nearest3 = Nearest<3>;

macro_rules! nearest {
    ($d:literal, $k:literal) => {
        impl Nearest<$d> {
            /// `values`: nv per point, point after point.
            pub fn new(points: &[[f64; $d]], values: &[f64], nv: usize, opt: &Options, stop: Stop) -> Result<Self, Error> {
                let stop = &Meter::new(stop);
                let d = data::<$d, $k>(points, values, nv, opt, stop)?;
                let t = kd::Tree::new(&d.space, stop)?;
                Ok(Nearest { d, t })
            }

            /// For each query, the index of the nearest data point (the smallest one if several are equally near), None if the query
            /// has a coordinate that is NaN or infinite.
            pub fn indices(&self, queries: &[[f64; $d]], stop: Stop) -> Result<Vec<Option<usize>>, Error> {
                let stop = &Meter::new(stop);
                let mut r = Vec::with_capacity(queries.len());
                for q in queries {
                    stop.spend(QUERY)?;
                    let v = near(&self.d, &self.t, &to_frame(&self.d.frame, q), stop)?;
                    r.push(v.map(|v| self.d.first[v as usize] as usize));
                }
                Ok(r)
            }

            /// The values there, nv per query; NaN for a query that isn't finite.
            pub fn eval(&self, queries: &[[f64; $d]], stop: Stop) -> Result<Vec<f64>, Error> {
                let stop = &Meter::new(stop);
                let mut out = self.d.room(queries.len())?;
                for q in queries {
                    stop.spend(QUERY + self.d.nv / 8)?;
                    match near(&self.d, &self.t, &to_frame(&self.d.frame, q), stop)? {
                        Some(v) => out.extend_from_slice(self.d.row(v)),
                        None => out.extend(std::iter::repeat_n(f64::NAN, self.d.nv)),
                    }
                }
                Ok(out)
            }
        }
    };
}
nearest!(2, 3);
nearest!(3, 4);

/// The work for a query apart from its searches.
const QUERY: usize = 16;

fn near<const D: usize>(d: &Data<D>, t: &kd::Tree<D>, q: &[f64; D], stop: &Meter) -> Result<Option<u32>, Error> {
    if q.iter().any(|x| !x.is_finite()) {
        return Ok(None);
    }
    t.nearest(&d.space, &d.space.query(q), &d.first, stop).map(Some)
}

/// In the grid of starts: this box has no data point. (Cells are fewer than 2^29.)
const EMPTY: u32 = 1 << 31;

/// Where a query is.
enum Place<const K: usize> {
    /// at a data point
    Vertex(u32),
    /// inside the edge a b, at (1 - t) a + t b; the cell has it as an edge (in the plane: the one with the smaller number)
    Edge(usize, u32, u32, f64),
    /// inside a cell or a facet of it, with the barycentric coordinates
    Cell(usize, [f64; K]),
    /// outside the hull, but admitted by the tolerance: the cell used, and the coordinates there, some of them negative
    Rim(usize, [f64; K]),
    Outside,
    /// NaN
    Nowhere,
}

/// Interpolation on the Delaunay triangulation.
#[derive(Clone, Debug)]
pub struct Interp<const D: usize, const K: usize> {
    d: Data<D>,
    m: Mesh<D, K>,
    tree: OnceLock<kd::Tree<D>>,
    /// the box of the points as given; its diagonal in scaled coordinates
    lo: [f64; D],
    hi: [f64; D],
    diam: f64,
    /// a finite cell near each box of a grid over the scaled points
    side: usize,
    grid: Vec<u32>,
    /// the same with the boxes that have no data point done properly, for many queries (`starts`)
    fine: OnceLock<Vec<u32>>,
    /// see `homes`
    home: OnceLock<Vec<u32>>,
    slo: [f64; D],
    step: [f64; D],
}

pub type Interp2 = Interp<2, 3>;
pub type Interp3 = Interp<3, 4>;

impl<const D: usize, const K: usize> Interp<D, K>
where
    Geo: Geometry<D, K>,
{
    fn build(points: &[[f64; D]], values: &[f64], nv: usize, opt: &Options, stop: &Meter) -> Result<Self, Error> {
        let d = data::<D, K>(points, values, nv, opt, stop)?;
        stop.ask()?;
        let m = Mesh::<D, K>::new(d.space.clone(), opt.max_cells, opt.at_once, stop)?;
        stop.ask()?;
        Self::on(d, m, stop)
    }

    /// The interpolant on a triangulation of the points of `d`.
    fn on(d: Data<D>, m: Mesh<D, K>, stop: &Meter) -> Result<Self, Error> {
        let bounds = |p: &[[f64; D]]| p.iter().fold(([f64::INFINITY; D], [f64::NEG_INFINITY; D]), |(a, b), p| {
            (std::array::from_fn(|x| a[x].min(p[x])), std::array::from_fn(|x| b[x].max(p[x])))
        });
        let (lo, hi) = bounds(&d.space.o);
        let (slo, shi) = bounds(&d.space.s);
        stop.ask()?;
        let diam = (0..D).map(|x| shi[x] - slo[x]).fold(0.0, f64::hypot);
        let side = ((d.space.s.len() as f64).powf(1.0 / D as f64) * 0.8).ceil().max(1.0) as usize;
        let step = std::array::from_fn(|x| (shi[x] - slo[x]) / side as f64);
        let mut f = Interp { d, m, tree: OnceLock::new(), lo, hi, diam, side, grid: vec![u32::MAX; side.pow(D as u32)], fine: OnceLock::new(), home: OnceLock::new(), slo, step };
        for c in 0..f.m.finite {
            stop.spend(1)?;
            let b = f.boxed(&f.m.space.s[f.m.v[c][0] as usize]);
            f.grid[b] = c as u32;
        }
        let mut last = f.grid.iter().copied().find(|&c| c != u32::MAX).unwrap_or(0);
        for g in &mut f.grid {
            if *g == u32::MAX {
                *g = last | EMPTY;
            }
            last = *g & !EMPTY;
        }
        Ok(f)
    }

    /// Where the walks start, box by box: a cell with a vertex in the box; if there is none, the last such cell for few queries, and
    /// for many the cell of the box's centre (found from the box before it). In thin cells far from their vertices, such as those of
    /// points on a curve, that saves walks through most of the triangulation. The start has no influence on any result.
    fn starts(&self, queries: usize, stop: &Meter) -> Result<&[u32], Error> {
        if queries < self.grid.len() / 16 {
            return Ok(&self.grid);
        }
        if let Some(g) = self.fine.get() {
            return Ok(g);
        }
        let mut g = self.grid.clone();
        for b in 0..g.len() {
            stop.spend(1)?;
            if g[b] & EMPTY != 0 {
                let mut k = b;
                let mut s = [0.0; D];
                for x in (0..D).rev() {
                    s[x] = self.slo[x] + ((k % self.side) as f64 + 0.5) * self.step[x];
                    k /= self.side;
                }
                // (in scaled coordinates: only its neighbourhood matters, so the rounding on the way back is harmless)
                let q = self.m.space.query(&s.map(|x| scale2(x, -self.m.space.shift)));
                let from = if b == 0 { g[0] } else { g[b - 1] } & !EMPTY;
                let c = self.m.walk(from as usize, &q, stop)?;
                let i = self.m.v[c].iter().position(|&x| x == INF);
                g[b] = i.map_or(c as u32, |i| self.m.nbr[c][i] >> 2);
            }
        }
        Ok(self.fine.get_or_init(|| g))
    }

    fn boxed(&self, s: &[f64; D]) -> usize {
        (0..D).fold(0, |b, x| b * self.side + (((s[x] - self.slo[x]) / self.step[x]) as usize).min(self.side - 1))
    }

    fn place(&self, q: &[f64; D], tol: f64, starts: &[u32], last: &mut (usize, usize), stop: &Meter) -> Result<(Place<K>, Pt<D>), Error> {
        let q = &to_frame(&self.d.frame, q).map(|x| x + 0.0);
        let sp = &self.m.space;
        let zero = Pt { s: [0.0; D], o: *q, wide: false, abs: 0.0 };
        if q.iter().any(|x| x.is_nan()) {
            return Ok((Place::Nowhere, zero));
        }
        // the tolerance as a distance (see `rim`)
        let pad = if tol > 0.0 { scale2((D + 1) as f64 * tol * self.diam, -sp.shift) } else { 0.0 };
        if (0..D).any(|x| q[x].is_infinite() || q[x] < self.lo[x] - pad || q[x] > self.hi[x] + pad) {
            return Ok((Place::Outside, zero));
        }
        let p = sp.query(q);
        // consecutive queries are often close: go on from the last cell if it was found from the same box
        let b = self.boxed(&p.s);
        let start = if last.0 == b { last.1 } else { (starts[b] & !EMPTY) as usize };
        let c = self.m.walk(start, &p, stop)?;
        if self.m.v[c].contains(&INF) {
            return Ok((if tol > 0.0 { self.rim(c, &p, tol, stop)? } else { Place::Outside }, p));
        }
        *last = (b, c);
        let (v, mut w) = (&self.m.v[c], sp.weights(&self.m.v[c], &p));
        // which are exactly 0? (each is known to 3e-14)
        let mut zeros = 0;
        for i in 0..K {
            if w[i] < 1e-13 {
                if sp.orient(v, i, &p) == 0 {
                    w[i] = 0.0;
                    zeros += 1;
                } else {
                    // (positive, whatever the rounding made of it: from here on the signs of the weights are the exact ones)
                    w[i] = w[i].max(f64::MIN_POSITIVE);
                }
            }
        }
        // on a face the answer may not depend on the cell the walk came to
        let on = |w: &[f64; K]| -> Vec<u32> { (0..K).filter(|&i| w[i] != 0.0).map(|i| v[i]).collect() };
        Ok((match K - zeros {
            1 => Place::Vertex(on(&w)[0]),
            2 => {
                let f = on(&w);
                let (a, b) = (f[0].min(f[1]), f[0].max(f[1]));
                // (in space there can be many cells around the edge: only `locate` needs one, see `around`)
                let i = w.iter().position(|&x| x == 0.0).unwrap_or(0);
                let n = (self.m.nbr[c][i] >> 2) as usize;
                Place::Edge(if D == 2 { c.min(n) } else { c }, a, b, self.along(a, b, &p))
            }
            k if k == K => Place::Cell(c, w),
            _ => {
                let i = w.iter().position(|&x| x == 0.0).unwrap_or(0);
                let n = (self.m.nbr[c][i] >> 2) as usize;
                if n < c {
                    let back = (self.m.nbr[c][i] & 3) as usize;
                    let mut w = sp.weights(&self.m.v[n], &p).map(|x| x.max(f64::MIN_POSITIVE));
                    w[back] = 0.0;
                    Place::Cell(n, w)
                } else {
                    Place::Cell(c, w)
                }
            }
        }, p))
    }

    /// The first of the finite cells around the edge a b, of which c is one.
    fn around(&self, c: usize, a: u32, b: u32, stop: &Meter) -> Result<usize, Error> {
        let lost = Error::Internal("the cells around an edge");
        let m = &self.m;
        let mut turn = (0..K).filter(|&i| m.v[c][i] != a && m.v[c][i] != b);
        let (Some(mut cross), Some(keep)) = (turn.next(), turn.next()) else { return Ok(c) }; // (in the plane `place` has done it)
        // leave each cell through a facet with the edge: opposite the vertex shared with the cell before
        let (mut t, mut keep, mut first) = (c, m.v[c][keep], c);
        for _ in 0..m.v.len() {
            stop.spend(1)?;
            let p = m.nbr[t][cross];
            t = (p >> 2) as usize;
            if t == c {
                return Ok(first);
            }
            if t < m.finite {
                first = first.min(t);
            }
            let Some(i) = m.v[t].iter().position(|&x| x == keep) else { return Err(lost) };
            keep = m.v[t][(p & 3) as usize];
            cross = i;
        }
        Err(lost)
    }

    /// For each vertex the first of its cells.
    fn homes(&self, stop: &Meter) -> Result<&[u32], Error> {
        if let Some(h) = self.home.get() {
            return Ok(h);
        }
        let mut h = vec![u32::MAX; self.m.space.s.len()];
        for (c, v) in self.m.v[..self.m.finite].iter().enumerate().rev() {
            stop.spend(1)?;
            v.iter().for_each(|&v| h[v as usize] = c as u32);
        }
        Ok(self.home.get_or_init(|| h))
    }

    /// The parameter of a point on the edge a b, from the coordinate that changes most.
    fn along(&self, a: u32, b: u32, q: &Pt<D>) -> f64 {
        let sp = &self.m.space;
        // (the difference of two different doubles isn't 0; it may be infinite)
        let far = |p: &[[f64; D]]| {
            let e = |x: usize| (p[b as usize][x] - p[a as usize][x]).abs();
            (0..D).max_by(|&x, &y| e(x).total_cmp(&e(y))).unwrap_or(0)
        };
        if q.wide {
            let x = far(&sp.o);
            let (z, _) = big::integers(&[q.o[x], sp.o[a as usize][x], sp.o[b as usize][x]]);
            return big::ratio(&z[0].sub(&z[1]), &z[2].sub(&z[1]));
        }
        let x = far(&sp.s);
        let (pa, pb) = (sp.s[a as usize][x], sp.s[b as usize][x]);
        (q.s[x] - pa) / (pb - pa)
    }

    /// q is beyond the facet of the infinite cell c. The nearest cell where all barycentric coordinates of q are >= -tol (SPEC.md, section 2).
    ///
    /// Such a cell is within r = D tol diam of q. The part of the hull within any distance t of q is convex, so the cells that meet it are
    /// connected through facets: a search that always goes on from the nearest cell met so far has seen all cells within t once it has
    /// seen one of them and the nearest one left is farther than t.
    fn rim(&self, c: usize, q: &Pt<D>, tol: f64, stop: &Meter) -> Result<Place<K>, Error> {
        let (m, sp) = (&self.m, &self.m.space);
        let r = D as f64 * tol * self.diam * (1.0 + 1e-9);
        let Some(i) = m.v[c].iter().position(|&x| x == INF) else { return Err(Error::Internal("not beyond the hull")) };
        if self.beyond_plane(c, i, q) > r {
            return Ok(Place::Outside);
        }
        // distances closer than this count as equal
        let same = 1e-6 * tol * self.diam;
        let first = (m.nbr[c][i] >> 2) as usize;
        let mut met = HashSet::from([first]);
        // (nonnegative doubles compare as their bits do)
        let mut todo = BinaryHeap::from([Reverse((sp.distance(&m.v[first], q).to_bits(), first))]);
        let mut good: Vec<(f64, usize, [f64; K])> = Vec::new();
        let (mut least, mut best) = (f64::INFINITY, f64::INFINITY);
        while let Some(Reverse((d, c))) = todo.pop() {
            let d = f64::from_bits(d);
            let end = if best.is_finite() { best } else { r.max(least) };
            if d > end + same {
                break;
            }
            stop.spend(if q.wide { 32 * WIDE } else { 32 })?;
            least = least.min(d);
            if d <= r + same {
                if let Some(w) = sp.admits(&m.v[c], q, tol) {
                    good.push((d, c, w));
                    best = best.min(d);
                }
            }
            for &p in &m.nbr[c] {
                let n = (p >> 2) as usize;
                if n < m.finite && met.insert(n) {
                    todo.push(Reverse((sp.distance(&m.v[n], q).to_bits(), n)));
                }
            }
        }
        let low = |w: &[f64; K]| w.iter().fold(f64::INFINITY, |a, &b| a.min(b));
        let pick = good.iter().filter(|g| g.0 <= best + same).max_by(|a, b| low(&a.2).total_cmp(&low(&b.2)).then(b.1.cmp(&a.1)));
        Ok(pick.map_or(Place::Outside, |g| Place::Rim(g.1, g.2)))
    }

    /// A lower bound of the distance from q to the plane of the hull facet of the infinite cell c, whose vertex i is INF.
    fn beyond_plane(&self, c: usize, i: usize, q: &Pt<D>) -> f64 {
        let s = |k: usize| if k == i { q.s } else { self.m.space.s[self.m.v[c][k] as usize] };
        let p: [[f64; D]; K] = std::array::from_fn(s);
        let (det, per) = <Geo as Geometry<D, K>>::orient(&p);
        let det = det.abs() - 12.0 * f64::EPSILON * per - q.abs;
        let f: Vec<[f64; D]> = (0..K).filter(|&k| k != i).map(s).collect();
        let e = |k: usize| -> [f64; D] { std::array::from_fn(|x| f[k][x] - f[0][x]) };
        // (at most this large)
        let area = if D == 2 {
            e(1)[0].hypot(e(1)[1])
        } else {
            let (a, b) = (e(1), e(2));
            (0..D).map(|x| {
                let y = (x + 1) % D;
                (a[x] * b[y] - a[y] * b[x]).abs() + 8.0 * f64::EPSILON * ((a[x] * b[y]).abs() + (a[y] * b[x]).abs())
            }).fold(0.0, f64::hypot)
        } * (1.0 + 1e-14) + q.abs;
        if area > 0.0 { det / area } else { 0.0 }
    }

    /// The value outside the hull.
    fn beyond(&self, rule: Rule, q: &[f64; D], out: &mut Vec<f64>, stop: &Meter) -> Result<(), Error> {
        match rule {
            Rule::Fill(x) => out.extend(std::iter::repeat_n(x, self.d.nv)),
            Rule::Nearest => {
                let t = match self.tree.get() {
                    Some(t) => t,
                    None => {
                        let t = kd::Tree::new(&self.d.space, stop)?;
                        self.tree.get_or_init(|| t)
                    }
                };
                match near(&self.d, t, &to_frame(&self.d.frame, q), stop)? {
                    Some(v) => out.extend_from_slice(self.d.row(v)),
                    None => out.extend(std::iter::repeat_n(f64::NAN, self.d.nv)),
                }
            }
        }
        Ok(())
    }

    /// Runs over the queries; `inside` handles those in the hull.
    fn each(&self, queries: &[[f64; D]], o: &Outside, stop: &Meter, mut inside: impl FnMut(Place<K>, &Pt<D>, &mut Vec<f64>) -> Result<(), Error>) -> Result<Vec<f64>, Error> {
        if !(0.0..=0.01).contains(&o.tol) {
            return Err(Error::Option("the tolerance must be between 0 and 0.01"));
        }
        let mut out = self.d.room(queries.len())?;
        let starts = self.starts(queries.len(), stop)?;
        let mut last = (usize::MAX, 0);
        for q in queries {
            // (the values of each column take 10 to 100 ns)
            stop.spend(QUERY + self.d.nv)?;
            match self.place(q, o.tol, starts, &mut last, stop)? {
                (Place::Nowhere, _) => out.extend(std::iter::repeat_n(f64::NAN, self.d.nv)),
                (Place::Outside, _) => self.beyond(o.rule, q, &mut out, stop)?,
                (p, q) => inside(p, &q, &mut out)?,
            }
        }
        Ok(out)
    }

    /// The linear interpolant from a place in the hull.
    fn flat(&self, p: &Place<K>, out: &mut Vec<f64>) {
        match *p {
            Place::Vertex(v) => out.extend_from_slice(self.d.row(v)),
            Place::Edge(_, a, b, t) => self.d.combine(&[(a, 1.0 - t), (b, t)], out),
            Place::Cell(c, w) | Place::Rim(c, w) => {
                let vw: [(u32, f64); K] = std::array::from_fn(|i| (self.m.v[c][i], w[i]));
                self.d.combine(&vw, out);
            }
            _ => {}
        }
    }

    fn input(&self, v: u32) -> usize {
        self.d.first[v as usize] as usize
    }
}

macro_rules! interp {
    ($d:literal, $k:literal) => {
        impl Interp<$d, $k> {
            /// `values`: nv per point, point after point. Fails with `Error::Degenerate` when the points don't span the space.
            pub fn new(points: &[[f64; $d]], values: &[f64], nv: usize, opt: &Options, stop: Stop) -> Result<Self, Error> {
                Self::build(points, values, nv, opt, &Meter::new(stop))
            }

            /// The piecewise linear interpolant at the queries, nv values each; NaN at a query with a NaN coordinate.
            pub fn linear(&self, queries: &[[f64; $d]], outside: &Outside, stop: Stop) -> Result<Vec<f64>, Error> {
                self.each(queries, outside, &Meter::new(stop), |p, _, out| {
                    self.flat(&p, out);
                    Ok(())
                })
            }

            /// The cells of the triangulation as indices of data points (the first of coincident ones). All have the same
            /// orientation: (a, b, c) counterclockwise; in space det(b - a, c - a, d - a) < 0, so that a, b, c are clockwise seen from d.
            pub fn cells(&self) -> Vec<[usize; $k]> {
                self.m.v[..self.m.finite].iter().map(|v| v.map(|x| self.input(x))).collect()
            }

            /// For each cell and vertex, the cell across the facet opposite that vertex; None on the hull.
            pub fn neighbours(&self) -> Vec<[Option<usize>; $k]> {
                self.m.nbr[..self.m.finite].iter().map(|n| n.map(|p| Some((p >> 2) as usize).filter(|&c| c < self.m.finite))).collect()
            }

            /// For each data point, the first one it coincides with (itself if there's no other).
            pub fn representatives(&self) -> Vec<usize> {
                self.d.vertex.iter().map(|&v| self.input(v)).collect()
            }

            /// For each query, the cell with it in it, None outside the hull or for NaN. Faces belong to their cells: if there are several,
            /// it is the first one in the order of `cells`.
            pub fn locate(&self, queries: &[[f64; $d]], stop: Stop) -> Result<Vec<Option<usize>>, Error> {
                let stop = &Meter::new(stop);
                let starts = self.starts(queries.len(), stop)?;
                let mut last = (usize::MAX, 0);
                let mut r = Vec::with_capacity(queries.len());
                for q in queries {
                    stop.spend(QUERY)?;
                    r.push(match self.place(q, 0.0, starts, &mut last, stop)?.0 {
                        Place::Cell(c, _) => Some(c),
                        Place::Edge(c, a, b, _) => Some(self.around(c, a, b, stop)?),
                        Place::Vertex(v) => Some(self.homes(stop)?[v as usize] as usize),
                        _ => None, // (without a tolerance there is no rim)
                    });
                }
                Ok(r)
            }
        }
    };
}
interp!(2, 3);
interp!(3, 4);

impl Interp<2, 3> {
    /// Sibson's natural neighbour interpolant at the queries, nv values each; NaN at a query with a NaN coordinate.
    pub fn natural(&self, queries: &[[f64; 2]], outside: &Outside, stop: Stop) -> Result<Vec<f64>, Error> {
        let stop = &Meter::new(stop);
        let mut work = natural::Work::new(&self.m);
        let mut vw = Vec::new();
        self.each(queries, outside, stop, |p, q, out| {
            match p {
                Place::Cell(c, _) => work.weights(&self.m, c, q, &mut vw, stop)?,
                Place::Edge(c, a, b, _) if !self.hull_edge(c, a, b) => work.weights(&self.m, c, q, &mut vw, stop)?,
                Place::Rim(c, w) => {
                    // clamped to the cell
                    let w = w.map(|x| x.max(0.0));
                    let t: f64 = w.iter().sum();
                    vw.clear();
                    vw.extend((0..3).map(|i| (self.m.v[c][i], w[i] / t)));
                }
                _ => {
                    self.flat(&p, out);
                    return Ok(());
                }
            }
            stop.spend(vw.len() * self.d.nv / 8)?;
            self.d.combine(&vw, out);
            Ok(())
        })
    }

    /// The natural neighbours (data point, coordinate) of each query; empty outside the hull. The coordinates have sum 1.
    /// `TooLarge` beyond `Options::max_results` numbers, two for each neighbour.
    pub fn natural_weights(&self, queries: &[[f64; 2]], stop: Stop) -> Result<Vec<Vec<(usize, f64)>>, Error> {
        let stop = &Meter::new(stop);
        let mut work = natural::Work::new(&self.m);
        let starts = self.starts(queries.len(), stop)?;
        let mut last = (usize::MAX, 0);
        let mut r = Vec::new();
        r.try_reserve_exact(queries.len()).map_err(|_| Error::Memory)?;
        let (mut vw, mut left) = (Vec::new(), self.d.max / 2);
        for q in queries {
            stop.spend(QUERY)?;
            vw.clear();
            match self.place(q, 0.0, starts, &mut last, stop)? {
                (Place::Vertex(v), _) => vw.push((v, 1.0)),
                (Place::Edge(c, a, b, t), _) if self.hull_edge(c, a, b) => vw.extend([(a, 1.0 - t), (b, t)]),
                (Place::Edge(c, ..) | Place::Cell(c, _), q) => work.weights(&self.m, c, &q, &mut vw, stop)?,
                _ => {}
            }
            left = left.checked_sub(vw.len()).ok_or(Error::TooLarge)?;
            let mut o = Vec::new();
            o.try_reserve_exact(vw.len()).map_err(|_| Error::Memory)?;
            o.extend(vw.iter().map(|&(v, w)| (self.input(v), w)));
            r.push(o);
        }
        Ok(r)
    }

    fn hull_edge(&self, c: usize, a: u32, b: u32) -> bool {
        (0..3).any(|i| self.m.v[c][i] != a && self.m.v[c][i] != b && (self.m.nbr[c][i] >> 2) as usize >= self.m.finite)
    }
}
