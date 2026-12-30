//! Arithmetic: 256-bit sums of products, double-word numbers with an error radius, exact roundings.

use sagebrush_bigint::BigInt;

pub(crate) const U: f64 = 1.1102230246251565e-16; // 2^-53

/// 2^k for -1074 <= k <= 1023, else 0 or infinity.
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

/// x 2^k with one rounding (to nearest even; only a subnormal result is rounded at all).
pub(crate) fn ldexp(mut x: f64, mut k: i64) -> f64 {
    if x == 0.0 || !x.is_finite() {
        return x;
    }
    let (m, e) = split(x);
    // |x| = m 2^e with 2^52 <= m < 2^53 after normalising
    let up = m.leading_zeros() as i64 - 11;
    let s = if x < 0.0 { -1.0 } else { 1.0 };
    x = s * ((m << up) as f64);
    k = k.saturating_add(e - up);
    if k > 1023 {
        return s * f64::INFINITY;
    }
    if k >= -1022 {
        return x * pow2(k);
    }
    if k < -1200 {
        return 0.0 * s;
    }
    // x 2^-1000 is exact (x >= 2^52), the last product rounds once
    (x * pow2(-1000)) * pow2(k + 1000)
}

/// |x| = m 2^e, m an integer below 2^53 (x finite).
pub(crate) fn split(x: f64) -> (u64, i64) {
    let b = x.to_bits();
    let e = ((b >> 52) & 0x7ff) as i64;
    let m = b & ((1u64 << 52) - 1);
    if e == 0 {
        (m, -1074)
    } else {
        (m | (1u64 << 52), e - 1075)
    }
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct I256 {
    hi: i128,
    lo: u128,
}

impl I256 {
    pub(crate) const ZERO: I256 = I256 { hi: 0, lo: 0 };

    pub(crate) fn mul(a: i128, b: i128) -> I256 {
        let neg = (a < 0) != (b < 0);
        let (a, b) = (a.unsigned_abs(), b.unsigned_abs());
        const M: u128 = u64::MAX as u128;
        let (a1, a0, b1, b0) = (a >> 64, a & M, b >> 64, b & M);
        let ll = a0 * b0;
        let lh = a0 * b1;
        let hl = a1 * b0;
        let hh = a1 * b1;
        let mid = (ll >> 64) + (lh & M) + (hl & M);
        let lo = (ll & M) | (mid << 64);
        let hi = hh + (lh >> 64) + (hl >> 64) + (mid >> 64);
        // |a|, |b| <= 2^127, so hi <= 2^126
        let r = I256 { hi: hi as i128, lo };
        if neg {
            r.neg()
        } else {
            r
        }
    }

    fn neg(self) -> I256 {
        let (lo, c) = (!self.lo).overflowing_add(1);
        I256 { hi: (!self.hi).wrapping_add(c as i128), lo }
    }

    pub(crate) fn add(self, o: I256) -> I256 {
        let (lo, c) = self.lo.overflowing_add(o.lo);
        I256 { hi: self.hi.wrapping_add(o.hi).wrapping_add(c as i128), lo }
    }

    pub(crate) fn sign(self) -> i32 {
        if self.hi < 0 {
            -1
        } else if self.hi == 0 && self.lo == 0 {
            0
        } else {
            1
        }
    }
}

pub(crate) fn sgn_big(x: &BigInt) -> i32 {
    use sagebrush_bigint::Sign;
    match x.sign() {
        Sign::Minus => -1,
        Sign::NoSign => 0,
        Sign::Plus => 1,
    }
}

pub(crate) fn abs_big(x: &BigInt) -> BigInt {
    if sgn_big(x) < 0 {
        -x.clone()
    } else {
        x.clone()
    }
}

/// The f64 nearest to n/d 2^e (ties to even), infinity above the range; d != 0.
pub(crate) fn round_ratio(n: &BigInt, d: &BigInt, e: i64) -> f64 {
    let s = sgn_big(n) * sgn_big(d);
    if s == 0 {
        return 0.0;
    }
    let (n, d) = (abs_big(n), abs_big(d));
    // a quotient q of 55 or 56 bits: n/d = q 2^-sh (plus a remainder)
    let sh = 55 + d.bits() as i64 - n.bits() as i64;
    let (nn, dd) = if sh >= 0 { (n << sh as usize, d) } else { (n, d << (-sh) as usize) };
    let q = &nn / &dd;
    let exact = sgn_big(&(&nn - &(&q * &dd))) == 0;
    let digits = q.to_u64_digits().1;
    let q = digits.first().copied().unwrap_or(0);
    let sign = if s < 0 { -1.0 } else { 1.0 };
    let exp = e.saturating_sub(sh); // the value is (q + rest) 2^exp
    let top = 64 - q.leading_zeros() as i64 + exp; // value < 2^top
    if top > 1024 {
        return sign * f64::INFINITY;
    }
    // the last bit kept has weight 2^lsb
    let lsb = (top - 53).max(-1074);
    let drop = lsb - exp;
    if drop > 60 {
        return 0.0;
    }
    // q has at least 55 bits, so drop >= 2
    let drop = drop as u32;
    let mut m = q >> drop;
    let rest = q & ((1u64 << drop) - 1);
    let half = 1u64 << (drop - 1);
    if rest > half || (rest == half && (!exact || m & 1 == 1)) {
        m += 1;
    }
    let r = m as f64;
    // m <= 2^53 and lsb >= -1074: exact, or infinity
    let v = if lsb > 900 { r * pow2(900) * pow2(lsb - 900) } else { r * pow2(lsb) };
    sign * v + 0.0 // no negative zero
}

// ---- double-word numbers (Joldes, Muller, Popescu 2017)

#[inline]
fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let a1 = s - b;
    let b1 = s - a1;
    (s, (a - a1) + (b - b1))
}

