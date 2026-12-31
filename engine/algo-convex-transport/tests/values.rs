//! Fixed numbers for every public function and every output field.  They come from check/values.py (second methods in
//! rational or 50-digit arithmetic), or are worked out in the comment beside them.
#[allow(dead_code)]
mod reference;
use reference::*;
use sagebrush_opt_transport::*;

const NO: fn() -> Cancel<'static> = Cancel::never;

#[track_caller]
fn near(x: f64, y: f64, tol: f64) {
    assert!((x - y).abs() <= tol * y.abs().max(1.0), "{x:e} is not {y:e}");
}

#[track_caller]
fn all_near(x: &[f64], y: &[f64], tol: f64) {
    assert_eq!(x.len(), y.len());
    x.iter().zip(y).for_each(|(&x, &y)| near(x, y, tol));
}

fn flat(e: &[Entry]) -> Vec<f64> {
    e.iter().flat_map(|e| [e.i as f64, e.j as f64, e.mass]).collect()
}

const A: [f64; 4] = [3.0, 5.0, 4.0, 0.0];
const B: [f64; 4] = [4.0, 0.0, 6.0, 2.0];
const C: [f64; 16] = [7.0, 1.0, 3.0, 9.0, 2.0, 5.0, 8.0, 4.0, 6.0, 2.0, 5.0, 11.0, 3.0, 1.0, 4.0, 2.0];
const X2: [f64; 6] = [0.0, 0.0, 3.0, 4.0, 1.0, -2.0];
const Y2: [f64; 4] = [1.0, 1.0, -2.0, 0.5];
const W: [f64; 3] = [0.25, 0.25, 0.5];
const Z: [f64; 2] = [0.625, 0.375];
const X1: [f64; 4] = [0.0, 2.5, 1.0, -3.0];
const XA: [f64; 4] = [0.125, 0.375, 0.25, 0.25];
const Y1: [f64; 3] = [4.0, -1.0, 0.5];
const YA: [f64; 3] = [0.5, 0.125, 0.375];

#[test]
fn exact_plan() {
    let p = transport(&A, &B, &C, NO()).unwrap();
    assert_eq!(flat(&p.entries), OT_ENTRIES);
    assert_eq!(p.u, OT_U);
    assert_eq!(p.v, OT_V);
    assert_eq!((p.value, p.dual_value, p.mass), (OT_VALUE, OT_VALUE, 12.0));
    assert_eq!((p.dual_violation, p.slack_violation), (0.0, 0.0));
    assert!(p.exact_data && p.permutation.is_none());
    // the same in thirds: rounded weights, so not "exact data"; the violations are of rounding size, not zero
    let third: Vec<f64> = C.iter().map(|x| x / 3.0).collect();
    let q = transport(&[0.1, 0.2, 0.7, 0.0], &[0.3, 0.3, 0.0, 0.4], &third, NO()).unwrap();
    assert!(q.dual_violation <= 1e-15 && q.slack_violation <= 1e-15);
    near(q.value, q.dual_value, 1e-15);
    // b is rescaled to the sum of a within 1e-9: not exact any more
    let r = transport(&[1.0], &[1.0 + 1e-10], &[2.0], NO()).unwrap();
    assert!(!r.exact_data);
    assert_eq!((r.value, r.entries[0].mass), (2.0, 1.0));
}

#[test]
fn pivots_and_permutation() {
    // the start takes row 0 -> column 0 (cost 0), so one pivot at least is needed: 0 + 10 against 1 + 1
    let p = transport(&[2.0, 2.0], &[2.0, 2.0], &[0.0, 1.0, 1.0, 10.0], NO()).unwrap();
    assert!(p.pivots >= 1);
    assert_eq!((p.value, p.permutation), (4.0, Some(vec![1, 0])));
    let q = transport_int(&[2, 2], &[2, 2], &[0, 1, 1, 10], NO()).unwrap();
    assert!(q.pivots >= 1);
    // n = m = 3: 1 + 2 + 2 = 5 (the other five sums: 4+0+2=6? no: rows (4,1,3),(2,0,5),(3,2,2): 6, 11, 5, 9, 6, 6)
    let s = assignment(3, &[4.0, 1.0, 3.0, 2.0, 0.0, 5.0, 3.0, 2.0, 2.0], NO()).unwrap();
    assert_eq!((s.value, s.perm.as_slice()), (5.0, [1, 0, 2].as_slice()));
    assert_eq!(s.u.iter().sum::<f64>() + s.v.iter().sum::<f64>(), 5.0);
    assert_eq!(s.u[0], 0.0);
}

