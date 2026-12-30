//! Double-word numbers: `Dd` for data in a safe exponent range, `Xd` (the same with its own exponent) for the rest.
//! Algorithm numbers are those of Joldes, Muller and Popescu, ACM TOMS 44(2), 2017.

pub(crate) trait Real: Copy {
    const ZERO: Self;
    /// The data are such that every result is finite
    const TAME: bool;
    /// A sum under way
    type Acc: Copy;
    const NONE: Self::Acc;
    fn push(a: Self::Acc, x: Self) -> Self::Acc;
    /// To be called after every 8 calls of `push`
    fn tidy(a: Self::Acc) -> Self::Acc;
    fn total(a: Self::Acc, b: Self::Acc) -> Self;
    fn of(x: f64) -> Self;
    /// a - b, exactly (`Xd`: relative error below 2^-157)
    fn diff(a: f64, b: f64) -> Self;
    fn add(self, o: Self) -> Self;
    fn neg(self) -> Self;
    fn mul(self, o: Self) -> Self;
    fn div(self, o: Self) -> Self;
    fn div_f64(self, d: f64) -> Self;
    /// of a number >= 0
    fn sqrt(self) -> Self;
    fn is_zero(self) -> bool;
    fn positive(self) -> bool;
    fn to_f64(self) -> f64;
    fn wide(self) -> Xd;
    /// Whether `to_f64` is the f64 nearest to every number within `err` >= 0 of this one
    fn settled(self, err: Self) -> bool;
    #[inline(always)]
    fn sub(self, o: Self) -> Self {
        self.add(o.neg())
    }
}

