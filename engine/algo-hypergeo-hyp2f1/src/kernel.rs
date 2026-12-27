//! The method, once for every number type: the Gauss series with a proved tail
//! bound, the transformations to it, the two connection formulas (generic and
//! logarithmic) at 1, and a Taylor step of the differential equation for the
//! ring around 1 that no transformation brings inside |.| <= 0.75.

use crate::num::{lg, Bound, Cx, Fld, Re};
use crate::par::Par;

/// The most terms a series can have: its index is a double, exact up to here.
pub const TERMS: u64 = 1 << 53;
/// The most bits for a logarithm, an exponential or an angle. They are factors
/// of a value (or stand beside gamma functions, which end at 2800 bits), and
/// two parts of a value that a double can hold are at most 2^2100 apart. So
/// more would change nothing, and these functions can't be stopped halfway.
pub const FACTOR_BITS: u64 = 4096;
/// From this precision on every term asks whether to stop.
const LONG: u64 = 4096;

/// The work left: terms of series, weighted by `Re::cost`.
pub struct Work<'a> {
    pub left: u64,
    pub max_terms: u64,
    /// A limit of `Options` ended something: more might give the value.
    pub limited: bool,
    /// The last series has too many terms, for `max_terms` or for any index: more bits don't help it.
    pub too_long: bool,
    /// Asked in every loop; true ends the call.
    pub stop: &'a mut dyn FnMut() -> bool,
    pub stopped: bool,
}

impl Work<'_> {
    /// Asks whether to stop; None then, and from then on.
    pub fn poll(&mut self) -> Option<()> {
        sagebrush_interrupt::check();
        self.stopped = self.stopped || (self.stop)();
        if self.stopped { None } else { Some(()) }
    }
    /// The same between the operations of one term, where each takes long.
    #[inline]
    fn poll_within(&mut self, p: u64) -> Option<()> {
        if p > LONG { self.poll() } else { Some(()) }
    }
    /// Takes `cost` from what is left, or None.
    pub fn pay(&mut self, cost: u64) -> Option<()> {
        match self.left.checked_sub(cost) {
            Some(left) => self.left = left,
            None => {
                self.limited = true;
                return None;
            }
        }
        Some(())
    }
    /// Pays for one term; None when the budget is used up.
    #[inline]
    fn step<T: Re, K: Fld<T>>(&mut self, n: u64, p: u64) -> Option<()> {
        if n % 64 == 63 {
            self.poll()?;
            if n >= self.max_terms {
                self.limited |= n < TERMS;
                self.too_long = true;
                return None;
            }
            self.pay(64 * T::cost(p) * K::PARTS)?;
        } else {
            self.poll_within(p)?;
        }
        Some(())
    }
    /// Pays for a value of the gamma or digamma function (its cost in `Ball`
    /// grows like p^2).
    fn gamma<T: Re>(&mut self, p: u64) -> Option<()> {
        self.poll()?;
        self.pay(T::cost(p) * (8 + p / 16))
    }
}

/// a, b, c exactly.
#[derive(Clone, Copy, Debug)]
pub struct Abc {
    pub a: Par,
    pub b: Par,
    pub c: Par,
}

impl Abc {
    fn ca(&self) -> Par {
        self.c.sub(&self.a)
    }
    fn cb(&self) -> Par {
        self.c.sub(&self.b)
    }
    /// c - a - b
    fn s(&self) -> Par {
        self.ca().sub(&self.b)
    }
    /// Pfaff: F(a, b; c; z) = (1-z)^-a F(a, c-b; c; z/(z-1)) (DLMF 15.8.1)
    pub fn pfaff(&self) -> Abc {
        Abc { b: self.cb(), ..*self }
    }
    pub fn swap(&self) -> Abc {
        Abc { a: self.b, b: self.a, c: self.c }
    }
    /// Euler: F(a, b; c; z) = (1-z)^(c-a-b) F(c-a, c-b; c; z) (DLMF 15.8.1)
    pub fn euler(&self) -> Abc {
        Abc { a: self.ca(), b: self.cb(), c: self.c }
    }
    /// The parameters of the derivative: F' = (ab/c) F(a+1, b+1; c+1) (DLMF 15.5.1)
    fn up(&self) -> Abc {
        Abc { a: self.a.plus(1.0), b: self.b.plus(1.0), c: self.c.plus(1.0) }
    }
    /// The degree when the series ends.
    pub fn degree(&self) -> Option<u64> {
        match (self.a.neg_int(), self.b.neg_int()) {
            (Some(x), Some(y)) => Some(x.min(y)),
            (x, y) => x.or(y),
        }
    }
    /// 1 - the distance of c - a - b from an integer, as bits lost to it.
    pub fn near_bits(&self) -> f64 {
        let (_, d) = self.s().near_int();
        if d.is_zero() { 0.0 } else { (-lg(d.f())).max(0.0) }
    }
}

