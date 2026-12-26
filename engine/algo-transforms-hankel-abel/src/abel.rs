//! Abel transform of samples and its inverses as linear operators (SPEC.md section 6).

use crate::error::{all_finite, poll, Cancel, Error};
use crate::quad::gauss_legendre;
use std::f64::consts::PI;

/// A loop over so many numbers is one step between two cancel checks.
const BLOCK: usize = 1 << 20;

/// The function between 0 and the first sample.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Inner {
    Constant,
    Zero,
}

/// Cells thinner than this part of their radius are integrated by Gauss's rule.
const THIN: f64 = 1.0 / 32.0;

/// `int_a^b (fa + rise (r-a)/(b-a)) r / sqrt(r^2-y^2) dr` for `y <= a < b`. No squares: they underflow for tiny radii.
/// `rule`: Gauss-Legendre with 8 points.
fn segment(y: f64, a: f64, b: f64, fa: f64, rise: f64, rule: &[(f64, f64)]) -> f64 {
    let sa = (a - y).sqrt() * (a + y).sqrt();
    let sb = (b - y).sqrt() * (b + y).sqrt();
    let h = b - a;
    // (sb - sa) / h
    let ds = (b + a) / (sb + sa);
    if h < THIN * a {
        // the closed form below loses a/h digits. With r^2 = y^2 + s^2: int (r-a)/h ds, r - a = (s^2 - sa^2)/(r + a), a
        // positive integrand; its singularities s = +-iy are 8 half lengths of the interval away or more
        let mid: f64 = rule
            .iter()
            .map(|&(x, w)| {
                let u = 0.5 * (1.0 + x); // s = sa + u (sb - sa)
                let s = sa + u * (h * ds);
                0.5 * w * (u * ds * (s + sa) / (y.hypot(s) + a))
            })
            .sum();
        return h * ds * (fa + rise * mid);
    }
    let q = h * (1.0 + ds) / (a + sa);
    // the quotient overflows for y = a below about 1e-308 h
    let ln = if q.is_finite() { q.ln_1p() } else { (h * (1.0 + ds)).ln() - (a + sa).ln() };
    let log = if y == 0.0 { 0.0 } else { y * (y / h * ln) };
    fa * (h * ds) + 0.5 * rise * (sb - a * ds + log)
}

/// `F(y) = 2 int_y^R f(r) r / sqrt(r^2-y^2) dr` for f piecewise linear through `(r_i, f_i)`, R the last sample.
pub fn abel_forward(r: &[f64], f: &[f64], y: &[f64], inner: Inner, cancel: Cancel<'_>) -> Result<Vec<f64>, Error> {
    if r.len() != f.len() || r.len() < 2 {
        return Err(Error::Length);
    }
    for v in [r, f, y] {
        all_finite(v)?;
    }
    if r[0] < 0.0 || r.windows(2).any(|w| w[1] <= w[0]) || r[r.len() - 1] > 1e150 {
        return Err(Error::Domain("radii must be >= 0, increasing and at most 1e150"));
    }
    if y.iter().any(|&v| v < 0.0) {
        return Err(Error::Domain("y must be >= 0"));
    }
    let rule = gauss_legendre(8);
    let mut out = Vec::with_capacity(y.len());
    for &y in y {
        poll(cancel)?;
        let mut s = 0.0;
        if inner == Inner::Constant && y < r[0] {
            s += segment(y, y, r[0], f[0], 0.0, &rule);
        }
        let first = r.partition_point(|&v| v <= y).saturating_sub(1);
        for (i, (r, f)) in r.windows(2).zip(f.windows(2)).skip(first).enumerate() {
            if i % 65536 == 65535 {
                poll(cancel)?;
            }
            let a = r[0].max(y);
            if a < r[1] {
                let at = f[0] + (f[1] - f[0]) * ((a - r[0]) / (r[1] - r[0]));
                s += segment(y, a, r[1], at, f[1] - at, &rule);
            }
        }
        out.push(2.0 * s);
    }
    all_finite(&out)?;
    Ok(out)
}

/// How to invert; SPEC.md section 6.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum AbelMethod {
    /// Rings of constant value.
    OnionPeeling,
    /// Dasch's three-point formula.
    ThreePoint,
    /// `count` Gaussian-like functions of width `sigma` centred at `k sigma`, Tikhonov parameter `q2 >= 0`.
    /// `correct: false` is the published method and the setting for values near the edge. `correct: true` rescales each row so that the
    /// transform of `(1-(r/R)^2)^2`, R = n dr, comes back exactly. That removes the ripple of the method inside, but **near R it can make
    /// values 2 to 7 times too large without a warning**, `noise` included, when `(count - 1) sigma >= n dr` (SPEC.md section 6).
    /// With `q2 = 0` take `count` at most n: beyond, the matrix is singular (`Error::Singular`, but for sigma = 0.5 dr rounding can hide it).
    Basex { sigma: f64, count: usize, q2: f64, correct: bool },
}

