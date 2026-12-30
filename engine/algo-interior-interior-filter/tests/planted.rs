//! Random problems whose only solution is known: f convex (positive definite quadratic plus quartics) and
//! constraints whose multipliers and values are planted so that the KKT conditions hold at a chosen point.
mod common;
use common::*;
use nlp_interior_filter::*;
use std::rc::Rc;

pub fn planted(seed: u64) -> (Case, Vec<f64>, Vec<f64>, Vec<f64>) {
    let mut g = Rng(seed);
    let n = 2 + g.below(9);
    let m = g.below(n);
    let xs: Vec<f64> = (0..n).map(|_| 2.0 * g.sym()).collect();
    let l: Vec<f64> = (0..n * n).map(|_| g.sym()).collect();
    let quart: Vec<f64> = (0..n).map(|_| g.unit()).collect();
    // c_i(x) = a_i'x + q_i/2 |x|^2: convex with an upper side only (q_i >= 0), or linear with any
    let a: Vec<f64> = (0..n * m).map(|_| g.sym()).collect();
    let q: Vec<f64> = (0..m).map(|_| if g.below(2) == 0 { g.unit() } else { 0.0 }).collect();
    let (mut y, mut z) = (vec![0.0; m], vec![0.0; n]);
    let (mut cl, mut cu) = (vec![-INF; m], vec![INF; m]);
    let xx: f64 = xs.iter().map(|x| x * x).sum();
    // (at most n active in all, so that the gradients are independent)
    let mut act = 0;
    for i in 0..m {
        let c = (0..n).map(|j| a[i * n + j] * xs[j]).sum::<f64>() + 0.5 * q[i] * xx;
        match if q[i] > 0.0 { g.below(2) } else { g.below(5) } {
            0 => {
                (cu[i], y[i]) = (c, -(0.1 + g.unit()));
                act += 1;
            }
            1 => cu[i] = c + 0.1 + g.unit(),
            2 => {
                (cl[i], cu[i], y[i]) = (c, c, g.sym());
                act += 1;
            }
            3 => {
                (cl[i], cu[i], y[i]) = (c, c + 1.0 + g.unit(), 0.1 + g.unit());
                act += 1;
            }
            _ => cl[i] = c - 0.1 - g.unit(),
        }
    }
    let (mut xl, mut xu) = (vec![-INF; n], vec![INF; n]);
    for j in 0..n {
        match g.below(6) {
            0 if act < n => {
                (xl[j], z[j]) = (xs[j], 0.1 + g.unit());
                act += 1;
            }
            1 if act < n => {
                (xu[j], z[j]) = (xs[j], -0.1 - g.unit());
                act += 1;
            }
            2 => (xl[j], xu[j]) = (xs[j] - 0.5 - g.unit(), xs[j] + 0.5 + g.unit()),
            _ => {}
        }
    }
    let (xs1, l1, qu) = (xs.clone(), l.clone(), quart.clone());
    // f0 = |L(x - x*)|^2 / 2 + |x - x*|^2 / 2 + sum quart (x - x*)^4, then + r'x with r = J'y + z at x*
    let mut r = z.clone();
    for i in 0..m {
        for j in 0..n {
            r[j] += y[i] * (a[i * n + j] + q[i] * xs[j]);
        }
    }
    let best = r.iter().zip(&xs).map(|(r, x)| r * x).sum();
    let f: Fun = Rc::new(move |x: &[D]| {
        let d: Vec<D> = x.iter().zip(&xs1).map(|(x, s)| x - *s).collect();
        let mut o = D::con(0.0);
        for i in 0..n {
            let t = (0..n).fold(D::con(0.0), |t, j| t + l1[i * n + j] * &d[j]);
            o = o + 0.5 * t.sq() + 0.5 * d[i].sq() + qu[i] * d[i].sq().sq() + r[i] * &x[i];
        }
        o
    });
    let c: Funs = Rc::new(move |x: &[D]| {
        let s = x.iter().fold(D::con(0.0), |s, x| s + x.sq());
        (0..m).map(|i| (0..n).fold(0.5 * q[i] * &s, |t, j| t + a[i * n + j] * &x[j])).collect()
    });
    let x0: Vec<f64> = (0..n).map(|_| 5.0 * g.sym()).collect();
    (Case { name: format!("planted{seed}"), x0, xl, xu, cl, cu, f, c, best }, xs, y, z)
}

#[test]
fn known_solutions() {
    for (give, hess, tol) in [(Give::Second, HessianMode::Auto, 1e-7), (Give::First, HessianMode::Auto, 1e-7), (Give::First, HessianMode::Differences, 1e-7), (Give::First, HessianMode::LimitedBfgs(4), 1e-7), (Give::Values, HessianMode::Auto, 1e-7)] {
        let (mut it, mut worst, mut wy, mut most) = (0, 0.0f64, 0.0f64, 0);
        let seeds = some(300, 5);
        for seed in 0..seeds {
            let (k, xs, y, z) = planted(seed);
            // (the exact sides: without the relaxation the answer is the planted one)
            let o = Options { hessian: hess, relax_c: 0.0, ..Options::default() };
            let s = solve(&mut k.problem(give), &k.x0, &o, &mut NoHooks).unwrap();
            assert_eq!(s.status, Status::Converged, "{} {give:?} {hess:?} {:?}", k.name, s.report);
            let e = |a: &[f64], b: &[f64]| a.iter().zip(b).fold(0.0f64, |m, (a, b)| m.max((a - b).abs()));
            (worst, wy) = (worst.max(e(&s.x, &xs)), wy.max(e(&s.y, &y)).max(e(&s.z, &z)));
            k.check(&s, nlp_check::Tol { feas: 1e-6, dual: 1e-6, compl: 1e-6 }).unwrap();
            assert!(s.second_order != Some(false));
            it += s.counts.iterations;
            most = most.max(s.counts.iterations);
        }
        println!("{give:?} {hess:?}: {seeds} problems, {it} iterations (most {most}), |x - x*| <= {worst:.1e}, multipliers {wy:.1e}");
        assert!(worst < tol * 10.0 && wy < 1e-4);
    }
}
