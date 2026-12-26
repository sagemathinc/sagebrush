//! Special values, domains, statuses and the three interfaces.
use spf_bessel_int::{self as b, matlab, r, scipy, Status::*, Value};
const INF: f64 = f64::INFINITY;
const NAN: f64 = f64::NAN;
fn is(v: Value, w: f64, s: b::Status) {
    assert!(v.status == s && (v.value == w && v.value.is_sign_negative() == w.is_sign_negative() || w.is_nan() && v.value.is_nan()), "{v:?}, not {w:e} {s:?}");
}
fn close(a: f64, w: f64) {
    assert!((a - w).abs() <= 4.5e-16 * w.abs(), "{a:e}, not {w:e}");
}
#[test]
fn at_zero() {
    is(b::j(0.0, 0.0), 1.0, Ok);
    is(b::j(1.0, 0.0), 0.0, Ok);
    is(b::j(1.0, -0.0), -0.0, Ok);
    is(b::j(2.0, -0.0), 0.0, Ok);
    is(b::j(-1.0, 0.0), -0.0, Ok);
    is(b::j(0.5, 0.0), 0.0, Ok);
    // 1/Gamma(1 - a): + for a in (0, 1), - in (1, 2), + in (2, 3)
    for (nu, s) in [(-0.5, INF), (-1.5, -INF), (-2.5, INF), (-3.25, -INF)] {
        is(b::j(nu, 0.0), s, Pole);
        is(b::i(nu, 0.0), s, Pole);
        is(b::i_scaled(nu, 0.0), s, Pole);
        // the same sign just right of 0
        assert_eq!(b::j(nu, 1e-3).value.signum(), s.signum());
        assert_eq!(b::i(nu, 1e-3).value.signum(), s.signum());
    }
    is(b::i(0.0, -0.0), 1.0, Ok);
    is(b::i(3.0, 0.0), 0.0, Ok);
    is(b::i(-3.0, 0.0), 0.0, Ok);
    for nu in [0.0, 1.0, 2.0, 0.5, 30.0, -2.0] {
        is(b::y(nu, 0.0), -INF, Pole);
        is(b::k(nu, 0.0), INF, Pole);
        is(b::k_scaled(nu, 0.0), INF, Pole);
    }
    is(b::y(-1.0, 0.0), INF, Pole);
    is(b::y(-0.5, 0.0), 0.0, Ok); // = J_(1/2)
    is(b::y(-1.5, 0.0), 0.0, Ok); // = -J_(3/2)
    for (nu, s) in [(-0.25, -INF), (-0.75, INF), (-1.25, INF), (-1.75, -INF)] {
        is(b::y(nu, 0.0), s, Pole);
        assert_eq!(b::y(nu, 1e-9).value.signum(), s.signum(), "{nu}");
    }
}
#[test]
fn at_infinity_and_nan() {
    for nu in [0.0, 1.0, -2.0, 0.5, -0.5, 100.0, 1e300] {
        is(b::j(nu, INF), 0.0, Ok);
        is(b::y(nu, INF), 0.0, Ok);
        is(b::i(nu, INF), INF, Ok);
        is(b::k(nu, INF), 0.0, Ok);
        is(b::i_scaled(nu, INF), 0.0, Ok);
        is(b::k_scaled(nu, INF), 0.0, Ok);
    }
    is(b::i(1.0, -INF), -INF, Ok);
    is(b::j(INF, 3.0), 0.0, Underflow);
    is(b::y(INF, 3.0), -INF, Overflow);
    is(b::i(INF, 3.0), 0.0, Underflow);
    is(b::k(-INF, 3.0), INF, Overflow);
    for f in [b::j, b::y, b::i, b::k, b::i_scaled, b::k_scaled] {
        is(f(INF, INF), NAN, Domain);
        is(f(NAN, 1.0), NAN, Nan);
        is(f(1.0, NAN), NAN, Nan);
        is(f(0.5, -1.0), NAN, Domain);
        is(f(-INF, -1.0), NAN, Domain);
    }
    is(b::y(0.0, -1.0), NAN, Domain);
    is(b::k(0.0, -1.0), NAN, Domain);
}
#[test]
fn range_ends() {
    is(b::j(1e300, 1.0), 0.0, Underflow);
    is(b::y(1e300, 1.0), -INF, Overflow);
    is(b::k(1e300, 1.0), INF, Overflow);
    is(b::i(0.0, 800.0), INF, Overflow);
    is(b::k(0.0, 800.0), 0.0, Underflow);
    is(b::k(300.0, 5e-324), INF, Overflow);
    is(b::j(300.0, 5e-324), 0.0, Underflow);
    is(b::j(1.0, 5e-324), 0.0, Underflow); // (half of the least double, a tie, to even)
    is(b::j(1.0, 1e-323), 5e-324, Underflow);
    is(b::y(0.0, 5e-324), -473.99907342300427, Ok);
    // beyond the arithmetic: no digits, and said so
    is(b::j(1e300, 1.5e300), NAN, NoPrecision);
    is(b::y(1e20, 1e21), NAN, NoPrecision);
    is(b::i(1e15, 0.66274341934918158e15), NAN, NoPrecision); // (exponents of 6.6e14 that cancel to 0.08)
    is(b::k(1e15, 0.66274341934918158e15), NAN, NoPrecision);
    assert_eq!(b::i(2f64.powi(45), 23318211065806.426).status, Ok); // (exponents below 2^46)
    // but where they don't cancel that far, the sign decides: here it is -1.67e283 and, a double further, 1.18e284 (mpmath)
    is(b::i(1e300, 6.627434193491816e299), 0.0, Underflow);
    is(b::k(1e300, 6.627434193491816e299), INF, Overflow);
    is(b::i(1e300, 6.627434193491817e299), INF, Overflow);
    is(b::k(1e300, 6.627434193491817e299), 0.0, Underflow);
    // but not where the answer doesn't need it: x = nu, J_nu(nu) ~ Gamma(1/3)/(2^(2/3) 3^(1/6) pi nu^(1/3)), and huge x
    close(b::j(1e300, 1e300).value, 2.678938534707747633 / (4f64.cbrt() * 3f64.powf(1.0 / 6.0) * std::f64::consts::PI) * 1e-100);
    assert_eq!(b::j(3.0, 1e308).status, Ok);
    assert_eq!(b::j(2f64.powi(43), 2f64.powi(44) * 0.7).status, Ok);
    assert_eq!(b::i_scaled(1e150, 1e299).status, Ok);
}
#[test]
fn negative_arguments() {
    for n in 0..6 {
        let n = n as f64;
        let s = if n % 2.0 == 0.0 { 1.0 } else { -1.0 };
        for m in [n, -n] {
            assert_eq!(b::j(m, -2.5).value, s * b::j(m, 2.5).value);
            assert_eq!(b::i(m, -2.5).value, s * b::i(m, 2.5).value);
            assert_eq!(b::i_scaled(m, -2.5).value, s * b::i_scaled(m, 2.5).value);
        }
        assert_eq!(b::j(-n, 2.5).value, s * b::j(n, 2.5).value);
        assert_eq!(b::y(-n, 2.5).value, s * b::y(n, 2.5).value);
        assert_eq!(b::i(-n, 2.5).value, b::i(n, 2.5).value);
    }
    assert_eq!(b::k(-2.5, 3.0), b::k(2.5, 3.0));
}
#[test]
fn half_integers_in_closed_form() {
    // DLMF 10.16.1, 10.39.1-2: the elementary functions of std are within an ulp
    for q in 1..400 {
        let x = q as f64 * 0.17;
        let a = (2.0 / (std::f64::consts::PI * x)).sqrt();
        let near = |v: Value, w: f64, m: f64| assert!((v.value - w).abs() <= 8e-16 * m, "x={x}: {v:?}, {w:e}");
        near(b::j(0.5, x), a * x.sin(), a);
        near(b::y(0.5, x), -a * x.cos(), a);
        near(b::j(-0.5, x), a * x.cos(), a);
        near(b::y(-0.5, x), a * x.sin(), a);
        near(b::i(0.5, x), a * x.sinh(), a * x.sinh());
        near(b::i(-0.5, x), a * x.cosh(), a * x.cosh());
        let k = (std::f64::consts::PI / (2.0 * x)).sqrt();
        near(b::k_scaled(0.5, x), k, k);
        near(b::k_scaled(1.5, x), k * (1.0 + 1.0 / x), k * (1.0 + 1.0 / x));
    }
}
#[test]
fn the_hardest_argument_for_the_reduction() {
    // x = 6381956970095103 2^797, the double nearest to a multiple of pi/2 relatively: cos x = -4.687165924254624e-19, so
    // Y_(1/2)(x) = -sqrt(2/(pi x)) cos x keeps all its digits
    let x = 6381956970095103.0 * 2f64.powi(797);
    let a = (2.0 / std::f64::consts::PI / x).sqrt();
    let v = b::y(0.5, x).value;
    assert!((v / a - 4.687165924254624e-19).abs() < 1e-33, "{:e}", v / a);
    assert!((b::j(0.5, x).value.abs() / a - 1.0).abs() < 4e-16);
}
#[test]
fn scipy_calls() {
    assert_eq!(scipy::jv(1.5, 2.0), b::j(1.5, 2.0).value);
    assert_eq!(scipy::jn(2.0, 2.0), scipy::jve(2.0, 2.0));
    assert_eq!(scipy::yve(2.0, 2.0), scipy::yn(2, 2.0));
    assert_eq!(scipy::kn(-2, 1.0), scipy::kv(2.0, 1.0));
    close(scipy::j0(1.0), 0.7651976865579666);
    close(scipy::j1(1.0), 0.44005058574493355);
    close(scipy::y0(1.0), 0.08825696421567697);
    close(scipy::y1(1.0), -0.7812128213002887);
    close(scipy::i0(1.0), 1.2660658777520082);
    close(scipy::i1(1.0), 0.565159103992485);
    close(scipy::k0(1.0), 0.42102443824070834);
    close(scipy::k1(1.0), 0.6019072301972346);
    close(scipy::i0e(1.0), 0.46575960759364043);
    close(scipy::i1e(-1.0), -0.20791041534970845);
    close(scipy::k0e(1.0), 1.1444630798068949);
    close(scipy::k1e(1.0), 1.636153486263258);
    close(scipy::ive(0.0, 1.0), scipy::i0e(1.0));
    close(scipy::kve(1.0, 1.0), scipy::k1e(1.0));
    for x in [INF, -INF] {
        for f in [scipy::jv, scipy::yv, scipy::iv, scipy::jve, scipy::yve, scipy::ive, scipy::kve] {
            assert!(f(1.0, x).is_nan());
        }
    }
    assert!(scipy::j0(INF).is_nan() && scipy::i0(INF).is_nan());
    assert!(scipy::kv(1.0, INF) == 0.0 && scipy::k0(INF) == 0.0 && scipy::i0e(INF) == 0.0 && scipy::i1e(-INF) == 0.0 && scipy::k1e(INF) == 0.0);
    assert!(scipy::kv(1.0, -INF).is_nan() && scipy::k0e(-1.0).is_nan());
}
#[test]
fn r_calls() {
    assert_eq!(r::bessel_j(2.0, 1.5), b::j(1.5, 2.0).value);
    assert_eq!(r::bessel_y(2.0, -1.5), b::y(-1.5, 2.0).value);
    assert_eq!(r::bessel_i(2.0, 1.5, true), b::i_scaled(1.5, 2.0).value);
    assert_eq!(r::bessel_k(2.0, 1.5, true), b::k_scaled(1.5, 2.0).value);
    assert_eq!(r::bessel_k(2.0, 1.5, false), b::k(1.5, 2.0).value);
    assert!(r::bessel_j(-1.0, 0.0).is_nan() && r::bessel_i(-1.0, 0.0, false).is_nan() && r::bessel_j(1.0, INF).is_nan());
    assert!(r::bessel_j(INF, 0.0) == 0.0 && r::bessel_y(0.0, -0.5) == 0.0);
}
#[test]
fn matlab_is_never_nan_at_finite_arguments() {
    // orders by quarters and next to them, Z from -1e-300 to -2000: NaN neither where the parts overflow nor next to it
    for q in -420..=420 {
        for off in [0.0, 1e-9, 0.07] {
            let nu = q as f64 / 4.0 + off;
            for p in (-300..=3).step_by(9).chain(-12..=3) {
                let z = -1.7 * 10f64.powi(p);
                for s in [false, true] {
                    for f in [matlab::besselj, matlab::bessely, matlab::besseli, matlab::besselk] {
                        let v = f(nu, z, s);
                        assert!(!v.re.is_nan() && !v.im.is_nan(), "{nu} {z} {s}: {v:?}");
                    }
                }
            }
        }
    }
}
#[test]
fn matlab_calls() {
    let c = |v: matlab::Complex, re: f64, im: f64| {
        close(v.re, re);
        close(v.im, im);
    };
    // (mpmath, 30 digits, on arg z = pi)
    c(matlab::besselj(0.5, -1.0, false), 0.0, 0.6713967071418031);
    c(matlab::besselj(-2.5, -3.0, true), 0.0, -0.3690407300737979);
    c(matlab::besselj(1.0, -1.0, false), -0.44005058574493355, 0.0);
    c(matlab::bessely(0.0, -1.0, false), 0.08825696421567696, 1.5303953731159331);
    c(matlab::bessely(1.25, -2.0, false), 0.18451562623753952, -0.9569214899230606);
    c(matlab::bessely(-1.5, -2.0, false), 0.0, 0.49129377868716235);
    c(matlab::besselk(0.0, -1.0, false), 0.42102443824070834, -3.9774632605064226);
    c(matlab::besselk(1.3, -2.0, false), -0.09453018913989534, -3.925118520112551);
    c(matlab::besselk(-0.75, -4.0, false), -0.008405431601775203, -32.67708173415983);
    c(matlab::besseli(0.3, -2.0, false), 1.279983495091518, 1.7617461411454682);
    c(matlab::besseli(-1.7, -1.0, false), -0.2163884968544412, -0.29783321486838636);
    // the scales: e^-|Z| for I, e^Z for K
    let e = (-4.0f64).exp();
    let (k, i) = (matlab::besselk(-0.75, -4.0, true), matlab::besseli(0.3, -2.0, true));
    assert!((k.re / (-0.008405431601775203 * e) - 1.0).abs() < 1e-15 && (k.im / (-32.67708173415983 * e) - 1.0).abs() < 1e-15);
    assert!((i.re / (1.279983495091518 * (-2.0f64).exp()) - 1.0).abs() < 1e-15);
    c(matlab::besselk(2.0, 3.0, true), b::k_scaled(2.0, 3.0).value, 0.0);
    // the sign of a zero part: + where cos or sin of pi nu is 0, else that of the true value
    let sign = |v: matlab::Complex, re: bool, im: bool| assert!((v.re == 0.0 || v.im == 0.0) && v.re.is_sign_negative() == re && v.im.is_sign_negative() == im, "{v:?}");
    for z in [-1.0, -7.0] {
        for nu in [0.5, 1.5, -0.5, -1.5, 30.5] {
            for f in [matlab::besselj, matlab::bessely, matlab::besseli, matlab::besselk] {
                let v = f(nu, z, false);
                assert!(v.re == 0.0 && v.re.is_sign_positive() && v.im != 0.0, "{nu} {z} {v:?}");
            }
        }
    }
    sign(matlab::besselj(300.75, -1e-5, false), true, false); // e^(3 pi i/4) times what underflows
    sign(matlab::besselk(0.75, -INF, true), true, true);
    sign(matlab::besseli(0.75, -INF, true), true, false);
    // z = -infinity: the limits
    let is = |v: matlab::Complex, re: f64, im: f64| assert!(v.re == re && v.im == im, "{v:?}, not ({re}, {im})");
    is(matlab::besselj(0.5, -INF, false), 0.0, 0.0);
    is(matlab::bessely(0.3, -INF, false), 0.0, 0.0);
    is(matlab::besseli(0.25, -INF, false), INF, INF);
    is(matlab::besseli(0.5, -INF, false), 0.0, INF);
    is(matlab::besseli(0.25, -INF, true), 0.0, 0.0);
    is(matlab::besselk(0.25, -INF, false), 0.0, -INF);
    is(matlab::besselk(0.25, -INF, true), 0.0, 0.0);
    assert!(matlab::besselk(INF, -1.0, false).re.is_nan());
    // overflow: each part has the sign of the true one (3.32e399 (1 - i), 1.495e399 (-1 + i))
    is(matlab::besselk(-60.25, -1e-5, false), INF, -INF);
    is(matlab::besselk(60.25, -1e-5, true), INF, -INF);
    is(matlab::bessely(-60.25, -1e-5, false), -INF, INF);
    is(matlab::besselk(-1.5, -1e-300, false), 0.0, INF); // (cos = 0; -sin(3 pi/2) K = +K)
    // I overflows, its two parts do not: cos and sin of 3 pi/4 times 1.8025e308 (mpmath)
    let v = matlab::besseli(0.75, -713.98999, false);
    assert!((v.re / -1.2745787973018625e308 - 1.0).abs() < 1e-9 && v.re == -v.im, "{v:?}");
    assert!(matlab::besselk(0.0, -900.0, false).im == -INF);
}

