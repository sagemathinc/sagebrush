//! Fixed numbers. Unless a comment says "published", they are printed by check/reference.py (40 digits).
mod common;
use common::*;
use nu_opt_large_unconstrained::*;

const A: [f64; 9] = [4.0, 1.0, 0.0, 1.0, 3.0, 1.0, 0.0, 1.0, 2.0];
const GA: [f64; 3] = [1.0, -2.0, 3.0];
const GB: [f64; 3] = [3.0, -1.0, 1.0];
const C: [f64; 9] = [1.0, 2.0, 0.0, 2.0, -3.0, 1.0, 0.0, 1.0, 2.0];
const GC: [f64; 3] = [1.0, 1.0, -1.0];
/// Eigenvalues -2, 1, 3, 5; GD has no part along the first eigenvector.
const D: [f64; 16] =
    [1.75, 2.25, 1.25, 0.25, 2.25, 1.75, -0.25, -1.25, 1.25, -0.25, 1.75, -2.25, 0.25, -1.25, -2.25, 1.75];
const GD: [f64; 4] = [-1.0, 0.0, 1.0, -2.0];

fn near(a: f64, b: f64, tol: f64) {
    assert!((a - b).abs() <= tol * b.abs().max(1.0), "{a:e} is not {b:e}");
}
fn all_near(a: &[f64], b: &[f64], tol: f64) {
    assert_eq!(a.len(), b.len());
    a.iter().zip(b).for_each(|(x, y)| assert!((x - y).abs() <= tol, "{a:?} is not {b:?}"));
}
fn times(b: &[f64]) -> impl FnMut(&[f64], &mut [f64]) -> bool + '_ {
    move |v, o| {
        let n = v.len();
        for i in 0..n {
            o[i] = (0..n).map(|j| b[i * n + j] * v[j]).sum();
        }
        true
    }
}
fn norm(v: &[f64]) -> f64 {
    v.iter().map(|x| x * x).sum::<f64>().sqrt()
}

