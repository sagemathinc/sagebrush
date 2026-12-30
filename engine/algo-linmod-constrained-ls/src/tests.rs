//! Fixed numbers for what the public interface shows only as "small": the four ratios, the excess and what is allowed
//! of it, the test of a certificate. "50 digits": check/values.py, from the definitions in SPEC.md. The rest is by hand.
use crate::certify::{certificate, faint, ratios, Ground, Judged};
use crate::la::{ilogb, ldexp, norm, qr_pivoted, utsolve, M};
use crate::prep::{prepare, shift, Scaled};
use crate::primal::{attempt, equalities, exact, factor, At, Found, Made, Mult};
use crate::{Options, Problem, Ratios};

const INF: f64 = f64::INFINITY;

fn near(got: f64, want: f64, rel: f64) {
    assert!((got - want).abs() <= rel * want.abs(), "{got:e}, expected {want:e}");
}

/// x and multipliers of the problem as given, in the units of the scaled one.
fn scaled(q: &Problem, x: &[f64], y: [&[f64]; 4]) -> (Scaled, Vec<f64>, Mult) {
    let s = prepare(q, &|| false).unwrap();
    let z = x.iter().zip(&s.dj).map(|(x, d)| ldexp(*x, -d - s.bs)).collect();
    let down = |y: &[f64], e: &dyn Fn(usize) -> i32| y.iter().enumerate().map(|(i, y)| ldexp(*y, -e(i))).collect::<Vec<_>>();
    let m = Mult { m: down(y[0], &|i| s.er[i] + s.bs), v: down(y[1], &|i| s.gr[i] + s.bs), lower: down(y[2], &|j| s.bs - s.dj[j]), upper: down(y[3], &|j| s.bs - s.dj[j]) };
    (s, z, m)
}

#[test]
fn the_four_ratios_at_a_point_that_is_no_minimum() {
    let q = Problem { p: 2, a: &[3.0, 0.0, 4.0, 2.0, 0.0, 1.0], b: &[1.0, 2.0, 5.0], w: &[1.0, 4.0, 9.0], e: &[1.0, 2.0], f: &[3.0], g: &[2.0, -1.0], h: &[1.0], l: &[0.25, -INF], u: &[INF, 1.5] };
    let at = |v: f64| -> Ratios {
        let (s, z, y) = scaled(&q, &[0.5, 1.0], [&[2.0], &[v], &[0.5, 0.0], &[0.0, 0.75]]);
        ratios(&s, &z, &y, None, &|| false).unwrap().ratios
    };
    let r = at(3.0);
    // 50 digits
    near(r.stationarity, 0.26034360094538815, 1e-12);
    near(r.violation, 0.99980001975198036, 1e-12);
    near(r.complementarity, 0.019629313829919361, 1e-12);
    assert_eq!(r.negativity, 0.0);
    near(at(-3.0).negativity, 0.059375214133811583, 1e-12);
}

#[test]
fn what_the_ratios_are_measured_by() {
    // beta = max(|b|, |A x - b|, 1e-4 |y|), each the largest once: residual 1 at |y| = 2^(1/2) 1e6; 10 at b = 1; 1/10 at b = 3
    for (a, b, x, want) in [(&[1.0, 1.0][..], 1.0, &[1e6, -1e6][..], 1e-2 / 2f64.sqrt()), (&[1.0], 1.0, &[11.0], 1.0), (&[1.0], 3.0, &[2.9], 0.1 / 3.0)] {
        let zero = vec![0.0; a.len()];
        let (s, z, y) = scaled(&Problem { p: a.len(), a, b: &[b], ..Default::default() }, x, [&[], &[], &zero, &zero]);
        near(ratios(&s, &z, &y, None, &|| false).unwrap().ratios.stationarity, want, 1e-13);
    }
}

#[test]
fn a_bound_is_a_row_of_length_one_over_c() {
    // c = |(3, 4)| = 5, |b| = 10, |A x - b| = |(3, -6)| < 10, x = 1, slack 1. Multiplier -1: (1/5) / 10; multiplier 1e6: 1e6 over
    // 10 x 5 + 1e6 (1e-4 + 1e-8)
    for upper in [false, true] {
        let (x, l, u) = if upper { (-1.0, -INF, 0.0) } else { (1.0, 0.0, INF) };
        let q = Problem { p: 1, a: &[3.0, 4.0], b: &[0.0, 10.0 * x], l: &[l], u: &[u], ..Default::default() };
        let at = |v: f64| {
            let y: [&[f64]; 4] = if upper { [&[], &[], &[0.0], &[v]] } else { [&[], &[], &[v], &[0.0]] };
            let (s, z, y) = scaled(&q, &[x], y);
            ratios(&s, &z, &y, None, &|| false).unwrap().ratios
        };
        near(at(-1.0).negativity, 0.02, 1e-13);
        near(at(1e6).complementarity, 1e6 / (50.0 + 1e6 * (1e-4 + 1e-8)), 1e-13);
    }
}

