//! Reference values (tests/fixture.txt, from scripts/make_fixture.py), special values, poles, limits, statuses.
use spf_hyp1f1::*;

fn hex(s: &str) -> f64 {
    f64::from_bits(u64::from_str_radix(s, 16).unwrap())
}
/// |m 2^e - r 2^k| in units of 2^-53 of 2^k
fn dist(m: f64, e: i64, r: f64, k: i64) -> f64 {
    let d = (e - k).clamp(-2000, 2000) as i32;
    if d > 1 { return f64::INFINITY }
    (m * 2f64.powi(d) - r).abs() * 9007199254740992.0
}

#[test]
fn reference_values() {
    let mut n = 0;
    for l in include_str!("fixture.txt").lines() {
        let t: Vec<&str> = l.split_whitespace().collect();
        let real = t[0].len() == 1;
        let k = t.len() - if real { 2 } else { 4 };
        let x: Vec<f64> = t[1..k].iter().map(|s| hex(s)).collect();
        let o = Options { scaled: true, ..Default::default() };
        let r = (hex(t[k]), t[k + 1].parse::<i64>().unwrap());
        if real {
            let e = match t[0] {
                "m" => hyp1f1_with(x[0], x[1], x[2], &o),
                "u" => hyperu_with(x[0], x[1], x[2], &o),
                _ => hyp0f1_with(x[0], x[1], &o),
            };
            assert!(matches!(e.status, Status::Ok | Status::Overflow | Status::Underflow), "{l}: {e:?}");
            // (the reference is rounded too: 1/2 + 1/2 unit and the bound's margin)
            assert!(dist(e.mant, e.exp, r.0, r.1) <= 1.02, "{} {x:?}: {e:?}, not {r:?}", t[0]);
        } else {
            let i = (hex(t[k + 2]), t[k + 3].parse::<i64>().unwrap());
            let e = match t[0] {
                "mc" => hyp1f1_c_with(x[0], x[1], x[2], x[3], &o),
                "uc" => hyperu_c_with(x[0], x[1], x[2], x[3], &o),
                _ => hyp0f1_c_with(x[0], x[1], x[2], &o),
            };
            assert!(matches!(e.status, Status::Ok | Status::Overflow | Status::Underflow), "{l}: {e:?}");
            let top = if r.0 == 0.0 { i.1 } else if i.0 == 0.0 { r.1 } else { r.1.max(i.1) };
            let at = |v: (f64, i64)| v.0 * 2f64.powi((v.1 - top).clamp(-1000, 0) as i32);
            assert!(dist(e.mant.0, e.exp, at(r), top) <= 2.1 && dist(e.mant.1, e.exp, at(i), top) <= 2.1, "{} {x:?}: {e:?}, not {r:?} {i:?}", t[0]);
        }
        n += 1;
    }
    assert!(n > 700, "{n}");
}

const INF: f64 = f64::INFINITY;
fn val(e: Eval, v: f64, s: Status) {
    assert!(e.value.to_bits() == v.to_bits() || e.value.is_nan() && v.is_nan(), "{e:?}, not {v}");
    assert_eq!(e.status, s, "{e:?}");
}

