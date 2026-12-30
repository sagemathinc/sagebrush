//! Fixed numbers for every public function and every field it returns, with the options that change it.
//! tests/data/fixed.txt has them. tools/fixed.py computes it without any code of src/: in exact fractions from the formulas of SPEC.md, and with SciPy 1.18.1 as a black box for `scipy_derivative`.
use std::cell::Cell;
use taylor_diff::*;

const U: f64 = f64::EPSILON / 2.0;
const STEP: f64 = 6918863926548139.0 / 9007199254740992.0;
fn no() -> bool {
    false
}
fn d(f: impl Fn(f64) -> f64, x: f64, k: usize, o: &Options) -> Estimate {
    let n = Cell::new(0);
    let r = derivative(&mut |y| { n.set(n.get() + 1); Ok::<f64, ()>(f(y)) }, x, k, o, &no).unwrap();
    assert_eq!(r.nfev, n.get());
    r
}
fn def() -> Options {
    Options::default()
}
fn near(a: f64, b: f64, tol: f64) -> bool {
    (a - b).abs() <= tol * b.abs()
}
fn lines(kind: &str) -> Vec<Vec<&'static str>> {
    let all: Vec<Vec<&str>> = include_str!("data/fixed.txt").lines().map(|l| l.split(' ').collect::<Vec<_>>()).filter(|w| w[0] == kind).collect();
    assert!(!all.is_empty(), "{kind}");
    all
}
fn num(w: &[&str], i: usize) -> f64 {
    w[i].parse().unwrap()
}
fn side(w: &str) -> (Direction, Scheme) {
    match w {
        "0" => (Direction::Auto, Scheme::Central),
        "1" => (Direction::Forward, Scheme::Forward),
        _ => (Direction::Backward, Scheme::Backward),
    }
}
/// `const K SIDE`: the error of a constant in units of u
fn constant(k: usize, s: &str) -> f64 {
    lines("const").iter().find(|w| w[1] == k.to_string() && w[2] == s).map(|w| num(w, 3)).unwrap()
}

/// f = 1: the error is the noise 4u of each value times the exact weights; with `noise` that instead of 4u; with `scale` other steps
#[test]
fn error_and_step_of_a_constant() {
    let one = |_| 1.0;
    for w in lines("const") {
        let k: usize = w[1].parse().unwrap();
        let (direction, scheme) = side(w[2]);
        let o = Options { direction, ..def() };
        let r = d(one, 0.0, k, &o);
        assert!(r.value == 0.0 && r.status == Status::NoiseLimit && r.scheme == scheme && near(r.error, num(&w, 3) * U, 1e-12) && near(r.step, num(&w, 4), 1e-15), "{w:?} {r:?}");
        let r = d(one, 0.0, k, &Options { noise: 1e-7, ..o });
        assert!(near(r.error, num(&w, 3) / 4.0 * 1e-7, 1e-12) && near(r.step, num(&w, 4), 1e-15), "{w:?} {r:?}");
        // the largest STEP 2^e below 0.1 is STEP/8
        let r = d(one, 0.0, k, &Options { scale: Some(0.1), ..o });
        assert!(near(r.error, num(&w, 3) * U * 8f64.powi(k as i32), 1e-12) && near(r.step, num(&w, 4) / 8.0, 1e-15), "{w:?} {r:?}");
        // the tolerances only decide the status
        assert_eq!(d(one, 0.0, k, &Options { atol: num(&w, 3) * U * 1.01, ..o }).status, Status::Converged);
        assert_eq!(d(one, 0.0, k, &Options { atol: num(&w, 3) * U * 0.99, ..o }).status, Status::NoiseLimit);
        // a bound at x does what a direction does
        let (lower, upper) = match w[2] { "1" => (0.0, f64::INFINITY), "-1" => (f64::NEG_INFINITY, 0.0), _ => continue };
        let b = d(one, 0.0, k, &Options { lower, upper, ..def() });
        assert!(b.scheme == scheme && near(b.error, num(&w, 3) * U, 1e-12), "{w:?} {b:?}");
    }
}

