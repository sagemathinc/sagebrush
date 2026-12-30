// SPDX-License-Identifier: MIT OR Apache-2.0
//! Values of the angular and radial functions as intervals, at one working precision. SPEC.md, "Method", has every
//! formula and the proof of every tail bound used here.
use crate::coef::{Coef, Mode};
use crate::num::{ln, mag_lg, mag_pow, mag_up, sin_cos, Num};
use crate::{Error, Poll};
use sagebrush_ball::Mag;

/// Value and derivative.
pub type Pair<T> = (T, T);

/// Below this x the second radial function comes from a local series matched at the anchor.
const NEAR: f64 = 1.5;
pub const ANCHOR_PRO: f64 = 1.75;
pub const ANCHOR_OBL: f64 = 1.6;
/// Centre of the oblate Taylor series.
const CENTRE: f64 = 0.8;
/// The prolate local series: |c_k| <= bound THETA^k; THETA (ANCHOR_PRO - 1)/2 = 0.5625.
const THETA: f64 = 1.5;

/// q/(1-q) for the ratio q of a geometric tail.
fn geo(q: f64) -> Mag {
    if q < 1.0 - 1e-6 { mag_up(q / (1.0 - q)) } else { Mag::INF }
}

/// log2 |c| + k log2 t, roughly.
fn size<T: Num>(c: &T, k: usize, lt: f64) -> f64 {
    mag_lg(c.hi()) + k as f64 * lt
}

/// sum over k of c_k t^k, with |c_k| <= bound theta^k for every k, and <= end theta^k for those not stored.
struct Series<T> {
    c: Vec<T>,
    bound: Mag,
    end: Mag,
    theta: f64,
}

impl<T: Num> Series<T> {
    /// The sum and its derivative at an exact t with |t| theta < 1.
    fn eval(&self, t: &T, p: u64, tb: f64, poll: &mut Poll) -> Result<Pair<T>, Error> {
        let ta = t.approx().abs() * (1.0 + 1e-9);
        let q = self.theta * ta;
        // how many terms: until what is left is 2^-tb of the largest
        let (lt, lq) = (ta.max(1e-300).log2(), q.max(1e-300).log2());
        let (mut n, mut best) = (2, f64::MIN);
        while n < self.c.len() {
            best = best.max(size(&self.c[n - 2], n - 2, lt));
            if mag_lg(self.bound) + n as f64 * lq + (n as f64).log2() < best - tb - 4.0 {
                break;
            }
            n += 1;
        }
        let (mut s, mut d, mut pw) = (T::zero(), T::zero(), T::from_i64(1));
        for k in 0..n {
            poll.tick(p)?;
            if let Some(v) = self.c.get(k) {
                s = s.add(&v.mul(&pw, p), p);
            }
            if let (Some(v), true) = (self.c.get(k + 1), k + 1 < n) {
                d = d.add(&v.mul(&pw, p).mul_i(k as i64 + 1, p), p);
            }
            pw = pw.mul(t, p);
        }
        // sum_{j>=n} q^j = q^n/(1-q), sum_{j>=n} j q^(j-1) <= n q^(n-1)/(1-q)^2
        let inv = if q < 1.0 - 1e-6 { mag_up(1.0 / (1.0 - q)) } else { Mag::INF };
        let qm = t.hi().mul(mag_up(self.theta));
        let bound = if n >= self.c.len() { self.end } else { self.bound };
        let low = bound.mul(mag_pow(qm, n as u64 - 1)).mul(inv);
        let s = s.widen(low.mul(qm));
        let d = d.widen(low.mul(inv).mul_u64(n as u64).mul(mag_up(self.theta)));
        Ok((s, d))
    }
}

enum Near<T> {
    /// w^(m/2) R2 = (al + be_log L) H + be g, w = t (1+t), L = ln(t/(1+t)), t = (x-1)/2.
    Pro { h: Series<T>, g: Series<T>, al: T, be_log: T, be: T },
    /// (1+x^2)^(-m/2) R2 = f(x - CENTRE).
    Obl(Series<T>),
}

pub struct Eval<T> {
    p: u64,
    tb: f64,
    md: Mode,
    pub co: Coef<T>,
    norm: Option<T>,
    near: Option<Near<T>>,
}

impl<T: Num> Eval<T> {
    pub fn new(md: Mode, p: u64, tb: f64, first: Option<T>, poll: &mut Poll) -> Result<Self, Error> {
        Ok(Eval { p, tb, md, co: Coef::new(md, p, tb, first, poll)?, norm: None, near: None })
    }

    // ---------------------------------------------------------------- angular

    /// What the terms after k = len - 1 can add to sum e u, sum e u', sum e u''.
    fn angular_tails(&self, k: usize) -> [Mag; 3] {
        let (l, m) = (self.md.l(k) as f64, self.md.m as f64);
        let e = self.co.e[k].hi();
        let r = self.co.ratio(self.md.l(k));
        let d1 = (l - m) * (l + m + 1.0) / (2.0 * (m + 1.0));
        let d2 = d1 * (l - m - 1.0) * (l + m + 2.0) / (2.0 * (m + 2.0));
        let g1 = Self::growth1(l, m);
        [e.mul(geo(r)), e.mul(mag_up(d1)).mul(geo(r * g1)), e.mul(mag_up(d2)).mul(geo(r * Self::growth2(l, m)))]
    }
    /// u_(l+2)'(1)/u_l'(1), and the same for the second derivative.
    fn growth1(l: f64, m: f64) -> f64 {
        (l + 2.0 - m) * (l + m + 3.0) / ((l - m) * (l + m + 1.0))
    }
    fn growth2(l: f64, m: f64) -> f64 {
        Self::growth1(l, m) * (l + 1.0 - m) * (l + m + 4.0) / ((l - m - 1.0) * (l + m + 2.0))
    }

