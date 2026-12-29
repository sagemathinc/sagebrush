//! Matrix products to about twice the working precision, as unevaluated sums h + l: the factors are cut into
//! slices whose products the ordinary GEMM forms without rounding (Ozaki, Ogita, Oishi, Rump 2012, equation (10)
//! with k = 3).

use crate::dense::{add, ct, exponent, ldexp, mul, scale_rc, scale_rc_loss, work, LOST, SMALL, TINY, U};
use crate::types::{poll, Error, Scalar};
use eig_dense::{Cancel, C64};

/// h + l, elementwise, |l| <= u |h|, and (when tracked) a bound e of the error of each entry.
#[derive(Clone)]
pub struct Acc<T> {
    pub h: Vec<T>,
    pub l: Vec<T>,
    pub e: Option<Vec<f64>>,
}

/// Knuth's two-sum (Ogita, Rump, Oishi 2005, algorithm 3.1).
#[inline]
fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let t = s - a;
    (s, (a - (s - t)) + (b - t))
}

/// (h, l) += p, elementwise.
fn put(h: &mut [f64], l: &mut [f64], p: &[f64]) {
    for ((h, l), &p) in h.iter_mut().zip(l.iter_mut()).zip(p) {
        let (s, e) = two_sum(*h, p);
        *h = s;
        *l += e;
    }
}

/// The part of x that is a multiple of 2^(e - t) (|x| <= 2^e, to nearest), and the rest, exactly.
#[inline]
fn cut(x: f64, sigma: f64) -> (f64, f64) {
    let q = (x + sigma) - sigma;
    (q, x - q)
}

/// Slices of a (rows x cols): two slices of t bits below the power of 2 bounding the row (by_row) or the
/// column, and the remainder.
fn slices(a: &[f64], rows: usize, by_row: bool, t: i32) -> [Vec<f64>; 3] {
    let cols = if rows == 0 { 0 } else { a.len() / rows };
    let mut top = vec![0.0f64; if by_row { rows } else { cols }];
    for (j, c) in a.chunks_exact(rows.max(1)).enumerate() {
        for (i, x) in c.iter().enumerate() {
            let k = if by_row { i } else { j };
            top[k] = top[k].max(x.abs());
        }
    }
    // sigma = 1.5 2^(e + 52 - t), e = the exponent above the largest entry: x + sigma keeps multiples of 2^(e-t)
    let sig: Vec<[f64; 2]> = top
        .iter()
        .map(|&m| {
            let [u1, u2] = units(m, t);
            [1.5 * 2f64.powi(u1 + 52), 1.5 * 2f64.powi(u2 + 52)]
        })
        .collect();
    let mut s = [vec![0.0; a.len()], vec![0.0; a.len()], vec![0.0; a.len()]];
    for (p, &x) in a.iter().enumerate() {
        let [s1, s2] = sig[if by_row { p % rows } else { p / rows }];
        let (q1, r) = cut(x, s1);
        let (q2, r) = cut(r, s2);
        s[0][p] = q1;
        s[1][p] = q2;
        s[2][p] = r;
    }
    s
}

/// The exponents of the units of the two slices for a row (column) whose largest entry has modulus `top`.
fn units(top: f64, t: i32) -> [i32; 2] {
    let e = exponent(top) + 1;
    [(e - t).clamp(-1052, 948), (e - 2 * t).clamp(-1052, 948)]
}

/// k products of two t-bit integers fit 53 bits: 2 t + log2 k <= 53.
fn slice_bits(k: usize) -> i32 {
    (53 - (usize::BITS - k.saturating_sub(1).leading_zeros()) as i32) / 2
}

