//! mpmath's dense linear algebra on real matrices (approach after mpmath 1.4.1
//! (BSD-3-Clause), libmp/libmpf.py and matrices/linalg.py, Copyright (c)
//! 2005-2025 Fredrik Johansson and mpmath contributors; the comparison and
//! mpf_sum follow libmpf.py), ported operation for operation: LU_decomp's pivoting
//! (each row's scaled pivot, the tolerance from the 1-norm), L_solve, U_solve,
//! and on them inverse, det and lu_solve, each a whole matrix operation in one
//! call.  Each mpf operation is the one the reference's mpf type makes at the
//! context's precision and rounding (its `absmin` is abs rounded to them, its
//! `fsum` is mpf_sum), so the results are its results, bit for bit.
//!
//! Matrices are row-major `Vec<Mpf>`, n x n; vectors `Vec<Mpf>` of n.  A
//! numerically singular matrix is the reference's ZeroDivisionError
//! ('matrix is numerically singular'): `Err(Singular)`.

use crate::exp::Exp;
use crate::fail::failed;
use crate::mpc::mpf_abs;
use crate::mpf::{fone, fzero, mpf_add, mpf_div, mpf_mul, mpf_mul_int, mpf_sign, Mpf, Rnd};
use crate::nat::Nat;
use core::cmp::Ordering;

/// The reference's ZeroDivisionError('matrix is numerically singular').
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Singular;

fn sub(s: &Mpf, t: &Mpf, prec: u64, rnd: Rnd) -> Mpf {
    mpf_add(s, t, prec, rnd, true)
}

/// mpf_cmp(s, t) for numbers that are not nan, as the reference's: equal
/// exponents compare the mantissas, different highest bits decide, and only
/// where the highest bits meet is t subtracted, at 5 bits.  (The exact
/// difference across an exponent gap has the gap's size: the comparison of
/// Cholesky([2^(2^30)])'s pivot with its tolerance asked for 2^24 limbs.)
fn cmp(s: &Mpf, t: &Mpf) -> Ordering {
    if s.man.is_zero() || t.man.is_zero() {
        if s.is_fzero() {
            return 0.cmp(&mpf_sign(t));
        }
        if t.is_fzero() {
            return mpf_sign(s).cmp(&0);
        }
        if s == t {
            return Ordering::Equal;
        }
        if s.is_finf() || t.is_fninf() {
            return Ordering::Greater;
        }
        return Ordering::Less;
    }
    if s.sign != t.sign {
        return if s.sign == 0 { Ordering::Greater } else { Ordering::Less };
    }
    // (finite, same sign; a negative pair's order is its magnitudes' reversed)
    let by_sign = |o: Ordering| if s.sign == 1 { o.reverse() } else { o };
    if s.exp.cmp(&t.exp) == Ordering::Equal {
        return by_sign(s.man.cmp_mag(&t.man));
    }
    let top = s.exp.add_i64(s.bc).cmp(&t.exp.add_i64(t.bc));
    if top != Ordering::Equal {
        return by_sign(top);
    }
    if sub(s, t, 5, Rnd::Floor).sign == 1 {
        Ordering::Less
    } else {
        Ordering::Greater
    }
}

/// s <= t, s > t: False with a nan, as the reference's mpf_le and mpf_gt.
fn le(s: &Mpf, t: &Mpf) -> bool {
    !(s.is_fnan() || t.is_fnan()) && cmp(s, t) != Ordering::Greater
}
fn gt(s: &Mpf, t: &Mpf) -> bool {
    !(s.is_fnan() || t.is_fnan()) && cmp(s, t) == Ordering::Greater
}

