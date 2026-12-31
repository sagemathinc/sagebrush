//! One test per fault found in the reviews; each fails on the code of the round it was found in.
use sm_constrained_ls::*;

const INF: f64 = f64::INFINITY;

fn go(q: &Problem) -> Solution {
    solve(q, &Options::default(), &|| false).unwrap()
}

/// sum of c_i x_i, summed in twice the working precision
fn exact(c: &[f64], x: &[f64]) -> f64 {
    let (mut hi, mut lo) = (0.0f64, 0.0f64);
    for (a, b) in c.iter().zip(x) {
        let p = a * b;
        let t = hi + p;
        let z = t - hi;
        lo += (hi - (t - z)) + (p - z) + a.mul_add(*b, -p);
        hi = t;
    }
    hi + lo
}

#[test]
fn a_column_tiny_in_a_does_not_make_a_problem_infeasible() {
    let close = |x: &[f64], y: [f64; 2]| x.iter().zip(y).all(|(a, b)| (a - b).abs() <= 1e-9);
    let g = [-1.0, 1.0];
    for b in [0.0, 5.0] {
        let s = go(&Problem { p: 2, a: &[0.0003, 3000.0], b: &[b], g: &g, h: &[4.0], l: &[0.0, 0.0], ..Default::default() });
        assert!(s.status == Status::Optimal && close(&s.x, [0.0, 4.0]), "{s:?}");
    }
    let s = go(&Problem { p: 2, a: &[0.0003, 3000.0], b: &[0.0], g: &[-1.0, 1.0, 1.0, 0.0], h: &[4.0, 0.0], ..Default::default() });
    assert!(s.status == Status::Optimal && close(&s.x, [0.0, 4.0]), "{s:?}");
    let s = go(&Problem { p: 2, a: &[0.0003, 3000.0, 0.0003, 3000.001], b: &[0.0, 0.0], g: &g, h: &[4.0], l: &[0.0, 0.0], ..Default::default() });
    assert!(s.status == Status::Optimal && close(&s.x, [0.0, 4.0]), "{s:?}");
    // the same row as an equality: was right to all digits, but "not converged"
    let s = go(&Problem { p: 2, a: &[0.0003, 3000.0], b: &[0.0], e: &g, f: &[4.0], l: &[0.0, 0.0], ..Default::default() });
    assert!(s.status == Status::Optimal && close(&s.x, [0.0, 4.0]), "{s:?}");
    // whatever the size of the column, never "infeasible"
    for k in 0..=16 {
        let s = go(&Problem { p: 2, a: &[1.0, 10f64.powi(k)], b: &[1.0], g: &g, h: &[4.0], l: &[0.0, 0.0], ..Default::default() });
        assert_ne!(s.status, Status::Infeasible, "10^{k}");
        assert!(k > 9 || s.status == Status::Optimal, "10^{k}");
    }
}

#[test]
fn a_regular_system_is_not_called_infeasible() {
    // determinant 1, solution (100000, -100001)
    let a = [1.0, 0.0, 0.0, 1.0];
    let s = go(&Problem { p: 2, a: &a, b: &[0.0, 0.0], e: &[100000.0, 99999.0, 100001.0, 100000.0], f: &[1.0, 0.0], ..Default::default() });
    assert_ne!(s.status, Status::Infeasible);
    let s = go(&Problem { p: 2, a: &a, b: &[0.0, 0.0], e: &[1000.0, 999.0, 1001.0, 1000.0], f: &[1.0, 0.0], ..Default::default() });
    assert!(s.status == Status::Optimal && (s.x[0] - 1000.0).abs() < 1e-7);
}

#[test]
fn a_large_level_does_not_switch_off_a_bound() {
    let n = 100;
    let t: Vec<f64> = (0..n).map(|i| 2.0 * i as f64 / (n - 1) as f64 - 1.0).collect();
    let a: Vec<f64> = t.iter().flat_map(|&t| [1.0, t]).collect();
    for (level, slope) in [(1e9, 1e-3), (1e8, 1e-4), (1.7e9, 1e-3)] {
        let b: Vec<f64> = t.iter().map(|t| level - slope * t).collect();
        // (1/2) slope^2 sum t^2, up to the rounding of b
        let want = 0.5 * slope * slope * t.iter().map(|t| t * t).sum::<f64>();
        for s in [go(&Problem { p: 2, a: &a, b: &b, l: &[-INF, 0.0], ..Default::default() }), go(&Problem { p: 2, a: &a, b: &b, g: &[0.0, 1.0], h: &[0.0], ..Default::default() })] {
            assert!(s.status == Status::Optimal && s.x[1].abs() < 1e-20 && (s.objective / want - 1.0).abs() < 1e-2, "{:?} {} {want}", s.x, s.objective);
        }
    }
    let eye = [1.0, 0.0, 0.0, 1.0];
    assert_eq!(go(&Problem { p: 2, a: &eye, b: &[1e12, 0.0], l: &[-INF, 1.0], ..Default::default() }).x, [1e12, 1.0]);
    assert_eq!(go(&Problem { p: 2, a: &eye, b: &[1e12, 0.0], g: &[0.0, 1.0], h: &[1.0], ..Default::default() }).x, [1e12, 1.0]);
    // and the bound that isn't active isn't listed
    let s = go(&Problem { p: 2, a: &eye, b: &[1e12, 0.5], l: &[-INF, 0.0], ..Default::default() });
    assert_eq!((s.x, s.active), (vec![1e12, 0.5], vec![]));
}

/// Rows (1, t, .., t^d) for the years 1950 to 2020.
fn years(d: usize) -> Vec<f64> {
    (1950..=2020).flat_map(|t: i32| (0..=d).map(move |k| f64::from(t).powi(k as i32))).collect()
}

