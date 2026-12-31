//! What the other files leave open: every limit and tolerance from both sides, the counters, the certificate of f64, and the
//! results of iterations that were stopped early.  The numbers in capitals come from check/values.py (50 digits, second
//! methods); the others are worked out in the comments.
#[allow(dead_code)]
mod reference;
use reference::*;
use sagebrush_opt_transport::*;

const NO: fn() -> Cancel<'static> = Cancel::never;
const HALF: [f64; 2] = [0.5; 2];

#[track_caller]
fn near(x: f64, y: f64, tol: f64) {
    assert!((x - y).abs() <= tol * y.abs().max(1.0), "{x:e} is not {y:e}");
}

#[track_caller]
fn all_near(x: &[f64], y: &[f64], tol: f64) {
    assert_eq!(x.len(), y.len());
    x.iter().zip(y).for_each(|(&x, &y)| near(x, y, tol));
}

fn options(epsilon: f64, tol: f64, max_iter: usize, scaling: bool) -> SinkhornOptions {
    SinkhornOptions { epsilon, tol, max_iter, scaling }
}

#[test]
fn violations_are_measured_not_assumed() {
    // decimal costs: the duals carry a rounding each, and both violations are what f64 makes of u_i + v_j - C_ij
    let (mut some_dual, mut some_slack) = (0, 0);
    for t in 1..40 {
        let c: Vec<f64> = (0..16).map(|k| (k * k * t % 23) as f64 / 7.0).collect();
        let p = transport(&[0.25; 4], &[0.25; 4], &c, NO()).unwrap();
        let slack = |i: usize, j: usize| p.u[i] + p.v[j] - c[4 * i + j];
        let dual = (0..16).fold(0.0, |s: f64, k| s.max(slack(k / 4, k % 4)));
        let tight = p.entries.iter().fold(0.0, |s: f64, e| s.max(slack(e.i, e.j).abs()));
        assert_eq!((p.dual_violation, p.slack_violation), (dual, tight));
        some_dual += (dual > 0.0) as u32;
        some_slack += (tight > 0.0) as u32;
    }
    assert!(some_dual > 5 && some_slack > 5, "{some_dual} {some_slack}");
}

#[test]
fn an_entry_without_mass_need_not_be_tight() {
    // the cell (0, 1) has mass 0 and slack 0 + 0 - 5; the cell (0, 0) has slack 0 + 1 - 1
    let plan = [Entry { i: 0, j: 0, mass: 1.0 }, Entry { i: 0, j: 1, mass: 0.0 }];
    let c = certify(&[1.0], &[1.0, 0.0], &[1.0, 5.0], &plan, &[0.0], &[1.0, 0.0]).unwrap();
    assert_eq!((c.slack_violation, c.min_mass, c.value, c.dual_value), (0.0, 0.0, 1.0, 1.0));
    // no plan at all: the rows and columns miss 1 each
    let c = certify(&[1.0], &[1.0], &[1.0], &[], &[0.0], &[0.0]).unwrap();
    assert_eq!((c.row_error, c.col_error, c.min_mass, c.value), (1.0, 1.0, 0.0, 0.0));
}

#[test]
fn pivots_are_counted_once() {
    // The start fills row 0 from its cheapest column, 0; the other plan costs 1 + 1 instead of 0 + 10, and one exchange leads there.
    assert_eq!(transport(&[2.0; 2], &[2.0; 2], &[0.0, 1.0, 1.0, 10.0], NO()).unwrap().pivots, 1);
    assert_eq!(transport_int(&[2; 2], &[2; 2], &[0, 1, 1, 10], NO()).unwrap().pivots, 1);
    assert_eq!(transport(&[2.0; 2], &[2.0; 2], &[0.0, 1.0, 1.0, 0.0], NO()).unwrap().pivots, 0);
    // two with costs that need wide integers, where large negative ones leave no cheaper way
    let far = -2f64.powi(900);
    for (c, pivots) in [([far, 1.0, 1.0, far], 0), ([2.0 * far, 1.5 * far, 1.5 * far, 1.0], 1)] {
        assert_eq!(transport(&[2.0; 2], &[2.0; 2], &c, NO()).unwrap().pivots, pivots);
    }
}

