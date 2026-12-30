use spf_hyp2f1::*;

fn close(x: f64, y: f64) -> bool {
    // the same double or a neighbour
    x == y || (x.to_bits() as i64).wrapping_sub(y.to_bits() as i64).abs() <= 1
}

/// tests/reference.txt (scripts/reference.py): values two methods agree on. On
/// the cut a part written as 0 is only known to be below 1e-30 of the modulus.
#[test]
fn reference_table() {
    let mut n = 0;
    for l in include_str!("reference.txt").lines().filter(|l| !l.starts_with('#')) {
        let x: Vec<f64> = l.split_whitespace().filter(|s| *s != ":").map(|s| f64::from_bits(u64::from_str_radix(s, 16).unwrap())).collect();
        let v = complex(x[0], x[1], x[2], x[3], x[4]);
        if v.status == Status::Overflow {
            assert!(x[5].is_infinite() || x[6].is_infinite(), "{x:?} {v:?}");
        } else {
            assert_eq!(v.status, Status::Ok, "{x:?}");
            let cut = x[4] == 0.0 && x[3] > 1.0;
            let fits = |v: f64, r: f64| close(v, r) || (cut && r == 0.0 && v.abs() <= 1.1e-30 * x[5].hypot(x[6]));
            assert!(fits(v.re, x[5]) && fits(v.im, x[6]), "{x:?} {v:?}");
            let up = |v: f64| f64::from_bits(v.abs().to_bits() + 1) - v.abs();
            let tight = |v: f64, e: f64| e <= 0.51 * up(v) + 1e-323;
            assert!(tight(v.re, v.err_re) && tight(v.im, v.err_im), "{x:?} {v:?}");
        }
        if x[4] == 0.0 && x[3] < 1.0 {
            let r = real(x[0], x[1], x[2], x[3]);
            assert_eq!((r.value, r.status), (v.re, v.status));
        }
        n += 1;
    }
    assert!(n >= 2100, "{n}");
}

/// Closed forms (DLMF 15.4) with the standard library's functions, to 1e-14.
#[test]
fn closed_forms() {
    let near = |x: f64, y: f64| assert!((x - y).abs() <= 1e-14 * y.abs(), "{x} {y}");
    for i in 1..200 {
        let z = i as f64 / 200.0;
        near(real(1., 1., 2., z).value, -(-z).ln_1p() / z);
        near(real(1., 1., 2., -7. * z).value, (7. * z).ln_1p() / (7. * z));
        near(real(0.5, 1., 1.5, z * z).value, z.atanh() / z);
        near(real(0.5, 1., 1.5, -9. * z * z).value, (3. * z).atan() / (3. * z));
        near(real(0.5, 0.5, 1.5, z * z).value, z.asin() / z);
        near(real(-1.7, 3.3, 3.3, z).value, (1. - z).powf(1.7));
    }
    // F(a, 1-a; 1/2; -z^2) = ((sqrt(1+z^2)+z)^(2a-1) + (sqrt(1+z^2)-z)^(2a-1)) / (2 sqrt(1+z^2)) (DLMF 15.4.14)
    for i in 1..100 {
        let (z, a) = (i as f64 / 16.0, 0.3 + i as f64 / 50.0);
        let r = (1. + z * z).sqrt();
        let y = ((r + z).powf(2. * a - 1.) + (r - z).powf(2. * a - 1.)) / (2. * r);
        let v = real(a, 1. - a, 0.5, -z * z);
        assert!((v.value - y).abs() <= 1e-12 * y, "{} {y}", v.value);
    }
}

