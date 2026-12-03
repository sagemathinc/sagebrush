//! A complex double: just what the Gamma functions and the L-series need.

use std::ops::{Add, Div, Mul, Neg, Sub};

#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub struct C64 {
    pub re: f64,
    pub im: f64,
}

impl C64 {
    pub const ZERO: C64 = C64 { re: 0.0, im: 0.0 };
    pub const ONE: C64 = C64 { re: 1.0, im: 0.0 };
    pub const I: C64 = C64 { re: 0.0, im: 1.0 };

    pub const fn new(re: f64, im: f64) -> C64 {
        C64 { re, im }
    }

    pub const fn real(re: f64) -> C64 {
        C64 { re, im: 0.0 }
    }

    pub fn abs(self) -> f64 {
        self.re.hypot(self.im)
    }

    pub fn arg(self) -> f64 {
        self.im.atan2(self.re)
    }

    pub fn conj(self) -> C64 {
        C64::new(self.re, -self.im)
    }

    pub fn scale(self, k: f64) -> C64 {
        C64::new(self.re * k, self.im * k)
    }

    /// e^z
    pub fn exp(self) -> C64 {
        let m = self.re.exp();
        let (s, c) = self.im.sin_cos();
        C64::new(m * c, m * s)
    }

    /// The principal logarithm: imaginary part in (-pi, pi].  ln |z| as ln of
    /// hypot, except where |z| itself would overflow or underflow (past
    /// 1e300, below 1e-300): there from the larger part m and the smaller s,
    /// ln m + ln(1 + (s/m)^2) / 2, which keeps the logarithm (the L-series'
    /// values, which multiply ln z by a large |a|, are unchanged elsewhere).
    pub fn ln(self) -> C64 {
        let (m, s) = if self.re.abs() >= self.im.abs() { (self.re.abs(), self.im.abs()) } else { (self.im.abs(), self.re.abs()) };
        let re = if m > 1e300 || (m < 1e-300 && m > 0.0) {
            m.ln() + ((s / m) * (s / m)).ln_1p() / 2.0
        } else {
            self.abs().ln()
        };
        C64::new(re, self.arg())
    }

    /// 1/z, scaled so that neither part overflows for large or small |z|.
    pub fn recip(self) -> C64 {
        if !moderate(self) {
            return C64::ONE.div_scaled(self);
        }
        self.recip_smith()
    }

    /// Smith's 1/z, exact for parts of moderate size (moderate()).
    fn recip_smith(self) -> C64 {
        if self.re.abs() >= self.im.abs() {
            let r = self.im / self.re;
            let d = self.re + self.im * r;
            C64::new(1.0 / d, -r / d)
        } else {
            let r = self.re / self.im;
            let d = self.re * r + self.im;
            C64::new(r / d, -1.0 / d)
        }
    }

    pub fn is_finite(self) -> bool {
        self.re.is_finite() && self.im.is_finite()
    }

    /// self / o where moderate() fails: each part of the quotient,
    /// (a c + b d) / (c^2 + d^2) and (b c - a d) / (c^2 + d^2), in
    /// double-double with its exponent kept apart (Wide), so that no product,
    /// sum or quotient leaves the doubles on the way, then rounded once, at its
    /// own scale: correctly rounded, a subnormal part or one next to the
    /// largest double included, except within about 2^-100 of a tie.  (Smith's
    /// 1/z overflowed its denominator at 1e308 + 1e308 i and gave 0, and
    /// division by way of the reciprocal gave inf and NaN at 1e-309 + 1e-309 i:
    /// Codex audit A05-F2.  A part rounded at the scale of its terms and then
    /// scaled rounded twice: (MAX + 15 2^993 i) / (1 + 5 2^-29 i) had an
    /// infinite real part, and (2^-1074 + 2^-1074 i) / (2 + 2^-60 i) a real
    /// part 0 for 2^-1074.)
    fn div_scaled(self, o: C64) -> C64 {
        let mb = o.re.abs().max(o.im.abs());
        if !(self.is_finite() && mb.is_finite() && mb > 0.0) {
            // (a zero divisor, infinities and NaNs as the plain formula gives them)
            return self * o.recip_smith();
        }
        let (a, b, c, d) = (self.re, self.im, o.re, o.im);
        let den = Wide::prod(c, c).add(Wide::prod(d, d));
        let re = Wide::prod(a, c).add(Wide::prod(b, d)).div(den).round();
        let im = Wide::prod(b, c).add(Wide::prod(-a, d)).div(den).round();
        C64::new(re, im)
    }
}

