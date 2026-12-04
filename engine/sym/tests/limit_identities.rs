//! Limits of sums whose terms have no limit apart but do together, through sin(u)^2 + cos(u)^2 = 1. Expected values
//! are Sage 10.10's; where Sage has no value (ind, und, an error), or where the identity is not tried, the limit is
//! refused, and quickly.
use std::time::{Duration, Instant};

use sagebrush_sym::{limit::{limit, Dir}, parse::parse, to_string};

const S: &str = "sin(x)^2 + cos(x)^2";
// (identically zero)
const D: &str = "sin(x)^2 + (cos(x)-1)*(cos(x)+1)";
const U: &str = "log(sin(x)^2 + cos(x)^2 - 1) + sin(x)^16*cos(x)^16*sin(2*x)^16*cos(2*x)^16";

fn run(f: &str, a: &str) -> (Result<String, String>, Duration) {
    let (pf, pa) = (parse(f), parse(a));
    let t = Instant::now();
    let r = sagebrush_sym::err::catch(|| limit(&pf, "x", &pa, Dir::Both));
    (r.map(|e| to_string(&e)).map_err(|e| format!("{e:?}")), t.elapsed())
}

#[test]
fn trig_identity_limits() {
    sagebrush_sym::err::install_quiet_hook();
    let rows: Vec<(String, &str, &str)> = vec![
        (S.to_string(), "+Infinity", "1"),
        (S.to_string(), "-Infinity", "1"),
        (format!("{S} + 1/x"), "+Infinity", "1"),
        ("3*sin(2*x)^2 + 3*cos(2*x)^2 - 1".to_string(), "+Infinity", "2"),
        (format!("{S} + y^3"), "+Infinity", "y^3 + 1"),
        (format!("{S} + y^5"), "+Infinity", "y^5 + 1"),
        (format!("{S} + y^16"), "+Infinity", "y^16 + 1"),
        (format!("{S} + y^2"), "+Infinity", "y^2 + 1"),
        (format!("{S} + 1/x^3"), "+Infinity", "1"),
        (format!("{S} + 1/x^3"), "-Infinity", "1"),
        (format!("{S} + exp(-x)"), "+Infinity", "1"),
        (format!("{S} + sqrt(x)/x"), "+Infinity", "1"),
        (format!("{S} + x"), "+Infinity", "+Infinity"),
        (format!("x*({S})"), "+Infinity", "+Infinity"),
        (format!("{S} + sin(y)^4"), "+Infinity", "sin(y)^4 + 1"),
        (format!("{S} + 1/(x*sin(x)^2 + x*cos(x)^2)"), "+Infinity", "1"),
        (format!("{S} + sin(x)^2*cos(x)^2 - sin(x)^2*cos(x)^2"), "+Infinity", "1"),
        ("2*sin(x)^2 + 2*cos(x)^2".to_string(), "+Infinity", "2"),
        ("cos(x)^2 - 1 + sin(x)^2".to_string(), "+Infinity", "0"),
        ("sin(2*x)^2 + cos(2*x)^2".to_string(), "+Infinity", "1"),
        ("sin(x+1)^2 + cos(x+1)^2".to_string(), "+Infinity", "1"),
        ("sin(x)^2 + 5*cos(x)^2 - 4*cos(x)^2".to_string(), "+Infinity", "1"),
        ("sin(x)^2/2 + cos(x)^2/2".to_string(), "+Infinity", "1/2"),
        // (pairs of a plain argument: polynomials, sin, cos and exp of x)
        ("sin(x+sin(x))^2 + cos(x+sin(x))^2".to_string(), "+Infinity", "1"),
        ("sin(exp(x))^2 + cos(exp(x))^2".to_string(), "-Infinity", "1"),
        ("sin(x^2+1)^2 + cos(x^2+1)^2".to_string(), "-Infinity", "1"),
        (format!("sin({S})^2 + cos({S})^2"), "+Infinity", "cos(1)^2 + sin(1)^2"),
        ("sin(1/(x+1))^2 + cos(1/(x+1))^2".to_string(), "+Infinity", "1"),
    ];
    for (f, a, want) in &rows {
        let (r, dt) = run(f, a);
        assert_eq!(r.as_deref().ok(), Some(*want), "limit({f}, x={a})");
        assert!(dt < Duration::from_secs(1), "limit({f}, x={a}) took {dt:?}");
    }
}