/// The matrix D of `f = D F` for samples at `0, dr, 2 dr, ...`.
#[derive(Debug, Clone)]
pub struct AbelInverse {
    n: usize,
    d: Vec<f64>,
    noise: Vec<f64>,
}

impl AbelInverse {
    pub fn new(method: AbelMethod, n: usize, dr: f64, cancel: Cancel<'_>) -> Result<AbelInverse, Error> {
        if !dr.is_finite() {
            return Err(Error::NonFinite);
        }
        if !(1e-150..=1e150).contains(&dr) {
            return Err(Error::Domain("dr must lie in [1e-150, 1e150]"));
        }
        if n < 3 {
            return Err(Error::Length);
        }
        // (n^2 numbers, and in `chord` (2n + 1)^2 as an integer)
        if n.checked_mul(8).and_then(|m| m.checked_mul(n)).is_none() {
            return Err(Error::TooLarge);
        }
        let mut d = match method {
            AbelMethod::OnionPeeling => onion(n, cancel)?,
            AbelMethod::ThreePoint => three_point(n, cancel)?,
            AbelMethod::Basex { sigma, count, q2, correct } => {
                let mut d = basex(n, dr, sigma, count, q2, cancel)?;
                if correct {
                    rescale(&mut d, n, cancel)?;
                }
                d
            }
        };
        for part in d.chunks_mut(BLOCK) {
            poll(cancel)?;
            part.iter_mut().for_each(|v| *v /= dr);
            all_finite(part)?;
        }
        let mut noise = Vec::with_capacity(n);
        for (i, row) in d.chunks_exact(n).enumerate() {
            if i % 256 == 0 {
                poll(cancel)?;
            }

            // scaled: no overflow of the squares for tiny dr
            let top = row.iter().fold(0.0_f64, |m, v| m.max(v.abs()));
            noise.push(if top == 0.0 { 0.0 } else { top * row.iter().map(|v| (v / top) * (v / top)).sum::<f64>().sqrt() });
        }
        Ok(AbelInverse { n, d, noise })
    }

    /// `f_i` from the projections `F_j`.
    pub fn apply(&self, projection: &[f64], cancel: Cancel<'_>) -> Result<Vec<f64>, Error> {
        if projection.len() != self.n {
            return Err(Error::Length);
        }
        all_finite(projection)?;
        let mut out = Vec::with_capacity(self.n);
        for (i, row) in self.d.chunks_exact(self.n).enumerate() {
            if i % 256 == 0 {
                poll(cancel)?;
            }
            out.push(row.iter().zip(projection).map(|(a, b)| a * b).sum());
        }
        all_finite(&out)?;
        Ok(out)
    }

    /// D by rows.
    pub fn matrix(&self) -> &[f64] {
        &self.d
    }

    /// The matrix and the noise, moved out.
    pub fn into_parts(self) -> (Vec<f64>, Vec<f64>) {
        (self.d, self.noise)
    }

    /// Standard deviation of `f_i` for independent errors of standard deviation 1 in the projections.
    pub fn noise(&self) -> &[f64] {
        &self.noise
    }
}

/// `sqrt((2j+1)^2 - 4i^2)`, j >= i: twice the distance along the chord y = i to the radius j + 1/2.
fn chord(i: usize, j: usize) -> f64 {
    let (a, b) = (2 * j + 1 - 2 * i, 2 * j + 1 + 2 * i);
    ((a * b) as f64).sqrt()
}

/// `chord(i, j) - chord(i, j-1)` without cancellation, j > i.
fn chord_step(i: usize, j: usize) -> f64 {
    (8 * j) as f64 / (chord(i, j) + chord(i, j - 1))
}

/// Inverse of the triangular matrix W, dr = 1.
fn onion(n: usize, cancel: Cancel<'_>) -> Result<Vec<f64>, Error> {
    let mut d = vec![0.0; n * n];
    // rows from the last: D_i = (e_i - sum_(l>i) W_il D_l) / W_ii
    for i in (0..n).rev() {
        poll(cancel)?;
        let (head, tail) = d.split_at_mut((i + 1) * n);
        let row = &mut head[i * n..];
        row[i] = 1.0;
        for l in i + 1..n {
            if l % 256 == 0 {
                poll(cancel)?;
            }
            let w = chord_step(i, l);
            let below = &tail[(l - i - 1) * n..(l - i) * n];
            for (x, y) in row[l..].iter_mut().zip(&below[l..]) {
                *x -= w * y;
            }
        }
        let w = chord(i, i);
        row[i..].iter_mut().for_each(|x| *x /= w);
    }
    Ok(d)
}

