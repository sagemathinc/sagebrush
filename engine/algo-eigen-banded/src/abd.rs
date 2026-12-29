//! Almost block diagonal systems (block structure of de Boor and Weiss's SOLVEBLOK), by elimination with row pivoting.
use crate::error::*;
use crate::num::{columns, Det, Factor, LinOp, Trans};

/// nrows by ncols numbers, row after row. The next block starts `shift` columns further right.
#[derive(Debug, Clone, PartialEq)]
pub struct AbdBlock {
    pub nrows: usize,
    pub ncols: usize,
    pub shift: usize,
    pub data: Vec<f64>,
}

/// The blocks below each other; n = sum of nrows = sum of shift. No block may end (its first column + ncols) before the one
/// above it; fill it up with zeros on the right.
#[derive(Debug, Clone, PartialEq)]
pub struct AbdMatrix {
    n: usize,
    blocks: Vec<AbdBlock>,
}

impl AbdMatrix {
    pub fn new(blocks: Vec<AbdBlock>) -> Result<AbdMatrix> {
        let (mut rows, mut cols, mut reach) = (0usize, 0usize, 0usize);
        for b in &blocks {
            if b.data.len() != size(b.nrows, b.ncols)? {
                return Err(Error::Shape("a block's data must hold nrows*ncols numbers"));
            }
            all_finite(&b.data)?;
            if b.shift > b.ncols {
                return Err(Error::Shape("shift larger than the number of columns of a block"));
            }
            // columns of earlier blocks that this block doesn't reach would be lost
            let end = cols.checked_add(b.ncols).ok_or(Error::TooLarge)?;
            if end < reach {
                return Err(Error::Shape("a block ends before the one above it"));
            }
            reach = end;
            rows = size(1, rows.checked_add(b.nrows).ok_or(Error::TooLarge)?)?;
            cols = size(1, cols + b.shift)?;
        }
        if rows != cols || reach != cols {
            return Err(Error::Shape("the blocks don't make up a square matrix"));
        }
        Ok(AbdMatrix { n: rows, blocks })
    }
}

impl LinOp for AbdMatrix {
    fn order(&self) -> usize {
        self.n
    }
    fn entries(&self, f: &mut dyn FnMut(usize, usize, f64), stop: &mut dyn FnMut(usize) -> Result<()>) -> Result<()> {
        let (mut r, mut c) = (0, 0);
        for b in &self.blocks {
            for i in 0..b.nrows {
                stop(b.ncols + 1)?;
                (0..b.ncols).for_each(|j| f(r + i, c + j, b.data[i * b.ncols + j]));
            }
            r += b.nrows;
            c += b.shift;
        }
        Ok(())
    }
}

/// One stage: `rows` equations on `cols` unknowns, the first `elim` eliminated. The equations left over are only on
/// their way to the next stage, so they aren't kept.
#[derive(Debug, Clone)]
struct Stage {
    /// global index of the first unknown, and of the first equation place
    at: usize,
    rows: usize,
    cols: usize,
    elim: usize,
    /// the pivot rows, elim by cols; left of the diagonal their multipliers
    u: Vec<f64>,
    /// the multipliers of the other rows, rows - elim by elim, row after row
    l: Vec<f64>,
    piv: Vec<usize>,
}

impl Stage {
    /// Multiplier of the equation at place r > j for pivot j.
    #[inline]
    fn mult(&self, r: usize, j: usize) -> f64 {
        if r < self.elim {
            self.u[r * self.cols + j]
        } else {
            self.l[(r - self.elim) * self.elim + j]
        }
    }
}

/// O(sum of shift (rows + ncols)) numbers, rows <= ncols being the equations open at a block.
#[derive(Debug, Clone)]
pub struct AbdLu {
    n: usize,
    stages: Vec<Stage>,
}

