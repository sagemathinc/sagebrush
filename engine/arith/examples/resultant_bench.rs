//! cargo run --release -p sagebrush-arith --example resultant_bench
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
    for p in [(1u64 << 61) - 1, 998244353] {
        let md = Modulus::new(p);
        for n in [256, 512, 1024, 2048, 4096, 8192, 16384] {
            let mut poly = || (0..=n).map(|_| next() % p).collect::<Vec<_>>();
            let (a, b) = (poly(), poly());
            let run = |cut| {
                let start = Instant::now();
                let r = nmod_poly::resultant_cutoff(a.clone(), b.clone(), &md, cut);
                (r, start.elapsed())
            };
            let (r, euclid) = run(usize::MAX);
            let (s, hgcd) = run(nmod_poly::HGCD_CUTOFF);
            assert_eq!(r, s);
            println!("p={p} n={n} Euclid {euclid:?} half-gcd {hgcd:?}");
        }
    }
    for n in [16, 64, 256, 1024] {
        let mut poly = || (0..=n).map(|_| BigInt::from(next() as i64)).collect::<Vec<_>>();
        let (a, b) = (poly(), poly());
        let start = Instant::now();
        let r = zpoly::resultant(&a, &b);
        println!("ZZ n={n} {:?} ({} bits)", start.elapsed(), r.bits());
    }
}
