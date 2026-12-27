//! The methods, each over any arithmetic of num.rs.  SPEC.md ("Methods and bounds") states and proves the
//! truncation bounds used here; rounding is in the arithmetic.  Every function returns an enclosure
//! (possibly a wide one, or a bad one), or None when its budget of steps would be exceeded.

use crate::num::*;
use sagebrush_ball::Ball;

/// The precision up to which the engine's log Gamma goes (GAMMA_PREC_MAX, less what is added on the way).
pub const GAMMA_BITS: u64 = 4000;

/// The indices of terms are doubles: past this k + 1 is k.
pub const STEPS_MAX: f64 = 9007199254740992.0;

/// The steps a method may take, and those taken.
pub struct Work {
    pub max: u64,
    pub used: u64,
    /// steps of the recurrence, much cheaper than a node, times a quarter of their bits
    pub light: u64,
    /// the most that one recurrence may add to it
    light_max: u64,
    /// it gave up because its terms cancel too many of the bits: more bits may cure that
    pub short: bool,
    /// it gave up for lack of steps: a larger `max_steps` may cure that
    pub limited: bool,
    pub stopped: bool,
    stop: Option<fn() -> bool>,
    /// steps from one question whether to stop to the next: together well below 50 ms at any precision
    every: u64,
}
impl Work {
    pub fn new(max: u64, light_max: u64, p: u64, stop: Option<fn() -> bool>) -> Work {
        let every = if p <= 100 { 1024 } else if p <= 1000 { 16 } else { 1 };
        Work { max, used: 0, light: 0, light_max, short: false, limited: false, stopped: false, stop, every }
    }
    /// None once the caller has asked to stop.
    pub fn poll(&mut self) -> Option<()> {
        self.stopped = self.stopped || self.stop.is_some_and(|f| f());
        if self.stopped { None } else { Some(()) }
    }
    pub fn step(&mut self) -> Option<()> {
        if self.used % self.every == 0 {
            self.poll()?;
        }
        self.used += 1;
        self.limited |= self.used > self.max;
        if self.used > self.max { None } else { Some(()) }
    }
    /// None unless the steps left are enough; `limited` if a number of steps that could be counted would be.
    fn need(&mut self, enough: impl Fn(f64) -> bool) -> Option<()> {
        if enough(self.max.saturating_sub(self.used) as f64) {
            return Some(());
        }
        self.limited |= enough(STEPS_MAX);
        None
    }
}

/// a - b + 1 and such: a sum of doubles, to more bits than p.
pub fn sum<R: Re>(x: &[f64], p: u64) -> R {
    x.iter().skip(1).fold(R::f(x[0]), |s, &y| s.add(&R::f(y), p + 64))
}

/// Sum over k of (a)_k / (b)_k z^k / k!, or without a (0F1).  `last`: the number of the last nonzero term,
/// when a is a nonpositive integer.  b is not 0, -1, ... within the terms used.
pub fn taylor<R: Re, V: Val<R = R>>(a: Option<&R>, b: &R, z: &V, last: Option<u64>, p: u64, w: &mut Work, skip: bool) -> Option<Sc<V>> {
    let (af, bf, zf) = (a.map_or(0.0, |a| a.mid()), b.mid(), z.size());
    let zl = zf.lg();
    w.need(|end| {
        // both ways out below need b + k > 0 and rho < 1, and rho falls: if that fails at the last step
        // allowed, no step is worth taking
        let den = bf + end;
        last.is_some_and(|l| l as f64 <= end) || den > 0.0 && lg(if a.is_some() { 1.0 + (af - bf).abs() / den } else { 1.0 / den }) + zl - lg(end + 1.0) < 0.0
    })?;
    let mut t = V::from_re(R::f(1.0));
    let mut s = t.clone();
    let mut big = s.size();
    let mut k = 0u64;
    // (the sum is s 2^e)
    let mut e = 0i64;
    loop {
        if last == Some(k) {
            return Some(Sc { v: s, e });
        }
        w.step()?;
        if big.lg() > 600.0 {
            (t, s, big, e) = (t.shift(-600), s.shift(-600), big.times(R::M::two(-600.0)), e + 600);
        }
        let kf = k as f64;
        let mut n = R::f(1.0);
        if let Some(a) = a {
            n = a.add(&R::f(kf), p + 64);
        }
        let d = b.add(&R::f(kf), p + 64).mul(&R::f(kf + 1.0), p);
        t = t.mul(z, p).scale(&n.div(&d, p), p);
        s = s.add(&t, p);
        k += 1;
        let ts = t.size();
        let (tl, bl) = (ts.lg(), big.lg());
        if tl > bl {
            big = ts;
        }
        if !t.ok() {
            return Some(Sc::new(s.widen(R::M::two(f64::INFINITY))));
        }
        if tl <= bl - p as f64 {
            // the terms after t_k: ratios at most rho for every later one (SPEC.md, T1)
            let kf = k as f64;
            let den = bf + kf;
            if den > 0.0 {
                let g = if a.is_some() { 1.0 + (af - bf).abs() / den } else { 1.0 / den };
                let rho = lg(g * 1.000001) + zl - lg(kf + 1.0) + 1e-6;
                if rho < -0.01 {
                    let rho = exp2_up(rho);
                    return Some(Sc { v: s.widen(ts.times(R::M::of(rho / (1.0 - rho) * 1.000001))), e });
                }
            } else if skip && tl <= bl - 1.25 * p as f64 {
                // b is very negative and the terms are already negligible: bounds alone, up to and past
                // the terms where b + k is small
                let mut l = tl + 1e-3;
                let mut top = f64::NEG_INFINITY;
                let bn = bf.round();
                loop {
                    w.step()?;
                    if last == Some(k) {
                        break;
                    }
                    let kf = k as f64;
                    // (the distance to the nearest integer, from the enclosure)
                    let cl = if kf == -bn || (bf + kf).abs() < 1.0 { R::f(1.0).div(&b.add(&R::f(kf), p + 64), p).size().lg() } else { 1e-5 - lg((bf + kf).abs()) };
                    let r = if a.is_some() { lg((af + kf).abs() + 1e-6 * (af.abs() + 1.0)) } else { 0.0 } + zl + cl - lg(kf + 1.0) + 1e-5;
                    l += r;
                    k += 1;
                    top = top.max(l);
                    let (kf, den) = (k as f64, bf + k as f64);
                    let g = if a.is_some() { 1.0 + (af - bf).abs() / den } else { 1.0 / den };
                    if den > 1.0 && lg(g) + zl - lg(kf + 1.0) < -1.001 {
                        break;
                    }
                }
                // (k terms, none above 2^top, and then ratios below 1/2)
                return Some(Sc { v: s.widen(R::M::two(top + lg(k as f64 + 4.0) + 1.0)), e });
            }
        }
    }
}