impl AbdLu {
    pub fn new(m: &AbdMatrix, cancel: Cancel) -> Result<AbdLu> {
        let mut t = Ticker::new(cancel);
        // the shape alone tells the sizes: refuse before any work
        let (mut open, mut total) = (0usize, 0usize);
        for (k, b) in m.blocks.iter().enumerate() {
            t.tick(1)?;
            open += b.nrows;
            // more equations than unknowns so far, or too few for the columns that end here: singular
            if open < b.shift || open > b.ncols {
                return Err(Error::Structure { block: k });
            }
            size(open, b.ncols)?;
            total = size(1, total + size(b.shift, b.ncols + open)?)?;
            open -= b.shift;
        }
        let mut stages: Vec<Stage> = Vec::new();
        stages.try_reserve_exact(m.blocks.len()).map_err(|_| Error::TooLarge)?;
        let mut at = 0;
        // `a`: the equations not used as pivots so far, `rows` by `cols` on the columns from `at`
        let (mut a, mut rows, mut cols): (Vec<f64>, usize, usize) = (Vec::new(), 0, 0);
        for b in &m.blocks {
            let elim = b.shift;
            t.tick(1 + b.data.len())?;
            if b.ncols > cols && rows > 0 {
                t.tick(rows * b.ncols)?;
                let mut wide = zeros(size(rows, b.ncols)?)?;
                for r in 0..rows {
                    wide[r * b.ncols..][..cols].copy_from_slice(&a[r * cols..(r + 1) * cols]);
                }
                a = wide;
            }
            cols = b.ncols;
            rows += b.nrows;
            a.try_reserve(b.data.len()).map_err(|_| Error::TooLarge)?;
            a.extend_from_slice(&b.data);
            if elim == 0 {
                continue;
            }
            let mut piv = filled(elim, 0usize)?;
            for j in 0..elim {
                t.tick(1 + (rows - j) * (cols - j))?;
                let mut p = j;
                for r in j + 1..rows {
                    if a[r * cols + j].abs() > a[p * cols + j].abs() {
                        p = r;
                    }
                }
                if a[p * cols + j] == 0.0 {
                    return Err(zero_pivot(&a, at + j));
                }
                piv[j] = p;
                if p != j {
                    for c in j..cols {
                        a.swap(j * cols + c, p * cols + c);
                    }
                }
                let (top, low) = a.split_at_mut((j + 1) * cols);
                let pr = &top[j * cols + j..];
                for row in low.chunks_exact_mut(cols) {
                    let l = row[j] / pr[0];
                    row[j] = l;
                    if l != 0.0 {
                        for (y, x) in row[j + 1..].iter_mut().zip(&pr[1..]) {
                            *y -= l * x;
                        }
                    }
                }
            }
            fits(&a)?;
            let (lrows, lcols) = (rows - elim, cols - elim);
            let (mut l, mut left) = (zeros(lrows * elim)?, zeros(lrows * lcols)?);
            for r in 0..lrows {
                let row = &a[(elim + r) * cols..][..cols];
                l[r * elim..(r + 1) * elim].copy_from_slice(&row[..elim]);
                left[r * lcols..(r + 1) * lcols].copy_from_slice(&row[elim..]);
            }
            let u = copied(&a[..elim * cols])?;
            stages.push(Stage { at, rows, cols, elim, u, l, piv });
            at += elim;
            (a, rows, cols) = (left, lrows, lcols);
        }
        Ok(AbdLu { n: m.n, stages })
    }

    pub fn det(&self) -> Det {
        let mut d = Det::one();
        for s in &self.stages {
            for j in 0..s.elim {
                d.mul(s.u[j * s.cols + j]);
                if s.piv[j] != j {
                    d.negate();
                }
            }
        }
        d
    }
}

impl Factor for AbdLu {
    fn order(&self) -> usize {
        self.n
    }
    fn solve(&self, b: &mut [f64], trans: Trans, cancel: Cancel) -> Result<()> {
        columns(self.n, b)?;
        all_finite(b)?;
        let mut t = Ticker::new(cancel);
        for x in b.chunks_exact_mut(self.n.max(1)) {
            match trans {
                Trans::No => {
                    for s in &self.stages {
                        t.tick(s.u.len() + s.l.len())?;
                        // at places at.. stand the left over rows, then this block's
                        let y = &mut x[s.at..s.at + s.rows];
                        for j in 0..s.elim {
                            y.swap(j, s.piv[j]);
                            for r in j + 1..s.rows {
                                y[r] -= s.mult(r, j) * y[j];
                            }
                        }
                    }
                    for s in self.stages.iter().rev() {
                        t.tick(s.u.len() + s.l.len())?;
                        for j in (0..s.elim).rev() {
                            let row = &s.u[j * s.cols + j..(j + 1) * s.cols];
                            let y = &mut x[s.at + j..];
                            let d: f64 = row[1..].iter().zip(&y[1..]).map(|(a, y)| a * y).sum();
                            y[0] = (y[0] - d) / row[0];
                        }
                    }
                }
                Trans::Yes => {
                    for s in &self.stages {
                        t.tick(s.u.len() + s.l.len())?;
                        for j in 0..s.elim {
                            let row = &s.u[j * s.cols + j..(j + 1) * s.cols];
                            let y = &mut x[s.at + j..];
                            y[0] /= row[0];
                            let f = y[0];
                            for (y, a) in y[1..].iter_mut().zip(&row[1..]) {
                                *y -= f * a;
                            }
                        }
                    }
                    for s in self.stages.iter().rev() {
                        t.tick(s.u.len() + s.l.len())?;
                        let y = &mut x[s.at..s.at + s.rows];
                        for j in (0..s.elim).rev() {
                            for r in j + 1..s.rows {
                                y[j] -= s.mult(r, j) * y[r];
                            }
                            y.swap(j, s.piv[j]);
                        }
                    }
                }
            }
        }
        fits(b)
    }
}
