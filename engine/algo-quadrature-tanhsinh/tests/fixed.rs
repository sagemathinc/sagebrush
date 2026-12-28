//! Every function, every output and every option, with fixed numbers: the values from closed forms (mpmath, 25 digits or more), estimates, evaluations and statuses as they were when each
//! of them was checked against its closed form.
use quad_tanhsinh::*;
use Signs::{Alternating, Plain};

const INF: f64 = f64::INFINITY;
fn no() -> bool {
    false
}

/// The value to `off`, the estimate to a tenth, the evaluations and the status.
#[track_caller]
fn is(r: Outcome<f64>, value: f64, off: f64, error: f64, evaluations: u64, status: Status) {
    assert!((r.value - value).abs() <= off && (r.error / error - 1.0).abs() < 0.1 && r.evaluations == evaluations && r.status == status, "{r:?}");
}
#[track_caller]
fn log(r: Outcome<Log>, ln_abs: f64, sign: f64, off: f64, error: f64, evaluations: u64, status: Status) {
    assert!((r.value.ln_abs - ln_abs).abs() <= off && r.value.sign == sign && (r.error - error).abs() < 0.1 && r.evaluations == evaluations && r.status == status, "{r:?}");
}

#[test]
fn integrals() {
    let o = Options::default();
    is(tanhsinh(|x| x.ln() / x.sqrt(), 0.0, 1.0, &o, &mut no).unwrap(), -4.0, 1e-15, 9.0596e-16, 463, Status::Converged);
    is(tanhsinh(|x| (x - 0.3).abs(), 0.0, 1.0, &o, &mut no).unwrap(), 0.29, 5e-8, 2.1404e-7, 13677, Status::Slow);
    is(tanhsinh_blocks(&mut |x, y| { for k in 0..x.len() { y[k] = 1.0 / (1.0 + x[k] * x[k]); } Ok(()) }, 0.0, INF, &o, &mut no).unwrap(), 1.5707963267948966, 3e-16, 3.4879e-16, 565, Status::Converged);
    let ends = |p: &At| if p.end == 0.0 { 1.0 / (1.0 - p.x * p.x).sqrt() } else { 1.0 / (p.offset.abs() * (2.0 - p.offset.abs())).sqrt() };
    is(tanhsinh_ends(ends, -1.0, 1.0, &o, &mut no).unwrap(), 3.141592653589793, 5e-16, 6.9979e-16, 1028, Status::Converged);
    let r = tanhsinh_complex(|x| Complex { re: x.cos(), im: x.sin() }, 0.0, 1.0, &o, &mut no).unwrap();
    assert!((r.value.re - 0.8414709848078965).abs() < 3e-16 && (r.value.im - 0.4596976941318603).abs() < 3e-16, "{r:?}");
    assert!((r.error / 2.3679e-16 - 1.0).abs() < 0.1 && r.evaluations == 439 && r.status == Status::Converged, "{r:?}");
    let g = |x: f64| Log { ln_abs: 1000.0 - x * x + (x - 1e-3).abs().ln(), sign: (x - 1e-3).signum() };
    let l = Options { atol: -INF, rtol: -39.0 * std::f64::consts::LN_2, ..Default::default() };
    log(tanhsinh_log(g, -INF, INF, &l, &mut no).unwrap(), 993.6646096639426, -1.0, 3e-11, 966.4634, 13336, Status::Converged);
}

