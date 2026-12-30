//! Data over the whole range of f64: every answer other than NUMERICAL passes lp-check, nothing panics or hangs.
mod common;
use common::*;
use lp_dual::*;

fn go(p: &Problem, count: &mut [usize; 6]) {
    let mut calls = 0;
    let s = solve(p, &Options::default(), None, &mut || {
        calls += 1;
        calls > 5_000_000
    })
    .unwrap();
    let k = match s.status {
        Status::Optimal => 0,
        Status::Infeasible => 1,
        Status::Unbounded => 2,
        Status::Numerical => 3,
        Status::InfeasibleWithin => 4,
        Status::NearUnbounded => 5,
        other => panic!("{other:?} {p:?}"),
    };
    count[k] += 1;
    check(p, &s);
}

fn wild(g: &mut Rng, reach: i64) -> Problem {
    let (m, n) = (g.int(1, 5) as usize, g.int(1, 6) as usize);
    let num = |g: &mut Rng| g.int(-9, 9) * 10f64.powi(g.int(-reach, reach) as i32);
    let a: Vec<Vec<f64>> =
        (0..m).map(|_| (0..n).map(|_| if g.below(3) == 0 { 0.0 } else { num(g) }).collect()).collect();
    let mut side = |k: usize| -> (Vec<f64>, Vec<f64>) {
        (0..k)
            .map(|_| {
                let (x, y) = (num(g), num(g));
                match g.below(4) {
                    0 => (x.min(y), x.max(y)),
                    1 => (x, INF),
                    2 => (-INF, x),
                    _ => (0.0, INF),
                }
            })
            .unzip()
    };
    let ((rl, ru), (l, u)) = (side(m), side(n));
    let c: Vec<f64> = (0..n).map(|_| num(g)).collect();
    dense(&a, &c, &rl, &ru, &l, &u)
}

#[test]
fn wild_magnitudes() {
    let runs: Vec<_> = [3, 12, 40, 150, 306]
        .into_iter()
        .map(|reach| {
            std::thread::spawn(move || {
                let mut g = Rng(7 + reach as u64);
                let mut count = [0; 6];
                for _ in 0..4000 {
                    go(&wild(&mut g, reach), &mut count);
                }
                (reach, count)
            })
        })
        .collect();
    for r in runs {
        let (reach, count) = r.join().unwrap();
        println!("10^+-{reach}: optimal, infeasible, unbounded, numerical, infeasible within, near unbounded {count:?}");
        // moderate ranges rarely end without an answer
        assert!(reach > 3 || count[3] < 40, "{count:?}");
    }
}

#[test]
fn an_activity_that_overflows_is_not_feasible() {
    // the row is inf - inf in double arithmetic
    let p = dense(&[vec![1e300, -1e300]], &[1.0, 1.0], &[5.0], &[6.0], &[1e300; 2], &[1e300; 2]);
    go(&p, &mut [0; 6]);
    let s = solve(&p, &Options::default(), None, &mut || false).unwrap();
    assert_ne!(s.status, Status::Optimal);
}

#[test]
fn a_ray_found_by_the_primal_simplex() {
    // x_3 may grow for ever; the primal ratio test once took an infinite step here and the run did not end
    let p = dense(
        &[vec![0.0, 0.006, 3e11]],
        &[8000.0, 0.009, -3e8],
        &[0.0],
        &[INF],
        &[1e-5, -INF, 0.0],
        &[INF, -2e-5, INF],
    );
    for (scale, perturb) in [(true, true), (true, false), (false, true), (false, false)] {
        let mut calls = 0;
        let o = Options { scale, perturb, ..Options::default() };
        let s = solve(&p, &o, None, &mut || {
            calls += 1;
            calls > 1000
        })
        .unwrap();
        assert_eq!(s.status, Status::Unbounded);
        check(&p, &s);
    }
}