/// 1/(1 + x^2) at 1/2 with few steps: value and error estimate are those of the table in exact fractions
#[test]
fn error_estimate_by_differences() {
    for w in lines("trunc") {
        let k: usize = w[1].parse().unwrap();
        let (direction, scheme) = side(w[2]);
        let r = d(|x| 1.0 / (1.0 + x * x), 0.5, k, &Options { direction, max_levels: w[3].parse().unwrap(), ..def() });
        // (for k = 5 and 7 the noise adds 1 to 2 %)
        assert!(r.status == Status::MaxLevels && r.scheme == scheme && near(r.value, num(&w, 5), 1e-4) && r.error >= num(&w, 6) * (1.0 - 1e-6) && near(r.error, num(&w, 6), if k < 5 || w[2] != "0" { 1e-2 } else { 0.03 }) && near(r.step, num(&w, 7), 1e-12), "{w:?} {r:?}");
        // and with all the steps it wants the exact one
        let r = d(|x| 1.0 / (1.0 + x * x), 0.5, k, &Options { direction, ..def() });
        assert!(r.reliable() && (r.value - num(&w, 4)).abs() <= r.error && r.error <= [1e-10, 1e-7, 1e-5, 1e-3, 0.05, 2.0, 60.0][k - 1] * num(&w, 4).abs(), "{w:?} {r:?}");
    }
}

/// x^2: noise of the values, noise of the arguments, and what a rounding of x does to the slope
#[test]
fn error_of_a_square() {
    for w in lines("square") {
        let x = num(&w, 1);
        let r = d(|y| y * y, x, 1, &Options { rtol: 0.0, ..def() });
        assert!(near(r.value, 2.0 * x, 1e-15) && near(r.error, num(&w, 2) * U, 1e-6) && r.status == Status::NoiseLimit && near(r.step, STEP * x / 4.0, 1e-12), "{r:?} {w:?}");
        assert_eq!(d(|y| y * y, x, 1, &def()).status, Status::Converged);
    }
}

/// |x| and its like: half the difference of the slopes. A second derivative beyond the range of h^2: steps and tolerance in the units of x.
#[test]
fn corners_and_large_arguments() {
    for (a, b) in [(-1.0, 1.0), (-2.0, 4.0), (0.0, 1.0)] {
        let r = d(|x| if x < 0.0 { a * x } else { b * x }, 0.0, 1, &def());
        assert!(r.status == Status::NotSmooth && near(r.value, (a + b) / 2.0, 1e-15) | (a + b == 0.0 && r.value == 0.0) && near(r.error, (b - a) / 2.0, 1e-12), "{r:?}");
    }
    for x in [1e155f64, 1e200] {
        let e = 2f64.powf(x.log2().floor());
        let o = Options { rtol: 0.0, atol: 1e-305, ..def() };
        let r = d(|x| 1e-300 * x * x, x, 2, &o);
        assert!(r.status == Status::Converged && near(r.value, 2e-300, 1e-13) && r.error < 1e-311 && near(r.step, STEP / 2.0 * e, 1e-12) | near(r.step, STEP * e, 1e-12) | near(r.step, STEP / 4.0 * e, 1e-12), "{r:?} {}", r.step / e);
        assert_eq!(d(|x| 1e-300 * x * x, x, 2, &Options { atol: 1e-314, ..o }).status, Status::NoiseLimit);
    }
}

/// Next to a bound central and one-sided differences are both done. A peak of 4.5e-12 beside 1/(1 + x), seen by one of them and lost by the other: two results that contradict each other, and the error is their difference.
#[test]
fn two_answers_beside_a_bound() {
    let (a, w, c) = (4.515176920816123e-12, 0.00016184119888220687, 1.0001274508432019);
    let f = |y: f64| 1.0 / (1.0 + y) + a / (1.0 + ((y - c) / w) * ((y - c) / w));
    let o = Options { lower: 1.0 - 0.003327029621120217, ..def() };
    let [both, central, forward] = [Direction::Auto, Direction::Central, Direction::Forward].map(|direction| d(f, 1.0, 1, &Options { direction, ..o }));
    let gap = (central.value - forward.value).abs();
    assert!(central.reliable() && forward.reliable() && gap > central.error + forward.error, "{central:?} {forward:?}");
    assert!(both.status == Status::Inconsistent && near(both.error, gap, 1e-9), "{both:?} {gap}");
}

