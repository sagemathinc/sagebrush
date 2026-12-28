//! The value between two order statistics. `linear` and `midpoint` return the double nearest to the exact
//! real value (ties to even), so they never overflow, stay inside `[a, b]` and are monotone in the
//! position. Error analysis: SPEC.md, "Interpolation".

/// `a + (b - a) f` for `a <= b`, `0 < f < 1`, correctly rounded. NaN only for a = -inf, b = +inf.
pub(crate) fn linear(a: f64, b: f64, f: f64) -> f64 {
    if a == b || f == 0.5 || a.is_infinite() || b.is_infinite() {
        // With an infinite end the value does not depend on f.
        return midpoint(a, b);
    }
    match quick(a, b, f) {
        Some(v) => v,
        None => exact(a, b, f),
    }
}

/// `(a + b) / 2` for `a <= b`, correctly rounded.
pub(crate) fn midpoint(a: f64, b: f64) -> f64 {
    if a == b {
        // -0 and +0: the sum is +0. Two equal numbers (or infinities): that number, sign of zero included.
        return if a == 0.0 { a + b } else { a };
    }
    let s = a + b;
    if s.is_finite() {
        return s * 0.5;
    }
    let v = a * 0.5 + b * 0.5;
    if v.is_nan() { f64::NAN } else { v }
}

const P600: f64 = f64::from_bits((1023 + 600) << 52);
const M600: f64 = f64::from_bits((1023 - 600) << 52);
const M100: f64 = f64::from_bits((1023 - 100) << 52);
const M102: f64 = f64::from_bits((1023 - 102) << 52);

/// x + y = s + e exactly (Knuth).
fn two_sum(x: f64, y: f64) -> (f64, f64) {
    let s = x + y;
    let v = s - x;
    (s, (x - (s - v)) + (y - v))
}

/// x = high + low with 26-bit halves (Veltkamp, in Dekker 1971).
fn split(x: f64) -> (f64, f64) {
    let c = 134_217_729.0 * x;
    let h = c - (c - x);
    (h, x - h)
}

/// x * y = p + e exactly, away from overflow and underflow (Dekker).
fn two_prod(x: f64, y: f64) -> (f64, f64) {
    let p = x * y;
    let ((xh, xl), (yh, yl)) = (split(x), split(y));
    (p, xl * yl - (((p - xh * yh) - xl * yh) - xh * yl))
}

/// Double-double evaluation, returned only when it is certain to round correctly.
fn quick(a: f64, b: f64, f: f64) -> Option<f64> {
    let fits = |x: f64| x == 0.0 || (M600..=P600).contains(&x.abs());
    if !fits(a) || !fits(b) || f < M100 {
        return None;
    }
    let (d, d1) = two_sum(b, -a);
    let (p, p1) = two_prod(d, f);
    let (s, s1) = two_sum(a, p);
    let (t, t1) = two_sum(s1, p1);
    if d1 == 0.0 && t1 == 0.0 {
        return if s + t == 0.0 { None } else { Some(s + t) };
    }
    let t = s1 + (p1 + d1 * f);
    let eps = M102 * (s.abs() + p.abs());
    let (lo, hi) = (s + (t - eps), s + (t + eps));
    if lo == hi && lo != 0.0 { Some(lo) } else { None }
}

const LIMBS: usize = 51;
const UNIT: i32 = 2148; // the accumulator counts units of 2^-2148

fn parts(x: f64) -> (u64, i32) {
    let b = x.to_bits();
    let (e, m) = (((b >> 52) & 0x7ff) as i32, b & ((1 << 52) - 1));
    if e == 0 { (m, -1074) } else { (m | 1 << 52, e - 1075) }
}

/// acc += m * 2^(e + UNIT); every caller keeps the sum below 2^(64 LIMBS).
fn add(acc: &mut [u64; LIMBS], m: u128, e: i32) {
    let at = (e + UNIT).max(0) as usize;
    let (limb, bit) = (at / 64, at % 64);
    let lo = m << bit;
    let hi = if bit == 0 { 0 } else { (m >> (128 - bit)) as u64 };
    let mut carry = false;
    for (i, slot) in acc.iter_mut().enumerate().skip(limb) {
        let w = match i - limb {
            0 => lo as u64,
            1 => (lo >> 64) as u64,
            2 => hi,
            _ if !carry => break,
            _ => 0,
        };
        let (v, c1) = slot.overflowing_add(w);
        let (v, c2) = v.overflowing_add(u64::from(carry));
        *slot = v;
        carry = c1 || c2;
    }
}

