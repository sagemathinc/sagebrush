//! The three-valued zero test (zero.rs). Each identity below holds as an identity of functions (checked by hand and,
//! where Sage 10.10 decides it, against Sage's is_zero()); each expression of the second list takes a nonzero value.
use sagebrush_sym::{expr::{fun, int, mul2, sym, Fun}, parse::parse, zero::{is_zero, zero_test, Zero}};

const IDENTITIES: &[&str] = &[
    "sin(2*x) - 2*sin(x)*cos(x)",
    "cos(2*x) - cos(x)^2 + sin(x)^2",
    "cos(2*x) - 2*cos(x)^2 + 1",
    "cos(2*x) - 1 + 2*sin(x)^2",
    "sin(3*x) - 3*sin(x) + 4*sin(x)^3",
    "cos(3*x) - 4*cos(x)^3 + 3*cos(x)",
    "cos(5*x) - 16*cos(x)^5 + 20*cos(x)^3 - 5*cos(x)",
    "sin(4*x) - 4*sin(x)*cos(x)*cos(2*x)",
    "sin(10*x) - 2*sin(5*x)*cos(5*x)",
    "sin(x+y) - sin(x)*cos(y) - cos(x)*sin(y)",
    "cos(x-y) - cos(x)*cos(y) - sin(x)*sin(y)",
    "sin(x+y+z) - sin(x+y)*cos(z) - cos(x+y)*sin(z)",
    "sin(2*x+y) - 2*sin(x)*cos(x)*cos(y) - cos(2*x)*sin(y)",
    "2*sin(x)*cos(y) - sin(x+y) - sin(x-y)",
    "sin(2*(x+y)) - 2*sin(x+y)*cos(x+y)",
    "sin(x) - 2*sin(x/2)*cos(x/2)",
    "cos(x) - 1 + 2*sin(x/2)^2",
    "sin(x) - 3*sin(x/3) + 4*sin(x/3)^3",
    "cos(x/2)*sin(x/3) - (sin(5*x/6) - sin(x/6))/2",
    "tan(2*x) - 2*tan(x)/(1 - tan(x)^2)",
    "tan(x+y) - (tan(x)+tan(y))/(1 - tan(x)*tan(y))",
    "sec(x)^2 - 1 - tan(x)^2",
    "cot(x) - tan(x) - 2*cot(2*x)",
    "csc(2*x) - 1/(2*sin(x)*cos(x))",
    "tan(x/2) - sin(x)/(1 + cos(x))",
    "sin(3*x)/sin(x) - 2*cos(2*x) - 1",
    "a*sin(2*x) - 2*a*sin(x)*cos(x)",
    "(x+1)*(cos(2*x) - 2*cos(x)^2 + 1)",
    "sin(2*x*y) - 2*sin(x*y)*cos(x*y)",
    "cos(2*x^2) - 1 + 2*sin(x^2)^2",
    "cos(a*x+b)^2 - (1 + cos(2*a*x+2*b))/2",
    "sin(2*sqrt(x)) - 2*sin(sqrt(x))*cos(sqrt(x))",
    "sin(x+pi/3) - sin(x)/2 - sqrt(3)/2*cos(x)",
    "sin(x+pi/4) - (sin(x)+cos(x))/sqrt(2)",
    "sin(x+pi/7) - sin(x)*cos(pi/7) - cos(x)*sin(pi/7)",
    "sin(x) + sin(x+2*pi/3) + sin(x+4*pi/3)",
    "sin(2) - 2*sin(1)*cos(1)",
    "cos(4) - 2*cos(2)^2 + 1",
    "sin(x)^4 - (3 - 4*cos(2*x) + cos(4*x))/8",
    "sin(x)^4 + cos(x)^4 - 1 + sin(2*x)^2/2",
    "sinh(2*x) - 2*sinh(x)*cosh(x)",
    "cosh(2*x) - cosh(x)^2 - sinh(x)^2",
    "sinh(x+y) - sinh(x)*cosh(y) - cosh(x)*sinh(y)",
    "tanh(2*x) - 2*tanh(x)/(1 + tanh(x)^2)",
    "cosh(x) + sinh(x) - exp(x)",
    "exp(I*x) - cos(x) - I*sin(x)",
    "cos(x) - (exp(I*x) + exp(-I*x))/2",
    "sin(x)^2 + cos(x)^2 - 1",
    "exp(2*x) - exp(x)^2",
    "(x+1)^8 - (x^8 + 8*x^7 + 28*x^6 + 56*x^5 + 70*x^4 + 56*x^3 + 28*x^2 + 8*x + 1)",
    "log(sin(2*x)) - log(2*sin(x)*cos(x))",
    "sqrt(sin(2*x)) - sqrt(2*sin(x)*cos(x))",
    "log(cos(2*x)) - log(cos(x)^2 - sin(x)^2)",
    "x*sqrt(1 + sin(2*x)) - x*sqrt((sin(x)+cos(x))^2)",
    "sin(x-3*pi/7) - sin(x)*cos(3*pi/7) + cos(x)*sin(3*pi/7)",
    "sin(1000*x) - 2*sin(500*x)*cos(500*x)",
    "sin(2*x)/(sin(x)*cos(x)) - 2",
    "exp(x+I*pi) + exp(x)",
    "exp(x+I*pi/2) - I*exp(x)",
    "exp(x*y+I*pi) + exp(x*y)",
    "gamma(sqrt(2))*sin(2*x) - 2*gamma(sqrt(2))*sin(x)*cos(x)",
    "erf(sqrt(2))*sin(2*x) - 2*erf(sqrt(2))*sin(x)*cos(x)",
    "arctan(1/sqrt(7))*sin(2*x) - 2*arctan(1/sqrt(7))*sin(x)*cos(x)",
    "f(f(x))*sin(2*x) - 2*f(f(x))*sin(x)*cos(x)",
    "f(x,y)*sin(2*x) - 2*f(x,y)*sin(x)*cos(x)",
    "gamma(x)*sin(2*x) - 2*gamma(x)*sin(x)*cos(x)",
    // denominators proved not zero by a value at one point
    "tan(2*sqrt(x)) - 2*tan(sqrt(x))/(1 - tan(sqrt(x))^2)",
    "tanh(2*sqrt(x)) - 2*tanh(sqrt(x))/(1 + tanh(sqrt(x))^2)",
    "tan(2*x^(1/3)*y) - 2*tan(x^(1/3)*y)/(1 - tan(x^(1/3)*y)^2)",
    "tan(2*log(x)) - 2*tan(log(x))/(1 - tan(log(x))^2)",
    "tan(2*exp(x)) - 2*tan(exp(x))/(1 - tan(exp(x))^2)",
    "tan(2/x) - 2*tan(1/x)/(1 - tan(1/x)^2)",
    "sin(2*sqrt(x))/sin(sqrt(x)) - 2*cos(sqrt(x))",
    "(sin(2*x) - 2*sin(x)*cos(x))/(x + pi)",
    "(sin(2*x) - 2*sin(x)*cos(x))/sin(1)",
    "(sin(2*x) - 2*sin(x)*cos(x))/(x + sqrt(2))",
    "(sin(2*x) - 2*sin(x)*cos(x))/(sin(x) + x*log(y) - sqrt(z))",
    "tan(x+pi/4) - (tan(x)+1)/(1 - tan(x))",
    "tan(x+pi/3) - (tan(x)+sqrt(3))/(1 - sqrt(3)*tan(x))",
    "cot(x+pi/4) - (cot(x)-1)/(cot(x)+1)",
];

