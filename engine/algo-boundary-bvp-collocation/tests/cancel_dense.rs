//! A request to stop is seen inside the dense factorization and the pseudoinverse. Its own process: the flag is global.
use bvp_collocation::*;
use std::time::{Duration, Instant};

/// Requests a stop after 100 ms; returns the time from the request to the unwinding.
fn stopped(run: impl FnOnce()) -> Duration {
    sagebrush_interrupt::clear();
    let t = std::thread::spawn(|| {
        std::thread::sleep(Duration::from_millis(100));
        sagebrush_interrupt::request();
        Instant::now()
    });
    let out = std::panic::catch_unwind(std::panic::AssertUnwindSafe(run));
    let end = Instant::now();
    let at = t.join().unwrap();
    sagebrush_interrupt::clear();
    assert!(out.unwrap_err().is::<sagebrush_interrupt::Interrupted>());
    end.saturating_duration_since(at)
}

#[test]
fn dense_parts_stop() {
    // 1200 regions with n = 1: a dense system of order 2400
    let x: Vec<f64> = (0..1200).flat_map(|r| [r as f64, r as f64 + 1.0]).collect();
    let guess = Guess::constant(x, &[0.0], vec![]).unwrap();
    let mut c = FnProblem::<()>::new(|_, _, _, _, f| { f[0] = 1.0; Ok(()) }, |a, b, _, g| { g[0] = a[0]; for r in 1..g.len() { g[r] = a[r] - b[r - 1]; } Ok(()) });
    let t = stopped(|| { let _ = solve(&mut c, &guess, &Options { max_nodes: 10_000, ..Options::bvp4c(1) }); });
    println!("regions: {t:?}");
    assert!(t < Duration::from_secs(1), "{t:?}");
    // a singular term with n = 800
    let n = 800;
    let mut r = 1u64;
    let s: Vec<f64> = (0..n * n).map(|_| { r = r.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (r >> 40) as f64 / 16777216.0 - 0.5 }).collect();
    let mut c = FnProblem::<()>::new(|_, _, _, _, f| { f.fill(0.0); Ok(()) }, |a, _, _, g| { g.copy_from_slice(a); Ok(()) });
    let guess = Guess::constant(vec![0.0, 1.0], &vec![0.0; n], vec![]).unwrap();
    let t = stopped(|| { let _ = solve(&mut c, &guess, &Options { singular_term: Some(s), ..Options::bvp4c(1) }); });
    println!("singular term: {t:?}");
    assert!(t < Duration::from_secs(1), "{t:?}");
}
