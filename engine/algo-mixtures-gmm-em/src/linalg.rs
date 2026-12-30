//! Small kernels: dot products, Cholesky, inverse of a triangular matrix, compensated sums, the cancel counter.

use crate::{Cancel, Error, Kind, MAX_ABS, MIN_VARIANCE, PART};

const POLL: u64 = 1 << 20;
const U: f64 = f64::EPSILON / 2.0;

/// Counts work and polls the caller's cancel function.
pub(crate) struct Tick<'a> {
    left: u64,
    cancel: Cancel<'a>,
}

impl<'a> Tick<'a> {
    pub fn new(cancel: Cancel<'a>) -> Self {
        Tick { left: 0, cancel }
    }
    #[inline]
    pub fn work(&mut self, units: usize) -> Result<(), Error> {
        let units = units as u64;
        if self.left > units {
            self.left -= units;
            return Ok(());
        }
        self.left = POLL;
        if (self.cancel)() {
            Err(Error::Cancelled)
        } else {
            Ok(())
        }
    }
}

/// Appends `x` to `out`.
pub(crate) fn append(out: &mut Vec<f64>, x: &[f64], tick: &mut Tick) -> Result<(), Error> {
    for x in x.chunks(PART) {
        tick.work(x.len())?;
        out.extend_from_slice(x);
    }
    Ok(())
}

pub(crate) fn copied(x: &[f64], tick: &mut Tick) -> Result<Vec<f64>, Error> {
    let mut out = Vec::with_capacity(x.len());
    append(&mut out, x, tick)?;
    Ok(out)
}

/// v = m * 2^e with m in [1, 2), for finite v > 0.
pub(crate) fn split(v: f64) -> (f64, i32) {
    let (v, shift) = if v < f64::MIN_POSITIVE { (v * 18_014_398_509_481_984.0, 54) } else { (v, 0) };
    let bits = v.to_bits();
    (f64::from_bits(bits & 0x000f_ffff_ffff_ffff | 0x3ff0_0000_0000_0000), (bits >> 52) as i32 - 1023 - shift)
}

/// Two factors with the product 2^e, each in the normal range for |e| <= 2040.
pub(crate) fn power(e: i32) -> (f64, f64) {
    let one = |e: i32| f64::from_bits(((e + 1023) as u64) << 52);
    let e = e.clamp(-2040, 2040);
    (one(e / 2), one(e - e / 2))
}

#[inline]
pub(crate) fn scale(v: f64, e: i32) -> f64 {
    let (a, b) = power(e);
    v * a * b
}

/// Neumaier's compensated sum.
#[derive(Clone, Copy, Default)]
pub(crate) struct Sum {
    s: f64,
    c: f64,
}

impl Sum {
    #[inline]
    pub fn add(&mut self, v: f64) {
        let t = self.s + v;
        self.c += if self.s.abs() >= v.abs() { (self.s - t) + v } else { (v - t) + self.s };
        self.s = t;
    }
    pub fn value(&self) -> f64 {
        if self.s.is_finite() {
            self.s + self.c
        } else {
            self.s
        }
    }
}

#[inline]
fn hsum(s: [f64; 8]) -> f64 {
    ((s[0] + s[4]) + (s[2] + s[6])) + ((s[1] + s[5]) + (s[3] + s[7]))
}

#[inline]
pub(crate) fn sum(a: &[f64]) -> f64 {
    let mut s = [0.0; 8];
    let mut p = a.chunks_exact(8);
    for a in &mut p {
        for l in 0..8 {
            s[l] += a[l];
        }
    }
    p.remainder().iter().fold(hsum(s), |t, v| t + v)
}

#[inline]
pub(crate) fn dot(a: &[f64], b: &[f64]) -> f64 {
    let mut s = [0.0; 8];
    let (mut p, mut q) = (a.chunks_exact(8), b.chunks_exact(8));
    for (a, b) in (&mut p).zip(&mut q) {
        for l in 0..8 {
            s[l] += a[l] * b[l];
        }
    }
    let mut t = hsum(s);
    for (a, b) in p.remainder().iter().zip(q.remainder()) {
        t += a * b;
    }
    t
}

