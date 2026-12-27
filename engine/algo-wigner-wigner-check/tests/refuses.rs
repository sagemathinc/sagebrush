//! Right values, known by hand or from the standard tables, are accepted; broken ones refused. The pack isn't used.
use sagebrush_bigint::BigInt;
use sf_wigner_check::*;

fn claim(s: i64, n: i64, q: i64) -> Claim {
    Claim { negative: s < 0, s: BigInt::from(s.abs()), n: BigInt::from(n), q: BigInt::from(q), over_sqrt_pi: false }
}

const J222: Symbol = Symbol::ThreeJ([4, 4, 4], [0, 0, 0]);

#[test]
fn right_values() {
    for (x, s, n, q) in [
        (J222, -1, 70, 35),                                                     // -sqrt(2/35)
        (Symbol::ThreeJ([2, 2, 0], [0, 0, 0]), -1, 3, 3),                      // -1/sqrt(3)
        (Symbol::ThreeJ([1, 1, 2], [1, -1, 0]), 1, 6, 6),                      // 1/sqrt(6)
        (Symbol::ClebschGordan([1, 1, 0], [1, -1, 0]), 1, 2, 2),               // the singlet
        (Symbol::ClebschGordan([1, 1, 0], [-1, 1, 0]), -1, 2, 2),
        (Symbol::ClebschGordan([2, 1, 1], [2, -1, 1]), 1, 6, 3),               // sqrt(2/3)
        (Symbol::ClebschGordan([2, 1, 1], [0, 1, 1]), -1, 3, 3),               // -sqrt(1/3)
        (Symbol::SixJ([2, 2, 2, 2, 2, 2]), 1, 1, 6),
        (Symbol::SixJ([1, 1, 2, 1, 1, 0]), 1, 1, 2),
        (Symbol::SixJ([1, 1, 0, 1, 1, 0]), -1, 1, 2),
        (Symbol::Racah([1, 1, 1, 1, 0, 0]), -1, 1, 2),
        (Symbol::ThreeJ([1, 2, 1], [1, 0, -1]), 1, 6, 6),                      // j1-j2-m3 even, j1-j2+m3 odd
        (Symbol::SixJ([2, 2, 2, 0, 2, 2]), -1, 1, 3),
        (Symbol::Racah([2, 2, 2, 0, 2, 2]), 1, 1, 3), // a+b+c+d odd
        (Symbol::NineJ([[0; 3]; 3]), 1, 1, 1),
        (Symbol::NineJ([[1, 1, 0], [1, 1, 0], [0, 0, 0]]), 1, 1, 2),
        (Symbol::NineJ([[2; 3]; 3]), 0, 1, 1), // the sum of all j is odd
        (Symbol::ThreeJ([4, 4, 4], [2, 2, 2]), 0, 1, 1),
        (Symbol::ThreeJ([4, 4, 10], [0, 0, 0]), 0, 1, 1),
        (Symbol::ThreeJ([2, 2, 2], [0, 0, 0]), 0, 1, 1), // odd sum, m = 0
    ] {
        assert_eq!(exact(x, &claim(s, n, q)), Ok(()), "{x:?}");
        if s != 0 {
            assert_eq!(exact(x, &claim(-s, n, q)), Err(Refusal::Sign), "{x:?}");
        }
    }
}

#[test]
fn broken_forms() {
    use Refusal::*;
    for (s, n, q, why) in [
        (-1, 71, 35, Size),
        (-1, 70, 36, Size),
        (-3, 70, 35, Size),
        (-2, 70, 70, Form),  // not in lowest terms
        (-1, 280, 70, Form), // 280 = 4 * 70
        (0, 1, 1, Size),
        (0, 70, 1, Form),
        (0, 1, 35, Form),
        (-1, 70, -35, Form),
        (-1, 70, 0, Form),
        (-1, 0, 1, Form),
        (-1, -70, 35, Form),
        (-1, 3011 * 70, 35, Form), // a prime that no value has
    ] {
        assert_eq!(exact(J222, &claim(s, n, q)), Err(why), "{s} {n} {q}");
    }
    let mut c = claim(-1, 70, 35);
    c.s = BigInt::from(-1);
    assert_eq!(exact(J222, &c), Err(Form));
    let mut c = claim(-1, 70, 35);
    c.over_sqrt_pi = true;
    assert_eq!(exact(J222, &c), Err(Pi));
    // too long to be looked at
    let mut c = claim(-1, 70, 35);
    c.s = (BigInt::from(1) << 10_000usize) + BigInt::from(1);
    assert_eq!(exact(J222, &c), Err(TooLong));
    c.s = (BigInt::from(1) << 9_999usize) + BigInt::from(1);
    assert_eq!(exact(J222, &c), Err(Size));
    // -0
    let mut c = claim(0, 1, 1);
    c.negative = true;
    assert_eq!(exact(Symbol::ThreeJ([4, 4, 4], [2, 2, 2]), &c), Err(Form));
}