    /// The last coefficient the angular sums use.
    fn angular_length(&mut self, poll: &mut Poll) -> Result<usize, Error> {
        let from = self.co.top().max(2);
        let m = self.md.m as f64;
        let k = self.co.length(from, self.tb, |s, l| s.ratio(l) * Self::growth2(l as f64, m));
        self.co.reach(k, poll)?;
        Ok(k)
    }

    /// The factor that turns sum e u (u = 1 at x = 1) into Flammer's normalisation at x = 0.
    fn norm(&mut self, k: usize, poll: &mut Poll) -> Result<T, Error> {
        if let Some(v) = &self.norm {
            return Ok(v.clone());
        }
        let (p, m, n, odd) = (self.p, self.md.m, self.md.n, self.md.odd());
        // u_l(0) (even) or u_l'(0) (odd)
        let mut u = T::from_i64(1);
        let mut s = T::zero();
        for i in 0..=k {
            poll.tick(p)?;
            s = s.add(&self.co.e[i].mul(&u, p), p);
            let l = self.md.l(i);
            // even: from u_(l+1+1)(0) = -(l+1-m)/(l+m+2) u_l(0); odd: -(l+2-m)/(l+m+1)
            u = u.mul_i(-(l + 1 + odd - m), p).div_i(l + m + 2 - odd, p);
        }
        s = s.widen(self.angular_tails(k)[odd as usize]);
        // P_n^m(0) = (-1)^j (n+m-1)!!/(n-m)!!; its derivative for n-m odd is (-1)^j (n+m)!!/(n-m-1)!!
        let (mut a, mut b) = (n + m - 1 + odd, n - m - odd);
        let mut v = T::from_i64(if self.md.index() % 2 == 0 { 1 } else { -1 });
        while a > 1 || b > 1 {
            poll.tick(p)?;
            if a > 1 {
                v = v.mul_i(a, p);
            }
            if b > 1 {
                v = v.div_i(b, p);
            }
            a -= 2;
            b -= 2;
        }
        let v = v.div(&s, p);
        self.norm = Some(v.clone());
        Ok(v)
    }

    /// For 0 <= x <= 1: phi and phi' with S = (1-x^2)^(m/2) phi.
    pub fn angular_core(&mut self, x: f64, poll: &mut Poll) -> Result<Pair<T>, Error> {
        let k = self.angular_length(poll)?;
        let norm = self.norm(k, poll)?;
        let (p, m, odd) = (self.p, self.md.m, self.md.odd());
        let xt = T::from_f64(x);
        // u_m = 1, (l+m+1) u_(l+1) = (2l+1) x u_l - (l-m) u_(l-1), and its derivative
        let (mut a, mut b) = (T::zero(), T::from_i64(1));
        let (mut da, mut db) = (T::zero(), T::zero());
        let (mut s, mut d) = (T::zero(), T::zero());
        let last = self.md.l(k);
        for l in m..=last {
            poll.tick(p)?;
            if (l - m) & 1 == odd {
                let e = &self.co.e[((l - m) / 2) as usize];
                s = s.add(&e.mul(&b, p), p);
                d = d.add(&e.mul(&db, p), p);
            }
            let next = b.mul(&xt, p).mul_i(2 * l + 1, p).sub(&a.mul_i(l - m, p), p).div_i(l + m + 1, p);
            let dnext = b.add(&db.mul(&xt, p), p).mul_i(2 * l + 1, p).sub(&da.mul_i(l - m, p), p).div_i(l + m + 1, p);
            a = std::mem::replace(&mut b, next);
            da = std::mem::replace(&mut db, dnext);
        }
        // the sum that is odd in x is also at most |x| times the bound of the next derivative
        let [t0, t1, t2] = self.angular_tails(k);
        let ax = xt.hi();
        let less = |a: Mag, b: Mag| if a < b { a } else { b };
        if odd == 1 {
            s = s.widen(less(t0, t1.mul(ax)));
            d = d.widen(t1);
        } else {
            s = s.widen(t0);
            d = d.widen(less(t1, t2.mul(ax)));
        }
        Ok((s.mul(&norm, p), d.mul(&norm, p)))
    }

    /// 0 <= x < 1.
    pub fn angular(&mut self, x: f64, poll: &mut Poll) -> Result<Pair<T>, Error> {
        let (s, d) = self.angular_core(x, poll)?;
        let (p, m) = (self.p, self.md.m);
        let one = T::from_i64(1);
        let xt = T::from_f64(x);
        let w = one.sub(&xt, p).mul(&one.add(&xt, p), p);
        let f = half_power(&w, m, p);
        let d = if m == 0 { d } else { d.sub(&s.mul(&xt, p).mul_i(m, p).div(&w, p), p) };
        Ok((s.mul(&f, p), d.mul(&f, p)))
    }

    // ---------------------------------------------------------------- radial, by Bessel functions

    /// x^2 - 1 (prolate) or x^2 + 1 (oblate).
    fn quad(&self, x: &T) -> T {
        let p = self.p;
        let one = T::from_i64(1);
        if self.md.oblate {
            x.mul(x, p).add(&one, p)
        } else {
            x.sub(&one, p).mul(&x.add(&one, p), p)
        }
    }

