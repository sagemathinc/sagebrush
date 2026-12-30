//! Fixed numbers for every public function, option and output field. Unless a line says otherwise the numbers come from
//! check/fixed_values.py: KKT points enumerated in rationals, rounded once. "By hand": short enough to verify by reading. "Observed":
//! a count of this program, no mathematical value; it changes when the path of the iteration changes, and may then be renewed.

use nu_qp_active_set::{convexity, solve, Convexity, Error, Inertia, Options, Problem, RayKind, Side, Solution, Verdict};

const INF: f64 = f64::INFINITY;
const H4: [f64; 16] = [4.0, 1.0, 0.0, 1.0, 1.0, 3.0, 1.0, 0.0, 0.0, 1.0, 5.0, 2.0, 1.0, 0.0, 2.0, 6.0];
const G4: [f64; 4] = [-7.0, 3.0, -9.0, 4.0];
const A4: [f64; 12] = [1.0, 1.0, 1.0, 1.0, 1.0, -1.0, 2.0, 0.0, 0.0, 1.0, 1.0, -3.0];
const L4: [f64; 4] = [-1.0, -1.0, -INF, -2.0];

/// (h, g, a, cl, cu, l, u)
type Data<'a> = (&'a [f64], &'a [f64], &'a [f64], &'a [f64], &'a [f64], &'a [f64], &'a [f64]);

fn problem<'a>(d: Data<'a>, x0: Option<&'a [f64]>) -> Problem<'a> {
    Problem { n: d.1.len(), m: d.3.len(), h: d.0, g: d.1, a: d.2, cl: d.3, cu: d.4, l: d.5, u: d.6, x0 }
}

fn run(d: Data, x0: Option<&[f64]>, opt: Options) -> Solution {
    solve(&problem(d, x0), &opt, &|| false).expect("valid data")
}

fn plain(d: Data) -> Solution {
    run(d, None, Options::default())
}

fn near(got: &[f64], want: &[f64], tol: f64) {
    assert_eq!(got.len(), want.len());
    for (a, b) in got.iter().zip(want) {
        assert!((a - b).abs() <= tol * (1.0 + b.abs()), "{got:?} for {want:?}");
    }
}

fn inertia(positive: usize, zero: usize) -> Inertia {
    Inertia { positive, negative: 0, zero }
}

/// The working set in ascending order.
fn working(s: &Solution) -> Vec<(usize, Side)> {
    let mut w = s.working_set.clone();
    w.sort_by_key(|t| t.0);
    w
}

const T: f64 = 1e-14;

#[test]
fn definite_problems() {
    let (cl, cu, u) = ([1.0, -INF, -6.0], [1.0, 2.0, 5.0], [INF, 4.0, 3.0, 2.0]);
    let s = plain((&H4, &G4, &A4, &cl, &cu, &L4, &u));
    assert_eq!((&s.verdict, s.convexity, s.strict, s.inertia), (&Verdict::Global, Convexity::Definite, true, inertia(2, 0)));
    near(&s.x, &[1.0783289817232375, 0.22193211488250653, 0.5718015665796344, -0.8720626631853786], T);
    near(&s.y, &[0.9895561357702349, -4.326370757180157, 0.0], T);
    assert_eq!((&s.z, s.y[2]), (&vec![0.0; 4], 0.0));
    near(&[s.objective], &[-11.590078328981724], T);
    assert_eq!(working(&s), [(4, Side::Equal), (5, Side::Upper)]);
    // observed
    assert_eq!(s.iterations, 3);

    let free = plain((&H4, &G4, &[], &[], &[], &[-INF; 4], &[INF; 4]));
    near(&free.x, &[3.1147540983606556, -3.1557377049180326, 3.3524590163934427, -2.30327868852459], T);
    near(&[free.objective], &[-35.32786885245902], T);
    assert_eq!((free.inertia, free.working_set.len()), (inertia(4, 0), 0));

    let s = plain((&H4, &G4, &A4[4..], &cl[1..], &cu[1..], &L4, &u));
    near(&s.x, &[0.9441786283891547, -0.05741626794258373, 0.49920255183413076, -0.9904306220095693], T);
    near(&[s.y[0], s.y[1], s.objective], &[-4.271132376395534, 0.0, -11.889154704944179], T);
    assert_eq!((s.inertia, working(&s)), (inertia(3, 0), vec![(4, Side::Upper)]));

    let s = plain((&H4, &G4, &A4[4..], &cl[1..], &cu[1..], &L4, &[0.5, 4.0, 3.0, 2.0]));
    near(&s.x, &[0.5, -0.12295081967213115, 0.6885245901639344, -0.9795081967213115], T);
    near(&s.z, &[-2.2827868852459017, 0.0, 0.0, 0.0], T);
    near(&[s.y[0], s.objective], &[-3.819672131147541, -11.382172131147541], T);
    assert_eq!(working(&s), [(0, Side::Upper), (4, Side::Upper)]);
}

#[test]
fn an_indefinite_problem_has_two_minima_and_the_start_chooses() {
    let h = [2.0, 0.0, 1.0, 0.0, -3.0, 1.0, 1.0, 1.0, 1.0];
    let d: Data = (&h, &[-1.0, 0.5, 0.0], &[1.0; 3], &[-2.0], &[2.0], &[-1.0, -1.0, -3.0], &[2.0, 1.5, 3.0]);
    let s = plain(d);
    assert_eq!((&s.verdict, s.convexity, s.strict, s.inertia), (&Verdict::StrictLocal, Convexity::NotConvex, true, inertia(1, 0)));
    near(&s.x, &[2.0, 1.5, -3.0], T);
    near(&s.z, &[0.0, -7.0, 0.5], T);
    near(&[s.objective], &[-6.625], T);
    assert_eq!(working(&s), [(1, Side::Upper), (2, Side::Lower)]);
    let s = run(d, Some(&[0.0, -1.0, 1.0]), Options::default());
    assert_eq!((&s.verdict, s.inertia, working(&s)), (&Verdict::StrictLocal, inertia(2, 0), vec![(1, Side::Lower)]));
    near(&s.x, &[0.0, -1.0, 1.0], T);
    near(&s.z, &[0.0, 4.5, 0.0], T);
    near(&[s.objective], &[-2.5], T);
}

#[test]
fn the_shift_of_a_matrix_that_is_not_decided() {
    // B B', B = [.1 .7; .2 .3; .3 -.9]; s from the formula in SPEC.md, in 200 bits
    let mut h = [0.49999999999999994, 0.22999999999999998, -0.6, 0.22999999999999998, 0.13, -0.21, -0.6, -0.21, 0.9];
    let shift = |h: &[f64]| match convexity(h, 3, &|| false) {
        Ok(Convexity::WithinRounding(s)) => s,
        v => panic!("{v:?}"),
    };
    assert!((shift(&h) / 1.2941548508393907e-14 - 1.0).abs() < 1e-13);
    // by hand: x1 = x2 = 1, x3 = (.6 + .21 - .25)/.9, and z = Hx + g
    let d: Data = (&h, &[-1.0, -0.5, 0.25], &[], &[], &[], &[0.0; 3], &[1.0; 3]);
    let s = plain(d);
    assert_eq!((&s.verdict, s.strict, s.inertia), (&Verdict::NearGlobal, true, inertia(1, 0)));
    assert!(matches!(s.convexity, Convexity::WithinRounding(t) if t == shift(&h)));
    near(&s.x, &[1.0, 1.0, 0.56 / 0.9], T);
    near(&s.z, &[-0.27 - 0.6 * 0.56 / 0.9, -0.14 - 0.21 * 0.56 / 0.9, 0.0], T);
    h[1] = 0.23000000000000004;
    assert!((shift(&h) / 1.9636193346883601e-14 - 1.0).abs() < 1e-13);
}

#[test]
fn a_stiff_penalty_is_solved_to_all_digits() {
    // 1/2|x - c|^2 + rho/2 (sum x - 1)^2, c_i = sin(i) to 3 digits; numbers from the closed form in rationals. Round 3 gave x3 = 0
    let n = 200;
    let c: Vec<f64> = (1..=n).map(|i| (f64::from(i).sin() * 1e3).round() / 1e3).collect();
    let n = c.len();
    let h: Vec<f64> = (0..n * n).map(|t| 1e10 + f64::from(u8::from(t % (n + 1) == 0))).collect();
    let g: Vec<f64> = c.iter().map(|v| -(v + 1e10)).collect();
    let none = (vec![-INF; n], vec![INF; n]);
    let s = plain((&h, &g, &[], &[], &[], &none.0, &none.1));
    assert_eq!((&s.verdict, s.convexity, s.inertia), (&Verdict::Global, Convexity::Definite, inertia(n, 0)));
    near(&[s.x[0], s.x[1], s.x[2], s.x[n - 1]], &[0.84582468986511, 0.9138254833221412, 0.14582583427428958, -0.8681741046905541], 1e-9);
    near(&[s.objective], &[-5000000050.260441], T);
}

