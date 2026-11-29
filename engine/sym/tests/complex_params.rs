//! Answers that must hold for complex parameters too, and series at negative
//! orders. Expected texts are Sage 10.10's.
use sagebrush_sym::{integrate::integrate, parse::parse, series::taylor, to_string};

// (r x + s)/(A x^2 + B x + C) with symbolic coefficients: either square root
// of 4AC - B^2 gives an antiderivative, so none is written with abs(): the
// answer must hold for y = i too (arctan(x/abs(y))/abs(y) does not)
#[test]
fn quadratic_with_parameters() {
    sagebrush_sym::err::install_quiet_hook();
    for (f, sage) in [
        ("1/(x^2+y^2)", "arctan(x/y)/y"),
        ("3/(x^2+y^2)", "3*arctan(x/y)/y"),
        ("1/(x^2+4*y^2)", "1/2*arctan(1/2*x/y)/y"),
        ("1/(x^2+y^4)", "arctan(x/y^2)/y^2"),
        ("1/(x^2+y^6)", "arctan(x/y^3)/y^3"),
        ("1/(4*x^2+9*y^2)", "1/6*arctan(2/3*x/y)/y"),
    ] {
        let r = sagebrush_sym::err::catch(|| integrate(&parse(f), "x")).ok().flatten().unwrap_or_else(|| panic!("{f}: no answer"));
        assert_eq!(to_string(&r), sage, "integrate({f}, x)");
    }
    // (the rest: no abs() of a parameter, whatever the printed form)
    for f in ["1/(a^2*x^2+b^2)", "(x+1)/(x^2+y^2)", "1/(x^2-y^2)", "1/(x^2*y^2+1)", "1/(x^2+2*x+1+y^2)", "1/(x^2+a^2*y^2)", "(2*x+3)/(x^2+y^2)"] {
        let r = sagebrush_sym::err::catch(|| integrate(&parse(f), "x")).ok().flatten().unwrap_or_else(|| panic!("{f}: no answer"));
        let s = to_string(&r);
        assert!(!s.contains("abs("), "integrate({f}, x) = {s}");
    }
}

// taylor(f, x, a, n) at a negative order is 0, as Sage gives it: a composed
// series truncated below its first term has no coefficients (it indexed one)
#[test]
fn taylor_negative_order() {
    sagebrush_sym::err::install_quiet_hook();
    for (f, a, n) in [
        ("sinh(sin(x))", "1", -3),
        ("sinh(sin(x))", "0", -3),
        ("sinh(sin(x))", "1", -1),
        ("erf(x)", "1", -2),
        ("acos(x/2)", "1", -1),
        ("exp(sin(x))", "1", -3),
        ("exp(x)+sinh(sin(x))", "1", -2),
        ("sin(sin(x))", "1", -3),
        ("log(1+x)", "1", -2),
    ] {
        let r = sagebrush_sym::err::catch(|| taylor(&parse(f), "x", &parse(a), n)).unwrap_or_else(|e| panic!("taylor({f}, x, {a}, {n}): {e:?}"));
        assert_eq!(to_string(&r), "0", "taylor({f}, x, {a}, {n})");
    }
    for (f, a, sage) in [("sinh(sin(x))", "1", "sinh(sin(1))"), ("exp(x)", "2", "e^2")] {
        let r = sagebrush_sym::err::catch(|| taylor(&parse(f), "x", &parse(a), 0)).unwrap();
        assert_eq!(to_string(&r), sage, "taylor({f}, x, {a}, 0)");
    }
}
