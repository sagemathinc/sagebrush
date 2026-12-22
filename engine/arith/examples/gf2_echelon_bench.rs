//! cargo run --release -p sagebrush-arith --example gf2_echelon_bench
//! Also runs as a wasm32-wasip1 command. Both paths start from packed rows.
use sagebrush_arith::{gf2_mat::Mat, nmod::Modulus, nmod_mat};
use std::{hint::black_box, time::Instant};

const ALLOWANCE: u64 = 1 << 24;

fn median(mut f: impl FnMut() -> usize) -> f64 {
    let mut samples = [0.0; 3];
    for sample in &mut samples {
        let start = Instant::now();
        let mut count = 0;
        loop {
            black_box(f());
            count += 1;
            if start.elapsed().as_millis() >= 20 {
                break;
            }
        }
        *sample = start.elapsed().as_secs_f64() * 1e3 / count as f64;
    }
    samples.sort_by(f64::total_cmp);
    samples[1]
}

fn main() {
    let mut s = 0x2d83_e91f_0164_753bu64;
    let mut bit = || {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        s & 1
    };
    println!("n rank old_ms packed_ms");
    for n in [64, 256, 512, 1024, 2048, 4096] {
        for r in [n, n / 2] {
            let l = Mat::pack(n, r, |i| match (i / r).cmp(&(i % r)) {
                std::cmp::Ordering::Less => 0,
                std::cmp::Ordering::Equal => 1,
                _ => bit(),
            });
            let u = Mat::pack(r, n, |i| match (i / n).cmp(&(i % n)) {
                std::cmp::Ordering::Greater => 0,
                std::cmp::Ordering::Equal => 1,
                _ => bit(),
            });
            let data = l.mul(&u, ALLOWANCE).into_words();
            let a = Mat::from_words(n, n, data.clone()).unwrap();
            let fast = median(|| {
                let mut b = Mat::from_words(n, n, data.clone()).unwrap();
                let k = b.echelon(false, ALLOWANCE).len();
                assert_eq!(k, r);
                k
            });
            let old = median(|| {
                let mut b = nmod_mat::Mat { rows: n, cols: n, m: Modulus::new(2), d: a.clone().unpack() };
                let k = b.echelon(false, true).0.len();
                assert_eq!(k, r);
                k
            });
            println!("{n} {r} {old:.6} {fast:.6}");
        }
    }
}
