//! Values, bounds, signs and special arguments: against the independent check (check/), identities and published numbers.
use airy_check::{verify, verify_integrals, verify_real, verify_zero, wronskian, Refusal};
use spf_airy::*;

const PI: f64 = std::f64::consts::PI;
/// never stop
const GO: fn() -> bool = || false;
struct Rng(u64);
impl Rng {
    fn f(&mut self) -> f64 {
        // xorshift64* (Vigna 2016)
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        (self.0.wrapping_mul(0x2545F4914F6CDD1D) >> 11) as f64 / 9007199254740992.0
    }
    fn range(&mut self, a: f64, b: f64) -> f64 {
        a + (b - a) * self.f()
    }
}
fn points() -> usize {
    std::env::var("POINTS").ok().and_then(|v| v.parse().ok()).unwrap_or(250)
}
fn nudge(x: f64, k: i64) -> f64 {
    f64::from_bits((x.to_bits() as i64 + k) as u64)
}
fn ulp(x: f64) -> f64 {
    nudge(x.abs().max(f64::MIN_POSITIVE), 1) - x.abs().max(f64::MIN_POSITIVE)
}
/// a bound of at most 0.502 ulp, rounded up to a multiple of 2^-1074 (all three calculated in that unit, exactly)
fn small_bound(v: f64, e: f64) -> bool {
    let unit = |v: f64| v * 2f64.powi(537) * 2f64.powi(537);
    if v.abs() > 1e-280 { e <= 0.502 * ulp(v) } else { unit(e) <= (0.502 * unit(ulp(v))).ceil() }
}
/// status Ok or Overflow, and that bound
fn sharp(r: Real, what: &str) {
    match r.status {
        Status::Ok => assert!(small_bound(r.value, r.err), "{what}: {r:?}"),
        Status::Overflow => assert!(r.value.is_infinite(), "{what}: {r:?}"),
        _ => panic!("{what}: {r:?}"),
    }
}
fn parts(a: &Airy<Complex>) -> ([f64; 8], [f64; 8]) {
    let c = a.array();
    let f = |i: usize| c[i / 2];
    (std::array::from_fn(|i| if i % 2 == 0 { f(i).value.re } else { f(i).value.im }), std::array::from_fn(|i| if i % 2 == 0 { f(i).err.re } else { f(i).err.im }))
}
fn check_point(x: f64, y: f64) {
    let a = airy(C64::new(x, y), Scale::None);
    for c in a.array() {
        let s = |v, e| Real { value: v, err: e, status: if (v as f64).is_infinite() { Status::Overflow } else if c.status == Status::Overflow { Status::Ok } else { c.status } };
        sharp(s(c.value.re, c.err.re), &format!("re at {x:e} {y:e}"));
        sharp(s(c.value.im, c.err.im), &format!("im at {x:e} {y:e}"));
    }
    let (v, e) = parts(&a);
    assert_eq!(verify(x, y, v, e), Ok(()), "{x:e} {y:e} {v:?} {e:?}");
    // the lower half plane is the mirror image, to the bit
    for scale in [Scale::None, Scale::Exp] {
        let (up, down) = (airy(C64::new(x, y.abs()), scale).array(), airy(C64::new(x, -y.abs()), scale).array());
        for (u, d) in up.iter().zip(&down) {
            assert!(u.value.re.to_bits() == d.value.re.to_bits() && u.value.im.to_bits() == (-d.value.im).to_bits() && u.err == d.err, "{x} {y}");
        }
    }
}
fn check_real(x: f64) {
    let a = airy_real(x, Scale::None).array();
    a.iter().for_each(|r| sharp(*r, &format!("real {x:e}")));
    assert_eq!(verify_real(x, a.map(|r| r.value), a.map(|r| r.err)), Ok(()), "{x:e} {a:?}");
}

