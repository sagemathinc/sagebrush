//! QR with column pivoting, blocked, that stops after k columns or when a rule says so; the rest of the matrix is up to date then.
//! Adapted from `qrcp.rs` of the pack nu.la-cod-lstsq (its block step follows LAPACK's dgeqp3 and dlaqps, and Quintana-Orti, Sun and Bischof 1998; its norms Drmac and Bujanovic 2008), without its columns' exponents, its ties and its
//! multiplying up of tiny remainders: here a remainder under 2^-900 counts as zero (the matrix comes with its largest entry at 2^900).
//!
//! The norms. For each column, alpha is the norm of its remaining part when last computed from the entries, and t is
//! 1 - sum (|r_ij| / alpha)^2 over the rows finished since. The remaining norm is alpha sqrt(t). `size` is the size of the numbers whose rounding
//! errors the column carries: alpha, or the norm at the block's start if the norm was taken from a copy brought up to date on the side. The norm is
//! used only while alpha^2 t > GAMMA size alpha, so its square has a relative error of a small multiple of u / GAMMA = 2^-27.

use crate::house::larfg;
use crate::scalar::{axpy, gemv_add, gemv_h, nrm2, Ctx, Scalar};
use crate::types::{RqError};

const GAMMA: f64 = 1.0 / 67108864.0; // 2^-26
/// 2^-900: remaining columns shorter than this are zero to working range
pub(crate) const FLUSH: f64 = f64::from_bits((1023 - 900) << 52);
/// How far over its limit an estimate still makes us look at the norms themselves.
const NEAR: f64 = 1.0 + 1.0 / 1048576.0;

/// When to stop.
#[derive(Clone, Copy, Debug)]
pub(crate) enum Stop {
    /// after this many columns
    After(usize),
    /// when the Frobenius norm of what remains is at most this
    Rest(f64),
    /// when no remaining column is longer than this times the first pivot column
    Column(f64),
}
impl Stop {
    /// Given the remaining columns' norms: is it time? (`first`: the first pivot column's norm, 0 before there is one)
    fn now(self, norms: &[f64], first: f64, slack: f64) -> bool {
        match self {
            Stop::After(_) => false,
            Stop::Rest(x) => nrm2(norms) <= x * slack,
            Stop::Column(eps) => largest(norms) <= eps * first * slack,
        }
    }
}
fn largest(x: &[f64]) -> f64 {
    x.iter().fold(0.0, |a: f64, b| a.max(*b))
}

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

struct Norms {
    /// the norm now
    now: Vec<f64>,
    alpha: Vec<f64>,
    t: Vec<f64>,
    size: Vec<f64>,
    /// the norm at the block's start
    base: Vec<f64>,
}
impl Norms {
    fn set(&mut self, j: usize, x: f64, from: f64) {
        (self.now[j], self.alpha[j], self.t[j], self.size[j]) = (x, x, 1.0, from.max(x));
    }
    /// Is alpha^2 t over GAMMA size alpha? (Not for a NaN.)
    fn sound(&self, j: usize) -> bool {
        self.t[j] * self.alpha[j] > GAMMA * self.size[j]
    }
    fn swap(&mut self, i: usize, j: usize) {
        for v in [&mut self.now, &mut self.alpha, &mut self.t, &mut self.size, &mut self.base] {
            v.swap(i, j);
        }
    }
}

pub(crate) fn swap_cols<T: Scalar>(a: &mut [T], m: usize, i: usize, j: usize) {
    if i == j {
        return;
    }
    let (i, j) = (i.min(j), i.max(j));
    let (l, r) = a.split_at_mut(j * m);
    l[i * m..(i + 1) * m].swap_with_slice(&mut r[..m]);
}

pub(crate) struct Partial<T> {
    pub tau: Vec<T>,
    pub perm: Vec<usize>,
    /// columns done
    pub k: usize,
    /// what remained was zero, or under 2^-900, and is zero now
    pub ended: bool,
}

