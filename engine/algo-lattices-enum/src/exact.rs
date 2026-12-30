//! Exact linear algebra of small integer matrices, row by row in one Vec.

use num_traits::{One, Zero};
use sagebrush_bigint::BigInt;

pub fn times(a: &[BigInt], b: &[BigInt], n: usize) -> Vec<BigInt> {
    let mut c = vec![BigInt::zero(); n * n];
    for i in 0..n {
        for k in 0..n {
            if !a[i * n + k].is_zero() {
                for j in 0..n {
                    c[i * n + j] += &a[i * n + k] * &b[k * n + j];
                }
            }
        }
    }
    c
}

pub fn transposed(a: &[BigInt], n: usize) -> Vec<BigInt> {
    (0..n * n).map(|k| a[(k % n) * n + k / n].clone()).collect()
}

/// The inverse of an integer matrix with determinant 1 or -1, None for any other.  Whatever the elimination does, the
/// answer is multiplied back: an integer matrix with an integer inverse is unimodular.
pub fn inverse(u: &[BigInt], n: usize) -> Option<Vec<BigInt>> {
    // (Gauss and Jordan without fractions: on [U | 1] each step divides by the pivot before it)
    let w = 2 * n;
    let mut m = vec![BigInt::zero(); n * w];
    for i in 0..n {
        m[i * w..i * w + n].clone_from_slice(&u[i * n..i * n + n]);
        m[i * w + n + i] = BigInt::one();
    }
    let mut last = BigInt::one();
    for k in 0..n {
        let p = (k..n).find(|&i| !m[i * w + k].is_zero())?;
        if p != k {
            for j in 0..w {
                m.swap(p * w + j, k * w + j);
            }
        }
        let row: Vec<BigInt> = m[k * w..(k + 1) * w].to_vec();
        for i in (0..n).filter(|&i| i != k) {
            let f = m[i * w + k].clone();
            for j in 0..w {
                let x = &row[k] * &m[i * w + j] - &f * &row[j];
                m[i * w + j] = x / &last;
            }
        }
        last = row[k].clone();
    }
    // (here last = det U or -det U, and U^-1 = right half / last: times last instead, the same for 1 and -1 alone)
    let v: Vec<BigInt> = (0..n * n).map(|k| &m[(k / n) * w + n + k % n] * &last).collect();
    let one = times(u, &v, n);
    (0..n * n).all(|k| if k % (n + 1) == 0 { one[k].is_one() } else { one[k].is_zero() }).then_some(v)
}
