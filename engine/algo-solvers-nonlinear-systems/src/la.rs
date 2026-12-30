//! Dense and banded least squares by QR, a 1-norm condition estimate, small singular values.

use crate::sparse::{Pattern, Plan};
use crate::Error;

pub(crate) type Cancel<'a> = &'a mut dyn FnMut() -> bool;
/// `Ctx::worked`: takes a number of operations.
pub(crate) type Worked<'a> = &'a mut dyn FnMut(usize) -> Result<(), Error>;

pub(crate) fn dot(a: &[f64], b: &[f64]) -> f64 {
    let mut s = [0.0f64; 8];
    let (ca, cb) = (a.chunks_exact(8), b.chunks_exact(8));
    let tail: f64 = ca.remainder().iter().zip(cb.remainder()).map(|(x, y)| x * y).sum();
    for (x, y) in ca.zip(cb) {
        for i in 0..8 {
            s[i] += x[i] * y[i];
        }
    }
    ((s[0] + s[4]) + (s[1] + s[5])) + ((s[2] + s[6]) + (s[3] + s[7])) + tail
}

pub(crate) fn axpy(c: f64, x: &[f64], y: &mut [f64]) {
    for (yi, xi) in y.iter_mut().zip(x) {
        *yi += c * xi;
    }
}

/// The 2-norm, without needless overflow or underflow; NaN or infinite entries give NaN or infinity.
pub(crate) fn norm2(a: &[f64]) -> f64 {
    let s = dot(a, a);
    if s.is_finite() && s > 1e-280 {
        return s.sqrt();
    }
    let big = a.iter().fold(0.0f64, |m, v| if v.is_nan() { f64::NAN } else { m.max(v.abs()) });
    if a.iter().any(|v| v.is_nan()) {
        return f64::NAN;
    }
    if big == 0.0 || big.is_infinite() {
        return big;
    }
    let t: f64 = a.iter().map(|v| (v / big) * (v / big)).sum();
    big * t.sqrt()
}

pub(crate) fn all_finite(a: &[f64]) -> bool {
    a.iter().all(|v| v.is_finite())
}

/// c, s, r with [c s; -s c] (a, b)^T = (r, 0)^T.
pub(crate) fn givens(a: f64, b: f64) -> (f64, f64, f64) {
    if b == 0.0 {
        (1.0, 0.0, a)
    } else {
        let r = a.hypot(b);
        if r.is_finite() && r > 0.0 {
            (a / r, b / r, r)
        } else {
            (f64::NAN, f64::NAN, f64::NAN)
        }
    }
}

/// A square Jacobian, by columns.
#[derive(Clone, Debug)]
pub(crate) enum Jac {
    Dense { n: usize, a: Vec<f64> },
    Sparse { pat: std::rc::Rc<(Pattern, Plan)>, val: Vec<f64> },
}

