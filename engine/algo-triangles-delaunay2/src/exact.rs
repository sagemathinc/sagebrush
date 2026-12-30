//! Exact integers of fixed size and the coordinate types.

/// A signed integer with a magnitude of at most `N` words. Callers bound the sizes (SPEC.md, section 4), so no
/// operation loses a word.
#[derive(Clone, Copy)]
pub(crate) struct Big<const N: usize> {
    neg: bool,
    len: usize,
    mag: [u64; N],
}

impl<const N: usize> Big<N> {
    pub(crate) const ZERO: Self = Big { neg: false, len: 0, mag: [0; N] };

    fn trim(mut self) -> Self {
        self.len = self.len.min(N);
        while self.len > 0 && self.mag[self.len - 1] == 0 {
            self.len -= 1;
        }
        if self.len == 0 {
            self.neg = false;
        }
        self
    }

    pub(crate) fn from_i128(v: i128) -> Self {
        let m = v.unsigned_abs();
        let mut r = Self::ZERO;
        r.neg = v < 0;
        r.mag[0] = m as u64;
        r.mag[1] = (m >> 64) as u64;
        r.len = 2;
        r.trim()
    }

    pub(crate) fn shl(&self, s: usize) -> Self {
        let (w, b) = (s / 64, s % 64);
        let mut r = Self::ZERO;
        r.neg = self.neg;
        for i in 0..self.len {
            let v = (self.mag[i] as u128) << b;
            if i + w < N {
                r.mag[i + w] |= v as u64;
            }
            if i + w + 1 < N {
                r.mag[i + w + 1] |= (v >> 64) as u64;
            }
        }
        r.len = (self.len + w + 1).min(N);
        r.trim()
    }

    pub(crate) fn sign(&self) -> i32 {
        match (self.len, self.neg) {
            (0, _) => 0,
            (_, true) => -1,
            _ => 1,
        }
    }

    pub(crate) fn bits(&self) -> usize {
        if self.len == 0 {
            0
        } else {
            64 * self.len - self.mag[self.len - 1].leading_zeros() as usize
        }
    }

    pub(crate) fn negated(mut self) -> Self {
        self.neg = self.len > 0 && !self.neg;
        self
    }

    pub(crate) fn abs(mut self) -> Self {
        self.neg = false;
        self
    }

    fn mag_less(&self, o: &Self) -> bool {
        if self.len != o.len {
            return self.len < o.len;
        }
        for i in (0..self.len).rev() {
            if self.mag[i] != o.mag[i] {
                return self.mag[i] < o.mag[i];
            }
        }
        false
    }

    pub(crate) fn add(&self, o: &Self) -> Self {
        let mut r = Self::ZERO;
        if self.neg == o.neg {
            let n = self.len.max(o.len);
            let mut c = 0u128;
            for i in 0..n {
                c += self.mag[i] as u128 + o.mag[i] as u128;
                r.mag[i] = c as u64;
                c >>= 64;
            }
            r.len = n;
            if c != 0 && n < N {
                r.mag[n] = c as u64;
                r.len = n + 1;
            }
            r.neg = self.neg;
        } else {
            let (a, b) = if self.mag_less(o) { (o, self) } else { (self, o) };
            let mut borrow = false;
            for i in 0..a.len {
                let (x, b1) = a.mag[i].overflowing_sub(b.mag[i]);
                let (x, b2) = x.overflowing_sub(borrow as u64);
                r.mag[i] = x;
                borrow = b1 | b2;
            }
            r.len = a.len;
            r.neg = a.neg;
        }
        r.trim()
    }

    pub(crate) fn sub(&self, o: &Self) -> Self {
        self.add(&o.negated())
    }

    pub(crate) fn mul(&self, o: &Self) -> Self {
        let mut r = Self::ZERO;
        for i in 0..self.len {
            let mut c = 0u128;
            for j in 0..o.len {
                if i + j < N {
                    c += self.mag[i] as u128 * o.mag[j] as u128 + r.mag[i + j] as u128;
                    r.mag[i + j] = c as u64;
                    c >>= 64;
                }
            }
            if i + o.len < N {
                r.mag[i + o.len] = c as u64;
            }
        }
        r.len = (self.len + o.len).min(N);
        r.neg = self.neg != o.neg;
        r.trim()
    }

