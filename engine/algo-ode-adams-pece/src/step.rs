//! One step and the choice of order and size: SPEC.md, "Order and step".

use crate::formula::{step_coefficients, Piece, MAX_ORDER, MOULTON};
use crate::Norm;

pub(crate) type Fun<'a, E> = dyn FnMut(f64, &[f64], &mut [f64]) -> Result<(), E> + 'a;

/// With more unknowns than this a pass over them all takes long enough for a poll in between.
pub(crate) const MANY: usize = 1 << 17;

pub(crate) enum Attempt {
    Done { error: f64, hl: f64 },
    Refused,
    NotFinite,
    /// a component with weight 0 has an error that isn't 0
    ZeroWeight,
}

pub(crate) struct Stepper {
    n: usize,
    pub rtol: f64,
    pub atol: Vec<f64>,
    pub norm: Norm,
    pub kmax: usize,
    /// points, the last one first; at most MAX_ORDER + 1
    pub x: Vec<f64>,
    pub y: Vec<f64>,
    /// what rounding has cut off y
    carry: Vec<f64>,
    /// phi_1 .. phi_(k+2), n numbers each
    pub phi: Vec<f64>,
    pub k: usize,
    /// order and size of the last step
    pub k_old: usize,
    h_old: f64,
    /// steps of the same size in a row
    ns: usize,
    /// size for the next step, > 0
    pub h: f64,
    pub h_tried: f64,
    /// starting phase: order and size rise every step
    phase: bool,
    pub calls: u64,
    pub before: Vec<f64>,
    w: Vec<f64>,
    star: Vec<f64>,
    sum: Vec<f64>,
    p: Vec<f64>,
    fp: Vec<f64>,
    d: Vec<f64>,
    new: Vec<f64>,
    fnew: Vec<f64>,
}

/// |v| over w: 0 for v = 0, infinite for w = 0
fn over(v: f64, w: f64) -> f64 {
    if v == 0.0 { 0.0 } else { v.abs() / w }
}

pub(crate) fn finite(v: &[f64]) -> bool {
    v.iter().all(|x| x.is_finite())
}

/// sqrt(sum v^2) without overflow; NaN stays NaN
fn root_sum(v: impl Iterator<Item = f64> + Clone) -> f64 {
    let top = v.clone().fold(0.0, |a: f64, b| if b.abs() <= a { a } else { b.abs() });
    if top == 0.0 || !top.is_finite() {
        return top;
    }
    top * v.map(|x| (x / top) * (x / top)).sum::<f64>().sqrt()
}

impl Stepper {
    pub fn new(t0: f64, y0: &[f64], rtol: f64, atol: Vec<f64>, norm: Norm, kmax: usize) -> Stepper {
        let n = y0.len();
        let z = || vec![0.0; n];
        Stepper {
            n, rtol, atol, norm, kmax,
            x: vec![t0],
            y: y0.to_vec(),
            carry: z(),
            phi: vec![0.0; n * (kmax + 2)],
            k: 1,
            k_old: 0,
            h_old: 0.0,
            ns: 0,
            h: 0.0,
            h_tried: 0.0,
            phase: true,
            calls: 0,
            before: y0.to_vec(),
            w: z(),
            star: vec![0.0; n * (kmax + 1)],
            sum: z(), p: z(), fp: z(), d: z(), new: z(), fnew: z(),
        }
    }

    pub fn t(&self) -> f64 {
        self.x[0]
    }

    /// f at the start; false if it isn't finite
    pub fn start<E>(&mut self, f: &mut Fun<E>) -> Result<bool, E> {
        self.calls += 1;
        self.phi[..self.n].fill(f64::NAN);
        f(self.x[0], &self.y, &mut self.phi[..self.n])?;
        self.weigh();
        Ok(finite(&self.phi[..self.n]))
    }

    fn weigh(&mut self) {
        let whole = if self.norm == Norm::Whole { Some(root_sum(self.y.iter().copied())) } else { None };
        for l in 0..self.n {
            let r = self.rtol * whole.unwrap_or(self.y[l].abs());
            self.w[l] = if self.norm == Norm::Rms { r + self.atol[l] } else { r.max(self.atol[l]) };
        }
    }

    /// the norm of v over the weights
    fn size(&self, v: impl Fn(usize) -> f64) -> f64 {
        let e = (0..self.n).map(|l| over(v(l), self.w[l]));
        match self.norm {
            Norm::Max => e.fold(0.0, |a, b| if b <= a { a } else { b }),
            Norm::Whole => root_sum(e),
            Norm::Rms => root_sum(e) / (self.n as f64).sqrt(),
        }
    }