impl Jac {
    pub(crate) fn n(&self) -> usize {
        match self {
            Jac::Dense { n, .. } => *n,
            Jac::Sparse { pat, .. } => pat.0.n(),
        }
    }
    /// (rows, values) of column j; `None` rows: all of them.
    fn column(&self, j: usize) -> (Option<&[usize]>, &[f64]) {
        match self {
            Jac::Dense { n, a } => (None, &a[j * n..(j + 1) * n]),
            Jac::Sparse { pat, val } => {
                let r = pat.0.range(j);
                (Some(&pat.0.rows()[r.clone()]), &val[r])
            }
        }
    }
    pub(crate) fn column_mut(&mut self, j: usize) -> &mut [f64] {
        match self {
            Jac::Dense { n, a } => &mut a[j * *n..(j + 1) * *n],
            Jac::Sparse { pat, val } => &mut val[pat.0.range(j)],
        }
    }
    pub(crate) fn mul(&self, x: &[f64]) -> Vec<f64> {
        let mut y = vec![0.0; self.n()];
        for (j, &xj) in x.iter().enumerate() {
            match self.column(j) {
                (None, v) => axpy(xj, v, &mut y),
                (Some(r), v) => r.iter().zip(v).for_each(|(&i, vi)| y[i] += vi * xj),
            }
        }
        y
    }
    pub(crate) fn tmul(&self, x: &[f64]) -> Vec<f64> {
        (0..self.n())
            .map(|j| match self.column(j) {
                (None, v) => dot(v, x),
                (Some(r), v) => r.iter().zip(v).map(|(&i, vi)| vi * x[i]).sum(),
            })
            .collect()
    }
    pub(crate) fn col_norms(&self) -> Vec<f64> {
        (0..self.n()).map(|j| norm2(self.column(j).1)).collect()
    }
    pub(crate) fn norm1(&self) -> f64 {
        (0..self.n()).map(|j| self.column(j).1.iter().map(|v| v.abs()).sum::<f64>()).fold(0.0, f64::max)
    }
    /// Entries (i, j) become v[(i,j)] * col[j] / row[i].
    pub(crate) fn scale(&mut self, row: &[f64], col: &[f64]) {
        match self {
            Jac::Dense { n, a } => {
                for (c, cj) in a.chunks_exact_mut(*n).zip(col) {
                    c.iter_mut().zip(row).for_each(|(v, ri)| *v = *v * cj / ri);
                }
            }
            Jac::Sparse { pat, val } => {
                for (j, cj) in col.iter().enumerate() {
                    for k in pat.0.range(j) {
                        val[k] = val[k] * cj / row[pat.0.rows()[k]];
                    }
                }
            }
        }
    }
    pub(crate) fn finite(&self) -> bool {
        match self {
            Jac::Dense { a, .. } => all_finite(a),
            Jac::Sparse { val, .. } => all_finite(val),
        }
    }
    /// QR of J, or of J stacked on diag(d).
    pub(crate) fn factor(&self, d: Option<&[f64]>, cancel: Cancel) -> Result<Factor, Error> {
        if let Jac::Sparse { pat, val } = self {
            if pat.1.banded {
                return BandQr::new(&pat.0, &pat.1, val, d, cancel).map(Factor::Band);
            }
        }
        let n = self.n();
        let m = if d.is_some() { 2 * n } else { n };
        let mut a = vec![0.0; m * n];
        for j in 0..n {
            let c = &mut a[j * m..(j + 1) * m];
            match self.column(j) {
                (None, v) => c[..n].copy_from_slice(v),
                (Some(r), v) => r.iter().zip(v).for_each(|(&i, &vi)| c[i] = vi),
            }
            if let Some(d) = d {
                c[n + j] = d[j];
            }
        }
        DenseQr::new(a, m, n, cancel).map(Factor::Dense)
    }
}

#[derive(Clone, Debug)]
pub(crate) enum Factor {
    Dense(DenseQr),
    Band(BandQr),
}

impl Factor {
    /// The least-squares solution for the right side (b, 0). `None`: a zero pivot or an overflow.
    pub(crate) fn solve(&self, b: &[f64]) -> Option<Vec<f64>> {
        let x = match self {
            Factor::Dense(q) => q.solve(b)?,
            Factor::Band(q) => q.solve(b)?,
        };
        all_finite(&x).then_some(x)
    }
    /// J^-T b, for the factorisation of J alone.
    pub(crate) fn solve_t(&self, b: &[f64]) -> Option<Vec<f64>> {
        let x = match self {
            Factor::Dense(q) => q.solve_t(b)?,
            Factor::Band(q) => q.solve_t(b)?,
        };
        all_finite(&x).then_some(x)
    }
    /// Estimate of the 1-norm condition number; infinity for a zero pivot.
    pub(crate) fn condition(&self, n: usize, norm1: f64) -> f64 {
        inverse_norm1(n, &|b| self.solve(b), &|b| self.solve_t(b)).map_or(f64::INFINITY, |e| e * norm1)
    }
}

