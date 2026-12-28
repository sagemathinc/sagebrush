//! The cubic smoothing spline with its knots at the data, for a given parameter or by generalized cross-validation.
//!
//! The linear algebra is C. H. Reinsch's (Numer. Math. 10 (1967), equations (7)-(13)); the trace is derived in SPEC.md.
//! `bounded_minimum` is adapted from _minimize_scalar_bounded of SciPy 1.18.1, scipy/optimize/_optimize.py (BSD 3-clause,
//! LICENSE-SCIPY.txt).

use crate::dd::{Dd, Real};
use crate::{cells, finite_input, increasing, BSpline, Beyond, Cancel, Error, Meter};

/// Where the largest gap is more than this many times the smallest, the spline is computed a second time, with `Dd`.
const SPREAD: f64 = 1e4;
/// Up to here its coefficients were seen to be right to the last bit or nearly so.
const SPREAD_SHARP: f64 = 1e16;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Lambda {
    /// This parameter, >= 0.
    Value(f64),
    /// The parameter with the smallest score over all scales.
    Gcv,
    /// The one SciPy looks for: a local minimum in [0, n], to about 1e-5 absolute.
    GcvBounded,
}

#[derive(Clone, Debug)]
pub struct Smoothed {
    pub spline: BSpline,
    /// The parameter used for each component.
    pub lambda: Vec<f64>,
    /// The cross-validation score there. NaN for `Lambda::Value` where rounding errors decide it: gaps between the sites that span
    /// more than 9 decades (unless lambda is small), sometimes from 8 on, or fewer with very different weights.
    /// `Gcv` and `GcvBounded` are an error, `Singular`, when they meet such a score; `Gcv` always does beyond 9 decades.
    /// It says nothing about the spline, which is right or refused (SPEC.md, section 5).
    pub score: Vec<f64>,
}

/// The data in units in which the mean gap between the sites is between 1 and 2.
struct Problem {
    h: Vec<f64>,
    /// 1/w
    v: Vec<f64>,
    unit: f64,
    /// Bands 0..2 of K = Q^T W^{-1} Q, one row per unknown.
    k: Vec<[f64; 3]>,
    /// sqrt(w)
    root: Vec<f64>,
    /// The largest quotient of a diagonal entry of K and that of R.
    large: f64,
}

struct Solved {
    values: Vec<f64>,
    slope: Vec<f64>,
    /// Second derivatives, with a 0 at both ends.
    second: Vec<f64>,
    /// NaN if it isn't known; then the site where rounding errors do most.
    score: f64,
    unknown: Option<usize>,
}

/// What `Problem::states` finds: the rows kept for the noise of every gap, the factor at the last site, and f, f', f''.
struct States<T> {
    kept: Vec<[[T; 5]; 2]>,
    last: [[T; 3]; 2],
    values: Vec<T>,
    slope: Vec<T>,
    second: Vec<T>,
}

/// e = T^{-1} (v - U (f, f')): the rows for e_1 and e_2
fn noise<T: Real>([a, b]: &[[T; 5]; 2]) -> ([T; 3], [T; 3]) {
    let e2 = [-b[2] / b[1], -b[3] / b[1], b[4] / b[1]];
    ([(-a[2] - a[1] * e2[0]) / a[0], (-a[3] - a[1] * e2[1]) / a[0], (a[4] - a[1] * e2[2]) / a[0]], e2)
}

impl Solved {
    fn known_score(&self) -> Result<f64, Error> {
        self.unknown.map_or(Ok(self.score), |i| Err(Error::Singular(i)))
    }
}

/// `qr::givens` for both kinds of numbers.
fn givens<T: Real>(piv: T, d: T) -> (T, T, T) {
    let (a, one) = (piv.abs(), T::from(1.0));
    let r = if a >= d { a * (one + (d / piv) * (d / piv)).sqrt() } else { d * (one + (piv / d) * (piv / d)).sqrt() };
    (d / r, piv / r, r)
}

