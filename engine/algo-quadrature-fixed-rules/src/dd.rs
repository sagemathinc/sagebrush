//! Double-word arithmetic, for one number and for four at a time.
//!
//! J = M. Joldes, J.-M. Muller, V. Popescu, "Tight and rigorous error bounds for basic building blocks of double-word
//! arithmetic", ACM TOMS 44(2), 2017. u = 2^-53. The bounds hold if nothing overflows or underflows.
use std::ops::{Add, Div, Mul, Sub};

/// Four doubles, operated on one by one (written so that the compiler uses vector instructions)
#[derive(Clone, Copy, Debug)]
pub struct V4(pub [f64; 4]);

/// What double-word arithmetic needs of its words
pub trait Word: Copy + Add<Output = Self> + Sub<Output = Self> + Mul<Output = Self> + Div<Output = Self> {
    fn all(x: f64) -> Self;
}
impl Word for f64 {
    #[inline(always)]
    fn all(x: f64) -> f64 {
        x
    }
}
impl Word for V4 {
    #[inline(always)]
    fn all(x: f64) -> V4 {
        V4([x; 4])
    }
}
macro_rules! lanes {
    ($t:ident, $f:ident, $op:tt) => {
        impl $t for V4 {
            type Output = V4;
            #[inline(always)]
            fn $f(self, o: V4) -> V4 {
                let (a, b) = (self.0, o.0);
                V4([a[0] $op b[0], a[1] $op b[1], a[2] $op b[2], a[3] $op b[3]])
            }
        }
    };
}
lanes!(Add, add, +);
lanes!(Sub, sub, -);
lanes!(Mul, mul, *);
lanes!(Div, div, /);

/// hi + lo, hi the double nearest to the sum
#[derive(Clone, Copy, Debug)]
pub struct Dd<T = f64> {
    pub hi: T,
    pub lo: T,
}

/// a + b exactly (J, algorithm 2)
#[inline(always)]
pub fn two_sum<T: Word>(a: T, b: T) -> Dd<T> {
    let hi = a + b;
    let z = hi - a;
    Dd { hi, lo: (a - (hi - z)) + (b - z) }
}
/// a - b exactly
#[inline(always)]
pub fn two_diff<T: Word>(a: T, b: T) -> Dd<T> {
    let hi = a - b;
    let z = hi - a;
    Dd { hi, lo: (a - (hi - z)) - (b + z) }
}
/// a + b exactly if the exponent of a is not below that of b (J, algorithm 1)
#[inline(always)]
fn fast_two_sum<T: Word>(a: T, b: T) -> Dd<T> {
    let hi = a + b;
    Dd { hi, lo: b - (hi - a) }
}
/// a b exactly (Dekker's product with Veltkamp's splitting; J, section 1), |a|, |b| < 2^995
#[inline(always)]
pub fn two_prod<T: Word>(a: T, b: T) -> Dd<T> {
    let c = T::all(134217729.0);
    let hi = a * b;
    let (ca, cb) = (c * a, c * b);
    let (a1, b1) = (ca - (ca - a), cb - (cb - b));
    let (a2, b2) = (a - a1, b - b1);
    Dd { hi, lo: a2 * b2 - (((hi - a1 * b1) - a2 * b1) - a1 * b2) }
}

