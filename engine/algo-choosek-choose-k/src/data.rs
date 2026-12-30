//! The data matrix and the within-cluster dispersion.

use crate::{filled, poll, Cancel, Error, Meter};
use std::collections::HashMap;

/// Rows are counted, and named by labels, in `u32`.
pub(crate) const MAX_ROWS: usize = u32::MAX as usize;

/// 2^e for any e (0 or infinity outside the range of `f64`).
pub(crate) fn pow2(e: i32) -> f64 {
    if e > 1023 {
        f64::INFINITY
    } else if e >= -1022 {
        f64::from_bits(((e + 1023) as u64) << 52)
    } else if e >= -1074 {
        f64::from_bits(1u64 << (e + 1074))
    } else {
        0.0
    }
}

/// The e with 2^(e-1) <= a < 2^e, for finite a > 0.
pub(crate) fn exponent(a: f64) -> i32 {
    let bits = a.to_bits() & !(1u64 << 63);
    let e = (bits >> 52) as i32;
    if e > 0 { e - 1022 } else { 64 - bits.leading_zeros() as i32 - 1074 }
}

/// a * 2^e with at most one rounding, also when 2^e itself is out of range.
pub(crate) fn scale(a: f64, e: i32) -> f64 {
    if (-1022..=1023).contains(&e) {
        a * pow2(e)
    } else if e > 0 {
        a * pow2(1023) * pow2((e - 1023).min(1023))
    } else if a == 0.0 || e < -2200 {
        0.0
    } else {
        // The first factor keeps the product a normal number (exact); the second rounds once.
        let first = (-1021 - exponent(a)).clamp(-1022, 0);
        a * pow2(first) * pow2(e - first)
    }
}

/// n rows (items) by p columns, row-major, checked once here.
#[derive(Debug, Clone, PartialEq)]
pub struct Matrix {
    n: usize,
    p: usize,
    x: Vec<f64>,
}

impl Matrix {
    pub fn new(n: usize, p: usize, x: Vec<f64>) -> Result<Matrix, Error> {
        if n == 0 || p == 0 {
            return Err(Error::Empty("matrix"));
        }
        let cells = n.checked_mul(p).filter(|_| n <= MAX_ROWS).ok_or(Error::TooLarge("matrix"))?;
        if x.len() != cells {
            return Err(Error::Length("matrix", cells, x.len()));
        }
        let limit = pow2(900);
        // Negated on purpose: NaN fails every comparison.
        if let Some(i) = x.iter().position(|v| !(v.abs() <= limit)) {
            return Err(Error::BadValue(i / p, i % p));
        }
        Ok(Matrix { n, p, x })
    }
    pub fn rows(&self) -> usize {
        self.n
    }
    pub fn cols(&self) -> usize {
        self.p
    }
    pub fn data(&self) -> &[f64] {
        &self.x
    }
    pub(crate) fn row(&self, i: usize) -> &[f64] {
        &self.x[i * self.p..(i + 1) * self.p]
    }
    pub(crate) fn data_mut(&mut self) -> &mut [f64] {
        &mut self.x
    }
    /// The rows with these indices, in this order.
    pub fn select(&self, items: &[u32]) -> Result<Matrix, Error> {
        if items.is_empty() {
            return Err(Error::Empty("selection"));
        }
        let cells = items.len().checked_mul(self.p).filter(|_| items.len() <= MAX_ROWS).ok_or(Error::TooLarge("selection"))?;
        let mut x = Vec::new();
        x.try_reserve_exact(cells).map_err(|_| Error::TooLarge("selection"))?;
        for &i in items {
            if i as usize >= self.n {
                return Err(Error::BadIndex(i as usize));
            }
            x.extend_from_slice(self.row(i as usize));
        }
        Ok(Matrix { n: items.len(), p: self.p, x })
    }
}