#[test]
fn real_axis() {
    let mut r = Rng(11);
    for i in 0..points() {
        let x = match i % 4 {
            0 => r.range(-60.0, 60.0),
            1 => r.range(-13.0, 13.0),
            2 => nudge([5.5, -5.5, 12.0, -12.0, 1.0, -1.0][i / 4 % 6], r.range(-4.0, 4.0) as i64),
            _ => r.range(-1.0, 1.0) * 10f64.powf(r.range(-300.0, 0.0)),
        };
        check_real(x);
    }
}

#[test]
fn plane() {
    let mut r = Rng(12);
    for i in 0..points() {
        let (rho, mut t) = (if i % 3 == 0 { [5.5, 12.0][i / 3 % 2] * (1.0 + r.range(-1.0, 1.0) * 10f64.powf(r.range(-16.0, -1.0))) } else { r.range(0.0, 60.0) }, r.range(-PI, PI));
        if i % 5 == 0 {
            // the lines between the methods, the Stokes and anti-Stokes lines
            t = [3.73f64.atan(), PI / 4.0, PI - 0.268f64.atan(), PI / 3.0, 2.0 * PI / 3.0, PI, 1e-300, PI / 2.0][i / 5 % 8] + r.range(-1.0, 1.0) * 10f64.powf(r.range(-17.0, -1.0));
        }
        check_point(rho * t.cos(), rho * t.sin());
    }
}

/// Next to the real axis, over the whole range of |y|, and on both sides of the edge |y| max(1, sqrt|x|) = 2^-8.
#[test]
fn thin_strip() {
    let mut r = Rng(13);
    for i in 0..points() {
        let x = if i % 7 == 0 { 0.0 } else { r.range(-60.0, 60.0) };
        let edge = 0.00390625 / x.abs().sqrt().max(1.0);
        let y = match i % 3 {
            0 => nudge(edge, r.range(-3.0, 3.0) as i64),
            1 => edge * r.f(),
            _ => 10f64.powf(r.range(-320.0, -3.0)),
        };
        check_point(x, y);
        check_point(y, x); // next to the imaginary axis
        check_point(y, y);
    }
}

/// Doubles next to the zeros on the axis, and points close to them in the plane; next to the complex zeros of Bi and Bi' (DLMF 9.9.14, 9.9.16).
#[test]
fn next_to_zeros() {
    for of in [ZeroOf::Ai, ZeroOf::AiPrime, ZeroOf::Bi, ZeroOf::BiPrime] {
        for k in [1, 2, 3, 7, 20, 60, 90] {
            let x = zero(of, k).unwrap().x.value;
            for d in [-1, 0, 1] {
                check_real(nudge(x, d));
            }
            check_point(x, 1e-9);
            check_point(x, 3e-200);
        }
    }
    // (moduli and phases from DLMF Tables 9.9.3 and 9.9.4)
    for (m, p) in [(2.3538733809, 0.0953349591), (4.0932873094, 0.0417855604), (12.8293239388, 0.0075416607), (1.1213932942, 0.3307266208), (3.2569082266, 0.0593899367)] {
        let t = p + PI / 3.0;
        check_point(m * t.cos(), m * t.sin());
    }
}

