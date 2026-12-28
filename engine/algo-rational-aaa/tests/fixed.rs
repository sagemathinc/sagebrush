//! Fixed expected values for every public function and every field of its result, without check/. The tables in
//! fixed_data/ come from tools/fixed.py (SPEC.md's algorithm again, in mpmath with 80 digits); the values written here
//! are closed forms, given beside them.
mod fixed_data;
use aaa::{aaa, clean_up, never, scipy_options, scipy_samples, AaaError, CleanUp, Options, Pole, Rational, Scalar, C64};
use fixed_data::{CASES, FORMS};

type P = (f64, f64);

pub struct Case {
    name: &'static str,
    z: &'static [P],
    f: &'static [P],
    tol: f64,
    mmax: usize,
    clean_up: Option<f64>,
    support: &'static [usize],
    weights: &'static [P],
    errors: &'static [f64],
    max_error: f64,
    relative_error: f64,
    /// error_bound - max_error
    rounding: f64,
    converged: bool,
    state: CleanUp,
}

/// A root, its nearest support point, its offset from it, and the least radius that SPEC.md's formula gives.
type Root = (P, usize, P, f64);

pub struct Form {
    name: &'static str,
    at: &'static [P],
    values: &'static [P],
    bounds: &'static [f64],
    infinity: Option<(P, f64)>,
    poles: &'static [Root],
    residues: &'static [P],
    influence: &'static [f64],
    poles_at_infinity: usize,
    zeros: &'static [Root],
    zeros_at_infinity: usize,
}

fn c(p: P) -> C64 {
    C64::new(p.0, p.1)
}

fn list<T: Scalar>(v: &[P], of: fn(P) -> T) -> Vec<T> {
    v.iter().map(|p| of(*p)).collect()
}

/// Equal up to `part` of the size.
fn near(a: C64, b: C64, part: f64) -> bool {
    (a - b).abs() <= part * b.abs()
}

fn close(a: f64, b: f64, part: f64) -> bool {
    near(C64::new(a, 0.0), C64::new(b, 0.0), part)
}

fn case<T: Scalar>(e: &Case, of: fn(P) -> T) {
    let (z, f) = (list(e.z, of), list(e.f, of));
    let n = e.name;
    let fit = aaa(&z, &f, Options { tol: e.tol, mmax: e.mmax, clean_up: e.clean_up }, &never).unwrap();
    assert_eq!(fit.support, e.support, "{n}");
    assert_eq!(fit.dropped, [0usize; 0], "{n}");
    assert_eq!((fit.converged, fit.clean_up), (e.converged, e.state), "{n}");
    assert_eq!(fit.r.points(), e.support.iter().map(|&i| z[i]).collect::<Vec<T>>(), "{n}");
    assert_eq!(fit.r.values(), e.support.iter().map(|&i| f[i]).collect::<Vec<T>>(), "{n}");
    assert_eq!((fit.r.weights().len(), fit.errors.len()), (e.weights.len(), e.errors.len()), "{n}");
    for (a, b) in fit.r.weights().iter().zip(e.weights) {
        assert!((a.lift() - c(*b)).abs() < 1e-11, "{n}: {a:?} {b:?}");
    }
    for (a, b) in fit.errors.iter().zip(e.errors) {
        assert!(close(*a, *b, 1e-9), "{n}: {a:e} {b:e}");
    }
    assert!(close(fit.max_error, e.max_error, 1e-9), "{n}: {:e}", fit.max_error);
    assert!(close(fit.relative_error, e.relative_error, 1e-9), "{n}: {:e}", fit.relative_error);
    assert!(close(fit.error_bound - fit.max_error, e.rounding, 0.05), "{n}: {:e}", fit.error_bound - fit.max_error);
}

#[test]
fn fits() {
    assert_eq!(CASES.len(), 6);
    for e in CASES {
        if e.z.iter().all(|z| z.1 == 0.0) {
            case::<f64>(e, |p| p.0);
        }
        case::<C64>(e, c);
    }
}

fn root(name: &str, got: (C64, usize, C64, f64, bool), want: &Root) {
    let (value, support, offset, radius, isolated) = got;
    assert!((value - c(want.0)).abs() <= 1e-14 * (1.0 + c(want.0).abs()), "{name}: {value:?} {want:?}");
    assert_eq!(support, want.1, "{name}: {want:?}");
    assert!((offset - c(want.2)).abs() <= 1e-14, "{name}: {offset:?} {want:?}");
    // (the computed sum itself, all rounding, comes on top: at most as much again)
    assert!(radius >= want.3 * (1.0 - 1e-9) && radius <= 2.1 * want.3, "{name}: {radius:e} {want:?}");
    assert!(isolated, "{name}: {want:?}");
}

