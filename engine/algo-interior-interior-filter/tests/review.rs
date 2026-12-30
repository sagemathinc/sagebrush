//! One test for each finding of the reviews: of the first version (hash c4c5151aa4bb0cb1), and at the end of the second
//! (eb839b2c0cea8d05) and the third (1d14448bc5dd9132) and the fourth (94d29916535d15cf). Each fails on the version it was found in.
mod common;
use common::*;
use nlp_interior_filter::*;
use std::cell::RefCell;

type R = Result<(), ()>;
fn fm<'a>(f: impl Fn(&[f64]) -> f64 + 'a, g: Option<fn(&[f64], &mut [f64])>) -> Fmincon<'a, ()> {
    let mut p = Fmincon::new(Box::new(move |x: &[f64]| Ok(f(x))));
    p.max_function_evaluations = 100_000;
    if let Some(g) = g {
        p.grad = Some(Box::new(move |x: &[f64], o: &mut [f64]| -> R { g(x, o); Ok(()) }));
    }
    p
}

/// Finding 1: exitflag 1 means a gradient below OptimalityTolerance in the user's own units.
#[test]
fn flag_1_is_measured_on_the_users_function() {
    type F = fn(&[f64]) -> f64;
    type G = fn(&[f64], &mut [f64]);
    let quartic: (F, G) = (|x| x[0].powi(4) - 3.0 * x[0], |x, g| g[0] = 4.0 * x[0].powi(3) - 3.0);
    let expo: (F, G) = (|x| x[0].exp() - 2.0 * x[0], |x, g| g[0] = x[0].exp() - 2.0);
    let rosen: (F, G) = (|x| 100.0 * (x[1] - x[0] * x[0]).powi(2) + (1.0 - x[0]).powi(2), |x, g| {
        let t = x[1] - x[0] * x[0];
        (g[0], g[1]) = (-400.0 * t * x[0] - 2.0 * (1.0 - x[0]), 200.0 * t);
    });
    let far: (F, G) = (|x| 0.5 * (x[0] - 1.0).powi(2) + 0.25 * x[1].powi(4), |x, g| (g[0], g[1]) = (x[0] - 1.0, x[1].powi(3)));
    let short: (F, G) = (|x| 0.25 * x[0].powi(4) - x[0], |x, g| g[0] = x[0].powi(3) - 1.0);
    let cases: [((F, G), Vec<f64>, Vec<f64>); 9] = [
        (quartic, vec![100.0], vec![0.75f64.cbrt()]),
        (quartic, vec![1000.0], vec![0.75f64.cbrt()]),
        (quartic, vec![10000.0], vec![0.75f64.cbrt()]),
        (expo, vec![30.0], vec![2f64.ln()]),
        (rosen, vec![100.0, 100.0], vec![1.0, 1.0]),
        (rosen, vec![1000.0, 1.0], vec![1.0, 1.0]),
        (far, vec![0.0, 1000.0], vec![1.0, 0.0]),
        (short, vec![1000.0], vec![1.0]),
        (short, vec![-20.0], vec![1.0]),
    ];
    for ((f, g), x0, best) in cases {
        for given in [true, false] {
            let r = fmincon(fm(f, given.then_some(g)), &x0, &mut NoHooks).unwrap();
            let mut d = vec![0.0; x0.len()];
            g(&r.x, &mut d);
            println!("{x0:?} gradient {given}: flag {} x {:?} (best {best:?}) gradient {d:?} firstorderopt {:.1e} it {} f {}", r.exitflag, r.x, r.output.firstorderopt, r.output.iterations, r.output.func_count);
            assert_eq!(r.exitflag, 1);
            // (by differences the solver's gradient differs from the true one by their own error)
            assert!(d.iter().all(|d| d.abs() <= if given { 1e-6 } else { 2e-6 }), "{d:?}");
            assert!(r.output.firstorderopt <= 1e-6 && r.x.iter().zip(&best).all(|(a, b)| (a - b).abs() < 2e-2));
        }
    }
    // a constraint scaled down 1e18 times at the start: x^6 + y^2 = 1, x = y
    let mut p: Problem<()> = Problem::free(2, Box::new(|x| Ok(x[0] + x[1]))).constraints(vec![1.0, 0.0], vec![1.0, 0.0], Box::new(|x, c| { (c[0], c[1]) = (x[0].powi(6) + x[1] * x[1], x[0] - x[1]); Ok(()) }));
    let s = solve(&mut p, &[1000.0, -1000.0], &Options::default(), &mut NoHooks).unwrap();
    println!("{:?} {:?}", s.status, s.report);
    assert!(s.status != Status::Converged || s.report.violation <= 1e-6);
    // no KKT point at all, so no success: min x + w^4/4 - w with x^2 = 0
    let mut p = fm(|x| x[0] + 0.25 * x[1].powi(4) - x[1], None);
    p.nonlcon = Some(Nonlcon { nc: 0, nceq: 1, f: Box::new(|x, _, q| { q[0] = x[0] * x[0]; Ok(()) }), grad: None });
    let r = fmincon(p, &[1.0, 100.0], &mut NoHooks).unwrap();
    println!("x^2 = 0: flag {} x {:?} {}", r.exitflag, r.x, r.output.message);
    assert!(r.exitflag != 1 || r.output.firstorderopt <= 1e-6 && (r.x[1] - 1.0).abs() < 1e-3);
}