/// at least 2^x for x <= 0
fn exp2_up(x: f64) -> f64 {
    let v = E::f(x * crate::consts::LN2.0).exp(0);
    ldexp(v.v.h * 1.0000001, v.e)
}

/// S(a, c; w) = 2F0(a, c;; -1/w) = sum (a)_s (c)_s / s! (-1/w)^s: w^a U(a, a - c + 1, w), with its bound
/// (SPEC.md, T2).  Exact number of terms if a or c is a nonpositive integer (`last`).
pub fn tricomi_series<R: Re, V: Val<R = R>>(a: &R, c: &R, w: &V, wre: f64, wim: f64, last: Option<u64>, p: u64, k: &mut Work) -> Option<V> {
    let (af, cf) = (a.mid(), c.mid());
    let need = (-af).max(-cf).max(0.0) + 1.0;
    if last.is_none() && need > 4.0 * (wre.abs() + wim.abs()) + 200.0 {
        return None; // (the terms would have grown past use before the bound holds)
    }
    k.need(|have| !last.is_some_and(|n| n as f64 > have))?;
    let v = w.neg().inv(p);
    let mut t = V::from_re(R::f(1.0));
    let mut s = V::from_re(R::f(0.0));
    let mut n = 0u64;
    let mut prev = 0.0;
    loop {
        // t = term n, not yet in s
        let tl = t.size().lg();
        let nf = n as f64;
        if n > 0 && tl == f64::NEG_INFINITY {
            // (an exact zero factor: every later term is 0 too)
            return Some(s);
        }
        // (terms that rise from here on: before n^2 >= |a c| a rise can end again, SPEC.md, T2)
        let rise = tl >= prev && nf * nf >= (af * cf).abs();
        if last.is_none() && nf >= need && n > 0 && (tl <= -(p as f64) || rise || !t.ok()) {
            let e = tl + olver(af, cf, wre, wim, n);
            return Some(s.widen(R::M::two(e)));
        }
        s = s.add(&t, p);
        if last == Some(n) {
            return Some(s);
        }
        k.step()?;
        if last.is_none() && tl > 0.5 * p as f64 {
            k.short = true;
            return None; // (more than half the bits would cancel: other methods are better)
        }
        prev = tl;
        let q = a.add(&R::f(nf), p + 64).mul(&c.add(&R::f(nf), p + 64), p).div(&R::f(nf + 1.0), p);
        t = t.mul(&v, p).scale(&q, p);
        n += 1;
    }
}

/// log2 of a bound for |remainder after n terms| / |term n| in the series above.  Re w >= 0: 1 (SPEC.md,
/// T2); else DLMF 13.7.5-13.7.9 with b = a - c + 1.
fn olver(a: f64, c: f64, x: f64, y: f64, n: u64) -> f64 {
    if x >= 0.0 {
        return 0.0;
    }
    let up = 1.0 + 1e-12;
    let y = y.abs();
    let z = (x * x + y * y).sqrt() / up;
    let r = (1.0 - a - c).abs() * up + 1e-300;
    let mut sg = r / z * up;
    let pi = crate::consts::PI.0 * up;
    let chi = |n: f64| (pi * (n + 1.0) / 2.0).sqrt() * up;
    let (cn, c1);
    if y >= r {
        cn = lg(chi(n as f64));
        c1 = chi(1.0);
    } else if z >= 2.0 * r {
        let nu = up / (0.5 + 0.5 * (1.0 - 4.0 * sg * sg).max(0.0).sqrt()).sqrt();
        let f = |n: f64| lg(chi(n) + sg * nu * nu * n) + n * lg(nu);
        cn = f(n as f64);
        c1 = exp2_any(f(1.0));
        sg *= nu;
    } else {
        return f64::INFINITY;
    }
    if !(sg < 0.999) {
        return f64::INFINITY;
    }
    let al = up / (1.0 - sg);
    // 2a^2 - 2ab + b with b = a - c + 1
    let b = a - c + 1.0;
    let q = (2.0 * a * (c - 1.0) + b).abs() + 1e-12 * (2.0 * a.abs() * (c.abs() + 1.0) + b.abs() + 1.0);
    let rho = 0.5 * q + sg * (1.0 + 0.25 * sg) / ((1.0 - sg) * (1.0 - sg)) * up;
    1.0 + lg(al) + cn + 2.0 * al * rho * c1 / z / crate::consts::LN2.0 + 1e-6
}
fn exp2_any(x: f64) -> f64 {
    if x < 900.0 { exp2_up(x) } else { f64::INFINITY }
}

/// M(a, b, z) for Re z >= 0, Im z >= 0, z large: DLMF 13.2.41 with the series above (SPEC.md, T3);
/// or e^-z M(b - a, b, z), which is M(a, b, -z).
/// Not for a and b - a both nonpositive integers.
pub fn m_large<R: Re, V: Val<R = R>>(ab: MPar, z: &V, zc: &dyn Phase<R, V>, p: u64, w: &mut Work) -> Option<Sc<V>> {
    if p > GAMMA_BITS {
        return None;
    }
    let (x, y) = zc.approx();
    // (for the swapped parameters e^-z is taken out here, not multiplied on later: for a large z neither
    // e^z nor e^-z need be in range)
    let (k1, k2) = if matches!(ab, MPar::Swapped(..)) { (R::f(-1.0), R::f(0.0)) } else { (R::f(0.0), R::f(1.0)) };
    // the first parameter A, b - A, A - b + 1 and 1 - A
    let (ra, ba, a1, oa, b): (R, R, R, R, f64) = match ab {
        MPar::Ab(a, b) => (R::f(a), sum(&[b, -a], p), sum(&[a, -b, 1.0], p), sum(&[1.0, -a], p), b),
        MPar::Swapped(a, b) => (sum(&[b, -a], p), R::f(a), sum(&[1.0, -a], p), sum(&[a, -b, 1.0], p), b),
    };
    let s1 = tricomi_series(&ra, &a1, z, x, y, None, p, w)?;
    let s2 = tricomi_series(&ba, &oa, &z.neg(), -x, -y, None, p, w)?;
    let (ga, gba, gb) = (ra.rgamma(p), ba.rgamma(p), R::f(b).rgamma(p));
    let t2 = zc.exp_pow(&k2, &ba.neg(), p).mul(&Sc::new(s2), p).scale(&ga, p);
    let t1 = zc.exp_pow(&k1, &ra.neg(), p).mul(&Sc::new(zc.turn(&ra, p).mul(&s1, p)), p).scale(&gba, p);
    let s = t1.add(&t2, p);
    Some(Sc { v: s.v.scale(&R::f(1.0).div(&gb.v, p), p), e: s.e - gb.e }.trim())
}

