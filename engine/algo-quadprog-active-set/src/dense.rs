//! Small dense kernels, the blocked Cholesky factorisation, and the convexity certificate.

use crate::exact::{ilog2, ldexp, psd_exact, Sign};
use crate::{Convexity, Error};
use sagebrush_nd::gemm::{scratch_len, Kernel, Mat};

pub type Cancel<'a> = &'a dyn Fn() -> bool;

pub fn poll(c: Cancel) -> Result<(), Error> {
    if c() {
        Err(Error::Cancelled)
    } else {
        Ok(())
    }
}

/// So many rows of n numbers are gone through between two questions to the cancel callback: about a million numbers.
pub fn rows_between_polls(n: usize) -> usize {
    (1 << 20) / n.max(1) + 1
}

/// The rows of `a` times v. After a stop the rest are 0, and the next `poll` ends the computation.
pub fn rows_times(a: &[f64], v: &[f64], cancel: Cancel, out: &mut Vec<f64>) {
    let (n, all) = (v.len(), out.len() + a.len() / v.len());
    for part in a.chunks(rows_between_polls(n) * n) {
        if cancel() {
            break;
        }
        out.extend(part.chunks_exact(n).map(|row| dot(row, v)));
    }
    out.resize(all, 0.0);
}

pub fn dot(a: &[f64], b: &[f64]) -> f64 {
    let n = a.len().min(b.len());
    let (a, b) = (&a[..n], &b[..n]);
    let mut s = [0.0f64; 8];
    let (ca, cb) = (a.chunks_exact(8), b.chunks_exact(8));
    let tail: f64 = ca.remainder().iter().zip(cb.remainder()).map(|(x, y)| x * y).sum();
    for (x, y) in ca.zip(cb) {
        for i in 0..8 {
            s[i] += x[i] * y[i];
        }
    }
    ((s[0] + s[4]) + (s[2] + s[6])) + ((s[1] + s[5]) + (s[3] + s[7])) + tail
}

/// sum |a_i b_i|
pub fn absdot(a: &[f64], b: &[f64]) -> f64 {
    let mut s = [0.0f64; 8];
    let (ca, cb) = (a.chunks_exact(8), b.chunks_exact(8));
    let tail: f64 = ca.remainder().iter().zip(cb.remainder()).map(|(x, y)| (x * y).abs()).sum();
    for (x, y) in ca.zip(cb) {
        for i in 0..8 {
            s[i] += (x[i] * y[i]).abs();
        }
    }
    s.iter().sum::<f64>() + tail
}

/// (sum a_i b_i, sum |a_i b_i|) in one pass.
pub fn dot_abs(a: &[f64], b: &[f64]) -> (f64, f64) {
    let (mut s, mut t) = ([0.0f64; 8], [0.0f64; 8]);
    let (ca, cb) = (a.chunks_exact(8), b.chunks_exact(8));
    let (mut rs, mut rt) = (0.0, 0.0);
    for (x, y) in ca.remainder().iter().zip(cb.remainder()) {
        rs += x * y;
        rt += (x * y).abs();
    }
    for (x, y) in ca.zip(cb) {
        for i in 0..8 {
            let v = x[i] * y[i];
            s[i] += v;
            t[i] += v.abs();
        }
    }
    (s.iter().sum::<f64>() + rs, t.iter().sum::<f64>() + rt)
}

pub fn axpy(t: f64, x: &[f64], y: &mut [f64]) {
    for (yi, xi) in y.iter_mut().zip(x) {
        *yi += t * xi;
    }
}

pub fn norm2(a: &[f64]) -> f64 {
    let m = inf(a);
    if m == 0.0 || !m.is_finite() {
        return m;
    }
    if m > 1e-140 && m < 1e140 {
        return dot(a, a).sqrt();
    }
    m * a.iter().map(|v| (v / m) * (v / m)).sum::<f64>().sqrt()
}

pub fn inf(a: &[f64]) -> f64 {
    a.iter().fold(0.0, |m, v| if v.abs() > m || v.is_nan() { v.abs() } else { m })
}

