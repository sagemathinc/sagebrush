//! Mehrotra's predictor-corrector iteration on the scaled program.

use crate::chol::{addressable, full_room, room, Chol};
use crate::measure::{farkas_checked, measure_checked, ray_checked, scaled, single_row, Measures};
use crate::scaled::{Scaled, NARROW, WIDE};
use crate::{Error, Lp, Options, Solution, Status};

type Cancel<'a> = &'a dyn Fn() -> bool;

/// The regularisation of A D A' (scaled entries of A are about 1).
const REG_Y: f64 = 1e-10;
/// The regularisation of the free columns and of the others.
const REG_FREE: f64 = 1e-8;
const REG_X: f64 = 1e-17;
/// The part of the step to the boundary that is taken.
const TAU: f64 = 0.995;
/// The ways to factor M: whether small pivots are dropped (see `chol::PIVOT_TOL`), the share of its diagonal that is
/// added, and a factor for the regularisation. None is best for all programs. The share is for very degenerate
/// ones: well above the rounding of the factorisation, it keeps the matrix positive definite to the end.
const MODES: [(bool, f64, f64); 4] = [(false, 0.0, 1.0), (true, 0.0, 1.0), (false, 1e-12, 1.0), (true, 1e-12, 1e4)];
/// The most columns kept apart from the factor.
const APART: usize = 200;
/// The most conjugate gradient steps for one linear system, and how many may pass without halving the residual.
const REFINE: usize = 40;
const STALL: usize = 6;
/// The most passes in one polishing step.
const PASSES: usize = 8;
/// The most primal polishing steps in one run.
const POLISHES: usize = 10;
/// The centring target stays above this part of what the gap test allows.
const MU_FLOOR: f64 = 1e-3;
/// The same when only the scaled program's test is open.
const AFTER: usize = 5;
/// Iterations without progress before giving up.
const PATIENCE: usize = 25;

pub fn solve(lp: &Lp, opt: &Options, cancel: Cancel) -> Result<Solution, Error> {
    if let Some(s) = single(lp, cancel)? {
        return Ok(s);
    }
    let ask = || if cancel() { Err(Error::Cancelled) } else { Ok(()) };
    let p = Scaled::new(lp, WIDE);
    let mut s = run(lp, &p, opt, Goal::Solve, cancel)?;
    // (more iterations than allowed in another scaling would be no answer to a limit)
    if s.status == Status::Numerical && s.iterations < opt.max_iter {
        ask()?;
        let q = Scaled::new(lp, NARROW);
        if !q.same(&p) {
            let r = run(lp, &q, opt, Goal::Solve, cancel)?;
            let (iterations, factorisations) = (s.iterations + r.iterations, s.factorisations + r.factorisations);
            if r.status != Status::Numerical || r.measures.worst() < s.measures.worst() {
                s = Solution { factor_entries: s.factor_entries, ..r };
            }
            (s.iterations, s.factorisations) = (iterations, factorisations);
        }
    }
    drop(p);
    if s.status == Status::Numerical {
        // the two auxiliary programs of SPEC.md, both feasible and bounded
        for primal in [true, false] {
            let aux = if primal { elastic(lp) } else { recession(lp) };
            // (run on until the certificate passes, or the optimum is known as well as it can be)
            let tight = Options { eps: 1e-12, ..*opt };
            ask()?;
            let r = match run(&aux, &Scaled::new(&aux, WIDE), &tight, if primal { Goal::Farkas(lp) } else { Goal::Ray(lp) }, cancel) {
                Ok(r) => r,
                Err(Error::TooLarge) => continue,
                Err(e) => return Err(e),
            };
            s.iterations += r.iterations;
            s.factorisations += r.factorisations;
            if matches!(r.status, Status::PrimalInfeasible | Status::DualInfeasible) {
                s.status = r.status;
                s.certificate = r.certificate;
                break;
            }
        }
    }
    Ok(s)
}