#[test]
fn m_special() {
    use Status::*;
    let m = hyp1f1;
    val(m(0.0, 2.0, 7.0), 1.0, Ok);
    val(m(3.0, 2.0, 0.0), 1.0, Ok);
    val(m(3.0, 2.0, -0.0), 1.0, Ok);
    // poles in b, and the finite sums that stop before them
    for (a, b) in [(1.0, 0.0), (1.5, -2.0), (-3.0, -2.0), (-2.5, -2.0)] {
        val(m(a, b, 1.0), INF, Pole);
        val(m(a, b, 0.0), INF, Pole);
    }
    val(m(-1.0, -2.0, 1.0), 1.5, Ok);
    val(m(-2.0, -2.0, 1.0), 2.5, Ok);
    val(m(0.0, -2.0, 1.0), 1.0, Ok);
    // exact zeros
    val(m(-1.0, 2.0, 2.0), 0.0, Ok);
    val(m(-2.0, 3.0, 2.0), 0.0, Ok);
    val(m(-2.0, 3.0, 6.0), 0.0, Ok);
    val(m(5.0, 3.0, -2.0), 0.0, Ok);
    // limits
    val(m(1.0, 2.0, INF), INF, Overflow);
    val(m(-1.0, 2.0, INF), -INF, Overflow);
    val(m(-1.0, 2.0, -INF), INF, Overflow);
    val(m(-1.5, 2.0, INF), INF, Overflow);
    val(m(-0.5, 2.0, INF), -INF, Overflow);
    val(m(-2.0, -2.5, INF), INF, Overflow);
    val(m(1.0, 2.0, -INF), 0.0, Ok);
    val(m(-0.5, 2.0, -INF), INF, Overflow);
    val(m(1.0, -1.5, INF), INF, Overflow);
    for x in [(f64::NAN, 1.0, 1.0), (1.0, f64::NAN, 1.0), (1.0, 1.0, f64::NAN), (INF, 1.0, 1.0), (1.0, INF, 1.0)] {
        val(m(x.0, x.1, x.2), f64::NAN, Domain);
    }
    val(m(1.0, 1.0, 800.0), INF, Overflow);
    let e = m(1.0, 1.0, -800.0);
    assert_eq!((e.value, e.status), (0.0, Underflow));
    assert!(e.err > 0.0 && e.mant != 0.0);
    // e^x, sinh x / x e^x, erf
    for x in [-30.0, -1.0, 1e-9, 0.7, 20.0] {
        let e = m(2.5, 2.5, x);
        assert!((e.value - f64::exp(x)).abs() <= 2.0 * f64::EPSILON * f64::exp(x));
        let e = m(1.0, 2.0, x);
        assert!((e.value - f64::exp_m1(x) / x).abs() <= 3.0 * f64::EPSILON * e.value);
    }
}

#[test]
fn u_special() {
    use Status::*;
    let u = hyperu;
    val(u(0.0, 1.0, 5.0), 1.0, Ok);
    val(u(1.0, 1.0, 0.0), INF, Pole);
    val(u(-0.5, 1.0, 0.0), -INF, Pole);
    val(u(1.0, 0.5, 0.0), 2.0, Ok);
    val(u(1.0, -1.0, 0.0), 0.5, Ok);
    val(u(-1.0, 2.0, 0.0), -2.0, Ok);
    val(u(-2.0, 3.0, 0.0), 12.0, Ok);
    val(u(-2.0, 3.0, 2.0), 0.0, Ok);
    val(u(1.0, 1.0, INF), 0.0, Ok);
    val(u(-1.0, 1.0, INF), INF, Overflow);
    val(u(1.0, 1.0, f64::NAN), f64::NAN, Domain);
    val(u(1.0, 1.0, -1.0), f64::NAN, Domain);
    val(u(0.5, 1.5, -1.0), f64::NAN, Domain);
    // the finite sums are real on the negative axis for an integer a
    val(u(-2.0, 3.0, -1.0), 21.0, Ok);
    val(u(2.0, 4.0, -2.0), 0.0, Ok);
    // U(1, 2, x) = 1/x, U(a, a + 1, x) = x^-a
    val(u(1.0, 2.0, 4.0), 0.25, Ok);
    val(u(0.5, 1.5, 4.0), 0.5, Ok);
    // e^x E_1(x) at 1 (DLMF 13.6.6)
    assert!((u(1.0, 1.0, 1.0).value - 0.5963473623231941).abs() <= 1.2e-16);
}

