//! Limits, options, NaN, cancelling, stopping, memory, many at once, and junk.
use quad_tanhsinh::*;
use Signs::{Alternating, Plain};

const INF: f64 = f64::INFINITY;
const NAN: f64 = f64::NAN;
fn no() -> bool {
    false
}
fn int(f: impl FnMut(f64) -> f64, a: f64, b: f64) -> Outcome<f64> {
    tanhsinh(f, a, b, &Options::default(), &mut no).unwrap()
}
fn ser(f: impl FnMut(f64) -> f64, a: f64, b: f64, step: f64) -> Outcome<f64> {
    nsum(f, a, b, step, Plain, &SumOptions::default(), &mut no).unwrap()
}

#[test]
fn limits_of_integrals() {
    for x in [0.0, 1.0, INF, -INF] {
        let r = int(|_| NAN, x, x);
        assert!(r.value == 0.0 && r.error == 0.0 && r.status.success() && r.evaluations == 0, "{x}: {r:?}");
    }
    for (a, b) in [(NAN, 1.0), (0.0, NAN), (NAN, NAN)] {
        let r = int(|_| 1.0, a, b);
        assert!(r.value.is_nan() && r.error.is_nan() && r.status == Status::Invalid && r.status.scipy() == -1, "{r:?}");
    }
    for (a, b) in [(1.0, 1.0f64.next_up()), (0.0, 5e-324)] {
        let r = int(|_| 1.0, a, b);
        assert!(r.status == Status::Spacing && r.value.is_nan(), "{a} {b}: {r:?}");
    }
    let r = int(|_| 1.0, 1.0, 1.0 + 8.0 * f64::EPSILON);
    assert!((r.value / (8.0 * f64::EPSILON) - 1.0).abs() < 1e-12, "{r:?}");
}

#[test]
fn values_that_are_not_finite() {
    for bad in [NAN, INF, -INF] {
        let r = int(|x| if (x - 0.5).abs() < 0.1 { bad } else { 1.0 }, 0.0, 1.0);
        assert!(matches!(r.status, Status::NotFinite(x) if (x - 0.5).abs() < 0.1) && r.value.is_nan() && r.error.is_nan() && r.status.scipy() == -3 && r.evaluations > 0, "{r:?}");
        let r = int(|x| if x > 1e3 && x < 1e30 { bad } else { 1.0 / (1.0 + x * x) }, -INF, INF);
        assert!(matches!(r.status, Status::NotFinite(_)), "{r:?}");
    }
    // everywhere
    assert!(matches!(int(|_| NAN, 0.0, 1.0).status, Status::NotFinite(_)));
    assert!(matches!(ser(|_| NAN, 0.0, INF, 1.0).status, Status::NotFinite(_)));
    // a sum that overflows
    let r = ser(|_| 1e308, 0.0, 9.0, 1.0);
    assert!(matches!(r.status, Status::NotFinite(_)) && r.value.is_nan(), "{r:?}");
}

#[test]
fn zeros() {
    let r = int(|_| 0.0, 0.0, 1.0);
    assert!(r.value == 0.0 && r.status == Status::AllZero && !r.status.success() && r.status.scipy() == -2, "{r:?}");
    // a peak that no point sees
    assert_eq!(int(|x| (-(x - 1e4).powi(2)).exp(), 0.0, INF).status, Status::AllZero);
    let r = ser(|_| 0.0, 0.0, INF, 1.0);
    assert!(r.value == 0.0 && r.status == Status::AllZero, "{r:?}");
    let r = ser(|_| 0.0, 0.0, 5.0, 1.0);
    assert!(r.value == 0.0 && r.status.success(), "{r:?}");
    // 0 on one side only
    let r = int(|x| if x > 0.0 { (-x).exp() } else { 0.0 }, -INF, INF);
    assert!(r.status.success() && (r.value - 1.0).abs() < 1e-15, "{r:?}");
}

