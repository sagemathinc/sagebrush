//! Findings of the third round of reviews; every test here failed on the version that was reviewed.
use sagebrush_chebfun1d::*;

const GO: Cancel = &|| false;

/// The number of random cases: a tenth in `cargo test`, all of them if CHEBFUN1D_FULL is set (the numbers in RESULTS.md).
fn cases(n: usize) -> usize {
    if std::env::var_os("CHEBFUN1D_FULL").is_some() { n } else { n / 10 }
}

fn real(f: impl Fn(f64) -> f64, a: f64, b: f64, o: &Options) -> Outcome<f64> {
    build(&mut |x: &[f64], y: &mut [f64]| x.iter().zip(y).for_each(|(&x, y)| *y = f(x)), a, b, o, GO).unwrap()
}
/// r(x) exp(ikx)
fn wave(r: impl Fn(f64) -> f64, k: f64, a: f64, b: f64, o: &Options) -> Cheb<C64> {
    let f = |x: f64| C64::new(r(x) * (k * x).cos(), r(x) * (k * x).sin());
    build(&mut |x: &[f64], y: &mut [C64]| x.iter().zip(y).for_each(|(&x, y)| *y = f(x)), a, b, o, GO).unwrap().resolved().unwrap()
}
fn split() -> Options {
    Options { split: true, ..Options::default() }
}
fn at(breakpoints: Vec<f64>) -> Options {
    Options { breakpoints, ..Options::default() }
}
struct Rng(u64);
impl Rng {
    fn next(&mut self, a: f64, b: f64) -> f64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        a + (b - a) * ((self.0 >> 11) as f64 / (1u64 << 53) as f64)
    }
}

#[test]
fn complex_zeros_far_from_the_origin() {
    // the two inputs of the review
    for (a, z1, z2, k) in [(100.0, 100.35, 100.85, 60.0), (10.0, 10.3035237853259, 10.636527715929073, 25.243336036224377)] {
        let r = wave(|x| (x - z1) * (x - z2), k, a, a + 1.0, &Options::default()).roots(GO).unwrap();
        assert!(r.len() == 2 && (r[0].x - z1).abs() < 1e-12 && (r[1].x - z2).abs() < 1e-12, "{r:?}");
    }
    let mut g = Rng(41);
    for (a, b) in [(-1.0, 1.0), (10.0, 11.0), (100.0, 101.0), (1000.0, 1010.0), (1e5, 1e5 + 1.0)] {
        for i in 0..cases(120) {
            let w = b - a;
            let z = [a + w * g.next(0.1, 0.45), a + w * g.next(0.55, 0.9)];
            let k = g.next(-100.0, 100.0) / w;
            let o = [Options::default(), split(), at(vec![z[1]])][i % 3].clone();
            let r = wave(|x| (x - z[0]) * (x - z[1]), k, a, b, &o).roots(GO).unwrap();
            assert!(r.len() == 2 && r.iter().zip(z).all(|(r, z)| (r.x - z).abs() < 1e-9 * w && r.count == 1), "[{a},{b}] {k} {z:?} {r:?}");
        }
    }
}

#[test]
fn complex_zeros_of_derivatives_and_near_misses() {
    let mut g = Rng(42);
    for i in 0..cases(60) as i32 {
        // the m-th derivative of (x-z)^(m+1) exp(ikx) has one real zero
        let (k, z, m) = (g.next(5.0, 200.0), g.next(-0.8, 0.8), 1 + i % 3);
        let mut p = wave(|x| (x - z).powi(m + 1), k, -1.0, 1.0, &Options::default());
        for _ in 0..m {
            p = p.derivative().unwrap();
        }
        let r = p.roots(GO).unwrap();
        assert!(r.len() == 1 && (r[0].x - z).abs() < [1e-11, 1e-9, 1e-7][m as usize - 1], "{k} {z} {m} {r:?}");
        // two zeros a millionth apart stay two, a double one counts twice
        let r = wave(|x| (x - z) * (x - z - 1e-6), k / 20.0, -1.0, 1.0, &Options::default()).roots(GO).unwrap();
        assert!(r.len() == 2 && r[0].count + r[1].count == 2, "{r:?}");
        // |f| >= 1e-11 has no zero
        let f = |x: f64| C64::new((x - z) * (k * x).cos() - 1e-11 * (k * x).sin(), (x - z) * (k * x).sin() + 1e-11 * (k * x).cos());
        let mut f = |x: &[f64], y: &mut [C64]| x.iter().zip(y).for_each(|(&x, y)| *y = f(x));
        let p = build(&mut f, -1.0, 1.0, &Options::default(), GO).unwrap().resolved().unwrap();
        assert!(p.roots(GO).unwrap().is_empty());
    }
}

