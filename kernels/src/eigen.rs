//! Householder QR, the symmetric eigenproblem (tred2 + tql2) and the SVD
//! (Golub-Kahan-Reinsch), ported operation for operation from
//! src/runtime/numpy_linalg.ts (which follows JAMA, public domain); the
//! general eigenproblem is in kernels/geev.  Matrices whose columns the algorithms walk are
//! stored transposed, so that those walks are contiguous and the
//! elementwise ones run two lanes at a time.

use crate::{abs, axpy, axpy_neg, hypot, jsmax, ld, rot, sqrt, st};
use core::arch::wasm32::*;

/// Euclidean norm of x[0..n], scaled to avoid overflow (nrm2 in the TS).
unsafe fn nrm2(x: *const f64, n: usize) -> f64 {
    let mut big = 0.0;
    for i in 0..n {
        let a = abs(*x.add(i));
        if a > big {
            big = a;
        }
    }
    if big == 0.0 || !big.is_finite() {
        return big;
    }
    // scaled by a power of two near 1/big (1/big overflows for a subnormal
    // big), in two steps past 2^1023, as in the TS (bit-identical)
    let k = -ilogb(big);
    let k1 = k / 2;
    let (s1, s2) = (pow2(k1), pow2(k - k1));
    let mut sum = 0.0;
    for i in 0..n {
        let a = *x.add(i) * s1 * s2;
        sum += a * a;
    }
    (sqrt(sum) / s1) / s2
}

/// floor(log2 x) for finite x > 0, subnormals included.
fn ilogb(x: f64) -> i32 {
    let b = x.to_bits();
    let ex = ((b >> 52) & 0x7ff) as i32;
    if ex != 0 {
        return ex - 1023;
    }
    let m = b & ((1u64 << 52) - 1);
    -1075 + (64 - m.leading_zeros() as i32)
}

/// 2^n for -1022 <= n <= 1023.
fn pow2(n: i32) -> f64 {
    f64::from_bits(((n + 1023) as u64) << 52)
}

unsafe fn swap(x: *mut f64, y: *mut f64, len: usize) {
    for i in 0..len {
        let t = *y.add(i);
        *y.add(i) = *x.add(i);
        *x.add(i) = t;
    }
}

// ------------------------------------------------------------------ QR

/// The rounding error of p = v * v, exactly (Dekker's product: no fused multiply-add).
#[inline(always)]
fn square_error(v: f64, p: f64) -> f64 {
    let t = 134217729.0 * v;
    let h = t - (t - v);
    let l = v - h;
    h * h - p + 2.0 * h * l + l * l
}

/// Euclidean norm of x[0..n], its squares summed in double-double (nrm2Acc in the TS); NaN with a NaN in x.
unsafe fn nrm2_acc(x: *const f64, n: usize) -> f64 {
    let mut big = 0.0;
    for i in 0..n {
        let a = abs(*x.add(i));
        if a.is_nan() {
            return a;
        }
        if a > big {
            big = a;
        }
    }
    if big == 0.0 || !big.is_finite() {
        return big;
    }
    let k = -ilogb(big);
    let k1 = k / 2;
    let (s1, s2) = (pow2(k1), pow2(k - k1));
    let (mut hi, mut lo) = (0.0, 0.0);
    for i in 0..n {
        let v = *x.add(i) * s1 * s2;
        let q = v * v;
        let s = hi + q;
        let bb = s - hi;
        lo += hi - (s - bb) + (q - bb) + square_error(v, q);
        hi = s;
    }
    let s = hi + lo;
    let se = lo - (s - hi);
    let mut r = sqrt(s);
    r += (s - r * r - square_error(r, r * r) + se) / (2.0 * r);
    r / s1 / s2
}

/// LAPACK's dlapy2 (lapy2 in the TS).
fn lapy2(x: f64, y: f64) -> f64 {
    if x.is_nan() {
        return x;
    }
    if y.is_nan() {
        return y;
    }
    let (x, y) = (abs(x), abs(y));
    let (w, z) = if x > y { (x, y) } else { (y, x) };
    if z == 0.0 || w > f64::MAX {
        return w;
    }
    w * sqrt(1.0 + (z / w) * (z / w))
}