/// mpf_sum(xs, prec, rnd, absolute): the exact sum, rounded once.  (The
/// exponents as the reference's integers, any size: an exponent past i64
/// was taken as 0, so the least-squares solution of [2^E, 0]^T x = [1, 0]^T
/// at E = 2^62 was 2^E, not 2^-E.  Each shift is at most max_extra past the
/// operands' own bits.)
fn mpf_sum(xs: &[Mpf], prec: u64, rnd: Rnd, absolute: bool) -> Mpf {
    use crate::int::Int;
    let mut man = Int::zero();
    let mut exp = Exp::S(0);
    let max_extra = if prec == 0 { 1_000_000 } else { 2 * prec as i64 };
    let mut special: Option<Mpf> = None;
    for x in xs {
        if !x.man.is_zero() {
            let xman = Int::new(x.sign == 1 && !absolute, x.man.clone());
            let delta = x.exp.sub(&exp);
            if !delta.is_neg() {
                if delta.gt_i64(max_extra) && (man.is_zero() || delta.add_i64(-(man.bits() as i64)).gt_i64(max_extra)) {
                    man = xman;
                    exp = x.exp.clone();
                } else {
                    man = man.add(&xman.shl(delta.as_shift()));
                }
            } else {
                let delta = delta.neg();
                if delta.add_i64(-x.bc).gt_i64(max_extra) {
                    if man.is_zero() {
                        man = xman;
                        exp = x.exp.clone();
                    }
                } else {
                    man = man.shl(delta.as_shift()).add(&xman);
                    exp = x.exp.clone();
                }
            }
        } else if !x.exp.is_zero() {
            let x = if absolute { mpf_abs(x, 0, Rnd::Down) } else { x.clone() };
            special = Some(mpf_add(&special.unwrap_or_else(fzero), &x, 1, Rnd::Down, false));
        }
    }
    if let Some(s) = special {
        return s;
    }
    crate::mpf::from_int_man_exp(&man, &exp, prec, rnd)
}

/// ctx.eps at prec: 2^(1 - prec).
fn eps(prec: u64) -> Mpf {
    Mpf { sign: 0, man: Nat::from_u64(1), exp: Exp::S(1 - prec as i64), bc: 1 }
}

/// LU_decomp(A): A overwritten with L (below the diagonal, unit) and U, and
/// the pivots p (n - 1 of them).
pub fn lu_decomp(a: &mut [Mpf], n: usize, prec: u64, rnd: Rnd) -> Result<Vec<usize>, Singular> {
    let absmin = |x: &Mpf| mpf_abs(x, prec, rnd);
    // tol = absmin(mnorm(A, 1) * eps): the largest column sum of |a|, the first on ties (Python's max)
    let mut norm: Option<Mpf> = None;
    for j in 0..n {
        let col: Vec<Mpf> = (0..n).map(|i| mpf_abs(&a[i * n + j], 0, Rnd::Down)).collect();
        let s = mpf_sum(&col, prec, rnd, true);
        norm = Some(match norm {
            Some(m) if !gt(&s, &m) => m,
            _ => s,
        });
    }
    let norm = norm.unwrap_or_else(fzero);
    let tol = absmin(&mpf_mul(&norm, &eps(prec), prec, rnd));
    let mut p = vec![0usize; n.saturating_sub(1)];
    for j in 0..n.saturating_sub(1) {
        if failed() {
            return Ok(p);
        }
        let mut biggest: Option<Mpf> = None;
        let mut pj: Option<usize> = None;
        for k in j..n {
            let row: Vec<Mpf> = (j..n).map(|l| absmin(&a[k * n + l])).collect();
            let s = mpf_sum(&row, prec, rnd, false);
            if le(&absmin(&s), &tol) {
                return Err(Singular);
            }
            let current = mpf_mul(&mpf_div(&fone(), &s, prec, rnd), &absmin(&a[k * n + j]), prec, rnd);
            // (biggest starts as the int 0)
            if gt(&current, biggest.as_ref().unwrap_or(&fzero())) {
                biggest = Some(current);
                pj = Some(k);
            }
        }
        let Some(pj) = pj else { return Err(Singular) };
        p[j] = pj;
        if pj != j {
            for k in 0..n {
                a.swap(j * n + k, pj * n + k);
            }
        }
        if le(&absmin(&a[j * n + j]), &tol) {
            return Err(Singular);
        }
        for i in j + 1..n {
            a[i * n + j] = mpf_div(&a[i * n + j], &a[j * n + j], prec, rnd);
            for k in j + 1..n {
                let t = mpf_mul(&a[i * n + j], &a[j * n + k], prec, rnd);
                a[i * n + k] = sub(&a[i * n + k], &t, prec, rnd);
            }
        }
    }
    if n > 1 && le(&absmin(&a[(n - 1) * n + n - 1]), &tol) {
        return Err(Singular);
    }
    Ok(p)
}

