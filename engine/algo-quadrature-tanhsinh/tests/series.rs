//! Series with known sums, against balls: closed forms, and enclosures for convex terms.
use quad_check::{against, alternating_sum, sum, Claim, PREC};
use quad_tanhsinh::*;
use sagebrush_ball::{ln2, pi, Ball};
use Signs::{Alternating, Plain};

const INF: f64 = f64::INFINITY;
fn no() -> bool {
    false
}
fn go(f: impl FnMut(f64) -> f64, a: f64, b: f64, step: f64, signs: Signs) -> Outcome<f64> {
    nsum(f, a, b, step, signs, &SumOptions::default(), &mut no).unwrap()
}
fn i(x: i64) -> Ball {
    Ball::from_i64(x)
}
/// Converged, and right to `slack` times the estimate and a unit in the last place.
fn right(name: &str, r: Outcome<f64>, truth: &Ball) {
    within(name, r, truth, 1e-50)
}
/// The same with a true value known to `wide` times itself.
fn within(name: &str, r: Outcome<f64>, truth: &Ball, wide: f64) {
    assert_eq!(r.status, Status::Converged, "{name}: {r:?}");
    let o = SumOptions::default();
    if let Err(e) = against(&Claim { value: r.value, error: r.error, converged: Some((o.atol, o.rtol)) }, truth, 4.0, wide) {
        panic!("{name}: {r:?}: {e}");
    }
}

#[test]
fn closed_forms() {
    let p2 = pi(PREC).sqr(PREC);
    right("1/x^2", go(|x| 1.0 / (x * x), 1.0, INF, 1.0, Plain), &p2.div_i64(6, PREC));
    right("1/x^2 leftwards", go(|x| 1.0 / (x * x), -INF, -1.0, 1.0, Plain), &p2.div_i64(6, PREC));
    right("odd squares", go(|x| 1.0 / (x * x), 1.0, INF, 2.0, Plain), &p2.div_i64(8, PREC));
    right("1/x^4", go(|x| x.powi(-4), 1.0, INF, 1.0, Plain), &p2.sqr(PREC).div_i64(90, PREC));
    right("1/x^2, b not a term", go(|x| 1.0 / (x * x), 1.0, 3.99, 1.0, Plain), &i(49).div_i64(36, PREC));
    right("2^-x", go(|x| (-x).exp2(), 0.0, INF, 1.0, Plain), &i(2));
    right("x^2 2^-x (NaN far out)", go(|x| x * x * (-x).exp2(), 0.0, INF, 1.0, Plain), &i(6));
    for s in [30i64, 1000, 1_000_000] {
        let e = i(-1).div_i64(s, PREC).exp(PREC).unwrap();
        right("exp(-x/s)", go(|x| (-x / s as f64).exp(), 0.0, INF, 1.0, Plain), &i(1).sub(&e, PREC).recip(PREC).unwrap());
        right("with signs", go(|x| (-x / s as f64).exp(), 0.0, INF, 1.0, Alternating), &i(1).add(&e, PREC).recip(PREC).unwrap());
    }
    // 1/((x + c)(x + c + 1)) = 1/(x + c) - 1/(x + c + 1)
    for c in [1i64, 777, 50_000_000] {
        let f = |x: f64| 1.0 / ((x + c as f64) * (x + c as f64 + 1.0));
        right("telescope", go(f, 0.0, INF, 1.0, Plain), &i(1).div_i64(c, PREC));
        let b = 10_000_000_000i64;
        right("telescope, finite", go(f, 0.0, b as f64, 1.0, Plain), &i(1).div_i64(c, PREC).sub(&i(1).div_i64(c + b + 1, PREC), PREC));
    }
    // both limits infinite: 0, 1, -1, ...: 1 + 2 (1/2 + 1/4 + ...) = 3, and 1 - 2 (1/2 - 1/4 + ...) = 1/3
    right("2^-|x|", go(|x| (-x.abs()).exp2(), -INF, INF, 1.0, Plain), &i(3));
    right("2^-|x| with signs", go(|x| (-x.abs()).exp2(), -INF, INF, 1.0, Alternating), &i(1).div_i64(3, PREC));
    right("2^-|x|, step 2", go(|x| (-x.abs()).exp2(), -INF, INF, 2.0, Plain), &i(5).div_i64(3, PREC));
    // sum of 1/(x^2 + 1) over the line = pi coth pi
    let e = pi(PREC).mul_2exp(1).neg().exp(PREC).unwrap();
    let coth = i(1).add(&e, PREC).div(&i(1).sub(&e, PREC), PREC).unwrap();
    right("1/(x^2+1), line", go(|x| 1.0 / (x * x + 1.0), -INF, INF, 1.0, Plain), &pi(PREC).mul(&coth, PREC));
    right("ln 2", go(|x| 1.0 / x, 1.0, INF, 1.0, Alternating), &ln2(PREC));
    right("ln 2, leftwards", go(|x| -1.0 / x, -INF, -1.0, 1.0, Alternating), &ln2(PREC));
    right("pi/4", go(|x| 1.0 / x, 1.0, INF, 2.0, Alternating), &pi(PREC).mul_2exp(-2));
    // k^-0.05 is only 2^-50 after 2^1000 steps, but no limit
    let r = go(|x| x.powf(-0.05), 1.0, INF, 1.0, Alternating);
    assert!(r.status.success() && (r.value - 0.5112128050793531).abs() < 1e-12, "{r:?}");
    // the logarithm of a step that isn't 1 shifts ln k: no sign of a limit; and a constant factor
    for step in [1.0, 3.0, 1e5] {
        let r = go(|x| 7.0 / (x + 2.0).ln(), 0.0, INF, step, Alternating);
        assert!(r.status.success(), "{step}: {r:?}");
    }
    // sum of (-1)^k k^2/(k^3+1) needs a point far out where x^3 does not overflow
    let r = go(|x| x * x / (x * x * x + 1.0), 1.0, INF, 1.0, Alternating);
    assert!(r.status.success() && (r.value - 0.2395607473407420).abs() < 1e-14, "{r:?}");
}

#[test]
fn enclosures() {
    // f(x) = (x + 1)^-3 / 1 from 0: the integral from j/2 on is (1 + j/2)^-2 / 2
    let f: Vec<Ball> = (1..=3000).map(|k: i64| i(k).pow_i64(-3, PREC).unwrap()).collect();
    let truth = sum(&f, &|j| i(j as i64 + 2).mul_2exp(-1).pow_i64(-2, PREC).map(|x| x.mul_2exp(-1))).unwrap();
    assert!(truth.rad_f64_approx() < 1e-10);
    within("x^-3", go(|x| x.powi(-3), 1.0, INF, 1.0, Plain), &truth, 1e-9);
    // x^-3/2: the integral is 2 x^-1/2
    let f: Vec<Ball> = (1..=3000).map(|k: i64| i(k).sqrt(PREC).unwrap().pow_i64(-3, PREC).unwrap()).collect();
    let truth = sum(&f, &|j| i(j as i64 + 2).mul_2exp(-1).sqrt(PREC).unwrap().recip(PREC).map(|x| x.mul_2exp(1))).unwrap();
    within("x^-3/2", go(|x| x.powf(-1.5), 1.0, INF, 1.0, Plain), &truth, 1e-9);
    for signs in 0..3 {
        let g = |x: &Ball| match signs {
            0 => x.sqrt(PREC).unwrap().recip(PREC).unwrap(),
            1 => x.add(&i(1), PREC).log(PREC).unwrap().recip(PREC).unwrap(),
            _ => x.sqr(PREC).add(&x, PREC).recip(PREC).unwrap(),
        };
        let h = |x: f64| match signs {
            0 => 1.0 / x.sqrt(),
            1 => 1.0 / (x + 1.0).ln(),
            _ => 1.0 / (x * x + x),
        };
        let f: Vec<Ball> = (1..=3000).map(|k| g(&i(k))).collect();
        within("alternating", go(h, 1.0, INF, 1.0, Alternating), &alternating_sum(&f).unwrap(), 1e-5);
    }
}

