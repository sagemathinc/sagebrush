// factorint: ntheory::factorint (trial division, Pollard-Brent rho, ECM;
// src/domains/ntheory.rs:L1428).
use serde_json::{Value, json};
use symplex::ntheory::factorint;
use symplex_bench::*;

fn main() {
    let a = args();
    let inp = input(&a);
    let n = big(&inp["n"]);
    let (times, r) = bench(|| n.clone(), |m| Ok::<_, String>(factorint(m)));
    finish(&a, times, r, |mut fs| {
        fs.sort();
        Value::from(fs.iter().map(|(p, e)| json!([p.to_string(), e])).collect::<Vec<_>>())
    });
}
