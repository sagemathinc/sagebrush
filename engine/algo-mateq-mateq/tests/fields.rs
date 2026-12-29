//! What the other files leave open: what stands for no matrix, empty results field by field, the texts of the errors, and
//! refusals and options that no other test would miss. Every expected value is exact, by hand, or says where it comes from.
#![allow(clippy::excessive_precision)]
mod common;
use common::*;
use mateq::*;

fn inp<'a>(n: usize, m: usize, a: &'a [f64], b: &'a [f64], q: &'a [f64], r: &'a [f64]) -> RiccatiInput<'a, f64> {
    RiccatiInput { n, m, a, b, q, r, e: None, s: None, balance: true }
}

/// SPEC.md, "Input and errors": there is no largest order of ours. A matrix whose entries can't be counted is `TooLarge`; any
/// other is asked for its slice, before anything is allocated.
#[test]
fn no_largest_order() {
    const HALF: usize = 1 << (usize::BITS / 2);
    let (e, z): ([f64; 0], [C64; 0]) = ([], []);
    for (n, why) in [(4097, Error::BadLength), (HALF - 1, Error::BadLength), (HALF, Error::TooLarge)] {
        for eq in ["sylvester", "stein", "lyap", "dlyap"] {
            assert_eq!(f64::call(eq, &e, n, &e, n, &e, &never), Err(why));
            assert_eq!(C64::call(eq, &z, n, &z, n, &z, &never), Err(why));
        }
    }
    for (n, m, why) in [(2049, 2049, Error::BadLength), (HALF, 1, Error::TooLarge), (1, HALF, Error::TooLarge)] {
        for discrete in [false, true] {
            assert_eq!(f64::ric(discrete, &inp(n, m, &e, &e, &e, &e), &never), Err(why));
            let p = RiccatiInput { n, m, a: &z[..], b: &z, q: &z, r: &z, e: None, s: None, balance: false };
            assert_eq!(C64::ric(discrete, &p, &never), Err(why));
        }
    }
}

#[test]
fn empty_results() {
    let e: [f64; 0] = [];
    for s in [lyap(&e, 0, &e, &never), dlyap(&e, 0, &e, &never), sylvester(&e, 0, &[1.0], 1, &e, &never), stein(&[1.0], 1, &e, 0, &e, &never)] {
        assert_eq!(s, Ok(Linear { x: vec![], residual: 0.0, rcond: f64::INFINITY }));
    }
    for discrete in [false, true] {
        let s = f64::ric(discrete, &inp(0, 1, &e, &e, &e, &[1.0]), &never);
        assert_eq!(s, Ok(Riccati { x: vec![], k: vec![], closed_loop: vec![], residual: 0.0, error_bound: 0.0, gain_error: 0.0, kappa: 0.0, steps: 0 }));
        // (E = 0 of order 0 is not singular)
        let mut p = inp(0, 1, &e, &e, &e, &[1.0]);
        p.e = Some(&e);
        assert!(f64::ric(discrete, &p, &never).is_ok());
    }
}

/// A remark of the last check review: E = 0 was refused as `Overflow`.
#[test]
fn a_zero_e_is_named() {
    let (i, o, z) = ([1.0, 0.0, 0.0, 1.0], [0.0; 4], [C64::default(); 4]);
    let c = i.map(|x| C64 { re: x, im: 0.0 });
    for n in [1, 2] {
        for balance in [false, true] {
            for discrete in [false, true] {
                let p = RiccatiInput { e: Some(&o), balance, ..inp(n, n, &i, &i, &i, &i) };
                assert_eq!(f64::ric(discrete, &p, &never), Err(Error::SingularCoefficient(Which::E)));
                let p = RiccatiInput { n, m: n, a: &c, b: &c, q: &c, r: &c, e: Some(&z), s: None, balance };
                assert_eq!(C64::ric(discrete, &p, &never), Err(Error::SingularCoefficient(Which::E)));
            }
        }
    }
}