#[test]
fn exact_plan_in_integers() {
    let big = 1i64 << 40;
    let c: Vec<i64> = C.iter().map(|&x| x as i64 * big + 1).collect();
    let p = transport_int(&[3, 5, 4, 0], &[4, 0, 6, 2], &c, NO()).unwrap();
    // every cost is c 2^40 + 1, the mass is 12
    assert_eq!(p.value, 44 * big as i128 + 12);
    assert_eq!(p.entries, [(0, 2, 3), (1, 0, 3), (1, 3, 2), (2, 0, 1), (2, 2, 3)]);
    assert_eq!(p.u, OT_U.map(|x| x as i128 * big as i128));
    assert_eq!(p.v, OT_V.map(|x| x as i128 * big as i128 + 1));
    // a mass of 2^62 and a cost of 2^62
    let q = transport_int(&[1 << 62], &[1 << 62], &[1 << 62], NO()).unwrap();
    assert_eq!(q.value, 1 << 124);
}

#[test]
fn forbidden_costs() {
    // 1e300 on the diagonal pushes the other costs off the integer grid; capped, all is exact again
    let c = [1e300, 1.0, 2.0, 1.0, 1e300, 3.0, 5.0, 4.0, 1e300];
    let p = transport(&[1.0, 1.0, 1.0], &[1.0, 1.0, 1.0], &c, NO()).unwrap();
    // the two permutations without a fixed point: 1 + 3 + 5 = 9 and 2 + 1 + 4 = 7
    assert_eq!((p.value, p.dual_value, p.exact_data), (7.0, 7.0, true));
    assert!(p.dual_violation == 0.0 && p.slack_violation == 0.0);
}

#[test]
fn plane() {
    for (p, c, w) in [
        (1.0, PLANE_COST_1, PLANE_1),
        (2.0, PLANE_COST_2, PLANE_2),
        (3.0, PLANE_COST_3, PLANE_3),
        (1.5, PLANE_COST_15, PLANE_15),
    ] {
        all_near(&cost_matrix(&X2, &Y2, 2, p, Cancel::never()).unwrap(), &c, 1e-15);
        let t = transport_points(&X2, &Y2, 2, p, &W, &Z, NO()).unwrap();
        near(t.plan.value, w[0], 1e-15);
        near(t.distance, w[1], 1e-15);
        // mass 4: four times the value, the same distance
        let t = transport_points(&X2, &Y2, 2, p, &W.map(|x| 4.0 * x), &Z.map(|x| 4.0 * x), NO()).unwrap();
        near(t.plan.value, 4.0 * w[0], 1e-15);
        near(t.distance, w[1], 1e-15);
    }
    // lengths whose squares leave the range
    near(cost_matrix(&[3e200, 0.0], &[0.0, 4e200], 2, 1.0, Cancel::never()).unwrap()[0] / 1e200, 5.0, 1e-15);
    near(cost_matrix(&[3e-200, 0.0], &[0.0, 4e-200], 2, 1.0, Cancel::never()).unwrap()[0] * 1e200, 5.0, 1e-15);
}

#[test]
fn certificate() {
    // plan (0,0,1), (1,1,2) for a = (1, 3), b = (1, 2), C = (1 5; 2 3), u = (0, 1), v = (2, 1):
    // rows miss 1, columns 0; u0+v0-C00 = 1, u0+v1-C01 = -4, u1+v0-C10 = 1, u1+v1-C11 = -1
    let plan = [Entry { i: 0, j: 0, mass: 1.0 }, Entry { i: 1, j: 1, mass: 2.0 }];
    let c = certify(&[1.0, 3.0], &[1.0, 2.0], &[1.0, 5.0, 2.0, 3.0], &plan, &[0.0, 1.0], &[2.0, 1.0]).unwrap();
    let want = Certificate {
        row_error: 1.0,
        col_error: 0.0,
        min_mass: 1.0,
        dual_violation: 1.0,
        slack_violation: 1.0,
        value: 7.0,
        dual_value: 7.0,
    };
    assert_eq!(c, want);
    let c = certify(&[1.0, 3.0], &[1.5, 2.0], &[1.0, 5.0, 2.0, 0.0], &plan, &[0.0, 1.0], &[0.0, 1.0]).unwrap();
    assert_eq!((c.col_error, c.dual_violation, c.slack_violation), (0.5, 2.0, 2.0));
}