/// A point: z, x = 1 - z and log x (which knows the side of the cut).
#[derive(Clone)]
pub struct Pt<K> {
    pub z: K,
    pub x: K,
    pub lx: K,
}

impl<K> Pt<K> {
    /// w = z/(z-1), 1 - w = 1/x, log(1 - w) = -log x (on the cut as well).
    pub fn pfaff<T: Re>(&self, p: u64) -> Option<Pt<K>>
    where
        K: Fld<T>,
    {
        let one = K::real(T::num(1.0));
        Some(Pt { z: self.z.div_k(&self.x.neg_k(), p)?, x: one.div_k(&self.x, p)?, lx: self.lx.neg_k() })
    }
}

/// x^s = e^(s log x); for an integer s and x real or |s| <= 32 without the
/// angle, so that a real power is exactly real, on the cut as well.
pub fn pow<T: Re, K: Fld<T>>(pt: &Pt<K>, s: &Par, p: u64) -> Option<K> {
    let one = K::real(T::num(1.0));
    if s.is_zero() {
        return Some(one);
    }
    let int = s.is_int();
    if let Some(k) = s.int().filter(|k| k.abs() <= 32) {
        let (mut r, mut b, mut n) = (one.clone(), pt.x.clone(), k.unsigned_abs());
        while n > 0 {
            if n & 1 == 1 {
                r = r.mul_k(&b, p + 8);
            }
            n >>= 1;
            if n > 0 {
                b = b.mul_k(&b, p + 8);
            }
        }
        return if k < 0 { one.div_k(&r, p) } else { Some(r) };
    }
    let p = p.min(FACTOR_BITS);
    // (|s log x| 2^-p is the relative error: as many bits more)
    let q = p + 8 + (lg(s.f()) + pt.lx.lg_k()).clamp(0.0, 1100.0) as u64;
    let on_axis = pt.x.im().map_or(true, is_zero);
    let negative = on_axis && pt.x.re().round().0 < 0.0;
    if on_axis && int {
        let r = pt.lx.re().mul(&T::par(s), q).exp(p + 8)?;
        return Some(K::real(if negative && s.near_int().0 { r.neg() } else { r }));
    }
    if negative {
        // |x|^s (cos pi s -+ i sin pi s), exactly 0 where the sine or cosine is
        // (a real point on the cut has rational functions only: None)
        let below = pt.lx.im()?.round().0 < 0.0;
        let r = pt.lx.re().mul(&T::par(s), q).exp(p + 8)?;
        let (sin, cos) = (sin_pi::<T>(s, p + 8)?, sin_pi::<T>(&s.plus(0.5), p + 8)?);
        return Some(K::of(r.mul(&cos, p), r.mul(&if below { sin.neg() } else { sin }, p)));
    }
    pt.lx.scale(&T::par(s), q).exp_k(p + 8)
}

/// `pow` as a factor of a way: where it fails with all the bits it can use (its
/// logarithm is beyond `exp`'s range), more don't help the way.
fn factor<T: Re, K: Fld<T>>(pt: &Pt<K>, s: &Par, p: u64, w: &mut Work) -> Option<K> {
    let r = pow::<T, K>(pt, s, p);
    w.too_long |= r.is_none() && p >= FACTOR_BITS;
    r
}

/// Exactly 0.
fn is_zero<T: Re>(x: &T) -> bool {
    x.lg() == f64::NEG_INFINITY && x.lg_err() == f64::NEG_INFINITY
}

/// Upper and lower bounds for |x + n|, x known to a relative 2^-52.
fn near(x: f64, n: f64) -> (f64, f64) {
    let (v, d) = (x + n, (x.abs() + n) * 1e-15);
    (v.abs() + d, v - d)
}

