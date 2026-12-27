//! Errors, degenerate, huge, badly scaled and adversarial input. Nothing may panic or hang.
use remez::*;
use std::cell::Cell;

fn go(f: &dyn Fn(f64) -> f64, w: Option<&dyn Fn(f64) -> f64>, ab: (f64, f64), mk: (usize, usize), cuts: &[f64]) -> Result<Best, Error> {
    let g = |x: f64| Dd::from(f(x));
    best(
        &Problem { f: &g, w, a: ab.0, b: ab.1, m: mk.0, k: mk.1, breakpoints: cuts },
        &Options::default(),
    )
}

/// What must hold for every returned result.
fn sane(r: &Best) {
    assert!(r.lower >= 0.0 && r.lower <= r.upper && r.error <= r.upper && r.upper.is_finite(), "{r:?}");
    assert!(r.reference.windows(2).all(|p| p[0] < p[1]));
    assert_eq!(r.reference.len(), r.errors.len());
    if r.status == Status::Converged {
        assert!(r.upper - r.lower <= 1e-10 * r.upper);
    }
}

#[test]
fn bad_arguments() {
    let f = |x: f64| x.exp();
    let nan = f64::NAN;
    let inf = f64::INFINITY;
    for ab in [(1.0, 1.0), (2.0, 1.0), (nan, 1.0), (0.0, nan), (0.0, inf), (-inf, 0.0), (-1e308, 1e308), (0.0, 1e-300), (0.0, -0.0)] {
        assert_eq!(go(&f, None, ab, (2, 0), &[]).unwrap_err(), Error::Interval, "{ab:?}");
    }
    for mk in [(MAX_DEGREE + 1, 0), (1, MAX_DEGREE + 1), (usize::MAX, 0), (0, usize::MAX), (usize::MAX, usize::MAX)] {
        assert_eq!(go(&f, None, (0.0, 1.0), mk, &[]).unwrap_err(), Error::Degree);
    }
    for c in [nan, 1.5, -0.1, inf] {
        assert_eq!(go(&f, None, (0.0, 1.0), (2, 0), &[0.5, c]).unwrap_err(), Error::Breakpoint);
    }
    assert_eq!(go(&f, None, (1.0, 1.0 + 1e-14), (100, 0), &[]).unwrap_err(), Error::TooNarrow);
    let g = |x: f64| Dd::from(x);
    let p = Problem { f: &g, w: None, a: 0.0, b: 1.0, m: 1, k: 0, breakpoints: &[] };
    for tol in [0.0, -1.0, nan, 1.0, 1e-15] {
        assert_eq!(best(&p, &Options { tol, ..Options::default() }).unwrap_err(), Error::Tolerance);
    }
    for f_rel_err in [-1.0, nan, 1.0] {
        assert_eq!(best(&p, &Options { f_rel_err, ..Options::default() }).unwrap_err(), Error::Tolerance);
    }
}

#[test]
fn bad_values() {
    let bad = |v: f64| move |x: f64| if x > 0.7 { v } else { x };
    for v in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        for mk in [(3, 0), (2, 2)] {
            assert!(matches!(go(&bad(v), None, (0.0, 1.0), mk, &[]), Err(Error::FunctionNotFinite(x)) if x > 0.7));
        }
    }
    for v in [0.0, -1.0, f64::NAN, f64::INFINITY, -0.0] {
        let w = move |x: f64| if x < 0.2 { v } else { 1.0 };
        assert!(matches!(go(&|x| x.sin(), Some(&w), (0.0, 1.0), (3, 1), &[]), Err(Error::WeightNotPositive(x)) if x < 0.2));
    }
    // NaN at one single point that a break point reveals
    let f = |x: f64| if x == 0.3 { f64::NAN } else { x.exp() };
    assert_eq!(go(&f, None, (0.0, 1.0), (3, 0), &[0.3]).unwrap_err(), Error::FunctionNotFinite(0.3));
}

