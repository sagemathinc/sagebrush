// mgcd: MultiPoly::gcd (modular coprimality check, then heuristic or Brown's
// dense modular gcd, src/poly/multipoly.rs:L1444). Made primitive over Z and
// multiplied by the gcd of the inputs' contents (untimed).
use symplex::multipoly::{GrevLex, MultiPoly};
use symplex_bench::*;

fn main() {
    let a = args();
    let inp = input(&a);
    let (n, ft) = mpoly_terms(&inp["f"]);
    let (_, gt) = mpoly_terms(&inp["g"]);
    let mk = |t: &[(Vec<u32>, BigInt)]| -> MultiPoly<GrevLex> {
        MultiPoly::from_terms(n, t.iter().map(|(e, c)| (e.clone(), q(c))).collect()).unwrap()
    };
    let cf = int_content(&ft.iter().map(|t| t.1.clone()).collect::<Vec<_>>());
    let cg = int_content(&gt.iter().map(|t| t.1.clone()).collect::<Vec<_>>());
    let cont = cf.gcd(&cg);
    let (times, r) = bench(|| (mk(&ft), mk(&gt)), |(x, y)| Ok::<_, String>(MultiPoly::gcd(&x, &y)));
    finish(&a, times, r, |h| {
        // Sign: the lexicographically largest exponent's coefficient positive.
        let mut terms: Vec<(Vec<u32>, Ratio<BigInt>)> = h.terms().map(|(e, c)| (e.to_vec(), c.clone())).collect();
        terms.sort_by(|x, y| y.0.cmp(&x.0));
        let coeffs: Vec<Ratio<BigInt>> = terms.iter().map(|t| t.1.clone()).collect();
        let (_, w) = primitive(&coeffs, false);
        terms_json(terms.iter().zip(w).map(|((e, _), c)| (e.clone(), (c * &cont).to_string())).collect())
    });
}
