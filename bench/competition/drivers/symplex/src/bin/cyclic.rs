// cyclic5, cyclic6: try_groebner_basis over Q in grevlex (Buchberger with
// Gebauer-Moller; a fixed work budget of about 5 s, after which it refuses
// with BudgetExhausted; src/poly/groebner.rs:L125).
use serde_json::Value;
use symplex::groebner::try_groebner_basis;
use symplex::multipoly::{GrevLex, MultiPoly};
use symplex_bench::*;

fn cyclic(n: usize) -> Vec<MultiPoly<GrevLex>> {
    let x: Vec<MultiPoly<GrevLex>> = (0..n).map(|i| MultiPoly::var(n, i)).collect();
    let mut eqs: Vec<MultiPoly<GrevLex>> = (1..n)
        .map(|d| {
            (0..n).fold(MultiPoly::zero(n), |acc, i| {
                acc.add(&(0..d).fold(MultiPoly::from_int(n, 1), |m, j| m.mul(&x[(i + j) % n])))
            })
        })
        .collect();
    eqs.push(x.iter().fold(MultiPoly::from_int(n, 1), |a, b| a.mul(b)).sub(&MultiPoly::from_int(n, 1)));
    eqs
}

fn main() {
    let a = args();
    let inp = input(&a);
    let n = inp["n"].as_u64().unwrap() as usize;
    let (times, r) = bench(|| cyclic(n), |eqs| try_groebner_basis(&eqs).map_err(|e| format!("refused: {e}")));
    finish(&a, times, r, |gb| {
        Value::from(
            gb.iter()
                .map(|g| terms_json(g.terms().map(|(e, c)| (e.to_vec(), c.to_string())).collect()))
                .collect::<Vec<_>>(),
        )
    });
}
