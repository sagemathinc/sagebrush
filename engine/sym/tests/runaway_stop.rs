//! Runs that ran past Stop, or past any time: n() of an expression reaching erf(0), and integrals whose search
//! built a sum over the product of equal denominators. In its own test binary: the Stop request is process-wide.
use sagebrush_sym::{integrate::integrate, parse::parse, to_string};

static SERIAL: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn serial() -> std::sync::MutexGuard<'static, ()> {
    SERIAL.lock().unwrap_or_else(|e| e.into_inner())
}

// erf(0) is 0, of 0's sign (its series never met its stopping test there)
#[test]
fn erf_at_zero() {
    let _g = serial();
    assert_eq!(sagebrush_sym::func::erf(0.0), 0.0);
    assert!(sagebrush_sym::func::erf(-0.0).is_sign_negative());
    assert!((sagebrush_sym::func::erf(0.5) - 0.520_499_877_813_046_5).abs() < 1e-15);
}

// the requests that hung (n of erf(arg(c e)), erf(imag_part(e)), ...) answer, typed
#[test]
fn n_of_erf_answers() {
    let _g = serial();
    sagebrush_sym::err::install_quiet_hook();
    for req in [
        "n\u{1f}F3:erf1{F3:arg1{M2{f402c460ef6568b82;}{ce}}}",
        "n\u{1f}F9:real_part1{F3:log1{F3:erf1{F9:imag_part1{ce}}}}",
        "n\u{1f}M3{n2/1;}{P{f1a56e1fc2f8f359;}{F8:binomial2{n10000000000000000000000/1;}{cp}}}{F3:erf1{F3:arg1{ce}}}",
        "n\u{1f}F6:arctan1{F3:erf1{F9:imag_part1{c+}}}",
        "n\u{1f}F3:sgn1{M2{F3:erf1{F3:arg1{ce}}}{F4:@max2{n1/2;}{F4:@max2{f0;}{n0/1;}}}}",
        "n\u{1f}P{F3:erf1{F3:arg1{F4:cosh1{c+}}}}{F4:@min2{c-}{z0/1;1/1;}}"
    ] {
        let r = sagebrush_sym::api::call(req);
        assert!(r.starts_with("ok\u{1f}") || r.starts_with("err\u{1f}ValueError\u{1f}"), "{req:?}: {r:?}");
    }
}

// a Stop requested before the series: the next poll unwinds it
#[test]
fn erf_series_polls_stop() {
    let _g = serial();
    sagebrush_interrupt::clear();
    sagebrush_interrupt::request();
    let r = sagebrush_interrupt::catch(|| sagebrush_sym::func::erf(0.5));
    sagebrush_interrupt::clear();
    assert!(r.is_err(), "erf's series ran past a Stop: {r:?}");
}

// unevaluated, as Sage leaves them, at once (asin(atan2(-1, sqrt(x))/x) ran for minutes and overflowed the wasm stack)
#[test]
fn integrals_that_expanded_without_end() {
    let _g = serial();
    sagebrush_sym::err::install_quiet_hook();
    for f in ["asin(atan2(-1,sqrt(x))/x)", "asin(atan(x)/x)", "asin(atan2(-1,x)/x)"] {
        let r = sagebrush_sym::err::catch(|| integrate(&parse(f), "x")).ok().flatten();
        assert!(r.is_none(), "integrate({f}, x) = {}", r.map(|e| to_string(&e)).unwrap_or_default());
    }
}

// terms over the same denominator are added over it once, not over its power
#[test]
fn together_takes_the_lcm() {
    let _g = serial();
    let s = parse("x^2 + y + 1");
    let e = parse("1/(x^2 + y + 1) + 2*x/(x^2 + y + 1) + y/(x^2 + y + 1)^2 + 1/(2*x) + 1/(3*x)");
    let (_, d) = sagebrush_sym::simplify::together(&e);
    let want = sagebrush_sym::expr::mul(vec![sagebrush_sym::expr::int(6), sagebrush_sym::expr::pow(&s, &sagebrush_sym::expr::int(2)), parse("x")]);
    assert_eq!(to_string(&sagebrush_sym::expand::expand(&d)), to_string(&sagebrush_sym::expand::expand(&want)), "denominator {}", to_string(&d));
    // (and n/d is the sum: at a point)
    let (n, d) = sagebrush_sym::simplify::together(&e);
    let at = |s: &str| match s { "x" => Some((0.3, 0.0)), "y" => Some((0.7, 0.0)), _ => None };
    let v = |f: &sagebrush_sym::expr::Expr| sagebrush_sym::eval::to_c64_env(f, &at).unwrap().0;
    assert!((v(&n) / v(&d) - v(&e)).abs() < 1e-12 * v(&e).abs(), "{} / {} is not the sum", to_string(&n), to_string(&d));
}
