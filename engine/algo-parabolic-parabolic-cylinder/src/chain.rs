//! From the initial values to x: Taylor steps, initial values, and the route (SPEC.md, "Steps", "Initial
//! values" and "Routes").

use crate::expand::*;
use crate::num::*;

/// An order: u + h exactly, h a multiple of 1/4 below 2^40.
#[derive(Clone, Copy, Debug)]
pub struct Par {
    pub u: f64,
    pub h: f64,
}
impl Par {
    pub fn about(&self) -> f64 {
        self.u + self.h
    }
    fn plus<R: Re>(&self, c: f64) -> R {
        R::sum2(self.u, self.h + c)
    }
    pub fn neg(&self) -> Par {
        Par { u: -self.u, h: -self.h }
    }
    /// (self + c) / 2 as an integer, if it is one
    fn half_int(&self, c: f64) -> Option<f64> {
        let (h, l) = crate::pair::two_sum(self.u, self.h + c);
        (l == 0.0 && (0.5 * h).fract() == 0.0 && h.abs() > 1e-300 || h == 0.0).then_some(0.5 * h)
    }
}

/// Limits of one attempt.
pub struct Work {
    pub max: u64,
    pub used: u64,
}
impl Work {
    fn step(&mut self, n: u64) -> Option<()> {
        self.used = self.used.saturating_add(n);
        sagebrush_interrupt::check();
        if self.used > self.max { None } else { Some(()) }
    }
}

/// The equation and the precision of an attempt: y'' = (s x^2/4 + a) y, s = 1 for U and V, -1 for W.
pub struct Job<R> {
    s: f64,
    par: Par,
    a: R,
    /// a as a pair
    ae: E,
    af: f64,
    /// bits of the arithmetic
    p: u64,
    /// the expansion is used where its V is at most this
    tol: f64,
    /// the length of a Taylor step, as int sqrt|q|
    len: f64,
}

/// sqrt(2) and such, up
const UP: f64 = 1.0 + 1e-9;

/// e^x, about; infinite above x = 700 (so that bounds made from it stay bounds)
fn exp_f(x: f64) -> f64 {
    if x > 700.0 {
        return f64::INFINITY;
    }
    let e = E::f(x).exp(0);
    ldexp(e.v.h, e.e)
}

impl<R: Re> Job<R> {
    pub fn new(par: Par, s: f64, p: u64) -> Self {
        let tol = ldexp(1.0, -((0.75 * p as f64) as i64).min(900));
        // (a itself is exact here; the methods round where they use it)
        Job { s, par, a: par.plus(0.0), ae: par.plus(0.0), af: par.about(), p, tol, len: (8.0 + (p as f64 - 100.0) / 25.0).min(100.0) }
    }
    /// the turning point, or 0
    fn turn(&self) -> f64 {
        if self.s * self.af < 0.0 { 2.0 * self.af.abs().sqrt() } else { 0.0 }
    }
    fn eq(&self, outer: bool) -> Eq<R> {
        // outer: beyond the turning point (or without one), P = x^2/4 + s a; inner: P = |a| - x^2/4
        if outer {
            Eq { e: self.s, k: 1.0, c: if self.s > 0.0 { self.a.clone() } else { self.a.neg() } }
        } else {
            Eq { e: -self.s, k: -1.0, c: if self.s > 0.0 { self.a.neg() } else { self.a.clone() } }
        }
    }
    fn c(&self, outer: bool) -> E {
        if outer == (self.s > 0.0) { self.ae } else { self.ae.neg() }
    }
    fn outer(&self, x: f64) -> Option<Cut> {
        if x < self.turn() { None } else { cut(1.0, self.c(true), x, self.tol) }
    }
    fn inner(&self, x: f64) -> Option<Cut> {
        cut(-1.0, self.c(false), x, self.tol)
    }
    /// A point from which on the outer expansion serves, not far beyond the least one.
    fn right(&self) -> Option<f64> {
        let t = self.turn();
        if t == 0.0 && self.outer(0.0).is_some() {
            return Some(0.0);
        }
        // (the scale of the equation at the turning point, or at 0)
        let unit = if t > 1.0 { t.powf_third_inv() } else { 1.0 };
        let mut hi = unit;
        while self.outer(t + hi).is_none() {
            hi *= 2.0;
            if hi > 1e60 {
                return None;
            }
        }
        let mut lo = 0.5 * hi;
        for _ in 0..4 {
            let m = 0.5 * (lo + hi);
            if self.outer(t + m).is_some() { hi = m } else { lo = m }
        }
        Some(t + hi)
    }
    /// A point up to which the inner expansion serves, if that is worth its cost.
    fn left(&self) -> Option<f64> {
        let t = self.turn_inner();
        let unit = if t > 1.0 { t.powf_third_inv() } else { 1.0 };
        let mut lo = unit;
        while lo < t && self.inner(t - lo).is_none() {
            lo *= 2.0;
        }
        if lo >= t {
            return None;
        }
        let mut bad = 0.5 * lo;
        for _ in 0..4 {
            let m = 0.5 * (lo + bad);
            if self.inner(t - m).is_some() { lo = m } else { bad = m }
        }
        let x = t - lo;
        (self.inner_phase(x) > 1.5 * self.len).then_some(x)
    }
    fn turn_inner(&self) -> f64 {
        2.0 * self.af.abs().sqrt()
    }
    /// int_0^x sqrt(|a| - y^2/4), about
    fn inner_phase(&self, x: f64) -> f64 {
        let c = self.af.abs();
        let r = (c - 0.25 * x * x).max(0.0).sqrt();
        0.5 * x * r + c * if r > 0.0 { atan(0.5 * x / r) } else { std::f64::consts::FRAC_PI_2 }
    }
    /// int sqrt(P) from the turning point (or 0) to x, about
    fn outer_phase(&self, x: f64) -> f64 {
        let c = self.s * self.af;
        let r = (0.25 * x * x + c).max(0.0).sqrt();
        let l = if c == 0.0 { 0.0 } else { c * ln((0.5 * x + r) / c.abs().sqrt()) };
        0.5 * x * r + l
    }
    /// The part of 0 ... x where solutions grow and decay, in units of e.
    fn barrier(&self, x: f64) -> f64 {
        if self.s > 0.0 {
            if x <= self.turn() { 0.0 } else { self.outer_phase(x) }
        } else if self.af <= 0.0 {
            0.0
        } else {
            self.inner_phase(x.min(self.turn()))
        }
    }