#[test]
fn limits_of_series() {
    for (a, b, step) in [(NAN, 1.0, 1.0), (1.0, NAN, 1.0), (1.0, INF, 0.0), (1.0, INF, -1.0), (1.0, INF, INF), (1.0, INF, NAN), (INF, INF, 1.0), (-INF, -INF, 1.0)] {
        let r = ser(|x| 1.0 / (x * x), a, b, step);
        assert!(r.status == Status::Invalid && r.value.is_nan() && r.evaluations == 0, "{a} {b} {step}: {r:?}");
    }
    for (a, b, step) in [(1e17, INF, 1.0), (-INF, -1e17, 1.0), (0.0, 1e17, 1.0), (1.0, 2.0, 1e-17), (0.0, INF, 1e305), (-1.7e308, 1.7e308, 1e-300)] {
        let r = ser(|x| 1.0 / (x * x), a, b, step);
        assert!(r.status == Status::Spacing && r.value.is_nan() && r.evaluations == 0, "{a} {b} {step}: {r:?}");
    }
    assert_eq!(ser(|x| x, 1e17, 1e17, 1.0).value, 1e17);
    assert_eq!(ser(|x| x, 5.0, 1.0, 1.0), Outcome { value: 0.0, error: 0.0, status: Status::Converged, evaluations: 0, level: 0 });
    assert_eq!(ser(|x| x, INF, 1.0, 1.0).value, 0.0);
    // steps from the least to nearly the largest
    for step in [5e-324, 1e-300, 1e-9, 1e9, 1e300] {
        let r = ser(|x| (1.0 + x / step).powi(-2), 0.0, INF, step);
        assert!((r.value - 1.6449340668482264).abs() <= 10.0 * r.error && (r.status.success() || step < 1e-299 || step > 1e299), "{step}: {r:?}");
    }
}

#[test]
fn bad_options() {
    let f = |x: f64| x;
    let e = |o: Options| tanhsinh(f, 0.0, 1.0, &o, &mut no).unwrap_err();
    let d = Options::default;
    for x in [NAN, -1.0, INF] {
        assert_eq!(e(Options { atol: x, ..d() }), Error::Option("atol"));
        assert_eq!(e(Options { rtol: x, ..d() }), Error::Option("rtol"));
        let s = |o: SumOptions| nsum(f, 0.0, 1.0, 1.0, Plain, &o, &mut no).unwrap_err();
        assert_eq!(s(SumOptions { atol: x, ..Default::default() }), Error::Option("atol"));
        assert_eq!(s(SumOptions { rtol: x, ..Default::default() }), Error::Option("rtol"));
    }
    assert_eq!(e(Options { max_level: quad_tanhsinh::MAX_LEVEL + 1, ..d() }), Error::Option("max_level"));
    assert_eq!(e(Options { max_level: 2, ..d() }), Error::Option("max_level"));
    assert_eq!(e(Options { min_level: 2, ..d() }), Error::Option("min_level"));
    assert_eq!(e(Options { min_level: 11, ..d() }), Error::Option("min_level"));
    assert_eq!(e(Options { split: vec![NAN], ..d() }), Error::Option("split"));
    // (no limit on the number of split points)
    assert!(tanhsinh(f, 0.0, 1.0, &Options { split: vec![0.5; 5000], ..d() }, &mut no).unwrap().status.success());
    for n in [0, 127, (1 << 51) + 1] {
        assert_eq!(nsum(f, 0.0, 1.0, 1.0, Plain, &SumOptions { max_terms: n, ..Default::default() }, &mut no).unwrap_err(), Error::Option("max_terms"));
    }
    let l = |_: f64| Log { ln_abs: 0.0, sign: 1.0 };
    for (atol, rtol, name) in [(NAN, 0.0, "atol"), (INF, 0.0, "atol"), (0.0, NAN, "rtol"), (0.0, INF, "rtol"), (0.0, 1e3, "rtol")] {
        assert_eq!(tanhsinh_log(l, 0.0, 1.0, &Options { atol, rtol, ..d() }, &mut no).unwrap_err(), Error::Option(name));
        assert_eq!(nsum_log(l, 0.0, 1.0, 1.0, Plain, &SumOptions { atol, rtol, ..Default::default() }, &mut no).unwrap_err(), Error::Option(name));
    }
    assert!(!format!("{} {} {} {} {}", Error::Length, Error::Stopped, Error::Cancelled, Error::Memory, Error::Option("x")).is_empty());
}

