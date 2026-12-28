//! One-sided Jacobi singular value decomposition (SPEC.md 2).
use crate::scalar::{exponent_of, Scalar};
use crate::{look, room, Cancel, Error};

const U: f64 = f64::EPSILON / 2.0;
/// Each sweep squares what is left off the diagonal, in the end: ten are enough in practice.
const MAX_SWEEPS: usize = 60;
/// 2^-900: columns whose squared length is below this (the largest entry is about 1) are left as they are: their products
/// underflow. They count as 0, which moves no singular value by more than about 2^-450 of the largest.
const NOTHING: f64 = f64::from_bits((1023 - 900) << 52);

/// A = U diag(s) V*, thin: u is rows x k, v is cols x k (row-major), k = min(rows, cols), s descending.
/// A column of the longer factor (u when rows >= cols, else v) that belongs to a singular value 0 is 0.
#[derive(Clone, Debug, PartialEq)]
pub struct Svd<T> {
    pub u: Vec<T>,
    pub s: Vec<f64>,
    pub v: Vec<T>,
    pub rows: usize,
    pub cols: usize,
}

/// sum conj(x_i) y_i
#[inline]
pub(crate) fn dot<T: Scalar>(x: &[T], y: &[T]) -> T {
    const L: usize = 8;
    let mut acc = [T::default(); L];
    let (cx, cy) = (x.chunks_exact(L), y.chunks_exact(L));
    let mut tail = T::default();
    for (a, b) in cx.remainder().iter().zip(cy.remainder()) {
        tail = tail + a.conj() * *b;
    }
    for (a, b) in cx.zip(cy) {
        for i in 0..L {
            acc[i] = acc[i] + a[i].conj() * b[i];
        }
    }
    acc.iter().fold(tail, |s, a| s + *a)
}
pub(crate) fn norm2<T: Scalar>(x: &[T]) -> f64 {
    dot(x, x).re()
}

/// (x, y) <- (c x - s conj(f) y, s x + c conj(f) y), |f| = 1
#[inline]
fn rotate<T: Scalar>(x: &mut [T], y: &mut [T], c: f64, s: f64, f: T) {
    let (cf, sf) = (f.conj().scale(c), f.conj().scale(s));
    for (a, b) in x.iter_mut().zip(y.iter_mut()) {
        let (p, q) = (*a, *b);
        *a = p.scale(c) - sf * q;
        *b = p.scale(s) + cf * q;
    }
}

/// Orthogonalises the columns (each of length `len`, one after another in `a`); `v` gets the same operations.
/// Returns the squared column norms.
fn jacobi<T: Scalar>(a: &mut [T], len: usize, v: Option<&mut [T]>, vlen: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let n = if len == 0 { 0 } else { a.len() / len };
    let mut v = v;
    let tol = (len.max(4) as f64) * U;
    let mut norms = vec![0.0; n];
    for _ in 0..MAX_SWEEPS {
        for (g, x) in norms.iter_mut().zip(a.chunks_exact(len.max(1))) {
            *g = norm2(x);
        }
        let mut rotated = false;
        for p in 0..n {
            if cancel() {
                return Err(Error::Cancelled);
            }
            // the longest column left comes first
            let mut top = p;
            for q in p + 1..n {
                if norms[q] > norms[top] {
                    top = q;
                }
            }
            if top != p {
                norms.swap(p, top);
                let (l, r) = a.split_at_mut(top * len);
                l[p * len..(p + 1) * len].swap_with_slice(&mut r[..len]);
                if let Some(v) = v.as_deref_mut() {
                    let (l, r) = v.split_at_mut(top * vlen);
                    l[p * vlen..(p + 1) * vlen].swap_with_slice(&mut r[..vlen]);
                }
            }
            let (l, r) = a.split_at_mut((p + 1) * len);
            let x = &mut l[p * len..];
            for (k, y) in r.chunks_exact_mut(len).enumerate() {
                look(k, len, cancel)?;
                let q = p + 1 + k;
                let (al, be) = (norms[p], norms[q]);
                if al < NOTHING || be < NOTHING {
                    continue;
                }
                let g = dot(x, y);
                let ga = g.abs();
                if ga <= tol * al.sqrt() * be.sqrt() {
                    continue;
                }
                rotated = true;
                let z = (be - al) / (2.0 * ga);
                let t = if z.abs() > 1e100 {
                    0.5 / z
                } else {
                    let t = 1.0 / (z.abs() + (1.0 + z * z).sqrt());
                    if z < 0.0 {
                        -t
                    } else {
                        t
                    }
                };
                let c = 1.0 / (1.0 + t * t).sqrt();
                let s = c * t;
                let f = g.scale(1.0 / ga);
                let f = if f.finite() { f } else { T::from_re(1.0) };
                rotate(x, y, c, s, f);
                if let Some(v) = v.as_deref_mut() {
                    let (l, r) = v.split_at_mut(q * vlen);
                    rotate(&mut l[p * vlen..(p + 1) * vlen], &mut r[..vlen], c, s, f);
                }
                let (na, nb) = (al - t * ga, be + t * ga);
                // (recomputed when the update cancelled)
                norms[p] = if na > 0.1 * al { na } else { norm2(x) };
                norms[q] = if nb > 0.1 * be { nb } else { norm2(y) };
            }
        }
        if !rotated {
            return Ok(norms);
        }
    }
    Err(Error::NoConvergence)
}

