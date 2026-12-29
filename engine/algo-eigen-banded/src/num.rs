//! Doubled precision residuals, refinement, determinants, the norm estimator.
use crate::error::*;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Trans {
    /// A x = b
    No,
    /// A' x = b
    Yes,
}

impl Trans {
    pub(crate) fn flip(self) -> Trans {
        if self == Trans::No {
            Trans::Yes
        } else {
            Trans::No
        }
    }
}

/// mantissa * 2^exponent, |mantissa| in [0.5, 1).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Det {
    pub mantissa: f64,
    pub exponent: i64,
}

/// x = m * 2^e with |m| in [0.5, 1); x finite and not 0.
pub(crate) fn frexp(x: f64) -> (f64, i64) {
    let (x, shift) = if x.abs() < f64::MIN_POSITIVE { (x * 2f64.powi(64), -64) } else { (x, 0) };
    let bits = x.to_bits();
    let e = ((bits >> 52) & 0x7ff) as i64 - 1022;
    (f64::from_bits((bits & !(0x7ff << 52)) | (1022 << 52)), e + shift)
}

/// 2^e, clamped to the normal range.
pub(crate) fn pow2(e: i64) -> f64 {
    f64::from_bits(((e.clamp(-1022, 1023) + 1023) as u64) << 52)
}

/// x * 2^e: infinite or zero only when the result is out of range.
pub(crate) fn ldexp(x: f64, e: i64) -> f64 {
    if (-1022..=1023).contains(&e) {
        return x * pow2(e);
    }
    let e = e.clamp(-2200, 2200);
    let h = e / 3;
    x * pow2(h) * pow2(h) * pow2(e - 2 * h)
}

/// b_i * pre(i) * 2^k, pre(i) powers of two and k such that the largest entry gets the exponent `target`; returns k.
/// Nothing overflows on the way.
pub(crate) fn scale_in(b: &mut [f64], pre: impl Fn(usize) -> f64, target: i64) -> i64 {
    let e = |i: usize| frexp(pre(i)).1 - 1;
    let top = b.iter().enumerate().filter(|(_, v)| **v != 0.0).map(|(i, v)| frexp(*v).1 + e(i)).max();
    let k = target - top.unwrap_or(target);
    b.iter_mut().enumerate().for_each(|(i, v)| *v = ldexp(*v, e(i) + k));
    k
}

/// x_i * post(i) / 2^k
pub(crate) fn scale_out(x: &mut [f64], post: impl Fn(usize) -> f64, k: i64) {
    x.iter_mut().enumerate().for_each(|(i, v)| *v = ldexp(*v, frexp(post(i)).1 - 1 - k));
}

impl Det {
    pub(crate) fn one() -> Det {
        Det { mantissa: 0.5, exponent: 1 }
    }
    pub(crate) fn mul(&mut self, x: f64) {
        if x == 0.0 || self.mantissa == 0.0 {
            *self = Det { mantissa: 0.0, exponent: 0 };
            return;
        }
        let (m, e) = frexp(x);
        let (m2, e2) = frexp(self.mantissa * m);
        self.mantissa = m2;
        self.exponent += e + e2;
    }
    pub(crate) fn negate(&mut self) {
        self.mantissa = -self.mantissa;
    }
    /// As a double: infinite or zero when out of range.
    pub fn value(&self) -> f64 {
        ldexp(self.mantissa, self.exponent)
    }
    /// The logarithm of the absolute value.
    pub fn ln_abs(&self) -> f64 {
        if self.exponent.abs() <= 1 {
            // near 1: no cancellation between the two terms below
            return (self.mantissa.abs() * pow2(self.exponent)).ln();
        }
        self.mantissa.abs().ln() + self.exponent as f64 * std::f64::consts::LN_2
    }
}

#[inline]
pub(crate) fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let t = s - a;
    (s, (a - (s - t)) + (b - t))
}

/// r += -a*x, r a double-double.
#[inline]
pub(crate) fn dd_sub_mul(r: &mut (f64, f64), a: f64, x: f64) {
    let p = -a * x;
    let pe = (-a).mul_add(x, -p);
    let (s, e) = two_sum(r.0, p);
    let t = e + (r.1 + pe);
    let h = s + t;
    *r = (h, t - (h - s));
}

/// A matrix by the action needed for residuals.
pub trait LinOp {
    /// The order n.
    fn order(&self) -> usize;
    /// Call `f(i, j, a)` for every entry that may be nonzero, each place once; `stop` is asked with the work done.
    fn entries(&self, f: &mut dyn FnMut(usize, usize, f64), stop: &mut dyn FnMut(usize) -> Result<()>) -> Result<()>;
}

