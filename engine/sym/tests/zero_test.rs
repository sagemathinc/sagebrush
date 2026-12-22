//! The three-valued zero test (zero.rs). Each identity below holds as an identity of functions (checked by hand and,
//! where Sage 10.10 decides it, against Sage's is_zero()); each expression of the second list takes a nonzero value.
use sagebrush_sym::{parse::parse, zero::{is_zero, zero_test, Zero}};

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
];

#[test]
fn identities_are_proved_zero() {
    let bad: Vec<_> = IDENTITIES.iter().map(|s| (s, zero_test(&parse(s)))).filter(|(_, z)| *z != Zero::Proved).collect();
    assert!(bad.is_empty(), "not proved zero: {bad:#?}");
}

/// 0/0 and 1/0 in disguise: undefined everywhere, so not zero (and no crash).
#[test]
fn undefined_is_not_zero() {
    const Z: &str = "(sin(2*x) - 2*sin(x)*cos(x))";
    for s in [format!("{Z}/{Z}"), format!("1/{Z}"), format!("{Z}/(cos(2*x) - 2*cos(x)^2 + 1)"), format!("log({Z})"), format!("{Z}*tan(pi/2 + {Z})")] {
        let r = sagebrush_sym::err::catch(|| is_zero(&parse(&s)));
        assert_ne!(r, Ok(true), "{s}");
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