/// f(x, y) = 1/(1 + x^2 + 2 y^2 + x y) at (1/2, 1/4), where 1/f = 3/2: fractions by hand. With g = 1/f: f_i = -g_i/g^2, f_ij = 2 g_i g_j/g^3 - g_ij/g^2; g_x = 5/4, g_y = 3/2.
#[test]
fn matrices() {
    let f = |v: &[f64]| 1.0 / (1.0 + v[0] * v[0] + 2.0 * v[1] * v[1] + v[0] * v[1]);
    let x = [0.5, 0.25];
    let calls = Cell::new(0);
    let jac = |o: &Options, b: Option<&[(f64, f64)]>| {
        calls.set(0);
        let j = jacobian(&mut |v, w| { calls.set(calls.get() + 1); w.copy_from_slice(&[f(v), v[0] * v[1], v[0] / v[1]]); Ok::<(), ()>(()) }, &x, 3, b, o, &no).unwrap();
        assert!((j.rows, j.cols, j.nfev) == (3, 2, calls.get()));
        j
    };
    let hes = |o: &Options, b: Option<&[(f64, f64)]>| {
        calls.set(0);
        let h = hessian(&mut |v| { calls.set(calls.get() + 1); Ok::<f64, ()>(f(v)) }, &x, b, o, &no).unwrap();
        assert!((h.rows, h.cols, h.nfev) == (2, 2, calls.get()));
        h
    };
    let corner = [(0.5, 9.0), (-9.0, 0.25)];
    for (o, b, tight) in [(def(), None, 1e-9), (Options { scale: Some(0.1), ..def() }, None, 1e-9), (def(), Some(&corner[..]), 1e-6), (Options { noise: 1e-7, ..def() }, None, 1e-1)] {
        for (m, right) in [(jac(&o, b), vec![-5.0 / 9.0, -2.0 / 3.0, 0.25, 0.5, 4.0, -8.0]), (hes(&o, b), vec![1.0 / 27.0, 2.0 / 3.0, 2.0 / 3.0, -4.0 / 9.0])] {
            for (i, t) in right.iter().enumerate() {
                assert!((m.value[i] - t).abs() <= m.error[i] && m.error[i] <= tight && matches!(m.status[i], Status::Converged | Status::NoiseLimit), "{i}: {t} {m:?}");
            }
        }
    }
    // the tolerance is meant for the entries, not for the units inside
    let o = Options { rtol: 0.0, atol: 1e-10, ..def() };
    assert!(hes(&o, None).status == [Status::Converged; 4] && jac(&o, None).status == [Status::Converged; 6]);
    let o = Options { rtol: 0.0, atol: 1e-16, ..def() };
    assert!(hes(&o, None).status == [Status::NoiseLimit; 4] && jac(&o, None).status == [Status::NoiseLimit; 6]);
    // f = 1: on the diagonal a second derivative; off it psi/4 with the noise of two values of size 1 (8u each side, and 8u for f(x)); in a corner four values, 16u for f(x + h) and 16u for f(x) instead of 4u each, and psi/2
    let one = |b: Option<&[(f64, f64)]>| hessian(&mut |_| Ok::<f64, ()>(1.0), &[0.0, 0.0], b, &def(), &no).unwrap();
    let h = one(None);
    assert!(near(h.error[0], constant(2, "0") * U, 1e-12) && near(h.error[1], constant(2, "0") / 2.0 * U, 1e-12) && h.error[3] == h.error[0] && h.error[2] == h.error[1], "{h:?} {}", U);
    let h = one(Some(&[(0.0, 9.0), (0.0, 9.0)]));
    assert!(near(h.error[0], constant(2, "1") * U, 1e-12) && near(h.error[1], constant(2, "1") * 2.0 * U, 1e-12), "{h:?}");
    let j = jacobian(&mut |_, v| { v.fill(1.0); Ok::<(), ()>(()) }, &[0.0, 0.0], 2, None, &def(), &no).unwrap();
    assert!(j.error.iter().all(|e| near(*e, constant(1, "0") * U, 1e-12)) && j.value == [0.0; 4], "{j:?}");
}

