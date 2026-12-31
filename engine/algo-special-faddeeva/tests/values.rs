//! The values against check/ (power series in fixed point), against each other, and at the special points.
use faddeeva_check as fc;
use sf_faddeeva::*;

const FUNCS: [(Func, fc::F); 7] = [
    (Func::W, fc::F::W),
    (Func::WPrime, fc::F::WPrime),
    (Func::Erf, fc::F::Erf),
    (Func::Erfc, fc::F::Erfc),
    (Func::Erfcx, fc::F::Erfcx),
    (Func::Erfi, fc::F::Erfi),
    (Func::Dawson, fc::F::Dawson),
];

/// xorshift64* (Vigna 2016): only to spread the points
struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545F4914F6CDD1D)
    }
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / 9007199254740992.0
    }
    fn sign(&mut self) -> f64 {
        if self.next() >> 63 == 0 { 1.0 } else { -1.0 }
    }
    fn tiny(&mut self) -> f64 {
        10f64.powf(-320.0 * self.unit())
    }
}

fn claim(f: (Func, fc::F), x: f64, y: f64) -> Complex {
    let v = eval(f.0, C64::new(x, y));
    let r = fc::verify(f.1, x, y, [v.value.re, v.value.im], [v.err.re, v.err.im]);
    assert_eq!(r, Ok(()), "{f:?} at {x:e} {y:e}: {v:?}");
    for (a, e) in [(v.value.re, v.err.re), (v.value.im, v.err.im)] {
        let ulp = f64::from_bits(a.abs().to_bits() + 1) - a.abs();
        assert!(a.is_infinite() || e <= 0.502 * ulp + 5e-324, "{f:?} at {x:e} {y:e}: {v:?}");
    }
    assert!(matches!(v.status, Status::Ok | Status::Overflow), "{f:?} at {x:e} {y:e}: {v:?}");
    v
}

/// How many points: POINTS=n, or `full` with FULL=1 in the environment, or `small`.
fn count(full: usize, small: usize) -> usize {
    let n = if std::env::var("FULL").is_ok() { full } else { small };
    std::env::var("POINTS").ok().and_then(|s| s.parse().ok()).unwrap_or(n)
}

#[test]
fn random_points() {
    let mut r = Rng(20261224);
    for i in 0..count(400, 32) {
        let m = [1.0, 6.0, 12.0, 30.0, 44.0][i % 5];
        let (mut x, mut y) = (r.sign() * m * r.unit(), r.sign() * m * r.unit());
        match i % 7 {
            0 => x = r.sign() * r.tiny(),
            1 => y = r.sign() * r.tiny(),
            2 => y = r.sign() * x * (1.0 + 1e-10 * r.unit()),
            3 if i % 2 == 0 => (x, y) = (r.sign() * r.tiny(), r.sign() * r.tiny()),
            _ => {}
        }
        claim(FUNCS[i % 7], x, y);
        claim(FUNCS[(i / 7) % 7], x, y);
    }
}

/// Both sides of every switch: |x - k h| = h/4 and the centres, y = 9, |z| = 32, erf's x = 8 and x^2 - y^2 = 1, 2|xy| = 2^10.
/// Each point with FULL=1, else one in 20.
#[test]
fn switches() {
    let h = 91.0 / 256.0;
    let mut p = vec![];
    for k in [0, 1, 2, 3, 4, 5, 9, 30, 71, 200, 355] {
        for y in [0.0, 1e-300, 1e-9, 0.3, 4.0] {
            p.push((k as f64 * h / 4.0, y));
        }
    }
    for x in [0.0, 1e-200, 0.1, 8.0, 25.0, 30.0] {
        p.push((x, 9.0));
        p.push((x, (1024.0f64 - x * x).sqrt()));
        p.push(((1024.0f64 - x * x).sqrt(), x));
        p.push((8.0, x));
        p.push(((1.0f64 + x * x).sqrt(), x));
    }
    p.push((22.627416997969522, 22.627416997969522));
    let near = |v: f64| [f64::from_bits(v.to_bits().saturating_sub(1)), v, f64::from_bits(v.to_bits() + 1)];
    let (step, mut n) = (if std::env::var("FULL").is_ok() { 1 } else { 20 }, 0);
    for (i, (x, y)) in p.into_iter().enumerate() {
        for (j, x) in near(x).into_iter().enumerate() {
            for (k, y) in near(y).into_iter().enumerate() {
                n += 1;
                if n % step != 0 {
                    continue;
                }
                let y = if (i + j) % 2 == 0 { y } else { -y };
                claim(FUNCS[(i + 3 * j + k) % 7], x, y);
                claim(FUNCS[(i + 3 * j + k) % 7], y, x);
                claim(FUNCS[0], if k == 1 { -x } else { x }, y);
            }
        }
    }
}