#[test]
fn the_terms_that_allow_for_rounding() {
    // A = I, b = 0, x = (1, 3/2, 1e6), the row (1, -1, 0) with side 0, broken by 1/2: own = 1e-4 (1 + 3/2) + 1e-8 2^(1/2) |x|
    let eye = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];
    let (row, x, zero) = ([1.0, -1.0, 0.0], [1.0, 1.5, 1e6], [0.0; 3]);
    let q = Problem { p: 3, a: &eye, b: &zero, ..Default::default() };
    let len = (3.25f64 + 1e12).sqrt();
    let own = 2.5e-4 + 1e-8 * 2f64.sqrt() * len;
    let of = |q: &Problem, y: [&[f64]; 4]| {
        let (s, z, y) = scaled(q, &x, y);
        ratios(&s, &z, &y, None, &|| false).unwrap().ratios
    };
    near(of(&Problem { e: &row, f: &[0.0], ..q }, [&[0.0], &[], &zero, &zero]).violation, 0.5 / own, 1e-12);
    // multipliers of size 1e14 on a row and its opposite cancel in the gradient; beta = |x|
    let v = [1e14, 1e14];
    let r = of(&Problem { g: &[row, [-1.0, 1.0, 0.0]].concat(), h: &[0.0; 2], ..q }, [&[], &v, &zero, &zero]);
    near(r.violation, 0.5 / own, 1e-12);
    near(r.complementarity, 0.5e14 / (len * len + 1e14 * own), 1e-12);
    near(r.stationarity, (1e6 / len).max(1.5 / (len + 1e-5 * 2e14)), 1e-12);
    let r = of(&Problem { g: &[[0.0, 0.0, 1.0], [0.0, 0.0, -1.0]].concat(), h: &[0.0; 2], ..q }, [&[], &v, &zero, &zero]);
    near(r.stationarity, (1.5 / len).max(1e6 / (len + 1e-5 * 2e14)), 1e-12);
}

/// The judgement at x with the working set `at`, the rows of G in `rows` and all rows of E.
fn judged(q: &Problem, x: &[f64], y: [&[f64]; 4], at: &[At], rows: &[usize]) -> (Judged, Scaled) {
    let (s, z, y) = scaled(q, x, y);
    let indep: Vec<usize> = (0..q.f.len()).collect();
    let Made::Ok(w) = factor(&s, &s, &indep, at.to_vec(), rows.to_vec(), &|| false).unwrap() else { panic!() };
    (ratios(&s, &z, &y, Some((&w, &indep)), &|| false).unwrap(), s)
}

