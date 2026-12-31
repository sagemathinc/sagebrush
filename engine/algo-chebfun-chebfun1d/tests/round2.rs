//! Findings of the first round of reviews; every test here failed on the version that was reviewed.
use sagebrush_chebfun1d::*;
use std::f64::consts::{PI, TAU};

const GO: Cancel = &|| false;

/// The number of random cases: a tenth in `cargo test`, all of them if CHEBFUN1D_FULL is set (the numbers in RESULTS.md).
fn cases(n: usize) -> usize {
    if std::env::var_os("CHEBFUN1D_FULL").is_some() { n } else { n / 10 }
}

fn run(f: &dyn Fn(f64) -> f64, a: f64, b: f64, split: bool) -> Outcome<f64> {
    let mut g = |x: &[f64], y: &mut [f64]| x.iter().zip(y).for_each(|(&x, y)| *y = f(x));
    build(&mut g, a, b, &Options { split, ..Options::default() }, GO).unwrap()
}

fn series(c: Vec<f64>) -> Cheb<f64> {
    Cheb::from_coeffs(-1.0, 1.0, c).unwrap()
}

/// Largest error on a grid and near the given points.
fn error(p: &Cheb<f64>, f: &dyn Fn(f64) -> f64, near: &[f64]) -> f64 {
    let (a, b) = p.domain();
    let grid = (0..2000).map(|i| a + (b - a) * ((i as f64 * 0.6180339887498949) % 1.0));
    let close = near.iter().flat_map(|k| (1..16).flat_map(move |d| [k - 10f64.powi(-d), k + 10f64.powi(-d)]));
    grid.chain(close).filter(|x| (a..=b).contains(x)).map(|x| (p.eval(x).unwrap() - f(x)).abs()).fold(0.0, f64::max)
}

#[test]
fn hinges_are_found_when_splitting() {
    // max(sin(w x), 0.3): two kinks per period, at every distance from the ends of the pieces
    let s = 0.3f64.asin();
    for w in (1..=200).step_by(10 / cases(10)) {
        let w = w as f64;
        let f = |x: f64| (w * x).sin().max(0.3);
        let kinks: Vec<f64> = (0..33).flat_map(|k| [(TAU * k as f64 + s) / w, (TAU * k as f64 + PI - s) / w]).filter(|x| *x < 1.0).collect();
        let p = run(&f, 0.0, 1.0, true).resolved().unwrap_or_else(|| panic!("{w} unresolved"));
        let e = error(&p, &f, &kinks);
        assert!(e < 2e-12, "{w}: {e:e}");
        let cuts = p.breakpoints();
        for k in &kinks {
            // SPEC.md 2: within 100 ulp
            assert!(cuts.iter().any(|c| (c - k).abs() < 100.0 * f64::EPSILON * k), "{w}: {k} {cuts:?}");
        }
    }
}

#[test]
fn hinges_far_from_the_origin() {
    let mut s = 5u64;
    let mut rnd = || {
        s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (s >> 11) as f64 / (1u64 << 53) as f64
    };
    for i in 0..cases(200) {
        let (w, e) = (1.0 + 100.0 * rnd(), 6.0 * rnd());
        let (a, b) = [(0.0, 1.0), (-3.0, 2.0), (5.0, 7.0), (100.0, 101.0), (-1.0, 0.5)][i % 5];
        let f = |x: f64| (w * x + e).sin().abs().max(0.3);
        let p = run(&f, a, b, true).resolved().unwrap_or_else(|| panic!("{w} {e} [{a},{b}] unresolved"));
        let cuts = p.breakpoints();
        assert!(error(&p, &f, &cuts) < 2e-12 * (b.abs() / (b - a)).max(1.0), "{w} {e} [{a},{b}]");
    }
}

#[test]
fn moving_the_interval_resolves_nothing() {
    // unresolved on [0,1], so also on [a, a+1]; smooth functions stay resolved, up to the rounding of x
    for a in [0.0, 1e3, 1e4, 45000.0, 2460000.0] {
        assert!(!run(&|x| (x - a - 0.3).abs(), a, a + 1.0, false).is_resolved(), "abs {a}");
        assert!(!run(&|x| (x - a).sqrt(), a, a + 1.0, false).is_resolved(), "sqrt {a}");
        assert!(!run(&|x| (x - a - 0.3).max(0.0), a, a + 1.0, false).is_resolved(), "hinge {a}");
        let f = |x: f64| (20.0 * (x - a)).sin();
        let p = run(&f, a, a + 1.0, false).resolved().expect("sine");
        assert!(error(&p, &f, &[]) < 1e-14 + 100.0 * a * f64::EPSILON, "{a}");
        let f = |x: f64| (x - a - 0.3).abs();
        let p = run(&f, a, a + 1.0, true).resolved().expect("abs, split");
        assert!(p.pieces().len() == 2 && error(&p, &f, &[a + 0.3]) < 1e-15 + 4.0 * a * f64::EPSILON, "{a}");
    }
}

