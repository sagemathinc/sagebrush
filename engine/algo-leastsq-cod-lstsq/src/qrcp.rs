//! QR with column pivoting, blocked (Quintana-Orti, Sun and Bischof 1998; LAPACK's dgeqp3 and dlaqps), with column
//! norms that are never downdated past the point where the downdate is accurate (Drmac and Bujanovic 2008).
//!
//! In a block, A's stored trailing part is out of date by V F^H. Each step brings one column and one row up to date;
//! the rest is one matrix product at the block's end.
//!
//! The norms. For each column, alpha is the norm of its remaining part when last computed from the entries, and t is
//! 1 - sum (|r_ij| / alpha)^2 over the rows finished since. The remaining norm is alpha sqrt(t). Every term is
//! subtracted from t once, with an absolute error of a few u, so t's error doesn't grow by the factor 1/t at every step as it
//! can in the recurrence norm := norm sqrt(1 - (r/norm)^2).
//!
//! When a norm is computed anew. Beside alpha we keep `size`, the size of the numbers whose rounding errors the column's entries carry: alpha itself
//! if the norm was taken from the stored column, the norm at the block's start if it was taken from a copy brought up to date on the side, and in
//! both cases at least UNDER m, under which the errors of underflow (up to about 2^-1074 for each product) are more than those of rounding. So the
//! square alpha^2 t has an absolute error of c u size alpha, the first norm's own included, and it is used only while
//! alpha^2 t > GAMMA size alpha, that is, while its relative error is under c u / GAMMA. This is the only rule: [`Norms::sound`].
//!
//! Tiny remainders. When every remaining column is under 2^-600 (a matrix of low rank: what remains is rounding error, then the rounding errors of that,
//! and so on), the remaining rows and columns are multiplied by a power of two. The reflectors are the same, no arithmetic is done near
//! underflow, and R's rows are brought back at the end, each entry rounded once.

use crate::house::larfg;
use crate::scalar::{axpy, exponent, gemv_add, gemv_h, gemv_h_long, ldexp, nrm2, scale2, Ctx, Scalar};
use crate::types::{zeros, LsError};

/// The relative error of a norm's square is at most about c u / GAMMA.
const GAMMA: f64 = 1.0 / 67108864.0; // 2^-26, the square root of 2^-52 (LAPACK: of 2^-53)
/// 2^-1021: u times this is 2^-1074
const UNDER: f64 = 2.0 * f64::MIN_POSITIVE;
/// (measured, RESULTS.md)
fn block_size(k: usize) -> usize {
    if k < 512 {
        32
    } else {
        48
    }
}

fn part<T: Scalar>(x: T, alpha: f64) -> f64 {
    let (a, b) = (x.re() / alpha, x.im() / alpha);
    a * a + b * b
}

/// The columns' norms.
struct Norms {
    /// the norm now
    now: Vec<f64>,
    alpha: Vec<f64>,
    t: Vec<f64>,
    /// the size of the numbers whose rounding errors the column has
    size: Vec<f64>,
    /// the norm at the block's start
    base: Vec<f64>,
    /// the least `size`
    under: f64,
    gamma: f64,
}
impl Norms {
    /// The norm x of column j's remaining entries, which were computed from numbers of the size `from`.
    fn set(&mut self, j: usize, x: f64, from: f64) {
        (self.now[j], self.alpha[j], self.t[j], self.size[j]) = (x, x, 1.0, from.max(x).max(self.under));
    }
    /// Is alpha^2 t over GAMMA size alpha? (Not for a NaN.)
    fn sound(&self, j: usize) -> bool {
        self.t[j] * self.alpha[j] > self.gamma * self.size[j]
    }
    fn swap(&mut self, i: usize, j: usize) {
        for v in [&mut self.now, &mut self.alpha, &mut self.t, &mut self.size, &mut self.base] {
            v.swap(i, j);
        }
    }
}

/// The place in `now` of the first norm within `tie` of the largest; None if all are 0. If `e` isn't empty, column j's norm is
/// 2^e[perm[j]] times now[j].
fn pick(now: &[f64], perm: &[usize], e: &[i32], tie: f64) -> Option<usize> {
    if e.is_empty() {
        let mx = now.iter().fold(0.0f64, |a, b| a.max(*b));
        return if mx == 0.0 { None } else { now.iter().position(|x| *x >= mx * (1.0 - tie)) };
    }
    let top = now.iter().zip(perm).filter(|(x, _)| **x > 0.0).map(|(x, p)| exponent(*x) + e[*p]).max()?;
    let mut v = now.iter().zip(perm).map(|(x, p)| ldexp(*x, e[*p] - top));
    let mx = v.clone().fold(0.0f64, f64::max);
    v.position(|x| x >= mx * (1.0 - tie))
}

