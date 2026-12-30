//! Integrals with closed forms, against balls; the statuses; what the splitting, the far look and the tolerances must do.
use quad_check::{against, convex_integral, Claim, PREC};
use quad_tanhsinh::*;
use sagebrush_ball::{pi, Ball};

const INF: f64 = f64::INFINITY;
fn no() -> bool {
    false
}
fn go(f: impl FnMut(f64) -> f64, a: f64, b: f64) -> Outcome<f64> {
    tanhsinh(f, a, b, &Options::default(), &mut no).unwrap()
}
fn with(f: impl FnMut(f64) -> f64, a: f64, b: f64, o: Options) -> Outcome<f64> {
    tanhsinh(f, a, b, &o, &mut no).unwrap()
}
fn i(x: i64) -> Ball {
    Ball::from_i64(x)
}
fn q(a: i64, b: i64) -> Ball {
    i(a).div_i64(b, PREC)
}
fn claim(r: &Outcome<f64>, o: &Options) -> Claim {
    Claim { value: r.value, error: r.error, converged: r.status.success().then_some((o.atol, o.rtol)) }
}
/// Converged, and right to 4 times the estimate and a unit in the last place.
fn right(name: &str, r: Outcome<f64>, truth: &Ball) {
    within(name, r, truth, 1e-50)
}
/// The same with a true value known to `wide` times itself.
fn within(name: &str, r: Outcome<f64>, truth: &Ball, wide: f64) {
    assert_eq!(r.status, Status::Converged, "{name}: {r:?}");
    if let Err(e) = against(&claim(&r, &Options::default()), truth, 4.0, wide) {
        panic!("{name}: {r:?}: {e}");
    }
}

#[test]
fn closed_forms() {
    let root_pi = pi(PREC).sqrt(PREC).unwrap();
    let e = |x: i64| i(x).exp(PREC).unwrap();
    right("exp", go(|x| x.exp(), 0.0, 1.0), &e(1).sub(&i(1), PREC));
    right("exp backwards", go(|x| x.exp(), 1.0, 0.0), &i(1).sub(&e(1), PREC));
    right("ln(x)/sqrt(x)", go(|x| x.ln() / x.sqrt(), 0.0, 1.0), &i(-4));
    right("ln(x)^2", go(|x| x.ln() * x.ln(), 0.0, 1.0), &i(2));
    right("x ln(1+x)", go(|x| x * x.ln_1p(), 0.0, 1.0), &q(1, 4));
    right("sqrt(x) ln x", go(|x| x.sqrt() * x.ln(), 0.0, 1.0), &q(-4, 9));
    right("x^-0.75", go(|x| x.powf(-0.75), 0.0, 1.0), &i(4));
    right("x^-0.75, 0..16", go(|x| x.powf(-0.75), 0.0, 16.0), &i(8));
    right("1/sqrt|x|", go(|x| 1.0 / x.abs().sqrt(), -1.0, 4.0), &i(6));
    right("exp(-x^2), line", go(|x| (-x * x).exp(), -INF, INF), &root_pi);
    right("the same backwards", go(|x| (-x * x).exp(), INF, -INF), &root_pi.neg());
    right("1/(1+x^2)", go(|x| 1.0 / (1.0 + x * x), -INF, INF), &pi(PREC));
    right("1/(1+x^2), 1..inf", go(|x| 1.0 / (1.0 + x * x), 1.0, INF), &pi(PREC).mul_2exp(-2));
    right("1/(1+x^2), -inf..-1", go(|x| 1.0 / (1.0 + x * x), -INF, -1.0), &pi(PREC).mul_2exp(-2));
    right("exp(-x) cos x", go(|x| (-x).exp() * x.cos(), 0.0, INF), &q(1, 2));
    right("exp(-x)/sqrt(x)", go(|x| (-x).exp() / x.sqrt(), 0.0, INF), &root_pi);
    right("x^2 exp(-x), overflowing to NaN", go(|x| x * x * (-x).exp(), 0.0, INF), &i(2));
    right("1, over 1e200", go(|_| 1.0, 0.0, 1e200), &Ball::from_f64_exact(1e200).unwrap());
    right("x^-2, 1e-150..inf", go(|x| 1.0 / (x * x), 2f64.powi(-300), INF), &i(1).mul_2exp(300));
    // a second method: midpoints and trapezes in balls
    let r = go(|x| (x * x).exp(), -1.0, 2.0);
    let truth = convex_integral(&|x| x.sqr(PREC).exp(PREC), -1.0, 2.0, 3000).unwrap();
    within("exp(x^2), -1..2", r, &truth, 1e-5);
}

