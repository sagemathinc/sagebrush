//! Findings of the outside review: x far from 0, difference steps lost in rounding, and tests for changes of the
//! code that the other tests did not notice.
mod common;
use bvp_collocation::*;
use common::{certified, linspace, Rng};

type P<'a> = FnProblem<'a, ()>;

/// Y'' + c0 (y1 - Y) + c1 (y2 - Y') on [a, a + l], Y = sin(w (x - a)/l + q), y1 given at both ends.
fn far_from_zero(matlab: bool) {
    for (a, l, tol) in [(1.7e9, 1.0, 1e-6), (1.7e9, 0.1, 1e-6), (-1.7e9, 1.0, 1e-6), (0.0, 1.0, 1e-6), (0.0, 0.1, 1e-6)] {
        let mut r = Rng(7);
        let (mut solved, mut worst) = (0, 0.0f64);
        for _ in 0..50 {
            let (w, q, c0, c1) = (r.real(1.0, 10.0), r.real(0.0, 6.0), r.real(-5.0, 30.0), r.real(-5.0, 5.0));
            let f = move |x: f64, y: &[f64], f: &mut [f64]| {
                let (s, c) = (w * ((x - a) / l) + q).sin_cos();
                f[0] = y[1] / l;
                f[1] = (-w * w * s + c0 * (y[0] - s) + c1 * (y[1] - w * c)) / l;
            };
            let (left, right) = (q.sin(), (w + q).sin());
            let mut c: P = FnProblem::new(move |x, y, _, _, o| { f(x, y, o); Ok(()) }, move |u, v, _, g| { g[0] = u[0] - left; g[1] = v[0] - right; Ok(()) });
            let o = if matlab { Options { rtol: tol, atol: vec![tol], max_nodes: 5000, ..Options::bvp4c(2) } } else { Options { rtol: tol, max_nodes: 5000, ..Options::solve_bvp() } };
            let mut x = linspace(a, a + l, 10);
            x[9] = a + l;
            let s = solve(&mut c, &Guess::constant(x, &[0.0, 0.0], vec![]).unwrap(), &o).unwrap();
            if !s.converged() {
                continue;
            }
            solved += 1;
            let y = s.y();
            // above 1.5 for two known reasons (SPEC.md): dips of the bvp4c weight between the samples, at any a, and
            // far from 0 the midpoint, where R holds the collocation defect
            worst = worst.max(certified(&s, &o, &[y[0] - left, y[y.len() - 2] - right], 4.0, |x, y, _, o| f(x, y, o)) / tol);
            for (x, y) in s.x().iter().zip(y.chunks(2)) {
                assert!((y[0] - (w * ((x - a) / l) + q).sin()).abs() < 1e-4);
            }
        }
        println!("a {a:e} l {l} matlab {matlab}: {solved} of 50, residual by check/ up to {worst:.2} tol");
        assert_eq!(solved, 50, "a {a:e} l {l} matlab {matlab}");
    }
}

#[test]
fn x_far_from_zero_solve_bvp() {
    far_from_zero(false);
}

#[test]
fn x_far_from_zero_bvp4c() {
    far_from_zero(true);
}

#[test]
fn a_jump_far_from_zero_is_resolved() {
    // y' jumps from 0 to 1; the numbers near 1.7e9 are 2.4e-7 apart, so 23 halvings of an interval end the search
    let (a, z) = (1.7e9, 1.7e9 + 0.3);
    let mut c: P = FnProblem::new(|x, _, _, _, f| { f[0] = if x < z { 0.0 } else { 1.0 }; Ok(()) }, |a, _, _, g| { g[0] = a[0]; Ok(()) });
    for o in [Options::bvp4c(1), Options::solve_bvp()] {
        let s = solve(&mut c, &Guess::constant(linspace(a, a + 1.0, 5), &[0.0], vec![]).unwrap(), &o).unwrap();
        assert!(s.converged() && s.x().iter().zip(s.y()).all(|(x, y)| (y - (x - z).max(0.0)).abs() < 1e-6), "{:?}", s.status);
    }
}

