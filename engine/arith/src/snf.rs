//! The Smith normal form over Z, with transforms: for an integer matrix A
//! (r x c), unimodular U (r x r) and V (c x c) and D = U A V diagonal, its
//! entries d_1 | d_2 | ... nonnegative, zeros last (Sage's conventions).
//!
//! Square nonsingular A (the fast route; n = rows):
//!
//! 1. A solve A x = b with a random b ([`zmat::solve`], Dixon's p-adic
//!    lifting) gives x = N / s with s dividing the largest invariant factor.
//!    det A comes from the primes with s as a known divisor ([`zmat::det`]'s
//!    method: Abbott, Bronstein and Mulders, ISSAC 1999); d = |det A|.
//! 2. Every row z of A has z . N = s (row of b) = 0 mod s, so the row lattice
//!    of A lies in L' = {z : z . N = 0 mod s}.  With N_j a unit mod s
//!    (column j moved last), L' has the Hermite basis H' = [[I, h], [0, s]],
//!    h_i = -N_i / N_j mod s.  Then W = A H'^-1 is integral, with
//!    |det W| = d / s, usually small, and small entries.
//! 3. The Hermite form of W modulo m = d / s ([`hnf_mod`]: Domich, Kannan
//!    and Trotter, "Hermite normal form computation using modulo
//!    determinant arithmetic", Math. Oper. Res. 12 (1987)) gives a basis
//!    H_W of W's row lattice, and T = H_W H' is a triangular basis of A's.
//!    T's diagonal is almost all ones.
//! 4. The Smith form of T needs only column operations recorded (V and
//!    V^-1): row operations are free, since only V is kept.  Unit rows and
//!    columns are cleared, then the small block of the others is reduced
//!    by alternating Hermite forms (Kannan and Bachem, "Polynomial
//!    algorithms for computing the Smith and Hermite normal forms of an
//!    integer matrix", SIAM J. Comput. 8 (1979)), its rows modulo d.
//! 5. U solves U A = D V^-1: one integral p-adic lift of A^T U^T = (D V^-1)^T
//!    ([`lift_integral`]).  The lift's residual reaches exactly zero if
//!    and only if the solution is integral, and then U A V = D holds
//!    exactly, |det U| = |det D| / d = 1, and D is the Smith form.  So the
//!    result is proved by its construction's last step; any failure of the
//!    steps before (no unit N_j, a lift that does not end) takes the
//!    general route from the original A.
//!
//! A singular or rectangular A of rank k > 0 is compressed onto the fast
//! route.  With k independent columns A_P (the pivots of the echelon form)
//! and random columns E making S = [A_P | E] square and nonsingular, steps
//! 1 to 3 give a triangular basis T of S's row lattice (its unit column
//! chosen in E), and U1 = T S^-1 by the integral lift.  U1 A_P is T's first
//! k columns, zero below row k, and as A has rank k, U1 A = [A1; 0].  The
//! same step on A1's transpose gives V1 with A1 V1 = [B | 0], B k x k and
//! nonsingular, whose Smith form is the fast route's.
//!
//! What is left (the zero matrix, and any step above that fails) takes the
//! general route from the original A: elimination with the least nonzero
//! entry as the pivot, the transforms accumulated, then divisibility
//! enforced (Cohen, "A Course in Computational Algebraic Number Theory",
//! section 2.4).

use crate::nmod::{Modulus, Primes};
use crate::zmat::{self, ZMat};
use num_integer::Integer;
use num_traits::{One, Signed, ToPrimitive, Zero};
use sagebrush_bigint::BigInt;

/// D, U and V with U A V = D.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Smith {
    /// D's diagonal: min(rows, cols) entries d_1 | d_2 | ..., zeros last.
    pub diag: Vec<BigInt>,
    pub u: ZMat,
    pub v: ZMat,
}

/// Which route computed a result.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Route {
    /// square nonsingular
    Fast,
    /// compressed to a square nonsingular matrix
    Compressed,
    General,
}

/// The Smith form of `a` with transforms.
pub fn smith_form(a: &ZMat) -> Smith {
    smith_form_route(a).0
}

/// As [`smith_form`], with the route taken.
pub fn smith_form_route(a: &ZMat) -> (Smith, Route) {
    if a.rows == a.cols && a.rows > 0 {
        if let Some(s) = nonsingular(a) {
            return (s, Route::Fast);
        }
    }
    if let Some(s) = compressed(a) {
        return (s, Route::Compressed);
    }
    (general(a, true), Route::General)
}

/// The elementary divisors of `a`: min(rows, cols) entries d_1 | d_2 | ...,
/// zeros last.
pub fn elementary_divisors(a: &ZMat) -> Vec<BigInt> {
    if a.rows == a.cols && a.rows > 0 {
        if let Some(t) = triangular_basis(a, 0) {
            if let Some((diag, _, _)) = triangular_smith(t.t, &t.d, false) {
                return diag;
            }
        }
    }
    if let Some(s) = compressed(a) {
        return s.diag;
    }
    general(a, false).diag
}

/// A triangular basis T of a square nonsingular matrix's row lattice (step
/// 1 to 3 above), for the columns exchanged as `j` says.
struct Basis {
    t: ZMat,
    d: BigInt,
    /// column j and the last were exchanged
    j: usize,
}

