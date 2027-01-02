//! Poles, zeros, infinities, NaN, signed zeros, the cut, overflow and underflow, and closed forms.
use std::f64::consts::PI;
use zeta_polylog::*;
const INF: f64 = f64::INFINITY;
const NAN: f64 = f64::NAN;
fn same(a: f64, b: f64) -> bool {
    (a.is_nan() && b.is_nan()) || a.to_bits() == b.to_bits()
}
fn c(re: f64, im: f64) -> C64 {
    C64 { re, im }
}
#[track_caller]
fn near(a: f64, b: f64) {
    // (b.is_finite(): beside an infinite b every a is within infinity)
    assert!(a == b || (b.is_finite() && (a - b).abs() <= 4.0 * f64::EPSILON * b.abs()), "{a:?} {b:?}");
}
#[track_caller]
fn is(a: C64, re: f64, im: f64) {
    assert!(same(a.re, re) && same(a.im, im), "{a:?}, not {re:?} {im:?}");
}

#[test]
fn zeta_values() {
    for (s, v) in [(1.0, INF), (0.0, -0.5), (-0.0, -0.5), (INF, 1.0), (-INF, NAN), (NAN, NAN), (60.0, 1.0), (1e300, 1.0), (1e-320, -0.5), (-1.0, -1.0 / 12.0), (-3.0, 1.0 / 120.0)] {
        assert!(same(zeta(s), v), "{s} {}", zeta(s));
        assert!(same(scipy::zeta(s, None), v) && same(matlab::zeta(s), v));
    }
    for s in [-2.0, -4.0, -300.0, -1e5, -1e300] {
        assert_eq!(zeta(s), 0.0);
        assert_eq!(zetac(s), -1.0);
    }
    for (s, v) in [(1.0, INF), (0.0, -1.5), (INF, 0.0), (-INF, NAN), (NAN, NAN), (1e300, 0.0), (1074.0, 5e-324), (1075.5, 0.0)] {
        assert!(same(zetac(s), v), "{s} {}", zetac(s));
    }
    near(zeta(2.0), PI * PI / 6.0);
    near(zetac(100.0), 7.88860905221012e-31);
    // (the poles on both sides, and signs where the value overflows)
    assert_eq!(zeta(1.0 + f64::EPSILON), 1.0 / f64::EPSILON + 1.0);
    assert_eq!(zeta(1.0 - f64::EPSILON / 2.0), -2.0 / f64::EPSILON + 1.0);
    // zeta(s) has the sign of sin(pi s/2) for s < 0
    for k in 0..400 {
        let s = -270.5 - k as f64;
        assert_eq!(zeta(s), INF.copysign((PI * s / 2.0).sin()), "{s}");
        assert_eq!(zeta(s), zetac(s));
    }
    // 1e15 = 0 mod 4, so sin(pi s/2) = -sin(pi/4)
    assert_eq!(zeta(-1e15 - 0.5), -INF);
}

#[test]
fn hurwitz_values() {
    // SciPy 1.18.1's, but for the last rows (SPEC.md, Special values)
    for (s, q, v) in [
        (1.0, 2.0, INF), (1.0, -1.0, INF), (1.0, NAN, INF), (1.0, -0.5, INF), (NAN, 1.0, NAN), (2.0, NAN, NAN), (0.5, 2.0, NAN), (-1.0, 2.0, NAN),
        (2.0, 0.0, INF), (2.0, -0.0, INF), (2.0, -1.0, INF), (2.5, 0.0, INF), (2.5, -1.0, INF), (2.5, -1.5, NAN), (INF, 0.5, INF), (INF, 1.0, 1.0),
        (2.0, INF, 0.0), (2.0, -INF, INF), (2.5, -INF, INF), (1.0, INF, INF), (2.0, 1e300, 1e-300), (400.0, 0.1, INF), (2.0, 1e-200, INF), (3.0, -1e-200, -INF),
        (INF, -1.0, INF), (INF, INF, 0.0), (INF, 2.0, 0.0), (INF, -0.5, NAN),
    ] {
        let w = scipy::zeta(s, Some(q));
        assert!(same(w, v), "{s} {q} {w}");
    }
    near(hurwitz_zeta(2.0, -0.5), 4.0 + PI * PI / 2.0);
    near(hurwitz_zeta(2.0, 0.5), PI * PI / 2.0);
    // odd s beside q = -n - 1/2: only zeta(s, n + 3/2) is left
    assert_eq!(hurwitz_zeta(21.0, -1000.5), hurwitz_zeta(21.0, 1001.5));
    // Bernoulli polynomials at s = 0, -1, -2
    for q in [-7.25, -1.0, -0.5, 0.0, 0.125, 1.0, 2.0, 3.75, 1e10] {
        near(hurwitz_zeta(0.0, q), 0.5 - q);
        near(hurwitz_zeta(-1.0, q), -(q * q - q + 1.0 / 6.0) / 2.0);
        let b3 = q * (q - 0.5) * (q - 1.0);
        assert!((hurwitz_zeta(-2.0, q) + b3 / 3.0).abs() <= 4.0 * f64::EPSILON * b3.abs(), "{q}");
    }
    // continued in s and q
    for (s, q, v) in [(0.5, 0.0, INF), (-0.5, 0.0, zeta(-0.5)), (-2.5, -1.0, NAN), (0.5, INF, -INF), (-3.0, INF, -INF), (2.0, 5e-324, INF), (-0.5, 5e-324, zeta(-0.5)), (-INF, 1.0, NAN)] {
        assert!(same(hurwitz_zeta(s, q), v), "{s} {q} {}", hurwitz_zeta(s, q));
    }
    // overflow far to the left: zeros of the leading term, and the powers that are then left
    let s = -1e12;
    for (q, v) in [(1.0, 0.0), (0.5, 0.0), (3.0, -INF), (2.0, -1.0), (1.5, 0.0), (2.5, -INF), (0.25, INF), (0.75, -INF), (1e13, -INF), (1e300, -INF)] {
        assert_eq!(hurwitz_zeta(s, q), v, "{q}");
    }
    for (q, v) in [(1.0, 0.0), (0.5, 0.0), (3.0, -INF), (2.0, -1.0), (2.5, -INF), (0.25, INF), (0.75, -INF), (1e4, -INF)] {
        assert_eq!(hurwitz_zeta(-2000.0, q), v, "{q}");
    }
}

