//! The general real eigenproblem as LAPACK's dgeev computes it, so that the
//! eigenvalues come in the order NumPy gives them: Hessenberg reduction
//! (dgehd2, dorghr), the QR algorithm (dhseqr: dlahqr, and past 75 rows the
//! small-bulge multishift dlaqr0 with aggressive early deflation, dlaqr1-5,
//! dtrexc, dlaexc, dlasy2, dlanv2) and the eigenvectors of the Schur form
//! (dtrevc3, dlaln2, dladiv).  Ported from the reference LAPACK Fortran
//! (modified BSD, see NOTICE.md); src/runtime/geev.ts is the same code in
//! TypeScript, operation for operation.
//!
//! Matrices are by columns and indices start at 1, as in LAPACK.

#![no_std]
use core::arch::wasm32::*;

extern "C" {
    /// The matrix product of kernels/src/lib.rs, which this crate is linked into
    fn dgemm(a: *const f64, b: *const f64, c: *mut f64, m: usize, n: usize, k: usize, bp: *mut f64);
}

type P = *mut f64;
type I = isize;

const SAFMIN: f64 = f64::MIN_POSITIVE;
const ULP: f64 = f64::EPSILON;
/// dhseqr's crossover to dlaqr0, dlaqr0's least order, and dlaqr0's NIBBLE
const NMIN: I = 75;
const NTINY: I = 15;
const NIBBLE: I = 14;
/// the order a smaller matrix is padded to for dlaqr0 where dlahqr failed
const NL: I = 49;
/// rows (or columns) of a block update multiplied at a time
const CHUNK: I = 256;
/// eigenvectors transformed back at a time
const BACK: I = 64;

// (ld, st, abs, sqrt, axpy, axpy_neg and rot: as in kernels/src)
#[inline(always)]
unsafe fn ld(p: *const f64) -> v128 {
    v128_load(p as *const v128)
}
#[inline(always)]
unsafe fn st(p: *mut f64, v: v128) {
    v128_store(p as *mut v128, v)
}
#[inline(always)]
fn abs(x: f64) -> f64 {
    f64::from_bits(x.to_bits() & !(1u64 << 63))
}
#[inline(always)]
fn sqrt(x: f64) -> f64 {
    f64x2_extract_lane::<0>(f64x2_sqrt(f64x2_splat(x)))
}
/// y[0..len] += t * x[0..len]
#[inline(always)]
unsafe fn axpy(y: *mut f64, x: *const f64, t: f64, len: usize) {
    let tv = f64x2_splat(t);
    let mut i = 0;
    while i + 2 <= len {
        st(y.add(i), f64x2_add(ld(y.add(i)), f64x2_mul(tv, ld(x.add(i)))));
        i += 2;
    }
    if i < len {
        *y.add(i) += t * *x.add(i);
    }
}
/// y[0..len] -= f * x[0..len]
#[inline(always)]
unsafe fn axpy_neg(y: *mut f64, x: *const f64, f: f64, len: usize) {
    let fv = f64x2_splat(f);
    let mut t = 0;
    while t + 2 <= len {
        st(y.add(t), f64x2_sub(ld(y.add(t)), f64x2_mul(fv, ld(x.add(t)))));
        t += 2;
    }
    if t < len {
        *y.add(t) -= f * *x.add(t);
    }
}
/// x' = cs x + sn y, y' = -sn x + cs y
unsafe fn rot(x: *mut f64, y: *mut f64, len: usize, cs: f64, sn: f64) {
    let (c, s, ms) = (f64x2_splat(cs), f64x2_splat(sn), f64x2_splat(-sn));
    let mut i = 0;
    while i + 2 <= len {
        let (xv, yv) = (ld(x.add(i)), ld(y.add(i)));
        st(x.add(i), f64x2_add(f64x2_mul(c, xv), f64x2_mul(s, yv)));
        st(y.add(i), f64x2_add(f64x2_mul(ms, xv), f64x2_mul(c, yv)));
        i += 2;
    }
    if i < len {
        let (xv, yv) = (*x.add(i), *y.add(i));
        *x.add(i) = cs * xv + sn * yv;
        *y.add(i) = -sn * xv + cs * yv;
    }
}

/// a(i, j) of a matrix with leading dimension ld
macro_rules! at {
    ($a:expr, $ld:expr, $i:expr, $j:expr) => {
        *$a.offset(($i) - 1 + (($j) - 1) * $ld)
    };
}
/// x(i)
macro_rules! el {
    ($x:expr, $i:expr) => {
        *$x.offset(($i) - 1)
    };
}

#[inline(always)]
fn mx(a: f64, b: f64) -> f64 {
    if a > b {
        a
    } else {
        b
    }
}
#[inline(always)]
fn mn(a: f64, b: f64) -> f64 {
    if a < b {
        a
    } else {
        b
    }
}
#[inline(always)]
fn sign(a: f64, b: f64) -> f64 {
    f64::from_bits((a.to_bits() & !(1u64 << 63)) | (b.to_bits() & (1u64 << 63)))
}
#[inline(always)]
fn imin(a: I, b: I) -> I {
    if a < b {
        a
    } else {
        b
    }
}
#[inline(always)]
fn imax(a: I, b: I) -> I {
    if a > b {
        a
    } else {
        b
    }
}

#[inline(never)]
fn lapy2(x: f64, y: f64) -> f64 {
    let (x, y) = (abs(x), abs(y));
    let (w, z) = (mx(x, y), mn(x, y));
    if z == 0.0 || !w.is_finite() {
        return w;
    }
    let q = z / w;
    w * sqrt(1.0 + q * q)
}

/// (c, s): the rotation taking (f, g) to (r, 0)
#[inline(never)]
fn lartg(f: f64, g: f64) -> (f64, f64) {
    let safmax = 1.0 / SAFMIN;
    let (rtmin, rtmax) = (sqrt(SAFMIN), sqrt(safmax / 2.0));
    let (f1, g1) = (abs(f), abs(g));
    if g == 0.0 {
        return (1.0, 0.0);
    }
    if f == 0.0 {
        return (0.0, sign(1.0, g));
    }
    if f1 > rtmin && f1 < rtmax && g1 > rtmin && g1 < rtmax {
        let d = sqrt(f * f + g * g);
        return (f1 / d, g / sign(d, f));
    }
    let u = mn(safmax, mx(SAFMIN, mx(f1, g1)));
    let (fs, gs) = (f / u, g / u);
    let d = sqrt(fs * fs + gs * gs);
    (abs(fs) / d, gs / sign(d, f))
}

/// A positive number m 2^e of 64 bits, m's top one set: the x87 registers' format
#[derive(Clone, Copy)]
struct Ext {
    m: u64,
    e: i32,
}

/// p 2^e rounded to 64 bits, to nearest even (p != 0; its lowest bit may stand for all below it)
fn ext(p: u128, e: i32) -> Ext {
    let s = p.leading_zeros();
    let p = p << s;
    let (m, low, e) = ((p >> 64) as u64, p as u64, e - s as i32 + 64);
    if low > 1 << 63 || (low == 1 << 63 && m & 1 == 1) {
        if m == u64::MAX {
            return Ext { m: 1 << 63, e: e + 1 };
        }
        return Ext { m: m + 1, e };
    }
    Ext { m, e }
}

fn ext_add(a: Option<Ext>, b: Option<Ext>) -> Option<Ext> {
    let (a, b) = match (a, b) {
        (Some(a), Some(b)) => (a, b),
        (None, b) => return b,
        (a, None) => return a,
    };
    let (a, b) = if a.e >= b.e { (a, b) } else { (b, a) };
    let (d, q) = ((a.e - b.e) as u32, (b.m as u128) << 62);
    let small = if d > 126 { 1 } else { (q >> d) | ((q >> d) << d != q) as u128 };
    Some(ext(((a.m as u128) << 62) + small, a.e - 62))
}

fn ext_square(x: f64) -> Option<Ext> {
    let b = x.to_bits();
    let (m, t) = (b & ((1 << 52) - 1), (b >> 52 & 2047) as i32);
    let m = if t > 0 { m | 1 << 52 } else { m };
    if m == 0 {
        return None;
    }
    Some(ext(m as u128 * m as u128, 2 * (imax(t as I, 1) as i32 - 1075)))
}

/// 2^k, k from -1022 to 1023
#[inline(always)]
fn two(k: i32) -> f64 {
    f64::from_bits(((k + 1023) as u64) << 52)
}

/// The square root, rounded to 64 bits and that to a double
fn ext_sqrt(a: Ext) -> f64 {
    let s = 63 + ((a.e - 63) & 1);
    let (n, e) = ((a.m as u128) << s, (a.e - s) / 2);
    let mut q = (sqrt((n >> 64) as u64 as f64) * two(32)) as u64;
    if q < 1 << 63 {
        q = 1 << 63;
    }
    // (q is right to about 2^-52; one step of Newton's method, then by ones)
    let sq = q as u128 * q as u128;
    let (r, less) = if n >= sq { (n - sq, false) } else { (sq - n, true) };
    let c = ((r >> 32) as u64 as f64 * two(31) / q as f64) as u64;
    q = if less { q - c } else { q.saturating_add(c) };
    while q as u128 * q as u128 > n {
        q -= 1;
    }
    while q != u64::MAX && (q as u128 + 1) * (q as u128 + 1) <= n {
        q += 1;
    }
    let up = n - q as u128 * q as u128 > q as u128;
    let r = if up && q == u64::MAX {
        Ext { m: 1 << 63, e: e + 1 }
    } else {
        Ext { m: q + up as u64, e }
    };
    let sh = imax(11, (-1074 - r.e) as I) as u32;
    if sh > 64 {
        return 0.0;
    }
    let (m, sh2) = (r.m as u128, r.e + sh as i32);
    let k = m >> sh;
    let rest = m - (k << sh);
    let k = k + (rest > 1 << (sh - 1) || (rest == 1 << (sh - 1) && k & 1 == 1)) as u128;
    k as u64 as f64 * two(sh2 / 2) * two(sh2 - sh2 / 2)
}

/// The norm as the x87 instructions of OpenBLAS's x86-64 dnrm2 compute it: the squares and their sums rounded to 64
/// bits, summed in fours, the rest to the first
#[cold]
#[inline(never)]
unsafe fn norm_x87(x: P, n: I) -> f64 {
    let mut s: [Option<Ext>; 4] = [None; 4];
    let whole = n - n % 8;
    for i in 0..n {
        let k = if i < whole { (i % 4) as usize } else { 0 };
        s[k] = ext_add(s[k], ext_square(*x.offset(i)));
    }
    match ext_add(ext_add(ext_add(s[0], s[2]), s[1]), s[3]) {
        Some(a) => ext_sqrt(a),
        None => 0.0,
    }
}

/// p = v v's rounding error, exactly (Dekker)
#[inline(always)]
fn square_error(v: f64, p: f64) -> f64 {
    let t = 134217729.0 * v;
    let h = t - (t - v);
    let l = v - h;
    h * h - p + 2.0 * h * l + l * l
}

/// dnrm2 of x(1..n), to the bit as NumPy's OpenBLAS computes it on x86-64, in the 80-bit registers (norm_x87):
/// a last bit here can decide which eigenvalue deflates first.  The squares are summed in double-double, and where
/// that shows how the extended result rounds, within its error bound of n/8 + 5 units of 2^-64, it is the answer.
#[inline(never)]
unsafe fn dnrm2_x87(x: P, n: I) -> f64 {
    let (mut hi, mut lo) = (0.0, 0.0);
    for i in 0..n {
        let v = *x.offset(i);
        let q = v * v;
        let s = hi + q;
        let b = s - hi;
        lo += (hi - (s - b)) + (q - b) + square_error(v, q);
        hi = s;
    }
    let s = hi + lo;
    if s > 1e-240 && s < 1e280 {
        let r = sqrt(s);
        let p = r * r;
        let d = (s - p - square_error(r, p) + (lo - (s - hi))) / (2.0 * r);
        let b = r * (n as f64 * 0.125 + 5.0) * two(-64);
        if r + (d - b) == r + (d + b) {
            return r + d;
        }
    }
    norm_x87(x, n)
}