#[test]
fn complex_numbers_and_steps() {
    let (a, b) = (Complex::new(3.0, 4.0), Complex::new(1.0, 2.0));
    assert_eq!((a + b, a - b, -a, a * b), (Complex::new(4.0, 6.0), Complex::new(2.0, 2.0), Complex::new(-3.0, -4.0), Complex::new(-5.0, 10.0)));
    // (both branches of the division)
    assert_eq!((a / Complex::new(1.0, -2.0), a / Complex::new(2.0, 1.0)), (Complex::new(-1.0, 2.0), Complex::new(2.0, 1.0)));
    assert_eq!((a.abs(), a.conj(), Complex::from(2.5), Complex::default()), (5.0, Complex::new(3.0, -4.0), Complex::new(2.5, 0.0), Complex::new(0.0, 0.0)));
    assert!(a.is_finite() && !Complex::new(f64::NAN, 0.0).is_finite() && !Complex::new(0.0, f64::INFINITY).is_finite());
    let cs = |f: &dyn Fn(Complex) -> Complex, x: f64, check: bool| {
        let mut n = 0;
        let r = complex_step(&mut |z| { n += 1; Ok::<Complex, ()>(f(z)) }, x, check, &no).unwrap();
        assert_eq!(r.nfev, n);
        r
    };
    // z^2 at 3/4, ulp(x) = u: f' changes by 6 ulp over 3 ulp of x, E1 = 4 6u + 8u 3/2 = 36u
    for check in [false, true] {
        let r = cs(&|z| z * z, 0.75, check);
        assert!(r.value == 1.5 && near(r.error, 36.0 * U, 1e-12) && !r.suspect && (r.nfev == 10) == !check, "{r:?}");
    }
    let one = Complex::from(1.0);
    let r = cs(&|z| one / (one + z * z), 0.5, false);
    assert!(near(r.value, -0.64, 1e-15) && r.error < 2e-15, "{r:?}");
    // f' = 1, but 1 + 1e-6 at the first of the 7 points near x = 1, 2^-28 (-3.137): 8 times the roughness
    let step = 2f64.powi(-28);
    let r = cs(&|z| Complex::new(z.re, if z.re < 1.0 - 2.4 * step { z.im * (1.0 + 1e-6) } else { z.im }), 1.0, false);
    assert!(r.value == 1.0 && near(r.error, 8e-6 * num(&lines("rough")[0], 1), 1e-8), "{r:?}");
    // conj(z)^2 has the slope 2 on the axis and -2 across it: the error covers the difference and the error of the real one
    let r = cs(&|z| z.conj() * z.conj(), 1.0, true);
    assert!(r.suspect && r.value == -2.0 && r.error > 4.0 && r.error < 4.0 + 1e-12, "{r:?}");
    assert!(!cs(&|z| z.conj() * z.conj(), 1.0, false).suspect, "nobody looked");
    // real values rounded to 2^-b: their slope is uncertain by more than 2^-16 of f' for b <= 20, and by less for 28
    for (b, open) in [(16, true), (17, true), (18, true), (19, true), (20, true), (28, false)] {
        let q = 2f64.powi(b);
        let r = cs(&|z| Complex::new((z.re * z.re * q).round() / q, 2.0 * z.re * z.im), 1.3, true);
        assert!(r.suspect == open && near(r.value, 2.6, 1e-15), "{b} {r:?}");
    }
}

/// value, bound, `amplification`, `apply`: exact fractions, rounded once
#[test]
fn weights() {
    let mut rows = include_str!("data/fixed.txt").lines().skip_while(|l| !l.starts_with("weights"));
    let mut grids = 0;
    while let Some(l) = rows.next().filter(|l| l.starts_with("weights")) {
        let w: Vec<&str> = l.split(' ').collect();
        let (z, n) = (num(&w, 2), w[3].parse::<usize>().unwrap());
        let all: Vec<f64> = (4..4 + 2 * n).map(|i| num(&w, i)).collect();
        let (x, f) = all.split_at(n);
        let r = if w[1] == "fd" { fd_weights(z, x, n - 1, &no) } else { hermite_weights(z, x, n - 1, &no) }.unwrap();
        assert!((r.len(), r.order(), r.is_empty()) == (n, n - 1, false));
        for k in 0..n {
            let v: Vec<f64> = rows.next().unwrap().split(' ').skip(2).map(|t| t.parse().unwrap()).collect();
            for j in 0..n {
                let (weight, bound) = (r.row(k)[j], r.bound(k)[j]);
                assert!(weight == v[j] || (v[j] == 0.0 && weight.abs() <= bound), "{l} {k} {j}: {weight} {}", v[j]);
                // (the bound is the distance to the exact weight, and what double-double numbers may be off by)
                assert!(bound >= v[n + j] * (1.0 - 1e-15) && bound <= v[n + j] * (1.0 + 1e-9) + 1e-27 * r.amplification(k), "{l} {k} {j}: {bound:e} {:e}", v[n + j]);
            }
            assert!(near(r.amplification(k), v[2 * n], 1e-15) && near(r.apply(k, f), v[2 * n + 1], 2.3e-16), "{l} {k}: {} {}, {:?}", r.amplification(k), r.apply(k, f), &v[2 * n..]);
        }
        grids += 1;
    }
    assert_eq!(grids, 6);
}