#[test]
fn series() {
    let o = SumOptions::default();
    is(nsum(|x| 1.0 / (x * x), 1.0, INF, 1.0, Plain, &o, &mut no).unwrap(), 1.6449340668482264, 5e-16, 5.8751e-16, 4184, Status::Converged);
    is(nsum(|x| 1.0 / x, 1.0, INF, 1.0, Alternating, &o, &mut no).unwrap(), 0.6931471805599453, 3e-16, 1.6784e-15, 3882, Status::Converged);
    is(nsum(|x| x * x, 1.0, 10.0, 1.0, Plain, &o, &mut no).unwrap(), 385.0, 0.0, 385.0 * f64::EPSILON, 10, Status::Converged);
    is(nsum(|x| x * x, 1.0, 10.0, 1.0, Alternating, &o, &mut no).unwrap(), -55.0, 0.0, 385.0 * f64::EPSILON, 10, Status::Converged);
    is(nsum(|x| x, 1.0, 1e8, 1.0, Plain, &o, &mut no).unwrap(), 5000000050000000.0, 2.0, 2.2204, 5088, Status::Converged);
    is(nsum(|x| 1.0 / x, 1.0, INF, 1.0, Plain, &SumOptions { max_terms: 4096, ..o }, &mut no).unwrap(), 722.467, 1e-3, 752.923, 7494, Status::Ends);
    is(nsum_blocks(&mut |x, y| { for k in 0..x.len() { y[k] = (-x[k].abs()).exp2(); } Ok(()) }, -INF, INF, 1.0, Plain, &o, &mut no).unwrap(), 3.0, 1e-15, 6.6613e-16, 8184, Status::Converged);
    let g = |x: f64| Log { ln_abs: -1000.0 - 2.0 * x.ln(), sign: -1.0 };
    for atol in [-INF, 0.0] {
        log(nsum_log(g, 1.0, INF, 1.0, Plain, &SumOptions { atol, rtol: -20.0, ..o }, &mut no).unwrap(), -999.5022996975293, -1.0, 5e-13, -1035.0553, 4445, Status::Converged);
    }
}

#[test]
fn many() {
    let mut f = |x: &[f64], i: &[usize], y: &mut [f64]| { for k in 0..x.len() { y[k] = x[k].powi(i[k] as i32); } Ok(()) };
    let r = tanhsinh_many(&mut f, &[0.0, 0.0, 2.0], &[1.0, 2.0, -1.0], &Options::default(), &mut no).unwrap();
    assert_eq!(r.len(), 3);
    is(r[0], 1.0, 3e-16, 2.2205e-16, 439, Status::Converged);
    is(r[1], 2.0, 5e-16, 4.9011e-16, 400, Status::Converged);
    is(r[2], -3.0, 9e-16, 7.4788e-16, 752, Status::Converged);
    let mut f = |x: &[f64], i: &[usize], y: &mut [f64]| { for k in 0..x.len() { y[k] = x[k].powi(-2 - 2 * i[k] as i32); } Ok(()) };
    let r = nsum_many(&mut f, &[1.0; 3], &[INF, INF, 2.0], &[1.0, 2.0, 1.0], Plain, &SumOptions::default(), &mut no).unwrap();
    assert_eq!(r.len(), 3);
    is(r[0], 1.6449340668482264, 5e-16, 5.8751e-16, 4184, Status::Converged);
    // 1 + 3^-4 + 5^-4 + ... = pi^4/96
    is(r[1], 1.014678031604192, 3e-16, 4.4735e-16, 4156, Status::Converged);
    is(r[2], 1.015625, 0.0, 1.015625 * f64::EPSILON, 2, Status::Converged);
}