/// Rotates entry (row, col) into (col, col), which becomes positive.
fn turn<T: Real>(a: &mut [[T; 5]; 4], col: usize, row: usize) {
    let zero = T::from(0.0);
    if a[row][col] == zero {
        return;
    }
    if a[col][col] < zero {
        a[col].iter_mut().for_each(|v| *v = -*v);
    }
    let (c, s, d) = givens(a[row][col], a[col][col]);
    for j in col..5 {
        let (new, old) = (a[row][j], a[col][j]);
        a[row][j] = c * new - s * old;
        a[col][j] = c * old + s * new;
    }
    a[row][col] = zero;
    a[col][col] = d;
}

impl Problem {
    fn new(x: &[f64], w: Option<&[f64]>, meter: &mut Meter) -> Result<Problem, Error> {
        let n = x.len();
        if n < 5 {
            return Err(Error::TooFew);
        }
        if w.is_some_and(|w| w.len() != n) {
            return Err(Error::Length);
        }
        increasing(x, true)?;
        let v = match w {
            Some(w) => {
                finite_input(w)?;
                if let Some(i) = w.iter().position(|&w| w <= 0.0) {
                    return Err(Error::Weight(i));
                }
                w.iter().map(|w| 1.0 / w).collect()
            }
            None => vec![1.0; n],
        };
        let mean = (x[n - 1] - x[0]) / (n - 1) as f64;
        if !mean.is_normal() {
            return Err(Error::Overflow);
        }
        let unit = f64::from_bits(mean.to_bits() & (0x7ff << 52));
        let h: Vec<f64> = x.windows(2).map(|p| (p[1] - p[0]) / unit).collect();
        // column j of Q: 1/h_j, -1/h_j - 1/h_{j+1}, 1/h_{j+1} in the rows j, j+1, j+2
        let q = |j: usize| [1.0 / h[j], -1.0 / h[j] - 1.0 / h[j + 1], 1.0 / h[j + 1]];
        let mut k = Vec::with_capacity(n - 2);
        for j in 0..n - 2 {
            meter.tick(16)?;
            let mut row = [0.0; 3];
            for (d, r) in row.iter_mut().enumerate().take(n - 2 - j) {
                let (a, b) = (q(j), q(j + d));
                *r = (d..3).map(|i| a[i] * b[i - d] * v[j + i]).sum();
            }
            k.push(row);
        }
        if !k.iter().flatten().chain(&v).all(|v| v.is_finite()) {
            return Err(Error::Overflow);
        }
        let root = v.iter().map(|v| 1.0 / v.sqrt()).collect();
        let large = k.iter().zip(h.windows(2)).map(|(k, h)| k[0] / ((h[0] + h[1]) / 3.0)).fold(0.0, f64::max);
        Ok(Problem { h, v, unit, k, root, large })
    }

    /// The largest gap divided by the smallest.
    fn spread(&self) -> f64 {
        let (low, high) = self.h.iter().fold((f64::INFINITY, 0.0), |(a, b): (f64, f64), &h| (a.min(h), b.max(h)));
        high / low
    }

    /// The site at the left end of the smallest gap.
    fn shortest(&self) -> usize {
        (0..self.h.len()).fold(0, |a, b| if self.h[b] < self.h[a] { b } else { a })
    }

    /// The B-spline coefficients and the values at the sites, computed with `Dd` from the sites and weights as given.
    fn sharp(&self, x: &[f64], w: Option<&[f64]>, y: &[f64], lambda: f64, meter: &mut Meter) -> Result<(Vec<f64>, Vec<f64>), Error> {
        let unit = Dd::from(self.unit);
        let h: Vec<Dd> = x.windows(2).map(|p| (Dd::from(p[1]) - Dd::from(p[0])) / unit).collect();
        let root: Vec<Dd> = (0..x.len()).map(|i| Dd::from(w.map_or(1.0, |w| w[i])).sqrt()).collect();
        let States { values, slope, second, .. } = Self::states(&h, &root, y, lambda, meter)?;
        let short = |v: Vec<Dd>| -> Vec<f64> { v.into_iter().map(|v| v.0).collect() };
        let (c, f) = (short(coefficients(&h, &values, &slope, &second, meter)?), short(values));
        crate::finite_result(&c).and(crate::finite_result(&f))?;
        Ok((c, f))
    }

    /// The parameter in the units used here.
    fn inner(&self, lambda: f64) -> f64 {
        lambda / self.unit / self.unit / self.unit
    }

    fn outer(&self, lambda: f64) -> f64 {
        lambda * self.unit * self.unit * self.unit
    }

