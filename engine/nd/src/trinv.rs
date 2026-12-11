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
//!
//! Each column of X depends on U alone (column c reads only column c of X), so the columns can be computed in
//! separate calls: [`upper_inverse`] computes the last r columns of the inverse of U's leading n x n block, which
//! are those columns of the whole inverse above row n (and 0 below it). A caller then makes the inverse in pieces,
//! checking between them whether its computation was stopped, with the same bits as in one call.

/// Columns n - r to n - 1 of X = U^-1 for the upper triangle of the n x n `u` (leading dimension `ldu`,
/// column-major), into the n x r `x` (leading dimension `ldx`: x's column j is X's column n - r + j), in the module's
/// order; r = n is the whole inverse. The caller has checked the layout (r <= n), that the triangle is finite and that
/// no diagonal element is zero ([`crate::solve::solve`]'s upper-inverse mode).
pub fn upper_inverse(u: &[f64], n: usize, ldu: usize, x: &mut [f64], ldx: usize, r: usize) {
    for k in 0..r {
        let c = n - r + k;
        let col = k * ldx;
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
        upper_inverse(&a, k, ldu, &mut x, ldx, k);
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
            upper_inverse(&a, n, n, &mut x, n, n);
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

    /// In pieces (the last r columns of each leading block, as a caller that checks for Stop between them makes
    /// them): the same bits as in one call, every column, its rows below the block 0.
    #[test]
    fn in_pieces_the_same_bits() {
        let k = 70;
        let u = sample(k, 1e3);
        let a = column_major(&u, k);
        let mut whole = vec![f64::NAN; k * k];
        upper_inverse(&a, k, k, &mut whole, k, k);
        for cuts in [vec![0, 1, 2, 40, 70], vec![0, 70], vec![0, 13, 14, 63, 64, 65, 69, 70]] {
            let mut x = vec![f64::NAN; k * k];
            for w in cuts.windows(2) {
                let (c0, c1) = (w[0], w[1]);
                upper_inverse(&a, c1, k, &mut x[c0 * k..], k, c1 - c0);
                for c in c0..c1 {
                    for i in c1..k {
                        x[i + c * k] = 0.0;
                    }
                }
            }
            assert_eq!(x.iter().map(|v| v.to_bits()).collect::<Vec<_>>(), whole.iter().map(|v| v.to_bits()).collect::<Vec<_>>(), "{cuts:?}");
        }
    }
}