#[test]
fn scaled_forms() {
    let mut r = Rng(14);
    for i in 0..points() {
        let (rho, t) = (r.range(0.0, 25.0), if i % 5 == 0 { PI / 3.0 + r.range(-1e-9, 1e-9) } else { r.range(-PI, PI) });
        let (x, y) = (rho * t.cos(), rho * t.sin());
        let (a, b) = (parts(&airy(C64::new(x, y), Scale::None)).0, parts(&airy(C64::new(x, y), Scale::Exp)).0);
        // e^zeta in doubles, good to a few hundred units here
        let (s, c) = (rho.sqrt() * (t / 2.0).cos(), rho.sqrt() * (t / 2.0).sin());
        let (zr, zi) = (2.0 / 3.0 * (x * s - y * c), 2.0 / 3.0 * (x * c + y * s));
        for j in 0..4 {
            let (u, v) = (a[2 * j], a[2 * j + 1]);
            let (p, q) = if j < 2 { (zr.exp() * zi.cos(), zr.exp() * zi.sin()) } else { ((-zr.abs()).exp(), 0.0) };
            let w = (u * p - v * q, u * q + v * p);
            let size = b[2 * j].hypot(b[2 * j + 1]);
            assert!((w.0 - b[2 * j]).hypot(w.1 - b[2 * j + 1]) <= 1e-12 * size, "{x} {y} {j}");
        }
        for c in airy(C64::new(x, y), Scale::Exp).array() {
            sharp(Real { value: c.value.re, err: c.err.re, status: c.status }, "scaled");
            sharp(Real { value: c.value.im, err: c.err.im, status: c.status }, "scaled");
        }
        let (p, e) = (airy_real(rho, Scale::None).array(), airy_real(rho, Scale::Exp).array());
        let z = 2.0 / 3.0 * rho * rho.sqrt();
        for j in 0..4 {
            let f = if j < 2 { z.exp() } else { (-z).exp() };
            assert!((p[j].value * f - e[j].value).abs() <= 1e-12 * e[j].value.abs(), "{rho} {j}");
        }
    }
    // far out: Ai e^zeta -> 1/(2 sqrt pi x^(1/4)), Bi e^-zeta -> 1/(sqrt pi x^(1/4))
    for x in [1e20, 1e100, 1e300, f64::MAX] {
        let v = airy_real(x, Scale::Exp).array().map(|r| r.value);
        let (q, k) = (x.sqrt().sqrt(), 1.0 / PI.sqrt());
        for (a, b) in v.iter().zip([k / 2.0 / q, -k / 2.0 * q, k / q, k * q]) {
            assert!((a / b - 1.0).abs() < 1e-15, "{x} {a} {b}");
        }
    }
}

/// Ai Bi' - Ai' Bi = 1/pi, also where the check can't go; for |z| up to 10^5 near the negative axis and near the lines |arg z| = pi/3.
#[test]
fn wronskians() {
    let mut r = Rng(15);
    for i in 0..4 * points() {
        let rho = 10f64.powf(r.range(-3.0, 5.0));
        let d = r.range(-1.0, 1.0) * (30.0 / rho.powf(1.5)).min(1.0);
        let t = if i % 2 == 0 { PI - d.abs() } else { PI / 3.0 + d };
        let v = parts(&airy(C64::new(rho * t.cos(), rho * t.sin()), Scale::None)).0;
        assert!(wronskian(v) < 2e-15, "{rho} {t}: {}", wronskian(v));
        let mut w = v;
        w[2] = -w[2];
        assert!(wronskian(w) > 1e-6);
    }
}

#[test]
fn far_out() {
    // values of mpmath 1.3.0 (airyai, airybi) at 60 digits and more than the argument needs; scripts/far.py
    for (l, scale) in [(include_str!("far.txt"), Scale::None), (include_str!("far_scaled.txt"), Scale::Exp)] {
        let mut n = 0;
        for l in l.lines() {
            let v: Vec<f64> = l.split_whitespace().map(|h| f64::from_bits(u64::from_str_radix(h, 16).unwrap())).collect();
            let a = parts(&airy(C64::new(v[0], v[1]), scale)).0;
            for j in 0..8 {
                // (parts equal to the correctly rounded ones or their neighbours)
                assert!(a[j] == v[2 + j] || (a[j] - v[2 + j]).abs() <= ulp(v[2 + j]), "{:e} {:e} part {j}: {:e} {:e}", v[0], v[1], a[j], v[2 + j]);
            }
            n += 1;
        }
        assert!(n >= 40);
    }
}

