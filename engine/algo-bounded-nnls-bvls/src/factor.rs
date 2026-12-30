//! Factorisations of the free columns: thin QR of A_F, or the Cholesky factor of A_F'A_F.

use crate::matrix::Scaled;
use crate::num::{axpy, axpys, dot, dots, norm, EPS};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Insert {
    Done,
    Dependent,
    Storage,
}

/// Upper triangular matrix, column by column.
#[derive(Default)]
#[derive(Clone)]
pub struct Triangle {
    pub col: Vec<Vec<f64>>,
}

impl Triangle {
    fn len(&self) -> usize {
        self.col.len()
    }
    /// R p = y, in place.
    pub fn solve(&self, y: &mut [f64]) {
        for k in (0..self.len()).rev() {
            let c = &self.col[k];
            y[k] /= c[k];
            let t = y[k];
            axpy(-t, &c[..k], &mut y[..k]);
        }
    }
    /// R' p = y, in place.
    pub fn solve_transposed(&self, y: &mut [f64]) {
        for k in 0..self.len() {
            let c = &self.col[k];
            y[k] = (y[k] - dot(&c[..k], &y[..k])) / c[k];
        }
    }
    /// Delete column `pos` and restore the triangle; `rotated(k, c, s)` is called for the rotation of rows k, k + 1.
    fn remove(&mut self, pos: usize, mut rotated: impl FnMut(usize, f64, f64)) {
        self.col.remove(pos);
        for k in pos..self.len() {
            let (a, b) = (self.col[k][k], self.col[k][k + 1]);
            let h = a.hypot(b);
            let (c, s) = if h > 0.0 { (a / h, b / h) } else { (1.0, 0.0) };
            for col in &mut self.col[k..] {
                let (p, q) = (col[k], col[k + 1]);
                col[k] = c * p + s * q;
                col[k + 1] = c * q - s * p;
            }
            self.col[k].truncate(k + 1);
            rotated(k, c, s);
        }
    }
    /// (largest, smallest) |r_kk|
    fn diagonal(&self) -> (f64, f64) {
        self.col.iter().filter_map(|c| c.last()).fold((0.0, f64::INFINITY), |(a, b), v| (v.abs().max(a), v.abs().min(b)))
    }
}

/// What the active set method needs from a representation of the least squares problem.
/// The columns are inserted in the order of the caller's list of free variables.
pub trait Core {
    fn clear(&mut self);
    fn insert(&mut self, j: usize, free: &[usize]) -> Insert;
    fn remove(&mut self, pos: usize);
    /// Keep a copy of the factorisation (one at most) for `restore`, unless it is too large.
    fn keep(&mut self);
    /// Back to the copy, without the columns from k on; false if there is none.
    fn restore(&mut self, k: usize) -> bool;
    /// Take note of the point x, in working precision.
    fn sync(&mut self, x: &[f64]);
    /// Take note of a residual w in place of a point, and of c = A'w.
    fn note(&mut self, w: &[f64], c: &[f64]);
    /// The noted point moves by d.
    fn shift(&mut self, d: &[f64]);
    /// (dx, dw) with dw + A_F dx = f, A_F'dw = t: a correction of x and w.
    fn refine(&self, free: &[usize], f: &[f64], t: &[f64]) -> (Vec<f64>, Vec<f64>);
    /// From now on `descent`, `mark` and `change` use the part of the noted residual that the free columns can't reach, w = (I - Q Q')^2 r.
    /// A heavy row then has the small entry that belongs to it, and not eps times its weight. Returns the size that eps multiplies in it.
    /// None: not available.
    fn project(&mut self) -> Option<f64>;
    /// c = A'(b - A x) at the noted point.
    fn descent(&self, c: &mut Vec<f64>);
    /// p with x_F + p = the minimiser over the free variables, at the noted point.
    fn step(&self, free: &[usize], p: &mut Vec<f64>);
    /// Remember the noted point as the reference of `change`.
    fn mark(&mut self);
    /// objective(noted point) - objective(marked point), where d is the difference of the points.
    fn change(&self, d: &[f64]) -> f64;
    fn diagonal_ratio(&self) -> f64;
    /// Diagonal entries of R above this, relative to the column norm, are far from rounding (k columns).
    fn margin(&self, k: usize) -> f64;
    fn triangle(&self) -> &Triangle;
}