#[test]
fn finite_sums() {
    // counted as SciPy does: floor((b - a)/step) + 1 terms, the quotient in f64
    for (a, b, step, n) in [(0.0, 0.3, 0.1, 3.0), (1.0, 1.0, 1.0, 1.0), (0.0, 0.99, 1.0, 1.0), (-3.0, 3.0, 1.0, 7.0), (0.0, 1e6, 1.0, 1000001.0), (5.0, 1.0, 1.0, 0.0), (-1.5e308, 1.5e308, 1e308, 4.0)] {
        let r = go(|x| { assert!(a <= x && x <= b); 1.0 }, a, b, step, Plain);
        assert!(r.status.success() && r.value == n && r.evaluations as f64 == n, "{a} {b} {step}: {r:?}");
    }
    let mut seen = Vec::new();
    let r = go(|x| { seen.push(x); x }, 2.0, 9.0, 3.0, Alternating);
    assert!(r.value == 2.0 - 5.0 + 8.0 && seen == [2.0, 5.0, 8.0], "{seen:?} {r:?}");
    // compensated: the plain sum of these is off by 1
    let r = go(|x| if x == 0.0 { 1e16 } else if x == 9.0 { -1e16 } else { 1.0 }, 0.0, 9.0, 1.0, Plain);
    assert!(r.value == 8.0 && r.status == Status::Roundoff, "{r:?}");
    // more terms than max_terms: from both ends, and an integral between; an even and an odd number of terms
    let o = SumOptions { max_terms: 1000, ..Default::default() };
    for b in [100_000i64, 100_001] {
        let r = nsum(|x| x, 1.0, b as f64, 1.0, Plain, &o, &mut no).unwrap();
        assert!(r.status.success() && r.evaluations < 20_000 && (r.value / ((b * (b + 1) / 2) as f64) - 1.0).abs() < 1e-15, "{r:?}");
        let r = nsum(|x| x, 1.0, b as f64, 1.0, Alternating, &o, &mut no).unwrap();
        let want = if b % 2 == 0 { -(b / 2) } else { (b + 1) / 2 } as f64;
        assert!((r.value - want).abs() < 1e-9 && r.status.success(), "{b}: {r:?}");
        let r = nsum(|x| (x - 3e4).powi(2) * 1e-9 + (x / 3e4).cos(), 1.0, b as f64, 1.0, Plain, &o, &mut no).unwrap();
        let s = nsum(|x| (x - 3e4).powi(2) * 1e-9 + (x / 3e4).cos(), 1.0, b as f64, 1.0, Plain, &SumOptions::default(), &mut no).unwrap();
        assert!(s.evaluations as i64 == b && r.status.success() && (r.value / s.value - 1.0).abs() < 1e-14, "{r:?} {s:?}");
    }
    // up to 64 terms more are still added one by one
    assert_eq!(nsum(|x| x, 1.0, 1064.0, 1.0, Plain, &o, &mut no).unwrap().evaluations, 1064);
    assert!(nsum(|x| x, 1.0, 1065.0, 1.0, Plain, &o, &mut no).unwrap().evaluations != 1065);
}

#[test]
fn few_terms_allowed() {
    let o = SumOptions { max_terms: 128, ..Default::default() };
    let r = nsum(|x| 1.0 / (x * x), 1.0, INF, 1.0, Plain, &o, &mut no).unwrap();
    assert!(r.status.success() && (r.value - 1.6449340668482264).abs() < 1e-13, "{r:?}");
    let r = nsum(|x| 1.0 / (x * x + 100.0), -INF, INF, 1.0, Plain, &o, &mut no).unwrap();
    assert!((r.value - 0.3141592653589793).abs() < 10.0 * r.error, "{r:?}");
}

#[test]
fn divergent_or_too_slow() {
    let list: [(&str, fn(f64) -> f64, Signs); 14] = [
        ("1/x", |x| 1.0 / x, Plain),
        ("1", |_| 1.0, Plain),
        ("1/sqrt x", |x| 1.0 / x.sqrt(), Plain),
        ("x", |x| x, Plain),
        ("1/((x+1) ln(x+1))", |x| 1.0 / ((x + 1.0) * (x + 1.0).ln()), Plain),
        ("x/(1+x^2): 0 beyond 1e154", |x| x / (1.0 + x * x), Plain),
        ("x^-1.01", |x| x.powf(-1.01), Plain),
        ("sin(x)/x", |x| x.sin() / x, Plain),
        ("sin x", |x| x.sin(), Plain),
        ("1, signs", |_| 1.0, Alternating),
        ("1+1/x, signs", |x| 1.0 + 1.0 / x, Alternating),
        ("0.01 + 1/ln(x+1), signs", |x| 0.01 + 1.0 / (x + 1.0).ln(), Alternating),
        ("1e-6 + x^-2, signs", |x| 1e-6 + x.powi(-2), Alternating),
        ("1e-6 + 1/ln(x+1), signs", |x| 1e-6 + 1.0 / (x + 1.0).ln(), Alternating),
    ];
    for (name, f, signs) in list {
        for rtol in [1e-3, 1e-6, 1e-12] {
            let r = nsum(f, 1.0, INF, 1.0, signs, &SumOptions { rtol, ..Default::default() }, &mut no).unwrap();
            // (also where the limit of f is within the tolerance)
            assert!(!r.status.success(), "{name}, {rtol}: {r:?}");
        }
        assert!(matches!(go(f, 1.0, INF, 1.0, signs).status, Status::Ends | Status::NotFinite(_)) || name.starts_with("sin"), "{name}");
    }
}

#[test]
fn terms_and_function_differ() {
    // 1/x^2 at all integers, but the function between them has another integral
    let truth = 1.6449340668482264;
    let r = go(|x| (2.0 * std::f64::consts::PI * x).cos() / (x * x), 1.0, INF, 1.0, Plain);
    assert!(!r.status.success() && (r.value - truth).abs() < 10.0 * r.error, "{r:?}");
    let o = SumOptions { rtol: 1e-3, ..Default::default() };
    let r = nsum(|x| (2.0 * std::f64::consts::PI * x).cos() / (x * x), 1.0, INF, 1.0, Plain, &o, &mut no).unwrap();
    assert!((r.value / truth - 1.0).abs() < 1e-3 || !r.status.success(), "{r:?}");
    // the signs in f, by a step function
    let r = go(|x| if x.floor() % 2.0 == 0.0 { 1.0 } else { -1.0 } / (x * x), 1.0, INF, 1.0, Plain);
    assert!((r.value + truth / 2.0).abs() < 10.0 * r.error, "{r:?}");
}

