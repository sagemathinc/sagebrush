//! Generating-set / mesh adaptive pattern search with bounds and linear constraints.
//! Kolda, Lewis, Torczon (SIAM Review 45, 2003): Algorithms 3.2 and 8.2, section 8.2.8.
//! Poll basis from a dense sequence: Audet, Le Digabel, Tribes (GERAD G-2014-16), section 3.4.

use std::cell::Cell;

use crate::eval::{nonnegative, positive, sticky, Common, Error, Ev, Kind, NoiseLevel, Outcome, Problem, Status, Stop};
use crate::la::{dist, dot, norm, Basis};

/// The poll directions away from constraints.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Directions {
    /// Always +e_1, -e_1, ..., +e_n, -e_n (compass search).
    Coordinate,
    /// The columns of I - 2 v v^T, and their negatives, rounded to the mesh; v runs through a
    /// Halton sequence mapped to the sphere.
    Halton,
}

/// A x <= b.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct LinearConstraints {
    pub a: Vec<Vec<f64>>,
    pub b: Vec<f64>,
}

/// Options of [`pattern_search`].
#[derive(Debug, Clone, PartialEq)]
pub struct PatternOptions {
    pub common: Common,
    pub directions: Directions,
    /// First poll step (scaled variables).
    pub step: f64,
    /// Converged when the poll step falls below this.
    pub step_tol: f64,
    /// Largest poll step.
    pub max_step: f64,
    /// If positive: also converged when a poll fails and all its values are finite and within f_tol.
    pub f_tol: f64,
    /// Accept a step of length t only if f falls by more than forcing * t^2.
    pub forcing: f64,
    /// Take the first improving point (true) or the best of the whole poll (false).
    pub opportunistic: bool,
    /// Poll first in the directions closest to the last successful one.
    pub success_first: bool,
}

impl Default for PatternOptions {
    fn default() -> Self {
        PatternOptions {
            common: Common::default(),
            directions: Directions::Halton,
            step: 1.0,
            step_tol: 1e-6,
            max_step: 1e6,
            f_tol: 0.0,
            forcing: 0.0,
            opportunistic: true,
            success_first: true,
        }
    }
}

/// The result of [`pattern_search`].
#[derive(Debug, Clone, PartialEq)]
pub struct PatternOutcome {
    pub outcome: Outcome,
    /// The centre of the last complete poll that failed (empty if there was none).
    pub center: Vec<f64>,
    /// f at the centre.
    pub center_f: f64,
    /// The points of that poll.
    pub poll: Vec<Vec<f64>>,
    /// Its step (scaled variables).
    pub poll_step: f64,
    /// The directions of that poll contain all generators of the cone of the nearby constraints, and each of
    /// them was tried at the full step.  False if they were too many to list or if rounding blocked one;
    /// then the status is not `Converged`.  True if no poll failed.
    pub conforming: bool,
}

struct Rows {
    /// Unit rows and right-hand sides over the scaled free variables.
    a: Vec<Vec<f64>>,
    b: Vec<f64>,
}

impl Rows {
    fn slack(&self, i: usize, u: &[f64]) -> (f64, f64) {
        let s = self.b[i] - dot(&self.a[i], u);
        let size: f64 = self.a[i].iter().zip(u).map(|(x, y)| (x * y).abs()).sum::<f64>() + self.b[i].abs();
        (s, 8.0 * (u.len() + 1) as f64 * f64::EPSILON * size)
    }

    fn feasible(&self, u: &[f64]) -> bool {
        (0..self.a.len()).all(|i| {
            let (s, tol) = self.slack(i, u);
            // Near the end of the range of a double the tolerance itself can overflow.
            s >= -tol && tol.is_finite()
        })
    }