#[test]
fn polylog_special() {
    // z = 0, 1 and infinity; signed zeros; NaN
    is(polylog(2.5, c(0.0, 0.0)), 0.0, 0.0);
    is(polylog(-3.0, c(-0.0, -0.0)), -0.0, -0.0);
    is(polylog(3.0, c(1.0, -0.0)), zeta(3.0), -0.0);
    for s in [1.0, 0.5, 0.0, -1.0, -2.5] {
        is(polylog(s, c(1.0, 0.0)), INF, 0.0);
    }
    for z in [c(NAN, 0.0), c(0.0, NAN)] {
        is(polylog(2.0, z), NAN, NAN);
    }
    is(polylog(NAN, c(0.5, 0.0)), NAN, NAN);
    is(polylog(INF, c(0.5, -3.0)), 0.5, -3.0);
    is(polylog(-INF, c(0.5, 0.0)), INF, 0.0);
    is(polylog(-INF, c(0.5, 0.1)), NAN, NAN);
    is(polylog(2.0, c(-INF, 0.0)), -INF, 0.0);
    is(polylog(2.0, c(INF, -0.0)), -INF, -INF);
    is(polylog(1.0, c(INF, 0.0)), -INF, PI);
    is(polylog(1.0, c(3.0, INF)), -INF, PI / 2.0);
    is(polylog(0.0, c(INF, 1.0)), -1.0, 0.0);
    is(polylog(-2.0, c(INF, 1.0)), 0.0, 0.0);
    is(polylog(0.0, c(f64::MAX, f64::MAX)), -1.0, 0.5 / f64::MAX);
    is(polylog(f64::MAX, c(1.5, 0.0)), 1.5, 0.0);
    // the real axis: real below 1, the cut above it with the side given by the zero's sign
    for s in [-3.0, -2.5, 0.0, 0.5, 1.0, 2.0, 3.5, 40.0, 200.0, 1e10] {
        for x in [-1e300, -20.0, -1.0, -0.3, 1e-300, 0.2, 0.9999] {
            let (a, b) = (polylog(s, c(x, 0.0)), polylog(s, c(x, -0.0)));
            assert!(same(a.im, 0.0) && same(b.im, -0.0) && a.re == b.re && a.re == polylog_real(s, x), "{s} {x}");
        }
        for x in [1.0 + f64::EPSILON, 1.5, 4.0, 1e5, 1e300] {
            let (a, b) = (polylog(s, c(x, 0.0)), polylog(s, c(x, -0.0)));
            assert!(a.re == b.re && a.im == -b.im && a.im >= 0.0 || s < 0.0, "{s} {x} {a:?}");
            assert!(polylog_real(s, x).is_nan());
            // pi (log x)^(s-1)/Gamma(s)
            if s == 2.0 {
                near(a.im, PI * x.ln());
            }
            // continuous on either side
            let d = polylog(s, c(x, 5e-324));
            assert!(d.re == a.re && (d.im - a.im).abs() <= 5e-324 * (10.0 + 2.0 * polylog(s - 1.0, c(x, 0.0)).re.abs()), "{s} {x} {a:?} {d:?}");
        }
    }
    let v = matlab::polylog(2.0, 2.0);
    near(v.re, PI * PI / 4.0);
    near(v.im, -PI * 2f64.ln());
    is(matlab::polylog(2.0, -1.0), -PI * PI / 12.0, 0.0);
}

/// Imaginary parts of any size beside a real part: Im Li_s(x + iy) = y Li_(s-1)(x)/x.
#[test]
fn small_parts() {
    for s in [-2.5, -1.0, 0.0, 1.0, 2.0, 2.5, 30.0, 150.0] {
        for x in [-30.0f64, -0.7, 1e-200, 0.3, 0.99] {
            for e in [-1000, -900, -500, -300, -150, -121, -120, -119, -60] {
                let y = 2f64.powi(e);
                if y < x.abs() * 1e-17 {
                    let v = polylog(s, c(x, y));
                    let d = polylog_real(s - 1.0, x) / x * y;
                    assert!((v.im - d).abs() <= 4e-15 * d.abs() + 1e-322, "{s} {x:e} {e} {v:?} {d:e}");
                    assert_eq!(v.re, polylog_real(s, x));
                }
            }
        }
    }
    // tiny z: z itself
    is(polylog(2.0, c(5e-324, 5e-324)), 5e-324, 5e-324);
    is(polylog(0.0, c(-1e-310, 1e-320)), -1e-310, 1e-320);
}

#[test]
fn polylog_closed_forms() {
    let l2 = 2f64.ln();
    near(polylog_real(2.0, 0.5), PI * PI / 12.0 - l2 * l2 / 2.0);
    near(polylog_real(1.0, 0.5), l2);
    near(polylog_real(0.0, 0.5), 1.0);
    near(polylog_real(-1.0, 0.5), 2.0);
    near(polylog_real(-2.0, 0.5), 6.0);
    near(polylog_real(-3.0, 0.5), 26.0);
    let v = polylog(2.0, c(0.0, 1.0));
    near(v.re, -PI * PI / 48.0);
    near(v.im, 0.915965594177219);
    // Li_s(-1) = -(1 - 2^(1-s)) zeta(s)
    for s in [-20.5, -5.0, 0.5, 3.0, 7.25] {
        near(polylog_real(s, -1.0), -(1.0 - 2f64.powf(1.0 - s)) * zeta(s));
    }
}

/// Every pair of awkward arguments returns, with NaN only where SPEC.md says so.
#[test]
fn awkward() {
    awkward_pairs(4);
}
#[test]
#[ignore = "slow"]
fn awkward_all() {
    awkward_pairs(1);
}
/// Every pair (s, q), and every `step`-th imaginary part with each.
fn awkward_pairs(step: usize) {
    let a = [0.0, 5e-324, 1e-310, 1e-200, 1e-20, 0.2499999, 0.25, 0.5, 1.0 - 1e-16, 1.0, 1.0 + 3e-16, 1.5, 2.0, 3.9999, 4.0, 7.0, 22.999, 23.0, 24.0, 110.0, 403.4, 1000.0, 1e5, 1e10, 1e17, 1e300, f64::MAX, INF, NAN];
    let all: Vec<f64> = a.iter().flat_map(|&x| [x, -x]).collect();
    for &s in &all {
        zeta(s);
        zetac(s);
        for (i, &q) in all.iter().enumerate() {
            let v = hurwitz_zeta(s, q);
            if q > 0.0 && q.is_finite() && s.is_finite() {
                assert!(!v.is_nan(), "{s} {q}");
            }
            for &y in all.iter().skip(i % step).step_by(step) {
                let v = polylog(s, c(q, y));
                if s > -1e12 && s.is_finite() && q.is_finite() && y.is_finite() {
                    assert!(!v.re.is_nan() && !v.im.is_nan(), "{s:e} {q:e} {y:e}");
                }
            }
        }
    }
}

