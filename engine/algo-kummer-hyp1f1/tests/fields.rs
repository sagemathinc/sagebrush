//! Every output field of every public function, by every method, and every option.  The values in tests/fields.txt are
//! mpmath's in 60 digits (scripts/make_fields.py); method, bits and steps there are what this code reported when the
//! file was made: they hold its course fixed and are no reference values.
use spf_hyp1f1::*;
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};

const SCALED: Options = Options { max_steps: 200_000, max_bits: 12_000, scaled: true, stop: None };

/// x 2^k for |x| in [1/2, 1] or 0, rounded once
fn pow2(x: f64, k: i64) -> f64 {
    let two = |k: i64| f64::from_bits(((1023 + k) as u64) << 52);
    match k {
        1025.. => x * f64::INFINITY,
        1024 => x * 2.0 * two(1023),
        -1021..=1023 => x * two(k),
        -1100..=-1022 => x * two(k + 1000) * two(-1000),
        _ => 0.0 * x,
    }
}
/// The fields of one part against its reference r 2^k: `mant` and its bound, then `value` and its bound, which follow
/// from them.  A bound may be at most `most` units of 2^-53 of 2^exp.
fn part(what: &str, v: f64, err: f64, m: f64, q: f64, exp: i64, (r, k): (f64, i64), most: f64) {
    let u = 2f64.powi(-53);
    let r = r * 2f64.powi((k - exp).clamp(-1000, 1000) as i32);
    assert!((m - r).abs() <= q + u * r.abs() && q <= most * u && q >= 0.0, "{what}: {m} +- {q}, not {r}");
    let d = pow2(m, exp);
    if d.is_infinite() {
        assert!(v == d && err == f64::INFINITY, "{what}: {v} {err}");
    } else {
        assert!(v == d, "{what}: {v}, not {d}");
        assert!(err >= pow2(q, exp) && err <= pow2(q, exp) * (1.0 + 1e-12) + 1e-323, "{what}: {err}, {q} 2^{exp}");
        if d.abs() < f64::MIN_POSITIVE {
            assert!(err >= 5e-324, "{what}: {err}");
        }
    }
}

#[test]
fn every_field() {
    let (mut n, mut seen) = (0, std::collections::BTreeSet::new());
    for l in include_str!("fields.txt").lines() {
        let t: Vec<&str> = l.split_whitespace().collect();
        let f = t[0];
        let na = if f.starts_with('f') { 1 } else { 2 } + f.len();
        let x: Vec<f64> = t[1..=na].iter().map(|s| s.parse().unwrap()).collect();
        let r = |i: usize| (t[na + 1 + 2 * i].parse::<f64>().unwrap(), t[na + 2 + 2 * i].parse::<i64>().unwrap());
        let course = t[t.len() - 3..].join(" ");
        let top = if f.len() == 1 { r(0).1 } else { r(0).1.max(r(1).1) };
        let status = if top > 1024 { Status::Overflow } else if top < -1021 { Status::Underflow } else { Status::Ok };
        if f.len() == 1 {
            let (e, d) = match f {
                "m" => (hyp1f1_with(x[0], x[1], x[2], &SCALED), hyp1f1(x[0], x[1], x[2])),
                "u" => (hyperu_with(x[0], x[1], x[2], &SCALED), hyperu(x[0], x[1], x[2])),
                _ => (hyp0f1_with(x[0], x[1], &SCALED), hyp0f1(x[0], x[1])),
            };
            assert_eq!((e.exp, e.status, format!("{:?} {} {}", e.method, e.bits, e.steps)), (top, status, course.clone()), "{l}");
            part(l, e.value, e.err, e.mant, e.mant_err, e.exp, r(0), 1.02);
            assert_eq!(e, d, "{l}"); // (these need no more than the default run)
        } else {
            let (e, d) = match f {
                "mc" => (hyp1f1_c_with(x[0], x[1], x[2], x[3], &SCALED), hyp1f1_c(x[0], x[1], x[2], x[3])),
                "uc" => (hyperu_c_with(x[0], x[1], x[2], x[3], &SCALED), hyperu_c(x[0], x[1], x[2], x[3])),
                _ => (hyp0f1_c_with(x[0], x[1], x[2], &SCALED), hyp0f1_c(x[0], x[1], x[2])),
            };
            assert_eq!((e.exp, e.status, format!("{:?} {} {}", e.method, e.bits, e.steps)), (top, status, course.clone()), "{l}");
            part(l, e.re, e.err.0, e.mant.0, e.mant_err.0, e.exp, r(0), 1.6);
            part(l, e.im, e.err.1, e.mant.1, e.mant_err.1, e.exp, r(1), 1.6);
            assert_eq!(e, d, "{l}");
        }
        seen.insert(format!("{f} {}", t[t.len() - 3]));
        n += 1;
    }
    assert_eq!(n, 49);
    let all = ["f Large", "f Series", "fc Large", "fc Series", "m Kummer", "m Large", "m Quadrature", "m Series", "mc Kummer", "mc Large", "mc Series",
        "u Connection", "u Finite", "u Large", "u Quadrature", "uc Connection", "uc Finite", "uc Large", "uc Quadrature"];
    assert_eq!(seen.into_iter().collect::<Vec<_>>(), all);
}

