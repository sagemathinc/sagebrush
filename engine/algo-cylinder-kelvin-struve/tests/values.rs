//! Fixed values, all from our own independent check (check/gen_ref.py: integer series, quadrature or expansions at 60 digits), and the
//! special arguments, statuses and symmetries.
use spf_kelvin_struve::Status::*;
use spf_kelvin_struve::*;
use std::f64::consts::{FRAC_2_PI, FRAC_PI_2, FRAC_PI_4, PI};

/// Every line of tests/ref.txt within the error that SPEC.md claims
#[test]
fn reference() {
    let mut n = 0;
    let mut bad = Vec::new();
    for line in include_str!("ref.txt").lines() {
        let w: Vec<&str> = line.split(' ').collect();
        let a: Vec<f64> = w[1..].iter().map(|s| f64::from_bits(u64::from_str_radix(&s[2..], 16).unwrap())).collect();
        let (x, k) = (a[0], a.len() - 3);
        let (hi, lo, tol) = (a[k], a[k + 1], a[k + 2]);
        let v = match w[0] {
            "ber" => ber(x),
            "bei" => bei(x),
            "ker" => ker(x),
            "kei" => kei(x),
            "berp" => berp(x),
            "beip" => beip(x),
            "kerp" => kerp(x),
            "keip" => keip(x),
            "itstruve0" => itstruve0(x),
            "it2struve0" => it2struve0(x),
            "itmodstruve0" => itmodstruve0(x),
            "struve" => struve(x, a[1]),
            "modstruve" => modstruve(x, a[1]),
            z => {
                let i = ["zero.ber", "zero.bei", "zero.ker", "zero.kei", "zero.berp", "zero.beip", "zero.kerp", "zero.keip"].iter().position(|n| *n == z).unwrap();
                Value { value: zero(ALL[i], x as u64).unwrap(), status: Ok }
            }
        };
        let status = if hi.is_infinite() { Overflow } else if hi.abs() < f64::MIN_POSITIVE { Underflow } else { Ok };
        // (one unit where the values are subnormal)
        let tol = if hi.abs() < 1e-290 { tol.max(5e-324) } else { tol };
        // (a 0 has the sign of the true value; check/gen_ref.py keeps it)
        let sign = v.value.is_sign_negative() == hi.is_sign_negative();
        // (at an infinity the allowed error may be infinite too: only the same infinity will do)
        let near = v.value == hi || hi.is_finite() && ((v.value - hi) - lo).abs() <= tol;
        if v.status != status || !sign && v.value == 0.0 || !near {
            bad.push(format!("{} {:?}: {:?}, should be {hi:e}", w[0], &a[..k], v));
        }
        n += 1;
    }
    assert!(bad.is_empty(), "{} of {n}: {bad:#?}", bad.len());
    assert_eq!(n, 830);
}

/// L_nu = I + M next to its zero, I beyond the doubles: the error in units of I, tighter than the claim, so that every term of the
/// expansion of I counts. The values and I by check/reference.py (integer series, 130 bits)
#[test]
fn beyond_the_doubles() {
    // nu, x, L_nu(x), 2e-18 I_-nu(x)
    for (nu, x, l, tol) in [(-12776.404665406573, 8876.345863013585, -2.034870265967231e302, 1.09e296), (-12747.979128278239, 8856.97617031013, 5.1351958701328845e301, 4.19e295)] {
        let v = modstruve(nu, x);
        assert!(v.status == Ok && (v.value - l).abs() <= tol, "{nu:?} {x:?} {v:?}");
    }
}

fn is(v: Value, value: f64, status: Status) {
    assert!(v.status == status && (v.value == value || value.is_nan() && v.value.is_nan()), "{v:?}, not {value} {status:?}");
}
const NAN: f64 = f64::NAN;
const INF: f64 = f64::INFINITY;

