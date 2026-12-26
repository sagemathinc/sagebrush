//! One step: Jacobian, stages by simplified Newton, error estimate, interpolant (SPEC.md, "Method").

use crate::index::{judge, Verdict};
use crate::lu::Lu;
use crate::{Norm, Problem, Stats, Tableau, Tol};

/// Most iterations of a stage.
const ITERATIONS: usize = 10;
/// The error left by the iteration in a stage, in tolerances.
const KAPPA: f64 = 0.03;
/// The same with a mass matrix. What is left in an algebraic equation enters the error estimate times a constant
/// that no smaller h reduces. Ten times more fails on diode circuits of index 1 (SPEC.md, "Newton").
const KAPPA_M: f64 = 3e-4;
/// Rounding of the residual, in units of the size of its terms.
const ROUNDING: f64 = 10.0 * f64::EPSILON;

/// Largest factor from the last change of an unknown to its distance from the solution.
const STUCK: f64 = 1e12;

/// What a step came to.
pub(crate) enum Tried {
    /// size of the error estimate, in tolerances
    Done(f64),
    /// the iteration did not converge
    Diverged,
    /// f or an iterate was not finite
    NotFinite,
}

/// What ends a run from inside.
pub(crate) enum Halt<E> {
    User(E),
    Cancelled,
}

pub(crate) struct Stepper<'p, 'a, E> {
    pub n: usize,
    p: &'p mut Problem<'a, E>,
    pub tab: Tableau,
    rtol: &'p Tol,
    atol: &'p Tol,
    norm: Norm,
    pub stats: Stats,
    pub t: f64,
    pub y: Vec<f64>,
    /// y after the step
    pub new: Vec<f64>,
    /// M k_i and k_i of the stages, one after the other. Without M, only k_i
    mk: Vec<f64>,
    k: Vec<f64>,
    z: Vec<f64>,
    /// tolerances for y at the start of the step
    w: Vec<f64>,
    /// |M| w
    wm: Vec<f64>,
    pub jac: Vec<f64>,
    /// size of the terms in J y, by rows
    size: Vec<f64>,
    lu: Lu,
    /// h g of the factors
    factored: Option<f64>,
    /// interpolant of the last step: its size, degree and coefficients
    piece: Option<(f64, Vec<f64>)>,
    /// k_1 is not known for the algebraic unknowns yet
    pub slope_unknown: bool,
    /// largest rate of convergence seen in the last step
    pub rate: f64,
    /// the same since J was formed, or since the last failure
    pub slowest: f64,
    /// factor of the increments for difference quotients
    pub boost: f64,
    /// the iterations start from y, not from the extrapolated guess
    pub plain: bool,
    /// error the iteration may leave in a stage, in tolerances
    kappa: f64,
    work: Work,
    q: Vec<f64>,
    old: Vec<f64>,
    /// residual of the iteration before
    res: Vec<f64>,
    mz: Vec<f64>,
}

/// Vectors of the iteration.
#[derive(Default)]
struct Work {
    z: Vec<f64>,
    /// y + z
    at: Vec<f64>,
    /// residual, then the change of z
    r: Vec<f64>,
    /// f
    v: Vec<f64>,
    still: Vec<bool>,
}

pub(crate) fn tol(t: &Tol, i: usize) -> f64 {
    match t {
        Tol::Scalar(x) => *x,
        Tol::Vector(v) => v[i],
    }
}

/// Fixed numbers in \[0.5, 1) with changing signs, for test vectors.
pub(crate) fn mixed(j: usize) -> f64 {
    let x = (j as f64 + 1.0) * 0.618_033_988_749_894_9;
    let y = (j as f64 + 1.0) * 0.754_877_666_246_692_8;
    let sign = if y.fract() < 0.5 { -1.0 } else { 1.0 };
    sign * (0.5 + 0.5 * x.fract())
}

/// |e| / w, 0 if e = 0
fn part(e: f64, w: f64) -> f64 {
    if e == 0.0 {
        0.0
    } else {
        e.abs() / w
    }
}

