//! Fixed numbers for every public function and every field of the results. The numbers of tests/fixed_values/mod.rs were
//! computed by check/fixed_values.py in 60 digits (mpmath) from the equations and SPEC.md, independently of src/. Where a
//! number comes from elsewhere, the test says so.
mod common;
#[allow(clippy::excessive_precision)]
mod fixed_values;
use common::*;
use fixed_values::*;
use mateq::*;

trait Pair: Copy {
    type To: Num;
    fn to(self) -> Self::To;
}
impl Pair for f64 {
    type To = f64;
    fn to(self) -> f64 {
        self
    }
}
impl Pair for (f64, f64) {
    type To = C64;
    fn to(self) -> C64 {
        C64 { re: self.0, im: self.1 }
    }
}
fn all<P: Pair>(v: &[P]) -> Vec<P::To> {
    v.iter().map(|x| x.to()).collect()
}
/// every real and imaginary part within `tol` of the largest entry
fn close<T: Num>(what: &str, x: &[T], y: &[T], tol: f64)
where
    T::Ck: mateq_check::Num,
{
    use mateq_check::Num;
    assert_eq!(x.len(), y.len(), "{what}");
    let parts = |v: &[T]| v.iter().flat_map(|z| { let (a, b) = z.ck().parts(); [a, b] }).collect::<Vec<f64>>();
    let (x, y) = (parts(x), parts(y));
    let top = y.iter().fold(0.0f64, |m, v| m.max(v.abs()));
    for (a, b) in x.iter().zip(&y) {
        assert!((a - b).abs() <= tol * top, "{what}: {x:?}\n{y:?}");
    }
}
fn near(what: &str, x: f64, y: f64, tol: f64) {
    assert!((x / y - 1.0).abs() <= tol, "{what}: {x:e}, not {y:e}");
}

fn linear_table<P: Pair>(table: &[Lin<P>]) {
    for t in table {
        let (a, b, c, x) = (all(t.a), all(t.b), all(t.c), all(t.x));
        let s = P::To::call(t.eq, &a, t.m, &b, t.n, &c, &never).unwrap();
        close(t.eq, &s.x, &x, 4e-15);
        // rcond is an estimate from above by at most three steps of inverse iteration
        assert!(s.rcond >= 0.999 * t.rcond && s.rcond <= 1.25 * t.rcond, "{}: rcond {:e}, true {:e}", t.eq, s.rcond, t.rcond);
        assert!(s.residual <= 1e-15);
    }
}
#[test]
fn linear_real() {
    linear_table(&LINEAR);
}
#[test]
fn linear_complex() {
    linear_table(&ZLINEAR);
}

fn riccati_table<P: Pair>(table: &[Ric<P>]) {
    for t in table {
        let (a, b, q, r, e, s) = (all(t.a), all(t.b), all(t.q), all(t.r), t.e.map(all), t.s.map(all));
        let (x, k) = (all(t.x), all(t.k));
        for balance in [false, true] {
            let p = RiccatiInput { n: 2, m: t.m, a: &a, b: &b, q: &q, r: &r, e: e.as_deref(), s: s.as_deref(), balance };
            let g = P::To::ric(t.discrete, &p, &never).unwrap();
            close(t.name, &g.x, &x, 5e-16);
            close(t.name, &g.k, &k, 1e-15);
            let mut w: Vec<(f64, f64)> = g.closed_loop.iter().map(|z| (z.re, z.im)).collect();
            w.sort_by(|a, b| a.partial_cmp(b).unwrap());
            for (u, v) in w.iter().zip(&t.closed_loop) {
                assert!((u.0 - v.0).abs() <= 1e-14 && (u.1 - v.1).abs() <= 1e-14, "{}: {w:?}", t.name);
            }
            // these belong to the X returned, bit by bit, and to the coordinates, which `balance` changes
            assert_eq!(g.x, all(t.returned), "{}", t.name);
            let [residual, error_bound, gain_error, kappa] = if balance { t.balanced } else { [t.residual, t.error_bound, t.gain_error, t.kappa] };
            near("residual", g.residual, residual, 1e-6);
            near("error_bound", g.error_bound, error_bound, 1e-6);
            near("gain_error", g.gain_error, gain_error, 1e-6);
            near("kappa", g.kappa, kappa, 1e-6);
        }
    }
}
#[test]
fn riccati_real() {
    riccati_table(&RICCATI);
}
#[test]
fn riccati_complex() {
    riccati_table(&ZRICCATI);
}