#[test]
fn zero_is_a_split_point() {
    // SciPy misses these peaks: they are narrow for the interval, but not next to 0
    let root_pi = pi(PREC).sqrt(PREC).unwrap();
    for (a, b) in [(-INF, 1000.0), (-1000.0, 1000.0), (-1000.0, 700.0), (-1e6, 1e8), (-3.0e9, INF)] {
        right("exp(-x^2)", go(|x| (-x * x).exp(), a, b), &root_pi);
    }
    // sums that cancel by symmetry are no evidence
    for (a, b) in [(-1.0, 1.0), (-1.0, 2.0), (-INF, INF)] {
        let r = go(|x| 1.0 / x, a, b);
        assert!(!r.status.success(), "1/x on {a}..{b}: {r:?}");
    }
    // without it
    let o = Options { split: vec![], ..Default::default() };
    assert!((with(|x| (-x * x).exp(), -1000.0, 700.0, o.clone()).value - 1.7724538509055159).abs() > 1e-3);
    assert!(with(|x| x.exp(), -1.0, 1.0, o).evaluations < go(|x| x.exp(), -1.0, 1.0).evaluations * 2 / 3);
}

#[test]
fn the_caller_names_the_places() {
    // a peak that is missed without a word (this is what SPEC.md says at its top), and found with a split point there
    let f = |x: f64| 1.0 + (-((x - 0.3) / 1e-4).powi(2)).exp();
    let truth = 1.0 + 1e-4 * std::f64::consts::PI.sqrt();
    let r = go(f, 0.0, 1.0);
    assert!(r.status.success() && (r.value - 1.0).abs() < 1e-12, "{r:?}");
    let o = Options { split: vec![0.3], ..Default::default() };
    let r = with(f, 0.0, 1.0, o);
    assert!(r.status.success() && (r.value - truth).abs() < 1e-14, "{r:?}");
    // kinks and jumps, points in any order, outside, twice, and at the limits
    let f = |x: f64| (x - 0.3).abs() + if x > 0.7 { 1.0 } else { 0.0 };
    let o = Options { split: vec![0.7, 7.0, 0.3, 0.0, 1.0, 0.3, INF, -INF, -1.0], ..Default::default() };
    let r = with(f, 0.0, 1.0, o);
    assert!(r.status.success() && (r.value - 0.59).abs() < 1e-15, "{r:?}");
    assert_eq!(go(f, 0.0, 1.0).status, Status::Slow);
    // two of them 10^-6 apart are both used: a jump up and down again; 10^-13 apart, the second is left out
    let f = |x: f64| if x > 0.3 && x < 0.3 + 1e-6 { 1.0 } else { 0.0 };
    let r = with(f, 0.0, 1.0, Options { split: vec![0.3, 0.3 + 1e-6], ..Default::default() });
    assert!(r.status.success() && (r.value / 1e-6 - 1.0).abs() < 1e-10, "{r:?}");
    let two = |split: Vec<f64>| with(|x| x, 0.0, 1.0, Options { split, ..Default::default() });
    assert_eq!(two(vec![0.3, 0.3 + 1e-13]), two(vec![0.3]));
    // a point next to a limit is no piece of its own
    let o = Options { split: vec![1.0f64.next_up(), 2.0, 3.0f64.next_down()], ..Default::default() };
    let r = with(|x| x, 1.0, 3.0, o);
    assert!(r.status.success() && r.value == 4.0, "{r:?}");
    let r = go(|x| x.exp(), -1e-320, 1.0);
    assert!(r.status.success() && (r.value - 1.718281828459045).abs() < 1e-15, "{r:?}");
}

