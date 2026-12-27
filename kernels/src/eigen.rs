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

#[inline(never)]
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

const GRADED: f64 = (1u64 << 30) as f64;
const GRADED_COLUMNS: usize = 50;

/// 0 if the singular values of the n x n bidiagonal (d, e) span less than 2^30, else the power of 2 to multiply d and e
/// by, as spread() in the TS.
unsafe fn spread(n: usize, d: *const f64, e: *const f64) -> f64 {
    let mut mu = abs(*d);
    let (mut least, mut most) = (mu, mu);
    for i in 1..n {
        let (x, y) = (abs(*d.add(i)), abs(*e.add(i - 1)));
        most = jsmax(jsmax(most, x), y);
        if mu != 0.0 {
            mu = x * (mu / (mu + y));
        }
        least = if mu < least { mu } else { least };
    }
    if !(most < f64::INFINITY && most > 0.0 && least * GRADED <= most) {
        return 0.0;
    }
    const P500: f64 = f64::from_bits((1023 + 500) << 52);
    const P1000: f64 = f64::from_bits((1023 + 1000) << 52);
    let mut up = 1.0;
    while up < P1000 && most * up < P500 {
        up *= 2.0;
    }
    up
}

// (LAPACK's SAFMIN and EPS; dbdsqr's TOL is min(100, EPS^(-1/8)) EPS)
const SAFMIN: f64 = f64::MIN_POSITIVE;
const EPS: f64 = f64::EPSILON / 2.0;
const TOL: f64 = f64::from_bits(0x3d08ace5422aa0db);
// (what an entry of e counts as 0 beside: bdsqr's fine in the TS)
const NEAR: f64 = f64::EPSILON;

/// |a| with b's sign.
fn sign(a: f64, b: f64) -> f64 {
    f64::from_bits(abs(a).to_bits() | (b.to_bits() & (1u64 << 63)))
}

/// LAPACK's dlartg: (c, s, r) with [c s; -s c] [f; g] = [r; 0].
#[inline(never)]
fn lartg(f: f64, g: f64) -> (f64, f64, f64) {
    // sqrt(SAFMIN) = 2^-511, sqrt(1 / SAFMIN / 2) = 2^510.5
    const RTMIN: f64 = f64::from_bits((1023 - 511) << 52);
    let rtmax = sqrt(1.0 / SAFMIN / 2.0);
    let (f1, g1) = (abs(f), abs(g));
    if g == 0.0 {
        return (1.0, 0.0, f);
    }
    if f == 0.0 {
        return (0.0, sign(1.0, g), g1);
    }
    if f1 > RTMIN && f1 < rtmax && g1 > RTMIN && g1 < rtmax {
        let d = sqrt(f * f + g * g);
        let r = sign(d, f);
        return (f1 / d, g / r, r);
    }
    let big = jsmax(jsmax(SAFMIN, f1), g1);
    let u = if big > 1.0 / SAFMIN { 1.0 / SAFMIN } else { big };
    let (fs, gs) = (f / u, g / u);
    let d = sqrt(fs * fs + gs * gs);
    let r = sign(d, f);
    (abs(fs) / d, gs / r, r * u)
}

/// LAPACK's dlas2: the smaller singular value of [f g; 0 h].
fn las2(f: f64, g: f64, h: f64) -> f64 {
    let (fa, ga, ha) = (abs(f), abs(g), abs(h));
    let (fhmn, fhmx) = if fa < ha { (fa, ha) } else { (ha, fa) };
    if fhmn == 0.0 {
        return 0.0;
    }
    let (a, t) = (1.0 + fhmn / fhmx, (fhmx - fhmn) / fhmx);
    if ga < fhmx {
        let q = ga / fhmx;
        let au = q * q;
        return fhmn * (2.0 / (sqrt(a * a + au) + sqrt(t * t + au)));
    }
    let au = fhmx / ga;
    if au == 0.0 {
        return (fhmn * fhmx) / ga;
    }
    let (x, y) = (a * au, t * au);
    let c = 1.0 / (sqrt(1.0 + x * x) + sqrt(1.0 + y * y));
    let r = fhmn * c * au;
    r + r
}

