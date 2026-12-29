//! Block tridiagonal systems, also with corner blocks.
use crate::band::BandMatrix;
use crate::dense::{Checked, DenseLu};
use crate::error::*;
use crate::num::{columns, frexp, scale_in, scale_out, solve_checked, Factor, LinOp, Trans};

/// 2^26, about eps^(-1/2): more growth would cost more than half the digits.
const GROWTH_LIMIT: f64 = 67108864.0;

/// nb block rows of order m; block row i is lower[i], diag[i], upper[i] in block columns i-1, i, i+1.
/// Every block is stored column after column. lower[0] and upper[nb-1] couple the ends when `cyclic`, else must be 0.
#[derive(Debug, Clone, PartialEq)]
pub struct BlockTri {
    nb: usize,
    m: usize,
    lower: Vec<f64>,
    diag: Vec<f64>,
    upper: Vec<f64>,
    cyclic: bool,
}

impl BlockTri {
    pub fn new(
        nb: usize,
        m: usize,
        lower: Vec<f64>,
        diag: Vec<f64>,
        upper: Vec<f64>,
        cyclic: bool,
    ) -> Result<BlockTri> {
        if m == 0 {
            return Err(Error::Shape("the block order must be at least 1"));
        }
        let mm = size(m, m)?;
        let len = size(nb, mm)?;
        if lower.len() != len || diag.len() != len || upper.len() != len {
            return Err(Error::Shape("lower, diag, upper must hold nb*m*m numbers each"));
        }
        for v in [&lower, &diag, &upper] {
            all_finite(v)?;
        }
        let (mut lower, mut diag, mut upper) = (lower, diag, upper);
        if !cyclic && nb > 0 {
            if let Some(k) = lower[..mm].iter().position(|v| *v != 0.0) {
                return Err(Error::UnusedNonzero { row: k % m, col: k / m });
            }
            if let Some(k) = upper[len - mm..].iter().position(|v| *v != 0.0) {
                return Err(Error::UnusedNonzero { row: k % m, col: k / m });
            }
        }
        // one or two block rows: corners fall on other blocks; add them there
        let add = |to: &mut [f64], from: &mut [f64]| {
            for (t, f) in to.iter_mut().zip(from.iter_mut()) {
                *t += std::mem::take(f);
            }
        };
        if cyclic && nb == 1 {
            add(&mut diag, &mut lower);
            add(&mut diag, &mut upper);
        } else if cyclic && nb == 2 {
            add(&mut upper[..mm], &mut lower[..mm]);
            add(&mut lower[mm..], &mut upper[mm..]);
        }
        for v in [&lower, &diag, &upper] {
            fits(v)?;
        }
        Ok(BlockTri { nb, m, lower, diag, upper, cyclic: cyclic && nb > 2 })
    }

    /// As an ordinary band matrix (not cyclic), for `BandLu`.
    pub fn to_band(&self) -> Result<BandMatrix> {
        if self.cyclic {
            return Err(Error::Shape("a cyclic matrix isn't banded"));
        }
        let n = self.nb * self.m;
        let k = if self.nb > 1 { 2 * self.m - 1 } else { self.m - 1 };
        let mut b = BandMatrix::zeros(n, n, k, k)?;
        let mut bad = Ok(());
        self.entries(&mut |i, j, v| bad = bad.and(b.set(i, j, v)), &mut |_| Ok(()))?;
        bad?;
        Ok(b)
    }
}

impl LinOp for BlockTri {
    fn order(&self) -> usize {
        self.nb * self.m
    }
    fn entries(&self, f: &mut dyn FnMut(usize, usize, f64), stop: &mut dyn FnMut(usize) -> Result<()>) -> Result<()> {
        let (nb, m) = (self.nb, self.m);
        for i in 0..nb {
            stop(3 * m * m)?;
            for (blocks, up, here) in [
                (&self.lower, nb - 1, i > 0 || self.cyclic),
                (&self.diag, 0, true),
                (&self.upper, 1, i + 1 < nb || self.cyclic),
            ] {
                if !here {
                    continue;
                }
                let j = (i + up) % nb;
                for (k, &v) in blocks[i * m * m..(i + 1) * m * m].iter().enumerate() {
                    f(i * m + k % m, j * m + k / m, v);
                }
            }
        }
        Ok(())
    }
}

