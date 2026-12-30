//! Valuations and reductions of many elements at all primes of norm up to 2000, in three fields: this crate against
//! sagebrush-classgroup's own valuation on big integers. `cargo run --release -p sagebrush-nf --example nf_bench`
use sagebrush_bigint::BigInt;
use sagebrush_nf::{Elt, Field};
use std::time::Instant;

fn main() {
    for f in [&[13i64, 0, 1][..], &[40, 2, -3, 1], &[7, -2, 0, 0, 0, 1]] {
        let fz: Vec<BigInt> = f.iter().map(|&c| BigInt::from(c)).collect();
        let k = Field::new(&fz).unwrap();
        let t = Instant::now();
        let ps = k.primes_up_to(2000).unwrap();
        let prep = t.elapsed();
        let mut s = 1u64;
        let xs: Vec<Elt> = (0..2000).map(|_| Elt::S((0..k.degree()).map(|_| {
            s ^= s << 13;
            s ^= s >> 7;
            s ^= s << 17;
            (s % 2001) as i64 - 1000
        }).collect())).collect();
        let t = Instant::now();
        let mut total = 0u64;
        for q in &ps {
            for x in &xs {
                total += q.valuation(&k, x).unwrap_or(0) as u64;
            }
        }
        let ours = t.elapsed();
        let t = Instant::now();
        let mut out = vec![0u64; xs.len()];
        for q in &ps {
            q.reductions(&k, &xs, &mut out);
        }
        let red = t.elapsed();
        // the same valuations through sagebrush-classgroup (big integers throughout)
        let o = k.order();
        let t = Instant::now();
        let mut total2 = 0u64;
        let mut cps = vec![];
        let mut p = 2u64;
        while p <= 2000 {
            if sagebrush_bigint::nmod::is_prime(p) {
                for q in sagebrush_classgroup::nf::prime::decompose(o, k.discriminant(), p).unwrap() {
                    if p.checked_pow(q.f).is_some_and(|n| n <= 2000) {
                        cps.push(q);
                    }
                }
            }
            p += 1;
        }
        let xb: Vec<Vec<BigInt>> = xs.iter().map(|x| x.to_big()).collect();
        for q in &cps {
            for x in &xb {
                total2 += sagebrush_classgroup::nf::prime::valuation(o, q, x) as u64;
            }
        }
        let theirs = t.elapsed();
        assert_eq!(total, total2);
        println!("{:?}: {} primes (prepared in {:.1} ms); {} valuations: {:.1} ms here, {:.1} ms with big integers; {} reductions {:.1} ms",
                 f, ps.len(), prep.as_secs_f64() * 1e3, ps.len() * xs.len(), ours.as_secs_f64() * 1e3, theirs.as_secs_f64() * 1e3,
                 ps.len() * xs.len(), red.as_secs_f64() * 1e3);
    }
}
