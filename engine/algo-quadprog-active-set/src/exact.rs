//! Exact signs of sums of products of doubles, and exact semidefiniteness for matrices with short entries.
//!
//! The sums are kept as nonoverlapping expansions (Shewchuk 1997: TWO-SUM, Theorem 7; GROW-EXPANSION, Theorem 10),
//! the products split by a fused multiply-add. Outside a safe exponent range the functions answer `None`.

use crate::dense::Cancel;
use std::cmp::Ordering;

#[inline]
fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let x = a + b;
    let bv = x - a;
    let av = x - bv;
    (x, (a - av) + (b - bv))
}

/// a b = p + e exactly, if neither can underflow or overflow.
#[inline]
fn two_prod(a: f64, b: f64) -> Option<(f64, f64)> {
    let p = a * b;
    if a == 0.0 || b == 0.0 {
        return Some((0.0, 0.0));
    }
    // |p| >= 2^-900 leaves room for the 53 lower bits; NaN and Inf fail the comparison too
    if !(p.abs() > 1.2e-271 && p.abs() < 1e300) {
        return None;
    }
    Some((p, a.mul_add(b, -p)))
}

/// c + sum a_i b_i with about twice the digits of a double: errors of the products and sums are collected (Ogita, Rump, Oishi 2005, Dot2).
pub fn dot2(c: f64, a: &[f64], b: &[f64]) -> f64 {
    dot2_sum(c, a, b).value()
}

/// The same before the last rounding.
pub fn dot2_sum(c: f64, a: &[f64], b: &[f64]) -> Twice {
    // eight sums side by side, products split without a fused operation (which is a slow call where the target has none)
    let (mut s, mut e) = ([0.0f64; 8], [0.0f64; 8]);
    let (ca, cb) = (a.chunks_exact(8), b.chunks_exact(8));
    let mut t = Twice::new(c);
    for (x, y) in ca.remainder().iter().zip(cb.remainder()) {
        t.add_prod(*x, *y);
    }
    for (x, y) in ca.zip(cb) {
        for i in 0..8 {
            let (p, d) = split_prod(x[i], y[i]);
            let (v, w) = two_sum(s[i], p);
            s[i] = v;
            e[i] += w + d;
        }
    }
    for i in 0..8 {
        t.add(s[i]);
        t.add(e[i]);
    }
    t
}

/// a b = p + e for numbers of moderate size (SPLIT and TWO-PRODUCT, Shewchuk 1997, Theorems 17 and 18).
#[inline]
fn split_prod(a: f64, b: f64) -> (f64, f64) {
    let half = |v: f64| {
        let c = 134_217_729.0 * v;
        let h = c - (c - v);
        (h, v - h)
    };
    let p = a * b;
    let ((a1, a2), (b1, b2)) = (half(a), half(b));
    (p, a2 * b2 - (((p - a1 * b1) - a2 * b1) - a1 * b2))
}

/// The running sum of Dot2 and the sum of its errors.
#[derive(Clone, Copy, Default)]
pub struct Twice {
    s: f64,
    c: f64,
}

impl Twice {
    pub fn new(s: f64) -> Self {
        Twice { s, c: 0.0 }
    }

    #[inline]
    pub fn add(&mut self, v: f64) {
        let (s, e) = two_sum(self.s, v);
        self.s = s;
        self.c += e;
    }

    #[inline]
    pub fn add_prod(&mut self, a: f64, b: f64) {
        let p = a * b;
        let (s, e) = two_sum(self.s, p);
        self.s = s;
        self.c += e + a.mul_add(b, -p);
    }

    pub fn value(self) -> f64 {
        self.s + self.c
    }

    /// The sum as (its nearest double, the rest).
    pub fn parts(self) -> (f64, f64) {
        two_sum(self.s, self.c)
    }
}

/// An exact sum: nonoverlapping components, increasing in magnitude, no zeros.
#[derive(Default)]
pub struct ExactSum {
    e: Vec<f64>,
    bad: bool,
}

impl ExactSum {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn add(&mut self, b: f64) {
        if b == 0.0 {
            return;
        }
        let mut q = b;
        let mut w = 0;
        for r in 0..self.e.len() {
            let (s, h) = two_sum(q, self.e[r]);
            q = s;
            if h != 0.0 {
                self.e[w] = h;
                w += 1;
            }
        }
        self.e.truncate(w);
        if q != 0.0 {
            self.e.push(q);
        }
        if !q.is_finite() {
            self.bad = true;
        }
    }