#[test]
fn cancel_stop_memory() {
    for n in [0, 1, 3, 10] {
        let mut k = 0;
        let mut c = || { k += 1; k > n };
        assert_eq!(tanhsinh(|x| (x - 0.3).abs(), 0.0, 1.0, &Options::default(), &mut c), Err(Error::Cancelled));
        let mut k = 0;
        let mut c = || { k += 1; k > n };
        assert_eq!(nsum(|x| 1.0 / x, 1.0, INF, 1.0, Plain, &SumOptions::default(), &mut c), Err(Error::Cancelled));
    }
    // a direct sum asks between its blocks
    let mut k = 0;
    let mut c = || { k += 1; k > 5 };
    let mut seen = 0;
    assert_eq!(nsum_blocks(&mut |x, y| { seen += x.len(); y.fill(1.0); Ok(()) }, 0.0, 1e6, 1.0, Plain, &SumOptions::default(), &mut c), Err(Error::Cancelled));
    assert_eq!(seen, 5 << 16);
    // and between the points, if f is asked one by one
    let one = |k: &mut usize| { *k += 1; *k > 1000 };
    let (mut k, mut seen) = (0, 0);
    let l = |x: f64| Log { ln_abs: -x, sign: 1.0 };
    let logs = Options { atol: -INF, rtol: -20.0, ..Default::default() };
    assert_eq!(tanhsinh(|x| { seen += 1; (x - 0.3).abs() }, 0.0, 1.0, &Options::default(), &mut || one(&mut k)), Err(Error::Cancelled));
    assert!(seen > 900 && seen < 1000, "{seen}");
    k = 0;
    assert_eq!(tanhsinh_ends(|p| (p.x - 0.3).abs(), 0.0, 1.0, &Options::default(), &mut || one(&mut k)), Err(Error::Cancelled));
    k = 0;
    assert_eq!(tanhsinh_complex(|x| Complex { re: (x - 0.3).abs(), im: 0.0 }, 0.0, 1.0, &Options::default(), &mut || one(&mut k)), Err(Error::Cancelled));
    k = 700;
    assert_eq!(tanhsinh_log(l, 0.0, INF, &logs, &mut || one(&mut k)), Err(Error::Cancelled));
    (k, seen) = (0, 0);
    assert_eq!(nsum(|_| { seen += 1; 1.0 }, 0.0, 1e6, 1.0, Plain, &SumOptions::default(), &mut || one(&mut k)), Err(Error::Cancelled));
    assert_eq!(seen, 999);
    k = 0;
    assert_eq!(nsum_log(l, 0.0, INF, 1.0, Plain, &SumOptions { atol: -INF, rtol: -20.0, ..Default::default() }, &mut || one(&mut k)), Err(Error::Cancelled));
    let mut calls = 0;
    let mut stop = |_: &[f64], y: &mut [f64]| { calls += 1; y.fill(1.0); if calls > 2 { Err(Stop) } else { Ok(()) } };
    assert_eq!(tanhsinh_blocks(&mut stop, 0.0, INF, &Options { rtol: 0.0, ..Default::default() }, &mut no), Err(Error::Stopped));
    assert_eq!(calls, 3);
    let mut stop = |_: &[f64], _: &mut [f64]| Err(Stop);
    assert_eq!(tanhsinh_blocks(&mut stop, 0.0, 1.0, &Options::default(), &mut no), Err(Error::Stopped));
    assert_eq!(nsum_blocks(&mut stop, 0.0, INF, 1.0, Plain, &SumOptions::default(), &mut no), Err(Error::Stopped));
    assert_eq!(tanhsinh(|x| x, 0.0, 1.0, &Options { max_bytes: 1000, ..Default::default() }, &mut no), Err(Error::Memory));
    assert_eq!(nsum(|x| 1.0 / (x * x), 1.0, INF, 1.0, Plain, &SumOptions { max_bytes: 1000, ..Default::default() }, &mut no), Err(Error::Memory));
}