fn inp<'a>(n: usize, m: usize, a: &'a [f64], b: &'a [f64], q: &'a [f64], r: &'a [f64]) -> RiccatiInput<'a, f64> {
    RiccatiInput { n, m, a, b, q, r, e: None, s: None, balance: true }
}

/// Published values: closed forms of examples in Benner, Laub and Mehrmann's collections (1995), SPC 95-22 (CAREX)
/// and SPC 95-23 (DAREX).
#[test]
fn published_examples() {
    let (r2, r5) = (2f64.sqrt(), 5f64.sqrt());
    let (a2, b2, q2) = ([4.0, -4.5, 3.0, -3.5], [1.0, -1.0], [9.0, 6.0, 6.0, 4.0]);
    let integrator = [0.0, 0.0, 1.0, 0.0];
    let e2 = [0.0, 1.0];
    let i = [1.0, 0.0, 0.0, 1.0];
    // example 9 has a parameter eps in A, here 1e-6 and 1e6
    for (name, discrete, p, x) in [
        ("CAREX 1", false, inp(2, 1, &integrator, &e2, &[1.0, 0.0, 0.0, 2.0], &[1.0]), [2.0, 1.0, 1.0, 2.0]),
        ("CAREX 2", false, inp(2, 1, &a2, &b2, &q2, &[1.0]), q2.map(|v| v * (1.0 + r2))),
        ("CAREX 9", false, inp(2, 1, &[0.0, 0.0, 1e6, 0.0], &e2, &i, &[1.0]), [2000001f64.sqrt() / 1e6, 1.0, 1.0, 2000001f64.sqrt()]),
        ("CAREX 11", false, inp(2, 1, &[2.0, 4.0, 1.0, 1.0], &[1.0, 1.0], &[-7.0, -3.0, -3.0, 0.0], &[1.0]), [2.0, 1.0, 1.0, 1.0]),
        ("DAREX 1", true, inp(2, 1, &a2, &b2, &q2, &[1.0]), q2.map(|v| v * (1.0 + r5) / 2.0)),
        ("DAREX 3", true, inp(2, 1, &[2.0, 1.0, -1.0, 0.0], &[1.0, 0.0], &[0.0, 0.0, 0.0, 1.0], &[0.0]), i),
        ("DAREX 5", true, inp(2, 1, &integrator, &e2, &[1.0, 2.0, 2.0, 4.0], &[1.0]), [1.0, 2.0, 2.0, 2.0 + r5]),
        ("DAREX 12", true, inp(2, 1, &[0.0, 0.0, 1e6, 0.0], &e2, &i, &[1.0]), [1.0, 0.0, 0.0, 1.0 + 1e12]),
    ] {
        let s = f64::ric(discrete, &p, &never).unwrap_or_else(|e| panic!("{name}: {e:?}"));
        close(name, &s.x, &x, 1e-15);
    }
}

/// `balance` decides whether a badly scaled equation is solved: D = diag(1, 2^k).
#[test]
fn balancing() {
    for ((discrete, a, b, q, x), k) in GRADED.into_iter().zip([60, 60]) {
        let d = [1.0, 2f64.powi(k)];
        let a = [a[0], a[1] * d[1], a[2] / d[1], a[3]];
        let q = [q[0], 0.0, 0.0, q[1] / d[1] / d[1]];
        let b = [b[0], b[1] * d[1]];
        let mut p = inp(2, 1, &a, &b, &q, &[1.0]);
        let s = f64::ric(discrete, &p, &never).unwrap();
        near("x11", s.x[0], x[0], 1e-15);
        near("x12", s.x[1] * d[1], x[1], 1e-15);
        near("x22", s.x[3] * d[1] * d[1], x[2], 1e-15);
        assert!(s.error_bound < 1e-15);
        p.balance = false;
        assert!(matches!(f64::ric(discrete, &p, &never), Err(Error::NoStabilizingSolution | Error::NotCertified { .. })));
    }
}