#[test]
fn f_special() {
    use Status::*;
    let f = hyp0f1;
    val(f(2.0, 0.0), 1.0, Ok);
    val(f(0.0, 1.0), f64::NAN, Pole);
    val(f(-3.0, 1.0), f64::NAN, Pole);
    val(f(1.0, INF), INF, Overflow);
    val(f(-0.5, INF), -INF, Overflow);
    val(f(1.0, -INF), 0.0, Ok);
    val(f(0.25, -INF), f64::NAN, Domain);
    // cosh and cos (13.6 and 10.16)
    for x in [0.3f64, 3.0, 12.0] {
        assert!((f(0.5, x * x / 4.0).value / x.cosh() - 1.0).abs() < 5e-16);
        assert!((f(0.5, -x * x / 4.0).value - x.cos()).abs() < 1e-15);
    }
    // I_0(2000): SciPy 1.18.1 returns 0
    assert_eq!(f(1.0, 1e6).status, Overflow);
}

#[test]
fn complex_conventions() {
    // real arguments give the real functions
    let e = hyp1f1_c(1.5, 2.5, 3.0, 0.0);
    assert_eq!((e.re, e.im), (hyp1f1(1.5, 2.5, 3.0).value, 0.0));
    // conjugate symmetry, exactly
    for (a, b, x, y) in [(1.3, 0.7, 4.0, 5.0), (-3.2, 7.5, -20.0, 9.0), (2.0, 3.0, 60.0, 40.0)] {
        for f in [hyp1f1_c, hyperu_c] {
            let (p, q) = (f(a, b, x, y), f(a, b, x, -y));
            assert_eq!((p.re, p.im), (q.re, -q.im));
        }
    }
    // the cut of U: +0 above, -0 below; U(1/2, 3/2, z) = z^(-1/2)
    let (p, q) = (hyperu_c(0.5, 1.5, -4.0, 0.0), hyperu_c(0.5, 1.5, -4.0, -0.0));
    assert!((p.im + 0.5).abs() < 1e-16 && p.re.abs() < 1e-16 && (q.im - 0.5).abs() < 1e-16);
    // the value on the cut is the limit from above
    let (p, l) = (hyperu_c(1.0, 1.0, -2.0, 0.0), hyperu_c(1.0, 1.0, -2.0, 1e-15));
    assert!((p.re - l.re).abs() < 1e-14 && (p.im - l.im).abs() < 1e-14);
    // polynomials are real there
    let p = hyperu_c(-2.0, 3.0, -1.0, 0.0);
    assert_eq!((p.re, p.im), (21.0, 0.0));
    for v in [hyperu_c(1.0, 1.0, f64::NAN, 1.0), hyp1f1_c(1.0, 2.0, 1.0, INF), hyp0f1_c(1.0, INF, 1.0)] {
        assert_eq!(v.status, Status::Domain);
        assert!(v.re.is_nan() && v.im.is_nan());
    }
}

#[test]
fn a_result_that_misses_its_accuracy_says_so() {
    // too few steps or bits: never Ok with a wrong value
    let good = hyp1f1(-2000.5, 3.25, 40.0);
    assert_eq!(good.status, Status::Ok);
    for max_bits in [128, 200, 256, 400] {
        for max_steps in [10, 300, 100_000] {
            let e = hyp1f1_with(-2000.5, 3.25, 40.0, &Options { max_steps, max_bits, scaled: false, stop: None });
            match e.status {
                Status::Ok => assert_eq!(e.value, good.value),
                Status::Failed => assert!(e.value.is_nan()),
                Status::Inaccurate => assert!((e.value - good.value).abs() <= e.err + good.err),
                s => panic!("{s:?}"),
            }
        }
    }
    let e = hyperu_with(-3000.5, 2.0, 30.0, &Options { max_steps: 50, max_bits: 128, scaled: false, stop: None });
    assert!(matches!(e.status, Status::Failed | Status::Inaccurate), "{e:?}");
}

#[test]
fn the_bound_holds_against_more_bits() {
    // err covers the difference to the 60-digit value: at a zero of J_0, where 0F1(1; x) is small
    let x = -1.4457964907366961;
    let e = hyp0f1(1.0, x);
    assert_eq!(e.status, Status::Ok);
    assert!(e.value.abs() < 1e-15 && e.err <= e.value.abs() * 1.2e-16);
}

