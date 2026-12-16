//! Signed engine operations for bench/bigint/mid. Keep parsing, printing and
//! clock reads out of the inner loop, including for word-sized operations.
use num_integer::Integer;
use num_traits::{Num, ToPrimitive};
use sagebrush_bigint::{square, BigInt};
use std::hint::black_box;
use std::io::{self, BufRead};
use std::time::Instant;

fn measure<T>(batch: usize, mut f: impl FnMut() -> T) -> (f64, T) {
    let mut best = f64::INFINITY;
    let mut value = f();
    if batch != 0 {
        for _ in 0..3 {
            let start = Instant::now();
            let mut n = 0;
            loop {
                for _ in 0..batch {
                    value = black_box(f());
                }
                n += batch;
                let t = start.elapsed().as_secs_f64();
                if t >= 0.3 {
                    best = best.min(t * 1e9 / n as f64);
                    break;
                }
            }
        }
    }
    (best, value)
}

fn main() {
    for line in io::stdin().lock().lines() {
        let line = line.unwrap();
        let fields: Vec<_> = line.split_whitespace().collect();
        let [op, batch, a, b] = fields[..] else { panic!("invalid case") };
        let batch = batch.parse().unwrap();
        let a = BigInt::from_str_radix(a, 16).unwrap();
        let b = BigInt::from_str_radix(b, 16).unwrap();
        let (ns, (x, y)) = match op {
            "div" => measure(batch, || black_box(&a).div_rem(black_box(&b))),
            "word" => {
                let (u, v) = (a.to_i64().unwrap(), b.to_i64().unwrap());
                let (ns, z) = measure(batch, || {
                    let x = BigInt::from(black_box(u));
                    let y = BigInt::from(black_box(v));
                    black_box(&x * &y).to_i64().unwrap()
                });
                (ns, (BigInt::from(z), BigInt::default()))
            }
            _ => {
                let (ns, z) = match op {
                    "add" => measure(batch, || black_box(&a) + black_box(&b)),
                    "sub" => measure(batch, || black_box(&a) - black_box(&b)),
                    "mul" => measure(batch, || black_box(&a) * black_box(&b)),
                    "sqr" => measure(batch, || square(black_box(&a))),
                    _ => panic!("unknown operation"),
                };
                (ns, (z, BigInt::default()))
            }
        };
        println!("{ns:.4}\t{}\t{}", x.to_str_radix(16), y.to_str_radix(16));
    }
}