/// What a run is for: the program itself, or a certificate for the program given.
#[derive(Clone, Copy)]
enum Goal<'a> {
    Solve,
    Farkas(&'a Lp),
    Ray(&'a Lp),
}

/// y (scaled by a power of two) if it passes as a Farkas vector, or y without the entries that are rounding noise beside its largest ones.
fn farkas_vector(lp: &Lp, y: Vec<f64>) -> Option<Vec<f64>> {
    let mut y = scaled(&y);
    let c = farkas_checked(lp, &y);
    if c.passes {
        return Some(y);
    }
    if !(c.value > 0.0 && c.residual <= 1e-4 * c.value) {
        return None;
    }
    let mut big = vec![0.0f64; lp.m];
    lp.row.iter().zip(&lp.val).for_each(|(&i, v)| big[i] = big[i].max(v.abs()));
    let top = y.iter().zip(&big).fold(0.0f64, |t, (y, b)| t.max(y.abs() * b));
    for noise in [1e-14, 1e-12, 1e-10, 1e-8] {
        y.iter_mut().zip(&big).for_each(|(y, b)| if y.abs() * b <= noise * top { *y = 0.0 });
        let t = scaled(&y);
        if farkas_checked(lp, &t).passes {
            return Some(t);
        }
    }
    None
}

/// d (scaled by a power of two) if it passes as a ray, or d without the entries that are rounding noise beside its largest ones.
fn ray_vector(lp: &Lp, d: Vec<f64>) -> Option<Vec<f64>> {
    let mut d = scaled(&d);
    let c = ray_checked(lp, &d);
    if c.passes {
        return Some(d);
    }
    if !(c.value > 0.0 && c.residual <= 1e-4 * c.value) {
        return None;
    }
    let big: Vec<f64> = (0..lp.n).map(|j| lp.val[lp.ptr[j]..lp.ptr[j + 1]].iter().fold(0.0f64, |t, v| t.max(v.abs()))).collect();
    let top = d.iter().zip(&big).fold(0.0f64, |t, (d, b)| t.max(d.abs() * b));
    for noise in [1e-14, 1e-12, 1e-10, 1e-8] {
        d.iter_mut().zip(&big).for_each(|(d, b)| if d.abs() * b <= noise * top { *d = 0.0 });
        let t = scaled(&d);
        if ray_checked(lp, &t).passes {
            return Some(t);
        }
    }
    None
}

/// Certificates with one nonzero: a row whose activity range misses its bounds, a column without entries whose
/// cost pushes it to infinity. A fixed number of passes over the program, however many rows and columns come near.
fn single(lp: &Lp, cancel: Cancel) -> Result<Option<Solution>, Error> {
    let ask = || if cancel() { Err(Error::Cancelled) } else { Ok(()) };
    ask()?;
    let (mut lo, mut hi) = (vec![0.0f64; lp.m], vec![0.0f64; lp.m]);
    for j in 0..lp.n {
        for p in lp.ptr[j]..lp.ptr[j + 1] {
            let (a, i) = (lp.val[p], lp.row[p]);
            if a != 0.0 {
                let (s, t) = if a > 0.0 { (lp.l[j], lp.u[j]) } else { (lp.u[j], lp.l[j]) };
                lo[i] += a * s;
                hi[i] += a * t;
            }
        }
    }
    let done = |status, certificate| {
        let x: Vec<f64> = lp.l.iter().zip(&lp.u).map(|(&l, &u)| 0f64.max(l).min(u)).collect();
        let y = vec![0.0; lp.m];
        let (measures, z) = measure_checked(lp, &x, &y);
        Ok(Some(Solution { status, x, y, z, measures, certificate, iterations: 0, factorisations: 0, factor_entries: 0 }))
    };
    // 1 where the row lies above all its activities, -1 where below, else 0
    let sign: Vec<f64> = (0..lp.m).map(|i| if hi[i] < lp.rl[i] { 1.0 } else if lo[i] > lp.ru[i] { -1.0 } else { 0.0 }).collect();
    ask()?;
    if let Some(i) = single_row(lp, &sign) {
        let mut y = vec![0.0; lp.m];
        y[i] = sign[i];
        return done(Status::PrimalInfeasible, y);
    }
    ask()?;
    // the test of such a ray looks at the size of the cost alone: if the largest fails, all do
    let free = |j: usize| {
        let c = lp.c[j];
        let away = (c > 0.0 && lp.l[j].is_infinite()) || (c < 0.0 && lp.u[j].is_infinite());
        away && lp.val[lp.ptr[j]..lp.ptr[j + 1]].iter().all(|&v| v == 0.0)
    };
    if let Some(j) = (0..lp.n).filter(|&j| free(j)).max_by(|&a, &b| lp.c[a].abs().total_cmp(&lp.c[b].abs())) {
        let mut d = vec![0.0; lp.n];
        d[j] = -lp.c[j].signum();
        if ray_checked(lp, &d).passes {
            return done(Status::DualInfeasible, d);
        }
    }
    Ok(None)
}

/// min sum(s + t) with rl <= Ax + R(s - t) <= ru, l <= x <= u, s, t >= 0, R the rows' largest entries: always
/// feasible, bounded by 0, and its multipliers y have |R y| <= 1 and z = -A'y.
fn elastic(lp: &Lp) -> Lp {
    let mut big = vec![0.0f64; lp.m];
    lp.row.iter().zip(&lp.val).for_each(|(&i, v)| big[i] = big[i].max(v.abs()));
    let mut a = lp.clone();
    a.c = vec![0.0; lp.n];
    for (i, &r) in big.iter().enumerate() {
        let r = if r > 0.0 { r } else { 1.0 };
        for s in [r, -r] {
            a.row.push(i);
            a.val.push(s);
            a.ptr.push(a.row.len());
            a.c.push(1.0);
            a.l.push(0.0);
            a.u.push(f64::INFINITY);
            a.n += 1;
        }
    }
    a
}

/// min c'd over the directions in which the feasible set may recede, cut to a box: feasible (d = 0) and bounded.
fn recession(lp: &Lp) -> Lp {
    let mut a = lp.clone();
    let lower = |v: f64| if v.is_finite() { 0.0 } else { f64::NEG_INFINITY };
    let upper = |v: f64| if v.is_finite() { 0.0 } else { f64::INFINITY };
    a.rl.iter_mut().for_each(|v| *v = lower(*v));
    a.ru.iter_mut().for_each(|v| *v = upper(*v));
    for j in 0..lp.n {
        let big = lp.val[lp.ptr[j]..lp.ptr[j + 1]].iter().fold(0.0f64, |t, v| t.max(v.abs()));
        let side = if big > 0.0 { (1.0 / big).min(f64::MAX) } else { 1.0 };
        a.l[j] = lower(lp.l[j]).max(-side);
        a.u[j] = upper(lp.u[j]).min(side);
    }
    a
}

/// The columns inside the sparse factor, and those kept apart.
fn parts(p: &Scaled) -> (Vec<usize>, Vec<usize>) {
    // (a column over more than half of the rows fills the factor of a small program too)
    let limit = (10.0 * (p.m as f64).sqrt()).min(0.5 * p.m as f64);
    let heavy = |j: usize| (p.ptr[j + 1] - p.ptr[j]) as f64 > limit;
    let count = (0..p.n).filter(|&j| heavy(j)).count();
    // (many heavy columns make the factor full anyway)
    let apart = count <= APART.min(p.m / 2);
    (0..p.n).partition(|&j| !(apart && heavy(j)))
}

/// The bytes that nd columns kept apart take beside the factor.
fn apart_bytes(m: usize, nd: usize) -> Option<usize> {
    nd.checked_mul(m.checked_add(nd)?)?.checked_mul(8)
}

/// The least `Options::memory` with which no run of `solve` is refused, or a little more.  An auxiliary program that no
/// address space holds isn't counted: `solve` leaves it out.  And the multiplications of one factorisation of the program
/// itself, those for the columns kept apart with them.
pub fn cost(lp: &Lp, cancel: Cancel) -> Result<(usize, f64), Error> {
    let one = |lp: &Lp| -> Result<(usize, f64), Error> {
        let p = Scaled::new(lp, WIDE);
        let (sparse, dense) = parts(&p);
        let (mut ptr, mut idx) = (vec![0], Vec::new());
        for &j in &sparse {
            idx.extend_from_slice(&p.row[p.ptr[j]..p.ptr[j + 1]]);
            ptr.push(idx.len());
        }
        let m = p.m;
        drop(p);
        let (factor, work) = room(m, &ptr, &idx, cancel)?;
        let (nd, bytes) = (dense.len(), factor as f64);
        let all = apart_bytes(m, nd).and_then(|k| k.checked_add(factor)).ok_or(Error::TooLarge)?;
        // (each of them is solved for, two passes over the factor, and multiplied with the others)
        Ok((all, work + nd as f64 * (bytes / 4.0 + 0.5 * nd as f64 * m as f64)))
    };
    let (mut most, work) = one(lp)?;
    for primal in [true, false] {
        match one(&if primal { elastic(lp) } else { recession(lp) }) {
            Ok((k, _)) => most = most.max(k),
            Err(Error::TooLarge) => {}
            Err(e) => return Err(e),
        }
    }
    Ok((most, work))
}

/// The memory of [`cost`] at most, for any program with m rows.
pub fn full_memory(m: usize) -> usize {
    full_room(m).saturating_add(apart_bytes(m, APART.min(m / 2)).unwrap_or(usize::MAX))
}

/// The linear algebra of one matrix: M = A D A' + R with the dense columns handled apart.
struct Kkt<'a> {
    p: &'a Scaled,
    chol: Option<Chol>,
    sparse: Vec<usize>, // columns inside the sparse factor
    dense: Vec<usize>,
    d: Vec<f64>,
    ds: Vec<f64>,
    /// W = Ms^-1 A_d by columns, and the Cholesky factor (lower, by columns) of 1/D_d + A_d' W
    w: Vec<f64>,
    s: Vec<f64>,
    work: Vec<f64>,
    factorisations: usize,
    /// the way to factor in use, a place in MODES
    mode: usize,
}

impl<'a> Kkt<'a> {
    fn new(p: &'a Scaled, memory: usize, cancel: Cancel) -> Result<Self, Error> {
        let (sparse, dense) = parts(p);
        let memory = addressable(memory);
        let chol = if p.m == 0 {
            None
        } else {
            let (mut ptr, mut idx, mut val) = (vec![0], Vec::new(), Vec::new());
            for &j in &sparse {
                idx.extend_from_slice(&p.row[p.ptr[j]..p.ptr[j + 1]]);
                val.extend_from_slice(&p.val[p.ptr[j]..p.ptr[j + 1]]);
                ptr.push(idx.len());
            }
            let extra = apart_bytes(p.m, dense.len()).filter(|&k| k <= memory).ok_or(Error::TooLarge)?;
            Some(Chol::analyse(p.m, &ptr, &idx, &val, memory - extra, cancel)?)
        };
        let nd = dense.len();
        Ok(Kkt { p, chol, ds: vec![0.0; sparse.len()], sparse, dense, d: vec![0.0; p.n], w: vec![0.0; nd * p.m], s: vec![0.0; nd * nd], work: Vec::new(), factorisations: 0, mode: 0 })
    }