    /// Take the rounding errors out of y.  A step along an edge should keep the slack of the rows of that edge, but
    /// the direction and the sum x + t d are rounded: the slack drifts below 0, or a row that is met exactly
    /// (tolerance 0 at the origin) is missed by 1e-17.  The rows and bounds that are broken are met again by the
    /// shortest correction.  False if that needs more than step / 1000 or if a row stays broken.
    fn settle(&self, y: &mut [f64], lo: &[f64], hi: &[f64], step: f64) -> bool {
        let n = y.len();
        let mut broken: Vec<usize> = Vec::new(); // rows, then the 2n bounds
        let m = self.a.len();
        for _ in 0..6 {
            let before = broken.len();
            for i in 0..m {
                let (s, tol) = self.slack(i, y);
                // A quarter: the next steps must not start at the end of the tolerance.
                if s < -0.25 * tol && !broken.contains(&i) {
                    broken.push(i);
                }
            }
            for i in 0..n {
                for (k, out) in [(m + 2 * i, y[i] > hi[i]), (m + 2 * i + 1, y[i] < lo[i])] {
                    if out && !broken.contains(&k) {
                        broken.push(k);
                    }
                }
            }
            if broken.is_empty() {
                return true;
            }
            if broken.len() == before && self.feasible(y) && (0..n).all(|i| lo[i] <= y[i] && y[i] <= hi[i]) {
                return true;
            }
            // v_k . c = slack_k for the independent ones among the broken rows, c in their span.
            let mut basis = Basis::new();
            let mut z: Vec<f64> = Vec::new();
            for &k in &broken {
                let (row, s) = if k < m {
                    (self.a[k].clone(), self.slack(k, y).0)
                } else {
                    let (i, up) = ((k - m) / 2, (k - m) % 2 == 0);
                    let mut e = vec![0.0; n];
                    e[i] = if up { 1.0 } else { -1.0 };
                    (e, if up { hi[i] - y[i] } else { y[i] - lo[i] })
                };
                if basis.push(&row, 1e-10) {
                    let r = &basis.r[z.len()];
                    let t = (s - dot(&r[..z.len()], &z)) / r[z.len()];
                    z.push(t);
                }
            }
            if !(norm(&z) <= 1e-3 * step) {
                return false;
            }
            for (t, q) in z.iter().zip(&basis.q) {
                for (a, b) in y.iter_mut().zip(q) {
                    *a += t * b;
                }
            }
            for i in 0..n {
                y[i] = y[i].max(lo[i]).min(hi[i]);
            }
        }
        self.feasible(y)
    }

    /// Points for the noise samples that keep the rows: the line of `Ev::noise_line` if it does, else seven points at spacing h
    /// along a direction into the cone of the rows and bounds within 6 h; if there is none, the same with half the spacing, and so on.
    /// Empty if nothing fits.
    fn noise_points(&self, ev: &Ev<'_>, u: &[f64], h: f64) -> Result<Vec<Vec<f64>>, Stop> {
        let n = u.len();
        let mut h = h;
        for _ in 0..20 {
            let line = ev.noise_line(u, h);
            if line.iter().all(|w| self.feasible(w)) {
                return Ok(line);
            }
            for d in inward(&self.near(ev, u, 6.0 * h), n, ev.cancel)? {
                let point = |k: i32| {
                    let mut w: Vec<f64> = u.iter().zip(&d).map(|(a, b)| a + f64::from(k) * h * b).collect();
                    (k == 0 || self.settle(&mut w, &ev.lo, &ev.hi, h)).then_some(w)
                };
                if let Some(line) = (0..7).map(point).collect::<Option<Vec<_>>>() {
                    return Ok(line);
                }
            }
            h *= 0.5;
        }
        Ok(Vec::new())
    }

    /// The unit normals of the bounds and rows within `reach` of u.
    fn near(&self, ev: &Ev<'_>, u: &[f64], reach: f64) -> Vec<Vec<f64>> {
        let mut near: Vec<Vec<f64>> = Vec::new();
        for i in 0..u.len() {
            for (bound, s) in [(ev.hi[i], 1.0), (ev.lo[i], -1.0)] {
                if (bound - u[i]).abs() <= reach {
                    let mut e = vec![0.0; u.len()];
                    e[i] = s;
                    near.push(e);
                }
            }
        }
        for (i, a) in self.a.iter().enumerate() {
            if self.room(i, u) <= reach {
                near.push(a.clone());
            }
        }
        near
    }

    /// The slack of row i at u.  A row that is met to its tolerance has slack 0.  Otherwise steps cut to 1e-16 would succeed
    /// for ever, each by one unit in the last place of f, and the step would never be halved.
    fn room(&self, i: usize, u: &[f64]) -> f64 {
        let (s, tol) = self.slack(i, u);
        if s <= tol { 0.0 } else { s }
    }
}

