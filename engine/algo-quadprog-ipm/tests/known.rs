//! Worked examples, statuses, errors, limits.
mod common;
use common::*;
use qp_check::Refused;
use qp_ipm::{solve, Certificate, Csc, Error, Options, Problem, Solution, Status};

fn run(pr: &Problem) -> Solution {
    let s = solve(pr, &Options::default()).unwrap();
    judge(pr, &s, 1e-8).unwrap();
    s
}
fn optimal(pr: &Problem, f: f64, x: &[f64], tol: f64) -> Solution {
    let s = run(pr);
    assert_eq!(s.status, Status::Optimal);
    assert!((s.objective - f).abs() <= tol * (1.0 + f.abs()), "{} {f}", s.objective);
    for (a, b) in s.x.iter().zip(x) {
        assert!((a - b).abs() < 1e-4, "{:?} {x:?}", s.x);
    }
    s
}

#[test]
fn textbook() {
    // Nocedal and Wright, Example 16.4, without the constant 7.25
    let a: &[&[f64]] = &[&[1.0, -2.0], &[-1.0, -2.0], &[-1.0, 2.0]];
    let pr = dense(&[&[2.0, 0.0], &[0.0, 2.0]], &[-2.0, -5.0], a, &[-2.0, -6.0, -2.0], &[INF; 3], &[0.0; 2], &[INF; 2]);
    let s = optimal(&pr, 0.8 - 7.25, &[1.4, 1.7], 1e-7);
    assert!((s.y[0] - 0.8).abs() < 1e-5 && s.y[1].abs() < 1e-5);
    // Hock and Schittkowski 21: 0.01 x1^2 + x2^2 - 100, 10 x1 - x2 >= 10, optimum -99.96 at (2, 0)
    let pr = dense(&[&[0.02, 0.0], &[0.0, 2.0]], &[0.0; 2], &[&[10.0, -1.0]], &[10.0], &[INF], &[2.0, -50.0], &[50.0; 2]);
    optimal(&pr, 0.04, &[2.0, 0.0], 1e-7);
    // Hock and Schittkowski 35, optimum 1/9 with the constant 9, at (4/3, 7/9, 4/9)
    let p: &[&[f64]] = &[&[4.0, 2.0, 2.0], &[2.0, 4.0, 0.0], &[2.0, 0.0, 2.0]];
    let pr = dense(p, &[-8.0, -6.0, -4.0], &[&[1.0, 1.0, 2.0]], &[-INF], &[3.0], &[0.0; 3], &[INF; 3]);
    optimal(&pr, 1.0 / 9.0 - 9.0, &[4.0 / 3.0, 7.0 / 9.0, 4.0 / 9.0], 1e-7);
    // Hock and Schittkowski 76, optimum -4.681818...
    let p: &[&[f64]] = &[&[2.0, 0.0, -1.0, 0.0], &[0.0, 1.0, 0.0, 0.0], &[-1.0, 0.0, 2.0, 1.0], &[0.0, 0.0, 1.0, 1.0]];
    let a: &[&[f64]] = &[&[1.0, 2.0, 1.0, 1.0], &[3.0, 1.0, 2.0, -1.0], &[0.0, 1.0, 4.0, 0.0]];
    let pr = dense(p, &[-1.0, -3.0, 1.0, -1.0], a, &[-INF, -INF, 1.5], &[5.0, 4.0, INF], &[0.0; 4], &[INF; 4]);
    optimal(&pr, -103.0 / 22.0, &[], 1e-7);
}

#[test]
fn projection_on_the_simplex() {
    // min |x - c|^2 / 2, sum x = 1, x >= 0: x = max(c - t, 0), t from the sorted c
    let mut r = Rng(5);
    for n in [1, 2, 7, 40, 300] {
        let c: Vec<f64> = (0..n).map(|_| 2.0 * r.unit() - 0.5).collect();
        let mut s = c.clone();
        s.sort_by(|a, b| b.total_cmp(a));
        let (mut t, mut sum) = (0.0, 0.0);
        for (k, v) in s.iter().enumerate() {
            sum += v;
            let u = (sum - 1.0) / (k + 1) as f64;
            if *v > u {
                t = u;
            }
        }
        let x: Vec<f64> = c.iter().map(|v| (v - t).max(0.0)).collect();
        let f: f64 = x.iter().zip(&c).map(|(a, b)| a * (0.5 * a - b)).sum();
        let pr = Problem {
            p: csc(n, n, |i, j| (i == j) as u8 as f64),
            q: c.iter().map(|v| -v).collect(),
            a: csc(1, n, |_, _| 1.0),
            rl: vec![1.0],
            ru: vec![1.0],
            l: vec![0.0; n],
            u: vec![INF; n],
        };
        optimal(&pr, f, &x, 1e-7);
    }
}

#[test]
fn empty_and_trivial() {
    let none = dense(&[], &[], &[], &[], &[], &[], &[]);
    assert_eq!(run(&none).status, Status::Optimal);
    // no rows; fixed columns; empty rows, one of them impossible
    optimal(&dense(&[&[2.0]], &[-2.0], &[], &[], &[], &[-INF], &[INF]), -1.0, &[1.0], 1e-8);
    optimal(&dense(&[&[2.0, 1.0], &[1.0, 2.0]], &[-2.0, 0.0], &[&[1.0, 1.0]], &[1.0], &[9.0], &[0.0, 3.0], &[INF, 3.0]), 9.0, &[0.0, 3.0], 1e-8);
    optimal(&dense(&[], &[1.0], &[&[0.0]], &[-1.0], &[2.0], &[4.0], &[4.0]), 4.0, &[4.0], 1e-12);
    assert_eq!(run(&dense(&[], &[1.0], &[&[0.0]], &[1.0], &[2.0], &[0.0], &[4.0])).status, Status::PrimalInfeasible);
    // two fixed columns that miss an equation
    assert_eq!(run(&dense(&[], &[1.0, 1.0], &[&[1.0, 1.0]], &[5.0], &[5.0], &[1.0; 2], &[1.0; 2])).status, Status::PrimalInfeasible);
}

