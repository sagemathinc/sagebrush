//! Times of division, dashu's against Newton's reciprocal, 2n by n bits and
//! unbalanced: where NEWTON_DIV_BITS comes from.
#[cfg(not(feature = "num-backend"))]
use dashu_base::DivRem;
#[cfg(not(feature = "num-backend"))]
use dashu_int::UBig;
#[cfg(not(feature = "num-backend"))]
use std::{hint::black_box, time::Instant};
#[cfg(feature = "num-backend")]
fn main() {}
#[cfg(not(feature = "num-backend"))]
fn main() {
    let mut s = 0x2545_F491_4F6C_DD1Du64;
    let mut random = |bits: usize| {
        let w: Vec<u8> = (0..bits / 8).map(|_| { s ^= s << 13; s ^= s >> 7; s ^= s << 17; (s >> 32) as u8 | 1 }).collect();
        UBig::from_le_bytes(&w)
    };
    fn t(mut f: impl FnMut()) -> f64 {
        f();
        let mut best = f64::INFINITY;
        let t0 = Instant::now();
        while t0.elapsed().as_secs_f64() < 0.25 {
            let t = Instant::now();
            f();
            best = best.min(t.elapsed().as_secs_f64());
        }
        best * 1e3
    }
    println!("quotient_bits\tdivisor_bits\tdashu_ms\tnewton_ms\tratio");
    for e in 16..=22 {
        for m in [4usize, 5, 6, 7] {
            let n = (1usize << e) * m / 4;
            for (lq, ld) in [(n, n), (n / 4, n), (n, n / 4)] {
                if lq.min(ld) < 1 << 15 || (m != 4 && lq != ld) { continue; }
                let (a, d) = (random(lq + ld), random(ld));
                let x = t(|| { black_box((&a).div_rem(&d)); });
                let y = t(|| { black_box(sagebrush_bigint::newton::div_rem(&a, &d)); });
                println!("{lq}\t{ld}\t{x:.4}\t{y:.4}\t{:.2}", y / x);
            }
        }
    }
}