/// M's parameters: (a, b); or (b - a, b) given by a and b (b - a need not be a double), times e^-z.
pub enum MPar {
    Ab(f64, f64),
    Swapped(f64, f64),
}

/// What the real and the complex cases do differently.
pub trait Phase<R: Re, V: Val<R = R>> {
    fn approx(&self) -> (f64, f64);
    /// e^(k z) z^c, for real k
    fn exp_pow(&self, k: &R, c: &R, p: u64) -> Sc<V>;
    /// log z, the principal value
    fn ln(&self, p: u64) -> V;
    /// e^(i pi a) (its real part when z is real: SPEC.md, T3)
    fn turn(&self, a: &R, p: u64) -> V;
}
/// a real z > 0
pub struct Pos(pub f64);
macro_rules! pos {
    ($t:ty) => {
        impl Phase<$t, $t> for Pos {
            fn approx(&self) -> (f64, f64) {
                (self.0, 0.0)
            }
            fn exp_pow(&self, k: &$t, c: &$t, p: u64) -> Sc<$t> {
                let z = <$t as Re>::f(self.0);
                Re::exp(&Val::add(&Val::mul(k, &z, p), &Val::mul(c, &Re::log(&z, p), p), p), p)
            }
            fn ln(&self, p: u64) -> $t {
                Re::log(&<$t as Re>::f(self.0), p)
            }
            fn turn(&self, a: &$t, p: u64) -> $t {
                a.sincospi(p).1
            }
        }
    };
}
pos!(E);
pos!(Ball);
/// a complex z, Im z >= 0, not 0; the argument in [0, pi]
pub struct Cx(pub f64, pub f64);
impl<R: Re> Phase<R, C<R>> for Cx {
    fn approx(&self) -> (f64, f64) {
        (self.0, self.1)
    }
    fn exp_pow(&self, k: &R, c: &R, p: u64) -> Sc<C<R>> {
        let z = C { re: R::f(self.0), im: R::f(self.1) };
        z.scale(k, p).add(&z.log(p).scale(c, p), p).exp(p)
    }
    fn ln(&self, p: u64) -> C<R> {
        C { re: R::f(self.0), im: R::f(self.1) }.log(p)
    }
    fn turn(&self, a: &R, p: u64) -> C<R> {
        C::cispi(a, p)
    }
}

/// 0F1(b; z) for large z (SPEC.md, T4); Im z >= 0 when complex.
pub fn f01_large_real<R: Re>(b: f64, z: f64, p: u64, w: &mut Work) -> Option<Sc<R>> {
    if p > GAMMA_BITS {
        return None;
    }
    let al: R = sum(&[b, -0.5], p);
    let be: R = sum(&[1.5, -b], p);
    let r = R::f(z.abs()).sqrt(p);
    let (rt, lr) = (r.shift(1), r.shift(2).log(p));
    let zt = r.shift(2);
    let x = zt.mid();
    let head = f01_head::<R>(b, &al, &lr, p);
    let sum = if z > 0.0 {
        let s1 = tricomi_series(&al, &be, &zt.neg(), -x, 0.0, None, p, w)?;
        let s2 = tricomi_series(&al, &be, &zt, x, 0.0, None, p, w)?;
        let (e1, e2) = (rt.exp(p), rt.neg().exp(p));
        Sc { v: e1.v.mul(&s1, p), e: e1.e }.add(&Sc { v: e2.v.mul(&s2, p).mul(&al.sincospi(p).1, p), e: e2.e }, p)
    } else {
        // 2 Re (e^(i (2 sqrt|z| - pi al/2)) S(-4 i sqrt|z|))
        let iz = C { re: R::f(0.0), im: zt.neg() };
        let s = tricomi_series(&al, &be, &iz, 0.0, -x, None, p, w)?;
        let ph = rt.sub(&al.shift(-1).mul(&R::pi(p), p), p);
        let (sn, cs) = ph.sincos(p);
        Sc::new(cs.mul(&s.re, p).sub(&sn.mul(&s.im, p), p).shift(1))
    };
    Some(sum.mul(&head, p))
}
/// 2^(2b-2) Gamma(b) / sqrt(pi) |zeta|^-al
fn f01_head<R: Re>(b: f64, al: &R, lr: &R, p: u64) -> Sc<R> {
    let l2 = R::f(2.0).log(p);
    let g = R::f(b).rgamma(p);
    let e = R::f(b).add(&R::f(-1.0), p + 64).shift(1).mul(&l2, p).sub(&al.mul(lr, p), p).exp(p);
    let q = R::pi(p).sqrt(p).mul(&g.v, p);
    Sc { v: e.v.div(&q, p), e: e.e - g.e }.trim()
}
pub fn f01_large_complex<R: Re>(b: f64, x: f64, y: f64, p: u64, w: &mut Work) -> Option<Sc<C<R>>> {
    if p > GAMMA_BITS {
        return None;
    }
    let al: R = sum(&[b, -0.5], p);
    let be: R = sum(&[1.5, -b], p);
    // sqrt z = u + iv, u, v >= 0
    let (rx, ry) = (R::f(x), R::f(y));
    let m = rx.mul(&rx, p).add(&ry.mul(&ry, p), p).sqrt(p);
    let big = m.add(&R::f(x.abs()), p).shift(-1).sqrt(p);
    let small = ry.div(&big, p).shift(-1);
    let (u, v) = if x >= 0.0 { (big, small) } else { (small, big) };
    let rt = C { re: u, im: v }.shift(1);
    let zt = rt.shift(1);
    let (zx, zy) = (zt.re.mid().max(0.0), zt.im.mid());
    let lz = zt.log(p);
    let head = f01_head::<R>(b, &al, &lz.re, p);
    let s1 = tricomi_series(&al, &be, &zt.neg(), -zx, -zy, None, p, w)?;
    let s2 = tricomi_series(&al, &be, &zt, zx, zy, None, p, w)?;
    let (e1, e2) = (rt.exp(p), rt.neg().exp(p));
    let s = Sc { v: e1.v.mul(&s1, p), e: e1.e }.add(&Sc { v: e2.v.mul(&s2, p).mul(&C::cispi(&al, p), p), e: e2.e }, p);
    let (sn, cs) = lz.im.mul(&al.neg(), p).sincos(p);
    Some(s.mul(&Sc::new(C { re: cs, im: sn }), p).scale(&head, p))
}

