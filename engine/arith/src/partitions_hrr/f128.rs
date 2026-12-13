//! A small binary float for the many low-precision terms: a value m 2^e with
//! a 128-bit mantissa (top bit set) and a proven error bound err (the true
//! value is within err 2^e of m 2^e).  Integer operations only, so the same
//! on every platform; each operation's rounding is counted in err.
//!
//! Only positive values occur (signs are applied to the finished term).

use num_traits::{Signed, ToPrimitive, Zero};
use sagebrush_ball::Ball;
use sagebrush_bigint::BigInt;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct F {
    pub m: u128,
    pub e: i64,
    pub err: u128,
}

/// The 256-bit product a b as (hi, lo).
fn mul_wide(a: u128, b: u128) -> (u128, u128) {
    let (a1, a0) = (a >> 64, a & u64::MAX as u128);
    let (b1, b0) = (b >> 64, b & u64::MAX as u128);
    let p00 = a0 * b0;
    let p01 = a0 * b1;
    let p10 = a1 * b0;
    let p11 = a1 * b1;
    let mid = (p00 >> 64) + (p01 & u64::MAX as u128) + (p10 & u64::MAX as u128);
    let lo = (p00 & u64::MAX as u128) | (mid << 64);
    let hi = p11 + (p01 >> 64) + (p10 >> 64) + (mid >> 64);
    (hi, lo)
}

/// ceil(e ((m >> 64) + 1) / 2^63) for an error e (saturating): e m / 2^s
/// for a 128-bit m and s >= 127, rounded up, when e is below 2^64.
fn cross_err(e: u128, m: u128) -> u128 {
    if e == 0 {
        return 0;
    }
    if e >> 64 != 0 {
        return u128::MAX;
    }
    let t = (m >> 64) + 1; // <= 2^64
    let (hi, lo) = mul_wide(e, t);
    if hi >> 63 != 0 {
        return u128::MAX;
    }
    let q = (hi << 65) | (lo >> 63);
    q.saturating_add((lo & ((1u128 << 63) - 1) != 0) as u128)
}

impl F {
    /// x exactly (x > 0).
    pub fn from_u64(x: u64) -> F {
        let lz = x.leading_zeros() as i64;
        F { m: (x as u128) << (64 + lz), e: -(64 + lz), err: 0 }
    }

    /// A ball's value (positive, finite) rounded to 128 bits, its radius
    /// and the rounding in err.
    pub fn from_ball(b: &Ball) -> Option<F> {
        let (m, e) = b.mid();
        if m.is_zero() || m.is_negative() {
            return None;
        }
        let bits = m.bits() as i64;
        let s = bits - 128; // shift right by s (left if negative)
        let mm = if s >= 0 { &m >> s as u64 } else { &m << (-s) as u64 };
        let mm = mm.to_u128()?;
        let ee = e + s;
        // the dropped bits (< 1 unit) and the radius in units of 2^ee
        let rad = b.rad();
        let r_units = if rad.is_zero() {
            0u128
        } else {
            let (rm, re) = rad.mul_2exp(-ee).to_dyadic()?;
            // ceil(rm 2^re)
            let v = if re >= 0 { rm << re as u64 } else { (rm + ((BigInt::from(1) << (-re) as u64) - 1)) >> (-re) as u64 };
            v.to_u128()?
        };
        Some(F { m: mm, e: ee, err: r_units.checked_add(if s > 0 { 1 } else { 0 })? })
    }

    /// a b.
    pub fn mul(self, o: F) -> F {
        let (hi, lo) = mul_wide(self.m, o.m);
        // the product has 255 or 256 bits
        let s: u32 = if hi >> 127 == 1 { 128 } else { 127 };
        let m = if s == 128 { hi } else { (hi << 1) | (lo >> 127) };
        // error: (ea mb + eb ma + ea eb) / 2^s rounded up, plus 1 for the
        // truncation; m < ((m >> 64) + 1) 2^64 and s >= 127, so ea mb / 2^s
        // <= ea ((mb >> 64) + 1) / 2^63
        let err = cross_err(self.err, o.m).saturating_add(cross_err(o.err, self.m)).saturating_add(((self.err != 0 && o.err != 0) as u128) + 1);
        F { m, e: self.e + o.e + s as i64, err }
    }

    /// a 2^k.
    pub fn mul_2exp(self, k: i64) -> F {
        F { e: self.e + k, ..self }
    }

