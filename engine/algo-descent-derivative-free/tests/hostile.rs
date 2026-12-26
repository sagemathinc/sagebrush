//! Hostile functions, starts and boxes: no panic, no endless loop, the promises on the result hold.
use sagebrush_dfo::*;

type F = fn(&[f64]) -> f64;

fn functions() -> Vec<(&'static str, F)> {
    vec![
        ("constant", |_| 1.0),
        ("zero", |_| 0.0),
        ("linear", |x| x.iter().sum()),
        ("steep", |x| 1e300 * x.iter().sum::<f64>()),
        ("faint", |x| 1e-300 * x.iter().map(|v| (v - 1.0) * (v - 1.0)).sum::<f64>()),
        ("subnormal", |x| 5e-324 * x.iter().map(|v| (v - 1.0).abs().floor()).sum::<f64>()),
        ("huge squares", |x| x.iter().map(|v| (1e150 * (v - 3.0)).powi(2)).sum()),
        ("log", |x| x.iter().map(|v| -(v.ln())).sum()),
        ("sqrt wall", |x| x.iter().map(|v| (v - 0.5).sqrt() + v).sum()),
        ("nan off start", |x| if x.iter().all(|v| *v == 1.0) { 7.0 } else { f64::NAN }),
        ("inf half", |x| if x[0] < 1.0 { f64::INFINITY } else { x.iter().map(|v| v * v).sum() }),
        ("minus infinity", |x| if x[0] < 0.5 { f64::NEG_INFINITY } else { x[0] }),
        ("step", |x| x.iter().map(|v| v.floor()).sum()),
        ("spike", |x| x.iter().map(|v| 1.0 / (v - 0.3).abs()).sum()),
        ("alternating", |x| if x[0].to_bits().count_ones() % 2 == 0 { 1.0 } else { -1.0 }),
        ("hash", |x| x.iter().fold(7u64, |h, v| (h ^ v.to_bits()).wrapping_mul(0x9e37_79b9_7f4a_7c15)) as f64),
        ("hash bits", |x| f64::from_bits(x.iter().fold(7u64, |h, v| (h ^ v.to_bits()).wrapping_mul(0x9e37_79b9_7f4a_7c15)))),
        ("exp", |x| x.iter().map(|v| (50.0 * v).exp()).sum()),
        ("max", |x| x.iter().fold(0.0, |m, v| m.max((v - 0.1).abs()))),
        ("badly scaled", |x| x.iter().enumerate().map(|(i, v)| 10f64.powi(20 * i as i32 - 20) * (v - 0.2).powi(2)).sum()),
        ("cliff", |x| if x[0] > 0.999 { x[0] } else { 1e200 }),
    ]
}

fn run(which: usize, f: F, p: &Problem<'_>, c: Common) -> Result<Outcome, Error> {
    let no = || false;
    let mut g = |x: &[f64]| f(x);
    match which {
        0 => nelder_mead(&mut g, p, &NelderMeadOptions { common: c, ..Default::default() }, &no),
        1 => {
            let o = NelderMeadOptions { common: c, adaptive: true, xatol: 0.0, fatol: 0.0, ..Default::default() };
            nelder_mead(&mut g, p, &o, &no)
        }
        2 => pattern_search(&mut g, p, &Default::default(), &PatternOptions { common: c, ..Default::default() }, &no).map(|r| r.outcome),
        3 => {
            let a = vec![vec![1.0; p.x0.len()], vec![-1.0; p.x0.len()]];
            let s: f64 = p.x0.iter().map(|v| v.abs()).sum::<f64>().min(1e300) + 5.0;
            let o = PatternOptions { common: c, directions: Directions::Coordinate, opportunistic: false, ..Default::default() };
            pattern_search(&mut g, p, &LinearConstraints { a, b: vec![s, s] }, &o, &no).map(|r| r.outcome)
        }
        4 => powell(&mut g, p, &PowellOptions { common: c, ..Default::default() }, &no),
        5 => minimize_quadratic(&mut g, p, &QuadraticOptions { common: c, ..Default::default() }, &no),
        6 => {
            let mut h = |x: &[f64], o: &mut [f64]| {
                o[0] = x[0] - 0.7;
                o[1] = f(x) - 0.25;
                f(x)
            };
            minimize_constrained(&mut h, 1, 1, p, &LinearOptions { common: c, ..Default::default() }, &no)
        }
        _ => {
            let mut h = |x: &[f64], o: &mut [f64]| {
                o[0] = f(x);
                o[1] = x[0] - 0.7;
            };
            least_squares(&mut h, 2, p, &LinearOptions { common: c, ..Default::default() }, &no)
        }
    }
}

#[test]
fn hostile_functions_and_boxes() {
    let inf = f64::INFINITY;
    let next = f64::from_bits(1f64.to_bits() + 1);
    let boxes: Vec<(f64, Option<(f64, f64)>, Option<f64>)> = vec![
        (1.0, None, None),
        (0.0, None, None),
        (1.0, Some((1.0, next)), None),
        (1.0, Some((0.0, 1.0)), None),
        (1.0, Some((1.0, inf)), None),
        (1.0, Some((-inf, 1.0)), Some(1e-3)),
        (1e300, None, None),
        (1.7e308, Some((-1.7e308, 1.7e308)), None),
        (1e-300, Some((0.0, 1e-299)), None),
        (1e-300, None, Some(1e-150)),
        (1e200, None, Some(1e150)),
        (5.0, Some((-2.0, 2.0)), None),
        (1.0, Some((1.0, 1.0)), None),
        (0.5, Some((0.4999, 0.5001)), None),
    ];
    let mut done = 0;
    for (name, f) in functions() {
        for (x, b, s) in &boxes {
            for n in [1usize, 2, 5] {
                for which in 0..8 {
                    let x0 = vec![*x; n];
                    let lo = b.map(|b| vec![b.0; n]);
                    let hi = b.map(|b| vec![b.1; n]);
                    let sc = s.map(|s| vec![s; n]);
                    let p = Problem { x0: &x0, lower: lo.as_deref(), upper: hi.as_deref(), scale: sc.as_deref() };
                    let c = Common { max_evals: 150, max_iters: 400, trace: 150, ..Default::default() };
                    let t = std::time::Instant::now();
                    let what = format!("{name}, start {x}, box {b:?}, n {n}, method {which}");
                    if let Ok(r) = run(which, f, &p, c) {
                        done += 1;
                        assert!(r.f.is_finite() && r.f_start.is_finite(), "{what}");
                        if which != 6 {
                            assert!(r.f <= r.f_start, "{what}");
                        }
                        assert!(r.evals <= 150 && r.iters <= 400, "{what}");
                        for e in &r.trace {
                            assert!(e.x.iter().all(|v| v.is_finite()), "{what}");
                            if let Some((l, h)) = b {
                                assert!(e.x.iter().all(|v| l <= v && v <= h), "{what}");
                            }
                        }
                        if which < 6 {
                            assert_eq!(f(&r.x), r.f, "{what}");
                            assert!(r.trace.iter().all(|e| e.f >= r.f), "{what}");
                        }
                    }
                    assert!(t.elapsed().as_secs_f64() < 5.0, "{what} is slow");
                }
            }
        }
    }
    assert!(done > 5000, "{done}");
}
