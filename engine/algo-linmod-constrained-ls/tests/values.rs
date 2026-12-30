//! Fixed numbers for every public function and every field of the answer. "50 digits": computed by check/values.py, an
//! independent program in 50-digit arithmetic that starts from the definitions.
use tails::{f_sf, ln_gamma};
use sm_constrained_ls::*;

const INF: f64 = f64::INFINITY;

/// Equal to `rel`, relative to the larger of |want| and `floor`.
#[track_caller]
fn near(got: &[f64], want: &[f64], rel: f64, floor: f64) {
    assert_eq!(got.len(), want.len());
    for (g, w) in got.iter().zip(want) {
        assert!((g - w).abs() <= rel * w.abs().max(floor), "{g:e}, expected {w:e}");
    }
}

fn go(q: &Problem, stats: bool) -> Solution {
    solve(q, &Options { stats, max_changes: None }, &|| false).unwrap()
}

/// Made up: two columns whose coefficients are to be equal, the constant, and y. 50 digits: with one column for the sum of
/// the two and no constraint, by the normal equations.
const EQUAL: [[f64; 4]; 12] = [
    [31.0, 22.0, 1.0, 21.0],
    [42.0, 30.0, 1.0, 18.0],
    [27.0, 19.0, 1.0, 25.0],
    [39.0, 34.0, 1.0, 19.0],
    [22.0, 18.0, 1.0, 30.0],
    [51.0, 36.0, 1.0, 16.0],
    [33.0, 25.0, 1.0, 23.0],
    [24.0, 21.0, 1.0, 27.0],
    [58.0, 41.0, 1.0, 14.0],
    [36.0, 27.0, 1.0, 20.0],
    [26.0, 17.0, 1.0, 28.0],
    [47.0, 33.0, 1.0, 17.0],
];

#[test]
fn two_coefficients_made_equal() {
    let a: Vec<f64> = EQUAL.iter().flat_map(|r| r[..3].to_vec()).collect();
    let b: Vec<f64> = EQUAL.iter().map(|r| r[3]).collect();
    let s = go(&Problem { p: 3, a: &a, b: &b, e: &[1.0, -1.0, 0.0], f: &[0.0], ..Default::default() }, true);
    let t = s.stats.unwrap().unwrap();
    near(&s.x, &[-0.25484937316784132726, -0.25484937316784132726, 37.619222852865963949], 1e-13, 0.0);
    near(&t.std_errors, &[0.025795575610006907048, 0.025795575610006907048, 1.6983175662622234511], 1e-12, 0.0);
    near(&[t.ssr, t.s2], &[26.671365309050084201, 2.6671365309050084201], 1e-12, 0.0);
    assert_eq!(t.df, 10);
}