#[test]
fn line() {
    for (p, w, u) in [(1.0, LINE_W_1, LINE_U_1), (2.0, LINE_W_2, LINE_U_2), (3.0, LINE_W_3, LINE_U_3), (1.5, LINE_W_15, LINE_U_15)]
    {
        let d = wasserstein_1d(&X1, Some(&XA), &Y1, Some(&YA), p, Cancel::never()).unwrap();
        all_near(&[d.cost, d.distance], &w, 1e-15);
        let d = wasserstein_1d(&X1, None, &Y1, None, p, Cancel::never()).unwrap();
        all_near(&[d.cost, d.distance], &u, 1e-15);
        // mass 2; one side without weights takes the mass of the other
        let d = wasserstein_1d(&X1, None, &Y1, Some(&[2.0 / 3.0; 3]), p, Cancel::never()).unwrap();
        all_near(&[d.cost, d.distance], &[2.0 * u[0], u[1]], 1e-15);
    }
    let d = wasserstein_1d(&[0.0, 1.0, 3.0], None, &[5.0, 6.0, 8.0], None, 1.0, Cancel::never()).unwrap();
    assert_eq!((d.cost, d.distance), (5.0, 5.0));
    // out of range for the cost, not for the distance
    let d = wasserstein_1d(&[0.0], None, &[1e200], None, 2.0, Cancel::never()).unwrap();
    assert_eq!((d.cost, d.distance), (f64::INFINITY, 1e200));
    let d = wasserstein_1d(&[0.0], None, &[1e-200], None, 2.0, Cancel::never()).unwrap();
    assert_eq!((d.cost, d.distance), (0.0, 1e-200));

    near(wasserstein1_cdf(&X1, Some(&XA), &Y1, Some(&YA), Cancel::never()).unwrap(), LINE_W_1[0], 1e-15);
    near(wasserstein1_cdf(&X1, None, &Y1, None, Cancel::never()).unwrap(), LINE_U_1[0], 1e-15);
    let e = energy_distance(&X1, Some(&XA), &Y1, Some(&YA), Cancel::never()).unwrap();
    all_near(&[e.squared, e.distance], &ENERGY_W, 1e-15);
    let e = energy_distance(&X1, None, &Y1, None, Cancel::never()).unwrap();
    all_near(&[e.squared, e.distance], &ENERGY_U, 1e-15);

    // sorted: x3 (1/4), x0 (1/8), x2 (1/4), x1 (3/8) against y1 (1/8), y2 (3/8), y0 (1/2)
    let q = quantile_coupling(&X1, Some(&XA), &Y1, Some(&YA), Cancel::never()).unwrap();
    let want = [3.0, 1.0, 0.125, 3.0, 2.0, 0.125, 0.0, 2.0, 0.125, 2.0, 2.0, 0.125, 2.0, 0.0, 0.125, 1.0, 0.0, 0.375];
    assert_eq!(flat(&q.entries), want);
}

#[test]
fn circle() {
    let two = |w: &[f64]| w.iter().map(|x| 2.0 * x).collect::<Vec<f64>>();
    for turn in [2.25, 2.25 + 5.0, 2.25 - 10.0] {
        let move_by = |x: &[f64]| x.iter().map(|x| x + turn).collect::<Vec<f64>>();
        let d = circular_w1(&move_by(&X1), Some(&two(&XA)), &move_by(&Y1), Some(&two(&YA)), 5.0, Cancel::never()).unwrap();
        all_near(&[d.cost, d.distance, d.shift], &CIRCLE, 1e-15);
    }
    // 0.9 -> 0.2 on a circle of length 1 passes 0
    let d = circular_w1(&[0.9], None, &[0.2], None, 1.0, Cancel::never()).unwrap();
    near(d.cost, 0.3, 1e-15);
    // 0 -> 0.6 goes the short way round, 0.4; the median is taken at half the length
    let d = circular_w1(&[0.0], None, &[0.6], None, 1.0, Cancel::never()).unwrap();
    all_near(&[d.cost, d.shift], &[0.4, 1.0], 1e-15);
}

