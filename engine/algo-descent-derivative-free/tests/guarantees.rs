//! What SPEC.md promises about statuses, results and limits, on the cases where an earlier version broke it.
//! Expected values: exact by hand (the reason stands at each test) unless a comment says otherwise.
use sagebrush_dfo::*;
use std::cell::Cell;

fn no() -> bool {
    false
}
fn at(x0: &[f64]) -> Problem<'_> {
    Problem { x0, ..Default::default() }
}
fn near(a: &[f64], b: &[f64], tol: f64) {
    assert!(a.len() == b.len() && a.iter().zip(b).all(|(p, q)| (p - q).abs() <= tol), "{a:?} is not {b:?}");
}
fn traced() -> Common {
    Common { trace: 5000, ..Default::default() }
}
fn any(m: usize, f: &mut dyn FnMut(&[f64]) -> f64, p: &Problem<'_>, common: Common, cancel: &dyn Fn() -> bool) -> Result<Outcome, Error> {
    match m {
        0 => nelder_mead(f, p, &NelderMeadOptions { common, ..Default::default() }, cancel),
        1 => pattern_search(f, p, &Default::default(), &PatternOptions { common, ..Default::default() }, cancel).map(|r| r.outcome),
        2 => powell(f, p, &PowellOptions { common, ..Default::default() }, cancel),
        3 => minimize_quadratic(f, p, &QuadraticOptions { common, ..Default::default() }, cancel),
        4 => minimize_constrained(&mut |x, _| f(x), 0, 0, p, &LinearOptions { common, ..Default::default() }, cancel),
        _ => least_squares(&mut |x, r| r[0] = f(x), 1, p, &LinearOptions { common, ..Default::default() }, cancel),
    }
}

/// Nearest points of polyhedra.  Each expected point satisfies the KKT conditions of the projection in fractions:
/// target - x is a nonnegative combination of the rows that x meets with equality.
#[test]
fn edges_are_not_lost_to_rounding() {
    let inf = f64::INFINITY;
    let row = |r: &[[f64; 3]]| r.iter().map(|v| v.to_vec()).collect::<Vec<_>>();
    // (3, -2/5, 4/5) = 2/5 (2, -1, 2) + 11/10 (2, 0, 0)
    let first = (row(&[[2.0, -1.0, 2.0], [2.0, 0.0, 0.0]]), vec![0.0; 2], [0.0; 3], [inf; 3], [3.0, 2.0, 2.0], [0.0, 2.4, 1.2], 9.8);
    // The same with x <= 0 as a bound: (3, -2/5, 4/5) = 2/5 (2, -1, 2) + 11/5 (1, 0, 0)
    let bound = (row(&[[2.0, -1.0, 2.0]]), vec![0.0], [0.0; 3], [0.0, inf, inf], [3.0, 2.0, 2.0], [0.0, 2.4, 1.2], 9.8);
    // The rows leave the line (0, -t, -t), t >= 0; the nearest point to (0, -1, -2) is t = 3/2.
    let line = row(&[[1.0, -1.0, 1.0], [1.0, 1.0, -1.0], [-1.0, 1.0, 0.0], [-1.0, 0.0, 0.0], [0.0, 1.0, -1.0]]);
    let line = (line, vec![0.0; 5], [0.0; 3], [inf; 3], [0.0, -1.0, -2.0], [0.0, -1.5, -1.5], 0.5);
    // Away from the origin: (1/2, -1/2, 2) = (1, 0, 2) + 1/2 (-1, -1, 0) is met by the rows (1, 0, 2) and x = y.
    let far = row(&[[1.0, 0.0, 2.0], [1.0, 2.0, -2.0], [2.0, 1.0, 2.0], [1.0, -1.0, 1.0], [-1.0, 1.0, 0.0]]);
    let far = (far, vec![3.0, 1.0, 5.0, 1.0, 0.0], [1.0; 3], [inf; 3], [-1.0, -2.0, 3.0], [-1.5, -1.5, 1.0], 4.5);
    // The rows leave (0, 0, t), t >= 0.
    let axis = row(&[[0.0, 2.0, -2.0], [2.0, -2.0, 0.0], [1.0, 2.0, 0.0], [-2.0, 1.0, 0.0]]);
    let axis = (axis, vec![0.0; 4], [0.0; 3], [inf; 3], [-3.0, -2.0, 3.0], [0.0, 0.0, 3.0], 13.0);
    for (a, b, x0, hi, z, x, f) in [first, bound, line, far, axis] {
        for directions in [Directions::Coordinate, Directions::Halton] {
            let mut g = |x: &[f64]| x.iter().zip(&z).map(|(p, q)| (p - q) * (p - q)).sum::<f64>();
            let p = Problem { x0: &x0, upper: Some(&hi), ..Default::default() };
            let c = LinearConstraints { a: a.clone(), b: b.clone() };
            let r = pattern_search(&mut g, &p, &c, &PatternOptions { common: traced(), directions, ..Default::default() }, &no).unwrap();
            assert_eq!((r.outcome.status, r.conforming), (Status::Converged, true), "{z:?} {directions:?}");
            near(&r.outcome.x, &x, 5e-6);
            near(&[r.outcome.f], &[f], 1e-9);
            assert!(!r.poll.is_empty());
            for e in &r.outcome.trace {
                assert!(e.x[0] <= hi[0]);
                for (r, b) in a.iter().zip(&b) {
                    let (s, size) = r.iter().zip(&e.x).fold((-b, b.abs()), |(s, t), (p, q)| (s + p * q, t + (p * q).abs()));
                    assert!(s <= 40.0 * f64::EPSILON * size, "{:?}", e.x); // 8 (n + 1) eps, and the rounding here
                }
            }
        }
    }
}

/// The target (-3, -1, 1) itself satisfies all rows (their values are -9, -3, -3, 1), the last one with equality.
/// The run used to end at the iteration limit, creeping by one unit in the last place per iteration.
#[test]
fn no_creeping_along_a_row() {
    let a = vec![vec![2.0, 2.0, -1.0], vec![2.0, -1.0, 2.0], vec![2.0, -2.0, 1.0], vec![-1.0, 2.0, 0.0]];
    let c = LinearConstraints { a, b: vec![3.0, 3.0, 1.0, 1.0] };
    let inf = f64::INFINITY;
    let p = Problem { x0: &[1.0; 3], upper: Some(&[1.0, inf, inf]), ..Default::default() };
    let mut f = |x: &[f64]| (x[0] + 3.0) * (x[0] + 3.0) + (x[1] + 1.0) * (x[1] + 1.0) + (x[2] - 1.0) * (x[2] - 1.0);
    let o = PatternOptions { directions: Directions::Coordinate, ..Default::default() };
    let r = pattern_search(&mut f, &p, &c, &o, &no).unwrap().outcome;
    assert_eq!(r.status, Status::Converged);
    near(&r.x, &[-3.0, -1.0, 1.0], 1e-5);
    // Two more: z meets both rows (2 <= 3, 0 <= 4; 2 <= 3, 2 <= 4), so the minimum is 0 at z.
    for (a, z) in [([[1.0, 2.0, 0.0], [1.0, 1.0, 2.0]], [-2.0, 2.0, 0.0]), ([[1.0, 0.0, 2.0], [1.0, 2.0, 1.0]], [-2.0, 1.0, 2.0])] {
        let c = LinearConstraints { a: a.iter().map(|r| r.to_vec()).collect(), b: vec![3.0, 4.0] };
        let mut f = |x: &[f64]| (0..3).map(|i| (x[i] - z[i]) * (x[i] - z[i])).sum::<f64>();
        let r = pattern_search(&mut f, &at(&[1.0; 3]), &c, &o, &no).unwrap().outcome;
        assert_eq!(r.status, Status::Converged);
        near(&r.x, &z, 1e-5);
    }
}

/// A polytope with 40 rows near the start in R^4: C(40, 3) = 9880 > 2000 choices, so the list of edges is not made.
#[test]
fn converged_means_conforming() {
    let mut s = 1u64;
    let mut rnd = || {
        s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (s >> 11) as f64 / (1u64 << 52) as f64 - 1.0
    };
    let a: Vec<Vec<f64>> = (0..40).map(|_| (0..4).map(|_| rnd()).collect()).collect();
    let mut f = |x: &[f64]| x.iter().map(|v| (v - 0.01) * (v - 0.01)).sum::<f64>();
    for directions in [Directions::Coordinate, Directions::Halton] {
        for (b, step_tol) in [(0.5, 1e-6), (0.5, 0.4), (0.0, 1e-6)] {
            let c = LinearConstraints { a: a.clone(), b: vec![b; 40] };
            let r = pattern_search(&mut f, &at(&[0.0; 4]), &c, &PatternOptions { directions, step_tol, ..Default::default() }, &no).unwrap();
            // With small steps no row is near any more at the end; the flag speaks of that last poll.
            assert_eq!(r.conforming, r.outcome.status == Status::Converged);
            assert_eq!(r.conforming, b == 0.5 && step_tol == 1e-6, "{b} {step_tol}");
        }
    }
}