#[test]
fn the_texts_of_the_errors() {
    for (e, text) in [
        (Error::TooLarge, "matrix order too large"),
        (Error::BadLength, "a buffer is shorter than its matrix"),
        (Error::NonFinite, "array must not contain infs or NaNs"),
        (Error::NotHermitian(Which::Q), "matrix Q should be symmetric/hermitian"),
        (Error::SingularCoefficient(Which::R), "matrix R is numerically singular"),
        (Error::SingularCoefficient(Which::E), "matrix E is numerically singular"),
        (Error::Singular, "the equation has no unique solution (to working precision)"),
        (Error::NoConvergence, "the Schur form did not converge"),
        (Error::Cancelled, "cancelled"),
        (Error::Overflow, "a result overflows the floating-point range"),
        (Error::Underflow, "a result underflows the floating-point range"),
        (Error::Inaccurate { residual: 0.25 }, "the computed solution is too inaccurate (2.5e-1)"),
        (Error::NoStabilizingSolution, "failed to find a finite stabilizing solution"),
        (Error::NotCertified { kappa: 2.0 }, "an approximate solution was found but could not be certified (kappa 2e0)"),
    ] {
        assert_eq!(e.to_string(), text);
    }
}

/// b = 0 leaves -x + c = 0 of A X b - X + C = 0, so X = C whatever A is. The balanced equation leaves about 1e-5 in place of the 0; its
/// residual 4e-9 is not good enough to skip the equation as given.
#[test]
fn a_poor_balanced_answer_is_compared() {
    for (a, c) in [([-20.0, 1e9, 4e-8, -5.0], [2000.0, 0.0]), ([4.0, -4e9, -5e-6, 0.2], [-0.7, 0.0])] {
        let s = stein(&a, 2, &[0.0], 1, &c, &never).unwrap();
        assert!((s.x[0] / c[0] - 1.0).abs() < 1e-15 && s.x[1].abs() < 1e-18 * c[0].abs(), "{s:?}");
        assert!(s.residual < 1e-15 && s.rcond > 0.9, "{s:?}");
    }
}

/// d I + N with ones above the diagonal, d = 1e-12, order n: the solution grows to d^-n, at least 1e540, so the right-hand side is scaled
/// down on the way. rcond is far below 2^-49: `Singular`, and no other refusal.
#[test]
fn growth_beyond_the_range() {
    for n in [45, 60, 80] {
        let a = |d: f64| (0..n * n).map(|p| if p % n == p / n { d } else if p % n + 1 == p / n { 1.0 } else { 0.0 }).collect::<Vec<f64>>();
        let c = vec![1.0; n];
        assert_eq!(sylvester(&a(1e-12), n, &[0.0], 1, &c, &never), Err(Error::Singular));
        assert_eq!(stein(&a(1.0 + 1e-12), n, &[1.0], 1, &c, &never), Err(Error::Singular));
    }
}

/// Q = 0, S = 0 and a stable A: X = 0, K = 0, without an error and without a step, also where R is so nearly singular that the start is not 0.
#[test]
fn zero_is_found_at_once() {
    for k in [13, 14, 15] {
        let o = 1.0 - 10f64.powi(-k);
        for b in [[1.0, 0.0, 0.0, 1.0], [1.0, 2.0, 0.5, 1.0]] {
            for balance in [false, true] {
                let s = dare(&RiccatiInput { balance, ..inp(2, 2, &[0.5, 0.0, 0.1, 0.5], &b, &[0.0; 4], &[1.0, o, o, 1.0]) }, &never).unwrap();
                assert_eq!((&s.x[..], &s.k[..]), (&[0.0; 4][..], &[0.0; 4][..]));
                assert_eq!((s.residual, s.error_bound, s.gain_error, s.kappa, s.steps), (0.0, 0.0, 0.0, 0.0, 0));
                assert!(s.closed_loop.iter().all(|z| (z.re - 0.5).abs() < 1e-7 && z.im.abs() < 1e-7), "{:?}", s.closed_loop);
            }
        }
    }
}

/// K of a few units u = 2^-1074 of the smallest number: its error of up to 256 units is no reason to refuse (SPEC.md, "The gain"). By hand, for
/// the DARE with a = 2^p, b = q = r = 1: x = 1, k = a x / (1 + x) = 2^(p-1); for the CARE with a = -1, b = u, q = r = 1: x = 1/2, k = u / 2.
#[test]
fn a_gain_of_a_few_units() {
    let u = f64::from_bits(1);
    let mut got = vec![(care(&RiccatiInput { balance: false, ..inp(1, 1, &[-1.0], &[u], &[1.0], &[1.0]) }, &never), 0.5, 0.5)];
    for p in [0, 1, 4, 8] {
        let a = [f64::from_bits(1 << p)];
        for balance in [false, true] {
            got.push((dare(&RiccatiInput { balance, ..inp(1, 1, &a, &[1.0], &[1.0], &[1.0]) }, &never), 1.0, 2f64.powi(p - 1)));
        }
    }
    for (s, x, k) in got {
        let s = s.unwrap();
        assert_eq!(s.x[0], x);
        let (got, e) = (s.k[0].to_bits() as f64, s.gain_error.to_bits() as f64); // (in units)
        assert!((got - k).abs() <= 0.5 && (1.0..=257.0).contains(&e), "{k}: {s:?}");
    }
}