#[test]
fn limits_of_size() {
    assert_eq!((MAX_ROWS, MAX_SHORT, MAX_LEN), (16_777_215, 2_097_151, 4_294_967_295));
    // At a bound the next test answers (the costs have the wrong length: `Shape`), one above it `TooLarge`.
    // (vectors of zeros: memory that is never touched)
    let one = [1.0];
    let t = |n: usize, m: usize| transport(&vec![0.0; n], &vec![0.0; m], &one, NO()).unwrap_err();
    assert_eq!((t(MAX_ROWS, 1), t(MAX_ROWS + 1, 1)), (Error::Shape, Error::TooLarge));
    assert_eq!(t(1, MAX_ROWS + 1), Error::Shape);
    assert_eq!((t(MAX_SHORT, MAX_SHORT), t(MAX_SHORT + 1, MAX_SHORT + 1)), (Error::Shape, Error::TooLarge));
    // what were limits is computed: more than 2^20 rows, a Gaussian in more than 512 dimensions
    let n = (1 << 20) + 1;
    assert_eq!(transport(&vec![1.0; n], &[n as f64], &vec![2.0; n], NO()).unwrap().value, 2.0 * n as f64);
    let d = 513;
    let unit: Vec<f64> = (0..d * d).map(|k| if k % (d + 1) == 0 { 4.0 } else { 0.0 }).collect();
    let m = vec![0.0; d];
    let one: Vec<f64> = unit.iter().map(|x| x / 4.0).collect();
    let w = gaussian_w2(&m, &unit, &m, &one, NO()).unwrap();
    assert!((w.squared - d as f64).abs() < 1e-9 * d as f64);
    // integers: a mass of 2^63 - 1 is taken (2^63 is not: tests/robust.rs), a cost of 2^62 too, 2^62 + 1 is not
    let top = i64::MAX as u64;
    assert_eq!(transport_int(&[top], &[top], &[-3], NO()).unwrap().value, -3 * top as i128);
    assert_eq!(transport_int(&[1], &[1], &[-(1 << 62)], NO()).unwrap().value, -(1 << 62));
    assert_eq!(transport_int(&[1], &[1], &[(1 << 62) + 1], NO()).unwrap_err(), Error::TooLarge);
}

#[test]
fn parameters_just_outside() {
    use Error::*;
    let (one, none) = ([1.0], None);
    // p = 1 - 2^-53
    let p = 1.0 - f64::EPSILON / 2.0;
    assert_eq!(wasserstein_1d(&one, none, &one, none, p, Cancel::never()).unwrap_err(), BadParameter("p"));
    assert_eq!(cost_matrix(&one, &one, 1, p, Cancel::never()).unwrap_err(), BadParameter("p"));
    // sums that differ by 5e-10 of themselves pass, by 2e-9 not
    let o = options(1.0, 1e-12, 100, true);
    let (good, bad) = ([1.0 + 5e-10], [1.0 + 2e-9]);
    let sk = |b: &[f64]| sinkhorn(&one, b, &one, &o, NO()).map(|p| p.plan.unwrap()[0]);
    assert_eq!(sk(&bad), Err(Unbalanced));
    near(sk(&good).unwrap(), 1.0, 1e-15);
    let di = |b: &[f64]| sinkhorn_divergence(&one, b, &one, &one, &one, &o, NO()).map(|d| d.converged);
    assert_eq!((di(&bad), di(&good)), (Err(Unbalanced), Ok(true)));
    let tr = |b: &[f64]| transport(&one, b, &one, NO()).map(|p| p.value);
    assert_eq!((tr(&bad), tr(&good)), (Err(Unbalanced), Ok(1.0)));
    let fi = |b: &[f64]| barycenter_fixed(1, &[&one, &one], &[&one, b], &HALF, &o, NO()).map(|b| b.converged);
    assert_eq!((fi(&bad), fi(&good)), (Err(Unbalanced), Ok(true)));
    // s above the smaller sum: lowered to it, or refused
    let pa = |s: f64| partial_transport(&one, &[3.0], &[2.0], s, NO()).map(|p| (p.value, p.mass));
    assert_eq!((pa(1.0 + 2e-9), pa(1.0 + 5e-10)), (Err(BadParameter("s")), Ok((2.0, 1.0))));
    // a start that is off by 2e-9, or by nothing in the rows and by 1 in the columns
    let c = [0.0, 1.0, 1.0, 0.0];
    let gr = |t: [f64; 4]| gromov_wasserstein(&c, &c, &HALF, &HALF, Some(&t), 0.0, 0, NO()).map(|p| p.iterations);
    assert_eq!(gr([0.5 + 1e-9, 0.0, 0.0, 0.5]), Err(BadParameter("start")));
    assert_eq!(gr([0.5, 0.0, 0.5, 0.0]), Err(BadParameter("start")));
    assert_eq!(gr([0.5 + 2e-10, 0.0, 0.0, 0.5]), Ok(0));
    assert_eq!(gromov_wasserstein(&c, &c, &HALF, &HALF, None, -1.0, 0, NO()).unwrap_err(), BadParameter("tol"));
}

