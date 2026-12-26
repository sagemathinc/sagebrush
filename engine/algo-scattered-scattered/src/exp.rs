//! Floating-point expansions (Shewchuk 1997, section 2): a number is the exact sum of a few doubles, nonoverlapping, in increasing
//! order of magnitude. Exact as long as nothing overflows or underflows, which the callers guarantee (`space::Space`; PROVENANCE.md,
//! "Double-word arithmetic"). The error-free sums and products are those of `dd.rs`.

use crate::dd::{fast_two_sum, two_product, two_sum, Dw};

/// a - b as an expansion of at most two components.
#[inline]
pub fn diff(a: f64, b: f64, h: &mut [f64]) -> usize {
    let (x, y) = two_sum(a, -b);
    let mut n = 0;
    if y != 0.0 {
        h[n] = y;
        n += 1;
    }
    if x != 0.0 {
        h[n] = x;
        n += 1;
    }
    n
}

/// a - b, exactly.
#[inline]
pub fn apart(a: f64, b: f64) -> Dw {
    Dw::from_sum(a, -b)
}

/// h = e + s f, s = 1 or -1 (Shewchuk's FAST-EXPANSION-SUM with zero elimination). h needs e.len() + f.len() places.
pub fn sum(e: &[f64], f: &[f64], s: f64, h: &mut [f64]) -> usize {
    let (mut i, mut j, mut n) = (0, 0, 0);
    // the components of both in increasing magnitude
    let mut next = || -> Option<f64> {
        match (e.get(i), f.get(j)) {
            (Some(&a), Some(&b)) => {
                if a.abs() < b.abs() {
                    i += 1;
                    Some(a)
                } else {
                    j += 1;
                    Some(s * b)
                }
            }
            (Some(&a), None) => {
                i += 1;
                Some(a)
            }
            (None, Some(&b)) => {
                j += 1;
                Some(s * b)
            }
            (None, None) => None,
        }
    };
    let Some(mut q) = next() else { return 0 };
    while let Some(g) = next() {
        let (x, y) = two_sum(q, g);
        if y != 0.0 {
            h[n] = y;
            n += 1;
        }
        q = x;
    }
    if q != 0.0 {
        h[n] = q;
        n += 1;
    }
    n
}

/// h = b e (SCALE-EXPANSION with zero elimination). h needs 2 e.len() places.
fn scale(e: &[f64], b: f64, h: &mut [f64]) -> usize {
    let mut n = 0;
    let Some((&e0, rest)) = e.split_first() else { return 0 };
    let (mut q, y) = two_product(e0, b);
    if y != 0.0 {
        h[n] = y;
        n += 1;
    }
    for &ei in rest {
        let (t1, t0) = two_product(ei, b);
        let (s, y) = two_sum(q, t0);
        if y != 0.0 {
            h[n] = y;
            n += 1;
        }
        let (x, y) = fast_two_sum(t1, s);
        if y != 0.0 {
            h[n] = y;
            n += 1;
        }
        q = x;
    }
    if q != 0.0 {
        h[n] = q;
        n += 1;
    }
    n
}

/// h = e f. h needs 2 e.len() f.len() places, tmp 2 e.len() f.len() + 2 max(e.len(), f.len()).
pub fn mul(e: &[f64], f: &[f64], h: &mut [f64], tmp: &mut [f64]) -> usize {
    let (e, f) = if e.len() < f.len() { (f, e) } else { (e, f) };
    let Some((&f0, rest)) = f.split_first() else { return 0 };
    let mut n = scale(e, f0, h);
    let (part, acc) = tmp.split_at_mut(2 * e.len());
    for &b in rest {
        let k = scale(e, b, part);
        let m = sum(&h[..n], &part[..k], 1.0, acc);
        h[..m].copy_from_slice(&acc[..m]);
        n = m;
    }
    n
}

/// The value rounded to a double, with a relative error below 2^-51; its sign is exact.
pub fn estimate(e: &[f64]) -> f64 {
    let mut q = 0.0;
    for &x in e {
        q += x;
    }
    match e.last() {
        Some(&t) if (t > 0.0) == (q > 0.0) && q != 0.0 => q,
        Some(&t) => t,
        None => 0.0,
    }
}
