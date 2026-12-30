//! The Hessian and its Cholesky factor, and the pair (J, R) that the method carries.
//! [SS] = Schmelzer & Stoll 2026, [H] = Higham 2008, [E] = EmbQP 2020: see PROVENANCE.md.

use crate::dw::{Acc, Accs};
use crate::num::{axpy, axpys, dot, dots, exponent, ldexp, norm, EPS};
use crate::{outside, poll, Cancel, Error, MAX_ABS, MIN_ABS};

/// Columns handled at a time.
pub(crate) const BLOCK: usize = 64;
/// Largest g_jj (G^-1)_jj accepted: a residual in doubled precision carries no more. SPEC.md, "Condition".
const MAX_CONDITION: f64 = 1e24;

/// The matrix G of the objective, n x n by columns.
#[derive(Clone, Copy, Debug)]
pub enum Hessian<'a> {
    /// G itself. Only its symmetric part (G + G')/2 enters x'Gx; G must agree with it up to rounding.
    Matrix(&'a [f64]),
    /// The lower triangular L with G = L L'; entries above the diagonal are not read. Refused as `NotPositiveDefinite` when L L' is
    /// singular up to what doubled precision carries: g_jj (G^-1)_jj above 1e24 for some j (a condition of L of 1e12 or more, its rows scaled to length 1).
    Factor(&'a [f64]),
}

/// G factored once: J0 with J0 J0' = G^-1. Can be used for any number of problems with this G.
pub struct Factored<'a> {
    pub(crate) n: usize,
    pub(crate) hess: Hessian<'a>,
    symmetric: bool,
    /// J0 = L^-T, upper triangular, by columns.
    pub(crate) j0: Vec<f64>,
    /// g_jj
    pub(crate) diag: Vec<f64>,
    /// A power of two near 1 / sqrt(g_jj): the natural unit of x_j.
    pub(crate) unit: Vec<f64>,
    /// sqrt((G^-1)_jj), the row norms of J. Rotating the columns of J does not change them.
    pub(crate) row: Vec<f64>,
    /// The smallest factor, at most 1, that an entry of x meets in G x.
    pub(crate) least: f64,
}

impl std::fmt::Debug for Factored<'_> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Factored {{ n: {} }}", self.n)
    }
}