/// Next to the cut at half-integer s, where cos(pi s) = 0: the real part comes from the small angle alone.
#[test]
fn half_integers_beside_the_cut() {
    // overflow, with the sign of the real part
    let v = polylog(-22.5, c(1.0000000000000007, 8.732550319654772e-38));
    assert!(v.re.is_infinite() && v.im.is_infinite(), "{v:?}");
    for (s, x, y) in [(-0.5, 1.0 + 4.0 * f64::EPSILON, 1e-40), (-0.5, 1.0 + 4.0 * f64::EPSILON, 1e-34), (-2.5, 1.0 + 1e-13, 1e-45), (-4.5, 1.0 + 1e-10, 1e-30)] {
        let v = polylog(s, c(x, y));
        // Gamma(1-s) |L|^(s-1) (cos, sin)((s-1)(th - pi)), th = y/(x L), L = log x; what else there is of the real part is
        // about zeta(s)
        let on = polylog(s, c(x, 0.0));
        let re = on.re - on.im * (s - 1.0) * y / (x * (x - 1.0) * (1.0 - (x - 1.0) / 2.0));
        assert!((v.re - re).abs() <= 1e-14 * re.abs(), "{s} {x} {y} {v:?} {re}");
        assert!(re.abs() > 2.0 * on.re.abs() || s == -0.5, "{re} {on:?}");
    }
}

/// On the cut at half-integer s <= -15.5 the imaginary part is beyond every multiple of the real one, which was once 0 or right to
/// 7 digits only. The real parts: FLINT.
#[test]
fn half_integers_on_the_cut() {
    for (s, x, re) in [
        (-22.5, 1.0000000000002147, 1326.0458117500805), (-23.5, 1.0000000000000127, 4959.598315042799), (-15.5, 1.0000000000009095, 0.4962712199108723),
        (-40.5, 1.0000000009313226, -5530487619164444.0), (-60.5, 1.5, 9.313983118371169e33),
    ] {
        let v = polylog(s, c(x, 0.0));
        near(v.re, re);
        assert!(v.im.abs() > 1e100, "{v:?}");
    }
}

/// z = 1 + iy: the branch point itself is on this line, so nothing is linear in y. With L = log y:
/// Li_1 = -L + i pi/2, Li_2 = pi^2/6 + i y (1 - L), Li_0 = -1 + i/y, Li_(3/2) = zeta(3/2) + Gamma(-1/2) (-iy)^(1/2).
#[test]
fn straight_above_one() {
    for y in [5e-324, 1e-310, 1e-300, 1e-200, 1e-100, 1e-40, 1e-36] {
        let z = c(1.0, y);
        let l = f64::ln(y);
        let v = polylog(1.0, z);
        near(v.re, -l);
        near(v.im, PI / 2.0);
        let v = polylog(2.0, z);
        near(v.re, PI * PI / 6.0);
        if y > 1e-307 {
            near(v.im, y * (1.0 - l));
            near(polylog(0.0, z).im, 1.0 / y);
        }
        near(polylog(0.0, z).re, -1.0);
        if y < 1e-34 {
            let v = polylog(1.5, z);
            near(v.re, zeta(1.5));
            near(v.im, (2.0 * PI).sqrt() * y.sqrt());
        }
        let v = polylog(3.0, z);
        assert!((v.im - y * PI * PI / 6.0).abs() <= 2e-15 * y + 5e-324, "{v:?}");
        // Gamma(1/2) (-iy)^(-1/2)
        let v = polylog(0.5, z);
        near(v.re, (PI / 2.0).sqrt() / y.sqrt());
        near(v.im, (PI / 2.0).sqrt() / y.sqrt());
    }
}

/// The small part at 1 + iy: (-log z)^(s-1) has the argument -(s-1)(pi/2 + y/2), which gives it at integer s, or its sign where it overflows.
#[test]
fn small_part_above_one() {
    // Gamma(8) (-log z)^-8 = 5040 y^-8 (1 + 4 i y) to first order in y
    for y in [1e-12, 1e-25, 1e-37] {
        let v = polylog(-7.0, c(1.0, y));
        near(v.re / 5040.0, y.powi(-8));
        assert!((v.im - 4.0 * 5040.0 * y.powi(-7)).abs() <= 1e-14 * v.im, "{y} {v:?}");
    }
    is(polylog(-7.0, c(1.0, 2.6e-100)), INF, INF);
    is(polylog(-7.0, c(1.0, -1e-200)), INF, -INF);
    is(polylog(-5.0, c(1.0, 1e-300)), -INF, -INF);
    // -1 + i/y and -1/y^2 - i/y: the finite parts were once off by up to 1.5e-8 for y below 2^-1022
    for y in [5e-324, 4.6926164e-316, 9.5256972706e-314, 5.79912790427908e-309, 1.1075874429159226e-308, 1.7042719137462233e-307, 1e-200, 3e-20, 0.25] {
        is(polylog(0.0, c(1.0, y)), -1.0, 1.0 / y);
        is(polylog(-1.0, c(1.0, -y)), -1.0 / (y * y), 1.0 / y);
    }
    // subnormal y: the small part is up to 2^-1074 of the other, overflows too, and was once returned as 0. Signs: FLINT
    for y in [5e-324, 1.5e-323, 1.01e-321, 1.197144e-317, 1e-310, 2.386851501e-314, 1e-300] {
        for (s, re, im) in [(-2.0, INF, -INF), (-3.0, INF, INF), (-4.0, -INF, INF), (-5.0, -INF, -INF), (-14.0, INF, -INF), (-24.0, -INF, INF)] {
            is(polylog(s, c(1.0, y)), re, im);
            is(polylog(s, c(1.0, -y)), re, -im);
        }
        // i^(1-s) (1 - (1-s) i y/2), the leading term, has these signs for every integer s
        for k in 2..400 {
            let v = polylog(-(k as f64), c(1.0, y));
            let (re, im) = [(-1.0, 1.0), (-1.0, -1.0), (1.0, -1.0), (1.0, 1.0)][k % 4];
            is(v, re * INF, im * INF);
        }
    }
}

/// Next to zeros in q of zeta(s, q), s < 0, where the powers below w cancel. Values: FLINT.
#[test]
fn next_to_zeros_in_q() {
    for (s, q, v) in [
        (-14.906707891248587, 0.7266795345760706, -8.648651577501772e-20), (-13.407025245152079, 0.8517622105145123, 2.5204158925227934e-18),
        (-11.90590281870899, 1.4758631401778723, 1.3451859920715108e-19), (-9.575268561123492, 0.3937538629613946, 1.9354100119597936e-21),
        (-8.536198948834564, 0.6342056725358882, -4.0811080113148566e-19), (-4.775733448869195, 0.1910887179260251, 3.766886169337697e-20),
    ] {
        let d = (hurwitz_zeta(s, q) - v).abs();
        assert!(d <= if s < -9.0 { 1e-28 } else { 1e-22 }, "{s} {q} {d:e}");
    }
}