    /// Factor for D = d. False when numbers overflow.
    fn factor(&mut self, d: &[f64], reg: f64, cancel: Cancel) -> Result<bool, Error> {
        self.d.copy_from_slice(d);
        let (drop, share, times) = MODES[self.mode];
        let Some(chol) = &mut self.chol else { return Ok(true) };
        for (t, &j) in self.ds.iter_mut().zip(&self.sparse) {
            *t = d[j];
        }
        self.factorisations += 1;
        let regs = vec![times * reg; self.p.m];
        if !chol.factor(&self.ds, &regs, share, drop, cancel)? {
            return Ok(false);
        }
        let (m, nd) = (self.p.m, self.dense.len());
        for (k, &j) in self.dense.iter().enumerate() {
            if cancel() {
                return Err(Error::Cancelled);
            }
            let w = &mut self.w[k * m..(k + 1) * m];
            w.fill(0.0);
            for p in self.p.ptr[j]..self.p.ptr[j + 1] {
                w[self.p.row[p]] = self.p.val[p];
            }
            chol.solve(w, &mut self.work);
        }
        for k in 0..nd {
            if cancel() {
                return Err(Error::Cancelled);
            }
            for i in k..nd {
                self.s[i + k * nd] = self.p.aty(self.dense[i], &self.w[k * m..(k + 1) * m]);
            }
            self.s[k + k * nd] += 1.0 / d[self.dense[k]];
        }
        for k in 0..nd {
            for c in 0..k {
                let t = self.s[k + c * nd];
                for i in k..nd {
                    self.s[i + k * nd] -= t * self.s[i + c * nd];
                }
            }
            let r = self.s[k + k * nd];
            if !(r > 0.0 && r.is_finite()) {
                return Ok(false);
            }
            let r = r.sqrt();
            for i in k..nd {
                self.s[i + k * nd] /= r;
            }
        }
        Ok(true)
    }

    /// With Ms the sparse part of M and A_d, D_d the dense columns': b := y and the answer t, where
    /// Ms y + A_d t = b and A_d'y - t / D_d = e. So y = M^-1 (b + A_d D_d e), and t = D_d (A_d'y - e) without the
    /// rounding errors of y that this formula would multiply by D_d, which is huge for a variable far from its bounds.
    fn normal(&mut self, b: &mut [f64], e: &[f64]) -> Vec<f64> {
        let Some(chol) = &self.chol else { return Vec::new() };
        chol.solve(b, &mut self.work);
        let (m, nd) = (self.p.m, self.dense.len());
        if nd == 0 {
            return Vec::new();
        }
        let mut t: Vec<f64> = self.dense.iter().zip(e).map(|(&j, e)| self.p.aty(j, b) - e).collect();
        for k in 0..nd {
            t[k] /= self.s[k + k * nd];
            for i in k + 1..nd {
                t[i] -= t[k] * self.s[i + k * nd];
            }
        }
        for k in (0..nd).rev() {
            for i in k + 1..nd {
                t[k] -= self.s[i + k * nd] * t[i];
            }
            t[k] /= self.s[k + k * nd];
        }
        for (k, &v) in t.iter().enumerate() {
            for (b, &w) in b.iter_mut().zip(&self.w[k * m..(k + 1) * m]) {
                *b -= v * w;
            }
        }
        t
    }

    /// dx, dy with -dx / D + A'dy = r1 and A dx = r2.
    ///
    /// dx = D (A'dy - r1) turns this into M dy = r2 + A D r1, M = A D A', solved by the factor and then by
    /// conjugate gradients with the factor as preconditioner. dx is carried along, so the residual is r2 - A dx,
    /// what the step will leave of the equations. The dense columns' part of dx comes from `normal`. Stops at `target` (largest entry) or without progress, and
    /// keeps the best dx, dy seen.
    fn solve(&mut self, r1: &[f64], r2: &[f64], target: f64, dx: &mut [f64], dy: &mut [f64], cancel: Cancel) -> Result<(), Error> {
        if cancel() {
            return Err(Error::Cancelled);
        }
        let p = self.p;
        let size = |a: &[f64]| a.iter().fold(0.0f64, |t, v| if v.is_nan() { f64::INFINITY } else { t.max(v.abs()) });
        let dot = |a: &[f64], b: &[f64]| a.iter().zip(b).map(|(a, b)| a * b).sum::<f64>();
        let put = |dense: &[usize], v: &mut [f64], part: &[f64]| dense.iter().zip(part).for_each(|(&j, &t)| v[j] = t);
        let (e, none): (Vec<f64>, Vec<f64>) = (self.dense.iter().map(|&j| r1[j]).collect(), vec![0.0; self.dense.len()]);
        let mut t: Vec<f64> = r1.iter().zip(&self.d).map(|(f, d)| f * d).collect();
        put(&self.dense, &mut t, &none);
        dy.copy_from_slice(r2);
        p.add_ax(1.0, &t, dy);
        let part = self.normal(dy, &e);
        for j in 0..p.n {
            dx[j] = self.d[j] * (p.aty(j, dy) - r1[j]);
        }
        put(&self.dense, dx, &part);
        let mut r = r2.to_vec();
        p.add_ax(-1.0, dx, &mut r);
        let mut now = size(&r);
        if !(now > target) || self.chol.is_none() {
            return Ok(());
        }
        let mut best = (now, dx.to_vec(), dy.to_vec());
        let (mut z, mut t) = (vec![0.0; p.m], vec![0.0; p.n]);
        let mut left = REFINE;
        // rounding (D spans many orders of magnitude) makes the directions go stale: each round starts afresh
        // from the best point so far, as iterative refinement does, as long as rounds help
        loop {
            let before = best.0;
            z.copy_from_slice(&r);
            // (q and, for the dense columns, D A'q)
            let mut part = self.normal(&mut z, &none);
            let mut q = z.clone();
            let mut rz = dot(&r, &z);
            let mut since = 0;
            while left > 0 && since < STALL && now > target {
                left -= 1;
                if cancel() {
                    return Err(Error::Cancelled);
                }
                for j in 0..p.n {
                    t[j] = self.d[j] * p.aty(j, &q);
                }
                put(&self.dense, &mut t, &part);
                // q'Mq = t'D^-1 t
                let curve: f64 = t.iter().zip(&self.d).map(|(t, d)| t * t / d).sum();
                let a = rz / curve;
                if !(a > 0.0 && a.is_finite()) {
                    break;
                }
                dx.iter_mut().zip(&t).for_each(|(x, t)| *x += a * t);
                dy.iter_mut().zip(&q).for_each(|(y, q)| *y += a * q);
                r.copy_from_slice(r2);
                p.add_ax(-1.0, dx, &mut r);
                now = size(&r);
                since += 1;
                if now < best.0 {
                    if now < 0.5 * best.0 {
                        since = 0;
                    }
                    best.0 = now;
                    best.1.copy_from_slice(dx);
                    best.2.copy_from_slice(dy);
                }
                z.copy_from_slice(&r);
                let more = self.normal(&mut z, &none);
                let new = dot(&r, &z);
                let beta = new / rz;
                if !(beta >= 0.0 && beta.is_finite()) {
                    break;
                }
                rz = new;
                q.iter_mut().zip(&z).chain(part.iter_mut().zip(&more)).for_each(|(q, z)| *q = z + beta * *q);
            }
            if now > best.0 || now.is_nan() {
                dx.copy_from_slice(&best.1);
                dy.copy_from_slice(&best.2);
                now = best.0;
                r.copy_from_slice(r2);
                p.add_ax(-1.0, dx, &mut r);
            }
            if left == 0 || now <= target || !(now < 0.5 * before) {
                return Ok(());
            }
        }
    }
}

/// An iterate: x, y, the distances w = x - l, v = u - x (their own variables) and the multipliers of both.
#[derive(Clone)]
struct Point {
    x: Vec<f64>,
    y: Vec<f64>,
    w: Vec<f64>,
    v: Vec<f64>,
    zl: Vec<f64>,
    zu: Vec<f64>,
}

