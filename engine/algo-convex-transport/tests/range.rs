//! Input at the ends of the f64 range, huge costs beside small ones, flat shapes, limits: one test for every fault that
//! the first round of reviews found.  The expected numbers are worked out in the comments.
use sagebrush_opt_transport::*;
use std::cell::Cell;

const NO: fn() -> Cancel<'static> = Cancel::never;

#[track_caller]
fn close(x: f64, y: f64) {
    assert!((x / y - 1.0).abs() <= 1e-14, "{x:e} is not {y:e}");
}

/// All permutations of 0..n.
fn permutations(n: usize) -> Vec<Vec<usize>> {
    if n == 0 {
        return vec![Vec::new()];
    }
    let mut out = Vec::new();
    for p in permutations(n - 1) {
        for k in 0..n {
            let mut q = p.clone();
            q.insert(k, n - 1);
            out.push(q);
        }
    }
    out
}

#[test]
fn subnormal_weights_and_costs() {
    for w in [1e-317, 1e-320, 5e-324] {
        let p = transport(&[w], &[w], &[1e200], NO()).unwrap();
        assert_eq!((p.mass, p.entries[0].mass, p.value, p.exact_data), (w, w, w * 1e200, true));
        let c = circular_w1(&[0.0], Some(&[w]), &[1.0], Some(&[w]), 4.0, Cancel::never()).unwrap();
        assert_eq!((c.cost, c.distance), (w, 1.0));
        // 0.3 of the smallest numbers can't be written down, the distance can
        let c = circular_w1(&[0.0], Some(&[w]), &[0.3], Some(&[w]), 4.0, Cancel::never()).unwrap();
        close(c.distance, 0.3);
        let l = wasserstein_1d(&[0.0], Some(&[w]), &[1e200], Some(&[w]), 1.0, Cancel::never()).unwrap();
        assert_eq!((l.cost, l.distance), (w * 1e200, 1e200));
        assert_eq!(quantile_coupling(&[0.0], Some(&[w]), &[1.0], Some(&[w]), Cancel::never()).unwrap().entries[0].mass, w);
        assert_eq!(partial_transport(&[w], &[w], &[1e200], w, NO()).unwrap().value, w * 1e200);
        let p = transport(&[1.0], &[1.0], &[w], NO()).unwrap();
        assert_eq!((p.value, p.dual_value, p.u[0] + p.v[0]), (w, w, w));
        let s = sliced(&[0.0], Some(&[w]), &[0.3], Some(&[w]), 1, &[1.0], 1.0, NO()).unwrap();
        close(s.distance, 0.3);
        let b = barycenter_free(&[0.0], &[w], &[(&[1.2346], &[w])], &[1.0], 1, 0.0, 9, NO()).unwrap();
        close(b.points[0], 1.2346);
    }
}