#[test]
fn scales() {
    let one = go(&|x| x.exp(), None, (-1.0, 1.0), (3, 0), &[]).unwrap();
    for s in [1e-290, 1e-200, 1e200, 1e300] {
        for mk in [(3, 0), (2, 1)] {
            let base = go(&|x| x.exp(), None, (-1.0, 1.0), mk, &[]).unwrap();
            let r = go(&|x| s * x.exp(), None, (-1.0, 1.0), mk, &[]).unwrap();
            sane(&r);
            assert!((r.error / s / base.error - 1.0).abs() < 1e-9, "{s:e} {mk:?}");
            let w = move |_: f64| s;
            let r = go(&|x| x.exp(), Some(&w), (-1.0, 1.0), mk, &[]).unwrap();
            sane(&r);
            assert!((r.error / s / base.error - 1.0).abs() < 1e-9);
        }
    }
    for s in [1e-250, 1e-100, 1e100, 1e299] {
        let r = go(&|x| (x / s).exp(), None, (-s, s), (3, 0), &[]).unwrap();
        sane(&r);
        assert!((r.error / one.error - 1.0).abs() < 1e-9, "{s:e}");
        sane(&go(&|x| (x / s).exp(), None, (-s, s), (2, 3), &[]).unwrap());
    }
    // values near the ends of the range of doubles
    for s in [5e-324, 1e-310, 1.7e308] {
        for mk in [(0, 0), (3, 0), (1, 2)] {
            if let Ok(r) = go(&|x| s * x, None, (-1.0, 1.0), mk, &[]) {
                sane(&r);
            }
            if let Ok(r) = go(&|x| if x > 0.0 { s } else { -s }, None, (-1.0, 1.0), mk, &[]) {
                sane(&r);
            }
        }
    }
    // wildly varying weight and function
    let w = |x: f64| (600.0 * x).exp();
    let f = |x: f64| (-500.0 * x).exp();
    for mk in [(4, 0), (3, 3)] {
        if let Ok(r) = go(&f, Some(&w), (-1.0, 1.0), mk, &[]) {
            sane(&r);
        }
    }
}

#[test]
fn far_from_the_origin() {
    for (a, w) in [(1e8, 1.0), (1e15, 64.0), (-1e300, 1e290)] {
        for mk in [(5, 0), (3, 3)] {
            match go(&|x| ((x - a) / w).exp(), None, (a, a + w), mk, &[]) {
                Ok(r) => sane(&r),
                Err(e) => assert!(matches!(e, Error::TooNarrow | Error::Range), "{e}"),
            }
        }
    }
}

#[test]
fn trivial_functions() {
    for mk in [(0, 0), (4, 0), (500, 0), (0, 3), (3, 3), (7, 2)] {
        for c in [0.0, 1.0, -3.5] {
            if mk.0 == 500 && c == 1.0 {
                continue; // slow, and the limit itself is tested in fixed.rs
            }
            let r = go(&|_| c, None, (-1.0, 2.0), mk, &[]).unwrap();
            sane(&r);
            assert!(r.error <= 1e-28, "{mk:?} {c} {:e}", r.error);
        }
    }
}

#[test]
fn break_points_in_any_shape() {
    let f = |x: f64| x.abs();
    let plain = go(&f, None, (-1.0, 1.0), (6, 0), &[0.0]).unwrap();
    for cuts in [vec![0.0, -0.0, 0.0], vec![1.0, 0.5, 0.0, -1.0, 0.5], vec![-0.0], (0..2000).map(|i| i as f64 / 2000.0).collect()] {
        let r = go(&f, None, (-1.0, 1.0), (6, 0), &cuts).unwrap();
        sane(&r);
        assert!((r.error - plain.error).abs() < 1e-11);
        sane(&go(&f, None, (-1.0, 1.0), (2, 2), &cuts).unwrap());
    }
    // undeclared kink
    let r = go(&|x| (x - 0.1234).abs(), None, (-1.0, 1.0), (6, 0), &[]).unwrap();
    sane(&r);
}

#[test]
fn unfriendly_functions() {
    let calls = Cell::new(0u64);
    let noise = |x: f64| {
        // different at every call
        calls.set(calls.get().wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407));
        x + (calls.get() >> 40) as f64 * 1e-8
    };
    let hash = |x: f64| (x.to_bits().wrapping_mul(0x9E37_79B9_7F4A_7C15) >> 11) as f64 / 9e15;
    let step = |x: f64| if x < 0.3 { 0.0 } else { 1.0 };
    let spike = |x: f64| (-(1e6 * (x - 0.37)).powi(2)).exp();
    let fast = |x: f64| (1e5 * x).sin();
    let list: [&dyn Fn(f64) -> f64; 5] = [&noise, &hash, &step, &spike, &fast];
    for (i, f) in list.iter().enumerate() {
        for mk in [(0, 0), (3, 0), (30, 0), (1, 1), (3, 2), (2, 4)] {
            match go(f, None, (0.0, 1.0), mk, &[]) {
                Ok(r) => sane(&r),
                Err(e) => assert_eq!(e, Error::Range, "{i} {mk:?}"),
            }
        }
    }
}

#[test]
fn cancel_at_any_moment() {
    let f = |x: f64| Dd::from(x.abs().sqrt());
    for mk in [(30, 0), (4, 4), (3, 6)] {
        let p = Problem { f: &f, w: None, a: -1.0, b: 1.0, m: mk.0, k: mk.1, breakpoints: &[0.0] };
        let count = Cell::new(0u64);
        let stop_at = Cell::new(u64::MAX);
        let cancel = || {
            count.set(count.get() + 1);
            count.get() > stop_at.get()
        };
        let opt = Options { cancel: &cancel, ..Options::default() };
        best(&p, &opt).unwrap();
        let total = count.get();
        assert!(total > 20);
        for i in 0..40 {
            count.set(0);
            stop_at.set(total * i / 40);
            assert_eq!(best(&p, &opt).unwrap_err(), Error::Cancelled);
        }
    }
}

