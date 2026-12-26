mod common;
use std::cell::Cell;
use taylor_diff::*;
use taylor_diff_check::{covers, symmetric};

fn no() -> bool {
    false
}
fn d(f: impl Fn(f64) -> f64, x: f64, k: usize, o: &Options) -> Estimate {
    derivative(&mut |y| Ok::<f64, ()>(f(y)), x, k, o, &no).unwrap()
}
fn def() -> Options {
    Options::default()
}

/// mpmath's values: the error estimate of every result that is called reliable covers the error, but where all of f's values are equal or nearly so
#[test]
fn references() {
    let fs = common::real();
    let (mut n, mut unreliable) = ([0; 7], [0; 7]);
    for l in include_str!("data/real.txt").lines() {
        let mut w = l.split_whitespace();
        let (name, x) = (w.next().unwrap(), w.next().unwrap().parse::<f64>().unwrap());
        let f = fs.iter().find(|f| f.name == name).unwrap().f;
        for (k, v) in w.enumerate().map(|(i, v)| (i + 1, v.parse::<f64>().unwrap())) {
            if (name == "h:diff" && x >= 1e10) || (name == "h:wiggle" && x >= 1e10) || (v == 0.0 && f(x).abs() < 1e-150 && f(x) != 0.0) {
                continue; // f's change is below its rounding, or its structure is 1e-12 of x (RESULTS.md)
            }
            let r = d(f, x, k, &def());
            n[k] += 1;
            if r.reliable() {
                // (derivatives of order > 1 may exceed the estimate, up to a factor of 2)
                let slack = if k > 1 { 2.0 } else { 1.0 };
                assert!(covers(r.value, r.error * slack, v), "{name} x={x} k={k}: {r:?}, exactly {v:e}");
            } else {
                unreliable[k] += 1;
                assert!(r.error >= (r.value - v).abs(), "{name} x={x} k={k}: {r:?}, exactly {v:e}");
            }
        }
    }
    assert!(n[1] > 440 && unreliable[1] < 25 && unreliable[4] < 25, "{n:?} {unreliable:?}");
}

#[test]
fn large_tiny_and_zero_x() {
    let o = def();
    // where SciPy's steps vanish: x + 1/2 = x
    let r = d(|x| x, 1e20, 1, &o);
    assert!(r.status == Status::Converged && (r.value - 1.0).abs() <= 1e-14, "{r:?}");
    let r = d(|x| x * x, 1e150, 1, &o);
    assert!((r.value / 2e150 - 1.0).abs() < 1e-13, "{r:?}");
    for x in [1e-300, 1e-100, -1e-12, 1e-5, 1e300] {
        let r = d(|x| 1.0 / x, x, 1, &o);
        let t = -1.0 / x / x;
        assert!(if t.is_finite() { covers(r.value, r.error, t) && r.error < 1e-6 * t.abs() + 1e-300 } else { !r.reliable() || r.value.abs() > 1e300 }, "{x}: {r:?}");
        if x > 0.0 {
            let r = d(|x| x.ln(), x, 1, &o);
            assert!(r.status == Status::Converged && covers(r.value, r.error, 1.0 / x), "{x}: {r:?}");
        }
    }
    for (x, k, t) in [(0.0, 1, 1.0), (0.0, 2, 1.0), (0.0, 3, 1.0), (5e-324, 1, 1.0), (-0.0, 4, 1.0)] {
        let r = d(f64::exp, x, k, &o);
        assert!(r.reliable() && covers(r.value, r.error, t), "{x} {k} {r:?}");
    }
    for x in [f64::MAX, -f64::MAX, f64::MIN_POSITIVE] {
        for k in 1..=8 {
            let _ = d(|x| x / 3.0, x, k, &o);
            let _ = d(|x| x * x, x, k, &o);
        }
    }
    let r = d(|x| x / 4.0, f64::MAX, 1, &o);
    assert!((r.value - 0.25).abs() <= r.error && r.reliable(), "{r:?}");
}

/// SciPy's steps 1/2, 1/4, .. see only zeros of sin(32 pi x)
#[test]
fn not_fooled_by_periods() {
    let w = 32.0 * std::f64::consts::PI;
    // sin(pi t) with exact zeros at the integers, as scipy.special.sinpi
    fn wave(x: f64) -> f64 {
        let t = 32.0 * x;
        let n = t.round();
        (std::f64::consts::PI * (t - n)).sin() * if n % 2.0 == 0.0 { 1.0 } else { -1.0 }
    }
    let r = d(wave, 0.0, 1, &def());
    assert!(r.reliable() && covers(r.value, r.error, w), "{r:?}");
    let s = scipy_derivative(&mut |x, v| { v[0] = wave(x); Ok::<(), ()>(()) }, 0.0, 1, &ScipyOptions::default(), &no).unwrap()[0];
    assert!(s.df == 0.0 && s.status == ScipyStatus::Converged, "{s:?}"); // as SciPy does
    let r = d(f64::sin, 1e10, 1, &Options { rtol: 1e-4, ..def() });
    assert!(r.reliable() && covers(r.value, r.error, 1e10f64.cos()), "{r:?}");
    // here neighbouring doubles are thousands of periods apart
    assert_eq!(d(f64::sin, 1e20, 1, &def()).status, Status::Unresolved);
}

const TAU: f64 = std::f64::consts::TAU;
/// STEP 2^e stays away from the multiples of the periods m and 1/m: tools/step_constant.py, in integers again
#[test]
fn steps_and_periods() {
    const C: u128 = 6918863926548139;
    let far = |num: u128, den: u128| { let r = num % den; r.min(den - r) as f64 / den as f64 };
    let mut least = 1.0f64;
    for m in (1u128..=400).chain([1461]) {
        for e in 1..12 {
            // (steps below 1, period 1/m)
            if (0.76 * m as f64) / (1u64 << e) as f64 >= 0.5 {
                least = least.min(far(C * m, 1 << (53 + e)));
            }
        }
        for e in 0..53 {
            if e + m.trailing_zeros() < if m == 1 { 53 } else { 50 } {
                least = least.min(far((C << e) * m, 1 << 53));
            }
            if e < 50 && ((1u128 << e) as f64) * 0.8 >= m as f64 / 2.0 {
                least = least.min(far(C << e, m << 53));
            }
        }
    }
    assert!(least > 5.78e-4 && least < 5.8e-4, "{least}");
}
#[test]
fn unit_periods_far_out() {
    for x in [1000.1f64, 2024.3, 20000.1, 100000.1, 1000000.1, -20000.1] {
        for k in 1..=8usize {
            let wave = TAU.powi(k as i32) * (TAU * x + k as f64 * TAU / 4.0).sin();
            let r = d(|x| x * x + (TAU * x).sin(), x, k, &def());
            let t = [2.0 * x, 2.0].get(k - 1).unwrap_or(&0.0) + wave;
            assert!(r.reliable() && (r.value - t).abs() <= r.error + 1e-9 * wave.abs() && r.error < if x < 1e6 && k < 7 { 1.0 } else { 100.0 } * TAU.powi(k as i32), "x={x} k={k}: {r:?}, {t}");
            let r = d(|x| x + 1e-4 * (TAU * x).sin(), x, k, &def());
            let t = if k == 1 { 1.0 } else { 0.0 } + 1e-4 * wave;
            assert!(r.reliable() && (r.value - t).abs() <= r.error + 1e-13 * wave.abs() && r.error < if k < 7 { 2e-4 } else { 2e-3 } * TAU.powi(k as i32), "x={x} k={k}: {r:?}, {t}");
        }
    }
    let f = |v: &[f64]| v[0] * v[0] + v[1] * v[1] + (TAU * (v[0] + v[1])).sin();
    let h = hessian(&mut |v| Ok::<f64, ()>(f(v)), &[20000.1, 20000.2], None, &def(), &no).unwrap();
    let s = TAU * TAU * (TAU * 0.3).sin();
    assert!((h.value[1] + s).abs() <= h.error[1] && h.error[1] < 0.1, "{h:?}");
    // x^2 + sin x, the sine 2^20 and 2^10 roundings of f
    for (x, tol) in [(1e5, 1e-3), (3e6, 0.5)] {
        for k in 1..=8usize {
            let t = [2.0 * x, 2.0].get(k - 1).unwrap_or(&0.0) + (x + k as f64 * TAU / 4.0).sin();
            let r = d(|x| x * x + x.sin(), x, k, &def());
            assert!(r.reliable() && (r.value - t).abs() <= r.error + 1e-10, "x={x} k={k}: {r:?}, {t}");
            assert!(r.error < tol || k > 2, "{k} {r:?}");
        }
    }
}
/// f(x) itself is far from what the other values say
#[test]
fn narrow_peaks() {
    for w in [1e-5, 4e-5, 1e-4, 5e-4] {
        for (centre, m) in [(0.0, 3.0), (0.0, 2.0), (0.5, 3.0), (0.5, 1.0)] {
            let x = centre + m * w;
            let u: f64 = (x - centre) / w;
            let g = (-u * u).exp();
            for (k, t) in [(1, -2.0 * u * g), (2, (4.0 * u * u - 2.0) * g), (3, -(8.0 * u * u * u - 12.0 * u) * g), (5, -(32.0 * u.powi(5) - 160.0 * u.powi(3) + 120.0 * u) * g)] {
                let t = t / f64::powi(w, k);
                let r = d(|y| 1.0 + (-((y - centre) / w).powi(2)).exp(), x, k as usize, &def());
                assert!(!r.reliable() || (r.value - t).abs() <= r.error + 1e-9 * t.abs(), "w={w} x={x} k={k}: {r:?}, {t:e}");
            }
        }
    }
}
/// single precision, or rounded to some decimals: the derivative of the function that was meant
#[test]
fn coarse_functions() {
    let mut good = 0;
    for i in 0..400 {
        let x = 0.2 + i as f64 * 0.0125;
        for f in [|x: f64| (x as f32).sin() as f64, |x: f64| (x.sin() * 1e3).round() / 1e3, |x: f64| (x.sin() * 1e6).round() / 1e6] {
            for (k, t) in [(1, x.cos()), (2, -x.sin())] {
                let r = d(f, x, k, &def());
                assert!(!r.reliable() || (r.value - t).abs() <= r.error * 2.0, "{x} {k} {r:?}, {t}");
                good += r.reliable() as usize;
            }
        }
    }
    assert!(good > 1200, "{good}");
    // a step function with few steps in reach, and one jump: the derivative is 0
    for (f, x) in [(f64::floor as fn(f64) -> f64, 3.5), (|x| if x > 0.0 { 1.0 } else { -1.0 }, 1.0)] {
        let r = d(f, x, 1, &def());
        assert!(r.value.abs() <= r.error || !r.reliable(), "{r:?}");
    }
}