/// dlarfg: the reflector I - tau (1, x)(1, x)' taking (alpha, x) to
/// (beta, 0), x of n - 1 elements: x is overwritten; (beta, tau)
#[inline(never)]
unsafe fn larfg(n: I, alpha: f64, x: P) -> (f64, f64) {
    if n <= 1 {
        return (alpha, 0.0);
    }
    let mut alpha = alpha;
    let mut xnorm = dnrm2_x87(x, n - 1);
    if xnorm == 0.0 {
        return (alpha, 0.0);
    }
    let mut beta = -sign(lapy2(alpha, xnorm), alpha);
    let safmin = SAFMIN / (ULP / 2.0);
    let mut knt = 0;
    if abs(beta) < safmin {
        let r = 1.0 / safmin;
        loop {
            knt += 1;
            for i in 0..n - 1 {
                *x.offset(i) *= r;
            }
            beta *= r;
            alpha *= r;
            if !(abs(beta) < safmin && knt < 20) {
                break;
            }
        }
        xnorm = dnrm2_x87(x, n - 1);
        beta = -sign(lapy2(alpha, xnorm), alpha);
    }
    let tau = (beta - alpha) / beta;
    let s = 1.0 / (alpha - beta);
    for i in 0..n - 1 {
        *x.offset(i) *= s;
    }
    for _ in 0..knt {
        beta *= safmin;
    }
    (beta, tau)
}

/// dlarf1f leaves v's last zeros out, and A's last columns (rows) that are zero in the others: they keep the signs of
/// their zeros, which can decide which of two eigenvalues comes first.  v's length without its last zeros, from 1
unsafe fn last(m: I, v: P) -> I {
    let mut m = m;
    while m > 1 && *v.offset(m - 1) == 0.0 {
        m -= 1;
    }
    m
}
unsafe fn zeros(x: P, n: I, step: I) -> bool {
    let mut i = 0;
    while i < n && *x.offset(i * step) == 0.0 {
        i += 1;
    }
    i == n
}

/// dlarf1f: A (m x nc) = (I - tau v v') A, v of m elements, the first (not
/// read) 1.  Each v'A(:, j) is summed in order from the second term, the first
/// added last, as LAPACK 3.12.1 does it (so the eigenvalues of
/// np.ones((5, 5)), say, come in NumPy's order), four columns at a time.
#[inline(never)]
unsafe fn larf_left(m: I, nc: I, v: P, tau: f64, a: P, lda: I) {
    if tau == 0.0 {
        return;
    }
    let m = last(m, v);
    let mut nc = nc;
    while nc > 0 && zeros(a.offset((nc - 1) * lda), m, 1) {
        nc -= 1;
    }
    let mut j = 0;
    while j < nc {
        let k = imin(4, nc - j);
        let c0 = a.offset(j * lda);
        let mut w = [0.0f64; 4];
        if k == 4 {
            let (c1, c2, c3) = (c0.offset(lda), c0.offset(2 * lda), c0.offset(3 * lda));
            let (mut s, mut t) = (f64x2_splat(0.0), f64x2_splat(0.0));
            for i in 1..m {
                let x = f64x2_splat(*v.offset(i));
                s = f64x2_add(s, f64x2_mul(x, f64x2(*c0.offset(i), *c1.offset(i))));
                t = f64x2_add(t, f64x2_mul(x, f64x2(*c2.offset(i), *c3.offset(i))));
            }
            st(w.as_mut_ptr(), s);
            st(w.as_mut_ptr().add(2), t);
        } else {
            for q in 0..k {
                for i in 1..m {
                    w[q as usize] += *v.offset(i) * *c0.offset(q * lda + i);
                }
            }
        }
        for q in 0..k {
            let c = c0.offset(q * lda);
            let t = tau * (w[q as usize] + *c);
            *c -= t;
            axpy_neg(c.offset(1), v.offset(1), t, (m - 1) as usize);
        }
        j += k;
    }
}

/// dlarf1f: A (m x nc) = A (I - tau v v'), v of nc elements, the first (not
/// read) 1; w: m of scratch
#[inline(never)]
unsafe fn larf_right(m: I, nc: I, v: P, tau: f64, a: P, lda: I, w: P) {
    if tau == 0.0 {
        return;
    }
    let nc = last(nc, v);
    let mut m = m;
    while m > 0 && zeros(a.offset(m - 1), nc, lda) {
        m -= 1;
    }
    for i in 0..m {
        *w.offset(i) = 0.0;
    }
    let mut j = 1;
    while j + 4 <= nc {
        let c0 = a.offset(j * lda);
        let (c1, c2, c3) = (c0.offset(lda), c0.offset(2 * lda), c0.offset(3 * lda));
        let (x0, x1, x2, x3) = (*v.offset(j), *v.offset(j + 1), *v.offset(j + 2), *v.offset(j + 3));
        let (v0, v1, v2, v3) = (f64x2_splat(x0), f64x2_splat(x1), f64x2_splat(x2), f64x2_splat(x3));
        let mut i = 0;
        while i + 2 <= m {
            let mut s = f64x2_add(ld(w.offset(i)), f64x2_mul(v0, ld(c0.offset(i))));
            s = f64x2_add(s, f64x2_mul(v1, ld(c1.offset(i))));
            s = f64x2_add(s, f64x2_mul(v2, ld(c2.offset(i))));
            st(w.offset(i), f64x2_add(s, f64x2_mul(v3, ld(c3.offset(i)))));
            i += 2;
        }
        if i < m {
            *w.offset(i) = *w.offset(i) + x0 * *c0.offset(i) + x1 * *c1.offset(i) + x2 * *c2.offset(i) + x3 * *c3.offset(i);
        }
        j += 4;
    }
    while j < nc {
        axpy(w, a.offset(j * lda), *v.offset(j), m as usize);
        j += 1;
    }
    axpy(w, a, 1.0, m as usize);
    axpy_neg(a, w, tau, m as usize);
    for j in 1..nc {
        axpy_neg(a.offset(j * lda), w, tau * *v.offset(j), m as usize);
    }
}

/// dgehd2 (A by columns to upper Hessenberg form, the reflectors below the
/// subdiagonal and in tau; w: n of scratch)
#[inline(never)]
unsafe fn gehd2(n: I, ilo: I, ihi: I, a: P, lda: I, tau: P, w: P) {
    for i in ilo..ihi {
        let v: P = &mut at!(a, lda, i + 1, i);
        let (beta, t) = larfg(ihi - i, *v, v.offset(1));
        *v = beta;
        larf_right(ihi, ihi - i, v, t, &mut at!(a, lda, 1, i + 1), lda, w);
        larf_left(ihi - i, n - i, v, t, &mut at!(a, lda, i + 1, i + 1), lda);
        el!(tau, i) = t;
    }
}

/// Three columns times I - (t1, t2, t3)'(1, v2, v3)
#[inline(never)]
unsafe fn col3(c0: P, c1: P, c2: P, len: I, v2: f64, v3: f64, t1: f64, t2: f64, t3: f64) {
    let (w2, w3, u1, u2, u3) = (f64x2_splat(v2), f64x2_splat(v3), f64x2_splat(t1), f64x2_splat(t2), f64x2_splat(t3));
    let mut i = 0;
    while i + 2 <= len {
        let (a, b, c) = (ld(c0.offset(i)), ld(c1.offset(i)), ld(c2.offset(i)));
        let s = f64x2_add(f64x2_add(a, f64x2_mul(w2, b)), f64x2_mul(w3, c));
        st(c0.offset(i), f64x2_sub(a, f64x2_mul(s, u1)));
        st(c1.offset(i), f64x2_sub(b, f64x2_mul(s, u2)));
        st(c2.offset(i), f64x2_sub(c, f64x2_mul(s, u3)));
        i += 2;
    }
    if i < len {
        let (a, b, c) = (*c0.offset(i), *c1.offset(i), *c2.offset(i));
        let s = a + v2 * b + v3 * c;
        *c0.offset(i) = a - s * t1;
        *c1.offset(i) = b - s * t2;
        *c2.offset(i) = c - s * t3;
    }
}
#[inline(never)]
unsafe fn col2(c0: P, c1: P, len: I, v2: f64, t1: f64, t2: f64) {
    let (w2, u1, u2) = (f64x2_splat(v2), f64x2_splat(t1), f64x2_splat(t2));
    let mut i = 0;
    while i + 2 <= len {
        let (a, b) = (ld(c0.offset(i)), ld(c1.offset(i)));
        let s = f64x2_add(a, f64x2_mul(w2, b));
        st(c0.offset(i), f64x2_sub(a, f64x2_mul(s, u1)));
        st(c1.offset(i), f64x2_sub(b, f64x2_mul(s, u2)));
        i += 2;
    }
    if i < len {
        let (a, b) = (*c0.offset(i), *c1.offset(i));
        let s = a + v2 * b;
        *c0.offset(i) = a - s * t1;
        *c1.offset(i) = b - s * t2;
    }
}
/// (I - (t1, t2, t3)'(1, v2, v3)) times three rows: r is the first row's
/// first element, nc the columns
#[inline(never)]
unsafe fn row3(r: P, lda: I, nc: I, v2: f64, v3: f64, t1: f64, t2: f64, t3: f64) {
    let mut p = r;
    for _ in 0..nc {
        let (a, b, c) = (*p, *p.offset(1), *p.offset(2));
        let s = a + v2 * b + v3 * c;
        *p = a - s * t1;
        *p.offset(1) = b - s * t2;
        *p.offset(2) = c - s * t3;
        p = p.offset(lda);
    }
}
#[inline(never)]
unsafe fn row2(r: P, lda: I, nc: I, v2: f64, t1: f64, t2: f64) {
    let mut p = r;
    for _ in 0..nc {
        let (a, b) = (*p, *p.offset(1));
        let s = a + v2 * b;
        *p = a - s * t1;
        *p.offset(1) = b - s * t2;
        p = p.offset(lda);
    }
}
/// drot of two rows
#[inline(never)]
unsafe fn rotrow(r: P, lda: I, nc: I, cs: f64, sn: f64) {
    let mut p = r;
    for _ in 0..nc {
        let (a, b) = (*p, *p.offset(1));
        *p = cs * a + sn * b;
        *p.offset(1) = -sn * a + cs * b;
        p = p.offset(lda);
    }
}
#[inline(never)]
unsafe fn rotcol(c0: P, c1: P, len: I, cs: f64, sn: f64) {
    if len > 0 {
        rot(c0, c1, len as usize, cs, sn);
    }
}

/// The Schur factorization of [a b; c d]: dlanv2's a, b, c, d, rt1r, rt1i,
/// rt2r, rt2i, cs, sn
#[inline(never)]
fn lanv2(a: f64, b: f64, c: f64, d: f64) -> [f64; 10] {
    let (mut a, mut b, mut c, mut d) = (a, b, c, d);
    let safmn2 = f64::from_bits(((1023 - 485) as u64) << 52);
    let safmx2 = 1.0 / safmn2;
    let (cs, sn);
    if c == 0.0 {
        cs = 1.0;
        sn = 0.0;
    } else if b == 0.0 {
        cs = 0.0;
        sn = 1.0;
        let t = d;
        d = a;
        a = t;
        b = -c;
        c = 0.0;
    } else if a - d == 0.0 && (b < 0.0) != (c < 0.0) {
        cs = 1.0;
        sn = 0.0;
    } else {
        let mut temp = a - d;
        let mut p = 0.5 * temp;
        let bcmax = mx(abs(b), abs(c));
        let bcmis = mn(abs(b), abs(c)) * sign(1.0, b) * sign(1.0, c);
        let mut scale = mx(abs(p), bcmax);
        let mut z = (p / scale) * p + (bcmax / scale) * bcmis;
        if z >= 4.0 * ULP {
            // real eigenvalues
            z = p + sign(sqrt(scale) * sqrt(z), p);
            a = d + z;
            d -= (bcmax / z) * bcmis;
            let tau = lapy2(c, z);
            cs = z / tau;
            sn = c / tau;
            b -= c;
            c = 0.0;
        } else {
            // complex eigenvalues, or real ones (almost) equal: equal diagonal
            let mut sigma = b + c;
            let mut count = 0;
            loop {
                count += 1;
                scale = mx(abs(temp), abs(sigma));
                if scale >= safmx2 {
                    sigma *= safmn2;
                    temp *= safmn2;
                    if count <= 20 {
                        continue;
                    }
                }
                if scale <= safmn2 {
                    sigma *= safmx2;
                    temp *= safmx2;
                    if count <= 20 {
                        continue;
                    }
                }
                break;
            }
            p = 0.5 * temp;
            let mut tau = lapy2(sigma, temp);
            let mut c1 = sqrt(0.5 * (1.0 + abs(sigma) / tau));
            let mut s1 = -(p / (tau * c1)) * sign(1.0, sigma);
            let aa = a * c1 + b * s1;
            let bb = -a * s1 + b * c1;
            let cc = c * c1 + d * s1;
            let dd = -c * s1 + d * c1;
            a = aa * c1 + cc * s1;
            b = bb * c1 + dd * s1;
            c = -(aa * s1) + cc * c1;
            d = -bb * s1 + dd * c1;
            temp = 0.5 * (a + d);
            a = temp;
            d = temp;
            if c != 0.0 {
                if b != 0.0 {
                    if (b < 0.0) == (c < 0.0) {
                        // real eigenvalues: to upper triangular form
                        let (sab, sac) = (sqrt(abs(b)), sqrt(abs(c)));
                        p = sign(sab * sac, c);
                        tau = 1.0 / sqrt(abs(b + c));
                        a = temp + p;
                        d = temp - p;
                        b -= c;
                        c = 0.0;
                        let (c2, s2) = (sab * tau, sac * tau);
                        temp = c1 * c2 - s1 * s2;
                        s1 = c1 * s2 + s1 * c2;
                        c1 = temp;
                    }
                } else {
                    b = -c;
                    c = 0.0;
                    temp = c1;
                    c1 = -s1;
                    s1 = temp;
                }
            }
            cs = c1;
            sn = s1;
        }
    }
    let im = if c == 0.0 { 0.0 } else { sqrt(abs(b)) * sqrt(abs(c)) };
    [a, b, c, d, a, im, d, if c == 0.0 { 0.0 } else { -im }, cs, sn]
}

