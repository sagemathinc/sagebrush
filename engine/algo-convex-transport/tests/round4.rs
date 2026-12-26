//! One test for every fault of the third round of reviews, and for the same faults found elsewhere.  The expected numbers
//! are worked out in the comments, or come from check/values.py (50 digits) by way of tests/reference/mod.rs.
#[allow(dead_code)]
mod reference;
use reference::*;
use sagebrush_opt_transport::*;
use std::cell::Cell;

const NO: fn() -> Cancel<'static> = Cancel::never;
const HALF: [f64; 2] = [0.5; 2];

#[track_caller]
fn near(x: f64, y: f64, tol: f64) {
    assert!(x.is_finite() && (x - y).abs() <= tol * y.abs(), "{x:e} is not {y:e}");
}

#[test]
fn gaussian_barycentre_of_flat_covariances() {
    // diagonal covariances: S_kk = (sum lambda_j sigma_j,k)^2, sum lambda_j W_2^2 = sum over k of the variances of sigma_j,k
    let run = |s: &[[f64; 2]], l: &[f64]| {
        let covs: Vec<f64> = s.iter().flat_map(|s| [s[0], 0.0, 0.0, s[1]]).collect();
        let b = gaussian_barycenter(2, &vec![0.0; 2 * l.len()], &covs, l, 1e-10, 1000, NO()).unwrap();
        assert!(b.converged && b.residual <= 1e-15 && b.cov[1] == 0.0 && b.cov[2] == 0.0);
        let mean = |f: &dyn Fn(usize) -> f64| (0..l.len()).map(|j| l[j] * f(j)).sum::<f64>();
        let mut objective = 0.0;
        for k in 0..2 {
            let m = mean(&|j| s[j][k].sqrt());
            near(b.cov[3 * k], m * m, 1e-13);
            objective += mean(&|j| (s[j][k].sqrt() - m).powi(2));
        }
        assert!((b.objective - objective).abs() <= 1e-13 * objective + 1e-30 * s[0][0], "{:e} {objective:e}", b.objective);
        b.cov[3]
    };
    near(run(&[[1.0, 1e-9], [1.0, 1e-6]], &HALF), 2.6606e-7, 1e-4);
    near(run(&[[1.0, 1e-10], [1.0, 1e-6]], &HALF), 2.5503e-7, 1e-4);
    near(run(&[[1.0, 1e-12], [1.0, 1e-4]], &[0.9, 0.1]), 1.0018e-6, 1e-4);
    near(run(&[[1.0, 1e-8], [1.0, 4e-8]], &HALF), 2.25e-8, 1e-13);
    near(run(&[[1e10, 1.0], [1e10, 100.0]], &[0.7, 0.3]), 13.69, 1e-13);
    // one measure alone is its own barycentre
    near(run(&[[1.0, 1e-8]], &[1.0]), 1e-8, 1e-13);
    near(run(&[[1e6, 1e-2]], &[1.0]), 1e-2, 1e-13);
    near(run(&[[1.0, 1e-15]], &[1.0]), 1e-15, 1e-13);
    // the identity with a tiny weight beside a singular covariance
    near(run(&[[1.0, 1.0], [1.0, 0.0]], &[1e-8, 1.0 - 1e-8]), 1e-16, 1e-13);
}

#[test]
fn gaussian_barycentre_with_a_tiny_weight() {
    // one dimension: (1e-160 1e150 + 1e-10)^2 = 4e-20
    let b = gaussian_barycenter(1, &[0.0; 2], &[1e300, 1e-20], &[1e-160, 1.0], 1e-14, 100, NO()).unwrap();
    assert!(b.converged);
    near(b.cov[0], 4e-20, 1e-13);
}

