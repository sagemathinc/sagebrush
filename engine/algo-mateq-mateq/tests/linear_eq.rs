//! The linear equations, judged by the independent checker or by closed forms.
mod common;
use common::*;
use mateq::*;
const ALL: [&str; 4] = ["sylvester", "stein", "lyap", "dlyap"];

fn sizes<T: Num>(seed: u64) {
    let mut g = Rng(seed);
    for (m, n) in [(1, 1), (1, 5), (5, 1), (2, 3), (4, 4), (7, 25), (24, 25), (49, 48), (90, 33)] {
        let (a, b, c) = (random::<T>(&mut g, m, m), random::<T>(&mut g, n, n), random::<T>(&mut g, m, n));
        for eq in ["sylvester", "stein"] {
            linear(eq, &a, m, &b, n, &c, 1e-14).unwrap();
        }
        let q = psd::<T>(&mut g, m, m);
        for eq in ["lyap", "dlyap"] {
            linear(eq, &a, m, &[], m, &q, 1e-14).unwrap();
            linear(eq, &a, m, &[], m, &random::<T>(&mut g, m, m), 1e-14).unwrap();
        }
    }
}
#[test]
fn random_real() {
    sizes::<f64>(11);
}
#[test]
fn random_complex() {
    sizes::<C64>(12);
}
#[test]
fn order_300() {
    let mut g = Rng(5);
    let n = 300;
    let (a, b, c) = (random::<f64>(&mut g, n, n), random::<f64>(&mut g, n, n), random::<f64>(&mut g, n, n));
    linear("sylvester", &a, n, &b, n, &c, 1e-14).unwrap();
    linear("dlyap", &a, n, &[], n, &c, 1e-14).unwrap();
}

#[test]
fn many_small() {
    let mut g = Rng(77);
    for _ in 0..3000 {
        let (m, n) = (1 + g.below(6), 1 + g.below(6));
        // small integers: many exact ties, defective and singular cases
        let int = |g: &mut Rng, k: usize| (0..k).map(|_| (3.0 * g.sym()).round()).collect::<Vec<f64>>();
        let (a, b, c) = (int(&mut g, m * m), int(&mut g, n * n), int(&mut g, m * n));
        let q = int(&mut g, m * m);
        for eq in ALL {
            let (b, n, c) = if eq.ends_with("lyap") { (&a, m, &q) } else { (&b, n, &c) };
            if let Err(e) = linear(eq, &a, m, b, n, c, 1e-13) {
                assert_eq!(e, Error::Singular);
            }
        }
    }
}

#[test]
fn exact_small_answers() {
    // a x + x b = c and a x b - x + c = 0 with scalars
    assert_eq!(sylvester(&[2.0], 1, &[3.0], 1, &[10.0], &never).unwrap().x, [2.0]);
    assert_eq!(stein(&[2.0], 1, &[3.0], 1, &[10.0], &never).unwrap().x, [-2.0]);
    let i = C64 { re: 0.0, im: 1.0 };
    let one = C64 { re: 1.0, im: 0.0 };
    // A = 1 + i: A X + X A^H = 2 X
    assert_eq!(zlyap(&[one + i], 1, &[one], &never).unwrap().x, [C64 { re: 0.5, im: 0.0 }]);
    // the zero right-hand side
    assert_eq!(lyap(&[1.0, 0.0, 5.0, 2.0], 2, &[0.0; 4], &never).unwrap().x, [0.0; 4]);
}

#[test]
fn shared_eigenvalues_are_refused() {
    // A and -B share 1
    assert_eq!(sylvester(&[1.0, 0.0, 1.0, 2.0], 2, &[-1.0], 1, &[1.0, 1.0], &never), Err(Error::Singular));
    assert_eq!(lyap(&[0.0], 1, &[1.0], &never), Err(Error::Singular));
    assert_eq!(lyap(&[1.0, 0.0, 0.0, -1.0], 2, &[1.0, 0.0, 0.0, 1.0], &never), Err(Error::Singular));
    assert_eq!(dlyap(&[1.0], 1, &[1.0], &never), Err(Error::Singular));
    assert_eq!(dlyap(&[2.0, 0.0, 0.0, 0.5], 2, &[1.0, 0.0, 0.0, 1.0], &never), Err(Error::Singular));
    assert_eq!(stein(&[2.0], 1, &[0.5], 1, &[1.0], &never), Err(Error::Singular));
    // a rotation: eigenvalues i and -i
    assert_eq!(lyap(&[0.0, -1.0, 1.0, 0.0], 2, &[1.0, 0.0, 0.0, 1.0], &never), Err(Error::Singular));
    // both equations with A = 0
    assert_eq!(sylvester(&[0.0; 4], 2, &[0.0; 4], 2, &[1.0; 4], &never), Err(Error::Singular));
}

