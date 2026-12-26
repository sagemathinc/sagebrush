//! The expansion of SPEC.md, "The expansion": solutions of y'' = e P y, P = k x^2/4 + c > 0 with e, k = +-1,
//! as p^(-1/2) exp(+- int p) (e = 1) or p^(-1/2) cos, sin(int p) (e = -1), and the bound of its error.

use crate::num::*;
use crate::tables::{KA, KB, NS};

/// One of the four cases, with c exactly.
#[derive(Clone)]
pub struct Eq<R> {
    pub e: f64,
    pub k: f64,
    pub c: R,
}

/// How far the expansion goes and what it is off by: N terms, and a bound for V = int |F'| (2.7.25).
#[derive(Clone, Copy, Debug)]
pub struct Cut {
    pub n: usize,
    pub v: f64,
}

/// P = k x^2/4 + c to nearly full double accuracy, for c a pair of doubles.
pub fn big_p(k: f64, c: E, x: f64) -> f64 {
    let x = x.abs().min(1e100);
    let q = E::f(x).mul(&E::f(0.25 * k * x), 0).add(&c, 0);
    // (|error| <= r; rounded down)
    (q.h - q.r - q.l.abs()) * (1.0 - 1e-14)
}

fn small_pow(x: f64, n: usize) -> f64 {
    let (mut r, mut b, mut n) = (1.0, x, n);
    while n > 0 {
        if n & 1 == 1 {
            r *= b;
        }
        b *= b;
        n >>= 1;
    }
    r
}

/// The smallest number of terms whose bound V is at most `tol`; k = 1: V over [x, oo), x >= 0; k = -1: V over
/// [0, x].  SPEC.md, "The bound".  (Plain doubles: every sum has positive terms, and the factor 1 + 1e-9 at the
/// end covers their rounding.)
pub fn cut(k: f64, c: E, x: f64, tol: f64) -> Option<Cut> {
    let x = x.abs().min(1e100);
    let p = big_p(k, c, x);
    if !(p > 1e-200) {
        return None;
    }
    let b = 0.5 * x / p.sqrt();
    let t = b * b;
    let w = 1.0 / (p * p);
    // K_m times the power of t that goes with it is K_m z^m, with z = 1, t or 1 + t
    let (which, z) = if k < 0.0 { (2, 1.0 + t) } else if t <= 1.0 { (0, 1.0) } else { (1, t) };
    let get = |q: &(f64, f64, f64)| match which {
        0 => q.0,
        1 => q.1,
        _ => q.2,
    };
    let u = z * w;
    if !(u < 0.05) {
        return None;
    }
    for (i, &n) in NS.iter().enumerate() {
        let (mut lack, mut r) = (0.0, 1.0);
        for q in KA.iter().take(n) {
            r *= u;
            lack += get(q) * r;
        }
        if lack > 0.5 {
            continue;
        }
        // sum over m of K_m z^m int P^(1/2 - 2m) dx, a factor P taken out
        let mut v = 0.0;
        let mut r = small_pow(u, n + 1);
        let far = if k > 0.0 && c.h > 0.0 { p / (c.h * (1.0 - 1e-15)) } else { 0.0 };
        let mut g = small_pow(far, 2 * n + 1);
        for (q, m) in KB[i].iter().zip(n + 1..) {
            let m = m as f64;
            let int = if k < 0.0 {
                2.0 * (b / (1.0 + t)).min(if b > 0.0 { 1.0 / ((2.0 * m - 1.0) * b) } else { f64::INFINITY })
            } else {
                let near = if b > 0.0 { 1.0 / ((2.0 * m - 1.0) * b.min(1.0)) } else { f64::INFINITY };
                if far > 0.0 { near.min(2.0 * 0.88622693 / (2.0 * m - 2.0).sqrt() * g) } else { near }
            };
            v += get(q) * r * int;
            r *= u;
            g *= far * far;
        }
        let s = 1.0 - lack;
        let v = v * p / (s * s * s) * (1.0 + 1e-9);
        if v <= tol {
            return Some(Cut { n, v: v + 1e-290 });
        }
    }
    None
}

/// What the expansion needs at one point.
pub struct Local<R> {
    pub p: R,
    /// p' / (2 p)
    pub dl: R,
    /// sqrt p
    pub sp: R,
    /// k = 1: int_x^oo of p less its first two parts, that is x sqrt(P)/2 + c log(x/2 + sqrt P) - sum of tails;
    /// k = -1: int_0^x p
    pub phase: R,
}

