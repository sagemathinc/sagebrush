//! H in the form the solver uses: all entries of a symmetric matrix by columns, a dense square, or a function.

use crate::acc::Acc;
use crate::poll::Poll;
use crate::{check_values, Error, Hessian, Product};

/// Compressed sparse columns.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Csc {
    pub nrows: usize,
    pub ncols: usize,
    pub colptr: Vec<usize>,
    pub rowind: Vec<usize>,
    pub values: Vec<f64>,
}

pub enum Matrix<'a> {
    /// Every column sorted, without zeros, both triangles.
    Sparse { ptr: Vec<usize>, ind: Vec<u32>, val: Vec<f64> },
    Dense(&'a [f64]),
    Product(Product<'a>),
}

impl<'a> Matrix<'a> {
    /// Checks the data. After a cancel the result is empty and must not be used.
    pub fn new(h: &Hessian<'a>, n: usize, stop: &Poll) -> Result<Matrix<'a>, Error> {
        let empty = || Matrix::Sparse { ptr: Vec::new(), ind: Vec::new(), val: Vec::new() };
        match h {
            Hessian::Product(p) => Ok(Matrix::Product(*p)),
            Hessian::Dense(a) => {
                if n.checked_mul(n) != Some(a.len()) {
                    return Err(Error::Size("H"));
                }
                for j in 0..n {
                    if stop.tick(16 * n) {
                        return Ok(empty());
                    }
                    check_values(&a[j * n..(j + 1) * n], "H")?;
                    if let Some(i) = (0..j).find(|i| a[j * n + i] != a[i * n + j]) {
                        return Err(Error::NotSymmetric { row: i, col: j });
                    }
                }
                Ok(Matrix::Dense(a))
            }
            Hessian::Sparse(c) => {
                if c.nrows != n || c.ncols != n {
                    return Err(Error::Size("H"));
                }
                let nnz = c.rowind.len();
                if c.colptr.len() != n + 1 || c.values.len() != nnz || c.colptr[0] != 0 || c.colptr[n] != nnz {
                    return Err(Error::Structure);
                }
                if c.colptr.windows(2).any(|w| w[0] > w[1]) || c.rowind.iter().any(|&i| i >= n) {
                    return Err(Error::Structure);
                }
                check_values(&c.values, "H")?;
                if stop.tick(8 * nnz) {
                    return Ok(empty());
                }
                let entries = |j: usize| (c.colptr[j]..c.colptr[j + 1]).map(|k| (c.rowind[k], c.values[k]));
                let upper = (0..n).all(|j| entries(j).all(|(i, _)| i <= j));
                // where each column begins, moved one place on while it is filled
                let mut ptr = vec![0usize; n + 2];
                for j in 0..n {
                    for (i, _) in entries(j) {
                        ptr[j + 2] += 1;
                        if upper && i != j {
                            ptr[i + 2] += 1;
                        }
                    }
                }
                for j in 2..n + 2 {
                    ptr[j] += ptr[j - 1];
                }
                // the entries are sorted in one array of 16 bytes each; on a machine of 32 bits that is the limit
                if ptr[n + 1].checked_mul(16).is_none_or(|b| b > isize::MAX as usize) {
                    return Err(Error::TooLarge);
                }
                let mut all = vec![(0u32, 0f64); ptr[n + 1]];
                for j in 0..n {
                    if stop.tick(16 * (c.colptr[j + 1] - c.colptr[j])) {
                        return Ok(empty());
                    }
                    for (i, v) in entries(j) {
                        all[ptr[j + 1]] = (i as u32, v);
                        ptr[j + 1] += 1;
                        if upper && i != j {
                            all[ptr[i + 1]] = (j as u32, v);
                            ptr[i + 1] += 1;
                        }
                    }
                }
                ptr.truncate(n + 1);
                let (mut ind, mut val) = (Vec::with_capacity(all.len()), Vec::with_capacity(all.len()));
                let mut from = 0;
                for j in 0..n {
                    let to = ptr[j + 1];
                    if stop.tick(16 * (to - from)) {
                        return Ok(empty());
                    }
                    let col = &mut all[from..to];
                    col.sort_unstable_by_key(|e| e.0);
                    if let Some(w) = col.windows(2).find(|w| w[0].0 == w[1].0) {
                        let i = w[0].0 as usize;
                        return Err(Error::Duplicate { row: if upper { i.min(j) } else { i }, col: if upper { i.max(j) } else { j } });
                    }
                    for &(i, v) in col.iter().filter(|e| e.1 != 0.0) {
                        ind.push(i);
                        val.push(v);
                    }
                    from = to;
                    ptr[j + 1] = ind.len();
                }
                if !upper {
                    for j in 0..n {
                        if stop.tick(32 * (ptr[j + 1] - ptr[j])) {
                            return Ok(empty());
                        }
                        for k in ptr[j]..ptr[j + 1] {
                            let i = ind[k] as usize;
                            let mirror = ind[ptr[i]..ptr[i + 1]].binary_search(&(j as u32)).is_ok_and(|t| val[ptr[i] + t] == val[k]);
                            if !mirror {
                                return Err(Error::NotSymmetric { row: i, col: j });
                            }
                        }
                    }
                }
                Ok(Matrix::Sparse { ptr, ind, val })
            }
        }
    }

    /// Calls f(i, h_ij) for the stored entries of column j (none for a product).
    #[inline]
    pub fn column(&self, j: usize, n: usize, mut f: impl FnMut(usize, f64)) {
        match self {
            Matrix::Sparse { ptr, ind, val } => {
                let r = ptr[j]..ptr[j + 1];
                ind[r.clone()].iter().zip(&val[r]).for_each(|(&i, &v)| f(i as usize, v));
            }
            Matrix::Dense(a) => a[j * n..(j + 1) * n].iter().enumerate().for_each(|(i, &v)| f(i, v)),
            Matrix::Product(_) => {}
        }
    }

    pub fn column_len(&self, j: usize, n: usize) -> usize {
        match self {
            Matrix::Sparse { ptr, .. } => ptr[j + 1] - ptr[j],
            Matrix::Dense(_) => n,
            Matrix::Product(_) => 0,
        }
    }

    /// out = H v. True: cancelled, and `out` is not complete.
    pub fn mul(&self, v: &[f64], out: &mut [f64], stop: &Poll) -> bool {
        let n = v.len();
        if stop.ask() {
            return true;
        }
        stop.count_product();
        if let Matrix::Product(p) = self {
            out.fill(f64::NAN);
            (p.apply)(v, out);
            if stop.ask() {
                return true;
            }
            return false;
        }
        out.fill(0.0);
        for (j, &t) in v.iter().enumerate() {
            if t != 0.0 {
                if stop.tick(2 * self.column_len(j, n)) {
                    return true;
                }
                self.column(j, n, |i, a| out[i] += a * t);
            }
        }
        false
    }

    /// (Hv)_j in twice the precision, for a matrix; H is symmetric, so this is column j times v.
    #[inline]
    pub fn row_acc(&self, j: usize, v: &[f64]) -> Acc {
        let mut s = Acc::default();
        self.column(j, v.len(), |i, a| {
            if v[i] != 0.0 {
                s.add_prod(a, v[i])
            }
        });
        s
    }
}
