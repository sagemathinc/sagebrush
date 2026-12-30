//! Row-major dense or banded storage and LU with partial pivoting
//! (derived in SPEC.md, "Linear algebra").

use crate::{poll, Cancel, Cancelled};

/// Where entry (i, j) lies: at i * step + j + off. Dense: step = n, off = 0.
/// Banded with `lo` sub- and `up` superdiagonals: a row is lo + up + 1
/// numbers, columns i - lo ..= i + up.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Shape {
    pub n: usize,
    pub lo: usize,
    pub up: usize,
    pub dense: bool,
}

impl Shape {
    pub fn width(&self) -> usize {
        if self.dense {
            self.n
        } else {
            self.lo + self.up + 1
        }
    }
    pub fn len(&self) -> usize {
        self.n * self.width()
    }
    pub fn at(&self, i: usize, j: usize) -> usize {
        if self.dense {
            i * self.n + j
        } else {
            i * self.width() + j + self.lo - i
        }
    }
    /// columns of row i, and rows of column j
    pub fn cols(&self, i: usize) -> std::ops::Range<usize> {
        i.saturating_sub(self.lo)..(i + self.up + 1).min(self.n)
    }
    pub fn rows(&self, j: usize) -> std::ops::Range<usize> {
        j.saturating_sub(self.up)..(j + self.lo + 1).min(self.n)
    }
}

pub(crate) struct Lu {
    s: Shape,
    /// room for the fill of the row exchanges
    w: Shape,
    a: Vec<f64>,
    piv: Vec<usize>,
    scale: Vec<f64>,
}

impl Lu {
    pub fn new(s: Shape) -> Lu {
        let w = if s.dense { s } else { Shape { up: s.lo + s.up, ..s } };
        Lu { s, w, a: vec![0.0; w.len()], piv: vec![0; s.n], scale: vec![1.0; s.n] }
    }

    /// Factors m (each row divided by its largest entry first). False if
    /// a pivot is 0 or not finite.
    pub fn factor(&mut self, m: &[f64], cancel: &Cancel) -> Result<bool, Cancelled> {
        let (s, w, n) = (self.s, self.w, self.s.n);
        self.a.fill(0.0);
        for i in 0..n {
            let c = s.cols(i);
            let row = &m[s.at(i, c.start)..s.at(i, c.end - 1) + 1];
            let big = row.iter().fold(0.0f64, |x, y| x.max(y.abs()));
            if !(big > 0.0 && big.is_finite()) || row.iter().any(|x| x.is_nan()) {
                return Ok(false);
            }
            self.scale[i] = big;
            let k = w.at(i, c.start);
            for (x, y) in self.a[k..k + c.len()].iter_mut().zip(row) {
                *x = y / big;
            }
        }
        for k in 0..n {
            poll(cancel)?;
            let below = (k + w.lo + 1).min(n);
            let end = (k + w.up + 1).min(n);
            let mut p = k;
            for i in k + 1..below {
                if self.a[w.at(i, k)].abs() > self.a[w.at(p, k)].abs() {
                    p = i;
                }
            }
            self.piv[k] = p;
            if p != k {
                for j in k..end {
                    self.a.swap(w.at(k, j), w.at(p, j));
                }
            }
            let d = self.a[w.at(k, k)];
            if d == 0.0 || !d.is_finite() {
                return Ok(false);
            }
            for i in k + 1..below {
                let e = w.at(i, k);
                if self.a[e] == 0.0 {
                    continue;
                }
                let l = self.a[e] / d;
                self.a[e] = l;
                let (top, bottom) = self.a.split_at_mut(e);
                let u = w.at(k, k) + 1;
                for (x, y) in bottom[1..end - k].iter_mut().zip(&top[u..u + end - k - 1]) {
                    *x -= l * y;
                }
            }
        }
        Ok(true)
    }

    pub fn solve(&self, b: &mut [f64]) {
        let (w, n) = (self.w, self.s.n);
        for (x, s) in b.iter_mut().zip(&self.scale) {
            *x /= s;
        }
        for k in 0..n {
            b.swap(k, self.piv[k]);
            for i in k + 1..(k + w.lo + 1).min(n) {
                b[i] -= self.a[w.at(i, k)] * b[k];
            }
        }
        for k in (0..n).rev() {
            let end = (k + w.up + 1).min(n);
            let r = w.at(k, k);
            let t: f64 = self.a[r + 1..r + end - k].iter().zip(&b[k + 1..end]).map(|(x, y)| x * y).sum();
            b[k] = (b[k] - t) / self.a[r];
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Bands with small diagonals, so that rows are exchanged and U gets lower + upper superdiagonals; integer entries
    /// and solutions, so the right sides are exact. The same with dense storage.
    #[test]
    fn bands_with_exchanges() {
        let n = 12;
        for (lo, up) in [(2, 1), (1, 2), (3, 0), (0, 3), (2, 2)] {
            for dense in [false, true] {
                let s = if dense { Shape { n, lo: n - 1, up: n - 1, dense } } else { Shape { n, lo, up, dense } };
                let entry = |i: usize, j: usize| if j + lo < i || j > i + up { 0.0 } else if i == j { 1.0 } else { ((7 * i + 5 * j) % 9) as f64 - 4.5 };
                let mut m = vec![0.0; s.len()];
                (0..n).for_each(|i| s.cols(i).for_each(|j| m[s.at(i, j)] = entry(i, j)));
                let x: Vec<f64> = (0..n).map(|i| i as f64 - 4.0).collect();
                let mut b: Vec<f64> = (0..n).map(|i| (0..n).map(|j| entry(i, j) * x[j]).sum()).collect();
                let mut lu = Lu::new(s);
                assert!(lu.factor(&m, &|| false).is_ok_and(|x| x));
                assert!(lo == 0 || lu.piv.iter().enumerate().any(|(k, p)| *p != k));
                lu.solve(&mut b);
                assert!(b.iter().zip(&x).all(|(p, q)| (p - q).abs() < 1e-10), "{lo} {up} {dense}: {b:?}");
                // (a row or a column of zeros)
                assert!(lu.factor(&vec![0.0; s.len()], &|| false).is_ok_and(|x| !x));
            }
        }
    }
}