    /// sum e = the normaliser of both radial functions.
    fn total(&self, poll: &mut Poll) -> Result<T, Error> {
        let k = self.co.e.len() - 1;
        let mut s = T::zero();
        for e in &self.co.e {
            poll.tick(self.p)?;
            s = s.add(e, self.p);
        }
        Ok(s.widen(self.co.e[k].hi().mul(geo(self.co.ratio(self.md.l(k))))))
    }

    /// sum (-1)^(k-j) e_k [(l-m)/x f_l - c f_(l+1)] and sum (-1)^(k-j) e_k f_l, both over sum e.
    fn bessel_sums(&self, f: &[T], k: usize, x: &T, tails: Pair2, poll: &mut Poll) -> Result<Pair<T>, Error> {
        let p = self.p;
        let c = T::from_f64(self.md.c);
        let ix = T::from_i64(1).div(x, p);
        let (mut s, mut a, mut b) = (T::zero(), T::zero(), T::zero());
        for i in 0..=k {
            poll.tick(p)?;
            let l = self.md.l(i) as usize;
            let e = if (i + self.md.index()) % 2 == 0 { self.co.e[i].clone() } else { self.co.e[i].neg() };
            let v = e.mul(&f[l], p);
            a = a.add(&v.mul_i(l as i64 - self.md.m, p), p);
            s = s.add(&v, p);
            b = b.add(&e.mul(&f[l + 1], p), p);
        }
        let d = a.mul(&ix, p).sub(&b.mul(&c, p), p);
        let total = self.total(poll)?;
        Ok((s.widen(tails.0).div(&total, p), d.widen(tails.1).div(&total, p)))
    }

    /// From sums to R and R': the factor ((x^2 -+ 1)/x^2)^(m/2) and its derivative (its part -m/x is in the sums).
    fn finish(&self, x: &T, (s, d): Pair<T>) -> Pair<T> {
        let (p, m) = (self.p, self.md.m);
        if m == 0 {
            return (s, d);
        }
        let w = self.quad(x);
        let f = half_power(&w.div(&x.mul(x, p), p), m, p);
        let r = s.mul(&f, p);
        let d = d.mul(&f, p).add(&r.mul(x, p).mul_i(m, p).div(&w, p), p);
        (r, d)
    }

    fn first_sums(&mut self, x: &T, poll: &mut Poll) -> Result<Pair<T>, Error> {
        let p = self.p;
        let grow = |l: i64| 1.0 + 7.0 / (3.0 * l as f64 + 1.0);
        let k = self.co.length(self.co.top().max(1), self.tb, |s, l| s.ratio(l) * grow(l));
        self.co.reach(k, poll)?;
        let c = T::from_f64(self.md.c);
        let z = c.mul(x, p);
        let l = self.md.l(k);
        let j = bessel_j(&z, l as usize + 1, p, self.tb, poll)?;
        // |j| <= 1 always, and j falls in l from l = z on
        let top = if l as f64 >= z.approx() * (1.0 + 1e-9) { j[l as usize].hi() } else { Mag::from_u64(1) };
        let e = self.co.e[k].hi().mul(top);
        let r = self.co.ratio(l);
        let slope = Mag::from_u64(l as u64).div(x.lo()).add(c.hi());
        self.bessel_sums(&j, k, x, (e.mul(geo(r)), e.mul(slope).mul(geo(r * grow(l)))), poll)
    }

    /// First kind; x > 1 (prolate; or x = 1 if m = 0), x > 0 (oblate).
    pub fn first(&mut self, x: f64, poll: &mut Poll) -> Result<Pair<T>, Error> {
        let x = T::from_f64(x);
        let s = self.first_sums(&x, poll)?;
        Ok(self.finish(&x, s))
    }

    /// The limit of R1 ((x^2-1)/x^2)^(-m/2) at x = 1.
    pub fn first_at_one(&mut self, poll: &mut Poll) -> Result<T, Error> {
        Ok(self.first_sums(&T::from_i64(1), poll)?.0)
    }

    /// Oblate, x = 0: R1 (n - m even) or R1' (odd); the other one is 0.
    pub fn first_at_zero(&mut self, poll: &mut Poll) -> Result<T, Error> {
        let p = self.p;
        let k = self.co.length(self.co.top(), self.tb, |s, l| s.ratio(l));
        self.co.reach(k, poll)?;
        // j_l(c x)/x^l -> c^l/(2l+1)!!, l = m or m + 1; only k = 0 is left
        let l = self.md.l(0);
        let mut v = self.co.e[0].div(&self.total(poll)?, p).mul(&T::from_f64(self.md.c).pow(l as u64, p), p);
        for i in 1..=l {
            poll.tick(p)?;
            v = v.div_i(2 * i + 1, p);
        }
        Ok(if self.md.index() % 2 == 0 { v } else { v.neg() })
    }

    /// An upper bound for the ratio of the terms of the second kind's series two degrees apart, at l and all later ones.
    fn second_ratio(co: &Coef<T>, md: &Mode, x: f64, l: i64) -> f64 {
        let (lf, m, c) = (l as f64, md.m as f64, md.c);
        let (n, ll, q) = ((lf + m + 1.0) * (lf + m + 2.0), (lf + 2.0) * (lf + 3.0), co.q_low(l + 2));
        let any = c / q.sqrt() + 2.0 / x * (ll / q).max(1.0).sqrt();
        let any = n / ((2.0 * lf + 1.0) * (2.0 * lf + 3.0)) * any * any;
        let r = if lf >= c * x * (1.0 + 1e-9) + 2.0 {
            any.min((n / ll).max(1.0) * (ll / q).max(1.0) / x / x)
        } else {
            any
        };
        r * (1.0 + 6.0 / (3.0 * lf + 1.0))
    }