fn random_column(n: usize, attempt: u64) -> ZMat {
    let mut seed = 0x2545f4914f6cdd1du64 ^ attempt.wrapping_mul(0x9e3779b97f4a7c15);
    let d = (0..n)
        .map(|_| {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            BigInt::from((seed % 2001) as i64 - 1000)
        })
        .collect();
    ZMat { rows: n, cols: 1, d }
}

/// The column moved last is chosen at `min_j` or after (the columns before
/// are left in place).  If no N_j there is a unit mod s, s is replaced by
/// its largest divisor s' prime to some N_j: the rows still lie in
/// {z : z . N = 0 mod s'}, and only m = d / s' grows.  (A column block
/// whose rank drops modulo p forces p | N_j on the other columns.)
fn triangular_basis(a: &ZMat, min_j: usize) -> Option<Basis> {
    let n = a.rows;
    let (num, s) = zmat::solve(a, &random_column(n, 0))?;
    let det = zmat::det_crt(a, &s, zmat::hadamard_log2(a) - s.bits() as f64 + 1.0);
    let d = det.abs();
    if d.is_zero() || !(&d % &s).is_zero() || min_j >= n {
        return None;
    }
    let mut best: Option<(usize, BigInt)> = None;
    for j in (min_j..n).rev() {
        let sj = prime_to(&s, &num.d[j]);
        let one = sj == s;
        if best.as_ref().is_none_or(|(_, b)| sj > *b) {
            best = Some((j, sj));
        }
        if one {
            break;
        }
    }
    let (j, s) = best?;
    basis_from(a, num.d, &s, d, j)
}

/// The largest divisor of s > 0 prime to y.
fn prime_to(s: &BigInt, y: &BigInt) -> BigInt {
    let mut s = s.clone();
    loop {
        let g = s.gcd(y);
        if g.is_one() {
            return s;
        }
        while (&s % &g).is_zero() {
            s = &s / &g;
        }
    }
}

fn basis_from(a: &ZMat, mut y: Vec<BigInt>, s: &BigInt, d: BigInt, j: usize) -> Option<Basis> {
    let n = a.rows;
    let last = n - 1;
    let mut ap = a.clone();
    swap_cols(&mut ap, j, last);
    y.swap(j, last);
    let inv = y[last].mod_floor(s).modinv(s)?;
    let h: Vec<BigInt> = (0..last).map(|i| (-(&y[i] * &inv)).mod_floor(s)).collect();
    // W = Ap H'^-1: Ap's columns, the last (Ap[:, last] - sum_i Ap[:, i] h_i) / s
    let mut w = ap.clone();
    for r in 0..n {
        let mut x = ap.get(r, last).clone();
        for (i, hi) in h.iter().enumerate() {
            let e = ap.get(r, i);
            if !hi.is_zero() && !e.is_zero() {
                x -= e * hi;
            }
        }
        let (q, rem) = x.div_rem(s);
        if !rem.is_zero() {
            return None;
        }
        w.d[r * n + last] = q;
        sagebrush_interrupt::check();
    }
    let hw = hnf_mod(&w, &(&d / s));
    // T = H_W H': H_W's columns, the last H_W[:, ..last] h + H_W[:, last] s
    let mut t = hw.clone();
    for r in 0..n {
        let mut x = hw.get(r, last) * s;
        for (i, hi) in h.iter().enumerate().skip(r) {
            let e = hw.get(r, i);
            if !hi.is_zero() && !e.is_zero() {
                x += e * hi;
            }
        }
        t.d[r * n + last] = x;
    }
    Some(Basis { t, d, j })
}

fn nonsingular(a: &ZMat) -> Option<Smith> {
    let n = a.rows;
    let b = triangular_basis(a, 0)?;
    let (diag, v, vinv) = triangular_smith(b.t, &b.d, true)?;
    let (mut v, mut vinv) = (v?, vinv?);
    // V for A itself: the exchange of columns j and last undone
    swap_rows(&mut v, b.j, n - 1);
    swap_cols(&mut vinv, b.j, n - 1);
    // U A V = D, so A^T U^T = (D V^-1)^T
    let mut rhs = vinv.transpose();
    for c in 0..n {
        for (r, dr) in diag.iter().enumerate() {
            if !dr.is_one() {
                let e = &mut rhs.d[c * n + r];
                *e *= dr;
            }
        }
    }
    let ut = lift_integral(&a.transpose(), &rhs)?;
    Some(Smith { diag, u: ut.transpose(), v })
}

/// Unimodular U with U a = [A1; 0], A1 of `cols.len()` rows, for `cols`
/// independent columns of `a` spanning its column space over Q (see the
/// module's notes): from S = [a[:, cols] | E], E random.
fn row_compress(a: &ZMat, cols: &[usize]) -> Option<ZMat> {
    let (r, k) = (a.rows, cols.len());
    if k == r {
        return Some(ZMat::identity(r));
    }
    for attempt in 0..3u64 {
        let e = random_matrix(r, r - k, attempt);
        let mut sq = ZMat::zero(r, r);
        for i in 0..r {
            for (x, &j) in cols.iter().enumerate() {
                sq.d[i * r + x] = a.get(i, j).clone();
            }
            for x in 0..r - k {
                sq.d[i * r + k + x] = e.get(i, x).clone();
            }
        }
        let Some(b) = triangular_basis(&sq, k) else { continue };
        swap_cols(&mut sq, b.j, r - 1);
        // U (S with j and the last exchanged) = T
        return Some(lift_integral(&sq.transpose(), &b.t.transpose())?.transpose());
    }
    None
}