/// Finding 2: a start at a stationary point.
#[test]
fn a_start_at_the_solution_is_a_success() {
    for (f, g) in [(5.0, 10.0), (-1.0, -2.0)] {
        for given in [true, false] {
            let mut p: Fmincon<()> = Fmincon::new(Box::new(move |x| Ok(f * x[0] * x[0])));
            if given {
                p.grad = Some(Box::new(move |x, o| { o[0] = g * x[0]; Ok(()) }));
            }
            (p.lb, p.ub) = (vec![-2.0], vec![2.0]);
            let r = fmincon(p, &[0.0], &mut NoHooks).unwrap();
            assert!(r.exitflag == 1 && r.x[0].abs() < 1e-6, "{r:?}");
        }
    }
    // a saddle inside bounds
    let mut p = fm(|x| x[0] * x[0] - x[1] * x[1], None);
    (p.lb, p.ub) = (vec![-2.0; 2], vec![2.0; 2]);
    assert_eq!(fmincon(p, &[0.0; 2], &mut NoHooks).unwrap().exitflag, 1);
}

/// Finding 3: the working memory is part of the limit. 1000 leaves on 300 common rows hold 1000 blocks of 300 x 300.
#[test]
fn blocks_that_wait_are_counted() {
    let (leaf, k) = (1000, 300);
    let n = leaf + k;
    let (mut r, mut c, mut v) = (vec![], vec![], vec![]);
    for i in 0..n {
        (r.push(i), c.push(i), v.push(4.0));
    }
    for j in 0..leaf {
        for i in 0..k {
            (r.push(leaf + i), c.push(j), v.push(0.001));
        }
    }
    // the factor alone has 391,150 entries or a few more; a front and a waiting block have 90,000 each
    let small = ldl::Symbolic::new(n, &r, &c, &vec![false; n], 0, 420_000);
    assert!(small.is_err(), "the front and the waiting block aren't counted");
    let s = ldl::Symbolic::new(n, &r, &c, &vec![false; n], 0, 1_000_000).unwrap();
    let f = s.factor(&v, 0.01, &mut || false).unwrap();
    assert_eq!(f.inertia(), ldl::Inertia { pos: n, neg: 0, zero: 0 });
    let mut x = vec![1.0; n];
    assert!(f.solve(&mut x));
    let mut b = vec![0.0; n];
    for ((&i, &j), v) in r.iter().zip(&c).zip(&v) {
        b[i] += v * x[j];
        if i != j {
            b[j] += v * x[i];
        }
    }
    assert!(b.iter().all(|b| (b - 1.0).abs() < 1e-12));
}

/// Finding 4: infinite multipliers.
#[test]
fn infinite_multipliers_are_no_success() {
    let mut p: Problem<()> = Problem::free(2, Box::new(|x| Ok(1e290 * (x[0] - x[1]))))
        .grad(Box::new(|_, g| { (g[0], g[1]) = (1e290, -1e290); Ok(()) }))
        .constraints(vec![0.0; 2], vec![0.0; 2], Box::new(|x, c| { (c[0], c[1]) = (1e-20 * (x[0] + 2.0 * x[1]), 1e-20 * (2.0 * x[0] + x[1])); Ok(()) }))
        .jac(None, Box::new(|_, j| { j.copy_from_slice(&[1e-20, 2e-20, 2e-20, 1e-20]); Ok(()) }));
    let s = solve(&mut p, &[1e17, 2e17], &Options { objective_limit: f64::NEG_INFINITY, ..Options::default() }, &mut NoHooks).unwrap();
    println!("{:?} {:?} {:?}", s.status, s.y, s.report);
    assert!(s.status != Status::Converged || s.y.iter().all(|y| y.is_finite()));
}

/// Finding 5: what isn't known about a fixed variable is NaN, not 0; what is known is given.
#[test]
fn derivatives_of_a_fixed_variable() {
    let f = |x: &[f64]| (x[0] - 3.0).powi(2) + (x[1] - 2.0).powi(2);
    let mut p: Problem<()> = Problem::new(vec![1.0, -INF], vec![1.0, INF], Box::new(move |x| Ok(f(x)))).constraints(vec![0.0], vec![100.0], Box::new(|x, c| { c[0] = 5.0 * x[0] + x[1]; Ok(()) }));
    let s = solve(&mut p, &[1.0, 0.0], &Options::default(), &mut NoHooks).unwrap();
    assert!(s.status == Status::Converged && s.grad[0].is_nan() && s.jac[0].is_nan() && s.z[0].is_nan(), "{s:?}");
    assert!(s.grad[1].abs() < 1e-6 && (s.jac[1] - 1.0).abs() < 1e-9);
    let mut q = fm(f, None);
    (q.lb, q.ub) = (vec![1.0, -10.0], vec![1.0, 10.0]);
    q.a = Linear::by_rows(&[5.0, 1.0], 2, &[100.0]);
    let r = fmincon(q, &[1.0, 0.0], &mut NoHooks).unwrap();
    assert!(r.exitflag == 1 && r.grad[0].is_nan() && r.lambda.lower[0].is_nan());
    let mut q = fm(f, Some(|x, g| (g[0], g[1]) = (2.0 * (x[0] - 3.0), 2.0 * (x[1] - 2.0))));
    (q.lb, q.ub) = (vec![1.0, -10.0], vec![1.0, 10.0]);
    let r = fmincon(q, &[1.0, 0.0], &mut NoHooks).unwrap();
    assert!(r.grad[0] == -4.0 && (r.lambda.upper[0] - 4.0).abs() < 1e-6);
}

