//! Double-double numbers hi + lo, complex pairs of them, and numbers with a separate exponent.
//! JMP: M. Joldes, J.-M. Muller, V. Popescu, Tight and rigorous error bounds for basic building
//! blocks of double-word arithmetic, ACM TOMS 44(2), 2017 (hal-01351529v3). ORO: T. Ogita,
//! S. M. Rump, S. Oishi, Accurate sum and dot product, SIAM J. Sci. Comput. 26 (2005). Each step
//! below follows the listing whose number it carries; u = 2^-53, and the bounds hold where nothing
//! under- or overflows. Only + - * / are used, so results are the same on every machine.
//! The scaling helpers, `Cd`, `Num` and `Scaled` come from the pack spf.gamma-complex.

/// The unevaluated sum hi + lo.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Dd {
    pub hi: f64,
    pub lo: f64,
}

/// JMP Algorithm 1 (Fast2Sum): a + b = s + t if a = 0 or the exponent of a is not below that of b.
#[inline(always)]
fn fast_2sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let z = s - a;
    (s, b - z)
}
/// JMP Algorithm 2 (2Sum): a + b = s + t for all a and b.
#[inline(always)]
fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let a1 = s - b;
    let b1 = s - a1;
    let da = a - a1;
    let db = b - b1;
    (s, da + db)
}
/// ORO Algorithm 3.2 (Split), factor 2^27 + 1.
#[inline(always)]
fn split(a: f64) -> (f64, f64) {
    let c = 134217729.0 * a;
    let x = c - (c - a);
    (x, a - x)
}
/// ORO Algorithm 3.3 (TwoProduct): a b = x + y.
#[inline(always)]
pub(crate) fn two_prod(a: f64, b: f64) -> (f64, f64) {
    let x = a * b;
    let (a1, a2) = split(a);
    let (b1, b2) = split(b);
    (x, a2 * b2 - (((x - a1 * b1) - a2 * b1) - a1 * b2))
}

/// 2^e as a double, for -1022 <= e <= 1023 (clamped).
#[inline]
pub(crate) fn pow2(e: i64) -> f64 {
    f64::from_bits(((e.clamp(-1022, 1023) + 1023) as u64) << 52)
}
/// x 2^e with one rounding, for any e.
pub(crate) fn ldexp(x: f64, e: i64) -> f64 {
    if x == 0.0 || !x.is_finite() {
        return x;
    }
    // (normalise x to [1, 2) first, so that only the last product can round)
    let k = ilogb(x);
    let m = scale_exact(x, -k);
    let t = k.saturating_add(e);
    if t > 1023 {
        return m * f64::MAX * 2.0;
    }
    if t >= -1022 {
        return m * pow2(t);
    }
    if t < -1080 {
        return m * 0.0;
    }
    m * pow2(t + 100) * pow2(-100)
}
/// (hi + lo) 2^e rounded once: a result below the normal doubles keeps fewer bits than hi has, and
/// where hi is then half way between two doubles, lo decides.
pub(crate) fn round(v: Dd, e: i64) -> f64 {
    let r = ldexp(v.hi, e);
    if v.lo == 0.0 || v.hi == 0.0 || !r.is_finite() || r.abs() >= f64::MIN_POSITIVE {
        return r;
    }
    let k = ilogb(v.hi);
    let t = k.saturating_add(e);
    if t < -1075 {
        return r;
    }
    // m = hi 2^-k in [1, 2) and r 2^-t are exact, and so is their difference
    let d = ldexp(v.hi, -k) - ldexp(r, -t);
    if d.abs() == ldexp(0.5, -1074 - t) && (d > 0.0) == (v.lo > 0.0) {
        return r + f64::from_bits(1).copysign(d);
    }
    r
}
/// floor(log2 |x|) of a finite nonzero x.
pub(crate) fn ilogb(x: f64) -> i64 {
    let e = ((x.to_bits() >> 52) & 0x7ff) as i64;
    if e == 0 {
        return (((x * pow2(64)).to_bits() >> 52) & 0x7ff) as i64 - 1023 - 64;
    }
    e - 1023
}
/// x 2^e where neither x (if e > 0) nor the result loses bits; |e| <= 1100.
fn scale_exact(x: f64, e: i64) -> f64 {
    let h = e / 2;
    x * pow2(h) * pow2(e - h)
}

