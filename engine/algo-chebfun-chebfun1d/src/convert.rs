//! Between Chebyshev, monomial and Legendre coefficients in the variable t of [-1, 1].

use crate::eval::U;
use crate::{poll, steps, Cancel, Error};

fn check(c: &[f64]) -> Result<(), Error> {
    if c.is_empty() {
        return Err(Error::Empty);
    }
    if c.iter().any(|x| !x.is_finite()) {
        return Err(Error::Overflow);
    }
    Ok(())
}

fn done(a: Vec<f64>, m: Vec<f64>) -> Result<(Vec<f64>, Vec<f64>), Error> {
    let g = 2.0 * (a.len() as f64 + 1.0) * U;
    let g = g / (1.0 - g) * (1.0 + 1e-6);
    // halving can underflow: at most n steps, n entries each, and multiplying by t doesn't increase the sum of |errors|
    let tiny = 4.0 * (a.len() as f64).powi(2) * f64::from_bits(1);
    let e: Vec<f64> = m.iter().map(|x| x * g + tiny).collect();
    if a.iter().chain(&e).any(|x| !x.is_finite()) {
        return Err(Error::Overflow);
    }
    Ok((a, e))
}

/// Monomial coefficients of sum c_k T_k(t), with a bound for the error of each (SPEC.md 4.4).
pub fn cheb_to_monomial(c: &[f64], cancel: Cancel) -> Result<(Vec<f64>, Vec<f64>), Error> {
    check(c)?;
    let run = |c: &dyn Fn(usize) -> f64, n: usize, sign: f64| -> Result<Vec<f64>, Error> {
        // Clenshaw with polynomials: b <- c_k + 2 t b1 - b2
        let (mut b1, mut b2) = (vec![0.0f64; n + 1], vec![0.0f64; n + 1]);
        for k in (0..n).rev() {
            poll(cancel)?;
            steps(n - k);
            let len = n - k; // degree of the new b is n-1-k
            let f = if k == 0 { 1.0 } else { 2.0 };
            // b2 becomes the new b, in place from the top
            for j in (1..len).rev() {
                b2[j] = f * b1[j - 1] + sign * b2[j];
            }
            b2[0] = c(k) + sign * b2[0];
            std::mem::swap(&mut b1, &mut b2);
            if k % 64 == 0 && !b1[..len].iter().all(|x| x.is_finite()) {
                return Err(Error::Overflow);
            }
        }
        b1.truncate(n);
        Ok(b1)
    };
    let n = c.len();
    done(run(&|k| c[k], n, -1.0)?, run(&|k| c[k].abs(), n, 1.0)?)
}

/// Chebyshev coefficients of sum a_k t^k, with a bound for the error of each.
pub fn monomial_to_cheb(a: &[f64], cancel: Cancel) -> Result<(Vec<f64>, Vec<f64>), Error> {
    check(a)?;
    let run = |a: &dyn Fn(usize) -> f64, n: usize| -> Result<Vec<f64>, Error> {
        // Horner: q <- t q + a_k, with t T_0 = T_1, t T_j = (T_{j-1} + T_{j+1})/2
        let (mut q, mut r) = (vec![0.0f64; n + 1], vec![0.0f64; n + 1]);
        for k in (0..n).rev() {
            poll(cancel)?;
            let len = n - k;
            steps(len);
            for j in 1..len {
                let left = if j == 1 { q[0] } else { 0.5 * q[j - 1] };
                r[j] = left + 0.5 * q[j + 1];
            }
            r[0] = a(k) + 0.5 * q[1];
            std::mem::swap(&mut q, &mut r);
        }
        q.truncate(n);
        Ok(q)
    };
    let n = a.len();
    done(run(&|k| a[k], n)?, run(&|k| a[k].abs(), n)?)
}

/// binom(2i, i)/4^i for i < len, by a product carried in double-double.
fn central(len: usize) -> Vec<f64> {
    let (mut hi, mut lo) = (1.0f64, 0.0f64);
    (0..len)
        .map(|i| {
            if i > 0 {
                // times (2i-1)/(2i)
                let (p, q) = ((2 * i - 1) as f64, (2 * i) as f64);
                let h = hi * p;
                let l = hi.mul_add(p, -h) + lo * p;
                let d = h / q;
                let r = (-d).mul_add(q, h) + l;
                let e = r / q;
                hi = d + e;
                lo = e - (hi - d);
            }
            hi
        })
        .collect()
}

/// Legendre coefficients of sum c_k T_k (Townsend, Webb, Olver 2018, Section 5.1; there with Lambda(i) = sqrt(pi) g_i).
pub fn cheb_to_legendre(c: &[f64], cancel: Cancel) -> Result<Vec<f64>, Error> {
    check(c)?;
    let n = c.len();
    let g = central(n + 1);
    let mut out = Vec::with_capacity(n);
    for j in 0..n {
        poll(cancel)?;
        steps((n - j) / 2);
        let mut s = if j == 0 { c[0] } else { c[j] / (2.0 * g[j]) };
        for k in (j + 2..n).step_by(2) {
            let (d, i) = ((k - j) / 2, (k + j) / 2);
            let w = k as f64 * (g[d - 1] / (k - j) as f64) / (i as f64 * g[i] * (j + k + 1) as f64);
            s -= (j as f64 + 0.5) * w * c[k];
        }
        out.push(s);
    }
    finite(out)
}

/// Chebyshev coefficients of sum l_k P_k (same source, formula (1.2) in the arXiv version).
pub fn legendre_to_cheb(l: &[f64], cancel: Cancel) -> Result<Vec<f64>, Error> {
    check(l)?;
    let n = l.len();
    let g = central(n + 1);
    let mut out = Vec::with_capacity(n);
    for j in 0..n {
        poll(cancel)?;
        steps((n - j) / 2);
        let mut s = 0.0;
        for k in (j..n).step_by(2) {
            s += g[(k - j) / 2] * g[(k + j) / 2] * l[k];
        }
        out.push(if j == 0 { s } else { 2.0 * s });
    }
    finite(out)
}

fn finite(v: Vec<f64>) -> Result<Vec<f64>, Error> {
    if v.iter().all(|x| x.is_finite()) {
        Ok(v)
    } else {
        Err(Error::Overflow)
    }
}
