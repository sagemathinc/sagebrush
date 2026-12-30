//! DIRECT: dividing rectangles (Jones, Perttunen, Stuckman 1993) and its
//! locally biased form (Gablonsky, Kelley 2001).
//!
//! Rectangles are kept exactly: side i is 3^-k_i of the unit cube and the
//! centre is (p_i + 1/2) 3^-k_i with integers k_i, p_i.  So the class of a
//! rectangle is an integer and never depends on rounding.

use crate::local::{polish, LocalOptions, LocalResult};
use crate::{check_box, lerp, Claim, Error};
use std::cmp::Ordering;
use std::collections::BinaryHeap;

/// Rectangles whose longest side is 3^-MAX_LEVEL are not divided.
const MAX_LEVEL: usize = 33;
const POW3: [u64; MAX_LEVEL + 2] = {
    let mut t = [1u64; MAX_LEVEL + 2];
    let mut i = 1;
    while i < t.len() {
        t[i] = 3 * t[i - 1];
        i += 1;
    }
    t
};

/// How the size of a rectangle is measured.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SizeMeasure {
    /// Centre to vertex (the original algorithm).
    HalfDiagonal,
    /// Half the longest side (the locally biased form).
    LongestSide,
}
/// What to do with rectangles of one size that share the lowest value.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Ties {
    /// Divide them all, as Definition 4.1 of Jones et al. says.
    All,
    /// Divide the one sampled first.
    First,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DirectOptions {
    /// A rectangle must promise to improve the best value by eps |f_min| (eps >= 0).
    pub eps: f64,
    pub size: SizeMeasure,
    pub ties: Ties,
    /// Never more than this many evaluations.
    pub max_evals: usize,
    pub max_iters: usize,
    /// Stop when the best rectangle has at most this share of the volume (0: never).
    pub volume_tol: f64,
    /// Stop when the best rectangle's longest side is at most this fraction (0: never).
    pub side_tol: f64,
    /// A known minimum: stop when f - f* <= f_rtol |f*| (f_rtol itself if f* = 0).
    pub f_star: Option<f64>,
    pub f_rtol: f64,
    /// Return the whole partition.
    pub keep_partition: bool,
}
impl DirectOptions {
    /// The original algorithm.
    pub fn original() -> Self {
        DirectOptions {
            eps: 1e-4,
            size: SizeMeasure::HalfDiagonal,
            ties: Ties::All,
            max_evals: 20_000,
            max_iters: 1_000,
            volume_tol: 1e-16,
            side_tol: 1e-6,
            f_star: None,
            f_rtol: 1e-4,
            keep_partition: false,
        }
    }
    /// The locally biased form.
    pub fn locally_biased() -> Self {
        DirectOptions { size: SizeMeasure::LongestSide, ties: Ties::First, ..Self::original() }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DirectStop {
    /// The next rectangle would have needed more than `max_evals` evaluations.
    Evaluations,
    Iterations,
    Volume,
    Side,
    KnownMinimum,
    /// Every rectangle left is too small to divide (or there is nothing to divide).
    Resolution,
    /// The caller's `watch` said so ([`direct_watched`]).
    Watch,
}

/// Where a run stands before an iteration.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Progress<'a> {
    /// The best point so far and its value; the centre of the box and None while every point failed.
    pub x: &'a [f64],
    pub f: Option<f64>,
    pub evals: usize,
    pub iterations: usize,
    /// Of the rectangle around x, as fractions: its share of the volume, its longest side and half its diagonal.
    pub volume: f64,
    pub side: f64,
    pub half_diagonal: f64,
}

/// One rectangle of the partition, in the unit cube of the free variables:
/// side 3^-level[i], centre (index[i] + 1/2) 3^-level[i].
#[derive(Clone, Debug, PartialEq)]
pub struct Cell {
    pub index: Vec<u64>,
    pub level: Vec<u8>,
    /// The value at the centre; None if the point failed.
    pub f: Option<f64>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct DirectResult {
    pub x: Vec<f64>,
    pub f: f64,
    pub evals: usize,
    /// Evaluations whose value was not finite.
    pub failed: usize,
    pub iterations: usize,
    pub stop: DirectStop,
    /// The rectangle around x.
    pub lo: Vec<f64>,
    pub hi: Vec<f64>,
    /// Its share of the volume (over the free variables; 0 once that is below the
    /// smallest double, possible for 21 variables or more) and its longest side as a fraction.
    pub volume: f64,
    pub side: f64,
    /// The largest half diagonal left (sides as fractions): no point of the
    /// box is farther than this from a sampled one.
    pub coverage: f64,
    /// Always [`Claim::NoCertificate`].
    pub claim: Claim,
    /// In order of evaluation, if asked for.
    pub partition: Option<Vec<Cell>>,
}

/// A rectangle in its class: the lowest value first, then the first sampled.
#[derive(Clone, Copy)]
struct Entry {
    f: f64,
    id: usize,
}
impl Ord for Entry {
    fn cmp(&self, o: &Self) -> Ordering {
        o.f.total_cmp(&self.f).then(o.id.cmp(&self.id))
    }
}
impl PartialOrd for Entry {
    fn partial_cmp(&self, o: &Self) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}
impl PartialEq for Entry {
    fn eq(&self, o: &Self) -> bool {
        self.cmp(o) == Ordering::Equal
    }
}
impl Eq for Entry {}

/// A rectangle whose centre failed; `near` is the lowest good value in its neighbourhood.
#[derive(Clone, Copy)]
struct Failed {
    id: usize,
    near: Option<f64>,
}

#[derive(Default)]
struct Class {
    good: BinaryHeap<Entry>,
    failed: Vec<Failed>,
}

struct State {
    n: usize,
    index: Vec<u64>,
    level: Vec<u8>,
    f: Vec<f64>, // NaN: failed
    classes: Vec<Class>,
    /// Failed rectangles that are still divisible, over all classes.
    nfailed: usize,
    best: Option<usize>,
    fmax: f64,
}

/// Positions, in increasing order, of the potentially optimal ones among
/// points (size, value) with strictly increasing sizes: those j for which
/// some K > 0 has f_j - K d_j <= f_i - K d_i for all i and (when `fmin` is
/// given) f_j - K d_j <= fmin - eps |fmin|.  Values must be finite.
pub fn potentially_optimal(points: &[(f64, f64)], fmin: Option<f64>, eps: f64) -> Vec<usize> {
    let big = points.iter().fold(fmin.unwrap_or(0.0).abs(), |m, p| m.max(p.1.abs()));
    let s = if big > 1e150 { 1e-200 } else { 1.0 }; // no overflow below
    let slope = |i: usize, j: usize| (points[j].1 * s - points[i].1 * s) / (points[j].0 - points[i].0);
    let mut hull: Vec<usize> = Vec::new();
    for j in 0..points.len() {
        while let Some(&t) = hull.last() {
            // a larger rectangle with a value as low; or t above the line around it
            let above = hull.len() >= 2 && slope(hull[hull.len() - 2], t) > slope(t, j);
            if points[t].1 >= points[j].1 || above {
                hull.pop();
            } else {
                break;
            }
        }
        hull.push(j);
    }
    if let Some(m) = fmin {
        let goal = m * s - eps * (m * s).abs();
        let keep: Vec<bool> = (0..hull.len())
            .map(|k| k + 1 == hull.len() || points[hull[k]].1 * s - slope(hull[k], hull[k + 1]) * points[hull[k]].0 <= goal)
            .collect();
        let mut k = 0;
        hull.retain(|_| {
            k += 1;
            keep[k - 1]
        });
    }
    hull
}

impl State {
    fn min_level(&self, id: usize) -> usize {
        self.level[id * self.n..(id + 1) * self.n].iter().copied().min().unwrap_or(0) as usize
    }
    fn class_of(&self, id: usize, size: SizeMeasure) -> usize {
        match size {
            SizeMeasure::LongestSide => self.min_level(id),
            // levels differ by at most 1, so their sum determines the diagonal
            SizeMeasure::HalfDiagonal => self.level[id * self.n..(id + 1) * self.n].iter().map(|&k| k as usize).sum(),
        }
    }
    /// The size measure of a class.
    fn size(&self, class: usize, size: SizeMeasure) -> f64 {
        match size {
            SizeMeasure::LongestSide => 0.5 / POW3[class] as f64,
            SizeMeasure::HalfDiagonal => half_diagonal(self.n, class),
        }
    }
    fn insert(&mut self, id: usize, size: SizeMeasure) -> Result<(), Error> {
        if self.min_level(id) >= MAX_LEVEL {
            return Ok(());
        }
        let c = self.class_of(id, size);
        if self.f[id].is_nan() {
            let near = self.neighbours(id);
            self.classes[c].failed.try_reserve(1).map_err(|_| Error::OutOfMemory)?;
            self.classes[c].failed.push(Failed { id, near });
            self.nfailed += 1;
        } else {
            self.classes[c].good.try_reserve(1).map_err(|_| Error::OutOfMemory)?;
            self.classes[c].good.push(Entry { f: self.f[id], id });
        }
        Ok(())
    }
    /// Is the centre of `g` in the box around the centre of `bad` with doubled sides?  Exact.
    fn inside(&self, bad: usize, g: usize) -> bool {
        (0..self.n).all(|i| {
            let (a, b) = (bad * self.n + i, g * self.n + i);
            let (ka, kb) = (POW3[self.level[a] as usize] as i128, POW3[self.level[b] as usize] as i128);
            let gap = (2 * self.index[b] as i128 + 1) * ka - (2 * self.index[a] as i128 + 1) * kb;
            gap.abs() <= 2 * kb
        })
    }
    fn neighbours(&self, bad: usize) -> Option<f64> {
        let mut m: Option<f64> = None;
        for g in 0..self.f.len() {
            let v = self.f[g];
            if !v.is_nan() && m.is_none_or(|w| v < w) && self.inside(bad, g) {
                m = Some(v);
            }
        }
        m
    }
    /// A new good value reaches the failed rectangles around it.
    fn announce(&mut self, g: usize) {
        if self.nfailed == 0 || self.f[g].is_nan() {
            return;
        }
        let v = self.f[g];
        let mut classes = std::mem::take(&mut self.classes);
        for c in &mut classes {
            for b in &mut c.failed {
                if b.near.is_none_or(|w| v < w) && self.inside(b.id, g) {
                    b.near = Some(v);
                }
            }
        }
        self.classes = classes;
    }
    /// The value a failed rectangle competes with.
    fn stand_in(&self, b: &Failed) -> f64 {
        let v = match b.near {
            Some(v) => v + 1e-6 * v.abs(),
            None if self.best.is_some() => self.fmax + 1.0,
            None => 1.0,
        };
        v.min(f64::MAX)
    }
}

/// Half the diagonal of a rectangle in n dimensions whose levels add up to `sum`.
fn half_diagonal(n: usize, sum: usize) -> f64 {
    if n == 0 {
        return 0.0;
    }
    let (m, t) = (sum / n, sum % n);
    0.5 * (n as f64 - 8.0 * t as f64 / 9.0).sqrt() / POW3[m] as f64
}

fn valid(o: &DirectOptions) -> Result<(), Error> {
    let unit = |v: f64| (0.0..=1.0).contains(&v);
    if !(o.eps >= 0.0) {
        return Err(Error::BadOption("eps"));
    }
    if !unit(o.volume_tol) {
        return Err(Error::BadOption("volume_tol"));
    }
    if !unit(o.side_tol) {
        return Err(Error::BadOption("side_tol"));
    }
    if !(o.f_rtol >= 0.0 && o.f_rtol.is_finite()) {
        return Err(Error::BadOption("f_rtol"));
    }
    if o.f_star.is_some_and(|v| !v.is_finite()) {
        return Err(Error::BadOption("f_star"));
    }
    if o.max_evals == 0 {
        return Err(Error::BadOption("max_evals"));
    }
    Ok(())
}

/// DIRECT on the box [lo, hi].  `f` signals a failed point by a value that is not finite.
pub fn direct(
    f: &mut dyn FnMut(&[f64]) -> f64,
    lo: &[f64],
    hi: &[f64],
    opts: &DirectOptions,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<DirectResult, Error> {
    direct_watched(f, lo, hi, opts, &mut |_| false, cancel)
}

/// [`direct`], with `watch` asked before every iteration, after the stops of `opts`: true ends the run.
/// It changes nothing else, so a caller can have stopping rules of its own.
pub fn direct_watched(
    f: &mut dyn FnMut(&[f64]) -> f64,
    lo: &[f64],
    hi: &[f64],
    opts: &DirectOptions,
    watch: &mut dyn FnMut(&Progress) -> bool,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<DirectResult, Error> {
    check_box(lo, hi)?;
    valid(opts)?;
    let free: Vec<usize> = (0..lo.len()).filter(|&i| lo[i] < hi[i]).collect();
    let n = free.len();
    let mut st = State {
        n,
        index: vec![0; n],
        level: vec![0; n],
        f: Vec::new(),
        classes: Vec::new(),
        nfailed: 0,
        best: None,
        fmax: f64::NEG_INFINITY,
    };
    let nclasses = if opts.size == SizeMeasure::HalfDiagonal { n.max(1) } else { 1 } * (MAX_LEVEL + 1);
    st.classes.resize_with(nclasses, Class::default);
    let mut x = lo.to_vec();
    let place = |x: &mut [f64], index: &[u64], level: &[u8]| {
        for (j, &i) in free.iter().enumerate() {
            // the same centre gives the same double, however often it was cut:
            // `between` divides integers that are exact in doubles (3^33 < 2^53)
            x[i] = between(lo[i], hi[i], 2 * index[j] + 1, 2 * POW3[level[j] as usize]);
        }
    };
    place(&mut x, &st.index, &st.level);
    if cancel() {
        return Err(Error::Cancelled);
    }
    let mut failed = 0;
    let v = f(&x);
    record(&mut st, v, &mut failed);
    if n > 0 {
        st.insert(0, opts.size)?;
    }
    let mut iterations = 0;
    let mut chosen: Vec<usize> = Vec::new();
    let mut classes: Vec<usize> = Vec::new();
    let mut points: Vec<(f64, f64)> = Vec::new();
    let stop = 'run: loop {
        if let Some(b) = st.best {
            let fb = st.f[b];
            if let Some(s) = opts.f_star {
                let tol = if s == 0.0 { opts.f_rtol } else { opts.f_rtol * s.abs() };
                if fb - s <= tol {
                    break DirectStop::KnownMinimum;
                }
            }
            // the volume underflows to 0 in many variables, so 0 needs its own test
            if n > 0 && opts.volume_tol > 0.0 && volume(&st, b) <= opts.volume_tol {
                break DirectStop::Volume;
            }
            if n > 0 && 1.0 / POW3[st.min_level(b)] as f64 <= opts.side_tol {
                break DirectStop::Side;
            }
        }
        if iterations >= opts.max_iters {
            break DirectStop::Iterations;
        }
        let b = st.best.unwrap_or(0);
        place(&mut x, &st.index[b * n..(b + 1) * n], &st.level[b * n..(b + 1) * n]);
        let now = Progress {
            x: &x,
            f: st.best.map(|b| st.f[b]),
            evals: st.f.len(),
            iterations,
            volume: volume(&st, b),
            side: side(&st, b),
            half_diagonal: half_diagonal(n, st.class_of(b, SizeMeasure::HalfDiagonal)),
        };
        if watch(&now) {
            break DirectStop::Watch;
        }
        // the best of every class, smallest rectangles first
        classes.clear();
        points.clear();
        for c in (0..nclasses).rev() {
            let cl = &st.classes[c];
            let mut m: Option<f64> = cl.good.peek().map(|e| e.f);
            for b in &cl.failed {
                let v = st.stand_in(b);
                if m.is_none_or(|w| v < w) {
                    m = Some(v);
                }
            }
            if let Some(m) = m {
                classes.push(c);
                points.push((st.size(c, opts.size), m));
            }
        }
        if points.is_empty() {
            break DirectStop::Resolution;
        }
        chosen.clear();
        for j in potentially_optimal(&points, st.best.map(|b| st.f[b]), opts.eps) {
            select(&mut st, classes[j], points[j].1, opts.ties, &mut chosen);
        }
        let mut done = 0;
        for &r in &chosen {
            let m = st.min_level(r);
            let long: Vec<usize> = (0..n).filter(|&j| st.level[r * n + j] as usize == m).collect();
            if st.f.len() + 2 * long.len() > opts.max_evals {
                if done > 0 {
                    iterations += 1;
                }
                // the rectangles not divided stay in the partition; no class needs them any more
                break 'run DirectStop::Evaluations;
            }
            divide(&mut st, r, &long, m, opts.size, f, cancel, &mut x, &place, &mut failed)?;
            done += 1;
        }
        iterations += 1;
    };
    let evals = st.f.len();
    let Some(b) = st.best else {
        return Err(Error::NoFeasiblePoint(evals));
    };
    place(&mut x, &st.index[b * n..(b + 1) * n], &st.level[b * n..(b + 1) * n]);
    let (mut blo, mut bhi) = (lo.to_vec(), hi.to_vec());
    for (j, &i) in free.iter().enumerate() {
        let (p, k) = (st.index[b * n + j], POW3[st.level[b * n + j] as usize]);
        blo[i] = between(lo[i], hi[i], p, k).min(x[i]);
        bhi[i] = between(lo[i], hi[i], p + 1, k).max(x[i]);
    }
    let coverage = (0..evals).map(|r| st.class_of(r, SizeMeasure::HalfDiagonal)).min().map_or(0.0, |c| half_diagonal(n, c));
    let partition = if opts.keep_partition { Some(cells(&st)?) } else { None };
    Ok(DirectResult {
        x,
        f: st.f[b],
        evals,
        failed,
        iterations,
        stop,
        lo: blo,
        hi: bhi,
        volume: volume(&st, b),
        side: side(&st, b),
        coverage,
        claim: Claim::NoCertificate,
        partition,
    })
}

fn cells(st: &State) -> Result<Vec<Cell>, Error> {
    fn copy<T: Copy>(s: &[T]) -> Result<Vec<T>, Error> {
        let mut v = Vec::new();
        v.try_reserve_exact(s.len()).map_err(|_| Error::OutOfMemory)?;
        v.extend_from_slice(s);
        Ok(v)
    }
    let n = st.n;
    let mut all = Vec::new();
    all.try_reserve_exact(st.f.len()).map_err(|_| Error::OutOfMemory)?;
    for (r, &v) in st.f.iter().enumerate() {
        let (index, level) = (copy(&st.index[r * n..(r + 1) * n])?, copy(&st.level[r * n..(r + 1) * n])?);
        all.push(Cell { index, level, f: Some(v).filter(|v| !v.is_nan()) });
    }
    Ok(all)
}

/// lo + (p/q)(hi - lo), measured from the nearer end: in a box symmetric to 0
/// mirrored points are exact mirror images, so symmetric functions tie exactly.
fn between(lo: f64, hi: f64, p: u64, q: u64) -> f64 {
    if 2 * p as u128 > q as u128 {
        -lerp(-hi, -lo, (q - p) as f64 / q as f64)
    } else {
        lerp(lo, hi, p as f64 / q as f64)
    }
}

fn volume(st: &State, b: usize) -> f64 {
    st.level[b * st.n..(b + 1) * st.n].iter().map(|&k| 1.0 / POW3[k as usize] as f64).product()
}

/// The longest side, as a fraction; 0 if every variable is fixed.
fn side(st: &State, b: usize) -> f64 {
    if st.n == 0 { 0.0 } else { 1.0 / POW3[st.min_level(b)] as f64 }
}

/// Notes the value of the rectangle just appended.
fn record(st: &mut State, v: f64, failed: &mut usize) {
    let id = st.f.len();
    if v.is_finite() {
        let v = v + 0.0; // -0 and 0 tie
        st.f.push(v);
        st.fmax = st.fmax.max(v);
        if st.best.is_none_or(|b| v < st.f[b]) {
            st.best = Some(id);
        }
    } else {
        *failed += 1;
        st.f.push(f64::NAN);
    }
}

/// Takes the rectangles of class c with value v out of it.
fn select(st: &mut State, c: usize, v: f64, ties: Ties, chosen: &mut Vec<usize>) {
    let mut hit: Vec<usize> = Vec::new();
    let mut good = std::mem::take(&mut st.classes[c].good);
    while good.peek().is_some_and(|e| e.f == v) {
        if let Some(e) = good.pop() {
            hit.push(e.id);
        }
        if ties == Ties::First {
            break;
        }
    }
    let bad: Vec<usize> = st.classes[c].failed.iter().filter(|b| st.stand_in(b) == v).map(|b| b.id).collect();
    match ties {
        Ties::All => hit.extend(&bad),
        Ties::First => {
            let first = bad.iter().copied().min();
            match (hit.first().copied(), first) {
                (Some(g), Some(b)) if b < g => {
                    good.push(Entry { f: v, id: g });
                    hit[0] = b;
                }
                (None, Some(b)) => hit.push(b),
                _ => {}
            }
        }
    }
    st.classes[c].good = good;
    let before = st.classes[c].failed.len();
    hit.sort_unstable();
    st.classes[c].failed.retain(|b| hit.binary_search(&b.id).is_err());
    st.nfailed -= before - st.classes[c].failed.len();
    chosen.extend(hit);
}

#[allow(clippy::too_many_arguments)]
fn divide(
    st: &mut State,
    r: usize,
    long: &[usize],
    m: usize,
    size: SizeMeasure,
    f: &mut dyn FnMut(&[f64]) -> f64,
    cancel: &mut dyn FnMut() -> bool,
    x: &mut [f64],
    place: &dyn Fn(&mut [f64], &[u64], &[u8]),
    failed: &mut usize,
) -> Result<(), Error> {
    let n = st.n;
    let add = 2 * long.len();
    if st.f.try_reserve(add).is_err() || st.index.try_reserve(add * n).is_err() || st.level.try_reserve(add * n).is_err() {
        return Err(Error::OutOfMemory);
    }
    let first = st.f.len();
    let base = st.index[r * n..(r + 1) * n].to_vec();
    let lev = st.level[r * n..(r + 1) * n].to_vec();
    // sample c + delta e_i, then c - delta e_i, for each long side
    let mut order: Vec<(f64, usize, usize)> = Vec::with_capacity(long.len());
    for (q, &j) in long.iter().enumerate() {
        let mut w = f64::INFINITY;
        for up in [2u64, 0] {
            if cancel() {
                return Err(Error::Cancelled);
            }
            let mut p = base.clone();
            let mut l = lev.clone();
            p[j] = 3 * base[j] + up;
            l[j] = m as u8 + 1;
            place(x, &p, &l);
            let v = f(x);
            st.index.extend_from_slice(&p);
            st.level.extend_from_slice(&l);
            record(st, v, failed);
            if v.is_finite() {
                w = w.min(v);
            }
        }
        order.push((w, j, first + 2 * q));
    }
    // cut across the side with the lowest sampled value first
    order.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
    for (k, &(_, j, _)) in order.iter().enumerate() {
        st.level[r * n + j] += 1;
        st.index[r * n + j] = 3 * base[j] + 1;
        for &(_, _, id) in &order[k + 1..] {
            for c in [id, id + 1] {
                st.level[c * n + j] += 1;
                st.index[c * n + j] = 3 * base[j] + 1;
            }
        }
    }
    for id in first..first + add {
        st.announce(id);
    }
    st.insert(r, size)?;
    for id in first..first + add {
        if cancel() {
            return Err(Error::Cancelled);
        }
        st.insert(id, size)?;
    }
    Ok(())
}

/// DIRECT, then [`polish`] from its best point with the best rectangle's
/// longest side as the first step (instead of `local.step`).  If f has no finite
/// value when asked again at that point, the point is returned as it was, not converged.
pub fn direct_polished(
    f: &mut dyn FnMut(&[f64]) -> f64,
    lo: &[f64],
    hi: &[f64],
    opts: &DirectOptions,
    local: &LocalOptions,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<(DirectResult, LocalResult), Error> {
    local.check()?;
    let d = direct(f, lo, hi, opts, cancel)?;
    let step = d.side.max(local.step_tol).min(0.5);
    let l = match polish(f, lo, hi, &d.x, &LocalOptions { step, ..*local }, cancel) {
        // a function that does not repeat its values: the result of `direct` is not lost
        Err(Error::NoFeasiblePoint(evals)) => LocalResult { x: d.x.clone(), f: d.f, evals, step, converged: false },
        r => r?,
    };
    Ok((d, l))
}