#[test]
fn raw_polynomials_in_the_year_keep_their_constraints() {
    for d in 2..=8 {
        let a = years(d);
        for kind in 0..2 {
            let b: Vec<f64> = (0..71).map(|i| if kind == 0 { (i as f64 / 9.0).sin() } else { (i as f64 - 40.0) / 30.0 } + 0.3 * (i as f64 * 7.7).sin()).collect();
            let s = go(&Problem { p: d + 1, a: &a, b: &b, g: &a, h: &[0.0; 71], ..Default::default() });
            // (from degree 5 on the minimum can't always be confirmed, but the constraints hold all the same)
            assert!(s.status == Status::Optimal || (d >= 5 && s.status == Status::NotConverged(Reason::Tolerance)), "degree {d}: {:?}", s.status);
            for row in a.chunks(d + 1) {
                let size: f64 = row.iter().zip(&s.x).map(|(a, x)| (a * x).abs()).sum();
                assert!(exact(row, &s.x) >= -1e-14 * size, "degree {d}: {} {size}", exact(row, &s.x));
            }
        }
    }
}

#[test]
fn the_objective_of_an_ill_conditioned_fit() {
    // 0.01693 was returned; a vector of doubles that keeps every constraint has 0.007633
    let a = years(6);
    let b: Vec<f64> = (0..71).map(|i| ((i as f64 - 35.0) / 35.0).max(0.0)).collect();
    let s = go(&Problem { p: 7, a: &a, b: &b, g: &a, h: &[0.0; 71], ..Default::default() });
    assert!(s.objective < 0.00764 && s.ratios.max() <= 1e-10, "{} {:?}", s.objective, s.ratios);
}

#[test]
fn sides_near_the_end_of_the_range() {
    let one = [1.0];
    let q = Problem { p: 1, a: &one, b: &one, ..Default::default() };
    for t in [1.3e300, 1.4e300, 1.7e308] {
        for s in [go(&Problem { l: &[t], u: &[0.0], ..q }), go(&Problem { l: &[t], u: &[-t], ..q }), go(&Problem { g: &[0.0], h: &[t], ..q }), go(&Problem { e: &[0.0], f: &[t], ..q })] {
            assert_eq!((s.status, s.certificate.unwrap().radius), (Status::Infeasible, INF));
        }
        let s = go(&Problem { l: &[t], ..q });
        assert_eq!((s.status, s.x), (Status::Optimal, vec![t]));
    }
}

#[test]
fn never_an_internal_error_and_never_a_broken_bound() {
    let mut x = 0x5a11_c3d2_9b7f_4e61u64;
    let mut bits = || {
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        x
    };
    for round in 0..60_000 {
        let (p, n, me, mg) = (1 + bits() as usize % 4, bits() as usize % 6, bits() as usize % 3, bits() as usize % 5);
        // small integers, every other time mixed with the ends of the range
        let mut any = |k: usize| -> Vec<f64> {
            (0..k)
                .map(|_| match bits() % 16 {
                    0 if round % 2 == 0 => 1.7e308,
                    1 if round % 2 == 0 => -1.4e300,
                    2 if round % 2 == 0 => 1e-300,
                    k => (k % 7) as f64 - 3.0,
                })
                .collect()
        };
        let (a, b, e, f, g, h, l) = (any(n * p), any(n), any(me * p), any(me), any(mg * p), any(mg), any(p));
        let q = Problem { p, a: &a, b: &b, e: &e, f: &f, g: &g, h: &h, l: &l, ..Default::default() };
        match solve(&q, &Options::default(), &|| false) {
            Ok(s) => assert!(s.x.iter().zip(&l).all(|(x, l)| x >= l), "{:?} {l:?}", s.x),
            Err(e) => assert_eq!(e, Error::Range),
        }
    }
}

#[test]
fn no_f_test_on_an_exact_fit() {
    let a = [1.0, 1.0, 1.0, 2.0, 1.0, 3.0, 1.0, 5.0];
    let f = |b: &[f64]| solve(&Problem { p: 2, a: &a, b, e: &[2.0, -1.0], f: &[0.0], ..Default::default() }, &Options { stats: true, max_changes: None }, &|| false).unwrap().stats.unwrap().unwrap().f_test;
    assert_eq!(f(&[3.0, 5.0, 7.0, 11.0]), None);
    assert_eq!(f(&[0.3, 0.5, 0.7, 1.1]), None);
    assert_eq!(f(&[0.0; 4]), None);
    assert!(f(&[3.0, 5.0, 7.0, 11.001]).is_some());
}

#[test]
fn the_reported_residuals() {
    // terms of size 1e16 that cancel to size 1: a plain sum is off by about 1
    let a = years(4);
    let b: Vec<f64> = (0..71).map(|i| (i as f64 / 9.0).cos()).collect();
    let s = go(&Problem { p: 5, a: &a, b: &b, ..Default::default() });
    for ((row, b), r) in a.chunks(5).zip(&b).zip(&s.residuals) {
        assert!((b - exact(row, &s.x) - r).abs() < 1e-14);
    }
}

#[test]
fn the_cancel_function_is_asked_while_the_data_are_read_and_the_answer_is_tested() {
    let (n, p) = (300_000, 40);
    let a: Vec<f64> = (0..n * p).map(|i| ((i * i) % 1009) as f64).collect();
    let b = vec![1.0; n];
    let q = Problem { p, a: &a, b: &b, ..Default::default() };
    let asked = std::cell::Cell::new(0);
    solve(&q, &Options::default(), &|| {
        asked.set(asked.get() + 1);
        false
    })
    .unwrap();
    // reading, scaling, two factorisations of blocks, and four passes over A at the end
    assert!(asked.get() > 25, "{}", asked.get());
}

// ---- round 2 ----

/// The objective at x from the raw data, in doubled precision where it cancels.
fn value(q: &Problem, x: &[f64]) -> f64 {
    let row = |i: usize| -> f64 {
        let (mut c, mut z) = (q.a[i * q.p..(i + 1) * q.p].to_vec(), x.to_vec());
        c.push(-1.0);
        z.push(q.b[i]);
        exact(&c, &z)
    };
    (0..q.b.len()).map(|i| q.w.get(i).unwrap_or(&1.0) * row(i).powi(2)).sum::<f64>() / 2.0
}

fn powers(d: i32, years: impl Iterator<Item = i32>) -> Vec<f64> {
    years.flat_map(|t| (0..=d).map(move |k| f64::from(t).powi(k))).collect()
}

