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
    /// own scale, a subnormal part or one next to the largest double included:
    /// correctly rounded, a near tie decided exactly (exact_sign).  (Smith's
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
        let ((ia, ea), (ib, eb), (ic, ec), (id, ed)) = (int_of(a), int_of(b), int_of(c), int_of(d));
        let (sa, sb, sc, sd) = (a < 0.0, b < 0.0, c < 0.0, d < 0.0);
        // the sign of n1 + n2 - mid (c^2 + d^2), n1 and n2 the part's two products, exactly
        let side = |n1: (bool, [u64; 3], i32), n2: (bool, [u64; 3], i32), mid: (bool, u64, i32)| {
            let (sm, m, em) = mid;
            exact_sign(&[n1, n2, (!sm, [m, ic, ic], em + 2 * ec), (!sm, [m, id, id], em + 2 * ed)])
        };
        let re = Wide::prod(a, c).add(Wide::prod(b, d)).div(den).round(|mid| {
            side((sa != sc, [ia, ic, 1], ea + ec), (sb != sd, [ib, id, 1], eb + ed), mid)
        });
        let im = Wide::prod(b, c).add(Wide::prod(-a, d)).div(den).round(|mid| {
            side((sb != sc, [ib, ic, 1], eb + ec), (sa == sd, [ia, id, 1], ea + ed), mid)
        });
        C64::new(re, im)
    }
}

/// (hi + lo) 2^e: a double-double with its exponent apart, hi 0 or of
/// magnitude in [1, 2), |lo| at most half an ulp of hi.  Products of two
/// doubles are exact in it, sums and quotients good to about 2^-104.
#[derive(Clone, Copy)]
struct Wide {
    hi: f64,
    lo: f64,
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

/// How close (relative to hi) a Wide quotient must be to a rounding midpoint
/// for the side to be decided exactly: well above its error of about 2^-104.
const NEAR_TIE: f64 = 1.0 / (1u128 << 96) as f64;

impl Wide {
    const ZERO: Wide = Wide { hi: 0.0, lo: 0.0, e: 0 };

    /// (hi + lo) 2^e normalized (|hi| >= |lo| or hi = 0, both moderate).
    fn norm(hi: f64, lo: f64, e: i32) -> Wide {
        let (hi, lo) = fast_two_sum(hi, lo);
        if hi == 0.0 {
            return Wide::ZERO;
        }
        let k = ilog2(hi.abs());
        Wide { hi: scale2(hi, -k), lo: scale2(lo, -k), e: e + k }
    }

    /// x y, exactly (x and y finite).
    fn prod(x: f64, y: f64) -> Wide {
        if x == 0.0 || y == 0.0 {
            return Wide::ZERO;
        }
        let ((mx, ex), (my, ey)) = (mant(x), mant(y));
        let p = mx * my;
        Wide::norm(p, mx.mul_add(my, -p), ex + ey)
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
            // (below x's last bit by far more than the rounding sees; a near
            // tie it decides is settled exactly by round())
            return x;
        }
        let (yh, yl) = (scale2(y.hi, d), scale2(y.lo, d));
        // (the accurate double-double sum: when the high parts cancel, the low ones are kept exactly)
        let (s1, t1) = two_sum(x.hi, yh);
        let (s2, t2) = two_sum(x.lo, yl);
        let (s1, t1) = fast_two_sum(s1, t1 + s2);
        Wide::norm(s1, t1 + t2, x.e)
    }

    fn div(self, o: Wide) -> Wide {
        if self.hi == 0.0 {
            return Wide::ZERO;
        }
        let q1 = self.hi / o.hi;
        let p = q1 * o.hi;
        let pe = q1.mul_add(o.hi, -p);
        let r = ((self.hi - p) - pe + self.lo) - q1 * o.lo;
        Wide::norm(q1, r / o.hi, self.e - o.e)
    }

