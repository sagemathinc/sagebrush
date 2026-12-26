//! One test for every fault of the second round of reviews, and for the same faults found elsewhere.  The expected
//! numbers are worked out in the comments.
use sagebrush_opt_transport::*;
use std::cell::Cell;

const NO: fn() -> Cancel<'static> = Cancel::never;
const HALF: [f64; 2] = [0.5; 2];

#[track_caller]
fn close(x: f64, y: f64) {
    assert!(x.is_finite() && (x / y - 1.0).abs() <= 1e-14, "{x:e} is not {y:e}");
}

#[test]
fn gromov_beside_unused_and_matched_huge_costs() {
    // distance 1 against distance 3: E = 2 (3 - 1)^2 / 4 = 2; the third point has no mass
    for t in [0.0, 1e160, 1e162, 1e170, 1e300] {
        let c = [0.0, 1.0, t, 1.0, 0.0, t, t, t, 0.0];
        for start in [None, Some(&[0.5, 0.0, 0.0, 0.5, 0.0, 0.0][..])] {
            let r = gromov_wasserstein(&c, &[0.0, 3.0, 3.0, 0.0], &[0.5, 0.5, 0.0], &HALF, start, 1e-9, 50, NO()).unwrap();
            close(r.value, 2.0);
            close(r.distance, 2f64.sqrt());
            assert!(r.converged && r.plan.len() == 6 && r.plan[4..] == [0.0, 0.0]);
        }
        // the same with the sides exchanged
        let r = gromov_wasserstein(&[0.0, 3.0, 3.0, 0.0], &c, &HALF, &[0.5, 0.5, 0.0], None, 1e-9, 50, NO()).unwrap();
        close(r.distance, 2f64.sqrt());
        assert!(r.plan.len() == 6 && r.plan[2] == 0.0 && r.plan[5] == 0.0);
    }
    // huge costs with mass that match exactly leave the small differences: 2 (3 - 1)^2 / 9 = 8/9, for mass 3e10 times 9e20
    for t in [1e10, 1e170] {
        let c = |q: f64| [0.0, q, t, q, 0.0, t, t, t, 0.0];
        let w = 1e10;
        let id = [w, 0.0, 0.0, 0.0, w, 0.0, 0.0, 0.0, w];
        let r = gromov_wasserstein(&c(1.0), &c(3.0), &[w; 3], &[w; 3], Some(&id), 1e-9, 50, NO()).unwrap();
        assert_eq!(r.plan, id);
        close(r.value, 8e20);
        close(r.distance, 8f64.sqrt() / 3.0);
    }
}

#[test]
fn free_barycentre_beside_huge_points() {
    // one measure on 3 and 7: found after one step, value 0
    let run = |x: &[f64], a: &[f64], m: &[(&[f64], &[f64])], l: &[f64], d| {
        let b = barycenter_free(x, a, m, l, d, 0.0, 50, NO()).unwrap();
        assert!(b.converged && b.iterations >= 1 && b.objective == 0.0);
        b.points
    };
    for t in [1e10, 1e162, 1e170, 1e300] {
        let y: (&[f64], &[f64]) = (&[3.0, 7.0], &HALF);
        // a point of weight 0 in the measure, in the start, and a measure with lambda = 0
        assert_eq!(run(&[0.0, 1.0], &HALF, &[(&[3.0, 7.0, t], &[0.5, 0.5, 0.0])], &[1.0], 1), [3.0, 7.0]);
        assert_eq!(run(&[t, 0.0, 1.0], &[0.0, 0.5, 0.5], &[y], &[1.0], 1), [t, 3.0, 7.0]);
        assert_eq!(run(&[0.0, 1.0], &HALF, &[y, (&[t, -t], &HALF)], &[1.0, 0.0], 1), [3.0, 7.0]);
        // a common first coordinate
        assert_eq!(run(&[t, 0.0, t, 1.0], &HALF, &[(&[t, 3.0, t, 7.0], &HALF)], &[1.0], 2), [t, 3.0, t, 7.0]);
        // a first coordinate that decides the plan and then leaves small distances
        assert_eq!(run(&[0.0, 0.0, t, 0.0], &HALF, &[(&[0.0, 3.0, t, 7.0], &HALF)], &[1.0], 2), [0.0, 3.0, t, 7.0]);
    }
    // that case before the first step: (9 + 49)/2
    for t in [1e10, 1e170] {
        let m: [(&[f64], &[f64]); 1] = [(&[0.0, 3.0, t, 7.0], &HALF)];
        close(barycenter_free(&[0.0, 0.0, t, 0.0], &HALF, &m, &[1.0], 2, 0.0, 0, NO()).unwrap().objective, 29.0);
    }
    // points at 1 and 5 with weights 1 : 3, start at 0: 4, and 1/4 9 + 3/4 1 = 3, at every size
    for t in [1e-150, 1.0, 1e150] {
        let m: [(&[f64], &[f64]); 2] = [(&[1.0 * t], &[1.0]), (&[5.0 * t], &[1.0])];
        let b = barycenter_free(&[0.0], &[1.0], &m, &[1.0, 3.0], 1, 0.0, 50, NO()).unwrap();
        close(b.points[0], 4.0 * t);
        close(b.objective, 3.0 * t * t);
    }
}