/// Whether dlaqr5's or dlahqr's small subdiagonal entry |h10| is negligible
/// (Ahues and Tisseur): h01 across the diagonal from it, h00 and h11 beside it
#[inline(never)]
fn tiny(h10: f64, h01: f64, h00: f64, h11: f64, smlnum: f64) -> bool {
    let (a, b) = (abs(h10), abs(h01));
    let (ab, ba) = (mx(a, b), mn(a, b));
    let (g, f) = (abs(h11), abs(h00 - h11));
    let (aa, bb) = (mx(g, f), mn(g, f));
    let s = aa + ab;
    ba * (ab / s) <= mx(smlnum, ULP * (bb * (aa / s)))
}

/// dlahqr: the double-shift QR algorithm on rows and columns ilo..ihi of the
/// Hessenberg matrix h.  0, or the last row still active when it fails.
#[inline(never)]
unsafe fn lahqr(wantt: bool, wantz: bool, n: I, ilo: I, ihi: I, h: P, ldh: I, wr: P, wi: P, iloz: I, ihiz: I, z: P, ldz: I) -> I {
    macro_rules! h {
        ($i:expr, $j:expr) => {
            at!(h, ldh, $i, $j)
        };
    }
    macro_rules! hp {
        ($i:expr, $j:expr) => {
            h.offset(($i) - 1 + (($j) - 1) * ldh)
        };
    }
    macro_rules! zp {
        ($j:expr) => {
            z.offset(iloz - 1 + (($j) - 1) * ldz)
        };
    }
    if n == 0 {
        return 0;
    }
    if ilo == ihi {
        el!(wr, ilo) = h!(ilo, ilo);
        el!(wi, ilo) = 0.0;
        return 0;
    }
    for j in ilo..=ihi - 3 {
        h!(j + 2, j) = 0.0;
        h!(j + 3, j) = 0.0;
    }
    if ilo <= ihi - 2 {
        h!(ihi, ihi - 2) = 0.0;
    }
    let nh = ihi - ilo + 1;
    let nz = ihiz - iloz + 1;
    let smlnum = SAFMIN * (nh as f64 / ULP);
    let (mut i1, mut i2) = (1, n);
    let itmax = 30 * imax(10, nh);
    let mut kdefl = 0;
    let mut i = ihi;
    while i >= ilo {
        let mut l = ilo;
        let mut found = false;
        for _ in 0..=itmax {
            // a negligible subdiagonal entry
            let mut k = i;
            while k > l {
                let sub = abs(h!(k, k - 1));
                if sub <= smlnum {
                    break;
                }
                let mut tst = abs(h!(k - 1, k - 1)) + abs(h!(k, k));
                if tst == 0.0 {
                    if k - 2 >= ilo {
                        tst += abs(h!(k - 1, k - 2));
                    }
                    if k + 1 <= ihi {
                        tst += abs(h!(k + 1, k));
                    }
                }
                if sub <= ULP * tst && tiny(sub, h!(k - 1, k), h!(k - 1, k - 1), h!(k, k), smlnum) {
                    break;
                }
                k -= 1;
            }
            l = k;
            if l > ilo {
                h!(l, l - 1) = 0.0;
            }
            if l >= i - 1 {
                found = true;
                break;
            }
            kdefl += 1;
            if !wantt {
                i1 = l;
                i2 = i;
            }
            let (mut h11, mut h21, mut h12, mut h22);
            if kdefl % 20 == 0 {
                // exceptional shifts
                let s = abs(h!(i, i - 1)) + abs(h!(i - 1, i - 2));
                h11 = 0.75 * s + h!(i, i);
                h12 = -0.4375 * s;
                h21 = s;
                h22 = h11;
            } else if kdefl % 10 == 0 {
                let s = abs(h!(l + 1, l)) + abs(h!(l + 2, l + 1));
                h11 = 0.75 * s + h!(l, l);
                h12 = -0.4375 * s;
                h21 = s;
                h22 = h11;
            } else {
                h11 = h!(i - 1, i - 1);
                h21 = h!(i, i - 1);
                h12 = h!(i - 1, i);
                h22 = h!(i, i);
            }
            let s = abs(h11) + abs(h12) + abs(h21) + abs(h22);
            let (mut rt1r, mut rt1i, mut rt2r, mut rt2i) = (0.0, 0.0, 0.0, 0.0);
            if s != 0.0 {
                h11 /= s;
                h21 /= s;
                h12 /= s;
                h22 /= s;
                let tr = (h11 + h22) / 2.0;
                let det = (h11 - tr) * (h22 - tr) - h12 * h21;
                let rtdisc = sqrt(abs(det));
                if det >= 0.0 {
                    rt1r = tr * s;
                    rt2r = rt1r;
                    rt1i = rtdisc * s;
                    rt2i = -rt1i;
                } else {
                    rt1r = tr + rtdisc;
                    rt2r = tr - rtdisc;
                    if abs(rt1r - h22) <= abs(rt2r - h22) {
                        rt1r *= s;
                        rt2r = rt1r;
                    } else {
                        rt2r *= s;
                        rt1r = rt2r;
                    }
                }
            }
            // two consecutive small subdiagonal entries
            let mut v = [0.0f64; 3];
            let mut m = i - 2;
            loop {
                let mut h21s = h!(m + 1, m);
                let mut s = abs(h!(m, m) - rt2r) + abs(rt2i) + abs(h21s);
                h21s /= s;
                v[0] = h21s * h!(m, m + 1) + (h!(m, m) - rt1r) * ((h!(m, m) - rt2r) / s) - rt1i * (rt2i / s);
                v[1] = h21s * (h!(m, m) + h!(m + 1, m + 1) - rt1r - rt2r);
                v[2] = h21s * h!(m + 2, m + 1);
                s = abs(v[0]) + abs(v[1]) + abs(v[2]);
                v[0] /= s;
                v[1] /= s;
                v[2] /= s;
                if m <= l {
                    break;
                }
                if abs(h!(m, m - 1)) * (abs(v[1]) + abs(v[2])) <= ULP * abs(v[0]) * (abs(h!(m - 1, m - 1)) + abs(h!(m, m)) + abs(h!(m + 1, m + 1))) {
                    break;
                }
                m -= 1;
            }
            // the double-shift QR step
            for k in m..i {
                let nr = imin(3, i - k + 1);
                if k > m {
                    for q in 0..nr {
                        v[q as usize] = h!(k + q, k - 1);
                    }
                }
                let (beta, t1) = larfg(nr, v[0], v.as_mut_ptr().add(1));
                if k > m {
                    h!(k, k - 1) = beta;
                    h!(k + 1, k - 1) = 0.0;
                    if k < i - 1 {
                        h!(k + 2, k - 1) = 0.0;
                    }
                } else if m > l {
                    h!(k, k - 1) *= 1.0 - t1;
                }
                let v2 = v[1];
                let t2 = t1 * v2;
                if nr == 3 {
                    let v3 = v[2];
                    let t3 = t1 * v3;
                    row3(hp!(k, k), ldh, i2 - k + 1, v2, v3, t1, t2, t3);
                    col3(hp!(i1, k), hp!(i1, k + 1), hp!(i1, k + 2), imin(k + 3, i) - i1 + 1, v2, v3, t1, t2, t3);
                    if wantz {
                        col3(zp!(k), zp!(k + 1), zp!(k + 2), nz, v2, v3, t1, t2, t3);
                    }
                } else {
                    row2(hp!(k, k), ldh, i2 - k + 1, v2, t1, t2);
                    col2(hp!(i1, k), hp!(i1, k + 1), i - i1 + 1, v2, t1, t2);
                    if wantz {
                        col2(zp!(k), zp!(k + 1), nz, v2, t1, t2);
                    }
                }
            }
        }
        if !found {
            return i;
        }
        if l == i {
            el!(wr, i) = h!(i, i);
            el!(wi, i) = 0.0;
        } else {
            let r = lanv2(h!(i - 1, i - 1), h!(i - 1, i), h!(i, i - 1), h!(i, i));
            h!(i - 1, i - 1) = r[0];
            h!(i - 1, i) = r[1];
            h!(i, i - 1) = r[2];
            h!(i, i) = r[3];
            el!(wr, i - 1) = r[4];
            el!(wi, i - 1) = r[5];
            el!(wr, i) = r[6];
            el!(wi, i) = r[7];
            if wantt {
                rotrow(hp!(i - 1, i + 1), ldh, i2 - i, r[8], r[9]);
                rotcol(hp!(i1, i - 1), hp!(i1, i), i - i1 - 1, r[8], r[9]);
            }
            if wantz {
                rotcol(zp!(i - 1), zp!(i), nz, r[8], r[9]);
            }
        }
        kdefl = 0;
        i = l - 1;
    }
    0
}

