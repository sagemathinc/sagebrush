//! Band matrices with a border, arrow matrices, band plus low rank.
use crate::band::BandMatrix;
use crate::dense::Checked;
use crate::error::*;
use crate::lu::{BandLu, Boost, Boosting};
use crate::num::{columns, scale_in, scale_out, scaling, solve_checked, Factor, LinOp, Refined, Trans};

/// [B E; F G]: B banded of order n, E n by p (column after column), F p by n (row after row), G p by p (column after column).
#[derive(Debug, Clone)]
pub struct BorderedMatrix {
    b: BandMatrix,
    p: usize,
    e: Vec<f64>,
    f: Vec<f64>,
    g: Vec<f64>,
}

impl BorderedMatrix {
    pub fn new(b: BandMatrix, p: usize, e: Vec<f64>, f: Vec<f64>, g: Vec<f64>) -> Result<BorderedMatrix> {
        let n = b.cols();
        if b.rows() != n {
            return Err(Error::Shape("the band part isn't square"));
        }
        if e.len() != size(n, p)? || f.len() != size(n, p)? || g.len() != size(p, p)? {
            return Err(Error::Shape("E, F, G must hold n*p, p*n, p*p numbers"));
        }
        size(1, n + p)?;
        all_finite(&e)?;
        all_finite(&f)?;
        all_finite(&g)?;
        Ok(BorderedMatrix { b, p, e, f, g })
    }
    /// diag(r) A diag(c)
    fn scaled(&self, r: &[f64], c: &[f64], t: &mut Ticker) -> Result<BorderedMatrix> {
        let (n, p) = (self.b.cols(), self.p);
        let mut b = BandMatrix::zeros(n, n, self.b.kl(), self.b.ku())?;
        for j in 0..n {
            let (lo, col) = self.b.col(j);
            t.tick(1 + col.len())?;
            for (k, v) in col.iter().enumerate() {
                b.set(lo + k, j, v * r[lo + k] * c[j])?;
            }
        }
        let (mut e, mut f, mut g) = (copied(&self.e)?, copied(&self.f)?, copied(&self.g)?);
        for k in 0..p {
            for i in 0..n {
                t.tick(2)?;
                e[k * n + i] = e[k * n + i] * r[i] * c[n + k];
                f[k * n + i] = f[k * n + i] * r[n + k] * c[i];
            }
            for i in 0..p {
                g[k * p + i] = g[k * p + i] * r[n + i] * c[n + k];
            }
        }
        BorderedMatrix::new(b, p, e, f, g)
    }
    /// An arrow matrix: diagonal d with p border columns E and rows F.
    pub fn arrow(d: &[f64], p: usize, e: Vec<f64>, f: Vec<f64>, g: Vec<f64>) -> Result<BorderedMatrix> {
        let mut b = BandMatrix::zeros(d.len(), d.len(), 0, 0)?;
        for (i, &v) in d.iter().enumerate() {
            b.set(i, i, v).map_err(|_| Error::NonFinite { index: i })?;
        }
        BorderedMatrix::new(b, p, e, f, g)
    }
}

impl LinOp for BorderedMatrix {
    fn order(&self) -> usize {
        self.b.cols() + self.p
    }
    fn entries(&self, f: &mut dyn FnMut(usize, usize, f64), stop: &mut dyn FnMut(usize) -> Result<()>) -> Result<()> {
        self.b.entries(f, stop)?;
        let n = self.b.cols();
        for c in 0..self.p {
            for i in 0..n {
                stop(2)?;
                f(i, n + c, self.e[c * n + i]);
                f(n + c, i, self.f[c * n + i]);
            }
            for i in 0..self.p {
                f(n + i, n + c, self.g[c * self.p + i]);
            }
        }
        Ok(())
    }
}

/// Block elimination with a checked small matrix; tiny pivots of B are raised and corrected (SPEC.md).
/// B^-1 may be large although the whole matrix is good, so `solve` refines and measures: a right answer or `Growth`.
#[derive(Debug, Clone)]
pub struct BorderedLu {
    n: usize,
    p: usize,
    lu: BandLu,
    boosts: Vec<Boost>,
    /// row and column scales, powers of two
    r: Vec<f64>,
    c: Vec<f64>,
    /// B'^-1 [E, -tau e_row]
    x: Vec<f64>,
    /// the scaled matrix
    a: BorderedMatrix,
    s: Checked,
}

