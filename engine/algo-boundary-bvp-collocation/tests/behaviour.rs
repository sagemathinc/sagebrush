//! Failing and degenerate input, regions, options, counters, evaluation.
mod common;
use bvp_collocation::*;
use common::{certified, linspace};
use std::cell::Cell;

type P<'a, E = ()> = FnProblem<'a, E>;

const END: f64 = 1.25;
/// cos x + 2 sin x and its slope
fn wave(x: f64) -> (f64, f64) {
    (x.cos() + 2.0 * x.sin(), 2.0 * x.cos() - x.sin())
}
/// y'' = -y with the values of `wave` at 0 and END.
fn sine<'a>() -> P<'a> {
    FnProblem::new(
        |_, y, _, _, f| {
            f[0] = y[1];
            f[1] = -y[0];
            Ok(())
        },
        |a, b, _, g| {
            g[0] = a[0] - 1.0;
            g[1] = b[0] - wave(END).0;
            Ok(())
        },
    )
}
fn guess(m: usize) -> Guess {
    Guess::constant(linspace(0.0, END, m), &[1.0, 0.0], vec![]).unwrap()
}
fn at(s: &Solution, x: f64) -> Vec<f64> {
    s.eval(x, Outside::Refuse).unwrap().0
}

#[test]
fn defaults_solve_a_known_problem() {
    for o in [Options::bvp4c(2), Options::solve_bvp()] {
        let s = solve(&mut sine(), &guess(5), &o).unwrap();
        assert!(s.converged());
        for i in 0..=20 {
            let x = END * i as f64 / 20.0;
            let (y, d) = s.eval(x, Outside::Refuse).unwrap();
            assert!((y[0] - wave(x).0).abs() < 1e-3 && (d[0] - wave(x).1).abs() < 4e-3);
        }
    }
    assert_eq!((Options::bvp4c(3).max_nodes, Options::solve_bvp().max_nodes), (333, 1000));
}

#[test]
fn bad_input_is_refused() {
    let y = |m: usize| vec![0.0; 2 * m];
    for x in [vec![], vec![0.0], vec![0.0, 0.0], vec![0.0, 1.0, 0.5], vec![0.0, 0.0, 1.0], vec![0.0, 1.0, 1.0], vec![0.0, 0.5, 0.5, 0.5, 1.0], vec![0.0, f64::NAN], vec![0.0, f64::INFINITY], vec![f64::MIN, f64::MAX]] {
        assert!(Guess::new(x.clone(), y(x.len()), vec![]).is_err(), "{x:?}");
    }
    assert!(Guess::new(vec![0.0, 1.0], vec![], vec![]).is_err());
    assert!(Guess::new(vec![0.0, 1.0], vec![1.0; 3], vec![]).is_err());
    assert!(Guess::new(vec![0.0, 1.0], vec![f64::NAN; 2], vec![]).is_err());
    assert!(Guess::new(vec![0.0, 1.0], vec![1.0; 2], vec![f64::NAN]).is_err());
    let o = Options::bvp4c(2);
    let bad = [
        Options { rtol: 0.0, ..o.clone() },
        Options { rtol: f64::NAN, ..o.clone() },
        Options { atol: vec![], ..o.clone() },
        Options { atol: vec![0.0], ..o.clone() },
        Options { atol: vec![1.0; 3], ..o.clone() },
        Options { bc_tol: Some(-1.0), ..o.clone() },
        Options { typical_y: vec![0.0], ..o.clone() },
        Options { typical_p: vec![1.0, 1.0], ..o.clone() },
        Options { max_meshes: 0, ..o.clone() },
        Options { singular_term: Some(vec![0.0; 3]), ..o.clone() },
        Options { singular_term: Some(vec![f64::NAN; 4]), ..o.clone() },
    ];
    for o in bad {
        assert!(matches!(solve(&mut sine(), &guess(5), &o), Err(Error::Invalid(_))));
    }
    let mut one: P = FnProblem::new(|_, _, _, _, f| { f.fill(0.0); Ok(()) }, |a, _, _, g| { g[0] = a[0]; Ok(()) });
    let g1 = Guess::constant(vec![0.0, 1.0], &[1.0], vec![]).unwrap();
    assert!(matches!(solve(&mut one, &g1, &Options { complex_pairs: true, ..o.clone() }), Err(Error::Invalid(_))));
}