    /// The spline for one component and its score. `lambda` in the units used here.
    fn solve(&self, y: &[f64], lambda: f64, meter: &mut Meter) -> Result<Solved, Error> {
        // the condition number of the band system is at most of the order of lambda * large
        if lambda * self.large > 1e3 {
            self.solve_orthogonal(y, lambda, meter)
        } else {
            self.solve_band(y, lambda, meter)
        }
    }

    /// The state (f, f') at every site and f'' to its right, by orthogonal transformations of the state at one site after the other;
    /// SPEC.md derives it. `h` are the gaps, `root` the square roots of the weights.
    fn states<T: Real>(h: &[T], root: &[T], y: &[f64], lambda: f64, meter: &mut Meter) -> Result<States<T>, Error> {
        let n = y.len();
        let (zero, one, half, lambda, three) = (T::from(0.0), T::from(1.0), T::from(0.5), T::from(lambda), T::from(3.0).sqrt());
        // R (f_i, f'_i) = z: all that the data up to i and the penalty between them say about the state at i
        let mut r = [[root[0], zero, root[0] * T::from(y[0])], [zero; 3]];
        let mut kept = Vec::with_capacity(n - 1);
        let gap = |i: usize| {
            let g = (h[i] / lambda).sqrt();
            // f_i = f - h f' + p e_1 + q e_2, f'_i = f' - g e_1 with (f, f') the state at i+1
            (h[i], g, g * h[i] * half, g * h[i] * half / three)
        };
        for i in 0..n - 1 {
            meter.tick(64)?;
            let (h, g, p, q) = gap(i);
            let mut a = [[zero; 5]; 4];
            a[0][0] = one;
            a[1][1] = one;
            for (a, r) in a[2..].iter_mut().zip(&r) {
                *a = [r[0] * p - r[1] * g, r[0] * q, r[0], r[1] - r[0] * h, r[2]];
            }
            for col in 0..3 {
                for row in col + 1..4 {
                    turn(&mut a, col, row);
                }
            }
            kept.push([a[0], a[1]]);
            let w = root[i + 1];
            let mut b = [[zero; 5]; 4];
            b[0][..3].copy_from_slice(&a[2][2..]);
            b[1][..3].copy_from_slice(&a[3][2..]);
            b[2][..3].copy_from_slice(&[w, zero, w * T::from(y[i + 1])]);
            turn(&mut b, 0, 2);
            turn(&mut b, 1, 2);
            r = [[b[0][0], b[0][1], b[0][2]], [b[1][0], b[1][1], b[1][2]]];
        }
        if r[0][0] == zero || r[1][1] == zero {
            return Err(Error::Singular(n - 1));
        }
        let (mut values, mut slope, mut second) = (vec![zero; n], vec![zero; n], vec![zero; n]);
        let mut d = r[1][2] / r[1][1];
        let mut f = (r[0][2] - r[0][1] * d) / r[0][0];
        (values[n - 1], slope[n - 1]) = (f, d);
        for i in (0..n - 1).rev() {
            meter.tick(16)?;
            let (h, g, p, q) = gap(i);
            let (e1, e2) = noise(&kept[i]);
            let (x1, x2) = (e1[0] * f + e1[1] * d + e1[2], e2[0] * f + e2[1] * d + e2[2]);
            second[i] = (x1 - three * x2) / (lambda * h).sqrt();
            (f, d) = (f - h * d + p * x1 + q * x2, d - g * x1);
            (values[i], slope[i]) = (f, d);
        }
        second[0] = zero;
        Ok(States { kept, last: r, values, slope, second })
    }