    /// Taylor steps from s to x.
    fn steps(&self, mut at: Pt<R>, mut s: f64, x: f64, w: &mut Work) -> Option<Pt<R>> {
        let wp = self.p + (3.0 * self.len) as u64;
        let q = |z: f64| 0.25 * self.s * z * z + self.af;
        while s != x {
            let (qa, qb) = (q(s).abs() + 1e-14 * (0.25 * s * s + self.af.abs()), 0.5 * s.abs());
            let size = |h: f64| h * (qa + h * (qb + 0.25 * h)).sqrt();
            let full = (x - s).abs();
            let next = if size(full) <= self.len {
                x
            } else {
                let (mut lo, mut hi) = (0.0, full);
                for _ in 0..40 {
                    let m = 0.5 * (lo + hi);
                    if size(m) <= self.len { lo = m } else { hi = m }
                    if hi - lo < 0.02 * hi {
                        break;
                    }
                }
                let n = if x > s { s + lo } else { s - lo };
                // (few bits in the point: cheap exact differences in balls.  Only if the step stays as long as
                // planned: at 10^7 the numbers of 24 bits are 1 apart, and a step near a turning point is 0.003)
                let m = (n as f32) as f64;
                let n = if (m - s) * (x - m) > 0.0 && size((m - s).abs()) <= 1.05 * self.len { m } else { n };
                if n == s {
                    return None;
                }
                n
            };
            at = self.step(at, s, next, size((next - s).abs()) * 1.0001, wp, w)?;
            s = next;
            let l = at.y.size().lg().max(at.d.size().lg());
            if l.is_finite() && l.abs() > 40.0 {
                let k = l as i64;
                at = Pt { y: at.y.shift(-k), d: at.d.shift(-k), e: at.e.saturating_add(k) };
            }
        }
        Some(at)
    }

