//! What the reviews of the fifth round (04b487cd7b3c506d) found: each test but the last fails there, or holds a line of the
//! code that no other test noticed.
use nlp_interior_filter::*;

const INF: f64 = f64::INFINITY;

/// Smallest eigenvalue of a symmetric 2 x 2 matrix, over the largest in size.
fn low(h: &[f64]) -> f64 {
    let (m, d) = (0.5 * (h[0] + h[3]), (0.25 * (h[0] - h[3]).powi(2) + h[1] * h[2]).sqrt());
    (m - d) / (m.abs() + d)
}

/// f is linear up to x + y = k and curved after it: the first steps have s'y = 0, and the diagonal set at the first
/// good step must not meet what they left beside the diagonal.
#[test]
fn a_bfgs_matrix_stays_semidefinite() {
    let mut runs = 0;
    for a in 1..=10 {
        for b in 1..=10 {
            for k in 1..=8 {
                for x0 in [0.5, 1.0, 2.0] {
                    let (a, b, k) = (a as f64, b as f64, k as f64);
                    let mut p: Fmincon<()> = Fmincon::new(Box::new(move |x| {
                        let t = (x[0] + x[1] - k).max(0.0);
                        Ok(-a * x[0] - b * x[1] + t * t)
                    }));
                    p.grad = Some(Box::new(move |x, g| {
                        let t = (x[0] + x[1] - k).max(0.0);
                        (g[0], g[1]) = (2.0 * t - a, 2.0 * t - b);
                        Ok(())
                    }));
                    (p.lb, p.ub) = (vec![0.0; 2], vec![10.0; 2]);
                    let r = fmincon(p, &[x0, x0], &mut NoHooks).unwrap();
                    if r.hessian.iter().all(|v| v.is_finite()) {
                        runs += 1;
                        assert!(low(&r.hessian) > -1e-12, "{a} {b} {k} {x0}: flag {} {:?}", r.exitflag, r.hessian);
                    }
                }
            }
        }
    }
    assert!(runs > 2000, "{runs}");
}

/// A constraint far from its side, or with a huge value, isn't a variable without bound.
#[test]
fn only_x_can_diverge() {
    // min (x-1)^2 + (y-2)^2, x + y <= l
    for l in [9e19, 1.1e20, 1e30, 1e200] {
        for given in [true, false] {
            let mut p: Fmincon<()> = Fmincon::new(Box::new(|x| Ok((x[0] - 1.0).powi(2) + (x[1] - 2.0).powi(2))));
            p.nonlcon = Some(Nonlcon { nc: 1, nceq: 0, f: Box::new(move |x, c, _| { c[0] = x[0] + x[1] - l; Ok(()) }), grad: None });
            if given {
                p.grad = Some(Box::new(|x, g| { (g[0], g[1]) = (2.0 * (x[0] - 1.0), 2.0 * (x[1] - 2.0)); Ok(()) }));
            }
            let r = fmincon(p, &[0.0, 0.0], &mut NoHooks).unwrap();
            assert!(r.exitflag == 1 && (r.x[0] - 1.0).abs() < 1e-5 && (r.x[1] - 2.0).abs() < 1e-5, "{l} {given}: {} {:?}", r.exitflag, r.x);
        }
    }
    // the option's own number; and a fixed variable beyond it
    for diverge in [100.0, 1e3] {
        let mut p: Problem<()> = Problem::new(vec![-INF, 5e3], vec![INF, 5e3], Box::new(|x| Ok((x[0] - 1.0).powi(2)))).constraints(vec![-INF], vec![2000.0], Box::new(|x, c| { c[0] = x[0]; Ok(()) }));
        let s = solve(&mut p, &[0.0, 5e3], &Options { diverge, ..Options::default() }, &mut NoHooks).unwrap();
        assert!(s.status == Status::Converged && (s.x[0] - 1.0).abs() < 1e-5, "{diverge}: {:?} {:?}", s.status, s.x);
    }
    // x^3 >= 1/2 is 1e20 at the solution x = 1e7
    for (q, e, ub) in [(2, 3, 1e7), (3, 4, 1e6), (1, 8, 1e4)] {
        let mut p: Problem<()> = Problem::new(vec![0.0], vec![ub], Box::new(move |x| Ok(-x[0].powi(q))))
            .grad(Box::new(move |x, g| { g[0] = -(q as f64) * x[0].powi(q - 1); Ok(()) }))
            .constraints(vec![0.5], vec![INF], Box::new(move |x, c| { c[0] = x[0].powi(e); Ok(()) }))
            .jac(None, Box::new(move |x, j| { j[0] = e as f64 * x[0].powi(e - 1); Ok(()) }));
        let s = solve(&mut p, &[1.0], &Options::default(), &mut NoHooks).unwrap();
        assert!(s.status != Status::Diverging, "{q} {e} {ub}: x {:?}", s.x);
    }
    // e^(-x) <= -1/2 can't be met and is best at infinity: x runs away in the restoration
    let mut p: Problem<()> = Problem::free(1, Box::new(|x| Ok(x[0]))).constraints(vec![-INF], vec![-0.5], Box::new(|x, c| { c[0] = (-x[0]).exp(); Ok(()) }));
    let s = solve(&mut p, &[-1.0], &Options { diverge: 15.0, ..Options::default() }, &mut NoHooks).unwrap();
    assert!(s.status == Status::Diverging && s.x[0] > 15.0 && s.counts.restoration_iterations > 0, "{:?} {:?} {:?}", s.status, s.x, s.counts);
    // and a variable that does run away is still found
    let mut p: Problem<()> = Problem::free(1, Box::new(|x| Ok(-x[0])));
    let s = solve(&mut p, &[0.0], &Options { diverge: 1e3, ..Options::default() }, &mut NoHooks).unwrap();
    assert!(s.status == Status::Diverging && s.x[0] > 1e3, "{:?} {:?}", s.status, s.x);
}

