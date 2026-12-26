//! w = phi_0(tau A) b_0 + phi_1(tau A) b_1 + ... + phi_p(tau A) b_p by Krylov spaces,
//! A given only by its products with vectors.

use crate::cx::{all_finite, axpy, check_size, norm2, poll, Cancel, Error};
use crate::phi::{phi_pair_watched, Growth, Matrix, INV_FACT};

/// Vectors between this size and its inverse are used as they are.
const SMALLEST: f64 = 1e-150;

/// Limits of a Krylov evaluation.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct KrylovOptions {
    /// the largest dimension of a space, at least 2
    pub max_dim: usize,
    /// the largest number of products with A in one call: the caller's choice, by default none
    pub max_products: u64,
}
impl Default for KrylovOptions {
    fn default() -> Self {
        KrylovOptions { max_dim: 30, max_products: u64::MAX }
    }
}

/// What [`phi_action`] returns.
#[derive(Clone, Debug)]
pub struct KrylovResult {
    pub value: Vec<f64>,
    /// the sum of the substeps' residual-based estimates and rounding allowances (2-norm); at most `tol`, except where
    /// the rounding allowances alone exceed half of it
    pub error_estimate: f64,
    /// products with A
    pub products: u64,
    /// substeps of [0, tau]
    pub substeps: u64,
}