/// Every option and every field, against SciPy 1.18.1
#[test]
fn scipy_options() {
    let mut seen = [0; 5];
    for w in lines("scipy") {
        let f: fn(f64) -> f64 = match w[1] {
            "runge" => |x| 1.0 / (1.0 + 25.0 * x * x),
            "recip" => |x| 1.0 / x,
            "wave" => |x| (32.0 * std::f64::consts::PI * x).sin(),
            "peak" => |x| 1.0 / (1.0 + 1048576.0 * ((x - 0.125) * (x - 0.125))),
            _ => f64::sqrt,
        };
        let p = |i| num(&w, i);
        let o = ScipyOptions { atol: p(3), rtol: p(4), maxiter: p(5) as usize, order: p(6) as usize, initial_step: p(7), step_factor: p(8), step_direction: p(9) };
        let r = scipy_derivative(&mut |x, v| { v[0] = f(x); Ok::<(), ()>(()) }, p(2), 1, &o, &no).unwrap()[0];
        assert_eq!((r.status.code(), r.nit, r.nfev), (p(12) as i32, p(13) as usize, p(14) as usize), "{w:?} {r:?}");
        assert!((r.df.is_nan() && p(10).is_nan() && r.error.is_nan()) || (near(r.df, p(10), 1e-11) && (r.error - p(11)).abs() <= 1e-4 * p(11) + 1e-12 * p(10).abs()), "{w:?} {r:?}");
        seen[-r.status.code() as usize] += 1;
    }
    assert!(seen[..4].iter().all(|n| *n > 0), "{seen:?}");
    // the documented defaults
    let o = ScipyOptions::default();
    assert_eq!((o.atol, o.rtol, o.maxiter, o.order, o.initial_step, o.step_factor, o.step_direction), (2.2250738585072014e-308, 1.4901161193847656e-8, 10, 8, 0.5, 2.0, 0.0));
    let o = def();
    assert_eq!((o.scale, o.lower, o.upper, o.direction, o.rtol, o.atol, o.noise, o.max_levels), (None, f64::NEG_INFINITY, f64::INFINITY, Direction::Auto, 1.4901161193847656e-8, 0.0, 0.0, 64));
    assert_eq!(ScipyStatus::StepLost.code(), -5);
}

