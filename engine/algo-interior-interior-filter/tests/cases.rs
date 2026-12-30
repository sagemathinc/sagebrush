//! Named examples, ends other than convergence, bad input, user errors, limits, and sizes.
mod common;
use common::*;
use nlp_interior_filter::*;
use std::cell::{Cell, RefCell};
use std::rc::Rc;

const TOL: nlp_check::Tol = nlp_check::Tol { feas: 1e-6, dual: 1e-6, compl: 1e-6 };

fn case(x0: &[f64], xl: &[f64], xu: &[f64], cl: &[f64], cu: &[f64], f: fn(&[D]) -> D, c: fn(&[D]) -> Vec<D>) -> Case {
    Case { name: String::new(), x0: x0.to_vec(), xl: xl.to_vec(), xu: xu.to_vec(), cl: cl.to_vec(), cu: cu.to_vec(), f: Rc::new(f), c: Rc::new(c), best: f64::NAN }
}
fn go(k: &Case, give: Give, o: &Options) -> Solution {
    let s = solve(&mut k.problem(give), &k.x0, o, &mut NoHooks).unwrap();
    println!("{:?} it {}+{} x {:?} f {} y {:?} z {:?} so {:?} err {:.1e}", s.status, s.counts.iterations, s.counts.restoration_iterations, s.x, s.f, s.y, s.z, s.second_order, s.report.scaled_error);
    s
}
const GIVES: [Give; 3] = [Give::Second, Give::First, Give::Values];

#[test]
fn worked_numbers() {
    let all = hs::all();
    let get = |n: &str| all.iter().find(|k| k.name == n).unwrap();
    for g in GIVES {
        let s = go(get("hs71"), g, &Options { relax_c: 0.0, ..Options::default() });
        assert!((s.f - 17.0140173).abs() < 5e-7);
        for (x, w) in s.x.iter().zip([1.0, 4.743, 3.8211, 1.3794]) {
            assert!((x - w).abs() < 1e-4);
        }
        assert!((go(get("hs35"), g, &Options::default()).f - 1.0 / 9.0).abs() < 1e-6);
        assert!(go(get("hs6"), g, &Options::default()).f.abs() < 1e-8);
    }
}

#[test]
fn infeasible() {
    // x^2 + 1 <= 0 from several starts; two circles that don't meet; bounds against a linear row
    for g in GIVES {
        for x0 in [2.0, -7.0, 0.3, 100.0] {
            let k = case(&[x0], &[-INF], &[INF], &[-INF], &[0.0], |x| x[0].clone(), |x| vec![x[0].sq() + 1.0]);
            let s = go(&k, g, &Options::default());
            assert_eq!(s.status, Status::LocallyInfeasible);
            k.check(&s, TOL).unwrap();
        }
        let k = case(&[0.5, 1.0], &[-INF; 2], &[INF; 2], &[-INF; 2], &[1.0, 1.0], |x| x[1].clone(), |x| vec![x[0].sq() + x[1].sq(), (&x[0] - 4.0).sq() + x[1].sq()]);
        let s = go(&k, g, &Options::default());
        assert_eq!(s.status, Status::LocallyInfeasible);
        k.check(&s, TOL).unwrap();
        let k = case(&[0.5, 0.5], &[0.0; 2], &[1.0; 2], &[3.0], &[3.0], |x| x[0].sq(), |x| vec![&x[0] + &x[1]]);
        let s = go(&k, g, &Options::default());
        assert_eq!(s.status, Status::LocallyInfeasible);
        k.check(&s, TOL).unwrap();
    }
}