const NOT_ZERO: &[&str] = &[
    "sin(2*x) - 2*sin(x)*cos(x) + 1/10^50",
    "cos(2*x) - 2*cos(x)^2 + 1 + x/10^50",
    "sin(x)",
    "sin(2*x) + 2*sin(x)*cos(x)",
    "cos(3*x) - 4*cos(x)^3 + 2*cos(x)",
    "sin(x+y) - sin(x) - sin(y)",
    "cos(2*x) - 2*cos(x)^2 + 1 + a",
    "sin(x) - 2*sin(x/2)",
    "sin(x+pi/3) - sin(x)",
    "sin(2) - 2*sin(1)",
    "tan(2*x) - 2*tan(x)/(1 + tan(x)^2)",
    "cosh(x) - cos(x)",
    "sin(100*x) - 100*sin(x)",
    "exp(I*x) - cos(x) + I*sin(x)",
    "cos(10^20*x) - 1",
    "sqrt(1 - cos(x)^2) - sin(x)",
    "sqrt(x^2) - x",
    "tan(2*sqrt(x)) - 2*tan(sqrt(x))/(1 + tan(sqrt(x))^2)",
    "tan(x+pi/4) - (tan(x)+1)/(1 + tan(x))",
    "1 + 1/(x + pi)",
    "(sin(2*x) - 2*sin(x))/(x + sqrt(2))",
];

