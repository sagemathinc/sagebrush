//! The globally adaptive driver, for any kind of region, and the evaluation of a rule in blocks.

use crate::num::{two_sum, Acc};
use crate::{Control, CubatureError, Norm, Outcome, Regions, Status, MAX_BATCH, MAX_COMPONENTS};
use std::cmp::Ordering;
use std::collections::BinaryHeap;

/// "This region cannot be divided."
pub const NO_SPLIT: u32 = u32::MAX;

/// Results for one region, m values each.
pub struct Cell<'a> {
    pub est: &'a mut [f64],
    pub err: &'a mut [f64],
    pub rho: &'a mut [f64],
}

pub trait Shape<E> {
    type G: Copy + Default + Into<GeoF64>;
    fn geom_len(&self) -> usize;
    fn points(&self) -> u64;
    /// The degree of the low rule.
    fn low_degree(&self) -> i32;
    /// Apply the rule; return the hint for `split` (or NO_SPLIT).  `weight` scales the components.
    fn eval(&mut self, g: &[Self::G], weight: &[f64], out: Cell) -> Result<u32, CubatureError<E>>;
    fn split(&self, g: &[Self::G], hint: u32, left: &mut [Self::G], right: &mut [Self::G]);
    /// Can `g` be divided as `hint` says?
    fn can(&self, g: &[Self::G], hint: u32) -> bool;
}

/// Geometry words as f64 (exact: integers are at most 2^52).
pub struct GeoF64(pub f64);
impl From<f64> for GeoF64 {
    fn from(x: f64) -> Self {
        GeoF64(x)
    }
}
impl From<u64> for GeoF64 {
    fn from(x: u64) -> Self {
        GeoF64(x as f64)
    }
}

pub fn check_control<E>(c: &Control, m: usize) -> Result<(), CubatureError<E>> {
    if m == 0 || m > MAX_COMPONENTS {
        return Err(CubatureError::Invalid("the number of components must be 1..=2^26"));
    }
    if c.norm == Norm::Complex && m % 2 == 1 {
        return Err(CubatureError::Invalid("complex numbers need an even number of components"));
    }
    if !(c.abs_tol >= 0.0 && c.rel_tol >= 0.0 && c.abs_tol.is_finite() && c.rel_tol.is_finite()) {
        return Err(CubatureError::Invalid("tolerances must be finite and nonnegative"));
    }
    if !c.guard.is_none_or(|g| g >= 4.0) {
        return Err(CubatureError::Invalid("guard must be at least 4 (infinity: off)"));
    }
    Ok(())
}

/// Largest number of regions within `max_bytes`, at least 1: geometry, values, hint, heap entry.
pub fn max_regions(c: &Control, geom_len: usize, m: usize) -> usize {
    (c.max_bytes / (8 * geom_len + 24 * m + 4 + 16)).max(1)
}

pub fn zeroed<T: Copy + Default, E>(n: usize) -> Result<Vec<T>, CubatureError<E>> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| CubatureError::OutOfMemory)?;
    v.resize(n, T::default());
    Ok(v)
}

/// The integrand with its buffers.
pub struct Integrand<'a, F> {
    pub f: F,
    pub cancel: &'a dyn Fn() -> bool,
    pub n: usize,
    pub m: usize,
    x: Vec<f64>,
    y: Vec<f64>,
    pub block: usize,
}

