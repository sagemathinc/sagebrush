//! Point batches (dense or CSR) and their validation.

use crate::error::BirchError;

/// Largest accepted absolute coordinate: up to here no sum of squared differences of unit weights overflows, whatever
/// the shape (4 MAX_ABS^2 times 2^53 numbers is 3.6e306).
pub const MAX_ABS: f64 = 1e145;
/// Values checked between two questions to `cancel`.
const POLL_VALUES: usize = 1 << 22;
/// Accepted weight range.
pub const MIN_WEIGHT: f64 = 1e-100;
pub const MAX_WEIGHT: f64 = 1e100;

/// `n` times `v`, or `TooLarge` where the address space has no room for it.
pub(crate) fn filled<T: Clone>(v: T, n: usize) -> Result<Vec<T>, BirchError> {
    let mut x = Vec::new();
    x.try_reserve_exact(n).map_err(|_| BirchError::TooLarge("columns".into()))?;
    x.resize(n, v);
    Ok(x)
}

/// A batch of points.
#[derive(Debug, Clone, Copy)]
pub enum Points<'a> {
    /// Row-major `rows x cols`, `data.len() == rows * cols`.
    Dense { data: &'a [f64], rows: usize, cols: usize },
    /// Compressed sparse rows: row i has columns `indices[indptr[i]..indptr[i+1]]`.
    Csr { indptr: &'a [usize], indices: &'a [usize], data: &'a [f64], rows: usize, cols: usize },
}

impl<'a> Points<'a> {
    pub fn rows(&self) -> usize {
        match self {
            Points::Dense { rows, .. } | Points::Csr { rows, .. } => *rows,
        }
    }
    pub fn cols(&self) -> usize {
        match self {
            Points::Dense { cols, .. } | Points::Csr { cols, .. } => *cols,
        }
    }

    /// Check the shape and every value. Does not allocate more than `cols` words.
    pub(crate) fn validate(&self, weights: Option<&[f64]>, cancel: &dyn Fn() -> bool) -> Result<(), BirchError> {
        let (rows, cols) = (self.rows(), self.cols());
        if cols == 0 {
            return Err(BirchError::BadDimension);
        }
        let check = |row: usize, col: usize, v: f64| -> Result<(), BirchError> {
            if !v.is_finite() {
                Err(BirchError::NonFinite { row, col })
            } else if v.abs() > MAX_ABS {
                Err(BirchError::OutOfRange { row, col })
            } else {
                Ok(())
            }
        };
        match *self {
            Points::Dense { data, rows, cols } => {
                let need = rows.checked_mul(cols).ok_or_else(|| BirchError::TooLarge("rows * cols overflows".into()))?;
                if data.len() != need {
                    return Err(BirchError::BadShape(format!("dense data has {} values, expected {}", data.len(), need)));
                }
                for (c, chunk) in data.chunks(POLL_VALUES).enumerate() {
                    if c > 0 && cancel() {
                        return Err(BirchError::Cancelled { inserted: 0 });
                    }
                    for (i, &v) in chunk.iter().enumerate() {
                        if !(v.abs() <= MAX_ABS) {
                            let k = c * POLL_VALUES + i;
                            check(k / cols, k % cols, v)?;
                        }
                    }
                }
            }
            Points::Csr { indptr, indices, data, rows, cols } => {
                let need = rows.checked_add(1).ok_or_else(|| BirchError::TooLarge("rows overflows".into()))?;
                if indptr.len() != need {
                    return Err(BirchError::BadShape(format!("indptr has {} entries, expected {}", indptr.len(), need)));
                }
                if indices.len() != data.len() {
                    return Err(BirchError::BadShape("indices and data differ in length".into()));
                }
                if indptr.first().copied() != Some(0) || indptr.last().copied() != Some(data.len()) {
                    return Err(BirchError::BadShape("indptr must start at 0 and end at nnz".into()));
                }
                let mut stamp: Vec<usize> = filled(usize::MAX, cols)?;
                let mut asked = 0usize;
                for i in 0..rows {
                    let (a, b) = (indptr[i], indptr[i + 1]);
                    if a > b || b > data.len() {
                        return Err(BirchError::BadShape(format!("indptr decreases at row {i}")));
                    }
                    if b - asked >= POLL_VALUES {
                        asked = b;
                        if cancel() {
                            return Err(BirchError::Cancelled { inserted: 0 });
                        }
                    }
                    for k in a..b {
                        let c = indices[k];
                        if c >= cols {
                            return Err(BirchError::BadShape(format!("column {c} >= {cols} in row {i}")));
                        }
                        if stamp[c] == i {
                            return Err(BirchError::BadShape(format!("column {c} repeated in row {i}")));
                        }
                        stamp[c] = i;
                        check(i, c, data[k])?;
                    }
                }
            }
        }
        if let Some(w) = weights {
            if w.len() != rows {
                return Err(BirchError::BadShape(format!("{} weights for {} rows", w.len(), rows)));
            }
            for (i, &v) in w.iter().enumerate() {
                if !(MIN_WEIGHT..=MAX_WEIGHT).contains(&v) {
                    return Err(BirchError::BadWeight { row: i });
                }
            }
        }
        Ok(())
    }

    /// Write row `i` into `buf` (length `cols`). Only called after `validate`.
    pub(crate) fn row_into(&self, i: usize, buf: &mut [f64]) {
        match *self {
            Points::Dense { data, cols, .. } => {
                if let Some(r) = data.get(i * cols..(i + 1) * cols) {
                    buf.copy_from_slice(r);
                }
            }
            Points::Csr { indptr, indices, data, .. } => {
                buf.iter_mut().for_each(|v| *v = 0.0);
                if let (Some(&a), Some(&b)) = (indptr.get(i), indptr.get(i + 1)) {
                    if let (Some(ix), Some(vs)) = (indices.get(a..b), data.get(a..b)) {
                        for (&c, &v) in ix.iter().zip(vs.iter()) {
                            if let Some(slot) = buf.get_mut(c) {
                                *slot = v;
                            }
                        }
                    }
                }
            }
        }
    }
}