#[test]
fn not_monotone() {
    // peaks beyond the terms added first: found by the second look, then added one by one or resolved by the integral
    let root = std::f64::consts::PI.sqrt();
    for (c, w) in [(500.0, 5.0), (1e3, 10.0), (3e4, 300.0), (1e5, 1e3), (1e8, 3e6)] {
        let r = go(|x| 1.0 / (x * x) + (-((x - c) / w).powi(2)).exp(), 1.0, INF, 1.0, Plain);
        let want = 1.6449340668482264 + w * root;
        assert!(r.status.success() && (r.value / want - 1.0).abs() < 1e-12, "{c}: {r:?}");
        // no background
        let r = go(|x| (-((x - c) / w).powi(2)).exp(), 1.0, INF, 1.0, Plain);
        assert!(r.status.success() && (r.value / (w * root) - 1.0).abs() < 1e-12, "{c}: {r:?}");
    }
    // seen, but beyond max_terms and too narrow for the integral: no success
    let r = go(|x| 1.0 / (x * x) + (-((x - 1e8) / 1e6).powi(2)).exp(), 1.0, INF, 1.0, Plain);
    assert!(!r.status.success() || (r.value / 1e6 / root - 1.0).abs() < 1e-6, "{r:?}");
    let r = go(|x| 1.0 / (x * x) + (-((x - 1e8) / 5e5).powi(2)).exp(), 1.0, INF, 1.0, Plain);
    assert!(!r.status.success() || (r.value / 5e5 / root - 1.0).abs() < 1e-5, "{r:?}");
    // the same in the middle and at the end of a long finite sum
    for c in [3e6, 5e6, 9.5e6] {
        let r = go(|x| 1.0 + 3.0 * (-((x - c) / 1e5).powi(2)).exp(), 1.0, 1e7, 1.0, Plain);
        assert!((r.value / (1e7 + 3e5 * root) - 1.0).abs() < 1e-9 && r.status.success(), "{c}: {r:?}");
    }
    // what SPEC.md says is lost, is lost
    let r = go(|x| 1.0 / (x * x) + (-((x - 1.0e7) / 100.0).powi(2)).exp(), 1.0, INF, 1.0, Plain);
    assert!(r.status.success() && (r.value - 1.6449340668482264).abs() < 1e-14, "{r:?}");
}

#[test]
fn large_limits_and_rounded_points() {
    // from 2^52 on x + 1/2 is no f64: between the terms f is asked at a neighbour
    let a = 2f64.powi(52) + 1.0;
    let o = SumOptions { rtol: 1e-3, ..Default::default() };
    let r = nsum(|x| (x - a + 1.0).powi(-2), a, INF, 1.0, Plain, &o, &mut no).unwrap();
    assert!(r.status.success() && (r.value - 1.6449340668482264).abs() < r.error, "{r:?}");
    // ln(10^8!), and terms that rise by a factor 10^8 at the far end
    let r = go(|x| x.ln(), 1.0, 1e8, 1.0, Plain);
    let want = 1e8 * 1e8f64.ln() - 1e8 + 0.5 * (2e8 * std::f64::consts::PI).ln() + 1.0 / 1.2e9;
    assert!(r.status.success() && (r.value / want - 1.0).abs() < 1e-15, "{r:?}");
    let r = go(|x| 1.0 / (1e8 - x + 1.0), 1.0, 1e8, 1.0, Plain);
    assert!(r.status.success() && (r.value - 18.997896413853898).abs() < 1e-11, "{r:?}");
}

#[test]
fn jumps_with_signs() {
    // a jump beyond the terms added first is found, and then passed; the terms alone are asked for
    for at in [1100.0, 5000.0, 60_000.0] {
        let f = |x: f64| { assert!(x == x.floor()); if x > at { 1.5 / x } else { 1.0 / x } };
        let r = go(f, 1.0, INF, 1.0, Alternating);
        let more: f64 = (at as u64 + 1..=at as u64 + 100).rev().map(|k| if k % 2 == 1 { 0.5 } else { -0.5 } / k as f64).sum::<f64>();
        // (the rest of the second part: half of its next term, and a quarter of the next difference)
        let k = at + 101.0;
        let want = 2f64.ln() + more + if k as u64 % 2 == 1 { 1.0 } else { -1.0 } * (0.25 / k + 0.125 / (k * k));
        assert!(r.status.success() && (r.value - want).abs() < 1e-12, "{at}: {r:?} {want}");
        let r = go(f, 1.0, 1e9, 1.0, Alternating);
        assert!(r.status.success() && (r.value - want + 0.75e-9).abs() < 1e-12, "{at}: {r:?} {want}");
    }
    // beyond max_terms: no success
    let r = go(|x| if x > 1e8 { 1.5 / x } else { 1.0 / x }, 1.0, INF, 1.0, Alternating);
    assert!(r.status == Status::Mismatch && (r.value - 2f64.ln()).abs() < 2.0 * r.error, "{r:?}");
    // at the far end of a finite sum
    let r = go(|x| if x > 9e8 { 1.5 } else { 1.0 }, 1.0, 1e9, 1.0, Alternating);
    assert!(r.status == Status::Mismatch, "{r:?}");
}

#[test]
fn a_series_that_ends() {
    // 2^x/x!: infinite over infinite from x = 1024 on, after hundreds of zeros
    let fact = |x: f64| if x > 170.0 { INF } else { (1..=x as u64).map(|k| k as f64).product() };
    let r = go(|x| if x == x.floor() || x > 170.0 { x.exp2() / fact(x) } else { f64::NAN }, 0.0, INF, 1.0, Plain);
    assert!(r.status.success() && (r.value - 2f64.exp()).abs() < 1e-14, "{r:?}");
    // NaN too soon after terms that count, or in a finite sum
    let f = |n: f64| move |x: f64| if x >= n { f64::NAN } else { (-x).exp2() };
    assert_eq!(go(f(70.0), 0.0, INF, 1.0, Plain).status, Status::NotFinite(70.0));
    let r = go(f(80.0), 0.0, INF, 1.0, Plain);
    assert!(r.status.success() && r.value == 2.0, "{r:?}");
    assert_eq!(go(f(80.0), 0.0, 100.0, 1.0, Plain).status, Status::NotFinite(80.0));
    assert_eq!(go(|x| if x == 7.0 { INF } else { 1.0 / (x * x) }, 1.0, INF, 1.0, Plain).status, Status::NotFinite(7.0));
    // zeros alone are no quiet end
    assert_eq!(go(|x| if x < 50.0 { 0.0 } else { f64::NAN }, 0.0, INF, 1.0, Plain).status, Status::NotFinite(50.0));
    // NaN in the rest, at x (not at the variable of the integral)
    let r = go(|x| if x > 5000.0 { f64::NAN } else { 1.0 / (x * x) }, 1.0, INF, 1.0, Plain);
    assert!(matches!(r.status, Status::NotFinite(x) if x > 5000.0) && r.value.is_nan() && r.error.is_nan(), "{r:?}");
}

#[test]
fn logarithms() {
    let o = SumOptions { atol: f64::NEG_INFINITY, rtol: (1e-12f64).ln(), ..Default::default() };
    let go = |f: &dyn Fn(f64) -> f64, a: f64, signs: Signs| nsum_log(|x| Log { ln_abs: f(x), sign: 1.0 }, a, INF, 1.0, signs, &o, &mut no).unwrap();
    for top in [0.0, 5000.0, -5000.0] {
        let r = go(&|x| top - 2.0 * x.ln(), 1.0, Plain);
        assert!(r.status.success() && (r.value.ln_abs - (top + 1.6449340668482264f64.ln())).abs() < 2e-12 && r.value.sign == 1.0 && r.error < top - 26.0, "{r:?}");
        let r = go(&|x| top - x.ln(), 1.0, Alternating);
        assert!(r.status.success() && (r.value.ln_abs - (top + 2f64.ln().ln())).abs() < 2e-12, "{r:?}");
    }
    // terms that rise by many powers of e^600, from 0: exp(-(x-20000)^2/200) and the peak at the end of the terms added
    let r = go(&|x| if x < 1.0 { f64::NEG_INFINITY } else { -(x - 2e4) * (x - 2e4) / 2e2 }, 0.0, Plain);
    assert!(r.status.success() && (r.value.ln_abs - (200.0 * std::f64::consts::PI).sqrt().ln()).abs() < 1e-11, "{r:?}");
    // an absolute tolerance, a negative sum, zeros
    for top in [0.0, 1000.0, -1000.0] {
        let p = SumOptions { atol: top - 5.0, rtol: f64::NEG_INFINITY, ..o };
        let f = |x: f64| Log { ln_abs: top - 2.0 * x.ln(), sign: -1.0 };
        let r = nsum_log(f, 1.0, INF, 1.0, Plain, &p, &mut no).unwrap();
        assert!(r.status.success() && r.value.sign == -1.0 && r.error <= top - 5.0, "{r:?}");
        let r = nsum_log(f, 1.0, INF, 1.0, Plain, &SumOptions { atol: top - 60.0, ..p }, &mut no).unwrap();
        assert_eq!(r.status, Status::Roundoff);
    }
    let r = nsum_log(|_| Log { ln_abs: f64::NEG_INFINITY, sign: 1.0 }, 1.0, INF, 1.0, Plain, &o, &mut no).unwrap();
    assert!(r.status == Status::AllZero && r.value.sign == 0.0 && r.value.ln_abs == f64::NEG_INFINITY, "{r:?}");
    // never ends
    let r = go(&|x| x * x, 1.0, Plain);
    assert!(!r.status.success(), "{r:?}");
}

