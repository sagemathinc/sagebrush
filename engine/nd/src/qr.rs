//! Householder QR, blocked (LAPACK's dgeqrf, dorgqr and dormqr; Bischof and Van Loan 1987, Schreiber and Van Loan
//! 1989, the panel split again as in Elmroth and Gustavson 2000): A = Q R, Q = H_1 H_2 ... H_k, k = min(m, n), in
//! LAPACK's storage and signs: R on and above A's diagonal, each reflector's vector below it (its leading 1 not
//! stored), tau beside; R's diagonal is -sign(alpha) times a norm, and a column already zero below the diagonal
//! gets tau = 0 and keeps its sign.
//!
//! [`geqrf`] takes [`QR_NB`] columns at a time: the panel factored by [`PANEL_NB`] columns unblocked ([`larfg`],
//! [`larf`]), each such block applied to the rest of the panel, then the panel's block reflector to the columns
//! right of it ([`Block::apply`], on the GEMM layer). [`orgqr`] forms Q's first columns from the last block to the
//! first; [`ormqr`] applies Q or Q' to a matrix.
//!
//! Range: a matrix whose largest entry is so large that a column's norm or a product could overflow, or so small
//! that products would underflow, is scaled by a power of two first and R scaled back (V and tau don't change). It
//! is scaled no further than that needs, so the small columns of a badly graded matrix keep their digits.
//!
//! Determinism: [`crate::reflect`]'s. One thread; the trailing update is by independent columns.

use crate::gemm::{scratch_len, span, Kernel};
use crate::lu::Refused;
use crate::reflect::{apply_len, block_len, larf, larfg, scale, Block};
use crate::scale::ilogb;

/// The panel's columns.
pub const QR_NB: usize = 32;
/// The columns factored unblocked, inside a panel.
const PANEL_NB: usize = 8;

/// The workspace [`geqrf`], [`orgqr`] and [`ormqr`] need for an A of m rows; `None` on overflow: a GEMM scratch, a
/// block reflector of [`QR_NB`] columns and the products of its application.
pub fn qr_work_len(m: usize) -> Option<usize> {
    block_len(m, QR_NB)?.checked_add(apply_len(QR_NB))?.checked_add(scratch_len())
}

/// `work` as (the block's memory, the application's, the GEMM scratch), checked against [`qr_work_len`].
fn split(work: &mut [f64], m: usize) -> Result<(&mut [f64], &mut [f64], &mut [f64]), Refused> {
    match qr_work_len(m) {
        Some(need) if work.len() >= need => {}
        _ => return Err(Refused::Work),
    }
    let (scratch, rest) = work.split_at_mut(scratch_len());
    let (w, blk) = rest.split_at_mut(apply_len(QR_NB));
    Ok((blk, w, scratch))
}

fn holds(a: &[f64], m: usize, n: usize, lda: usize) -> Result<(), Refused> {
    match span(m, n, lda) {
        Some(need) if a.len() >= need => Ok(()),
        _ => Err(Refused::Layout),
    }
}

/// Unblocked QR of the m x n `a` (dgeqr2): each column's reflector, applied to the columns right of it.
#[inline(always)]
fn geqr2(a: &mut [f64], lda: usize, m: usize, n: usize, tau: &mut [f64]) {
    for (j, t) in tau.iter_mut().enumerate().take(m.min(n)) {
        let (left, right) = a[j * lda + j..].split_at_mut((m - j).max(if j + 1 < n { lda } else { 0 }));
        let col = &mut left[..m - j];
        *t = larfg(col);
        larf(&col[1..], *t, right, lda, n - j - 1);
    }
}

/// [`geqr2`] on `kern`'s CPU: compiled for AVX2 where `kern` holds its proof, the same bits
/// ([`crate::micro::Avx2Fma::avx2`]).
fn geqr2_on(kern: Kernel, a: &mut [f64], lda: usize, m: usize, n: usize, tau: &mut [f64]) {
    #[cfg(target_arch = "x86_64")]
    if let Kernel::Avx2Fma(k) = kern {
        return k.avx2(|| geqr2(a, lda, m, n, tau));
    }
    let _ = kern;
    geqr2(a, lda, m, n, tau)
}

