//! Fixed numbers for every public function, every option and every field of the result. Each test says where they come
//! from: `check/trace.py` (the method in 60 digits, independent of src/), a calculation by hand, or "recorded", which
//! means a number of this version that only holds the behaviour fixed.
mod common;
#[path = "common/path.rs"]
mod path;
use common::*;
use nu_cone_socp_ipm::*;

fn with(p: &Problem, o: Options) -> Solution {
    let s = solve(p, &o, &never).unwrap();
    claims(p, &s, &o);
    s
}

fn iter(k: usize) -> Options {
    Options { max_iter: k, ..Options::default() }
}

fn near(a: &[f64], b: &[f64], tol: f64, what: &str) {
    assert_eq!(a.len(), b.len(), "{what}");
    assert!(a.iter().zip(b).all(|(a, b)| (a - b).abs() <= tol * (1.0 + b.abs())), "{what}: {a:?} {b:?}");
}

/// Source: check/trace.py. An interior point method corrects its own mistakes, so the solution alone does not show a
/// wrong starting point, scaling, centring, correction or step. The iterates do.
#[test]
fn iterates_and_iteration_counts() {
    for (what, q) in [("mixed", path::mixed()), ("units", path::units())] {
        for k in 0..4 {
            let s = with(&q.p, iter(k));
            assert_eq!((s.iterations, s.stop, s.status), (k, Stop::IterationLimit, Status::Stalled), "{what}");
            for (a, b) in [&s.x, &s.s, &s.y, &s.z].into_iter().zip(&q.at[k]) {
                near(a, b, 1e-10, what);
            }
        }
        for (tol, count) in q.count {
            let s = with(&q.p, Options { tol, ..Options::default() }.max_nearly());
            assert_eq!((s.status, s.stop, s.iterations), (Status::Optimal, Stop::Converged, count), "{what} {tol}");
        }
        let s = run(&q.p);
        for (a, b) in [&s.x, &s.s, &s.y, &s.z].into_iter().zip(&q.at[4]) {
            near(a, b, 2e-4, what);
        }
        // one iteration less than needed
        let s = with(&q.p, iter(s.iterations - 1));
        assert_eq!((s.status, s.stop), (Status::NearlyOptimal, Stop::IterationLimit), "{what}");
    }
}

trait Nearly {
    fn max_nearly(self) -> Self;
}
impl Nearly for Options {
    /// `nearly_tol` must be at least `tol`
    fn max_nearly(mut self) -> Self {
        self.nearly_tol = self.nearly_tol.max(self.tol);
        self
    }
}

/// By hand, and the objectives of check/trace.py.
#[test]
fn optimal_every_field() {
    assert_value(&run(&path::mixed().p), -11.982518374662425, 1e-8);
    assert_value(&run(&path::units().p), -4929.4405879891976, 1e-8);
    // min u + 3v with 2uv >= w^2, w = 2: u = sqrt 6, v = sqrt(2/3); z = c + A'y with y = -sqrt 6
    let (u, v) = (6f64.sqrt(), (2.0f64 / 3.0).sqrt());
    let eye: [&[f64]; 3] = [&[-1.0, 0.0, 0.0], &[0.0, -1.0, 0.0], &[0.0, 0.0, -1.0]];
    let s = run(&prob(&[1.0, 3.0, 0.0], &eye, &[0.0; 3], &[Cone::Rotated(3)], &[&[0.0, 0.0, 1.0]], &[2.0]));
    assert_value(&s, 2.0 * u, 1e-8);
    near(&s.x, &[u, v, 2.0], 1e-4, "x");
    near(&s.s, &[u, v, 2.0], 1e-4, "s");
    near(&s.y, &[-u], 1e-4, "y");
    near(&s.z, &[1.0, 3.0, -u], 1e-4, "z");
    assert!(s.gap >= 0.0 && s.gap < 1e-7 && s.primal_residual < 1e-7 && s.dual_residual < 1e-7 && s.ray_value.is_nan());
}