/// LAPACK's dlasv2: the SVD of [f g; 0 h], (ssmin, ssmax, snr, csr, snl, csl).
fn lasv2(f: f64, g: f64, h: f64) -> (f64, f64, f64, f64, f64, f64) {
    let (mut ft, mut fa, mut ht, mut ha) = (f, abs(f), h, abs(h));
    let mut pmax = 1;
    let swapped = ha > fa;
    if swapped {
        pmax = 3;
        core::mem::swap(&mut ft, &mut ht);
        core::mem::swap(&mut fa, &mut ha);
    }
    let (gt, ga) = (g, abs(g));
    let (mut ssmin, mut ssmax, mut clt, mut crt, mut slt, mut srt) = (ha, fa, 1.0, 1.0, 0.0, 0.0);
    if ga != 0.0 {
        let mut small = true;
        if ga > fa {
            pmax = 2;
            if fa / ga < EPS {
                small = false;
                ssmax = ga;
                ssmin = if ha > 1.0 { fa / (ga / ha) } else { (fa / ga) * ha };
                clt = 1.0;
                slt = ht / gt;
                srt = 1.0;
                crt = ft / gt;
            }
        }
        if small {
            let d = fa - ha;
            let mut l = if d == fa { 1.0 } else { d / fa };
            let m = gt / ft;
            let mut t = 2.0 - l;
            let (mm, tt) = (m * m, t * t);
            let s = sqrt(tt + mm);
            let r = if l == 0.0 { abs(m) } else { sqrt(l * l + mm) };
            let a = 0.5 * (s + r);
            ssmin = ha / a;
            ssmax = fa * a;
            t = if mm != 0.0 {
                (m / (s + t) + m / (r + l)) * (1.0 + a)
            } else if l == 0.0 {
                sign(2.0, ft) * sign(1.0, gt)
            } else {
                gt / sign(d, ft) + m / t
            };
            l = sqrt(t * t + 4.0);
            crt = 2.0 / l;
            srt = t / l;
            clt = (crt + srt * m) / a;
            slt = ((ht / ft) * srt) / a;
        }
    }
    let (csl, snl, csr, snr) = if swapped { (srt, crt, slt, clt) } else { (clt, slt, crt, srt) };
    let tsign = match pmax {
        1 => sign(1.0, csr) * sign(1.0, csl) * sign(1.0, f),
        2 => sign(1.0, snr) * sign(1.0, csl) * sign(1.0, g),
        _ => sign(1.0, snr) * sign(1.0, snl) * sign(1.0, h),
    };
    (sign(ssmin, tsign * sign(1.0, f) * sign(1.0, h)), sign(ssmax, tsign), snr, csr, snl, csl)
}

/// The rotation of the columns i and i + 1 of x, each len long, by (c, s), left out where it is none.
#[inline(never)]
unsafe fn turn(x: *mut f64, len: usize, i: usize, c: f64, s: f64) {
    if c != 1.0 || s != 0.0 {
        rot(x.add(i * len), x.add((i + 1) * len), len, c, s)
    }
}