/// The options, each where it changes something: other evaluations, another estimate or status. Values from closed forms (mpmath, 40 digits): the integral of |x - 0.3| is 0.29, that of
/// 1/(10^-4 + x^2) 200 arctan 100, of e^(-x^2) from -1 on sqrt(pi) (1 + erf 1)/2.
#[test]
fn integrals_with_options() {
    let o = Options::default;
    let kink = |x: f64| (x - 0.3).abs();
    let k = |x: Options| tanhsinh(kink, 0.0, 1.0, &x, &mut no).unwrap();
    is(k(Options { atol: 1e-4, rtol: 0.0, ..o() }), 0.29, 3.8e-5, 7.69985e-5, 439, Status::Converged);
    is(k(Options { rtol: 1e-5, ..o() }), 0.29, 8.6e-8, 9.10424e-7, 3642, Status::Converged);
    is(k(Options { max_level: 7, ..o() }), 0.29, 1.9e-6, 9.02347e-6, 1720, Status::Slow);
    is(k(Options { split: vec![0.3], ..o() }), 0.29, 1e-16, 7.11015e-17, 805, Status::Converged);
    assert_eq!(tanhsinh(kink, 0.0, 1.0, &Options { max_bytes: 1000, ..o() }, &mut no), Err(Error::Memory));
    let e = |min_level: u32| tanhsinh(|x| x.exp(), 0.0, 1.0, &Options { min_level, ..o() }, &mut no).unwrap();
    is(e(3), 1.718281828459045, 5e-16, 4.10279e-16, 118, Status::Converged);
    is(e(7), 1.718281828459045, 5e-16, 3.88491e-16, 1720, Status::Converged);
    // (no digit is right yet, and the estimate says so)
    is(tanhsinh(|x| 1.0 / (1e-4 + x * x), -1.0, 1.0, &Options { split: vec![], max_level: 5, ..o() }, &mut no).unwrap(), 312.1593320216463, 243.0, 807.376, 411, Status::Limit);
    let mut f = |x: &[f64], y: &mut [f64]| { for k in 0..x.len() { y[k] = (-x[k] * x[k]).exp(); } Ok(()) };
    is(tanhsinh_blocks(&mut f, INF, -1.0, &Options { rtol: 1e-6, min_level: 4, split: vec![2.0], ..o() }, &mut no).unwrap(), -1.633051058265185, 5e-16, 3.91438e-16, 394, Status::Converged);
    // 1/sqrt((x - 2)(5 - x)): pi
    let f = |p: &At| 1.0 / (p.offset.abs() * (3.0 - p.offset.abs())).sqrt();
    is(tanhsinh_ends(f, 2.0, 5.0, &Options { atol: 1e-3, rtol: 0.0, min_level: 3, split: vec![], ..o() }, &mut no).unwrap(), std::f64::consts::PI, 9e-16, 6.97574e-16, 151, Status::Converged);
    // with x alone the points next to the limits are lost: 5*10^-9 of pi, and the estimate is 2*10^-8 of it, 5.9*10^-8
    is(tanhsinh(|x| 1.0 / (1.0 - x * x).sqrt(), -1.0, 1.0, &o(), &mut no).unwrap(), std::f64::consts::PI, 1.7e-8, 5.91626e-8, 878, Status::Ends);
    // divergent: x f(x) ln x at the last x before x^2 overflows, 1.3*10^154, is 355; as much as the integral up to there
    is(tanhsinh(|x| x / (1.0 + x * x), 0.0, INF, &o(), &mut no).unwrap(), 354.9, 1.0, 355.173, 19473, Status::Ends);
    // both sides of one piece: the two are added
    is(tanhsinh(|x| x.abs() / (1.0 + x * x), -INF, INF, &Options { split: vec![], ..o() }, &mut no).unwrap(), 710.0, 1.0, 710.63, 25605, Status::Ends);
    // two pieces share atol: each is done to half of it at once, not a second time
    is(tanhsinh(|x| (x.abs() - 0.3).abs(), -1.0, 1.0, &Options { atol: 1e-4, rtol: 0.0, ..o() }, &mut no).unwrap(), 0.58, 3.7e-6, 1.80469e-5, 4722, Status::Converged);

    // (e^(-x^2) (cos x + i sin(x + 1)) over the line: sqrt(pi) e^(-1/4) (1 + i sin 1))
    let r = tanhsinh_complex(|x| Complex { re: (-x * x).exp() * x.cos(), im: (-x * x).exp() * (x + 1.0).sin() }, INF, -INF, &o(), &mut no).unwrap();
    assert!((r.value.re + 1.380388447043143).abs() < 5e-16 && (r.value.im + 1.1615568259508364).abs() < 5e-16, "{r:?}");
    assert!((r.error / 4.27635e-16 - 1.0).abs() < 0.1 && r.evaluations == 818 && r.status == Status::Converged, "{r:?}");
    let r = tanhsinh_complex(|x| Complex { re: kink(x), im: 3.0 * kink(x) }, 0.0, 1.0, &Options { atol: 1e-3, rtol: 0.0, ..o() }, &mut no).unwrap();
    assert!((r.value.re - 0.29).abs() < 3.8e-5 && (r.value.im - 0.87).abs() < 1.2e-4 && (r.error / 2.43491e-4 - 1.0).abs() < 0.1 && r.evaluations == 439 && r.status == Status::Converged, "{r:?}");

    // ln 0.29 - 500
    let g = |x: f64| Log { ln_abs: -500.0 + kink(x).ln(), sign: -1.0 };
    let l = |atol: f64, at: f64| tanhsinh_log(g, 0.0, 1.0, &Options { atol, rtol: -20.0, split: vec![at], ..o() }, &mut no).unwrap();
    log(l(-INF, 0.0), -501.2378743560016, -1.0, 1.7e-7, -515.3571, 13677, Status::Slow);
    log(l(-506.0, 0.0), -501.2378743560016, -1.0, 1.4e-4, -509.4717, 439, Status::Converged);
    log(l(-INF, 0.3), -501.2378743560016, -1.0, 2e-13, -533.4562, 805, Status::Converged);
}

