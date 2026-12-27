//! What this version returned when its two reviews were passed: value, error, status, scheme, step and evaluations of 480 runs, in tests/data/recorded.txt.
//! These numbers say nothing about right or wrong (tests/fixed.rs, tests/derivatives.rs and tests/weights.rs do); they notice a change. After a change that is meant: `RECORD=tests/data/recorded.txt cargo test --test recorded`.
//! The functions use only + - * / and sqrt, so nothing hangs on a mathematical library; last digits may still differ with another compiler, hence the small tolerances.
use std::fmt::Write;
use taylor_diff::*;

/// a noise of 1e-9, always the same at the same x
fn noise(x: f64) -> f64 {
    let h = (x.to_bits() ^ (x.to_bits() >> 29)).wrapping_mul(0xBF58476D1CE4E5B9);
    1e-9 * ((h >> 11) as f64 / (1u64 << 52) as f64 - 1.0)
}

fn runs() -> String {
    let f: [(&str, fn(f64) -> f64, [f64; 3]); 10] = [
        ("runge", |x| 1.0 / (1.0 + 25.0 * x * x), [0.3, -2.5, 40.0]),
        ("ratio", |x| (x * x * x - 1.0) / (x * x + 0.25), [0.0, 1.5, 1e6]),
        ("hyp", |x| (1.0 + x * x).sqrt(), [1e-5, 3.0, 1e10]),
        ("pole", |x| 1.0 / (x - 1.0625), [1.0, 1.06, 200.0]),
        ("root", |x| (1.0 - x * x).sqrt(), [0.5, 0.999999, 1.0 - 1e-9]),
        ("three decimals", |x| ((x / (1.0 + x * x)) * 1e3).round() / 1e3, [0.4, 2.0, -7.0]),
        ("coarse part", |x| x / (1.0 + x * x) + 1e-3 * (x as f32) as f64, [0.7, 1.9, 5.0]),
        ("noise", |x| 1.0 / (2.0 + x) + noise(x), [0.1, 1.0, 9.0]),
        ("difference", |x| ((1.0 + x * x).sqrt() - 1.0) / (x * x), [3e-8, 1e-6, 0.02]),
        ("corner", |x| (x - 0.25).abs() * (1.0 + x), [0.25, 0.2500001, 3.0]),
    ];
    let mut out = String::new();
    let mut i = 0;
    for (name, f, xs) in f {
        for x in xs {
            for k in 1..=8 {
                for _ in 0..2 {
                    let d = Options::default();
                    let o = match i % 8 {
                        0 | 3 | 6 => d,
                        1 => Options { scale: Some(x.abs().max(1e-3) / 8.0), ..d },
                        2 => Options { direction: Direction::Forward, ..d },
                        4 => Options { direction: Direction::Backward, ..d },
                        5 => Options { lower: x - 0.01 * x.abs(), ..d },
                        _ => Options { max_levels: 9, upper: x, noise: 1e-12, ..d },
                    };
                    i += if k == 8 { 2 } else { 1 }; // (so that every order meets every option)
                    let r = derivative(&mut |y| Ok::<f64, ()>(f(y)), x, k, &o, &|| false).unwrap();
                    writeln!(out, "{name}|{x:?}|{k}|{}|{:?}|{:?}|{:?}|{:?}|{:?}|{}", i % 8, r.value, r.error, r.status, r.scheme, r.step, r.nfev).unwrap();
                }
            }
        }
    }
    out
}

#[test]
fn nothing_has_changed() {
    let now = runs();
    if let Ok(path) = std::env::var("RECORD") {
        std::fs::write(path, now).unwrap();
        return;
    }
    let then = include_str!("data/recorded.txt");
    assert_eq!((now.lines().count(), then.lines().count()), (480, 480));
    for (a, b) in now.lines().zip(then.lines()) {
        let (a, b): (Vec<&str>, Vec<&str>) = (a.split('|').collect(), b.split('|').collect());
        let p = |t: &[&str], i: usize| t[i].parse::<f64>().unwrap();
        let same = |i: usize, tol: f64| a[i] == b[i] || (p(&a, i) - p(&b, i)).abs() <= tol;
        let error = p(&b, 5);
        assert!(a[..4] == b[..4] && a[6..8] == b[6..8] && a[9] == b[9] && same(4, 1e-2 * error.min(1e300) + 1e-14 * p(&b, 4).abs()) && same(5, 1e-2 * error) && same(8, 1e-12 * p(&b, 8)), "now  {a:?}\nthen {b:?}");
    }
}