#[test]
fn covariances_at_the_edge() {
    let w = |s: [f64; 4], t: [f64; 4]| gaussian_w2(&[0.0; 2], &s, &[0.0; 2], &t, NO()).map(|g| g.distance);
    let line = [1.0, 0.0, 0.0, 0.0];
    // not symmetric by 2e-12, by 5e-13
    assert_eq!(w([1.0, 2e-12, 0.0, 1.0], line), Err(Error::NotPsd));
    assert!(w([1.0, 5e-13, 0.0, 1.0], line).is_ok());
    // an eigenvalue of -2e-12 is refused, one of -5e-13 counts as 0
    assert_eq!(w([1.0, 0.0, 0.0, -2e-12], line), Err(Error::NotPsd));
    assert_eq!(w([1.0, 0.0, 0.0, -5e-13], line), Ok(0.0));
    // positive ones count as 0 up to d 2^-52 = 2^-51, and no further: sqrt(2^-50) = 2^-25
    assert_eq!(w([1.0, 0.0, 0.0, 2f64.powi(-51)], line), Ok(0.0));
    let d = w([1.0, 0.0, 0.0, 2f64.powi(-50)], line).unwrap();
    assert!((d * 2f64.powi(25) - 1.0).abs() < 1e-14);
}

#[test]
fn every_error_has_its_own_text() {
    use Error::*;
    let text = [
        (Shape, "lengths do not match"),
        (Empty, "empty input"),
        (NotFinite, "input is not finite"),
        (Negative, "negative weight"),
        (ZeroMass, "total mass is zero"),
        (Unbalanced, "total masses differ"),
        (BadParameter("p"), "parameter p is out of range"),
        (TooLarge, "problem is too large"),
        (NotPsd, "covariance is not symmetric positive (semi)definite to working precision"),
        (Overflow, "result leaves the floating-point range"),
        (Cancelled, "cancelled"),
        (Room, "this problem needs copies of its costs or wider integers"),
    ];
    text.iter().for_each(|(e, t)| assert_eq!(e.to_string(), *t));
}

#[test]
fn equal_neighbours_are_one_atom() {
    // {1, 1, 2} with equal weights
    let b = barycenter_1d(&[(&[2.0, 1.0, 1.0], None)], &[1.0], NO()).unwrap();
    assert_eq!((b.points, b.objective), (vec![1.0, 2.0], 0.0));
    all_near(&b.weights, &[2.0 / 3.0, 1.0 / 3.0], 1e-15);
}

const X2: [f64; 6] = [0.0, 0.0, 3.0, 4.0, 1.0, -2.0];
const Y2: [f64; 4] = [1.0, 1.0, -2.0, 0.5];
const W: [f64; 3] = [0.25, 0.25, 0.5];
const Z: [f64; 2] = [0.625, 0.375];

#[test]
fn entropic_points_stopped_early() {
    let run = |o: SinkhornOptions| sinkhorn_points(&X2, &Y2, 2, 1.0, &W, &Z, &o, NO()).unwrap();
    let p = run(options(0.5, 0.0, 3, false));
    all_near(&p.f, &SKP_F_3, 1e-14);
    all_near(&p.g, &SKP_G_3, 1e-14);
    all_near(&[p.marginal_error, p.dual_objective, p.lower_bound], &SKP_VALUES_3, 1e-14);
    assert_eq!((p.iterations, p.converged), (3, false));
    // the rounds until 1e-6, without and with e-scaling (three values of e: 4.69, 1.17, 0.5)
    for (scaling, rounds) in [(false, SKP_ROUNDS[0]), (true, SKP_ROUNDS[1])] {
        let p = run(options(0.5, 1e-6, 100, scaling));
        assert_eq!((p.iterations as f64, p.converged), (rounds, true));
    }
}

