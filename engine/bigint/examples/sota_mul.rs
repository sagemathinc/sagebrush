//! (engine route = what mul_ubig/sqr_ubig pick: ntt_route / ntt_route_sqr, then the NTT or dashu)
//! Big-integer products and squares at 2^17..2^23 bits (and between). Engine route (mul_ubig/sqr_ubig), the raw
//! NTT (ntt::mul_words) and dashu's own (a*b, a.sqr()). Per op: the min over 3 runs of a loop of at least 0.3 s.
//! The default (dashu) backend only: with num-backend the NTT routes are not built.

#[cfg(feature = "num-backend")]
fn main() {
    eprintln!("sota_mul measures the default (dashu) backend's routes; build it without the num-backend feature");
}

#[cfg(not(feature = "num-backend"))]
fn main() {
    bench::main();
}

#[cfg(not(feature = "num-backend"))]
mod bench {
    use dashu_int::ops::BitTest;
    use dashu_int::UBig;
    use sagebrush_bigint::ntt::mul_words;
    use sagebrush_bigint::{ntt_route, ntt_route_sqr};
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

    /// `bits` random bits, the top one set: whole words, the last masked to the requested width
    fn operand(bits: usize, r: &mut impl FnMut() -> u64) -> Vec<u64> {
        let words = bits.div_ceil(64);
        let mut w: Vec<u64> = (0..words).map(|_| r()).collect();
        let top = (bits - 1) % 64;
        let last = &mut w[words - 1];
        if top < 63 {
            *last &= (1u64 << (top + 1)) - 1;
        }
        *last |= 1u64 << top;
        w
    }

    pub fn main() {
        let mut s = 0x9e3779b97f4a7c15u64;
        println!("bits\top\tengine_ms\tntt_ms\tdashu_ms");
        // (2^k and 1.25, 1.5, 1.75 x 2^k for k = 17..22, then 2^23; or the bit sizes given as arguments)
        let mut sizes: Vec<usize> = std::env::args().skip(1).map(|a| a.parse().expect("a bit size")).collect();
        assert!(sizes.iter().all(|&b| b > 0), "bit sizes are at least 1");
        if sizes.is_empty() {
            for k in 17..23 {
                for q in [4usize, 5, 6, 7] {
                    sizes.push((1usize << k) / 4 * q);
                }
            }
            sizes.push(1 << 23);
        }
        for bits in sizes {
            let mut r = || {
                s ^= s << 13;
                s ^= s >> 7;
                s ^= s << 17;
                s
            };
            let a = operand(bits, &mut r);
            let b = operand(bits, &mut r);
            let words = a.len();
            let ua = UBig::from_words(&a);
            let ub = UBig::from_words(&b);
            assert_eq!(ua.bit_len(), bits);
            assert_eq!(ub.bit_len(), bits);
            let mul_e = |x: &UBig, y: &UBig, xw: &[u64], yw: &[u64]| {
                if ntt_route(xw.len(), yw.len()) {
                    UBig::from_words(&mul_words(xw, yw))
                } else {
                    x * y
                }
            };
            let sqr_e = |x: &UBig, xw: &[u64]| {
                if ntt_route_sqr(xw.len()) {
                    UBig::from_words(&mul_words(xw, xw))
                } else {
                    x.sqr()
                }
            };
            // (every timed result checked against dashu's: the engine route, and the raw NTT whichever route is taken)
            let (p, q) = (&ua * &ub, ua.sqr());
            assert_eq!(mul_e(&ua, &ub, &a, &b), p);
            assert_eq!(sqr_e(&ua, &a), q);
            assert_eq!(UBig::from_words(&mul_words(&a, &b)), p);
            assert_eq!(UBig::from_words(&mul_words(&a, &a)), q);
            let route = (ntt_route(words, words), ntt_route_sqr(words));
            eprintln!(
                "{bits} bits ({words} words): engine routes mul to {}, sqr to {}",
                if route.0 { "ntt" } else { "dashu" },
                if route.1 { "ntt" } else { "dashu" }
            );
            let e = per_op(|| {
                std::hint::black_box(mul_e(&ua, &ub, &a, &b));
            });
            let n = per_op(|| {
                std::hint::black_box(mul_words(&a, &b));
            });
            let d = per_op(|| {
                std::hint::black_box(&ua * &ub);
            });
            println!("{}\tmul\t{:.4}\t{:.4}\t{:.4}", bits, e * 1e3, n * 1e3, d * 1e3);
            let e = per_op(|| {
                std::hint::black_box(sqr_e(&ua, &a));
            });
            let n = per_op(|| {
                std::hint::black_box(mul_words(&a, &a));
            });
            let d = per_op(|| {
                std::hint::black_box(ua.sqr());
            });
            println!("{}\tsqr\t{:.4}\t{:.4}\t{:.4}", bits, e * 1e3, n * 1e3, d * 1e3);
        }
    }
}
