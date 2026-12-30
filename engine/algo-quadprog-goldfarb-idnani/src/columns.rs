//! The constraint columns: validation and access.

use crate::dw::Acc;
use crate::num::{dot, dots};
use crate::Error;

/// The most unknowns: a sum of n products in working precision is off by up to n eps, and the test which constraints need doubled precision
/// (`CLOSE` in active.rs, 1e-11) must stay above that. The number of constraints has no limit but memory.
pub const MAX_N: usize = 45_000;

/// The matrix C (n x m), one column per constraint, borrowed from the caller.
#[derive(Clone, Copy, Debug)]
pub enum Columns<'a> {
    /// `values[j + i * n]` is entry j of c_i.
    Dense(&'a [f64]),
    /// c_i has its entries at positions `colptr[i]..colptr[i + 1]`; rows in any order, none twice.
    Csc { colptr: &'a [usize], rowind: &'a [usize], values: &'a [f64] },
}

impl<'a> Columns<'a> {
    /// Checks shapes and indices.
    pub(crate) fn check(&self, n: usize, m: usize) -> Result<(), Error> {
        if n > MAX_N {
            return Err(Error::TooLarge);
        }
        match *self {
            Columns::Dense(v) => {
                if n.checked_mul(m) != Some(v.len()) {
                    return Err(Error::Dimension);
                }
            }
            Columns::Csc { colptr, rowind, values } => {
                if colptr.len() != m + 1 || rowind.len() != values.len() {
                    return Err(Error::Dimension);
                }
                if colptr[0] != 0 || colptr[m] != values.len() || colptr.windows(2).any(|w| w[0] > w[1]) {
                    return Err(Error::Sparse);
                }
                let mut seen = vec![usize::MAX; n];
                for i in 0..m {
                    for &j in &rowind[colptr[i]..colptr[i + 1]] {
                        if j >= n || seen[j] == i {
                            return Err(Error::Sparse);
                        }
                        seen[j] = i;
                    }
                }
            }
        }
        Ok(())
    }

    /// Calls f(row, value) for the stored entries of c_i.
    #[inline]
    pub(crate) fn each(&self, n: usize, i: usize, mut f: impl FnMut(usize, f64)) {
        match *self {
            Columns::Dense(v) => v[i * n..(i + 1) * n].iter().enumerate().for_each(|(j, &c)| f(j, c)),
            Columns::Csc { colptr, rowind, values } => {
                let at = colptr[i]..colptr[i + 1];
                rowind[at.clone()].iter().zip(&values[at]).for_each(|(&j, &c)| f(j, c))
            }
        }
    }

    /// c_i'x for i in from..to, in working precision.
    pub(crate) fn times(&self, n: usize, from: usize, to: usize, x: &[f64]) -> Vec<f64> {
        match *self {
            Columns::Dense(v) if n > 0 => dots(&v[from * n..to * n].chunks_exact(n).collect::<Vec<_>>(), x),
            Columns::Dense(_) => vec![0.0; to - from],
            Columns::Csc { colptr, rowind, values } => (from..to)
                .map(|i| {
                    let at = colptr[i]..colptr[i + 1];
                    rowind[at.clone()].iter().zip(&values[at]).map(|(&j, &c)| c * x[j]).sum()
                })
                .collect(),
        }
    }

    /// col'c_i, for a dense vector `col`.
    #[inline]
    pub(crate) fn one(&self, n: usize, i: usize, col: &[f64]) -> f64 {
        match *self {
            Columns::Dense(v) => dot(&v[i * n..(i + 1) * n], col),
            _ => {
                let mut s = 0.0;
                self.each(n, i, |j, c| s += c * col[j]);
                s
            }
        }
    }

    /// c_i'(x + low) - b in doubled precision.
    pub(crate) fn slack(&self, n: usize, i: usize, x: &[f64], low: &[f64], b: f64) -> Acc {
        let mut s = Acc { head: -b, size: b.abs(), ..Acc::default() };
        self.each(n, i, |j, c| s.add_product(c, x[j], low[j]));
        s
    }
}
