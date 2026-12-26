//! Antiderivatives of a rational quadratic with a free parameter hold for
//! every value of it, complex ones included (Codex EN05-p2): the arctan/log
//! forms are even in the root, so the plain root serves.  Each is
//! differentiated and compared with the integrand at x = 1/3 and 2/7 for
//! y in {2, -2, i, 1 + i} (the audit's points).  integrate(1/(x^2+y^2), x)
//! was arctan(x/abs(y))/abs(y), whose derivative at x = 0, y = i is 1 where
//! the integrand is -1; Sage 10.10 gives arctan(x/y)/y.
//!
//! Inverse square roots and the other trigonometric substitutions hold for
//! complex parameters too (#3738): arcsin(x/abs(y)) for 1/sqrt(y^2 - x^2) is
//! not an antiderivative at y = i, and the principal root in its place gave
//! the opposite derivative at a regular complex point (the #2551 review).
//! Now t = arctan(sin t/cos t) comes back with any square roots, as in
//! arctan(x/sqrt(y^2 - x^2)), and numbers keep Sage's arcsin(x/2).
use sagebrush_sym::{diff::diff, eval::to_c64, expr::subs, integrate::integrate, parse::parse, to_string};

const CASES: [&str; 7] = [
    "1/(x^2+y^2)",
    "1/(x^2-y^2)",
    "1/(y^2*x^2+1)",
    "1/(x^2+2*x+y^2+1)",
    "1/(x^2+4*y^2)",
    "1/(x^2+y^4)",
    "1/(x^2-4*y^2)",
];

const INV_SQRT: [&str; 7] = [
    "1/sqrt(y^2-x^2)",
    "1/sqrt(x^2+y^2)",
    "1/sqrt(x^2*y^2-1)",
    "1/sqrt(1-x^2*y^2)",
    "1/sqrt(x^2*y^2+1)",
    "1/sqrt(4*y^2-x^2)",
    "1/sqrt(y^4-x^2)",
];

fn at(e: &sagebrush_sym::Expr, x: &str, y: &str) -> (f64, f64) {
    at_z(e, x, y, "0")
}

fn at_z(e: &sagebrush_sym::Expr, x: &str, y: &str, z: &str) -> (f64, f64) {
    let r = subs(e, &[(parse("x"), parse(x)), (parse("y"), parse(y)), (parse("z"), parse(z))]);
    to_c64(&r).unwrap_or_else(|| panic!("no value at x = {x}, y = {y}, z = {z}: {}", to_string(&r)))
}

fn check(f: &str, ys: &[&str]) {
    let fx = parse(f);
    let g = integrate(&fx, "x").unwrap_or_else(|| panic!("{f}: no antiderivative"));
    let dg = diff(&g, "x");
    for y in ys {
        for x in ["1/3", "2/7"] {
            let (a, b) = (at(&dg, x, y), at(&fx, x, y));
            let scale = b.0.hypot(b.1).max(1.0);
            let err = (a.0 - b.0).hypot(a.1 - b.1) / scale;
            assert!(err < 1e-12, "{f} at x = {x}, y = {y}: d/dx {} = {a:?}, integrand {b:?}", to_string(&g));
        }
    }
}

#[test]
fn quadratic_antiderivatives_hold_for_complex_parameters() {
    for f in CASES {
        check(f, &["2", "-2", "I", "1+I"]);
    }
}

#[test]
fn inverse_square_roots_hold_for_real_parameters() {
    for f in INV_SQRT {
        check(f, &["2", "-2", "5/2", "-5/2"]);
    }
}

/// The x = A sin t, A tan t and A sec t substitutions with a parameter
/// (#3738): abs(y) and abs(y)^2 were right for real y only.
const TRIG_SUBST: [&str; 11] = [
    "sqrt(y^2-x^2)",
    "x^2/sqrt(y^2-x^2)",
    "(y^2-x^2)^(3/2)",
    "1/(x^2*sqrt(y^2-x^2))",
    "1/sqrt(y^2-(x-1)^2)",
    "1/sqrt(2*y^2-3*x^2)",
    "sqrt(x^2+y^2)",
    "sqrt(x^2-y^2)",
    "1/sqrt(x^2-y^2)",
    "1/(x*sqrt(x^2-y^2))",
    "1/sqrt(3*y^2+5*x^2)",
];

#[test]
fn inverse_square_roots_hold_for_complex_parameters() {
    for f in INV_SQRT.iter().chain(TRIG_SUBST.iter()) {
        check(f, &["2", "-2", "I", "1+I", "1-2*I", "-3+I/2"]);
    }
}

#[test]
fn numbers_keep_sages_arcsin() {
    for (f, want) in [("1/sqrt(1-x^2)", "arcsin(x)"), ("1/sqrt(4-x^2)", "arcsin(1/2*x)")] {
        assert_eq!(to_string(&integrate(&parse(f), "x").unwrap()), want, "{f}");
    }
}