#[test]
fn kelvin_special() {
    let all = |x: f64| {
        let k = kelvin(x);
        [k.ber, k.bei, k.ker, k.kei, k.berp, k.beip, k.kerp, k.keip]
    };
    let check = |x: f64, w: [(f64, Status); 8]| all(x).iter().zip(w).for_each(|(v, w)| is(*v, w.0, w.1));
    let n = (NAN, Undefined);
    check(0.0, [(1.0, Ok), (0.0, Ok), (INF, Pole), (-FRAC_PI_4, Ok), (0.0, Ok), (0.0, Ok), (-INF, Pole), (0.0, Ok)]);
    check(INF, [n, n, (0.0, Limit), (0.0, Limit), n, n, (0.0, Limit), (0.0, Limit)]);
    check(NAN, [n; 8]);
    let far = (NAN, OutOfRange);
    let u = (0.0, Underflow);
    check(1.0e13, [far, far, u, u, far, far, u, u]);
    // (beyond 2^40 the 0 is +0 whatever the sign of the true value)
    assert!(all(1.1e12)[2..4].iter().chain(&all(1.1e12)[6..]).all(|v| v.value.is_sign_positive() && v.status == Underflow));
    // the largest argument: x/sqrt 2 - pi/8 = 2.1139 modulo 2 pi (mpmath, 60 digits), so ber < 0 < bei; for the
    // derivatives + pi/8: 2.8993
    check(1099511627776.0, [(-INF, Overflow), (INF, Overflow), u, u, (-INF, Overflow), (INF, Overflow), u, u]);
    // even and odd
    let (p, m) = (all(2.5), all(-2.5));
    is(m[0], p[0].value, Ok);
    is(m[1], p[1].value, Ok);
    is(m[4], -p[4].value, Ok);
    is(m[5], -p[5].value, Ok);
    for i in [2, 3, 6, 7] {
        is(m[i], NAN, Undefined);
    }
    // each name is its own part
    let x = 2.5;
    let one = [ber(x), bei(x), ker(x), kei(x), berp(x), beip(x), kerp(x), keip(x)];
    assert_eq!(one, p);
}
#[test]
fn struve_special() {
    for f in [struve as fn(f64, f64) -> Value, modstruve] {
        // x = 0
        for (v, w, s) in [
            (0.0, 0.0, Ok), (3.7, 0.0, Ok), (-0.99, 0.0, Ok), (-1.0, FRAC_2_PI, Ok), (-1.2, INF, Pole), (-1.5, 0.0, Ok), (-2.5, 0.0, Ok), (-101.5, 0.0, Ok),
            (-1.6, -INF, Pole), (-2.0, -INF, Pole), (-2.6, INF, Pole), (-3.0, INF, Pole), (-4.0, -INF, Pole),
        ] {
            is(f(v, 0.0), w, s);
            is(f(v, -0.0), w, s);
        }
        for (v, x) in [(NAN, 1.0), (1.0, NAN), (INF, 1.0), (-INF, 1.0), (0.5, -1.0), (0.5, -INF)] {
            is(f(v, x), NAN, Undefined);
        }
        is(f(1073741825.0, 1.0), NAN, OutOfRange);
        is(f(-1073741825.0, 1.0), NAN, OutOfRange);
        // H_n(-x) = (-1)^(n + 1) H_n(x)
        for x in [0.3, 40.0] {
            is(f(2.0, -x), -f(2.0, x).value, Ok);
            is(f(0.0, -x), -f(0.0, x).value, Ok);
            is(f(-3.0, -x), f(-3.0, x).value, Ok);
        }
    }
    for (v, x, h, l) in [(0.0, INF, 0.0, INF), (1.0, INF, FRAC_2_PI, INF), (1.1, INF, INF, INF), (-7.0, INF, 0.0, INF), (2.0, -INF, -INF, -INF), (1.0, -INF, FRAC_2_PI, INF)] {
        is(struve(v, x), h, Limit);
        is(modstruve(v, x), l, Limit);
    }
    // overflow with the sign: H_-p is near Y_-p, whose sign for small x is that of Gamma(3/2 - p)
    is(struve(-300.0, 0.01), -INF, Overflow);
    is(struve(-299.0, 0.01), INF, Overflow);
    is(struve(300.0, 0.01), 0.0, Underflow);
    is(modstruve(3.0, 1e5), INF, Overflow);
    is(modstruve(3.0, -1e5), INF, Overflow);
    is(modstruve(2.0, -1e5), -INF, Overflow);
}
#[test]
fn integrals_special() {
    let (h, g, l) = (itstruve0, it2struve0, itmodstruve0);
    for f in [h, g, l] {
        is(f(NAN), NAN, Undefined);
    }
    is(h(0.0), 0.0, Ok);
    is(g(0.0), FRAC_PI_2, Ok);
    is(l(0.0), 0.0, Ok);
    is(h(-INF), INF, Limit);
    is(g(INF), 0.0, Limit);
    is(g(-INF), PI, Limit);
    is(l(-INF), INF, Limit);
    is(l(721.0), INF, Overflow);
    is(h(1e-200), 0.0, Underflow);
    // both even; it2struve0(-x) = pi - it2struve0(x)
    is(h(-3.0), h(3.0).value, Ok);
    is(l(-3.0), l(3.0).value, Ok);
    for x in [2.0, 41.0] {
        assert!((g(-x).value - (PI - g(x).value)).abs() < 5e-16);
    }
}
/// The lists against fixed first zeros (tests/ref.txt, by bisection of the reference), in the order of `ALL`
#[test]
fn lists() {
    let first = |f: usize| {
        let name = ["ber", "bei", "ker", "kei", "berp", "beip", "kerp", "keip"][f];
        let l = include_str!("ref.txt").lines().filter(move |l| l.split(' ').next() == Some(&format!("zero.{name}")));
        l.map(|l| l.split(' ').skip(1).take(2).map(|s| f64::from_bits(u64::from_str_radix(&s[2..], 16).unwrap())).collect::<Vec<f64>>()).filter(|p| p[0] <= 60.0).collect::<Vec<_>>()
    };
    let all = kelvin_zeros(60, &mut || false).unwrap();
    for i in 0..8 {
        let one = zeros(ALL[i], 60, &mut || false).unwrap();
        assert_eq!(one, all[i]);
        let want = first(i);
        assert_eq!(want.len(), 4);
        for p in want {
            assert!((one[p[0] as usize - 1] - p[1]).abs() <= 1e-15 * p[1], "{i} {p:?}");
        }
    }
}

