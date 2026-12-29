//! CARE and DARE, judged by the independent checker or by closed forms.
mod common;
use common::*;
use mateq::*;

fn inp<'a, T>(n: usize, m: usize, a: &'a [T], b: &'a [T], q: &'a [T], r: &'a [T]) -> RiccatiInput<'a, T> {
    RiccatiInput { n, m, a, b, q, r, e: None, s: None, balance: true }
}

fn random_cases<T: Num>(seed: u64) {
    let mut g = Rng(seed);
    for (n, m) in [(1, 1), (2, 1), (3, 2), (4, 4), (6, 9), (13, 3), (25, 4), (50, 10)] {
        let (a, b) = (random::<T>(&mut g, n, n), random::<T>(&mut g, n, m));
        let q = psd::<T>(&mut g, n, n);
        let r = plus(&psd::<T>(&mut g, m, m), &eye(m, 1.0));
        let e = plus(&random::<T>(&mut g, n, n), &eye(n, 3.0));
        let s: Vec<T> = random::<T>(&mut g, n, m).iter().map(|&x| x * T::of(0.01)).collect();
        let q = plus(&q, &eye(n, 0.1));
        for discrete in [false, true] {
            for balance in [false, true] {
                let mut p = inp(n, m, &a, &b, &q, &r);
                p.balance = balance;
                riccati(discrete, &p, 1e-12, 1e-9).unwrap();
                p.e = Some(&e);
                p.s = Some(&s);
                riccati(discrete, &p, 1e-12, 1e-9).unwrap();
            }
        }
    }
}
#[test]
fn random_real() {
    random_cases::<f64>(21);
}
#[test]
fn random_complex() {
    random_cases::<C64>(22);
}

#[test]
fn scalar_closed_forms() {
    // 2 a x - x^2 b^2 / r + q = 0
    for (a, b, q, r) in [(1.0, 1.0, 1.0, 1.0), (-3.0, 2.0, 5.0, 0.5), (1e-3, 1.0, 1e-8, 1.0), (1e6, 1.0, 1.0, 1.0), (0.0, 1.0, 1e-12, 1.0)] {
        let g: f64 = b * b / r;
        let root = (a * a + g * q as f64).sqrt();
        let x: f64 = if a > 0.0 { (a + root) / g } else { q / (root - a) };
        let s = care(&inp(1, 1, &[a], &[b], &[q], &[r]), &never).unwrap();
        assert!((s.x[0] - x).abs() <= 4e-16 * x, "{a} {b} {q} {r}: {} {x}", s.x[0]);
        assert!((s.closed_loop[0].re + root).abs() <= 1e-9 * root);
    }
    // x+ = 2 x + u with Q = 0, R = 1: X = 3, K = 3/2, closed loop 1/2
    let s = dare(&inp(1, 1, &[2.0], &[1.0], &[0.0], &[1.0]), &never).unwrap();
    assert_eq!((s.x[0], s.k[0]), (3.0, 1.5));
}

#[test]
fn singular_a_and_r_in_dare() {
    // DAREX 2.x style: A = 0 gives X = Q; R = 0 with invertible B gives X = Q (deadbeat)
    let q = [2.0, 1.0, 1.0, 2.0];
    let i = [1.0, 0.0, 0.0, 1.0];
    let s = riccati(true, &inp(2, 2, &[0.0; 4], &i, &q, &i), 1e-15, 1e-12).unwrap();
    assert_eq!(s.x, q);
    let s = riccati(true, &inp(2, 2, &[1.0, 3.0, 2.0, 4.0], &i, &q, &[0.0; 4]), 1e-15, 1e-12).unwrap();
    for (x, y) in s.x.iter().zip(q) {
        assert!((x - y).abs() < 1e-15);
    }
}

