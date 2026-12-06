// zmul: Poly::mul (schoolbook over Q[x], src/poly/generic.rs:L195).
use serde_json::Value;
use symplex::factor_zassenhaus::Poly;
use symplex_bench::*;

fn main() {
    let a = args();
    let inp = input(&a);
    let (f, g) = (bigs(&inp["a"]), bigs(&inp["b"]));
    let mk = |c: &[BigInt]| Poly::from_coeffs(c.iter().map(q).collect());
    let (times, r) = bench(|| (mk(&f), mk(&g)), |(x, y)| Ok::<_, String>(x.mul(&y)));
    finish(&a, times, r, |p| Value::from(p.coeffs().iter().map(|c| c.to_integer().to_string()).collect::<Vec<_>>()));
}