/// The same value in integers: a, b f and -a f are added up exactly and rounded once.
#[cold]
fn exact(a: f64, b: f64, f: f64) -> f64 {
    let mut side = [[0u64; LIMBS]; 2]; // sums of the positive and of the negative terms
    let ((ma, ea), (mb, eb), (mf, ef)) = (parts(a), parts(b), parts(f));
    let (na, nb) = (usize::from(a < 0.0), usize::from(b < 0.0));
    add(&mut side[na], u128::from(ma), ea);
    add(&mut side[nb], u128::from(mb) * u128::from(mf), eb + ef);
    add(&mut side[1 - na], u128::from(ma) * u128::from(mf), ea + ef);
    let [pos, neg] = side;
    let negative = pos.iter().rev().lt(neg.iter().rev());
    let (big, small) = if negative { (neg, pos) } else { (pos, neg) };
    let mut v = [0u64; LIMBS];
    let mut borrow = false;
    for i in 0..LIMBS {
        let (x, b1) = big[i].overflowing_sub(small[i]);
        let (x, b2) = x.overflowing_sub(u64::from(borrow));
        v[i] = x;
        borrow = b1 || b2;
    }
    let Some(top) = (0..LIMBS).rev().find(|&i| v[i] != 0) else { return 0.0 };
    let high = 64 * top + 63 - v[top].leading_zeros() as usize;
    let low = high.saturating_sub(52).max(1074); // the last bit kept; 2^-1074 at the smallest
    let (limb, bit) = (low / 64, low % 64);
    let mut m = v[limb] >> bit;
    if bit > 0 && limb + 1 < LIMBS {
        m |= v[limb + 1] << (64 - bit);
    }
    m &= (1 << 53) - 1;
    let half = v[(low - 1) / 64] >> ((low - 1) % 64) & 1 == 1;
    let rest = v[(low - 1) / 64] & ((1u64 << ((low - 1) % 64)) - 1) != 0 || v[..(low - 1) / 64].iter().any(|&x| x != 0);
    m += u64::from(half && (rest || m & 1 == 1));
    let bits = (((low - 1074) as u64) << 52) + m; // the hidden bit of m, or its carry, raises the exponent
    f64::from_bits(bits | u64::from(negative) << 63)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quick_agrees_with_exact() {
        let mut s = 7u64;
        let mut next = || {
            s = s.wrapping_add(0x9E37_79B9_7F4A_7C15);
            let z = (s ^ s >> 30).wrapping_mul(0xBF58_476D_1CE4_E5B9);
            let z = (z ^ z >> 27).wrapping_mul(0x94D0_49BB_1331_11EB);
            z ^ z >> 31
        };
        let mut used = 0;
        for i in 0..100_000 {
            let spread = [1, 4, 60, 1100][i % 4];
            let mut v = || {
                let r = next();
                let e = 1023 + (next() % (2 * spread) ) as i64 - spread as i64;
                let m = if i % 3 == 0 { r >> 12 & !((1 << 40) - 1) } else { r >> 12 };
                f64::from_bits((r & 1) << 63 | (e.clamp(0, 2046) as u64) << 52 | m)
            };
            let (x, y) = (v(), v());
            let (a, b) = if x < y { (x, y) } else { (y, x) };
            let f = match i % 5 { 0 => 0.25, 1 => 0.75, 2 => 0.1, _ => (next() >> 11) as f64 / (1u64 << 53) as f64 };
            if a == b || f == 0.0 { continue }
            let e = exact(a, b, f);
            assert!(a <= e && e <= b, "{a:e} {b:e} {f:e} {e:e}");
            if let Some(q) = quick(a, b, f) {
                used += 1;
                assert_eq!(q.to_bits(), e.to_bits(), "{a:e} {b:e} {f:e}");
            }
            assert_eq!(exact(a, b, 0.5).to_bits(), midpoint(a, b).to_bits(), "{a:e} {b:e}");
        }
        assert!(used > 50_000, "{used}");
    }
}