/// Finding 6: no call outside the bounds, by not even one ulp.
#[test]
fn never_outside_narrow_bounds() {
    let mut g = Rng(11);
    let mut bad = [0usize; 3];
    for _ in 0..20_000 {
        let e = 10f64.powi(-(g.below(10) as i32));
        let shift = [0.0, g.sym(), 1e3 * g.sym()][g.below(3)];
        let (l, u) = (shift - e * g.unit(), shift + e * g.unit());
        if u - l < 1e-11 * l.abs().max(1.0) {
            continue;
        }
        let (x0, t, mode) = (l + (u - l) * g.unit(), g.sym(), g.below(3));
        let out = RefCell::new(false);
        let see = |x: f64| if !(x >= l && x <= u) { *out.borrow_mut() = true };
        let mut p: Problem<()> = Problem::new(vec![l], vec![u], Box::new(|x| { see(x[0]); Ok(t * x[0] + x[0] * x[0]) }));
        p = p.constraints(vec![-1e9], vec![1e9], Box::new(|x, c| { see(x[0]); c[0] = x[0]; Ok(()) }));
        let mut o = Options { max_iter: 100, ..Options::default() };
        if mode > 0 {
            p = p.grad(Box::new(|x, d| { see(x[0]); d[0] = t + 2.0 * x[0]; Ok(()) })).jac(None, Box::new(|x, d| { see(x[0]); d[0] = 1.0; Ok(()) }));
        }
        if mode == 2 {
            o.hessian = HessianMode::Differences;
        }
        let _ = solve(&mut p, &[x0], &o, &mut NoHooks);
        drop(p);
        bad[mode] += usize::from(out.into_inner());
    }
    assert_eq!(bad, [0; 3]);
}

/// Finding 7: a success with multipliers so large that the residual is only rounding.
#[test]
fn multipliers_that_only_cancel() {
    // min x^2 - 5x + (w-1)^4/4 (multiplied out), -3x = -6, 2x <= 4, x <= 2: all three active at the only feasible x
    let (mut good, mut huge) = (0, 0);
    let mut g = Rng(3);
    for k in 0..300 {
        let x0 = if k == 0 { [-7.0, 3.0] } else { [10.0 * g.sym(), 10.0 * g.sym()] };
        let mut p = fm(|x| x[0] * x[0] - 5.0 * x[0] + 0.25 * x[1].powi(4) - x[1].powi(3) + 1.5 * x[1] * x[1] - x[1] + 0.25, Some(|x, g| (g[0], g[1]) = (2.0 * x[0] - 5.0, x[1].powi(3) - 3.0 * x[1] * x[1] + 3.0 * x[1] - 1.0)));
        p.aeq = Linear::by_rows(&[-3.0, 0.0], 2, &[-6.0]);
        p.a = Linear::by_rows(&[2.0, 0.0], 2, &[4.0]);
        p.ub = vec![2.0, INF];
        p.hessian = HessianMode::Differences;
        let r = fmincon(p, &x0, &mut NoHooks).unwrap();
        let l = &r.lambda;
        let big = l.eqlin[0].abs().max(l.ineqlin[0]).max(l.upper[0]);
        assert!((r.x[0] - 2.0).abs() < 1e-3);
        if r.exitflag == 1 {
            good += 1;
            // (a success needs multipliers whose rounding, big * 1e-16, is itself below the tolerance)
            huge += usize::from(big > 1e10);
        }
    }
    println!("{good} of 300 successes, {huge} with huge multipliers");
    assert!(huge == 0);
}

/// Found while fixing finding 1: a slightly violated side counts in MATLAB's measure, |c_i| lambda_i.
#[test]
fn large_multiplier_times_small_violation() {
    let mut p = fm(|x| -1e4 * x[0] + 1e4 * (x[1] - 1.0).powi(2), Some(|x, g| (g[0], g[1]) = (-1e4, 2e4 * (x[1] - 1.0))));
    p.a = Linear::by_rows(&[1.0, 0.0], 2, &[1.0]);
    let r = fmincon(p, &[0.0, 0.0], &mut NoHooks).unwrap();
    let m = (r.x[0] - 1.0).abs() * r.lambda.ineqlin[0];
    println!("flag {} x {:?} |Ax - b| lambda {m:e}, reported {:e}", r.exitflag, r.x, r.output.firstorderopt);
    assert!(r.exitflag == 1 && m <= 1e-6 && r.output.firstorderopt >= 0.99 * m);
}

/// Finding 9: lambda is 0 whenever no feasible point was found.
#[test]
fn lambda_without_a_feasible_point() {
    // x <= 0 and x >= 1e-5
    let mut p = fm(|x| x[0] * x[0], None);
    p.a = Linear::by_rows(&[1.0, -1.0], 1, &[0.0, -1e-5]);
    let r = fmincon(p, &[0.0], &mut NoHooks).unwrap();
    println!("{} {:?}", r.exitflag, r.lambda);
    assert!(r.exitflag == -2 && r.lambda.ineqlin == vec![0.0; 2]);
    let mut p = fm(|x| x[0] * x[0], None);
    (p.lb, p.ub, p.aeq) = (vec![1.0], vec![1.0], Linear::by_rows(&[1.0], 1, &[2.0]));
    let r = fmincon(p, &[1.0], &mut NoHooks).unwrap();
    assert!(r.exitflag == -2 && r.lambda.eqlin == vec![0.0]);
}

