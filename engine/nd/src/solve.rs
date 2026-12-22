//! `nd::solve`: X = A \ B for a square real A, one call (numerics-core P2b-2, design 2c8e55e8 §2), in one of two
//! modes ([`Mode`], the coordinator's ruling: fidelity first): **gesv** is LAPACK's dgesv as NumPy's `solve` calls
//! it: LU with partial pivoting whatever A is, no condition estimate; **MATLAB** is mldivide's: the steps below.
//!
//! 1. **One pass over A** ([`structure`]): that every entry is finite, the 1-norm, and the structure:
//!    diagonal, upper or lower triangular, or symmetric with a positive diagonal (a Cholesky candidate).
//!    The first asymmetry disables only the Cholesky candidate; the other checks run to the end.
//! 2. **Dispatch** (MATLAB's order): diagonal: each row of B divided by its diagonal element; triangular: the
//!    triangular solve; symmetric with a positive diagonal and n >= [`CHOL_MIN_N`]: Cholesky ([`crate::chol`]),
//!    and if it fails, LU on the untouched A; otherwise LU ([`crate::lu`]).
//! 3. **Report**: the status (solved, nearly singular: 0 < rcond < eps, singular: an exactly zero diagonal or
//!    pivot, with X holding what division by it gives; or not computed: an Inf or NaN in A or B), rcond from
//!    the factors ([`crate::cond`]) and the structure taken.

use crate::chol::{potrf, potrf_work_len, potrs, potrs_work_len};
use crate::cond::{asum, cond_work_len, diagcon, gecon, lower_col, pocon, trcon};
use crate::gemm::{scratch_len, span, Kernel};
use crate::lu::{getrf, getrf_work_len, getrs, getrs_work_len, laswp, nonfinite, trsm_upper, Refused};

/// Which solve [`solve`] does.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    /// LAPACK's dgesv (NumPy's `solve`): the finiteness check, then LU with partial pivoting whatever A's
    /// structure ([`crate::lu::solve`], bit for bit); no condition estimate (rcond NaN), structure General
    Gesv,
    /// MATLAB's mldivide: the structure pass, the dispatch and rcond from the factors
    Matlab,
    /// The last r columns of X = U^-1 for the upper triangle of A ([`crate::trinv`]: unblocked back substitution in
    /// one fixed order, R's chol2inv() in Rill): B is n x r (r <= n; r = n the whole inverse) and receives them,
    /// below each column's diagonal +0. Only A's upper triangle is read: an Inf or NaN in it is NonFinite and a zero
    /// on its diagonal Singular (the first), with nothing computed. No work, no pivots; rcond NaN (not estimated);
    /// structure Upper
    UpperInverse,
}

/// The structure [`solve`] found and solved by.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Structure {
    /// LU with partial pivoting
    General,
    /// division by the diagonal
    Diagonal,
    /// upper triangular: back substitution
    Upper,
    /// lower triangular: forward substitution
    Lower,
    /// symmetric with a positive diagonal, positive definite: Cholesky
    Spd,
    /// symmetric with a positive diagonal but not positive definite: Cholesky failed, then LU
    SpdFallback,
}

/// What [`solve`] found.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Status {
    /// solved; rcond is 0 or at least eps
    Solved,
    /// solved, but 0 < rcond < eps (MATLAB's "close to singular or badly scaled" warning)
    NearlySingular,
    /// an exactly zero diagonal element (diagonal, triangular) or LU pivot, the first in this column: X holds
    /// the Inf and NaN division by it gives (MATLAB's "singular to working precision"); rcond is 0
    Singular(usize),
    /// A or B has an Inf or NaN: nothing computed (rcond NaN)
    NonFinite,
}

/// [`solve`]'s result.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Report {
    pub status: Status,
    /// the 1-norm reciprocal condition estimate (MATLAB mode; Inf for n = 0); NaN when not estimated (gesv
    /// mode, or nothing computed)
    pub rcond: f64,
    pub structure: Structure,
}

/// What one pass over A found ([`structure`]).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Shape {
    pub finite: bool,
    /// ||A||_1, the largest column sum of |a|
    pub anorm: f64,
    /// no nonzero below the diagonal
    pub upper: bool,
    /// no nonzero above the diagonal
    pub lower: bool,
    /// symmetric with every diagonal element positive
    pub spd_candidate: bool,
}

/// The structure pass over the n x n A, column by column: the 1-norm (each column's |a| sum in [`asum`]'s order),
/// finiteness (branch-free: the sum of a - a is 0 exactly when every a is finite), the triangles' zeros (-0
/// counts as zero; each check stops once it has failed), and a positive diagonal; then, only if the diagonal is
/// positive, symmetry (a_ij == a_ji) by 16 x 16 tiles, stopping at the first difference. The first asymmetry
/// thus disables only the Cholesky candidate: every other check has already run to the end.
pub fn structure(a: &[f64], n: usize, lda: usize) -> Shape {
    let mut sh = Shape { finite: true, anorm: 0.0, upper: true, lower: true, spd_candidate: true };
    let mut bad = 0.0;
    for j in 0..n {
        let col = &a[j * lda..j * lda + n];
        let s = asum(col);
        bad += nonfinite(col);
        if s > sh.anorm {
            sh.anorm = s;
        }
        if sh.upper && col[j + 1..].iter().any(|&v| v != 0.0) {
            sh.upper = false;
        }
        if sh.lower && col[..j].iter().any(|&v| v != 0.0) {
            sh.lower = false;
        }
        if !(col[j] > 0.0) {
            sh.spd_candidate = false;
        }
    }
    sh.finite = bad == 0.0;
    sh.spd_candidate = sh.spd_candidate && symmetric(a, n, lda);
    sh
}

/// a_ij == a_ji for every i < j, by 16 x 16 tiles (column j's rows against row j's columns within a tile, both
/// cache-resident), stopping at the first difference.
fn symmetric(a: &[f64], n: usize, lda: usize) -> bool {
    const T: usize = 16;
    let mut jb = 0;
    while jb < n {
        let je = (jb + T).min(n);
        let mut ib = 0;
        while ib <= jb {
            let ie = (ib + T).min(n);
            for j in jb..je {
                for i in ib..ie.min(j) {
                    if a[i + j * lda] != a[j + i * lda] {
                        return false;
                    }
                }
            }
            ib += T;
        }
        jb = je;
    }
    true
}

/// MATLAB's warning threshold for rcond (eps).
const EPS: f64 = f64::EPSILON;

/// The smallest n at which a Cholesky candidate is solved by Cholesky; below it, LU, as MATLAB does (observed
/// MATLAB R2026b, 2026-11-22: for a dense symmetric positive definite A, `decomposition(A).Type` is 'lu' for
/// n <= 16 and 'chol' for n >= 17, and A\b is bit for bit that route's answer, at every n from 2 to 32 and at
/// 40, 64, 100 and 300; so [4 -2 1; -2 4 -2; 1 -2 4] \ [11; -16; 17] is exactly [1; -2; 3])
pub const CHOL_MIN_N: usize = 17;

/// The workspace [`solve`] needs for an n x n A and n x r B in `mode`: gesv's is [`crate::lu::solve_work_len`];
/// MATLAB's is n * n for the Cholesky factor (A stays untouched for the LU fallback), then the most any path
/// needs; `None` on overflow.
pub fn solve_work_len(mode: Mode, n: usize, r: usize) -> Option<usize> {
    if mode == Mode::Gesv {
        return crate::lu::solve_work_len(n, r);
    }
    if mode == Mode::UpperInverse {
        return Some(0);
    }
    let inner = [getrf_work_len(n, n)?, getrs_work_len(n, r)?, potrf_work_len(n)?, potrs_work_len(n, r)?, cond_work_len(n)?];
    n.checked_mul(n)?.checked_add(inner.into_iter().max()?)
}

/// x := L^-1 x for the lower triangle of `a` (leading dimension `lda`; unit diagonal when `unit`), by
/// column-oriented forward substitution with no step skipped: x_k divided by its diagonal element even when
/// x_k is 0, and x_k * l(i,k) subtracted even when x_k or l(i,k) is 0, so 0 / 0, 0 * Inf and their signs come
/// out as IEEE arithmetic gives them. MATLAB's results for a singular A are these (the observed MATLAB R2026b
/// corpus of 2026-11-21: [0 0; 0 0] \ [1; 1] is [Inf; NaN]); the fast routines skip a zero x_k, as the
/// reference BLAS does, and are kept for nonsingular A, where skipping changes no value.
fn lower_noskip(a: &[f64], lda: usize, n: usize, unit: bool, x: &mut [f64]) {
    for k in 0..n {
        if !unit {
            x[k] /= a[k + k * lda];
        }
        let xk = x[k];
        for i in k + 1..n {
            x[i] -= xk * a[i + k * lda];
        }
    }
}

