use crate::acc::Acc;
use crate::poll::Poll;
use crate::Error;

/// Compressed sparse columns.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Csc {
    pub nrows: usize,
    pub ncols: usize,
    pub colptr: Vec<usize>,
    pub rowind: Vec<usize>,
    pub values: Vec<f64>,
}

impl Csc {
    pub(crate) fn zeros(nrows: usize, ncols: usize) -> Csc {
        Csc { nrows, ncols, colptr: vec![0; ncols.saturating_add(1)], rowind: Vec::new(), values: Vec::new() }
    }

    /// The entries of column j. Only for checked matrices.
    pub(crate) fn col(&self, j: usize) -> impl Iterator<Item = (usize, f64)> + '_ {
        let r = self.colptr[j]..self.colptr[j + 1];
        self.rowind[r.clone()].iter().copied().zip(self.values[r].iter().copied())
    }

    /// From columns.
    pub(crate) fn from_cols(nrows: usize, cols: impl Iterator<Item = Vec<(usize, f64)>>) -> Csc {
        let mut c = Csc { nrows, ncols: 0, colptr: vec![0], rowind: Vec::new(), values: Vec::new() };
        for col in cols {
            for (i, v) in col {
                c.rowind.push(i);
                c.values.push(v);
            }
            c.colptr.push(c.rowind.len());
            c.ncols += 1;
        }
        c
    }

    /// Validates; the copy has sorted columns and no stored zeros. After a cancel it is not complete.
    pub(crate) fn checked(&self, name: &'static str, stop: &Poll) -> Result<Csc, Error> {
        let nnz = self.rowind.len();
        if self.colptr.len() != self.ncols + 1 || self.values.len() != nnz || self.colptr[0] != 0 || self.colptr[self.ncols] != nnz {
            return Err(Error::Structure(name));
        }
        if self.colptr.windows(2).any(|w| w[0] > w[1]) || self.rowind.iter().any(|&i| i >= self.nrows) {
            return Err(Error::Structure(name));
        }
        if self.values.iter().any(|v| !v.is_finite()) {
            return Err(Error::NotFinite(name));
        }
        let mut dup = None;
        if stop.tick(4 * nnz) {
            return Ok(Csc::zeros(self.nrows, self.ncols));
        }
        let c = Csc::from_cols(
            self.nrows,
            (0..self.ncols).map(|j| {
                if stop.tick(8 * (self.colptr[j + 1] - self.colptr[j])) {
                    return Vec::new();
                }
                let mut v: Vec<(usize, f64)> = self.col(j).collect();
                v.sort_unstable_by_key(|e| e.0);
                if let Some(w) = v.windows(2).find(|w| w[0].0 == w[1].0) {
                    dup.get_or_insert((w[0].0, j));
                }
                v.retain(|e| e.1 != 0.0);
                v
            }),
        );
        match dup {
            Some((row, col)) => Err(Error::Duplicate { matrix: name, row, col }),
            None => Ok(c),
        }
    }

    /// Upper triangle of a symmetric matrix; entries below the diagonal must have their mirror image.
    pub(crate) fn upper(&self, stop: &Poll) -> Result<Csc, Error> {
        for j in 0..self.ncols {
            if stop.tick(16 * (self.colptr[j + 1] - self.colptr[j])) {
                return Ok(Csc::zeros(self.nrows, self.ncols));
            }
            for (i, v) in self.col(j) {
                if i > j {
                    let r = self.colptr[i]..self.colptr[i + 1];
                    let ok = self.rowind[r.clone()].binary_search(&j).is_ok_and(|k| self.values[r.start + k] == v);
                    if !ok {
                        return Err(Error::NotSymmetric { row: i, col: j });
                    }
                }
            }
        }
        let up = Csc::from_cols(self.nrows, (0..self.ncols).map(|j| self.col(j).filter(|e| e.0 <= j).collect()));
        // with some entries below, all of the upper ones need a partner too
        let strict = |c: &Csc| (0..c.ncols).map(|j| c.col(j).filter(|e| e.0 < j).count()).sum::<usize>();
        let below = self.rowind.len() - up.rowind.len();
        if below > 0 && below != strict(&up) {
            for j in 0..self.ncols {
                for (i, _) in self.col(j) {
                    if i < j && self.rowind[self.colptr[i]..self.colptr[i + 1]].binary_search(&j).is_err() {
                        return Err(Error::NotSymmetric { row: i, col: j });
                    }
                }
            }
        }
        Ok(up)
    }

    /// The entries (column, value) of all rows, one after the other, and where each row begins.
    pub(crate) fn rows(&self) -> (Vec<usize>, Vec<(usize, f64)>) {
        let mut ptr = vec![0usize; self.nrows + 2];
        for &i in &self.rowind {
            ptr[i + 2] += 1;
        }
        for i in 1..ptr.len() {
            ptr[i] += ptr[i - 1];
        }
        let mut out = vec![(0, 0.0); self.rowind.len()];
        for j in 0..self.ncols {
            for (i, v) in self.col(j) {
                out[ptr[i + 1]] = (j, v);
                ptr[i + 1] += 1;
            }
        }
        (ptr, out)
    }

    /// y += A x
    pub(crate) fn mul_add(&self, x: &[f64], y: &mut [f64]) {
        for (j, &t) in x.iter().enumerate() {
            if t != 0.0 {
                for (i, v) in self.col(j) {
                    y[i] += v * t;
                }
            }
        }
    }

    /// A x with corrections
    pub(crate) fn mul_acc(&self, x: &[f64]) -> Vec<Acc> {
        let mut y = vec![Acc::default(); self.nrows];
        for (j, &t) in x.iter().enumerate() {
            if t != 0.0 {
                for (i, v) in self.col(j) {
                    y[i].add_prod(v, t);
                }
            }
        }
        y
    }

    /// P x with corrections, for a symmetric matrix stored as its upper triangle.
    pub(crate) fn sym_mul_acc(&self, x: &[f64]) -> Vec<Acc> {
        let mut y = vec![Acc::default(); self.ncols];
        for j in 0..self.ncols {
            for (i, v) in self.col(j) {
                y[i].add_prod(v, x[j]);
                if i != j {
                    y[j].add_prod(v, x[i]);
                }
            }
        }
        y
    }
}