/// Near the negative axis for s < -1, where the series in z loses digits, at points where one part nearly
/// vanishes, so that an error of 2^-88 of the modulus shows. Values: FLINT.
#[test]
fn small_parts_near_the_negative_axis() {
    for (s, x, y, re, im) in [
        (-17.50353669838181, -6.744205270062679, 3.0578669674956522, -250471.1961955739, -3.209670399109579e-10),
        (-17.414735477744934, -16.514765637268, 7.294877336338456, 10143.044543551474, 7.049553221330597e-12),
        (-21.96167196456614, -0.22065757907940378, 0.062314971489366634, 2133609044.338732, -2.129133552637431e-06),
        (-16.39800559843513, -0.1477794344644645, 0.04756944929407966, 7.821039896353263e-11, -38133.01699578374),
        (-13.179660530239936, -0.15312093998759252, 0.06262525494168984, -9.112297959026334e-13, 458.30059235259466),
        (-13.13312009611017, -0.15564674716704918, 0.06541226395424758, -8.963657611746276e-13, 467.16692265224043),
        (-14.692138308954442, -6.01036243200158, 0.8495746400070996, -2.251931237344488e-12, 1098.2799163030552),
        (-14.19931867698303, -7.662865786801696, 1.5738159501409514, -3.601207559247259e-14, 437.97928951974814),
        (-1.9973840540767878, -0.40369225323524954, 7.963534886159045e-11, -0.087383336080589411, -9.2033424325926308e-12),
        (-22.5, -13.656846990416279, 2.6730929103845997e-11, -45169153.299108104, -0.00025260814009238522),
    ] {
        let v = polylog(s, c(x, y));
        let (d, small, f) = if f64::abs(re) < f64::abs(im) { ((v.re - re).abs(), re, im) } else { ((v.im - im).abs(), im, re) };
        assert!(d <= 2f64.powi(-88) * f64::abs(f) + 2f64.powi(-53) * f64::abs(small), "{s} {x} {y}: 2^{}", (d / f64::abs(f)).log2());
    }
    // s - 1 is no double here, and the correction for it must stay small: the signs of the overflowing parts
    for (s, x, re, im) in [(-268435455.7, -2.0, -INF, -INF), (-268435455.6, -2.0, -INF, -INF), (-33554431.7, -3.0, -INF, INF), (-1048575.7, -3.0, INF, -INF)] {
        is(polylog(s, c(x, 1e-30)), re, im);
    }
}

#[test]
fn lerch_values() {
    let l = |x, y, s, a| lerch_phi(c(x, y), s, a);
    let real = |x, s, a| l(x, 0.0, s, a).unwrap().re;
    // Catalan's constant, pi/4, digamma's values, Euler's polynomials at s = 0, -1, -2, -3
    near(real(-1.0, 2.0, 0.5), 4.0 * 0.915965594177219);
    near(real(-1.0, 1.0, 0.5), PI / 2.0);
    near(real(-1.0, 1.0, 1.0), 2f64.ln());
    for a in [1e-300, 1e-25, 1e-10, 0.25, 0.75, 1.0, 1.5, 3.25, 100.5, 1e10, 1e80] {
        near(real(-1.0, 0.0, a), 0.5);
        assert!((real(-1.0, -1.0, a) - (a - 0.5) / 2.0).abs() <= 1e-15 * a.max(0.25), "{a}");
        near(real(-1.0, -2.0, a), a * (a - 1.0) / 2.0);
        assert!((real(-1.0, -3.0, a) - (a * a * (a - 1.5) + 0.25) / 2.0).abs() <= 2e-15 * (a * a * a).max(1.0), "{a}");
        near(real(1.0, 2.0, a), hurwitz_zeta(2.0, a));
    }
    // Phi(z, s, a) = z Phi(z, s, a+1) + a^-s, across the methods for z = -1
    for s in [-300.5, -40.0, -11.0, -10.9999, -5.5, 0.5, 1.0, 3.0, 50.0] {
        for a in [0.125, 1.0, 1.75, 7.5, 30.0, 63.0, 64.0, 400.0, 481.0, 5000.0] {
            let (u, v, w) = (real(-1.0, s, a), real(-1.0, s, a + 1.0), a.powf(-s));
            assert!((u + v - w).abs() <= 1e-13 * w.max(u.abs()) || w.is_infinite() || u == -v, "{s} {a} {u} {v} {w}");
        }
    }
    for s in [-1.0, -3.0, -99.0] {
        assert_eq!((real(-1.0, s, 0.5), real(-1.0, s - 1.0, 1.0)), (0.0, 0.0));
    }
    near(real(0.5, 1.0, 1.0), 2.0 * 2f64.ln());
    near(real(0.5, 0.0, 7.5), 2.0);
    near(real(0.0, 3.0, 2.0), 0.125);
    // a = 1: Li_s(z)/z, with the sides of the cut
    let v = l(2.0, 0.0, 2.0, 1.0).unwrap();
    near(v.re, PI * PI / 8.0);
    near(v.im, PI * 2f64.ln() / 2.0);
    assert_eq!(l(2.0, -0.0, 2.0, 1.0).unwrap().im, -v.im);
    let v = l(0.0, 1.0, 1.0, 1.0).unwrap();
    near(v.re, PI / 4.0);
    near(v.im, 2f64.ln() / 2.0);
    is(l(1.0, -0.0, 0.5, 2.0).unwrap(), INF, -0.0);
    // s log a beyond every exponent: these once took 10^12 steps
    for (s, a, v) in [(1e12, 5e8, 0.0), (1e300, 2.0, 0.0), (1e12, 0.5, INF), (1e15, 1.0, 1.0)] {
        assert_eq!(real(-1.0, s, a), v);
    }
    // not covered, not finite, too much cancellation
    for (x, y, s, a) in [(0.6, 0.0, 2.0, 2.0), (-1.0, 1e-9, 2.0, 2.0), (0.5, 0.0, 2.0, 0.0), (0.5, 0.0, 2.0, -0.5), (NAN, 0.0, 2.0, 1.0), (0.1, 0.0, INF, 1.0), (0.1, 0.0, 2.0, INF), (-0.5, 0.0, -80.0, 0.5), (-1.0, 0.0, -2000.0, 0.5)] {
        assert_eq!(l(x, y, s, a), None, "{x} {y} {s} {a}");
    }
}

