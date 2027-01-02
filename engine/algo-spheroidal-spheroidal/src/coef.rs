// SPDX-License-Identifier: MIT OR Apache-2.0
//! The characteristic value and the expansion coefficients, enclosed. SPEC.md, "Characteristic value", has the proofs.
use crate::num::{mag_up, Num};
use crate::{Error, Poll};
use sagebrush_ball::Mag;

/// One mode: G = s c^2 with s = 1 (prolate) or -1 (oblate).
#[derive(Clone, Copy, Debug)]
pub struct Mode {
    pub oblate: bool,
    pub m: i64,
    pub n: i64,
    pub c: f64,
}

impl Mode {
    pub fn g(&self) -> f64 {
        if self.oblate { -self.c * self.c } else { self.c * self.c }
    }
    /// 0 or 1, the parity of n - m.
    pub fn odd(&self) -> i64 {
        (self.n - self.m) & 1
    }
    /// Which eigenvalue of its parity.
    pub fn index(&self) -> usize {
        ((self.n - self.m) / 2) as usize
    }
    /// The degree l of coefficient k.
    pub fn l(&self, k: usize) -> i64 {
        self.m + self.odd() + 2 * k as i64
    }
    fn beta(&self, k: usize) -> f64 {
        let (l, m) = (self.l(k) as f64, self.m as f64);
        l * (l + 1.0) + self.g() * ((2.0 * l * (l + 1.0) - 2.0 * m * m - 1.0) / ((2.0 * l - 1.0) * (2.0 * l + 3.0)))
    }
    /// The square of the symmetric off-diagonal entry between k and k + 1.
    fn b2(&self, k: usize) -> f64 {
        let (l, m, g) = (self.l(k) as f64, self.m as f64, self.g());
        let up = (l + 1.0 - m) * (l + 2.0 - m) / ((2.0 * l + 3.0) * (2.0 * l + 5.0));
        let down = (l + m + 1.0) * (l + m + 2.0) / ((2.0 * l + 1.0) * (2.0 * l + 3.0));
        (g * up) * (g * down)
    }
}

/// Row k: beta_k; al couples to k + 1, ga to k - 1 (for the coefficients e = d (2m+r)!/r!); b2 = al_k ga_(k+1).
struct Row<T> {
    beta: T,
    al: T,
    ga: T,
    b2: T,
}

pub struct Coef<T> {
    pub mode: Mode,
    pub p: u64,
    /// Bits wanted in what is cut off.
    pub tb: f64,
    rows: Vec<Row<T>>,
    next_ga: Option<T>,
    /// The characteristic value, an interval that holds it.
    pub mu: T,
    star: usize,
    /// e_k relative to e_star, k = 0 ..= len - 1.
    pub e: Vec<T>,
    /// Upper bound of mu + 0.7 |G|, and |G|, as doubles.
    cc: f64,
    ag: f64,
}

/// Approximate eigenvalue by bisection, and the largest component of its vector.
fn start(md: &Mode, poll: &mut Poll) -> Result<(f64, usize), Error> {
    let g = md.g();
    let base = (md.n * (md.n + 1)) as f64;
    // (DLMF 30.3.4: as a function of G the eigenvalue rises with slope between 0 and 1)
    let (mut lo, mut hi) = (base + g.min(0.0), base + g.max(0.0));
    let need = hi + 1.6 * g.abs() + 1.0;
    let mut k = md.index() + 1;
    while ((md.l(k) * (md.l(k) + 1)) as f64) < need {
        k += 1;
    }
    let size = k + 18;
    let beta: Vec<f64> = (0..size).map(|k| md.beta(k)).collect();
    let b2: Vec<f64> = (0..size).map(|k| md.b2(k)).collect();
    let tiny = 1e-290;
    let step = |x: f64| if x == 0.0 { tiny } else { x };
    let below = |mu: f64| {
        let mut count = 0;
        let mut q = step(beta[0] - mu);
        count += (q < 0.0) as usize;
        for k in 1..size {
            q = step(beta[k] - mu - b2[k - 1] / q);
            count += (q < 0.0) as usize;
        }
        count
    };
    let pad = 1e-9 * (lo.abs() + hi.abs());
    lo -= pad;
    hi += pad;
    for _ in 0..80 {
        poll.ticks(size as u64)?;
        let mid = 0.5 * (lo + hi);
        if mid <= lo || mid >= hi {
            break;
        }
        if below(mid) > md.index() {
            hi = mid;
        } else {
            lo = mid;
        }
    }
    let mu = 0.5 * (lo + hi);
    // the twisted pivot is smallest where the vector is largest
    let mut up = vec![0.0; size];
    up[size - 1] = step(beta[size - 1] - mu);
    for k in (0..size - 1).rev() {
        up[k] = step(beta[k] - mu - b2[k] / up[k + 1]);
    }
    let (mut best, mut star, mut q) = (f64::INFINITY, md.index(), 0.0);
    for k in 0..size {
        q = step(if k == 0 { beta[0] - mu } else { beta[k] - mu - b2[k - 1] / q });
        let t = (q + up[k] - (beta[k] - mu)).abs();
        if t < best {
            best = t;
            star = k;
        }
    }
    Ok((mu, star))
}