#[test]
fn rays() {
    // by hand: H = v v', v = (1, -1); d = (1, 1) with g'd = -4; the start is moved onto x1 + x2 >= 2
    let s = plain((&[1.0, -1.0, -1.0, 1.0], &[-1.0, -3.0], &[1.0, 1.0], &[2.0], &[INF], &[-INF; 2], &[INF; 2]));
    let Verdict::Unbounded(r) = &s.verdict else { panic!("{s:?}") };
    assert_eq!((&r.d[..], r.kind, r.exact), (&[1.0, 1.0][..], RayKind::Linear, true));
    assert_eq!((s.convexity, s.inertia, s.strict, s.y, s.z), (Convexity::Semidefinite, Inertia::default(), false, vec![0.0], vec![0.0; 2]));
    // 0.1 d2 = 0.3 d3 holds for (3, 1) in decimals only: 0.3 (0.1) is above (below) its decimal
    let s = plain((&[1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0], &[0.0, -1.0, -1.0], &[0.0, 0.1, -0.3], &[0.0], &[0.0], &[-INF; 3], &[INF; 3]));
    let Verdict::Unbounded(r) = &s.verdict else { panic!("{s:?}") };
    assert_eq!((&r.d[..], r.kind, r.exact), (&[0.0, 3.0, 1.0][..], RayKind::Linear, false));
    // d'Hd = -1 along x2
    let s = plain((&[1.0, 0.0, 0.0, -1.0], &[0.0; 2], &[], &[], &[], &[-1.0, 0.0], &[1.0, INF]));
    assert!(matches!(&s.verdict, Verdict::Unbounded(r) if r.d == [0.0, 1.0] && r.kind == RayKind::NegativeCurvature && r.exact));
}

#[test]
fn farkas_vectors() {
    let farkas = |d: Data| match plain(d).verdict {
        Verdict::Infeasible(f) => f,
        v => panic!("{v:?}"),
    };
    // by hand: 2 x1 + 3 x2 <= 11 on the box, the row asks for 14
    let f = farkas((&[1.0, 0.0, 0.0, 1.0], &[0.0; 2], &[2.0, 3.0, 1.0, -1.0], &[14.0, -5.0], &[20.0, 5.0], &[0.0; 2], &[4.0, 1.0]));
    assert_eq!((&f.y[..], &f.z[..], f.radius, &f.unit[..]), (&[1.0, 0.0][..], &[-2.0, -3.0][..], INF, &[1.0, 1.0][..]));
    assert!(f.margin > 3.0 - 1e-13 && f.margin <= 3.0);
    // the other sides: 2 x1 + 3 x2 >= -2, the row allows -14; h11 = 2^10 makes the unit of x1 2^-5
    let f = farkas((&[1024.0, 0.0, 0.0, 1.0], &[0.0; 2], &[2.0, 3.0, 1.0, -1.0], &[-20.0, -5.0], &[-14.0, 5.0], &[-1.0, 0.0], &[4.0, 9.0]));
    assert_eq!((&f.y[..], &f.z[..], f.radius, &f.unit[..]), (&[-1.0, 0.0][..], &[2.0, 3.0][..], INF, &[0.03125, 1.0][..]));
    assert!(f.margin > 12.0 - 1e-12 && f.margin <= 12.0);
    // .1 x1 + .3 x2 >= 1, .3 x1 + .1 x2 >= 1, .1 x1 + .1 x2 <= .4, no bounds: the sum of the rows is 0 up to rounding of the data only,
    // so the radius is finite: value / sum |A'y|, both in rationals
    let f = farkas((&[1.0, 0.0, 0.0, 1.0], &[0.0; 2], &[0.1, 0.3, 0.3, 0.1, 0.1, 0.1], &[1.0, 1.0, -INF], &[INF, INF, 0.4], &[-INF; 2], &[INF; 2]));
    assert_eq!((&f.y[..], &f.z[..]), (&[1.0, 1.0, -4.0][..], &[0.0, 0.0][..]));
    assert!(f.margin > 0.4 - 1e-13 && f.margin <= 0.3999999999999999);
    assert!(f.radius <= 7205759403792792.0 && f.radius > 7205759403792792.0 * (1.0 - 1e-12), "{:e}", f.radius);
}

#[test]
fn options() {
    // nearest point to 0 with x1 + 2 x2 >= 1: (1, 2)/5, from a start that misses the row by 2e-5 (by hand)
    let d: Data = (&[1.0, 0.0, 0.0, 1.0], &[0.0; 2], &[1.0, 2.0], &[1.0], &[INF], &[-INF; 2], &[INF; 2]);
    let x0 = Some(&[0.2, 0.39999][..]);
    let lim = |k: usize, feas_tol: f64| run(d, x0, Options { max_iter: Some(k), feas_tol, ..Options::default() });
    let s = lim(0, 1e-9);
    assert_eq!((&s.verdict, &s.x[..], s.iterations), (&Verdict::IterationLimit { feasible: false }, &[0.2, 0.39999][..], 0));
    near(&[s.residuals.rows * 1e5, s.residuals.rows_rel * 1e5, s.objective], &[2.0, 2.0 / 0.99998, 0.09999600005], 1e-10);
    // the projection onto the row: x0 + 2e-5 (1, 2)/5
    let s = lim(1, 1e-9);
    assert_eq!((&s.verdict, s.iterations), (&Verdict::IterationLimit { feasible: true }, 1));
    near(&s.x, &[0.200004, 0.399998], T);
    // with a tolerance of 1e-3 phase 1 has nothing to do, and the first step does not repair the row
    let s = lim(1, 1e-3);
    assert_eq!((&s.verdict, &s.x[..]), (&Verdict::IterationLimit { feasible: false }, &[0.2, 0.39999][..]));
    for tol in [1e-9, 1e-3] {
        let s = run(d, x0, Options { feas_tol: tol, ..Options::default() });
        near(&s.x, &[0.2, 0.4], T);
        near(&[s.y[0], s.objective], &[0.2, 0.1], T);
        assert_eq!((s.verdict, s.inertia), (Verdict::Global, inertia(1, 0)));
    }
    // x1 (x2 - 1 - 1e-5) - x2 at (0, 1): the multiplier of x1 <= 0 is 1e-5 beside terms of 1
    let d: Data = (&[0.0, 1.0, 1.0, 0.0], &[-1.0 - 1e-5, -1.0], &[], &[], &[], &[-1.0, 0.0], &[0.0, 1.0]);
    for (opt_tol, strict) in [(1e-9, true), (1e-3, false)] {
        let s = run(d, None, Options { opt_tol, ..Options::default() });
        assert_eq!((&s.x[..], s.strict), (&[0.0, 1.0][..], strict), "{s:?}");
        assert_eq!(s.verdict, if strict { Verdict::StrictLocal } else { Verdict::KktPoint });
        near(&[s.z[0] * 1e5, s.z[1], s.objective], &[-1.0, -1.0, -1.0], 1e-10);
    }
    // beside it an LP, min -1e-5 x3 - x4 with x3 + x4 <= 1.5 on [0, 1]^2, solution (0.5, 1): it is found only after opt_tol has been
    // lowered, but `strict` still goes by opt_tol as given
    let mut h = [0.0; 16];
    (h[1], h[4]) = (1.0, 1.0);
    let d: Data = (&h, &[-1.0 - 1e-5, -1.0, -1e-5, -1.0], &[0.0, 0.0, 1.0, 1.0], &[-INF], &[1.5], &[-1.0, 0.0, 0.0, 0.0], &[0.0, 1.0, 1.0, 1.0]);
    for (opt_tol, strict) in [(1e-9, true), (1e-3, false)] {
        let s = run(d, None, Options { opt_tol, ..Options::default() });
        assert_eq!((&s.x[..], s.strict), (&[0.0, 1.0, 0.5, 1.0][..], strict), "{s:?}");
    }
    let o = Options::default();
    assert_eq!((o.max_iter, o.feas_tol, o.opt_tol), (None, 1e-9, 1e-9));
}

#[test]
fn residuals_of_a_minimiser_that_is_no_double() {
    // 49 (1/49) is 1 - 2^-53 in doubles; the terms are 1 and 1
    let s = plain((&[49.0], &[-1.0], &[], &[], &[], &[-INF], &[INF]));
    assert_eq!((s.x[0], s.residuals.stationarity, s.residuals.stationarity_rel), (1.0 / 49.0, 2f64.powi(-53), 2f64.powi(-54)));
    assert_eq!((s.residuals.rows, s.residuals.rows_rel, s.residuals.bounds), (0.0, 0.0, 0.0));
}