#[inline(always)]
fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let a1 = s - b;
    let b1 = s - a1;
    (s, (a - a1) + (b - b1))
}
#[inline(always)]
fn fast_two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    (s, b - (s - a))
}
/// Dekker's product: a*b = p + e. No fused multiply-add: it is a slow library call where the target lacks one.
#[inline(always)]
fn two_prod(a: f64, b: f64) -> (f64, f64) {
    const SPLIT: f64 = 134_217_729.0; // 2^27 + 1
    let p = a * b;
    let t = SPLIT * a;
    let ah = t - (t - a);
    let al = a - ah;
    let t = SPLIT * b;
    let bh = t - (t - b);
    let bl = b - bh;
    (p, ((ah * bh - p) + ah * bl + al * bh) + al * bl)
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Dd {
    hi: f64,
    lo: f64,
}

/// Unlike a `Dd` it is not normalized: `rest` collects the errors of `sum`. (SPEC.md, "The sums")
#[derive(Clone, Copy)]
pub(crate) struct Acc {
    sum: f64,
    rest: f64,
}

impl Real for Dd {
    const ZERO: Dd = Dd { hi: 0.0, lo: 0.0 };
    const TAME: bool = true;
    type Acc = Acc;
    const NONE: Acc = Acc { sum: 0.0, rest: 0.0 };
    #[inline(always)]
    fn push(a: Acc, x: Dd) -> Acc {
        let (sum, e) = two_sum(a.sum, x.hi);
        Acc { sum, rest: a.rest + (e + x.lo) }
    }
    #[inline(always)]
    fn tidy(a: Acc) -> Acc {
        let (sum, rest) = two_sum(a.sum, a.rest);
        Acc { sum, rest }
    }
    #[inline(always)]
    fn total(a: Acc, b: Acc) -> Dd {
        let (s, e) = two_sum(a.sum, b.sum);
        let (hi, lo) = two_sum(s, (a.rest + b.rest) + e);
        Dd { hi, lo }
    }
    #[inline(always)]
    fn of(x: f64) -> Dd {
        Dd { hi: x, lo: 0.0 }
    }
    #[inline(always)]
    fn diff(a: f64, b: f64) -> Dd {
        let (hi, lo) = two_sum(a, -b);
        Dd { hi, lo }
    }
    /// Algorithm 6: relative error <= 3u^2/(1-4u)
    #[inline(always)]
    fn add(self, o: Dd) -> Dd {
        let (sh, sl) = two_sum(self.hi, o.hi);
        let (th, tl) = two_sum(self.lo, o.lo);
        let (vh, vl) = fast_two_sum(sh, sl + th);
        let (hi, lo) = fast_two_sum(vh, tl + vl);
        Dd { hi, lo }
    }
    #[inline(always)]
    fn neg(self) -> Dd {
        Dd { hi: -self.hi, lo: -self.lo }
    }
    /// Algorithm 10: relative error < 7u^2
    #[inline(always)]
    fn mul(self, o: Dd) -> Dd {
        let (ch, cl) = two_prod(self.hi, o.hi);
        let (hi, lo) = fast_two_sum(ch, cl + (self.hi * o.lo + self.lo * o.hi));
        Dd { hi, lo }
    }
    /// Algorithm 17: relative error <= 15u^2 + 56u^3
    #[inline(always)]
    fn div(self, o: Dd) -> Dd {
        let th = self.hi / o.hi;
        // (Algorithm 7, o * th)
        let (ch, cl) = two_prod(o.hi, th);
        let (t, t1) = fast_two_sum(ch, o.lo * th);
        let (rh, rl) = fast_two_sum(t, t1 + cl);
        let d = (self.hi - rh) + (self.lo - rl);
        let (hi, lo) = fast_two_sum(th, d / o.hi);
        Dd { hi, lo }
    }
    /// Algorithm 15 (its product by `two_prod`): relative error <= 3u^2
    #[inline(always)]
    fn div_f64(self, d: f64) -> Dd {
        let th = self.hi / d;
        let (p, e) = two_prod(th, d);
        let (hi, lo) = fast_two_sum(th, (((self.hi - p) - e) + self.lo) / d);
        Dd { hi, lo }
    }
    /// One correction of the rounded root: relative error <= 6u^2 (SPEC.md, "Square root")
    #[inline(always)]
    fn sqrt(self) -> Dd {
        if self.hi <= 0.0 {
            return Dd::ZERO;
        }
        let r = self.hi.sqrt();
        let (p, e) = two_prod(r, r);
        let (hi, lo) = fast_two_sum(r, (((self.hi - p) - e) + self.lo) / (2.0 * r));
        Dd { hi, lo }
    }
    #[inline(always)]
    fn is_zero(self) -> bool {
        self.hi == 0.0
    }
    fn positive(self) -> bool {
        self.hi > 0.0
    }
    #[inline(always)]
    fn to_f64(self) -> f64 {
        self.hi
    }
    fn wide(self) -> Xd {
        Xd::norm(self, 0)
    }
    #[inline(always)]
    fn settled(self, err: Dd) -> bool {
        self.hi + (self.lo + err.hi) == self.hi && self.hi + (self.lo - err.hi) == self.hi
    }
}

/// m * 2^e with 1 <= |m.hi| < 2, or m = 0 and e = 0; m.lo is 0 or at least 2^-300 in size.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Xd {
    m: Dd,
    e: i64,
}

/// 2^e for -1022 <= e <= 1023
fn pow2(e: i64) -> f64 {
    f64::from_bits(((e + 1023) as u64) << 52)
}
/// floor(log2 |x|) of a normal x
fn exponent(x: f64) -> i64 {
    ((x.to_bits() >> 52) & 0x7ff) as i64 - 1023
}
/// Beyond this difference in exponents the smaller term of a sum is dropped.
const FAR: i64 = 160;

impl Xd {
    fn norm(m: Dd, e: i64) -> Xd {
        if m.hi == 0.0 {
            return Xd::ZERO;
        }
        let k = exponent(m.hi);
        let s = pow2(-k);
        let lo = m.lo * s;
        Xd { m: Dd { hi: m.hi * s, lo: if lo.abs() < pow2(-300) { 0.0 } else { lo } }, e: e + k }
    }
}