/// x := U^-1 x for the upper triangle of `a` (non-unit), by column-oriented back substitution with no step
/// skipped, as [`lower_noskip`].
fn upper_noskip(a: &[f64], lda: usize, n: usize, x: &mut [f64]) {
    for k in (0..n).rev() {
        x[k] /= a[k + k * lda];
        let xk = x[k];
        for i in 0..k {
            x[i] -= xk * a[i + k * lda];
        }
    }
}

/// The first zero on A's diagonal.
fn zero_diagonal(a: &[f64], n: usize, lda: usize) -> Option<usize> {
    (0..n).find(|&i| a[i + i * lda] == 0.0)
}

/// [`Mode::UpperInverse`]: B := the last r columns of U^-1 (B n x r, r <= n), after the layout, finiteness of the
/// triangle and its diagonal.
fn upper_inverse(a: &[f64], n: usize, lda: usize, b: &mut [f64], r: usize, ldb: usize) -> Result<Report, Refused> {
    match (span(n, n, lda), span(n, r, ldb)) {
        (Some(na), Some(nb)) if r <= n && a.len() >= na && b.len() >= nb => {}
        _ => return Err(Refused::Layout),
    }
    let nothing = |status| Ok(Report { status, rcond: f64::NAN, structure: Structure::Upper });
    if (0..n).map(|j| nonfinite(&a[j * lda..j * lda + j + 1])).sum::<f64>() != 0.0 {
        return nothing(Status::NonFinite);
    }
    if let Some(k) = zero_diagonal(a, n, lda) {
        return nothing(Status::Singular(k));
    }
    crate::trinv::upper_inverse(a, n, lda, b, ldb, r);
    nothing(Status::Solved)
}

/// X = A \ B for the n x n A (leading dimension `lda`) and the n x r B (overwritten by X), in `mode`, as the
/// module describes. A is overwritten by its LU factors on the LU paths and left as it was on the others;
/// `ipiv` holds n pivots on the LU paths; `work` holds [`solve_work_len`] elements for the mode.
#[allow(clippy::too_many_arguments)]
pub fn solve(kern: Kernel, mode: Mode, a: &mut [f64], n: usize, lda: usize, b: &mut [f64], r: usize, ldb: usize, ipiv: &mut [usize], work: &mut [f64]) -> Result<Report, Refused> {
    if mode == Mode::Gesv {
        let status = match crate::lu::solve(kern, a, n, lda, b, r, ldb, ipiv, work)? {
            crate::lu::Status::Solved => Status::Solved,
            crate::lu::Status::Singular(k) => Status::Singular(k),
            crate::lu::Status::NonFinite => Status::NonFinite,
        };
        return Ok(Report { status, rcond: f64::NAN, structure: Structure::General });
    }
    if mode == Mode::UpperInverse {
        return upper_inverse(a, n, lda, b, r, ldb);
    }
    match (span(n, n, lda), span(n, r, ldb)) {
        (Some(na), Some(nb)) if a.len() >= na && b.len() >= nb => {}
        _ => return Err(Refused::Layout),
    }
    if ipiv.len() < n {
        return Err(Refused::Pivots);
    }
    match solve_work_len(mode, n, r) {
        Some(need) if work.len() >= need => {}
        _ => return Err(Refused::Work),
    }
    if n == 0 {
        return Ok(Report { status: Status::Solved, rcond: f64::INFINITY, structure: Structure::General });
    }
    let sh = structure(a, n, lda);
    if !sh.finite || (0..r).map(|j| nonfinite(&b[j * ldb..j * ldb + n])).sum::<f64>() != 0.0 {
        return Ok(Report { status: Status::NonFinite, rcond: f64::NAN, structure: Structure::General });
    }
    let (wa, rest) = work.split_at_mut(n * n);
    let (structure, singular, rcond) = if sh.upper && sh.lower {
        // diagonal: each row divided by its element; with a zero on the diagonal, MATLAB's forward
        // substitution instead, where an Inf or NaN reaches the later rows through their zero off-diagonal
        // elements (0 * Inf is NaN: [0 0; 0 0] \ [1; 1] is [Inf; NaN], not [Inf; Inf])
        let z = zero_diagonal(a, n, lda);
        for j in 0..r {
            let col = &mut b[j * ldb..j * ldb + n];
            if z.is_some() {
                lower_noskip(a, lda, n, false, col);
            } else {
                for i in 0..n {
                    col[i] /= a[i + i * lda];
                }
            }
        }
        (Structure::Diagonal, z, if z.is_some() { 0.0 } else { diagcon(a, n, lda, sh.anorm) })
    } else if sh.upper || sh.lower {
        let z = zero_diagonal(a, n, lda);
        if z.is_some() {
            // (a zero on the diagonal: substitution with no step skipped, MATLAB's Inf and NaN)
            for j in 0..r {
                let col = &mut b[j * ldb..j * ldb + n];
                if sh.upper {
                    upper_noskip(a, lda, n, col);
                } else {
                    lower_noskip(a, lda, n, false, col);
                }
            }
        } else if sh.upper {
            let (scratch, tmp) = rest.split_at_mut(scratch_len());
            trsm_upper(kern, a, lda, n, b, ldb, r, tmp, scratch);
        } else {
            for j in 0..r {
                lower_col(a, lda, n, &mut b[j * ldb..j * ldb + n]);
            }
        }
        let rc = if z.is_some() { 0.0 } else { trcon(a, n, lda, sh.upper, sh.anorm, rest) };
        (if sh.upper { Structure::Upper } else { Structure::Lower }, z, rc)
    } else {
        let mut chol = false;
        let try_chol = sh.spd_candidate && n >= CHOL_MIN_N;
        if try_chol {
            for j in 0..n {
                wa[j * n..(j + 1) * n].copy_from_slice(&a[j * lda..j * lda + n]);
            }
            if potrf(kern, wa, n, n, rest)?.is_none() {
                potrs(kern, wa, n, n, b, r, ldb, rest)?;
                chol = true;
            }
        }
        if chol {
            (Structure::Spd, None, pocon(wa, n, n, sh.anorm, rest))
        } else {
            let info = getrf(kern, a, n, n, lda, ipiv, rest)?;
            if info.is_some() {
                // (a zero pivot: P, then L^-1 and U^-1 with no step skipped, MATLAB's Inf and NaN: getrs skips a
                // zero x_k, so [1 2; 3 6] \ [1; 3] would give [1; 0] where MATLAB gives [NaN; NaN])
                laswp(b, ldb, r, ipiv, 0, n);
                for j in 0..r {
                    let col = &mut b[j * ldb..j * ldb + n];
                    lower_noskip(a, lda, n, true, col);
                    upper_noskip(a, lda, n, col);
                }
            } else {
                getrs(kern, a, n, lda, ipiv, b, r, ldb, rest)?;
            }
            let rc = if info.is_some() { 0.0 } else { gecon(a, n, lda, sh.anorm, rest) };
            (if try_chol { Structure::SpdFallback } else { Structure::General }, info, rc)
        }
    };
    let status = match singular {
        Some(k) => Status::Singular(k),
        None if rcond > 0.0 && rcond < EPS => Status::NearlySingular,
        None => Status::Solved,
    };
    Ok(Report { status, rcond, structure })
}

#[cfg(test)]
mod tests {
    extern crate std;
    use super::*;
    use crate::chol::tests::spd;
    use crate::gemm::tests::{fnv, seeded};
    use std::{vec, vec::Vec};

    const U: f64 = f64::EPSILON / 2.0;

    fn kernels() -> Vec<Kernel> {
        crate::chol::tests::kernels()
    }

    /// solve with fresh buffers; returns (X, report, A after)
    fn run(k: Kernel, a: &[f64], b: &[f64], n: usize, r: usize) -> (Vec<f64>, Report, Vec<f64>) {
        let mut a2 = a.to_vec();
        let mut x = b.to_vec();
        let mut ipiv = vec![0; n];
        let mut work = vec![0.0; solve_work_len(Mode::Matlab, n, r).unwrap()];
        let rep = solve(k, Mode::Matlab, &mut a2, n, n.max(1), &mut x, r, n.max(1), &mut ipiv, &mut work).unwrap();
        (x, rep, a2)
    }

