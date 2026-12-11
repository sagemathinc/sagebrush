//! The derivatives of sgn, heaviside, floor and ceil, and integrals of dirac_delta. Expected texts are Sage 10.10's.
use sagebrush_sym::{diff::diff, integrate::{definite, integrate}, parse::parse, to_string};

#[test]
fn derivatives_as_sage() {
    sagebrush_sym::err::install_quiet_hook();
    for (f, d1, d2) in [
        ("sign(x)", "2*dirac_delta(x)", "2*diff(dirac_delta(x), x)"),
        ("heaviside(x)", "dirac_delta(x)", "diff(dirac_delta(x), x)"),
        ("floor(x)", "diff(floor(x), x)", "diff(floor(x), x, x)"),
        ("ceil(x)", "diff(ceil(x), x)", "diff(ceil(x), x, x)"),
        ("sign(x^2 - 1)", "4*x*dirac_delta(x^2 - 1)", "8*x^2*D[0](dirac_delta)(x^2 - 1) + 4*dirac_delta(x^2 - 1)"),
        ("heaviside(2*x + 1)", "2*dirac_delta(2*x + 1)", "4*D[0](dirac_delta)(2*x + 1)"),
        ("floor(x^2)", "2*x*D[0](floor)(x^2)", "4*x^2*D[0, 0](floor)(x^2) + 2*D[0](floor)(x^2)"),
        ("sign(x)*x", "2*x*dirac_delta(x) + sgn(x)", "2*x*diff(dirac_delta(x), x) + 4*dirac_delta(x)"),
        ("ceil(sin(x))", "cos(x)*D[0](ceil)(sin(x))", "cos(x)^2*D[0, 0](ceil)(sin(x)) - sin(x)*D[0](ceil)(sin(x))"),
    ] {
        let e1 = diff(&parse(f), "x");
        assert_eq!(to_string(&e1), d1, "diff({f}, x)");
        assert_eq!(to_string(&diff(&e1, "x")), d2, "diff({f}, x, 2)");
    }
}

#[test]
fn sgn_of_numbers() {
    // (an exact non-real number stays sgn(I), as Sage's; sgn(I) was 1)
    sagebrush_sym::err::install_quiet_hook();
    for (e, v) in [("sgn(I)", "sgn(I)"), ("sgn(4*I + 3)", "sgn(4*I + 3)"), ("sgn(-1/2*I)", "sgn(-1/2*I)"), ("sgn(-2/3)", "-1"), ("sgn(0)", "0"), ("sgn(5)", "1")] {
        assert_eq!(to_string(&parse(e)), v, "{e}");
    }
}

#[test]
fn dirac_delta_values_and_integrals() {
    sagebrush_sym::err::install_quiet_hook();
    for (e, v) in [("dirac_delta(1)", "0"), ("dirac_delta(-2)", "0"), ("dirac_delta(1/3)", "0"), ("dirac_delta(pi)", "0"), ("dirac_delta(0)", "dirac_delta(0)")] {
        assert_eq!(to_string(&parse(e)), v, "{e}");
    }
    for (f, r) in [
        ("dirac_delta(x)", "heaviside(x)"),
        ("dirac_delta(2*x + 1)", "1/2*heaviside(2*x + 1)"),
        ("3*dirac_delta(x - 2)", "3*heaviside(x - 2)"),
        ("x*dirac_delta(x)", "0"),
        ("cos(x)*dirac_delta(x)", "heaviside(x)"),
        ("dirac_delta(a*x)", "heaviside(a*x)/a"),
    ] {
        let got = sagebrush_sym::err::catch(|| integrate(&parse(f), "x")).ok().flatten().map(|e| to_string(&e));
        assert_eq!(got.as_deref(), Some(r), "integrate({f}, x)");
    }
    let got = sagebrush_sym::err::catch(|| integrate(&diff(&parse("floor(x)"), "x"), "x")).ok().flatten().map(|e| to_string(&e));
    assert_eq!(got.as_deref(), Some("floor(x)"), "integrate(diff(floor(x), x), x)");
    for (f, a, b, r) in [
        ("dirac_delta(x)", "-1", "1", "1"),
        ("2*dirac_delta(x)", "-1", "1", "2"),
        ("dirac_delta(x)", "1", "2", "0"),
        ("dirac_delta(x - 1/2)", "0", "1", "1"),
        ("dirac_delta(2*x + 1)", "-1", "1", "1/2"),
        ("D sign(x)", "-1", "1", "2"),
        ("D heaviside(x)", "-1", "1", "1"),
        ("D sign(x)", "1", "3", "0"),
        ("D heaviside(x - 1)", "0", "2", "1"),
        // the root outside the interval: 0, the weight (singular at the root) never evaluated
        ("log(x)*dirac_delta(x)", "3/2", "5/2", "0"),
        ("dirac_delta(x)/x", "3/2", "5/2", "0"),
        // a weight jumping at the root, u increasing: the full jump of heaviside(u)^(n + 1), not the weight's value
        ("D heaviside(2*x - 2)^3", "0", "2", "1"),
        ("D heaviside(x - 1)^2", "2", "0", "-1"),
        // u decreasing, n = 1 (Sage's value is the jump), and two such steps cancelling
        ("D heaviside(1 - x)^2", "0", "2", "-1"),
        ("D x + heaviside(1 - x)^2 - heaviside(2 - x)^2", "0", "3", "3"),
        // float coefficients (the root 5.6/1.3 inexact): the jump, not the step evaluated at a rounded root
        ("D heaviside(5.6 - 1.3*x)^2", "0", "6", "-1.00000000000000"),
        // an odd power of sgn(u) on dirac_delta(u), alone: 0, the jump of sgn(u)^(n + 1), as Sage gives it
        ("sign(x)*dirac_delta(x)", "-1", "1", "0"),
    ] {
        let e = match f.strip_prefix("D ") { Some(g) => diff(&parse(g), "x"), None => parse(f) };
        let got = sagebrush_sym::err::catch(|| definite(&e, "x", &parse(a), &parse(b))).ok().flatten().map(|e| to_string(&e));
        assert_eq!(got.as_deref(), Some(r), "integrate({f}, x, {a}, {b})");
    }
    // a weight with a jump at the root has no value to sift there (nor the jump rule with u decreasing, n >= 2:
    // Sage gives -3/4 for the heaviside(-x)^3 one, and -0.75 for the float one), nor one with no value at the
    // root (x log|x|; Sage's 0 is a limit): unevaluated, never a different value or NaN
    for (f, a, b) in [
        ("floor(x)*dirac_delta(x)", "-1", "1"),
        ("heaviside(x)*dirac_delta(2*x)", "-1", "1"),
        ("D heaviside(-x)^3", "-1", "1"),
        ("D heaviside(5.6 - 1.3*x)^3", "0", "6"),
        ("x*log(abs(x))*dirac_delta(x)", "-1", "1"),
    ] {
        let e = match f.strip_prefix("D ") { Some(g) => diff(&parse(g), "x"), None => parse(f) };
        let got = sagebrush_sym::err::catch(|| definite(&e, "x", &parse(a), &parse(b))).ok().flatten().map(|e| to_string(&e));
        assert_eq!(got, None, "integrate({f}, x, {a}, {b})");
    }
}
