//! Curves from a fixed generator over ten fields, a line each with the conductor's norm and the local data at the
//! primes of bad reduction; tests/ec_nf_lines.sage prints the same lines with the exact Python version, so that
//! the two can be compared with diff.
//!   cargo run --release -p sagebrush-ec-nf --example ec_nf_lines -- COUNT [SLICE NSLICES]
use sagebrush_bigint::BigInt;
use sagebrush_ec_nf::{all_local_data, conductor_norm, Curve};
use sagebrush_nf::Field;

pub const FIELDS: [&[i64]; 10] = [
    &[1, 0, 1],
    &[-5, 0, 1],
    &[5, 0, 1],
    &[-6, 0, 1],
    &[3, 0, 1],
    &[7, 0, 1],
    &[-2, 0, 0, 1],
    &[-8, -2, -1, 1],
    &[1, 0, 0, 0, 1],
    &[-2, 0, 0, 0, 1],
];

struct Gen(u64);

impl Gen {
    fn rnd(&mut self, n: u64) -> u64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (self.0 >> 33) % n
    }
}

fn main() {
    let args: Vec<u64> = std::env::args().skip(1).map(|a| a.parse().unwrap()).collect();
    let (count, slice, slices) = (args[0], *args.get(1).unwrap_or(&0), *args.get(2).unwrap_or(&1));
    for (fi, f) in FIELDS.iter().enumerate() {
        let fz: Vec<BigInt> = f.iter().map(|&c| BigInt::from(c)).collect();
        let k = Field::new(&fz).unwrap();
        let n = f.len() - 1;
        let mut g = Gen(2026 + fi as u64);
        for i in 0..count {
            let a: Vec<_> = [1u64, 2, 3, 4, 6].iter().map(|&w| {
                let num: Vec<BigInt> = (0..n).map(|_| BigInt::from(g.rnd(9) as i64 - 4)).collect();
                let m = BigInt::from(2).pow(g.rnd(w + 2) as u32) * BigInt::from(3).pow(g.rnd(w / 2 + 2) as u32);
                let num: Vec<BigInt> = num.into_iter().map(|c| c * &m).collect();
                k.from_power(&num, &BigInt::from(1)).unwrap()
            }).collect();
            if i % slices != slice {
                continue;
            }
            let a: Curve = a.try_into().unwrap();
            match all_local_data(&k, &a) {
                Ok(None) => println!("{fi} {i} singular"),
                Ok(Some(bad)) => {
                    let mut rows: Vec<String> = bad.iter().map(|b| format!("{}.{}.{}:{}:{}:{}:{}", b.p, b.f, b.e, b.data.kodaira, b.data.f, b.data.c, b.data.v_disc)).collect();
                    rows.sort();
                    println!("{fi} {i} {} {}", conductor_norm(&bad), rows.join(" "));
                }
                Err(e) => println!("{fi} {i} refused {e}"),
            }
        }
    }
}