#[test]
fn a_bound_on_a_raw_polynomial_is_let_go() {
    let free = f64::NEG_INFINITY;
    // (A, b, l, the minimum in rational arithmetic)
    let a = (powers(4, (1975..=2020).step_by(5)), vec![-1.64, 2.71, 5.17, 6.33, 6.54, 6.08, 4.97, 3.19, 0.39, -3.8], vec![free, free, free, 0.0, free], 0.0002665501165501211);
    let b = (powers(4, (1990..=2020).step_by(5)), vec![2.06, -2.05, -2.45, -1.33, -0.16, 0.3, 0.03], vec![free, free, 0.0, free, free], 3.246753246753524e-6);
    let c = (powers(3, 2016..=2020), vec![-0.87, -0.11, 1.43, 6.0, 15.85], vec![free, 0.0, free, free], 0.0);
    for (a, b, l, least) in [a, b, c] {
        let q = Problem { p: l.len(), a: &a, b: &b, l: &l, ..Default::default() };
        let s = go(&q);
        assert_eq!(s.status, Status::Optimal);
        assert!(value(&q, &s.x) <= least * (1.0 + 1e-5) + 1e-10, "{} {least}", value(&q, &s.x));
    }
}

#[test]
fn a_heavy_row_does_not_hide_the_others() {
    let a = [1.0, 1.0, 1.0, 1.0, -1.0, -1.02, 0.23, 0.03, 0.25, -0.83, 0.41, 1.39, -1.35, -0.21, 0.23, -0.15, -0.21, 1.75, 1.27, 0.83];
    // (from 1e26 on, rounding x in the heavy row costs more than the tolerance here)
    for k in 8..=25 {
        let q = Problem { p: 4, a: &a, b: &[1.0, 2.23, 0.35, -0.59, -0.35], w: &[10f64.powi(k), 1.0, 1.0, 1.0, 1.0], l: &[0.0; 4], ..Default::default() };
        let s = go(&q);
        assert!(s.status == Status::Optimal && (s.objective - 3.48386343692).abs() < 1e-7, "10^{k}: {} {:?}", s.objective, s.x);
        // the bound's multiplier is what the gradient leaves there, however small beside the heavy column
        assert!(s.multipliers.lower[1] > 0.0);
    }
}

#[test]
fn small_ratios_alone_are_not_optimal() {
    // Condition 1e17: the exact minimum 2.22673 needs differences that the factor of A can't see. The point found has 18.1
    // and four ratios of 3e-12 at most; it used to be called optimal.
    let (a, l) = (powers(5, 2014..=2020), [0.0, -INF, -INF, -INF, -INF, -INF]);
    let q = Problem { p: 6, a: &a, b: &[-2.32, 0.2, 7.73, 4.86, 1.83, 1.37, -1.08], w: &[3.0, 4.0, 2.0, 5.0, 5.0, 2.0, 1.0], l: &l, ..Default::default() };
    let s = go(&q);
    assert!(s.status == Status::NotConverged(Reason::Tolerance) || value(&q, &s.x) < 2.3, "{} {:?}", value(&q, &s.x), s.ratios);
}

#[test]
fn the_objective_with_weights() {
    let d = 2f64.powi(-46);
    let a = [1.0, 1.0, 1.0, 1.0 + d, 1.0, 1.0 - d];
    let q = Problem { p: 2, a: &a, b: &[1.0, 1.0, 0.0], w: &[2.0; 3], ..Default::default() };
    let s = go(&q);
    assert!((s.objective / value(&q, &s.x) - 1.0).abs() < 1e-14, "{} {}", s.objective, value(&q, &s.x));
    // and s^2: columns (1, 1 + d t), so the fit is the straight line in t whatever d is
    let d = 2f64.powi(-32);
    let (t, b) = ([0.0, 1.0, 2.0, 3.0, 5.0], [1.0, -1.0, 2.0, 0.5, 1.5]);
    let a: Vec<f64> = t.iter().flat_map(|t| [1.0, 1.0 + d * t]).collect();
    let s = solve(&Problem { p: 2, a: &a, b: &b, w: &[3.0; 5], ..Default::default() }, &Options { stats: true, max_changes: None }, &|| false).unwrap();
    let (mt, mb) = (t.iter().sum::<f64>() / 5.0, b.iter().sum::<f64>() / 5.0);
    let (tt, tb, bb) = t.iter().zip(&b).fold((0.0, 0.0, 0.0), |(x, y, z), (t, b)| (x + (t - mt).powi(2), y + (t - mt) * (b - mb), z + (b - mb).powi(2)));
    let ssr = 3.0 * (bb - tb * tb / tt);
    let got = s.stats.unwrap().unwrap();
    assert!((got.s2 * 3.0 / ssr - 1.0).abs() < 1e-11 && (got.ssr / ssr - 1.0).abs() < 1e-11, "{} {ssr}", got.ssr);
}

#[test]
fn statistics_out_of_range_are_refused() {
    for (s, ok) in [(1e-200, false), (1e200, false), (1e-100, true), (1e100, true)] {
        let a = [s, 0.0, s, s, s, 2.0 * s, s, 3.0 * s];
        let q = Problem { p: 2, a: &a, b: &[1.0, 2.0, 4.0, 3.0], ..Default::default() };
        assert_eq!(solve(&q, &Options { stats: true, max_changes: None }, &|| false).err(), if ok { None } else { Some(Error::Range) }, "{s:e}");
        assert_eq!(go(&q).status, Status::Optimal);
    }
}

#[test]
fn a_solution_whose_products_underflow_is_out_of_range() {
    for (s, ok) in [(1e-300, false), (1e-320, false), (1e-200, true)] {
        let a = [s, 0.0, 0.0, s, s, s];
        let q = Problem { p: 2, a: &a, b: &[1.0, 2.0, 3.0], e: &[1.0, 1.0], f: &[2.0], g: &[1.0, -1.0], h: &[-5.0], l: &[-9.0; 2], u: &[9.0; 2], ..Default::default() };
        match solve(&q, &Options::default(), &|| false) {
            Ok(t) => assert!(ok && t.status == Status::Optimal, "{s:e} {:?}", t.status),
            Err(e) => assert!(!ok && e == Error::Range),
        }
    }
}