#[test]
fn the_excess_and_what_is_allowed_of_it() {
    let u = f64::EPSILON;
    // no constraints: e = |A(x - x')| = |r| = 5, and R = 8 u |b|
    let q = Problem { p: 2, a: &[1.0, 0.0, 0.0, 1.0], b: &[3.0, 4.0], ..Default::default() };
    let e = judged(&q, &[0.0, 0.0], [&[], &[], &[0.0; 2], &[0.0; 2]], &[At::Free; 2], &[]).0.excess;
    near(e, 5.0 / (5e-3 + 8.0 * u * 5.0), 1e-14);
    // x >= 1 at x = 3/2: multiplier 3/2, slack 1/2, e^2 = 2 (3/2) (1/2); weight 4 doubles e and |r|
    for (w, k) in [(1.0, 1.0), (4.0, 2.0)] {
        let q = Problem { p: 1, a: &[1.0], b: &[0.0], w: &[w], l: &[1.0], ..Default::default() };
        let (j, s) = judged(&q, &[1.5], [&[], &[], &[0.0], &[0.0]], &[At::Lower], &[]);
        near(j.excess, 1.5f64.sqrt() * k / (1.5e-3 * k), 1e-12);
        let m = ldexp(j.better.unwrap().lower[0], s.bs - s.dj[0]);
        near(m, 1.5 * w, 1e-15);
    }
    // and turned round: x <= -1 at x = -3/2
    let q = Problem { p: 1, a: &[1.0], b: &[0.0], u: &[-1.0], ..Default::default() };
    let (j, s) = judged(&q, &[-1.5], [&[], &[], &[0.0], &[0.0]], &[At::Upper], &[]);
    near(j.excess, 1.5f64.sqrt() / 1.5e-3, 1e-12);
    near(ldexp(j.better.unwrap().upper[0], s.bs - s.dj[0]), 1.5, 1e-15);
    // the same as a row 2 x >= 2, multiplier 3/4, and as an equality off by 1/2: R counts multiplier x (terms + side), and
    // is cut at 1e-5 (|b| + H), H = |h| / rho = 1 for the equality and 0 for a row that isn't met
    let q = Problem { p: 1, a: &[1.0], b: &[0.0], g: &[2.0], h: &[2.0], ..Default::default() };
    near(judged(&q, &[1.5], [&[], &[0.0], &[0.0], &[0.0]], &[At::Free], &[0]).0.excess, 1.5f64.sqrt() / 1.5e-3, 1e-12);
    let q = Problem { p: 1, a: &[1.0], b: &[0.0], e: &[2.0], f: &[2.0], ..Default::default() };
    near(judged(&q, &[1.5], [&[0.0], &[], &[0.0], &[0.0]], &[At::Free], &[]).0.excess, 1.5f64.sqrt() / (1.5e-3 + 8.0 * u * 1.5 + (16.0 * u * 0.75 * 5.0).sqrt()), 1e-12);
    // the row met up to 2^-40: H = 1 counts, though b = 0
    let q = Problem { p: 1, a: &[1.0], b: &[0.0], g: &[2.0], h: &[2.0], ..Default::default() };
    let x = 1.0 + 2f64.powi(-40);
    let round = 8.0 * u * x + (16.0 * u * (x / 2.0) * (2.0 * x + 2.0)).sqrt();
    near(judged(&q, &[x], [&[], &[0.0], &[0.0], &[0.0]], &[At::Free], &[0]).0.excess, (2.0 * x * (x - 1.0)).sqrt() / (1e-3 * x + round), 1e-9);
    // terms of size 1e12 that cancel: R is cut at 1e-5 |b|
    let d = 2f64.powi(-7);
    let q = Problem { p: 2, a: &[1.0, 1.0], b: &[1.0], ..Default::default() };
    near(judged(&q, &[1e12, -1e12 + 1.0 + d], [&[], &[], &[0.0; 2], &[0.0; 2]], &[At::Free; 2], &[]).0.excess, d / (1e-3 * d + 1e-5), 1e-12);
}

#[test]
fn the_excess_along_a_direction_that_a_nearly_loses() {
    // columns (1, 1, 1) and (1, 1 + d, 1 - d): the fit of b is 3 - s (0, 1, -1) with s = 1/2, at x2 = -s / d. At s = 1/2 - 2^-11
    // e = 2^-11 2^(1/2); the terms of A x are so large that what is allowed for rounding is cut at 1e-5 |b|
    let (d, s) = (2f64.powi(-42), 0.5 - 2f64.powi(-11));
    let q = Problem { p: 2, a: &[1.0, 1.0, 1.0, 1.0 + d, 1.0, 1.0 - d], b: &[4.0, 2.0, 3.0], ..Default::default() };
    let e = judged(&q, &[3.0 + s / d, -s / d], [&[], &[], &[0.0; 2], &[0.0; 2]], &[At::Free; 2], &[]).0.excess;
    let t2 = 2f64.powi(-21);
    near(e, t2.sqrt() / (1e-3 * (1.5 + t2).sqrt() + 1e-5 * 29f64.sqrt()), 1e-9);
    // 50 digits: with decimals the factor of A has mostly rounding in its second pivot, so A itself must be asked
    let d = 2f64.powi(-45);
    let q = Problem { a: &[0.1, 0.1, 0.3, 0.3 * (1.0 + d), 0.7, 0.7 * (1.0 - d)], ..q };
    let e = judged(&q, &[-68300943694647.98, 68300943694654.55], [&[], &[], &[0.0; 2], &[0.0; 2]], &[At::Free; 2], &[]).0.excess;
    near(e, 0.83593318338057849, 1e-9);
    let q = Problem { a: &[1.0, 1.0, 1.0, 1.0 + 2f64.powi(-42), 1.0, 1.0 - 2f64.powi(-42)], ..q };
    // far from it the bound is at least the slope along that direction
    let e = judged(&q, &[3.0, 0.0], [&[], &[], &[0.0; 2], &[0.0; 2]], &[At::Free; 2], &[]).0.excess;
    near(e, 0.5f64.sqrt() / (1e-3 * 2f64.sqrt() + 8.0 * f64::EPSILON * 110f64.sqrt()), 1e-9);
}

