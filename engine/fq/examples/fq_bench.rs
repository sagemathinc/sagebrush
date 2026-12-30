//! Nanoseconds of the operations in fields of several shapes, each chained so that nothing can be left out.
//! `cargo run --release -p sagebrush-fq --example fq_bench`
use sagebrush_fq::{Fq, ResidueField};
use std::hint::black_box;
use std::time::Instant;

fn trinomial(p: u64, f: usize, k: usize, a: u64, b: u64) -> ResidueField {
    let mut g = vec![0; f + 1];
    (g[0], g[k], g[f]) = (b, a, 1);
    ResidueField::new(p, g).unwrap()
}

fn time(n: u64, op: impl Fn(Fq) -> Fq) -> f64 {
    let start = Instant::now();
    let mut x = 1;
    for _ in 0..n {
        x = op(black_box(x));
    }
    black_box(x);
    start.elapsed().as_nanos() as f64 / n as f64
}

fn main() {
    println!("{:>22} {:>8} {:>8} {:>8} {:>8}", "q", "add", "mul", "inv", "sqrt");
    // x^2 + x + 1, x^7 + x + 1, x^63 + x + 1 modulo 2; x^2 + 1 modulo 3 and 2^32 - 5; x^7 + 2x^2 + 1 modulo 3
    for ff in [ResidueField::prime(65521), trinomial(2, 2, 1, 1, 1), trinomial(2, 7, 1, 1, 1), trinomial(2, 63, 1, 1, 1),
        trinomial(3, 2, 1, 0, 1), trinomial(3, 7, 2, 2, 1), trinomial((1 << 32) - 5, 2, 1, 0, 1)] {
        let y = ff.q() - 1;
        ff.mul(y, y);
        println!("{:>22} {:8.1} {:8.1} {:8.1} {:8.1}", ff.q(), time(1 << 20, |x| ff.add(x, y)), time(1 << 18, |x| ff.mul(x, y) ^ (x == 0) as u64),
            time(1 << 13, |x| ff.inv(ff.add(x, y)).unwrap_or(1)), time(1 << 11, |x| ff.sqrt(ff.sqr(ff.add(x, y))).unwrap()));
    }
}
