//! The big-integer products p(n) by HRR leans on: our BigInt multiply and
//! square at the sizes of the first terms (min of 5).
use sagebrush_bigint::BigInt;
use std::time::Instant;

fn main() {
    for bits in [12_000u64, 37_000, 117_000, 185_000, 370_000, 1_170_000] {
        // a pseudo-random odd number of the given size
        let mut x = BigInt::from(0x9e37_79b9_7f4a_7c15u64);
        while x.bits() < bits {
            x = &x * &x + BigInt::from(0x2545_f491_4f6c_dd1du64);
        }
        let x = &x >> (x.bits() - bits);
        let y = &x + BigInt::from(12345);
        let mut best = (f64::INFINITY, f64::INFINITY);
        for _ in 0..5 {
            let t = Instant::now();
            let p = &x * &y;
            best.0 = best.0.min(t.elapsed().as_secs_f64());
            let t = Instant::now();
            let q = &x * &x;
            best.1 = best.1.min(t.elapsed().as_secs_f64());
            drop((p, q));
        }
        println!("{{\"bits\": {bits}, \"mul_ms\": {:.4}, \"sqr_ms\": {:.4}}}", best.0 * 1e3, best.1 * 1e3);
    }
}
