//! The batch call: the same rows for any number of threads, each row as if alone, and both Stops.
//! (The large cases, 200,000 curves and an emptied cache of primes, are in examples/ec_nf_batch_check.rs.)
use sagebrush_bigint::BigInt;
use sagebrush_ec_nf::{all_local_data, all_local_data_batch, batch_threads, Curve};
use sagebrush_nf::{Elt, Field};
use std::sync::atomic::AtomicBool;
use std::sync::Arc;

fn field(f: &[i64]) -> Field {
    Field::new(&f.iter().map(|&c| BigInt::from(c)).collect::<Vec<_>>()).unwrap()
}

fn curves(n: usize, seed: u64) -> Vec<Curve> {
    let mut s = seed;
    let mut rnd = |m: u64| {
        s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        ((s >> 33) % m) as i64
    };
    (0..n).map(|_| std::array::from_fn(|i| Elt::from_i64(&[(rnd(7) - 3) * 6i64.pow(rnd([2, 2, 3, 3, 4][i]) as u32), rnd(7) - 3]))).collect()
}

#[test]
fn same_rows_for_any_threads() {
    let k = field(&[1, 0, 1]);
    let mut cs = curves(600, 5);
    // a singular one, and one with a prime factor of the discriminant's norm above 2^32
    cs.insert(17, std::array::from_fn(|_| Elt::from_i64(&[0, 0])));
    cs.insert(40, [Elt::from_i64(&[0, 0]), Elt::from_i64(&[0, 0]), Elt::from_i64(&[0, 0]), Elt::from_i64(&[4294967311, 0]), Elt::from_i64(&[1, 0])]);
    let alone: Vec<_> = cs.iter().map(|a| all_local_data(&k, a)).collect();
    assert_eq!(alone[17], Ok(None));
    assert!(alone[40].is_err(), "{:?}", alone[40]);
    for t in [1, 2, 3, 8, 1000] {
        assert_eq!(all_local_data_batch(&k, &cs, t), alone, "threads = {t}");
    }
    assert!(all_local_data_batch(&k, &[], 4).is_empty());
    assert_eq!(all_local_data_batch(&k, &cs[..1], 4), alone[..1]);
}

#[test]
fn thread_counts() {
    assert!(batch_threads(Some(0)).is_err());
    assert_eq!(batch_threads(Some(3)), Ok(3));
    assert!(batch_threads(None).unwrap() >= 1);
}

#[test]
fn a_session_stop_ends_every_worker() {
    let k = field(&[1, 0, 1]);
    let cs = curves(200_000, 9);
    let flag = Arc::new(AtomicBool::new(false));
    let f2 = flag.clone();
    let t = std::time::Instant::now();
    let setter = std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(100));
        f2.store(true, std::sync::atomic::Ordering::Relaxed);
    });
    let r = sagebrush_interrupt::with_session_stop(flag, || sagebrush_interrupt::catch(|| all_local_data_batch(&k, &cs, 4)));
    setter.join().unwrap();
    assert!(r.is_err(), "the batch ran to its end");
    assert!(t.elapsed().as_secs_f64() < 5.0, "{:?}", t.elapsed());
    // the next call is right
    let few = &cs[..50];
    assert_eq!(all_local_data_batch(&k, few, 4), few.iter().map(|a| all_local_data(&k, a)).collect::<Vec<_>>());
}

/// Curves whose discriminants have hard norms: the workers are inside factorizations when the Stop comes.
#[test]
fn a_session_stop_ends_workers_inside_a_factorization() {
    let k = field(&[1, 0, 1]);
    let mut s = 77u64;
    let mut rnd = || {
        s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        ((s >> 11) % 2_000_000_000_000_000) as i64 - 1_000_000_000_000_000
    };
    let cs: Vec<Curve> = (0..400).map(|_| std::array::from_fn(|_| Elt::from_i64(&[rnd(), rnd()]))).collect();
    let flag = Arc::new(AtomicBool::new(false));
    let f2 = flag.clone();
    let setter = std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(1500));
        f2.store(true, std::sync::atomic::Ordering::Relaxed);
    });
    let t = std::time::Instant::now();
    let r = sagebrush_interrupt::with_session_stop(flag, || sagebrush_interrupt::catch(|| all_local_data_batch(&k, &cs, 8)));
    setter.join().unwrap();
    assert!(r.is_err(), "the batch ran to its end");
    assert!(t.elapsed().as_secs_f64() < 4.0, "ended {:?} after it began, the Stop at 1.5 s", t.elapsed());
}