#[test]
fn projections() {
    // directions (3, 4) and (2, 0): scaled to length 1 by the crate
    let s = sliced(&X2, Some(&W), &Y2, Some(&Z), 2, &[3.0, 4.0, 2.0, 0.0], 3.0, NO()).unwrap();
    all_near(&s.per_direction, &SLICED_3[..2], 1e-14);
    all_near(&[s.cost, s.distance], &SLICED_3[2..], 1e-14);
    let s = sliced(&X2, Some(&W.map(|x| 8.0 * x)), &Y2, Some(&Z.map(|x| 8.0 * x)), 2, &[3.0, 4.0, 2.0, 0.0], 3.0, NO()).unwrap();
    all_near(&s.per_direction, &SLICED_3[..2], 1e-14);
}

#[test]
fn line_barycentre() {
    let b = barycenter_1d(&[(&X1, Some(&XA)), (&Y1, Some(&YA))], &[1.0, 3.0], NO()).unwrap();
    all_near(&b.points, &LINE_BARY_X, 1e-15);
    all_near(&b.weights, &LINE_BARY_W, 1e-15);
    near(b.objective, LINE_BARY_OBJECTIVE, 1e-15);
    // weight 1: the measure itself, sorted
    let b = barycenter_1d(&[(&X1, Some(&XA)), (&Y1, None)], &[1.0, 0.0], NO()).unwrap();
    assert_eq!(b.points, [-3.0, 0.0, 1.0, 2.5]);
    all_near(&b.weights, &[0.25, 0.125, 0.25, 0.375], 1e-15);
    assert_eq!(b.objective, 0.0);
}

const SA: [f64; 3] = [0.75, 0.5, 0.75];
const SB: [f64; 2] = [1.25, 0.75];
const SC: [f64; 6] = [0.25, 1.0, 0.75, 0.5, 0.0, 1.25];

fn tight(epsilon: f64) -> SinkhornOptions {
    SinkhornOptions { epsilon, tol: 1e-14, max_iter: 100_000, scaling: true }
}

#[test]
fn entropic_plan() {
    let mut last = 0;
    for scaling in [true, false] {
        let p = sinkhorn(&SA, &SB, &SC, &SinkhornOptions { scaling, ..tight(0.3) }, NO()).unwrap();
        all_near(p.plan.as_ref().unwrap(), &SK_PLAN, 1e-13);
        let pot: Vec<f64> = p.f.iter().flat_map(|f| p.g.iter().map(move |g| f + g)).collect();
        all_near(&pot, &SK_POT, 1e-13);
        near(p.cost, SK_COST, 1e-13);
        near(p.objective, SK_OBJECTIVE, 1e-13);
        near(p.dual_objective, SK_OBJECTIVE, 1e-13);
        near(p.lower_bound, SK_LOWER, 1e-13);
        assert!(p.converged && p.marginal_error <= 2e-14 && p.iterations != last);
        last = p.iterations;
    }
    // a line of weight 0
    let c = [&SC[..], &[0.0, 0.0]].concat();
    let p = sinkhorn(&[0.75, 0.5, 0.75, 0.0], &SB, &c, &tight(0.3), NO()).unwrap();
    assert_eq!(p.f[3], f64::NEG_INFINITY);
    all_near(&p.plan.unwrap(), &[&SK_PLAN[..], &[0.0, 0.0]].concat(), 1e-13);
}

#[test]
fn entropic_limits() {
    let d = SinkhornOptions::new(0.3);
    assert_eq!((d.epsilon, d.tol, d.max_iter, d.scaling), (0.3, 1e-9, 10_000, true));
    // one iteration: f(g = 0), rows exact, columns not; everything still brackets the optimum
    let p = sinkhorn(&SA, &SB, &SC, &SinkhornOptions { max_iter: 1, ..tight(0.3) }, NO()).unwrap();
    assert_eq!((p.iterations, p.converged), (1, false));
    let col = |j: usize| -> f64 {
        let k = |i: usize, j: usize| (-SC[2 * i + j] / 0.3).exp();
        (0..3).map(|i| SA[i] * k(i, j) / (k(i, 0) + k(i, 1))).sum()
    };
    near(p.marginal_error, (col(0) - 1.25).abs() + (col(1) - 0.75).abs(), 1e-14);
    let sums = |p: &[f64], j: usize| p[j] + p[2 + j] + p[4 + j];
    let q = p.plan.unwrap();
    near(sums(&q, 0), 1.25, 1e-15);
    near(q[0] + q[1], 0.75, 1e-15);
    assert!(p.dual_objective < SK_OBJECTIVE - 1e-6 && SK_OBJECTIVE < p.objective - 1e-6);
    // the exact value: 0.75 * 0.25 + 0.5 * 0.5 + 0.5 * 0 + 0.25 * 1.25 is beaten by 0.5 * 0.25 + 0.25 * 1 + 0.5 * 0.5 = 0.625
    let best = transport(&SA, &SB, &SC, NO()).unwrap().value;
    assert_eq!(best, 0.625);
    assert!(p.lower_bound <= best && best <= p.cost);
    // a loose tolerance stops earlier, and tol counts relative to the mass 2
    let l = sinkhorn(&SA, &SB, &SC, &SinkhornOptions { tol: 1e-3, ..tight(0.3) }, NO()).unwrap();
    assert!(l.converged && l.marginal_error > 1e-9 && l.marginal_error <= 2e-3);
    // so small an e that rounding alone spoils the marginals: said so
    let s = sinkhorn(&SA, &SB, &SC, &tight(1e-100), NO()).unwrap();
    assert!(!s.converged && s.marginal_error > 1e-3 && s.plan.unwrap().iter().all(|x| x.is_finite()));
}