impl<'a, F, E> Integrand<'a, F>
where
    F: FnMut(&[f64], &mut [f64]) -> Result<(), E>,
{
    pub fn new(f: F, cancel: &'a dyn Fn() -> bool, n: usize, m: usize, points: u64) -> Result<Self, CubatureError<E>> {
        let block = MAX_BATCH.min((1usize << 20) / m).max(1).min(points.min(1 << 32) as usize).max(1);
        Ok(Integrand { f, cancel, n, m, x: zeroed(block * n)?, y: zeroed(block * m)?, block })
    }

    /// Evaluate at points `from..to` (at most `block`): `place(i, x)` writes point i, `take(i, x, y)` gets the values.
    pub fn run(
        &mut self,
        from: usize,
        to: usize,
        mut place: impl FnMut(usize, &mut [f64]),
        mut take: impl FnMut(usize, &[f64]) -> Result<(), CubatureError<E>>,
    ) -> Result<(), CubatureError<E>> {
        if (self.cancel)() {
            return Err(CubatureError::Cancelled);
        }
        let k = to - from;
        let (x, y) = (&mut self.x[..k * self.n], &mut self.y[..k * self.m]);
        for (i, p) in x.chunks_exact_mut(self.n).enumerate() {
            place(from + i, p);
        }
        if x.iter().any(|v| !v.is_finite()) {
            return Err(CubatureError::Overflow);
        }
        y.fill(f64::NAN);
        (self.f)(x, y).map_err(CubatureError::Integrand)?;
        for (i, (p, v)) in x.chunks_exact(self.n).zip(y.chunks_exact(self.m)).enumerate() {
            if let Some(component) = v.iter().position(|t| !t.is_finite()) {
                return Err(CubatureError::NotFinite { point: p.to_vec(), component });
            }
            take(from + i, v)?;
        }
        Ok(())
    }
}

/// Running total in double-double, so that adding and removing regions does not drift.
#[derive(Clone, Copy, Default)]
struct Total(f64, f64);
impl Total {
    fn add(&mut self, x: f64) {
        let (s, e) = two_sum(self.0, x);
        let (s, e) = two_sum(s, e + self.1);
        *self = Total(s, e);
    }
}

struct Entry(f64, u32);
impl PartialEq for Entry {
    fn eq(&self, o: &Self) -> bool {
        self.cmp(o) == Ordering::Equal
    }
}
impl Eq for Entry {}
impl PartialOrd for Entry {
    fn partial_cmp(&self, o: &Self) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}
impl Ord for Entry {
    fn cmp(&self, o: &Self) -> Ordering {
        self.0.total_cmp(&o.0).then(o.1.cmp(&self.1))
    }
}

fn norm_of(kind: Norm, v: impl Iterator<Item = f64> + Clone) -> f64 {
    match kind {
        Norm::L1 => v.map(f64::abs).sum(),
        Norm::Max | Norm::Individual | Norm::Complex => v.map(f64::abs).fold(0.0, f64::max),
        Norm::L2 => {
            let big = v.clone().map(f64::abs).fold(0.0, f64::max);
            if big == 0.0 || !big.is_finite() {
                return big;
            }
            big * v.map(|x| (x / big) * (x / big)).sum::<f64>().sqrt()
        }
    }
}

struct Store<G> {
    glen: usize,
    m: usize,
    geom: Vec<G>,
    /// est, err, rho of each region: 3m values.
    val: Vec<f64>,
    hint: Vec<u32>,
}

impl<G: Copy + Default> Store<G> {
    fn grow(&mut self) -> bool {
        if self.hint.len() >= u32::MAX as usize - 1
            || self.geom.try_reserve(self.glen).is_err()
            || self.val.try_reserve(3 * self.m).is_err()
            || self.hint.try_reserve(1).is_err()
        {
            return false;
        }
        self.geom.resize(self.geom.len() + self.glen, G::default());
        self.val.resize(self.val.len() + 3 * self.m, 0.0);
        self.hint.push(NO_SPLIT);
        true
    }
    fn err(&self, i: usize) -> &[f64] {
        &self.val[(3 * i + 1) * self.m..(3 * i + 2) * self.m]
    }
}

/// The absolute value of a number, or of a complex one given by its two parts (at most the largest f64).
fn size(v: &[f64]) -> f64 {
    match v {
        [x] => x.abs(),
        [x, y] => x.hypot(*y).min(f64::MAX),
        _ => f64::NAN,
    }
}

struct Goal<'c> {
    c: &'c Control,
    m: usize,
}