#[test]
fn two_sizes_of_forbidden_costs() {
    // 30 + 16 + 99 = 145 is the only permutation without a huge entry besides 99 + 99 + 99
    let c = [23.0, 99.0, 30.0, 5.0, 16.0, 99.0, 99.0, 1e30, 1e300];
    let one = [1.0; 3];
    let s = assignment(3, &c, NO()).unwrap();
    assert_eq!((s.value, s.perm.as_slice()), (145.0, [2, 1, 0].as_slice()));
    assert_eq!(s.u.iter().chain(&s.v).sum::<f64>(), 145.0);
    let p = transport(&one, &one, &c, NO()).unwrap();
    assert_eq!((p.value, p.dual_value, p.dual_violation, p.slack_violation), (145.0, 145.0, 0.0, 0.0));
    // two units: 5 + 30
    for (s, v) in [(2.0, 35.0), (3.0, 145.0)] {
        let p = partial_transport(&one, &one, &c, s, NO()).unwrap();
        assert_eq!((p.value, p.dual_value), (v, v));
    }

    // against all permutations; the sums of whole numbers below 100 are exact, and so is the order of the huge ones
    let all = permutations(4);
    let mut z = 7u64;
    let mut next = |n: u64| {
        z = z.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (z >> 33) % n
    };
    for (big, less) in [(1e300, 1e30), (1e300, 1e100), (1e200, 1e50), (1e100, 1e50), (1e60, 1e30), (1e18, 1e12)] {
        for _ in 0..150 {
            let c: Vec<f64> = (0..16)
                .map(|_| match next(20) {
                    0..=2 => big,
                    3..=8 => less,
                    _ => next(100) as f64,
                })
                .collect();
            // (count of `big`, count of `less`, rest) in lexicographic order
            let cost = |p: &[usize]| {
                let at = |i: usize| c[4 * i + p[i]];
                let small: f64 = (0..4).map(at).filter(|x| *x < 100.0).sum();
                ((0..4).filter(|&i| at(i) == big).count(), (0..4).filter(|&i| at(i) == less).count(), small as i64)
            };
            let s = assignment(4, &c, NO()).unwrap();
            assert_eq!(cost(&s.perm), all.iter().map(|p| cost(p)).min().unwrap(), "{c:?}");
            let q = transport(&[1.0; 4], &[1.0; 4], &c, NO()).unwrap();
            let used = q.entries.iter().fold(1.0, |t: f64, e| t.max(c[4 * e.i + e.j]));
            assert!(q.dual_violation.max(q.slack_violation) <= 1e-13 * used, "{c:?}");
            assert!((q.value - q.dual_value).abs() <= 1e-13 * used, "{c:?}");
        }
    }
}

#[test]
fn the_whole_range_of_costs() {
    // 1e300 can't be avoided (row 0).  The rest is decided at the other end: 0 + 1e-300 against 3e-300 + 0 (twice)
    let c = [1e300, 1e300, 1e300, 0.0, 3e-300, 3e-300, 0.0, 1e-300, 1e300];
    let s = assignment(3, &c, NO()).unwrap();
    assert_eq!((s.value, s.perm.as_slice()), (1e300, [2, 0, 1].as_slice()));
    // the same with negative ones: -1e300 is taken, then -2e-300 - 1e-300 = -3e-300 beats -5e-301 - 2e-300
    let c = [-1e300, 0.0, 0.0, 0.0, -2e-300, -2e-300, 0.0, -5e-301, -1e-300];
    assert_eq!(assignment(3, &c, NO()).unwrap().perm, [0, 1, 2]);
    // about 200 bits: 1 + 2^-150 against 1 + 2^-149, beside an unavoidable 2^40
    let (a, b, d) = (2f64.powi(-150), 2f64.powi(-149), 2f64.powi(40));
    assert_eq!(assignment(3, &[d, d, d, 1.0, b, d, a, 1.0, d], NO()).unwrap().perm, [2, 1, 0]);
    // costs were never rounded: only weights decide on `exact_data`
    let p = transport(&[1.0, 1.0], &[1.0, 1.0], &[1e300, 1e300, 0.1, 1e-300], NO()).unwrap();
    assert_eq!((p.exact_data, p.permutation), (true, Some(vec![0, 1])));
}

#[test]
fn small_duals_beside_one_forbidden_cost() {
    for far in [1e6, 1e9, 1e15, 1e18, 1e27, 1e300] {
        let p = transport(&[1.0; 2], &[1.0; 2], &[8.0, 2.0, 1.0, far], NO()).unwrap();
        assert_eq!((p.value, p.dual_value, p.dual_violation, p.slack_violation), (3.0, 3.0, 0.0, 0.0), "{far:e}");
        assert!(p.u.iter().chain(&p.v).all(|x| x.abs() <= 100.0));
        // decimal costs: 0.2 + 0.1, everything to 1e-15
        let p = transport(&[1.0; 2], &[1.0; 2], &[0.8, 0.2, 0.1, far], NO()).unwrap();
        assert!((p.dual_value - 0.3).abs() < 1e-14 && p.dual_violation < 1e-14 && p.slack_violation < 1e-14);
    }
}

