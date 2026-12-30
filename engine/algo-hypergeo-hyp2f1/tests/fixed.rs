//! Fixed numbers for every public function, output field and option. Unless a
//! comment names another source they were computed with mpmath, in more digits
//! than a double has and without the pack (scripts/fixed.py: two methods that
//! agree to 38 digits).
use spf_hyp2f1::*;
use Status::*;

const INF: f64 = f64::INFINITY;

/// v is the exact h + l to 0.51 ulp, and e is that error and little more:
/// what the pack doesn't know of the number is below 2^-59 of it.
fn fits(v: f64, e: f64, h: f64, l: f64) -> bool {
    let up = f64::from_bits(h.abs().to_bits() + 1) - h.abs();
    let d = ((v - h) - l).abs();
    d <= 0.51 * up && e >= d * (1.0 - 1e-9) && e <= d * (1.0 + 1e-9) + 1.8e-18 * h.abs() + 1e-323
}

/// tests/fixed.txt, by every function that takes the point.
#[test]
fn every_function_on_the_table() {
    let mut n = 0;
    for l in include_str!("fixed.txt").lines().filter(|l| !l.starts_with('#')) {
        let x: Vec<f64> = l.split_whitespace().filter(|s| *s != ":").map(|s| s.parse().unwrap()).collect();
        let [a, b, c, re, im, rh, rl, ih, il] = x[..] else { panic!("{l}") };
        let good = |v: Complex, s: f64| {
            assert!(v.status == Ok && fits(v.re, v.err_re, rh, rl) && fits(v.im, v.err_im, s * ih, s * il), "{l}: {v:?}");
        };
        let on_cut = im == 0.0 && re > 1.0;
        let with = |side| Options { side, ..Options::default() };
        good(complex(a, b, c, re, im), 1.0);
        good(complex(b, a, c, re, im), 1.0);
        good(complex(a, b, c, re, -im), -1.0); // the conjugate; on the cut -0 is below it
        good(complex_with(a, b, c, re, im, &with(Side::SignOfZero)), 1.0);
        good(complex_with(a, b, c, re, im, &with(Side::Above)), 1.0);
        good(complex_with(a, b, c, re, im, &with(Side::Below)), if on_cut { -1.0 } else { 1.0 });
        good(scipy_complex_status(a, b, c, re, im), 1.0);
        let m = matlab_status(a, b, c, re, im);
        good(m, if on_cut { -1.0 } else { 1.0 });
        let v = complex(a, b, c, re, im);
        assert_eq!(scipy_complex(a, b, c, re, im), (v.re, v.im));
        assert_eq!(matlab(a, b, c, re, im), (m.re, m.im));
        if im == 0.0 {
            let v = real(a, b, c, re);
            if on_cut && ih != 0.0 {
                assert!(v.status == OnCut && v.value.is_nan() && v.err == INF, "{l}: {v:?}");
                let s = scipy_real_status(a, b, c, re);
                assert!((s.value, s.err, s.status) == (INF, INF, OnCut) && scipy_real(a, b, c, re) == INF);
            } else {
                for v in [v, real_with(a, b, c, re, &with(Side::Below)), scipy_real_status(a, b, c, re)] {
                    assert!(v.status == Ok && fits(v.value, v.err, rh, rl), "{l}: {v:?}");
                }
                assert_eq!(scipy_real(a, b, c, re), v.value);
            }
        }
        n += 1;
    }
    assert_eq!(n, 53);
}

/// a = c = -1: F ends at the term in z (SciPy, the default), or it is (1-z)^-b
/// (`cancel_equal`, MATLAB). By hand: 1 + 2 z, and 1/(1-z)^2.
#[test]
fn cancel_equal() {
    let o = Options { cancel_equal: true, ..Options::default() };
    let v = real(-1., 2., -1., 0.75);
    assert!(v.value == 2.5 && v.status == Ok && v.err <= 2.5 * 1.8e-18, "{v:?}");
    let v = real_with(-1., 2., -1., 0.75, &o);
    assert!(v.value == 16. && v.status == Ok && v.err <= 16. * 1.8e-18, "{v:?}");
    assert_eq!(real_with(2., -1., -1., 0.75, &o).value, 16.);
    let v = complex_with(-1., 2., -1., 1., 0.5, &o);
    assert!((v.re, v.im) == (-4., 0.) && v.status == Ok, "{v:?}"); // 1/(-i/2)^2
    let v = complex(-1., 2., -1., 1., 0.5);
    assert_eq!((v.re, v.im, v.status), (3., 1., Ok));
    assert_eq!((scipy_real(-1., 2., -1., 0.75), scipy_complex(-1., 2., -1., 0.75, 0.)), (2.5, (2.5, 0.)));
    assert_eq!(matlab(-1., 2., -1., 0.75, 0.), (16., 0.));
    // at z = 1: 1 + 2, or no finite value; b < 0 gives 0
    assert_eq!((scipy_real(-1., 2., -1., 1.), matlab(-1., 2., -1., 1., 0.)), (3., (INF, 0.)));
    assert_eq!(matlab(-1., -0.5, -1., 1., 0.), (0., 0.));
}