/// Limits next to 2^52 and 2^53, where the number of terms, b - a or the terms themselves are no f64 any more.
#[test]
fn counts_that_are_no_f64() {
    let t = 2f64.powi(52);
    let sum = |a: f64, b: f64, signs: Signs| go(|x| (x - b).exp2(), a, b, 1.0, signs);
    // 2^53 - 1 steps: 1 + 1/2 + 1/4 ... from b down, the last sign that of an odd or an even number
    for (a, b, odd) in [(1.0 - t, t, true), (-t, t - 1.0, true), (1.0 - t, t - 1.0, false), (0.0, 2.0 * t - 1.0, true)] {
        let r = sum(a, b, Plain);
        assert!(r.status.success() && (r.value - 2.0).abs() < 1e-15, "{a} {b}: {r:?}");
        let r = sum(a, b, Alternating);
        assert!(r.status.success() && (r.value - if odd { -2.0 } else { 2.0 } / 3.0).abs() < 1e-15, "{a} {b}: {r:?}");
    }
    // more: said, not guessed
    for (a, b) in [(-t, t), (-t, t + 1.0), (1.0 - t, t + 1.0), (1.0 - 2.0 * t, 2.0 * t - 2.0), (1.0 - 2.0 * t, 2.0 * t - 1.0)] {
        for signs in [Plain, Alternating] {
            let r = sum(a, b, signs);
            assert!(r.status == Status::Spacing && r.value.is_nan() && r.evaluations == 0, "{a} {b}: {r:?}");
        }
    }
    // without a last term: the first 2^20 terms have to be f64
    let from = |a: f64| go(|x| (a - x).exp2(), a, INF, 1.0, Plain);
    let r = from(2.0 * t - 2097152.0);
    assert!(r.status.success() && (r.value - 2.0).abs() < 1e-15, "{r:?}");
    for a in [2.0 * t - 1.0, 2.0 * t - 1000.0] {
        assert_eq!(from(a).status, Status::Spacing, "{a}");
    }
    // a range longer than the largest f64: x_3 = a + 3 step is none the less one
    let mut seen = Vec::new();
    go(|x| { seen.push(x); 1.0 }, -1.5e308, 1.5e308, 1e308, Plain);
    assert!(seen.len() == 4 && seen[0] == -1.5e308 && seen[3] == 1.5e308, "{seen:?}");
}

/// A jump next to the terms added, with few terms allowed: beyond k = 60 neighbours in the look at terms growing by 1/128 are the same whole number.
#[test]
fn jumps_with_few_terms() {
    let r = |f: &dyn Fn(f64) -> f64, max_terms: u64, rtol: f64| nsum(f, -INF, INF, 1.0, Alternating, &SumOptions { max_terms, rtol, ..Default::default() }, &mut no).unwrap();
    for cut in 60..=130 {
        for (kind, f) in [(0, (|x: f64| 1.0 / (1.0 + x.abs()).sqrt()) as fn(f64) -> f64), (1, |x: f64| 1.0 / (1.0 + x.abs()))] {
            let g = |x: f64| if x.abs() <= cut as f64 { f(x) } else { 0.0 };
            let want = f(0.0) + 2.0 * (1..=cut).map(|k| if k % 2 == 0 { f(k as f64) } else { -f(k as f64) }).sum::<f64>();
            for max_terms in [128, 170, 256] {
                for rtol in [1e-2, 1e-3] {
                    let r = r(&g, max_terms, rtol);
                    assert!(!r.status.success() || (r.value - want).abs() < 2.0 * rtol * want, "{kind} {cut} {max_terms} {rtol}: {want} {r:?}");
                }
            }
        }
    }
    let s = |x: f64| if x.abs() <= 68.0 { 1.0 / (1.0 + x.abs()).sqrt() } else { 0.0 };
    let few = r(&s, 128, 1e-2);
    assert!(few.status == Status::Mismatch && (few.value - 0.21003072993102).abs() < 1e-13 && (few.error / 0.12300491552640 - 1.0).abs() < 1e-9, "{few:?}");
    assert!((r(&s, 1 << 20, 1e-2).value - 0.3297469879222370).abs() < 1e-14);
    // and no false alarm for smooth f
    let l = nsum(|x| 1.0 / x, 1.0, INF, 1.0, Alternating, &SumOptions { max_terms: 128, ..Default::default() }, &mut no).unwrap();
    assert!(l.status.success() && (l.value - 2f64.ln()).abs() < 1e-14, "{l:?}");
    let l = r(&|x| 1.0 / (1.0 + x.abs()), 128, 1e-9);
    assert!(l.status.success() && (l.value - (4f64.ln() - 1.0)).abs() < 1e-11, "{l:?}");
}

/// Steps so long that x leaves the range of f64 within the look at the rest: f is not asked at infinity, and what may be missing is told.
#[test]
fn steps_up_to_the_largest_f64() {
    for step in [1e290, 1e298, 1e300] {
        let r = go(|x| { assert!(x.is_finite()); let y = x / step; y / (1.0 + y).powi(3) }, 0.0, INF, step, Plain);
        // zeta(2) - zeta(3)
        assert!((r.value - 0.4428771636886321).abs() < 2.0 * r.error && r.error < 1e-7 && (r.status.success() || r.status == Status::Ends && step > 1e297), "{step}: {r:?}");
        let r = go(|x| { assert!(x.is_finite()); 1.0 / (1.0 + x / step) }, 0.0, INF, step, Alternating);
        assert!((r.value - 2f64.ln()).abs() < 1e-15 && (r.status.success() || r.status == Status::Ends && step > 1e297), "{step}: {r:?}");
    }
}

/// The same in the look at an alternating series: pi^2/12, with points up to 4*10^12 steps where x ends at 1.8*10^10.
#[test]
fn long_steps_with_signs() {
    let r = go(|x| { assert!(x.is_finite()); (1.0 + x / 1e298).powi(-2) }, 0.0, INF, 1e298, Alternating);
    assert!(r.status.success() && (r.value - 0.8224670334241132).abs() < 1e-14, "{r:?}");
}

/// The far points that show the limit of f stay in the range of f64 also if the series starts next to its end.
#[test]
fn a_limit_near_the_largest_f64() {
    // (steps of 16 units in the last place of a)
    let (a, step) = (1.79e308, 2f64.powi(975));
    for (c, ends) in [(0.0, false), (1.0, true)] {
        let r = go(|x| { assert!(x.is_finite()); c + (-(x - a) / step / 100.0).exp() }, a, INF, step, Alternating);
        assert!((r.value - c / 2.0 - 1.0 / (1.0 + (-0.01f64).exp())).abs() < 1e-12 && r.status == if ends { Status::Ends } else { Status::Converged }, "{r:?}");
    }
}