struct NearlySingular {
    name: &'static str,
    discrete: bool,
    k: i32,
    b: [f64; 4],
    q: f64,
    balance: bool,
    x: [f64; 3],
    gain: [f64; 4],
    /// `error_bound`, `gain_error`, `kappa`, and the tolerance of the three
    bounds: [f64; 4],
    steps: usize,
}
/// E = [1, o; o, 1], o = 1 - 10^-k, A = h E but for a factor 1.1 at (1, 2), h = -1 (CARE) or 1/2 (DARE), Q = q I, R = I. X (x11 x12 x22) and K
/// are from check/fields_values.py (mpmath, 150 digits). `bounds` and `steps` are recorded from this crate (Dec 26, 2026), since they count its own rounding
/// errors: the errors of E^-1 and R^^-1, what is of second order, and the steps of more than one attempt are visible in them.
const NEARLY_SINGULAR: [NearlySingular; 4] = [
    NearlySingular {
        name: "care 6", discrete: false, k: 6, b: [1.0, 0.0, 0.0, 1.0], q: 1e-14, balance: true,
        x: [49998.87499967479065, -49998.924998599790582, 49998.974997574789495],
        gain: [1.0500010499983684089e-13, -1.0000020500005235635e-13, -0.099997800001045084316, 0.099997899998950085937],
        bounds: [8.125e-13, 2.174e-7, 0.8230, 0.1], steps: 1,
    },
    NearlySingular {
        name: "care 9", discrete: false, k: 9, b: [1.0, 0.0, 0.0, 1.0], q: 0.0, balance: false,
        x: [50000000.289096708596, -50000000.339096707521, 50000000.389096706496],
        gain: [0.0, 0.0, -0.099999997800000252008, 0.09999999790000024708],
        bounds: [4.845e-17, 1.370e-8, 1.938e-8, 0.02], steps: 1,
    },
    NearlySingular {
        name: "care 12", discrete: false, k: 12, b: [1.0, 0.0, 1.0, 0.0], q: 0.0, balance: false,
        x: [50001106109.400169313, -50001106109.450169313, 50001106109.500169313],
        gain: [0.0, 0.0, -0.099999999997900101967, -0.099999999997900101967],
        bounds: [3.902e-15, 1.091e-3, 3.104e-4, 0.02], steps: 2,
    },
    NearlySingular {
        name: "dare 9", discrete: true, k: 9, b: [1.0, 0.0, 1.0, 0.0], q: 1e-14, balance: false,
        x: [312500004243708.35898, -312500004556208.3547, 312500004868708.35072],
        gain: [3.9999999808082557564e-21, 3.9999999808082557564e-21, 0.024999999475000021786, 0.024999999475000021786],
        bounds: [5.383e-11, 1.415e-10, 1.435e-9, 0.002], steps: 3,
    },
];
#[test]
fn a_nearly_singular_e() {
    for t in NEARLY_SINGULAR {
        let (name, o, h) = (t.name, 1.0 - 10f64.powi(-t.k), if t.discrete { 0.5 } else { -1.0 });
        let (e, a, q, r) = ([1.0, o, o, 1.0], [h, h * o, h * o * 1.1, h], [t.q, 0.0, 0.0, t.q], [1.0, 0.0, 0.0, 1.0]);
        let s = f64::ric(t.discrete, &RiccatiInput { e: Some(&e), balance: t.balance, ..inp(2, 2, &a, &t.b, &q, &r) }, &never).unwrap();
        for (got, want) in s.x.iter().zip([t.x[0], t.x[1], t.x[1], t.x[2]]) {
            assert!((got / want - 1.0).abs() < 1e-15, "{name}: {:?}", s.x);
        }
        let off = s.k.iter().zip(&t.gain).map(|(u, v)| (u - v).powi(2)).sum::<f64>().sqrt();
        assert!(off <= s.gain_error, "{name}: {off:e} {:e}", s.gain_error);
        let [bound, gain_error, kappa, tol] = t.bounds;
        for (field, got, want) in [("error_bound", s.error_bound, bound), ("gain_error", s.gain_error, gain_error), ("kappa", s.kappa, kappa)] {
            assert!((got / want - 1.0).abs() < tol, "{name}: {field} {got:e}, not {want:e}");
        }
        assert_eq!(s.steps, t.steps, "{name}");
    }
}