/// The transformations of DLMF 15.8.1, 15.5(ii)'s contiguous relation 15.5.11.
#[test]
fn identities() {
    let mut s = 1u64;
    let mut u = |a: f64, b: f64| {
        s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        a + (b - a) * ((s >> 11) as f64 / (1u64 << 53) as f64)
    };
    for _ in 0..2000 {
        // (multiples of 1/64: c - a and the like are exact)
        let mut q = || (u(-6., 6.) * 64.).round() / 64.;
        let (a, b, c) = (q(), q(), q() + 1. / 128.);
        let z = (u(-3., 3.), u(-3., 3.));
        let f = |a, b, c| {
            let v = complex(a, b, c, z.0, z.1);
            assert_eq!(v.status, Status::Ok);
            (v.re, v.im)
        };
        // (c-a) F(a-1) + (2a-c+(b-a)z) F(a) + a(z-1) F(a+1) = 0
        let (l, m, h) = (f(a - 1., b, c), f(a, b, c), f(a + 1., b, c));
        let k1 = c - a;
        let k2 = (2. * a - c + (b - a) * z.0, (b - a) * z.1);
        let k3 = (a * (z.0 - 1.), a * z.1);
        let t = [(k1 * l.0, k1 * l.1), (k2.0 * m.0 - k2.1 * m.1, k2.0 * m.1 + k2.1 * m.0), (k3.0 * h.0 - k3.1 * h.1, k3.0 * h.1 + k3.1 * h.0)];
        let size: f64 = t.iter().map(|x| x.0.hypot(x.1)).sum();
        let sum = (t[0].0 + t[1].0 + t[2].0).hypot(t[0].1 + t[1].1 + t[2].1);
        assert!(sum <= 4e-15 * size, "{a} {b} {c} {z:?}: {sum:e} of {size:e}");
        // symmetric in a and b, and conjugation, bit for bit or nearly
        let (g, w) = (f(b, a, c), complex(a, b, c, z.0, -z.1));
        assert!(close(g.0, m.0) && close(g.1, m.1) && close(w.re, m.0) && close(w.im, -m.1));
    }
}

/// `hypergeom` on the cut is the limit from below. The value: DLMF 15.8.2 at x - 0i, with gamma functions and the series in 1/x at
/// 80 digits (mpmath 1.3.0), and mpmath's own hyp2f1 at x - 1e-70i, which agree to 20 digits.
#[test]
fn matlab_on_the_cut() {
    let v = matlab(0.75, 1.5, 2.25, 3.5, 0.);
    assert!(close(v.0, -0.2535746201551193) && close(v.1, -0.8516739820089018), "{v:?}");
    // equal parameters cancel, nonpositive integers as well
    assert_eq!(matlab(-1., 2., -1., 0.5, 0.), (4., 0.));
    assert_eq!(matlab(1., 2., 0., 0., 0.), (1., 0.));
}