    /// a / d for an integer d >= 1.
    pub fn div_u64(self, d: u64) -> F {
        let d128 = d as u128;
        let q = self.m / d128;
        let r = self.m % d128;
        let sh = q.leading_zeros();
        // r < d <= 2^64 and sh <= 64 (q >= 2^127 / 2^64), so r << sh fits
        let m = (q << sh) | ((r << sh) / d128);
        // err 2^sh / d, rounded up, plus 1 for the truncation
        let err = if self.err == 0 {
            0
        } else {
            let (hi, lo) = mul_wide(self.err, 1u128 << sh);
            let num = if hi == 0 { lo } else { u128::MAX - d128 };
            num.saturating_add(d128 - 1) / d128
        };
        F { m, e: self.e - sh as i64, err: err.saturating_add(1) }
    }

    /// Shift the mantissa right by d bits (d >= 0): the value kept, its
    /// truncation and err (in the new units) rounded up.
    fn align(self, d: i64) -> (u128, u128) {
        if d == 0 {
            return (self.m, self.err);
        }
        if d >= 128 {
            return (0, 1 + if self.err == 0 { 0 } else { 1 });
        }
        let d = d as u32;
        let m = self.m >> d;
        let trunc = (self.m & ((1u128 << d) - 1) != 0) as u128;
        let err = (self.err >> d) + ((self.err & ((1u128 << d) - 1) != 0) as u128);
        (m, err.saturating_add(trunc))
    }

    /// a + b.
    pub fn add(self, o: F) -> F {
        let (a, b) = if self.e >= o.e { (self, o) } else { (o, self) };
        let (bm, berr) = b.align(a.e - b.e);
        let (m, carry) = a.m.overflowing_add(bm);
        let err = a.err.saturating_add(berr);
        if carry {
            // (2^128 + m) / 2
            let m2 = (m >> 1) | (1u128 << 127);
            let trunc = (m & 1) as u128;
            F { m: m2, e: a.e + 1, err: (err >> 1) + (err & 1) + trunc }
        } else {
            F { m, e: a.e, err }
        }
    }

    /// a - b, None unless certainly positive with room to normalize.
    pub fn sub(self, o: F) -> Option<F> {
        if o.e > self.e {
            return None;
        }
        let (bm, berr) = o.align(self.e - o.e);
        let diff = self.m.checked_sub(bm)?;
        let err = self.err.saturating_add(berr);
        if diff <= err {
            return None;
        }
        let lz = diff.leading_zeros();
        let err = if lz == 0 { err } else { err.checked_mul(1u128 << lz)? };
        Some(F { m: diff << lz, e: self.e - lz as i64, err })
    }

    /// The value's fixed-point form at scale 2^-g: (v, e) with
    /// |value 2^g - v| <= e, or None if v would not fit an i128 below 2^126.
    pub fn to_fixed(self, g: i64) -> Option<(u128, u128)> {
        let s = self.e + g;
        if s >= 0 {
            // a normalized mantissa shifted left would pass 2^127
            return None;
        }
        let (v, err) = self.align(-s);
        Some((v, err))
    }
}

// ------------------------------------------------------------------ fixed point

/// Fixed point with 126 fractional bits: values below 4.
const FB: u32 = 126;
const ONE: u128 = 1u128 << FB;

/// (a b) / 2^126 rounded down, with the error of a (ea) and b (eb) carried:
/// returns (product, error), all in units of 2^-126.
fn fmul(a: u128, ea: u128, b: u128, eb: u128) -> (u128, u128) {
    let (hi, lo) = mul_wide(a, b);
    let p = (hi << (128 - FB)) | (lo >> FB);
    // (ea b + eb a + ea eb) / 2^126 rounded up, + 1 truncation: with
    // b < ((b >> 64) + 1) 2^64, ea b / 2^126 <= ea ((b >> 64) + 1) / 2^62
    let x = |e: u128, v: u128| -> u128 {
        if e == 0 {
            return 0;
        }
        if e >> 64 != 0 {
            return u128::MAX;
        }
        let t = (v >> 64) + 1;
        let (hi, lo) = mul_wide(e, t);
        if hi >> 62 != 0 {
            return u128::MAX;
        }
        ((hi << 66) | (lo >> 62)).saturating_add((lo & ((1u128 << 62) - 1) != 0) as u128)
    };
    (p, x(ea, b).saturating_add(x(eb, a)).saturating_add(((ea != 0 && eb != 0) as u128) + 1))
}

/// floor(2^126 / j) for 1 <= j < 64, each within one unit of 2^126 / j.
const fn inv_table() -> [u128; 64] {
    let mut t = [0u128; 64];
    let mut j = 1;
    while j < 64 {
        t[j] = ONE / j as u128;
        j += 1;
    }
    t
}
const INV: [u128; 64] = inv_table();