/// A remainder smaller than this is multiplied up.
const TINY: i32 = -600;
/// So many columns go between two questions to `cancel` in a pass over one row of them.
const PASS: usize = 1 << 18;

fn swap_cols<T: Scalar>(a: &mut [T], m: usize, i: usize, j: usize) {
    if i == j {
        return;
    }
    let (i, j) = (i.min(j), i.max(j));
    let (l, r) = a.split_at_mut(j * m);
    l[i * m..(i + 1) * m].swap_with_slice(&mut r[..m]);
}

/// A P = Q R in place (m x n by columns): R in the upper triangle, the reflectors below it. Returns their taus and
/// the permutation: column j of A P is column perm[j] of A. Remaining columns whose norms are within the relative
/// distance `tie` of the largest count as tied; of tied columns the first in the present order is taken. If `e` isn't empty, column j of
/// A is 2^e[j] times what `a` holds; Q and P are A's, and R's columns keep these factors.
pub(crate) fn geqp3<T: Scalar>(cx: &mut Ctx, a: &mut [T], m: usize, n: usize, e: &[i32], tie: f64) -> Result<(Vec<T>, Vec<usize>), LsError> {
    let k = m.min(n);
    let mut perm = zeros::<usize>(n)?;
    perm.iter_mut().enumerate().for_each(|(i, p)| *p = i);
    let mut tau = zeros::<T>(k)?;
    cx.check()?;
    if k == 0 {
        return Ok((tau, perm));
    }
    // (ties can only be told from differences if the norms are better than that)
    let gamma = if tie > 0.0 { 0.01 } else { GAMMA };
    let mut v = Norms { now: zeros(n)?, alpha: zeros(n)?, t: zeros(n)?, size: zeros(n)?, base: zeros(n)?, under: UNDER * m as f64, gamma };
    for j in 0..n {
        cx.ask(j, m)?;
        v.set(j, nrm2(&a[j * m..(j + 1) * m]), 0.0);
    }
    let nb = block_size(k).min(k);
    let mut f = zeros::<T>(n * nb)?;
    let mut fh = zeros::<T>(n * nb)?;
    let mut tmp = zeros::<T>(m.saturating_add(n).saturating_add(nb))?;
    let mut flagged: Vec<usize> = zeros(n)?;
    // R's rows from the first number on are held 2^(the second) too large; the last pair is the present one
    let mut raised: Vec<(usize, i32)> = Vec::new();
    let mut p = 0;
    while p < k {
        let top = v.now[p..].iter().fold(0.0f64, |a, b| a.max(*b));
        if top > 0.0 && exponent(top) < TINY {
            let by = -exponent(top);
            let sum = raised.last().map_or(0, |r| r.1) + by;
            if sum > 1080 {
                // every entry left rounds to 0: the largest column's norm is under 2 2^-1080
                for j in p..n {
                    cx.ask(j - p, m)?;
                    a[j * m + p..(j + 1) * m].fill(T::default());
                }
                break;
            }
            raised.push((p, sum));
            for j in p..n {
                cx.ask(j - p, m)?;
                let c = &mut a[j * m + p..(j + 1) * m];
                c.iter_mut().for_each(|x| *x = scale2(*x, by));
                v.set(j, nrm2(c), 0.0);
            }
        }
        // one block: the columns p, p+1, ...
        for j in p..n {
            v.base[j] = v.now[j];
        }
        let w = nb.min(k - p);
        let (mut kb, mut stale) = (0, false);
        while kb < w && !stale {
            cx.check()?;
            let c = p + kb; // this step's column and row
            let Some(q) = pick(&v.now[c..], &perm[c..], e, tie) else { break };
            let q = c + q;
            swap_cols(a, m, c, q);
            if q != c {
                perm.swap(c, q);
                v.swap(c, q);
                for l in 0..kb {
                    f.swap(l * n + c, l * n + q);
                }
            }
            let (left, right) = a.split_at_mut(c * m);
            let (col, right) = right.split_at_mut(m);
            let col = &mut col[c..];
            // the column: -= V conj(F's row)
            for l in 0..kb {
                tmp[l] = -f[l * n + c].conj();
            }
            gemv_add(col, &left[p * m..], m, c, &tmp[..kb]);
            let alpha = col[0];
            let (beta, tc) = larfg(alpha, &mut col[1..]);
            tau[c] = tc;
            col[0] = T::ONE;
            let rest = n - c - 1;
            {
                // F's new column: tau (A^H v - F V^H v)
                let (fl, fr) = f.split_at_mut(kb * n);
                let fc = &mut fr[c + 1..n];
                if tc != T::default() && rest > 0 {
                    gemv_h_long(cx, fc, right, m, c, col)?;
                    gemv_h(&mut tmp[..kb], &left[p * m..], m, c, col);
                    tmp[..kb].iter_mut().for_each(|x| *x = -*x);
                    if kb > 0 {
                        gemv_add(fc, fl, n, c + 1, &tmp[..kb]);
                    }
                    fc.iter_mut().for_each(|x| *x = *x * tc);
                    cx.after((kb + 1) * rest)?;
                } else {
                    fc.fill(T::default());
                }
            }
            // the row: -= (row of V) F^H
            for l in 0..kb {
                tmp[l] = left[(p + l) * m + c].conj();
            }
            tmp[kb] = T::ONE;
            let (coef, row) = tmp.split_at_mut(kb + 1);
            let row = &mut row[..rest];
            row.fill(T::default());
            gemv_add(row, &f, n, c + 1, coef);
            cx.after((kb + 1) * rest)?;
            let mut nf = 0;
            for j in 0..rest {
                if (j + 1) % PASS == 0 {
                    cx.check()?;
                }
                let x = &mut right[j * m + c];
                *x = *x - row[j].conj();
                let j1 = c + 1 + j;
                if c + 1 == m {
                    v.now[j1] = 0.0;
                } else if v.now[j1] != 0.0 {
                    v.t[j1] -= part(*x, v.alpha[j1]);
                    if !v.sound(j1) {
                        flagged[nf] = j1;
                        nf += 1;
                    } else {
                        v.now[j1] = v.alpha[j1] * v.t[j1].sqrt();
                    }
                }
            }
            kb += 1;
            if nf * kb > rest || kb == w {
                // (many: finish the block now, and take them from the updated columns)
                stale = nf > 0;
                flagged[..nf].iter().for_each(|j| v.now[*j] = f64::NAN);
            } else {
                for (i, &j) in flagged[..nf].iter().enumerate() {
                    if (i + 1) % PASS == 0 {
                        cx.check()?;
                    }
                    // the up-to-date column j, on the side
                    let z = &mut tmp[..m - c - 1];
                    z.copy_from_slice(&right[(j - c - 1) * m + c + 1..(j - c) * m]);
                    for l in 0..kb {
                        let g = f[l * n + j].conj();
                        let vl = if l + 1 == kb { &col[1..] } else { &left[(p + l) * m + c + 1..(p + l + 1) * m] };
                        axpy(z, -g, vl);
                    }
                    // (the copy has the errors of numbers as large as the column was at the block's start)
                    v.set(j, nrm2(z), v.base[j]);
                    if !v.sound(j) {
                        // (as small as these: wait for the real column)
                        v.now[j] = f64::NAN;
                        stale = true;
                    }
                }
            }
            a[c * m + c] = T::from_re(beta);
        }
        // the rest of the matrix: -= V F^H
        let c = p + kb;
        if kb > 0 && c < n && c < m {
            let (left, right) = a.split_at_mut(c * m);
            let vv = &left[p * m..];
            if kb <= 4 {
                for j in c..n {
                    if (j - c + 1) % PASS == 0 {
                        cx.check()?;
                    }
                    for l in 0..kb {
                        tmp[l] = -f[l * n + j].conj();
                    }
                    gemv_add(&mut right[(j - c) * m + c..(j - c + 1) * m], vv, m, c, &tmp[..kb]);
                }
            } else {
                for (j, h) in (c..n).zip(fh.chunks_exact_mut(kb)) {
                    for l in 0..kb {
                        h[l] = f[l * n + j].conj();
                    }
                }
                cx.after(kb * (n - c))?;
                T::gemm(cx, true, m - c, n - c, kb, &vv[c..], m, &fh, kb, &mut right[c..], m)?;
            }
        }
        if kb == 0 {
            // every remaining column is zero
            break;
        }
        if c < k {
            // (when a block ended because every norm was zero, all of them are looked at again)
            let all = v.now[c..].iter().all(|x| *x == 0.0);
            for j in c..n {
                cx.ask(j - c, m)?;
                if all || v.now[j].is_nan() {
                    v.set(j, nrm2(&a[j * m + c..(j + 1) * m]), 0.0);
                }
            }
        }
        p = c;
    }
    if let Some(&(first, _)) = raised.first() {
        let mut down = zeros::<i32>(k)?;
        for (from, by) in raised {
            down[from..].fill(-by);
        }
        for j in first..n {
            cx.ask(j - first, m)?;
            for i in first..k.min(j + 1) {
                a[j * m + i] = scale2(a[j * m + i], down[i]);
            }
        }
    }
    Ok((tau, perm))
}