/// LAPACK's dbdsqr on the upper bidiagonal d (n), e (n - 1): every singular value to its own relative accuracy, in
/// descending order, v's columns (n long) and u's (m long) turned with it.  As bdsqr() in the TS; 1 if it did not converge.
unsafe fn bdsqr(n: usize, d: *mut f64, e: *mut f64, v: *mut f64, u: *mut f64, m: usize) -> i32 {
    let d = core::slice::from_raw_parts_mut(d, n);
    let e = core::slice::from_raw_parts_mut(e, n);
    let mut sminoa = abs(d[0]);
    let mut mu = sminoa;
    for i in 1..n {
        if sminoa == 0.0 {
            break;
        }
        mu = abs(d[i]) * (mu / (mu + abs(e[i - 1])));
        sminoa = if mu < sminoa { mu } else { sminoa };
    }
    let nf = n as f64;
    sminoa /= sqrt(nf);
    let thresh = jsmax(NEAR * sminoa, 6.0 * (nf * (nf * SAFMIN)));
    let mut left = 6.0 * nf * nf;
    let (mut oldll, mut oldhi, mut down) = (usize::MAX, usize::MAX, true);
    // (the block being worked on: rows ll..=hi)
    let mut hi = n - 1;
    'next: while hi > 0 {
        if left < 0.0 {
            return 1;
        }
        let mut smax = abs(d[hi]);
        let mut ll = 0;
        let mut i = hi;
        while i > 0 {
            i -= 1;
            let (x, y) = (abs(d[i]), abs(e[i]));
            if y <= thresh {
                e[i] = 0.0;
                ll = i + 1;
                break;
            }
            smax = jsmax(jsmax(smax, x), y);
        }
        if ll == hi {
            hi -= 1;
            continue;
        }
        if ll + 1 == hi {
            let (least, most, sinr, cosr, sinl, cosl) = lasv2(d[ll], e[ll], d[hi]);
            d[ll] = most;
            e[ll] = 0.0;
            d[hi] = least;
            // (also where it is none: the sign of a zero, as in the TS)
            rot(v.add(ll * n), v.add((ll + 1) * n), n, cosr, sinr);
            rot(u.add(ll * m), u.add((ll + 1) * m), m, cosl, sinl);
            if ll == 0 {
                break;
            }
            hi = ll - 1;
            continue;
        }
        if oldhi == usize::MAX || ll > oldhi || hi < oldll {
            down = abs(d[ll]) >= abs(d[hi]);
        }
        // the tests for a small e, and a lower bound of the smallest singular value
        let mut smin;
        if down {
            if abs(e[hi - 1]) <= NEAR * abs(d[hi]) {
                e[hi - 1] = 0.0;
                continue;
            }
            mu = abs(d[ll]);
            smin = mu;
            for i in ll..hi {
                if abs(e[i]) <= NEAR * mu {
                    e[i] = 0.0;
                    continue 'next;
                }
                mu = abs(d[i + 1]) * (mu / (mu + abs(e[i])));
                smin = if mu < smin { mu } else { smin };
            }
        } else {
            if abs(e[ll]) <= NEAR * abs(d[ll]) {
                e[ll] = 0.0;
                continue;
            }
            mu = abs(d[hi]);
            smin = mu;
            for i in (ll..hi).rev() {
                if abs(e[i]) <= NEAR * mu {
                    e[i] = 0.0;
                    continue 'next;
                }
                mu = abs(d[i]) * (mu / (mu + abs(e[i])));
                smin = if mu < smin { mu } else { smin };
            }
        }
        oldll = ll;
        oldhi = hi;
        // the shift, none where it would cost relative accuracy
        let mut shift = 0.0;
        if !(nf * TOL * (smin / smax) <= jsmax(EPS, 0.01 * TOL)) {
            let sll;
            if down {
                sll = abs(d[ll]);
                shift = las2(d[hi - 1], e[hi - 1], d[hi]);
            } else {
                sll = abs(d[hi]);
                shift = las2(d[ll], e[ll], d[ll + 1]);
            }
            let q = shift / sll;
            if sll > 0.0 && q * q < EPS {
                shift = 0.0;
            }
        }
        left -= (hi - ll) as f64;
        if shift == 0.0 {
            let (mut cs, mut oldcs, mut oldsn) = (1.0, 1.0, 0.0);
            if down {
                for i in ll..hi {
                    let (c, s, r) = lartg(d[i] * cs, e[i]);
                    if i > ll {
                        e[i - 1] = oldsn * r;
                    }
                    let (c2, s2, r2) = lartg(oldcs * r, d[i + 1] * s);
                    d[i] = r2;
                    turn(v, n, i, c, s);
                    turn(u, m, i, c2, s2);
                    (cs, oldcs, oldsn) = (c, c2, s2);
                }
                let h = d[hi] * cs;
                d[hi] = h * oldcs;
                e[hi - 1] = h * oldsn;
            } else {
                for i in (ll + 1..=hi).rev() {
                    let (c, s, r) = lartg(d[i] * cs, e[i - 1]);
                    if i < hi {
                        e[i] = oldsn * r;
                    }
                    let (c2, s2, r2) = lartg(oldcs * r, d[i - 1] * s);
                    d[i] = r2;
                    turn(v, n, i - 1, c2, -s2);
                    turn(u, m, i - 1, c, -s);
                    (cs, oldcs, oldsn) = (c, c2, s2);
                }
                let h = d[ll] * cs;
                d[ll] = h * oldcs;
                e[ll] = h * oldsn;
            }
        } else if down {
            let mut f = (abs(d[ll]) - shift) * (sign(1.0, d[ll]) + shift / d[ll]);
            let mut g = e[ll];
            for i in ll..hi {
                let (cosr, sinr, r) = lartg(f, g);
                if i > ll {
                    e[i - 1] = r;
                }
                f = cosr * d[i] + sinr * e[i];
                e[i] = cosr * e[i] - sinr * d[i];
                g = sinr * d[i + 1];
                d[i + 1] = cosr * d[i + 1];
                let (cosl, sinl, r) = lartg(f, g);
                d[i] = r;
                f = cosl * e[i] + sinl * d[i + 1];
                d[i + 1] = cosl * d[i + 1] - sinl * e[i];
                if i < hi - 1 {
                    g = sinl * e[i + 1];
                    e[i + 1] = cosl * e[i + 1];
                }
                turn(v, n, i, cosr, sinr);
                turn(u, m, i, cosl, sinl);
            }
            e[hi - 1] = f;
        } else {
            let mut f = (abs(d[hi]) - shift) * (sign(1.0, d[hi]) + shift / d[hi]);
            let mut g = e[hi - 1];
            for i in (ll + 1..=hi).rev() {
                let (cosr, sinr, r) = lartg(f, g);
                if i < hi {
                    e[i] = r;
                }
                f = cosr * d[i] + sinr * e[i - 1];
                e[i - 1] = cosr * e[i - 1] - sinr * d[i];
                g = sinr * d[i - 1];
                d[i - 1] = cosr * d[i - 1];
                let (cosl, sinl, r) = lartg(f, g);
                d[i] = r;
                f = cosl * e[i - 1] + sinl * d[i - 1];
                d[i - 1] = cosl * d[i - 1] - sinl * e[i - 1];
                if i > ll + 1 {
                    g = sinl * e[i - 2];
                    e[i - 2] = cosl * e[i - 2];
                }
                turn(v, n, i - 1, cosl, -sinl);
                turn(u, m, i - 1, cosr, -sinr);
            }
            e[ll] = f;
        }
        let end = if down { hi - 1 } else { ll };
        if abs(e[end]) <= thresh {
            e[end] = 0.0;
        }
    }
    for i in 0..n {
        if d[i] < 0.0 {
            d[i] = -d[i];
            for k in i * n..(i + 1) * n {
                *v.add(k) = -*v.add(k);
            }
        } else if d[i] == 0.0 {
            d[i] = 0.0;
        }
    }
    for last in (1..n).rev() {
        let mut at = 0;
        for j in 1..=last {
            if d[j] <= d[at] {
                at = j;
            }
        }
        if at != last {
            d.swap(at, last);
            swap(v.add(at * n), v.add(last * n), n);
            swap(u.add(at * m), u.add(last * m), m);
        }
    }
    0
}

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
    let up = if n > GRADED_COLUMNS { spread(n, s, e) } else { 0.0 };
    if up != 0.0 {
        for i in 0..n {
            S!(i) *= up;
            E!(i) *= up;
        }
        let failed = bdsqr(n, s, e, v, u, m);
        for i in 0..n {
            S!(i) /= up;
        }
        return failed;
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
