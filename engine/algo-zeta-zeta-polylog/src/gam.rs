//! log Gamma and Gamma on Re z >= 0 in double-double, taken from the pack spf.gamma-complex
//! (src/core.rs there): Stirling's series after a paired recurrence to |z| >= 14, and the
//! series about 2 near 1 and 2. Only real arguments are used here.

use crate::dd::{Dd, Num, Scaled};
use crate::elem::horner;
use crate::tables::*;

/// Stirling's series is used from this modulus on; below it the recurrence climbs there first.
const CLIMB: f64 = 14.0;

/// The number of terms that leave less than 2^-107 at modulus r >= 14 (SPEC.md, Remainders).
fn terms(r: f64) -> usize {
    RADIUS.iter().position(|&b| r >= b).map_or(RADIUS.len(), |i| i + 1)
}

/// (w - 1/2) log w - w + log(2 pi)/2 + ..., |w| >= 14.
fn stirling<T: Num>(w: T) -> T {
    let u = w.inv();
    let k = terms(w.abs());
    let tail = horner(&STIRLING[..k], u.mul(u), 6).mul(u);
    w.add_r(Dd::new(-0.5)).mul(w.ln()).sub(w).add_r(HALF_LN_2PI).add(tail)
}

/// The least even n >= 0 with |z + n| >= 14, at most 14 because Re z >= 0.
fn steps<T: Num>(z: T) -> usize {
    if z.size() > 4 {
        return 0;
    }
    let (x, y) = (z.re().hi, z.im().hi);
    let mut n = 0;
    while n < 14 && (x + n as f64) * (x + n as f64) + y * y < CLIMB * CLIMB {
        n += 2;
    }
    n
}

/// z (z + n - 1) = t; then (z + k)(z + n - 1 - k) = t + k (n - 1 - k), which halves the products.
fn paired<T: Num>(z: T, n: usize) -> T {
    z.mul(z.add_r(Dd::new((n - 1) as f64)))
}

/// w = z + n with |w| >= 14, the product z (z+1) ... (z+n-1), and how often its argument
/// passed pi. Each pair of factors adds between 0 and pi, so a passage shows as a change of
/// sign of the imaginary part from >= 0 to < 0.
fn climb<T: Num>(z: T) -> (T, Option<(T, f64)>) {
    let n = steps(z);
    if n == 0 {
        return (z, None);
    }
    let t = paired(z, n);
    let (mut p, mut turns) = (t, 0.0);
    for k in 1..n / 2 {
        let q = p.mul(t.add_r(Dd::new((k * (n - 1 - k)) as f64)));
        if p.im().hi >= 0.0 && q.im().hi < 0.0 {
            turns += 1.0;
        }
        p = q;
    }
    (z.add_r(Dd::new(n as f64)), Some((p, turns)))
}

/// log Gamma(2 + w), |w| <= 1/4, relatively accurate (DLMF 5.7.3 and 5.5.1).
fn lgamma_2p<T: Num>(w: T) -> T {
    horner(&LG2, w, 18).mul(w).add_r(ONE_M_EULER).mul(w)
}

/// log Gamma(z), Re z >= 0, Im z >= 0, z != 0, |z| < 2^400.
pub(crate) fn lgamma_pos<T: Num>(z: T) -> T {
    let near = |c: f64| {
        let w = z.add_r(Dd::new(-c));
        (w.abs() <= 0.25).then_some(w)
    };
    if let Some(w) = near(2.0) {
        return lgamma_2p(w);
    }
    if let Some(w) = near(1.0) {
        return lgamma_2p(w).sub(w.ln1p());
    }
    if let Some(w) = near(0.0) {
        return lgamma_2p(w).sub(w.ln1p()).sub(w.ln());
    }
    let (w, p) = climb(z);
    let s = stirling(w);
    match p {
        None => s,
        Some((p, turns)) => s.sub(p.ln().turn(turns)),
    }
}

/// Gamma(z), Re z >= 0, z != 0, |z| < 2^400.
pub(crate) fn gamma_pos<T: Num>(z: T) -> Scaled<T> {
    let (w, p) = climb(z);
    let g = stirling(w).exp();
    match p {
        None => g,
        Some((p, _)) => g.mul(Scaled::new(p).inv()),
    }
}
