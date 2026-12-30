//! Input matrices and their validated, column-scaled copy.

use crate::dw::Dw;
use crate::num::{axpy, axpys, dot, dots, exponent, ldexp, norm};
use crate::{poll, Cancel, Error};

/// Largest |a_ij| and |b_i| accepted: products of two of them, summed, stay finite.
pub const MAX_ABS: f64 = 1e140;

/// Relative error (to the sum of the absolute values of the terms) of a double-double sum in which no term passes more
/// than k additions. PROVENANCE.md, "Derivations", has the proof: 4u^2 = 2^-104 for each.
pub fn slack(k: usize) -> f64 {
    (k + 8) as f64 * 2f64.powi(-104)
}

/// Terms summed one after the other in [`blocks`].
const BLOCK: usize = 128;

/// A sum over 0..len: blocks of BLOCK terms from `part`, then pairwise, so that no term passes more than [`depth`] additions
/// however long the sum is.
pub fn blocks(len: usize, mut part: impl FnMut(std::ops::Range<usize>) -> Dw) -> Dw {
    let mut level: Vec<Option<Dw>> = Vec::new();
    for from in (0..len).step_by(BLOCK) {
        let mut s = part(from..(from + BLOCK).min(len));
        let mut k = 0;
        // a binary counter: level k holds the sum of 2^k blocks
        loop {
            if k == level.len() {
                level.push(None);
            }
            match level[k].take() {
                None => break,
                Some(t) => s = s.add(t),
            }
            k += 1;
        }
        level[k] = Some(s);
    }
    level.into_iter().flatten().fold(Dw::default(), |s, t| s.add(t))
}

/// Additions that a term of [`blocks`] passes, at most: its block, the closing one of the block, twice the number of levels.
pub fn depth(len: usize) -> usize {
    BLOCK.min(len) + 1 + 2 * (len / BLOCK + 1).ilog2() as usize + 2
}