/// Dasch's three-point operator, dr = 1. With t = y - j on the cell (j-1/2, j+1/2),
/// `F' = (F_(j+1) - F_(j-1))/2 + t (F_(j+1) + F_(j-1) - 2 F_j)`.
/// The integrals i0, i1 agree with `_bs_three_point` in PyAbel 0.9.1, abel/dasch.py (adapted, MIT).
fn three_point(n: usize, cancel: Cancel<'_>) -> Result<Vec<f64>, Error> {
    let mut d = vec![0.0; n * n];
    for i in 0..n {
        poll(cancel)?;
        let row = &mut d[i * n..(i + 1) * n];
        // cell j = n still sees F_(n-1)
        for j in i..=n {
            // i0 = (1/2pi) int dy/sqrt(y^2-i^2), i1 = (1/pi) int (y-j) dy/sqrt(y^2-i^2) over the cell, from y = i for j = i
            let (i0, i1);
            if j == 0 {
                // F even: F' = 2t(F_1 - F_0), the integral over (0, 1/2) is (F_1 - F_0)/pi
                (i0, i1) = (0.0, 0.5 / PI);
            } else {
                let (lo, len) = if j == i {
                    ((2 * j) as f64, chord(i, j))
                } else {
                    ((2 * j - 1) as f64 + chord(i, j - 1), chord_step(i, j))
                };
                let growth = if j == i { 1.0 + len } else { 2.0 + len };
                i0 = (growth / lo).ln_1p() / (2.0 * PI);
                i1 = len / (2.0 * PI) - 2.0 * j as f64 * i0;
            }
            // f_i = -sum_j [ (F_(j+1) - F_(j-1)) i0 + (F_(j+1) + F_(j-1) - 2 F_j) i1 ]
            let before = if j == 0 { 1 } else { j - 1 };
            if j + 1 < n {
                row[j + 1] -= i0 + i1;
            }
            if before < n {
                row[before] += i0 - i1;
            }
            if j < n {
                row[j] += 2.0 * i1;
            }
        }
    }
    Ok(d)
}

/// `rho_k(u) = (u^2/k^2)^(k^2) e^(k^2 - u^2)`, `rho_0 = e^(-u^2)`: `u2 = u^2`.
fn rho(k: f64, u2: f64) -> f64 {
    if k == 0.0 {
        return (-u2).exp();
    }
    if u2 == 0.0 {
        return 0.0;
    }
    let k2 = k * k;
    let w = (u2 - k2) / k2;
    (k2 * (w.ln_1p() - w)).exp()
}

/// `chi_k(v) = int_(-inf)^inf rho_k(sqrt(v^2+s^2)) ds` by the trapezoidal rule with step 1/4: the integrand is entire
/// and its Fourier transform at the first alias, 8 pi, is about e^-79 or less of its size.
fn chi(k: f64, v: f64) -> f64 {
    const H: f64 = 0.25;
    const REACH: f64 = 7.0;
    let top = (k + REACH) * (k + REACH) - v * v;
    if top <= 0.0 {
        return 0.0;
    }
    let low = (k - REACH).max(0.0);
    let from = (low * low - v * v).max(0.0).sqrt() / H;
    let (from, to) = (from as usize, (top.sqrt() / H) as usize + 1);
    let mut s = 0.0;
    for m in from..=to {
        let x = m as f64 * H;
        s += rho(k, v * v + x * x) * if m == 0 { 1.0 } else { 2.0 };
    }
    s * H
}

