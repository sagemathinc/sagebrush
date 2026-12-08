//! The extended gcd's named cases (half-gcd, common-factor shortcut and its
//! refusals), median milliseconds of repeated calls through the facade:
//!   cargo run --release -p sagebrush-bigint --example xgcd_cases [-- NAME...]
use num_integer::Integer;
use sagebrush_bigint::BigInt;
use std::time::Instant;

fn pow2(e: usize) -> BigInt {
    BigInt::from(1) << e
}

fn fib(k: usize) -> (BigInt, BigInt) {
    let (mut f0, mut f1) = (BigInt::from(1), BigInt::from(1));
    for _ in 2..k {
        let t = &f0 + &f1;
        f0 = f1;
        f1 = t;
    }
    (f1, f0)
}

/// Seeded full-width operands of `bits` bits (xorshift64).
fn seeded(bits: usize, seed: &mut u64) -> BigInt {
    let mut x = BigInt::from(1);
    for _ in 0..bits.div_ceil(64) {
        *seed ^= *seed << 13;
        *seed ^= *seed >> 7;
        *seed ^= *seed << 17;
        x = (x << 64usize) + BigInt::from(*seed);
    }
    x >> (bits.div_ceil(64) * 64 + 1 - bits)
}

fn main() {
    let want: Vec<String> = std::env::args().skip(1).collect();
    let one = BigInt::from(1);
    let g23 = pow2((1 << 23) - 1) - &one;
    let g20 = pow2((1 << 20) + 37) - &one;
    let q1023 = pow2(1023) - &one;
    let g1m = pow2(1 << 20) - &one;
    let (f301, f300) = fib(301);
    let n = (1usize << 20) + 37;
    let mut seed = 0x7867_6364_6361_7365u64;
    let cases: Vec<(&str, BigInt, BigInt, usize)> = vec![
        ("89g_55g", &g23 * BigInt::from(89), &g23 * BigInt::from(55), 21),
        ("F301g_F300g", &g23 * &f301, &g23 * &f300, 21),
        ("gap64_refused", (pow2(64) + &one) * pow2(n) + pow2(n - 1500), pow2(n), 21),
        ("tight_ratio_refused", (&q1023 + BigInt::from(2)) * &g20, &q1023 * &g20, 21),
        ("qg1_g", &q1023 * &g20 + &one, g20.clone(), 21),
        ("exact_3g_g_2p18", BigInt::from(3) * (pow2(262143) + BigInt::from(103)), pow2(262143) + BigInt::from(103), 501),
        ("pow2_2g_g", BigInt::from(2) * pow2(1 << 20), pow2(1 << 20), 77),
        ("pow2_89g_55g", BigInt::from(89) * pow2(1 << 20), BigInt::from(55) * pow2(1 << 20), 77),
        ("exact_2k1g_2kg_256", (pow2(256) + &one) * &g1m, pow2(256) * &g1m, 77),
        ("exact_2k1g_2kg_320", (pow2(320) + &one) * &g1m, pow2(320) * &g1m, 77),
        ("random_2p18", seeded(1 << 18, &mut seed), seeded(1 << 18, &mut seed), 7),
        ("random_2p20", seeded(1 << 20, &mut seed), seeded(1 << 20, &mut seed), 5),
    ];
    for w in &want {
        if !cases.iter().any(|c| c.0 == w.as_str()) {
            let names: Vec<&str> = cases.iter().map(|c| c.0).collect();
            eprintln!("unknown case {w:?}; the cases: {}", names.join(", "));
            std::process::exit(2);
        }
    }
    for (name, a, b, reps) in cases {
        if !want.is_empty() && !want.iter().any(|w| w == name) {
            continue;
        }
        let r = a.extended_gcd(&b);
        assert_eq!(&r.x * &a + &r.y * &b, r.gcd, "{name}");
        let mut t: Vec<f64> = (0..reps)
            .map(|_| {
                let s = Instant::now();
                let _ = a.extended_gcd(&b);
                s.elapsed().as_secs_f64() * 1e3
            })
            .collect();
        t.sort_by(|x, y| x.partial_cmp(y).unwrap());
        println!("{name:>20} {:>10.3} ms  (gcd {} bits)", t[t.len() / 2], r.gcd.bits());
    }
}