/// `cancel` is asked for every row in the list of near constraints (here 3000 times the same one) and every direction.
#[test]
fn cancel_is_asked_while_edges_are_listed() {
    let asked = Cell::new(0usize);
    let before = Cell::new(Vec::new());
    let c = LinearConstraints { a: vec![vec![1.0, 1.0]; 3000], b: vec![0.0; 3000] };
    let mut f = |x: &[f64]| {
        let mut v = before.take();
        v.push(asked.get());
        before.set(v);
        x[0] - x[1]
    };
    let ask = || {
        asked.set(asked.get() + 1);
        false
    };
    let o = PatternOptions { common: Common { max_evals: 2, ..Default::default() }, ..Default::default() };
    pattern_search(&mut f, &at(&[0.0, 0.0]), &c, &o, &ask).unwrap();
    let v = before.take();
    assert!(v[1] - v[0] >= 3000, "{v:?}");
}

/// The quotient b / |a| = -1e310 is no double.  No point meets the first row; every point meets the second.
#[test]
fn row_beyond_the_range() {
    let mut f = |x: &[f64]| x[0] * x[0];
    let mut run = |b: f64| {
        let c = LinearConstraints { a: vec![vec![1e-10]], b: vec![b] };
        pattern_search(&mut f, &at(&[1.0]), &c, &Default::default(), &no).map(|r| (r.outcome.status, r.outcome.x[0]))
    };
    assert_eq!(run(-1e300), Err(Error::StartInfeasible));
    assert_eq!(run(-1e290), Err(Error::StartInfeasible));
    assert_eq!(run(1e300), Ok((Status::Converged, 0.0)));
}

/// f = 2^k q has the points of q for every k that keeps the values in the normal range, and so the minimum (3, -1).
#[test]
fn powers_of_two_change_no_point() {
    let q = |x: &[f64]| (x[0] - 3.0) * (x[0] - 3.0) + 2.0 * (x[1] + 1.0) * (x[1] + 1.0) + 1.0;
    let rosen = |x: &[f64]| 100.0 * (x[1] - x[0] * x[0]) * (x[1] - x[0] * x[0]) + (1.0 - x[0]) * (1.0 - x[0]);
    let two = |k: i32| 2f64.powi(k);
    let p = at(&[0.0, 0.0]);
    let bx = Problem { lower: Some(&[-2.0, -2.0]), upper: Some(&[0.5, 0.75]), ..at(&[-1.2, 0.5]) };
    let quad = |k: i32, p: &Problem<'_>, f: &dyn Fn(&[f64]) -> f64, points| {
        let o = QuadraticOptions { common: traced(), points, ..Default::default() };
        minimize_quadratic(&mut |x| two(k) * f(x), p, &o, &no).unwrap()
    };
    let same = |a: &Outcome, b: &Outcome, k: i32| {
        assert_eq!((a.status, a.evals), (b.status, b.evals), "{k}");
        assert!(a.trace.iter().zip(&b.trace).all(|(a, b)| a.x == b.x), "{k}");
    };
    for points in [0, 6] {
        let (a, b) = (quad(0, &p, &q, points), quad(0, &bx, &rosen, points));
        near(&a.x, &[3.0, -1.0], 1e-6);
        near(&b.x, &[0.5, 0.25], 1e-6);
        for k in [-900, -540, -340, 340, 540, 900] {
            same(&quad(k, &p, &q, points), &a, k);
            same(&quad(k, &bx, &rosen, points), &b, k);
        }
    }
    let lsq = |k: i32| {
        let o = LinearOptions { common: traced(), ..Default::default() };
        let mut r = |x: &[f64], r: &mut [f64]| {
            r[0] = two(k) * (x[0] - 3.0);
            r[1] = two(k) * (x[1] + 1.0 + x[0] * x[0] / 10.0);
        };
        least_squares(&mut r, 2, &p, &o, &no).unwrap()
    };
    let a = lsq(0);
    near(&a.x, &[3.0, -1.9], 1e-6);
    for k in [-300, -265, 170, 400] {
        near(&lsq(k).x, &a.x, 1e-6);
        assert_eq!(lsq(k).status, Status::Converged);
    }
    // The squares of 2^-540 are no doubles: nothing can be compared, and nothing is claimed.
    assert_eq!(lsq(-540).status, Status::Stalled);
    // Powell's replacement test is of third degree in f, his ends at 1e-20 are absolute: only k >= 0.
    let pw = |k: i32| powell(&mut |x| two(k) * rosen(x), &at(&[-1.2, 1.0]), &PowellOptions { common: traced(), ..Default::default() }, &no).unwrap();
    let (a, b) = (pw(0), pw(400));
    assert!(a.trace.len() > 400 && a.trace[..400].iter().zip(&b.trace).all(|(a, b)| a.x == b.x));
    // Models of constraints, lengths beyond 1e140 included.
    let con = |k: i32| {
        let mut f = |x: &[f64], c: &mut [f64]| {
            c[0] = two(k) * (1.0 - x[0] - x[1]);
            two(k) * q(x)
        };
        minimize_constrained(&mut f, 1, 0, &p, &LinearOptions { common: traced(), ..Default::default() }, &no).unwrap()
    };
    let a = con(0);
    // The nearest point of x + y = 1 in the metric of q: 2 (x - 3) = 4 (y + 1), so (7/3, -4/3).
    near(&a.x, &[7.0 / 3.0, -4.0 / 3.0], 1e-3);
    for k in [-500, 500, 900] {
        let b = con(k);
        assert!(a.trace.len() == b.trace.len() && a.trace.iter().zip(&b.trace).all(|(a, b)| a.x == b.x), "{k}");
    }
}

/// Before the start has its value there is no result: also in the middle of its repeats.
#[test]
fn cancel_among_the_repeats_of_the_start() {
    for m in 0..6 {
        for calls in 0..3 {
            let done = Cell::new(0);
            let mut f = |x: &[f64]| {
                done.set(done.get() + 1);
                x[0] * x[0] + 1.0
            };
            let c = Common { noise: NoiseOptions { repeats: 3, ..Default::default() }, ..Default::default() };
            assert_eq!(any(m, &mut f, &at(&[2.0]), c, &|| done.get() >= calls).unwrap_err(), Error::Cancelled, "{m} {calls}");
        }
    }
}

/// Whenever `cancel` has said yes the run is `Cancelled`, whichever question that was.
#[test]
fn cancelled_is_never_converged() {
    let mut early = 0;
    for k in 1..200 {
        let run = |m: usize| {
            let asked = Cell::new(0);
            let ask = || {
                asked.set(asked.get() + 1);
                asked.get() >= k
            };
            let mut f = |x: &[f64]| (x[0] - 9.0) * (x[0] - 9.0) + 2.0 * (x[1] - 7.0) * (x[1] - 7.0);
            let c = LinearConstraints { a: vec![vec![1.0, 1.0], vec![-1.0, 0.0], vec![1.0, 2.0]], b: vec![1.0, 100.0, 2.0] };
            let one = LinearOptions { rho_begin: 0.5, rho_end: 0.5, ..Default::default() };
            let r = match m {
                0..=5 => any(m, &mut f, &at(&[0.0, 0.0]), Common::default(), &ask),
                6 => pattern_search(&mut f, &at(&[0.0, 0.0]), &c, &Default::default(), &ask).map(|r| r.outcome),
                _ => {
                    let mut g = |x: &[f64], c: &mut [f64]| {
                        c[0] = 1.0 - x[0] - x[1];
                        c[1] = x[0] + 100.0;
                        f(x)
                    };
                    minimize_constrained(&mut g, 2, 0, &at(&[0.0, 0.0]), &one, &ask)
                }
            };
            (r, asked.get() >= k)
        };
        for m in 0..8 {
            match run(m) {
                // (before the start has its value: asked at most twice, and by the test of the simplex once a row)
                (Err(e), _) => assert!(e == Error::Cancelled && k <= if m == 0 { 4 } else { 2 }, "{m} {k}"),
                (Ok(r), true) => {
                    assert_eq!(r.status, Status::Cancelled, "{m} {k}");
                    early += 1;
                }
                (Ok(r), false) => assert_eq!(r.status, Status::Converged, "{m} {k}"),
            }
        }
    }
    assert!(early > 500, "{early}");
}