    /// `states`, the score and what is known about it.
    fn solve_orthogonal(&self, y: &[f64], lambda: f64, meter: &mut Meter) -> Result<Solved, Error> {
        let (h, n) = (&self.h, y.len());
        let States { kept, last: r, values, slope, second } = Self::states(h, &self.root, y, lambda, meter)?;
        let gap = |i: usize| {
            let g = (h[i] / lambda).sqrt();
            (h[i], g, g * h[i] * 0.5, g * h[i] * 0.5 / 3f64.sqrt())
        };
        // the covariance of (f, f') for data with variances 1/w: entries (f, f), (f, f'), (f', f')
        let (u, v) = (1.0 / r[0][0], 1.0 / r[1][1]);
        let m = -u * r[0][1] * v;
        let mut c = [u * u + m * m, m * v, v * v];
        let mut trace = 1.0 - self.root[n - 1] * self.root[n - 1] * c[0];
        // An estimate for the rounding errors of c, a matrix like it, and of the trace: in all, and at the site with the largest.
        const U: f64 = 0.5 * f64::EPSILON;
        let mut err = c.map(|v: f64| v.abs() * U);
        let mut unsure = self.root[n - 1] * self.root[n - 1] * err[0];
        let mut worst = (n - 1, unsure);
        for i in (0..n - 1).rev() {
            meter.tick(48)?;
            let (h, g, p, q) = gap(i);
            let [a, b] = &kept[i];
            let (e1, e2) = noise(&kept[i]);
            // state i = J state + L (unit noise)
            let j = [[1.0 + p * e1[0] + q * e2[0], -h + p * e1[1] + q * e2[1]], [-g * e1[0], 1.0 - g * e1[1]]];
            let (s, t, o) = (1.0 / a[0], 1.0 / b[1], -a[1] / a[0] / b[1]);
            let l = [[p * s, p * o + q * t], [-g * s, -g * o]];
            let carry = |c: &[f64; 3], x: usize, y: usize| {
                let (m, k) = (&j[x], &j[y]);
                m[0] * (c[0] * k[0] + c[1] * k[1]) + m[1] * (c[1] * k[0] + c[2] * k[1])
            };
            // The entries of J are differences too: `terms` are the sizes of what is added up there. h^2 times the variance of a slope
            // over a gap that is far smaller than h can leave nothing of 1 - w C.
            let terms = [[1.0 + (p * e1[0]).abs() + (q * e2[0]).abs(), h + (p * e1[1]).abs() + (q * e2[1]).abs()], [(g * e1[0]).abs(), 1.0 + (g * e1[1]).abs()]];
            let new = |x: usize| {
                let (a, b) = (j[x][0].abs(), j[x][1].abs());
                let shift = U * (terms[x][0] * c[0].sqrt() + terms[x][1] * c[2].sqrt());
                shift * (2.0 * carry(&c, x, x).abs().sqrt() + shift) + U * (a * a * c[0] + 2.0 * a * b * c[1].abs() + b * b * c[2])
            };
            err = [carry(&err, 0, 0) + 2.0 * new(0), carry(&err, 0, 1), carry(&err, 1, 1) + 2.0 * new(1)];
            let part = |x: usize, y: usize| carry(&c, x, y) + l[x][0] * l[y][0] + l[x][1] * l[y][1];
            c = [part(0, 0), part(0, 1), part(1, 1)];
            let here = self.root[i] * self.root[i] * err[0];
            unsure += here;
            if here.is_nan() || here > worst.1 {
                worst = (i, here);
            }
            trace += 1.0 - self.root[i] * self.root[i] * c[0];
        }
        let part = trace / n as f64;
        // The estimate misses some cases where the gaps span more than 9 decades.
        let (low, high) = h.iter().fold((f64::INFINITY, 0.0), |(a, b): (f64, f64), &h| (a.min(h), b.max(h)));
        let unknown = if unsure <= 1e-7 * trace && high <= 1e9 * low { None } else { Some(worst.0) };
        let score = y.iter().zip(&values).map(|(y, f)| (y - f) * (y - f)).sum::<f64>() / n as f64 / part / part;
        let score = if unknown.is_none() { score } else { f64::NAN };
        if !((score.is_finite() || unknown.is_some()) && values.iter().chain(&slope).chain(&second).all(|v| v.is_finite())) {
            return Err(Error::Overflow);
        }
        Ok(Solved { values, slope, second, score, unknown })
    }