/// Finding 9: second_order on indefinite quadratics over a box; a claim at a point with something lower nearby.
#[test]
fn second_order_claims_are_minima() {
    let (mut yes, mut wrong) = (0, 0);
    for t in 0..6000u64 {
        let mut g = Rng(t * 31 + 9);
        let n = 1 + g.below(4);
        let mut h = vec![0.0; n * n];
        for i in 0..n {
            for j in 0..=i {
                let v = g.below(5) as f64 - 2.0;
                (h[i * n + j], h[j * n + i]) = (v, v);
            }
        }
        let b: Vec<f64> = (0..n).map(|_| if g.below(2) == 0 { 0.0 } else { g.below(5) as f64 - 2.0 }).collect();
        let q = |x: &[f64]| (0..n).map(|i| x[i] * (b[i] + 0.5 * (0..n).map(|j| h[i * n + j] * x[j]).sum::<f64>())).sum::<f64>();
        let mut p: Problem<()> = Problem::new(vec![0.0; n], vec![1.0; n], Box::new(|x| Ok(q(x))))
            .grad(Box::new(|x, o| { for i in 0..n { o[i] = b[i] + (0..n).map(|j| h[i * n + j] * x[j]).sum::<f64>(); } Ok(()) }))
            .hess(None, Box::new(|_, s, _, o| { let mut k = 0; for i in 0..n { for j in 0..=i { o[k] = s * h[i * n + j]; k += 1; } } Ok(()) }));
        let x0: Vec<f64> = (0..n).map(|_| if g.below(2) == 0 { 0.5 } else { g.unit() }).collect();
        let s = solve(&mut p, &x0, &Options::default(), &mut NoHooks).unwrap();
        if s.second_order != Some(true) {
            continue;
        }
        yes += 1;
        let f0 = q(&s.x);
        let low = (0..300).any(|_| {
            let y: Vec<f64> = s.x.iter().map(|x| (x + 0.05 * g.sym() * f64::from(g.below(3) as u8)).clamp(0.0, 1.0)).collect();
            q(&y) < f0 - 1e-5
        });
        wrong += usize::from(low);
    }
    println!("{yes} claims, {wrong} wrong");
    assert!(yes > 3000 && wrong == 0);
}

/// Second round, A: a point that no step can improve, while mu is still falling (the slack of x <= a is far away).
#[test]
fn a_fixed_point_with_a_far_side() {
    for side in [3.0, 12.0, 102.0, 1002.0, 10002.0] {
        for target in [2.0, -0.5] {
            let mut p = fm(|x| x[0] * x[0], Some(|x, g| g[0] = 2.0 * x[0]));
            p.aeq = Linear::by_rows(&[1.0], 1, &[target]);
            p.a = Linear::by_rows(&[1.0], 1, &[side]);
            let r = fmincon(p, &[0.0], &mut NoHooks).unwrap();
            assert!(r.exitflag == 1 && (r.x[0] - target).abs() < 1e-6 && (r.lambda.eqlin[0] + 2.0 * target).abs() < 1e-5, "x <= {side}, x = {target}: {r:?}");
        }
    }
}

/// w (b'x + x'Hx / 2) on [0, l]^n.
fn quadratic(h: &[f64], b: &[f64], w: f64, l: f64, x0: &[f64]) -> (Solution, impl Fn(&[f64]) -> f64) {
    let n = b.len();
    let (h, b) = (h.to_vec(), b.to_vec());
    let (h1, b1) = (h.clone(), b.clone());
    let q = move |x: &[f64]| w * (0..n).map(|i| x[i] * (b1[i] + 0.5 * (0..n).map(|j| h1[i * n + j] * x[j]).sum::<f64>())).sum::<f64>();
    let mut p: Problem<()> = Problem::new(vec![0.0; n], vec![l; n], Box::new(|x| Ok(q(x))))
        .grad(Box::new(|x, o| { for i in 0..n { o[i] = w * (b[i] + (0..n).map(|j| h[i * n + j] * x[j]).sum::<f64>()); } Ok(()) }))
        .hess(None, Box::new(|_, s, _, o| { let mut k = 0; for i in 0..n { for j in 0..=i { o[k] = s * w * h[i * n + j]; k += 1; } } Ok(()) }));
    let s = solve(&mut p, x0, &Options::default(), &mut NoHooks).unwrap();
    drop(p);
    (s, q)
}