#[test]
fn every_kind_of_constraint_at_once() {
    // 50 digits. Weights; an equality, a row of G, a lower and an upper bound are active, one row and two bounds are not.
    let a = [
        1.0, 200.0, 0.3, -1.0, 0.5, 2.0, -100.0, 0.1, 0.0, 1.0, 0.0, 300.0, -0.2, 1.0, 1.5, 1.0, 100.0, 0.4, 2.0, -1.0, -1.0, 0.0, 0.5, 1.0, 2.0, 3.0, 100.0, 0.0,
        -2.0, 0.0, 1.0, -200.0, 0.6, 0.0, 1.0,
    ];
    let q = Problem {
        p: 5,
        a: &a,
        b: &[3.0, -1.0, 2.5, 4.0, 0.5, 1.0, -2.0],
        w: &[1.0, 2.0, 0.5, 3.0, 1.0, 0.25, 1.5],
        e: &[1.0, 100.0, 0.0, 1.0, 0.0],
        f: &[1.5],
        g: &[0.0, 0.0, 1.0, 1.0, 1.0, 1.0, -100.0, 0.0, 0.0, 1.0],
        h: &[2.0, -3.0],
        l: &[0.25, -1.0, -INF, -INF, -INF],
        u: &[INF, INF, 0.75, INF, 5.0],
    };
    let s = go(&q, true);
    assert_eq!((s.status, s.unique), (Status::Optimal, Unique::Unique));
    near(&s.x, &[0.25, 0.0043274021352313168, 0.75, 0.81725978647686832, 0.43274021352313168], 1e-13, 0.0);
    near(&s.residuals, &[2.2604092526690391, -1.575, -0.11459074733096086, 1.8154804270462633, -1.3077402135231317, 1.451779359430605, -2.2672597864768683], 1e-13, 1.0);
    near(&[s.objective], &[14.956486877224199], 1e-13, 0.0);
    near(&s.multipliers.m, &[-20.110097864768683], 1e-12, 0.0);
    near(&s.multipliers.v, &[13.568549822064057, 0.0], 1e-12, 0.0);
    near(&s.multipliers.lower, &[19.707562277580071, 0.0, 0.0, 0.0, 0.0], 1e-12, 0.0);
    near(&s.multipliers.upper, &[0.0, 0.0, 13.427304270462634, 0.0, 0.0], 1e-12, 0.0);
    assert_eq!(s.active, [Active::Row(0), Active::Lower(0), Active::Upper(2)]);
    assert!(s.dependent_equalities.is_empty() && s.certificate.is_none() && s.ratios.max() < 1e-14);
    // three constraints enter, none leaves
    assert_eq!(s.iterations, 3);
    assert_eq!(s.stats.unwrap().unwrap_err(), NoStats::Inequalities);
}

const DATA: [f64; 32] = [
    1.0, 200.0, 3.0, 0.5, 1.0, 100.0, 1.0, 0.25, 1.0, 500.0, 4.0, 1.0, 1.0, 300.0, 1.0, 0.5, 1.0, 400.0, 5.0, 2.0, 1.0, 900.0, 9.0, 1.0, 1.0, 200.0, 6.0, 3.0, 1.0, 600.0,
    5.0, 0.0,
];
const SIDE: [f64; 8] = [2.0, 3.0, 5.0, 8.0, 7.0, 9.0, 4.0, 6.0];
const WEIGHTS: [f64; 8] = [1.0, 2.0, 1.5, 0.5, 3.0, 1.0, 2.5, 1.0];

#[test]
fn statistics_with_weights_and_sides() {
    // 50 digits; and the same with a third equality that follows from the two (twice the first plus the second)
    let e = [0.0, 100.0, -1.0, 0.0, 0.0, 0.0, 1.0, 2.0, 0.0, 200.0, -1.0, 2.0];
    for rows in [2, 3] {
        let q = Problem { p: 4, a: &DATA, b: &SIDE, w: &WEIGHTS, e: &e[..4 * rows], f: &[0.5, 1.0, 2.0][..rows], ..Default::default() };
        let s = go(&q, true);
        assert_eq!((s.status, s.unique, s.dependent_equalities.len(), s.iterations), (Status::Optimal, Unique::Unique, rows - 2, 0));
        near(&s.x, &[1.9792355869600128, 0.0060486590653605267, 0.10486590653605267, 0.44756704673197366], 1e-12, 0.0);
        if rows == 2 {
            near(&s.multipliers.m, &[-5.4820539585675285, 1.2652320539585675], 1e-12, 0.0);
        } else {
            // a dependent row gets no multiplier; the combination E'm is the same
            let m = &s.multipliers.m;
            assert_eq!(m[s.dependent_equalities[0]], 0.0);
            near(&[m[0] + 2.0 * m[2], m[1] + m[2]], &[-5.4820539585675285, 1.2652320539585675], 1e-12, 0.0);
        }
        near(&[s.objective], &[9.6644150473743376], 1e-13, 0.0);
        let t = s.stats.unwrap().unwrap();
        near(&[t.ssr, t.s2], &[19.328830094748675, 3.2214716824581125], 1e-13, 0.0);
        assert_eq!(t.df, 6);
        let cov = [
            [1.1520524908033277, -0.0012167819812335765, -0.12167819812335765, 0.060839099061678823],
            [-0.0012167819812335765, 1.6554856887531653e-6, 0.00016554856887531653, -8.2774284437658263e-5],
            [-0.12167819812335765, 0.00016554856887531653, 0.016554856887531653, -0.0082774284437658263],
            [0.060839099061678823, -8.2774284437658263e-5, -0.0082774284437658263, 0.0041387142218829131],
        ];
        near(&t.cov, &cov.concat(), 1e-12, 0.0);
        near(&t.std_errors, &[1.073337081630616, 0.0012866567874740976, 0.12866567874740976, 0.064332839373704882], 1e-12, 0.0);
        let (f, d1, d2, tail) = t.f_test.unwrap();
        near(&[f, tail], &[1.5823947287976088, 0.31168300110582667], 1e-12, 0.0);
        assert_eq!((d1, d2), (2, 4));
    }
}