/// r >= |t_(m+1) / t_m| for every m >= n, t the terms of F(a, b; c; z), z <=
/// |z|: SPEC.md, "The tail". None while c + n is not certainly positive.
///
/// For m >= n: |a+m|/(m+1) <= max(1, |a+n|/(n+1)): while a + m < 0 its modulus
/// falls; once positive, (a+m)/(m+1) is monotone with limit 1. Likewise
/// |b+m|/(c+m) <= max(1, |b+n|/(c+n)) for c + n > 0; and with a, b exchanged.
fn ratio(a: f64, b: f64, c: f64, z: f64, n: f64) -> Option<f64> {
    let (a, b) = (near(a, n).0, near(b, n).0);
    let (_, c) = near(c, n);
    if !(c > 0.0) {
        return None;
    }
    let q = |x: f64, y: f64| (x / y).max(1.0);
    let n1 = n + 1.0;
    // (+ the least double: z may be subnormal)
    Some((q(a, n1) * q(b, c)).min(q(b, n1) * q(a, c)) * z * (1.0 + 1e-14) + 5e-324)
}

/// Whether the bound for the tail can't come below 1 at any index a series can
/// reach: `ratio` falls with n. Such a series needs more than `TERMS` terms.
fn endless(a: f64, b: f64, c: f64, z: f64) -> bool {
    !ratio(a, b, c, z, TERMS as f64).is_some_and(|r| r < 1.0)
}

/// Whether to test for the end after term n (the test costs as much as a term).
fn look(n: u64) -> bool {
    n < 4 || n % 4 == 3
}

/// F(a, b; c; z) by its series, c + n nonzero for every n used. With `cut`,
/// the sum of the first `cut` terms only. The tail is enclosed.
pub fn series<T: Re, K: Fld<T>>(q: &Abc, z: &K, cut: Option<u64>, p: u64, w: &mut Work) -> Option<K> {
    if z.im().is_some_and(is_zero) {
        return Some(K::real(series::<T, T>(q, z.re(), cut, p, w)?));
    }
    let end = match (cut, q.degree().and_then(|d| d.checked_add(1))) {
        (Some(x), Some(y)) => Some(x.min(y)),
        (x, y) => x.or(y),
    };
    let (af, bf, cf) = (q.a.f(), q.b.f(), q.c.f());
    let (a, b, c) = (T::par(&q.a), T::par(&q.b), T::par(&q.c));
    let zu = z.up_k();
    if end.map_or(true, |n| n > TERMS) && endless(af, bf, cf, zu) {
        w.too_long = true;
        return None;
    }
    let mut t = K::real(T::num(1.0));
    if end == Some(0) {
        return Some(K::real(T::num(0.0)));
    }
    let mut s = t.clone();
    let mut n = 0u64;
    // t is a midpoint, |t_n - t| <= et; s is the sum of the midpoints, its own
    // roundings enclosed, and es the sum of the et. (Enclosures of the t_n
    // themselves, as rectangles, would grow by sqrt 2 at each product.)
    let mut et = T::R::of(0.0);
    let mut es = et;
    let zb = z.upper_k();
    loop {
        if end == Some(n + 1) {
            return Some(s.grow_k(es));
        }
        // (terms t_0 .. t_n are in s)
        let nf = n as f64;
        if let Some(r) = look(n).then(|| ratio(af, bf, cf, zu, nf)).flatten() {
            if r < 1.0 {
                let f = r / (1.0 - r) * (1.0 + 1e-14);
                if t.lg_k() + lg(f) <= s.lg_k() - p as f64 {
                    return Some(s.widen_k(&t, f).grow_k(es.plus(et.times(T::R::of(f)))));
                }
            }
        }
        w.step::<T, K>(n, p)?;
        let k = T::num(nf);
        let num = a.add(&k, p).mul(&b.add(&k, p), p);
        let den = c.add(&k, p).mul(&T::num(nf + 1.0), p);
        let k = num.div(&den, p)?;
        let e;
        (t, e) = t.mul_k(z, p).scale(&k, p).split_k();
        et = et.times(zb).times(k.upper()).plus(e);
        es = es.plus(et);
        s = s.add_k(&t, p);
        n += 1;
    }
}

/// A product of values of the gamma function: k e^l.
struct Gam<T> {
    k: T,
    l: T,
    p: u64,
}