impl Real for Xd {
    const ZERO: Xd = Xd { m: Dd::ZERO, e: 0 };
    const TAME: bool = false;
    type Acc = Xd;
    const NONE: Xd = Xd::ZERO;
    fn push(a: Xd, x: Xd) -> Xd {
        a.add(x)
    }
    fn tidy(a: Xd) -> Xd {
        a
    }
    fn total(a: Xd, b: Xd) -> Xd {
        a.add(b)
    }
    fn div_f64(self, d: f64) -> Xd {
        self.div(Xd::of(d))
    }
    fn of(x: f64) -> Xd {
        if x == 0.0 {
            return Xd::ZERO;
        }
        // (a subnormal is made normal first)
        let (x, e) = if x.abs() < f64::MIN_POSITIVE { (x * pow2(200), -200) } else { (x, 0) };
        let k = exponent(x);
        // (in two steps: 2^-1023 is not normal)
        let h = k / 2;
        Xd { m: Dd::of(x * pow2(-h) * pow2(h - k)), e: e + k }
    }
    fn diff(a: f64, b: f64) -> Xd {
        Xd::of(a).add(Xd::of(-b))
    }
    fn add(self, o: Xd) -> Xd {
        if o.is_zero() {
            return self;
        }
        if self.is_zero() {
            return o;
        }
        let (a, b) = if self.e >= o.e { (self, o) } else { (o, self) };
        let d = a.e - b.e;
        if d > FAR {
            return a;
        }
        let s = pow2(-d);
        Xd::norm(a.m.add(Dd { hi: b.m.hi * s, lo: b.m.lo * s }), a.e)
    }
    fn neg(self) -> Xd {
        Xd { m: self.m.neg(), e: self.e }
    }
    fn mul(self, o: Xd) -> Xd {
        Xd::norm(self.m.mul(o.m), self.e + o.e)
    }
    fn div(self, o: Xd) -> Xd {
        if self.is_zero() || o.is_zero() {
            return Xd::ZERO; // (the callers never divide by 0)
        }
        Xd::norm(self.m.div(o.m), self.e - o.e)
    }
    fn sqrt(self) -> Xd {
        let odd = self.e.rem_euclid(2);
        let s = pow2(odd);
        Xd::norm(Dd { hi: self.m.hi * s, lo: self.m.lo * s }.sqrt(), (self.e - odd) / 2)
    }
    fn is_zero(self) -> bool {
        self.m.hi == 0.0
    }
    fn positive(self) -> bool {
        self.m.hi > 0.0
    }
    fn wide(self) -> Xd {
        self
    }
    fn settled(self, err: Xd) -> bool {
        // (below the normal numbers `to_f64` rounds a second time)
        err.is_zero() || !self.is_zero() && self.e >= -1022 && self.e >= err.e && self.m.settled(Dd::of(err.m.hi * pow2((err.e - self.e).max(-1000))))
    }
    fn to_f64(self) -> f64 {
        let e = self.e;
        if e > 1023 {
            return self.m.hi * f64::INFINITY;
        }
        if e >= -1022 {
            return self.m.hi * pow2(e);
        }
        if e < -1100 {
            return self.m.hi * 0.0;
        }
        self.m.hi * pow2(e + 200) * pow2(-200)
    }
}

/// v >= 2^k
pub(crate) fn reaches(v: Xd, k: i64) -> bool {
    // (with v.e = k the high word can be 2^k and the low word negative)
    v.positive() && (v.e > k || v.e == k && (v.m.hi > 1.0 || v.m.lo >= 0.0))
}