/// Second round, D: no claim of second_order at a saddle, whatever the units of x and f are.
#[test]
fn second_order_in_any_units() {
    // the reviewers' example: (0, 0, 0) with all multipliers 0 and a negative curvature along the second axis
    let (s, _) = quadratic(&[1.0, 4.0, -1.0, 4.0, -2.0, 5.0, -1.0, 5.0, 3.0], &[0.0; 3], 100.0, 1e-3, &[5e-4; 3]);
    assert!(s.second_order != Some(true), "{s:?}");
    let mut wrong = 0;
    for (w, l) in [(1.0, 1.0), (1e2, 1.0), (1e4, 1.0), (1e6, 1.0), (1e8, 1.0), (1.0, 1e-3), (1e2, 1e-3), (1e4, 1e-3), (1e6, 1e-3), (1e8, 1e-3), (1e-2, 1.0), (1.0, 1e2), (1e-4, 1e2), (1e-2, 1e3)] {
        // [ends at a point that is no minimum (sure: a coordinate direction goes down), claims there, "no minimum" there]
        let mut saddles = [0; 3];
        for t in 0..some(4000, 10) {
            let mut g = Rng(t * 17 + 5);
            let n = 2 + g.below(2);
            let mut h = vec![0.0; n * n];
            for i in 0..n {
                for j in 0..=i {
                    let v = if i == j { g.below(6) as f64 - 2.0 } else { g.below(7) as f64 - 1.0 };
                    (h[i * n + j], h[j * n + i]) = (v, v);
                }
            }
            let (s, q) = quadratic(&h, &vec![0.0; n], w, l, &vec![0.5 * l; n]);
            let Some(i) = (0..n).find(|&i| h[i * n + i] < 0.0) else { continue };
            let mut e = vec![0.0; n];
            e[i] = 0.1 * l;
            if s.status != Status::Converged || s.x.iter().any(|x| *x > 0.05 * l) || q(&e) >= s.f {
                continue;
            }
            saddles[0] += 1;
            saddles[1] += usize::from(s.second_order == Some(true));
            saddles[2] += usize::from(s.second_order == Some(false));
        }
        // [converged, claims, wrong claims and denials, denials]
        let mut all = [0; 4];
        for t in 0..some(3000, 10) {
            let mut g = Rng(t * 31 + 9);
            let n = 1 + g.below(4);
            let mut h = vec![0.0; n * n];
            for i in 0..n {
                for j in 0..=i {
                    let v = (g.below(5) as f64 - 2.0) / l;
                    (h[i * n + j], h[j * n + i]) = (v, v);
                }
            }
            let b: Vec<f64> = (0..n).map(|_| if g.below(2) == 0 { 0.0 } else { g.below(5) as f64 - 2.0 }).collect();
            let x0: Vec<f64> = (0..n).map(|_| l * if g.below(2) == 0 { 0.5 } else { g.unit() }).collect();
            let (s, q) = quadratic(&h, &b, w, l, &x0);
            if s.status != Status::Converged {
                continue;
            }
            let f0 = q(&s.x);
            // (at a distance d from a side with multiplier z there is always about z d to gain)
            let gap = 2.0 * n as f64 * s.report.complementarity;
            let low = (0..300).any(|_| {
                let y: Vec<f64> = s.x.iter().map(|x| (x + 0.05 * l * g.sym() * f64::from(g.below(3) as u8)).clamp(0.0, l)).collect();
                q(&y) < f0 - 1e-5 * w * l - gap
            });
            all[0] += 1;
            all[1] += usize::from(s.second_order == Some(true));
            all[2] += usize::from(s.second_order == Some(true) && low);
            // the x inside the box: all curvatures among them are positive at a strict minimum, and one is negative
            // if a denial is right
            let inside: Vec<usize> = (0..n).filter(|&i| s.x[i] > 1e-3 * l && s.x[i] < 0.999 * l).collect();
            let block = inside.iter().map(|&i| inside.iter().map(|&j| h[i * n + j]).collect()).collect();
            let least = l * nlp_check::eigenvalues(block).into_iter().fold(f64::INFINITY, f64::min);
            all[2] += usize::from(s.second_order == Some(true) && least < 1e-9 || s.second_order == Some(false) && least > -1e-9);
            all[3] += usize::from(s.second_order == Some(false));
        }
        println!("f * {w:e}, sides {l:e}: saddles, claims, denials {saddles:?}; converged, claims, wrong, denials {all:?}");
        wrong += saddles[1] + all[2];
    }
    assert!(wrong == 0, "{wrong} wrong");
}

/// Found while looking for more of D: convex f with a flat valley. No minimum there is strict, and every one is a
/// minimum, so neither claim is right, whatever rounding or a differenced Hessian says.
#[test]
fn second_order_where_f_is_flat() {
    let (mut wrong, mut flat) = ([0; 2], 0);
    for t in 0..4000u64 {
        let mut g = Rng(t * 1013 + 77);
        let n = 2 + g.below(3);
        let mut h = vec![0.0; n * n];
        for _ in 0..1 + g.below(n - 1) {
            let a: Vec<f64> = (0..n).map(|_| g.sym()).collect();
            for i in 0..n {
                for j in 0..n {
                    h[i * n + j] += a[i] * a[j];
                }
            }
        }
        // x = u v with v in [0, 1]^n; the valley goes through a point inside
        let u: Vec<f64> = (0..n).map(|_| 10f64.powi(g.below(7) as i32 - 3)).collect();
        let mid: Vec<f64> = (0..n).map(|_| 0.3 + 0.4 * g.unit()).collect();
        let grad = |x: &[f64], i: usize| (0..n).map(|j| h[i * n + j] * (x[j] / u[j] - mid[j])).sum::<f64>() / u[i];
        let f = |x: &[f64]| 0.5 * (0..n).map(|i| (x[i] - u[i] * mid[i]) * grad(x, i)).sum::<f64>();
        let x0: Vec<f64> = u.iter().map(|u| u * g.unit()).collect();
        for (k, mode) in [HessianMode::Auto, HessianMode::Differences].into_iter().enumerate() {
            let mut p: Problem<()> = Problem::new(vec![0.0; n], u.clone(), Box::new(|x| Ok(f(x)))).grad(Box::new(|x, o| { for i in 0..n { o[i] = grad(x, i); } Ok(()) }));
            if k == 0 {
                p = p.hess(None, Box::new(|_, s, _, o| { let mut k = 0; for i in 0..n { for j in 0..=i { o[k] = s * h[i * n + j] / (u[i] * u[j]); k += 1; } } Ok(()) }));
            }
            let s = solve(&mut p, &x0, &Options { hessian: mode, ..Options::default() }, &mut NoHooks).unwrap();
            if s.status == Status::Converged && s.x.iter().zip(&u).all(|(x, u)| *x > 1e-3 * u && *x < 0.999 * u) {
                flat += 1;
                wrong[k] += usize::from(s.second_order.is_some());
            }
        }
    }
    println!("{flat} ends inside, claims with a given and a differenced Hessian: {wrong:?}");
    assert!(flat > 5000 && wrong == [0, 0]);
}

/// Second round, not blocking: with lambda = 0 at exitflag -2, firstorderopt is that of lambda = 0, max|grad f|.
#[test]
fn firstorderopt_without_a_feasible_point() {
    let mut p = fm(|x| 3.0 * x[0], Some(|_, g| g[0] = 3.0));
    p.a = Linear::by_rows(&[1.0, -1.0], 1, &[0.0, -1.0]);
    let r = fmincon(p, &[0.0], &mut NoHooks).unwrap();
    assert!(r.exitflag == -2 && r.lambda.ineqlin == vec![0.0; 2] && r.output.firstorderopt == 3.0, "{r:?}");
}