#[test]
fn user_errors_come_back_unchanged() {
    for stop in [1usize, 2, 5, 30] {
        let calls = Cell::new(0);
        let mut c: P<String> = FnProblem::new(
            |_, y, _, _, f| {
                calls.set(calls.get() + 1);
                if calls.get() == stop {
                    return Err(format!("stop {stop}"));
                }
                f[0] = y[1];
                f[1] = -y[0];
                Ok(())
            },
            |a, b, _, g| {
                g[0] = a[0];
                g[1] = b[0] - 2.0;
                Ok(())
            },
        );
        assert_eq!(solve(&mut c, &guess(5), &Options::bvp4c(2)).unwrap_err(), Error::User(format!("stop {stop}")));
        drop(c);
        assert_eq!(calls.get(), stop);
    }
    let mut c: P<u8> = FnProblem::new(|_, _, _, _, f| { f.fill(0.0); Ok(()) }, |_, _, _, _| Err(7));
    assert_eq!(solve(&mut c, &guess(5), &Options::bvp4c(2)).unwrap_err(), Error::User(7));
}

#[test]
fn non_finite_values() {
    // at the start
    for v in [f64::NAN, f64::INFINITY] {
        let mut c: P = FnProblem::new(move |x, _, _, _, f| { f.fill(if x > 0.7 { v } else { 0.0 }); Ok(()) }, |a, b, _, g| { g[0] = a[0]; g[1] = b[0]; Ok(()) });
        assert!(matches!(solve(&mut c, &guess(5), &Options::bvp4c(2)), Err(Error::NonFinite { x: Some(x) }) if x > 0.7));
        let mut c: P = FnProblem::new(|_, _, _, _, f| { f.fill(0.0); Ok(()) }, move |_, _, _, g| { g.fill(v); Ok(()) });
        assert!(matches!(solve(&mut c, &guess(5), &Options::bvp4c(2)), Err(Error::NonFinite { x: None })));
    }
    // a NaN only in a sliver that no node or midpoint of the first mesh meets: never "converged"
    for o in [Options::bvp4c(1), Options::solve_bvp()] {
        let d = 0.5 + 0.5 * (3.0f64 / 7.0).sqrt();
        let mut c: P = FnProblem::new(move |x, _, _, _, f| { f[0] = if (x - d).abs() < 1e-9 { f64::NAN } else { 1.0 }; Ok(()) }, |a, _, _, g| { g[0] = a[0]; Ok(()) });
        let one = Guess::constant(vec![0.0, 1.0], &[0.0], vec![]).unwrap();
        let s = solve(&mut c, &one, &Options { max_nodes: 2, ..o.clone() }).unwrap();
        assert_eq!((s.status, s.max_residual()), (Status::MeshLimit, f64::INFINITY));
        // with room for more nodes the sliver is passed over, as any sampling method does
        assert!(solve(&mut c, &one, &o).unwrap().converged());
    }
    // a NaN in the user's Jacobian
    let mut c = sine().with_rhs_jac(|_, _, _, _, d, _| { d.fill(f64::NAN); Ok(()) });
    assert_eq!(solve(&mut c, &guess(5), &Options::bvp4c(2)).unwrap().status, Status::NonFinite);
    // sqrt(y) next to its domain's edge: backward differences and shorter steps keep it going. y' = -sqrt(y), y(1) = 0.01
    let mut c: P = FnProblem::new(|_, y, _, _, f| { f[0] = -y[0].sqrt(); Ok(()) }, |_, b, _, g| { g[0] = b[0] - 0.01; Ok(()) });
    let s = solve(&mut c, &Guess::constant(linspace(0.0, 1.0, 5), &[1.0], vec![]).unwrap(), &Options::solve_bvp()).unwrap();
    assert!(s.converged() && (at(&s, 0.0)[0] - 0.36).abs() < 1e-3);
}