#[test]
fn eigenvalue_minus_one_is_no_obstacle_for_dlyap() {
    // (the bilinear transformation inverts A + I)
    let s = dlyap(&[-1.0, 0.0, 0.0, 0.5], 2, &[0.0, 1.0, 1.0, 1.0], &never);
    assert_eq!(s, Err(Error::Singular)); // (-1)(-1) = 1: singular whatever the method
    // with A = diag(-1, 1/2) and B = diag(1/2, 1/4) the Stein equation is regular
    let x = stein(&[-1.0, 0.0, 0.0, 0.5], 2, &[0.5, 0.0, 0.0, 0.25], 2, &[1.5, 0.0, 0.0, 0.875], &never).unwrap().x;
    for (x, y) in x.iter().zip([1.0, 0.0, 0.0, 1.0]) {
        assert!((x - y).abs() < 1e-15);
    }
}

#[test]
fn rcond_is_small_for_a_small_separation() {
    for d in [1e-3, 1e-8, 1e-13] {
        let s = linear("sylvester", &[1.0, 0.0, 3.0, 2.0], 2, &[-1.0 - d], 1, &[1.0, 1.0], 1e-14).unwrap();
        assert!(s.rcond < d && s.rcond > d * 1e-3, "{d} {}", s.rcond);
    }
}

#[test]
fn defective_and_nonnormal() {
    let n = 30;
    let a: Vec<f64> = (0..n * n).map(|p| if p % n == p / n { -1.0 } else if p % n + 1 == p / n { 1.0 } else { 0.0 }).collect();
    let s = linear("lyap", &a, n, &[], n, &eye(n, -1.0), 1e-14).unwrap();
    assert!(s.rcond < 1.0);
    // a Jordan block with eigenvalue 1/2: X is the convergent series
    let a: Vec<f64> = a.iter().map(|x| x * -0.5).collect();
    linear("dlyap", &a, n, &[], n, &eye(n, 1.0), 1e-14).unwrap();
}

#[test]
fn extreme_magnitudes() {
    let mut g = Rng(3);
    let (a, b, c) = (random::<f64>(&mut g, 6, 6), random::<f64>(&mut g, 4, 4), random::<f64>(&mut g, 6, 4));
    let s0 = sylvester(&a, 6, &b, 4, &c, &never).unwrap();
    for e in [-1000, -300, 300, 1000] {
        let f = 2f64.powi(e / 2) * 2f64.powi(e / 2);
        let sc = |v: &[f64]| v.iter().map(|x| x * f).collect::<Vec<f64>>();
        // both sides scaled: the same X, bit for bit
        assert_eq!(sylvester(&sc(&a), 6, &sc(&b), 4, &sc(&c), &never).unwrap().x, s0.x);
        let s = sylvester(&a, 6, &b, 4, &sc(&c), &never).unwrap();
        assert_eq!(s.x, sc(&s0.x));
    }
    // the answer 1e300 / 1e-300 is not representable
    assert_eq!(sylvester(&[1e-300], 1, &[1e-300], 1, &[1e300], &never), Err(Error::Overflow));
    let s = stein(&[1e200], 1, &[1e200], 1, &[1.0], &never).map(|s| s.x);
    assert!(s.is_err() || s == Ok(vec![-0.0]), "{s:?}");
    // f64::MAX
    let s = sylvester(&[f64::MAX, 0.0, f64::MAX, f64::MAX], 2, &[f64::MAX], 1, &[1.0, 1.0], &never).unwrap();
    assert!((s.x[0] * f64::MAX - 0.25).abs() < 1e-14 && (s.x[1] * f64::MAX - 0.5).abs() < 1e-14); // (subnormal answers)
}