/// matrix, g, radius or sigma, p, mu, value, kind
type Case = (&'static [f64], &'static [f64], f64, &'static [f64], f64, f64, SubKind);
const BALL: [Case; 4] = [
    (&A, &GA, 5.0, &[-2.0 / 3.0, 5.0 / 3.0, -7.0 / 3.0], 0.0, -5.5, SubKind::Interior),
    (&A, &GA, 0.5, &[-0.12485721695353229, 0.27418393812683853, -0.39904115508037082], 6.2051284596632286, -1.7108153366820645, SubKind::Boundary),
    (&C, &GC, 2.0, &[0.51732655040266267, -1.8776167873378751, 0.45489387790503190], 4.3259079251416844, -9.5594079077034910, SubKind::Boundary),
    (&D, &GD, 4.0, &[2.2769343841294823, -2.0197915269866251, -2.0864581936532918, -1.5436010507961489], 2.0, -16.638095238095238, SubKind::HardCase),
];
const CUBIC: [Case; 3] = [
    (&A, &GA, 0.5, &[-0.40621679283937716, 0.97918139672596649, -1.3853981895653437], 0.87222938985823218, -3.7027725833597440, SubKind::Boundary),
    (&C, &GC, 2.0, &[0.57228649086232115, -2.0167797729856840, 0.47879534853973461], 4.3007708453862001, -4.2762179178000579, SubKind::Boundary),
    (&D, &GD, 0.1, &[10.291593440132848, -10.034450582989991, -10.101117249656658, -9.5582601067995149], 2.0, -133.97142857142857, SubKind::HardCase),
];

/// In the hard case the other minimiser is the mirror image across the eigenvector's plane, u = (1,-1,-1,-1)/2 here.
fn same_step(p: &[f64], want: &[f64], kind: SubKind, tol: f64) {
    if kind == SubKind::HardCase && p[0] * want[0] < 0.0 {
        let u = [0.5, -0.5, -0.5, -0.5];
        let t: f64 = p.iter().zip(&u).map(|(a, b)| a * b).sum();
        let q: Vec<f64> = p.iter().zip(&u).map(|(a, b)| a - 2.0 * t * b).collect();
        return all_near(&q, want, tol);
    }
    all_near(p, want, tol);
}

fn certified(b: &[f64], g: &[f64], s: &SubSolution, rad: f64, cubic: bool) {
    let c = s.certificate.unwrap();
    let mut r = vec![0.0; g.len()];
    times(b)(&s.p, &mut r);
    r.iter_mut().zip(&s.p).zip(g).for_each(|((r, p), g)| *r += s.mu * p + g);
    assert!((c.residual - norm(&r)).abs() < 1e-13, "{c:?} {}", norm(&r));
    let comp = if cubic { 0.0 } else { s.mu * (rad - norm(&s.p)) };
    assert!((c.complementarity - comp).abs() < 1e-13);
}

#[test]
fn exact_subproblems() {
    for (cubic, cases) in [(false, &BALL[..]), (true, &CUBIC[..])] {
        for &(b, g, rad, p, mu, value, kind) in cases {
            // the units of the data don't matter
            for (e, l) in [(0, 0), (500, 0), (-400, 100), (3, -300)] {
                let (eb, el) = (2f64.powi(e), 2f64.powi(l));
                // B 2^e, g 2^(e + l), lengths 2^l, values 2^(e + 2 l); sigma 2^(e - l)
                let bs: Vec<f64> = b.iter().map(|v| v * eb).collect();
                let gs: Vec<f64> = g.iter().map(|v| v * eb * el).collect();
                let o = SubOptions::default();
                let s = if cubic { cubic_exact(&bs, &gs, rad * eb / el, &o) } else { trs_exact(&bs, &gs, rad * el, &o) };
                let s = s.unwrap();
                assert_eq!(s.kind, kind);
                let q: Vec<f64> = s.p.iter().map(|v| v / el).collect();
                same_step(&q, p, kind, 1e-13);
                near(s.mu / eb, mu, 1e-14);
                near(s.value / eb / el / el, value, 1e-15);
                let c = s.certificate.unwrap();
                near(c.psd_shift / eb, mu, 1e-14);
                assert!(c.gap >= 0.0 && c.gap / eb / el / el < 2e-14 * value.abs(), "{c:?}");
                // the iteration is quick: 5 to 7 factorisations, 10 in the hard case (measured)
                assert!(s.work >= 1 && s.work <= if kind == SubKind::HardCase { 12 } else { 7 }, "{}", s.work);
                if e == 0 {
                    certified(b, g, &s, rad, cubic);
                }
            }
            // a rough answer with a true bound of its error; a good guess of mu
            for (gap_rtol, hint) in [(0.05, 0.0), (0.0, mu * 1.1), (0.05, mu * 1.1)] {
                let o = SubOptions { gap_rtol, hint, cancel: None };
                let s = if cubic { cubic_exact(b, g, rad, &o) } else { trs_exact(b, g, rad, &o) }.unwrap();
                let c = s.certificate.unwrap();
                assert!(s.value - value <= c.gap + 1e-12 && s.value >= value - 1e-12);
                assert!(c.gap <= (gap_rtol + 2e-14) * s.value.abs());
                certified(b, g, &s, rad, cubic);
            }
        }
    }
    // the bound of the error isn't trivial: with a wide tolerance the answer is off and the gap says so
    let s = trs_exact(&C, &GC, 2.0, &SubOptions { gap_rtol: 0.9, hint: 9.0, cancel: None }).unwrap();
    let c = s.certificate.unwrap();
    // (the guess 9 lies above the bracket and isn't used)
    assert!(s.value > BALL[2].5 + 1e-5 && s.value - BALL[2].5 <= c.gap && c.gap < 0.9 * s.value.abs(), "{s:?}");
    assert_eq!(s.work, 1);
}

#[test]
fn krylov_subproblems() {
    let o = LanczosOptions::default();
    for (cubic, cases) in [(false, &BALL[..]), (true, &CUBIC[..])] {
        for &(b, g, rad, p, mu, value, kind) in cases {
            let run = |o: &LanczosOptions| {
                if cubic { cubic_lanczos(&mut times(b), g, rad, o) } else { trs_lanczos(&mut times(b), g, rad, o) }
            };
            let s = run(&o).unwrap();
            assert_eq!((s.kind, s.certificate), (kind, None));
            same_step(&s.p, p, kind, 1e-7);
            near(s.mu, mu, 1e-9);
            near(s.value, value, 1e-13);
            // the Krylov space of GC is everything; that of GA has 2 dimensions, and 3 products look for the lowest eigenvalue;
            // in the hard case 3 for the Krylov space, 4 for the lowest eigenvector, 3 for the rest of g
            assert_eq!(s.work, if kind == SubKind::HardCase { 10 } else if g == GA { 5 } else { 3 });
            if kind == SubKind::HardCase {
                // without a restart: the best of the Krylov space, three dimensions, and a larger value
                let t = run(&LanczosOptions { restart: false, ..o }).unwrap();
                assert!(t.work == 3 && t.value > value + 1.0 && t.kind != SubKind::HardCase, "{t:?}");
            }
            let t = run(&LanczosOptions { max_steps: 1, ..o }).unwrap();
            assert_eq!((t.kind, t.work), (SubKind::Limit, 1));
            let t = run(&LanczosOptions { tol: 0.99, restart: false, ..o }).unwrap();
            assert!(t.work < 3);
            let few = LanczosOptions { max_doubles: 2 * g.len(), restart: false, ..o };
            assert_eq!(run(&few).unwrap().work, 2);
            assert_eq!(run(&LanczosOptions { max_doubles: 1, ..o }), Err(Error::TooLarge));
            assert_eq!(run(&LanczosOptions { max_steps: 0, ..o }), Err(Error::BadOption("max_steps")));
            assert_eq!(run(&LanczosOptions { tol: -1.0, ..o }), Err(Error::BadOption("tol")));
            assert_eq!(run(&LanczosOptions { cancel: Some(&|| true), ..o }), Err(Error::Cancelled));
        }
    }
    // g = 0: the lowest eigenvector if a restart is allowed
    let s = trs_lanczos(&mut times(&C), &[0.0; 3], 2.0, &o).unwrap();
    near(s.value, 2.0 * -3.9719607683970973, 1e-14);
    near(norm(&s.p), 2.0, 1e-14);
    let s = trs_lanczos(&mut times(&C), &[0.0; 3], 2.0, &LanczosOptions { restart: false, ..o }).unwrap();
    assert_eq!((s.p, s.value), (vec![0.0; 3], 0.0));
}

#[test]
fn paths() {
    // dogleg: steepest descent, second leg, Newton
    for (g, d, p, value, kind) in [
        (GB, 0.6, [-0.54272042023997452, 0.18090680674665817, -0.18090680674665817], -1.4499748742132399, SubKind::Boundary),
        (GB, 1.4, [-1.0, 0.69282032302755092, -0.69282032302755092], -2.3584609690826528, SubKind::Boundary),
        (GB, 5.0, [-1.0, 1.0, -1.0], -2.5, SubKind::Interior),
        (GA, 0.5, [-0.13363062095621219, 0.26726124191242438, -0.40089186286863658], -1.7101144076726850, SubKind::Boundary),
    ] {
        for (e, l) in [(0, 0), (300, -200)] {
            let (eb, el) = (2f64.powi(e), 2f64.powi(l));
            let b = A.map(|v| v * eb);
            let s = trs_dogleg(&b, &g.map(|v| v * eb * el), d * el).unwrap().unwrap();
            all_near(&s.p.iter().map(|v| v / el).collect::<Vec<_>>(), &p, 1e-14);
            near(s.value / eb / el / el, value, 1e-15);
            assert_eq!((s.kind, s.mu, s.work, s.certificate), (kind, 0.0, 1, None));
        }
    }
    assert_eq!(trs_dogleg(&C, &GC, 2.0), Ok(None));
    // Steihaug: solved, first step only, crossing the boundary in the second step, negative curvature
    for (b, g, d, steps, p, value, kind, work) in [
        (&A, GB, 5.0, 9, [-1.0, 1.0, -1.0], -2.5, SubKind::Interior, 3),
        (&A, GA, 5.0, 1, [-0.77777777777777778, 1.5555555555555556, -2.3333333333333333], -5.4444444444444444, SubKind::Limit, 1),
        (&A, GB, 5.0, 2, [-1.0266666666666667, 1.0266666666666667, -0.73333333333333333], -2.42, SubKind::Limit, 2),
        (&A, GB, 1.4, 9, [-1.0166385963402111, 0.76593683817882323, -0.58291227843650058], -2.3370361895603214, SubKind::Boundary, 2),
        (&C, GC, 2.0, 9, [-1.1547005383792515, -1.1547005383792515, 1.1547005383792515], -2.1307682818044213, SubKind::Boundary, 1),
        // by hand: along -e_2, where the curvature is -3
        (&C, [0.0, 1.0, 0.0], 2.0, 9, [0.0, -2.0, 0.0], -8.0, SubKind::NegativeCurvature, 1),
    ] {
        let s = trs_steihaug(&mut times(b), &g, d, 1e-12, steps, None).unwrap();
        all_near(&s.p, &p, 1e-13);
        near(s.value, value, 1e-14);
        assert_eq!((s.kind, s.work, s.mu, s.certificate), (kind, work, 0.0, None));
    }
    // |A p + g| after one step is 0.6939 |g|
    let one = |tol| trs_steihaug(&mut times(&A), &GB, 5.0, tol, 9, None).unwrap().work;
    let r = norm(&[-4.0 + 1.0 / 3.0 + 3.0, -1.0 + 1.0 - 1.0 / 3.0 - 1.0, 1.0 / 3.0 - 2.0 / 3.0 + 1.0]) / norm(&GB);
    assert_eq!((one(r * 1.001), one(r * 0.999)), (1, 2));
}

#[test]
fn subproblem_errors() {
    let o = SubOptions::default();
    assert_eq!(trs_exact(&A, &GA[..2], 1.0, &o), Err(Error::Dimension));
    assert_eq!(trs_exact(&[], &[], 1.0, &o), Err(Error::Dimension));
    assert_eq!(trs_exact(&A, &[1.0, f64::NAN, 0.0], 1.0, &o), Err(Error::NonFiniteInput));
    assert_eq!(trs_exact(&A, &GA, 0.0, &o), Err(Error::BadOption("radius")));
    assert_eq!(cubic_exact(&A, &GA, -1.0, &o), Err(Error::BadOption("sigma")));
    assert_eq!(trs_exact(&A, &GA, 1.0, &SubOptions { gap_rtol: 1.0, ..o }), Err(Error::BadOption("gap_rtol")));
    assert_eq!(trs_exact(&A, &GA, 1.0, &SubOptions { hint: -1.0, ..o }), Err(Error::BadOption("hint")));
    assert_eq!(trs_exact(&A, &GA, 1.0, &SubOptions { cancel: Some(&|| true), ..o }), Err(Error::Cancelled));
    let mut u = A;
    u[1] += 1e-6;
    assert_eq!(trs_exact(&u, &GA, 1.0, &o), Err(Error::BadHessian("not symmetric")));
    u[1] = 1.0 + 1e-8;
    assert!(trs_exact(&u, &GA, 1.0, &o).is_ok());
    assert_eq!(trs_steihaug(&mut |_, _| false, &GA, 1.0, 0.1, 9, None), Err(Error::NonFiniteInput));
    assert_eq!(trs_steihaug(&mut times(&A), &GA, 1.0, -0.1, 9, None), Err(Error::BadOption("tol")));
    assert_eq!(trs_steihaug(&mut times(&A), &GA, 1.0, 0.1, 9, Some(&|| true)), Err(Error::Cancelled));
    assert_eq!(cubic_exact(&[-1e300], &[1.0], 1e-300, &o), Err(Error::OutOfRange));
}

/// n = 1, given as value and slope.
struct F1<F: Fn(f64) -> (f64, f64)>(F);
impl<F: Fn(f64) -> (f64, f64)> Problem for F1<F> {
    fn dim(&self) -> usize {
        1
    }
    fn value(&mut self, x: &[f64]) -> f64 {
        (self.0)(x[0]).0
    }
    fn gradient(&mut self, x: &[f64], g: &mut [f64]) {
        g[0] = (self.0)(x[0]).1;
    }
}

#[test]
fn gradient_check() {
    // 6.6 instead of 6
    let c = check_gradient(&mut F1(|x| (x * x, 2.2 * x)), &[3.0], None, 9).unwrap();
    assert_eq!((c.ok, c.checked, c.worst, c.given), (false, 1, 0, 6.6000000000000005));
    near(c.difference, 6.0, 1e-9);
    assert!((c.tolerance / 6.6022001383629339e-6 - 1.0).abs() < 1e-3);
    // where the difference of the differences decides, and where the rounding of f does
    let c = check_gradient(&mut F1(|x| (1e6 * (x - 1.0).powi(3), 0.0)), &[1.0], None, 9).unwrap();
    assert!(c.ok && (c.tolerance / 1.3750699151092100e-4 - 1.0).abs() < 1e-5, "{c:?}");
    let c = check_gradient(&mut F1(|_| (1e6, 0.0)), &[1.0], None, 9).unwrap();
    assert!(c.ok && (c.tolerance / 7.3337057250020628e-4 - 1.0).abs() < 1e-9 && c.difference == 0.0, "{c:?}");
    // one component of each test function times 1.1, and right gradients
    for mut p in unconstrained() {
        let x: Vec<f64> = p.x0.iter().enumerate().map(|(i, v)| v + 0.01 * (i + 1) as f64).collect();
        let n = p.n;
        let mut g = vec![0.0; n];
        p.gradient(&x, &mut g);
        let c = check_gradient(&mut p, &x, None, 1000).unwrap();
        assert!(c.ok && c.checked == n, "{} {c:?}", p.name);
        // the largest component (an error in one far below the rounding of f / h can't be seen)
        let bad = (0..n).max_by(|&i, &j| g[i].abs().total_cmp(&g[j].abs())).unwrap();
        let c = check_gradient(&mut Wrong { p: &mut p, bad: Some(bad) }, &x, None, 1000).unwrap();
        assert!(!c.ok && c.worst == bad && c.given == 1.1 * g[bad] && (c.difference - g[bad]).abs() <= c.tolerance, "{c:?}");
    }
    // the box: one-sided differences, never outside; only the largest component looked at
    let mut p = hs(110);
    let b = Bounds { lower: vec![9.0; 10], upper: vec![9.999; 10] };
    let mut spy = Spy { p: &mut p, seen: Vec::new() };
    let c = check_gradient(&mut spy, &[9.0; 10], Some(&b), 3).unwrap();
    assert!(c.ok && c.checked == 3);
    assert_eq!(spy.seen.len(), 1 + 3 * 4);
    assert!(spy.seen.iter().flatten().all(|v| (9.0..=9.999).contains(v)));
    let near_top = |g: f64| F1(move |x: f64| (x.sin(), g * x.cos()));
    let b = Bounds { lower: vec![0.0], upper: vec![1.0] };
    assert!(check_gradient(&mut near_top(1.0), &[1.0], Some(&b), 1).unwrap().ok);
    assert!(!check_gradient(&mut near_top(1.0001), &[1.0], Some(&b), 1).unwrap().ok);
    let point = Bounds { lower: vec![1.0], upper: vec![1.0] };
    assert_eq!(check_gradient(&mut near_top(1.1), &[1.0], Some(&point), 1).unwrap().checked, 0);
    assert_eq!(check_gradient(&mut near_top(1.0), &[2.0], Some(&b), 1), Err(Error::BadBounds(0)));
    assert_eq!(check_gradient(&mut near_top(1.0), &[1.0, 2.0], None, 1), Err(Error::Dimension));
    assert_eq!(check_gradient(&mut F1(|_| (f64::NAN, 1.0)), &[1.0], None, 1), Err(Error::NonFiniteStart));
}

struct Spy<'a> {
    p: &'a mut dyn Problem,
    seen: Vec<Vec<f64>>,
}
impl Problem for Spy<'_> {
    fn dim(&self) -> usize {
        self.p.dim()
    }
    fn value(&mut self, x: &[f64]) -> f64 {
        self.seen.push(x.to_vec());
        self.p.value(x)
    }
    fn gradient(&mut self, x: &[f64], g: &mut [f64]) {
        self.p.gradient(x, g)
    }
}