/// (hi + lo + st) 2^e: a double-double with its exponent apart, hi 0 or of
/// magnitude in [1, 2), |lo| at most half an ulp of hi.  Products of two
/// doubles are exact in it, sums and quotients good to about 2^-104.  st is
/// a sticky remainder: a term far below lo that a sum dropped, kept (at most
/// 2^-900 in size, with its sign) only to break a tie of hi + lo when
/// rounding: (-3.5e-323 + 2.7e-309 i) / (-7.4e-320 + 2 i) has an imaginary
/// part 2^-1000 below a tie of subnormals, which only the dropped product
/// b c decides.
#[derive(Clone, Copy)]
struct Wide {
    hi: f64,
    lo: f64,
    st: f64,
    e: i32,
}

/// a + b = s + t exactly (Knuth).
fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let bb = s - a;
    (s, (a - (s - bb)) + (b - bb))
}

/// a + b = s + t exactly, for |a| >= |b| or a = 0 (Dekker).
fn fast_two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    (s, b - (s - a))
}

impl Wide {
    const ZERO: Wide = Wide { hi: 0.0, lo: 0.0, st: 0.0, e: 0 };

    /// (hi + lo + st) 2^e normalized (|hi| >= |lo| or hi = 0, all moderate).
    fn norm(hi: f64, lo: f64, st: f64, e: i32) -> Wide {
        let (hi, lo) = fast_two_sum(hi, lo);
        if hi == 0.0 {
            return Wide::ZERO;
        }
        let k = ilog2(hi.abs());
        Wide { hi: scale2(hi, -k), lo: scale2(lo, -k), st: scale2(st, -k), e: e + k }
    }

    /// x y, exactly (x and y finite).
    fn prod(x: f64, y: f64) -> Wide {
        if x == 0.0 || y == 0.0 {
            return Wide::ZERO;
        }
        let ((mx, ex), (my, ey)) = (mant(x), mant(y));
        let p = mx * my;
        Wide::norm(p, mx.mul_add(my, -p), 0.0, ex + ey)
    }

    fn add(self, o: Wide) -> Wide {
        if o.hi == 0.0 {
            return self;
        }
        if self.hi == 0.0 {
            return o;
        }
        let (x, y) = if self.e >= o.e { (self, o) } else { (o, self) };
        let d = y.e - x.e;
        if d < -200 {
            // (below x's last bit by far more than the rounding can see,
            // except at a tie: kept as the sticky remainder)
            let st = y.hi.signum() * scale2(1.0, d.max(-900));
            return Wide { st: if st.abs() > x.st.abs() { st } else { x.st }, ..x };
        }
        let (yh, yl) = (scale2(y.hi, d), scale2(y.lo, d));
        // (the accurate double-double sum: when the high parts cancel, the low ones are kept exactly)
        let (s1, t1) = two_sum(x.hi, yh);
        let (s2, t2) = two_sum(x.lo, yl);
        let (s1, t1) = fast_two_sum(s1, t1 + s2);
        let yst = scale2(y.st, d);
        Wide::norm(s1, t1 + t2, if yst.abs() > x.st.abs() { yst } else { x.st }, x.e)
    }

    fn div(self, o: Wide) -> Wide {
        if self.hi == 0.0 {
            return Wide::ZERO;
        }
        let q1 = self.hi / o.hi;
        let p = q1 * o.hi;
        let pe = q1.mul_add(o.hi, -p);
        let r = ((self.hi - p) - pe + self.lo) - q1 * o.lo;
        Wide::norm(q1, r / o.hi, (self.st - q1 * o.st) / o.hi, self.e - o.e)
    }