#[test]
fn unbalanced_stopped_early() {
    let (a, b, c) = ([0.75, 0.5, 0.75], [1.0, 0.25], [0.25, 1.0, 0.75, 0.5, 0.0, 1.25]);
    let p = sinkhorn_unbalanced(&a, &b, &c, 2.0, 0.5, &options(0.3, 0.0, 2, true), NO()).unwrap();
    all_near(&[p.f, p.g].concat(), &UN_FG_2, 1e-14);
    all_near(&[p.transport_cost, p.objective, p.dual_objective, p.mass], &UN_VALUES_2, 1e-14);
}

#[test]
fn gaussian_barycentre_stopped_early() {
    let covs = [2.0, 0.5, 0.5, 1.0, 1.0, -0.25, -0.25, 3.0];
    let b = gaussian_barycenter(2, &[0.0; 4], &covs, &[1.0, 3.0], 0.0, 1, NO()).unwrap();
    all_near(&b.cov, &GAUSS_BARY_1, 1e-14);
    near(b.residual, GAUSS_BARY_1_RESIDUAL, 1e-14);
    assert_eq!((b.iterations, b.converged), (1, false));
}

#[test]
fn gaussian_barycentre_with_one_flat_covariance() {
    // eigenvalues 1 and 4e-9.  Such data lose digits (SPEC.md, section 5): the entries are right to 1e-13, not to 2^-52
    let s = [0.2919265845587225, 0.45464871159424597, 0.45464871159424597, 0.7080734194412776, 1.0, 0.0, 0.0, 0.5];
    let b = gaussian_barycenter(2, &[0.0; 4], &s, &[1.0, 2.0], 0.0, 1000, NO()).unwrap();
    all_near(&b.cov, &GAUSS_ONE_FLAT[..4], 2e-13);
    let (p, q, r) = (b.cov[0], b.cov[3], b.cov[1]);
    near(0.5 * (p + q) - (0.25 * (p - q) * (p - q) + r * r).sqrt(), GAUSS_ONE_FLAT[4], 2e-13);
}

#[test]
fn divergence_converged_only_if_all_three_did() {
    // One round, e = 1.  For a = (1, 1) and constant costs ln 2 the kernel is 1/2 everywhere: f = 0 is the answer at once, and
    // L = 0 - e 2 = -2.  For costs 0 the start f = 0 gives P = 1, row sums 2 instead of 1: not converged.
    let l = 2f64.ln();
    let (good, bad, skew) = ([l; 4], [0.0; 4], [0.0, 1.0, 2.0, 0.5]);
    let run = |ab: &[f64], aa: &[f64], bb: &[f64], a: &[f64], tol| {
        sinkhorn_divergence(a, a, ab, aa, bb, &options(1.0, tol, 1, true), NO()).unwrap()
    };
    let one = [1.0; 2];
    let d = run(&good, &good, &good, &one, 1e-9);
    assert!(d.converged);
    all_near(&[d.value, d.ab, d.aa, d.bb], &[0.0, -2.0, -2.0, -2.0], 1e-15);
    assert!(!run(&skew, &good, &good, &one, 1e-9).converged);
    assert!(!run(&good, &bad, &good, &one, 1e-9).converged);
    assert!(!run(&good, &good, &bad, &one, 1e-9).converged);
    // One point of mass 2 against itself at cost 0, from f = 0: P = 1, the row and the column miss 1 each.  2 <= tol 2 decides.
    for (tol, good) in [(0.75, false), (1.25, true)] {
        let d = run(&[0.0], &[0.0], &[0.0], &[2.0], tol);
        assert_eq!((d.converged, d.aa, d.value), (good, -1.0, 0.0));
    }
}