fn ratio((a, b): (f64, f64)) -> f64 {
    if a == 0.0 {
        1.0
    } else {
        a / b
    }
}

/// A factor of more numbers than this isn't copied before a change that may be undone, but computed again then: time against memory.
const COPIED: usize = 12_500_000;

pub struct Direct<'a> {
    a: &'a Scaled,
    b: &'a [f64],
    q: Vec<f64>, // m x k, orthonormal columns
    r: Triangle,
    res: Vec<f64>,
    out: Vec<f64>, // the projected residual, or empty
    old: Vec<f64>,
    copy: Option<(Vec<f64>, Triangle)>,
    /// Numbers that q may have: the caller's limit.
    most: usize,
}

impl<'a> Direct<'a> {
    pub fn new(a: &'a Scaled, b: &'a [f64]) -> Self {
        Direct { a, b, q: Vec::new(), r: Triangle::default(), res: Vec::new(), out: Vec::new(), old: Vec::new(), copy: None, most: usize::MAX }
    }

    /// At most `most` numbers in q (None: as many as it needs), and room for all it may get at once: growing step by step would hold
    /// up to three times as many. Without that room it grows step by step.
    pub fn reserve(&mut self, most: Option<usize>) {
        self.most = most.unwrap_or(usize::MAX);
        let (m, n) = (self.a.m, self.a.n);
        let columns = m.min(n).min(self.most / m.max(1));
        if let Some(size) = m.checked_mul(columns) {
            let _ = self.q.try_reserve_exact(size);
        }
    }

    fn outside(&self) -> &[f64] {
        if self.out.is_empty() { &self.res } else { &self.out }
    }
}

