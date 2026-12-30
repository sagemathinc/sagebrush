//! The factors of a working set: orthogonal Q = [Z Y] (columns), the lower triangular L with A_W Y' = L, and the Cholesky factor R of
//! the leading k columns' reduced Hessian. Row i of A_W (oldest first) is zero on every column before n-1-i.
//! Updates by plane rotations and Householder reflections: GMSW section 6.1, reflected into "lower triangular, oldest first".

use crate::dense::{axpy, dot, inf, norm2};

#[derive(Clone)]
pub struct Fact {
    pub n: usize,
    /// column-major n x n
    pub q: Vec<f64>,
    /// the first nz columns of Q span the null space of the working normals
    pub nz: usize,
    /// l[i][c] = a_i' (column n-1-c), c <= i
    pub l: Vec<Vec<f64>>,
    /// column-major n x n, upper triangle: R'R = Z1'HZ1 for the first k columns
    pub r: Vec<f64>,
    pub k: usize,
}

/// (c, s, r) with c f + s g = r, -s f + c g = 0.
fn givens(f: f64, g: f64) -> (f64, f64, f64) {
    if g == 0.0 {
        return (1.0, 0.0, f);
    }
    let r = f.hypot(g);
    (f / r, g / r, r)
}

impl Fact {
    pub fn new(n: usize) -> Self {
        Self::sized(n, n * n)
    }

    fn sized(n: usize, r: usize) -> Self {
        let mut q = vec![0.0; n * n];
        for i in 0..n {
            q[i + i * n] = 1.0;
        }
        Fact { n, q, nz: n, l: Vec::new(), r: vec![0.0; r], k: 0 }
    }

    /// For `add_row` alone, which keeps no R: without the room for one.
    pub fn without_r(n: usize) -> Self {
        Self::sized(n, 0)
    }

    pub fn col(&self, j: usize) -> &[f64] {
        &self.q[j * self.n..(j + 1) * self.n]
    }

    /// Exchanges two columns of Z that R does not describe.
    pub fn swap_cols(&mut self, i: usize, j: usize) {
        if i != j {
            for t in 0..self.n {
                self.q.swap(t + i * self.n, t + j * self.n);
            }
        }
    }

    /// Q'v
    pub fn qt(&self, v: &[f64]) -> Vec<f64> {
        (0..self.n).map(|j| dot(self.col(j), v)).collect()
    }

    /// Q'e_j
    pub fn qt_unit(&self, j: usize) -> Vec<f64> {
        (0..self.n).map(|c| self.q[j + c * self.n]).collect()
    }

    /// The first `w.len()` columns times w.
    pub fn z_times(&self, w: &[f64]) -> Vec<f64> {
        let mut x = vec![0.0; self.n];
        for (j, &t) in w.iter().enumerate() {
            if t != 0.0 {
                axpy(t, self.col(j), &mut x);
            }
        }
        x
    }

    /// Y c, c in L's column order.
    pub fn y_times(&self, c: &[f64]) -> Vec<f64> {
        let mut x = vec![0.0; self.n];
        for (i, &t) in c.iter().enumerate() {
            if t != 0.0 {
                axpy(t, self.col(self.n - 1 - i), &mut x);
            }
        }
        x
    }

    /// Solves L c = b.
    pub fn l_solve(&self, b: &mut [f64]) {
        for i in 0..self.l.len() {
            let row = &self.l[i];
            b[i] = (b[i] - dot(&row[..i], &b[..i])) / row[i];
        }
    }

    /// The multipliers mu with A_W' mu = the range-space part of v, from qv = Q'v: L' mu = Y'v.
    pub fn multipliers(&self, qv: &[f64]) -> Vec<f64> {
        let m = self.l.len();
        let mut b: Vec<f64> = (0..m).map(|c| qv[self.n - 1 - c]).collect();
        for i in (0..m).rev() {
            let row = &self.l[i];
            b[i] /= row[i];
            let t = b[i];
            axpy(-t, &row[..i], &mut b[..i]);
        }
        b
    }