#[test]
fn graded_equations_are_balanced() {
    let mut g = Rng(8);
    let n = 12;
    let d: Vec<i32> = (0..n).map(|i| 5 * i as i32 - 30).collect();
    let a0 = random::<f64>(&mut g, n, n);
    let q0 = psd::<f64>(&mut g, n, n);
    let a: Vec<f64> = (0..n * n).map(|p| a0[p] * 2f64.powi(d[p % n] - d[p / n])).collect();
    let q: Vec<f64> = (0..n * n).map(|p| q0[p] * 2f64.powi(d[p % n] + d[p / n])).collect();
    for eq in ["lyap", "dlyap"] {
        let s = linear(eq, &a, n, &[], n, &q, 1e-14).unwrap();
        let t = linear(eq, &a0, n, &[], n, &q0, 1e-14).unwrap();
        for p in 0..n * n {
            let x = s.x[p] * 2f64.powi(-d[p % n] - d[p / n]);
            assert!((x - t.x[p]).abs() < 1e-9 * t.x.iter().fold(0.0, |m, y| f64::max(m, y.abs())), "{x} {}", t.x[p]);
        }
    }
}

#[test]
fn bad_input() {
    let i = [1.0, 0.0, 0.0, 1.0];
    for v in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        assert_eq!(lyap(&[1.0, v, 0.0, 1.0], 2, &i, &never), Err(Error::NonFinite));
        assert_eq!(dlyap(&i, 2, &[1.0, v, 0.0, 1.0], &never), Err(Error::NonFinite));
        assert_eq!(sylvester(&i, 2, &[v], 1, &[1.0, 1.0], &never), Err(Error::NonFinite));
        assert_eq!(zlyap(&[C64 { re: 1.0, im: v }], 1, &[C64 { re: 1.0, im: 0.0 }], &never), Err(Error::NonFinite));
    }
    assert_eq!(lyap(&i, 3, &i, &never), Err(Error::BadLength));
    assert_eq!(stein(&i, 2, &i, 2, &i[..3], &never), Err(Error::BadLength));
    assert_eq!(lyap(&i, usize::MAX, &i, &never), Err(Error::TooLarge));
    assert_eq!(sylvester(&i, 2, &i, 4097, &i, &never), Err(Error::BadLength));
}

#[test]
fn longer_slices_give_the_same_answer() {
    let mut g = Rng(6);
    let long = |v: &[f64]| [v, &[f64::NAN, 1e300, 7.0]].concat();
    for (m, n) in [(1, 1), (1, 2), (3, 2), (12, 30)] {
        let (a, b, c, q) = (random::<f64>(&mut g, m, m), random::<f64>(&mut g, n, n), random::<f64>(&mut g, m, n), psd::<f64>(&mut g, m, m));
        // (the second A is badly scaled: balanced, and refined)
        let mut a2 = a.clone();
        a2.iter_mut().enumerate().for_each(|(p, x)| *x *= 10f64.powi((p % m) as i32 % 9 - (p / m) as i32 % 9));
        for a in [&a, &a2] {
            for eq in ALL {
                let (c, n) = if eq.ends_with("lyap") { (&q, m) } else { (&c, n) };
                assert_eq!(f64::call(eq, &long(a), m, &long(&b), n, &long(c), &never), f64::call(eq, a, m, &b, n, c, &never), "{eq} {m} {n}");
            }
        }
    }
}

#[test]
fn empty() {
    for (m, n) in [(0usize, 0usize), (3, 0), (0, 3)] {
        let (a, b) = (eye::<f64>(m, 1.0), eye::<f64>(n, 1.0));
        assert_eq!(sylvester(&a, m, &b, n, &[], &never).unwrap().x.len(), 0);
        assert_eq!(stein(&a, m, &b, n, &[], &never).unwrap().x.len(), 0);
    }
    assert!(lyap(&[], 0, &[], &never).unwrap().x.is_empty());
    assert!(dlyap(&[], 0, &[], &never).unwrap().x.is_empty());
}

#[test]
fn cancelling() {
    let mut g = Rng(4);
    let n = 80;
    let a = random::<f64>(&mut g, n, n);
    for eq in ALL {
        for after in [0usize, 1, 5, 40, 200] {
            let count = std::cell::Cell::new(0usize);
            let stop = || {
                count.set(count.get() + 1);
                count.get() > after
            };
            let r = f64::call(eq, &a, n, &a, n, &a, &stop);
            assert!(r == Err(Error::Cancelled) || count.get() <= after, "{eq} {after}");
        }
    }
}