/// `s`: the points times 2^s.0, the values times 2^s.1, the weights times 2^s.2.
fn form<T: Scalar>(e: &Form, r: [&[P]; 3], s: [i32; 3], of: fn(P) -> T) {
    let up = |v: &[P], k: i32| list(v, of).into_iter().map(|x| x.ldexp(k)).collect::<Vec<T>>();
    let r = Rational::new(&up(r[0], s[0]), &up(r[1], s[1]), &up(r[2], s[2])).unwrap();
    let n = e.name;
    let down = |x: C64, k: i32| Scalar::ldexp(x, -k);
    let real = |x: f64, k: i32| x.ldexp(-k);
    for ((x, v), b) in e.at.iter().zip(e.values).zip(e.bounds) {
        let x = of(*x).ldexp(s[0]);
        let y = r.eval_bounded(x);
        assert_eq!(r.eval(x), y.value, "{n}");
        assert!(near(down(y.value.lift(), s[1]), c(*v), 1e-14), "{n}: {y:?} {v:?}");
        assert!(close(real(y.bound, s[1]), *b, 1e-6), "{n}: {y:?} {b:e}");
        let y = r.eval_complex(x.lift());
        assert!(near(down(y.value, s[1]), c(*v), 1e-14) && close(real(y.bound, s[1]), *b, 1e-6), "{n}: {y:?}");
    }
    let y = r.at_infinity();
    match e.infinity {
        Some((v, b)) => assert!(near(down(y.value.lift(), s[1]), c(v), 1e-14) && close(real(y.bound, s[1]), b, 1e-6), "{n}: {y:?}"),
        None => assert_eq!(y.bound, f64::INFINITY, "{n}"),
    }
    let p = r.poles(&never).unwrap();
    assert_eq!((p.list.len(), p.at_infinity), (e.poles.len(), e.poles_at_infinity), "{n}");
    let samples = [of((0.3, 0.0)).ldexp(s[0]), of((-2.0, 0.0)).ldexp(s[0])];
    for (i, q) in p.list.iter().enumerate() {
        root(n, (down(q.value, s[0]), q.support, down(q.offset, s[0]), real(q.radius, s[0]), q.isolated), &e.poles[i]);
        assert!(near(down(q.residue, s[0] + s[1]), c(e.residues[i]), 1e-13), "{n}: {q:?}");
        assert!(close(real(r.influence(q, &samples), s[1]), e.influence[i], 1e-13), "{n}: {q:?}");
    }
    let z = r.zeros(&never).unwrap();
    assert_eq!((z.list.len(), z.at_infinity, z.identically_zero), (e.zeros.len(), e.zeros_at_infinity, false), "{n}");
    for (i, q) in z.list.iter().enumerate() {
        root(n, (down(q.value, s[0]), q.support, down(q.offset, s[0]), real(q.radius, s[0]), q.isolated), &e.zeros[i]);
    }
}

#[test]
fn rational_functions() {
    // points, values and weights as in tools/fixed.py
    let x = |v: &[f64]| v.iter().map(|x| (*x, 0.0)).collect::<Vec<P>>();
    let real = [
        [x(&[-1.0, 0.5, 2.0, 3.0]), x(&[1.0, -2.0, 0.75, 4.0]), x(&[1.0, -0.5, 2.0, 0.625])],
        [x(&[-1.0, 0.0, 2.0]), x(&[1.0, 2.0, 5.0]), x(&[1.0, 1.0, -2.0])],
        [x(&[-1.0, 0.0, 1.0]), x(&[1.0, 0.0, 4.0]), x(&[1.0, -2.0, 1.0])],
        [x(&[-1.0, 0.0, 1.5]), x(&[1.0, 5.0, 0.0]), x(&[1.0, 0.5, 2.0])],
    ];
    assert_eq!(FORMS.len(), 5);
    for (e, [z, f, w]) in FORMS.iter().zip(&real) {
        for s in [[0, 0, 0], [300, -400, 700], [-350, 500, -900]] {
            form::<f64>(e, [z, f, w], s, |p| p.0);
            form::<C64>(e, [z, f, w], s, c);
        }
    }
    let z = [(0.0, 1.0), (1.0, 0.0), (-1.0, -0.5), (0.5, 2.0)];
    let f = [(1.0, 1.0), (0.0, -2.0), (3.0, 0.25), (-1.0, 0.0)];
    let w = [(1.0, 0.0), (0.5, 0.5), (0.0, -1.0), (-0.75, 0.25)];
    for s in [[0, 0, 0], [300, -400, 700]] {
        form::<C64>(&FORMS[4], [&z, &f, &w], s, c);
    }
}

