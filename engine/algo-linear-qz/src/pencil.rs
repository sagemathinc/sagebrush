//! The working state: H and T with the accumulated Q and Z, A = Q H Z^H, B = Q T Z^H, and the elementary
//! unitary operations on them.

use crate::c64::C64;
use crate::scalar::Scalar;

/// All matrices n x n, column-major. `q`, `z` are empty when they aren't wanted.
pub(crate) struct Pencil<F> {
    pub n: usize,
    pub h: Vec<F>,
    pub t: Vec<F>,
    pub q: Vec<F>,
    pub z: Vec<F>,
}

/// Columns x and y of a matrix with n rows, rows 0..len.
#[inline]
fn two<F>(m: &mut [F], n: usize, x: usize, y: usize, lo: usize, hi: usize) -> (&mut [F], &mut [F]) {
    if x < y {
        let (a, b) = m.split_at_mut(y * n);
        (&mut a[x * n + lo..x * n + hi], &mut b[lo..hi])
    } else {
        let (a, b) = m.split_at_mut(x * n);
        (&mut b[lo..hi], &mut a[y * n + lo..y * n + hi])
    }
}

/// (x, y) := (c x + s y, c y - conj(s) x) for columns x, y, rows lo..hi
#[inline]
pub(crate) fn rot_cols<F: Scalar>(m: &mut [F], n: usize, x: usize, y: usize, c: f64, s: F, lo: usize, hi: usize) {
    if lo >= hi {
        return;
    }
    let sc = s.conj();
    let (a, b) = two(m, n, x, y, lo, hi);
    for (u, v) in a.iter_mut().zip(b) {
        let (p, r) = (*u, *v);
        *u = p.scale(c) + s * r;
        *v = r.scale(c) - sc * p;
    }
}

/// the same for rows x, y, columns lo..hi
#[inline]
pub(crate) fn rot_rows<F: Scalar>(m: &mut [F], n: usize, x: usize, y: usize, c: f64, s: F, lo: usize, hi: usize) {
    let sc = s.conj();
    for col in m[lo * n..hi.max(lo) * n].chunks_exact_mut(n) {
        let (p, r) = (col[x], col[y]);
        col[x] = p.scale(c) + s * r;
        col[y] = r.scale(c) - sc * p;
    }
}

impl<F: Scalar> Pencil<F> {
    pub fn h(&self, i: usize, j: usize) -> F {
        self.h[i + j * self.n]
    }
    pub fn t(&self, i: usize, j: usize) -> F {
        self.t[i + j * self.n]
    }
    pub fn set_h(&mut self, i: usize, j: usize, v: F) {
        let n = self.n;
        self.h[i + j * n] = v;
    }
    pub fn set_t(&mut self, i: usize, j: usize, v: F) {
        let n = self.n;
        self.t[i + j * n] = v;
    }
    /// The rotation G = [c s; -conj(s) c] on rows i, i+1: H from column `hc`, T from column `tc`, up to `hi`;
    /// Q := Q G^H.
    pub fn left(&mut self, i: usize, c: f64, s: F, hc: usize, tc: usize, hi: usize) {
        let n = self.n;
        rot_rows(&mut self.h, n, i, i + 1, c, s, hc, hi);
        rot_rows(&mut self.t, n, i, i + 1, c, s, tc, hi);
        if !self.q.is_empty() {
            rot_cols(&mut self.q, n, i, i + 1, c, s.conj(), 0, n);
        }
    }
    /// (column x, column y) := (c x + s y, c y - conj(s) x) in H (rows lo..hh), T (rows lo..th) and Z.
    #[allow(clippy::too_many_arguments)]
    pub fn right(&mut self, x: usize, y: usize, c: f64, s: F, lo: usize, hh: usize, th: usize) {
        let n = self.n;
        rot_cols(&mut self.h, n, x, y, c, s, lo, hh);
        rot_cols(&mut self.t, n, x, y, c, s, lo, th);
        if !self.z.is_empty() {
            rot_cols(&mut self.z, n, x, y, c, s, 0, n);
        }
    }
    /// Multiplies column j of H, T (rows lo..=j) and Z by the unit number u.
    pub fn phase_col(&mut self, j: usize, u: F, lo: usize) {
        let n = self.n;
        for m in [&mut self.h, &mut self.t] {
            m[j * n + lo..j * n + j + 1].iter_mut().for_each(|v| *v = *v * u);
        }
        if !self.z.is_empty() {
            self.z[j * n..j * n + n].iter_mut().for_each(|v| *v = *v * u);
        }
    }
    /// Is row i the first row of a 2 x 2 diagonal block?
    pub fn pair(&self, i: usize) -> bool {
        i + 1 < self.n && self.h(i + 1, i) != F::ZERO
    }
    /// Makes T's diagonal real and >= 0 in the 1 x 1 blocks of rows from..to, and S's where T's is 0.
    pub fn standard_signs(&mut self, from: usize, to: usize, schur: bool) {
        let mut i = from;
        while i < to {
            if self.pair(i) {
                i += 2;
                continue;
            }
            let (s, t) = (self.h(i, i), self.t(i, i));
            let d = if t != F::ZERO { t } else { s };
            if d != F::ZERO {
                let u = d.phase().conj();
                if u != F::ONE {
                    self.phase_col(i, u, if schur { 0 } else { i });
                }
                // exactly real
                if t != F::ZERO {
                    self.set_t(i, i, F::re(t.modulus()));
                } else {
                    self.set_h(i, i, F::re(s.modulus()));
                }
            }
            // (a zero is +0, so that S/T there is +infinity)
            if t == F::ZERO {
                self.set_t(i, i, F::ZERO);
            }
            i += 1;
        }
    }
    /// Is the 2 x 2 block at row i in standard form: T diagonal, t1 >= t2 > 0, complex eigenvalues?
    pub fn standard_block(&self, i: usize) -> bool {
        let (a, b) = self.block(i);
        b[1] == 0.0 && b[0] >= b[2] && b[2] > 0.0 && matches!(crate::real::two(a, b), crate::real::Two::Complex(..))
    }
    fn block(&self, i: usize) -> ([f64; 4], [f64; 3]) {
        let r = |f: F| f.c().re;
        (
            [r(self.h(i, i)), r(self.h(i, i + 1)), r(self.h(i + 1, i)), r(self.h(i + 1, i + 1))],
            [r(self.t(i, i)), r(self.t(i, i + 1)), r(self.t(i + 1, i + 1))],
        )
    }
    /// The pairs (alpha, beta) in the order of the diagonal (SPEC.md, "alpha and beta").
    pub fn pairs(&self) -> (Vec<C64>, Vec<f64>) {
        let (mut al, mut be) = (Vec::with_capacity(self.n), Vec::with_capacity(self.n));
        let mut i = 0;
        while i < self.n {
            if self.pair(i) {
                let (a, b) = self.block(i);
                let (x, y) = crate::real::block_pairs(a, b);
                al.extend(x);
                be.extend(y);
                i += 2;
            } else {
                al.push(self.h(i, i).c());
                be.push(self.t(i, i).c().re);
                i += 1;
            }
        }
        (al, be)
    }
}