#[test]
fn the_reviews_inverse_square_root_point() {
    // integrate(1/sqrt(y^4 - z^4 x^2), x) differentiated at x = 1, y = 1 - 2i, z = 5 + 2i, a regular
    // point (radicand -48 - 816i, off the principal cut): the principal-root form of the first
    // round gave the negated integrand there
    let f = parse("1/sqrt(y^4-z^4*x^2)");
    let g = integrate(&f, "x").unwrap();
    let (a, b) = (at_z(&diff(&g, "x"), "1", "1-2*I", "5+2*I"), at_z(&f, "1", "1-2*I", "5+2*I"));
    let err = (a.0 - b.0).hypot(a.1 - b.1) / b.0.hypot(b.1);
    assert!(err < 1e-12, "d/dx {} = {a:?}, integrand {b:?}", to_string(&g));
}

#[test]
fn the_audit_witness_is_sages_form() {
    // the plain root, as Sage 10.10 writes it (no abs)
    let g = integrate(&parse("1/(x^2+y^2)"), "x").unwrap();
    let s = to_string(&g);
    assert!(!s.contains("abs"), "{s}");
    let dg = diff(&g, "x");
    let v = at(&dg, "0", "I");
    assert!((v.0 + 1.0).abs() < 1e-12 && v.1.abs() < 1e-12, "{s}: {v:?}");
}

/// The primitive's own slope (F(x0 + h) - F(x0 - h))/(2 h), h = 10^-6, at a
/// regular point: a log whose argument sits on its cut there jumps by 2 pi i
/// although d/dx F is right (#8088's review).
fn slope_matches(f: &str, x0: &str, y: &str, z: &str) {
    let fx = parse(f);
    let g = integrate(&fx, "x").unwrap_or_else(|| panic!("{f}: no antiderivative"));
    let x: f64 = to_c64(&parse(x0)).unwrap().0;
    let (p, m) = (at_z(&g, &format!("{}", x + 1e-6), y, z), at_z(&g, &format!("{}", x - 1e-6), y, z));
    let s = ((p.0 - m.0) / 2e-6, (p.1 - m.1) / 2e-6);
    let b = at_z(&fx, x0, y, z);
    let err = (s.0 - b.0).hypot(s.1 - b.1) / b.0.hypot(b.1).max(1.0);
    assert!(err < 1e-6, "{f} at x = {x0}, y = {y}, z = {z}: slope of {} = {s:?}, integrand {b:?}", to_string(&g));
}

#[test]
fn log_forms_have_no_cut_at_these_regular_points() {
    // log(sqrt(x^2 + y^2)/y + x/y) was -1 at x = 0, y = -1 - i; now log(sqrt(x^2 + y^2) + x)
    slope_matches("1/sqrt(x^2+y^2)", "0", "-1-I", "0");
    slope_matches("1/sqrt(y^2*(x+5+5*I)^2-z^2)", "0", "-1", "4+4*I");
    // -1/4 y^2 log(sin t - 1) + 1/4 y^2 log(sin t + 1): one log, 1/2 y^2 log(sqrt(x^2 + y^2) + x)
    slope_matches("sqrt(x^2+y^2)", "0", "1+I", "0");
    slope_matches("sqrt(x^2+y^2)", "1/3", "-2", "0");
    slope_matches("sqrt(x^2-y^2)", "1/3", "I", "0");
}

#[test]
fn constant_only_radicals_keep_their_primitives() {
    // sqrt(cos(2)^2) is -cos(2): the positive root, abs(cos(2)), as before #3738
    for f in ["(cos(2)^2-x^2)^(3/2)", "(cos(2)^2-x^2)^(5/2)", "x^2/sqrt(cos(2)^2-x^2)"] {
        check(f, &["0"]);
    }
    let g = integrate(&parse("(cos(2)^2-x^2)^(3/2)"), "x").unwrap();
    let v = at(&g, "1/4", "0");
    assert!((v.0 - 0.0149502441892).abs() < 1e-12 && v.1.abs() < 1e-15, "{v:?}");
}

#[test]
fn a_positive_number_c_keeps_sages_arcsin_and_arcsinh() {
    // exact for every complex y when c is a positive number: no cancellation at x y = -10^8
    // and no 1/y in the derivative
    let g = integrate(&parse("1/sqrt(x^2*y^2+1)"), "x").unwrap();
    assert_eq!(to_string(&g), "arcsinh(x*y)/y");
    let v = at(&g, "1", "-100000000");
    assert!((v.0 - 1.911382792451231e-7).abs() < 1e-18 && v.1 == 0.0, "{v:?}");
    let g = integrate(&parse("1/sqrt(1-x^2*y^2)"), "x").unwrap();
    assert_eq!(to_string(&g), "arcsin(x*y)/y");
    let v = at(&diff(&g, "x"), "1", "0");
    assert!((v.0 - 1.0).abs() < 1e-15 && v.1 == 0.0, "{v:?}");
}