impl<T: Re> Gam<T> {
    fn new(p: u64) -> Self {
        Gam { k: T::num(1.0), l: T::num(0.0), p }
    }
    /// times Gamma(x) (or over it): None at a pole of what is multiplied.
    /// Below 1/2: Gamma(x) = pi / (sin(pi x) Gamma(1-x)) (DLMF 5.5.3).
    fn gamma(mut self, x: &Par, over: bool, w: &mut Work) -> Option<Self> {
        w.gamma::<T>(self.p)?;
        let p = self.p;
        if x.neg_int().is_some() {
            if !over {
                return None;
            }
            self.k = T::num(0.0);
            return Some(self);
        }
        let low = x.f() < 0.5;
        let y = if low { x.neg().plus(1.0) } else { *x };
        // (log Gamma(y) needs log2 (y log y) more bits)
        let q = p + 8 + (lg(y.f()) + 11.0).clamp(0.0, 1100.0) as u64;
        let (l, d) = T::par(&y).gamma_parts(q)?;
        // Gamma(y) = e^l / d, up = it multiplies
        let up = low == over;
        self.l = if up { self.l.add(&l, q) } else { self.l.sub(&l, q) };
        self.k = if up { self.k.div(&d, p)? } else { self.k.mul(&d, p) };
        if low {
            let r = sin_pi::<T>(x, p)?.div(&T::pi(p), p)?;
            self.k = if over { self.k.mul(&r, p) } else { self.k.div(&r, p)? };
        }
        Some(self)
    }
    fn value(self) -> Option<T> {
        Some(self.k.mul(&self.l.exp(self.p)?, self.p))
    }
}

/// sin(pi x), relatively accurate next to every integer.
pub fn sin_pi<T: Re>(x: &Par, p: u64) -> Option<T> {
    let (odd, d) = x.near_int();
    let y = T::par(&d).mul(&T::pi(p + 8), p + 8);
    let s = if lg(d.f()) < -20.0 {
        // y (1 - y^2/6 + y^4/120 - ...): alternating, |y| < 2^-18
        let y2 = y.mul(&y, p);
        let mut t = T::num(1.0);
        let mut s = t.clone();
        let mut k = 1.0;
        // (each term is 2^-38 of the last: at most p/38 + 2 of them)
        for _ in 0..p / 38 + 2 {
            t = t.mul(&y2, p).div(&T::num(2.0 * k * (2.0 * k + 1.0)), p)?.neg();
            s = s.add(&t, p);
            k += 1.0;
        }
        s.widen(&t, 1.0).mul(&y, p)
    } else {
        y.sincos(p + 24)?.0
    };
    Some(if odd { s.neg() } else { s })
}

/// psi(x); below 1/2 by psi(x) = psi(1-x) - pi cot(pi x) (DLMF 5.5.4).
fn psi<T: Re>(x: &Par, p: u64, w: &mut Work) -> Option<T> {
    w.gamma::<T>(p)?;
    if x.f() >= 0.5 {
        return T::par(x).digamma(p);
    }
    let r = T::par(&x.neg().plus(1.0)).digamma(p)?;
    let (_, d) = x.near_int();
    let q = p + 24;
    let c = T::par(&d).mul(&T::pi(q), q).sincos(q)?.1;
    let (odd, _) = x.near_int();
    let s = sin_pi::<T>(x, q)?;
    let cot = T::pi(q).mul(&c, q).div(&if odd { s.neg() } else { s }, q)?;
    Some(r.sub(&cot, p))
}