/// LAPACK's dlarfg on x[0..n] = [alpha; x] (larfg in the TS, which says what it does): x[0] becomes beta, the rest
/// v; returns tau.
unsafe fn larfg(x: *mut f64, n: usize) -> f64 {
    const SAFMIN: f64 = f64::MIN_POSITIVE / (f64::EPSILON / 2.0);
    if n <= 1 {
        return 0.0;
    }
    let mut xnorm = nrm2_acc(x.add(1), n - 1);
    if xnorm == 0.0 {
        return 0.0;
    }
    let mut alpha = *x;
    let signed = |v: f64, s: f64| if s.is_sign_negative() && !s.is_nan() { abs(v) } else { -abs(v) };
    let mut beta = signed(lapy2(alpha, xnorm), alpha);
    let mut knt = 0;
    if abs(beta) < SAFMIN {
        let r = 1.0 / SAFMIN;
        loop {
            knt += 1;
            for i in 1..n {
                *x.add(i) *= r;
            }
            beta *= r;
            alpha *= r;
            if !(abs(beta) < SAFMIN && knt < 20) {
                break;
            }
        }
        xnorm = nrm2_acc(x.add(1), n - 1);
        beta = signed(lapy2(alpha, xnorm), alpha);
    }
    let mut t = (beta - alpha) / beta;
    if abs(alpha - beta) > TOP {
        let sc = 1.0 / (alpha * DOWN - beta * DOWN);
        t = (beta * DOWN - alpha * DOWN) / (beta * DOWN);
        for i in 1..n {
            *x.add(i) = *x.add(i) * DOWN * sc;
        }
    } else {
        let sc = 1.0 / (alpha - beta);
        for i in 1..n {
            *x.add(i) *= sc;
        }
    }
    for _ in 0..knt {
        beta *= SAFMIN;
    }
    *x = beta;
    t
}
/// 2^1000 and 2^-60, as larfg in the TS.
const TOP: f64 = f64::from_bits((1000 + 1023) << 52);
const DOWN: f64 = f64::from_bits((1023 - 60) << 52);

/// c[1..n] . v[1..n] in four partial sums, the last (n - 1) mod 4 terms their own sum, then c[0] (reflDot in the TS).
#[inline(always)]
unsafe fn refl_dot(c: *const f64, v: *const f64, n: usize) -> f64 {
    let (mut a0, mut a1) = (f64x2_splat(0.0), f64x2_splat(0.0));
    let mut i = 1;
    while i + 4 <= n {
        a0 = f64x2_add(a0, f64x2_mul(ld(c.add(i)), ld(v.add(i))));
        a1 = f64x2_add(a1, f64x2_mul(ld(c.add(i + 2)), ld(v.add(i + 2))));
        i += 4;
    }
    let s = f64x2_add(a0, a1);
    let mut w = f64x2_extract_lane::<0>(s) + f64x2_extract_lane::<1>(s);
    if i < n {
        let mut t = *c.add(i) * *v.add(i);
        i += 1;
        while i < n {
            t += *c.add(i) * *v.add(i);
            i += 1;
        }
        w += t;
    }
    w + *c
}

/// LAPACK's dlarf1f from the left (larfLeft in the TS): (I - tau v v') on the `nc` columns of `c` (`ld` apart), v =
/// [1, v[1..lv]], its trailing zeros and C's trailing zero columns left out.
unsafe fn larf_left(v: *const f64, mut lv: usize, tau: f64, c: *mut f64, ld: usize, mut nc: usize) {
    if tau == 0.0 {
        return;
    }
    while lv > 1 && *v.add(lv - 1) == 0.0 {
        lv -= 1;
    }
    while nc > 0 && (0..lv).all(|i| *c.add((nc - 1) * ld + i) == 0.0) {
        nc -= 1;
    }
    for j in 0..nc {
        let cj = c.add(j * ld);
        let t = -tau * refl_dot(cj, v, lv);
        *cj += t;
        axpy(cj.add(1), v.add(1), t, lv - 1);
    }
}

