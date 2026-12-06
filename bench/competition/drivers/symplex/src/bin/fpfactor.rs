// fpfactor: factor_mod_p (square-free, distinct-degree and equal-degree
// splitting; odd p < 2^31 only; src/poly/factor_zassenhaus.rs:L440).
use serde_json::{Value, json};
use symplex::factor_zassenhaus::{Poly, factor_mod_p};
use symplex_bench::*;

fn main() {
    let a = args();
    let inp = input(&a);
    let p: u64 = inp["p"].as_str().unwrap().parse().unwrap();
    let f = bigs(&inp["f"]);
    let mk = || Poly::from_coeffs(f.iter().map(q).collect());
    let (times, r) = bench(mk, |x| factor_mod_p(&x, p).ok_or_else(|| format!("factor_mod_p refused p = {p}")));
    finish(&a, times, r, |(_lc, fs)| {
        let mut fs = fs;
        fs.sort_by(|x, y| (x.0.len(), &x.0).cmp(&(y.0.len(), &y.0)));
        let v: Vec<Value> = fs
            .iter()
            .map(|(c, e)| json!([c.iter().map(|x| x.to_string()).collect::<Vec<_>>(), e]))
            .collect();
        json!({"factors": v})
    });
}