/// The blocked factorization by `nb` columns, each panel by [`PANEL_NB`].
#[allow(clippy::too_many_arguments)]
fn factor(kern: Kernel, a: &mut [f64], lda: usize, m: usize, n: usize, tau: &mut [f64], nb: usize, blk: &mut [f64], w: &mut [f64], scratch: &mut [f64]) {
    if nb <= PANEL_NB && n <= nb {
        return geqr2_on(kern, a, lda, m, n, tau);
    }
    let k = m.min(n);
    let mut j = 0;
    while j < k {
        let jb = nb.min(k - j);
        let (left, right) = a[j * lda..].split_at_mut((jb * lda).min((n - j - 1) * lda + m));
        let (panel, tau) = (&mut left[j..], &mut tau[j..j + jb]);
        factor(kern, panel, lda, m - j, jb, tau, PANEL_NB, blk, w, scratch);
        if j + jb < n {
            let b = Block::new(kern, panel, lda, m - j, jb, tau, blk, scratch);
            b.apply(kern, true, &mut right[j..], lda, n - j - jb, w, scratch);
        }
        j += jb;
    }
}

/// A = Q R of the m x n `a` (leading dimension `lda`), in place, `tau` the min(m, n) scalars (dgeqrf). Returns
/// false, having written nothing, where A has an Inf or a NaN (the caller's unblocked loop shows how they spread).
pub fn geqrf(kern: Kernel, a: &mut [f64], m: usize, n: usize, lda: usize, tau: &mut [f64], work: &mut [f64]) -> Result<bool, Refused> {
    holds(a, m, n, lda)?;
    let k = m.min(n);
    if tau.len() < k {
        return Err(Refused::Pivots);
    }
    let (blk, w, scratch) = split(work, m)?;
    if k == 0 {
        return Ok(true);
    }
    let Some(big) = largest(a, m, n, lda) else { return Ok(false) };
    // (a reflector has ||v||^2 <= 2, so every partial sum is within a small multiple of sqrt(m) times the largest entry:
    // far below 2^1020 from 2^1000. Scaling down no further keeps a column near 1e-300 beside one near 1e300)
    let e = match ilogb(big) {
        Some(b) if b > 1000 => b - 1000,
        Some(b) if b < -400 => b,
        _ => 0,
    };
    if e != 0 {
        (0..n).for_each(|j| scale(&mut a[j * lda..j * lda + m], -e));
    }
    factor(kern, a, lda, m, n, tau, QR_NB, blk, w, scratch);
    if e != 0 {
        (0..n).for_each(|j| scale(&mut a[j * lda..j * lda + m.min(j + 1)], e));
    }
    Ok(true)
}

/// The largest magnitude in the m x n `a`; `None` if it has an Inf or a NaN.
fn largest(a: &[f64], m: usize, n: usize, lda: usize) -> Option<f64> {
    let mut big = 0.0;
    for j in 0..n {
        for &v in a.get(j * lda..j * lda + m)? {
            let v = v.abs();
            if v > big {
                big = v;
            } else if v.is_nan() {
                return None;
            }
        }
    }
    (big < f64::INFINITY).then_some(big)
}

/// Q's first `nq` columns (k <= nq <= m) in `q`, from [`geqrf`]'s k reflectors in the m x k `a` (dorgqr).
#[allow(clippy::too_many_arguments)]
pub fn orgqr(kern: Kernel, a: &[f64], m: usize, k: usize, lda: usize, tau: &[f64], q: &mut [f64], nq: usize, ldq: usize, work: &mut [f64]) -> Result<(), Refused> {
    holds(a, m, k, lda)?;
    holds(q, m, nq, ldq)?;
    if tau.len() < k || k > nq || nq > m {
        return Err(Refused::Shape);
    }
    let (blk, w, scratch) = split(work, m)?;
    for j in k..nq {
        q[j * ldq..j * ldq + m].fill(0.0);
        q[j * ldq + j] = 1.0;
    }
    for j in (0..k).step_by(QR_NB).rev() {
        let jb = QR_NB.min(k - j);
        let b = Block::new(kern, &a[j * lda + j..], lda, m - j, jb, &tau[j..], blk, scratch);
        if j + jb < nq {
            b.apply(kern, false, &mut q[(j + jb) * ldq + j..], ldq, nq - j - jb, w, scratch);
        }
        b.first_columns(kern, &mut q[j * ldq + j..], ldq, w, scratch);
        (j..j + jb).for_each(|c| q[c * ldq..c * ldq + j].fill(0.0));
    }
    Ok(())
}