    /// One step from s to x by the Taylor series at s, `size` = |h| sqrt(|q0| + |q1 h| + h^2/4) or a little more.
    fn step(&self, at: Pt<R>, s: f64, x: f64, size: f64, wp: u64, w: &mut Work) -> Option<Pt<R>> {
        let h: R = R::sum2(x, -s);
        let hf = x - s;
        let sq = |z: &R| z.mul(z, wp);
        let h2 = sq(&h);
        let rs = R::f(s);
        let sg = |r: R| if self.s < 0.0 { r.neg() } else { r };
        let q0 = sg(sq(&rs).shift(-2)).add(&self.a, wp).mul(&h2, wp);
        let q1 = sg(rs.mul(&h, wp).mul(&h2, wp).shift(-1));
        let q2 = sg(sq(&h2).shift(-2));
        // the terms u_k = c_k h^k from the midpoints of the data
        let (y0, d0) = (at.y.center(), at.d.center());
        let mut u = [R::f(0.0), R::f(0.0), y0.clone(), d0.mul(&h, wp)];
        let (mut y, mut d) = (u[2].add(&u[3], wp), u[3].clone());
        // SPEC.md, "Steps": the terms go on until the bound for the rest is small
        let big = (size * size * UP).max(1e-300);
        // how many terms: the same recurrence for the absolute values, in doubles (it decides the work, not the bound)
        let least = {
            let qa = (0.25 * self.s * s * s + self.af).abs() * hf * hf;
            let (qb, qc) = (0.5 * (s * hf).abs() * hf * hf, 0.25 * hf * hf * hf * hf);
            let mut v = [0.0, 0.0, 1.0, size.min(1e100)];
            let (mut n, mut top, mut e) = (2.0f64, v[3].max(1.0), 0.0f64);
            loop {
                let t = (v[2] * qa + v[1] * qb + v[0] * qc) / (n * (n - 1.0));
                v = [v[1], v[2], v[3], t];
                n += 1.0;
                let m = v[0] + v[1] + v[2] + v[3];
                top = top.max(t);
                if big < 0.2 * n * (n - 1.0) && (m == 0.0 || lg_fast(m) + e + lg_fast(big / (n * (n - 1.0))) + lg_fast(n) + 3.0 <= lg_fast(top) - self.p as f64) || n > 1e6 {
                    break n;
                }
                if m < 1e-200 {
                    for x in &mut v {
                        *x *= 1e200;
                    }
                    e -= 664.4;
                }
            }
        };
        // (the budget and a stop request are looked at before the work)
        w.step(least as u64)?;
        let mut n = 2.0f64;
        loop {
            // u[3] is u_(n-1)
            let mut t = u[2].mul(&q0, wp);
            if s != 0.0 {
                t = t.add(&u[1].mul(&q1, wp), wp);
            }
            t = t.add(&u[0].mul(&q2, wp), wp).div_nn(n, wp);
            y = y.add(&t, wp);
            d = d.add(&t.muln(n, wp), wp);
            u.rotate_left(1);
            u[3] = t;
            n += 1.0;
            if n >= least {
                break;
            }
        }
        // later terms: each at most rho times the largest of the four before it
        let rho = big / (n * (n - 1.0)) * UP;
        if !(rho < 0.25) {
            return None;
        }
        let m = u.iter().fold(R::M::of(0.0), |m, t| m.plus(t.size()));
        let geo = rho / (1.0 - rho) * 4.0 * UP;
        y = y.widen(m.times(R::M::of(geo)));
        d = d.widen(m.times(R::M::of(geo * (n + 4.0 / (1.0 - rho)) * UP)));
        d = d.div(&h, wp);
        // the error the data had
        let (r0, r1) = (at.y.rad(), at.d.rad());
        let q = |z: f64| {
            let v = E::f(z).mul(&E::f(0.25 * self.s * z), 0).add(&self.ae, 0);
            (v.h, v.h.abs() * 1e-12 + v.r + 1e-290)
        };
        let ((qs, es), (qx, ex)) = (q(s), q(x));
        let ah = hf.abs() * UP;
        let k2 = (qs.abs() + es).max(qx.abs() + ex) * UP;
        let z = k2.sqrt() * ah * UP;
        // SPEC.md, "The error the data had": |y| <= |u| r0 + |v| r1 for the solutions u, v with data (1, 0), (0, 1),
        // at most cosh z and h sinh(z) / z; and more closely u and v themselves, by their series in doubles
        let ez = exp_f(z) * UP;
        let ch = 0.5 * (ez + 1.0 / ez) * UP * UP + 1e-9;
        let sh = if z > 1.0 { ch / z * UP } else { ch };
        let (mut yy, mut yd, mut dy, mut dd) = (ch, sh * ah * UP, k2 * sh * ah * UP, ch);
        if z > 0.5 && size < 30.0 {
            let c = [qs * hf * hf, 0.5 * self.s * s * hf * hf * hf, 0.25 * self.s * hf * hf * hf * hf];
            let sum = |mut v: [f64; 4]| {
                let (mut y, mut d, mut k) = (v[2] + v[3], v[3], 2.0);
                while k < n {
                    let t = (v[2] * c[0] + v[1] * c[1] + v[0] * c[2]) / (k * (k - 1.0));
                    y += t;
                    d += k * t;
                    v = [v[1], v[2], v[3], t];
                    k += 1.0;
                }
                (y.abs(), d.abs())
            };
            let slip = exp_f(size) * UP * n * n * n * f64::EPSILON;
            let ((a, b), (c, d)) = (sum([0.0, 0.0, 1.0, 0.0]), sum([0.0, 0.0, 0.0, 1.0]));
            yy = yy.min((a + slip) * UP);
            yd = yd.min((c + slip) * ah * UP);
            dy = dy.min((b + slip) / hf.abs() * UP);
            dd = dd.min((d + slip) * UP);
        }
        let of = R::M::of;
        y = y.widen(r0.times(of(yy)).plus(r1.times(of(yd))));
        d = d.widen(r0.times(of(dy)).plus(r1.times(of(dd))));
        let r = Pt { y, d, e: at.e };
        r.ok().then_some(r)
    }

