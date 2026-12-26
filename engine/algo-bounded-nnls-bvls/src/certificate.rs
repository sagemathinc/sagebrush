//! KKT violations and the duality bound, recomputed from the data, the returned x and the dual vector.

use crate::dw::Dw;
use crate::matrix::{blocks, depth, slack, Scaled};
use crate::num::{ldexp, length, norm_split, EPS};
use crate::{poll, Cancel, Error, Scope, Solution, State, Status};

/// Residual and dual vector agree in row i to ROW (|b_i| + sum_j |a_ij x_j|). Rounding x to doubles alone moves r_i by 2^-53 sum_j |a_ij x_j|,
/// whatever m and n are. Nothing else is allowed: neither another row nor the size of a column is in this test, and a row whose terms are
/// all 0 must have w_i = 0.
pub const ROW: f64 = 4.0 * EPS;
/// KKT violation of w at j, as a part of sum_i |a_ij w_i|: changing the entries of column j by this relative amount removes it.
/// Weights of rows and units of columns cancel in it. At most NEARBY in any answer called optimal ...
pub const NEARBY: f64 = 1.0 / (1u64 << 48) as f64;
/// ... and at most SIGNS for `Optimal`: the rounding of w, a sum of two doubles, and nothing else.
pub const SIGNS: f64 = 1.0 / (1u128 << 80) as f64;

/// v 2^k, not above the exact value: a result that may have been rounded into the subnormal range goes one step down.
fn scale_down(v: f64, k: i32) -> f64 {
    let s = ldexp(v, k);
    if s > 0.0 && s < 2.0 * f64::MIN_POSITIVE {
        f64::from_bits(s.to_bits() - 1)
    } else {
        s
    }
}

/// v 2^k; what underflows stays different from 0.
fn units(v: f64, k: i32) -> f64 {
    let s = ldexp(v, k);
    if s == 0.0 && v != 0.0 { v.signum() * 5e-324 } else { s }
}

/// KKT violation of a gradient g known to within e.
fn violation(st: State, g: f64, e: f64) -> f64 {
    match st {
        State::Fixed => 0.0,
        State::AtLower => (e - g).max(0.0),
        State::AtUpper => (g + e).max(0.0),
        State::Free => g.abs() + e,
    }
}