impl Point {
    fn zero(n: usize, m: usize) -> Point {
        let o = vec![0.0; n];
        Point { x: o.clone(), y: vec![0.0; m], w: o.clone(), v: o.clone(), zl: o.clone(), zu: o }
    }
    /// The distance of x_j to the nearest of its bounds.
    fn room(&self, hl: &[bool], hu: &[bool], j: usize) -> f64 {
        let w = if hl[j] { self.w[j] } else { f64::INFINITY };
        if hu[j] { w.min(self.v[j]) } else { w }
    }
    /// x += dx, with its distances.
    fn shift(&mut self, hl: &[bool], hu: &[bool], dx: &[f64]) {
        for j in 0..dx.len() {
            self.x[j] += dx[j];
            if hl[j] {
                self.w[j] += dx[j];
            }
            if hu[j] {
                self.v[j] -= dx[j];
            }
        }
    }
}

/// `p`: the program `lp`, scaled.
fn run(lp: &Lp, p: &Scaled, opt: &Options, goal: Goal, cancel: Cancel) -> Result<Solution, Error> {
    if cancel() {
        return Err(Error::Cancelled);
    }
    let mut kkt = Kkt::new(p, opt.memory, cancel)?;
    let (n, m) = (p.n, p.m);
    let hl: Vec<bool> = p.l.iter().map(|v| v.is_finite()).collect();
    let hu: Vec<bool> = p.u.iter().map(|v| v.is_finite()).collect();
    let bounds = hl.iter().chain(&hu).filter(|&&b| b).count();
    let mut best: Option<((f64, f64), Vec<f64>, Vec<f64>, Measures, Vec<f64>)> = None;
    let mut status = Status::Numerical;
    let mut certificate = Vec::new();
    let mut iterations = 0;
    let (mut since, mut polishes) = (0, 0);
    let mut mark = f64::INFINITY;
    let mut pt = start(p, &mut kkt, &hl, &hu, cancel)?;
    let mut dir = Point::zero(n, m);
    loop {
        if cancel() {
            return Err(Error::Cancelled);
        }
        // judge the iterate on the caller's data
        let judge = |pt: &Point| {
            let (x, y) = (p.x(lp, &pt.x), p.y(lp, &pt.y));
            let (ms, z) = measure_checked(lp, &x, &y);
            (ms.worst(), x, y, ms, z)
        };
        let mut now = judge(&pt);
        if now.0 > opt.eps && polishes < POLISHES {
            let ms = &now.3;
            if ms.dual_residual <= opt.eps * (1.0 + ms.norm_c) && ms.gap <= opt.eps * (1.0 + ms.primal.abs()) {
                polishes += 1;
                let mut other = pt.clone();
                if kkt.factor(&reach(p, &hl, &hu, &other), 1e-14, cancel)? {
                    for _ in 0..PASSES {
                        if !polish(p, &mut kkt, &hl, &hu, &mut other, cancel)? {
                            break;
                        }
                        let then = judge(&other);
                        if then.0 < now.0 {
                            now = then;
                            pt = other.clone();
                        }
                        if now.0 <= opt.eps {
                            break;
                        }
                    }
                }
            }
        }
        let (worst, x, y, ms, z) = now;
        let inner = inside(p, &hl, &hu, &pt);
        match goal {
            Goal::Solve if iterations > 0 && !(worst <= opt.eps && inner <= opt.eps) => {
                for y in [&pt.y, &dir.y] {
                    if cancel() {
                        return Err(Error::Cancelled);
                    }
                    if let (Status::Numerical, Some(y)) = (status, farkas_vector(lp, p.y(lp, y))) {
                        (status, certificate) = (Status::PrimalInfeasible, y);
                    }
                }
                for x in [&pt.x, &dir.x] {
                    if cancel() {
                        return Err(Error::Cancelled);
                    }
                    if let (Status::Numerical, Some(d)) = (status, ray_vector(lp, p.direction(lp, x))) {
                        (status, certificate) = (Status::DualInfeasible, d);
                    }
                }
            }
            Goal::Farkas(of) => {
                if let Some(y) = farkas_vector(of, y.clone()) {
                    (status, certificate) = (Status::PrimalInfeasible, y);
                }
            }
            // (the box has a finite bound where the ray's cone has one)
            Goal::Ray(of) => {
                if let Some(d) = ray_vector(of, x.clone()) {
                    (status, certificate) = (Status::DualInfeasible, d);
                }
            }
            _ => {}
        }
        // the best iterate: least `worst` down to eps, then least `inner`
        let key = (worst.max(opt.eps), inner);
        if best.as_ref().is_none_or(|b| key.0 < b.0 .0 || (key.0 == b.0 .0 && key.1 < b.0 .1)) {
            best = Some((key, x, y, ms, z));
        }
        if status != Status::Numerical {
            break;
        }
        if worst <= opt.eps && inner <= opt.eps {
            status = Status::Optimal;
            break;
        }
        // progress in the one that isn't done yet
        let done = best.as_ref().is_some_and(|b| b.0 .0 <= opt.eps);
        let now = if done { inner } else { 1e9 * worst };
        since += 1;
        if now < 0.9 * mark {
            mark = now;
            since = 0;
        }
        if iterations >= opt.max_iter || since > if done { AFTER } else { PATIENCE } {
            break;
        }
        iterations += 1;
        // (complementarity far below what the gap test needs only spoils the linear systems)
        let floor = MU_FLOOR * opt.eps * (1.0 + ms.primal.abs().min(ms.dual.abs())) / p.unit / bounds.max(1) as f64;
        if !step(p, &mut kkt, &hl, &hu, bounds, floor, &mut pt, &mut dir, cancel)? {
            break;
        }
    }
    let factor_entries = kkt.chol.as_ref().map_or(0, |c| c.lnz());
    let Some((key, x, y, measures, z)) = best else { return Err(Error::Shape("no iterate")) };
    if status == Status::Numerical && key.0 <= opt.eps {
        status = Status::Optimal;
    }
    Ok(Solution { status, x, y, z, measures, certificate, iterations, factorisations: kkt.factorisations, factor_entries })
}

/// Mehrotra's starting point: least-squares solutions of the equations, moved inside the bounds by one shift for
/// the primal and one for the dual variables.
fn start(p: &Scaled, kkt: &mut Kkt, hl: &[bool], hu: &[bool], cancel: Cancel) -> Result<Point, Error> {
    let (n, m) = (p.n, p.m);
    let mut pt = Point::zero(n, m);
    let one = vec![1.0; n];
    // the point of each range nearest to 0, then the least change that meets the equations
    let near: Vec<f64> = (0..n).map(|j| 0f64.max(p.l[j]).min(p.u[j])).collect();
    if kkt.factor(&one, 1e-8, cancel)? {
        let mut r = p.b.clone();
        p.add_ax(-1.0, &near, &mut r);
        let (zero, mut unused) = (vec![0.0; n], vec![0.0; m]);
        let aim = |r: &[f64]| 1e-6 * r.iter().fold(0.0f64, |t, v| t.max(v.abs()));
        kkt.solve(&zero, &r, aim(&r), &mut pt.x, &mut unused, cancel)?;
        let mut unused = vec![0.0; n];
        kkt.solve(&p.c, &vec![0.0; m], aim(&p.c), &mut unused, &mut pt.y, cancel)?;
    }
    if pt.x.iter().chain(&pt.y).any(|v| !v.is_finite()) {
        pt = Point::zero(n, m);
    }
    let (mut dp, mut dd) = (0.0f64, 0.0f64);
    for j in 0..n {
        pt.x[j] += near[j];
        let z = p.c[j] - p.aty(j, &pt.y);
        if hl[j] {
            pt.w[j] = pt.x[j] - p.l[j];
            pt.zl[j] = if hu[j] { z.max(0.0) } else { z };
            dp = dp.max(-1.5 * pt.w[j]);
            dd = dd.max(-1.5 * pt.zl[j]);
        }
        if hu[j] {
            pt.v[j] = p.u[j] - pt.x[j];
            pt.zu[j] = if hl[j] { (-z).max(0.0) } else { -z };
            dp = dp.max(-1.5 * pt.v[j]);
            dd = dd.max(-1.5 * pt.zu[j]);
        }
    }
    let (mut xz, mut sx, mut sz) = (0.0, 0.0, 0.0);
    for j in 0..n {
        for (has, w, z) in [(hl[j], pt.w[j], pt.zl[j]), (hu[j], pt.v[j], pt.zu[j])] {
            if has {
                xz += (w + dp) * (z + dd);
                sx += w + dp;
                sz += z + dd;
            }
        }
    }
    let part = |a: f64, b: f64| if a > 0.0 && b > 0.0 && (a / b).is_finite() { 0.5 * a / b } else { 0.0 };
    let (mut ep, mut ed) = (dp + part(xz, sz), dd + part(xz, sx));
    // (a point on a bound, or without a product, still needs an inside)
    if !(ep > 1e-3) {
        ep = 1.0;
    }
    if !(ed > 1e-3) {
        ed = 1.0;
    }
    for j in 0..n {
        if hl[j] {
            pt.w[j] += ep;
            pt.zl[j] += ed;
        }
        if hu[j] {
            pt.v[j] += ep;
            pt.zu[j] += ed;
        }
    }
    Ok(pt)
}