#[test]
fn special_arguments() {
    let r = Rational::new(&[-1.0, 0.0, 1.5], &[1.0, 0.0, 3.0], &[1.0, 0.5, 2.0]).unwrap();
    assert_eq!((r.points(), r.values(), r.weights()), (&[-1.0, 0.0, 1.5][..], &[1.0, 0.0, 3.0][..], &[1.0, 0.5, 2.0][..]));
    // a support point: the value, bound 0
    let v = r.eval_bounded(1.5);
    assert_eq!((v.value, v.bound, r.eval(-1.0)), (3.0, 0.0, 1.0));
    let v = r.eval_complex(C64::new(1.5, 0.0));
    assert_eq!((v.value, v.bound), (C64::new(3.0, 0.0), 0.0));
    // infinity: (1 + 6) / 3.5
    assert_eq!((r.eval(f64::INFINITY), r.eval(f64::NEG_INFINITY)), (2.0, 2.0));
    assert!(r.eval(f64::NAN).is_nan() && r.eval_bounded(f64::NAN).bound == f64::INFINITY);
    // 1 / (x + 1) + 1 / (x - 1) is 0 at 0, the numerator isn't
    let v = Rational::new(&[-1.0, 1.0], &[1.0, 2.0], &[1.0, 1.0]).unwrap().eval_bounded(0.0);
    assert_eq!((v.value.abs(), v.bound), (f64::INFINITY, f64::INFINITY));
    // both are 0
    assert!(Rational::new(&[-1.0, 1.0], &[1.0, 1.0], &[1.0, 1.0]).unwrap().eval(0.0).is_nan());
    // a point with weight 0 is left out; no value but 0
    let r = Rational::new(&[0.0, 5.0, 1.0], &[0.0, 7.0, 0.0], &[1.0, 0.0, 1.0]).unwrap();
    assert_eq!((r.points(), r.values(), r.weights()), (&[0.0, 1.0][..], &[0.0, 0.0][..], &[1.0, 1.0][..]));
    let z = r.zeros(&never).unwrap();
    assert!(z.identically_zero && z.list.is_empty() && z.at_infinity == 0);
    // influence: 6 / |0.5 - 2|; none for residue 0; no such support point; an infinite residue
    let one = Rational::new(&[1.0], &[1.0], &[1.0]).unwrap();
    let p = Pole { value: C64::new(0.5, 0.0), residue: C64::new(0.0, 6.0), radius: 0.0, isolated: true, support: 0, offset: C64::new(-0.5, 0.0) };
    assert_eq!(one.influence(&p, &[2.0, 3.0]), 4.0);
    assert_eq!(one.influence(&Pole { residue: C64::ZERO, ..p }, &[2.0]), 0.0);
    assert!(one.influence(&Pole { support: 1, ..p }, &[2.0]).is_nan());
    assert_eq!(one.influence(&Pole { residue: C64::infinity(), ..p }, &[2.0]), f64::INFINITY);
}

#[test]
fn roots_that_are_not_isolated() {
    // d = (x - 1/2)^2 / (x (x - 1) (x + 1)): the weight at z is (z - 1/2)^2 / (product of the differences to the other
    // points), so 1/4 / (-1), 1/4 / 2 and 9/4 / 2
    let r = Rational::new(&[0.0, 1.0, -1.0], &[1.0, 2.0, 5.0], &[-0.25, 0.125, 1.125]).unwrap();
    let p = r.poles(&never).unwrap();
    assert_eq!((p.list.len(), p.at_infinity), (2, 0));
    for q in &p.list {
        assert!(!q.isolated && (q.value - C64::new(0.5, 0.0)).abs() < 1e-7 && q.radius >= (q.value - C64::new(0.5, 0.0)).abs(), "{q:?}");
    }
}