    /// The solution with the values `at` at 0, at x >= 0, going outwards.
    fn from_zero(&self, at: Pt<R>, x: f64, w: &mut Work) -> Option<Pt<R>> {
        let wp = self.p;
        if x == 0.0 {
            return Some(at);
        }
        if self.s > 0.0 && self.af >= 0.0 {
            if let Some(c) = self.outer(0.0) {
                w.step(100)?;
                return Some(grow(&self.eq(true), &at, 0.0, x, c, wp));
            }
        }
        let (mut at, mut s) = (at, 0.0);
        if -self.s * self.af > 10.0 {
            let m = if x < self.turn_inner() && self.inner_phase(x) > 1.5 * self.len { self.inner(x).map(|c| (x, c)) } else { None };
            let m = m.or_else(|| if self.inner_phase(x) > 1.5 * self.len { self.left().and_then(|l| self.inner(l).map(|c| (l, c))) } else { None });
            if let Some((l, c)) = m {
                if l <= x {
                    w.step(100)?;
                    let q = self.eq(false);
                    at = if q.e > 0.0 { grow(&q, &at, 0.0, l, c, wp) } else { swing(&q, &at, l, c, wp) };
                    s = l;
                }
            }
        }
        // (waves beyond a turning point come from infinity, not from here)
        let end = if self.s > 0.0 && self.barrier(x) > self.len {
            match self.right() {
                Some(r) if r < x => r,
                _ => x,
            }
        } else {
            x
        };
        if end > s {
            self.enough(s, end, w)?;
            at = self.steps(at, s, end, w)?;
            s = end;
        }
        if s < x {
            let c = self.outer(s)?;
            w.step(100)?;
            at = grow(&self.eq(true), &at, s, x, c, wp);
        }
        Some(at)
    }
    /// The steps from s to x are not hopelessly many.
    fn enough(&self, s: f64, x: f64, w: &Work) -> Option<()> {
        let m = s.abs().max(x.abs());
        let total = (x - s).abs() * (0.25 * m * m + self.af.abs()).sqrt() / self.len * 30.0;
        // (an estimate from above, off by a factor when |q| is small in between: refuse only far beyond)
        if total > 50.0 * (w.max - w.used.min(w.max)) as f64 + 1e6 { None } else { Some(()) }
    }

    // ------------------------------------------------------------------------------- initial values

    /// 1/Gamma((par + c)/2), exactly 0 at a pole
    fn rgam(&self, par: Par, c: f64) -> Sc<R> {
        if par.half_int(c).is_some_and(|n| n <= 0.0) {
            return Sc::new(R::f(0.0));
        }
        par.plus::<R>(c).shift(-1).rgamma(self.p)
    }
    /// sin(pi (par + c) / 2), exactly 0 at an integer
    fn sinpi(&self, par: Par, c: f64) -> R {
        if par.half_int(c).is_some() {
            return R::f(0.0);
        }
        par.plus::<R>(c).shift(-1).sincospi(self.p).0
    }
    /// 2^((par + c)/2)
    fn pow2(&self, c: f64) -> Sc<R> {
        let g = self.p + 16;
        self.par.plus::<R>(c).shift(-1).mul(&R::f(2.0).log(g), g).exp(g)
    }
    /// DLMF 12.2.6 and 12.2.7
    fn u0(&self) -> (Sc<R>, Sc<R>) {
        let p = self.p;
        let s = Sc::new(R::pi(p).sqrt(p));
        let t = self.pow2(0.5);
        let it = Sc { v: t.v.inv(p), e: -t.e };
        let y = self.rgam(self.par, 1.5).mul(&it, p).mul(&s, p);
        let d = self.rgam(self.par, 0.5).mul(&it, p).mul(&s, p).scale(&Sc::new(R::f(2.0).sqrt(p).neg()), p);
        (y, d)
    }
    /// DLMF 12.2.8 and 12.2.9 with 5.5.3 for one of the Gamma functions
    fn v0(&self) -> (Sc<R>, Sc<R>) {
        let p = self.p;
        let t = self.pow2(0.5);
        let m = self.par.neg();
        let y = self.rgam(m, 1.5).mul(&t, p).scale(&Sc::new(self.sinpi(self.par, 0.5)), p);
        let d = self.rgam(m, 0.5).mul(&t, p).scale(&Sc::new(self.sinpi(self.par, 1.5).mul(&R::f(2.0).sqrt(p), p)), p);
        (y, d)
    }