#[test]
fn refusals() {
    let i = [1.0, 0.0, 0.0, 1.0];
    // an unstable mode that no input reaches
    let (a, b) = ([1.0, 0.0, 0.0, 2.0], [1.0, 0.0]);
    assert_eq!(care(&inp(2, 1, &a, &b, &i, &[1.0]), &never), Err(Error::NoStabilizingSolution));
    assert_eq!(dare(&inp(2, 1, &[0.5, 0.0, 0.0, 2.0], &b, &i, &[1.0]), &never), Err(Error::NoStabilizingSolution));
    let boundary = |r: Result<Riccati<f64>, Error>| assert!(matches!(r, Err(Error::NoStabilizingSolution | Error::NotCertified { .. })), "{r:?}");
    // closed-loop eigenvalues on the axis or the circle: an integrator without cost
    boundary(care(&inp(1, 1, &[0.0], &[1.0], &[0.0], &[1.0]), &never));
    boundary(dare(&inp(1, 1, &[1.0], &[1.0], &[0.0], &[1.0]), &never));
    boundary(care(&inp(2, 1, &[0.0, -1.0, 1.0, 0.0], &[0.0, 1.0], &[0.0; 4], &[1.0]), &never));
    // no real solution: 2 a x + x^2 + 1 = 0 with |a| < 1 (R < 0)
    boundary(care(&inp(1, 1, &[-0.5], &[1.0], &[1.0], &[-1.0]), &never));
    // singular coefficients
    assert_eq!(care(&inp(1, 1, &[1.0], &[1.0], &[1.0], &[0.0]), &never), Err(Error::SingularCoefficient(Which::R)));
    let mut p = inp(2, 1, &a, &b, &i, &[1.0]);
    p.e = Some(&[1.0, 1.0, 1.0, 1.0]);
    assert_eq!(care(&p, &never), Err(Error::SingularCoefficient(Which::E)));
    assert_eq!(dare(&p, &never), Err(Error::SingularCoefficient(Which::E)));
}

#[test]
fn near_the_boundary() {
    // an unreachable mode at -d (1 - d): served while the certificate holds, refused then, never wrong
    let i = [1.0, 0.0, 0.0, 1.0];
    let (mut served, mut refused) = (0, 0);
    for k in 1..18 {
        let d = 10f64.powi(-k);
        for (discrete, a2) in [(false, -d), (true, 1.0 - d)] {
            match riccati(discrete, &inp(2, 1, &[0.5, 0.0, 0.0, a2], &[1.0, 0.0], &i, &[1.0]), 1e-13, 1e-9) {
                Ok(s) => {
                    served += 1;
                    let y = if discrete { 1.0 / (1.0 - a2 * a2) } else { 0.5 / d };
                    assert!((s.x[3] / y - 1.0).abs() < 1e-3 && s.x[3] > 0.0, "{discrete} {d}: {} {y}", s.x[3]);
                }
                Err(e) => {
                    refused += 1;
                    assert!(k > 6 && matches!(e, Error::NoStabilizingSolution | Error::NotCertified { .. } | Error::Inaccurate { .. }), "{discrete} {d} {e}");
                }
            }
        }
    }
    assert!(served > 12 && refused > 0, "{served} {refused}");
}

#[test]
fn input_checks() {
    let i = [1.0, 0.0, 0.0, 1.0];
    let b = [1.0, 1.0];
    let bad = [1.0, 0.5, 0.0, 1.0];
    assert_eq!(care(&inp(2, 1, &i, &b, &bad, &[1.0]), &never), Err(Error::NotHermitian(Which::Q)));
    assert_eq!(dare(&inp(2, 2, &i, &i, &i, &bad), &never), Err(Error::NotHermitian(Which::R)));
    let c = |re, im| C64 { re, im };
    let o = [c(1.0, 0.0)];
    assert_eq!(zcare(&inp(1, 1, &o, &o, &[c(1.0, 1.0)], &o), &never), Err(Error::NotHermitian(Which::Q)));
    for v in [f64::NAN, f64::INFINITY] {
        let x = [1.0, 0.0, 0.0, v];
        assert_eq!(care(&inp(2, 1, &x, &b, &i, &[1.0]), &never), Err(Error::NonFinite));
        assert_eq!(dare(&inp(2, 1, &i, &b, &x, &[1.0]), &never), Err(Error::NonFinite));
        assert_eq!(dare(&inp(2, 1, &i, &b, &i, &[v]), &never), Err(Error::NonFinite));
        let s = [0.0, v];
        let mut p = inp(2, 1, &i, &b, &i, &[1.0]);
        p.s = Some(&s);
        assert_eq!(care(&p, &never), Err(Error::NonFinite));
    }
    assert_eq!(care(&inp(3, 1, &i, &b, &i, &[1.0]), &never), Err(Error::BadLength));
    assert_eq!(care(&inp(usize::MAX, 1, &i, &b, &i, &[1.0]), &never), Err(Error::TooLarge));
    assert_eq!(dare(&inp(2, 2049, &i, &b, &i, &[1.0]), &never), Err(Error::BadLength));
}