/// `dual`: the vector w of the certificate, in the units of b; None: the residual.
#[allow(clippy::too_many_arguments)]
pub fn certify(a: &Scaled, b: &[f64], eb: i32, x: Vec<f64>, l: &[f64], u: &[f64], bnorm: f64, dual: Option<Vec<Dw>>, cancel: Cancel) -> Result<Solution, Error> {
    let (m, n) = (a.m, a.n);
    // (a zero column contributes nothing, however large its x is in these units)
    let sx: Vec<f64> = (0..n).map(|j| if a.norm[j] > 0.0 { units(x[j], a.exp[j] - eb) } else { 0.0 }).collect();
    let at = a.point(b, &sx, &vec![0.0; n], cancel)?;
    // (what will be returned: digits below the smallest double of the caller's units are lost)
    let back = |v: f64| ldexp(ldexp(v, eb), -eb);
    let w: Vec<Dw> = dual.unwrap_or_else(|| at.r.clone()).iter().map(|w| Dw { hi: back(w.hi), lo: back(w.lo) }).collect();
    let wnorm = length(&w.iter().map(|w| w.hi).collect::<Vec<_>>());
    let backward = bnorm + sx.iter().zip(&a.norm).map(|(x, a)| x.abs() * a).sum::<f64>();
    let tol = 10.0 * m.max(n) as f64 * EPS;

    poll(cancel)?; // (each of these is several passes over the rows)
    // Residual and dual may differ by rounding in each row.
    let apart: Vec<f64> = at.r.iter().zip(&w).map(|(r, w)| r.minus(*w).abs()).collect();
    // (`lost`: what underflow may have taken from r_i, in rows that aren't empty; it matters beside small terms only)
    let most = 1.0 + sx.iter().map(|x| x.abs()).sum::<f64>();
    let lost = (n + 4) as f64 * 1e-320 * most;
    let part = |(d, t): (&f64, &f64)| {
        if *t > 0.0 {
            (if *t < 1e-280 * most { d + lost } else { *d }) / (ROW * t)
        } else if *d > 0.0 {
            f64::INFINITY
        } else {
            0.0
        }
    };
    let mut ratio_dual = apart.iter().zip(&at.t).map(part).fold(0.0f64, f64::max);
    poll(cancel)?;
    let mut change = 0.0f64; // the largest violation of A'w at j over its terms
    // A'r = A'y + A'd with y = w (or the residual if w = 0) in double-double, and the small rest d in doubles.
    // `e` bounds the error of r and of the second product, row by row.
    let y = if wnorm > 0.0 { &w } else { &at.r };
    let d: Vec<f64> = at.r.iter().zip(y).map(|(r, y)| r.minus(*y)).collect();
    let e: Vec<f64> = d.iter().zip(&at.t).map(|(d, t)| if *t > 0.0 { slack(n) * t + (m + 4) as f64 * EPS * d.abs() + n as f64 * 1e-320 } else { 0.0 }).collect();

    poll(cancel)?;
    let mut gradient = vec![0.0; n];
    let mut state = Vec::with_capacity(n);
    let (mut ratio, mut ratio_backward) = (0.0f64, 0.0f64);
    let mut within = Vec::new();
    // value = w'b - w'w/2 - sum_j max over the box of (A'w)_j t; error = allowance for rounding.
    let mut size = 0.0f64;
    let mut value = blocks(m, |at| {
        w[at.clone()].iter().zip(&b[at]).fold(Dw::default(), |s, (w, &bi)| {
            size += (w.hi * bi).abs() + 0.5 * w.hi * w.hi;
            s.add_prod(w.hi, bi).add_prod(w.lo, bi).add_prod(-0.5 * w.hi, w.hi).add_prod(-w.lo, w.hi)
        })
    });
    let mut error = size * slack(4 * depth(m));
    let mut size = 0.0;
    for j in 0..n {
        poll(cancel)?;
        let st = if l[j] == u[j] {
            State::Fixed
        } else if x[j] <= l[j] {
            State::AtLower
        } else if x[j] >= u[j] {
            State::AtUpper
        } else {
            State::Free
        };
        state.push(st);
        if a.norm[j] == 0.0 {
            continue;
        }
        let (q, own, terms) = a.col_dot_dd(j, y);
        let (rest, unsure) = a.col_small(j, &d, &e);
        let g = -q.add_f(rest).to_f64();
        gradient[j] = ldexp(g, a.exp[j] + eb);
        let bad = violation(st, g, own + unsure);
        if bad > 0.0 {
            ratio = ratio.max(bad / (tol * a.norm[j]) / bnorm);
            ratio_backward = ratio_backward.max(bad / (tol * a.norm[j]) / backward);
        }
        if wnorm > 0.0 && own > 0.0 {
            let bad = violation(st, -q.to_f64(), own);
            // The exact (A'w)_j lies in [low, high]; the maximum of a linear function is at an end of the box.
            let e = own + f64::MIN_POSITIVE;
            let (low, high) = (q.add_f(-e), q.add_f(e));
            if bad > 0.0 {
                // (at most 1 in exact arithmetic; below the normal range the allowance `own` may be larger than the terms)
                change = change.max(if bad < terms { bad / terms } else { 1.0 });
            }
            let reach = (8.0 * sx[j].abs().max(a.asked(j, &at.t))).min(ldexp(f64::MAX, a.exp[j] - eb)); // (finite in the caller's units)
            let mut relaxed = false;
            let mut end = |bound: f64, open: bool| {
                if bound.is_finite() {
                    bound
                } else {
                    relaxed |= open;
                    if bound > 0.0 {
                        reach
                    } else {
                        -reach
                    }
                }
            };
            let t = end(ldexp(l[j], a.exp[j] - eb), low.hi < 0.0);
            let s = end(ldexp(u[j], a.exp[j] - eb), high.hi > 0.0);
            // Only the end the coefficient points to can carry the maximum, up to the allowance e.
            let c = if high.hi <= 0.0 {
                t
            } else if low.hi >= 0.0 {
                s
            } else {
                error += e * t.abs().max(s.abs());
                0.0
            };
            value = value.add_prod(-q.hi, c).add_prod(-q.lo, c);
            error += e * c.abs();
            size += terms * c.abs();
            if relaxed {
                within.push((j, ldexp(reach, eb - a.exp[j])));
            }
        }
    }
    ratio_dual = ratio_dual.max(change / NEARBY);
    error += (size + value.hi.abs()) * slack(2 * n + 2 * depth(m)) + 1e-290; // (and for products that underflow)
    let mut bound = value.add_f(-error).to_f64();
    bound -= EPS * bound.abs();
    let mut scope = if within.is_empty() { Scope::Global } else { Scope::Within(within) };
    let (s, ew) = norm_split(&at.w);
    let gap = if bound > 0.0 {
        ldexp(0.5 * at.w.iter().fold(Dw::default(), |s, &v| s.add_prod(v, v)).to_f64() - bound, 2 * eb)
    } else {
        (bound, scope) = (0.0, Scope::Global);
        ldexp(0.5 * s * s, 2 * (ew + eb))
    };
    Ok(Solution {
        residual: at.w.iter().map(|&v| ldexp(v, eb)).collect(),
        residual_norm: ldexp(s, ew + eb),
        gradient,
        state,
        status: Status::Stalled,
        kkt_ratio: ratio,
        kkt_ratio_backward: ratio_backward,
        dual: w.iter().map(|v| ldexp(v.hi, eb)).collect(),
        dual_low: w.iter().map(|v| ldexp(v.lo, eb)).collect(),
        dual_ratio: ratio_dual,
        change,
        lower_bound: scale_down(bound, 2 * eb),
        bound_scope: scope,
        gap,
        unique_shown: false,
        uncertainty: vec![f64::INFINITY; n],
        iterations: 0,
        dropped: 0,
        diagonal_ratio: 1.0,
        normal_equations: false,
        x,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Matrix;
    const INF: f64 = f64::INFINITY;

    /// The heavy-row example: the wrong point (1, 0) passes the first test, and neither dual vector helps it.
    #[test]
    fn dual_ratio_refuses() {
        let a = Scaled::new(&Matrix::Dense { rows: 2, cols: 2, values: &[1e8, 0.0, 1e8, 1.0] }, None).unwrap();
        let b = [1e8, 1.0];
        let go = |x: [f64; 2], w: Option<Vec<Dw>>| certify(&a, &b, 0, x.to_vec(), &[0.0; 2], &[INF; 2], length(&b), w, None).unwrap();
        for w in [None, Some(vec![Dw::default(); 2]), Some(vec![Dw::default(), Dw::from_f64(1.0)])] {
            let s = go([1.0, 0.0], w);
            assert!(s.kkt_ratio < 1.0 && s.dual_ratio > 1.0);
        }
        assert!(go([0.0, 1.0], None).dual_ratio == 0.0);
        let ask = |stop: usize| {
            let count = std::cell::Cell::new(0);
            let f = || count.replace(count.get() + 1) >= stop;
            certify(&a, &b, 0, vec![0.0; 2], &[0.0; 2], &[INF; 2], length(&b), None, Some(&f)).err()
        };
        // (three times over the rows, once for each column)
        assert_eq!([ask(0), ask(2), ask(4), ask(5)], [Some(Error::Cancelled), Some(Error::Cancelled), Some(Error::Cancelled), None]);
    }
}