    /// R'x = b in place, for the leading b.len() columns.
    pub fn rt_solve(&self, b: &mut [f64]) {
        for i in 0..b.len() {
            let c = &self.r[i * self.n..i * self.n + i + 1];
            b[i] = (b[i] - dot(&c[..i], &b[..i])) / c[i];
        }
    }

    /// R x = b in place.
    pub fn r_solve(&self, b: &mut [f64]) {
        for i in (0..b.len()).rev() {
            let c = &self.r[i * self.n..i * self.n + i + 1];
            b[i] /= c[i];
            let t = b[i];
            axpy(-t, &c[..i], &mut b[..i]);
        }
    }

    /// Appends column (r, d) to R: the next column of Z joins the positive definite part.
    pub fn r_append(&mut self, r: &[f64], d: f64) {
        let k = self.k;
        let c = &mut self.r[k * self.n..k * self.n + k + 1];
        c[..k].copy_from_slice(r);
        c[k] = d;
        self.k = k + 1;
    }

    /// Applies (col j, col j+1) := (c col j - s col j+1, s col j + c col j+1) for consecutive j from `first`.
    /// By blocks of rows, so that every rotation of a block finds its columns in the cache.
    fn rotate_up(&mut self, first: usize, rots: &[(f64, f64)]) {
        let n = self.n;
        let mut r0 = 0;
        while r0 < n {
            let r1 = (r0 + 96).min(n);
            for (t, &(c, s)) in rots.iter().enumerate() {
                if s == 0.0 && c == 1.0 {
                    continue;
                }
                let j = first + t;
                let (a, b) = self.q.split_at_mut((j + 1) * n);
                rot(&mut a[j * n + r0..j * n + r1], &mut b[r0..r1], c, s);
            }
            r0 = r1;
        }
    }

    /// Adds a row whose Q'a is `qa`, keeping R (k = nz or k = nz - 1; needs nz > 0). The last column of Z becomes the new Y column.
    pub fn add_row_r(&mut self, qa: &[f64]) {
        let (n, nz, k) = (self.n, self.nz, self.k);
        let mut v = qa[..nz].to_vec();
        let mut rots = Vec::with_capacity(nz);
        for i in 0..nz - 1 {
            // c v[i+1] + s v[i] = r
            let (c, s, r) = givens(v[i + 1], v[i]);
            v[i] = 0.0;
            v[i + 1] = r;
            rots.push((c, s));
        }
        self.rotate_up(0, &rots);
        // R times the rotations among the first k columns, brought back to triangular form
        let mut left: Vec<(f64, f64)> = Vec::with_capacity(k);
        let mut i0 = 0;
        while i0 + 1 < k {
            // columns i0+1 .. i1 first take all row rotations of the earlier blocks, eight columns side by side
            let i1 = (i0 + 8).min(k - 1);
            chain(&mut self.r, n, i0 + 1, i1, &left);
            for i in i0..i1 {
                let (a, b) = self.r.split_at_mut((i + 1) * n);
                let ci = &mut a[i * n..i * n + i + 2];
                let cn = &mut b[..i + 2];
                for t in i0..i {
                    let (c, s) = left[t];
                    let (x, y) = (cn[t], cn[t + 1]);
                    cn[t] = c * x + s * y;
                    cn[t + 1] = -s * x + c * y;
                }
                ci[i + 1] = 0.0;
                let (c, s) = rots[i];
                rot(ci, cn, c, s);
                let (c, s, r) = givens(ci[i], ci[i + 1]);
                ci[i] = r;
                ci[i + 1] = 0.0;
                let (x, y) = (cn[i], cn[i + 1]);
                cn[i] = c * x + s * y;
                cn[i + 1] = -s * x + c * y;
                left.push((c, s));
            }
            i0 = i1;
        }
        self.k = k.saturating_sub(1);
        self.finish_row(qa, v[nz - 1]);
    }