/// A constraint value that is not finite, also +infinity for c >= 0, makes the point infinite.
#[test]
fn infinite_constraints() {
    let o = LinearOptions { common: traced(), ..Default::default() };
    for (ineq, eq) in [(1, 0), (0, 1)] {
        for bad in [f64::INFINITY, f64::NEG_INFINITY, f64::NAN] {
            let mut f = |x: &[f64], c: &mut [f64]| {
                c[0] = bad;
                x[0] * x[0]
            };
            assert_eq!(minimize_constrained(&mut f, ineq, eq, &at(&[0.0]), &o, &no).unwrap_err(), Error::StartNotFinite);
        }
    }
    let mut f = |x: &[f64], c: &mut [f64]| {
        c[0] = if x[0] < 0.5 { f64::INFINITY } else { 1.0 };
        (x[0] + 3.0) * (x[0] + 3.0)
    };
    let r = minimize_constrained(&mut f, 1, 0, &at(&[1.0]), &o, &no).unwrap();
    // The points with a finite constraint are x >= 1/2.
    assert!(r.x[0] >= 0.5 && r.x[0] < 0.51 && r.values == [1.0], "{r:?}");
    assert!(r.trace.iter().all(|e| (e.x[0] < 0.5) == e.f.is_infinite()));
    // c = 0 gives the violation 0, not -0.
    let mut f = |_: &[f64], c: &mut [f64]| {
        c[0] = 0.0;
        1.0
    };
    let r = minimize_constrained(&mut f, 1, 0, &at(&[1.0]), &o, &no).unwrap();
    assert!(r.violation.to_bits() == 0 && r.trace[0].violation.to_bits() == 0);
}

/// Nothing is known about f around the best point: no method may say `Converged`.
#[test]
fn an_isolated_value_is_not_converged() {
    let x0 = [1.0, 1.0];
    for m in 0..6 {
        let r = any(m, &mut |x| if x == x0 { 7.0 } else { f64::NAN }, &at(&x0), Common::default(), &no).unwrap();
        assert_eq!((r.status, &r.x[..]), (Status::Stalled, &x0[..]), "{m}");
        assert_eq!(r.f, if m == 5 { 49.0 } else { 7.0 });
    }
    // Steps of 1e-100 change no digit of x = 1: a slope must not count as a minimum.
    let p = Problem { scale: Some(&[1e-100; 2]), ..at(&x0) };
    for m in 0..5 {
        assert_eq!(any(m, &mut |x| x[0] + x[1], &p, Common::default(), &no).unwrap().status, Status::Stalled, "{m}");
    }
}

/// `radius` of Powell's method: after one round on (x - 3)^2 + (y + 1/2)^2 from 0 the largest move is 3.
#[test]
fn powell_radius() {
    let o = PowellOptions { common: Common { max_iters: 1, ..Default::default() }, ..Default::default() };
    let r = powell(&mut |x| (x[0] - 3.0) * (x[0] - 3.0) + (x[1] + 0.5) * (x[1] + 0.5), &at(&[0.0, 0.0]), &o, &no).unwrap();
    assert_eq!((r.status, r.iters), (Status::IterLimit, 1));
    near(&[r.radius], &[3.0], 1e-6);
}

/// -x + 3y with 1e-11 x - 2y <= -1e-11, -2y <= 0, 3y <= 0, -2x + 3y <= 2: exactly only y = 0, x = -1 is left, while within
/// `ctol` x can go to its bound 4.  The projections on these nearly parallel rows fail; the run ends at neither
/// point and must not say `Converged`.
#[test]
fn a_run_without_projections_is_not_converged() {
    let mut f = |x: &[f64], c: &mut [f64]| {
        c[0] = -1e-11 - (1e-11 * x[0] - 2.0 * x[1]);
        c[1] = 2.0 - (-2.0 * x[0] + 3.0 * x[1]);
        c[2] = -3.0 * x[1];
        c[3] = 2.0 * x[1];
        -x[0] + 3.0 * x[1]
    };
    let p = Problem { x0: &[0.0, 0.0], lower: Some(&[-4.0; 2]), upper: Some(&[4.0; 2]), scale: None };
    let r = minimize_constrained(&mut f, 4, 0, &p, &LinearOptions::default(), &no).unwrap();
    assert!(r.status == Status::Stalled && r.violation <= 1e-6, "{r:?}");
}

/// Two nearly parallel rows k x + y <= 0, k x - y <= 0: the wedge |y| <= -k x has the edges (-1/k, 1) and (-1/k, -1).  The opposite
/// of one edge is 2/k away from the other, and must not take its place.  Exact minimum over the edge t (-1/k, 1):
/// with c the centre and e = 1/k, t = (c_y - e c_x) / (1 + e^2), and f = |c|^2 - t^2 (1 + e^2).
#[test]
fn nearly_parallel_rows_keep_both_edges() {
    // (k, centre, f at the minimum); the values of f are evaluated in fractions.
    let cases = [(3e6, [0.0, 1.0], 1.1111111111109877e-13), (2e6, [1.5, 2.0], 2.2500030000004374), (1e6, [1.5, 2.0], 2.25000600000175)];
    for (k, c, want) in cases {
        for sign in [1.0, -1.0] {
            for directions in [Directions::Coordinate, Directions::Halton] {
                let l = LinearConstraints { a: vec![vec![k, sign], vec![k, -sign]], b: vec![0.0; 2] };
                let mut f = |x: &[f64]| (x[0] - c[0]) * (x[0] - c[0]) + (x[1] - c[1]) * (x[1] - c[1]);
                let r = pattern_search(&mut f, &at(&[0.0, 0.0]), &l, &PatternOptions { directions, ..Default::default() }, &no).unwrap();
                assert_eq!((r.outcome.status, r.conforming), (Status::Converged, true), "{k} {directions:?}");
                near(&[r.outcome.f, r.outcome.x[1]], &[want, c[1]], 1e-5);
            }
        }
    }
}

/// f + C with exact sums gives the same points, also with a penalty.  In the first nine problems, found by a search through
/// 6000 in round 3, and in the last five, found by one through 12000 in round 7, the sum f + mu * violation, rounded for f + C in another way than for f, used to change points.
#[test]
fn a_constant_changes_no_point_with_constraints() {
    for seed in [86u64, 300, 405, 866, 1231, 1422, 1544, 1593, 2366, 107, 4127, 5843, 7387, 9365] {
        let mut s = seed * 2 + 1;
        let mut rnd = || {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (s >> 11) as f64 / (1u64 << 52) as f64 - 1.0
        };
        for _ in 0..5 {
            rnd();
        }
        let (n, eq) = (2 + (seed % 3) as usize, usize::from((seed / 3) % 2 == 0));
        let z: Vec<f64> = (0..n).map(|_| 2.0 * rnd()).collect();
        let w: Vec<f64> = (0..n).map(|_| 1.5 + rnd()).collect();
        let x0: Vec<f64> = (0..n).map(|_| rnd()).collect();
        let run = |c: f64| {
            let mut f = |x: &[f64], h: &mut [f64]| {
                h[0] = 1.0 - x.iter().map(|v| v * v).sum::<f64>();
                let q: f64 = (0..n).map(|i| w[i] * (x[i] - z[i]) * (x[i] - z[i])).sum();
                (q * 1048576.0).round() / 1048576.0 + c
            };
            let o = LinearOptions { common: traced(), rho_begin: 0.5, rho_end: 1e-4, ..Default::default() };
            minimize_constrained(&mut f, 1 - eq, eq, &at(&x0), &o, &no).unwrap()
        };
        let a = run(0.0);
        let b = run(1048576.0);
        assert_eq!((a.status, a.evals, a.f, &a.x), (b.status, b.evals, b.f - 1048576.0, &b.x), "{seed}");
        assert!(a.trace.iter().zip(&b.trace).all(|(p, q)| p.x == q.x), "{seed}");
    }
}

/// All values are doubles, but products such as 2 J^T J (1e308 and more) or quotients such as f / radius^2 (1e-420) are not.
/// Minima by hand: (2 h, -2 h).
#[test]
fn models_beyond_the_range() {
    let good = |r: &Outcome, h: f64, what: &str| {
        assert_eq!(r.status, Status::Converged, "{what} {r:?}");
        near(&[r.x[0] / h, r.x[1] / h], &[2.0, -2.0], 1e-3);
    };
    for (s, h) in [(1e148, 1e-6), (1e150, 1e-6), (1e150, 1e-5), (1e145, 1e-6), (1e-100, 1e100), (1.0, 1e200), (1.0, 1e-200)] {
        let o = LinearOptions { rho_begin: h, rho_end: 1e-5 * h, ..Default::default() };
        let mut r = |x: &[f64], r: &mut [f64]| {
            r[0] = s * (x[0] / h - 2.0);
            r[1] = s * (x[1] / h + 2.0);
        };
        good(&least_squares(&mut r, 2, &at(&[0.0, 0.0]), &o, &no).unwrap(), h, "squares");
    }
    for (s, h) in [(1e-290, 1e60), (1e-280, 1e100), (1e300, 1e-60)] {
        let mut f = |x: &[f64]| s * ((x[0] / h - 2.0) * (x[0] / h - 2.0) + (x[1] / h + 2.0) * (x[1] / h + 2.0) + 1.0);
        let o = LinearOptions { rho_begin: h, rho_end: 1e-5 * h, ..Default::default() };
        good(&minimize_constrained(&mut |x, _| f(x), 0, 0, &at(&[0.0, 0.0]), &o, &no).unwrap(), h, "constrained");
        let o = QuadraticOptions { rho_begin: h, rho_end: 1e-5 * h, ..Default::default() };
        good(&minimize_quadratic(&mut f, &at(&[0.0, 0.0]), &o, &no).unwrap(), h, "quadratic");
    }
}