fn random_matrix(r: usize, c: usize, attempt: u64) -> ZMat {
    let col = random_column(r * c, attempt.wrapping_add(17));
    ZMat { rows: r, cols: c, d: col.d }
}

/// The compression route (module notes): None for the zero matrix or if
/// a step fails.
fn compressed(a: &ZMat) -> Option<Smith> {
    let (r, c) = (a.rows, a.cols);
    let piv = zmat::rref(a).2;
    let k = piv.len();
    if k == 0 {
        return None;
    }
    let u1 = row_compress(a, &piv)?;
    let ua = u1.mul(a);
    if (k * c..r * c).any(|i| !ua.d[i].is_zero()) {
        return None;
    }
    // A1 (k x c), full row rank: its transpose compressed the same way
    let a1t = ZMat { rows: k, cols: c, d: ua.d[..k * c].to_vec() }.transpose();
    let first: Vec<usize> = (0..k).collect();
    let u2 = row_compress(&a1t, &first)?;
    let ub = u2.mul(&a1t);
    if (k * k..c * k).any(|i| !ub.d[i].is_zero()) {
        return None;
    }
    // B = (U2 A1^T)[..k]^T, and A1 U2^T = [B | 0]
    let b = ZMat { rows: k, cols: k, d: ub.d[..k * k].to_vec() }.transpose();
    let sb = nonsingular(&b)?;
    // U = diag(Ub, I) U1, V = U2^T diag(Vb, I)
    let mut ubig = ZMat::identity(r);
    let mut vbig = ZMat::identity(c);
    for i in 0..k {
        for j in 0..k {
            ubig.d[i * r + j] = sb.u.get(i, j).clone();
            vbig.d[i * c + j] = sb.v.get(i, j).clone();
        }
    }
    let mut diag = sb.diag;
    diag.resize(r.min(c), BigInt::zero());
    Some(Smith { diag, u: ubig.mul(&u1), v: u2.transpose().mul(&vbig) })
}

/// The Smith form of an upper triangular nonsingular `t` with |det t| = d:
/// its diagonal and, if `record`, V and V^-1 with X t V = D for some
/// unimodular X (not computed).  None if the block reduction does not
/// settle (a safeguard: the caller then takes the general route).
#[allow(clippy::type_complexity)]
fn triangular_smith(mut t: ZMat, d: &BigInt, record: bool) -> Option<(Vec<BigInt>, Option<ZMat>, Option<ZMat>)> {
    let n = t.rows;
    let mut v = record.then(|| ZMat::identity(n));
    let mut vinv = record.then(|| ZMat::identity(n));
    let unit: Vec<bool> = (0..n).map(|i| t.get(i, i).is_one()).collect();
    // clear the unit rows and columns, last first: row i then has nonzero
    // entries only on its diagonal and in non-unit columns
    for i in (0..n).rev().filter(|&i| unit[i]) {
        let cols: Vec<usize> = (i + 1..n).filter(|&c| !t.get(i, c).is_zero()).collect();
        for r in 0..i {
            let c = std::mem::take(&mut t.d[r * n + i]);
            if c.is_zero() {
                continue;
            }
            for &col in &cols {
                let x = &c * t.get(i, col);
                t.d[r * n + col] -= x;
            }
        }
        for &col in &cols {
            let c = std::mem::take(&mut t.d[i * n + col]);
            if let (Some(v), Some(vinv)) = (v.as_mut(), vinv.as_mut()) {
                // col_col -= c col_i
                axpy_col(v, col, i, &(-&c));
                axpy_row(vinv, i, col, &c);
            }
        }
        sagebrush_interrupt::check();
    }
    let s: Vec<usize> = (0..n).filter(|&i| !unit[i]).collect();
    let k = s.len();
    let mut b = ZMat::zero(k, k);
    for (x, &i) in s.iter().enumerate() {
        for (y, &j) in s.iter().enumerate() {
            b.d[x * k + y] = t.get(i, j).clone();
        }
    }
    let bd = block_smith(b, d, &s, v.as_mut(), vinv.as_mut())?;
    // the units first, then the block's diagonal (a divisibility chain,
    // its ones first)
    let order: Vec<usize> = (0..n).filter(|&i| unit[i]).chain(s.iter().copied()).collect();
    let diag: Vec<BigInt> = std::iter::repeat_n(BigInt::one(), n - k).chain(bd).collect();
    if diag.iter().fold(BigInt::one(), |p, x| p * x) != *d || !chain(&diag) {
        return None;
    }
    let v = v.map(|v| permute_cols(&v, &order));
    let vinv = vinv.map(|w| permute_rows(&w, &order));
    Some((diag, v, vinv))
}

fn chain(d: &[BigInt]) -> bool {
    d.windows(2).all(|w| if w[0].is_zero() { w[1].is_zero() } else { (&w[1] % &w[0]).is_zero() })
}