#[test]
fn gaussian_barycentre_of_flat_covariances_in_general_position() {
    // [[1, 0.5], [0.5, 0.25 + 2^-26]] and [[1, 0.25], [0.25, 0.0625 + 2^-20]], weights 1 : 3; and the first one alone
    let covs = [1.0, 0.5, 0.5, 0.25 + 2f64.powi(-26), 1.0, 0.25, 0.25, 0.0625 + 2f64.powi(-20)];
    let b = gaussian_barycenter(2, &[0.0; 4], &covs, &[1.0, 3.0], 0.0, 1000, NO()).unwrap();
    b.cov.iter().zip(&GAUSS_FLAT).for_each(|(&x, &y)| near(x, y, 1e-14));
    near(b.cov[0] * b.cov[3] - b.cov[1] * b.cov[2], GAUSS_FLAT_DET, 1e-9);
    near(b.objective, GAUSS_FLAT_OBJECTIVE, 1e-12);
    let b = gaussian_barycenter(2, &[0.0; 2], &covs[..4], &[1.0], 1e-14, 1000, NO()).unwrap();
    assert!(b.converged && b.iterations <= 1);
    b.cov.iter().zip(&covs).for_each(|(&x, &y)| near(x, y, 1e-14));
    near(b.cov[0] * b.cov[3] - b.cov[1] * b.cov[2], 2f64.powi(-26), 1e-7);
}

#[test]
fn gaussian_distance_of_singular_covariances() {
    // v v^T and w w^T: |v|^2 + |w|^2 - 2 |v w|, for v = (1, 2, 3) and w = (3, 1, -1): 14 + 11 - 2 2 = 21; v and (7, 5, 3): 14 + 83 - 52 = 45
    let outer = |v: [f64; 3]| (0..9).map(|k| v[k / 3] * v[k % 3]).collect::<Vec<f64>>();
    let s = outer([1.0, 2.0, 3.0]);
    for (w, d) in [([3.0, 1.0, -1.0], 21.0), ([7.0, 5.0, 3.0], 45.0)] {
        near(gaussian_w2(&[0.0; 3], &s, &[0.0; 3], &outer(w), NO()).unwrap().squared, d, 1e-14);
    }
    // (-1, 2, 3, 3) and (1, 0, 2, 1): 23 + 6 - 2 8 = 13.  Here rounding leaves short columns that must come last.
    let outer = |v: [f64; 4]| (0..16).map(|k| v[k / 4] * v[k % 4]).collect::<Vec<f64>>();
    let (s, t) = (outer([-1.0, 2.0, 3.0, 3.0]), outer([1.0, 0.0, 2.0, 1.0]));
    near(gaussian_w2(&[0.0; 4], &s, &[0.0; 4], &t, NO()).unwrap().squared, 13.0, 1e-14);
}

#[test]
fn unbalanced_converged_is_about_the_potentials() {
    let run = |a: &[f64], b: &[f64], c: &[f64], e: f64, tau: f64, max_iter| {
        let o = SinkhornOptions { epsilon: e, tol: 1e-9, max_iter, scaling: true };
        sinkhorn_unbalanced(a, b, c, tau, tau, &o, NO()).unwrap()
    };
    // one cell, C = 0, a = 1, b = 2, e = 1: f = -t ln P, g = -t ln(P/2) and ln P = f + g give
    // ln P = t ln 2 / (1 + 2 t), g = t ln 2 (1 + t) / (1 + 2 t)
    for (tau, good) in [(1.0, true), (100.0, true), (1e4, false), (1e5, false)] {
        let p = run(&[1.0], &[2.0], &[0.0], 1.0, tau, 10_000_000);
        let g = tau * 2f64.ln() * (1.0 + tau) / (1.0 + 2.0 * tau);
        assert_eq!(p.converged, good, "{tau:e}");
        if good {
            assert!((p.g[0] - g).abs() <= 1e-9);
        }
        // the plan does not suffer, and the rounds stop when nothing moves
        near(p.plan[0], (tau * 2f64.ln() / (1.0 + 2.0 * tau)).exp(), 1e-9);
        assert!(p.iterations < 10_000_000);
    }
    // one stiff side is enough to lose nothing: tau1 = 1e12, tau2 = 1 give g = k2 ln 2 / (1 - k1 k2) = ln 2 up to 1e-12
    let o = SinkhornOptions { epsilon: 1.0, tol: 1e-9, max_iter: 1000, scaling: true };
    let p = sinkhorn_unbalanced(&[1.0], &[2.0], &[0.0], 1e12, 1.0, &o, NO()).unwrap();
    assert!(p.converged && (p.g[0] - 2f64.ln()).abs() <= 1e-9);
    // the same problem with its sides exchanged has the same potentials; 291 rounds said `converged` for two that are 1 apart
    let (a, b, c, ct) = ([0.3, 0.7], [0.6, 0.4], [1.0, 2.0, 3.0, 5.0], [1.0, 3.0, 2.0, 5.0]);
    for (e, tau) in [(0.01, 1e15), (1.0, 1e16), (1.0, 1e17)] {
        let (p, q) = (run(&a, &b, &c, e, tau, 10_000), run(&b, &a, &ct, e, tau, 10_000));
        assert!((p.f[0] - q.g[0]).abs() > 1e-3 && !p.converged && !q.converged);
    }
    let (p, q) = (run(&a, &b, &c, 0.1, 10.0, 10_000), run(&b, &a, &ct, 0.1, 10.0, 10_000));
    assert!(p.converged && q.converged);
    for (x, y) in p.f.iter().chain(&p.g).zip(q.g.iter().chain(&q.f)) {
        assert!((x - y).abs() <= 2.1e-10);
    }
}