    /// Reinsch's band system for the second derivatives, for small lambda.
    fn solve_band(&self, y: &[f64], lambda: f64, meter: &mut Meter) -> Result<Solved, Error> {
        let (h, n) = (&self.h, y.len());
        let m = n - 2;
        // A = alpha R + beta K with beta/alpha = lambda, so that neither part overflows
        let (alpha, beta) = if lambda <= 1.0 { (1.0, lambda) } else { (1.0 / lambda, 1.0) };
        // A = L D L^T, L unit lower with two bands; row j of `l` holds L[j+1][j], L[j+2][j]
        let mut d = vec![0.0; m];
        let mut l = vec![[0.0; 2]; m];
        let mut z = vec![0.0; m];
        for j in 0..m {
            meter.tick(16)?;
            let k = &self.k[j];
            let mut a = [alpha * (h[j] + h[j + 1]) / 3.0 + beta * k[0], beta * k[1], beta * k[2]];
            if j + 1 < m {
                a[1] += alpha * h[j + 1] / 6.0;
            }
            z[j] = (y[j + 2] - y[j + 1]) / h[j + 1] - (y[j + 1] - y[j]) / h[j];
            if j >= 1 {
                let e = l[j - 1];
                a[0] -= e[0] * e[0] * d[j - 1];
                a[1] -= e[0] * e[1] * d[j - 1];
                z[j] -= e[0] * z[j - 1];
            }
            if j >= 2 {
                let e = l[j - 2];
                a[0] -= e[1] * e[1] * d[j - 2];
                z[j] -= e[1] * z[j - 2];
            }
            if a[0].is_nan() || a[0] <= 0.0 {
                return Err(Error::Singular(j));
            }
            d[j] = a[0];
            l[j] = [a[1] / a[0], a[2] / a[0]];
        }
        let mut g = vec![0.0; n];
        for j in (0..m).rev() {
            meter.tick(4)?;
            let mut s = z[j] / d[j];
            if j + 1 < m {
                s -= l[j][0] * g[j + 2];
            }
            if j + 2 < m {
                s -= l[j][1] * g[j + 3];
            }
            g[j + 1] = s;
        }
        // y - f = beta W^{-1} Q g; the trace of I - S is beta trace(K A^{-1})
        let mut values = Vec::with_capacity(n);
        let mut rss = 0.0;
        for i in 0..n {
            meter.tick(4)?;
            let mut r = 0.0;
            if i > 0 {
                r += (g[i - 1] - g[i]) / h[i - 1];
            }
            if i + 1 < n {
                r += (g[i + 1] - g[i]) / h[i];
            }
            r *= self.v[i];
            rss += r * r;
            values.push(y[i] - beta * r);
        }
        let mut trace = 0.0;
        // rows j+1 and j+2 of the inverse: [diagonal, next, next but one]
        let (mut one, mut two) = ([0.0; 3], [0.0; 3]);
        for j in (0..m).rev() {
            meter.tick(12)?;
            let [a, b] = l[j];
            let b1 = -a * one[0] - b * one[1];
            let b2 = -a * one[1] - b * two[0];
            let b0 = 1.0 / d[j] - a * b1 - b * b2;
            let k = &self.k[j];
            trace += k[0] * b0 + 2.0 * (k[1] * b1 + k[2] * b2);
            two = one;
            one = [b0, b1, b2];
        }
        for v in &mut g {
            *v *= alpha;
        }
        let part = trace / n as f64;
        let score = rss / n as f64 / part / part;
        if !(score.is_finite() && values.iter().chain(&g).all(|v| v.is_finite())) {
            return Err(Error::Overflow);
        }
        let slope = (0..n)
            .map(|i| {
                let j = i.min(n - 2);
                let rise = (values[j + 1] - values[j]) / h[j];
                if i == j {
                    rise - h[j] * (2.0 * g[j] + g[j + 1]) / 6.0
                } else {
                    rise + h[j] * (g[j] + 2.0 * g[j + 1]) / 6.0
                }
            })
            .collect();
        Ok(Solved { values, slope, second: g, score, unknown: None })
    }