#[test]
fn special_values() {
    let inf = f64::INFINITY;
    let r = |a, b, c, x| {
        let v = real(a, b, c, x);
        (v.value, v.status)
    };
    use Status::*;
    // z = 0, a = 0, c a nonpositive integer
    assert_eq!(r(1., 2., 3., -0.), (1., Ok));
    assert_eq!(r(1., 2., 0., 0.), (1., Ok));
    assert_eq!(r(0., 2., -1., 0.5), (1., Ok));
    assert_eq!(r(-1., 2., -1., 0.5), (2., Ok));
    assert_eq!(r(-1., 2., -2., 0.5), (1.5, Ok));
    assert_eq!(r(-2., 2., -1., 0.5), (inf, Pole));
    assert_eq!(r(1., 2., 0., 0.5), (inf, Pole));
    assert_eq!(r(-2.5, 1.5, -3., 0.5), (inf, Pole));
    // exact zeros
    assert_eq!(real(-1., 2., 1., 0.5), Real { value: 0., err: 0., status: Ok });
    assert_eq!(real(-1., 3., 1.5, 0.5), Real { value: 0., err: 0., status: Ok });
    // (on the cut at a half-integer phase, the real part: +0)
    for (a, b, c, x, y) in [(-0.5, 2.5, 1.5, 1.709440000587528, 0.0), (0.5, -2.5, 0.5, 1.0000000000000024, -0.0)] {
        let v = complex(a, b, c, x, y);
        assert!(v.re.to_bits() == 0 && v.err_re == 0.0 && v.status == Ok, "{v:?}");
    }
    assert_eq!(r(-0.5, 1.5, -1.5, 1.0).1, Pole); // c-a-b < 0
    assert_eq!(r(0.5, -2.5, -0.5, 1.0), (0., Ok)); // 1/Gamma(c-a), c-a = -1, c-a-b = 1.5
    // z = 1
    assert_eq!(r(0.5, 0.5, 2., 1.), (1.2732395447351628, Ok));
    assert_eq!(r(-2., 3., 1., 1.), (1., Ok));
    assert_eq!(r(0.5, 0.5, 1., 1.), (inf, Pole));
    assert_eq!(r(1., -0.5, 0.2, 1.), (-inf, Pole));
    assert_eq!(scipy_real(1., -0.5, 0.2, 1.), inf);
    // the sign of Gamma(c)/(Gamma(a)Gamma(b)) there, each factor negative in turn
    for (a, b, c) in [(0.5, 0.75, -0.5), (0.5, 0.75, -1.5), (0.5, 1.75, -2.5), (-0.5, 1.75, 0.3), (-1.5, 2.75, 0.3), (-0.5, 1.75, -0.25), (-0.5, 0.75, 0.25), (2., 3., -3.5)] {
        let (l, n) = (real(a, b, c, 1.), real(a, b, c, 1. - 1e-15));
        assert_eq!((l.status, l.value), (Pole, inf * n.value.signum()), "{a} {b} {c} {n:?}");
    }
    // z > 1
    assert!(matches!(r(1., 1., 2., 2.), (x, OnCut) if x.is_nan()));
    assert_eq!(scipy_real(1., 1., 2., 2.), inf);
    assert_eq!(r(-2., 1., 3., 3.), (0.5, Ok));
    assert_eq!(r(1.5, -2., 1.5, 1.5), (0.25, Ok));
    assert_eq!(r(3., 2., 2., 3.), (-0.125, Ok)); // (1-z)^-3
    let (up, down) = (complex(1., 1., 2., 2., 0.), complex(1., 1., 2., 2., -0.));
    assert_eq!((up.im, down.im), (1.5707963267948966, -1.5707963267948966));
    assert_eq!(complex(-0.5, 7., 7., 2., 0.).re, 0.); // sqrt(-1 - i0) = -i
    assert_eq!(complex(-0.5, 7., 7., 2., 0.).im, -1.);
    // infinite z
    assert_eq!(r(1., 2., 3., -inf), (0., Ok));
    assert_eq!(r(-1., 2., 3., -inf), (inf, Pole));
    assert_eq!(r(-1., 2., 3., inf), (-inf, Pole));
    assert_eq!(r(-0.5, 1., 3., -inf), (inf, Pole));
    assert_eq!(r(0., 1., 3., inf), (1., Ok));
    // no cut: 1/(1-z), (1-z)^-3 (1 - z/2); a cut
    assert_eq!(r(1., 2., 2., inf), (0., Ok));
    assert_eq!(r(4., 1.5, 1., inf).1, OnCut);
    assert_eq!(r(4., 3., 2., inf), (0., Ok));
    for (e, y) in [(-3., -inf), (-2., inf)] {
        let o = Options { cancel_equal: true, ..Options::default() };
        let v = real_with(-2., e, -2., inf, &o);
        assert_eq!((v.value, v.status), (y, Pole));
    }
    for (a, b, c) in [(-0.5, 1., 3.), (-0.5, 1., -0.7), (-1.5, -1.5, 0.3), (-1.5, -0.5, 0.3), (-2.5, -1.5, -4.5), (-2.5, -2.5, -4.5), (-2.5, -0.5, -0.3), (-3.5, -1.25, -5.5)] {
        // the sign at -infinity is the sign far out
        let (l, f) = (real(a, b, c, -inf), real(a, b, c, -1e60));
        assert_eq!(l.status, Pole);
        assert_eq!(l.value.signum(), f.value.signum(), "{a} {b} {c}: {f:?}");
    }
    // infinite and NaN parameters
    assert_eq!(r(1., 1., inf, 0.5), (1., Ok));
    for p in [(f64::NAN, 1., 1., 0.5), (1., 1., 1., f64::NAN), (inf, 1., 1., 0.5), (1., 1., -inf, 0.5)] {
        assert!(matches!(r(p.0, p.1, p.2, p.3), (x, Undefined) if x.is_nan()));
    }
}