impl BorderedLu {
    pub fn new(a: &BorderedMatrix, cancel: Cancel) -> Result<BorderedLu> {
        let (n, p) = (a.b.cols(), a.p);
        let mut t = Ticker::new(cancel);
        let (rs, cs) = scaling(a, &mut t)?;
        let a = a.scaled(&rs, &cs, &mut t)?;
        // the rows' largest entries, near 1 except in rows of zeros
        let mut scale = zeros(n)?;
        for j in 0..n {
            let (lo, c) = a.b.col(j);
            for (s, v) in scale[lo..].iter_mut().zip(c) {
                *s = s.max(v.abs());
            }
        }
        for (i, v) in a.e.iter().enumerate() {
            scale[i % n] = scale[i % n].max(v.abs());
        }
        let try_with = |tol: f64| {
            let mut bo = Boosting { scale: &scale, tol, max: p, done: Vec::new() };
            BandLu::factor(&a.b, Some(&mut bo), cancel).map(|lu| (lu, bo.done))
        };
        let (lu, boosts) = match try_with(f64::EPSILON.sqrt()) {
            Err(Error::TooManyTinyPivots) => try_with(8.0 * f64::EPSILON)?,
            r => r?,
        };
        let q = p + boosts.len();
        let mut x = zeros(size(n, q)?)?;
        x[..n * p].copy_from_slice(&a.e);
        for (k, &(row, _, tau)) in boosts.iter().enumerate() {
            x[(p + k) * n + row] = -tau;
        }
        lu.solve_unchecked(&mut x, Trans::No, cancel)?;
        fits(&x)?;
        // S = [G 0; 0 -1] - [F; e_col'] X
        let mut s = zeros(size(q, q)?)?;
        let mut w = zeros(size(q, q)?)?;
        for c in 0..q {
            let xc = &x[c * n..(c + 1) * n];
            for r in 0..p {
                t.tick(n)?;
                let dot: f64 = a.f[r * n..(r + 1) * n].iter().zip(xc).map(|(f, x)| f * x).sum();
                let g = if c < p { a.g[c * p + r] } else { 0.0 };
                s[c * q + r] = g - dot;
                w[c * q + r] =
                    g.abs() + a.f[r * n..(r + 1) * n].iter().zip(xc).map(|(f, x)| (f * x).abs()).sum::<f64>();
            }
            for (k, &(_, col, _)) in boosts.iter().enumerate() {
                let g = if c == p + k { -1.0f64 } else { 0.0 };
                s[c * q + p + k] = g - xc[col];
                w[c * q + p + k] = g.abs() + xc[col].abs();
            }
        }
        let s = Checked::new(q, s, &w, &mut t)?;
        Ok(BorderedLu { n, p, lu, boosts, r: rs, c: cs, x, a, s })
    }

    /// 1 / | |S^-1| W |, W = the absolute values of the terms of S added up: at rounding level S is lost.
    pub fn small_rcond(&self) -> f64 {
        self.s.rcond
    }

    /// One column of the scaled system by the factors alone; digits are lost when |B^-1 E| is large.
    fn eliminate(&self, col: &mut [f64], trans: Trans, cancel: Cancel) -> Result<()> {
        let (n, p) = (self.n, self.p);
        let f = &self.a.f;
        let dot = |a: &[f64], b: &[f64]| a.iter().zip(b).map(|(a, b)| a * b).sum::<f64>();
        let mut y = zeros(p + self.boosts.len())?;
        let (top, low) = col.split_at_mut(n);
        y[..p].copy_from_slice(low);
        match trans {
            Trans::No => {
                self.lu.solve_unchecked(top, Trans::No, cancel)?;
                for r in 0..p {
                    y[r] -= dot(&f[r * n..(r + 1) * n], top);
                }
                for (k, &(_, c, _)) in self.boosts.iter().enumerate() {
                    y[p + k] = -top[c];
                }
                self.s.solve(&mut y, Trans::No);
                for (c, &v) in y.iter().enumerate() {
                    for (x, m) in top.iter_mut().zip(&self.x[c * n..(c + 1) * n]) {
                        *x -= v * m;
                    }
                }
            }
            Trans::Yes => {
                // S' y = b2 - X' b1, then B'' x = b1 - [F' e_col] y
                for (c, v) in y.iter_mut().enumerate() {
                    *v -= dot(&self.x[c * n..(c + 1) * n], top);
                }
                self.s.solve(&mut y, Trans::Yes);
                for r in 0..p {
                    for (x, m) in top.iter_mut().zip(&f[r * n..(r + 1) * n]) {
                        *x -= y[r] * m;
                    }
                }
                for (k, &(_, c, _)) in self.boosts.iter().enumerate() {
                    top[c] -= y[p + k];
                }
                self.lu.solve_unchecked(top, Trans::Yes, cancel)?;
            }
        }
        low.copy_from_slice(&y[..p]);
        fits(col)
    }