/// The limit of the phase, 2^46, on both sides: nu (t - atan t) for x < 4 nu, nu (asin s - s/(1 + sqrt(1 - s^2))), s = nu/x, from there
/// on, 0.9999 and 1.0001 times 2^46 (mpmath)
#[test]
fn the_largest_phase() {
    for (nu, x, fine) in [
        (2.7016058441590524e16, 2.7551081834806636e16, true),
        (2.7021462193654044e16, 2.7556592602250336e16, false),
        (1935545513493363.0, 2164005670857948.2, true),
        (1935932661310843.5, 2164438515276561.8, false),
        (40184778216401.21, 127075426432546.48, true),
        (40192815975820.43, 127100844059595.69, false),
        (701251007556634.8, 3506255037783174.0, true),
        (701391271784568.8, 3506956358922844.0, false),
        (1.407234028795387e17, 1.4072340287953871e20, true),
        (1.4075155037486414e17, 1.4075155037486414e20, false),
    ] {
        for f in [b::j, b::y] {
            assert_eq!(f(nu, x).status, if fine { Ok } else { NoPrecision }, "{nu:e} {x:e}");
        }
    }
}
/// The points of review 4 (the outside review): infinities of the wrong sign, NaN where there is a limit
#[test]
fn infinities_of_the_right_sign() {
    for x in [1.5040860561874848e17, 5.03712e16] {
        is(b::i(0.0, x), INF, Overflow);
        is(b::i(0.002704781567244861, x), INF, Overflow);
        assert!(scipy::iv(0.0, x) == INF && r::bessel_i(x, 0.0, false) == INF && matlab::besseli(0.0, x, false).re == INF);
        assert!(matlab::besselk(1.0, -x, false).im == -INF);
        is(b::k(0.0, x), 0.0, Underflow);
    }
    is(b::y(4.572765724302398e16, 255583265725682.84), -INF, Overflow);
    is(b::k(4.257635618162596e16, 1014243675346567.4), INF, Overflow);
    is(b::k_scaled(1.3548355202381478e17, 1506712043068763.0), INF, Overflow);
    // a day a step, in ns
    for day in 1..14610 {
        is(b::i(0.0, day as f64 * 86400e9), INF, Overflow);
    }
    // orders above 1e305
    for (nu, x) in [(2e305, 1e-300), (1e307, 1.0), (1.7e308, 5e-324), (1.7e308, 1.6e308), (f64::MAX, f64::MAX)] {
        is(b::i_scaled(nu, x), 0.0, Underflow);
        is(b::k_scaled(nu, x), INF, Overflow);
        let far = x > 0.7 * nu;
        is(b::i(nu, x), if far { INF } else { 0.0 }, if far { Overflow } else { Underflow });
        is(b::k(nu, x), if far { 0.0 } else { INF }, if far { Underflow } else { Overflow });
    }
    // the scaled I of a negative order, a sum with K e^-x: also where K alone has no digits
    for nu in [140737488355328.25, 281474976710656.5, 1125899906842624.25] {
        for q in [0.6627434193491816, 0.6627434193491815, 0.66274341934918, 0.8] {
            is(b::i_scaled(-nu, q * nu), 0.0, Underflow);
            is(b::i_scaled(nu, q * nu), 0.0, Underflow);
            let v = matlab::besselk(nu, -q * nu, true);
            assert!(v.re == 0.0 && v.im == 0.0, "{v:?}");
            assert_eq!(matlab::besselk(-nu, -q * nu, true), v);
        }
    }
    // K e^-x: one exponential of -(nu b + 2 x), not two that are both cut off: it was 7.7e-19 here instead of e^(1.2e37)
    let v = matlab::besselk(-2.6584559915698323e36, -2.139781705785968e34, true);
    assert!(v.re == INF && v.im == 0.0 && v.im.is_sign_negative(), "{v:?}");
    // and where K e^-x has no digits (nu b + 2 x = 0): the part that is a multiple of I alone still has a value
    let v = matlab::besselk(1e15, -0.44774320469430284e15, true);
    assert!(v.re.is_nan() && v.im == 0.0 && v.im.is_sign_negative(), "{v:?}");
    let v = matlab::besselk(1e15 + 0.5, -0.44774320469430284 * (1e15 + 0.5), true);
    assert!(v.re == 0.0 && v.im.is_nan(), "{v:?}");
    // -0 for what is negative and just below half the least double: -pi I_21(6.3e-15) e^-x
    assert!(matlab::besselk(21.0, -6.3057691512013666e-15, true).im.to_bits() == (-0.0f64).to_bits());
}
/// Signs, infinities and zeros of I, K and, for x <= nu, J and Y for orders and arguments of every size, by the sign of the exponent
/// E = sqrt(nu^2 + x^2) - nu asinh(nu/x) (I ~ e^E, K ~ e^-E), where it is large enough to be out of range. tools/sweep.py does more
#[test]
fn signs_at_every_size() {
    let mut s = 0x2545_F491_4F6C_DD1Du64;
    let mut u = || {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        (s >> 11) as f64 / 9007199254740992.0
    };
    let mut decided = 0;
    for n in 0..300_000 {
        let nu = if n % 3 == 0 { u() * 30.0 } else { 10f64.powf(1.4 + u() * 306.0 * if n % 3 == 1 { 0.06 } else { 1.0 }) };
        let x = if n % 2 == 0 { 10f64.powf(-320.0 + 628.0 * u()) } else { (nu * 10f64.powf(u() * 5.0 - 3.0)).clamp(5e-324, f64::MAX) };
        if n % 2 == 1 && nu < 1.0 {
            continue;
        }
        // (E in units of the larger; asinh(1/r) = ln((1 + sqrt(1 + r^2))/r))
        let m = nu.max(x);
        let (a, z) = (nu / m, x / m);
        let l = if nu > 0.0 { (a + a.hypot(z)).ln() - (x.ln() - m.ln()) } else { 0.0 };
        let (g, e) = (a.hypot(z) - a * l, 1e-10 / m.max(1e-300) + 1e-12 * (1.0 + a * l.abs()));
        let sign = |v: Value| v.value.is_sign_negative();
        let (i, k, ie, ke) = (b::i(nu, x), b::k(nu, x), b::i_scaled(nu, x), b::k_scaled(nu, x));
        for v in [i, k, ie, ke] {
            assert!(!sign(v) && (!v.value.is_nan() || v.status == NoPrecision), "{nu:e} {x:e} {v:?}");
        }
        assert!(!ie.value.is_nan() && !ke.value.is_nan(), "{nu:e} {x:e}");
        if g.abs() > e + 3000.0 / m {
            decided += 1;
            let (big, small) = if g > 0.0 { (i, k) } else { (k, i) };
            is(big, INF, Overflow);
            is(small, 0.0, Underflow);
        }
        if x <= nu {
            assert!(b::j(nu, x).value >= 0.0 && !sign(b::j(nu, x)) && b::y(nu, x).value < 0.0, "{nu:e} {x:e}");
        }
    }
    assert!(decided > 100_000, "{decided}");
}
/// `yn` and `kn` for orders beyond 2^53: NaN if the order is no double (the nearest one can have the other sign), else as `yv`
#[test]
fn integer_orders_that_are_no_doubles() {
    let two53 = 1i64 << 53;
    for n in [two53 + 1, -two53 - 1, (1 << 62) + 511, -(1 << 62) - 511, i64::MAX, i64::MIN + 1] {
        for x in [1.0, 9007199254740992.0, 4611686018427387904.0] {
            assert!(scipy::yn(n, x).is_nan() && scipy::kn(n, x).is_nan(), "{n} {x}");
        }
    }
    for n in [two53, -two53, two53 - 1, 1 - two53, two53 + 2, 1 << 62, i64::MIN] {
        for x in [1.0, 9007199254740992.0, 4611686018427387904.0] {
            assert_eq!(scipy::yn(n, x).to_bits(), scipy::yv(n as f64, x).to_bits(), "{n} {x}");
            assert_eq!(scipy::kn(n, x).to_bits(), scipy::kv(n as f64, x).to_bits(), "{n} {x}");
        }
    }
    assert_eq!((scipy::yn(two53 - 1, 1.0), scipy::yn(1 - two53, 1.0)), (f64::NEG_INFINITY, f64::INFINITY));
}
/// The part with sin(pi nu) at tiny orders keeps its digits, and the bits don't depend on FMA (up to round 5 they did, and the last
/// line had 9 right digits). Values: pi nu J_0(|Z|), pi nu I_0(|Z|) at 40 digits
#[test]
fn tiny_orders_off_the_axis() {
    let (n, z) = (-2.652053652313205e-308, -6.970250194675522e-292);
    assert_eq!(matlab::besselj(n, z, false).im, -8.3316722710331445726e-308);
    for scale in [false, true] {
        assert_eq!(matlab::besseli(n, z, scale).im, -8.3316722710331445726e-308);
    }
    assert_eq!(matlab::besseli(3e-308, -10.0, false).im, 2.6537504023740620969e-304);
    let (n, z) = (f64::from_bits(0x8000_0000_16c7_f162), f64::from_bits(0xc033_8dc2_14be_9aa1));
    assert_eq!(matlab::besseli(n, z, false).im, -1.6728491956092266314e-307);
    assert_eq!(matlab::besseli(n, z, false).re, b::i(0.0, -z).value);
    // small orders where the sine is not pi nu to all digits, and where it is
    let near = |v: f64, w: f64| assert!((v - w).abs() <= f64::EPSILON * w.abs(), "{v:e} {w:e}");
    near(matlab::besseli(1e-7, -2.0, false).im, 7.161528403269297632439e-7);
    near(matlab::besselj(1e-7, -2.0, false).im, 7.033738788168765387811e-8);
    near(matlab::besseli(-3e-60, -5.5, false).im, -4.023875506700042722951e-58);
}