    /// Pad a small SPD witness with an identity block and a zero right-hand side to exercise Cholesky.
    fn run_chol_witness(k: Kernel, a: &[f64], b: &[f64]) -> (Vec<f64>, Report) {
        let n = CHOL_MIN_N;
        let m = b.len();
        let mut padded = vec![0.0; n * n];
        let mut rhs = vec![0.0; n];
        for j in 0..m {
            padded[j * n..j * n + m].copy_from_slice(&a[j * m..(j + 1) * m]);
        }
        for i in m..n {
            padded[i * n + i] = 1.0;
        }
        rhs[..m].copy_from_slice(b);
        let (mut x, rep, _) = run(k, &padded, &rhs, n, 1);
        assert!(x[m..].iter().all(|&v| v == 0.0));
        x.truncate(m);
        (x, rep)
    }

    fn eta(a: &[f64], x: &[f64], b: &[f64], n: usize) -> f64 {
        let an = (0..n).map(|i| (0..n).map(|p| a[i + p * n].abs()).sum::<f64>()).fold(0.0, f64::max);
        let res = (0..n).map(|i| (b[i] - (0..n).map(|p| a[i + p * n] * x[p]).sum::<f64>()).abs()).fold(0.0, f64::max);
        let xn = x[..n].iter().fold(0.0f64, |m, v| m.max(v.abs()));
        let bn = b[..n].iter().fold(0.0f64, |m, v| m.max(v.abs()));
        res / (an * xn + bn)
    }

    fn upper_of(a: &[f64], n: usize) -> Vec<f64> {
        let mut u = a.to_vec();
        for j in 0..n {
            for i in j + 1..n {
                u[i + j * n] = 0.0;
            }
            u[j + j * n] += 4.0;
        }
        u
    }

    fn transpose(a: &[f64], n: usize) -> Vec<f64> {
        (0..n * n).map(|k| a[k / n + (k % n) * n]).collect()
    }

    /// Every structure is taken by its path and solves within the oracle, for every kernel and through each
    /// path's recursion; the structure and status reported.
    #[test]
    fn each_structure_takes_its_path_within_the_oracle() {
        for k in kernels() {
            for n in [1usize, 2, 17, 65, 130] {
                let g = seeded(n * n, &mut (n as u32 + 100));
                let b = seeded(n * 3, &mut 7);
                let up = upper_of(&g, n);
                let mut dg = vec![0.0; n * n];
                for i in 0..n {
                    dg[i + i * n] = 1.0 + i as f64;
                }
                let cases: Vec<(Vec<f64>, Structure)> = vec![
                    (dg, Structure::Diagonal),
                    (up.clone(), if n == 1 { Structure::Diagonal } else { Structure::Upper }),
                    (transpose(&up, n), if n == 1 { Structure::Diagonal } else { Structure::Lower }),
                    (spd(n, 9), if n == 1 { Structure::Diagonal } else if n < CHOL_MIN_N { Structure::General } else { Structure::Spd }),
                    (g.clone(), if n == 1 { Structure::Diagonal } else { Structure::General }),
                ];
                for (a, want) in cases {
                    let (x, rep, _) = run(k, &a, &b, n, 3);
                    assert_eq!(rep.structure, want, "{} n={n}", k.name());
                    assert!(matches!(rep.status, Status::Solved | Status::NearlySingular), "{} n={n} {want:?}: {rep:?}", k.name());
                    for j in 0..3 {
                        let e = eta(&a, &x[j * n..(j + 1) * n], &b[j * n..(j + 1) * n], n);
                        assert!(e <= 10.0 * n as f64 * U, "{} n={n} {want:?}: eta {e:e}", k.name());
                    }
                    assert!(rep.rcond > 0.0 && rep.rcond <= 1.0, "{want:?}: rcond {}", rep.rcond);
                }
            }
        }
    }

    /// Symmetric with a positive diagonal but indefinite: Cholesky fails and LU on the untouched A solves it
    /// (below [`CHOL_MIN_N`], LU without trying Cholesky: the same bits).
    #[test]
    fn an_indefinite_candidate_falls_back_to_lu() {
        for n in [2usize, 17, 40, 150] {
            // (diagonal 1/2, off-diagonal 1 + 0.1 s_ij symmetric: eigenvalues near -1/2 and n - 1/2: indefinite)
            let s = seeded(n * n, &mut 13);
            let mut a = vec![0.0; n * n];
            for j in 0..n {
                for i in 0..n {
                    a[i + j * n] = if i == j { 0.5 } else { 1.0 + 0.1 * s[i.min(j) + i.max(j) * n] };
                }
            }
            let b = seeded(n, &mut 14);
            let (x, rep, _) = run(Kernel::Scalar, &a, &b, n, 1);
            assert_eq!(rep.structure, if n < CHOL_MIN_N { Structure::General } else { Structure::SpdFallback }, "n={n}");
            assert!(eta(&a, &x, &b, n) <= 10.0 * n as f64 * U);
            // the same as LU alone, bit for bit (the fallback starts from A as it was)
            let mut a2 = a.clone();
            let mut y = b.clone();
            let mut ipiv = vec![0; n];
            let mut work = vec![0.0; crate::lu::solve_work_len(n, 1).unwrap()];
            crate::lu::solve(Kernel::Scalar, &mut a2, n, n, &mut y, 1, n, &mut ipiv, &mut work).unwrap();
            assert!(x.iter().zip(&y).all(|(p, q)| p.to_bits() == q.to_bits()));
        }
    }

    /// Near misses of each structure take the next path (the test review: structure near-misses).
    #[test]
    fn structure_near_misses() {
        let n = 6;
        let g = seeded(n * n, &mut 31);
        let up = upper_of(&g, n);
        // one tiny entry below the diagonal, at the last row: not upper, not lower: general
        let mut a = up.clone();
        a[(n - 1) + 0 * n] = 1e-300;
        assert_eq!(structure(&a, n, n).upper, false);
        assert_eq!(run(Kernel::Scalar, &a, &g[..n], n, 1).1.structure, Structure::General);
        // -0 below the diagonal is a zero: still upper
        let mut a = up.clone();
        a[(n - 1) + 0 * n] = -0.0;
        assert_eq!(run(Kernel::Scalar, &a, &g[..n], n, 1).1.structure, Structure::Upper);
        // diagonal except one entry above: upper; -0 off the diagonal: still diagonal
        let mut d = vec![0.0; n * n];
        for i in 0..n {
            d[i + i * n] = 2.0;
        }
        d[0 + (n - 1) * n] = -0.0;
        assert_eq!(run(Kernel::Scalar, &d, &g[..n], n, 1).1.structure, Structure::Diagonal);
        d[0 + (n - 1) * n] = 1e-300;
        assert_eq!(run(Kernel::Scalar, &d, &g[..n], n, 1).1.structure, Structure::Upper);
        // a lower triangle with one negative entry above the diagonal: not lower (nor upper): general
        let mut l = transpose(&up, n);
        l[1 + (n - 1) * n] = -0.25;
        assert_eq!(run(Kernel::Scalar, &l, &g[..n], n, 1).1.structure, Structure::General);
        // symmetric except the last pair: not a Cholesky candidate
        let mut s = spd(n, 32);
        s[(n - 2) + (n - 1) * n] += 1e-12;
        assert!(!structure(&s, n, n).spd_candidate);
        assert_eq!(run(Kernel::Scalar, &s, &g[..n], n, 1).1.structure, Structure::General);
        // symmetric with one non-positive diagonal entry (the last; or a -0): not a candidate
        let mut s = spd(n, 33);
        s[(n - 1) + (n - 1) * n] = -1.0;
        assert_eq!(run(Kernel::Scalar, &s, &g[..n], n, 1).1.structure, Structure::General);
        s[(n - 1) + (n - 1) * n] = -0.0;
        assert!(!structure(&s, n, n).spd_candidate);
        // the first asymmetry stops only the symmetry check: an Inf after it is still found, the norm still
        // counts every column, and a nonzero below the diagonal after it is still seen
        let mut t = up.clone();
        t[(n - 1) + (n - 1) * n] = f64::INFINITY;
        assert!(!structure(&t, n, n).finite);
        let mut t = up.clone();
        t[n - 1] = 0.5; // (row n-1, column 0: after the asymmetry at (0, 1))
        let sh = structure(&t, n, n);
        assert!(!sh.upper && !sh.lower && !sh.spd_candidate);
        let want = (0..n).map(|j| (0..n).map(|i| t[i + j * n].abs()).sum::<f64>()).fold(0.0, f64::max);
        assert_eq!(sh.anorm, want);
    }