/// `residual` of the linear equations where it is large enough to be known in advance: X loses its last bits by underflow.
/// (By hand: a = b = 2^100, c = 2^-940 (1 + 2^-36), x = 2^-1041; and so on.)
#[test]
fn the_residual_of_an_x_that_underflows() {
    let p = |e: i32| 2f64.powi(e);
    let c = |k: i32| 2f64.powi(-940) * (1.0 + 2f64.powi(k));
    let tiny = |e: i32| 2f64.powi(-1000) * 2f64.powi(e + 1000);
    let s = sylvester(&[p(100)], 1, &[p(100)], 1, &[c(-36)], &never).unwrap();
    assert_eq!(s.x, [tiny(-1041)]);
    near("sylvester", s.residual, p(-37), 1e-9);
    // twice the loss is above the limit 1e-11
    assert_eq!(sylvester(&[p(100)], 1, &[p(100)], 1, &[c(-35)], &never), Err(Error::Underflow));
    // Frobenius norms: A = 2^100 I of order 2, ||A|| = sqrt 2 2^100
    let s = sylvester(&[p(100), 0.0, 0.0, p(100)], 2, &[p(100)], 1, &[c(-36), c(-36)], &never).unwrap();
    near("order 2", s.residual, 2.0 * p(-36) / (3.0 + 2f64.sqrt()), 1e-9);
    let s = lyap(&[p(100)], 1, &[c(-36)], &never).unwrap();
    near("lyap", s.residual, p(-37), 1e-9);
    // a x b - x + c = 0 with a b = 2^100: x = -2^-1040
    let s = stein(&[p(60)], 1, &[p(40)], 1, &[c(-36)], &never).unwrap();
    assert_eq!(s.x, [-tiny(-1040)]);
    near("stein", s.residual, p(-37), 1e-9);
    let s = dlyap(&[p(50)], 1, &[c(-36)], &never).unwrap();
    near("dlyap", s.residual, p(-37), 1e-9);
    // a b = -3: x = c / 4, size 3 + 1. c = 2^-1037 (1 + 2^-37), x = 2^-1039
    let s = stein(&[3.0], 1, &[-1.0], 1, &[tiny(-1037) + tiny(-1074)], &never).unwrap();
    assert_eq!(s.x, [tiny(-1039)]);
    near("stein, a b = -3", s.residual, p(-38), 1e-9);
}

/// The limits of SPEC.md, "Input and errors", from both sides.
#[test]
fn limits() {
    let p = |e: i32| 2f64.powi(e);
    // rcond >= 2^-49: a = 1, b = d - 1 has sep / size = d / (2 - d)
    for (f, ok) in [(1.0625, true), (0.9375, false)] {
        let d = p(-48) * f;
        let s = sylvester(&[1.0], 1, &[d - 1.0], 1, &[1.0], &never);
        if ok {
            let s = s.unwrap();
            near("rcond", s.rcond, d / 2.0, 1e-12);
            near("x", s.x[0], 1.0 / d, 1e-15);
        } else {
            assert_eq!(s, Err(Error::Singular));
        }
    }
    // Q and R are Hermitian up to 100 units of 2^-52
    for (f, ok) in [(100.0, true), (101.0, false)] {
        let w = [1.0, 0.0, f * p(-52), 1.0];
        let i = [1.0, 0.0, 0.0, 1.0];
        let a = [-1.0, 0.0, 0.0, -1.0];
        assert_eq!(care(&inp(2, 2, &a, &i, &w, &i), &never).is_ok(), ok);
        assert_eq!(dare(&inp(2, 2, &a, &i, &i, &w), &never).is_ok(), ok);
    }
    // R and E are singular below rcond = 2^-52: [1, 1 - d; 1 - d, 1] has d / (2 - d)
    for (e, singular) in [(-49, false), (-51, false), (-52, true)] {
        let w = [1.0, 1.0 - p(e), 1.0 - p(e), 1.0];
        let i = [1.0, 0.0, 0.0, 1.0];
        let a = [-1.0, 0.0, 0.0, -1.0];
        assert_eq!(care(&inp(2, 2, &a, &i, &i, &w), &never) == Err(Error::SingularCoefficient(Which::R)), singular);
        let mut q = inp(2, 2, &a, &i, &i, &i);
        q.e = Some(&w);
        assert_eq!(dare(&q, &never) == Err(Error::SingularCoefficient(Which::E)), singular);
    }
    // error_bound <= 1e-3: x = q / 2 = (k / 2) 2^-1074 loses half a unit, so the X returned is at least (k - 1) / 2 units and
    // the bound 1.0001 / (k - 1) (the factor is in SPEC.md)
    let run = |k: u64| care(&inp(1, 1, &[-1.0], &[0.0], &[f64::from_bits(k)], &[1.0]), &never);
    near("error_bound", run(1003).unwrap().error_bound, 1.0001 / 1002.0, 1e-9);
    assert_eq!(run(999), Err(Error::Underflow));
    assert_eq!(run(1000).unwrap().x, [f64::from_bits(500)]);
}