/// f falls by about 1e-319 in all: such numbers have 4 digits, and their differences none.  No method may say `Converged`.
#[test]
fn values_below_the_normal_range() {
    let mut f = |x: &[f64]| 1e-320 * ((x[0] - 2.0) * (x[0] - 2.0) + 2.0 * (x[1] + 2.0) * (x[1] + 2.0));
    for m in 0..5 {
        let r = any(m, &mut f, &at(&[0.0, 0.0]), Common::default(), &no).unwrap();
        assert!(r.status == Status::Stalled && r.f < r.f_start, "{m} {r:?}");
    }
    // Also if the start stays the best point: first steps of 30 to both sides of a minimum at (2, -2) only go up.
    let c = Common::default();
    let o = LinearOptions { common: c, rho_begin: 30.0, ..Default::default() };
    let r = minimize_constrained(&mut |x, _| f(x), 0, 0, &at(&[0.0, 0.0]), &LinearOptions { rho_end: 30.0, ..o }, &no).unwrap();
    assert_eq!((r.status, r.f, r.x), (Status::Stalled, r.f_start, vec![0.0, 0.0]));
    // Also if a first step of 1e20 has seen differences with digits (1e-280).
    let o = LinearOptions { common: c, rho_begin: 1e20, rho_end: 1e-3, ..Default::default() };
    let r = minimize_constrained(&mut |x, _| f(x), 0, 0, &at(&[0.0, 0.0]), &o, &no).unwrap();
    assert!(r.status == Status::Stalled && r.f < r.f_start, "{r:?}");
    // The fall alone counts: f is 1 outside |x| <= 1/2, and inside it falls from 1e-300 at 0 by less than 1e-300, which has no digits.
    let mut g = |x: &[f64]| if x[0].abs() > 0.5 { 1.0 } else { 1e-300 * (x[0] - 0.25) * (x[0] - 0.25) };
    for m in [1, 3, 4] {
        let r = any(m, &mut g, &at(&[0.0]), Common::default(), &no).unwrap();
        assert!(r.status == Status::Stalled && r.f < r.f_start, "{m} {r:?}");
    }
    // Nothing changes: a constant function is as good as `Converged` can say.
    for m in 0..6 {
        assert_eq!(any(m, &mut |_| 1e-320, &at(&[0.0, 0.0]), Common::default(), &no).unwrap().status, if m == 5 { Status::Stalled } else { Status::Converged }, "{m}");
    }
}

/// `minimize_quadratic` works in units of its first radius.  Nothing of that is seen outside: the points of the start, `radius`, and the
/// spacing of the noise samples, all by hand from the definitions; and a start that the unit would round to 0 stays.
#[test]
fn the_unit_of_the_quadratic_method() {
    let seen = Cell::new(Vec::new());
    let mut f = |x: &[f64]| {
        let mut v = seen.take();
        v.push(x[0]);
        seen.set(v);
        (x[0] - 3.0) * (x[0] - 3.0)
    };
    let o = QuadraticOptions { rho_begin: 5.0, rho_end: 0.125, ..Default::default() };
    let r = minimize_quadratic(&mut f, &at(&[1.0]), &o, &no).unwrap();
    assert_eq!((r.status, r.radius), (Status::Converged, 0.125));
    assert_eq!(seen.take()[..3], [1.0, 6.0, -4.0]);
    let common = Common { max_evals: 9, noise: NoiseOptions { level: NoiseLevel::Estimate(0.25), ..Default::default() }, ..Default::default() };
    let r = minimize_quadratic(&mut f, &at(&[1.0]), &QuadraticOptions { common, ..o.clone() }, &no).unwrap();
    assert_eq!((r.status, r.radius), (Status::EvalLimit, 5.0));
    assert_eq!(seen.take(), [1.0, 1.0, 1.25, 1.5, 1.75, 2.0, 2.25, 2.5, 6.0]);
    let o = QuadraticOptions { rho_begin: 1e100, common: Common { max_evals: 1, ..Default::default() }, ..o };
    let r = minimize_quadratic(&mut f, &at(&[1e-300]), &o, &no).unwrap();
    assert_eq!((&r.x[..], r.radius), (&[1e-300][..], 1e100));
}

/// `points` goes up to (n + 1)(n + 2)/2; the size of the matrices is no reason to refuse (above 4 000 000 numbers it once was).
#[test]
fn limits_of_points() {
    for (n, points, runs) in [(62, 2016, true), (62, 2017, false), (63, 2080, true), (100, 2052, true)] {
        let o = QuadraticOptions { common: Common { max_evals: 1, ..Default::default() }, points, ..Default::default() };
        let r = minimize_quadratic(&mut |x| x[0] * x[0], &at(&vec![1.0; n]), &o, &no).map(|r| r.status);
        assert_eq!(r, if runs { Ok(Status::EvalLimit) } else { Err(Error::BadOption("points")) }, "{n} {points}");
    }
}

/// Points of the constrained method for one variable from 0, constraint c, objective f.
fn walk(f: &dyn Fn(f64) -> f64, c: &dyn Fn(f64) -> f64, rho_end: f64) -> (Outcome, Vec<f64>) {
    let o = LinearOptions { common: traced(), rho_end, ..Default::default() };
    let mut g = |x: &[f64], h: &mut [f64]| {
        h[0] = c(x[0]);
        f(x[0])
    };
    let r = minimize_constrained(&mut g, 1, 0, &at(&[0.0]), &o, &no).unwrap();
    let points = r.trace.iter().map(|t| t.x[0]).collect();
    (r, points)
}

/// Where f is flat only the constraints say where to go.  Solutions by hand; round 3 stopped after one step of length 1
/// and said `Converged` with violations of 2 to 19.
#[test]
fn a_flat_objective_does_not_hide_a_constraint() {
    type F = fn(&[f64], &mut [f64]) -> f64;
    let cases: [(&str, F, usize, usize, &[f64], Option<&[f64]>); 6] = [
        ("x >= 3", |x, c| { c[0] = x[0] - 3.0; 0.0 }, 1, 0, &[0.0], Some(&[3.0])),
        ("x + y = 5, x - y = 1", |x, c| { c[0] = x[0] + x[1] - 5.0; c[1] = x[0] - x[1] - 1.0; 1.0 }, 0, 2, &[0.0, 0.0], Some(&[3.0, 2.0])),
        ("circle", |x, c| { c[0] = x[0] * x[0] + x[1] * x[1] - 25.0; 0.0 }, 0, 1, &[1.0, 1.0], None),
        ("flat up to 10", |x, c| { c[0] = x[0] - 3.0; (x[0] - 10.0).max(0.0).powi(2) }, 1, 0, &[0.0], Some(&[3.0])),
        ("flat in x", |x, c| { c[0] = x[0] - 3.0; (1.0 - x[1]).max(0.0).powi(2) }, 1, 0, &[0.0, 5.0], Some(&[3.0, 5.0])),
        ("flat up to 1.5", |x, c| { c[0] = x[0] - 3.0; (x[0] - 1.5).max(0.0).powi(2) }, 1, 0, &[0.0], Some(&[3.0])),
    ];
    for (name, f, ineq, eq, x0, want) in cases {
        let r = minimize_constrained(&mut { f }, ineq, eq, &at(x0), &LinearOptions::default(), &no).unwrap();
        assert!(r.status == Status::Converged && r.violation <= 1e-6, "{name} {r:?}");
        if let Some(w) = want {
            near(&r.x, w, 1e-6);
        }
        // A power of two on f changes no point.
        let mut g = |x: &[f64], c: &mut [f64]| f(x, c) * 1024.0;
        let s = minimize_constrained(&mut g, ineq, eq, &at(x0), &LinearOptions::default(), &no).unwrap();
        assert_eq!((r.evals, &r.x), (s.evals, &s.x), "{name}");
    }
    // No point satisfies x >= 3 and x <= 1: the least violation is 1, at x = 2.
    let mut f = |x: &[f64], c: &mut [f64]| {
        c[0] = x[0] - 3.0;
        c[1] = 1.0 - x[0];
        0.0
    };
    let r = minimize_constrained(&mut f, 2, 0, &at(&[-5.0]), &LinearOptions::default(), &no).unwrap();
    assert_eq!(r.status, Status::Converged);
    near(&[r.x[0], r.violation], &[2.0, 1.0], 1e-6);
    // The first points for x >= 9: 0, 1, and a step of the radius 1; the violation falls as predicted, so the radius doubles: 4, 8.
    let (_, p) = walk(&|_| 0.0, &|x| x - 9.0, 1e-6);
    near(&p[..6], &[0.0, 1.0, 2.0, 4.0, 8.0, 9.0], 1e-7);
    // f jumps to 1 beyond 2.5: the step to 4 is refused with mu = 0 and halves the radius.  The new model of f (slope 1/2, violation slope 1)
    // gives mu = 1; now the merit is 1 + 5 at 4 and 0 + 7 at 2, so 4 is the best point, and the next step goes to 5.
    let (_, p) = walk(&|x| if x > 2.5 { 1.0 } else { 0.0 }, &|x| x - 9.0, 1e-6);
    near(&p[..5], &[0.0, 1.0, 2.0, 4.0, 5.0], 1e-7);
}