#[test]
fn evaluations_are_counted() {
    for (a, b) in [(0.0, 1.0), (-1.0, 2.0), (-INF, INF)] {
        let mut n = 0u64;
        let r = int(|x| { n += 1; (-x * x).exp() }, a, b);
        assert_eq!(r.evaluations, n);
    }
    // (also with the second round for pieces that cancel, and after a value that is not finite)
    let mut n = 0u64;
    let r = tanhsinh(|x| { n += 1; x + 5e-7 + (40.0 * x).sin() }, -1.0, 1.0, &Options { rtol: 1e-3, min_level: 3, ..Default::default() }, &mut no).unwrap();
    assert_eq!(r.evaluations, n);
    let mut n = 0u64;
    let r = int(|x| { n += 1; if x > 0.0 { NAN } else { 1.0 } }, -1.0, 1.0);
    assert_eq!(r.evaluations, n);
    for (b, signs) in [(INF, Plain), (INF, Alternating), (1e9, Plain), (1e3, Plain)] {
        let mut n = 0u64;
        let r = nsum(|x| { n += 1; 1.0 / (x * x) }, 1.0, b, 1.0, signs, &SumOptions::default(), &mut no).unwrap();
        assert_eq!(r.evaluations, n);
    }
    let mut n = 0u64;
    let r = nsum_log(|x| { n += 1; Log { ln_abs: 700.0 * x.min(5.0) - x, sign: 1.0 } }, 0.0, INF, 1.0, Plain, &SumOptions { atol: -INF, rtol: -20.0, ..Default::default() }, &mut no).unwrap();
    assert_eq!(r.evaluations, n);
}

#[test]
fn kept_tables_change_nothing() {
    let f = |x: f64| (-x).exp() / x.sqrt();
    let small = Options { max_bytes: 31 << 20, ..Default::default() };
    let first = tanhsinh(f, 0.0, INF, &small, &mut no).unwrap();
    for _ in 0..3 {
        assert_eq!(int(f, 0.0, INF), first);
    }
    // an integral inside an integral: 1/(x+y) over the unit square = 2 ln 2
    let r = int(|y| int(|x| 1.0 / (x + y), 0.0, 1.0).value, 0.0, 1.0);
    assert!(r.status.success() && (r.value - 4f64.ln()).abs() < 1e-14, "{r:?}");
}

#[test]
fn many_at_once() {
    // the same bits as one by one, whatever the mixture; done ones are not asked for any more
    let n = 300;
    let p = |i: usize| -0.9 + i as f64 * 0.02;
    let g = |x: f64, i: usize| if i % 7 == 3 { (x - 0.3).abs() } else if i == 11 { NAN } else { x.abs().powf(p(i)) };
    let a: Vec<f64> = (0..n).map(|i| if i == 13 { NAN } else { -((i % 3) as f64) }).collect();
    let b: Vec<f64> = (0..n).map(|i| 1.0 + i as f64).collect();
    let o = Options { max_level: 6, ..Default::default() };
    let one = |i: usize| tanhsinh(|x| g(x, i), a[i], b[i], &o, &mut no).unwrap();
    let same = |x: &Outcome<f64>, y: &Outcome<f64>| x.value.to_bits() == y.value.to_bits() && x.evaluations == y.evaluations && x.error.to_bits() == y.error.to_bits();
    let mut asked = vec![0u64; n];
    let mut calls = 0;
    let r = tanhsinh_many(&mut |x, i, y| { calls += 1; for k in 0..x.len() { asked[i[k]] += 1; y[k] = g(x[k], i[k]); } Ok(()) }, &a, &b, &o, &mut no).unwrap();
    assert_eq!(r.len(), n);
    for i in 0..n {
        assert!(same(&r[i], &one(i)), "{i}: {:?} {:?}", r[i], one(i));
        assert_eq!(asked[i], r[i].evaluations, "{i}");
    }
    assert!(calls < 110, "{calls}");
    // too little memory for all together: smaller calls and more of them, and nothing is asked twice
    let o = Options { max_bytes: 400_000, max_level: 6, ..Default::default() };
    let (mut more, mut most) = (0u64, 0);
    calls = 0;
    let s = tanhsinh_many(&mut |x, i, y| { calls += 1; more += x.len() as u64; most = most.max(x.len()); for k in 0..x.len() { y[k] = g(x[k], i[k]); } Ok(()) }, &a, &b, &o, &mut no).unwrap();
    assert!(s.iter().zip(&r).all(|(x, y)| same(x, y)));
    assert!(more == asked.iter().sum::<u64>() && most <= 400_000 / 32 && calls > 300, "{more} {most} {calls}");
    let o = Options { max_bytes: 3_000, ..o };
    assert_eq!(tanhsinh_many(&mut |_, _, y| { y.fill(1.0); Ok(()) }, &a, &b, &o, &mut no), Err(Error::Memory));

    let c = |i: usize| 1.0 + i as f64;
    let h = |x: f64, i: usize| if i == 6 { 1.0 / (x + 1.0) } else { (x + c(i)).powi(-2) };
    let (a, b, step) = (vec![0.0; 40], (0..40).map(|i| if i % 4 == 1 { 1e9 } else { INF }).collect::<Vec<f64>>(), vec![1.0; 40]);
    let o = SumOptions { max_terms: 5000, ..Default::default() };
    let r = nsum_many(&mut |x, i, y| { for k in 0..x.len() { y[k] = h(x[k], i[k]); } Ok(()) }, &a, &b, &step, Plain, &o, &mut no).unwrap();
    for i in 0..40 {
        assert!(same(&r[i], &nsum(|x| h(x, i), a[i], b[i], 1.0, Plain, &o, &mut no).unwrap()), "{i}");
    }
    assert_eq!(r[6].status, Status::Ends);
    assert_eq!(tanhsinh_many(&mut |_, _, _| Ok(()), &[1.0], &[], &Options::default(), &mut no), Err(Error::Length));
    assert_eq!(nsum_many(&mut |_, _, _| Ok(()), &[1.0], &[1.0], &[], Plain, &o, &mut no), Err(Error::Length));
    assert_eq!(tanhsinh_many(&mut |_, _, _| Err(Stop), &[1.0], &[2.0], &Options::default(), &mut no), Err(Error::Stopped));
    assert_eq!(tanhsinh_many(&mut |_, _, _| Ok(()), &[], &[], &Options::default(), &mut no), Ok(vec![]));
}