#[test]
fn unbalanced_allows_for_rounding() {
    // One cell, a = b = 1e100, C = 0, e = tau1 = tau2 = 1: ln P = 2 ln(a) / 3, f = g = ln(a) / 3, k1 = k2 = 1/2, k = 1/4.
    // SPEC.md, section 4: r = 2^-52 (4 (f/k1 + g/k2) + 4 (2 ln a) + 2 2 + 20), and the test at the fixed point is r / (1 - k) <= tol.
    let l = 1e100f64.ln();
    let r = f64::EPSILON * (4.0 * (4.0 * l / 3.0) + 8.0 * l + 24.0) / 0.75;
    for (part, good) in [(1.02, true), (0.98, false)] {
        let p = sinkhorn_unbalanced(&[1e100], &[1e100], &[0.0], 1.0, 1.0, &options(1.0, part * r, 1000, true), NO()).unwrap();
        assert_eq!(p.converged, good, "{} rounds", p.iterations);
        all_near(&[p.f[0], p.g[0]], &[l / 3.0; 2], 1e-14);
    }
    // a = b = 1, C = 1, tau = 1e4: ln P = -1 / (1 + 2e4), g = 1e4 / (1 + 2e4); g is found to 1e-9 here (with a = 1, b = 2, C = 0
    // it is not: tests/round4.rs)
    let p = sinkhorn_unbalanced(&[1.0], &[1.0], &[1.0], 1e4, 1e4, &options(1.0, 1e-9, 1_000_000, true), NO()).unwrap();
    assert!(p.converged && (p.g[0] - 1e4 / 20001.0).abs() <= 1e-9);
}

#[test]
fn fixed_barycentre_takes_the_mass_of_the_first_measure() {
    // (values as in tests/values.rs; the second measure is 9e-10 too heavy)
    let c1 = [0.0, 1.0, 0.5, 0.25, 1.0, 0.0];
    let c2 = [1.0, 0.0, 0.5, 0.25, 1.0, 0.0, 0.75, 0.5, 2.0];
    let b2 = [1.0, 0.75, 0.25].map(|x| x * (1.0 + 9e-10));
    let o = options(0.25, 1e-14, 100_000, true);
    let b = barycenter_fixed(3, &[&c1, &c2], &[&[0.5, 1.5], &b2], &[1.0, 3.0], &o, NO()).unwrap();
    all_near(&b.weights, &FIXED_BARY, 1e-13);
    near(b.dual_objective, FIXED_BARY_VALUE, 1e-13);
    assert!(b.converged);
}

#[test]
fn gromov_with_a_long_support() {
    // 91 points: a b^T has 8281 entries, more than the 2^13 that are summed directly.  |i - k| against 2 |j - l|, mass 3, no
    // round: sum (i-k)^2 / n^2 = (n^2 - 1) / 6 and sum |i-k| / n^2 = (n^2 - 1) / (3 n), so E = 9 (5 8280 / 6 - 4 (8280 / 273)^2).
    let n = 91usize;
    let c = |t: f64| (0..n * n).map(|k| t * (k / n).abs_diff(k % n) as f64).collect::<Vec<f64>>();
    let w = vec![3.0 / n as f64; n];
    let p = gromov_wasserstein(&c(1.0), &c(2.0), &w, &w, None, 1e-9, 0, NO()).unwrap();
    let mean = 5.0 * 8280.0 / 6.0 - 4.0 * (8280.0f64 / 273.0).powi(2);
    all_near(&[p.value, p.distance], &[9.0 * mean, mean.sqrt()], 1e-13);
}

#[test]
fn entropic_plans_of_tiny_masses() {
    // the kernel leaves out entries below 1e-200, which count when the mass is that small: same answer at every mass
    let run = |m: f64| {
        let (a, b) = ([0.3 * m, 0.7 * m], [0.6 * m, 0.4 * m]);
        sinkhorn(&a, &b, &[0.0, 1.0, 1.0, 0.0], &options(0.5, 1e-9, 10_000, true), NO()).unwrap()
    };
    // P = (0.3 - x, x; 0.3 + x, 0.4 - x) with x (0.3 + x) = q (0.3 - x) (0.4 - x) for q = exp(-(1 + 1)/0.5), as
    // P01 P10 / (P00 P11) depends on the costs only; the cost is 0.3 + 2 x
    let q = (-4f64).exp();
    let (s, t, u) = (1.0 - q, 0.3 + 0.7 * q, -0.12 * q);
    let cost = 0.3 + (-t + (t * t - 4.0 * s * u).sqrt()) / s;
    for m in [1.0, 1e-99, 1e-101, 1e-150, 1e-193, 1e-196, 1e-198, 1e-199, 1e-200, 1e-203, 1e-290] {
        let p = run(m);
        assert!(p.converged && p.iterations < 100 && p.marginal_error <= 1e-9 * m, "{m:e}: {}", p.iterations);
        near(p.cost / m, cost, 1e-9);
    }
}