    /// `self / d * 2^e` rounded once to the nearest `f64`, ties to even; `d > 0`.
    pub(crate) fn ratio_to_f64(&self, d: &Self, e: i64) -> f64 {
        let (bn, bd) = (self.bits(), d.bits());
        if bn == 0 || bd == 0 {
            return 0.0;
        }
        // Scale both so that d has exactly 64 l bits and n exactly 64 l + 62: the quotient is in (2^61, 2^63).
        let l = bd.div_ceil(64).max(bn.saturating_sub(62).div_ceil(64));
        let (sn, sd) = (64 * l + 62 - bn, 64 * l - bd);
        let (n, d) = (self.abs().shl(sn), d.abs().shl(sd));
        if l + 1 > N || n.len != l + 1 || d.len != l {
            return f64::NAN; // excluded by the size bounds
        }
        // Quotient estimate from the leading words: never too small, at most a few units too large.
        let top = ((n.mag[l] as u128) << 64) | n.mag[l - 1] as u128;
        let mut q = (top / d.mag[l - 1] as u128) as u64;
        let mut r = n.sub(&Self::from_i128(q as i128).mul(&d));
        while r.sign() < 0 {
            r = r.add(&d);
            q -= 1;
        }
        let q = (q << 1) | (r.sign() != 0) as u64;
        let v = round_scaled(q, e + sd as i64 - sn as i64 - 1);
        if self.neg {
            -v
        } else {
            v
        }
    }
}

/// An exact sum of products of coordinates with widely spread exponents. Positive and negative terms are kept
/// apart. A term touches only its own words and a carry, so sparse data is cheap.
pub(crate) struct Sum {
    part: [[u64; Sum::WORDS]; 2],
}

impl Sum {
    /// 8704 bits: products of 4 coordinates below 2^2098, times at most 2^7 for their number and factors.
    pub(crate) const WORDS: usize = 136;

    pub(crate) fn new() -> Self {
        Sum { part: [[0; Self::WORDS]; 2] }
    }

    /// Add `sign * 2^twice * product`, each factor `m * 2^shift`; at most 4 factors.
    pub(crate) fn term<const K: usize>(&mut self, negative: bool, twice: usize, f: [(i64, usize); K]) {
        let mut neg = negative;
        let mut shift = twice;
        let mut w = [1u64, 0, 0, 0, 0];
        for (m, s) in f {
            if m == 0 {
                return;
            }
            neg ^= m < 0;
            shift += s;
            let mut c = 0u128;
            for x in &mut w {
                c += *x as u128 * m.unsigned_abs() as u128;
                *x = c as u64;
                c >>= 64;
            }
        }
        let (at, b) = (shift / 64, shift % 64);
        let (mut low, mut c) = (0u64, false);
        for (i, r) in self.part[neg as usize].iter_mut().enumerate().skip(at) {
            let add = match w.get(i - at) {
                Some(&x) => {
                    let v = (x as u128) << b;
                    let a = v as u64 | low;
                    low = (v >> 64) as u64;
                    a
                }
                None if !c => break,
                None => 0,
            };
            let (x, c1) = r.overflowing_add(add);
            let (x, c2) = x.overflowing_add(c as u64);
            *r = x;
            c = c1 | c2;
        }
    }

    pub(crate) fn sign(&self) -> i32 {
        let [p, n] = &self.part;
        p.iter().rev().cmp(n.iter().rev()) as i32
    }

    pub(crate) fn value(&self) -> Big<{ Sum::WORDS }> {
        let [p, n] = self.part.map(|mag| Big { neg: false, len: Self::WORDS, mag }.trim());
        p.sub(&n)
    }
}

/// `q * 2^x` rounded to nearest even. The lowest bit of `q` may be a sticky bit: `q >= 2^61`, so it is always far
/// below the rounding position.
fn round_scaled(q: u64, x: i64) -> f64 {
    let bits = 64 - q.leading_zeros() as i64;
    let t = (x + bits - 53).max(-1074); // exponent of the last place of the result
    let s = t - x;
    if s > 64 {
        return 0.0; // below half of the smallest subnormal
    }
    if t > 971 {
        return f64::INFINITY;
    }
    let s = s.max(0) as u32;
    let q = q as u128;
    let (mut m, rest) = (q >> s, q & ((1u128 << s) - 1));
    let half = (1u128 << s) >> 1;
    if s > 0 && (rest > half || (rest == half && m & 1 == 1)) {
        m += 1;
    }
    m as f64 * pow2(t)
}

/// `2^t` for `-1074 <= t <= 1023` (clamped outside).
pub(crate) fn pow2(t: i64) -> f64 {
    let t = t.clamp(-1074, 1023);
    if t >= -1022 {
        f64::from_bits(((t + 1023) as u64) << 52)
    } else {
        f64::from_bits(1u64 << (t + 1074))
    }
}