#[test]
fn waechter_biegler_example() {
    // x1^2 - x2 - 1 = 0, x1 - x3 - 1/2 = 0, x2, x3 >= 0: the solution is (1, 0, 1/2); (-1, 0, 0) is a stationary
    // point of the violation (its gradient is 0 there), so either end is right if it is certified.
    let (mut solved, mut stuck, mut other) = (0, 0, 0);
    for g in GIVES {
        for x0 in [[-2.0, 3.0, 1.0], [-2.0, 1.0, 1.0], [2.0, 1.0, 1.0], [0.0, 1.0, 1.0], [-1.0, 5.0, 5.0], [-4.0, 1.0, 1.0], [3.0, 7.0, 0.1], [-0.5, 0.1, 9.0]] {
            let k = case(&x0, &[-INF, 0.0, 0.0], &[INF; 3], &[0.0; 2], &[0.0; 2], |x| x[0].clone(), |x| vec![x[0].sq() - &x[1] - 1.0, &x[0] - &x[2] - 0.5]);
            let s = go(&k, g, &Options::default());
            match s.status {
                Status::Converged => {
                    assert!((s.x[0] - 1.0).abs() < 1e-6);
                    solved += 1;
                }
                Status::LocallyInfeasible => {
                    assert!((s.x[0] + 1.0).abs() < 1e-5 && x0[0] < 0.0);
                    stuck += 1;
                }
                _ => other += 1,
            }
            if s.status != Status::Stalled {
                k.check(&s, TOL).unwrap();
            }
        }
    }
    println!("solved {solved}, certified stationary {stuck}, other {other}");
    assert!(solved >= 9 && other == 0); // (those from x1 >= 0; the others lie in the basin of (-1, 0, 0))
}

#[test]
fn degenerate() {
    for g in GIVES {
        // the same equation twice; more equations than variables; no interior; an equation 0 = 0
        let k = case(&[3.0, 0.0], &[-INF; 2], &[INF; 2], &[1.0, 2.0], &[1.0, 2.0], |x| x[0].sq() + x[1].sq(), |x| vec![&x[0] + &x[1], 2.0 * (&x[0] + &x[1])]);
        let s = go(&k, g, &Options::default());
        assert!(s.status == Status::Converged && (s.x[0] - 0.5).abs() < 1e-6 && s.second_order != Some(false));
        k.check(&s, TOL).unwrap();
        let k = case(&[3.0], &[-INF], &[INF], &[1.0, 2.0], &[1.0, 2.0], |x| x[0].sq(), |x| vec![x[0].clone(), 2.0 * &x[0]]);
        let s = go(&k, g, &Options::default());
        assert!(s.status == Status::Converged && (s.x[0] - 1.0).abs() < 1e-7);
        let k = case(&[1.0, 1.0], &[0.0; 2], &[INF; 2], &[0.0], &[0.0], |x| &x[0] - &x[1], |x| vec![&x[0] + &x[1]]);
        for relax_x in [0.0, 1e-8] {
            let s = go(&k, g, &Options { relax_x, ..Options::default() });
            assert!(s.x.iter().all(|x| x.abs() < 1e-7));
            assert!(relax_x == 0.0 || s.status == Status::Converged);
        }
        let k = case(&[2.0], &[-INF], &[INF], &[0.0], &[0.0], |x| (&x[0] - 1.0).sq(), |x| vec![0.0 * &x[0]]);
        let s = go(&k, g, &Options::default());
        assert!(s.status == Status::Converged && (s.x[0] - 1.0).abs() < 1e-6);
        // a start that is a maximum: a KKT point, and the inertia says it is no minimum
        let k = case(&[0.0], &[-1.0], &[1.0], &[], &[], |x| -(x[0].sq()), |_| vec![]);
        let s = go(&k, g, &Options::default());
        assert!(s.status == Status::Converged && s.second_order != Some(true));
        // unbounded
        let k = case(&[1.0], &[-INF], &[INF], &[], &[], |x| -(&x[0] * 1.0), |_| vec![]);
        assert!(matches!(go(&k, g, &Options::default()).status, Status::ObjectiveLimit | Status::Diverging));
    }
}