#[test]
fn identities_are_proved_zero() {
    let bad: Vec<_> = IDENTITIES.iter().map(|s| (s, zero_test(&parse(s)))).filter(|(_, z)| *z != Zero::Proved).collect();
    assert!(bad.is_empty(), "not proved zero: {bad:#?}");
}

/// Defined nowhere (0/0, 1/0, log(0) in disguise): neither zero nor nonzero, and no crash.
#[test]
fn undefined_is_not_zero() {
    const Z: &str = "(sin(2*x) - 2*sin(x)*cos(x))";
    const W: &str = "(sinh(2*x) - 2*sinh(x)*cosh(x))";
    let rows = [
        // (Z/Z itself is 1 as soon as it is built, as in Sage)
        format!("1/{Z}"),
        format!("{Z}/(cos(2*x) - 2*cos(x)^2 + 1)"),
        format!("log({Z})"),
        format!("{Z}*tan(pi/2 + {Z})"),
        format!("1/(1 + 1/{Z})"),
        format!("1 + 1/(1 + 1/{Z})"),
        format!("{W}/((exp(2*x) - exp(-2*x))/2 - 2*sinh(x)*cosh(x)) - 1"),
        format!("{W}*log({W})"),
        format!("{W}^(-1/2)*(cosh(x) + sinh(x) - exp(x))"),
        format!("f(1/{W})*{W}"),
        format!("{W}*atanh(1 + {W})"),
        format!("{W}*csc({W})"),
    ];
    for s in &rows {
        assert_eq!(sagebrush_sym::err::catch(|| zero_test(&parse(s))), Ok(Zero::Unknown), "{s}");
    }
}