/// value and mant 2^exp are the same number up to their two bounds, also where a double is subnormal.
#[test]
fn err_is_a_bound_for_tiny_values_too() {
    let two = |k: i64| f64::from_bits(((1023 + k) as u64) << 52);
    // |v - m 2^e| <= err + r 2^e, times 2^(1000 + 74) (exact there: |v| < 2^-900)
    let holds = |v: f64, err: f64, m: f64, e: i64, r: f64| {
        let up = |x: f64| x * two(1000) * two(74);
        let s = two((e + 1074).clamp(-1000, 1000));
        (up(v) - m * s).abs() + r * s <= up(err) * (1.0 + 1e-12)
    };
    let mut n = 0;
    for i in 0..4000 {
        let t = i as f64 / 4000.0;
        let k = (i % 4) as f64;
        for e in [hyp1f1(1.25 + k, 1.25, -640.0 - 69.0 * t), hyperu(20.0 + k, 3.3, f64::powf(10.0, (280.0 + 28.0 * t) / (20.0 + k))), hyp0f1(60.0 + k, -f64::powf(10.0, (360.0 + 28.0 * t) / (29.75 + k / 2.0)))] {
            assert!(matches!(e.status, Status::Ok | Status::Underflow), "{e:?}");
            assert!(e.value.abs() < 1e-265 && holds(e.value, e.err, e.mant, e.exp, e.mant_err), "{e:?}");
            n += 1;
        }
        let r = f64::powf(10.0, (270.0 + 40.0 * t) / 30.0);
        let e = hyperu_c(30.0, 0.3 + k, r * 0.6, r * 0.8);
        assert!(holds(e.re, e.err.0, e.mant.0, e.exp, e.mant_err.0) && holds(e.im, e.err.1, e.mant.1, e.exp, e.mant_err.1), "{e:?}");
        // one part tiny, the other near 1
        let e = hyp1f1_c(1.5, 2.5, 0.5, f64::powf(10.0, -270.0 - 53.0 * t));
        assert!(e.status == Status::Ok && holds(e.im, e.err.1, e.mant.1, e.exp, e.mant_err.1), "{e:?}");
    }
    assert_eq!(n, 12000);
    // the true errors here are 7.41e-324, 7.40e-324 and 2.0487175427937e-315
    assert!(hyp1f1(1.0, 1.0, -705.8729203705999).err >= 1e-323);
    assert!(hyperu(20.0, 21.0, 2207040992277379.2).err >= 1e-323);
    assert!(hyp1f1(19.430733906138826, 49.972489048965485, -8.233741001544213e16).err >= 2.0487175427937e-315);
}

#[test]
fn signs_of_infinities_with_differences_that_round() {
    let ulp = |x: f64, n: i64| f64::from_bits((x.to_bits() as i64 + n) as u64);
    assert_eq!(hyp1f1(-1.0000000000000002, -3.0000000000000004, -INF).value, -INF);
    let mut n = 0;
    for i in 1..=9 {
        for j in 1..=9 {
            for (p, q) in [(1, 1), (1, 2), (2, 1), (1, -1), (-1, 1), (-1, -2), (-2, -1), (3, -2)] {
                let (a, b) = (ulp(-i as f64, p), ulp(-j as f64, q));
                let e = hyp1f1(a, b, -INF);
                if e.value == 0.0 {
                    continue; // b - a is exactly 0, -1, ...
                }
                // the sign at a large x is that of the limit once the leading term is alone
                let f = hyp1f1(a, b, -1e60);
                assert_eq!(e.value.signum(), f.mant.signum(), "{a} {b} {e:?} {f:?}");
                n += 1;
            }
        }
    }
    assert!(n > 500, "{n}");
}