#[test]
fn garbage() {
    // arbitrary bit patterns, broken structure, arbitrary starting bases and options
    let runs: Vec<_> = (0..4)
        .map(|t| {
            std::thread::spawn(move || {
                let mut g = Rng(1000 + t);
                let (mut errors, mut solved) = (0, 0);
                for _ in 0..10_000 {
                    let mut p = wild(&mut g, 5);
                    for _ in 0..g.below(3) {
                        let v = f64::from_bits(g.next());
                        let k = g.next() as usize;
                        let put = |v: f64, x: &mut Vec<f64>| {
                            let len = x.len();
                            if len > 0 {
                                x[k % len] = v;
                            }
                        };
                        match g.below(8) {
                            0 => put(v, &mut p.values),
                            1 => put(v, &mut p.c),
                            2 => put(v, &mut p.l),
                            3 => put(v, &mut p.u),
                            4 => put(v, &mut p.rl),
                            5 => put(v, &mut p.ru),
                            6 => p.colptr[k % (p.n + 1)] = g.below(12) as usize,
                            _ => {
                                if !p.rowind.is_empty() {
                                    let len = p.rowind.len();
                                    p.rowind[k % len] = g.below(p.m as i64 + 1) as usize;
                                }
                            }
                        }
                    }
                    let mut all = vec![VarStatus::Basic; p.m];
                    for _ in 0..p.n {
                        let at = g.below(all.len() as i64 + 1) as usize;
                        let s = [VarStatus::AtLower, VarStatus::AtUpper, VarStatus::Free][g.below(3) as usize];
                        all.insert(at, s);
                    }
                    let rows = all.split_off(p.n);
                    let start = Basis { cols: all, rows };
                    let o = Options {
                        scale: g.below(2) == 0,
                        perturb: g.below(2) == 0,
                        seed: g.next(),
                        max_iterations: if g.below(9) == 0 { 2 } else { usize::MAX },
                        primal_tol: 10f64.powi(-g.int(3, 10) as i32),
                        dual_tol: 10f64.powi(-g.int(3, 10) as i32),
                        room: usize::MAX,
                    };
                    let from = if g.below(2) == 0 { Some(&start) } else { None };
                    match solve(&p, &o, from, &mut || false) {
                        Err(_) => errors += 1,
                        Ok(s) => {
                            solved += 1;
                            check_with(&p, &s, &o);
                        }
                    }
                }
                (errors, solved)
            })
        })
        .collect();
    for r in runs {
        let (errors, solved) = r.join().unwrap();
        println!("errors {errors}, solved {solved}");
        assert!(errors > 500 && solved > 500);
    }
}

#[test]
fn every_seed_works() {
    // the state of the generator may not be 0
    let p = dense(&[vec![1.0, 1.0]], &[1.0, 2.0], &[1.0], &[INF], &[0.0; 2], &[INF; 2]);
    for seed in [0, 1, u64::MAX, 88_172_645_463_325_252] {
        let s = solve(&p, &Options { seed, ..Options::default() }, None, &mut || false).unwrap();
        check(&p, &s);
        assert_eq!(s.objective, 1.0);
    }
}

#[test]
fn right_answers_at_the_ends_of_the_range() {
    let s = run(&dense(&[], &[5e-324], &[], &[], &[0.0], &[INF]));
    assert_eq!((s.status, s.z[0]), (Status::Optimal, 5e-324));
    let s = run(&dense(&[vec![1.0]], &[0.0], &[-INF], &[INF], &[-f64::MAX], &[INF]));
    assert_eq!((s.status, s.x[0]), (Status::Optimal, -f64::MAX));
}

#[test]
fn sums_that_round_to_the_largest_double() {
    // c'x = -(f64::MAX + 5e-324)
    let s = run(&dense(&[], &[-f64::MAX, 5e-324], &[], &[], &[1.0, -1.0], &[1.0, -1.0]));
    assert_eq!((s.status, s.objective), (Status::Optimal, -f64::MAX));
    // every answer to problems made of the ends of the range is accepted
    let mut g = Rng(31);
    let mut count = [0; 6];
    let num = |g: &mut Rng| {
        let v = [0.0, 5e-324, 1e-310, f64::MIN_POSITIVE, 1.0, f64::MAX][g.below(6) as usize];
        if g.below(2) == 0 { v } else { -v }
    };
    for _ in 0..15_000 {
        let (m, n) = (g.below(4) as usize, g.int(1, 4) as usize);
        let a: Vec<Vec<f64>> = (0..m).map(|_| (0..n).map(|_| num(&mut g)).collect()).collect();
        let c: Vec<f64> = (0..n).map(|_| num(&mut g)).collect();
        let mut side = |k: usize| -> (Vec<f64>, Vec<f64>) {
            (0..k)
                .map(|_| {
                    let (x, y) = (num(&mut g), num(&mut g));
                    [(x.min(y), x.max(y)), (x, INF), (-INF, x), (x, x), (-INF, INF)][g.below(5) as usize]
                })
                .unzip()
        };
        let ((rl, ru), (l, u)) = (side(m), side(n));
        go(&dense(&a, &c, &rl, &ru, &l, &u), &mut count);
    }
    println!("ends of the range: {count:?}");
}