#[inline]
fn fast_two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    (s, b - (s - a))
}

/// Dekker's product: a b = p + e when nothing over- or underflows.
#[inline]
fn two_prod(a: f64, b: f64) -> (f64, f64) {
    const S: f64 = 134217729.0;
    let p = a * b;
    let (ca, cb) = (S * a, S * b);
    let ah = ca - (ca - a);
    let bh = cb - (cb - b);
    let (al, bl) = (a - ah, b - bh);
    (p, ((ah * bh - p) + ah * bl + al * bh) + al * bl)
}

/// A real number within `e` of h + l.  A NaN or infinite `e` means "unknown".
#[derive(Clone, Copy, Debug)]
pub(crate) struct Ball {
    pub h: f64,
    pub l: f64,
    pub e: f64,
}

/// 2^-102 = 16 u^2, above the bounds 3u^2 (sum), 7u^2 (product) and 15u^2 + 56u^3 (quotient) of the paper.
const REL: f64 = 1.9721522630525295e-31;
const UP: f64 = 1.0 + 1e-14;
const TINY: f64 = 1e-300;
const TINYDIV: f64 = 1e-180;

impl Ball {
    pub(crate) const ZERO: Ball = Ball { h: 0.0, l: 0.0, e: 0.0 };

    /// a - b exactly.
    #[inline]
    pub(crate) fn diff(a: f64, b: f64) -> Ball {
        let (h, l) = two_sum(a, -b);
        Ball { h, l, e: 0.0 }
    }

    #[inline]
    pub(crate) fn neg(self) -> Ball {
        Ball { h: -self.h, l: -self.l, e: self.e }
    }

    #[inline]
    pub(crate) fn add(self, o: Ball) -> Ball {
        let (sh, sl) = two_sum(self.h, o.h);
        let (th, tl) = two_sum(self.l, o.l);
        let (vh, vl) = fast_two_sum(sh, sl + th);
        let (h, l) = fast_two_sum(vh, tl + vl);
        Ball { h, l, e: (self.e + o.e + h.abs() * REL) * UP + TINY }
    }

    #[inline]
    pub(crate) fn sub(self, o: Ball) -> Ball {
        self.add(o.neg())
    }

    #[inline]
    pub(crate) fn mul(self, o: Ball) -> Ball {
        let (ch, c1) = two_prod(self.h, o.h);
        let c2 = self.h * o.l + self.l * o.h;
        let (h, l) = fast_two_sum(ch, c1 + c2);
        let e = (self.h.abs() * o.e + o.h.abs() * self.e + self.e * o.e + h.abs() * REL) * UP + TINY;
        Ball { h, l, e }
    }