impl<'p, 'a, E> Stepper<'p, 'a, E> {
    pub fn new(p: &'p mut Problem<'a, E>, tab: Tableau, rtol: &'p Tol, atol: &'p Tol, norm: Norm, t: f64, y: &[f64]) -> Self {
        let (n, s) = (y.len(), tab.c.len());
        let massive = p.mass.is_some();
        let v = || vec![0.0; n];
        let mut me = Stepper {
            n,
            p,
            tab,
            rtol,
            atol,
            norm,
            stats: Stats::default(),
            t,
            y: y.to_vec(),
            new: v(),
            mk: if massive { vec![0.0; n * s] } else { vec![] },
            k: vec![0.0; n * s],
            z: vec![0.0; n * s],
            w: v(),
            wm: v(),
            jac: vec![0.0; n * n],
            size: v(),
            lu: Lu::new(n),
            factored: None,
            piece: None,
            slope_unknown: false,
            rate: 0.0,
            slowest: 0.0,
            boost: 1.0,
            plain: false,
            kappa: if massive { KAPPA_M } else { KAPPA },
            work: Work { z: v(), at: v(), r: v(), v: v(), still: vec![false; n] },
            q: v(),
            old: v(),
            res: v(),
            mz: v(),
        };
        me.weigh();
        me
    }

    /// Tolerances for the present y.
    fn weigh(&mut self) {
        for (i, (w, y)) in self.w.iter_mut().zip(&self.y).enumerate() {
            *w = tol(self.rtol, i) * y.abs() + tol(self.atol, i);
        }
        match &self.p.mass {
            None => self.wm.copy_from_slice(&self.w),
            Some(m) => {
                for (x, row) in self.wm.iter_mut().zip(m.chunks_exact(self.n)) {
                    *x = row.iter().zip(&self.w).map(|(m, w)| m.abs() * w).sum();
                }
            }
        }
    }

    pub fn weights(&self) -> &[f64] {
        &self.w
    }

    pub fn size_of(&self, parts: impl Iterator<Item = f64>) -> f64 {
        // NaN must not get lost in a maximum
        match self.norm {
            Norm::Max => parts.fold(0.0, |m: f64, x| if x.is_nan() || x > m { x } else { m }),
            Norm::Rms => (parts.map(|x| x * x).sum::<f64>() / self.n as f64).sqrt(),
        }
    }

    pub fn measure(&self, v: &[f64]) -> f64 {
        self.size_of(v.iter().zip(&self.w).map(|(e, w)| part(*e, *w)))
    }

    /// f(t, y); true if finite. What f leaves unset counts as NaN.
    pub fn f(&mut self, t: f64, y: &[f64], out: &mut [f64]) -> Result<bool, Halt<E>> {
        self.stats.f_calls += 1;
        out.fill(f64::NAN);
        (self.p.f)(t, y, out).map_err(Halt::User)?;
        Ok(out.iter().all(|x| x.is_finite()))
    }

    /// out = M v
    fn mass(m: &Option<Vec<f64>>, v: &[f64], out: &mut [f64]) {
        match m {
            None => out.copy_from_slice(v),
            Some(m) => {
                for (x, row) in out.iter_mut().zip(m.chunks_exact(v.len())) {
                    *x = row.iter().zip(v).map(|(a, b)| a * b).sum();
                }
            }
        }
    }

    /// Sets M k_1 (and k_1) of the first step.
    pub fn set_first(&mut self, mk: &[f64], k: &[f64]) {
        let n = self.n;
        self.k[..n].copy_from_slice(k);
        if !self.mk.is_empty() {
            self.mk[..n].copy_from_slice(mk);
        }
    }

    /// Is J found by differences?
    pub fn differences(&self) -> bool {
        self.p.jacobian.is_none()
    }

    pub fn first_slope(&self) -> &[f64] {
        &self.k[..self.n]
    }