    /// Singular structures: X has division's Inf and NaN, the first zero is reported, rcond is 0.
    #[test]
    fn singular_structures() {
        // diagonal: [1 0; 0 0] \ [1; 1] is [1; Inf]; \ [1; 0] is [1; NaN] (MATLAB's mldivide page)
        let a = [1.0, 0.0, 0.0, 0.0];
        let (x, rep, _) = run(Kernel::Scalar, &a, &[1.0, 1.0], 2, 1);
        assert_eq!((x[0], x[1], rep.status, rep.rcond, rep.structure), (1.0, f64::INFINITY, Status::Singular(1), 0.0, Structure::Diagonal));
        let (x, _, _) = run(Kernel::Scalar, &a, &[1.0, 0.0], 2, 1);
        assert!(x[0] == 1.0 && x[1].is_nan());
        // upper with a zero diagonal: Singular at its first zero, rcond 0
        let u = [1.0, 0.0, 0.0, 2.0, 0.0, 0.0, 3.0, 4.0, 0.0];
        let (_, rep, _) = run(Kernel::Scalar, &u, &[1.0, 1.0, 1.0], 3, 1);
        assert_eq!((rep.status, rep.rcond, rep.structure), (Status::Singular(1), 0.0, Structure::Upper));
        let (_, rep, _) = run(Kernel::Scalar, &transpose(&u, 3), &[1.0, 1.0, 1.0], 3, 1);
        assert_eq!((rep.status, rep.structure), (Status::Singular(1), Structure::Lower));
        // general with a zero pivot
        // (rows (1 2 3), (2 4 6), (0 1 5): the second is twice the first)
        let g = [1.0, 2.0, 0.0, 2.0, 4.0, 1.0, 3.0, 6.0, 5.0];
        let (_, rep, _) = run(Kernel::Scalar, &g, &[1.0, 1.0, 1.0], 3, 1);
        assert!(matches!(rep.status, Status::Singular(_)) && rep.rcond == 0.0 && rep.structure == Structure::General, "{rep:?}");
    }

    /// The nearly-singular decision on each path, flipping across a constructed pair: rcond = d / 3-ish just
    /// below and above eps (general: [1 1; 1/2 1/2 + d]; upper: [1 1; 0 d]; diagonal: diag(1, d)).
    #[test]
    fn nearly_singular_on_each_path() {
        let eps = f64::EPSILON;
        for (scale, below) in [(0.9, true), (1.1, false)] {
            let d = 3.0 * eps * scale;
            let (_, rep, _) = run(Kernel::Scalar, &[1.0, 0.5, 1.0, 0.5 + d], &[1.0, 1.0], 2, 1);
            assert_eq!((rep.structure, rep.status == Status::NearlySingular), (Structure::General, below), "{rep:?}");
            let d = 2.0 * eps * scale; // (upper [1 1; 0 d]: ||A||_1 = 1 + d, ||A^-1||_1 = 2 / d)
            let (_, rep, _) = run(Kernel::Scalar, &[1.0, 0.0, 1.0, d], &[1.0, 1.0], 2, 1);
            assert_eq!((rep.structure, rep.status == Status::NearlySingular), (Structure::Upper, below), "{rep:?}");
            let d = eps * scale;
            let (_, rep, _) = run(Kernel::Scalar, &[1.0, 0.0, 0.0, d], &[1.0, 1.0], 2, 1);
            assert_eq!((rep.structure, rep.status == Status::NearlySingular), (Structure::Diagonal, below), "{rep:?}");
            assert!((rep.rcond - d).abs() <= 2.0 * eps * d, "diagonal rcond is (1 / max |1/d_i|) / max |d_i|: {rep:?}");
        }
    }

    /// The SPD A = 2^-1018 (I + (P + P')/8) at n = 32 (P the cyclic shift), A \ 1: rcond as at scale 1, about 0.6
    /// (LAPACK's dpocon: 0x1.3333333333333p-1). Every solved entry is finite (at most about 7.3e306), but the
    /// alternating vector's absolute sum rounds past the largest double, and the infinite extra estimate made
    /// rcond 0.
    #[test]
    fn the_report_rcond_where_the_alternating_sum_overflows() {
        let n = 32;
        let mut c = vec![0.0; n * n];
        for i in 0..n {
            c[i + i * n] = 1.0;
            c[i + ((i + 1) % n) * n] = 0.125;
            c[(i + 1) % n + i * n] = 0.125;
        }
        let (_, base, _) = run(Kernel::Scalar, &c, &vec![1.0; n], n, 1);
        // (and at 2^-1019, where LAPACK's dpocon gives 0 by its scaling guard, which mldivide's estimate does not
        // take: #2361)
        for k in [1018, 1019] {
            let a: Vec<f64> = c.iter().map(|v| v * 2.0f64.powi(-k)).collect();
            let (x, rep, _) = run(Kernel::Scalar, &a, &vec![1.0; n], n, 1);
            assert_eq!((rep.status, rep.structure), (Status::Solved, Structure::Spd), "2^-{k}: {rep:?}");
            assert!((rep.rcond - base.rcond).abs() <= 4.0 * f64::EPSILON && (rep.rcond - 0.6).abs() < 1e-12, "2^-{k}: {rep:?} vs {base:?}");
            assert!(x.iter().all(|v| v.is_finite()));
        }
    }

    /// [f64::MAX] \ [1]: rcond is 1 (the estimate 2^-1024 has no finite reciprocal; it once came out Infinity)
    #[test]
    fn the_report_rcond_of_the_largest_double_is_1() {
        let (x, rep, _) = run(Kernel::Scalar, &[f64::MAX], &[1.0], 1, 1);
        assert_eq!((rep.status, rep.structure, rep.rcond), (Status::Solved, Structure::Diagonal, 1.0), "{rep:?}");
        assert_eq!(x, [1.0 / f64::MAX]);
    }

    /// An estimate that overflows (A graded by 10^+-150 on both sides): rcond is 0 and the solve is Solved,
    /// not NearlySingular (the Python warning needs 0 < rcond < eps).
    #[test]
    fn an_overflowing_estimate_gives_rcond_zero_and_solved() {
        let n = 8;
        let g = seeded(n * n, &mut 51);
        let d: Vec<f64> = (0..n).map(|i| 10f64.powf(-150.0 + 300.0 * i as f64 / (n - 1) as f64)).collect();
        let a: Vec<f64> = (0..n * n).map(|k| d[k % n] * g[k] * d[k / n]).collect();
        let (_, rep, _) = run(Kernel::Scalar, &a, &g[..n], n, 1);
        assert_eq!((rep.structure, rep.status, rep.rcond), (Structure::General, Status::Solved, 0.0), "{rep:?}");
    }

    /// Audit B157's MATLAB-mode witnesses, through the public solve, on every kernel:
    /// - #3: diag(2^-1074, 1) \ [2^-1074, 1] is [1, 1] with rcond 2^-1074 and the nearly-singular status (it was
    ///   rcond 0, Solved); the largest f64 alone has rcond 1 (it was Inf);
    /// - #2: [[1, 0, 1], [0, 1, 1], [1, 1, 6]] \ h [1, 1, 1] (h = 2^1023) is [5h/4, 5h/4, -h/4] by Cholesky, rcond
    ///   1/14 (it was [NaN, +Inf, -Inf] and Solved);
    /// - #5: [[1, 1], [0, 0]] \ [1, 0] (upper) and [[0, 0], [1, 1]] \ [0, 1] (lower) are [NaN, NaN], singular at
    ///   their zero diagonal (they were [1, 0] and [0, 1]);
    /// - #1: the order-65 overflowing LU update gives the last unit vector, Solved.
    #[test]
    fn the_audits_witnesses_in_matlab_mode() {
        let h = 2f64.powi(1023);
        let t = 5e-324;
        for k in kernels() {
            let (x, rep, _) = run(k, &[t, 0.0, 0.0, 1.0], &[t, 1.0], 2, 1);
            assert_eq!((x[0], x[1]), (1.0, 1.0));
            assert_eq!((rep.structure, rep.status, rep.rcond), (Structure::Diagonal, Status::NearlySingular, t), "{rep:?}");
            let (x, rep, _) = run(k, &[f64::MAX], &[f64::MAX], 1, 1);
            assert_eq!((x[0], rep.status, rep.rcond), (1.0, Status::Solved, 1.0), "{rep:?}");
            let a = [1.0, 0.0, 1.0, 0.0, 1.0, 1.0, 1.0, 1.0, 6.0];
            let (x, rep) = run_chol_witness(k, &a, &[h, h, h]);
            assert_eq!(x, vec![1.25 * h, 1.25 * h, -0.25 * h], "{}", k.name());
            assert_eq!((rep.structure, rep.status), (Structure::Spd, Status::Solved));
            assert!((rep.rcond - 1.0 / 14.0).abs() <= 1e-15, "{rep:?}");
            let (x, rep, _) = run(k, &[1.0, 0.0, 1.0, 0.0], &[1.0, 0.0], 2, 1);
            assert!(x.iter().all(|v| v.is_nan()), "{}: {x:?}", k.name());
            assert_eq!((rep.structure, rep.status, rep.rcond), (Structure::Upper, Status::Singular(1), 0.0));
            let (x, rep, _) = run(k, &[0.0, 1.0, 0.0, 1.0], &[0.0, 1.0], 2, 1);
            assert!(x.iter().all(|v| v.is_nan()), "{}: {x:?}", k.name());
            assert_eq!((rep.structure, rep.status), (Structure::Lower, Status::Singular(0)));
            let n = 65;
            let mut a = vec![0.0; n * n];
            for i in 0..n {
                a[i + i * n] = 1.0;
            }
            a[n - 1] = 1.0;
            a[(n - 1) + n] = 1.0;
            a[(n - 1) * n] = h;
            a[1 + (n - 1) * n] = h;
            a[(n - 1) + (n - 1) * n] = h;
            let b = a[(n - 1) * n..].to_vec();
            let (x, rep, _) = run(k, &a, &b, n, 1);
            assert_eq!((rep.structure, rep.status), (Structure::General, Status::Solved), "{rep:?}");
            assert!(x[..n - 1].iter().all(|&v| v == 0.0) && x[n - 1] == 1.0, "{}: {:?}", k.name(), &x[..3]);
        }
    }

