//! Double-word arithmetic (Joldes, Muller, Popescu 2017; the error-free product from the shared module `shared/dd.rs`,
//! Ogita, Rump, Oishi 2005, Algorithms 3.2 and 3.3) and polynomial evaluation with an error bound.
use crate::shared_dd::two_product;
use crate::types::{poll, C64, Cancel, Error};

/// An unevaluated sum hi + lo, |lo| <= ulp(hi)/2.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Dd(pub f64, pub f64);

/// 2Sum: Joldes, Muller, Popescu (2017), Algorithm 2.
#[inline(always)]
pub(crate) fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let a1 = s - b;
    let b1 = s - a1;
    (s, (a - a1) + (b - b1))
}
/// Fast2Sum: Joldes, Muller, Popescu (2017), Algorithm 1.
#[inline(always)]
fn fast_two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    (s, b - (s - a))
}
/// A factor of a product (kept as a type so that the callers stay as they were).
#[derive(Clone, Copy)]
pub(crate) struct Sp(f64);
impl Sp {
    #[inline(always)]
    pub fn new(a: f64) -> Sp {
        Sp(a)
    }
}
/// The exact product (x, y), x + y = ab: `two_product` of the shared module (Ogita, Rump, Oishi 2005, Algorithm 3.3 with
/// Split, Algorithm 3.2; exact when ab is finite and e_a + e_b >= -970; SPEC.md §2 for the rest).
#[inline(always)]
fn two_prod(a: Sp, b: Sp) -> (f64, f64) {
    two_product(a.0, b.0)
}
impl Dd {
    /// Algorithm 6 (AccurateDWPlusDW), relative error 3u^2.
    #[inline(always)]
    pub fn add(self, o: Dd) -> Dd {
        let (sh, sl) = two_sum(self.0, o.0);
        let (th, tl) = two_sum(self.1, o.1);
        let (vh, vl) = fast_two_sum(sh, sl + th);
        let (zh, zl) = fast_two_sum(vh, tl + vl);
        Dd(zh, zl)
    }
    /// Algorithm 4 (DWPlusFP), relative error 2u^2.
    #[inline(always)]
    pub fn add_f(self, y: f64) -> Dd {
        let (sh, sl) = two_sum(self.0, y);
        let (zh, zl) = fast_two_sum(sh, self.1 + sl);
        Dd(zh, zl)
    }
    /// Algorithm 8 (DWTimesFP2), relative error 3u^2. `h` is the high word.
    #[inline(always)]
    fn mul_s(self, h: Sp, y: Sp) -> Dd {
        let (ch, c1) = two_prod(h, y);
        let (zh, zl) = fast_two_sum(ch, c1 + self.1 * y.0);
        Dd(zh, zl)
    }
    #[inline(always)]
    pub fn mul_f(self, y: Sp) -> Dd {
        self.mul_s(Sp::new(self.0), y)
    }
    #[inline(always)]
    pub fn neg(self) -> Dd {
        Dd(-self.0, -self.1)
    }
    #[inline(always)]
    fn scale2(self, s: f64) -> Dd {
        Dd(self.0 * s, self.1 * s)
    }
}

/// A double-word complex number.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Cd {
    pub re: Dd,
    pub im: Dd,
}
impl Cd {
    pub fn from(c: C64) -> Cd {
        Cd { re: Dd(c.re, 0.0), im: Dd(c.im, 0.0) }
    }
    pub fn hi(self) -> C64 {
        C64::new(self.re.0, self.im.0)
    }
    /// times 2^k
    pub fn shift(self, k: i64) -> Cd {
        shift_cd(self, k)
    }
    #[inline(always)]
    pub fn add(self, o: Cd) -> Cd {
        Cd { re: self.re.add(o.re), im: self.im.add(o.im) }
    }
    #[inline(always)]
    pub fn add_c(self, o: C64) -> Cd {
        Cd { re: self.re.add_f(o.re), im: self.im.add_f(o.im) }
    }
    #[inline(always)]
    pub fn mul_c(self, x: Sp, y: Sp) -> Cd {
        let (r, i) = (Sp::new(self.re.0), Sp::new(self.im.0));
        Cd {
            re: self.re.mul_s(r, x).add(self.im.mul_s(i, y).neg()),
            im: self.re.mul_s(r, y).add(self.im.mul_s(i, x)),
        }
    }
}