    /// J at (t, y). Ok(false): not finite. Differences: a column that can't be found is left 0,
    /// which the iteration then has to live with.
    pub fn jacobian(&mut self) -> Result<bool, Halt<E>> {
        let (t, u) = (self.t, &self.y.clone());
        self.stats.jacobians += 1;
        self.slowest = 0.0;
        self.factored = None;
        self.jac.fill(0.0);
        let n = self.n;
        if let Some(j) = &mut self.p.jacobian {
            j(t, u, &mut self.jac).map_err(Halt::User)?;
            if self.jac.iter().any(|x| !x.is_finite()) {
                return Ok(false);
            }
        } else {
            let (mut base, mut up, mut y) = (vec![0.0; n], vec![0.0; n], u.to_vec());
            let big = u.iter().fold(0.0f64, |m, x| m.max(x.abs()));
            if self.f(t, u, &mut base)? {
                for j in 0..n {
                    self.pause()?;
                    let step = self.increment(j, u[j].abs(), big);
                    for part in [1.0, -1.0, 0.01, -0.01, 1e-4, -1e-4] {
                        y[j] = u[j] + part * step;
                        let d = y[j] - u[j];
                        if d == 0.0 || !y[j].is_finite() {
                            continue;
                        }
                        if !self.f(t, &y, &mut up)? {
                            continue;
                        }
                        let good = up.iter().zip(&base).all(|(u, b)| ((u - b) / d).is_finite());
                        if good {
                            for (i, (u, b)) in up.iter().zip(&base).enumerate() {
                                self.jac[i * n + j] = (u - b) / d;
                            }
                            break;
                        }
                    }
                    y[j] = u[j];
                }
            }
        }
        for (s, row) in self.size.iter_mut().zip(self.jac.chunks_exact(n)) {
            *s = row.iter().zip(u).map(|(a, y)| (a * y).abs()).sum();
        }
        Ok(true)
    }

    /// Increment of y_j for a difference quotient, in the direction of y'_j.
    fn increment(&self, j: usize, y: f64, big: f64) -> f64 {
        let mut d = (0.01 * self.boost * self.w[j]).max(self.boost.max(1.0) * f64::EPSILON.sqrt() * y);
        if d == 0.0 {
            d = if big > 0.0 { 1e-8 * big } else { 1e-8 };
        }
        if self.k[j] < 0.0 {
            -d
        } else {
            d
        }
    }

    /// Factors M - c J. False: singular.
    pub fn factor(&mut self, c: f64) -> Result<bool, Halt<E>> {
        if self.factored == Some(c) {
            return Ok(true);
        }
        self.factored = None;
        self.stats.factorizations += 1;
        let a = self.lu.matrix();
        for (x, j) in a.iter_mut().zip(&self.jac) {
            *x = -c * j;
        }
        match &self.p.mass {
            Some(m) => a.iter_mut().zip(m).for_each(|(x, m)| *x += m),
            None => a.iter_mut().step_by(self.n + 1).for_each(|x| *x += 1.0),
        }
        let regular = self.lu.factor(0.0, &mut *self.p.cancel).ok_or(Halt::Cancelled)?;
        self.factored = regular.then_some(c);
        Ok(regular)
    }

    pub fn back(&mut self, v: &mut [f64]) {
        self.stats.solves += 1;
        self.lu.solve(v);
    }

    pub fn mass_matrix(&self) -> Option<&[f64]> {
        self.p.mass.as_deref()
    }

    /// The same, and the question whether to stop.
    pub fn mass_and_cancel(&mut self) -> (Option<&[f64]>, &mut dyn FnMut() -> bool) {
        (self.p.mass.as_deref(), &mut *self.p.cancel)
    }

    /// Asks whether to stop.
    pub fn pause(&mut self) -> Result<(), Halt<E>> {
        if (self.p.cancel)() {
            Err(Halt::Cancelled)
        } else {
            Ok(())
        }
    }

    /// The test of a singular M (index.rs).
    pub fn judge(&mut self, f: &[f64]) -> Result<Verdict, Halt<E>> {
        judge(self.p.mass.as_deref().unwrap_or(&[]), &self.jac, f, &mut *self.p.cancel).ok_or(Halt::Cancelled)
    }

    /// Is the run watched?
    pub fn watched(&self) -> bool {
        self.p.watch.is_some()
    }

    /// Shows the step just taken; true: to end here.
    pub fn show(&mut self, start: f64) -> Result<bool, Halt<E>> {
        let Some(watch) = &mut self.p.watch else { return Ok(false) };
        let piece = self.piece.as_ref().map_or(&[][..], |p| &p.1);
        watch(&crate::Step { start, end: self.t, y: &self.y, piece }).map_err(Halt::User)
    }