    /// Second kind for x >= 1.5 by its series.
    fn second_far(&mut self, x: f64, poll: &mut Poll) -> Result<Pair<T>, Error> {
        let (p, md) = (self.p, self.md);
        let k = self.co.length(self.co.top().max(1), self.tb, |s, l| Self::second_ratio(s, &md, x, l));
        self.co.reach(k, poll)?;
        let xt = T::from_f64(x);
        let c = T::from_f64(md.c);
        let z = c.mul(&xt, p);
        let l = md.l(k);
        let y = bessel_y(&z, l as usize + 1, p, poll)?;
        let e = self.co.e[k].hi().mul(y[l as usize].hi().max(y[l as usize - 1].hi()));
        let g = geo(Self::second_ratio(&self.co, &md, x, l));
        let slope = Mag::from_u64(3 * l as u64 + 1).div(xt.lo()).add(c.hi());
        let s = self.bessel_sums(&y, k, &xt, (e.mul(g), e.mul(slope).mul(g)), poll)?;
        Ok(self.finish(&xt, s))
    }

    /// Second kind; x > 1 (prolate), x >= 0 (oblate).
    pub fn second(&mut self, x: f64, poll: &mut Poll) -> Result<Pair<T>, Error> {
        // (from x = 1.1 on the series also does for large n, where the local one loses 2 n arcosh(x) / ln 2 bits)
        if x >= NEAR || (!self.md.oblate && x >= 1.1 && self.md.n > 30) {
            return self.second_far(x, poll);
        }
        if self.near.is_none() {
            self.near = if self.md.oblate { self.near_oblate(poll)? } else { self.near_prolate(poll)? };
        }
        let (p, m, tb) = (self.p, self.md.m, self.tb);
        let xt = T::from_f64(x);
        Ok(match &self.near {
            Some(Near::Pro { h, g, al, be_log, be }) => {
                let t = xt.sub(&T::from_i64(1), p).shl(-1);
                let (hv, hd) = h.eval(&t, p, tb, poll)?;
                let (gv, gd) = g.eval(&t, p, tb, poll)?;
                let t1 = t.add(&T::from_i64(1), p);
                let w = t.mul(&t1, p);
                let q = al.add(&be_log.mul(&ln(&t.div(&t1, p), p, poll)?, p), p);
                // r = w^(m/2) R2 and its derivative in t (dL/dt = 1/w)
                let r = q.mul(&hv, p).add(&be.mul(&gv, p), p);
                let d = q.mul(&hd, p).add(&be_log.mul(&hv, p).div(&w, p), p).add(&be.mul(&gd, p), p);
                let slope = t.shl(1).add(&T::from_i64(1), p).mul_i(m, p).div(&w, p).shl(-1);
                let f = half_power(&w, m, p);
                (r.div(&f, p), d.sub(&r.mul(&slope, p), p).div(&f, p).shl(-1))
            }
            Some(Near::Obl(s)) => {
                let (v, d) = s.eval(&xt.sub(&T::from_f64(CENTRE), p), p, tb, poll)?;
                let w = self.quad(&xt);
                let f = half_power(&w, m, p);
                let d = d.add(&v.mul(&xt, p).mul_i(m, p).div(&w, p), p);
                (v.mul(&f, p), d.mul(&f, p))
            }
            None => (T::zero().widen(Mag::INF), T::zero().widen(Mag::INF)),
        })
    }