#[test]
fn longer_slices_give_the_same_answer() {
    let mut g = Rng(31);
    let long = |v: &[f64]| [v, &[f64::NAN, 1e300, 7.0]].concat();
    let (n, m) = (4, 2);
    let (a, b, q, r) = (random::<f64>(&mut g, n, n), random::<f64>(&mut g, n, m), psd::<f64>(&mut g, n, n), eye::<f64>(m, 2.0));
    let (e, s) = (plus(&random::<f64>(&mut g, n, n), &eye(n, 3.0)), vec![0.01; n * m]);
    let (la, lb, lq, lr, le, ls) = (long(&a), long(&b), long(&q), long(&r), long(&e), long(&s));
    for discrete in [false, true] {
        let mut p = inp(n, m, &a, &b, &q, &r);
        let mut l = inp(n, m, &la, &lb, &lq, &lr);
        (p.e, p.s, l.e, l.s) = (Some(&e[..]), Some(&s[..]), Some(&le[..]), Some(&ls[..]));
        let x = f64::ric(discrete, &p, &never).unwrap();
        assert_eq!(f64::ric(discrete, &l, &never), Ok(x));
    }
}

#[test]
fn empty_and_no_inputs() {
    let e: [f64; 0] = [];
    assert!(care(&inp(0, 0, &e, &e, &e, &e), &never).unwrap().x.is_empty());
    assert!(dare(&inp(0, 1, &e, &e, &e, &[1.0]), &never).unwrap().x.is_empty());
    // m = 0: a Lyapunov equation
    let s = care(&inp(1, 0, &[-1.0], &e, &[2.0], &e), &never).unwrap();
    assert_eq!(s.x, [1.0]);
    let s = dare(&inp(1, 0, &[0.5], &e, &[3.0], &e), &never).unwrap();
    assert_eq!(s.x, [4.0]);
    assert_eq!(care(&inp(1, 0, &[1.0], &e, &[2.0], &e), &never), Err(Error::NoStabilizingSolution));
}

#[test]
fn zero_cost() {
    // Q = 0 and A stable: X = 0
    let s = care(&inp(2, 1, &[-1.0, 0.0, 5.0, -2.0], &[1.0, 1.0], &[0.0; 4], &[1.0]), &never).unwrap();
    assert_eq!(s.x, [0.0; 4]);
    assert_eq!(s.error_bound, 0.0);
    // Q = 0 and A unstable: X mirrors the unstable eigenvalue
    let s = care(&inp(1, 1, &[1.0], &[1.0], &[0.0], &[1.0]), &never).unwrap();
    assert_eq!(s.x, [2.0]);
}

#[test]
fn indefinite_r() {
    // A = -2, B = (1, 1), R = diag(1, -4): -4 x - (3/4) x^2 + 1 = 0
    let s = riccati(false, &inp(1, 2, &[-2.0], &[1.0, 1.0], &[1.0], &[1.0, 0.0, 0.0, -4.0]), 1e-14, 1e-12).unwrap();
    let x = (-4.0 + 19f64.sqrt()) / 1.5;
    assert!((s.x[0] - x).abs() < 1e-15);
}