impl Dd {
    pub const ZERO: Dd = Dd { hi: 0.0, lo: 0.0 };
    pub const ONE: Dd = Dd { hi: 1.0, lo: 0.0 };
    #[inline(always)]
    pub fn new(x: f64) -> Dd {
        Dd { hi: x, lo: 0.0 }
    }
    /// a + b exactly (JMP Algorithm 2).
    #[inline(always)]
    pub fn sum(a: f64, b: f64) -> Dd {
        let (hi, lo) = two_sum(a, b);
        Dd { hi, lo }
    }
    /// JMP Algorithm 6 (AccurateDWPlusDW); relative error 3 u^2 + 13 u^3 (Theorem 3.1).
    #[inline(always)]
    pub fn add(self, y: Dd) -> Dd {
        let (sh, sl) = two_sum(self.hi, y.hi);
        let (th, tl) = two_sum(self.lo, y.lo);
        let c = sl + th;
        let (vh, vl) = fast_2sum(sh, c);
        let w = tl + vl;
        let (hi, lo) = fast_2sum(vh, w);
        Dd { hi, lo }
    }
    /// JMP Algorithm 4 (DWPlusFP); 2 u^2 (Theorem 2.2).
    #[inline(always)]
    pub fn add_d(self, y: f64) -> Dd {
        let (sh, sl) = two_sum(self.hi, y);
        let v = self.lo + sl;
        let (hi, lo) = fast_2sum(sh, v);
        Dd { hi, lo }
    }
    #[inline(always)]
    pub fn neg(self) -> Dd {
        Dd { hi: -self.hi, lo: -self.lo }
    }
    #[inline(always)]
    pub fn sub(self, y: Dd) -> Dd {
        self.add(y.neg())
    }
    /// JMP Algorithm 10 (DWTimesDW1); 7 u^2 (Theorem 5.1).
    #[inline(always)]
    pub fn mul(self, y: Dd) -> Dd {
        let (ch, c1) = two_prod(self.hi, y.hi);
        let t1 = self.hi * y.lo;
        let t2 = self.lo * y.hi;
        let c2 = t1 + t2;
        let c3 = c1 + c2;
        let (hi, lo) = fast_2sum(ch, c3);
        Dd { hi, lo }
    }
    /// JMP Algorithm 7 (DWTimesFP1); 3/2 u^2 + 4 u^3 (Theorem 4.1).
    #[inline(always)]
    pub fn mul_d(self, y: f64) -> Dd {
        let (ch, c1) = two_prod(self.hi, y);
        let c2 = self.lo * y;
        let (th, t1) = fast_2sum(ch, c2);
        let t2 = t1 + c1;
        let (hi, lo) = fast_2sum(th, t2);
        Dd { hi, lo }
    }
    #[inline(always)]
    pub fn sqr(self) -> Dd {
        self.mul(self)
    }
    /// self p for a power of two p, exact while nothing leaves the normal range.
    #[inline(always)]
    pub fn mul_pow2(self, p: f64) -> Dd {
        Dd { hi: self.hi * p, lo: self.lo * p }
    }
    /// JMP Algorithm 17 (DWDivDW2); 15 u^2 + 56 u^3 (Theorem 7.1).
    #[inline]
    pub fn div(self, y: Dd) -> Dd {
        let th = self.hi / y.hi;
        let r = y.mul_d(th);
        let ph = self.hi - r.hi;
        let dl = self.lo - r.lo;
        let d = ph + dl;
        let tl = d / y.hi;
        let (hi, lo) = fast_2sum(th, tl);
        Dd { hi, lo }
    }
    #[inline]
    pub fn scale(self, e: i64) -> Dd {
        Dd { hi: ldexp(self.hi, e), lo: ldexp(self.lo, e) }
    }
}

/// A complex number in double-double.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Cd {
    pub re: Dd,
    pub im: Dd,
}
impl Cd {
    pub fn conj(self) -> Cd {
        Cd { re: self.re, im: self.im.neg() }
    }
    /// The larger exponent of the two parts (0 for zero).
    pub fn exponent(self) -> i64 {
        let m = self.re.hi.abs().max(self.im.hi.abs());
        if m == 0.0 || !m.is_finite() {
            0
        } else {
            ilogb(m)
        }
    }
    pub fn scale(self, e: i64) -> Cd {
        Cd { re: self.re.scale(e), im: self.im.scale(e) }
    }
}