/// C := A' B for column-major A (n x p), B (n x q): p x q, column-major. C -= is what the kernel offers, so A' is negated.
/// Some columns at a time, which changes no bit of the result (nd's determinism rule); after a stop the rest are 0.
pub fn tmul(a: &[f64], b: &[f64], n: usize, p: usize, q: usize, cancel: Cancel) -> Vec<f64> {
    let mut c = vec![0.0; p * q];
    if n == 0 || p == 0 || q == 0 {
        return c;
    }
    let mut at = vec![0.0; n * p];
    for j in 0..p {
        for i in 0..n {
            at[j + i * p] = -a[i + j * n];
        }
    }
    let mut scratch = vec![0.0; scratch_len()];
    let kern = Kernel::selected();
    // about 2^26 products between two questions, in whole tiles of the kernel
    let step = ((1 << 26) / (n * p) + 1).next_multiple_of(4 * kern.nr());
    for (b, c) in b[..n * q].chunks(step * n).zip(c.chunks_mut(step * p)) {
        if cancel() {
            break;
        }
        let w = b.len() / n;
        let done = match (Mat::new(&at, p, n, p), Mat::new(b, n, w, n)) {
            (Some(x), Some(y)) => kern.gemm_update(&x, &y, c, p, &mut scratch),
            _ => false,
        };
        if !done {
            for j in 0..w {
                for i in 0..p {
                    c[i + j * p] = dot(&a[i * n..(i + 1) * n], &b[j * n..(j + 1) * n]);
                }
            }
        }
    }
    c
}

const NB: usize = 64;

/// R'R = A for the upper triangle of the column-major n x n `a`, in place. `Ok(Some(j))`: the computed pivot of column j is
/// not positive. Every r_ij is (a_ij - sum r_ki r_kj) / r_ii with a true division and every r_jj a square root, the sum in some
/// order, some products fused: what the bounds in SPEC.md (certificate) need.
pub fn cholesky(a: &mut [f64], n: usize, cancel: Cancel) -> Result<Option<usize>, Error> {
    let mut scratch = if n > NB { vec![0.0; scratch_len()] } else { Vec::new() };
    let kern = Kernel::selected();
    let mut jb = 0;
    while jb < n {
        poll(cancel)?;
        let je = (jb + NB).min(n);
        for j in jb..n {
            let (left, right) = a.split_at_mut(j * n);
            let cj = &mut right[..n];
            for i in jb..je.min(j) {
                let ci = &left[i * n..(i + 1) * n];
                cj[i] = (cj[i] - dot(&ci[jb..i], &cj[jb..i])) / ci[i];
            }
            if j < je {
                let p = cj[j] - dot(&cj[jb..j], &cj[jb..j]);
                if !(p > 0.0) {
                    return Ok(Some(j));
                }
                cj[j] = p.sqrt();
            }
        }
        // the trailing block, by block columns down to the diagonal
        let nt = n - je;
        if nt > 0 {
            let w = je - jb;
            let mut r12 = vec![0.0; w * nt];
            let mut r12t = vec![0.0; w * nt];
            for c in 0..nt {
                for k in 0..w {
                    let v = a[jb + k + (je + c) * n];
                    r12[k + c * w] = v;
                    r12t[c + k * nt] = v;
                }
            }
            let mut cb = 0;
            while cb < nt {
                poll(cancel)?;
                let ce = (cb + NB).min(nt);
                let ok = match (Mat::new(&r12t, ce, w, nt), Mat::new(&r12[cb * w..ce * w], w, ce - cb, w)) {
                    (Some(x), Some(y)) => kern.gemm_update(&x, &y, &mut a[je + (je + cb) * n..], n, &mut scratch),
                    _ => false,
                };
                if !ok {
                    for c in cb..ce {
                        for i in 0..=c {
                            let s = dot(&r12[i * w..(i + 1) * w], &r12[c * w..(c + 1) * w]);
                            a[je + i + (je + c) * n] -= s;
                        }
                    }
                }
                cb = ce;
            }
        }
        jb = je;
    }
    Ok(None)
}