#[test]
fn problems_without_a_good_answer() {
    // Bratu beyond its critical value 3.51: no solution
    for o in [Options::bvp4c(2), Options::solve_bvp()] {
        let mut c: P = FnProblem::new(|_, y, _, _, f| { f[0] = y[1]; f[1] = -4.0 * y[0].exp(); Ok(()) }, |a, b, _, g| { g[0] = a[0]; g[1] = b[0]; Ok(()) });
        let s = solve(&mut c, &guess_unit(), &o).unwrap();
        assert!(!s.converged(), "{:?}", s.status);
        assert!(s.y().iter().all(|t| t.is_finite()));
    }
    // y(0) appears in no condition and twice at b: singular
    let mut c: P = FnProblem::new(|_, _, _, _, f| { f.fill(0.0); Ok(()) }, |_, b, _, g| { g[0] = b[0]; g[1] = b[0] - 1.0; Ok(()) });
    assert_eq!(solve(&mut c, &guess(5), &Options::bvp4c(2)).unwrap().status, Status::SingularJacobian);
    // a parameter without influence
    let mut c: P = FnProblem::new(|_, y, _, _, f| { f[0] = y[1]; f[1] = -y[0]; Ok(()) }, |a, b, _, g| { g[0] = a[0]; g[1] = b[0] - 2.0; g[2] = a[1] - 2.0; Ok(()) });
    let g = Guess::constant(linspace(0.0, 1.5, 5), &[1.0, 0.0], vec![1.0]).unwrap();
    assert_eq!(solve(&mut c, &g, &Options::bvp4c(2)).unwrap().status, Status::SingularJacobian);
    // boundary conditions that contradict S y(0) = 0
    let o = Options { singular_term: Some(vec![0.0, 0.0, 0.0, -2.0]), ..Options::bvp4c(2) };
    let mut c: P = FnProblem::new(|_, y, _, _, f| { f[0] = y[1]; f[1] = -y[0]; Ok(()) }, |a, b, _, g| { g[0] = a[1] - 1.0; g[1] = b[0]; Ok(()) });
    let s = solve(&mut c, &guess_unit(), &o).unwrap();
    assert!(!s.converged(), "{:?}", s.status);
    // limits
    let tight = Options { rtol: 1e-10, max_nodes: 20, ..Options::solve_bvp() };
    let s = solve(&mut sine(), &guess(5), &tight).unwrap();
    assert!(s.status == Status::MeshLimit && s.newton_converged && s.x().len() <= 20 && s.max_residual() > 1e-10);
    let s = solve(&mut sine(), &guess(5), &Options { max_meshes: 1, rtol: 1e-10, ..Options::solve_bvp() }).unwrap();
    assert_eq!(s.status, Status::IterationLimit);
    // an impossible tolerance ends, and a tolerance below 100 eps is raised
    let s = solve(&mut sine(), &guess(5), &Options { rtol: 1e-300, max_nodes: 5000, ..Options::solve_bvp() }).unwrap();
    assert!(!s.converged() && s.rtol_used == 100.0 * f64::EPSILON);
    // a boundary tolerance below rounding
    let s = solve(&mut sine(), &Guess::constant(linspace(0.0, 1.0, 5), &[1.0, 0.3], vec![]).unwrap(), &Options { bc_tol: Some(1e-300), ..Options::solve_bvp() }).unwrap();
    assert!(s.converged() == (s.max_bc <= 1e-300), "{:?}", s.status);
}
fn guess_unit() -> Guess {
    Guess::constant(linspace(0.0, 1.0, 5), &[0.0, 0.0], vec![]).unwrap()
}

#[test]
fn a_jump_in_f_is_resolved_or_reported() {
    let mut c: P = FnProblem::new(|x, _, _, _, f| { f[0] = if x < 0.3 { 0.0 } else { 1.0 }; Ok(()) }, |a, _, _, g| { g[0] = a[0]; Ok(()) });
    let g = Guess::constant(linspace(0.0, 1.0, 5), &[0.0], vec![]).unwrap();
    for o in [Options::bvp4c(1), Options::solve_bvp()] {
        let s = solve(&mut c, &g, &o).unwrap();
        // the integral norm accepts a short interval around the jump, the mean cannot
        assert_eq!(s.converged(), o.norm == IntervalNorm::L2, "{:?}", s.status);
        assert!((at(&s, 1.0)[0] - 0.7).abs() < 1e-2);
    }
}