#[test]
fn constants_exact_functions_and_a_dropped_point() {
    // 7 everywhere: one point, no error
    let fit = aaa(&[1.0, 2.0, 3.0], &[7.0; 3], Options::default(), &never).unwrap();
    assert_eq!((fit.support.clone(), fit.errors.clone(), fit.max_error, fit.relative_error), (vec![0], vec![0.0], 0.0, 0.0));
    assert_eq!((fit.r.weights(), fit.converged, fit.clean_up), (&[1.0][..], true, CleanUp::NotRun));
    // 1 / x at 1, 2, 4: the mean is 7 / 12, the errors 5/12, 1/12, 1/3: the points 1, then 4 (error 1 - 1/4 of the constant 1);
    // w_1 (1 - 1/2) / (1 - 2) + w_2 (1/4 - 1/2) / (4 - 2) = 0 with columns (f_i - f_j) / (z_i - z_j) = -1/2 and -1/8:
    // w = (-1, 4) / sqrt 17, d = 0 at x = (4 w_1 + w_2) / (w_1 + w_2) = 0
    let fit = aaa(&[1.0, 2.0, 4.0], &[1.0, 0.5, 0.25], Options { clean_up: None, ..Options::default() }, &never).unwrap();
    assert_eq!(fit.support, [0, 2]);
    let s = 17f64.sqrt();
    assert!(close(fit.r.weights()[0], -1.0 / s, 1e-14) && close(fit.r.weights()[1], 4.0 / s, 1e-14), "{:?}", fit.r);
    assert!(fit.errors[0] == 0.75 && fit.errors[1] < 1e-15 && fit.converged);
    let p = fit.r.poles(&never).unwrap();
    assert!(p.list.len() == 1 && p.list[0].value.abs() < 1e-14 && close(p.list[0].residue.re, 1.0, 1e-13), "{p:?}");
    // 1, 1, 0, 0 at 0, .., 3: the points 0, then 2; the matrix has the rows (0, -1) and (-1/3, 0), so w = (1, 0): r = 1
    let fit = aaa(&[0.0, 1.0, 2.0, 3.0], &[1.0, 1.0, 0.0, 0.0], Options::default(), &never).unwrap();
    assert_eq!((fit.support, fit.dropped, fit.r.weights(), fit.errors), (vec![0], vec![2], &[1.0][..], vec![1.0, 1.0]));
    assert_eq!((fit.max_error, fit.relative_error, fit.converged, fit.clean_up), (1.0, 1.0, false, CleanUp::NotRun));
    // the mean itself, seen in the choice of the first point: 4, 5, 0 have the mean 3; then r = 0
    let (z, f) = ([1.0, 2.0, 4.0], [4.0, 5.0, 0.0]);
    let fit = aaa(&z, &f, Options { mmax: 1, ..Options::default() }, &never).unwrap();
    assert_eq!((fit.support, fit.errors, fit.max_error, fit.relative_error, fit.converged), (vec![2], vec![5.0], 5.0, 1.0, false));
    // 1, 2, 8 have the mean 11/3; r = 8, the error 7, 7/8 of the largest value: a tolerance of 7/8 is reached, a smaller one isn't
    for (tol, yes) in [(0.875, true), (0.8749, false)] {
        let fit = aaa(&z, &[1.0, 2.0, 8.0], Options { tol, mmax: 2, clean_up: None }, &never).unwrap();
        assert_eq!((fit.support.len() == 1, fit.errors[0]), (yes, 7.0));
        let fit = aaa(&z, &[1.0, 2.0, 8.0], Options { tol, mmax: 1, clean_up: None }, &never).unwrap();
        assert_eq!((fit.support, fit.relative_error, fit.converged), (vec![2], 0.875, yes));
    }
}

#[test]
fn wide_ranges() {
    // values 0, 0, 1, 1, 1e-280 at 0, .., 4: three points are enough for all but the smallest value
    let fit = aaa(&[0.0, 1.0, 2.0, 3.0, 4.0], &[0.0, 0.0, 1.0, 1.0, 1e-280], Options::default(), &never).unwrap();
    assert!(fit.errors.len() <= 3 && fit.relative_error <= 1.0, "{fit:?}");
    // weights 1 and e at 0 and 1: 1 / x + e / (x - 1) = 0 at 1 / (1 + e), so e / (1 + e) before 1; values 1 and 2:
    // residue e / (1 + e)^2. 2^-900 is the last ratio allowed.
    let r = |k: i32| Rational::new(&[0.0, 1.0], &[1.0, 2.0], &[1.0, 1.0.ldexp(-k)]).unwrap();
    for k in [600, 900] {
        let p = r(k).poles(&never).unwrap().list[0];
        let e = 1.0.ldexp(-k);
        assert!(close(p.offset.re, -e, 1e-14) && p.support == 1 && p.value == C64::ONE && p.isolated, "{p:?}");
        assert!(close(p.residue.re, e, 1e-14) && close(r(k).influence(&p, &[0.0, 1.0]), 1.0, 1e-14), "{p:?}");
    }
    assert_eq!(r(901).poles(&never), Err(AaaError::Range));
    // weights more than 1e200 apart: the clean-up can't look at the poles, and says so
    let (z, f) = ([0.0, -6e-117, -2.0, 3e-30], [0.04, 5e-269, 5e-265, 2e-204]);
    let fit = aaa(&z, &f, Options { tol: 0.0, ..Options::default() }, &never).unwrap();
    assert!(fit.clean_up == CleanUp::Failed && fit.r.poles(&never).is_err());
    assert_eq!((fit.max_error, fit.support.len() + fit.dropped.len()), (fit.errors[fit.errors.len() - 1], fit.errors.len()));
}