#[test]
fn infeasible_unbounded_not_convex() {
    let i: &[&[f64]] = &[&[1.0, 0.0], &[0.0, 1.0]];
    let s = run(&dense(i, &[0.0; 2], &[&[1.0, 1.0]], &[3.0], &[INF], &[0.0; 2], &[1.0; 2]));
    assert_eq!(s.status, Status::PrimalInfeasible);
    // contradicting equations in free variables
    let s = run(&dense(i, &[0.0; 2], &[&[1.0, 1.0], &[2.0, 2.0]], &[1.0, 3.0], &[1.0, 3.0], &[-INF; 2], &[INF; 2]));
    assert_eq!(s.status, Status::PrimalInfeasible);
    // P curves in x1 only; x2 falls
    let s = run(&dense(&[&[1.0, 0.0], &[0.0, 0.0]], &[1.0, -1.0], &[&[1.0, -1.0]], &[-INF], &[4.0], &[0.0; 2], &[INF; 2]));
    assert_eq!(s.status, Status::DualInfeasible);
    // the same with P along the ray: bounded
    let s = run(&dense(&[&[1.0, 0.0], &[0.0, 1e-3]], &[1.0, -1.0], &[&[1.0, -1.0]], &[-INF], &[4.0], &[0.0; 2], &[INF; 2]));
    assert_eq!(s.status, Status::Optimal);
    // infeasible and with a falling direction: infeasible wins
    let s = run(&dense(&[], &[0.0, -1.0], &[&[1.0, 0.0]], &[3.0], &[INF], &[0.0; 2], &[1.0, INF]));
    assert_eq!(s.status, Status::PrimalInfeasible);
    // one eigenvalue -1e-3, also in bad units, and a zero on the diagonal
    for k in [1.0, 1e6, 1e-6] {
        let pr = dense(&[&[1.0, 1.001 * k], &[1.001 * k, k * k]], &[0.0; 2], &[], &[], &[], &[-1.0; 2], &[1.0; 2]);
        assert_eq!(run(&pr).status, Status::NotConvex);
    }
    assert_eq!(run(&dense(&[&[0.0, 1.0], &[1.0, 5.0]], &[0.0; 2], &[], &[], &[], &[0.0; 2], &[1.0; 2])).status, Status::NotConvex);
    assert_eq!(run(&dense(&[&[1e12, 0.0], &[0.0, -1.0]], &[0.0; 2], &[], &[], &[], &[0.0; 2], &[1.0; 2])).status, Status::NotConvex);
}

#[test]
fn broken_answers_are_refused() {
    let pr = dense(&[&[2.0, 0.0], &[0.0, 2.0]], &[-2.0, -5.0], &[&[1.0, -2.0]], &[-2.0], &[INF], &[0.0; 2], &[INF; 2]);
    let good = run(&pr);
    let spoil = |f: &dyn Fn(&mut Solution)| {
        let mut s = good.clone();
        f(&mut s);
        judge(&pr, &s, 1e-8).unwrap_err()
    };
    assert!(matches!(spoil(&|s| s.y[0] = -s.y[0]), Refused::SignY(0)));
    assert!(matches!(spoil(&|s| s.x[0] = -1e-9), Refused::Bound(0)));
    assert!(matches!(spoil(&|s| s.x[1] += 1e-4), Refused::Row(..) | Refused::Stationarity(..)));
    assert!(matches!(spoil(&|s| s.z[1] = 1e-4), Refused::Stationarity(1, ..) | Refused::PairColumn(1, ..)));
    assert!(matches!(spoil(&|s| (s.status, s.certificate) = (Status::PrimalInfeasible, Certificate::Farkas { y: vec![1.0], z: vec![-1.0, 0.0], margin: 1.0, radius: INF })), Refused::SignZ(0)));
    assert!(matches!(spoil(&|s| (s.status, s.certificate) = (Status::DualInfeasible, Certificate::Ray { d: vec![1.0, 1.0], defect: 0.0 })), Refused::Stated("defect", ..)));
    assert!(matches!(spoil(&|s| (s.status, s.certificate) = (Status::NotConvex, Certificate::Negative { v: vec![1.0, 1.0], value: -1.0 })), Refused::NoProof(_)));
    // every stated number
    let stated: [&dyn Fn(&mut Solution); 7] = [
        &|s| s.objective += 1e-14,
        &|s| s.dual_objective -= 1e-14,
        &|s| s.gap += 1e-13,
        &|s| s.primal_residual += 1e-13,
        &|s| s.dual_residual = 1e300,
        &|s| s.dual_residual = f64::NAN,
        &|s| s.factor_nonzeros = 0,
    ];
    for f in stated {
        assert!(matches!(spoil(f), Refused::Stated(..)));
    }
}

#[test]
fn full_or_upper() {
    let q = [1.0, -1.0];
    let full = dense(&[&[2.0, 1.0], &[1.0, 2.0]], &q, &[], &[], &[], &[-INF; 2], &[INF; 2]);
    let mut up = full.clone();
    up.p = csc(2, 2, |i, j| if i <= j { [[2.0, 1.0], [1.0, 2.0]][i][j] } else { 0.0 });
    assert_eq!(run(&full).x, run(&up).x);
    let mut bad = full.clone();
    bad.p.values[1] = 1.5;
    assert!(matches!(solve(&bad, &Options::default()), Err(Error::NotSymmetric { .. })));
    // lower triangle alone
    bad.p = csc(2, 2, |i, j| if i >= j { 1.0 } else { 0.0 });
    assert!(matches!(solve(&bad, &Options::default()), Err(Error::NotSymmetric { .. })));
}