const EPS: f64 = 1.1102230246251565e-16; // 2^-53

/// (a + b)/2 as v 2^k with one rounding, relative to its size: a sum of doubles is exact when it is subnormal, a half is not.
pub fn mean(a: f64, b: f64) -> (f64, i32) {
    if a == b {
        return (a, 0);
    }
    let v = a + b;
    if v.is_finite() {
        (v, -1)
    } else {
        // so large that the halves are exact
        (0.5 * a + 0.5 * b, 0)
    }
}

/// Decides the convexity of x'Hx (H row-major, as given: only (H + H')/2 matters). Every answer is a proof; see SPEC.md.
pub fn convexity(h: &[f64], n: usize, cancel: Cancel) -> Result<Convexity, Error> {
    let inexact = (0..n).any(|i| (0..i).any(|j| h[i * n + j] != h[j * n + i]));
    let mut idx = Vec::new();
    for i in 0..n {
        let d = h[i * n + i];
        if d < 0.0 || (d == 0.0 && (0..n).any(|j| mean(h[i * n + j], h[j * n + i]).0 != 0.0)) {
            return Ok(Convexity::NotConvex);
        }
        if d > 0.0 {
            idx.push(i);
        }
    }
    let k = idx.len();
    if k == 0 {
        return Ok(Convexity::Semidefinite);
    }
    // unit-size diagonal by an exact congruence: s_ii in [1/2, 2)
    let e: Vec<i32> = idx.iter().map(|&i| (ilog2(h[i * n + i]) + 1).div_euclid(2)).collect();
    let mut s = vec![0.0; k * k];
    let mut same = !inexact;
    for (b, &j) in idx.iter().enumerate() {
        for (a, &i) in idx.iter().enumerate() {
            let (v, half) = mean(h[j * n + i], h[i * n + j]);
            let t = ldexp(v, half - e[a] - e[b]);
            s[a + b * k] = t;
            // an entry that became subnormal may have been rounded: then s is not congruent to h
            same &= v == 0.0 || t.abs() >= f64::MIN_POSITIVE;
        }
    }
    let mut tr = 0.0;
    for b in 0..k {
        tr += s[b + b * k];
        for a in 0..b {
            let v = s[a + b * k];
            if !(v * v <= s[a + a * k] * s[b + b * k] * (1.0 + 8.0 * EPS)) {
                return Ok(Convexity::NotConvex);
            }
        }
    }
    let kf = k as f64;
    // subnormal entries of s may have been rounded: 1e-300 covers them and the underflow terms
    let c = 1.01 * (kf + 3.0) * EPS * tr + kf * 1e-300;
    let extra = if inexact { 5.0 * kf * EPS } else { 0.0 };
    let shifted = |by: f64| {
        let mut t = s.clone();
        for i in 0..k {
            let v = t[i + i * k] + by;
            // rounded away from the unshifted value, so that the shift is at least `by`
            t[i + i * k] = v + by.signum() * 4.0 * EPS * v.abs();
        }
        t
    };
    if cholesky(&mut shifted(-(c + extra)), k, cancel)?.is_none() {
        // rows with zero diagonal are zero rows: definite only if there are none
        return Ok(if k == n { Convexity::Definite } else { Convexity::Semidefinite });
    }
    if same {
        match psd_exact(&s, k, cancel) {
            // rows with zero diagonal are zero rows
            Some(Sign::Definite) if k == n => return Ok(Convexity::Definite),
            Some(Sign::Definite | Sign::Semidefinite) => return Ok(Convexity::Semidefinite),
            Some(Sign::Indefinite) => return Ok(Convexity::NotConvex),
            None => {}
        }
    }
    let up = 1.02 * c + extra;
    if cholesky(&mut shifted(up), k, cancel)?.is_some() {
        return Ok(Convexity::NotConvex);
    }
    // s + (up + 8 eps) I + c I is semidefinite, and I <= 2 diag(s)
    Ok(Convexity::WithinRounding(2.0 * (1.01 * (up + c) + 16.0 * EPS + extra)))
}
