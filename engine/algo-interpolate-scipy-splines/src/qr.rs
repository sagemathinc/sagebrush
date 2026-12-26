//! Triangular factors of band matrices, plain and cyclic, built row by row with Givens rotations, and the search for the
//! smoothing parameter.
//!
//! Adapted from SciPy 1.18.1, scipy/interpolate/src/dfitpack.c (BSD 3-clause, LICENSE-SCIPY.txt; a translation of P. Dierckx's
//! FITPACK): `givens` from fpgivs, `BandQr::add` from the rotation loops of fpcurf, fppara, fpperi and fpclos, `BandQr::solve`
//! from fpback and fpbacp, `jumps` from fpdisc, `find_p` from part 2 of fpcurf with fprati.

use crate::{cells, zeros, Error, Meter, Status};

/// (cos, sin, new diagonal) that rotate `piv` into the diagonal entry `d` >= 0.
pub(crate) fn givens(piv: f64, d: f64) -> (f64, f64, f64) {
    let a = piv.abs();
    let r = if a >= d {
        a * (1.0 + (d / piv) * (d / piv)).sqrt()
    } else {
        d * (1.0 + (piv / d) * (piv / d)).sqrt()
    };
    (d / r, piv / r, r)
}

fn rotate(c: f64, s: f64, new: &mut [f64], old: &mut [f64]) {
    for (h, a) in new.iter_mut().zip(old) {
        let (u, v) = (*h, *a);
        *h = c * u - s * v;
        *a = c * v + s * u;
    }
}

/// The upper triangular factor R of an n-column matrix whose rows have `bw` neighbouring entries, and the rotated right-hand
/// sides. In the cyclic case column n is column 0 again; then the last q = min(bw-1, n) columns of R are full.
#[derive(Clone)]
pub(crate) struct BandQr {
    pub n: usize,
    bw: usize,
    cyclic: bool,
    /// Number of full columns at the end.
    q: usize,
    pub dim: usize,
    /// Row r holds the columns r..r+bw, as far as they are below n-q.
    band: Vec<f64>,
    tail: Vec<f64>,
    pub rhs: Vec<f64>,
    row: Vec<f64>,
    right: Vec<f64>,
    /// The size of the numbers that went into each row of R, if pivots made of rounding errors are to be passed over; else empty.
    sizes: Vec<f64>,
}

impl BandQr {
    pub fn new(n: usize, bw: usize, cyclic: bool, dim: usize) -> Result<BandQr, Error> {
        let q = if cyclic { (bw - 1).min(n) } else { 0 };
        Ok(BandQr {
            n,
            bw,
            cyclic,
            q,
            dim,
            band: zeros(cells(n - q, bw)?)?,
            tail: zeros(cells(n, q)?)?,
            rhs: zeros(cells(n, dim)?)?,
            row: zeros(n)?,
            right: zeros(dim)?,
            sizes: Vec::new(),
        })
    }

    /// From now on an entry that is at most 512 rounding units of the numbers it was computed from counts as 0. When rows with large
    /// weights depend on each other, such entries are left of them; taken as pivots they outweigh rows with small weights.
    pub fn skip_noise(mut self) -> Result<BandQr, Error> {
        self.sizes = zeros(self.n)?;
        Ok(self)
    }

    /// The same factor with room for `bw` neighbours per row.
    pub fn widened(&self, bw: usize) -> Result<BandQr, Error> {
        let mut g = BandQr::new(self.n, bw, self.cyclic, self.dim)?;
        let (old, new) = (self.n - self.q, g.n - g.q);
        for r in 0..self.n {
            let mut put = |c: usize, v: f64| {
                if c < new {
                    g.band[r * g.bw + c - r] = v;
                } else {
                    g.tail[r * g.q + c - new] = v;
                }
            };
            for c in r..(r + self.bw).min(old) {
                put(c, self.band[r * self.bw + c - r]);
            }
            for c in r.max(old)..self.n {
                put(c, self.tail[r * self.q + c - old]);
            }
        }
        g.rhs.copy_from_slice(&self.rhs);
        g.sizes = self.sizes.clone();
        Ok(g)
    }

    pub fn diagonal(&self, r: usize) -> f64 {
        let split = self.n - self.q;
        if r < split {
            self.band[r * self.bw]
        } else {
            self.tail[r * self.q + r - split]
        }
    }