/// dlasy2 as dlaexc calls it: X (n1 x n2, by columns of 2) and its scale with
/// TL X - X TR = scale B, for D = [TL B; 0 TR] (4 x 4 by columns)
fn lasy2(n1: I, n2: I, d: &[f64; 16]) -> (f64, [f64; 4]) {
    let smlnum = SAFMIN / ULP;
    let tl = |i: usize, j: usize| d[(i - 1) + 4 * (j - 1)];
    let o = n1 as usize;
    let tr = |i: usize, j: usize| d[(o + i - 1) + 4 * (o + j - 1)];
    let b = |i: usize, j: usize| d[(i - 1) + 4 * (o + j - 1)];
    let mut x = [0.0f64; 4];
    let mut scale = 1.0;
    if n1 + n2 == 3 {
        let (tmp, mut b1, mut b2, big);
        if n1 == 1 {
            big = mx(mx(mx(mx(abs(tl(1, 1)), abs(tr(1, 1))), abs(tr(1, 2))), abs(tr(2, 1))), abs(tr(2, 2)));
            tmp = [tl(1, 1) - tr(1, 1), -tr(1, 2), -tr(2, 1), tl(1, 1) - tr(2, 2)];
            b1 = b(1, 1);
            b2 = b(1, 2);
        } else {
            big = mx(mx(mx(mx(abs(tr(1, 1)), abs(tl(1, 1))), abs(tl(1, 2))), abs(tl(2, 1))), abs(tl(2, 2)));
            tmp = [tl(1, 1) - tr(1, 1), tl(2, 1), tl(1, 2), tl(2, 2) - tr(1, 1)];
            b1 = b(1, 1);
            b2 = b(2, 1);
        }
        let smin = mx(ULP * big, smlnum);
        // complete pivoting
        let mut p = 0;
        for k in 1..4 {
            if abs(tmp[k]) > abs(tmp[p]) {
                p = k;
            }
        }
        let mut u11 = tmp[p];
        if abs(u11) <= smin {
            u11 = smin;
        }
        let u12 = tmp[[2, 3, 0, 1][p]];
        let l21 = tmp[[1, 0, 3, 2][p]] / u11;
        let mut u22 = tmp[3 - p] - u12 * l21;
        if abs(u22) <= smin {
            u22 = smin;
        }
        if p & 1 == 1 {
            let t = b2;
            b2 = b1 - l21 * t;
            b1 = t;
        } else {
            b2 -= l21 * b1;
        }
        if 2.0 * smlnum * abs(b2) > abs(u22) || 2.0 * smlnum * abs(b1) > abs(u11) {
            scale = 0.5 / mx(abs(b1), abs(b2));
            b1 *= scale;
            b2 *= scale;
        }
        let y2 = b2 / u22;
        let y1 = b1 / u11 - (u12 / u11) * y2;
        let (y1, y2) = if p >= 2 { (y2, y1) } else { (y1, y2) };
        x[0] = y1;
        x[if n1 == 1 { 2 } else { 1 }] = y2;
        return (scale, x);
    }
    let mut big = 0.0;
    for i in 1..3 {
        for j in 1..3 {
            big = mx(big, mx(abs(tr(i, j)), abs(tl(i, j))));
        }
    }
    let smin = mx(ULP * big, smlnum);
    let mut t = [[0.0f64; 4]; 4]; // by rows
    t[0][0] = tl(1, 1) - tr(1, 1);
    t[1][1] = tl(2, 2) - tr(1, 1);
    t[2][2] = tl(1, 1) - tr(2, 2);
    t[3][3] = tl(2, 2) - tr(2, 2);
    t[0][1] = tl(1, 2);
    t[1][0] = tl(2, 1);
    t[2][3] = tl(1, 2);
    t[3][2] = tl(2, 1);
    t[0][2] = -tr(2, 1);
    t[1][3] = -tr(2, 1);
    t[2][0] = -tr(1, 2);
    t[3][1] = -tr(1, 2);
    let mut b = [b(1, 1), b(2, 1), b(1, 2), b(2, 2)];
    let mut piv = [0usize; 3];
    for i in 0..3 {
        let (mut xmax, mut ip, mut jp) = (0.0, i, i);
        for r in i..4 {
            for c in i..4 {
                if abs(t[r][c]) >= xmax {
                    xmax = abs(t[r][c]);
                    ip = r;
                    jp = c;
                }
            }
        }
        if ip != i {
            t.swap(ip, i);
            b.swap(ip, i);
        }
        if jp != i {
            for r in 0..4 {
                t[r].swap(jp, i);
            }
        }
        piv[i] = jp;
        if abs(t[i][i]) < smin {
            t[i][i] = smin;
        }
        for j in i + 1..4 {
            t[j][i] /= t[i][i];
            b[j] -= t[j][i] * b[i];
            for k in i + 1..4 {
                t[j][k] -= t[j][i] * t[i][k];
            }
        }
    }
    if abs(t[3][3]) < smin {
        t[3][3] = smin;
    }
    let e = 8.0 * smlnum;
    if e * abs(b[0]) > abs(t[0][0]) || e * abs(b[1]) > abs(t[1][1]) || e * abs(b[2]) > abs(t[2][2]) || e * abs(b[3]) > abs(t[3][3]) {
        scale = 0.125 / mx(mx(mx(abs(b[0]), abs(b[1])), abs(b[2])), abs(b[3]));
        for k in 0..4 {
            b[k] *= scale;
        }
    }
    for k in (0..4).rev() {
        let q = 1.0 / t[k][k];
        x[k] = b[k] * q;
        for j in k + 1..4 {
            x[k] -= (q * t[k][j]) * x[j];
        }
    }
    for i in (0..3).rev() {
        if piv[i] != i {
            x.swap(i, piv[i]);
        }
    }
    (scale, x)
}

/// dlarfx of order 3: the reflector (u, tau) times three rows of nc columns
#[inline(never)]
unsafe fn refl(u: &[f64; 3], tau: f64, c: P, ldc: I, nc: I) {
    if tau == 0.0 {
        return;
    }
    let (t1, t2, t3) = (tau * u[0], tau * u[1], tau * u[2]);
    for j in 0..nc {
        let p = c.offset(j * ldc);
        let s = u[0] * *p + u[1] * *p.offset(1) + u[2] * *p.offset(2);
        *p -= s * t1;
        *p.offset(1) -= s * t2;
        *p.offset(2) -= s * t3;
    }
}
/// and three columns of nr rows times it
#[inline(never)]
unsafe fn refr(u: &[f64; 3], tau: f64, c: P, ldc: I, nr: I) {
    if tau == 0.0 {
        return;
    }
    let (t1, t2, t3) = (tau * u[0], tau * u[1], tau * u[2]);
    for j in 0..nr {
        let p = c.offset(j);
        let s = u[0] * *p + u[1] * *p.offset(ldc) + u[2] * *p.offset(2 * ldc);
        *p -= s * t1;
        *p.offset(ldc) -= s * t2;
        *p.offset(2 * ldc) -= s * t3;
    }
}

/// dlaexc: exchange the adjacent diagonal blocks, of orders n1 and n2, at
/// (j1, j1) of the Schur form t, and update q (n x n).  False: too close.
#[inline(never)]
unsafe fn laexc(n: I, t: P, ldt: I, q: P, ldq: I, j1: I, n1: I, n2: I) -> bool {
    macro_rules! t {
        ($i:expr, $j:expr) => {
            at!(t, ldt, $i, $j)
        };
    }
    macro_rules! tp {
        ($i:expr, $j:expr) => {
            t.offset(($i) - 1 + (($j) - 1) * ldt)
        };
    }
    macro_rules! qp {
        ($j:expr) => {
            q.offset((($j) - 1) * ldq)
        };
    }
    if n == 0 || n1 == 0 || n2 == 0 || j1 + n1 > n {
        return true;
    }
    let (j2, j3, j4) = (j1 + 1, j1 + 2, j1 + 3);
    if n1 == 1 && n2 == 1 {
        let (t11, t22) = (t!(j1, j1), t!(j2, j2));
        let (cs, sn) = lartg(t!(j1, j2), t22 - t11);
        rotrow(tp!(j1, j3), ldt, n - j1 - 1, cs, sn);
        rotcol(tp!(1, j1), tp!(1, j2), j1 - 1, cs, sn);
        t!(j1, j1) = t22;
        t!(j2, j2) = t11;
        rotcol(qp!(j1), qp!(j2), n, cs, sn);
        return true;
    }
    let nd = n1 + n2;
    let mut d = [0.0f64; 16];
    let mut dnorm = 0.0;
    for j in 0..nd {
        for i in 0..nd {
            let x = t!(j1 + i, j1 + j);
            d[(i + 4 * j) as usize] = x;
            dnorm = mx(dnorm, abs(x));
        }
    }
    let thresh = mx(10.0 * ULP * dnorm, SAFMIN / ULP);
    let (scale, x) = lasy2(n1, n2, &d);
    let dp = d.as_mut_ptr();
    if n1 == 1 {
        let mut u = [scale, x[0], x[2]];
        let (_, tau) = larfg(3, u[2], u.as_mut_ptr());
        u[2] = 1.0;
        let t11 = t!(j1, j1);
        refl(&u, tau, dp, 4, 3);
        refr(&u, tau, dp, 4, 3);
        if mx(mx(abs(d[2]), abs(d[6])), abs(d[10] - t11)) > thresh {
            return false;
        }
        refl(&u, tau, tp!(j1, j1), ldt, n - j1 + 1);
        refr(&u, tau, tp!(1, j1), ldt, j2);
        t!(j3, j1) = 0.0;
        t!(j3, j2) = 0.0;
        t!(j3, j3) = t11;
        refr(&u, tau, qp!(j1), ldq, n);
    } else if n2 == 1 {
        let mut u = [-x[0], -x[1], scale];
        let (_, tau) = larfg(3, u[0], u.as_mut_ptr().add(1));
        u[0] = 1.0;
        let t33 = t!(j3, j3);
        refl(&u, tau, dp, 4, 3);
        refr(&u, tau, dp, 4, 3);
        if mx(mx(abs(d[1]), abs(d[2])), abs(d[0] - t33)) > thresh {
            return false;
        }
        refr(&u, tau, tp!(1, j1), ldt, j3);
        refl(&u, tau, tp!(j1, j2), ldt, n - j1);
        t!(j1, j1) = t33;
        t!(j2, j1) = 0.0;
        t!(j3, j1) = 0.0;
        refr(&u, tau, qp!(j1), ldq, n);
    } else {
        let mut u1 = [-x[0], -x[1], scale];
        let (_, tau1) = larfg(3, u1[0], u1.as_mut_ptr().add(1));
        u1[0] = 1.0;
        let temp = -tau1 * (x[2] + u1[1] * x[3]);
        let mut u2 = [-temp * u1[1] - x[3], -temp * u1[2], scale];
        let (_, tau2) = larfg(3, u2[0], u2.as_mut_ptr().add(1));
        u2[0] = 1.0;
        refl(&u1, tau1, dp, 4, 4);
        refr(&u1, tau1, dp, 4, 4);
        refl(&u2, tau2, dp.add(1), 4, 4);
        refr(&u2, tau2, dp.add(4), 4, 4);
        if mx(mx(abs(d[2]), abs(d[6])), mx(abs(d[3]), abs(d[7]))) > thresh {
            return false;
        }
        refl(&u1, tau1, tp!(j1, j1), ldt, n - j1 + 1);
        refr(&u1, tau1, tp!(1, j1), ldt, j4);
        refl(&u2, tau2, tp!(j2, j1), ldt, n - j1 + 1);
        refr(&u2, tau2, tp!(1, j2), ldt, j4);
        t!(j3, j1) = 0.0;
        t!(j3, j2) = 0.0;
        t!(j4, j1) = 0.0;
        t!(j4, j2) = 0.0;
        refr(&u1, tau1, qp!(j1), ldq, n);
        refr(&u2, tau2, qp!(j2), ldq, n);
    }
    // the new 2 x 2 blocks to standard form
    for (two, j) in [(n2 == 2, j1), (n1 == 2, j1 + n2)] {
        if two {
            let k = j + 1;
            let r = lanv2(t!(j, j), t!(j, k), t!(k, j), t!(k, k));
            t!(j, j) = r[0];
            t!(j, k) = r[1];
            t!(k, j) = r[2];
            t!(k, k) = r[3];
            rotrow(tp!(j, j + 2), ldt, n - j - 1, r[8], r[9]);
            rotcol(tp!(1, j), tp!(1, k), j - 1, r[8], r[9]);
            rotcol(qp!(j), qp!(k), n, r[8], r[9]);
        }
    }
    true
}

/// dtrexc: move the diagonal block at ifst to ilst.  (whether it got there,
/// where it is)
unsafe fn trexc(n: I, t: P, ldt: I, q: P, ldq: I, ifst: I, ilst: I) -> (bool, I) {
    macro_rules! two {
        ($i:expr) => {
            at!(t, ldt, ($i) + 1, $i) != 0.0
        };
    }
    macro_rules! ex {
        ($j:expr, $a:expr, $b:expr) => {
            laexc(n, t, ldt, q, ldq, $j, $a, $b)
        };
    }
    let (mut ifst, mut ilst) = (ifst, ilst);
    if n <= 1 {
        return (true, ilst);
    }
    if ifst > 1 && two!(ifst - 1) {
        ifst -= 1;
    }
    let mut nbf = if ifst < n && two!(ifst) { 2 } else { 1 };
    if ilst > 1 && two!(ilst - 1) {
        ilst -= 1;
    }
    let nbl = if ilst < n && two!(ilst) { 2 } else { 1 };
    if ifst == ilst {
        return (true, ilst);
    }
    let mut here = ifst;
    if ifst < ilst {
        if nbf == 2 && nbl == 1 {
            ilst -= 1;
        }
        if nbf == 1 && nbl == 2 {
            ilst += 1;
        }
        while here < ilst {
            if nbf < 3 {
                let nx = if here + nbf + 1 <= n && two!(here + nbf) { 2 } else { 1 };
                if !ex!(here, nbf, nx) {
                    return (false, here);
                }
                here += nx;
                if nbf == 2 && !two!(here) {
                    nbf = 3;
                }
            } else {
                // two 1 x 1 blocks, each moved by itself
                let mut nx = if here + 3 <= n && two!(here + 2) { 2 } else { 1 };
                if !ex!(here + 1, 1, nx) {
                    return (false, here);
                }
                if nx == 1 {
                    ex!(here, 1, nx);
                    here += 1;
                } else {
                    if !two!(here + 1) {
                        nx = 1;
                    }
                    if nx == 2 {
                        if !ex!(here, 1, nx) {
                            return (false, here);
                        }
                    } else {
                        ex!(here, 1, 1);
                        ex!(here + 1, 1, 1);
                    }
                    here += 2;
                }
            }
        }
    } else {
        while here > ilst {
            let mut nx = if here >= 3 && two!(here - 2) { 2 } else { 1 };
            if nbf < 3 {
                if !ex!(here - nx, nx, nbf) {
                    return (false, here);
                }
                here -= nx;
                if nbf == 2 && !two!(here) {
                    nbf = 3;
                }
            } else {
                if !ex!(here - nx, nx, 1) {
                    return (false, here);
                }
                if nx == 1 {
                    ex!(here, nx, 1);
                    here -= 1;
                } else {
                    if !two!(here - 1) {
                        nx = 1;
                    }
                    if nx == 2 {
                        if !ex!(here - 1, 2, 1) {
                            return (false, here);
                        }
                    } else {
                        ex!(here, 1, 1);
                        ex!(here - 1, 1, 1);
                    }
                    here -= 2;
                }
            }
        }
    }
    (true, here)
}

