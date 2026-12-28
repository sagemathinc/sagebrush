//! Owen's T function.

use crate::elem::*;
use crate::tables::*;

/// The largest c for which the rule is exact to 2e-18 (relative), by tools/gen_tables.py --nodes
const REACH: f64 = 1.5;
/// How far the integral has to go: to a, or to CUT/h, beyond which nothing is left that a double shows.
fn reach(h: f64, a: f64) -> f64 {
    if a * h > CUT { CUT / h } else { a }
}
/// T(h, a) for h >= 0, a > 0 and reach(h, a) <= REACH, from the definition: Gauss's rule for the even
/// integrand on [-c, c], c = reach(h, a)
fn direct(h: f64, a: f64) -> f64 {
    if h > 40.0 {
        return 0.0;
    }
    let cut = a * h > CUT;
    let c = reach(h, a);
    // (what each addition loses is added up apart: Algorithm 4.1 of Ogita, Rump, Oishi)
    let (mut sum, mut lost) = (0.0, 0.0);
    for (x, w, at_cut) in GAUSS {
        let v = c * x;
        let w = if cut {
            at_cut
        } else {
            let u = a * h * x;
            w * exp(-0.5 * u * u)
        };
        let (s, e) = two_sum(sum, w / (1.0 + v * v));
        sum = s;
        lost += e;
    }
    // h^2/2 exactly, as its rounding error would be multiplied by up to 745
    // (for h < 2^-485 the tail is not exact, but then it is nothing next to 1)
    let p = Dw::from_product(h, h);
    let (v, k) = exp_parts(-0.5 * p.hi, -0.5 * p.lo);
    scale(v * (sum + lost) * c, k)
}
/// Up to here Q(h) = 1/2 - (the integral from 0 to h) loses less than the way through T(h, 1)
const NEAR_ZERO: f64 = 0.8;
/// The normal distribution's integral from 0 to h, 0 <= h <= 0.8: DLMF 7.6.2 with z = h/sqrt 2
fn inner(h: f64) -> f64 {
    let z = h * h;
    let mut s = 1.0;
    for m in (1..=14).rev() {
        s = 1.0 + z / (2 * m + 1) as f64 * s;
    }
    INV_ROOT_TWO_PI * exp(-0.5 * z) * h * s
}
/// Q(h), the normal distribution's integral from h to infinity, h >= 0: 2 T(h, inf) where the cut
/// allows it, else from T(h, 1) = Q (1 - Q)/2
fn upper(h: f64) -> f64 {
    if h <= NEAR_ZERO {
        return 0.5 - inner(h);
    }
    if h * REACH >= CUT {
        return 2.0 * direct(h, INF);
    }
    let t = direct(h, 1.0);
    4.0 * t / (1.0 + (1.0 - 8.0 * t).sqrt())
}
/// Owen's T function: (1/2 pi) times the integral of e^(-h^2 (1+x^2)/2)/(1+x^2) over 0 <= x <= a.
pub fn owens_t(h: f64, a: f64) -> f64 {
    if h.is_nan() || a.is_nan() {
        return NAN;
    }
    if a == 0.0 {
        return 0.0;
    }
    let (h, b) = (h.abs(), a.abs());
    let t = if h == INF {
        0.0
    } else if reach(h, b) <= REACH {
        direct(h, b)
    } else if b == INF {
        0.5 * upper(h)
    } else {
        // T(h, a) = [Q(h) + Q(ah)]/2 - Q(h) Q(ah) - T(ah, 1/a), with P = 1/2 - Q for small h; a > REACH, h < CUT/REACH
        let k = h * b;
        let rest = direct(k, 1.0 / b);
        if h < 0.67 {
            let p = if k <= NEAR_ZERO { inner(k) } else { 0.5 - upper(k) };
            (0.25 - inner(h) * p) - rest
        } else {
            let (q, r) = (upper(h), upper(k));
            0.5 * q + ((0.5 * r - rest) - q * r)
        }
    };
    if a < 0.0 { -t } else { t }
}