    /// First guess for y(t + c h) - y.
    fn predict(&mut self, i: usize, h: f64) {
        let n = self.n;
        let c = self.tab.c[i];
        let z = &mut self.z[i * n..(i + 1) * n];
        match &self.piece {
            Some((last, p)) if (c * h / last) <= 2.0 => {
                let x = 1.0 + c * h / last;
                // the fifth power is left out: it is an error term, large outside the step
                let m = (p.len() / n).min(4);
                for (j, z) in z.iter_mut().enumerate() {
                    // sum p_k (x^k - 1), k = 1 ..= m
                    let (mut v, mut power) = (0.0, 1.0);
                    for k in 0..m {
                        power *= x;
                        v += p[k * n + j] * (power - 1.0);
                    }
                    *z = v;
                }
            }
            _ => z.iter_mut().zip(&self.k[..n]).for_each(|(z, k)| *z = c * h * k),
        }
        if z.iter().any(|x| !x.is_finite()) {
            z.fill(0.0);
        }
    }

    /// Tries the step to `end`, h = end - t, with the factors at hand.
    pub fn attempt(&mut self, end: f64) -> Result<Tried, Halt<E>> {
        let (n, s, h) = (self.n, self.tab.c.len(), end - self.t);
        let hg = h * self.tab.gamma;
        self.rate = 0.0;
        for i in 1..s {
            let source = if self.mk.is_empty() { &self.k } else { &self.mk };
            for (j, q) in self.q.iter_mut().enumerate() {
                *q = h * (0..i).map(|l| self.tab.a[i][l] * source[l * n + j]).sum::<f64>();
            }
            self.predict(i, h);
            let t = if self.tab.c[i] == 1.0 { end } else { self.t + self.tab.c[i] * h };
            if let Some(bad) = self.stage(i, t, hg)? {
                return Ok(bad);
            }
            // M k_i from the stage equation, not from f, whose rounding and iteration errors a stiff J enlarges
            if self.mk.is_empty() {
                for j in 0..n {
                    self.k[i * n + j] = (self.z[i * n + j] - self.q[j]) / hg;
                }
            } else {
                for j in 0..n {
                    self.mk[i * n + j] = (self.mz[j] - self.q[j]) / hg;
                }
            }
        }
        let last = (s - 1) * n;
        if !self.mk.is_empty() {
            if self.slope_unknown {
                // slope at 0 of the parabola through y, stage 2 and the end
                let c = self.tab.c[1];
                for j in 0..n {
                    self.k[j] = (self.z[n + j] - c * c * self.z[last + j]) / (c * (1.0 - c)) / h;
                }
            }
            for i in 1..s {
                for j in 0..n {
                    let q = h * (0..i).map(|l| self.tab.a[i][l] * self.k[l * n + j]).sum::<f64>();
                    self.k[i * n + j] = (self.z[i * n + j] - q) / hg;
                }
            }
        }
        for j in 0..n {
            self.new[j] = self.y[j] + self.z[last + j];
        }
        if self.new.iter().chain(&self.k).any(|x| !x.is_finite()) {
            return Ok(Tried::NotFinite);
        }
        let mut worst = 0.0f64;
        for d in &self.tab.d {
            let e = self.size_of((0..n).map(|j| {
                let e = h * d.iter().enumerate().map(|(i, d)| d * self.k[i * n + j]).sum::<f64>();
                part(e, self.w[j].max(tol(self.rtol, j) * self.new[j].abs() + tol(self.atol, j)))
            }));
            if e.is_nan() {
                return Ok(Tried::NotFinite);
            }
            worst = worst.max(e);
        }
        Ok(Tried::Done(worst))
    }

    /// Solves M z = q + hg f(t, y + z) for stage i; leaves M z in `mz`.
    fn stage(&mut self, i: usize, t: f64, hg: f64) -> Result<Option<Tried>, Halt<E>> {
        let row = i * self.n..(i + 1) * self.n;
        let mut w = std::mem::take(&mut self.work);
        w.z.copy_from_slice(&self.z[row.clone()]);
        if self.plain {
            w.z.fill(0.0);
        }
        let out = self.iterate(&mut w, t, hg);
        self.z[row].copy_from_slice(&w.z);
        self.work = w;
        out
    }

