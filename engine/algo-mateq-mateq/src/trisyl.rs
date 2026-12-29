//! The triangular kernel: R Y + Y S = scale F (Sylvester) or R Y S - tau Y = scale F (Stein), with R and S
//! upper triangular (complex) or upper quasi-triangular (real; the 2x2 blocks need not be standardized).
//! Recursive splitting down to small blocks, block back substitution there.

use crate::dense::{flip_cols, flip_ct, flip_rows, fro, max_abs, scaled, sub_mul};
use crate::types::{poll, Error, Scalar};
use eig_dense::Cancel;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    Sylvester,
    /// R Y S - tau Y, 0 <= tau <= 1
    Stein { tau: f64 },
}

/// The operator on m x n matrices given by triangular R (m x m) and S (n x n).
pub struct TriOp<T> {
    pub kind: Kind,
    pub m: usize,
    pub n: usize,
    r: Vec<T>,
    s: Vec<T>,
    smin: f64,
}

/// The state of one solve: the scale 2^-down, and the smallest pivot met.
struct Run<'a, T> {
    op: &'a TriOp<T>,
    down: i64,
    pivot: f64,
    cancel: Cancel<'a>,
}

/// Blocks up to this size are solved by back substitution.
const LEAF: usize = 24;
/// Solution entries are kept below this by scaling the whole right-hand side (SPEC.md, "Overflow").
const BIG_EXP: i32 = 800;

/// Solves the k x k system (k <= 4) by Gaussian elimination with complete pivoting; a pivot below `smin` is
/// replaced by `smin`. Returns the smallest pivot modulus (before replacement).
/// Adapted from dlasy2.f, LAPACK 3.12.0.
pub fn small_solve<T: Scalar>(a: &mut [[T; 4]; 4], b: &mut [T; 4], k: usize, smin: f64) -> f64 {
    let mut perm = [0usize, 1, 2, 3];
    let mut least = f64::INFINITY;
    for s in 0..k {
        let (mut pr, mut pc, mut pv) = (s, s, -1.0);
        for (i, row) in a.iter().enumerate().take(k).skip(s) {
            for (j, v) in row.iter().enumerate().take(k).skip(s) {
                if v.abs() > pv {
                    (pr, pc, pv) = (i, j, v.abs());
                }
            }
        }
        a.swap(s, pr);
        b.swap(s, pr);
        if pc != s {
            a.iter_mut().for_each(|row| row.swap(s, pc));
            perm.swap(s, pc);
        }
        let d = a[s][s].abs();
        least = least.min(d);
        if !(d > smin) {
            a[s][s] = T::real(smin);
        }
        for i in s + 1..k {
            let f = a[i][s].div(a[s][s]);
            if f != T::default() {
                for j in s + 1..k {
                    a[i][j] = a[i][j] - f * a[s][j];
                }
                b[i] = b[i] - f * b[s];
            }
        }
    }
    let mut y = [T::default(); 4];
    for s in (0..k).rev() {
        let mut v = b[s];
        for j in s + 1..k {
            v = v - a[s][j] * y[j];
        }
        y[s] = v.div(a[s][s]);
    }
    for s in 0..k {
        b[perm[s]] = y[s];
    }
    least
}

/// 2 if a 2x2 block starts at j, else 1.
#[inline]
fn block_at<T: Scalar>(t: &[T], n: usize, j: usize) -> usize {
    if j + 1 < n && t[j + 1 + j * n] != T::default() {
        2
    } else {
        1
    }
}

/// The middle of lo..hi, moved off a 2x2 block.
fn split<T: Scalar>(t: &[T], n: usize, lo: usize, hi: usize) -> usize {
    let mid = lo + (hi - lo) / 2;
    if t[mid + (mid - 1) * n] != T::default() {
        mid + 1
    } else {
        mid
    }
}