impl<'a> Factored<'a> {
    /// Checks and factors G; one with g_jj (G^-1)_jj above 1e24 for some j is refused, in either form. Cost: 2/3 n^3 operations for a matrix, 1/3 n^3 for a factor.
    pub fn new(n: usize, hess: Hessian<'a>, cancel: Cancel) -> Result<Factored<'a>, Error> {
        if n > crate::columns::MAX_N {
            return Err(Error::TooLarge);
        }
        let (Hessian::Matrix(g) | Hessian::Factor(g)) = hess;
        if g.len() != n * n {
            return Err(Error::Dimension);
        }
        let mut symmetric = true;
        let mut diag = vec![0.0; n];
        let mut l = vec![0.0; n * n];
        match hess {
            Hessian::Matrix(g) => {
                if g.iter().any(|v| !v.is_finite()) {
                    return Err(Error::NotFinite);
                }
                if g.iter().any(|&v| outside(v)) {
                    return Err(Error::Range);
                }
                let root: Vec<f64> = (0..n).map(|j| g[j * n + j].max(0.0).sqrt()).collect();
                for j in 0..n {
                    poll(cancel)?;
                    diag[j] = g[j * n + j];
                    for i in j..n {
                        let (low, up) = (g[j * n + i], g[i * n + j]);
                        if low != up {
                            if (low - up).abs() > 1e-12 * root[i] * root[j] {
                                return Err(Error::NotSymmetric { row: j, col: i });
                            }
                            symmetric = false;
                        }
                        l[j * n + i] = 0.5 * low + 0.5 * up;
                    }
                }
                cholesky(&mut l, n, cancel)?;
            }
            Hessian::Factor(g) => {
                for j in 0..n {
                    let col = &g[j * n + j..(j + 1) * n];
                    if col.iter().any(|v| !v.is_finite()) {
                        return Err(Error::NotFinite);
                    }
                    if col[0] <= 0.0 {
                        return Err(Error::NotPositiveDefinite { pivot: j });
                    }
                    if col.iter().any(|&v| outside(v) || v.abs() > MAX_ABS.sqrt()) || col[0] < MIN_ABS.sqrt() {
                        return Err(Error::Range);
                    }
                    l[j * n + j..(j + 1) * n].copy_from_slice(col);
                    col.iter().zip(&mut diag[j..]).for_each(|(v, d)| *d += v * v);
                }
            }
        }
        let j0 = inverse_transposed(&l, n, cancel)?;
        // (G^-1)_jj, by columns of J0: after column k that of the leading block of k + 1 rows. A value that isn't a number is refused too
        let mut row = vec![0.0; n];
        for (k, col) in j0.chunks_exact(n.max(1)).enumerate() {
            row.iter_mut().zip(col).for_each(|(s, v)| *s += v * v);
            if !row.iter().zip(&diag).all(|(r, g)| r * g <= MAX_CONDITION) {
                return Err(Error::NotPositiveDefinite { pivot: k });
            }
        }
        row.iter_mut().for_each(|v| *v = v.sqrt());
        let unit = diag.iter().map(|&d| ldexp(1.0, -exponent(d).div_euclid(2))).collect();
        let smallest = |g: &[f64]| g.iter().filter(|v| **v != 0.0).fold(1.0f64, |t, v| t.min(v.abs()));
        let least = match hess {
            Hessian::Matrix(g) => smallest(g),
            // L' x may cancel to 2^-110 of its terms before L comes to it
            Hessian::Factor(_) => smallest(&l).powi(2) * 2f64.powi(-110),
        };
        Ok(Factored { n, hess, symmetric, j0, diag, unit, row, least })
    }

    /// Adds G (x + low) to `out`, in doubled precision.
    pub(crate) fn apply(&self, x: &[f64], low: &[f64], out: &mut Accs, cancel: Cancel) -> Result<(), Error> {
        let n = self.n;
        let poll = |j: usize| if j % BLOCK == 0 { poll(cancel) } else { Ok(()) };
        match self.hess {
            Hessian::Matrix(g) if self.symmetric => {
                for (j, col) in g.chunks_exact(n.max(1)).enumerate() {
                    poll(j)?;
                    out.add_column(col, x[j], low[j]);
                }
            }
            Hessian::Matrix(g) => {
                for (j, col) in g.chunks_exact(n).enumerate() {
                    poll(j)?;
                    out.add_column(col, 0.5 * x[j], 0.5 * low[j]);
                    let mut s = out.0[j];
                    col.iter().enumerate().for_each(|(i, &v)| s.add_product(v, 0.5 * x[i], 0.5 * low[i]));
                    out.0[j] = s;
                }
            }
            Hessian::Factor(l) => {
                for j in 0..n {
                    poll(j)?;
                    let col = &l[j * n + j..(j + 1) * n];
                    let mut s = Acc::default();
                    col.iter().enumerate().for_each(|(i, &v)| s.add_product(v, x[j + i], low[j + i]));
                    let (h, t) = s.pair();
                    // the size counts the terms of both products
                    let more = s.size - h.abs();
                    out.0[j..].iter_mut().zip(col).for_each(|(o, &v)| {
                        o.add_product(v, h, t);
                        o.size += v.abs() * more;
                    });
                }
            }
        }
        Ok(())
    }
}

/// The lower Cholesky factor in place of the lower triangle. Partitioned form, [H] eq. (1); inside a block the
/// algorithm printed before it, by columns of L. A pivot at most n eps g_jj counts as not positive ([H], "Semidefinite
/// matrices": a zero pivot is computed as rounding noise; the size of the tolerance is this pack's choice).
fn cholesky(l: &mut [f64], n: usize, cancel: Cancel) -> Result<(), Error> {
    let limit: Vec<f64> = (0..n).map(|j| n as f64 * EPS * l[j * n + j]).collect();
    for from in (0..n).step_by(BLOCK) {
        let to = (from + BLOCK).min(n);
        for j in from..n {
            if (j - from) % BLOCK == 0 {
                poll(cancel)?;
            }
            // column j -= sum_k l_jk (column k), k in this block and left of j
            let (left, right) = l.split_at_mut(j * n);
            let col = &mut right[j..n];
            let cols: Vec<&[f64]> = (from..j.min(to)).map(|k| &left[k * n + j..(k + 1) * n]).collect();
            let coef: Vec<f64> = cols.iter().map(|c| -c[0]).collect();
            axpys(&coef, &cols, col);
            if j < to {
                if col[0].is_nan() || col[0] <= limit[j] {
                    return Err(Error::NotPositiveDefinite { pivot: j });
                }
                let p = col[0].sqrt();
                col.iter_mut().for_each(|v| *v /= p);
                col[0] = p;
            }
        }
    }
    Ok(())
}

/// L^-T: each column k solves L'x = e_k by back substitution ([H], "Computation", step 2), rows in blocks.
fn inverse_transposed(l: &[f64], n: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let mut inv = vec![0.0; n * n];
    let mut to = n;
    while to > 0 {
        let from = to.saturating_sub(BLOCK);
        for k in from..n {
            // (n^2 / 2 products for each of the block's rows: too long for one poll a block)
            if (k - from) % BLOCK == 0 {
                poll(cancel)?;
            }
            let x = &mut inv[k * n..(k + 1) * n];
            let last = (k + 1).min(to);
            let below = k + 1 - last;
            let cols: Vec<&[f64]> = (from..last).map(|i| &l[i * n + last..i * n + last + below]).collect();
            let sums = dots(&cols, &x[last..last + below]);
            for i in (from..last).rev() {
                let s = sums[i - from] + dot(&l[i * n + i + 1..i * n + last], &x[i + 1..last]);
                x[i] = (((i == k) as u8 as f64) - s) / l[i * n + i];
            }
        }
        to = from;
    }
    Ok(inv)
}

/// J (n x n) and the upper triangular R (k x k) with J'GJ = I and J'A = [R; 0]: [SS] eqs. (10), (11).
/// The columns of A are the normals of the working set, in order.
pub(crate) struct Pair {
    n: usize,
    j: Vec<f64>,
    /// Column c of R has c + 1 entries.
    r: Vec<Vec<f64>>,
}

impl Pair {
    pub fn new(j0: &[f64], n: usize) -> Pair {
        Pair { n, j: j0.to_vec(), r: Vec::new() }
    }