/// Householder QR of the m x n matrix a, stored by columns, as LAPACK's dgeqr2: R on and above the diagonal, the
/// reflectors' vectors below it, tau their min(m, n) scalars.  With qc > 0, Q's first qc columns (min(m, n) <= qc <=
/// m) in q, as dorg2r.  As qrLoops() in the TS.
#[no_mangle]
pub unsafe extern "C" fn dgeqr(a: *mut f64, m: usize, n: usize, tau: *mut f64, q: *mut f64, qc: usize) {
    let k = if m < n { m } else { n };
    for j in 0..k {
        let x = a.add(j * m + j);
        let t = larfg(x, m - j);
        *tau.add(j) = t;
        if j + 1 < n {
            larf_left(x, m - j, t, x.add(m), m, n - j - 1);
        }
    }
    if qc == 0 {
        return;
    }
    for i in 0..m * qc {
        *q.add(i) = 0.0;
    }
    for j in 0..qc {
        *q.add(j * m + j) = 1.0;
    }
    for j in (0..k).rev() {
        let (v, t, x) = (a.add(j * m + j), *tau.add(j), q.add(j * m + j));
        if j + 1 < qc {
            larf_left(v, m - j, t, x.add(m), m, qc - j - 1);
        }
        *x = 1.0 - t;
        for i in 1..m - j {
            *x.add(i) = -t * *v.add(i);
        }
    }
}

/// Q' B from dgeqr's a and tau, without forming Q: the m x nb B (by columns) overwritten by H_{k-1} ... H_1 H_0 B.
#[no_mangle]
pub unsafe extern "C" fn dqtb(a: *const f64, tau: *const f64, m: usize, k: usize, b: *mut f64, nb: usize) {
    for j in 0..k {
        larf_left(a.add(j * m + j), m - j, *tau.add(j), b.add(j), m, nb);
    }
}

// ------------------------------------------------------------------ symmetric eigenproblem

/// 2^-966: far above the numbers that have lost digits (below 2^-1022), and nothing beside a matrix of ordinary
/// size.  Off-diagonal entries of the reduced matrices up to it are taken for 0: a rotation made of two numbers
/// that have lost digits isn't one, so eigh(ones((58, 58))) had vectors that were not orthogonal.
const TINY: f64 = f64::from_bits(((1023 - 966) as u64) << 52);
/// Below 2^-900 the norm of a column has too few digits for a reflection (the entries' own rounding, near 2^-1074):
/// it is multiplied by 2^600 first, exactly.
const FAINT: f64 = f64::from_bits(((1023 - 900) as u64) << 52);
const UP: f64 = f64::from_bits(((1023 + 600) as u64) << 52);