#[test]
fn roots_beside_support_points() {
    // n = 1 / (x + 1) + 1 / (x - 1) is 0 at 0, and so is the value at the support point 0: a double zero of r
    let r = Rational::new(&[-1.0, 0.0, 1.0], &[1.0, 0.0, 1.0], &[1.0, 3.0, 1.0]).unwrap();
    let z = r.zeros(&never).unwrap();
    assert!(z.list.len() == 2 && z.list.iter().all(|z| !z.isolated && z.value.abs() < 1e-15), "{z:?}");
    // 1 / x + 1 / (2 (x - 1)) = 0 at 2/3; values 1 and 2 i: n = 3/2 - 3 i, d' = -9/4 - 9/2, so the residue (-2 + 4 i) / 9
    let c = |re, im| C64::new(re, im);
    let r = Rational::new(&[c(0.0, 0.0), c(1.0, 0.0)], &[c(1.0, 0.0), c(0.0, 2.0)], &[c(1.0, 0.0), c(0.5, 0.0)]).unwrap();
    let p = r.poles(&never).unwrap().list[0];
    assert!(near(p.value, c(2.0 / 3.0, 0.0), 1e-15) && near(p.residue, c(-2.0 / 9.0, 4.0 / 9.0), 1e-14), "{p:?}");
}

/// Forms with a double pole, which 31 digits can't prove: the list comes from the steps in f64. Expected values: the
/// roots of the polynomial d prod (x - z_j) in mpmath with 60 digits.
#[test]
fn poles_found_in_f64() {
    // the double pole 1/2 of `roots_that_are_not_isolated`, and a fourth point with a tiny weight: the pencil's eigenvalues
    // don't lead to a list, the second starting values do. The poles: the fourth point - 2.204..e-38, and 1/2 -+ 1.07e-16
    let z = -3.0.ldexp(-23);
    let r = Rational::new(&[0.0, 1.0, -1.0, z], &[1.0; 4], &[-0.25, 0.125, 1.125, 5.0.ldexp(-108)]).unwrap();
    let p = r.poles(&never).unwrap();
    assert_eq!((p.list.len(), p.at_infinity), (3, 0));
    let q = &p.list[0];
    assert!(q.support == 3 && q.value == C64::new(z, 0.0) && close(q.offset.re, -2.204048754873345e-38, 1e-13) && q.offset.im == 0.0 && q.isolated, "{q:?}");
    assert!(p.list[1..].iter().all(|q| !q.isolated && (q.value - C64::new(0.5, 0.0)).abs() < 1e-7 && q.radius > 1e-8), "{p:?}");
    // (x - 1/2)^2 / (x (x - 1) (x + 1) (x - 2)): the weights are 1/4 / 2, 1/4 / (-2), 9/4 / (-6), 9/4 / 6, their sum 0. The
    // double pole must be in the list, not a value far away in its place
    let r = Rational::new(&[0.0, 1.0, -1.0, 2.0], &[1.0; 4], &[0.125, -0.125, -0.375, 0.375]).unwrap();
    let p = r.poles(&never).unwrap();
    assert_eq!((p.list.len(), p.at_infinity), (2, 1));
    assert!(p.list.iter().all(|q| (q.value - C64::new(0.5, 0.0)).abs() < 1e-6), "{p:?}");
}

/// Weights whose sum is 8 U: a pole counted as infinite. The other one is given for the weights with that sum made 0,
/// w_j - w_j^2 sum w / sum w^2 (SPEC.md, "With 31 digits"): 32768.00000095363551, in mpmath with 60 digits. For the weights
/// as they are it would be 32767.96875.
#[test]
fn a_pole_beside_one_counted_as_infinite() {
    let e = 1.0.ldexp(-16);
    let r = Rational::new(&[0.0, 1.0, -1.0], &[1.0, 2.0, 5.0], &[1.0, e - 0.5, -0.5 - e + 16.0.ldexp(-54)]).unwrap();
    let p = r.poles(&never).unwrap();
    assert_eq!((p.list.len(), p.at_infinity), (1, 1));
    assert!(near(p.list[0].value, C64::new(32768.00000095363551, 0.0), 1e-12), "{p:?}");
}

/// More support points than 1000, once the limit of `Rational::new`. With the weights 1, 0, .., 0, 1 and the values 1 and 3 it is
/// (1 + 3/5000) / (1 + 1/5000) at -1.
#[test]
fn no_limit_on_support_points() {
    let m = 5000;
    let z: Vec<f64> = (0..m).map(|j| j as f64).collect();
    let mut w = vec![0.0; m];
    let mut f = vec![1.0; m];
    (w[0], w[m - 1], f[m - 1]) = (1.0, 1.0, 3.0);
    let r = Rational::new(&z, &f, &w).unwrap();
    assert_eq!((r.points().len(), r.eval(-1.0)), (2, 5003.0 / 5001.0));
    let ones = Rational::new(&z, &vec![2.0; m], &vec![1.0; m]).unwrap();
    assert_eq!((ones.points().len(), ones.eval(0.5)), (m, 2.0));
}