/// Zeros of w and of its real part: the parts keep their digits, however small.
#[test]
fn zeros() {
    // the first four zeros of w in the fourth quadrant, to the nearest doubles
    for (a, b) in [(1.9914668428338796, -1.3548101281120062), (2.6911490242514388, -2.177044906089616), (3.2353308683528164, -2.784387613230429), (3.697309702468469, -3.28741078938985)] {
        for (dx, dy) in [(0.0, 0.0), (1e-15, 0.0), (0.0, -1e-14), (1e-9, 1e-9), (-1e-4, 1e-5)] {
            let v = claim(FUNCS[0], a + dx, b + dy);
            assert!(v.value.re.abs() + v.value.im.abs() < 1e-3 + 1e4 * (dx.abs() + dy.abs()));
            // erfc(z) = e^(-z^2) w(iz) has its zeros at -i times these
            claim(FUNCS[3], b + dy, -(a + dx));
        }
    }
    // Re w = 0 just below the real axis, Im D = 0 near the real axis at the maximum of D
    claim(FUNCS[0], 5.0, -1e-10);
    claim(FUNCS[6], 0.9241388730045917, 1e-8);
    claim(FUNCS[1], 0.9241388730045917, 0.0);
}

#[test]
fn entry_values() {
    let one = eval(Func::W, C64::new(0.0, 0.0));
    assert_eq!((one.value, one.err, one.status), (C64::new(1.0, 0.0), C64::new(0.0, 0.0), Status::Ok));
    assert_eq!(w(C64::new(0.0, 1.0)).re, 0.427583576155807);
}

#[test]
fn overflow_and_signs() {
    let inf = f64::INFINITY;
    let same = |a: C64, b: C64| a.re.to_bits() == b.re.to_bits() && a.im.to_bits() == b.im.to_bits();
    // -(1 - 30i)^2 = 899 + 60i: cos 60 < 0, sin 60 < 0
    let v = eval(Func::W, C64::new(1.0, -30.0));
    assert!(same(v.value, C64::new(-inf, -inf)) && v.status == Status::Overflow && v.err.re == inf);
    assert!(same(w(C64::new(0.0, -30.0)), C64::new(inf, 0.0)));
    assert!(same(w(C64::new(-0.0, -1e200)), C64::new(inf, -0.0)));
    // Im = 2 e^(y^2) sin(2 x |y|) with a tiny x: still an infinity
    assert!(same(w(C64::new(-1e-300, -1e200)), C64::new(inf, -inf)));
    // one part overflows, the other does not: Im w = 4 x |y| e^(y^2) + ... for tiny x
    let v = w(C64::new(1e-300, -26.7));
    assert!(v.re == inf && v.im > 1e8 && v.im < 1e12);
    // zeros by symmetry have the sign of the limit
    let z = |s: f64| 0f64.copysign(s);
    for s in [1.0, -1.0] {
        assert!(same(w(C64::new(z(s), 2.0)), C64::new(w(C64::new(0.0, 2.0)).re, z(s))));
        assert_eq!(erf(C64::new(z(s), 1.0)).re.to_bits(), z(s).to_bits());
        assert_eq!(erf(C64::new(1.0, z(s))).im.to_bits(), z(s).to_bits());
        assert_eq!(erfc(C64::new(1.0, z(s))).im.to_bits(), z(-s).to_bits());
        assert_eq!(erfcx(C64::new(1.0, z(s))).im.to_bits(), z(-s).to_bits());
        assert_eq!(erfi(C64::new(z(s), 1.0)).re.to_bits(), z(s).to_bits());
        assert_eq!(dawson(C64::new(0.5, z(s))).im.to_bits(), z(s).to_bits());
        assert_eq!(dawson(C64::new(0.9241388730045917, z(s))).im.to_bits(), z(s).to_bits());
        assert_eq!(dawson(C64::new(0.9241388730045918, z(s))).im.to_bits(), z(-s).to_bits());
        assert_eq!(w_prime(C64::new(z(s), 1.0)).re.to_bits(), z(-s).to_bits());
    }
    // underflowed parts have their sign and a bound that is not 0
    let v = eval(Func::Erfc, C64::new(40.0, 1.0));
    assert!(v.value.re == 0.0 && v.err.re > 0.0 && v.status == Status::Ok);
    let c = -(1600.0f64 - 1.0) * 0.0 + (80.0f64).cos(); // e^(-z^2) = e^-1599 (cos 80 - i sin 80), w(iz) nearly 1/(40 sqrt(pi))
    assert_eq!(v.value.re.is_sign_negative(), c < 0.0);
    let v = eval(Func::W, C64::new(1e10, 0.0));
    assert!(v.value.re == 0.0 && !v.value.re.is_sign_negative() && v.err.re > 0.0);
    // Re w = y/(sqrt(pi) |z|^2) next to the axis, also below it
    let v = eval(Func::W, C64::new(1e3, -1e-200));
    assert!((v.value.re / (-1e-206 / std::f64::consts::PI.sqrt()) - 1.0).abs() < 1e-5 && v.err.re > 0.0 && v.err.re < 1e-222);
    // subnormal results are rounded once: erf(x) = 2x/sqrt(pi) is 1227231672305081.4844 and 2197858674403461.4749 units
    assert_eq!(erf(C64::new(5.373486381665176e-309, 0.0)).re.to_bits(), 1227231672305081);
    assert_eq!(erf(C64::new(9.62341823654935e-309, 0.0)).re.to_bits(), 2197858674403461);
    // no bound underflows to 0
    for x in [1e-310, 5e-324, 1e-200] {
        for (f, _) in FUNCS {
            let v = eval(f, C64::new(x, x));
            assert!(v.err.re > 0.0 && v.err.im > 0.0 && v.status == Status::Ok, "{f:?} {x:e} {v:?}");
        }
    }
}