/// Unit directions that break none of the near constraints: the sum of the generators of their cone, then the generators.
fn inward(near: &[Vec<f64>], n: usize, cancel: &dyn Fn() -> bool) -> Result<Vec<Vec<f64>>, Stop> {
    let Some(dirs) = cone(near, n, cancel)? else { return Ok(Vec::new()) };
    let mut out: Vec<Vec<f64>> = dirs.into_iter().filter(|d| d.1).map(|d| d.0).collect();
    let sum: Vec<f64> = (0..n).map(|i| out.iter().map(|d| d[i]).sum()).collect();
    let len = norm(&sum);
    // Opposite generators cancel; what is left of them is rounding.
    if len > 1e-6 {
        out.insert(0, sum.iter().map(|v| v / len).collect());
    }
    Ok(out)
}

/// Minimise by pattern search.  Points where f is not finite are treated as infeasible.
pub fn pattern_search(
    f: &mut dyn FnMut(&[f64]) -> f64,
    problem: &Problem<'_>,
    linear: &LinearConstraints,
    options: &PatternOptions,
    cancel: &dyn Fn() -> bool,
) -> Result<PatternOutcome, Error> {
    let o = options;
    if !positive(o.step) {
        return Err(Error::BadOption("step"));
    }
    if !positive(o.step_tol) {
        return Err(Error::BadOption("step_tol"));
    }
    if !(positive(o.max_step) && o.max_step >= o.step) {
        return Err(Error::BadOption("max_step"));
    }
    if !nonnegative(o.f_tol) {
        return Err(Error::BadOption("f_tol"));
    }
    if !nonnegative(o.forcing) {
        return Err(Error::BadOption("forcing"));
    }
    let nx = problem.x0.len();
    if linear.a.len() != linear.b.len() || linear.a.iter().any(|r| r.len() != nx) {
        return Err(Error::Dimension);
    }
    if linear.a.iter().flatten().chain(&linear.b).any(|v| !v.is_finite()) {
        return Err(Error::BadOption("linear constraints"));
    }
    let hit = Cell::new(false);
    let cancel = &sticky(cancel, &hit);
    let mut raw = |x: &[f64], out: &mut [f64]| out[0] = f(x);
    let mut ev = Ev::new(&mut raw, cancel, Kind::Scalar, 1, problem, &o.common)?;
    let mut x = ev.start.clone();
    let n = x.len();
    let full = ev.real_point(&x);
    let mut rows = Rows { a: Vec::new(), b: Vec::new() };
    for (r, &bi) in linear.a.iter().zip(&linear.b) {
        let mut a = vec![0.0; n];
        let mut fixed: Vec<f64> = r.iter().zip(&full).map(|(p, q)| p * q).collect();
        for (k, (&i, s)) in ev.free().iter().zip(ev.scale()).enumerate() {
            a[k] = r[i] * s;
            fixed[i] = 0.0;
        }
        let rest = bi - fixed.iter().sum::<f64>();
        let len = norm(&a);
        if !len.is_finite() || !rest.is_finite() {
            return Err(Error::BadOption("linear constraints"));
        }
        if len == 0.0 {
            let size: f64 = fixed.iter().map(|v| v.abs()).sum::<f64>() + bi.abs();
            if rest < -8.0 * (nx + 1) as f64 * f64::EPSILON * size {
                return Err(Error::StartInfeasible);
            }
            continue;
        }
        for v in a.iter_mut() {
            *v /= len;
        }
        // The distance of the plane from 0 can be too large for a double.  At +infinity every point meets the row; at
        // -infinity none does, and `feasible` refuses the start because the tolerance is infinite.
        rows.a.push(a);
        rows.b.push((rest / len).min(f64::MAX));
    }
    if !rows.feasible(&x) {
        return Err(Error::StartInfeasible);
    }
    if let (NoiseLevel::Estimate(h), false, true) = (o.common.noise.level, rows.a.is_empty(), n > 0) {
        // Cancelled here, the start has no value yet.
        ev.samples = Some(rows.noise_points(&ev, &x, h).map_err(|_| Error::Cancelled)?);
    }
    let mut res = Poll { center: Vec::new(), f: f64::NAN, points: Vec::new(), step: 0.0, conforming: true };
    let status = match ev.begin(&mut x)? {
        Err(s) => s,
        Ok(_) if n == 0 => Status::Converged,
        Ok(f0) => run(&mut ev, o, &rows, x, f0, &mut res).unwrap_or_else(|s| s),
    };
    let center = if res.center.is_empty() { Vec::new() } else { ev.real_point(&res.center) };
    let poll = res.points.iter().map(|p| ev.real_point(p)).collect();
    Ok(PatternOutcome {
        outcome: ev.finish(status),
        center,
        center_f: res.f,
        poll,
        poll_step: res.step,
        conforming: res.conforming,
    })
}