impl<T: Scalar> TriOp<T> {
    /// R and S must be upper (quasi-)triangular with entries below 2^14 in modulus (the callers scale).
    pub fn new(kind: Kind, r: Vec<T>, m: usize, s: Vec<T>, n: usize) -> TriOp<T> {
        let (a, b) = (max_abs(&r), max_abs(&s));
        let size = match kind {
            Kind::Sylvester => a.max(b),
            Kind::Stein { tau } => tau.max(a * b),
        };
        TriOp { kind, m, n, r, s, smin: f64::EPSILON * size }
    }

    /// The norm the pivots are measured against: ||R|| + ||S|| or ||R|| ||S|| + tau (Frobenius).
    pub fn size(&self) -> f64 {
        match self.kind {
            Kind::Sylvester => fro(&self.r) + fro(&self.s),
            Kind::Stein { tau } => fro(&self.r) * fro(&self.s) + tau,
        }
    }

    /// The adjoint operator, reversed: M*(W) = F is `adjoint` applied to J W J with right-hand side J F J.
    pub fn adjoint(&self) -> TriOp<T> {
        TriOp { kind: self.kind, m: self.m, n: self.n, r: flip_ct(&self.r, self.m), s: flip_ct(&self.s, self.n), smin: self.smin }
    }

    /// Overwrites F by Y. Returns d >= 0, where scale = 2^-d. `Err(Singular)` if a diagonal block is singular
    /// to working precision (a pivot at most 2^-52 max|operator|). F must hold entries below 2 in modulus.
    pub fn solve(&self, f: &mut [T], cancel: Cancel) -> Result<i64, Error> {
        if self.m == 0 || self.n == 0 {
            return Ok(0);
        }
        let mut run = Run { op: self, down: 0, pivot: f64::INFINITY, cancel };
        run.rec(0, self.m, 0, self.n, f)?;
        if !(run.pivot > self.smin) {
            return Err(Error::Singular);
        }
        Ok(run.down)
    }

    /// Solves for an F of any size: scales it, solves, scales back. `Err(Overflow)` if Y is not representable.
    pub fn solve_any(&self, f: &[T], cancel: Cancel) -> Result<Vec<T>, Error> {
        let e = crate::dense::exponent(max_abs(f));
        let mut y = scaled(f, -e);
        let d = self.solve(&mut y, cancel)?;
        let y = scaled(&y, (d + i64::from(e)).clamp(-5000, 5000) as i32);
        if crate::dense::all_finite(&y) {
            Ok(y)
        } else {
            Err(Error::Overflow)
        }
    }

    /// An estimate, from above, of sep = min ||M(Y)||_F / ||Y||_F, by inverse iteration on M M*: at most three
    /// steps of two solves, fewer when a step changes the estimate by less than a quarter.
    pub fn sep(&self, cancel: Cancel) -> Result<f64, Error> {
        let len = self.m * self.n;
        if len == 0 {
            return Ok(f64::INFINITY);
        }
        let adj = self.adjoint();
        let mut v: Vec<T> = mixed(len);
        let mut best = f64::INFINITY;
        for _ in 0..3 {
            let before = best;
            for (o, flip) in [(self, false), (&adj, true)] {
                poll(cancel)?;
                let nv = fro(&v);
                if !(nv > 0.0 && nv.is_finite()) {
                    return Ok(best);
                }
                v.iter_mut().for_each(|x| *x = x.scale(1.0 / nv));
                if flip {
                    flip_cols(&mut v, self.m);
                    flip_rows(&mut v, self.m);
                }
                let d = o.solve(&mut v, cancel)?;
                if flip {
                    flip_cols(&mut v, self.m);
                    flip_rows(&mut v, self.m);
                }
                best = best.min(crate::dense::ldexp(1.0 / fro(&v), -d.min(5000) as i32));
            }
            if best > 0.75 * before {
                break;
            }
        }
        Ok(best)
    }
}