#[test]
fn the_shared_tails_at_the_ends() {
    use tails::{f_sf, ln_gamma};
    assert!(f_sf(1.0, 0.0, 1.0).is_nan());
    assert!((f_sf(1.0, 1e6, 1e6) - 0.5).abs() < 1e-8);
    for x in [-1.0, 0.0, f64::NAN, -1e17, -INF] {
        assert!(ln_gamma(x).is_nan());
    }
}

#[test]
fn the_cap_is_never_exceeded() {
    let mut s = 88172645463325252u64;
    let mut r = move |k: u64| {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        (s >> 20) % k
    };
    for i in 0..60_000 {
        let p = 1 + r(4) as usize;
        let (n, me, mg) = (r(5) as usize, r(3) as usize, r(6) as usize);
        let mut v = |k: usize| -> Vec<f64> { (0..k).map(|_| r(5) as f64 - 2.0).collect() };
        let (a, b, e, f, g, h, l) = (v(n * p), v(n), v(me * p), v(me), v(mg * p), v(mg), v(p));
        let u: Vec<f64> = l.iter().zip(v(p)).map(|(l, d)| l + d.abs()).collect();
        let cap = i % 4;
        let q = Problem { p, a: &a, b: &b, e: &e, f: &f, g: &g, h: &h, l: &l, u: &u, ..Default::default() };
        let t = solve(&q, &Options { stats: false, max_changes: Some(cap) }, &|| false).unwrap();
        assert!(t.iterations <= cap, "{} changes, cap {cap}", t.iterations);
    }
}

// ---- round 3 ----

#[test]
fn a_direction_that_a_maps_to_nearly_nothing() {
    // (1, 0, 1; 0, -1, d), x2, x3 >= 0: x = (-1/d, 0, 1/d) has objective 0; 1/2 was returned from d = 2^-50 on
    for k in 10..=52 {
        let d = 2f64.powi(-k);
        for (a, b) in [(vec![1.0, 0.0, 1.0, 0.0, -1.0, d], vec![0.0, 1.0]), ([&[1.0, 0.0, 1.0, 0.0, -1.0, d][..], &[0.0; 9][..]].concat(), vec![0.0, 1.0, 0.0, 0.0, 0.0])] {
            let s = go(&Problem { p: 3, a: &a, b: &b, l: &[-INF, 0.0, 0.0], ..Default::default() });
            assert!(s.objective < 1e-9 || s.status == Status::NotConverged(Reason::Tolerance), "2^-{k}: {:?} {}", s.status, s.objective);
            assert!(k > 30 || s.status == Status::Optimal);
        }
    }
    let a = [0.1769385609801943, -0.38824357784596397, 0.17693856098339772, 0.4693816333830997, 0.4388987311781426, 0.469381633390443];
    let s = go(&Problem { p: 3, a: &a, b: &[0.7581274641895404, -1.6815832774521002], l: &[-INF, 0.0, 0.0], ..Default::default() });
    assert!(s.objective < 1e-6 || s.status == Status::NotConverged(Reason::Tolerance), "{:?} {}", s.status, s.objective);
    // no constraint at all: a direction shortened by 2^-104, below what doubled precision can tell from 0
    let e = f64::EPSILON;
    let s = go(&Problem { p: 2, a: &[1.0 + e, 1.0, 1.0, 1.0 - e], b: &[1.0, -1.0], ..Default::default() });
    assert_eq!(s.status, Status::NotConverged(Reason::Tolerance));
}

#[test]
fn rows_of_a_that_nearly_depend_on_the_constraints() {
    // A is a combination of the rows of G but for the rounding of its decimals: the minimum is 0, at |x| = 2e17
    let (a, b) = ([0.88, 0.23, 0.5], [2.01]);
    let g = [-3.0, -1.0, -3.0, -1.0, 0.0, 1.0];
    let both = [-3.0, -1.0, -3.0, -1.0, 0.0, 1.0, 3.0, 1.0, 3.0, 1.0, 0.0, -1.0];
    let q = Problem { p: 3, a: &a, b: &b, ..Default::default() };
    for s in [go(&Problem { g: &g, h: &[0.0; 2], ..q }), go(&Problem { g: &both, h: &[0.0; 4], ..q }), go(&Problem { e: &g, f: &[0.0; 2], ..q })] {
        assert_eq!(s.status, Status::NotConverged(Reason::Tolerance), "{}", s.objective);
    }
    // where the dependence is exact (A = -g1/4 - g2/4), 0 is the minimum's place, and the answer stands
    let s = go(&Problem { a: &[1.0, 0.25, 0.5], b: &[2.0], g: &g, h: &[0.0; 2], ..q });
    assert!(s.status == Status::Optimal && s.objective == 2.0, "{:?} {}", s.status, s.objective);
}

#[test]
fn exact_dependence_in_a_is_no_reason_to_refuse() {
    // three groups with all their dummies and a constant; the fit is the group means 2, 5, 9
    let a = [1.0, 1.0, 0.0, 0.0, 1.0, 1.0, 0.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 0.0, 1.0, 1.0, 0.0, 0.0, 1.0];
    let q = Problem { p: 4, a: &a, b: &[1.0, 3.0, 4.0, 6.0, 8.0, 10.0], ..Default::default() };
    for s in [go(&q), go(&Problem { l: &[0.0; 4], ..q }), go(&Problem { g: &[0.0, 1.0, 1.0, 1.0], h: &[0.0], ..q })] {
        assert!(s.status == Status::Optimal && s.unique == Unique::PossiblyNotUnique && (s.objective - 3.0).abs() < 1e-13, "{:?} {}", s.status, s.objective);
    }
}