#[test]
fn a_multiplier_with_the_wrong_sign_lets_its_constraint_go() {
    // x1 >= 0 held at 0 where the minimum is at (3, 4): e = 3; the row x2 >= 4 stays with multiplier 1/2
    let q = Problem { p: 2, a: &[1.0, 0.0, 0.0, 1.0], b: &[3.0, 3.5], g: &[0.0, 1.0], h: &[4.0], l: &[0.0, -INF], ..Default::default() };
    let (j, s) = judged(&q, &[0.0, 4.0], [&[], &[0.0], &[0.0; 2], &[0.0; 2]], &[At::Lower, At::Free], &[0]);
    let y = j.better.unwrap();
    assert_eq!(y.lower, [0.0; 2]);
    near(ldexp(y.v[0], s.gr[0] + s.bs), 0.5, 1e-14);
    assert!(j.set.is_some());
    // allowed: 1e-3 |r|, and R with |A| |x| + |b| = (3, 7.5) and multiplier x (terms + side) = (1/2) 8
    let round = 8.0 * f64::EPSILON * 65.25f64.sqrt() + (16.0 * f64::EPSILON * 4.0).sqrt();
    near(j.excess, 3.0 / (1e-3 * 9.25f64.sqrt() + round), 1e-12);
}

#[test]
fn a_small_multiplier_keeps_its_constraint() {
    // x >= (1, 1/1000) with b = 0: multipliers 1 and 1/1000
    let q = Problem { p: 2, a: &[1.0, 0.0, 0.0, 1.0], b: &[0.0; 2], l: &[1.0, 1e-3], ..Default::default() };
    let (j, s) = judged(&q, &[1.0, 1e-3], [&[], &[], &[0.0; 2], &[0.0; 2]], &[At::Lower; 2], &[]);
    let y = j.better.unwrap();
    assert!(j.set.is_none() && j.excess < 1e-9);
    near(ldexp(y.lower[1], s.bs - s.dj[1]), 1e-3, 1e-14);
}

#[test]
fn a_fixed_variable_has_a_multiplier_of_either_sign() {
    // x1 = 2 fitted to b: lower - upper = 2 - b
    for (b, lower, upper) in [(5.0, 0.0, 3.0), (-1.0, 3.0, 0.0)] {
        let q = Problem { p: 1, a: &[1.0], b: &[b], l: &[2.0], u: &[2.0], ..Default::default() };
        let (j, s) = judged(&q, &[2.0], [&[], &[], &[0.0], &[0.0]], &[At::Fixed], &[]);
        let y = j.better.unwrap();
        assert_eq!([y.lower[0], y.upper[0]].map(|t| ldexp(t, s.bs - s.dj[0])), [lower, upper]);
    }
    // the start with x1 + x2 = 5 is x2 = 3
    let q = Problem { p: 2, a: &[1.0, 0.0, 0.0, 1.0], b: &[1.0; 2], e: &[1.0, 1.0], f: &[5.0], ..Default::default() };
    let (s, z, _) = scaled(&q, &[2.0, 0.0], [&[], &[], &[], &[]]);
    let null = equalities(&s, vec![1], z, &|| false).unwrap();
    near(ldexp(null.z0[1], s.dj[1] + s.bs), 3.0, 1e-15);
}

#[test]
fn the_unit_of_a_column_of_zeros() {
    // columns (3, 4) and 0. Rows (10, 6) and (5, -4): 6 / (10 / 5) and 4 / (5 / 5); a row (0, 40) counts only alone; without rows 1
    let q = Problem { p: 2, a: &[3.0, 0.0, 4.0, 0.0], b: &[1.0; 2], ..Default::default() };
    // (6 / 2 and 5 / 2 have one exponent)
    for (g, want) in [(&[10.0, 6.0, 5.0, -4.0, 0.0, 40.0][..], 4.0), (&[10.0, 6.0, 10.0, 5.0], 3.0), (&[10.0, 5.0, 10.0, 6.0], 3.0), (&[0.0, 40.0, 0.0, -3.0], 40.0), (&[], 1.0)] {
        let h = vec![0.0; g.len() / 2];
        for q in [Problem { g, h: &h, ..q }, Problem { e: g, f: &h, ..q }] {
            let s = prepare(&q, &|| false).unwrap();
            near(ldexp(s.cn[0], -s.dj[0]), 5.0, 1e-15);
            near(ldexp(s.cn[1], -s.dj[1]), want, 1e-15);
        }
    }
    // and of 20 ones: 20^(1/2), more than twice the largest entry
    let s = prepare(&Problem { p: 1, a: &[1.0; 20], b: &[1.0; 20], ..Default::default() }, &|| false).unwrap();
    near(ldexp(s.cn[0], -s.dj[0]), 20f64.sqrt(), 1e-15);
}