/// What the algorithms need of a number, so that the real and the complex functions share them.
pub(crate) trait Num: Copy {
    fn real(x: Dd) -> Self;
    fn add(self, o: Self) -> Self;
    fn neg(self) -> Self;
    fn mul(self, o: Self) -> Self;
    fn mul_r(self, r: Dd) -> Self;
    fn add_r(self, r: Dd) -> Self;
    /// 1/self, for any nonzero self whose inverse is in range.
    fn inv(self) -> Self;
    fn re(self) -> Dd;
    /// self with the imaginary part set (ignored for real numbers).
    fn with_im(self, y: f64) -> Self;
    fn exp(self) -> Scaled<Self>;
    fn im(self) -> Dd;
    /// The logarithm for Re >= 0 (principal for any complex argument, log|x| for real x).
    fn ln(self) -> Self;
    /// log(1 + self), relatively accurate for |self| <= 1/4.
    fn ln1p(self) -> Self;
    /// self + 2 pi i k (nothing for real numbers, where k is 0).
    fn turn(self, k: f64) -> Self;
    fn size(self) -> i64;
    fn scaled(self, e: i64) -> Self;
    fn sub(self, o: Self) -> Self {
        self.add(o.neg())
    }
    /// |self| to a few ulps, for |self| within [2^-500, 2^500].
    fn abs(self) -> f64 {
        let (a, b) = (self.re().hi, self.im().hi);
        (a * a + b * b).sqrt()
    }
}

impl Num for Dd {
    fn real(x: Dd) -> Dd {
        x
    }
    #[inline(always)]
    fn add(self, o: Dd) -> Dd {
        Dd::add(self, o)
    }
    #[inline(always)]
    fn neg(self) -> Dd {
        Dd::neg(self)
    }
    #[inline(always)]
    fn mul(self, o: Dd) -> Dd {
        Dd::mul(self, o)
    }
    #[inline(always)]
    fn mul_r(self, r: Dd) -> Dd {
        Dd::mul(self, r)
    }
    #[inline(always)]
    fn add_r(self, r: Dd) -> Dd {
        Dd::add(self, r)
    }
    fn inv(self) -> Dd {
        let e = ilogb(self.hi);
        if e.abs() < 400 {
            return Dd::ONE.div(self);
        }
        Dd::ONE.div(self.scale(-e)).scale(-e)
    }
    fn re(self) -> Dd {
        self
    }
    fn im(self) -> Dd {
        Dd::ZERO
    }
    fn with_im(self, _: f64) -> Dd {
        self
    }
    fn exp(self) -> Scaled<Dd> {
        crate::elem::exp(self)
    }
    fn ln(self) -> Dd {
        crate::elem::ln(if self.hi < 0.0 { self.neg() } else { self })
    }
    fn ln1p(self) -> Dd {
        crate::elem::ln1p(self)
    }
    fn turn(self, _: f64) -> Dd {
        self
    }
    fn size(self) -> i64 {
        if self.hi == 0.0 { 0 } else { ilogb(self.hi) }
    }
    fn scaled(self, e: i64) -> Dd {
        self.scale(e)
    }
}

impl Num for Cd {
    fn real(x: Dd) -> Cd {
        Cd { re: x, im: Dd::ZERO }
    }
    #[inline(always)]
    fn add(self, o: Cd) -> Cd {
        Cd { re: self.re.add(o.re), im: self.im.add(o.im) }
    }
    #[inline(always)]
    fn neg(self) -> Cd {
        Cd { re: self.re.neg(), im: self.im.neg() }
    }
    #[inline(always)]
    fn mul(self, o: Cd) -> Cd {
        Cd { re: self.re.mul(o.re).sub(self.im.mul(o.im)), im: self.re.mul(o.im).add(self.im.mul(o.re)) }
    }
    #[inline(always)]
    fn mul_r(self, r: Dd) -> Cd {
        Cd { re: self.re.mul(r), im: self.im.mul(r) }
    }
    #[inline(always)]
    fn add_r(self, r: Dd) -> Cd {
        Cd { re: self.re.add(r), im: self.im }
    }
    fn inv(self) -> Cd {
        let e = self.exponent();
        let far = e.abs() > 400;
        let z = if far { self.scale(-e) } else { self };
        let n = Dd::ONE.div(z.re.sqr().add(z.im.sqr()));
        let w = Cd { re: z.re.mul(n), im: z.im.mul(n).neg() };
        if far { w.scale(-e) } else { w }
    }
    fn re(self) -> Dd {
        self.re
    }
    fn im(self) -> Dd {
        self.im
    }
    fn with_im(self, y: f64) -> Cd {
        Cd { re: self.re, im: Dd::new(y) }
    }
    fn exp(self) -> Scaled<Cd> {
        crate::elem::cexp(self)
    }
    fn ln(self) -> Cd {
        crate::elem::cln(self)
    }
    fn ln1p(self) -> Cd {
        crate::elem::cln1p(self)
    }
    fn turn(self, k: f64) -> Cd {
        Cd { re: self.re, im: self.im.add(crate::tables::TWO_PI.mul_d(k)) }
    }
    fn size(self) -> i64 {
        self.exponent()
    }
    fn scaled(self, e: i64) -> Cd {
        self.scale(e)
    }
}