#[test]
fn a_side_that_scaling_would_lose_is_refused() {
    let one = [1.0];
    let tiny = [1e-170];
    let q = Problem { p: 1, a: &one, b: &[1e300], ..Default::default() };
    let t = Problem { a: &tiny, b: &[-1e170], ..q };
    let refused = [
        Problem { e: &one, f: &one, ..t },
        Problem { g: &one, h: &one, ..t },
        Problem { b: &[1e170], l: &[2.0], u: &one, ..t },
        Problem { l: &[1e-30], u: &[0.0], ..q },
        Problem { g: &[0.0], h: &[1e-30], ..q },
        Problem { e: &[0.0], f: &[1e-30], ..q },
    ];
    for q in refused {
        assert_eq!(solve(&q, &Options::default(), &|| false).err(), Some(Error::Range), "{q:?}");
    }
    // a side that stays exact is no reason: 2^-30 beside 2^990
    let s = go(&Problem { b: &[2f64.powi(990)], l: &[2f64.powi(-30)], ..q });
    assert_eq!((s.status, s.x), (Status::Optimal, vec![2f64.powi(990)]));
}

#[test]
fn a_coefficient_that_scaling_would_lose_is_refused() {
    let refused = [
        // (0, 3e150) is feasible: without the coefficient 1e150 it was called infeasible
        Problem { p: 2, a: &[2.0, 0.0, 0.0, 2e300], b: &[0.0; 2], e: &[2e300, 1e150], f: &[3e300], u: &[2e-100, INF], ..Default::default() },
        Problem { p: 2, a: &[2.0, 0.0, 0.0, 2e300], b: &[0.0; 2], g: &[2e300, 1e150], h: &[3e300], u: &[2e-100, INF], ..Default::default() },
        // x = (-1e100, 1e100) has objective 0; 1/2 was returned
        Problem { p: 2, a: &[1e300, 1e300, 0.0, 1e-100], b: &[0.0, 1.0], ..Default::default() },
    ];
    for q in refused {
        assert_eq!(solve(&q, &Options::default(), &|| false).err(), Some(Error::Range), "{q:?}");
    }
}

#[test]
fn an_objective_within_the_range_is_not_infinite() {
    // (1/2) 1e-16, in units in which its square root is above 1e160
    let s = go(&Problem { p: 1, a: &[-3e8], b: &[-3e-170], g: &[-3e8], h: &[1e-8], ..Default::default() });
    assert!(s.status == Status::Optimal && (s.objective / 5e-17 - 1.0).abs() < 1e-14, "{}", s.objective);
}

#[test]
fn a_stop_where_hidden_directions_are_looked_for() {
    let d = 2f64.powi(-45);
    let a: Vec<f64> = (0..40).flat_map(|i| [1.0, 1.0 + d * f64::from(i), f64::from(i % 3), 1.0 + f64::from(i % 3)]).collect();
    let b: Vec<f64> = (0..40).map(|i| f64::from(i * i % 7)).collect();
    let q = Problem { p: 4, a: &a, b: &b, l: &[-INF, -INF, 0.0, 0.0], ..Default::default() };
    // and where the exact rank decides on a step or on a certificate
    let dummies: Vec<f64> = (0..36).flat_map(|k| (0..16).map(move |t| f64::from(u8::from(t == 0 || t == 1 + k / 12 || t == 4 + k % 12)))).collect();
    let y: Vec<f64> = (0..36).map(|k| f64::from((k / 12) * (k % 12) % 7)).collect();
    let rows = Problem { p: 3, a: &unit(3), b: &[0.0; 3], e: &[1.0, 2.0, -3.0, 10.0, 20.0, -30.0], f: &[5e-17, 0.0], ..Default::default() };
    for q in [q, Problem { p: 16, a: &dummies, b: &y, ..Default::default() }, rows] {
        let count = std::cell::Cell::new(0);
        let ask = |stop: usize| {
            count.set(0);
            solve(&q, &Options::default(), &|| {
                count.set(count.get() + 1);
                count.get() == stop
            })
        };
        ask(0).unwrap();
        for k in 1..=count.get() {
            assert_eq!(ask(k).err(), Some(Error::Cancelled));
            assert_eq!(count.get(), k);
        }
    }
}

/// p x p, the unit matrix.
fn unit(p: usize) -> Vec<f64> {
    (0..p * p).map(|k| f64::from(u8::from(k % (p + 1) == 0))).collect()
}

#[test]
fn a_vertex_where_a_bound_follows_from_equalities_is_feasible() {
    // E x = f has the one solution given, and a bound that holds there with equality is a combination of rows of E with
    // side 0: the multiplier 1e-19 that rounding left on the third row was taken for a proof that there is no point at all
    let cases: [([f64; 9], [f64; 3], [f64; 3]); 3] = [
        ([-2.0, 1.0, -1.0, -1.0, -2.0, 2.0, 2.0, -1.0, -3.0], [0.0, -5.0, 0.0], [1.0, 2.0, 0.0]),
        ([2.0, 2.0, -2.0, 3.0, -1.0, -2.0, 2.0, 3.0, -2.0], [0.0, 1.0, 0.0], [1.0, 0.0, 1.0]),
        ([2.0, -3.0, 1.0, -1.0, 1.0, -3.0, -2.0, 2.0, 2.0], [-1.0, 0.0, 0.0], [1.0, 1.0, 0.0]),
    ];
    let one = unit(3);
    for (e, f, x) in cases {
        let q = Problem { p: 3, a: &one, b: &[1.0; 3], e: &e, f: &f, ..Default::default() };
        for q in [Problem { l: &[0.0; 3], ..q }, Problem { l: &[0.0; 3], u: &[3.0; 3], ..q }, Problem { g: &one, h: &[0.0; 3], ..q }, Problem { a: &[], b: &[], l: &[0.0; 3], ..q }] {
            let s = go(&q);
            assert_eq!(s.status, Status::Optimal, "{q:?}");
            assert!(s.x.iter().zip(&x).all(|(s, x)| (s - x).abs() < 1e-14), "{:?}", s.x);
        }
    }
}