    /// The place of the smallest diagonal entry.
    pub fn smallest(&self) -> usize {
        (0..self.n).fold(0, |a, r| if self.diagonal(r) < self.diagonal(a) { r } else { a })
    }

    /// Makes unknown r of a plain factor 0, where all entries of its column were 0.
    pub fn leave_out(&mut self, r: usize) {
        self.band[r * self.bw] = 1.0;
    }

    /// The rows of a plain band factor: entry (r, r+j) is [r * width + j].
    pub fn plain(&self) -> (&[f64], usize) {
        (&self.band, self.bw)
    }

    /// The same factor with other right-hand sides, `dim` numbers per row.
    pub fn with_rhs(&self, rhs: Vec<f64>, dim: usize) -> Result<BandQr, Error> {
        if rhs.len() != cells(self.n, dim)? {
            return Err(Error::Length);
        }
        Ok(BandQr { dim, rhs, right: zeros(dim)?, row: zeros(self.n)?, band: self.band.clone(), tail: self.tail.clone(), sizes: self.sizes.clone(), ..*self })
    }

    pub fn trace(&self) -> f64 {
        (0..self.n).map(|r| self.diagonal(r)).sum()
    }

    /// Rotates in the row with `values` in the columns start, start+1, ... (cyclic: modulo n) and the right-hand side `rhs`.
    /// `reach`: the number of neighbours that a row of R can have by now, or 0 if no earlier row began further right, when there
    /// is no fill beyond the last value. Returns the sum of squares of what is left of `rhs`.
    pub fn add(&mut self, start: usize, values: &[f64], rhs: &[f64], reach: usize, meter: &mut Meter) -> Result<f64, Error> {
        let (n, bw, q) = (self.n, self.bw, self.q);
        let split = n - q;
        self.right.copy_from_slice(rhs);
        let plain = start < split;
        for (j, &v) in values.iter().enumerate() {
            if plain {
                self.row[start + j] = v;
            } else {
                self.row[(start + j) % n] += v;
            }
        }
        let first = if plain { start } else { 0 };
        // a row that wraps around meets all rows of R
        let reach = if plain { reach } else { bw };
        let mut end = if plain { (start + values.len()).min(split) } else { (start + values.len()).saturating_sub(n).min(split) };
        let mut size = if self.sizes.is_empty() { 0.0 } else { values.iter().fold(0.0, |m: f64, v| m.max(v.abs())) };
        let mut r = first;
        while r < end {
            let piv = self.row[r];
            if piv.abs() > size * (256.0 * f64::EPSILON) {
                end = end.max((r + reach).min(split));
                let a = &mut self.band[r * bw..(r + 1) * bw];
                let (c, s, d) = givens(piv, a[0]);
                a[0] = d;
                if let Some(old) = self.sizes.get_mut(r) {
                    (size, *old) = (length(c * size, s * *old), length(c * *old, s * size));
                }
                rotate(c, s, &mut self.row[r + 1..end.min(r + bw)], &mut a[1..]);
                if q > 0 {
                    rotate(c, s, &mut self.row[split..], &mut self.tail[r * q..(r + 1) * q]);
                }
                rotate(c, s, &mut self.right, &mut self.rhs[r * self.dim..(r + 1) * self.dim]);
            }
            r += 1;
        }
        meter.tick((end - first.min(end) + q + 1) * (bw + q + self.dim))?;
        self.row[first..end].fill(0.0);
        for r in split..n {
            let piv = self.row[r];
            if piv != 0.0 {
                let j = r - split;
                let a = &mut self.tail[r * q + j..(r + 1) * q];
                let (c, s, d) = givens(piv, a[0]);
                a[0] = d;
                rotate(c, s, &mut self.row[r + 1..], &mut a[1..]);
                rotate(c, s, &mut self.right, &mut self.rhs[r * self.dim..(r + 1) * self.dim]);
                self.row[r] = 0.0;
            }
        }
        Ok(self.right.iter().map(|e| e * e).sum())
    }

