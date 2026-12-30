//! Curves per second: conductors (with the local data at every bad prime) of curves with small coefficients over
//! Q(i) and Q(sqrt 5), on one thread and on all; and the curves over Q(i) of smallest conductor norm among them.
//!   cargo run --release -p sagebrush-ec-nf --example ec_nf_bench -- [COUNT]
use sagebrush_bigint::BigInt;
use sagebrush_ec_nf::{all_local_data, all_local_data_batch, conductor_norm, Curve};
use sagebrush_nf::{Elt, Field};
use std::time::Instant;

fn main() {
    let count: usize = std::env::args().nth(1).map_or(100_000, |a| a.parse().unwrap());
    for (name, f) in [("Q(i)", [1i64, 0, 1]), ("Q(sqrt 5)", [-1, -1, 1])] {
        let k = Field::new(&f.map(BigInt::from)).unwrap();
        let mut s = 99u64;
        let mut rnd = || {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            ((s >> 33) % 5) as i64 - 2
        };
        let curves: Vec<Curve> = (0..count).map(|_| std::array::from_fn(|_| Elt::from_i64(&[rnd(), rnd()]))).collect();
        let t = Instant::now();
        let one: Vec<_> = curves.iter().take(count / 10).map(|a| all_local_data(&k, a)).collect();
        let t1 = t.elapsed().as_secs_f64() / one.len() as f64;
        let t = Instant::now();
        let all = all_local_data_batch(&k, &curves, sagebrush_ec_nf::batch_threads(None).unwrap());
        let tn = t.elapsed().as_secs_f64();
        assert_eq!(&all[..one.len()], &one[..]);
        let (mut ok, mut singular, mut refused) = (0, 0, 0);
        let mut best: Vec<(BigInt, usize)> = vec![];
        for (i, r) in all.iter().enumerate() {
            match r {
                Ok(Some(b)) => {
                    ok += 1;
                    best.push((conductor_norm(b), i));
                }
                Ok(None) => singular += 1,
                Err(_) => refused += 1,
            }
        }
        best.sort();
        println!(
            "{name}: {count} curves, {ok} conductors, {singular} singular, {refused} refused; one thread {:.0} curves/s, {} threads {:.0} curves/s",
            1.0 / t1,
            std::thread::available_parallelism().map_or(1, |n| n.get()),
            count as f64 / tn
        );
        println!("  smallest conductor norms: {:?}", best.iter().take(5).map(|(n, i)| (n.to_string(), *i)).collect::<Vec<_>>());
    }
}