#[test]
fn a_ray_with_a_huge_feasible_point() {
    // unbounded; the first feasible point found has a residual above 1e-7, but there are smaller points
    let p = dense(
        &[vec![0.0, -90000.0, 70000.0], vec![-900.0, 0.0008, 0.0]],
        &[8.0, 7000.0, -0.0001],
        &[-INF, 0.0001],
        &[-2000.0, INF],
        &[-INF, -40000.0, -INF],
        &[70.0, INF, INF],
    );
    let s = run(&p);
    assert!(matches!(s.status, Status::Unbounded | Status::NearUnbounded), "{s:?}");
}

#[test]
fn violations_near_the_largest_double() {
    // x >= 1.7e308 as a column, x <= -1.7e308 as a row: the residual is infinite, the other numbers are right
    let p = dense(&[vec![1.0]], &[0.0], &[-INF], &[-1.7e308], &[1.7e308], &[INF]);
    run(&p);
    let mut g = Rng(41);
    let mut infinite = 0;
    for _ in 0..20_000 {
        let (m, n) = (g.int(1, 3) as usize, g.int(1, 3) as usize);
        let far = |g: &mut Rng| [1.7e308, -1.7e308, 1e308, -1e308, 1.0, 0.0][g.below(6) as usize];
        let a: Vec<Vec<f64>> = (0..m).map(|_| (0..n).map(|_| g.int(-2, 2)).collect()).collect();
        let mut side = |k: usize| -> (Vec<f64>, Vec<f64>) {
            (0..k).map(|_| (far(&mut g), far(&mut g))).map(|(x, y)| if x < y { (x, y) } else { (x, INF) }).unzip()
        };
        let ((rl, ru), (l, u)) = (side(m), side(n));
        let p = dense(&a, &vec![1.0; n], &rl, &ru, &l, &u);
        let o = Options { max_iterations: g.below(4) as usize, ..Options::default() };
        let s = solve(&p, &o, None, &mut || false).unwrap();
        check_with(&p, &s, &o);
        infinite += (s.residuals.primal == INF && s.residuals.dual < INF) as usize;
    }
    println!("only the primal residual infinite: {infinite}");
    assert!(infinite > 0);
}

#[test]
fn answers_that_say_too_much_or_nothing_are_refused() {
    let o = Options::default();
    // 1e-6 x >= 1 without an upper bound on x: a radius of 1e6 is true, but no answer
    let p = dense(&[vec![1e-6]], &[0.0], &[1.0], &[INF], &[-INF], &[INF]);
    let q = dense(&[vec![1e-9]], &[0.0], &[1.0], &[INF], &[-INF], &[INF]);
    let mut s = solve(&p, &Options { max_iterations: 0, ..o }, None, &mut || false).unwrap();
    assert!(judge(&p, &s, &o).is_ok());
    let proof = |v: f64, radius: f64| Proof::Farkas { y: vec![1.0], z: vec![-v], margin: 1.0 - 1e-15, radius };
    s.status = Status::InfeasibleWithin;
    s.proof = proof(1e-6, 0.9e6);
    assert!(judge(&p, &s, &o).is_err());
    s.proof = proof(1e-9, 0.9e9);
    assert!(judge(&q, &s, &o).is_ok());
    // infinite residuals without a reason; NaN; no such crossed bounds
    s.status = Status::Limit;
    s.proof = Proof::None;
    s.residuals = Residuals { primal: INF, dual: INF, gap: INF };
    assert!(judge(&p, &s, &o).is_err());
    s.x[0] = f64::NAN;
    assert!(judge(&p, &s, &o).is_err());
    s.status = Status::Infeasible;
    for proof in [Proof::CrossedRow(0), Proof::CrossedRow(7), Proof::CrossedCol(7), Proof::CrossedRow(usize::MAX)] {
        s.proof = proof;
        assert!(judge(&p, &s, &o).is_err());
    }
    // min -1e-8 x over x >= 0 is not optimal at 0: the dual tolerance goes with the largest cost
    let small = dense(&[vec![1.0]], &[-1e-8], &[-INF], &[INF], &[0.0], &[INF]);
    let mut s = solve(&small, &Options { max_iterations: 0, ..o }, None, &mut || false).unwrap();
    assert!(judge(&small, &s, &o).is_ok() && s.residuals.dual == 1e-8);
    (s.status, s.proof) = (Status::Optimal, Proof::None);
    assert!(judge(&small, &s, &o).is_err());
    // crossed bounds with sides of every kind
    let p = dense(&[vec![1.0; 3]], &[1.0; 3], &[2.0], &[1.0], &[0.0, -INF, -INF], &[1.0, 1.0, INF]);
    assert_eq!(run(&p).proof, Proof::CrossedRow(0));
}