#[test]
fn zeros_by_index() {
    let most = std::env::var("ZEROS").ok().and_then(|v| v.parse().ok()).unwrap_or(0);
    for (which, of) in [ZeroOf::Ai, ZeroOf::AiPrime, ZeroOf::Bi, ZeroOf::BiPrime].into_iter().enumerate() {
        let v = zeros(of, 90, &GO).unwrap();
        for (i, z) in v.iter().enumerate() {
            sharp(z.x, "zero");
            sharp(z.value, "value");
            // (check/ counts from 0, which takes long for the far ones: ZEROS=90 does all)
            if i < 3 || i == 7 || i < most {
                let ask = |x: f64, v: f64| verify_zero(which, i as u64 + 1, x, z.x.err, v, z.value.err);
                assert_eq!(ask(z.x.value, z.value.value), Ok(()), "{of:?} {}", i + 1);
                for d in [-1, 1] {
                    assert_eq!(ask(nudge(z.x.value, d), z.value.value), Err(Refusal::Wrong(0)), "{of:?} {}", i + 1);
                    assert_eq!(ask(z.x.value, nudge(z.value.value, d)), Err(Refusal::Wrong(1)), "{of:?} {}", i + 1);
                }
            }
            assert_eq!(zero(of, i as u64 + 1), Ok(*z));
        }
        // far ones: the sign changes between the two neighbours, the value is that of the function there, the phase counts
        let mut r = Rng(16);
        for i in 0..200 {
            let k = if i == 0 { MAX_INDEX } else { 2f64.powf(r.range(6.0, 39.0)) as u64 };
            let z = zero(of, k).unwrap();
            sharp(z.x, "far zero");
            sharp(z.value, "far value");
            let at = |d: i64| airy_real(nudge(z.x.value, d), Scale::None).array().map(|r| r.value);
            assert!(at(1)[which] * at(-1)[which] < 0.0, "{of:?} {k}");
            assert!((at(0)[which ^ 1] / z.value.value - 1.0).abs() < 1e-5, "{of:?} {k}");
            let c = if which == 0 || which == 3 { 0.25 } else { 0.75 };
            let t = z.x.value.abs();
            assert!((2.0 / 3.0 * t * t.sqrt() / PI - (k as f64 - c)).abs() < 0.01, "{of:?} {k}");
        }
        assert_eq!(zero(of, 0), Err(Error::Range));
        assert_eq!(zero(of, MAX_INDEX + 1), Err(Error::Range));
        assert_eq!(zeros(of, 0, &GO), Ok(vec![]));
        assert_eq!(zeros(of, MAX_INDEX as usize + 1, &GO), Err(Error::Range));
    }
}

#[test]
fn integrals_hold() {
    let mut r = Rng(17);
    for i in 0..points() {
        let x = match i % 3 {
            0 => r.range(-55.0, 55.0),
            1 => nudge([12.0, 19.0, 5.5][i / 3 % 3], r.range(-3.0, 3.0) as i64),
            _ => r.range(-1.0, 1.0) * 10f64.powf(r.range(-300.0, 0.0)),
        };
        let v = integrals(x);
        let a = [v.ai, v.bi, v.ai_neg, v.bi_neg];
        a.iter().for_each(|r| sharp(*r, &format!("integral to {x:e}")));
        assert_eq!(verify_integrals(x, a.map(|r| r.value), a.map(|r| r.err)), Ok(()), "{x:e}");
        let w = integrals(-x);
        assert!(w.ai.value == -v.ai_neg.value && w.bi.value == -v.bi_neg.value);
    }
    // far out: the limits and the leading terms DLMF 9.10.5-9.10.7
    for x in [1e3, 1e5, 1e10, 1e40, 1e300] {
        let v = integrals(x);
        let z = 2.0 / 3.0 * x * x.sqrt();
        assert!(v.ai.value == 1.0 / 3.0 && v.bi.value == f64::INFINITY);
        let size = x.powf(-0.75) / PI.sqrt();
        assert!((v.ai_neg.value - 2.0 / 3.0).abs() <= size * 1.01 + 1e-16 && v.bi_neg.value.abs() <= size * 1.01, "{x}");
        if x <= 1e5 {
            assert!((v.bi_neg.value - size * (z + PI / 4.0).sin()).abs() < size * 1e-3, "{x}");
        }
    }
}

