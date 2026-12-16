// mfactor: factor_multivariate (Kronecker substitution, else evaluation and
// Wang-style Hensel lifting; None when both give up;
// src/poly/factor_zassenhaus.rs:L526).
use serde_json::{Value, json};
use symplex::factor_zassenhaus::factor_multivariate;
use symplex::multipoly::{GrevLex, MultiPoly};
use symplex_bench::*;

fn main() {
    let a = args();
    let inp = input(&a);
    let (n, ft) = mpoly_terms(&inp["f"]);
    let mk = || -> MultiPoly<GrevLex> { MultiPoly::from_terms(n, ft.iter().map(|(e, c)| (e.clone(), q(c))).collect()).unwrap() };
    let (times, r) = bench(mk, |x| factor_multivariate(&x).ok_or_else(|| "factor_multivariate gave up (None)".to_string()));
    finish(&a, times, r, |(content, fs)| {
        let mut content = content;
        let mut out: Vec<(u32, Value, u32)> = Vec::new();
        for (g, e) in fs {
            let terms: Vec<(Vec<u32>, Ratio<BigInt>)> = g.terms().map(|(e, c)| (e.to_vec(), c.clone())).collect();
            let coeffs: Vec<Ratio<BigInt>> = terms.iter().map(|t| t.1.clone()).collect();
            // Sign: the lexicographically largest exponent's coefficient positive.
            let mut idx: Vec<usize> = (0..terms.len()).collect();
            idx.sort_by(|&i, &j| terms[j].0.cmp(&terms[i].0));
            let sorted: Vec<Ratio<BigInt>> = idx.iter().map(|&i| coeffs[i].clone()).collect();
            let (r, w) = primitive(&sorted, false);
            for _ in 0..e {
                content = &content * &r;
            }
            let deg = terms.iter().map(|t| t.0.iter().sum::<u32>()).max().unwrap_or(0);
            if deg == 0 {
                for _ in 0..e {
                    content = &content * q(&w[0]);
                }
                continue;
            }
            let tj = terms_json(idx.iter().zip(w).map(|(&i, c)| (terms[i].0.clone(), c.to_string())).collect());
            out.push((deg, tj, e));
        }
        out.sort_by(|x, y| (x.0, x.1.to_string()).cmp(&(y.0, y.1.to_string())));
        let c = if content.is_integer() { content.to_integer().to_string() } else { content.to_string() };
        json!({"content": c, "factors": out.into_iter().map(|(_, t, e)| json!([t, e])).collect::<Vec<Value>>()})
    });
}