    /// The smallest score: a scan over the scales of lambda, then golden sections around the best.
    fn best(&self, y: &[f64], meter: &mut Meter) -> Result<f64, Error> {
        let n = y.len();
        let small = self.k.iter().zip(self.h.windows(2)).map(|(k, h)| k[0] / ((h[0] + h[1]) / 3.0)).fold(f64::INFINITY, f64::min);
        let large = self.large;
        // eigenvalues of (K, R) lie below 9 * large; the smallest is about small * (3/n)^4 for equal gaps
        // far enough out that the score is within about 1e-10 of its limits at 0 and at infinity
        let from = (1e-11 / large).max(1e-250).ln();
        let to = (1e10 * (n as f64).powi(4) / small).min(1e250).ln().max(from + 1.0);
        let steps = (((to - from) / 0.6).ceil() as usize).clamp(8, 400);
        let width = (to - from) / steps as f64;
        let mut score = |e: f64| match self.solve(y, e.exp(), meter) {
            Ok(s) => s.known_score(),
            Err(Error::Singular(_) | Error::Overflow) => Ok(f64::INFINITY),
            Err(e) => Err(e),
        };
        let grid = (0..=steps).map(|i| score(from + width * i as f64)).collect::<Result<Vec<f64>, Error>>()?;
        // the lowest places of the grid that are lower than their neighbours: the lowest of all need not lie in the deepest valley
        let next = |i: usize, up: bool| if up { grid.get(i + 1) } else { i.checked_sub(1).and_then(|i| grid.get(i)) }.copied().unwrap_or(f64::INFINITY);
        let mut valleys: Vec<usize> = (0..=steps).filter(|&i| grid[i] < next(i, false) && grid[i] <= next(i, true)).collect();
        valleys.sort_by(|&i, &j| grid[i].total_cmp(&grid[j]));
        let (mut best, mut found) = (f64::INFINITY, 0.0);
        for at in valleys.into_iter().take(3) {
            let center = from + width * at as f64;
            let (mut a, mut b) = (center - if at > 0 { width } else { 0.0 }, center + if at < steps { width } else { 0.0 });
            let g = 0.5 * (5f64.sqrt() - 1.0);
            let (mut p, mut q) = (b - g * (b - a), a + g * (b - a));
            let (mut fp, mut fq) = (score(p)?, score(q)?);
            for _ in 0..45 {
                if fp <= fq {
                    (b, q, fq) = (q, p, fp);
                    p = b - g * (b - a);
                    fp = score(p)?;
                } else {
                    (a, p, fp) = (p, q, fq);
                    q = a + g * (b - a);
                    fq = score(q)?;
                }
            }
            for (e, f) in [(center, grid[at]), (q, fq), (p, fp)] {
                if f < best || (f == best && e != center) {
                    (best, found) = (f, e.exp());
                }
            }
        }
        if best == f64::INFINITY {
            return Err(Error::Overflow);
        }
        Ok(found)
    }
}

/// Brent's search without derivatives in [0, end].
fn bounded_minimum(end: f64, mut f: impl FnMut(f64) -> Result<f64, Error>) -> Result<f64, Error> {
    let (eps, golden, xatol) = (2.2e-16f64.sqrt(), 0.5 * (3.0 - 5f64.sqrt()), 1e-5);
    let (mut a, mut b) = (0.0, end);
    let mut best = golden * (b - a);
    let (mut second, mut third) = (best, best);
    let (mut rat, mut e) = (0.0f64, 0.0f64);
    let mut fx = f(best)?;
    let (mut f2, mut f3) = (fx, fx);
    for _ in 1..500 {
        let mid = 0.5 * (a + b);
        let tol1 = eps * best.abs() + xatol / 3.0;
        let tol2 = 2.0 * tol1;
        if (best - mid).abs() <= tol2 - 0.5 * (b - a) {
            break;
        }
        let mut section = true;
        if e.abs() > tol1 {
            let r = (best - second) * (fx - f3);
            let mut q = (best - third) * (fx - f2);
            let mut p = (best - third) * q - (best - second) * r;
            q = 2.0 * (q - r);
            if q > 0.0 {
                p = -p;
            }
            q = q.abs();
            let r = e;
            e = rat;
            if p.abs() < (0.5 * q * r).abs() && p > q * (a - best) && p < q * (b - best) {
                section = false;
                rat = p / q;
                let x = best + rat;
                if x - a < tol2 || b - x < tol2 {
                    rat = if mid >= best { tol1 } else { -tol1 };
                }
            }
        }
        if section {
            e = if best >= mid { a - best } else { b - best };
            rat = golden * e;
        }
        let step = rat.abs().max(tol1);
        let x = if rat >= 0.0 { best + step } else { best - step };
        let fu = f(x)?;
        if fu <= fx {
            if x >= best {
                a = best;
            } else {
                b = best;
            }
            (third, f3) = (second, f2);
            (second, f2) = (best, fx);
            (best, fx) = (x, fu);
        } else {
            if x < best {
                a = x;
            } else {
                b = x;
            }
            if fu <= f2 || second == best {
                (third, f3) = (second, f2);
                (second, f2) = (x, fu);
            } else if fu <= f3 || third == best || third == second {
                (third, f3) = (x, fu);
            }
        }
    }
    Ok(best)
}