    /// One more given point (t, y): the differences by phi_(i+1)(new) = phi_i(new) - beta_i phi_i(old).
    pub fn append<E>(&mut self, f: &mut Fun<E>, t: f64, y: &[f64]) -> Result<bool, E> {
        let (n, m) = (self.n, self.x.len());
        self.calls += 1;
        self.fnew.fill(f64::NAN);
        f(t, y, &mut self.fnew)?;
        let mut beta = 1.0;
        for i in 0..m {
            for l in 0..n {
                let new = self.fnew[l] - beta * self.phi[i * n + l];
                self.phi[i * n + l] = self.fnew[l];
                self.fnew[l] = new;
            }
            if i + 1 < m {
                beta *= (t - self.x[i]) / (self.x[0] - self.x[i + 1]);
            }
        }
        self.phi[m * n..(m + 1) * n].copy_from_slice(&self.fnew);
        self.x.insert(0, t);
        self.y.copy_from_slice(y);
        Ok(finite(&self.phi[..(m + 1) * n]))
    }

    /// SPEC.md, "First step". One value of f.
    pub fn first_step<E>(&mut self, f: &mut Fun<E>, tf: f64, least: f64, most: f64) -> Result<f64, E> {
        let span = tf - self.x[0];
        let rate = self.size(|l| self.phi[l]);
        let still = rate == 0.0;
        let mut h0 = if still { 1e-6 * span.abs() } else { 1.0 / rate };
        h0 = h0.min(1e-3 * span.abs()).max(least).min(most);
        let to = self.x[0] + h0.copysign(span);
        // (|t0| near the largest number: 4 spacings can be more than the interval)
        let to = if span > 0.0 { to.min(tf) } else { to.max(tf) };
        let h0 = (to - self.x[0]).abs();
        for l in 0..self.n {
            self.p[l] = self.y[l] + h0.copysign(span) * self.phi[l];
        }
        self.fp.fill(f64::NAN);
        if finite(&self.p) {
            self.calls += 1;
            f(to, &self.p, &mut self.fp)?;
        }
        if !finite(&self.fp) {
            return Ok((h0 / 4.0).max(least).min(most));
        }
        let bend = self.size(|l| self.fp[l] - self.phi[l]) / h0;
        let h = if bend > 0.0 { (0.2 / bend).sqrt() } else { f64::INFINITY };
        Ok(h.min(100.0 * h0).max(least).min(most))
    }