    /// The review of B157's MATLAB-mode witnesses (r0400), every kernel:
    /// - #1: blockdiag(25/64, 1, [[1, 1], [1, 2]]) \ [h, t, 0, 0] (h = 2^1023, t = 2^-1074) is [+Inf, t, 0, 0] by
    ///   Cholesky, as dpotrs and NumPy give it: the rescaled retry's B lost t to underflow ([+Inf, 0, 0, 0]);
    /// - #2: s [[1/2, -1], [0, 1/8]] \ [s/2, 0] has rcond 1/27 at s = 1 and s = h (the scaled estimate gave 0 at h).
    #[test]
    fn the_reviews_witnesses_in_matlab_mode() {
        let h = 2f64.powi(1023);
        let t = 5e-324;
        for k in kernels() {
            let mut a = vec![0.0; 16];
            a[0] = 25.0 / 64.0;
            a[5] = 1.0;
            a[10] = 1.0;
            a[11] = 1.0;
            a[14] = 1.0;
            a[15] = 2.0;
            let (x, rep) = run_chol_witness(k, &a, &[h, t, 0.0, 0.0]);
            assert_eq!(x, vec![f64::INFINITY, t, 0.0, 0.0], "{}", k.name());
            assert_eq!(rep.structure, Structure::Spd);
            for s in [1.0, h] {
                let (x, rep, _) = run(k, &[0.5 * s, 0.0, -s, 0.125 * s], &[0.5 * s, 0.0], 2, 1);
                assert_eq!(x, vec![1.0, 0.0], "{} s = {s:e}", k.name());
                assert_eq!((rep.structure, rep.status, rep.rcond), (Structure::Upper, Status::Solved, 1.0 / 27.0), "s = {s:e}");
            }
        }
    }

    /// r0745 #1, MATLAB mode, every kernel: [[1, -h/64, -h], [0, h/256, -h/8], [0, 0, h/2]] \ [1, 0, 0] is [1, 0, 0]
    /// with rcond 0x0.13b13b13b13b1p-1022 (dtrcon's and NumPy's), not the scaled estimate's 0x0.1a41a41a41a42p-1022.
    #[test]
    fn a_top_of_range_triangle_keeps_its_rcond() {
        let h = 2f64.powi(1023);
        let a = [1.0, 0.0, 0.0, -h / 64.0, h / 256.0, 0.0, -h, -h / 8.0, h / 2.0];
        for k in kernels() {
            let (x, rep, _) = run(k, &a, &[1.0, 0.0, 0.0], 3, 1);
            assert_eq!(x, vec![1.0, 0.0, 0.0], "{}", k.name());
            assert_eq!((rep.structure, rep.rcond), (Structure::Upper, f64::from_bits(0x0001_3b13_b13b_13b1)), "{}", k.name());
        }
    }

    /// rcond exactly eps is not "nearly singular" (0 < rcond < eps, strictly; the test review G2): diag(1, eps) has
    /// ||A^-1||_1 = 1/eps = 2^52 exactly, so rcond = 2^-52 = eps exactly.
    #[test]
    fn rcond_exactly_eps_is_solved() {
        let (_, rep, _) = run(Kernel::Scalar, &[1.0, 0.0, 0.0, f64::EPSILON], &[1.0, 1.0], 2, 1);
        assert_eq!((rep.structure, rep.status, rep.rcond), (Structure::Diagonal, Status::Solved, f64::EPSILON), "{rep:?}");
    }

    #[test]
    fn empty_nonfinite_and_refused() {
        let mut work = vec![0.0; solve_work_len(Mode::Matlab, 4, 2).unwrap()];
        let rep = solve(Kernel::Scalar, Mode::Matlab, &mut [], 0, 1, &mut [], 0, 1, &mut [], &mut work).unwrap();
        assert_eq!((rep.status, rep.rcond), (Status::Solved, f64::INFINITY));
        // an Inf or NaN anywhere in A or B: nothing computed, A and B as they were
        let a0 = seeded(16, &mut 41);
        for (ai, bi, v) in [(Some(5), None, f64::NAN), (None, Some(7), f64::INFINITY), (Some(15), None, f64::NEG_INFINITY)] {
            let mut a = a0.clone();
            let mut b = seeded(8, &mut 42);
            if let Some(i) = ai {
                a[i] = v;
            }
            if let Some(i) = bi {
                b[i] = v;
            }
            let (a1, b1) = (a.clone(), b.clone());
            let mut ipiv = vec![0; 4];
            let rep = solve(Kernel::Scalar, Mode::Matlab, &mut a, 4, 4, &mut b, 2, 4, &mut ipiv, &mut work).unwrap();
            assert!(rep.status == Status::NonFinite && rep.rcond.is_nan());
            assert!(a.iter().zip(&a1).chain(b.iter().zip(&b1)).all(|(p, q)| p.to_bits() == q.to_bits()));
        }
        // refusals write nothing
        let mut a = a0.clone();
        let mut b = vec![1.0; 8];
        let mut ipiv = vec![0; 4];
        let need = solve_work_len(Mode::Matlab, 4, 2).unwrap();
        let k = Kernel::Scalar;
        for mode in [Mode::Matlab, Mode::Gesv] {
            let need = solve_work_len(mode, 4, 2).unwrap();
            assert_eq!(solve(k, mode, &mut a, 4, 4, &mut b, 2, 4, &mut ipiv, &mut work[..need - 1]), Err(Refused::Work));
            assert_eq!(solve(k, mode, &mut a, 4, 4, &mut b[..7], 2, 4, &mut ipiv, &mut work), Err(Refused::Layout));
            assert_eq!(solve(k, mode, &mut a[..15], 4, 4, &mut b, 2, 4, &mut ipiv, &mut work), Err(Refused::Layout));
            assert_eq!(solve(k, mode, &mut a, 4, 4, &mut b, 2, 4, &mut ipiv[..3], &mut work), Err(Refused::Pivots));
        }
        assert!(a == a0 && b.iter().all(|&v| v == 1.0));
        // (gesv's work is LU's, smaller than MATLAB mode's: enough for one, refused by the other)
        let g = solve_work_len(Mode::Gesv, 4, 2).unwrap();
        assert!(g < need);
        assert_eq!(solve(k, Mode::Matlab, &mut a, 4, 4, &mut b, 2, 4, &mut ipiv, &mut work[..g]), Err(Refused::Work));
        assert!(a == a0 && b.iter().all(|&v| v == 1.0));
        for mode in [Mode::Matlab, Mode::Gesv] {
            assert!(solve_work_len(mode, usize::MAX, 1).is_none() && solve_work_len(mode, 1 << 33, 1).is_none() && solve_work_len(mode, 4, usize::MAX).is_none());
        }
        // exactly enough work, with padded leading dimensions (n at least CHOL_MIN_N: the Cholesky path)
        let (n, r, lda, ldb) = (17usize, 2usize, 19usize, 18usize);
        let mut a = vec![0.0; lda * n];
        let g = spd(n, 43);
        for j in 0..n {
            a[j * lda..j * lda + n].copy_from_slice(&g[j * n..(j + 1) * n]);
        }
        let mut b = vec![9.0; ldb * r];
        let mut w = vec![0.0; solve_work_len(Mode::Matlab, n, r).unwrap()];
        let mut p = vec![0; n];
        let rep = solve(Kernel::Scalar, Mode::Matlab, &mut a, n, lda, &mut b, r, ldb, &mut p, &mut w).unwrap();
        assert_eq!(rep.structure, Structure::Spd);
        assert!(b[n..ldb].iter().all(|&v| v == 9.0), "B's padding untouched");
    }

