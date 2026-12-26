//! The blocking findings of the first review round; every test fails on the version d0fd04106866532e.
mod common;
use bvp_collocation::*;
use common::linspace;

type P<'a> = FnProblem<'a, ()>;

/// y1' = y2/L, y2' = -9 sin(y1)/L on [0, L], y1(0) = 0, y1(L) = 2.
fn pendulum<'a>(l: f64) -> P<'a> {
    FnProblem::new(
        move |_, y, _, _, f| { f[0] = y[1] / l; f[1] = -9.0 * y[0].sin() / l; Ok(()) },
        |a, b, _, g| { g[0] = a[0]; g[1] = b[0] - 2.0; Ok(()) },
    )
}

/// Classical Runge-Kutta, 2000 steps, from the returned y(0).
fn shoot(l: f64, start: &[f64]) -> f64 {
    let f = |y: [f64; 2]| [y[1] / l, -9.0 * y[0].sin() / l];
    let h = l / 2000.0;
    let mut y = [start[0], start[1]];
    for _ in 0..2000 {
        let add = |k: [f64; 2], c: f64| [y[0] + c * k[0], y[1] + c * k[1]];
        let a = f(y);
        let b = f(add(a, h / 2.0));
        let c = f(add(b, h / 2.0));
        let d = f(add(c, h));
        for i in 0..2 {
            y[i] += h / 6.0 * (a[i] + 2.0 * b[i] + 2.0 * c[i] + d[i]);
        }
    }
    y[0]
}

#[test]
fn the_unit_of_x_does_not_loosen_newton() {
    for l in [1e6, 1e3, 1.0, 1e-3, 1e-6, 1e-9] {
        for o in [Options::bvp4c(2), Options::solve_bvp()] {
            let s = solve(&mut pendulum(l), &Guess::constant(linspace(0.0, l, 10), &[1.0, 0.0], vec![]).unwrap(), &o).unwrap();
            assert!(s.converged() && s.newton_converged);
            // the discrete solution on 10 nodes is at most this far from the true one
            let end = shoot(l, s.y());
            println!("L {l:e} {:?}: y1(L) {end:.6}, {} nodes", o.weight, s.x().len());
            assert!((end - 2.0).abs() < 0.02, "L {l:e} {:?}: {end}", o.weight);
        }
    }
}

/// Solutions exist up to 3.5138.
fn no_bratu(lambda: f64, max_nodes: usize, o: Options) {
    let mut c: P = FnProblem::new(|_, y, _, _, f| { f[0] = y[1]; f[1] = -lambda * y[0].exp(); Ok(()) }, |a, b, _, g| { g[0] = a[0]; g[1] = b[0]; Ok(()) });
    let s = solve(&mut c, &Guess::constant(linspace(0.0, 1.0, 11), &[0.5, 0.0], vec![]).unwrap(), &Options { max_nodes, ..o }).unwrap();
    assert!(!s.converged() && !s.newton_converged, "{:?} {}", s.status, s.x().len());
}

#[test]
fn bratu_without_a_solution_is_not_converged() {
    no_bratu(3.52, 2000, Options::bvp4c(2));
    no_bratu(3.52, 2000, Options::solve_bvp());
}

#[test]
fn bratu_without_a_solution_on_many_nodes() {
    no_bratu(3.6, 300_000, Options::bvp4c(2));
}

#[test]
fn a_wrong_jacobian_never_sets_the_flag() {
    let mut r = common::Rng(11);
    let mut flagged = 0;
    for _ in 0..2000 {
        let size = 10f64.powf(r.real(0.0, 100.0));
        let j: Vec<f64> = (0..4).map(|_| r.real(-size, size)).collect();
        let mut c: P = FnProblem::new(|_, y, _, _, f| { f[0] = y[1]; f[1] = -y[0].exp(); Ok(()) }, |a, b, _, g| { g[0] = a[0]; g[1] = b[0]; Ok(()) })
            .with_rhs_jac(move |_, _, _, _, d, _| { d.copy_from_slice(&j); Ok(()) });
        let s = solve(&mut c, &Guess::constant(linspace(0.0, 1.0, 5), &[0.0, 0.0], vec![]).unwrap(), &Options { max_nodes: 40, ..Options::solve_bvp() }).unwrap();
        if s.newton_converged {
            flagged += 1;
            // solved discrete equations: on 5 or more nodes the middle value is known to 1e-3
            let mid = s.eval(0.5, Outside::Refuse).unwrap().0[0];
            assert!((mid - 0.14053921440047176).abs() < 2e-3, "{mid} {:?}", s.status);
        }
        assert!(!s.converged() || s.newton_converged);
    }
    println!("{flagged} of 2000 with the flag");
}