impl<T: Num> Coef<T> {
    /// `first`: a better start than doubles have.
    pub fn new(mode: Mode, p: u64, tb: f64, first: Option<T>, poll: &mut Poll) -> Result<Self, Error> {
        let (mu, star) = start(&mode, poll)?;
        let ag = mode.g().abs() * (1.0 + 1e-9);
        let mut s = Coef { mode, p, tb, rows: vec![], next_ga: None, mu: first.unwrap_or_else(|| T::from_f64(mu)), star, e: vec![], cc: 0.0, ag };
        let top = s.set_top();
        // the backward continued fraction forgets its start by b^2/q^2 a step
        let size = s.length(top, s.tb + 15.0, |s, l| (0.3 * s.ag / s.q_low(l)).powi(2));
        s.solve(size, poll)?;
        Ok(s)
    }

    /// Fix the bound for mu used in all tails; the first row from which the tail is under control.
    fn set_top(&mut self) -> usize {
        let mu = self.mu.approx();
        self.cc = mu + 0.7 * self.ag + 1e-9 * (mu.abs() + self.ag) + 1e-6;
        self.top()
    }

    /// Lower bound of the tail's pivot at degree l: l(l+1) - mu - 0.7 |G|.
    pub fn q_low(&self, l: i64) -> f64 {
        (l * (l + 1)) as f64 - self.cc
    }

    /// The first k >= from at which the product of the ratios has fallen by `bits`.
    pub fn length(&self, from: usize, bits: f64, ratio: impl Fn(&Self, i64) -> f64) -> usize {
        let (mut k, mut got) = (from, 0.0);
        while got < bits {
            let r = ratio(self, self.mode.l(k));
            if r < 0.95 {
                got -= r.max(1e-300).log2();
            }
            k += 1;
        }
        k
    }
    /// The first row with l(l+1) >= mu + 1.6 |G| + 1: from there on every pivot is at least 0.9 |G|.
    pub fn top(&self) -> usize {
        let mut k = self.star + 1;
        while self.q_low(self.mode.l(k)) < 0.9 * self.ag + 1.0 {
            k += 1;
        }
        k
    }

    fn rows_to(&mut self, len: usize, poll: &mut Poll) -> Result<(), Error> {
        let (m, p) = (self.mode.m, self.p);
        let c = T::from_f64(self.mode.c);
        let g = c.mul(&c, p);
        let g = if self.mode.oblate { g.neg() } else { g };
        self.rows.reserve_exact(len.saturating_sub(self.rows.len()));
        for k in self.rows.len()..len {
            poll.tick(p)?;
            let l = self.mode.l(k);
            let frac = |a: i64, b: i64| g.mul_i(a, p).div_i(b, p);
            let beta = T::from_i64(l * (l + 1)).add(&frac(2 * l * (l + 1) - 2 * m * m - 1, (2 * l - 1) * (2 * l + 3)), p);
            let al = frac((l + 1 - m) * (l + 2 - m), (2 * l + 3) * (2 * l + 5));
            let ga_next = frac((l + m + 2) * (l + m + 1), (2 * l + 1) * (2 * l + 3));
            let b2 = al.mul(&ga_next, p);
            let ga = if k == 0 { T::zero() } else { self.next_ga.take().unwrap_or_else(T::zero) };
            self.next_ga = Some(ga_next);
            self.rows.push(Row { beta, al, ga, b2 });
        }
        Ok(())
    }

