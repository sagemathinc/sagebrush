//! Integer gcd, extended gcd and modular inverse through the facade, from
//! 2^8 to 2^20 bits, with the bytes conversions a binary-channel call adds
//! (little-endian bytes in, bytes out): where the engine's routes overtake
//! CPython's (the Sage and Magma layers' crossover).  Median of 5 (one run
//! from 2^18 bits).
use num_integer::Integer;
use sagebrush_bigint::BigInt;
use std::time::Instant;

fn rand_bytes(n: usize, s: &mut u64) -> Vec<u8> {
    (0..n)
        .map(|_| {
            *s ^= *s << 13;
            *s ^= *s >> 7;
            *s ^= *s << 17;
            *s as u8
        })
        .collect()
}

fn time<T>(runs: usize, mut f: impl FnMut() -> T) -> f64 {
    let mut t: Vec<f64> = (0..runs)
        .map(|_| {
            let s = Instant::now();
            std::hint::black_box(f());
            s.elapsed().as_secs_f64()
        })
        .collect();
    t.sort_by(|x, y| x.partial_cmp(y).unwrap());
    t[runs / 2]
}

fn main() {
    let mut s = 0x7a7a_6763_6431u64;
    println!("bits     gcd(s)      xgcd(s)     modinv(s)   bytes in+out (s)");
    for e in 8..=20 {
        let bits = 1usize << e;
        let mut ba = rand_bytes(bits / 8, &mut s);
        let mut bb = rand_bytes(bits / 8, &mut s);
        *ba.last_mut().unwrap() |= 0x80;
        bb[0] |= 1;
        let a = BigInt::from_bytes_le(sagebrush_bigint::Sign::Plus, &ba);
        let mut m = BigInt::from_bytes_le(sagebrush_bigint::Sign::Plus, &bb);
        while a.gcd(&m) != BigInt::from(1u32) {
            m = &m + BigInt::from(2u32);
        }
        let runs = if e >= 18 { 1 } else { 5 };
        let tg = time(runs, || a.gcd(&m));
        let tx = time(runs, || sagebrush_bigint::extended_gcd_metered(&a, &m));
        let ti = time(runs, || sagebrush_bigint::modinv_metered(&a, &m));
        let tb = time(runs, || {
            let x = BigInt::from_bytes_le(sagebrush_bigint::Sign::Plus, &ba);
            let y = BigInt::from_bytes_le(sagebrush_bigint::Sign::Plus, &bb);
            (x.to_bytes_le(), y.to_bytes_le())
        });
        println!("2^{:<5} {:<11.4e} {:<11.4e} {:<11.4e} {:.4e}", e, tg, tx, ti, tb);
    }
}