/// The clean-up alone does what `aaa` does with it; so does a second one on its result, which finds nothing more.
#[test]
fn clean_up_alone() {
    let z: Vec<f64> = (0..200).map(|i| -1.0 + i as f64 / 99.5).collect();
    let f: Vec<f64> = z.iter().map(|x| x.exp() / (x - 1.25)).collect();
    let o = Options { tol: 0.0, mmax: 25, clean_up: None };
    let with = Options { clean_up: Some(1e-13), ..o };
    let (raw, want) = (aaa(&z, &f, o, &never).unwrap(), aaa(&z, &f, with, &never).unwrap());
    assert!(matches!(want.clean_up, CleanUp::Removed(n) if n > 0) && !want.reached, "{:?}", want.clean_up);
    let got = clean_up(&z, &f, &raw.support, raw.r.weights(), with, &never).unwrap();
    assert_eq!((&got.r, &got.support, got.clean_up, got.max_error), (&want.r, &want.support, want.clean_up, want.max_error));
    assert_eq!(clean_up(&z, &f, &raw.support, raw.r.weights(), o, &never).unwrap().clean_up, CleanUp::NotRun);
    let fails = |s: &[usize], w: &[f64]| clean_up(&z, &f, s, w, with, &never).unwrap_err();
    assert_eq!(fails(&[1, 2], &[1.0]), AaaError::Length { points: 2, values: 1 });
    assert_eq!(fails(&[1, 200], &[1.0, 1.0]), AaaError::NotFinite { index: 1 });
    assert_eq!(fails(&[1, 2], &[f64::NAN, 1.0]), AaaError::NotFinite { index: 0 });
    assert_eq!(fails(&[3, 1, 1], &[1.0; 3]), AaaError::Duplicate { first: 1, second: 2 });
    assert_eq!(fails(&[1, 2], &[0.0; 2]), AaaError::NoWeight);
}

/// max(x - 1/4, 0) and a step at 9 points, 5 of them support points: 4 rows, so A w = 0 has a solution, and with no w_j = 0
/// the form takes all 9 values: the error is 0. But the plain singular vector is 0 at most support points, and the values
/// there are missed by 3/4 and 1: the second weight vector (SPEC.md, "A singular Loewner matrix") has to be taken.
#[test]
fn a_singular_matrix_gives_weights_without_zeros() {
    let x: Vec<f64> = (0..9).map(|i| i as f64 / 4.0 - 1.0).collect();
    let o = Options { tol: 0.0, mmax: 5, clean_up: None };
    for f in [x.iter().map(|x| (x - 0.25).max(0.0)).collect::<Vec<f64>>(), x.iter().map(|x| if *x < 0.3 { 0.0 } else { 1.0 }).collect()] {
        let fit = aaa(&x, &f, o, &never).unwrap();
        assert!(fit.dropped.is_empty() && fit.support.len() == 5 && fit.max_error < 1e-12, "{fit:?}");
    }
}

/// The bounds where they are far from the plain rounding error, against SPEC.md's formulas.
#[test]
fn bounds_beside_a_pole_and_with_a_small_leading_coefficient() {
    let u = f64::EPSILON / 2.0;
    // weights 1, 1 and values 1, 2 at -1, 1; the pole is 0. At x = 2^-43 the nearest point is 1: T = (x - 1) / (x + 1) and 1,
    // D = 2 x / (x + 1), N = T + 2, g = 18 U; the error of D is 1.8 % of D
    let x = 1.0.ldexp(-43);
    let v = Rational::new(&[-1.0, 1.0], &[1.0, 2.0], &[1.0, 1.0]).unwrap().eval_bounded(x);
    let (d, n, g) = (2.0 * x / (x + 1.0), (x - 1.0) / (x + 1.0) + 2.0, 18.0 * u);
    let value = n / d;
    let bound = (g * 3.0 + value * g * 2.0) / (d - g * 2.0) + 10.0 * u * value;
    assert!(close(v.value, value, 1e-3) && close(v.bound, bound, 3e-3), "{v:?} {value:e} {bound:e}");
    // x next to the point 0, seen from there: the terms are 1 and nearly 0
    let v = Rational::new(&[0.0, 1.0], &[3.0, 5.0], &[1.0, 1.0]).unwrap().eval_bounded(1e-310);
    assert!(v.value == 3.0 && v.bound < 1e-13, "{v:?}");
    // weights 1 + 64 U and -1 at 1 and -1: their sum is known to (2 + 8) U (2 + 64 U), and the radius is the error
    // (2 + 24) U (|w_k| + |off w_j / (p - z_j)|) times |p - z_j| over the rest of that sum, or up to twice as much
    let q = Rational::new(&[1.0, -1.0], &[1.0, 2.0], &[1.0 + 64.0 * u, -1.0]).unwrap().poles(&never).unwrap().list[0];
    let near = q.offset.re.abs();
    let least = 26.0 * u * (1.0 + near / (near + 2.0)) * (near + 2.0) / (64.0 * u - 10.0 * u * (2.0 + 64.0 * u));
    assert!(q.radius >= least * (1.0 - 1e-9) && q.radius <= 2.1 * least, "{q:?} {least:e}");
}