#[test]
fn a_small_kink_isnt_taken_for_noise() {
    // the plateau rule alone accepts this with 77 coefficients and an error of 4e-9
    let f = |x: f64| x.exp() + 1e-6 * (x - 0.3).abs();
    assert!(!run(&f, 0.0, 1.0, false).is_resolved());
    let p = run(&f, 0.0, 1.0, true).resolved().unwrap();
    assert!(p.pieces().len() == 2 && error(&p, &f, &[0.3]) < 1e-14);
    // real noise of the callback is still accepted
    let g = |x: f64| x.exp() + 1e-13 * (1e9 * x).sin();
    assert!(run(&g, 0.0, 1.0, false).is_resolved());
}

#[test]
fn subdivision_lowers_the_degree() {
    // counted in questions to `cancel`, whose number grows with the work and doesn't depend on the machine
    let work = |c: Vec<f64>, want: usize| {
        let n = std::cell::Cell::new(0u64);
        let r = series(c).roots(&|| { n.set(n.get() + 1); false }).unwrap();
        assert_eq!(r.iter().filter(|r| r.certified && r.count == 1).count(), want);
        n.get()
    };
    let t = |n: usize| [vec![0.0; n], vec![1.0]].concat();
    let (w1, w2) = (work(t(1000), 1000), work(t(4000), 4000));
    assert!(w2 < 24 * w1 && w2 < 60_000, "{w1} {w2}");
    let w = work(vec![1.0; 4001], 4000);
    assert!(w < 60_000, "{w}");
}

#[test]
fn no_overflow_when_the_result_is_finite() {
    let c = |p: Result<Cheb<f64>, Error>| p.unwrap().pieces()[0].coeffs().to_vec();
    let near = |a: f64, b: f64| assert!((a - b).abs() <= 1e-15 * b.abs(), "{a:e} {b:e}");
    let (big, small) = (series(vec![1.7e308]), series(vec![1e-300]));
    near(c(big.mul(&small, GO))[0], 1.7e8);
    near(c(small.mul(&big, GO))[0], 1.7e8);
    let (p, q) = (series(vec![1.5e308, 1e307]), series(vec![0.0, 1e-10]));
    for r in [c(p.mul(&q, GO)), c(q.mul(&p, GO))] {
        assert!((r[1] / 1.5e298 - 1.0).abs() < 1e-14, "{r:?}");
    }
    let k = Cheb::from_coeffs(0.0, 1.0, vec![1.5e308]).unwrap();
    near(k.integral().unwrap(), 1.5e308);
    near(k.antiderivative().unwrap().eval(1.0).unwrap(), 1.5e308);
    near(k.norm1(GO).unwrap(), 1.5e308);
    let d = Cheb::from_coeffs(0.0, 2e10, vec![0.0, 1.5e308]).unwrap().derivative().unwrap();
    near(d.eval(1.0).unwrap(), 1.5e298);
    // still an error when it isn't
    assert_eq!(big.mul(&big, GO).err(), Some(Error::Overflow));
}

#[test]
fn compose_keeps_all_breakpoints() {
    let n = 1500;
    let breakpoints: Vec<f64> = (1..n).map(|i| i as f64).collect();
    let o = Options { breakpoints: breakpoints.clone(), max_pieces: n, ..Options::default() };
    let mut f = |x: &[f64], y: &mut [f64]| x.iter().zip(y).for_each(|(x, y)| *y = x - x.floor().min(n as f64 - 1.0));
    let p = build(&mut f, 0.0, n as f64, &o, GO).unwrap().resolved().unwrap();
    let mut h = |v: &[f64], y: &mut [f64]| v.iter().zip(y).for_each(|(v, y)| *y = v * v);
    let q = p.compose(&mut h, &Options::default(), GO).unwrap().resolved().unwrap();
    assert_eq!(q.pieces().len(), n);
    assert!((q.integral().unwrap() - n as f64 / 3.0).abs() < 1e-9);
    // the name of the error says which option was too small
    let o = Options { breakpoints, ..Options::default() };
    assert_eq!(build(&mut f, 0.0, n as f64, &o, GO).err(), Some(Error::BadOption("max_pieces")));
}

#[test]
fn short_pieces_beside_a_singularity() {
    // on a short piece the second tolerance follows the variation of f there, not the largest value anywhere
    for a in [0.0, 10.0, 1e3, 45000.0] {
        let e = a + 0.3;
        let f = |x: f64| (x - e).abs().sqrt();
        assert!(!run(&f, a, a + 1.0, true).is_resolved(), "{a}");
        let f = |x: f64| (x - e).abs().powf(1.5);
        let p = run(&f, a, a + 1.0, true).resolved().expect("power 1.5");
        assert!(error(&p, &f, &[e]) < 2e-14 + 4.0 * a * f64::EPSILON, "{a}");
    }
}