    /// gesv mode is LU whatever A is, bit for bit lu::solve's (SOLVE_FNV's family), with no estimate: on the
    /// structured matrices too (a triangular or SPD A is solved by LU there, as NumPy's solve does).
    #[test]
    fn gesv_mode_is_lu_whatever_the_structure() {
        for k in kernels() {
            let n = 70;
            let g = seeded(n * n, &mut 61);
            let b = seeded(n * 2, &mut 62);
            let up = upper_of(&g, n);
            for a in [g.clone(), up.clone(), transpose(&up, n), spd(n, 63)] {
                let mut a1 = a.clone();
                let mut x = b.clone();
                let mut ipiv = vec![0; n];
                let mut work = vec![0.0; solve_work_len(Mode::Gesv, n, 2).unwrap()];
                let rep = solve(k, Mode::Gesv, &mut a1, n, n, &mut x, 2, n, &mut ipiv, &mut work).unwrap();
                assert!(rep.status == Status::Solved && rep.structure == Structure::General && rep.rcond.is_nan(), "{rep:?}");
                let mut a2 = a.clone();
                let mut y = b.clone();
                let mut w2 = vec![0.0; crate::lu::solve_work_len(n, 2).unwrap()];
                crate::lu::solve(k, &mut a2, n, n, &mut y, 2, n, &mut ipiv, &mut w2).unwrap();
                assert!(x.iter().zip(&y).chain(a1.iter().zip(&a2)).all(|(p, q)| p.to_bits() == q.to_bits()), "{}", k.name());
            }
            // a zero pivot and a non-finite input, reported as lu::solve does
            let mut z = g.clone();
            z[7 * n..8 * n].fill(0.0);
            let mut x = b.clone();
            let mut ipiv = vec![0; n];
            let mut work = vec![0.0; solve_work_len(Mode::Gesv, n, 2).unwrap()];
            assert_eq!(solve(k, Mode::Gesv, &mut z, n, n, &mut x, 2, n, &mut ipiv, &mut work).unwrap().status, Status::Singular(7));
            let mut q = g.clone();
            q[3] = f64::NAN;
            assert_eq!(solve(k, Mode::Gesv, &mut q, n, n, &mut x, 2, n, &mut ipiv, &mut work).unwrap().status, Status::NonFinite);
        }
    }

    /// The magic(8) golden fixture (real MATLAB, a recorded oracle output, sha256
    /// 25c3fb5b...; the test review's notes, the coordinator's ruling): A = magic(8), b = ones(8, 1). In MATLAB mode it takes
    /// the LU path (not symmetric, not triangular: the dispatch the fixture checks), its 8th pivot is exactly 0
    /// (rcond 0: singular, MATLAB's "Matrix is singular to working precision." is P2c's, from this status), and
    /// back substitution goes through it: x(1:5) NaN (isnan only: MATLAB's display shows no NaN bits), x(6) =
    /// +Inf and x(7) = -Inf exactly, x(8) within MATLAB's short format's -0.0312: [-0.03125, -0.03115).
    #[test]
    fn magic8_matches_matlab() {
        // (MATLAB's magic(8), column by column)
        let a: Vec<f64> = [
            [64, 9, 17, 40, 32, 41, 49, 8],
            [2, 55, 47, 26, 34, 23, 15, 58],
            [3, 54, 46, 27, 35, 22, 14, 59],
            [61, 12, 20, 37, 29, 44, 52, 5],
            [60, 13, 21, 36, 28, 45, 53, 4],
            [6, 51, 43, 30, 38, 19, 11, 62],
            [7, 50, 42, 31, 39, 18, 10, 63],
            [57, 16, 24, 33, 25, 48, 56, 1],
        ]
        .iter()
        .flatten()
        .map(|&v| f64::from(v))
        .collect();
        for k in kernels() {
            let (x, rep, _) = run(k, &a, &[1.0; 8], 8, 1);
            assert_eq!(rep.structure, Structure::General, "{}: magic(8) is solved by LU", k.name());
            assert!(matches!(rep.status, Status::Singular(_)) && rep.rcond == 0.0, "{}: {rep:?}", k.name());
            assert!(x[..5].iter().all(|v| v.is_nan()), "{}: {x:?}", k.name());
            assert_eq!((x[5], x[6]), (f64::INFINITY, f64::NEG_INFINITY), "{}: {x:?}", k.name());
            assert!(x[7] >= -0.03125 && x[7] < -0.03115, "{}: x(8) = {}", k.name(), x[7]);
        }
    }

    /// The per-structure bit pins (the triangular and Cholesky paths; the general path is lu's SOLVE_FNV):
    /// seeded 120 x 120 systems, 3 right-hand sides, per kernel family.
    pub(crate) const PATHS_FNV: u64 = 0xb95a3f8a53a7c959;
    pub(crate) const PATHS_FNV_FMA: u64 = 0x1a90e20c9e1608b5;

    pub(crate) fn paths_fnv(k: Kernel) -> u64 {
        let (n, r) = (120, 3);
        let g = seeded(n * n, &mut 2031);
        let b = seeded(n * r, &mut 2032);
        let up = upper_of(&g, n);
        let mut all = Vec::new();
        for a in [up.clone(), transpose(&up, n), spd(n, 2033)] {
            let (x, rep, _) = run(k, &a, &b, n, r);
            all.extend_from_slice(&x);
            all.push(rep.rcond);
        }
        fnv(&all)
    }

    #[test]
    fn path_bits_per_family() {
        assert_eq!(paths_fnv(Kernel::Scalar), PATHS_FNV, "no-FMA family: {:#018x}", paths_fnv(Kernel::Scalar));
        assert_eq!(paths_fnv(Kernel::ScalarFma), PATHS_FNV_FMA, "FMA family: {:#018x}", paths_fnv(Kernel::ScalarFma));
        #[cfg(target_arch = "x86_64")]
        if let Some(k) = crate::micro::Avx2Fma::detect() {
            assert_eq!(paths_fnv(Kernel::Avx2Fma(k)), PATHS_FNV_FMA, "AVX2+FMA");
        }
        #[cfg(target_arch = "aarch64")]
        assert_eq!(paths_fnv(Kernel::Neon), PATHS_FNV_FMA, "NEON");
    }