#[test]
fn limits_and_messages() {
    let c = |h: &[f64], n| convexity(h, n, &|| false);
    assert_eq!(c(&[], 0), Err(Error::Dimension("H")));
    assert_eq!(c(&[1.0; 3], 2), Err(Error::Dimension("H")));
    // no size is refused, and n^2 or m n beyond a usize is a wrong length
    assert_eq!(c(&[1.0; 3], usize::MAX), Err(Error::Dimension("H")));
    assert_eq!(c(&[1.0, 0.0, 1e-3, 1.0], 2), Err(Error::NotSymmetric { i: 1, j: 0 }));
    assert_eq!(c(&[f64::NAN], 1), Err(Error::NotFinite("H")));
    assert_eq!(convexity(&[1.0], 1, &|| true), Err(Error::Cancelled));
    let p = Problem { n: 1, m: 0, h: &[], g: &[], a: &[], cl: &[], cu: &[], l: &[], u: &[], x0: None };
    assert_eq!(solve(&p, &Options::default(), &|| false).unwrap_err(), Error::Dimension("H"));
    assert_eq!(solve(&Problem { n: usize::MAX, ..p }, &Options::default(), &|| false).unwrap_err(), Error::Dimension("H"));
    let two = Problem { n: 2, m: usize::MAX, h: &[1.0, 0.0, 0.0, 1.0], g: &[0.0; 2], ..p };
    assert_eq!(solve(&two, &Options::default(), &|| false).unwrap_err(), Error::Dimension("A"));
    // scaled numbers up to 1e140 are accepted; h = 1 needs no scaling
    let bounded = |l: f64| solve(&problem((&[1.0], &[1.0], &[], &[], &[], &[l], &[INF]), None), &Options::default(), &|| false);
    assert_eq!((bounded(-0.9e140).map(|s| s.x), bounded(-1.1e140).unwrap_err()), (Ok(vec![-1.0]), Error::Range));
    for t in [0.9e-13, 1.1e-3] {
        let p = problem((&[1.0], &[1.0], &[], &[], &[], &[0.0], &[INF]), None);
        assert_eq!(solve(&p, &Options { feas_tol: t, ..Options::default() }, &|| false).unwrap_err(), Error::BadOption("feas_tol"));
        assert_eq!(solve(&p, &Options { opt_tol: t, ..Options::default() }, &|| false).unwrap_err(), Error::BadOption("opt_tol"));
    }
    for (e, t) in [
        (Error::Dimension("H"), "wrong length: H"),
        (Error::NotFinite("g"), "NaN or infinite entry in g"),
        (Error::NotSymmetric { i: 2, j: 1 }, "H is not symmetric at (2, 1)"),
        (Error::BoundsCrossed { index: 3 }, "lower bound above upper bound at constraint 3"),
        (Error::InfiniteBound { index: 4 }, "infinite bound on the wrong side at constraint 4"),
        (Error::BadOption("opt_tol"), "bad option: opt_tol"),
        (Error::Range, "scaling the data leaves the range of doubles"),
        (Error::Cancelled, "cancelled"),
    ] {
        assert_eq!(e.to_string(), t);
    }
}

#[test]
fn a_bound_that_is_a_maximum_is_left() {
    // by hand: -x^2/2 on [-1, 0], and -x^2/2 - 2 x on [-5, -2], start at the stationary point
    for (g, l, u, f) in [(0.0, -1.0, 0.0, -0.5), (-2.0, -5.0, -2.0, -2.5)] {
        let s = plain((&[-1.0], &[g], &[], &[], &[], &[l], &[u]));
        assert_eq!((s.verdict, s.x[0], s.objective, s.z[0]), (Verdict::StrictLocal, l, f, g - l));
    }
}

#[test]
fn iterations_of_both_runs_are_counted() {
    // (x1 - x2)^2/2 - x1 + x2 is -1/2 on the line x1 = x2 + 1 (by hand). From 1e9 (1, 1) the first run stays far out on it, so all is
    // solved again from 0: the answer is near 0, and the count that of a run from 0 and more
    let d: Data = (&[1.0, -1.0, -1.0, 1.0], &[-1.0, 1.0], &[], &[], &[], &[-INF; 2], &[INF; 2]);
    let (near0, far) = (plain(d), run(d, Some(&[1e9, 1e9 + 3.0]), Options::default()));
    assert_eq!((near0.objective, far.objective, &far.x), (-0.5, -0.5, &near0.x));
    assert!(far.iterations > near0.iterations, "{} {}", far.iterations, near0.iterations);
    // both runs share one limit
    let k = far.iterations - 1;
    let s = run(d, Some(&[1e9, 1e9 + 3.0]), Options { max_iter: Some(k), ..Options::default() });
    assert!(matches!(s.verdict, Verdict::IterationLimit { .. }) && s.iterations == k, "{s:?}");
}

/// I + rho a a', beside `first` variables without the second part
fn ranks(a: &[f64], rho: f64, first: usize) -> Vec<f64> {
    let a: Vec<f64> = vec![0.0; first].into_iter().chain(a.iter().copied()).collect();
    let n = a.len();
    (0..n * n).map(|t| f64::from(u8::from(t % (n + 1) == 0)) + rho * a[t / n] * a[t % n]).collect()
}

// The findings of review round 4. The data are exact integers; x, f, working sets and inertias from check/fixed_values.py.

#[test]
fn a_last_step_that_a_bound_stops_is_taken() {
    // x was wrong by 2e-4, 8e-3 and 6e-6, with an empty working set
    let case = |h: [f64; 4], g: [f64; 2], l: [f64; 2], u: [f64; 2], x: [f64; 2], f: f64, w: (usize, Side)| {
        let s = plain((&h, &g, &[], &[], &[], &l, &u));
        assert_eq!((&s.verdict, s.convexity, s.inertia, s.strict, working(&s)), (&Verdict::Global, Convexity::Definite, inertia(1, 0), true, vec![w]));
        near(&s.x, &x, T);
        near(&[s.objective], &[f], T);
    };
    let (r, k) = (4e12, 9e13);
    case([r + 1.0, r, r, r + 1.0], [4000000000009.0, 4000000000008.0], [-1.0, -7.0], [8.0, 0.0], [-1.0, -1.9999999999995e-12], -2000000000008.5, (0, Side::Lower));
    case([k + 1.0, -k, -k, k + 1.0], [-90000000000002.0, 90000000000003.0], [-5.0, -INF], [0.0, INF], [0.0, -1.0000000000000222], -45000000000002.5, (0, Side::Upper));
    case([1e10 + 1.0, 2e10, 2e10, 4e10 + 1.0], [50000000003.0, 99999999996.0], [-INF; 2], [INF, 0.0], [-4.9999999998, 0.0], -125000000002.5, (1, Side::Upper));
}

#[test]
fn a_wrong_multiplier_below_the_terms_of_the_gradient_leaves() {
    // multipliers of 1.67 and 0.75 beside terms of 1e14 were taken for 0: x2 = 0 and x2 = 2
    let s = plain((&ranks(&[2.0, -3.0, 3.0], 1e13, 0), &[20000000000006.0, -29999999999997.0, 29999999999993.0], &[], &[], &[], &[-4.0, 0.0, -INF], &[INF, 3.0, INF]));
    assert_eq!((&s.verdict, s.inertia, working(&s)), (&Verdict::Global, inertia(2, 0), vec![(0, Side::Lower)]));
    near(&s.x, &[-4.0, 0.833333333333312, 3.166666666666688], T);
    let d: Data = (&ranks(&[0.0, 3.0, 2.0], 1e13, 0), &[7.0, -149999999999996.0, -99999999999996.0], &[-2.0, -3.0, 2.0], &[6.0], &[INF], &[-INF; 3], &[INF, 2.0, INF]);
    let s = plain(d);
    assert_eq!((&s.verdict, s.inertia, working(&s)), (&Verdict::Global, inertia(3, 0), vec![]));
    near(&s.x, &[-7.0, 1.7692307692307248, -0.15384615384618344], T);
}