/// U by 13.2.42 for b not an integer (SPEC.md, T5).
pub fn u_small<R: Re, V: Val<R = R>>(a: f64, b: f64, z: &V, zc: &dyn Phase<R, V>, p: u64, w: &mut Work) -> Option<Sc<V>> {
    if p > GAMMA_BITS {
        return None;
    }
    let (ra, rb) = (R::f(a), R::f(b));
    let (a1, b1, m1): (R, R, R) = (sum(&[a, -b, 1.0], p), sum(&[1.0, -b], p), sum(&[b, -1.0], p));
    let s1 = taylor(Some(&ra), &rb, z, None, p, w, true)?;
    let s2 = taylor(Some(&a1), &b1.add(&R::f(1.0), p + 64), z, None, p, w, true)?;
    let quo = |n: &R, d: &R| {
        // Gamma(n) / Gamma(d)
        let (g, h) = (n.rgamma(p), d.rgamma(p));
        Sc { v: h.v.div(&g.v, p), e: h.e - g.e }.trim()
    };
    let t1 = s1.trim().scale(&quo(&b1, &a1), p);
    let t2 = zc.exp_pow(&R::f(0.0), &b1, p).mul(&s2.trim(), p).scale(&quo(&m1, &ra), p);
    Some(t1.add(&t2, p))
}

/// psi(a) for a not 0, -1, ...: 5.5.2 up to a positive argument.
fn psi_any<R: Re>(a: &R, p: u64, w: &mut Work) -> Option<R> {
    let n = (1.0 - a.mid()).ceil().max(0.0);
    w.need(|have| n < have)?;
    let mut s = a.add(&R::f(n), p + 64).psi(p);
    for k in 0..n as u64 {
        w.step()?;
        s = s.sub(&R::f(1.0).div(&a.add(&R::f(k as f64), p + 64), p), p);
    }
    Some(s)
}

/// sum over k of (a)_k / ((b)_k k!) z^k L_k, L_0 = l, L_(k+1) = L_k + 1/(a+k) - 1/(k+1) - 1/(b+k), for b >= 1
/// and a not 0, -1, ...: the series in DLMF 13.2.9.  Its bound: SPEC.md, T9.
fn log_series<R: Re, V: Val<R = R>>(a: &R, b: &R, z: &V, l: V, p: u64, w: &mut Work) -> Option<Sc<V>> {
    let (af, bf, zl) = (a.mid(), b.mid(), z.size().lg());
    // log2 of a bound for the ratio of all terms (a)_j / ((b)_j j!) z^j after the k-th
    let rho = |k: f64| lg((1.0 + (af - bf).abs() / (bf + k)) * 1.000001) + zl - lg(k + 1.0) + 1e-6;
    w.need(|end| rho(end) < 0.0 && af + end >= 1.0)?;
    let one = R::f(1.0);
    let mut t = V::from_re(one.clone());
    let mut s = l.clone();
    let mut l = l;
    let mut big = s.size();
    let (mut k, mut e) = (0u64, 0i64);
    loop {
        w.step()?;
        if big.lg() > 600.0 {
            (t, s, big, e) = (t.shift(-600), s.shift(-600), big.times(R::M::two(-600.0)), e + 600);
        }
        let kf = R::f(k as f64);
        let (ak, bk, k1) = (a.add(&kf, p + 64), b.add(&kf, p + 64), R::f(k as f64 + 1.0));
        t = t.mul(z, p).scale(&ak.div(&bk.mul(&k1, p), p), p);
        // 1/(a+k) - 1/(k+1) - 1/(b+k)
        let d = one.div(&ak, p).sub(&one.div(&k1, p), p).sub(&one.div(&bk, p), p);
        l = l.add(&V::from_re(d), p);
        let u = t.mul(&l, p);
        s = s.add(&u, p);
        k += 1;
        if !s.ok() {
            return Some(Sc::new(s.widen(R::M::two(f64::INFINITY))));
        }
        let ts = t.size().times(l.size().plus(R::M::of(1.0)));
        let (tl, bl) = (ts.lg(), big.lg());
        if tl > bl {
            big = ts;
        }
        let kf = k as f64;
        if tl <= bl - p as f64 && af + kf >= 1.0 + 1e-6 * af.abs() {
            let r = rho(kf);
            if r < -0.01 {
                // |L_j| <= |L_k| + 2 (j - k): |t| (|L| r/(1-r) + 2 r/(1-r)^2)
                let r = exp2_up(r);
                let g = r / (1.0 - r) * 1.000001;
                let c = l.size().times(R::M::of(g)).plus(R::M::of(2.0 * g / (1.0 - r) * 1.000001));
                return Some(Sc { v: s.widen(t.size().times(c)), e });
            }
        }
    }
}

/// U for an integer b by 13.2.9, after 13.2.40 if b < 1 (SPEC.md, T9).  a and a - b + 1 are not 0, -1, ...
pub fn u_int<R: Re, V: Val<R = R>>(a: f64, b: f64, z: &V, zc: &dyn Phase<R, V>, p: u64, w: &mut Work) -> Option<Sc<V>> {
    if p > GAMMA_BITS || b.fract() != 0.0 {
        return None;
    }
    // (the finite sum has |b| terms)
    w.need(|have| b.abs() < have.max(1e6))?;
    // U(a, n + 1, z), n >= 0; a and a - n exactly
    let tr = b < 1.0;
    let n = if tr { 1.0 - b } else { b - 1.0 };
    let (ea, en): (R, R) = if tr { (sum(&[a, -b, 1.0], p), R::f(a)) } else { (R::f(a), sum(&[a, -b, 1.0], p)) };
    let one = R::f(1.0);
    let psi = psi_any(&ea, p, w)?;
    // L_0 = log z + psi(a) - psi(1) - psi(n + 1)
    let l = zc.ln(p).add(&V::from_re(psi.sub(&one.psi(p), p).sub(&R::f(n + 1.0).psi(p), p)), p);
    let s = log_series(&ea, &R::f(n + 1.0), z, l, p, w)?.trim();
    let g = |x: &R| x.rgamma(p);
    // 1/Gamma(a - n) = (a-1) ... (a-n) / Gamma(a): no cancellation when a is beside an integer
    let mut gn = if tr || n > 2000.0 { g(&en) } else { g(&ea) };
    if !(tr || n > 2000.0) {
        for k in 1..=n as i64 {
            w.step()?;
            gn = gn.scale(&Sc::new(ea.add(&R::f(-k as f64), p + 64)), p);
        }
    }
    let mut u = s.scale(&g(&R::f(n + 1.0)), p).scale(&gn, p);
    if n % 2.0 == 0.0 {
        u.v = u.v.neg();
    }
    if n > 0.0 {
        // sum (k-1)! (1-a+k)_(n-k) / (n-k)! z^-k = (n-1)! z^-n sum_(j<n) (a-n)_j / ((1-n)_j j!) z^j
        let f = taylor(Some(&en), &R::f(1.0 - n), z, Some(n as u64 - 1), p, w, true)?.trim();
        let h = g(&R::f(n));
        let f = f.scale(&g(&ea), p).mul(&zc.exp_pow(&R::f(0.0), &R::f(-n), p), p);
        u = u.add(&Sc { v: f.v.scale(&one.div(&h.v, p), p), e: f.e.saturating_sub(h.e) }.trim(), p);
    }
    if tr {
        u = u.mul(&zc.exp_pow(&R::f(0.0), &R::f(n), p), p);
    }
    Some(u)
}