#[test]
fn input_errors() {
    let ok = dense(&[&[1.0, 0.0], &[0.0, 1.0]], &[1.0, 1.0], &[&[1.0, 1.0]], &[0.0], &[1.0], &[0.0; 2], &[1.0; 2]);
    let e = |f: &dyn Fn(&mut Problem)| {
        let mut p = ok.clone();
        f(&mut p);
        solve(&p, &Options::default()).unwrap_err()
    };
    assert_eq!(e(&|p| p.p = zeros(2, 3)), Error::Size("P"));
    assert_eq!(e(&|p| p.a = zeros(2, 2)), Error::Size("A"));
    assert_eq!(e(&|p| p.ru.push(0.0)), Error::Size("ru"));
    assert_eq!(e(&|p| p.l.clear()), Error::Size("l"));
    assert_eq!(e(&|p| p.u.push(0.0)), Error::Size("u"));
    assert_eq!(e(&|p| p.a.colptr[1] = 7), Error::Structure("A"));
    assert_eq!(e(&|p| p.a.colptr.clear()), Error::Structure("A"));
    assert_eq!(e(&|p| p.a.rowind[0] = 1), Error::Structure("A"));
    assert_eq!(e(&|p| p.a = Csc { nrows: 1, ncols: 2, colptr: vec![0, 2, 2], rowind: vec![0, 0], values: vec![1.0; 2] }), Error::Duplicate { matrix: "A", row: 0, col: 0 });
    assert_eq!(e(&|p| p.a.values[0] = f64::NAN), Error::NotFinite("A"));
    assert_eq!(e(&|p| p.q[0] = INF), Error::NotFinite("q"));
    assert_eq!(e(&|p| p.rl[0] = 2.0), Error::BadRow(0));
    assert_eq!(e(&|p| p.rl[0] = f64::NAN), Error::BadRow(0));
    assert_eq!(e(&|p| p.l[1] = INF), Error::BadColumn(1));
    assert_eq!(e(&|p| p.l[1] = 1.5), Error::BadColumn(1));
    for tol in [0.0, 1.0, f64::NAN] {
        assert_eq!(solve(&ok, &Options { tol, ..Options::default() }).unwrap_err(), Error::BadOption("tol"));
    }
    assert!(matches!(solve(&ok, &Options { max_factor_entries: 3, ..Options::default() }), Err(Error::TooLarge(_))));
}

#[test]
fn limits_and_cancel() {
    let mut r = Rng(11);
    let n = 60;
    let b: Vec<f64> = (0..n * n).map(|_| r.unit() - 0.5).collect();
    let pr = Problem {
        p: csc(n, n, |i, j| (0..n).map(|k| b[k * n + i] * b[k * n + j]).sum()),
        q: b[..n].to_vec(),
        a: csc(20, n, |i, j| b[i * n + j]),
        rl: vec![-0.1; 20],
        ru: vec![0.1; 20],
        l: vec![-1.0; n],
        u: vec![1.0; n],
    };
    assert_eq!(run(&pr).status, Status::Optimal);
    let s = solve(&pr, &Options { max_iter: 2, ..Options::default() }).unwrap();
    assert_eq!((s.status, s.iterations), (Status::IterationLimit, 2));
    judge(&pr, &s, 1e-8).unwrap();
    // enough for all k iterations of a run, enough for the tolerance only, not enough
    let k = run(&pr).iterations;
    let limited = |max_iter| {
        let s = solve(&pr, &Options { max_iter, ..Options::default() }).unwrap();
        judge(&pr, &s, 1e-8).unwrap();
        assert_eq!(s.iterations, max_iter.min(k));
        s.status
    };
    let least = (1..=k).find(|&t| limited(t) == Status::Optimal).unwrap();
    assert!(least + 20 >= k && limited(least - 1) == Status::IterationLimit);
    assert!((least..k + 2).all(|t| limited(t) == Status::Optimal));
    // cancelled at the k-th question, for every k until it isn't
    for k in 0.. {
        let asked = std::cell::Cell::new(0usize);
        let stop = || {
            asked.set(asked.get() + 1);
            assert!(asked.get() <= k + 1, "asked again after a yes");
            asked.get() > k
        };
        let s = solve(&pr, &Options { cancel: Some(&stop), ..Options::default() }).unwrap();
        judge(&pr, &s, 1e-8).unwrap();
        if s.status == Status::Optimal {
            assert!(k > 5);
            break;
        }
        assert_eq!(s.status, Status::Cancelled);
        assert!(k < 10000);
    }
}

/// Many variables and little work for each: the questions come between the passes over the data too, and a yes there leaves nothing that
/// is taken for an answer.
#[test]
fn cancel_between_passes() {
    let n = 60_000;
    let cols = |at: usize, v: f64| Csc { nrows: at, ncols: n, colptr: (0..=n).collect(), rowind: (0..n).collect(), values: vec![v; n] };
    let mut r = Rng(3);
    // the second one has no optimum, and an auxiliary program is needed to see it
    for sides in [1.0, INF] {
        let pr = Problem { p: if sides == 1.0 { cols(n, 2.0) } else { zeros(n, n) }, q: (0..n).map(|_| r.unit() - 0.5).collect(), a: cols(n, 1.0), rl: vec![-1.0; n], ru: vec![sides; n], l: vec![-INF; n], u: vec![INF; n] };
        let mut k = 0;
        let mut answers = 0;
        while answers == 0 {
            let asked = std::cell::Cell::new(0usize);
            let stop = || {
                asked.set(asked.get() + 1);
                assert!(asked.get() <= k + 1, "asked again after a yes");
                asked.get() > k
            };
            let s = solve(&pr, &Options { cancel: Some(&stop), ..Options::default() }).unwrap();
            judge(&pr, &s, 1e-8).unwrap();
            assert!(asked.get() > k || s.status != Status::Cancelled);
            answers = (asked.get() <= k) as usize;
            k = (k + 1).max(k * 5 / 4);
        }
        assert!(k > 20, "{k}");
    }
}