#[test]
#[ignore = "20 s; proof.rs tests the exact sum in a fast way"]
fn a_radius_over_millions_of_columns() {
    // equal free columns (p, q), p sum(x) >= 1, q sum(x) <= h: the sum of 5 10^6 equal |z_j| has to be exact
    let (n, a, b, h) = (5_000_000, 0.64454, 1.3755305, 0.781);
    let p = Problem {
        m: 2,
        n,
        colptr: (0..=n).map(|j| 2 * j).collect(),
        rowind: (0..2 * n).map(|k| k % 2).collect(),
        values: (0..2 * n).map(|k| if k % 2 == 0 { a } else { b }).collect(),
        c: vec![0.0; n],
        rl: vec![1.0, -INF],
        ru: vec![INF, h],
        l: vec![-INF; n],
        u: vec![INF; n],
    };
    let s = solve(&p, &Options::default(), None, &mut || false).unwrap();
    assert!(matches!(s.proof, Proof::Farkas { radius, .. } if radius < INF));
    if let Err(e) = judge(&p, &s, &Options::default()) {
        panic!("{e}");
    }
}

#[test]
fn no_answer_makes_the_check_panic() {
    // answers with some numbers replaced: whatever lp-check says, it says it (the debug build has its assertions on)
    let mut g = Rng(77);
    let (mut held, mut refused) = (0, 0);
    for t in 0..10_000 {
        let p = wild(&mut g, [2, 20, 150, 306][t % 4]);
        let o = Options::default();
        let mut s = solve(&p, &o, None, &mut || false).unwrap();
        for _ in 0..g.int(1, 2) as usize {
            let v = match g.below(5) {
                0 => f64::from_bits(g.next()),
                1 => [INF, -INF, f64::NAN][g.below(3) as usize],
                2 => [0.0, f64::MAX, -f64::MAX, 5e-324][g.below(4) as usize],
                _ => g.int(-9, 9),
            };
            let k = g.next() as usize;
            let put = |x: &mut Vec<f64>| {
                let len = x.len();
                x[k % len] = v;
            };
            match (g.below(10), &mut s.proof) {
                (0, _) => put(&mut s.x),
                (1, _) => put(&mut s.y),
                (2, _) => put(&mut s.z),
                (3, _) => s.objective = v,
                (4, _) => s.residuals.primal = v,
                (5, _) => s.residuals.dual = v,
                (6, _) => s.residuals.gap = v,
                (7, Proof::Farkas { y, z, .. }) => put(if k % 2 == 0 { y } else { z }),
                (7, Proof::Ray { d, .. }) => put(d),
                (8, Proof::Farkas { margin, .. }) => *margin = v,
                (8, Proof::Ray { cost, .. }) => *cost = v,
                (9, Proof::Farkas { radius, .. }) => *radius = v,
                (9, Proof::Ray { defect, .. }) => *defect = v,
                _ => {}
            }
        }
        *(if judge(&p, &s, &o).is_ok() { &mut held } else { &mut refused }) += 1;
    }
    println!("held {held}, refused {refused}");
    assert!(held > 250 && refused > 5000);
}

