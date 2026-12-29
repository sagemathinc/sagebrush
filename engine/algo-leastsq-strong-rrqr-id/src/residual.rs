//! The size of A - X Z or A - X Y Z for the numbers returned, with what rounding can hide. SPEC.md, "The error's own rounding", has the bounds and their proof.
//!
//! The difference is first formed by the matrix product. Its rounding errors are at most `first`. Where they could matter it is formed again with every sum as a pair
//! of doubles: Ogita, Rump and Oishi 2005, algorithms 3.1 to 3.3 and 5.3, with the second number kept through both products; then they are at most `second`, which is
//! added to the norm.

use crate::core::{norm_estimate, POWERS, SEED};
use crate::id::Error;
use crate::scalar::{ldexp, nrm2, nrm2_asked, Ctx, Scalar};
use crate::types::{size, RqError};

/// The unit roundoff.
const U: f64 = f64::EPSILON / 2.0;
/// The difference is held 2^LOW lower than A: with k past the rank the product can be over 1e30 times A, and nothing must overflow.
pub(crate) const LOW: i32 = -600;

/// X (m x k), Y (k x l) or none (then l = k), Z (l x n), each by columns without gaps.
pub(crate) struct Product<'a, T> {
    pub x: &'a [T],
    pub y: Option<&'a [T]>,
    pub z: &'a [T],
    pub k: usize,
    pub l: usize,
}
/// Which errors are formed again.
#[derive(Clone, Copy, PartialEq)]
pub(crate) enum Care {
    /// rounding may be 2^-10 of the error at most, and is added to it: for CUR, whose U can be huge
    Every,
    /// rounding may be 2^-24 of ||A|| at most: for factors whose entries are bounded by f
    Large,
}

/// |re| + |im|, at least the modulus.
fn sizes<T: Scalar>(cx: &Ctx, x: &[T], e: i32) -> Result<Vec<f64>, RqError> {
    let mut a = cx.zeros::<f64>(x.len())?;
    for (l, (a, x)) in a.chunks_mut(4096).zip(x.chunks(4096)).enumerate() {
        cx.ask(l, 4096)?;
        a.iter_mut().zip(x).for_each(|(a, x)| *a = ldexp(x.re().abs(), e) + ldexp(x.im().abs(), e));
    }
    Ok(a)
}
/// The norms of the rows of z (l rows).
fn row_norms<T: Scalar>(cx: &Ctx, z: &[T], l: usize) -> Result<Vec<f64>, RqError> {
    let mut r = cx.zeros::<f64>(l)?;
    // (Z's entries are at most near 2^901, or T's: each row's own largest first)
    let mut top = cx.zeros::<f64>(l)?;
    for (j, c) in z.chunks_exact(l).enumerate() {
        cx.ask(j, l)?;
        top.iter_mut().zip(c).for_each(|(t, z)| *t = t.max(z.re().abs() + z.im().abs()));
    }
    for (j, c) in z.chunks_exact(l).enumerate() {
        cx.ask(j, l)?;
        for ((r, t), z) in r.iter_mut().zip(&top).zip(c) {
            if *t > 0.0 {
                let q = (z.re().abs() + z.im().abs()) / t;
                *r += q * q;
            }
        }
    }
    r.iter_mut().zip(&top).for_each(|(r, t)| *r = r.sqrt() * t);
    Ok(r)
}
/// S: at least the Frobenius norm of |A| + |X| |Y| |Z|, but for its own rounding, 2^LOW lower: ||A|| + sum over p of ||column p of |X| |Y| || ||row p of |Z| ||.
fn reach<T: Scalar>(cx: &mut Ctx, m: usize, norm: f64, f: &Product<T>) -> Result<f64, RqError> {
    let mut v = sizes(cx, f.x, LOW)?;
    if let Some(y) = f.y {
        let y = sizes(cx, y, 0)?;
        let mut w = cx.zeros::<f64>(size(m, f.l)?)?;
        f64::gemm(cx, false, m, f.l, f.k, &v, m, &y, f.k, &mut w, m)?;
        v = w;
    }
    let r = row_norms(cx, f.z, f.l)?;
    // (sqrt 2: |re| + |im| against the modulus)
    let mut s = ldexp(norm, LOW) * std::f64::consts::SQRT_2;
    for (p, (v, r)) in v.chunks_exact(m).zip(&r).enumerate() {
        cx.ask(p, m)?;
        if *r > 0.0 {
            s += nrm2(v) * r;
        }
    }
    Ok(s)
}