impl Core for Direct<'_> {
    fn clear(&mut self) {
        self.q.clear();
        self.r.col.clear();
    }

    fn insert(&mut self, j: usize, _free: &[usize]) -> Insert {
        let (m, k) = (self.a.m, self.r.len());
        let size = self.a.norm[j];
        if k >= m || size == 0.0 {
            return Insert::Dependent;
        }
        if (k + 1) * m > self.most {
            return Insert::Storage;
        }
        let mut v = vec![0.0; m];
        self.a.col_axpy(j, 1.0, &mut v);
        let mut h = vec![0.0; k + 1];
        // Gram-Schmidt, repeated until the norm no longer collapses (at most three times; the ratio is the one of Daniel et al., section 2).
        let mut before = size;
        let mut after = size;
        let q: Vec<&[f64]> = self.q.chunks_exact(m).collect();
        for _ in 0..3 {
            let t = dots(&q, &v);
            h.iter_mut().zip(&t).for_each(|(h, t)| *h += t);
            axpys(&t.iter().map(|t| -t).collect::<Vec<_>>(), &q, &mut v);
            after = norm(&v);
            if after > std::f64::consts::FRAC_1_SQRT_2 * before || k == 0 {
                break;
            }
            before = after;
        }
        // What is left of a dependent column is the rounding of the k updates in each row: no factor m.
        let tol = 0.5 * ((k + 1) as f64).sqrt() * EPS;
        if !(after > tol * size) {
            return Insert::Dependent;
        }
        h[k] = after;
        v.iter_mut().for_each(|t| *t /= after);
        self.q.extend_from_slice(&v);
        self.r.col.push(h);
        Insert::Done
    }

    fn remove(&mut self, pos: usize) {
        let m = self.a.m;
        let q = &mut self.q;
        self.r.remove(pos, |k, c, s| {
            let (left, right) = q[k * m..(k + 2) * m].split_at_mut(m);
            for (x, y) in left.iter_mut().zip(right) {
                let (p, t) = (*x, *y);
                *x = c * p + s * t;
                *y = c * t - s * p;
            }
        });
        self.q.truncate(self.r.len() * m);
    }

    fn keep(&mut self) {
        // (the last one goes first: never three factorisations at once)
        self.copy = None;
        self.copy = (self.q.len() <= COPIED).then(|| (self.q.clone(), self.r.clone()));
    }

    fn restore(&mut self, k: usize) -> bool {
        let Some((q, r)) = self.copy.take() else { return false };
        self.q.clear(); // (it keeps its room)
        self.q.extend_from_slice(&q[..k * self.a.m]);
        self.r = r;
        self.r.col.truncate(k);
        true
    }

    fn sync(&mut self, x: &[f64]) {
        self.a.residual(self.b, x, &mut self.res);
    }

    fn note(&mut self, w: &[f64], _c: &[f64]) {
        self.res.clear();
        self.res.extend_from_slice(w);
    }

    fn shift(&mut self, d: &[f64]) {
        self.a.add(-1.0, d, &mut self.res);
    }

    /// Demmel, Hida, Li, Riedy, eq. (8), with Q1 only: e = R^-T t, d = Q1'f, dx = R^-1 (d - e), dw = f - Q1 (d - e).
    fn refine(&self, _free: &[usize], f: &[f64], t: &[f64]) -> (Vec<f64>, Vec<f64>) {
        let q: Vec<&[f64]> = self.q.chunks_exact(self.a.m.max(1)).collect();
        let mut e = t.to_vec();
        self.r.solve_transposed(&mut e);
        let mut d = dots(&q, f);
        d.iter_mut().zip(&e).for_each(|(d, e)| *d -= e);
        let mut dw = f.to_vec();
        axpys(&d.iter().map(|d| -d).collect::<Vec<_>>(), &q, &mut dw);
        self.r.solve(&mut d);
        (d, dw)
    }

    fn project(&mut self) -> Option<f64> {
        let q: Vec<&[f64]> = self.q.chunks_exact(self.a.m.max(1)).collect();
        let away = |v: &mut Vec<f64>| {
            let t: Vec<f64> = dots(&q, v).iter().map(|t| -t).collect();
            axpys(&t, &q, v);
        };
        let mut w = self.res.clone();
        away(&mut w);
        away(&mut w);
        // the same for a sample of the rounding of r, over eps
        let sign = |i: usize| if (i as u64 + 1).wrapping_mul(0x9E37_79B9_7F4A_7C15) >> 63 == 1 { -1.0 } else { 1.0 };
        let mut e: Vec<f64> = self.b.iter().zip(&self.res).enumerate().map(|(i, (b, r))| sign(i) * (b.abs() + (b - r).abs())).collect();
        away(&mut e);
        let size = norm(&w) + norm(&e);
        self.out = w;
        Some(size)
    }

    fn descent(&self, c: &mut Vec<f64>) {
        *c = self.a.transposed(self.outside());
    }

    fn step(&self, _free: &[usize], p: &mut Vec<f64>) {
        *p = dots(&self.q.chunks_exact(self.a.m.max(1)).collect::<Vec<_>>(), &self.res);
        self.r.solve(p);
    }

    fn mark(&mut self) {
        self.old = self.outside().to_vec();
    }

    fn change(&self, d: &[f64]) -> f64 {
        let mut ad = vec![0.0; self.a.m];
        self.a.add(1.0, d, &mut ad);
        -ad.iter().zip(self.outside().iter().zip(&self.old)).map(|(v, (r, s))| v * (0.5 * r + 0.5 * s)).sum::<f64>()
    }

    fn diagonal_ratio(&self) -> f64 {
        ratio(self.r.diagonal())
    }

    fn margin(&self, k: usize) -> f64 {
        64.0 * EPS * (k as f64).sqrt()
    }

    fn triangle(&self) -> &Triangle {
        &self.r
    }
}

pub struct Normal<'a> {
    a: &'a Scaled,
    h: &'a [f64], // A'A, n x n
    f: Vec<f64>,  // A'b
    r: Triangle,
    c: Vec<f64>,
    old: Vec<f64>,
    copy: Option<Triangle>,
}

impl<'a> Normal<'a> {
    pub fn new(a: &'a Scaled, h: &'a [f64], b: &'a [f64]) -> Self {
        let f = a.transposed(b);
        Normal { a, h, f, r: Triangle::default(), c: Vec::new(), old: Vec::new(), copy: None }
    }
}