#[test]
fn forbidden_beside_negative_costs() {
    // the identity costs 0; the cycle -5 - 5 + 1e18 must stay dear when the huge cost is lowered for the duals
    let far = 1e18;
    let c = [0.0, -5.0, far, far, 0.0, -5.0, far, far, 0.0];
    for p in permutations(3) {
        for q in permutations(3) {
            let d: Vec<f64> = (0..9).map(|k| c[3 * p[k / 3] + q[k % 3]]).collect();
            let r = transport(&[1.0; 3], &[1.0; 3], &d, NO()).unwrap();
            assert_eq!((r.value, r.dual_value, r.dual_violation), (0.0, 0.0, 0.0));
            assert!(r.u.iter().chain(&r.v).all(|x| x.abs() < 1e3));
        }
    }
}

#[test]
fn few_rows_and_many_columns() {
    // one plan only; with the quadratic start this took minutes
    let m = 300_000;
    let c: Vec<f64> = (0..m).map(|j| (j % 7) as f64).collect();
    let (one, w) = (vec![m as f64], vec![1.0; m]);
    let p = transport(&one, &w, &c, NO()).unwrap();
    assert_eq!((p.entries.len(), p.value), (m, c.iter().sum::<f64>()));
    assert_eq!(transport(&w, &one, &c, NO()).unwrap().value, p.value);
    // the hook is asked at least once in 2^16 cells, also at the start
    let asked = Cell::new(0);
    let hook = || {
        asked.set(asked.get() + 1);
        false
    };
    transport(&one, &w, &c, Cancel::new(&hook)).unwrap();
    assert!(asked.get() > m / (1 << 16), "{}", asked.get());
}

#[test]
fn clouds_are_cancelled_at_once() {
    // 400 million costs for the first pass
    let n = 20_000;
    let (x, a) = ((0..n).map(|i| i as f64).collect::<Vec<_>>(), vec![1.0; n]);
    let o = SinkhornOptions::new(1.0);
    let hook = || true;
    let t = std::time::Instant::now();
    let e = sinkhorn_points(&x, &x, 1, 1.5, &a, &a, &o, Cancel::new(&hook)).unwrap_err();
    assert_eq!(e, Error::Cancelled);
    let e = sinkhorn_divergence_points(&x, &x, 1, 1.5, &a, &a, &o, Cancel::new(&hook)).unwrap_err();
    assert_eq!(e, Error::Cancelled);
    assert!(t.elapsed().as_secs_f64() < 1.0);
}

#[test]
fn total_mass_above_the_range() {
    let w = [1.7e308; 2];
    let (x, y) = ([0.0, 0.0], [1e-10, 1e-10]);
    let (a, b) = (Some(&w[..]), Some(&w[..]));
    assert_eq!(wasserstein_1d(&x, a, &y, b, 1.0, Cancel::never()), Err(Error::Overflow));
    assert_eq!(wasserstein1_cdf(&x, a, &y, b, Cancel::never()), Err(Error::Overflow));
    assert_eq!(circular_w1(&x, a, &y, b, 1.0, Cancel::never()), Err(Error::Overflow));
    assert_eq!(quantile_coupling(&x, a, &y, b, Cancel::never()), Err(Error::Overflow));
    assert_eq!(sliced(&x, a, &y, b, 1, &[1.0], 1.0, NO()), Err(Error::Overflow));
    assert_eq!(transport_points(&x, &y, 1, 1.0, &w, &w, NO()).unwrap_err(), Error::Overflow);
    let m: [(&[f64], &[f64]); 1] = [(&y, &w)];
    assert_eq!(barycenter_free(&x, &w, &m, &[1.0], 1, 0.0, 9, NO()).unwrap_err(), Error::Overflow);
}