/// U for integers b in the complex plane, near the cut and off it: 13.2.9 is always enough here.
#[test]
fn complex_u_with_integer_b() {
    let mut n = 0;
    for a in [0.5, 1.5, 2.5, -0.5, -1.5, -2.5, -4.5, -7.5, 0.3, 1.7, -3.3, -6.2, 1e-300, -3.0000000000000004] {
        for b in -20..=20 {
            for x in [-4.0, -1.0, -0.1, -0.01] {
                for y in [0.0, -0.0, 1e-12, 0.7] {
                    let e = hyperu_c(a, b as f64, x, y);
                    assert_eq!(e.status, Status::Ok, "{a} {b} {x} {y}: {e:?}");
                    let m = e.re.hypot(e.im);
                    assert!(e.err.0.hypot(e.err.1) <= 1.1 * m / 9007199254740992.0, "{e:?}");
                    n += 1;
                }
                // the relation 13.3.10: (b-a) U(a, b) + U(a-1, b) - z U(a, b+1) = 0
                let (u, v, w) = (hyperu_c(a, b as f64, x, 0.7), hyperu_c(a - 1.0, b as f64, x, 0.7), hyperu_c(a, b as f64 + 1.0, x, 0.7));
                if (a - 1.0) + 1.0 == a {
                    let c = b as f64 - a;
                    let r = (c * u.re + v.re - (x * w.re - 0.7 * w.im), c * u.im + v.im - (x * w.im + 0.7 * w.re));
                    let s = c.abs() * u.re.hypot(u.im) + v.re.hypot(v.im) + x.hypot(0.7) * w.re.hypot(w.im);
                    assert!(r.0.hypot(r.1) <= 1e-15 * s, "{a} {b} {x}: {r:?} {s}");
                }
            }
        }
    }
    assert_eq!(n, 14 * 41 * 16);
}

#[test]
fn a_complex_mantissa_has_its_own_bound() {
    // 273.96... underflows; the true value times 2^1850 is 3.93e-14 + 5.64e-15 i (Arb)
    for scaled in [false, true] {
        let e = hyperu_c_with(273.96447862053395, -26.356326188470145, -11.386451333165802, 7.55845023021019e-05, &Options { scaled, ..Default::default() });
        assert_eq!((e.re, e.im, e.status), (0.0, 0.0, Status::Underflow));
        let s = 2f64.powi((e.exp + 1850).clamp(-1000, 1000) as i32);
        assert!((e.mant.0 * s - 3.93e-14).abs() <= e.mant_err.0 * s + 1e-16 && (e.mant.1 * s - 5.64e-15).abs() <= e.mant_err.1 * s + 1e-17, "{e:?}");
    }
    let e = hyperu_c(1.0, 1.0, f64::NAN, 1.0);
    assert!(e.mant_err.0.is_infinite() && e.mant_err.1.is_infinite());
}

#[test]
fn hyperu_at_subnormal_x() {
    // U(-5/2, -10, x) -> Gamma(11) / Gamma(17/2) (13.2.22)
    for x in [0.0, 5e-324, 1e-310, 1e-307] {
        val(hyperu(-2.5, -10.0, x), 258.5645352964039, Status::Ok);
    }
    // U(1, 1, x) = -log x - gamma + O(x log x) (13.2.19)
    for x in [5e-324f64, 1e-310, 3e-308] {
        let e = hyperu(1.0, 1.0, x);
        assert!(e.status == Status::Ok && (e.value + x.ln() + 0.5772156649015329).abs() < 3e-13, "{e:?}");
    }
}

#[test]
fn both_ways_of_running_agree_on_an_underflow() {
    let (b, x) = (7.177841948352103, -1.1938341545653927e104);
    for scaled in [false, true] {
        let e = hyp0f1_with(b, x, &Options { scaled, ..Default::default() });
        assert_eq!((e.value, e.status), (0.0, Status::Underflow));
    }
}