/// Contradictions and directions of descent that are smaller than the tolerance: what f64 can prove is not called optimal.
#[test]
fn smaller_than_the_tolerance() {
    let one: &[&[f64]] = &[&[1.0], &[1.0]];
    for (t, d) in [(1.7e9, 10.0), (1.7e9, 1.0), (1.7e12, 1000.0)] {
        let s = run(&dense(&[&[1.0]], &[0.0], one, &[t, -INF], &[INF, t - d], &[-INF], &[INF]));
        assert!(s.status == Status::PrimalInfeasible || t > 1e12 && s.status == Status::InfeasibleWithin, "{t} {d} {:?}", s.status);
        let s = run(&dense(&[&[1.0]], &[0.0], one, &[t, -INF], &[INF, t + d], &[-INF], &[INF]));
        assert_eq!(s.status, Status::Optimal, "{t} {d}");
    }
    // P sees x1 + x2 only, and the cost of x1 - x2 is 1e-7
    let s = run(&dense(&[&[1.0, 1.0], &[1.0, 1.0]], &[-1.0, -1.0000001], &[], &[], &[], &[-INF; 2], &[INF; 2]));
    assert_eq!(s.status, Status::DualInfeasible);
}

/// A ray is found at once, but the program that looks for a feasible point does not fit into the memory: no answer, and no limit of
/// iterations was reached.
#[test]
fn a_ray_without_a_point() {
    let pr = dense(&[], &[-1.0], &[&[-1.0], &[1.0]], &[-INF, -1.0], &[-1.0, INF], &[-INF], &[INF]);
    assert_eq!(run(&pr).status, Status::DualInfeasible);
    let mut open = 0;
    for cap in 1..100 {
        match solve(&pr, &Options { max_factor_entries: cap, ..Options::default() }) {
            Err(e) => assert!(matches!(e, Error::TooLarge(_))),
            Ok(s) => {
                judge(&pr, &s, 1e-8).unwrap();
                assert!(matches!(s.status, Status::DualInfeasible | Status::Numerical), "{cap} {:?}", s.status);
                open += (s.status == Status::Numerical) as usize;
            }
        }
    }
    assert!(open > 0);
}

/// Variables that are all tiny: the floor of their unit (1) alone would accept points far from the optimum.
#[test]
fn tiny_variables() {
    for c in [1.0, 1e-3, 1e-6, 1e-9, 1e-12] {
        // the example of Nocedal and Wright in x = c x', with one more equation
        let p: &[&[f64]] = &[&[2.0 / c / c, 0.0, 0.0], &[0.0, 2.0 / c / c, 0.0], &[0.0, 0.0, 0.0]];
        let a: &[&[f64]] = &[&[1.0 / c, -2.0 / c, 0.0], &[-1.0 / c, -2.0 / c, 0.0], &[-1.0 / c, 2.0 / c, 0.0], &[1.0 / c, 1.0 / c, -1.0 / c]];
        let s = run(&dense(p, &[-2.0 / c, -5.0 / c, 0.0], a, &[-2.0, -6.0, -2.0, 0.0], &[INF, INF, INF, 0.0], &[0.0; 3], &[INF; 3]));
        assert_eq!(s.status, Status::Optimal);
        for (x, want) in s.x.iter().zip([1.4, 1.7, 3.1]) {
            assert!((x / c - want).abs() < 1e-5, "{c} {:?}", s.x);
        }
    }
}

/// One variable near 1e-5, optimum 9 at x = 1e-5: after the tolerance is met, two iterations gain little before the others do.
#[test]
fn tiny_box() {
    let a = [-3e8, -1e5, -0.9999999999999999, -2.9999999999999996, 300.0, 200.0, 2e7];
    let rl = [-INF, -3.0, -INF, -4.9999999999999996e-05, 0.002, -INF, 0.0];
    let ru = [-2000.0, 0.0, -9.999999999999999e-06, -9.999999999999999e-06, 0.004, 0.004, INF];
    let rows: Vec<&[f64]> = a.chunks(1).collect();
    let s = run(&dense(&[&[1e11]], &[4e5], &rows, &rl, &ru, &[-1e-5], &[2e-5]));
    assert!(s.status == Status::Optimal && (s.objective - 9.0).abs() < 1e-4, "{} {}", s.objective, s.iterations);
}

/// The questions of a run come often enough: no long stretch of work without one, whatever the shape.
#[test]
fn cancel_in_dense_blocks() {
    let n = 1500;
    let pr = Problem { p: csc(n, n, |i, j| if i == j { n as f64 } else if i < j { 0.5 } else { 0.0 }), q: vec![1.0; n], a: zeros(0, n), rl: vec![], ru: vec![], l: vec![-1.0; n], u: vec![1.0; n] };
    let asked = std::cell::Cell::new(0usize);
    let stop = || {
        asked.set(asked.get() + 1);
        false
    };
    let s = solve(&pr, &Options { cancel: Some(&stop), ..Options::default() }).unwrap();
    assert_eq!(s.status, Status::Optimal);
    println!("questions {}, iterations {}", asked.get(), s.iterations);
    // 5.6e8 multiplications for each factorisation, at most 7e7 between two questions (4 at once are one step)
    assert!(asked.get() > 8 * s.iterations, "{} {}", asked.get(), s.iterations);
}