/// A (m x k, leading dimension lda) = A U, U k x k by columns; w: scratch,
/// 2 CHUNK k + 4 k
#[inline(never)]
unsafe fn mul_right(m: I, k: I, a: P, lda: I, u: P, w: P) {
    let mut r = 0;
    while r < m {
        let c = imin(CHUNK, m - r);
        let (src, dst) = (w, w.offset(c * k));
        for j in 0..k {
            for i in 0..c {
                *src.offset(i + j * c) = *a.offset(r + i + j * lda);
            }
        }
        dgemm(u, src, dst, k as usize, c as usize, k as usize, w.offset(2 * CHUNK * k));
        for j in 0..k {
            for i in 0..c {
                *a.offset(r + i + j * lda) = *dst.offset(i + j * c);
            }
        }
        r += c;
    }
}
/// A (k x m) = U' A; ur: U by rows
#[inline(never)]
unsafe fn mul_left(m: I, k: I, a: P, lda: I, ur: P, w: P) {
    let mut r = 0;
    while r < m {
        let c = imin(CHUNK, m - r);
        let (src, dst) = (w, w.offset(c * k));
        for j in 0..c {
            for i in 0..k {
                *src.offset(i + j * k) = *a.offset(i + (r + j) * lda);
            }
        }
        dgemm(src, ur, dst, c as usize, k as usize, k as usize, w.offset(2 * CHUNK * k));
        for j in 0..c {
            for i in 0..k {
                *a.offset(i + (r + j) * lda) = *dst.offset(i + j * k);
            }
        }
        r += c;
    }
}
/// ut = u', both k x k
#[inline(never)]
unsafe fn turn(k: I, u: P, ut: P) {
    for j in 0..k {
        for i in 0..k {
            *ut.offset(j + i * k) = *u.offset(i + j * k);
        }
    }
}

/// dlaqr3 (deep) and dlaqr2: aggressive early deflation in the trailing
/// nw x nw window of the active block ktop..kbot.  (unconverged eigenvalues
/// left in sr, si for shifts, deflated ones)
unsafe fn aed(
    wantt: bool,
    wantz: bool,
    n: I,
    ktop: I,
    kbot: I,
    nw: I,
    h: P,
    ldh: I,
    iloz: I,
    ihiz: I,
    z: P,
    ldz: I,
    sr: P,
    si: P,
    deep: bool,
    work: P,
) -> (I, I) {
    macro_rules! h {
        ($i:expr, $j:expr) => {
            at!(h, ldh, $i, $j)
        };
    }
    if ktop > kbot || nw < 1 {
        return (0, 0);
    }
    let smlnum = SAFMIN * (n as f64 / ULP);
    let jw = imin(nw, kbot - ktop + 1);
    let kw = kbot - jw + 1;
    let mut s = if kw == ktop { 0.0 } else { h!(kw, kw - 1) };
    if kbot == kw {
        el!(sr, kw) = h!(kw, kw);
        el!(si, kw) = 0.0;
        if abs(s) <= mx(smlnum, ULP * abs(h!(kw, kw))) {
            if kw > ktop {
                h!(kw, kw - 1) = 0.0;
            }
            return (0, 1);
        }
        return (1, 0);
    }
    let (t, v, w) = (work, work.offset(jw * jw), work.offset(2 * jw * jw));
    macro_rules! t {
        ($i:expr, $j:expr) => {
            at!(t, jw, $i, $j)
        };
    }
    macro_rules! v {
        ($i:expr, $j:expr) => {
            at!(v, jw, $i, $j)
        };
    }
    for j in 1..=jw {
        for i in 1..=jw {
            t!(i, j) = if i <= j + 1 { h!(kw + i - 1, kw + j - 1) } else { 0.0 };
            v!(i, j) = if i == j { 1.0 } else { 0.0 };
        }
    }
    let (wr, wi) = (sr.offset(kw - 1), si.offset(kw - 1));
    let infqr = if deep && jw > NMIN {
        laqr0(true, true, jw, 1, jw, t, jw, wr, wi, 1, jw, v, jw, false, w)
    } else {
        lahqr(true, true, jw, 1, jw, t, jw, wr, wi, 1, jw, v, jw)
    };
    for j in 1..=jw {
        for i in j + 2..=jw {
            t!(i, j) = 0.0;
        }
    }
    // deflation: the spike's entries at the bottom of the window
    let mut ns = jw;
    let mut ilst = infqr + 1;
    while ilst <= ns {
        let bulge = ns > 1 && t!(ns, ns - 1) != 0.0;
        let mut foo = abs(t!(ns, ns));
        let mut tip = abs(s * v!(1, ns));
        if bulge {
            foo += sqrt(abs(t!(ns, ns - 1))) * sqrt(abs(t!(ns - 1, ns)));
            tip = mx(tip, abs(s * v!(1, ns - 1)));
        }
        if foo == 0.0 {
            foo = abs(s);
        }
        let size = if bulge { 2 } else { 1 };
        if tip <= mx(smlnum, ULP * foo) {
            ns -= size;
        } else {
            ilst = trexc(jw, t, jw, v, jw, ns, ilst).1 + size;
        }
    }
    if ns == 0 {
        s = 0.0;
    }
    if ns < jw {
        // the undeflated eigenvalues in descending order of size
        let mut sorted = false;
        let mut i = ns + 1;
        while !sorted {
            sorted = true;
            let kend = i - 1;
            i = infqr + 1;
            let mut k = if i == ns || t!(i + 1, i) == 0.0 { i + 1 } else { i + 2 };
            while k <= kend {
                let mut evi = abs(t!(i, i));
                if k != i + 1 {
                    evi += sqrt(abs(t!(i + 1, i))) * sqrt(abs(t!(i, i + 1)));
                }
                let mut evk = abs(t!(k, k));
                if k != kend && t!(k + 1, k) != 0.0 {
                    evk += sqrt(abs(t!(k + 1, k))) * sqrt(abs(t!(k, k + 1)));
                }
                if evi >= evk {
                    i = k;
                } else {
                    sorted = false;
                    let (ok, at) = trexc(jw, t, jw, v, jw, i, k);
                    i = if ok { at } else { k };
                }
                k = if i == kend || t!(i + 1, i) == 0.0 { i + 1 } else { i + 2 };
            }
        }
    }
    // the window's eigenvalues
    let mut i = jw;
    while i >= infqr + 1 {
        if i == infqr + 1 || t!(i, i - 1) == 0.0 {
            el!(wr, i) = t!(i, i);
            el!(wi, i) = 0.0;
            i -= 1;
        } else {
            let r = lanv2(t!(i - 1, i - 1), t!(i - 1, i), t!(i, i - 1), t!(i, i));
            el!(wr, i - 1) = r[4];
            el!(wi, i - 1) = r[5];
            el!(wr, i) = r[6];
            el!(wi, i) = r[7];
            i -= 2;
        }
    }
    if ns < jw || s == 0.0 {
        let spike = ns > 1 && s != 0.0;
        let tau = w;
        let x = w.offset(jw);
        if spike {
            // reflect the spike back into the subdiagonal and restore Hessenberg form
            for i in 1..=ns {
                el!(x, i) = v!(1, i);
            }
            let (_, tk) = larfg(ns, *x, x.offset(1));
            for j in 1..=jw - 2 {
                for i in j + 2..=jw {
                    t!(i, j) = 0.0;
                }
            }
            larf_left(ns, jw, x, tk, t, jw);
            larf_right(ns, ns, x, tk, t, jw, x.offset(jw));
            larf_right(jw, ns, x, tk, v, jw, x.offset(jw));
            gehd2(jw, 1, ns, t, jw, tau, x);
        }
        if kw > 1 {
            h!(kw, kw - 1) = s * v!(1, 1);
        }
        for j in 1..=jw {
            for i in 1..=imin(j + 1, jw) {
                h!(kw + i - 1, kw + j - 1) = t!(i, j);
            }
        }
        if spike {
            for i in 1..ns {
                larf_right(jw, ns - i, &mut t!(i + 1, i), el!(tau, i), &mut v!(1, i + 1), jw, x);
            }
        }
        let ltop = if wantt { 1 } else { ktop };
        mul_right(kw - ltop, jw, &mut h!(ltop, kw), ldh, v, w);
        if wantz {
            mul_right(ihiz - iloz + 1, jw, &mut at!(z, ldz, iloz, kw), ldz, v, w);
        }
        if wantt {
            turn(jw, v, t);
            mul_left(n - kbot, jw, &mut h!(kw, kbot + 1), ldh, t, w);
        }
    }
    (ns - infqr, jw - ns)
}

/// dlaqr1: a multiple of the first column of (H - s1)(H - s2), H of order m = 2 or 3
unsafe fn laqr1(m: I, h: P, ldh: I, sr1: f64, si1: f64, sr2: f64, si2: f64) -> [f64; 3] {
    let h11 = at!(h, ldh, 1, 1);
    let (h21, h12, h22) = (at!(h, ldh, 2, 1), at!(h, ldh, 1, 2), at!(h, ldh, 2, 2));
    if m == 2 {
        let s = abs(h11 - sr2) + abs(si2) + abs(h21);
        if s == 0.0 {
            return [0.0; 3];
        }
        let h21s = h21 / s;
        return [
            h21s * h12 + (h11 - sr1) * ((h11 - sr2) / s) - si1 * (si2 / s),
            h21s * (h11 + h22 - sr1 - sr2),
            0.0,
        ];
    }
    let h31 = at!(h, ldh, 3, 1);
    let s = abs(h11 - sr2) + abs(si2) + abs(h21) + abs(h31);
    if s == 0.0 {
        return [0.0; 3];
    }
    let (h21s, h31s) = (h21 / s, h31 / s);
    [
        (h11 - sr1) * ((h11 - sr2) / s) - si1 * (si2 / s) + h12 * h21s + at!(h, ldh, 1, 3) * h31s,
        h21s * (h11 + h22 - sr1 - sr2) + at!(h, ldh, 2, 3) * h31s,
        h31s * (h11 + at!(h, ldh, 3, 3) - sr1 - sr2) + h21s * at!(h, ldh, 3, 2),
    ]
}