/// c -= a b for column-major m by m blocks (b, c with any number of columns).
fn sub_mul(m: usize, a: &[f64], b: &[f64], c: &mut [f64]) {
    for (bc, cc) in b.chunks_exact(m).zip(c.chunks_exact_mut(m)) {
        for (&f, ac) in bc.iter().zip(a.chunks_exact(m)) {
            for (y, x) in cc.iter_mut().zip(ac) {
                *y -= f * x;
            }
        }
    }
}

/// c -= a' b
fn sub_mul_t(m: usize, a: &[f64], b: &[f64], c: &mut [f64]) {
    for (bc, cc) in b.chunks_exact(m).zip(c.chunks_exact_mut(m)) {
        for (y, ac) in cc.iter_mut().zip(a.chunks_exact(m)) {
            *y -= ac.iter().zip(bc).map(|(a, b)| a * b).sum::<f64>();
        }
    }
}

/// [`sub_mul`] column by column, asking before each: a large block takes long.
fn sub_mul_ticked(m: usize, a: &[f64], b: &[f64], c: &mut [f64], t: &mut Ticker) -> Result<()> {
    for (bc, cc) in b.chunks_exact(m).zip(c.chunks_exact_mut(m)) {
        t.tick(m * m)?;
        sub_mul(m, a, bc, cc);
    }
    Ok(())
}

fn transposed(m: usize, a: &[f64]) -> Result<Vec<f64>> {
    let mut t = zeros(m * m)?;
    for (k, &v) in a.iter().enumerate() {
        t[k / m + k % m * m] = v;
    }
    Ok(t)
}

fn norm_inf(m: usize, a: &[f64]) -> f64 {
    (0..m).map(|r| a[r..].iter().step_by(m).map(|v| v.abs()).sum::<f64>()).fold(0.0, f64::max)
}

/// Block LU: L[i] = lower[i] U[i-1]^-1, U[i] = diag[i] - L[i] upper[i-1], each U[i] factored with partial pivoting.
#[derive(Debug, Clone)]
pub struct BlockTriLu {
    m: usize,
    l: Vec<f64>,
    u: Vec<DenseLu>,
    upper: Vec<f64>,
    growth: f64,
}

impl BlockTriLu {
    pub fn new(a: &BlockTri, cancel: Cancel) -> Result<BlockTriLu> {
        if a.cyclic {
            return Err(Error::Shape("use BlockCyclicLu for a cyclic matrix"));
        }
        Self::leading(a, a.nb, cancel)
    }

    /// The first nb block rows and columns.
    fn leading(a: &BlockTri, nb: usize, cancel: Cancel) -> Result<BlockTriLu> {
        let (m, mm) = (a.m, a.m * a.m);
        let mut l = zeros(size(nb, mm)?)?;
        let mut u: Vec<DenseLu> = Vec::new();
        u.try_reserve_exact(nb).map_err(|_| Error::TooLarge)?;
        let mut t = Ticker::new(cancel);
        let (mut lmax, mut umax, mut amax, mut inner) = (1.0f64, 0.0f64, 0.0f64, 1.0f64);
        for i in 0..nb {
            t.tick(mm)?;
            let mut d = copied(&a.diag[i * mm..(i + 1) * mm])?;
            for v in [&a.lower, &a.diag, &a.upper] {
                amax = amax.max(norm_inf(m, &v[i * mm..(i + 1) * mm]));
            }
            if i > 0 {
                // L U = A  <=>  U' L' = A'
                let mut lt = transposed(m, &a.lower[i * mm..(i + 1) * mm])?;
                for col in lt.chunks_exact_mut(m) {
                    t.tick(mm)?;
                    u[i - 1].solve(col, Trans::Yes);
                }
                let li = transposed(m, &lt)?;
                sub_mul_ticked(m, &li, &a.upper[(i - 1) * mm..i * mm], &mut d, &mut t)?;
                lmax = lmax.max(norm_inf(m, &li));
                l[i * mm..(i + 1) * mm].copy_from_slice(&li);
            }
            fits(&d)?;
            umax = umax.max(norm_inf(m, &d));
            let f = match DenseLu::new(m, d, &mut t) {
                Ok(f) => f,
                Err(Error::ZeroPivot { .. }) => return Err(Error::SingularBlock { block: i }),
                Err(e) => return Err(e),
            };
            inner = inner.max(f.growth);
            u.push(f);
        }
        fits(&l)?;
        // a row sum beyond the range would make the quotient 0
        fits(&[amax])?;
        let growth = if amax > 0.0 { lmax * (umax / amax) * inner } else { 1.0 };
        if !(growth <= GROWTH_LIMIT) {
            return Err(Error::Growth { growth });
        }
        Ok(BlockTriLu { m, l, u, upper: copied(&a.upper[..nb * mm])?, growth })
    }