/// The Smith form of a nonsingular k x k block (rows of `b` free; its
/// columns are V's columns `cols`, recorded in `v` and `vinv` if given),
/// |det b| = d.  The diagonal, a divisibility chain.
fn block_smith(mut b: ZMat, d: &BigInt, cols: &[usize], mut v: Option<&mut ZMat>, mut vinv: Option<&mut ZMat>) -> Option<Vec<BigInt>> {
    let k = b.rows;
    let mut rounds = 0;
    loop {
        b = hnf_mod(&b, d);
        if (0..k).all(|i| (i + 1..k).all(|j| b.get(i, j).is_zero())) {
            break;
        }
        rounds += 1;
        // (V's entries grow with each round: past a few times d's size the
        // general route is the better one)
        let cap = 4 * d.bits() + 256;
        if rounds > 64 + 4 * k || v.as_deref().is_some_and(|v| v.max_bits() > cap) {
            return None;
        }
        // the entries right of the diagonal into it, by recorded column
        // operations (lower triangular after)
        for i in 0..k {
            for j in i + 1..k {
                let bj = b.get(i, j).clone();
                if bj.is_zero() {
                    continue;
                }
                let bi = b.get(i, i).clone();
                let e = bi.extended_gcd(&bj);
                let (ai, aj) = (&bi / &e.gcd, &bj / &e.gcd);
                // [col_i, col_j] <- [col_i, col_j] [[x, -aj], [y, ai]]
                let m = [e.x.clone(), -&aj, e.y.clone(), ai.clone()];
                let minv = [ai, aj, -e.y, e.x];
                combine_cols(&mut b, i, j, &m);
                if let Some(v) = v.as_deref_mut() {
                    combine_cols(v, cols[i], cols[j], &m);
                }
                if let Some(w) = vinv.as_deref_mut() {
                    combine_rows(w, cols[i], cols[j], &minv);
                }
            }
            sagebrush_interrupt::check();
        }
    }
    let mut diag: Vec<BigInt> = (0..k).map(|i| b.get(i, i).abs()).collect();
    // divisibility: diag(a, b) -> diag(gcd, lcm) by col_i += col_j, rows
    // (free), col_j -= (y b / g) col_i
    for i in 0..k {
        for j in i + 1..k {
            if (&diag[j] % &diag[i]).is_zero() {
                continue;
            }
            let (a, bb) = (diag[i].clone(), diag[j].clone());
            let e = a.extended_gcd(&bb);
            let q = &e.y * &bb / &e.gcd;
            let one = BigInt::one();
            let z = BigInt::zero();
            if let Some(v) = v.as_deref_mut() {
                combine_cols(v, cols[i], cols[j], &[one.clone(), z.clone(), one.clone(), one.clone()]);
                axpy_col(v, cols[j], cols[i], &(-&q));
            }
            if let Some(w) = vinv.as_deref_mut() {
                combine_rows(w, cols[i], cols[j], &[one.clone(), z.clone(), -&one, one.clone()]);
                axpy_row(w, cols[i], cols[j], &q);
            }
            diag[j] = &a * &bb / &e.gcd;
            diag[i] = e.gcd;
        }
    }
    Some(diag)
}

/// The Hermite form (upper triangular, positive diagonal) of the row
/// lattice of `w` (n columns, rank n), given a multiple `dm` of the
/// lattice's determinant: every lattice holds its determinant times Z^n,
/// so all arithmetic is modulo the remaining determinant (Domich, Kannan
/// and Trotter).  Off-diagonal entries are reduced modulo that, not
/// normalized.
pub(crate) fn hnf_mod(w: &ZMat, dm: &BigInt) -> ZMat {
    let n = w.cols;
    let mut out = ZMat::zero(n, n);
    let mut dd = dm.abs();
    let mut rows: Vec<Vec<BigInt>> = (0..w.rows).map(|i| w.row(i).iter().map(|x| x.mod_floor(&dd)).collect()).collect();
    for k in 0..n {
        if dd.is_one() {
            out.d[k * n + k] = BigInt::one();
            continue;
        }
        // the pivot row starts as D e_k (in the lattice); each row is
        // combined into it by a unimodular 2 x 2 step, its k-th entry zeroed
        let mut piv = vec![BigInt::zero(); n];
        piv[k] = dd.clone();
        for row in rows.iter_mut() {
            if row[k].is_zero() {
                continue;
            }
            if piv[k].is_one() {
                let c = std::mem::take(&mut row[k]);
                for l in k + 1..n {
                    if !piv[l].is_zero() {
                        row[l] = (&row[l] - &c * &piv[l]).mod_floor(&dd);
                    }
                }
                continue;
            }
            let e = piv[k].extended_gcd(&row[k]);
            let (pa, rb) = (&piv[k] / &e.gcd, &row[k] / &e.gcd);
            for l in k + 1..n {
                if piv[l].is_zero() && row[l].is_zero() {
                    continue;
                }
                let np = (&e.x * &piv[l] + &e.y * &row[l]).mod_floor(&dd);
                let nr = (&pa * &row[l] - &rb * &piv[l]).mod_floor(&dd);
                piv[l] = np;
                row[l] = nr;
            }
            piv[k] = e.gcd;
            row[k] = BigInt::zero();
        }
        dd = &dd / &piv[k];
        for (l, x) in piv.into_iter().enumerate().skip(k) {
            out.d[k * n + l] = x;
        }
        for row in rows.iter_mut() {
            for x in row.iter_mut().skip(k + 1) {
                if !x.is_zero() {
                    *x = x.mod_floor(&dd);
                }
            }
        }
        sagebrush_interrupt::check();
    }
    out
}