/// The factor P of S^-1 = P P^T from a symmetric S: S = L L^T, P = L^-T.
pub(crate) fn precision_factor(s: &[f64], d: usize, strict: bool, scale: &dyn Fn(usize) -> f64, component: Option<usize>, tick: &mut Tick) -> Result<Vec<f64>, Error> {
    let l = cholesky(s, d, strict, scale, component, tick)?;
    invert_lower(&l, d, component, tick)
}

/// The lower L with S = L L^T. `scale(j)` is the size of the rounding error to expect in
/// coordinate j; a variance up to its square is noise.
fn cholesky(s: &[f64], d: usize, strict: bool, scale: &dyn Fn(usize) -> f64, component: Option<usize>, tick: &mut Tick) -> Result<Vec<f64>, Error> {
    let mut l = vec![0.0; d * d];
    let rel = if strict { 4.0 * (d as f64 + 1.0) * U } else { 0.0 };
    for i in 0..d {
        tick.work(i * i + 1)?;
        let (done, row) = l.split_at_mut(i * d);
        for j in 0..i {
            let v = (s[i * d + j] - dot(&row[..j], &done[j * d..j * d + j])) / done[j * d + j];
            row[j] = v;
        }
        let v = s[i * d + i];
        let pivot = v - dot(&row[..i], &row[..i]);
        let noise = if strict { scale(i) } else { 0.0 };
        if !(pivot > MIN_VARIANCE && pivot > rel * v && v > noise * noise && pivot.is_finite()) {
            return Err(Error::Singular { component, pivot: i });
        }
        row[i] = pivot.sqrt();
    }
    Ok(l)
}

/// P = L^-T, row major and upper triangular, for a lower triangular L with positive diagonal.
fn invert_lower(l: &[f64], d: usize, component: Option<usize>, tick: &mut Tick) -> Result<Vec<f64>, Error> {
    // Row c of P is column c of L^-1: solved forward, so that P's rows are contiguous.
    let mut p = vec![0.0; d * d];
    for c in 0..d {
        tick.work((d - c) * (d - c) / 2 + 1)?;
        let x = &mut p[c * d..(c + 1) * d];
        x[c] = 1.0 / l[c * d + c];
        for i in c + 1..d {
            x[i] = -dot(&l[i * d + c..i * d + i], &x[c..i]) / l[i * d + i];
        }
        // Products with admitted data stay finite below this bound.
        if let Some(i) = x.iter().position(|v| !(v.abs() <= 1e150)) {
            return Err(Error::Singular { component, pivot: i });
        }
    }
    Ok(p)
}

/// 1/sqrt of variances.
pub(crate) fn precision_roots(var: &[f64], strict: bool, scale: &dyn Fn(usize) -> f64, locate: &dyn Fn(usize) -> (usize, usize), tick: &mut Tick) -> Result<Vec<f64>, Error> {
    let mut out = Vec::with_capacity(var.len());
    for (i, &v) in var.iter().enumerate() {
        tick.work(4)?;
        let noise = if strict { scale(i) } else { 0.0 };
        if !(v > MIN_VARIANCE && v > noise * noise && v.is_finite()) {
            let (k, pivot) = locate(i);
            return Err(Error::Singular { component: Some(k), pivot });
        }
        out.push(1.0 / v.sqrt());
    }
    Ok(out)
}

/// How many numbers the covariances, precisions and factors have.
fn cells(kind: Kind, k: usize, d: usize) -> usize {
    match kind {
        Kind::Full => k * d * d,
        Kind::Tied => d * d,
        Kind::Diag => k * d,
        Kind::Spherical => k,
    }
}