    /// How many pivots of the band part were raised.
    pub fn boosted(&self) -> usize {
        self.boosts.len()
    }
}

impl Factor for BorderedLu {
    fn order(&self) -> usize {
        self.n + self.p
    }
    fn solve(&self, b: &mut [f64], trans: Trans, cancel: Cancel) -> Result<()> {
        let (n, p) = (self.n, self.p);
        columns(n + p, b)?;
        all_finite(b)?;
        let mut t = Ticker::new(cancel);
        let (pre, post) = if trans == Trans::No { (&self.r, &self.c) } else { (&self.c, &self.r) };
        for col in b.chunks_exact_mut((n + p).max(1)) {
            t.tick(n * (p + self.boosts.len() + 1))?;
            let k = scale_in(col, |i| pre[i], 0);
            solve_checked(&self.a, &|x| self.eliminate(x, trans, cancel), col, trans, cancel)?;
            scale_out(col, |i| post[i], k);
        }
        fits(b)
    }
}

/// (B + U V') x = b through [B U; V' -I]; U and V are n by p, column after column.
#[derive(Debug, Clone)]
pub struct LowRankLu {
    a: BorderedMatrix,
    lu: BorderedLu,
}

impl LowRankLu {
    pub fn new(b: BandMatrix, p: usize, u: Vec<f64>, v: Vec<f64>, cancel: Cancel) -> Result<LowRankLu> {
        let mut g = zeros(size(p, p)?)?;
        (0..p).for_each(|i| g[i * p + i] = -1.0);
        let a = BorderedMatrix::new(b, p, u, v, g)?;
        let lu = BorderedLu::new(&a, cancel)?;
        Ok(LowRankLu { a, lu })
    }

    pub fn small_rcond(&self) -> f64 {
        self.lu.small_rcond()
    }

    /// Refined solution; berr is that of the bordered system, relative to |B||x| + |U||y| + |b| and |V'||x| + |y|, y = V'x.
    pub fn solve_refined(&self, b: &[f64], trans: Trans, cancel: Cancel) -> Result<Refined> {
        let (n, p) = (self.lu.n, self.lu.p);
        let k = columns(n, b)?;
        let mut wide = zeros(size(n + p, k)?)?;
        for c in 0..k {
            wide[c * (n + p)..][..n].copy_from_slice(&b[c * n..(c + 1) * n]);
        }
        let mut r = crate::num::solve_refined(&self.a, &self.lu, &wide, trans, cancel)?;
        for c in 0..k {
            r.x.copy_within(c * (n + p)..c * (n + p) + n, c * n);
        }
        r.x.truncate(k * n);
        Ok(r)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The factors alone, before refinement hides a wrong sign: B tridiagonal with a zero row (one raised pivot), p = 2.
    #[test]
    fn elimination_without_refinement() {
        let (n, p) = (6, 2);
        let mut b = BandMatrix::zeros(n, n, 1, 1).unwrap();
        for i in (0..n).filter(|i| *i != 2) {
            for j in i.saturating_sub(1)..n.min(i + 2) {
                b.set(i, j, if i == j { 0.75 } else { 0.25 + (i + 2 * j) as f64 / 64.0 }).unwrap();
            }
        }
        let v = |k: usize| (0..n * p).map(|i| ((i * k) % 7) as f64 / 8.0 - 0.375).collect::<Vec<_>>();
        let a = BorderedMatrix::new(b, p, v(3), v(5), vec![0.5, -0.25, 0.125, 0.75]).unwrap();
        let f = BorderedLu::new(&a, &no_cancel).unwrap();
        assert_eq!(f.boosted(), 1);
        for trans in [Trans::No, Trans::Yes] {
            let x: Vec<f64> = (0..n + p).map(|i| i as f64 - 2.5).collect();
            let mut y = vec![0.0; n + p];
            f.a.entries(&mut |i, j, v| if trans == Trans::No { y[i] += v * x[j] } else { y[j] += v * x[i] }, &mut |_| Ok(())).unwrap();
            f.eliminate(&mut y, trans, &no_cancel).unwrap();
            assert!(x.iter().zip(&y).all(|(x, y)| (x - y).abs() < 1e-12), "{y:?}");
        }
    }
}