/// The B-spline coefficients of the cubic spline with these values and derivatives at its knots.
fn coefficients<T: Real>(h: &[T], f: &[T], slope: &[T], g: &[T], meter: &mut Meter) -> Result<Vec<T>, Error> {
    let n = f.len();
    let gap = |i: usize| if (3..n + 2).contains(&i) { h[i - 3] } else { T::from(0.0) };
    let mut c = Vec::with_capacity(n + 2);
    for i in 0..n + 2 {
        meter.tick(8)?;
        // the polar form of the spline around the knot t[i+2] at the knots before and after it
        let site = i.clamp(1, n) - 1;
        let (back, on) = (-gap(i + 1), gap(i + 2));
        c.push(f[site] + slope[site] * (back + on) / T::from(3.0) + g[site] * back * on / T::from(6.0));
    }
    Ok(c)
}

fn columns(y: &[f64], n: usize, dim: usize) -> Result<Vec<Vec<f64>>, Error> {
    if dim == 0 || y.len() != cells(n, dim)? {
        return Err(Error::Length);
    }
    finite_input(y)?;
    Ok((0..dim).map(|d| y.iter().skip(d).step_by(dim).copied().collect()).collect())
}

/// The natural cubic spline f that minimizes sum_i w_i (y_i - f(x_i))^2 + lambda * integral of f''^2, for every component; y has
/// one row of `dim` numbers per site. The knots are the sites, the ends four times. `Singular(i)` for very uneven sites: rounding the
/// coefficients to doubles moves the value at site i by more than 1e-6 of the largest ordinate, or the largest gap is more than
/// 1e16 times the smallest, which begins at site i, and rounding errors matter.
pub fn make_smoothing_spline(x: &[f64], y: &[f64], dim: usize, w: Option<&[f64]>, lambda: Lambda, cancel: Cancel) -> Result<Smoothed, Error> {
    let n = x.len();
    let mut meter = Meter::new(cancel)?;
    let problem = Problem::new(x, w, &mut meter)?;
    let data = columns(y, n, dim)?;
    let mut t = vec![x[0]; 3];
    t.extend_from_slice(x);
    t.resize(n + 6, x[n - 1]);
    let mut c = crate::zeros(cells(n + 2, dim)?)?;
    let (mut lambdas, mut scores) = (Vec::new(), Vec::new());
    for (j, y) in data.iter().enumerate() {
        // the score is a sum of squares, which can be 0 or infinite for small or large y; its minimum doesn't depend on their unit
        let top = y.iter().fold(0.0, |m: f64, v| m.max(v.abs()));
        let unit = if top == 0.0 || (1e-100..1e100).contains(&top) { 1.0 } else { 2f64.powi(if top < 1.0 { 480 } else { -480 }) };
        let near: Vec<f64> = y.iter().map(|v| v * unit).collect();
        let (inner, shown) = match lambda {
            Lambda::Value(v) if v >= 0.0 && v.is_finite() => (problem.inner(v), v),
            Lambda::Value(_) => return Err(Error::Smoothing),
            Lambda::Gcv => {
                let v = problem.best(&near, &mut meter)?;
                (v, problem.outer(v))
            }
            Lambda::GcvBounded => {
                let v = bounded_minimum(n as f64, |v| problem.solve(&near, problem.inner(v), &mut meter)?.known_score())?;
                (problem.inner(v), v)
            }
        };
        if !shown.is_finite() || (shown == 0.0 && inner > 0.0) {
            return Err(Error::Overflow);
        }
        let s = problem.solve(y, inner, &mut meter)?;
        lambdas.push(shown);
        scores.push(s.score);
        let mut one = coefficients(&problem.h, &s.values, &s.slope, &s.second, &mut meter)?;
        if problem.spread() > SPREAD {
            let top = top * unit;
            one.iter_mut().for_each(|c| *c *= unit);
            // the values that the spline must have at the sites; lambda = 0 interpolates
            let mut f = near;
            if inner > 0.0 {
                // slopes that are off in the last digits of a double are multiplied by the largest gap: once more with twice the digits
                let sharp;
                (sharp, f) = problem.sharp(x, w, &f, inner, &mut meter)?;
                if one.iter().zip(&sharp).any(|(a, b)| (a - b).abs() > 1e-10 * top) {
                    if problem.spread() > SPREAD_SHARP {
                        return Err(Error::Singular(problem.shortest()));
                    }
                    one = sharp;
                }
            }
            let spline = BSpline::computed(&t, one, 3, 1)?;
            let seen = spline.eval(x, 0, Beyond::Raise, meter.raw())?;
            if let Some(i) = seen.iter().zip(&f).position(|(a, b)| (a - b).abs() > 1e-6 * top) {
                return Err(Error::Singular(i));
            }
            one = spline.coefficients().iter().map(|c| c / unit).collect();
            crate::finite_result(&one)?;
        }
        c.iter_mut().skip(j).step_by(dim).zip(one).for_each(|(c, v)| *c = v);
    }
    Ok(Smoothed { spline: BSpline::computed(&t, c, 3, dim)?, lambda: lambdas, score: scores })
}