#[test]
fn statistics_where_the_equalities_make_up_for_the_rank() {
    // 50 digits. Column 4 is column 1 plus column 3: rank 3 of 4, and E identifies the coefficients.
    let mut a = DATA;
    a.chunks_mut(4).for_each(|r| r[3] = r[0] + r[2]);
    let q = Problem { p: 4, a: &a, b: &SIDE, w: &WEIGHTS, e: &[0.0, 0.0, 1.0, -1.0, 0.0, 100.0, -1.0, 0.0], f: &[0.0, 0.5], ..Default::default() };
    let s = go(&q, true);
    assert_eq!((s.status, s.unique), (Status::Optimal, Unique::Unique));
    near(&s.x, &[2.3984745324485047, 0.0057726450056019995, 0.077264500560199948, 0.077264500560199948], 1e-12, 0.0);
    let t = s.stats.unwrap().unwrap();
    near(&[t.ssr, t.s2], &[20.05929500991123, 3.343215834985205], 1e-13, 0.0);
    near(&t.std_errors, &[1.2555396110856438, 0.00084872513850037848, 0.084872513850037848, 0.084872513850037848], 1e-12, 0.0);
    let (f, d1, d2, tail) = t.f_test.unwrap();
    near(&[f, tail], &[0.15170079425384527, 0.71295207319688522], 1e-11, 0.0);
    assert_eq!((t.df, d1, d2), (6, 1, 5));
    // without E: not identified
    let s = go(&Problem { e: &[], f: &[], ..q }, true);
    assert_eq!((s.status, s.unique, s.stats.unwrap().unwrap_err()), (Status::Optimal, Unique::PossiblyNotUnique, NoStats::NotIdentified));
}

#[test]
fn a_certificate_of_every_kind_of_constraint() {
    // by hand: x1 + x2 = 1, 2 x2 - x3 >= 4, x1 >= -1, x3 >= 1 contradict each other: -2 (first) + (second) + 2 (third) +
    // (fourth) = 0 on the left and -2 + 4 - 2 + 1 = 1 on the right
    let q = Problem { p: 3, a: &[1.0, 0.0, 0.0], b: &[1.0], e: &[1.0, 1.0, 0.0], f: &[1.0], g: &[1.0, 0.0, 9.0, 0.0, 2.0, -1.0], h: &[-9.0, 4.0], l: &[-1.0, -INF, 1.0], u: &[INF; 3], w: &[] };
    let check = |s: Solution, m: f64, v: [f64; 2], lower: [f64; 3], upper: [f64; 3]| {
        assert_eq!((s.status, s.objective.is_nan(), s.ratios.max()), (Status::Infeasible, true, INF));
        assert!(s.x.is_empty() && s.residuals.is_empty() && s.active.is_empty() && s.iterations > 0);
        let c = s.certificate.unwrap();
        let over = |y: &[f64]| y.iter().map(|t| t / c.gap).collect::<Vec<_>>();
        assert!(c.gap > 0.05 && c.gap < 5.0 && c.radius > 1e13);
        near(&over(&c.multipliers.m), &[m], 1e-13, 0.0);
        near(&over(&c.multipliers.v), &v, 1e-13, 0.0);
        near(&over(&c.multipliers.lower), &lower, 1e-13, 0.0);
        near(&over(&c.multipliers.upper), &upper, 1e-13, 0.0);
    };
    check(go(&q, false), -2.0, [0.0, 1.0], [2.0, 0.0, 1.0], [0.0; 3]);
    // the third as an upper bound of -x1, the variable turned round
    let q = Problem { e: &[-1.0, 1.0, 0.0], l: &[-INF, -INF, 1.0], u: &[1.0, INF, INF], ..q };
    check(go(&q, false), -2.0, [0.0, 1.0], [0.0, 0.0, 1.0], [2.0, 0.0, 0.0]);
    assert_eq!(solve(&q, &Options { stats: true, max_changes: None }, &|| false).unwrap().stats.unwrap().unwrap_err(), NoStats::Inequalities);
}

