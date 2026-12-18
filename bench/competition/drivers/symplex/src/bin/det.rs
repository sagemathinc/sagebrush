// det: ZMatrix::det, Bareiss with i64 -> i128 -> 256-bit -> BigInt cells
// (src/domains/exact_matrix.rs:L1087).
use serde_json::Value;
use symplex::matrix::ZMatrix;
use symplex_bench::*;

fn main() {
    let a = args();
    let inp = input(&a);
    let m = matrix(&inp["m"]);
    let (r, c) = (m.len(), m[0].len());
    let mk = || ZMatrix::from_fn(r, c, |i, j| m[i][j].clone()).unwrap();
    let (times, res) = bench(mk, |x| x.det().map_err(|e| e.to_string()));
    finish(&a, times, res, |d| Value::from(d.to_string()));
}