    /// The pivots at mu: from the top for k < star, from infinity for k > star, and the last one at star.
    fn pivots(&self, mu: &T, poll: &mut Poll) -> Result<Vec<T>, Error> {
        let (p, len) = (self.p, self.rows.len());
        let diag = |k: usize| self.rows[k].beta.sub(mu, p);
        let mut q: Vec<T> = Vec::with_capacity(len);
        for k in 0..self.star {
            poll.tick(p)?;
            let d = diag(k);
            q.push(if k == 0 { d } else { d.sub(&self.rows[k - 1].b2.div(&q[k - 1], p), p) });
        }
        // the infinite rest lowers the last pivot by 0 to 0.1 |G|
        let twentieth = mag_up(self.ag).div_u64(20);
        let shift = T::from_f64(self.ag).div_i(20, p).mid();
        let mut down = Vec::with_capacity(len - self.star);
        down.push(diag(len - 1).sub(&shift, p).widen(twentieth));
        for k in (self.star + 1..len - 1).rev() {
            poll.tick(p)?;
            let v = diag(k).sub(&self.rows[k].b2.div(&down[down.len() - 1], p), p);
            down.push(v);
        }
        let mut last = diag(self.star).sub(&self.rows[self.star].b2.div(&down[down.len() - 1], p), p);
        if self.star > 0 {
            last = last.sub(&self.rows[self.star - 1].b2.div(&q[self.star - 1], p), p);
        }
        q.push(last);
        q.extend(down.into_iter().rev());
        Ok(q)
    }

    fn solve(&mut self, size: usize, poll: &mut Poll) -> Result<(), Error> {
        self.rows_to(size + 1, poll)?;
        let p = self.p;
        let mut mu = self.mu.mid();
        let mut delta = Mag::INF;
        for _ in 0..14 {
            let q = self.pivots(&mu, poll)?;
            let last = &q[self.star];
            // an eigenvalue lies within |last| of mu
            if last.hi() < delta {
                delta = last.hi();
                self.mu = mu.widen(delta);
            }
            if last.sign() == 0 || last.hi() <= mu.hi().mul_2exp(-(self.tb as i64) - 20) {
                break;
            }
            // Newton: the derivative is -(1 + sum of the squared other components)
            let (mut sum, mut t) = (T::from_i64(1), T::from_i64(1));
            for k in (0..self.star).rev() {
                poll.tick(p)?;
                t = t.mul(&self.rows[k].b2, p).div(&q[k].mul(&q[k], p), p);
                sum = sum.add(&t, p);
            }
            t = T::from_i64(1);
            for k in self.star + 1..q.len() {
                poll.tick(p)?;
                t = t.mul(&self.rows[k - 1].b2, p).div(&q[k].mul(&q[k], p), p);
                sum = sum.add(&t, p);
            }
            mu = mu.add(&last.div(&sum, p), p).mid();
        }
        self.set_top();
        self.vector(poll)
    }

    /// All coefficients at the enclosed characteristic value; checks which eigenvalue it is.
    fn vector(&mut self, poll: &mut Poll) -> Result<(), Error> {
        let p = self.p;
        let q = self.pivots(&self.mu, poll)?;
        let mut negative = 0;
        // (the slack in `cc` covers a radius of 10^-7)
        let mut sure = self.mu.rad() <= mag_up(1e-7) && self.q_low(self.mode.l(q.len() - 1)) >= 0.9 * self.ag;
        for (k, v) in q.iter().enumerate() {
            if k != self.star {
                negative += (v.sign() < 0) as usize;
                sure &= v.sign() != 0;
            }
        }
        sure &= negative == self.mode.index();
        let len = q.len();
        let mut e = vec![T::from_i64(1); len];
        for k in (0..self.star).rev() {
            poll.tick(p)?;
            e[k] = e[k + 1].mul(&self.rows[k].al, p).div(&q[k], p).neg();
        }
        for k in self.star + 1..len {
            poll.tick(p)?;
            e[k] = e[k - 1].mul(&self.rows[k].ga, p).div(&q[k], p).neg();
        }
        if !sure {
            let all = T::zero().widen(Mag::INF);
            self.mu = all.clone();
            e.iter_mut().for_each(|v| *v = all.clone());
        }
        self.e = e;
        Ok(())
    }

    /// Have at least the coefficients 0 ..= k.
    pub fn reach(&mut self, k: usize, poll: &mut Poll) -> Result<(), Error> {
        if k >= self.e.len() {
            self.rows_to(k + 1, poll)?;
            self.vector(poll)?;
        }
        Ok(())
    }

    /// Upper bound of |e_(k+1)/e_k| at the degree l of k, for this and (being smaller there) all later k.
    pub fn ratio(&self, l: i64) -> f64 {
        let (lf, m) = (l as f64, self.mode.m as f64);
        (lf + m + 2.0) / (2.0 * lf + 3.0) * ((lf + m + 1.0) / (2.0 * lf + 1.0)) * self.ag / self.q_low(l + 2)
    }
}