    /// The two solutions at x = 1 as series in t = (x-1)/2: H, g and the weight a of the logarithm.
    fn series_prolate(&self, poll: &mut Poll) -> Result<(Series<T>, Series<T>, T), Error> {
        let (p, m) = (self.p, self.md.m);
        let c = T::from_f64(self.md.c);
        let c2 = c.mul(&c, p);
        let lam = c2.sub(&self.co.mu, p);
        let c4 = c2.shl(2);
        let (la, ca) = (lam.hi(), c4.hi());
        let lt = ((ANCHOR_PRO - 1.0) / 2.0).log2();
        let zero = T::zero();
        let mu = m as usize;
        // H = sum h_k t^k from h_m = 1; u = H/w, u_(m-1) = 1; g with a logarithm of weight a
        let mut h = vec![zero.clone(); mu + 1];
        h[mu] = T::from_i64(1);
        let mut g = vec![T::from_i64(if m == 0 { 0 } else { 1 })];
        let mut a = T::from_i64(1);
        // u_(k-2), u_(k-1)
        let mut u2;
        let mut u1 = zero.clone();
        let (mut most_h, mut most_g) = (f64::MIN, f64::MIN);
        let mut k = 0usize;
        let kappa;
        loop {
            poll.tick(p)?;
            let ki = k as i64;
            let at = |v: &[T], back: usize| if back <= k { v[k - back].clone() } else { zero.clone() };
            // ((k-m)(k-m+1) - lambda + c^2) v_k + 4 c^2 (v_(k-1) + v_(k-2))
            let lead = T::from_i64((ki - m) * (ki - m + 1)).add(&lam, p);
            let rest = |v: &[T]| lead.mul(&at(v, 0), p).add(&c4.mul(&at(v, 1).add(&at(v, 2), p), p), p);
            let down = |v: T| v.div_i(-(ki + 1), p).div_i(ki + 1 - m, p);
            if ki + 1 > m {
                let next = down(rest(&h));
                h.push(next);
            }
            // u_k = h_(k+1) - u_(k-1)
            let u0 = if ki + 1 >= m && m > 0 { h[k + 1].sub(&u1, p) } else { zero.clone() };
            let gr = rest(&g);
            if ki + 1 == m {
                a = gr.div_i(-m, p);
                g.push(zero.clone());
            } else if ki + 1 < m {
                g.push(down(gr));
            } else {
                let log = h[k + 1].mul_i(2 * (ki + 1), p).sub(&u0.add(&u1.shl(1), p).mul_i(m, p), p);
                g.push(down(gr.add(&a.mul(&log, p), p)));
            }
            u2 = std::mem::replace(&mut u1, u0);
            k += 1;
            most_h = most_h.max(size(&h[k], k, lt));
            most_g = most_g.max(size(&g[k], k, lt));
            if k < mu + 8 {
                continue;
            }
            // |v_(j+1)| <= kappa max(|v_j|/THETA, ...) THETA^(j+1) from here on
            let den = (k + 1) as f64 * (k + 1 - mu) as f64;
            let kap = (1.0 + mag_f(la) / den) / THETA + mag_f(ca) / den * (1.0 / THETA + 1.0) / (THETA * THETA);
            let small = size(&h[k], k, lt) < most_h - self.tb && size(&g[k], k, lt) < most_g - self.tb;
            if kap <= 0.9 && small {
                kappa = kap;
                break;
            }
        }
        let back = Mag::from_u64(1).div(Mag::from_u64(3).mul_2exp(-1));
        let scaled = |v: &T, k: usize| v.hi().mul(mag_pow(back, k as u64));
        let last3 = |v: &[T]| (0..3).fold(Mag::ZERO, |b, i| b.max(scaled(&v[k - i], k - i)));
        let grows = kappa >= 0.95;
        let bh = if grows { Mag::INF } else { last3(&h) };
        // |u_k| <= bu THETA^k: from u_k = h_(k+1) - u_(k-1), bu (1 - 1/THETA) >= THETA bh
        let bu = bh.mul(mag_up(THETA * THETA / (THETA - 1.0))).max(scaled(&u1, k - 1)).max(scaled(&u2, k - 2));
        let km = k as u64 + 1 - m as u64;
        let extra = bh.mul_2exp(1).div_u64(km).add(bu.mul_u64(m as u64).mul(mag_up(1.0 / THETA + 2.0 / (THETA * THETA))).div_u64((k as u64 + 1) * km));
        let bg = last3(&g).max(a.hi().mul(extra).mul(if grows { Mag::INF } else { mag_up(1.0 / (1.0 - kappa)) }));
        let h = Series { bound: stored(&h, bh, back), end: bh, c: h, theta: THETA };
        let g = Series { bound: stored(&g, bg, back), end: bg, c: g, theta: THETA };
        Ok((h, g, a))
    }

    /// The same, matched to R2 at the anchor.
    fn near_prolate(&mut self, poll: &mut Poll) -> Result<Option<Near<T>>, Error> {
        let (p, m) = (self.p, self.md.m);
        let (r, rd) = self.second_far(ANCHOR_PRO, poll)?;
        if r.hi().is_inf() || rd.hi().is_inf() {
            return Ok(None);
        }
        let (h, g, a) = self.series_prolate(poll)?;
        // at the anchor: U = w^(-m/2) H, V = w^(-m/2) g + a U L; w (U V' - U' V) = -m, or 1 for m = 0
        let x = T::from_f64(ANCHOR_PRO);
        let t = x.sub(&T::from_i64(1), p).shl(-1);
        let t1 = t.add(&T::from_i64(1), p);
        let w = t.mul(&t1, p);
        let l = ln(&t.div(&t1, p), p, poll)?;
        let f = half_power(&w, m, p);
        let slope = t.shl(1).add(&T::from_i64(1), p).mul_i(m, p).div(&w, p).shl(-1);
        let (hv, hd) = h.eval(&t, p, self.tb, poll)?;
        let (gv, gd) = g.eval(&t, p, self.tb, poll)?;
        let u = hv.div(&f, p);
        let ud = hd.sub(&hv.mul(&slope, p), p).div(&f, p);
        let v = gv.div(&f, p).add(&a.mul(&u, p).mul(&l, p), p);
        let vd = gd.sub(&gv.mul(&slope, p), p).div(&f, p).add(&a.mul(&ud.mul(&l, p).add(&u.div(&w, p), p), p), p);
        let rt = rd.shl(1);
        let sigma = if m == 0 { 1 } else { -m };
        let cross = |a: &T, ad: &T, b: &T, bd: &T| a.mul(bd, p).sub(&ad.mul(b, p), p).mul(&w, p).div_i(sigma, p);
        let al = cross(&r, &rt, &v, &vd);
        let be = cross(&u, &ud, &r, &rt);
        Ok(Some(Near::Pro { h, g, al, be_log: be.mul(&a, p), be }))
    }