/// A bound of the error of each entry of `acc_mul(a, b)` followed by the terms with l (SPEC.md, "Rounding").
fn product_error<T: Scalar>(a: &[T], b: &[T], m: usize, k: usize, n: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
    if m == 0 || n == 0 || k == 0 {
        return Ok(vec![0.0; m * n]);
    }
    let t = slice_bits(k);
    // the moduli, and bounds of the second slice and of the remainder
    let parts = |a: &[T], rows: usize, by_row: bool| -> ([Vec<f64>; 3], Vec<f64>) {
        let f: Vec<f64> = a.iter().map(|x| x.abs()).collect();
        let mut top = vec![0.0f64; if by_row { rows } else { a.len() / rows }];
        let at = |p: usize| if by_row { p % rows } else { p / rows };
        f.iter().enumerate().for_each(|(p, &x)| top[at(p)] = top[at(p)].max(x));
        let lim: Vec<[f64; 2]> = top.iter().map(|&x| units(x, t).map(|u| ldexp(1.0, u))).collect();
        let mid = f.iter().enumerate().map(|(p, &x)| (2.0 * x).min(lim[at(p)][0])).collect();
        let small = f.iter().enumerate().map(|(p, &x)| x.min(lim[at(p)][1])).collect();
        ([f, mid, small], top)
    };
    let (([fa, ma, sa], ta), ([fb, mb, sb], tb)) = (parts(a, m, true), parts(b, k, false));
    let c = 8.0 * (k as f64 + 4.0) * U;
    let whole = (128.0 + 8.0 * k as f64) * U * U;
    let right: Vec<f64> = sb.iter().zip(&fb).map(|(s, f)| c * s + whole * f).collect();
    let (x, y, z) = (mul(&fa, &right, m, k, n, cancel)?, mul(&ma, &mb, m, k, n, cancel)?, mul(&sa, &fb, m, k, n, cancel)?);
    // (and what products of numbers can lose by underflow, where there are any)
    let under = 64.0 * (k as f64 + 1.0) * TINY;
    let mut e: Vec<f64> = x.iter().zip(&y).zip(&z).map(|((x, y), z)| x + c * (y + z)).collect();
    for (col, &tb) in e.chunks_exact_mut(m).zip(&tb) {
        for (e, &ta) in col.iter_mut().zip(&ta) {
            if ta > 0.0 && tb > 0.0 {
                // (above 2^960 the clamp in `units` would leave the slices too many bits)
                *e += if ta.max(tb) < 2f64.powi(960) { under } else { f64::INFINITY };
            }
        }
    }
    Ok(e)
}

/// (h, l) += A B for A m x k, B k x n.
#[allow(clippy::too_many_arguments)]
fn dacc(h: &mut [f64], l: &mut [f64], a: &[f64], b: &[f64], m: usize, k: usize, n: usize, cancel: Cancel) -> Result<(), Error> {
    if m == 0 || n == 0 || k == 0 {
        return Ok(());
    }
    let t = slice_bits(k);
    let large = work(m, n, k) >= SMALL as u64;
    if large {
        poll(cancel)?;
    }
    let sa = slices(a, m, true, t);
    if large {
        poll(cancel)?;
    }
    let sb = slices(b, k, false, t);
    put(h, l, &mul(&sa[0], &sb[0], m, k, n, cancel)?);
    put(h, l, &mul(&sa[0], &sb[1], m, k, n, cancel)?);
    put(h, l, &mul(&sa[1], &sb[0], m, k, n, cancel)?);
    // the rest is 2^-2t smaller: rounded products
    let tail: Vec<f64> = sb[1].iter().zip(&sb[2]).map(|(x, y)| x + y).collect();
    put(h, l, &mul(&sa[0], &sb[2], m, k, n, cancel)?);
    put(h, l, &mul(&sa[1], &tail, m, k, n, cancel)?);
    put(h, l, &mul(&sa[2], b, m, k, n, cancel)?);
    Ok(())
}

/// A scalar type with an accurate product.
pub trait AccScalar: Scalar {
    /// A B as h + l; the error is a small multiple of k 2^-97 max|row of A| max|column of B|
    fn acc_mul(a: &[Self], b: &[Self], m: usize, k: usize, n: usize, cancel: Cancel) -> Result<Acc<Self>, Error>;
    fn two_sum(a: Self, b: Self) -> (Self, Self);
}

impl AccScalar for f64 {
    fn acc_mul(a: &[f64], b: &[f64], m: usize, k: usize, n: usize, cancel: Cancel) -> Result<Acc<f64>, Error> {
        let (mut h, mut l) = (vec![0.0; m * n], vec![0.0; m * n]);
        dacc(&mut h, &mut l, a, b, m, k, n, cancel)?;
        Ok(Acc { h, l, e: None })
    }
    fn two_sum(a: f64, b: f64) -> (f64, f64) {
        two_sum(a, b)
    }
}