    /// Back to the empty working set, in the memory held.
    pub fn restart(&mut self, j0: &[f64]) {
        self.j.copy_from_slice(j0);
        self.r.clear();
    }

    fn cols(&self) -> Vec<&[f64]> {
        self.j.chunks_exact(self.n.max(1)).collect()
    }

    /// J'v: [SS] eq. (15), [E] eq. (6).
    pub fn project(&self, v: &[f64]) -> Vec<f64> {
        dots(&self.cols(), v)
    }

    /// |J1|'t for t >= 0: the first k columns, absolute values
    pub fn project_abs(&self, k: usize, t: &[f64]) -> Vec<f64> {
        self.cols()[..k].iter().map(|c| c.iter().zip(t).map(|(c, t)| c.abs() * t).sum()).collect()
    }

    /// J[:, from..] d
    pub fn combine(&self, from: usize, d: &[f64]) -> Vec<f64> {
        let mut z = vec![0.0; self.n];
        axpys(d, &self.cols()[from..], &mut z);
        z
    }

    /// R^-1 d, by back substitution on the columns of R.
    pub fn back(&self, d: &mut [f64]) {
        for c in (0..self.r.len()).rev() {
            let col = &self.r[c];
            d[c] /= col[c];
            let t = d[c];
            axpy(-t, &col[..c], &mut d[..c]);
        }
    }

    /// R^-T d, by forward substitution on the columns of R.
    pub fn forward(&self, d: &mut [f64]) {
        for (c, col) in self.r.iter().enumerate() {
            d[c] = (d[c] - dot(&col[..c], &d[..c])) / col[c];
        }
    }

    /// Appends a normal with J'normal = d and z = J2 d2. A Householder reflection of the columns J2: [SS] eqs. (26)-(28),
    /// with the sign that does not cancel (their Remark 6.1). J2 v = J2 d2 - alpha J2 e1 comes free from z.
    pub fn insert(&mut self, d: &[f64], z: &[f64]) {
        let (n, k) = (self.n, self.r.len());
        let mut col = Vec::with_capacity(k + 1); // (no more: these columns are half of n^2)
        col.extend_from_slice(&d[..k]);
        let mut v = d[k..].to_vec();
        if v.len() == 1 {
            col.push(v[0]);
        } else {
            let size = norm(&v);
            let alpha = if v[0] > 0.0 { -size } else { size };
            v[0] -= alpha;
            let half = size * v[0].abs(); // v'v / 2
            let mut w = z.to_vec();
            axpy(-alpha, &self.j[k * n..(k + 1) * n], &mut w);
            for (c, &t) in self.j[k * n..].chunks_exact_mut(n).zip(&v) {
                axpy(-t / half, &w, c);
            }
            col.push(alpha);
        }
        self.r.push(col);
    }

