mod common;
use common::Rng;
use dae_bdf_check::{rational::*, trajectory, Claim, Point};
use implicit_dae_bdf::*;
use std::convert::Infallible;

/// beta, gamma, sigma, a, c against their definitions in rational arithmetic, on 500 meshes.
#[test]
fn coefficients_from_definitions() {
    let mut r = Rng(11);
    let near = |a: f64, b: Q| assert!((a - b.f()).abs() <= 2e-13 * b.f().abs().max(1.0), "{a} {b:?}");
    for case in 0..500 {
        let k = 1 + case % 5;
        let sign = if case % 2 == 0 { 1 } else { -1 };
        let mut t = vec![0i64];
        for _ in 0..k + 1 {
            t.push(t[t.len() - 1] - sign * (1 + r.below(12) as i64));
        }
        let (now, hist) = (Q::int(t[0]), t[1..].iter().map(|&x| Q::int(x)).collect::<Vec<_>>());
        let c = coefficients(0.0, &t[1..].iter().map(|&x| x as f64).collect::<Vec<_>>(), k).unwrap();
        for m in 0..=k {
            let phi = phi(&hist, k, m);
            let (v, d) = lagrange(&hist[..=k], m, now);
            near((0..=k).map(|i| c.beta[i] * phi[i].f()).sum(), v);
            near((0..=k).map(|i| c.gamma[i] * c.beta[i] * phi[i].f()).sum(), d);
        }
        let (a, e) = leading(now, &hist, k);
        near(c.a, a);
        near(c.c, e);
        let h = now.sub(hist[0]);
        let mut s = Q::int(1);
        near(c.sigma[0], s);
        for i in 1..=k {
            s = s.mul(Q::int(i as i64)).mul(h.div(now.sub(hist[i])));
            near(c.sigma[i], s);
        }
    }
    assert_eq!(coefficients(1.0, &[0.0, 0.0], 1), None);
    assert_eq!(coefficients(1.0, &[0.0], 1), None);
    assert_eq!(coefficients(f64::NAN, &[0.0, -1.0], 1), None);
    assert_eq!(coefficients(1.0, &[0.0, 1.0], 1), None);
}

/// A(t) y' + B y + g(y) = the same at a known x(t), with A of rank n - na: 300
/// index-0 and index-1 problems, solution known; two tolerances.
#[test]
fn known_solutions() {
    let mut r = Rng(2024);
    let mut errs: Vec<f64> = vec![];
    let (mut resid, mut tested, mut slope) = (0.0f64, 0.0f64, 0.0f64);
    let (mut wy, mut steps) = (0.0f64, 0);
    for case in 0..300 {
        let n = 1 + r.below(6);
        let na = if n > 1 { r.below(n) } else { 0 };
        let mut mat = |d: f64| -> Vec<Vec<f64>> { (0..n).map(|i| (0..n).map(|j| r.s(1.0) + if i == j { d } else { 0.0 }).collect()).collect() };
        let (a, b, g) = (mat(1.5 * n as f64), mat(1.5 * n as f64), mat(0.0));
        let stiff: Vec<f64> = (0..n).map(|i| 10f64.powi(((i * 2 + case) % 5) as i32)).collect();
        let w: Vec<(f64, f64, f64)> = (0..n).map(|_| (r.s(2.0), 0.3 + r.u() * 3.0, r.s(3.0))).collect();
        let x = |t: f64| -> (Vec<f64>, Vec<f64>) { (w.iter().map(|c| c.0 * (c.1 * t + c.2).sin()).collect(), w.iter().map(|c| c.0 * c.1 * (c.1 * t + c.2).cos()).collect()) };
        let raw = |t: f64, y: &[f64], p: &[f64]| -> Vec<f64> {
            (0..n).map(|i| {
                (0..n).map(|j| stiff[i] * (b[i][j] * y[j] + 0.1 * g[i][j] * y[j] * y[j].abs().min(1e3)) + if i >= na { a[i][j] * (1.0 + 0.3 * (t + j as f64).sin()) * p[j] } else { 0.0 }).sum()
            }).collect()
        };
        let mut f = |t: f64, y: &[f64], p: &[f64]| -> Vec<f64> { let (u, v) = x(t); raw(t, y, p).iter().zip(raw(t, &u, &v)).map(|(p, q)| p - q).collect() };
        let end = if case % 7 == 6 { -0.05 } else { 5.0 };
        // (backwards the stiff modes grow: a short way, not stiff)
        if end < 0.0 && stiff.iter().any(|s| *s > 10.0) {
            continue;
        }
        let (y0, p0) = x(0.0);
        let tol = [1e-5, 1e-8][case % 2];
        let o = Options { rtol: Tol::Scalar(tol), atol: Tol::Scalar(tol), norm: Norm::Max, ..Options::default() };
        let s = solve(|t, y: &[f64], p: &[f64], out: &mut [f64]| -> Result<(), Infallible> { out.copy_from_slice(&f(t, y, p)); Ok(()) }, Jacobian::Differences, None, &y0, &p0, &Output::Steps { t0: 0.0, end, refine: 1 }, &o);
        let s = s.unwrap_or_else(|e| panic!("case {case} n {n} na {na}: {e:?}"));
        assert_eq!(s.start.index, if na == 0 { LocalIndex::Zero } else { LocalIndex::One });
        let mut e = 0.0f64;
        for (t, y) in s.t.iter().zip(&s.y) {
            for (p, q) in y.iter().zip(x(*t).0) {
                e = e.max((p - q).abs());
            }
        }
        errs.push(e / tol);
        steps += s.stats.steps;
        wy = wy.max(e / tol);
        let pts: Vec<Point> = (0..s.t.len()).map(|i| Point { t: s.t[i], y: &s.y[i], yp: &s.yp[i], h: if i > 0 { s.steps[i - 1].h } else { 0.0 }, order: if i > 0 { s.steps[i - 1].order } else { 0 } }).collect();
        let q = trajectory(&mut f, &Claim { start: (0.0, &y0, &p0), end, points: &pts, rtol: tol, atol: &vec![tol; n], norm: dae_bdf_check::Norm::Max, limit: 10.0 }).unwrap_or_else(|e| panic!("case {case}: {e:?}"));
        resid = resid.max(q.residual);
        tested = tested.max(q.error_test);
        slope = slope.max(q.slope);
    }
    errs.sort_by(f64::total_cmp);
    println!("{} problems, {steps} steps; global error / tolerance: median {:.1}, 90% {:.1}, largest {wy:.1}; largest residual ratio {resid:.3}, error test {tested:.4}, slope {slope:.1e}", errs.len(), errs[errs.len() / 2], errs[errs.len() * 9 / 10]);
    assert!(errs.len() > 250 && errs[errs.len() / 2] < 4.0 && errs[errs.len() * 9 / 10] < 15.0 && wy < 60.0);
    // (the test is used up to its limit, so the check would see a weaker one)
    assert!(tested > 0.9 && tested <= 1.001);
}