#[test]
fn fixed_variables() {
    // by hand: x1 = 2 is fixed, and x1 (x2) is fitted to b1 (b2 = 1) with x1 + x2 = 5: x2 = 3, m = 2, and x1 - b1 = m + lower - upper
    for (b, lower, upper) in [(-7.0, 7.0, 0.0), (7.0, 0.0, 7.0)] {
        let q = Problem { p: 2, a: &[1.0, 0.0, 0.0, 1.0], b: &[b, 1.0], e: &[1.0, 1.0], f: &[5.0], l: &[2.0, -INF], u: &[2.0, INF], ..Default::default() };
        let s = go(&q, false);
        assert_eq!((s.status, s.active), (Status::Optimal, vec![Active::Lower(0), Active::Upper(0)]));
        near(&s.x, &[2.0, 3.0], 1e-15, 0.0);
        near(&s.multipliers.m, &[2.0], 1e-14, 0.0);
        near(&s.multipliers.lower, &[lower, 0.0], 1e-14, 0.0);
        near(&s.multipliers.upper, &[upper, 0.0], 1e-14, 0.0);
    }
    // x2 <= 1 as well: 5 - 2 - 1 = 2 are missing; and the same with x turned round
    let q = Problem { p: 2, a: &[1.0, 0.0, 0.0, 1.0], b: &[0.0; 2], e: &[1.0, 1.0], ..Default::default() };
    let up = go(&Problem { f: &[5.0], l: &[2.0, -INF], u: &[2.0, 1.0], ..q }, false).certificate.unwrap();
    let k = up.gap / 2.0;
    near(&[up.multipliers.m[0] / k, up.multipliers.upper[0] / k, up.multipliers.upper[1] / k], &[1.0; 3], 1e-14, 0.0);
    let low = go(&Problem { f: &[-5.0], l: &[-2.0, -1.0], u: &[-2.0, INF], ..q }, false).certificate.unwrap();
    let k = low.gap / 2.0;
    near(&[low.multipliers.m[0] / -k, low.multipliers.lower[0] / k, low.multipliers.lower[1] / k], &[1.0; 3], 1e-14, 0.0);
}

#[test]
fn statistics_with_no_more_rows_than_columns() {
    // by hand: (x1, x2) fitted to (1, 3) with x1 + x2 = 0: x = (-1, 1), residuals (2, 2), one degree of freedom; the free fit has none
    let s = go(&Problem { p: 2, a: &[1.0, 0.0, 0.0, 1.0], b: &[1.0, 3.0], e: &[1.0, 1.0], f: &[0.0], ..Default::default() }, true);
    let t = s.stats.unwrap().unwrap();
    near(&[t.ssr, t.s2, t.df as f64], &[8.0, 8.0, 1.0], 1e-14, 0.0);
    near(&t.cov, &[4.0, -4.0, -4.0, 4.0], 1e-14, 0.0);
    near(&t.std_errors, &[2.0, 2.0], 1e-14, 0.0);
    assert!(t.f_test.is_none());
}