/// A coordinate `m * 2^e`, `m` odd or 0.
#[derive(Clone, Copy)]
pub struct Parts {
    pub m: i64,
    pub e: i32,
}

fn parts(m: i64, e: i32) -> Parts {
    if m == 0 {
        Parts { m: 0, e: 0 }
    } else {
        let z = m.trailing_zeros();
        Parts { m: m >> z, e: e + z as i32 }
    }
}

mod sealed {
    pub trait Sealed: Copy {
        fn parts(self) -> super::Parts;
        /// `self - b`, rounded once.
        fn diff(self, b: Self) -> f64;
        fn finite(self) -> bool;
        /// 0 or of moderate size: no predicate can under- or overflow (SPEC.md, section 4).
        fn moderate(self) -> bool;
        fn order(self, b: Self) -> std::cmp::Ordering;
        const ORIGIN: Self;
    }
}
pub(crate) use sealed::Sealed;

/// The coordinate types: `f64` and `i64`. Sealed.
pub trait Coord: Sealed + PartialOrd + std::fmt::Debug + Send + Sync + 'static {}
impl Coord for f64 {}
impl Coord for i64 {}

impl Sealed for f64 {
    fn parts(self) -> Parts {
        let b = self.to_bits();
        let ex = ((b >> 52) & 0x7ff) as i32;
        let f = (b & ((1 << 52) - 1)) as i64;
        let (m, e) = if ex == 0 { (f, -1074) } else { (f | 1 << 52, ex - 1075) };
        parts(if self < 0.0 { -m } else { m }, e)
    }
    #[inline(always)]
    fn diff(self, b: f64) -> f64 {
        self - b
    }
    fn finite(self) -> bool {
        self.is_finite()
    }
    #[inline(always)]
    fn moderate(self) -> bool {
        let a = self.abs();
        // 2^-150 and 2^150
        a == 0.0 || (a >= f64::from_bits(873 << 52) && a <= f64::from_bits(1173 << 52))
    }
    #[inline(always)]
    fn order(self, b: f64) -> std::cmp::Ordering {
        // finite values only; -0.0 equals 0.0
        self.partial_cmp(&b).unwrap_or(std::cmp::Ordering::Equal)
    }
    const ORIGIN: f64 = 0.0;
}

impl Sealed for i64 {
    fn parts(self) -> Parts {
        parts(self, 0)
    }
    #[inline(always)]
    fn diff(self, b: i64) -> f64 {
        match self.checked_sub(b) {
            Some(d) => d as f64,
            None => (self as i128 - b as i128) as f64,
        }
    }
    fn finite(self) -> bool {
        true
    }
    #[inline(always)]
    fn moderate(self) -> bool {
        true
    }
    #[inline(always)]
    fn order(self, b: i64) -> std::cmp::Ordering {
        self.cmp(&b)
    }
    const ORIGIN: i64 = 0;
}

/// Coordinates as integers times `2^e`.
pub(crate) enum Aligned<const K: usize> {
    /// Absolute values below `2^126`.
    Small([i128; K], i64),
    /// `(m, shift)` with `m * 2^shift` below `2^2098`.
    Wide([(i64, usize); K], i64),
}

