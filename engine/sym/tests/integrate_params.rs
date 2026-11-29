//! Antiderivatives with a free parameter hold for every value of it, complex
//! ones included (Codex EN05-p2): the parameters are not assumed real.  Each
//! integral of a rational quadratic or an inverse square root of a quadratic
//! is differentiated and compared with the integrand at x = 1/3 and 2/7 for
//! y in {2, -2, i, 1 + i} (the audit's points).  integrate(1/(x^2+y^2), x)
//! was arctan(x/abs(y))/abs(y), whose derivative at x = 0, y = i is 1 where
//! the integrand is -1; Sage 10.10 gives arctan(x/y)/y.
use sagebrush_sym::{diff::diff, eval::to_c64, expr::subs, integrate::integrate, parse::parse, to_string};

const CASES: [&str; 14] = [
    "1/(x^2+y^2)",
    "1/(x^2-y^2)",
    "1/(y^2*x^2+1)",
    "1/(x^2+2*x+y^2+1)",
    "1/(x^2+4*y^2)",
    "1/(x^2+y^4)",
    "1/(x^2-4*y^2)",
    "1/sqrt(y^2-x^2)",
    "1/sqrt(x^2+y^2)",
    "1/sqrt(x^2*y^2-1)",
    "1/sqrt(1-x^2*y^2)",
    "1/sqrt(x^2*y^2+1)",
    "1/sqrt(4*y^2-x^2)",
    "1/sqrt(y^4-x^2)",
];

fn at(e: &sagebrush_sym::Expr, x: &str, y: &str) -> (f64, f64) {
    let r = subs(e, &[(parse("x"), parse(x)), (parse("y"), parse(y))]);
    to_c64(&r).unwrap_or_else(|| panic!("no value at x = {x}, y = {y}: {}", to_string(&r)))
}

#[test]
fn antiderivatives_hold_for_complex_parameters() {
    for f in CASES {
        let fx = parse(f);
        let g = integrate(&fx, "x").unwrap_or_else(|| panic!("{f}: no antiderivative"));
        let dg = diff(&g, "x");
        for y in ["2", "-2", "I", "1+I"] {
            for x in ["1/3", "2/7"] {
                let (a, b) = (at(&dg, x, y), at(&fx, x, y));
                let scale = b.0.hypot(b.1).max(1.0);
                let err = (a.0 - b.0).hypot(a.1 - b.1) / scale;
                assert!(err < 1e-12, "{f} at x = {x}, y = {y}: d/dx {} = {a:?}, integrand {b:?}", to_string(&g));
            }
        }
    }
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