impl Core for Normal<'_> {
    fn clear(&mut self) {
        self.r.col.clear();
    }

    fn insert(&mut self, j: usize, free: &[usize]) -> Insert {
        let n = self.a.n;
        let col = &self.h[j * n..(j + 1) * n];
        let mut v: Vec<f64> = free[..self.r.len()].iter().map(|&i| col[i]).collect();
        self.r.solve_transposed(&mut v);
        let left = col[j] - dot(&v, &v);
        if self.r.len() >= self.a.m || !(left > 10.0 * n as f64 * EPS * col[j]) {
            return Insert::Dependent;
        }
        v.push(left.sqrt());
        self.r.col.push(v);
        Insert::Done
    }

    fn remove(&mut self, pos: usize) {
        self.r.remove(pos, |_, _, _| ());
    }

    fn keep(&mut self) {
        self.copy = None; // (first: never three at once)
        self.copy = Some(self.r.clone());
    }

    fn restore(&mut self, k: usize) -> bool {
        let Some(copy) = self.copy.take() else { return false };
        self.r = copy;
        self.r.col.truncate(k);
        true
    }

    fn sync(&mut self, x: &[f64]) {
        self.c.clone_from(&self.f);
        let n = self.a.n;
        let (t, h): (Vec<f64>, Vec<&[f64]>) = x.iter().enumerate().filter(|(_, x)| **x != 0.0).map(|(j, x)| (-x, &self.h[j * n..(j + 1) * n])).unzip();
        axpys(&t, &h, &mut self.c);
    }

    fn note(&mut self, _w: &[f64], c: &[f64]) {
        self.c.clear();
        self.c.extend_from_slice(c);
    }

    fn shift(&mut self, d: &[f64]) {
        let n = self.a.n;
        let (t, h): (Vec<f64>, Vec<&[f64]>) = d.iter().enumerate().filter(|(_, d)| **d != 0.0).map(|(j, d)| (-d, &self.h[j * n..(j + 1) * n])).unzip();
        axpys(&t, &h, &mut self.c);
    }

    /// The same two equations by elimination of dw: A_F'A_F dx = A_F'f - t.
    fn refine(&self, free: &[usize], f: &[f64], t: &[f64]) -> (Vec<f64>, Vec<f64>) {
        let mut dx: Vec<f64> = free.iter().zip(t).map(|(&j, t)| self.a.col_dot(j, f) - t).collect();
        self.r.solve_transposed(&mut dx);
        self.r.solve(&mut dx);
        let mut dw = f.to_vec();
        free.iter().zip(&dx).for_each(|(&j, d)| self.a.col_axpy(j, -d, &mut dw));
        (dx, dw)
    }

    fn project(&mut self) -> Option<f64> {
        None
    }

    fn descent(&self, c: &mut Vec<f64>) {
        c.clone_from(&self.c);
    }

    fn step(&self, free: &[usize], p: &mut Vec<f64>) {
        p.clear();
        p.extend(free.iter().map(|&j| self.c[j]));
        self.r.solve_transposed(p);
        self.r.solve(p);
    }

    fn mark(&mut self) {
        self.old.clone_from(&self.c);
    }

    fn change(&self, d: &[f64]) -> f64 {
        -d.iter().zip(self.c.iter().zip(&self.old)).map(|(v, (r, s))| v * (0.5 * r + 0.5 * s)).sum::<f64>()
    }

    fn diagonal_ratio(&self) -> f64 {
        ratio(self.r.diagonal())
    }

    /// The squares of these entries carry the rounding of A'A, multiplied by 1 / entry^2 of earlier ones.
    fn margin(&self, _k: usize) -> f64 {
        0.01
    }

    fn triangle(&self) -> &Triangle {
        &self.r
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Matrix;

    /// Rows (h, h), (1, 0), (1, 2), and the first column free: w is orthogonal to it, its heavy entry is about 1/h, and rounding of r there is gone.
    #[test]
    fn projected_residual() {
        for h in [1e6, 1e12] {
            let a = Scaled::new(&Matrix::Dense { rows: 3, cols: 2, values: &[h, 1.0, 1.0, h, 0.0, 2.0] }, None).unwrap();
            let b = [1.0, 3.0 / h, 5.0 / h];
            let mut d = Direct::new(&a, &b);
            d.insert(0, &[]);
            let r = [1e-16, 1.0 / h, 3.0 / h];
            d.note(&r, &[]);
            let size = d.project().unwrap();
            // w = r - q q'r with q = (1, 1/h, 1/h) up to h^-2: the heavy entry is -4 h^-2
            assert!((d.out[0] * h * h + 4.0).abs() < 1e-3 && (d.out[1] * h - 1.0).abs() < 1e-9, "{:?}", d.out);
            assert!(size > norm(&d.out) && size < 20.0 / h, "{size}");
            let mut c = vec![];
            d.descent(&mut c);
            assert_eq!(c, a.transposed(&d.out));
            d.mark();
            assert_eq!(d.old, d.out);
        }
    }

    #[test]
    fn kept_factors_come_back() {
        let v = [1.0, 2.0, 2.0, 0.0, 1.0, 1.0, 1.0, 0.0, 3.0];
        let a = Scaled::new(&Matrix::Dense { rows: 3, cols: 3, values: &v }, None).unwrap();
        let (b, h) = ([1.0; 3], (0..9).map(|k| a.col_dot(k / 3, &(0..3).map(|i| v[k % 3 * 3 + i] / if k % 3 == 1 { 1.0 } else { 2.0 }).collect::<Vec<_>>())).collect::<Vec<_>>());
        let mut both: [Box<dyn Core>; 2] = [Box::new(Direct::new(&a, &b)), Box::new(Normal::new(&a, &h, &b))];
        for core in &mut both {
            assert!(!core.restore(0));
            assert!((0..3).all(|j| core.insert(j, &[0, 1, 2][..j]) == Insert::Done));
            let all = core.triangle().col.clone();
            core.note(&b, &a.transposed(&b));
            let steps = |core: &dyn Core| {
                let mut p = vec![];
                core.step(&[0, 1], &mut p);
                p
            };
            core.keep();
            core.remove(0);
            core.remove(0);
            assert!(core.restore(2) && !core.restore(2));
            assert_eq!(core.triangle().col, all[..2]);
            let p = steps(&**core);
            core.insert(2, &[0, 1]);
            core.remove(2);
            assert_eq!(steps(&**core), p);
            // moving the noted point by the step leaves nothing to do
            core.shift(&[p[0], p[1], 0.0]);
            assert!(steps(&**core).iter().all(|v| v.abs() < 1e-15));
        }
    }

    /// Columns 1 + 1e-9 (row = j): one pass of Gram-Schmidt leaves inner products of about 1e-7.
    #[test]
    fn q_is_orthonormal() {
        let (m, n) = (12, 8);
        let v: Vec<f64> = (0..m * n).map(|k| if k % m == k / m { 1.0 + 1e-9 } else { 1.0 }).collect();
        let a = Scaled::new(&Matrix::Dense { rows: m, cols: n, values: &v }, None).unwrap();
        let b = vec![1.0; m];
        let mut d = Direct::new(&a, &b);
        for j in 0..n {
            assert_eq!(d.insert(j, &[]), Insert::Done);
        }
        d.remove(2);
        for (i, p) in d.q.chunks(m).enumerate() {
            for (j, q) in d.q.chunks(m).enumerate() {
                let want = if i == j { 1.0 } else { 0.0 };
                assert!((dot(p, q) - want).abs() < 1e-15 * 4.0, "{i} {j} {}", dot(p, q));
            }
        }
    }

    /// A column that is a sum of two others: what is left of its square is rounding, of either sign.
    #[test]
    fn normal_equations_see_dependence() {
        let (m, n) = (9, 3);
        for k in 0..50 {
            let mut v: Vec<f64> = (0..2 * m).map(|i| ((i * i + k * i + 1) % 17) as f64 / 7.0).collect();
            v.extend((0..m).map(|i| v[i] + v[i + m]).collect::<Vec<_>>());
            let a = Scaled::new(&Matrix::Dense { rows: m, cols: n, values: &v }, None).unwrap();
            let col = |j: usize| {
                let mut c = vec![0.0; m];
                a.col_axpy(j, 1.0, &mut c);
                c
            };
            let h: Vec<f64> = (0..n * n).map(|p| dot(&col(p / n), &col(p % n))).collect();
            let mut d = Normal::new(&a, &h, &v[..m]);
            assert_eq!([d.insert(0, &[]), d.insert(1, &[0]), d.insert(2, &[0, 1])], [Insert::Done, Insert::Done, Insert::Dependent], "{k}");
        }
    }
}