/// Tolerances beyond the range of f64 in the unit of the terms are tolerances, no error.
#[test]
fn huge_tolerances() {
    let r = nsum(|x| 1e10 / (x * x), 1.0, INF, 1.0, Plain, &SumOptions { rtol: 1e300, ..Default::default() }, &mut no).unwrap();
    assert!(r.status.success() && (r.value / 1.6449340668482264e10 - 1.0).abs() < 1e-14, "{r:?}");
    let o = SumOptions { atol: 0.0, rtol: -20.0, ..Default::default() };
    for s in [-1000.0, -5000.0, 0.0] {
        for b in [INF, 1e9, 1000.0] {
            let r = nsum_log(|x| Log { ln_abs: s - 2.0 * x.ln(), sign: -1.0 }, 1.0, b, 1.0, Plain, &o, &mut no).unwrap();
            let want = if b == 1000.0 { 1.6439345666815598f64 } else { 1.6449340668482264 };
            assert!(r.status.success() && r.value.sign == -1.0 && (r.value.ln_abs - s - want.ln()).abs() < 1e-5, "{s} {b}: {r:?}");
        }
    }
}

/// Terms near the largest f64: the look at the rest adds numbers larger than the sum, and has to see the peak at 1e8 as it does at scale 1.
#[test]
fn the_look_does_not_overflow() {
    let f = |c: f64| go(move |x| c * (x.powf(-1.5) + 1e-9 * (-((x - 1e8) / 1e6).powi(2)).exp()), 1.0, INF, 1.0, Plain);
    let small = f(1.0);
    for c in [1e300, 6e307] {
        let r = f(c);
        assert!(r.status == Status::Mismatch && small.status == Status::Mismatch && r.evaluations == small.evaluations && (r.error / c / small.error - 1.0).abs() < 1e-9, "{r:?} {small:?}");
    }
}

/// The sum over the exact points a + k step, k = 0..n, of an f given by the distance from a: g(k step), so that no a + k step is rounded; added with the rounding errors
/// (TwoSum).
fn one_by_one(g: impl Fn(f64) -> f64, n: u64, step: f64, signs: Signs) -> f64 {
    let (mut s, mut c) = (0.0f64, 0.0);
    for k in 0..=n {
        let y = if signs == Alternating && k % 2 == 1 { -g(k as f64 * step) } else { g(k as f64 * step) };
        let t = s + y;
        let b = t - s;
        c += (s - (t - b)) + (y - b);
        s = t;
    }
    s + c
}

/// Series whose rounded x_k go with the signs far behind the terms added: the sum is that over the exact a + k step. The numbers are closed forms in 40 digits by
/// tools/exact_points.py (mpmath), at the f64 a and step given.
#[test]
fn exact_points() {
    let o = SumOptions::default();
    // a = 0, step 1.75 + 2^(t-53) + 2^-52, e^(-x/2^t): without an end, and up to 12*2^t
    for (t, step, want, up_to) in [(22, 1.7500000004656615, 0.5000001043081283847, 0.4999970322016868625), (24, 1.7500000018626454, 0.5000000260770321170, 0.5000030981832839877), (26, 1.7500000074505808, 0.5000000065192580501, 0.4999969344130838384)] {
        assert_eq!(step, 1.75 + 2f64.powi(t - 53) + 2f64.powi(-52));
        let s = 2f64.powi(t);
        let r = nsum(|x| (-x / s).exp(), 0.0, INF, step, Alternating, &o, &mut no).unwrap();
        assert!(r.status.success() && (r.value - want).abs() < 4e-15 && r.error < 1e-12, "{t}: {r:?}");
        let r = nsum(|x| (-x / s).exp(), 0.0, 12.0 * s, step, Alternating, &o, &mut no).unwrap();
        assert!((r.value - up_to).abs() < 1e-14 && r.error > 1e-14 && r.error < 3e-11, "{t}: {r:?}");
        let r = nsum(|x| (-x / s).exp(), 0.0, 12.0 * s, step, Alternating, &SumOptions { rtol: 1e-10, ..o }, &mut no).unwrap();
        assert!(r.status.success() && (r.value - up_to).abs() < 1e-14, "{t}: {r:?}");
    }
    for (a, step, s, want) in [(1048576.0000000002, 1.0000000004656613, 1048576.0000000002, 0.5000002384185792126), (1048576.0000000002, 0.06250000046566129, 524288.0000000001, 0.5000000298023226097)] {
        let r = go(|x| (-(x - a) / s).exp(), a, INF, step, Alternating);
        assert!(r.status.success() && (r.value - want).abs() < 4e-15, "{step}: {r:?}");
    }
    let a = 4503599627370497.0;
    for (step, q, want) in [(2.0, 2.0, 0.5000000000000002220), (2.0, 4.0, 0.5000000000000004441), (10.0, 2.0, 0.5000000000000011102), (10.0, 4.0, 0.5000000000000022204), (202.0, 4.0, 0.5000000000000448530)] {
        for (rtol, max_terms) in [(1e-3, 1024), (1e-3, 1 << 20), (1e-6, 1 << 20), (o.rtol, 1 << 20)] {
            let r = nsum(|x| (-q * (x - a) / a).exp(), a, INF, step, Alternating, &SumOptions { rtol, max_terms, ..o }, &mut no).unwrap();
            assert!(r.status.success() && (r.value - want).abs() < 4e-15, "{step} {q}: {r:?}");
        }
    }
}

/// x_k = a + k step rounded to an f64, near 2^52 to 2^55, in long finite sums: with a formula for the rest, and all terms added. The sums over the exact points are by
/// tools/exact_points.py (mpmath, 40 digits).
/// (a, step, n, scale of f, f: 0 falling, 1 rising, 2 a/x; signs, max_terms, rtol, the sum, the estimate where all terms are added)
#[test]
fn rounded_terms() {
    let most = 1 << 20;
    let t = SumOptions::default().rtol;
    let cases = [
        (4503599627370497.0, 1.5, 1343131, 1.0, 1, Plain, most, 1e-8, 1353003012851.0, 409.746),
        (4503599627370497.0, 1.5, 1343131, 1.0, 1, Plain, most, 1e-9, 1353003012851.0, 409.746),
        (4503599627369495.5, 101.0, 200000, 2.02e6, 0, Alternating, 16384, 1e-3, 0.5000351993973795163, 4.97266e-3),
        (9007199254738991.0, 2.0, 3000000, 1.0, 2, Alternating, most, t, 0.9999999996669330928, 6.66134e-10),
        (4503599627369253.5, 1.0, 200000, 2e4, 0, Alternating, 16384, 1e-3, 0.5000351993973795163, 0.707128),
        (36028797018962876.0, 8.0, 89490, 8.0 * 89491.0 / 3.0, 0, Alternating, 200, 1e-3, 0.5249023321669828022, 0.711261),
        (4503599627369945.0, 2.5, 65069, 2.5 * 65069.0 / 3.0, 0, Plain, 4096, 1e-7, 20610.32664664212652, 6.75678e-4),
    ];
    for (a, step, n, scale, which, signs, max_terms, rtol, want, error) in cases {
        let f = |x: f64| match which { 0 => (-(x - a) / scale).exp(), 1 => 1.0 + (x - a) / scale, _ => a / x };
        let b = a + n as f64 * step;
        let r = nsum(f, a, b, step, signs, &SumOptions { max_terms, rtol, ..Default::default() }, &mut no).unwrap();
        assert!((r.value - want).abs() <= 0.3 * r.error && !r.status.success(), "{a}: {r:?}");
        assert!(signs == Plain || r.status == Status::Roundoff, "{a}: {r:?}");
        // all terms allowed: they are added at the f64 next to the points, and the estimate has what that does (all of it, or 1.5 times that where two terms meet in one f64;
        // more where what it does cancels)
        let all = nsum(f, a, b, step, signs, &SumOptions { max_terms: 1 << 22, rtol: 1e-9, ..Default::default() }, &mut no).unwrap();
        assert_eq!(all.evaluations, n as u64 + 1, "{a}");
        assert!((all.error / error - 1.0).abs() < 1e-3 && (all.value - want).abs() <= 1.0001 * all.error, "{a}: {all:?}");
        assert!(signs == Plain || (all.value - want).abs() > 0.49 * all.error, "{a}: {all:?}");
        assert_eq!(all.status, if error <= 1e-9 * all.value { Status::Converged } else { Status::Roundoff }, "{a}: {all:?}");
    }
}