/// Householder QR of an m x n matrix (m >= n) by columns, in blocks: below the diagonal the reflectors
/// I - tau v v^T with v_j = 1, above it R.
#[derive(Clone, Debug)]
pub(crate) struct DenseQr {
    m: usize,
    n: usize,
    a: Vec<f64>,
    tau: Vec<f64>,
}

const BLOCK: usize = 32;

impl DenseQr {
    pub(crate) fn new(mut a: Vec<f64>, m: usize, n: usize, cancel: Cancel) -> Result<Self, Error> {
        let mut tau = vec![0.0; n];
        let mut p = 0;
        while p < n {
            if cancel() {
                return Err(Error::Cancelled);
            }
            let e = (p + BLOCK).min(n);
            for j in p..e {
                let (head, tail) = a.split_at_mut((j + 1) * m);
                let v = &mut head[j * m + j..];
                let t = reflector(v);
                tau[j] = t;
                if t != 0.0 {
                    let diag = std::mem::replace(&mut v[0], 1.0);
                    for c in tail[..(e - j - 1) * m].chunks_exact_mut(m) {
                        let w = t * dot(v, &c[j..]);
                        axpy(-w, v, &mut c[j..]);
                    }
                    v[0] = diag;
                }
            }
            if e < n {
                block_apply(&mut a, m, p, e, &tau, cancel)?;
            }
            p = e;
        }
        Ok(DenseQr { m, n, a, tau })
    }
    fn reflect(&self, j: usize, y: &mut [f64]) {
        let t = self.tau[j];
        if t != 0.0 {
            let v = &self.a[j * self.m + j + 1..(j + 1) * self.m];
            let (y0, rest) = y[j..].split_at_mut(1);
            let w = t * (y0[0] + dot(v, rest));
            y0[0] -= w;
            axpy(-w, v, rest);
        }
    }
    fn solve(&self, b: &[f64]) -> Option<Vec<f64>> {
        let mut y = vec![0.0; self.m];
        y[..b.len()].copy_from_slice(b);
        (0..self.n).for_each(|j| self.reflect(j, &mut y));
        for j in (0..self.n).rev() {
            let c = &self.a[j * self.m..j * self.m + j + 1];
            if c[j] == 0.0 {
                return None;
            }
            y[j] /= c[j];
            let yj = y[j];
            axpy(-yj, &c[..j], &mut y[..j]);
        }
        y.truncate(self.n);
        Some(y)
    }
    fn solve_t(&self, b: &[f64]) -> Option<Vec<f64>> {
        let mut y = b.to_vec();
        for j in 0..self.n {
            let c = &self.a[j * self.m..j * self.m + j + 1];
            if c[j] == 0.0 {
                return None;
            }
            y[j] = (y[j] - dot(&c[..j], &y[..j])) / c[j];
        }
        y.resize(self.m, 0.0);
        (0..self.n).rev().for_each(|j| self.reflect(j, &mut y));
        Some(y)
    }
    /// Q by columns and R by rows, for m = n.
    pub(crate) fn unpack(&self, cancel: Cancel) -> Result<(Vec<f64>, Vec<f64>), Error> {
        let n = self.n;
        let (mut q, mut r) = (vec![0.0; n * n], vec![0.0; n * n]);
        for (j, c) in q.chunks_exact_mut(n).enumerate() {
            // a column costs 4 n^2 operations at most
            if j % 8 == 0 && cancel() {
                return Err(Error::Cancelled);
            }
            c[j] = 1.0;
            (0..n).rev().for_each(|k| self.reflect(k, c));
            for i in 0..=j {
                r[i * n + j] = self.a[j * n + i];
            }
        }
        Ok((q, r))
    }
}