#[test]
fn min_level_finds_narrower_ones() {
    let f = |x: f64| 1.0 + (-((x - 0.3) / 1e-3).powi(2)).exp();
    let truth = 1.0 + 1e-3 * std::f64::consts::PI.sqrt();
    let level = |min_level: u32| (with(f, 0.0, 1.0, Options { min_level, ..Default::default() }).value - truth).abs();
    assert!(level(3) > 1e-3 && level(7) < 1e-12);
    // the default is 5
    assert_eq!(go(f, 0.0, 1.0), with(f, 0.0, 1.0, Options { min_level: 5, ..Default::default() }));
}

#[test]
fn divergent_or_too_slow() {
    let list: [(&str, fn(f64) -> f64, f64, f64); 11] = [
        ("1/x, 0..1", |x| 1.0 / x, 0.0, 1.0),
        ("x^-1.01, 0..1", |x| x.powf(-1.01), 0.0, 1.0),
        ("1/x, 1..inf", |x| 1.0 / x, 1.0, INF),
        ("1", |_| 1.0, 0.0, INF),
        ("x/(1+x^2): 0 beyond 1e154", |x| x / (1.0 + x * x), 0.0, INF),
        ("the same, negative side", |x| x / (1.0 + x * x), -INF, 0.0),
        ("x^8/(1+x^9): x^9 is infinite beyond 2e34", |x| if x < 1e34 { x.powi(8) / (1.0 + x.powi(9)) } else { 0.0 }, 0.0, INF),
        ("1/(x ln x)", |x| 1.0 / (x * x.ln()), 2.0, INF),
        ("sin(x)/x", |x| x.sin() / x, 0.0, INF),
        ("sin x", |x| x.sin(), 0.0, INF),
        ("x^-1.01, 1..inf (it is 100: too slow)", |x| x.powf(-1.01), 1.0, INF),
    ];
    for (name, f, a, b) in list {
        for rtol in [1e-2, 1e-3, 1e-6, 1e-12] {
            if name.ends_with("slow)") && rtol == 1e-2 {
                continue;
            }
            let r = with(f, a, b, Options { rtol, ..Default::default() });
            assert!(!r.status.success(), "{name}, {rtol}: {r:?}");
            // (x^-1.01 is infinite in f64 at the smallest x)
            if name == "x^-1.01, 0..1" {
                assert!(matches!(r.status, Status::NotFinite(x) if x < 1e-300), "{r:?}");
            } else if name != "sin x" {
                assert_eq!(r.status, Status::Ends, "{name}, {rtol}: {r:?}");
            }
        }
    }
    // each side of the whole line for itself: the left one breaks off at 1e154, the right one goes on
    let o = Options { split: vec![], rtol: 1e-2, ..Default::default() };
    let r = with(|x| if x < 0.0 { x / (1.0 + x * x) } else { (1.0 + x).powf(-1.5) }, -INF, INF, o);
    assert_eq!(r.status, Status::Ends, "{r:?}");
    // but slow ones that converge pass at loose tolerances, and an f that is 0 from some point on is no break
    let r = with(|x| (1.0 + x * x).powf(-0.6), 0.0, INF, Options { rtol: 1e-9, ..Default::default() });
    assert!(r.status.success() && (r.value / 5.66154348760788 - 1.0).abs() < 1e-9, "{r:?}");
}

#[test]
fn cancelling_pieces() {
    // each half is about 1/2, the total 1e-6; at a loose rtol the halves have to be done again
    let f = |x: f64| x + 5e-7 + (40.0 * x).sin();
    let o = Options { rtol: 1e-3, min_level: 3, ..Default::default() };
    let r = with(f, -1.0, 1.0, o.clone());
    assert!(r.status.success() && (r.value - 1e-6).abs() < 2e-9, "{r:?}");
    // 0 has no relative error: atol, or Roundoff
    let r = go(|x| x, -1.0, 1.0);
    assert!(r.value == 0.0 && r.status == Status::Roundoff && r.error > 1e-17 && r.error < 1e-14, "{r:?}");
    assert!(with(|x| x, -1.0, 1.0, Options { atol: 1e-14, ..o }).status.success());
}