#[test]
fn partial_transport_beside_huge_costs() {
    let run = |a: &[f64], b: &[f64], c: &[f64], s| {
        let p = partial_transport(a, b, c, s, NO()).unwrap();
        for (i, x) in p.alpha.iter().enumerate() {
            for (j, y) in p.beta.iter().enumerate() {
                assert!(*x <= 0.0 && *y <= 0.0 && x + y + p.lambda <= c[i * b.len() + j]);
            }
        }
        assert_eq!(p.value, p.dual_value);
        p.value
    };
    for h in [1e300, 8.9e307, 9e307, f64::MAX] {
        // a line of weight 0
        assert_eq!(run(&[1.0, 0.0], &[1.0], &[1.0, h], 1.0), 1.0);
        assert_eq!(run(&[1.0], &[1.0, 0.0], &[1.0, h], 1.0), 1.0);
        assert_eq!(run(&[1.0, 0.0], &[1.0], &[1.0, -h], 1.0), 1.0);
        assert_eq!(run(&[1.0], &[1.0, 0.0], &[1.0, -h], 1.0), 1.0);
        // "forbidden" cells between lines with weight: one of the two cells of cost 1; then both, 1 + 2
        assert_eq!(run(&[1.0; 2], &[1.0; 2], &[1.0, h, h, 1.0], 1.0), 1.0);
        assert_eq!(run(&[1.0; 2], &[1.0; 2], &[1.0, h, h, 2.0], 2.0), 3.0);
    }
    // negative costs: 3 of the mass 4 to the cells -2 and -1, 2 (-2) + 1 (-1) = -5; the cell 5 is never worth its price
    assert_eq!(run(&[2.0; 2], &[2.0; 2], &[-2.0, 5.0, 5.0, -1.0], 3.0), -5.0);
    // the dual of a line without weight counts lambda = 3: 1 - 3 = -2
    let p = partial_transport(&[1.0, 0.0], &[1.0], &[3.0, 1.0], 1.0, NO()).unwrap();
    assert_eq!((p.lambda, p.alpha, p.beta), (3.0, vec![0.0, -2.0], vec![0.0]));
    let p = partial_transport(&[1.0], &[1.0, 0.0], &[3.0, 1.0], 1.0, NO()).unwrap();
    assert_eq!((p.lambda, p.alpha, p.beta), (3.0, vec![0.0], vec![0.0, -2.0]));
    // all costs 0
    assert_eq!(run(&[2.0], &[3.0], &[0.0], 1.0), 0.0);
}

#[test]
fn duals_beside_a_negative_huge_cost_without_weight() {
    // the plan must use the diagonal: 1 + 2 + 3 = 6; the last row has no weight
    let h = 1e200;
    let c = [1.0, h, h, h, 2.0, h, h, h, 3.0, -h, -h, -h];
    let p = transport(&[1.0, 1.0, 1.0, 0.0], &[1.0; 3], &c, NO()).unwrap();
    assert_eq!((p.value, p.dual_value, p.slack_violation), (6.0, 6.0, 0.0));
    assert!(p.u[..3].iter().chain(&p.v).all(|x| x.abs() < 1000.0), "{:?} {:?}", p.u, p.v);
}