/// The same, hidden inside a function's argument, a root, a logarithm or a constant; next to each kind, the ones that are
/// defined and must stay proved.
#[test]
fn definedness_is_proved_not_assumed() {
    const W: &str = "(sinh(2*x) - 2*sinh(x)*cosh(x))";
    const C: &str = "(cosh(1)^2 - sinh(1)^2)"; // 1
    const H: &str = "(sqrt(2) + sqrt(3) - sqrt(5 + 2*sqrt(6)))"; // 0
    let undefined = [
        format!("{W}*exp(1/{W})"),
        format!("exp(1/{W}) - cosh(1/{W}) - sinh(1/{W})"),
        format!("{W}*cosh(log({W}))"),
        format!("{W}*sinh(1/{W})"),
        format!("{W}*log({C}^x - 1)"),
        format!("{W}*(sqrt({C}) - 1)^(-1/2)"),
        format!("{W}*log(sinh(2*x)^(1/3)*(2*sinh(x)*cosh(x))^(-1/3) - 1)"),
        format!("{W}*log(sqrt(x)*sqrt(1/x) - 1)"),
        format!("{W}*psi(sqrt({C}) - 1)"),
        format!("{W}*log({H})"),
        format!("{W}/sqrt({H})"),
        format!("exp(x)/sqrt({H})"),
        format!("{W}*psi({H})"),
        format!("1 + {W}*{H}^(-1/2)"),
        // (values the engine holds although there is none)
        format!("{W}*arctanh(1)"),
        format!("1 + {W}*arctanh(1)"),
        format!("{W}*arccoth(1)"),
        format!("{W}*arcsec(0)"),
        format!("{W}*arccsc(0)"),
        format!("{W}*Ei(0)"),
        format!("{W}*exp_integral_e1(0)"),
        format!("{W}*elliptic_kc(1)"),
        format!("{W}*lambert_w(1, 0)"),
        format!("{W}*zetaderiv(1, 1)"),
        format!("{W}*hurwitz_zeta(1, x)"),
        format!("1 + {W}*hurwitz_zeta(1, x)"),
        format!("{W}*arctan2(x, I*x)"),
        format!("{W}*sum(1/k, k, 0, y)"),
        format!("{W}*sum(1/(k-1), k, 0, y)"),
        format!("{W}*gamma({H})"),
        format!("{W}*gamma(-1 + {H})"),
    ];
    for s in &undefined {
        assert_eq!(sagebrush_sym::err::catch(|| (is_zero(&parse(s)), zero_test(&parse(s)))), Ok((false, Zero::Unknown)), "{s}");
    }
    // (built, as the parser reads integral(...) as a symbolic function)
    let divergent = fun(Fun::Integral, vec![parse("1/x"), sym("x"), int(0), int(1)]);
    assert_eq!(zero_test(&mul2(&parse(W), &divergent)), Zero::Unknown);
    for s in [format!("{W}*log(x)"), format!("{W}*log(x + 1)"), format!("{W}/log(2)"), format!("{W}*log(cos(1) - 1)")] {
        assert_eq!(zero_test(&parse(&s)), Zero::Proved, "{s}");
    }
}

/// A denominator that is zero only after it is rewritten: no crash, and never zero, whatever stands on it. The first
/// block's denominators vanish as rational functions of the exponentials, the second's by sin^2 + cos^2 = 1, which
/// `simplify_full` finds too.
#[test]
fn hidden_zero_denominators() {
    for s in [
        "1 + 1/(sinh(x)/x + cosh(x)/x - exp(x)/x)",
        "1/(sinh(x)/x + cosh(x)/x - exp(x)/x)",
        "sin(1/(sinh(x)/x + cosh(x)/x - exp(x)/x))",
        "y/(1/(sin(x)/x) - 1/(tan(x)*cos(x)/x))",
        "1/(1/(1 + 1/x) + 1/(1 + x) - 1 + sinh(x) + cosh(x) - exp(x))",
        "sin(y)*(sinh(x)/x + cosh(x)/x - exp(x)/x)^(-3)",
        "(sin(x)^2 + cos(x)^2 - 1)/(cos(2*x) - 2*cos(x)^2 + 1)",
        "(sin(2*x) - 2*sin(x)*cos(x))/(sin(x)^2 + cos(x)^2 - 1)",
        "(sin(x)^2 + cos(x)^2 - 1)*log(cos(2*x) - 2*cos(x)^2 + 1)",
        "(sin(x)^2 + cos(x)^2 - 1)/sqrt(cos(2*x) - 2*cos(x)^2 + 1)",
        "(sin(x)^2 + cos(x)^2 - 1)/(1 + 1/(cos(2*x) - 2*cos(x)^2 + 1))",
    ] {
        assert_eq!(sagebrush_sym::err::catch(|| (is_zero(&parse(s)), zero_test(&parse(s)))), Ok((false, Zero::Unknown)), "{s}");
    }
    // zero on a half plane only, undefined on the other: not proved
    assert_eq!(zero_test(&parse("(sin(2*x) - 2*sin(x)*cos(x))/(sqrt(x^2) - x)")), Zero::Unknown);
    assert_eq!(zero_test(&parse("(sin(2*x) - 2*sin(x)*cos(x))/(sqrt(-x) - I*sqrt(x))")), Zero::Unknown);
}