/// 2^k, 0 or infinity outside the range.
pub(crate) fn pow2(k: i64) -> f64 {
    if k > 1023 {
        f64::INFINITY
    } else if k >= -1022 {
        f64::from_bits(((k + 1023) as u64) << 52)
    } else if k >= -1074 {
        f64::from_bits(1u64 << (k + 1074))
    } else {
        0.0
    }
}
/// x * 2^k with one rounding at most when the result is subnormal.
pub(crate) fn ldexp(x: f64, k: i64) -> f64 {
    if x == 0.0 || !x.is_finite() {
        return x;
    }
    let k = k.clamp(-4400, 4400);
    let (m, e) = frexp(x);
    let t = e + k;
    if t > 1100 {
        m * f64::INFINITY
    } else if t >= -1021 {
        m * 2.0 * pow2(t - 1)
    } else {
        m * pow2(-1021) * pow2(t + 1021)
    }
}
/// x = m 2^e with 1/2 <= |m| < 1; (0, 0) for 0. For finite x.
pub(crate) fn frexp(x: f64) -> (f64, i64) {
    if x == 0.0 || !x.is_finite() {
        return (x, 0);
    }
    let b = x.to_bits();
    let e = ((b >> 52) & 0x7ff) as i64;
    if e == 0 {
        let (m, e) = frexp(x * pow2(64));
        return (m, e - 64);
    }
    (f64::from_bits((b & !(0x7ffu64 << 52)) | (1022u64 << 52)), e - 1022)
}
/// The exponent e with 2^(e-1) <= max(|re|, |im|) < 2^e.
pub(crate) fn cexp(c: C64) -> i64 {
    frexp(c.re.abs().max(c.im.abs())).1
}

/// A nonnegative number m 2^e.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Ext {
    pub m: f64,
    pub e: i64,
}
impl Ext {
    pub fn new(m: f64, e: i64) -> Ext {
        let (m, k) = frexp(m);
        Ext { m, e: if m == 0.0 { 0 } else { e + k } }
    }
    pub fn mul(self, o: Ext) -> Ext {
        Ext::new(self.m * o.m, self.e + o.e)
    }
    pub fn div(self, o: Ext) -> Ext {
        Ext::new(self.m / o.m, self.e - o.e)
    }
    pub fn le(self, o: Ext) -> bool {
        self.m == 0.0 || (o.m != 0.0 && (self.e < o.e || (self.e == o.e && self.m <= o.m)))
    }
    pub fn to_f64(self) -> f64 {
        ldexp(self.m, self.e)
    }
    pub fn add(self, o: Ext) -> Ext {
        if self.m == 0.0 {
            return o;
        }
        if o.m == 0.0 {
            return self;
        }
        let e = self.e.max(o.e);
        Ext::new(ldexp(self.m, self.e - e) + ldexp(o.m, o.e - e), e)
    }
    pub fn sqrt(self) -> Ext {
        if self.e % 2 == 0 {
            Ext::new(self.m.sqrt(), self.e / 2)
        } else {
            Ext::new((self.m * 2.0).sqrt(), (self.e - 1) / 2)
        }
    }
}

/// The value of a polynomial at a point: everything has the common factor 2^e.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Val {
    pub p: Cd,
    /// p', accurate to about n u S', or n^2 u^2 S' when it is much smaller than S
    pub d: C64,
    /// the exponent of d is e + de
    pub de: i64,
    /// sum |a_k| |z|^k, correct to a relative 4(n+2)u
    pub s: f64,
    pub e: i64,
}