/// C := Q C, or Q' C (`trans`), for the m x nc C, from [`geqrf`]'s k reflectors in the m x k `a` (dormqr, left).
#[allow(clippy::too_many_arguments)]
pub fn ormqr(kern: Kernel, trans: bool, a: &[f64], m: usize, k: usize, lda: usize, tau: &[f64], c: &mut [f64], nc: usize, ldc: usize, work: &mut [f64]) -> Result<(), Refused> {
    holds(a, m, k, lda)?;
    holds(c, m, nc, ldc)?;
    if tau.len() < k || k > m {
        return Err(Refused::Shape);
    }
    let (blk, w, scratch) = split(work, m)?;
    if nc == 0 {
        return Ok(());
    }
    let blocks = k.div_ceil(QR_NB);
    for i in 0..blocks {
        // (Q' = H_k ... H_1: the first block first; Q the last)
        let j = QR_NB * if trans { i } else { blocks - 1 - i };
        let jb = QR_NB.min(k - j);
        let b = Block::new(kern, &a[j * lda + j..], lda, m - j, jb, &tau[j..], blk, scratch);
        b.apply(kern, trans, &mut c[j..], ldc, nc, w, scratch);
    }
    Ok(())
}

/// `nd_qr`'s ops ([`crate::boundary::QR_DESC_WORDS`]): 1 [`geqrf`]; 3 then [`orgqr`]; 5 then [`ormqr`] with Q'; 8
/// [`ormqr`] with Q alone. Returns false, having written nothing, where the A to factor (1, 3, 5) or the C to multiply
/// (5, 8) isn't finite. Op 8 takes A and tau as they are, unchecked: a NaN there reaches C, reported as done.
#[allow(clippy::too_many_arguments)]
pub fn run(kern: Kernel, op: u32, a: &mut [f64], m: usize, n: usize, lda: usize, tau: &mut [f64], c: &mut [f64], nc: usize, ldc: usize, work: &mut [f64]) -> Result<bool, Refused> {
    let k = m.min(n);
    if op >= 5 {
        holds(c, m, nc, ldc)?;
        if largest(c, m, nc, ldc).is_none() {
            return Ok(false);
        }
    }
    if op & 1 == 1 && !geqrf(kern, a, m, n, lda, tau, work)? {
        return Ok(false);
    }
    match op {
        3 => orgqr(kern, a, m, k, lda, tau, c, nc, ldc, work)?,
        5 | 8 => ormqr(kern, op == 5, a, m, k, lda, tau, c, nc, ldc, work)?,
        _ => {}
    }
    Ok(true)
}

#[cfg(test)]
pub(crate) mod tests {
    extern crate std;
    use super::*;
    use crate::gemm::tests::{fnv, seeded};
    use crate::scale::ldexp;
    use std::{format, string::String, vec, vec::Vec};

    const EPS: f64 = f64::EPSILON;

    fn kernels() -> Vec<Kernel> {
        #[allow(unused_mut)]
        let mut k = vec![Kernel::Scalar, Kernel::ScalarFma];
        #[cfg(target_arch = "x86_64")]
        k.extend(crate::micro::Avx2Fma::detect().map(Kernel::Avx2Fma));
        #[cfg(target_arch = "aarch64")]
        k.push(Kernel::Neon);
        k
    }

    struct Qr {
        a: Vec<f64>,
        tau: Vec<f64>,
        q: Vec<f64>,
    }

    /// The m x n `a0` factored, and Q's first nq columns formed, with padded columns (checked untouched), returned dense.
    fn factored(kern: Kernel, a0: &[f64], m: usize, n: usize, nq: usize) -> Qr {
        let (lda, ldq, k) = (m + 3, m + 1, m.min(n));
        let pad = |x: &[f64], cols: usize, ld: usize| {
            let mut p = vec![f64::NAN; ld * cols];
            (0..cols).for_each(|j| p[j * ld..j * ld + m].copy_from_slice(&x[j * m..(j + 1) * m]));
            p
        };
        let dense = |p: &[f64], cols: usize, ld: usize| {
            assert!((0..cols).all(|j| p[j * ld + m..(j + 1) * ld].iter().all(|v| v.is_nan())), "padding written");
            (0..cols).flat_map(|j| p[j * ld..j * ld + m].to_vec()).collect::<Vec<f64>>()
        };
        let (mut a, mut tau) = (pad(a0, n, lda), vec![f64::NAN; k]);
        let mut q = vec![f64::NAN; ldq * nq];
        // (the work and Q full of NaN: nothing is read before it is written)
        let mut work = vec![f64::NAN; qr_work_len(m).unwrap()];
        assert_eq!(geqrf(kern, &mut a, m, n, lda, &mut tau, &mut work), Ok(true));
        work.fill(f64::NAN);
        assert_eq!(orgqr(kern, &a, m, k, lda, &tau, &mut q, nq, ldq, &mut work), Ok(()));
        Qr { a: dense(&a, n, lda), tau, q: dense(&q, nq, ldq) }
    }