#[test]
fn special_arguments() {
    let (inf, nan) = (f64::INFINITY, f64::NAN);
    let same = |a: f64, b: f64| a.to_bits() == b.to_bits() || a.is_nan() && b.is_nan();
    let four = |a: Airy<Real>, b: [f64; 4]| assert!(a.array().iter().zip(b).all(|(a, b)| same(a.value, b)), "{a:?} {b:?}");
    four(airy_real(inf, Scale::None), [0.0, -0.0, inf, inf]);
    four(airy_real(inf, Scale::Exp), [0.0, -inf, 0.0, inf]);
    four(airy_real(-inf, Scale::None), [0.0, nan, 0.0, nan]);
    four(airy_real(-inf, Scale::Exp), [nan, nan, 0.0, nan]);
    four(airy_real(nan, Scale::None), [nan; 4]);
    let at0 = [0.3550280538878172, -0.2588194037928068, 0.6149266274460007, 0.4482883573538264]; // DLMF 9.2.3-9.2.6
    for x in [0.0, -0.0, 5e-324, -5e-324] {
        four(airy_real(x, Scale::None), at0);
    }
    four(airy_real(-5e-324, Scale::Exp), [nan, nan, at0[2], at0[3]]);
    // overflow and underflow
    four(airy_real(200.0, Scale::None), [0.0, -0.0, inf, inf]);
    // signs of zeros: Im f(x + iy) = y f'(x) + ..., Im f'(x + iy) = y x f(x) + ... and -y^3 f'(0)/3 at x = 0, as next to the axis
    for scale in [Scale::None, Scale::Exp] {
        for x in [0.0f64, 5e-324, 0.5, 3.0, 8.0, 30.0, 103.8, 107.6, 107.7, 200.0, 1e6, 1e300, -1e-300, -0.5, -1.1, -2.0, -3.0, -8.0, -30.0, -1e5] {
            for s in [1.0, -1.0] {
                // (y far below |x| or, for x > 0, its square root as well: at x = 0 other terms give the sign)
                let y = if x == 5e-324 { 1e-170 } else if x == -1e-300 { 1e-320 } else { 1e-30 / f64::max(x.abs(), 1.0).sqrt() };
                let (z, n) = (airy(C64::new(x, s * 0.0), scale).array(), airy(C64::new(x, s * y), scale).array());
                for (a, b) in z.iter().zip(&n) {
                    assert!(a.value.re == b.value.re || (a.value.re - b.value.re).abs() <= 1e-15 * a.value.re.abs() + 1e-29, "{x} {s}");
                    assert!(a.value.im == 0.0 || (a.value.im - b.value.im).abs() < 1e-14, "{x} {s}");
                    assert!(a.value.im.is_sign_negative() == b.value.im.is_sign_negative(), "{scale:?} {x} {s}: {a:?} {b:?}");
                }
            }
        }
    }
    for z in [C64::new(nan, 0.0), C64::new(1.0, nan), C64::new(1.0, inf), C64::new(inf, 1.0), C64::new(-inf, -inf)] {
        assert!(airy(z, Scale::None).array().iter().all(|c| c.value.re.is_nan() && c.value.im.is_nan() && c.status == Status::Undefined));
    }
    // at +infinity the zeros keep the signs they have for every large x
    for scale in [Scale::None, Scale::Exp] {
        for y in [0.0, -0.0] {
            let (v, w) = (airy(C64::new(inf, y), scale).array(), airy(C64::new(1e5, y), scale).array());
            assert!(v.iter().zip(&w).all(|(v, w)| v.value.im.to_bits() == w.value.im.to_bits()), "{scale:?} {y}: {v:?}");
        }
    }
    let v = airy(C64::new(200.0, 0.0), Scale::None).ai.value;
    assert!(v.re.to_bits() == 0 && v.im == 0.0 && v.im.is_sign_negative());
    let v = airy(C64::new(inf, -0.0), Scale::None);
    assert!(v.ai.value.re == 0.0 && v.bi.value.re == inf && v.bi.value.im.is_sign_negative());
    assert!(airy(C64::new(-inf, 0.0), Scale::Exp).ai.value.re.is_nan());
    let i = integrals(inf);
    assert!(i.ai.value == 1.0 / 3.0 && i.bi.value == inf && i.ai_neg.value == 2.0 / 3.0 && i.bi_neg.value == 0.0);
    assert!(integrals(nan).ai.value.is_nan() && integrals(-0.0).bi.value.is_sign_negative());
}