/// The same for series. pi^2/6; ln 2; psi'(1/3)/9; pi^2/6 - pi/2 + 1/4; ln(10^4!); 3/5; pi/4: mpmath, 40 digits.
#[test]
fn series_with_options() {
    let o = SumOptions::default();
    let (zeta2, ln2) = (1.6449340668482264, std::f64::consts::LN_2);
    let sq = |x: f64| 1.0 / (x * x);
    let few = |max_terms: u64| SumOptions { max_terms, ..o };
    is(nsum(sq, 1.0, INF, 1.0, Plain, &few(128), &mut no).unwrap(), zeta2, 1e-15, 1.1694e-14, 3288, Status::Converged);
    is(nsum(|x| 1.0 / x, 1.0, INF, 1.0, Alternating, &few(128), &mut no).unwrap(), ln2, 1e-15, 2.38941e-13, 2986, Status::Converged);
    is(nsum(sq, -INF, -1.0, 3.0, Plain, &o, &mut no).unwrap(), 1.1217330139363437, 5e-16, 2.49099e-16, 4184, Status::Converged);
    is(nsum(|x| x.ln(), 1.0, 1e4, 1.0, Plain, &few(128), &mut no).unwrap(), 82108.92783681435, 3e-11, 1.09146e-10, 1750, Status::Converged);
    // cos(x)/x^2: 6*10^-8 off, and a loose atol or rtol is enough for it
    let f = |x: f64| x.cos() / (x * x);
    let c = 0.32413774005332982;
    is(nsum(f, 1.0, INF, 1.0, Plain, &few(4096), &mut no).unwrap(), c, 7e-8, 2.3927e-5, 59229, Status::Slow);
    for (atol, rtol) in [(1e-4, 0.0), (0.0, 3e-4)] {
        let r = nsum(f, 1.0, INF, 1.0, Plain, &SumOptions { atol, rtol, max_terms: 4096, ..o }, &mut no).unwrap();
        assert!(r.status.success() && r.error <= 1e-4 && r.evaluations < 59229 && (r.value - c).abs() < r.error, "{atol} {rtol}: {r:?}");
    }
    // no sum: the limit 1 is in the estimate
    is(nsum(|x| 1.0 + 1.0 / x, 1.0, INF, 1.0, Alternating, &o, &mut no).unwrap(), 0.5 + ln2, 1e-15, 1.0, 1032, Status::Ends);
    // zeta(2) - zeta(3), where x leaves the range of f64 at 1.8*10^8 steps: x f(x) ln x there
    is(nsum(|x| { let y = x / 1e300; y / (1.0 + y).powi(3) }, 0.0, INF, 1e300, Plain, &o, &mut no).unwrap(), 0.44287716368863215, 5.7e-9, 2.8516e-8, 1145118, Status::Ends);
    // terms below the normal numbers have an error of half of the least f64 each
    is(nsum(|x| 1e-318 / (x * x), 1.0, INF, 1.0, Plain, &few(4096), &mut no).unwrap(), 1.6449e-318, 2.026e-320, 2.026e-320, 15517, Status::Roundoff);
    let mut f = |x: &[f64], y: &mut [f64]| { for k in 0..x.len() { y[k] = (-x[k].abs()).exp2(); } Ok(()) };
    is(nsum_blocks(&mut f, -INF, INF, 2.0, Alternating, &few(1024), &mut no).unwrap(), 0.6, 2e-16, 3.70074e-16, 6740, Status::Converged);

    let l = |x: f64| Log { ln_abs: 2000.0 - x.abs().ln(), sign: 1.0 };
    let p = SumOptions { atol: -INF, rtol: -20.0, ..o };
    log(nsum_log(l, 1.0, INF, 2.0, Alternating, &SumOptions { max_terms: 1024, ..p }, &mut no).unwrap(), 1999.7584355247295, 1.0, 5e-13, 1967.1467, 4143, Status::Converged);
    log(nsum_log(l, -INF, -1.0, 1.0, Alternating, &SumOptions { atol: 1990.0, rtol: -INF, ..o }, &mut no).unwrap(), 1999.6334870794183, 1.0, 5e-13, 1966.6201, 4143, Status::Converged);
    log(nsum_log(l, 1.0, 10.0, 1.0, Alternating, &p, &mut no).unwrap(), 1999.5624789267136, 1.0, 5e-13, 1965.0310, 20, Status::Converged);
}

