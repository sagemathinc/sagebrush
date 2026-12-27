//! Discrete logarithm timing in a subgroup of prime order q of (Z/p)^*:
//!   cargo run --release --example dlogbench -- [--rho] QBITS [PBITS [COUNT]]
//! q has QBITS bits.  p = c q + 1 has PBITS bits (default: QBITS + 1, c = 2).
//! With --rho, forces Pollard's rho (dlog_rho_with) rather than dlog_with.
use num_traits::ToPrimitive;
use sagebrush_bigint::{BigInt, BigUint};
use sagebrush_classgroup::nf::{dlog, factor::is_probable_prime};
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
    let mut raw: Vec<String> = std::env::args().skip(1).collect();
    let force_rho = if let Some(pos) = raw.iter().position(|a| a == "--rho") {
        raw.remove(pos);
        true
    } else {
        false
    };
    let args: Vec<u64> = raw.iter().map(|a| a.parse().expect("a number")).collect();
    let qbits = *args.first().unwrap_or(&40);
    let pbits = *args.get(1).unwrap_or(&(qbits + 1));
    let count = *args.get(2).unwrap_or(&5);
    assert!(pbits > qbits, "PBITS must be above QBITS");
    let one = BigUint::from(1u32);
    let mut s = 0x1234_5678_9abc_def1u64 ^ (qbits << 32) ^ pbits;
    let (mut ratio, mut seconds) = (0.0, 0.0);
    for i in 0..count {
        // q prime, c even with p = c q + 1 prime of pbits bits
        let (p, q, c) = loop {
            let q = random(qbits, &mut s);
            let c = if pbits == qbits + 1 { BigUint::from(2u32) } else { random(pbits - qbits, &mut s) >> 1usize << 1usize };
            let p = &c * &q + &one;
            if p.bits() == pbits && prime(&q) && prime(&p) {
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
        let mut st = dlog::Stats::default();
        let t0 = Instant::now();
        let got = if force_rho {
            dlog::dlog_rho_with(&h, &g, &p, &q, 1 + i, &mut st)
        } else {
            dlog::dlog_with(&h, &g, &p, &q, 1 + i, &mut st)
        }
        .expect("a logarithm");
        let dt = t0.elapsed().as_secs_f64();
        assert_eq!(got, x);
        seconds += dt;
        if let Some(sst) = &st.sieve {
            println!("q {} bits, p {} bits: {:.3} s, gsieve {:?}", qbits, pbits, dt, sst);
        } else {
            let expected = (std::f64::consts::FRAC_PI_2 * q.to_f64().expect("q as a float")).sqrt();
            ratio += st.steps as f64 / expected;
            println!("q {} bits, p {} bits: {:.3} s, {} steps ({:.1} M/s), {} points, {} walks, d = {}", qbits, pbits, dt, st.steps, st.steps as f64 / dt / 1e6, st.points, st.walks, st.d);
        }
    }
    if ratio > 0.0 {
        println!("mean {:.3} s, {:.2} times sqrt(pi q / 2) steps", seconds / count as f64, ratio / count as f64);
    } else {
        println!("mean {:.3} s", seconds / count as f64);
    }
}