#[test]
fn fixed_and_empty() {
    let k = case(&[9.0, 1.0], &[2.0, 0.0], &[2.0, 5.0], &[-INF], &[4.0], |x| x[0].sq() - 3.0 * &x[1], |x| vec![&x[0] + &x[1]]);
    let s = go(&k, Give::Second, &Options::default());
    assert!(s.status == Status::Converged && s.x[0] == 2.0 && (s.x[1] - 2.0).abs() < 1e-6 && (s.y[0] + 3.0).abs() < 1e-6 && (s.z[0] - 7.0).abs() < 1e-6);
    k.check(&s, TOL).unwrap();
    let s = go(&k, Give::Values, &Options::default());
    assert!(s.z[0].is_nan() && s.status == Status::Converged);
    k.check(&s, TOL).unwrap();
    // all fixed: feasible, and not
    for (top, st) in [(3.0, Status::Converged), (2.0, Status::LocallyInfeasible)] {
        let k = case(&[0.0, 0.0], &[1.0, 2.0], &[1.0, 2.0], &[-INF], &[top], |x| x[0].clone(), |x| vec![&x[0] + &x[1]]);
        assert_eq!(go(&k, Give::First, &Options::default()).status, st);
    }
    let mut p: Problem<()> = Problem::free(0, Box::new(|_| Ok(3.0)));
    let s = solve(&mut p, &[], &Options::default(), &mut NoHooks).unwrap();
    assert!(s.status == Status::Converged && s.f == 3.0);
}

#[test]
fn bad_values() {
    // NaN at the start; NaN away from it (log), where the step is shortened; a NaN derivative; errors by the user
    let mut p: Problem<()> = Problem::free(1, Box::new(|x| Ok(x[0].ln())));
    assert_eq!(solve(&mut p, &[-1.0], &Options::default(), &mut NoHooks).unwrap_err(), Error::NonFiniteStart("the objective"));
    for g in GIVES {
        let k = case(&[5.0], &[-INF], &[INF], &[], &[], |x| &x[0] - x[0].ln(), |_| vec![]);
        let s = go(&k, g, &Options::default());
        assert!(s.status == Status::Converged && (s.x[0] - 1.0).abs() < 1e-6);
    }
    let mut p: Problem<()> = Problem::free(1, Box::new(|x| Ok((x[0] - 1.0).powi(2)))).grad(Box::new(|x, g| {
        g[0] = if (x[0] - 3.0).abs() < 1e-9 { 4.0 } else { f64::NAN };
        Ok(())
    }));
    let s = solve(&mut p, &[3.0], &Options::default(), &mut NoHooks).unwrap();
    println!("{:?}", s.status);
    assert!(s.status != Status::Converged);
    let k = &hs::all()[60];
    let clean = {
        let mut p = k.problem(Give::Values);
        solve(&mut p, &k.x0, &Options::default(), &mut NoHooks).unwrap().counts
    };
    for stop in [1, 2, 3, 10, 50, clean.f + clean.c - 1] {
        let n = Rc::new(Cell::new(0));
        let mut p = k.problem(Give::Values);
        let (n1, n2, mut f) = (n.clone(), n.clone(), p.f);
        p.f = Box::new(move |x| {
            n1.set(n1.get() + 1);
            if n1.get() == stop { Err(format!("call {stop}")) } else { f(x) }
        });
        let mut c = p.c.take().unwrap();
        p.c = Some(Box::new(move |x, o| {
            n2.set(n2.get() + 1);
            if n2.get() == stop { Err(format!("call {stop}")) } else { c(x, o) }
        }));
        assert_eq!(solve(&mut p, &k.x0, &Options::default(), &mut NoHooks).unwrap_err(), Error::User(format!("call {stop}")));
        assert_eq!(n.get(), stop);
    }
    let bad = |xl: f64, xu: f64, x0: f64, o: Options| solve(&mut Problem::<()>::new(vec![xl], vec![xu], Box::new(|x| Ok(x[0]))), &[x0], &o, &mut NoHooks);
    let d = Options::default;
    assert!(matches!(bad(1.0, 0.0, 0.0, d()), Err(Error::BadInput(_))));
    assert!(matches!(bad(f64::NAN, 0.0, 0.0, d()), Err(Error::BadInput(_))));
    assert!(matches!(bad(INF, INF, 0.0, d()), Err(Error::BadInput(_))));
    assert!(matches!(bad(0.0, 1.0, f64::NAN, d()), Err(Error::BadInput(_))));
    assert!(matches!(bad(0.0, 1.0, 0.0, Options { tol: 0.0, ..d() }), Err(Error::BadInput(_))));
    assert!(bad(0.0, 1.0, 0.0, Options { tol: 1e-300, ..d() }).unwrap().status != Status::Converged);
    assert!(bad(0.0, 1.0, 0.5, Options { tol: 1e10, ..d() }).is_ok());
}