/// At least log(1 + x) and at least log((1 + x)/(1 - x)), 0 < x < 1: for a small x by x and 2x/(1 - x^2),
/// because 1 + x would lose x's digits and a factor above 10^12 may follow.
fn ln1(x: f64) -> f64 {
    if x < 1e-4 { x } else { ln(1.0 + x) }
}
fn lnq(x: f64) -> f64 {
    if x < 1e-4 { 2.0 * x / (1.0 - x * x) } else { ln(1.0 + x) - ln(1.0 - x) }
}

/// The step h = 2 pi theta / (p log 2 + log K) for the best theta = 2 atan t, and log2 of
/// 2 K / (e^(2 pi theta / h) - 1), with log K(t) given (SPEC.md, T6).
fn step(p: f64, tmax: f64, lnk: impl Fn(f64) -> f64) -> (f64, f64, f64) {
    let ln2 = crate::consts::LN2.0;
    let (mut best, mut out) = (0.0, (0.0, 0.0, 0.0));
    let mut t = tmax;
    for _ in 0..80 {
        let th = 2.0 * atan(t) * (1.0 - 1e-12);
        let k = lnk(t) * (1.0 + 1e-10) + 1e-10;
        let d = (p + 1.0) * ln2 + k;
        let h = 2.0 * crate::consts::PI.0 * th / d * (1.0 - 1e-12);
        if h > best {
            best = h;
            out = (h, -p + 1e-3, t);
        } else if best > 0.0 && h < 0.7 * best {
            break;
        }
        t *= 0.84;
    }
    out
}

/// log(1 + t) for t = e^s
fn log1<R: Re>(t: &Sc<R>, s: &R, p: u64) -> R {
    if t.e > 200 {
        // (0 < log(1 + t) - s < 1/t)
        let l = t.v.size().lg() + t.e as f64;
        if l > p as f64 + 80.0 {
            return s.widen(R::M::two(-l + 2.0));
        }
    }
    R::f(1.0).add(&t.v.shift(t.e), p).log(p)
}

/// The integral over t > 0 of e^(-z t) t^(a-1) (1 + t)^c = Gamma(a) U(a, a + c + 1, z), a > 0, z > 0, by
/// the trapezoidal rule in s = log t (SPEC.md, T6).
pub fn laplace<R: Re>(a: &R, c: &R, z: &R, p: u64, q: u64, w: &mut Work) -> Option<Sc<R>> {
    let (af, cf, zf) = (a.mid(), c.mid(), z.mid());
    let (cp, cm) = (cf.max(0.0), (-cf).max(0.0));
    if !(af > 0.0 && zf > 0.0) {
        return None;
    }
    let (h, el, _) = step(q as f64, 0.95f64.min(100.0 / (af + cf.abs()).sqrt()), |t| {
        let t2 = t * t;
        (af + cp) * lnq(t2) + 0.5 * cm * ln1(t2)
    });
    // (leftwards the exponent falls by at most a a unit: at least this many nodes)
    w.need(|have| 0.69 * q as f64 / (af * h) < have)?;
    // the peak: z t^2 - (a + c - z) t - a = 0
    let g = af + cf - zf;
    let d = (g * g + 4.0 * zf * af).sqrt();
    let t0 = if g >= 0.0 { (g + d) / (2.0 * zf) } else { 2.0 * af / (d - g) };
    if !(t0.is_finite() && t0 > 0.0) {
        return None;
    }
    let s0 = ln(t0);
    // (and at least the peak's width over the step)
    let curv = zf * t0 - cf * (t0 / (1.0 + t0)) / (1.0 + t0);
    w.need(|have| 2.0 * (1.3 * q as f64 / curv.max(1e-300)).sqrt().min(1.0) / h < have)?;
    // (t may be near 1/z, beyond a double-double's products: a mantissa and an exponent)
    let zs = Sc::new(z.clone()).trim();
    let phi = |s: &R, t: &Sc<R>, y: &R| {
        // a s - z t + c log(1 + t), y = z t
        a.mul(s, p).sub(y, p).add(&c.mul(&log1(t, s, p), p), p)
    };
    let flat = |x: Sc<R>| x.v.shift(x.e);
    let t0r = R::f(s0).exp(p).trim();
    let y0 = flat(zs.mul(&t0r, p));
    let f0 = phi(&R::f(s0), &t0r, &y0).mid();
    // (f0 in two doubles: one alone may be off by hundreds when a is above 10^17)
    let f1 = phi(&R::f(s0), &t0r, &y0).sub(&R::f(f0), p).mid();
    if !(f0.is_finite() && f1.is_finite()) {
        return None;
    }
    let f0 = sum::<R>(&[f0, f1], p);
    let rh = R::f(h);
    let x = phi(&R::f(s0), &t0r, &y0).sub(&f0, p).exp(p);
    let mut total = x.v.shift(x.e);
    if total.bits() < -8.0 {
        // (the peak itself is drowned in its error, and so is the sum: more bits are needed first)
        return Some(Sc::new(R::bad()));
    }
    for dir in [1.0, -1.0] {
        let x = rh.scale(&R::f(dir), p).exp(p);
        let eh = x.v.shift(x.e);
        let mut t = t0r.clone();
        let mut j = 0.0;
        loop {
            w.step()?;
            j += dir;
            t = t.scale(&Sc::new(eh.clone()), p);
            let y = flat(zs.mul(&t, p));
            let s = R::f(s0).add(&rh.mul(&R::f(j), p), p);
            let x = phi(&s, &t, &y).sub(&f0, p).exp(p);
            let v = x.v.shift(x.e);
            if !v.ok() {
                return Some(Sc::new(R::bad()));
            }
            total = total.add(&v, p);
            let vl = v.size().lg();
            if vl <= -(q as f64) - 1.0 {
                let (tf, yf) = (ldexp(t.v.mid(), t.e).min(1e300), y.mid());
                // the slope of the exponent beyond this node, in the direction of travel
                let m = tf / (1.0 + tf);
                let slope = if dir > 0.0 {
                    let g = if cf > 0.0 && cf > (zf + yf) * (1.0 + tf) { cf } else { cf * m };
                    -(af + g - yf)
                } else {
                    af - yf - cm * m
                } - 1e-9 * (af + cf.abs() + yf);
                if slope > 0.0 && h * slope > 1e-4 {
                    let r = exp2_up(-h * slope / crate::consts::LN2.0);
                    let tail = v.size().times(R::M::of(r / (1.0 - r) * 1.000001));
                    if tail.lg() <= -(q as f64) {
                        total = total.widen(tail);
                        break;
                    }
                }
            }
        }
    }
    let total = total.widen(total.size().times(R::M::two(el + 0.01)));
    let x = f0.exp(p);
    Some(Sc { v: total.mul(&rh, p).mul(&x.v, p), e: x.e }.trim())
}