/// X with A X = B, if X is integral (None otherwise): p-adic lifting with
/// balanced digits, which ends with a zero residual exactly when the
/// solution is integral (an integer's balanced base-p expansion is finite),
/// and then A X = B holds exactly.  A is square and nonsingular.  A's
/// entries are split into signed limbs of w bits, so that a limb times a
/// digit, summed over a row, fits in an i128: the residual's update is
/// i128 arithmetic plus one shifted addition per entry and limb.
pub(crate) fn lift_integral(a: &ZMat, b: &ZMat) -> Option<ZMat> {
    let n = a.rows;
    let k = b.cols;
    let logn = (usize::BITS - n.leading_zeros()) as u64;
    // |limb| < 2^w, |digit| <= 2^61, n terms: w + 61 + logn <= 125
    let w = 125u64.checked_sub(61 + logn).filter(|&w| w >= 8)? as usize;
    let nl = (a.max_bits() as usize).div_ceil(w).max(1);
    let mut limbs = vec![vec![0i64; n * n]; nl];
    for (idx, x) in a.d.iter().enumerate() {
        let neg = x.is_negative();
        let mut v = x.abs();
        for limb in limbs.iter_mut() {
            if v.is_zero() {
                break;
            }
            let hi = &v >> w;
            let l = (&v - (&hi << w)).to_i64().unwrap();
            limb[idx] = if neg { -l } else { l };
            v = hi;
        }
    }
    let mut found = None;
    for p in Primes::below(1u64 << 62).take(40) {
        let m = Modulus::new(p);
        if let Some(lu) = a.reduce(&m).lu() {
            found = Some((m, lu));
            break;
        }
    }
    let (m, lu) = found?;
    let bp = BigInt::from(m.n);
    // |X| <= the Hadamard bound of A with a column replaced by B's: the
    // product of the row norms, each at least B's largest entry
    let bmax = b.max_bits() as f64;
    let bound: f64 = (0..n).map(|i| row_log2(a.row(i)).max(bmax) + 1.0).sum::<f64>() + 2.0;
    let max_steps = (bound / ((m.n as f64).log2() - 1.0)).ceil() as usize + 2;
    let mut r = b.d.clone();
    let mut x = vec![BigInt::zero(); n * k];
    let mut pk = BigInt::one();
    let mut digit = vec![0i64; n * k];
    let mut col = vec![0u64; n];
    let mut acc = vec![0i128; k];
    for _ in 0..=max_steps {
        if r.iter().all(|v| v.is_zero()) {
            return Some(ZMat { rows: n, cols: k, d: x });
        }
        // digit = A^-1 r mod p, balanced
        for j in 0..k {
            let mut any = false;
            for (i, c) in col.iter_mut().enumerate() {
                *c = zmat::mod_u64(&r[i * k + j], &m);
                any |= *c != 0;
            }
            if !any {
                for i in 0..n {
                    digit[i * k + j] = 0;
                }
                continue;
            }
            for (i, v) in lu.solve_vec(&col).into_iter().enumerate() {
                digit[i * k + j] = m.to_signed(v) as i64;
            }
            sagebrush_interrupt::check();
        }
        // r = (r - A digit) / p, exactly, limb by limb
        for i in 0..n {
            for (t, limb) in limbs.iter().enumerate() {
                acc.iter_mut().for_each(|s| *s = 0);
                let mut any = false;
                for l in 0..n {
                    let ail = limb[i * n + l] as i128;
                    if ail == 0 {
                        continue;
                    }
                    any = true;
                    for (s, &dl) in acc.iter_mut().zip(&digit[l * k..(l + 1) * k]) {
                        *s += ail * dl as i128;
                    }
                }
                if !any {
                    continue;
                }
                for (j, &s) in acc.iter().enumerate() {
                    if s != 0 {
                        r[i * k + j] -= BigInt::from(s) << (w * t);
                    }
                }
            }
            for e in &mut r[i * k..(i + 1) * k] {
                if !e.is_zero() {
                    *e = &*e / &bp;
                }
            }
        }
        for (xi, &di) in x.iter_mut().zip(&digit) {
            if di != 0 {
                *xi += &pk * BigInt::from(di);
            }
        }
        pk *= &bp;
        sagebrush_interrupt::check();
    }
    None
}

/// log2 of a row's Euclidean norm, rounded up (0 for zero).
fn row_log2(v: &[BigInt]) -> f64 {
    let s: BigInt = v.iter().map(|x| x * x).sum();
    if s.is_zero() {
        0.0
    } else {
        s.bits() as f64 / 2.0
    }
}

