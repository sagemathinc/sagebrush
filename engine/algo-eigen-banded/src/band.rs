//! Band storage and its conversions.
use crate::error::*;
use crate::num::{LinOp, Trans};
use crate::view::{MatView, Unused};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Norm {
    One,
    Inf,
    /// The largest absolute value (not a matrix norm).
    Max,
    Frobenius,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Uplo {
    Lower,
    Upper,
}

/// An m by n matrix with kl diagonals below and ku above the main one.
/// `data` holds A[i, j] at (ku + i - j) + j (kl + ku + 1), LAPACK's layout.
#[derive(Debug, Clone, PartialEq)]
pub struct BandMatrix {
    m: usize,
    n: usize,
    kl: usize,
    ku: usize,
    a: Vec<f64>,
}

impl BandMatrix {
    /// The zero matrix; bandwidths are cut to what fits.
    pub fn zeros(m: usize, n: usize, kl: usize, ku: usize) -> Result<BandMatrix> {
        if m.max(n) > MAX_ELEMENTS {
            return Err(Error::TooLarge);
        }
        let (kl, ku) = (kl.min(m.saturating_sub(1)), ku.min(n.saturating_sub(1)));
        Ok(BandMatrix { m, n, kl, ku, a: zeros(size(kl + ku + 1, n)?)? })
    }
    /// Takes over an array that already is LAPACK's, column after column: A[i, j] = a[(ku + i - j) + j (kl + ku + 1)]; what stands in unused places
    /// is set to 0. The bandwidths must be below the dimensions.
    pub fn from_columns(m: usize, n: usize, kl: usize, ku: usize, a: Vec<f64>) -> Result<BandMatrix> {
        if kl > m.saturating_sub(1) || ku > n.saturating_sub(1) || a.len() != size(kl + ku + 1, n)? {
            return Err(Error::Shape("n columns of kl + ku + 1 numbers are needed, kl < m and ku < n"));
        }
        let mut x = BandMatrix { m, n, kl, ku, a };
        for j in 0..n {
            let (lo, hi) = x.col_range(j);
            let c = &mut x.a[j * (kl + ku + 1)..][..kl + ku + 1];
            // rows lo..hi stand at ku + lo - j .. ku + hi - j
            c[..(ku + lo - j).min(kl + ku + 1)].fill(0.0);
            c[(ku + hi).saturating_sub(j)..].fill(0.0);
        }
        all_finite(&x.a)?;
        Ok(x)
    }
    pub fn rows(&self) -> usize {
        self.m
    }
    pub fn cols(&self) -> usize {
        self.n
    }
    pub fn kl(&self) -> usize {
        self.kl
    }
    pub fn ku(&self) -> usize {
        self.ku
    }
    /// The LAPACK array, leading dimension kl + ku + 1; unused places are 0.
    pub fn as_lapack(&self) -> &[f64] {
        &self.a
    }
    pub(crate) fn ld(&self) -> usize {
        self.kl + self.ku + 1
    }
    /// Rows lo..hi of column j that the band can hold.
    #[inline]
    pub(crate) fn col_range(&self, j: usize) -> (usize, usize) {
        let hi = self.m.min(j + self.kl + 1);
        (j.saturating_sub(self.ku).min(hi), hi)
    }
    #[inline]
    pub(crate) fn col(&self, j: usize) -> (usize, &[f64]) {
        let (lo, hi) = self.col_range(j);
        if lo == hi {
            return (lo, &[]);
        }
        let p = j * self.ld() + self.ku + lo - j;
        (lo, &self.a[p..p + hi - lo])
    }
    fn place(&self, i: usize, j: usize) -> Option<usize> {
        if i < self.m && j < self.n && i <= j + self.kl && j <= i + self.ku {
            Some(j * self.ld() + self.ku + i - j)
        } else {
            None
        }
    }
    /// A[i, j]; 0 outside the band or the matrix.
    pub fn get(&self, i: usize, j: usize) -> f64 {
        self.place(i, j).map_or(0.0, |p| self.a[p])
    }
    /// Set an entry inside the band.
    pub fn set(&mut self, i: usize, j: usize, v: f64) -> Result<()> {
        if !v.is_finite() {
            return Err(Error::NonFinite { index: 0 });
        }
        let p = self.place(i, j).ok_or(Error::Shape("entry outside the band"))?;
        self.a[p] = v;
        Ok(())
    }

    /// LAPACK's and `scipy.linalg.solve_banded`'s layout: A[i, j] = ab[ku + i - j, j].
    pub fn from_lapack(m: usize, n: usize, kl: usize, ku: usize, ab: &MatView, unused: Unused) -> Result<BandMatrix> {
        let rows = kl.checked_add(ku).and_then(|s| s.checked_add(1)).ok_or(Error::TooLarge)?;
        if ab.rows() != rows || ab.cols() != n {
            return Err(Error::Shape("the band array must be kl + ku + 1 by n"));
        }
        // a view can repeat one number without end
        size(rows, n)?;
        let mut x = BandMatrix::zeros(m, n, kl, ku)?;
        for j in 0..n {
            for r in 0..rows {
                let v = ab.get(r, j).unwrap_or(0.0);
                let i = (r + j).checked_sub(ku).filter(|i| *i < m);
                x.take(i.map(|i| (i, j)), v, r, j, rows, unused)?;
            }
        }
        Ok(x)
    }

    fn take(
        &mut self,
        at: Option<(usize, usize)>,
        v: f64,
        r: usize,
        c: usize,
        rows: usize,
        unused: Unused,
    ) -> Result<()> {
        match at {
            Some((i, j)) => {
                if !v.is_finite() {
                    return Err(Error::NonFinite { index: r + c * rows });
                }
                if let Some(p) = self.place(i, j) {
                    self.a[p] = v;
                }
                Ok(())
            }
            None if unused == Unused::MustBeZero && v != 0.0 => Err(Error::UnusedNonzero { row: r, col: c }),
            None => Ok(()),
        }
    }

    fn for_offsets(m: usize, n: usize, offsets: &[isize]) -> Result<BandMatrix> {
        let mut s = copied_isize(offsets)?;
        s.sort_unstable();
        if s.windows(2).any(|w| w[0] == w[1]) {
            return Err(Error::Shape("a diagonal is given twice"));
        }
        let inside = |d: &&isize| if **d >= 0 { (**d as usize) < n } else { d.unsigned_abs() < m };
        // unsigned: -d overflows for the smallest isize
        let reach = |up: bool| s.iter().filter(inside).filter(|d| (**d > 0) == up).map(|d| d.unsigned_abs()).max();
        let (kl, ku) = (reach(false).unwrap_or(0), reach(true).unwrap_or(0));
        BandMatrix::zeros(m, n, kl, ku)
    }

    /// SciPy's `dia_matrix((data, offsets), shape=(m, n))`: A[j - d, j] = data[k, j] with d = offsets[k].
    pub fn from_dia(m: usize, n: usize, offsets: &[isize], data: &MatView, unused: Unused) -> Result<BandMatrix> {
        if data.rows() != offsets.len() {
            return Err(Error::Shape("one row of data per offset"));
        }
        size(data.rows(), data.cols())?;
        let mut x = Self::for_offsets(m, n, offsets)?;
        for (k, &d) in offsets.iter().enumerate() {
            for j in 0..data.cols() {
                let i = (j as i128 - d as i128).try_into().ok().filter(|i: &usize| *i < m && j < n);
                x.take(i.map(|i| (i, j)), data.get(k, j).unwrap_or(0.0), k, j, offsets.len(), unused)?;
            }
        }
        Ok(x)
    }

    /// MATLAB's `spdiags(B, d, m, n)`: with m >= n, A[j - d, j] = B[j, k]; with m < n, A[i, i + d] = B[i, k].
    /// B needs at least min(m, n) rows; the ones after that are not used.
    pub fn from_matlab(m: usize, n: usize, offsets: &[isize], b: &MatView, unused: Unused) -> Result<BandMatrix> {
        if b.cols() != offsets.len() || b.rows() < m.min(n) {
            return Err(Error::Shape("B must have min(m, n) rows and one column per diagonal"));
        }
        size(b.rows(), b.cols())?;
        let mut x = Self::for_offsets(m, n, offsets)?;
        for (k, &d) in offsets.iter().enumerate() {
            for r in 0..b.rows() {
                let other = |o: i128, lim: usize| usize::try_from(o).ok().filter(|v| *v < lim);
                let at = if r >= m.min(n) {
                    None
                } else if m >= n {
                    other(r as i128 - d as i128, m).map(|i| (i, r))
                } else {
                    other(r as i128 + d as i128, n).map(|j| (r, j))
                };
                x.take(at, b.get(r, k).unwrap_or(0.0), r, k, b.rows(), unused)?;
            }
        }
        Ok(x)
    }

    /// `data` of SciPy's layout, row after row (one per offset), n numbers each; unused places 0.
    pub fn to_dia(&self, offsets: &[isize]) -> Result<Vec<f64>> {
        let mut out = zeros(size(offsets.len(), self.n)?)?;
        for (k, &d) in offsets.iter().enumerate() {
            for j in 0..self.n {
                if let Ok(i) = usize::try_from(j as i128 - d as i128) {
                    out[k * self.n + j] = self.get(i, j);
                }
            }
        }
        Ok(out)
    }

    /// `spdiags(A, d)` of MATLAB: min(m, n) numbers per diagonal, column after column; unused places 0.
    pub fn to_matlab(&self, offsets: &[isize]) -> Result<Vec<f64>> {
        let p = self.m.min(self.n);
        let mut out = zeros(size(offsets.len(), p)?)?;
        for (k, &d) in offsets.iter().enumerate() {
            for r in 0..p {
                let o = if self.m >= self.n { r as i128 - d as i128 } else { r as i128 + d as i128 };
                if let Ok(o) = usize::try_from(o) {
                    out[k * p + r] = if self.m >= self.n { self.get(o, r) } else { self.get(r, o) };
                }
            }
        }
        Ok(out)
    }

    /// From a full matrix, the bandwidths being the smallest that hold it.
    pub fn from_dense(a: &MatView) -> Result<BandMatrix> {
        let (m, n) = (a.rows(), a.cols());
        // an empty view can have any number of columns
        if m.max(n) > MAX_ELEMENTS {
            return Err(Error::TooLarge);
        }
        size(m, n)?;
        let (mut kl, mut ku) = (0, 0);
        for j in 0..n {
            for i in 0..m {
                let v = a.get(i, j).unwrap_or(0.0);
                if !v.is_finite() {
                    return Err(Error::NonFinite { index: i.saturating_add(j.saturating_mul(m)) });
                }
                if v != 0.0 {
                    kl = kl.max(i.saturating_sub(j));
                    ku = ku.max(j.saturating_sub(i));
                }
            }
        }
        let mut x = BandMatrix::zeros(m, n, kl, ku)?;
        for j in 0..n {
            let (lo, hi) = x.col_range(j);
            for i in lo..hi {
                if let Some(p) = x.place(i, j) {
                    x.a[p] = a.get(i, j).unwrap_or(0.0);
                }
            }
        }
        Ok(x)
    }

    /// Column after column.
    pub fn to_dense(&self) -> Result<Vec<f64>> {
        let mut out = zeros(size(self.m, self.n)?)?;
        for j in 0..self.n {
            let (lo, c) = self.col(j);
            out[j * self.m + lo..][..c.len()].copy_from_slice(c);
        }
        Ok(out)
    }

    pub fn transpose(&self) -> Result<BandMatrix> {
        let mut t = BandMatrix::zeros(self.n, self.m, self.ku, self.kl)?;
        for j in 0..self.n {
            let (lo, c) = self.col(j);
            for (k, &v) in c.iter().enumerate() {
                if let Some(p) = t.place(j, lo + k) {
                    t.a[p] = v;
                }
            }
        }
        Ok(t)
    }

    /// A x or A' x.
    pub fn matvec(&self, x: &[f64], trans: Trans) -> Result<Vec<f64>> {
        let (rows, cols) = if trans == Trans::No { (self.m, self.n) } else { (self.n, self.m) };
        if x.len() != cols {
            return Err(Error::Shape("the vector's length differs from the number of columns"));
        }
        all_finite(x)?;
        let mut y = zeros(rows)?;
        for j in 0..self.n {
            let (lo, c) = self.col(j);
            if trans == Trans::No {
                for (y, a) in y[lo..].iter_mut().zip(c) {
                    *y += a * x[j];
                }
            } else {
                y[j] = c.iter().zip(&x[lo..]).map(|(a, x)| a * x).sum();
            }
        }
        fits(&y)?;
        Ok(y)
    }

    /// The product of two band matrices.
    pub fn mul(&self, b: &BandMatrix, cancel: Cancel) -> Result<BandMatrix> {
        if self.n != b.m {
            return Err(Error::Shape("the inner dimensions differ"));
        }
        let mut c = BandMatrix::zeros(self.m, b.n, self.kl + b.kl, self.ku + b.ku)?;
        let mut t = Ticker::new(cancel);
        for j in 0..b.n {
            let (lo, bc) = b.col(j);
            t.tick(1 + bc.len() * self.ld())?;
            for (k, &f) in bc.iter().enumerate() {
                let (al, ac) = self.col(lo + k);
                if let (Some(p), true) = (c.place(al, j), !ac.is_empty()) {
                    for (y, a) in c.a[p..].iter_mut().zip(ac) {
                        *y += a * f;
                    }
                }
            }
        }
        fits(&c.a)?;
        Ok(c)
    }

    pub fn norm(&self, which: Norm) -> Result<f64> {
        Ok(match which {
            Norm::One => {
                (0..self.n).map(|j| self.col(j).1.iter().map(|v| v.abs()).sum::<f64>()).fold(0.0, f64::max)
            }
            Norm::Inf => {
                let mut s = zeros(self.m)?;
                for j in 0..self.n {
                    let (lo, c) = self.col(j);
                    for (s, a) in s[lo..].iter_mut().zip(c) {
                        *s += a.abs();
                    }
                }
                s.into_iter().fold(0.0, f64::max)
            }
            Norm::Max => self.a.iter().fold(0.0, |m, v| m.max(v.abs())),
            Norm::Frobenius => {
                let s = crate::num::inv_pow2(self.norm(Norm::Max)?);
                self.a.iter().map(|v| (v * s) * (v * s)).sum::<f64>().sqrt() / s
            }
        })
    }
}

fn copied_isize(x: &[isize]) -> Result<Vec<isize>> {
    let mut y = filled(x.len(), 0isize)?;
    y.copy_from_slice(x);
    Ok(y)
}

impl LinOp for BandMatrix {
    fn order(&self) -> usize {
        self.n
    }
    fn entries(&self, f: &mut dyn FnMut(usize, usize, f64), stop: &mut dyn FnMut(usize) -> Result<()>) -> Result<()> {
        if self.m != self.n {
            return Err(Error::Shape("the matrix isn't square"));
        }
        for j in 0..self.n {
            let (lo, c) = self.col(j);
            stop(c.len())?;
            for (k, &v) in c.iter().enumerate() {
                f(lo + k, j, v);
            }
        }
        Ok(())
    }
}

/// A symmetric matrix of order n, w diagonals below the main one; A[i, j], i >= j, at (i - j) + j (w + 1).
#[derive(Debug, Clone, PartialEq)]
pub struct SymBand {
    pub(crate) n: usize,
    pub(crate) w: usize,
    pub(crate) a: Vec<f64>,
}

impl SymBand {
    pub(crate) fn zeros(n: usize, w: usize) -> Result<SymBand> {
        let w = w.min(n.saturating_sub(1));
        Ok(SymBand { n, w, a: zeros(size(w + 1, n)?)? })
    }
    /// `solveh_banded`'s layouts: lower ab[i - j, j], i >= j; upper ab[w + i - j, j], i <= j.
    pub fn from_lapack(n: usize, w: usize, ab: &MatView, uplo: Uplo, unused: Unused) -> Result<SymBand> {
        let (kl, ku) = if uplo == Uplo::Lower { (w, 0) } else { (0, w) };
        let b = BandMatrix::from_lapack(n, n, kl, ku, ab, unused)?;
        let b = if uplo == Uplo::Lower { b } else { b.transpose()? };
        Ok(SymBand { n, w: b.kl, a: b.a })
    }
    /// Takes over the lower band, column after column: A[i, j] = a[(i - j) + j (w + 1)], i >= j; w < n (0 for n = 0).
    pub fn from_columns(n: usize, w: usize, a: Vec<f64>) -> Result<SymBand> {
        Ok(SymBand { n, w, a: BandMatrix::from_columns(n, n, w, 0, a)?.a })
    }
    pub fn order(&self) -> usize {
        self.n
    }
    pub fn bandwidth(&self) -> usize {
        self.w
    }
    /// The lower band, leading dimension w + 1; unused places are 0.
    pub fn as_lower(&self) -> &[f64] {
        &self.a
    }
    /// A[i, j]; 0 outside the band.
    pub fn get(&self, i: usize, j: usize) -> f64 {
        let (i, j) = (i.max(j), i.min(j));
        if i < self.n && i - j <= self.w {
            self.a[j * (self.w + 1) + i - j]
        } else {
            0.0
        }
    }
    pub fn to_band(&self) -> Result<BandMatrix> {
        let mut b = BandMatrix::zeros(self.n, self.n, self.w, self.w)?;
        for j in 0..self.n {
            let (lo, hi) = b.col_range(j);
            for i in lo..hi {
                b.set(i, j, self.get(i, j))?;
            }
        }
        Ok(b)
    }
}

impl LinOp for SymBand {
    fn order(&self) -> usize {
        self.n
    }
    fn entries(&self, f: &mut dyn FnMut(usize, usize, f64), stop: &mut dyn FnMut(usize) -> Result<()>) -> Result<()> {
        for j in 0..self.n {
            stop(2 * self.w + 1)?;
            for i in j..self.n.min(j + self.w + 1) {
                let v = self.a[j * (self.w + 1) + i - j];
                f(i, j, v);
                if i != j {
                    f(j, i, v);
                }
            }
        }
        Ok(())
    }
}