/// The recurrence 13.3.7 downwards, from U(a0), U(a0 + 1) to U(a0 - m), with a0 = pa + m:
///   U(a - 1) = (z + 2a - b) U(a) - a (a - b + 1) U(a + 1).
/// Enclosures of the values themselves would widen by up to 1.28 bits a step while the numbers do
/// not grow; so U(a0 - m) = A U(a0) + B U(a0 + 1) is formed with A and B, which are polynomials in the
/// exact arguments, from the same recurrence in long balls.
fn down<V: Val>(u1: Sc<V>, u0: Sc<V>, pa: &[f64], pb: &[f64], z: V::Big, m: u64, p: u64, w: &mut Work) -> Option<Sc<V>> {
    let exact = |x: &[f64], more: f64| Ball::add(&sum::<Ball>(x, 2200), &Ball::from_i64(more as i64), 2300);
    let mut long = m.saturating_mul(2).saturating_add(p + 64);
    if long > sagebrush_ball::PREC_MAX / 4 {
        return None; // (the arithmetic has no more bits)
    }
    if m.saturating_mul(long / 4) > w.light_max {
        w.limited = true;
        return None;
    }
    loop {
        let b = exact(pb, 0.0);
        let one = V::Big::from_re(Ball::one());
        let zero = V::Big::from_re(Ball::zero());
        // (coefficients of U(a0) and of U(a0 + 1), now and a step before)
        let (mut x, mut y) = ((Sc::new(one.clone()), Sc::new(zero.clone())), (Sc::new(zero), Sc::new(one)));
        for j in 0..m {
            w.poll()?;
            w.light = w.light.saturating_add(long / 4);
            let a = exact(pa, (m - j) as f64);
            let f = z.add(&V::Big::from_re(Ball::sub(&a.mul_2exp(1), &b, 2300)), 2300);
            let g = Ball::neg(&Ball::mul(&a, &Ball::add(&Ball::sub(&a, &b, 2300), &Ball::one(), 2300), long));
            let go = |c: &Sc<V::Big>, d: &Sc<V::Big>| Sc { v: c.v.mul(&f, long), e: c.e }.add(&Sc { v: d.v.scale(&g, long), e: d.e }, long);
            let n = (go(&x.0, &y.0), go(&x.1, &y.1));
            y = x;
            x = n;
        }
        if x.0.v.bits().min(x.1.v.bits()) < p as f64 && long < 100_000.max(8 * m) {
            // (0 exactly has all its bits; an enclosure of 0 asks for more)
            long *= 2;
            continue;
        }
        let conv = |c: Sc<V::Big>| {
            let c = c.trim();
            Sc { v: V::from_big(c.v), e: c.e }
        };
        return Some(conv(x.0).mul(&u0, p).add(&conv(x.1).mul(&u1, p), p));
    }
}

/// U(a, b, z), z > 0, by quadrature at a + m >= 1 and the recurrence.
pub fn u_quad<R: Re>(a: f64, b: f64, z: f64, p: u64, q: u64, w: &mut Work) -> Option<Sc<R>> {
    if p > GAMMA_BITS {
        return None;
    }
    let rz = R::f(z);
    // Kummer's transformation (13.2.40) when it brings the first parameter nearer to 1 from below
    let a1: R = sum(&[a, -b, 1.0], p);
    let (pa, pb, tr): (R, R, bool) = if a < 1.0 && a1.mid() > a { (a1, sum(&[2.0, -b], p), true) } else { (R::f(a), R::f(b), false) };
    // (a0 >= 4 shortens the integral's left tail; for a large b each step costs accuracy, so a0 >= 1)
    let low = if b.abs() < 50.0 && z > 0.5 || pa.mid() < -10.0 { (4.0 + (q as f64 - 90.0).max(0.0) / 24.0).floor() } else { (1.0 + (q as f64 - 90.0).max(0.0) / 40.0).floor() };
    let m = (low - pa.mid()).ceil().max(0.0);
    let (ea, eb) = if tr { (vec![a, -b, 1.0], vec![2.0, -b]) } else { (vec![a], vec![b]) };
    w.need(|have| m <= have)?;
    let a0 = pa.add(&R::f(m), p + 64);
    let one = R::f(1.0);
    let c0 = pb.sub(&a0, p + 64).sub(&one, p + 64);
    if !(a0.mid() + c0.mid().abs() < 1e16) {
        return None; // (Gamma's exponent would come near the end of an i64)
    }
    let g0 = a0.rgamma(p);
    let u0 = laplace(&a0, &c0, &rz, p, q, w)?.scale(&g0, p);
    let mut u = u0;
    if m > 0.0 {
        let g1 = Sc { v: g0.v.div(&a0, p), e: g0.e };
        let u1 = laplace(&a0.add(&one, p + 64), &c0.sub(&one, p + 64), &rz, p, q, w)?.scale(&g1, p);
        u = down(u1, u, &ea, &eb, <Ball as Re>::f(z), m as u64, p, w)?;
    }
    if tr {
        let e = sum::<R>(&[1.0, -b], p).mul(&rz.log(p), p).exp(p);
        u = u.mul(&e, p);
    }
    Some(u)
}