#[test]
fn the_test_of_a_certificate() {
    // x >= 1 and -(1 + d) x >= 0, multipliers 1 and 1: r = -d, terms 2 + d, gap 1; c = |(3, 4)| = 5
    let at = |d: f64, side: f64| {
        let q = Problem { p: 1, a: &[3.0, 4.0], b: &[100.0, 1.0], g: &[1.0, -1.0 - d], h: &[1.0, side], ..Default::default() };
        let (s, _, y) = scaled(&q, &[0.0], [&[], &[1.0, 1.0], &[0.0], &[0.0]]);
        certificate(&s, &y, &Ground::Exact(vec![0.0])).map(|c| c.unwrap())
    };
    let d = 2f64.powi(-45);
    let c = at(d, 0.0).unwrap();
    near(c.gap / c.multipliers.v[0], 1.0, 1e-15);
    // 50 digits; stated a little smaller, never larger
    assert!(c.radius < 175921860444160.0 * (c.gap / c.multipliers.v[0]) && c.radius > 175921860444160.0 * (1.0 - 1e-11), "{}", c.radius);
    // the same with side 1e300: the radius 1.8e314 is no double, but infinite would claim a proof for every x
    let q = Problem { p: 1, a: &[3.0, 4.0], b: &[1e300, 1.0], g: &[1.0, -1.0 - d], h: &[1e300, 0.0], ..Default::default() };
    let big = 2f64.powi(990);
    let (s, _, y) = scaled(&q, &[0.0], [&[], &[big, big], &[0.0], &[0.0]]);
    assert_eq!(certificate(&s, &y, &Ground::Exact(vec![0.0])).unwrap().unwrap().radius, f64::MAX);
    // |r| / terms up to 1e-13: d up to 2e-13
    assert!(at(1.9e-13, 0.0).is_some() && at(2.1e-13, 0.0).is_none());
    // the gap over the sum of the sizes S: above 1e-9, and above 1e6 |r| / terms
    let e = 2f64.powi(-30);
    assert!(at(2f64.powi(-52), 4.0 * e - 1.0).is_some() && at(2f64.powi(-52), 1.9 * e - 1.0).is_none());
    // d = 2^-46: 1e6 d / 2 = 7.1e-9 of S = 2 - gap
    let d = 2f64.powi(-46);
    assert!(at(d, 1.45e-8 - 1.0).is_some() && at(d, 1.4e-8 - 1.0).is_none());
    // the first also where the combination vanishes: the sides are rounded all the same
    assert!(at(0.0, 2.1e-9 - 1.0).is_some_and(|c| c.radius == INF) && at(0.0, 1.9e-9 - 1.0).is_none());
    // 1 + 2^-60 + 2^-120 - 1 - 2^-60 comes out as 0, but isn't: no infinite radius
    let q = Problem { p: 1, a: &[1.0], b: &[1.0], g: &[1.0, 2f64.powi(-60), 2f64.powi(-120), -1.0, -2f64.powi(-60)], h: &[1.0, 0.0, 0.0, 0.0, 0.0], ..Default::default() };
    let (s, _, y) = scaled(&q, &[0.0], [&[], &[1.0; 5], &[0.0], &[0.0]]);
    let c = certificate(&s, &y, &Ground::Exact(vec![0.0])).unwrap().unwrap();
    assert!(c.radius > 1e27 && c.radius < 2f64.powi(120));
    // and a negative multiplier never
    let q = Problem { p: 1, a: &[1.0], b: &[1.0], g: &[1.0, 1.0], h: &[2.0, 1.0], ..Default::default() };
    let (s, _, y) = scaled(&q, &[0.0], [&[], &[1.0, -1.0], &[0.0], &[0.0]]);
    assert!(certificate(&s, &y, &Ground::Exact(vec![0.0])).is_none());
}