impl AccScalar for C64 {
    fn acc_mul(a: &[C64], b: &[C64], m: usize, k: usize, n: usize, cancel: Cancel) -> Result<Acc<C64>, Error> {
        let split = |x: &[C64]| -> (Vec<f64>, Vec<f64>) { x.iter().map(|z| (z.re, z.im)).unzip() };
        let ((ar, ai), (br, bi)) = (split(a), split(b));
        let nai: Vec<f64> = ai.iter().map(|x| -x).collect();
        let z = || vec![0.0; m * n];
        let (mut rh, mut rl, mut ih, mut il) = (z(), z(), z(), z());
        dacc(&mut rh, &mut rl, &ar, &br, m, k, n, cancel)?;
        dacc(&mut rh, &mut rl, &nai, &bi, m, k, n, cancel)?;
        dacc(&mut ih, &mut il, &ar, &bi, m, k, n, cancel)?;
        dacc(&mut ih, &mut il, &ai, &br, m, k, n, cancel)?;
        let join = |r: Vec<f64>, i: Vec<f64>| r.into_iter().zip(i).map(|(re, im)| C64 { re, im }).collect();
        Ok(Acc { h: join(rh, ih), l: join(rl, il), e: None })
    }
    fn two_sum(a: C64, b: C64) -> (C64, C64) {
        let ((r, e), (i, f)) = (two_sum(a.re, b.re), two_sum(a.im, b.im));
        (C64 { re: r, im: i }, C64 { re: e, im: f })
    }
}

