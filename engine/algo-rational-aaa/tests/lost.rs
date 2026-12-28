//! Roots of ordinary functions that round 4 left out: sums of two terms b / (1 + (x/p)^2) and their reciprocals. The
//! function b/(1+(x/p)^2) + c/(1+(x/q)^2) has the zeros +-i sqrt((b + c) / (b/q^2 + c/p^2)) and no others: multiply by
//! both denominators. Its reciprocal has its poles there.
mod common;
use aaa::{never, CleanUp, Options, C64};
use aaa_check::{check_zeros, RootReport};
use common::*;

/// n points from 0 to 1, or 10^lo to 10^hi with equally spaced exponents
fn log(lo: f64, hi: f64, n: usize) -> Vec<f64> {
    line(lo, hi, n).iter().map(|e| 10f64.powf(*e)).collect()
}

fn terms(x: &[f64], (b, p, c, q): (f64, f64, f64, f64)) -> Vec<f64> {
    x.iter().map(|x| b / (1.0 + (x / p).powi(2)) + c / (1.0 + (x / q).powi(2))).collect()
}

/// The largest relative distance from +-i y to the nearest entry, for the zeros of f or the poles of 1/f.
fn distance(x: &[f64], f: &[f64], poles: bool, y: f64, tag: &str) -> f64 {
    let f: Vec<f64> = if poles { f.iter().map(|f| 1.0 / f).collect() } else { f.to_vec() };
    let (fit, p, z) = everything(x, &f, Options::default(), tag);
    assert!(fit.converged && fit.clean_up != CleanUp::Failed, "{tag}: {:?}", fit.clean_up);
    let list: Vec<C64> = if poles { p.list.iter().map(|p| p.value).collect() } else { z.list.iter().map(|z| z.value).collect() };
    let near = |y: f64| list.iter().map(|v| v.re.hypot(v.im - y)).fold(f64::INFINITY, f64::min) / y.abs();
    near(y).max(near(-y))
}

/// The examples of the review. Expected values: the formula above, with 40 decimal digits.
#[test]
fn the_examples_of_the_review() {
    let unit = |n: usize| line(0.0, 1.0, n);
    for (tag, x, t, poles, y) in [
        ("20 equally spaced points", unit(20), (1.0, 0.2, 1.0, 2.0), false, 0.28143901789211674),
        ("a pole", unit(20), (1.0, 0.1, 1.0, 0.3), true, 0.13416407864998738),
        ("three decades", log(-1.0, 2.0, 100), (1.0, 1.0, 1.0, 100.0), false, 1.4141428569978354),
        // these two gave NoConvergence, the second in the clean-up too
        ("no zeros", log(-4.0, 0.0, 50), (2.9000000000000004, 0.42, 0.66, 0.0041), false, 0.004542606807178177),
        ("no poles", log(-2.0, 0.0, 200), (2.9000000000000004, 0.078, 1.1, 0.16), true, 0.11662583719547247),
    ] {
        let d = distance(&x, &terms(&x, t), poles, y, tag);
        assert!(d < 1e-9, "{tag}: {d:e}");
    }
    for m in [20, 22, 45, 53, 69, 86, 115, 120] {
        let x = unit(m);
        let d = distance(&x, &terms(&x, (1.0, 0.2, 1.0, 2.0)), false, 0.28143901789211674, "M");
        assert!(d < 1e-9, "{m}: {d:e}");
    }
}

/// Values over tens of decades: a zero that lies next to a support point, less than 1e-15 of it away. Expected: that
/// point, 10^(108/49), 10^(126/49), 10^(222/99) with 40 digits. (Round 4: 0.51, 0.89 and 0.044 away.)
#[test]
fn zeros_beside_a_support_point() {
    let planck = |x: f64| if x >= 700.0 { 0.0 } else { x.powi(3) / x.exp_m1() };
    let down = |x: f64| (-x).exp();
    type F<'a> = &'a dyn Fn(f64) -> f64;
    for (tag, x, f, zero) in [
        ("exp(-x)", log(0.0, 6.0, 50), &down as F, 159.98587196060581),
        ("x^3 / (exp x - 1)", log(0.0, 6.0, 50), &planck, 372.7593720314940),
        ("the same, three decades", log(0.0, 3.0, 100), &planck, 174.75284000076838),
    ] {
        let f: Vec<f64> = x.iter().map(|x| f(*x)).collect();
        let (_, _, z) = everything(&x, &f, Options::default(), tag);
        let d = z.list.iter().map(|z| (z.value.re - zero).hypot(z.value.im)).fold(f64::INFINITY, f64::min);
        assert!(d < 1e-12 * zero, "{tag}: {d:e}");
    }
}