/// Proportional bases under a huge power: c^p is not built.
#[test]
fn huge_powers_are_not_built() {
    for s in [
        "sin(2*x)^(10^9+1/2) - (sin(x)*cos(x))^(10^9+1/2)",
        "sin(2*x)^(2*10^6+1/2) - (sin(x)*cos(x))^(2*10^6+1/2)",
        "sin(2*x)^(y+10^9) - (sin(x)*cos(x))^(y+10^9)",
        "(10^4000*sinh(2*x)+y)^(2001/2) - (sinh(x)*cosh(x)+y/10^4000/2)^(2001/2)",
    ] {
        let t = std::time::Instant::now();
        let r = sagebrush_sym::err::catch(|| (is_zero(&parse(s)), zero_test(&parse(s))));
        assert!(matches!(r, Ok((false, Zero::Unknown))), "{s}: {r:?}");
        eprintln!("{:?} {s}", t.elapsed());
    }
}

/// Many kernels not entered, or many atoms: one work count for the whole test, so no part starts afresh for each of them.
#[test]
fn many_kernels_are_answered() {
    let p: Vec<String> = (1..=6).map(|i| format!("(1 + cosh(t{i}))")).collect();
    let roots: Vec<String> = (1..=12).map(|j| format!("sqrt({} + {j})", p.join("*"))).collect();
    let sines: Vec<String> = (1..=1000).map(|i| format!("sin({i}*x)")).collect();
    let tanhs: Vec<String> = (1..=14).map(|i| format!("tanh(x{i})")).collect();
    let factors: Vec<String> = (1..=10).map(|i| format!("(1 + sin(x{i}))")).collect();
    for s in [roots.join(" + "), sines.join(" + "), tanhs.join(" + "), factors.join("*") + " - y"] {
        let e = parse(&s);
        let t = std::time::Instant::now();
        let f = sagebrush_sym::simplify::simplify_full(&e);
        let before = t.elapsed();
        assert!(!is_zero(&e) && zero_test(&e) != Zero::Proved && !f.is_zero());
        eprintln!("simplify_full {before:?}, with both zero tests {:?}", t.elapsed());
    }
}

/// A rounded coefficient can absorb a term: nothing is proved from inexact numbers.
#[test]
fn floats_prove_nothing() {
    for s in [
        "1e20*sin(2*x) - 2e20*sin(x)*cos(x) + tan(x)*cos(x)^2",
        "1e20*cos(2*x) - 1e20*cos(x)^2 + 1e20*sin(x)^2 + tan(x)*cot(x)",
        "1.0*sin(2*x) - 2.0*sin(x)*cos(x) + 1e-20*tan(x)*cos(x)^2",
        "log(1.0*sin(2*x)) - log(2*sin(x)*cos(x))",
    ] {
        assert_eq!(zero_test(&parse(s)), Zero::Unknown, "{s}");
    }
    // is_zero() decides with exact numbers for the doubles, so no term is absorbed
    for s in [
        "1e20*sin(2*x)^2 + 1e20*cos(2*x)^2 - 1e20 + 1/(sin(x)^2 + cos(x)^2)",
        "1e20*sin(x)^2 + 1e20*cos(x)^2 - 1e20 + tan(x)*cot(x)",
        "1.0*x*(1e16*sin(x)^2 + 1e16*cos(x)^2 - 1e16 + sin(y)^2 + cos(y)^2)",
        "(x + 1.5)^(1e9) - y",
        // zero for the decimals, not for the doubles
        "sgn(0.29*x - 29) - sgn(29*x/100 - 29)",
        "sin(0.3*x) - 3*sin(0.1*x) + 4*sin(0.1*x)^3",
    ] {
        assert_eq!((is_zero(&parse(s)), zero_test(&parse(s))), (false, Zero::Unknown), "{s}");
    }
    for s in ["0.1*sin(x)^2 + 0.1*cos(x)^2 - 0.1", "0.1*sin(2*x) - 0.2*sin(x)*cos(x)", "(x^2 - 0.09)/(x - 0.3) - x - 0.3", "(x^2 - 10.889999999999999)/(x - 3.3) - x - 3.3", "9.313225746154785e-10*sin(x)^2 + cos(x)^2/2^30 - 1/2^30", "0.3*exp(x)*cosh(x) - 0.3*exp(x)*sinh(x) - 0.3", "1.0*sin(x)^2 + cos(x)^2 - 1"] {
        assert!(is_zero(&parse(s)), "{s}");
    }
}