/// F(a, b; c; z) from the series in x = 1 - z, |x| < 1 (neither a, b, c - a
/// nor c - b a nonpositive integer: those end elsewhere).
fn conn<T: Re, K: Fld<T>>(q: &Abc, pt: &Pt<K>, p: u64, w: &mut Work) -> Option<K> {
    let x = &pt.x;
    let s = q.s();
    if s.is_int() {
        // (an m above the limit on terms can't be summed)
        let m = s.int().unwrap_or(i64::MAX);
        if m.unsigned_abs() > w.max_terms {
            w.limited |= m.unsigned_abs() <= TERMS;
            w.too_long = true;
            return None;
        }
        return if m < 0 {
            // Euler first: c - a - b changes sign
            Some(pow::<T, K>(pt, &s, p)?.mul_k(&conn_log(&q.euler(), pt, m.unsigned_abs(), p, w)?, p))
        } else {
            conn_log(q, pt, m as u64, p, w)
        };
    }
    // DLMF 15.8.4 with 15.1.2
    let e = q.euler();
    let g1 = Gam::<T>::new(p).gamma(&q.c, false, w)?.gamma(&s, false, w)?.gamma(&e.a, true, w)?.gamma(&e.b, true, w)?.value()?;
    let g2 = Gam::<T>::new(p).gamma(&q.c, false, w)?.gamma(&s.neg(), false, w)?.gamma(&q.a, true, w)?.gamma(&q.b, true, w)?.value()?;
    let f1 = series::<T, K>(&Abc { a: q.a, b: q.b, c: s.neg().plus(1.0) }, x, None, p, w)?;
    let f2 = series::<T, K>(&Abc { a: e.a, b: e.b, c: s.plus(1.0) }, x, None, p, w)?;
    let t2 = pow::<T, K>(pt, &s, p)?.mul_k(&f2, p).scale(&g2, p);
    Some(f1.scale(&g1, p).add_k(&t2, p))
}

/// c = a + b + m, m >= 0 an integer: DLMF 15.8.10,
///   F = G(c)G(m)/(G(a+m)G(b+m)) sum_(k<m) (a)_k (b)_k / (k! (1-m)_k) x^k
///     - (-x)^m G(c)/(G(a)G(b) m!) sum_k (a+m)_k (b+m)_k / (k! (m+1)_k) x^k
///         [log x - psi(k+1) - psi(k+m+1) + psi(a+m+k) + psi(b+m+k)].
fn conn_log<T: Re, K: Fld<T>>(q: &Abc, pt: &Pt<K>, m: u64, p: u64, w: &mut Work) -> Option<K> {
    let (x, lx) = (&pt.x, &pt.lx);
    let mf = m as f64;
    let (am, bm) = (q.a.plus(mf), q.b.plus(mf));
    let m1 = Par::new(mf + 1.0);
    let mut first = K::real(T::num(0.0));
    if m > 0 {
        let g = Gam::<T>::new(p).gamma(&q.c, false, w)?.gamma(&Par::new(mf), false, w)?.gamma(&am, true, w)?.gamma(&bm, true, w)?.value()?;
        first = series::<T, K>(&Abc { a: q.a, b: q.b, c: Par::new(1.0 - mf) }, x, Some(m), p, w)?.scale(&g, p);
    }
    let g = Gam::<T>::new(p).gamma(&q.c, false, w)?.gamma(&q.a, true, w)?.gamma(&q.b, true, w)?.gamma(&m1, true, w)?.value()?;
    let g = if m % 2 == 0 { g.neg() } else { g };
    let (a, b) = (T::par(&am), T::par(&bm));
    let (af, bf, cf) = (am.f(), bm.f(), mf + 1.0);
    let one = T::num(1.0);
    let mut l = psi::<T>(&am, p, w)?.add(&psi(&bm, p, w)?, p).sub(&psi(&Par::new(1.0), p, w)?, p).sub(&psi(&m1, p, w)?, p);
    let mut t = K::real(one.clone());
    let xu = x.up_k();
    if endless(af, bf, cf, xu) {
        w.too_long = true;
        return None;
    }
    let mut s = lx.add_k(&K::real(l.clone()), p);
    let mut n = 0u64;
    // (et, es: as in `series`)
    let mut et = T::R::of(0.0);
    let mut es = et;
    let xb = x.upper_k();
    loop {
        let nf = n as f64;
        let br = lx.add_k(&K::real(l.clone()), p);
        if let (Some(r), true) = (look(n).then(|| ratio(af, bf, cf, xu, nf)).flatten(), near(af, nf).1 > 0.0 && near(bf, nf).1 > 0.0) {
            if r < 1.0 {
                // |bracket_(n+i)| <= |bracket_n| + D i, D the sum of the
                // moduli of the four increments at n, each falling with n
                let d = 1.0 / near(af, nf).1 + 1.0 / near(bf, nf).1 + 2.0 / (nf + 1.0);
                let f = (r / (1.0 - r) * br.up_k() + d * r / ((1.0 - r) * (1.0 - r))) * (1.0 + 1e-14);
                if t.lg_k() + lg(f) <= s.lg_k() - p as f64 {
                    s = s.widen_k(&t, f).grow_k(es.plus(et.times(T::R::of(f))));
                    break;
                }
            }
        }
        w.step::<T, K>(n, p)?;
        let k = T::num(nf);
        let (an, bn) = (a.add(&k, p), b.add(&k, p));
        let (k1, c1) = (T::num(nf + 1.0), T::num(mf + nf + 1.0));
        let k = an.mul(&bn, p).div(&k1.mul(&c1, p), p)?;
        let e;
        (t, e) = t.mul_k(x, p).scale(&k, p).split_k();
        et = et.times(xb).times(k.upper()).plus(e);
        l = l.add(&one.div(&an, p)?, p).add(&one.div(&bn, p)?, p).sub(&one.div(&k1, p)?, p).sub(&one.div(&c1, p)?, p);
        let br = lx.add_k(&K::real(l.clone()), p);
        es = es.plus(et.times(br.upper_k()));
        s = s.add_k(&t.mul_k(&br, p), p);
        n += 1;
    }
    Some(first.add_k(&pow::<T, K>(pt, &Par::new(mf), p)?.mul_k(&s, p).scale(&g, p), p))
}