impl Goal<'_> {
    /// Components that are measured together: the two parts of a complex number, or one.  0: all of them, by a norm.
    fn together(&self) -> usize {
        match self.c.norm {
            Norm::Individual => 1,
            Norm::Complex => 2,
            _ => 0,
        }
    }
    fn tol(&self, size: f64) -> f64 {
        self.c.abs_tol.max(self.c.rel_tol * size)
    }
    /// Is the goal met, or out of reach?  `frozen` is the error in regions that cannot be divided.
    fn test(&self, est: &[f64], err: &[f64], rho: &[f64], frozen: &[f64]) -> Option<Status> {
        // out of reach: the error is below rho, or what is frozen misses the tolerance and is most of the error
        let reach = |e: f64, r: f64, z: f64, tol: f64| (e <= r, e <= r || (z + r > tol && e <= r + 2.0 * z));
        let (mut ok, mut round, mut stuck) = (true, true, true);
        let k = self.together();
        if k > 0 {
            for ((est, err), (rho, frozen)) in est.chunks_exact(k).zip(err.chunks_exact(k)).zip(rho.chunks_exact(k).zip(frozen.chunks_exact(k))) {
                let (err, rho) = (size(err), size(rho));
                let e = err + rho;
                let tol = self.tol(size(est));
                if !e.is_finite() {
                    return None;
                }
                if e > tol {
                    ok = false;
                    let (a, b) = reach(err, rho, size(frozen), tol);
                    round &= a;
                    stuck &= b;
                }
            }
        } else {
            // scaled so that no norm can overflow
            let s = self.scale(est, err);
            let of = |v: &[f64]| norm_of(self.c.norm, v.iter().map(|x| x * s));
            let e = norm_of(self.c.norm, err.iter().zip(rho).map(|(a, b)| a * s + b * s));
            let tol = (self.c.abs_tol * s).max(self.c.rel_tol * of(est));
            ok = e <= tol;
            (round, stuck) = reach(of(err), of(rho), of(frozen), tol);
        }
        match (ok, round, stuck) {
            (true, ..) => Some(Status::Converged),
            (_, true, _) => Some(Status::RoundoffLimit),
            (_, _, true) => Some(Status::Exhausted),
            _ => None,
        }
    }
    /// A power of two that keeps norms finite: MAX_COMPONENTS = 2^26 values below 2^1024.
    fn scale(&self, est: &[f64], err: &[f64]) -> f64 {
        if est.iter().chain(err).any(|x| x.abs() > 1e290) { 1.0 / (1u64 << 30) as f64 } else { 1.0 }
    }
    /// Scale of each component in the choice of regions and directions: 1/tolerance, 0 when it is met; with a
    /// norm the same for all.
    fn weights(&self, est: &[f64], err: &[f64], rho: &[f64], w: &mut [f64]) {
        let k = self.together();
        if k == 0 {
            w.fill(self.scale(est, err));
            return;
        }
        if self.m == k {
            return;
        }
        for ((w, est), (err, rho)) in w.chunks_exact_mut(k).zip(est.chunks_exact(k)).zip(err.chunks_exact(k).zip(rho.chunks_exact(k))) {
            let (err, rho) = (size(err), size(rho));
            let mut t = self.tol(size(est));
            if err + rho <= t || err <= rho {
                w.fill(0.0);
                continue;
            }
            if t == 0.0 {
                t = err;
            }
            w.fill((1.0 / t).min(1e300));
        }
    }
    fn priority(&self, err: &[f64], w: &[f64]) -> f64 {
        let k = self.together();
        if k > 0 {
            err.chunks_exact(k).zip(w.chunks_exact(k)).map(|(e, w)| size(e) * w[0]).fold(0.0, f64::max)
        } else {
            norm_of(self.c.norm, err.iter().zip(w).map(|(e, w)| e * w))
        }
    }
}

pub fn zero_outcome(m: usize, keep: bool) -> Outcome {
    Outcome {
        estimate: vec![0.0; m],
        error: vec![0.0; m],
        roundoff: vec![0.0; m],
        status: Status::Converged,
        evals: 0,
        splits: 0,
        regions: keep.then(Regions::default),
    }
}