/// Functions that return anything, at any limits: an answer or an error, no panic, and never a success with a NaN.
#[test]
fn junk() {
    let mut s = 7u64;
    let mut next = move || { s = s.wrapping_mul(0x9e3779b97f4a7c15).wrapping_add(1); (s >> 11) as f64 / 9007199254740992.0 };
    let odd = [0.0, -0.0, 1.0, -1.0, 5e-324, -5e-324, 1e-300, 1e300, -1e300, 1.7e308, -1.7e308, INF, -INF, NAN, 0.1, 1e17, 1e-17, 12345.678];
    for round in 0..4000 {
        let pick = |x: f64| odd[(x * odd.len() as f64) as usize];
        let (a, b, step, kind) = (pick(next()), pick(next()), pick(next()), (next() * 7.0) as usize);
        let mut f = |x: f64| match kind {
            0 => next(),
            1 => (next() * 1400.0 - 700.0).exp(),
            2 => if next() < 1e-3 { NAN } else { 1.0 },
            3 => x,
            4 => 1.0 / x,
            5 => (-x * x).exp() * 1e300,
            _ => pick(next()),
        };
        let o = Options { max_level: 5, ..Default::default() };
        let r = tanhsinh(&mut f, a, b, &o, &mut no).unwrap();
        assert!(!r.status.success() || r.value.is_finite() && r.error >= 0.0, "{round}: {a} {b}: {r:?}");
        assert!(!(r.error < 0.0));
        let o = SumOptions { max_terms: 1024, ..Default::default() };
        let signs = if round % 2 == 0 { Plain } else { Alternating };
        let r = nsum(&mut f, a, b, step, signs, &o, &mut no).unwrap();
        assert!(!r.status.success() || r.value.is_finite() && r.error >= 0.0, "{round}: {a} {b} {step}: {r:?}");
        let mut g = |x| Log { ln_abs: f(x), sign: 1.0 };
        let r = tanhsinh_log(&mut g, a, b, &Options { atol: -50.0, rtol: -20.0, max_level: 4, min_level: 3, ..Default::default() }, &mut no).unwrap();
        assert!(!r.status.success() || !r.value.ln_abs.is_nan(), "{round}: {a} {b}: {r:?}");
        let r = nsum_log(&mut g, a, b, step, signs, &SumOptions { atol: -50.0, rtol: -20.0, ..o }, &mut no);
        assert!(r.as_ref().is_ok_and(|r| !r.status.success() || !r.value.ln_abs.is_nan()), "{round}: {r:?}");
        // the same scale by scale, with halves that cancel
        let mut g = |x: f64| Log { ln_abs: f(x) + 2000.0, sign: x.signum() };
        let r = tanhsinh_log(&mut g, a, b, &Options { atol: -INF, rtol: -20.0, max_level: 4, min_level: 3, ..Default::default() }, &mut no);
        assert!(r.is_ok(), "{round}: {r:?}");
    }
}

