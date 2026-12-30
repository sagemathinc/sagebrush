//! Clenshaw's recurrence, alone, with a derivative, and with a running error bound (SPEC.md 4.1).

use crate::scalar::Scalar;
use crate::{poll, steps, Cancel, Error};

/// Unit roundoff.
pub(crate) const U: f64 = f64::EPSILON / 2.0;

pub(crate) fn clenshaw<S: Scalar>(c: &[S], t: f64) -> S {
    steps(c.len());
    let (mut b1, mut b2) = (S::default(), S::default());
    let t2 = 2.0 * t;
    for &ck in c.iter().skip(1).rev() {
        let b = ck.sub(b2).add(b1.scale(t2));
        b2 = b1;
        b1 = b;
    }
    let c0 = c.first().copied().unwrap_or_default();
    c0.sub(b2).add(b1.scale(t))
}

const LANES: usize = 8;

/// Whether to ask `cancel` before a block with `len` coefficients: at the first, then after about 2^16 steps.
/// A sum that starts again, since points times coefficients doesn't fit a 32-bit usize.
fn ask(work: &mut usize, len: usize) -> bool {
    let now = *work == 0;
    *work += LANES * len.max(1);
    if *work >= 1 << 16 {
        *work = 0;
    }
    now
}

/// Values at many t, asking `cancel` between blocks.
pub(crate) fn clenshaw_many<S: Scalar>(c: &[S], t: &[f64], cancel: Cancel) -> Result<Vec<S>, Error> {
    let c0 = c.first().copied().unwrap_or_default();
    let mut out = Vec::with_capacity(t.len());
    let mut work = 0;
    for block in t.chunks(LANES) {
        if ask(&mut work, c.len()) {
            poll(cancel)?;
        }
        let mut x = [0.0; LANES];
        x[..block.len()].copy_from_slice(block);
        let x2 = x.map(|t| 2.0 * t);
        steps(LANES * c.len());
        let (mut b1, mut b2) = ([S::default(); LANES], [S::default(); LANES]);
        for &ck in c.iter().skip(1).rev() {
            let mut b = [S::default(); LANES];
            for l in 0..LANES {
                b[l] = ck.sub(b2[l]).add(b1[l].scale(x2[l]));
            }
            b2 = b1;
            b1 = b;
        }
        for l in 0..block.len() {
            out.push(c0.sub(b2[l]).add(b1[l].scale(x[l])));
        }
    }
    Ok(out)
}

/// Value and derivative with respect to t.
pub(crate) fn clenshaw_d<S: Scalar>(c: &[S], t: f64) -> (S, S) {
    steps(2 * c.len());
    let z = S::default();
    let (mut b1, mut b2, mut d1, mut d2) = (z, z, z, z);
    let t2 = 2.0 * t;
    for &ck in c.iter().skip(1).rev() {
        let d = b1.scale(2.0).add(d1.scale(t2)).sub(d2);
        let b = ck.sub(b2).add(b1.scale(t2));
        (d2, d1, b2, b1) = (d1, d, b1, b);
    }
    let c0 = c.first().copied().unwrap_or_default();
    (c0.sub(b2).add(b1.scale(t)), b1.add(d1.scale(t)).sub(d2))
}

fn finish(e: f64, n: usize) -> f64 {
    // 3n sums of nonnegative numbers: relative error below 3 * 2^31 * u < 2^-20; one underflow per step
    e * U * (1.0 + 2f64.powi(-20)) + n as f64 * f64::from_bits(1)
}

/// Value and a bound for |computed - exact|, valid for |t| <= 1.
pub(crate) fn clenshaw_bound(c: &[f64], t: f64) -> (f64, f64) {
    let r = clenshaw_bound_block(c, &[t; 1]);
    r[0]
}

fn clenshaw_bound_block<const L: usize>(c: &[f64], t: &[f64; L]) -> [(f64, f64); L] {
    steps(L * c.len());
    let t2 = t.map(|t| 2.0 * t);
    let (mut b1, mut b2, mut e) = ([0.0f64; L], [0.0f64; L], [0.0f64; L]);
    for &ck in c.iter().skip(1).rev() {
        for l in 0..L {
            let x = t2[l] * b1[l];
            let s = ck - b2[l];
            let b = s + x;
            e[l] += x.abs() + s.abs() + b.abs();
            b2[l] = b1[l];
            b1[l] = b;
        }
    }
    let c0 = c.first().copied().unwrap_or(0.0);
    let mut out = [(0.0, 0.0); L];
    for l in 0..L {
        let x = t[l] * b1[l];
        let s = c0 - b2[l];
        let p = s + x;
        out[l] = (p, finish(e[l] + x.abs() + s.abs() + p.abs(), c.len()));
    }
    out
}

pub(crate) fn clenshaw_bound_many(c: &[f64], t: &[f64], cancel: Cancel) -> Result<Vec<(f64, f64)>, Error> {
    let mut out = Vec::with_capacity(t.len());
    let mut work = 0;
    for block in t.chunks(LANES) {
        if ask(&mut work, c.len()) {
            poll(cancel)?;
        }
        let mut x = [0.0; LANES];
        x[..block.len()].copy_from_slice(block);
        out.extend_from_slice(&clenshaw_bound_block(c, &x)[..block.len()]);
    }
    Ok(out)
}