/// L_solve(L, b, p): b permuted by p, then forward substitution (unit L).
pub fn l_solve(l: &[Mpf], b: &[Mpf], p: &[usize], n: usize, prec: u64, rnd: Rnd) -> Vec<Mpf> {
    let mut b = b.to_vec();
    for (k, &pk) in p.iter().enumerate() {
        b.swap(k, pk);
    }
    // (b[i] - L[i,j] * 0 is b[i] rounded to prec: b[i] itself when it already fits, as every entry does once
    // made at prec (or exact, as an inverse's unit vectors' 0 and 1); a zero b[j] is skipped only then)
    for i in 1..n {
        for j in 0..i {
            if b[j].is_fzero() && b[i].bc <= prec as i64 {
                continue;
            }
            let t = mpf_mul(&l[i * n + j], &b[j], prec, rnd);
            b[i] = sub(&b[i], &t, prec, rnd);
        }
    }
    b
}

/// U_solve(U, y): back substitution.
pub fn u_solve(u: &[Mpf], y: &[Mpf], n: usize, prec: u64, rnd: Rnd) -> Vec<Mpf> {
    let mut x = y.to_vec();
    for i in (0..n).rev() {
        for j in i + 1..n {
            let t = mpf_mul(&u[i * n + j], &x[j], prec, rnd);
            x[i] = sub(&x[i], &t, prec, rnd);
        }
        x[i] = mpf_div(&x[i], &u[i * n + i], prec, rnd);
    }
    x
}

/// inverse(A) at the caller's prec (the reference works at prec + 10).
pub fn inverse(a: &[Mpf], n: usize, prec: u64, rnd: Rnd) -> Result<Vec<Mpf>, Singular> {
    let wp = prec + 10;
    let mut lu = a.to_vec();
    let p = lu_decomp(&mut lu, n, wp, rnd)?;
    let mut inv = vec![fzero(); n * n];
    for c in 0..n {
        let e: Vec<Mpf> = (0..n).map(|r| if r == c { fone() } else { fzero() }).collect();
        let y = l_solve(&lu, &e, &p, n, wp, rnd);
        let x = u_solve(&lu, &y, n, wp, rnd);
        for (r, v) in x.into_iter().enumerate() {
            inv[r * n + c] = v;
        }
        if failed() {
            break;
        }
    }
    Ok(inv)
}

/// How a solve failed: LU_decomp's ZeroDivisionError, or cholesky's ValueError.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SolveError {
    Singular,
    NotPositiveDefinite,
}

impl From<Singular> for SolveError {
    fn from(_: Singular) -> SolveError {
        SolveError::Singular
    }
}

/// fdot over the pairs: their exact products summed and rounded once (mpf_sum).
fn fdot(pairs: impl Iterator<Item = (Mpf, Mpf)>, prec: u64, rnd: Rnd) -> Mpf {
    let prods: Vec<Mpf> = pairs.map(|(x, y)| mpf_mul(&x, &y, 0, Rnd::Down)).collect();
    mpf_sum(&prods, prec, rnd, false)
}

/// A^H B for real A (m x n) and B (m x p): the matrices' product, each entry an fdot.
fn mul_tn(a: &[Mpf], b: &[Mpf], m: usize, n: usize, p: usize, prec: u64, rnd: Rnd) -> Vec<Mpf> {
    let mut c = Vec::with_capacity(n * p);
    for i in 0..n {
        for j in 0..p {
            c.push(fdot((0..m).map(|k| (a[k * n + i].clone(), b[k * p + j].clone())), prec, rnd));
        }
    }
    c
}