/// dlaqr5: one sweep of nshfts / 2 small bulges (shifts sr, si) through the
/// active block ktop..kbot; accum: the reflections far from the diagonal
/// applied by matrix products
unsafe fn laqr5(wantt: bool, wantz: bool, accum: bool, n: I, ktop: I, kbot: I, nshfts: I, sr: P, si: P, h: P, ldh: I, iloz: I, ihiz: I, z: P, ldz: I, work: P) {
    macro_rules! h {
        ($i:expr, $j:expr) => {
            at!(h, ldh, $i, $j)
        };
    }
    macro_rules! hp {
        ($i:expr, $j:expr) => {
            h.offset(($i) - 1 + (($j) - 1) * ldh)
        };
    }
    macro_rules! zp {
        ($j:expr) => {
            z.offset(iloz - 1 + (($j) - 1) * ldz)
        };
    }
    if nshfts < 2 || ktop >= kbot {
        return;
    }
    // the shifts in pairs
    let mut i = 1;
    while i <= nshfts - 2 {
        if el!(si, i) != -el!(si, i + 1) {
            for x in [sr, si] {
                let t = el!(x, i);
                el!(x, i) = el!(x, i + 1);
                el!(x, i + 1) = el!(x, i + 2);
                el!(x, i + 2) = t;
            }
        }
        i += 2;
    }
    let ns = nshfts - nshfts % 2;
    let smlnum = SAFMIN * (n as f64 / ULP);
    if ktop + 2 <= kbot {
        h!(ktop + 2, ktop) = 0.0;
    }
    let nb = ns / 2;
    let kdu = 4 * nb;
    let nz = ihiz - iloz + 1;
    let (vv, u) = (work, work.offset(3 * nb));
    let (uc, ur, w) = (u.offset(kdu * kdu), u.offset(2 * kdu * kdu), u.offset(3 * kdu * kdu));
    macro_rules! v {
        ($i:expr, $j:expr) => {
            at!(vv, 3, $i, $j)
        };
    }
    macro_rules! up {
        ($i:expr, $j:expr) => {
            u.offset(($i) - 1 + (($j) - 1) * kdu)
        };
    }
    // set h(k + 1, k) to zero if it is negligible
    macro_rules! deflate {
        ($k:expr) => {
            let k = $k;
            if h!(k + 1, k) != 0.0 {
                let mut tst = abs(h!(k, k)) + abs(h!(k + 1, k + 1));
                if tst == 0.0 {
                    if k >= ktop + 1 {
                        tst += abs(h!(k, k - 1));
                    }
                    if k >= ktop + 2 {
                        tst += abs(h!(k, k - 2));
                    }
                    if k >= ktop + 3 {
                        tst += abs(h!(k, k - 3));
                    }
                    if k <= kbot - 2 {
                        tst += abs(h!(k + 2, k + 1));
                    }
                    if k <= kbot - 3 {
                        tst += abs(h!(k + 3, k + 1));
                    }
                    if k <= kbot - 4 {
                        tst += abs(h!(k + 4, k + 1));
                    }
                }
                if abs(h!(k + 1, k)) <= mx(smlnum, ULP * tst) {
                    let (a, b) = (abs(h!(k + 1, k)), abs(h!(k, k + 1)));
                    let (h12, h21) = (mx(a, b), mn(a, b));
                    let (g, f) = (abs(h!(k + 1, k + 1)), abs(h!(k, k) - h!(k + 1, k + 1)));
                    let (h11, h22) = (mx(g, f), mn(g, f));
                    let scl = h11 + h12;
                    let tst2 = h22 * (h11 / scl);
                    if tst2 == 0.0 || h21 * (h12 / scl) <= mx(smlnum, ULP * tst2) {
                        h!(k + 1, k) = 0.0;
                    }
                }
            }
        };
    }
    let mut incol = ktop - 2 * nb + 1;
    while incol <= kbot - 2 {
        let jtop = if accum {
            imax(ktop, incol)
        } else if wantt {
            1
        } else {
            ktop
        };
        let ndcol = incol + kdu;
        if accum {
            for j in 1..=kdu {
                for i in 1..=kdu {
                    *up!(i, j) = if i == j { 1.0 } else { 0.0 };
                }
            }
        }
        let jbot = if accum {
            imin(ndcol, kbot)
        } else if wantt {
            n
        } else {
            kbot
        };
        for krcol in incol..=imin(incol + 2 * nb - 1, kbot - 2) {
            let mtop = imax(1, (ktop - krcol) / 2 + 1);
            let mbot = imin(nb, (kbot - krcol - 1) / 2);
            let m22 = mbot + 1;
            if mbot < nb && krcol + 2 * (m22 - 1) == kbot - 2 {
                // the last bulge, at the bottom, of order 2
                let k = krcol + 2 * (m22 - 1);
                if k == ktop - 1 {
                    let r = laqr1(
                        2,
                        hp!(k + 1, k + 1),
                        ldh,
                        el!(sr, 2 * m22 - 1),
                        el!(si, 2 * m22 - 1),
                        el!(sr, 2 * m22),
                        el!(si, 2 * m22),
                    );
                    v!(2, m22) = r[1];
                    v!(1, m22) = larfg(2, r[0], &mut v!(2, m22)).1;
                } else {
                    v!(2, m22) = h!(k + 2, k);
                    let (beta, tau) = larfg(2, h!(k + 1, k), &mut v!(2, m22));
                    v!(1, m22) = tau;
                    h!(k + 1, k) = beta;
                    h!(k + 2, k) = 0.0;
                }
                let (t1, v2) = (v!(1, m22), v!(2, m22));
                let t2 = t1 * v2;
                col2(hp!(jtop, k + 1), hp!(jtop, k + 2), imin(kbot, k + 3) - jtop + 1, v2, t1, t2);
                row2(hp!(k + 1, k + 1), ldh, jbot - k, v2, t1, t2);
                if k >= ktop {
                    deflate!(k);
                }
                if accum {
                    let kms = k - incol;
                    let j0 = imax(1, ktop - incol);
                    col2(up!(j0, kms + 1), up!(j0, kms + 2), kdu - j0 + 1, v2, t1, t2);
                } else if wantz {
                    col2(zp!(k + 1), zp!(k + 2), nz, v2, t1, t2);
                }
            }
            for m in (mtop..=mbot).rev() {
                let k = krcol + 2 * (m - 1);
                if k == ktop - 1 {
                    let r = laqr1(3, hp!(ktop, ktop), ldh, el!(sr, 2 * m - 1), el!(si, 2 * m - 1), el!(sr, 2 * m), el!(si, 2 * m));
                    v!(2, m) = r[1];
                    v!(3, m) = r[2];
                    v!(1, m) = larfg(3, r[0], &mut v!(2, m)).1;
                } else {
                    // the row left over from the reflection before, then the next one
                    let t1 = v!(1, m);
                    let t2 = t1 * v!(2, m);
                    let t3 = t1 * v!(3, m);
                    let s = v!(3, m) * h!(k + 3, k + 2);
                    h!(k + 3, k) = -s * t1;
                    h!(k + 3, k + 1) = -s * t2;
                    h!(k + 3, k + 2) -= s * t3;
                    v!(2, m) = h!(k + 2, k);
                    v!(3, m) = h!(k + 3, k);
                    let (beta, tau) = larfg(3, h!(k + 1, k), &mut v!(2, m));
                    v!(1, m) = tau;
                    let mut keep = true;
                    if !(h!(k + 3, k) != 0.0 || h!(k + 3, k + 1) != 0.0 || h!(k + 3, k + 2) == 0.0) {
                        // the bulge has collapsed: start it again if that costs nothing
                        let mut vt = laqr1(
                            3,
                            hp!(k + 1, k + 1),
                            ldh,
                            el!(sr, 2 * m - 1),
                            el!(si, 2 * m - 1),
                            el!(sr, 2 * m),
                            el!(si, 2 * m),
                        );
                        vt[0] = larfg(3, vt[0], vt.as_mut_ptr().add(1)).1;
                        let (t1, t2, t3) = (vt[0], vt[0] * vt[1], vt[0] * vt[2]);
                        let s = h!(k + 1, k) + vt[1] * h!(k + 2, k);
                        if !(abs(h!(k + 2, k) - s * t2) + abs(s * t3) > ULP * (abs(h!(k, k)) + abs(h!(k + 1, k + 1)) + abs(h!(k + 2, k + 2)))) {
                            keep = false;
                            h!(k + 1, k) -= s * t1;
                            v!(1, m) = vt[0];
                            v!(2, m) = vt[1];
                            v!(3, m) = vt[2];
                        }
                    }
                    if keep {
                        h!(k + 1, k) = beta;
                    }
                    h!(k + 2, k) = 0.0;
                    h!(k + 3, k) = 0.0;
                }
                let (t1, v2, v3) = (v!(1, m), v!(2, m), v!(3, m));
                let (t2, t3) = (t1 * v2, t1 * v3);
                col3(
                    hp!(jtop, k + 1),
                    hp!(jtop, k + 2),
                    hp!(jtop, k + 3),
                    imin(kbot, k + 3) - jtop + 1,
                    v2,
                    v3,
                    t1,
                    t2,
                    t3,
                );
                row3(hp!(k + 1, k + 1), ldh, 1, v2, v3, t1, t2, t3);
                if k >= ktop {
                    deflate!(k);
                }
            }
            for m in (mtop..=mbot).rev() {
                let k = krcol + 2 * (m - 1);
                let (t1, v2, v3) = (v!(1, m), v!(2, m), v!(3, m));
                let j0 = imax(ktop, krcol + 2 * m);
                row3(hp!(k + 1, j0), ldh, jbot - j0 + 1, v2, v3, t1, t1 * v2, t1 * v3);
            }
            if accum {
                for m in (mtop..=mbot).rev() {
                    let k = krcol + 2 * (m - 1);
                    let kms = k - incol;
                    let i2 = imax(imax(1, ktop - incol), kms - (krcol - incol) + 1);
                    let i4 = imin(kdu, krcol + 2 * (mbot - 1) - incol + 5);
                    let (t1, v2, v3) = (v!(1, m), v!(2, m), v!(3, m));
                    col3(up!(i2, kms + 1), up!(i2, kms + 2), up!(i2, kms + 3), i4 - i2 + 1, v2, v3, t1, t1 * v2, t1 * v3);
                }
            } else if wantz {
                for m in (mtop..=mbot).rev() {
                    let k = krcol + 2 * (m - 1);
                    let (t1, v2, v3) = (v!(1, m), v!(2, m), v!(3, m));
                    col3(zp!(k + 1), zp!(k + 2), zp!(k + 3), nz, v2, v3, t1, t1 * v2, t1 * v3);
                }
            }
        }
        if accum {
            let (jt, jb) = if wantt { (1, n) } else { (ktop, kbot) };
            let k1 = imax(1, ktop - incol);
            let nu = kdu - imax(0, ndcol - kbot) - k1 + 1;
            for j in 0..nu {
                for i in 0..nu {
                    *uc.offset(i + j * nu) = *up!(k1 + i, k1 + j);
                }
            }
            turn(nu, uc, ur);
            let j0 = imin(ndcol, kbot) + 1;
            mul_left(jb - j0 + 1, nu, hp!(incol + k1, j0), ldh, ur, w);
            mul_right(imax(ktop, incol) - jt, nu, hp!(jt, incol + k1), ldh, uc, w);
            if wantz {
                mul_right(nz, nu, zp!(incol + k1), ldz, uc, w);
            }
        }
        incol += 2 * nb;
    }
}

/// iparmq's number of simultaneous shifts for an active block of nh rows
fn shifts(nh: I) -> I {
    let ns = if nh >= 6000 {
        256
    } else if nh >= 3000 {
        128
    } else if nh >= 590 {
        64
    } else if nh >= 150 {
        // (nh over log2 nh rounded)
        imax(
            10,
            nh / if nh < 182 {
                7
            } else if nh < 363 {
                8
            } else {
                9
            },
        )
    } else if nh >= 60 {
        10
    } else if nh >= 30 {
        4
    } else {
        2
    };
    imax(2, ns - ns % 2)
}

/// The scratch laqr0 takes for a matrix of order n, in doubles
fn need(n: I, deep: bool) -> I {
    if n <= NTINY {
        return 0;
    }
    let nw = (n - 1) / 3;
    let ns = imin(256, imax(2, (n - 3) / 6));
    let k = imax(nw, 2 * ns);
    let mut inner = 2 * CHUNK * nw + 4 * nw;
    if deep && nw > NMIN {
        inner = imax(inner, need(nw, false));
    }
    let window = 2 * nw * nw + imax(inner, 4 * nw);
    let sweep = 3 * ns + 12 * ns * ns + 2 * CHUNK * k + 4 * k;
    let mut shift = ns * ns;
    if deep && ns > NMIN {
        shift += need(ns, false);
    }
    imax(window, imax(sweep, shift)) + 8
}

