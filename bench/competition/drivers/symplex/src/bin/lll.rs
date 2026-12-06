// lll40, lll80: ZMatrix::lll(delta) with delta = 99/100, exact rational
// Gram-Schmidt (src/domains/exact_matrix.rs:L1816).
use serde_json::Value;
use symplex::matrix::ZMatrix;
use symplex_bench::*;

fn main() {
    let a = args();
    let inp = input(&a);
    let m = matrix(&inp["m"]);
    let (r, c) = (m.len(), m[0].len());
    let (dn, dd) = inp["delta"].as_str().unwrap().split_once('/').unwrap();
    let delta = Ratio::new(dn.parse::<i64>().unwrap(), dd.parse::<i64>().unwrap());
    let mk = || ZMatrix::from_fn(r, c, |i, j| m[i][j].clone()).unwrap();
    let (times, res) = bench(mk, |x| x.lll(delta).map_err(|e| e.to_string()));
    finish(&a, times, res, |b| Value::from(b.rows().map(strs).collect::<Vec<_>>()));
}