/// By hand: (y, z) with G'z + A'y = 0, h'z + b'y = -1, and x with Ax = 0, Gx + s = 0, c'x = -1; both unique here.
#[test]
fn certificates_every_field() {
    // x >= 2^10, x <= 0
    let s = run(&prob(&[3.0], &[&[-1.0], &[1.0]], &[-1024.0, 0.0], &[Cone::NonNeg(2)], &[], &[]));
    assert_eq!((s.status, s.stop), (Status::PrimalInfeasible, Stop::Converged));
    near(&s.z, &[1.0 / 1024.0; 2], 1e-8, "z");
    assert!(s.x.is_empty() && s.s.is_empty() && s.y.is_empty());
    assert!(s.primal_objective == f64::INFINITY && s.dual_objective == f64::INFINITY);
    assert!(s.gap.is_nan() && s.primal_residual.is_nan() && s.dual_residual <= 1e-8 && (s.ray_value + 1.0).abs() < 1e-12);
    // x = 1, 2x = 3
    let s = run(&prob(&[1.0], &[], &[], &[], &[&[1.0], &[2.0]], &[1.0, 3.0]));
    assert_eq!(s.status, Status::PrimalInfeasible);
    near(&s.y, &[2.0, -1.0], 1e-7, "y");
    // min 4 x1 with x1 <= 0, x1 + x2 = 7
    let s = run(&prob(&[4.0, 0.0], &[&[1.0, 0.0]], &[0.0], &[Cone::NonNeg(1)], &[&[1.0, 1.0]], &[7.0]));
    assert_eq!((s.status, s.stop), (Status::DualInfeasible, Stop::Converged));
    near(&s.x, &[-0.25, 0.25], 1e-7, "x");
    near(&s.s, &[0.25], 1e-7, "s");
    assert!(s.y.is_empty() && s.z.is_empty());
    assert!(s.primal_objective == f64::NEG_INFINITY && s.dual_objective == f64::NEG_INFINITY);
    assert!(s.gap.is_nan() && s.dual_residual.is_nan() && s.primal_residual <= 1e-8 && (s.ray_value + 1.0).abs() < 1e-12);
}

/// The value 0 has no relative gap, so the gap must be small in the caller's units and not only on the scaled problem.
#[test]
fn absolute_gap_in_the_callers_units() {
    for (c, h) in [(1048576.0, 1.0), (1.0, 1048576.0), (4096.0, 4096.0)] {
        let s = run(&prob(&[c], &[&[-1.0], &[1.0]], &[0.0, h], &[Cone::NonNeg(2)], &[], &[]));
        assert_eq!(s.status, Status::Optimal, "{c} {h} {s:?}");
        assert!(s.gap <= 1e-8 && s.primal_objective.abs() <= 1e-8 && s.dual_objective.abs() <= 1e-8);
    }
}

/// By hand. The matrix has 10 columns of degree 2 (the variables) joined to the same two vertices. Minimum degree takes 8
/// of them (3 entries each) and leaves a full block of 4; four of the 8 are merged into it while less than 0.4 of
/// the entries are zeros: 2/15, 5/21, 9/28, 14/36, but 20/45 is too much. So 8 x 8 entries are stored, and 4 x 3.
#[test]
fn factor_entries_and_their_limit() {
    let one: &[f64] = &[1.0; 10];
    let p = prob(&[2.0; 10], &[one], &[5.0], &[Cone::NonNeg(1)], &[one], &[3.0]);
    let s = run(&p);
    assert_eq!((s.factor_entries, s.replaced_pivots), (8 * 8 + 4 * 3, 0));
    near(&s.x, &[0.3; 10], 1e-7, "x");
    near(&s.s, &[2.0], 1e-7, "s");
    near(&s.y, &[-2.0], 1e-7, "y");
    // the limit counts 34 entries of the factor without the zeros, and stored numbers up to twice the limit
    let lim = |k: usize| solve(&p, &Options { max_factor_entries: k, ..Options::default() }, &never);
    let t = lim(38).unwrap();
    assert_eq!((t.status, t.iterations, t.factor_entries, t.x), (s.status, s.iterations, s.factor_entries, s.x));
    assert_eq!(lim(37).unwrap_err(), Error::TooLarge("the factor would exceed max_factor_entries"));
    assert!(matches!(lim(0), Err(Error::TooLarge(_))));
    // five separate blocks of 2 x 2
    let eye: Vec<Vec<f64>> = (0..5).map(|i| (0..5).map(|j| if i == j { -1.0 } else { 0.0 }).collect()).collect();
    let eye: Vec<&[f64]> = eye.iter().map(|r| &r[..]).collect();
    assert_eq!(run(&prob(&[1.0; 5], &eye, &[-1.0; 5], &[Cone::NonNeg(5)], &[], &[])).factor_entries, 20);
}

/// In exact arithmetic no pivot is ever replaced (SPEC.md, Section 4); by rounding it happens. Which problems: recorded.
#[test]
fn replaced_pivots() {
    let mut hit = vec![];
    for seed in 0..60 {
        let mut r = Rng(1000 + seed);
        let (n, m) = (2 + r.below(10), 12 + r.below(20));
        let (p, v) = known_pair(&mut r, n, m, 1, 0.5);
        let s = run(&p);
        assert!((s.primal_objective - v).abs() <= 1e-6 * (1.0 + v.abs()), "{seed}");
        if s.replaced_pivots > 0 {
            hit.push((seed, s.replaced_pivots, s.iterations));
        }
    }
    assert_eq!(hit, [(22, 1, 14), (54, 1, 13), (56, 1, 9)]);
}

