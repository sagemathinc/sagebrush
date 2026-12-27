//! Elementary functions with known error bounds, from +, -, *, / and sqrt only (`Dd::div_count`, which
//! has no part in a bound, uses one fused multiply-add). No function here panics, whatever the argument.
//! u = 2^-53. The proofs are sketched in SPEC.md; check/check.py measures the errors with mpmath.

/// 2^-53
pub const U: f64 = f64::EPSILON / 2.0;
/// Arguments of `exp_neg` go up to here; exp(-708) is still a normal number.
pub const EXP_MAX: f64 = 708.0;
/// ln 2 = LN2_HI + LN2_LO; LN2_HI has 32 bits, so k * LN2_HI is exact for k < 2^21 (check/constants.py).
const LN2_HI: f64 = 0.6931471803691238;
const LN2_LO: f64 = 1.9082149292705877e-10;
/// 1.5 * 2^52: adding it rounds to an integer, found in the low bits.
const SHIFT: f64 = 6755399441055744.0;

/// Taylor polynomial of exp of degree 13, for |r| <= 0.35.
#[inline(always)]
fn exp_poly(r: f64) -> f64 {
    let mut p = 1.0 / 6227020800.0;
    p = p * r + 1.0 / 479001600.0;
    p = p * r + 1.0 / 39916800.0;
    p = p * r + 1.0 / 3628800.0;
    p = p * r + 1.0 / 362880.0;
    p = p * r + 1.0 / 40320.0;
    p = p * r + 1.0 / 5040.0;
    p = p * r + 1.0 / 720.0;
    p = p * r + 1.0 / 120.0;
    p = p * r + 1.0 / 24.0;
    p = p * r + 1.0 / 6.0;
    p = p * r + 0.5;
    p = p * r + 1.0;
    p * r + 1.0
}

/// exp(-x) for 0 <= x <= 708, relative error at most 8u. Outside: some number, no panic.
#[inline(always)]
pub fn exp_neg(x: f64) -> f64 {
    let t = x * std::f64::consts::LOG2_E + SHIFT;
    let k = t - SHIFT;
    let r = (k * LN2_HI - x) + k * LN2_LO;
    let bits = 1023u64.wrapping_sub(t.to_bits()) << 52;
    exp_poly(r) * f64::from_bits(bits & (0x7ff << 52))
}

/// A positive number m 2^e.
#[derive(Clone, Copy, Debug)]
pub struct Scaled {
    pub m: f64,
    pub e: i64,
}

impl Scaled {
    /// x > 0 and finite; the result has 1 <= m < 2, exactly x.
    pub fn new(x: f64) -> Scaled {
        let (y, off) = if x < f64::MIN_POSITIVE {
            (x * 18014398509481984.0, -54)
        } else {
            (x, 0)
        };
        let b = y.to_bits();
        let e = ((b >> 52) & 0x7ff) as i64 - 1023;
        Scaled {
            m: f64::from_bits((b & ((1 << 52) - 1)) | (1023 << 52)),
            e: e + off,
        }
    }
    pub fn mul(self, o: Scaled) -> Scaled {
        let r = Scaled::new(self.m * o.m);
        Scaled { m: r.m, e: self.e.saturating_add(o.e).saturating_add(r.e) }
    }
    pub fn div(self, o: Scaled) -> Scaled {
        let r = Scaled::new(self.m / o.m);
        Scaled { m: r.m, e: self.e.saturating_sub(o.e).saturating_add(r.e) }
    }
    /// The value rounded to nearest (twice near the subnormal range), 0 or infinity outside.
    pub fn value(self) -> f64 {
        if self.e > 1023 {
            f64::INFINITY
        } else if self.e >= -1022 {
            self.m * pow2(self.e)
        } else if self.e >= -1080 {
            self.m * pow2(self.e + 100) * pow2(-100)
        } else {
            0.0
        }
    }
    pub fn below(self) -> f64 {
        let v = self.value();
        if v > 0.0 { v.next_down() } else { 0.0 }
    }
    pub fn above(self) -> f64 {
        self.value().next_up()
    }
}