#[test]
fn random_problems() {
    // smooth random functions, random types, intervals and weights
    let mut s = 12345u64;
    let mut u = || {
        s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (s >> 11) as f64 / (1u64 << 53) as f64
    };
    let (mut good, mut all) = (0, 0);
    for _ in 0..150 {
        let c: Vec<f64> = (0..6).map(|_| 2.0 * u() - 1.0).collect();
        let f = |x: f64| c[0] * (c[1] * 5.0 * x + c[2]).sin() + c[3] * (c[4] * x).exp() + c[5] / (x * x + 0.3);
        let a = 4.0 * u() - 3.0;
        let b = a + 0.2 + 3.0 * u();
        let mk = ((9.0 * u()) as usize, (6.0 * u()) as usize);
        let v = u();
        let w = |x: f64| 1.0 + v * x.sin();
        let r = go(&f, Some(&w), (a, b), mk, &[]).unwrap();
        sane(&r);
        all += 1;
        good += matches!(r.status, Status::Converged | Status::NoiseLimit) as usize;
        // U holds on a grid (up to its padding), L is below the error of any other approximation
        for i in 0..=500 {
            let x = (a + (b - a) * i as f64 / 500.0).min(b);
            let e = (f(x) - r.r.eval(x)).abs() * w(x);
            assert!(e <= r.upper * (1.0 + 1e-9) + 1e-15, "{a} {b} {mk:?} {c:?} at {x}: {e:e} {:e} {:?}", r.upper, r.status);
        }
    }
    println!("random problems solved: {good} of {all}");
    assert!(good * 100 >= all * 95, "{good} of {all}");
}

#[test]
fn work_is_bounded() {
    let hash = |x: f64| (x.to_bits().wrapping_mul(0x9E37_79B9_7F4A_7C15) >> 11) as f64 / 9e15;
    let peaks = |x: f64| {
        let y = 100.0 * (x * x - 0.36);
        (-y * y).exp()
    };
    let list: [&dyn Fn(f64) -> f64; 2] = [&hash, &peaks];
    for f in list {
        let g = |x: f64| Dd::from(f(x));
        let p = Problem { f: &g, w: None, a: -1.0, b: 1.0, m: 20, k: 20, breakpoints: &[] };
        for max_iter in [1, 5, 20] {
            match best(&p, &Options { max_iter, ..Options::default() }) {
                Ok(r) => {
                    sane(&r);
                    assert!(r.iterations <= 20 * max_iter);
                }
                Err(e) => assert_eq!(e, Error::Range),
            }
        }
    }
}

#[test]
fn extreme_sizes_and_positions() {
    // few doubles in the interval
    for (a, n) in [(1.0f64, 200u64), (1e300, 90), (-1e-3, 84), (1.0, 82)] {
        let b = if a > 0.0 { f64::from_bits(a.to_bits() + n) } else { f64::from_bits(a.to_bits() - n) };
        for mk in [(0, 0), (10, 0), (60, 0), (3, 3), (40, 40), (40, 1)] {
            for f in [|x: f64| x, |x: f64| (x.to_bits() % 7) as f64, |x: f64| 1.0 / x] {
                match go(&f, None, (a, b), mk, &[]) {
                    Ok(r) => sane(&r),
                    Err(e) => assert!(matches!(e, Error::TooNarrow | Error::Range | Error::Interval), "{e}"),
                }
            }
        }
    }
    // strong singularities, ends that are not
    let list: [(&dyn Fn(f64) -> f64, f64, f64); 5] = [
        (&|x: f64| x.powf(0.01), 0.0, 1.0),
        (&|x: f64| if x < 1e-300 { 1.0 } else { (1.0 / x).sin() }, 0.0, 1.0),
        (&|x: f64| if x <= 0.0 { 0.0 } else { (-1.0 / x).exp() }, -1.0, 1.0),
        (&|x: f64| 1.0 / (x + 1e-12), 0.0, 1.0),
        (&|x: f64| x, -1e300, 1e-300),
    ];
    for (i, (f, a, b)) in list.iter().enumerate() {
        for mk in [(5, 0), (80, 0), (4, 4), (2, 7), (9, 3)] {
            match go(f, None, (*a, *b), mk, &[0.0]) {
                Ok(r) => sane(&r),
                Err(e) => assert_eq!(e, Error::Range, "{i} {mk:?}"),
            }
        }
    }
}