/// 7/4 / x at 1, 2, 4: the pole 0 has the residue 7/4 and is 1 away from the sample 1, so 7/4 / (7/4) = 1 is compared with
/// the clean-up tolerance. With 3/2 it goes, and the point 1 with it; the constant 7/16 is left, with the error 3/4 of the
/// largest value. With 1/2 it stays.
#[test]
fn the_clean_up_compares_with_the_largest_value() {
    let run = |t: f64| aaa(&[1.0, 2.0, 4.0], &[1.75, 0.875, 0.4375], Options { clean_up: Some(t), ..Options::default() }, &never).unwrap();
    let fit = run(1.5);
    assert_eq!((fit.clean_up, &fit.support[..], fit.r.values(), fit.relative_error, fit.converged), (CleanUp::Removed(1), &[2][..], &[0.4375][..], 0.75, false));
    let fit = run(0.5);
    assert_eq!((fit.clean_up, &fit.support[..], fit.converged), (CleanUp::Clean, &[0, 2][..], true));
}

#[test]
fn numbers() {
    // 3 + 4 i and 1 - 2 i
    let (a, b) = (C64::new(3.0, 4.0), C64::new(1.0, -2.0));
    assert_eq!((a + b, a - b, a * b, -a), (C64::new(4.0, 2.0), C64::new(2.0, 6.0), C64::new(11.0, -2.0), C64::new(-3.0, -4.0)));
    assert_eq!((a.re(), a.im(), a.conj(), a.abs(), a.scale(0.5)), (3.0, 4.0, C64::new(3.0, -4.0), 5.0, C64::new(1.5, 2.0)));
    // (3 + 4 i) (1 + 2 i) / 5 = -1 + 2 i, also far out in the range
    assert!(near(a.div(b), C64::new(-1.0, 2.0), 1e-15));
    assert!(near(a.scale(1e300).div(b.scale(1e-5)).scale(1e-305), C64::new(-1.0, 2.0), 1e-14));
    assert_eq!(a.div(C64::new(0.0, 2.0)), C64::new(2.0, -1.5));
    assert_eq!((Scalar::ldexp(a, 3), a.lift(), C64::from_f64(2.0), C64::default()), (C64::new(24.0, 32.0), a, C64::new(2.0, 0.0), C64::ZERO));
    assert_eq!((C64::ONE, C64::infinity()), (C64::new(1.0, 0.0), C64::new(f64::INFINITY, 0.0)));
    assert!(a.finite() && !C64::infinity().finite() && !C64::new(0.0, f64::NAN).finite() && !<C64 as Scalar>::nan().finite());
    // conj(3 + 4 i) (1 - 2 i) + conj(i) 2 = (-5 - 10 i) - 2 i
    assert_eq!(C64::dotc(&[a, C64::new(0.0, 1.0)], &[b, C64::new(2.0, 0.0)]), C64::new(-5.0, -12.0));
    assert!(<f64 as Scalar>::REAL && !<C64 as Scalar>::REAL);

    let x = -3.0f64;
    assert_eq!((Scalar::re(x), x.im(), x.conj(), Scalar::abs(x), x.scale(2.0), x.div(4.0)), (-3.0, 0.0, -3.0, 3.0, -6.0, -0.75));
    assert_eq!((x.lift(), f64::from_f64(2.5), <f64 as Scalar>::infinity()), (C64::new(-3.0, 0.0), 2.5, f64::INFINITY));
    assert!(x.finite() && !f64::NAN.finite() && !f64::INFINITY.finite() && <f64 as Scalar>::nan().is_nan());
    // 1 + 4 + .. + 100 = 385
    let n: Vec<f64> = (1..=10).map(f64::from).collect();
    assert_eq!(f64::dotc(&n, &n), 385.0);
    // powers of 2 to the ends of the range
    assert_eq!((x.ldexp(4), x.ldexp(-1074), 1.0.ldexp(-1074), 1.0.ldexp(-1080)), (-48.0, -1.5e-323, 5e-324, 0.0));
    assert_eq!((1.0.ldexp(1023), 1.0.ldexp(1024), x.ldexp(5000), 5e-324.ldexp(1074)), (8.98846567431158e307, f64::INFINITY, f64::NEG_INFINITY, 1.0));
}