    /// max(1, max|L_i|) max|U_i| / max|A_i| in infinity-norms of blocks, times the largest growth inside a diagonal block:
    /// max(1, largest entry of its upper triangular factor / largest entry of U_i). At most 2^26.
    /// It is relative to the largest block: beside a block much larger than the others it can be small although digits were lost.
    pub fn growth(&self) -> f64 {
        self.growth
    }
}

impl Factor for BlockTriLu {
    fn order(&self) -> usize {
        self.m * self.u.len()
    }
    fn solve(&self, b: &mut [f64], trans: Trans, cancel: Cancel) -> Result<()> {
        let (m, mm, nb) = (self.m, self.m * self.m, self.u.len());
        columns(nb * m, b)?;
        all_finite(b)?;
        let mut t = Ticker::new(cancel);
        for x in b.chunks_exact_mut((nb * m).max(1)) {
            match trans {
                Trans::No => {
                    for i in 1..nb {
                        t.tick(mm)?;
                        let (a, c) = x.split_at_mut(i * m);
                        sub_mul(m, &self.l[i * mm..(i + 1) * mm], &a[(i - 1) * m..], &mut c[..m]);
                    }
                    for i in (0..nb).rev() {
                        t.tick(2 * mm)?;
                        let (a, c) = x.split_at_mut((i + 1) * m);
                        if i + 1 < nb {
                            sub_mul(m, &self.upper[i * mm..(i + 1) * mm], &c[..m], &mut a[i * m..]);
                        }
                        self.u[i].solve(&mut a[i * m..], Trans::No);
                    }
                }
                Trans::Yes => {
                    for i in 0..nb {
                        t.tick(2 * mm)?;
                        let (a, c) = x.split_at_mut(i * m);
                        if i > 0 {
                            sub_mul_t(m, &self.upper[(i - 1) * mm..i * mm], &a[(i - 1) * m..], &mut c[..m]);
                        }
                        self.u[i].solve(&mut c[..m], Trans::Yes);
                    }
                    for i in (1..nb).rev() {
                        t.tick(mm)?;
                        let (a, c) = x.split_at_mut(i * m);
                        sub_mul_t(m, &self.l[i * mm..(i + 1) * mm], &c[..m], &mut a[(i - 1) * m..]);
                    }
                }
            }
        }
        fits(b)
    }
}

/// Block tridiagonal with corner blocks: the last block row and column are the border.
/// `solve` refines and measures, as for [`crate::BorderedLu`]: a right answer or `Growth`.
#[derive(Debug, Clone)]
pub struct BlockCyclicLu {
    m: usize,
    t: BlockTriLu,
    /// T^-1 E, column after column
    x: Vec<f64>,
    /// the blocks of the last row in the first and the last block column of T, column-major
    first: Vec<f64>,
    last: Vec<f64>,
    s: Checked,
    a: BlockTri,
    /// exponent of the largest entry
    top: i64,
}

impl BlockCyclicLu {
    /// Takes cyclic matrices and others; needs nb >= 1.
    pub fn new(a: &BlockTri, cancel: Cancel) -> Result<BlockCyclicLu> {
        let (nb, m, mm) = (a.nb, a.m, a.m * a.m);
        if nb == 0 {
            return Err(Error::Shape("no blocks"));
        }
        let k = nb - 1;
        let mut ticks = Ticker::new(cancel);
        let t = BlockTriLu::leading(a, k, cancel)?;
        let n = k * m;
        let mut x = zeros(size(n, m)?)?;
        let (mut first, mut last) = (zeros(mm)?, zeros(mm)?);
        let mut s = copied(&a.diag[k * mm..])?;
        // -(the absolute values of the terms of s), added up
        let mut w = copied(&s)?;
        w.iter_mut().for_each(|v| *v = -v.abs());
        if k > 0 {
            for c in 0..m {
                x[c * n..c * n + m].copy_from_slice(&a.lower[c * m..(c + 1) * m]);
                for r in 0..m {
                    x[(c + 1) * n - m + r] += a.upper[(k - 1) * mm + c * m + r];
                }
            }
            t.solve(&mut x, Trans::No, cancel)?;
            first.copy_from_slice(&a.upper[k * mm..]);
            last.copy_from_slice(&a.lower[k * mm..]);
            for c in 0..m {
                ticks.tick(4 * mm)?;
                let xc = &x[c * n..(c + 1) * n];
                sub_mul(m, &first, &xc[..m], &mut s[c * m..(c + 1) * m]);
                sub_mul(m, &last, &xc[n - m..], &mut s[c * m..(c + 1) * m]);
                let abs = |v: &[f64]| v.iter().map(|x| x.abs()).collect::<Vec<f64>>();
                sub_mul(m, &abs(&first), &abs(&xc[..m]), &mut w[c * m..(c + 1) * m]);
                sub_mul(m, &abs(&last), &abs(&xc[n - m..]), &mut w[c * m..(c + 1) * m]);
            }
        }
        w.iter_mut().for_each(|v| *v = -*v);
        let s = Checked::new(m, s, &w, &mut ticks)?;
        let amax = [&a.lower, &a.diag, &a.upper].into_iter().flatten().fold(0.0f64, |m, v| m.max(v.abs()));
        Ok(BlockCyclicLu { m, t, x, first, last, s, a: a.clone(), top: frexp(amax).1 })
    }