    pub fn add_prod(&mut self, a: f64, b: f64) {
        match two_prod(a, b) {
            Some((p, e)) => {
                self.add(e);
                self.add(p);
            }
            None => self.bad = true,
        }
    }

    pub fn add_prod3(&mut self, a: f64, b: f64, c: f64) {
        match two_prod(a, b) {
            Some((p, e)) => {
                self.add_prod(p, c);
                self.add_prod(e, c);
            }
            None => self.bad = true,
        }
    }

    /// The sign of the sum, `None` if a term left the safe range.
    pub fn sign(&self) -> Option<Ordering> {
        if self.bad {
            return None;
        }
        // the largest component dominates the sum of the others
        self.e.last().map_or(Some(Ordering::Equal), |v| v.partial_cmp(&0.0))
    }

    /// The sum rounded, with a relative error below 1e-15.
    pub fn nearest(&self) -> Option<f64> {
        if self.bad {
            return None;
        }
        Some(self.e.iter().sum())
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Sign {
    Definite,
    Semidefinite,
    Indefinite,
}

/// Is the symmetric matrix (row-major, n x n) positive definite, or semidefinite and singular, or neither? Decided in integers by fraction-free elimination with
/// diagonal pivots; `None` when an intermediate number would not fit 127 bits, or after a stop.
///
/// With S0 = S (scaled to integers), prev = 1, a step with pivot p = S_kk > 0 replaces S by (p S - s s') / prev, which is
/// p / prev > 0 times the Schur complement of p: semidefiniteness is kept in both directions. At the end every diagonal
/// entry is <= 0, and then S is semidefinite if and only if it is zero; if none is left, all pivots were positive: S is definite.
pub fn psd_exact(s: &[f64], n: usize, cancel: Cancel) -> Option<Sign> {
    if n == 0 {
        return Some(Sign::Definite);
    }
    if n > 256 {
        return None;
    }
    let mut lo = i32::MAX;
    for &v in s {
        if v != 0.0 {
            let (m, e) = decompose(v)?;
            lo = lo.min(e + m.trailing_zeros() as i32);
        }
    }
    let mut a = vec![0i128; n * n];
    for (t, &v) in a.iter_mut().zip(s) {
        if v != 0.0 {
            let (m, e) = decompose(v)?;
            let z = m.trailing_zeros() as i32;
            let (m, sh) = (m >> z, e + z - lo);
            if sh > 60 {
                return None;
            }
            *t = i128::from(m) << sh;
        }
    }
    let mut live: Vec<usize> = (0..n).collect();
    let mut prev = 1i128;
    while let Some(pos) = (0..live.len()).max_by_key(|&i| (a[live[i] * n + live[i]], std::cmp::Reverse(i))) {
        if cancel() {
            return None;
        }
        if live.iter().any(|&i| a[i * n + i] < 0) {
            return Some(Sign::Indefinite);
        }
        let k = live[pos];
        let p = a[k * n + k];
        if p == 0 {
            let zero = live.iter().all(|&i| live.iter().all(|&j| a[i * n + j] == 0));
            return Some(if zero { Sign::Semidefinite } else { Sign::Indefinite });
        }
        live.swap_remove(pos);
        for &i in &live {
            for &j in &live {
                if j < i {
                    continue;
                }
                let v = p.checked_mul(a[i * n + j])?.checked_sub(a[i * n + k].checked_mul(a[k * n + j])?)?;
                if v % prev != 0 {
                    return None;
                }
                a[i * n + j] = v / prev;
                a[j * n + i] = v / prev;
            }
        }
        prev = p;
    }
    Some(Sign::Definite)
}

/// v = m 2^e, m an integer.
fn decompose(v: f64) -> Option<(i64, i32)> {
    if !v.is_finite() {
        return None;
    }
    let b = v.to_bits();
    let ex = ((b >> 52) & 0x7ff) as i32;
    let frac = (b & ((1 << 52) - 1)) as i64;
    let (m, e) = if ex == 0 { (frac, -1074) } else { (frac | (1 << 52), ex - 1075) };
    Some((if v < 0.0 { -m } else { m }, e))
}

/// v 2^k without intermediate rounding (rounds once if the result is subnormal).
pub fn ldexp(v: f64, k: i32) -> f64 {
    let p = |e: i32| f64::from_bits(((e + 1023) as u64) << 52);
    if (-1022..=1023).contains(&k) {
        v * p(k)
    } else if k > 0 {
        let k = k.min(2046);
        v * p(1023) * p(k - 1023)
    } else {
        // the first factor only brings large values down; a value that would become subnormal there is
        // so small that the result is 0 or rounds twice, which no caller relies on
        let k = k.max(-2044);
        v * p(-1022) * p(k + 1022)
    }
}

/// floor(log2 |v|) for finite nonzero v.
pub fn ilog2(v: f64) -> i32 {
    match decompose(v) {
        Some((m, e)) if m != 0 => e + 63 - m.unsigned_abs().leading_zeros() as i32,
        _ => 0,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sums_are_exact() {
        let mut s = ExactSum::new();
        for v in [1e100, 1.0, -1e100, 1e-100, -1.0] {
            s.add(v);
        }
        assert_eq!((s.sign(), s.nearest()), (Some(Ordering::Greater), Some(1e-100)));
        s.add(-1e-100);
        assert_eq!(s.sign(), Some(Ordering::Equal));
        // (1 + e)^2 - 1 - 2e = e^2
        let e = f64::EPSILON;
        let mut s = ExactSum::new();
        s.add_prod(1.0 + e, 1.0 + e);
        s.add(-1.0);
        s.add(-2.0 * e);
        assert_eq!(s.nearest(), Some(e * e));
        s.add_prod3(-e, e, 1.0);
        assert_eq!(s.sign(), Some(Ordering::Equal));
        s.add_prod(1e-200, 1e-200);
        assert_eq!(s.sign(), None);
    }

    #[test]
    fn sums_in_twice_the_precision() {
        // by hand, with e = 2^-30: k (1 + e)^2 - k - 2 k e = k e^2, for k products in the eight sums and beside them
        let e = 2f64.powi(-30);
        for k in [1usize, 8, 16, 19] {
            let mut a = vec![1.0 + e; k];
            let mut b = a.clone();
            a.push(-2.0 * e);
            b.push(k as f64);
            assert_eq!(dot2(-(k as f64), &a, &b), k as f64 * e * e, "{k}");
        }
        // the error of a product, against the fused operation
        for (x, y) in [(0.1, 0.1), (1.0 / 3.0, -3.7), (1e10 + 0.3, 1.0 + e)] {
            assert_eq!(split_prod(x, y), (x * y, x.mul_add(y, -(x * y))));
        }
        // the sums themselves lose their digits: 2^60 + 1 - 2^60 in each of the eight
        let big = 2f64.powi(60);
        let a: Vec<f64> = [big, 1.0, -big].iter().flat_map(|v| [*v; 8]).collect();
        assert_eq!(dot2(0.5, &a, &[1.0; 24]), 8.5);
    }

    #[test]
    fn powers_of_two() {
        assert_eq!(ldexp(3.0, 1022), 3.0 * 2f64.powi(1022));
        assert_eq!(ldexp(5e-324, 1500), 2f64.powi(426));
        assert_eq!(ldexp(2f64.powi(1000), -2000), 2f64.powi(-1000));
        assert_eq!(ldexp(1.0, 3000), f64::INFINITY);
        assert_eq!(ldexp(1.0, -3000), 0.0);
        for (v, k) in [(1.0, 0), (0.99, -1), (-1024.5, 10), (5e-324, -1074), (f64::MAX, 1023)] {
            assert_eq!(ilog2(v), k);
        }
    }

    #[test]
    fn semidefinite_in_integers() {
        assert_eq!(psd_exact(&[4.0, 2.0, 2.0, 1.0], 2, &|| false), Some(Sign::Semidefinite));
        assert_eq!(psd_exact(&[4.0, 2.0, 2.0, 1.0 - f64::EPSILON], 2, &|| false), Some(Sign::Indefinite));
        assert_eq!(psd_exact(&[4.0, 2.0, 2.0, 1.0 + f64::EPSILON], 2, &|| false), Some(Sign::Definite));
        assert_eq!(psd_exact(&[0.0, 1.0, 1.0, 0.0], 2, &|| false), Some(Sign::Indefinite));
        assert_eq!(psd_exact(&[1e100, 0.0, 0.0, 1e-100], 2, &|| false), None);
    }
}