    /// The nearest double (ties to even), infinite past the largest.  Within
    /// NEAR_TIE of a midpoint between two doubles, side(mid) says exactly on
    /// which side of mid = (-1)^neg m 2^em the true value lies (its sign of
    /// value - mid): the double-double alone can't, and structured operands
    /// (0.3, 3, powers of two) put quotients there far more often than
    /// chance would (7 of 369,678 extreme-range parts in a grid were off by
    /// one ulp that way).
    fn round(self, side: impl Fn((bool, u64, i32)) -> i32) -> f64 {
        if self.hi == 0.0 {
            return 0.0;
        }
        // the two candidates x < y (as values) around the double-double, and
        // whether it is within NEAR_TIE of their midpoint
        let (x, y, near, mid) = if self.e >= -1022 {
            // (hi is hi + lo rounded to 53 bits already: a normal result, or
            // an overflow, is hi scaled, unless lo is about half the step to
            // hi's neighbour on its side)
            let n = if self.lo >= 0.0 { self.hi.next_up() } else { self.hi.next_down() };
            let half = (n - self.hi) / 2.0;
            if self.lo == 0.0 || (self.lo - half).abs() > NEAR_TIE {
                return scale2(self.hi, self.e);
            }
            // (mid = (hi + n) / 2 2^e = (H + N) 2^(e - 54), H and N their magnitudes times 2^53, integers)
            let (h, m) = ((self.hi.abs() * 2f64.powi(53)) as u64, (n.abs() * 2f64.powi(53)) as u64);
            let (lo_v, hi_v) = if n > self.hi { (self.hi, n) } else { (n, self.hi) };
            (scale2(lo_v, self.e), scale2(hi_v, self.e), true, (self.hi < 0.0, h + m, self.e - 54))
        } else {
            // (subnormal: hi rounded alone at 2^-1074, its residual t; the
            // value is above r by t + lo, at hi's scale)
            let r = scale2(self.hi, self.e);
            let t = self.hi - scale2(r, -self.e);
            let half = scale2(0.5, -1074 - self.e);
            let step = f64::from_bits(1);
            let (u, v) = ((t - half) + self.lo, (t + half) + self.lo);
            let (x, y, w) = if u > 0.0 || u.abs() <= NEAR_TIE {
                (r, r + step, u)
            } else if v < 0.0 || v.abs() <= NEAR_TIE {
                (r - step, r, v)
            } else {
                return r;
            };
            let near = w.abs() <= NEAR_TIE;
            if !near {
                return if w > 0.0 { y } else { x };
            }
            // (mid = (x + y) / 2 = (X + Y) 2^-1075, X and Y signed counts of 2^-1074)
            let count = |v: f64| (v.abs() / step) as u64;
            let (neg, m) = if x >= 0.0 { (false, count(x) + count(y)) } else { (true, count(x) + count(y)) };
            (x, y, true, (neg, m, -1075))
        };
        debug_assert!(near);
        match side(mid) {
            s if s > 0 => y,
            s if s < 0 => x,
            // (an exact tie: the even one)
            _ => {
                if x.to_bits() & 1 == 0 {
                    x
                } else {
                    y
                }
            }
        }
    }
}

/// A finite double as m 2^e, m an integer below 2^53 (0 for zero).
fn int_of(v: f64) -> (u64, i32) {
    let bits = v.to_bits() & !(1u64 << 63);
    let (f, x) = (bits & ((1u64 << 52) - 1), (bits >> 52) as i32);
    if x == 0 {
        (f, -1074)
    } else {
        (f | (1u64 << 52), x - 1075)
    }
}

/// The sign of the sum of (-1)^neg m1 m2 m3 2^e over the terms, exactly (each
/// m below 2^64; a term with a zero factor left out): a fixed-point sum in
/// 64-bit limbs from the smallest exponent, as wide as the terms' spread.
fn exact_sign(terms: &[(bool, [u64; 3], i32)]) -> i32 {
    let live: Vec<&(bool, [u64; 3], i32)> = terms.iter().filter(|t| t.1.iter().all(|&m| m != 0)).collect();
    let Some(emin) = live.iter().map(|t| t.2).min() else { return 0 };
    let span = live.iter().map(|t| (t.2 - emin) as usize).max().unwrap_or(0);
    // (three factors below 2^64 fit in 3 limbs; a carry limb; a sign limb)
    let n = span / 64 + 5;
    let mut acc = vec![0u64; n];
    for &&(neg, ms, e) in &live {
        let mut p = vec![ms[0]];
        for &m in &ms[1..] {
            let mut carry = 0u128;
            for l in p.iter_mut() {
                let v = (*l as u128) * (m as u128) + carry;
                *l = v as u64;
                carry = v >> 64;
            }
            if carry != 0 {
                p.push(carry as u64);
            }
        }
        let sh = (e - emin) as usize;
        let (w, b) = (sh / 64, sh % 64);
        let mut t = vec![0u64; n];
        for (i, &l) in p.iter().enumerate() {
            t[w + i] |= l << b;
            if b > 0 {
                t[w + i + 1] |= l >> (64 - b);
            }
        }
        // (two's complement: add t, or its negation)
        let mut carry = if neg { 1u128 } else { 0 };
        for (a, &l) in acc.iter_mut().zip(&t) {
            let l = if neg { !l } else { l };
            let v = (*a as u128) + (l as u128) + carry;
            *a = v as u64;
            carry = v >> 64;
        }
    }
    if acc.iter().all(|&l| l == 0) {
        0
    } else if acc[n - 1] >> 63 == 1 {
        -1
    } else {
        1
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