impl<T: AccScalar> Acc<T> {
    pub fn from(a: &[T]) -> Acc<T> {
        Acc { h: a.to_vec(), l: vec![T::default(); a.len()], e: None }
    }
    /// the same, with error bounds carried from here on
    pub fn tracked(a: &[T]) -> Acc<T> {
        Acc { e: Some(vec![0.0; a.len()]), ..Acc::from(a) }
    }
    /// the same with given bounds of the errors of the entries, if there are any
    pub fn with_error(a: &[T], e: &Option<Vec<f64>>) -> Acc<T> {
        Acc { e: Some(e.clone().unwrap_or_else(|| vec![0.0; a.len()])), ..Acc::from(a) }
    }
    /// The Hermitian part of D M D, D = diag(2^d), without rounding: the error is that of underflow.
    pub fn hermitian(a: &[T], n: usize, d: &[i32]) -> Acc<T> {
        let (mut h, lost) = scale_rc_loss(a, n, d, d);
        let mut l = vec![T::default(); n * n];
        let mut e = lost.unwrap_or_else(|| vec![0.0; n * n]);
        for j in 0..n {
            for i in 0..=j {
                let (p, q) = (i + j * n, j + i * n);
                let (s, t) = T::two_sum(h[p], h[q].conj());
                let (hs, hl) = (s.scale(0.5), t.scale(0.5));
                let halved = if hs.scale(2.0) == s && hl.scale(2.0) == t { 0.0 } else { LOST };
                (h[p], h[q], l[p], l[q]) = (hs, hs.conj(), hl, hl.conj());
                e[p] = e[p].max(e[q]) + halved;
                e[q] = e[p];
            }
        }
        Acc { h, l, e: Some(e) }
    }
    pub fn untracked(&self) -> Acc<T> {
        Acc { h: self.h.clone(), l: self.l.clone(), e: None }
    }
    /// D A D, D = diag(2^d); not tracked
    pub fn scaled(&self, n: usize, d: &[i32]) -> Acc<T> {
        Acc { h: scale_rc(&self.h, n, d, d), l: scale_rc(&self.l, n, d, d), e: None }
    }
    /// A^H of an m x n matrix
    pub fn ct(&self, m: usize, n: usize) -> Acc<T> {
        Acc { h: ct(&self.h, m, n), l: ct(&self.l, m, n), e: self.e.as_ref().map(|e| ct(e, m, n)) }
    }
    /// self B: self is m x k, B is k x n; the error is tracked if it is for both factors
    pub fn mul(&self, b: &Acc<T>, m: usize, k: usize, n: usize, cancel: Cancel) -> Result<Acc<T>, Error> {
        let mut p = T::acc_mul(&self.h, &b.h, m, k, n, cancel)?;
        let (x, y) = (mul(&self.h, &b.l, m, k, n, cancel)?, mul(&self.l, &b.h, m, k, n, cancel)?);
        for ((h, l), (&x, &y)) in p.h.iter_mut().zip(p.l.iter_mut()).zip(x.iter().zip(&y)) {
            (*h, *l) = T::two_sum(*h, *l + (x + y));
        }
        if let (Some(ea), Some(eb)) = (&self.e, &b.e) {
            // the product's own error, and |A| eb + ea (|B| + eb)
            let modulus = |a: &[T]| a.iter().map(|x| x.abs()).collect::<Vec<f64>>();
            let mut e = product_error(&self.h, &b.h, m, k, n, cancel)?;
            let wide = add(&modulus(&b.h), eb);
            let (x, y) = (mul(&modulus(&self.h), eb, m, k, n, cancel)?, mul(ea, &wide, m, k, n, cancel)?);
            e.iter_mut().zip(x.iter().zip(&y)).for_each(|(e, (x, y))| *e += x + y);
            // (these products can underflow, too: an entry is without error only where a factor is 0 without error)
            let some = |a: &[T], e: &[f64], p: usize| a[p] != T::default() || e[p] > 0.0;
            let rows: Vec<bool> = (0..m).map(|i| (0..k).any(|j| some(&self.h, ea, i + j * m))).collect();
            for (j, col) in e.chunks_exact_mut(m.max(1)).enumerate() {
                if (0..k).any(|i| some(&b.h, eb, i + j * k)) {
                    col.iter_mut().zip(&rows).filter(|(_, &r)| r).for_each(|(e, _)| *e += (2.0 * k as f64 + 2.0) * TINY);
                }
            }
            p.e = Some(e);
        }
        Ok(p)
    }
    /// self + s B, s = 1 or -1
    pub fn plus(mut self, s: f64, b: &Acc<T>) -> Acc<T> {
        if let (Some(e), Some(eb)) = (&mut self.e, &b.e) {
            for ((e, &f), (x, y)) in e.iter_mut().zip(eb).zip(self.h.iter().zip(&b.h)) {
                *e += f + 16.0 * U * U * (x.abs() + y.abs());
            }
        } else {
            self.e = None;
        }
        for ((h, l), (&x, &y)) in self.h.iter_mut().zip(self.l.iter_mut()).zip(b.h.iter().zip(&b.l)) {
            let (t, e) = T::two_sum(*h, x.scale(s));
            (*h, *l) = T::two_sum(t, *l + y.scale(s) + e);
        }
        self
    }
    /// rounded to working precision
    pub fn round(&self) -> Vec<T> {
        self.h.iter().zip(&self.l).map(|(&h, &l)| h + l).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    /// integer matrices whose exact product needs up to 100 bits, against i128 arithmetic
    #[test]
    fn products_are_exact_to_90_bits() {
        let (m, k, n) = (7, 40, 5);
        let mut s = 1u64;
        let mut next = || {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (s >> 16) as i64 - (1i64 << 47)
        };
        let a: Vec<i64> = (0..m * k).map(|_| next()).collect();
        let b: Vec<i64> = (0..k * n).map(|_| next()).collect();
        let f = |v: &[i64]| v.iter().map(|&x| x as f64).collect::<Vec<f64>>();
        let p = f64::acc_mul(&f(&a), &f(&b), m, k, n, &eig_dense::never).unwrap();
        for i in 0..m {
            for j in 0..n {
                let e: i128 = (0..k).map(|q| i128::from(a[i + q * m]) * i128::from(b[q + j * k])).sum();
                let got = p.h[i + j * m] as i128 + p.l[i + j * m] as i128;
                assert!((got - e).unsigned_abs() < 1 << 14, "{e} {got}");
            }
        }
    }
    /// graded integer matrices, large entries of one factor meeting small ones of the other: the error is within the bound
    #[test]
    fn the_error_bound_holds() {
        let (m, k, n) = (6, 9, 5);
        let mut s = 3u64;
        let mut worst = 0.0f64;
        for _ in 0..300 {
            let mut next = |bits: usize| {
                s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                (s >> 12) as i64 >> (52 - bits)
            };
            let a: Vec<i64> = (0..m * k).map(|p| next(8 + 5 * (p / m))).collect();
            let b: Vec<i64> = (0..k * n).map(|p| next(48 - 5 * (p % k))).collect();
            let f = |v: &[i64]| v.iter().map(|&x| x as f64).collect::<Vec<f64>>();
            let p = Acc::<f64>::tracked(&f(&a)).mul(&Acc::tracked(&f(&b)), m, k, n, &eig_dense::never).unwrap();
            let bound = p.e.unwrap();
            for i in 0..m {
                for j in 0..n {
                    let e: i128 = (0..k).map(|q| i128::from(a[i + q * m]) * i128::from(b[q + j * k])).sum();
                    let d = (p.h[i + j * m] as i128 - e) as f64 + p.l[i + j * m];
                    assert!(d.abs() <= bound[i + j * m] && bound[i + j * m] < 1e-9 * e as f64);
                    worst = worst.max(d.abs() / bound[i + j * m]);
                }
            }
        }
        assert!(worst < 1.0);
    }
}