/// Precision factors given by the caller: upper triangular with a positive diagonal, in the range of `invert_lower`.
pub(crate) fn check_factors(kind: Kind, k: usize, d: usize, p: &[f64], tick: &mut Tick) -> Result<(), Error> {
    if p.len() != cells(kind, k, d) {
        return Err(Error::Shape("factors have the wrong length for this kind"));
    }
    crate::check_values("factors", p, 1e150, tick)?;
    if matches!(kind, Kind::Diag | Kind::Spherical) {
        let width = if kind == Kind::Diag { d } else { 1 };
        for (part, y) in p.chunks(PART).enumerate() {
            tick.work(y.len())?;
            if let Some(i) = y.iter().position(|&v| v <= 0.0) {
                let i = part * PART + i;
                return Err(Error::Singular { component: Some(i / width), pivot: i % width });
            }
        }
        return Ok(());
    }
    for (c, p) in p.chunks_exact(d * d).enumerate() {
        for (i, row) in p.chunks_exact(d).enumerate() {
            tick.work(i + 1)?;
            if row[..i].iter().any(|&v| v != 0.0) {
                return Err(Error::Shape("factors must be upper triangular"));
            }
            if row[i] <= 0.0 {
                return Err(Error::Singular { component: (kind == Kind::Full).then_some(c), pivot: i });
            }
        }
    }
    Ok(())
}

/// Covariances and precision factors from given precisions.
pub(crate) fn from_precisions(kind: Kind, k: usize, d: usize, prec: &[f64], tick: &mut Tick) -> Result<(Vec<f64>, Vec<f64>), Error> {
    let want = cells(kind, k, d);
    if prec.len() != want {
        return Err(Error::Shape("precisions have the wrong length for this kind"));
    }
    crate::check_values("precisions", prec, MAX_ABS * MAX_ABS, tick)?;
    if matches!(kind, Kind::Diag | Kind::Spherical) {
        let mut cov = Vec::with_capacity(want);
        for (index, &p) in prec.iter().enumerate() {
            tick.work(4)?;
            if p <= 0.0 {
                let w = if kind == Kind::Diag { d } else { 1 };
                return Err(Error::Singular { component: Some(index / w), pivot: index % w });
            }
            if p < MIN_VARIANCE {
                return Err(Error::OutOfRange { what: "precisions", index });
            }
            cov.push(1.0 / p);
        }
        let mut roots = Vec::with_capacity(want);
        for p in prec.chunks(PART) {
            tick.work(4 * p.len())?;
            roots.extend(p.iter().map(|p| p.sqrt()));
        }
        return Ok((cov, roots));
    }
    let (mut cov, mut chol) = (Vec::with_capacity(want), Vec::with_capacity(want));
    for (c, a) in prec.chunks_exact(d * d).enumerate() {
        let component = (kind == Kind::Full).then_some(c);
        // The matrix with both orders reversed: its lower Cholesky factor, reversed again, is the upper P with P P^T = A.
        let mut rev = vec![0.0; d * d];
        for i in 0..d {
            tick.work(4 * d)?;
            for j in 0..=i {
                let (p, q) = (a[i * d + j], a[j * d + i]);
                let size = a[i * d + i].abs().sqrt() * a[j * d + j].abs().sqrt();
                if (p - q).abs() > 1e-8 * size {
                    return Err(Error::Asymmetric { component, row: i, col: j });
                }
                let m = p / 2.0 + q / 2.0;
                rev[(d - 1 - i) * d + (d - 1 - j)] = m;
                rev[(d - 1 - j) * d + (d - 1 - i)] = m;
            }
        }
        let flipped = |e| match e {
            Error::Singular { component, pivot } => Error::Singular { component, pivot: d - 1 - pivot },
            e => e,
        };
        // rev = F F^T and q = F^-T, so S = A^-1 has the reversed entries of q q^T.
        let f = cholesky(&rev, d, false, &|_| 0.0, component, tick).map_err(flipped)?;
        let q = invert_lower(&f, d, component, tick).map_err(flipped)?;
        for i in 0..d {
            tick.work(d)?;
            for j in 0..d {
                chol.push(f[(d - 1 - i) * d + (d - 1 - j)]);
            }
        }
        for i in 0..d {
            tick.work(d * d)?;
            for j in 0..d {
                let (ri, rj) = (d - 1 - i, d - 1 - j);
                let from = ri.max(rj);
                let v = dot(&q[ri * d + from..(ri + 1) * d], &q[rj * d + from..(rj + 1) * d]);
                if !v.is_finite() {
                    return Err(Error::Singular { component, pivot: i });
                }
                cov.push(v);
            }
        }
    }
    Ok((cov, chol))
}