/// Largest a.d / |d| that counts as 0 for a direction d along a constraint a.
const TANGENT: f64 = 1e-12;
/// Components of a generator below this are rounding errors of 0.  A row with b = 0 would stay broken by them for ever: its
/// tolerance is as small as they are.
const ROUND: f64 = 1e-15;
/// Unit generators this close to each other are one edge, found from two choices of rows.
const SAME: f64 = 1e-13;

struct Poll {
    center: Vec<f64>,
    f: f64,
    points: Vec<Vec<f64>>,
    step: f64,
    conforming: bool,
}

fn run(ev: &mut Ev<'_>, o: &PatternOptions, rows: &Rows, mut x: Vec<f64>, mut fx: f64, res: &mut Poll) -> Result<Status, Stop> {
    let n = x.len();
    let bases = primes(n);
    let mut index = 0u64;
    let mut level: i32 = 0;
    let mut last: Option<Vec<f64>> = None;
    let mut step = o.step;
    loop {
        ev.next_iter()?;
        ev.radius = step;
        let near = rows.near(ev, &x, step);
        let slack: Vec<f64> = (0..rows.a.len()).map(|i| rows.room(i, &x)).collect();
        // A direction, and whether it is a generator of the cone of the near constraints.  A generator breaks no
        // near constraint, and the others are farther away than the step: only rounding can block it.
        let mut dirs: Vec<(Vec<f64>, bool)> = Vec::new();
        let mut complete = true;
        if !near.is_empty() {
            match cone(&near, n, ev.cancel)? {
                Some(d) => dirs = d,
                None => complete = false,
            }
        }
        if o.directions == Directions::Halton {
            dirs.extend(householder(&bases, &mut index, n, level).into_iter().map(|d| (d, false)));
        } else if near.is_empty() || !complete {
            for i in 0..n {
                for s in [1.0, -1.0] {
                    let mut e = vec![0.0; n];
                    e[i] = s;
                    dirs.push((e, false));
                }
            }
        }
        if let (true, Some(l)) = (o.success_first, &last) {
            let mut keyed: Vec<(f64, (Vec<f64>, bool))> = dirs.into_iter().map(|d| (dot(&d.0, l) / norm(&d.0), d)).collect();
            keyed.sort_by(|a, b| b.0.total_cmp(&a.0));
            dirs = keyed.into_iter().map(|k| k.1).collect();
        }
        let mut found: Option<(Vec<f64>, f64, Vec<f64>, bool)> = None;
        let mut points = Vec::new();
        let mut values = vec![fx];
        let mut lost = false;
        for (d, generator) in dirs {
            if (ev.cancel)() {
                return Err(Status::Cancelled);
            }
            let len = norm(&d);
            let mut t = step;
            // Components up to TANGENT are rounding errors of 0: such a step is not cut but corrected below.
            for i in 0..n {
                if d[i] > TANGENT * len {
                    t = t.min((ev.hi[i] - x[i]) / d[i]);
                } else if d[i] < -TANGENT * len {
                    t = t.min((ev.lo[i] - x[i]) / d[i]);
                }
            }
            for (a, s) in rows.a.iter().zip(&slack) {
                let g = dot(a, &d);
                if g > TANGENT * len {
                    t = t.min(s / g);
                }
            }
            lost |= generator && !(t > 0.999 * step);
            if !(t > 0.0) {
                continue;
            }
            let mut y: Vec<f64> = x.iter().zip(&d).map(|(a, b)| a + t * b).collect();
            for i in 0..n {
                // A step cut at a bound lands exactly on it.
                if d[i] > 0.0 && t >= (ev.hi[i] - x[i]) / d[i] {
                    y[i] = ev.hi[i];
                } else if d[i] < 0.0 && t >= (ev.lo[i] - x[i]) / d[i] {
                    y[i] = ev.lo[i];
                }
            }
            if !rows.settle(&mut y, &ev.lo, &ev.hi, t * len) {
                lost |= generator;
                continue;
            }
            if y == x {
                // An uncut step that rounds to nothing says nothing about f.
                lost |= t == step;
                continue;
            }
            let fy = ev.at(&mut y)?;
            values.push(fy);
            let need = o.forcing * (t * len) * (t * len);
            if fy < fx - need && found.as_ref().is_none_or(|b| fy < b.1) {
                found = Some((y.clone(), fy, d, t == step));
                if o.opportunistic {
                    break;
                }
            }
            points.push(y);
        }
        if let Some((y, fy, d, whole)) = found {
            x = y;
            fx = fy;
            last = Some(d);
            // The step grows only when it was not cut at a bound or constraint.
            if whole && step * 2.0 <= o.max_step {
                step *= 2.0;
                level -= 1;
            }
            continue;
        }
        // Not one finite value around x: nothing is known about f there.
        let blind = values.len() > 1 && values[1..].iter().all(|v| v.is_infinite());
        *res = Poll { center: x.clone(), f: fx, points, step, conforming: complete && !lost };
        if ev.is_noise(&values) {
            return Ok(Status::NoiseLevel);
        }
        let flat = o.f_tol > 0.0 && values.len() > 1 && values.iter().all(|v| (v - fx).abs() <= o.f_tol);
        if step * 0.5 < o.step_tol || flat {
            return Ok(if res.conforming && !blind { Status::Converged } else { Status::Stalled });
        }
        step *= 0.5;
        level += 1;
    }
}