#[test]
fn a_certificate_is_measured_by_the_point_where_it_was_met() {
    // the same rows, sides 1 and 0: gap 1, S = 1, terms (2 + d) |x|: above 1e-9 S + 1e-13 terms, and above 1e6 |r| / terms of S + terms
    let at = |d: f64, x: f64| {
        let q = Problem { p: 1, a: &[3.0, 4.0], b: &[100.0, 1.0], g: &[1.0, -1.0 - d], h: &[1.0, 0.0], ..Default::default() };
        let (s, z, y) = scaled(&q, &[x], [&[], &[1.0, 1.0], &[0.0], &[0.0]]);
        certificate(&s, &y, &Ground::Exact(z)).is_some()
    };
    assert!(at(0.0, 4.9e12) && !at(0.0, 5.1e12) && at(0.0, -4.9e12) && !at(0.0, -5.1e12));
    // |r| / terms = 2^-44: S + terms = 1 + 2 |x| may be 2^44 / 1e6 = 1.759e7
    let d = 2f64.powi(-43);
    assert!(at(d, 8.7e6) && !at(d, 8.9e6));
    // a contradiction within a row or a variable: x >= 1 and x <= 1 - 2^-53, however close; but nothing that doesn't vanish
    for (u, some) in [(1.0 - 2f64.powi(-53), true), (1.0, false)] {
        let q = Problem { p: 1, a: &[1.0], b: &[1.0], l: &[1.0], u: &[u], ..Default::default() };
        let (s, _, y) = scaled(&q, &[0.0], [&[], &[], &[1.0], &[1.0]]);
        assert_eq!(certificate(&s, &y, &Ground::Alone).is_some(), some);
        assert!(certificate(&s, &y, &Ground::Exact(vec![1.0])).is_none());
        let (s, _, y) = scaled(&q, &[0.0], [&[], &[], &[1.0], &[0.5]]);
        assert!(certificate(&s, &y, &Ground::Alone).is_none());
    }
}

/// x >= side and -(1 + 2^-43) x >= 0 with multipliers 1 and 1 (|r| / terms = k = 2^-44, terms 2, c = 5) beside the data in `q`.
fn far(q: &Problem, side: f64) -> bool {
    let (g, h) = ([&[1.0, -1.0 - 2f64.powi(-43)], q.g].concat(), [&[side, 0.0], q.h].concat());
    let q = Problem { p: 1, a: &[3.0, 4.0], g: &g, h: &h, ..*q };
    let (s, _, y) = scaled(&q, &[0.0], [&vec![0.0; q.f.len()], &[&[1.0, 1.0][..], &vec![0.0; h.len() - 2]].concat(), &[0.0], &[0.0]]);
    assert!(certificate(&s, &y, &Ground::Exact(vec![0.0])).is_some());
    certificate(&s, &y, &Ground::Far(vec![0.0])).is_some()
}

#[test]
fn a_certificate_that_is_not_exact_needs_a_distance() {
    // by hand: 1 >= 1e7 k (1 + (|b| + H) 2 / 5 + 2), H = 5 at least, so |b| + H <= 4.398039e6
    let q = Problem { b: &[0.0, 1.0], ..Default::default() };
    for (t, some) in [(4.39e6, true), (4.41e6, false)] {
        assert_eq!(far(&Problem { b: &[0.0, t], ..q }, 1.0), some);
        // the sides that x must reach: H = 5 x, with every kind of constraint
        let x = t / 5.0;
        assert_eq!(far(&Problem { e: &[2.0], f: &[-2.0 * x], ..q }, 1.0), some);
        assert_eq!(far(&Problem { g: &[-2.0], h: &[2.0 * x], ..q }, 1.0), some);
        assert_eq!(far(&Problem { l: &[x], ..q }, 1.0), some);
        assert_eq!(far(&Problem { u: &[-x], ..q }, 1.0), some);
        // and those that ask for nothing
        assert!(far(&Problem { g: &[2.0], h: &[-2.0 * x], l: &[-x], u: &[x], ..q }, 1.0));
    }
    // sides of 1e-6 and b = 0: x = 1 in the caller's units counts. t >= 1e7 k (t + 2 t + 2) from t = 1.1368703e-6 on
    assert!(far(&Problem { b: &[0.0; 2], ..q }, 1.138e-6) && !far(&Problem { b: &[0.0; 2], ..q }, 1.136e-6));
}