/// The iterate judged on the scaled program: the largest residual of its equations, of x - w = l, x + v = u and of
/// A'y + zl - zu = c, and the gap relative to 1 + the objective's size. (The scaled b, bounds and c have largest
/// entries of about 1.) This sees what a norm over the caller's rows, some of them scaled down, can hide.
fn inside(p: &Scaled, hl: &[bool], hu: &[bool], pt: &Point) -> f64 {
    let mut most = p.residual(&pt.x).iter().fold(0.0f64, |t, r| t.max(r.abs()));
    let (mut gap, mut cost) = (0.0, 0.0);
    for j in 0..p.n {
        most = most.max((p.c[j] - p.aty(j, &pt.y) - pt.zl[j] + pt.zu[j]).abs());
        if hl[j] {
            most = most.max((p.l[j] + pt.w[j] - pt.x[j]).abs());
        }
        if hu[j] {
            most = most.max((p.u[j] - pt.v[j] - pt.x[j]).abs());
        }
        gap += pt.zl[j] * pt.w[j] + pt.zu[j] * pt.v[j];
        cost += p.c[j] * pt.x[j];
    }
    most.max(gap / (1.0 + f64::abs(cost)))
}

/// The weights of [`polish`]: s_j^2, s_j the distance to the nearest bound, or 1 if that is less.
fn reach(p: &Scaled, hl: &[bool], hu: &[bool], pt: &Point) -> Vec<f64> {
    (0..p.n).map(|j| pt.room(hl, hu, j).clamp(1e-100, 1.0).powi(2)).collect()
}

/// Take the primal residual out of an iterate whose dual side and gap are good: the change of x that is least in
/// the norm sum((dx_j / s_j)^2). So the change goes into variables with a fine rounding unit, not into the large
/// ones a Newton step prefers. The factor is that of [`reach`]. False if the change would leave the bounds.
fn polish(p: &Scaled, kkt: &mut Kkt, hl: &[bool], hu: &[bool], pt: &mut Point, cancel: Cancel) -> Result<bool, Error> {
    let (zero, mut dx, mut dy) = (vec![0.0; p.n], vec![0.0; p.n], vec![0.0; p.m]);
    let r = p.residual(&pt.x);
    kkt.solve(&zero, &r, 0.0, &mut dx, &mut dy, cancel)?;
    if (0..p.n).any(|j| !(dx[j].abs() < 0.9 * pt.room(hl, hu, j))) {
        return Ok(false);
    }
    pt.shift(hl, hu, &dx);
    Ok(true)
}

/// The step to the boundary: the largest a with v + a dv >= 0 (infinity if there is none).
fn longest<'a>(pairs: impl Iterator<Item = (&'a f64, &'a f64)>) -> f64 {
    pairs.fold(f64::INFINITY, |a, (&v, &d)| if d < 0.0 { a.min(-v / d) } else { a })
}