/// Negative arguments and the kelvin record against fixed values (check/reference.py, integer series good to 130 bits; not published ones)
#[test]
fn negative_arguments() {
    let near = |v: Value, w: f64| assert!(v.status == Ok && (v.value - w).abs() <= 2.3e-16 * w.abs(), "{v:?}, not {w:e}");
    let k = kelvin(-2.5);
    near(k.ber, 0.39996841712953133996);
    near(k.bei, 1.457182044159804184);
    near(k.berp, 0.94358340860481295441);
    near(k.beip, -0.99826884649732419523);
    let k = kelvin(2.5);
    near(k.ker, -0.0696879725890453441);
    near(k.kei, -0.11069609915567485136);
    near(k.kerp, -0.016929796433529482238);
    near(k.keip, 0.14889542117096165802);
    near(itstruve0(-2.5), 1.4034274084126850964);
    near(itmodstruve0(-2.5), 2.8070666235232793797);
    near(it2struve0(-2.5), 2.8444486337900812774);
    near(it2struve0(-41.0), 3.1284549408689141702);
    // (order, H(-2.5), L(-2.5), H(-40), L(-40))
    for (n, h, l, h40, l40) in [
        (0.0, -0.72995773773737152112, -3.0112116937373058441, -0.14184201928766455227, -14894774793419899.908),
        (1.0, 0.86315420665653531619, 1.9880307722359416192, 0.63122341471176445168, 14707396163259352.103),
        (2.0, -0.4910821045608411844, -0.89027059897556809621, -8.3779827830156749113, -14159404985256923.815),
        (-3.0, 0.59520692088482224685, 0.65696871382227792891, 0.0068253892725799565921, 13291455664733659.51),
    ] {
        near(struve(n, -2.5), h);
        near(modstruve(n, -2.5), l);
        // (where Y or I is added the error is in units of S: SPEC.md, "Claimed")
        let far = |v: Value, w: f64, s: f64| assert!(v.status == Ok && (v.value - w).abs() <= 1.12e-16 * w.abs() + 1.17e-16 * s, "{v:?}, not {w:e}");
        far(struve(n, -40.0), h40, 0.18);
        far(modstruve(n, -40.0), l40, l40.abs());
    }
}
/// -0.0 is taken as 0, for the odd functions too (SPEC.md, "Range")
#[test]
fn negative_zero() {
    for f in [bei, berp, beip, itstruve0, itmodstruve0, |x| struve(0.0, x), |x| modstruve(2.0, x)] {
        let v = f(-0.0);
        assert!(v.value == 0.0 && v.value.is_sign_positive() && v.status == Ok, "{v:?}");
    }
    is(ber(-0.0), 1.0, Ok);
    is(ker(-0.0), INF, Pole);
    is(kei(-0.0), -FRAC_PI_4, Ok);
    is(it2struve0(-0.0), FRAC_PI_2, Ok);
}