    /// One column by the factors alone.
    fn eliminate(&self, col: &mut [f64], trans: Trans, cancel: Cancel) -> Result<()> {
        let (n, m) = (self.t.order(), self.m);
        let (top, y) = col.split_at_mut(n);
        if n == 0 {
            self.s.solve(y, trans);
            return fits(y);
        }
        match trans {
            Trans::No => {
                self.t.solve(top, Trans::No, cancel)?;
                sub_mul(m, &self.first, &top[..m], y);
                sub_mul(m, &self.last, &top[n - m..], y);
                self.s.solve(y, Trans::No);
                for (c, &v) in y.iter().enumerate() {
                    for (t, x) in top.iter_mut().zip(&self.x[c * n..(c + 1) * n]) {
                        *t -= v * x;
                    }
                }
            }
            Trans::Yes => {
                for (c, v) in y.iter_mut().enumerate() {
                    *v -= top.iter().zip(&self.x[c * n..(c + 1) * n]).map(|(a, b)| a * b).sum::<f64>();
                }
                self.s.solve(y, Trans::Yes);
                fits(y)?;
                sub_mul_t(m, &self.first, y, &mut top[..m]);
                sub_mul_t(m, &self.last, y, &mut top[n - m..]);
                fits(top)?;
                self.t.solve(top, Trans::Yes, cancel)?;
            }
        }
        fits(col)
    }

    /// As [`crate::BorderedLu::small_rcond`].
    pub fn small_rcond(&self) -> f64 {
        self.s.rcond
    }
}

impl Factor for BlockCyclicLu {
    fn order(&self) -> usize {
        self.t.order() + self.m
    }
    fn solve(&self, b: &mut [f64], trans: Trans, cancel: Cancel) -> Result<()> {
        let (n, m) = (self.t.order(), self.m);
        columns(n + m, b)?;
        all_finite(b)?;
        for col in b.chunks_exact_mut(n + m) {
            let k = scale_in(col, |_| 1.0, self.top);
            solve_checked(&self.a, &|x| self.eliminate(x, trans, cancel), col, trans, cancel)?;
            scale_out(col, |_| 1.0, k);
        }
        fits(b)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The factors alone, before refinement hides a wrong sign or a wrong block.
    #[test]
    fn elimination_without_refinement() {
        let (nb, m) = (4, 2);
        let v = |k: usize, d: f64| (0..nb * m * m).map(|i| ((i * k) % 7) as f64 / 8.0 - 0.375 + if i % 4 % 3 == 0 { d } else { 0.0 }).collect();
        let a = BlockTri::new(nb, m, v(3, 0.0), v(4, 2.0), v(5, 0.0), true).unwrap();
        let f = BlockCyclicLu::new(&a, &no_cancel).unwrap();
        for trans in [Trans::No, Trans::Yes] {
            let x: Vec<f64> = (0..nb * m).map(|i| i as f64 - 2.5).collect();
            let mut y = vec![0.0; nb * m];
            a.entries(&mut |i, j, v| if trans == Trans::No { y[i] += v * x[j] } else { y[j] += v * x[i] }, &mut |_| Ok(())).unwrap();
            f.eliminate(&mut y, trans, &no_cancel).unwrap();
            assert!(x.iter().zip(&y).all(|(x, y)| (x - y).abs() < 1e-12), "{y:?}");
        }
    }
}