#[test]
fn integer_problems_with_a_known_point_are_never_infeasible() {
    // sides computed from an integer point >= 0. (The code of round 4 calls 7 of these 20 000 infeasible)
    let mut s = 0x2545_f491_4f6c_dd1du64;
    let mut below = |k: u64| {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        ((s >> 20) % k) as i32
    };
    for k in 0..20_000 {
        let p = 2 + below(5) as usize;
        let (me, mg) = if k % 2 == 0 { (p, 0) } else { (1 + below(p as u64) as usize, below(4) as usize) };
        let x: Vec<f64> = (0..p).map(|_| f64::from((below(5) - 2).max(0))).collect();
        let m: Vec<f64> = (0..(me + mg) * p).map(|_| f64::from(below(7) - 3)).collect();
        let sides: Vec<f64> = m.chunks(p).map(|r| r.iter().zip(&x).map(|(a, b)| a * b).sum()).collect();
        let r = go(&Problem { p, a: &unit(p), b: &vec![1.0; p], e: &m[..me * p], f: &sides[..me], g: &m[me * p..], h: &sides[me..], l: &vec![0.0; p], ..Default::default() });
        assert_ne!(r.status, Status::Infeasible, "{x:?} {m:?}");
    }
}

#[test]
fn a_bound_that_holds_up_to_rounding_is_active() {
    // x = (0, 3), computed as (-2e-31, 3): written as a bound the constraint was missing from the list, as a row it was there
    let q = Problem { p: 2, a: &[1.0, 0.0, 0.0, 1.0], b: &[1.0; 2], e: &[-3.0, 3.0, -1.0, -1.0], f: &[9.0, -3.0], ..Default::default() };
    assert_eq!(go(&Problem { u: &[0.0, INF], ..q }).active, [Active::Upper(0)]);
    assert_eq!(go(&Problem { g: &[-1.0, 0.0], h: &[0.0], ..q }).active, [Active::Row(0)]);
    // a row with a slack of 1e-11, where 2e-14 is allowed, was listed
    assert_eq!(go(&Problem { e: &[], f: &[], b: &[1.0, 1.0 - 1e-11], g: &[1.0, -1.0], h: &[0.0], ..q }).active, []);
}

#[test]
fn sides_that_are_rounded_are_no_contradiction() {
    // both hold at a point known on paper, and miss each other by the rounding of the sides, 1e-17 of them. Where the
    // combination vanished exactly, any gap counted as a proof
    let q = Problem { p: 3, a: &[-3.0, -1.0, 2.0], b: &[4.0], e: &[-3.0, 0.0, -3.0, -2.0, 1.0, -2.0], f: &[-1.2000000000000002e-07, -8e-08], g: &[0.0, -3.0, 0.0], h: &[0.0], l: &[1e-8, -INF, 2e-8], ..Default::default() };
    let s = go(&q);
    // (x2 = 0 follows from E up to 1e-17 of the solution, more than a row of its own terms is allowed: no answer is right too)
    assert!(s.status != Status::Infeasible, "{s:?}");
    assert!(s.x[1].abs() < 1e-20 && (s.x[0] + s.x[2] - 4e-8).abs() < 1e-20, "{:?}", s.x);
    let q = Problem { p: 2, a: &[0.0, -2.0, -3.0, 2.0, 1.0, 0.0], b: &[0.0, -4.0, 1.0], e: &[-30.0, -20.0, 10.0, 10.0], f: &[-9.000000000000002, 3.0000000000000004], g: &[0.0, 20.0, 20.0, -10.0], h: &[0.0, 5.000000000000001], l: &[0.30000000000000004, -INF], ..Default::default() };
    let s = go(&q);
    assert!(s.status == Status::Optimal && (s.x[0] - 0.3).abs() < 1e-15 && s.x[1].abs() < 1e-15, "{s:?}");
}

// ---- round 6 ----

#[test]
fn a_row_without_a_side_changes_nothing() {
    // -x1 = -1 and x1 = -1 contradict each other. A row with the side -infinity and a coefficient of 1e20 made that `Optimal`
    let e = [-1.0, 0.0, 1.0, 0.0, 0.0, 1.0];
    let q = Problem { p: 2, a: &[-1.0, 0.0], b: &[0.0], e: &e, f: &[-1.0, -1.0, 3.0], h: &[-INF], ..Default::default() };
    for c in [1e17, 1e18, 1e20, 1e300] {
        assert_eq!(go(&Problem { g: &[1.0, c], ..q }).status, Status::Infeasible, "{c:e}");
    }
    assert_eq!(go(&Problem { g: &[1.0, 1e10], f: &[-1.0, -1.0, 1e10], ..q }).status, Status::Infeasible);
    // the minimum by hand: (0, 0, -2, 1), objective 24; (1, 1, 1, 1) with a constraint broken by 4 was returned
    let g = [1.0, -2.0, -1.0, 0.0, 2.0, 0.0, -1.0, 0.0, -2.0, 1.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1e25];
    let q = Problem { p: 4, a: &[2.0, 0.0, -2.0, 0.0], b: &[0.0], w: &[3.0], e: &[1.0, 1.0, -2.0, 0.0, 2.0, -1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0], f: &[4.0, -2.0, 1.0], g: &g, h: &[2.0, -1.0, -1.0, -INF], l: &[0.0, 0.0, -2.0, -INF], u: &[INF, 1.0, INF, INF] };
    let s = go(&q);
    assert!(s.status == Status::Optimal && (s.objective - 24.0).abs() < 1e-12 && s.x.iter().zip([0.0, 0.0, -2.0, 1.0]).all(|(x, y)| (x - y).abs() < 1e-14), "{s:?}");
    // entries that can't be scaled together, in a row that says nothing; and the answer is the same as without it, field by field
    let q = Problem { p: 2, a: &[1.0, 0.0], b: &[0.0], e: &[0.0, 1.0], f: &[1.0], ..Default::default() };
    let without = go(&Problem { g: &[1.0, 0.0], h: &[-3.0], ..q });
    assert_eq!((without.status, &without.x[..], &without.active[..]), (Status::Optimal, &[0.0, 1.0][..], &[][..]));
    for row in [[0.0, 1e20], [1e300, 1e-300], [1.0, 1e25]] {
        let s = go(&Problem { g: &[&[1.0, 0.0][..], &row].concat(), h: &[-3.0, -INF], ..q });
        assert_eq!((s.status, s.x, s.active, s.multipliers.m, s.unique, s.ratios, s.iterations), (without.status, without.x.clone(), vec![], without.multipliers.m.clone(), without.unique, without.ratios, without.iterations));
        assert_eq!(s.multipliers.v, [0.0, 0.0]);
    }
    // nor does it stand against the statistics
    let ask = |g: &[f64], h: &[f64]| solve(&Problem { p: 1, a: &[1.0; 3], b: &[1.0, 2.0, 6.0], g, h, ..Default::default() }, &Options { stats: true, max_changes: None }, &|| false).unwrap().stats.unwrap();
    assert_eq!((ask(&[1.0], &[-INF]).unwrap().s2, ask(&[1.0], &[-9.0]).unwrap_err()), (7.0, NoStats::Inequalities));
}