#[test]
fn a_real_curvature_beside_large_ones_is_seen_for_every_h() {
    // 1/2|x - (3, 0)|^2 + 5e13 (x1 + x2 - 1)^2 beside x3 >= 0 of cost 1, and beside -x3^2/2 on [0, 1]: x was (1, 0, .), the inertia (1, 0, 1)
    let r = 1e14;
    let g = |g3: f64| [-r - 3.0, -r, g3];
    for (h33, g3, u3, x3, f, verdict, side) in [(0.0, 1.0, INF, 0.0, -50000000000003.5, Verdict::Global, Side::Lower), (-1.0, 0.0, 1.0, 1.0, -50000000000004.0, Verdict::StrictLocal, Side::Upper)] {
        let h = [r + 1.0, r, 0.0, r, r + 1.0, 0.0, 0.0, 0.0, h33];
        let d: Data = (&h, &g(g3), &[], &[], &[], &[-INF, -INF, 0.0], &[INF, INF, u3]);
        for x0 in [None, Some(&[2.0, -1.0, 0.0][..])] {
            let s = run(d, x0, Options::default());
            assert_eq!((&s.verdict, s.inertia, s.strict, working(&s)), (&verdict, inertia(2, 0), true, vec![(2, side)]));
            near(&s.x, &[2.000000000000005, -0.999999999999995, x3], T);
            near(&[s.objective, s.z[2]], &[f, if h33 == 0.0 { 1.0 } else { -1.0 }], T);
        }
    }
}

#[test]
fn a_real_curvature_of_an_undecided_h_is_seen() {
    // the integers of H are too long for the exact test; x was (-2.22, 7e-9, 0.33)
    let h = ranks(&[2.0, 3.0], 1e14, 1);
    let s = plain((&h, &[-4.0, -199999999999997.0, -299999999999995.0], &[-3.0, 1.0, 1.0, 2.0, -1.0, 2.0], &[7.0, -12.0], &[INF; 2], &[-5.0, 0.0, -2.0], &[INF, 1.0, INF]));
    assert!(matches!(s.convexity, Convexity::WithinRounding(_)));
    assert_eq!((&s.verdict, s.inertia, working(&s)), (&Verdict::NearGlobal, inertia(2, 0), vec![(3, Side::Lower)]));
    near(&s.x, &[-2.1271186440677976, 0.8559322033898292, -0.23728813559322248], T);
    near(&[s.y[0], s.y[1]], &[2.0423728813559325, 0.0], T);
}

#[test]
fn a_small_step_beside_a_large_x_is_taken() {
    // x near 1.7e9 (0, 2, -2, 2); a step of 1e-10 of x was nothing: x4 stopped at its bound, 0.12 away
    let t = 1.7e9;
    let h = [26.0, -18.0, -15.0, 29.0, -18.0, 14.0, 11.0, -21.0, -15.0, 11.0, 21.0, -27.0, 29.0, -21.0, -27.0, 41.0];
    let g = [-(-36.0 + 30.0 + 58.0) * t, -(28.0 - 22.0 - 42.0) * t, -(22.0 - 42.0 - 54.0) * t - 4.0, -(-42.0 + 54.0 + 82.0) * t + 4.0];
    let s = plain((&h, &g, &[0.0, -3.0, 4.0, 3.0], &[-INF], &[2.0 - 8.0 * t], &[-INF, 2.0 + 2.0 * t, -INF, 1.0 + 2.0 * t], &[3.0, 2.0 + 2.0 * t, INF, INF]));
    assert_eq!((&s.verdict, s.inertia, working(&s)), (&Verdict::Global, inertia(2, 0), vec![(1, Side::Equal), (4, Side::Upper)]));
    for (x, want) in s.x.iter().zip([0.799410715670311, 3400000002.0, -3399999998.8425217, 3400000001.123362]) {
        assert!((x - want).abs() < 2e-6, "{:?}", s.x);
    }
}

#[test]
fn a_large_penalty_beside_a_linear_variable() {
    // 1/2|x - c|^2 + rho/2 (sum x - 1)^2 + s, s >= 0, c whole numbers: x = c - t, t = rho (sum c - 1)/(1 + n rho)
    for (n, rho) in [(50, 3e12), (60, 1e13)] {
        let c: Vec<f64> = (1..=n).map(|i| (9.0 * f64::from(i).sin()).round()).collect();
        let k = c.len() + 1;
        let mut h = vec![0.0; k * k];
        for i in 0..k - 1 {
            for j in 0..k - 1 {
                h[i * k + j] = rho + f64::from(u8::from(i == j));
            }
        }
        let g: Vec<f64> = c.iter().map(|v| -(v + rho)).chain([1.0]).collect();
        let (mut l, u) = (vec![-INF; k], vec![INF; k]);
        l[k - 1] = 0.0;
        let s = plain((&h, &g, &[], &[], &[], &l, &u));
        assert_eq!((&s.verdict, s.inertia, s.strict), (&Verdict::Global, inertia(k - 1, 0), true));
        let t = (c.iter().sum::<f64>() - 1.0) / (1.0 / rho + c.len() as f64);
        let want: Vec<f64> = c.iter().map(|v| v - t).chain([0.0]).collect();
        near(&s.x, &want, 1e-12);
    }
}

/// n, m, H, g, A, cl, cu, l, u and perhaps x0, one after the other
fn solved(t: &str) -> Solution {
    let v: Vec<f64> = t.split_whitespace().map(|w| w.parse().unwrap()).collect();
    let (n, m) = (v[0] as usize, v[1] as usize);
    let mut from = 2;
    let mut part = |k: usize| {
        from += k;
        &v[from - k..from]
    };
    let d: Data = (part(n * n), part(n), part(m * n), part(m), part(m), part(n), part(n));
    let x0 = &v[2 + n * (n + 3) + m * (n + 2)..];
    run(d, Some(x0).filter(|x| !x.is_empty()), Options::default())
}

// Small problems that one rule of the last steps decides: with the rule changed the answer is another one. Found by a search over changed programs.

#[test]
fn last_steps_end_at_the_minimiser() {
    for (t, verdict, strict, positive, x) in [
        (
            "5 1 400000013 0 199999995 -200000005 -199999989 0 13 12 -1 -3 199999995 12 100000013 -99999999 -100000007 -200000005 -1 -99999999 100000002 99999996 -199999989 -3 -100000007 99999996 100000010 400000002 5 200000003 -200000002 -199999997 1 0 -2 0 -1 -3 inf -2 0 -2 0 -2 inf inf inf inf inf",
            Verdict::Global, false, 3, &[64.00000055, 0.0, 13.00000011, 145.00000132, -2.0][..],
        ),
        (
            "2 0 40000000000001 -40000000000000 -40000000000000 40000000000000 -39999999999998 39999999999996 2 -5 inf inf",
            Verdict::Global, true, 2, &[2.0, 1.0000000000001][..],
        ),
        (
            "4 1 1000000000000001 -3000000000000000 -2000000000000000 0 -3000000000000000 9000000000000001 6000000000000000 0 -2000000000000000 6000000000000000 4000000000000001 0 0 0 0 -1 -1999999999999993 5999999999999994 4000000000000006 -2 1 2 -3 3 1 inf -5 -inf -inf 0 1 3 3 3",
            Verdict::StrictLocal, true, 2, &[-5.0, 3.0, -8.0, 3.0][..],
        ),
        (
            "4 0 10000000000001 20000000000000 10000000000000 0 20000000000000 40000000000001 20000000000000 0 10000000000000 20000000000000 10000000000001 0 0 0 0 0 -30000000000002 -59999999999997 -29999999999995 -1 2 0 -3 0 inf 5 inf 3",
            Verdict::Global, true, 2, &[3.99999999999996, 0.99999999999992, -3.0, 3.0][..],
        ),
        (
            "4 2 1 0 0 0 0 900000000001 600000000000 0 0 600000000000 400000000001 0 0 0 0 0 -1 300000000002 199999999995 -2 2 3 -1 -2 0 1 1 1 5 -3 inf inf -inf -1 -inf 0 inf inf 0 3",
            Verdict::Global, true, 2, &[3.0, -0.33333333333185183, 0.0, 2.222222222219753e-12][..],
        ),
        (
            "4 2 1 0 0 0 0 400000000001 0 0 0 0 1 0 0 0 0 0 -9 -399999999993 -1 -2 -3 -1 -3 -1 1 -2 0 2 5 -4 inf inf -inf 0 -inf 0 inf inf inf 3",
            Verdict::Global, true, 3, &[3.0, 0.999999999975, -5.0, 2.49999999999375e-11][..],
        ),
        (
            "4 2 4000000000000001 4000000000000000 2000000000000000 0 4000000000000000 4000000000000001 2000000000000000 0 2000000000000000 2000000000000000 1000000000000001 0 0 0 0 -1 6000000000000007 6000000000000008 2999999999999996 2 3 -1 -2 0 -2 2 1 1 -19 11 inf inf -inf -inf -inf 0 inf 5 inf 3",
            Verdict::StrictLocal, true, 1, &[-2.7500000000000004, -1.916666666666667, 6.333333333333332, 3.0][..],
        ),
    ] {
        let s = solved(t);
        assert_eq!((&s.verdict, s.strict, s.inertia), (&verdict, strict, inertia(positive, 0)), "{t}");
        near(&s.x, x, 1e-14);
    }
}