/// Multipliers of any size for linear constraints don't touch a Hessian by differences: x + y = 1 and x + (1 + d) y = 1
/// meet in (1, 0), where the multipliers are -41/d and 41/d + 2 but for sign. The fifth round's Hessian was wrong by
/// about the rounding of 41/d over the step 1e-8.
#[test]
fn differences_beside_huge_multipliers() {
    let mut largest = 0.0f64;
    for d in [1e-4, 1e-5, 1e-6, 1e-7] {
        for it in 0..60 {
            let mut p: Problem<()> = Problem::free(2, Box::new(|x| Ok(x[0].powi(2) + x[1].powi(2) + x[0] * x[1] - 40.0 * x[1])))
                .grad(Box::new(|x, g| { (g[0], g[1]) = (2.0 * x[0] + x[1], 2.0 * x[1] + x[0] - 40.0); Ok(()) }))
                .constraints(vec![1.0; 2], vec![1.0; 2], Box::new(move |x, c| { (c[0], c[1]) = (x[0] + x[1], x[0] + (1.0 + d) * x[1]); Ok(()) }))
                .jac(None, Box::new(move |_, j| { j.copy_from_slice(&[1.0, 1.0, 1.0, 1.0 + d]); Ok(()) }));
            let o = Options { max_iter: it, hessian: HessianMode::Differences, ..Options::default() };
            let s = solve(&mut p, &[0.3, 0.1], &o, &mut NoHooks).unwrap();
            assert!(s.status != Status::LocallyInfeasible);
            largest = s.y.iter().fold(largest, |a, y| a.max(y.abs()));
            assert!(s.hess.iter().zip(&[2.0, 1.0, 1.0, 2.0]).all(|(a, b)| (a - b).abs() < 1e-5), "{d} {it}: {:?} y {:?}", s.hess, s.y);
        }
    }
    assert!(largest > 1e7, "{largest:e}");
}

/// x of very different sizes: the change of df/dy = x + 2 y by a step in x is lost beside y = 1e10; the entry comes from
/// the step in y then, and isn't the mean of 1 and 0.
#[test]
fn differences_with_a_large_variable() {
    for y in [1.0, 1e5, 1e9, 1e10, 1e12] {
        for swap in [false, true] {
            let (a, b) = if swap { (1, 0) } else { (0, 1) };
            let mut p: Problem<()> = Problem::free(2, Box::new(move |x| Ok(x[a] * x[b] + x[b] * x[b] + x[a].powi(2)))).grad(Box::new(move |x, g| { g[a] = x[b] + 2.0 * x[a]; g[b] = x[a] + 2.0 * x[b]; Ok(()) }));
            let mut x0 = [0.0; 2];
            (x0[a], x0[b]) = (0.7, y);
            let s = solve(&mut p, &x0, &Options { max_iter: 0, hessian: HessianMode::Differences, ..Options::default() }, &mut NoHooks).unwrap();
            let tol = 4.0 * f64::EPSILON * y / 1.5e-8; // (the rounding of 2 x_a is lost in x_b)
            assert!((s.hess[1] - 1.0).abs() < 1e-6 && s.hess[1] == s.hess[2] && (s.hess[3 * b] - 2.0).abs() < 1e-6, "{y}: {:?}", s.hess);
            assert!((s.hess[3 * a] - 2.0).abs() < 1e-6 + tol, "{y}: {:?}", s.hess);
        }
    }
}

