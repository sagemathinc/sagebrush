//! What every problem's binary shares: the command line, reading the input,
//! the timing rule and writing the answer, in the format of ../../README.md.
//!
//!     target/release/<family> INPUTS_DIR OUT_JSON ID
//!
//! Timing: the call alone, between two `Instant::now()`, the input built
//! afresh before each run; the minimum of 3 runs, 1 when the first takes over
//! 10 s, none after the runs add up to 300 s; a first run over 300 s is a
//! timeout. Symplex spawns no threads.
//!
//! Untested until the VM run: written against the sources at the pinned
//! commit (e70d9464f417) without compiling.

use serde_json::{Value, json};
use std::hint::black_box;
use std::time::Instant;

pub use symplex::num_bigint::BigInt;
pub use symplex::num_integer::Integer;
pub use symplex::num_rational::Ratio;
pub use symplex::num_traits::{One, Signed, Zero};

pub const CAP: f64 = 300.0;
pub const SLOW: f64 = 10.0;
pub const VERSION: &str = "symplex 0.60.1 (e70d9464f417)";

pub struct Args {
    pub indir: String,
    pub out: String,
    pub id: String,
}

pub fn args() -> Args {
    let a: Vec<String> = std::env::args().collect();
    if a.len() != 4 {
        eprintln!("usage: {} INPUTS_DIR OUT_JSON ID", a[0]);
        std::process::exit(2);
    }
    Args { indir: a[1].clone(), out: a[2].clone(), id: a[3].clone() }
}

pub fn input(a: &Args) -> Value {
    let path = format!("{}/{}.json", a.indir, a.id);
    let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{path}: {e}"));
    serde_json::from_str(&text).expect("input JSON")
}

pub fn big(v: &Value) -> BigInt {
    v.as_str().expect("a decimal string").parse().expect("an integer")
}

pub fn bigs(v: &Value) -> Vec<BigInt> {
    v.as_array().expect("a list").iter().map(big).collect()
}

pub fn matrix(v: &Value) -> Vec<Vec<BigInt>> {
    v.as_array().expect("rows").iter().map(bigs).collect()
}

pub fn q(n: &BigInt) -> Ratio<BigInt> {
    Ratio::from_integer(n.clone())
}

/// Times `run(setup())`; returns the run times and the last answer, or the
/// times so far and "timeout" when one run passed the cap.
pub fn bench<A, R>(mut setup: impl FnMut() -> A, mut run: impl FnMut(A) -> R) -> (Vec<f64>, Option<R>) {
    let mut times = Vec::new();
    let mut total = 0.0;
    let mut last = None;
    loop {
        let x = setup();
        let t0 = Instant::now();
        let r = black_box(run(black_box(x)));
        let dt = t0.elapsed().as_secs_f64();
        times.push(dt);
        total += dt;
        if dt > CAP {
            return (times, None);
        }
        last = Some(r);
        if times.len() >= 3 || times[0] > SLOW || total > CAP {
            break;
        }
    }
    (times, last)
}

fn write(a: &Args, r: Value) {
    let doc = json!({"system": "symplex", "version": VERSION, "results": {a.id.clone(): r}});
    std::fs::write(&a.out, serde_json::to_string(&doc).unwrap()).expect("write OUT_JSON");
}

pub fn min(times: &[f64]) -> f64 {
    times.iter().cloned().fold(f64::INFINITY, f64::min)
}

/// Writes the answer of a run that may have failed (`Err` = not supported).
pub fn finish<T>(a: &Args, times: Vec<f64>, r: Option<Result<T, String>>, canon: impl FnOnce(T) -> Value) {
    let v = match r {
        None => json!({"status": "timeout", "time": times.last(), "times": times,
                       "error": format!("one run took over {CAP} s")}),
        Some(Err(e)) => json!({"status": "not supported", "times": times, "error": e}),
        Some(Ok(x)) => json!({"status": "ok", "time": min(&times), "times": times, "output": canon(x)}),
    };
    write(a, v);
}

pub fn not_supported(a: &Args, why: &str) {
    write(a, json!({"status": "not supported", "error": why}));
}

pub fn strs(v: &[BigInt]) -> Value {
    Value::from(v.iter().map(|c| c.to_string()).collect::<Vec<_>>())
}

/// A rational vector v as (r, w) with v = r * w, w a primitive integer vector
/// whose leading entry is positive (the last nonzero entry when `lead_last`,
/// as for ascending coefficients, else the first).
pub fn primitive(v: &[Ratio<BigInt>], lead_last: bool) -> (Ratio<BigInt>, Vec<BigInt>) {
    let mut den = BigInt::one();
    for c in v {
        den = den.lcm(c.denom());
    }
    let w: Vec<BigInt> = v.iter().map(|c| (c * Ratio::from_integer(den.clone())).to_integer()).collect();
    let mut g = BigInt::zero();
    for c in &w {
        g = g.gcd(c);
    }
    if g.is_zero() {
        return (Ratio::zero(), w);
    }
    let lead = if lead_last { w.iter().rev().find(|c| !c.is_zero()) } else { w.iter().find(|c| !c.is_zero()) };
    if lead.map(|c| c.is_negative()).unwrap_or(false) {
        g = -g;
    }
    let w: Vec<BigInt> = w.iter().map(|c| c / &g).collect();
    (Ratio::new(g, den), w)
}

pub fn int_content(v: &[BigInt]) -> BigInt {
    v.iter().fold(BigInt::zero(), |g, c| g.gcd(c))
}

/// Multivariate input: (number of variables, [(exponents, coefficient)]).
pub fn mpoly_terms(v: &Value) -> (usize, Vec<(Vec<u32>, BigInt)>) {
    let n = v["vars"].as_array().unwrap().len();
    let terms = v["terms"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| {
            let e = t[0].as_array().unwrap().iter().map(|k| k.as_u64().unwrap() as u32).collect();
            (e, big(&t[1]))
        })
        .collect();
    (n, terms)
}

/// Terms as [[exponents, "coefficient"], ...], exponents descending lexicographically.
pub fn terms_json(mut t: Vec<(Vec<u32>, String)>) -> Value {
    t.sort_by(|a, b| b.0.cmp(&a.0));
    Value::from(t.into_iter().map(|(e, c)| json!([e, c])).collect::<Vec<_>>())
}