    /// The two solutions f of the equation of (1+x^2)^(-m/2) R2 with (value, slope) = (1, 0) and (0, 1) at CENTRE.
    fn taylor_oblate(&self, poll: &mut Poll) -> Result<[Series<T>; 2], Error> {
        let (p, m) = (self.p, self.md.m);
        let a = T::from_f64(CENTRE);
        let one = T::from_i64(1);
        let aa = a.mul(&a, p).add(&one, p);
        let iaa = one.div(&aa, p);
        let c = T::from_f64(self.md.c);
        let c2 = c.mul(&c, p);
        let lam = c2.mul(&a.mul(&a, p), p).sub(&self.co.mu, p);
        let c2a = c2.mul(&a, p).shl(1);
        let h = T::from_f64(ANCHOR_OBL).sub(&a, p);
        let lh = h.approx().log2();
        // The recurrence runs on midpoints; the
        // error is bounded in the norm N of SPEC.md, in which the recurrence contracts. (Intervals alone would lose
        // most of a bit a term, because the recurrence has two complex roots.)
        let mut f = [vec![one.clone(), T::zero()], vec![T::zero(), one.clone()]];
        let mut err = [vec![Mag::ZERO], vec![Mag::ZERO]];
        let mut most = [f64::MIN; 2];
        // doubles for the bounds, all rounded up
        let (av, hv) = (CENTRE, ANCHOR_OBL - CENTRE);
        let aav = av * av + 1.0;
        let root = aav.sqrt();
        let (cv, mf) = (self.md.c, m as f64);
        let shift = mag_f(lam.add(&T::from_i64(m * (m + 1) - 2), p).hi());
        // the four weights of the terms that disturb the constant recurrence, at step k
        let weights = |k: f64| {
            let den = (k + 1.0) * (k + 2.0);
            let p2 = (2.0 * (mf - 1.0).abs() * k + shift) / den;
            [2.0 * av * (mf - 1.0).abs() / (k + 2.0), p2, 2.0 * av * cv * cv / den, cv * cv / den]
        };
        let theta_at = |k: f64| {
            let (t, w) = (1.0 / root, weights(k));
            t * (1.0 + w[0] + w[1] / t + w[2] / (t * t) + w[3] / (t * t * t)) * (1.0 + 1e-9)
        };
        let (up_root, down_root) = (mag_up(root), mag_up(1.0 / root));
        let mut k = 0usize;
        let theta;
        loop {
            poll.tick(p)?;
            let ki = k as i64;
            let lead = T::from_i64((ki + m) * (ki + m + 1)).add(&lam, p);
            let w = weights(k as f64).map(mag_up);
            for (i, f) in f.iter_mut().enumerate() {
                let mut s = a.mul(&f[k + 1], p).mul_i(2 * (ki + 1), p).mul_i(ki + m + 1, p).add(&lead.mul(&f[k], p), p);
                if k >= 1 {
                    s = s.add(&c2a.mul(&f[k - 1], p), p);
                }
                if k >= 2 {
                    s = s.add(&c2.mul(&f[k - 2], p), p);
                }
                let v = s.mul(&iaa, p).div_i(-(ki + 1) * (ki + 2), p);
                let old = |back: usize| if back <= k { err[i][k - back] } else { Mag::ZERO };
                let sum = (0..4).fold(old(0), |s, j| s.add(w[j].mul(old(j))));
                let next = sum.mul(down_root).add(v.rad());
                err[i].push(next);
                f.push(v.mid());
                most[i] = most[i].max(size(&f[k], k, lh));
            }
            k += 1;
            if k < 8 {
                continue;
            }
            let th = theta_at(k as f64);
            let small = |i: usize| size(&f[i][k], k, lh).max(size(&f[i][k + 1], k + 1, lh)) < most[i] - self.tb;
            if th * hv < 0.9 && small(0) && small(1) {
                theta = th;
                break;
            }
        }
        for (f, err) in f.iter_mut().zip(&err) {
            for j in 1..f.len() {
                poll.tick(p)?;
                f[j] = f[j].widen(err[j - 1].mul(up_root));
            }
        }
        // N_j = |f_(j+1) - rho f_j|, rho = (-a + i)/A: N_(k+1) <= theta N_k in the sense of SPEC.md
        let th = Mag::from_u64(1).div(crate::num::mag_down(theta));
        Ok(f.map(|f| {
            let mut b = Mag::ZERO;
            for j in k - 3..=k {
                let re = f[j + 1].add(&f[j].mul(&a, p).mul(&iaa, p), p).hi();
                b = b.max(re.add(f[j].mul(&iaa, p).hi()).mul(mag_pow(th, j as u64)));
            }
            let end = b.mul(up_root).mul(th);
            Series { bound: stored(&f, end, th), end, c: f, theta }
        }))
    }

    /// Taylor series of (1+x^2)^(-m/2) R2 about CENTRE, matched at the anchor.
    fn near_oblate(&mut self, poll: &mut Poll) -> Result<Option<Near<T>>, Error> {
        let (p, m) = (self.p, self.md.m);
        let (r, rd) = self.second_far(ANCHOR_OBL, poll)?;
        if r.hi().is_inf() || rd.hi().is_inf() {
            return Ok(None);
        }
        let f = self.taylor_oblate(poll)?;
        let (a, x) = (T::from_f64(CENTRE), T::from_f64(ANCHOR_OBL));
        let h = x.sub(&a, p);
        let iaa = T::from_i64(1).div(&a.mul(&a, p).add(&T::from_i64(1), p), p);
        let sums = [f[0].eval(&h, p, self.tb, poll)?, f[1].eval(&h, p, self.tb, poll)?];
        // f = (1+x^2)^(-m/2) R2 at the anchor; the Wronskian of the two is (A/(1+x^2))^(m+1)
        let w = self.quad(&x);
        let g = half_power(&w, m, p);
        let v = r.div(&g, p);
        let vd = rd.sub(&r.mul(&x, p).mul_i(m, p).div(&w, p), p).div(&g, p);
        let wr = w.mul(&iaa, p).pow(m as u64 + 1, p);
        let ca = v.mul(&sums[1].1, p).sub(&vd.mul(&sums[1].0, p), p).mul(&wr, p);
        let cb = vd.mul(&sums[0].0, p).sub(&v.mul(&sums[0].1, p), p).mul(&wr, p);
        let mut coef: Vec<T> = Vec::with_capacity(f[0].c.len());
        for (x, y) in f[0].c.iter().zip(&f[1].c) {
            poll.tick(p)?;
            coef.push(x.mul(&ca, p).add(&y.mul(&cb, p), p));
        }
        let bound = f[0].end.mul(ca.hi()).add(f[1].end.mul(cb.hi()));
        let theta = f[0].theta;
        let th = Mag::from_u64(1).div(crate::num::mag_down(theta));
        Ok(Some(Near::Obl(Series { bound: stored(&coef, bound, th), end: bound, c: coef, theta })))
    }
}

