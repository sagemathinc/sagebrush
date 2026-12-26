//! Adversarial callbacks and intervals for the constructor.
use sagebrush_chebfun1d::*;

const GO: Cancel = &|| false;

fn run(f: &dyn Fn(f64) -> f64, a: f64, b: f64, o: &Options) -> Result<Outcome<f64>, Error> {
    build(&mut |x: &[f64], y: &mut [f64]| {
        for (x, y) in x.iter().zip(y) {
            assert!(a <= *x && *x <= b, "sampled outside: {x}");
            *y = f(*x);
        }
    }, a, b, o, GO)
}

fn hash(x: f64) -> f64 {
    let h = x.to_bits().wrapping_mul(0x9E3779B97F4A7C15);
    ((h ^ (h >> 29)).wrapping_mul(0xBF58476D1CE4E5B9) >> 11) as f64 / (1u64 << 53) as f64 - 0.5
}

#[test]
fn hostile_callbacks_one_piece() {
    hostile_callbacks(false);
}

#[test]
fn hostile_callbacks_split() {
    hostile_callbacks(true);
}

/// Short pieces and few of them in `cargo test`, longer ones if CHEBFUN1D_FULL is set.
fn hostile_callbacks(split: bool) {
    let full = std::env::var_os("CHEBFUN1D_FULL").is_some();
    let (max_len, most, all) = if full { (1025, 60, 1000) } else { (257, 12, 50) };
    let fs: Vec<(&str, Box<dyn Fn(f64) -> f64>)> = vec![
        ("noise", Box::new(hash)),
        ("huge noise", Box::new(|x| hash(x) * f64::MAX)),
        ("tiny noise", Box::new(|x| hash(x) * 1e-320)),
        ("max", Box::new(|_| f64::MAX)),
        ("+-max", Box::new(|x| if x > 0.1 { f64::MAX } else { -f64::MAX })),
        ("subnormal", Box::new(|x| 5e-324 * (x * 10.0).floor())),
        ("pole", Box::new(|x| 1.0 / (x - 0.1234))),
        ("sin 1/x", Box::new(|x| if x == 0.0 { 0.0 } else { (1.0 / x).sin() })),
        ("negative zero", Box::new(|_| -0.0)),
        ("exp", Box::new(|x| (x.clamp(-700.0, 700.0)).exp())),
    ];
    for (name, f) in &fs {
        for (a, b) in [(-1.0, 1.0), (0.0, 1e-250), (-f64::MAX, f64::MAX), (1e6, 1e6 + 1e-3), (-1e-9, 1e9)] {
            {
                let o = Options { split, max_len, max_pieces: most, ..Options::default() };
                match run(f, a, b, &o) {
                    Ok(Outcome::Resolved(p)) | Ok(Outcome::Unresolved(p)) => {
                        let e = p.breakpoints();
                        assert!(e.windows(2).all(|w| w[0] < w[1]) && p.domain() == (a, b), "{name}");
                        assert!(p.pieces().len() <= most);
                        let _ = (p.roots(GO), p.max(GO), p.integral(), p.norm1(GO), p.norm2(GO), p.antiderivative());
                        let _ = p.add(&p, GO).map(|q| assert_eq!(q.breakpoints(), e, "{name}"));
                    }
                    Err(e) => assert!(matches!(e, Error::NonFinite { .. } | Error::Overflow), "{name} {e}"),
                }
            }
        }
    }
    let o = Options { split, max_pieces: all, ..Options::default() };
    assert!(!run(&hash, -1.0, 1.0, &o).unwrap().is_resolved());
}

#[test]
fn far_from_the_origin() {
    for w in [1.0, 1e-3] {
        let f = |x: f64| (x * 3.0 / w).sin();
        let p = run(&f, 1e6, 1e6 + w, &Options::default()).unwrap().resolved().expect("resolved with the looser tolerance");
        for i in 0..1000 {
            let x = 1e6 + w * i as f64 / 1000.0;
            // x itself has an error of 1e-10, times the slope
            assert!((p.eval(x).unwrap() - f(x)).abs() < 1e-9 / w, "{w}");
        }
    }
    let p = run(&|x| x * x, 1e6, 1e6 + 1.0, &Options::default()).unwrap().resolved().unwrap();
    assert_eq!(p.len(), 3);
    assert!((p.eval(1e6 + 0.5).unwrap() - (1e6 + 0.5f64).powi(2)).abs() <= 1e-3);
}

#[test]
fn whole_range_of_doubles() {
    let m = f64::MAX;
    let p = run(&|x| x / m, -m, m, &Options::default()).unwrap().resolved().unwrap();
    assert_eq!(p.len(), 2);
    let r = p.roots(GO).unwrap();
    assert!(r.len() == 1 && (r[0].x / m).abs() < 1e-15);
    assert!(run(&|x| if x > 1e300 { 1.0 } else { 0.0 }, -m, m, &Options { split: true, ..Options::default() }).is_ok());
}

#[test]
fn many_breakpoints() {
    // a sawtooth with 300 jumps, breakpoints found by the program
    let f = |x: f64| x - x.floor();
    let p = run(&f, 0.0, 300.5, &Options { split: true, ..Options::default() }).unwrap().resolved().unwrap();
    assert!((p.integral().unwrap() - 150.125).abs() < 1e-10, "{:?}", p.integral());
    assert_eq!(p.pieces().len(), 301);
}

#[test]
fn a_narrow_spike_is_missed() {
    // SPEC.md 5: this is not detected, and the test shows that the sentence is true
    let p = run(&|x| (-1e8 * (x - 0.2f64).powi(2)).exp(), -1.0, 1.0, &Options::default()).unwrap();
    assert!(p.is_resolved() && p.resolved().unwrap().len() == 1);
}
