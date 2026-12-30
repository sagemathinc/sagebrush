//! Special values: poles, signed zeros, infinities, NaN, exact values, and the two languages' wrappers.
use misc_elementary::*;
const INF: f64 = f64::INFINITY;
const NAN: f64 = f64::NAN;
/// the same number, with the same sign of a zero; all NaNs are equal
fn same(a: f64, b: f64) -> bool {
    (a.is_nan() && b.is_nan()) || a.to_bits() == b.to_bits()
}
fn table(name: &str, f: impl Fn(f64) -> f64, rows: &[(f64, f64)]) {
    for &(x, y) in rows {
        assert!(same(f(x), y), "{name}({x:?}) = {:?}, not {y:?}", f(x));
    }
}
const R2: f64 = std::f64::consts::FRAC_1_SQRT_2;
const R3: f64 = 0.8660254037844386;

#[test]
fn degrees_as_scipy() {
    // zeros' signs, poles and infinities as SciPy 1.18.1 returned them
    table("sindg", sindg, &[(0.0, 0.0), (-0.0, -0.0), (180.0, -0.0), (-180.0, 0.0), (360.0, 0.0), (-360.0, -0.0), (540.0, -0.0), (720.0, 0.0), (INF, 0.0), (-INF, 0.0), (NAN, NAN)]);
    table("cosdg", cosdg, &[(0.0, 1.0), (90.0, -0.0), (-90.0, -0.0), (270.0, 0.0), (-270.0, 0.0), (450.0, -0.0), (180.0, -1.0), (INF, 0.0), (NAN, NAN)]);
    table("tandg", tandg, &[(0.0, 0.0), (-0.0, -0.0), (90.0, INF), (-90.0, INF), (270.0, INF), (-270.0, INF), (180.0, 0.0), (-180.0, -0.0), (-360.0, -0.0), (INF, 0.0), (NAN, NAN)]);
    table("cotdg", cotdg, &[(0.0, INF), (-0.0, INF), (90.0, 0.0), (-90.0, -0.0), (270.0, 0.0), (-270.0, -0.0), (180.0, INF), (-360.0, INF), (-INF, 0.0), (NAN, NAN)]);
    // underflow and overflow keep the sign, in MATLAB's functions too
    table("tiny", matlab::sind, &[(-5e-324, -0.0), (5e-324, 0.0)]);
    table("tiny", matlab::tand, &[(-5e-324, -0.0), (5e-324, 0.0)]);
    table("tiny", cotdg, &[(-5e-324, -INF), (5e-324, INF)]);
    table("tiny", sindg, &[(-1e-323, -0.0), (1e-323, 0.0)]);
    table("tiny", cotdg, &[(-1.3e-322, -INF), (1.3e-322, INF)]);
}
#[test]
fn degrees_exact() {
    let t3 = 1.7320508075688772;
    let i3 = 0.5773502691896257;
    let s = [0.0, 0.5, R2, R3, 1.0, R3, R2, 0.5, 0.0, -0.5, -R2, -R3, -1.0, -R3, -R2, -0.5];
    let t = [0.0, i3, 1.0, t3, INF, -t3, -1.0, -i3];
    let at = [0.0, 30.0, 45.0, 60.0, 90.0, 120.0, 135.0, 150.0, 180.0, 210.0, 225.0, 240.0, 270.0, 300.0, 315.0, 330.0];
    // 360 k for large k too: 360 * 2^j is exact
    for turns in [0.0, 360.0, -360.0, 360.0 * 1048576.0, -360.0 * 2f64.powi(40)] {
        for i in 0..16 {
            let x = at[i] + turns;
            assert!(sindg(x) == s[i], "sindg({x})");
            assert!(cosdg(x) == s[(i + 4) % 16], "cosdg({x})");
            assert!(tandg(x) == t[i % 8], "tandg({x})");
            assert!(cotdg(x) == if i % 8 == 0 { INF } else { t[(12 - i % 8) % 8] * if i % 8 == 4 { 0.0 } else { 1.0 } }, "cotdg({x}) = {}", cotdg(x));
            assert!(matlab::sind(x) == s[i] && matlab::cosd(x) == s[(i + 4) % 16]);
        }
    }
}
#[test]
fn degrees_as_matlab() {
    table("sind", matlab::sind, &[(0.0, 0.0), (-0.0, 0.0), (180.0, 0.0), (-180.0, 0.0), (360.0, 0.0), (90.0, 1.0), (30.0, 0.5), (INF, NAN), (-INF, NAN), (NAN, NAN)]);
    table("cosd", matlab::cosd, &[(90.0, 0.0), (-90.0, 0.0), (270.0, 0.0), (60.0, 0.5), (INF, NAN), (NAN, NAN)]);
    table("tand", matlab::tand, &[(90.0, INF), (-90.0, -INF), (270.0, INF), (-270.0, -INF), (45.0, 1.0), (-0.0, 0.0), (180.0, 0.0), (INF, NAN), (NAN, NAN)]);
}
#[test]
fn sinc_and_diric() {
    table("sinc", sinc, &[(0.0, 1.0), (-0.0, 1.0), (1.0, 0.0), (-1.0, 0.0), (2.0, 0.0), (1e300, 0.0), (0.5, 0.6366197723675814), (INF, NAN), (-INF, NAN), (NAN, NAN), (5e-324, 1.0)]);
    for n in [1.0, 2.0, 3.0, 4.0, 1e15, 1e300, f64::MAX] {
        assert!(diric(0.0, n) == 1.0 && diric(-0.0, n) == 1.0 && diric(5e-324, n.min(1e300)) == 1.0);
        assert!(diric(INF, n).is_nan() && diric(NAN, n).is_nan());
    }
    for n in [0.0, -1.0, 2.5, 0.5, INF, NAN] {
        assert!(diric(1.0, n).is_nan() && matlab::diric(1.0, n) == Err(Error::Order));
    }
    assert!(matlab::diric(NAN, 3.0).is_ok_and(f64::is_nan));
    // the double next to 2 pi k is as good as 2 pi k: (-1)^(k (n-1))
    for k in 1..=50 {
        for n in 1..=9 {
            let want = if k * (n - 1) % 2 == 0 { 1.0 } else { -1.0 };
            let x = std::f64::consts::TAU * k as f64;
            assert!((diric(x, n as f64) - want).abs() < 1e-14 && diric(-x, n as f64) == diric(x, n as f64));
        }
    }
    // n odd: the period is 2 pi, exactly at doubles too: x and x + 2 pi differ by the rounding only
    assert!(diric(1e308, 1.0) == 1.0 && diric(1e308, f64::MAX).abs() < 1e-300);
}
#[test]
fn one_variable() {
    table("exprel", exprel, &[(0.0, 1.0), (-0.0, 1.0), (INF, INF), (-INF, 0.0), (NAN, NAN), (5e-324, 1.0), (-1e300, 1e-300), (800.0, INF)]);
    assert!(exprel(716.0).is_finite() && exprel(717.0) == INF);
    table("cosm1", cosm1, &[(0.0, 0.0), (-0.0, 0.0), (1e-200, 0.0), (INF, NAN), (-INF, NAN), (NAN, NAN)]);
    table("log1pmx", log1pmx, &[(0.0, 0.0), (-0.0, 0.0), (1e-200, 0.0), (-1.0, -INF), (-2.0, NAN), (INF, -INF), (-INF, NAN), (NAN, NAN)]);
    table("log1mexp", log1mexp, &[(0.0, -INF), (-0.0, -INF), (-INF, -0.0), (1.0, NAN), (NAN, NAN)]);
    assert!(log1mexp(-1000.0) == 0.0 && log1mexp(-5e-324) == (5e-324f64).ln());
    table("softplus", softplus, &[(0.0, std::f64::consts::LN_2), (INF, INF), (-INF, 0.0), (800.0, 800.0), (-800.0, 0.0), (NAN, NAN)]);
    table("gammasgn", gammasgn, &[(0.0, 1.0), (-0.0, -1.0), (INF, 1.0), (-INF, NAN), (NAN, NAN), (-1.0, NAN), (-2.0, NAN), (-0.5, -1.0), (-1.5, 1.0), (-1e300, NAN), (3.0, 1.0), (-5e-324, -1.0)]);
    table("round", round, &[(0.0, 0.0), (-0.0, -0.0), (0.5, 0.0), (-0.5, 0.0), (1.5, 2.0), (2.5, 2.0), (-2.5, -2.0), (0.49999999999999994, 0.0), (4503599627370495.5, 4503599627370496.0), (1e300, 1e300), (INF, INF), (-INF, -INF), (NAN, NAN)]);
}
/// f at each pair of these, compared with a list of SciPy 1.18.1's values
fn pairs(name: &str, f: impl Fn(f64, f64) -> f64, rows: &[(f64, f64, f64)]) {
    for &(a, b, v) in rows {
        assert!(same(f(a, b), v), "{name}({a:?}, {b:?}) = {:?}, not {v:?}", f(a, b));
    }
}
#[test]
fn two_variables() {
    pairs("powm1", powm1, &[
        (0.0, 0.0, 0.0), (0.0, 1.0, -1.0), (0.0, -1.0, INF), (-0.0, -1.0, INF), (-0.0, -3.0, INF), (0.0, INF, -1.0), (0.0, -INF, INF), (0.0, NAN, NAN),
        (1.0, INF, 0.0), (1.0, NAN, 0.0), (NAN, 0.0, 0.0), (NAN, 1.0, NAN), (-1.0, 1.0, -2.0), (-1.0, 2.0, 0.0), (-1.0, 0.5, NAN), (-1.0, INF, NAN), (-2.0, 3.0, -9.0),
        (-2.0, -INF, NAN), (2.0, INF, INF), (2.0, -INF, -1.0), (0.5, INF, -1.0), (INF, 1.0, INF), (INF, -1.0, -1.0), (-INF, 1.0, -INF), (-INF, 0.5, NAN), (-INF, -1.0, -1.0), (-INF, INF, NAN),
    ]);
    // where the power overflows (SciPy 1.18.1 gives 0)
    pairs("powm1", powm1, &[(0.5, -INF, INF), (0.5, -1e300, INF), (1e-300, -2.0, INF), (-1e-300, -3.0, -INF), (1e-20, -45.0, INF), (1e-310, -1.0, INF)]);
    pairs("xlogy", xlogy, &[(0.0, 0.0, 0.0), (0.0, -1.0, 0.0), (-0.0, INF, 0.0), (0.0, NAN, NAN), (1.0, 0.0, -INF), (-1.0, -0.0, INF), (1.0, -1.0, NAN), (-1.0, 1.0, -0.0), (INF, 1.0, NAN), (NAN, 1.0, NAN), (2.0, INF, INF)]);
    pairs("xlog1py", xlog1py, &[(0.0, -1.0, 0.0), (0.0, -2.0, 0.0), (0.0, NAN, NAN), (1.0, -1.0, -INF), (1.0, -0.0, -0.0), (1.0, -2.0, NAN), (INF, 0.0, NAN), (-1.0, INF, -INF), (1.0, -INF, NAN)]);
    pairs("logaddexp", logaddexp, &[(INF, INF, INF), (INF, -INF, INF), (-INF, -INF, -INF), (-INF, 0.0, 0.0), (3.0, -INF, 3.0), (NAN, INF, NAN), (-INF, NAN, NAN), (1e308, -1e308, 1e308), (0.0, 0.0, std::f64::consts::LN_2)]);
    pairs("huber", huber, &[(0.0, 1.0, 0.0), (-0.0, 1.0, -0.0), (0.0, INF, NAN), (1.0, 1.0, 0.5), (1.0, 3.0, 2.5), (1.0, INF, INF), (-1.0, NAN, INF), (-1.0, 0.0, INF), (1.0, NAN, NAN), (NAN, 0.0, NAN), (INF, 3.0, 4.5), (INF, INF, INF)]);
    // (delta = inf, r finite: the limit r^2/2; SciPy gives nan)
    pairs("pseudo_huber", pseudo_huber, &[(0.0, NAN, 0.0), (0.0, INF, 0.0), (NAN, 0.0, 0.0), (1.0, INF, INF), (-1.0, NAN, INF), (1.0, NAN, NAN), (INF, 0.0, 0.0), (INF, INF, NAN), (INF, 3.0, 4.5)]);
    pairs("owens_t", owens_t, &[(0.0, 0.0, 0.0), (1.0, -0.0, 0.0), (0.0, INF, 0.25), (0.0, -INF, -0.25), (INF, 1.0, 0.0), (INF, -1.0, -0.0), (-INF, 0.0, 0.0), (NAN, 0.0, NAN), (0.0, NAN, NAN), (0.0, 1.0, 0.125), (100.0, 1.0, 0.0)]);
}
#[test]
fn box_cox() {
    pairs("boxcox", boxcox, &[
        (0.0, 0.0, -INF), (0.0, 1.0, -1.0), (-0.0, 0.5, -2.0), (0.0, -1.0, -INF), (0.0, INF, -0.0), (0.0, -INF, NAN), (1.0, 0.0, 0.0), (1.0, -3.0, 0.0), (1.0, INF, NAN), (-1.0, 0.0, NAN), (-1.0, 1.0, NAN),
        (2.0, 1.0, 1.0), (2.0, INF, NAN), (2.0, -INF, 0.0), (0.5, INF, -0.0), (0.5, -INF, NAN), (INF, 0.0, INF), (INF, -1.0, 1.0), (INF, -0.5, 2.0), (INF, 3.0, INF), (INF, INF, NAN), (INF, -INF, 0.0), (NAN, 1.0, NAN), (1.0, NAN, NAN),
    ]);
    pairs("boxcox1p", boxcox1p, &[(0.0, 3.0, 0.0), (-0.0, 3.0, -0.0), (-0.0, 0.0, -0.0), (0.0, INF, NAN), (-1.0, 0.0, -INF), (-1.0, 0.5, -2.0), (-1.0, -1.0, -INF), (-1.0, INF, -0.0), (-2.0, 1.0, NAN), (1.0, -INF, 0.0), (INF, -1.0, 1.0), (INF, 2.0, INF), (-INF, 1.0, NAN), (NAN, 0.0, NAN)]);
    pairs("inv_boxcox", inv_boxcox, &[
        (0.0, 0.0, 1.0), (-0.0, 3.0, 1.0), (0.0, INF, NAN), (1.0, -1.0, INF), (-1.0, 1.0, 0.0), (-1.0, 3.0, NAN), (2.0, -0.5, INF), (2.0, -1.0, NAN), (-2.0, 0.5, 0.0), (INF, 0.0, INF), (-INF, 0.0, 0.0),
        (INF, 1.0, INF), (INF, -1.0, NAN), (-INF, -1.0, 0.0), (-INF, 3.0, NAN), (1.0, INF, NAN), (NAN, 0.0, NAN), (1.0, NAN, NAN), (2.0, 1.0, 3.0), (1.0, 0.5, 2.25), (-1.0, -1.0, 0.5),
    ]);
    pairs("inv_boxcox1p", inv_boxcox1p, &[(0.0, 2.0, 0.0), (-0.0, 0.0, -0.0), (0.0, INF, NAN), (1.0, -1.0, INF), (-1.0, 1.0, -1.0), (-2.0, 0.5, -1.0), (-1.0, 3.0, NAN), (INF, 0.0, INF), (-INF, 0.0, -1.0), (-INF, -1.0, -1.0), (INF, 1.0, INF), (INF, -1.0, NAN), (2.0, 1.0, 2.0), (NAN, 0.0, NAN), (5e-324, 1e300, 5e-324)]);
    // the power far beyond the doubles
    pairs("boxcox", boxcox, &[(2.298595122737539e-161, -3.0866559834916977e177, -INF), (8.604561708654237e119, 5.30677696607618e96, INF), (0.5, 1e300, -1e-300), (3.0, -1e200, 1e-200)]);
    pairs("boxcox1p", boxcox1p, &[(-0.46383742516552995, -2.7908270792024194e112, -INF), (55685.5, 1.4e186, INF)]);
    assert!((boxcox1p(-0.00126730002619224, 9.876858332916666e115) * -9.876858332916666e115 - 1.0).abs() < 1e-15);
    // lambda subnormal, and results at the ends of the doubles
    assert!(boxcox(3.0, 5e-324) == boxcox(3.0, 0.0) && boxcox1p(-5e-324, 1e-320) == -5e-324);
    assert!(inv_boxcox(1.7e308, 2.0) == (3.4f64).sqrt() * 1e154 || (inv_boxcox(1.7e308, 2.0) / 1.8439088914585775e154 - 1.0).abs() < 1e-15);
    assert!(inv_boxcox(f64::MAX, 1e300) == 1.0 && inv_boxcox(709.0, 5e-324).is_finite());
}
#[test]
fn round_trips() {
    for i in 1..400 {
        for l in [-2.5, -1.0, -1e-3, -1e-12, 1e-300, 1e-9, 0.3, 1.0, 2.0, 7.0] {
            let x = 0.05 * i as f64;
            // the forward value's rounding error comes back multiplied by |y| x^-lambda
            let y = boxcox(x, l);
            assert!((inv_boxcox(y, l) / x - 1.0).abs() < 2e-15 * (1.0 + (y * x.powf(-l)).abs()), "{x} {l}");
            let y = boxcox1p(x, l);
            assert!((inv_boxcox1p(y, l) / x - 1.0).abs() < 2e-15 * (1.0 + (y / x * (1.0 + x).powf(1.0 - l)).abs()), "1p {x} {l}");
        }
    }
}
#[test]
fn radians() {
    let pi = std::f64::consts::PI;
    assert!(radian(180.0, 0.0, 0.0) == pi && radian(90.0, 0.0, 0.0) == pi / 2.0);
    assert!(same(radian(1.0, -60.0, 0.0), 0.0) && same(radian(-0.0, -0.0, -0.0), -0.0) && same(radian(0.0, 0.0, 0.0), 0.0));
    assert!((radian(1.0, -60.0, 1e-10) / 4.84813681109536e-16 - 1.0).abs() < 1e-15);
    assert!(radian(1e300, -1e300, 0.0) > 0.0 && radian(1e300, -6e301, 1.0).is_finite());
    assert!(radian(f64::MAX, f64::MAX, f64::MAX).is_finite() && radian(f64::MAX, -f64::MAX, f64::MAX).is_finite());
    assert!(radian(INF, 0.0, 0.0) == INF && radian(INF, -INF, 0.0).is_nan() && radian(NAN, 0.0, 0.0).is_nan());
    // the sign of what underflows
    for (d, m, s) in [(0.0, 0.0, -5e-324), (0.0, -0.0, -5e-324), (0.0, -5e-324, 0.0), (0.0, 0.0, -8e-321), (0.0, -1e-322, 0.0), (-5e-324, 0.0, 0.0), (0.0, 5e-324, -3.5e-322)] {
        assert!(same(radian(d, m, s), -0.0), "{d:e} {m:e} {s:e}");
        assert!(same(radian(-d, -m, -s), 0.0), "{d:e} {m:e} {s:e}");
    }
    // 60 * 2^-1074 - 60 * 2^-1074 and what is left is below the subnormals
    assert!(radian(0.0, 5e-324, -3e-322) == 0.0);
}
#[test]
fn sums() {
    assert!(logsumexp(&[]) == -INF && logsumexp(&[3.0]) == 3.0 && logsumexp(&[-INF, -INF]) == -INF);
    // the largest is 0 and the others are far below: the sum is rounded once
    let far = |n: usize, x: f64| { let mut a = vec![x; n]; a.push(0.0); logsumexp(&a) };
    assert!(far(4, -745.2) == 1e-323 && far(1000, -750.0) == 2e-323);
    assert!((far(1_000_000, -750.0) / 1.9017e-320 - 1.0).abs() < 1e-3 && (far(1_000_000, -744.0) / 7.6719e-318 - 1.0).abs() < 1e-4);
    assert!(same(logsumexp(&[-0.0]), 0.0) && same(logsumexp(&[-0.0, -1e4]), 0.0) && same(logaddexp(-0.0, -1e4), 0.0));
    assert!(logsumexp(&[INF, -INF]) == INF && logsumexp(&[INF, NAN]).is_nan() && logsumexp(&[1.0, NAN]).is_nan());
    let n = 1_000_000;
    let v = logsumexp(&vec![-(n as f64).ln(); n]);
    assert!(v.abs() < 1e-14, "{v:e}");
    assert!((logsumexp(&vec![700.0; n]) - (700.0 + (n as f64).ln())).abs() < 1e-12);
}
/// No pair of awkward numbers panics, gives a value of the wrong kind or takes long.
#[test]
fn awkward() {
    let v = [0.0, 5e-324, 1e-310, 2.2250738585072014e-308, 1e-160, 1e-20, 1e-9, 0.5, 0.7, 1.0, 1.0000000000000002, 1.5, 2.0, 3.0, 45.0, 90.0, 709.7, 710.0, 745.0, 746.0, 1e5, 9007199254740992.0, 1e155, 1e300, f64::MAX, INF, NAN];
    let all: Vec<f64> = v.iter().flat_map(|&x| [x, -x]).collect();
    type F = fn(f64, f64) -> f64;
    let fs: [(&str, F); 12] = [("powm1", powm1), ("xlogy", xlogy), ("xlog1py", xlog1py), ("boxcox", boxcox), ("boxcox1p", boxcox1p), ("inv_boxcox", inv_boxcox), ("inv_boxcox1p", inv_boxcox1p),
        ("huber", huber), ("pseudo_huber", pseudo_huber), ("logaddexp", logaddexp), ("owens_t", owens_t), ("diric", diric)];
    for &x in &all {
        for g in [exprel, cosm1, log1pmx, log1mexp, softplus, sinc, sindg, cosdg, tandg, cotdg, gammasgn, round] {
            g(x);
        }
        assert!(sindg(x).abs() <= 1.0 || x.is_nan());
        for &y in &all {
            for (name, f) in fs {
                let r = f(x, y);
                // no NaN for finite arguments inside the domain
                let inside = match name {
                    "powm1" | "boxcox" => x > 0.0,
                    "xlogy" | "diric" => false,
                    "xlog1py" => y > -1.0,
                    "boxcox1p" => x > -1.0,
                    "inv_boxcox" | "inv_boxcox1p" => x == 0.0 || y == 0.0 || (x > 0.0) == (y > 0.0),
                    _ => true,
                };
                assert!(!(r.is_nan() && inside && x.is_finite() && y.is_finite()), "{name}({x:e}, {y:e}) is NaN");
                if x.is_finite() && y.is_finite() && !r.is_nan() {
                    match name {
                        "owens_t" => assert!(r.abs() <= 0.25 && (r == 0.0 || (r > 0.0) == (y > 0.0))),
                        "diric" => assert!(r.abs() <= 1.0, "diric({x:e}, {y:e}) = {r}"),
                        "inv_boxcox" => assert!(r >= 0.0),
                        "powm1" if x >= 0.0 => assert!(r >= -1.0),
                        "boxcox" => assert!((r >= 0.0) == (x >= 1.0) || r == 0.0, "boxcox({x:e}, {y:e}) = {r}"),
                        _ => {}
                    }
                }
            }
            radian(x, y, -x);
        }
    }
}