impl<T: Word> Dd<T> {
    #[inline(always)]
    pub fn of(x: T) -> Self {
        Dd { hi: x, lo: T::all(0.0) }
    }
    /// J, algorithm 7 (DWTimesFP1): relative error below 3/2 u^2 + 4 u^3
    #[inline(always)]
    pub fn times(self, y: T) -> Self {
        let c = two_prod(self.hi, y);
        let t = fast_two_sum(c.hi, self.lo * y);
        fast_two_sum(t.hi, t.lo + c.lo)
    }
    /// J, algorithm 15 (DWDivFP3): 3 u^2
    #[inline(always)]
    pub fn over(self, y: T) -> Self {
        let t = self.hi / y;
        let p = two_prod(t, y);
        let d = ((self.hi - p.hi) - p.lo) + self.lo;
        fast_two_sum(t, d / y)
    }
    /// times a power of 2
    #[inline(always)]
    pub fn scale(self, p: f64) -> Self {
        Dd { hi: self.hi * T::all(p), lo: self.lo * T::all(p) }
    }
}
/// J, algorithm 6 (AccurateDWPlusDW): 3 u^2/(1 - 4u)
impl<T: Word> Add for Dd<T> {
    type Output = Self;
    #[inline(always)]
    fn add(self, y: Self) -> Self {
        let s = two_sum(self.hi, y.hi);
        let t = two_sum(self.lo, y.lo);
        let v = fast_two_sum(s.hi, s.lo + t.hi);
        fast_two_sum(v.hi, t.lo + v.lo)
    }
}
impl<T: Word> Sub for Dd<T> {
    type Output = Self;
    #[inline(always)]
    fn sub(self, y: Self) -> Self {
        let s = two_diff(self.hi, y.hi);
        let t = two_diff(self.lo, y.lo);
        let v = fast_two_sum(s.hi, s.lo + t.hi);
        fast_two_sum(v.hi, t.lo + v.lo)
    }
}
/// J, algorithm 10 (DWTimesDW1): 7 u^2
impl<T: Word> Mul for Dd<T> {
    type Output = Self;
    #[inline(always)]
    fn mul(self, y: Self) -> Self {
        let c = two_prod(self.hi, y.hi);
        fast_two_sum(c.hi, c.lo + (self.hi * y.lo + self.lo * y.hi))
    }
}
/// J, algorithm 17 (DWDivDW2): 15 u^2 + 56 u^3
impl<T: Word> Div for Dd<T> {
    type Output = Self;
    #[inline(always)]
    fn div(self, y: Self) -> Self {
        let t = self.hi / y.hi;
        let r = y.times(t);
        let d = (self.hi - r.hi) + (self.lo - r.lo);
        fast_two_sum(t, d / y.hi)
    }
}

/// What the rules need of a number: `Dd` (one, or four at a time) and `Wide`
pub trait Real: Copy + Add<Output = Self> + Sub<Output = Self> + Mul<Output = Self> + Div<Output = Self> {
    type In: Copy;
    /// a + b exactly
    fn sum(a: Self::In, b: Self::In) -> Self;
    /// a - b exactly
    fn diff(a: Self::In, b: Self::In) -> Self;
    /// p x exactly, p a power of 2 not below 1
    fn scaled(x: Self::In, p: f64) -> Self;
    /// times a finite double
    fn by(self, f: f64) -> Self;
    /// over a finite double that isn't 0
    fn per(self, f: f64) -> Self;
}
impl<T: Word> Real for Dd<T> {
    type In = T;
    #[inline(always)]
    fn sum(a: T, b: T) -> Self {
        two_sum(a, b)
    }
    #[inline(always)]
    fn diff(a: T, b: T) -> Self {
        two_diff(a, b)
    }
    #[inline(always)]
    fn scaled(x: T, p: f64) -> Self {
        Dd::of(T::all(p) * x)
    }
    #[inline(always)]
    fn by(self, f: f64) -> Self {
        self.times(T::all(f))
    }
    #[inline(always)]
    fn per(self, f: f64) -> Self {
        self.over(T::all(f))
    }
}

/// m 2^e with 1 <= |m.hi| < 2, or 0: a double-word that neither overflows nor underflows. Each operation is J's on the parts m; what
/// `ldexp` drops of a low word or of the smaller summand is below 2^-1000 of the larger operand.
#[derive(Clone, Copy, Debug)]
pub struct Wide {
    m: Dd,
    e: i64,
}
impl Wide {
    /// d 2^e
    pub fn new(d: Dd, e: i64) -> Wide {
        if d.hi == 0.0 {
            return Wide { m: Dd::of(0.0), e: 0 };
        }
        let k = exponent(d.hi) as i64;
        Wide { m: Dd { hi: ldexp(d.hi, -k), lo: ldexp(d.lo, -k) }, e: e + k }
    }
    pub fn of(x: f64) -> Wide {
        Wide::new(Dd::of(x), 0)
    }
    /// (d, e) with the value d 2^e
    pub fn parts(self) -> (Dd, i64) {
        (self.m, self.e)
    }
    /// the nearest double, rounded a second time below 2^-1022; infinite beyond the doubles
    pub fn value(self) -> f64 {
        ldexp(self.m.hi, self.e)
    }
}
impl Add for Wide {
    type Output = Self;
    fn add(self, y: Self) -> Self {
        if self.m.hi == 0.0 {
            return y;
        }
        if y.m.hi == 0.0 {
            return self;
        }
        let e = self.e.max(y.e);
        let to = |w: Wide| Dd { hi: ldexp(w.m.hi, w.e - e), lo: ldexp(w.m.lo, w.e - e) };
        Wide::new(to(self) + to(y), e)
    }
}
impl Sub for Wide {
    type Output = Self;
    fn sub(self, y: Self) -> Self {
        self + Wide { m: Dd { hi: -y.m.hi, lo: -y.m.lo }, e: y.e }
    }
}
impl Mul for Wide {
    type Output = Self;
    fn mul(self, y: Self) -> Self {
        Wide::new(self.m * y.m, self.e + y.e)
    }
}
impl Div for Wide {
    type Output = Self;
    fn div(self, y: Self) -> Self {
        Wide::new(self.m / y.m, self.e - y.e)
    }
}
impl Real for Wide {
    type In = f64;
    fn sum(a: f64, b: f64) -> Self {
        // (beside a number above 2^1000 the bits lost of a small one are below 2^-2000 of it)
        if a.abs().max(b.abs()) >= pow2(1000) {
            Wide::new(two_sum(ldexp(a, -8), ldexp(b, -8)), 8)
        } else {
            Wide::new(two_sum(a, b), 0)
        }
    }
    fn diff(a: f64, b: f64) -> Self {
        Self::sum(a, -b)
    }
    fn scaled(x: f64, p: f64) -> Self {
        Wide::new(Dd::of(x), exponent(p) as i64)
    }
    fn by(self, f: f64) -> Self {
        let f = Wide::of(f);
        Wide::new(self.m.times(f.m.hi), self.e + f.e)
    }
    fn per(self, f: f64) -> Self {
        let f = Wide::of(f);
        Wide::new(self.m.over(f.m.hi), self.e - f.e)
    }
}