#[test]
fn last_steps_along_flat_directions() {
    // by hand: H d = 0 and g'd < 0 for the doubles, or (the last) d'Hd = 0 with slope 1699999999 + x3 < 0
    for (t, d) in [
        ("3 0 0.25 0.25 -0.1 0.25 0.25 -0.1 -0.1 -0.1 0.04000000000000001 -0.8 -0.5 0.5 -1 -inf -inf inf inf inf", [1.0, -1.0, 0.0]),
        ("3 0 0.36 -0.36 0.3 -0.36 0.36 -0.3 0.3 -0.3 0.25 0 -0.1 -0.5 -inf -inf -inf inf inf inf", [1.0, 1.0, 0.0]),
        ("3 0 0 0 0 0 0.09 0.24 0 0.24 0.6400000000000001 -0.2 -0.5 0.2 -inf -inf -inf inf inf inf", [1.0, 0.0, 0.0]),
        ("3 0 0 0 1 0 1 1 1 1 -1 1699999999 5100000001 5099999999 -3400000000 -3400000000 -1700000000 inf inf -1699999998", [1.0, 0.0, 0.0]),
    ] {
        let s = solved(t);
        assert!(matches!(&s.verdict, Verdict::Unbounded(r) if r.d == d && r.kind == RayKind::Linear && r.exact), "{s:?}");
    }
    // by hand: Hx = 0 at x = (1, 1.6, 1.5, -.65, 0), so the smallest value is 0
    let s = solved("5 0 11 -2 0 12 -5 -2 14 -11 6 7 0 -11 10 -4 -5 12 6 -4 24 -2 -5 7 -5 -2 5 0 0 0 0 0 1 -inf -inf -inf -inf 1 inf inf 4 inf");
    assert_eq!((&s.verdict, s.inertia, s.strict), (&Verdict::Global, inertia(3, 1), false));
    near(&[s.objective], &[0.0], T);
    // by hand: f = .5 (.375 x2 + 3/512 x3)^2 is 0 at x2 = x3 = 0. All terms of the gradient are rounding errors there
    let s = solved("4 1 0 0 0 0 0 0.140625 0.002197265625 0 0 0.002197265625 3.4332275390625e-05 0 0 0 0 0 0 0 0 0 8192 -256 -8 128 -128 -128 -0.03125 0 -64 -8 0.0625 0.5 32 2");
    assert_eq!(s.verdict, Verdict::Global);
    near(&[s.objective], &[0.0], T);
    // by hand: 2 (x1 + x2 + 1/4)^2 + x3^2/2 - 1/8 is smallest on a line. The row that stops x there has the multiplier 0, which came out as
    // 4e-33 beside a gradient component without other terms, and the point as strict
    let s = solved("3 4 4 4 0 4 4 0 0 0 1 1 1 0 1 0 0 -2 3 1 -3 0 2 2 -1 1 -4 -3 -inf -inf inf 3 inf inf -inf -inf -inf inf inf inf 0 -3 1");
    assert_eq!((&s.verdict, s.strict, working(&s)), (&Verdict::Global, false, vec![(4, Side::Lower)]));
    near(&[s.objective, s.x[0] + s.x[1], s.x[2]], &[-0.125, -0.25, 0.0], T);
}

#[test]
fn an_empty_set_far_from_the_origin() {
    // by hand: 3 x1 >= -10199999997 on the box, the row -3 x1 >= 10200000001 is missed by 4. The end of an endless exchange of two constraints
    let s = solved("2 2 -2 0 0 1 -6800000000 -3400000000 -1 -2 -3 0 -inf 10200000001 -3399999998 10200000006 -3399999999 3400000001 -3399999998 3400000001");
    let Verdict::Infeasible(f) = &s.verdict else { panic!("{s:?}") };
    assert_eq!((&f.y[..], &f.z[..], f.radius), (&[0.0, 1.0][..], &[3.0, 0.0][..], INF));
    assert!(f.margin > 4.0 - 1e-12 && f.margin <= 4.0);
}

#[test]
fn a_slope_that_cannot_be_followed_at_once_is_no_minimum() {
    // f falls along a direction without curvature that nothing stops, but its first form does not pass the test for rays: the iteration has to
    // go on, and not end there as `Global`. In whole numbers: H d = 0, A d = (46, 0, 0, 58, 53) >= 0, d >= 0, g'd = -244
    let s = solved("7 5 4000000000009 3999999999991 2000000000003 -4000000000003 2000000000003 -4000000000009 2000000000006 3999999999991 4000000000009 1999999999997 -3999999999997 1999999999997 -3999999999991 1999999999994 2000000000003 1999999999997 1000000000001 -2000000000001 1000000000001 -2000000000003 1000000000002 -4000000000003 -3999999999997 -2000000000001 4000000000001 -2000000000001 4000000000003 -2000000000002 2000000000003 1999999999997 1000000000001 -2000000000001 1000000000001 -2000000000003 1000000000002 -4000000000009 -3999999999991 -2000000000003 4000000000003 -2000000000003 4000000000009 -2000000000006 2000000000006 1999999999994 1000000000002 -2000000000002 1000000000002 -2000000000006 1000000000004 -2000000000002 -2000000000002 -1000000000000 2000000000001 -1000000000004 1999999999999 -999999999997 0 3 -3 1 3 -1 -3 -2 -2 3 2 -2 -1 3 -1 2 3 0 -3 2 1 -2 -3 -2 0 1 3 1 3 -1 -2 0 3 -2 -1 -24 14 9 7 -13 inf inf inf inf inf -3 -2 0 -3 -4 0 0 inf inf inf inf inf inf inf");
    let Verdict::Unbounded(r) = &s.verdict else { panic!("{s:?}") };
    assert_eq!((&r.d[..], r.kind, r.exact), (&[8.0, 0.0, 37.0, 23.0, 55.0, 31.0, 0.0][..], RayKind::Linear, true));
}

// Review round 5: `Infeasible` is given only if there is no feasible point at all. By hand, in powers of two.

fn e2(k: i32) -> f64 {
    2f64.powi(k)
}

#[test]
fn a_small_coefficient_makes_no_empty_set() {
    // x1 - 2^c x2 >= 2^b, x1 <= 0, k times: the point nearest to 0 has x1 = 0, x2 = -2^(b - c), y = 2^(b - 2c)
    for (k, c, b, start) in [(1, -34, -34, false), (1, -34, -41, false), (1, -40, -40, true), (1, -34, -34, true), (10, -30, -30, false), (60, -28, -28, false), (1, -34, 26, false)] {
        let n = 2 * k;
        let h: Vec<f64> = (0..n * n).map(|t| f64::from(u8::from(t % (n + 1) == 0))).collect();
        let a: Vec<f64> = (0..k * n).map(|t| if t % n == 2 * (t / n) { 1.0 } else if t % n == 2 * (t / n) + 1 { -e2(c) } else { 0.0 }).collect();
        let every = |p: f64, q: f64| -> Vec<f64> { (0..n).map(|j| if j % 2 == 0 { p } else { q }).collect() };
        let (u, x, g) = (every(0.0, INF), every(0.0, -e2(b - c)), vec![0.0; n]);
        let s = run((&h, &g, &a, &vec![e2(b); k], &vec![INF; k], &vec![-INF; n], &u), start.then_some(&x[..]), Options::default());
        assert_eq!(s.verdict, Verdict::Global, "{k} {c} {b}");
        for j in 0..n {
            assert!((s.x[j] - x[j]).abs() <= 1e-12 * e2(b - c), "{k} {c} {b}: {:?}", s.x);
        }
        assert!(s.y.iter().all(|y| (y / e2(b - 2 * c) - 1.0).abs() < 1e-12));
    }
}

#[test]
fn rows_that_are_nearly_parallel_meet_far_out() {
    // x1 + x2 >= 2^b, x1 + (1 - 2^c) x2 <= 0 meet at x2 = 2^(b - c); as equations; and with other units of the rows. The right answer or none
    for c in [-24, -32, -36, -40, -46, -50] {
        for b in [-60, -10, 0, 40] {
            for (eq, unit) in [(false, 0), (true, 0), (false, 30), (true, -30)] {
                let r = e2(unit);
                let (cl, cu) = ([e2(b), if eq { 0.0 } else { -INF }], [if eq { e2(b) } else { INF }, 0.0]);
                let s = plain((&[1.0, 0.0, 0.0, 1.0], &[0.0; 2], &[1.0, 1.0, r, r * (1.0 - e2(c))], &cl, &cu, &[-INF; 2], &[INF; 2]));
                match s.verdict {
                    Verdict::Global => near(&[s.x[1] / e2(b - c)], &[1.0], 1e-3),
                    v => assert_eq!(v, Verdict::Unresolved, "{c} {b} {eq} {unit}"),
                }
            }
        }
    }
}