#[test]
fn entropic_points() {
    for (p, s, d) in [(1.0, SKP_1, DIV_1), (2.0, SKP_2, DIV_2)] {
        let r = sinkhorn_points(&X2, &Y2, 2, p, &W, &Z, &tight(0.5), NO()).unwrap();
        all_near(&[r.cost, r.objective, r.dual_objective], &[s[0], s[1], s[1]], 1e-12);
        assert!(r.plan.is_none() && r.converged);
        let r = sinkhorn_divergence_points(&X2, &Y2, 2, p, &W, &Z, &tight(0.5), NO()).unwrap();
        all_near(&[r.value, r.ab, r.aa, r.bb], &d, 1e-13);
        assert!(r.converged);
        let c = |x: &[f64], y: &[f64]| cost_matrix(x, y, 2, p, Cancel::never()).unwrap();
        let (ab, aa, bb) = (c(&X2, &Y2), c(&X2, &X2), c(&Y2, &Y2));
        let r = sinkhorn_divergence(&W, &Z, &ab, &aa, &bb, &tight(0.5), NO()).unwrap();
        all_near(&[r.value, r.ab, r.aa, r.bb], &d, 1e-13);
        let r = sinkhorn_divergence(&W, &W, &aa, &aa, &aa, &tight(0.5), NO()).unwrap();
        assert_eq!(r.value, 0.0);
        let few = SinkhornOptions { max_iter: 1, ..tight(0.5) };
        assert!(!sinkhorn_divergence(&W, &Z, &ab, &aa, &bb, &few, NO()).unwrap().converged);
    }
}

#[test]
fn unbalanced() {
    // (tol 1e-14 is less than rounding allows here)
    let o = SinkhornOptions { tol: 1e-13, ..tight(0.3) };
    let p = sinkhorn_unbalanced(&SA, &[1.0, 0.25], &SC, 2.0, 0.5, &o, NO()).unwrap();
    all_near(&p.plan, &UN_PLAN, 1e-13);
    all_near(&p.f, &UN_F, 1e-13);
    all_near(&p.g, &UN_G, 1e-13);
    all_near(&[p.transport_cost, p.objective, p.mass], &UN_VALUES, 1e-13);
    near(p.dual_objective, UN_VALUES[1], 1e-13);
    assert!(p.converged && p.iterations > 3);
    let p = sinkhorn_unbalanced(&SA, &[1.0, 0.25], &SC, 2.0, 0.5, &SinkhornOptions { tol: 1e-16, ..o }, NO()).unwrap();
    assert!(!p.converged && p.iterations < 1000);
    let p = sinkhorn_unbalanced(&SA, &[1.0, 0.25], &SC, 2.0, 0.5, &SinkhornOptions { max_iter: 2, ..tight(0.3) }, NO()).unwrap();
    assert_eq!((p.iterations, p.converged), (2, false));
    assert!(p.dual_objective < UN_VALUES[1] && UN_VALUES[1] < p.objective);
}

#[test]
fn unbalanced_with_stiff_penalties() {
    let o = SinkhornOptions { epsilon: 0.5, tol: 1e-9, max_iter: 1, scaling: false };
    let p = sinkhorn_unbalanced(&[1.0 + 2f64.powi(-20)], &[1.0], &[1.0], 1e12, 1e12, &o, NO()).unwrap();
    assert!((p.objective - UN_STIFF).abs() < 1e-9, "{:e}", p.objective - UN_STIFF);
}