    /// (||x||_2, scaled) as (f, e), the norm f 2^e: no overflow or underflow.
    fn norm(x: &[f64]) -> (f64, i32) {
        let e = ilogb(x.iter().fold(0.0f64, |m, v| m.max(v.abs()))).unwrap_or(0);
        (x.iter().map(|&v| ldexp(v, -e)).map(|v| v * v).sum::<f64>().sqrt(), e)
    }

    /// The oracle, in plain loops: every column of A - Q R against its own column's norm (Householder QR is backward
    /// stable column by column, Higham 2002, theorem 19.4) and Q'Q - I, in units of max(m, n) eps; R's and V's place;
    /// tau (1 + v'v) = 2 for every reflector that isn't I.
    fn check(what: &str, a0: &[f64], m: usize, n: usize, nq: usize, f: &Qr) {
        let (k, unit) = (m.min(n), m.max(n).max(1) as f64 * EPS);
        for j in 0..n {
            let col = &a0[j * m..(j + 1) * m];
            let (cn, e) = norm(col);
            // (in the column's own scale)
            let mut r: Vec<f64> = col.iter().map(|&v| ldexp(v, -e)).collect();
            for p in 0..k.min(j + 1) {
                let rp = ldexp(f.a[p + j * m], -e);
                r.iter_mut().zip(&f.q[p * m..(p + 1) * m]).for_each(|(x, q)| *x -= rp * q);
            }
            // (gradual underflow: a few of the smallest subnormal per operation)
            let floor = ldexp(8.0 * (m + n) as f64, -1074 - e);
            let err = r.iter().map(|v| v * v).sum::<f64>().sqrt();
            assert!(err <= 4.0 * unit * cn + floor, "{what} {m}x{n}: column {j} off by {err:e} of {cn:e} 2^{e}");
        }
        let mut orth = 0.0f64;
        for i in 0..nq {
            for j in 0..=i {
                let s: f64 = f.q[i * m..(i + 1) * m].iter().zip(&f.q[j * m..(j + 1) * m]).map(|(x, y)| x * y).sum();
                orth += (s - f64::from(u8::from(i == j))).powi(2);
            }
        }
        assert!(orth.sqrt() <= 4.0 * unit, "{what} {m}x{n}: ||Q'Q - I|| = {:e}", orth.sqrt());
        for j in 0..k {
            let vv: f64 = f.a[j * m + j + 1..(j + 1) * m].iter().map(|v| v * v).sum();
            let t = f.tau[j];
            assert!(if t == 0.0 { vv == 0.0 } else { (t * (1.0 + vv) - 2.0).abs() <= 8.0 * unit }, "{what} {m}x{n}: tau[{j}] = {t}, v'v = {vv}");
            assert!((0.0..=2.0).contains(&t), "{what} {m}x{n}: tau[{j}] = {t}");
        }
    }