#[test]
fn infinite_arguments() {
    let (inf, nan) = (f64::INFINITY, f64::NAN);
    let c = |f: Func, x: f64, y: f64| { let v = eval(f, C64::new(x, y)); (v.value.re, v.value.im, v.status) };
    let is = |a: (f64, f64, Status), re: f64, im: f64, s: Status| {
        let same = |a: f64, b: f64| a.to_bits() == b.to_bits() || a.is_nan() && b.is_nan();
        assert!(same(a.0, re) && same(a.1, im) && a.2 == s, "{a:?} instead of {re} {im} {s:?}");
    };
    use Status::*;
    is(c(Func::W, inf, 3.0), 0.0, 0.0, Ok);
    is(c(Func::W, -inf, -3.0), -0.0, -0.0, Ok);
    is(c(Func::W, 2.0, inf), 0.0, 0.0, Ok);
    is(c(Func::W, 0.0, -inf), inf, 0.0, Overflow);
    is(c(Func::W, 1.0, -inf), nan, nan, Undefined);
    is(c(Func::W, nan, 1.0), nan, nan, Undefined);
    is(c(Func::W, 0.0, nan), nan, 0.0, Undefined);
    is(c(Func::Erf, inf, 1.0), 1.0, 0.0, Ok);
    is(c(Func::Erf, -inf, -1.0), -1.0, -0.0, Ok);
    is(c(Func::Erf, 0.0, inf), 0.0, inf, Overflow);
    is(c(Func::Erf, 1.0, inf), nan, nan, Undefined);
    is(c(Func::Erfc, inf, 1.0), 0.0, -0.0, Ok);
    is(c(Func::Erfc, -inf, 1.0), 2.0, -0.0, Ok);
    is(c(Func::Erfc, 0.0, inf), 1.0, -inf, Overflow);
    is(c(Func::Erfi, 1.0, inf), 0.0, 1.0, Ok);
    is(c(Func::Erfi, inf, 0.0), inf, 0.0, Overflow);
    is(c(Func::Erfcx, inf, 1.0), 0.0, -0.0, Ok);
    is(c(Func::Erfcx, -inf, 0.0), inf, -0.0, Overflow);
    is(c(Func::Dawson, inf, 1.0), 0.0, -0.0, Ok);
    is(c(Func::Dawson, 0.0, -inf), 0.0, -inf, Overflow);
    is(c(Func::Dawson, 1.0, inf), nan, nan, Undefined);
    is(c(Func::WPrime, inf, 1.0), -0.0, -0.0, Ok);
    // each limit against the value at 1e200
    for (f, _) in FUNCS {
        for (x, y) in [(inf, 1.5), (-inf, 1.5), (inf, -1.5), (-inf, -1.5), (1.5, inf), (-1.5, inf), (1.5, -inf), (-1.5, -inf)] {
            let a = eval(f, C64::new(x, y));
            if a.status == Undefined {
                continue;
            }
            let big = |v: f64| if v.is_infinite() { 1e160f64.copysign(v) } else { v };
            let b = eval(f, C64::new(big(x), big(y)));
            assert!((a.value.re - b.value.re).abs() < 1e-150 && (a.value.im - b.value.im).abs() < 1e-150, "{f:?} {x} {y}: {a:?} {b:?}");
            let oscillates = matches!(f, Func::Erf | Func::Erfc | Func::Erfi);
            assert!(oscillates || a.value.re.is_sign_negative() == b.value.re.is_sign_negative() && a.value.im.is_sign_negative() == b.value.im.is_sign_negative(), "{f:?} {x} {y}: {a:?} {b:?}");
        }
    }
}