#[test]
fn limits_and_hooks() {
    let k = hs::all().into_iter().find(|k| k.name == "hs71").unwrap();
    for max_iter in 0..13 {
        let s = solve(&mut k.problem(Give::First), &k.x0, &Options { max_iter, ..Options::default() }, &mut NoHooks).unwrap();
        assert!(s.status == Status::IterationLimit && s.counts.iterations == max_iter);
        // (called converged by force, the early points are refused by the check)
        assert!(max_iter > 8 || k.check(&Solution { status: Status::Converged, ..s }, TOL).is_err());
    }
    let s = solve(&mut k.problem(Give::First), &k.x0, &Options { max_evals: 5, ..Options::default() }, &mut NoHooks).unwrap();
    assert_eq!(s.status, Status::EvaluationLimit);
    let seen = RefCell::new(vec![]);
    let mut h = WithHooks { cancel: || false, iterate: |i: &IterInfo| { seen.borrow_mut().push(i.iteration); i.iteration == 4 } };
    let s = solve(&mut k.problem(Give::First), &k.x0, &Options::default(), &mut h).unwrap();
    assert_eq!((s.status, seen.into_inner()), (Status::Stopped, vec![0, 1, 2, 3, 4]));
    for after in [0, 1, 5] {
        let mut n = 0;
        let mut h = WithHooks { cancel: || { n += 1; n > after }, iterate: |_: &IterInfo| false };
        assert_eq!(solve(&mut k.problem(Give::First), &k.x0, &Options::default(), &mut h).unwrap_err(), Error::Cancelled);
    }
}

#[test]
fn bounds_are_kept() {
    // every call lies inside the bounds, differences included
    let k = hs::all().into_iter().find(|k| k.name == "hs71").unwrap();
    for g in GIVES {
        let mut p = k.problem(g);
        let mut f = p.f;
        p.f = Box::new(move |x| {
            assert!(x.iter().all(|v| (1.0..=5.0).contains(v)), "{x:?}");
            f(x)
        });
        let mut c = p.c.take().unwrap();
        p.c = Some(Box::new(move |x, o| {
            assert!(x.iter().all(|v| (1.0..=5.0).contains(v)));
            c(x, o)
        }));
        assert_eq!(solve(&mut p, &k.x0, &Options::default(), &mut NoHooks).unwrap().status, Status::Converged);
    }
}

/// min sum (x_i+1 - x_i^2)^2 + (1 - x_i)^2 / 10 with x_i x_i+1 + x_i+2 <= 1.5 for every third i, |x| <= 2.
fn chain(n: usize, hess: bool) -> Problem<'static, ()> {
    let rows: Vec<usize> = (0..n - 2).step_by(3).collect();
    let m = rows.len();
    let (r1, r2, r3) = (rows.clone(), rows.clone(), rows);
    let mut p: Problem<()> = Problem::new(vec![-2.0; n], vec![2.0; n], Box::new(move |x| Ok((0..n - 1).map(|i| (x[i + 1] - x[i] * x[i]).powi(2) + 0.1 * (1.0 - x[i]).powi(2)).sum())))
        .grad(Box::new(move |x, g| {
            g.fill(0.0);
            for i in 0..n - 1 {
                let t = x[i + 1] - x[i] * x[i];
                g[i + 1] += 2.0 * t;
                g[i] += -4.0 * t * x[i] - 0.2 * (1.0 - x[i]);
            }
            Ok(())
        }))
        .constraints(vec![-INF; m], vec![1.5; m], Box::new(move |x, c| {
            for (c, &i) in c.iter_mut().zip(&r1) {
                *c = x[i] * x[i + 1] + x[i + 2];
            }
            Ok(())
        }))
        .jac(Some(Pattern::new((0..m).flat_map(|k| [k; 3]).collect(), r2.iter().flat_map(|&i| [i, i + 1, i + 2]).collect())), Box::new(move |x, j| {
            for (j, &i) in j.chunks_mut(3).zip(&r2) {
                j.copy_from_slice(&[x[i + 1], x[i], 1.0]);
            }
            Ok(())
        }));
    let pat = Pattern::new((0..n).chain(1..n).collect(), (0..n).chain(0..n - 1).collect());
    if hess {
        p = p.hess(Some(pat), Box::new(move |x, s, w, h| {
            h.fill(0.0);
            for i in 0..n - 1 {
                h[i + 1] += 2.0 * s;
                h[i] += s * (-4.0 * (x[i + 1] - 3.0 * x[i] * x[i]) + 0.2);
                h[n + i] += -4.0 * s * x[i];
            }
            for (w, &i) in w.iter().zip(&r3) {
                h[n + i] += w;
            }
            Ok(())
        }));
    } else {
        p.hess_pattern = Some(pat);
    }
    p
}