/// The same integral on the ray arg t = -chi for z = x + iy, y >= 0, z not 0 (SPEC.md, T7).
fn laplace_c<R: Re>(a: &R, c: &R, x: f64, y: f64, p: u64, q: u64, w: &mut Work) -> Option<Sc<C<R>>> {
    let (af, cf) = (a.mid(), c.mid());
    let cm = (-cf).max(0.0);
    // (the majorant below is known to 1e-9 of these: no use when that is more than the bits asked for)
    if !(1e-9 * (af + cf.abs()) < q as f64) {
        return None;
    }
    let pi = crate::consts::PI.0;
    let arg = if x > 0.0 { atan(y / x) } else if x == 0.0 { pi / 2.0 } else { pi - atan(y / -x) };
    let chi = if arg <= pi / 4.0 { 0.0 } else { arg * 2.0 / 3.0 };
    let om = arg - chi;
    let cosf = |t: f64| E::f(t).sincos(0).1.h;
    let big = x.abs().max(y);
    let m = big * ((x / big) * (x / big) + (y / big) * (y / big)).sqrt();
    if !(m > 1e-305 && m < 1e300) {
        return None;
    }
    let (co, ch) = (cosf(om), cosf(chi / 2.0));
    // the majorant's growth with theta (an estimate here: only to choose theta)
    let est = |t: f64| {
        let th = 2.0 * atan(t);
        let (c1, c2) = (cosf(om + th), cosf((chi + th) / 2.0));
        if om + th >= 1.5 || c1 <= 0.0 { 1e300 } else { (af + cf.max(0.0)) * ln(co / c1) + cm * ln(ch / c2) }
    };
    let mut tmax = 0.9;
    for _ in 0..60 {
        if est(tmax) < 1e300 {
            break;
        }
        tmax *= 0.9;
    }
    let (h, _, t) = step(q as f64, tmax, est);
    w.need(|have| 0.69 * q as f64 / (af * h) < have)?;
    let th = 2.0 * atan(t);
    let sh = 1.0 - 1e-9;
    // the majorant over the strip: cos((chi + th)/2)^-cm times the real integral at |z| cos(om + th)
    let zm = m * cosf(om + th) * sh;
    let ln_c = cm * -ln(cosf((chi + th) / 2.0) * sh);
    let maj = {
        let (ra, rc) = (E::f(af), E::f(cf));
        let r = laplace(&ra, &rc, &E::f(zm), 100, 30, w)?;
        if r.v.ok() {
            r.v.size().lg() + r.e as f64
        } else {
            let r = laplace(&Ball::from_f64_exact(af)?, &Ball::from_f64_exact(cf)?, &Ball::from_f64_exact(zm)?, 160, 30, w)?;
            Mg::lg(r.v.size()) + r.e as f64
        }
    } + ln_c / crate::consts::LN2.0
        + 1e-3;
    // (a and c as doubles there: within 2^-53, which moves the integral's logarithm by less than this)
    let maj = maj + 1e-12 * (af + cf.abs() + 1.0) * 800.0 + 1e-3;
    if !maj.is_finite() {
        return None;
    }
    let d = 2.0 * pi * th / h / crate::consts::LN2.0;
    // 2 maj / (e^(2 pi th/h) - 1)
    let trap = maj + 1.0 - d + 1e-3;
    // the ray's own majorant e^(-xr r) r^a (1+r)^c ch^-cm, xr = |z| cos om
    let xr = m * co * sh;
    let g = af + cf - xr;
    let dd = (g * g + 4.0 * xr * af).sqrt();
    let t0 = if g >= 0.0 { (g + dd) / (2.0 * xr) } else { 2.0 * af / (dd - g) };
    if !(t0.is_finite() && t0 > 0.0) {
        return None;
    }
    let s0 = ln(t0);
    let curv = xr * t0 - cf * (t0 / (1.0 + t0)) / (1.0 + t0);
    w.need(|have| 2.0 * (1.3 * q as f64 / curv.max(1e-300)).sqrt().min(1.0) / h < have)?;
    let mf = |r: f64, s: f64| af * s - xr * r + cf * ln(1.0 + r) - cm * ln(ch * sh);
    let f0 = mf(t0, s0);
    if !f0.is_finite() {
        return None;
    }
    let (sc, cc) = R::f(chi).neg().sincos(p);
    let dirv = C { re: cc, im: sc };
    let (z, one) = (C { re: R::f(x), im: R::f(y) }, C::from_re(R::f(1.0)));
    let zs = Sc::new(z.clone()).trim();
    let term = |s: &R, r: &Sc<R>| {
        let l1 = r.v.size().lg() + r.e as f64;
        let y = zs.mul(&Sc::new(dirv.clone()), p).scale(r, p);
        let y = y.v.shift(y.e);
        let l = if l1 > p as f64 + 80.0 {
            // log(1 + t) = log r - i chi + log(1 + 1/t)
            C { re: s.clone(), im: R::f(-chi) }.widen(R::M::two(-l1 + 2.0))
        } else {
        let t = dirv.scale(&r.v.shift(r.e), p);
        // log(1 + t), arg t in (-pi, 0]: through the conjugate
        let l = one.add(&t, p).conj();
        let l = C { re: l.re.clone(), im: if chi == 0.0 { R::f(0.0) } else { l.im } }.log(p).conj();
        l
        };
        let e = C::from_re(a.mul(s, p).sub(&R::f(f0), p)).sub(&y, p).add(&l.scale(c, p), p);
        let v = e.exp(p);
        v.v.shift(v.e)
    };
    let t0r = R::f(s0).exp(p).trim();
    let rh = R::f(h);
    let mut total = term(&R::f(s0), &t0r);
    if total.bits() < -8.0 {
        // (the peak itself is drowned in its error, and so is the sum: more bits are needed first)
        return Some(Sc::new(C { re: R::bad(), im: R::bad() }));
    }
    for dir in [1.0, -1.0] {
        let e = rh.scale(&R::f(dir), p).exp(p);
        let eh = e.v.shift(e.e);
        let mut t = t0r.clone();
        let mut j = 0.0;
        loop {
            w.step()?;
            j += dir;
            t = t.scale(&Sc::new(eh.clone()), p);
            let s = R::f(s0).add(&rh.mul(&R::f(j), p), p);
            let v = term(&s, &t);
            if !v.ok() {
                return Some(Sc::new(C { re: R::bad(), im: R::bad() }));
            }
            total = total.add(&v, p);
            let tf = ldexp(t.v.mid(), t.e).min(1e300);
            let ml = (mf(tf, s0 + j * h) - f0) / crate::consts::LN2.0;
            let slack = 1e-9 * (af * (s0 + j * h).abs() + cf.abs() * ln(1.0 + tf) + xr * tf + 1.0) + 1e-3;
            if ml <= -(q as f64) - 1.0 {
                let u = tf / (1.0 + tf);
                let slope = if dir > 0.0 {
                    let g = if cf > 0.0 && cf > xr * (1.0 + tf) * (1.0 + tf) { cf } else { cf * u };
                    -(af + g - xr * tf)
                } else {
                    af - xr * tf - cm * u
                } - 1e-9 * (af + cf.abs() + xr * tf);
                if slope > 0.0 && h * slope > 1e-4 {
                    let r = exp2_up(-h * slope / crate::consts::LN2.0);
                    let tl = ml + slack + lg(r / (1.0 - r)) + 1e-3;
                    if tl <= -(q as f64) {
                        total = total.widen(R::M::two(tl));
                        break;
                    }
                }
            }
        }
    }
    let x0 = R::f(f0).exp(p);
    // (the trapezoidal error is of the integral: relative to 2^e0 here)
    let s = total.scale(&rh, p).scale(&x0.v, p).widen(R::M::two(trap - x0.e as f64));
    // t^a = r^a e^(-i chi a)
    let (sn, cs) = R::f(chi).mul(a, p).neg().sincos(p);
    Some(Sc { v: s.mul(&C { re: cs, im: sn }, p), e: x0.e }.trim())
}