#[test]
fn voigt_values() {
    let mut r = Rng(7);
    for i in 0..count(300, 80) {
        let s = if i % 3 == 0 { 1.0 } else { 2f64.powf(40.0 * r.unit() - 20.0) };
        let x = r.sign() * s * [1.0, 5.0, 40.0][i % 3] * r.unit();
        let g = s * match i % 4 { 0 => 0.0, 1 => 1e-200, 2 => r.unit(), _ => 30.0 * r.unit() };
        let (v, d) = (voigt(x, s, g).unwrap(), voigt_partials(x, s, g).unwrap());
        let c = [v, d.dx, d.ds, d.dg];
        assert_eq!(fc::verify_voigt(x, s, g, c.map(|c| c.value), c.map(|c| c.err)), Ok(()), "{x:e} {s:e} {g:e} {c:?}");
        for c in c {
            assert!(c.status == Status::Ok && c.err <= c.value.abs() * 1.2e-16 + 1e-323, "{x:e} {s:e} {g:e} {c:?}");
        }
    }
}

/// Arguments with simple values, where exact zeros and ties would be: none may end as `Uncertain`. dV/ds = 0 at x = +-s, g = 0
/// (found by packcheck's fuzz: it took all the precisions, 0.2 s and more, and ended `Uncertain`).
#[test]
fn simple_arguments() {
    let good = |s: Status| matches!(s, Status::Ok | Status::Overflow);
    let v = [0.0, 0.25, 0.5, 1.0, 1.5, 2.0, 3.0, 4.0, 8.0, 9.0, 32.0, 1024.0, 1e-300, 5e-324, 1e300, 0.35546875, 0.7071067811865476, 1.4142135623730951];
    for a in v {
        for b in v {
            for (x, y) in [(a, b), (-a, b), (a, -b), (-a, -b)] {
                for (f, _) in FUNCS {
                    assert!(good(eval(f, C64::new(x, y)).status), "{f:?} {x:e} {y:e}");
                }
            }
            for x in v {
                if a == 0.0 && b == 0.0 {
                    continue;
                }
                let d = voigt_partials(-x, a, b).unwrap();
                assert!([voigt(x, a, b).unwrap(), d.dx, d.ds, d.dg].iter().all(|r| good(r.status)), "{x:e} {a:e} {b:e} {d:?}");
            }
        }
        assert!(good(fresnel(a).0.status) && good(fresnel(a).1.status));
    }
    // |z| = 1e194 (a sweep's find: the allowance for e^(-|z|^2) was larger than the value)
    assert_eq!(voigt(1.3736743472929714e84, 1.3306124500025471e-110, 3.910318545279494e-149).unwrap().status, Status::Ok);
    for s in [1.0, 0.3, 1e-200, 7e150] {
        let d = voigt_partials(-s, s, 0.0).unwrap().ds;
        assert!(d.value == 0.0 && d.err == 0.0);
        let next = f64::from_bits(s.to_bits() + 1);
        assert!(voigt_partials(next, s, 0.0).unwrap().ds.value > 0.0 && voigt_partials(s, next, 0.0).unwrap().ds.value < 0.0 || s == 7e150);
    }
}

#[test]
fn voigt_limits() {
    use std::f64::consts::PI;
    // Lorentzian at s = 0, also where x^2 + g^2 overflows or underflows; Gaussian at g = 0
    let l = voigt(1.0, 0.0, 1.0).unwrap();
    assert!((l.value - 0.5 / PI).abs() <= l.err + 3e-17);
    assert!((voigt(0.0, 0.0, 1e-200).unwrap().value * 1e-200 * PI - 1.0).abs() < 1e-15);
    assert!((voigt(1e200, 0.0, 1e200).unwrap().value * 1e200 * PI - 0.5).abs() < 1e-15);
    assert!((voigt(3.0, 1.0, 0.0).unwrap().value - (-4.5f64).exp() / (2.0 * PI).sqrt()).abs() < 1e-17);
    // continuity: tiny widths against 0
    for (x, w) in [(1.0, 0.7), (0.0, 2.0), (1e-3, 1e-2)] {
        for (a, b) in [(voigt(x, 1e-30, w), voigt(x, 0.0, w)), (voigt(x, w, 1e-30), voigt(x, w, 0.0))] {
            assert!((a.unwrap().value / b.unwrap().value - 1.0).abs() < 1e-15);
        }
        let (a, b) = (voigt_partials(x, 1e-30, w).unwrap(), voigt_partials(x, 0.0, w).unwrap());
        assert!((a.dg.value - b.dg.value).abs() <= 1e-15 * b.dg.value.abs() && (a.dx.value - b.dx.value).abs() <= 1e-15 * b.dx.value.abs());
    }
    assert_eq!(voigt(0.0, 1e-310, 0.0).unwrap().status, Status::Overflow);
    assert_eq!(voigt(f64::INFINITY, 1.0, 1.0).unwrap().value, 0.0);
    assert_eq!(voigt(1.0, 0.0, 0.0), Err(Error::BothZero));
    assert_eq!(voigt(1.0, -1.0, 1.0), Err(Error::Negative));
    assert_eq!(voigt(1.0, 1.0, -1e-300), Err(Error::Negative));
    assert_eq!(voigt(f64::NAN, 1.0, 1.0), Err(Error::Nan));
    assert_eq!(users::scipy::voigt_profile(0.0, 0.0, 0.0), f64::INFINITY);
    // total mass 1: the trapezoidal rule with step 1/4 on [-L, L], and the tails, 2 g/(pi L) (1 + O(1/L^2))
    let (s, g, n, h) = (1.0, 0.5, 40_000, 0.25);
    let sum: f64 = (-n..=n).map(|k| voigt(k as f64 * h, s, g).unwrap().value).sum::<f64>() * h;
    let l = (n as f64 + 0.5) * h;
    assert!((sum + 2.0 * g / (PI * l) - 1.0).abs() < 1e-11, "{sum}");
}