    /// Adds a row by one reflection of Z; R is lost.
    pub fn add_row(&mut self, qa: &[f64]) {
        let (n, nz) = (self.n, self.nz);
        let mut v = qa[..nz].to_vec();
        let scale = inf(&v);
        let mut sigma = v[nz - 1];
        if scale > 0.0 && v[..nz - 1].iter().any(|&t| t != 0.0) {
            v.iter_mut().for_each(|t| *t /= scale);
            let nrm = norm2(&v);
            let s = if v[nz - 1] > 0.0 { -nrm } else { nrm };
            sigma = s * scale;
            v[nz - 1] -= s;
            let beta = 2.0 / dot(&v, &v);
            let w = self.z_times(&v);
            for (j, &t) in v.iter().enumerate() {
                if t != 0.0 {
                    axpy(-beta * t, &w, &mut self.q[j * n..(j + 1) * n]);
                }
            }
        }
        self.k = 0;
        self.finish_row(qa, sigma);
    }

    fn finish_row(&mut self, qa: &[f64], sigma: f64) {
        let m = self.l.len();
        let mut row: Vec<f64> = (0..m).map(|c| qa[self.n - 1 - c]).collect();
        row.push(sigma);
        self.l.push(row);
        self.nz -= 1;
    }

    /// Turns the last column of Z into a working row (its own normal).
    pub fn freeze_last(&mut self) {
        let mut row = vec![0.0; self.l.len()];
        row.push(1.0);
        self.l.push(row);
        self.nz -= 1;
        self.k = self.k.min(self.nz);
    }

    /// Removes row i; the freed direction becomes the last column of Z. R keeps describing the first k columns.
    pub fn del_row(&mut self, i: usize) {
        self.l.remove(i);
        let m = self.l.len();
        let mut rots: Vec<(f64, f64)> = Vec::with_capacity(m - i);
        for j in i..m {
            let row = &mut self.l[j];
            for (t, &(c, s)) in rots.iter().enumerate() {
                let (x, y) = (row[i + t], row[i + t + 1]);
                row[i + t] = c * x + s * y;
                row[i + t + 1] = -s * x + c * y;
            }
            let (c, s, r) = givens(row[j], row[j + 1]);
            row[j] = r;
            row.pop();
            rots.push((c, s));
        }
        // L's columns c, c+1 are Q's columns n-1-c, n-2-c
        let n = self.n;
        let mut r0 = 0;
        while r0 < n {
            let r1 = (r0 + 96).min(n);
            for (t, &(c, s)) in rots.iter().enumerate() {
                let hi = n - 1 - (i + t);
                let (a, b) = self.q.split_at_mut(hi * n);
                // x := c x + s y, y := -s x + c y with x the higher column
                rot(&mut a[(hi - 1) * n + r0..(hi - 1) * n + r1], &mut b[r0..r1], c, s);
            }
            r0 = r1;
        }
        self.nz += 1;
    }
}

/// Applies the rotations t of rows (t, t+1), t = 0, 1, ..., to columns j0..=j1 (at most 8) of the column-major `r`.
fn chain(r: &mut [f64], n: usize, j0: usize, j1: usize, left: &[(f64, f64)]) {
    if left.is_empty() {
        return;
    }
    let mut carry = [0.0f64; 8];
    let w = j1 + 1 - j0;
    let cols = &mut r[j0 * n..(j1 + 1) * n];
    for q in 0..w {
        carry[q] = cols[q * n];
    }
    let mut next = [0.0f64; 8];
    let mut out = [0.0f64; 8];
    for (t, &(c, s)) in left.iter().enumerate() {
        for (q, v) in next[..w].iter_mut().enumerate() {
            *v = cols[q * n + t + 1];
        }
        for q in 0..8 {
            out[q] = c * carry[q] + s * next[q];
            carry[q] = c * next[q] - s * carry[q];
        }
        for (q, v) in out[..w].iter().enumerate() {
            cols[q * n + t] = *v;
        }
    }
    for q in 0..w {
        cols[q * n + left.len()] = carry[q];
    }
}