/// Coefficients, lowest power first, scaled by a power of 2 so that the largest component is in [1/2, 1).
pub(crate) struct Poly {
    pub a: Vec<C64>,
    pub abs: Vec<f64>,
    /// original coefficients (lowest first): a[k] = orig[k] 2^-shift up to underflow
    pub orig: Vec<C64>,
    /// |orig[k]|; empty if one of them is out of range or has lost digits to underflow
    pub orig_abs: Vec<f64>,
    pub shift: i64,
    pub real: bool,
}

impl Poly {
    /// `low` : lowest power first, first and last nonzero, all finite.
    pub fn new(low: &[C64]) -> Poly {
        let e = low.iter().map(|&c| if c.is_zero() { i64::MIN } else { cexp(c) }).max().unwrap_or(0);
        let a: Vec<C64> = low.iter().map(|c| C64::new(ldexp(c.re, -e), ldexp(c.im, -e))).collect();
        let abs = a.iter().map(|c| c.abs()).collect();
        let mut orig_abs: Vec<f64> = low.iter().map(|c| c.abs()).collect();
        let good = |(c, &m): (&C64, &f64)| c.is_zero() || c.im == 0.0 || (m.is_finite() && m > pow2(-1000));
        if !low.iter().zip(&orig_abs).all(good) {
            orig_abs.clear();
        }
        Poly { a, abs, orig: low.to_vec(), orig_abs, shift: e, real: low.iter().all(|c| c.im == 0.0) }
    }
    pub fn deg(&self) -> usize {
        self.a.len().saturating_sub(1)
    }
    /// The bound on |computed p - p| relative to S (SPEC.md §2, rounding).
    pub fn gamma(&self) -> f64 {
        12.0 * (self.deg() as f64 + 4.0) * pow2(-106)
    }
    /// Evaluates p, p' and S at z (finite).
    pub fn eval(&self, z: C64) -> Val {
        let n = self.deg();
        let r = z.abs();
        let lg = if r > 1.0 { n as f64 * r.log2() } else { 0.0 };
        if lg <= 900.0 {
            let mut v = if self.real && z.im == 0.0 { self.fast_real(z.re) } else { self.fast(z) };
            // p' has lost its digits to cancellation: again, in double-word arithmetic
            if v.d.is_finite() && v.d.abs() * r * 1e9 < v.s {
                v.d = self.derivative(z);
            }
            // (underflowed terms are at most n 2^-1070 r^n in all: nothing against u^2 S)
            if v.s >= pow2(-800 + lg.ceil() as i64) {
                return v;
            }
        }
        self.scaled(z).unwrap_or_else(|| self.slow(z))
    }
    /// As `fast`, for |z|^n out of range: the running values share a factor 2^e, changed when S leaves [2^-300, 2^300].
    /// Each coefficient is scaled by one `ldexp`, so that a_k 2^-e is rounded once also when 2^-e itself is below the
    /// binary64 range (e > 1074). None where that is not enough (|z| or a coefficient's jump too large, S = 0).
    fn scaled(&self, z: C64) -> Option<Val> {
        let r = z.abs();
        if self.orig_abs.is_empty() || !(pow2(-200)..=pow2(200)).contains(&r) {
            return None;
        }
        let (x, y) = (Sp::new(z.re), Sp::new(z.im));
        let run = |twice: bool| -> Option<Val> {
            let mut e = cexp(self.orig[self.deg()]);
            let (mut p, mut dd, mut d, mut s) = (Cd::default(), Cd::default(), C64::ZERO, 0.0f64);
            for (a, b) in self.orig.iter().zip(&self.orig_abs).rev() {
                let b = ldexp(*b, -e);
                // (also when it is infinite)
                if !(b <= pow2(400)) {
                    return None;
                }
                if twice {
                    dd = dd.mul_c(x, y).add(p);
                } else {
                    d = d * z + p.hi();
                }
                // (a_k 2^-e loses at most 2^-1075 to underflow, against S > 2^-500 at this step: SPEC.md §2)
                p = p.mul_c(x, y).add_c(C64::new(ldexp(a.re, -e), ldexp(a.im, -e)));
                s = s * r + b;
                if !(pow2(-300)..=pow2(300)).contains(&s) {
                    let k = frexp(s).1;
                    if s == 0.0 || !s.is_finite() {
                        return None;
                    }
                    let g = pow2(-k);
                    (p, d, s) = (shift_cd(p, -k), d.scale(g), s * g);
                    dd = shift_cd(dd, -k);
                    e += k;
                }
            }
            Some(Val { p, d: if twice { dd.hi() } else { d }, de: 0, s, e })
        };
        let mut v = run(false)?;
        if v.d.is_finite() && v.d.abs() * r * 1e9 < v.s {
            v.d = run(true)?.d;
        }
        (v.p.hi().is_finite() && v.d.is_finite()).then_some(v)
    }
    fn fast(&self, z: C64) -> Val {
        let (x, y) = (Sp::new(z.re), Sp::new(z.im));
        let r = z.abs();
        let mut p = Cd::default();
        let mut d = C64::ZERO;
        let mut s = 0.0f64;
        for (a, b) in self.a.iter().zip(&self.abs).rev() {
            d = d * z + p.hi();
            p = p.mul_c(x, y).add_c(*a);
            s = s * r + b;
        }
        Val { p, d, de: 0, s, e: self.shift }
    }
    fn derivative(&self, z: C64) -> C64 {
        let (x, y) = (Sp::new(z.re), Sp::new(z.im));
        let (mut p, mut d) = (Cd::default(), Cd::default());
        for a in self.a.iter().rev() {
            d = d.mul_c(x, y).add(p);
            p = p.mul_c(x, y).add_c(*a);
        }
        d.hi()
    }
    fn fast_real(&self, z: f64) -> Val {
        let x = Sp::new(z);
        let r = z.abs();
        let mut p = Dd::default();
        let (mut d, mut s) = (0.0f64, 0.0f64);
        for (a, b) in self.a.iter().zip(&self.abs).rev() {
            d = d * z + p.0;
            p = p.mul_f(x).add_f(a.re);
            s = s * r + b;
        }
        Val { p: Cd { re: p, im: Dd::default() }, d: C64::new(d, 0.0), de: 0, s, e: self.shift }
    }
    /// Any exponents: the running values carry their own.
    fn slow(&self, z: C64) -> Val {
        let ez = if z.is_zero() { 0 } else { cexp(z) };
        let zm = C64::new(ldexp(z.re, -ez), ldexp(z.im, -ez));
        let (x, y) = (Sp::new(zm.re), Sp::new(zm.im));
        let r = zm.abs();
        let (mut p, mut pe) = (Cd::default(), 0i64);
        let (mut d, mut de) = (C64::ZERO, 0i64);
        let mut s = Ext::new(0.0, 0);
        for &c in self.orig.iter().rev() {
            // d <- d z + p
            d = d * zm;
            de += ez;
            let hp = p.hi();
            if !hp.is_zero() {
                if d.is_zero() {
                    d = hp;
                    de = pe;
                } else {
                    let m = (cexp(d) + de).max(cexp(hp) + pe);
                    d = shift_c(d, de - m) + shift_c(hp, pe - m);
                    de = m;
                }
            }
            // p <- p z + c
            p = p.mul_c(x, y);
            pe += ez;
            if !c.is_zero() {
                let ec = cexp(c);
                let hp = p.hi();
                let m = if hp.is_zero() { ec } else { (cexp(hp) + pe).max(ec) };
                p = shift_cd(p, pe - m).add_c(shift_c(c, -m));
                pe = m;
            }
            let k = cexp(p.hi());
            if !p.hi().is_zero() {
                p = shift_cd(p, -k);
                pe += k;
            }
            let k = cexp(d);
            d = shift_c(d, -k);
            de += k;
            s = s.mul(Ext { m: r, e: ez });
            let ec = cexp(c);
            s = s.add(Ext::new(shift_c(c, -ec).abs(), ec));
        }
        // the common exponent is S's: p is at most S
        let e = s.e;
        Val { p: shift_cd(p, pe - e), d, de: de - e, s: s.m, e }
    }
}
fn shift_c(c: C64, k: i64) -> C64 {
    C64::new(ldexp(c.re, k), ldexp(c.im, k))
}
fn shift_cd(c: Cd, k: i64) -> Cd {
    if (-1000..=1000).contains(&k) {
        let s = pow2(k);
        Cd { re: c.re.scale2(s), im: c.im.scale2(s) }
    } else {
        let f = |d: Dd| Dd(ldexp(d.0, k), ldexp(d.1, k));
        Cd { re: f(c.re), im: f(c.im) }
    }
}