/// The fields where nothing is computed (limits and poles: DLMF 13.2, 13.7).
#[test]
fn fields_of_special_values() {
    let inf = f64::INFINITY;
    let f = |e: Eval| (e.value, e.err, e.status, (e.mant, e.exp, e.mant_err), (e.method, e.bits, e.steps));
    let none = (Method::Special, 0, 0);
    assert_eq!(f(hyp1f1(0.0, 2.5, 3.0)), (1.0, 0.0, Status::Ok, (0.5, 1, 0.0), none));
    assert_eq!(f(hyp1f1(1.5, -2.0, 3.0)), (inf, inf, Status::Pole, (inf, 0, inf), none));
    assert_eq!(f(hyperu(1.5, 1.0, 0.0)), (inf, inf, Status::Pole, (inf, 0, inf), none));
    assert_eq!(f(hyp0f1(1.0, f64::NEG_INFINITY)), (0.0, 0.0, Status::Ok, (0.0, 0, 0.0), none));
    // beyond every exponent: only the sign is given
    for (a, b, x, v) in [(1.5, 2.5, 2e18, inf), (1.5, -0.5, 2e18, -inf), (-0.5, 1.5, 2e18, -inf), (-0.5, -0.5, 2e18, inf)] {
        assert_eq!(f(hyp1f1(a, b, x)), (v, inf, Status::Overflow, (v, 0, inf), none));
    }
    for (b, v) in [(1.5, inf), (-0.5, -inf), (-1.5, inf)] {
        assert_eq!(f(hyp0f1(b, 2e36)), (v, inf, Status::Overflow, (v, 0, inf), none));
    }
    // a polynomial in x: the sign of its leading term (-m)_m / ((b)_m m!)
    for (a, b, x, v) in [(-1.0, -0.5, inf, inf), (-2.0, -0.5, inf, -inf), (-2.0, -0.5, -inf, -inf), (-3.0, -1.5, inf, -inf), (-3.0, -1.5, -inf, inf)] {
        assert_eq!(f(hyp1f1(a, b, x)), (v, inf, Status::Overflow, (v, 0, inf), none), "{a} {b} {x}");
    }
    for e in [hyp1f1(1.0, f64::NAN, 1.0), hyperu(1.5, 1.5, -1.0), hyp0f1(0.25, f64::NEG_INFINITY)] {
        assert!(e.value.is_nan() && e.mant.is_nan() && e.err == inf && e.mant_err == inf && e.status == Status::Domain, "{e:?}");
    }
    // M(-2, 3, 2) = 1 - 4/3 + 1/3, U(-2, 3, 2) = 4 - 16 + 12
    let (m, u) = (hyp1f1(-2.0, 3.0, 2.0), hyperu(-2.0, 3.0, 2.0));
    assert_eq!((m.value, m.err, m.mant, m.mant_err, m.status, m.method), (0.0, 0.0, 0.0, 0.0, Status::Ok, Method::Series));
    assert_eq!((u.value, u.err, u.mant, u.mant_err, u.status, u.method), (0.0, 0.0, 0.0, 0.0, Status::Ok, Method::Finite));
    // the finite sum at x = 0: (-1)^m (b)_m (13.2.14); Gamma(1-b)/Gamma(a-b+1) = Gamma(3/2)/Gamma(2) (13.2.22)
    for (m, v) in [(1.0, -2.5), (2.0, 8.75), (3.0, -39.375)] {
        assert_eq!((hyperu(-m, 2.5, 0.0).value, hyperu(-m, 2.5, 0.0).status), (v, Status::Ok));
    }
    assert_eq!(hyperu(0.5, -0.5, 0.0).value, 0.886226925452758);
}