/// Fixed numbers in (-1, 1) of both signs: a linear congruential sequence with the multiplier of Knuth's MMIX generator.
pub fn mixed<T: Scalar>(len: usize) -> Vec<T> {
    let mut state = 0x9e37_79b9_7f4a_7c15u64;
    let next = |_| {
        state = state.wrapping_mul(0x5851_f42d_4c95_7f2d).wrapping_add(0x1405_7b7e_f767_814f);
        T::real((state >> 11) as f64 * 2f64.powi(-52) - 1.0)
    };
    (0..len).map(next).collect()
}

impl<T: Scalar> Run<'_, T> {
    /// Rows k0..k1 and columns l0..l1 of Y; the contributions of the already solved parts outside this block
    /// have been subtracted from it.
    fn rec(&mut self, k0: usize, k1: usize, l0: usize, l1: usize, y: &mut [T]) -> Result<(), Error> {
        let (m, n) = (self.op.m, self.op.n);
        let (dm, dn) = (k1 - k0, l1 - l0);
        if dm <= LEAF && dn <= LEAF {
            poll(self.cancel)?;
            self.leaf(k0, k1, l0, l1, y);
            return Ok(());
        }
        let (r, s) = (&self.op.r, &self.op.s);
        if dm >= dn {
            // the lower rows first, then F1 -= R12 Y2 (S)
            let mid = split(r, m, k0, k1);
            if mid >= k1 {
                return Ok(()); // (not reached: dm > 24)
            }
            self.rec(mid, k1, l0, l1, y)?;
            let mut y2 = Vec::with_capacity((k1 - mid) * dn);
            for j in l0..l1 {
                y2.extend_from_slice(&y[mid + j * m..k1 + j * m]);
            }
            if let Kind::Stein { .. } = self.op.kind {
                y2 = crate::dense::mul(&y2, &self.block(s, n, l0, l1, l0, l1), k1 - mid, dn, dn, self.cancel)?;
            }
            sub_mul(mid - k0, dn, k1 - mid, &r[k0 + mid * m..], m, &y2, k1 - mid, &mut y[k0 + l0 * m..], m, self.cancel)?;
            self.rec(k0, mid, l0, l1, y)
        } else {
            let mid = split(s, n, l0, l1);
            if mid >= l1 {
                return Ok(());
            }
            self.rec(k0, k1, l0, mid, y)?;
            // F2 -= (R) Y1 S12
            let (left, right) = y.split_at_mut(mid * m);
            let s12 = &s[l0 + mid * n..];
            match self.op.kind {
                Kind::Sylvester => sub_mul(dm, l1 - mid, mid - l0, &left[k0 + l0 * m..], m, s12, n, &mut right[k0..], m, self.cancel)?,
                Kind::Stein { .. } => {
                    let mut w = vec![T::default(); dm * (l1 - mid)];
                    sub_mul(dm, l1 - mid, mid - l0, &left[k0 + l0 * m..], m, s12, n, &mut w, dm, self.cancel)?;
                    w.iter_mut().for_each(|x| *x = -*x);
                    sub_mul(dm, l1 - mid, dm, &r[k0 + k0 * m..], m, &w, dm, &mut right[k0..], m, self.cancel)?;
                }
            }
            self.rec(k0, k1, mid, l1, y)
        }
    }

    fn block(&self, t: &[T], n: usize, r0: usize, r1: usize, c0: usize, c1: usize) -> Vec<T> {
        let mut b = Vec::with_capacity((r1 - r0) * (c1 - c0));
        for j in c0..c1 {
            b.extend_from_slice(&t[r0 + j * n..r1 + j * n]);
        }
        b
    }

    /// Block back substitution, adapted from dtrsyl.f, LAPACK 3.12.0.
    fn leaf(&mut self, k0: usize, k1: usize, l0: usize, l1: usize, y: &mut [T]) {
        let (m, n) = (self.op.m, self.op.n);
        let (r, s) = (&self.op.r, &self.op.s);
        let dm = k1 - k0;
        let mut l = l0;
        while l < l1 {
            let q = block_at(s, n, l);
            // the columns already solved: W = Y[:, l0..l] S[l0..l, l..l+q], then F -= W or R W
            if l > l0 {
                let mut w = [[T::default(); LEAF + 1]; 2];
                for (c, wc) in w.iter_mut().enumerate().take(q) {
                    for j in l0..l {
                        let t = s[j + (l + c) * n];
                        if t != T::default() {
                            for (x, &v) in wc.iter_mut().zip(&y[k0 + j * m..k1 + j * m]) {
                                *x = *x + v * t;
                            }
                        }
                    }
                    let col = &mut y[k0 + (l + c) * m..k1 + (l + c) * m];
                    match self.op.kind {
                        Kind::Sylvester => col.iter_mut().zip(wc.iter()).for_each(|(x, &v)| *x = *x - v),
                        Kind::Stein { .. } => {
                            for (p, &t) in wc.iter().enumerate().take(dm) {
                                // (R's column p has entries down to the subdiagonal)
                                let top = (p + 2).min(dm);
                                for (x, &v) in col[..top].iter_mut().zip(&r[k0 + (k0 + p) * m..]) {
                                    *x = *x - v * t;
                                }
                            }
                        }
                    }
                }
            }
            let sll = [[s[l + l * n], if q == 2 { s[l + (l + 1) * n] } else { T::default() }], if q == 2 { [s[l + 1 + l * n], s[l + 1 + (l + 1) * n]] } else { [T::default(); 2] }];
            let mut k = k1;
            while k > k0 {
                let p = if k >= k0 + 2 && r[k - 1 + (k - 2) * m] != T::default() { 2 } else { 1 };
                k -= p;
                // the Kronecker system of this block: unknowns y[k + i, l + j], numbered i + j p
                let mut a = [[T::default(); 4]; 4];
                let mut b = [T::default(); 4];
                for j in 0..q {
                    for i in 0..p {
                        let row = i + j * p;
                        b[row] = y[k + i + (l + j) * m];
                        match self.op.kind {
                            Kind::Sylvester => {
                                for c in 0..p {
                                    a[row][c + j * p] = a[row][c + j * p] + r[k + i + (k + c) * m];
                                }
                                for (c, srow) in sll.iter().enumerate().take(q) {
                                    a[row][i + c * p] = a[row][i + c * p] + srow[j];
                                }
                            }
                            Kind::Stein { tau } => {
                                for c in 0..p {
                                    for (d, srow) in sll.iter().enumerate().take(q) {
                                        a[row][c + d * p] = r[k + i + (k + c) * m] * srow[j];
                                    }
                                }
                                a[row][row] = a[row][row] - T::real(tau);
                            }
                        }
                    }
                }
                self.pivot = self.pivot.min(small_solve(&mut a, &mut b, p * q, self.op.smin));
                let big = b.iter().take(p * q).fold(0.0f64, |m, x| m.max(x.big()));
                let mut fac = 1.0;
                let over = crate::dense::exponent(big) - (BIG_EXP - 1);
                if over > 0 {
                    fac = 2f64.powi(-over);
                    y.iter_mut().for_each(|x| *x = x.scale(fac));
                    self.down += i64::from(over);
                }
                for j in 0..q {
                    for i in 0..p {
                        y[k + i + (l + j) * m] = b[i + j * p].scale(fac);
                    }
                }
                // the rows above: F[k0..k, l+c] -= R[k0..k, k+i] V[i, c], V = Y_kl or Y_kl S_ll
                for c in 0..q {
                    for i in 0..p {
                        let v = match self.op.kind {
                            Kind::Sylvester => y[k + i + (l + c) * m],
                            Kind::Stein { .. } => (0..q).fold(T::default(), |t, j| t + y[k + i + (l + j) * m] * sll[j][c]),
                        };
                        let rc = &r[k0 + (k + i) * m..k + (k + i) * m];
                        for (x, &t) in y[k0 + (l + c) * m..k + (l + c) * m].iter_mut().zip(rc) {
                            *x = *x - t * v;
                        }
                    }
                }
            }
            l += q;
        }
    }
}