#[test]
fn fresnel_values() {
    let mut r = Rng(3);
    for i in 0..count(200, 200) {
        let x = match i % 4 { 0 => r.tiny(), 1 => 1.0 + 1e-15 * (i as f64 - 100.0), 2 => 19.0 * r.unit(), _ => 2.0 * r.unit() } * r.sign();
        let (c, s) = fresnel(x);
        assert_eq!(fc::verify_fresnel(x, [c.value, s.value], [c.err, s.err]), Ok(()), "{x:e} {c:?} {s:?}");
        assert!(c.err <= c.value.abs() * 1.2e-16 + 1e-323 && s.err <= s.value.abs() * 1.2e-16 + 1e-323);
    }
    // C(x) - 1/2 = sin(pi x^2/2)/(pi x) + ..., with x^2 = 10^20 a multiple of 4: S(x) = 1/2 - 1/(pi x)
    let (c, s) = fresnel(1e10);
    assert!(c.value == 0.5 && (s.value - (0.5 - 1.0 / (std::f64::consts::PI * 1e10))).abs() < 1e-16);
    assert_eq!(fresnel(f64::NEG_INFINITY).0.value, -0.5);
    assert_eq!(fresnel(1e300).1.value, 0.5);
}

/// w' = -2zw + 2i/sqrt(pi) and erfc(z) = e^(-z^2) w(iz), reflections and conjugates bit by bit.
#[test]
fn identities() {
    let mut r = Rng(99);
    for _ in 0..2000 {
        let k = 40.0 * r.unit() * r.unit();
        let (x, y) = (r.sign() * k * r.unit(), r.sign() * k * r.unit());
        let z = C64::new(x, y);
        let (a, b) = (w(z), w(C64::new(-x, y)));
        assert!(a.re == b.re && a.im == -b.im);
        let (a, b) = (erfcx(z), w(C64::new(-y, x)));
        assert!(a == b);
        let (a, b) = (erfi(z), erf(C64::new(-y, x)));
        assert!(a.re == b.im && a.im == -b.re);
        for f in [erf, dawson, erfi] {
            let (a, b, c) = (f(z), f(C64::new(-x, -y)), f(C64::new(x, -y)));
            assert!(a.re == -b.re && a.im == -b.im && a.re == c.re && a.im == -c.im);
        }
    }
}

/// The ball path agrees with check/ at several precisions, for points and for wide balls.
#[test]
fn balls() {
    use sagebrush_ball::{Ball, CBall, Mag};
    let mut r = Rng(5);
    let f = |x: f64| Ball::from_f64_exact(x).unwrap();
    for i in 0..count(150, 30) {
        let m = [2.0, 10.0, 35.0][i % 3];
        let (x, y) = (r.sign() * m * r.unit(), r.sign() * m * r.unit());
        let y = if i % 11 == 0 { 0.0 } else { y };
        let (func, fcf) = FUNCS[(i / 3) % 7];
        let prec = [2, 53, 113, 400, 900][i % 5];
        let z = CBall::new(f(x), f(y));
        let v = ball::eval(func, &z, prec).unwrap();
        let (a, b, p) = fc::value(fcf, x, y).unwrap();
        let t = |a: fc::Big| Ball::exact(a, -(p as i64)).add_error(Mag::pow2(-1100));
        assert!(v.re.overlaps(&t(a.clone())) && v.im.overlaps(&t(b.clone())), "{func:?} {x} {y} {prec}");
        if func == Func::W && y >= 0.0 {
            // the promise of `ball::w`: a radius of at most 2^(4 - prec) |w|
            let bound = v.upper_abs().mul_2exp(4 - prec as i64);
            assert!(v.re.rad() <= bound && v.im.rad() <= bound, "{x} {y} {prec}");
        }
        // a ball around a point 2^-k away holds this value too
        let k = [3, 10, 40][i % 3];
        let off = (2f64).powi(-k) * 0.7;
        let wide = |x: f64| f(x + off).add_error(Mag::pow2(-k as i64));
        if let Ok(v) = ball::eval(func, &CBall::new(wide(x), wide(y)), prec) {
            assert!(v.re.overlaps(&t(a)) && v.im.overlaps(&t(b)), "wide {func:?} {x} {y} {prec} {k}");
        }
    }
}