#[test]
fn units_of_multipliers_and_certificates() {
    // by hand: 8 x fitted to 80 with x <= 5, or -8 x to 80 with x >= -5: multiplier 8 (80 - 40)
    let s = go(&Problem { p: 1, a: &[8.0], b: &[80.0], u: &[5.0], ..Default::default() }, false);
    assert_eq!((s.x, s.multipliers.upper, s.objective), (vec![5.0], vec![320.0], 800.0));
    let s = go(&Problem { p: 1, a: &[-8.0], b: &[80.0], l: &[-5.0], ..Default::default() }, false);
    assert_eq!((s.x, s.multipliers.lower, s.objective), (vec![-5.0], vec![320.0], 800.0));
    // 100 x1 + 3000 x2 = 700, x1 <= 1, x2 <= 1/10 miss by 300: multipliers 1, 100, 3000; and 500 x2 >= 200 with the
    // same bound of x2 misses by 150: multipliers 1, 500
    let q = Problem { p: 2, a: &[8.0, 0.0, 0.0, 0.01], b: &[80.0, 1.0], e: &[100.0, 3000.0], f: &[700.0], u: &[1.0, 0.1], ..Default::default() };
    let c = go(&q, false).certificate.unwrap();
    let k = c.gap / 300.0;
    near(&[c.multipliers.m[0] / k, c.multipliers.upper[0] / k, c.multipliers.upper[1] / k], &[1.0, 100.0, 3000.0], 1e-12, 0.0);
    let c = go(&Problem { e: &[], f: &[], g: &[0.0, 500.0], h: &[200.0], ..q }, false).certificate.unwrap();
    let k = c.gap / 150.0;
    near(&[c.multipliers.v[0] / k, c.multipliers.upper[1] / k], &[1.0, 500.0], 1e-12, 0.0);
    // the same from below: -100 x1 - 3000 x2 = 700, x >= (-1, -1/10)
    let c = go(&Problem { e: &[-100.0, -3000.0], l: &[-1.0, -0.1], u: &[], ..q }, false).certificate.unwrap();
    let k = c.gap / 300.0;
    near(&[c.multipliers.m[0] / k, c.multipliers.lower[0] / k, c.multipliers.lower[1] / k], &[1.0, 100.0, 3000.0], 1e-12, 0.0);
    // l > u: found at once, multipliers equal
    let s = go(&Problem { l: &[7.0, 0.0], u: &[3.0, 1.0], e: &[], f: &[], ..q }, false);
    let c = s.certificate.unwrap();
    assert_eq!((s.iterations, s.unique, c.radius, c.gap), (0, Unique::PossiblyNotUnique, INF, 4.0 * c.multipliers.lower[0]));
    assert_eq!(c.multipliers.lower, c.multipliers.upper);
    // 0 x >= 2: at once too
    let s = go(&Problem { p: 1, a: &[1.0], b: &[1.0], g: &[0.0], h: &[2.0], ..Default::default() }, false);
    let c = s.certificate.unwrap();
    assert_eq!((s.iterations, s.unique, c.radius, c.gap), (0, Unique::PossiblyNotUnique, INF, 2.0 * c.multipliers.v[0]));
    // 0 x = -2
    let s = go(&Problem { p: 1, a: &[1.0], b: &[1.0], e: &[0.0], f: &[-2.0], ..Default::default() }, false);
    assert_eq!((s.iterations, s.unique), (0, Unique::PossiblyNotUnique));
    let c = s.certificate.unwrap();
    assert!(c.multipliers.m[0] < 0.0 && c.gap == -2.0 * c.multipliers.m[0]);
}