/// f constant but for rounding: the model of f shows nothing, or the wrong sign.  Round 3 stopped at -1 and at 4.86.
#[test]
fn rounding_noise_does_not_hide_a_constraint() {
    for (x0, t) in [(-3.4, 5.0), (-2.2, 3.0), (-2.0, 20.0), (-0.8, 3.0)] {
        let mut f = |x: &[f64], c: &mut [f64]| {
            c[0] = x[0] - t;
            x[0] * 0.1 - x[0] / 10.0
        };
        let r = minimize_constrained(&mut f, 1, 0, &at(&[x0]), &LinearOptions::default(), &no).unwrap();
        assert!(r.status == Status::Converged && r.violation <= 1e-6 && r.f.abs() < 1e-14, "{x0} {r:?}");
    }
}

/// f = |x - 1| from 0 with a constraint that is broken at 1: the model says f falls beyond 1, but it rises by 1.  The step to 2 is kept,
/// with mu = 2, if the violation fell by at least a tenth of the prediction 1 and is still positive in the model; else rho falls to 0.1.
#[test]
fn a_penalty_from_the_values() {
    let f = |x: f64| (x - 1.0).abs();
    let bent = |t: f64, s: f64| move |x: f64| if x <= 1.0 { x - t } else { 1.0 - t + s * (x - 1.0) };
    for (t, s, next) in [(9.0, 1.0, 3.0), (9.0, 0.5, 3.0), (9.0, 0.11, 3.0), (2.0, 1.0, 1.9)] {
        let (_, p) = walk(&f, &bent(t, s), 1e-6);
        near(&p[..4], &[0.0, 1.0, 2.0, next], 1e-7);
    }
    let (_, p) = walk(&f, &bent(9.0, 0.09), 1e-6);
    assert!((p[3] - 3.0).abs() > 0.4, "{p:?}");
}

/// The penalty parameter would have to be 1e350.  The constraint x >= 3 is broken and could be met: this is not `Converged`.
#[test]
fn a_penalty_beyond_the_range() {
    let c = |x: f64| 1e-150 * (x - 3.0);
    for rho_end in [1.0, 1e-6] {
        for f in [|x: f64| 1e200 * x, |x: f64| 1e200 * (x - 1.0).abs()] {
            let (r, _) = walk(&f, &c, rho_end);
            assert_eq!(r.status, Status::Stalled, "{r:?}");
        }
    }
}

/// |f_old| + |f_new| is beyond the range of a double although both are in it.  The minimum is (1, 1), value 0.
#[test]
fn powell_at_the_end_of_the_range() {
    let mut f = |x: &[f64]| 7e306 * (100.0 * (x[1] - x[0] * x[0]) * (x[1] - x[0] * x[0]) + (1.0 - x[0]) * (1.0 - x[0]));
    let r = powell(&mut f, &at(&[-1.2, 1.0]), &PowellOptions::default(), &no).unwrap();
    assert_eq!(r.status, Status::Converged);
    near(&r.x, &[1.0, 1.0], 1e-6);
}

/// theta near 1 calls every simplex collapsed whose edges are not as long and as orthogonal as at the start.  So each restart
/// ends in the next collapse until none is left, and without `confirm` the last one is `Stalled`: `restarts` is the limit, by definition.
/// A confirmation that holds is enough for `Converged`, also for a collapsed simplex.
#[test]
fn restarts_are_counted() {
    for restarts in [0, 1, 3] {
        let o = NelderMeadOptions { theta: 0.999, restarts, confirm: false, ..Default::default() };
        let mut f = |x: &[f64]| (x[0] - 0.3) * (x[0] - 0.3) + 7.0 * (x[1] - x[0]) * (x[1] - x[0]);
        let r = nelder_mead(&mut f, &at(&[2.0, 1.0]), &o, &no).unwrap();
        assert_eq!((r.status, r.restarts), (Status::Stalled, restarts), "{r:?}");
        let r = nelder_mead(&mut f, &at(&[2.0, 1.0]), &NelderMeadOptions { confirm: true, ..o }, &no).unwrap();
        assert_eq!((r.status, r.restarts), (Status::Converged, restarts), "{r:?}");
    }
}

/// How often the point that was evaluated most often was evaluated.
fn repeats(r: &Outcome) -> usize {
    r.trace.iter().map(|a| r.trace.iter().filter(|b| a.x == b.x).count()).max().unwrap_or(0)
}

/// Freudenstein and Roth from their start (0.5, -2) with first radius 0.1.  The local minimum 48.9842 at (11.41, -0.8968) is printed in More, Garbow
/// and Hillstrom, problem 2.  By hand: for given y the best x makes the residuals opposite, so f = d^2 / 2 with d = 16 + 12 y + 4 y^2 - 2 y^3 their
/// difference, and d' = 0 gives y = (2 - sqrt 22)/3.
/// In round 4 a step longer than rho by rounding was evaluated until the limit, at f = 48.99247.
#[test]
fn a_step_that_fails_is_not_repeated() {
    let mut f = |x: &[f64], r: &mut [f64]| {
        r[0] = -13.0 + x[0] + ((5.0 - x[1]) * x[1] - 2.0) * x[1];
        r[1] = -29.0 + x[0] + ((x[1] + 1.0) * x[1] - 14.0) * x[1];
    };
    let o = LinearOptions { common: traced(), rho_begin: 0.1, ..Default::default() };
    let r = least_squares(&mut f, 2, &at(&[0.5, -2.0]), &o, &no).unwrap();
    assert!(r.status == Status::Converged && repeats(&r) <= 3, "{:?} {} {}", r.status, r.evals, repeats(&r));
    let y = (2.0 - 22f64.sqrt()) / 3.0;
    near(&[r.f, r.x[1]], &[0.5 * (16.0 + 12.0 * y + 4.0 * y * y - 2.0 * y * y * y).powi(2), y], 1e-5);
    // The minimum of (x-2)^2 + (y-1)^2 on x + y <= 1 is 2, at (1, 0); beyond the line there is no value.
    for (squares, rho_begin) in [(true, 1.0), (true, 0.3), (true, 0.1), (false, 1.0), (false, 0.3), (false, 0.1)] {
        let o = LinearOptions { common: traced(), rho_begin, ..Default::default() };
        let side = |x: &[f64]| if x[0] + x[1] > 1.0 { f64::NAN } else { 1.0 };
        let r = if squares {
            let mut g = |x: &[f64], r: &mut [f64]| (r[0], r[1]) = (side(x) * (x[0] - 2.0), x[1] - 1.0);
            least_squares(&mut g, 2, &at(&[0.0, 0.0]), &o, &no)
        } else {
            minimize_constrained(&mut |x, _| side(x) * ((x[0] - 2.0).powi(2) + (x[1] - 1.0).powi(2)), 0, 0, &at(&[0.0, 0.0]), &o, &no)
        }
        .unwrap();
        assert!(r.status == Status::Converged && repeats(&r) <= 7, "{squares} {rho_begin} {:?} {} {}", r.status, r.f, repeats(&r));
    }
}