/// sum_{k=0}^p phi_k(tau A) b_k. An empty slice stands for a zero b_k; at most 5 vectors.
///
/// `tol` is the absolute 2-norm tolerance for the sum of the error estimates.
#[allow(clippy::too_many_arguments)]
pub fn phi_action(mv: &mut dyn FnMut(&[f64], &mut [f64]), n: usize, tau: f64, b: &[&[f64]], tol: f64, opt: &KrylovOptions, cancel: Cancel) -> Result<KrylovResult, Error> {
    if n == 0 || b.is_empty() || b.len() > 5 || b.iter().any(|v| !v.is_empty() && v.len() != n) {
        return Err(Error::BadInput("1 to 5 vectors of length n (or empty) are needed"));
    }
    if !tau.is_finite() || !(tol > 0.0 && tol.is_finite()) || opt.max_dim < 2 {
        return Err(Error::BadInput("tau is finite, tol positive and finite, max_dim at least 2"));
    }
    if b.iter().any(|v| !all_finite(v)) {
        return Err(Error::BadInput("a vector entry is not finite"));
    }
    let p = b.len() - 1;
    let len = n.checked_add(p).ok_or(Error::TooLarge)?;
    check_size(&[len])?;
    // y(t) solves w' = tau A w + sum_j b_j t^{j-1}/(j-1)!, w(0) = b_0; w(1) is the answer. The polynomial is carried
    // by p more unknowns s_j = eta t^{j-1}/(j-1)!, s_1' = 0, s_j' = s_{j-1}.
    let big = b[1..].iter().fold(0.0f64, |m, v| m.max(norm2(v)));
    if !big.is_finite() {
        return Err(Error::Overflow);
    }
    // far from 1 the vectors are scaled by a power of two first
    let size = big.max(norm2(b[0]));
    if size > 0.0 && !(SMALLEST..=1.0 / SMALLEST).contains(&size) && size.is_finite() {
        // two factors: 1/size alone may overflow
        let half = 0.5f64.powi((size.log2() / 2.0).round() as i32);
        let up: Vec<Vec<f64>> = b.iter().map(|v| v.iter().map(|x| x * half * half).collect()).collect();
        let refs: Vec<&[f64]> = up.iter().map(|v| v.as_slice()).collect();
        let tol = (tol * half * half).clamp(f64::MIN_POSITIVE, f64::MAX);
        let mut r = phi_action(mv, n, tau, &refs, tol, opt, cancel)?;
        r.value.iter_mut().for_each(|x| *x = *x / half / half);
        r.error_estimate = r.error_estimate / half / half;
        return if all_finite(&r.value) { Ok(r) } else { Err(Error::Overflow) };
    }
    // the b_j/eta are at most 1, and 1/eta is finite also where they are 0 or subnormal beside b_0. The s_j must not
    // be larger than b_0 needs: they would hide a tiny w
    let eta = big.max(size * SMALLEST);
    let mut w = if b[0].is_empty() { vec![0.0; n] } else { b[0].to_vec() };
    let mut out = KrylovResult { value: Vec::new(), error_estimate: 0.0, products: 0, substeps: 0 };
    if big == 0.0 && w.iter().all(|&v| v == 0.0) {
        out.value = w;
        return Ok(out);
    }
    let op = |mv: &mut dyn FnMut(&[f64], &mut [f64]), x: &[f64], y: &mut [f64]| {
        let (xw, xs) = x.split_at(n);
        let (yw, ys) = y.split_at_mut(n);
        mv(xw, yw);
        yw.iter_mut().for_each(|v| *v *= tau);
        for j in 1..=p {
            if !b[j].is_empty() {
                axpy(xs[j - 1] / eta, b[j], yw);
            }
            ys[j - 1] = if j == 1 { 0.0 } else { xs[j - 2] };
        }
    };
    let mmax = opt.max_dim.min(len);
    let (mut t, mut guess) = (0.0f64, 1.0f64);
    let mut v: Vec<Vec<f64>> = Vec::with_capacity(mmax + 1);
    while t < 1.0 {
        let mut start = w.clone();
        for j in 1..=p {
            start.push(eta * t.powi(j as i32 - 1) * INV_FACT[j - 1]);
        }
        let beta = norm2(&start);
        if !beta.is_finite() {
            return Err(Error::Overflow);
        }
        if beta == 0.0 {
            break; // only without b_1.. : the solution is 0
        }
        start.iter_mut().for_each(|x| *x /= beta);
        v.clear();
        v.push(start);
        let left = 1.0 - t;
        // the Hessenberg matrix, column-major, (mmax + 1) rows
        let ld = mmax + 1;
        let mut h = vec![0.0f64; check_size(&[ld, mmax])?];
        let mut hmax = 0.0f64;
        let mut m = 0;
        let mut dt = guess.min(left);
        let step = loop {
            poll(cancel)?;
            if out.products >= opt.max_products {
                return Err(Error::Krylov);
            }
            let mut z = vec![0.0; len];
            op(mv, &v[m], &mut z);
            out.products += 1;
            let size = norm2(&z);
            if !size.is_finite() {
                return Err(Error::NonFinite { t });
            }
            hmax = hmax.max(size);
            // Gram-Schmidt, twice
            for _ in 0..2 {
                for (i, q) in v.iter().enumerate() {
                    let c: f64 = q.iter().zip(&z).map(|(a, b)| a * b).sum();
                    h[i + m * ld] += c;
                    axpy(-c, q, &mut z);
                }
            }
            let next = norm2(&z);
            m += 1;
            // the space is invariant to rounding: the projected exponential is exact
            let closed = next <= 4.0 * f64::EPSILON * hmax || m == len;
            if !closed {
                h[m + (m - 1) * ld] = next;
                z.iter_mut().for_each(|x| *x /= next);
                v.push(z);
                if m < mmax && m % 8 != 0 {
                    continue;
                }
            }
            if closed {
                dt = left;
            }
            let hm = Matrix::from_fn(m, |i, j| if i <= j + 1 { h[i + j * ld] } else { 0.0 })?;
            let mut tries = 0;
            let found = loop {
                let mut growth = Growth { any: 1.0, twice: 1.0 };
                let f = match phi_pair_watched(&hm.scaled(dt), 1, cancel, Some(&mut growth)) {
                    Ok(f) => f,
                    // e^{dt H} overflows: a shorter substep, unless none is left
                    Err(Error::Overflow) if dt > 1e-10 * left && tries < 60 => {
                        tries += 1;
                        dt *= 0.25;
                        continue;
                    }
                    Err(e) => return Err(e),
                };
                // rounding in the products and in H, of relative size 1 + dt |A|, is carried on by e^{s A}; rounding in the
                // squarings behind e^{dt H} suffers it once more, with a small constant (measured: below 1/100)
                let floor = 4.0 * f64::EPSILON * beta * (1.0 + dt * hmax) * growth.twice * (1.0 + growth.any / 64.0);
                if !floor.is_finite() {
                    return Err(Error::Overflow);
                }
                if closed {
                    break Some((f, floor));
                }
                // the residual of y_m(s) = beta V exp(sH) e_1 is -beta next [exp(sH)]_{m1} v_{m+1}
                let c = beta * next;
                let r = |x: &Matrix| (c * x.a[m - 1]).abs();
                let est = growth.any * (dt * r(&f.full[1])).max(dt * (4.0 * r(&f.half[0]) + r(&f.full[0])) / 6.0);
                let goal = (tol * dt - floor).max(floor);
                if est <= goal {
                    break Some((f, est + floor));
                }
                if m < mmax {
                    break None;
                }
                tries += 1;
                if tries > 60 {
                    return Err(Error::Krylov);
                }
                let q = if est.is_finite() { (0.8 * goal / est).powf(1.0 / m as f64) } else { 0.1 };
                dt *= q.clamp(0.1, 0.9);
                if dt < 1e-12 {
                    return Err(Error::Krylov);
                }
            };
            if let Some((f, est)) = found {
                out.error_estimate += est;
                // y = beta V exp(dt H) e_1 plus the first term of the error expansion, along v_{m+1}
                w = vec![0.0; n];
                for (q, &c) in v.iter().take(m).zip(&f.full[0].a[..m]) {
                    axpy(beta * c, &q[..n], &mut w);
                }
                if !closed {
                    let c = beta * next * dt * f.full[1].a[m - 1];
                    axpy(c, &v[m][..n], &mut w);
                }
                break dt;
            }
        };
        if !all_finite(&w) {
            return Err(Error::Overflow);
        }
        out.substeps += 1;
        t = if step >= left { 1.0 } else { t + step };
        guess = 2.0 * step;
    }
    out.value = w;
    Ok(out)
}