/// All pairs of odd limits at once: the same as one by one.
#[test]
fn many_junk() {
    let odd = [0.0, -0.0, 1.0, -1.0, 5e-324, 1e300, -1e300, 1.7e308, INF, -INF, NAN, 0.1, 1e17, 12345.678];
    let (a, b): (Vec<f64>, Vec<f64>) = odd.iter().flat_map(|a| odd.iter().map(move |b| (*a, *b))).unzip();
    let step: Vec<f64> = (0..a.len()).map(|i| odd[i % 5 + i % 7]).collect();
    let g = |x: f64, i: usize| match i % 3 { 0 => 1.0 / (1.0 + x * x), 1 => 1.0 / x, _ => x };
    let mut f = |x: &[f64], i: &[usize], y: &mut [f64]| { for k in 0..x.len() { y[k] = g(x[k], i[k]); } Ok(()) };
    let (o, s) = (Options { max_level: 6, ..Default::default() }, SumOptions { max_terms: 1000, ..Default::default() });
    let same = |x: &Outcome<f64>, y: &Outcome<f64>| x.value.to_bits() == y.value.to_bits() && x.evaluations == y.evaluations && format!("{:?}", x.status) == format!("{:?}", y.status);
    let r = tanhsinh_many(&mut f, &a, &b, &o, &mut no).unwrap();
    let t = nsum_many(&mut f, &a, &b, &step, Alternating, &s, &mut no).unwrap();
    for i in 0..a.len() {
        assert!(same(&r[i], &tanhsinh(|x| g(x, i), a[i], b[i], &o, &mut no).unwrap()), "{i}");
        assert!(same(&t[i], &nsum(|x| g(x, i), a[i], b[i], step[i], Alternating, &s, &mut no).unwrap()), "{i}");
    }
}

/// Long sums, many of them: `max_bytes` holds before anything is stored, nothing is asked twice, and no sum is lost that can be done alone.
#[test]
fn many_long_sums() {
    for (max_bytes, count) in [(1000, 300), (1 << 20, 8), (64 << 20, 300)] {
        // (the cancel check is asked once for every block that a sum wants)
        let blocks = std::cell::Cell::new(0);
        let (mut first, mut most, mut total) = (0, 0, 0u64);
        let mut f = |x: &[f64], i: &[usize], y: &mut [f64]| {
            if total == 0 { first = blocks.get(); }
            total += x.len() as u64;
            most = most.max(x.len());
            for k in 0..x.len() { y[k] = if i[k] % 256 == 3 || i[k] == 299 { x[k] } else { 1.0 }; }
            Ok(())
        };
        let b: Vec<f64> = (0..count).map(|i| if i % 2 == 0 { 100.0 } else { 70_000.0 }).collect();
        let r = nsum_many(&mut f, &vec![1.0; count], &b, &vec![1.0; count], Plain, &SumOptions { max_bytes, ..Default::default() }, &mut || { blocks.set(blocks.get() + 1); false }).unwrap();
        for (i, r) in r.iter().enumerate() {
            assert!(r.status.success() && r.value == if i % 256 == 3 || i == 299 { 2_450_035_000.0 } else { b[i] } && r.evaluations as f64 == b[i], "{i}: {r:?}");
        }
        assert!(most == 65536 && total as f64 == b.iter().sum::<f64>() && first <= 2, "{max_bytes}: {most} {total} {first}");
    }
    // with room, short ones share their calls
    let mut calls = 0;
    nsum_many(&mut |_, _, y| { calls += 1; y.fill(1.0); Ok(()) }, &[1.0; 300], &[100.0; 300], &[1.0; 300], Plain, &SumOptions::default(), &mut no).unwrap();
    assert_eq!(calls, 2);
    // many pieces: after 64 calls each goes on alone
    let (mut both, mut one) = (0, 0);
    let split = (1..100).map(|i| i as f64 / 100.0).collect();
    let r = tanhsinh_many(&mut |x, i, y| { if i[0] == i[i.len() - 1] { one += 1 } else { both += 1 }; y.copy_from_slice(x); Ok(()) }, &[0.0; 2], &[1.0; 2], &Options { split, min_level: 3, ..Default::default() }, &mut no).unwrap();
    assert!(both == 64 && one > 100 && r[0] == r[1] && (r[0].value - 0.5).abs() < 1e-15, "{both} {one} {r:?}");
}

