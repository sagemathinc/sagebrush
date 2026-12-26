//! cargo run --release -p sagebrush-arith --example gf2_bench
//! Also runs as a wasm32-wasip1 command. Packing is outside the timer.
use sagebrush_arith::gf2_mat::Mat;
use std::{hint::black_box, time::Instant};

fn time(mut f: impl FnMut() -> Mat) -> f64 {
    let mut samples = [0.0; 5];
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
    samples[2]
}

fn main() {
    let mut s = 0x2d83_e91f_0164_753bu64;
    println!("n naive_ms m4rm_ms");
    for n in [8, 16, 32, 48, 64, 96, 128, 192, 256, 512, 1024, 2048, 4096] {
        let mut matrix = || {
            Mat::pack(n, n, |_| {
                s ^= s << 13;
                s ^= s >> 7;
                s ^= s << 17;
                s & 1
            })
        };
        let (a, b) = (matrix(), matrix());
        assert_eq!(a.mul_naive(&b), a.mul_m4rm(&b));
        let naive = time(|| a.mul_naive(&b));
        let fast = time(|| a.mul_m4rm(&b));
        println!("{n} {naive:.6} {fast:.6}");
    }
}