#[test]
fn bounds_at_a_huge_epsilon() {
    // the potentials have the size e: the bounds hold up to 2^-52 e M, not 2^-52 max|C| M (SPEC.md, section 4).  Here OT = 1 + 0.3
    // and the product plan costs 0.3 0.6 + 0.7 0.4 + 2 (0.3 0.4 + 0.7 0.6) = 1.54
    for e in [1.0, 1e10, 1e200] {
        let o = options(e, 1e-9, 1000, true);
        let p = sinkhorn(&[0.3, 0.7], &[0.6, 0.4], &[1.0, 2.0, 2.0, 1.0], &o, NO()).unwrap();
        assert!(p.converged && 1.3 <= p.cost && p.cost <= 1.54 + 1e-9);
        assert!(p.lower_bound <= 1.3 + 8.0 * f64::EPSILON * e.max(2.0), "{:e}", p.lower_bound);
    }
}

#[test]
fn distances_on_the_line_at_extreme_lengths() {
    // the problem of tests/values.rs, p = 1.5, with all lengths times 2^-530 (about 1e-160) and 2^498 (about 1e150)
    let (x, a) = ([0.0, 2.5, 1.0, -3.0], [0.125, 0.375, 0.25, 0.25]);
    let (y, b) = ([4.0, -1.0, 0.5], [0.5, 0.125, 0.375]);
    for k in [-530, 498] {
        let t = 2f64.powi(k);
        let d = wasserstein_1d(&x.map(|v| v * t), Some(&a), &y.map(|v| v * t), Some(&b), 1.5, Cancel::never()).unwrap();
        near(d.distance / t, LINE_W_15[1], 1e-13);
    }
}

#[test]
fn a_long_line_is_sorted_in_pieces() {
    // 100001 points in a scrambled order, on both sides of the length of a piece, with many equal ones
    for n in [32767usize, 32768, 32769, 100_001] {
        let x: Vec<f64> = (0..n).map(|k| ((k * 7919) % n / 3) as f64).collect();
        let y: Vec<f64> = x.iter().map(|t| t + 0.5).collect();
        let c = quantile_coupling(&x, None, &y, None, NO()).unwrap();
        // equal points keep the order they came in, so every point goes to its own copy
        assert!(c.entries.len() == n && c.entries.iter().all(|e| e.i == e.j));
        assert!(c.entries.windows(2).all(|e| (x[e[0].i], e[0].i) < (x[e[1].i], e[1].i)));
        assert!((wasserstein_1d(&x, None, &y, None, 1.0, NO()).unwrap().distance - 0.5).abs() < 1e-12);
    }
}

#[test]
fn long_sorts_and_products_can_be_stopped() {
    let asked = std::cell::Cell::new(0);
    let hook = || {
        asked.set(asked.get() + 1);
        asked.get() > 5
    };
    let x = vec![0.0; 1 << 19];
    assert_eq!(energy_distance(&x, None, &x, None, Cancel::new(&hook)).unwrap_err(), Error::Cancelled);
    asked.set(0);
    let s: Vec<f64> = (0..200 * 200).map(|k| if k % 201 == 0 { 1.0 } else { 0.0 }).collect();
    assert_eq!(gaussian_w2(&x[..200], &s, &x[..200], &s, Cancel::new(&hook)).unwrap_err(), Error::Cancelled);
}

#[test]
fn a_lean_call_gives_the_same_or_asks_for_room() {
    let lean = NO().lean();
    let (a, b) = ([1.0, 2.0], [2.0, 1.0]);
    let c = [1.0, 2.0, 3.0, 5.0];
    assert_eq!(transport(&a, &b, &c, lean).unwrap().value, transport(&a, &b, &c, NO()).unwrap().value);
    // costs of 1e300 beside 1, a row without weight, costs near the smallest numbers
    for (a, c) in [(a, [1.0, 2.0, 3.0, 1e300]), ([0.0, 3.0], c), (a, [1e-300, 2e-300, 3e-300, 5e-300])] {
        assert_eq!(transport(&a, &b, &c, lean).unwrap_err(), Error::Room);
        assert!(transport(&a, &b, &c, NO()).is_ok());
    }
    assert_eq!(transport_points(&[0.0], &[1e-300], 1, 2.0, &[1.0], &[1.0], lean).unwrap_err(), Error::Room);
}