#[test]
fn nodes_are_removed_ten_times_at_most() {
    // f = 0 on [0, 1/2] with 2^14 intervals; a jump at 0.77 keeps the refinement going. Every removal halves at most.
    let mut c: P = FnProblem::new(|x, _, _, _, f| { f[0] = if x < 0.77 { 0.0 } else { 1.0 }; Ok(()) }, |a, _, _, g| { g[0] = a[0]; Ok(()) });
    let mut x = linspace(0.0, 0.5, (1 << 14) + 1);
    x.extend([0.75, 1.0]);
    let s = solve(&mut c, &Guess::constant(x, &[0.0], vec![]).unwrap(), &Options { remove_nodes: true, max_nodes: 20_000, max_meshes: 16, ..Options::solve_bvp() }).unwrap();
    let left = s.x().iter().filter(|x| **x <= 0.5).count();
    assert!(s.counters.meshes == 16 && (14..=20).contains(&left), "{left} nodes left after {} meshes", s.counters.meshes);
}

#[test]
fn difference_step_lost_in_rounding() {
    // y'' = -y, y(0) = 0, y(1) = 1e10 from zero: with typical_y = 1 the step 1.5e-8 vanishes beside 1e10
    let mk = || P::new(|_, y, _, _, f| { f[0] = y[1]; f[1] = -y[0]; Ok(()) }, |a, b, _, g| { g[0] = a[0]; g[1] = b[0] - 1e10; Ok(()) });
    let run = |y: f64, typ: f64| solve(&mut mk(), &Guess::constant(linspace(0.0, 1.0, 5), &[y, y], vec![]).unwrap(), &Options { typical_y: vec![typ], ..Options::bvp4c(2) }).unwrap();
    assert_eq!(run(0.0, 1.0).status, Status::SingularJacobian);
    for s in [run(0.0, 1e10), run(1e10, 1.0)] {
        assert!(s.converged() && (s.y()[1] / 1e10 * 1f64.sin() - 1.0).abs() < 1e-3);
    }
}

#[test]
fn reported_residual_of_unsolved_equations() {
    // a useless Jacobian leaves a midpoint defect; R is recomputed from s with the rule of SPEC.md
    let mut c: P = FnProblem::new(|_, y, _, _, f| { f[0] = y[1]; f[1] = -y[0].exp(); Ok(()) }, |a, b, _, g| { g[0] = a[0]; g[1] = b[0]; Ok(()) })
        .with_rhs_jac(|_, _, _, _, d, _| { d.copy_from_slice(&[30.0, -50.0, 20.0, 40.0]); Ok(()) });
    let s = solve(&mut c, &Guess::constant(linspace(0.0, 1.0, 4), &[1.0, 0.5], vec![]).unwrap(), &Options { max_nodes: 4, ..Options::solve_bvp() }).unwrap();
    assert!(!s.newton_converged);
    let d = (3.0f64 / 7.0).sqrt() / 2.0;
    let mut middle = 0.0f64;
    for (w, r) in s.x().windows(2).zip(s.residuals()) {
        let mut sum = 0.0;
        for (t, c) in [(0.5, 16.0 / 45.0), (0.5 - d, 49.0 / 180.0), (0.5 + d, 49.0 / 180.0)] {
            let (y, yp) = s.eval(w[0] + t * (w[1] - w[0]), Outside::Refuse).unwrap();
            let f = [y[1], -y[0].exp()];
            let part: f64 = (0..2).map(|j| c * ((yp[j] - f[j]) / (1.0 + f[j].abs())).powi(2)).sum();
            sum += part;
            if t == 0.5 {
                middle = middle.max(part.sqrt());
            }
        }
        assert!((sum.sqrt() / r - 1.0).abs() < 1e-9, "{} {r}", sum.sqrt());
    }
    assert!(middle > 0.01, "the midpoint must matter here: {middle}");
}

#[test]
fn nodes_added_per_interval() {
    // y' = c x^4 from one interval: R is proportional to c for small c
    let run = |c: f64, max_meshes: usize| {
        let mut p: P = FnProblem::new(move |x, _, _, _, f| { f[0] = c * x.powi(4); Ok(()) }, |a, _, _, g| { g[0] = a[0]; Ok(()) });
        solve(&mut p, &Guess::constant(vec![0.0, 1.0], &[0.0], vec![]).unwrap(), &Options { rtol: 1e-6, max_meshes, ..Options::solve_bvp() }).unwrap()
    };
    let unit = run(1e-6, 1).max_residual() / 1e-6;
    for (times, nodes) in [(0.5, 2), (10.0, 3), (90.0, 3), (130.0, 4)] {
        let s = run(times * 1e-6 / unit, 2);
        assert_eq!(s.x().len(), nodes, "{times}: {}", s.max_residual());
    }
}

