//! The exact functions against other formulas and their limits.
use combinatorial_check as check;
use combinatorial_float::*;
use sagebrush_bigint::BigInt;
fn b(n: i64) -> BigInt {
    BigInt::from(n)
}
#[test]
fn pascal_and_factorials() {
    let mut row = vec![b(1)];
    for n in 0..400i64 {
        for (k, c) in row.iter().enumerate() {
            assert_eq!(comb_exact(&b(n), &b(k as i64)).unwrap(), *c, "{n} {k}");
        }
        let mut next = vec![b(1)];
        next.extend(row.windows(2).map(|w| &w[0] + &w[1]));
        next.push(b(1));
        row = next;
    }
    let mut f = b(1);
    for n in 1..300i64 {
        f = f * n;
        assert_eq!(factorial_exact(&b(n)).unwrap(), f);
        assert_eq!(factorial2_exact(&b(n)).unwrap() * factorial2_exact(&b(n - 1)).unwrap(), f);
        for k in 1..8 {
            let rest = factorialk_exact(&b((n - k).max(0)), &b(k)).unwrap();
            assert_eq!(factorialk_exact(&b(n), &b(k)).unwrap(), rest * n, "{n} {k}");
        }
        let k = n / 3;
        assert_eq!(perm_exact(&b(n), &b(k)).unwrap() * factorial_exact(&b(n - k)).unwrap(), f);
    }
}
#[test]
fn the_two_ways_to_a_binomial_agree() {
    // by primes for j >= n/256, by a quotient otherwise: both sides of the switch, by C(n+1, j) (n+1-j) = (n+1) C(n, j)
    for n in [16384i64, 20_479, 20_480, 100_000, 1_000_003] {
        for j in [63, 64, 65, n / 256 - 1, n / 256, n / 256 + 1, n / 2] {
            let (a, c) = (comb_exact(&b(n), &b(j)).unwrap(), comb_exact(&b(n + 1), &b(j)).unwrap());
            assert!(c * (n + 1 - j) == a * (n + 1), "{n} {j}");
        }
    }
}
#[test]
fn stirling_numbers() {
    let mut row = vec![b(1)];
    for n in 0..150i64 {
        for (k, s) in row.iter().enumerate() {
            assert_eq!(stirling2_exact(&b(n), &b(k as i64)).unwrap(), *s, "{n} {k}");
        }
        let mut next = vec![b(0)];
        for k in 1..=row.len() {
            next.push(row.get(k).map_or(b(0), |s| s * k as i64) + &row[k - 1]);
        }
        row = next;
    }
    // large k: Newton's identities in check/
    for d in [1usize, 2, 3, 7, 40, 65] {
        for k in [2 * d as i64 - 1, 2 * d as i64, 2 * d as i64 + 1, 1000, 1 << 40] {
            if k >= 1 {
                assert_eq!(stirling2_exact(&b(k + d as i64), &b(k)).unwrap(), check::stirling2_exact(&b(k), d), "{k} {d}");
            }
        }
    }
}
#[test]
fn binomials_by_a_quotient() {
    // j! C(n, j) = n(n-1)...(n-j+1), by the check's plain products
    let big = [b(1 << 40) + 1, (b(1) << 64u32) - 1, b(1) << 64u32, (b(1) << 64u32) + 1, (b(1) << 90u32) + 12345, b(3).pow(300)];
    for n in &big {
        for j in [1u64, 2, 3, 4, 5, 6, 7, 30, 31, 32, 63, 64, 121, 1000] {
            let (mut p, mut q) = (b(1), b(1));
            for i in 0..j {
                p = p * (n - i);
                q = q * (i + 1);
            }
            assert!(comb_exact(n, &b(j as i64)).unwrap() * q == p, "{n} {j}");
        }
    }
}
/// The numbers that were slow, on a clock with room for a slow machine.
#[test]
fn no_call_is_slow_because_n_is_huge() {
    let t = std::time::Instant::now();
    let n = b(1) << 98689u32;
    assert_eq!(stirling2_exact(&n, &(&n - 85)).unwrap().bits(), 16776619);
    assert!(t.elapsed().as_secs() < 15, "{:?}", t.elapsed());
    // the result has the size of C(2^27, 2^21), but the numerator is 3.6 times as long
    let (n, j) = ((1i64 << 27) + 1, 1i64 << 21);
    let c = comb_exact(&b(n), &b(j)).unwrap();
    assert!(c * (n - j) == comb_exact(&b(n - 1), &b(j)).unwrap() * n);
    assert!(t.elapsed().as_secs() < 25, "{:?}", t.elapsed());
}
#[test]
fn outside_and_limits() {
    let huge = b(1) << 400u32;
    let zero = b(0);
    for (n, k) in [(-1, 0), (-1, 2), (-3, -3), (5, -1), (3, 5)] {
        assert_eq!(comb_exact(&b(n), &b(k)).unwrap(), zero);
        assert_eq!(perm_exact(&b(n), &b(k)).unwrap(), zero);
        assert_eq!(stirling2_exact(&b(n), &b(k)).unwrap(), zero);
    }
    for (n, k, c) in [(0, 0, 1), (3, 5, 21), (5, -1, 0), (-1, 2, 0), (-1, 0, 0), (-3, -3, 0), (0, 5, 0), (3, 0, 1)] {
        assert_eq!(comb_repetition_exact(&b(n), &b(k)).unwrap(), b(c), "{n} {k}");
    }
    assert_eq!(factorial_exact(&b(-3)).unwrap(), zero);
    assert_eq!(factorial_exact(&zero).unwrap(), b(1));
    assert_eq!(factorialk_exact(&b(3), &zero), Err(Error::Order));
    assert_eq!(comb_exact(&huge, &b(2)).unwrap(), &huge * (&huge - 1) / 2);
    assert_eq!(comb_exact(&huge, &(&huge - 1)).unwrap(), huge);
    assert_eq!(factorialk_exact(&huge, &(&huge - 7)).unwrap(), &huge * 7);
    assert_eq!(perm_exact(&huge, &b(3)).unwrap(), &huge * (&huge - 1) * (&huge - 2));
    // S(n, n-1) = C(n, 2)
    assert_eq!(stirling2_exact(&huge, &(&huge - 1)).unwrap(), &huge * (&huge - 1) / 2);
    let half = &huge / 2;
    for r in [
        comb_exact(&huge, &half),
        perm_exact(&huge, &huge),
        factorial_exact(&huge),
        factorialk_exact(&huge, &b(3)),
        stirling2_exact(&huge, &half),
        stirling2_exact(&huge, &b(2)),
    ] {
        assert_eq!(r, Err(Error::TooLarge));
    }
}
#[test]
fn an_interrupt_stops_every_long_calculation() {
    use std::sync::{atomic::AtomicBool, atomic::Ordering::Relaxed, Arc};
    type Call = fn() -> Result<BigInt, Error>;
    let calls: [Call; 6] = [
        || factorial_exact(&b(200_000)),
        || comb_exact(&b(1_000_000), &b(500_000)),
        || comb_exact(&(b(1) << 90u32), &b(20_000)),
        || perm_exact(&(b(1) << 90u32), &b(20_000)),
        || stirling2_exact(&b(2000), &b(1000)),
        || stirling2_exact(&b(200_000), &b(199_500)),
    ];
    for f in calls {
        // (a session of this thread: other tests run at the same time)
        let stop = Arc::new(AtomicBool::new(false));
        let r = sagebrush_interrupt::with_session_stop(stop.clone(), || {
            stop.store(true, Relaxed);
            sagebrush_interrupt::catch(f)
        });
        assert!(r.is_err());
        assert!(f().is_ok());
    }
}
/// From a request to stop until the call returns, at several moments of the call.
#[test]
fn a_stop_is_soon_obeyed() {
    stop_at(&[4]);
}
#[test]
#[ignore = "long: cargo test --release -- --ignored"]
fn a_stop_is_soon_obeyed_full() {
    stop_at(&[1, 2, 3, 4, 5, 6, 7, 8, 9]);
}
fn stop_at(parts: &[u32]) {
    use std::{sync::atomic::{AtomicBool, Ordering::Relaxed}, sync::Arc, thread::sleep, time::Duration, time::Instant};
    let huge = b(1) << 98689u32;
    let calls: [&dyn Fn() -> Result<BigInt, Error>; 3] =
        [&|| comb_exact(&(b(1 << 40) + 1), &b(610_000)), &|| stirling2_exact(&huge, &(&huge - 85)), &|| factorial_exact(&b(850_000))];
    for (i, f) in calls.iter().enumerate() {
        let t = Instant::now();
        assert!(f().is_ok());
        let full = t.elapsed();
        for &part in parts {
            let stop = Arc::new(AtomicBool::new(false));
            let (s, wait) = (stop.clone(), full * part / 10);
            let (r, end, asked) = sagebrush_interrupt::with_session_stop(stop, || {
                let asked = std::thread::spawn(move || {
                    sleep(wait);
                    s.store(true, Relaxed);
                    Instant::now()
                });
                (sagebrush_interrupt::catch(f), Instant::now(), asked)
            });
            let late = end.saturating_duration_since(asked.join().unwrap());
            println!("call {i}, {full:?}, stopped at {part}/10: {late:?} later, {}", r.is_err());
            assert!(late < Duration::from_millis(1500), "call {i}: {late:?}");
        }
    }
}
