//! (engine route = what mul_ubig/sqr_ubig pick: ntt_route / ntt_route_sqr, then the NTT or dashu)
//! Big-integer products and squares at 2^17..2^23 bits (and between). Engine route (mul_ubig/sqr_ubig), the raw
//! NTT (ntt::mul_words) and dashu's own (a*b, a.sqr()). Per op: the min over 3 runs of a loop of at least 0.3 s.
use dashu_int::UBig;
use sagebrush_bigint::{ntt_route, ntt_route_sqr};
use sagebrush_bigint::ntt::mul_words;
use std::time::Instant;

fn per_op<F: FnMut()>(mut f: F) -> f64 {
    f();
    let mut best = f64::INFINITY;
    for _ in 0..3 {
        let t = Instant::now();
        let mut n = 0u64;
        while t.elapsed().as_secs_f64() < 0.3 {
            f();
            n += 1;
        }
        best = best.min(t.elapsed().as_secs_f64() / n as f64);
    }
    best
}

fn main() {
    let mut s = 0x9e3779b97f4a7c15u64;
    println!("bits\top\tengine_ms\tntt_ms\tdashu_ms");
    // (2^k and 1.25, 1.5, 1.75 x 2^k for k = 17..22, then 2^23; or the bit sizes given as arguments)
    let mut sizes: Vec<usize> = std::env::args().skip(1).map(|a| a.parse().expect("a bit size")).collect();
    if sizes.is_empty() {
        for k in 17..23 {
            for q in [4usize, 5, 6, 7] {
                sizes.push((1usize << k) / 4 * q);
            }
        }
        sizes.push(1 << 23);
    }
    for bits in sizes {
        let words = bits / 64;
        let mut r = || { s ^= s << 13; s ^= s >> 7; s ^= s << 17; s };
        let a0: Vec<u64> = (0..words).map(|_| r()).collect();
        let b0: Vec<u64> = (0..words).map(|_| r()).collect();
        let (mut a, mut b) = (a0, b0);
        a[words - 1] |= 1 << 63;
        b[words - 1] |= 1 << 63;
        let ua = UBig::from_words(&a);
        let ub = UBig::from_words(&b);
        let mul_e = |x: &UBig, y: &UBig, xw: &[u64], yw: &[u64]| if ntt_route(xw.len(), yw.len()) { UBig::from_words(&mul_words(xw, yw)) } else { x * y };
        let sqr_e = |x: &UBig, xw: &[u64]| if ntt_route_sqr(xw.len()) { UBig::from_words(&mul_words(xw, xw)) } else { x.sqr() };
        assert_eq!(mul_e(&ua, &ub, &a, &b), &ua * &ub);
        assert_eq!(sqr_e(&ua, &a), ua.sqr());
        let route = (ntt_route(words, words), ntt_route_sqr(words));
        eprintln!("{bits} bits: engine routes mul to {}, sqr to {}", if route.0 { "ntt" } else { "dashu" }, if route.1 { "ntt" } else { "dashu" });
        let e = per_op(|| { std::hint::black_box(mul_e(&ua, &ub, &a, &b)); });
        let n = per_op(|| { std::hint::black_box(mul_words(&a, &b)); });
        let d = per_op(|| { std::hint::black_box(&ua * &ub); });
        println!("{}\tmul\t{:.4}\t{:.4}\t{:.4}", bits, e * 1e3, n * 1e3, d * 1e3);
        let e = per_op(|| { std::hint::black_box(sqr_e(&ua, &a)); });
        let n = per_op(|| { std::hint::black_box(mul_words(&a, &a)); });
        let d = per_op(|| { std::hint::black_box(ua.sqr()); });
        println!("{}\tsqr\t{:.4}\t{:.4}\t{:.4}", bits, e * 1e3, n * 1e3, d * 1e3);
    }
}