/// One predictor-corrector step. False when it can't go on.
#[allow(clippy::too_many_arguments)]
fn step(p: &Scaled, kkt: &mut Kkt, hl: &[bool], hu: &[bool], bounds: usize, floor: f64, pt: &mut Point, dir: &mut Point, cancel: Cancel) -> Result<bool, Error> {
    let (n, m) = (p.n, p.m);
    let dots = |pt: &Point| -> f64 { pt.zl.iter().zip(&pt.w).chain(pt.zu.iter().zip(&pt.v)).map(|(a, b)| a * b).sum() };
    let mu = if bounds > 0 { dots(pt) / bounds as f64 } else { 0.0 };
    let mut d = vec![0.0; n];
    for j in 0..n {
        let mut e = if hl[j] || hu[j] { REG_X } else { REG_FREE };
        if hl[j] {
            e += pt.zl[j] / pt.w[j];
        }
        if hu[j] {
            e += pt.zu[j] / pt.v[j];
        }
        d[j] = 1.0 / e;
    }
    // residuals: A x = b, x - w = l, x + v = u, A'y + zl - zu = c
    let rp = p.residual(&pt.x);
    let (mut rd, mut rl, mut ru) = (vec![0.0; n], vec![0.0; n], vec![0.0; n]);
    for j in 0..n {
        rd[j] = p.c[j] - p.aty(j, &pt.y) - pt.zl[j] + pt.zu[j];
        if hl[j] {
            rl[j] = p.l[j] + pt.w[j] - pt.x[j];
        }
        if hu[j] {
            ru[j] = p.u[j] - pt.v[j] - pt.x[j];
        }
    }
    let steps = |dir: &Point| {
        (longest(pt.w.iter().zip(&dir.w).chain(pt.v.iter().zip(&dir.v))), longest(pt.zl.iter().zip(&dir.zl).chain(pt.zu.iter().zip(&dir.zu))))
    };
    let largest = |v: &[f64]| v.iter().fold(0.0f64, |t, v| if v.is_nan() { f64::INFINITY } else { t.max(v.abs()) });
    let target = (1e-3 * largest(&rp)).max(1e-13 * (1.0 + largest(&p.b)));
    // what a step may leave of the equations before another factorisation is tried
    let fair = (0.5 * largest(&rp)).max(1e-9 * (1.0 + largest(&p.b)));
    let mut kept = f64::INFINITY;
    let first = kkt.mode;
    let mut mode = first;
    // the way that worked last, then the others
    for way in std::iter::once(first).chain((0..MODES.len()).filter(|&k| k != first)) {
        kkt.mode = way;
        if !kkt.factor(&d, REG_Y, cancel)? {
            continue;
        }
        let mut new = dir.clone();
        let mut cl: Vec<f64> = (0..n).map(|j| -pt.zl[j] * pt.w[j]).collect();
        let mut cu: Vec<f64> = (0..n).map(|j| -pt.zu[j] * pt.v[j]).collect();
        let mut newton = |cl: &[f64], cu: &[f64], dir: &mut Point| -> Result<(), Error> {
            let mut g = rd.clone();
            for j in 0..n {
                if hl[j] {
                    g[j] -= (cl[j] + pt.zl[j] * rl[j]) / pt.w[j];
                }
                if hu[j] {
                    g[j] += (cu[j] - pt.zu[j] * ru[j]) / pt.v[j];
                }
            }
            let Point { x: dx, y: dy, .. } = dir;
            kkt.solve(&g, &rp, target, dx, dy, cancel)?;
            for j in 0..n {
                if hl[j] {
                    dir.w[j] = dir.x[j] - rl[j];
                    dir.zl[j] = (cl[j] - pt.zl[j] * dir.w[j]) / pt.w[j];
                }
                if hu[j] {
                    dir.v[j] = ru[j] - dir.x[j];
                    dir.zu[j] = (cu[j] - pt.zu[j] * dir.v[j]) / pt.v[j];
                }
            }
            Ok(())
        };
        newton(&cl, &cu, &mut new)?;
        if bounds > 0 {
            let (ap, ad) = steps(&new);
            let (ap, ad) = (ap.min(1.0), ad.min(1.0));
            let mut aff = 0.0;
            for j in 0..n {
                aff += (pt.w[j] + ap * new.w[j]) * (pt.zl[j] + ad * new.zl[j]) + (pt.v[j] + ap * new.v[j]) * (pt.zu[j] + ad * new.zu[j]);
            }
            let sigma = (aff / bounds as f64 / mu).clamp(0.0, 1.0).powi(3);
            let aim = (sigma * mu).max(floor.min(mu));
            for j in 0..n {
                if hl[j] {
                    cl[j] += aim - new.w[j] * new.zl[j];
                }
                if hu[j] {
                    cu[j] += aim - new.v[j] * new.zu[j];
                }
            }
            newton(&cl, &cu, &mut new)?;
        }
        let mut left = rp.clone();
        p.add_ax(-1.0, &new.x, &mut left);
        let left = largest(&left);
        if left < kept {
            kept = left;
            mode = way;
            *dir = new;
        }
        if kept <= fair {
            break;
        }
    }
    kkt.mode = mode;
    if kept == f64::INFINITY {
        return Ok(false);
    }
    let all = |d: &Point| d.x.iter().chain(&d.y).chain(&d.w).chain(&d.v).chain(&d.zl).chain(&d.zu).all(|v| v.is_finite());
    if !all(dir) {
        *dir = Point::zero(n, m);
        return Ok(false);
    }
    let (ap, ad) = steps(dir);
    let cut = |a: f64| (TAU * a).min(1.0);
    let (ap, ad) = (cut(ap), cut(ad));
    let go = |v: &mut [f64], d: &[f64], a: f64| v.iter_mut().zip(d).for_each(|(v, d)| *v += a * d);
    go(&mut pt.x, &dir.x, ap);
    go(&mut pt.w, &dir.w, ap);
    go(&mut pt.v, &dir.v, ap);
    go(&mut pt.y, &dir.y, ad);
    go(&mut pt.zl, &dir.zl, ad);
    go(&mut pt.zu, &dir.zu, ad);
    // (kept positive against underflow and rounding)
    for (v, has) in [(&mut pt.w, hl), (&mut pt.v, hu), (&mut pt.zl, hl), (&mut pt.zu, hu)] {
        v.iter_mut().zip(has).for_each(|(v, &h)| if h && !(*v > 1e-200) { *v = 1e-200 });
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    const INF: f64 = f64::INFINITY;
    const GO: Cancel = &|| false;

    /// rows of a dense A, with rl <= Ax <= ru and l <= x <= u
    fn lp(a: &[&[f64]], c: &[f64], rows: &[(f64, f64)], cols: &[(f64, f64)]) -> Lp {
        let (mut ptr, mut row, mut val) = (vec![0], vec![], vec![]);
        for j in 0..c.len() {
            for (i, r) in a.iter().enumerate().filter(|(_, r)| r[j] != 0.0) {
                row.push(i);
                val.push(r[j]);
            }
            ptr.push(row.len());
        }
        let (rl, ru) = rows.iter().copied().unzip();
        let (l, u) = cols.iter().copied().unzip();
        Lp { m: a.len(), n: c.len(), ptr, row, val, c: c.to_vec(), rl, ru, l, u }
    }

    fn bits(p: &Lp) -> (usize, usize, &[usize], &[usize], [&[f64]; 6]) {
        (p.m, p.n, &p.ptr, &p.row, [&p.val, &p.c, &p.rl, &p.ru, &p.l, &p.u])
    }

    #[test]
    fn the_two_auxiliary_programs() {
        let p = lp(&[&[1.0, -4.0], &[0.0, 0.0]], &[3.0, 5.0], &[(-INF, 2.0), (1.0, 1.0)], &[(1.0, INF), (-INF, 9.0)]);
        // SPEC.md, method, 10: R = (4, 1)
        let e = lp(&[&[1.0, -4.0, 4.0, -4.0, 0.0, 0.0], &[0.0, 0.0, 0.0, 0.0, 1.0, -1.0]], &[0.0, 0.0, 1.0, 1.0, 1.0, 1.0], &[(-INF, 2.0), (1.0, 1.0)], &[(1.0, INF), (-INF, 9.0), (0.0, INF), (0.0, INF), (0.0, INF), (0.0, INF)]);
        assert_eq!(bits(&elastic(&p)), bits(&e));
        // the cone, in the box |d_j| <= 1 / the column's largest entry
        let r = lp(&[&[1.0, -4.0], &[0.0, 0.0]], &[3.0, 5.0], &[(-INF, 0.0), (0.0, 0.0)], &[(0.0, 1.0), (-0.25, 0.0)]);
        assert_eq!(bits(&recession(&p)), bits(&r));
    }

    /// The auxiliary programs find the certificates by themselves.
    #[test]
    fn the_auxiliary_programs_lead_to_certificates() {
        let p = lp(&[&[1.0, 1.0], &[1.0, 1.0]], &[1.0, 1.0], &[(-INF, 1.0), (2.0, INF)], &[(0.0, INF); 2]);
        let s = run(&elastic(&p), &Scaled::new(&elastic(&p), WIDE), &Options::default(), Goal::Farkas(&p), GO).unwrap();
        assert!(s.status == Status::PrimalInfeasible && farkas_checked(&p, &s.certificate).passes);
        let p = lp(&[&[1.0, -1.0]], &[-1.0, 0.0], &[(0.0, 0.0)], &[(0.0, INF); 2]);
        let s = run(&recession(&p), &Scaled::new(&recession(&p), WIDE), &Options::default(), Goal::Ray(&p), GO).unwrap();
        assert!(s.status == Status::DualInfeasible && ray_checked(&p, &s.certificate).passes);
    }

    /// Rounding noise in an entry that spoils the test is taken out; a real entry isn't.
    #[test]
    fn noise_in_certificates() {
        // rows x1 <= -1 and 1e6 x2 >= 0, x2 free
        let p = lp(&[&[1.0, 0.0], &[0.0, 1e6]], &[0.0, 0.0], &[(-INF, -1.0), (0.0, INF)], &[(0.0, INF), (-INF, INF)]);
        assert_eq!(farkas_vector(&p, vec![-2.0, 1e-14]), Some(vec![-1.0, 0.0])); // (w = 5e-9, of a term of the same size)
        assert_eq!(farkas_vector(&p, vec![-2.0, 1e-9]), None);
        // the same as a ray: x2 >= 0 costs nothing, and its row allows no growth
        let p = lp(&[&[0.0, 1e6]], &[-1.0, 0.0], &[(-INF, 0.0)], &[(0.0, INF), (0.0, INF)]);
        assert_eq!(ray_vector(&p, vec![2.0, 1e-14]), None); // (d_1 has no entry to compare the noise with)
        let p = lp(&[&[1.0, 0.0], &[0.0, 1e6]], &[-1.0, 0.0], &[(0.0, INF), (-INF, 0.0)], &[(0.0, INF), (0.0, INF)]);
        assert_eq!(ray_vector(&p, vec![2.0, 1e-14]), Some(vec![1.0, 0.0]));
        assert_eq!(ray_vector(&p, vec![2.0, 1e-9]), None);
    }

    /// A line through t^2 at 201 points in the basis 1, 2t - 1, with 6e-17 for 0: the first scaling fails, the second doesn't. The counts
    /// are those of both runs. A run that ends at max_iter isn't repeated in the second scaling.
    #[test]
    fn the_second_scaling() {
        let k = 201;
        let t = |i: usize| (i % k) as f64 / 200.0;
        let mut p = Lp { m: 2 * k, n: 3, ptr: (0..4).map(|j| 2 * k * j).collect(), row: (0..6 * k).map(|e| e % (2 * k)).collect(), val: vec![1.0; 2 * k], c: vec![0.0, 0.0, 1.0], l: vec![-INF, -INF, 0.0], u: vec![INF; 3], ..Lp::default() };
        p.val.extend((0..2 * k).map(|i| if i % k == 100 { 6e-17 } else { 2.0 * t(i) - 1.0 }));
        p.val.extend((0..2 * k).map(|i| if i < k { 1.0 } else { -1.0 }));
        p.rl = (0..2 * k).map(|i| if i < k { t(i) * t(i) } else { -INF }).collect();
        p.ru = (0..2 * k).map(|i| if i < k { INF } else { t(i) * t(i) }).collect();
        let one = |max_iter: usize, lp: &Lp, spread: f64, eps: f64, goal: Goal| run(lp, &Scaled::new(lp, spread), &Options { max_iter, eps, ..Options::default() }, goal, GO).unwrap();
        let (a, b) = (one(200, &p, WIDE, 1e-8, Goal::Solve), one(200, &p, NARROW, 1e-8, Goal::Solve));
        assert_eq!((a.status, b.status), (Status::Numerical, Status::Optimal));
        let s = solve(&p, &Options::default(), GO).unwrap();
        assert_eq!((s.status, s.x, s.iterations, s.factorisations, s.factor_entries), (b.status, b.x, a.iterations + b.iterations, a.factorisations + b.factorisations, 2 * k));
        let s = solve(&p, &Options { max_iter: 5, ..Options::default() }, GO).unwrap();
        let runs = [one(5, &p, WIDE, 1e-8, Goal::Solve), one(5, &elastic(&p), WIDE, 1e-12, Goal::Farkas(&p)), one(5, &recession(&p), WIDE, 1e-12, Goal::Ray(&p))];
        assert_eq!((s.status, s.iterations), (Status::Numerical, runs.iter().map(|r| r.iterations).sum()));
        assert_eq!(s.factorisations, runs.iter().map(|r| r.factorisations).sum());
        // sqrt t by degree 11 in monomials, 50 points: neither run ends well, the second one ends nearer, and its answer is kept
        let (k, n) = (50, 13);
        let t = |i: usize| (i % k) as f64 / 49.0;
        let a = |i: usize, j: usize| if j < 12 { (0..j).fold(1.0, |v, _| v * t(i)) } else if i < k { 1.0 } else { -1.0 };
        let mut p = Lp { m: 2 * k, n, ptr: (0..=n).map(|j| 2 * k * j).collect(), row: (0..2 * k * n).map(|e| e % (2 * k)).collect(), val: (0..2 * k * n).map(|e| a(e % (2 * k), e / (2 * k))).collect(), c: vec![0.0; n], l: vec![-INF; n], u: vec![INF; n], ..Lp::default() };
        (p.c[12], p.l[12]) = (1.0, 0.0);
        p.rl = (0..2 * k).map(|i| if i < k { t(i).sqrt() } else { -INF }).collect();
        p.ru = (0..2 * k).map(|i| if i < k { INF } else { t(i).sqrt() }).collect();
        let (a, b, s) = (one(200, &p, WIDE, 1e-8, Goal::Solve), one(200, &p, NARROW, 1e-8, Goal::Solve), solve(&p, &Options::default(), GO).unwrap());
        assert_eq!([a.status, b.status, s.status], [Status::Numerical; 3]);
        assert!(b.measures.worst() < a.measures.worst() && s.x == b.x, "{:e} {:e}", a.measures.worst(), b.measures.worst());
    }

    /// min x1 + 3 x2, x1 - x2 = 0, x >= 0, costs scaled by 1/4. By hand: x = 0, the least-squares y is -1/4 and z = (1/2, 1/2); no shift comes out of a
    /// product of 0, so both are 1.
    #[test]
    fn a_start_on_the_bounds() {
        let p = Scaled::new(&lp(&[&[1.0, -1.0]], &[1.0, 3.0], &[(0.0, 0.0)], &[(0.0, INF); 2]), WIDE);
        assert_eq!(p.c, [0.25, 0.75]);
        let pt = start(&p, &mut Kkt::new(&p, 1 << 30, GO).unwrap(), &[true; 2], &[false; 2], GO).unwrap();
        for (got, want) in pt.x.iter().chain(&pt.y).chain(&pt.w).chain(&pt.zl).zip([0.0, 0.0, -0.25, 1.0, 1.0, 1.5, 1.5]) {
            assert!((got - want).abs() < 1e-7, "{:?} {:?} {:?} {:?}", pt.x, pt.y, pt.w, pt.zl);
        }
    }

    /// min x1 + x2, x1 + x2 = 1, 0 <= x <= 2 at x = (1/2, 1/2), by hand: the equations hold, the gap is 2 (1/2 + 3/4) over 1 + 1; then one equation at a time
    /// is off by more than that.
    #[test]
    fn the_scaled_test_of_an_iterate() {
        let p = Scaled::new(&lp(&[&[1.0, 1.0]], &[1.0, 1.0], &[(1.0, 1.0)], &[(0.0, 2.0); 2]), WIDE);
        assert_eq!((p.unit, &p.val[..], &p.b[..], &p.u[..]), (1.0, &[1.0, 1.0][..], &[1.0][..], &[2.0, 2.0][..]));
        let pt = Point { x: vec![0.5; 2], y: vec![0.5], w: vec![0.5; 2], v: vec![1.5; 2], zl: vec![1.0; 2], zu: vec![0.5; 2] };
        let off = |f: &dyn Fn(&mut Point)| {
            let mut q = pt.clone();
            f(&mut q);
            inside(&p, &[true; 2], &[true; 2], &q)
        };
        assert_eq!(off(&|_| {}), 1.25);
        assert_eq!(off(&|q| q.y[0] = 3.5), 3.0);
        assert_eq!(off(&|q| q.w[1] = 5.5), 5.0);
        assert_eq!(off(&|q| q.v[1] = 6.5), 5.0);
        assert_eq!(off(&|q| (q.x, q.w, q.v) = (vec![2.0; 2], vec![2.0; 2], vec![0.0; 2])), 3.0);
    }

    /// M x for M = A D A', by the definition.
    fn times_m(p: &Scaled, d: &[f64], x: &[f64]) -> Vec<f64> {
        let t: Vec<f64> = (0..p.n).map(|j| d[j] * p.aty(j, x)).collect();
        let mut r = vec![0.0; p.m];
        p.add_ax(1.0, &t, &mut r);
        r
    }

    /// 150 rows with their own columns, and two columns over all rows (150 > 10 sqrt(150)): b, then M^-1 (M b) without refinement.
    #[test]
    fn dense_columns_by_the_schur_complement() {
        let m = 150;
        let mut p = Lp { m, n: m + 2, ptr: (0..=m).collect(), row: (0..m).collect(), val: vec![1.0; m], c: vec![1.0; m + 2], rl: vec![1.0; m], ru: vec![1.0; m], l: vec![0.0; m + 2], u: vec![INF; m + 2] };
        for k in 0..2 {
            p.row.extend(0..m);
            p.val.extend((0..m).map(|i| [1.0, -0.5, 0.25][(i * (k + 1)) % 3]));
            p.ptr.push(p.row.len());
        }
        let s = Scaled::new(&p, WIDE);
        let mut kkt = Kkt::new(&s, 1 << 30, GO).unwrap();
        assert_eq!((kkt.dense.len(), kkt.chol.as_ref().unwrap().lnz()), (2, m));
        let d: Vec<f64> = (0..m + 2).map(|j| 1.0 + (j % 4) as f64).collect();
        assert!(kkt.factor(&d, 0.0, GO).unwrap());
        let x: Vec<f64> = (0..m).map(|i| (i % 7) as f64 - 2.0).collect();
        let mut b = times_m(&s, &d, &x);
        // b lacks A_d D_d e, so that y is x again; t = D_d (A_d'x - e)
        let e = [0.5, -2.0];
        let mut off = vec![0.0; m + 2];
        (0..2).for_each(|k| off[m + k] = -d[m + k] * e[k]);
        s.add_ax(1.0, &off, &mut b);
        let t = kkt.normal(&mut b, &e);
        assert!(b.iter().zip(&x).all(|(a, b)| (a - b).abs() < 1e-6), "{b:?}");
        assert!((0..2).all(|k| (t[k] - d[m + k] * (s.aty(m + k, &x) - e[k])).abs() < 1e-6), "{t:?}");
    }

    /// Which columns are kept apart: more than min(10 sqrt(m), m / 2) entries, and at most min(200, m / 2) such columns.
    #[test]
    fn which_columns_are_dense() {
        for (m, entries, count, apart) in [(100, 50, 3, 0), (100, 51, 3, 3), (100, 51, 50, 50), (100, 51, 51, 0), (900, 300, 3, 0), (900, 301, 3, 3), (900, 301, 200, 200), (900, 301, 201, 0)] {
            let p = Lp { m, n: count, ptr: (0..=count).map(|j| j * entries).collect(), row: (0..count).flat_map(|j| (0..entries).map(move |i| (i + j) % m)).collect(), val: vec![1.0; count * entries], c: vec![1.0; count], rl: vec![0.0; m], ru: vec![INF; m], l: vec![0.0; count], u: vec![INF; count] };
            // (the rows that no column meets are dropped: one more column over them)
            let mut p = p;
            for i in 0..m {
                p.row.push(i);
                p.val.push(1.0);
                p.ptr.push(p.row.len());
                p.c.push(1.0);
                p.l.push(0.0);
                p.u.push(INF);
                p.n += 1;
            }
            let s = Scaled::new(&p, WIDE);
            assert_eq!(Kkt::new(&s, 1 << 30, GO).unwrap().dense.len(), apart, "{m} {entries} {count}");
        }
    }

    /// Two dense columns with D = 1e12 over rows whose own D is 1e-12 (what an active row of a fit looks like near the end): the
    /// step's dx must meet A dx = r2 to rounding. D_d (A_d'dy - r1) would be off by about 1e12 times the rounding of dy.
    #[test]
    fn dense_columns_with_huge_weights() {
        let m = 40;
        let mut p = Lp { m, n: 2, ptr: vec![0, m, 2 * m], row: (0..m).chain(0..m).collect(), val: vec![1.0; m], c: vec![0.0; 2], rl: vec![0.0; m], ru: vec![INF; m], l: vec![-INF; 2], u: vec![INF; 2] };
        p.val.extend((0..m).map(|i| (i as f64 - 19.7) / 20.0));
        let s = Scaled::new(&p, WIDE);
        let mut kkt = Kkt::new(&s, 1 << 30, GO).unwrap();
        assert_eq!(kkt.dense, [0, 1]);
        // the slacks: two rows near their bounds, the others far
        let d: Vec<f64> = (0..m + 2).map(|j| if j < 2 { 1e12 } else if j == 5 || j == 30 { 1e-12 } else { 1e6 }).collect();
        assert!(kkt.factor(&d, REG_Y, GO).unwrap());
        let r1: Vec<f64> = (0..m + 2).map(|j| if j < 2 { 0.3 } else { 0.0 }).collect();
        let r2: Vec<f64> = (0..m).map(|i| ((i * 7) % 5) as f64 / 7.0).collect();
        let (mut dx, mut dy) = (vec![0.0; m + 2], vec![0.0; m]);
        kkt.solve(&r1, &r2, 1e-13, &mut dx, &mut dy, GO).unwrap();
        let mut left = r2.clone();
        s.add_ax(-1.0, &dx, &mut left);
        assert!(left.iter().all(|v| v.abs() < 1e-9), "{left:?}");
    }

    /// With a regularisation of 0.1 the factor alone is far off: conjugate gradients take it out again.
    #[test]
    fn conjugate_gradients_undo_the_regularisation() {
        let n = 12;
        let a: Vec<Vec<f64>> = (0..6).map(|i| (0..n).map(|j| if (i * j + i + j) % 3 == 0 { 1.0 + ((i + 2 * j) % 5) as f64 } else { 0.0 }).collect()).collect();
        let a: Vec<&[f64]> = a.iter().map(|r| &r[..]).collect();
        let s = Scaled::new(&lp(&a, &vec![1.0; n], &[(1.0, 1.0); 6], &vec![(0.0, INF); n]), WIDE);
        let mut kkt = Kkt::new(&s, 1 << 30, GO).unwrap();
        let d: Vec<f64> = (0..n).map(|j| 1.0 + (j % 4) as f64).collect();
        assert!(kkt.factor(&d, 0.1, GO).unwrap());
        let (r1, r2): (Vec<f64>, Vec<f64>) = ((0..n).map(|j| (j % 3) as f64 - 1.0).collect(), (0..s.m).map(|i| i as f64).collect());
        let (mut dx, mut dy) = (vec![0.0; n], vec![0.0; s.m]);
        kkt.solve(&r1, &r2, 1e-11, &mut dx, &mut dy, GO).unwrap();
        let mut left = r2.clone();
        s.add_ax(-1.0, &dx, &mut left);
        assert!(left.iter().all(|v| v.abs() <= 1e-11), "{left:?}");
        assert!((0..n).all(|j| (-dx[j] / d[j] + s.aty(j, &dy) - r1[j]).abs() < 1e-9));
    }

    /// x1 + x2 + x3 = b at (1, 0.5, 0.25), whose distances from 0 give the weights 1, 1/4, 1/16: what is missing is shared in the
    /// ratio 16 : 4 : 1. A change of 0.9 of a distance or more is refused (b = 4: x1 would move by 1.7).
    #[test]
    fn polishing_changes_the_near_ones_least() {
        for (b, ok) in [(4.0, false), (1.96, true), (0.7, true)] {
            let q = lp(&[&[1.0, 1.0, 1.0]], &[1.0; 3], &[(b, b)], &[(0.0, INF); 3]);
            let mut p = Scaled::new(&q, WIDE);
            (p.val, p.b, p.c, p.l) = (vec![1.0; 3], vec![b], vec![1.0; 3], vec![0.0; 3]);
            let (hl, hu) = ([true; 3], [false; 3]);
            let mut pt = Point::zero(3, 1);
            pt.x = vec![1.0, 0.5, 0.25];
            pt.w = pt.x.clone();
            let weights = reach(&p, &hl, &hu, &pt);
            assert_eq!(weights, [1.0, 0.25, 0.0625]);
            let mut kkt = Kkt::new(&p, 1 << 30, GO).unwrap();
            assert!(kkt.factor(&weights, 1e-14, GO).unwrap());
            assert_eq!(polish(&p, &mut kkt, &hl, &hu, &mut pt, GO).unwrap(), ok);
            let t = if ok { (b - 1.75) / 21.0 } else { 0.0 };
            let want = [1.0 + 16.0 * t, 0.5 + 4.0 * t, 0.25 + t];
            assert!((0..3).all(|j| (pt.x[j] - want[j]).abs() < 1e-12 && (pt.w[j] - pt.x[j]).abs() < 1e-15), "{:?} {want:?}", pt.x);
        }
    }
}