/// A factorization that solves systems.
pub trait Factor {
    /// The order n.
    fn order(&self) -> usize;
    /// Solve A x = b or A' x = b in place, column after column.
    fn solve(&self, b: &mut [f64], trans: Trans, cancel: Cancel) -> Result<()>;
}

/// Row and column scales, powers of two, that bring the largest entry of every row, then of every column, into
/// [0.5, 1); or first the columns, then the rows, when that leaves less grading (a larger sum of the entries' exponents).
pub(crate) fn scaling(a: &dyn LinOp, t: &mut Ticker) -> Result<(Vec<f64>, Vec<f64>)> {
    let rows = one_scaling(a, Trans::No, t)?;
    let cols = one_scaling(a, Trans::Yes, t)?;
    Ok(if cols.2 > rows.2 { (cols.1, cols.0) } else { (rows.0, rows.1) })
}

/// Rows of op(A) first: their scales, the scales of the columns, the sum of the exponents.
fn one_scaling(a: &dyn LinOp, trans: Trans, t: &mut Ticker) -> Result<(Vec<f64>, Vec<f64>, i64)> {
    let n = a.order();
    let (mut r, mut c, mut sum) = (zeros(n)?, zeros(n)?, 0i64);
    let at = |i: usize, j: usize| if trans == Trans::No { (i, j) } else { (j, i) };
    let mut stop = |k| t.tick(k);
    a.entries(&mut |i, j, v| r[at(i, j).0] = v.abs().max(r[at(i, j).0]), &mut stop)?;
    r.iter_mut().for_each(|v| *v = inv_pow2(*v));
    a.entries(
        &mut |i, j, v| {
            let (i, j) = at(i, j);
            c[j] = c[j].max((v * r[i]).abs());
        },
        &mut stop,
    )?;
    c.iter_mut().for_each(|v| *v = inv_pow2(*v));
    a.entries(
        &mut |i, j, v| {
            let (i, j) = at(i, j);
            let v = v * r[i] * c[j];
            sum += if v == 0.0 { 0 } else { frexp(v).1 };
        },
        &mut stop,
    )?;
    Ok((r, c, sum))
}

/// A power of two close to 1/x (1 for x = 0).
pub(crate) fn inv_pow2(x: f64) -> f64 {
    if x == 0.0 {
        1.0
    } else {
        pow2(-frexp(x).1)
    }
}

/// Residual b - op(A) x (rounded from doubled precision) and the componentwise backward error.
pub(crate) fn residual(
    a: &dyn LinOp,
    x: &[f64],
    b: &[f64],
    trans: Trans,
    cancel: Cancel,
) -> Result<(Vec<f64>, f64)> {
    let n = a.order();
    if x.len() != n || b.len() != n {
        return Err(Error::Shape("vector length differs from the order"));
    }
    let mut r: Vec<(f64, f64)> = filled(n, (0.0, 0.0))?;
    let mut w = zeros(n)?;
    for i in 0..n {
        r[i].0 = b[i];
        w[i] = b[i].abs();
    }
    let mut t = Ticker::new(cancel);
    let mut stop = |k| t.tick(k);
    match trans {
        Trans::No => a.entries(
            &mut |i, j, v| {
                dd_sub_mul(&mut r[i], v, x[j]);
                w[i] += (v * x[j]).abs();
            },
            &mut stop,
        )?,
        Trans::Yes => a.entries(
            &mut |i, j, v| {
                dd_sub_mul(&mut r[j], v, x[i]);
                w[j] += (v * x[i]).abs();
            },
            &mut stop,
        )?,
    }
    let mut berr = 0.0f64;
    let mut out = zeros(n)?;
    for i in 0..n {
        out[i] = r[i].0;
        if !r[i].0.is_finite() || !w[i].is_finite() {
            berr = f64::INFINITY;
        } else if r[i].0 != 0.0 {
            // w = 0 with r != 0 happens only by underflow of the products
            berr = berr.max(r[i].0.abs() / w[i]);
        }
    }
    Ok((out, berr))
}

/// max_i |b - op(A)x|_i / (|op(A)||x| + |b|)_i, the residual in doubled precision, 0/0 = 0.
pub fn backward_error(a: &dyn LinOp, x: &[f64], b: &[f64], trans: Trans, cancel: Cancel) -> Result<f64> {
    all_finite(x)?;
    all_finite(b)?;
    Ok(residual(a, x, b, trans, cancel)?.1)
}