/// a smooth function with a small coarse part: its slope mustn't be lost
#[test]
fn coarse_parts() {
    let single = |x: f64| x as f32 as f64;
    let (mut good, mut runs) = (0, 0);
    for i in 0..300 {
        let x = 0.0158 * 1.023f64.powi(i);
        for c in [1e-5, 5e-4, 1e-2] {
            for dir in [Direction::Auto, Direction::Forward] {
                for (r, t) in [
                    (d(|x| x.sin() + c * single(x), x, 1, &Options { direction: dir, ..def() }), x.cos() + c),
                    (d(|x| x.sin() + c * (x * 1e7).round() / 1e7, x, 1, &Options { direction: dir, ..def() }), x.cos() + c),
                    (d(|x| x.cos() + single(c * x * x), x, 1, &Options { direction: dir, ..def() }), -x.sin() + 2.0 * c * x),
                    (d(|x| x.cos() + single(c * x * x), x, 2, &Options { direction: dir, ..def() }), -x.cos() + 2.0 * c),
                ] {
                    assert!(!r.reliable() || (r.value - t).abs() <= 3.0 * r.error + 1e-15, "{x} {c} {dir:?} {r:?}, {t}");
                    runs += 1;
                    good += r.reliable() as usize;
                }
            }
        }
    }
    assert!(3 * good > runs, "{good} of {runs}");
}

/// the values further out are larger, and so are their roundings: no jumps of f
#[test]
fn a_fast_part_near_a_minimum() {
    let (mut bad, mut runs) = (0, 0);
    for i in 0..400 {
        let x = 0.01 * 1.01f64.powi(i % 200);
        let (a, w) = (x * x * f64::EPSILON * 200.0 * 1.1f64.powi(i % 37), 1e3 / x * 1.3f64.powi(i % 31));
        let r = d(|y| y * y + a * (w * y + 0.7).sin(), x, 1, &def());
        runs += r.reliable() as usize;
        bad += (r.reliable() && (r.value - 2.0 * x - a * w * (w * x + 0.7).cos()).abs() > 2.0 * r.error + 1e-3 * a * w) as usize;
    }
    assert!(runs > 390 && bad == 0, "{bad} of {runs}");
}

/// h^k and f/h^k leave the range long before the derivative does
#[test]
fn ends_of_the_range() {
    let f = |x: f64| 1e-300 * x * x;
    for x in [1e155, -1e200, 3e250] {
        let t = 2e-300;
        for o in [def(), Options { direction: Direction::Forward, ..def() }, Options { direction: Direction::Backward, ..def() }, Options { lower: x, ..def() }, Options { upper: x, ..def() }] {
            let r = d(f, x, 2, &o);
            assert!(r.reliable() && (r.value - t).abs() <= r.error && r.error < 1e-6 * t, "{x} {r:?}");
        }
        let h = hessian(&mut |v| Ok::<f64, ()>(1e-300 * v[0] * v[0] + 1e-300 * v[0] * v[1] + 1e-300 * v[1] * v[1]), &[1e200, 1e200], Some(&[(1e200, f64::INFINITY), (-f64::INFINITY, 1e200)]), &def(), &no).unwrap();
        for (i, t) in [(0, 2e-300), (1, 1e-300), (2, 1e-300), (3, 2e-300)] {
            assert!((h.value[i] - t).abs() <= h.error[i] && h.error[i] < 1e-6 * t, "{h:?}");
        }
    }
    for x in [709.0f64, 709.7] {
        for k in 1..=3 {
            let r = d(f64::exp, x, k, &def());
            // (steps of 0.006, for exp ends at 709.78, and an argument off by 709 u: 1e-6 for k = 3)
            assert!(r.reliable() && (r.value - x.exp()).abs() <= r.error && r.error < 1e-5 * x.exp(), "{x} {k} {r:?}");
        }
    }
    // a derivative below the range: 0 or a subnormal number, with an error that says so
    let r = d(|x| 1e-300 * (x * 1e-49) * (x * 1e-49), 3.0, 2, &def());
    assert!(r.value.abs() <= 1e-300 && (r.value - 2e-398).abs() <= r.error, "{r:?}");
}

/// Values below the normal numbers are off by up to half of 2^-1074, however small they are, also those that come out as 0: never 0 +- 0 for a derivative that isn't 0
#[test]
fn subnormal_values() {
    let one = f64::from_bits(1); // (the true values below are rounded too)
    let cube = |y: f64| y * y * y;
    for (f, x, t) in [
        (f64::exp as fn(f64) -> f64, -727.93, (-727.93f64).exp()),
        (f64::exp, -730.0, (-730.0f64).exp()),
        (f64::exp, -739.4033273068272, (-739.4033273068272f64).exp()),
        (f64::exp, -715.45, (-715.45f64).exp()),
        (|y| 1e-318 * y.sin(), 1.0, 1e-318 * 1f64.cos()),
        (|y| 1e-318 * (y / 1000.0).sin(), 1000.0, 1e-321 * 1f64.cos()),
        (|y| 1e-318 * (y / 1e8).sin(), 1e8, 1e-326),
        (cube, 8.95135603002548e-109, 3.0 * 8.95135603002548e-109 * 8.95135603002548e-109),
    ] {
        let r = d(f, x, 1, &def());
        assert!(r.reliable() && r.error > 0.0 && (r.value - t).abs() <= r.error + one, "{x} {r:?}, {t:?}");
    }
    let (mut good, mut runs) = (0, 0);
    for i in 0..=760 {
        let x = -708.0 - 0.05 * i as f64;
        for k in 1..=4 {
            for (f, x, t) in [(f64::exp as fn(f64) -> f64, x, x.exp()), (|y| (-y).exp(), -x, if k % 2 == 0 { x.exp() } else { -x.exp() })] {
                let r = d(f, x, k, &def());
                assert!(!r.reliable() || (r.error > 0.0 && (r.value - t).abs() <= r.error + one), "{x} {k} {r:?}, {t:?}");
                good += r.reliable() as usize;
                runs += 1;
            }
        }
    }
    assert!(5 * good > 4 * runs, "{good} of {runs}"); // (from exp(-743) = 1.5e-323 = 3 units on there is little left to see)
    // not reliable, but the error must say so
    let r = d(|y| y * y, 3e-162, 1, &def());
    assert!((r.value - 6e-162).abs() <= r.error, "{r:?}");
    // off the diagonal of a Hessian, and in a Jacobian
    let h = hessian(&mut |v| Ok::<f64, ()>(1e-318 * (v[0] + 2.0 * v[1]).sin()), &[0.5, 0.25], None, &def(), &no).unwrap();
    for (i, w) in [1.0, 2.0, 2.0, 4.0].iter().enumerate() {
        assert!(h.error[i] > 0.0 && (h.value[i] + w * 1e-318 * 1f64.sin()).abs() <= h.error[i] + 4.0 * one, "{h:?}");
    }
    // 0 everywhere is a constant like any other
    for x in [0.0, 3.0, 1e200] {
        let r = d(|_| 0.0, x, 1, &def());
        assert!(r.reliable() && r.value == 0.0 && r.error < 1e-300, "{x} {r:?}");
    }
}