/// f = g.x has a value only at the points of the first set; with rho_end = rho_begin every method must make exactly one step, of length rho along -g, and end.
/// Many directions, because the length of the computed step is above rho only for some of them.  By hand.
#[test]
fn one_step_of_the_radius_and_no_more() {
    for k in 0..60 {
        let g = [(0.1 + k as f64).cos(), (0.1 + k as f64).sin()];
        for rho in [0.1, 0.5, 1.0] {
            for m in 0..3 {
                // Inside: the start and the steps of rho along the axes.
                let inside = |x: &[f64]| x[0] == 0.0 || x[1] == 0.0;
                let f = |x: &[f64]| if inside(x) { g[0] * x[0] + g[1] * x[1] } else { f64::NAN };
                let p = at(&[0.0, 0.0]);
                let linear = LinearOptions { common: traced(), rho_begin: rho, rho_end: rho, ..Default::default() };
                let r = match m {
                    0 => minimize_quadratic(&mut |x| f(x), &p, &QuadraticOptions { common: traced(), rho_begin: rho, rho_end: rho, ..Default::default() }, &no),
                    1 => minimize_constrained(&mut |x, _| f(x), 0, 0, &p, &linear, &no),
                    // Residuals c + g.x and c - h.x with h orthogonal to g and c large: the gradient of the sum is along g - h.
                    _ => least_squares(&mut |x, r| (r[0], r[1]) = (1e9 + f(x), 1e9 - (g[1] * x[0] - g[0] * x[1])), 2, &p, &linear, &no),
                }
                .unwrap();
                let first = if m == 0 { 5 } else { 3 };
                assert_eq!((r.status, r.evals), (Status::Converged, first + 1), "{k} {rho} {m}");
                let a = if m == 2 { [(g[0] - g[1]) / 2f64.sqrt(), (g[1] + g[0]) / 2f64.sqrt()] } else { g };
                let mut best = &r.trace[0];
                for e in &r.trace[..first] {
                    if e.f < best.f {
                        best = e;
                    }
                }
                near(&r.trace[first].x, &[best.x[0] - rho * a[0], best.x[1] - rho * a[1]], 1e-6);
            }
        }
    }
}

/// The samples for the noise level keep the linear constraints.  f alternates by 1e-3 and is constant otherwise, so the level is sqrt(2) 1e-3
/// (More and Wild's formula for k = 1) if and only if all seven samples have a value; f has none beyond the rows.
#[test]
fn noise_samples_keep_the_rows() {
    type Case = (&'static [[f64; 2]], &'static [f64], [f64; 2], Option<[f64; 2]>);
    let h = 0.01;
    let s = 0.5f64.sqrt();
    let cases: [Case; 5] = [
        // The half-plane x + y <= 1 from its edge: straight back.  From inside: the diagonal as without rows.
        (&[[1.0, 1.0]], &[1.0], [0.5, 0.5], Some([-s * h, -s * h])),
        (&[[1.0, 1.0]], &[1.0], [0.0, 0.0], Some([s * h, s * h])),
        // x <= 0 and y <= 0 from the corner: between the edges.
        (&[[1.0, 0.0], [0.0, 1.0]], &[0.0, 0.0], [0.0, 0.0], Some([-s * h, -s * h])),
        // An equation x + y = 1 as two rows: along the line.
        (&[[1.0, 1.0], [-1.0, -1.0]], &[1.0, -1.0], [0.5, 0.5], None),
        // The triangle x, y >= 0, x + y <= 1/1000 is smaller than six spacings.
        (&[[-1.0, 0.0], [0.0, -1.0], [1.0, 1.0]], &[0.0, 0.0, 1e-3], [0.0, 5e-4], None),
    ];
    for (rows, b, x0, step) in cases {
        let calls = std::cell::RefCell::new(Vec::new());
        let mut f = |x: &[f64]| {
            calls.borrow_mut().push(x.to_vec());
            if rows.iter().zip(b).any(|(a, b)| a[0] * x[0] + a[1] * x[1] - b > 1e-14) {
                return f64::NAN;
            }
            if calls.borrow().len() % 2 == 0 { 1e-3 } else { -1e-3 }
        };
        let noise = NoiseOptions { level: NoiseLevel::Estimate(h), ..Default::default() };
        let common = Common { noise, max_evals: 8, ..Default::default() };
        let linear = LinearConstraints { a: rows.iter().map(|r| r.to_vec()).collect(), b: b.to_vec() };
        let r = pattern_search(&mut f, &at(&x0), &linear, &PatternOptions { common, ..Default::default() }, &no).unwrap().outcome;
        assert!((r.noise_level - 2f64.sqrt() * 1e-3).abs() < 1e-12 && r.evals == 8, "{rows:?} {}", r.noise_level);
        let calls = calls.borrow();
        let step = step.unwrap_or([calls[2][0] - x0[0], calls[2][1] - x0[1]]);
        let len = step[0].hypot(step[1]);
        assert!(len <= h * (1.0 + 1e-12) && len > 1e-5, "{len}");
        for k in 0..7 {
            near(&calls[k + 1], &[x0[0] + k as f64 * step[0], x0[1] + k as f64 * step[1]], 1e-15);
        }
    }
    // x, y, z >= 0 from the corner, with 5x - 2y <= b and y + z - 4x <= c at distances 1.2 h.  At six spacings each edge of the corner and the
    // diagonal break one of the two: 30 > 1.2 sqrt 29, 6 > 1.2 sqrt 18, 18/sqrt 3 > 1.2 sqrt 29.  But (1, 3, 0) keeps all rows at any length, so the
    // spacing need not shrink, if the two rows are taken into account.
    let far = |a: [f64; 3]| 1.2 * h * a.iter().map(|v| v * v).sum::<f64>().sqrt();
    let (p, q) = ([5.0, -2.0, 0.0], [-4.0, 1.0, 1.0]);
    let a: Vec<Vec<f64>> = [[-1.0, 0.0, 0.0], [0.0, -1.0, 0.0], [0.0, 0.0, -1.0], p, q].iter().map(|r| r.to_vec()).collect();
    let linear = LinearConstraints { a, b: vec![0.0, 0.0, 0.0, far(p), far(q)] };
    let calls = std::cell::RefCell::new(Vec::new());
    let noise = NoiseOptions { level: NoiseLevel::Estimate(h), ..Default::default() };
    let o = PatternOptions { common: Common { noise, max_evals: 8, ..Default::default() }, ..Default::default() };
    pattern_search(&mut |x| { calls.borrow_mut().push(x.to_vec()); 1.0 }, &at(&[0.0; 3]), &linear, &o, &no).unwrap();
    let calls = calls.borrow();
    assert!(calls.iter().all(|x| linear.a.iter().zip(&linear.b).all(|(a, b)| a.iter().zip(x).map(|(p, q)| p * q).sum::<f64>() <= b + 1e-15)));
    near(&[calls[7].iter().map(|v| v * v).sum::<f64>().sqrt()], &[6.0 * h], 1e-12);
    // One point only, x = y = 0: no line, no level, no call beyond the rows.
    let linear = LinearConstraints { a: vec![vec![1.0, 0.0], vec![-1.0, 0.0], vec![0.0, 1.0], vec![0.0, -1.0]], b: vec![0.0; 4] };
    let noise = NoiseOptions { level: NoiseLevel::Estimate(h), ..Default::default() };
    let o = PatternOptions { common: Common { noise, ..Default::default() }, ..Default::default() };
    let r = pattern_search(&mut |x| if x == [0.0, 0.0] { 1.0 } else { panic!("{x:?}") }, &at(&[0.0, 0.0]), &linear, &o, &no).unwrap().outcome;
    assert_eq!((r.evals, r.noise_level), (1, 0.0));
}

/// Cancelled while the line for the noise samples is sought: there is no value yet.
#[test]
fn cancelled_before_the_noise_samples() {
    let linear = LinearConstraints { a: vec![vec![1.0, 1.0]], b: vec![1.0] };
    let noise = NoiseOptions { level: NoiseLevel::Estimate(0.01), ..Default::default() };
    let o = PatternOptions { common: Common { noise, ..Default::default() }, ..Default::default() };
    let r = pattern_search(&mut |_| panic!("called"), &at(&[0.5, 0.5]), &linear, &o, &|| true);
    assert_eq!(r, Err(Error::Cancelled));
}