/// The answers that must not depend on where 0 is, or on the units.
#[test]
fn offsets() {
    for t in [0.0, 1e6, 1.7e9, 1.7e12] {
        let ulp = 1e-7 + 1e-15 * t;
        // three events, at least 3 and 4 apart, none before t: the last one as early as possible
        let a: &[&[f64]] = &[&[-1.0, 1.0, 0.0], &[0.0, -1.0, 1.0]];
        let s = run(&dense(&[], &[0.0, 0.0, 1.0], a, &[3.0, 4.0], &[INF; 2], &[t; 3], &[INF; 3]));
        assert!(s.status == Status::Optimal && (s.x[2] - t - 7.0).abs() < ulp, "{t} {:?}", s.x);
        // x1 has nothing to do with the others
        let s = run(&dense(&[], &[1.0, 1.0, 2.0], &[&[0.0, 1.0, 1.0]], &[5.0], &[INF], &[t, 0.0, 0.0], &[INF, 2.0, 9.0]));
        assert!(s.status == Status::Optimal && (s.x[1] - 2.0).abs() < 1e-6 && (s.x[2] - 3.0).abs() < 1e-6, "{t} {:?}", s.x);
        let p: &[&[f64]] = &[&[1.0, 0.0, 0.0], &[0.0, 2.0, 0.0], &[0.0, 0.0, 2.0]];
        let s = run(&dense(p, &[-(t + 5.0), -6.0, 0.4], &[&[0.0, 1.0, 1.0]], &[1.0], &[1.0], &[t, -INF, -INF], &[t + 100.0, INF, INF]));
        assert!(s.status == Status::Optimal && (s.x[0] - t - 5.0).abs() < 1e-6 + ulp && (s.x[1] - 2.1).abs() < 1e-6, "{t} {:?}", s.x);
        // feasible: x2 = x1 + 40
        let s = run(&dense(&[], &[0.0; 2], &[&[1.0, -1.0], &[-1.0, 1.0]], &[-41.0, 39.0], &[INF; 2], &[t; 2], &[INF; 2]));
        assert_eq!(s.status, Status::Optimal, "{t}");
        // a separate free variable fixed at t by a row, next to a problem that is feasible, and next to contradicting rows
        let e: &[&[f64]] = &[&[1.0, 0.0], &[0.0, 0.0]];
        let far = t.max(1.0);
        let s = run(&dense(e, &[0.0; 2], &[&[1.0, 0.0], &[1.0, 0.0], &[0.0, 1.0]], &[0.0, 0.9, far], &[1.0, INF, far], &[-INF; 2], &[INF; 2]));
        assert!(s.status == Status::Optimal && (s.x[0] - 0.9).abs() < 1e-6, "{t} {:?}", s.x);
        let s = run(&dense(e, &[0.0; 2], &[&[1.0, 0.0], &[1.0, 0.0], &[0.0, 1.0]], &[1.0, -INF, far], &[1.0, 0.9, far], &[-INF; 2], &[INF; 2]));
        assert_eq!(s.status, Status::PrimalInfeasible, "{t}");
    }
}

/// A line through data at days counted from t: min sum r_i^2 / 2, b0 + b1 t_i + r_i = y_i, all free. A coefficient of 1.7e9 in a row
/// must not excuse an error in y, and the few numbers of size 1 in it must keep their weight.
#[test]
fn line_through_time_stamps() {
    let k = 40;
    let mut r = Rng(77);
    let y: Vec<f64> = (0..k).map(|i| 3.0 + 0.25 * i as f64 + r.int(4)).collect();
    // about the middle, by hand
    let mid = (k - 1) as f64 / 2.0;
    let mean = y.iter().sum::<f64>() / k as f64;
    let (mut a, mut b) = (0.0, 0.0);
    for (i, v) in y.iter().enumerate() {
        a += (i as f64 - mid) * v;
        b += (i as f64 - mid) * (i as f64 - mid);
    }
    let slope = a / b;
    let rest = |i: usize| y[i] - mean - slope * (i as f64 - mid);
    let f: f64 = (0..k).map(|i| 0.5 * rest(i) * rest(i)).sum();
    for (t, day) in [(0.0, 1.0), (1e6, 1.0), (0.0, 86400.0), (1.7e9, 86400.0), (1.7e12, 8.64e7)] {
        let rows = |i: usize, j: usize| match j {
            0 => 1.0,
            1 => t + day * i as f64,
            _ => (i == j - 2) as u8 as f64,
        };
        let pr = Problem { p: csc(k + 2, k + 2, |i, j| (i == j && i > 1) as u8 as f64), q: vec![0.0; k + 2], a: csc(k, k + 2, rows), rl: y.clone(), ru: y.clone(), l: vec![-INF; k + 2], u: vec![INF; k + 2] };
        let s = run(&pr);
        assert_eq!(s.status, Status::Optimal, "{t}");
        assert!((s.objective - f).abs() < 1e-3 * f, "{t} {} {f}", s.objective);
        assert!((s.x[1] * day - slope).abs() < 1e-3 * slope.abs(), "{t} {} {slope}", s.x[1] * day);
    }
}

/// The smallest eigenvalue of P is 1e-7: a residual within the tolerance would allow an error of 0.1 in x. Without inequalities the
/// iteration goes on while that helps.
#[test]
fn nearly_singular() {
    let e = 1e-7;
    let s = run(&dense(&[&[1.0, 1.0 - e], &[1.0 - e, 1.0]], &[-e, e], &[], &[], &[], &[-INF; 2], &[INF; 2]));
    assert!(s.status == Status::Optimal && (s.x[0] - 1.0).abs() < 1e-6 && (s.x[1] + 1.0).abs() < 1e-6, "{:?}", s.x);
}

/// Small coefficients: the optimum is far away, not missing.
#[test]
fn far_optima() {
    for c in [1e-6, 2e-8, 9e-9, 5e-9, 1e-10] {
        let s = run(&dense(&[], &[1.0, 0.0], &[&[c, 1.0]], &[2.0], &[INF], &[0.0; 2], &[INF, 1.0]));
        assert!(s.status == Status::Optimal && (s.x[0] * c - 1.0).abs() < 1e-6, "{c} {:?} {:?}", s.status, s.x);
        let s = run(&dense(&[], &[-1.0, 0.0], &[&[c, 1.0]], &[-INF], &[1.0], &[0.0; 2], &[INF; 2]));
        assert!(s.status == Status::Optimal && (s.x[0] * c - 1.0).abs() < 1e-6, "{c} {:?} {:?}", s.status, s.x);
    }
    // a cost of another size in a column of its own
    let s = run(&dense(&[&[1.0, 0.0], &[0.0, 0.0]], &[-1.0, 1e12], &[], &[], &[], &[-INF, 0.0], &[INF; 2]));
    assert!(s.status == Status::Optimal && (s.x[0] - 1.0).abs() < 1e-7);
}