pub(crate) fn svd<T: Scalar>(a: &[T], rows: usize, cols: usize, vectors: bool, cancel: Cancel) -> Result<Svd<T>, Error> {
    if a.len() != room::<T>(&[rows, cols])? {
        return Err(Error::Shape);
    }
    if let Some(i) = a.iter().position(|x| !x.finite()) {
        return Err(Error::NonFinite(i));
    }
    let k = rows.min(cols);
    let wide = rows < cols;
    let len = rows.max(cols);
    let e = a.iter().filter_map(|x| exponent_of(*x)).max().unwrap_or(0);
    // k columns of length len: A's, or A*'s when A is wide
    let mut w = Vec::with_capacity(rows * cols);
    for j in 0..k {
        for i in 0..len {
            let x = if wide { a[j * cols + i].conj() } else { a[i * cols + j] };
            w.push(x.ldexp(-e));
        }
    }
    let mut v = if vectors { vec![T::default(); k * k] } else { Vec::new() };
    for i in 0..if vectors { k } else { 0 } {
        v[i * k + i] = T::from_re(1.0);
    }
    if k > 0 {
        jacobi(&mut w, len, if vectors { Some(&mut v[..]) } else { None }, k, cancel)?;
    }
    let size = |x: &[T]| Some(norm2(x)).filter(|x| *x >= NOTHING).map_or(0.0, f64::sqrt);
    let mut order: Vec<(f64, usize)> = w.chunks_exact(len.max(1)).map(size).zip(0..).collect();
    order.sort_by(|x, y| y.0.total_cmp(&x.0));
    let s: Vec<f64> = order.iter().map(|x| crate::scalar::ldexp(x.0, e)).collect();
    if s.iter().any(|x| !x.is_finite()) {
        return Err(Error::Range);
    }
    let (mut long, mut short) = (Vec::new(), Vec::new());
    if vectors {
        long = vec![T::default(); len * k];
        short = vec![T::default(); k * k];
        for (j, &(n, c)) in order.iter().enumerate() {
            for i in 0..len {
                let x = w[c * len + i];
                long[i * k + j] = if n > 0.0 { T::div(x, T::from_re(n)) } else { T::default() };
            }
            for i in 0..k {
                short[i * k + j] = v[c * k + i];
            }
        }
    }
    // (A* = L s S* means A = S s L*)
    let (u, v) = if wide { (short, long) } else { (long, short) };
    Ok(Svd { u, s, v, rows, cols })
}

/// A unit vector orthogonal to the n columns (length n + 1 each, one after another in `a`, which is overwritten):
/// the last column of Q in a Householder QR factorisation.
pub(crate) fn orthogonal_to<T: Scalar>(a: &mut [T], n: usize, cancel: Cancel) -> Result<Vec<T>, Error> {
    let len = n + 1;
    let mut beta = vec![0.0; n];
    for k in 0..n {
        if cancel() {
            return Err(Error::Cancelled);
        }
        let (l, r) = a.split_at_mut((k + 1) * len);
        let x = &mut l[k * len + k..];
        let nx = norm2(x).sqrt();
        if nx == 0.0 {
            continue;
        }
        // v = x + phase(x_0) |x| e_0, so nothing cancels
        let a0 = x[0].abs();
        let ph = if a0 == 0.0 { T::from_re(1.0) } else { T::div(x[0], T::from_re(a0)) };
        x[0] = x[0] + ph.scale(nx);
        beta[k] = 1.0 / (nx * (nx + a0));
        if !beta[k].is_finite() {
            beta[k] = 0.0;
            continue;
        }
        for (i, y) in r.chunks_exact_mut(len).enumerate() {
            look(i, len, cancel)?;
            reflect(x, beta[k], &mut y[k..]);
        }
    }
    let mut q = vec![T::default(); len];
    q[n] = T::from_re(1.0);
    for k in (0..n).rev() {
        reflect(&a[k * len + k..(k + 1) * len], beta[k], &mut q[k..]);
    }
    Ok(q)
}

/// y <- (I - beta v v*) y
fn reflect<T: Scalar>(v: &[T], beta: f64, y: &mut [T]) {
    let g = dot(v, y).scale(beta);
    for (a, b) in y.iter_mut().zip(v) {
        *a = *a - g * *b;
    }
}