    /// r = q + hg f(t, y + z) - M z, and `still`: the rows whose residual neither halves nor is small beside
    /// |M| w. False: not finite.
    fn residual(&mut self, w: &mut Work, t: f64, hg: f64) -> Result<bool, Halt<E>> {
        for j in 0..self.n {
            w.at[j] = self.y[j] + w.z[j];
        }
        if !self.f(t, &w.at, &mut w.v)? {
            return Ok(false);
        }
        Self::mass(&self.p.mass, &w.z, &mut self.mz);
        // a residual that stands still belongs to an equation that J has wrong, however small the changes of z are
        for j in 0..self.n {
            let r = self.q[j] + hg * w.v[j] - self.mz[j];
            w.still[j] = r.abs() > 0.5 * self.res[j] && r.abs() > self.kappa * self.wm[j];
            self.res[j] = r.abs();
            w.r[j] = r;
        }
        Ok(true)
    }

    /// Is each residual (`all`), or each that stands still, no larger than what moving y + z by a few units in its last place makes of it?
    /// Measured, as |J| |y| may be far too large: J wrong, or right but elsewhere.
    fn rounding(&mut self, w: &mut Work, t: f64, hg: f64, all: bool) -> Result<bool, Halt<E>> {
        if !all && !w.still.contains(&true) {
            return Ok(true);
        }
        // spares the calls of f where even J finds the residual too large
        if all && (0..self.n).any(|j| self.res[j] > ROUNDING * (self.q[j].abs() + self.mz[j].abs() + hg.abs() * (w.v[j].abs() + self.size[j]))) {
            return Ok(false);
        }
        let mut noise = vec![0.0f64; self.n];
        let mut up = vec![0.0; self.n];
        let u = w.at.clone();
        for shift in 0..2 {
            for (j, (x, u)) in w.at.iter_mut().zip(&u).enumerate() {
                *x = u + 8.0 * f64::EPSILON * mixed(j + shift * self.n) * u;
            }
            if !self.f(t, &w.at, &mut up)? {
                continue;
            }
            for (m, (a, b)) in noise.iter_mut().zip(up.iter().zip(&w.v)) {
                *m = m.max((a - b).abs());
            }
            let good = (0..self.n).all(|j| {
                let terms = self.q[j].abs() + self.mz[j].abs() + hg.abs() * w.v[j].abs();
                (!all && !w.still[j]) || self.res[j] <= 4.0 * hg.abs() * noise[j] + ROUNDING * terms
            });
            if good {
                return Ok(true);
            }
        }
        Ok(false)
    }

    /// Are the unknowns within kappa of the solution, by the last two changes d (new) and `old`, of sizes now and before?
    fn settled(&self, d: &[f64], now: f64, before: f64) -> bool {
        // the first change may be large only because the guess was bad: its ratio to the next is no rate
        let rate = (now / before).max(self.slowest);
        // now <= KAPPA: an iterate far away that comes back gives a rate near 0, which says nothing
        if !(rate < 1.0 && now <= KAPPA && now * rate / (1.0 - rate) <= self.kappa) {
            return false;
        }
        // unknown by unknown: one that hardly moves may be far from its solution when J is too large for it
        let left = self.size_of((0..self.n).map(|j| {
            let (d, o) = (d[j].abs(), self.old[j].abs());
            let q = if d < o {
                (d / (o - d)).max(rate / (1.0 - rate))
            } else if d - o <= 1e-6 * o {
                STUCK
            } else {
                1.0
            };
            part(d * q.min(STUCK), self.w[j])
        }));
        left <= self.kappa
    }

    /// Simplified Newton: the factors at hand.
    fn iterate(&mut self, w: &mut Work, t: f64, hg: f64) -> Result<Option<Tried>, Halt<E>> {
        let mut before = f64::INFINITY;
        let mut count = 0;
        let mut restarted = false;
        loop {
            if !self.residual(w, t, hg)? {
                // a guess outside the domain of f: once more from y itself
                if count == 0 && !restarted && w.z.iter().any(|x| *x != 0.0) {
                    w.z.fill(0.0);
                    restarted = true;
                    continue;
                }
                return Ok(Some(Tried::NotFinite));
            }
            count += 1;
            if w.r.iter().all(|x| *x == 0.0) {
                return Ok(None);
            }
            self.back(&mut w.r);
            let now = self.measure(&w.r);
            if !now.is_finite() {
                return Ok(Some(Tried::NotFinite));
            }
            let rate = now / before;
            // the second test may call f, so it comes last; a ratio of roundings is no rate
            let mut done = count > 1 && self.settled(&w.r, now, before) && self.rounding(w, t, hg, false)?;
            let noise = !done && now <= self.kappa && self.rounding(w, t, hg, true)?;
            if count > 1 && !noise {
                self.rate = self.rate.max(rate);
                self.slowest = self.slowest.max(rate);
            }
            done |= noise;
            for (z, d) in w.z.iter_mut().zip(&w.r) {
                *z += d;
            }
            if done {
                Self::mass(&self.p.mass, &w.z, &mut self.mz);
                return Ok(None);
            }
            if count > 1 {
                let left = (ITERATIONS - count.min(ITERATIONS)) as i32;
                if rate > 2.0 || (count > 2 && rate >= 1.0) || left == 0 || (rate < 1.0 && now * rate.powi(left + 1) / (1.0 - rate) > self.kappa) {
                    return Ok(Some(Tried::Diverged));
                }
            }
            before = now;
            self.old.copy_from_slice(&w.r);
        }
    }