    /// Solves R c = rhs; c has one row of `dim` numbers per unknown.
    pub fn solve(&self, meter: &mut Meter) -> Result<Vec<f64>, Error> {
        let (n, bw, q, dim) = (self.n, self.bw, self.q, self.dim);
        let split = n - q;
        let mut c = zeros(self.rhs.len())?;
        c.copy_from_slice(&self.rhs);
        for r in (0..n).rev() {
            meter.tick((bw + q) * dim)?;
            let (head, below) = c.split_at_mut((r + 1) * dim);
            let x = &mut head[r * dim..];
            let mut take = |col: usize, a: f64| {
                let from = (col - r - 1) * dim;
                for (v, u) in x.iter_mut().zip(&below[from..from + dim]) {
                    *v -= u * a;
                }
            };
            for col in split.max(r + 1)..n {
                take(col, self.tail[r * q + col - split]);
            }
            for col in r + 1..(r + bw).min(split) {
                take(col, self.band[r * bw + col - r]);
            }
            let d = self.diagonal(r);
            if d == 0.0 {
                return Err(Error::Singular(r));
            }
            for v in x {
                *v /= d;
            }
        }
        crate::finite_result(&c)?;
        Ok(c)
    }
}

/// sqrt(a^2 + b^2); `hypot` takes several times as long and is only needed for the largest and smallest numbers.
fn length(a: f64, b: f64) -> f64 {
    let v = a * a + b * b;
    if (1e-280..1e300).contains(&v) { v.sqrt() } else { a.hypot(b) }
}

/// A power of 2 near 1/size, for size > 0; at most 2^1000 and at least 2^-1000.
pub(crate) fn unit(size: f64) -> f64 {
    2f64.powi(-size.log2().clamp(-1000.0, 1000.0) as i32)
}

/// The jumps of the k-th derivative of the B-splines at the interior knots, scaled: row i belongs to t[k+1+i] and has k+2
/// entries, for the functions i..i+k+1.
pub(crate) fn jumps(t: &[f64], k: usize, meter: &mut Meter) -> Result<Vec<f64>, Error> {
    let n = t.len() - k - 1;
    let rows = n - k - 1;
    // differences of knots in a unit near the length of the interval, so that no product leaves the doubles on the way
    let unit = unit(t[n] - t[k]);
    let factor = (n - k) as f64 / ((t[n] - t[k]) * unit);
    let w = k + 2;
    let mut b = zeros(cells(rows, w)?)?;
    let mut h = vec![0.0; 2 * k + 2];
    for (i, row) in b.chunks_exact_mut(w).enumerate() {
        meter.tick(w * w)?;
        let l = i + k + 1;
        for j in 0..=k {
            h[j] = (t[l] - t[i + j]) * unit;
            h[j + k + 1] = (t[l] - t[l + 1 + j]) * unit;
        }
        for (j, out) in row.iter_mut().enumerate() {
            let mut prod = h[j];
            for v in &h[j + 1..=j + k] {
                prod = prod * v * factor;
            }
            *out = (t[i + j + k + 1] - t[i + j]) * unit / prod;
        }
    }
    crate::finite_result(&b)?;
    Ok(b)
}

/// Searches p with |f(p) - s| below `acc`. `f0` is f(0) - s > 0, `finf` is f(infinity) - s < 0; `f` computes the spline for p and
/// returns its sum of squares.
pub(crate) fn find_p(start: f64, f0: f64, finf: f64, s: f64, acc: f64, maxit: usize, mut f: impl FnMut(f64) -> Result<f64, Error>) -> Result<Status, Error> {
    let (mut p, mut p1, mut f1, mut p3, mut f3) = (start, 0.0, f0, -1.0, finf);
    let (mut low, mut high) = (false, false);
    for step in 1..=maxit {
        if !(p.is_finite() && p > 0.0) {
            return Ok(Status::Impossible);
        }
        let f2 = f(p)? - s;
        if f2.abs() <= acc {
            return Ok(Status::Fitted);
        }
        if step == maxit {
            break;
        }
        let p2 = p;
        if !high {
            if f2 - f3 > acc {
                high = f2 < 0.0;
            } else {
                (p3, f3) = (p2, f2);
                p *= 0.04;
                if p <= p1 {
                    p = p1 * 0.9 + p2 * 0.1;
                }
                continue;
            }
        }
        if !low {
            if f1 - f2 > acc {
                low = f2 > 0.0;
            } else {
                (p1, f1) = (p2, f2);
                p /= 0.04;
                if p3 >= 0.0 && p >= p3 {
                    p = p2 * 0.1 + p3 * 0.9;
                }
                continue;
            }
        }
        if f2 >= f1 || f2 <= f3 {
            return Ok(Status::Impossible);
        }
        p = if p3 > 0.0 {
            let h1 = f1 * (f2 - f3);
            let h2 = f2 * (f3 - f1);
            let h3 = f3 * (f1 - f2);
            -(p1 * p2 * h3 + p2 * p3 * h1 + p3 * p1 * h2) / (p1 * h1 + p2 * h2 + p3 * h3)
        } else {
            (p1 * (f1 - f3) * f2 - p2 * (f2 - f3) * f1) / ((f1 - f2) * f3)
        };
        if f2 < 0.0 {
            (p3, f3) = (p2, f2);
        } else {
            (p1, f1) = (p2, f2);
        }
    }
    Ok(Status::Iterations)
}