fn primes(n: usize) -> Vec<u64> {
    let mut p: Vec<u64> = Vec::with_capacity(n);
    let mut c = 2u64;
    while p.len() < n {
        if p.iter().take_while(|q| **q * **q <= c).all(|q| c % q != 0) {
            p.push(c);
        }
        c += 1;
    }
    p
}

/// The radical inverse of k in base b.
fn halton(mut k: u64, b: u64) -> f64 {
    let mut r = 0.0;
    let mut w = 1.0 / b as f64;
    while k > 0 {
        r += w * (k % b) as f64;
        k /= b;
        w /= b as f64;
    }
    r
}

/// Columns of the rounded Householder matrix and their negatives.  With R = 2^bits, bits >= 4 + log2 n,
/// the rounding error matrix has Frobenius norm <= 1/32, so the columns stay independent.
fn householder(bases: &[u64], index: &mut u64, n: usize, level: i32) -> Vec<Vec<f64>> {
    let mut v;
    loop {
        *index += 1;
        v = bases.iter().map(|&b| 2.0 * halton(*index, b) - 1.0).collect::<Vec<f64>>();
        let len = norm(&v);
        if len > 1e-3 {
            for a in v.iter_mut() {
                *a /= len;
            }
            break;
        }
    }
    let log = usize::BITS - (n - 1).leading_zeros();
    let bits = (4 + log as i32 + level.max(0)).min(40);
    let r = 2.0f64.powi(bits);
    let mut out = Vec::with_capacity(2 * n);
    for j in 0..n {
        let c: Vec<f64> =
            (0..n).map(|i| ((if i == j { 1.0 } else { 0.0 } - 2.0 * v[i] * v[j]) * r).round() / r).collect();
        let m = c.iter().map(|a| -a).collect();
        out.push(c);
        out.push(m);
    }
    out
}

/// More candidate edges than this are not listed.
const MOST_EDGES: f64 = 2000.0;

/// Number of ways to choose rank - 1 of m rows.  It grows with m and with the rank.
fn choices(m: usize, rank: usize) -> f64 {
    (0..rank.saturating_sub(1)).fold(1.0, |c, i| c * (m - i) as f64 / (i + 1) as f64)
}