#[test]
fn options_are_heeded() {
    let d = Options::default();
    assert_eq!((d.max_steps, d.max_bits, d.scaled), (200_000, 12_000, false));
    // max_bits: M(-2000.5, 3.25, 40) (in fields.txt) needs about 900
    let m = |max_bits| hyp1f1_with(-2000.5, 3.25, 40.0, &Options { max_bits, ..d });
    for (top, bits) in [(0, 128), (128, 128), (700, 700)] {
        let e = m(top);
        assert!(e.status == Status::Inaccurate && e.bits <= bits && e.err > 1.0 && (e.value + 52.09105610202866).abs() <= e.err * 1.001, "{top} {e:?}");
    }
    assert!(m(1000).status == Status::Ok && m(1000).bits == 1000);
    // max_steps, for each function: below the terms needed there is no Ok, and the steps show the limit was kept
    let o = Options { max_steps: 40, ..d };
    let r = [hyp1f1_with(-2000.5, 3.25, 40.0, &o), hyperu_with(-30.5, 2.25, 12.0, &o), hyp0f1_with(-300.5, 2000.0, &o)];
    let c = [hyp1f1_c_with(-40.5, -20.25, -30.0, 35.0, &o), hyperu_c_with(3.25, 1.5, 6.0, 20.0, &o), hyp0f1_c_with(-60.5, -800.0, 300.0, &o)];
    for (s, n) in r.map(|e| (e.status, e.steps)).into_iter().chain(c.map(|e| (e.status, e.steps))) {
        assert!(matches!(s, Status::Failed | Status::Inaccurate) && n < 2500, "{s:?} {n}");
    }
    // scaled: the default run stops when the underflow is certain; the other gives mant (Arb: 3.93e-14 + 5.64e-15 i, times 2^-1850)
    let u = |scaled| hyperu_c_with(273.96447862053395, -26.356326188470145, -11.386451333165802, 7.55845023021019e-05, &Options { scaled, ..d });
    assert!(u(false).status == Status::Underflow && u(false).mant_err.0 > 1.0 && u(false).bits == 100, "{:?}", u(false));
    assert!(u(true).status == Status::Underflow && u(true).mant_err.0 < 1.2e-16 && u(true).exp == -1894 && u(true).bits > 100, "{:?}", u(true));
}

/// Only an expansion short of bits is tried again with more: this one ends at its cap of 20000 terms, once in
/// double-double and once in balls.
#[test]
fn an_expansion_out_of_terms_is_not_tried_again() {
    let e = hyp1f1(19920.228899028763, 7.650190036972478e-208, -24806012.035069145);
    assert!(e.steps <= 40_002, "{e:?}");
}