#[test]
fn a_combination_that_can_vanish_and_one_that_cannot() {
    let of = |g: &[f64], v: &[f64], l: f64, low: f64, most: f64| {
        let q = Problem { p: 2, a: &[1.0, 0.0, 0.0, 1.0], b: &[1.0; 2], g, h: &vec![0.0; v.len()], l: &[l, -INF], ..Default::default() };
        let (s, _, y) = scaled(&q, &[0.0; 2], [&[], v, &[low, 0.0], &[0.0; 2]]);
        exact(&s, &y, most, &|| false).unwrap()
    };
    // (1, -1) and -(0.3, -0.3): dependent; with the next double after 0.3 not
    assert!(of(&[1.0, -1.0, -0.3, 0.3], &[0.3, 1.0], -INF, 0.0, 0.1));
    assert!(!of(&[1.0, -1.0, -0.3, 0.30000000000000004], &[0.3, 1.0], -INF, 0.0, 0.1));
    // a bound takes up what is left in its variable: (-0.3, 1), (0.1, -1) and x1 >= 0 with multiplier 0.2
    assert!(of(&[-0.3, 1.0, 0.1, -1.0], &[1.0, 1.0], 0.0, 0.2, 0.1));
    // multipliers 1 and 1 + 1/8: the larger one must shrink by 1/9
    assert!(of(&[1.0, -1.0, -1.0, 1.0], &[1.0, 1.125], -INF, 0.0, 0.112) && !of(&[1.0, -1.0, -1.0, 1.0], &[1.0, 1.125], -INF, 0.0, 0.11));
}

#[test]
fn a_gap_that_rounding_at_the_size_of_b_explains() {
    // x >= 1, -x >= 0: gap 1 against 1e-13 |b| 2 / 5
    for (b, small) in [(2.4e13, false), (2.6e13, true)] {
        let q = Problem { p: 1, a: &[3.0, 4.0], b: &[0.0, b], g: &[1.0, -1.0], h: &[1.0, 0.0], ..Default::default() };
        let (s, _, y) = scaled(&q, &[0.0], [&[], &[1.0, 1.0], &[0.0], &[0.0]]);
        assert_eq!(faint(&s, &y), small);
    }
}

#[test]
fn the_trace_of_the_whole_solution_is_cut() {
    // x = (1, 3), column 2 of size 1e20: the row x1 = -1 is off by 2, measured by 1 + 1e-4 + 100 (1 + 1 + 10^(1/2))
    let q = Problem { p: 2, a: &[-1.0, 0.0, 0.0, 1e20], b: &[0.0, 3e20], ..Default::default() };
    let own = 1e-4 + 100.0 * (2.0 + 10f64.sqrt());
    for q in [Problem { e: &[1.0, 0.0], f: &[-1.0], ..q }, Problem { g: &[-1.0, 0.0], h: &[1.0], ..q }] {
        let (s, z, y) = scaled(&q, &[1.0, 3.0], [&vec![0.0; q.f.len()], &vec![0.0; q.h.len()], &[0.0; 2], &[0.0; 2]]);
        near(ratios(&s, &z, &y, None, &|| false).unwrap().ratios.violation, 2.0 / (1.0 + own), 1e-13);
    }
    // columns of three sizes: the row x2 = -1 at x = (0, 1, 3)
    let q3 = Problem { p: 3, a: &[1.0, 0.0, 0.0, 0.0, 1024.0, 0.0, 0.0, 0.0, 1e20], b: &[0.0, 0.0, 3e20], e: &[0.0, 1.0, 0.0], f: &[-1.0], ..Default::default() };
    let (s, z, y) = scaled(&q3, &[0.0, 1.0, 3.0], [&[0.0], &[], &[0.0; 3], &[0.0; 3]]);
    near(ratios(&s, &z, &y, None, &|| false).unwrap().ratios.violation, 2.0 / (1.0 + own), 1e-13);
    // the bound x1 >= -1 with the multiplier 1e60: slack 2, beta = |b| = |y| = 3e20
    let q = Problem { l: &[-1.0, -INF], ..q };
    let (s, z, y) = scaled(&q, &[1.0, 3.0], [&[], &[], &[1e60, 0.0], &[0.0; 2]]);
    near(ratios(&s, &z, &y, None, &|| false).unwrap().ratios.complementarity, 2e60 / (9e40 + 1e60 * own), 1e-13);
}

#[test]
fn a_correction_is_no_contradiction_either() {
    // the vertices (1, 2, 0), (1, 0, 1), (1, 1, 0) of tests/repairs.rs, solved for the correction to a point nearby: the terms
    // are those at the whole point, not those of the small correction
    let one = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];
    for (e, f, x) in [
        ([-2.0, 1.0, -1.0, -1.0, -2.0, 2.0, 2.0, -1.0, -3.0], [0.0, -5.0, 0.0], [1.0, 2.0, 0.0]),
        ([2.0, 2.0, -2.0, 3.0, -1.0, -2.0, 2.0, 3.0, -2.0], [0.0, 1.0, 0.0], [1.0, 0.0, 1.0]),
        ([2.0, -3.0, 1.0, -1.0, 1.0, -3.0, -2.0, 2.0, 2.0], [-1.0, 0.0, 0.0], [1.0, 1.0, 0.0]),
    ] {
        let s = prepare(&Problem { p: 3, a: &one, b: &[1.0; 3], e: &e, f: &f, l: &[0.0; 3], ..Default::default() }, &|| false).unwrap();
        for k in 0..60 {
            let off = |j: usize| f64::from((k * 7 + j as i32 * 5) % 13 - 6) * 10f64.powi(-1 - k % 12);
            let z: Vec<f64> = (0..3).map(|j| ldexp(x[j] + off(j), -s.dj[j] - s.bs)).collect();
            let near = shift(&s, &z, &mut None, &|| false).unwrap();
            let out = attempt(&near, &s, Some(&z), 1000, &|| false).unwrap();
            assert!(!matches!(out.found, Found::Infeasible(..)), "{x:?} {k}");
        }
    }
}

