// snf: ZMatrix::smith_normal_form (the SNF of the modular HNF,
// src/domains/exact_matrix.rs:L1531); its diagonal.
use serde_json::Value;
use symplex::matrix::ZMatrix;
use symplex_bench::*;

fn main() {
    let a = args();
    let inp = input(&a);
    let m = matrix(&inp["m"]);
    let (r, c) = (m.len(), m[0].len());
    let mk = || ZMatrix::from_fn(r, c, |i, j| m[i][j].clone()).unwrap();
    let (times, res) = bench(mk, |x| Ok::<_, String>(x.smith_normal_form()));
    finish(&a, times, res, |s| {
        let n = s.nrows().min(s.ncols());
        Value::from((0..n).map(|i| s.get(i, i).abs().to_string()).collect::<Vec<_>>())
    });
}
