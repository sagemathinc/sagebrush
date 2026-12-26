//! Exact sums: every number is an integer times one common power of two.
use std::cmp::Ordering;

/// One matrix entry, weight or coordinate.
pub(crate) trait Entry: Copy {
    fn finite(self) -> bool;
    fn negative(self) -> bool;
    /// For values >= 0: an integer with the same order. Never u64::MAX.
    fn key(self) -> u64;
    /// (m, e) with value m * 2^e, for the value that has this key.
    fn parts(key: u64) -> (u64, i32);
    fn value(key: u64) -> f64;
    /// a - b for keys a >= b, rounded.
    fn difference(a: u64, b: u64) -> f64;
    fn magnitude(self) -> (u64, i32);
}

impl Entry for f64 {
    fn finite(self) -> bool {
        self.is_finite()
    }
    fn negative(self) -> bool {
        self < 0.0
    }
    #[inline(always)]
    fn key(self) -> u64 {
        self.to_bits() & (u64::MAX >> 1)
    }
    #[inline(always)]
    fn parts(key: u64) -> (u64, i32) {
        let f = key & ((1 << 52) - 1);
        match (key >> 52) as i32 {
            0 => (f, -1074),
            e => (f | 1 << 52, e - 1075),
        }
    }
    fn value(key: u64) -> f64 {
        f64::from_bits(key)
    }
    fn difference(a: u64, b: u64) -> f64 {
        f64::from_bits(a) - f64::from_bits(b)
    }
    fn magnitude(self) -> (u64, i32) {
        Self::parts(self.key())
    }
}

impl Entry for i64 {
    fn finite(self) -> bool {
        true
    }
    fn negative(self) -> bool {
        self < 0
    }
    #[inline(always)]
    fn key(self) -> u64 {
        self as u64
    }
    #[inline(always)]
    fn parts(key: u64) -> (u64, i32) {
        (key, 0)
    }
    fn value(key: u64) -> f64 {
        key as f64
    }
    fn difference(a: u64, b: u64) -> f64 {
        (a - b) as f64
    }
    fn magnitude(self) -> (u64, i32) {
        (self.unsigned_abs(), 0)
    }
}

/// The powers of two that a set of values needs: all are multiples of 2^low and below 2^high.
#[derive(Clone, Copy)]
pub(crate) struct Span {
    pub low: i32,
    pub high: i32,
}

impl Span {
    pub const EMPTY: Span = Span { low: i32::MAX, high: i32::MIN };
    pub fn add(&mut self, (m, e): (u64, i32)) {
        if m != 0 {
            self.low = self.low.min(e + m.trailing_zeros() as i32);
            self.high = self.high.max(e + 64 - m.leading_zeros() as i32);
        }
    }
    /// (low, number of bits); (0, 1) if there were only zeros.
    pub fn get(self) -> (i32, u32) {
        if self.low > self.high {
            (0, 1)
        } else {
            (self.low, (self.high - self.low) as u32)
        }
    }
}

/// A signed integer that is wide enough for the problem it was chosen for.
pub(crate) trait Sum: Copy + Ord {
    const ZERO: Self;
    /// Work of one addition, for the cancel clock.
    const COST: usize;
    fn plus(self, o: Self) -> Self;
    fn minus(self, o: Self) -> Self;
    fn times(self, o: Self) -> Self;
    /// m * 2^shift
    fn put(m: u128, shift: u32) -> Self;
    /// The value times 2^base, rounded to nearest, ties to even. For values >= 0.
    fn round(self, base: i32) -> f64;
    /// The value times 2^base if it is an integer that fits. For values >= 0.
    fn int(self, base: i32) -> Option<i128>;
}

impl Sum for i128 {
    const ZERO: Self = 0;
    const COST: usize = 1;
    #[inline(always)]
    fn plus(self, o: Self) -> Self {
        self.wrapping_add(o)
    }
    #[inline(always)]
    fn minus(self, o: Self) -> Self {
        self.wrapping_sub(o)
    }
    fn times(self, o: Self) -> Self {
        self.wrapping_mul(o)
    }
    #[inline(always)]
    fn put(m: u128, shift: u32) -> Self {
        m.wrapping_shl(shift) as i128
    }
    fn round(self, base: i32) -> f64 {
        round(&[self as u64, (self >> 64) as u64], base)
    }
    fn int(self, base: i32) -> Option<i128> {
        let s = u32::try_from(base).ok()?;
        if self == 0 {
            return Some(0);
        }
        (s < self.leading_zeros()).then(|| self << s)
    }
}

/// Two's complement, least significant limb first.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) struct Wide<const L: usize>([u64; L]);

impl<const L: usize> Ord for Wide<L> {
    fn cmp(&self, o: &Self) -> Ordering {
        let top = |x: &Self| x.0[L - 1] as i64;
        top(self).cmp(&top(o)).then_with(|| self.0.iter().rev().cmp(o.0.iter().rev()))
    }
}
impl<const L: usize> PartialOrd for Wide<L> {
    fn partial_cmp(&self, o: &Self) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}