/// (x >= 0 if k = 1)
pub fn local<R: Re>(q: &Eq<R>, x: f64, n: usize, w: u64) -> Local<R> {
    let xh = R::f(x).shift(-1);
    let kk = |r: &R| if q.k < 0.0 { r.neg() } else { r.clone() };
    let pp = kk(&xh.mul(&xh, w)).add(&q.c, w);
    let s = pp.sqrt(w);
    let b = xh.div(&s, w);
    let t = kk(&b.mul(&b, w));
    let iw = pp.mul(&pp, w).inv(w);
    let iw = if q.e * q.k < 0.0 { iw.neg() } else { iw };
    let sum = |tab: Tab, at: &R, z: &R, from: usize, n: usize| {
        // sum over j of z^j Q_j(at), Q the table from its entry `from` on
        let mut r = R::poly(tab, from + n, at, w);
        for j in (0..n).rev() {
            r = r.mul(z, w).add(&R::poly(tab, from + j, at, w), w);
        }
        r
    };
    let big_s = sum(Tab::A, &t, &iw, 0, n);
    let p = s.mul(&big_s, w);
    let dp = kk(&b.mul(&sum(Tab::C, &t, &iw, 0, n), w));
    let dl = dp.div(&p, w).shift(-1);
    let sp = p.sqrt(w);
    let first = xh.mul(&s, w);
    let sg = |r: R| if q.e < 0.0 { r.neg() } else { r };
    let phase = if q.k > 0.0 {
        let z = pp.mul(&b.add(&R::f(1.0), w), w).inv(w);
        let z2 = sg(z.mul(&z, w));
        let tail = sg(sum(Tab::R, &b, &z2, 0, n - 1).mul(&z, w));
        let l = q.c.mul(&xh.add(&s, w).log(w), w);
        first.add(&l, w).sub(&tail, w)
    } else {
        // asin(x / (2 sqrt c)) = the argument of sqrt P + i x/2
        let a = if x >= 0.0 { s.arg(&xh, w) } else { s.arg(&xh.neg(), w).neg() };
        let ic = q.c.inv(w);
        let z = sg(ic.mul(&ic, w));
        let more = sg(sum(Tab::EM, &t.neg(), &z, 0, n - 1).mul(&ic, w)).mul(&b, w);
        first.add(&q.c.mul(&a, w), w).add(&more, w)
    };
    Local { p, dl, sp, phase }
}

/// y and y' at a point, both times 2^e.
#[derive(Clone)]
pub struct Pt<R> {
    pub y: R,
    pub d: R,
    pub e: i64,
}
impl<R: Re> Pt<R> {
    pub fn new(y: Sc<R>, d: Sc<R>) -> Self {
        let zero = |s: &Sc<R>| s.v.is0();
        let e = if zero(&y) { d.e } else if zero(&d) { y.e } else { y.e.max(d.e) };
        let at = |s: Sc<R>| Sc { v: R::f(0.0), e }.add(&s, 4400).put(e);
        Pt { y: at(y), d: at(d), e }
    }
    pub fn y(&self) -> Sc<R> {
        Sc { v: self.y.clone(), e: self.e }.trim()
    }
    pub fn d(&self) -> Sc<R> {
        Sc { v: self.d.clone(), e: self.e }.trim()
    }
    pub fn ok(&self) -> bool {
        self.y.ok() && self.d.ok()
    }
    /// y(-x) seen as a function of x
    pub fn turned(self) -> Self {
        Pt { d: self.d.neg(), ..self }
    }
}
impl<R: Re> Sc<R> {
    /// v for the exponent e
    fn put(&self, e: i64) -> R {
        let k = self.e.saturating_sub(e);
        if k < -1_000_000 && self.v.ok() {
            let l = self.v.size().lg() + k as f64 + 1.0;
            return R::f(0.0).widen(R::M::two(l * (1.0 - 1e-12)));
        }
        self.v.shift(k)
    }
}

/// e^v - 1, rounded up, for 0 <= v < 1/2
fn em1(v: f64) -> f64 {
    v * (1.0 + v) * (1.0 + 1e-12)
}