#[test]
fn a_large_column_does_not_hide_a_contradiction() {
    // the same contradiction beside a column of 1e20 in A, or in a row that is far from its side: x = (1, 3) was `Optimal`
    let q = Problem { p: 2, a: &[-1.0, 0.0, 0.0, 1e20], b: &[0.0, 3e20], e: &[-1.0, 0.0, 1.0, 0.0, 0.0, 1.0], f: &[-1.0, -1.0, 3.0], ..Default::default() };
    assert_eq!(go(&q).status, Status::Infeasible);
    assert_eq!(go(&Problem { a: &[-1.0, 0.0], b: &[0.0], g: &[1.0, 1e20], h: &[-1e30], ..q }).status, Status::Infeasible);
    // a bound and a row with slack 3 were listed as active
    let q = Problem { a: &[1.0, 0.0, 0.0, 1e20], e: &[], f: &[], ..q };
    assert_eq!(go(&Problem { l: &[-3.0, -INF], u: &[3.0, INF], ..q }).active, []);
    assert_eq!(go(&Problem { g: &[1.0, 0.0], h: &[-3.0], ..q }).active, []);
}

#[test]
fn sides_that_are_nothing_but_rounding_are_no_contradiction() {
    // (2, 2, 2) and (1, 1) meet these exactly; "infeasible" was returned
    let e = [0.1, 0.2, -0.3, 10.0, 20.0, -30.0];
    let a = Problem { p: 3, a: &unit(3), b: &[1.0, 2.0, 4.0], e: &e, f: &[0.1 + 0.2 - 0.3, 0.0], ..Default::default() };
    let s = go(&a);
    // by hand: b less (its part along (1, 2, -3)) = (1.5, 3, 2.5), objective 7/4
    assert!(s.status == Status::Optimal && (s.objective - 1.75).abs() < 1e-14 && s.x.iter().zip([1.5, 3.0, 2.5]).all(|(x, y)| (x - y).abs() < 1e-14), "{s:?}");
    let b = Problem { p: 2, a: &unit(2), b: &[1.0; 2], e: &[1.0, -1.0, 0.3, -0.30000000000000004], f: &[0.0, -5.551115123125783e-17], ..Default::default() };
    let s = go(&b);
    assert!(s.status == Status::Optimal && s.objective < 1e-30, "{s:?}");
    // with b = 0, or no data at all, nothing says how large x is: no answer is right, "infeasible" isn't
    for q in [Problem { b: &[0.0; 3], ..a }, Problem { a: &[], b: &[], ..a }, Problem { b: &[0.0; 2], ..b }, Problem { b: &[1e-17, 0.0], ..b }, Problem { a: &[], b: &[], ..b }] {
        assert_ne!(go(&q).status, Status::Infeasible, "{q:?}");
    }
    // integers: 10 times the first row is the second, exactly, so there is no point; but one within rounding, where b gives a size
    let q = Problem { e: &[1.0, 2.0, -3.0, 10.0, 20.0, -30.0], f: &[5e-17, 0.0], ..a };
    assert_eq!((go(&q).status, go(&Problem { b: &[0.0; 3], ..q }).status), (Status::Optimal, Status::Infeasible));
    // 3 and 7 times one row: the multipliers 1 and -3/7 or -7/3 are rounded, so only the exact rank shows that there is no point
    let q = Problem { e: &[3.0, 6.0, -9.0, 7.0, 14.0, -21.0], f: &[5e-17, 0.0], b: &[0.0; 3], ..a };
    assert_eq!(go(&q).status, Status::Infeasible);
    // an ordinary contradiction in decimals, which vanishes only up to rounding, is one
    let s = go(&Problem { f: &[0.5, 40.0], ..a });
    assert!(s.status == Status::Infeasible && s.certificate.is_some_and(|c| c.radius > 1e13));
}

#[test]
fn dummies_of_two_factors_with_a_constant() {
    // one observation per cell, the constant and all dummies: the fit is row mean + column mean - mean. 16 of these 121 had no
    // answer: the rounding of the factor passed for rank
    for r in 2..=12usize {
        for c in 2..=12usize {
            let p = 1 + r + c;
            let y = |i: usize, j: usize| (i * j % 7) as f64;
            let a: Vec<f64> = (0..r * c).flat_map(|k| (0..p).map(move |t| f64::from(u8::from(t == 0 || t == 1 + k / c || t == 1 + r + k % c)))).collect();
            let b: Vec<f64> = (0..r * c).map(|k| y(k / c, k % c)).collect();
            let mean = b.iter().sum::<f64>() / b.len() as f64;
            let rows: Vec<f64> = (0..r).map(|i| (0..c).map(|j| y(i, j)).sum::<f64>() / c as f64).collect();
            let cols: Vec<f64> = (0..c).map(|j| (0..r).map(|i| y(i, j)).sum::<f64>() / r as f64).collect();
            let want = (0..r * c).map(|k| (b[k] - rows[k / c] - cols[k % c] + mean).powi(2)).sum::<f64>() / 2.0;
            let s = go(&Problem { p, a: &a, b: &b, ..Default::default() });
            assert!(s.status == Status::Optimal && (s.objective - want).abs() <= 1e-12 * (1.0 + want), "{r} x {c}: {:?} {} {want}", s.status, s.objective);
            assert!(s.unique == Unique::PossiblyNotUnique && s.x.iter().all(|x| x.abs() < 10.0));
        }
    }
}