#[test]
fn ten_thousand_variables() {
    let n = 10_000;
    let mut fs = vec![];
    for (hess, mode) in [(true, HessianMode::Auto), (false, HessianMode::Differences), (false, HessianMode::Auto)] {
        let t = std::time::Instant::now();
        let s = solve(&mut chain(n, hess), &vec![0.5; n], &Options { hessian: mode, full_hess: false, ..Options::default() }, &mut NoHooks).map(|s| (s.status, s.f, s.counts, s.report.scaled_error)).unwrap();
        println!("chain {mode:?}: {s:?} {:.2} s", t.elapsed().as_secs_f64());
        assert_eq!(s.0, Status::Converged);
        fs.push(s.1);
    }
    assert!(fs.iter().all(|f| (f - fs[0]).abs() < 1e-6 * fs[0]));
    // an obstacle problem on a 100 x 100 grid: min |grad u|^2 / 2 - load, u >= obstacle
    let k = 100;
    let n = k * k;
    let low: Vec<f64> = (0..n).map(|i| { let (a, b) = ((i % k) as f64 / 99.0 - 0.5, (i / k) as f64 / 99.0 - 0.5); 0.2 - a * a - b * b }).collect();
    let nb = move |i: usize| { let mut v = vec![]; if i % k > 0 { v.push(i - 1) } if i >= k { v.push(i - k) } v };
    let edges: Vec<(usize, usize)> = (0..n).flat_map(|i| nb(i).into_iter().map(move |j| (i, j))).collect();
    let (e1, e2, e3) = (edges.clone(), edges.clone(), edges.clone());
    let wall = move |i: usize| f64::from(i % k == 0) + f64::from(i % k == k - 1) + f64::from(i < k) + f64::from(i >= n - k);
    let mut p: Problem<()> = Problem::new(low, vec![INF; n], Box::new(move |x| Ok(e1.iter().map(|&(i, j)| 0.5 * (x[i] - x[j]).powi(2)).sum::<f64>() + (0..n).map(|i| 0.5 * wall(i) * x[i] * x[i]).sum::<f64>())))
        .grad(Box::new(move |x, g| {
            for i in 0..n { g[i] = wall(i) * x[i]; }
            for &(i, j) in &e2 { let d = x[i] - x[j]; g[i] += d; g[j] -= d; }
            Ok(())
        }))
        .hess(Some(Pattern::new((0..n).chain(edges.iter().map(|e| e.0)).collect(), (0..n).chain(edges.iter().map(|e| e.1)).collect())), Box::new(move |_, s, _, h| {
            for i in 0..n { h[i] = s * wall(i); }
            for (q, &(i, j)) in e3.iter().enumerate() { h[i] += s; h[j] += s; h[n + q] = -s; }
            Ok(())
        }));
    let t = std::time::Instant::now();
    let s = solve(&mut p, &vec![1.0; n], &Options { full_hess: false, ..Options::default() }, &mut NoHooks).unwrap();
    println!("obstacle: {:?} f {} {:?} {:.2} s, second order {:?}", s.status, s.f, s.counts, t.elapsed().as_secs_f64(), s.second_order);
    assert!(s.status == Status::Converged && s.second_order == Some(true));
    // the conditions, by hand
    let mut g = vec![0.0; n];
    for i in 0..n { g[i] = wall(i) * s.x[i]; }
    for &(i, j) in &edges { let d = s.x[i] - s.x[j]; g[i] += d; g[j] -= d; }
    assert!(g.iter().zip(&s.z).all(|(g, z)| (g - z).abs() < 1e-7 && *z >= 0.0));
    println!("{fs:?}");
}