/// The matrix A, borrowed from the caller.
#[derive(Clone, Copy, Debug)]
pub enum Matrix<'a> {
    /// `values[i + j * rows]` is a_ij.
    Dense { rows: usize, cols: usize, values: &'a [f64] },
    /// Column j has its entries at positions `colptr[j]..colptr[j + 1]`, rows in any order, no duplicates.
    Csc { rows: usize, cols: usize, colptr: &'a [usize], rowind: &'a [usize], values: &'a [f64] },
}

/// Columns multiplied by powers of two so that each nonzero one has its largest entry in [1, 2).
pub struct Scaled {
    pub m: usize,
    pub n: usize,
    ptr: Vec<usize>,
    row: Vec<usize>, // empty when dense
    val: Vec<f64>,
    /// Norms of the scaled columns.
    pub norm: Vec<f64>,
    /// a_j = 2^exp_j * (scaled column j).
    pub exp: Vec<i32>,
}

impl Scaled {
    pub fn new(a: &Matrix, cancel: Cancel) -> Result<Scaled, Error> {
        let (m, n, ptr, row, src) = match *a {
            Matrix::Dense { rows, cols, values } => {
                let size = rows.checked_mul(cols).ok_or(Error::TooLarge)?;
                if values.len() != size {
                    return Err(Error::Dimension);
                }
                (rows, cols, Vec::new(), Vec::new(), values)
            }
            Matrix::Csc { rows, cols, colptr, rowind, values } => {
                if Some(colptr.len()) != cols.checked_add(1) || rowind.len() != values.len() {
                    return Err(Error::Dimension);
                }
                if colptr.first() != Some(&0) || colptr.last() != Some(&values.len()) || colptr.windows(2).any(|w| w[0] > w[1]) {
                    return Err(Error::Sparse);
                }
                let mut seen = vec![usize::MAX; rows];
                for j in 0..cols {
                    if j % 1024 == 0 {
                        poll(cancel)?;
                    }
                    for &i in &rowind[colptr[j]..colptr[j + 1]] {
                        if i >= rows || seen[i] == j {
                            return Err(Error::Sparse);
                        }
                        seen[i] = j;
                    }
                }
                (rows, cols, colptr.to_vec(), rowind.to_vec(), values)
            }
        };
        if src.iter().any(|v| !v.is_finite()) {
            return Err(Error::NotFinite);
        }
        if src.iter().any(|v| v.abs() > MAX_ABS) {
            return Err(Error::Range);
        }
        poll(cancel)?;
        let mut s = Scaled { m, n, ptr, row, val: src.to_vec(), norm: vec![0.0; n], exp: vec![0; n] };
        let mut seen = 0; // entries since the last poll
        for j in 0..n {
            let (lo, hi) = s.span(j);
            seen += hi - lo;
            if seen > 1 << 20 {
                poll(cancel)?;
                seen = 0;
            }
            let col = &mut s.val[lo..hi];
            let top = col.iter().fold(0.0f64, |t, v| t.max(v.abs()));
            if top > 0.0 {
                let e = exponent(top);
                if e != 0 {
                    col.iter_mut().for_each(|v| {
                        let t = ldexp(*v, -e);
                        // (what underflows stays different from 0: a row counts as empty only if it is)
                        *v = if t == 0.0 && *v != 0.0 { v.signum() * 5e-324 } else { t };
                    });
                }
                s.exp[j] = e;
                s.norm[j] = norm(col);
            }
        }
        Ok(s)
    }

    fn span(&self, j: usize) -> (usize, usize) {
        if self.ptr.is_empty() {
            (j * self.m, (j + 1) * self.m)
        } else {
            (self.ptr[j], self.ptr[j + 1])
        }
    }

    fn dense(&self) -> bool {
        self.ptr.is_empty()
    }

    /// a_j' y
    pub fn col_dot(&self, j: usize, y: &[f64]) -> f64 {
        let (lo, hi) = self.span(j);
        if self.dense() {
            dot(&self.val[lo..hi], y)
        } else {
            self.row[lo..hi].iter().zip(&self.val[lo..hi]).map(|(&i, v)| v * y[i]).sum()
        }
    }

    /// y += alpha a_j
    pub fn col_axpy(&self, j: usize, alpha: f64, y: &mut [f64]) {
        let (lo, hi) = self.span(j);
        if self.dense() {
            axpy(alpha, &self.val[lo..hi], y);
        } else {
            for (&i, v) in self.row[lo..hi].iter().zip(&self.val[lo..hi]) {
                y[i] += alpha * v;
            }
        }
    }

    fn each(&self, j: usize, mut f: impl FnMut(usize, f64)) {
        let (lo, hi) = self.span(j);
        if self.dense() {
            self.val[lo..hi].iter().enumerate().for_each(|(i, &v)| f(i, v));
        } else {
            self.row[lo..hi].iter().zip(&self.val[lo..hi]).for_each(|(&i, &v)| f(i, v));
        }
    }

    /// (a_j' y in double-double; a bound of its error, 0 if every product is 0; sum_i |a_ij y_i|)
    pub fn col_dot_dd(&self, j: usize, y: &[Dw]) -> (Dw, f64, f64) {
        let (lo, hi) = self.span(j);
        let (val, row) = (&self.val[lo..hi], if self.dense() { &[][..] } else { &self.row[lo..hi] });
        let (mut t, mut empty) = (0.0, true);
        let sum = blocks(val.len(), |at| {
            let (mut s, mut low) = (Dw::default(), 0.0);
            for k in at {
                let (v, y) = (val[k], y[if row.is_empty() { k } else { row[k] }]);
                s = s.add_prod(v, y.hi);
                low += v * y.lo;
                t += (v * y.hi).abs();
                empty &= v == 0.0 || y.hi == 0.0;
            }
            s.add_f(low)
        });
        // (the second part: products that underflow)
        (sum, if empty { 0.0 } else { t * slack(depth(val.len())) + (1.0 + self.norm[j]) * val.len() as f64 * 1e-320 }, t)
    }

    /// sum_i |a_ij y_i| for each j
    pub fn absolute(&self, y: &[f64]) -> Vec<f64> {
        (0..self.n)
            .map(|j| {
                let mut t = 0.0;
                self.each(j, |i, v| t += (v * y[i]).abs());
                t
            })
            .collect()
    }

    /// max t_i / max(|a_ij|, 2^-40 ||a_j||) over the rows with a_ij != 0 (entries below 2^-900 ||a_j|| count as 0: the scaling may lose them)
    pub fn asked(&self, j: usize, t: &[f64]) -> f64 {
        let (mut most, size) = (0.0f64, self.norm[j]);
        self.each(j, |i, v| {
            if v.abs() >= 2f64.powi(-900) * size {
                most = most.max(t[i] / v.abs().max(2f64.powi(-40) * size));
            }
        });
        most
    }

    /// Whether column j has an entry in a marked row.
    pub fn meets(&self, j: usize, rows: &[bool]) -> bool {
        let mut any = false;
        self.each(j, |i, v| any |= v != 0.0 && rows[i]);
        any
    }

    /// (a_j' d, sum_i |a_ij| e_i) in working precision
    pub fn col_small(&self, j: usize, d: &[f64], e: &[f64]) -> (f64, f64) {
        let (mut s, mut t) = (0.0, 0.0);
        self.each(j, |i, v| {
            s += v * d[i];
            t += v.abs() * e[i];
        });
        (s, t)
    }

    /// A' y
    pub fn transposed(&self, y: &[f64]) -> Vec<f64> {
        self.first_dots(self.n, y)
    }

    /// The first k entries of A' y.
    pub fn first_dots(&self, k: usize, y: &[f64]) -> Vec<f64> {
        if self.dense() && self.m > 0 {
            dots(&self.val.chunks_exact(self.m).take(k).collect::<Vec<_>>(), y)
        } else {
            (0..k).map(|j| self.col_dot(j, y)).collect()
        }
    }

    /// y += sign A x
    pub fn add(&self, sign: f64, x: &[f64], y: &mut [f64]) {
        let list = x.iter().enumerate().filter(|(_, x)| **x != 0.0);
        if self.dense() {
            let (t, c): (Vec<f64>, Vec<&[f64]>) = list.map(|(j, x)| (sign * x, &self.val[j * self.m..(j + 1) * self.m])).unzip();
            axpys(&t, &c, y);
        } else {
            list.for_each(|(j, x)| self.col_axpy(j, sign * x, y));
        }
    }

    /// b - A x in working precision.
    pub fn residual(&self, b: &[f64], x: &[f64], r: &mut Vec<f64>) {
        r.clear();
        r.extend_from_slice(b);
        self.add(-1.0, x, r);
    }

    /// size * sum_j |a_ij| / ||a_j||, for each row
    pub fn row_sizes(&self, size: f64) -> Vec<f64> {
        let mut t = vec![0.0; self.m];
        for j in (0..self.n).filter(|&j| self.norm[j] > 0.0) {
            let c = size / self.norm[j];
            self.each(j, |i, v| t[i] += v.abs() * c);
        }
        t
    }

    /// b - A (x + low) in double-double; |low_j| <= 2^-53 |x_j|.
    pub fn point(&self, b: &[f64], x: &[f64], low: &[f64], cancel: Cancel) -> Result<Point, Error> {
        let mut r: Vec<Dw> = b.iter().map(|&v| Dw::from_f64(v)).collect();
        let mut t: Vec<f64> = b.iter().map(|v| v.abs()).collect();
        for (j, (&xj, &d)) in x.iter().zip(low).enumerate() {
            if xj != 0.0 {
                poll(cancel)?;
                self.each(j, |i, v| {
                    r[i] = r[i].add_prod_low(-xj, -d, v);
                    t[i] += (xj * v).abs() + if v == 0.0 { 0.0 } else { 5e-324 };
                });
            }
        }
        Ok(Point { w: r.iter().map(|v| v.to_f64()).collect(), r, t })
    }
}

/// A point seen through its residual.
pub struct Point {
    pub r: Vec<Dw>,
    /// r rounded
    pub w: Vec<f64>,
    /// abs(b_i) + sum_j abs(a_ij x_j); 0 only if every term is 0, not when it underflows
    pub t: Vec<f64>,
}

impl Point {
    /// Objective here minus objective at `old`: half the sum of (r - s)(r + s), in double-double.
    /// PROVENANCE.md, "Derivations": the product of the two low words is left out.
    pub fn minus(&self, old: &Point) -> f64 {
        let sum = blocks(self.r.len(), |at| {
            self.r[at.clone()].iter().zip(&old.r[at]).fold(Dw::default(), |sum, (r, s)| {
                let (d, e) = (r.add(Dw { hi: -s.hi, lo: -s.lo }), r.add(*s));
                sum.add_prod(d.hi, e.hi).add_f(d.hi * e.lo + d.lo * e.hi)
            })
        });
        0.5 * sum.to_f64()
    }

    /// Size of the rounding in the objective: r_i is known to slack(n) t_i.
    pub fn rounding(&self, n: usize) -> f64 {
        slack(n) * self.t.iter().zip(&self.w).map(|(t, w)| t * w.abs()).sum::<f64>()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn long_sums_in_blocks() {
        for len in [0, 1, 128, 129, 1000, 100_001] {
            let mut next = 0;
            let s = blocks(len, |at| {
                assert!(at.start == next && at.len() <= 128);
                next = at.end;
                at.fold(Dw::default(), |s, k| s.add_f(k as f64))
            });
            assert_eq!((next, s.to_f64()), (len, (len * len.max(1).wrapping_sub(1) / 2) as f64));
        }
        assert!(depth(1 << 40) < 210);
    }

    /// (1 + 2^-60)^2 - 1 - 2 (2^-30)^2 = 2^-120: only the low words know.
    #[test]
    fn difference_of_objectives() {
        let p = |e: i32| 2f64.powi(e);
        let at = |r: Vec<Dw>| Point { w: r.iter().map(|v| v.to_f64()).collect(), t: vec![1.0; r.len()], r };
        let new = at(vec![Dw { hi: 1.0, lo: p(-60) }, Dw::default(), Dw::default()]);
        let old = at(vec![Dw::from_f64(1.0), Dw::from_f64(p(-30)), Dw::from_f64(-p(-30))]);
        assert_eq!((new.minus(&old), old.minus(&new)), (p(-121), -p(-121)));
    }

    #[test]
    fn each_column_of_a_residual_asks() {
        let a = Scaled::new(&Matrix::Dense { rows: 1, cols: 3, values: &[1.0, 2.0, 3.0] }, None).unwrap();
        let go = |stop: usize| {
            let count = std::cell::Cell::new(0);
            let f = || count.replace(count.get() + 1) >= stop;
            a.point(&[1.0], &[1.0; 3], &[0.0; 3], Some(&f)).err()
        };
        assert_eq!([go(0), go(2), go(3)], [Some(Error::Cancelled), Some(Error::Cancelled), None]);
    }

    /// What the rows ask of x_j: entries down to 2^-900 of the column count, but as at least 2^-40 of it.
    #[test]
    fn small_entries_ask() {
        let p = |e: i32| 2f64.powi(e);
        for (small, most) in [(p(-20), p(20)), (p(-50), p(40)), (p(-890), p(40)), (p(-910), 1.0)] {
            let a = Scaled::new(&Matrix::Dense { rows: 2, cols: 1, values: &[1.0, small] }, None).unwrap();
            assert_eq!(a.asked(0, &[1.0, 1.0]) / most, a.norm[0].powi(if most == p(40) { -1 } else { 0 }));
        }
    }
}