    /// Times a power of two.
    #[inline]
    pub(crate) fn scale(self, s: f64) -> Ball {
        Ball { h: self.h * s, l: self.l * s, e: self.e * s * UP + TINY }
    }

    #[inline]
    pub(crate) fn div(self, o: Ball) -> Ball {
        let a = o.h.abs();
        if !(a > 1e-140 && a < 1e140 && self.h.abs() < 1e200 && o.e < a * 0.25) {
            return Ball { h: 0.0, l: 0.0, e: f64::INFINITY };
        }
        let th = self.h / o.h;
        // (yh, yl) th by Algorithm 7
        let (ch, c1) = two_prod(o.h, th);
        let c2 = o.l * th;
        let (t1, t2) = fast_two_sum(ch, c2);
        let (rh, rl) = fast_two_sum(t1, t2 + c1);
        let d = (self.h - rh) + (self.l - rl);
        let (h, l) = fast_two_sum(th, d / o.h);
        let e = (self.e + h.abs() * o.e * UP) / (a - o.e * UP - a * 1e-15) * UP * UP + h.abs() * REL + TINYDIV;
        Ball { h, l, e: e * UP }
    }

    /// The nearest f64 of the number itself, if the radius decides it and it isn't tiny.
    #[inline]
    pub(crate) fn round(self) -> Option<f64> {
        if !(self.h.abs() > 1e-250 && self.h.abs() < 1e250) {
            return None;
        }
        let e = self.e * UP + self.l.abs() * 4.0 * U;
        let (a, b) = (self.h + (self.l - e), self.h + (self.l + e));
        if a == b {
            Some(a)
        } else {
            None
        }
    }