/// SPEC.md, Section 5: a certificate only excludes solutions of norm below about 1e8. The chain x1 >= 1, x(i+1) >= 2 x(i) has
/// the solution x(i) = 2^(i-1), and is called infeasible from about 28 variables on.
#[test]
fn chains_with_a_large_solution() {
    let chain = |n: usize, last: bool| {
        let t: Vec<_> = (0..n).map(|i| (i, i, -1.0)).chain((1..n).map(|i| (i, i - 1, 2.0))).collect();
        let (mut c, mut h) = (vec![0.0; n], vec![0.0; n]);
        c[if last { n - 1 } else { 0 }] = 1.0;
        h[0] = -1.0;
        Problem { c, g: Csc::from_triplets(n, n, &t).unwrap(), h, a: Csc::zeros(0, n), b: vec![], cones: vec![Cone::NonNeg(n)] }
    };
    assert_value(&run(&chain(16, true)), 32768.0, 1e-8);
    assert_value(&run(&chain(16, false)), 1.0, 1e-8);
    assert_eq!(run(&chain(28, true)).status, Status::DualInfeasible);
    assert_eq!(run(&chain(28, false)).status, Status::PrimalInfeasible);
    // the options move the limit
    let c = chain(24, false);
    let s = run(&c);
    assert_eq!(s.status, Status::NearlyPrimalInfeasible);
    assert!(s.dual_residual > 1e-8 && s.dual_residual < 1e-5);
    assert_eq!(with(&c, Options { tol: 1e-6, ..Options::default() }).status, Status::PrimalInfeasible);
    assert_ne!(with(&c, Options { nearly_tol: 1e-8, ..Options::default() }).status, Status::NearlyPrimalInfeasible);
}

/// The examples of SPEC.md, Section 5, and the rule that ends an iteration without progress.
#[test]
fn examples_of_the_specification() {
    // x1 >= 2, x1 <= 1, x2 <= 1e12: infeasible, and `Stalled` half way with an error of sqrt(1/2)
    let s = run(&prob(&[1.0, 0.0], &[&[-1.0, 0.0], &[1.0, 0.0], &[0.0, 1.0]], &[-2.0, 1.0, 1e12], &[Cone::NonNeg(3)], &[], &[]));
    assert_eq!(s.status, Status::Stalled);
    near(&[s.x[0], s.primal_objective, s.primal_residual], &[1.5, 1.5, 0.5f64.sqrt()], 1e-2, "half way");
    // x1 + x2 = 1, x1 + (1 + 1e-9) x2 = 2 has a solution of norm 1.4e9
    let s = run(&prob(&[0.0, 0.0], &[], &[], &[], &[&[1.0, 1.0], &[1.0, 1.0 + 1e-9]], &[1.0, 2.0]));
    assert_eq!(s.status, Status::PrimalInfeasible);
    near(&s.y, &[1.0, -1.0], 1e-6, "y");
    // x >= 1e9 + 1, x <= 1e9 is within the limits
    let s = run(&prob(&[1.0], &[&[-1.0], &[1.0]], &[-1e9 - 1.0, 1e9], &[Cone::NonNeg(2)], &[], &[]));
    assert_eq!(s.status, Status::Optimal);
    assert!((s.x[0] - 1e9).abs() < 20.0);
    // min x2 with (x1, x1, x2) in Q_3, x2 >= -1: a gap of 1
    let g: [&[f64]; 4] = [&[-1.0, 0.0], &[-1.0, 0.0], &[0.0, -1.0], &[0.0, -1.0]];
    assert_eq!(run(&prob(&[0.0, 1.0], &g, &[0.0, 0.0, 0.0, 1.0], &[Cone::Soc(3), Cone::NonNeg(1)], &[], &[])).status, Status::Stalled);
    // (t, t, 1) in Q_3: weakly infeasible
    let s = run(&prob(&[0.0], &[&[-1.0], &[-1.0], &[0.0]], &[0.0, 0.0, 1.0], &[Cone::Soc(3)], &[], &[]));
    assert_eq!(s.status, Status::NearlyPrimalInfeasible);
    assert!(s.z[0] > 1e7 && s.z[2] == -1.0);
    // the fit of sin(3t) by degree 8 at 50 points of [0, 10] (RESULTS.md); recorded: no better point in 30 iterations
    let mut t = vec![(0, 0, -1.0)];
    let mut h = vec![0.0];
    for i in 0..50 {
        let u = 10.0 * i as f64 / 49.0;
        t.extend((0..9).map(|j| (i + 1, j + 1, -u.powi(8 - j as i32))));
        h.push(-(3.0 * u).sin());
    }
    let mut c = vec![0.0; 10];
    c[0] = 1.0;
    let s = run(&Problem { c, g: Csc::from_triplets(51, 10, &t).unwrap(), h, a: Csc::zeros(0, 10), b: vec![], cones: vec![Cone::Soc(51)] });
    assert_eq!((s.status, s.stop, s.iterations), (Status::Stalled, Stop::NoProgress, 31));
}

