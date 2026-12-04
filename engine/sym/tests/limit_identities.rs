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
