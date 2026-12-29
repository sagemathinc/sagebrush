//! Strided input.
use crate::error::*;

/// What a conversion does with numbers in places the band layout doesn't use.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Unused {
    Ignore,
    /// Refuse a nonzero (or non-finite) number there: it usually means a shifted diagonal.
    MustBeZero,
}

/// Entry (r, c) is `data[offset + r*row_stride + c*col_stride]`.
#[derive(Debug, Clone, Copy)]
pub struct MatView<'a> {
    data: &'a [f64],
    rows: usize,
    cols: usize,
    offset: usize,
    rs: isize,
    cs: isize,
}

fn reach(offset: usize, dims: &[(usize, isize)], len: usize) -> Result<()> {
    if dims.iter().any(|d| d.0 == 0) {
        return Ok(());
    }
    let (mut lo, mut hi) = (offset as i128, offset as i128);
    for &(n, s) in dims {
        let r = (n as i128 - 1).saturating_mul(s as i128);
        if r < 0 {
            lo = lo.saturating_add(r)
        } else {
            hi = hi.saturating_add(r)
        }
    }
    if lo < 0 || hi >= len as i128 {
        return Err(Error::Shape("the strides leave the array"));
    }
    Ok(())
}

impl<'a> MatView<'a> {
    pub fn new(data: &'a [f64], rows: usize, cols: usize, offset: usize, rs: isize, cs: isize) -> Result<Self> {
        reach(offset, &[(rows, rs), (cols, cs)], data.len())?;
        Ok(MatView { data, rows, cols, offset, rs, cs })
    }
    /// Rows one after the other (NumPy's default).
    pub fn row_major(data: &'a [f64], rows: usize, cols: usize) -> Result<Self> {
        let cs = isize::try_from(cols).map_err(|_| Error::TooLarge)?;
        Self::new(data, rows, cols, 0, cs, 1)
    }
    /// Columns one after the other (LAPACK, MATLAB).
    pub fn col_major(data: &'a [f64], rows: usize, cols: usize) -> Result<Self> {
        let rs = isize::try_from(rows).map_err(|_| Error::TooLarge)?;
        Self::new(data, rows, cols, 0, 1, rs)
    }
    pub fn rows(&self) -> usize {
        self.rows
    }
    pub fn cols(&self) -> usize {
        self.cols
    }
    /// r < rows and c < cols (else `None`).
    #[inline]
    pub fn get(&self, r: usize, c: usize) -> Option<f64> {
        if r >= self.rows || c >= self.cols {
            return None;
        }
        let i = self.offset as isize + r as isize * self.rs + c as isize * self.cs;
        self.data.get(i as usize).copied()
    }
}

/// Entry i is `data[offset + i*stride]`.
#[derive(Debug, Clone, Copy)]
pub struct VecView<'a> {
    data: &'a [f64],
    len: usize,
    offset: usize,
    stride: isize,
}

impl<'a> VecView<'a> {
    pub fn new(data: &'a [f64], len: usize, offset: usize, stride: isize) -> Result<Self> {
        reach(offset, &[(len, stride)], data.len())?;
        Ok(VecView { data, len, offset, stride })
    }
}

/// Copy a strided vector into a contiguous one.
pub fn gather(v: &VecView) -> Result<Vec<f64>> {
    let mut x = zeros(v.len)?;
    for (i, y) in x.iter_mut().enumerate() {
        *y = v.data[(v.offset as isize + i as isize * v.stride) as usize];
    }
    Ok(x)
}

/// Copy a contiguous vector to strided places.
pub fn scatter(x: &[f64], data: &mut [f64], offset: usize, stride: isize) -> Result<()> {
    if stride == 0 && x.len() > 1 {
        return Err(Error::Shape("stride 0 for output"));
    }
    reach(offset, &[(x.len(), stride)], data.len())?;
    for (i, &y) in x.iter().enumerate() {
        data[(offset as isize + i as isize * stride) as usize] = y;
    }
    Ok(())
}