/// Algorithm 3.1 (TwoSum).
#[inline(always)]
fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let x = a + b;
    let z = x - a;
    (x, (a - (x - z)) + (b - z))
}
/// Algorithm 3.2 (Split), factor = 2^27 + 1.
#[inline(always)]
fn split(a: f64) -> (f64, f64) {
    let c = 134217729.0 * a;
    let x = c - (c - a);
    (x, a - x)
}
/// p + s := p + s + (x + xl) y for whole columns: the step of algorithm 5.3 (Dot2), with algorithm 3.3 (TwoProduct) in it, and xl y added to s.
fn step(p: &mut [f64], s: &mut [f64], x: &[f64], xl: Option<&[f64]>, y: f64) {
    if y == 0.0 {
        return;
    }
    let (y1, y2) = split(y);
    let one = |p: &mut f64, s: &mut f64, x: f64, low: f64| {
        let h = x * y;
        let (x1, x2) = split(x);
        let r = x2 * y2 - (((h - x1 * y1) - x2 * y1) - x1 * y2);
        let (t, q) = two_sum(*p, h);
        *p = t;
        *s += (q + r) + low * y;
    };
    let it = p.iter_mut().zip(s.iter_mut()).zip(x);
    match xl {
        Some(l) => it.zip(l).for_each(|(((p, s), x), l)| one(p, s, *x, *l)),
        None => it.for_each(|((p, s), x)| one(p, s, *x, 0.0)),
    }
}
/// Columns as pairs of doubles, real and imaginary parts apart.
struct Pairs {
    re: Vec<f64>,
    im: Vec<f64>,
    /// the second numbers
    low: Option<(Vec<f64>, Vec<f64>)>,
}
/// (re, im) and their second numbers, += the columns of x times the numbers of y (times -1 if `minus`); y is column j of its matrix, for the questions to `cancel`.
#[allow(clippy::too_many_arguments)]
fn columns<T: Scalar>(cx: &Ctx, m: usize, x: &Pairs, (j, y): (usize, &[T]), minus: bool, re: (&mut [f64], &mut [f64]), im: (&mut [f64], &mut [f64])) -> Result<(), RqError> {
    let sign = if minus { -1.0 } else { 1.0 };
    for (p, v) in y.iter().enumerate() {
        cx.ask(j * y.len() + p, 16 * m)?;
        let c = p * m..(p + 1) * m;
        let low = x.low.as_ref().map(|(a, b)| (&a[c.clone()], if T::COMPLEX { &b[c.clone()] } else { &b[..0] }));
        let (yr, yi) = (sign * v.re(), sign * v.im());
        step(re.0, re.1, &x.re[c.clone()], low.map(|l| l.0), yr);
        if T::COMPLEX {
            step(re.0, re.1, &x.im[c.clone()], low.map(|l| l.1), -yi);
            step(im.0, im.1, &x.re[c.clone()], low.map(|l| l.0), yi);
            step(im.0, im.1, &x.im[c], low.map(|l| l.1), yr);
        }
    }
    Ok(())
}
/// e := A - X Y Z, 2^LOW lower than A, in pairs of doubles until the last rounding.
fn again<T: Scalar>(cx: &mut Ctx, a: &dyn Fn(usize, &mut [T]), m: usize, f: &Product<T>, e: &mut [T]) -> Result<(), RqError> {
    let parts = |cx: &Ctx, of: fn(T) -> f64, wanted: bool| {
        let mut v = cx.zeros::<f64>(if wanted { f.x.len() } else { 0 })?;
        v.iter_mut().zip(f.x).for_each(|(v, x)| *v = ldexp(of(*x), LOW));
        Ok(v)
    };
    let mut v = Pairs { re: parts(cx, T::re, true)?, im: parts(cx, T::im, T::COMPLEX)?, low: None };
    if let Some(y) = f.y {
        let len = size(m, f.l)?;
        let ilen = if T::COMPLEX { len } else { 0 };
        let (mut re, mut im, mut rl, mut il) = (cx.zeros::<f64>(len)?, cx.zeros::<f64>(ilen)?, cx.zeros::<f64>(len)?, cx.zeros::<f64>(ilen)?);
        for (j, y) in y.chunks_exact(f.k).enumerate() {
            let (c, i) = (j * m..(j + 1) * m, if T::COMPLEX { j * m..(j + 1) * m } else { 0..0 });
            columns(cx, m, &v, (j, y), false, (&mut re[c.clone()], &mut rl[c]), (&mut im[i.clone()], &mut il[i]))?;
        }
        v = Pairs { re, im, low: Some((rl, il)) };
    }
    let mut c = [cx.zeros::<f64>(m)?, cx.zeros::<f64>(m)?, cx.zeros::<f64>(m)?, cx.zeros::<f64>(m)?];
    for (j, (e, z)) in e.chunks_exact_mut(m).zip(f.z.chunks_exact(f.l)).enumerate() {
        cx.ask(j, m)?;
        a(j, e);
        let [re, rl, im, il] = &mut c;
        re.iter_mut().zip(&*e).for_each(|(r, a)| *r = ldexp(a.re(), LOW));
        im.iter_mut().zip(&*e).for_each(|(r, a)| *r = ldexp(a.im(), LOW));
        rl.fill(0.0);
        il.fill(0.0);
        columns(cx, m, &v, (j, z), true, (re, rl), (im, il))?;
        for (i, e) in e.iter_mut().enumerate() {
            *e = T::from_parts(re[i] + rl[i], im[i] + il[i]);
        }
    }
    Ok(())
}