/// A P = Q [R11 R12; 0 R22] in place (m x n by columns): R11 in the upper triangle of the first k columns, the reflectors below it, then R12 above R22. Of
/// remaining columns of equal norm the first in the present order is taken.
pub(crate) fn partial<T: Scalar>(cx: &mut Ctx, a: &mut [T], m: usize, n: usize, stop: Stop) -> Result<Partial<T>, RqError> {
    let most = match stop {
        Stop::After(k) => k.min(m).min(n),
        _ => m.min(n),
    };
    let mut perm = cx.zeros::<usize>(n)?;
    perm.iter_mut().enumerate().for_each(|(i, p)| *p = i);
    let mut tau = cx.zeros::<T>(most)?;
    cx.check()?;
    if most == 0 {
        return Ok(Partial { tau, perm, k: 0, ended: false });
    }
    // (for one long row each of these arrays is as large as the matrix: a question between them)
    let one = |cx: &Ctx| cx.check().and_then(|_| cx.zeros::<f64>(n));
    let mut v = Norms { now: one(cx)?, alpha: one(cx)?, t: one(cx)?, size: one(cx)?, base: one(cx)? };
    for j in 0..n {
        cx.ask(j, m)?;
        v.set(j, nrm2(&a[j * m..(j + 1) * m]), 0.0);
    }
    let nb = block_size(most).min(most);
    cx.check()?;
    let mut f = cx.zeros::<T>(crate::types::size(n, nb)?)?;
    cx.check()?;
    let mut fh = cx.zeros::<T>(n * nb)?;
    cx.check()?;
    let mut tmp = cx.zeros::<T>(m.saturating_add(n).saturating_add(nb))?;
    let mut flagged: Vec<usize> = cx.zeros(n)?;
    let (mut p, mut ended, mut first) = (0, false, 0.0);
    while p < most {
        // (the norms are those of the entries here, but with `After` some may be kept ones, right to 2^-27 or so)
        if largest(&v.now[p..]) < FLUSH {
            for j in p..n {
                cx.ask(j - p, m)?;
                a[j * m + p..(j + 1) * m].fill(T::default());
            }
            ended = true;
            break;
        }
        if stop.now(&v.now[p..], first, 1.0) {
            break;
        }
        // one block: the columns p, p+1, ...
        v.base[p..].copy_from_slice(&v.now[p..]);
        let w = nb.min(most - p);
        let (mut kb, mut stale) = (0, false);
        while kb < w && !stale {
            cx.check()?;
            let c = p + kb; // this step's column and row
            let top = largest(&v.now[c..]);
            if kb > 0 && (top < FLUSH || stop.now(&v.now[c..], first, NEAR)) {
                break;
            }
            let q = c + v.now[c..].iter().position(|x| *x >= top).unwrap_or(0);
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
            if c == 0 {
                first = beta.abs();
            }
            tau[c] = tc;
            col[0] = T::ONE;
            let rest = n - c - 1;
            {
                // F's new column: tau (A^H v - F V^H v)
                let (fl, fr) = f.split_at_mut(kb * n);
                let fc = &mut fr[c + 1..n];
                if tc != T::default() && rest > 0 {
                    // (in groups of whole fours, as gemv_h goes, so the bits are those of one call)
                    let step = ((1usize << 22) / m / 4 * 4).max(4);
                    for (l, fc) in fc.chunks_mut(step).enumerate() {
                        cx.ask(l, step * m)?;
                        gemv_h(fc, &right[l * step * m..], m, c, col);
                    }
                    gemv_h(&mut tmp[..kb], &left[p * m..], m, c, col);
                    tmp[..kb].iter_mut().for_each(|x| *x = -*x);
                    if kb > 0 {
                        gemv_add(fc, fl, n, c + 1, &tmp[..kb]);
                    }
                    fc.iter_mut().for_each(|x| *x = *x * tc);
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
            let mut nf = 0;
            for j in 0..rest {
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
                for &j in &flagged[..nf] {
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
        if c < n && c < m {
            let (left, right) = a.split_at_mut(c * m);
            let vv = &left[p * m..];
            if kb <= 4 {
                for j in c..n {
                    cx.ask(j - c, m)?;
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
                T::gemm(cx, true, m - c, n - c, kb, &vv[c..], m, &fh, kb, &mut right[c..], m)?;
            }
        }
        if c < most {
            // (a rule is applied to norms taken from the entries, all of them)
            let all = !matches!(stop, Stop::After(_)) || largest(&v.now[c..]) < FLUSH;
            for j in c..n {
                cx.ask(j - c, m)?;
                if all || v.now[j].is_nan() {
                    v.set(j, nrm2(&a[j * m + c..(j + 1) * m]), 0.0);
                }
            }
        }
        p = c;
    }
    tau.truncate(p);
    Ok(Partial { tau, perm, k: p, ended })
}