#[test]
fn no_limit_on_changes_but_the_callers() {
    // alternating signs keep more rows in play than the solution needs; the limit asked for is met to the number
    let (p, rows) = (6, 40);
    let g: Vec<f64> = (0..rows * p).map(|t| f64::from(((t * t * 7 + 3 * t) % 11) as i32 - 5)).collect();
    let (a, h) = ((0..p * p).map(|t| f64::from(i32::from(t % (p + 1) == 0))).collect::<Vec<_>>(), vec![1.0; rows]);
    let q = Problem { p, a: &a, b: &[0.0; 6], g: &g, h: &h, ..Default::default() };
    let ask = |max_changes| crate::solve(&q, &Options { stats: false, max_changes }, &|| false).unwrap();
    let all = ask(None);
    assert!(all.iterations > 3 && all.status != crate::Status::NotConverged(crate::Reason::Cap));
    let less = ask(Some(all.iterations - 1));
    assert_eq!((less.status, less.iterations), (crate::Status::NotConverged(crate::Reason::Cap), all.iterations - 1));
}

#[test]
fn norms_and_pivots() {
    // by hand: (3, 4) at the ends of the range
    for k in [-1040, -900, 0, 900] {
        assert_eq!(norm(&[ldexp(3.0, k), ldexp(-4.0, k)]), ldexp(5.0, k));
    }
    // columns (3, 4, 0, 0) with 1e-10 in the third and 1e-9 in the fourth place: what is left of them after the first step is
    // far below what the downdated norms can tell, so these must be computed again
    let d = vec![6.0, 8.0, 0.0, 0.0, 3.0, 4.0, 1e-10, 0.0, 3.0, 4.0, 0.0, 1e-9];
    let (f, order, rank) = qr_pivoted(M { d, r: 4, c: 3 }, 1e-12, &|| false).unwrap();
    assert_eq!((order, rank), (vec![0, 2, 1], 3));
    near(f.a.at(0, 0).abs(), 10.0, 1e-15);
    near(f.a.at(1, 1).abs(), 1e-9, 1e-6);
    near(f.a.at(2, 2).abs(), 1e-10, 1e-5);
    // (6, 5, 0) and (0, 0, 4.9) beside (10, 0, 0): 5 and 4.9 are left
    let d = vec![10.0, 0.0, 0.0, 6.0, 5.0, 0.0, 0.0, 0.0, 4.9];
    assert_eq!(qr_pivoted(M { d, r: 3, c: 3 }, 1e-12, &|| false).unwrap().1, [0, 1, 2]);
    // (2, 1; 0, 4)' x = (2, 5)
    let mut x = [2.0, 5.0];
    utsolve(&M { d: vec![2.0, 0.0, 1.0, 4.0], r: 2, c: 2 }, 2, &mut x);
    assert_eq!(x, [1.0, 1.0]);
    // |(1, -2; -3, 4)| |(5, -6)|
    assert_eq!(M { d: vec![1.0, -3.0, -2.0, 4.0], r: 2, c: 2 }.abs_mul(&[5.0, -6.0]), [17.0, 39.0]);
}

#[test]
fn powers_of_two() {
    assert_eq!([5e-324, 1e-323, f64::MIN_POSITIVE, 0.75, -1.0, f64::MAX].map(ilogb), [-1074, -1073, -1022, -1, 0, 1023]);
    for (from, to) in [(1000, -500), (1023, -1074), (-1074, 1023), (3, -1000), (-3, 1000)] {
        assert_eq!(ldexp(2f64.powi(from.max(-1000)) * 2f64.powi(from.min(-1000) + 1000), to - from), 2f64.powi(to.max(-1000)) * 2f64.powi(to.min(-1000) + 1000), "{from} {to}");
    }
}