/// Small objectives: a curvature of 1e-8, and the same portfolio for returns by day, minute and second.
#[test]
fn small_objectives() {
    for c in [1.0, 1e-4, 1e-8, 1e-12, 1e12] {
        let s = run(&dense(&[&[c]], &[-c], &[], &[], &[], &[0.0], &[10.0]));
        assert!(s.status == Status::Optimal && (s.x[0] - 1.0).abs() < 1e-6, "{c} {:?}", s.x);
    }
    let mut r = Rng(3);
    let (n, days) = (12, 60);
    let ret: Vec<f64> = (0..days * n).map(|k| (r.unit() + r.unit() - 1.0) * (1.0 + 0.2 * (k % n) as f64)).collect();
    let weights = |c: f64| {
        let p = csc(n, n, |i, j| c * (0..days).map(|t| ret[t * n + i] * ret[t * n + j]).sum::<f64>() / days as f64);
        let s = run(&Problem { p, q: vec![0.0; n], a: csc(1, n, |_, _| 1.0), rl: vec![1.0], ru: vec![1.0], l: vec![0.0; n], u: vec![INF; n] });
        assert_eq!(s.status, Status::Optimal);
        s.x
    };
    let w = weights(1.0);
    for c in [1e-4, 1e-7, 1e-9, 1e-12, 1e12] {
        for (a, b) in w.iter().zip(weights(c)) {
            assert!((a - b).abs() < 1e-6, "{c} {a} {b}");
        }
    }
}

/// f64 can prove more than the shift of 1e-10 in the test of convexity lets through.
#[test]
fn barely_indefinite() {
    for e in [1e-3, 1e-7, 5e-9, 9e-11, 1e-12] {
        let pr = dense(&[&[1.0, 1.0 + e], &[1.0 + e, 1.0]], &[-1.0; 2], &[], &[], &[], &[-INF; 2], &[INF; 2]);
        assert_eq!(run(&pr).status, Status::NotConvex, "{e}");
    }
    // many variables, a negative direction that involves all of them; singular P is accepted
    for n in [30, 700] {
        let p = |e: f64| csc(n, n, move |i, j| if i == j { 1.0 - 1.0 / n as f64 - e } else { -1.0 / n as f64 });
        let pr = |e: f64| Problem { p: p(e), q: vec![0.0; n], a: zeros(0, n), rl: vec![], ru: vec![], l: vec![-1.0; n], u: vec![1.0; n] };
        assert_eq!(run(&pr(1e-6)).status, Status::NotConvex);
        assert_eq!(run(&pr(0.0)).status, Status::Optimal);
    }
}

/// Dense rows and many variables: the factor is small, and so is what is held on the way to it.
#[test]
fn many_columns_few_dense_rows() {
    let (n, m) = (3000, 60);
    let mut r = Rng(8);
    let a: Vec<f64> = (0..n * m).map(|_| r.unit() - 0.5).collect();
    let pr = Problem { p: csc(n, n, |i, j| (i == j) as u8 as f64), q: (0..n).map(|_| r.unit() - 0.5).collect(), a: csc(m, n, |i, j| a[i * n + j]), rl: vec![-1.0; m], ru: vec![1.0; m], l: vec![0.0; n], u: vec![1.0; n] };
    let s = solve(&pr, &Options { max_factor_entries: 400_000, ..Options::default() }).unwrap();
    judge(&pr, &s, 1e-8).unwrap();
    assert_eq!(s.status, Status::Optimal);
}

/// min K/2 (x2 - x1 - s)^2 and a weak cost along (1, 1), where P is 0: the gap must be small against the objective, not against the
/// distance from 0. A smaller tolerance is a stricter one, or there is no answer.
#[test]
fn weak_cost_along_a_null_direction() {
    let (mut found, mut open) = (0, [0, 0]);
    let mut look = |pr: &Problem, f: f64, what: String| {
        for tol in [1e-8, 1e-12] {
            let s = solve(pr, &Options { tol, ..Options::default() }).unwrap();
            judge(pr, &s, tol).unwrap_or_else(|e| panic!("{what} {tol:e} {e:?}"));
            if s.status == Status::Optimal {
                assert!((s.objective - f).abs() <= 1e-6 * (1.0 + f.abs()), "{what} {tol:e}: {} {f}", s.objective);
                assert!(s.gap.abs() <= tol * (1.0 + s.objective.abs()), "{what} {tol:e}: gap {}", s.gap);
                found += 1;
            } else {
                assert_eq!(s.status, Status::Numerical, "{what} {tol:e}");
                open[(tol < 1e-8) as usize] += 1;
            }
        }
    };
    for t in [1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1.7e9] {
        for (k, w) in [(100.0, 0.1), (100.0, 0.01), (1e4, 0.1), (1e4, 0.01)] {
            // x1 >= t, x2 free: x1 = t, x2 = t + d
            let d = 10.0 - w / k;
            let f = 0.5 * k * d * d + w * t + (w - 10.0 * k) * d;
            let (p, q): (&[&[f64]], _) = (&[&[k, -k], &[-k, k]], [10.0 * k, w - 10.0 * k]);
            look(&dense(p, &q, &[], &[], &[], &[t, -INF], &[INF; 2]), f, format!("bound {t} {k} {w}"));
            look(&dense(p, &q, &[&[1.0, 0.0]], &[t], &[INF], &[-INF; 2], &[INF; 2]), f, format!("row {t} {k} {w}"));
        }
    }
    // in a box: x1 = u, x2 = u - b/k; f = -(1 - b) u - b^2 / 2k
    for (k, b, u, l1, u1) in [(4.0, 0.99999, 1e9, -1e9, 1e9), (25.0, 0.99999, 1e6, -1e6, 1e6), (1.0, 0.9984855433041642, 1e12, -1e12, INF)] {
        // the last one has x1 = u + 1/k and x2 = u instead
        let f = if u1 == INF { -(1.0 - b) * u - 0.5 / k } else { -(1.0 - b) * u - 0.5 * b * b / k };
        look(&dense(&[&[k, -k], &[-k, k]], &[-1.0, b], &[], &[], &[], &[l1, -u], &[u1, u]), f, format!("box {k} {u}"));
    }
    println!("weak cost: {found} optimal, {open:?} without an answer, for 1e-8 and 1e-12");
    assert!(open[0] <= 16);
}