/// e^r for a fixed-point 0 <= r <= 1.1 (units 2^-126) with error er: (value,
/// error) in units of 2^-126 (the value is below 4).  The terms by
/// t_j = t_(j-1) r (1/j) (every t_j below 1.1); after 37 terms the rest is
/// below 2 * 1.1^38 / 38! < 2^-140, one unit.
pub fn exp_fixed(r: u128, er: u128) -> (u128, u128) {
    debug_assert!(r <= ONE + ONE / 10);
    let (mut sum, mut esum) = (ONE, 0u128);
    let (mut term, mut eterm) = (ONE, 0u128);
    for j in 1..=37usize {
        let (a, ea) = fmul(term, eterm, r, er);
        let (b, eb) = fmul(a, ea, INV[j], 1);
        term = b;
        eterm = eb;
        sum += term;
        esum = esum.saturating_add(eterm);
    }
    (sum, esum.saturating_add(1))
}

/// cos t (want_sin false) or sin t for a fixed-point 0 <= t <= 0.8 (units
/// 2^-126) with error et: (value, error) in units of 2^-126.  The terms by
/// t_j = t_(j-1) t^2 (1/a)(1/b) for the two new factorial factors a, b; an
/// alternating series with decreasing terms, so after 16 terms the rest is
/// below the next, 0.8^32/32! < 2^-127: one unit.
pub fn sincos_fixed1(t: u128, et: u128, want_sin: bool) -> (u128, u128) {
    debug_assert!(t <= ONE / 10 * 8);
    let (t2, et2) = fmul(t, et, t, et);
    let (mut term, mut eterm) = if want_sin { (t, et) } else { (ONE, 0u128) };
    let (mut acc, mut eacc) = (term as i128, eterm);
    for j in 1..=16usize {
        let (a1, a2) = if want_sin { (2 * j, 2 * j + 1) } else { (2 * j - 1, 2 * j) };
        let (x, ex) = fmul(term, eterm, t2, et2);
        let (x, ex) = fmul(x, ex, INV[a1], 1);
        let (x, ex) = fmul(x, ex, INV[a2], 1);
        term = x;
        eterm = ex;
        if j % 2 == 1 {
            acc -= term as i128;
        } else {
            acc += term as i128;
        }
        eacc = eacc.saturating_add(eterm);
    }
    (acc as u128, eacc.saturating_add(1))
}

/// U(x) = cosh x - sinh(x)/x = sum_(j>=1) 2j x^(2j) / (2j+1)! for a
/// fixed-point 0 <= x < 2 with error ex: (value, error) in units of 2^-126
/// (the value is below 2).  Positive terms (no cancellation), t_1 = x^2/3,
/// t_(j+1) = t_j x^2 / (2j (2j + 3)); after 22 terms the rest is below
/// 2 t_23 < 2 * 4^23 * 46 / 47! < 2^-150: one unit.  Every intermediate
/// stays below 4 (the fixed point's range): x^2 < 3.81 for x < 1.95, t_1 < 1.27,
/// and each step divides by 2j before multiplying by x^2 (t_j x^2 / (2j) < 2.5),
/// then by 2j + 3.
pub fn u_small(x: u128, ex: u128) -> (u128, u128) {
    debug_assert!(x < ONE / 20 * 39);
    let (x2, ex2) = fmul(x, ex, x, ex);
    let (t, et) = fmul(x2, ex2, INV[3], 1);
    let (mut term, mut eterm) = (t, et);
    let (mut sum, mut esum) = (t, et);
    for j in 1..=21usize {
        let (a, ea) = fmul(term, eterm, INV[2 * j], 1);
        let (a, ea) = fmul(a, ea, x2, ex2);
        let (a, ea) = fmul(a, ea, INV[2 * j + 3], 1);
        term = a;
        eterm = ea;
        sum += term;
        esum = esum.saturating_add(eterm);
    }
    (sum, esum.saturating_add(1))
}

/// (cos t, sin t) (both; for the tests).
#[cfg(test)]
pub fn sincos_fixed(t: u128, et: u128) -> ((u128, u128), (u128, u128)) {
    (sincos_fixed1(t, et, false), sincos_fixed1(t, et, true))
}

/// The F of a fixed-point value v (units 2^-126) with error ev, v > ev.
pub fn from_fixed(v: u128, ev: u128) -> Option<F> {
    if v == 0 || v <= ev {
        return None;
    }
    let lz = v.leading_zeros();
    Some(F { m: v << lz, e: -(FB as i64) - lz as i64, err: ev.checked_mul(1u128 << lz)? })
}