#[test]
fn tolerances() {
    let f = |x: f64| 1.0 / (1e-4 + x * x);
    let truth = 200.0 * 100f64.atan();
    let mut last = u64::MAX;
    for rtol in [1e-13, 1e-5, 1e-2] {
        let o = Options { rtol, split: vec![], min_level: 3, ..Default::default() };
        let r = with(f, -1.0, 1.0, o.clone());
        assert!(r.status.success() && r.error <= rtol * r.value && (r.value - truth).abs() <= 2.0 * rtol * truth && r.evaluations <= last, "{rtol}: {r:?}");
        last = r.evaluations - 1000;
        // atol alone
        let s = with(f, -1.0, 1.0, Options { atol: rtol * truth, rtol: 0.0, ..o });
        assert!(s.status.success() && s.error <= rtol * truth, "{s:?}");
    }
    // atol holds for the total: a small piece of a large integral need not be done to the last digit
    let kink = |x: f64| if x < 0.0 { 1e-9 * (x + 0.3).abs() } else { x.exp() };
    let r = go(kink, -1.0, 1.0);
    assert!(r.status.success(), "{r:?}");
    let o = Options { rtol: 0.0, ..Default::default() };
    assert_eq!(with(|x| x.exp(), 0.0, 1.0, o).status, Status::Roundoff);
    let o = Options { max_level: 5, ..Default::default() };
    assert_eq!(with(f, -1.0, 1.0, Options { split: vec![], ..o }).status, Status::Limit);
}

#[test]
fn ends_need_distances() {
    let f = |p: &At| {
        if p.end == 0.0 {
            return 1.0 / (1.0 - p.x * p.x).sqrt();
        }
        assert!(p.offset != 0.0 && (p.offset < 0.0) == (p.end == 1.0) && (p.end + p.offset - p.x).abs() < 1e-16);
        1.0 / (p.offset.abs() * (2.0 - p.offset.abs())).sqrt()
    };
    let r = tanhsinh_ends(f, -1.0, 1.0, &Options::default(), &mut no).unwrap();
    right("1/sqrt(1-x^2) with distances", r, &pi(PREC));
    // with x alone half of the digits are lost, and the estimate says so
    let r = go(|x| 1.0 / (1.0 - x * x).sqrt(), -1.0, 1.0);
    let off = (r.value - std::f64::consts::PI).abs();
    assert!(r.status == Status::Ends && off > 1e-9 && off < r.error && r.error < 1e-7, "{r:?}");
    // one infinite limit; the whole line without a split point
    let r = tanhsinh_ends(|p| { assert!(p.end == 5.0 && p.offset > 0.0); (-p.offset).exp() / p.offset.sqrt() }, 5.0, INF, &Options::default(), &mut no).unwrap();
    right("exp(-y)/sqrt(y), y = x - 5", r, &pi(PREC).sqrt(PREC).unwrap());
    let o = Options { split: vec![], ..Default::default() };
    let r = tanhsinh_ends(|p| { assert!(p.end == 0.0 && p.offset == p.x); (-p.x * p.x).exp() }, -INF, INF, &o, &mut no).unwrap();
    right("exp(-x^2)", r, &pi(PREC).sqrt(PREC).unwrap());
}

#[test]
fn complex_values() {
    let r = tanhsinh_complex(|x| Complex { re: x.cos(), im: x.sin() }, 0.0, 1.0, &Options::default(), &mut no).unwrap();
    assert!(r.status.success() && (r.value.re - 1f64.sin()).abs() < 1e-15 && (r.value.im - (1.0 - 1f64.cos())).abs() < 1e-15, "{r:?}");
    // two pieces, backwards
    let r = tanhsinh_complex(|x| Complex { re: 1.0, im: x }, 2.0, -1.0, &Options::default(), &mut no).unwrap();
    assert!(r.status.success() && (r.value.re + 3.0).abs() < 1e-15 && (r.value.im + 1.5).abs() < 1e-15, "{r:?}");
}