/// Integrate over the union of the regions in `start` (`geom_len` words each).
pub fn adapt<E, S: Shape<E>>(shape: &mut S, start: Vec<S::G>, m: usize, c: &Control, cancel: &dyn Fn() -> bool) -> Result<Outcome, CubatureError<E>> {
    let glen = shape.geom_len();
    let count = start.len() / glen;
    let points = shape.points();
    let needed = points.saturating_mul(count as u64);
    if needed > c.max_evals {
        return Err(CubatureError::BudgetTooSmall { needed });
    }
    let max_regions = max_regions(c, glen, m);
    if count >= u32::MAX as usize || count > max_regions {
        return Err(CubatureError::OutOfMemory);
    }
    let goal = Goal { c, m };
    // One bisection divides the error estimate of a smooth function by up to 2^(low degree + 2).
    // An eighth of that is the default guard, but at least 16.
    let usual = 2f64.powi((shape.low_degree() - 1).max(4));
    let guard = c.guard.unwrap_or(usual);
    let mut st = Store { glen, m, geom: start, val: zeroed(count * 3 * m)?, hint: zeroed(count)? };
    let mut weight = vec![1.0; m];
    // error estimates of the regions that cannot be divided: they stay to the end
    let mut frozen = vec![0.0; m];
    let freeze = |st: &Store<S::G>, i: usize, frozen: &mut [f64]| {
        if st.hint[i] == NO_SPLIT {
            for (z, e) in frozen.iter_mut().zip(st.err(i)) {
                *z += e;
            }
        }
    };
    let mut evals = 0u64;
    let mut splits = 0u64;
    for i in 0..count {
        eval_at(shape, &mut st, i, &weight)?;
        evals += points;
        freeze(&st, i, &mut frozen);
    }
    let mut tot = vec![Total::default(); 3 * m];
    let mut cur = vec![0.0; 3 * m];
    let fresh = |st: &Store<S::G>, cur: &mut [f64], tot: &mut [Total]| {
        let mut acc = vec![Acc::default(); 3 * m];
        for v in st.val.chunks_exact(3 * m) {
            for (a, x) in acc.iter_mut().zip(v) {
                a.add(*x);
            }
        }
        for ((a, c), t) in acc.iter().zip(cur).zip(tot) {
            *c = a.value();
            *t = Total(*c, 0.0);
        }
    };
    fresh(&st, &mut cur, &mut tot);
    let mut is_fresh = true;
    let mut heap: BinaryHeap<Entry> = BinaryHeap::new();
    let mut since = 0usize;
    let mut rebuild = true;
    let mut old = vec![0.0; 3 * m];
    let mut geo = zeroed::<S::G, E>(3 * glen)?;
    let status = loop {
        if cancel() {
            return Err(CubatureError::Cancelled);
        }
        if !is_fresh {
            for (c, t) in cur.iter_mut().zip(&tot) {
                *c = t.0;
            }
        }
        if cur.iter().any(|x| !x.is_finite()) {
            return Err(CubatureError::Overflow);
        }
        let (est, rest) = cur.split_at(m);
        let (err, rho) = rest.split_at(m);
        if let Some(end) = goal.test(est, err, rho, &frozen) {
            if is_fresh {
                break end;
            }
            fresh(&st, &mut cur, &mut tot);
            is_fresh = true;
            continue;
        }
        if m > goal.together() && goal.together() > 0 && since > 16 + st.hint.len() / 4 {
            rebuild = true;
        }
        if rebuild {
            goal.weights(est, err, rho, &mut weight);
            let mut v = heap.into_vec();
            v.clear();
            if v.try_reserve(st.hint.len()).is_err() {
                break Status::MaxRegions;
            }
            v.extend((0..st.hint.len()).filter(|&i| st.hint[i] != NO_SPLIT).map(|i| Entry(goal.priority(st.err(i), &weight), i as u32)));
            heap = BinaryHeap::from(v);
            rebuild = false;
            since = 0;
        }
        let Some(&Entry(_, i)) = heap.peek() else { break Status::Exhausted };
        let i = i as usize;
        if splits >= c.max_splits || evals.saturating_add(2 * points) > c.max_evals {
            break Status::MaxEvals;
        }
        if st.hint.len() >= max_regions || heap.try_reserve(1).is_err() || !st.grow() {
            break Status::MaxRegions;
        }
        heap.pop();
        let k = st.hint.len() - 1;
        let (g, lr) = geo.split_at_mut(glen);
        let (l, r) = lr.split_at_mut(glen);
        g.copy_from_slice(&st.geom[i * glen..(i + 1) * glen]);
        let dir = st.hint[i];
        shape.split(g, dir, l, r);
        st.geom[i * glen..(i + 1) * glen].copy_from_slice(l);
        st.geom[k * glen..(k + 1) * glen].copy_from_slice(r);
        old.copy_from_slice(&st.val[3 * m * i..3 * m * (i + 1)]);
        for t in [i, k] {
            eval_at(shape, &mut st, t, &weight)?;
            if guard.is_finite() {
                // An estimate that falls much more may have lost sight of something near the new face: cut in the
                // same direction again.
                if 16.0 * usual * goal.priority(st.err(t), &weight) < goal.priority(&old[m..2 * m], &weight)
                    && shape.can(&st.geom[t * glen..(t + 1) * glen], dir)
                {
                    st.hint[t] = dir;
                }
                for (e, o) in st.val[(3 * t + 1) * m..(3 * t + 2) * m].iter_mut().zip(&old[m..2 * m]) {
                    *e = e.max(o / guard);
                }
            }
            freeze(&st, t, &mut frozen);
            if st.hint[t] != NO_SPLIT {
                heap.push(Entry(goal.priority(st.err(t), &weight), t as u32));
            }
        }
        for (j, t) in tot.iter_mut().enumerate() {
            t.add(-old[j]);
            t.add(st.val[3 * m * i + j]);
            t.add(st.val[3 * m * k + j]);
        }
        evals += 2 * points;
        splits += 1;
        since += 1;
        is_fresh = false;
    };
    if !is_fresh {
        fresh(&st, &mut cur, &mut tot);
    }
    if cur.iter().any(|x| !x.is_finite()) {
        return Err(CubatureError::Overflow);
    }
    let regions = if c.keep_regions {
        let take = |k: usize| -> Result<Vec<f64>, CubatureError<E>> {
            let mut out = zeroed(st.hint.len() * m)?;
            for (o, v) in out.chunks_exact_mut(m).zip(st.val.chunks_exact(3 * m)) {
                o.copy_from_slice(&v[k * m..(k + 1) * m]);
            }
            Ok(out)
        };
        let mut geometry = zeroed(st.geom.len())?;
        for (o, &g) in geometry.iter_mut().zip(&st.geom) {
            *o = Into::<GeoF64>::into(g).0;
        }
        Some(Regions {
            count: st.hint.len(),
            geometry,
            estimate: take(0)?,
            error: take(1)?,
        })
    } else {
        None
    };
    Ok(Outcome {
        estimate: cur[..m].to_vec(),
        error: cur[m..2 * m].to_vec(),
        roundoff: cur[2 * m..].to_vec(),
        status,
        evals,
        splits,
        regions,
    })
}

fn eval_at<E, S: Shape<E>>(shape: &mut S, st: &mut Store<S::G>, i: usize, weight: &[f64]) -> Result<(), CubatureError<E>> {
    let m = st.m;
    let (est, rest) = st.val[3 * m * i..3 * m * (i + 1)].split_at_mut(m);
    let (err, rho) = rest.split_at_mut(m);
    st.hint[i] = shape.eval(&st.geom[i * st.glen..(i + 1) * st.glen], weight, Cell { est, err, rho })?;
    Ok(())
}