/// v 2^e: a number whose size may be outside the doubles.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Scaled<T> {
    pub v: T,
    pub e: i64,
}
impl<T: Num> Scaled<T> {
    pub fn new(v: T) -> Self {
        Scaled { v, e: 0 }.norm()
    }
    fn norm(self) -> Self {
        let k = self.v.size();
        if k.abs() < 100 {
            return self;
        }
        Scaled { v: self.v.scaled(-k), e: self.e.saturating_add(k) }
    }
    pub fn mul(self, o: Self) -> Self {
        Scaled { v: self.v.mul(o.v), e: self.e.saturating_add(o.e) }.norm()
    }
    pub fn times(self, o: T) -> Self {
        self.mul(Scaled::new(o))
    }
    pub fn inv(self) -> Self {
        Scaled { v: self.v.inv(), e: self.e.saturating_neg() }.norm()
    }
    pub fn neg(self) -> Self {
        Scaled { v: self.v.neg(), e: self.e }
    }
    pub fn add(self, o: Self) -> Self {
        let (a, b) = if self.e >= o.e { (self, o) } else { (o, self) };
        // (a zero carries no exponent of its own)
        if a.v.re().hi == 0.0 && a.v.im().hi == 0.0 {
            return b;
        }
        let d = b.e.saturating_sub(a.e);
        Scaled { v: a.v.add(b.v.scaled(d.max(-4000))), e: a.e }.norm()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// x/y y = x and x y/y = x up to the bounds, at JMP's example (section 7) and at random numbers.
    #[test]
    fn quotient() {
        let check = |x: Dd, y: Dd| {
            let e = x.div(y).mul(y).sub(x);
            assert!(e.hi.abs() <= 25.0 * pow2(-106) * x.hi.abs(), "{x:?} {y:?} {e:?}");
        };
        let y = Dd::sum(4503600552333684.0, -562937972998161.0 * pow2(-50));
        check(Dd::sum(4503607118141812.0, 4493737176494969.0 * pow2(-53)), y);
        let mut r = 0x9e3779b97f4a7c15u64;
        let mut next = || {
            r ^= r << 13;
            r ^= r >> 7;
            r ^= r << 17;
            (r >> 11) as f64 * pow2(-53) - 0.5
        };
        for _ in 0..100_000 {
            let (x, y) = (Dd::sum(next(), next() * pow2(-53)), Dd::sum(next(), next() * pow2(-53)));
            if x.hi.abs() > 1e-6 && y.hi.abs() > 1e-6 {
                check(x, y);
            }
        }
    }

    /// The exact steps, checked in 128-bit integers.
    #[test]
    fn exact() {
        let mut r = 0x2545f4914f6cdd1du64;
        for _ in 0..100_000 {
            r ^= r << 13;
            r ^= r >> 7;
            r ^= r << 17;
            let (a, b) = ((r >> 11) as i128 - (1 << 52), (r.rotate_left(29) >> 11) as i128 - (1 << 52));
            let (x, y) = two_prod(a as f64, b as f64);
            assert_eq!(x as i128 + y as i128, a * b);
            let (s, t) = two_sum(a as f64 * 64.0, b as f64);
            assert_eq!(s as i128 + t as i128, a * 64 + b);
        }
    }
}