#[test]
fn extreme_scaling_of_the_cost() {
    // Q and R times 2^e: X times 2^e
    let (a, b, q) = ([0.0, 0.0, 1.0, 0.0], [0.0, 1.0], [1.0, 0.0, 0.0, 1.0]);
    for discrete in [false, true] {
        let s0 = riccati(discrete, &inp(2, 1, &a, &b, &q, &[1.0]), 1e-14, 1e-12).unwrap();
        for e in [-400, -60, 60, 400] {
            let f = 2f64.powi(e);
            let qf: Vec<f64> = q.iter().map(|x| x * f).collect();
            let s = f64::ric(discrete, &inp(2, 1, &a, &b, &qf, &[f]), &never).unwrap();
            for (x, y) in s.x.iter().zip(&s0.x) {
                assert!((x / f - y).abs() <= 1e-15, "{discrete} {e} {x} {y}");
            }
        }
    }
    // extreme data may be refused, not mishandled
    for v in [1e300, f64::MAX, 5e-324, 1e-300] {
        for discrete in [false, true] {
            for (a, b, q, r) in [(v, 1.0, 1.0, 1.0), (1.0, v, 1.0, 1.0), (1.0, 1.0, v, 1.0), (1.0, 1.0, 1.0, v), (v, v, v, v)] {
                if let Ok(s) = f64::ric(discrete, &inp(1, 1, &[a], &[b], &[q], &[r]), &never) {
                    assert!(s.x[0].is_finite() && s.kappa < 1.0);
                }
            }
        }
    }
}

#[test]
fn cancelling() {
    let mut g = Rng(9);
    let n = 40;
    let (a, b, q) = (random::<f64>(&mut g, n, n), random::<f64>(&mut g, n, 5), psd::<f64>(&mut g, n, n));
    let r = eye::<f64>(5, 1.0);
    for discrete in [false, true] {
        for after in [0usize, 3, 20, 100, 400] {
            let count = std::cell::Cell::new(0usize);
            let stop = || {
                count.set(count.get() + 1);
                count.get() > after
            };
            let r = f64::ric(discrete, &inp(n, 5, &a, &b, &q, &r), &stop);
            assert!(r == Err(Error::Cancelled) || count.get() <= after, "{discrete} {after}");
        }
    }
}

#[test]
fn the_error_of_the_gain() {
    // a gain that is 0: the second state is not reached and not coupled
    let s = care(&inp(2, 1, &[-1.0, 0.0, 0.0, -2.0], &[1.0, 0.0], &[0.0, 0.0, 0.0, 1.0], &[1.0]), &never).unwrap();
    assert_eq!((s.x[3], s.k[0], s.k[1]), (0.25, 0.0, 0.0));
    assert!(s.gain_error < 1e-15);
    // the closed form K = a x b^T / (r + x |b|^2)
    let mut g = Rng(29);
    let mut largest = 0.0f64;
    for _ in 0..2000 {
        let (a, b, q, r) = (2.0 * g.sym(), [g.sym(), g.sym()], 10f64.powf(8.0 * g.unit()), g.unit() + 0.01);
        let s = dare(&inp(1, 2, &[a], &b, &[q], &[r, 0.0, 0.0, r]), &never).unwrap();
        let c = a / (r / s.x[0] + b[0] * b[0] + b[1] * b[1]);
        let e = (s.k[0] - c * b[0]).hypot(s.k[1] - c * b[1]);
        let k = c.abs() * b[0].hypot(b[1]);
        assert!(e <= s.gain_error + 1e-15 * k && s.gain_error <= 1e-3 * k, "{a} {b:?} {q} {r}: {e:e} {:e}", s.gain_error);
        largest = largest.max(e / k);
    }
    assert!(largest < 1e-6, "{largest:e}");
}

#[test]
fn an_ill_conditioned_e() {
    // E = [1 1; 1 1+d], n = m = 2, B = E, A = -E, Q = 3 E^T E, R = I: X = I solves -2 X - X^2 + 3 I = 0
    for k in [4, 10, 20, 24] {
        let d = 2f64.powi(-k);
        let e = [1.0, 1.0, 1.0, 1.0 + d];
        let a = e.map(|x| -x);
        let q = [6.0, 3.0 * (2.0 + d), 3.0 * (2.0 + d), 3.0 * (1.0 + (1.0 + d) * (1.0 + d))];
        // (B = I gives X = I in the form A^T X E + E^T X A - E^T X X E + Q)
        let i = [1.0, 0.0, 0.0, 1.0];
        let mut p = inp(2, 2, &a, &i, &q, &i);
        p.e = Some(&e);
        let s = riccati(false, &p, 1e-12, 1e-9).unwrap();
        for (x, y) in s.x.iter().zip(i) {
            assert!((x - y).abs() <= 1.01 * s.error_bound + 1e-15, "{k}: {:?} {:e}", s.x, s.error_bound);
        }
    }
}