/// An infinite value has an infinite bound: the function is finite there.  (Points: inferr.py of the review.)
#[test]
fn an_infinite_value_has_an_infinite_bound() {
    let mut n = 0;
    let mut see = |v: f64, err: f64, status: Status, m: f64, me: f64| {
        assert!(v.is_finite() == err.is_finite(), "{v} {err}");
        if v.is_infinite() {
            assert!(status == Status::Overflow && (m == 0.0 || me < m.abs()), "{v} {status:?} {m} {me}");
            n += 1;
        }
    };
    for scaled in [false, true] {
        let o = Options { scaled, ..Default::default() };
        for i in 0..200 {
            let t = i as f64 / 200.0;
            let real = [hyp1f1_with(1.0, 1.0, 709.7 + 50.0 * t, &o), hyp0f1_with(1.0, 1.25e5 + 25000.0 * t, &o), hyperu_with(-3.0, 0.5, 10f64.powf(102.6 + 4.0 * t), &o)];
            for e in real {
                see(e.value, e.err, e.status, e.mant, e.mant_err);
            }
            let y = [0.0, 5e-324, 1e-300, 1e-3, 1.5707963267948966, 3.0][i % 6];
            for e in [hyp1f1_c_with(1.0, 1.0, 709.7 + 50.0 * t, y, &o), hyp0f1_c_with(1.0, 1.25e5 + 25000.0 * t, y, &o), hyperu_c_with(-3.0, 0.5, 10f64.powf(102.6 + 4.0 * t), y, &o)] {
                see(e.re, e.err.0, e.status, e.mant.0, e.mant_err.0);
                assert!(e.im.is_finite() == e.err.1.is_finite(), "{e:?}");
            }
        }
    }
    assert!(n > 1000, "{n}");
    let e = hyp1f1(1.0, 1.0, 720.0);
    assert_eq!((e.value, e.err, e.status), (INF, INF, Status::Overflow));
}

/// In a complex overflow a part is +-inf only if its bound leaves the sign, else NaN.  (The first points: Im f is
/// 10^20 times and more below its bound, and that bound is above the largest double.)
#[test]
fn no_infinity_of_unknown_sign() {
    let mut n = 0;
    let mut see = |e: EvalC, what: &str| {
        assert_eq!(e.status, Status::Overflow, "{what} {e:?}");
        assert!(e.re.is_infinite() || e.im.is_infinite(), "{what} {e:?}");
        for (v, err, m, q) in [(e.re, e.err.0, e.mant.0, e.mant_err.0), (e.im, e.err.1, e.mant.1, e.mant_err.1)] {
            assert_eq!(v.is_finite(), err.is_finite(), "{what} {e:?}");
            if v.is_infinite() {
                assert!(m.abs() > q && (m > 0.0) == (v > 0.0), "{what} {e:?}");
            }
            n += v.is_nan() as u32;
        }
    };
    for (a, b, x, y) in [(-1.2941168578116162, 4.694e-321, 482.4260439769779, 1.2870360680698356e-287), (1.120590978958127, 1.1829884127921893e-285, 887.2867946250489, -4.428402746468609e-283), (21.4637351518231, 1.866961226336574e-304, 820.5823075664915, -2.994946648214037e-287)] {
        see(hyp1f1_c(a, b, x, y), "M");
    }
    for (a, b, x) in [(-126.51583467028775, 344.0, -9.355948362449272), (5.420455545877871, 696.0, -35.638389587244056), (-867.543610132202, -559.0, -22.709523479289178)] {
        see(hyperu_c(a, b, x, 0.0), "U");
        see(hyperu_c(a, b, x, -0.0), "U");
    }
    assert_eq!(n, 9);
    // both parts certain: e^720 (cos y + i sin y)
    for (y, r, i) in [(1.0, INF, INF), (2.0, -INF, INF), (-1.0, INF, -INF), (4.0, -INF, -INF)] {
        let e = hyp1f1_c(1.0, 1.0, 720.0, y);
        assert_eq!((e.re, e.im), (r, i), "{e:?}");
    }
    // e^709.8 cos y is a double, e^709.8 sin y too: Ok
    assert_eq!(hyp1f1_c(1.0, 1.0, 709.8, 0.785).status, Status::Ok);
}