#[test]
fn nonzero_outside_the_selection_rules() {
    for x in [
        Symbol::ThreeJ([4, 4, 10], [0, 0, 0]),
        Symbol::ThreeJ([4, 4, 4], [2, 2, 2]),
        Symbol::ThreeJ([4, 4, 4], [6, -4, -2]),
        Symbol::ThreeJ([1, 2, 2], [1, 0, 0]),
        Symbol::ClebschGordan([4, 4, 4], [2, 2, 2]),
        Symbol::SixJ([4, 4, 10, 4, 4, 4]),
        Symbol::SixJ([4, 4, 4, 4, 4, 3]),
        Symbol::Racah([4, 4, 4, 4, 10, 4]),
        Symbol::NineJ([[2; 3], [2; 3], [2, 2, 6]]),
        Symbol::NineJ([[2; 3]; 3]),
    ] {
        assert_eq!(exact(x, &claim(1, 1, 1000)), Err(Refusal::Selection), "{x:?}");
        assert_eq!(exact(x, &claim(0, 1, 1)), Ok(()), "{x:?}");
    }
    assert_eq!(exact(Symbol::ThreeJ([4, 4, 4], [1, 0, -1]), &claim(0, 1, 1)), Err(Refusal::Internal));
    assert_eq!(exact(Symbol::NineJ([[402, 402, 0], [0; 3], [402, 402, 0]]), &claim(0, 1, 1)), Err(Refusal::Internal));
    assert_eq!(exact(Symbol::ThreeJ([4, 4, -4], [0, 0, 0]), &claim(0, 1, 1)), Err(Refusal::Internal));
}

/// The value of another tuple.
#[test]
fn other_tuples() {
    // {1 1 1; 1 1 1} = 1/6, {1 1 1; 1 1 2} = 1/6 as well, {2 2 2; 2 2 2} = -3/70
    assert_eq!(exact(Symbol::SixJ([4; 6]), &claim(1, 1, 6)), Err(Refusal::Size));
    assert_eq!(exact(Symbol::SixJ([4; 6]), &claim(-3, 1, 70)), Ok(()));
    assert_eq!(exact(Symbol::ThreeJ([4, 4, 4], [0, 2, -2]), &claim(-1, 70, 35)), Err(Refusal::Size));
}

#[test]
fn gaunt() {
    // integral of Y00 Y11 Y1,-1 = -1/sqrt(4 pi)
    let x = Symbol::Gaunt([0, 2, 2], [0, 2, -2]);
    let mut c = claim(-1, 1, 2);
    assert_eq!(exact(x, &c), Err(Refusal::Pi));
    c.over_sqrt_pi = true;
    assert_eq!(exact(x, &c), Ok(()));
    let v = -0.282_094_791_773_878_14;
    assert!(nearest(&c, v));
    assert!(!nearest(&c, -v) && !nearest(&c, f64::from_bits(v.to_bits() + 1)) && !nearest(&c, f64::from_bits(v.to_bits() - 1)));
    c.negative = false;
    assert_eq!(exact(x, &c), Err(Refusal::Sign));
    // 0 is written without the factor
    let mut c = claim(0, 1, 1);
    assert_eq!(exact(Symbol::Gaunt([2, 2, 2], [0; 3]), &c), Ok(()));
    c.over_sqrt_pi = true;
    assert_eq!(exact(Symbol::Gaunt([2, 2, 2], [0; 3]), &c), Err(Refusal::Pi));
}