#[test]
fn gaussians() {
    let (s1, s2) = ([2.0, 0.5, 0.5, 1.0], [1.0, -0.25, -0.25, 3.0]);
    let d = gaussian_w2(&[1.0, 0.0], &s1, &[0.0, 2.0], &s2, NO()).unwrap();
    all_near(&[d.mean_part, d.bures_squared, d.squared, d.distance], &GAUSS, 1e-14);
    // one dimension: (m1 - m2)^2 + (s1 - s2)^2 = 9 + 16
    let d = gaussian_w2(&[1.0], &[1.0], &[4.0], &[25.0], NO()).unwrap();
    near(d.distance, 5.0, 1e-15);
    // singular and orthogonal: tr = 2
    let d = gaussian_w2(&[0.0; 2], &[1.0, 0.0, 0.0, 0.0], &[0.0; 2], &[0.0, 0.0, 0.0, 1.0], NO()).unwrap();
    near(d.squared, 2.0, 1e-15);
    // close covariances: the sum of squares keeps its digits; diag(1, 1) against (1 + 2^-30)^2 gives 2^-60 twice
    let t = (1.0 + 2f64.powi(-30)) * (1.0 + 2f64.powi(-30));
    let d = gaussian_w2(&[0.0; 2], &[1.0, 0.0, 0.0, 1.0], &[0.0; 2], &[t, 0.0, 0.0, t], NO()).unwrap();
    assert!((d.distance / (2f64.sqrt() * 2f64.powi(-30)) - 1.0).abs() < 1e-6);

    let covs = [s1, s2].concat();
    let b = gaussian_barycenter(2, &[1.0, 0.0, 0.0, 2.0], &covs, &[1.0, 3.0], 1e-14, 200, NO()).unwrap();
    assert_eq!(b.mean, [0.25, 1.5]);
    all_near(&b.cov, &GAUSS_BARY, 1e-13);
    near(b.objective, GAUSS_BARY_OBJECTIVE, 1e-13);
    assert!(b.converged && b.residual <= 1e-14 && b.iterations > 1);
    let b = gaussian_barycenter(2, &[1.0, 0.0, 0.0, 2.0], &covs, &[1.0, 3.0], 1e-14, 1, NO()).unwrap();
    assert!(!b.converged && b.iterations == 1 && b.residual > 1e-10);
    let b = gaussian_barycenter(2, &[1.0, 0.0, 0.0, 2.0], &covs, &[1.0, 3.0], 1e-14, 0, NO()).unwrap();
    near(b.residual, GAUSS_START_RESIDUAL, 1e-14);
}

#[test]
fn fixed_support_barycentre() {
    let c1 = [0.0, 1.0, 0.5, 0.25, 1.0, 0.0];
    let c2 = [1.0, 0.0, 0.5, 0.25, 1.0, 0.0, 0.75, 0.5, 2.0];
    let run = |o| barycenter_fixed(3, &[&c1, &c2], &[&[0.5, 1.5], &[1.0, 0.75, 0.25]], &[1.0, 3.0], &o, NO()).unwrap();
    let b = run(tight(0.25));
    all_near(&b.weights, &FIXED_BARY, 1e-13);
    near(b.dual_objective, FIXED_BARY_VALUE, 1e-13);
    assert!(b.converged && b.marginal_error <= 2e-14 && b.iterations > 3);
    let b = run(SinkhornOptions { max_iter: 2, scaling: false, ..tight(0.25) });
    assert!(!b.converged && b.iterations == 2 && b.dual_objective < FIXED_BARY_VALUE);
    all_near(&b.weights, &FIXED_BARY_2[..3], 1e-14);
    all_near(&[b.marginal_error, b.dual_objective], &FIXED_BARY_2[3..], 1e-14);
    // one measure b: K (b / K^T 1), blurred (SPEC.md, section 6)
    let b = barycenter_fixed(2, &[&[0.0, 1.0, 1.0, 0.0]], &[&[0.75, 0.25]], &[1.0], &tight(1.0), NO()).unwrap();
    let q = 1.0 / (1.0 + (-1f64).exp());
    near(b.weights[0], 0.75 * q + 0.25 * (1.0 - q), 1e-14);
}