/// (1 - cos x)/x^2 near 0 is m 2^-53 / x^2, m an integer: smooth between jumps, with a slope of its own of size 1/x
#[test]
fn a_sawtooth() {
    let mut good = 0;
    for i in 0..500 {
        let x = 10f64.powf(-8.0 + i as f64 * 0.0141) * if i % 2 == 0 { 1.0 } else { -1.0 };
        let f = |x: f64| (1.0 - x.cos()) / (x * x);
        for (k, t) in [(1, -x / 12.0 + x * x * x / 180.0), (2, -1.0 / 12.0 + x * x / 60.0)] {
            let r = d(f, x, k, &def());
            assert!(!r.reliable() || (r.value - t).abs() <= r.error + x.powi(4) / 1000.0, "{x} {k} {r:?}, {t}");
            good += r.reliable() as usize;
        }
    }
    assert!(good > 400, "{good}");
}

#[test]
fn edges_of_a_domain() {
    let seen = Cell::new((f64::INFINITY, f64::NEG_INFINITY));
    let watch = |f: fn(f64) -> f64| {
        let seen = &seen;
        move |x: f64| { let (a, b) = seen.get(); seen.set((a.min(x), b.max(x))); f(x) }
    };
    for (f, x, lower, upper, t) in [
        (f64::exp as fn(f64) -> f64, 0.0, 0.0, f64::INFINITY, 1.0),
        (f64::exp, 1.0, f64::NEG_INFINITY, 1.0, std::f64::consts::E),
        (f64::sin, 1e-10, 0.0, 1.0, 1e-10f64.cos()),
        (f64::sin, 0.999999, 0.0, 1.0, 0.999999f64.cos()),
        (f64::exp, 0.5, 0.25, 0.625, 0.5f64.exp()),
        (f64::exp, 0.0, 0.0, 1e-3, 1.0),
        (|x| x * x * x.sqrt(), 0.0, 0.0, f64::INFINITY, 0.0),
    ] {
        seen.set((f64::INFINITY, f64::NEG_INFINITY));
        let r = d(watch(f), x, 1, &Options { lower, upper, ..def() });
        assert!(r.reliable() && covers(r.value, r.error, t) && r.error < 1e-6, "{x} in [{lower}, {upper}]: {r:?}");
        assert!(seen.get().0 >= lower && seen.get().1 <= upper, "called at {:?}", seen.get());
    }
    let r = d(f64::exp, 0.0, 2, &Options { lower: 0.0, ..def() });
    assert!(r.scheme == Scheme::Forward && covers(r.value, r.error, 1.0) && r.error < 1e-3, "{r:?}");
    // no bounds given, but the function has one
    let r = d(|x| x * x.sqrt(), 0.0, 1, &def());
    assert!(r.scheme == Scheme::Forward && r.value.abs() <= r.error && r.error < 1e-3, "{r:?}");
    let r = d(|x| (1.0 - x).ln() * (1.0 - x) * (1.0 - x), 1.0 - 1e-9, 1, &def());
    assert!(r.reliable() && covers(r.value, r.error, -(2.0 * 1e-9f64.ln() + 1.0) * 1e-9), "{r:?}");
    for (dir, s) in [(Direction::Forward, Scheme::Forward), (Direction::Backward, Scheme::Backward), (Direction::Central, Scheme::Central)] {
        for k in 1..=4 {
            let r = d(f64::exp, 0.5, k, &Options { direction: dir, ..def() });
            assert!(r.scheme == s && covers(r.value, r.error, 0.5f64.exp()) && r.error < 0.05, "{k} {r:?}");
        }
    }
}

#[test]
fn noise() {
    // noise of a given size, the same for the same x
    let noisy = |s: f64| move |x: f64| { let h = (x.to_bits() ^ (x.to_bits() >> 29)).wrapping_mul(0xBF58476D1CE4E5B9); x.sin() + s * ((h >> 11) as f64 / (1u64 << 52) as f64 - 1.0) };
    let (mut n, mut fails, mut worst) = (0, 0, 0.0f64);
    for i in 0..400 {
        let x = -3.0 + i as f64 * 0.01537;
        for s in [1e-12, 1e-9, 1e-6, 1e-3] {
            for (k, t) in [(1, x.cos()), (2, -x.sin())] {
                let r = d(noisy(s), x, k, &def());
                let e = (r.value - t).abs();
                n += 1;
                if r.reliable() && e > r.error {
                    fails += 1;
                    worst = worst.max(e / r.error);
                }
                assert!(r.error < 1000.0 * s.powf(if k == 1 { 0.8 } else { 0.6 }) + 1e-3 || !r.reliable(), "uselessly large: {x} {s} {k} {r:?}");
            }
        }
    }
    println!("noise: {fails} of {n} too small, by up to {worst:.2}");
    assert!(fails * 100 <= n && worst < 4.0, "{fails} of {n}, {worst}");
    // the caller knows better
    let r = d(noisy(1e-6), 1.0, 1, &Options { noise: 1e-6, ..def() });
    assert!((r.value - 1f64.cos()).abs() <= r.error, "{r:?}");
}

#[test]
fn functions_without_a_derivative() {
    let o = def();
    for f in [f64::abs as fn(f64) -> f64, |x: f64| x.max(0.0), |x: f64| 3.0 * x.abs() + x] {
        let r = d(f, 0.0, 1, &o);
        assert!(r.status == Status::NotSmooth && r.error >= 0.49, "{r:?}");
    }
    let r = d(|x: f64| (x - 1.0).abs(), 1.0, 1, &o);
    assert!(!r.reliable() && r.error >= 0.9, "{r:?}");
    // a jump, a cusp, an infinite slope: never a hang, never "reliable" with a small error
    for f in [|x: f64| if x >= 0.0 { 1.0 } else { 0.0 }, |x: f64| x.abs().sqrt(), |x: f64| x.cbrt()] {
        let calls = Cell::new(0);
        let r = d(|x| { calls.set(calls.get() + 1); f(x) }, 0.0, 1, &o);
        assert!(!r.reliable() || r.error > 1.0, "{r:?}");
        assert!(calls.get() < 400 && calls.get() == r.nfev, "{}", calls.get());
    }
    for f in [f64::abs as fn(f64) -> f64, |x: f64| x.max(0.0), |x: f64| if x > 0.0 { 1.0 } else if x < 0.0 { -1.0 } else { 0.0 }, |x: f64| x.cbrt(), |x: f64| x.abs().sqrt()] {
        for k in 2..=4 {
            let r = d(f, 0.0, k, &o);
            assert!(!r.reliable() && r.error == f64::INFINITY, "{k} {r:?}");
        }
    }
    // flat on one side of x only far away: 0 is right
    let r = d(|x: f64| x.max(0.0), -1.0, 1, &o);
    assert!(r.reliable() && r.value == 0.0 && r.error < 1e-12, "{r:?}");
    let r = d(|_| 5.0, 3.0, 1, &o);
    assert!(r.status == Status::NoiseLimit && r.value == 0.0 && r.error < 1e-14, "{r:?}");
    assert_eq!(d(|_| 5.0, 3.0, 1, &Options { atol: 1e-12, ..o }).status, Status::Converged);
}

#[test]
fn never_converging_is_bounded() {
    let mut state = 1u64;
    let calls = Cell::new(0);
    let r = derivative(&mut |_| { calls.set(calls.get() + 1); state = state.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); Ok::<f64, ()>((state >> 40) as f64) }, 1.0, 1, &def(), &no).unwrap();
    assert!(!r.reliable() || r.error > 1.0, "{r:?}");
    assert!(calls.get() < 400);
    for k in 1..=8 {
        for (f, x) in [(f64::ln as fn(f64) -> f64, 0.0), (|_| f64::NAN, 1.0), (|_| f64::INFINITY, 1.0), (|x| if x == 1.0 { 1.0 } else { f64::NAN }, 1.0), (|x| if x == 1.0 { f64::NAN } else { x }, 1.0)] {
            let n = Cell::new(0);
            let r = d(|x| { n.set(n.get() + 1); f(x) }, x, k, &def());
            assert!(r.status == Status::NonFinite && r.value.is_nan() && r.error == f64::INFINITY && n.get() < 100, "{r:?} {}", n.get());
        }
    }
}

#[test]
fn errors_pass_through() {
    let mut n = 0;
    let r = derivative(&mut |x| { n += 1; if n == 12 { Err("stop") } else { Ok(x) } }, 1.0, 1, &def(), &no);
    assert_eq!((r, n), (Err(Error::Callback("stop")), 12));
    let left = Cell::new(5);
    let r = derivative(&mut |x| Ok::<f64, ()>(x), 1.0, 1, &def(), &|| { left.set(left.get() - 1); left.get() == 0 });
    assert_eq!(r, Err(Error::Cancelled));
    let mut id = |x: f64| Ok::<f64, ()>(x);
    assert_eq!(derivative(&mut id, 1.0, 0, &def(), &no), Err(Error::Order));
    assert_eq!(derivative(&mut id, 1.0, 9, &def(), &no), Err(Error::Order));
    assert_eq!(derivative(&mut id, f64::NAN, 1, &def(), &no), Err(Error::NotFinite));
    assert_eq!(derivative(&mut id, 2.0, 1, &Options { upper: 1.0, ..def() }, &no), Err(Error::Bounds));
    assert_eq!(derivative(&mut id, 2.0, 1, &Options { lower: 3.0, upper: 1.0, ..def() }, &no), Err(Error::Bounds));
    assert_eq!(derivative(&mut id, 2.0, 1, &Options { rtol: -1.0, ..def() }, &no), Err(Error::Option("rtol")));
    assert_eq!(derivative(&mut id, 2.0, 1, &Options { scale: Some(0.0), ..def() }, &no), Err(Error::Option("scale")));
    assert_eq!(derivative(&mut id, 2.0, 1, &Options { max_levels: 3, ..def() }, &no), Err(Error::Option("max_levels")));
}

