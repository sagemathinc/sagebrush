//! The findings of the fifth reviews. Expected numbers: the table of the check review (exact rationals, computed again by
//! check/reference.py in 40 digits); the others are the values of tests/fixed.rs times a power of ten.
mod common;
use common::*;
use nu_opt_large_unconstrained::*;

const MAX: f64 = f64::MAX;
const LOW: f64 = f64::NEG_INFINITY;

/// f, g and H of one variable.
struct One(fn(f64) -> (f64, f64, f64));
impl Problem for One {
    fn dim(&self) -> usize {
        1
    }
    fn value(&mut self, x: &[f64]) -> f64 {
        (self.0)(x[0]).0
    }
    fn gradient(&mut self, x: &[f64], g: &mut [f64]) {
        g[0] = (self.0)(x[0]).1;
    }
    fn hessian(&mut self, x: &[f64]) -> Option<Hessian> {
        Some(Hessian::Dense(vec![(self.0)(x[0]).2]))
    }
}

fn close(a: f64, b: f64, tol: f64) {
    assert!(a == b || (a - b).abs() <= tol * b.abs(), "{a:e} {b:e}");
}

/// g'p and p'Bp/2 beyond doubles, their sum not, or not a NaN; a point that rounds to just above the largest radius.
#[test]
fn dogleg_near_the_largest_double() {
    use SubKind::*;
    let table: [(&[f64], &[f64], f64, &[f64], f64, SubKind); 5] = [
        (&[1.0], &[1.5e154], 1e200, &[-1.5e154], -1.125e308, Interior),
        (&[1.0, 0.0, 0.0, 1.0], &[1e154, 1e154], 1e200, &[-1e154, -1e154], -1e308, Interior),
        (&[1.0], &[1e155], 1e200, &[-1e155], LOW, Interior),
        (&[1e-300], &[1e10], 1e308, &[-1e308], LOW, Boundary),
        (&[6.974507874022475e-161], &[-1.051149275505947e306], MAX, &[MAX], LOW, Boundary),
    ];
    for (b, g, rad, p, value, kind) in table {
        let dog = trs_dogleg(b, g, rad).unwrap().unwrap();
        let exact = trs_exact(b, g, rad, &SubOptions::default()).unwrap();
        for s in [&dog, &exact] {
            s.p.iter().zip(p).for_each(|(a, b)| close(*a, *b, 1e-15));
            close(s.value, value, 1e-15);
            assert_eq!(s.kind, kind);
        }
    }
    // the three parts of the path with n = 3: p in units of l, the value in units of l^2, g'p beyond doubles in each
    let a = [4.0, 1.0, 0.0, 1.0, 3.0, 1.0, 0.0, 1.0, 2.0];
    for (l, d, p, value, kind) in [
        (1e154, 0.6, [-0.54272042023997452, 0.18090680674665817, -0.18090680674665817], -1.4499748742132399, Boundary),
        (8e153, 1.4, [-1.0, 0.69282032302755092, -0.69282032302755092], -2.3584609690826528, Boundary),
        (8e153, 5.0, [-1.0, 1.0, -1.0], -2.5, Interior),
    ] {
        let s = trs_dogleg(&a, &[3.0 * l, -l, l], d * l).unwrap().unwrap();
        s.p.iter().zip(p).for_each(|(a, b)| close(*a, b * l, 1e-14));
        close(s.value, value * l * l, 1e-14);
        assert_eq!(s.kind, kind);
    }
}

/// The largest radius: no point of a ball method is infinite, and none of the values is a NaN.
#[test]
fn largest_radius() {
    let mut rng = 1u64;
    let mut u = || {
        rng = rng.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (rng >> 11) as f64 / 9007199254740992.0 + 0.5
    };
    for rep in 0..2000 {
        let n = 1 + rep % 2;
        let b: Vec<f64> = if n == 1 { vec![1e-160 * u()] } else { vec![1e-160 * u(), 0.0, 0.0, 1e-160 * u()] };
        let g: Vec<f64> = (0..n).map(|i| if i == 0 { 1e306 * u() } else { 1e290 * u() }).collect();
        let mut op = |v: &[f64], o: &mut [f64]| {
            (0..n).for_each(|i| o[i] = b[i * n + i] * v[i]);
            true
        };
        for s in [
            trs_dogleg(&b, &g, MAX).unwrap().unwrap(),
            trs_steihaug(&mut op, &g, MAX, 1e-9, 9, None).unwrap(),
            trs_exact(&b, &g, MAX, &SubOptions::default()).unwrap(),
            trs_lanczos(&mut op, &g, MAX, &LanczosOptions::default()).unwrap(),
        ] {
            assert_eq!((s.kind, s.value), (SubKind::Boundary, LOW), "{b:?} {g:?}");
            assert!(s.p[0] >= -MAX && s.p[0] <= -MAX * (1.0 - 1e-15), "{b:?} {g:?} {:?}", s.p);
        }
    }
}

/// A step far shorter than the radius keeps its digits (it was held in units of the radius, where it underflowed).
#[test]
fn steihaug_in_a_huge_ball() {
    for (g, rad) in [(1.0, MAX), (1e-14, MAX), (1e-100, MAX), (1e-30, 1e300), (1e-150, 1e150)] {
        // by hand: B = diag(2, 8), g along the first axis: p = -g/2, value -g^2/4; with n = 2 steps p = (-g/2, -g/8), -5 g^2/16
        for (h, p1, v, work) in [(0.0, 0.0, -0.25, 1), (g, -0.125, -0.3125, 2)] {
            let mut op = |v: &[f64], o: &mut [f64]| {
                (o[0], o[1]) = (2.0 * v[0], 8.0 * v[1]);
                true
            };
            let s = trs_steihaug(&mut op, &[g, h], rad, 1e-12, 9, None).unwrap();
            assert_eq!((s.kind, s.work), (SubKind::Interior, work));
            close(s.p[0], -0.5 * g, 1e-14);
            close(s.p[1], p1 * g, 1e-14);
            close(s.value, v * g * g, 1e-14);
        }
    }
}

/// The sentences of SPEC.md that the reviews corrected: f = -inf at the start, a mu beyond doubles, the count `h`.
#[test]
fn corrected_sentences() {
    for m in ALL {
        let mut p = One(|_| (LOW, 1.0, 1.0));
        let r = minimize(&mut p, &[1.0], None, &Options { method: m, ..Options::default() }, Hooks::default()).unwrap();
        assert_eq!((r.status, r.f, r.iterations), (Status::Unbounded, LOW, 0));
    }
    let s = trs_exact(&[5.569471067957e-311], &[9.200924572351468e307], 1e-160, &SubOptions::default());
    assert_eq!(s, Err(Error::OutOfRange));
    for (m, second_check, h) in [
        (Method::Lbfgs, SecondCheck::Auto, 1),
        (Method::Lbfgs, SecondCheck::Never, 0),
        (Method::TrustExact, SecondCheck::Auto, 2),
        (Method::TrustExact, SecondCheck::Never, 1),
    ] {
        // f = x^2/2 from 1: one Newton step
        let mut p = One(|x| (0.5 * x * x, x, 1.0));
        let r = minimize(&mut p, &[1.0], None, &Options { method: m, second_check, ..Options::default() }, Hooks::default()).unwrap();
        assert_eq!((r.status, r.iterations, r.counts.h), (Status::GradientSmall, 1, h), "{m:?}");
    }
}