type Pair2 = (Mag, Mag);

/// The largest of `b` and |c_k| back^k.
fn stored<T: Num>(c: &[T], b: Mag, back: Mag) -> Mag {
    let mut pw = Mag::from_u64(1);
    c.iter().fold(b, |b, x| {
        let v = b.max(x.hi().mul(pw));
        pw = pw.mul(back);
        v
    })
}

/// A radius as a double, rounded up.
fn mag_f(m: Mag) -> f64 {
    if m.is_inf() {
        return f64::INFINITY;
    }
    match m.to_dyadic() {
        Some((a, e)) => crate::num::ldexp(u64::try_from(&a).unwrap_or(u64::MAX) as f64, e) * (1.0 + 1e-12) + 1e-300,
        None => f64::INFINITY,
    }
}

/// w^(m/2).
fn half_power<T: Num>(w: &T, m: i64, p: u64) -> T {
    let a = w.pow((m / 2) as u64, p);
    if m % 2 == 0 { a } else { a.mul(&w.sqrt(p), p) }
}

/// j_0(z), ..., j_last(z) for an exact z > 0.
fn bessel_j<T: Num>(z: &T, last: usize, p: u64, tb: f64, poll: &mut Poll) -> Result<Vec<T>, Error> {
    let (s, c) = sin_cos(z, p, poll)?;
    let iz = T::from_i64(1).div(z, p);
    let mut j = Vec::with_capacity(last + 1);
    j.push(s.mul(&iz, p));
    let zf = z.approx();
    // upwards while l <= z
    let turn = if zf < last as f64 { zf.floor() as usize } else { last };
    if turn >= 1 {
        j.push(j[0].sub(&c, p).mul(&iz, p));
    }
    for l in 1..turn {
        poll.tick(p)?;
        let v = j[l].mul(&iz, p).mul_i(2 * l as i64 + 1, p).sub(&j[l - 1], p);
        j.push(v);
    }
    // for l > z: j_l/j_(l-1) = z/(2l+1 - z j_(l+1)/j_l) lies in [0, 1], from far above downwards
    if turn < last {
        let (mut top, mut got) = (last, 0.0);
        while got < tb + 10.0 {
            top += 1;
            let r = zf / (2.0 * top as f64 + 1.0 - zf);
            got -= 2.0 * r.clamp(1e-300, 0.99).log2();
        }
        let mut u = T::from_i64(1).shl(-1).widen(Mag::pow2(-1));
        let mut ratios = Vec::with_capacity(last - turn);
        for l in (turn + 1..=top).rev() {
            poll.tick(p)?;
            u = z.div(&T::from_i64(2 * l as i64 + 1).sub(&z.mul(&u, p), p), p);
            if l <= last {
                ratios.push(u.clone());
            }
        }
        for u in ratios.iter().rev() {
            poll.tick(p)?;
            j.push(j[j.len() - 1].mul(u, p));
        }
    }
    Ok(j)
}