/// How a value is reached.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Way {
    /// the series in z
    Direct,
    /// Pfaff, with (1-z)^-a or (1-z)^-b
    PfaffA,
    PfaffB,
    /// Euler: (1-z)^(c-a-b) times the series of c-a, c-b
    Euler,
    /// series in 1 - z
    AtOne,
    /// Pfaff, then 1 - w = 1/(1-z)
    AtInf,
    /// a Taylor step from |z0| = 0.6
    StepOut,
    /// a Taylor step from |1 - z0| = 1.7
    StepIn,
}

pub fn run<T: Re, K: Fld<T>>(way: Way, q: &Abc, pt: &Pt<K>, p: u64, w: &mut Work) -> Option<K> {
    let pf = |q: Abc, w: &mut Work| {
        let v = pt.pfaff::<T>(p)?;
        Some(factor::<T, K>(pt, &q.a.neg(), p, w)?.mul_k(&series(&q.pfaff(), &v.z, None, p, w)?, p))
    };
    match way {
        Way::Direct => series(q, &pt.z, None, p, w),
        Way::PfaffA => pf(*q, w),
        Way::PfaffB => pf(q.swap(), w),
        Way::Euler => Some(factor::<T, K>(pt, &q.s(), p, w)?.mul_k(&series(&q.euler(), &pt.z, None, p, w)?, p)),
        Way::AtOne => conn(q, pt, p, w),
        Way::AtInf => {
            let v = pt.pfaff::<T>(p)?;
            Some(factor::<T, K>(pt, &q.a.neg(), p, w)?.mul_k(&conn(&q.pfaff(), &v, p, w)?, p))
        }
        Way::StepOut | Way::StepIn => None, // (complex only: `step`)
    }
}

/// g_n of SPEC.md, "The Taylor step", at the last index a series can reach.
fn g_last(rs: f64, q: f64, ab3: f64, ab2: f64) -> f64 {
    let n = TERMS as f64;
    rs + (q + 2.0 * (ab3 + ab2 / n)) / n
}