    /// The function `f` (0: U, 1: V, 2: W) at an x of either sign so small that two terms do: SPEC.md, "Tiny x".
    pub fn tiny(&self, f: u8, x: f64) -> Option<(Sc<R>, Sc<R>)> {
        let k2 = self.af.abs() + 0.25 * x * x;
        let eta = 2.0 * k2 * x * x * UP;
        if !(x.abs() < 1e-4 && eta < ldexp(1.0, -((0.7 * self.p as f64) as i64).min(900))) {
            return None;
        }
        let p = self.p;
        let (y0, d0) = match f {
            0 => self.u0(),
            1 => self.v0(),
            _ => self.w0()?,
        };
        if x == 0.0 {
            return Some((y0, d0));
        }
        let (m, e) = {
            let l = lg(x.abs()) as i64;
            (ldexp(x, -l), l)
        };
        let h = Sc { v: R::f(m), e };
        let a = Sc::new(self.a.clone()).trim();
        // the integral of q: a x + s x^3 / 12
        let c = Sc { v: h.v.mul(&h.v, p).mul(&h.v, p).divn(12.0, p), e: 3 * e };
        let c = if self.s < 0.0 { Sc { v: c.v.neg(), ..c } } else { c };
        let times = |a: &Sc<R>, b: &Sc<R>| a.mul(b, p);
        let q = times(&a, &h).add(&c, p);
        // an error of at most g |z|
        let off = |z: &Sc<R>, g: &Sc<R>| Sc { v: R::f(0.0).widen(z.v.size().times(g.v.size())), e: z.e.saturating_add(g.e) };
        let g = Sc::new(R::f(eta.max(1e-300)));
        let hd = times(&h, &d0);
        let y = y0.add(&hd, p).add(&off(&y0, &g), p).add(&off(&hd, &g), p);
        let kh = times(&Sc { v: R::f(ldexp(k2 * UP, -lg_fast(k2.max(1e-290)) as i64)), e: lg_fast(k2.max(1e-290)) as i64 }, &h);
        let d = d0.add(&times(&y0, &q), p).add(&off(&d0, &g), p).add(&off(&times(&kh, &y0), &g), p);
        Some((y, d))
    }

    // ------------------------------------------------------------------------------- the functions, x >= 0

    /// U(a, x)
    pub fn u(&self, x: f64, w: &mut Work) -> Option<Pt<R>> {
        if let Some(c) = self.outer(x) {
            w.step(100)?;
            return Some(from_infinity(&self.eq(true), x, c, self.p));
        }
        if self.barrier(x) <= self.len {
            return self.from_zero(pt(self.u0()), x, w);
        }
        let r = self.right()?;
        let c = self.outer(r)?;
        w.step(100)?;
        self.enough(r, x, w)?;
        let at = from_infinity(&self.eq(true), r, c, self.p);
        self.steps(at, r, x, w)
    }
    /// V(a, x)
    pub fn v(&self, x: f64, w: &mut Work) -> Option<Pt<R>> {
        self.from_zero(pt(self.v0()), x, w)
    }
    /// U(a, -x) as a function of x, from its values at 0
    pub fn u_minus(&self, x: f64, w: &mut Work) -> Option<Pt<R>> {
        self.from_zero(pt(self.u0()).turned(), x, w)
    }
    pub fn v_minus(&self, x: f64, w: &mut Work) -> Option<Pt<R>> {
        self.from_zero(pt(self.v0()).turned(), x, w)
    }
    fn two_terms(&self, a: &Sc<R>, f: &Pt<R>, b: &Sc<R>, g: &Pt<R>) -> Pt<R> {
        let p = self.p;
        let y = f.y().mul(a, p).add(&g.y().mul(b, p), p);
        let d = f.d().mul(a, p).add(&g.d().mul(b, p), p);
        Pt::new(y, d)
    }
    /// U(a, -x) by DLMF 12.2.15
    pub fn u_reflected(&self, x: f64, w: &mut Work) -> Option<Pt<R>> {
        let (u, v) = (self.u(x, w)?, self.v(x, w)?);
        let twice = Par { u: 2.0 * self.par.u, h: 2.0 * self.par.h };
        let s = Sc::new(self.sinpi(twice, 0.0).neg());
        let g = self.rgam(twice, 1.0).scale(&Sc::new(R::pi(self.p)), self.p);
        Some(self.two_terms(&s, &u, &g, &v))
    }
    /// V(a, -x) by DLMF 12.2.16
    pub fn v_reflected(&self, x: f64, w: &mut Work) -> Option<Pt<R>> {
        let (u, v) = (self.u(x, w)?, self.v(x, w)?);
        let twice = Par { u: 2.0 * self.par.u, h: 2.0 * self.par.h };
        let s = Sc::new(self.sinpi(twice, 0.0));
        let g = self.rgam(twice.neg(), 1.0).scale(&Sc::new(self.sinpi(twice, 1.0)), self.p);
        Some(self.two_terms(&g, &u, &s, &v))
    }

    // ------------------------------------------------------------------------------- W