/// Turns v into (r, v_2/v_1, ...) and returns tau.
fn reflector(v: &mut [f64]) -> f64 {
    let rest = norm2(&v[1..]);
    if rest == 0.0 {
        return 0.0;
    }
    let alpha = v[0];
    let r = -alpha.hypot(rest).copysign(alpha);
    // v_1 = alpha - r has no cancellation: r has the sign opposite to alpha.
    let v1 = alpha - r;
    v[1..].iter_mut().for_each(|x| *x /= v1);
    v[0] = r;
    -v1 / r
}

/// Applies the reflectors of columns p..e to the columns after e: I - V T^T V^T.
fn block_apply(a: &mut [f64], m: usize, p: usize, e: usize, tau: &[f64], cancel: Cancel) -> Result<(), Error> {
    let (k, h) = (e - p, m - p);
    let mut v = vec![0.0; k * h];
    for j in 0..k {
        let src = &a[(p + j) * m + p..(p + j + 1) * m];
        v[j * h + j] = 1.0;
        v[j * h + j + 1..(j + 1) * h].copy_from_slice(&src[j + 1..]);
    }
    // T upper triangular, H_1 ... H_k = I - V T V^T: T(:j, j) = -tau_j T V^T v_j.
    let mut t = vec![0.0; k * k];
    for j in 0..k {
        let z: Vec<f64> = (0..j).map(|i| dot(&v[i * h + j..(i + 1) * h], &v[j * h + j..(j + 1) * h])).collect();
        for i in 0..j {
            t[i * k + j] = -tau[p + j] * (i..j).map(|l| t[i * k + l] * z[l]).sum::<f64>();
        }
        t[j * k + j] = tau[p + j];
    }
    let mut w = vec![0.0; k];
    for (done, c) in a[e * m..].chunks_exact_mut(m).enumerate() {
        if done % 256 == 255 && cancel() {
            return Err(Error::Cancelled);
        }
        let c = &mut c[p..];
        for (wj, vj) in w.iter_mut().zip(v.chunks_exact(h)) {
            *wj = dot(vj, c);
        }
        for j in (0..k).rev() {
            w[j] = (0..=j).map(|i| t[i * k + j] * w[i]).sum();
        }
        let mut j = 0;
        while j + 4 <= k {
            let (v0, v1) = (&v[j * h..(j + 1) * h], &v[(j + 1) * h..(j + 2) * h]);
            let (v2, v3) = (&v[(j + 2) * h..(j + 3) * h], &v[(j + 3) * h..(j + 4) * h]);
            let (w0, w1, w2, w3) = (w[j], w[j + 1], w[j + 2], w[j + 3]);
            for ((((x, a0), a1), a2), a3) in c.iter_mut().zip(v0).zip(v1).zip(v2).zip(v3) {
                *x -= (w0 * a0 + w1 * a1) + (w2 * a2 + w3 * a3);
            }
            j += 4;
        }
        while j < k {
            axpy(-w[j], &v[j * h..(j + 1) * h], c);
            j += 1;
        }
    }
    Ok(())
}

/// Bytes for the band matrix and R of a Levenberg step, the factors of the Newton step kept beside them, and all rotations.
pub(crate) fn band_bytes(n: usize, kl: usize, ku: usize) -> Option<usize> {
    n.checked_mul(kl.checked_add(ku)?.checked_add(1)?.checked_mul(96)?.checked_add(128)?)
}

/// QR of a banded matrix (with an optional diagonal below it) by Givens rotations, one row after the other in the
/// order of their first column. R has kl + ku diagonals above the main one.
#[derive(Clone, Debug)]
pub(crate) struct BandQr {
    n: usize,
    w: usize,
    /// new index -> old index
    perm: Vec<usize>,
    /// row k: entries (k, k), ..., (k, k + w)
    r: Vec<f64>,
    /// for every row: its number in the stacked matrix (new indices), where its rotations end, and its slot in R
    rows: Vec<(usize, usize, Option<usize>)>,
    rot: Vec<(usize, f64, f64)>,
}