/// Integrals over all kinds of intervals within a budget that each of them keeps alone: also together, in the same bits.
#[test]
fn many_with_little_memory() {
    let (a, b) = ([1.0, 1.0, -INF, 0.0], [2.0, INF, INF, 3.0]);
    let mut fit = 0;
    for max_bytes in (30_000..80_000).step_by(5000) {
        let o = Options { split: vec![], max_bytes, ..Default::default() };
        let alone: Vec<_> = (0..4).map(|i| tanhsinh(|x| (-x * x).exp(), a[i], b[i], &o, &mut no)).collect();
        let r = tanhsinh_many(&mut |x, _, y| { for k in 0..x.len() { y[k] = (-x[k] * x[k]).exp(); } Ok(()) }, &a, &b, &o, &mut no);
        assert_eq!(r, alone.into_iter().collect(), "{max_bytes}");
        fit += usize::from(r.is_ok());
    }
    assert!((8..=9).contains(&fit), "{fit}");
    // up to the finest level, with tables kept or not
    for max_bytes in [31 << 20, 1 << 30] {
        let o = Options { max_level: 12, max_bytes, ..Default::default() };
        let r = tanhsinh_many(&mut |x, _, y| { for k in 0..x.len() { y[k] = (x[k] - 1.7).abs(); } Ok(()) }, &[1.0, 0.0], &[2.0, 2.0], &o, &mut no).unwrap();
        assert_eq!(r[1], tanhsinh(|x| (x - 1.7).abs(), 0.0, 2.0, &o, &mut no).unwrap());
    }
}

/// `Converged` goes with the estimate that is returned: 57 times the least f64 is right to a unit, 5e-324, and that is more than 10^-3 of it.
#[test]
fn converged_with_the_estimate_returned() {
    let least = f64::from_bits(1);
    for (atol, rtol, status) in [(0.0, 1e-3, Status::Roundoff), (0.0, 0.1, Status::Converged), (least, 1e-3, Status::Converged)] {
        let o = Options { atol, rtol, ..Default::default() };
        let r = [
            tanhsinh(|_| least, 0.0, 57.0, &o, &mut no).unwrap(),
            tanhsinh_blocks(&mut |_, y| { y.fill(least); Ok(()) }, 0.0, 57.0, &o, &mut no).unwrap(),
            tanhsinh_ends(|_| least, 57.0, 0.0, &o, &mut no).unwrap(),
            tanhsinh_many(&mut |_, _, y| { y.fill(least); Ok(()) }, &[0.0], &[57.0], &o, &mut no).unwrap()[0],
        ];
        for r in r {
            assert!(r.value.abs() == 57.0 * least && r.error == least && r.status == status, "{atol} {rtol}: {r:?}");
        }
        let r = tanhsinh_complex(|_| Complex { re: 0.0, im: least }, 0.0, 57.0, &o, &mut no).unwrap();
        assert!(r.value == Complex { re: 0.0, im: 57.0 * least } && r.error == least && r.status == status, "{atol} {rtol}: {r:?}");
    }
    // logarithms of size 1000 less an atol of that size, whose last rounding is 10^-13: tolerances so near to the estimate that it decides
    let mut met = [[0; 2]; 2];
    for i in 0..60 {
        let c = 1.0 + 0.37 * i as f64;
        let l = |x: f64| Log { ln_abs: 1000.0 + 10.1 * c - c * x, sign: 1.0 };
        let atol = 919.7;
        let go = |k: usize, rtol: f64| {
            if k == 0 { tanhsinh_log(l, 0.0, 1.0, &Options { atol, rtol, ..Default::default() }, &mut no).unwrap() } else { nsum_log(l, 0.0, 9.0, 1.0, Plain, &SumOptions { atol, rtol, ..Default::default() }, &mut no).unwrap() }
        };
        for k in 0..2 {
            let r = go(k, -20.0);
            let near = r.error - r.value.ln_abs;
            for j in -10..=10 {
                let rtol = near + j as f64 * 0.2e-13;
                let r = go(k, rtol);
                assert!(!r.status.success() || r.error <= rtol + r.value.ln_abs, "{c} {rtol}: {r:?}");
                met[k][usize::from(r.status.success())] += 1;
            }
        }
    }
    assert!(met.iter().flatten().all(|m| *m > 50), "{met:?}");
}