/// Infinite and long sums whose terms fall to nothing among those added, where nearly all x_k (those leftwards: every other one) are half way between two f64: the estimate
/// has to cover what that changes in the terms added. The sums over the exact points by tools/exact_points.py; the estimates as they were when they were checked against them.
#[test]
fn rounded_terms_added() {
    let (a, c, n) = (4503599627370495.5, 4503599628370497.0, 2_000_000.0);
    // (step, scale, signs, the sum; estimates at rtol 1e-9 and max_terms 4096: from a on, leftwards from c with steps of 1.5, rising to the far end of a finite sum)
    let cases = [
        (1.0, 30.0, Plain, 30.50277772633880938, [0.302253, 0.039274, 0.312422]),
        (1.0, 30.0, Alternating, 0.5083325618141193055, [0.793989, 0.039274, 0.820825]),
        (1.0, 1e3, Alternating, 0.5002499999791666688, [0.935879, 0.005549, 0.896336]),
        (2.0, 1e3, Plain, 500.5001666665555556, [0.289750, 0.008557, 0.290903]),
    ];
    for (step, s, signs, want, errors) in cases {
        for (rtol, max_terms) in [(1e-9, 4096), (1e-3, 1 << 20), (1e-6, 1 << 20)] {
            let o = SumOptions { rtol, max_terms, ..Default::default() };
            let g = |d: f64| (-d / s).exp();
            let r = [
                nsum(|x| g(x - a), a, INF, step, signs, &o, &mut no).unwrap(),
                nsum(|x| g((c - x) * step / 1.5), -INF, c, 1.5, signs, &o, &mut no).unwrap(),
                nsum(|x| g((a - x) + n * step), a, a + n * step, step, signs, &o, &mut no).unwrap(),
            ];
            for (r, error) in r.iter().zip(errors) {
                assert!((r.value - want).abs() <= 1.0001 * r.error && r.status.success() == (r.error <= rtol * r.value), "{step} {s} {signs:?}: {r:?}");
                assert!(max_terms > 4096 || (r.error / error - 1.0).abs() < 1e-3 && !r.status.success(), "{step} {s} {signs:?}: {r:?}");
            }
        }
    }
}

/// All x_k moved down by 1/2, f falling from one end and rising to the other: what the two ends give cancels, in the sum and in the estimate.
#[test]
fn rounded_terms_at_both_ends() {
    let (a, n) = (4503599627370495.5, 4_000_000.0);
    let f = |x: f64| (-(x - a) / 1e3).exp() + (-((a - x) + n) / 1e3).exp();
    let r = nsum(f, a, a + n, 2.0, Plain, &SumOptions { rtol: 2e-5, ..Default::default() }, &mut no).unwrap();
    // twice the sum of e^(-k/500); the estimate: the root of 2 times the sum of (1/500 e^(-k/500)/4)^2, or 0.0112, and what the ends add
    assert!(r.status.success() && (r.value - 1001.0003333331111111).abs() <= r.error && r.error < 0.014, "{r:?}");
}

/// The same with terms given by logarithms, and with many at once.
#[test]
fn rounded_terms_in_the_other_calls() {
    let (a, want) = (4503599627370495.5, 0.5083325618141193055f64);
    let o = SumOptions { max_terms: 4096, ..Default::default() };
    let r = nsum_log(|x| Log { ln_abs: -(x - a) / 30.0 - 1000.0, sign: 1.0 }, a, INF, 1.0, Alternating, &SumOptions { atol: -INF, rtol: -20.0, ..o }, &mut no).unwrap();
    assert!(r.status == Status::Roundoff && (r.error + 1000.0 - 0.793989f64.ln()).abs() < 1e-3 && ((r.value.ln_abs + 1000.0).exp() - want).abs() < (r.error + 1000.0).exp(), "{r:?}");
    let r = nsum_many(&mut |x, _, y| { for k in 0..x.len() { y[k] = (-(x[k] - a) / 30.0).exp(); } Ok(()) }, &[a; 2], &[INF, a + 2000.0], &[1.0; 2], Alternating, &o, &mut no).unwrap();
    assert!(r.iter().all(|r| r.status == Status::Roundoff && (r.error / 0.793989 - 1.0).abs() < 1e-3 && (r.value - want).abs() < r.error), "{r:?}");
}

/// Sums of one to four terms, by hand: the points a, a + 1.5, a + 3, a + 4.5 are asked at a, a + 1, a + 3, a + 5. The estimate has the shifts e f' with their signs, the root
/// of the sum of the (e g)^2, g the steepest slope beside the term, and the e^2 |f''|/2.
#[test]
fn rounded_terms_in_short_sums() {
    let a = 4503599627370497.0;
    let line = |d: f64| 7.0 * d;
    for (b, f, value, first, spread, second) in [
        // 7 (x - a): the middle of three terms moved down by 1/2; one term; the last of two; the first and last of four up and down
        (a + 3.0, line as fn(f64) -> f64, 28.0, 3.5, 3.5, 0.0),
        (a + 1.0, line, 0.0, 0.0, 0.0, 0.0),
        (a + 2.0, line, 7.0, 3.5, 3.5, 0.0),
        (a + 5.0, line, 63.0, 0.0, 3.5 * 2f64.sqrt(), 0.0),
        // two terms say nothing about f' (1/3 of a step times the two sizes)
        (a + 2.0, |d| (d - 0.5).abs() * 12.0, 12.0, 0.0, 4.0, 0.0),
        (a + 2.0, |d| 100.0 + 9.0 * d, 209.0, 4.5, 209.0 / 3.0, 0.0),
        // d^2 at 0, 1, 3: 1/2 of the slope 2 there (4 beside it), and 1/4; at 0, 1, 3, 5: and -1/2 of the slope 10 at the end, and 1/4
        (a + 3.0, |d| d * d, 10.0, 1.0, 2.0, 0.25),
        (a + 5.0, |d| d * d, 35.0, 4.0, 29f64.sqrt(), 0.5),
        // (d - 4)^2: 9 and 1 beside, slopes -7 and -4 at 1; at 5 the slope is 2, but -4 between 1 and 3
        (a + 5.0, |d| (d - 4.0) * (d - 4.0), 27.0, 4.0, (3.5f64 * 3.5 + 4.0).sqrt(), 0.5),
    ] {
        let r = nsum(|x| f(x - a), a, b, 1.5, Plain, &SumOptions::default(), &mut no).unwrap();
        assert!(r.value == value && (r.error - first - spread - second).abs() < 1e-12, "{b}: {r:?}");
    }
    // the points a, a + 1, a + 2, a + 3 from a half on, asked at a, a + 1/2, a + 5/2 and that once more: the line gives 7 (1/2 - 1/2 + 1/2), the last term by the ones before
    // the last two; and where the two meet f'' is taken as if they were a step apart: 1/8 of 14
    let a = 4503599627370495.5;
    let r = nsum(|x| 7.0 * (x - a), a, a + 3.5, 1.0, Plain, &SumOptions::default(), &mut no).unwrap();
    assert!(r.value == 38.5 && (r.error - 3.5 - 3.5 * 3f64.sqrt() - 1.75).abs() < 1e-12, "{r:?}");
}