#[test]
fn free_barycentre_stops_by_tol() {
    // from 0 to 4 as above: the objective falls from 1/4 1 + 3/4 25 = 19 to 3, that is by 0.8421 of itself
    let m: [(&[f64], &[f64]); 2] = [(&[1.0], &[1.0]), (&[5.0], &[1.0])];
    for (tol, stop) in [(0.843, true), (0.842, false)] {
        let b = barycenter_free(&[0.0], &[1.0], &m, &[1.0, 3.0], 1, tol, 1, NO()).unwrap();
        assert_eq!((b.converged, b.iterations), (stop, 1));
    }
}

#[test]
fn other_barycentres_beside_unused_huge_data() {
    // fixed support: K (b / K^T 1) as in tests/values.rs, with a third column of weight 0 and a second measure with lambda = 0
    let o = SinkhornOptions { epsilon: 1.0, tol: 1e-14, max_iter: 1000, scaling: true };
    let t = 1e300;
    let far = [t, -t, t, t];
    let b = barycenter_fixed(2, &[&[0.0, 1.0, t, 1.0, 0.0, -t], &far], &[&[0.75, 0.25, 0.0], &HALF], &[1.0, 0.0], &o, NO());
    let q = 1.0 / (1.0 + (-1f64).exp());
    close(b.unwrap().weights[0], 0.75 * q + 0.25 * (1.0 - q));
    // Gaussians in one dimension: S = (sum lambda_s sigma_s)^2 = ((1 + 3)/2)^2 = 4, beside a covariance 1e300 with lambda = 0;
    // the objective: (2 - 1)^2 = 1
    for t in [1e-300, 1.0, 1e160, 1e300] {
        let g = gaussian_barycenter(1, &[0.0; 3], &[1.0, 9.0, t], &[1.0, 1.0, 0.0], 1e-14, 100, NO()).unwrap();
        close(g.cov[0], 4.0);
        close(g.objective, 1.0);
        assert!(g.converged);
    }
    // the same 1e100 times larger
    let g = gaussian_barycenter(1, &[0.0; 2], &[1e100, 9e100], &[1.0, 1.0], 1e-14, 100, NO()).unwrap();
    close(g.cov[0], 4e100);
    close(g.objective, 1e100);
    // a huge covariance with a tiny lambda counts as much as the other: (1e-100 1 + 1 1e-100)^2
    let g = gaussian_barycenter(1, &[0.0; 2], &[1.0, 1e-200], &[1e-100, 1.0], 1e-14, 100, NO()).unwrap();
    assert!((g.cov[0] / 4e-200 - 1.0).abs() < 1e-13);
}