/// Solutions after iterative refinement, column after column.
#[derive(Debug, Clone, PartialEq)]
pub struct Refined {
    pub x: Vec<f64>,
    /// Per column: the componentwise backward error of the returned x.
    pub berr: Vec<f64>,
    /// Per column: the number of corrections computed.
    pub steps: Vec<u32>,
}

pub(crate) fn columns(n: usize, b: &[f64]) -> Result<usize> {
    if n == 0 {
        if b.is_empty() {
            return Ok(0);
        }
        return Err(Error::Shape("right-hand side for an empty matrix"));
    }
    if b.len() % n != 0 {
        return Err(Error::Shape("the right-hand side's length isn't a multiple of n"));
    }
    Ok(b.len() / n)
}

/// Solve with the factorization `f` of `a`, then refine with residuals in doubled precision.
/// If `f` belongs to another matrix, berr shows it.
pub fn solve_refined(a: &dyn LinOp, f: &dyn Factor, b: &[f64], trans: Trans, cancel: Cancel) -> Result<Refined> {
    let n = a.order();
    if f.order() != n {
        return Err(Error::Shape("matrix and factorization have different orders"));
    }
    let solve = |x: &mut [f64]| f.solve(x, trans, cancel);
    let k = columns(n, b)?;
    all_finite(b)?;
    let mut x = copied(b)?;
    let (mut berrs, mut steps) = (zeros(k)?, filled(k, 0u32)?);
    for c in 0..k {
        let (bc, xc) = (&b[c * n..(c + 1) * n], &mut x[c * n..(c + 1) * n]);
        solve(xc)?;
        (berrs[c], steps[c]) = refine(a, &solve, bc, xc, f64::EPSILON / 2.0, trans, cancel)?;
    }
    Ok(Refined { x, berr: berrs, steps })
}

/// Improve x, one column, until its backward error is at most `goal`; the backward error of what is returned and the number of corrections computed.
fn refine(
    a: &dyn LinOp,
    solve: &dyn Fn(&mut [f64]) -> Result<()>,
    b: &[f64],
    x: &mut [f64],
    goal: f64,
    trans: Trans,
    cancel: Cancel,
) -> Result<(f64, u32)> {
    let mut steps = 0;
    let (mut r, mut berr) = residual(a, x, b, trans, cancel)?;
    while berr > goal && berr.is_finite() && steps < 10 {
        steps += 1;
        match solve(&mut r) {
            Ok(()) => {}
            Err(Error::Overflow | Error::Growth { .. }) => break,
            Err(e) => return Err(e),
        }
        for (r, x) in r.iter_mut().zip(&*x) {
            *r += x;
        }
        if fits(&r).is_err() {
            break;
        }
        let (r2, b2) = residual(a, &r, b, trans, cancel)?;
        let halved = b2 <= berr / 2.0;
        if b2 < berr {
            x.copy_from_slice(&r);
            berr = b2;
        }
        if !halved {
            break;
        }
        r = r2;
    }
    Ok((berr, steps))
}

/// 2^-40, the largest row-wise backward error a bordered solve may leave.
const SOLVE_LIMIT: f64 = 9.094947017729282e-13;

/// One column by a method that isn't backward stable for every matrix: refined, then measured. x is returned only if
/// |b - op(A)x|_i <= 2^-40 (sum_j |op(A)|_ij max|x| + |b_i|) for every i; otherwise `Growth`.
pub(crate) fn solve_checked(
    a: &dyn LinOp,
    solve: &dyn Fn(&mut [f64]) -> Result<()>,
    x: &mut [f64],
    trans: Trans,
    cancel: Cancel,
) -> Result<()> {
    let b = copied(x)?;
    solve(x)?;
    fits(x)?;
    if refine(a, solve, &b, x, 16.0 * f64::EPSILON, trans, cancel)?.0 <= SOLVE_LIMIT {
        return Ok(());
    }
    // the componentwise error is also large where all of |A||x| + |b| is small in a row: compare with the row's size
    let (r, _) = residual(a, x, &b, trans, cancel)?;
    let mut s = zeros(x.len())?;
    let mut t = Ticker::new(cancel);
    a.entries(&mut |i, j, v| s[if trans == Trans::No { i } else { j }] += v.abs(), &mut |k| t.tick(k))?;
    let xmax = x.iter().fold(0.0f64, |m, v| m.max(v.abs()));
    let mut worst = 0.0f64;
    for i in 0..x.len() {
        let size = s[i] * xmax + b[i].abs();
        if !size.is_finite() || !r[i].is_finite() {
            return Err(Error::Overflow);
        }
        if r[i] != 0.0 {
            worst = worst.max(r[i].abs() / size);
        }
    }
    if worst > SOLVE_LIMIT {
        return Err(Error::Growth { growth: worst / f64::EPSILON });
    }
    Ok(())
}