/// Many at once, with signs and with options: ln 2, 1/2 - 1/4 + 1/6 - ... = ln(2)/2, and -1/3 + 1/4 - 1/5 + ... = 1/2 - ln 2; 1/2 and -0.29.
#[test]
fn many_with_options() {
    let ln2 = std::f64::consts::LN_2;
    let mut f = |x: &[f64], i: &[usize], y: &mut [f64]| { for k in 0..x.len() { y[k] = 1.0 / (x[k] + i[k] as f64); } Ok(()) };
    let r = nsum_many(&mut f, &[1.0, 1.0, -INF], &[INF, INF, -5.0], &[1.0, 2.0, 1.0], Alternating, &SumOptions { max_terms: 1024, ..Default::default() }, &mut no).unwrap();
    is(r[0], ln2, 3e-16, 1.67843e-15, 3882, Status::Converged);
    is(r[1], ln2 / 2.0, 3e-16, 8.39216e-16, 3882, Status::Converged);
    is(r[2], 0.5 - ln2, 3e-16, 1.34428e-15, 3882, Status::Converged);
    let mut f = |x: &[f64], i: &[usize], y: &mut [f64]| { for k in 0..x.len() { y[k] = (x[k] - 0.3 * i[k] as f64).abs(); } Ok(()) };
    let r = tanhsinh_many(&mut f, &[0.0, 1.0], &[1.0, 0.0], &Options { atol: 1e-4, rtol: 0.0, split: vec![], ..Default::default() }, &mut no).unwrap();
    is(r[0], 0.5, 2e-16, 1.22528e-16, 400, Status::Converged);
    is(r[1], -0.29, 3.8e-5, 7.69985e-5, 439, Status::Converged);
}

/// What SPEC.md says can go wrong without a sign, with its numbers. The right sums by mpmath, 40 digits: one by one, and psi for the infinite one.
#[test]
fn what_is_not_noticed() {
    let few = |max_terms: u64, rtol: f64| SumOptions { max_terms, rtol, ..Default::default() };
    let t = SumOptions::default().rtol;
    // a peak and a step a few terms wide, with few terms allowed; the default adds these terms, and is right
    let peak = |x: f64| 1.0 / (1.0 + ((x - 207.93) / 3.93).powi(2));
    let step = |x: f64| ((x - 785568.373046875) * 3.059567230405086).atan();
    let a = 785535.0;
    for (r, d, want, off) in [
        (nsum(peak, 0.0, INF, 1.0, Plain, &few(128, t), &mut no), nsum(peak, 0.0, INF, 1.0, Plain, &few(1 << 20, t), &mut no), 12.272366913615696, 4.218e-10),
        (nsum(step, a, a + 63.1, 0.2, Plain, &few(200, 1e-10), &mut no), nsum(step, a, a + 63.1, 0.2, Plain, &few(1 << 20, 1e-10), &mut no), -29.227773653586239, 2.60132e-5),
    ] {
        let (r, d) = (r.unwrap(), d.unwrap());
        assert!(r.status.success() && ((r.value - want).abs() / off - 1.0).abs() < 1e-2, "{r:?}");
        assert!(d.status.success() && (d.value - want).abs() < d.error, "{d:?}");
    }
    // f that falls by many powers of e from one rounded x_k to the next: 2.5*10^-11, 1.1*10^-8 and 3.6*10^-11 of the sum
    let c = 85591166.33035626;
    for (r, want, off) in [
        (nsum(|x| (-(3.2492279659659795 * (x - 4191.798828125f64)).powi(2)).exp(), 4176.0, 4188.88, 0.84, Plain, &few(1 << 20, t), &mut no), 1.2117268269355114e-47, 2.46e-11),
        (nsum(|x| (x - c) * (-(x - c).abs()).exp(), 85591162.9120499, 85591166.9120499, 3.3, Plain, &few(1 << 20, 1e-9), &mut no), -0.21711685292129326, 1.0753e-8),
        (nsum(|x| (100.0 * (x - 10004.5)).exp(), 1e4, 10004.5, 1.1, Plain, &few(1 << 20, t), &mut no), 4.539992976248647e-5, 3.64e-11),
    ] {
        let r = r.unwrap();
        assert!(r.status.success() && ((r.value / want - 1.0).abs() / off - 1.0).abs() < 1e-2, "{r:?}");
    }
    // cos(3.28 x) is computed from a rounded 3.28 x: 85 estimates off, and within the tolerance from 1000 on; beyond it from 10^4 on
    for (a, want, estimates, tolerances) in [(1e3, 0.5084271645206958, 85.0, 0.35), (1e4, -0.06674920531995726, 1946.0, 61.6)] {
        let r = nsum(|x| (-(x - a) / 26.24).exp() * (3.28 * x).cos(), a, a + 149.0, 1.0, Plain, &few(1 << 20, t), &mut no).unwrap();
        let off = (r.value - want).abs();
        assert!(r.status.success() && (off / r.error / estimates - 1.0).abs() < 0.1 && (off / t / want.abs() / tolerances - 1.0).abs() < 0.1, "{r:?}");
    }
}