    /// Is the radius at most `r`?  (false for NaN)
    #[inline]
    pub(crate) fn within(self, r: f64) -> bool {
        self.e <= r && self.h.is_finite()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sagebrush_bigint::BigRational;

    struct Rng(u64);
    impl Rng {
        fn next(&mut self) -> u64 {
            self.0 = self.0.wrapping_mul(5u64.pow(27)).wrapping_add(1);
            let x = self.0;
            (x ^ (x >> 31)).wrapping_mul(3u64.pow(40)) ^ (x >> 17)
        }
        /// sign, random bits, exponent within +-r
        fn float(&mut self, r: i64) -> f64 {
            let m = 1.0 + (self.next() >> 12) as f64 * pow2(-52);
            let m = if self.next() % 4 == 0 { 1.0 + (self.next() % 4) as f64 * 2.0 * U } else { m };
            let e = (self.next() % (2 * r as u64 + 1)) as i64 - r;
            if self.next() & 1 == 0 { ldexp(m, e) } else { -ldexp(m, e) }
        }
    }

    fn rat(x: f64) -> BigRational {
        let (m, e) = split(x);
        let m = BigInt::from(if x < 0.0 { -(m as i64) } else { m as i64 });
        let one = BigInt::from(1);
        if e >= 0 { BigRational::new(m << e as usize, one) } else { BigRational::new(m, one << (-e) as usize) }
    }

    fn holds(b: Ball, x: &BigRational) -> bool {
        assert!(b.e.is_finite());
        let d = rat(b.h) + rat(b.l) - x;
        let e = rat(b.e);
        d <= e && -d <= e
    }

    #[test]
    fn constants() {
        assert_eq!(U, pow2(-53));
        assert_eq!(REL, pow2(-102));
    }

    #[test]
    fn balls_contain_the_exact_values() {
        let mut r = Rng(1);
        let mut tight = 0;
        for _ in 0..200_000 / 4 {
            let mut num = || {
                let (a, b) = (r.float(30), r.float(30));
                let b = Ball::diff(a, b * pow2(-(r.next() as i64 & 63)));
                let e = if r.next() & 1 == 0 { 0.0 } else { b.h.abs() * pow2(-80) };
                // the true number: somewhere in the ball
                let t = rat(b.h) + rat(b.l) + rat(e) * BigRational::new(BigInt::from(r.next() as i64 >> 2), BigInt::from(1i64 << 62));
                (Ball { e, ..b }, t)
            };
            let ((a, x), (b, y)) = (num(), num());
            assert!(holds(a.add(b), &(&x + &y)));
            assert!(holds(a.sub(b), &(&x - &y)));
            assert!(holds(a.mul(b), &(&x * &y)));
            assert!(holds(a.scale(4.0), &(&x * BigInt::from(4))));
            if b.h != 0.0 {
                let q = a.div(b);
                assert!(holds(q, &(&x / &y)));
                if let Some(v) = q.round() {
                    tight += 1;
                    let z = &x / &y;
                    assert_eq!(v.to_bits(), round_ratio(z.numer(), z.denom(), 0).to_bits());
                }
            }
        }
        assert!(tight > 40_000, "{tight}");
    }

    #[test]
    fn unknown_results_never_decide() {
        let inf = Ball { h: 1.0, l: 0.0, e: f64::INFINITY };
        let zero = Ball::ZERO;
        assert!(inf.div(zero).round().is_none() && inf.mul(inf).round().is_none());
        let big = Ball { h: 1e200, l: 0.0, e: 0.0 };
        let sq = big.mul(big);
        assert!(sq.round().is_none() && !sq.within(1e300) && !sq.sub(sq).within(1e300));
    }

    #[test]
    fn exact_rounding() {
        let mut r = Rng(2);
        let one = BigInt::from(1);
        for _ in 0..50_000 {
            let (a, b) = (r.float(40), r.float(40));
            let q = rat(a) / rat(b);
            assert_eq!(round_ratio(q.numer(), q.denom(), 0), a / b);
            // a product with an exponent, down to the subnormal numbers: one IEEE rounding
            let k = -(r.next() as i64 & 1023) - 60;
            let p = rat(a);
            assert_eq!(round_ratio(p.numer(), p.denom(), k), if k >= -960 { a * pow2(k) } else { a * pow2(-60) * pow2(k + 60) });
            assert_eq!(ldexp(a, k), a * pow2(-60) * pow2(k + 60));
            assert_eq!(ldexp(ldexp(a, 900), -900), a);
        }
        let big = |k: usize| &one << k;
        assert_eq!(round_ratio(&big(1024), &one, 0), f64::INFINITY);
        assert_eq!(round_ratio(&(big(1024) - big(970)), &one, 0), f64::INFINITY);
        assert_eq!(round_ratio(&(big(1024) - big(970) - &one), &one, 0), f64::MAX);
        assert_eq!(round_ratio(&one, &big(1074), 0), 5e-324);
        assert_eq!(round_ratio(&one, &big(1075), 0), 0.0);
        assert_eq!(round_ratio(&BigInt::from(3), &big(1076), 0), 5e-324);
        assert_eq!(round_ratio(&one, &one, -5000), 0.0);
        assert_eq!(round_ratio(&-one.clone(), &one, 5000), f64::NEG_INFINITY);
        assert_eq!(ldexp(f64::MAX, 1), f64::INFINITY);
        assert_eq!(ldexp(5e-324, 1074), 1.0);
        assert_eq!(ldexp(1.0, i64::MIN), 0.0);
    }

    #[test]
    fn sums_of_256_bits() {
        let mut r = Rng(3);
        let mut wide = |bits: u32| {
            let v = ((r.next() as u128) << 64 | r.next() as u128) >> (128 - bits + (r.next() % 3 * 30) as u32);
            if r.next() & 1 == 0 { v as i128 } else { -(v as i128) }
        };
        for _ in 0..50_000 {
            let v: Vec<i128> = (0..4).map(|_| wide(125)).collect();
            let s = I256::mul(v[0], v[1]).add(I256::mul(v[2], v[3])).sign();
            let b = |i: usize| BigInt::from(v[i]);
            assert_eq!(s, sgn_big(&(b(0) * b(1) + b(2) * b(3))));
            assert_eq!(I256::mul(v[0], v[1]).add(I256::mul(-v[0], v[1])).sign(), 0);
        }
    }
}