/// dlaqr0 (deep) and dlaqr4: the multishift QR algorithm with aggressive
/// early deflation, arguments and result as lahqr's.  work: need(n, deep)
#[inline(never)]
unsafe fn laqr0(wantt: bool, wantz: bool, n: I, ilo: I, ihi: I, h: P, ldh: I, wr: P, wi: P, iloz: I, ihiz: I, z: P, ldz: I, deep: bool, work: P) -> I {
    macro_rules! h {
        ($i:expr, $j:expr) => {
            at!(h, ldh, $i, $j)
        };
    }
    if n == 0 {
        return 0;
    }
    if n <= NTINY {
        return lahqr(wantt, wantz, n, ilo, ihi, h, ldh, wr, wi, iloz, ihiz, z, ldz);
    }
    let nh0 = ihi - ilo + 1;
    let nsp = shifts(nh0);
    let nwr = imin(imin(nh0, (n - 1) / 3), if nh0 <= 500 { nsp } else { 3 * nsp / 2 });
    let mut nsr = imin(imin(nsp, (n - 3) / 6), ihi - ilo);
    nsr = imax(2, nsr - nsr % 2);
    let accum = nsp >= 14;
    let nwmax = (n - 1) / 3;
    let mut nw = nwmax;
    let mut nsmax = (n - 3) / 6;
    nsmax -= nsmax % 2;
    let mut ndfl = 1;
    let mut ndec = -1;
    let mut kbot = ihi;
    for _ in 0..30 * imax(10, nh0) {
        if kbot < ilo {
            return 0;
        }
        let mut k = kbot;
        while k > ilo && h!(k, k - 1) != 0.0 {
            k -= 1;
        }
        let ktop = k;
        // the deflation window's size
        let nh = kbot - ktop + 1;
        let nwupbd = imin(nh, nwmax);
        nw = imin(nwupbd, if ndfl < 5 { nwr } else { 2 * nw });
        if nw < nwmax {
            if nw >= nh - 1 {
                nw = nh;
            } else {
                let kwtop = kbot - nw + 1;
                if abs(h!(kwtop, kwtop - 1)) > abs(h!(kwtop - 1, kwtop - 2)) {
                    nw += 1;
                }
            }
        }
        if ndfl < 5 {
            ndec = -1;
        } else if ndec >= 0 || nw >= nwupbd {
            ndec += 1;
            if nw - ndec < 2 {
                ndec = 0;
            }
            nw -= ndec;
        }
        let (ls, ld) = aed(wantt, wantz, n, ktop, kbot, nw, h, ldh, iloz, ihiz, z, ldz, wr, wi, deep, work);
        kbot -= ld;
        let mut ks = kbot - ls + 1;
        // a sweep, unless enough deflated
        if ld == 0 || (100 * ld <= nw * NIBBLE && kbot - ktop + 1 > imin(NMIN, nwmax)) {
            let mut ns = imin(imin(nsmax, nsr), imax(2, kbot - ktop));
            ns -= ns % 2;
            if ndfl % 6 == 0 {
                // exceptional shifts
                ks = kbot - ns + 1;
                let mut i = kbot;
                while i >= imax(ks + 1, ktop + 2) {
                    let ss = abs(h!(i, i - 1)) + abs(h!(i - 1, i - 2));
                    let aa = 0.75 * ss + h!(i, i);
                    let r = lanv2(aa, ss, -0.4375 * ss, aa);
                    el!(wr, i - 1) = r[4];
                    el!(wi, i - 1) = r[5];
                    el!(wr, i) = r[6];
                    el!(wi, i) = r[7];
                    i -= 2;
                }
                if ks == ktop {
                    el!(wr, ks + 1) = h!(ks + 1, ks + 1);
                    el!(wi, ks + 1) = 0.0;
                    el!(wr, ks) = el!(wr, ks + 1);
                    el!(wi, ks) = 0.0;
                }
            } else {
                if kbot - ks + 1 <= ns / 2 {
                    // too few shifts from the window: the trailing block's eigenvalues
                    ks = kbot - ns + 1;
                    let t = work;
                    for j in 1..=ns {
                        for i in 1..=ns {
                            at!(t, ns, i, j) = if i <= j + 1 { h!(ks + i - 1, ks + j - 1) } else { 0.0 };
                        }
                    }
                    let (sr, si) = (wr.offset(ks - 1), wi.offset(ks - 1));
                    let inf = if deep && ns > NMIN {
                        laqr0(false, false, ns, 1, ns, t, ns, sr, si, 1, 1, t, 1, false, t.offset(ns * ns))
                    } else {
                        lahqr(false, false, ns, 1, ns, t, ns, sr, si, 1, 1, t, 1)
                    };
                    ks += inf;
                    if ks >= kbot {
                        let r = lanv2(h!(kbot - 1, kbot - 1), h!(kbot - 1, kbot), h!(kbot, kbot - 1), h!(kbot, kbot));
                        el!(wr, kbot - 1) = r[4];
                        el!(wi, kbot - 1) = r[5];
                        el!(wr, kbot) = r[6];
                        el!(wi, kbot) = r[7];
                        ks = kbot - 1;
                    }
                }
                if kbot - ks + 1 > ns {
                    // the smallest at the bottom
                    let mut k = kbot;
                    let mut sorted = false;
                    while k > ks && !sorted {
                        sorted = true;
                        for i in ks..k {
                            if abs(el!(wr, i)) + abs(el!(wi, i)) < abs(el!(wr, i + 1)) + abs(el!(wi, i + 1)) {
                                sorted = false;
                                for x in [wr, wi] {
                                    let t = el!(x, i);
                                    el!(x, i) = el!(x, i + 1);
                                    el!(x, i + 1) = t;
                                }
                            }
                        }
                        k -= 1;
                    }
                }
                let mut i = kbot;
                while i >= ks + 2 {
                    if el!(wi, i) != -el!(wi, i - 1) {
                        for x in [wr, wi] {
                            let t = el!(x, i);
                            el!(x, i) = el!(x, i - 1);
                            el!(x, i - 1) = el!(x, i - 2);
                            el!(x, i - 2) = t;
                        }
                    }
                    i -= 2;
                }
            }
            if kbot - ks + 1 == 2 && el!(wi, kbot) == 0.0 {
                // two real shifts: the one nearer the last entry, twice
                let c = h!(kbot, kbot);
                if abs(el!(wr, kbot) - c) < abs(el!(wr, kbot - 1) - c) {
                    el!(wr, kbot - 1) = el!(wr, kbot);
                } else {
                    el!(wr, kbot) = el!(wr, kbot - 1);
                }
            }
            ns = imin(ns, kbot - ks + 1);
            ns -= ns % 2;
            ks = kbot - ns + 1;
            laqr5(
                wantt,
                wantz,
                accum,
                n,
                ktop,
                kbot,
                ns,
                wr.offset(ks - 1),
                wi.offset(ks - 1),
                h,
                ldh,
                iloz,
                ihiz,
                z,
                ldz,
                work,
            );
        }
        ndfl = if ld > 0 { 1 } else { ndfl + 1 };
    }
    if kbot < ilo {
        0
    } else {
        kbot
    }
}

fn ladiv2(a: f64, b: f64, c: f64, d: f64, r: f64, t: f64) -> f64 {
    if r != 0.0 {
        let br = b * r;
        if br != 0.0 {
            (a + br) * t
        } else {
            a * t + (b * t) * r
        }
    } else {
        (a + d * (b / c)) * t
    }
}
fn ladiv1(a: f64, b: f64, c: f64, d: f64) -> (f64, f64) {
    let r = d / c;
    let t = 1.0 / (c + d * r);
    (ladiv2(a, b, c, d, r, t), ladiv2(b, -a, c, d, r, t))
}
/// dladiv: (a + ib) / (c + id)
#[inline(never)]
fn ladiv(a: f64, b: f64, c: f64, d: f64) -> (f64, f64) {
    let (mut aa, mut bb, mut cc, mut dd) = (a, b, c, d);
    let (ab, cd) = (mx(abs(a), abs(b)), mx(abs(c), abs(d)));
    let mut s = 1.0;
    let half = 0.5 * f64::MAX;
    let eps = ULP / 2.0;
    let small = SAFMIN * 2.0 / eps;
    let be = 2.0 / (eps * eps);
    if ab >= half {
        aa *= 0.5;
        bb *= 0.5;
        s *= 2.0;
    }
    if cd >= half {
        cc *= 0.5;
        dd *= 0.5;
        s *= 0.5;
    }
    if ab <= small {
        aa *= be;
        bb *= be;
        s /= be;
    }
    if cd <= small {
        cc *= be;
        dd *= be;
        s *= be;
    }
    let (p, q) = if abs(d) <= abs(c) {
        ladiv1(aa, bb, cc, dd)
    } else {
        let (p, q) = ladiv1(bb, aa, dd, cc);
        (p, -q)
    };
    (p * s, q * s)
}

/// dlaln2 with ca = d1 = d2 = 1, not transposed: (A - (wr + i wi)) X = scale B
/// for A (na x na, na = 1 or 2, by columns: a[0..4]) and one (nw = 1) or two
/// right-hand columns b = [b11, b21, b12, b22].  (X as b, scale, its norm)
fn laln2(na: I, nw: I, smin: f64, a: [f64; 4], b: [f64; 4], wr: f64, wi: f64) -> ([f64; 4], f64, f64) {
    let smlnum = 2.0 * SAFMIN;
    let bignum = 1.0 / smlnum;
    let smini = mx(smin, smlnum);
    let mut scale = 1.0;
    if na == 1 {
        let mut csr = a[0] - wr;
        let mut csi = if nw == 1 { 0.0 } else { -wi };
        let mut cnorm = abs(csr) + abs(csi);
        if cnorm < smini {
            csr = smini;
            csi = 0.0;
            cnorm = smini;
        }
        let bnorm = abs(b[0]) + abs(b[2]);
        if cnorm < 1.0 && bnorm > 1.0 && bnorm > bignum * cnorm {
            scale = 1.0 / bnorm;
        }
        if nw == 1 {
            let x = (b[0] * scale) / csr;
            return ([x, 0.0, 0.0, 0.0], scale, abs(x));
        }
        let (x, y) = ladiv(scale * b[0], scale * b[2], csr, csi);
        return ([x, 0.0, y, 0.0], scale, abs(x) + abs(y));
    }
    let cr = [a[0] - wr, a[1], a[2], a[3] - wr];
    let ci = if nw == 1 { [0.0; 4] } else { [-wi, 0.0, 0.0, -wi] };
    let mut cmax = 0.0;
    let mut p = 4;
    for j in 0..4 {
        let c = abs(cr[j]) + abs(ci[j]);
        if c > cmax {
            cmax = c;
            p = j;
        }
    }
    if cmax < smini {
        let bnorm = mx(abs(b[0]) + abs(b[2]), abs(b[1]) + abs(b[3]));
        if smini < 1.0 && bnorm > 1.0 && bnorm > bignum * smini {
            scale = 1.0 / bnorm;
        }
        let t = scale / smini;
        return ([t * b[0], t * b[1], t * b[2], t * b[3]], scale, t * bnorm);
    }
    // Gaussian elimination with complete pivoting
    let ur11 = cr[p];
    let (p21, p12, p22) = ([1, 0, 3, 2][p], [2, 3, 0, 1][p], 3 - p);
    let (cr21, ur12, cr22) = (cr[p21], cr[p12], cr[p22]);
    let swap = p & 1 == 1;
    let (mut br1, mut br2) = if swap { (b[1], b[0]) } else { (b[0], b[1]) };
    if nw == 1 {
        let ur11r = 1.0 / ur11;
        let lr21 = ur11r * cr21;
        let mut ur22 = cr22 - ur12 * lr21;
        if abs(ur22) < smini {
            ur22 = smini;
        }
        br2 -= lr21 * br1;
        let bbnd = mx(abs(br1 * (ur22 * ur11r)), abs(br2));
        if bbnd > 1.0 && abs(ur22) < 1.0 && bbnd >= bignum * abs(ur22) {
            scale = 1.0 / bbnd;
        }
        let xr2 = (br2 * scale) / ur22;
        let xr1 = (scale * br1) * ur11r - xr2 * (ur11r * ur12);
        let mut x = if p >= 2 { [xr2, xr1, 0.0, 0.0] } else { [xr1, xr2, 0.0, 0.0] };
        let mut xnorm = mx(abs(xr1), abs(xr2));
        if xnorm > 1.0 && cmax > 1.0 && xnorm > bignum / cmax {
            let t = cmax / bignum;
            x[0] *= t;
            x[1] *= t;
            xnorm *= t;
            scale *= t;
        }
        return (x, scale, xnorm);
    }
    let (ui11, ci21, ui12, ci22) = (ci[p], ci[p21], ci[p12], ci[p22]);
    let (ur11r, ui11r, lr21, li21, ur12s, ui12s, mut ur22, mut ui22);
    if p == 0 || p == 3 {
        if abs(ur11) > abs(ui11) {
            let t = ui11 / ur11;
            ur11r = 1.0 / (ur11 * (1.0 + t * t));
            ui11r = -t * ur11r;
        } else {
            let t = ur11 / ui11;
            ui11r = -1.0 / (ui11 * (1.0 + t * t));
            ur11r = -t * ui11r;
        }
        lr21 = cr21 * ur11r;
        li21 = cr21 * ui11r;
        ur12s = ur12 * ur11r;
        ui12s = ur12 * ui11r;
        ur22 = cr22 - ur12 * lr21;
        ui22 = ci22 - ur12 * li21;
    } else {
        ur11r = 1.0 / ur11;
        ui11r = 0.0;
        lr21 = cr21 * ur11r;
        li21 = ci21 * ur11r;
        ur12s = ur12 * ur11r;
        ui12s = ui12 * ur11r;
        ur22 = cr22 - ur12 * lr21 + ui12 * li21;
        ui22 = -ur12 * li21 - ui12 * lr21;
    }
    let u22abs = abs(ur22) + abs(ui22);
    if u22abs < smini {
        ur22 = smini;
        ui22 = 0.0;
    }
    let (mut bi1, mut bi2) = if swap { (b[3], b[2]) } else { (b[2], b[3]) };
    br2 = br2 - lr21 * br1 + li21 * bi1;
    bi2 = bi2 - li21 * br1 - lr21 * bi1;
    let bbnd = mx((abs(br1) + abs(bi1)) * (u22abs * (abs(ur11r) + abs(ui11r))), abs(br2) + abs(bi2));
    if bbnd > 1.0 && u22abs < 1.0 && bbnd >= bignum * u22abs {
        scale = 1.0 / bbnd;
        br1 *= scale;
        bi1 *= scale;
        br2 *= scale;
        bi2 *= scale;
    }
    let (xr2, xi2) = ladiv(br2, bi2, ur22, ui22);
    let xr1 = ur11r * br1 - ui11r * bi1 - ur12s * xr2 + ui12s * xi2;
    let xi1 = ui11r * br1 + ur11r * bi1 - ui12s * xr2 - ur12s * xi2;
    let mut x = if p >= 2 { [xr2, xr1, xi2, xi1] } else { [xr1, xr2, xi1, xi2] };
    let mut xnorm = mx(abs(xr1) + abs(xi1), abs(xr2) + abs(xi2));
    if xnorm > 1.0 && cmax > 1.0 && xnorm > bignum / cmax {
        let t = cmax / bignum;
        for k in 0..4 {
            x[k] *= t;
        }
        xnorm *= t;
        scale *= t;
    }
    (x, scale, xnorm)
}