#[test]
fn every_pass_over_the_cells_asks() {
    let asked = Cell::new(0);
    let hook = || {
        asked.set(asked.get() + 1);
        false
    };
    // a row has 2^14 cells: one question for each in every pass
    let (n, m) = (6, 1 << 14);
    let c: Vec<f64> = (0..n * m).map(|k| (k * 7919 % 1009) as f64 / 1009.0).collect();
    let (a, b) = (vec![1.0 / n as f64; n], vec![1.0 / m as f64; m]);
    // range, two halves of the one round, the plan
    let o = SinkhornOptions { epsilon: 0.5, tol: 1e-3, max_iter: 1, scaling: false };
    sinkhorn_unbalanced(&a, &b, &c, 1.0, 1.0, &o, Cancel::new(&hook)).unwrap();
    assert!(asked.get() >= 4 * n, "{}", asked.get());
    // and it stops in the last one
    let left = Cell::new(3 * n + 2);
    let stop = || {
        left.set(left.get() - 1);
        left.get() == 0
    };
    assert_eq!(sinkhorn_unbalanced(&a, &b, &c, 1.0, 1.0, &o, Cancel::new(&stop)).unwrap_err(), Error::Cancelled);
    // `sinkhorn`: range, two halves of the round in logarithms, the kernel, one round with it, two halves of the test, three
    // passes at the end
    asked.set(0);
    let o = SinkhornOptions { max_iter: 3, tol: 0.0, ..o };
    let r = sinkhorn(&a, &b, &c, &o, Cancel::new(&hook)).unwrap();
    assert!(r.iterations == 3 && asked.get() >= 10 * n, "{}", asked.get());
    // `transport` with equal costs, so without a pivot.  Six passes ask at every row: size of the numbers, largest cost, start,
    // last search, costs in use, violations.  The first search asks at every block, the start also at the first rows that
    // still have 2^13 open columns: n / 2 of them.
    let n = 60;
    asked.set(0);
    transport(&vec![1.0 / n as f64; n], &b, &vec![1.0; n * m], Cancel::new(&hook)).unwrap();
    let blocks = n * m / (((n * m) as f64).sqrt() as usize);
    assert!(asked.get() >= 6 * n + blocks + n / 2, "{}", asked.get());
}

#[test]
fn costs_of_the_line_inside_the_range() {
    for (y, w, p, cost) in [
        (1e155, 1e-10, 2.0, 1e300),
        (1e-165, 1e100, 2.0, 1e-230),
        (1e100, 1e-120, 4.0, 1e280),
        (1e210, 1e-100, 1.5, 1e215),
        (1e-210, 1e100, 1.5, 1e-215),
        (1e300, 1e-300, 1.0, 1.0),
    ] {
        // also when one side has no weights
        for b in [Some(&[w / 2.0, w / 2.0][..]), None] {
            let d = wasserstein_1d(&[0.0], Some(&[w]), &[y, y], b, p, Cancel::never()).unwrap();
            assert!((d.cost / cost - 1.0).abs() < 1e-12, "{:e} {cost:e}", d.cost);
            assert_eq!(d.distance, y);
        }
    }
    // 2^-60 of the mass moves by 2^520: 2^-60 2^1040 = 2^980
    let (a, y) = ([1.0, 2f64.powi(-60)], 2f64.powi(520));
    let d = sliced(&[0.0, y], Some(&a), &[0.0], None, 1, &[1.0], 2.0, NO()).unwrap();
    close(d.per_direction[0], 2f64.powi(980));
    close(d.cost, 2f64.powi(980));
    close(d.distance, 2f64.powi(490));
    // a third of the smallest number is 0 in f64, the cost is not
    let w = Some(&[5e-324][..]);
    close(wasserstein_1d(&[0.0], w, &[1e300; 3], None, 1.0, Cancel::never()).unwrap().cost, 5e-324 * 1e300);
    let (y, far) = ([1e299, 2e299, 4e299], 7e299 / 3.0);
    close(wasserstein_1d(&[0.0], w, &y, None, 1.0, Cancel::never()).unwrap().cost, 5e-324 * far);
    close(circular_w1(&[0.0], w, &y, None, 1e301, Cancel::never()).unwrap().cost, 5e-324 * far);
}

#[test]
fn a_mean_is_not_above_the_largest_term() {
    // f64::MAX to 0, six masses: the distance is f64::MAX, whatever the rounding of the weights is
    let mut z = 1u64;
    for _ in 0..500 {
        let mut b = [0.0; 6];
        for b in &mut b {
            z = z.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            *b = (z >> 11) as f64 / 2f64.powi(56);
        }
        let a = [b.iter().sum::<f64>()];
        let r = transport_points(&[f64::MAX], &[0.0; 6], 1, 1.0, &a, &b, NO()).unwrap();
        close(r.distance, f64::MAX);
        close(r.plan.value, a[0] * f64::MAX);
        close(wasserstein_1d(&[f64::MAX], Some(&a), &[0.0; 6], Some(&b), 1.0, Cancel::never()).unwrap().distance, f64::MAX);
    }
}