    /// Singular A in MATLAB mode, as MATLAB R2026b Update 2 prints them (the observed MATLAB corpus of
    /// 2026-11-21 and its addendum, values and warnings only): no step of the substitutions is skipped, so 0 / 0 is NaN and
    /// 0 * Inf is NaN where the reference BLAS's skip of a zero x_k would leave 0. Each derivation below is
    /// partial-pivoting LU, or the triangular or diagonal route, in IEEE arithmetic. On every kernel.
    #[test]
    fn singular_systems_match_matlab() {
        let nan = f64::NAN;
        let inf = f64::INFINITY;
        // (A row-major for reading, B, the X MATLAB printed, the structure taken)
        let cases: [([f64; 4], [f64; 2], [f64; 2], Structure); 12] = [
            // rows swap, U = [2 4; 0 0], y = [2; 0]: x2 = 0/0, then x1 NaN (a Cholesky candidate, but 2 x 2: LU)
            ([1.0, 2.0, 2.0, 4.0], [1.0, 2.0], [nan, nan], Structure::General),
            // rows swap, y2 = 1 - (1/3) * 3 = 0 exactly: 0/0
            ([1.0, 2.0, 3.0, 6.0], [1.0, 3.0], [nan, nan], Structure::General),
            // no swap, y = [1; 1.5]: x2 = 1.5/0 = Inf, x1 = (1 - 4 Inf)/2 = -Inf
            ([2.0, 4.0, 1.0, 2.0], [1.0, 2.0], [-inf, inf], Structure::General),
            // upper: x2 = 1/0 = Inf, x1 = (1 - 2 Inf)/1 = -Inf
            ([1.0, 2.0, 0.0, 0.0], [1.0, 1.0], [-inf, inf], Structure::Upper),
            // upper: x2 = 0/0, x1 NaN
            ([1.0, 2.0, 0.0, 0.0], [1.0, 0.0], [nan, nan], Structure::Upper),
            // upper: x2 = 1/1 = 1, x1 = (1 - 1)/0 = 0/0 (the skip would give 0)
            ([0.0, 1.0, 0.0, 1.0], [1.0, 1.0], [nan, 1.0], Structure::Upper),
            // diagonal, forward substitution: x1 = 1/0 = Inf, x2 = (1 - 0 Inf)/0 = NaN
            ([0.0, 0.0, 0.0, 0.0], [1.0, 1.0], [inf, nan], Structure::Diagonal),
            ([0.0, 0.0, 0.0, 0.0], [0.0, 0.0], [nan, nan], Structure::Diagonal),
            // upper with a -0 pivot: x2 = 1, x1 = (0 - 1)/(-0) = +Inf
            ([-0.0, 1.0, 0.0, 1.0], [0.0, 1.0], [inf, 1.0], Structure::Upper),
            // lower: x1 = 0/0 = NaN, x2 = (1 - 1 NaN)/1 = NaN (the skip of a zero x1 would give [0; 1])
            ([0.0, 0.0, 1.0, 1.0], [0.0, 1.0], [nan, nan], Structure::Lower),
            // lower: x1 = 1/0 = Inf, x2 = (1 - 1 Inf)/1 = -Inf
            ([0.0, 0.0, 1.0, 1.0], [1.0, 1.0], [inf, -inf], Structure::Lower),
            // lower with its zero last: x1 = 1/1 = 1, x2 = (1 - 1)/0 = 0/0 = NaN
            ([1.0, 0.0, 1.0, 0.0], [1.0, 1.0], [1.0, nan], Structure::Lower),
        ];
        for k in kernels() {
            for (a, b, want, shape) in cases {
                let col = [a[0], a[2], a[1], a[3]];
                let (x, rep, _) = run(k, &col, &b, 2, 1);
                assert!(matches!(rep.status, Status::Singular(_)), "{}: {:?} {:?}", k.name(), a, rep);
                assert_eq!(rep.structure, shape, "{}: {:?}", k.name(), a);
                // (a NaN's sign is not meaningful: NaN compared as NaN, every other value bit for bit)
                for (g, w) in x.iter().zip(want) {
                    assert!(if w.is_nan() { g.is_nan() } else { g.to_bits() == w.to_bits() }, "{}: {:?} \\ {:?} gave {:?}, MATLAB {:?}", k.name(), a, b, x, want);
                }
            }
        }
    }

    /// LU's answer for the column-major A (n x n) and b, bit for bit lu::solve's.
    fn lu_route(k: Kernel, a: &[f64], b: &[f64], n: usize) -> Vec<f64> {
        let (mut a2, mut y, mut ipiv) = (a.to_vec(), b.to_vec(), vec![0; n]);
        let mut work = vec![0.0; crate::lu::solve_work_len(n, 1).unwrap()];
        crate::lu::solve(k, &mut a2, n, n, &mut y, 1, n, &mut ipiv, &mut work).unwrap();
        y
    }

    /// Cholesky's answer for the column-major SPD A (n x n) and b: potrf, then potrs.
    fn chol_route(k: Kernel, a: &[f64], b: &[f64], n: usize) -> Vec<f64> {
        let (mut f, mut y) = (a.to_vec(), b.to_vec());
        let mut work = vec![0.0; potrf_work_len(n).unwrap().max(potrs_work_len(n, 1).unwrap())];
        assert!(potrf(k, &mut f, n, n, &mut work).unwrap().is_none());
        potrs(k, &f, n, n, &mut y, 1, n, &mut work).unwrap();
        y
    }

    /// A dense symmetric positive definite A is solved by LU for n < 17 and by Cholesky from n = 17, as MATLAB
    /// R2026b does (observed 2026-11-22, values only: `decomposition(A).Type`, and A\b bit for bit that route's
    /// answer). The small systems come out exact in MATLAB, where Cholesky is an ulp off; at the switch, matrices
    /// whose two routes differ show which ran: Lehmer's (a_ij = min(i,j)/max(i,j)) and n I + ones(n), with
    /// b = A (1:n)'. For n I + ones(n), b is exact, and x is nearer MATLAB's x than the other route's is. On every kernel.
    #[test]
    fn small_spd_is_lu_and_large_is_cholesky_as_matlab() {
        for k in kernels() {
            // [4 -2 1; -2 4 -2; 1 -2 4] \ [11; -16; 17] is exactly [1; -2; 3] in MATLAB (Cholesky: 3feffffffffffffe ...)
            let (x, rep, _) = run(k, &[4.0, -2.0, 1.0, -2.0, 4.0, -2.0, 1.0, -2.0, 4.0], &[11.0, -16.0, 17.0], 3, 1);
            assert_eq!((rep.structure, x.clone()), (Structure::General, vec![1.0, -2.0, 3.0]), "{}", k.name());
            // [2 1; 1 2] \ [3; 3] is exactly [1; 1] in MATLAB
            let (x, rep, _) = run(k, &[2.0, 1.0, 1.0, 2.0], &[3.0, 3.0], 2, 1);
            assert_eq!((rep.structure, x.clone()), (Structure::General, vec![1.0, 1.0]), "{}", k.name());
            for n in [16usize, 17] {
                let lehmer: Vec<f64> = (0..n * n).map(|t| ((t % n).min(t / n) + 1) as f64 / ((t % n).max(t / n) + 1) as f64).collect();
                let shift: Vec<f64> = (0..n * n).map(|t| if t % n == t / n { n as f64 + 1.0 } else { 1.0 }).collect();
                for (name, a) in [("lehmer", lehmer), ("shift", shift)] {
                    let b: Vec<f64> = (0..n).map(|i| (0..n).map(|j| a[i + j * n] * (j + 1) as f64).sum()).collect();
                    let (lu, ch) = (lu_route(k, &a, &b, n), chol_route(k, &a, &b, n));
                    assert!(lu.iter().zip(&ch).any(|(p, q)| p.to_bits() != q.to_bits()), "{} {name}{n}: the routes agree, so the row proves nothing", k.name());
                    let (x, rep, _) = run(k, &a, &b, n, 1);
                    let (want, route) = if n < CHOL_MIN_N { (Structure::General, &lu) } else { (Structure::Spd, &ch) };
                    assert_eq!(rep.structure, want, "{} {name}{n}", k.name());
                    assert!(x.iter().zip(route).all(|(p, q)| p.to_bits() == q.to_bits()), "{} {name}{n}: not {want:?}'s answer", k.name());
                }
            }
            // MATLAB's x for n I + ones(n), n = 16 (LU) and n = 17 (Cholesky), as hex
            let shift16: [u64; 16] = [0x3ff0000000000000, 0x4000000000000000, 0x4008000000000000, 0x4010000000000001, 0x4014000000000001,
                0x4018000000000001, 0x401c000000000001, 0x4020000000000000, 0x4022000000000001, 0x4024000000000000, 0x4025ffffffffffff,
                0x4027ffffffffffff, 0x402a000000000000, 0x402c000000000000, 0x402e000000000000, 0x4030000000000000];
            let shift17: [u64; 17] = [0x3fefffffffffffef, 0x3ffffffffffffffa, 0x4007fffffffffffd, 0x4010000000000003, 0x4013ffffffffffff,
                0x4017fffffffffffd, 0x401c000000000006, 0x4020000000000000, 0x4022000000000001, 0x4023ffffffffffff, 0x4026000000000000,
                0x4028000000000001, 0x402a000000000001, 0x402c000000000002, 0x402dffffffffffff, 0x4030000000000000, 0x4031000000000000];
            for (n, want) in [(16usize, &shift16[..]), (17, &shift17[..])] {
                let a: Vec<f64> = (0..n * n).map(|t| if t % n == t / n { n as f64 + 1.0 } else { 1.0 }).collect();
                let b: Vec<f64> = (0..n).map(|i| (n * (n + 1) / 2 + n * (i + 1)) as f64).collect();
                let (x, _, _) = run(k, &a, &b, n, 1);
                // (MATLAB's LAPACK sums in its own order, so its bits are not ours even on the same route: the total
                // ulp distance from MATLAB's x shows the route instead. Here, n = 16: LU 1, Cholesky 21; n = 17:
                // Cholesky 6, LU 55; and no element more than 4 ulps away)
                let ulps = |y: &[f64]| y.iter().zip(want).map(|(v, &w)| v.to_bits().abs_diff(w)).sum::<u64>();
                let (lu, ch) = (lu_route(k, &a, &b, n), chol_route(k, &a, &b, n));
                let other = if n < CHOL_MIN_N { ulps(&ch) } else { ulps(&lu) };
                assert!(ulps(&x) < other, "{}: {n} I + ones({n}) \\ b is {} ulps from MATLAB's, the other route {other}", k.name(), ulps(&x));
                assert!(x.iter().zip(want).all(|(v, &w)| v.to_bits().abs_diff(w) <= 4), "{}: {n} I + ones({n}) \\ b: {x:?}", k.name());
            }
        }
    }