/// Directions in which the objective falls for ever, but slowly: an exact ray is a proof whatever the slope is.
#[test]
fn slow_rays() {
    let s = run(&dense(&[&[1.0, -1.0], &[-1.0, 1.0]], &[-1.0, 1.0 - 1e-10], &[], &[], &[], &[-INF; 2], &[INF; 2]));
    assert_eq!(s.status, Status::DualInfeasible);
    let s = run(&dense(&[&[9.0, -15.0], &[-15.0, 25.0]], &[-21802647824.0, 36337746372.0], &[], &[], &[], &[-INF, -433509859.0], &[INF; 2]));
    assert_eq!(s.status, Status::DualInfeasible);
    // these were called optimal with a gap as large as the objective
    let p: &[&[f64]] = &[&[1.0, 0.0, 4.0, 4.0], &[0.0, 9.0, 12.0, 12.0], &[4.0, 12.0, 32.0, 32.0], &[4.0, 12.0, 32.0, 32.0]];
    let s = run(&dense(p, &[-3.0, 3.0000076635274056, -8.00000006226062, -8.000003173185812], &[], &[], &[], &[-INF; 4], &[INF, 5.0, INF, INF]));
    assert!(matches!(s.status, Status::DualInfeasible | Status::NearUnbounded), "{:?}", s.status);
    let p: &[&[f64]] = &[&[1.0, 4.0, 5.0, 2.0], &[4.0, 20.0, 18.0, 18.0], &[5.0, 18.0, 26.0, 5.0], &[2.0, 18.0, 5.0, 29.0]];
    let s = run(&dense(p, &[2.0001005085695542, 10.0, 9.0, 8.999999992032945], &[], &[], &[], &[-INF, -5.0, 6.0, -INF], &[INF; 4]));
    assert!(matches!(s.status, Status::DualInfeasible | Status::NearUnbounded), "{:?}", s.status);
}

/// A yes to the last question of a run that already has a ray and a point: the proof is returned, not Cancelled.
#[test]
fn cancel_after_the_proof() {
    let pr = dense(&[], &[-1.0], &[&[-1.0], &[1.0]], &[-INF, -1.0], &[-1.0, INF], &[-INF], &[INF]);
    let mut kept = 0;
    for k in 0..1000 {
        let asked = std::cell::Cell::new(0usize);
        let stop = || {
            asked.set(asked.get() + 1);
            asked.get() > k
        };
        let s = solve(&pr, &Options { cancel: Some(&stop), ..Options::default() }).unwrap();
        judge(&pr, &s, 1e-8).unwrap();
        if asked.get() <= k {
            break;
        }
        assert!(matches!(s.status, Status::Cancelled | Status::DualInfeasible), "{k} {:?}", s.status);
        kept += (s.status == Status::DualInfeasible) as usize;
    }
    println!("cancelled, but the proof was there: {kept}");
    assert!(kept > 0);
}

/// Rows of a free variable that contradict each other by less than the tolerance, in linear programs: the program that looks for the
/// smallest violation proves it.
#[test]
fn small_contradictions() {
    for d in [1.0, 2.0, 5.0] {
        for q in [0.0, 1.0, -1.0] {
            let s = run(&dense(&[], &[q], &[&[1.0], &[1.0]], &[1.7e9, -INF], &[INF, 1.7e9 - d], &[-INF], &[INF]));
            assert_eq!(s.status, Status::PrimalInfeasible, "{d} {q}");
        }
    }
}

/// Hock and Schittkowski 21: after the tolerance is met the iteration goes on, because the sum of the terms of the gap is still large.
#[test]
fn goes_on_after_the_tolerance() {
    let pr = dense(&[&[0.02, 0.0], &[0.0, 2.0]], &[0.0, 0.0], &[&[10.0, -1.0]], &[10.0], &[INF], &[2.0, -50.0], &[50.0, 50.0]);
    let limited = |max_iter| solve(&pr, &Options { max_iter, ..Options::default() }).unwrap();
    let first = (0..200).map(limited).find(|s| s.status == Status::Optimal).unwrap();
    let s = run(&pr);
    let off = |s: &Solution| (s.x[0] - 2.0).abs() + s.x[1].abs();
    println!("goes on: {} {}, errors {:e} {:e}", first.iterations, s.iterations, off(&first), off(&s));
    assert!((s.objective - 0.04).abs() < 1e-9 && s.x != first.x && off(&s) <= off(&first));
}