impl BandQr {
    fn new(pat: &Pattern, plan: &Plan, val: &[f64], d: Option<&[f64]>, cancel: Cancel) -> Result<Self, Error> {
        let (n, kl, w) = (pat.n(), plan.kl, plan.kl + plan.ku);
        let wide = w + 1;
        // rows of J in the new order; row i starts at column i - kl (at 0 for i < kl)
        let mut band = vec![0.0; n * wide];
        for j in 0..n {
            for k in pat.range(j) {
                let (i, j) = (plan.inv[pat.rows()[k]], plan.inv[j]);
                band[i * wide + j - i.saturating_sub(kl)] = val[k];
            }
        }
        let mut s = BandQr { n, w, perm: plan.perm.clone(), r: vec![0.0; n * wide], rows: Vec::new(), rot: Vec::new() };
        // a row that starts in column c ends at c + w, so it takes at most w + 1 rotations
        let stacked = if d.is_some() { 2 * n } else { n };
        s.rows.reserve_exact(stacked);
        s.rot.reserve_exact(stacked * wide);
        let mut used = vec![false; n];
        let mut row = vec![0.0; wide];
        for c in 0..n {
            if c % 16 == 0 && cancel() {
                return Err(Error::Cancelled);
            }
            let js = if c == 0 { 0..(kl + 1).min(n) } else { (c + kl).min(n)..(c + kl + 1).min(n) };
            for i in js {
                row.copy_from_slice(&band[i * wide..(i + 1) * wide]);
                s.insert(i, c, &mut row, &mut used);
            }
            if let Some(d) = d {
                row.fill(0.0);
                row[0] = d[s.perm[c]];
                s.insert(n + c, c, &mut row, &mut used);
            }
        }
        Ok(s)
    }
    fn insert(&mut self, id: usize, start: usize, row: &mut [f64], used: &mut [bool]) {
        let wide = self.w + 1;
        let mut slot = None;
        for k in start..self.n {
            if row[0] != 0.0 {
                let r = &mut self.r[k * wide..(k + 1) * wide];
                if !used[k] {
                    r.copy_from_slice(row);
                    used[k] = true;
                    slot = Some(k);
                    break;
                }
                let (c, s, _) = givens(r[0], row[0]);
                for (a, b) in r.iter_mut().zip(row.iter_mut()) {
                    (*a, *b) = (c * *a + s * *b, c * *b - s * *a);
                }
                self.rot.push((k, c, s));
            } else if row.iter().all(|v| *v == 0.0) {
                break;
            }
            row.copy_within(1.., 0);
            row[self.w] = 0.0;
        }
        self.rows.push((id, self.rot.len(), slot));
    }
    fn solve(&self, b: &[f64]) -> Option<Vec<f64>> {
        let (n, wide) = (self.n, self.w + 1);
        let mut z = vec![0.0; n];
        let mut from = 0;
        for &(id, to, slot) in &self.rows {
            let mut t = if id < n { b[self.perm[id]] } else { 0.0 };
            for &(k, c, s) in &self.rot[from..to] {
                (z[k], t) = (c * z[k] + s * t, c * t - s * z[k]);
            }
            if let Some(k) = slot {
                z[k] = t;
            }
            from = to;
        }
        for k in (0..n).rev() {
            let r = &self.r[k * wide..(k + 1) * wide];
            if r[0] == 0.0 {
                return None;
            }
            let e = (k + wide).min(n);
            z[k] = (z[k] - dot(&r[1..e - k], &z[k + 1..e])) / r[0];
        }
        let mut x = vec![0.0; n];
        self.perm.iter().zip(&z).for_each(|(&o, &v)| x[o] = v);
        Some(x)
    }
    fn solve_t(&self, b: &[f64]) -> Option<Vec<f64>> {
        let (n, wide) = (self.n, self.w + 1);
        let mut z: Vec<f64> = self.perm.iter().map(|&o| b[o]).collect();
        for k in 0..n {
            let r = &self.r[k * wide..(k + 1) * wide];
            if r[0] == 0.0 {
                return None;
            }
            z[k] /= r[0];
            let (zk, e) = (z[k], (k + wide).min(n));
            axpy(-zk, &r[1..e - k], &mut z[k + 1..e]);
        }
        let mut x = vec![0.0; n];
        for (i, &(id, to, slot)) in self.rows.iter().enumerate().rev() {
            let from = if i == 0 { 0 } else { self.rows[i - 1].1 };
            let mut t = slot.map_or(0.0, |k| std::mem::replace(&mut z[k], 0.0));
            for &(k, c, s) in self.rot[from..to].iter().rev() {
                (z[k], t) = (c * z[k] - s * t, s * z[k] + c * t);
            }
            if id < n {
                x[self.perm[id]] = t;
            }
        }
        Some(x)
    }
}