/// No error and no long run where the answer is only "not zero" or "not known": values past the double range or the
/// integer bound, poles, and nested radicals.
#[test]
fn hard_inputs_are_answered() {
    let nest = |f: &str, n: usize| (0..n).fold("x".to_string(), |s, _| format!("{f}({s} + 1)"));
    let mut rows: Vec<String> = [
        "cosh(2000*x) - 1", "exp(2000*x) - 1", "exp(-3000*x) - y", "10^(1000*x) - y", "2^(10^7*x) - y", "gamma(11*10^8*x) - y",
        "factorial(11*10^7*x) - 1", "binomial(11*10^7*x, 5*10^6) - 1", "(-x)^(1/3) - y", "psi(11*x - 7) - y", "beta(11*x - 7, 2) - y",
        "cosh(x)^(10^9) - y", "sinh(x)^(10^7)*f(x) - y", "f(x)*sinh(x)^(10^6) - y", "sin((x + y + 1)^50) - y",
        "x^(10^6)*sin(x) - 1", "sin(10^400*x) - y", "sinh(sqrt(2) + sqrt(3)) - y",
    ].iter().map(|s| s.to_string()).collect();
    rows.extend([format!("{} - y", nest("sqrt", 40)), format!("{} - sin(y)", nest("sqrt", 40)), format!("{} - sin(y)", nest("log", 40)), format!("sqrt(sin({}) + 1) - y", nest("sin", 12))]);
    let t = std::time::Instant::now();
    for s in &rows {
        let r = sagebrush_sym::err::catch(|| (is_zero(&parse(s)), zero_test(&parse(s))));
        assert!(matches!(r, Ok((false, Zero::Nonzero | Zero::Unknown))), "{s}: {r:?}");
        eprintln!("{:?} {}", t.elapsed(), &s[..s.len().min(50)]);
    }
}

/// The status is about identities: "nonzero" needs one nonzero value only.
#[test]
fn status_has_three_values() {
    assert_eq!(zero_test(&parse("sin(x)")), Zero::Nonzero);
    assert_eq!(zero_test(&parse("sin(2*x) - 2*sin(x)*cos(x) + 1/10^50")), Zero::Nonzero);
    assert_eq!(zero_test(&parse("f(x)")), Zero::Unknown);
}

/// Past the work budget the answer is "unknown", never an error and never zero, and the same each time.
#[test]
fn budget_gives_unknown() {
    const P: &str = "(sin(3*x) + cos(5*y))^30";
    for s in [format!("{P} - f(x)"), format!("{P}*sin(2*x) - 2*{P}*sin(x)*cos(x)")] {
        assert_eq!((zero_test(&parse(&s)), zero_test(&parse(&s))), (Zero::Unknown, Zero::Unknown), "{s}");
    }
}

#[test]
fn nonzero_is_never_called_zero() {
    let bad: Vec<_> = NOT_ZERO.iter().filter(|s| is_zero(&parse(s))).collect();
    assert!(bad.is_empty(), "called zero: {bad:#?}");
}
