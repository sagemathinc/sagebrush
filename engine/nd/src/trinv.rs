//! `nd::trinv`: the inverse of an upper triangular U by column-by-column back substitution, unblocked and in one
//! fixed order (the inverse R's chol2inv() takes from its factor: Rill, lib/_rill/mat.py). Column c of X = U^-1,
//! rows c down to 0:
//!
//! ```text
//! x[c][c] = 1 / u[c][c]
//! x[i][c] = (0 - u[i][i+1] x[i+1][c] - ... - u[i][c] x[c][c]) / u[i][i]      (i < c; terms left to right)
//! ```
//!
//! Each step is one IEEE operation in that order: a product, then its subtraction from the running sum (never a
//! fused multiply-add), then the division. So the bits are the same as any implementation of these loops in
//! binary64 (Rill's Python substitution, which this replaces), at every size. In particular no term below the
//! diagonal is ever added (a blocked solve against the identity would add their +-0 products, and its other order
//! can overflow, or lose a cancelling term, where this one doesn't). Only the upper triangle of U is read; X's
//! strictly lower triangle is set to +0.

/// X = U^-1 for the upper triangle of the n x n `u` (leading dimension `ldu`, column-major), into the n x n `x`
/// (leading dimension `ldx`), in the module's order. The caller has checked the layout, that the triangle is
/// finite and that no diagonal element is zero ([`crate::solve::solve`]'s upper-inverse mode).
pub fn upper_inverse(u: &[f64], n: usize, ldu: usize, x: &mut [f64], ldx: usize) {
    for c in 0..n {
        let col = c * ldx;
        for i in (0..=c).rev() {
            let mut acc = if i == c { 1.0 } else { 0.0 };
            for j in i + 1..=c {
                let p = u[i + j * ldu] * x[j + col];
                acc -= p;
            }
            x[i + col] = acc / u[i + i * ldu];
        }
        for i in c + 1..n {
            x[i + col] = 0.0;
        }
    }
}

#[cfg(test)]
// (index loops on purpose: the reference is the Python substitution's own loops)
#[allow(clippy::needless_range_loop)]
mod tests {
    use super::upper_inverse;

    /// The same loops written as Rill's Python wrote them (rows of U, rows of X), for the comparison.
    fn reference(u: &[Vec<f64>]) -> Vec<Vec<f64>> {
        let k = u.len();
        let mut inv = vec![vec![0.0; k]; k];
        for c in 0..k {
            for i in (0..=c).rev() {
                let mut acc = if i == c { 1.0 } else { 0.0 };
                for j in i + 1..=c {
                    acc -= u[i][j] * inv[j][c];
                }
                inv[i][c] = acc / u[i][i];
            }
        }
        inv
    }

    fn column_major(u: &[Vec<f64>], ld: usize) -> Vec<f64> {
        let k = u.len();
        let mut a = vec![f64::NAN; ld * k];
        for j in 0..k {
            for i in 0..k {
                // (below the diagonal: garbage the kernel must not read)
                a[i + j * ld] = if i <= j { u[i][j] } else { f64::NAN };
            }
        }
        a
    }

    fn check(u: &[Vec<f64>], ldu: usize, ldx: usize) {
        let k = u.len();
        let a = column_major(u, ldu);
        let mut x = vec![f64::NAN; ldx * k.max(1)];
        upper_inverse(&a, k, ldu, &mut x, ldx);
        let r = reference(u);
        for c in 0..k {
            for i in 0..k {
                let want = if i <= c { r[i][c] } else { 0.0 };
                assert_eq!(x[i + c * ldx].to_bits(), want.to_bits(), "({i}, {c}) of {k}");
            }
            for i in k..ldx {
                // (the padding rows untouched)
                assert!(x[i + c * ldx].is_nan());
            }
        }
    }

    /// A deterministic upper triangle: entries of mixed sign and scale, from a fixed integer sequence.
    fn sample(k: usize, scale: f64) -> Vec<Vec<f64>> {
        let mut u = vec![vec![0.0; k]; k];
        let mut s: u64 = 0x9e37_79b9_7f4a_7c15;
        for j in 0..k {
            for i in 0..=j {
                s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                let v = ((s >> 11) as f64 / (1u64 << 53) as f64 - 0.5) * scale;
                u[i][j] = if i == j { 2.0 + v.abs() } else { v };
            }
        }
        u
    }

    #[test]
    fn the_substitutions_bits_at_every_size_and_layout() {
        for k in [0, 1, 2, 3, 7, 16, 63, 64, 65, 100] {
            for scale in [1.0, 1e-3, 1e150] {
                let u = sample(k, scale);
                check(&u, k.max(1), k.max(1));
                check(&u, k + 3, k + 5);
            }
        }
    }

    /// The two factors whose inverse a blocked triangular solve gets wrong (Rill's corpus, rill-tests/mat/test_8.R
    /// chol2inv-engine-huge-entries and chol2inv-cancellation): here every entry is the substitution's.
    #[test]
    fn huge_entries_and_cancellation() {
        for n in [63, 64, 65, 80] {
            let mut u: Vec<Vec<f64>> = (0..n).map(|i| (0..n).map(|j| if i == j { 1.0 } else { 0.0 }).collect()).collect();
            for (j, v) in [1e308, -1e308, 1e308, 1e308].into_iter().enumerate() {
                u[0][j] = v;
            }
            u[1][3] = -1.0;
            u[2][3] = -1.0;
            check(&u, n, n);
            let a = column_major(&u, n);
            let mut x = vec![0.0; n * n];
            upper_inverse(&a, n, n, &mut x, n);
            assert_eq!(x.iter().filter(|v| !v.is_finite()).count(), 0, "n = {n}");
        }
        let n = 64;
        let a54 = (1u64 << 54) as f64;
        let mut u: Vec<Vec<f64>> = (0..n).map(|i| (0..n).map(|j| if i == j { 1.0 } else { 0.0 }).collect()).collect();
        u[1][1] = a54;
        u[2][2] = a54;
        u[0][1] = a54;
        u[0][2] = -a54;
        u[0][3] = 1.0;
        u[1][4] = -a54;
        u[2][4] = -a54;
        u[3][4] = -1.0;
        check(&u, n, n);
    }
}
