//! PolyModulus against PolyModulusPre: a product mod f and the Frobenius
//! power x^p mod f, at the sizes of Schoof's division polynomials (deg f =
//! (l^2 - 1) / 2 for l = 41, 59) and one smaller, for a 62-bit and a 64-bit
//! prime (each product combined from three transform primes: the CRT bound
//! (n - 1)^2 min(la, lb) exceeds the product of two of them).
//! Median of 9 runs each.
//!
//!     cargo run --release -p sagebrush-arith --example polymod_pre_bench

use sagebrush_arith::nmod::Modulus;
use sagebrush_arith::nmod_poly::{PolyModulus, PolyModulusPre};
use std::time::Instant;

fn median(mut f: impl FnMut()) -> f64 {
    let mut t: Vec<f64> = (0..9)
        .map(|_| {
            let s = Instant::now();
            f();
            s.elapsed().as_secs_f64()
        })
        .collect();
    t.sort_by(|a, b| a.partial_cmp(b).unwrap());
    t[4]
}

fn main() {
    let mut s = 0x2545_F491_4F6C_DD1Du64;
    let mut next = move || {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        s
    };
    println!("| p | deg f | mulmod: PolyModulus | Pre | ratio | x^p mod f: PolyModulus | Pre | ratio |");
    println!("|---|---|---|---|---|---|---|---|");
    for p in [4611686018427387847u64, 18446744073709551557] {
        let m = Modulus::new(p);
        for deg in [200usize, 840, 1740] {
            let mut f: Vec<u64> = (0..=deg).map(|_| next() % p).collect();
            f[deg] = 1;
            let (pm, pre) = (PolyModulus::new(&f, &m), PolyModulusPre::new(&f, &m));
            let a: Vec<u64> = (0..deg).map(|_| next() % p).collect();
            let b: Vec<u64> = (0..deg).map(|_| next() % p).collect();
            assert_eq!(pm.mulmod(&a, &b), pre.mulmod(&a, &b));
            let x = [0u64, 1];
            assert_eq!(pm.powmod(&x, &[p]), pre.powmod(&x, &[p]));
            let m0 = median(|| drop(pm.mulmod(&a, &b)));
            let m1 = median(|| drop(pre.mulmod(&a, &b)));
            let f0 = median(|| drop(pm.powmod(&x, &[p])));
            let f1 = median(|| drop(pre.powmod(&x, &[p])));
            println!(
                "| {}-bit | {} | {:.3} ms | {:.3} ms | {:.2}x | {:.1} ms | {:.1} ms | {:.2}x |",
                64 - p.leading_zeros(),
                deg,
                m0 * 1e3,
                m1 * 1e3,
                m0 / m1,
                f0 * 1e3,
                f1 * 1e3,
                f0 / f1
            );
        }
    }
}