#[test]
fn distances_whose_powers_leave_the_range() {
    let half = [0.5; 2];
    // sorted: 0 -> 2, 1 -> 3 (times the unit), both by 2 units; the other plan has 3 and 1
    for (t, p) in [(1e-4, 100.0), (1e-7, 50.0), (1e-170, 2.0), (1e-300, 1.0)] {
        let (x, y) = ([0.0, t], [2.0 * t, 3.0 * t]);
        let r = transport_points(&x, &y, 1, p, &half, &half, NO()).unwrap();
        close(r.distance, 2.0 * t);
        // (for p = 1 both plans cost the same)
        assert!(p == 1.0 || r.plan.permutation == Some(vec![0, 1]));
        close(sliced(&x, None, &y, None, 1, &[1.0], p, NO()).unwrap().distance, 2.0 * t);
        close(wasserstein_1d(&x, None, &y, None, p, Cancel::never()).unwrap().distance, 2.0 * t);
    }
    // costs of 1e-290: below the threshold of the second way, but still numbers: the certificate is in their unit
    let r = transport_points(&[0.0, 1e-145], &[2e-145, 3e-145], 1, 2.0, &half, &half, NO()).unwrap();
    close(r.distance, 2e-145);
    close(r.plan.value, 4e-290);
    close(r.plan.dual_value, 4e-290);
    assert!(r.plan.dual_violation < 1e-304 && r.plan.slack_violation < 1e-304);
    // a third pair far away, at distance 0: its powers are in the range, those that count are not
    let (x, y) = ([0.0, 1e-4, 100.0], [2e-4, 3e-4, 100.0]);
    let r = transport_points(&x, &y, 1, 100.0, &[1.0; 3], &[1.0; 3], NO()).unwrap();
    close(r.distance, 2e-4 * (2.0f64 / 3.0).powf(0.01));
    // means only: 3e-170; covariances only: 4e-320 = (2e-160)^2
    close(gaussian_w2(&[0.0], &[1.0], &[3e-170], &[1.0], NO()).unwrap().distance, 3e-170);
    let g = gaussian_w2(&[0.0], &[0.0], &[0.0], &[4e-320], NO()).unwrap();
    assert!((g.distance / 2e-160 - 1.0).abs() < 1e-3); // (4e-320 itself has 4 digits)
    // 1e308 (1.2, 1.1; 1.1, 1.2) against 1e308 I: roots of 2.3 and 0.1 against 1
    let b = 1e308;
    let g = gaussian_w2(&[0.0; 2], &[1.2 * b, 1.1 * b, 1.1 * b, 1.2 * b], &[0.0; 2], &[b, 0.0, 0.0, b], NO()).unwrap();
    let want = (2.3f64.sqrt() - 1.0).powi(2) + (0.1f64.sqrt() - 1.0).powi(2);
    assert!((g.squared / b / want - 1.0).abs() < 1e-13);
    // energy: |F - G| = 9e-21 / (1 + 1e-20) on a length of 1e-300: sqrt(2) 9e-21 1e-150
    let e = energy_distance(&[0.0, 1e-300], Some(&[1.0, 1e-20]), &[0.0, 1e-300], Some(&[1.0, 1e-21]), Cancel::never()).unwrap();
    assert!((e.distance / (2f64.sqrt() * 9e-171) - 1.0).abs() < 1e-9);
}