/// Short sums of smooth f at ordinary limits, where the shifts of the terms happen to cancel in the estimate to first order, or the slope at an end is not that of the chord:
/// a reviewer's, all `Converged` before. The sums over the exact points by tools/exact_points.py (mpmath, 40 digits).
#[test]
fn short_sums_of_smooth_f() {
    let cases: [(fn(f64) -> f64, f64, f64, f64, u64, Signs, f64); 6] = [
        (|d| d.cos(), 560266608.0, 0.0, 0.3, 17, Plain, -3.729642995385146956),
        (|d| (-d * d / 2.0).exp(), 571631145.0, 571631146.3, 1.1, 9, Plain, 2.220405364407869059),
        (|d| d.cos().powi(2), 8584263.0, 0.0, 1.1, 17, Alternating, -0.4563945297391629081),
        (|d| d.sin(), 6283515.0, 0.0, 1.1, 12, Alternating, 0.3354966117357167617),
        (|d| 1.0 / (1.0 + d * d), 96106490.0, 96106490.3, 0.6, 2, Plain, 1.834862385321100919),
        (|d| d * d, 79467607.0, 79467607.1, 0.05, 3, Alternating, 0.007499999403953588051),
    ];
    for (f, a, c, step, n, signs, want) in cases {
        let r = nsum(|x| f(x - c), a, a + (n as f64 - 0.5) * step, step, signs, &SumOptions::default(), &mut no).unwrap();
        let off = (r.value - want).abs();
        assert!(r.status == Status::Roundoff && r.evaluations == n && off > 1e-10 * want.abs() && off < r.error && r.error < 1e-6, "{a}: {r:?}");
    }
    // where no x_k is rounded, or f is flat, short sums are what they were
    let r = go(|x| (-(x - 1e8)).exp(), 1e8, 1e8 + 1.0, 0.5, Plain);
    assert!(r.status.success() && r.error == f64::EPSILON * r.value, "{r:?}");
    let r = go(|_| 3.0, 1e8, 1e8 + 0.95, 0.1, Plain);
    assert!(r.status.success() && r.value == 30.0 && r.error == f64::EPSILON * 30.0, "{r:?}");
}

/// Terms with signs that die away (below 2^-60 of the sum) and something behind them: the second look and the limit of f are asked for there too. Closed forms by
/// tools/exact_points.py.
#[test]
fn behind_terms_that_died_away() {
    let near = |r: &Outcome<f64>, want: f64| (r.value - want).abs() < 1e-14;
    let r = go(|x| (-x).exp() + if x >= 5000.0 { 1.0 / x } else { 0.0 }, 0.0, INF, 1.0, Alternating);
    assert!(r.status.success() && near(&r, 0.7311585886300046793), "{r:?}");
    let r = go(|x| (-x).exp() + if x >= 5000.0 { (-(x - 5000.0) / 1e4).exp() } else { 0.0 }, 0.0, INF, 1.0, Alternating);
    assert!(r.status.success() && near(&r, 1.231083578629984046), "{r:?}");
    // f goes to 1: no sum, at any tolerance
    for rtol in [1e-3, 1e-12] {
        let o = SumOptions { rtol, ..Default::default() };
        let r = nsum(|x| (-x).exp() + 1.0 / (1.0 + (-(x - 5e4) / 300.0).exp()), 0.0, INF, 1.0, Alternating, &o, &mut no).unwrap();
        assert!(r.status == Status::Ends && r.error > 0.9, "{r:?}");
    }
    let r = go(|x| (-x).exp() + if x >= 5000.0 { 1.0 } else { 0.0 }, 0.0, 3e7, 1.0, Alternating);
    assert!(r.status == Status::Mismatch && (r.value - 1.731058578630004879).abs() < 1.1 * r.error, "{r:?}");
    let line = |x: f64| (-x.abs()).exp() + if x >= 5000.0 { 5000.0 / x } else { 0.0 };
    let r = nsum(line, -INF, INF, 1.0, Alternating, &SumOptions { rtol: 1e-3, ..Default::default() }, &mut no).unwrap();
    assert!(r.status.success() && (r.value - 0.9621671572590097586).abs() < 1e-3 * r.value, "{r:?}");
    // f that isn't finite far out counts as 0 there, as without signs: x^3/(e^x - 1) is inf/inf from 710 on or NaN from 10^103 on; 2^x/x! = 0 up to 1023
    let f = |x: f64| if x == 0.0 { 0.0 } else { x * x * x / x.exp_m1() };
    let all = (1..200).rev().map(|k| if k % 2 == 1 { -f(k as f64) } else { f(k as f64) }).sum::<f64>();
    let r = go(f, 0.0, INF, 1.0, Alternating);
    assert!(r.status.success() && near(&r, all), "{r:?} {all}");
    for from in [1e4, 1e20, 1e40] {
        let r = nsum(|x| if x > from { f64::NAN } else { (-x).exp() }, 0.0, INF, 1.0, Alternating, &SumOptions { max_terms: 1024, ..Default::default() }, &mut no).unwrap();
        assert!(r.status.success() && near(&r, 0.7310585786300048793), "{from}: {r:?}");
        // (also if the last ones before that are larger than those before them)
        let r = nsum(|x| if x > from { f64::NAN } else if x > from / 2.0 { 1e-25 } else { (-x).exp() }, 0.0, INF, 1.0, Alternating, &SumOptions { max_terms: 1024, ..Default::default() }, &mut no).unwrap();
        assert!(r.status.success() && near(&r, 0.7310585786300048793), "{from}: {r:?}");
        // but not behind terms that count
        let r = go(|x| if x > from { f64::NAN } else { 1.0 / (x + 1.0) }, 0.0, INF, 1.0, Alternating);
        assert!(matches!(r.status, Status::NotFinite(x) if x > from), "{from}: {r:?}");
    }
}

/// The terms next to the junction, which the formula for the rest takes with weights, are moved too: a peak there, all x_k moved down by 1/2. The sum is (32 pi)^(1/2) to
/// 10^-130 (Poisson's formula); the estimate as it was when it was checked against that.
#[test]
fn rounded_terms_at_the_junction() {
    let a = 4503599627370495.5;
    let o = SumOptions { max_terms: 128, ..Default::default() };
    let r = nsum(|x| (-((x - a) / 2.0 - 134.0).powi(2) / 32.0).exp(), a, INF, 2.0, Plain, &o, &mut no).unwrap();
    assert!(r.status == Status::Roundoff && (r.value - 10.026513098524001).abs() < r.error && (r.error / 1.307046 - 1.0).abs() < 1e-3, "{r:?}");
}

/// Values that differ by more than the largest f64, in a group of the rest that begins with exact x_k: a status and an estimate, no panic, and the series beside it is kept.
#[test]
fn values_further_apart_than_the_largest_f64() {
    let f = |x: f64| if x < 100600.0 { 1.0 / x } else { 1.7e308 * x.cos() };
    for (a, max_terms) in [(100000.3, 128), (100000.7, 128), (100000.3, 512), (100000.1, 128)] {
        let o = SumOptions { max_terms, ..Default::default() };
        let r = nsum(f, a, INF, 1.0, Alternating, &o, &mut no).unwrap();
        assert!(r.status == Status::Ends && r.value.is_finite() && r.error > 1e300, "{a}: {r:?}");
        let mut g = |x: &[f64], i: &[usize], y: &mut [f64]| { for k in 0..x.len() { y[k] = if i[k] == 0 { f(x[k]) } else { (-x[k]).exp2() }; } Ok(()) };
        let r = nsum_many(&mut g, &[a, 0.0], &[INF; 2], &[1.0; 2], Alternating, &o, &mut no).unwrap();
        assert!(r[0].status == Status::Ends && r[1].status.success() && (r[1].value - 2.0 / 3.0).abs() < 1e-15, "{a}: {r:?}");
    }
    // the same where all terms are added: f' has no number there
    let r = go(|x| if (x / 0.1).round() % 2.0 == 0.0 { 1.7e308 } else { -1.7e308 }, 1e6, 1e6 + 0.95, 0.1, Plain);
    assert!(r.status == Status::Roundoff && !r.error.is_nan(), "{r:?}");
}