impl Val {
    /// p/p' as a complex binary64 number; None when p' is 0 or the quotient leaves the range.
    pub fn newton(&self) -> Option<C64> {
        if self.d.is_zero() || !self.d.is_finite() {
            return None;
        }
        let k = cexp(self.d);
        let q = self.p.hi().div(shift_c(self.d, -k));
        let q = shift_c(q, -(self.de + k));
        q.is_finite().then_some(q)
    }
    pub fn abs_p(&self) -> f64 {
        self.p.hi().abs()
    }
    /// |p| / S
    pub fn eta(&self) -> f64 {
        self.abs_p() / self.s
    }
    /// S / (|z| |p'|)
    pub fn kappa(&self, z: C64) -> f64 {
        let k = cexp(self.d);
        let d = Ext::new(shift_c(self.d, -k).abs(), k + self.de);
        let kz = cexp(z);
        let z = Ext::new(shift_c(z, -kz).abs(), kz);
        if d.m == 0.0 || z.m == 0.0 {
            return f64::INFINITY;
        }
        Ext::new(self.s, 0).div(d).div(z).to_f64()
    }
}

/// Taylor coefficients p^(k)(c)/k!, k = 0..=m, with bounds on their errors, all times one power of 2. None on overflow.
#[allow(clippy::type_complexity)]
pub(crate) fn taylor(p: &Poly, c: C64, m: usize, cancel: Cancel) -> Result<Option<(Vec<Cd>, Vec<f64>)>, Error> {
    let n = p.deg();
    let (x, y) = (Sp::new(c.re), Sp::new(c.im));
    let r = c.abs();
    let mut b: Vec<Cd> = p.a.iter().map(|&v| Cd::from(v)).collect();
    let mut s = p.abs.clone();
    let mut t = Vec::with_capacity(m + 1);
    let mut e = Vec::with_capacity(m + 1);
    for k in 0..=m.min(n) {
        poll(cancel)?;
        for j in (k..n).rev() {
            b[j] = b[j].add(b[j + 1].mul_c(x, y));
            s[j] += s[j + 1] * r;
        }
        if !b[k].hi().is_finite() || !s[k].is_finite() {
            return Ok(None);
        }
        t.push(b[k]);
        e.push(s[k] * 12.0 * ((n + k) as f64 + 4.0) * pow2(-106));
    }
    Ok(Some((t, e)))
}