/// Powell's method where the domain of f, or the range of a double, ends far inside the box: the first line search sees no finite value along x0.
/// Minima by hand ((1, 1); ln 3 for exp(x) - 3x), the first one from 2 (x - 1) + 1/(10 (5 - x)) = 0, that is x = 3 - sqrt(4.05).
#[test]
fn powell_searches_every_variable() {
    let q = |v: f64| (v - 1.0) * (v - 1.0);
    let run = |g: &dyn Fn(f64) -> f64, lo: f64, hi: f64| {
        let (lower, upper) = ([lo, -5.0], [hi, 5.0]);
        let p = Problem { x0: &[3.0, -2.0], lower: Some(&lower), upper: Some(&upper), scale: None };
        powell(&mut |x| g(x[0]) + q(x[1]), &p, &PowellOptions::default(), &no).unwrap()
    };
    let barrier = |x: f64| if x >= 5.0 { f64::NAN } else { q(x) - 0.1 * (5.0 - x).ln() };
    let ends = |x: f64| if x >= 5.0 { f64::NAN } else { q(x) };
    let exp = |x: f64| if x >= 700.0 { f64::INFINITY } else { x.exp() - 3.0 * x };
    let (max, log) = (f64::MAX, 3f64.ln());
    let cases: [(&dyn Fn(f64) -> f64, f64, f64, f64); 9] = [
        (&barrier, 0.0, 20.0, 3.0 - 4.05f64.sqrt()),
        (&barrier, 0.0, f64::INFINITY, 3.0 - 4.05f64.sqrt()),
        (&ends, 0.0, 20.0, 1.0),
        (&ends, 0.0, 1000.0, 1.0),
        (&ends, -1000.0, 1000.0, 1.0),
        (&exp, 0.0, 1e4, log),
        (&q, -max, max, 1.0),
        (&q, -1e308, 1e308, 1.0),
        (&q, -1e155, 1e155, 1.0),
    ];
    for (g, lo, hi, want) in cases {
        let r = run(g, lo, hi);
        assert_eq!(r.status, Status::Converged, "[{lo}, {hi}] {r:?}");
        near(&r.x, &[want, 1.0], 1e-4);
    }
    // The line search needs more than its 500 values: x0 is not at the minimum, and this must be said.
    for hi in [1e110, 1e150, 1e200] {
        assert_eq!(run(&q, 0.0, hi).status, Status::Stalled, "{hi}");
    }
    // No other finite value along x0, to the left, to the right, or on a free line.
    let point = |x: f64| if x == 3.0 { 4.0 } else { f64::NAN };
    for (lo, hi) in [(0.0, 20.0), (3.0, 20.0), (0.0, 3.0), (0.0, f64::INFINITY), (f64::NEG_INFINITY, f64::INFINITY)] {
        let r = run(&point, lo, hi);
        assert_eq!((r.status, r.f), (Status::Stalled, 4.0), "[{lo}, {hi}]");
        near(&r.x, &[3.0, 1.0], 1e-4);
    }
}

/// The ends of the second search, by hand.  From x = 3 in [-1000, 1000], f is finite on [-2, 3.5) only.  Of the steps -1003/2^k and 997/2^k are tried
/// k = 0, 1, 2, 4, 8, 16, ... until f is finite, then the middle between the last two: -1003/2^7 < -5 < -1003/2^8 and 997/2^10 > 1/2 > 997/2^11.
/// With f rising or falling one of the two ends is better than every point between them, so it is the result of the round.
#[test]
fn powell_shortens_the_line() {
    let p = Problem { x0: &[3.0], lower: Some(&[-1000.0]), upper: Some(&[1000.0]), scale: None };
    let o = PowellOptions { common: Common { max_iters: 1, ..traced() }, ..Default::default() };
    let step = |t: f64, k: &[i32]| k.iter().map(|k| 3.0 + t / 2f64.powi(*k)).collect::<Vec<f64>>();
    let mut want = step(-1003.0, &[0, 1, 2, 4, 8, 6, 7]);
    want.extend(step(997.0, &[0, 1, 2, 4, 8, 16, 12, 10, 11]));
    for (slope, best) in [(1.0, want[4]), (-1.0, want[15])] {
        let r = powell(&mut |x| if (-2.0..3.5).contains(&x[0]) { slope * x[0] } else { f64::NAN }, &p, &o, &no).unwrap();
        let points: Vec<f64> = r.trace.iter().map(|e| e.x[0]).collect();
        let k = points.iter().position(|x| *x == -1000.0).unwrap();
        assert_eq!(points[k..k + want.len()], want);
        assert_eq!((r.status, r.x[0], r.radius), (Status::IterLimit, best, (best - 3.0).abs()));
    }
}

/// The middle of [0, 1e308] is found although the ends of a late bracket have a sum beyond the range of a double: no point is evaluated again and again.
#[test]
fn powell_in_the_widest_box() {
    let p = Problem { x0: &[3.0], lower: Some(&[0.0]), upper: Some(&[1e308]), scale: None };
    let o = PowellOptions { common: traced(), ..Default::default() };
    let r = powell(&mut |x| (x[0] - 1.0) * (x[0] - 1.0), &p, &o, &no).unwrap();
    let end = r.trace.iter().filter(|e| e.x[0] == 1e308).count();
    assert!(end <= 10, "{end} {:?}", r.status);
}

/// The confirmation of Nelder-Mead at x = 0, the lower bound, h = 32 xatol = 0.0032: f is not finite at h, and -h is clipped to 0, the best vertex itself.
/// So no other point confirms it.  Where f is finite at h, it is confirmed.
#[test]
fn a_clipped_point_confirms_nothing() {
    for (end, want) in [(1e-3, Status::Stalled), (1e-2, Status::Converged)] {
        let p = Problem { x0: &[0.0], lower: Some(&[0.0]), upper: Some(&[1.0]), scale: None };
        let r = nelder_mead(&mut |x| if x[0] < end { x[0] } else { f64::NAN }, &p, &NelderMeadOptions::default(), &no).unwrap();
        assert_eq!((r.status, r.x[0], r.f), (want, 0.0, 0.0), "{end}");
    }
}

/// Linear f and a curved constraint, first radius not small against it: the models promise a fall of f and of the violation, f falls and the
/// violation grows.  Up to round 6 these runs went to |x| = 1e154; for a small first radius see the next test.  Minimise c.x where sum w_i x_i^2 <= 1: x_i = -c_i / (w_i s), f = -s, s^2 = sum c_i^2 / w_i (Cauchy-Schwarz).
/// The first three cases are those of the review.
#[test]
fn a_curved_constraint_holds_a_linear_objective() {
    let one = [1.0; 10];
    let a: &[f64] = &[-2.0, 1.0, 3.0, 3.0, 1.0];
    let xa: &[f64] = &[-0.3, 0.1, 0.0, 0.0, -0.1];
    let b: &[f64] = &[1.0, 3.0, 1.0, 0.0, -2.0, 1.0, 1.0, 0.0, -3.0, -2.0];
    let xb: &[f64] = &[-0.2, 0.3, 0.3, -0.3, 0.0, 0.1, 0.3, -0.3, 0.3, 0.0];
    let w: &[f64] = &[1.0, 2.0, 4.0, 5.0, 10.0];
    // c, w, start, s^2, first radius, whether |x|^2 = 1 is an equation, factor of a row x_1 + 100 >= 0 that never matters
    let cases: [(&[f64], &[f64], &[f64], f64, f64, bool, f64); 8] = [
        (a, &one, xa, 24.0, 1.0, false, 1.0),
        (&[-2.0, -2.0, 1.0, 3.0, -2.0], &one, &[0.0, 0.0, 0.1, -0.2, -0.2], 22.0, 1.0, false, 1.0),
        (b, &one, xb, 30.0, 1.0, false, 1.0),
        (b, &one, xb, 30.0, 0.1, false, 1.0),
        (a, &one, xa, 24.0, 0.5, true, 1.0),
        (&[1.0, 2.0, 2.0, 5.0, 10.0], w, &[0.1; 5], 19.0, 1.0, false, 1.0),
        (b, &one, xb, 30.0, 1.0, false, 1e6),
        (a, &one, &[-9.0, 3.0, 0.0, 0.0, -3.0], 24.0, 1.0, false, 1.0),
    ];
    for (k, (c, w, x0, s2, rho_begin, equation, unit)) in cases.into_iter().enumerate() {
        let mut far = 0.0f64;
        let mut f = |x: &[f64], g: &mut [f64]| {
            far = x.iter().fold(far, |m, t| m.max(t.abs()));
            g[0] = unit * (x[0] + 100.0);
            g[1] = 1.0 - x.iter().zip(w).map(|(t, w)| w * t * t).sum::<f64>();
            x.iter().zip(c).map(|(t, c)| t * c).sum()
        };
        let o = LinearOptions { rho_begin, ..Default::default() };
        let r = minimize_constrained(&mut f, 2 - usize::from(equation), usize::from(equation), &at(x0), &o, &no).unwrap();
        let s = f64::sqrt(s2);
        assert!(r.status == Status::Converged && r.violation <= 1e-6 && r.evals <= 450, "{k} {r:?}");
        assert!(far <= 20.0, "{k}: a point of size {far:e}");
        near(&[r.f], &[-s], 5e-6);
        near(&r.x, &c.iter().zip(w).map(|(c, w)| -c / (w * s)).collect::<Vec<_>>(), 2e-3); // sqrt(ctol), sideways along the boundary
    }
}