/// Phi(-1, s, a), s <= -9, to 1 ulp: Hurwitz's formula must go on until the double is settled. Values: FLINT.
#[test]
fn lerch_at_minus_one() {
    for (s, a, v) in [
        (-10.25, 0.18, -5.752234346880545), (-13.73, 2.343, -3968.7897327710625), (-9.95, 1.63, 20.5369308581095), (-9.9, 2.181, -9.325975957397196),
        (-10.75, 1.032, -55.14883857366699), (-10.15, 0.564, -29.578516167913246), (-12.35, 1.987, -298.54172008271064), (-9.58, 1.661, 5.927282574418824),
        (-13.48, 1.952, -1712.4123323230874), (-13.29, 0.519, -805.9826599987708), (-9.01, 0.353, -3.6012210504056092), (-11.71, 1.914, 41.22200141316528),
        (-9.53, 0.07, -11.567543056538742), (-10.29, 2.365, 2.172758909121778), (-11.08, 0.355, 52.62493114600402), (-11.27, 1.508, -47.78721097019591),
        (-11.34, 1.059, -126.83579745107302), (-13.64, 0.823, 33.20913287000841), (-10.29, 0.442, -28.238301767043673), (-9.94, 1.955, 1.7138505202023882),
        (-12.35, 2.288, 209.64988959121845), (-13.73, 1.828, 468.1330056187374), (-13.61, 1.509, 2699.9083116600764), (-13.4, 1.784, -641.8348374257864),
        (-9.0, 0.25, -5.479890823364258), (-15.5, 2.5, 46531.17035839558), (-20.25, 0.9, 183600005.22215137), (-9.1, 3.3, 1952.8352633429197),
    ] {
        let w = lerch_phi(c(-1.0, 0.0), s, a).unwrap().re;
        assert!((w - v).abs() <= f64::EPSILON * v.abs(), "{s} {a} {w:?} {v:?}");
    }
}

/// Beside 0 < x < 1 and for s far below 0 too the imaginary part is y Li_(s-1)(x)/x, relatively accurate.
#[test]
fn small_parts_far_left() {
    for s in [-14.5, -15.0, -15.45, -20.0, -33.5, -60.0, -128.0, -150.0, -300.0, -560.0, -1700.0] {
        for x in [1e-200, 1e-30, 1e-4, 0.0058, 0.031, 0.1, 0.24, 0.26, 0.5, 0.9, 0.9999] {
            let d = polylog_real(s - 1.0, x) / x;
            for e in [-1000, -500, -250, -140, -121, -119, -110, -95, -75] {
                let y = x * 2f64.powi(e);
                let v = polylog(s, c(x, y));
                if d.is_finite() && y > 1e-290 {
                    assert!((v.im - d * y).abs() <= 1e-15 * v.im || v.im == INF, "{s} {x:e} {e} {v:?} {:e}", d * y);
                }
            }
        }
    }
}

/// Li_s next to zeros on the negative axis for s far below 0, where terms cancel and each power has an error that grows with |s|.
/// Values: FLINT, and the plain sum in mpmath arithmetic.
#[test]
fn far_left_near_the_negative_axis() {
    for (s, x, v) in [(-337.0714476702473, -3.714680194301151e-07, 2.6906469322645074e294), (-333.1669750739374, -4.4300275128577887e-07, 2.0401023283414250e290)] {
        // (2^-96 (16 + |s|) M, M = Gamma(1-s) |log z|^(s-1), about 2^24 times the value, or less)
        let w = polylog_real(s, x);
        assert!((w - v).abs() <= 1e-15 * v, "{s} {x} {w:e}");
    }
}

/// Quantities that only choose a method must not overflow into a NaN: |z| next to 1 through a tiny part, and huge a.
#[test]
fn choices_at_the_ends_of_the_range() {
    for s in [-4286.0, -1e5, -1e9, -60.0, -17.5, -3.0, -2.5, 0.5, 3.0] {
        for e in 1..537 {
            let t = 2f64.powi(-2 * e);
            for (x, y) in [(t, 1.0), (-t, 1.0), (1.0, t), (-1.0, t), (t, 1.0 + f64::EPSILON)] {
                let v = polylog(s, c(x, y));
                assert!(!v.re.is_nan() && !v.im.is_nan(), "{s} {x:e} {y:e} {v:?}");
                // (at i and an even s the real part is 0)
                assert!(s > -4000.0 || (v.re.abs() == INF || x == 0.0 && v.re == 0.0) && v.im.abs() == INF || x.abs() == 1.0, "{s} {x:e} {y:e} {v:?}");
            }
        }
    }
    let p = |z, s, a| lerch_phi(c(z, 0.0), s, a).unwrap().re;
    near(p(0.5, -1.0, 1e301), 2e301);
    near(p(-0.5, -1e-300, 1.7e308), 1.0 / 1.5);
    near(p(0.25, -0.5, 1.5e308), 1.5e308f64.sqrt() / 0.75);
    assert_eq!(p(0.5, -1.0, f64::MAX), INF);
    for e in (0..1024).step_by(3) {
        near(p(0.5, -1.0, 2f64.powi(e)), 2.0 * 2f64.powi(e) + 2.0);
    }
}

/// Where the error estimate is beyond 2^-54 there is no value, and where it is not the value is good. (The first was once given, 0.9 ulp off.)
#[test]
fn lerch_refusals() {
    assert_eq!(lerch_phi(c(-0.0020577634976988567, 0.0), -248.4999999999971, 2.856151716945576), None);
    // (just beyond the limit of 2^-54: with 1e-15 there these came back)
    for (z, s, a) in [(-0.0234375, -111.0, 2.625), (-0.08984375, -59.0, 2.875), (-0.39453125, -23.0, 0.25), (-0.44140625, -22.0, 4.375)] {
        assert_eq!(lerch_phi(c(z, 0.0), s, a), None);
    }
    assert!(lerch_phi(c(-0.3, 0.1), -15.0, 0.7).is_some() && lerch_phi(c(0.4, 0.01), -200.0, 1.7).is_some());
}

/// q - floor(q) rounds to 1/2 at the double after -1/2, where zeta(s, r) and zeta(s, 1-r) do not cancel. Values: FLINT.
#[test]
fn next_to_minus_one_half() {
    let q = -0.49999999999999994;
    for (s, v) in [(3.0, 0.4143983221171546), (21.0, 0.00020048039614807832), (33.0, -6.139729146062543e-05), (105.0, -9.457559217478042e+17)] {
        near(hurwitz_zeta(s, q), v);
        assert_eq!(scipy::zeta(s, Some(q)), hurwitz_zeta(s, q));
        assert!(hurwitz_zeta(s, -0.5) != hurwitz_zeta(s, q) && hurwitz_zeta(s, -0.5000000000000001) != hurwitz_zeta(s, -0.5));
    }
}

/// zeta(-2, q) = -(q - 3 q^2 + 2 q^3)/6 and zeta(-4, q) = q/30 - ... for tiny q of either sign: zeta(s) itself is 0 there.
#[test]
fn tiny_q_at_even_s() {
    for q in [1e-19, 3e-25, 1e-100, 1e-290] {
        for t in [q, -q] {
            near(hurwitz_zeta(-2.0, t), -t / 6.0);
            near(hurwitz_zeta(-4.0, t), t / 30.0);
        }
    }
}