/// Numbers recorded from this crate itself (Dec 25, 2026), since they describe its own path and have no other source: the
/// Newton steps, and for an X that solves the equation exactly the bound of the rounding errors alone.
#[test]
fn recorded() {
    let i = [1.0, 0.0, 0.0, 1.0];
    let runs = [
        (dare(&inp(1, 1, &[2.0], &[1.0], &[0.0], &[1.0]), &never), 0, 3.5877e-28),
        (care(&inp(2, 2, &[-1.0, 0.0, 0.0, -1.0], &i, &[3.0, 0.0, 0.0, 3.0], &i), &never), 0, 2.35696e-29),
        (dare(&inp(2, 1, &[0.0, 0.0, 1e6, 0.0], &[0.0, 1.0], &i, &[1.0]), &never), 0, 1.50006e-29),
    ];
    for (s, steps, bound) in runs {
        let s = s.unwrap();
        assert_eq!((s.steps, s.residual), (steps, 0.0));
        near("error_bound", s.error_bound, bound, 1e-4);
    }
    // a loop with the eigenvalue -2^-48: kappa counts the error of the Schur form, theta in the code
    let s = care(&inp(2, 1, &[-1.0, 0.0, 1.0, -(2f64.powi(-48))], &[1.0, 0.0], &i, &[1.0]), &never).unwrap();
    near("kappa", s.kappa, 0.916, 0.1);
    // one step from Laub's start, and from the doubling algorithm's
    let q = [1e-4, 0.0, 0.0, 1e-4];
    assert_eq!(care(&inp(2, 1, &[-5000.0, -20000.0, 12000.0, 30000.0], &[-0.3, -0.2], &q, &[1.0]), &never).unwrap().steps, 1);
    assert_eq!(dare(&inp(2, 1, &[400.0, -450.0, 300.0, -250.0], &[1.0, -1.0], &i, &[1.0]), &never).unwrap().steps, 1);
}

/// Nearly singular equations: X is right to the last digits only after refinement (the error is about 2^-53 / rcond before).
#[test]
fn refinement() {
    let a = [1.0, 2.0, 3.0, 4.0];
    let [(b, x, rcond), (b2, y, rcond2)] = ILL;
    let s = sylvester(&a, 2, &[b], 1, &[1.0, 2.0], &never).unwrap();
    close("sylvester", &s.x, &x, 4e-16);
    near("rcond", s.rcond, rcond, 1e-3);
    let s = stein(&a, 2, &[b2], 1, &[1.0, 2.0], &never).unwrap();
    close("stein", &s.x, &y, 4e-16);
    near("rcond", s.rcond, rcond2, 1e-3);
}

/// An input that reaches no state (its column of B is 0) and whose weight is far from 1; then X is that of the other input alone:
/// -2 x - x^2 + 3 = 0, x = 1, and x / 4 - x - (x / 2)^2 / (1 + x) + 7 / 8 = 0, x = 1.
#[test]
fn an_input_without_effect() {
    for r in [1e-30, 1e290] {
        let s = care(&inp(1, 2, &[-1.0], &[1.0, 0.0], &[3.0], &[1.0, 0.0, 0.0, r]), &never).unwrap();
        assert_eq!((s.x[0], s.k[0], s.k[1]), (1.0, 1.0, 0.0));
        let s = dare(&inp(1, 2, &[0.5], &[1.0, 0.0], &[0.875], &[1.0, 0.0, 0.0, r]), &never).unwrap();
        assert_eq!((s.x[0], s.k[0], s.k[1]), (1.0, 0.25, 0.0));
    }
}

/// `rcond` of an equation balanced by diag(1, 2^20), with the solution (1, 0): a perturbation of 2^-53 in the second entry of
/// the balanced one is 2^20 times as large here. The balanced equation has rcond 0.36; the lowered number is recorded from this crate.
#[test]
fn rcond_sees_through_balancing() {
    let p = |e: i32| 2f64.powi(e);
    let s = sylvester(&[-1.0, p(20), p(-20), -3.0], 2, &[-1.0], 1, &[-2.0, p(20)], &never).unwrap();
    assert!((s.x[0] - 1.0).abs() < 1e-15 && s.x[1].abs() < 1e-9);
    near("rcond", s.rcond, 7.26374e-5, 1e-3);
}

/// S that makes Q - S R^-1 S^T negative: 2 x - (x + 3)^2 + 6 = 0 has x = -1 (gain 2, loop -1) and x = -3 (loop 1).
#[test]
fn a_large_s() {
    let mut p = inp(1, 1, &[1.0], &[1.0], &[6.0], &[1.0]);
    p.s = Some(&[3.0]);
    let s = care(&p, &never).unwrap();
    assert_eq!((s.x[0], s.k[0], s.closed_loop[0].re), (-1.0, 2.0, -1.0));
    // (from Laub's start, which is right but for rounding; Newton's method from a wrong one takes more steps)
    assert!(s.steps <= 1, "{}", s.steps);
}