    /// Removes the normal at position p: a chase of symmetric 2 x 2 reflections, [SS] section 6.2, eq. (30);
    /// [E] eqs. (12)-(18).
    pub fn delete(&mut self, p: usize) {
        let n = self.n;
        self.r.remove(p);
        for c in p..self.r.len() {
            let (x, y) = (self.r[c][c], self.r[c][c + 1]);
            let h = x.hypot(y);
            if h > 0.0 {
                let (cs, sn) = (x / h, y / h);
                for col in &mut self.r[c..] {
                    let (a, b) = (col[c], col[c + 1]);
                    col[c] = cs * a + sn * b;
                    col[c + 1] = sn * a - cs * b;
                }
                let (left, right) = self.j.split_at_mut((c + 1) * n);
                for (a, b) in left[c * n..].iter_mut().zip(&mut right[..n]) {
                    (*a, *b) = (cs * *a + sn * *b, sn * *a - cs * *b);
                }
            }
            self.r[c].truncate(c + 1);
        }
    }

    /// Solves G dx - A du = r1, A'dx = r2. With dx = J q the equations become, by [SS] (10) and (11),
    /// q - [R du; 0] = J'r1 and R'q1 = r2. Returns (dx, du, size), size = sqrt(dx'G dx) + |R du|.
    pub fn correct(&self, r1: &[f64], r2: &[f64]) -> (Vec<f64>, Vec<f64>, f64) {
        let mut q = self.project(r1);
        let mut q1 = r2.to_vec();
        self.forward(&mut q1);
        let mut du: Vec<f64> = q1.iter().zip(&q).map(|(a, b)| a - b).collect();
        q[..q1.len()].copy_from_slice(&q1);
        let size = norm(&q) + norm(&du);
        self.back(&mut du);
        (self.combine(0, &q), du, size)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// max |J'GJ - I| and max |J'A - [R; 0]|
    fn defect(p: &Pair, g: &[f64], a: &[Vec<f64>]) -> f64 {
        let n = p.n;
        let mut worst = 0.0f64;
        for (c, col) in p.j.chunks_exact(n).enumerate() {
            let mut gj = vec![0.0; n];
            col.iter().zip(g.chunks_exact(n)).for_each(|(t, gc)| axpy(*t, gc, &mut gj));
            for (i, v) in p.project(&gj).iter().enumerate() {
                worst = worst.max((v - (i == c) as u8 as f64).abs());
            }
        }
        for (c, col) in a.iter().enumerate() {
            for (i, v) in p.project(col).iter().enumerate() {
                worst = worst.max((v - p.r[c].get(i).unwrap_or(&0.0)).abs());
            }
        }
        worst
    }

    #[test]
    fn updates_keep_the_invariants() {
        let mut state = 5u64;
        let mut next = || {
            state = state.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (state >> 40) as f64 / 2f64.powi(24) - 0.5
        };
        for n in [1, 2, 7, 70, 150] {
            let b: Vec<f64> = (0..n * n).map(|_| next()).collect();
            let mut g = vec![0.0; n * n];
            for i in 0..n {
                for j in 0..n {
                    g[i * n + j] = (0..n).map(|k| b[i * n + k] * b[j * n + k]).sum::<f64>() + (i == j) as u8 as f64;
                }
            }
            let f = Factored::new(n, Hessian::Matrix(&g), None).unwrap();
            let mut p = Pair::new(&f.j0, n);
            let mut a: Vec<Vec<f64>> = Vec::new();
            for step in 0..3 * n {
                if a.len() == n || (step % 3 == 2 && !a.is_empty()) {
                    let at = step * 7 % a.len();
                    a.remove(at);
                    p.delete(at);
                } else {
                    let v: Vec<f64> = (0..n).map(|_| next()).collect();
                    let d = p.project(&v);
                    let z = p.combine(a.len(), &d[a.len()..]);
                    p.insert(&d, &z);
                    a.push(v);
                }
                if n < 20 || step % 50 == 0 || step + 1 == 3 * n {
                    assert!(defect(&p, &g, &a) < 1e-12 * n as f64, "{n} {step} {}", defect(&p, &g, &a));
                }
            }
        }
    }
}