/// The two parts of `solve`: the same result in every bit, the plan by hand, and no plan but the problem's own.
#[test]
fn planned_like_solved() {
    let mut r = Rng(11);
    for k in 0..20 {
        let (p, _) = known_pair(&mut r, 3 + k, 10 + 2 * k, k % 4, 0.5);
        let o = Options::default();
        let pl = plan(&p, &o, &never).unwrap();
        assert_eq!(format!("{:?}", solve_planned(&p, &o, &pl, &never)), format!("{:?}", solve(&p, &o, &never)));
        let s = pl.size;
        assert!(s.block <= s.numbers && s.width <= s.height && s.height <= s.rows && s.block <= s.width * s.height);
        let mut twice = pl.clone();
        twice.order[0] = twice.order[1];
        let mut larger = pl.clone();
        larger.size.numbers += 1;
        let mut short = pl;
        short.order.pop();
        for wrong in [twice, larger, short] {
            assert_eq!(solve_planned(&p, &o, &wrong, &never).unwrap_err(), Error::Dimension("the plan of another problem"));
        }
    }
    // as in `factor_entries_and_their_limit`: blocks of 8 x 8 and 4 of 3 x 1
    let one: &[f64] = &[1.0; 10];
    let p = prob(&[2.0; 10], &[one], &[5.0], &[Cone::NonNeg(1)], &[one], &[3.0]);
    let size = plan(&p, &Options::default(), &never).unwrap().size;
    assert_eq!(size, Size { numbers: 76, rows: 8 + 4 * 3, block: 64, width: 8, height: 8 });
    assert_eq!(Size::dimensions(&p), (12, 20));
}

/// By hand: the small public items.
#[test]
fn matrices_cones_options_errors() {
    let m = Csc::from_triplets(3, 4, &[(2, 3, 1.0), (1, 0, 5.0), (0, 3, 2.0), (2, 3, 0.5), (0, 0, -1.0), (1, 2, 0.0)]).unwrap();
    assert_eq!(m, Csc { nrows: 3, ncols: 4, colptr: vec![0, 2, 2, 3, 5], rowidx: vec![0, 1, 1, 0, 2], values: vec![-1.0, 5.0, 0.0, 2.0, 1.5] });
    assert_eq!(Csc::zeros(2, 3), Csc { nrows: 2, ncols: 3, colptr: vec![0; 4], rowidx: vec![], values: vec![] });
    assert_eq!(Csc::zeros(2, MAX_DIM + 1).colptr, vec![]);
    assert_eq!(Csc::default(), Csc { nrows: 0, ncols: 0, colptr: vec![], rowidx: vec![], values: vec![] });
    assert_eq!(MAX_DIM, 536_870_912);
    assert_eq!(Csc::from_triplets(MAX_DIM + 1, 1, &[]).unwrap_err(), Error::TooLarge("matrix dimensions"));
    assert_eq!([Cone::NonNeg(4).dim(), Cone::Soc(5).dim(), Cone::Rotated(6).dim()], [4, 5, 6]);
    assert_eq!(Options::default(), Options { max_iter: 100, tol: 1e-8, nearly_tol: 1e-5, max_factor_entries: usize::MAX });
    let text = [
        (Error::Dimension("a"), "dimensions do not match: a"),
        (Error::BadCone("a"), "bad cone: a"),
        (Error::BadMatrix("a"), "bad sparse matrix: a"),
        (Error::NotFinite, "the data contain NaN or infinity"),
        (Error::BadOption("a"), "bad option: a"),
        (Error::TooLarge("a"), "too large: a"),
        (Error::Cancelled, "cancelled"),
        (Error::Internal("a"), "internal error: a"),
    ];
    for (e, t) in text {
        assert_eq!(e.to_string(), t);
    }
    // the ends of the allowed ranges
    let p = prob(&[1.0], &[&[-1.0]], &[-2.0], &[Cone::NonNeg(1)], &[], &[]);
    let go = |tol: f64, nearly_tol: f64| solve(&p, &Options { tol, nearly_tol, ..Options::default() }, &never).map(|s| s.status);
    assert_eq!((go(1e-2, 1e-2), go(1e-2, 0.1)), (Ok(Status::Optimal), Ok(Status::Optimal)));
    assert!(go(1e-12, 1e-12).is_ok());
    assert!(matches!((go(1.01e-2, 0.1), go(0.99e-12, 0.1), go(1e-2, 0.11)), (Err(Error::BadOption(_)), Err(Error::BadOption(_)), Err(Error::BadOption(_)))));
}