/// F(z) by the Taylor series at z0 of the solution with F(z0), F'(z0) from
/// `run(way)`, |z - z0| < min(|z0|, |1 - z0|). `side`: 1 above, -1 below, for
/// z0 on the cut. SPEC.md, "The Taylor step", has the recurrence and the proof
/// of the tail bound.
pub fn step<T: Re>(way: Way, q: &Abc, z: &Cx<T>, z0: (f64, f64), side: f64, p: u64, w: &mut Work) -> Option<Cx<T>> {
    let c0 = Cx { re: T::num(z0.0), im: T::num(z0.1) };
    let one = Cx::real(T::num(1.0));
    let x0 = one.sub_k(&c0, p);
    let base = Pt { lx: log::<T>(&x0, side, p)?, x: x0.clone(), z: c0.clone() };
    let f0 = run::<T, Cx<T>>(way, q, &base, p, w)?;
    let k = T::par(&q.a).mul(&T::par(&q.b), p).div(&T::par(&q.c), p)?;
    let f1 = run::<T, Cx<T>>(way, &q.up(), &base, p, w)?.scale(&k, p);

    let (a, b, c) = (T::par(&q.a), T::par(&q.b), T::par(&q.c));
    let u = z.sub_k(&c0, p);
    let p0 = c0.mul_k(&x0, p);
    let p1 = x0.sub_k(&c0, p);
    let q0 = Cx::real(c).sub_k(&c0.scale(&a.add(&b, p).add(&T::num(1.0), p), p), p);
    let up = u.div_k(&p0, p)?;
    let (c1, cc, u2) = (p1.mul_k(&up, p), q0.mul_k(&up, p), u.mul_k(&up, p));
    // bounds for the tail
    let (uu, p0u) = (u.up_k(), p0.up_k());
    let (r, s) = (one.div_k(&c0, p)?.up_k(), one.div_k(&x0, p)?.up_k());
    let rs = r.max(s);
    let q1 = p1.add_k(&p1, p).sub_k(&q0, p).up_k();
    let (af, bf) = (q.a.f(), q.b.f());
    let ab3 = (af + bf - 3.0).abs() + (af.abs() + bf.abs() + 3.0) * 1e-15;
    let ab2 = (af * bf - 2.0).abs() + ((af * bf).abs() + 2.0) * 1e-15;

    // t0, t1: midpoints of y_n u^n and y_(n+1) u^(n+1), r0 and r1 bounds for
    // their errors; m a bound for the errors' norm of SPEC.md at n, which
    // shrinks with the terms where r0 and r1 alone would not
    let of = T::R::of;
    let (t1, r1) = f1.mul_k(&u, p).split_k();
    let (t0, r0) = f0.split_k();
    let ((mut t0, mut r0), (mut t1, mut r1)) = ((t0, r0), (t1, r1));
    let mut sum = t0.add_k(&t1, p);
    let mut es = r0.plus(r1);
    let (rsu, rsp) = (of(rs * uu * (1.0 + 1e-14)), of((r + s) * p0u * (1.0 + 1e-14)));
    let mut m = r1.plus(rsu.times(r0));
    let mut n = 0u64;
    loop {
        // sum = through t1
        let nf = n as f64;
        let g = rs + (q1 * (r + s) + 2.0 * (ab3 + ab2 / (nf + 1.0))) / (nf + 2.0);
        let h = g * uu * (1.0 + 1e-13);
        if h < 1.0 && look(n) {
            let f = 2.0 * p0u / uu * h * h / (1.0 - h) * (1.0 + 1e-13);
            let f0 = f * rs * uu * (1.0 + 1e-13);
            if (t1.lg_k() + lg(f)).max(t0.lg_k() + lg(f0)) <= sum.lg_k() - p as f64 {
                return Some(sum.widen_k(&t1, f).widen_k(&t0, f0).grow_k(es.plus(m.times(of(f)))));
            }
        }
        if n == 0 && !(g_last(rs, q1 * (r + s), ab3, ab2) * uu < 1.0) {
            w.too_long = true;
            return None;
        }
        w.step::<T, Cx<T>>(n, p)?;
        let k = T::num(nf);
        let i = T::num(1.0).div(&T::num(nf + 2.0), p)?;
        w.poll_within(p)?;
        let ca = c1.scale(&k, p).add_k(&cc, p).scale(&i, p);
        let cb = u2.scale(&a.add(&k, p).mul(&b.add(&k, p), p).div(&T::num(nf + 1.0), p)?.mul(&i, p), p);
        w.poll_within(p)?;
        let (t2, e) = t0.mul_k(&cb, p).sub_k(&t1.mul_k(&ca, p), p).split_k();
        // two bounds for the new error and norm, from each other
        let r2 = ca.upper_k().times(r1).plus(cb.upper_k().times(r0)).plus(e);
        m = of(h).times(m).plus(e).least(r2.plus(rsu.times(r1)));
        let r2 = r2.least(rsp.times(m));
        es = es.plus(r2);
        sum = sum.add_k(&t2, p);
        (t0, r0, t1, r1) = (t1, r1, t2, r2);
        n += 1;
    }
}