/// U(a, b, z), z = x + iy, y >= 0, not on the positive axis, by quadrature and the recurrence.
pub fn u_quad_c<R: Re>(a: f64, b: f64, x: f64, y: f64, p: u64, q: u64, w: &mut Work) -> Option<Sc<C<R>>> {
    if p > GAMMA_BITS {
        return None;
    }
    let a1: R = sum(&[a, -b, 1.0], p);
    let (pa, pb, tr): (R, R, bool) = if a < 1.0 && a1.mid() > a { (a1, sum(&[2.0, -b], p), true) } else { (R::f(a), R::f(b), false) };
    // (a0 >= 4 shortens the integral's left tail; for a large b each step costs accuracy, so a0 >= 1)
    let low = if b.abs() < 50.0 && (x.abs() + y) > 0.5 || pa.mid() < -10.0 { (4.0 + (q as f64 - 90.0).max(0.0) / 24.0).floor() } else { (1.0 + (q as f64 - 90.0).max(0.0) / 40.0).floor() };
    let m = (low - pa.mid()).ceil().max(0.0);
    let (ea, eb) = if tr { (vec![a, -b, 1.0], vec![2.0, -b]) } else { (vec![a], vec![b]) };
    w.need(|have| m <= have)?;
    let one = R::f(1.0);
    let a0 = pa.add(&R::f(m), p + 64);
    let c0 = pb.sub(&a0, p + 64).sub(&one, p + 64);
    let g0 = a0.rgamma(p);
    let mut u = laplace_c(&a0, &c0, x, y, p, q, w)?.scale(&g0, p);
    if m > 0.0 {
        let g1 = Sc { v: g0.v.div(&a0, p), e: g0.e };
        let u1 = laplace_c(&a0.add(&one, p + 64), &c0.sub(&one, p + 64), x, y, p, q, w)?.scale(&g1, p);
        u = down(u1, u, &ea, &eb, C { re: <Ball as Re>::f(x), im: <Ball as Re>::f(y) }, m as u64, p, w)?;
    }
    if tr {
        u = u.mul(&Cx(x, y).exp_pow(&R::f(0.0), &sum(&[1.0, -b], p), p), p);
    }
    Some(u)
}

/// M(a, b, z) for real z and b > a > 0 by the trapezoidal rule on 13.4.1 (SPEC.md, T8).
pub fn m_quad<R: Re>(a: f64, b: f64, z: f64, p: u64, q: u64, w: &mut Work) -> Option<Sc<R>> {
    if p > GAMMA_BITS {
        return None;
    }
    let (ra, rb, rz) = (R::f(a), R::f(b), R::f(z));
    let ba: R = sum(&[b, -a], p);
    let d = ba.mid();
    if !(a > 0.0 && d > 0.0) {
        return None;
    }
    let (h, el, _) = step(q as f64, 0.95, |t| 0.5 * z.abs() * t * t + 0.5 * b * ln1(t * t));
    w.need(|have| 0.69 * q as f64 * (1.0 / a + 1.0 / d) / h < have)?;
    // the peak: z u (1 - u) + a (1 - u) - d u = 0 in (0, 1), by bisection in s, u = r/(1 + r), r = e^s
    let slope = |r: f64| (z * r / (1.0 + r) + a - d * r) / (1.0 + r);
    let (mut lo, mut hi) = (-740.0f64, 700.0f64);
    let ex = |s: f64| { let v = E::f(s).exp(0); ldexp(v.v.h, v.e) };
    for _ in 0..60 {
        let m = 0.5 * (lo + hi);
        if slope(ex(m)) > 0.0 { lo = m } else { hi = m }
    }
    let s0 = lo;
    let one = R::f(1.0);
    let phi = |s: &R, r: &R| {
        // z r/(1+r) + a s - b log(1+r)
        let n = one.add(r, p);
        rz.mul(&r.div(&n, p), p).add(&ra.mul(s, p), p).sub(&rb.mul(&n.log(p), p), p)
    };
    let e0 = R::f(s0).exp(p);
    let r0 = e0.v.shift(e0.e);
    let f0 = phi(&R::f(s0), &r0).mid();
    if !f0.is_finite() {
        return None;
    }
    let rh = R::f(h);
    let x = phi(&R::f(s0), &r0).sub(&R::f(f0), p).exp(p);
    let mut total = x.v.shift(x.e);
    if total.bits() < -8.0 {
        // (the peak itself is drowned in its error, and so is the sum: more bits are needed first)
        return Some(Sc::new(R::bad()));
    }
    for dir in [1.0, -1.0] {
        let x = rh.scale(&R::f(dir), p).exp(p);
        let eh = x.v.shift(x.e);
        let mut r = r0.clone();
        let mut j = 0.0;
        loop {
            w.step()?;
            j += dir;
            r = r.mul(&eh, p);
            let s = R::f(s0).add(&rh.mul(&R::f(j), p), p);
            let x = phi(&s, &r).sub(&R::f(f0), p).exp(p);
            let v = x.v.shift(x.e);
            if !v.ok() {
                return Some(Sc::new(R::bad()));
            }
            total = total.add(&v, p);
            if v.size().lg() <= -(q as f64) - 1.0 {
                let rf = r.mid();
                let (u, n) = (rf / (1.0 + rf), 1.0 / (1.0 + rf));
                // the largest z u (1 - u) further on, in the direction of travel
                let far = if (dir > 0.0) == (u >= 0.5) { u * n } else { 0.25 };
                let g = if dir > 0.0 { -(a * n - d * u) - z.max(0.0) * far } else { a * n - d * u - (-z).max(0.0) * far };
                let g = g - 1e-9 * (a + d + z.abs() * far);
                if g > 0.0 && h * g > 1e-4 {
                    let t = exp2_up(-h * g / crate::consts::LN2.0);
                    let tail = v.size().times(R::M::of(t / (1.0 - t) * 1.000001));
                    if tail.lg() <= -(q as f64) {
                        total = total.widen(tail);
                        break;
                    }
                }
            }
        }
    }
    let total = total.widen(total.size().times(R::M::two(el + 0.01)));
    let x = R::f(f0).exp(p);
    // Gamma(b) / (Gamma(a) Gamma(b - a))
    let (gb, ga, gd) = (rb.rgamma(p), ra.rgamma(p), ba.rgamma(p));
    let v = total.mul(&rh, p).mul(&x.v, p);
    Some(Sc { v, e: x.e }.mul(&ga, p).mul(&gd, p).mul(&Sc { v: one.div(&gb.v, p), e: -gb.e }, p))
}