type Solve<'a> = &'a dyn Fn(&[f64]) -> Option<Vec<f64>>;

/// A lower estimate of the 1-norm of the inverse (Hager's method with Higham's changes).
pub(crate) fn inverse_norm1(n: usize, solve: Solve, solve_t: Solve) -> Option<f64> {
    let norm = |v: &[f64]| v.iter().map(|x| x.abs()).sum::<f64>();
    let mut x = vec![1.0 / n as f64; n];
    let mut est = 0.0f64;
    let mut last: Vec<f64> = Vec::new();
    let mut at = usize::MAX;
    for it in 0..5 {
        let y = solve(&x)?;
        est = est.max(norm(&y));
        let xi: Vec<f64> = y.iter().map(|v| if *v >= 0.0 { 1.0 } else { -1.0 }).collect();
        if xi == last {
            break;
        }
        let z = solve_t(&xi)?;
        let (mut j, mut top) = (0, -1.0);
        for (i, v) in z.iter().enumerate() {
            if v.abs() > top {
                (j, top) = (i, v.abs());
            }
        }
        if it > 0 && (top <= dot(&z, &x) || j == at) {
            break;
        }
        last = xi;
        at = j;
        x.fill(0.0);
        x[j] = 1.0;
    }
    if n > 1 {
        let b: Vec<f64> =
            (0..n).map(|i| (1.0 + i as f64 / (n - 1) as f64) * if i % 2 == 0 { 1.0 } else { -1.0 }).collect();
        est = est.max(norm(&solve(&b)?) / norm(&b));
    }
    Some(est)
}

/// Makes u and v orthogonal by one rotation of the pair; false: they were orthogonal to 1e-14.
fn rotate(u: &mut [f64], v: &mut [f64]) -> bool {
    let (uu, vv, uv) = (dot(u, u), dot(v, v), dot(u, v));
    if uv == 0.0 || uv.abs() <= 1e-14 * uu.sqrt() * vv.sqrt() {
        return false;
    }
    let z = (vv - uu) / (2.0 * uv);
    let t = 1f64.copysign(z) / (z.abs() + z.hypot(1.0));
    let c = 1.0 / t.hypot(1.0);
    let s = c * t;
    for (x, y) in u.iter_mut().zip(v.iter_mut()) {
        (*x, *y) = (c * *x - s * *y, s * *x + c * *y);
    }
    true
}

/// One-sided Jacobi rotations of the k columns until all pairs are orthogonal to 1e-14 (at most 40 sweeps).
fn orthogonal(a: &mut [f64], k: usize, worked: Worked) -> Result<(), Error> {
    for _ in 0..40 {
        let mut done = true;
        for p in 0..k {
            worked(6 * k * (k - p))?;
            for q in p + 1..k {
                let (l, r) = a.split_at_mut(q * k);
                let (u, v) = (&mut l[p * k..(p + 1) * k], &mut r[..k]);
                done &= !rotate(u, v);
            }
        }
        if done {
            break;
        }
    }
    Ok(())
}