/// Labels renamed to 0, 1, ... in order of first appearance, and their number.
pub(crate) fn compact(labels: &[u32]) -> Result<(Vec<u32>, usize), Error> {
    let mut out = filled(labels.len(), 0u32, "labels")?;
    let top = labels.iter().copied().max().unwrap_or(0) as usize;
    let mut next = 0u32;
    if top <= labels.len().saturating_mul(4).saturating_add(1024) {
        let mut name = filled(top + 1, u32::MAX, "labels")?;
        for (o, &l) in out.iter_mut().zip(labels) {
            let e = &mut name[l as usize];
            if *e == u32::MAX {
                *e = next;
                next += 1;
            }
            *o = *e;
        }
    } else {
        let mut name = HashMap::new();
        for (o, &l) in out.iter_mut().zip(labels) {
            *o = *name.entry(l).or_insert_with(|| {
                next += 1;
                next - 1
            });
        }
    }
    Ok((out, next as usize))
}

/// The number `mant * 2^exp2`, `mant` >= 0.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Dispersion {
    pub mant: f64,
    pub exp2: i32,
}

impl Dispersion {
    pub fn is_zero(&self) -> bool {
        self.mant == 0.0
    }
    /// As one `f64`: may round to 0 or infinity for tiny or huge data.
    pub fn value(&self) -> f64 {
        scale(self.mant, self.exp2)
    }
    /// Natural logarithm (minus infinity for 0).
    pub fn ln(&self) -> f64 {
        self.ln_rel(0)
    }
    /// ln(W / 2^e0).
    pub(crate) fn ln_rel(&self, e0: i32) -> f64 {
        self.mant.ln() + (self.exp2 - e0) as f64 * std::f64::consts::LN_2
    }
}

/// W = sum over clusters of the squared distances to the cluster mean, and the number of clusters.
pub fn within_dispersion(x: &Matrix, labels: &[u32], cancel: Cancel) -> Result<(Dispersion, usize), Error> {
    if labels.len() != x.n {
        return Err(Error::Length("labels", x.n, labels.len()));
    }
    poll(cancel)?;
    let (lab, k) = compact(labels)?;
    let p = x.p;
    let cells = k.checked_mul(p).ok_or(Error::TooLarge("centres"))?;
    let mut first = filled(k, usize::MAX, "centres")?;
    let mut size = filled(k, 0u32, "centres")?;
    let mut centre = filled(cells, 0f64, "centres")?;
    let mut meter = Meter::new(cancel);
    for (i, &l) in lab.iter().enumerate() {
        let l = l as usize;
        meter.spend(p)?;
        if first[l] == usize::MAX {
            first[l] = i;
        }
        size[l] += 1;
        let base = x.row(first[l]);
        for ((c, &v), &b) in centre[l * p..(l + 1) * p].iter_mut().zip(x.row(i)).zip(base) {
            *c += v - b;
        }
    }
    for l in 0..k {
        let base = x.row(first[l]);
        for (c, &b) in centre[l * p..(l + 1) * p].iter_mut().zip(base) {
            *c = b + *c / size[l] as f64;
        }
    }
    let mut top = 0f64;
    for (i, &l) in lab.iter().enumerate() {
        meter.spend(p)?;
        let c = &centre[l as usize * p..(l as usize + 1) * p];
        for (&v, &m) in x.row(i).iter().zip(c) {
            top = top.max((v - m).abs());
        }
    }
    if top == 0.0 {
        return Ok((Dispersion { mant: 0.0, exp2: 0 }, k));
    }
    let e = exponent(top);
    // Sums per cluster first: one large cluster does not swallow many small ones.
    let mut sq = filled(k, 0f64, "centres")?;
    let mut lin = filled(cells, 0f64, "centres")?;
    for (i, &l) in lab.iter().enumerate() {
        meter.spend(p)?;
        let l = l as usize;
        let r = l * p..(l + 1) * p;
        let mut s = 0.0;
        for ((&v, &m), t) in x.row(i).iter().zip(&centre[r.clone()]).zip(&mut lin[r]) {
            let d = scale(v - m, -e);
            s += d * d;
            *t += d;
        }
        sq[l] += s;
    }
    let mut w = 0.0;
    for l in 0..k {
        let corr: f64 = lin[l * p..(l + 1) * p].iter().map(|t| t * t).sum::<f64>() / size[l] as f64;
        w += if sq[l] > corr { sq[l] - corr } else { sq[l] };
    }
    Ok((Dispersion { mant: w, exp2: 2 * e }, k))
}