/// P_300(0.4) = F(-300, 301; 1; 0.3) (DLMF 15.9.7): 224 to 256 terms and between 350 and
/// 400 bits are needed. Its value: mpmath, by the recurrence for P_n at 200 digits.
#[test]
fn limits() {
    let d = Options::default();
    // the documented limits
    assert_eq!((d.side, d.cancel_equal, d.max_terms, d.max_bits, d.max_work), (Side::SignOfZero, false, 200_000, 32_768, 120_000_000));
    let f = |o: Options| real_with(-300., 301., 1., 0.3, &o);
    let (h, l) = (-0.02012606844506383, 5.436724212509615e-19);
    for o in [d, Options { max_terms: 256, ..d }, Options { max_bits: 400, ..d }, Options { max_work: 1_000_000, ..d }, Options { max_bits: u64::MAX, max_work: u64::MAX, max_terms: u64::MAX, ..d }] {
        let v = f(o);
        assert!(v.status == Ok && fits(v.value, v.err, h, l), "{o:?} {v:?}");
    }
    for o in [Options { max_terms: 128, ..d }, Options { max_work: 1000, ..d }] {
        let v = f(o);
        assert!(v.status == NotMet && v.value.is_nan() && v.err == INF, "{o:?} {v:?}");
    }
    for o in [Options { max_terms: 192, ..d }, Options { max_bits: 0, ..d }, Options { max_bits: 256, ..d }, Options { max_bits: 300, ..d }, Options { max_bits: 350, ..d }, Options { max_work: 100_000, ..d }] {
        let v = f(o);
        // a true bound, though a poor one
        assert!(v.status == NotMet && v.err.is_finite() && (v.value - h).abs() <= v.err, "{o:?} {v:?}");
    }
    // the bound shrinks with the bits
    let e = |bits| f(Options { max_bits: bits, ..d }).err;
    assert!(e(256) > 1e6 && e(300) < 1e-3 && e(350) < 1e-18);
}

/// One part tiny, the bits for it withheld. By hand: (1-z)^4 for 1-z near
/// e^(i pi/8), in exact fractions.
#[test]
fn modulus_only() {
    let (x, y) = (0.07612046748871326, -0.3826834323650898);
    let (rh, rl, ih, il) = (-6.415268145064686e-17, -8.207092777257583e-34, 1.0, -4.982253463205345e-17);
    let v = complex_with(-4., 7., 7., x, y, &Options { max_bits: 64, ..Options::default() });
    assert!(v.status == OkModulus && fits(v.im, v.err_im, ih, il), "{v:?}");
    let e = ((v.re - rh) - rl).abs();
    assert!(e <= v.err_re && v.err_re > 1e-31 && v.err_re < 2f64.powi(-60), "{v:?}");
    let v = complex(-4., 7., 7., x, y);
    assert!(v.status == Ok && fits(v.re, v.err_re, rh, rl) && fits(v.im, v.err_im, ih, il), "{v:?}");
}