/// The eigenvalues of a finite symmetric k x k matrix, and unit eigenvectors one after the other. With c > |A| the matrix A + c I is
/// positive definite, so the rotations turn it into (A + c I) V = V diag(l + c): its columns are the eigenvectors times l + c.
pub(crate) fn eigen(mut a: Vec<f64>, k: usize, worked: Worked) -> Result<(Vec<f64>, Vec<f64>), Error> {
    let most = a.chunks_exact(k.max(1)).map(|c| c.iter().map(|v| v.abs()).sum::<f64>()).fold(0.0, f64::max);
    let c = if most > 0.0 { 2.0 * most } else { 1.0 };
    (0..k).for_each(|i| a[i * k + i] += c);
    orthogonal(&mut a, k, worked)?;
    let mut values = Vec::new();
    for w in a.chunks_exact_mut(k.max(1)) {
        let l = norm2(w);
        w.iter_mut().for_each(|v| *v /= l);
        values.push(l - c);
    }
    Ok((values, a))
}

/// The 2-norm condition number of a k x k matrix given by columns, from the lengths of the rotated columns.
pub(crate) fn condition2(mut a: Vec<f64>, k: usize, worked: Worked) -> Result<f64, Error> {
    if k == 0 {
        return Ok(1.0);
    }
    let top = a.iter().fold(0.0f64, |m, v| m.max(v.abs()));
    if top == 0.0 || !all_finite(&a) {
        return Ok(f64::INFINITY);
    }
    a.iter_mut().for_each(|v| *v /= top);
    orthogonal(&mut a, k, worked)?;
    let sv: Vec<f64> = a.chunks_exact(k).map(norm2).collect();
    let (hi, lo) = sv.iter().fold((0.0f64, f64::INFINITY), |(h, l), v| (h.max(*v), l.min(*v)));
    Ok(if lo == 0.0 { f64::INFINITY } else { hi / lo })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rnd(s: &mut u64) -> f64 {
        *s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (*s >> 11) as f64 / (1u64 << 53) as f64 - 0.5
    }

    #[test]
    fn dense_and_band_agree_and_solve() {
        let mut s = 7u64;
        for (n, kl, ku) in [(1usize, 0usize, 0usize), (2, 1, 0), (9, 2, 1), (40, 3, 2), (75, 1, 4), (70, 30, 30)] {
            let (mut ptr, mut rows, mut val) = (vec![0], vec![], vec![]);
            for j in 0..n {
                for i in j.saturating_sub(ku)..(j + kl + 1).min(n) {
                    rows.push(i);
                    val.push(rnd(&mut s));
                }
                ptr.push(rows.len());
            }
            let pat = Pattern::new(n, ptr, rows).unwrap();
            let mut plan = Plan::new(&pat, &mut || false).unwrap();
            plan.banded = true;
            let b: Vec<f64> = (0..n).map(|_| rnd(&mut s)).collect();
            let d: Vec<f64> = (0..n).map(|_| rnd(&mut s)).collect();
            let sp = Jac::Sparse { pat: std::rc::Rc::new((pat, plan)), val };
            let mut a = vec![0.0; n * n];
            for j in 0..n {
                let mut e = vec![0.0; n];
                e[j] = 1.0;
                a[j * n..(j + 1) * n].copy_from_slice(&sp.mul(&e));
            }
            let de = Jac::Dense { n, a };
            for dd in [None, Some(&d[..])] {
                let (f, g) = (sp.factor(dd, &mut || false).unwrap(), de.factor(dd, &mut || false).unwrap());
                let (x, y) = (f.solve(&b).unwrap(), g.solve(&b).unwrap());
                let big = norm2(&y);
                assert!(x.iter().zip(&y).all(|(p, q)| (p - q).abs() < 1e-7 * big), "{n}");
                // normal equations: J^T (J x - b) + d^2 x = 0
                let r: Vec<f64> = de.mul(&y).iter().zip(&b).map(|(p, q)| p - q).collect();
                let g0 = de.tmul(&r);
                for j in 0..n {
                    let t = if dd.is_some() { d[j] * d[j] * y[j] } else { 0.0 };
                    assert!((g0[j] + t).abs() < 1e-12 * (1.0 + big), "{n} {}", g0[j] + t);
                }
                if dd.is_none() {
                    for f in [&f, &g] {
                        let z = f.solve_t(&b).unwrap();
                        let r = de.tmul(&z);
                        assert!(r.iter().zip(&b).all(|(p, q)| (p - q).abs() < 1e-11 * (1.0 + norm2(&z))));
                    }
                }
            }
        }
    }

    #[test]
    fn condition_numbers() {
        // Hilbert 4: condition 28375 in the 1-norm, 15513.738738932588 in the 2-norm (check/hilbert.py, 40 digits)
        let a: Vec<f64> = (0..16).map(|k| 1.0 / ((k / 4 + k % 4 + 1) as f64)).collect();
        let j = Jac::Dense { n: 4, a: a.clone() };
        let c = j.factor(None, &mut || false).unwrap().condition(4, j.norm1());
        assert!((c / 28375.0 - 1.0).abs() < 1e-10, "{c}");
        assert!((condition2(a, 4, &mut |_| Ok(())).unwrap() / 15513.738738932588 - 1.0).abs() < 1e-10);
        assert_eq!(condition2(vec![1.0, 0.0, 0.0, 0.0], 2, &mut |_| Ok(())).unwrap(), f64::INFINITY);
        // one rotation is enough for one pair, and keeps |u|^2 + |v|^2 = 5 + 10
        let (mut u, mut v) = ([1.0, 2.0], [3.0, 1.0]);
        assert!(rotate(&mut u, &mut v) && dot(&u, &v).abs() < 1e-14);
        assert!((dot(&u, &u) + dot(&v, &v) - 15.0).abs() < 1e-13 && !rotate(&mut u, &mut v));
    }

    #[test]
    fn eigenvalues_with_signs() {
        // 1 - sqrt 2, 1, 1 + sqrt 2 by hand; the eigenvector of the first one is (1, -sqrt 2, 1) / 2. Then a pair +-1
        let (l, v) = eigen(vec![1.0, 1.0, 0.0, 1.0, 1.0, 1.0, 0.0, 1.0, 1.0], 3, &mut |_| Ok(())).unwrap();
        let k = (0..3).min_by(|a, b| l[*a].total_cmp(&l[*b])).unwrap();
        let w = &v[3 * k..3 * k + 3];
        assert!((l[k] + 0.41421356237309505).abs() < 1e-14 && (l.iter().sum::<f64>() - 3.0).abs() < 1e-14, "{l:?}");
        assert!((w[1] / w[0] + 1.4142135623730951).abs() < 1e-13 && (w[2] / w[0] - 1.0).abs() < 1e-13 && (norm2(w) - 1.0).abs() < 1e-15);
        let (mut l, _) = eigen(vec![0.0, 1.0, 1.0, 0.0], 2, &mut |_| Ok(())).unwrap();
        l.sort_by(f64::total_cmp);
        assert!((l[0] + 1.0).abs() < 1e-15 && (l[1] - 1.0).abs() < 1e-15, "{l:?}");
        assert_eq!(eigen(vec![0.0; 4], 2, &mut |_| Ok(())).unwrap().0, [0.0, 0.0]);
    }

    #[test]
    fn norms() {
        assert!((norm2(&[3e200, 4e200]) / 5e200 - 1.0).abs() < 1e-15);
        assert!((norm2(&[3e-200, 4e-200]) / 5e-200 - 1.0).abs() < 1e-15);
        assert!(norm2(&[1.0, f64::NAN]).is_nan() && norm2(&[]) == 0.0);
    }
}