fn rosen(x: &[f64]) -> f64 {
    x.windows(2).map(|w| 100.0 * (w[1] - w[0] * w[0]).powi(2) + (1.0 - w[0]).powi(2)).sum()
}

#[test]
fn jacobians() {
    // SciPy's example: f(x1, x2, x3) = [x1, 5 x3, 4 x2^2 - 2 x3, x3 sin x1]
    let mut calls = 0;
    let x = [0.3, -1.25, 2.0];
    let j = jacobian(&mut |x, v| { calls += 1; v.copy_from_slice(&[x[0], 5.0 * x[2], 4.0 * x[1] * x[1] - 2.0 * x[2], x[2] * x[0].sin()]); Ok::<(), ()>(()) }, &x, 4, None, &def(), &no).unwrap();
    let t = [1.0, 0.0, 0.0, 0.0, 0.0, 5.0, 0.0, 8.0 * x[1], -2.0, x[2] * x[0].cos(), 0.0, x[0].sin()];
    assert_eq!((j.rows, j.cols, j.value.len(), j.nfev), (4, 3, 12, calls));
    for i in 0..12 {
        assert!(covers(j.value[i], j.error[i], t[i]) && j.error[i] < 1e-7, "{i}: {} +- {} for {}", j.value[i], j.error[i], t[i]);
    }
    // the gradient of a scalar function: one row
    let g = jacobian(&mut |x, v| { v[0] = rosen(x); Ok::<(), ()>(()) }, &[0.5; 3], 1, None, &def(), &no).unwrap();
    assert_eq!((g.rows, g.cols), (1, 3));
    for (a, b) in g.value.iter().zip([-51.0, -1.0, 50.0]) {
        assert!((a - b).abs() < 1e-7);
    }
    // outputs of different kinds: each its own status
    let j = jacobian(&mut |x, v| { v.copy_from_slice(&[x[0].abs(), f64::NAN, x[0].exp(), if x[0] < 0.0 { f64::NAN } else { x[0] }]); Ok::<(), ()>(()) }, &[0.0], 4, None, &def(), &no).unwrap();
    assert_eq!((j.status[0], j.status[1], j.status[2]), (Status::NotSmooth, Status::NonFinite, Status::Converged));
    assert!((j.value[3] - 1.0).abs() <= j.error[3] && j.error[3] < 1e-6, "{j:?}");
    // shapes at the edges
    let mut none = |_: &[f64], _: &mut [f64]| Ok::<(), ()>(());
    assert_eq!(jacobian(&mut none, &[], 3, None, &def(), &no).unwrap().value.len(), 0);
    assert_eq!(jacobian(&mut none, &[1.0], 0, None, &def(), &no).unwrap().rows, 0);
    assert!(jacobian(&mut none, &[1.0], 1, None, &def(), &no).unwrap().value[0].is_nan(), "nothing written is NaN, not 0");
    assert_eq!(jacobian(&mut none, &[1.0], 1, Some(&[]), &def(), &no), Err(Error::Bounds));
    assert_eq!(jacobian(&mut |_, _| Err(7), &[1.0], 1, None, &def(), &no), Err(Error::Callback(7)));
}

#[test]
fn hessians() {
    let x = [0.5, 0.5, 0.5];
    let mut calls = 0;
    let h = hessian(&mut |x| { calls += 1; Ok::<f64, ()>(rosen(x)) }, &x, None, &def(), &no).unwrap();
    assert!(symmetric(3, &h.value) && symmetric(3, &h.error) && h.nfev == calls);
    // rosen_hess at 1/2: 1200 x^2 - 400 y + 2, ...
    let t = [102.0, -200.0, 0.0, -200.0, 302.0, -200.0, 0.0, -200.0, 200.0];
    for i in 0..9 {
        assert!((h.value[i] - t[i]).abs() <= h.error[i] && h.error[i] < 1e-5, "{i}: {} +- {} for {}", h.value[i], h.error[i], t[i]);
    }
    // x of very different sizes; exp(x y / 1e4) + x^2 y at (1e4, 1e-3... )
    let (a, b) = (1.0e4, 0.25);
    let f = |x: &[f64]| (x[0] * x[1] / 1e4).exp() + x[0] * x[0] * x[1];
    let h = hessian(&mut |x| Ok::<f64, ()>(f(x)), &[a, b], None, &def(), &no).unwrap();
    let e = (a * b / 1e4f64).exp();
    let t = [e * b * b / 1e8 + 2.0 * b, e / 1e4 * (1.0 + a * b / 1e4) + 2.0 * a, 0.0, e * a * a / 1e8];
    for i in [0, 1, 3] {
        assert!(covers(h.value[i], h.error[i], t[i]) && h.error[i] < 1e-4 * t[i].abs().max(1.0), "{i}: {} +- {} for {} {:?}", h.value[i], h.error[i], t[i], h.status[i]);
    }
    // in a corner of its domain: f must not be called outside
    let f = |x: &[f64]| { assert!(x[0] >= 0.0 && x[1] <= 2.0, "{x:?}"); (x[0] - 2.0 * x[1]).exp() + (x[0] * x[1]).sin() };
    let h = hessian(&mut |x| Ok::<f64, ()>(f(x)), &[0.0, 2.0], Some(&[(0.0, 10.0), (-10.0, 2.0)]), &def(), &no).unwrap();
    let e = (-4.0f64).exp();
    for (i, t) in [(0, e), (1, -2.0 * e + 1.0), (2, -2.0 * e + 1.0), (3, 4.0 * e)] {
        assert!(covers(h.value[i], h.error[i], t) && h.error[i] < 1e-2, "{i}: {} +- {} for {t} {:?}", h.value[i], h.error[i], h.status[i]);
    }
    assert_eq!(hessian(&mut |_| Ok::<f64, ()>(1.0), &[], None, &def(), &no).unwrap().value.len(), 0);
    assert!(hessian(&mut |_| Ok::<f64, ()>(f64::NAN), &[1.0, 2.0], None, &def(), &no).unwrap().value.iter().all(|v| v.is_nan()));
    assert_eq!(hessian(&mut |_| Err("no"), &[1.0], None, &def(), &no), Err(Error::Callback("no")));
}