#[test]
fn three_regions_with_a_parameter() {
    // y1' = region slope, y2' = p y1 with jumps at 1 and 2:
    // region 0 on [0,1], 1 on [1,2], 2 on [2,3]; y1' = r + 1, y1(0) = 0, y1 halves at 1 and is continuous at 2;
    // y2 continuous, y2(0) = 0, y2(3) = 10 fixes p.
    let slope = |r: usize| r as f64 + 1.0;
    for back in [false, true] {
        for o in [Options::bvp4c(2), Options::solve_bvp()] {
            let mut c: P = FnProblem::new(
                |_, y, p, r, f| {
                    let r = if back { 2 - r } else { r };
                    f[0] = slope(r);
                    f[1] = p[0] * y[0];
                    Ok(())
                },
                |l, r, _, g| {
                    // (l, r) by region in mesh order; put them in the order of increasing x
                    let v = |side: usize, q: usize, c: usize| if back { [r, l][side][(2 - q) * 2 + c] } else { [l, r][side][q * 2 + c] };
                    g.copy_from_slice(&[v(0, 0, 0), v(0, 1, 0) - 0.5 * v(1, 0, 0), v(0, 2, 0) - v(1, 1, 0), v(0, 0, 1), v(0, 1, 1) - v(1, 0, 1), v(0, 2, 1) - v(1, 1, 1), v(1, 2, 1) - 10.0]);
                    Ok(())
                },
            );
            let mut x = vec![0.0, 0.5, 1.0, 1.0, 1.5, 2.0, 2.0, 3.0];
            if back {
                x.reverse();
            }
            let s = solve(&mut c, &Guess::constant(x, &[1.0, 1.0], vec![1.0]).unwrap(), &o).unwrap();
            assert!(s.converged() && s.regions() == 3, "{:?}", s.status);
            // integral of y1: 1/2, then 1/2 + t + ... = 1/2 + 1 = 3/2, then 5/2 + 3/2 = 4
            assert!((s.p()[0] - 10.0 / 6.0).abs() < 1e-9);
            // deval: the mean at an interface, the limits next to it
            assert!((at(&s, 1.0)[0] - 0.75).abs() < 1e-9 && (at(&s, 2.5)[0] - 4.0).abs() < 1e-9);
            let (lo, hi) = if back { (2, 1) } else { (0, 1) };
            assert!((s.eval_region(1.0, lo).unwrap().0[0] - 1.0).abs() < 1e-9 && (s.eval_region(1.0, hi).unwrap().0[0] - 0.5).abs() < 1e-9);
            assert!(s.eval_region(1.0, 3).is_none());
            assert_eq!(s.residuals().len(), s.x().len() - 3);
            assert_eq!(s.piecewise_cubic().len(), 8 * s.residuals().len());
        }
    }
}

#[test]
fn analytical_jacobians_agree_with_differences() {
    let f = |x: f64, y: &[f64], p: &[f64], f: &mut [f64]| {
        f[0] = y[1] + p[1] * x;
        f[1] = -p[0] * y[0] * y[0] + x;
    };
    let g = |a: &[f64], b: &[f64], p: &[f64], g: &mut [f64]| g.copy_from_slice(&[a[0] - 1.0, a[1] * p[0], b[0] - 0.7, b[1] + p[1]]);
    let mk = || P::<()>::new(move |x, y, p, _, o| { f(x, y, p, o); Ok(()) }, move |a, b, p, o| { g(a, b, p, o); Ok(()) });
    let o = Options { rtol: 1e-9, max_nodes: 5000, ..Options::solve_bvp() };
    // (at the constant guess (1, 0) with these parameters the linearized problem is exactly singular)
    let start = Guess::constant(linspace(0.0, 1.0, 6), &[1.0, -0.3], vec![1.0, 0.1]).unwrap();
    let s = solve(&mut mk(), &start, &o).unwrap();
    let mut with = mk()
        .with_rhs_jac(|x, y, p, _, dy, dp| {
            dy.copy_from_slice(&[0.0, -2.0 * p[0] * y[0], 1.0, 0.0]);
            dp.copy_from_slice(&[0.0, -y[0] * y[0], x, 0.0]);
            Ok(())
        })
        .with_bc_jac(|a, _, p, da, db, dp| {
            for v in [&mut *da, &mut *db, &mut *dp] {
                v.fill(0.0);
            }
            da[0] = 1.0;
            da[4 + 1] = p[0];
            db[2] = 1.0;
            db[4 + 3] = 1.0;
            dp[1] = a[1];
            dp[4 + 3] = 1.0;
            Ok(())
        });
    let t = solve(&mut with, &start, &o).unwrap();
    assert!(s.converged() && t.converged(), "{:?} {:?}", s.status, t.status);
    assert!(s.p().iter().zip(t.p()).all(|(a, b)| (a - b).abs() < 1e-8), "{:?} {:?}", s.p(), t.p());
    assert!(t.counters.rhs_points < s.counters.rhs_points);
    let (y, p) = (t.y(), t.p());
    let mut r = [0.0; 4];
    g(&y[..2], &y[y.len() - 2..], p, &mut r);
    certified(&t, &o, &r, 1.1, |x, y, _, o| f(x, y, p, o));
}