/// Five fixed variables whose row a'x <= 0 is 2^108 + 2^54 + 1 - 2^108 - 2^54 = 1, computed as 0: not Optimal. And decimal data whose
/// row is met only by the computed value: the stated residual covers what rounding hides.
#[test]
fn a_row_that_is_met_by_rounding() {
    let t = |e: i32| 2f64.powi(e);
    let (a, x) = ([t(54), t(27), 1.0, -t(54), -t(27)], [t(54), t(27), 1.0, t(54), t(27)]);
    let pr = Problem { p: zeros(5, 5), q: vec![0.0; 5], a: csc(1, 5, |_, j| a[j]), rl: vec![-INF], ru: vec![0.0], l: x.to_vec(), u: x.to_vec() };
    let s = run(&pr);
    assert_eq!(s.status, Status::Numerical);
    assert!(s.primal_residual >= 1.0);
    let a = [[0.4, -0.2], [-0.3, -0.2], [0.4, 0.4], [-0.5, 0.2]];
    let pr = Problem {
        p: csc(2, 2, |i, j| if i == 0 && j == 0 { 9.0 } else { 0.0 }),
        q: vec![0.4, 0.1],
        a: csc(4, 2, |i, j| a[i][j]),
        rl: vec![-0.3, -0.6, 0.55, -0.3],
        ru: vec![-0.3, INF, INF, INF],
        l: vec![-0.7, 0.2],
        u: vec![INF; 2],
    };
    assert_eq!(run(&pr).status, Status::Optimal);
    let a = [[-200.0, 0.1, 0.0, 0.0], [0.0, 0.0, 0.001, -3.0000000000000004], [1000.0, 0.0, 0.3, 300.0], [0.0; 4], [0.0, 0.0, -1.0, 0.0]];
    let pr = Problem {
        p: zeros(4, 4),
        q: vec![0.0, 0.030000000000000006, 0.0, 0.0],
        a: csc(5, 4, |i, j| a[i][j]),
        rl: vec![-1.0, -INF, 30.0, 0.0, -300.0],
        ru: vec![-1.0, 1.0, INF, 0.0, INF],
        l: vec![-INF, -10.0, 300.0, -0.2],
        u: vec![0.01, -10.0, INF, -0.1],
    };
    assert_eq!(run(&pr).status, Status::Optimal);
}
/// Not claimed: where P is flat, q falls slowly and the bounds are far, the value can be far from the optimum -40. Every condition holds.
#[test]
fn a_slow_slope_toward_far_bounds() {
    let pr = Problem { p: csc(2, 2, |i, j| if i == j { 4.0 } else if i < j { -4.0 } else { 0.0 }), q: vec![3.0000000000000004e-08, 1e-08], a: zeros(0, 2), rl: vec![], ru: vec![], l: vec![-1e9; 2], u: vec![1e9; 2] };
    assert_eq!(run(&pr).status, Status::Optimal);
}

/// Data beyond 1e-150 to 1e150 is refused in words: with it a false ray and an optimum without a feasible point were possible. Near the
/// ends, and with bounds far out along a flat direction of P, every answer passes the exact conditions.
#[test]
fn the_range_of_the_data() {
    let plain = |q: &[f64], a: &[&[f64]], side: &[f64], l: f64, u: f64| {
        let n = q.len();
        Problem { p: zeros(n, n), q: q.to_vec(), a: csc(a.len(), n, |i, j| a[i][j]), rl: side.to_vec(), ru: side.to_vec(), l: vec![l; n], u: vec![u; n] }
    };
    let refused = |pr: &Problem| solve(pr, &Options::default()).unwrap_err();
    assert_eq!(refused(&plain(&[0.0, -1.0], &[&[1e308, -(1e308 - 1e300)], &[1.0, -1.0]], &[0.0; 2], 0.0, INF)), Error::Range("A"));
    assert_eq!(refused(&plain(&[0.0, 0.0, -1.0], &[&[1e160, -1e160, 1e-165], &[1.0, 0.0, -1.0], &[0.0, 1.0, -1.0]], &[0.0; 3], 0.0, INF)), Error::Range("A"));
    assert_eq!(refused(&plain(&[0.0], &[&[1e308]], &[1e308], -1.0, 0.0)), Error::Range("A"));
    assert!(refused(&plain(&[0.0], &[&[1e308]], &[1e308], -1.0, 0.0)).to_string().contains("1e150"));
    // the same inside
    assert_ne!(run(&plain(&[0.0, -1.0], &[&[1e150, -(1e150 - 1e142)], &[1.0, -1.0]], &[0.0; 2], 0.0, INF)).status, Status::DualInfeasible);
    assert_ne!(run(&plain(&[0.0, 0.0, -1.0], &[&[1e150, -1e150, 1e-150], &[1.0, 0.0, -1.0], &[0.0, 1.0, -1.0]], &[0.0; 3], 0.0, INF)).status, Status::DualInfeasible);
    assert_ne!(run(&plain(&[0.0], &[&[1e150]], &[1e150], -1.0, 0.0)).status, Status::Optimal);
    // both ends, in each part of the data
    let base = Problem { p: csc(1, 1, |_, _| 1.0), q: vec![1.0], a: csc(1, 1, |_, _| 1.0), rl: vec![-2.0], ru: vec![2.0], l: vec![-3.0], u: vec![3.0] };
    let part: [(&str, fn(&mut Problem) -> &mut f64, f64); 7] = [
        ("P", |p| &mut p.p.values[0], 1.0), ("q", |p| &mut p.q[0], -1.0), ("A", |p| &mut p.a.values[0], -1.0), ("rl", |p| &mut p.rl[0], -1.0),
        ("ru", |p| &mut p.ru[0], 1.0), ("l", |p| &mut p.l[0], -1.0), ("u", |p| &mut p.u[0], 1.0),
    ];
    for (name, at, sign) in part {
        for (v, bad) in [(1e150, false), (1e-150, false), (0.0, false), (1.0000001e150, true), (9.999999e-151, true), (5e-324, true), (f64::MAX, true)] {
            let mut pr = base.clone();
            *at(&mut pr) = sign * v;
            match solve(&pr, &Options::default()) {
                Err(e) => assert!(bad && e == Error::Range(name), "{name} {v:e} {e:?}"),
                Ok(s) => {
                    assert!(!bad, "{name} {v:e}");
                    judge(&pr, &s, 1e-8).unwrap_or_else(|e| panic!("{name} {v:e} {:?} {e:?}", s.status));
                }
            }
        }
    }
    let p = [[1.0, 3.0, 0.0], [0.0, 9.0, 0.0], [0.0, 0.0, 1.0]];
    run(&Problem { p: csc(3, 3, |i, j| p[i][j]), q: vec![0.0; 3], a: zeros(0, 3), rl: vec![], ru: vec![], l: vec![-2e8, -3e8, 10.0], u: vec![5e8, 4e8, 10.0] });
}