    /// The test matrices, by name (m x n, column-major).
    const KINDS: [&str; 13] = ["random", "graded", "deficient", "hilbert", "vandermonde", "columns 1e300 1e-300", "rows 1e150 1e-150", "huge", "columns 2^1015 1e-300", "tiny", "subnormal", "zero columns", "upper"];
    fn matrix(kind: &str, m: usize, n: usize) -> Vec<f64> {
        let mut a = seeded(m * n, &mut (1000 * m as u32 + n as u32));
        let r = n.div_ceil(2).min(7);
        for j in 0..n {
            for i in 0..m {
                let v = a[i + j * m];
                a[i + j * m] = match kind {
                    "random" => v,
                    "graded" => v * 10f64.powf(-16.0 * j as f64 / n.max(2) as f64),
                    // (rank r at most: column j is column j mod r times a power of two)
                    "deficient" if j >= r => a[i + (j % r) * m] * 0.5,
                    "hilbert" => 1.0 / (i + j + 1) as f64,
                    "vandermonde" => ((i + 1) as f64 / m as f64).powi(j as i32),
                    "columns 1e300 1e-300" => v * if j % 2 == 0 { 1e300 } else { 1e-300 },
                    "rows 1e150 1e-150" => v * if i % 2 == 0 { 1e150 } else { 1e-150 },
                    // (entries near 2^1015: a column's norm of up to 4096 of them is still finite)
                    "huge" => ldexp(v, 1016),
                    // (past the 2^1000 where the scaling starts: scaled to 1, the small columns would be lost)
                    "columns 2^1015 1e-300" => if j % 2 == 0 { ldexp(v, 1015) } else { v * 1e-300 },
                    "tiny" => v * 1e-300,
                    "subnormal" => v * 1e-310,
                    "zero columns" if j % 3 == 1 => 0.0,
                    "upper" if i > j => 0.0,
                    _ => v,
                };
            }
        }
        a
    }

    #[test]
    fn every_size_to_70_on_every_kind() {
        for kern in kernels() {
            for n in 1..=70usize {
                for kind in KINDS {
                    let a = matrix(kind, n, n);
                    check(kind, &a, n, n, n, &factored(kern, &a, n, n, n));
                }
            }
        }
    }

    #[test]
    fn block_boundaries_tall_wide_and_complete() {
        let nb = QR_NB;
        for kern in kernels() {
            for k in [1, PANEL_NB - 1, PANEL_NB, PANEL_NB + 1, nb - 1, nb, nb + 1, 2 * nb - 1, 2 * nb, 2 * nb + 1] {
                for (m, n) in [(k + 1, k), (k + 40, k), (k, k + 1), (k, k + APPLY + 5)] {
                    for kind in KINDS {
                        let a = matrix(kind, m, n);
                        for nq in [m.min(n), m, (m.min(n) + m) / 2] {
                            check(kind, &a, m, n, nq, &factored(kern, &a, m, n, nq));
                        }
                    }
                }
            }
        }
    }
    const APPLY: usize = crate::reflect::APPLY_COLS;

    #[test]
    fn large_and_tall_skinny() {
        for (m, n) in [(257, 257), (512, 512), (1024, 1024), (4096, 32), (300, 700)] {
            for kind in ["random", "graded", "columns 1e300 1e-300", "deficient"] {
                let a = matrix(kind, m, n);
                let k = m.min(n);
                check(kind, &a, m, n, k, &factored(Kernel::selected(), &a, m, n, k));
            }
        }
    }

    /// The factorization by LAPACK's definition (dgeqr2 in plain loops, ordinary scale only), the reference for signs.
    fn plain(a0: &[f64], m: usize, n: usize) -> (Vec<f64>, Vec<f64>) {
        let (mut a, mut tau) = (a0.to_vec(), vec![0.0; m.min(n)]);
        for j in 0..m.min(n) {
            let x: f64 = (j + 1..m).map(|i| a[i + j * m].powi(2)).sum();
            if x == 0.0 {
                continue;
            }
            let alpha = a[j + j * m];
            let beta = if alpha.is_sign_negative() { 1.0 } else { -1.0 } * (alpha * alpha + x).sqrt();
            tau[j] = (beta - alpha) / beta;
            (j + 1..m).for_each(|i| a[i + j * m] /= alpha - beta);
            a[j + j * m] = beta;
            for c in j + 1..n {
                let w: f64 = a[j + c * m] + (j + 1..m).map(|i| a[i + j * m] * a[i + c * m]).sum::<f64>();
                a[j + c * m] -= tau[j] * w;
                (j + 1..m).for_each(|i| a[i + c * m] -= tau[j] * w * a[i + j * m]);
            }
        }
        (a, tau)
    }

