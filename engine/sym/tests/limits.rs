//! The limits corpus (corpus/limits.json, Maxima's answers).
use sagebrush_sym::{expr::*, limit::{limit, Dir}, parse::parse, to_string};

#[test]
fn corpus() {
    sagebrush_sym::err::install_quiet_hook();
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/corpus/limits.json");
    let cases: Vec<serde_json::Value> = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let mut same = 0;
    for c in &cases {
        let at = match c["at"].as_str().unwrap() {
            "oo" => infinity(),
            "-oo" => constant(Const::MinusInfinity),
            s => parse(s),
        };
        let dir = match c["dir"].as_str() {
            Some("plus") => Dir::Plus,
            Some("minus") => Dir::Minus,
            _ => Dir::Both,
        };
        let ours = sagebrush_sym::err::catch(|| to_string(&limit(&parse(c["in"].as_str().unwrap()), "x", &at, dir))).ok();
        let m = c["maxima"].as_str().unwrap();
        let theirs = match m {
            "+Infinity" | "-Infinity" | "Infinity" => Some(m.to_string()),
            _ => sagebrush_sym::err::catch(|| to_string(&parse(m))).ok(),
        };
        if ours.is_some() && ours == theirs {
            same += 1;
        }
    }
    assert!(same >= 61, "{} of {} limits as Sage gives them", same, cases.len());
}

/// Limits by the fastest varying part (gruntz.rs): "f; a; dir; limit". Every
/// one was refused, or did not end (sinh(x)/e^x), by L'Hopital's rule alone.
#[test]
fn by_the_fastest_part() {
    sagebrush_sym::err::install_quiet_hook();
    let cases = "sqrt(x + 1) - sqrt(x); oo; ; 0
        sqrt(x + sqrt(x)) - sqrt(x); oo; ; 1/2
        log(x + 1) - log(x); oo; ; 0
        x*(log(x + 1) - log(x)); oo; ; 1
        log(2*x + 1) - log(x); oo; ; log(2)
        x - log(x); oo; ; +Infinity
        log(1 + exp(x)) - x; oo; ; 0
        exp(x + exp(-x)) - exp(x); oo; ; 1
        exp(x + exp(-x^2)) - exp(x); oo; ; 0
        log(log(x) + log(log(x))) - log(log(x)); oo; ; 0
        log(x)*(log(log(x) + log(log(x))) - log(log(x)))/log(log(x) + log(log(log(x)))); oo; ; 1
        sinh(x)/exp(x); oo; ; 1/2
        coth(x); -oo; ; -1
        asinh(x) + log(-x); -oo; ; -log(2)
        atanh(x)/log(1 - x); 1; -; -1/2
        x + sin(x); oo; ; +Infinity
        (x*sqrt(x + 1) + sin(x))/exp(x); oo; ; 0
        2*b + 3*sin(x) - x*sqrt((x - 4)^2); oo; ; -Infinity
        3*b*x + 2*exp(x) + erf(x); oo; ; +Infinity
        b*x^2/(x + 1) - b*x + erf(x); oo; ; -b + 1
        b*x^2/(x + 1) - b*x + atan(x); oo; ; -b + 1/2*pi
        x^2/(x + 1) - x + tanh(x); oo; ; 0
        b*x/log(x) - 3*sqrt(x + 1)/(sqrt((x - 4)^2) + 3*tanh(x)); oo; ; +Infinity*b
        erf(x) - x^2 + (x^(1/3) - exp(1/x))/log(x + 1); oo; ; -Infinity
        (3/x - erf(x))*sqrt(x); oo; ; -Infinity
        (log(log(x)) - 3*log(x + 1) - sin(x)^2)/(2*exp(x)) - 2^x/(3*exp(sqrt(x))); oo; ; -Infinity
        (tan(x) + exp(1/x))/(1/sin(x) + 3*(1 + x)^30 + 2*exp(-1/x^2)); 0; -; 0
        x/(tanh(x) + 1 - gamma(1 + x)); 0; +; 1/(euler_gamma + 1)
        (sinh(x) + sin(x))/exp(x); oo; ; 1/2
        (exp(x) + sin(x))/(sinh(x) + cos(x)); oo; ; 2
        gamma(1 + x)*exp((1 + x)^10000); 0; ; e
        gamma(1 + x)*exp((1 + x)^500); 0; ; e
        (x + sin(x))/(x - sin(x)); oo; ; 1
        sqrt(x^2)/x; 0; -; -1
        sqrt(x^2 + x^3)/x; 0; -; -1
        sqrt(x^2)/x; 0; ; NaN
        (1 + 2^(1/x))/(3 + 2^(1/x)); 0; +; 1
        exp(1/x); 0; ; NaN
        gamma(x); 0; +; +Infinity
        gamma(x); -1; -; +Infinity
        x*gamma(x); 0; ; 1
        factorial(x); -1; ; Infinity
        floor(x); 2; -; 1
        ceil(x); 2; +; 3
        floor(-x^2); 0; ; -1
        (x^2 + 2)/sqrt(abs(x)); 0; ; +Infinity
        abs(x)/x^2/sin(x); 0; ; Infinity
        abs(x) - log(tan(x)); 0; ; Infinity
        (x^2 + 4/3)^(1/3)*exp(-x)*x^3; oo; ; 0
        (sqrt(y + x) - sqrt(y))/x; 0; ; 1/2/sqrt(y)
        (log(y + x) - log(y))/x; 0; ; 1/y
        x^y*exp(-x); oo; ; 0
        ((1 + x)^70 + sin(x))/x^70; oo; ; 1
        (x*erf(x) + sin(x))/x; oo; ; 1
        (x + sin(x))/(2 + x)^70; oo; ; 0
        (2 + x)^70/(x*erf(x) + sin(x)); oo; ; +Infinity
        (x^70 + sin(x))/(-2*x^2); oo; ; -Infinity
        ((1 + 1/x)^200 - 1)*x; oo; ; 200
        (1 + x)^65*gamma(x)*x; 0; ; 1
        (x + sin(x))/(x*erf(x)); oo; ; 1
        exp(-x)/(atan(1 - 4/x) + atan(x/(x - 4)) - pi/2 + exp(-x)); oo; ; 1
        exp(-x)/(atan(1/x) + atan(x) - pi/2 + exp(-x)); oo; ; 1";
    for c in cases.lines() {
        let q: Vec<&str> = c.split(';').map(str::trim).collect();
        let at = match q[1] {
            "oo" => infinity(),
            "-oo" => constant(Const::MinusInfinity),
            s => parse(s),
        };
        let dir = match q[2] {
            "+" => Dir::Plus,
            "-" => Dir::Minus,
            _ => Dir::Both,
        };
        let v = sagebrush_sym::err::catch(|| to_string(&limit(&parse(q[0]), "x", &at, dir)));
        assert_eq!(v.as_deref().unwrap_or("no limit"), q[3], "{}", c);
    }
}