/// The general route: elimination with the least nonzero entry as the
/// pivot, then divisibility enforced; U and V accumulated if `record`
/// (identities otherwise).
pub(crate) fn general(a: &ZMat, record: bool) -> Smith {
    let (r, c) = (a.rows, a.cols);
    let mut m = a.clone();
    let mut u = ZMat::identity(if record { r } else { 0 });
    let mut v = ZMat::identity(if record { c } else { 0 });
    let k = r.min(c);
    let mut diag = Vec::with_capacity(k);
    for t in 0..k {
        // the least nonzero entry of the remaining block, moved to (t, t)
        let Some((i, j)) = least(&m, t, (t..r).flat_map(|i| (t..c).map(move |j| (i, j)))) else { break };
        swap_rows(&mut m, t, i);
        swap_cols(&mut m, t, j);
        if record {
            swap_rows(&mut u, t, i);
            swap_cols(&mut v, t, j);
        }
        loop {
            let p = m.get(t, t).clone();
            let mut rest = false;
            for i in t + 1..r {
                let x = m.get(i, t);
                if !x.is_zero() {
                    let q = round_div(x, &p);
                    axpy_row(&mut m, i, t, &(-&q));
                    if record {
                        axpy_row(&mut u, i, t, &(-&q));
                    }
                    rest |= !m.get(i, t).is_zero();
                }
            }
            for j in t + 1..c {
                let x = m.get(t, j);
                if !x.is_zero() {
                    let q = round_div(x, &p);
                    axpy_col(&mut m, j, t, &(-&q));
                    if record {
                        axpy_col(&mut v, j, t, &(-&q));
                    }
                    rest |= !m.get(t, j).is_zero();
                }
            }
            sagebrush_interrupt::check();
            if rest {
                // a remainder, smaller than the pivot, becomes the pivot
                let cand = (t + 1..r).map(|i| (i, t)).chain((t + 1..c).map(|j| (t, j)));
                let (i, j) = least(&m, t, cand).expect("a remainder");
                swap_rows(&mut m, t, i);
                swap_cols(&mut m, t, j);
                if record {
                    swap_rows(&mut u, t, i);
                    swap_cols(&mut v, t, j);
                }
                continue;
            }
            // the pivot must divide the rest: else that row is added
            let bad = (t + 1..r).find(|&i| (t + 1..c).any(|j| !(m.get(i, j) % &p).is_zero()));
            match bad {
                Some(i) => {
                    axpy_row(&mut m, t, i, &BigInt::one());
                    if record {
                        axpy_row(&mut u, t, i, &BigInt::one());
                    }
                }
                None => break,
            }
        }
        if m.get(t, t).is_negative() {
            negate_row(&mut m, t);
            if record {
                negate_row(&mut u, t);
            }
        }
        diag.push(m.get(t, t).clone());
    }
    diag.resize(k, BigInt::zero());
    Smith { diag, u, v }
}

/// The nonzero entry of least absolute value among `cells` (first on ties).
fn least(m: &ZMat, _t: usize, cells: impl Iterator<Item = (usize, usize)>) -> Option<(usize, usize)> {
    let mut best: Option<((usize, usize), BigInt)> = None;
    for (i, j) in cells {
        let x = m.get(i, j);
        if x.is_zero() {
            continue;
        }
        if best.as_ref().is_none_or(|(_, b)| x.abs() < *b) {
            let ax = x.abs();
            let one = ax.is_one();
            best = Some(((i, j), ax));
            if one {
                break;
            }
        }
    }
    best.map(|(c, _)| c)
}

/// x / p rounded to nearest (the remainder at most |p| / 2).
fn round_div(x: &BigInt, p: &BigInt) -> BigInt {
    // (the floor remainder has p's sign: past half of |p|, x - (q + 1) p
    // is the smaller one, for either sign)
    let (q, r) = x.div_mod_floor(p);
    if (&r * 2u32).abs() > p.abs() {
        q + 1u32
    } else {
        q
    }
}

fn swap_rows(m: &mut ZMat, i: usize, j: usize) {
    if i != j {
        let c = m.cols;
        for l in 0..c {
            m.d.swap(i * c + l, j * c + l);
        }
    }
}

fn swap_cols(m: &mut ZMat, i: usize, j: usize) {
    if i != j {
        let c = m.cols;
        for r in 0..m.rows {
            m.d.swap(r * c + i, r * c + j);
        }
    }
}

fn negate_row(m: &mut ZMat, i: usize) {
    let c = m.cols;
    for x in &mut m.d[i * c..(i + 1) * c] {
        *x = -&*x;
    }
}

/// row_i += q row_j
fn axpy_row(m: &mut ZMat, i: usize, j: usize, q: &BigInt) {
    let c = m.cols;
    for l in 0..c {
        let y = &m.d[j * c + l];
        if !y.is_zero() {
            let t = q * y;
            m.d[i * c + l] += t;
        }
    }
}

/// col_i += q col_j
fn axpy_col(m: &mut ZMat, i: usize, j: usize, q: &BigInt) {
    let c = m.cols;
    for r in 0..m.rows {
        let y = &m.d[r * c + j];
        if !y.is_zero() {
            let t = q * y;
            m.d[r * c + i] += t;
        }
    }
}

/// [col_i, col_j] <- [col_i, col_j] [[m0, m1], [m2, m3]]
fn combine_cols(a: &mut ZMat, i: usize, j: usize, m: &[BigInt; 4]) {
    let c = a.cols;
    for r in 0..a.rows {
        let (x, y) = (&a.d[r * c + i], &a.d[r * c + j]);
        if x.is_zero() && y.is_zero() {
            continue;
        }
        let ni = &m[0] * x + &m[2] * y;
        let nj = &m[1] * x + &m[3] * y;
        a.d[r * c + i] = ni;
        a.d[r * c + j] = nj;
    }
}

