//! The monomials of total degree <= m in shifted and scaled coordinates.

use crate::{zeros, Error};

/// Number of monomials of total degree <= m in d variables, or None if it exceeds `cap`. 0 for m = -1.
pub(crate) fn count(d: usize, m: i32, cap: usize) -> Option<usize> {
    if m < 0 {
        return Some(0);
    }
    // C(m + d, d) = prod_(i = 1..d) (m + i) / i; every partial product is an integer, and they only grow
    let mut c: u128 = 1;
    for i in 1..=d as u128 {
        c = c * (m as u128 + i) / i;
        if c > cap as u128 {
            return None;
        }
    }
    Some(c as usize)
}

/// The monomials in order (SPEC.md): each one after the first is an earlier one times one coordinate.
#[derive(Clone, Debug)]
pub(crate) struct Basis {
    pub d: usize,
    pub exponents: Vec<u32>,
    /// (index of the earlier monomial, coordinate); unused for the constant
    parent: Vec<(u32, u32)>,
}

impl Basis {
    pub(crate) fn new(d: usize, m: i32, size: usize) -> Result<Basis, Error> {
        let mut exponents: Vec<u32> = Vec::new();
        let mut parent: Vec<(u32, u32)> = Vec::new();
        exponents.try_reserve_exact(size.checked_mul(d).ok_or(Error::Memory)?).map_err(|_| Error::Memory)?;
        parent.try_reserve_exact(size).map_err(|_| Error::Memory)?;
        if size > 0 {
            exponents.resize(d, 0);
            parent.push((0, 0));
            let mut level = 0..1usize;
            for _ in 0..m {
                let start = parent.len();
                for q in level.clone() {
                    // coordinates never decrease along a chain of factors, so each monomial comes once
                    let from = if q == 0 { 0 } else { parent[q].1 };
                    for t in from..d as u32 {
                        for s in 0..d {
                            let e = exponents[q * d + s] + u32::from(s == t as usize);
                            exponents.push(e);
                        }
                        parent.push((q as u32, t));
                    }
                }
                level = start..parent.len();
            }
        }
        debug_assert_eq!(parent.len(), size);
        Ok(Basis { d, exponents, parent })
    }

    pub(crate) fn len(&self) -> usize {
        self.parent.len()
    }

    /// The values at the scaled point u.
    pub(crate) fn values(&self, u: &[f64], out: &mut [f64]) {
        for j in 0..self.parent.len() {
            let (q, t) = self.parent[j];
            out[j] = if j == 0 { 1.0 } else { out[q as usize] * u[t as usize] };
        }
    }

    /// The derivatives by u_s at the scaled point u, given the values: (p u_t)' = p' u_t + p [s = t].
    pub(crate) fn derivatives(&self, u: &[f64], s: usize, values: &[f64], out: &mut [f64]) {
        for j in 0..self.parent.len() {
            let (q, t) = (self.parent[j].0 as usize, self.parent[j].1 as usize);
            out[j] = if j == 0 { 0.0 } else { out[q] * u[t] + if s == t { values[q] } else { 0.0 } };
        }
    }
}

/// Midpoint and half length of each side of the bounding box; half length 1 where that is 0.
pub(crate) fn shift_scale(cols: &[f64], n: usize, d: usize) -> Result<(Vec<f64>, Vec<f64>), Error> {
    let (mut shift, mut scale) = (zeros(d)?, zeros(d)?);
    for t in 0..d {
        let col = &cols[t * n..(t + 1) * n];
        let lo = col.iter().copied().fold(f64::INFINITY, f64::min);
        let hi = col.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        shift[t] = lo + (hi - lo) / 2.0;
        let h = (hi - lo) / 2.0;
        scale[t] = if h > 0.0 { h } else { 1.0 };
    }
    Ok((shift, scale))
}
