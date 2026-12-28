//! No argument may panic, hang or give a NaN without a reason.
use spf_kelvin_struve::*;

fn special() -> Vec<f64> {
    let mut v = vec![0.0, f64::from_bits(1), 1e-310, f64::MIN_POSITIVE, 1e-160, 1e-101, 1e-99, 1e-71, 1e-69, 1e-17, 1e-8, 0.25, 0.5, 1.0, 1.5, 2.0];
    v.extend([2.5, 8.249, 8.25, 24.999999999999996, 25.0, 29.999999999999996, 30.0, 44.5, 60.0, 599.0, 599.5, 600.0, 600.5, 601.25, 713.0, 720.0, 720.1]);
    v.extend([1002.0, 1100.0, 4096.5, 1e6, 1073741823.9, 1073741824.0, 1073741824.1, 1e10, 1099511627776.0, 1099511627777.0, 1e16, 1e100, 1e160]);
    v.extend([f64::MAX, f64::INFINITY, f64::NAN]);
    for i in 0..v.len() {
        v.push(-v[i]);
        v.push(v[i].next_up());
    }
    v
}
fn sound(name: &str, a: f64, x: f64, r: Value) {
    use Status::*;
    let y = r.value;
    let ok = match r.status {
        // (only at x = 0 is a value exactly 0)
        Ok => y.is_finite() && (y == 0.0 && x == 0.0 || y.abs() >= f64::MIN_POSITIVE),
        Overflow => y.is_infinite(),
        Underflow => y.abs() < f64::MIN_POSITIVE && x != 0.0,
        Pole => y.is_infinite(),
        Limit => !y.is_nan(),
        Undefined | OutOfRange => y.is_nan(),
    };
    assert!(ok, "{name}({a:?}, {x:?}) = {r:?}");
}
#[test]
fn one_argument() {
    for x in special() {
        let k = kelvin(x);
        for (n, r) in [("ber", k.ber), ("bei", k.bei), ("ker", k.ker), ("kei", k.kei), ("berp", k.berp), ("beip", k.beip), ("kerp", k.kerp), ("keip", k.keip)] {
            sound(n, 0.0, x, r);
            let inside = x.is_finite() && x.abs() <= 1099511627776.0 && (n.starts_with('b') || x >= 0.0);
            assert!(!inside || !r.value.is_nan(), "{n}({x:?})");
        }
        for (n, r) in [("itstruve0", itstruve0(x)), ("it2struve0", it2struve0(x)), ("itmodstruve0", itmodstruve0(x))] {
            sound(n, 0.0, x, r);
            assert_eq!(r.value.is_nan(), x.is_nan(), "{n}({x:?})");
        }
    }
}
#[test]
fn two_arguments() {
    let s = special();
    for &v in &s {
        for &x in &s {
            for (n, r) in [("struve", struve(v, x)), ("modstruve", modstruve(v, x))] {
                sound(n, v, x, r);
                let inside = (v.abs() <= 1073741824.0 || v.is_finite() && (x == 0.0 || x.is_infinite())) && !x.is_nan() && (x >= 0.0 || v == v.trunc());
                assert_eq!(inside, !r.value.is_nan(), "{n}({v:?}, {x:?}) = {r:?}");
            }
        }
    }
}
/// Orders and arguments of every size: 2^k with random digits
#[test]
fn random_sizes() {
    let mut s = 0x2545f4914f6cdd1du64;
    let mut next = || {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        s
    };
    for i in 0..4000 {
        let mut f = |lo: u64, hi: u64| f64::from_bits((lo + next() % (hi - lo)) << 52 | next() >> 12);
        // (half of the orders are such that x^2 is about |v|, where the regions meet)
        let x = f(1000, 1060);
        let v = if i % 2 == 0 { f(980, 1053) } else { (x * x / f(1023, 1032)).min(1e9) };
        let v = if i % 3 == 0 { v } else { -v };
        for (n, r) in [("struve", struve(v, x)), ("modstruve", modstruve(v, x))] {
            sound(n, v, x, r);
            assert!(!r.value.is_nan(), "{n}({v:?}, {x:?})");
        }
    }
}
#[test]
fn lists_of_zeros() {
    let mut n = 0;
    assert_eq!(zeros(Which::Ber, 1000, &mut || { n += 1; n > 3 }), Err(ZeroError::Stopped));
    assert_eq!(n, 4);
    // asked before the zeros number 1, 65, 129, 193
    n = 0;
    assert_eq!(zeros(Which::Ber, 200, &mut || { n += 1; false }).unwrap().len(), 200);
    assert_eq!(n, 4);
    assert_eq!(MAX_ZERO, 68719476736);
    assert_eq!(zeros(Which::Ber, 0, &mut || false), Err(ZeroError::NotPositive));
    assert_eq!(zeros(Which::Ber, MAX_ZERO + 1, &mut || false), Err(ZeroError::TooMany));
    // (a list has no bound of its own: `stop` ends this one before the first zero; a number out of range is refused before `stop` is asked)
    assert_eq!(zeros(Which::Ber, (1 << 24) + 1, &mut || true), Err(ZeroError::Stopped));
    assert_eq!(kelvin_zeros(MAX_ZERO + 1, &mut || panic!("asked")), Err(ZeroError::TooMany));
    assert_eq!(kelvin_zeros(0, &mut || false), Err(ZeroError::NotPositive));
    assert_eq!(kelvin_zeros(1, &mut || true), Err(ZeroError::Stopped));
    assert_eq!(zero(Which::Kei, 0), Err(ZeroError::NotPositive));
    assert_eq!(zero(Which::Kei, MAX_ZERO + 1), Err(ZeroError::TooMany));
    for f in ALL {
        let z = zeros(f, 1500, &mut || false).unwrap();
        assert!(z.len() == 1500 && z[0] > 0.0 && z.windows(2).all(|w| w[1] - w[0] > 4.3 && w[1] - w[0] < 4.7), "{f:?}");
        // the largest one: near sqrt(2) pi m
        let l = zero(f, MAX_ZERO).unwrap();
        assert!((l / (MAX_ZERO as f64 * 4.442882938158366) - 1.0).abs() < 1e-10);
    }
}
/// The limits at 0 and at infinity hold for the orders beyond 2^30 too
#[test]
fn limits_of_large_orders() {
    let inf = f64::INFINITY;
    for f in [struve, modstruve] {
        for v in [1e10, 1e300] {
            assert_eq!((f(v, 0.0).value, f(v, inf).value, f(v, 1.0).status), (0.0, inf, Status::OutOfRange));
        }
        // (the sign of Gamma(nu + 3/2): Gamma(-1/2) < 0 for nu = -2, Gamma(-3/2) > 0 for nu = -3)
        for (v, y) in [(-2.0, -inf), (-3.0, inf), (-1.2, inf), (-2.2, -inf), (-1e10, -inf), (-1e10 - 1.0, inf), (-1e10 - 0.5, 0.0), (-4503599627370497.0, inf), (-4503599627370498.0, -inf), (-1e300, -inf)] {
            assert_eq!(f(v, 0.0).value, y, "{v}");
        }
    }
    assert_eq!((struve(-1e10, inf).value, modstruve(-1e10, inf).value), (0.0, inf));
}