#[test]
fn doubles() {
    let next = |x: f64| f64::from_bits(x.to_bits() + 1);
    let last = |x: f64| f64::from_bits(x.to_bits() - 1);
    for (s, n, q, x) in [(1, 1, 2, 0.5), (-1, 1, 3, -1.0 / 3.0), (1, 2, 1, 2f64.sqrt()), (1, 1, 1, 1.0)] {
        let c = claim(s, n, q);
        assert!(nearest(&c, x));
        for y in [next(x), last(x), -x, 0.0, f64::NAN, f64::INFINITY] {
            assert!(!nearest(&c, y), "{x} {y}");
        }
    }
    // ties go to even, above and below, and beside a power of two
    let t = 1i64 << 53;
    let tie = |m: i64| Claim { negative: false, s: BigInt::from(m), n: BigInt::from(1), q: BigInt::from(t), over_sqrt_pi: false };
    assert!(nearest(&tie(t + 1), 1.0) && !nearest(&tie(t + 1), next(1.0)));
    assert!(nearest(&tie(t + 3), next(next(1.0))) && !nearest(&tie(t + 3), next(1.0)));
    let mut c = tie(2 * t - 1);
    c.q = BigInt::from(2 * t);
    assert!(nearest(&c, 1.0) && !nearest(&c, last(1.0)));
    c.s = BigInt::from(4 * t - 3);
    c.q = BigInt::from(4 * t);
    assert!(!nearest(&c, 1.0) && nearest(&c, last(1.0)));
    // the ends of the range: 2^-1075 is a tie between 0 and the smallest number
    let mut c = claim(-1, 1, 1);
    c.q = BigInt::from(1) << 1075usize;
    assert!(nearest(&c, -0.0) && !nearest(&c, 0.0) && !nearest(&c, -5e-324));
    c.s = BigInt::from(3);
    assert!(nearest(&c, -1e-323) && !nearest(&c, -5e-324));
    assert!(nearest(&claim(0, 1, 1), 0.0) && !nearest(&claim(0, 1, 1), -0.0) && !nearest(&claim(0, 1, 1), 5e-324));
}

#[test]
fn families() {
    // (j1 1 1; 0 0 0) for j1 = 0, 1, 2: -1/sqrt(3), 0, sqrt(2/15)
    let v = [-(1f64 / 3.0).sqrt(), 0.0, (2f64 / 15.0).sqrt()];
    let go = |v: &[f64]| family(2, 2, 0, 0, 0, v, 1e-15);
    assert!(go(&v).is_ok());
    assert_eq!(go(&v[..2]), Err(Refusal::Range));
    assert_eq!(family(2, 2, 0, 0, 2, &v, 1e-15), Err(Refusal::Range));
    assert_eq!(go(&[-v[0], 0.0, -v[2]]), Err(Refusal::Sign));
    assert_eq!(go(&[v[0], 0.0, -v[2]]), Err(Refusal::Sign));
    assert_eq!(go(&[v[0], -0.0, v[2]]), Err(Refusal::Sign));
    assert_eq!(go(&[v[0], 1e-300, v[2]]), Err(Refusal::Size));
    assert_eq!(go(&[v[0], f64::NAN, v[2]]), Err(Refusal::Size));
    assert_eq!(go(&[f64::NAN, 0.0, v[2]]), Err(Refusal::Size));
    assert_eq!(go(&[v[0], 0.0, 0.0]), Err(Refusal::Size));
    assert_eq!(go(&[v[0], 0.0, v[2] * (1.0 + 3e-15)]), Err(Refusal::Size));
    assert_eq!(go(&[v[0] * 2.0, 0.0, v[2]]), Err(Refusal::Size));
    assert_eq!(family(2, 2, 4, 0, 0, &v, 1e-15), Err(Refusal::Range));
    assert_eq!(family(2, 2, 4, 0, 0, &[], 1e-15), Ok(vec![]));
    assert_eq!(family(2, 2, 1, 0, 0, &v, 1e-15), Err(Refusal::Internal));
    let error = family(2, 2, 0, 0, 0, &[v[0], 0.0, v[2] * (1.0 + 1e-9)], 1e-8).unwrap()[2];
    assert!((error - 1e-9).abs() < 1e-15);
}