#[test]
fn an_f_test_from_which_residual_on() {
    let a = [1.0, 1.0, 1.0, 2.0, 1.0, 3.0, 1.0, 5.0];
    for (b, some) in [([0.3, 0.5, 0.7, 1.1], false), ([3.0, 5.0, 7.0, 11.0 + 1e-8], true)] {
        let s = go(&Problem { p: 2, a: &a, b: &b, e: &[2.0, -1.0], f: &[0.0], ..Default::default() }, true);
        assert_eq!(s.stats.unwrap().unwrap().f_test.is_some(), some, "{b:?}");
    }
}

#[test]
fn what_counts_as_active_and_as_unique() {
    // slack 0.9e-10 and 1.1e-10, against 1e-10 (|h| + 1e-4 + 1e-8) = 1.0001e-10
    let s = go(&Problem { p: 1, a: &[1.0], b: &[0.0], g: &[1.0, 1.0, 1.0], h: &[1.0, 1.0 - 0.9e-10, 1.0 - 1.1e-10], ..Default::default() }, false);
    assert_eq!((s.x, s.active, s.multipliers.v), (vec![1.0], vec![Active::Row(0), Active::Row(1)], vec![1.0, 0.0, 0.0]));
    // sides 0: only 1e-4 of the terms (here 1e-4 x 2) and 1e-8 of |x| (here 1e-8 x 2^(1/2) x 2^(1/2)) are left to measure by
    for (slack, held) in [(1.9e-14, true), (2.1e-14, false)] {
        let s = go(&Problem { p: 2, a: &[1.0, 0.0, 0.0, 1.0], b: &[1.0 + slack, 1.0], g: &[1.0, -1.0], h: &[0.0], ..Default::default() }, false);
        assert_eq!(s.active, if held { vec![Active::Row(0)] } else { vec![] }, "{slack:e}");
    }
    // a bound is a row like any other: |x| = 1e4 allows a slack of 1e-10 (1e-4 x + 1e-8 1e4), on both sides
    for (x, held) in [(0.9e-14, true), (1.1e-14, false)] {
        let q = Problem { p: 2, a: &[1.0, 0.0, 0.0, 1.0], b: &[x, 1e4], l: &[0.0, -INF], ..Default::default() };
        assert_eq!(go(&q, false).active, if held { vec![Active::Lower(0)] } else { vec![] }, "{x:e}");
        let q = Problem { b: &[-x, 1e4], l: &[], u: &[0.0, INF], ..q };
        assert_eq!(go(&q, false).active, if held { vec![Active::Upper(0)] } else { vec![] }, "{x:e}");
    }
    // the second pivot is about d / 2^(1/2) of the first
    for (d, u) in [(1e-9, Unique::Unique), (2e-11, Unique::PossiblyNotUnique)] {
        assert_eq!(go(&Problem { p: 2, a: &[1.0, 1.0, 1.0, 1.0 + d], b: &[1.0, 1.0], ..Default::default() }, false).unique, u);
    }
}

#[test]
fn limits_and_words() {
    // more variables than were once allowed; the row asks for x1200 = 2
    const P: usize = 1200;
    let mut e = vec![0.0; P];
    e[P - 1] = 3.0;
    let s = go(&Problem { p: P, e: &e, f: &[6.0], ..Default::default() }, false);
    assert_eq!((s.status, s.x.len(), s.x[0]), (Status::Optimal, P, 0.0));
    near(&s.x[P - 1..], &[2.0], 1e-15, 0.0);
    let words = [
        (Error::Shape("A"), "the size of A doesn't fit"),
        (Error::TooLarge("p"), "too large: p"),
        (Error::NotFinite("b", 3), "b: entry 3 is NaN or a forbidden infinity"),
        (Error::Weight(2), "weight 2 is not positive"),
        (Error::Range, "the computation leaves the range of double precision"),
        (Error::Cancelled, "cancelled"),
        (Error::Internal, "internal error"),
    ];
    for (e, w) in words {
        assert_eq!(e.to_string(), w);
    }
    for (e, w) in [(NoStats::Inequalities, "not valid at a boundary"), (NoStats::NotSolved, "no computed solution"), (NoStats::NotIdentified, "not determined"), (NoStats::NoDegreesOfFreedom, "n - p + rank E")] {
        assert!(e.to_string().starts_with("no standard errors") && e.to_string().contains(w));
    }
    let r = |a, b, c, d| Ratios { stationarity: a, violation: b, negativity: c, complementarity: d }.max();
    assert_eq!([r(4.0, 1.0, 2.0, 3.0), r(1.0, 4.0, 2.0, 3.0), r(1.0, 2.0, 4.0, 3.0), r(1.0, 2.0, 3.0, 4.0), r(1.0, f64::NAN, 0.0, 0.0)], [4.0, 4.0, 4.0, 4.0, INF]);
}