/// The BFGS matrix comes back in the user's units, also where f was scaled inside, dense and with limited memory; the
/// limited one symmetric to the last bit.
#[test]
fn a_bfgs_matrix_in_the_users_units() {
    for a in [1.0, 500.0, 1e5] {
        for mode in [HessianMode::Auto, HessianMode::LimitedBfgs(5)] {
            let mut p: Problem<()> = Problem::free(1, Box::new(move |x| Ok(a * x[0] * x[0]))).grad(Box::new(move |x, g| { g[0] = 2.0 * a * x[0]; Ok(()) }));
            let s = solve(&mut p, &[3.0], &Options { hessian: mode, ..Options::default() }, &mut NoHooks).unwrap();
            assert!(s.status == Status::Converged && (s.hess[0] / (2.0 * a) - 1.0).abs() < 1e-3, "{a} {mode:?}: {:?}", s.hess);
            assert!(a < 100.0 || s.report.f_scale < 1.0);
        }
    }
    let mut p: Problem<()> = Problem::free(3, Box::new(|x| Ok((x[0] - 1.0).powi(4) + (x[1] - x[0] * x[0]).powi(2) + (x[2] * x[1] - 2.0).powi(2))));
    let s = solve(&mut p, &[0.3, 2.0, -1.0], &Options { hessian: HessianMode::LimitedBfgs(4), ..Options::default() }, &mut NoHooks).unwrap();
    assert!((0..9).all(|k| s.hess[k] == s.hess[3 * (k % 3) + k / 3]), "{:?}", s.hess);
}

/// All variables fixed at an infeasible point: the calls of the Hessian are counted for the second one as well.
#[test]
fn calls_with_all_variables_fixed() {
    let calls = std::cell::Cell::new(0);
    let mut p: Problem<()> = Problem::new(vec![1.0], vec![1.0], Box::new(|x| Ok(x[0])))
        .grad(Box::new(|_, g| { g[0] = 1.0; Ok(()) }))
        .constraints(vec![3.0], vec![INF], Box::new(|x, c| { c[0] = x[0] * x[0]; Ok(()) }))
        .jac(None, Box::new(|x, j| { j[0] = 2.0 * x[0]; Ok(()) }))
        .hess(None, Box::new(|_, _, w, h| { calls.set(calls.get() + 1); h[0] = 2.0 * w[0]; Ok(()) }));
    let s = solve(&mut p, &[1.0], &Options::default(), &mut NoHooks).unwrap();
    assert!(s.status == Status::LocallyInfeasible && s.y == [1.0] && s.hess == [-2.0], "{:?} {:?} {:?}", s.status, s.y, s.hess);
    drop(p);
    assert_eq!(s.counts.hess, calls.get());
}

/// A constraint that is steep at x0 has a tiny weight d, and d times its slope is small long before the slope is: that
/// alone is no certificate.
#[test]
fn a_tiny_weight_certifies_nothing() {
    let mut claims = 0;
    for q in [2, 4, 6] {
        for x0 in [30.0, 1e3, 1e4] {
            for (up, step_tol) in [(-1.0, 1e-15), (-1.0, 1e-3), (-1.0, 0.1), (-100.0, 1e-15), (-100.0, 0.1)] {
                let mut p: Problem<()> = Problem::free(1, Box::new(|x| Ok(x[0]))).grad(Box::new(|_, g| { g[0] = 1.0; Ok(()) }))
                    .constraints(vec![-INF], vec![up], Box::new(move |x, c| { c[0] = x[0].powi(q); Ok(()) }))
                    .jac(None, Box::new(move |x, j| { j[0] = q as f64 * x[0].powi(q - 1); Ok(()) }));
                let s = solve(&mut p, &[x0], &Options { step_tol, ..Options::default() }, &mut NoHooks).unwrap();
                if s.status == Status::LocallyInfeasible {
                    claims += 1;
                    assert!(s.jac[0].abs() <= 1.01e-6, "{q} {x0} {up}: x {:?} slope {:?} d {:?}", s.x, s.jac, s.report.c_scale);
                }
            }
        }
    }
    assert!(claims > 0);
}

/// What SPEC.md says of LocallyInfeasible: |y_i| is d_i at a violated side up to a gap, larger where the violation is small.
#[test]
fn a_certificate_is_close_to_the_weights() {
    // y = 0 and x = 5 with x, y in [-1, 1], y >= v
    for (v, gap) in [(1e-5, 1e-3), (1e-4, 1e-4), (1e-2, 1e-6), (1.0, 1e-7)] {
        let mut p: Problem<()> = Problem::new(vec![-1.0, v], vec![1.0, 1.0], Box::new(|x| Ok(x[0] + x[1])))
            .constraints(vec![0.0, 5.0], vec![0.0, 5.0], Box::new(|x, c| { (c[0], c[1]) = (x[1], x[0]); Ok(()) }));
        let s = solve(&mut p, &[0.0, 0.5], &Options::default(), &mut NoHooks).unwrap();
        assert!(s.status == Status::LocallyInfeasible, "{v}: {:?}", s.status);
        let near = |y: f64, d: f64| y.abs() <= d * (1.0 + 1e-12) && d - y.abs() <= gap * d;
        assert!(near(s.y[0], s.report.c_scale[0]) && near(s.y[1], s.report.c_scale[1]), "{v}: {:?} {:?}", s.y, s.report.c_scale);
        assert!(s.y[0] < 0.0 && s.y[1] > 0.0);
    }
}