    /// W(a, 0) and W'(a, 0): SPEC.md, "Initial values"
    fn w0(&self) -> Option<(Sc<R>, Sc<R>)> {
        let p = self.p + 16;
        let t = self.a.shift(-1);
        let t = if self.af < 0.0 { t.neg() } else { t };
        // log W^2 = 2 Re log Gamma(1/4 + it) + log(1 + e^(-4 pi t))/2 + pi t - log(pi) - 5 log(2)/2
        let g = lgamma_c(0.25, &t, p)?;
        let z = t.mul(&R::pi(p), p);
        let e = z.shift(2).neg().exp(p);
        let one = R::f(1.0);
        let l = one.add(&small(&e), p).log(p).shift(-1);
        let two = R::f(2.0).log(p);
        let lw = g.re.shift(1).add(&l, p).add(&z, p).sub(&R::pi(p).log(p), p).sub(&two.shift(1).add(&two.shift(-1), p), p);
        let y = lw.shift(-1).exp(p);
        let d = Sc { v: y.v.inv(p).shift(-1).neg(), e: -y.e };
        Some((y, d))
    }
    /// k^(1/2) (DLMF 12.14.5)
    fn root_k(&self) -> Sc<R> {
        let p = self.p + 16;
        let z = self.a.mul(&R::pi(p), p);
        let one = R::f(1.0);
        if self.af <= 0.0 {
            let e = small(&z.exp(p));
            Sc::new(one.add(&e.mul(&e, p), p).sqrt(p).sub(&e, p).sqrt(p))
        } else {
            let h = z.shift(-1).neg().exp(p);
            let e = small(&z.neg().exp(p));
            Sc { v: h.v.div(&one.add(&e.mul(&e, p), p).sqrt(p).add(&one, p).sqrt(p), p), e: h.e }
        }
    }
    fn waves(&self, x: f64, neg: bool, c: Cut) -> Option<Pt<R>> {
        // phi_2 = Im log Gamma(1/2 + ia), odd in a.  (Its bits need not grow with those of x^2.)
        let g = self.p.min(400) + 16;
        let t = if self.af < 0.0 { self.a.neg() } else { self.a.clone() };
        let f = lgamma_c(0.5, &t, g)?.im;
        let f = if self.af < 0.0 { f.neg() } else { f };
        let rho2 = f.add(&R::pi(g).shift(-1), g).shift(-1);
        let k = self.root_k();
        let k = if neg { Sc { v: k.v.inv(self.p), e: -k.e } } else { k };
        // (the phase grows like x^2)
        let more = if x > 1.0 { (2.0 * lg(x)) as u64 } else { 0 };
        Some(waves_from_infinity(&self.eq(true), x, c, &rho2, &k, neg, self.p + more))
    }
    /// W(a, x), or W(a, -x) as a function of x (`neg`)
    pub fn w(&self, x: f64, neg: bool, w: &mut Work) -> Option<Pt<R>> {
        w.step(100)?;
        if let Some(c) = self.outer(x) {
            return self.waves(x, neg, c);
        }
        let z = pt(self.w0()?);
        let z = if neg { z.turned() } else { z };
        if neg || self.barrier(x) <= self.len {
            return self.from_zero(z, x, w);
        }
        // the solution that decays through the barrier: from the far side
        let r = self.right()?;
        let mut at = self.waves(r, false, self.outer(r)?)?;
        let mut s = r;
        let l = if x < self.turn() { if self.inner(x).is_some() { self.left() } else { None } } else { None };
        let end = l.unwrap_or(x).max(x);
        self.enough(s, end, w)?;
        at = self.steps(at, s, end, w)?;
        s = end;
        if s > x {
            let c = self.inner(s)?;
            at = grow(&self.eq(false), &at.turned(), -s, -x, c, self.p).turned();
        }
        Some(at)
    }
}

fn pt<R: Re>(s: (Sc<R>, Sc<R>)) -> Pt<R> {
    Pt::new(s.0, s.1)
}
/// v 2^e as a number, for a value that is at most 1: far below 1 it is only a bound
fn small<R: Re>(s: &Sc<R>) -> R {
    if s.e < -100_000 { R::f(0.0).widen(R::M::two(-90_000.0)) } else { s.v.shift(s.e) }
}