#[test]
fn free_support_barycentre() {
    let m: [(&[f64], &[f64]); 2] =
        [(&[0.0, 0.0, 4.0, 0.0, 0.0, 3.0], &[0.25, 0.25, 0.5]), (&[1.0, 5.0, 6.0, 1.0], &[0.5, 0.5])];
    let b = barycenter_free(&[0.0, 1.0, 5.0, 0.0], &[0.625, 0.375], &m, &[1.0, 2.0], 2, 0.0, 50, NO()).unwrap();
    all_near(&b.points, &FREE_BARY, 1e-14);
    near(b.objective, FREE_BARY_OBJECTIVE, 1e-14);
    assert!(b.converged && b.iterations >= 1);
    let b = barycenter_free(&[0.0, 1.0, 5.0, 0.0], &[0.625, 0.375], &m, &[1.0, 2.0], 2, 0.0, 0, NO()).unwrap();
    assert!(!b.converged && b.iterations == 0 && b.points == [0.0, 1.0, 5.0, 0.0]);
    // one measure with the same weights: found again after one step
    let b = barycenter_free(&[0.0, 1.0, 5.0, 0.0], &[0.5, 0.5], &m[1..], &[1.0], 2, 0.0, 50, NO()).unwrap();
    assert_eq!((b.points.as_slice(), b.objective), ([1.0, 5.0, 6.0, 1.0].as_slice(), 0.0));
}

#[test]
fn part_of_the_mass() {
    let (a, b, c) = ([2.0, 3.0], [4.0, 1.0, 2.0], [1.0, 4.0, 6.0, 3.0, 2.0, 7.0]);
    let p = partial_transport(&a, &b, &c, 3.5, NO()).unwrap();
    let mut plan = [0.0; 6];
    p.entries.iter().for_each(|e| plan[e.i * 3 + e.j] = e.mass);
    assert_eq!(plan, PARTIAL);
    assert_eq!([&p.alpha[..], &p.beta, &[p.lambda]].concat(), PARTIAL_DUALS);
    assert_eq!((p.value, p.dual_value, p.mass), (PARTIAL_VALUE, PARTIAL_VALUE, 3.5));
    // a huge weight beside a small mass: only the cheapest cell (cost 1) is used
    let p = partial_transport(&[1e200, 3.0], &b, &c, 0.5, NO()).unwrap();
    assert_eq!((p.value, p.alpha.as_slice(), p.lambda), (0.5, [0.0, 0.0].as_slice(), 1.0));
    let p = partial_transport(&a, &b, &c, 0.0, NO()).unwrap();
    assert_eq!((p.entries.len(), p.value, p.lambda), (0, 0.0, 1.0));
    // negative costs do not make it carry more than s: 2 * -3
    let p = partial_transport(&[5.0], &[7.0], &[-3.0], 2.0, NO()).unwrap();
    assert_eq!((p.value, p.dual_value), (-6.0, -6.0));
}