#[test]
fn points_without_weight_at_the_end_of_the_range() {
    let (x, a, y) = ([1e308, -1e308], [1.0, 0.0], [1.1e308]);
    // all the mass moves by 1e307
    for (x, a, y, b) in [(&x[..], Some(&a[..]), &y[..], None), (&y, None, &x, Some(&a[..]))] {
        near(wasserstein_1d(x, a, y, b, 1.0, Cancel::never()).unwrap().distance, 1e307, 1e-14);
        near(wasserstein1_cdf(x, a, y, b, Cancel::never()).unwrap(), 1e307, 1e-14);
        let e = energy_distance(x, a, y, b, Cancel::never()).unwrap();
        near(e.squared, 2e307, 1e-14);
        near(e.distance, 2e307f64.sqrt(), 1e-14);
        assert_eq!(circular_w1(x, a, y, b, 1.5e308, Cancel::never()).unwrap().distance, y[0].max(x[0]) - x[0].min(y[0]));
    }
    // with weight on both ends, but F = G between them
    let z = [-1e308, 1e308];
    assert_eq!(wasserstein1_cdf(&z, None, &z, None, Cancel::never()).unwrap(), 0.0);
    assert_eq!(energy_distance(&z, None, &z, None, Cancel::never()).unwrap(), EnergyDistance { squared: 0.0, distance: 0.0 });
    // a length that leaves the range does so with and without a point of weight 0 on the way
    let w = Some(&[0.001, 0.999][..]);
    assert_eq!(wasserstein1_cdf(&z, w, &[1e308], None, Cancel::never()), Err(Error::Overflow));
    assert_eq!(wasserstein1_cdf(&z, w, &[0.0, 1e308], Some(&[0.0, 1.0]), Cancel::never()), Err(Error::Overflow));
    // on the circle of length 10: 1 to 9 is 2, and F - G = 1 on 8 of the 10; the points 5 and 0 have no weight
    let d = circular_w1(&[5.0, 1.0], Some(&[0.0, 1.0]), &[9.0, 0.0], Some(&[1.0, 0.0]), 10.0, Cancel::never()).unwrap();
    assert_eq!((d.cost, d.distance, d.shift), (2.0, 2.0, 1.0));
    // a projection that leaves the range, of a point without weight: (0, 0) to (3, 4) along (1, 1) / 2^(1/2) is 7 / 2^(1/2)
    let far = f64::MAX;
    for (x, a, y, b) in [
        (&[0.0, 0.0, far, far][..], Some(&[1.0, 0.0][..]), &[3.0, 4.0][..], None),
        (&[3.0, 4.0], None, &[0.0, 0.0, far, far], Some(&[1.0, 0.0][..])),
    ] {
        near(sliced(x, a, y, b, 2, &[1.0, 1.0], 1.0, NO()).unwrap().distance, 7.0 / 2f64.sqrt(), 1e-15);
    }
    // a measure with lambda = 0
    let b = barycenter_1d(&[(&[-1e308], None), (&[1e308], None)], &[1.0, 0.0], NO()).unwrap();
    assert_eq!((b.points, b.weights, b.objective), (vec![-1e308], vec![1.0], 0.0));
    let b = barycenter_1d(&[(&[1e308, 0.0], None), (&[-1.0, 3.0], None)], &[0.0, 1.0], NO()).unwrap();
    assert_eq!((b.points, b.weights, b.objective), (vec![-1.0, 3.0], vec![0.5, 0.5], 0.0));
}

#[test]
fn barycentre_on_the_line_asks_before_it_sorts() {
    let (x, asked) = ([2.0, 1.0], Cell::new(0));
    let hook = || {
        asked.set(asked.get() + 1);
        false
    };
    // three sorts of the measures, one of the breakpoints, two atoms
    barycenter_1d(&[(&x, None), (&x, None), (&x, None)], &[1.0; 3], Cancel::new(&hook)).unwrap();
    assert_eq!(asked.get(), 6);
}