#[test]
fn gromov_and_free_barycentre_at_any_size() {
    // two points at distance q against two at distance 3 q: every plan along a permutation has E = 2 (2 q)^2 / 4 M^2
    let half = [0.5; 2];
    for (q, w) in [(1.0, 0.5), (1e-170, 0.5), (1.0, 5e-171), (1e-170, 5e-171), (1e120, 0.5), (1.0, 1e120)] {
        let r = gromov_wasserstein(&[0.0, q, q, 0.0], &[0.0, 3.0 * q, 3.0 * q, 0.0], &[w; 2], &[w; 2], None, 1e-12, 50, NO());
        let r = r.unwrap();
        close(r.distance, 2f64.sqrt() * q);
        assert!(r.converged && r.plan.iter().all(|&t| t == 0.0 || t == w));
    }
    // mass 3 against mass 1: value and gap 9 times as large (E is quadratic), the distance the same
    let run = |w: f64, rounds| {
        gromov_wasserstein(&[0.0, 1.0, 1.0, 1.0], &[0.0, 3.0, 3.0, 1.0], &[w; 2], &[w; 2], None, 1e-12, rounds, NO()).unwrap()
    };
    for rounds in [0, 50] {
        let (r, s) = (run(0.5, rounds), run(1.5, rounds));
        close(s.value, 9.0 * r.value);
        close(s.distance, r.distance);
        assert!((s.gap - 9.0 * r.gap).abs() < 1e-14 && (rounds > 0 || r.gap > 0.1));
        r.plan.iter().zip(&s.plan).for_each(|(x, y)| assert!((y - 3.0 * x).abs() < 1e-15));
    }
    for t in [1.0, 1e-170, 1e150] {
        let m: [(&[f64], &[f64]); 1] = [(&[3.0 * t, 5.0 * t], &half)];
        let b = barycenter_free(&[0.0, t], &half, &m, &[1.0], 1, 0.0, 9, NO()).unwrap();
        close(b.points[0], 3.0 * t);
        close(b.points[1], 5.0 * t);
    }
}

#[test]
fn rescaled_equal_weights_stay_equal() {
    // the sums differ by 4.6e-10 of themselves
    let (a, b) = ([0.7890383764442865; 11], [0.7890383768121019; 11]);
    let c: Vec<f64> = (0..121).map(|k| ((k * k * 31) % 97) as f64).collect();
    let p = transport(&a, &b, &c, NO()).unwrap();
    assert_eq!(p.entries.len(), 11);
    assert!(p.permutation.is_some() && !p.exact_data);
    assert!(p.entries.iter().all(|e| e.mass == a[0]));
}

#[test]
fn unbalanced_with_almost_no_mass_left() {
    // tau = 1e-3, e = 1, mass 1e4: P is about exp(-C) and costs next to nothing; 1e-3 KL(0 | 1e4) = 10, twice
    let o = SinkhornOptions::new(1.0);
    for c in [700.0, 740.0, 744.0, 748.0] {
        let p = sinkhorn_unbalanced(&[1e4], &[1e4], &[c], 1e-3, 1e-3, &o, NO()).unwrap();
        close(p.objective, 20.0);
        close(p.dual_objective, 20.0);
    }
    // one cell: ln P (e + tau1 + tau2) = tau1 ln a + tau2 ln b - C, and the minimum is tau1 a + tau2 b - P (e + tau1 + tau2).
    // Here P / a is above the range of f64.
    let p = sinkhorn_unbalanced(&[1e-310], &[1.0], &[0.0], 1e-3, 1e-3, &SinkhornOptions { tol: 1e-14, ..o }, NO()).unwrap();
    let mass = (1e-3 * 1e-310f64.ln() / 1.002).exp();
    // (f is known to tol e (1 + e/tau2) = 1e-11, SPEC.md)
    assert!((p.mass / mass - 1.0).abs() < 1e-11);
    for x in [p.objective, p.dual_objective] {
        assert!((x - (1e-3 - 1.002 * mass)).abs() < 1e-13);
    }
}

#[test]
fn rounds_are_counted() {
    for scaling in [true, false] {
        for max_iter in 1..12 {
            let o = SinkhornOptions { epsilon: 0.05, tol: 1e-15, max_iter, scaling };
            let p = sinkhorn(&[0.3, 0.7], &[0.6, 0.4], &[0.0, 1.0, 1.3, 0.0], &o, NO()).unwrap();
            assert!(p.iterations <= max_iter);
        }
    }
}