#[inline(never)]
unsafe fn scal(x: P, s: f64, n: I) {
    for i in 0..n {
        *x.offset(i) *= s;
    }
}

/// dtrevc3, right eigenvectors transformed back: those of the Schur form t
/// (overwritten by its own), times z.  A pair's columns are its first
/// eigenvector's real and imaginary parts.  work: 2 BACK n + 4 n
unsafe fn trevc(n: I, t: P, z: P, work: P) {
    macro_rules! t {
        ($i:expr, $j:expr) => {
            at!(t, n, $i, $j)
        };
    }
    macro_rules! tp {
        ($j:expr) => {
            t.offset((($j) - 1) * n)
        };
    }
    let smlnum = SAFMIN * (n as f64 / ULP);
    let bignum = (1.0 - ULP) / smlnum;
    for j in 1..=n {
        let mut s = 0.0;
        for i in 1..j {
            s += abs(t!(i, j));
        }
        el!(work, j) = s;
    }
    let mut ki = n;
    while ki >= 1 {
        let wr = t!(ki, ki);
        if ki == 1 || t!(ki, ki - 1) == 0.0 {
            // a real eigenvector, in t's column ki
            let smin = mx(ULP * abs(wr), smlnum);
            let x = tp!(ki);
            for k in 1..ki {
                el!(x, k) = -el!(x, k);
            }
            el!(x, ki) = 1.0;
            let mut j = ki - 1;
            while j >= 1 {
                if j == 1 || t!(j, j - 1) == 0.0 {
                    let (y, mut scale, xnorm) = laln2(1, 1, smin, [t!(j, j), 0.0, 0.0, 0.0], [el!(x, j), 0.0, 0.0, 0.0], wr, 0.0);
                    let mut y1 = y[0];
                    if xnorm > 1.0 && el!(work, j) > bignum / xnorm {
                        y1 /= xnorm;
                        scale /= xnorm;
                    }
                    if scale != 1.0 {
                        scal(x, scale, ki);
                    }
                    el!(x, j) = y1;
                    axpy_neg(x, tp!(j), y1, (j - 1) as usize);
                    j -= 1;
                } else {
                    let i = j - 1;
                    let (y, mut scale, xnorm) = laln2(2, 1, smin, [t!(i, i), t!(j, i), t!(i, j), t!(j, j)], [el!(x, i), el!(x, j), 0.0, 0.0], wr, 0.0);
                    let (mut y1, mut y2) = (y[0], y[1]);
                    if xnorm > 1.0 && mx(el!(work, i), el!(work, j)) > bignum / xnorm {
                        y1 /= xnorm;
                        y2 /= xnorm;
                        scale /= xnorm;
                    }
                    if scale != 1.0 {
                        scal(x, scale, ki);
                    }
                    el!(x, i) = y1;
                    el!(x, j) = y2;
                    axpy_neg(x, tp!(i), y1, (i - 1) as usize);
                    axpy_neg(x, tp!(j), y2, (i - 1) as usize);
                    j -= 2;
                }
            }
            ki -= 1;
        } else {
            // a complex pair, in columns ki - 1 (real parts) and ki
            let kj = ki - 1;
            let (tkj, tjk) = (t!(ki, kj), t!(kj, ki));
            let wi = sqrt(abs(tkj)) * sqrt(abs(tjk));
            let smin = mx(ULP * (abs(wr) + abs(wi)), smlnum);
            let (x, y) = (tp!(kj), tp!(ki));
            let (a, b) = if abs(tjk) >= abs(tkj) { (1.0, wi / tjk) } else { (-wi / tkj, 1.0) };
            for k in 1..kj {
                el!(x, k) = -a * el!(x, k);
                el!(y, k) = -b * el!(y, k);
            }
            el!(x, kj) = a;
            el!(y, ki) = b;
            el!(x, ki) = 0.0;
            el!(y, kj) = 0.0;
            let mut j = kj - 1;
            while j >= 1 {
                if j == 1 || t!(j, j - 1) == 0.0 {
                    let (r, mut scale, xnorm) = laln2(1, 2, smin, [t!(j, j), 0.0, 0.0, 0.0], [el!(x, j), 0.0, el!(y, j), 0.0], wr, wi);
                    let (mut r1, mut i1) = (r[0], r[2]);
                    if xnorm > 1.0 && el!(work, j) > bignum / xnorm {
                        r1 /= xnorm;
                        i1 /= xnorm;
                        scale /= xnorm;
                    }
                    if scale != 1.0 {
                        scal(x, scale, ki);
                        scal(y, scale, ki);
                    }
                    el!(x, j) = r1;
                    el!(y, j) = i1;
                    axpy_neg(x, tp!(j), r1, (j - 1) as usize);
                    axpy_neg(y, tp!(j), i1, (j - 1) as usize);
                    j -= 1;
                } else {
                    let i = j - 1;
                    let (mut r, mut scale, xnorm) = laln2(
                        2,
                        2,
                        smin,
                        [t!(i, i), t!(j, i), t!(i, j), t!(j, j)],
                        [el!(x, i), el!(x, j), el!(y, i), el!(y, j)],
                        wr,
                        wi,
                    );
                    if xnorm > 1.0 && mx(el!(work, i), el!(work, j)) > bignum / xnorm {
                        let rec = 1.0 / xnorm;
                        for k in 0..4 {
                            r[k] *= rec;
                        }
                        scale *= rec;
                    }
                    if scale != 1.0 {
                        scal(x, scale, ki);
                        scal(y, scale, ki);
                    }
                    el!(x, i) = r[0];
                    el!(x, j) = r[1];
                    el!(y, i) = r[2];
                    el!(y, j) = r[3];
                    axpy_neg(x, tp!(i), r[0], (i - 1) as usize);
                    axpy_neg(x, tp!(j), r[1], (i - 1) as usize);
                    axpy_neg(y, tp!(i), r[2], (i - 1) as usize);
                    axpy_neg(y, tp!(j), r[3], (i - 1) as usize);
                    j -= 2;
                }
            }
            ki -= 2;
        }
    }
    // z times them, the last columns first: column j needs z's first j only
    let (src, dst, bp) = (work, work.offset(BACK * n), work.offset(2 * BACK * n));
    let mut je = n;
    while je >= 1 {
        let js = imax(1, je - BACK + 1);
        let c = je - js + 1;
        for j in 0..c {
            for i in 0..je {
                *src.offset(i + j * je) = *t.offset(i + (js - 1 + j) * n);
            }
        }
        dgemm(src, z, dst, c as usize, n as usize, je as usize, bp);
        for i in 0..c * n {
            *z.offset((js - 1) * n + i) = *dst.offset(i);
        }
        je = js - 1;
    }
}

/// The scratch dgeev takes for a matrix of order n, in doubles
pub fn dgeev_work(n: usize) -> usize {
    let n = n as I;
    let back = 2 * BACK * n + 4 * n;
    let qr = if n < NL { NL * NL + need(NL, true) } else { need(n, true) };
    (2 * n + imax(qr, back)) as usize
}

/// The eigenvalues d + i e, and with vectors != 0 the eigenvectors (z's
/// columns, before their normalization to length 1; a pair's columns are the
/// real and imaginary parts of the first), of the balanced matrix h (n x n
/// by columns, destroyed), whose rows and columns outside lo..hi (from 1) are
/// already triangular.  work: dgeev_work(n).  0, or 1 if the QR algorithm did
/// not converge.
pub unsafe fn dgeev(h: *mut f64, n: usize, lo: usize, hi: usize, z: *mut f64, vectors: i32, d: *mut f64, e: *mut f64, work: *mut f64) -> i32 {
    let (n, ilo, ihi, want) = (n as I, lo as I, hi as I, vectors != 0);
    let (tau, w) = (work, work.offset(n));
    macro_rules! h {
        ($i:expr, $j:expr) => {
            at!(h, n, $i, $j)
        };
    }
    gehd2(n, ilo, ihi, h, n, tau, w);
    if want {
        // dorghr: z = H(ilo) ... H(ihi - 1)
        for i in 0..n * n {
            *z.offset(i) = 0.0;
        }
        for i in 1..=n {
            at!(z, n, i, i) = 1.0;
        }
        for i in (ilo..ihi).rev() {
            let v: P = &mut h!(i + 1, i);
            larf_left(ihi - i, ihi - i, v, el!(tau, i), &mut at!(z, n, i + 1, i + 1), n);
        }
    }
    for j in 1..=n {
        for i in j + 2..=n {
            h!(i, j) = 0.0;
        }
        if j < ilo || j > ihi {
            el!(d, j) = h!(j, j);
            el!(e, j) = 0.0;
        }
    }
    if ilo == ihi {
        el!(d, ilo) = h!(ilo, ilo);
        el!(e, ilo) = 0.0;
    } else {
        let mut info = 1;
        let mut kbot = ihi;
        if n <= NMIN {
            info = lahqr(want, want, n, ilo, ihi, h, n, d, e, ilo, ihi, z, n);
            kbot = info;
        }
        // (where dlahqr fails, dlaqr0 on what is left, as dhseqr: a small matrix in the corner of one of NL rows, for
        // the room below the diagonal dlaqr0 needs)
        if info != 0 && n >= NL {
            info = laqr0(want, want, n, ilo, kbot, h, n, d, e, ilo, ihi, z, n, true, work);
        } else if info != 0 {
            let l = work;
            for j in 1..=NL {
                for i in 1..=NL {
                    at!(l, NL, i, j) = if i <= n && j <= n { h!(i, j) } else { 0.0 };
                }
            }
            info = laqr0(want, want, NL, ilo, kbot, l, NL, d, e, ilo, ihi, z, n, true, work.offset(NL * NL));
            for j in 1..=n {
                for i in 1..=n {
                    h!(i, j) = at!(l, NL, i, j);
                }
            }
        }
        if info != 0 {
            return 1;
        }
    }
    if want {
        trevc(n, h, z, work);
    }
    0
}