#[test]
fn complex_steps() {
    use common::*;
    let mut n = 0;
    for g in complex() {
        let table = include_str!("data/complex.txt").lines().find(|l| { let mut w = l.split_whitespace(); w.next() == Some(g.name) && w.next().unwrap().parse::<f64>().unwrap() == g.z0 }).unwrap();
        let t: f64 = table.split_whitespace().nth(3).unwrap().parse().unwrap();
        let r = complex_step(&mut |z| Ok::<Complex, ()>((g.f)(z)), g.z0, true, &no).unwrap();
        assert!(!r.suspect && covers(r.value, r.error + 1e-15 * t.abs(), t), "{} {}: {r:?} {t:e}", g.name, g.z0);
        assert!(r.error <= 1e-9 * t.abs() + 1e-58, "{} {r:?}", g.name);
        n += 1;
    }
    assert_eq!(n, 22);
    // not analytic as programmed
    for f in [|z: Complex| Complex::new(z.abs(), 0.0), |z: Complex| z.conj() * z.conj(), |z: Complex| if z.re > 1.0 { z } else { Complex::new(z.re, 0.0) }] {
        assert!(complex_step(&mut |z| Ok::<Complex, ()>(f(z)), 1.0, true, &no).unwrap().suspect);
    }
    for x in [1e-300, 1e300, -5e-324, 0.0, 1e-100] {
        let r = complex_step(&mut |z| Ok::<Complex, ()>(z * Complex::from(3.0) + Complex::from(1.0)), x, true, &no).unwrap();
        assert!((r.value - 3.0).abs() <= r.error + 1e-15 && r.error < 0.5 && !r.suspect, "{x} {r:?}");
    }
    // roundings on the real axis, which all points above one x share; and values near the end of the range
    let (mut bad, mut m) = (0, 0);
    for i in 1..500 {
        let x = i as f64 * 0.0613;
        for (r, t) in [(complex_step(&mut |z| Ok::<Complex, ()>(sin(c(1e5) * z)), x, true, &no).unwrap(), 1e5 * (1e5 * x).cos()), (complex_step(&mut |z| Ok::<Complex, ()>(exp(-z)), 20.0 * x, true, &no).unwrap(), -(-20.0 * x).exp())] {
            assert!(!r.suspect, "{x} {r:?}");
            m += 1;
            bad += ((r.value - t).abs() > r.error + 1e-15 * t.abs()) as usize;
        }
    }
    assert!(bad * 200 <= m, "{bad} of {m}");
    // digits lost by cancellation: the estimate covers them, or `suspect` is set
    let one = c(1.0);
    let mut open = 0;
    for i in 0..600 {
        let x = 10f64.powf(-6.0 + i as f64 * 0.01);
        let m = x.exp_m1();
        let e1 = (1..30).rev().fold(0.0, |s, n| s * x + n as f64 / (1..=n + 1).map(|i| i as f64).product::<f64>());
        for (r, t) in [
            (complex_step(&mut |z| Ok::<Complex, ()>(one / (exp(z) - one)), x, true, &no).unwrap(), -x.exp() / m / m),
            (complex_step(&mut |z| Ok::<Complex, ()>((exp(z) - one) / z), x, true, &no).unwrap(), e1),
            (complex_step(&mut |z| Ok::<Complex, ()>(z * z * z / (exp(z) - one)), x, true, &no).unwrap(), x * x * (3.0 - x * x.exp() / m) / m),
        ] {
            assert!(r.suspect || (r.value - t).abs() <= 3.0 * r.error + 2e-15 * t.abs(), "{x} {r:?} {t}");
            open += !r.suspect as usize;
        }
    }
    assert!(open > 1200, "{open}");
    for x in [690.0, 700.0, 705.0] {
        let r = complex_step(&mut |z| Ok::<Complex, ()>(exp(-z)), x, true, &no).unwrap();
        assert!(!r.suspect && (r.value + (-x).exp()).abs() <= r.error && r.error < 1e-3 * r.value.abs(), "{x} {r:?}");
    }
    assert!(!complex_step(&mut |z| Ok::<Complex, ()>(sin(z)), 1e10, true, &no).unwrap().suspect);
    let r = complex_step(&mut |_| Ok::<Complex, ()>(Complex::new(f64::NAN, 0.0)), 1.0, true, &no).unwrap();
    assert!(r.value.is_nan() && r.error == f64::INFINITY);
    assert_eq!(complex_step(&mut |_| Err(3), 1.0, true, &no), Err(Error::Callback(3)));
    assert_eq!(complex_step(&mut |z| Ok::<Complex, ()>(z), f64::INFINITY, true, &no), Err(Error::NotFinite));
}

/// Recorded from SciPy 1.18.1 by tools/make_scipy.py
#[test]
fn scipy_rule() {
    let fs = common::real();
    let mut n = 0;
    for l in include_str!("data/scipy.txt").lines() {
        let w: Vec<&str> = l.split_whitespace().collect();
        let p = |i: usize| w[i].parse::<f64>().unwrap();
        let f = fs.iter().find(|f| f.name == w[0]).unwrap().f;
        let o = ScipyOptions { step_direction: p(2), order: p(3) as usize, step_factor: p(4), ..Default::default() };
        let r = scipy_derivative(&mut |x, v| { v[0] = f(x); v[1] = 2.0 * x; Ok::<(), ()>(()) }, p(1), 2, &o, &no).unwrap();
        assert_eq!((r[0].status.code(), r[0].nit, r[0].nfev), (p(7) as i32, p(8) as usize, p(9) as usize), "{l}: {:?}", r[0]);
        if r[0].status == ScipyStatus::Converged {
            assert!((r[0].df - p(5)).abs() <= 1e-7 * p(5).abs(), "{l}: {:?}", r[0]);
        }
        assert!((r[1].df - 2.0).abs() < 1e-6, "{:?}", r[1]);
        n += 1;
    }
    assert!(n > 150, "{n}");
    let run = |x: f64, o: ScipyOptions| scipy_derivative(&mut |x, v| { v[0] = x; Ok::<(), ()>(()) }, x, 1, &o, &no);
    let o = ScipyOptions::default();
    assert_eq!(run(1e20, o).unwrap()[0].status, ScipyStatus::StepLost);
    assert_eq!(run(1.0, ScipyOptions { initial_step: -1.0, ..o }).unwrap()[0].status, ScipyStatus::NonFinite);
    assert_eq!(run(1.0, ScipyOptions { maxiter: 0, ..o }), Err(Error::Option("maxiter")));
    assert_eq!(run(1.0, ScipyOptions { step_factor: 1.0, ..o }), Err(Error::Option("step_factor")));
    assert_eq!(run(1.0, ScipyOptions { order: 0, ..o }), Err(Error::Order));
    assert_eq!(scipy_derivative(&mut |_, _| Err("e"), 1.0, 1, &o, &no), Err(Error::Callback("e")));
    assert_eq!(scipy_derivative(&mut |_, _| Err("e"), 1.0, 0, &o, &no), Err(Error::Callback("e")));
}

