//! How often `cancel` is asked. In a file by itself, so that nothing else runs at the same time and it can be put beside an older version.
use lsq_polyfit::*;

/// Seconds this thread has been running: on Linux its time on a processor, so that a busy machine doesn't count, elsewhere the clock.
fn now() -> f64 {
    static START: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new(); let on = std::fs::read_to_string("/proc/thread-self/schedstat").ok().and_then(|s| s.split_whitespace().next()?.parse::<u64>().ok()).filter(|v| *v > 0);
    match on { Some(v) => v as f64 * 1e-9, None => START.get_or_init(std::time::Instant::now).elapsed().as_secs_f64() }
}
/// Longest time between calls of `cancel`, and the number of calls. If that is too long, the shortest of up to three runs, because the machine may be busy.
fn gaps<T>(f: impl Fn(&dyn Fn() -> bool) -> Result<T, Error>) -> (f64, u64) {
    let one = || { let last = std::cell::Cell::new(now()); let gap = std::cell::Cell::new(0.0f64); let n = std::cell::Cell::new(0);
        f(&|| { let t = now(); gap.set(gap.get().max(t - last.get())); last.set(t); n.set(n.get() + 1); false }).ok().unwrap(); (gap.get().max(now() - last.get()), n.get()) };
    let limit = 6.0 * unit().min(unit()); let mut a = one(); for _ in 0..2 { if a.0 > limit { a.0 = a.0.min(one().0); } } a
}
fn dd(v: f64) -> Dd { Dd::from_prod(v, 1.0) }
/// The time of 2^20 double-double multiplications and additions here and now: what may pass between two calls is a few times that, whatever the machine and the build.
fn unit() -> f64 {
    let t = now(); let mut s = dd(0.0); let x = dd(1.0 / 3.0); let mut y = dd(1.0); for _ in 0..1 << 20 { y = std::hint::black_box(y); s = s.add(x.mul(y)); } std::hint::black_box(s); now() - t
}
/// Every O(n^3) step asks, for each function by itself. And evaluation at many points, by each function.
#[test]
fn cancel_is_asked_often() {
    let x: Vec<f64> = (0..400).map(|i| (3.1 * i as f64 / 400.0).cos()).collect(); let y: Vec<f64> = x.iter().map(|t| (3.0 * t).sin()).collect(); let even: Vec<usize> = (0..300).step_by(2).collect(); let o = Options { cov: Cov::Unscaled, ..Options::default() }; let zc: Vec<C64> = x.iter().map(|&v| C64::new(v, v * v)).collect(); let yc: Vec<C64> = y.iter().map(|&v| C64::new(v, 1.0)).collect();
    let mut bad = Vec::new(); let mut see = |name: &str, least: u64, (g, n): (f64, u64)| { let u = unit().min(unit()); println!("{name}: {n} calls, longest gap {:.1} units of {:.1} ms", g / u, u * 1e3); if n < least || g > 6.0 * u { bad.push(name.to_string()); } };
    see("numpy cut", 20, gaps(|c| numpy_polyfit(&x, &y, 1, 240, &o, c))); see("numpy all dd", 20, gaps(|c| numpy_polyfit(&x, &y, 1, 120, &Options { rcond: Some(0.0), ..o }, c))); see("series full", 20, gaps(|c| numpy_series_fit(Basis::Chebyshev, &x, &y, 1, &(0..=220).collect::<Vec<_>>(), None, None, &o, c))); see("series list", 20, gaps(|c| numpy_series_fit(Basis::Chebyshev, &x, &y, 1, &even, None, None, &o, c)));
    see("matlab", 20, gaps(|c| matlab_polyfit(&x, &y, 320, true, RankDeficient::Basic, c))); see("matlab deficient", 20, gaps(|c| matlab_polyfit(&x[..200], &y[..200], 400, false, RankDeficient::Basic, c))); see("numpy complex", 20, gaps(|c| numpy_polyfit(&zc, &yc, 1, 120, &o, c))); see("orth", 20, gaps(|c| orth_fit(&zc, &yc, None, 200, c))); see("r_poly", 20, gaps(|c| r_poly(&x, 300, c)));
    // evaluation
    let q: Vec<f64> = (0..40_000).map(|i| (i as f64).sin()).collect(); let go: &dyn Fn() -> bool = &|| false; let m = matlab_polyfit(&x, &y, 30, false, RankDeficient::Basic, go).unwrap(); let v = orth_fit(&x, &y, None, 30, go).unwrap(); let r = r_poly(&x, 30, go).unwrap(); let few = &q[..4000]; let long: Vec<f64> = q.iter().chain(&q).chain(&q).copied().collect(); let line = r_poly(&long, 3, go).unwrap();
    see("polyval", 3, gaps(|c| polyval(&m.p, &q, m.mu, c))); see("polyval_delta", 3, gaps(|c| polyval_delta(&m.p, few, &m.s.r, m.s.df, m.s.normr, m.mu, c))); see("series_eval", 3, gaps(|c| series_eval(Basis::Chebyshev, &m.p, &q, 0.0, 1.0, c))); see("predict", 3, gaps(|c| m.predict(few, c))); see("eval", 3, gaps(|c| v.eval(few, c))); see("RPoly::predict", 3, gaps(|c| r.predict(few, c))); see("lm", 3, gaps(|c| line.lm(&long, c)));
    assert!(bad.is_empty(), "{bad:?}");
}
