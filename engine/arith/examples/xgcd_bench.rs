//! cargo run --release -p sagebrush-arith --example xgcd_bench
//! (for wasm32-wasip1 as well: the crossover there is XGCD_CUTOFF's)
use sagebrush_arith::{nmod::Modulus, nmod_poly, zpoly};
use sagebrush_bigint::BigInt;
use std::time::Instant;

fn main() {
    let mut seed = 123456789u64;
    let mut next = || {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        seed
    };
    for p in [998244353, 1000000007, (1u64 << 61) - 1, 9223372036854775783] {
        let md = Modulus::new(p);
        for n in [256, 512, 768, 1024, 1536, 2048, 3072, 4096, 8192] {
            let mut poly = || (0..=n).map(|_| next() % p).collect::<Vec<_>>();
            let (a, b) = (poly(), poly());
            let run = |cut| {
                let mut best = f64::MAX;
                let mut r = None;
                for _ in 0..3 {
                    let start = Instant::now();
                    r = Some(nmod_poly::xgcd_cutoff(a.clone(), b.clone(), &md, cut));
                    best = best.min(start.elapsed().as_secs_f64());
                }
                (r, best * 1e3)
            };
            let (r, euclid) = run(usize::MAX);
            print!("p={p} n={n} Euclid {euclid:.2} ms; half-gcd by tail:");
            for tail in [128, 256, 512, 1024, 2048] {
                if tail < n {
                    let (s, t) = run(tail);
                    assert!(r == s);
                    print!(" {tail}: {t:.2}");
                }
            }
            println!();
        }
    }
    for n in [16, 64, 256] {
        let mut poly = || (0..=n).map(|_| BigInt::from(next() as i64)).collect::<Vec<_>>();
        let (a, b) = (poly(), poly());
        let start = Instant::now();
        let r = zpoly::xgcd(&a, &b, &mut |_| Ok(())).unwrap().unwrap();
        println!("ZZ n={n} {:?} ({} bits)", start.elapsed(), r.0.bits());
    }
}
