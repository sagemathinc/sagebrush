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
        x^y*exp(-x); oo; ; 0";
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
/// constant whose being 0 is not decided.
#[test]
fn nothing_guessed() {
    sagebrush_sym::err::install_quiet_hook();
    for (f, at) in [("exp(y*x)", "oo"), ("y/x", "0"), ("sin(x)", "oo"), ("x*sin(x)", "oo"), ("sin(1/x)", "0"), ("(sin(10^20 + 1) - x)/abs(sin(10^20 + 1) - x)", "sin(10^20 + 1)")] {
        let at = if at == "oo" { infinity() } else { parse(at) };
        let v = sagebrush_sym::err::catch(|| to_string(&limit(&parse(f), "x", &at, Dir::Both)));
        assert!(v.is_err() || v.as_deref().ok() == Some("NaN"), "{}: {:?}", f, v);
    }
}
