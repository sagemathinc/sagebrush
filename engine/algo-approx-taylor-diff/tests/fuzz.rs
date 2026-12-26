//! The functions that take callbacks, with made-up values, options and answers (the shared harness can't make these callbacks).
//! Nothing may panic, hang, or call f outside its bounds or at a non-finite argument.
use taylor_diff::*;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E3779B97F4A7C15);
        let z = (self.0 ^ (self.0 >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
        let z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
        z ^ (z >> 31)
    }
    fn n(&mut self, k: u64) -> u64 {
        self.next() % k
    }
    fn f64(&mut self) -> f64 {
        match self.n(18) {
            0 => 0.0, 1 => -0.0, 2 => f64::NAN, 3 => f64::INFINITY, 4 => f64::NEG_INFINITY, 5 => f64::MAX, 6 => f64::MIN_POSITIVE, 7 => 5e-324, 8 | 9 => f64::from_bits(self.next()),
            10 => 1.0, 11 => -1.0, 12 => 0.5, 13 => 1e300, 14 => 1e20, 15 => self.n(100) as f64, _ => self.next() as f64 / 9.2e18 - 1.0,
        }
    }
    fn finite(&mut self) -> f64 {
        loop {
            let v = self.f64();
            if v.is_finite() { return v; }
        }
    }
}
/// one of many functions, chosen by `kind`; some answer at random
fn f(kind: u64, x: f64, r: &mut Rng) -> f64 {
    match kind % 16 {
        0 => x.exp(), 1 => x.sin(), 2 => x.ln(), 3 => x.sqrt(), 4 => 1.0 / x, 5 => x * x * x, 6 => x.abs(), 7 => r.f64(), 8 => r.finite(), 9 => x.floor(), 10 => 0.0, 11 => f64::NAN,
        12 => if x > 1.0 { f64::INFINITY } else { x }, 13 => x * 1e300, 14 => x * 5e-324, _ => (x * 1e9).sin() + x,
    }
}
fn options(r: &mut Rng) -> Options {
    let mut o = Options::default();
    if r.n(3) == 0 { o.scale = Some(r.f64()); }
    if r.n(3) == 0 { o.lower = r.f64(); }
    if r.n(3) == 0 { o.upper = r.f64(); }
    if r.n(4) == 0 { o.rtol = r.f64(); }
    if r.n(4) == 0 { o.atol = r.f64(); }
    if r.n(4) == 0 { o.noise = r.f64(); }
    if r.n(4) == 0 { o.max_levels = r.n(1100) as usize; }
    o.direction = [Direction::Auto, Direction::Auto, Direction::Central, Direction::Forward, Direction::Backward][r.n(5) as usize];
    o
}

#[test]
fn callbacks() {
    let rounds = std::env::var("FUZZ").ok().and_then(|s| s.parse().ok()).unwrap_or(20_000u64);
    let mut most = 0;
    let mut done = [0usize; 5];
    for seed in 0..rounds {
        let mut r = Rng(seed);
        let (o, x, kind, k) = (options(&mut r), r.f64(), r.next(), r.n(10) as usize);
        let mut calls = 0usize;
        let stop = if r.n(6) == 0 { r.n(60) as usize } else { usize::MAX };
        let no = || false;
        let mut s = Rng(seed ^ 77);
        let mut g = |y: f64| {
            assert!(y.is_finite() && y >= o.lower && y <= o.upper, "seed {seed}: called at {y}");
            calls += 1;
            if calls > stop { Err(calls) } else { Ok(f(kind, y, &mut s)) }
        };
        match derivative(&mut g, x, k, &o, &no) {
            Ok(e) => {
                done[0] += 1;
                assert!(e.error >= 0.0 && e.nfev == calls && (e.value.is_nan() == (e.status == Status::NonFinite)), "seed {seed}: {e:?}");
                assert!(calls <= 1200 + 46 * o.max_levels, "seed {seed}: {calls} calls");
                most = most.max(calls);
            }
            Err(Error::Callback(c)) => assert!(c == stop + 1 && c == calls, "seed {seed}"),
            Err(_) => (),
        }
        if seed % 4 == 0 {
            let m = r.n(4) as usize;
            let v: Vec<f64> = (0..m).map(|_| r.finite()).collect();
            let b: Vec<(f64, f64)> = v.iter().map(|x| if r.n(2) == 0 { (f64::NEG_INFINITY, f64::INFINITY) } else { (x - r.f64().abs(), x + r.f64().abs()) }).collect();
            let inside = |y: &[f64]| y.iter().zip(&b).all(|(y, b)| y.is_finite() && *y >= b.0 && *y <= b.1);
            let o = Options { max_levels: 4 + r.n(60) as usize, lower: f64::NEG_INFINITY, upper: f64::INFINITY, ..o };
            let mut s = Rng(seed ^ 5);
            let n = r.n(4) as usize;
            if let Ok(j) = jacobian(&mut |y, w| { assert!(inside(y), "seed {seed}"); w.iter_mut().enumerate().for_each(|(i, w)| *w = y.iter().map(|y| f(kind + i as u64, *y, &mut s)).sum()); Ok::<(), ()>(()) }, &v, n, Some(&b), &o, &no) {
                assert_eq!((j.value.len(), j.error.len(), j.status.len()), (n * m, n * m, n * m));
                done[1] += 1;
            }
            if let Ok(h) = hessian(&mut |y| { assert!(inside(y), "seed {seed}"); Ok::<f64, ()>(y.iter().map(|y| f(kind, *y, &mut s)).product()) }, &v, Some(&b), &o, &no) {
                assert!(taylor_diff_check::symmetric(m, &h.value), "seed {seed}");
                done[2] += 1;
            }
        }
        let c = |z: Complex, s: &mut Rng| Complex::new(f(kind, z.re, s), if kind % 3 == 0 { 0.0 } else { f(kind / 16, z.im, s) });
        if complex_step(&mut |z| Ok::<Complex, ()>(c(z, &mut s)), x, r.n(2) == 0, &no).is_ok() {
            done[3] += 1;
        }
        let p = ScipyOptions { atol: r.f64(), rtol: r.f64(), maxiter: r.n(30) as usize, order: r.n(70) as usize, initial_step: r.f64(), step_factor: if r.n(2) == 0 { 2.0 } else { r.f64() }, step_direction: r.f64() };
        if let Ok(v) = scipy_derivative(&mut |y, v| { assert!(y.is_finite()); v.iter_mut().for_each(|v| *v = f(kind, y, &mut s)); Ok::<(), ()>(()) }, r.f64(), 2, &p, &no) {
            assert_eq!(v.len(), 2);
            done[4] += 1;
        }
    }
    println!("{done:?} results; at most {most} calls for one derivative");
    assert!(done.iter().all(|d| *d > 100), "{done:?}");
}