/// A ball's value (0 <= x < 4) in fixed point with its error.
pub fn fixed_from_ball(b: &Ball) -> Option<(u128, u128)> {
    let (v, r) = b.to_fixed(FB as i64)?;
    let v = v.to_u128()?;
    let (rm, re) = r.to_dyadic()?;
    let r = if re >= 0 { rm << re as u64 } else { (rm + ((BigInt::from(1) << (-re) as u64) - 1)) >> (-re) as u64 };
    Some((v, r.to_u128()?.checked_add(1)?))
}

/// x p / q for fixed-point x, p < q < 2^63 (rounded down), error carried.
pub fn mul_div(x: u128, ex: u128, p: u64, q: u64) -> (u128, u128) {
    let (hi, lo) = mul_wide(x, p as u128);
    // (hi 2^128 + lo) / q by 64-bit limbs; hi < q since p < q
    let q128 = q as u128;
    let mut rem = hi;
    let mut out: u128 = 0;
    for limb in [lo >> 64, lo & u64::MAX as u128] {
        let cur = (rem << 64) | limb;
        out = (out << 64) | (cur / q128);
        rem = cur % q128;
    }
    let (eh, el) = mul_wide(ex, p as u128);
    let e = if eh == 0 { el.div_ceil(q128) } else { u128::MAX };
    (out, e.saturating_add(1))
}

pub const FIXED_BITS: u32 = FB;
pub const FIXED_ONE: u128 = ONE;

#[cfg(test)]
mod tests {
    use super::*;

    fn val(f: F) -> f64 {
        f.m as f64 * 2f64.powi(f.e as i32)
    }

    #[test]
    fn arithmetic_bounds() {
        let a = F::from_u64(3);
        let b = F::from_u64(7);
        assert_eq!(val(a.mul(b)), 21.0);
        assert!((val(a.div_u64(7)) - 3.0 / 7.0).abs() < 1e-15);
        assert_eq!(val(a.add(b)), 10.0);
        assert_eq!(val(b.sub(a).unwrap()), 4.0);
        assert!(a.sub(b).is_none());
    }

    #[test]
    fn exp_and_cos_enclose() {
        // against the ball functions: |fixed - ball mid| within the counted error + ball radius
        for (p, q) in [(1i64, 3i64), (2, 3), (1, 1), (11, 10), (1, 1000), (186, 100), (189, 100)] {
            let x = Ball::from_rational(&BigInt::from(p), &BigInt::from(q), 300);
            let (r, er) = fixed_from_ball(&x).unwrap();
            if 10 * p > 11 * q {
                // (beyond exp's domain: only U's series, below)
                let (u, eu) = u_small(r, er);
                let e = x.exp(300).unwrap();
                let ei = e.recip(300).unwrap();
                let want = e.add(&ei, 300).mul_2exp(-1).sub(&e.sub(&ei, 300).mul_2exp(-1).div(&x, 300).unwrap(), 300);
                let w = want.to_fixed(FB as i64).unwrap().0.to_u128().unwrap();
                assert!(u.abs_diff(w) <= eu + 1 && eu < 256, "U {p}/{q}: {} > {eu}", u.abs_diff(w));
                continue;
            }
            let (v, ev) = exp_fixed(r, er);
            let want = x.exp(300).unwrap().to_fixed(FB as i64).unwrap().0.to_u128().unwrap();
            assert!(v.abs_diff(want) <= ev + 1, "exp {p}/{q}: {} > {}", v.abs_diff(want), ev);
            if 10 * p <= 8 * q {
                let ((c, ec), (s, es)) = sincos_fixed(r, er);
                let wc = x.cos(300).unwrap().to_fixed(FB as i64).unwrap().0.to_u128().unwrap();
                let ws = x.sin(300).unwrap().to_fixed(FB as i64).unwrap().0.to_u128().unwrap();
                assert!(c.abs_diff(wc) <= ec + 1 && s.abs_diff(ws) <= es + 1, "sincos {p}/{q}");
                assert!(ec < 128 && es < 128, "loose: {ec} {es}");
            }
            assert!(ev < 256, "loose: {ev}");
            if p < 2 * q {
                let (u, eu) = u_small(r, er);
                let e = x.exp(300).unwrap();
                let ei = e.recip(300).unwrap();
                let want = e.add(&ei, 300).mul_2exp(-1).sub(&e.sub(&ei, 300).mul_2exp(-1).div(&x, 300).unwrap(), 300);
                let w = want.to_fixed(FB as i64).unwrap().0.to_u128().unwrap();
                assert!(u.abs_diff(w) <= eu + 1 && eu < 256, "U {p}/{q}: {} > {eu}", u.abs_diff(w));
            }
        }
    }
}