/// What the method does not establish is refused, not guessed: a parameter's
/// sign, an oscillation, a function that is not real beside the point, and a
/// constant whose being 0 is not decided. Nor has 1/floor(x) or log(floor(x)) a value between 0 and 1.
#[test]
fn nothing_guessed() {
    sagebrush_sym::err::install_quiet_hook();
    for (f, at) in [("exp(y*x)", "oo"), ("y/x", "0"), ("sin(x)", "oo"), ("x*sin(x)", "oo"), ("sin(1/x)", "0"), ("(sin(10^20 + 1) - x)/abs(sin(10^20 + 1) - x)", "sin(10^20 + 1)")] {
        let at = if at == "oo" { infinity() } else { parse(at) };
        let v = sagebrush_sym::err::catch(|| to_string(&limit(&parse(f), "x", &at, Dir::Both)));
        assert!(v.is_err() || v.as_deref().ok() == Some("NaN"), "{}: {:?}", f, v);
    }
    for f in ["x/floor(x)", "x*log(floor(x))", "1/(1 + 1/floor(x))", "x^2/(1 - cos(floor(x)))", "atan(1/floor(x))*sin(x)", "(1/floor(x))^(1/x)"] {
        let v = sagebrush_sym::err::catch(|| to_string(&limit(&parse(f), "x", &zero(), Dir::Plus)));
        assert!(v.is_err(), "{}: {:?}", f, v);
    }
    // (from both sides: a value on the left alone is none)
    for f in ["x/floor(x)", "(sin(x)+(1+x)^(1/3)-1)/floor(x)", "log(abs(x))^2/floor(x)+exp(1/x)", "abs((1+x)^20-1-x*log(abs(x)))/floor(x)"] {
        let v = sagebrush_sym::err::catch(|| to_string(&limit(&parse(f), "x", &zero(), Dir::Both)));
        assert!(v.is_err(), "{}: {:?}", f, v);
    }
}

/// What the method must not decide, or decide otherwise (Sage 10.10's values):
/// a coefficient that is 0 for x > 4 alone, a constant that is I pi, a bounded
/// term with a pole at a complex point, infinities of two signs. A refusal is right too.
#[test]
fn no_wrong_leading_terms() {
    sagebrush_sym::err::install_quiet_hook();
    for (e, a, dir, want) in [
        ("exp(-x)/(sqrt((x - 4)^2) - x + 4 + exp(-x))", "oo", Dir::Both, "1"),
        ("exp(-x)/(sqrt((x - 4)^2) - x + 4 + exp(-2*x))", "oo", Dir::Both, "+Infinity"),
        ("exp(-x)/(log((x - 4)^2) - 2*log(x - 4) + exp(-x))", "oo", Dir::Both, "1"),
        ("atan(x + log(-2) - log(2)) - atan(-x + log(-2) - log(2))", "0", Dir::Plus, "pi"),
        ("atan(x + log(-2) - log(2)) - atan(-x + log(-2) - log(2))", "0", Dir::Minus, "-pi"),
        ("2^x/(-atan(x)) + (x + 2*sin(x)^2)/sqrt(x)", "oo", Dir::Both, "-Infinity"),
        ("(2^x - tanh(x))/(-atan(x)) + (sqrt((x - 4)^2) + 2*sin(x)^2)/sqrt(x)", "oo", Dir::Both, "-Infinity"),
        ("1/(x - I*pi/2) - 2*tanh(x) + sin(tanh(x))", "I*pi/2", Dir::Plus, "-Infinity"),
    ] {
        let at = if a == "oo" { infinity() } else { parse(a) };
        let got = sagebrush_sym::err::catch(|| to_string(&limit(&parse(e), "x", &at, dir))).ok();
        assert!(got.is_none() || got.as_deref() == Some(want), "{} at {}: {:?}, not {}", e, a, got, want);
        println!("{} at {}: {:?}", e, a, got);
    }
}