/// The exponent e of a finite x, not 0: 2^e <= |x| < 2^(e+1)
pub fn exponent(x: f64) -> i32 {
    let e = ((x.to_bits() >> 52) & 0x7ff) as i32;
    if e == 0 {
        let m = x.to_bits() & ((1 << 52) - 1);
        -1011 - m.leading_zeros() as i32
    } else {
        e - 1023
    }
}
/// 2^e, -1074 <= e <= 1023
fn pow2(e: i32) -> f64 {
    if e >= -1022 {
        f64::from_bits(((e + 1023) as u64) << 52)
    } else {
        f64::from_bits(1 << (e + 1074))
    }
}
/// x 2^k, rounded once
pub fn ldexp(x: f64, k: i64) -> f64 {
    if x == 0.0 || !x.is_finite() || k == 0 {
        return x;
    }
    let e = exponent(x);
    // (m = x 2^-e, 1 <= |m| < 2, exactly)
    let m = if e < -1000 { x * pow2(1000) * pow2(-e - 1000) } else { x * pow2(-e / 2) * pow2(-e + e / 2) };
    let t = e as i64 + k;
    match t {
        1024.. => f64::INFINITY.copysign(x),
        -1074..=1023 => m * pow2(t as i32),
        -1075 => m * 0.5 * pow2(-1074),
        _ => 0f64.copysign(x),
    }
}

/// pi = PI.0 + PI.1 + PI.2, to 160 bits (computed with mpmath: tools/constants.py)
const PI: (f64, f64, f64) = (std::f64::consts::PI, 1.2246467991473532e-16, -2.9947698097183397e-33);