/// (x, y) := (c x - s y, s x + c y)
fn rot(x: &mut [f64], y: &mut [f64], c: f64, s: f64) {
    for (a, b) in x.iter_mut().zip(y.iter_mut()) {
        let (u, v) = (*a, *b);
        *a = c * u - s * v;
        *b = s * u + c * v;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Random additions and removals; Q'Q = I, A_W Q = [0 L] and R'R = Z1'HZ1 are recomputed after each.
    #[test]
    fn updates_keep_the_factors() {
        let mut seed = 1u64;
        let mut rnd = move || {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            (seed >> 11) as f64 / (1u64 << 52) as f64 - 1.0
        };
        for n in [1usize, 2, 5, 17, 40] {
            let c: Vec<f64> = (0..n * n).map(|_| rnd()).collect();
            // H = C'C + I
            let h: Vec<f64> = (0..n * n).map(|t| dot(&c[(t / n) * n..(t / n + 1) * n], &c[(t % n) * n..(t % n + 1) * n]) + f64::from(u8::from(t / n == t % n))).collect();
            let hmul = |v: &[f64]| -> Vec<f64> { h.chunks_exact(n).map(|r| dot(r, v)).collect() };
            let mut f = Fact::new(n);
            let mut rows: Vec<Vec<f64>> = Vec::new();
            for j in 0..n {
                // R from nothing, a column at a time
                let hz = hmul(f.col(j));
                let mut r: Vec<f64> = (0..j).map(|i| dot(f.col(i), &hz)).collect();
                f.rt_solve(&mut r);
                let d = (dot(f.col(j), &hz) - dot(&r, &r)).sqrt();
                f.r_append(&r, d);
            }
            for _ in 0..150 {
                if f.nz > 0 && (rows.is_empty() || rnd() > -0.2) {
                    let a: Vec<f64> = (0..n).map(|_| rnd()).collect();
                    let qa = f.qt(&a);
                    f.add_row_r(&qa);
                    rows.push(a);
                } else {
                    let i = ((rnd() + 1.0) * 0.5 * rows.len() as f64) as usize % rows.len();
                    rows.remove(i);
                    f.del_row(i);
                    // the freed column joins R (sometimes it waits, as in the indefinite case)
                    if f.k + 1 == f.nz {
                        let hz = hmul(f.col(f.k));
                        let mut r: Vec<f64> = (0..f.k).map(|i| dot(f.col(i), &hz)).collect();
                        f.rt_solve(&mut r);
                        let d = (dot(f.col(f.k), &hz) - dot(&r, &r)).sqrt();
                        f.r_append(&r, d);
                    }
                }
                assert_eq!(f.nz + rows.len(), n);
                assert_eq!(f.k, f.nz);
                for i in 0..n {
                    for j in 0..n {
                        let want = f64::from(u8::from(i == j));
                        assert!((dot(f.col(i), f.col(j)) - want).abs() < 1e-12);
                    }
                }
                for (i, a) in rows.iter().enumerate() {
                    let qa = f.qt(a);
                    for (j, v) in qa.iter().enumerate() {
                        let c = n - 1 - j;
                        let want = if c <= i { f.l[i][c] } else { 0.0 };
                        assert!((v - want).abs() < 1e-11, "row {i} column {c}: {v} {want}");
                    }
                }
                for j in 0..f.k {
                    let hz = hmul(f.col(j));
                    for i in 0..=j {
                        let rr = dot(&f.r[i * n..i * n + i + 1], &f.r[j * n..j * n + i + 1]);
                        assert!((rr - dot(f.col(i), &hz)).abs() < 1e-10);
                    }
                }
            }
        }
    }
}
