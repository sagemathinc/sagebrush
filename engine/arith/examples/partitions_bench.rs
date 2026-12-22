//! p(n) by Hardy-Ramanujan-Rademacher: timings (min of 3, one run past 5 s)
//! for n = 10^4 .. 10^max and 10^e + 7, one JSON line each; with an output
//! directory, p(n) in decimal to <dir>/p-<n>.txt for the value checks.
//!
//!     cargo run --release -p sagebrush-arith --example partitions_bench -- 10 [dir]
use std::time::Instant;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    // "cold N": one call to p(N) in this process, timed (the first call: nothing computed before it)
    if args.get(1).map(String::as_str) == Some("cold") {
        let n: u64 = args[2].parse().unwrap();
        let t = Instant::now();
        let v = sagebrush_arith::partitions_hrr::partitions_hrr(n).expect("certified");
        let s = t.elapsed().as_secs_f64();
        println!("{{\"n\": {n}, \"cold_sec\": {s:.6}, \"bits\": {}}}", v.bits());
        return;
    }
    let max: u32 = args.get(1).map(|s| s.parse().unwrap()).unwrap_or(10);
    let dir = args.get(2).cloned();
    let mut cache: Option<(u64, sagebrush_arith::partitions_hrr::Ball)> = None;
    for e in 4..=max {
        for n in [10u64.pow(e), 10u64.pow(e) + 7] {
            let mut best = f64::INFINITY;
            let mut v = None;
            let mut nruns = 0u32;
            for _ in 0..3 {
                nruns += 1;
                let t = Instant::now();
                // warm: pi from the previous call when it has enough bits (as the op's per-thread cache)
                let (r, kept) = sagebrush_arith::partitions_hrr::partitions_hrr_pi(n, cache.as_ref().map(|(p, b)| (*p, b))).expect("certified");
                if cache.as_ref().map_or(true, |(p, _)| kept.0 > *p) {
                    cache = Some(kept);
                }
                let s = t.elapsed().as_secs_f64();
                best = best.min(s);
                v = Some(r);
                if s > 5.0 {
                    break;
                }
            }
            let v = v.unwrap().to_string();
            if let Some(d) = &dir {
                std::fs::write(format!("{d}/p-{n}.txt"), &v).unwrap();
            }
            println!("{{\"n\": {n}, \"sec\": {best:.6}, \"digits\": {}}}", v.len());
            #[cfg(feature = "test-hooks")]
            {
                let p = sagebrush_arith::partitions_hrr::prof::take();
                // (per run: the runs made, not the pi computations, which a warm run skips)
                let runs = nruns as f64;
                let parts: Vec<String> = p.iter().map(|(k, (t, c))| format!("{k}: {:.4}s/{:.2}", t / runs, *c as f64 / runs)).collect();
                println!("    {}", parts.join(", "));
                for (k, (c, sum, min, prec)) in sagebrush_arith::partitions_hrr::prof::take_slack() {
                    let c3 = (c as f64 / runs).max(1.0);
                    println!("    slack {k}: {:.0} terms, mean {:.1} bits, least {:.1} bits, mean precision {:.0} bits", c as f64 / runs, sum / c as f64, min, prec / c as f64 / c3 * c3);
                }
            }
        }
    }
}