/// (cos, sin) of pi p/q for q > 0, p < 2^53, q < 2^50. Relative errors below about 1e-31 (measured), 0 and 1 exact.
pub fn cos_sin_pi(p: u64, q: u64) -> (Dd, Dd) {
    // the angle, turned to the first octant in whole numbers: pi r/(4q) with r <= q
    let p = p % (2 * q);
    let quarter = 4 * p / q; // 0..7
    let r4 = 4 * p - quarter * q; // angle = pi/4 (quarter + r4/q)
    let odd = quarter % 2 == 1;
    let r = if odd { q - r4 } else { r4 };
    let (mut c, mut s) = octant(r, 4 * q);
    if odd {
        std::mem::swap(&mut c, &mut s);
    }
    let neg = |x: Dd| Dd { hi: 0.0 - x.hi, lo: 0.0 - x.lo };
    match quarter / 2 {
        0 => (c, s),
        1 => (neg(s), c),
        2 => (neg(c), neg(s)),
        _ => (s, neg(c)),
    }
}
/// (cos, sin) of pi r/d <= pi/4 by Taylor's series (DLMF 4.19.1, 4.19.2)
fn octant(r: u64, d: u64) -> (Dd, Dd) {
    if r == 0 {
        return (Dd::of(1.0), Dd::of(0.0));
    }
    let t = Dd { hi: PI.0, lo: PI.1 }.times(r as f64) + Dd::of(PI.2 * r as f64);
    let t = t.over(d as f64);
    let t2 = t * t;
    let series = |first: Dd, k0: u32| {
        // first (1 - t2/((k0+1)(k0+2)) (1 - t2/((k0+3)(k0+4)) (1 - ...)))
        let mut a = Dd::of(1.0);
        let mut k = k0 + 28;
        while k > k0 {
            a = Dd::of(1.0) - (t2 * a).over(((k - 1) * k) as f64);
            k -= 2;
        }
        first * a
    };
    (series(Dd::of(1.0), 0), series(t, 1))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn powers_of_two() {
        let tiny = f64::from_bits(1);
        assert_eq!(exponent(tiny), -1074);
        assert_eq!(exponent(f64::MIN_POSITIVE), -1022);
        assert_eq!(exponent(f64::MAX), 1023);
        assert_eq!(ldexp(1.5, -1074), 2.0 * tiny);
        assert_eq!(ldexp(tiny, 2097), pow2(1023));
        assert_eq!(ldexp(f64::MAX, -2098), tiny);
        assert_eq!(ldexp(1.0, -1075), 0.0);
        assert_eq!(ldexp(-1.25, -1075), -tiny);
        assert_eq!(ldexp(1.0, 1024), f64::INFINITY);
        // rounded once: 1 + 2^-52 + 2^-51.. at the edge of the subnormals
        assert_eq!(ldexp(1.0 + 3.0 * f64::EPSILON, -1023), 0.5 * f64::MIN_POSITIVE + 2.0 * tiny);
    }
    #[test]
    fn wide_numbers() {
        let (big, tiny) = (f64::MAX, f64::from_bits(1));
        let is = |w: Wide, hi: f64, lo: f64, e: i64| assert_eq!((w.m.hi, w.m.lo, w.e), (hi, lo, e));
        // (exact by hand: MAX = (2 - 2^-52) 2^1023, tiny = 2^-1074)
        is(Wide::sum(big, big), 2.0 - f64::EPSILON, 0.0, 1024);
        is(Wide::diff(-big, big), f64::EPSILON - 2.0, 0.0, 1024);
        is(Wide::diff(3.0 * tiny, tiny), 1.0, 0.0, -1073);
        is(Wide::sum(big, tiny), 2.0 - f64::EPSILON, 0.0, 1023);
        is(Wide::scaled(big, 4.0), 2.0 - f64::EPSILON, 0.0, 1025);
        is(Wide::of(big) * Wide::of(big) - Wide::of(big) * Wide::of(big), 0.0, 0.0, 0);
        is(Wide::of(tiny) * Wide::of(tiny) / Wide::of(2f64.powi(1023)) * Wide::of(3.0 * tiny), 1.5, 0.0, -4244);
        is(Wide::of(tiny).per(1.5).by(1.5) - Wide::of(tiny), 0.0, 0.0, 0);
        is(Wide::of(1.0) + Wide::of(tiny) - Wide::of(1.0), 1.0, 0.0, -1074);
        assert_eq!(Wide::sum(big, big).value(), f64::INFINITY);
        assert_eq!((Wide::sum(big, big) - Wide::of(big)).value(), big);
    }
    #[test]
    fn products() {
        // 53-bit whole numbers: hi + lo is the 106-bit product
        let mut a = (1i64 << 53) - 1;
        for k in 0..20000i64 {
            let b = (1 << 52) + (k * 0x1234_5678_9abc + 12345 * k * k) % (1 << 52);
            let p = two_prod(a as f64, b as f64);
            assert_eq!(p.hi as i128 + p.lo as i128, a as i128 * b as i128);
            assert_eq!(p.hi, a as f64 * b as f64);
            a = b | 1;
        }
    }
    #[test]
    fn cos_and_sin() {
        // cos^2 + sin^2 = 1 and the angle of twice the size, in all octants
        for q in [7u64, 12, 1000, 999_983] {
            for i in 0..50 {
                let p = i * (2 * q) / 50;
                let (c, s) = cos_sin_pi(p, q);
                let one = c * c + s * s - Dd::of(1.0);
                assert!(one.hi.abs() < 1e-31, "{p}/{q} {one:?}");
                let (c2, s2) = cos_sin_pi(2 * p, q);
                assert!((c * c - s * s - c2).hi.abs() < 1e-31);
                assert!(((s * c).scale(2.0) - s2).hi.abs() < 1e-31);
                assert!((c.hi - (std::f64::consts::PI * p as f64 / q as f64).cos()).abs() < 2e-15);
            }
        }
    }
}