/// tred2 + tql2.  w (n x n): on entry the transpose of the symmetric
/// matrix; on exit row j is the eigenvector of d[j] (unsorted).  d, e: n
/// doubles each.  Returns 0, or 1 if QL did not converge.  As symEig() in
/// the TS, whose V[r][c] is w[c * n + r] here.
#[no_mangle]
pub unsafe extern "C" fn dsyev(w: *mut f64, n: usize, d: *mut f64, e: *mut f64) -> i32 {
    macro_rules! v {
        ($r:expr, $c:expr) => {
            *w.add(($c) * n + ($r))
        };
    }
    macro_rules! d {
        ($i:expr) => {
            *d.add($i)
        };
    }
    macro_rules! e {
        ($i:expr) => {
            *e.add($i)
        };
    }
    for j in 0..n {
        d!(j) = v!(n - 1, j);
        e!(j) = 0.0;
    }
    // Householder reduction to tridiagonal form
    for i in (1..n).rev() {
        let mut scale = 0.0;
        let mut h = 0.0;
        for k in 0..i {
            scale += abs(d!(k));
        }
        if scale == 0.0 {
            e!(i) = d!(i - 1);
            for j in 0..i {
                d!(j) = v!(i - 1, j);
                v!(i, j) = 0.0;
                v!(j, i) = 0.0;
            }
        } else {
            for k in 0..i {
                d!(k) /= scale;
                h += d!(k) * d!(k);
            }
            let mut f = d!(i - 1);
            let mut g = sqrt(h);
            if f > 0.0 {
                g = -g;
            }
            e!(i) = scale * g;
            h -= f * g;
            d!(i - 1) = f - g;
            for j in 0..i {
                e!(j) = 0.0;
            }
            for j in 0..i {
                f = d!(j);
                v!(j, i) = f;
                g = e!(j) + v!(j, j) * f;
                let col = w.add(j * n);
                for k in j + 1..i {
                    g += *col.add(k) * d!(k);
                }
                axpy(e.add(j + 1), col.add(j + 1), f, i - j - 1);
                e!(j) = g;
            }
            f = 0.0;
            for j in 0..i {
                e!(j) /= h;
                f += e!(j) * d!(j);
            }
            let hh = f / (h + h);
            axpy_neg(e, d, hh, i);
            for j in 0..i {
                f = d!(j);
                g = e!(j);
                // V[k][j] -= f e[k] + g d[k], k = j..i-1
                let col = w.add(j * n);
                let (fv, gv) = (f64x2_splat(f), f64x2_splat(g));
                let mut k = j;
                while k + 2 <= i {
                    let t = f64x2_add(f64x2_mul(fv, ld(e.add(k))), f64x2_mul(gv, ld(d.add(k))));
                    st(col.add(k), f64x2_sub(ld(col.add(k)), t));
                    k += 2;
                }
                if k < i {
                    *col.add(k) -= f * e!(k) + g * d!(k);
                }
                d!(j) = v!(i - 1, j);
                v!(i, j) = 0.0;
            }
        }
        d!(i) = h;
    }
    // accumulate the transformations
    for i in 0..n - 1 {
        v!(n - 1, i) = v!(i, i);
        v!(i, i) = 1.0;
        let h = d!(i + 1);
        let ci = w.add((i + 1) * n);
        if h != 0.0 {
            for k in 0..=i {
                d!(k) = *ci.add(k) / h;
            }
            for j in 0..=i {
                let cj = w.add(j * n);
                let mut g = 0.0;
                for k in 0..=i {
                    g += *ci.add(k) * *cj.add(k);
                }
                axpy_neg(cj, d, g, i + 1);
            }
        }
        for k in 0..=i {
            *ci.add(k) = 0.0;
        }
    }
    for j in 0..n {
        d!(j) = v!(n - 1, j);
        v!(n - 1, j) = 0.0;
    }
    v!(n - 1, n - 1) = 1.0;
    e!(0) = 0.0;
    // implicit QL
    for i in 1..n {
        e!(i - 1) = e!(i);
    }
    e!(n - 1) = 0.0;
    let mut f = 0.0;
    let mut tst1 = 0.0;
    let eps = f64::EPSILON;
    for l in 0..n {
        tst1 = jsmax(tst1, abs(d!(l)) + abs(e!(l)));
        let mut m = l;
        while m < n {
            if abs(e!(m)) <= eps * tst1 + TINY {
                break;
            }
            m += 1;
        }
        if m > l {
            let mut iter = 0;
            loop {
                iter += 1;
                if iter > 300 {
                    return 1;
                }
                let mut g = d!(l);
                let mut p = (d!(l + 1) - g) / (2.0 * e!(l));
                let mut r = hypot(p, 1.0);
                if p < 0.0 {
                    r = -r;
                }
                d!(l) = e!(l) / (p + r);
                d!(l + 1) = e!(l) * (p + r);
                let dl1 = d!(l + 1);
                let mut h = g - d!(l);
                for i in l + 2..n {
                    d!(i) -= h;
                }
                f += h;
                p = d!(m);
                let mut c = 1.0;
                let mut c2 = c;
                let mut c3 = c;
                let el1 = e!(l + 1);
                let mut s = 0.0;
                let mut s2 = 0.0;
                for i in (l..m).rev() {
                    c3 = c2;
                    c2 = c;
                    s2 = s;
                    g = c * e!(i);
                    h = c * p;
                    r = hypot(p, e!(i));
                    e!(i + 1) = s * r;
                    s = e!(i) / r;
                    c = p / r;
                    p = c * d!(i) - s * g;
                    d!(i + 1) = h + s * (c * g + s * d!(i));
                    // V[k][i+1] = s V[k][i] + c V[k][i+1]; V[k][i] = c V[k][i] - s V[k][i+1]
                    let (x, y) = (w.add(i * n), w.add((i + 1) * n));
                    let (sv, cv) = (f64x2_splat(s), f64x2_splat(c));
                    let mut k = 0;
                    while k + 2 <= n {
                        let (xv, yv) = (ld(x.add(k)), ld(y.add(k)));
                        st(y.add(k), f64x2_add(f64x2_mul(sv, xv), f64x2_mul(cv, yv)));
                        st(x.add(k), f64x2_sub(f64x2_mul(cv, xv), f64x2_mul(sv, yv)));
                        k += 2;
                    }
                    if k < n {
                        let (xv, yv) = (*x.add(k), *y.add(k));
                        *y.add(k) = s * xv + c * yv;
                        *x.add(k) = c * xv - s * yv;
                    }
                }
                p = (-s * s2 * c3 * el1 * e!(l)) / dl1;
                e!(l) = s * p;
                d!(l) = c * p;
                if !(abs(e!(l)) > eps * tst1 + TINY) {
                    break;
                }
            }
        }
        d!(l) = d!(l) + f;
        e!(l) = 0.0;
    }
    0
}