#[test]
fn the_middle_of_a_wide_flat_stretch() {
    for m in [8e307, 9e307, 1e308, f64::MAX] {
        let r = real(|_| 0.0, -m, m, &at(vec![1.0])).resolved().unwrap().roots(GO).unwrap();
        assert!(r.len() == 1 && (r[0].x, r[0].lo, r[0].hi, r[0].flat) == (0.0, -m, m, true), "{r:?}");
    }
}

#[test]
fn a_bump_on_a_piece_wider_than_the_largest_double() {
    // found while repairing the last one: `b - a` overflowed, and the test beside a breakpoint accepted everything
    for c in [0.35, 0.42, 0.5] {
        let f = |x: f64| ((x / 1e308 - 0.9).max(0.0)).max(1.0 - (x / 1e308 - c).abs() / 0.02);
        assert!(!real(f, -1e308, 1e308, &Options { max_len: 1025, ..at(vec![0.9e308]) }).is_resolved(), "{c}");
    }
}

#[test]
fn ends_of_clusters_are_in_order() {
    let mut g = Rng(7);
    for i in 0..cases(4000) {
        let z = if i == 0 { 10.953845057224068 } else { g.next(10.05, 10.95) };
        let p = real(|x| (x - z).powi(2) * (1.0 + x * x), 10.0, 11.0, &Options::default()).resolved().unwrap();
        for r in p.roots(GO).unwrap() {
            assert!(r.lo <= r.x && r.x <= r.hi, "{z} {r:?}");
        }
    }
}

#[test]
fn compose_keeps_the_breakpoint_of_p() {
    let p = real(|x| if x < 0.3 { 1.0 } else { 2.0 }, -1.0, 1.0, &split()).resolved().unwrap();
    for d in [-1e-13, -1e-14, 0.0, 1e-14, 1e-13] {
        let q = p.compose(&mut |v: &[f64], y: &mut [f64]| y.copy_from_slice(v), &at(vec![0.5, 0.3 + d]), GO).unwrap();
        assert_eq!(q.resolved().expect("resolved").breakpoints(), [p.breakpoints()[0], 0.5], "{d}");
    }
}

#[test]
fn a_jump_with_the_middle_value() {
    let sign = |x: f64| if x > 0.0 { 1.0 } else if x < 0.0 { -1.0 } else { 0.0 };
    let e = -0.7319166055056705;
    let p = real(|x| x.sin() + sign(x - e), -2.830972339303325, 1.690020197960834, &split()).resolved().unwrap();
    assert_eq!(p.breakpoints(), [e]);
    let mut g = Rng(43);
    for i in 0..cases(600) {
        let (a, b, w) = (g.next(-3.0, 0.0), g.next(0.5, 3.0), g.next(0.5, 5.0));
        let e = a + (b - a) * g.next(0.05, 0.95);
        let f = |x: f64| if i % 2 == 0 { (w * x).sin() + sign(x - e) } else { x.exp() * (1.5 + 0.4 * sign(x - e)) };
        let p = real(f, a, b, &split()).resolved().unwrap_or_else(|| panic!("{i} unresolved"));
        assert!(p.pieces().len() == 2 && (p.breakpoints()[0] - e).abs() <= 2.0 * f64::EPSILON * e.abs().max(1e-3), "{i} {e} {:?}", p.breakpoints());
    }
}

#[test]
fn a_constant_with_a_small_tail() {
    let run = |w: f64, c: f64, a: f64, b: f64| {
        let f = |x: f64| (w * x).tanh() - c;
        let p = real(f, a, b, &Options::default()).resolved().unwrap_or_else(|| panic!("{w} {c} [{a},{b}]"));
        let x = (0..500).map(|i| (a + (b - a) * i as f64 / 499.0).min(b));
        let e = x.map(|x| (p.eval(x).unwrap() - f(x)).abs()).fold(0.0, f64::max);
        // SPEC.md 2, step 4: 64 eps and up to 1024 eps for noise, times the largest |f|, which is below 2
        assert!(e < 2.0 * 1088.0 * f64::EPSILON && p.len() < 200, "{w} {c} [{a},{b}]: {e:e}, {}", p.len());
    };
    run(11.0, 0.0, 1.3, 7.5);
    run(6.2330676614499225, 0.6524269263667506, 2.4592795317892575, 7.6755160537643885);
    let mut g = Rng(44);
    for _ in 0..cases(300) {
        let a = g.next(0.5, 3.0);
        run(g.next(1.0, 12.0), g.next(-1.0, 1.0), a, a + g.next(1.0, 6.0));
    }
}