/// Correctly rounded values (FLINT) that single changes in the code move by one or more last places.
#[test]
fn last_places() {
    // the imaginary part beside the negative axis where s - 1 is no double
    for (s, x, y, v) in [
        (-7.750609792201295, -0.07620097589933894, 6.609381089246308e-20, 2.905633082155152e-19),
        (-7.754078238895079, -6.331618701575533, 5.491803801278434e-18, 9.929786336835408e-20),
        (-7.341236910283704, -1.9932078701148417, 1.7288322423949732e-18, 1.474630297477534e-18),
    ] {
        assert_eq!(polylog(s, c(x, y)).im, v, "{s} {x}");
    }
    // subnormal values, which must not be rounded twice
    for (s, q, v) in [
        (61.726260310838796, 115064.49896399702, 7.6682484936146e-310), (61.663883488767844, 111057.6424654898, 1.363405655031792e-308),
        (60.122601661344596, 153781.49187425675, 3.673387728803177e-309), (61.72666302471549, 108932.54273528687, 2.123082900262889e-308),
    ] {
        assert_eq!(hurwitz_zeta(s, q), v, "{s} {q}");
    }
    // the sum over odd n for Phi(-1, s, a) needs more than 20 terms next to s = -9
    for (s, a, v) in [(-10.083164257695206, 2.0641149913203956, -0.05850244173154667), (-9.211604704417994, 0.6002173893125239, -0.1723377670550058), (-9.0886146147955, 0.5813344280788713, 0.9925060167948043)] {
        assert_eq!(lerch_phi(c(-1.0, 0.0), s, a).unwrap().re, v, "{s} {a}");
    }
}

/// Li_s(-1) = -(1 - 2^(1-s)) zeta(s) is 0 at even s < 0, also where rounding errors would overflow.
#[test]
fn zeros_at_minus_one() {
    for k in 1..3000 {
        let s = -2.0 * k as f64;
        assert!(same(polylog_real(s, -1.0), 0.0));
        // (beside -1 it is y^2/2 Li_(s-1)(-1), see `beside_minus_one`)
        let w = polylog(s, c(-1.0, 1e-200)).re;
        assert!(w == 0.0 || (w > 0.0) == (k % 2 == 1), "{s} {w}");
        // the sign of -(1 - 2^(1-s)) zeta(s) is that of zeta(s), and zeta(1-2n) has that of (-1)^n
        let v = polylog_real(s + 1.0, -1.0);
        assert!((v > 0.0) == (k % 2 == 0), "{s} {v}");
    }
    near(polylog_real(-3.0, -1.0), 0.125);
    near(polylog_real(-5.0, -1.0), -0.25);
}

/// Subnormal s: Im Li_s(x) = pi s/log x + ... on the cut.
#[test]
fn subnormal_s_on_the_cut() {
    for s in [5e-324, 1e-315, 1e-305, 1e-200] {
        let x = 1.0000000000000002;
        let v = polylog(s, c(x, 0.0)).im;
        let d = PI * (s * 2f64.powi(52));
        assert!((v - d).abs() <= 1e-15 * d, "{s:e} {v:e} {d:e}");
    }
}

#[test]
fn nan_in_matlabs_polylog() {
    let v = matlab::polylog(2.0, NAN);
    assert!(v.re.is_nan() && v.im.is_nan());
}

/// Zeros at infinity have the sign of -(log z)^s/Gamma(s+1) and (pi - arg z)(log|z|)^(s-1)/Gamma(s).
#[test]
fn signs_at_infinity() {
    // (s + 1 rounds to 1 for the first)
    for s in [-1e-20, -5e-324] {
        let v = polylog(s, c(INF, 0.0));
        assert!(v.re.is_sign_negative() && v.im.is_sign_negative());
    }
    for s in [-0.5, -1.5, -2.5, -3.5] {
        let (v, w) = (polylog(s, c(INF, 0.0)), polylog(s, c(1e300, 1e290)));
        assert!(v.re == 0.0 && v.im == 0.0 && v.re.is_sign_negative() == (w.re < 0.0) && v.im.is_sign_negative() == (w.im < 0.0), "{s} {v:?} {w:?}");
    }
}

/// Phi(-1, s, a), s <= -9, where s/2 + a is whole or nearly: the term n = 1 of the sum vanishes and n = 3 is the value. Up to round 3 the sum
/// stopped before it. Values: the sum at 1400 bits.
#[test]
fn lerch_at_minus_one_first_term_zero() {
    for (s, a, v) in [
        (-300.5, 0.25, INF), (-500.5, 0.25, INF), (-360.625, 2.3125, INF), (-629.09765625, 0.548828125, -INF),
        (-64.5, 0.25, 3.1283083382918256e26), (-100.5, 0.25, 2.4217951983711055e60), (-104.25, 0.125, 1.337161479179025e64),
        (-104.25, 1.125, -1.337161479179025e64), (-20.25, 0.125, 0.014521065252300534), (-40.5, 0.25000000000000006, 4242215878609.818),
        (-33.5, 0.75, -24632.28109909099), (-41.0, 2.5, 16585998.481410018), (-40.0, 3.0, 1099511627775.0),
    ] {
        near(lerch_phi(c(-1.0, 0.0), s, a).unwrap().re, v);
    }
}

/// Phi(z, s, 1) beside zeros, |z| <= 1/2: there `series` refuses, and Li_s(z)/z is given with the bound of Li_s over |z| (SPEC.md,
/// claim 10), which for a one ulp off 1 is no value. Exact rationals, and FLINT for s = -3.5 and -21.5.
#[test]
fn lerch_at_one_beside_zeros() {
    for (z, s, v) in [
        (-0.1608708249228273, -3.5, 4.7868690524012761e-18), (-0.1010205144336438, -4.0, 5.6430723606292356e-17), (-0.009148694809608277, -7.0, 5.3323305354876607e-18),
        (-0.06184002609577732, -12.0, -2.9229697250191839e-17),
    ] {
        let p = 1.0 - s;
        // M = Gamma(p) |log z|^-p, Gamma(4.5) = 11.63...
        let g = if s == -3.5 { 11.631728396567448 } else { (1..p as i32).map(f64::from).product() };
        let m = g * f64::ln(-z).hypot(PI).powf(-p);
        let w = lerch_phi(c(z, 0.0), s, 1.0).expect("a = 1 is never refused for s >= -2^40").re;
        let d = (w - v).abs();
        assert!(d <= 1.2e-16 * f64::abs(v) + 2f64.powi(-85) * m.max(-z) / -z, "{z} {s} {w:e} {d:e}");
        assert_eq!(lerch_phi(c(z, 0.0), s, 1.0 + f64::EPSILON), None);
    }
    // |z| <= 1/2, z not real, next to a zero of the imaginary part: the series gives the value, with 2^-54 |f| (exact rationals)
    let w = lerch_phi(c(-0.2214104496052093, 0.009790088316171426), -16.0, 1.0).unwrap();
    near(w.re, -113627.15579526761);
    assert!((w.im + 1.0312936953193882e-11).abs() <= 2f64.powi(-54) * 113627.2, "{w:?}");
}