    /// The nearest double (ties to even), infinite past the largest.
    fn round(self) -> f64 {
        if self.hi == 0.0 {
            return 0.0;
        }
        // (hi is hi + lo rounded to 53 bits already, so a normal result, or an
        // overflow, is hi scaled; a subnormal one rounds hi alone at 2^-1074,
        // and lo can move that by one step at most: the rounding's residual
        // and lo against half a step)
        if self.e >= -1022 {
            // (a tie of hi + lo, which norm() rounded to even: lo is half the
            // step to the neighbour on its side; st, of the same sign, breaks it)
            let n = if self.lo > 0.0 { self.hi.next_up() } else { self.hi.next_down() };
            let hi = if self.lo != 0.0 && self.lo == (n - self.hi) / 2.0 && self.st * self.lo > 0.0 { n } else { self.hi };
            return scale2(hi, self.e);
        }
        let r = scale2(self.hi, self.e);
        // (t, the residual, and t -+ half are exact; lo is compared, never
        // added: t + lo rounded lo away when t was near half)
        let t = self.hi - scale2(r, -self.e);
        let half = scale2(0.5, -1074 - self.e);
        let step = f64::from_bits(1);
        let (u, v) = (t - half, t + half);
        if u > -self.lo || (u == -self.lo && self.st > 0.0) {
            r + step
        } else if v < -self.lo || (v == -self.lo && self.st < 0.0) {
            r - step
        } else {
            r
        }
    }
}

/// Each part 0 or within 2^-500..2^500, and the two within 2^500 of each
/// other: Smith's formulas neither overflow nor lose a term there (their ratio
/// of the parts is a normal double), and keep their bits as before.  (A
/// lopsided z, (7.9e6 + 8.8e-302 i) say, lost its small part's term through a
/// subnormal ratio.)
fn moderate(z: C64) -> bool {
    let ok = |v: f64| v == 0.0 || (v.abs() > 2f64.powi(-500) && v.abs() < 2f64.powi(500));
    let lopsided = z.re != 0.0 && z.im != 0.0 && (ilog2(z.re.abs()) - ilog2(z.im.abs())).abs() > 500;
    ok(z.re) && ok(z.im) && !lopsided
}

/// floor(log2 m) for a finite m > 0, exactly, from its bits (subnormals
/// included): f64::log2 is the host's and can round up just below a power of 2.
fn ilog2(m: f64) -> i32 {
    let bits = m.to_bits() & !(1u64 << 63);
    let e = (bits >> 52) as i32;
    if e == 0 {
        // (subnormal: m = f 2^-1074 with f the 52-bit fraction)
        let f = bits & ((1u64 << 52) - 1);
        63 - f.leading_zeros() as i32 - 1074
    } else {
        e - 1023
    }
}

/// m 2^-e with e = ilog2(m): v's mantissa, in [1, 2) up to sign (v finite, nonzero).
fn mant(v: f64) -> (f64, i32) {
    let e = ilog2(v.abs());
    (scale2(v, -e), e)
}

/// x 2^n, exact unless the result leaves the doubles (in steps a double holds).
pub(crate) fn scale2(mut x: f64, mut n: i32) -> f64 {
    while n > 1000 {
        x *= 2f64.powi(1000);
        n -= 1000;
    }
    while n < -1000 {
        x *= 2f64.powi(-1000);
        n += 1000;
    }
    x * 2f64.powi(n)
}

impl Add for C64 {
    type Output = C64;
    fn add(self, o: C64) -> C64 {
        C64::new(self.re + o.re, self.im + o.im)
    }
}

impl Sub for C64 {
    type Output = C64;
    fn sub(self, o: C64) -> C64 {
        C64::new(self.re - o.re, self.im - o.im)
    }
}

impl Mul for C64 {
    type Output = C64;
    fn mul(self, o: C64) -> C64 {
        C64::new(self.re * o.re - self.im * o.im, self.re * o.im + self.im * o.re)
    }
}

impl Div for C64 {
    type Output = C64;
    #[allow(clippy::suspicious_arithmetic_impl)]
    fn div(self, o: C64) -> C64 {
        if moderate(self) && moderate(o) {
            return self * o.recip_smith();
        }
        self.div_scaled(o)
    }
}

impl Neg for C64 {
    type Output = C64;
    fn neg(self) -> C64 {
        C64::new(-self.re, -self.im)
    }
}

impl Add<f64> for C64 {
    type Output = C64;
    fn add(self, o: f64) -> C64 {
        C64::new(self.re + o, self.im)
    }
}

impl Sub<f64> for C64 {
    type Output = C64;
    fn sub(self, o: f64) -> C64 {
        C64::new(self.re - o, self.im)
    }
}

impl Mul<f64> for C64 {
    type Output = C64;
    fn mul(self, o: f64) -> C64 {
        self.scale(o)
    }
}