    /// A step from x_0 to `to`; `size` is the size it is meant to have (|to - x_0| up to the rounding of t).
    pub fn attempt<E>(&mut self, f: &mut Fun<E>, stop: &mut dyn FnMut() -> Result<(), E>, to: f64, size: f64, test: bool) -> Result<Attempt, E> {
        let (n, k) = (self.n, self.k);
        let h = to - self.x[0];
        let mut back = [0.0; MAX_ORDER + 1];
        let points = self.x.len().min(k + 1);
        for (b, x) in back.iter_mut().zip(&self.x[..points]) {
            *b = self.x[0] - x;
        }
        let c = step_coefficients(h, &back[..points], k);
        let ns = if size == self.h_old { (self.ns + 1).min(self.k_old + 1) } else { 1 };
        self.weigh();

        // star_i = beta_i phi_i, then the sums star_i + ... + star_k: the differences at `to` of P
        self.sum.fill(0.0);
        for i in (0..k).rev() {
            if n > MANY {
                stop()?;
            }
            let (low, high) = self.star.split_at_mut((i + 1) * n);
            let (now, old) = (&mut low[i * n..], &self.phi[i * n..(i + 1) * n]);
            for ((s, x), a) in self.sum.iter_mut().zip(now.iter_mut()).zip(old) {
                *x = c.beta[i] * a;
                *s += c.g[i] * *x;
            }
            if i + 1 < k {
                for (x, a) in now.iter_mut().zip(&high[..n]) {
                    *x += a;
                }
            }
        }
        for l in 0..n {
            self.p[l] = self.y[l] + (h * self.sum[l] + self.carry[l]);
        }
        if !finite(&self.p) {
            return Ok(Attempt::NotFinite);
        }
        self.calls += 1;
        self.fp.fill(f64::NAN);
        f(to, &self.p, &mut self.fp)?;
        for l in 0..n {
            self.d[l] = self.fp[l] - self.star[l];
        }
        if !finite(&self.d) {
            return Ok(Attempt::NotFinite);
        }
        if test && (0..n).any(|l| self.w[l] == 0.0 && self.d[l] != 0.0) {
            return Ok(Attempt::ZeroWeight);
        }

        // errors at orders k, k-1, k-2 as if the steps were equal
        let ha = h.abs();
        let size_d = if test { self.size(|l| self.d[l]) } else { 0.0 };
        let error = ha * c.gap * size_d;
        let at = |order: usize, m: f64| ha * c.sigma[order] * MOULTON[order] * m;
        let mut e = at(k, size_d);
        let below = |j: usize| at(j, self.size(|l| self.star[j * n + l] + self.d[l]));
        let lower = if test && k > 1 { below(k - 1) } else { 0.0 };
        let mut k_new = k;
        if test && (k > 2 && lower.max(below(k - 2)) <= e || k == 2 && lower <= 0.5 * e) {
            k_new = k - 1;
        }
        if !(error <= 1.0) {
            self.k = k_new;
            // (kept for `refused`: the size of the estimate)
            self.h = e;
            return Ok(Attempt::Refused);
        }

        // corrected value, with what rounding cuts off carried to the next step
        for l in 0..n {
            let a = h * (self.sum[l] + c.g[k] * self.d[l]) + self.carry[l];
            let (y, s) = (self.y[l], self.y[l] + a);
            let b = s - y;
            self.new[l] = s;
            self.sum[l] = (y - (s - b)) + (a - b);
        }
        if !finite(&self.new) {
            return Ok(Attempt::NotFinite);
        }
        self.calls += 1;
        self.fnew.fill(f64::NAN);
        f(to, &self.new, &mut self.fnew)?;
        if !finite(&self.fnew) || (0..n).any(|l| !(self.fnew[l] - self.star[l]).is_finite()) {
            return Ok(Attempt::NotFinite);
        }
        // h times a lower estimate of the Lipschitz constant, from the two values of f at `to`
        let hl = if test {
            let (a, b) = (self.size(|l| self.fnew[l] - self.fp[l]), self.size(|l| self.new[l] - self.p[l]));
            // (a difference of a few rounding units of y says nothing)
            if b * self.rtol > 4e-15 { ha * a / b } else { 0.0 }
        } else {
            0.0
        };

        // the step is taken
        let (low, high) = self.phi.split_at_mut((k + 1) * n);
        for (l, next) in high[..n].iter_mut().enumerate() {
            let (top, last) = (self.fnew[l] - self.star[l], &mut low[k * n + l]);
            (*next, *last) = (top - c.beta[k] * *last, top);
        }
        let (low, top) = low.split_at_mut(k * n);
        for (new, star) in low.chunks_exact_mut(n).zip(self.star.chunks_exact(n)).skip(1) {
            for ((a, s), t) in new.iter_mut().zip(star).zip(&*top) {
                *a = s + t;
            }
        }
        self.phi[..n].copy_from_slice(&self.fnew);
        std::mem::swap(&mut self.before, &mut self.y);
        std::mem::swap(&mut self.y, &mut self.new);
        std::mem::swap(&mut self.carry, &mut self.sum);
        self.x.insert(0, to);
        self.x.truncate(MAX_ORDER + 1);
        (self.k_old, self.h_old, self.ns) = (k, size, ns);
        if !test {
            return Ok(Attempt::Done { error, hl });
        }

        // order and size of the next step
        if k_new < k || k == self.kmax {
            self.phase = false;
        }
        if self.phase {
            self.k = k + 1;
        } else if k_new < k {
            (self.k, e) = (k - 1, lower);
        } else if k < ns && k < self.kmax {
            let higher = ha * MOULTON[k + 1] * self.size(|l| self.phi[(k + 1) * n + l]);
            if k > 1 && lower <= e.min(higher) {
                (self.k, e) = (k - 1, lower);
            } else if higher < if k == 1 { 0.5 * e } else { e } {
                (self.k, e) = (k + 1, higher);
            }
        }
        let twice = 2f64.powi(self.k as i32 + 1);
        self.h = if self.phase || e * twice <= 0.5 {
            2.0 * size
        } else if e <= 0.5 {
            size
        } else {
            size * (0.5 / e).powf(1.0 / (self.k + 1) as f64).clamp(0.5, 0.9)
        };
        Ok(Attempt::Done { error, hl })
    }

    /// After a refused step of size `size`: the next size. `self.h` holds the estimate.
    /// `fails`: how often this step has failed, this time included.
    pub fn refused(&mut self, size: f64, fails: usize, not_finite: bool) {
        self.phase = false;
        self.h_old = 0.0;
        let mut factor = if not_finite { 0.25 } else { 0.5 };
        if fails >= 3 {
            self.k = 1;
            if fails > 3 && !not_finite && self.h > 2.0 {
                factor = (0.5 / self.h).sqrt().max(0.01);
            }
        }
        self.h = size * factor;
    }

    pub fn piece(&self) -> Piece {
        let k = self.k_old;
        Piece::new(&self.x[..=k], &self.phi[..(k + 1) * self.n], &self.before, &self.y)
    }
}
