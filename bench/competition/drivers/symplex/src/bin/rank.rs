// rank: QMatrix::rank (rows scaled to integers, fraction-free Gauss-Jordan,
// src/domains/exact_matrix.rs:L2163); the QMatrix is made from a ZMatrix, untimed.
use serde_json::Value;
use symplex::matrix::{QMatrix, ZMatrix};
use symplex_bench::*;

fn main() {
    let a = args();
    let inp = input(&a);
    let m = matrix(&inp["m"]);
    let (r, c) = (m.len(), m[0].len());
    let mk = || QMatrix::from(ZMatrix::from_fn(r, c, |i, j| m[i][j].clone()).unwrap());
    let (times, res) = bench(mk, |x| Ok::<_, String>(x.rank()));
    finish(&a, times, res, |k| Value::from(k as u64));
}