#[test]
fn gromov() {
    let (c1, c2) = ([0.0, 1.0, 4.0, 2.0, 0.0, 3.0, 4.0, 2.0, 0.5], [0.0, 2.0, 3.0, 1.0]);
    let (a, b) = ([0.5, 0.75, 0.75], [1.25, 0.75]);
    let p = gromov_wasserstein(&c1, &c2, &a, &b, None, 1e-12, 100, NO()).unwrap();
    all_near(&p.plan, &GROMOV_PLAN, 1e-14);
    all_near(&[p.value, p.distance], &GROMOV, 1e-14);
    assert!(p.converged && p.gap <= 1e-12 && p.iterations >= 1);
    let p = gromov_wasserstein(&c1, &c2, &a, &b, None, 1e-12, 0, NO()).unwrap();
    // the start a b^T / 2, by four loops; its gap is what the linear problem says: at least the decrease
    let t = |i: usize, j: usize| a[i] * b[j] / 2.0;
    let mut e = 0.0;
    for q in 0..36 {
        let (i, j, k, l) = (q / 12, q / 6 % 2, q / 2 % 3, q % 2);
        e += (c1[3 * i + k] - c2[2 * j + l]).powi(2) * t(i, j) * t(k, l);
    }
    near(p.value, e, 1e-14);
    assert!(!p.converged && p.iterations == 0);
    near(p.gap, GROMOV_START_GAP, 1e-14);
    // `converged`: gap <= tol (sum |C1|^2 a a + sum |C2|^2 b b)
    let square = |c: &[f64], w: &[f64]| -> f64 {
        let n = w.len();
        (0..n * n).map(|k| c[k] * c[k] * w[k / n] * w[k % n]).sum()
    };
    let scale = square(&c1, &a) + square(&c2, &b);
    for (part, stop) in [(1.001, true), (0.999, false)] {
        let p = gromov_wasserstein(&c1, &c2, &a, &b, None, part * GROMOV_START_GAP / scale, 0, NO()).unwrap();
        assert_eq!(p.converged, stop);
    }
    // C1 = I, C2 = -I: E = 1 + 2 |T|^2, smallest at a b^T, half way from diag(1/2, 1/2) to the other permutation: 3/2
    let (i, j) = ([1.0, 0.0, 0.0, 1.0], [-1.0, 0.0, 0.0, -1.0]);
    let p = gromov_wasserstein(&i, &j, &[0.5; 2], &[0.5; 2], Some(&[0.5, 0.0, 0.0, 0.5]), 1e-12, 9, NO()).unwrap();
    assert_eq!((p.plan.as_slice(), p.value, p.iterations), ([0.25; 4].as_slice(), 1.5, 1));
    // the same from close by: E falls by 2 * 4 * 0.01^2 only
    let near_by = [0.26, 0.24, 0.24, 0.26];
    let p = gromov_wasserstein(&i, &j, &[0.5; 2], &[0.5; 2], Some(&near_by), 1e-12, 9, NO()).unwrap();
    all_near(&p.plan, &[0.25; 4], 1e-15);
    // two points at distance 1: a b^T is a saddle (value 1/2), an isometry has value 0
    let d = [0.0, 1.0, 1.0, 0.0];
    let p = gromov_wasserstein(&d, &d, &[0.5; 2], &[0.5; 2], None, 1e-12, 100, NO()).unwrap();
    assert_eq!((p.value, p.distance), (0.0, 0.0));
    let start = [0.0, 0.5, 0.5, 0.0];
    let p = gromov_wasserstein(&d, &d, &[0.5; 2], &[0.5; 2], Some(&start), 1e-12, 100, NO()).unwrap();
    assert_eq!((p.plan.as_slice(), p.iterations), (start.as_slice(), 0));
}

#[test]
fn distances_by_shares_far_from_0() {
    let d = |x: &[f64], a: &[f64], y: &[f64], b: &[f64], energy| distance_by_shares(x, Some(a), y, Some(b), energy, Cancel::never()).unwrap();
    for energy in [false, true] {
        // 3 and 7 of 10 at 0 and 1e18, the 3 also in two parts; 1/3 and 2/3, from sums 3 and 9
        assert_eq!(d(&[0.0, 1e18], &[3.0, 7.0], &[0.0, 0.0, 1e18], &[1.0, 2.0, 7.0], energy), 0.0);
        assert_eq!(d(&[1e18, 3.0], &[1.0, 2.0], &[1e18, 3.0, 3.0], &[3.0, 5.0, 1.0], energy), 0.0);
    }
    // a share of 1e-40 at 1e40
    assert!((d(&[-1e40, 0.0], &[1e-40, 1.0], &[0.0], &[1.0], false) - 1.0).abs() < 1e-15);
    // a share of 2^-k, k beyond the rounding of a double, goes 6 far (the sum 1 + 2^-k is 1 to a double)
    for k in 54..=90 {
        let t = 2f64.powi(-k);
        for (w, v) in [([t, 1.0], 1.0), ([3.0 * t, 3.0], 5.0)] {
            assert!((d(&[1.0], &[v], &[7.0, 1.0], &w, false) / (6.0 * t) - 1.0).abs() < 1e-15, "{k}");
            assert!((d(&[1.0], &[v], &[7.0, 1.0], &w, true) / (12f64.sqrt() * t) - 1.0).abs() < 1e-15, "{k}");
        }
    }
    // 1/2 of the mass goes 3 far: W_1 = 3/2, and the energy distance is (2 * 3 / 4)^(1/2)
    assert_eq!(d(&[0.0, 3.0], &[2.0, 2.0], &[0.0], &[5.0], false), 1.5);
    assert!((d(&[0.0, 3.0], &[2.0, 2.0], &[0.0], &[5.0], true) - 1.5f64.sqrt()).abs() < 1e-15);
}