/// The number of knots to add next: FITPACK's rule.
pub(crate) fn more_knots(last: usize, gain: f64, excess: f64, acc: f64) -> usize {
    let twice = last.saturating_mul(2);
    let guess = if gain > acc { (last as f64 * excess / gain) as usize } else { twice };
    guess.max(last / 2).max(1).min(twice).max(1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn length_at_all_scales() {
        for unit in [1.0, 2f64.powi(-900), 2f64.powi(900)] {
            assert_eq!(super::length(-3.0 * unit, 4.0 * unit), 5.0 * unit);
            assert_eq!(super::length(4.0 * unit, 3.0 * unit), 5.0 * unit);
        }
        assert_eq!(super::length(0.0, 0.0), 0.0);
    }

    #[test]
    fn the_search_starts_too_low_or_too_high() {
        // f(p) = 1 + 1/(1+p): a rational function, so three good points give p exactly
        let run = |start: f64, s: f64| {
            let mut seen = Vec::new();
            let f = |p: f64| 1.0 + 1.0 / (1.0 + p);
            let status = find_p(start, 2.0 - s, 1.0 - s, s, 1e-7, 20, |p| {
                seen.push(p);
                Ok(f(p))
            });
            (status, seen)
        };
        let near = |a: &[f64], b: &[f64]| assert!(a.len() == b.len() && a.iter().zip(b).all(|(a, b)| (a / b - 1.0).abs() < 1e-6), "{a:?}");
        // s = 1.5: p = 1
        let (status, seen) = run(3.0, 1.5);
        assert_eq!(status, Ok(Status::Fitted));
        near(&seen, &[3.0, 1.0]);
        // far too small: f is f(0) up to the tolerance, so p grows by 25 each time
        let (status, seen) = run(1e-10, 1.5);
        assert_eq!(status, Ok(Status::Fitted));
        near(&seen, &[1e-10, 2.5e-9, 6.25e-8, 1.5625e-6, 1.0]);
        // far too large: it falls by 25 each time
        let (status, seen) = run(1e10, 1.5);
        assert_eq!(status, Ok(Status::Fitted));
        near(&seen, &[1e10, 4e8, 1.6e7, 6.4e5, 1.0]);
        // first too large, then too small by 25: between the two, near the larger one, 0.1 p + 0.9 p3
        let mut values = [0.5, 1.9999, 1.9999, 1.0].into_iter();
        let mut seen = Vec::new();
        let status = find_p(1.0, 1.0, -0.5, 1.0, 1e-3, 20, |p| {
            seen.push(p);
            Ok(values.next().unwrap_or(1.0))
        });
        assert_eq!(status, Ok(Status::Fitted));
        near(&seen, &[1.0, 0.04, 0.904, 0.9904]);
        let mut values = [1.5, 3.0].into_iter();
        assert_eq!(find_p(1.0, 1.0, -1.0, 1.0, 1e-9, 20, |_| Ok(values.next().unwrap_or(1.0))), Ok(Status::Impossible));
        assert_eq!(find_p(1.0, 1.0, -1.0, 1.0, 1e-9, 1, |_| Ok(1.5)), Ok(Status::Iterations));
    }

    #[test]
    fn number_of_knots() {
        assert_eq!(more_knots(4, 2.0, 3.0, 0.1), 6);
        assert_eq!(more_knots(4, 2.0, 30.0, 0.1), 8);
        assert_eq!(more_knots(4, 2.0, 0.1, 0.1), 2);
        assert_eq!(more_knots(4, 0.0, 3.0, 0.1), 8);
        assert_eq!(more_knots(1, 2.0, 0.1, 0.1), 1);
    }
}