/// `cancel` is asked before every evaluation, whichever one it is: f isn't called again after it said stop. (Off the diagonal of a Hessian before each group of 2 or 3: SPEC.md)
#[test]
fn cancel_at_any_time() {
    let calls = Cell::new(0usize);
    let asked = Cell::new(0usize);
    type Run<'a> = &'a dyn Fn(&dyn Fn() -> bool) -> Result<(), Error<()>>;
    let f = |x: f64| { calls.set(calls.get() + 1); (x * x + 1.0).sqrt() };
    let none = |e: Error<std::convert::Infallible>| if e == Error::Cancelled { Error::Cancelled } else { Error::Empty };
    let x: Vec<f64> = (0..12).map(|i| i as f64).collect();
    let twice: Vec<f64> = (0..24).map(|i| (i % 2) as f64).collect();
    let runs: [(&str, bool, Run); 9] = [
        ("derivative", true, &|c| derivative(&mut |x| Ok(f(x)), 0.5, 3, &def(), c).map(|_| ())),
        ("one side", true, &|c| derivative(&mut |x| Ok(f(x)), 0.5, 2, &Options { lower: 0.5, ..def() }, c).map(|_| ())),
        ("jacobian", true, &|c| jacobian(&mut |x, v| { v[0] = f(x[0] + x[1]); Ok(()) }, &[0.5, 1.0], 1, None, &def(), c).map(|_| ())),
        ("hessian", true, &|c| hessian(&mut |x| Ok(f(x[0] + x[1])), &[0.5, 1.0], None, &def(), c).map(|_| ())),
        ("complex", true, &|c| complex_step(&mut |z| { calls.set(calls.get() + 1); Ok(z * z) }, 0.5, false, c).map(|_| ())),
        ("complex, check", true, &|c| complex_step(&mut |z| { calls.set(calls.get() + 1); Ok(z * z) }, 0.5, true, c).map(|_| ())),
        ("scipy", true, &|c| scipy_derivative(&mut |x, v| { v[0] = f(x); Ok(()) }, 0.5, 1, &ScipyOptions::default(), c).map(|_| ())),
        ("weights", false, &|c| fd_weights(0.5, &x, 3, c).map(|_| ()).map_err(none)),
        ("hermite", false, &|c| hermite_weights(0.5, &twice, 3, c).map(|_| ()).map_err(none)),
    ];
    for (name, evaluates, run) in runs {
        (calls.set(0), asked.set(0));
        assert_eq!(run(&|| { asked.set(asked.get() + 1); false }), Ok(()), "{name}");
        let (all, polls) = (calls.get(), asked.get());
        assert!((polls >= all || name == "hessian") && polls >= 5 && (all > 0) == evaluates, "{name}: {all} calls, {polls} polls");
        for stop in 1..=polls {
            (calls.set(0), asked.set(0));
            let at = Cell::new(0);
            let r = run(&|| { asked.set(asked.get() + 1); if asked.get() == stop { at.set(calls.get()) }; asked.get() >= stop });
            assert!(r == Err(Error::Cancelled) && calls.get() == at.get(), "{name} {stop}: {r:?}, {} calls after it", calls.get() - at.get());
        }
    }
}

/// No size is refused but one that no address space holds: each of these is begun (`cancel` stops it at once).
#[test]
fn sizes() {
    let stop = || true;
    let x: Vec<f64> = (0..100_000).map(|i| i as f64).collect();
    let begun = Some(Error::Cancelled);
    assert_eq!((fd_weights(0.0, &x, 1, &stop).err(), fd_weights(0.0, &x[..400], 300, &stop).err(), hermite_weights(0.0, &[1.0; 5000], 1, &stop).err()), (begun.clone(), begun.clone(), begun));
    let mut f = |_: &[f64], _: &mut [f64]| Ok::<(), ()>(());
    let mut jac = |m: usize, n: usize| jacobian(&mut f, &x[..m], n, None, &def(), &stop).err();
    assert_eq!((jac(100_000, 1), jac(1, 100_000), jac(5000, 5000), jac(2, usize::MAX / 2)), (Some(Error::Cancelled), Some(Error::Cancelled), Some(Error::Cancelled), Some(Error::Size)));
    assert_eq!(hessian(&mut |_| Ok::<f64, ()>(0.0), &x[..600], None, &def(), &stop).err(), Some(Error::Cancelled));
    let sci = |n: usize, order: usize, maxiter: usize| scipy_derivative(&mut |_, _| Ok::<(), ()>(()), 1.0, n, &ScipyOptions { order, maxiter, ..Default::default() }, &stop).err();
    assert_eq!((sci(5000, 100, 100_000), sci(1, 1 << 31, 10)), (Some(Error::Cancelled), Some(Error::Order)));
}

