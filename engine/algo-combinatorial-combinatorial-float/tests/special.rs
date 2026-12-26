//! Special values, the languages' rules, and values that were hard or are easy to get wrong.
use combinatorial_float::*;
const INF: f64 = f64::INFINITY;
const NAN: f64 = f64::NAN;
#[track_caller]
fn same(a: f64, b: f64) {
    assert!(a == b || (a.is_nan() && b.is_nan()), "{a} is not {b}");
}

#[test]
fn binom_at_scipys_special_values() {
    // rows of SciPy 1.18.1, n against K
    let ks = [0.0, -0.0, 1.0, -1.0, -3.0, 2.0, 3.0, 5.0, -INF];
    for (n, row) in [
        (0.0, [1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]),
        (-0.0, [1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]),
        (1.0, [1.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]),
        (5.0, [1.0, 1.0, 5.0, 0.0, 0.0, 10.0, 10.0, 1.0, 0.0]),
        (0.5, [1.0, 1.0, 0.5, 0.0, 0.0, -0.125, 0.0625, 0.02734375, 0.0]),
        (-0.5, [1.0, 1.0, -0.5, 0.0, 0.0, 0.375, -0.3125, -0.24609375, 0.0]),
        (-2.5, [1.0, 1.0, -2.5, 0.0, 0.0, 4.375, -6.5625, -11.73046875, 0.0]),
        (INF, [1.0, 1.0, INF, 0.0, 0.0, INF, INF, INF, 0.0]),
        (1e308, [1.0, 1.0, 1e308, 0.0, 0.0, INF, INF, INF, 0.0]),
    ] {
        for (k, want) in ks.iter().zip(row) {
            same(binom(n, *k), want);
        }
    }
    for n in [-1.0, -2.0, -1e308, -INF, NAN] {
        for k in ks {
            same(binom(n, k), NAN);
        }
    }
    same(binom(2.0, NAN), NAN);
    // Gamma(n-k+1) has a pole
    same(binom(0.5, 1.5), 0.0);
    same(binom(-2.5, -1.5), 0.0);
    same(binom(-0.5, 0.5), 0.0);
    same(binom(INF, INF), NAN);
    // limits where SciPy has NaN
    same(binom(0.5, INF), 0.0);
    same(binom(-1.5, INF), NAN);
    same(binom(INF, 2.5), INF);
    same(binom(INF, 20.0), INF);
    same(binom(0.0, 5e-324), 1.0);
    same(binom(0.0, 1e-300), 1.0);
    same(binom(1e308, 1e308), 1.0);
    same(binom(5.0, 1e308), 0.0);
    // next to a pole, by mpmath with 90 digits
    same(binom(-2.0000000000009095, 1.5), -874963552738.3739);
}
#[test]
fn comb_and_perm() {
    for (n, k, c, p) in [
        (10.0, 3.0, 120.0, 720.0),
        (3.0, 5.0, 0.0, 0.0),
        (-1.0, 0.0, 0.0, 0.0),
        (-3.0, -3.0, 0.0, 0.0),
        (5.0, -1.0, 0.0, 0.0),
        (NAN, 1.0, 0.0, 0.0),
        (1.0, NAN, 0.0, 0.0),
        (3.0, INF, 0.0, 0.0),
        (INF, 0.0, 1.0, 1.0),
        (INF, 3.0, INF, INF),
        (INF, INF, NAN, NAN),
        (0.0, 0.0, 1.0, 1.0),
        (0.5, 1.0, 0.0, 0.0),
        (2.5, 2.0, 1.875, 3.75),
        (171.0, 171.0, 1.0, INF),
        (170.0, 170.0, 1.0, 7.257415615307999e306),
        (1029.0, 514.0, 1.429820686498904e308, INF),
        (1030.0, 515.0, INF, INF),
        (1e308, 1.0, 1e308, 1e308),
        (1e308, 5.0, INF, INF),
        (1e306, 30.0, INF, INF),
        (1e308, 1e308, 1.0, INF),
        (9007199254740992.0, 2.0, 4.0564819207303336e31, 8.112963841460667e31),
    ] {
        same(comb(n, k), c);
        same(perm(n, k), p);
    }
    for (n, k, c) in [
        (0.0, 0.0, 1.0), (-1.0, 0.0, NAN), (-2.5, 0.0, 1.0), (INF, 0.0, 1.0), (0.0, 2.0, 0.0), (3.0, 2.0, 6.0), (1.0, 1e308, 1.0),
        (-1.0, 2.0, 0.0), (-1.0, 1.0, NAN), (-2.0, 2.0, NAN), (2.0, -1.0, 0.0), (1.0, -1.0, NAN), (0.5, -0.5, NAN), (0.0, 1e308, 0.0),
        (2.0, 1e308, 1e308), (3.0, INF, INF), (1.0, INF, 1.0), (0.5, INF, 0.0), (3.0, -INF, NAN), (INF, 2.0, INF), (INF, -2.0, 0.0),
        (-INF, 1.0, NAN), (NAN, 0.0, NAN),
    ] {
        same(comb_repetition(n, k), c);
    }
}
#[test]
fn factorials() {
    for (n, f, g) in [
        (-1.0, 0.0, NAN), (-INF, 0.0, NAN), (NAN, NAN, NAN), (0.0, 1.0, 1.0), (-0.0, 1.0, 1.0), (3.0, 6.0, 6.0), (171.0, INF, INF),
        (INF, INF, INF), (0.5, 0.886226925452758, 0.886226925452758), (1e308, INF, INF), (-0.5, 0.0, 1.772453850905516),
        (-1.5, 0.0, -3.544907701811032), (170.0, 7.257415615307999e306, 7.257415615307999e306), (-1e308, 0.0, NAN), (5e-324, 1.0, 1.0),
        (-5e-324, 0.0, 1.0),
    ] {
        same(factorial(n), f);
        same(factorial_extended(n), g);
    }
    assert!(factorial_extended(-100000.5) == 0.0);
    for (n, k, f) in [
        (7.0, 2.0, 105.0), (7.0, 3.0, 28.0), (17.0, 4.0, 9945.0), (0.0, 3.0, 1.0), (-1.0, 3.0, 0.0), (300.0, 2.0, 8.154414069380594e307),
        (301.0, 2.0, INF), (1e17, 1e17, 1e17), (1000.0, 999.0, 1000.0), (1e308, 1e308, 1e308), (1e308, 1.0, INF), (NAN, 2.0, NAN),
        (2.0, 5.0, 2.0),
    ] {
        same(factorialk(n, k).unwrap(), f);
    }
    assert_eq!(factorialk(2.5, 2.0), Err(Error::NotInteger));
    assert_eq!(factorialk(INF, 2.0), Err(Error::NotInteger));
    assert_eq!(factorialk(3.0, 1.5), Err(Error::NotInteger));
    assert_eq!(factorialk(3.0, 0.0), Err(Error::Order));
    assert_eq!(factorialk(NAN, -1.0), Err(Error::Order));
    same(factorial2(8.0).unwrap(), 384.0);
    for (n, k, f) in [
        (5.0, 2.0, 15.0), (-1.0, 2.0, 1.0), (-3.0, 2.0, -1.0), (-2.0, 2.0, NAN), (-4.0, 2.0, NAN), (-3.0, 3.0, NAN), (-2.0, 3.0, 1.0),
        (1.0, 7.3, 1.0), (0.0, 1.0, 1.0), (3.0, INF, 1.0), (INF, 3.0, INF), (-INF, 3.0, NAN), (NAN, 3.0, NAN), (3.0, NAN, NAN),
        (1e308, 1e308, 1e308), (-1e308, 3.0, 0.0),
    ] {
        same(factorialk_extended(n, k).unwrap(), f);
    }
    // the formula also at n = 0, as SciPy's arrays; its scalar call gives 1 there (SPEC.md, Differences)
    same(factorialk_extended(0.0, 2.0).unwrap(), 0.7978845608028654);
    same(factorial2_extended(0.0), 0.7978845608028654);
    same(factorialk_extended(0.0, 3.0).unwrap(), 0.7764582113784204);
    same(factorialk_extended(0.0, 1.0).unwrap(), 1.0);
    // 2!! = 2 sqrt(2/pi) here
    same(factorial2_extended(2.0), 1.5957691216057308);
    for k in [0.0, -2.0, 1e-7, -INF] {
        assert_eq!(factorialk_extended(3.0, k), Err(Error::Order));
    }
    assert!(factorialk_extended(3.0, MIN_ORDER).is_ok());
}
#[test]
fn stirling_numbers() {
    for (n, k, s) in [
        (0.0, 0.0, 1.0), (1.0, 0.0, 0.0), (-1.0, -1.0, 0.0), (3.0, 5.0, 0.0), (10.0, 3.0, 9330.0), (9.0, 3.0, 3025.0), (1e308, 1.0, 1.0),
        (1e308, 1e308, 1.0), (1e5, 99999.0, 4999950000.0), (1024.0, 2.0, 8.98846567431158e307), (1025.0, 2.0, INF), (1e308, 2.0, INF),
        (1e155, 1e154, INF),
    ] {
        same(stirling2(n, k).unwrap(), s);
    }
    assert_eq!(stirling2(2.5, 1.0), Err(Error::NotInteger));
    assert_eq!(stirling2(NAN, 1.0), Err(Error::NotInteger));
    assert_eq!(stirling2(INF, 1.0), Err(Error::NotInteger));
}
#[test]
fn sequences() {
    let b = bernoulli(270);
    assert_eq!(b[..5], [1.0, -0.5, 1.0 / 6.0, 0.0, -1.0 / 30.0]);
    assert!(b[258].is_finite() && b[260] == -INF && b[262] == INF && b[261] == 0.0);
    let e = euler(200);
    assert_eq!(e[..7], [1.0, 0.0, -1.0, 0.0, 5.0, 0.0, -61.0]);
    assert_eq!(e[22], -69348874393137901.0);
    assert!(e[186].is_finite() && e[188] == INF && e[190] == -INF);
    assert_eq!(bernoulli(0), [1.0]);
    assert_eq!(euler(1), [1.0, 0.0]);
}
#[test]
fn matlab_rules() {
    same(matlab::factorial(5.0).unwrap(), 120.0);
    same(matlab::factorial(171.0).unwrap(), INF);
    assert_eq!(matlab::factorial(-1.0), Err(Error::Domain));
    for x in [0.5, NAN, INF] {
        assert_eq!(matlab::factorial(x), Err(Error::NotInteger));
        assert_eq!(matlab::nchoosek(x, 1.0), Err(Error::NotInteger));
    }
    assert_eq!(matlab::nchoosek(40.0, 20.0), Ok((137846528820.0, false)));
    assert_eq!(matlab::nchoosek(60.0, 30.0), Ok((118264581564861424.0, true)));
    assert_eq!(matlab::nchoosek(3.0, 5.0), Err(Error::Domain));
}
#[test]
fn r_rules() {
    use r::{choose, factorial, Warning::*};
    for (n, k, v, w) in [
        (5.0, 2.0, 10.0, None), (5.0, 2.5, 10.0, Some(KRounded)), (5.0, 3.5, 5.0, Some(KRounded)), (5.0, 2.00000001, 10.0, None),
        (5.0, -0.4, 1.0, Some(KRounded)), (5.0, -1.0, 0.0, None), (-1.0, 3.0, -1.0, None), (-2.0, 29.0, -30.0, None),
        (-3.0, 30.0, 496.0, None), (0.5, 2.0, -0.125, None), (-2.5, 3.0, -6.5625, None), (3.0, 5.0, 0.0, None), (NAN, 0.0, NAN, None),
        (5.0, NAN, NAN, None), (INF, 0.0, 1.0, None), (INF, 2.0, INF, None), (-INF, 3.0, -INF, None), (-INF, 2.0, INF, None),
        (-INF, -2.0, 0.0, None), (5.0, INF, 0.0, None), (-1.0, INF, NAN, Some(NaNsProduced)), (5.0, -INF, 0.0, None),
        (INF, INF, NAN, Some(NaNsProduced)), (1e308, 1e308, 1.0, None),
        (0.5, INF, 0.0, None),
        // where R 4.3.3 has NaN, NaN, NaN, 1 and NaN
        (INF, 30.0, INF, None), (-INF, 31.0, -INF, None), (-0.5, INF, 0.0, None), (-2.0, 1e308, 1e308, None), (-1e308, 1e308, INF, None),
    ] {
        let (a, b) = choose(n, k);
        same(a, v);
        assert_eq!(b, w, "{n} {k}");
    }
    assert_eq!(factorial(-0.5), (1.772453850905516, None));
    assert_eq!(factorial(171.0), (INF, None));
    assert!(factorial(-2.0).0.is_nan() && factorial(-2.0).1 == Some(NaNsProduced));
    assert!(factorial(-INF).1 == Some(NaNsProduced) && factorial(NAN).1.is_none());
}
#[test]
fn ties_decided_by_the_exact_integer() {
    // m odd with m^2 of 54 bits: n = m 2^e gives n(n-1)/2 = (m^2 2^e - m) 2^(e-1), just below the tie m^2,
    // by a part of about 2^-(e+27), which for large e no fixed number of guard bits shows
    for e in [60, 85, 100, 200, 400] {
        for m in [(1u64 << 27) - 1, (1 << 27) - 3, 3 * (1 << 25) + 1] {
            assert_eq!(64 - (m * m).leading_zeros(), 54);
            let n = m as f64 * 2f64.powi(e);
            let want = (m * m - 1) as f64 * 2f64.powi(2 * e - 1);
            assert_eq!(comb(n, 2.0), want, "{m} {e}");
            // n(n+1)/2 = C(n+1, 2) lies above it
            assert_eq!(comb_repetition(n, 2.0), (m * m + 1) as f64 * 2f64.powi(2 * e - 1), "{m} {e}");
            assert_eq!(perm(n, 2.0), want * 2.0);
            assert_eq!(combinatorial_check::comb(n, 2.0, want), combinatorial_check::Verdict::Right);
        }
    }
}
#[test]
fn integers_whose_neighbours_are_not_doubles() {
    // C(n+1, 2) and C(n, 2) for n = 2^53 + 2, and S(n, n-1) = C(n, 2), S(n, n-2) = C(n, 3) + 3 C(n, 4)
    let n = 9007199254740994u128;
    same(comb_repetition(n as f64, 2.0), (n * (n + 1) / 2) as f64);
    same(r::choose(-(n as f64), 2.0).0, (n * (n + 1) / 2) as f64);
    for (n, k) in [(41275824265789280u64, 19), (9007199254740994, 7), (1 << 60, 12)] {
        let x = comb_repetition(n as f64, k as f64);
        assert_eq!(combinatorial_check::repetition(n as f64, k as f64, x), combinatorial_check::Verdict::Right);
        same(r::choose(-(n as f64), k as f64).0, if k % 2 == 1 { -x } else { x });
    }
    for (n, k) in [(11695252806639368.0, 11695252806639362.0), (9007199254740994.0, 9007199254740988.0)] {
        assert_eq!(combinatorial_check::stirling2(n, k, stirling2(n, k).unwrap()), combinatorial_check::Verdict::Right);
    }
}
#[test]
fn signs_of_underflows_for_huge_orders() {
    // Gamma(n/k + 1) < 0 for n/k in (-2, -1), > 0 in (-3, -2)
    let p = 2f64.powi(1022);
    for (n, k, neg) in [
        (-2.5 * p, p, false), (-2.75 * p, 1.1 * p, false), (-3.5 * p, p, true), (-1.5 * p, p, true), (-3.0 * p, 2.0 * p, true),
        (-1.25 * p, 0.5 * p, false), (-1.75 * p, 0.5 * p, true),
    ] {
        let v = factorialk_extended(n, k).unwrap();
        assert!(v == 0.0 && v.is_sign_negative() == neg, "{n} {k}: {v}");
        assert_eq!(combinatorial_check::multifactorial_real(n, k, v), combinatorial_check::Verdict::Right);
    }
}
#[test]
fn multifactorials_just_above_poles() {
    // n/k a little above -1, -2, ...: sin(pi r/k) with r/k next to -1 loses the distance to the pole unless r + k is
    // taken exactly. n = pole + i 2^-52; values by mpmath with 600 bits
    for (pole, i, k, want) in [
        (-3.0, 2.0, 1.5, -1269051113423859.2), (-2.0, 3.0, 1.0, -1501199875790165.8), (-2.0, 2.0, 1.0, -2251799813685248.5),
        (-4.0, 4.0, 2.0, -449169076339557.25), (-6.0, 4.0, 2.0, 112292269084889.34), (-2.5, 2.0, 1.25, -1617942522475429.5),
        (-9.0, 8.0, 3.0, 24283728551615.418), (-1.0, 1.0, 1.0, 4503599627370495.5), (-3.0, 4194304.0, 1.5, -605130726.85073),
    ] {
        let n = pole + i * f64::EPSILON;
        assert!(n > pole);
        assert_eq!(factorialk_extended(n, k), Ok(want), "{n} {k}");
        if k == 1.0 {
            assert_eq!(factorial_extended(n), want);
        }
    }
}