#[test]
fn front_end_options_limits_and_messages() {
    // eps^(3/4) = 2^-39
    assert_eq!(scipy_options(), Options { tol: 1.8189894035458565e-12, mmax: 100, clean_up: Some(1e-13) });
    assert_eq!(Options::default(), Options { tol: 1e-13, mmax: 100, clean_up: Some(1e-13) });
    assert!(!never());
    let (z, f) = scipy_samples(&[2.0, 1.0, 3.0, 2.0, -1.0, 0.5], &[1.0, 2.0, f64::NAN, 9.0, 4.0, f64::INFINITY], &never).unwrap();
    assert_eq!((z, f), (vec![-1.0, 1.0, 2.0], vec![4.0, 2.0, 1.0]));
    let i = |re, im| C64::new(re, im);
    let (z, f) = scipy_samples(&[i(1.0, 2.0), i(1.0, -2.0), i(0.0, 9.0), i(1.0, 2.0)], &[i(1.0, 0.0), i(2.0, 0.0), i(3.0, 0.0), i(4.0, 0.0)], &never).unwrap();
    assert_eq!((z, f), (vec![i(0.0, 9.0), i(1.0, -2.0), i(1.0, 2.0)], vec![i(3.0, 0.0), i(2.0, 0.0), i(1.0, 0.0)]));
    assert_eq!(scipy_samples(&[1.0, f64::NAN], &[1.0, 1.0], &never), Err(AaaError::NotFinite { index: 1 }));
    assert_eq!(scipy_samples(&[1.0], &[1.0, 1.0], &never), Err(AaaError::Length { points: 1, values: 2 }));

    let run = |z: &[f64], f: &[f64], o: Options| aaa(z, f, o, &never).map(|_| ()).unwrap_err();
    let o = Options::default();
    let new = |z: &[f64], f: &[f64], w: &[f64]| Rational::new(z, f, w).unwrap_err();
    let both = Rational::new(&[0.0, 1.0], &[1.0, 2.0], &[1.0, 1e-300]).unwrap();
    for (e, want, text) in [
        (run(&[1.0, 2.0], &[1.0], o), AaaError::Length { points: 2, values: 1 }, "2 points but 1 values"),
        (run(&[1.0], &[1.0], o), AaaError::TooFew, "too few points"),
        (new(&[], &[], &[]), AaaError::TooFew, "too few points"),
        (run(&[1.0, 2.0, 3.0], &[1.0, 1.0, f64::NAN], o), AaaError::NotFinite { index: 2 }, "entry 2 is NaN or infinite"),
        (run(&[1.0, 0.0, 3.0, -0.0], &[1.0; 4], o), AaaError::Duplicate { first: 1, second: 3 }, "samples 1 and 3 are at the same point"),
        (run(&[1.0, 2.0, 2.0, 1.0], &[1.0; 4], o), AaaError::Duplicate { first: 1, second: 2 }, "samples 1 and 2 are at the same point"),
        (run(&[1.0, 0.0, 1e-130], &[1.0, 5.0, 2.0], Options { tol: 0.0, ..o }), AaaError::Spread { first: 1, second: 2 }, "points 1 and 2 are too close for the size of the points"),
        (new(&[1.0, 0.0, 1e-130], &[1.0; 3], &[1.0; 3]), AaaError::Spread { first: 1, second: 2 }, "points 1 and 2 are too close for the size of the points"),
        (new(&[1.0, 2.0], &[1.0; 2], &[0.0; 2]), AaaError::NoWeight, "all weights are zero"),
        (run(&[1.0, 2.0], &[1.0; 2], Options { mmax: 0, ..o }), AaaError::Option("at least one support point is needed"), "at least one support point is needed"),
        (run(&[1.0, 2.0], &[1.0; 2], Options { tol: -1.0, ..o }), AaaError::Option("the tolerance must be a finite number >= 0"), "the tolerance must be a finite number >= 0"),
        (run(&[1.0, 2.0], &[1.0; 2], Options { clean_up: Some(f64::NAN), ..o }), AaaError::Option("the clean-up tolerance must be a finite number >= 0"), "the clean-up tolerance must be a finite number >= 0"),
        (both.poles(&never).unwrap_err(), AaaError::Range, "the weights, or weights times values, differ too much in size"),
        (both.zeros(&|| true).unwrap_err(), AaaError::Range, "the weights, or weights times values, differ too much in size"),
        (aaa(&[1.0, 2.0], &[1.0; 2], o, &|| true).unwrap_err(), AaaError::Cancelled, "cancelled"),
        (AaaError::NoConvergence, AaaError::NoConvergence, "an inner iteration did not converge"),
        (AaaError::Memory, AaaError::Memory, "not enough memory"),
    ] {
        assert_eq!(e, want);
        assert_eq!(e.to_string(), text);
    }
}