/// [row_i; row_j] <- [[m0, m1], [m2, m3]] [row_i; row_j]
fn combine_rows(a: &mut ZMat, i: usize, j: usize, m: &[BigInt; 4]) {
    let c = a.cols;
    for l in 0..c {
        let (x, y) = (&a.d[i * c + l], &a.d[j * c + l]);
        if x.is_zero() && y.is_zero() {
            continue;
        }
        let ni = &m[0] * x + &m[1] * y;
        let nj = &m[2] * x + &m[3] * y;
        a.d[i * c + l] = ni;
        a.d[j * c + l] = nj;
    }
}

fn permute_cols(a: &ZMat, order: &[usize]) -> ZMat {
    let mut d = Vec::with_capacity(a.d.len());
    for r in 0..a.rows {
        for &j in order {
            d.push(a.get(r, j).clone());
        }
    }
    ZMat { rows: a.rows, cols: order.len(), d }
}

fn permute_rows(a: &ZMat, order: &[usize]) -> ZMat {
    let mut d = Vec::with_capacity(a.d.len());
    for &i in order {
        d.extend_from_slice(a.row(i));
    }
    ZMat { rows: order.len(), cols: a.cols, d }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rng(seed: &mut u64) -> u64 {
        *seed ^= *seed << 13;
        *seed ^= *seed >> 7;
        *seed ^= *seed << 17;
        *seed
    }

    fn random(r: usize, c: usize, lo: i64, hi: i64, seed: &mut u64) -> ZMat {
        let span = (hi - lo + 1) as u64;
        ZMat { rows: r, cols: c, d: (0..r * c).map(|_| BigInt::from(lo + (rng(seed) % span) as i64)).collect() }
    }

    fn mat(rows: &[&[i64]]) -> ZMat {
        ZMat::from_rows(rows.iter().map(|r| r.iter().map(|&x| BigInt::from(x)).collect()).collect())
    }

    /// The independent certificate: U A V = D exactly, |det U| = |det V| = 1,
    /// D's diagonal a nonnegative divisibility chain, zeros last.
    fn certify(a: &ZMat, s: &Smith) {
        let (r, c) = (a.rows, a.cols);
        assert_eq!((s.u.rows, s.u.cols, s.v.rows, s.v.cols), (r, r, c, c));
        let mut d = ZMat::zero(r, c);
        for (i, x) in s.diag.iter().enumerate() {
            d.d[i * c + i] = x.clone();
        }
        assert_eq!(s.u.mul(a).mul(&s.v), d, "U A V != D");
        if r > 0 {
            assert_eq!(zmat::det(&s.u).abs(), BigInt::one(), "det U");
        }
        if c > 0 {
            assert_eq!(zmat::det(&s.v).abs(), BigInt::one(), "det V");
        }
        assert!(s.diag.iter().all(|x| !x.is_negative()) && chain(&s.diag), "not a chain: {:?}", s.diag);
    }

    #[test]
    fn small_examples() {
        for (a, want) in [
            (mat(&[&[2, 4], &[6, 8]]), vec![2, 4]),
            (mat(&[&[2, 0, 0, 0], &[0, 3, 0, 0], &[0, 0, 5, 0], &[0, 0, 0, 7]]), vec![1, 1, 1, 210]),
            (mat(&[&[-12]]), vec![12]),
            (mat(&[&[0, 0, 0, 0], &[0, 0, 6, 0], &[0, 0, 0, 0]]), vec![6, 0, 0]),
            (mat(&[&[1, 2], &[2, 4], &[3, 6]]), vec![1, 0]),
            (mat(&[&[6, 0], &[0, 4]]), vec![2, 12]),
        ] {
            let s = smith_form(&a);
            certify(&a, &s);
            assert_eq!(s.diag, want.iter().map(|&x| BigInt::from(x)).collect::<Vec<_>>());
            assert_eq!(elementary_divisors(&a), s.diag);
        }
    }

    #[test]
    fn empty_shapes() {
        for (r, c) in [(0, 0), (0, 3), (3, 0)] {
            let a = ZMat::zero(r, c);
            let s = smith_form(&a);
            certify(&a, &s);
            assert!(s.diag.is_empty());
        }
    }

    #[test]
    fn random_square_take_the_fast_route() {
        let mut seed = 7u64;
        let mut fast = 0;
        for n in [1, 2, 3, 5, 8, 13, 20, 30] {
            for (lo, hi) in [(-100, 100), (-2, 2), (-1, 1)] {
                let a = random(n, n, lo, hi, &mut seed);
                let (s, route) = smith_form_route(&a);
                certify(&a, &s);
                fast += (route == Route::Fast) as usize;
                assert_eq!(general(&a, false).diag, s.diag, "{n} {lo}");
                assert_eq!(elementary_divisors(&a), s.diag);
            }
        }
        // the singular ones (small entries, small n) are the general route's
        assert!(fast >= 18, "{fast}");
    }

    #[test]
    fn nontrivial_divisors() {
        // P diag(d) Q with unimodular P, Q: the divisors known in advance
        let mut seed = 11u64;
        for n in [4, 9, 16] {
            let mut d = Vec::new();
            let mut x = 1i64;
            for _ in 0..n {
                x *= [1, 1, 2, 3, 6][(rng(&mut seed) % 5) as usize];
                d.push(x);
            }
            let mut a = ZMat::zero(n, n);
            for (i, &di) in d.iter().enumerate() {
                a.d[i * n + i] = BigInt::from(di);
            }
            for _ in 0..4 * n {
                let (i, j) = ((rng(&mut seed) % n as u64) as usize, (rng(&mut seed) % n as u64) as usize);
                if i != j {
                    let q = BigInt::from((rng(&mut seed) % 5) as i64 - 2);
                    axpy_row(&mut a, i, j, &q);
                    let q = BigInt::from((rng(&mut seed) % 5) as i64 - 2);
                    axpy_col(&mut a, i, j, &q);
                }
            }
            let (s, route) = smith_form_route(&a);
            certify(&a, &s);
            assert_eq!(route, Route::Fast);
            assert_eq!(s.diag, d.iter().map(|&x| BigInt::from(x)).collect::<Vec<_>>());
        }
    }

    #[test]
    fn singular_and_rectangular() {
        let mut seed = 3u64;
        for (r, c, k) in [(6, 6, 3), (5, 9, 5), (9, 5, 5), (7, 4, 2), (8, 8, 7)] {
            let a = random(r, k, -9, 9, &mut seed).mul(&random(k, c, -9, 9, &mut seed));
            let (s, route) = smith_form_route(&a);
            certify(&a, &s);
            assert_eq!(route, Route::Compressed);
            assert_eq!(s.diag.iter().filter(|x| !x.is_zero()).count(), zmat::rank(&a));
            assert_eq!(elementary_divisors(&a), s.diag);
            let g = general(&a, true);
            certify(&a, &g);
            assert_eq!(g.diag, s.diag);
        }
    }

    #[test]
    fn hnf_mod_is_a_basis() {
        let mut seed = 5u64;
        for n in [1, 4, 10] {
            let a = random(n, n, -20, 20, &mut seed);
            let d = zmat::det(&a).abs();
            if d.is_zero() {
                continue;
            }
            let h = hnf_mod(&a, &d);
            // same lattice: H A^-1 integral and det H = d
            assert_eq!((0..n).fold(BigInt::one(), |p, i| p * h.get(i, i)), d);
            assert!(lift_integral(&a.transpose(), &h.transpose()).is_some());
        }
    }

    #[test]
    fn block_divisibility_with_recorded_v() {
        // a diagonal that is not a chain: diag(6, 4, 10, 15) -> (1, 2, 30, 60),
        // with V such that T V and D have the same row lattice
        let t = mat(&[&[6, 0, 0, 0], &[0, 4, 0, 0], &[0, 0, 10, 0], &[0, 0, 0, 15]]);
        let d = BigInt::from(3600);
        let (diag, v, vinv) = triangular_smith(t.clone(), &d, true).expect("settles");
        let (v, vinv) = (v.unwrap(), vinv.unwrap());
        assert_eq!(diag, [1, 2, 30, 60].iter().map(|&x| BigInt::from(x)).collect::<Vec<_>>());
        assert_eq!(v.mul(&vinv), ZMat::identity(4));
        let mut dm = ZMat::zero(4, 4);
        for (i, x) in diag.iter().enumerate() {
            dm.d[i * 4 + i] = x.clone();
        }
        let tv = t.mul(&v);
        // X (T V) = D and Y D = T V with X, Y integral
        assert!(lift_integral(&tv.transpose(), &dm.transpose()).is_some());
        assert!(lift_integral(&dm.transpose(), &tv.transpose()).is_some());
    }

    #[test]
    fn lift_with_large_entries() {
        // entries of 300 bits: several limbs per entry
        let mut seed = 9u64;
        for n in [1, 3, 12] {
            let mut a = random(n, n, -100, 100, &mut seed);
            let big = BigInt::from(3u32).pow(190u32);
            for (i, x) in a.d.iter_mut().enumerate() {
                if i % 3 == 0 {
                    *x = &*x * &big + BigInt::from(i as i64);
                }
            }
            if zmat::det(&a).is_zero() {
                continue;
            }
            let x = random(n, 2, -1000, 1000, &mut seed);
            assert_eq!(lift_integral(&a, &a.mul(&x)), Some(x));
        }
    }

    #[test]
    fn prime_to_removes_shared_primes() {
        let b = |x: i64| BigInt::from(x);
        assert_eq!(prime_to(&b(2 * 2 * 2 * 9 * 5), &b(6)), b(5));
        assert_eq!(prime_to(&b(360), &b(7)), b(360));
        assert_eq!(prime_to(&b(360), &b(0)), b(1));
        assert_eq!(prime_to(&b(1), &b(12)), b(1));
    }

    #[test]
    fn lift_refuses_a_fraction() {
        let a = mat(&[&[2, 0], &[0, 1]]);
        let b = mat(&[&[1], &[1]]);
        assert_eq!(lift_integral(&a, &b), None);
        let b = mat(&[&[4], &[-3]]);
        assert_eq!(lift_integral(&a, &b), Some(mat(&[&[2], &[-3]])));
    }
}

