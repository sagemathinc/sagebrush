//! Times of division, dashu's against Newton's reciprocal, 2n by n bits and
//! unbalanced: where newton_route comes from.
#[cfg(not(feature = "num-backend"))]
use dashu_base::DivRem;
#[cfg(not(feature = "num-backend"))]
use dashu_int::UBig;
#[cfg(not(feature = "num-backend"))]
use sagebrush_bigint::newton::{div_rem, newton_route, NEWTON_DIV_BITS};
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
        let t = Instant::now();
        f();
        t.elapsed().as_secs_f64() * 1e3
    }
    // both lengths in eighths of the least one (arguments: the least and the
    // greatest of the quotient's, then of the divisor's; 8 to 24), quotients of a bit more than that,
    // each division the best of five, the two in turn
    let arg = |i: usize, or: usize| std::env::args().nth(i).and_then(|s| s.parse().ok()).unwrap_or(or);
    println!("quotient_bits\tdivisor_bits\troute\tdashu_ms\tnewton_ms\tratio");
    for i in arg(1, 8)..=arg(2, 24) {
        for j in arg(3, 8)..=arg(4, 24) {
            let (lq, ld) = (NEWTON_DIV_BITS / 8 * i, NEWTON_DIV_BITS / 8 * j);
            let (a, d) = (random(lq + ld), random(ld));
            let (mut x, mut y) = (f64::INFINITY, f64::INFINITY);
            for _ in 0..5 {
                x = x.min(t(|| { black_box((&a).div_rem(&d)); }));
                y = y.min(t(|| { black_box(div_rem(&a, &d)); }));
            }
            let route = if newton_route(lq + ld, ld) { "newton" } else { "dashu" };
            println!("{lq}\t{ld}\t{route}\t{x:.4}\t{y:.4}\t{:.2}", y / x);
        }
    }
}
