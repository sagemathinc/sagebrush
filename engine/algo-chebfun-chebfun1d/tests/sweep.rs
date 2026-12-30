//! "Resolved" on ordinary functions means accurate; roots, extrema and integrals agree with closed forms.
use sagebrush_chebfun1d::*;

const GO: Cancel = &|| false;

/// The number of random cases: a tenth in `cargo test`, all of them if CHEBFUN1D_FULL is set (the numbers in RESULTS.md).
fn cases(n: usize) -> usize {
    if std::env::var_os("CHEBFUN1D_FULL").is_some() { n } else { n / 10 }
}

fn sweep(split: bool) {
    let n = cases(600);
    let mut s = 99u64;
    let mut rnd = |a: f64, b: f64| {
        s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        a + (b - a) * ((s >> 11) as f64 / (1u64 << 53) as f64)
    };
    let (mut resolved, mut worst) = (0, (0.0f64, String::new()));
    for i in 0..n {
        let (a, w, e) = (rnd(-3.0, 1.0), 10f64.powf(rnd(-1.0, 2.0)), rnd(-1.0, 1.0));
        let b = a + 10f64.powf(rnd(-1.0, 0.7));
        let kind = i % if split { 10 } else { 7 };
        let f = |x: f64| match kind {
            0 => (w * x + e).sin(),
            1 => 1.0 / (1.0 + w * (x - e).powi(2)),
            2 => (-w * (x - e).powi(2)).exp(),
            3 => (w * (x - e)).tanh(),
            4 => (x * e).exp() * (w * x).cos(),
            5 => ((x - e).powi(2) + 0.01).sqrt(),
            6 => (x + 4.0).ln() * (w * x).sin() + 1e-3 * x,
            7 => (x - e).abs() * (3.0 * x).cos(),
            8 => if x < e { (w * x).sin() } else { 1.0 + x },
            _ => ((w * x).sin() - e).abs(),
        };
        let mut g = |x: &[f64], y: &mut [f64]| x.iter().zip(y).for_each(|(&x, y)| *y = f(x));
        let r = build(&mut g, a, b, &Options { split, ..Options::default() }, GO).unwrap();
        let Outcome::Resolved(p) = r else { continue };
        resolved += 1;
        let (mut err, mut top) = (0.0f64, 0.0f64);
        for _ in 0..500 {
            let x = rnd(a, b);
            err = err.max((p.eval(x).unwrap() - f(x)).abs());
            top = top.max(f(x).abs());
        }
        assert!(p.max(GO).unwrap().value.max(-p.min(GO).unwrap().value) >= top - 1e-12 * top - err);
        if err / top > worst.0 {
            worst = (err / top, format!("kind {kind} w {w} e {e} [{a},{b}]"));
        }
    }
    println!("split {split}: {resolved} of {n} resolved, largest relative error {:.1e} ({})", worst.0, worst.1);
    assert!(resolved == n && worst.0 < 2e-12, "{resolved} {worst:?}");
}

#[test]
fn one_piece() {
    sweep(false);
}

#[test]
fn with_splitting() {
    sweep(true);
}

#[test]
fn roots_of_sine() {
    // sin(w x + e) on [a, b]: the roots are (k pi - e)/w
    use std::f64::consts::PI;
    for i in (1..300).step_by(10 / cases(10)) {
        let (w, e) = (0.37 * i as f64, 0.01 * i as f64);
        let mut g = |x: &[f64], y: &mut [f64]| x.iter().zip(y).for_each(|(&x, y)| *y = (w * x + e).sin());
        let p = build(&mut g, -1.0, 2.5, &Options::default(), GO).unwrap().resolved().unwrap();
        let r = p.roots(GO).unwrap();
        let k0 = ((e - w) / PI).ceil() as i64;
        let k1 = ((2.5 * w + e) / PI).floor() as i64;
        assert_eq!(r.len() as i64, k1 - k0 + 1, "{w}");
        for (r, k) in r.iter().zip(k0..) {
            assert!((r.x - (k as f64 * PI - e) / w).abs() < 1e-12 && r.count == 1, "{w} {r:?}");
        }
    }
}

#[test]
fn sentences_of_spec_and_results() {
    let run = |f: fn(f64) -> f64| {
        let mut g = |x: &[f64], y: &mut [f64]| x.iter().zip(y).for_each(|(&x, y)| *y = f(x));
        build(&mut g, 0.0, 1.0, &Options { split: true, ..Options::default() }, GO).unwrap()
    };
    let p = run(f64::sqrt).resolved().unwrap();
    let first = p.breakpoints()[0];
    assert!((1e-24..1e-23).contains(&first), "{first:e}");
    assert!(p.roots(GO).unwrap().is_empty());
    assert!(!run(|x| x.powf(0.1)).is_resolved());
    assert!(!run(|x| if x == 0.0 { 0.0 } else { (1.0 / x).sin() }).is_resolved());
}
