//! Compensated sums, exact determinants and products that cannot overflow on the way.

/// Unit roundoff of f64.
pub const U: f64 = 1.110_223_024_625_156_5e-16;
/// The bound of a sum's rounding error that comes on top of the rules' multiples of U, relative to the sum of absolute
/// values: 0 up to 2^25 numbers in a rule (SPEC.md, "Rounding"), g^2 of the compensated sums above.
pub fn long_sum(points: usize) -> f64 {
    if points <= 1 << 25 { 0.0 } else { (points as f64 * U) * (points as f64 * U) * 1.001 }
}
/// Smallest positive subnormal number.
pub const TINY: f64 = 5e-324;

#[inline]
pub fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let z = s - a;
    (s, (a - (s - z)) + (b - z))
}

/// Running compensated sum: `s + c` is the value.
#[derive(Clone, Copy, Default, Debug)]
pub struct Acc {
    s: f64,
    c: f64,
}

impl Acc {
    #[inline]
    pub fn add(&mut self, x: f64) {
        let (s, e) = two_sum(self.s, x);
        self.s = s;
        self.c += e;
    }
    #[inline]
    pub fn value(&self) -> f64 {
        self.s + self.c
    }
}

/// x = m * 2^e with 1/2 <= |m| < 1 (0, infinities and NaN: e = 0, m = x).
pub fn frexp(x: f64) -> (f64, i64) {
    if x == 0.0 || !x.is_finite() {
        return (x, 0);
    }
    let (y, shift) = if x.abs() < f64::MIN_POSITIVE { (x * 18_014_398_509_481_984.0, -54) } else { (x, 0) };
    let bits = y.to_bits();
    let e = ((bits >> 52) & 0x7ff) as i64 - 1022;
    (f64::from_bits((bits & !(0x7ff << 52)) | (1022 << 52)), e + shift)
}

fn pow2(e: i64) -> f64 {
    // -1022 <= e <= 1023
    f64::from_bits(((e + 1023) as u64) << 52)
}

/// m * 2^e for |m| < 2, rounded once in the normal range and at most twice below it.
pub fn ldexp(m: f64, e: i64) -> f64 {
    if m == 0.0 || !m.is_finite() {
        return m;
    }
    let (m, k) = frexp(m);
    let e = e.saturating_add(k);
    if e > 1024 {
        return if m > 0.0 { f64::INFINITY } else { f64::NEG_INFINITY };
    }
    if e < -1080 {
        return 0.0;
    }
    if e >= -1020 {
        (m * 2.0) * pow2(e - 1)
    } else {
        m * pow2(-1020) * pow2(e + 1020)
    }
}

/// A nonnegative number m * 2^e whose exponent cannot overflow.
#[derive(Clone, Copy, Debug)]
pub struct Scaled {
    pub m: f64,
    pub e: i64,
}

impl Scaled {
    pub const ONE: Scaled = Scaled { m: 0.5, e: 1 };
    pub fn times(self, x: f64) -> Scaled {
        let (m, e) = frexp(x);
        let (m, k) = frexp(self.m * m);
        Scaled { m, e: self.e + e + k }
    }
    pub fn shifted(self, k: i64) -> Scaled {
        Scaled { m: self.m, e: self.e + k }
    }
    /// self * x as f64.
    pub fn apply(self, x: f64) -> f64 {
        let (m, e) = frexp(x);
        ldexp(m * self.m, e + self.e)
    }
}

/// mantissa * 2^e with an odd mantissa below 2^53, for finite x != 0: (mantissa, e, x < 0).
fn odd_part(x: f64) -> (u64, i64, bool) {
    let (m, e) = frexp(x);
    let k = (m.abs() * 9_007_199_254_740_992.0) as u64;
    let z = k.trailing_zeros();
    (k >> z, e - 53 + z as i64, x < 0.0)
}

/// dst += src * k * 2^shift, or -= ; integers modulo 2^(64 * len), so two's complement works for both signs.
fn add_mul(dst: &mut [u64], src: &[u64], k: u64, shift: usize, minus: bool) {
    let wide = (k as u128) << (shift % 64);
    for (w, part) in [wide as u64, (wide >> 64) as u64].into_iter().enumerate() {
        if part == 0 {
            continue;
        }
        let mut carry = 0u64;
        for (d, s) in dst.iter_mut().skip(shift / 64 + w).zip(src) {
            let t = *s as u128 * part as u128 + carry as u128;
            let (r, over) = if minus { d.overflowing_sub(t as u64) } else { d.overflowing_add(t as u64) };
            *d = r;
            // t >> 64 = 2^64 - 1 only with a low word 0, and then nothing is carried
            carry = (t >> 64) as u64 + over as u64;
        }
    }
}