#[test]
fn no_entries_of_mass_zero() {
    let (a, b) = ([1e-310, 1e-310, 5e-324], [1.00000000000005e-310; 2]);
    let c = [0.0, 1.0, 1.0, 0.0, 0.0, 0.5];
    let p = transport(&a, &b, &c, NO()).unwrap();
    assert!(p.entries.len() >= 2 && p.entries.iter().all(|e| e.mass > 0.0));
    let p = partial_transport(&[5e-324], &[1e-310, 1e-310], &[1.0, 2.0], 5e-324, NO()).unwrap();
    assert!(p.entries.iter().all(|e| e.mass > 0.0));
    // a third of the smallest number
    let w = Some(&[5e-324][..]);
    assert!(quantile_coupling(&[0.0], w, &[1.0, 2.0, 3.0], None, Cancel::never()).unwrap().entries.iter().all(|e| e.mass > 0.0));
    let b = barycenter_1d(&[(&[0.0], w), (&[1.0, 2.0, 3.0], None)], &[1.0, 1.0], NO()).unwrap();
    assert!(b.points.len() == b.weights.len() && b.weights.iter().all(|&w| w > 0.0));
}

#[test]
fn converged_is_what_the_marginal_error_says() {
    let c = [0.0, 1.0, 1.0, 0.3];
    for tol in [0.0, 1e-300, 1e-16] {
        let o = SinkhornOptions { epsilon: 1.0, tol, max_iter: 1000, scaling: true };
        let p = sinkhorn(&[0.3, 0.7], &[0.4, 0.6], &c, &o, NO()).unwrap();
        assert!(p.converged && p.iterations < 1000 && p.marginal_error <= 2f64.powi(-50));
        let d = sinkhorn_divergence_points(&[0.0, 1.0], &[0.5, 3.0], 1, 2.0, &[0.3, 0.7], &[0.4, 0.6], &o, NO());
        assert!(d.unwrap().converged);
    }
    for max_iter in 1..30 {
        let o = SinkhornOptions { epsilon: 0.3, tol: 1e-6, max_iter, scaling: false };
        let p = sinkhorn(&[0.6, 1.4], &[0.8, 1.2], &c, &o, NO()).unwrap();
        assert_eq!(p.converged, p.marginal_error <= 2e-6);
    }
}

#[test]
fn divergence_of_almost_equal_masses() {
    // all the mass at one place, 100 and 100 (1 + 9e-10)
    let o = SinkhornOptions { epsilon: 1.0, tol: 1e-12, max_iter: 1000, scaling: true };
    let (a, b) = ([100.0], [100.0 * (1.0 + 9e-10)]);
    let s = sinkhorn_divergence_points(&[0.0], &[0.0], 1, 2.0, &a, &b, &o, NO()).unwrap();
    assert!(s.value.abs() < 1e-11, "{:e}", s.value);
    let s = sinkhorn_divergence(&a, &b, &[0.0], &[0.0], &[0.0], &o, NO()).unwrap();
    assert!(s.value.abs() < 1e-11, "{:e}", s.value);
}

#[test]
fn a_best_value_in_the_range_with_other_costs_at_its_end() {
    // SPEC.md, section 2: refused, not answered wrongly
    let c = |t: f64| [-t, t, 0.0, 0.0];
    assert_eq!(assignment(2, &c(1e308), NO()).unwrap_err(), Error::Overflow);
    assert_eq!(assignment(2, &c(4e307), NO()).unwrap().value, -4e307);
}

#[test]
fn duals_of_points_that_coincide_beside_tiny_distances() {
    // the squares are 0 in f64; the plan crosses and costs nothing, and so do the duals
    let r = transport_points(&[0.0, 1e-200], &[1e-200, 0.0], 1, 2.0, &HALF, &HALF, NO()).unwrap();
    assert_eq!((r.distance, r.plan.value, r.plan.dual_value), (0.0, 0.0, 0.0));
    assert_eq!((r.plan.permutation, r.plan.dual_violation, r.plan.slack_violation), (Some(vec![1, 0]), 0.0, 0.0));
}