/// Third round, 1: exitflag -2 means that no point feasible to ConstraintTolerance was met, also where that is larger
/// than OptimalityTolerance; flag, constrviolation, bestfeasible, x and lambda agree.
#[test]
fn constraint_tolerance_decides_what_is_feasible() {
    let agree = |r: &FminconResult, tol: f64, what: &str| {
        let (o, l) = (&r.output, &r.lambda);
        let zero = [&l.lower, &l.upper, &l.ineqlin, &l.eqlin, &l.ineqnonlin, &l.eqnonlin].iter().all(|v| v.iter().all(|v| *v == 0.0));
        assert_eq!(o.constrviolation <= tol, r.exitflag != -2, "{what}: {r:?}");
        assert_eq!(o.bestfeasible.is_some(), r.exitflag != -2, "{what}: {r:?}");
        assert_eq!(r.hessian.iter().all(|h| h.is_nan()), r.exitflag == -2 || o.status == Status::LocallyInfeasible || o.message.contains("best feasible"), "{what}: {r:?}");
        assert!(r.exitflag != -2 && o.status != Status::LocallyInfeasible || zero && o.firstorderopt == r.grad.iter().fold(0.0, |a: f64, g| a.max(g.abs())), "{what}: {r:?}");
    };
    let sq: fn(&[f64], &mut [f64]) = |x, g| g.iter_mut().zip(x).for_each(|(g, x)| *g = 2.0 * x);
    let sum = |x: &[f64]| x.iter().map(|x| x * x).sum::<f64>();
    for (tol, flag) in [(1e-3, 2), (1e-6, -2)] {
        for given in [true, false] {
            let g = given.then_some(sq);
            let mut p = fm(sum, g);
            p.nonlcon = Some(Nonlcon { nc: 1, nceq: 0, f: Box::new(|x, c, _| { c[0] = x[0] * x[0] + 1e-5; Ok(()) }), grad: None });
            let mut q = fm(|x| x[0], None);
            q.nonlcon = Some(Nonlcon { nc: 1, nceq: 0, f: Box::new(|x, c, _| { c[0] = x[0] * x[0] + x[1] * x[1] - 1.0; Ok(()) }), grad: None });
            q.a = Linear::by_rows(&[-1.0, -1.0], 2, &[-1.4145]);
            let mut b = fm(sum, g);
            (b.lb, b.ub, b.a) = (vec![0.0], vec![1.0], Linear::by_rows(&[-1.0], 1, &[-1.0005]));
            let mut e = fm(sum, g);
            e.aeq = Linear::by_rows(&[1.0, 1.0, 1.0, 1.0], 2, &[2.0, 2.0001]);
            for (k, (mut p, x0)) in [(p, vec![1.0]), (q, vec![0.0, 0.0]), (b, vec![0.5]), (e, vec![0.0, 0.0])].into_iter().enumerate() {
                p.constraint_tolerance = tol;
                let r = fmincon(p, &x0, &mut NoHooks).unwrap();
                agree(&r, tol, &format!("case {k}"));
                assert_eq!(r.exitflag, flag, "case {k}: {r:?}");
                // (the last point itself, not an earlier one)
                assert!(!r.output.message.contains("best feasible"), "case {k}: {r:?}");
            }
        }
    }
    // overdetermined Aeq x = beq, beq rounded to d digits, ConstraintTolerance 10^(1-d): always feasible to that
    let mut ends = std::collections::BTreeMap::<i32, usize>::new();
    for t in 0..1000u64 {
        let mut g = Rng(t * 7919 + 3);
        let (n, d) = (1 + g.below(4), 2 + g.below(4) as i32);
        let m = n + 1 + g.below(3);
        let a: Vec<f64> = (0..m * n).map(|_| g.sym()).collect();
        let x: Vec<f64> = (0..n).map(|_| 3.0 * g.sym()).collect();
        let ten = 10f64.powi(d);
        let b: Vec<f64> = (0..m).map(|i| ((0..n).map(|j| a[i * n + j] * x[j]).sum::<f64>() * ten).round() / ten).collect();
        let mut p = fm(sum, Some(sq));
        (p.aeq, p.constraint_tolerance) = (Linear::by_rows(&a, n, &b), 10.0 / ten);
        let r = fmincon(p, &vec![0.0; n], &mut NoHooks).unwrap();
        agree(&r, 10.0 / ten, &format!("system {t}"));
        assert!(r.exitflag > 0, "system {t}: {r:?}");
        *ends.entry(r.exitflag).or_default() += 1;
    }
    println!("overdetermined systems, flags: {ends:?}");
}