/// Odd s and q < 0: the nearest pole decides, also where both powers beside it are beyond any exponent.
#[test]
fn odd_s_and_negative_q_far_out() {
    for s in [2001.0, 1e13 + 1.0, 8796093022207.0, 8796093022209.0, 15916045173911.0, 1e14 + 1.0, 1e15 + 1.0, 9007199254740991.0] {
        for (q, v) in [(-2.3, -INF), (-2.7, INF), (-0.25, -INF), (-0.75, INF), (-34.5307259305817, INF), (-1e-300, -INF), (-1e15 - 0.25, -INF)] {
            assert_eq!(hurwitz_zeta(s, q), v, "{s} {q}");
            assert_eq!(scipy::zeta(s, Some(q)), v);
            assert_eq!(hurwitz_zeta(s + 1.0, q), INF);
        }
        // beside -1/2 the two powers are nearly equal: r = 1/2 + 2^-54 and 1/2 - 2^-53
        if s > 1e13 {
            assert_eq!((hurwitz_zeta(s, -0.49999999999999994), hurwitz_zeta(s, -0.5000000000000001)), (-INF, INF));
        }
        assert_eq!(hurwitz_zeta(s, -1.5), 0.0);
    }
}

/// zeta(s, q) for s < -10^11 where Gamma(1-s) (2 pi)^(s-1) and (q-1)^-s are nearly equal, q about 1 - s/(2 pi e) (or half of that, q - 1/4
/// whole and s odd): the sign, from the logarithms at 80 digits.
#[test]
fn signs_far_left() {
    for (s, q, v) in [
        (-2055406231493.0, 120343688569.49219, INF), (-42305226493087.0, 2476963883770.0034, INF), (-1434113722839658.0, 83967116858976.92, INF),
        (-500693136429.0, 14657749395.75, -INF), (-3492613755389.0, 102245973481.75, -INF), (-317584880306433.0, 9297270618309.25, -INF),
        // (the logarithms differ by 0.094 and -0.040)
        (-54321098765433.0, 3180491180933.741, INF), (-54321098765433.0, 3180491180933.742, -INF),
    ] {
        assert_eq!(hurwitz_zeta(s, q), v, "{s} {q}");
    }
    // neither the terms nor the products of two s may overflow
    assert_eq!(hurwitz_zeta(-4.9e164, 1e175), -INF);
    assert_eq!(hurwitz_zeta(-3e164, -2.1e191), INF);
    for (s, a, v) in [(1e160, 1e170, 0.0), (-1e160, 1e170, INF), (3e153, 1e154, 0.0), (1.4e154, 1e165, 0.0), (-1.4e154, 1e165, INF), (1e199, 1e200, 0.0)] {
        assert_eq!(lerch_phi(c(-1.0, 0.0), s, a).unwrap().re, v, "{s} {a}");
    }
}

/// Phi for |z| <= 1/2, s < -10^10 and large a: the powers keep their order, and the ratio of two terms, r (1 + 1/w)^-s, is the true one.
/// The value is about a^-s/(1 - z e^(-s/a)), so its real part is +inf; if the ratio stays above 3/4 there is none.
#[test]
fn lerch_far_left() {
    let p = |z, s, a| lerch_phi(c(z, 0.0), s, a).map(|v| v.re);
    // (-s log a and -s log(a+1) on both sides of 10^13)
    for i in -40..40 {
        let s = -1e13 / 1e12f64.ln() + 0.01 * i as f64;
        assert_eq!(p(-0.4, s, 1e12), Some(INF), "{s}");
    }
    assert_eq!(p(0.0, -1e13, 10.0), Some(INF));
    is(lerch_phi(c(0.1, 0.2), -1e13, 1e14).unwrap(), INF, INF);
    for (s, a) in [(-1e20, 1e21), (-1e300, 1e301), (-1e307, 1e308)] {
        assert_eq!(p(-0.4, s, a), Some(INF));
        assert_eq!(p(0.4, s, a), Some(INF));
    }
    for (z, s, a) in [(-0.4632765699523425, -423300868175.0, 30250717326.0), (-0.4, -1e300, 1e300), (0.3, -1e308, 1e201), (-0.0890374359516099, -465138762449.0, 5915097280.0), (-0.3, -1e15, 0.5)] {
        assert_eq!(p(z, s, a), None, "{z} {s} {a}");
    }
}

/// Li_s(-1 + iy), whole s < 0: Li_s(-1) = 0 for even s, so the real part begins with y^2/2 Li_(s-1)(-1) for even s and the imaginary one with
/// -y^3/2 Li_(s-2)(-1) for odd s. Both were 0 before, or noise. Values: exact rationals.
#[test]
fn beside_minus_one() {
    for (s, y, re, im) in [
        (-2.0, 1e-20, 6.249999999999999e-42, -1.25e-21), (-1.0, 1e-20, -0.25, -6.249999999999999e-62), (-4.0, 3e-12, -1.1250000000000001e-24, 7.5e-13), (-5.0, 2e-12, -0.25, -4.25e-36),
        (-20.0, 7e-13, -2.8922963691125004e-16, 0.000826370391175), (-21.0, 7e-13, -1180529130.25, -1.0379862578864408e-26), (-60.0, 1e-150, -7.62452121839381e-248, 1.524904243678762e-97),
        (-61.0, 1e-100, -1.524904243678762e53, -3.0174846598470656e-245), (-142.0, 3e-110, 8.925125357316439e-44, -5.950083571544293e66),
    ] {
        for (y, im) in [(y, im), (-y, -im)] {
            let v = polylog(s, c(-1.0, y));
            near(v.re, re);
            near(v.im, im);
        }
    }
    is(polylog(-1320.0, c(-1.0, 3.093518681171592e-89)), -INF, INF);
    is(polylog(-293.0, c(-1.0, 1.0378530501947896e-37)), -INF, -INF);
    is(polylog(-300.0, c(-1.0, -1e-20)), -INF, -INF);
    is(polylog(-1000000.0, c(-1.0, 5e-324)), -INF, INF);
    // the signs, with 2 Gamma(1-s) pi^(s-1) > 0 for -Li_-3 = -1/8 ..., over the change to the general method at y (1+|s|) = 2^-36
    for k in 1..1500 {
        let s = -(k as f64);
        for t in [-300, -60, -40, -37, -36, -35, -30] {
            let v = polylog(s, c(-1.0, 2f64.powi(t) / (1.0 + k as f64)));
            // Li_-n(-1) has the sign of -(-1)^((n+1)/2) for odd n
            let sign = |n: usize| if n % 4 == 3 { 1.0 } else { -1.0 };
            let (re, im) = if k % 2 == 0 { (sign(k + 1), -sign(k + 1)) } else { (sign(k), -sign(k + 2)) };
            assert!(v.re == 0.0 || v.re.signum() == re, "{s} {t} {v:?}");
            assert!(v.im == 0.0 || v.im.signum() == im, "{s} {t} {v:?}");
        }
    }
}