/// The constraint of the unit ball in units of 1e-6: `ctol` then asks for |x| to about 1e-12, the points near the minimum can break it by more, and
/// the best point by the rule of the result is then an old one, up to 2.5 above the minimum.  That is no `Converged`.  With `ctol` in the units
/// of the constraint it is.  A fixed variable and a scale stand in front, because the distance is taken in scaled free variables.
#[test]
fn a_result_far_from_the_end_is_not_converged() {
    let u = f64::from(1 << 20);
    let (mut lo, mut hi, mut x0) = ([f64::NEG_INFINITY; 7], [f64::INFINITY; 7], [0.1 * u; 7]);
    (lo[0], hi[0], x0[0]) = (7.0, 7.0, 7.0);
    let p = Problem { x0: &x0, lower: Some(&lo), upper: Some(&hi), scale: Some(&[1.0, u, u, u, u, u, u]) };
    let mut stalled = 0;
    for k in 0..11 {
        let c: Vec<f64> = (0..6).map(|i| f64::from((7 * i * i + 3 * i * k + 5 * k) % 11) - 5.0).collect();
        let s = c.iter().map(|v| v * v).sum::<f64>().sqrt();
        for ctol in [1e-6, 1e-3] {
            let mut f = |x: &[f64], g: &mut [f64]| {
                g[0] = 1e6 * (1.0 - x[1..].iter().map(|t| t / u * (t / u)).sum::<f64>());
                x[1..].iter().zip(&c).map(|(t, c)| t / u * c).sum()
            };
            let r = minimize_constrained(&mut f, 1, 0, &p, &LinearOptions { ctol, ..Default::default() }, &no).unwrap();
            assert!(r.violation <= ctol && (r.status == Status::Converged) == (r.f + s < 1e-4), "{k} {ctol} {} {r:?}", r.f + s);
            assert!(r.status == Status::Converged || r.status == Status::Stalled && ctol < 1e-3, "{k} {r:?}");
            stalled += usize::from(r.status == Status::Stalled);
        }
    }
    assert_eq!(stalled, 5);
}

/// A known limit (SPEC.md): linear f and the ball |x| <= R with a first radius of R/30 or R/100 and n = 5.  The search runs away to |x| = 1e154 and uses
/// up its evaluations; it does not say `Converged`, and the result is feasible.  The advice in SPEC.md cures it: rho_begin = R/10 or more, or `scale`.
/// Minimum -R |c| at -R c / |c| (Cauchy-Schwarz).
#[test]
fn a_small_first_radius_in_a_large_ball_runs_away() {
    let cases: [([f64; 5], [f64; 5], f64, f64); 5] = [
        ([1.0, 2.0, -1.0, 0.0, -1.0], [5.0, -1.0, -4.0, -3.0, -1.0], 30.0, 7.0),
        ([0.0, -1.0, 2.0, 3.0, -2.0], [-1.0, 3.0, 2.0, -2.0, -4.0], 30.0, 18.0),
        ([-3.0, -1.0, 1.0, -2.0, 2.0], [-2.0, 0.0, -3.0, -2.0, -1.0], 100.0, 19.0),
        ([-3.0, 0.0, -1.0, -1.0, 1.0], [-1.0, -4.0, -3.0, 1.0, 2.0], 100.0, 12.0),
        ([1.0, 2.0, 3.0, -1.0, 2.0], [30.0, -20.0, 10.0, 20.0, -10.0], 100.0, 19.0),
    ];
    for (k, (c, x0, radius, c2)) in cases.into_iter().enumerate() {
        let run = |rho_begin: f64, scale: Option<&[f64]>| {
            let mut far = 0.0f64;
            let mut f = |x: &[f64], g: &mut [f64]| {
                far = x.iter().fold(far, |m, t| m.max(t.abs()));
                g[0] = radius * radius - x.iter().map(|t| t * t).sum::<f64>();
                x.iter().zip(&c).map(|(t, c)| t * c).sum()
            };
            let p = Problem { x0: &x0, lower: None, upper: None, scale };
            let r = minimize_constrained(&mut f, 1, 0, &p, &LinearOptions { rho_begin, ..Default::default() }, &no).unwrap();
            (r, far)
        };
        let least = -radius * f64::sqrt(c2);
        let (r, far) = run(1.0, None);
        assert_eq!((r.status, r.evals, r.violation), (Status::EvalLimit, 6000, 0.0), "{k}");
        assert!(far > 1e150 && r.f <= r.f_start && r.f > 0.96 * least, "{k} {far:e} {}", r.f);
        for (rho_begin, scale) in [(radius / 10.0, None), (radius / 2.0, None), (1.0, Some(&[64.0; 5][..]))] {
            let (r, far) = run(rho_begin, scale);
            assert!(r.status == Status::Converged && r.violation <= 1e-6 && r.evals <= 250 && far <= 4.0 * radius, "{k} {rho_begin} {far:e} {r:?}");
            near(&[r.f], &[least], 1e-6);
            near(&r.x, &c.iter().map(|c| c * least / c2).collect::<Vec<_>>(), 2e-3 * radius);
        }
    }
}

/// The complete set on (x - c).(x - c), n = 8: the minimum 0 at c is reached to rounding, but some of the runs end as `Stalled` there (SPEC.md says so).
#[test]
fn stalled_can_stand_at_the_minimum() {
    let mut stalled = 0;
    for k in 0..12 {
        let c: Vec<f64> = (0..8).map(|i| f64::from((5 * i * i + 3 * i * k + 7 * k) % 13) / 8.0 - 0.7).collect();
        let mut f = |x: &[f64]| x.iter().zip(&c).map(|(a, b)| (a - b) * (a - b)).sum::<f64>();
        let r = minimize_quadratic(&mut f, &at(&[0.3; 8]), &QuadraticOptions { points: 45, ..Default::default() }, &no).unwrap();
        assert!(r.f < 1e-20 && (r.status == Status::Converged || r.status == Status::Stalled), "{k} {r:?}");
        near(&r.x, &c, 1e-10);
        stalled += usize::from(r.status == Status::Stalled);
    }
    assert!((1..12).contains(&stalled), "{stalled}");
}

/// `ftol` is relative.  From (-2, 2) on 1e8 + (x - 1)^2 + 3 (x + y)^2 the search along x stops where 2 (x - 1) + 6 (x + 2) = 0, that is x = -5/4, the one
/// along y at y = 5/4, and the fall of f in this round is below 1e-4 f: `Converged`, 5.0625 above the minimum, which is at (1, -1).  Without the constant,
/// and with ftol = 0, the minimum is found.  SciPy 1.18.1 (black box) returns the same point after the same 17 values.
#[test]
fn a_large_constant_stops_powell_early() {
    let q = |x: &[f64]| (x[0] - 1.0).powi(2) + 3.0 * (x[0] + x[1]).powi(2);
    let p = at(&[-2.0, 2.0]);
    let r = powell(&mut |x| 1e8 + q(x), &p, &PowellOptions::default(), &no).unwrap();
    assert_eq!((r.status, r.evals, r.iters), (Status::Converged, 17, 1));
    near(&r.x, &[-1.25, 1.25], 1e-7);
    near(&[r.f - 1e8], &[5.0625], 1e-6);
    for (add, ftol) in [(0.0, 1e-4), (1e8, 0.0)] {
        let r = powell(&mut |x| add + q(x), &p, &PowellOptions { ftol, ..Default::default() }, &no).unwrap();
        near(&r.x, &[1.0, -1.0], 1e-3);
    }
}

/// Two constraints that say less than they seem to.  x + y with x y >= 1 and x >= 0 as a *constraint*: x = -1e-15 is within `ctol`, and there y can go to
/// -infinity, so there is no minimum; the run must not say `Converged`.  With x >= 0 as a bound this cannot happen (the minimum is 2).
/// x + y^2 with -x^2 >= 0 (minimum 0 at (0, 0)): |x| <= sqrt(ctol) = 1e-3 counts as feasible, so f can be as low as -1e-3, and since the gradient of the
/// constraint vanishes there the run can also end above 0 as `Converged`.
#[test]
fn constraints_without_an_interior() {
    let o = LinearOptions { rho_begin: 0.1, ..Default::default() };
    let r = minimize_constrained(&mut |x, c| ((c[0], c[1]) = (x[0] * x[1] - 1.0, x[0]), x[0] + x[1]).1, 2, 0, &at(&[5.0, 0.3]), &o, &no).unwrap();
    assert!(r.status == Status::Stalled && r.f < -1e100 && r.violation <= 1e-6, "{r:?}");
    let p = Problem { x0: &[5.0, 0.3], lower: Some(&[0.0, f64::NEG_INFINITY]), upper: None, scale: None };
    let r = minimize_constrained(&mut |x, c| (c[0] = x[0] * x[1] - 1.0, x[0] + x[1]).1, 1, 0, &p, &o, &no).unwrap();
    assert!(r.f >= 2.0 - 1e-5 && r.violation <= 1e-6, "{r:?}");
    let mut above = 0;
    for x0 in [[1.0, 1.0], [2.0, 1.0], [0.5, 0.5], [1.0, 0.0], [3.0, -2.0]] {
        let r = minimize_constrained(&mut |x, c| (c[0] = -x[0] * x[0], x[0] + x[1] * x[1]).1, 1, 0, &at(&x0), &LinearOptions::default(), &no).unwrap();
        assert!(r.status == Status::Converged && r.f >= -1.0e-3 - 1e-9 && r.f < 1e-2 && r.x[0].abs() <= 1e-3 + 1e-9, "{r:?}");
        above += usize::from(r.f > 1e-3);
    }
    assert!(above > 0);
}