/// What can't be done within the limits says so.
#[test]
fn not_met_is_reported() {
    let v = real_with(0.5, 1e6, 0.7, 0.9999, &Options::default());
    assert!(v.status == Status::NotMet && v.err == f64::INFINITY && v.value.is_nan(), "{v:?}");
    // too few terms allowed: no value, or a true bound
    let o = Options { max_terms: 100, ..Options::default() };
    let v = real_with(0.5, 0.25, 300.5, -0.999, &o);
    assert_eq!(v.status, Status::Ok);
    let v = real_with(-2000., 2001., 1., 0.3, &o);
    assert_eq!(v.status, Status::NotMet);
    // too few bits: the error bound holds all the same
    let (z, best) = (0.3, real(-300., 301., 1., 0.3));
    assert_eq!(best.status, Status::Ok);
    for bits in [128, 200, 300, 400, 500, 700] {
        let v = real_with(-300., 301., 1., z, &Options { max_bits: bits, ..Options::default() });
        assert!(v.status != Status::NotMet || v.err == f64::INFINITY || (v.value - best.value).abs() <= v.err + best.err, "{bits} {v:?}");
    }
}

/// Nearly integer differences, down to one ulp and to 1e-300.
#[test]
fn nearly_degenerate() {
    for z in [0.9, 0.999, -30.0] {
        let f = real(0.5, 0.5, 1., z).value;
        for e in [2f64.powi(-52), 1e-14, 1e-12] {
            let g = real(0.5, 0.5, 1. + e, z);
            assert_eq!(g.status, Status::Ok);
            assert!((g.value - f).abs() <= 20. * e * f + 2e-16 * f, "{z} {e}: {} {f}", g.value);
        }
        // b - a = 1e-300 and 0 differ by nothing a double can hold
        assert_eq!(real(1e-300, 2e-300, 1.5, z).value, 1.);
        assert_eq!(real(1e-300, 1.0, 1.0 + 1e-15, z).status, Status::Ok);
    }
}

/// Tiny values next to ordinary ones: a bound that underflows to 0 made these
/// `Ok` and wrong. Expected: three separate programs (DLMF 15.8.4 and
/// 15.8.2 at 400 and 900 digits, Taylor continuation, mpmath).
#[test]
fn tiny_parts() {
    for (a, b, c, x, y) in [
        (-1.5348153659500164e-293, -4.38818359375, -25.006591796875, 0.9999999999999967, 48.12771296985437),
        (-1.6719885404380932e-295, -2.914306640625, -24.101318359375, 0.9999999999999925, 0.38706850575319428),
        (-1.5e-293, -4.375, -25.0625, 1. - 2f64.powi(-48), 13.734222873433221),
    ] {
        let v = real(a, b, c, x);
        assert!(v.status == Status::Ok && close(v.value, y), "{v:?}");
    }
    let v = complex(1., 3.5, 1e-200, -1e30, 1e-300);
    assert!(v.status == Status::Ok && close(v.im, -1.2249999999999999e-234), "{v:?}");
    let v = complex(1.0684270909706316e-299, -1.0318603516249762, 3.1263127657857126, 1.8283662095106765, 0.);
    assert!(v.status == Status::Ok && close(v.im, 7.746963287046213e-303), "{v:?}");
    // Im F(x + iy) = y F'(x) for tiny y, F' = (ab/c) F(a+1, b+1; c+1)
    let mut s = 11u64;
    let mut u = |a: f64, b: f64| {
        s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        a + (b - a) * ((s >> 11) as f64 / (1u64 << 53) as f64)
    };
    for _ in 0..40 {
        let (a, b, c) = (u(0.5, 4.), u(0.5, 9.), 10f64.powf(u(-250., 0.5)));
        let (x, y) = (-(10f64.powf(u(-2., 60.))), 10f64.powf(u(-323., -270.)));
        let (v, d) = (complex(a, b, c, x, y), real(a + 1., b + 1., c + 1., x));
        // (b + 1, c + 1 are rounded: a relative 1e-13, and one least double)
        let w = d.value * (a * b) * (y / c);
        if d.status == Status::Ok && w.is_finite() && (a + 1. - 1. - a).abs() < 1e-15 {
            assert!((v.im - w).abs() <= 1e-10 * w.abs() + 5e-323 && v.err_im > 0., "{a:?} {b:?} {c:?} {x:?} {y:?}: {v:?}, not {w:e}");
        }
    }
}