    #[test]
    fn the_factors_are_lapacks_signs_and_all() {
        for kern in kernels() {
            for (m, n) in [(1, 1), (5, 5), (40, 40), (70, 33), (33, 70), (100, 65), (8, 8), (9, 9)] {
                for kind in ["random", "zero columns", "upper"] {
                    let a = matrix(kind, m, n);
                    let (f, (p, tau)) = (factored(kern, &a, m, n, m.min(n)), plain(&a, m, n));
                    let close = |x: &[f64], y: &[f64]| x.iter().zip(y).all(|(x, y)| (x - y).abs() <= 1e-11);
                    assert!(close(&f.a, &p) && close(&f.tau, &tau), "{kind} {m}x{n}");
                }
            }
            // (H = I leaves alpha as it is, its sign included; alpha = 0 and -0 have LAPACK's sign too)
            let r = |a: &[f64], m: usize| { let f = factored(kern, a, m, a.len() / m, 1); (f.a, f.tau) };
            assert_eq!(r(&[2.0], 1), (vec![2.0], vec![0.0]));
            assert_eq!(r(&[-3.0, 0.0], 2), (vec![-3.0, 0.0], vec![0.0]));
            assert_eq!(r(&[0.0, 2.0], 2), (vec![-2.0, 1.0], vec![1.0]));
            assert_eq!(r(&[-0.0, 2.0], 2), (vec![2.0, -1.0], vec![1.0]));
            // (a tail whose squares underflow isn't a zero tail)
            assert_eq!(r(&[1.0, 1e-200], 2), (vec![-1.0, 5e-201], vec![2.0]));
        }
    }

    /// A matrix times a power of two gives the same reflectors, tau and Q, bit for bit, and R times that power (Inf
    /// only where R itself overflows): near the ends of the range neither a product's overflow nor its underflow shows.
    #[test]
    fn a_power_of_two_scales_r_alone() {
        for (m, n) in [(6, 6), (40, 40), (50, 33)] {
            // (all positive, so that the products add up; multiples of 2^-32, so exact down to 2^-1042 times)
            let a: Vec<f64> = matrix("random", m, n).iter().map(|v| v.abs()).collect();
            let f = factored(Kernel::Scalar, &a, m, n, n);
            for e in [1023, 1000, 300, -300, -1040] {
                let g = factored(Kernel::Scalar, &a.iter().map(|&v| ldexp(v, e)).collect::<Vec<_>>(), m, n, n);
                let same = |x: &[f64], y: &[f64]| x.iter().zip(y).all(|(x, y)| x.to_bits() == y.to_bits());
                assert!(same(&f.tau, &g.tau) && same(&f.q, &g.q), "{m}x{n} 2^{e}");
                let r: Vec<f64> = f.a.iter().enumerate().map(|(i, &v)| if i % m <= i / m { ldexp(v, e) } else { v }).collect();
                assert!(same(&r, &g.a), "{m}x{n} 2^{e}: R");
            }
        }
    }

    #[test]
    fn applying_q_agrees_with_forming_it() {
        for kern in kernels() {
            for (m, n) in [(1, 1), (31, 31), (64, 33), (65, 65), (70, 20), (20, 70), (130, 97)] {
                let (a, nc, k) = (matrix("random", m, n), 5, m.min(n));
                let f = factored(kern, &a, m, n, m);
                let c0 = seeded(m * nc, &mut 5);
                let mut work = vec![f64::NAN; qr_work_len(m).unwrap()];
                for trans in [true, false] {
                    let mut c = c0.clone();
                    assert_eq!(ormqr(kern, trans, &f.a, m, k, m, &f.tau, &mut c, nc, m, &mut work), Ok(()));
                    for j in 0..nc {
                        for i in 0..m {
                            let w: f64 = (0..m).map(|p| if trans { f.q[p + i * m] } else { f.q[i + p * m] } * c0[p + j * m]).sum();
                            assert!((w - c[i + j * m]).abs() <= 1e-13, "{m}x{n} trans={trans}: C[{i},{j}]");
                        }
                    }
                }
            }
        }
    }

    /// The threads' rule: a block reflector applied to C's columns by 1, 2 or 4 threads (each its [`partition`]) or
    /// one column at a time gives the same bits.
    ///
    /// [`partition`]: crate::gemm::partition
    #[test]
    fn the_columns_partition_does_not_change_the_bits() {
        let (m, k, nc) = (90, QR_NB, 2 * APPLY + 7);
        for kern in kernels() {
            let f = factored(kern, &matrix("random", m, k), m, k, k);
            let mut buf = vec![0.0; block_len(m, k).unwrap()];
            let b = Block::new(kern, &f.a, m, m, k, &f.tau, &mut buf, &mut vec![0.0; scratch_len()]);
            let c0 = matrix("random", m, nc);
            for trans in [true, false] {
                let mut want: Option<Vec<u64>> = None;
                for t in [1, 2, 4, nc] {
                    let mut c = c0.clone();
                    std::thread::scope(|s| {
                        let (mut rest, b) = (&mut c[..], &b);
                        for id in 0..t {
                            let (j0, j1) = crate::gemm::partition(nc, t, id, if t == nc { 1 } else { kern.nr() });
                            let (mine, r) = rest.split_at_mut((j1 - j0) * m);
                            rest = r;
                            s.spawn(move || b.apply(kern, trans, mine, m, j1 - j0, &mut vec![0.0; apply_len(k)], &mut vec![0.0; scratch_len()]));
                        }
                    });
                    let bits: Vec<u64> = c.iter().map(|x| x.to_bits()).collect();
                    assert!(want.get_or_insert_with(|| bits.clone()) == &bits, "{} trans={trans} t={t}", kern.name());
                }
            }
        }
    }