/// Functions whose argument is rounded inside f: 1 - x^2 and the like, 1e-8 to 1e-4 from x = 1, where a rounding of x moves f by up to 1e8 of its own roundings. Exact values: closed forms of 1 - x, which is exact.
#[test]
fn a_rounded_argument() {
    type F = (&'static str, fn(f64) -> f64, fn(f64) -> f64);
    let cancel: [F; 4] = [
        ("1-x^2", |x| 1.0 - x * x, |x| -2.0 * x),
        ("sqrt(1-x^2)", |x| (1.0 - x * x).sqrt(), |x| -x / ((1.0 - x) * (1.0 + x)).sqrt()),
        ("1/sqrt(1-x^2)", |x| 1.0 / (1.0 - x * x).sqrt(), |x| x / ((1.0 - x) * (1.0 + x)).powf(1.5)),
        ("acos", |x| (1.0 - x * x).sqrt().atan2(x), |x| -1.0 / ((1.0 - x) * (1.0 + x)).sqrt()),
    ];
    let mut r = common::Random(45);
    let mut n = [0; 3];
    for _ in 0..400 {
        let u = 10f64.powf(-8.0 + 4.0 * r.unit());
        let x = 1.0 - u;
        let u = 1.0 - x;
        for (name, f, t) in cancel {
            let t = t(x);
            let s = Some(u);
            for (i, o) in [def(), Options { scale: s, ..def() }, Options { scale: Some(u / 2.0), direction: Direction::Forward, ..def() }].into_iter().enumerate() {
                let v = d(f, x, 1, &o);
                assert!(!v.reliable() || covers(v.value, v.error * (1.0 + 1e-9) + 1e-15 * t.abs(), t), "{name}, 1-x = {u:e}, {o:?}: {v:?}, exactly {t:e}");
                assert!(v.status != Status::Converged || v.error <= o.atol + o.rtol * v.value.abs(), "{name}, 1-x = {u:e}: {v:?}");
                n[i] += v.reliable() as usize;
            }
        }
    }
    // (the bad scales end `Inconsistent` more often: the noise of the arguments widens the error, but excuses nothing)
    assert!(n[0] > 1580 && n[1] > 1430 && n[2] > 1550, "too many refused: {n:?} of 1600");
    // 1 - cos x near 0
    let mut n = 0;
    for _ in 0..1000 {
        let x = 10f64.powf(-8.0 + 7.0 * r.unit());
        for o in [def(), Options { scale: Some(x), ..def() }] {
            let v = d(|x| 1.0 - x.cos(), x, 1, &o);
            assert!(!v.reliable() || covers(v.value, v.error, x.sin()), "1-cos x, {x:e}, {o:?}: {v:?}, exactly {:e}", x.sin());
            n += v.reliable() as usize;
        }
    }
    assert!(n > 1000, "too many refused: {n}");
}

/// The off-diagonal entries of a Hessian and one-sided and higher derivatives of the same kind.
#[test]
fn a_rounded_argument_of_two() {
    let mut r = common::Random(46);
    for _ in 0..300 {
        // f = 1 - x^2 y, f_xy = -2x
        let (x, y) = (1.0 - 10f64.powf(-8.0 + 4.0 * r.unit()), 1.0);
        let h = hessian(&mut |v: &[f64]| Ok::<f64, ()>(1.0 - v[0] * v[0] * v[1]), &[x, y], None, &Options { scale: Some(1.0 - x), ..def() }, &no).unwrap();
        let ok = matches!(h.status[1], Status::Converged | Status::NoiseLimit);
        assert!(!ok || covers(h.value[1], h.error[1], -2.0 * x), "{x}: {h:?}");
        let v = d(|x| 1.0 - x * x, x, 2, &Options { scale: Some(1.0 - x), ..def() });
        assert!(!v.reliable() || covers(v.value, v.error, -2.0), "{x}: {v:?}");
    }
}

#[test]
fn an_infinite_error_is_not_reliable() {
    for p in [f64::MAX, -f64::MAX] {
        for x in [0.0, 1.0, -3.5] {
            let r = d(move |x| (x - p).abs(), x, 1, &def());
            assert!(!r.reliable() || r.error.is_finite(), "{p} {x}: {r:?}");
            let r = d(move |_| p, x, 1, &def());
            assert!(!r.reliable() || r.error.is_finite(), "{p} {x}: {r:?}");
        }
    }
    for status in [Status::Converged, Status::NoiseLimit] {
        let r = Estimate { value: 0.0, error: f64::INFINITY, status, scheme: Scheme::Central, step: 1.0, nfev: 1 };
        assert!(!r.reliable() && !Estimate { error: f64::NAN, ..r }.reliable() && Estimate { error: 1e300, ..r }.reliable());
    }
}

/// Without `check` the estimate contains what a rounding of x does to f': 4 times the change over 3 ulp (SPEC.md, section 3, E1), 12 ulp f''.
#[test]
fn a_rounding_of_the_complex_step() {
    let mut r = common::Random(48);
    for _ in 0..300 {
        let x = 1e11 * 10f64.powf(r.unit());
        let v = complex_step(&mut |z| Ok::<Complex, ()>(common::sin(z)), x, false, &no).unwrap();
        let ulp = f64::from_bits(x.to_bits() + 1) - x;
        assert!(covers(v.value, v.error, x.cos()) && v.error >= 12.0 * ulp * x.sin().abs() - 40.0 * ulp * ulp, "{x}: {v:?}");
    }
}

/// Both values in psi(t) = f(t, t) - f(t, -t) count for its noise. For f = x^2, psi = 0 and E(h)/h^2 = 0 for each step, with the noise 2u (h^2 + h^2)/h^2 = 4u of the values and
/// 2 (2u h) (4h)/h^2 = 16u of the arguments (4h: the slope over the longer step), 8u for the step 2h. Weights 4/3 and -1/3, and f_xy = psi''/4 = E/2h^2: (4/3 20u + 1/3 12u)/2 = 46/3 u.
/// Without one of the two values it would be 41/3 u.
#[test]
fn noise_of_the_mixed_derivative() {
    let u = f64::EPSILON / 2.0;
    let f = |v: &[f64]| Ok::<f64, ()>(v[0] * v[0]);
    let r = hessian(&mut |v: &[f64]| f(v), &[0.0, 0.0], None, &def(), &no).unwrap();
    assert!(r.value[1] == 0.0 && (15.3..15.5).contains(&(r.error[1] / u)), "{r:?}");
}

/// The noise of the arguments is an upper limit. It mustn't make a slow convergence look like noise, nor refuse what was accepted without it.
#[test]
fn argument_noise_decides_nothing_else() {
    // from the left, 1.4e-12 from the end of the domain: the misfit falls from step to step, below that limit; right is -7.036e91
    let r = d(|x| (1.0 - x * x).sqrt(), 0.9999999999986299, 8, &def());
    assert!(!r.reliable() || covers(r.value, r.error, -7.036205460532584e91), "{r:?}");
    let mut r = common::Random(49);
    let mut n = [0; 4];
    for _ in 0..300 {
        // (1 - cos x)/x^2, high orders
        let x = 3e-4 * 1e3f64.powf(r.unit());
        n[0] += (5..=8).filter(|k| d(|x| (1.0 - x.cos()) / (x * x), x, *k, &def()).reliable()).count();
        // rounded to 4 decimals: only the long steps say something
        let x = 10.0 * r.unit() - 5.0;
        n[1] += (1..=4).filter(|k| d(|x| (x.sin() * 1e4).round() / 1e4, x, *k, &def()).reliable()).count();
        // hours in seconds, 1.7e9 s from 0
        let (x, p) = (1.7e9 + 1e8 * r.unit(), (1.4e9 + 1e8 * r.unit()).round());
        n[2] += (1..=4).filter(|k| d(|x| 1e3 + 1e-8 * (x - p) + (std::f64::consts::TAU * (x - p) / 3600.0).sin(), x, *k, &def()).reliable()).count();
        let x = 1e10 * r.unit();
        n[3] += (1..=4).filter(|k| d(f64::sin, x, *k, &Options { rtol: 1e-4, ..def() }).reliable()).count();
    }
    // (of 1200 each; without the staircase after `Unresolved` 302 of the second, and the last 988 if two answers may agree by the noise of their arguments)
    assert!(n[0] >= 1000 && n[1] >= 800 && n[2] >= 980 && n[3] >= 1190, "{n:?}");
}

/// A part of 10 to 100 roundings beside x^2 or x^3 can't always be seen (SPEC.md, section 2), but mostly. With the noise of the arguments counted in the check, 45% were missed.
#[test]
fn parts_of_some_roundings() {
    let mut r = common::Random(50);
    let (mut reliable, mut missed) = (0, 0);
    for i in 0..1000 {
        let (x, p) = (1e3 * 1e4f64.powf(r.unit()), 6.0 * r.unit());
        let square = i % 2 == 0;
        let (f0, slope) = if square { (x * x, 2.0 * x) } else { (x * x * x, 3.0 * x * x) };
        let a = f0 * f64::EPSILON / 2.0 * 10.0 * 10f64.powf(r.unit());
        let e = d(|x| if square { x * x } else { x * x * x } + a * (x + p).sin(), x, 1, &def());
        if e.reliable() {
            reliable += 1;
            missed += usize::from(!covers(e.value, e.error, slope + a * (x + p).cos()));
        }
    }
    assert!(reliable >= 950 && missed <= 170, "{missed} of {reliable}");
}

/// A small fast part beside a steep slow one. Steps of 10 to 20 periods of it leave a misfit far above the roundings of f, though below 2u |x f'|: no noise of the argument.
#[test]
fn a_ripple_on_a_steep_function() {
    // right: mpmath, 50 digits; the lower one is e^x (1 + 1e-12 sin(100 x))
    let ripple = |a: f64| move |x: f64| x.sin() + a * (100.0 * x).sin();
    for (e, right) in [
        (d(ripple(1e-12), 1e4, 4, &def()), -0.305649388238),
        (d(ripple(1e-12), 1e4, 6, &def()), 0.65560789106),
        (d(ripple(1e-10), 1e6, 4, &def()), -0.3406771119),
        (d(|x| x.exp() * (1.0 + 1e-12 * (100.0 * x).sin()), 500.0, 5, &def()), 1.40264000137e217),
    ] {
        assert!(e.reliable() && covers(e.value, e.error, right), "{e:?} {right}");
    }
    // sin x + a sin(w x), x in 1e3..1e7, and e^x (1 + a sin(w x)), x in 100..700, a from 1e2 to 1e7 roundings of f(x), w in 1..1000: 250 and 197 of 1500 were missed
    let mut r = common::Random(70);
    for exp in [false, true] {
        let (mut reliable, mut missed, mut runs) = (0, 0, 0);
        while runs < 1500 {
            let x = if exp { 100.0 + 600.0 * r.unit() } else { 1e3 * 1e4f64.powf(r.unit()) };
            if !exp && x.sin().abs() < 0.1 {
                continue;
            }
            runs += 1;
            let (a, w, k) = (100.0 * 1e5f64.powf(r.unit()) * f64::EPSILON / 2.0 * if exp { 1.0 } else { x.sin().abs() }, 1e3f64.powf(r.unit()), 1 + (8.0 * r.unit()) as usize);
            // (the angle w x is rounded in `right`)
            let blur = f64::EPSILON * w * x * a * (1.0 + w * w).powf(k as f64 / 2.0) * if exp { x.exp() } else { 1.0 };
            let turn = k as f64 * std::f64::consts::FRAC_PI_2;
            let (e, right) = if exp {
                // a Im((1 + iw)^k e^(iwx)) e^x
                let (size, angle) = ((1.0 + w * w).powf(k as f64 / 2.0), k as f64 * w.atan());
                (d(|x| x.exp() * (1.0 + a * (w * x).sin()), x, k, &def()), x.exp() * (1.0 + a * size * (w * x + angle).sin()))
            } else {
                (d(|x| x.sin() + a * (w * x).sin(), x, k, &def()), (x + turn).sin() + a * w.powi(k as i32) * (w * x + turn).sin())
            };
            if e.reliable() {
                reliable += 1;
                missed += usize::from(!((e.value - right).abs() <= e.error + blur + 1e-13 * right.abs()));
            }
        }
        println!("{exp} {missed} of {reliable}");
        assert!(reliable >= 1400 && missed <= if exp { 8 } else { 50 }, "{exp}: {missed} of {reliable}");
    }
}

/// The same in a Jacobian and a Hessian: 415 of 5463 and 889 of 5460 were missed.
#[test]
fn a_ripple_in_two_variables() {
    let mut r = common::Random(71);
    let mut n = [[0; 2]; 3];
    for _ in 0..1000 {
        let (x, y) = (1e3 * 1e4f64.powf(r.unit()), 1e3 * 1e4f64.powf(r.unit()));
        if x.sin().abs() < 0.1 {
            continue;
        }
        let (a, w) = (1e-14 * 1e5f64.powf(r.unit()), 1e3f64.powf(r.unit()));
        let f = |t: &[f64]| t[0].sin() + a * (w * t[0]).sin() + t[1].cos();
        let good = |s: Status| matches!(s, Status::Converged | Status::NoiseLimit);
        let mut count = |i: usize, v: f64, e: f64, ok: bool, right: f64| {
            n[i][0] += usize::from(ok);
            // (the angle w x is rounded in `right`)
            n[i][1] += usize::from(ok && (v - right).abs() > e + f64::EPSILON * (1.0 + 4.0 * w * x * a * w * w));
        };
        let j = jacobian(&mut |t: &[f64], out: &mut [f64]| { out[0] = f(t); Ok::<(), ()>(()) }, &[x, y], 1, None, &def(), &no).unwrap();
        count(0, j.value[0], j.error[0], good(j.status[0]), x.cos() + a * w * (w * x).cos());
        let h = hessian(&mut |t: &[f64]| Ok::<f64, ()>(f(t)), &[x, y], None, &def(), &no).unwrap();
        count(1, h.value[0], h.error[0], good(h.status[0]), -x.sin() - a * w * w * (w * x).sin());
        count(2, h.value[1], h.error[1], good(h.status[1]), 0.0);
    }
    println!("{n:?}");
    assert!(n.iter().all(|n| n[0] >= 850) && n[0][1] == 0 && n[1][1] <= 2 && n[2][1] == 0, "{n:?}");
}

/// The rounding steps of f lie the same way on both sides of x, or f is c/x^2 with c a multiple of 2^-53: the differences cancel, or have a slope of their own (0 +- 1e-12 for 1, -4.2e7 +- 1.7e-5 for -1.8e-9).
#[test]
fn a_symmetric_staircase() {
    let near = |x: f64| Options { scale: Some(x), ..def() };
    type F = fn(f64) -> f64;
    let over: F = |x| (1.0 - x.cos()) / x / x;
    for (f, x, k, scale, right) in [
        ((|x| 1.0 - x.cos()) as F, 2.0759392788046655e-8, 2, 2.0759392788046655e-8, 1.0),
        (|x| x - x.sin(), 2.692038395987827e-8, 2, 2.692038395987827e-8, 2.692038395987827e-8),
        (|x| x.sinh() - x, 2.51526608149243e-8, 1, 2.51526608149243e-8 / 4.0, 3.1632817303531415e-16),
        (over, 2.190674458686041e-8, 1, 2.190674458686041e-8, -1.8e-9),
    ] {
        let r = d(f, x, k, &near(scale));
        assert!(covers(r.value, r.error, right), "{x} {k}: {r:?} {right}");
    }
    // the derivatives 1 to 4
    type D = fn(f64) -> [f64; 4];
    let all: [(&str, F, D); 8] = [
        ("1 - cos x", |x| 1.0 - x.cos(), |x| [x.sin(), x.cos(), -x.sin(), -x.cos()]),
        ("x - sin x", |x| x - x.sin(), |x| [2.0 * (x / 2.0).sin().powi(2), x.sin(), x.cos(), -x.sin()]),
        ("sinh x - x", |x| x.sinh() - x, |x| [2.0 * (x / 2.0).sinh().powi(2), x.sinh(), x.cosh(), x.sinh()]),
        ("x - atan x", |x| x - x.atan(), |x| [x * x, 2.0 * x, 2.0, -24.0 * x]),
        ("tan x - x", |x| x.tan() - x, |x| [x * x, 2.0 * x, 2.0, 16.0 * x]),
        ("(1 - cos x)/x^2", over, |x| [-x / 12.0, -1.0 / 12.0, x / 30.0, 1.0 / 30.0]),
        ("sqrt(1 - cos(x)^2)", |x| (1.0 - x.cos() * x.cos()).sqrt(), |x| [1.0, -x, -1.0, x]),
        ("(1 - cos x) e^x", |x| (1.0 - x.cos()) * x.exp(), |x| [x + 1.5 * x * x, 1.0 + 3.0 * x, 3.0 + 5.0 * x, 5.0]),
    ];
    let mut r = common::Random(28);
    let mut bad = Vec::new();
    for (name, f, right) in all {
        let (mut reliable, mut missed, mut worst) = ([0; 4], [0; 4], 0.0f64);
        for _ in 0..600 {
            let x = 1e-9 * 1e3f64.powf(r.unit());
            for k in 1..=4 {
                for (j, scale) in [x, x / 4.0, 1e-8, x / 50.0].into_iter().enumerate() {
                    let o = near(scale);
                    let e = d(f, x, k, &o);
                    assert!(e.status != Status::Converged || e.error <= o.atol + o.rtol * e.value.abs(), "{name} {x} {k}: {e:?}");
                    if e.reliable() {
                        reliable[j] += 1;
                        // (the formulas above are cut off after the first terms)
                        let ratio = (e.value - right(x)[k - 1]).abs() / (e.error + 1e-9 * right(x)[k - 1].abs());
                        missed[j] += usize::from(ratio > 1.0);
                        worst = worst.max(ratio);
                    }
                }
            }
        }
        println!("{name}: missed {missed:?} of {reliable:?}, worst {worst:.2e}");
        bad.extend((missed != [0; 4]).then_some((name, missed)));
    }
    assert!(bad.is_empty(), "{bad:?}");
    // several steps of ulp(x), default options (the estimate was 4.1e-12)
    let x = 5.553036760914796e-7;
    let e = d(|x| x - x.sin(), x, 2, &def());
    assert!(covers(e.value, e.error, x) && e.error < 5e-3 * x, "{e:?}");
    // rounded to 2 decimals, one-sided: 0 +- 1e-13
    let mut missed = 0;
    for i in 0..12000 {
        // (half of them next to a maximum, where the differences cancel most often)
        let (x, k) = (if i % 8 < 4 { 10.0 * r.unit() - 5.0 } else { 1.47 + 0.2 * r.unit() }, 1 + i % 4);
        let e = d(|x| (x.sin() * 100.0).round() / 100.0, x, k, &Options { direction: [Direction::Forward, Direction::Backward, Direction::Auto][i % 3], ..def() });
        let right = (x + k as f64 * std::f64::consts::FRAC_PI_2).sin();
        missed += usize::from(e.reliable() && (e.value - right).abs() > e.error);
    }
    assert!(missed == 0, "{missed}");
}

/// The points further out than the steps are asked for until this output is finite there, not any other.
#[test]
fn constant_beside_another_output() {
    let o = Options { scale: Some(3e-10), ..def() };
    let r = jacobian(&mut |t: &[f64], out: &mut [f64]| {
        out[0] = if t[0].abs() > 0.5 { f64::NAN } else { 1.0 - t[0].cos() };
        out[1] = t[0];
        Ok::<(), ()>(())
    }, &[3e-10], 2, None, &o, &no).unwrap();
    // finite only near x
    for end in [0.5, 0.01, 1e-5, 3e-8] {
        for (lower, upper) in [(f64::NEG_INFINITY, f64::INFINITY), (-end, end)] {
            let e = d(|x| if x.abs() > end { f64::NAN } else { 1.0 - x.cos() }, 3e-10, 1, &Options { lower, upper, ..o });
            assert!(e.reliable() && covers(e.value, e.error, 3e-10), "{end}: {e:?}");
            // (the first jump of 2^-53, not the whole change up to `end`; and 0 +- something isn't `Converged`)
            assert!(e.error < 1e-4 && e.status == Status::NoiseLimit, "{end}: {e:?}");
        }
    }
    assert!(covers(r.value[0], r.error[0], 3e-10) && covers(r.value[1], r.error[1], 1.0) && r.error[1] < 1e-5, "{r:?}");
}

/// The steps can't go long on one side, next to a bound or by request, and all of them lie between two jumps, which longer ones on the other side would show (-8.2e7 +- 2e-5 for -1.2e-9, `Converged`; 0 +- 5e-13 for 1).
#[test]
fn a_staircase_beside_a_bound() {
    type F = fn(f64) -> f64;
    let over: F = |x| (1.0 - x.cos()) / x / x;
    let times: F = |x| (1.0 - x.cos()) * x.exp();
    // right: mpmath, 200 bits
    for (f, x, k, lower, direction, right) in [
        (over, 1.3965557150806156e-8, 1, 0.0, Direction::Auto, -1.1637964292338464e-9),
        (over, 1.8618518775945467e-8, 1, f64::NEG_INFINITY, Direction::Forward, -1.5515432313287889e-9),
        (times, 1.4810762530014453e-8, 2, 0.0, Direction::Auto, 1.000000044432288),
        // the jump is the only one within 3 x, and f changes as much by 1/x^2 as by it
        (over, 1.0797164234813468e-8, 1, f64::NEG_INFINITY, Direction::Forward, -8.997636862344557e-10),
    ] {
        let e = d(f, x, k, &Options { lower, direction, ..def() });
        assert!(!e.reliable() || covers(e.value, e.error, right), "{x} {k}: {e:?} {right}");
    }
}
/// The same for 11 functions with 7 kinds of bounds; in three parts, which run side by side
#[test]
fn a_staircase_beside_a_bound_1() {
    staircases_beside_bounds(0..4);
}
#[test]
fn a_staircase_beside_a_bound_2() {
    staircases_beside_bounds(4..8);
}
#[test]
fn a_staircase_beside_a_bound_3() {
    staircases_beside_bounds(8..11);
}
fn staircases_beside_bounds(which: std::ops::Range<usize>) {
    type F = fn(f64) -> f64;
    type D = fn(f64) -> [f64; 4];
    let over: F = |x| (1.0 - x.cos()) / x / x;
    let times: F = |x| (1.0 - x.cos()) * x.exp();
    // sin(x) e^x and its derivatives
    let product: D = |x| [1, 2, 3, 4].map(|k| 2f64.powf(k as f64 / 2.0) * x.exp() * (x + k as f64 * std::f64::consts::FRAC_PI_4).sin());
    // (the least x: below it f is 0 from there to 0)
    let all: [(&str, F, D, f64, f64); 11] = [
        ("1 - cos x", |x| 1.0 - x.cos(), |x| [x.sin(), x.cos(), -x.sin(), -x.cos()], 1.1e-8, 1e-6),
        ("(1 - cos x)/x^2", over, |x| [-x / 12.0, -1.0 / 12.0, x / 30.0, 1.0 / 30.0], 1.1e-8, 1e-6),
        ("(1 - cos x) e^x", times, |x| [x + 1.5 * x * x, 1.0 + 3.0 * x, 3.0 + 5.0 * x, 5.0], 1.1e-8, 1e-6),
        ("(x - sin x)/x^3", |x| (x - x.sin()) / (x * x * x), |x| [-x / 60.0, -1.0 / 60.0, x / 210.0, 1.0 / 210.0], 2.2e-8, 1e-6),
        ("(e^x - 1 - x)/x^2", |x| (x.exp() - 1.0 - x) / (x * x), |x| [1.0 / 6.0 + x / 12.0, 1.0 / 12.0 + x / 20.0, 0.05 + x / 30.0, 1.0 / 30.0], 1.1e-8, 1e-6),
        ("sinh x - x", |x| x.sinh() - x, |x| [2.0 * (x / 2.0).sinh().powi(2), x.sinh(), x.cosh(), x.sinh()], 2.2e-8, 1e-6),
        ("ln(1 + x)/x", |x| (1.0 + x).ln() / x, |x| [-0.5 + 2.0 / 3.0 * x, 2.0 / 3.0 - 1.5 * x, -1.5 + 4.8 * x, 4.8], 1.1e-8, 1e-6),
        ("(sqrt(1 + x^2) - 1)/x^2", |x| ((1.0 + x * x).sqrt() - 1.0) / (x * x), |x| [-x / 4.0, -0.25, 1.5 * x, 1.5], 2.2e-8, 1e-6),
        ("f32(sin x) e^x", |x| (x.sin() as f32) as f64 * x.exp(), product, 0.05, 5.0),
        ("round(sin x, 2) e^x", |x| (x.sin() * 100.0).round() / 100.0 * x.exp(), product, 0.05, 5.0),
        ("round(sin x, 4) e^x", |x| (x.sin() * 1e4).round() / 1e4 * x.exp(), product, 0.05, 5.0),
    ];
    let inf = f64::INFINITY;
    let settings: [(fn(f64) -> (f64, f64), &[Direction]); 7] = [
        (|_| (0.0, f64::INFINITY), &[Direction::Auto, Direction::Forward, Direction::Backward, Direction::Central]),
        (|x| (x, f64::INFINITY), &[Direction::Auto, Direction::Forward]),
        (|x| (x * (1.0 - 1e-3), f64::INFINITY), &[Direction::Auto, Direction::Forward, Direction::Central]),
        (|x| (x * (1.0 - 1e-7), f64::INFINITY), &[Direction::Auto, Direction::Central]),
        (|x| (f64::NEG_INFINITY, x * (1.0 + 1e-7)), &[Direction::Auto, Direction::Backward]),
        (|x| (x / 100.0, 3.0 * x), &[Direction::Auto, Direction::Central]),
        (|_| (f64::NEG_INFINITY, f64::INFINITY), &[Direction::Forward, Direction::Backward]),
    ];
    // (one sequence of random numbers for all parts: 150 times 75 for each function)
    let after = |functions: usize| { let mut r = common::Random(29); (0..functions * 150 * 75).for_each(|_| { r.unit(); }); r };
    let mut r = after(which.start);
    let mut bad = Vec::new();
    for (name, f, right, from, to) in all[which.clone()].iter().copied() {
        let (mut reliable, mut missed, mut worst) = (0, 0, 0.0f64);
        for _ in 0..150 {
            let x = from * (to / from).powf(r.unit());
            let right = right(x);
            let mut count = |v: f64, e: f64, ok: bool, right: f64| {
                if ok {
                    reliable += 1;
                    let ratio = (v - right).abs() / (e + 1e-9 * right.abs());
                    missed += usize::from(ratio > 1.0);
                    worst = worst.max(ratio);
                }
            };
            for (bounds, directions) in settings {
                let (lower, upper) = bounds(x);
                for direction in directions {
                    for scale in [None, Some(x), Some(x / 4.0), Some(x / 50.0)] {
                        let k = 1 + (4.0 * r.unit()) as usize;
                        let e = d(|y| { assert!(lower <= y && y <= upper); f(y) }, x, k, &Options { lower, upper, direction: *direction, scale, ..def() });
                        count(e.value, e.error, e.reliable(), right[k - 1]);
                    }
                }
                if directions[0] == Direction::Auto {
                    // the same in two variables
                    let good = |s: Status, e: f64| matches!(s, Status::Converged | Status::NoiseLimit) && e < inf;
                    let b = [(lower, upper), (-inf, inf)];
                    let o = Options { scale: [None, Some(x)][(2.0 * r.unit()) as usize], ..def() };
                    let j = jacobian(&mut |t: &[f64], v: &mut [f64]| { (v[0], v[1]) = (t[0] * t[1], f(t[0])); Ok::<(), ()>(()) }, &[x, 1.0], 2, Some(&b), &o, &no).unwrap();
                    count(j.value[2], j.error[2], good(j.status[2], j.error[2]), right[0]);
                    let h = hessian(&mut |t: &[f64]| Ok::<f64, ()>(f(t[0]) * t[1]), &[x, 1.0], Some(&b), &o, &no).unwrap();
                    count(h.value[0], h.error[0], good(h.status[0], h.error[0]), right[1]);
                    count(h.value[1], h.error[1], good(h.status[1], h.error[1]), right[0]);
                }
            }
        }
        println!("{name}: missed {missed} of {reliable}, worst {worst:.2e}");
        // (a few by less than twice: jumps of 0.01 e^x between steps of 0.8, and a few steps of ulp(x))
        bad.extend((missed * 1000 > reliable || worst > 2.0).then_some((name, missed)));
    }
    assert_eq!(r.0, after(which.end).0);
    assert!(bad.is_empty(), "{bad:?}");
}

/// The search for jumps next to a bound only adds to the error, and little for a smooth f; and a pole or a corner further out isn't a jump.
#[test]
fn a_bound_costs_a_smooth_function_nothing() {
    let mut r = common::Random(30);
    type F = fn(f64) -> f64;
    let all: [(F, F); 5] = [(f64::exp, f64::exp), (f64::sin, f64::cos), (f64::ln, |x| 1.0 / x), (|x| 1.0 / (x - 4.0), |x| -1.0 / (x - 4.0).powi(2)), (|x| (x - 3.5).max(0.0) + x * x, |x| 2.0 * x)];
    for (f, right) in all {
        for _ in 0..200 {
            let x = 0.5 + 2.0 * r.unit();
            let near = 1e-6 * 1e5f64.powf(r.unit());
            for (lower, upper) in [(x - near, f64::INFINITY), (x, f64::INFINITY), (0.4, x + near)] {
                let e = d(f, x, 1, &Options { lower, upper, ..def() });
                assert!(e.reliable() && covers(e.value, e.error, right(x)) && e.error <= 1e-6 * right(x).abs(), "{x} {lower} {upper}: {e:?} {}", right(x));
                // the mixed derivative of f(u) v, whose terms linear in the step are far larger than what is looked for
                for scale in [None, Some(0.1), Some(x), Some(x / 50.0)] {
                    let o = Options { scale, ..def() };
                    let m = hessian(&mut |t: &[f64]| Ok::<f64, ()>(f(t[0]) * t[1]), &[x, 1.0], Some(&[(lower, upper), (f64::NEG_INFINITY, f64::INFINITY)]), &o, &|| false).unwrap();
                    assert!(covers(m.value[1], m.error[1], right(x)) && m.error[1] <= 1e-5 * (right(x).abs() + f(x).abs()), "{x} {lower} {upper} {scale:?}: {} {} {}", m.value[1], m.error[1], right(x));
                }
            }
        }
    }
}
