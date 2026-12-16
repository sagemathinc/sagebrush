// fpmul: DensePoly<Fp64>::mul (Barrett reduction; schoolbook at this size,
// src/poly/modpoly.rs:L480).
use serde_json::Value;
use symplex::factor_zassenhaus::modpoly::DensePoly;
use symplex_bench::*;

fn main() {
    let a = args();
    let inp = input(&a);
    let p: u64 = inp["p"].as_str().unwrap().parse().unwrap();
    let u64s = |v: &Value| -> Vec<u64> { v.as_array().unwrap().iter().map(|c| c.as_str().unwrap().parse().unwrap()).collect() };
    let (f, g) = (u64s(&inp["a"]), u64s(&inp["b"]));
    let (times, r) = bench(
        || (DensePoly::over_prime(p, f.clone()), DensePoly::over_prime(p, g.clone())),
        |(x, y)| Ok::<_, String>(x.mul(&y)),
    );
    finish(&a, times, r, |h| Value::from(h.coeffs().iter().map(|c| c.to_string()).collect::<Vec<_>>()));
}