#[test]
fn complex_problem_through_pairs() {
    // z' = i w z, z(0) + z(1) = 1 + exp(i w): z = exp(i w x)
    let w = 3.0f64;
    let mut c: P = FnProblem::new(|_, y, _, _, f| { f[0] = -w * y[1]; f[1] = w * y[0]; Ok(()) }, |a, b, _, g| { g[0] = a[0] + b[0] - 1.0 - w.cos(); g[1] = a[1] + b[1] - w.sin(); Ok(()) });
    let run = |pairs: bool, c: &mut P| solve(c, &guess_unit(), &Options { complex_pairs: pairs, rtol: 1e-7, ..Options::solve_bvp() }).unwrap();
    let s = run(true, &mut c);
    assert!(s.converged());
    for i in 0..=10 {
        let x = i as f64 / 10.0;
        assert!((at(&s, x)[0] - (w * x).cos()).abs() < 1e-7 && (at(&s, x)[1] - (w * x).sin()).abs() < 1e-7);
    }
    // the modulus is constant, so the residual is the same in every interval of a uniform mesh; with separate parts it is not
    let spread = |s: &Solution| { let r = s.residuals(); let h: Vec<f64> = s.x().windows(2).map(|w| w[1] - w[0]).collect(); r.iter().zip(&h).map(|(r, h)| r / h.powi(3)).fold((f64::MAX, 0.0f64), |(a, b), t| (a.min(t), b.max(t))) };
    let (a, b) = spread(&s);
    assert!(b / a < 1.01, "{a} {b}");
    let (a, b) = spread(&run(false, &mut c));
    assert!(b / a > 1.05, "{a} {b}");
}