/// log Gamma(c + iy), 0 < c < 1, y >= 0, the branch that is real for y = 0: SPEC.md, "Initial values".
fn lgamma_c<R: Re>(c: f64, y: &R, p: u64) -> Option<C<R>> {
    let yf = y.mid();
    // |z| so large that the terms get below 2^-p before they grow
    let need = 28.0f64.max(0.2 * p as f64);
    let n = if yf.abs() >= need { 0 } else { (need - 0.5 * yf.abs()).ceil() as u32 };
    let one = R::f(1.0);
    let mut z: C<R> = C { re: R::f(c), im: y.clone() };
    let mut q: C<R> = C { re: one.clone(), im: R::f(0.0) };
    let mut turn = 0.0;
    let mut qe = 0i64;
    for k in 0..n {
        q = q.mul(&z, p);
        let l = q.size().lg() as i64;
        q = q.shift(-l);
        qe += l;
        let r = c + k as f64;
        turn += atan(yf / r);
        z.re = R::f(r + 1.0);
    }
    // log z, |z|^2 > 1; y may be large
    let lz = z.log(p);
    let zm = C { re: z.re.sub(&one.shift(-1), p), im: z.im.clone() };
    let half = R::pi(p).shift(1).log(p).shift(-1);
    let mut s = zm.mul(&lz, p).sub(&z, p);
    s.re = s.re.add(&half, p);
    // B_2k / (2k (2k-1)) z^(1-2k); the rest is at most sec(ph z / 2)^(2m) <= 2^m times the first term left out
    let iz = z.inv(p);
    let i2 = iz.mul(&iz, p);
    let top = Tab::St.polys().len();
    let st = |k: usize| R::poly(Tab::St, k, &one, p);
    let lr = iz.size().lg();
    let m = (1..top).find(|&m| {
        // (|z| at most the sum of the parts)
        lg(Tab::St.polys()[m].dd[0].0.abs()) + (2 * m + 1) as f64 * lr + m as f64 <= -(p as f64) - 4.0
    }).unwrap_or(top - 1);
    let mut t: C<R> = C::from_re(R::f(0.0));
    for k in (0..m).rev() {
        t = t.mul(&i2, p);
        t.re = t.re.add(&st(k), p);
    }
    let t = t.mul(&iz, p);
    let rest = R::M::two(lg(Tab::St.polys()[m].dd[0].0.abs()) + (2 * m + 1) as f64 * lr + m as f64 + 1e-3 + 1e-9 * (m as f64) * lr.abs());
    let mut s = s.add(&t, p).widen(rest);
    if n > 0 {
        // log of the product, its argument by continuity: `turn` is within 1e-10 of it
        let neg = q.im.mid() < 0.0;
        let lq = if neg { q.conj().log(p) } else { q.log(p) };
        let arg = if neg { lq.im.neg() } else { lq.im.clone() };
        let k = ((turn - arg.mid()) / (2.0 * std::f64::consts::PI)).round();
        let two_pi = R::pi(p).shift(1);
        s.re = s.re.sub(&lq.re, p).sub(&R::f(2.0).log(p).mul(&R::f(qe as f64), p), p);
        s.im = s.im.sub(&arg, p).sub(&two_pi.mul(&R::f(k), p), p);
    }
    (s.re.ok() && s.im.ok()).then_some(s)
}

/// log2 x to within 1, for x > 0
fn lg_fast(x: f64) -> f64 {
    ((x.to_bits() >> 52) as i64 - 1022) as f64
}