/// 2^e for -1022 <= e <= 1023 (clamped).
pub fn pow2(e: i64) -> f64 {
    f64::from_bits(((e.clamp(-1022, 1023) + 1023) as u64) << 52)
}

/// exp(-x) for 0 <= x <= 2^20, relative error at most 8u. Outside: some number, no panic.
pub fn exp_neg_scaled(x: f64) -> Scaled {
    let k = (x * std::f64::consts::LOG2_E + SHIFT) - SHIFT;
    let r = (k * LN2_HI - x) + k * LN2_LO;
    let p = Scaled::new(exp_poly(r));
    Scaled { m: p.m, e: p.e.saturating_sub(k as i64) }
}

/// ln(m 2^e), with a bound on the absolute error. The library logarithm is only a first guess.
pub fn ln(y: Scaled) -> (f64, f64) {
    let mut z = y.m.ln();
    if !(0.0..=0.7).contains(&z) {
        z = 0.35;
    }
    let mut s = 0.0;
    for _ in 0..4 {
        // y.m exp(-z) = 1 + s, so ln y.m = z + ln(1+s); s has an error of at most 10u
        s = y.m * exp_neg(z) - 1.0;
        if s.abs() < 1e-9 {
            break;
        }
        z = (z + s).clamp(0.0, 0.7);
    }
    let e = y.e as f64;
    let v = e * std::f64::consts::LN_2 + (z + s);
    // for |s| <= 0.6: |ln(1+s) - s| <= 2 s^2
    (v, 14.0 * U + 2.0 * s * s + 4.0 * U * (e.abs() + v.abs()))
}

/// cos(pi x / 2) for 0 <= x <= 1, absolute error at most 8u.
#[inline(always)]
pub fn cos_half_pi(x: f64) -> f64 {
    let y = x * std::f64::consts::FRAC_PI_2;
    let z = y * y;
    // Taylor, degree 22, written as 1 - z/(1*2) (1 - z/(3*4) (1 - ...))
    let mut p = 1.0 - z * (1.0 / 462.0);
    p = 1.0 - z * (1.0 / 380.0) * p;
    p = 1.0 - z * (1.0 / 306.0) * p;
    p = 1.0 - z * (1.0 / 240.0) * p;
    p = 1.0 - z * (1.0 / 182.0) * p;
    p = 1.0 - z * (1.0 / 132.0) * p;
    p = 1.0 - z * (1.0 / 90.0) * p;
    p = 1.0 - z * (1.0 / 56.0) * p;
    p = 1.0 - z * (1.0 / 30.0) * p;
    p = 1.0 - z * (1.0 / 12.0) * p;
    1.0 - z * 0.5 * p
}

/// a + b = s + e exactly (Knuth), barring overflow.
#[inline(always)]
pub fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let t = s - a;
    (s, (a - (s - t)) + (b - t))
}

/// An unevaluated sum of two doubles.
#[derive(Clone, Copy, Debug, Default)]
pub struct Dd {
    pub hi: f64,
    pub lo: f64,
}

impl Dd {
    #[inline(always)]
    pub fn from(x: f64) -> Dd {
        Dd { hi: x, lo: 0.0 }
    }
    #[inline(always)]
    pub fn add(self, o: Dd) -> Dd {
        let (s, e) = two_sum(self.hi, o.hi);
        let (t, f) = two_sum(self.lo, o.lo);
        let (s, e) = two_sum(s, e + t);
        let (hi, lo) = two_sum(s, e + f);
        Dd { hi, lo }
    }
    #[inline(always)]
    pub fn add_f(self, x: f64) -> Dd {
        let (s, e) = two_sum(self.hi, x);
        let (hi, lo) = two_sum(s, e + self.lo);
        Dd { hi, lo }
    }
    /// The quotient by c, 1 <= c < 2^53, as one double.
    #[inline]
    pub fn div_count(self, c: usize) -> f64 {
        if c == 1 {
            return self.hi;
        }
        let c = c as f64;
        let q = self.hi / c;
        let r = (-q).mul_add(c, self.hi);
        q + (r + self.lo) / c
    }
}
