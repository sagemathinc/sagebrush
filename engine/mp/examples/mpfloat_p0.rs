//! The CR-tier P0 timings for this crate (design/mpfloat.md): the operations
//! bench/mpfloat/profile_sage_real.py and time_mpfr.sage time, on the same
//! operands (x = sqrt(2), y = log(3), each rounded to the precision), native,
//! per operation in nanoseconds, median of 5 runs.
//!
//!   cargo run --release -p sagebrush-mp --example mpfloat_p0
use sagebrush_mp::elefun::{mpf_cos_sin, mpf_exp, mpf_log, mpf_pow};
use sagebrush_mp::mpf::{from_int, mpf_add, mpf_div, mpf_mul, mpf_sqrt, Mpf, Rnd};
use sagebrush_mp::nat::Nat;
use std::hint::black_box;
use std::time::Instant;

const PRECS: [u64; 6] = [53, 64, 113, 128, 256, 10000];

fn per_op_ns(n: u32, mut f: impl FnMut()) -> f64 {
    let mut runs = Vec::new();
    for _ in 0..5 {
        let t = Instant::now();
        for _ in 0..n {
            f();
        }
        runs.push(t.elapsed().as_nanos() as f64 / n as f64);
    }
    runs.sort_by(|a, b| a.partial_cmp(b).unwrap());
    runs[2]
}

fn main() {
    let r = Rnd::Nearest;
    let names = ["add", "mul", "div", "sqrt", "exp", "log", "sin", "pow"];
    let mut table: Vec<Vec<f64>> = vec![Vec::new(); names.len()];
    for &p in &PRECS {
        let two = from_int(0, Nat::from_u64(2), p, r);
        let three = from_int(0, Nat::from_u64(3), p, r);
        let x: Mpf = mpf_sqrt(&two, p, r);
        let y: Mpf = mpf_log(&three, p, r);
        let n = if p > 1000 { 200 } else { 20000 };
        let ops: Vec<Box<dyn Fn()>> = vec![
            Box::new(|| {
                black_box(mpf_add(&x, &y, p, r, false));
            }),
            Box::new(|| {
                black_box(mpf_mul(&x, &y, p, r));
            }),
            Box::new(|| {
                black_box(mpf_div(&x, &y, p, r));
            }),
            Box::new(|| {
                black_box(mpf_sqrt(&y, p, r));
            }),
            Box::new(|| {
                black_box(mpf_exp(&y, p, r));
            }),
            Box::new(|| {
                black_box(mpf_log(&x, p, r));
            }),
            Box::new(|| {
                black_box(mpf_cos_sin(&x, p, r, 2));
            }),
            Box::new(|| {
                black_box(mpf_pow(&x, &y, p, r));
            }),
        ];
        for (i, f) in ops.iter().enumerate() {
            table[i].push(per_op_ns(n, || f()));
        }
    }
    print!("| op |");
    for p in PRECS {
        print!(" {p} bits |");
    }
    println!();
    println!("|---|{}", "---|".repeat(PRECS.len()));
    for (i, name) in names.iter().enumerate() {
        print!("| {name} |");
        for v in &table[i] {
            print!(" {:.2} us |", v / 1000.0);
        }
        println!();
    }
}