#[test]
fn an_empty_set_is_proved_by_exact_multipliers() {
    // x1 + x3 >= 1, (1 + e) x1 + x3 <= 0, 0 <= x3 <= u, e = 2^-36: feasible if and only if e u >= 1 + e. The rounded multipliers (1, -1)
    // leave a part of x1 of size e, the exact ones (1 + e, -1) charge x3 with e u
    let e = e2(-36);
    let set = |u: f64| plain((&[1.0, 0.0, 0.0, 1.0], &[0.0; 2], &[1.0, 1.0, 1.0 + e, 1.0], &[1.0, -INF], &[INF, 0.0], &[-INF, 0.0], &[INF, u]));
    for k in [37, 40, 46] {
        let v = set(e2(k)).verdict;
        assert!(matches!(v, Verdict::Global | Verdict::Unresolved), "{k}: {v:?}");
    }
    let Verdict::Infeasible(f) = set(e2(20)).verdict else { panic!("{:?}", set(e2(20))) };
    let left = (1.0 + f.y[1] * (1.0 + e)).abs();
    assert!(f.y[0] == 1.0 && (f.y[1] + 1.0).abs() <= e && f.z == [0.0, -(1.0 + f.y[1])] && left > 0.0, "{f:?}");
    let value = 1.0 + f.z[1] * e2(20);
    assert!((f.margin / value - 1.0).abs() < 1e-12 && (f.radius * f.unit[0] * left / value - 1.0).abs() < 1e-4, "{f:?}");
}

#[test]
fn an_empty_set_in_other_units() {
    // x1 + 3 x2 >= 1, x1 - 2 x2 >= 1, -3 x1 + x2 >= 0: weights 1, 2, 1 for x2, that is y = (a, b, c) with a + b = 3 c, 3 a - 2 b + c = 0:
    // (1, 2, 1). Rows times 2^r, variables times 2^s: y times 2^-r, up to one common factor, and A'y = 0 exactly
    let (r, s) = ([23, -17, 6], [-19, 28]);
    let a: Vec<f64> = [1.0, 3.0, 1.0, -2.0, -3.0, 1.0].iter().enumerate().map(|(t, v)| v * e2(r[t / 2] + s[t % 2])).collect();
    let h = [e2(2 * s[0]), 0.0, 0.0, e2(2 * s[1])];
    let v = plain((&h, &[0.0; 2], &a, &[e2(r[0]), e2(r[1]), 0.0], &[INF; 3], &[-INF; 2], &[INF; 2]));
    let Verdict::Infeasible(f) = v.verdict else { panic!("{v:?}") };
    let y: Vec<f64> = f.y.iter().zip(r).map(|(y, r)| y * e2(r)).collect();
    assert_eq!((y[1] / y[0], y[2] / y[0], &f.z[..], f.radius), (2.0, 1.0, &[0.0, 0.0][..], INF));
    assert!((f.margin / y[0] / 3.0 - 1.0).abs() < 1e-12);
}

#[test]
fn every_number_of_a_verdict_is_finite() {
    // x1 >= 1 is asked of the row 0 x1: its terms are 0, and 2^1000 over them is cut to the largest double
    let s = plain((&[1.0], &[0.0], &[0.0], &[e2(400)], &[INF], &[-INF], &[INF]));
    assert!(matches!(&s.verdict, Verdict::Infeasible(f) if f.radius == INF), "{s:?}");
    assert_eq!((&s.x[..], s.residuals.rows, s.residuals.rows_rel), (&[0.0][..], e2(400), f64::MAX));
}

#[test]
fn each_condition_of_the_proof_is_needed() {
    // Found by a search over changed programs; feasible or empty decided by all vertices in rationals.
    // by hand: (0, 0, 2^41) is feasible, but a multiplier of the rounded combination has the wrong sign in the exact one
    let s = solved("3 3 1 0 0 0 1 0 0 0 1 0 0 0 -1.000000000001819 1 4.547473508864641e-13 -2 0 -2.0000000002328306 -1 1 0 1 -inf -inf inf 0 0 0 -inf -inf 2 1 inf");
    assert!(matches!(s.verdict, Verdict::Global | Verdict::Unresolved), "{s:?}");
    // by hand: x2 = 0 and 2^-34 x1 + x2 = 1; the exact combination costs more than the rounded one is worth
    let s = solved("2 2 1 0 0 1 0 0 0 -1 5.820766091346741e-11 1 0 1 0 1 -inf -inf inf inf");
    assert_eq!((&s.verdict, &s.x[..]), (&Verdict::Global, &[e2(34), 0.0][..]));
    // two empty sets, one for each way to treat a small multiplier of a variable
    for t in [
        "2 2 1 0 0 1 0 0 -2 -1 4 2.000000001862645 -inf -2 -1 -1 -inf -inf 1048576 inf",
        "2 3 1 0 0 1 0 0 -0.11 -1.23 -1.04 -2.18 -2.91 -2.31 -inf 1 -1 1 inf -1 -inf -2 2147483648 inf",
    ] {
        assert!(matches!(solved(t).verdict, Verdict::Infeasible(_)), "{t}");
    }
    // the terms of the row overflow at the last point: no verdict
    let s = solved("2 1 3.1217485503159922e+144 0 0 -2.7904965607477417e-104 1.1031304526203975e+217 -1.4426529090290212e-129 2.0636505122486924e+267 0 -inf inf -inf 1.1441778670468376e-246 inf 1.3234889800848443e-23");
    assert!(s.verdict == Verdict::Unresolved || s.residuals.rows.is_finite() && s.objective.is_finite(), "{s:?}");
}

#[test]
fn an_empty_set_of_integers_is_recognised_in_any_unit() {
    // empty by all vertices in rationals. The exact multipliers are integers above 64 (the last), or integers times different powers of two
    for t in [
        "2 4 0 0 0 0 -0.015625 0 0.03125 -128 -0.25 -1024 -4 16384 -0.0009765625 0 1 -8 0 0.03125 1 inf 256 inf -inf -inf inf 0.0078125 -32 0",
        "2 4 0.00390625 0 0 0 0 -0.03125 -0.000244140625 6.103515625e-05 8 1 0.5 0.125 0.25 -0.0625 0 -192 -24 4 0.015625 128 16 4 -16 -inf 16 inf 32 64",
        "5 9 4 0 0 0 0 0 -3 0 0 0 0 0 -2 0 0 0 0 0 -1 0 0 0 0 0 2 4 0 0 3 2 4 -2 -1 1 0 -2 -2 4 -2 0 -1 -4 -4 3 0 4 -1 0 4 -3 -2 0 3 -2 1 3 2 -1 -1 -1 1 -2 4 1 -2 -1 -1 0 2 -3 3 -1 3 -3 -4 -1 -1 -inf -3 -inf -2 -5 1 -2 2 inf inf -3 -1 -2 5 inf 1 -4 -4 -3 -4 -4 5 -4 -3 0 inf",
    ] {
        assert!(matches!(solved(t).verdict, Verdict::Infeasible(f) if f.radius == INF), "{t}");
    }
}

// Review round 6. All expected values by hand.

#[test]
fn a_line_of_minimisers_is_not_strict() {
    // h/2 x1^2 with a x1 + b x2 >= c: every (0, t) with b t >= c is a minimiser. With - x3^2/2, d x3 in the row and x3 >= 0 no point is a strict local
    // minimiser, as x2 is free along the row; without an upper bound of x3 there is no minimum at all
    let mut rays = 0;
    for h in [9.0, 1.0, 2.0, 0.5] {
        for a in [3.0, 7.0, 1.0, -2.0] {
            for b in [3.0, -3.0, 1.0, 7.0] {
                for c in [1.0, 0.1, 0.3, 5.0] {
                    let s = plain((&[h, 0.0, 0.0, 0.0], &[0.0; 2], &[a, b], &[c], &[INF], &[-INF; 2], &[INF; 2]));
                    assert_eq!((&s.verdict, s.strict, s.objective), (&Verdict::Global, false, 0.0), "{h} {a} {b} {c}");
                    for (d, up) in [(-2.0, INF), (1.0, INF), (-2.0, 1.0)] {
                        let s = plain((&[h, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, -1.0], &[0.0; 3], &[a, b, d], &[c], &[INF], &[-INF, -INF, 0.0], &[INF, INF, up]));
                        assert!(!s.strict && s.verdict != Verdict::StrictLocal && s.verdict != Verdict::Unresolved, "{h} {a} {b} {c} {d} {up}: {s:?}");
                        rays += usize::from(matches!(s.verdict, Verdict::Unbounded(_)));
                    }
                }
            }
        }
    }
    assert_eq!(rays, 512);
}