/// The ball path at its largest precision and at its limits.
#[test]
fn ball_limits() {
    use sagebrush_ball::{Ball, CBall, Mag};
    let f = |x: f64| Ball::from_f64_exact(x).unwrap();
    // the largest precision, on both sides of the asymptotic series; two precisions agree
    for (x, y) in [(1.0, 0.25), (3.0, -2.0), (30.0, 0.0), (0.0, 80.0), (1e10, 1e-10)] {
        let z = CBall::new(f(x), f(y));
        let (a, b) = (ball::w(&z, 4096).unwrap(), ball::w(&z, 1000).unwrap());
        assert!(a.overlaps(&b) && a.re.rel_accuracy_bits().max(a.im.rel_accuracy_bits()) > 4080);
    }
    let z = CBall::new(f(1.0), f(0.0));
    assert_eq!(ball::w(&z, 1).err(), Some(Error::Precision));
    assert_eq!(ball::w(&z, 4097).err(), Some(Error::Precision));
    assert_eq!(ball::w(&CBall::new(f(0.0), f(-1e6)), 100).err(), Some(Error::Range));
    assert_eq!(ball::w(&CBall::new(Ball::indeterminate(), f(0.0)), 100).err(), Some(Error::Range));
    // a midpoint of 5 million bits, beyond what the engine multiplies rightly: rounded first, and quick
    let long = f(1.0).add(&f(1.0).mul_2exp(-5_000_000), 6_000_000);
    let (a, b) = (ball::w(&CBall::new(long.clone(), long), 500).unwrap(), ball::w(&CBall::new(f(1.0), f(1.0)), 500).unwrap());
    assert!(a.overlaps(&b) && a.re.rel_accuracy_bits() > 490);
    // Re z^2 just below 2^30, refused because its bound is rounded up; well below it, not
    let edge = |x: f64| ball::w(&CBall::new(f(x), f(-9.313225746154785e-10)), 60);
    assert!(edge(32768.0 - 9.5367431640625e-7).err() == Some(Error::Range) && edge(32767.0).is_ok());
    // the stated limits of `Range`: the phase 2xy at 2^65536, and wide balls across an axis
    let diag = |k: i64| CBall::new(f(1.0).mul_2exp(k), f(-1.0).mul_2exp(k));
    // (the last exponent that is accepted takes several seconds, for pi to 65536 bits: only with FULL=1)
    let last = if std::env::var("FULL").is_ok() { 32767 } else { 8192 };
    assert!(ball::w(&diag(last), 60).is_ok() && ball::w(&diag(32768), 60).err() == Some(Error::Range));
    assert!(ball::w(&CBall::new(f(1.0).mul_2exp(50000), f(1.0).mul_2exp(50000)), 60).is_ok());
    let wide = |x: f64, y: f64| CBall::new(f(x).add_error(Mag::pow2(-1)), f(y).add_error(Mag::pow2(-1)));
    for (func, _) in FUNCS {
        let real_axis = matches!(func, Func::W | Func::WPrime | Func::Dawson | Func::Erfi);
        let (on, off) = if real_axis { ((2.0, 0.1), (0.1, 2.0)) } else { ((0.1, 2.0), (2.0, 0.1)) };
        assert_eq!(ball::eval(func, &wide(on.0, on.1), 60).err(), Some(Error::Range), "{func:?}");
        assert!(ball::eval(func, &wide(off.0, off.1), 60).is_ok(), "{func:?}");
    }
}

/// Large arguments in the lower half-plane, where e^(-z^2) has modulus about 1 and a phase of up to 10^616 radians: w(z) + w(-z)
/// against the ball path of twice the precision, which reduces the phase with that many bits.
#[test]
fn large_phases() {
    use sagebrush_ball::{Ball, CBall};
    let f = |x: f64| Ball::from_f64_exact(x).unwrap();
    for x in [800.5, 3e4, 6.6e7, 7.1e7, 1e10, 1.234e100, 1e300] {
        let v = eval(Func::W, C64::new(x, -x));
        let b = ball::w(&CBall::new(f(x), f(-x)), 2500).unwrap();
        for (v, e, b) in [(v.value.re, v.err.re, &b.re), (v.value.im, v.err.im, &b.im)] {
            let claim = f(v).add(&Ball::zero(), 5000).add_error(sagebrush_ball::Mag::from_bigint_up(&f(e).mid().0, f(e).mid().1));
            assert!(claim.contains(b), "{x}: {v:e} {e:e}");
        }
        assert_eq!(v.status, Status::Ok);
    }
}

/// Is |v - t| <= e for certain, t anywhere in the ball b? Compared exactly: nothing of e is rounded up.
fn sharp(v: f64, e: f64, b: &sagebrush_ball::Ball) -> bool {
    use sagebrush_ball::Ball;
    let d = Ball::from_f64_exact(v).unwrap().sub(b, 6000);
    let e = Ball::from_f64_exact(e).unwrap();
    [e.sub(&d, 6000), e.add(&d, 6000)].iter().all(|t| !num_traits::Signed::is_negative(&t.lower().0))
}

