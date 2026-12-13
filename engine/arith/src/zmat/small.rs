//! Small integer matrices. Size tests only choose an algorithm. None
//! means to retry with the general path, including on overflow or when
//! a prime divides the determinant in a single-column solve.
use super::*;

pub(super) const ROWS: usize = 12;

/// Each row of A or a column replacement has norm < sqrt(n) 2^bits.
/// For n <= 12 we can round sqrt(n) up to 4 (1 for a scalar).
/// Each prime exceeds 2^61, so their product exceeds twice the bound
/// for the absolute determinant and every Cramer numerator.
fn prime_count(n: usize, bits: u64) -> usize {
    const { assert!(ROWS <= 16) }
    let bound = n * (bits as usize + if n == 1 { 0 } else { 2 });
    (bound + 1).div_ceil(61)
}

pub(super) fn solve(a: &ZMat, b: &ZMat) -> Option<(ZMat, BigInt)> {
    let n = a.rows;
    let bits = a.max_bits().max(b.max_bits());
    if bits > 62 {
        return None;
    }
    let count = prime_count(n, bits);
    let mut primes = Vec::with_capacity(count);
    let mut res = Vec::with_capacity(count);
    let mut acc = Local::new();
    for p in Primes::new().take(count) {
        if p <= 1 << 61 {
            return None;
        }
        let m = Modulus::new(p);
        let mut aug = a.reduce(&m).augment(&b.reduce(&m));
        let (piv, det) = aug.echelon(true, true);
        // A pivot in the augmented column is not a pivot of A!
        if piv.len() != n || piv[n - 1] != n - 1 {
            return None;
        }
        let mut col = Vec::with_capacity(n + 1);
        col.extend((0..n).map(|i| m.mul(det, aug.get(i, n))));
        col.push(det);
        res.push(col);
        primes.push(p);
        acc.n(Family::ModArith, n as u64);
        acc.flush();
        sagebrush_interrupt::check();
    }
    let mut d = crt_all(&primes, &res);
    let den = d.pop().unwrap();
    Some(lowest_terms(ZMat { rows: n, cols: 1, d }, den))
}
