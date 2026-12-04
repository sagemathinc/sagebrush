//! Limits of sums whose terms have no limit apart but do together, through a trigonometric identity. Expected
//! values are Sage 10.10's.
use sagebrush_sym::{limit::{limit, Dir}, parse::parse, to_string};

#[test]
fn trig_identity_limits() {
    sagebrush_sym::err::install_quiet_hook();
    for (f, a, want) in [
        ("sin(x)^2 + cos(x)^2", "+Infinity", "1"),
        ("sin(x)^2 + cos(x)^2", "-Infinity", "1"),
        ("sin(x)^2 + cos(x)^2 + 1/x", "+Infinity", "1"),
        ("3*sin(2*x)^2 + 3*cos(2*x)^2 - 1", "+Infinity", "2"),
    ] {
        let r = sagebrush_sym::err::catch(|| limit(&parse(f), "x", &parse(a), Dir::Both)).map(|e| to_string(&e));
        assert_eq!(r.as_deref().ok(), Some(want), "limit({f}, x={a})");
    }
    // (a sum that still oscillates is still refused: Sage's ind)
    let r = sagebrush_sym::err::catch(|| limit(&parse("sin(x) + cos(x)"), "x", &parse("+Infinity"), Dir::Both));
    assert!(r.is_err(), "limit(sin(x) + cos(x), x=oo) = {:?}", r.map(|e| to_string(&e)));
}

#[test]
fn identically_zero_denominator_is_refused() {
    // (the denominator is identically zero, so the sum is nowhere defined: no limit, as Sage raises)
    sagebrush_sym::err::install_quiet_hook();
    for f in ["sin(x)^2 + cos(x)^2 + 1/(sin(x)^2 + cos(x)^2 - 1)", "sin(x)^2 + cos(x)^2 + 1/(sin(x)^2 + cos(x)^2 - 1)^2"] {
        let r = sagebrush_sym::err::catch(|| limit(&parse(f), "x", &parse("+Infinity"), Dir::Both));
        assert!(r.is_err(), "limit({f}, x=oo) = {:?}", r.map(|e| to_string(&e)));
    }
}

#[test]
fn large_trig_power_is_refused_quickly() {
    // (Sage's ind: refused, and without expanding the large power through the identities)
    sagebrush_sym::err::install_quiet_hook();
    let t = std::time::Instant::now();
    let r = sagebrush_sym::err::catch(|| limit(&parse("sin(x)^8192 + cos(x)^2"), "x", &parse("+Infinity"), Dir::Both));
    let dt = t.elapsed();
    assert!(r.is_err(), "limit(sin(x)^8192 + cos(x)^2, x=oo) = {:?}", r.map(|e| to_string(&e)));
    assert!(dt < std::time::Duration::from_secs(1), "limit(sin(x)^8192 + cos(x)^2, x=oo) took {dt:?}");
}

#[test]
fn zero_base_with_a_symbolic_exponent_is_refused() {
    // (with S = sin(x)^2 + cos(x)^2, (S - 1)^(-x) and (S - 1)^(-pi) divide by zero: no limit)
    sagebrush_sym::err::install_quiet_hook();
    for f in ["sin(x)^2 + cos(x)^2 + (sin(x)^2 + cos(x)^2 - 1)^(-x)", "sin(x)^2 + cos(x)^2 + (sin(x)^2 + cos(x)^2 - 1)^(-pi)"] {
        let r = sagebrush_sym::err::catch(|| limit(&parse(f), "x", &parse("+Infinity"), Dir::Both));
        assert!(r.is_err(), "limit({f}, x=oo) = {:?}", r.map(|e| to_string(&e)));
    }
}

#[test]
fn large_expansions_are_refused_quickly() {
    // (an oscillating sum whose identity rewrite would expand a large power: refused at once, as before the rewrite;
    // the exponent i64::MIN is no overflow)
    sagebrush_sym::err::install_quiet_hook();
    for (f, a) in [
        ("sin(x) + (1+u1+u2+u3+u4+u5+u6+u7+u8)^16", "-Infinity"),
        ("sin(x) + (1+y)^(-9223372036854775808)", "+Infinity"),
    ] {
        let t = std::time::Instant::now();
        let r = sagebrush_sym::err::catch(|| limit(&parse(f), "x", &parse(a), Dir::Both));
        let dt = t.elapsed();
        assert!(r.is_err(), "limit({f}, x={a}) = {:?}", r.map(|e| to_string(&e)));
        assert!(dt < std::time::Duration::from_secs(1), "limit({f}, x={a}) took {dt:?}");
    }
}