/// log x for a complex x; on the negative axis (x.im exactly 0) z = 1 - x is
/// on the cut, and z above it (`side` > 0) puts x below its own.
pub fn log<T: Re>(x: &Cx<T>, side: f64, p: u64) -> Option<Cx<T>> {
    let p = p.min(FACTOR_BITS);
    if is_zero(&x.im) {
        let (pos, m) = if x.re.round().0 > 0.0 { (true, x.re.clone()) } else { (false, x.re.neg()) };
        let im = if pos { T::num(0.0) } else if side > 0.0 { T::pi(p).neg() } else { T::pi(p) };
        return Some(Cx { re: m.ln(p)?, im });
    }
    // log|x| = log m + log(1 + r^2)/2, m the larger part, r the quotient
    let ab = |v: &T| if v.round().0 < 0.0 { v.neg() } else { v.clone() };
    let (u, v) = (ab(&x.re), ab(&x.im));
    let (m, o) = if u.up() >= v.up() { (u, v) } else { (v, u) };
    let r = o.div(&m, p + 8)?;
    let h = T::num(1.0).add(&r.mul(&r, p + 8), p + 8).ln(p + 8)?.half();
    Some(Cx { re: m.ln(p + 8)?.add(&h, p), im: T::atan2(&x.im, &x.re, p)? })
}

/// F(a, b; c; 1) = G(c)G(c-a-b)/(G(c-a)G(c-b)), c - a - b > 0 (DLMF 15.4.20).
pub fn gauss<T: Re>(q: &Abc, p: u64, w: &mut Work) -> Option<T> {
    let e = q.euler();
    Gam::<T>::new(p).gamma(&q.c, false, w)?.gamma(&q.s(), false, w)?.gamma(&e.a, true, w)?.gamma(&e.b, true, w)?.value()
}

/// The exact sum of a series that ends, d <= 300, as numerator and
/// denominator: only to decide whether a part of it is exactly 0.
pub fn exact_zero(q: &Abc, z: (f64, f64), d: u64, w: &mut Work) -> Option<(bool, bool)> {
    use sagebrush_ball::{Ball, CBall};
    const P: u64 = u64::MAX;
    let ball = |x: f64| <Ball as Re>::num(x);
    let z = CBall::new(ball(z.0), ball(z.1));
    let (a, b, c) = (<Ball as Re>::par(&q.a), <Ball as Re>::par(&q.b), <Ball as Re>::par(&q.c));
    let (mut num, mut den) = (CBall::real(Ball::one()), Ball::one());
    for k in (0..d as i64).rev() {
        w.poll()?;
        let kb = Ball::from_i64(k);
        let e = Ball::mul(&Ball::add(&c, &kb, P), &Ball::from_i64(k + 1), P);
        let f = Ball::mul(&Ball::add(&a, &kb, P), &Ball::add(&b, &kb, P), P);
        // 1 + f z (num/den) / e
        den = Ball::mul(&den, &e, P);
        num = CBall::real(den.clone()).add(&num.mul(&z, P).scale(&f, P), P);
    }
    let zero = |x: &Ball| x.is_exact() && !x.is_nonzero();
    Some((zero(&num.re), zero(&num.im)))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `ratio` at n bounds |t_(m+1)/t_m| for every m >= n: each factor of its
    /// formula is needed at some of these, and so is the least double added.
    #[test]
    fn ratio_bounds_every_later_ratio() {
        let mut s = 0x9e3779b97f4a7c15u64;
        let mut u = move |a: f64, b: f64| {
            s ^= s << 13;
            s ^= s >> 7;
            s ^= s << 17;
            a + (b - a) * ((s >> 11) as f64 / (1u64 << 53) as f64)
        };
        // (tight for some: a bound twice too large everywhere would pass otherwise)
        let mut tight = 0;
        for i in 0..20000 {
            let r = if i % 2 == 0 { 8.0 } else { 200.0 };
            let (a, b, c, n) = (u(-r, r), u(-r, r), u(-r, r), u(0.0, 60.0).floor());
            // z = k 2^-1074, and an ordinary one; compared after scaling by 2^t
            for (z, t) in [((1.0 + u(0.0, 4.0).floor()) * 5e-324, 1000), (0.5, 0)] {
                let Some(q) = ratio(a, b, c, z, n) else { continue };
                let t = 2f64.powi(t);
                let worst = (0..400).map(|i| n + i as f64).map(|m| ((a + m) / (m + 1.0) * ((b + m) / (c + m))).abs()).fold(0.0, f64::max);
                assert!(q * t >= worst * (z * t) * (1.0 - 1e-12), "{a} {b} {c} {z:e} {n}: {q:e} {worst}");
                tight += (z == 0.5 && q <= worst * z * (1.0 + 1e-9)) as u32;
            }
        }
        assert!(tight > 1000, "{tight}");
    }
}
