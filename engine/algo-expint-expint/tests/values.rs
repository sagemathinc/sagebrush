//! Values from mpmath (fixtures.txt), the examples of SciPy's pages, special values, and identities.
use spf_expint::*;
use std::f64::consts::{FRAC_PI_2, PI};
const INF: f64 = f64::INFINITY;
fn z(x: f64, y: f64) -> C64 {
    C64::new(x, y)
}
fn call(f: &str, a: &[f64]) -> C64 {
    let r = |v: f64| z(v, 0.0);
    let w = z(a[0], a.get(1).copied().unwrap_or(0.0));
    match f {
        "e1" => r(e1(a[0])),
        "e1_scaled" => r(e1_scaled(a[0])),
        "ei" => r(ei(a[0])),
        "ei_scaled" => r(ei_scaled(a[0])),
        "si" => r(si(a[0])),
        "ssi" => r(ssi(a[0])),
        "ci" => r(ci(a[0])),
        "shi" => r(shi(a[0])),
        "chi" => r(chi(a[0])),
        "li" => r(li(a[0])),
        "ep" => r(ep(a[0], a[1])),
        "ep_scaled" => r(ep_scaled(a[0], a[1])),
        "e1_c" => e1_c(w),
        "ei_c" => ei_c(w),
        "si_c" => si_c(w),
        "ssi_c" => ssi_c(w),
        "ci_c" => ci_c(w),
        "shi_c" => shi_c(w),
        "chi_c" => chi_c(w),
        "li_c" => li_c(w),
        "ep_c" => ep_c(a[0], z(a[1], a[2])),
        _ => panic!("{f}"),
    }
}
#[test]
fn mpmath_fixtures() {
    let mut n = 0;
    for l in include_str!("fixtures.txt").lines() {
        let (l, v) = l.split_once('|').unwrap();
        let bits = |s: &str| f64::from_bits(u64::from_str_radix(s, 16).unwrap());
        let mut w = l.split_whitespace();
        let f = w.next().unwrap();
        let a: Vec<f64> = w.map(bits).collect();
        let v: Vec<f64> = v.split_whitespace().map(bits).collect();
        let g = call(f, &a);
        // (an overflow in the reference is the same infinity here)
        let d = |p: f64, q: f64| if p == q { 0.0 } else { (p - q).abs() };
        let size = v.iter().fold(0f64, |s, t| if t.is_infinite() { s } else { s.hypot(*t) }).min(f64::MAX);
        let tol = (if a.len() == 1 { 4.0 } else { 1.5 }) * f64::EPSILON * size + 5e-324;
        assert!(d(g.re, v[0]) <= tol && d(g.im, v[1]) <= tol, "{f} {a:?}: {g:?}, not {v:?}");
        n += 1;
    }
    assert!(n > 2500, "{n}");
}
fn near(a: f64, b: f64, digits: i32) {
    assert!(a == b || (a - b).abs() <= 0.51 * 10f64.powi(-digits), "{a} is not {b}");
}
fn same(a: C64, re: f64, im: f64) {
    let eq = |p: f64, q: f64| p.to_bits() == q.to_bits() || p.is_nan() && q.is_nan() || p == q && p != 0.0;
    assert!(eq(a.re, re) && eq(a.im, im), "{a:?} is not {re} {im}");
}
#[test]
fn each_interface() {
    // SciPy's reference pages (BSD-3-Clause)
    assert_eq!(scipy::exp1(0.0), INF);
    assert!(scipy::exp1(-1.0).is_nan());
    let (a, b) = (scipy::exp1_c(z(-1.0, 0.0)), scipy::exp1_c(z(-1.0, -0.0)));
    near(a.re, -1.8951178163559368, 15);
    assert_eq!((a.im, b.re, b.im), (-PI, a.re, PI));
    for (x, v) in [(1.0, 0.21938393), (2.0, 0.04890051), (3.0, 0.01304838), (4.0, 0.00377935)] {
        near(scipy::exp1(x), v, 8);
        assert_eq!(scipy::expi(-x), -scipy::exp1(x));
        near(scipy::expn(1, x), v, 8);
        assert!((scipy::expn(0, x) - (-x).exp() / x).abs() < 1e-16);
    }
    assert_eq!(scipy::exp1(1000.0), 0.0);
    let e = scipy::expi_c(z(-1.0, 1e-12));
    near(e.re, -0.21938393439552062, 15);
    near(e.im, 3.1415926535894254, 14);
    assert_eq!(scipy::expi_c(z(-1.0, 0.0)).re, scipy::expi(-1.0));
    assert_eq!([0, 1, 2, 3, 4].map(|n| scipy::expn(n, 0.0)), [INF, INF, 1.0, 0.5, 1.0 / 3.0]);
    assert!(scipy::expn(-1, 1.0).is_nan() && scipy::expn(1, -1.0).is_nan() && scipy::expn_f(f64::NAN, 1.0).is_nan());
    assert_eq!(scipy::expn_f(2.999, 1.0), scipy::expn(2, 1.0));
    let (s, c) = scipy::sici(2.5);
    near(s, 1.7785201734438267, 15);
    near(c, 0.2858711963653835, 15);
    let (s, c) = scipy::sici_c(z(2.5, 3.0));
    near(s.re, 4.505735874563953, 14);
    near(s.im, 0.06863305018999577, 14);
    near(c.re, 0.0793644206906966, 14);
    near(c.im, -2.935510262937543, 14);
    let (s, c) = scipy::shichi(0.5);
    near(s, 0.5069967498196671, 15);
    near(c, -0.05277684495649357, 15);
    let (s, c) = scipy::shichi_c(z(0.5, 2.5));
    near(s.im, 1.831091777729851, 14);
    near(c.re, 0.29912435887648825, 14);
    // MATLAB's names, at arguments of ours. The values: mpmath 1.3.0 at 60 digits, by E1(x) = -Ei(-x) - i pi, Ci(x) = Ci(-x) + i pi and
    // li(x) = Ei(log(-x) + i pi) for x < 0, E_2(x) = e^-x - x E1(x) and E_-1(x) = e^-x (1 + x)/x^2
    let m = |f: fn(C64) -> C64, x: f64, y: f64, re: f64, im: f64| {
        let v = f(z(x, y));
        near(v.re, re, 14);
        near(v.im, im, 14);
    };
    m(matlab::expint, 0.7, -1.3, -0.12039226187447871, 0.21146129542331178);
    m(matlab::expint, -2.6, 0.0, -7.576114769787599, -PI);
    m(matlab::expint, 0.45, 0.0, 0.6253313163232691, 0.0);
    m(matlab::ei, -1.6, 0.0, -0.08630833369753977, 0.0);
    m(matlab::ei, 1.9, 0.0, 4.593713686953585, 0.0);
    m(matlab::ei, -0.6, 1e-10, -0.45437950318940213, 3.1415926534983246);
    m(matlab::ei, -0.6, -1e-10, -0.45437950318940213, -3.1415926534983246);
    m(matlab::sinint, -2.2, 0.0, -1.6876248272410986, 0.0);
    m(matlab::cosint, -1.7, 0.0, 0.46696836417695463, PI);
    m(matlab::cosint, 2.6, 0.0, 0.25333661606258416, 0.0);
    m(matlab::logint, -1.8, 0.0, 0.04800633252027526, 3.6740404930094456);
    m(matlab::logint, 0.35, 0.0, -0.20193210480344412, 0.0);
    m(matlab::logint, 7.5, 0.0, 5.009500143078375, 0.0);
    near(matlab::expint_n(2.0, z(0.45, 0.0)).re, 0.35622905927630216, 15);
    let v = matlab::expint_n(-1.0, z(-1.4, 0.0));
    near(v.re, -0.8275918299683008, 15);
    assert_eq!(v.im, 0.0);
    same(matlab::expint(z(f64::NEG_INFINITY, 0.0)), -INF, -PI);
    same(matlab::expint(z(INF, 0.0)), 0.0, 0.0);
    same(matlab::expint(z(0.0, 0.0)), INF, 0.0);
    same(matlab::logint(z(0.0, 0.0)), 0.0, 0.0);
    same(matlab::logint(z(1.0, 0.0)), -INF, 0.0);
    same(matlab::cosint(z(0.0, 0.0)), -INF, 0.0);
    same(matlab::ei(z(0.0, 0.0)), -INF, 0.0);
    // R's names: E1(-x) = -Ei(x), and an order is truncated
    assert_eq!(r::expint_e1(-2.35, false), -ei(2.35));
    assert_eq!(r::expint_en(0.85, 2.7, false), r::expint_e2(0.85, false));
    assert!(r::expint_en(-1.0, 3.0, false).is_nan() && r::expint_en(1.0, -1.0, false).is_nan() && r::expint_e1(0.0, false).is_nan());
    for x in [-700.0f64, -200.0, -64.0, -63.9, -5.0, -0.1, 0.1, 5.0] {
        // E_2 = e^-x - x E_1, in the real part too
        let (a, b) = (r::expint_e2(x, true), r::expint_e2(x, false));
        assert!((a - (1.0 - x * r::expint_e1(x, true))).abs() < 1e-13 * (1.0 + a.abs()) , "{x} {a}");
        assert!((b * x.exp() / a - 1.0).abs() < 2e-13, "{x} {a} {b}");
    }
}
#[test]
fn special_values() {
    let nan = f64::NAN;
    assert_eq!((e1(0.0), e1(-0.0), e1(INF), e1(1e308)), (INF, INF, 0.0, 0.0));
    assert_eq!((ei(0.0), ei(-0.0), ei(INF), ei(717.0), ei(-INF)), (-INF, -INF, INF, INF, 0.0));
    assert_eq!((si(INF), si(-INF), ci(INF), ci(-INF), ci(0.0)), (FRAC_PI_2, -FRAC_PI_2, 0.0, 0.0, -INF));
    assert!(si(-0.0).is_sign_negative() && shi(-0.0).is_sign_negative());
    assert_eq!((shi(INF), shi(-INF), chi(-INF), chi(0.0)), (INF, -INF, INF, -INF));
    assert_eq!((li(0.0), li(1.0), li(INF)), (0.0, -INF, INF));
    assert_eq!((ep(1.0, 0.0), ep(1.5, 0.0), ep(3.0, 0.0), ep(2.0, INF)), (INF, 2.0, 0.5, 0.0));
    assert_eq!((e1_scaled(INF), ei_scaled(INF), ei_scaled(0.0)), (0.0, 0.0, -INF));
    for v in [e1(-1.0), e1(nan), ei(nan), si(nan), ci(nan), ssi(nan), shi(nan), chi(nan), li(-1.0), li(nan), ep(nan, 1.0), ep(1.0, nan), ep(2.0, -1.0), ep(-20000.0, 1.0), ep(INF, 1.0), e1_scaled(nan), ei_scaled(nan)] {
        assert!(v.is_nan());
    }
    let tiny = 5e-324;
    assert_eq!((si(tiny), shi(tiny)), (tiny, tiny));
    near(e1(tiny), 743.8628562564796, 12);
    near(ci(tiny), -743.8628562564796, 12);
    // complex: the axes and the infinities
    same(e1_c(z(0.0, 0.0)), INF, -0.0);
    same(ei_c(z(0.0, 0.0)), -INF, 0.0);
    same(e1_c(z(INF, 3.0)), 0.0, -0.0);
    same(e1_c(z(2.0, -INF)), 0.0, 0.0);
    same(e1_c(z(-INF, 1.0)), -INF, INF);
    same(e1_c(z(-INF, INF)), nan, nan);
    same(e1_c(z(nan, 0.0)), nan, nan);
    same(ei_c(z(-INF, 1.0)), 0.0, PI);
    same(ei_c(z(2.0, -INF)), 0.0, -PI);
    same(ei_c(z(INF, 1.0)), INF, INF);
    same(ci_c(z(-1.0, -0.0)), ci(1.0), -PI);
    same(chi_c(z(-1.0, 0.0)), chi(1.0), PI);
    same(ci_c(z(-INF, 0.0)), 0.0, PI);
    same(si_c(z(-INF, 0.0)), -FRAC_PI_2, 0.0);
    same(ci_c(z(0.0, 2.0)), chi(2.0), FRAC_PI_2);
    same(si_c(z(0.0, -2.0)), 0.0, -shi(2.0));
    same(shi_c(z(0.0, 2.0)), 0.0, si(2.0));
    same(chi_c(z(0.0, -2.0)), ci(2.0), -FRAC_PI_2);
    same(ci_c(z(0.0, INF)), INF, FRAC_PI_2);
    same(chi_c(z(0.0, INF)), 0.0, FRAC_PI_2);
    same(shi_c(z(INF, 0.0)), INF, 0.0);
    same(shi_c(z(0.0, INF)), 0.0, FRAC_PI_2);
    for f in [e1_c, ei_c, si_c, ssi_c, ci_c, shi_c, chi_c, li_c, |w| ep_c(2.5, w)] {
        for x in [0.0, 1e-9, -2.0, 1e300, INF, -INF] {
            assert!(f(z(x, nan)).is_nan() && f(z(nan, x)).is_nan());
        }
    }
    // overflow has the signs the value just below it has
    for (x, y) in [(1.0, 25000.0), (2.0, -25000.0), (-1.0, 25000.0), (-4.0, -25000.0)] {
        for f in [si_c, ci_c] {
            let (a, b) = (f(z(x, y)), f(z(x, y / 40.0)));
            assert!(a.re == INF.copysign(b.re) && a.im == INF.copysign(b.im), "{x} {y} {a:?} {b:?}");
        }
        for f in [shi_c, chi_c, ei_c, e1_c] {
            let (a, b) = (f(z(y, x)), f(z(y / 40.0, x)));
            let ok = |a: f64, b: f64| a == INF.copysign(b) || b.abs() < 4.0;
            assert!(ok(a.re, b.re) && ok(a.im, b.im), "{y} {x} {a:?} {b:?}");
        }
    }
}
/// What the first reviews found, each by its value or its neighbours.
#[test]
fn review_findings() {
    let is = |a: C64, re: f64, im: f64| {
        let ok = |p: f64, q: f64| p == q || (p - q).abs() < 1e-3 * q.abs();
        assert!(ok(a.re, re) && ok(a.im, im), "{a:?} is not {re} {im}");
    };
    // E_p, p < -70, off the positive axis
    is(ep_c(-150.0, z(-40.0, 0.0)), -7.0119e20, 0.0);
    is(ep_c(-200.0, z(-50.0, 10.0)), 1.946e31, -4.520e31);
    is(ep_c(-1000.0, z(300.0, 500.0)), 5.93e-134, 7.89e-135);
    is(ep_c(-300.0, z(-60.0, 0.0)), -1.829e79, 0.0);
    is(ep_c(-220.0, z(0.0, 80.0)), 0.001878, -5.971);
    is(ep_c(-300.5, z(-40.0, 1.0)), -4.371e132, 1.439e132);
    is(ep_c(-1000.0, z(100.0, 50.0)), INF, INF);
    is(ep_c(-336.0, z(2.7e-42, -3.48)), INF, INF);
    // p above 2^53
    assert!((ep(3.736690235765616e16, 2.999999902690718) / 1.33238427783157e-18 - 1.0).abs() < 2e-14);
    // the signs and the parts of overflows
    is(e1_c(z(-30000.0, 10000.0)), INF, INF);
    is(e1_c(z(-20001.0, 20001.0)), -INF, INF);
    is(ei_c(z(30000.0, -10000.0)), -INF, -INF);
    is(ssi_c(z(1.0, 30000.0)), INF, INF);
    is(ssi_c(z(-1000.0, 30000.0)), si_c(z(-1000.0, 30000.0)).re, si_c(z(-1000.0, 30000.0)).im);
    is(ep_c(2.0, z(-1000.0, 1e-300)), -INF, 1.97204e131);
    is(ep_c(2.0, z(-801.0, 1e-60)), -INF, 9.2638e284);
    is(ep_c(1005.0, z(-1000.0, 1.0)), -INF, -INF);
    is(ep_c(990.0, z(-1000.0, 1.0)), -INF, -INF);
    // tiny arguments
    is(z(ep(0.01, 1e-305), ep(1e-10, 1e-303)), 8.9648e301, 9.99999930e302);
    is(ci_c(z(1e-310, 1e-323)), -713.2241631632527, 1e-323 / 1e-310);
    is(ci_c(z(0.0, 1e-310)), -713.2241631632527, FRAC_PI_2);
    is(chi_c(z(1e-310, 0.0)), -713.2241631632527, 0.0);
    is(matlab::coshint(z(1e-310, 0.0)), -713.2241631632527, 0.0);
    assert_eq!((r::expint_e2(-INF, false), r::expint_e2(-INF, true)), (-INF, 0.0));
    // on the cut, far out: the imaginary part is -pi |x|^(p-1)/Gamma(p) (integers: -pi x^(n-1)/(n-1)!)
    is(ep_c(3.0, z(-1000.0, 0.0)), INF.copysign(ep_c(3.0, z(-1000.0, 1e-300)).re), -PI * 1e6 / 2.0);
    is(ep_c(0.5, z(-1e6, -0.0)), -INF, 1e-3 * PI.sqrt());
    is(ep_c(-0.5, z(-1e4, 0.0)), -INF, PI * 1e-6 / (2.0 * PI.sqrt()));
    is(ep_c(-154.99999907787904, z(-745.059591177048, 0.0)), -INF.copysign(-ep_c(-155.0, z(-745.059591177048, 0.0)).re), 1.2033685735539546e-180);
    let t = -PI * 0.01f64.powi(19) / 121645100408832000.0;
    for y in [0.0, 1e-80, 1e-300] {
        is(ep_c(20.0, z(-0.01, y)), 1.0106 / 19.0, t);
    }
    is(ep_c(20.0, z(-0.01, 1e-56)), 1.0106 / 19.0, t - 1e-56 / 18.0);
    // second round: p a multiple of 1/2 on and next to the cut, where one part of Gamma(1-p) z^(p-1) is exactly 0
    for (p, x, y, re, im) in [
        (-200.5, -1.0, 0.0, -0.0134239, INF),
        // subnormal p: the imaginary part on the cut is pi p/|z|
        (-5e-324, -5.301141149264943e-76, -0.0, -1.0 / 5.301141149264943e-76, -2.92796e-248),
        (-2.5e-323, -3e-323, -0.0, -INF, -2.617994),
        (-1000.5, -100.0, 0.0, -2.4406e40, INF),
        (-50.5, -1.0, 0.0, -0.0517953, 2.16668e65),
        (-30.5, -1.0, 0.0, -0.0837165, 1.47092e33),
        (-4.5, -1e-100, 0.0, -0.181818, INF),
        (-1074.5, -0.05, 0.0, -0.000977426, INF),
        (-100.5, -10.0, 0.0, -197.7046, 2.96229e57),
        (-2.5, -1e-10, 0.0, -0.285714, 3.32335e35),
        (-10.5, -0.01, 0.0, -0.0877602, 1.18994e30),
        (0.5, -1e-60, 0.0, -2.0, -1.772454e30),
        (-4.5, -9.1e-161, 9.6e-260, -INF, INF),
        (-12.5, -6.98e-113, 5.6e-177, -INF, INF),
        // 1 < p < 1.5, tiny z
        (1.4, 1e-100, 1e-120, 2.5, -1.4892e-60),
        (1.4, 1e-150, 1e-165, 2.5, -1.4892e-75),
        (1.4, 1e-86, 1e-140, 2.5, -5.9286e-89),
        (1.4, -1e-86, 1e-140, 2.5, -1.4096e-34),
        (1.36, -3.4e-201, 0.0, 1.0 / 0.36, -2.3933e-72),
        // |z| < 1e-290; p next to 0
        (2.5, 1e-291, 1e-300, 1.0 / 1.5, -2e-300),
        (1.5, -1e-295, 0.0, 2.0, -1.121e-147),
        (1e-250, -3.0, 1e-80, -6.69518, 4.46345e-80),
        (1e-50, -3.0, 1e-80, -6.69518, -PI / 3.0 * 1e-50),
    ] {
        is(ep_c(p, z(x, y)), re, im);
        is(ep_c(p, z(x, -y)), re, -im);
    }
    // at the neighbours of a half-integer the real part is 1e-13 or so of the imaginary one, either sign
    assert_eq!(ep_c((-200.5f64).next_up(), z(-1.0, 0.0)).re.abs(), INF);
    assert!(ep_c((-200.5f64).next_up(), z(-1.0, 0.0)).re == -ep_c((-200.5f64).next_down(), z(-1.0, 0.0)).re);
    // given up: NaN, never a value
    assert!(ep_c(1e5, z(-1e5, 1.0)).is_nan() && ep_c(1e70, z(-1e70, 1e40)).is_nan());
    // third round: subnormal parts next to p = 2.25, exact -1.3074909106755745e-315, -5.7740433809009e-312, ... (4.5 units of
    // 2^-1074 off before)
    for (p, x, y, im) in [
        (2.2662643927877535, -5.5179e-319, 3.48138273e-316, -1.3074909106755745e-315),
        (2.2501838948854593, 1.19e-320, 7.110970202484e-312, -2.8422973452148302e-311),
        (2.2590931752881205, 0.0, 1.49601523381e-312, -5.7740433809009e-312),
        (2.25000869417925, 0.0, 4.724654876e-315, -1.8897962295e-314),
    ] {
        let v = ep_c(p, z(x, y)).im;
        assert!((v - im).abs() <= f64::from_bits(1), "ep_c({p}, {x} + {y}i).im = {v}, not {im}");
    }
}
/// What the fourth reviews found.
#[test]
fn fourth_review_findings() {
    // SciPy 1.18.1's sici and shichi on the negative axis: Im of the second value is +pi for either zero from |x| = 0.8 on, and has
    // the zero's sign below; recorded values: x, Re of sici's two values, of shichi's two values
    for (x, si, ci, shi, chi) in [
        (-1e-300, -1e-300, -690.1983122333121, -1e-300, -690.1983122333121),
        (-1e-9, -1e-9, -20.146050172044877, -1e-9, -20.146050172044877),
        (-0.5, -0.49310741804306674, -0.17778407880661287, -0.5069967498196671, -0.05277684495649357),
        (-0.79, -0.7631163804206255, 0.18946982897517559, -0.8179093784421655, 0.5016323746823094),
        (-0.7999999999999999, -0.7720957854819964, 0.19827861595246715, -0.8289965633789343, 0.5183999848333913),
        (-0.8, -0.7720957854819965, 0.1982786159524672, -0.8289965633789345, 0.5183999848333913),
        (-0.8000000000000002, -0.772095785481997, 0.19827861595246726, -0.8289965633789345, 0.5183999848333916),
        (-0.81, -0.7810501921162571, 0.20688886095239412, -0.8401121612680232, 0.5350696220681709),
        (-1.0, -0.946083070367183, 0.33740392290096816, -1.0572508753757288, 0.8378669409802082),
        (-3.0, -1.8486525279994686, 0.11962978600800067, -4.973440475859806, 4.96039209476561),
        (0.5, 0.49310741804306674, -0.17778407880661287, 0.5069967498196671, -0.05277684495649357),
        (1.0, 0.946083070367183, 0.33740392290096816, 1.0572508753757288, 0.8378669409802082),
    ] {
        for y in [0.0, -0.0] {
            let im = if x > 0.0 { 0.0 } else if x > -0.8 { PI.copysign(y) } else { PI };
            for ((a, b), v, w) in [(scipy::sici_c(z(x, y)), si, ci), (scipy::shichi_c(z(x, y)), shi, chi)] {
                near(a.re / v, 1.0, 14);
                near(b.re / w, 1.0, 14);
                assert!(a.im == 0.0 && b.im == im, "{x} {y}: {a:?} {b:?}");
            }
        }
        // MATLAB's have the upper side for either zero
        for f in [matlab::expint, |w| matlab::expint_n(1.0, w), |w| matlab::expint_n(2.5, w), matlab::ei, matlab::cosint, matlab::coshint, matlab::logint] {
            let (a, b) = (f(z(x, 0.0)), f(z(x, -0.0)));
            assert!(a == b && !a.is_nan(), "{x}: {a:?} {b:?}");
        }
        if x < 0.0 {
            assert_eq!([matlab::expint, matlab::cosint, matlab::coshint].map(|f| f(z(x, -0.0)).im), [-PI, PI, PI]);
            assert!(matlab::logint(z(x, -0.0)).im > 0.0);
            // and exp1 has the side of the zero
            assert_eq!([0.0, -0.0].map(|y| scipy::exp1_c(z(x, y)).im), [-PI, PI]);
        }
    }
    // a real part far below i pi: subnormal, and normal
    for (v, re, im) in [
        (ei_c(z(-713.4709887620913, 6.919146940453342)), -1.55550842135e-313, PI),
        (ei_c(z(-705.573784652878, -8.71521185724669e-06)), -5.29714787582286e-310, -PI),
        (ei_c(z(-640.0, 1.0)), -9.467905096635019e-282, PI),
        (li_c(z(-1.3727554670590511e-306, -2.57e-322)), 1.946379075376627e-309, -PI),
        (li_c(z(1e-280, 1e-280)), -1.5475970713116205e-283, PI),
    ] {
        assert!((v.re - re).abs() <= f64::EPSILON * re.abs() + 5e-324 && v.im == im, "{v:?} is not {re} {im}");
    }
    for v in [ssi_c(z(f64::NAN, 0.0)), matlab::ssinint(z(f64::NAN, 0.0))] {
        assert!(v.re.is_nan() && v.im.is_nan());
    }
    assert_eq!([0.0, 1.0, 2.0].map(|n| r::expint_en(-INF, n, false)), [-INF; 3]);
    assert_eq!([0.0, 1.0, 2.0].map(|n| r::expint_en(-INF, n, true)), [0.0; 3]);
    // at and next to large zeros, where src/real.rs changes to pairs (|v| x < 1e-3): mpmath at 400 bits
    for (f, x, v) in [
        ("ssi", 36.15588329361085, -9.075099727110326e-17),
        ("ssi", 36.155883294610845, -2.7647501715666896e-11),
        ("ssi", 36.15588339361084, -2.7647506091319563e-09),
        ("ssi", 36.155893293610845, -2.7647499264047585e-07),
        ("ssi", 36.15576584525939, 3.247164632183582e-06),
        ("ssi", 36.155983293610845, -2.764743050303454e-06),
        ("ssi", 36.156183293610844, -8.294183229214859e-06),
        ("ssi", 36.155583293610846, 8.294320663605627e-06),
        ("ssi", 127.2423593877752, -2.171648189588072e-17),
        ("ssi", 127.2423593887752, 7.858782338462477e-12),
        ("ssi", 127.2423594877752, 7.858775911686668e-10),
        ("ssi", 127.2423693877752, 7.85877486743446e-08),
        ("ssi", 127.2424593877752, 7.858769296274034e-07),
        ("ssi", 127.24265938777519, 2.357627052108344e-06),
        ("ssi", 127.2420593877752, -2.3576381679866995e-06),
        ("ssi", 944.0496516649022, -1.9715074181755612e-17),
        ("ssi", 944.0496516659022, 1.0592348080577247e-12),
        ("ssi", 944.0496517649021, 1.0592651640814361e-10),
        ("ssi", 944.0496616649021, 1.0592657094085142e-08),
        ("ssi", 944.0497516649021, 1.0592656108598029e-07),
        ("ssi", 944.0499516649022, 3.1777961185823384e-07),
        ("ssi", 944.0493516649022, -3.1777981374479426e-07),
        ("ssi", 314160.8361584892, 7.854086735740034e-17),
        ("ssi", 314160.8361584902, 3.228297684991815e-15),
        ("ssi", 314160.8361585892, 3.183892592611345e-13),
        ("ssi", 314160.8361684892, 3.183077981908594e-11),
        ("ssi", 314160.8362584892, 3.183082023855336e-10),
        ("ssi", 314160.8364584892, 9.549248072942403e-10),
        ("ssi", 314160.8358584892, -9.5492483731608e-10),
        ("ci", 34.58632940507549, -6.005861652814698e-17),
        ("ci", 34.586329406075485, -2.8901119034113912e-11),
        ("ci", 34.58632950507549, -2.890116011748557e-09),
        ("ci", 34.586339405075485, -2.890115091423245e-07),
        ("ci", 34.586429405075485, -2.8901075788938733e-06),
        ("ci", 34.586629405075485, -8.670272566463493e-06),
        ("ci", 34.586029405075486, 8.670422731803716e-06),
        ("ci", 125.67166120666795, -2.6177384191592965e-17),
        ("ci", 125.67166120766795, 7.95699439815505e-12),
        ("ci", 125.67166130666796, 7.956992038584852e-10),
        ("ci", 125.67167120666795, 7.956991015023248e-08),
        ("ci", 125.67176120666795, 7.956985304297864e-07),
        ("ci", 125.67196120666796, 2.387091761059133e-06),
        ("ci", 125.67136120666795, -2.3871031563865113e-06),
        ("ci", 942.4788571035214, -3.2306185437640473e-17),
        ("ci", 942.4788571045214, 1.0609876351942506e-12),
        ("ci", 942.4788572035214, 1.0610316807341348e-10),
        ("ci", 942.4788671035213, 1.0610311450254722e-08),
        ("ci", 942.4789571035213, 1.0610310472741707e-07),
        ("ci", 942.4791571035214, 3.183092425762712e-07),
        ("ci", 942.4785571035214, -3.1830944516159593e-07),
        ("ci", 314159.26536216243, 3.604029940255884e-17),
        ("ci", 314159.2653621634, 3.1858128658210613e-15),
        ("ci", 314159.26536226243, 3.1834835024677155e-13),
        ("ci", 314159.2653721624, 3.183089647202437e-11),
        ("ci", 314159.26546216244, 3.183099367063227e-10),
        ("ci", 314159.26566216245, 9.54929724698044e-10),
        ("ci", 314159.2650621624, -9.549296544412297e-10),
    ] {
        let w = if f == "ssi" { ssi(x) } else { ci(x) };
        assert!((w / v - 1.0).abs() <= 4.0 * f64::EPSILON, "{f}({x}) = {w}, not {v}");
    }
}
/// Conjugates, reflections, recurrences and connection formulas on a grid that crosses every region boundary.
#[test]
fn identities() {
    let close = |a: C64, b: C64, size: f64, what: &str| {
        let d = (a.re - b.re).hypot(a.im - b.im);
        assert!(d <= 8.0 * f64::EPSILON * size, "{what}: {a:?} {b:?}");
    };
    let mut n = 0;
    for i in 0..120 {
        let r = 0.01 * 1.09f64.powi(i);
        for j in 1..40 {
            let t = j as f64 / 40.0 * PI;
            let (x, y) = (r * t.cos(), r * t.sin());
            let w = z(x, y);
            for f in [e1_c, ei_c, si_c, ci_c, shi_c, chi_c, li_c] {
                assert_eq!(f(w.conj()), f(w).conj());
            }
            assert_eq!(si_c(z(-x, -y)), z(-si_c(w).re, -si_c(w).im));
            let abs = |a: C64| a.re.hypot(a.im);
            // Shi(z) = -i Si(iz); Ei(z) = Chi(z) + Shi(z); E1(z) = -Ei(-z) - i pi for Im z > 0
            let s = si_c(z(-y, x));
            close(shi_c(w), z(s.im, -s.re), abs(s), "Shi");
            let (s, c) = shichi_c(w);
            close(ei_c(w), z(s.re + c.re, s.im + c.im), abs(s) + abs(c), "Ei");
            let e = ei_c(z(-x, -y));
            close(e1_c(w), z(-e.re, -e.im - PI), abs(e) + PI, "E1");
            // p E_(p+1) + z E_p = e^-z
            for p in [-2.5, 0.0, 0.7, 1.0, 3.0, 17.25] {
                let (a, b) = (ep_c(p, w), ep_c(p + 1.0, w));
                let ez = z((-x).exp() * y.cos(), -(-x).exp() * y.sin());
                let zb = z(x * a.re - y * a.im, x * a.im + y * a.re);
                close(z(p * b.re + zb.re, p * b.im + zb.im), ez, p.abs() * abs(b) + r * abs(a) + abs(ez) * 4.0, "E_p");
            }
            n += 1;
        }
    }
    assert_eq!(n, 4680);
    // DLMF 8.19.21, 8.19.19
    for n in 1..60i64 {
        for i in 0..60 {
            let x = 0.02 * 1.2f64.powi(i);
            let v = en_scaled(n, x);
            assert!(v * (x + n as f64) > 1.0 - 1e-15 && v * (x + n as f64 - 1.0) <= 1.0 + 1e-15);
            assert!(en_scaled(n + 1, x) < v && v * (n as f64 - 1.0) / (n as f64) < en_scaled(n + 1, x) * (1.0 + 1e-15));
        }
    }
}