/// Statuses for problems with feasible points that no f64 or no point of ordinary size is: never a complete proof.
#[test]
fn feasible_far_away() {
    // x = 1e310; x2 about 1e309
    let far = dense(&[vec![1e-150]], &[0.0], &[1e160], &[INF], &[-INF], &[INF]);
    let a = [vec![1.0, -1.0], vec![-1.0, 1.0 + 1e-10]];
    let near_one = dense(&a, &[1.0, 1.0], &[1e299, 0.0], &[INF; 2], &[0.0; 2], &[INF; 2]);
    for p in [far, near_one] {
        for (scale, perturb) in [(true, true), (true, false), (false, true), (false, false)] {
            let o = Options { scale, perturb, ..Options::default() };
            let s = solve(&p, &o, None, &mut || false).unwrap();
            check_with(&p, &s, &o);
            assert!(!matches!(s.status, Status::Infeasible | Status::Unbounded), "{s:?}");
        }
    }
}

#[test]
fn a_small_multiplier_on_an_infinite_side() {
    // the optimum is -618. At -600 every multiplier is right up to 9e-8, so that this passes for an optimum by the
    // tolerances, and it was once returned without scaling
    let a = [vec![0.0, 30000.0], vec![-10000.0, 3000.0], vec![0.0002, -200.0]];
    let p = dense(&a, &[0.0009, 60000.0], &[-300.0, -0.7, -2.0], &[-300.0, INF, 900.0], &[-INF; 2], &[INF; 2]);
    for scale in [true, false] {
        let o = Options { scale, ..Options::default() };
        let s = solve(&p, &o, None, &mut || false).unwrap();
        check_with(&p, &s, &o);
        assert!(s.status == Status::Optimal && (s.objective + 618.0).abs() < 1e-6, "{s:?}");
    }
}

#[test]
fn nearly_parallel_rows() {
    // x1 - x2 >= 1 and x1 <= (1 + 9e-10) x2 meet at x2 = 1.11e9: a multiplier of 9e-10 counts as zero, and the radius
    // says how far the proof reaches
    let a = [vec![1.0, -1.0], vec![-1.0, 1.0 + 9e-10]];
    let s = run(&dense(&a, &[1.0, 1.0], &[1.0, 0.0], &[INF; 2], &[0.0; 2], &[INF; 2]));
    assert_eq!(s.status, Status::InfeasibleWithin);
    assert!(matches!(s.proof, Proof::Farkas { radius, .. } if radius > 1.1e9 && radius < 1.12e9), "{s:?}");
    // ordinary decimals; the exact optimum is 1725252350.6
    let s = run(&dense(
        &[
            vec![0.0, 0.99, -3.07, -0.18, 0.0, 0.0],
            vec![-5.74, 0.0, 0.0, 0.0, -2.69, 5.74],
            vec![0.0, 0.9900000009900001, -3.07, -0.18, 0.0, 0.0],
        ],
        &[0.0, 8.54, 0.0, 4.53, 2.75, 1.54],
        &[-INF, -INF, 7.5],
        &[7.3, INF, INF],
        &[1.57, -INF, 8.76, 1.27, -8.74, -8.84],
        &[INF, INF, INF, INF, -7.74, INF],
    ));
    let known = s.status == Status::Optimal && (s.objective - 1725252350.6).abs() < 1.0;
    assert!(known || s.status == Status::InfeasibleWithin, "{s:?}");
}

#[test]
fn feasible_beyond_the_range() {
    // 1e-160 x >= 1e160 has the solution 1e320, which no f64 is: not INFEASIBLE
    for l in [-INF, 0.0] {
        let p = dense(&[vec![1e-160]], &[0.0], &[1e160], &[INF], &[l], &[INF]);
        let s = run(&p);
        assert_eq!(s.status, Status::InfeasibleWithin);
        assert!(matches!(s.proof, Proof::Farkas { radius, .. } if radius == f64::MAX));
    }
}

#[test]
fn a_ray_with_a_defect_is_not_unbounded() {
    // min -x with 1e-10 x <= 1 has the optimum -1e10
    let p = dense(&[vec![1e-10]], &[-1.0], &[-INF], &[1.0], &[0.0], &[INF]);
    let s = run(&p);
    assert_eq!((s.status, s.objective), (Status::Optimal, -1e10));
    let o = Options { scale: false, ..Options::default() };
    let s = solve(&p, &o, None, &mut || false).unwrap();
    check_with(&p, &s, &o);
    assert_eq!(s.status, Status::NearUnbounded);
}