#[test]
fn components_of_very_different_size() {
    // y1' = 1e12 cos x, y2' = y3, y3' = -y2, y1(0) = y2(0) = 0, y2(1) = 1
    for o in [Options { bc_tol: Some(1e-6), ..Options::solve_bvp() }, Options::bvp4c(3)] {
        let mut c: P = FnProblem::new(|x, y, _, _, f| { f[0] = 1e12 * x.cos(); f[1] = y[2]; f[2] = -y[1]; Ok(()) }, |a, b, _, g| { g[0] = a[0]; g[1] = a[1]; g[2] = b[1] - 1.0; Ok(()) });
        let s = solve(&mut c, &Guess::constant(linspace(0.0, 1.0, 10), &[0.0; 3], vec![]).unwrap(), &o).unwrap();
        assert!(s.converged(), "{:?} {:e}", s.status, s.max_bc);
        assert!((s.eval(0.5, Outside::Refuse).unwrap().0[1] - 0.5f64.sin() / 1f64.sin()).abs() < 1e-4);
    }
}

#[test]
fn fixed_ends_refuses_a_wrong_count() {
    let bad: [(Vec<Option<f64>>, Vec<Option<f64>>, usize); 7] = [
        (vec![Some(0.0), Some(1.0)], vec![Some(5.0), None], 0),
        (vec![Some(0.0), None, Some(9.0)], vec![Some(1.0), None], 0),
        (vec![Some(0.0), None], vec![Some(1.0), None, Some(9.0)], 0),
        (vec![Some(0.0), None], vec![None, None], 0),
        (vec![Some(0.0), None], vec![Some(1.0), None], 1),
        (vec![Some(f64::NAN), None], vec![Some(1.0), None], 0),
        (vec![], vec![], 0),
    ];
    for (a, b, k) in bad {
        assert!(fixed_ends::<()>(a, b, k).is_err());
    }
    // the right count for a parameter: y'' = -p y, y(0) = 0, y'(0) = 2, y(1) = 2 sin 1
    let ends = fixed_ends(vec![Some(0.0), Some(2.0)], vec![Some(2.0 * 1f64.sin()), None], 1).unwrap();
    let mut c: P = FnProblem::new(|_, y, p, _, f| { f[0] = y[1]; f[1] = -p[0] * y[0]; Ok(()) }, ends);
    let s = solve(&mut c, &Guess::constant(linspace(0.0, 1.0, 5), &[1.0, 1.0], vec![0.5]).unwrap(), &Options { rtol: 1e-8, ..Options::solve_bvp() }).unwrap();
    assert!(s.converged() && (s.p()[0] - 1.0).abs() < 1e-6);
    // conditions made for n = 2 on a problem with n = 3
    let ends = fixed_ends(vec![Some(0.0), None], vec![Some(1.0), None], 0).unwrap();
    let mut c: P = FnProblem::new(|_, _, _, _, f| { f.fill(0.0); Ok(()) }, ends);
    assert!(matches!(solve(&mut c, &Guess::constant(linspace(0.0, 1.0, 5), &[1.0; 3], vec![]).unwrap(), &Options::bvp4c(3)), Err(Error::NonFinite { x: None })));
}

#[test]
fn added_nodes_stay() {
    // f = 50 in a sliver around one residual sample of the first interval, 30 sin(300 x) beyond 1/2, else 1
    let at = 0.25 + 0.25 * (3.0f64 / 7.0).sqrt();
    let mut before: Vec<f64> = Vec::new();
    let mut counts = Vec::new();
    for max_meshes in 1..=60 {
        let mut c: P = FnProblem::new(
            |x, _, _, _, f| { f[0] = if (x - at).abs() < 1e-7 { 50.0 } else if x > 0.5 { 30.0 * (300.0 * x).sin() } else { 1.0 }; Ok(()) },
            |a, _, _, g| { g[0] = a[0]; Ok(()) },
        );
        let o = Options { rtol: 1e-6, atol: vec![1e-6], max_nodes: 100_000, max_meshes, ..Options::bvp4c(1) };
        let s = solve(&mut c, &Guess::constant(vec![0.0, 0.5, 0.75, 1.0], &[0.0], vec![]).unwrap(), &o).unwrap();
        let x = s.x().to_vec();
        // nodes that were added in an earlier mesh and are missing now
        let lost = before.iter().filter(|b| ![0.5, 0.75].contains(b) && !x.contains(b)).count();
        assert_eq!(lost, 0, "mesh {max_meshes}");
        counts.push(x.iter().filter(|t| **t <= 0.5).count());
        before = x;
        if s.converged() {
            println!("nodes in [0, 1/2]: {counts:?}");
            return;
        }
        assert_eq!(s.status, Status::IterationLimit);
    }
    panic!("no end: {counts:?}");
}

#[test]
fn overflowing_steps_and_large_singular_terms() {
    let mut c: P = FnProblem::new(|_, _, _, _, f| { f[0] = 1e200; Ok(()) }, |a, _, _, g| { g[0] = a[0]; Ok(()) });
    let one = Guess::constant(linspace(0.0, 1.0, 5), &[0.0], vec![]).unwrap();
    assert!(solve(&mut c, &one, &Options::solve_bvp()).unwrap().converged());
    let mut c: P = FnProblem::new(|_, _, _, _, f| { f[0] = 1.5e308; Ok(()) }, |a, _, _, g| { g[0] = a[0]; Ok(()) });
    assert!(matches!(solve(&mut c, &one, &Options::solve_bvp()), Err(Error::NonFinite { x: Some(_) })));
}