/// A part far below the bound of the whole is 0 or nearly, with that bound; the other part is as good as on the axis.
#[test]
fn a_tiny_part_does_not_hide_the_other() {
    let see = |e: EvalC, r: Eval| {
        assert_eq!((e.status, r.status), (Status::Ok, Status::Ok), "{e:?}");
        assert!((e.re - r.value).abs() <= e.err.0 + r.err && e.im.abs() <= 2.0 * e.err.1 + 1e-280 * r.value.abs(), "{e:?} {r:?}");
        assert!(e.err.0.hypot(e.err.1) <= 1.1 * r.value.abs() / 9007199254740992.0 + 1e-323, "{e:?}");
    };
    for y in [5e-324, -5.93e-321, 8.3e-311, -1e-308, 4.275664913726838e-308, 1e-300, -1e-290] {
        for (a, b, x) in [(4.03104567317669, 2.0310456731766906, -754.0425800425593), (18.560368225209857, -19.394815455347278, -35.91476589531027), (3.5, 1.5, -650.0)] {
            see(hyp1f1_c(a, b, x, y), hyp1f1(a, b, x));
        }
        for (b, x) in [(-9.084664192483366, -168.4970002203854), (-34.627069466299005, -380.7748730208456)] {
            see(hyp0f1_c(b, x, y), hyp0f1(b, x));
        }
        for (a, b, x) in [(-7.268498667902193, 4.467989814800802, 0.429269945575917), (-29.713208953032265, 47.21894165814804, 20.321631758187323)] {
            see(hyperu_c(a, b, x, y), hyperu(a, b, x));
        }
    }
}

/// M = e^x times a polynomial, x beyond -10^18
#[test]
fn far_left_with_a_polynomial_factor() {
    for scaled in [false, true] {
        let o = Options { scaled, ..Default::default() };
        for (a, b) in [(1.0, 1.0), (3.5, 1.5), (0.25, -7.75), (30.0, 1.0), (1e13, 5e12)] {
            for x in [-1.0000001e18, -3e18, -1e50, -1e300, -f64::MAX] {
                let e = hyp1f1_with(a, b, x, &o);
                assert_eq!((e.value, e.err, e.status), (0.0, 5e-324, Status::Underflow), "{a} {b} {x} {e:?}");
                assert_eq!((e.mant, e.exp, e.mant_err), (0.0, -1_000_000_000_000_000_000, 1.0));
                for y in [5e-324, -1.0, 1e300] {
                    let e = hyp1f1_c_with(a, b, x, y, &o);
                    assert_eq!((e.re, e.im, e.err, e.status), (0.0, 0.0, (5e-324, 5e-324), Status::Underflow), "{a} {b} {x} {y} {e:?}");
                }
            }
        }
        // b - a not an integer, or b = 0, -1, ...: not that case
        assert!(hyp1f1_with(1.0, 1.5, -1e50, &o).value > 0.0);
        assert_eq!(hyp1f1_with(-1.0, -2.0, -1e50, &o).value, -5e49);
    }
}

/// m 2^e (within q 2^e) against r 2^k rounded to a double
fn agrees(m: f64, q: f64, e: i64, r: f64, k: i64) -> bool {
    (m - r * 2f64.powi((k - e).clamp(-1000, 1000) as i32)).abs() <= q * 1.01 + 2f64.powi(-53)
}