#[test]
fn f_tail_and_ln_gamma() {
    // 50 digits
    for (f, d1, d2, want) in [
        (2.5, 3.0, 10.0, 0.11903956265827815),
        (0.4, 3.0, 10.0, 0.75608257253962074),
        (1.0, 1.0, 1.0, 0.5),
        (30.0, 1.0, 7.0, 0.00092870297178200067),
        (1.1, 200.0, 300.0, 0.2271263288770807),
        (0.9, 5000.0, 7.0, 0.64720509648429609),
        (4.0, 7.0, 5000.0, 0.00022585680526708526),
        (60.0, 12.0, 40.0, 1.0930171440031588e-21),
        // (far beyond any F of a fit: `stats` gives none where the residual is below 1e-13 of b)
        (1e300, 100.0, 1.0, 7.9589237387178759e-151),
        (1e300, 1000.0, 1.0, 7.9768511462771629e-151),
        // (1 less the chance of a normal variable below -50)
        (0.9, 1e6, 1e6, 1.0),
    ] {
        near(&[f_sf(f, d1, d2)], &[want], 1e-11, 0.0);
    }
    assert!(f_sf(f64::NAN, 2.0, 2.0).is_nan() && f_sf(1.0, 1e9, 5.0) > 0.0 && ln_gamma(0.0).is_nan());
    assert_eq!((f_sf(0.0, 3.0, 4.0), f_sf(-1.0, 3.0, 4.0), f_sf(INF, 3.0, 4.0)), (1.0, 1.0, 0.0));
    for (x, want) in [(0.1, 2.2527126517342059), (1.5, -0.12078223763524522), (3.25, 0.93580193110872536), (15.5, 26.536914491115614), (16.0, 27.899271383840892), (40.5, 108.47307506906538), (1234.5, 7550.5509010778949)] {
        near(&[ln_gamma(x)], &[want], 1e-14, 1.0);
    }
}

#[test]
fn constraints_that_enter_and_leave_again() {
    // the minima in rational arithmetic (check/truth.py); the numbers of changes are this program's own, and pin the path:
    // more changes than active rows, so some rows left again
    let (n, p, m) = (12, 8, 14);
    for (s, changes, active, least) in [(3, 12, 6, 169.70840425190275), (5, 16, 8, 122.88888888888889), (15, 15, 7, 292.92000000000002)] {
        let f = |i: usize, k: usize, c: usize| ((i * i * 7 + k * k * 5 + i * k * c + 3 * i + k + s) % 11) as f64 - 5.0;
        let a: Vec<f64> = (0..n * p).map(|t| f(t / p, t % p, 3)).collect();
        let b: Vec<f64> = (0..n).map(|i| f(i, 2, 5)).collect();
        let g: Vec<f64> = (0..m * p).map(|t| f(t / p + 1, t % p + 2, s % 9 + 1)).collect();
        let h: Vec<f64> = (0..m).map(|i| 1.0 + (i % 3) as f64).collect();
        let t = go(&Problem { p, a: &a, b: &b, g: &g, h: &h, ..Default::default() }, false);
        assert_eq!((t.status, t.iterations, t.active.len()), (Status::Optimal, changes, active));
        near(&[t.objective], &[least], 1e-12, 0.0);
    }
}