/// Bounds of values next to the smallest normal double: rounded up to a multiple of 2^-1074, never less than the error.
#[test]
fn bounds_of_small_values() {
    let mut r = Rng(19);
    let (mut whole, mut seen) = (0, 0);
    for i in 0..4 * points() {
        let x = r.range(-1.0, 1.0) * 2f64.powi(-1022 + (i % 14) as i32);
        for v in [airy_real(103.6 + 0.6 * r.f(), Scale::None).ai, airy_real(103.8 + 0.6 * r.f(), Scale::None).ai_prime, integrals(3.0 * x).ai, integrals(x).bi_neg] {
            sharp(v, &format!("{x:e}"));
            assert!(v.err >= 5e-324, "{v:?}");
            if v.value.abs() >= f64::MIN_POSITIVE && v.value.abs() < 4.4e-308 {
                seen += 1;
                whole += (v.err == 5e-324) as i32;
            }
        }
    }
    assert!(seen > 20 && whole > 10, "{whole} of {seen}");
}

#[test]
fn user_calls() {
    use users::{matlab, scipy};
    // SciPy 1.18.1, scripts/special.py
    assert!(scipy::airy(f64::INFINITY).iter().chain(&scipy::airye(f64::NEG_INFINITY)).all(|v| v.is_nan()));
    assert!(scipy::airy_c(C64::new(f64::INFINITY, 0.0)).iter().all(|v| v.re.is_nan() && v.im.is_nan()));
    let v = scipy::airy(1.0);
    for (a, b) in v.iter().zip([0.13529241631288147, -0.15914744129679328, 1.2074235949528715, 0.9324359333927756]) {
        assert!((a - b).abs() < 1e-15);
    }
    assert!(scipy::airye(-1.0)[0].is_nan() && scipy::airye(-1.0)[2] == scipy::airy(-1.0)[2]);
    let (up, down) = (scipy::airye_c(C64::new(-1.0, 0.0))[0], scipy::airye_c(C64::new(-1.0, -0.0))[0]);
    assert!((up.re - 0.42089047554990944).abs() < 1e-15 && (up.im + 0.3311746779333462).abs() < 1e-15 && down == up.conj());
    // (SciPy's own values here, 0.236317328..., are only good to 7 or 8 digits; these are the power series at 200 bits, scripts/special.py)
    let i = scipy::itairy(1.0);
    for (a, b) in i.iter().zip([0.2363173419171097796, 0.87276911673800812196, 0.46567398346706861416, 0.37300500963429492179]) {
        assert!((a - b).abs() < 1.2e-16);
    }
    let i = scipy::itairy(f64::NEG_INFINITY);
    assert!(i[0].is_nan() && i[1].is_nan() && i[2] == -1.0 / 3.0 && i[3].is_nan());
    let z = scipy::ai_zeros(2, &GO).unwrap();
    for (a, b) in z.iter().zip([[-2.33810741, -4.08794944], [-1.01879297, -3.24819758], [0.53565666, -0.41901548], [0.70121082, -0.80311137]]) {
        assert!((a[0] - b[0]).abs() < 1e-8 && (a[1] - b[1]).abs() < 1e-8);
    }
    let z = scipy::bi_zeros(2, &GO).unwrap();
    for (a, b) in z.iter().zip([[-1.17371322, -3.2710933], [-2.29443968, -4.07315509], [-0.45494438, 0.39652284], [0.60195789, -0.76031014]]) {
        assert!((a[0] - b[0]).abs() < 1e-8 && (a[1] - b[1]).abs() < 1e-8);
    }
    assert!(scipy::ai_zeros(0, &GO).is_err());
    let z = C64::new(1.5, -0.7);
    for k in 0..4 {
        assert_eq!(matlab::airy(k, z, false).unwrap(), scipy::airy_c(z)[k as usize]);
        assert_eq!(matlab::airy(k, z, true).unwrap(), scipy::airye_c(z)[k as usize]);
    }
    assert!(matlab::airy(4, z, false).is_none());
}

