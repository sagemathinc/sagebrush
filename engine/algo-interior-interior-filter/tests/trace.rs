//! Every iterate of the method against check/trace.py, the same algorithm written a second time from the paper and SPEC.md in
//! 40 digits: x, constraint violation, KKT error, mu and step length, and the BFGS matrices. A changed constant shows here.
#[path = "common/trace_data.rs"]
mod data;
use data::*;
use nlp_interior_filter::*;

const INF: f64 = f64::INFINITY;

fn hs71() -> (Problem<'static, ()>, Vec<f64>) {
    let p = Problem::new(vec![1.0; 4], vec![5.0; 4], Box::new(|x| Ok(x[0] * x[3] * (x[0] + x[1] + x[2]) + x[2])))
        .grad(Box::new(|x, g| { g.copy_from_slice(&[x[3] * (2.0 * x[0] + x[1] + x[2]), x[0] * x[3], x[0] * x[3] + 1.0, x[0] * (x[0] + x[1] + x[2])]); Ok(()) }))
        .constraints(vec![25.0, 40.0], vec![INF, 40.0], Box::new(|x, c| { (c[0], c[1]) = (x[0] * x[1] * x[2] * x[3], x.iter().map(|a| a * a).sum()); Ok(()) }))
        .jac(None, Box::new(|x, j| {
            j.copy_from_slice(&[x[1] * x[2] * x[3], x[0] * x[2] * x[3], x[0] * x[1] * x[3], x[0] * x[1] * x[2], 2.0 * x[0], 2.0 * x[1], 2.0 * x[2], 2.0 * x[3]]);
            Ok(())
        }))
        .hess(None, Box::new(|x, s, w, h| {
            let (a, b, c, d) = (x[0], x[1], x[2], x[3]);
            let t = 2.0 * w[1];
            h.copy_from_slice(&[2.0 * s * d + t, s * d + w[0] * c * d, t, s * d + w[0] * b * d, w[0] * a * d, t, s * (2.0 * a + b + c) + w[0] * b * c, s * a + w[0] * a * c, s * a + w[0] * a * b, t]);
            Ok(())
        }));
    (p, vec![1.0, 5.0, 5.0, 1.0])
}
fn valley() -> (Problem<'static, ()>, Vec<f64>) {
    let p = Problem::new(vec![-INF, -2.0], vec![3.0, INF], Box::new(|x| Ok(200.0 * (x[0] * x[0] - 1.0).powi(2) + x[0] * x[1] + x[1] * x[1] - 3.0 * x[1])))
        .grad(Box::new(|x, g| { (g[0], g[1]) = (800.0 * x[0] * (x[0] * x[0] - 1.0) + x[1], x[0] + 2.0 * x[1] - 3.0); Ok(()) }))
        .constraints(vec![-INF], vec![1.5], Box::new(|x, c| { c[0] = x[0] + x[1] * x[1]; Ok(()) }))
        .jac(None, Box::new(|x, j| { (j[0], j[1]) = (1.0, 2.0 * x[1]); Ok(()) }))
        .hess(None, Box::new(|x, s, w, h| { h.copy_from_slice(&[s * (2400.0 * x[0] * x[0] - 800.0), s, 2.0 * s + 2.0 * w[0]]); Ok(()) }));
    (p, vec![0.25, -0.5])
}
fn circle() -> (Problem<'static, ()>, Vec<f64>) {
    let p = Problem::free(2, Box::new(|x| Ok(2.0 * (x[0] * x[0] + x[1] * x[1] - 1.0) - x[0])))
        .grad(Box::new(|x, g| { (g[0], g[1]) = (4.0 * x[0] - 1.0, 4.0 * x[1]); Ok(()) }))
        .constraints(vec![1.0], vec![1.0], Box::new(|x, c| { c[0] = x[0] * x[0] + x[1] * x[1]; Ok(()) }))
        .jac(None, Box::new(|x, j| { (j[0], j[1]) = (2.0 * x[0], 2.0 * x[1]); Ok(()) }))
        .hess(None, Box::new(|_, s, w, h| { h.copy_from_slice(&[4.0 * s + 2.0 * w[0], 0.0, 4.0 * s + 2.0 * w[0]]); Ok(()) }));
    (p, vec![0.8, 0.6])
}

fn follow(name: &str, (mut p, x0): (Problem<'static, ()>, Vec<f64>), hessian: HessianMode, want: &[Row], b: &[f64]) {
    let mut seen: Vec<IterInfo> = vec![];
    let o = Options { hessian, max_iter: want.len() - 1, ..Options::default() };
    let s = solve(&mut p, &x0, &o, &mut WithHooks { cancel: || false, iterate: |i: &IterInfo| { seen.push(i.clone()); false } }).unwrap();
    assert_eq!(seen.len(), want.len(), "{name}");
    let mut worst = 0.0f64;
    for (k, (i, w)) in seen.iter().zip(want).enumerate() {
        assert!(i.iteration == k && !i.restoration);
        for (what, a, b) in i.x.iter().zip(w.0).map(|(a, b)| ("x", *a, *b)).chain([("theta", i.theta, w.1), ("error", i.error, w.2), ("mu", i.mu, w.3), ("step", i.step, w.4)]) {
            // (relative to 1, and mu, which is known exactly, to itself)
            let e = (a - b).abs() / if what == "mu" { b } else { b.abs().max(1.0) };
            worst = worst.max(e);
            assert!(e < 1e-11, "{name}, iteration {k}, {what}: {a} for {b}");
        }
    }
    let (l, m) = (want[want.len() - 1].0, want[want.len() - 2].0);
    assert!((s.last_step - l.iter().zip(m).map(|(a, b)| (a - b).powi(2)).sum::<f64>().sqrt()).abs() < 1e-10, "{name}");
    let size = b.iter().fold(0.0f64, |a, b| a.max(b.abs()));
    for (h, w) in s.hess.iter().zip(b) {
        worst = worst.max((h - w).abs() / size);
        assert!((h - w).abs() < 1e-9 * size, "{name}: {:?} for {b:?}", s.hess);
    }
    println!("{name}: largest difference {worst:.1e}");
}

#[test]
fn iterates_with_a_given_hessian() {
    follow("hs71", hs71(), HessianMode::Auto, HS71, &[]);
    follow("valley, Hessian shifts", valley(), HessianMode::Auto, VALLEY, &[]);
    follow("circle, second-order corrections", circle(), HessianMode::Auto, CIRCLE, &[]);
}

#[test]
fn iterates_with_bfgs_matrices() {
    follow("hs71 dense", hs71(), HessianMode::Bfgs, HS71_DENSE, HS71_DENSE_B);
    follow("hs71, 2 pairs", hs71(), HessianMode::LimitedBfgs(2), HS71_PAIRS, HS71_PAIRS_B);
    follow("valley dense", valley(), HessianMode::Bfgs, VALLEY_DENSE, VALLEY_DENSE_B);
    follow("valley, 3 pairs", valley(), HessianMode::LimitedBfgs(3), VALLEY_PAIRS, VALLEY_PAIRS_B);
}