/// What every function returns with every status that has no value: the table
/// of SPEC.md, "The wrappers". The signs of the limits are derived there.
#[test]
fn statuses_without_a_value() {
    let same = |x: f64, y: f64| x == y || (x.is_nan() && y.is_nan());
    let nan = f64::NAN;
    // a, b, c, x : the status; `real`; `scipy_real`; `complex`, `scipy_complex`, `matlab`: (re, im)
    type Row = ([f64; 4], Status, f64, f64, [(f64, f64); 3]);
    let rows: [Row; 6] = [
        ([1., 2., 0., 0.5], Pole, INF, INF, [(INF, 0.); 3]),
        ([1., -0.5, 0.2, 1.], Pole, -INF, INF, [(-INF, 0.), (INF, 0.), (-INF, 0.)]),
        ([-1., 2., 3., INF], Pole, -INF, INF, [(-INF, 0.), (INF, 0.), (-INF, 0.)]),
        ([400.5, 300.25, 1.5, 0.9], Overflow, INF, INF, [(INF, 0.); 3]),
        ([1., 1., nan, 0.5], Undefined, nan, nan, [(nan, nan); 3]),
        ([1e301, 1., 2., 0.5], NotMet, nan, nan, [(nan, nan); 3]),
    ];
    for ([a, b, c, x], st, r, s, cx) in rows {
        let v = real(a, b, c, x);
        assert!(same(v.value, r) && v.err == INF && v.status == st, "{a} {b} {c} {x}: {v:?}");
        let v = scipy_real_status(a, b, c, x);
        assert!(same(v.value, s) && v.err == INF && v.status == st && same(scipy_real(a, b, c, x), s), "{a} {b} {c} {x}: {v:?}");
        for (v, w) in [complex(a, b, c, x, 0.), scipy_complex_status(a, b, c, x, 0.), matlab_status(a, b, c, x, 0.)].iter().zip(cx) {
            assert!(same(v.re, w.0) && same(v.im, w.1) && v.err_re == INF && v.status == st, "{a} {b} {c} {x}: {v:?}");
        }
        for (v, w) in [scipy_complex(a, b, c, x, 0.), matlab(a, b, c, x, 0.)].iter().zip(&cx[1..]) {
            assert!(same(v.0, w.0) && same(v.1, w.1), "{a} {b} {c} {x}: {v:?}");
        }
    }
    // a value the first pass doesn't reach, but bounds truly: dropped by the wrappers' conventions
    // (its number: mpmath, the same at 60 and at 400 digits)
    let (a, b, c, x, y) = (91.11017089498576, 92.07691316315086, -91.66484046007066, 0.5658803934421015, 0.8715379075134642);
    let v = complex_with(a, b, c, x, y, &Options::pass(0));
    assert!(v.status == NotMet && v.err_re.is_finite() && v.err_im.is_finite(), "{v:?}");
    assert!((v.re - 8.370072165979345e132).abs() <= v.err_re && (v.im + 2.1639258644986213e132).abs() <= v.err_im, "{v:?}");
    let s = as_scipy(v);
    assert!(s.re.is_nan() && s.im.is_nan() && (s.err_re, s.err_im, s.status) == (v.err_re, v.err_im, NotMet));
    // the later passes reach it
    let s = scipy_complex_status(a, b, c, x, y);
    assert!((s.re, s.im, s.status) == (8.370072165979345e132, -2.1639258644986213e132, Ok), "{s:?}");
}

/// An integer power of a negative base, by its logarithm: c = b, so F = (1-z)^-a
/// = (-1/2)^-a. By hand: a = 40 and 41 give 2^40 and -2^41 (in the table too).
#[test]
fn powers_of_a_negative_base() {
    for (a, y) in [(33., -8589934592.), (34., 17179869184.), (40., 1099511627776.), (41., -2199023255552.)] {
        let (v, w) = (real(a, 2.5, 2.5, 1.5), complex(a, 2.5, 2.5, 1.5, -0.));
        assert!((v.value, v.status) == (y, Ok) && (w.re, w.im, w.status) == (y, 0., Ok), "{a}: {v:?} {w:?}");
    }
}

/// Polynomials that are exactly 0, though no term is a double: only the exact
/// sum can say so (`err` 0). By hand, or by exact fractions: 1 - 4/3 z; 1 - 3 z
/// + 2 z^2; and so on.
#[test]
fn exact_zeros() {
    for (a, b, c, x) in [(-1., 4., 3., 0.75), (-2., 3., 2., 0.5), (-2., 4., 1.5, 0.25), (-2., 4., 3.5, 0.75), (-2., -2.5, 1.5, -3.), (-3., -5.5, -3.75, 0.5), (-3., -3.5, -4.5, 3.)] {
        assert_eq!(real(a, b, c, x), Real { value: 0., err: 0., status: Ok }, "{a} {b} {c} {x}");
        assert_eq!(real(b, a, c, x), Real { value: 0., err: 0., status: Ok }, "{b} {a} {c} {x}");
    }
    // 1 - 4/3 (3/4 + i) = -4/3 i
    let v = complex(-1., 4., 3., 0.75, 1.);
    assert!((v.re, v.err_re, v.status) == (0., 0., Ok) && fits(v.im, v.err_im, -4. / 3., -7.401486830834377e-17), "{v:?}");
}

/// Next to the limits of work, where `NotMet` begins. Its number: mpmath, 500 digits.
#[test]
fn near_the_limits() {
    let v = real(-2440.752043780365, 425.2408443853827, 25533.537488125203, -2.843436693770659);
    assert!(v.status == Ok && fits(v.value, v.err, 1.9545451401212312e56, 6.553956880501036e+39), "{v:?}");
    // 1 + z next to the largest double: a true bound, 3.5e-30 of the value
    let v = real(-1., -2.5, 2.5, -4.87909255797641e303);
    assert!(v.value == -4.87909255797641e303 && v.status == Ok && v.err >= 1. && v.err < 1e275, "{v:?}");
}