/// The expansion for large z where its terms first rise (|a c| > |z|) and fall later.  (Values: Arb.)
#[test]
fn terms_that_rise_first() {
    type P = ((f64, f64, f64, f64), (f64, i64), (f64, i64));
    let o = Options { scaled: true, ..Default::default() };
    let u: [P; 4] = [((60.0, -30.5, -3000.0, 0.0), (0.7930115633346928, -690), (0.0, 0)), ((45.0, -9.5, -1800.0, 0.0), (-0.6787020700877204, -484), (0.0, 0)),
        ((60.0, -59.5, -5000.0, 0.0), (0.9090451182027963, -735), (0.0, 0)), ((50.0, -9.5, -1500.0, 0.0), (0.7010158509256569, -524), (0.0, 0))];
    let m: [P; 4] = [((60.0, -20.5, -3000.0, 3000.0), (-0.6092875055904067, -387), (-0.6725864565284551, -387)), ((45.0, -20.5, -2200.0, 2900.0), (0.5752486351593684, -291), (0.533816644023613, -289)),
        ((38.77442129512228, -43.606029565257444, -1102.3804836114084, 3491.4639202616527), (-0.7236404819580562, -227), (0.556100163196279, -228)),
        ((-63.97147140182673, 66.18456953356431, 2598.108282850356, -3835.5277086883543), (0.7375326634144755, 2759), (0.650177658913822, 2755))];
    let all = u.iter().map(|p| (hyperu_c_with(p.0.0, p.0.1, p.0.2, p.0.3, &o), p)).chain(m.iter().map(|p| (hyp1f1_c_with(p.0.0, p.0.1, p.0.2, p.0.3, &o), p)));
    for (e, (x, r, i)) in all {
        assert!(matches!(e.status, Status::Ok | Status::Overflow), "{x:?} {e:?}");
        assert!(agrees(e.mant.0, e.mant_err.0, e.exp, r.0, r.1) && agrees(e.mant.1, e.mant_err.1, e.exp, i.0, i.1), "{x:?} {e:?}");
        assert!(e.method == Method::Large && e.steps < 2000, "{x:?} {e:?}");
    }
}

/// An expansion whose terms cancel half of 128 bits is tried again with more.  (Values: Arb.)
#[test]
fn an_expansion_short_of_bits_is_tried_again() {
    let o = Options { scaled: true, ..Default::default() };
    for (b, x, r, k, s) in [(976.0, -23023133.447881646, -0.6197882791575829, -3649, Status::Underflow), (907.2887066095229, -18008303.900972262, 0.7506231237101071, -3328, Status::Underflow),
        (950.0, -2e7, 0.8623653368387224, -3493, Status::Underflow), (-987.506091499939, -17922647.40701735, 0.7588183650947176, 3496, Status::Overflow)] {
        let e = hyp0f1_with(b, x, &o);
        assert!(e.status == s && agrees(e.mant, e.mant_err, e.exp, r, k) && e.mant_err < 1e-15, "{b} {x} {e:?}");
        assert_eq!(hyp0f1(b, x).status, s);
    }
}

/// a = m, b tiny: 1/Gamma(b - a) is about b, and the result is an enclosure of 0 until its bits are there.  (Values: Arb.)
#[test]
fn an_expansion_beside_a_pole_gets_its_bits() {
    for (a, b, x, r, k) in [(1.0, 1e-100, -1e6, -0.5242890485791457, -19), (12.0, 5e-324, -1e9, 0.5238483801064532, -329), (2.0, 1e-200, -1e5, 0.8590450019001347, -32), (1.0, 1e-60, -1e6, -0.5242890485791457, -19)] {
        let e = hyp1f1(a, b, x);
        assert!(e.status == Status::Ok && agrees(e.mant, e.mant_err, e.exp, r, k), "{a} {b} {x} {e:?}");
    }
    let e = hyp1f1_c(1.0, 1e-100, -1e6, 1.0);
    assert!(e.status == Status::Ok && agrees(e.mant.0, e.mant_err.0, e.exp, -0.5242890485786215, -19) && agrees(e.mant.1, e.mant_err.1, e.exp, -0.5497580129206014, -39), "{e:?}");
    // (here the first rungs have a bit or two right by chance)
    let e = hyp1f1_c(35.0, 1.04739348513163e-310, -1885582.3918798608, -2696799.7958121262);
    assert!(e.status == Status::Ok && agrees(e.mant.0, e.mant_err.0, e.exp, 0.6707740700245745, -625) && agrees(e.mant.1, e.mant_err.1, e.exp, 0.9103353472887242, -625), "{e:?}");
}