impl<const L: usize> Sum for Wide<L> {
    const ZERO: Self = Wide([0; L]);
    const COST: usize = L;
    fn plus(mut self, o: Self) -> Self {
        let mut c = false;
        for (a, b) in self.0.iter_mut().zip(&o.0) {
            let (s, c1) = a.overflowing_add(*b);
            let (s, c2) = s.overflowing_add(c as u64);
            *a = s;
            c = c1 | c2;
        }
        self
    }
    fn minus(mut self, o: Self) -> Self {
        let mut c = false;
        for (a, b) in self.0.iter_mut().zip(&o.0) {
            let (s, c1) = a.overflowing_sub(*b);
            let (s, c2) = s.overflowing_sub(c as u64);
            *a = s;
            c = c1 | c2;
        }
        self
    }
    fn times(self, o: Self) -> Self {
        let mut r = [0u64; L];
        for (i, &a) in self.0.iter().enumerate() {
            if a == 0 {
                continue;
            }
            let mut c = 0u128;
            for (x, &b) in r[i..].iter_mut().zip(&o.0) {
                c += a as u128 * b as u128 + *x as u128;
                *x = c as u64;
                c >>= 64;
            }
        }
        Wide(r)
    }
    fn put(m: u128, shift: u32) -> Self {
        let mut r = [0u64; L];
        let (q, s) = ((shift / 64) as usize, shift % 64);
        let (lo, hi) = (m as u64, (m >> 64) as u64);
        let three = if s == 0 { [lo, hi, 0] } else { [lo << s, hi << s | lo >> (64 - s), hi >> (64 - s)] };
        for (x, v) in r.iter_mut().skip(q).zip(three) {
            *x = v;
        }
        Wide(r)
    }
    fn round(self, base: i32) -> f64 {
        round(&self.0, base)
    }
    fn int(self, base: i32) -> Option<i128> {
        if self.0[2..].iter().any(|&x| x != 0) || self.0[1] >> 63 != 0 {
            return None;
        }
        ((self.0[1] as i128) << 64 | self.0[0] as i128).int(base)
    }
}

/// The nonnegative integer x times 2^base, rounded to nearest, ties to even; infinity above the range.
fn round(x: &[u64], base: i32) -> f64 {
    let Some(i) = x.iter().rposition(|&v| v != 0) else { return 0.0 };
    let top = 64 * i as i32 + 63 - x[i].leading_zeros() as i32;
    let bit = |p: i32| p >= 0 && x.get(p as usize / 64).is_some_and(|v| v >> (p % 64) & 1 == 1);
    // q: the lowest bit that is kept
    let q = (top - 52).max(-1074 - base).max(0);
    let mut m = 0u64;
    for p in (q..=top).rev() {
        m = m << 1 | bit(p) as u64;
    }
    let mut e = base + q;
    if bit(q - 1) && (m & 1 == 1 || (0..q - 1).any(bit)) {
        m += 1;
    }
    if m == 1 << 53 {
        m >>= 1;
        e += 1;
    }
    while m != 0 && m < 1 << 52 && e > -1074 {
        m <<= 1;
        e -= 1;
    }
    if m < 1 << 52 {
        return f64::from_bits(m);
    }
    if e > 971 {
        return f64::INFINITY;
    }
    f64::from_bits(((e + 1075) as u64) << 52 | (m & ((1 << 52) - 1)))
}

/// Limbs needed for sums over n terms of `bits` bits: 2, 6 or 68. One bit for the sign, two for sums and differences of totals.
pub(crate) fn limbs(bits: u32, n: usize) -> usize {
    match bits + (usize::BITS - n.leading_zeros()) + 3 {
        0..=128 => 2,
        129..=384 => 6,
        _ => 68,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn widths_agree() {
        let mut s = 7u64;
        let mut next = || {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            s >> 8
        };
        for _ in 0..20000 {
            let (a, b, sh, base) = (next() >> (next() % 56), next() >> (next() % 56), (next() % 60) as u32, (next() % 2400) as i32 - 1300);
            let f = |x: u64, y: u64| {
                let i = i128::put(x as u128, sh).minus(i128::put(y as u128, 3));
                let w = Wide::<6>::put(x as u128, sh).minus(Wide::put(y as u128, 3));
                (i, w)
            };
            let ((i, w), (j, v)) = (f(a, b), f(b, a));
            assert_eq!(i.cmp(&j), w.cmp(&v));
            if i >= 0 {
                assert_eq!(i.round(base).to_bits(), w.round(base).to_bits());
                assert_eq!(i.int(base), w.int(base));
                if base == 0 || i < 1 << 53 {
                    assert_eq!((i as f64).to_bits(), i.round(0).to_bits());
                }
            }
            let (a, b) = (a >> 24, b >> 24);
            let p = i128::put(a as u128, 0).minus(5).times(i128::put(b as u128, 0));
            let q = Wide::<6>::put(a as u128, 0).minus(Wide::put(5, 0)).times(Wide::put(b as u128, 0));
            if p >= 0 {
                assert_eq!(p.int(0), q.int(0));
            } else {
                assert!(q < Wide::ZERO);
                assert_eq!((-p).int(0), Wide::ZERO.minus(q).int(0));
            }
        }
    }
    #[test]
    fn limits() {
        assert_eq!((limbs(120, 16), limbs(121, 16), limbs(376, 16), limbs(377, 16)), (2, 6, 6, 68));
        // the widest case there is: two full ranges of doubles, twice
        assert!(2 * (1024 + 1074) + 1 + 32 + 3 <= 68 * 64);
        assert_eq!((1i128 << 100).int(26), Some(1 << 126));
        assert_eq!((1i128 << 100).int(27), None);
        assert_eq!(1i128.round(-1074), f64::from_bits(1));
        assert_eq!(1i128.round(-1075), 0.0);
        assert_eq!(3i128.round(-1075), f64::from_bits(2));
        assert_eq!(((1i128 << 54) - 1).round(970), f64::INFINITY);
        assert_eq!(((1i128 << 53) - 1).round(971), f64::MAX);
    }
}
