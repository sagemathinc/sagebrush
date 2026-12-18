// zgcd: Poly::gcd, the monic gcd over Q (src/poly/generic.rs:L633; subresultant
// PRS or Brown's modular gcd by size). Made primitive over Z with a positive
// leading coefficient and multiplied by the gcd of the contents (untimed).
use serde_json::Value;
use symplex::factor_zassenhaus::Poly;
use symplex_bench::*;

fn main() {
    let a = args();
    let inp = input(&a);
    let (f, g) = (bigs(&inp["f"]), bigs(&inp["g"]));
    let mk = |c: &[BigInt]| Poly::from_coeffs(c.iter().map(q).collect());
    let (times, r) = bench(|| (mk(&f), mk(&g)), |(x, y)| Ok::<_, String>(Poly::gcd(&x, &y)));
    let cont = int_content(&f).gcd(&int_content(&g));
    finish(&a, times, r, |p| {
        let (_, w) = primitive(p.coeffs(), true);
        Value::from(w.iter().map(|c| (c * &cont).to_string()).collect::<Vec<_>>())
    });
}