#[test]
fn bounds_that_are_tiny_after_scaling_still_contradict() {
    // "internal error" was returned: the gap, near 2^-1021 after scaling, was lost in the allowance for underflow
    let q = Problem { p: 1, a: &[0.0, 2.0], b: &[9e307, 0.0], l: &[1.0000000000000002], u: &[-1.0], ..Default::default() };
    let s = go(&q);
    let c = s.certificate.unwrap();
    assert_eq!((s.status, c.radius, c.gap / c.multipliers.lower[0], c.multipliers.lower == c.multipliers.upper), (Status::Infeasible, INF, 2.0, true));
}

#[test]
fn bounds_at_the_end_of_the_range_do_not_panic() {
    // A x is no double; a NaN in the point went on into a comparison that panics
    let m = -1.7e308;
    assert_eq!(solve(&Problem { p: 2, a: &[m, 0.0], b: &[m], l: &[m, m], u: &[m, 0.0], ..Default::default() }, &Options::default(), &|| false).err(), Some(Error::Range));
}

// ---- before the merge ----

#[test]
fn the_ratios_are_those_of_the_x_returned() {
    // x1 = f / E11 is subnormal beside x2 = 1. Where rounding it breaks the row by more than the tolerance (exact violation ratios
    // 7.9e-9, 5.1e-9, 1.2e-9) the answer was `Optimal`
    let eye = Problem { p: 2, a: &[0.0, 1.0], b: &[1.0], ..Default::default() };
    let ask = |q: &Problem| solve(q, &Options::default(), &|| false);
    for (e, f) in [(1.7e308, 1e-14), (1.7e308, 1e-13), (1e307, 1e-15)] {
        assert_eq!(ask(&Problem { e: &[e, 0.0], f: &[f], ..eye }).err(), Some(Error::Range), "{e:e} {f:e}");
    }
    assert_eq!(ask(&Problem { g: &[1.7e308, 0.0], h: &[1e-13], ..eye }).err(), Some(Error::Range));
    // the row of G with side 1e-14 has a slack of 0.8 % after rounding: it holds, and isn't active
    let s = ask(&Problem { g: &[1.7e308, 0.0], h: &[1e-14], ..eye }).unwrap();
    assert_eq!((s.status, s.active, s.ratios.violation), (Status::Optimal, vec![], 0.0));
    // a loss within the tolerance is told: 50 digits, `ratios` in check/certcheck.py
    let near = |got: f64, want: f64| assert!((got / want - 1.0).abs() < 1e-10, "{got:e} {want:e}");
    let s = ask(&Problem { e: &[1e300, 0.0], f: &[1e-20], ..eye }).unwrap();
    assert_eq!((s.status, s.x), (Status::Optimal, vec![1e-320, 1.0]));
    near(s.ratios.violation, 1.1132817316876102e-17);
    let s = ask(&Problem { p: 2, a: &[1.7e308, 0.0, 0.0, 1.0], b: &[1e-14, 1.0], ..Default::default() }).unwrap();
    assert_eq!((s.status, s.x), (Status::Optimal, vec![6e-323, 1.0]));
    near(s.ratios.stationarity, 7.893917516142915e-17);
}

#[test]
fn an_exact_contradiction_with_tiny_sides_may_lose_its_answer() {
    // SPEC.md, "NotConverged": a known limit, and never a wrong answer
    let e = [3.0, 3.0, 0.0, 2.0, -3.0, -3.0, 2.0, 3.0];
    for (k, status) in [(0, Status::Infeasible), (10, Status::Infeasible), (20, Status::Infeasible), (30, Status::NotConverged(Reason::Tolerance))] {
        let by = |v: [f64; 4]| v.map(|x| x * 2f64.powi(-k));
        let (f, l, u) = (by([3.0, -2.0, 0.0, 0.0]), by([0.0, -5.0, -4.0, -3.0]), by([3.0, -2.0, -1.0, 0.0]));
        assert_eq!(go(&Problem { p: 4, e: &e, f: &f[..2], l: &l, u: &u, ..Default::default() }).status, status, "2^-{k}");
    }
}

#[test]
fn rows_that_are_parallel_but_for_the_rounding_of_their_decimals() {
    // 9 times the first row is the second on paper. As doubles they cross in one point, of size 1e8 for the first pair of sides
    // (which contradict each other on paper) and 0 for the second; there the nearest point to b on the line is returned:
    // b - (b'e / e'e) e, e = (7.1, 6.1), b = (-5, -2)
    let q = Problem { p: 2, a: &[1.0, 0.0, 0.0, 1.0], b: &[0.0; 2], ..Default::default() };
    assert_eq!(go(&Problem { e: &[3.4, 7.4, 30.6, 66.6], f: &[3.5, 31.500001], ..q }).status, Status::Infeasible);
    let s = go(&Problem { b: &[-5.0, -2.0], e: &[7.1, 6.1, 63.9, 54.9], f: &[0.0; 2], ..q });
    let t = -47.7 / 87.62;
    assert!((s.x[0] - (-5.0 - 7.1 * t)).abs() < 1e-14 && (s.x[1] - (-2.0 - 6.1 * t)).abs() < 1e-14, "{:?}", s.x);
    assert_eq!((s.status, s.unique, s.dependent_equalities.len()), (Status::Optimal, Unique::Unique, 1));
}

#[test]
fn a_side_is_refused_where_scaling_makes_it_subnormal_and_loses_digits() {
    for (l, b, ok) in [(1e-300, 1e5, true), (1e-300, 1e50, false), (1e-304, 1.0, true), (1e-304, 1e5, false), (2f64.powi(-1022), 2f64.powi(50), true)] {
        let r = solve(&Problem { p: 1, a: &[1.0], b: &[b], l: &[l], ..Default::default() }, &Options::default(), &|| false);
        assert!(if ok { r.is_ok_and(|s| s.x == [b]) } else { r.err() == Some(Error::Range) }, "{l:e} {b:e}");
    }
}
