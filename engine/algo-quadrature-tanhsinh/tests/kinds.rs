//! Many integrals and series of complex values and of logarithms, the room they need, and levels beyond 12.

use quad_tanhsinh::*;

const INF: f64 = f64::INFINITY;
fn no() -> bool {
    false
}

#[test]
fn many_complex_values_are_those_of_one() {
    let (a, b) = ([0.0, -1.0, 3.0, 2.0, 0.0], [1.0, 2.5, 0.0, 2.0, INF]);
    let f = |x: f64, i: usize| Complex { re: (-x).exp() * (x * i as f64).cos(), im: (-x).exp() * (x * i as f64).sin() };
    let o = Options::default();
    let mut calls = 0;
    let r = tanhsinh_many_complex(&mut |x, i, y| { calls += 1; for k in 0..x.len() { y[k] = f(x[k], i[k]); } Ok(()) }, &a, &b, &o, &mut no).unwrap();
    let mut evaluations = 0;
    for i in 0..a.len() {
        assert_eq!(r[i], tanhsinh_complex(|x| f(x, i), a[i], b[i], &o, &mut no).unwrap());
        assert!(r[i].status.success());
        evaluations += r[i].evaluations;
    }
    assert!(calls < 30 && evaluations > 1000, "{calls} {evaluations}");
    // the integral of e^(-x + 4 i x) is 1/(1 - 4 i)
    assert!((r[4].value.re - 1.0 / 17.0).abs() < 1e-14 && (r[4].value.im - 4.0 / 17.0).abs() < 1e-14);
}

#[test]
fn many_logarithms() {
    let pi = std::f64::consts::PI;
    let (a, b) = ([0.0, 1.0, 0.0, 0.0, 1.0], [1.0, 0.0, 1.0, 1.0, 1.0]);
    let o = Options { atol: -INF, rtol: -25.0, ..Options::default() };
    // e^(1000 - x), twice from the other end, negative, and with the phase x
    let r = tanhsinh_many_log(&mut |x, i, y| { for k in 0..x.len() { y[k] = Polar { ln_abs: 1000.0 - x[k], arg: [0.0, 0.0, -3.0 * pi, x[k], 0.0][i[k]] }; } Ok(()) }, &a, &b, &o, &mut no).unwrap();
    let one = tanhsinh_log(|x| Log { ln_abs: 1000.0 - x, sign: 1.0 }, 0.0, 1.0, &o, &mut no).unwrap();
    let args = [0.0, pi, pi];
    for i in 0..3 {
        assert_eq!((r[i].value.ln_abs, r[i].value.arg, r[i].error, r[i].status, r[i].evaluations), (one.value.ln_abs, args[i], one.error, one.status, one.evaluations));
    }
    // (1 - e^(i - 1))/(1 - i)
    let (re, im) = (1.0 - (-1.0f64).exp() * 1f64.cos(), -(-1.0f64).exp() * 1f64.sin());
    let (ln, arg) = ((f64::hypot(re, im) / 2f64.sqrt()).ln() + 1000.0, im.atan2(re) + pi / 4.0);
    assert!((r[3].value.ln_abs - ln).abs() < 1e-12 && (r[3].value.arg - arg).abs() < 1e-14 && r[3].status.success(), "{:?} {ln} {arg}", r[3]);
    assert_eq!((r[4].value, r[4].error, r[4].level), (Polar { ln_abs: -INF, arg: 0.0 }, -INF, 0));

    let s = SumOptions { atol: -INF, rtol: -25.0, ..SumOptions::default() };
    let (a, b) = ([1.0, 1.0, 5.0], [INF, 20.0, 1.0]);
    let l = |x: f64| Log { ln_abs: 900.0 - 2.0 * x.ln(), sign: 1.0 };
    let r = nsum_many_log(&mut |x, _, y| { for k in 0..x.len() { y[k] = l(x[k]); } Ok(()) }, &a, &b, &[1.0; 3], Signs::Plain, &s, &mut no).unwrap();
    for i in 0..3 {
        assert_eq!(r[i], nsum_log(l, a[i], b[i], 1.0, Signs::Plain, &s, &mut no).unwrap());
    }
    assert!((r[0].value.ln_abs - 900.0 - (pi * pi / 6.0).ln()).abs() < 1e-12);
    let short = tanhsinh_many_log(&mut |_, _, _| Ok(()), &a, &[1.0], &o, &mut no).unwrap_err();
    assert_eq!(short, Error::Length);
    assert_eq!(tanhsinh_many_complex(&mut |_, _, _| Ok(()), &a, &[1.0], &Options::default(), &mut no).unwrap_err(), Error::Length);
    assert_eq!(nsum_many_log(&mut |_, _, _| Ok(()), &a, &b, &[1.0], Signs::Plain, &s, &mut no).unwrap_err(), Error::Length);
}

/// `room(level)` bytes are enough for any integral up to that level, after others with other maps, and not much more than some need.
#[test]
fn room_is_enough() {
    // (kinks and an oscillation: they never converge; the tables of all maps come together)
    let f = |x: f64| Complex { re: (x - 0.3).abs().sqrt() / (1.0 + x * x), im: (1e5 * x).sin() / (1.0 + x * x) };
    let (a, b) = ([0.31, 0.0, -INF, 0.1, 0.0, -1.0], [1.0, INF, INF, INF, 1.0, 1.0]);
    let go = |level: u32, max_bytes: usize, split: Vec<f64>| {
        let o = Options { max_level: level, min_level: 3, max_bytes, split, ..Options::default() };
        tanhsinh_many_complex(&mut |x, _, y| { for k in 0..x.len() { y[k] = f(x[k]); } Ok(()) }, &a, &b, &o, &mut no)
    };
    for level in 3..=13 {
        for split in [vec![], vec![0.0], vec![-0.5, 0.0, 0.5]] {
            let r = go(level, room(level), split).unwrap_or_else(|e| panic!("{level}: {e}"));
            assert!(r.iter().all(|r| !r.status.success()) && r[0].level == level, "{level}: {r:?}");
        }
    }
    assert!((4..=13).all(|level| go(level, room(level) / 12, vec![]).is_err()));
}

/// Levels beyond 12 are there, and go on improving what a kink inside spoils.
#[test]
fn more_levels() {
    let want = (0.3f64.powf(1.5) + 0.7f64.powf(1.5)) / 1.5;
    let error = |max_level: u32| {
        let r = tanhsinh(|x| (x - 0.3).abs().sqrt(), 0.0, 1.0, &Options { max_level, max_bytes: room(max_level), ..Options::default() }, &mut no).unwrap();
        assert!(r.level == max_level && r.evaluations > 6 << max_level, "{r:?}");
        ((r.value - want).abs(), r.error)
    };
    let (coarse, fine) = (error(10), error(16));
    assert!(fine.0 < coarse.0 / 50.0 && fine.0 < fine.1, "{coarse:?} {fine:?}");
}