/// An orthonormal basis that is built up from rows, telling dependent ones from independent ones; it says so if rounding hides the answer.
struct Independent {
    basis: Basis,
    /// Bound for the rounding error of a remainder of unit rows: 64 n eps, divided by the least pivot so far.
    doubt: f64,
}

impl Independent {
    fn new(n: usize) -> Independent {
        Independent { basis: Basis::new(), doubt: (64 * n) as f64 * f64::EPSILON }
    }

    /// Some(true): the unit row is independent and was added.  Some(false): dependent.  None: that cannot be told.
    fn add(&mut self, row: &[f64]) -> Option<bool> {
        let unit = (64 * row.len()) as f64 * f64::EPSILON;
        let pivot = norm(&self.basis.split(row).0);
        if pivot <= unit {
            return Some(false);
        }
        if pivot <= self.doubt || !self.basis.push(row, 0.0) {
            return None;
        }
        self.doubt = self.doubt.max(unit / pivot);
        Some(true)
    }
}

type Cone = Option<Vec<(Vec<f64>, bool)>>;

/// Unit generators of {w : v.w <= 0 for all v in near} (marked true), and the opposites of those that are not
/// in it (marked false).  None if there are too many candidate edges, or if rounding hides which ones are edges.
fn cone(near: &[Vec<f64>], n: usize, cancel: &dyn Fn() -> bool) -> Result<Cone, Stop> {
    let mut v: Vec<&Vec<f64>> = Vec::new();
    let mut span = Independent::new(n);
    for a in near {
        if cancel() {
            return Err(Status::Cancelled);
        }
        if v.iter().any(|b| a == *b || dot(a, b) > 1.0 - 1e-14) {
            continue;
        }
        v.push(a);
        if span.basis.q.len() < n && span.add(a).is_none() {
            return Ok(None);
        }
        // More rows can only add choices, so the rest need not be read.
        if choices(v.len(), span.basis.q.len()) > MOST_EDGES {
            return Ok(None);
        }
    }
    let span = span.basis;
    let rank = span.q.len();
    let mut out: Vec<(Vec<f64>, bool)> = Vec::new();
    // The orthogonal complement, completed with coordinate vectors.
    let mut all = Basis { q: span.q.clone(), r: span.r.clone() };
    for i in 0..n {
        if all.q.len() == n {
            break;
        }
        if cancel() {
            return Err(Status::Cancelled);
        }
        let mut e = vec![0.0; n];
        e[i] = 1.0;
        if all.push(&e, 1e-6) {
            let q: Vec<f64> = all.q[all.q.len() - 1].iter().map(|a| if a.abs() <= ROUND { 0.0 } else { *a }).collect();
            out.push((q.clone(), true));
            out.push((q.iter().map(|a| -a).collect(), true));
        }
    }
    let mut add = |w: Vec<f64>, generator: bool| {
        let l = norm(&w);
        if l > 0.0 {
            let u: Vec<f64> = w.iter().map(|a| if a.abs() <= ROUND * l { 0.0 } else { a / l }).collect();
            // Only the same generator found twice (dependent rows) is left out: another direction that is close to it, such as the
            // opposite of an edge, is no substitute.  An opposite is an extra and gives way to anything close.
            let twin = |b: &(Vec<f64>, bool)| if generator { b.1 && dist(&u, &b.0) <= SAME } else { dot(&u, &b.0) > 1.0 - 1e-12 };
            if !out.iter().any(twin) {
                out.push((u, generator));
            }
        }
    };
    if v.len() == rank {
        // Independent normals V = Q R: the columns of -V (V^T V)^-1 = -Q R^-T generate the cone, their opposites are added.
        for j in 0..rank {
            if cancel() {
                return Err(Status::Cancelled);
            }
            let mut z = vec![0.0; rank];
            for k in j..rank {
                let r = &span.r[k];
                z[k] = (if k == j { 1.0 } else { 0.0 } - dot(&r[..k], &z[..k])) / r[k];
            }
            let mut w = vec![0.0; n];
            for (t, q) in z.iter().zip(&span.q) {
                for (a, b) in w.iter_mut().zip(q) {
                    *a += t * b;
                }
            }
            add(w.iter().map(|a| -a).collect(), true);
            add(w, false);
        }
        return Ok(Some(out));
    }
    // Dependent normals: every edge is orthogonal to rank - 1 independent normals.
    let k = rank - 1;
    let mut pick: Vec<usize> = (0..k).collect();
    loop {
        if cancel() {
            return Err(Status::Cancelled);
        }
        let mut b = Independent::new(n);
        let mut whole = true;
        for &i in &pick {
            match b.add(v[i]) {
                Some(true) => {}
                Some(false) => {
                    whole = false;
                    break;
                }
                None => return Ok(None),
            }
        }
        if whole {
            // The direction of the span that is orthogonal to the chosen normals, from the row that shows it best.
            let mut best = (Vec::new(), 0.0);
            for a in &v {
                let w = b.basis.split(a).0;
                let l = norm(&w);
                if l > best.1 {
                    best = (w, l);
                }
            }
            let (w, l) = best;
            // The rounding error of the edge on the other rows.
            if l <= b.doubt {
                return Ok(None);
            }
            for s in [1.0, -1.0] {
                let u: Vec<f64> = w.iter().map(|c| s * c / l).collect();
                let top = v.iter().fold(f64::NEG_INFINITY, |m, c| m.max(dot(c, &u)));
                if top <= TANGENT {
                    add(u, true);
                } else if top <= b.doubt {
                    return Ok(None);
                }
            }
        }
        // Next combination.
        let mut i = k;
        loop {
            if i == 0 {
                return Ok(Some(out));
            }
            i -= 1;
            if pick[i] < v.len() - k + i {
                pick[i] += 1;
                for j in i + 1..k {
                    pick[j] = pick[j - 1] + 1;
                }
                break;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// y <= 0, x + 2000 y <= 0 (nearly the same row) and -x <= 0.  The edges are (0, -1) and (2000, -1); (1, 0) breaks the
    /// second row by 5e-4, which is no rounding error.
    #[test]
    fn edges_of_dependent_rows() {
        let l = (1.0 + 4e6f64).sqrt();
        let near = [vec![0.0, 1.0], vec![1.0 / l, 2000.0 / l], vec![-1.0, 0.0]];
        let mut got: Vec<Vec<f64>> = cone(&near, 2, &|| false).unwrap_or(None).unwrap().into_iter().filter(|d| d.1).map(|d| d.0).collect();
        got.sort_by(|a, b| a[0].total_cmp(&b[0]));
        let want = [[0.0, -1.0], [2000.0 / l, -1.0 / l]];
        assert_eq!(got.len(), 2);
        assert!(got.iter().zip(&want).all(|(a, b)| (a[0] - b[0]).abs() < 1e-14 && (a[1] - b[1]).abs() < 1e-14), "{got:?}");
    }

    /// x <= 0, -x + 5e-11 y <= 0, z <= 0, z <= y: the cone 5e-11 y <= x <= 0, z <= y <= 0 has the edges (0, 0, -1), (0, -1, -1) and
    /// (-5e-11, -1, -1).  Only the first two rows, nearly opposite, give the first edge.
    #[test]
    fn an_edge_of_nearly_opposite_rows() {
        let r = 0.5f64.sqrt();
        let near = [vec![1.0, 0.0, 0.0], vec![-1.0, 5e-11, 0.0], vec![0.0, 0.0, 1.0], vec![0.0, -r, r]];
        let got: Vec<Vec<f64>> = cone(&near, 3, &|| false).unwrap_or(None).unwrap().into_iter().filter(|d| d.1).map(|d| d.0).collect();
        for want in [[0.0, 0.0, -1.0], [0.0, -r, -r], [-5e-11 * r, -r, -r]] {
            assert!(got.iter().any(|d| dist(d, &want) < 1e-13), "{want:?} is not in {got:?}");
        }
        assert_eq!(got.len(), 3);
    }

    /// 0.6 x + 0.8 y <= 0, z <= 0 and -z + 3e-11 (0.8 x - 0.6 y) <= 0: the third row is nearly the opposite of the second, but independent.  With
    /// e = (0.8, -0.6, 0) the cone is z <= 0, z >= 3e-11 e.d, so e.d <= 0: its edges are -e, -(0.6, 0.8, 0) and -e - 3e-11 (0, 0, 1).
    #[test]
    fn nearly_opposite_rows_are_independent() {
        let near = [vec![0.6, 0.8, 0.0], vec![0.0, 0.0, 1.0], vec![2.4e-11, -1.8e-11, -1.0]];
        let got: Vec<Vec<f64>> = cone(&near, 3, &|| false).unwrap_or(None).unwrap().into_iter().filter(|d| d.1).map(|d| d.0).collect();
        for want in [[-0.8, 0.6, 0.0], [-0.6, -0.8, 0.0], [-0.8, 0.6, -3e-11]] {
            assert!(got.iter().any(|d| dist(d, &want) < 1e-13), "{want:?} is not in {got:?}");
        }
        assert_eq!(got.len(), 3);
    }

    /// The normals (2, -1, 0), (0, 1, -1) and their sum are all orthogonal to the edge (1, 2, 2), which three pairs of them give with
    /// different roundings: it is listed once.  The other edges are cross products of (-1, 0, -1) with the first two.
    #[test]
    fn the_same_edge_is_listed_once() {
        let near: Vec<Vec<f64>> = [[2.0, -1.0, 0.0], [0.0, 1.0, -1.0], [2.0, 0.0, -1.0], [-1.0, 0.0, -1.0]]
            .iter()
            .map(|r| r.iter().map(|v| v / norm(r)).collect())
            .collect();
        let got: Vec<Vec<f64>> = cone(&near, 3, &|| false).unwrap_or(None).unwrap().into_iter().filter(|d| d.1).map(|d| d.0).collect();
        for want in [[1.0, 2.0, 2.0], [-1.0, -2.0, 1.0], [-1.0, 1.0, 1.0]] {
            let l = norm(&want);
            let want: Vec<f64> = want.iter().map(|v| v / l).collect();
            assert!(got.iter().any(|d| dist(d, &want) < 1e-13), "{want:?} is not in {got:?}");
        }
        assert_eq!(got.len(), 3, "{got:?}");
    }

    /// The rows (1, 0, 0) and (1 - 5e-13, 1e-6, 0) give the edge (0, 0, 1) with an error up to 4e-8, and it breaks the row (-0.6, -0.8, 1e-8) by 1e-8:
    /// it may be an edge or not, so there is no list.
    #[test]
    fn an_edge_hidden_by_rounding() {
        let near = [vec![0.0, 0.0, -1.0], vec![-0.6, -0.8, 1e-8], vec![1.0, 0.0, 0.0], vec![1.0 - 5e-13, 1e-6, 0.0]];
        assert!(cone(&near, 3, &|| false).unwrap_or(None).is_none());
    }

    /// A remainder of 1e-15 is rounding; after a pivot of 1e-8 a remainder of 1e-9 could be: no answer.
    #[test]
    fn independence_is_not_guessed() {
        let mut b = Independent::new(3);
        assert_eq!(b.add(&[1.0, 0.0, 0.0]), Some(true));
        assert_eq!(b.add(&[1.0, 1e-15, 0.0]), Some(false));
        assert_eq!(b.add(&[1.0, 1e-8, 0.0]), Some(true));
        assert_eq!(b.add(&[1.0, 0.0, 1e-9]), None);
        assert_eq!(b.add(&[0.6, 0.0, 0.8]), Some(true));
    }

    #[test]
    fn number_of_choices() {
        assert_eq!((choices(40, 4), choices(20, 4), choices(7, 1), choices(3, 0)), (9880.0, 1140.0, 1.0, 1.0));
    }

    /// One correction meets two rows at an acute angle: x <= 0 and 0.96 x + 0.28 y <= 0 broken at (1, 2) 1e-9 give (0, 0),
    /// the only point near that meets both with equality.
    #[test]
    fn shortest_correction() {
        let rows = Rows { a: vec![vec![1.0, 0.0], vec![0.96, 0.28]], b: vec![0.0; 2] };
        let far = ([f64::NEG_INFINITY; 2], [f64::INFINITY; 2]);
        let mut y = [1e-9, 2e-9];
        assert!(rows.settle(&mut y, &far.0, &far.1, 1.0));
        assert_eq!(y, [0.0, 0.0]);
        // Too far for an error of rounding: refused.
        assert!(!rows.settle(&mut [0.1, 0.2], &far.0, &far.1, 1.0));
    }
}
