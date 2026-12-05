//! Definite integrals of step-function derivatives and deltas against Sage 10.10 (tests/data/step_integrals.json:
//! the integrand, "D F" for diff(F, x), the ends, Sage's value, and the value before deltas were integrated).
//! Each row: Sage's value, or unevaluated; Sage's value wherever the earlier value was Sage's too, except the rows
//! marked "unevaluated" (Sage's value there is not the fundamental theorem's, or depends on heaviside(0)); never a
//! different value.
use sagebrush_sym::{diff::diff, integrate::definite, parse::parse, to_string};

fn same(got: &str, sage: &str) -> bool {
    if got == sage || sagebrush_sym::err::catch(|| to_string(&parse(sage))).ok().as_deref() == Some(got) {
        return true;
    }
    match (got.parse::<f64>(), sage.parse::<f64>()) {
        (Ok(u), Ok(v)) => (u - v).abs() <= 1e-9 * v.abs().max(1.0),
        _ => false,
    }
}

#[test]
fn step_integrals_as_sage() {
    sagebrush_sym::err::install_quiet_hook();
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/data/step_integrals.json");
    let rows: Vec<serde_json::Value> = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let (mut equal, mut unevaluated) = (0, 0);
    for r in &rows {
        let s = |k: &str| r[k].as_str().unwrap().to_string();
        let (f, a, b, sage) = (s("f"), s("a"), s("b"), s("sage"));
        let got = sagebrush_sym::err::catch(|| {
            let e = match f.strip_prefix("D ") { Some(g) => diff(&parse(g), "x"), None => parse(&f) };
            definite(&e, "x", &parse(&a), &parse(&b)).map(|v| to_string(&v))
        });
        let row = format!("integrate({f}, x, {a}, {b}): Sage {sage}, got {got:?}");
        let got = got.unwrap_or_else(|e| panic!("{row}: an error {e:?}"));
        match &got {
            Some(v) => {
                assert!(same(v, &sage), "{row}: a value different from Sage's");
                equal += 1;
            }
            None => {
                let must = r["master_is_sage"].as_bool().unwrap() && r.get("unevaluated").is_none();
                assert!(!must, "{row}: unevaluated, where Sage's value was given before");
                unevaluated += 1;
            }
        }
    }
    assert_eq!(rows.len(), 130);
    assert!(equal >= 85, "{equal} of {} as Sage", rows.len());
    eprintln!("{} rows: {equal} as Sage, {unevaluated} unevaluated", rows.len());
}