#[test]
fn logarithms() {
    let o = Options { atol: f64::NEG_INFINITY, rtol: (1e-12f64).ln(), ..Default::default() };
    let root = std::f64::consts::PI.sqrt().ln();
    for top in [0.0, 5000.0, -5000.0] {
        let r = tanhsinh_log(|x| Log { ln_abs: top - x * x, sign: 1.0 }, -INF, INF, &o, &mut no).unwrap();
        assert!(r.status.success() && (r.value.ln_abs - (top + root)).abs() < 1e-13 + 1e-15 * top.abs() && r.value.sign == 1.0 && r.error < top - 27.0, "{top}: {r:?}");
        // the tolerance, now absolute
        let p = Options { atol: top - 10.0, rtol: f64::NEG_INFINITY, ..o.clone() };
        let r = tanhsinh_log(|x| Log { ln_abs: top - x * x, sign: -1.0 }, INF, -INF, &p, &mut no).unwrap();
        assert!(r.status.success() && r.error <= top - 10.0 && r.value.sign == 1.0 && (r.value.ln_abs - (top + root)).abs() < 1e-4, "{top}: {r:?}");
        let p = Options { atol: top - 40.0, ..p };
        assert!(!tanhsinh_log(|x| Log { ln_abs: top - x * x, sign: -1.0 }, INF, -INF, &p, &mut no).unwrap().status.success());
    }
    // both signs, and zeros
    let r = tanhsinh_log(|x: f64| Log { ln_abs: x.abs().ln(), sign: x.signum() }, -1.0, 2.0, &o, &mut no).unwrap();
    assert!(r.status.success() && (r.value.ln_abs - 1.5f64.ln()).abs() < 1e-14 && r.value.sign == 1.0, "{r:?}");
    let r = tanhsinh_log(|x: f64| Log { ln_abs: x.abs().ln(), sign: x.signum() }, -2.0, 1.0, &o, &mut no).unwrap();
    assert!(r.value.sign == -1.0, "{r:?}");
    let r = tanhsinh_log(|_| Log { ln_abs: f64::NEG_INFINITY, sign: 1.0 }, 0.0, 1.0, &o, &mut no).unwrap();
    assert!(r.status == Status::AllZero && r.value.ln_abs == f64::NEG_INFINITY && r.value.sign == 0.0, "{r:?}");
}

#[test]
fn values_outside_the_range() {
    let r = go(|_| 1.0, -1e308, 1e308);
    assert!(r.value == INF && r.status == Status::Overflow && r.status.scipy() == -3, "{r:?}");
    let r = go(|_| 1.0, -8e307, 8e307);
    assert!(r.status.success() && (r.value / 1.6e308 - 1.0).abs() < 1e-15, "{r:?}");
    // two infinite halves whose sum is not
    let r = go(|x: f64| if x > 0.0 { 1.5 } else { -1.25 } * 1.5e8, -1e300, 1e300);
    assert!(r.status.success() && (r.value / 3.75e307 - 1.0).abs() < 1e-10, "{r:?}");
    // an estimate below the least f64 is not 0
    let r = go(|x| 1e-310 * x.exp(), 0.0, 1.0);
    assert!(r.error > 0.0, "{r:?}");
}