/// y_0(z), ..., y_last(z), last >= 1, for an exact z > 0.
fn bessel_y<T: Num>(z: &T, last: usize, p: u64, poll: &mut Poll) -> Result<Vec<T>, Error> {
    let (s, c) = sin_cos(z, p, poll)?;
    let iz = T::from_i64(1).div(z, p);
    let mut y = Vec::with_capacity(last + 1);
    y.push(c.mul(&iz, p).neg());
    y.push(y[0].sub(&s, p).mul(&iz, p));
    for l in 1..last {
        poll.tick(p)?;
        let v = y[l].mul(&iz, p).mul_i(2 * l as i64 + 1, p).sub(&y[l - 1], p);
        y.push(v);
    }
    Ok(y)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::num::Fix;

    /// `f` with a poll that never stops.
    fn free<R>(f: impl FnOnce(&mut Poll) -> Result<R, Error>) -> R {
        f(&mut Poll::new(&mut || false)).unwrap()
    }

    const MODES: [(bool, i64, i64, f64); 12] = [
        (false, 0, 0, 1.0), (false, 0, 3, 7.0), (false, 1, 2, 20.0), (false, 3, 8, 5.0), (false, 2, 12, 0.1), (false, 0, 1, 40.0),
        (true, 0, 0, 1.0), (true, 0, 3, 7.0), (true, 1, 2, 20.0), (true, 3, 8, 5.0), (true, 2, 12, 0.1), (true, 0, 1, 40.0),
    ];

    /// Every interval of `e` must hold the value of `fine`.
    fn holds<T: Num>(e: &mut Eval<T>, fine: &mut Eval<Fix<24>>) {
        let (md, tb) = (e.md, e.tb);
        let test = |what: &str, x: f64, a: Pair<T>, b: Pair<Fix<24>>| {
            for (a, b) in [(a.0, b.0), (a.1, b.1)] {
                let (a, b) = (a.to_ball(), b.to_ball());
                assert!(a.contains(&b), "{what} {md:?} {tb} {x}: {a:?} {b:?}");
            }
        };
        assert!(e.co.mu.to_ball().contains(&fine.co.mu.to_ball()));
        for x in [0.0, 1e-9, 0.3, 0.9375, 1.0] {
            test("angular", x, free(|q| e.angular_core(x, q)), free(|q| fine.angular_core(x, q)));
        }
        let one = 1.0 - md.oblate as i64 as f64;
        for x in [one + 0.03125, one + 0.25, 1.4375, 1.5, 2.0, 9.0] {
            test("first", x, free(|q| e.first(x, q)), free(|q| fine.first(x, q)));
            test("second", x, free(|q| e.second(x, q)), free(|q| fine.second(x, q)));
        }
    }

    /// The bounds for what is cut off: with early cuts the intervals must still hold the values (computed with a late cut).
    /// With few bits and a late cut the same is asked of the bounds for the rounding errors.
    #[test]
    fn early_cuts_and_few_bits() {
        for (oblate, m, n, c) in MODES {
            let md = Mode { oblate, m, n, c };
            let mut fine = free(|q| Eval::new(md, 1536, 1000.0, None, q));
            for tb in [4.0, 12.0, 30.0, 60.0] {
                holds(&mut free(|q| Eval::<Fix<12>>::new(md, 768, tb, None, q)), &mut fine);
            }
            holds(&mut free(|q| Eval::<Fix<3>>::new(md, 192, 300.0, None, q)), &mut fine);
        }
    }

    /// The oblate recurrence runs on midpoints; the radii it adds afterwards must cover its rounding errors.
    #[test]
    fn rounding_errors_of_the_oblate_recurrence() {
        for (oblate, m, n, c) in MODES.into_iter().filter(|m| m.0) {
            let md = Mode { oblate, m, n, c };
            let fine = free(|q| Eval::<Fix<24>>::new(md, 1536, 1000.0, None, q)?.taylor_oblate(q));
            let few = free(|q| Eval::<Fix<3>>::new(md, 192, 100.0, None, q)?.taylor_oblate(q));
            for (a, b) in few.iter().zip(&fine) {
                assert!(a.c.len() > 50 && a.c.len() < b.c.len());
                for (k, (a, b)) in a.c.iter().zip(&b.c).enumerate() {
                    assert!(a.to_ball().contains(&b.to_ball()), "{md:?} {k}");
                }
            }
        }
    }

    /// The two prolate series cut early, with coefficients that are nearly exact: only the bound for the rest is left to
    /// cover the difference.
    #[test]
    fn early_cuts_of_the_prolate_series() {
        for (oblate, m, n, c) in MODES.into_iter().filter(|m| !m.0) {
            let md = Mode { oblate, m, n, c };
            let mut e = free(|q| Eval::<Fix<24>>::new(md, 1536, 1000.0, None, q));
            let t = Fix::from_f64((ANCHOR_PRO - 1.0) / 2.0);
            let (h, g, _) = free(|q| e.series_prolate(q));
            let fine = [free(|q| h.eval(&t, 1536, 1000.0, q)), free(|q| g.eval(&t, 1536, 1000.0, q))];
            for tb in [4.0, 12.0, 30.0, 60.0] {
                e.tb = tb;
                let (h, g, _) = free(|q| e.series_prolate(q));
                for (s, f) in [h, g].iter().zip(&fine) {
                    // (all stored terms: what is left is the part behind them)
                    let v = free(|q| s.eval(&t, 1536, 1000.0, q));
                    assert!(v.0.to_ball().contains(&f.0.to_ball()) && v.1.to_ball().contains(&f.1.to_ball()), "{md:?} {tb}");
                }
            }
        }
    }

    /// Next to x = 0 the sum that is odd in x is cut with a bound that is small beside it, so no bits are lost.
    #[test]
    fn cut_next_to_zero() {
        for (n, c) in [(3, 7.0), (4, 7.0)] {
            let mut e = free(|q| Eval::<Fix<3>>::new(Mode { oblate: false, m: 0, n, c }, 192, 100.0, None, q));
            let (s, d) = free(|q| e.angular_core(2f64.powi(-60), q));
            let odd = if n % 2 == 1 { s } else { d };
            assert!(odd.to_ball().rel_accuracy_bits() > 90, "{n}");
        }
    }

    /// sum 2^-k = 2 and its derivative 4, cut early; j_l by continued fractions started just above the last degree.
    #[test]
    fn early_cuts_of_series_and_bessel() {
        type T = Fix<6>;
        let ones = Series { c: vec![T::from_i64(1); 400], bound: Mag::from_u64(1), end: Mag::from_u64(1), theta: 1.0 };
        for tb in [0.0, 5.0, 20.0] {
            let (s, d) = free(|q| ones.eval(&T::from_f64(0.5), 384, tb, q));
            assert!(s.sub(&T::from_i64(2), 384).sign() == 0 && d.sub(&T::from_i64(4), 384).sign() == 0, "{tb}");
            assert!(s.rad() < mag_up(1.0) && d.rad() < mag_up(64.0), "{tb}");
        }
        for z in [0.5, 3.0, 20.5] {
            let z = T::from_f64(z);
            let (a, b) = (free(|q| bessel_j(&z, 24, 384, -9.0, q)), free(|q| bessel_j(&z, 24, 384, 300.0, q)));
            for (a, b) in a.iter().zip(&b) {
                assert!(a.to_ball().contains(&b.to_ball()));
            }
        }
    }
}