/// Beyond the sizes that earlier versions refused, against closed forms.
#[test]
fn large_ones() {
    let near = |w: f64, b: f64, t: f64| (w - t).abs() <= b + 4.0 * f64::EPSILON * t.abs();
    // 5001 nodes -2500..=2500: the weight of the first derivative at j is (-1)^(j+1) N!^2 / (j (N-j)! (N+j)!)
    let half = 2500;
    let x: Vec<f64> = (-half..=half).map(|i| i as f64).collect();
    let w = fd_weights(0.0, &x, 1, &no).unwrap();
    let mut t = -1.0;
    for j in 1..=50 {
        t *= -((half - j + 1) as f64) / ((half + j) as f64);
        for (at, t) in [(half + j, t / j as f64), (half - j, -t / j as f64)] {
            let (v, b) = (w.row(1)[at as usize], w.bound(1)[at as usize]);
            assert!((v - t).abs() <= b + 1e-14 * t.abs(), "{j}: {v} +- {b}, {t}");
        }
    }
    // order 200 from 201 nodes at distance 4: 4^-200 times the binomial coefficients
    let x: Vec<f64> = (0..=200).map(|i| 4.0 * i as f64).collect();
    let w = fd_weights(3.0, &x, 200, &no).unwrap();
    let unit = 2f64.powi(-400);
    for (at, c) in [(200, 1.0), (199, -200.0), (198, 19900.0), (0, 1.0)] {
        assert!(near(w.row(200)[at], w.bound(200)[at], c * unit), "{at}");
    }
    // f and 599 derivatives at 0, for f(1): 1/l!
    let w = hermite_weights(1.0, &[0.0; 600], 0, &no).unwrap();
    let mut t = 1.0;
    for l in 0..600 {
        t /= if l == 0 { 1.0 } else { l as f64 };
        assert!((w.row(0)[l] - t).abs() <= w.bound(0)[l] + 1e-13 * t + 1e-323, "{l}: {} {t}", w.row(0)[l]);
    }
    // (powers up to 4^repeats are formed: beyond the range of doubles there is no answer)
    assert_eq!(hermite_weights(1.0, &[0.0; 1200], 0, &no).err(), Some(Error::Range));
    // 5000 outputs, and 5000 variables
    let j = jacobian(&mut |x, v| { v.iter_mut().enumerate().for_each(|(i, v)| *v = (i as f64 / 5000.0 * x[0]).sin()); Ok::<(), ()>(()) }, &[1.25], 5000, None, &def(), &no).unwrap();
    for i in 1..5000 {
        let a = i as f64 / 5000.0;
        assert!(j.status[i] == Status::Converged && (j.value[i] - a * (a * 1.25).cos()).abs() <= j.error[i], "{i}");
    }
    let x: Vec<f64> = (0..5000).map(|i| i as f64 / 1000.0).collect();
    let j = jacobian(&mut |x, v| { v[0] = x.iter().map(|x| x * x).sum(); Ok::<(), ()>(()) }, &x, 1, None, &def(), &no).unwrap();
    assert!((0..5000).all(|i| (j.value[i] - 2.0 * x[i]).abs() <= j.error[i]));
}

/// Values kept for a function of many outputs are only a shortcut: each output comes out as it does alone.
#[test]
fn many_coarse_outputs() {
    let f = |i: usize, x: f64| { let y = (1.0 + i as f64 / 100.0) * x; y.sin() + (y as f32) as f64 / 1000.0 };
    let all = jacobian(&mut |x, v| { v.iter_mut().enumerate().for_each(|(i, v)| *v = f(i, x[0])); Ok::<(), ()>(()) }, &[0.7], 300, None, &def(), &no).unwrap();
    for i in 0..300 {
        let one = jacobian(&mut |x, v| { v[0] = f(i, x[0]); Ok::<(), ()>(()) }, &[0.7], 1, None, &def(), &no).unwrap();
        assert_eq!((all.value[i].to_bits(), all.error[i].to_bits(), all.status[i]), (one.value[0].to_bits(), one.error[0].to_bits(), one.status[0]), "{i}");
    }
}

#[test]
fn error_texts() {
    type E = Error<&'static str>;
    let all: [(E, &str); 12] = [
        (Error::Empty, "no points"), (Error::NotFinite, "an argument is NaN or infinite"), (Error::Duplicate(1, 4), "points 1 and 4 are equal"), (Error::TooFewPoints, "too few points for this derivative"),
        (Error::Order, "order outside the limits"), (Error::Size, "too large"), (Error::Range, "a result is outside the range of floating point"), (Error::Precision, "too many repeated nodes for the precision used"),
        (Error::Bounds, "x must lie within lower < upper"), (Error::Option("rtol"), "bad option: rtol"), (Error::Callback("mine"), "mine"), (Error::Cancelled, "cancelled"),
    ];
    for (e, text) in all {
        assert_eq!(e.to_string(), text);
    }
}