/// Lower bound for the 1-norm of an operator given by products with it and its transpose.
/// Adapted from LAPACK 3.2 dlacn2.f, with the test for parallel sign vectors of Higham, Algorithm 15.4.
fn norm1_estimate(n: usize, apply: &dyn Fn(&mut [f64], Trans) -> Result<()>) -> Result<f64> {
    if n == 0 {
        return Ok(0.0);
    }
    let sum = |v: &[f64]| v.iter().map(|x| x.abs()).sum::<f64>();
    let mut x = filled(n, 1.0 / n as f64)?;
    apply(&mut x, Trans::No)?;
    if n == 1 {
        return Ok(x[0].abs());
    }
    let mut est = sum(&x);
    let mut sign: Vec<f64> = Vec::new();
    sign.try_reserve_exact(n).map_err(|_| Error::TooLarge)?;
    sign.extend(x.iter().map(|v| 1f64.copysign(*v)));
    x.copy_from_slice(&sign);
    apply(&mut x, Trans::Yes)?;
    let argmax = |v: &[f64]| (0..v.len()).fold(0, |m, i| if v[i].abs() > v[m].abs() { i } else { m });
    let mut j = argmax(&x);
    for _ in 0..4 {
        x.fill(0.0);
        x[j] = 1.0;
        apply(&mut x, Trans::No)?;
        let old = est;
        let new = sum(&x);
        let same = x.iter().zip(&sign).all(|(v, s)| 1f64.copysign(*v) == *s)
            || x.iter().zip(&sign).all(|(v, s)| 1f64.copysign(*v) == -*s);
        est = est.max(new);
        if same || new <= old {
            break;
        }
        for i in 0..n {
            sign[i] = 1f64.copysign(x[i]);
        }
        x.copy_from_slice(&sign);
        apply(&mut x, Trans::Yes)?;
        let last = j;
        j = argmax(&x);
        if x[last].abs() == x[j].abs() {
            break;
        }
    }
    for (i, v) in x.iter_mut().enumerate() {
        let t = 1.0 + i as f64 / (n - 1) as f64;
        *v = if i % 2 == 0 { t } else { -t };
    }
    apply(&mut x, Trans::No)?;
    Ok(est.max(2.0 * (sum(&x) / (3.0 * n as f64))))
}

/// 1 / (anorm * estimate of the norm of the inverse); 0 when a solve overflows. `trans` = Yes gives the infinity-norm.
/// Right-hand sides are multiplied by a power of two s near sqrt(anorm): then solutions have the size cond/s and the numbers
/// on the way cond*s, both far from the ends of the range however small or large the matrix is.
pub(crate) fn rcond_with(n: usize, anorm: f64, trans: Trans, solve: &dyn Fn(&mut [f64], Trans) -> Result<()>) -> Result<f64> {
    if n == 0 {
        return Ok(1.0);
    }
    if !anorm.is_finite() {
        return Err(Error::Overflow);
    }
    let s = if anorm > 0.0 { pow2(frexp(anorm).1 / 2) } else { 1.0 };
    let apply = |x: &mut [f64], t: Trans| {
        x.iter_mut().for_each(|v| *v *= s);
        solve(x, if trans == Trans::No { t } else { t.flip() })
    };
    match norm1_estimate(n, &apply) {
        Ok(v) if v > 0.0 && anorm > 0.0 => Ok((1.0 / v / (anorm / s)).min(1.0)),
        Ok(_) | Err(Error::Overflow) => Ok(0.0),
        Err(e) => Err(e),
    }
}

/// Estimated reciprocal condition number 1/(|A| |A^-1|) in the 1-norm (or the infinity-norm) from a factorization.
pub fn rcond(a: &dyn LinOp, f: &dyn Factor, infinity: bool, cancel: Cancel) -> Result<f64> {
    let n = a.order();
    if f.order() != n {
        return Err(Error::Shape("matrix and factorization have different orders"));
    }
    let mut s = zeros(n)?;
    let mut t = Ticker::new(cancel);
    a.entries(&mut |i, j, v| s[if infinity { i } else { j }] += v.abs(), &mut |k| t.tick(k))?;
    let anorm = s.iter().fold(0.0, |m: f64, v| m.max(*v));
    let trans = if infinity { Trans::Yes } else { Trans::No };
    rcond_with(n, anorm, trans, &|x, t| f.solve(x, t, cancel))
}