    /// The per-family bit pins (the no-FMA one is the wasm module's too, test/nd-qr-wasm.test.ts): the factors, tau,
    /// Q and Q'C, then Q C, of seeded matrices.
    pub(crate) const QR_FNV: u64 = 0xd7be1415abe3117d;
    pub(crate) const QR_FNV_FMA: u64 = 0x9ca743f49f3a5d14;

    fn qr_bits(kern: Kernel) -> u64 {
        let mut all = Vec::new();
        for (m, n) in [(120usize, 120usize), (131, 70), (70, 131), (9, 5)] {
            let k = m.min(n);
            let f = factored(kern, &seeded(m * n, &mut 2031), m, n, k);
            all.extend(f.a.iter().chain(&f.tau).chain(&f.q));
            let mut c = seeded(m * 3, &mut 2032);
            for trans in [true, false] {
                ormqr(kern, trans, &f.a, m, k, m, &f.tau, &mut c, 3, m, &mut vec![0.0; qr_work_len(m).unwrap()]).unwrap();
                all.extend(&c);
            }
        }
        fnv(&all)
    }

    #[test]
    fn bits_per_family() {
        for kern in kernels() {
            let want = if matches!(kern, Kernel::Scalar) { QR_FNV } else { QR_FNV_FMA };
            assert_eq!(qr_bits(kern), want, "{}: {:#018x}", kern.name(), qr_bits(kern));
        }
    }

    #[test]
    fn refusals_and_empties() {
        let kern = Kernel::selected();
        let (m, n) = (6, 4);
        let a0 = matrix("random", m, n);
        let need = qr_work_len(m).unwrap();
        let mut work = vec![0.0; need];
        let mut tau = vec![0.0; n];
        for (i, bad) in [(0, f64::NAN), (13, f64::INFINITY), (23, f64::NEG_INFINITY)] {
            let mut a = a0.clone();
            a[i] = bad;
            let before: String = format!("{a:?}");
            assert_eq!(geqrf(kern, &mut a, m, n, m, &mut tau, &mut work), Ok(false));
            assert_eq!(before, format!("{a:?}"));
        }
        let mut a = a0.clone();
        assert_eq!(geqrf(kern, &mut a, m, n, m, &mut tau, &mut work[1..]), Err(Refused::Work));
        assert_eq!(geqrf(kern, &mut a, m, n, m - 1, &mut tau, &mut work), Err(Refused::Layout));
        assert_eq!(geqrf(kern, &mut a, m, n, m, &mut tau[1..], &mut work), Err(Refused::Pivots));
        assert_eq!(a, a0);
        assert_eq!(orgqr(kern, &a, m, n, m, &tau, &mut [0.0; 18], 3, m, &mut work), Err(Refused::Shape));
        assert_eq!(qr_work_len(usize::MAX / 16), None);
        for (m, n) in [(0, 0), (0, 3), (3, 0)] {
            assert_eq!(geqrf(kern, &mut [], m, n, m.max(1), &mut [], &mut work), Ok(true));
            let mut q = vec![5.0; m * m];
            assert_eq!(orgqr(kern, &[], m, 0, m.max(1), &[], &mut q, m, m.max(1), &mut work), Ok(()));
            assert!(q.iter().enumerate().all(|(i, &v)| v == f64::from(u8::from(i % (m + 1) == 0))));
        }
        // (nd_qr's op 5 on a C with a NaN: nothing computed, A as it was)
        let mut c = vec![f64::NAN; m];
        assert_eq!(run(kern, 5, &mut a, m, n, m, &mut tau, &mut c, 1, m, &mut work), Ok(false));
        assert_eq!(a, a0);
    }
}