/// Odd values everywhere: no panic, no hang, only finite outputs in order.
#[test]
fn hostile_values() {
    let mut r = Rng(99);
    let odd = [0.0, -0.0, 1.0, 1e-320, 1e-300, 1e300, -1e308, f64::MAX, 1e16, 1e-9, f64::NAN, f64::INFINITY];
    let mut count = [0; 3];
    for case in 0..20_000 {
        let n = 1 + r.below(3);
        let rare = if case % 2 == 0 { 40 } else { 6 };
        let mut v = |k: usize, pos: bool| -> Vec<f64> { (0..k).map(|_| { let x = if r.below(rare) != 0 { r.s(2.0) } else { odd[r.below(odd.len())] }; if pos { x.abs() } else { x } }).collect() };
        let (y, p, m, g) = (v(n, false), v(n, false), v(3 * n * n, false), v(4, true));
        let tol = v(2 * n, true);
        let kind = r.below(4);
        let f = |t: f64, y: &[f64], p: &[f64], out: &mut [f64]| -> Result<(), Infallible> {
            for i in 0..n {
                out[i] = (0..n).map(|k| m[i * n + k] * y[k] + m[(n + i) * n + k] * p[k] + m[(2 * n + i) * n + k] * match kind { 0 => t, 1 => y[k] * y[k], 2 => p[k].abs().sqrt(), _ => y[k].exp() }).sum();
            }
            Ok(())
        };
        let o = Options {
            rtol: Tol::Vector(tol[..n].iter().map(|x| x * 1e-3).collect()), atol: Tol::Vector(tol[n..].iter().map(|x| x * 1e-3).collect()),
            norm: [Norm::Rms, Norm::Max, Norm::Whole][case % 3], max_order: 1 + r.below(5), max_steps: 60, start_limit: f64::INFINITY, index_test: case % 4 == 0, dense: true,
            max_step: if g[0] > 1.0 { Some(g[0]) } else { None }, first_step: if g[1] > 1.0 { Some(g[1]) } else { None }, min_step: if g[2] > 1.9 { g[2] } else { 0.0 },
            matrix: if case % 5 == 0 { Matrix::Banded { lower: n - 1, upper: n - 1 } } else { Matrix::Dense },
            variable_index: if case % 11 == 0 { Some(vec![3; n]) } else { None }, first_step_ends: case % 2 == 0, max_steps_between: None,
        };
        let end = if case % 2 == 0 { g[3] } else { -g[3] };
        let ev = Events { specs: vec![EventSpec { terminal: case % 3 == 0, direction: 0 }], g: Box::new(|_, y: &[f64], _: &[f64], g: &mut [f64]| -> Result<(), Infallible> { g[0] = y[0] - 0.5; Ok(()) }) };
        let ok = |s: &Solution| {
            assert!(s.y.iter().chain(&s.yp).flatten().all(|x| x.is_finite()), "case {case}");
            assert!(s.t.windows(2).all(|w| (w[1] > w[0]) == (end > 0.0) && w[0] != w[1]), "case {case}: {:?}", s.t);
        };
        match solve(f, Jacobian::Differences, Some(ev), &y, &p, &Output::Steps { t0: 0.0, end, refine: 1 + case % 3 }, &o) {
            Ok(s) => { ok(&s); count[0] += 1; }
            Err(Error::Stopped(_, s)) => { ok(&s); count[1] += 1; }
            Err(_) => count[2] += 1,
        }
    }
    println!("reached the end or an event {}, stopped {}, refused {}", count[0], count[1], count[2]);
    assert!(count[0] > 2000);
}