trait Third {
    fn powf_third_inv(self) -> f64;
}
impl Third for f64 {
    /// x^(-1/3), about
    fn powf_third_inv(self) -> f64 {
        exp_f(-ln(self) / 3.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sagebrush_ball::Ball;

    /// Steele, Lea and Flood 2014, figure 16
    struct Rng(u64);
    impl Rng {
        fn next(&mut self) -> u64 {
            self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
            let mut z = self.0;
            z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
            z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
            z ^ (z >> 31)
        }
        fn u(&mut self, lo: f64, hi: f64) -> f64 {
            lo + (hi - lo) * (self.next() >> 11) as f64 / 9007199254740992.0
        }
    }
    fn ball(x: &E) -> Ball {
        Ball::add(&<Ball as Re>::f(x.h), &<Ball as Re>::f(x.l), 4000)
    }
    /// |x - v| / x.r
    fn share(x: &Sc<E>, v: &Sc<Ball>) -> f64 {
        let d = Ball::sub(&ball(&x.v), &v.v.mul_2exp(v.e - x.e), 4000).abs();
        assert!(x.v.ok() && d.rel_accuracy_bits() > 3 || d.contains_zero(), "{x:?} {v:?}");
        let r = Re::mid(&Re::div(&d, &<Ball as Re>::f(x.v.r), 60));
        assert!(r <= 1.0, "{x:?} is not within its bound of {v:?}: {r}");
        r
    }

    type Way = fn(&Job<E>, f64, &mut Work) -> Option<Pt<E>>;
    type Slow = fn(&Job<Ball>, f64, &mut Work) -> Option<Pt<Ball>>;
    /// With a loose tolerance the truncation errors are far above the rounding errors: is their bound a bound?
    /// (Three tests, so that they run at the same time.)
    #[test]
    fn the_bounds_hold_where_the_expansion_is_poor_u() {
        bounds_hold(1, [("U", 1.0, Job::u, Job::u), ("U(-x)", 1.0, Job::u_minus, Job::u_minus)]);
    }
    #[test]
    fn the_bounds_hold_where_the_expansion_is_poor_v() {
        bounds_hold(3, [("V", 1.0, Job::v, Job::v), ("V(-x)", 1.0, Job::v_minus, Job::v_minus)]);
    }
    #[test]
    fn the_bounds_hold_where_the_expansion_is_poor_w() {
        bounds_hold(4, [
            ("W", -1.0, |j, x, w| j.w(x, false, w), |j, x, w| j.w(x, false, w)),
            ("W(-x)", -1.0, |j, x, w| j.w(x, true, w), |j, x, w| j.w(x, true, w)),
        ]);
    }
    fn bounds_hold(seed: u64, ways: [(&str, f64, Way, Slow); 2]) {
        let mut g = Rng(seed);
        for (name, s, fast, slow) in ways {
            let (mut most, mut used) = (0.0f64, 0);
            for i in 0..220 {
                let r = [4.0, 12.0, 40.0][i % 3];
                let (a, x) = (g.u(-r, r), g.u(0.0, 3.0 * f64::sqrt(r)));
                let par = Par { u: a, h: 0.0 };
                let mut j = Job::<E>::new(par, s, 100);
                j.tol = [1e-3, 1e-6, 1e-10][i / 3 % 3];
                // (short steps, so that the expansions get their turn)
                j.len = 2.0;
                let w = || Work { max: 1_000_000, used: 0 };
                let (Some(p), Some(q)) = (fast(&j, x, &mut w()), slow(&Job::new(par, s, 400), x, &mut w())) else { panic!("{name} {a} {x}") };
                let (h, k) = (share(&p.y(), &q.y()), share(&p.d(), &q.d()));
                most = most.max(h).max(k);
                used += (p.y().v.bits() < 50.0) as u32;
            }
            // the errors come within a factor of 1000 of the bounds, and the truncation was what counted
            assert!(most > 1e-3 && used > 60, "{name}: {most} {used}");
        }
    }

    /// Data with an error: the exact solution through any point of the enclosure stays in the result's.
    #[test]
    fn steps_carry_the_error_of_the_data() {
        let mut g = Rng(2);
        for i in 0..600 {
            let s = if i % 2 == 0 { 1.0 } else { -1.0 };
            let (a, x0) = (g.u(-60.0, 60.0), g.u(0.0, 20.0));
            let x = g.u(0.0, 20.0);
            let par = Par { u: a, h: 0.0 };
            let (y, d) = (g.u(-1.0, 1.0), g.u(-1.0, 1.0) * f64::sqrt(1.0 + a.abs()));
            let r = 1e-9;
            let at = Pt { y: E { h: y, l: 0.0, r }, d: E { h: d, l: 0.0, r }, e: 0 };
            let (u, v) = (y + g.u(-0.99, 0.99) * r, d + g.u(-0.99, 0.99) * r);
            let true_at = Pt { y: <Ball as Re>::f(u), d: <Ball as Re>::f(v), e: 0 };
            let mut w = Work { max: 1_000_000, used: 0 };
            let p = Job::<E>::new(par, s, 100).steps(at, x0, x, &mut w).unwrap();
            let q = Job::<Ball>::new(par, s, 500).steps(true_at, x0, x, &mut w).unwrap();
            share(&p.y(), &q.y());
            share(&p.d(), &q.d());
        }
    }

    /// The two routes for W's data and phase against the Gamma function of real arguments and known values
    #[test]
    fn complex_gamma() {
        for p in [100u64, 400] {
            let v = lgamma_c(0.25, &<Ball as Re>::f(0.0), p).unwrap();
            // Gamma(1/4) (DLMF 5.4.7 is Gamma(1/3); this one from the ball's own real function)
            let w = Ball::log(&Sc { ..<Ball as Re>::f(0.25).rgamma(p) }.v, p).unwrap();
            let e = <Ball as Re>::f(0.25).rgamma(p).e;
            let w = Ball::add(&w, &sagebrush_ball::ln2(p).mul_i64(e, p), p).neg();
            assert!(v.re.overlaps(&w) && v.im.contains_zero());
            // |Gamma(1/2 + iy)|^2 = pi / cosh(pi y) (5.4.4)
            for y in [0.3, 2.0, 7.5, 27.9, 40.0, 1000.0] {
                let y = <Ball as Re>::f(y);
                let v = lgamma_c(0.5, &y, p).unwrap();
                let t = Ball::mul(&y, &Ball::pi(p), p);
                let c = Ball::add(&Ball::exp(&t, p).unwrap(), &Ball::exp(&t.neg(), p).unwrap(), p).mul_2exp(-1);
                let w = Ball::sub(&Ball::log(&Ball::pi(p), p).unwrap(), &Ball::log(&c, p).unwrap(), p).mul_2exp(-1);
                assert!(v.re.overlaps(&w) && v.re.rel_accuracy_bits() > p as i64 / 2 && v.im.rel_accuracy_bits() > p as i64 / 2, "{v:?} {w}");
            }
        }
        // the branch: phi_2 is about y log y - y, not reduced (y = 100: 360.5174...)
        let v = lgamma_c(0.5, &E::f(100.0), 100).unwrap().im;
        assert!((v.h - (100.0 * 100f64.ln() - 100.0 + 1.0 / 2400.0)).abs() < 1e-6, "{v:?}");
        let v = lgamma_c(0.5, &E::f(20.0), 100).unwrap().im;
        assert!((v.h - (20.0 * 20f64.ln() - 20.0 + 1.0 / 480.0)).abs() < 1e-5, "{v:?}");
    }
}