#[test]
fn numbers_at_the_edge_of_underflow() {
    // by hand. x >= 0 holds x at 0 for A = 2^-500 and b < 0; its multiplier -A b = 2^-1026 (1 + 2^-50) loses its last term, as
    // the subnormal numbers are 2^-1074 apart: stationarity 2^-50 / (1 + 1e-5)
    let two = |k: i32| 2f64.powi(k);
    let held = |b: f64| solve(&Problem { p: 1, a: &[two(-500)], b: &[b], l: &[0.0], ..Default::default() }, &Options::default(), &|| false);
    let s = held(-two(-526) * (1.0 + two(-50))).unwrap();
    assert_eq!((s.status, s.x, s.multipliers.lower), (Status::Optimal, vec![0.0], vec![two(-1000) * two(-26)]));
    near(&[s.ratios.stationarity], &[two(-50) / (1.0 + 1e-5)], 1e-12, 0.0);
    // 2^-1040 (1 + 2^-36) loses 1.5e-11 of itself: more than 1e-14, so it is refused, although below the 1e-10 of the ratios
    assert_eq!(held(-two(-540) * (1.0 + two(-36))).err(), Some(Error::Range));
    // the same for x1 = 2^-1040 (1 + 2^-36), against 1e-13 of |y| = 2^-20 2^(1/2); 2^-1020 is no trouble
    let fit = |k: i32| solve(&Problem { p: 2, a: &[two(k), 0.0, 0.0, 1.0], b: &[two(-20) * (1.0 + two(-36)), two(-20)], ..Default::default() }, &Options::default(), &|| false);
    assert_eq!(fit(1020).err(), Some(Error::Range));
    assert_eq!(fit(1000).unwrap().x, [two(-1000) * two(-20) * (1.0 + two(-36)), two(-20)]);
}

#[test]
fn a_length_that_is_no_number_of_entries() {
    // rows times p overflows: refused by the shape, before anything is allocated
    let e = solve(&Problem { p: usize::MAX / 1_000_000 / 1_000_000, b: &vec![0.0; 1 << 22], ..Default::default() }, &Options::default(), &|| false).unwrap_err();
    assert_eq!(e, Error::Shape("A"));
}

#[test]
fn an_equality_mostly_on_a_fixed_variable() {
    // 10 x1 + x2 = 23 with x1 = 2: x2 = 3, and with b = 0 the gradient (2, 3) = m (10, 1) + (lower - upper, 0), m = 3
    let q = Problem { p: 2, a: &[1.0, 0.0, 0.0, 1.0], b: &[0.0; 2], e: &[10.0, 1.0], f: &[23.0], l: &[2.0, -INF], u: &[2.0, INF], ..Default::default() };
    let s = go(&q, false);
    assert_eq!((s.status, s.dependent_equalities.len()), (Status::Optimal, 0));
    near(&s.x, &[2.0, 3.0], 1e-14, 0.0);
    near(&s.multipliers.m, &[3.0], 1e-13, 0.0);
    near(&s.multipliers.upper, &[28.0, 0.0], 1e-13, 0.0);
}

#[test]
fn cancel_is_asked_while_a_large_answer_is_tested() {
    // 200 000 x 40: every pass over the 8 000 000 entries of A must ask. The count is this program's own; it may only grow
    let (n, p) = (200_000, 40);
    let a: Vec<f64> = (0..n * p).map(|t| if t / p % p == t % p { 1.0 } else { 0.0 }).collect();
    let asked = std::cell::Cell::new(0);
    let s = solve(&Problem { p, a: &a, b: &vec![1.0; n], ..Default::default() }, &Options::default(), &|| {
        asked.set(asked.get() + 1);
        false
    });
    assert!(s.unwrap().status == Status::Optimal && asked.get() >= 157, "{}", asked.get());
}
