//! measure N...: time, peak memory against `need_bytes`, and Kummer's congruence (DLMF 24.10.3) for every prime
//! 5 <= p < 1000 it applies to, with the small B_m from the engine's tangent numbers (another method).
use num_integer::Integer;
use num_traits::One;
use sagebrush_bigint::BigInt;
use std::time::Instant;

fn status(key: &str) -> u64 {
    let s = std::fs::read_to_string("/proc/self/status").unwrap();
    s.lines().find(|l| l.starts_with(key)).unwrap().split_whitespace().nth(1).unwrap().parse().unwrap()
}

fn main() {
    let small = sagebrush_bigint::exact::bernoulli(1000);
    for n in std::env::args().skip(1).map(|a| a.parse::<u64>().unwrap()) {
        let before = status("VmRSS");
        let t = Instant::now();
        let (num, den) = ar_bernoulli::bernoulli(n, u64::MAX, &|| false).unwrap();
        let secs = t.elapsed().as_secs_f64();
        let peak = status("VmHWM") - before;
        let (mut tried, mut bad) = (0, 0);
        for p in (5u64..1000).filter(|&p| (2..p).take_while(|d| d * d <= p).all(|d| p % d != 0)) {
            let m = n % (p - 1);
            if m == 0 || n % p == 0 {
                continue;
            }
            let pb = BigInt::from(p);
            let inv = |x: &BigInt| {
                let e = x.mod_floor(&pb).extended_gcd(&pb);
                assert!(e.gcd.is_one());
                e.x.mod_floor(&pb)
            };
            let q = &small[m as usize];
            let l = (num.mod_floor(&pb) * inv(&den) * inv(&BigInt::from(n))).mod_floor(&pb);
            let r = (q.numer() * inv(q.denom()) * inv(&BigInt::from(m))).mod_floor(&pb);
            tried += 1;
            bad += u32::from(l != r);
        }
        println!("n={n} secs={secs:.3} numerator_bits={} peak_kB={peak} need_kB={} kummer={tried} bad={bad}", num.bits(), ar_bernoulli::need_bytes(n).unwrap() / 1024);
    }
}
