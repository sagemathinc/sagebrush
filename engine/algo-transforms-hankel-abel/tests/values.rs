//! Every public function and output against fixed numbers: tests/values.txt, computed by check/reference.py
//! (mpmath, 30 digits, from the definitions, printed with 20 digits).
mod common;

#[test]
fn all_cases_match_the_reference() {
    let want: Vec<(&str, Vec<f64>)> = include_str!("values.txt")
        .lines()
        .filter_map(|l| l.split_once(" = "))
        .map(|(k, v)| (k, v.split_whitespace().map(|x| x.parse().unwrap()).collect()))
        .collect();
    let got = common::cases().unwrap();
    assert_eq!(got.len(), 139);
    assert_eq!(got.len(), want.len());
    for (k, g) in &got {
        let (_, w) = want.iter().find(|(kw, _)| kw == k).unwrap();
        assert_eq!(g.len(), w.len(), "{k}");
        let top = w.iter().fold(0.0_f64, |m, x| m.max(x.abs()));
        // the defect is a difference of numbers near 1; the matrix behind "inverse basex edge" is ill conditioned; "edge smooth" is 3e-6, left of an integrand of size 10
        let tol = if k == "edge smooth" { 1e-8 } else if k.starts_with("qdht defect") || k.starts_with("inverse basex edge") { 1e-10 } else { 1e-12 };
        for (i, (a, b)) in g.iter().zip(w).enumerate() {
            let size = if k == "bessel_j" || k.starts_with("abel thin") { b.abs() } else { top };
            assert!((a - b).abs() <= tol * size, "{k} [{i}]: {a:e}, reference {b:e}");
        }
    }
}