/// The number of terms is floor((b - a)/step) + 1 with the quotient in f64: where that is rounded up to a whole number the last x lies behind b.
#[test]
fn a_term_behind_b() {
    let mut seen = Vec::new();
    let r = nsum(|x| { seen.push(x); 1.0 }, -4503599627370496.0, 0.92, 4503599627370497.0, Plain, &SumOptions::default(), &mut no).unwrap();
    assert_eq!(seen, [-4503599627370496.0, 1.0]);
    is(r, 2.0, 0.0, 2.0 * f64::EPSILON, 2, Status::Converged);
}

/// All of the sum can lie in the rounding of the x_k: SPEC.md's example, 1/(1 + e^(-1/30)) and 101 terms of it.
#[test]
fn a_sum_lost_in_rounding() {
    let a = 4503599627370495.5;
    for (b, got, want, error, n) in [(INF, 0.0165285, 0.5083325618141193, 0.793989, 1051434), (a + 100.0, 0.0516129, 0.525872302733023, 0.767318, 101)] {
        let r = nsum(|x| (-(x - a) / 30.0).exp(), a, b, 1.0, Alternating, &SumOptions::default(), &mut no).unwrap();
        is(r, got, 1e-7, error, n, Status::Roundoff);
        assert!((r.error / error - 1.0).abs() < 1e-5 && (r.value - want).abs() < r.error, "{r:?}");
    }
}

#[test]
fn numbers_and_words() {
    let all = [Status::Converged, Status::AllZero, Status::Limit, Status::Slow, Status::Roundoff, Status::Ends, Status::Mismatch, Status::Overflow, Status::NotFinite(1.0), Status::Invalid, Status::Spacing];
    assert_eq!(all.map(Status::scipy), [0, -2, -2, -2, -2, -2, -2, -3, -3, -1, -1]);
    assert_eq!(all.map(Status::success), [true, false, false, false, false, false, false, false, false, false, false]);
    let words = [Error::Option("rtol"), Error::Length, Error::Stopped, Error::Cancelled, Error::Memory].map(|e| e.to_string());
    assert_eq!(words, ["option rtol is out of range", "arguments of different lengths", "stopped by the function", "cancelled", "more memory needed than allowed"]);
    let eps = 2f64.powi(-39);
    assert_eq!(Options::default(), Options { atol: 0.0, rtol: eps, min_level: 5, max_level: 10, split: vec![0.0], max_bytes: 67108864 });
    assert_eq!(SumOptions::default(), SumOptions { atol: 0.0, rtol: eps, max_terms: 1048576, max_bytes: 67108864 });
    assert_eq!(Signs::default(), Plain);
    // more than 32 bits, whatever usize has
    let r = Outcome { value: 0.0, error: 0.0, status: Status::Converged, evaluations: 1u64 << 40, level: 0 };
    assert_eq!(r.evaluations, 1_099_511_627_776);
}