/// 1400 random such functions, equally spaced and over 1 to 5 decades. (Round 4 left the pair out in 7 of 100.)
#[test]
fn no_pair_is_left_out() {
    let mut g = Rng(77);
    for it in 0..700 {
        let m = [20, 30, 50, 100, 200][g.below(5)];
        let decades = 1.0 + g.below(5) as f64;
        let (x, low) = if it % 2 == 0 { (line(0.0, 1.0, m), 1.3) } else { (log(-decades, 0.0, m), decades) };
        let p = 10f64.powf(-low * g.unit());
        // (not below the first point, where the samples hardly show the term)
        let ratio = 10f64.powf(0.3 + g.unit());
        let q = if p / ratio > 10f64.powf(-low) { p / ratio } else { p * ratio };
        let (b, c) = (10f64.powf(g.unit() - 0.5), 10f64.powf(g.unit() - 0.5));
        let y = ((b + c) / (b / q / q + c / p / p)).sqrt();
        let f = terms(&x, (b, p, c, q));
        for poles in [false, true] {
            let d = distance(&x, &f, poles, y, &format!("{it} {poles}"));
            assert!(d < 1e-3, "{it} {poles} {m} points, {b} {p} {c} {q}: {d:e}");
        }
    }
}

/// Two lists that round 4 returned, and its check/ accepted: the forms and all numbers as they were then.
#[test]
fn a_list_without_the_pair_is_refused() {
    let entry = |support: usize, offset: (f64, f64), point: f64, radius: f64| RootReport { value: (point + offset.0, offset.1), support, offset, radius, isolated: false, residue: None };
    let real = |v: [f64; 5]| v.map(|x| (x, 0.0));
    let one = (
        real([0.0, 1.0, 0.05263157894736842, 0.2631578947368421, 0.5789473684210527]),
        real([2.0, 0.8384615384615385, 1.9345411190992703, 1.349107380798849, 1.029299181557588]),
        real([-0.2983695575003692, -0.26455138096815195, 0.46336055551423727, -0.5156865857655197, 0.6002936904881777]),
        [
            entry(0, (-40156768885368.71, 0.0), 0.0, 5.999497148384822e27),
            entry(1, (1.7134463017552501, -4156036.9307551435), 1.0, 2576867.75175775),
            entry(1, (1.7134463017552501, 4156036.9307551435), 1.0, 2576867.75175775),
        ],
    );
    let two = (
        real([100.0, 0.1, 26.560877829466868, 2.1544346900318834, 75.64633275546291]),
        real([0.5000999900009999, 1.99009800990199, 0.9355164874531524, 1.1767910868235802, 0.636211241529948]),
        real([-0.6343506270285166, -0.001364899817193993, -0.18012399079344366, 0.00867920514092902, 0.7517163283950814]),
        [
            entry(1, (-2680.6607624799926, -611677674.6495357), 0.1, 22634821107048.37),
            entry(1, (-2680.6607624799926, 611677674.6495357), 0.1, 22634821107048.37),
            entry(0, (15221334648313.48, 0.0), 100.0, 9.386903585673172e26),
        ],
    );
    for (z, f, w, list) in [one, two] {
        let answer = check_zeros(&z, &f, &w, &list, 1);
        assert!(answer.as_ref().is_err_and(|e| e.contains("left out")), "{answer:?}");
        // the right list for the same form passes
        let part = |v: [(f64, f64); 5]| v.map(|v| v.0);
        let right = aaa::Rational::new(&part(z), &part(f), &part(w)).unwrap().zeros(&never).unwrap();
        assert_eq!(check_zeros(&z, &f, &w, &zero_list(&right), right.at_infinity), Ok(()));
    }
}