#[test]
fn curvature() {
    // C: printed by check/reference.py; D has -2 by construction; A has 3 - sqrt 3
    for (b, n, l) in [(&C[..], 3, -3.9719607683970973), (&D[..], 4, -2.0), (&A[..], 3, 1.2679491924311228)] {
        let s = smallest_curvature(&mut times(b), n, 50, 1e-7, None).unwrap();
        near(s.lambda, l, 1e-14);
        assert_eq!((s.verdict, s.steps, s.residual), (if l < 0.0 { Verdict::Saddle } else { Verdict::Minimum }, n, 0.0));
        let mut w = vec![0.0; n];
        times(b)(&s.direction, &mut w);
        near(norm(&s.direction), 1.0, 1e-14);
        assert!(w.iter().zip(&s.direction).all(|(a, v)| (a - l * v).abs() < 1e-13));
        // fewer steps: a Ritz value with its true residual
        let s = smallest_curvature(&mut times(b), n, 2, 1e-7, None).unwrap();
        times(b)(&s.direction, &mut w);
        let r: Vec<f64> = w.iter().zip(&s.direction).map(|(a, v)| a - s.lambda * v).collect();
        assert!(s.steps == 2 && s.lambda > l);
        near(s.residual, norm(&r), 1e-13);
    }
    // the tolerance is rel_tol times the size of the operator
    let mut two = |v: &[f64], o: &mut [f64]| {
        (o[0], o[1]) = (2.0 * v[0], 2.0 * v[1]);
        true
    };
    let s = smallest_curvature(&mut two, 2, 9, 1e-3, None).unwrap();
    near(s.tolerance, 2e-3, 1e-14);
    assert_eq!(smallest_curvature(&mut two, 2, 9, 1.5, None).unwrap().verdict, Verdict::Degenerate);
    assert_eq!(smallest_curvature(&mut two, 0, 9, 1.5, None), Err(Error::Dimension));
    assert_eq!(smallest_curvature(&mut two, 2, 0, 1.5, None), Err(Error::BadOption("max_steps")));
    assert_eq!(smallest_curvature(&mut two, 2, 1, -1.0, None), Err(Error::BadOption("rel_tol")));
    assert_eq!(smallest_curvature(&mut two, 2, 1, 0.0, Some(&|| true)), Err(Error::Cancelled));
    // 199 eigenvalues in [1, 2] and -50: found long before the steps are used up
    let mut diag = |v: &[f64], o: &mut [f64]| {
        for i in 0..200 {
            o[i] = v[i] * if i == 77 { -50.0 } else { 1.0 + i as f64 / 200.0 };
        }
        true
    };
    let s = smallest_curvature(&mut diag, 200, 100, 1e-7, None).unwrap();
    assert!(s.steps < 30 && s.verdict == Verdict::Saddle);
    near(s.lambda, -50.0, 1e-9);
    near(s.direction[77].abs(), 1.0, 1e-9);
}

#[test]
fn projected_gradients() {
    let b = Bounds { lower: vec![0.0, 0.0, -1.0, f64::NEG_INFINITY], upper: vec![1.0, 1.0, 1.0, f64::INFINITY] };
    let x = [0.25, 0.75, 0.0, 5.0];
    assert_eq!(projected_gradient(&x, &[1.0, -1.0, 0.5, 7.0], Some(&b)).unwrap(), [0.25, -0.25, 0.5, 7.0]);
    assert_eq!(projected_gradient(&x, &[-1.0, 1.0, 0.0, -7.0], Some(&b)).unwrap(), [-0.75, 0.75, 0.0, -7.0]);
    assert_eq!(projected_gradient(&x, &[1.0; 4], None).unwrap(), [1.0; 4]);
    assert_eq!(projected_gradient(&x, &[1.0; 3], None), Err(Error::Dimension));
    assert_eq!(projected_gradient(&x[..2], &[1.0; 2], Some(&b)), Err(Error::Dimension));
}