#[cfg(test)]
mod tests {
    use super::*;
    /// Sums and products that are exact in two words: each word counts.
    #[test]
    fn fixed_double_words() {
        let is = |d: Dd, hi: f64, lo: f64| assert_eq!((d.0, d.1), (hi, lo));
        is(Dd(1.0, pow2(-54)).add(Dd(-1.0, pow2(-110))), pow2(-54), pow2(-110));
        is(Dd(1.0, pow2(-60)).add(Dd(2.0, pow2(-60))), 3.0, pow2(-59));
        is(Dd(1.0, pow2(-60)).add_f(pow2(-70)), 1.0, pow2(-60) + pow2(-70));
        // (1 + 2^-52)^2 = 1 + 2^-51 + 2^-104; (1 + 2^-60) 3
        is(Dd(1.0 + pow2(-52), 0.0).mul_f(Sp::new(1.0 + pow2(-52))), 1.0 + pow2(-51), pow2(-104));
        is(Dd(1.0, pow2(-60)).mul_f(Sp::new(3.0)), 3.0, 3.0 * pow2(-60));
        // (1 + i 2^-60)(2 + 3i), low words of both parts: 2 - 3 2^-60, 3 + 2^-59
        let c = Cd { re: Dd(1.0, 0.0), im: Dd(pow2(-60), 0.0) }.mul_c(Sp::new(2.0), Sp::new(3.0));
        is(c.re, 2.0, -3.0 * pow2(-60));
        is(c.im, 3.0, pow2(-59));
    }
    /// p (two words), p', S and the error bound on every path, at 1.7 + 0.3 i and 1.7, against 80 digits (`tools/refs_fixed.py`).
    #[test]
    fn fixed_values() {
        let low: Vec<C64> = [-8.3, 14.0, -7.1, 1.0].iter().map(|&x| C64::new(x, 0.0)).collect();
        let p = Poly::new(&low);
        assert_eq!(p.gamma(), 84.0 * pow2(-106));
        let cases = [
            (0.3, [0.07400000000000034, 4.884981308350633e-18, -0.4679999999999996, 1.7985612998927512e-17], C64::new(-1.7399999999999987, -1.1999999999999997), 58.77002469977125),
            (0.0, [-0.10599999999999962, 3.774758283725475e-18, 0.0, 0.0], C64::new(-1.4699999999999986, 0.0), 57.532),
        ];
        for (im, [a, b, c, d], dp, s) in cases {
            let z = C64::new(1.7, im);
            let mut all = vec![p.eval(z), p.fast(z), p.slow(z), p.scaled(z).unwrap()];
            if im == 0.0 {
                all.push(p.fast_real(1.7));
            }
            for v in all {
                let q = v.p.shift(v.e);
                let e = C64::new((q.re.0 - a) + (q.re.1 - b), (q.im.0 - c) + (q.im.1 - d)).abs();
                assert!(e <= p.gamma() * s, "{e:e}");
                assert!((ldexp(v.s, v.e) / s - 1.0).abs() < 1e-15);
                let g = shift_c(v.d, v.de + v.e);
                assert!((g - dp).abs() < 3e-14, "{g:?}");
                assert!((v.eta() / (C64::new(a, c).abs() / s) - 1.0).abs() < 1e-14);
                assert!((v.kappa(z) / (s / (z.abs() * dp.abs())) - 1.0).abs() < 1e-13);
                assert!((v.newton().unwrap() - C64::new(a, c).div(dp)).abs() < 1e-14);
            }
            let g = shift_c(p.derivative(z), p.shift);
            assert!((g - dp).abs() < 4e-16 * dp.abs(), "{g:?}");
        }
        // Taylor coefficients at 2: x^3 - 7.1 x^2 + 14 x - 8.3 = -0.7 - 2.4 h - 1.1 h^2 + h^3, and the bound 12 (n+k+4) 2^-106 S_k
        let (t, e) = taylor(&p, C64::new(2.0, 0.0), 3, None).unwrap().unwrap();
        for (k, (v, s)) in [-0.7, -2.4, -1.1, 1.0].iter().zip([72.7, 54.4, 13.1, 1.0]).enumerate() {
            assert!((ldexp(t[k].hi().re, p.shift) - v).abs() < 1e-15 * s, "{k}");
            assert!((ldexp(e[k], p.shift) / (s * 12.0 * (k as f64 + 7.0) * pow2(-106)) - 1.0).abs() < 1e-14, "{k}");
        }
    }
    /// p' where binary64 loses it: (x-1)^3 at 1 + 2^-20 is 3 2^-40 against S near 8, and kappa is above 1e9.
    #[test]
    fn fixed_derivative_near_a_multiple_root() {
        let low: Vec<C64> = [-1.0, 3.0, -3.0, 1.0].iter().map(|&x| C64::new(x, 0.0)).collect();
        let p = Poly::new(&low);
        let z = C64::new(1.0 + pow2(-20), 0.0);
        for v in [p.eval(z), p.scaled(z).unwrap()] {
            assert_eq!(ldexp(v.d.re, v.e + v.de), 3.0 * pow2(-40));
            assert_eq!(v.p.shift(v.e).hi().re, pow2(-60));
        }
    }
    #[test]
    fn powers() {
        for x in [1.0, -3.5, 1e-310, 5e-324, 1.7e308] {
            let (m, e) = frexp(x);
            assert!(m.abs() >= 0.5 && m.abs() < 1.0);
            assert_eq!(ldexp(m, e), x);
        }
        assert_eq!(ldexp(1.0, 2000), f64::INFINITY);
        assert_eq!(ldexp(1.0, -1074), 5e-324);
        assert_eq!(ldexp(1.0, -2000), 0.0);
        assert_eq!(ldexp(5e-324, 1074), 1.0);
        assert_eq!(ldexp(1.5, 1023), 1.5 * pow2(1023));
    }
    #[test]
    fn slow_is_fast() {
        let a: Vec<C64> = (0..30).map(|k| C64::new((k as f64 * 1.7).sin(), (k as f64 * 0.3).cos())).collect();
        let p = Poly::new(&a);
        for z in [C64::new(0.3, 0.9), C64::new(-1.4, 0.2), C64::new(1e-3, 0.0)] {
            let (f, s) = (p.fast(z), p.slow(z));
            let g = |v: &Val, x: f64| ldexp(x, v.e);
            assert!((g(&f, f.p.re.0) - g(&s, s.p.re.0)).abs() <= 1e-15 * g(&f, f.s));
            assert!((g(&f, f.s) - g(&s, s.s)).abs() <= 1e-13 * g(&f, f.s));
            assert!((g(&f, f.d.im) - ldexp(s.d.im, s.e + s.de)).abs() <= 1e-12 * g(&f, f.d.abs()).max(1.0));
        }
    }
    /// The two paths for extreme exponents agree to their bound, over the whole range of coefficients.
    #[test]
    fn scaled_is_slow() {
        let mut s = 9u64;
        let mut u = || {
            s ^= s << 13;
            s ^= s >> 7;
            s ^= s << 17;
            (s >> 11) as f64 / 4503599627370496.0 - 1.0
        };
        let mut used = 0;
        for t in 0..4000 {
            let n = 1 + t % 90;
            // coefficients along a slope (so that many terms matter at |z| near 2^-slope) or anywhere in the range
            let (slope, wide) = (u() * 900.0 / n as f64, if t % 2 == 0 { 3.0 } else { 1000.0 });
            let low: Vec<C64> = (0..=n)
                .map(|k| {
                    let e = (slope * (2.0 * k as f64 - n as f64) + wide * u()).clamp(-1070.0, 1020.0) as i64;
                    if t % 7 == 0 && k % 3 == 1 && k < n {
                        C64::ZERO
                    } else {
                        C64::new(ldexp(u(), e), if t % 3 == 0 { 0.0 } else { ldexp(u(), e) })
                    }
                })
                .collect();
            if low[0].is_zero() || low[n].is_zero() {
                continue;
            }
            let p = Poly::new(&low);
            let r = ldexp(1.0 + u() / 2.0, (-2.0 * slope + 3.0 * u()) as i64);
            let z = C64::new(r * u(), if t % 5 == 0 { 0.0 } else { r * u() });
            let Some(a) = p.scaled(z) else { continue };
            used += 1;
            let b = p.slow(z);
            let k = b.e - a.e;
            let (bp, bs) = (b.p.shift(k), ldexp(b.s, k));
            let diff = a.p.add(Cd { re: bp.re.neg(), im: bp.im.neg() }).hi().abs();
            assert!(diff <= 2.0 * p.gamma() * a.s, "{t}: {diff:e} {:e}", a.s);
            assert!((a.s - bs).abs() <= 1e-13 * a.s, "{t}: {} {bs}", a.s);
        }
        assert!(used > 2000, "{used}");
    }
    /// The common exponent passes 1074 while a coefficient that matters is still to come: 2^774 (x-16)^2 x^228 +
    /// 2^1020 x^154 + 1 near 16, where 2^1020 x^154 is 2^-59 of S (`scaled_is_slow` never gets there).
    #[test]
    fn scaled_keeps_late_coefficients() {
        let mut low = vec![C64::ZERO; 231];
        let c = pow2(774);
        (low[230], low[229], low[228], low[154], low[0]) =
            (C64::new(c, 0.0), C64::new(-32.0 * c, 0.0), C64::new(256.0 * c, 0.0), C64::new(pow2(1020), 0.0), C64::ONE);
        let p = Poly::new(&low);
        for z in [C64::new(16.0, 2.98e-8), C64::new(16.0, 0.0), C64::new(16.0 + 1e-6, -1e-7), C64::new(15.9, 0.3)] {
            let a = p.scaled(z).expect("in range for the scaled path");
            assert!(a.e > 1074, "{}", a.e);
            let b = p.slow(z);
            let k = b.e - a.e;
            let (bp, bs) = (b.p.shift(k), ldexp(b.s, k));
            let diff = a.p.add(Cd { re: bp.re.neg(), im: bp.im.neg() }).hi().abs();
            assert!(diff <= 2.0 * p.gamma() * a.s, "{z:?}: {diff:e} {:e}", a.s);
            assert!((a.s - bs).abs() <= 1e-13 * a.s, "{z:?}: {} {bs}", a.s);
        }
    }
    /// The same with complex coefficients (the late one imaginary, so each part is scaled on its own), and a leading
    /// coefficient below 2^-1023, whose factor 2^-e alone would be infinite: there S's terms are scaled by `ldexp` too.
    /// Both are compared with the slow path, p and S.
    #[test]
    fn scaled_complex_and_tiny_lead() {
        let same = |p: &Poly, z: C64, what: &str| {
            let a = p.scaled(z).unwrap_or_else(|| panic!("{what}: not in range for the scaled path"));
            let b = p.slow(z);
            let k = b.e - a.e;
            let (bp, bs) = (b.p.shift(k), ldexp(b.s, k));
            let diff = a.p.add(Cd { re: bp.re.neg(), im: bp.im.neg() }).hi().abs();
            assert!(diff <= 2.0 * p.gamma() * a.s, "{what} {z:?}: {diff:e} {:e}", a.s);
            assert!((a.s - bs).abs() <= 1e-13 * a.s, "{what} {z:?}: {} {bs}", a.s);
            a.e
        };
        // 2^774 (x-16)^2 x^228 + i 2^1020 x^154 + (1 + i)
        let mut low = vec![C64::ZERO; 231];
        let c = pow2(774);
        (low[230], low[229], low[228], low[154], low[0]) = (
            C64::new(c, 0.0),
            C64::new(-32.0 * c, 0.0),
            C64::new(256.0 * c, 0.0),
            C64::new(0.0, pow2(1020)),
            C64::new(1.0, 1.0),
        );
        let p = Poly::new(&low);
        for z in [C64::new(16.0, 2.98e-8), C64::new(16.0 + 3e-8, 3e-8), C64::new(15.9, -0.3)] {
            assert!(same(&p, z, "complex") > 1074);
        }
        // 2^-1050 (x-16)^2 x^28 + 2^-900 (x^3 + 1)
        let mut low = vec![C64::ZERO; 31];
        let (c, d) = (pow2(-1050), C64::new(pow2(-900), 0.0));
        (low[30], low[29], low[28], low[3], low[0]) =
            (C64::new(c, 0.0), C64::new(-32.0 * c, 0.0), C64::new(256.0 * c, 0.0), d, d);
        let p = Poly::new(&low);
        for z in [C64::new(16.0, 0.0), C64::new(16.0, 1e-3), C64::new(-3.0, 2.0)] {
            same(&p, z, "tiny lead");
        }
    }
}
