//! The check accepts published values and refuses broken ones.
use airy_check::*;

/// DLMF 9.2.3-9.2.6 (values at 0) and Tables 9.9.1, 9.9.2 (first zeros), to the digits printed there
#[test]
fn published() {
    let e = [1e-12; 4];
    let v = [0.355028053887817, -0.258819403792807, 0.614926627446001, 0.448288357353826];
    assert_eq!(verify_real(0.0, v, e), Ok(()));
    let mut w = v;
    w[1] = -w[1];
    assert_eq!(verify_real(0.0, w, e), Err(Refusal::Wrong(1)));
    for (which, k, x, val) in [(0, 1, -2.3381074105, 0.7012108227), (1, 1, -1.0187929716, 0.5356566560), (2, 1, -1.1737132227, 0.6019578880), (3, 1, -2.2944396826, -0.4549443836), (0, 2, -4.0879494441, -0.8031113697), (2, 5, -7.3767620794, 0.9299836386)] {
        assert_eq!(verify_zero(which, k, x, 6e-11, val, 1e-9), Ok(()), "{which} {k}");
        assert_eq!(verify_zero(which, k + 1, x, 6e-11, val, 1e-9), Err(Refusal::Index));
        assert_eq!(verify_zero(which, k, x + 1e-9, 6e-11, val, 1e-9), Err(Refusal::Wrong(0)));
        assert_eq!(verify_zero(which, k, x, 6e-11, -val, 1e-9), Err(Refusal::Wrong(1)));
    }
}

#[test]
fn no_numbers() {
    let v = [0.355028053887817, -0.258819403792807, 0.614926627446001, 0.448288357353826];
    assert_eq!(verify_real(0.0, [f64::NAN, v[1], v[2], v[3]], [1e-12; 4]), Err(Refusal::NotANumber));
    assert_eq!(verify_real(0.0, v, [f64::INFINITY; 4]), Err(Refusal::NotANumber));
    assert_eq!(verify_real(0.0, v, [-1.0; 4]), Err(Refusal::NotANumber));
    assert_eq!(verify_real(0.0, [f64::INFINITY, v[1], v[2], v[3]], [1e-12; 4]), Err(Refusal::Wrong(0)));
    assert_eq!(verify_real(61.0, v, [1e-12; 4]), Err(Refusal::Range));
    assert_eq!(verify(f64::NAN, 0.0, [0.0; 8], [0.0; 8]), Err(Refusal::Range));
}

/// Wrong zeros: one unit off with its own bound, bounds across a power of two, huge and infinite bounds.
#[test]
fn wrong_zeros() {
    let (a1, d1) = (-2.338107410459767, 0.7012108227206914);
    assert_eq!(verify_zero(0, 1, a1, 3.92e-17, d1, 1.2e-16), Ok(()));
    assert_eq!(verify_zero(0, 1, a1, 0.0, d1, 1.2e-16), Err(Refusal::Wrong(0)));
    assert_eq!(verify_zero(0, 1, a1, 3.7e-17, d1, 1.2e-16), Err(Refusal::Wrong(0)));
    for d in [-2i64, -1, 1, 2] {
        let x = f64::from_bits((a1.to_bits() as i64 + d) as u64);
        assert_eq!(verify_zero(0, 1, x, 3.92e-17, d1, 1.2e-16), Err(Refusal::Wrong(0)), "{d}");
    }
    // a_2 = -4.08795 is 0.138 from -3.95
    let d2 = -0.8031113696548534;
    for e in [0.1, 0.12, 0.13, 0.1379] {
        assert_eq!(verify_zero(0, 2, -3.95, e, d2, 1e-9), Err(Refusal::Wrong(0)), "{e}");
    }
    assert_eq!(verify_zero(0, 2, -3.95, 0.138, d2, 1e-9), Ok(()));
    // (true, if of no use)
    assert_eq!(verify_zero(0, 1, -2.338, 1e300, 0.7, 0.1), Ok(()));
    assert_eq!(verify_zero(0, 1, -2.338, 1e300, 0.7, 1e-4), Err(Refusal::Wrong(1)));
    for (e, ve) in [(f64::INFINITY, 0.1), (f64::NAN, 0.1), (-1.0, 0.1), (0.1, f64::INFINITY), (0.1, f64::NAN)] {
        assert_eq!(verify_zero(0, 1, -2.338, e, 0.7, ve), Err(Refusal::NotANumber));
    }
    assert_eq!(verify_zero(0, u64::MAX, a1, 3.92e-17, d1, 0.1), Err(Refusal::Index));
    for (k, x) in [(0, a1), (1, 1e300), (1, f64::NAN), (1, f64::NEG_INFINITY)] {
        assert_eq!(verify_zero(0, k, x, 0.1, d1, 0.1), Err(Refusal::Range), "{k} {x}");
    }
}