/// A Stop during a call ends it, in every function and every method's loop: at the first question and at the last.
#[test]
fn a_stop_ends_the_call() {
    static LEFT: AtomicU64 = AtomicU64::new(0);
    fn asked() -> bool {
        LEFT.fetch_sub(1, Relaxed) <= 1
    }
    let stop = |what: &str, f: &dyn Fn(&Options) -> Status| {
        let o = Options { stop: Some(asked), ..Default::default() };
        LEFT.store(1 << 40, Relaxed);
        assert_eq!(f(&o), Status::Ok, "{what}");
        let n = (1 << 40) - LEFT.load(Relaxed);
        assert!(n > 0, "{what} never asks");
        for k in [1, n] {
            LEFT.store(k, Relaxed);
            assert_eq!(f(&o), Status::Stopped, "{what} at question {k} of {n}");
        }
    };
    stop("M series", &|o| hyp1f1_with(1.5, 2.5, 3.0, o).status);
    stop("M large", &|o| hyp1f1_with(80.5, 200.25, -15000.0, o).status);
    stop("M quadrature", &|o| hyp1f1_with(1500.5, 9000.25, 2800.0, o).status);
    stop("M complex", &|o| hyp1f1_c_with(1.5, 2.5, 3.0, 4.0, o).status);
    stop("0F1", &|o| hyp0f1_with(2.5, 3.0, o).status);
    stop("0F1 complex", &|o| hyp0f1_c_with(2.5, 3.0, 4.0, o).status);
    stop("U connection", &|o| hyperu_with(0.3, 1.2, 0.7, o).status);
    stop("U logarithmic", &|o| hyperu_with(0.3, 2.0, 0.7, o).status);
    stop("U quadrature", &|o| hyperu_with(0.3, 1.2, 7.0, o).status);
    stop("U large", &|o| hyperu_with(1.25, 0.5, 60.0, o).status);
    stop("U finite", &|o| hyperu_with(-7.0, 2.5, 3.0, o).status);
    stop("U recurrence", &|o| hyperu_with(-60.5, 1.2, 7.0, o).status);
    stop("U at 0", &|o| hyperu_with(-40.0, 2.5, 0.0, o).status);
    stop("long balls", &|o| hyp1f1_with(-2000.5, 3.25, 40.0, o).status);
    stop("U complex", &|o| hyperu_c_with(3.25, 1.5, 6.0, 20.0, o).status);
}

/// The column "here" of the table of differences from SciPy in SPEC.md.  (Mantissas: mpmath in 50 digits, U(100, 2.5, 50)
/// also by its integral in 120; the others are the limits and polynomials that the table names.)
#[test]
fn differences_from_scipy() {
    use Status::*;
    let inf = f64::INFINITY;
    for (e, v, s) in [
        (hyp1f1(-1.0, 2.0, inf), -inf, Overflow), (hyp1f1(-2.0, 3.0, 2.0), 0.0, Ok), (hyp1f1(0.0, -2.0, 1.0), 1.0, Ok),
        (hyp1f1(1.0, 3.0, inf), inf, Overflow), (hyp1f1(1.0, 1.0, inf), inf, Overflow),
        (hyperu(-1.0, 2.0, 0.0), -2.0, Ok), (hyperu(0.0, 2.0, 0.0), 1.0, Ok), (hyperu(-0.5, 1.0, 0.0), -inf, Pole),
        (hyperu(1.0, 1.0, inf), 0.0, Ok), (hyperu(-2.0, 3.0, -1.0), 21.0, Ok), (hyp0f1(1.0, inf), inf, Overflow), (hyp0f1(1.0, -inf), 0.0, Ok),
    ] {
        assert_eq!((e.value, e.status), (v, s), "{e:?}");
    }
    for (e, v, m, k, s) in [
        (hyp1f1(1.0, -0.5, 800.0), -inf, -0.6818683188069513, 1171, Overflow), (hyperu(100.0, 2.5, 50.0), 1.3391082365020581e-208, 0.6878800108284772, -690, Ok),
        (hyperu(1.5, 300.0, 2.0), inf, 0.9199434518405429, 1729, Overflow), (hyp0f1(1.0, 1e6), inf, 0.7482186136840059, 2879, Overflow),
    ] {
        assert_eq!((e.value, e.exp, e.status), (v, k, s), "{e:?}");
        assert!((e.mant - m).abs() <= e.mant_err + 2f64.powi(-53) && e.mant_err < 1.2e-16, "{e:?}");
    }
    for e in [hyp1f1(1.0, inf, 1.0), hyp0f1(inf, 1.0)] {
        assert!(e.value.is_nan() && e.status == Domain, "{e:?}");
    }
    for (e, re, im) in [(hyp1f1_c(-1.0, -1.0, 1.0, 1.0), 2.0, 1.0), (hyp1f1_c(-1.0, -2.0, 1.0, 0.0), 1.5, 0.0), (hyp1f1_c(-2.0, -3.0, 0.5, 0.5), 4.0 / 3.0, 5.0 / 12.0)] {
        assert_eq!((e.re, e.im, e.status), (re, im, Ok), "{e:?}");
    }
    let e = hyp0f1_c(0.0, 1.0, 1.0);
    assert!(e.re.is_nan() && e.im.is_nan() && e.status == Pole, "{e:?}");
}