/// U(a, x) from its behaviour at oo: e^(a/2) (2 p)^(-1/2) exp(-phase)
pub fn from_infinity<R: Re>(q: &Eq<R>, x: f64, cut: Cut, w: u64) -> Pt<R> {
    let l = local(q, x, cut.n, w);
    let g = R::M::of(em1(0.5 * cut.v));
    let y = q.c.shift(-1).sub(&l.phase, w).exp(w);
    let v = y.v.div(&l.sp.mul(&R::f(2.0).sqrt(w), w), w);
    let r = v.size();
    let d = v.mul(&l.p.add(&l.dl, w), w).neg();
    let rd = r.times(g).times(l.p.size().shl(1).plus(l.dl.size()));
    Pt { y: v.widen(r.times(g)), d: d.widen(rd), e: y.e }
}

/// W(a, x) (`neg`: W(a, -x)) from its behaviour at oo; `rho2` = pi/4 + phi_2/2, `amp` = k^(1/2) or k^(-1/2).
pub fn waves_from_infinity<R: Re>(q: &Eq<R>, x: f64, cut: Cut, rho2: &R, amp: &Sc<R>, neg: bool, w: u64) -> Pt<R> {
    let l = local(q, x, cut.n, w);
    let g = R::M::of(em1(cut.v));
    // (c = -a)
    let th = l.phase.sub(&q.c.shift(-1), w).add(rho2, w);
    let (s, c) = th.sincos(w);
    let (f, h) = if neg { (s, c) } else { (c, s.neg()) };
    let y = amp.v.mul(&f, w).div(&l.sp, w);
    let d = amp.v.mul(&h, w).mul(&l.sp, w).sub(&l.dl.mul(&y, w), w);
    let ry = amp.v.div(&l.sp, w).size().times(g);
    let rd = amp.v.mul(&l.sp, w).size().times(g).plus(l.dl.size().times(ry));
    Pt { y: y.widen(ry), d: d.widen(rd), e: amp.e }
}

/// The solution with the values `at` at s, at x (e = 1): it is carried in the direction of increasing phase.
pub fn grow<R: Re>(q: &Eq<R>, at: &Pt<R>, s: f64, x: f64, cut: Cut, w: u64) -> Pt<R> {
    let (l, m) = (local(q, s, cut.n, w), local(q, x, cut.n, w));
    let g = R::M::of(em1(0.5 * cut.v));
    let f = m.phase.sub(&l.phase, w).exp(w);
    let sum = l.sp.mul(&at.y, w);
    let dif = at.d.add(&l.dl.mul(&at.y, w), w).div(&l.sp, w);
    let (a, b) = (sum.add(&dif, w).shift(-1), sum.sub(&dif, w).shift(-1));
    // B e^(-2 phase): f = v 2^e
    let v2 = f.v.mul(&f.v, w).inv(w);
    let b2 = Sc { v: b.mul(&v2, w), e: f.e.saturating_mul(-2) }.put(0);
    let big = a.size().plus(b.size()).times(f.v.size()).times(g);
    let y = a.add(&b2, w).mul(&f.v, w).div(&m.sp, w);
    let ry = big.times(m.sp.inv(w).size());
    let d = a.sub(&b2, w).mul(&f.v, w).mul(&m.sp, w).sub(&m.dl.mul(&y, w), w);
    let rd = big.times(m.sp.size()).shl(1).plus(m.dl.size().times(ry));
    Pt { y: y.widen(ry), d: d.widen(rd), e: at.e.saturating_add(f.e) }
}

/// The solution with the values `at` at 0, at x (e = -1, k = -1).
pub fn swing<R: Re>(q: &Eq<R>, at: &Pt<R>, x: f64, cut: Cut, w: u64) -> Pt<R> {
    let (l, m) = (local(q, 0.0, cut.n, w), local(q, x, cut.n, w));
    let g = R::M::of(em1(cut.v));
    let (sn, cs) = m.phase.sincos(w);
    let (a, b) = (l.sp.mul(&at.y, w), at.d.div(&l.sp, w));
    let y = a.mul(&cs, w).add(&b.mul(&sn, w), w).div(&m.sp, w);
    let big = a.size().plus(b.size()).times(g);
    let ry = big.times(m.sp.inv(w).size());
    let d = b.mul(&cs, w).sub(&a.mul(&sn, w), w).mul(&m.sp, w).sub(&m.dl.mul(&y, w), w);
    let rd = big.times(m.sp.size()).plus(m.dl.size().times(ry));
    Pt { y: y.widen(ry), d: d.widen(rd), e: at.e }
}
