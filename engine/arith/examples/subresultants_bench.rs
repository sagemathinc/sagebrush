//! cargo run --release -p sagebrush-arith --example subresultants_bench
use num_integer::Integer;
use sagebrush_arith::{nmod::Modulus, nmod_poly, zpoly};
use sagebrush_bigint::BigInt;
use std::time::Instant;

fn main() {
    for ring in [(1u64 << 61) - 1, 998244353, 0, 1] {
        for n in [16, 64, 256] {
            let mut seed = 123456789u64;
            let mut next = || {
                seed ^= seed << 13;
                seed ^= seed >> 7;
                seed ^= seed << 17;
                seed
            };
            if ring > 1 {
                let md = Modulus::new(ring);
                let mut poly = || (0..=n).map(|_| next() % ring).collect::<Vec<_>>();
                let (a, b) = (poly(), poly());
                let start = Instant::now();
                let rows = nmod_poly::subresultants(a, b, &md);
                println!("{ring} {n} {:?} {} {}", start.elapsed(), rows.len(), rows[0].1[0] % 1000003);
            } else {
                let mut poly = || (0..=n).map(|_| {
                    let w = next();
                    BigInt::from(if ring == 0 { (w ^ (1 << 63)) as i64 } else { (w % (1 << 31)) as i64 })
                }).collect::<Vec<_>>();
                let (a, b) = (poly(), poly());
                let start = Instant::now();
                let mut rows = zpoly::subresultants(a, b);
                // QQ inputs have common denominator 6. Include reduction.
                let mut denominators = Vec::new();
                if ring == 1 {
                    for (j, row) in &mut rows {
                        let d = BigInt::from(6).pow((2 * (n - *j)) as u32);
                        for x in row {
                            let g = x.gcd(&d);
                            *x = &*x / &g;
                            denominators.push(&d / g);
                        }
                    }
                }
                let p = BigInt::from(1000003);
                println!("{} {n} {:?} {} {}", if ring == 0 { "ZZ" } else { "QQ" }, start.elapsed(), rows.len(), rows[0].1[0].mod_floor(&p));
            }
        }
    }
}