// ------------------------------------------------------------------ SVD

/// Golub-Kahan-Reinsch SVD of an m x n matrix, m >= n, as gkrSVD() in the
/// TS.  a: the matrix by columns (destroyed); u: n columns of length m;
/// v: n columns of length n; s: n + 1 doubles; e: n doubles; work: m
/// doubles.  Returns 0, or 1 if it did not converge.
#[no_mangle]
pub unsafe extern "C" fn dgesvd(a: *mut f64, m: usize, n: usize, u: *mut f64, v: *mut f64, s: *mut f64, e: *mut f64, work: *mut f64) -> i32 {
    macro_rules! A {
        ($r:expr, $c:expr) => {
            *a.add(($c) * m + ($r))
        };
    }
    macro_rules! U {
        ($r:expr, $c:expr) => {
            *u.add(($c) * m + ($r))
        };
    }
    macro_rules! V {
        ($r:expr, $c:expr) => {
            *v.add(($c) * n + ($r))
        };
    }
    macro_rules! S {
        ($i:expr) => {
            *s.add($i)
        };
    }
    macro_rules! E {
        ($i:expr) => {
            *e.add($i)
        };
    }
    let col = |p: *mut f64, len: usize, c: usize| p.add(c * len);
    let nu = if m < n { m } else { n };
    let nct = if m - 1 < n { m - 1 } else { n };
    let nrt = {
        let t = n as isize - 2;
        let t = if t < m as isize { t } else { m as isize };
        if t > 0 { t as usize } else { 0 }
    };
    for i in 0..=n {
        S!(i) = 0.0;
    }
    for i in 0..n {
        E!(i) = 0.0;
    }
    for i in 0..m * nu {
        *u.add(i) = 0.0;
    }
    for i in 0..n * n {
        *v.add(i) = 0.0;
    }
    let kmax = if nct > nrt { nct } else { nrt };
    for k in 0..kmax {
        let ak = col(a, m, k);
        if k < nct {
            S!(k) = nrm2(ak.add(k), m - k);
            let faint = S!(k) < FAINT;
            if S!(k) != 0.0 {
                if faint {
                    for i in k..m {
                        *ak.add(i) *= UP;
                    }
                    S!(k) = nrm2(ak.add(k), m - k);
                }
                if A!(k, k) < 0.0 {
                    S!(k) = -S!(k);
                }
                let sk = S!(k);
                for i in k..m {
                    *ak.add(i) /= sk;
                }
                A!(k, k) += 1.0;
                if faint {
                    S!(k) /= UP;
                }
            }
            S!(k) = -S!(k);
        }
        for j in k + 1..n {
            if k < nct && S!(k) != 0.0 {
                let aj = col(a, m, j);
                let mut t = 0.0;
                for i in k..m {
                    t += *ak.add(i) * *aj.add(i);
                }
                t = -t / A!(k, k);
                axpy(aj.add(k), ak.add(k), t, m - k);
            }
            E!(j) = A!(k, j);
        }
        if k < nct {
            for i in k..m {
                U!(i, k) = A!(i, k);
            }
        }
        if k < nrt {
            E!(k) = nrm2(e.add(k + 1), n - k - 1);
            let faint = E!(k) < FAINT;
            if E!(k) != 0.0 {
                if faint {
                    for i in k + 1..n {
                        E!(i) *= UP;
                    }
                    E!(k) = nrm2(e.add(k + 1), n - k - 1);
                }
                if E!(k + 1) < 0.0 {
                    E!(k) = -E!(k);
                }
                let ek = E!(k);
                for i in k + 1..n {
                    E!(i) /= ek;
                }
                E!(k + 1) += 1.0;
                if faint {
                    E!(k) /= UP;
                }
            }
            E!(k) = -E!(k);
            if k + 1 < m && E!(k) != 0.0 {
                for i in k + 1..m {
                    *work.add(i) = 0.0;
                }
                for j in k + 1..n {
                    axpy(work.add(k + 1), col(a, m, j).add(k + 1), E!(j), m - k - 1);
                }
                for j in k + 1..n {
                    let t = -E!(j) / E!(k + 1);
                    axpy(col(a, m, j).add(k + 1), work.add(k + 1), t, m - k - 1);
                }
            }
            for i in k + 1..n {
                V!(i, k) = E!(i);
            }
        }
    }
    let mut p = if n < m + 1 { n } else { m + 1 };
    if nct < n {
        S!(nct) = A!(nct, nct);
    }
    if m < p {
        S!(p - 1) = 0.0;
    }
    if nrt + 1 < p {
        E!(nrt) = A!(nrt, p - 1);
    }
    E!(p - 1) = 0.0;
    for j in nct..nu {
        for i in 0..m {
            U!(i, j) = 0.0;
        }
        U!(j, j) = 1.0;
    }
    for k in (0..nct).rev() {
        let uk = col(u, m, k);
        if S!(k) != 0.0 {
            for j in k + 1..nu {
                let uj = col(u, m, j);
                let mut t = 0.0;
                for i in k..m {
                    t += *uk.add(i) * *uj.add(i);
                }
                t = -t / U!(k, k);
                axpy(uj.add(k), uk.add(k), t, m - k);
            }
            for i in k..m {
                U!(i, k) = -U!(i, k);
            }
            U!(k, k) = 1.0 + U!(k, k);
            if k >= 1 {
                for i in 0..k - 1 {
                    U!(i, k) = 0.0;
                }
            }
        } else {
            for i in 0..m {
                U!(i, k) = 0.0;
            }
            U!(k, k) = 1.0;
        }
    }
    for k in (0..n).rev() {
        if k < nrt && E!(k) != 0.0 {
            let vk = col(v, n, k);
            for j in k + 1..nu {
                let vj = col(v, n, j);
                let mut t = 0.0;
                for i in k + 1..n {
                    t += *vk.add(i) * *vj.add(i);
                }
                t = -t / V!(k + 1, k);
                axpy(vj.add(k + 1), vk.add(k + 1), t, n - k - 1);
            }
        }
        for i in 0..n {
            V!(i, k) = 0.0;
        }
        V!(k, k) = 1.0;
    }
    let pp = p - 1;
    let eps = f64::EPSILON;
    let tiny = TINY;
    let mut iter = 0usize;
    while p > 0 {
        let pi = p as isize;
        let mut k: isize = pi - 2;
        while k >= -1 {
            if k == -1 {
                break;
            }
            let ku = k as usize;
            if abs(E!(ku)) <= tiny + eps * (abs(S!(ku)) + abs(S!(ku + 1))) {
                E!(ku) = 0.0;
                break;
            }
            k -= 1;
        }
        let kase;
        if k == pi - 2 {
            kase = 4;
        } else {
            let mut ks: isize = pi - 1;
            while ks >= k {
                if ks == k {
                    break;
                }
                let ksu = ks as usize;
                let t = (if ks != pi { abs(E!(ksu)) } else { 0.0 }) + (if ks != k + 1 { abs(E!(ksu - 1)) } else { 0.0 });
                if abs(S!(ksu)) <= tiny + eps * t {
                    S!(ksu) = 0.0;
                    break;
                }
                ks -= 1;
            }
            if ks == k {
                kase = 3;
            } else if ks == pi - 1 {
                kase = 1;
            } else {
                kase = 2;
                k = ks;
            }
        }
        k += 1;
        let k = k as usize;
        iter += 1;
        if iter > 75 * n + 1000 {
            return 1;
        }
        if kase == 1 {
            let mut f = E!(p - 2);
            E!(p - 2) = 0.0;
            let mut j = p - 2;
            loop {
                let t = hypot(S!(j), f);
                let cs = S!(j) / t;
                let sn = f / t;
                S!(j) = t;
                if j != k {
                    f = -sn * E!(j - 1);
                    E!(j - 1) = cs * E!(j - 1);
                }
                rot(col(v, n, j), col(v, n, p - 1), n, cs, sn);
                if j == k {
                    break;
                }
                j -= 1;
            }
        } else if kase == 2 {
            let mut f = E!(k - 1);
            E!(k - 1) = 0.0;
            for j in k..p {
                let t = hypot(S!(j), f);
                let cs = S!(j) / t;
                let sn = f / t;
                S!(j) = t;
                f = -sn * E!(j);
                E!(j) = cs * E!(j);
                rot(col(u, m, j), col(u, m, k - 1), m, cs, sn);
            }
        } else if kase == 3 {
            let scale = jsmax(jsmax(jsmax(jsmax(abs(S!(p - 1)), abs(S!(p - 2))), abs(E!(p - 2))), abs(S!(k))), abs(E!(k)));
            let sp = S!(p - 1) / scale;
            let spm1 = S!(p - 2) / scale;
            let epm1 = E!(p - 2) / scale;
            let sk = S!(k) / scale;
            let ek = E!(k) / scale;
            let b = ((spm1 + sp) * (spm1 - sp) + epm1 * epm1) / 2.0;
            let c = sp * epm1 * (sp * epm1);
            let mut shift = 0.0;
            if b != 0.0 || c != 0.0 {
                shift = sqrt(b * b + c);
                if b < 0.0 {
                    shift = -shift;
                }
                shift = c / (b + shift);
            }
            let mut f = (sk + sp) * (sk - sp) + shift;
            let mut g = sk * ek;
            for j in k..p - 1 {
                let mut t = hypot(f, g);
                let mut cs = f / t;
                let mut sn = g / t;
                if j != k {
                    E!(j - 1) = t;
                }
                f = cs * S!(j) + sn * E!(j);
                E!(j) = cs * E!(j) - sn * S!(j);
                g = sn * S!(j + 1);
                S!(j + 1) = cs * S!(j + 1);
                rot(col(v, n, j), col(v, n, j + 1), n, cs, sn);
                t = hypot(f, g);
                cs = f / t;
                sn = g / t;
                S!(j) = t;
                f = cs * E!(j) + sn * S!(j + 1);
                S!(j + 1) = -sn * E!(j) + cs * S!(j + 1);
                g = sn * E!(j + 1);
                E!(j + 1) = cs * E!(j + 1);
                if j < m - 1 {
                    rot(col(u, m, j), col(u, m, j + 1), m, cs, sn);
                }
            }
            E!(p - 2) = f;
        } else {
            let mut k = k;
            if S!(k) <= 0.0 {
                S!(k) = if S!(k) < 0.0 { -S!(k) } else { 0.0 };
                for i in 0..=pp {
                    V!(i, k) = -V!(i, k);
                }
            }
            while k < pp {
                if S!(k) >= S!(k + 1) {
                    break;
                }
                let t = S!(k);
                S!(k) = S!(k + 1);
                S!(k + 1) = t;
                if k < n - 1 {
                    swap(col(v, n, k), col(v, n, k + 1), n);
                }
                if k < m - 1 {
                    swap(col(u, m, k), col(u, m, k + 1), m);
                }
                k += 1;
            }
            iter = 0;
            p -= 1;
        }
    }
    0
}