/// First review, finding 1: 2xy just below 2^51, where the multiple of pi/2 was taken from a quotient rounded to 1/4 and the reduced
/// argument left the range of the Taylor series; the bound was then up to 1e-14 of itself too small.
#[test]
fn bounds_near_the_largest_phases() {
    use sagebrush_ball::{Ball, CBall};
    let f = |x: f64| Ball::from_f64_exact(x).unwrap();
    let mut bad = vec![];
    for x in [33475895.173730798, 33471374.92195762, 33469057.467989203, 33293764.030374486, 33346913.34319461] {
        for (func, a, b) in [(Func::W, x, -x), (Func::W, -x, -x), (Func::Erfcx, -x, x), (Func::Erfcx, -x, -x)] {
            let v = eval(func, C64::new(a, b));
            let t = ball::eval(func, &CBall::new(f(a), f(b)), 1500).unwrap();
            for (v, e, t) in [(v.value.re, v.err.re, &t.re), (v.value.im, v.err.im, &t.im)] {
                if !sharp(v, e, t) {
                    bad.push((func, a, b, v, e));
                }
            }
        }
    }
    assert!(bad.is_empty(), "{} bounds too small: {bad:?}", bad.len());
}

/// First review, remark 2: the bound just above the smallest normal double, next to a tie.
#[test]
fn bound_of_the_smallest_normal_values() {
    let v = eval(Func::Erf, C64::new(2.76892308473868e-308, 0.0));
    assert!(v.value.re >= f64::MIN_POSITIVE && v.err.re == 5e-324 && v.status == Status::Ok, "{v:?}");
    // over the change from subnormal to normal: claim 2, err <= 0.502 ulp + 2^-1074, and never 0
    let mut r = Rng(11);
    for _ in 0..3000 {
        let v = eval(Func::Erf, C64::new(2.2250738585072014e-308 * (0.5 + 2.0 * r.unit()), 0.0));
        let ulp = f64::from_bits(v.value.re.to_bits() + 1) - v.value.re;
        assert!(v.err.re >= 5e-324 && v.err.re <= (0.502 * (ulp / 5e-324) + 1.0).floor() * 5e-324, "{v:?}");
    }
}

/// Every function of `users` at points where no two of them, and no two orders of the arguments, agree. The values are those of
/// scripts/ref.py (mpmath), rounded to doubles.
#[test]
fn user_calls() {
    use users::{matlab, scipy};
    assert_eq!(scipy::fresnel(1.5), (0.6975049600820931, 0.4452611760398215)); // (S, C), as SciPy
    assert_eq!(scipy::fresnel(-1.5), (-0.6975049600820931, -0.4452611760398215));
    assert_eq!((matlab::fresnelc(1.5), matlab::fresnels(1.5)), (0.4452611760398215, 0.6975049600820931));
    assert_eq!(scipy::voigt_profile(1.25, 2.0, 0.5), 0.14080977421001498); // (x, sigma, gamma)
    assert_eq!(scipy::voigt_profile(1.25, 0.5, 2.0), 0.11444944721696945);
    assert!(scipy::voigt_profile(1.0, -1.0, 1.0).is_nan() && scipy::voigt_profile(1.0, 1.0, -1.0).is_nan());
    assert!(scipy::voigt_profile(f64::NAN, 0.0, 0.0).is_nan() && scipy::voigt_profile(1.0, 0.0, 0.0) == 0.0);
    let real = [0.7111556336535151, 0.28884436634648486, 0.5069376502931449, 1.035757284411963, 0.5230127677445182];
    assert_eq!([scipy::erf, scipy::erfc, scipy::erfcx, scipy::erfi, scipy::dawsn].map(|f| f(0.75)), real);
    assert_eq!([matlab::erf, matlab::erfc, matlab::erfcx, matlab::erfi].map(|f| f(0.75)), real[..4]);
    let z = C64::new(0.75, 0.5);
    let c = |a, b| C64::new(a, b);
    let table = [
        c(0.4479233100737359, 0.3043507019013792),
        c(0.8415518100363321, 0.31630101006048095),
        c(0.1584481899636679, -0.31630101006048095),
        c(0.45315845105538954, -0.16870812439823646),
        c(0.7217067126348818, 0.8355922696635633),
        c(0.7116830011115273, 0.07744887930321397),
    ];
    assert_eq!([scipy::wofz, scipy::erf_c, scipy::erfc_c, scipy::erfcx_c, scipy::erfi_c, scipy::dawsn_c].map(|f| f(z)), table);
    assert_eq!([w, erf, erfc, erfcx, erfi, dawson].map(|f| f(z)), table);
    assert_eq!((matlab::dawson(z), matlab::dawson(c(0.75, 0.0)).re), (table[5], real[4]));
}