/// The cross-validation score (1/n) sum (y_i - f(x_i))^2 / (1 - trace(S)/n)^2 of the smoothing spline f = S y for lambda > 0; for
/// lambda = 0 its limit. `Singular(i)` if rounding errors decide the trace, most of all at site i: gaps between the sites that span
/// more than 9 decades (unless lambda is small), sometimes from 8 on, or fewer with very different weights.
pub fn gcv_score(x: &[f64], y: &[f64], w: Option<&[f64]>, lambda: f64, cancel: Cancel) -> Result<f64, Error> {
    if !(lambda >= 0.0 && lambda.is_finite()) {
        return Err(Error::Smoothing);
    }
    let mut meter = Meter::new(cancel)?;
    let problem = Problem::new(x, w, &mut meter)?;
    let data = columns(y, x.len(), 1)?;
    problem.solve(&data[0], problem.inner(lambda), &mut meter)?.known_score()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_steps_of_the_bounded_search() {
        // the points where SciPy 1.18.1's minimize_scalar(method="bounded", xatol=1e-5) evaluates two functions, and its results;
        // SCIPY_SEARCH and SCIPY_RISING of check/make_values.py. The second one has its minimum at the end
        let humps = |v: f64| (v - 2.3) * (v - 2.3) / (1.0 + v) + 0.1 * v * v / (3.0 + v * v);
        let one: &[f64] = &[
            5.347524157501471, 8.652475842498527, 3.3049516849970555, 2.0425724725044163, 1.951951764585781,
            2.338511852234488, 2.7076590202680246, 2.2614710202253896, 2.268989074793787, 2.266659888629852,
            2.2666288672140373, 2.266625500261165, 2.2666221333083425, 2.266625500261165,
        ];
        let two: &[f64] = &[
            5.347524157501471, 8.652475842498527, 3.3049516849970555, 2.644868614665916, 1.7507641251387103,
            1.0820317356196973, 0.7655411577769466, 0.47313045529309894, 0.15135127724839598, 0.2742599863894686,
            0.09354023358021737, 0.05781104366817861, 0.035729189912038786, 0.022081853756139837, 0.013647336155898953,
            0.008434517600240887, 0.0052128185556580674, 0.0032216990445828216, 0.0019911195110752468, 0.0012305795335075752,
            0.0007605399775676717, 0.00047003955593990376, 0.0002905004216277681, 0.00017953913431213573, 0.00011096128731563237,
            6.85778469965034e-05, 4.2383440319128995e-05, 2.619440667737441e-05, 1.6189033641754588e-05, 1.0005373035619826e-05,
            6.183660606134766e-06, 6.183660606134766e-06,
        ];
        for (f, want) in [(&humps as &dyn Fn(f64) -> f64, one), (&|v: f64| v * v * v + v, two)] {
            let mut seen = Vec::new();
            let best = bounded_minimum(14.0, |v| {
                seen.push(v);
                Ok(f(v))
            });
            seen.push(best.unwrap());
            assert!(seen.len() == want.len() && seen.iter().zip(want).all(|(a, b)| (a - b).abs() < 1e-8), "{seen:?}");
        }
    }
}