#[test]
fn estimate_has_the_right_factor() {
    // y'' = y, y = exp(x) on 8 intervals
    let mut c: P = FnProblem::new(|_, y, _, _, f| { f[0] = y[1]; f[1] = y[0]; Ok(()) }, |a, b, _, g| { g[0] = a[0] - 1.0; g[1] = b[0] - 1f64.exp(); Ok(()) });
    let o = Options { rtol: 1e-9, max_nodes: 9, ..Options::solve_bvp() };
    let s = solve(&mut c, &Guess::constant(linspace(0.0, 1.0, 9), &[1.0, 1.0], vec![]).unwrap(), &o).unwrap();
    let e = estimate_error(&mut c, &s, &o).unwrap().unwrap();
    let i = 4;
    let ratio = e.y[2 * i] / (s.y()[2 * i] - s.x()[i].exp());
    assert!((ratio - 1.0).abs() < 0.02, "{ratio}");
}

#[test]
fn linear_problems_take_one_step() {
    // the exact Jacobian blocks, df/dp included, solve a linear problem at once, even on a very coarse mesh:
    // y1' = y2 + 5 x^2 p, y2' = -8 y1 + 3 y2 + 9 cos(4 x) p, y1(0) = 1, y1(1) = 0, y2(1) = 2
    let mut c: P = FnProblem::new(
        |x, y, p, _, f| { f[0] = y[1] + 5.0 * x * x * p[0]; f[1] = -8.0 * y[0] + 3.0 * y[1] + 9.0 * (4.0 * x).cos() * p[0]; Ok(()) },
        |a, b, _, g| { g.copy_from_slice(&[a[0] - 1.0, b[0], b[1] - 2.0]); Ok(()) },
    )
    .with_rhs_jac(|x, _, _, _, dy, dp| { dy.copy_from_slice(&[0.0, -8.0, 1.0, 3.0]); dp.copy_from_slice(&[5.0 * x * x, 9.0 * (4.0 * x).cos()]); Ok(()) });
    let s = solve(&mut c, &Guess::constant(linspace(0.0, 1.0, 4), &[0.0, 0.0], vec![0.0]).unwrap(), &Options { max_meshes: 1, ..Options::solve_bvp() }).unwrap();
    assert!(s.newton_converged && s.counters.factorizations == 1 && s.counters.solves == 2, "{:?}", s.counters);
}

#[test]
fn backward_difference_at_the_edge_of_the_domain() {
    // y' = -y, y(0) = 1, defined for y <= 1 only: every forward step from the guess 1 leaves the domain
    let mut c: P = FnProblem::new(|_, y, _, _, f| { f[0] = if y[0] <= 1.0 + 1e-12 { -y[0] } else { f64::NAN }; Ok(()) }, |a, _, _, g| { g[0] = a[0] - 1.0; Ok(()) });
    let s = solve(&mut c, &Guess::constant(linspace(0.0, 1.0, 5), &[1.0], vec![]).unwrap(), &Options::solve_bvp()).unwrap();
    assert!(s.converged() && (s.eval(1.0, Outside::Refuse).unwrap().0[0] - (-1f64).exp()).abs() < 1e-3, "{:?}", s.status);
}

#[test]
fn the_second_newton_try_is_needed() {
    // seeds of `bench robust` that end without a solution when the second try is switched off
    let seeds = [106u64, 340, 405, 483, 800, 904, 975];
    let solved = seeds.iter().filter(|seed| {
        let mut r = Rng(**seed);
        let c: Vec<f64> = [(-30.0, 60.0), (-10.0, 10.0), (0.0, 20.0), (-30.0, 30.0), (1.0, 12.0), (-10.0, 10.0), (-3.0, 3.0), (-3.0, 3.0), (0.5, 2.0)].iter().map(|(a, b)| r.real(*a, *b)).collect();
        let mut p: P = FnProblem::new(
            |x, y, _, _, f| { f[0] = y[1]; f[1] = c[0] * y[0] + c[1] * y[1] + c[2] * y[0].powi(3) + c[3] * (c[4] * x).sin() + c[5] * y[0] * y[1]; Ok(()) },
            |a, b, _, g| { g[0] = a[0] - c[6]; g[1] = b[0] - c[7]; Ok(()) },
        );
        solve(&mut p, &Guess::constant(linspace(0.0, c[8], 10), &[0.0, 0.0], vec![]).unwrap(), &Options::solve_bvp()).unwrap().converged()
    });
    // a path through poor iterates can depend on the last digits, so not all of them are asked for
    let solved = solved.count();
    println!("{solved} of 7 with the second try");
    assert!(solved >= 5);
}