/// f() on a thread of its own, or None after the time limit (the thread is then left running).
fn timed<T: Send + 'static>(seconds: u64, f: impl FnOnce() -> T + Send + 'static) -> Option<T> {
    let (send, receive) = std::sync::mpsc::channel();
    std::thread::spawn(move || send.send(f()));
    receive.recv_timeout(std::time::Duration::from_secs(seconds)).ok()
}

/// Second review, finding 1: exponents of z up to and beyond the ends of the engine's range, on the axes, beside them and on the
/// diagonals. Every call comes back, with an enclosure or with `Range`; from 2^39 on (|z|^2 leaves the range) always with `Range`.
#[test]
fn huge_exponents() {
    use sagebrush_ball::{Ball, CBall};
    let mut late = vec![];
    for (func, _) in FUNCS {
        for sign in [1i64, -1] {
            for near in [1i64 << 37, 1 << 38, 1 << 39, 1 << 40] {
                for d in [-1i64, 0, 1] {
                    let e = sign * (near + d);
                    let r = timed(20, move || {
                        let u = |s: i64, k: i64| Ball::from_i64(s).mul_2exp(k);
                        let mut points = vec![];
                        for s in [1, -1] {
                            points.extend([(u(s, e), Ball::zero()), (Ball::zero(), u(s, e)), (u(s, e), u(1, 0)), (u(1, 0), u(s, e))]);
                            points.extend([(u(s, e), u(1, e)), (u(s, e), u(-1, e)), (u(s, e), u(3, e - 7)), (u(3, -e), u(s, e))]);
                        }
                        for (x, y) in points {
                            let z = CBall::new(x, y);
                            let v = ball::eval(func, &z, 60);
                            let what = format!("{func:?} at 2^({e}): {} {}", z.re, z.im);
                            let Ok(v) = v else {
                                assert_eq!(v.err(), Some(Error::Range), "{what}");
                                continue;
                            };
                            assert!(v.re.is_finite() && v.im.is_finite(), "{what}");
                            assert!(sign < 0 || near < 1 << 39 || near == 1 << 39 && d < 0 || !z.re.is_finite(), "{what}");
                            if func == Func::W && !z.im.is_negative() && z.re.is_finite() && z.im.is_finite() {
                                // w = i/(sqrt(pi) z) (1 + ...) for large z, 1 + ... for small
                                let one = CBall::real(Ball::one());
                                if sign > 0 {
                                    let q = v.mul(&z, 80).scale(&sagebrush_ball::pi(80).sqrt(80).unwrap(), 80);
                                    assert!(q.sub(&CBall::new(Ball::zero(), Ball::one()), 80).upper_abs().le_pow2(-50), "{what}");
                                } else if z.re.upper_abs().le_pow2(-99) && z.im.upper_abs().le_pow2(-99) {
                                    assert!(v.sub(&one, 80).upper_abs().le_pow2(-50), "{what}");
                                }
                            }
                        }
                    });
                    if r.is_none() {
                        late.push((func, e));
                    }
                }
            }
        }
    }
    assert!(late.is_empty(), "no answer in 20 s, or a failure: {late:?}");
}

/// A wide ball that reaches the real axis: what comes back holds w at points of it, w(0) = 1 among them.
#[test]
fn wide_balls_hold_their_values() {
    use sagebrush_ball::{Ball, CBall, Mag};
    let f = |x: f64| Ball::from_f64_exact(x).unwrap();
    for (x, y) in [(0.0, 0.5), (0.5, 1.0), (-3.0, 0.5)] {
        let v = ball::w(&CBall::new(f(x).add_error(Mag::pow2(0)), f(y).add_error(Mag::pow2(-1))), 60).unwrap();
        for (a, b) in [(-1.0, -0.5), (0.0, -0.5), (1.0, -0.5), (-0.5, 0.0), (0.0, 0.0), (1.0, 0.5)] {
            let p = ball::w(&CBall::new(f(x + a), f(y + b)), 60).unwrap();
            assert!(v.overlaps(&p), "{} {}: {p} is not in {v}", x + a, y + b);
        }
    }
}

/// Zeros by their bits (`==` doesn't tell their signs apart), and the part of erfc that no NaN beside it changes.
#[test]
fn signs_of_zeros_and_a_nan() {
    // V falls on both sides of x = 0: dV/dx has the sign of -x
    for s in [0.0, 1.0] {
        for x in [0.0f64, -0.0] {
            assert_eq!(voigt_partials(x, s, 0.5).unwrap().dx.value.to_bits(), (-x).to_bits(), "{x:?} {s}");
        }
    }
    let (s, c) = users::scipy::fresnel(-0.0);
    assert_eq!((s.to_bits(), c.to_bits()), (0, 0));
    // Re erfc(iy) = 1 for all y
    let v = eval(Func::Erfc, C64::new(0.0, f64::NAN));
    assert!(v.value.re == 1.0 && v.value.im.is_nan(), "{v:?}");
}
