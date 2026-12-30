//! The batch call on large cases, in a release build: 200,000 curves with 1, 2 and all threads and SAGEBRUSH_THREADS;
//! two batches at once from two threads over one field; more than 65,536 rational primes, so that sagebrush-nf's cache
//! of primes empties in the middle; a process-wide Stop and a session's Stop, with the time to the end, and the
//! next call right after each.
//!   cargo run --release -p sagebrush-ec-nf --example ec_nf_batch_check
use sagebrush_bigint::BigInt;
use sagebrush_ec_nf::{all_local_data_batch, batch_threads, Curve};
use sagebrush_nf::{Elt, Field};
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
use std::sync::Arc;
use std::time::{Duration, Instant};

fn curves(n: usize, seed: u64, size: i64) -> Vec<Curve> {
    let mut s = seed;
    let mut rnd = |m: i64| {
        s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        ((s >> 33) % (2 * m as u64 + 1)) as i64 - m
    };
    (0..n).map(|_| std::array::from_fn(|_| Elt::from_i64(&[rnd(size), rnd(size)]))).collect()
}

fn main() {
    let k = Field::new(&[1i64, 0, 1].map(BigInt::from)).unwrap();
    let cs = curves(200_000, 3, 2);
    let t = Instant::now();
    let one = all_local_data_batch(&k, &cs, 1);
    println!("200000 curves, 1 thread: {:.1} s", t.elapsed().as_secs_f64());
    let all = batch_threads(None).unwrap();
    for n in [2, all, 300_000] {
        let t = Instant::now();
        assert!(all_local_data_batch(&k, &cs, n) == one, "threads = {n}");
        println!("  {n} threads: the same rows, {:.2} s", t.elapsed().as_secs_f64());
    }
    for v in ["1", "2"] {
        std::env::set_var("SAGEBRUSH_THREADS", v);
        let n = batch_threads(None).unwrap();
        assert!(all_local_data_batch(&k, &cs, n) == one, "SAGEBRUSH_THREADS = {v}");
        println!("  SAGEBRUSH_THREADS={v}: {n} threads, the same rows");
    }
    std::env::remove_var("SAGEBRUSH_THREADS");
    for v in ["0", "-1", "2.5", "x"] {
        std::env::set_var("SAGEBRUSH_THREADS", v);
        println!("  SAGEBRUSH_THREADS={v}: {:?}", batch_threads(None));
    }
    std::env::remove_var("SAGEBRUSH_THREADS");

    // larger coefficients: many different primes, past the cache's 65,536 rational primes
    let big = curves(400_000, 11, 6);
    let t = Instant::now();
    let b1 = all_local_data_batch(&k, &big, all);
    let mut ps = std::collections::HashSet::new();
    for r in b1.iter().flatten().flatten() {
        for x in r {
            ps.insert(x.p);
        }
    }
    println!("400000 curves with larger coefficients: {} different rational primes, {} rows refused, {:.1} s", ps.len(), b1.iter().filter(|r| r.is_err()).count(), t.elapsed().as_secs_f64());
    // two at once over the same field, while the cache empties and fills
    let (x, y) = std::thread::scope(|s| {
        let a = s.spawn(|| all_local_data_batch(&k, &big, all / 2));
        let b = s.spawn(|| all_local_data_batch(&k, &big[..100_000], all / 2));
        (a.join().unwrap(), b.join().unwrap())
    });
    assert!(x == b1 && y[..] == b1[..100_000]);
    println!("  two batches at once: the same rows");

    // the process-wide Stop
    let t = Instant::now();
    let r = std::thread::scope(|s| {
        s.spawn(|| {
            std::thread::sleep(Duration::from_millis(200));
            sagebrush_interrupt::request();
        });
        sagebrush_interrupt::catch(|| all_local_data_batch(&k, &big, all))
    });
    let took = t.elapsed();
    sagebrush_interrupt::clear();
    println!("process-wide Stop at 200 ms: stopped {}, ended at {:.0} ms", r.is_err(), took.as_secs_f64() * 1000.0);
    assert!(all_local_data_batch(&k, &cs[..2000], all) == one[..2000]);
    // the session's Stop
    let flag = Arc::new(AtomicBool::new(false));
    let f2 = flag.clone();
    let t = Instant::now();
    let r = std::thread::scope(|s| {
        s.spawn(move || {
            std::thread::sleep(Duration::from_millis(200));
            f2.store(true, Relaxed);
        });
        sagebrush_interrupt::with_session_stop(flag, || sagebrush_interrupt::catch(|| all_local_data_batch(&k, &big, all)))
    });
    println!("session Stop at 200 ms: stopped {}, ended at {:.0} ms", r.is_err(), t.elapsed().as_secs_f64() * 1000.0);
    assert!(all_local_data_batch(&k, &cs[..2000], all) == one[..2000]);
    println!("the next calls are right");
}