/// Without signs, and a step of two units: from 2^52 on every x_k = 2^52 - 1/2 + 2 k is moved down by 1/2, the integral knows nothing of it, and the estimate has to.
#[test]
fn all_terms_moved_one_way() {
    let (a, b) = (4503599627370495.5, 4503599629370495.0);
    let f = |x: f64| (-(x - a) / 2e5).exp();
    let want = one_by_one(|d| (-d / 2e5).exp(), 999_999, 2.0, Plain);
    // (max_terms 2^20: all terms are added)
    for max_terms in [1024, 1 << 20] {
        let r = nsum(f, a, b, 2.0, Plain, &SumOptions { max_terms, rtol: 1e-5, ..Default::default() }, &mut no).unwrap();
        assert!(r.status.success() && r.error > 0.249 && r.error < 0.4 && (r.value - want).abs() <= 1.0001 * r.error, "{r:?} {want}");
        assert!(max_terms == 1024 || (r.value - want).abs() > 0.99 * r.error, "{r:?} {want}");
    }
}

/// Random sums of this kind, and the x_k exact in a quarter of them: every `Converged` is right to 10 times the larger of estimate and tolerance, and it is still said.
#[test]
fn rounded_terms_at_random() {
    // (random numbers as in examples/families.rs)
    let mut s = 5u64;
    let mut next = || { s = s.wrapping_mul(0x9e3779b97f4a7c15).wrapping_add(1); (s >> 11) as f64 / 9007199254740992.0 };
    let (mut good, mut wrong) = ([0; 4], Vec::new());
    for trial in 0..160 {
        let e = 2f64.powi(51 + (next() * 5.0) as i32);
        let u = e - e.next_down();
        // from an odd number of units below 2^e with a step of an odd number of those above it: all x_k there are half way between two f64; halves; any; exact
        let r = 100f64.powf(next());
        let (a, step) = match trial % 4 {
            0 => (e - (2.0 * (next() * 1e3).round() + 1.0) * u, 2.0 * u * (2.0 * (r / 4.0).floor() + 1.0)),
            1 => (e + (next() * 1e6).round() * 2.0 * u, u * ((2.0 * r).round() + 1.0)),
            2 => (e - (next() * 1e6).round() * u, 2.0 * u * r),
            _ => (e - (next() * 1e6).round() * 64.0 * u, 4.0 * u * r.round()),
        };
        let n = (2e3 * 20f64.powf(next())).round();
        let (scale, which) = (n * step * 10f64.powf(2.0 * next() - 1.5), trial / 4 % 5);
        // (f at a + d; a third of them falls to nothing among the terms added)
        let fast = if trial % 12 < 4 { 300.0 } else { 0.0 };
        let g = |d: f64| {
            let v = d / scale;
            (-fast * d / (n * step)).exp() * match which { 0 => (-v).exp(), 1 => 1.0 + v, 2 => 1.0 / (1.0 + d / a), 3 => 1.0 + 5.0 * (-(v - 0.4).powi(2) * 20.0).exp(), _ => 1.0 / (2.0 + v).ln() }
        };
        let f = |x: f64| g(x - a);
        let b = a + n * step;
        for signs in [Plain, Alternating] {
            let want = one_by_one(g, ((b - a) / step).floor() as u64, step, signs);
            for (max_terms, rtol) in [(200, 1e-3), (200, 1e-5), (1024, 1e-3), (1024, 1e-7), (1024, 1e-9), (1 << 20, 1e-3), (1 << 20, 1e-7)] {
                let r = nsum(f, a, b, step, signs, &SumOptions { max_terms, rtol, ..Default::default() }, &mut no).unwrap();
                if r.status.success() {
                    good[trial % 4] += 1;
                    // (and the rounding of the values of f, which with signs may be all there is)
                    if (r.value - want).abs() > 10.0 * r.error.max(rtol * want.abs()) + f64::EPSILON * n * want.abs().max(1.0) {
                        wrong.push((a, step, n, which, signs, max_terms, rtol, r.value, want));
                    }
                }
            }
        }
    }
    assert!(wrong.is_empty(), "{} of {good:?}: {wrong:?}", wrong.len());
    assert!(good.iter().all(|g| *g > 100), "{good:?}");
}

/// Where a and the step are multiples of the unit in the last place of the largest x, no x_k is rounded, and nothing is added for it: values and estimates by their bits,
/// and the same as those of the version before.
#[test]
fn exact_terms_as_before() {
    let o = SumOptions { max_terms: 1024, rtol: 1e-7, ..Default::default() };
    // (2^e + k, step; the three f with and without signs)
    let cases: [(i32, f64, f64, [(u64, u64); 6]); 4] = [
        (50, 3.0, 4.0, [(0x40dc_4093_0b25_8ab8, 0x3f53_6ee1_61bc_1c24), (0x4108_6a10_0000_0000, 0x3dd8_56a6_d876_5e26), (0x40c4_b86e_a0aa_92d5, 0x3f63_66d8_2cec_cf53), (0x3fe0_922f_befe_375f, 0x3d89_0b0b_7b5c_5fe0), (0x4000_0000_0000_0000, 0x3d60_d80e_0000_0004), (0x3fe0_77fb_a9b6_a40b, 0x3d86_59ed_3801_8aaf)]),
        (52, 1.0, 12.0, [(0x40dc_4093_17d0_f74f, 0x3f67_a5b9_5b83_0974), (0x4108_6a10_0000_0000, 0x3dde_3923_2ae5_6034), (0x40c4_b86e_c02c_6979, 0x3f6c_3287_998f_2fe9), (0x3fe0_922f_befe_375f, 0x3d89_0b0b_7b5c_5fe0), (0x4000_0000_0000_0000, 0x3d60_d80e_0000_0004), (0x3fe0_77fb_a9b6_a40b, 0x3d86_59ed_3801_8aaf)]),
        (54, 8.0, 100.0, [(0x40dc_4093_1353_7777, 0x3f56_f1dd_547d_c83f), (0x4108_6a10_0000_0000, 0x3dd9_e9d0_fd47_86e2), (0x40c4_b86e_acc3_2d92, 0x3f3d_21a4_d988_db94), (0x3fe0_922f_befe_375f, 0x3d89_0b0b_7b5c_5fe0), (0x4000_0000_0000_0000, 0x3d60_d80e_0000_0004), (0x3fe0_77fb_a9b6_a40b, 0x3d86_59ed_3801_8aaf)]),
        (20, 0.5, 0.25, [(0x40dc_4093_1313_404d, 0x3ddc_3adf_23f7_a4e4), (0x4108_6a10_0000_0000, 0x3dd8_4a0a_1f73_9b68), (0x40c4_b86e_ae25_a2ff, 0x3e5c_2128_f129_4a20), (0x3fe0_922f_befe_375f, 0x3d89_0b0b_7b5c_5fe0), (0x4000_0000_0000_0000, 0x3d60_d80e_0000_0004), (0x3fe0_77fb_a9b6_a40b, 0x3d86_59ed_3801_8aaf)]),
    ];
    for (e, k, step, want) in cases {
        let a = 2f64.powi(e) + k;
        for (i, want) in want.iter().enumerate() {
            let f = |x: f64| match i % 3 { 0 => (-(x - a) / (3e4 * step)).exp(), 1 => 1.0 + (x - a) / step / 5e4, _ => 1.0 / (1.0 + (x - a) / step / 3e3) };
            let r = nsum(f, a, a + 1e5 * step, step, if i < 3 { Plain } else { Alternating }, &o, &mut no).unwrap();
            // (exp is the machine's: a unit or two in the last place may differ there)
            let near = |x: f64, y: u64| i % 3 == 0 && (x / f64::from_bits(y) - 1.0).abs() < 1e-15;
            assert!((r.value.to_bits() == want.0 || near(r.value, want.0)) && (r.error.to_bits() == want.1 || i % 3 == 0 && (r.error / f64::from_bits(want.1) - 1.0).abs() < 1e-3), "2^{e} + {k}, {i}: {r:?}");
        }
    }
}