#[test]
fn a_free_variable_makes_no_strict_minimiser() {
    // the last variable is in no term of f, and the only row that holds it can be met with it alone
    for t in [
        "3 1 -1 0 0 0 49 0 0 0 0 0 0 0 -7 -1 9 7 inf 0 -inf -inf inf inf inf",
        "3 1 45 -51 0 -51 65 0 0 0 0 0 0 0 -3 -1 -5 1 inf 0 -inf -inf inf inf inf",
        "5 1 0.77 -0.38 0.2 0.17 0 -0.38 0.56 -0.54 -0.48 0 0.2 -0.54 0.86 0.32 0 0.17 -0.48 0.32 0.59 0 0 0 0 0 0 0 0 0 0 0 -0.1 0 0 -0.7 0.9 0.8 inf 0 -inf -inf -inf -inf inf inf inf inf inf",
        "3 1 -1 0 0 0 0.26 0 0 0 0 0 0 0 -0.7 -0.5 0.7 0.2 inf 0 -inf -inf inf inf inf",
    ] {
        let s = solved(t);
        assert!(!s.strict && s.verdict != Verdict::StrictLocal, "{t}: {s:?}");
    }
}

/// min x3^2/2 with p1 x1 + p2 x2 - x3/2 <= 0, (1 + e)(p1 x1 + p2 x2) - x3/2 >= 1, x3 >= 1, so that x3 >= 2/e
fn drift(e: f64, p: [f64; 2], l: [f64; 3], u: [f64; 3], x0: Option<&[f64]>) -> Solution {
    let mut h = [0.0; 9];
    h[8] = 1.0;
    let a = [p[0], p[1], -0.5, -(1.0 + e) * p[0], -(1.0 + e) * p[1], 0.5];
    run((&h, &[0.0; 3], &a, &[-INF; 2], &[0.0, -1.0], &l, &u), x0, Options::default())
}

#[test]
fn no_minimum_rests_on_rows_that_rounding_hides() {
    let (mut right, mut strict) = (0, 0);
    for k in 3..=30 {
        for p in [[2.0, 1.0], [1.0, 1.0], [3.0, 1.0], [1.0, -3.0]] {
            for low in [0.0, -INF] {
                for x0 in [None, Some([0.0, 0.0, 1.0]), Some([1.0, 1.0, 1.0])] {
                    let f = 2.0 * e2(2 * k);
                    // the same with 1e20 for infinity
                    for big in [INF, 1e20] {
                        let s = drift(e2(-k), p, [if low == 0.0 { 0.0 } else { -big }, -big, 1.0], [big; 3], x0.as_ref().map(|x| &x[..]));
                        match &s.verdict {
                            Verdict::Global => near(&[s.objective / f], &[1.0], 1e-6),
                            v => assert_eq!(v, &Verdict::Unresolved, "{k} {p:?} {low} {x0:?} {big}"),
                        }
                        right += usize::from(s.verdict == Verdict::Global);
                        // x1 and x2 can move along a line
                        strict += usize::from(s.strict || s.verdict == Verdict::Global && s.inertia.positive > 0);
                    }
                }
            }
        }
    }
    // observed: how many are solved
    assert!(right >= 400 && strict == 0, "{right} {strict}");
    // rows that are parallel only up to 2e-6, in decimals; with s = p'x: s <= x3/4 - 3/8, (1 + 2^-9) s >= x3/4, so x3 >= 1539/2; with slack variables,
    // s = x3/2 + x4, x4 <= 0, (1 + 2^-7) s = x3/2 + x5, x5 >= 1/32, so x3 >= 8 for x3^2/2 + x3
    for (t, f) in [
        ("3 2 0 0 0 0 0 0 0 0 1 0 0 0 -1 3 -0.1 1.0000019073486328 -3.0000057220458984 0.1 -inf -inf 0.1 -1 0 -inf 1 inf inf inf", 1.1e13),
        ("3 2 0 0 0 0 0 0 0 0 1 0 0 0 4 -5 -0.25 -4.0078125 5.009765625 0.25 -inf -inf -0.375 0 -1e20 -1e20 1 1e20 1e20 1e20", 296065.125),
        ("5 2 0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 5 1 -0.5 -1 0 5.0390625 1.0078125 -0.5 0 -1 0 0 0 0 0 -inf 1 -inf 0.03125 inf inf inf 0 inf", 40.0),
    ] {
        let s = solved(t);
        assert!(s.verdict == Verdict::Unresolved || s.verdict == Verdict::Global && s.objective > 0.99 * f, "{s:?}");
    }
}

#[test]
fn a_repair_of_the_rows_that_changes_the_value_is_none() {
    // s <= x3/2 - 3/1024, (1 + 2^-9) s >= x3/2 - 3/2048 for s = 2 x1 + 3 x2: x3 >= 1542/1024. At x1 = 5.6e7 the rows were missed by 1e-8, which times the
    // multipliers of 1500 is 7e-6 of f
    let s = solved("3 2 0 0 0 0 0 0 0 0 1 0 0 0 2 3 -0.5 -2.00390625 -3.005859375 0.5 -inf -inf -0.0029296875 0.00146484375 -1e20 -1e20 1 1e20 1e20 1e20");
    let x = 1542.0 / 1024.0;
    assert!(s.verdict == Verdict::Unresolved || s.verdict == Verdict::Global && (s.objective / (x * x / 2.0) - 1.0).abs() < 1e-8, "{s:?}");
}

#[test]
fn a_small_bound_beside_a_large_x_is_no_doubt() {
    // min |x - c|^2/2 with x1 - x2 <= b: x = c - (t, -t), t = (c1 - c2 - b)/2. The row is missed by the rounding of x, more than b allows; but one
    // normal is independent of itself, and nothing else is near, so there is a feasible point beside x
    for (c, b) in [(1e6, 1e-9), (1e3 + 0.1, 1e-12), (1e12 / 3.0, 1e-3), (-0.7, 1e-13)] {
        let s = plain((&[1.0, 0.0, 0.0, 1.0], &[-c - 1.3, -c], &[1.0, -1.0], &[-INF], &[b], &[-INF; 2], &[INF; 2]));
        assert_eq!((&s.verdict, s.strict), (&Verdict::Global, true), "{c} {b}");
        near(&s.x, &[c + 0.65, c + 0.65], 1e-14 + b);
    }
}

#[test]
fn a_farkas_vector_is_sought_with_the_callback() {
    // x >= 1 and -x >= 1 in turn, 0.7234567891 x >= 1, x <= 0. The search for multipliers with a small denominator looks at 10^4 times m entries and
    // finds none. It asks once in 4096 entries at least, that is 10^4 (m / 4096) times; without this the whole run asks about 50 times
    let m = 20_000;
    let mut a: Vec<f64> = (0..m).map(|i| if i % 2 == 0 { 1.0 } else { -1.0 }).collect();
    let (mut cl, mut cu) = (vec![1.0; m], vec![INF; m]);
    (a[m - 2], a[m - 1], cl[m - 1], cu[m - 1]) = (0.7234567891, 1.0, -INF, 0.0);
    let p = problem((&[1.0], &[0.0], &a, &cl, &cu, &[-INF], &[INF]), None);
    let count = std::cell::Cell::new(0);
    let ask = || {
        count.set(count.get() + 1);
        count.get() >= 5000
    };
    assert_eq!(solve(&p, &Options::default(), &ask).map(|s| s.verdict), Err(Error::Cancelled));
    assert_eq!(count.get(), 5000);
}

#[test]
fn a_farkas_vector_is_computed_with_the_callback() {
    // rows r, -r with the lower bound 1, so A'y = 0 for y = (1, .., 1): n m exact additions for each form of y, with a question in 4096 of them
    let (n, m) = (30, 4 * 4096);
    let a: Vec<f64> = (0..n * m).map(|t| ((t % n + t / n / 2) % 5) as f64 * if t / n % 2 == 0 { 1.0 } else { -1.0 }).collect();
    let (h, zero, ones, up, low) = (vec![0.0; n * n], vec![0.0; n], vec![1.0; m], vec![INF; m], vec![-INF; n]);
    let count = std::cell::Cell::new(0);
    let ask = || {
        count.set(count.get() + 1);
        false
    };
    let s = solve(&problem((&h, &zero, &a, &ones, &up, &low, &up[..n]), None), &Options::default(), &ask).expect("valid data");
    let Verdict::Infeasible(f) = s.verdict else { panic!("{:?}", s.verdict) };
    assert!(f.radius == INF && f.y.iter().all(|y| *y == f.y[0]) && (f.margin / (m as f64 * f.y[0]) - 1.0).abs() < 1e-9);
    assert!(count.get() >= 3 * n * 4, "{}", count.get());
}