#[test]
fn evaluation_guesses_and_continuation() {
    let o = Options { rtol: 1e-6, ..Options::bvp4c(2) };
    let s = solve(&mut sine(), &guess(5), &o).unwrap();
    let (a, b) = (0.0, END);
    assert!(s.eval(-0.1, Outside::Refuse).is_none() && s.eval(f64::NAN, Outside::Extrapolate).is_none());
    assert!((s.eval(-0.1, Outside::Extrapolate).unwrap().0[0] - wave(-0.1).0).abs() < 1e-3);
    // nodes are reproduced exactly; the cubic from piecewise_cubic is the same function
    let c = s.piecewise_cubic();
    let m = s.x().len() - 1;
    for (i, x) in s.x().iter().enumerate() {
        let (y, d) = s.eval(*x, Outside::Refuse).unwrap();
        assert_eq!((&y[..], &d[..]), (&s.y()[2 * i..2 * i + 2], &s.yp()[2 * i..2 * i + 2]));
        if i < m {
            let t = 0.3 * (s.x()[i + 1] - x);
            let y = at(&s, x + t);
            for j in 0..2 {
                let v = (0..4).fold(0.0, |v, q| v * t + c[(q * m + i) * 2 + j]);
                assert!((v - y[j]).abs() < 1e-13);
            }
        }
    }
    // extension
    let (y, d) = wave(END);
    for (e, want) in [(Extend::Constant, [y, d]), (Extend::Linear, [y + 0.5 * d, d - 0.5 * y]), (Extend::Value(vec![5.0, 6.0]), [5.0, 6.0])] {
        let g = Guess::extend(&s, a, b + 0.5, &e, Some(vec![])).unwrap();
        let y = &g.y()[g.y().len() - 2..];
        assert!(g.x().len() == s.x().len() + 1 && (y[0] - want[0]).abs() < 1e-5 && (y[1] - want[1]).abs() < 1e-5, "{y:?}");
    }
    let g = Guess::extend(&s, a - 0.1, b, &Extend::Solution, None).unwrap();
    assert!((g.y()[0] - wave(-0.1).0).abs() < 1e-4);
    assert!(Guess::extend(&s, 0.1, b, &Extend::Constant, None).is_err());
    assert!(Guess::extend(&s, a, b + 1.0, &Extend::Value(vec![1.0]), None).is_err());
    // resample is linear
    let g = Guess::new(vec![0.0, 1.0, 3.0], vec![0.0, 2.0, 0.0], vec![]).unwrap().resample(vec![0.0, 0.5, 2.0, 3.0]).unwrap();
    assert_eq!(g.y(), [0.0, 1.0, 1.0, 0.0]);
    // fixed ends: the first component is given at both
    let mut c: P = FnProblem::new(|_, y, _, _, f| { f[0] = y[1]; f[1] = -y[0]; Ok(()) }, fixed_ends(vec![Some(1.0), None], vec![Some(wave(END).0), None], 0).unwrap());
    assert!((at(&solve(&mut c, &guess(5), &o).unwrap(), 1.0)[0] - wave(1.0).0).abs() < 1e-5);
    // a solution as the next guess: one mesh is enough
    let t = solve(&mut sine(), &s.to_guess(), &o).unwrap();
    assert!(t.converged() && t.counters.meshes == 1);
}

#[test]
fn removal_saves_nodes_and_runs_repeat() {
    let e = 1e-6f64;
    let mk = || P::<()>::new(move |_, y, _, _, f| { f[0] = y[1]; f[1] = y[0] / e; Ok(()) }, |a, b, _, g| { g[0] = a[0] - 1.0; g[1] = b[0]; Ok(()) });
    let g = Guess::constant(linspace(0.0, 1.0, 200), &[0.0, 0.0], vec![]).unwrap();
    let o = Options::bvp4c(2);
    let s = solve(&mut mk(), &g, &o).unwrap();
    let t = solve(&mut mk(), &g, &Options { remove_nodes: false, ..o.clone() }).unwrap();
    assert!(s.converged() && t.converged() && s.x().len() < 150 && t.x().len() >= 200, "{} {}", s.x().len(), t.x().len());
    let u = solve(&mut mk(), &g, &o).unwrap();
    assert!(s.y().iter().zip(u.y()).all(|(a, b)| a.to_bits() == b.to_bits()) && s.counters == u.counters);
}

#[test]
fn complex_boundary_residuals_by_their_modulus() {
    // z' = 0, z(0) = 1.000008 + 1.000008i from 1 + i: each part misses by 8e-6, the modulus by 1.13e-5
    let mut c: P = FnProblem::new(|_, _, _, _, f| { f.fill(0.0); Ok(()) }, |a, _, _, g| { g[0] = a[0] - 1.000008; g[1] = a[1] - 1.000008; Ok(()) });
    let guess = Guess::constant(vec![0.0, 1.0], &[1.0, 1.0], vec![]).unwrap();
    let o = |bc| Options { complex_pairs: true, bc_tol: Some(bc), ..Options::solve_bvp() };
    let s = solve(&mut c, &guess, &o(1e-5)).unwrap();
    assert!(s.converged() && (s.y()[0] - 1.000008).abs() < 1e-15 && s.max_bc < 1e-15, "{:e}", s.max_bc);
    // where the guess is within the tolerance it stays, and the modulus is what is reported
    let s = solve(&mut c, &guess, &o(1.2e-5)).unwrap();
    assert!(s.converged() && s.y()[0] == 1.0 && (s.max_bc - 8e-6 * 2f64.sqrt()).abs() < 1e-15, "{:e}", s.max_bc);
}