/// Third round, 2: curved sets of minima, and a strict minimum whose multipliers aren't unique.
#[test]
fn second_order_on_curved_valleys() {
    type F = fn(&[f64]) -> f64;
    type G = fn(&[f64], &mut [f64]);
    let hyp: (F, G, G) = (|x| (x[0] * x[1] - 1.0).powi(2), |x, g| { let r = 2.0 * (x[0] * x[1] - 1.0); (g[0], g[1]) = (r * x[1], r * x[0]); },
        |x, h| (h[0], h[1], h[2]) = (2.0 * x[1] * x[1], 4.0 * x[0] * x[1] - 2.0, 2.0 * x[0] * x[0]));
    let circle: (F, G, G) = (|x| (x[0] * x[0] + x[1] * x[1] - 1.0).powi(2), |x, g| { let r = 4.0 * (x[0] * x[0] + x[1] * x[1] - 1.0); (g[0], g[1]) = (r * x[0], r * x[1]); },
        |x, h| { let r = 4.0 * (x[0] * x[0] + x[1] * x[1] - 1.0); (h[0], h[1], h[2]) = (r + 8.0 * x[0] * x[0], 8.0 * x[0] * x[1], r + 8.0 * x[1] * x[1]); });
    let mut answers = [[0; 3]; 2];
    for (k, (f, g, h)) in [hyp, circle].into_iter().enumerate() {
        let mut r = Rng(5);
        for _ in 0..1000 {
            let mut p: Problem<()> = Problem::free(2, Box::new(move |x| Ok(f(x)))).grad(Box::new(move |x, o| { g(x, o); Ok(()) })).hess(None, Box::new(move |x, s, _, o| { h(x, o); o.iter_mut().for_each(|o| *o *= s); Ok(()) }));
            let s = solve(&mut p, &[2.0 * r.sym(), 2.0 * r.sym()], &Options::default(), &mut NoHooks).unwrap();
            // (the start may be near the maximum of the circle's f, at 0)
            if s.status == Status::Converged && s.f < 1e-9 {
                answers[k][0] += 1;
                answers[k][1] += usize::from(s.second_order == Some(true));
                answers[k][2] += usize::from(s.second_order == Some(false));
            }
        }
    }
    println!("(xy - 1)^2 and (x^2 + y^2 - 1)^2: ends at a minimum, positive, negative {answers:?}");
    // (a few are left where one entry of the diagonal is tiny, SPEC.md)
    assert!(answers.iter().all(|a| a[0] > 900 && a[1] + a[2] <= 5));
    for a in [1.5, 3.0, 10.0] {
        for x in [0.0, 1e-3, 0.5] {
            let mut p: Problem<()> = Problem::free(2, Box::new(|x| Ok(x[1]))).constraints(vec![0.0; 2], vec![INF; 2], Box::new(move |x, c| { (c[0], c[1]) = (x[1] - x[0] * x[0], x[1] + a * x[0] * x[0]); Ok(()) }))
                .grad(Box::new(|_, g| { (g[0], g[1]) = (0.0, 1.0); Ok(()) }))
                .jac(None, Box::new(move |x, j| { j.copy_from_slice(&[-2.0 * x[0], 1.0, 2.0 * a * x[0], 1.0]); Ok(()) }))
                .hess(None, Box::new(move |_, _, w, o| { o.copy_from_slice(&[-2.0 * w[0] + 2.0 * a * w[1], 0.0, 0.0]); Ok(()) }));
            let s = solve(&mut p, &[x, 1.0], &Options::default(), &mut NoHooks).unwrap();
            assert!(s.status == Status::Converged && s.second_order != Some(false), "{a} {x}: {s:?}");
        }
    }
}

/// Third round, trifles: the cancel check while the columns of a dense Jacobian are grouped, before any call of f; a
/// matrix with too few numbers.
#[test]
fn cancel_while_grouping_and_short_matrices() {
    let n = 3000;
    let (calls, asked) = (RefCell::new(0), RefCell::new(0));
    let mut p: Problem<()> = Problem::free(n, Box::new(|_| { *calls.borrow_mut() += 1; Ok(0.0) })).constraints(vec![0.0; 2], vec![1.0; 2], Box::new(|_, _| Ok(())));
    let mut hooks = WithHooks { cancel: || { *asked.borrow_mut() += 1; true }, iterate: |_: &IterInfo| false };
    assert_eq!(solve(&mut p, &vec![0.0; n], &Options::default(), &mut hooks).unwrap_err(), Error::Cancelled);
    drop(p);
    assert_eq!((calls.into_inner(), asked.into_inner()), (0, 1));
    for a in [Linear::by_columns(&[1.0, 2.0, 3.0], &[1.0, 1.0]), Linear::by_rows(&[1.0, 2.0, 3.0], 2, &[1.0, 1.0])] {
        let mut p = fm(|x| x[0] * x[0] + x[1] * x[1], None);
        p.a = a;
        assert!(matches!(fmincon(p, &[0.0; 2], &mut NoHooks), Err(Error::BadInput(_))));
    }
}

/// Fourth round, 1: the best feasible point is the returned one if no other is lower.
#[test]
fn best_feasible_may_be_the_returned_point() {
    let g: fn(&[f64], &mut [f64]) = |x, g| g.iter_mut().zip(x).for_each(|(g, x)| *g = 2.0 * x);
    for x0 in [[2.0, 0.0], [5.0, -7.0], [1.0, 1.0]] {
        for g in [Some(g), None] {
            let mut p = fm(|x| x[0] * x[0] + x[1] * x[1], g);
            p.aeq = Linear::by_rows(&[1.0, 1.0], 2, &[2.0]);
            let r = fmincon(p, &x0, &mut NoHooks).unwrap();
            let b = r.output.bestfeasible.unwrap();
            assert!(r.exitflag == 1 && (r.x[0] - 1.0).abs() < 1e-6 && (r.fval - 2.0).abs() < 1e-6, "{:?}", r.x);
            assert!(b.f <= r.fval && b.f > 2.0 - 1e-5 && b.x.iter().all(|x| (x - 1.0).abs() < 1e-2), "{b:?}");
            let mut q: Problem<()> = Problem::free(2, Box::new(|x| Ok(x[0] * x[0] + x[1] * x[1]))).constraints(vec![2.0], vec![2.0], Box::new(|x, c| { c[0] = x[0] + x[1]; Ok(()) }));
            let s = solve(&mut q, &x0, &Options::default(), &mut NoHooks).unwrap();
            let b = s.best_feasible.unwrap();
            assert!(s.status == Status::Converged && b.f <= s.f && b.f > 2.0 - 1e-5, "{b:?}");
        }
    }
}