/// The norms of e's columns, and e's.
fn norms<T: Scalar>(cx: &Ctx, e: &[T], m: usize, n: usize) -> Result<(Vec<f64>, f64), RqError> {
    let mut c = cx.zeros::<f64>(n)?;
    for (j, (c, e)) in c.iter_mut().zip(e.chunks_exact(m.max(1))).enumerate() {
        cx.ask(j, m)?;
        *c = nrm2(e);
    }
    let fro = nrm2_asked(cx.cancel, &c)?;
    Ok((c, fro))
}
/// The norms of e (m x n, held 2^up too large), `norm` that of A held so.
pub(crate) fn error_of<T: Scalar>(cx: &mut Ctx, e: &[T], m: usize, n: usize, up: i32, norm: f64) -> Result<Error, RqError> {
    let (c, fro) = norms(cx, e, m, n)?;
    finish(cx, e, (m, n), up, norm, &c, fro, fro)
}
/// `total` is what is said of the norm `fro`.
#[allow(clippy::too_many_arguments)]
fn finish<T: Scalar>(cx: &mut Ctx, e: &[T], (m, n): (usize, usize), up: i32, norm: f64, c: &[f64], fro: f64, total: f64) -> Result<Error, RqError> {
    if !total.is_finite() {
        return Err(RqError::Overflow);
    }
    let est = norm_estimate(cx, m, m, n, e, c.iter().fold(0.0, |a: f64, b| a.max(*b)), fro, SEED, POWERS)?;
    Ok(Error { fro: ldexp(total, -up), rel: if norm == 0.0 { 0.0 } else { total / norm }, norm_estimate: ldexp(est, -up) })
}

