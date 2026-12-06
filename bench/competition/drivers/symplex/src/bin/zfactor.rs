// zfactor.a/b/c: factor_zassenhaus_with_content (Berlekamp-Zassenhaus with
// Cantor-Zassenhaus mod p and subset recombination capped at 400000 subsets,
// src/poly/factor_zassenhaus.rs:L179).
use serde_json::{Value, json};
use symplex::factor_zassenhaus::{Poly, factor_zassenhaus_with_content};
use symplex_bench::*;

fn main() {
    let a = args();
    let inp = input(&a);
    let f = bigs(&inp["f"]);
    let mk = || Poly::from_coeffs(f.iter().map(q).collect());
    let (times, r) = bench(mk, |x| Ok::<_, String>(factor_zassenhaus_with_content(&x)));
    finish(&a, times, r, |(content, fs)| {
        // Each factor as (rational) * (primitive integer polynomial, positive
        // leading coefficient); the rationals go into the content.
        let mut content = content;
        let mut out: Vec<(Vec<BigInt>, u32)> = Vec::new();
        for (g, e) in fs {
            let (r, w) = primitive(g.coeffs(), true);
            for _ in 0..e {
                content = &content * &r;
            }
            if w.len() <= 1 {
                for _ in 0..e {
                    content = &content * q(&w[0]);
                }
            } else {
                out.push((w, e));
            }
        }
        out.sort_by(|x, y| (x.0.len(), &x.0).cmp(&(y.0.len(), &y.0)));
        let c = if content.is_integer() { content.to_integer().to_string() } else { content.to_string() };
        json!({"content": c, "factors": out.iter().map(|(w, e)| json!([strs(w), e])).collect::<Vec<Value>>()})
    });
}