fn basex(n: usize, dr: f64, sigma: f64, count: usize, q2: f64, cancel: Cancel<'_>) -> Result<Vec<f64>, Error> {
    if !(sigma.is_finite() && q2.is_finite()) {
        return Err(Error::NonFinite);
    }
    if !(sigma >= 0.1 * dr && sigma <= 1e3 * dr) {
        return Err(Error::Domain("sigma must lie in [0.1 dr, 1000 dr]"));
    }
    if q2 < 0.0 {
        return Err(Error::Domain("q2 must be >= 0"));
    }
    if count == 0 {
        return Err(Error::Length);
    }
    if count.checked_mul(count.max(n)).is_none() {
        return Err(Error::TooLarge);
    }
    // in units of dr: X and D dr do not depend on dr, q2 is divided by dr^2
    let sg = sigma / dr;
    let q2 = q2 / dr / dr;
    let m = count;
    let mut x = vec![0.0; m * n];
    let mut phi = vec![0.0; m * n];
    for k in 0..m {
        for j in 0..n {
            if j % 256 == 0 {
                poll(cancel)?;
            }
            let v = j as f64 / sg;
            x[k * n + j] = sg * chi(k as f64, v);
            phi[k * n + j] = rho(k as f64, v * v);
        }
    }
    // G = X X^T + q2 I, Cholesky in the lower triangle
    let mut g = vec![0.0; m * m];
    let mut top = 0.0_f64;
    for a in 0..m {
        for b in 0..=a {
            if b % 256 == 0 {
                poll(cancel)?;
            }
            g[a * m + b] = dot(&x[a * n..(a + 1) * n], &x[b * n..(b + 1) * n]);
        }
        g[a * m + a] += q2;
        top = top.max(g[a * m + a]);
    }
    if !top.is_finite() {
        return Err(Error::NonFinite);
    }
    for a in 0..m {
        for b in 0..=a {
            if b % 256 == 0 {
                poll(cancel)?;
            }
            let s = g[a * m + b] - dot(&g[a * m..a * m + b], &g[b * m..b * m + b]);
            if a == b {
                // a pivot lost in rounding: no digits left
                if !(s > 1e-13 * top) {
                    return Err(Error::Singular);
                }
                g[a * m + a] = s.sqrt();
            } else {
                g[a * m + b] = s / g[b * m + b];
            }
        }
    }
    // L L^T Y = X in place, by rows
    for a in 0..m {
        poll(cancel)?;
        let (done, rest) = x.split_at_mut(a * n);
        let row = &mut rest[..n];
        for b in 0..a {
            if b % 256 == 255 {
                poll(cancel)?;
            }
            axpy(row, -g[a * m + b], &done[b * n..(b + 1) * n]);
        }
        row.iter_mut().for_each(|v| *v /= g[a * m + a]);
    }
    for a in (0..m).rev() {
        poll(cancel)?;
        let (head, tail) = x.split_at_mut((a + 1) * n);
        let row = &mut head[a * n..];
        for b in a + 1..m {
            if b % 256 == 255 {
                poll(cancel)?;
            }
            axpy(row, -g[b * m + a], &tail[(b - a - 1) * n..(b - a) * n]);
        }
        row.iter_mut().for_each(|v| *v /= g[a * m + a]);
    }
    let mut d = vec![0.0; n * n];
    for i in 0..n {
        poll(cancel)?;
        for k in 0..m {
            if k % 256 == 255 {
                poll(cancel)?;
            }
            let c = phi[k * n + i];
            if c != 0.0 {
                axpy(&mut d[i * n..(i + 1) * n], c, &x[k * n..(k + 1) * n]);
            }
        }
    }
    Ok(d)
}

/// Multiplies row i by `f_i / (D F)_i` for `f = (1-(r/n)^2)^2`, `F = (16/15) n (1-(y/n)^2)^(5/2)` (dr = 1), an Abel pair:
/// `2 int_y^n (1-r^2/n^2)^2 r/sqrt(r^2-y^2) dr` with `r^2 = y^2 + s^2` is a polynomial in s. Rows that give less than a
/// tenth or more than ten times the reference stay as they are.
fn rescale(d: &mut [f64], n: usize, cancel: Cancel<'_>) -> Result<(), Error> {
    let nf = n as f64;
    let q = |i: usize| (n - i) as f64 * (n + i) as f64 / (nf * nf);
    let p: Vec<f64> = (0..n).map(|i| 16.0 / 15.0 * nf * q(i) * q(i) * q(i).sqrt()).collect();
    for (i, row) in d.chunks_exact_mut(n).enumerate() {
        if i % 256 == 0 {
            poll(cancel)?;
        }
        let factor = q(i) * q(i) / dot(row, &p);
        if (0.1..=10.0).contains(&factor) {
            row.iter_mut().for_each(|v| *v *= factor);
        }
    }
    Ok(())
}

fn dot(a: &[f64], b: &[f64]) -> f64 {
    let (mut s, n) = ([0.0; 4], a.len().min(b.len()));
    let (a, b) = (&a[..n], &b[..n]);
    let (ca, cb) = (a.chunks_exact(4), b.chunks_exact(4));
    let tail: f64 = ca.remainder().iter().zip(cb.remainder()).map(|(x, y)| x * y).sum();
    for (x, y) in ca.zip(cb) {
        for i in 0..4 {
            s[i] += x[i] * y[i];
        }
    }
    s[0] + s[1] + s[2] + s[3] + tail
}

fn axpy(y: &mut [f64], a: f64, x: &[f64]) {
    for (y, x) in y.iter_mut().zip(x) {
        *y += a * x;
    }
}