/// The exact sum of up to 2^28 products a*b: the integer sum of digit[j] * 2^(32 j - 2148).
#[derive(Clone)]
pub(crate) struct Exact {
    digit: [i64; 136],
}
/// |x| = m * 2^(at - 1074)
fn parts(x: f64) -> (u64, usize) {
    let b = x.to_bits();
    let (f, e) = (b & ((1 << 52) - 1), (b >> 52 & 0x7ff) as usize);
    if e == 0 {
        (f, 0)
    } else {
        (f | 1 << 52, e - 1)
    }
}
impl Exact {
    pub(crate) fn new() -> Exact {
        Exact { digit: [0; 136] }
    }
    /// Finite a and b
    pub(crate) fn add(&mut self, a: f64, b: f64) {
        let ((m, p), (n, q)) = (parts(a), parts(b));
        let negative = (a < 0.0) != (b < 0.0);
        // (in two parts, below 2^80 each)
        for (n, at) in [(n & ((1 << 27) - 1), p + q), (n >> 27, p + q + 27)] {
            let mut m = (m as u128 * n as u128) << (at % 32);
            // (at most 2^29 times less than 2^32 for a digit)
            for d in self.digit.iter_mut().skip(at / 32).take(4) {
                let v = (m & 0xffff_ffff) as i64;
                *d += if negative { -v } else { v };
                m >>= 32;
            }
        }
    }
    /// Digits in 0 .. 2^32, but the last one keeps the sign: to be called at least every 2^29 calls of `add`
    pub(crate) fn tidy(&mut self) {
        let mut c = 0;
        if let Some((last, rest)) = self.digit.split_last_mut() {
            for d in rest {
                let v = *d + c;
                *d = v & 0xffff_ffff;
                c = v >> 32;
            }
            *last += c;
        }
    }
    #[cfg(test)]
    pub(crate) fn is_tidy(&self) -> bool {
        self.digit.iter().take(135).all(|d| (0..1 << 32).contains(d))
    }
    /// Digits in 0 .. 2^32, and whether what is left above them is negative
    fn carry(&mut self) -> bool {
        let mut c = 0;
        for d in &mut self.digit {
            let v = *d + c;
            *d = v & 0xffff_ffff;
            c = v >> 32;
        }
        c < 0
    }
    /// Makes it its absolute value, with digits in 0 .. 2^32; whether it was negative
    fn magnitude(&mut self) -> bool {
        let negative = self.carry();
        if negative {
            for d in &mut self.digit {
                *d = -*d;
            }
            self.carry();
        }
        negative
    }
    /// n p - x y / 2^-2148, where x and y are sums of a * 2^-1074 for up to 2^28 numbers a, and n <= 2^28
    pub(crate) fn second(n: usize, mut p: Exact, mut x: Exact, mut y: Exact) -> Exact {
        let (np, nx, ny) = (p.magnitude(), x.magnitude(), y.magnitude());
        // (x and y are below 2^2126: 67 digits)
        let mut xy = [0u64; 136];
        for (i, a) in x.digit.iter().take(67).enumerate() {
            let mut c = 0u64;
            for (d, b) in xy.iter_mut().skip(i).zip(y.digit.iter().take(68)) {
                let t = *d + *a as u64 * *b as u64 + c;
                *d = t & 0xffff_ffff;
                c = t >> 32;
            }
        }
        for (d, t) in p.digit.iter_mut().zip(xy) {
            let (a, b) = (*d * n as i64, t as i64);
            *d = if np { -a } else { a } - if nx != ny { -b } else { b };
        }
        p
    }
    /// The nearest f64 to sum / (d e), ties to even; 0 < d, e <= 2^28
    pub(crate) fn round(mut self, d: usize, e: usize) -> f64 {
        let negative = self.magnitude();
        // (rounding down by d, then by e, is rounding down by d e)
        let mut rest = false;
        for d in [d as u64, e as u64] {
            let mut r = 0u64;
            for q in self.digit.iter_mut().rev() {
                let t = r << 32 | *q as u64;
                *q = (t / d) as i64;
                r = t % d;
            }
            rest |= r != 0;
        }
        let Some(j) = self.digit.iter().rposition(|q| *q != 0) else { return if negative { -0.0 } else { 0.0 } };
        let top = 32 * j + 63 - self.digit[j].leading_zeros() as usize;
        // the last bit kept is worth 2^(last - 2148), at least 2^-1074
        let last = top.saturating_sub(52).max(1074);
        let bits = |from: usize| self.digit.iter().skip(from / 32).take(3).rev().fold(0u128, |s, q| s << 32 | *q as u128) >> (from % 32);
        let mut m = bits(last) as u64;
        let half = bits(last - 1) & 1 == 1;
        let (j, k) = ((last - 1) / 32, (last - 1) % 32);
        let below = rest || self.digit[j] & ((1 << k) - 1) != 0 || self.digit.iter().take(j).any(|q| *q != 0);
        if half && (below || m & 1 == 1) {
            m += 1;
        }
        let e = last as i64 - 2148;
        let v = if e > 971 { f64::INFINITY } else { m as f64 * pow2(e / 2) * pow2(e - e / 2) };
        if negative {
            -v
        } else {
            v
        }
    }
    /// The sum: 0 only if it is 0, with its sign, and a relative error <= 13u^2
    pub(crate) fn total<R: Real>(mut self) -> R {
        let negative = self.magnitude();
        let top = self.digit.iter().rposition(|d| *d != 0).unwrap_or(0);
        let mut s = R::ZERO;
        // (five digits hold at least 129 bits)
        for j in (top.saturating_sub(4)..=top).rev() {
            let e = 32 * j as i64 - 2148;
            let (p, q) = (R::of(pow2(e / 3)), R::of(pow2(e - e / 3 * 2)));
            s = s.add(R::of(self.digit[j] as f64).mul(p).mul(p).mul(q));
        }
        if negative {
            s.neg()
        } else {
            s
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn extended_round_trips() {
        let of = Xd::of;
        for x in [0.0, 1.0, -3.5, f64::MAX, -f64::MAX, f64::MIN_POSITIVE, 5e-324, -1.5e-310, 1e300, 1e-300] {
            assert_eq!(of(x).to_f64(), x);
            assert_eq!(Xd::diff(x, x).to_f64(), 0.0);
            assert_eq!(Xd::diff(x, 0.0).to_f64(), x);
        }
        assert_eq!(Xd::diff(f64::MAX, -f64::MAX).to_f64(), f64::INFINITY);
        assert_eq!(Xd::diff(f64::MAX, -f64::MAX).div(of(2.0)).to_f64(), f64::MAX);
        let t = of(1e-200);
        assert_eq!(t.mul(t).to_f64(), 0.0);
        assert_eq!(t.mul(t).sqrt().to_f64(), 1e-200);
        assert_eq!(t.mul(t).div(t).to_f64(), 1e-200);
    }
    #[test]
    fn reaches_looks_at_both_words() {
        let max = Xd::of(f64::MAX);
        let p = |k: i32| Xd::of(2f64.powi(k));
        let top = max.add(p(970)).add(p(970));
        assert!(reaches(top, 1024) && reaches(top.add(p(930)), 1024) && !reaches(top, 1025) && !reaches(top.neg(), 1024));
        // 2^1024 - 2^970 and 2^1024 - 2^930: the high word is 2^1024
        for less in [p(970), p(930)] {
            let v = top.sub(less);
            assert!(v.to_f64() == f64::INFINITY && !reaches(v, 1024) && reaches(v, 1023), "{v:?}");
        }
        assert!(!reaches(Xd::ZERO, -5000) && reaches(max, 1023) && !reaches(max, 1024));
    }
    #[test]
    fn rounds_once() {
        let max = f64::MAX;
        let p = |k: i32| 2f64.powi(k);
        let sum = |v: &[(f64, f64)], d: usize| {
            let mut s = Exact::new();
            v.iter().for_each(|x| s.add(x.0, x.1));
            let (a, b) = (s.clone().round(d, 1), s.round(1, d));
            assert!(a == b);
            a
        };
        for x in [1.0, -0.1, max, -max, 5e-324, -1.5e-310, f64::MIN_POSITIVE, 0.0] {
            assert_eq!(sum(&[(x, 1.0)], 1), x);
            assert_eq!(sum(&[(x, 3.0)], 3), x);
            assert_eq!(sum(&[(x, 1.0)], 7), x / 7.0);
        }
        // ties, and one part in 2^2000 beside them
        assert_eq!(sum(&[(1.0, 1.0), (p(-53), 1.0)], 1), 1.0);
        assert_eq!(sum(&[(1.0, 1.0), (p(-53), 1.0), (5e-324, 5e-324)], 1), 1.0 + p(-52));
        assert_eq!(sum(&[(1.0, 1.0), (p(-53), 1.0), (5e-324, -5e-324)], 1), 1.0);
        // only the remainder of the division tells it from a tie
        assert_eq!(sum(&[(1.0, 3.0), (p(-53), 3.0)], 3), 1.0);
        assert_eq!(sum(&[(1.0, 3.0), (p(-53), 3.0), (5e-324, 5e-324)], 3), 1.0 + p(-52));
        assert_eq!(sum(&[(5e-324, 0.5)], 1), 0.0);
        assert_eq!(sum(&[(5e-324, 0.5), (5e-324, 5e-324)], 1), 5e-324);
        // the limit of f64: 2^1024 - 2^970 is the first number that rounds to an infinity
        assert_eq!(sum(&[(max, 1.0), (p(970), 1.0)], 1), f64::INFINITY);
        assert_eq!(sum(&[(max, 1.0), (p(970), 1.0), (5e-324, -5e-324)], 1), max);
        assert_eq!(sum(&[(max, -max)], 1 << 28), f64::NEG_INFINITY);
        // 2 * (max^2 + max * 3) - (max + max)(max + 3) = 0, and with one more unit
        let second = |last: f64| {
            let (mut s, mut x, mut y) = (Exact::new(), Exact::new(), Exact::new());
            for (a, b) in [(max, max), (max, 3.0)] {
                s.add(a, b);
                x.add(a, p(-1074));
                y.add(b, p(-1074));
            }
            s.add(last, 1.0);
            Exact::second(2, s, x, y).round(2, 1)
        };
        assert_eq!(second(0.0), 0.0);
        assert_eq!(second(-0.7), -0.7);
    }
    #[test]
    fn exact_sums() {
        let sum = |v: &[f64]| {
            let mut s = Exact::new();
            v.iter().for_each(|x| s.add(*x, 1.0));
            s.total::<Xd>().to_f64()
        };
        let max = f64::MAX;
        for x in [1.0, -1.0, max, -max, 5e-324, -5e-324, 0.1, f64::MIN_POSITIVE, 0.0] {
            assert_eq!(sum(&[x]), x);
            assert_eq!(sum(&[x, max, 5e-324, -max, -5e-324]), x);
            assert_eq!(sum(&[x, -x]), 0.0);
        }
        assert_eq!(sum(&[max, max, 1.0, -max, -max, -5e-324]), 1.0);
        assert_eq!(sum(&[max, max, 5e-324, -max, -max]), 5e-324);
        assert_eq!(sum(&vec![-max; 1000]), f64::NEG_INFINITY);
        // just beyond a tie, and at it
        let p = |k| 2f64.powi(k);
        assert_eq!(sum(&[1.0, p(-53), p(-80)]), 1.0 + p(-52));
        assert_eq!(sum(&[1.0, p(-53)]), 1.0);
        // products beyond both ends of f64
        let mut s = Exact::new();
        for (a, b) in [(max, max), (5e-324, -5e-324), (max, -max), (3.0, 0.1), (5e-324, 5e-324)] {
            s.add(a, b);
        }
        assert_eq!(s.total::<Xd>().to_f64(), 3.0 * 0.1);
        let mut s = Exact::new();
        s.add(5e-324, -5e-324);
        let t = s.total::<Xd>();
        assert!(!t.is_zero() && !t.positive() && t.div(Xd::of(5e-324)).to_f64() == -5e-324);
    }
}