    /// A 3 x 3 lower triangle with a zero first pivot (the same corpus addendum): x1 = 0/0 = NaN reaches every
    /// later row, [NaN; NaN; NaN].
    #[test]
    fn singular_lower_3x3_matches_matlab() {
        // ([0 0 0; 1 1 0; 1 1 1], column by column)
        let a = [0.0, 1.0, 1.0, 0.0, 1.0, 1.0, 0.0, 0.0, 1.0];
        for k in kernels() {
            let (x, rep, _) = run(k, &a, &[0.0, 1.0, 1.0], 3, 1);
            assert_eq!(rep.structure, Structure::Lower, "{}", k.name());
            assert!(matches!(rep.status, Status::Singular(0)), "{}: {:?}", k.name(), rep.status);
            assert!(x.iter().all(|v| v.is_nan()), "{}: {:?}", k.name(), x);
        }
    }

    /// A nonsingular diagonal or identity A keeps division's exact results and signed zeros (the corpus:
    /// [2 0; 0 3] \ [1; 1] is [0.5; 1/3], [1 0; 0 1] \ [-0; 0] is [-0; 0]).
    #[test]
    fn nonsingular_diagonal_exact() {
        for k in kernels() {
            let (x, rep, _) = run(k, &[2.0, 0.0, 0.0, 3.0], &[1.0, 1.0], 2, 1);
            assert_eq!(rep.structure, Structure::Diagonal);
            assert_eq!((x[0].to_bits(), x[1].to_bits()), (0x3fe0000000000000, 0x3fd5555555555555), "{}", k.name());
            let (x, _, _) = run(k, &[1.0, 0.0, 0.0, 1.0], &[-0.0, 0.0], 2, 1);
            assert_eq!((x[0].to_bits(), x[1].to_bits()), (0x8000000000000000, 0), "{}", k.name());
        }
    }

    /// Large singular systems (n = 100, past the small-block sizes) take the substitution with no step
    /// skipped too: an upper triangle with a zero at position 50 gives the trailing rows as the nonsingular
    /// block's solve and every row from 50 up non-finite; LU of a matrix with a repeated row gives no finite
    /// entry. The same bits on every kernel.
    #[test]
    fn large_singular_no_skip() {
        let n = 100;
        let mut u = seeded(n * n, &mut 7);
        for j in 0..n {
            for i in j + 1..n {
                u[i + j * n] = 0.0;
            }
            u[j + j * n] = 4.0 + u[j + j * n].abs();
        }
        u[50 + 50 * n] = 0.0;
        let b = seeded(n, &mut 8);
        let mut first: Option<Vec<u64>> = None;
        for k in kernels() {
            let (x, rep, _) = run(k, &u, &b, n, 1);
            assert_eq!(rep.structure, Structure::Upper);
            assert!(matches!(rep.status, Status::Singular(50)), "{:?}", rep.status);
            assert!(x[51..].iter().all(|v| v.is_finite()), "{}: the rows below the zero stay finite", k.name());
            assert!(x[..=50].iter().all(|v| !v.is_finite()), "{}: the zero's row and every row above it", k.name());
            let bits: Vec<u64> = x.iter().map(|v| v.to_bits()).collect();
            match &first {
                None => first = Some(bits),
                Some(f) => assert_eq!(&bits, f, "{}: the same bits on every kernel", k.name()),
            }
        }
        // (A = L U exactly: L unit lower with entries in multiples of 1/4 within [-1/2, 1/2], U upper with
        // integers in [-4, 4] and 8 on its diagonal but a 0 at position 50. Every product and sum is exact,
        // and partial pivoting keeps the diagonal rows (|l| 8 < 8), so getrf meets an exact zero pivot at 50)
        let r1 = seeded(n * n, &mut 9);
        let r2 = seeded(n * n, &mut 11);
        let lo = |i: usize, j: usize| if i == j { 1.0 } else if i > j { (r1[i + j * n] * 4.0).round().clamp(-2.0, 2.0) / 4.0 } else { 0.0 };
        let up = |i: usize, j: usize| if i == j { if i == 50 { 0.0 } else { 8.0 } } else if i < j { (r2[i + j * n] * 8.0).round().clamp(-4.0, 4.0) } else { 0.0 };
        let mut g = vec![0.0; n * n];
        for j in 0..n {
            for i in 0..n {
                g[i + j * n] = (0..n).map(|q| lo(i, q) * up(q, j)).sum();
            }
        }
        let gb = seeded(n, &mut 10);
        let mut first: Option<Vec<u64>> = None;
        for k in kernels() {
            let (x, rep, _) = run(k, &g, &gb, n, 1);
            assert_eq!(rep.structure, Structure::General);
            assert!(matches!(rep.status, Status::Singular(50)), "{}: {:?}", k.name(), rep.status);
            assert!(x.iter().any(|v| !v.is_finite()), "{}: the zero pivot's Inf or NaN", k.name());
            let bits: Vec<u64> = x.iter().map(|v| if v.is_nan() { f64::NAN.to_bits() } else { v.to_bits() }).collect();
            match &first {
                None => first = Some(bits),
                Some(f) => assert_eq!(&bits, f, "{}: the same values on every kernel", k.name()),
            }
        }
    }

    /// The upper-inverse mode: B n x r, the last r columns (r <= n); only A's upper triangle read (NaN below it ignored); an Inf or NaN
    /// in the triangle or a zero on its diagonal computes nothing; otherwise trinv's bits, the same on every kernel.
    #[test]
    fn upper_inverse_mode() {
        let n = 5;
        let mut a = vec![f64::NAN; n * n];
        for j in 0..n {
            for i in 0..=j {
                a[i + j * n] = if i == j { 2.0 + i as f64 } else { (i * 7 + j) as f64 / 13.0 - 0.5 };
            }
        }
        let mut want = vec![f64::NAN; n * n];
        crate::trinv::upper_inverse(&a, n, n, &mut want, n, n);
        for k in kernels() {
            let mut b = vec![f64::NAN; n * n];
            let rep = solve(k, Mode::UpperInverse, &mut a.clone(), n, n, &mut b, n, n, &mut [], &mut []).unwrap();
            assert_eq!(rep.status, Status::Solved);
            assert_eq!(rep.structure, Structure::Upper);
            assert!(rep.rcond.is_nan());
            assert_eq!(b.iter().map(|v| v.to_bits()).collect::<Vec<_>>(), want.iter().map(|v| v.to_bits()).collect::<Vec<_>>());
            // (the last 2 columns alone: X's last 2; more columns than n: refused)
            let mut b2 = vec![f64::NAN; n * 2];
            assert_eq!(solve(k, Mode::UpperInverse, &mut a.clone(), n, n, &mut b2, 2, n, &mut [], &mut []).unwrap().status, Status::Solved);
            assert_eq!(b2.iter().map(|v| v.to_bits()).collect::<Vec<_>>(), want[(n - 2) * n..].iter().map(|v| v.to_bits()).collect::<Vec<_>>());
            assert_eq!(solve(k, Mode::UpperInverse, &mut a.clone(), n, n, &mut vec![0.0; n * (n + 1)], n + 1, n, &mut [], &mut []), Err(Refused::Layout));
            assert_eq!(solve(k, Mode::UpperInverse, &mut a.clone(), n, n, &mut b[..n * n - 1], n, n, &mut [], &mut []), Err(Refused::Layout));
            for (at, v, status) in [(2 + 3 * n, f64::INFINITY, Status::NonFinite), (3 + 3 * n, f64::NAN, Status::NonFinite), (2 + 2 * n, 0.0, Status::Singular(2))] {
                let mut a2 = a.clone();
                a2[at] = v;
                let mut b2 = vec![7.0; n * n];
                let rep = solve(k, Mode::UpperInverse, &mut a2, n, n, &mut b2, n, n, &mut [], &mut []).unwrap();
                assert_eq!(rep.status, status);
                assert!(b2.iter().all(|&v| v == 7.0), "nothing written");
            }
        }
        assert_eq!(solve_work_len(Mode::UpperInverse, 1 << 40, 1 << 40), Some(0));
    }
}