/// The functions named for the user's calls never pass on a value unmet.
#[test]
fn wrappers() {
    for (a, b, c, x, y) in [(1., -4.94, 1000.5, 2., 0.), (0.5, 0.25, 1.75, 2., -0.5)] {
        let (s, m) = (scipy_complex_status(a, b, c, x, y), matlab_status(a, b, c, x, y));
        for v in [s, m] {
            assert!(v.status != Status::NotMet || (v.re.is_nan() && v.im.is_nan()), "{v:?}");
        }
        let (p, q) = (scipy_complex(a, b, c, x, y), matlab(a, b, c, x, y));
        assert!(p.0.to_bits() == s.re.to_bits() && p.1.to_bits() == s.im.to_bits() && q.0.to_bits() == m.re.to_bits() && q.1.to_bits() == m.im.to_bits());
    }
    // (beyond 1e300 the sums of the parameters could overflow)
    let v = scipy_real_status(0.5, 1e301, 2.5, 0.25);
    assert!(v.status == Status::NotMet && v.value.is_nan() && scipy_real(0.5, 1e301, 2.5, 0.25).is_nan());
    let inf = f64::INFINITY;
    assert_eq!(scipy_complex(1., -0.5, 0.2, 1., 0.), (inf, 0.));
    assert_eq!(matlab(1., -0.5, 0.2, 1., 0.), (-inf, 0.));
    assert_eq!(scipy_real_status(1., 1., 2., 2.).status, Status::OnCut);
}

/// A polynomial with one part exactly 0: the other still within 0.51 ulp by
/// its bound, not only in fact.
#[test]
fn half_exact_polynomials() {
    let up = |v: f64| f64::from_bits(v.abs().to_bits() + 1) - v.abs();
    for n in (91..180).step_by(8) {
        for k in 1..12 {
            let v = complex(-n as f64, n as f64 + 1., 1., 0.5, k as f64 / 37.);
            assert!(v.status == Status::Ok && v.re.abs() <= v.err_re && v.err_re <= 5e-324, "{n} {k} {v:?}");
            assert!(v.err_im <= 0.51 * up(v.im), "{n} {k} {v:?}: {} ulp", v.err_im / up(v.im));
        }
    }
    let v = complex(-149., 150., 1., 0.5, 0.24796034217680632);
    assert!(v.err_im <= 0.51 * up(v.im));
}

/// Any arguments: no panic, no value without its bound.
#[test]
fn corners() {
    const L: [f64; 24] = [0., -0., 5e-324, -1e-310, 1e-300, 1e-17, -1e-17, 0.5, 1., -1., 2., -2., 3., -7., 1.5, 60.5, -60., 1e10, 1e300, -1.7e308, f64::EPSILON, 0.9999999999999999, f64::INFINITY, f64::NAN];
    let o = Options { max_work: 400_000, ..Options::default() };
    let mut s = 7u64;
    for _ in 0..1200 {
        let mut p = || {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            L[(s >> 33) as usize % 24]
        };
        let (a, b, c, x, y) = (p(), p(), p(), p(), p());
        for v in [complex_with(a, b, c, x, y, &o), complex_with(a, b, c, x, 0., &Options { cancel_equal: true, ..o })] {
            match v.status {
                Status::Ok | Status::OkModulus => assert!(v.re.is_finite() && v.im.is_finite() && v.err_re.is_finite() && v.err_im.is_finite(), "{a:?} {b:?} {c:?} {x:?} {y:?} {v:?}"),
                Status::Undefined | Status::OnCut => assert!(v.re.is_nan()),
                Status::Overflow => assert!(v.re.is_infinite() || v.im.is_infinite()),
                Status::Pole => assert!(v.re.is_infinite()),
                Status::NotMet => assert!(v.err_re > 0. || v.err_im > 0.),
            }
        }
    }
}
