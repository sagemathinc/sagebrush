//! Index calculus timing for a logarithm in a subgroup of prime order q of
//! (Z/p)^* (nf/gsieve):
//!   cargo run --release --example gsievebench -- PBITS [QBITS [COUNT]]
//! p = c q + 1 has PBITS bits and q has QBITS bits (default: PBITS - 1, c = 2).
use sagebrush_bigint::{BigInt, BigUint};
use sagebrush_classgroup::nf::{factor::is_probable_prime, gsieve};
use std::time::Instant;

fn rng(s: &mut u64) -> u64 {
    *s ^= *s << 13;
    *s ^= *s >> 7;
    *s ^= *s << 17;
    *s
}

fn random(bits: u64, s: &mut u64) -> BigUint {
    // the top bit set
    let mut v = BigUint::from(1u32);
    for _ in 1..bits {
        v = (v << 1usize) + BigUint::from(rng(s) >> 63);
    }
    v
}

fn prime(n: &BigUint) -> bool {
    is_probable_prime(&BigInt::from(n.clone()))
}

fn main() {
    let args: Vec<u64> = std::env::args().skip(1).map(|a| a.parse().expect("a number")).collect();
    let pbits = *args.first().unwrap_or(&64);
    let qbits = *args.get(1).unwrap_or(&(pbits - 1));
    let count = *args.get(2).unwrap_or(&3);
    assert!(pbits > qbits, "PBITS must be above QBITS");
    let one = BigUint::from(1u32);
    let mut s = 0x1234_5678_9abc_def1u64 ^ (qbits << 32) ^ pbits;
    let mut seconds = 0.0;
    for _ in 0..count {
        // q prime, c even with p = c q + 1 prime of pbits bits, split by a field
        let (p, q, c) = loop {
            let q = random(qbits, &mut s);
            let c = if pbits == qbits + 1 { BigUint::from(2u32) } else { random(pbits - qbits, &mut s) >> 1usize << 1usize };
            let p = &c * &q + &one;
            if p.bits() == pbits && prime(&q) && prime(&p) && gsieve::applies(&p, &q) {
                break (p, q, c);
            }
        };
        let mut t = BigUint::from(2u32);
        let g = loop {
            let g = t.modpow(&c, &p);
            if g != one {
                break g;
            }
            t += &one;
        };
        let x = random(qbits + 64, &mut s) % &q;
        let h = g.modpow(&x, &p);
        let mut st = gsieve::Stats::default();
        let t0 = Instant::now();
        let got = gsieve::log_with(&h, &g, &p, &q, &gsieve::Options::default(), &mut st).expect("memory");
        let dt = t0.elapsed().as_secs_f64();
        assert_eq!(got, Some(x), "p = {}, q = {}", p, q);
        seconds += dt;
        println!("p {} bits, q {} bits: {:.3} s, {:?}", pbits, qbits, dt, st);
    }
    println!("mean {:.3} s", seconds / count as f64);
}