/// Sage's ind, und or error, or a shape the identity is not tried on: refused, as without it, in under a second.
#[test]
fn refusals_are_quick() {
    sagebrush_sym::err::install_quiet_hook();
    let mut rows: Vec<(String, &str)> = vec![
        ("sin(x) + cos(x)".into(), "+Infinity"),
        // (a denominator that is, or the identity makes, zero: Sage's RuntimeError)
        (format!("{S} + 1/({S} - 1)"), "+Infinity"),
        (format!("{S} + 1/({S} - 1)^2"), "+Infinity"),
        (format!("{S} + ({S} - 1)^(-x)"), "+Infinity"),
        (format!("{S} + ({S} - 1)^(-pi)"), "+Infinity"),
        // (large powers, of trigonometric functions, sums and symbols)
        ("sin(x)^8192 + cos(x)^2".into(), "+Infinity"),
        ("sin(x) + (1+y)^(-9223372036854775808)".into(), "+Infinity"),
        ("sin(x) + (1+u1+u2+u3+u4+u5+u6+u7+u8)^16".into(), "-Infinity"),
        ("sin(x) + (1+y)^990".into(), "-Infinity"),
        ("sin(x) + (1+sin(y))^900".into(), "-Infinity"),
        // (Sage's ind or und: no identity that makes the sum converge)
        ("sin(x)^4 + 2*sin(x)^2*cos(x)^2 + cos(x)^4".into(), "+Infinity"),
        ("sin(x)^4 + 2*sin(x)^2*cos(x)^2 + cos(x)^4".into(), "-Infinity"),
        ("sin(x)^2 + cos(x)^4 + sin(x)^2*cos(x)^2".into(), "+Infinity"),
        ("tan(x)^2 - sec(x)^2".into(), "+Infinity"),
        ("1 + tan(x)^2 - sec(x)^2".into(), "+Infinity"),
        (format!("{S} + tan(x)^2 - sec(x)^2"), "+Infinity"),
        ("sin(x)^3 + cos(x)^2".into(), "+Infinity"),
        (format!("{S} + sin(x)"), "+Infinity"),
        ("cos(x)^16 + sin(x)^2".into(), "+Infinity"),
        ("cos(x)^16 + sin(x)^16".into(), "+Infinity"),
        // (a pair whose argument is undefined everywhere, 1/0 or log(0) in disguise: Sage's RuntimeError)
        (format!("sin(1/({D}))^2 + cos(1/({D}))^2"), "+Infinity"),
        (format!("{S} + sin(1/({D}))^2 + cos(1/({D}))^2"), "+Infinity"),
        (format!("sin({U})^2 + cos({U})^2"), "+Infinity"),
        ("sin(x/(x+1))^2 + cos(x/(x+1))^2 + sin(x)".into(), "+Infinity"),
        // (an argument not plain, though defined on a half-line: not rewritten, master's refusal)
        ("sin(log(x))^2 + cos(log(x))^2".into(), "+Infinity"),
        ("sin(tan(x))^2 + cos(tan(x))^2".into(), "+Infinity"),
    ];
    // (neighbours: Sage's ind, or a value through a power the identity is not tried past; sin(x) + (1+y)^1000 is
    // left out, as slow without the identity as with it)
    for k in ["3", "5", "17", "100"] {
        rows.push((format!("sin(x) + (1+y)^{k}"), "+Infinity"));
    }
    for k in ["3", "5", "17", "100", "1000"] {
        rows.push((format!("sin(x)^{k} + cos(x)^2"), "-Infinity"));
        rows.push((format!("{S} + (1+y)^{k}"), "-Infinity"));
    }
    for k in ["17", "100", "1000"] {
        rows.push((format!("{S} + y^{k}"), "+Infinity"));
    }
    for (f, a) in &rows {
        let (r, dt) = run(f, a);
        assert!(r.is_err(), "limit({f}, x={a}) = {r:?}");
        assert!(dt < Duration::from_secs(1), "limit({f}, x={a}) took {dt:?}");
    }
}