/// |det| of an n x n matrix, n <= 22, whose entries are the exact sums x + y of the given pairs (row major).
/// The determinant is computed in integers, by expansion along the rows over all sets of columns, and rounded
/// once.  `work` is scratch space.  `cancel` is asked now and then for n >= 10; None: it said yes, or there is no memory for
/// `work` (then it is empty).
pub fn abs_det(a: &[(f64, f64)], n: usize, work: &mut Vec<u64>, cancel: &dyn Fn() -> bool) -> Option<Scaled> {
    let zero = Scaled { m: 0.0, e: 0 };
    // powers of two taken out of every column, then of every row, so that integers are left
    let (mut col, mut row) = ([i64::MAX; 22], [i64::MAX; 22]);
    let mut top = [i64::MIN; 22];
    let parts = |i: usize, j: usize| [a[i * n + j].0, a[i * n + j].1].into_iter().filter(|x| *x != 0.0).map(odd_part);
    for j in 0..n {
        col[j] = (0..n).flat_map(|i| parts(i, j)).map(|p| p.1).min().unwrap_or(i64::MAX);
        if col[j] == i64::MAX {
            return Some(zero);
        }
    }
    for i in 0..n {
        for j in 0..n {
            for (k, e, _) in parts(i, j) {
                row[i] = row[i].min(e - col[j]);
                top[i] = top[i].max(e - col[j] + 64 - k.leading_zeros() as i64);
            }
        }
        if row[i] == i64::MAX {
            return Some(zero);
        }
    }
    // entries of row i are below 2^(top - row + 1) in absolute value, minors below that product times n!
    let bits: i64 = (0..n).map(|i| top[i] - row[i] + 1).sum::<i64>() + factorial_bits(n) + 1;
    let len = bits as usize / 64 + 1;
    work.clear();
    if work.try_reserve_exact(len << n).is_err() {
        *work = Vec::new();
        return None;
    }
    work.resize(len << n, 0);
    work[0] = 1;
    // set number s: the minor of the first |s| rows and the columns in s
    for s in 1usize..1 << n {
        if s % 1024 == 0 && cancel() {
            return None;
        }
        let (done, rest) = work.split_at_mut(s * len);
        let i = s.count_ones() as usize - 1;
        for j in (0..n).filter(|j| s >> j & 1 == 1) {
            let odd = (s >> j).count_ones() % 2 == 0;
            let from = (s ^ (1 << j)) * len;
            for (k, e, neg) in parts(i, j) {
                add_mul(&mut rest[..len], &done[from..from + len], k, (e - col[j] - row[i]) as usize, neg != odd);
            }
        }
    }
    let det = &mut work[((1 << n) - 1) * len..];
    if det[len - 1] >> 63 == 1 {
        let mut carry = true;
        for d in det.iter_mut() {
            (*d, carry) = (!*d).overflowing_add(carry as u64);
        }
    }
    let Some(h) = det.iter().rposition(|d| *d != 0) else { return Some(zero) };
    let z = det[h].leading_zeros();
    let below = if h > 0 { det[h - 1] } else { 0 };
    let mut lead = (((det[h] as u128) << 64 | below as u128) << z >> 64) as u64;
    if h > 0 && (below << z != 0 || det[..h - 1].iter().any(|d| *d != 0)) {
        lead |= 1; // sticky bit: the conversion below rounds correctly
    }
    let (m, e) = frexp(lead as f64);
    let taken: i64 = (0..n).map(|i| row[i] + col[i]).sum();
    Some(Scaled { m, e: e + 64 * h as i64 - z as i64 + taken })
}

/// n! < 2^(this).
pub fn factorial_bits(n: usize) -> i64 {
    (1..=n).map(|k| k as f64).product::<f64>().log2() as i64 + 1
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn frexp_ldexp() {
        for x in [1.0, -3.5, 5e-324, 1e-310, f64::MAX, -f64::MIN_POSITIVE, 0.1] {
            let (m, e) = frexp(x);
            assert!((0.5..1.0).contains(&m.abs()));
            assert_eq!(ldexp(m, e), x);
        }
        assert_eq!(ldexp(0.5, 1025), f64::INFINITY);
        assert_eq!(ldexp(0.5, -2000), 0.0);
        assert_eq!(Scaled::ONE.times(pow2(1000)).times(pow2(1000)).times(pow2(-1000)).times(pow2(-1000)).apply(3.0), 3.0);
    }
    #[test]
    fn det() {
        let det = |a: &[f64], n: usize| abs_det(&a.iter().map(|x| (*x, 0.0)).collect::<Vec<_>>(), n, &mut Vec::new(), &|| false).unwrap().apply(1.0);
        assert_eq!(det(&[1., 2., 3., 4.], 2), 2.0);
        assert_eq!(det(&[4., 2., 3., 4.], 2), 10.0);
        assert_eq!(det(&[0.1, 0.1, 0.3, 0.3], 2), 0.0);
        assert_eq!(det(&[1e200, 0., 0., 1e-200], 2), 1e200 * 1e-200);
        assert_eq!(det(&[0., 0., 0., 1.], 2), 0.0);
        assert_eq!(det(&[0., 1., 0., 1.], 2), 0.0);
        // cancellation down to the last bit: (1+e)(1-e) - 1 = -e^2
        let e = f64::EPSILON;
        assert_eq!(det(&[1.0 + e, 1.0, 1.0, 1.0 - e], 2), e * e);
        // second parts count: (1 + 2^-1000) - 1
        assert_eq!(abs_det(&[(1., 0.), (1., 0.), (1., 0.), (1., pow2(-1000))], 2, &mut Vec::new(), &|| false).unwrap().apply(1.0), pow2(-1000));
        // a permutation of 8 columns with the widest spread of exponents, and a full matrix with determinant 6 * 2^7
        let mut a = [0.0; 64];
        for i in 0..8 {
            a[i * 8 + (i * 3 + 1) % 8] = if i % 2 == 0 { 5e-324 } else { pow2(1023) };
        }
        let r = abs_det(&a.map(|x| (x, 0.0)), 8, &mut Vec::new(), &|| false).unwrap();
        assert_eq!((r.m, r.e), (0.5, 4 * (1023 - 1074) + 1));
        let b: Vec<f64> = (0..64).map(|k| if k % 9 == 0 { -1.0 } else { 1.0 }).collect();
        assert_eq!(det(&b, 8), 6.0 * 128.0);
    }
}