/// Fourth round, 2: a certificate that fails its test isn't handed out as multipliers.
#[test]
fn no_multipliers_from_a_failed_certificate() {
    let mut stalled = 0;
    for (k, v) in [(10.0, 1e-6), (10.0, 9.99e-7), (1.0, 1e-6), (100.0, 1e-6), (10.0, 1e-7), (1.0, 3e-8)] {
        for x0 in [1.0, 0.01, 3.0] {
            let mut p = fm(|x| (x[0] - 2.0).powi(2), Some(|x, g| g[0] = 2.0 * (x[0] - 2.0)));
            p.nonlcon = Some(Nonlcon { nc: 1, nceq: 0, f: Box::new(move |x, c, _| { c[0] = k * x[0] * x[0] + v; Ok(()) }), grad: Some(Box::new(move |x, c, _| { c[0] = 2.0 * k * x[0]; Ok(()) })) });
            let r = fmincon(p, &[x0], &mut NoHooks).unwrap();
            let (x, l) = (r.x[0], r.lambda.ineqnonlin[0]);
            let c = k * x * x + v;
            let first = (2.0 * (x - 2.0) + l * 2.0 * k * x).abs().max((l * c).abs());
            assert!((r.output.firstorderopt - first).abs() <= 1e-9 * (1.0 + first), "{k} {v} {x0}: {first} {r:?}");
            stalled += usize::from(r.exitflag == 2 && r.output.status == Status::Stalled);
            let mut q: Problem<()> = Problem::free(1, Box::new(|x| Ok((x[0] - 2.0).powi(2)))).constraints(vec![f64::NEG_INFINITY], vec![0.0], Box::new(move |x, c| { c[0] = k * x[0] * x[0] + v; Ok(()) }));
            let s = solve(&mut q, &[x0], &Options::default(), &mut NoHooks).unwrap();
            if s.status != Status::LocallyInfeasible {
                let first = (s.grad[0] - s.y[0] * s.jac[0]).abs();
                assert!((s.report.dual_infeasibility - first).abs() <= 1e-9 * (1.0 + first), "{k} {v} {x0}: {first} {s:?}");
            }
        }
    }
    assert!(stalled > 0);
}

/// Fourth round, 3 (our own search, tests/fields.rs): the Hessian is that of the returned multipliers, or NaN.
#[test]
fn hessian_belongs_to_the_multipliers() {
    let run = |v: f64, tol: f64| {
        let mut p = fm(|x| (x[0] - 2.0).powi(2), Some(|x, g| g[0] = 2.0 * (x[0] - 2.0)));
        p.nonlcon = Some(Nonlcon { nc: 1, nceq: 0, f: Box::new(move |x, c, _| { c[0] = 10.0 * x[0] * x[0] + v; Ok(()) }), grad: Some(Box::new(|x, c, _| { c[0] = 20.0 * x[0]; Ok(()) })) });
        p.hess = Some(Box::new(|_, l, _, h| { h[0] = 2.0 + 20.0 * l[0]; Ok(()) }));
        p.constraint_tolerance = tol;
        fmincon(p, &[1.0], &mut NoHooks).unwrap()
    };
    // infeasible: lambda is 0, and 2 + 20 lambda isn't the certificate's 22
    let r = run(1.0, 1e-6);
    assert!(r.exitflag == -2 && r.lambda.ineqnonlin == [0.0] && r.hessian[0].is_nan(), "{r:?}");
    let r = run(1e-5, 1e-3);
    assert!(r.exitflag == 2 && r.lambda.ineqnonlin == [0.0] && r.hessian[0].is_nan(), "{r:?}");
    // a solution: x = 1 for 10 x^2 - 10 <= 0, lambda = 0.1
    let r = run(-10.0, 1e-6);
    assert!(r.exitflag == 1 && (r.lambda.ineqnonlin[0] - 0.1).abs() < 1e-6 && r.hessian[0] == 2.0 + 20.0 * r.lambda.ineqnonlin[0], "{r:?}");
    // `solve`, every variable fixed: the certificate y = -1 of x^2 <= 0 at x = 1, and 2 + 2 for the Hessian of f - y c
    let mut q: Problem<()> = Problem::new(vec![1.0], vec![1.0], Box::new(|x| Ok(x[0] * x[0])));
    q = q.constraints(vec![f64::NEG_INFINITY], vec![0.0], Box::new(|x, c| { c[0] = x[0] * x[0]; Ok(()) }));
    q = q.grad(Box::new(|x, g| { g[0] = 2.0 * x[0]; Ok(()) })).jac(None, Box::new(|x, g| { g[0] = 2.0 * x[0]; Ok(()) }));
    q = q.hess(None, Box::new(|_, s, w, h| { h[0] = 2.0 * s + 2.0 * w[0]; Ok(()) }));
    let s = solve(&mut q, &[1.0], &Options::default(), &mut NoHooks).unwrap();
    assert!(s.status == Status::LocallyInfeasible && s.y[0] < 0.0 && s.hess[0] == 2.0 - 2.0 * s.y[0], "{s:?}");
}

/// Fourth round, trifle: numbers without a right-hand side.
#[test]
fn columns_without_a_right_hand_side() {
    let mut p = fm(|x| x[0] * x[0] + x[1] * x[1], None);
    p.a = Linear::by_columns(&[1.0, 1.0], &[]);
    assert!(matches!(fmincon(p, &[1.0, 1.0], &mut NoHooks), Err(Error::BadInput(_))));
    let mut p = fm(|x| x[0] * x[0] + x[1] * x[1], None);
    p.a = Linear::by_columns(&[], &[]);
    assert_eq!(fmincon(p, &[1.0, 1.0], &mut NoHooks).unwrap().exitflag, 1);
}