/// The error of A ~ X Y Z. `a` writes column j of A (m x n); A and the product are held 2^up too large, `norm` is that of the whole A held so; `e` is a - X Y Z from the matrix product, 2^low
/// lower than that. It is formed again, into the same array, if `care` asks for it.
#[allow(clippy::too_many_arguments)]
pub(crate) fn product_error<T: Scalar>(cx: &mut Ctx, a: &dyn Fn(usize, &mut [T]), (m, n): (usize, usize), f: &Product<T>, mut e: Vec<T>, low: i32, up: i32, norm: f64, care: Care) -> Result<Error, RqError> {
    let (c, fro) = norms(cx, &e, m, n)?;
    if m == 0 || n == 0 || f.k == 0 || f.l == 0 {
        return finish(cx, &e, (m, n), up + low, ldexp(norm, low), &c, fro, fro);
    }
    let s = reach(cx, m, norm, f)?;
    let at = ldexp(norm, LOW);
    // the rounding in the norms of e and of A
    let own = 1.0 + 160.0 * U;
    let first = 4.0 * (f.k + f.l + 4) as f64 * U * s;
    let here = ldexp(fro, LOW - low);
    let enough = match care {
        Care::Every => first <= here / 1024.0,
        Care::Large => first <= at / 16777216.0,
    };
    if fro.is_finite() && enough {
        let total = if care == Care::Every { ldexp(here * own + first, low - LOW) } else { fro };
        return finish(cx, &e, (m, n), up + low, ldexp(norm, low), &c, fro, total);
    }
    again(cx, a, m, f, &mut e)?;
    let (c, fro) = norms(cx, &e, m, n)?;
    let terms = (2 * f.k.max(f.l) + 2) as f64 * U;
    let second = 8.0 * terms * terms * s;
    finish(cx, &e, (m, n), up + LOW, at, &c, fro, fro * own + second)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::C64;
    /// S is at least the norm of |A| + |X| |Y| |Z|, formed here entry by entry, and not far over it; a row of Z may be 0 or near 2^901.
    #[test]
    fn the_reach_of_a_product() {
        fn one<T: Scalar>(two: bool) {
            let mut r = crate::rng::Rng(if two { 5 } else { 6 });
            for (m, k, l, n) in [(1usize, 1usize, 1usize, 1usize), (5, 3, 4, 6), (9, 7, 2, 1), (3, 8, 8, 7)] {
                let k = if two { k } else { l };
                let mut f = |len: usize, e: i32| (0..len).map(|_| T::from_parts(ldexp(r.entry(), e), ldexp(r.entry(), e))).collect::<Vec<T>>();
                let (a, x, y) = (f(m * n, 900), f(m * k, 900), f(k * l, -900));
                let (y, mut z) = (if two { Some(&y[..]) } else { None }, f(l * n, if two { 900 } else { 0 }));
                if l > 1 {
                    (0..n).for_each(|j| z[j * l + 1] = T::default());
                }
                let size = |z: T| z.re().abs() + z.im().abs();
                let mut t = Vec::new();
                for j in 0..n {
                    for i in 0..m {
                        let w = |p: usize| match y {
                            Some(y) => (0..k).map(|q| ldexp(size(x[q * m + i]), -600) * size(y[p * k + q])).sum::<f64>(),
                            None => ldexp(size(x[p * m + i]), -600),
                        };
                        t.push(ldexp(size(a[j * m + i]), -600) + (0..l).map(|p| w(p) * size(z[j * l + p])).sum::<f64>());
                    }
                }
                let s = reach(&mut Ctx::new(&|| false), m, nrm2(&a), &Product { x: &x, y, z: &z, k, l }).unwrap();
                let t = nrm2(&t);
                assert!(s >= t * (1.0 - 1e-14) && s <= 3.0 * t, "{m} {k} {l} {n}: {s:e} {t:e}");
            }
        }
        for two in [true, false] {
            one::<f64>(two);
            one::<C64>(two);
        }
    }

    /// Forming the difference again for one row of 2^20 asks once for about every 2^22 numbers' work, not once a column.
    #[test]
    fn one_row_in_pairs_is_asked_about_in_steps() {
        let (q, n) = (std::cell::Cell::new(0), 1usize << 20);
        let (z, mut e) = (vec![0.5; n], vec![0.0; n]);
        let c = || { q.set(q.get() + 1); false };
        again(&mut Ctx::new(&c), &|_, a| a[0] = 2f64.powi(900), 1, &Product { x: &[2f64.powi(900)], y: None, z: &z, k: 1, l: 1 }, &mut e).unwrap();
        assert!(e.iter().all(|e| *e == 2f64.powi(299)));
        assert_eq!(q.get(), 1 + 4);
    }
}