pub(crate) fn align<C: Coord, const K: usize>(v: [C; K]) -> Aligned<K> {
    let p = v.map(|c| c.parts());
    let e = p.iter().filter(|p| p.m != 0).map(|p| p.e).min().unwrap_or(0);
    let shift = |p: &Parts| if p.m == 0 { 0 } else { (p.e - e) as usize };
    let bits = p.iter().map(|p| shift(p) + 64 - p.m.unsigned_abs().leading_zeros() as usize).max().unwrap_or(0);
    if bits <= 126 {
        // p.m = 0 has shift 0
        Aligned::Small(p.map(|p| (p.m as i128) << shift(&p)), e as i64)
    } else {
        Aligned::Wide(p.map(|p| (p.m, shift(&p))), e as i64)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn big_against_i128() {
        let vals = [0i128, 1, -1, 7, -3, 1 << 62, -(1 << 63), (1 << 63) + 5, (1 << 61) - 1];
        for &a in &vals {
            for &b in &vals {
                let (x, y) = (Big::<4>::from_i128(a), Big::<4>::from_i128(b));
                for (r, w) in [(x.add(&y), a + b), (x.sub(&y), a - b)] {
                    assert_eq!(r.sub(&Big::from_i128(w)).sign(), 0);
                    assert_eq!(r.sign(), w.signum() as i32);
                }
                let r = x.mul(&y);
                // compare modulo sign with the product computed by halves
                if a.abs() < 1 << 63 && b.abs() < 1 << 63 {
                    assert_eq!(r.sub(&Big::from_i128(a * b)).sign(), 0);
                }
            }
        }
    }

    #[test]
    fn sums() {
        // carries and borrows through the whole length, against products of `Big`
        let big = |(m, s): (i64, usize)| Big::<136>::from_i128(m as i128).shl(s);
        let f = [(i64::MIN, 2034), (-1, 0), ((1 << 53) - 1, 2045), (3, 700), (i64::MAX, 63), (-(1 << 52) - 1, 1000), (1, 1)];
        let mut sum = Sum::new();
        let mut want = Big::<136>::ZERO;
        for (i, &a) in f.iter().enumerate() {
            for (j, &b) in f.iter().enumerate() {
                let (c, d) = (f[(i + 2 * j) % 7], f[(3 * i + j) % 7]);
                sum.term((i + j) % 3 == 0, j % 2, [a, b, c, d]);
                let t = big(a).mul(&big(b)).mul(&big(c)).mul(&big(d)).shl(j % 2);
                want = want.add(&if (i + j) % 3 == 0 { t.negated() } else { t });
                assert_eq!(sum.value().sub(&want).sign(), 0);
                assert_eq!(sum.sign(), want.sign());
            }
        }
        let mut sum = Sum::new();
        sum.term(false, 0, [(1, 8000)]);
        sum.term(false, 0, [(-1, 0)]);
        assert_eq!((sum.sign(), sum.value().bits()), (1, 8000));
        sum.term(true, 0, [(1, 8000)]);
        assert_eq!((sum.sign(), sum.value().bits()), (-1, 1));
        sum.term(false, 0, [(1, 0)]);
        assert_eq!((sum.sign(), sum.value().bits()), (0, 0));
    }

    #[test]
    fn rounding() {
        let f = |n: i128, d: i128, e: i64| Big::<8>::from_i128(n).ratio_to_f64(&Big::from_i128(d), e);
        for n in -40i128..40 {
            for d in 1i128..40 {
                assert_eq!(f(n, d, 0), n as f64 / d as f64);
            }
        }
        assert_eq!(f(1, 1, -1074), 5e-324);
        assert_eq!(f(1, 1, -1075), 0.0); // tie to even
        assert_eq!(f(3, 1, -1075), 1e-323);
        assert_eq!(f((1 << 60) + 1, 1 << 60, -1075), 5e-324);
        assert_eq!(f((1 << 53) + 1, 1, 0), 9007199254740992.0);
        assert_eq!(f((1 << 53) + 3, 1, 0), 9007199254740996.0);
        // 2^53 + 1 + 2^-70: only the remainder shows that it is above the tie
        assert_eq!(f((((1 << 53) + 1) << 70) + 1, 1 << 70, 0), 9007199254740994.0);
        assert_eq!(f((1 << 54) - 1, 2, 971), f64::INFINITY);
        assert_eq!(f((1 << 53) - 1, 1, 971), f64::MAX);
        assert_eq!(f(((1 << 54) - 1) * 4 - 1, 8, 971), f64::MAX);
        assert_eq!(f(-1, 1, 1024), f64::NEG_INFINITY);
        assert_eq!(f(1, 1, -5000), 0.0);
    }

    /// The range in which the plain filters are proved: 0 and [2^-150, 2^150].
    #[test]
    fn moderate_range() {
        let (lo, hi) = (pow2(-150), pow2(150));
        for (x, want) in [(0.0, true), (lo, true), (hi, true), (lo * (1.0 - f64::EPSILON), false), (hi * (1.0 + f64::EPSILON), false)] {
            assert_eq!((x.moderate(), (-x).moderate()), (want, want));
        }
        assert!(i64::MIN.moderate() && i64::MAX.moderate());
    }

    #[test]
    fn aligned_sizes() {
        assert!(matches!(align([pow2(125), 1.0, 0.0]), Aligned::Small([v, 1, 0], 0) if v == 1 << 125));
        assert!(matches!(align([pow2(126), -3.0, 0.0]), Aligned::Wide([(1, 126), (-3, 0), (0, 0)], 0)));
        assert!(matches!(align([0.75, f64::MIN_POSITIVE]), Aligned::Wide([(3, 1020), (1, 0)], -1022)));
        assert!(matches!(align([5e-324, 1.5e-323]), Aligned::Small([1, 3], -1074)));
        assert!(matches!(align([i64::MIN, 12]), Aligned::Small([v, 3], 2) if v == -(1 << 61)));
    }
}