/// 0F1 by its expansion at z = 61, where the smaller of its two exponentials still counts: for b = 3/2, 5/2 both sums
/// are finite, and five steps are too few for the power series.  (sinh(2 sqrt z)/(2 sqrt z) and mpmath.)
#[test]
fn both_exponentials_of_the_expansion() {
    let o = Options { max_steps: 5, ..Default::default() };
    for (b, v) in [(1.5, 194612.96271294373), (2.5, 34983.6724819577)] {
        let e = hyp0f1_with(b, 61.0, &o);
        assert!(e.status == Status::Ok && e.method == Method::Large && (e.value - v).abs() <= 1.1e-16 * v, "{e:?}");
    }
}

/// No limit but the caller's own: what the default options refuse, and say so, larger ones give.  (Mantissas: the series
/// summed in mpmath with 300 and 5000 digits.)
#[test]
fn larger_options_go_further() {
    let more = Options { max_steps: 800_000, max_bits: 24_000, ..Default::default() };
    for (a, b, x, m, k, status) in [
        (3.0, 2.4209771090001882e-166, -54010.17728981279, -0.67010174649643608, -44, Status::Ok),
        (26.10260941841582, -9685.637171044247, 3395.392312241716, 0.65627734666143929, 4490, Status::Overflow),
    ] {
        let e = hyp1f1(a, b, x);
        assert!(matches!(e.status, Status::Failed | Status::Inaccurate) && e.limited, "{e:?}");
        let e = hyp1f1_with(a, b, x, &Options { scaled: true, ..more });
        assert!(e.status == status && !e.limited && e.exp == k && (e.mant - m).abs() < 1.2e-16, "{e:?}");
    }
    // (more than 2000 factors: (2.5)_3000 is past every double)
    assert_eq!((hyperu(-3000.0, 2.5, 0.0).value, hyperu(-3000.0, -5000.5, 0.0).value), (f64::INFINITY, f64::INFINITY));
    assert!(hyperu_with(-3000.0, 2.5, 0.0, &Options { max_steps: 100, ..more }).limited);
    // (no number of terms that could be counted: larger options don't help, and it says so)
    for e in [hyp0f1_c(1.5, 1e37, 1e37), hyp1f1_c(1.5, 2.5, 1e19, 1e19), hyp0f1_c(1.5, 1e200, 1e190)] {
        assert!(e.status == Status::Failed && !e.limited, "{e:?}");
    }
}