/// lu_solve(A, b) at the caller's prec (the reference works at prec + 10): A m x n with m >= n; an
/// overdetermined system through cholesky_solve(A^H A, A^H b).
pub fn lu_solve(a: &[Mpf], b: &[Mpf], m: usize, n: usize, prec: u64, rnd: Rnd) -> Result<Vec<Mpf>, SolveError> {
    let wp = prec + 10;
    if m > n {
        let ata = mul_tn(a, a, m, n, n, wp, rnd);
        let atb = mul_tn(a, b, m, n, 1, wp, rnd);
        return cholesky_solve(&ata, &atb, n, wp, rnd);
    }
    let mut lu = a.to_vec();
    let p = lu_decomp(&mut lu, n, wp, rnd)?;
    let y = l_solve(&lu, b, &p, n, wp, rnd);
    Ok(u_solve(&lu, &y, n, wp, rnd))
}

/// cholesky(A) for a real symmetric A, tol = +eps: L, lower triangular, A = L L^T.  As the reference: the
/// column's loop over i starts at j, so L[j,j] is made twice (its square root, then (A[j,j] - t) / it).
pub fn cholesky(a: &[Mpf], n: usize, prec: u64, rnd: Rnd) -> Result<Vec<Mpf>, SolveError> {
    let tol = eps(prec);
    let mut l = vec![fzero(); n * n];
    for j in 0..n {
        if failed() {
            break;
        }
        let c = &a[j * n + j];
        // (|c - A[j,j]| > tol: never, for a real A; a nan is not greater either)
        let sq: Vec<Mpf> = (0..j).map(|k| mpf_mul(&l[j * n + k], &l[j * n + k], 0, Rnd::Down)).collect();
        let s = sub(c, &mpf_sum(&sq, prec, rnd, true), prec, rnd);
        if !(s.is_fnan() || tol.is_fnan()) && cmp(&s, &tol) == Ordering::Less {
            return Err(SolveError::NotPositiveDefinite);
        }
        l[j * n + j] = crate::mpf::mpf_sqrt(&s, prec, rnd);
        for i in j..n {
            let t = fdot((0..j).map(|k| (l[i * n + k].clone(), l[j * n + k].clone())), prec, rnd);
            l[i * n + j] = mpf_div(&sub(&a[i * n + j], &t, prec, rnd), &l[j * n + j], prec, rnd);
        }
    }
    Ok(l)
}

/// cholesky_solve(A, b) at the caller's prec (the reference works at prec + 10).
pub fn cholesky_solve(a: &[Mpf], b: &[Mpf], n: usize, prec: u64, rnd: Rnd) -> Result<Vec<Mpf>, SolveError> {
    let wp = prec + 10;
    let l = cholesky(a, n, wp, rnd)?;
    let mut b = b.to_vec();
    for i in 0..n {
        let terms: Vec<Mpf> = (0..i).map(|j| mpf_mul(&l[i * n + j], &b[j], wp, rnd)).collect();
        b[i] = sub(&b[i], &mpf_sum(&terms, wp, rnd, false), wp, rnd);
        b[i] = mpf_div(&b[i], &l[i * n + i], wp, rnd);
    }
    // (U_solve on L^H, the transpose for a real L)
    let mut lt = vec![fzero(); n * n];
    for i in 0..n {
        for j in 0..n {
            lt[j * n + i] = l[i * n + j].clone();
        }
    }
    Ok(u_solve(&lt, &b, n, wp, rnd))
}

/// det(A): None where the reference returns the int 0 (a singular A).
pub fn det(a: &[Mpf], n: usize, prec: u64, rnd: Rnd) -> Option<Mpf> {
    let mut lu = a.to_vec();
    let p = lu_decomp(&mut lu, n, prec, rnd).ok()?;
    let mut negative = false;
    for (i, &e) in p.iter().enumerate() {
        if i != e {
            negative = !negative;
        }
    }
    // (z starts as the int +-1: its first product is mpf_mul_int, then mpf_mul)
    let mut z: Option<Mpf> = None;
    for i in 0..n {
        let d = &lu[i * n + i];
        z = Some(match z {
            None => mpf_mul_int(d, negative as u32, &Nat::from_u64(1), prec, rnd),
            Some(z) => mpf_mul(&z, d, prec, rnd),
        });
    }
    // (n = 0: the int +-1 itself)
    Some(z.unwrap_or_else(|| Mpf { sign: negative as u32, ..fone() }))
}