/// f = e^s (x + d) e^(-x^2) on the line, by its logarithm: the halves cancel to d sqrt(pi) e^s and are done again.
#[test]
fn cancelling_pieces_by_logarithms() {
    let g = |s: f64, d: f64| move |x: f64| Log { ln_abs: s - x * x + (x + d).abs().ln(), sign: (x + d).signum() };
    let o = Options { atol: -INF, rtol: -39.0 * std::f64::consts::LN_2, ..Default::default() };
    // (ln_abs of size 1000 has the rounding 1e-13, and the halves are 500 times the total)
    for (s, atol, want) in [(1000.0, -INF, 993.6646096639426), (800.0, -INF, 793.6646096639426), (-1000.0, -INF, -1006.3353903360574), (0.0, -1000.0, -6.335390336057437), (0.0, -INF, -6.335390336057437)] {
        for sign in [1.0, -1.0] {
            let r = tanhsinh_log(g(s, sign * 1e-3), -INF, INF, &Options { atol, ..o.clone() }, &mut no).unwrap();
            assert!(r.status.success() && (r.value.ln_abs - want).abs() < 3e-11 && r.value.sign == sign && r.evaluations < 14_000, "{s} {atol}: {r:?}");
        }
    }
    // the same at every scale: the second round and its tolerance
    let f = |s: f64| move |x: f64| { let v = x + 5e-7 + (40.0 * x).sin(); Log { ln_abs: s + v.abs().ln(), sign: v.signum() } };
    let o = Options { rtol: 1e-3f64.ln(), min_level: 3, ..o };
    for s in [0.0, 720.0, 1000.0, 1e5, -1e5] {
        let r = tanhsinh_log(f(s), -1.0, 1.0, &o, &mut no).unwrap();
        assert!(r.status.success() && r.evaluations == 1248 && (r.value.ln_abs - s + 13.815510557964274).abs() < 1e-3, "{s}: {r:?}");
    }
    // a total too small for the digits there are: a status, no error
    let r = tanhsinh_log(|x| Log { ln_abs: 1000.0 + (x + 1e-5).abs().ln(), sign: (x + 1e-5).signum() }, -1.0, 1.0, &Options { atol: -INF, rtol: 1e-12f64.ln(), ..Default::default() }, &mut no).unwrap();
    assert!(!r.status.success() && (r.value.ln_abs - 989.1802217157709).abs() < 1e-7, "{r:?}");
    // every piece is exactly 0, or nearly: the estimate is that of f at its scale, and finite
    let mut exact = 0;
    for s in [0.0, 1000.0, 2000.0, -1000.0] {
        for ln in [true, false] {
            let f = |x: f64| { let v = if x < 1.0 { x } else { x - 2.0 }; Log { ln_abs: if ln { s + v.abs().ln() } else { s }, sign: if v == 0.0 { 0.0 } else { v.signum() } } };
            let r = tanhsinh_log(f, -1.0, 3.0, &Options { split: vec![1.0], atol: -INF, rtol: -20.0, ..Default::default() }, &mut no).unwrap();
            assert!(!r.status.success() && r.value.ln_abs < s - 25.0 && r.error < s + 1.0 && r.error > s - 40.0, "{s}: {r:?}");
            exact += usize::from(s > 0.0 && r.value.ln_abs == -INF);
        }
    }
    assert!(exact > 0);
}

#[test]
fn x_may_be_the_limit_but_no_offset_is_zero() {
    let (mut at_end, mut n) = (0, 0u64);
    let o = Options { split: vec![1.5], ..Default::default() };
    let f = |p: &At| { n += 1; at_end += usize::from(p.x == p.end); assert!(p.offset != 0.0); 1.0 / (2.0 - p.end - p.offset).sqrt() };
    let r = tanhsinh_ends(f, 1.0, 2.0, &o, &mut no).unwrap();
    assert!(r.status.success() && r.value == 2.0 && r.evaluations == n && at_end > 0, "{r:?} {at_end}");
    // with x alone: never
    tanhsinh(|x| { assert!(x > 1.0 && x < 2.0 && x != 1.5); 1.0 }, 1.0, 2.0, &o, &mut no).unwrap();
}

#[test]
fn intervals_of_subnormal_length() {
    for (a, b, want) in [(0.0, 1e-310, 1e-310), (1e-310, 3e-310, 2e-310), (1e-310, 0.0, -1e-310), (0.0, 1e-300, 1e-300), (0.0, 1e-280, 1e-280)] {
        let r = tanhsinh_ends(|p| { assert!(p.offset != 0.0 && p.x != a && p.x != b); 1.0 }, a, b, &Options::default(), &mut no).unwrap();
        assert!(r.status.success() && (r.value - want).abs() <= 1e-15 * want.abs() + 5e-324, "{a} {b}: {r:?}");
        assert_eq!(r.value, go(|_| 1.0, a, b).value);
    }
    assert_eq!(tanhsinh_ends(|_| 1.0, 0.0, 5e-324, &Options::default(), &mut no).unwrap().status, Status::Spacing);
}