// Points that the last reviews wrote down.

#[test]
fn the_objective_beside_a_large_x() {
    // C'C in decimals that rounding made definite, x near 5e15. The minimiser and f there in rationals
    let (h, g) = ([16.0, 6.8, 5.6, 6.8, 2.89, 2.38, 5.6, 2.38, 1.96], [1.8, -1.4, -0.8]);
    let s = plain((&h, &g, &[], &[], &[], &[-INF; 3], &[INF; 3]));
    assert_eq!((&s.verdict, s.convexity), (&Verdict::Global, Convexity::Definite));
    // check/fixed_values.py; the plain sum gave -1.22e16
    near(&s.x, &[-3980525295649860.0, 6530219459687219.0, 3443377215093692.5], 1e-15);
    near(&[s.objective], &[-9530977273903402.0], 4e-16);
    // by hand, the sum of 2^999 x^2 + 2^500 x over eight x = 2^-480: 8 (2^39 + 2^20). 2^1000 cannot be split, and the plain sum is returned
    let h: Vec<f64> = (0..64).map(|t| if t % 9 == 0 { e2(1000) } else { 0.0 }).collect();
    let s = plain((&h, &[e2(500); 8], &[], &[], &[], &[e2(-480); 8], &[INF; 8]));
    assert_eq!((s.verdict, s.x, s.objective), (Verdict::Global, vec![e2(-480); 8], e2(42) + e2(23)));
}

#[test]
fn a_step_along_a_nearly_flat_line_ends_at_its_minimiser() {
    // H is 1 on x1, x2 but for h22 = 1 + 2^-50, with an entry 2^-100 beside it so that it is not decided. The curvature 2^-50 along d = (1, -1, 0) is
    // taken for a rounding error; with the slope -2^-40 the step is 2^10 all the same, and f = -2^-31 there (by hand). Later steps repair a wrong one,
    // so the run is stopped after it
    let q = e2(-100);
    let d: Data = (&[1.0, 1.0, q, 1.0, 1.0 + e2(-50), 0.0, q, 0.0, 1.0], &[-e2(-41), e2(-41), 0.0], &[], &[], &[], &[-1e6; 3], &[1e6; 3]);
    let s = run(d, None, Options { max_iter: Some(2), ..Options::default() });
    assert_eq!((s.verdict, s.iterations), (Verdict::IterationLimit { feasible: true }, 2));
    near(&s.x, &[1024.0, -1024.0, 0.0], T);
    near(&[s.objective * e2(31)], &[-1.0], T);
}

#[test]
fn a_working_row_missed_by_more_than_rounding_is_not_feasible() {
    // by hand: from (0.2, 0.4) - 1e-8 (0, 1/2) the way to 0 is stopped at once by x1 + 2 x2 >= 1, missed by 1e-8, less than feas_tol
    let x0 = [0.2, 0.4 - 0.5e-8];
    let d: Data = (&[1.0, 0.0, 0.0, 1.0], &[0.0; 2], &[1.0, 2.0], &[1.0], &[INF], &[-INF; 2], &[INF; 2]);
    let s = run(d, Some(&x0), Options { max_iter: Some(1), feas_tol: 1e-3, ..Options::default() });
    assert_eq!((&s.verdict, &s.x[..], working(&s)), (&Verdict::IterationLimit { feasible: false }, &x0[..], vec![(2, Side::Lower)]));
    near(&[s.residuals.rows * 1e8], &[1.0], 1e-7);
}

#[test]
fn a_start_too_far_out_is_an_error() {
    // x >= 0, h = 1 needs no scaling: x0 counts before it is moved into the bounds
    let from = |x0: f64| solve(&problem((&[1.0], &[1.0], &[], &[], &[], &[0.0], &[1.0]), Some(&[x0])), &Options::default(), &|| false).map(|s| s.x);
    assert_eq!((from(1e140), from(1.1e140), from(-1e300)), (Ok(vec![0.0]), Err(Error::Range), Err(Error::Range)));
}

#[test]
fn a_curvature_of_a_few_eps() {
    // det H = 2^-51 - 2^-51 - 2^-104 < 0: the finding is right, and the inertia (1, 0, 1), beyond rounding, makes no local minimum of it
    let (p, q) = (1.0 + e2(-51), 1.0 + e2(-52));
    let s = plain((&[p, q, q, 1.0], &[0.0; 2], &[], &[], &[], &[-1.0; 2], &[1.0; 2]));
    assert_eq!((s.convexity, s.strict), (Convexity::NotConvex, false));
    assert!(s.verdict == Verdict::KktPoint && s.inertia == inertia(1, 1) || s.verdict == Verdict::StrictLocal && s.objective < 0.0, "{s:?}");
}

#[test]
fn a_singular_matrix_of_integers() {
    // C'C, C = (I, J), J all ones, k x 2k, is singular; g = -C'(1, .., 1), so the smallest value is -k/2 (by hand). Proved for small n; for
    // others `NearGlobal` is right too
    for k in [3, 5, 7, 20] {
        let n = 2 * k;
        let c = |i: usize, j: usize| if j >= k || i == j { 1.0 } else { 0.0 };
        let h: Vec<f64> = (0..n * n).map(|t| (0..k).map(|i| c(i, t / n) * c(i, t % n)).sum()).collect();
        let g: Vec<f64> = (0..n).map(|j| -(0..k).map(|i| c(i, j)).sum::<f64>()).collect();
        let s = plain((&h, &g, &[], &[], &[], &vec![-INF; n], &vec![INF; n]));
        assert!(s.verdict == Verdict::Global || k == 20 && s.verdict == Verdict::NearGlobal, "{k}: {:?}", s.verdict);
        assert_eq!((s.inertia, s.strict), (inertia(k, k), false));
        near(&[s.objective], &[-0.5 * k as f64], T);
    }
}

#[test]
fn rows_that_differ_in_the_last_bits_promise_what_the_specification_does() {
    // H = 0; 0.7 x1 - 1.3 x2 + 0.3 x3 is in [-1, 0.3], and at least 0.3 with the next double for 0.3: a minimum far out, and a ray in decimals
    let s = run(
        (&[0.0; 9], &[-0.1, 1.0, 0.6], &[0.7, -1.3, 0.3, 0.7, -1.3, 0.30000000000000004, 0.3, -0.6, 1.1], &[-1.0, 0.3, -INF], &[0.3, 1.0, 1.0], &[-INF; 3], &[INF; 3]),
        Some(&[0.0, 1.0, 1.0]),
        Options::default(),
    );
    assert!(!matches!(&s.verdict, Verdict::Unbounded(r) if r.exact), "{s:?}");
    // two rows that leave a wedge x2 <= 0: the exact minimum is -10503.4975 (rationals). A row is missed by no more than 32 (n + 10) eps of its terms
    let s = run(
        (&[1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0], &[-200.0, -100.0, 0.0], &[-1.0, -1.0, 1.0, 1.0, 0.9999999999998863, -1.0], &[-5.1, 5.1], &[INF; 2], &[-INF; 3], &[INF; 3]),
        Some(&[30.0, 20.0, -20.0]),
        Options::default(),
    );
    assert!(s.verdict == Verdict::Unresolved || s.residuals.rows_rel <= 32.0 * 13.0 * f64::EPSILON, "{s:?}");
}

#[test]
fn the_callback_ends_a_run_without_a_limit() {
    // max_iter as large as it can be: no overflow, and the callback stops at the poll that says so
    let h = [2.0, 0.0, 1.0, 0.0, -3.0, 1.0, 1.0, 1.0, 1.0];
    let d: Data = (&h, &[-1.0, 0.5, 0.0], &[1.0; 3], &[-2.0], &[2.0], &[-1.0, -1.0, -3.0], &[2.0, 1.5, 3.0]);
    let opt = Options { max_iter: Some(usize::MAX), ..Options::default() };
    assert_eq!(run(d, None, opt), plain(d));
    let count = std::cell::Cell::new(0);
    let ask = || {
        count.set(count.get() + 1);
        count.get() == 9
    };
    assert_eq!((solve(&problem(d, None), &opt, &ask), count.get()), (Err(Error::Cancelled), 9));
}