    /// Takes the step: y, k_1 and the interpolant move on. False, and nothing taken, if the
    /// interpolant could overflow.
    pub fn accept(&mut self, end: f64) -> bool {
        let (n, s, h) = (self.n, self.tab.c.len(), end - self.t);
        let degree = if self.tab.dense.is_empty() { 3 } else { self.tab.dense.len() };
        let mut p = self.piece.take().map_or_else(|| vec![0.0; n * degree], |x| x.1);
        let last = (s - 1) * n;
        if self.tab.dense.is_empty() {
            for j in 0..n {
                let (a, b, z) = (h * self.k[j], h * self.k[last + j], self.z[last + j]);
                p[j] = a;
                p[n + j] = 3.0 * z - 2.0 * a - b;
                p[2 * n + j] = a + b - 2.0 * z;
            }
        } else {
            for (row, p) in self.tab.dense.iter().zip(p.chunks_exact_mut(n)) {
                for (j, p) in p.iter_mut().enumerate() {
                    *p = h * row.iter().enumerate().map(|(i, b)| b * self.k[i * n + j]).sum::<f64>();
                }
            }
        }
        if p.iter().chain(&self.y).any(|x| x.is_nan() || x.abs() > f64::MAX / 16.0) {
            return false;
        }
        self.piece = Some((h, p));
        self.k.copy_within(last.., 0);
        if !self.mk.is_empty() {
            self.mk.copy_within(last.., 0);
        }
        self.slope_unknown = false;
        std::mem::swap(&mut self.y, &mut self.new);
        self.t = end;
        self.weigh();
        true
    }

    /// Coefficients of the last step's interpolant: y(start + x h) = y + sum x^(k+1) p\[k n ..\].
    pub fn last_piece(&self) -> &[f64] {
        self.piece.as_ref().map_or(&[], |p| &p.1)
    }
}

pub(crate) fn evaluate(y: &[f64], p: &[f64], x: f64, out: &mut [f64]) {
    let n = y.len();
    for (j, o) in out.iter_mut().enumerate() {
        let v = p.chunks_exact(n).rev().fold(0.0, |v, c| (v + c[j]) * x);
        *o = y[j] + v;
    }
}

/// The interpolant over the whole run.
#[derive(Clone, Debug, PartialEq)]
pub struct Dense {
    pub(crate) n: usize,
    pub(crate) degree: usize,
    /// ends of the steps, the start first
    pub(crate) t: Vec<f64>,
    pub(crate) y: Vec<f64>,
    pub(crate) p: Vec<f64>,
}

impl Dense {
    /// Ends of the steps, the start first.
    pub fn mesh(&self) -> &[f64] {
        &self.t
    }

    /// y(t), or None outside the part that was solved. At the ends of steps, y itself.
    pub fn eval(&self, t: f64) -> Option<Vec<f64>> {
        let (first, last) = (*self.t.first()?, *self.t.last()?);
        let forward = last >= first;
        let inside = if forward { first <= t && t <= last } else { last <= t && t <= first };
        if !inside {
            return None;
        }
        let k = self.t.partition_point(|x| if forward { *x <= t } else { *x >= t }) - 1;
        let y = &self.y[k * self.n..(k + 1) * self.n];
        if self.t[k] == t {
            return Some(y.to_vec());
        }
        let mut out = vec![0.0; self.n];
        let m = self.n * self.degree;
        evaluate(y, &self.p[k * m..(k + 1) * m], (t - self.t[k]) / (self.t[k + 1] - self.t[k]), &mut out);
        Some(out)
    }
}