/// |z| = 1 and next to it, whole s <= -16: Li_s(z) = (-1)^(s-1) conj Li_s(z) for |z| = 1, so at +-i one part is 0, and beside it that part is
/// proportional to log|z|, which can be below the doubles. Values: exact rationals, and FLINT for the last.
#[test]
fn beside_the_unit_circle() {
    for k in 16..800 {
        let (v, w) = (polylog(-(k as f64), c(0.0, 1.0)), polylog(-(k as f64), c(-0.0, -1.0)));
        let (zero, other) = if k % 2 == 0 { ((v.re, w.re), (v.im, w.im)) } else { ((v.im, w.im), (v.re, w.re)) };
        assert!(zero.0 == 0.0 && zero.1 == 0.0 && other.0.abs() > 1e3 && other.0.abs() == other.1.abs(), "{k} {v:?} {w:?}");
    }
    for (s, x, re, im) in [
        (-69.0, -5.084574426991066e-91, -3.1982735288151394e84, -1.8423536052208087e-95), (-90.0, 3e-40, 5.51011939436602e42, -2.1136203430699545e120),
        (-51.0, 1e-150, 9.82678474578359e55, 1.6265406216711522e-243), (-415.0, -2.050345167430475e-305, INF, 1.335610753957599e219),
        // (x^2/2 is subnormal)
        (-200.0, 1e-157, -1.9179599832272486e23, INF), (-251.0, -3e-158, INF, 2.2158700261552435e132),
    ] {
        let v = polylog(s, c(x, 1.0));
        near(v.re, re);
        near(v.im, im);
    }
    is(polylog(-272.0, c(-2.004824563829361e-85, 1.0)), -INF, INF);
    is(polylog(-464.0, c(-1.3133931526594726e-297, 1.0)), -INF, INF);
}

/// Points where a single changed limit or rule in the code gives a part with too large an error. Values: FLINT, for whole s exact rationals.
#[test]
fn choices_of_the_method() {
    // where Euler and Maclaurin's formula gives way to Hurwitz's next to zeros in q
    for (s, q, v) in [(-13.678743504357158, 0.42018163287883104, 0.0004462342542239837), (-14.960199102807037, 0.7589921686922987, 0.05076861461388478), (-14.612580258631024, 0.1562353458948025, -0.00610017114605625)] {
        // (to one ulp: a wrong choice is 6 ulps off at the first point)
        let w = hurwitz_zeta(s, q);
        assert!((w - v).abs() <= f64::EPSILON * f64::abs(v), "{s} {q} {w:e}");
    }
    for (s, x, y, re, im) in [
        // where the images are used
        (-156.9852014021709, 0.19320635292968588, 0.028516616665862176, 1.0796097777655524e227, 1.2698257356896308e244),
        (-157.09294902427385, 0.005305773315668445, 0.005296500756448463, 2.4077895894691852e168, -1.904331465359751e151),
        (-70.5, 4.051525236624899, 0.0, -2.0574623607100974e43, -3.76036270537667e90),
        (-116.49567538731102, -552983.4472295936, 530225.9476061647, -6.46047815657616e57, -1.100660517232931e41),
        // inversion from |z| = 4 on, and not from 3
        (12.131652010393879, 0.002213372658691057, 3.1547625190189, -2.3410011568943546e-18, 3.1547154034228204),
        (4.991071638121127, -3.54132352311676, 1.0607880729771612e-11, -3.2547793423170395, 9.09289807137034e-12),
        // the real part beside a zero on the negative axis, where y^2 f''/2 counts: 1.6e-11 of it here
        (-4.0, -0.1010205144336438, 6.25e-15, -5.7006607286594276e-18, -3.43714565471054e-15),
        // s - 1 is no double, and Li_-2(-1) = 0
        (-1.0000000000000002, -1.0, 1.2491190427899246e-37, -0.24999999999999994, -5.911631911691691e-54),
    ] {
        let v = polylog(s, c(x, y));
        assert!((v.re - re).abs() <= 1e-12 * f64::abs(re) && (v.im - im).abs() <= 1e-12 * f64::abs(im), "{s} {x} {y} {v:?}");
    }
    assert_eq!(polylog(-126.99999999999999, c(-1.0, 1.4115663407492389e-19)).im, -1.7918344497659573e119);
    // (with the images only from e^-1200 on, and not e^-120, this real part, 2^-54 of the other, is 1.2e-13 off)
    near(polylog(-106.0, c(0.10456227536447409, 0.054266290177177566)).re, 4.960775615693586e117);
    // z = 1 + iy where log|z| = y^2/2 underflows and y does not
    for y in [1e-160, 1e-165, 1e-169] {
        is(polylog(-3.0, c(1.0, y)), INF, INF);
        is(polylog(-2.0, c(1.0, y)), INF, -INF);
    }
    // the number of terms for Phi(-1, s, a) next to zeros in a: 2^-88 M, M = 2 Gamma(1-s) pi^(s-1) = 2^10.3 and 2^143.6
    for (s, a, v, m) in [(-12.83576271562985, 1.417881322592544, 5.544837579219091e-17, 11), (-53.960858877675065, 2.9804294388375325, -1.271858754500928e17, 144)] {
        let w = lerch_phi(c(-1.0, 0.0), s, a).unwrap().re;
        assert!((w - v).abs() <= 2f64.powi(m - 88) + 1.2e-16 * f64::abs(v), "{s} {a} {w:e}");
    }
}

/// The estimate of the error for |z| <= 1/2 counts the first term, the products and the additions, and its limit is 2^-54 |Phi|: values just
/// outside, which would come back without one of these, and values inside.
#[test]
fn the_edge_of_refusal() {
    let p = |z, s, a| lerch_phi(c(z, 0.0), s, a).map(|v| v.re);
    assert_eq!(p(-0.017262443305551725, -116.83832870935679, 0.4853850612575042), None);
    assert_eq!(p(-0.09806680272936312, -9.699814032991068, 1.6829719158496952), None);
    near(p(-0.02538020856925593, -100.17565400382188, 0.5459913509768105).unwrap(), 1.3332796800931998e90);
    // the ratio of the terms is 0.8 for all 5000
    assert_eq!(p(0.4, -1e12 * 2f64.ln(), 1e12), None);
}