/// The check refuses results broken in the ways this kind of code goes wrong.
#[test]
fn broken_results_are_refused() {
    let mut r = Rng(18);
    for _ in 0..12 {
        let (x, y) = (r.range(-15.0, 15.0), r.range(0.1, 15.0));
        let (v, e) = parts(&airy(C64::new(x, y), Scale::None));
        assert_eq!(verify(x, y, v, e), Ok(()));
        for j in 0..8 {
            for w in [nudge(v[j], 1), nudge(v[j], -1), -v[j], 0.0, f64::INFINITY] {
                let mut b = v;
                b[j] = w;
                assert_eq!(verify(x, y, b, e), Err(Refusal::Wrong(j)), "{x} {y} {j} {w}");
            }
        }
        assert!(verify(x, -y, v, e).is_err()); // the wrong half plane
        assert!(verify(x, y, v, [0.0; 8]).is_err()); // a bound that is too small
        let mut b = v;
        for j in 0..4 {
            b.swap(j, j + 4); // Ai and Bi confused
        }
        assert!(verify(x, y, b, e).is_err());
        let v = integrals(x);
        let (a, e) = ([v.ai.value, v.bi.value, v.ai_neg.value, v.bi_neg.value], [v.ai.err, v.bi.err, v.ai_neg.err, v.bi_neg.err]);
        assert!(verify_integrals(x, [a[2], a[3], a[0], a[1]], e).is_err());
        assert_eq!(verify_integrals(x, [a[0], a[1], nudge(a[2], 1), a[3]], e), Err(Refusal::Wrong(2)));
    }
}

/// A stop from another thread ends a long list of zeros.
#[test]
fn stop_ends_zeros() {
    use std::sync::{atomic::{AtomicBool, Ordering::Relaxed}, mpsc, Arc};
    use std::time::Duration;
    let flag = Arc::new(AtomicBool::new(false));
    let theirs = flag.clone();
    let (send, receive) = mpsc::channel();
    std::thread::spawn(move || {
        let r = sagebrush_interrupt::catch(|| sagebrush_interrupt::with_session_stop(theirs, || drop(zeros(ZeroOf::Ai, 1 << 24, &GO))));
        send.send(r.is_err())
    });
    assert!(receive.recv_timeout(Duration::from_millis(200)).is_err(), "ended too early");
    flag.store(true, Relaxed);
    assert_eq!(receive.recv_timeout(Duration::from_secs(20)), Ok(true));
}

/// The caller's own question is asked before every zero, in both lists of `ai_zeros` and `bi_zeros`.
#[test]
fn caller_stops_zeros() {
    use users::scipy::{ai_zeros, bi_zeros};
    let n = std::cell::Cell::new(0);
    let n = &n;
    let after = |k: i32| { n.set(0); move || { n.set(n.get() + 1); n.get() > k } };
    assert_eq!(zeros(ZeroOf::Bi, 1 << 24, &after(7)), Err(Error::Stopped));
    assert_eq!(n.get(), 8);
    for f in [ai_zeros, bi_zeros] {
        assert_eq!(f(10, &after(13)), Err(Error::Stopped)); // in the second list
        assert_eq!(n.get(), 14);
        assert!(f(10, &after(20)).is_ok());
    }
}

/// A stop that is set reaches a single slow value too: the double beside a zero with a tiny imaginary part, more than 0.1 s of ball path.
/// Afterwards the same call gives its value.
#[test]
fn caller_stops_one_value() {
    let x = zero(ZeroOf::Ai, 166).unwrap().x.value;
    let z = C64::new(x, 1e-308);
    let right = airy(z, Scale::None);
    assert!(right.array().iter().all(|v| v.status == Status::Ok));
    set_stop(Some(|| true));
    let stopped = airy(z, Scale::None);
    let zeros = zeros(ZeroOf::Ai, 3, &GO); // (the fast path asks nobody)
    set_stop(None);
    assert!(stopped.array().iter().any(|v| v.status == Status::Uncertain));
    assert!(zeros.is_ok());
    assert_eq!(airy(z, Scale::None), right);
}
