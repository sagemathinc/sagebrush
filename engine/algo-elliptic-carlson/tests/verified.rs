//! Values and bounds against check/ (the trapezoidal rule with a proved bound; tanh-sinh for Legendre).
//! The plain tests take a few of the random arguments; `everything` takes all of them, some minutes:
//! `cargo test --release --test verified -- --ignored`.
use carlson_check::{verify, verify_legendre, Claim, Fun, Leg, Num, Refusal};
use sagebrush_ball::{Ball, CBall};
use sagebrush_bigint::Sign;
use sf_carlson::*;

struct Rng(u64);
impl Rng {
    fn u(&mut self) -> f64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 11) as f64 / (1u64 << 53) as f64
    }
    fn lg(&mut self, a: f64, b: f64) -> f64 {
        10f64.powf(a + (b - a) * self.u())
    }
    fn sign(&mut self) -> f64 {
        if self.u() < 0.5 { -1.0 } else { 1.0 }
    }
    fn z(&mut self) -> C64 {
        let (r, t) = (self.lg(-2.0, 2.0), 6.2 * self.u() - 3.1);
        C64::new(r * t.cos(), r * t.sin())
    }
    fn right(&mut self) -> C64 {
        let z = self.z();
        C64::new(z.re.abs(), z.im)
    }
}

fn check(f: Fun, x: &[f64], r: Result<Val, Error>) {
    let v = r.unwrap_or_else(|e| panic!("{f:?} {x:?}: {e}"));
    let a: Vec<_> = x.iter().map(|x| (*x, 0.0)).collect();
    assert_eq!(verify(f, &a, &Claim::real(v.value, v.err).unwrap()), Ok(()), "{f:?} {x:?} {v:?}");
    let ulp = f64::from_bits(v.value.abs().to_bits() + 1) - v.value.abs();
    assert!(v.err <= 0.500001 * ulp, "{f:?} {x:?} {v:?}");
    // one unit in the last place off, and a bound a thousandth of the error
    let w = f64::from_bits(v.value.to_bits() + 1);
    assert_eq!(verify(f, &a, &Claim::real(w, v.err * 0.99).unwrap()), Err(Refusal::Wrong), "{f:?} {x:?}");
}
fn check_c(f: Fun, x: &[C64], r: Result<CVal, Error>) {
    let v = r.unwrap_or_else(|e| panic!("{f:?} {x:?}: {e}"));
    let a: Vec<_> = x.iter().map(|x| (x.re, x.im)).collect();
    let c = Claim::complex((v.value.re, v.value.im), (v.err_re, v.err_im)).unwrap();
    assert_eq!(verify(f, &a, &c), Ok(()), "{f:?} {x:?} {v:?}");
}

fn real_arguments(count: usize) {
    let mut r = Rng(1);
    for e in [2.0, 40.0, 100.0] {
        for i in 0..count {
            let mut a = [r.lg(-e, e), r.lg(-e, e), r.lg(-e, e), r.lg(-e, e)];
            if i % 4 == 0 {
                a[0] = 0.0;
            }
            let [x, y, z, p] = a;
            check(Fun::Rf, &[x, y, z], rf(x, y, z));
            check(Fun::Rc, &[x, y], rc(x, y));
            check(Fun::Rd, &[x, y, z], rd(x, y, z));
            check(Fun::Rj, &[x, y, z, p], rj(x, y, z, p));
            check(Fun::Rg, &[x, y, z], rg(x, y, z));
        }
    }
}

fn principal_values(count: usize) {
    let mut r = Rng(2);
    for i in 0..count {
        let e = if i % 3 == 0 { 30.0 } else { 2.0 };
        let (mut x, mut y, z, p) = (r.lg(-e, e), r.lg(-e, e), r.lg(-e, e), r.lg(-e, e));
        check(Fun::Rc, &[x, -p], rc(x, -p));
        if i % 5 == 0 {
            x = 0.0;
        }
        if i % 7 == 0 {
            y = z;
        }
        check(Fun::Rj, &[z, x, y, -p], rj(z, x, y, -p));
    }
    // next to the zero of p -> RJ(2, 3, 4, p): terms cancel
    for p in [-1.2552, -1.25525, -1.2551] {
        check(Fun::Rj, &[2.0, 3.0, 4.0, p], rj(2.0, 3.0, 4.0, p));
    }
}

fn complex_arguments(count: usize) {
    let mut r = Rng(3);
    for _ in 0..count {
        let (x, y, z) = (r.z(), r.z(), r.z());
        check_c(Fun::Rf, &[x, y, z], rf_c(x, y, z));
        check_c(Fun::Rc, &[x, y], rc_c(x, y));
        check_c(Fun::Rd, &[x, y, z], rd_c(x, y, z));
        check_c(Fun::Rg, &[x, y, z], rg_c(x, y, z));
        let q = C64::new(-r.lg(-1.0, 1.0), 0.0);
        check_c(Fun::Rc, &[x, q], rc_c(x, q));
        // Carlson's classes A, B, C, and p = z
        let a = [r.right(), r.right(), r.right(), r.right()];
        check_c(Fun::Rj, &a, rj_c(a[0], a[1], a[2], a[3]));
        let b = [r.lg(-2.0, 2.0).into(), r.lg(-2.0, 2.0).into(), r.lg(-2.0, 2.0).into(), y];
        check_c(Fun::Rj, &b, rj_c(b[0], b[1], b[2], b[3]));
        let c = [x, b[0], C64::new(x.re, -x.im), y];
        check_c(Fun::Rj, &c, rj_c(c[0], c[1], c[2], c[3]));
        let d = [x, y, z, y];
        check_c(Fun::Rj, &d, rj_c(d[0], d[1], d[2], d[3]));
    }
}

/// All arguments left of the imaginary axis on one side of the cut (computed at their negatives), conjugate pairs
/// next to the cut, and p far away.
fn left_half_plane(count: usize) {
    let mut r = Rng(6);
    // (the check covers no spread of angles near 2 pi: count what it does)
    let (mut done, mut left_out) = (0, 0);
    let mut check_if = |f: Fun, x: &[C64], v: Result<CVal, Error>| {
        let v = v.unwrap_or_else(|e| panic!("{f:?} {x:?}: {e}"));
        let a: Vec<_> = x.iter().map(|x| (x.re, x.im)).collect();
        match verify(f, &a, &Claim::complex((v.value.re, v.value.im), (v.err_re, v.err_im)).unwrap()) {
            Ok(()) => done += 1,
            Err(Refusal::Wrong) => panic!("{f:?} {x:?} {v:?}"),
            Err(_) => left_out += 1,
        }
    };
    for i in 0..count {
        let side = r.sign();
        let mut left = |thin: f64| {
            let z = r.z();
            C64::new(-z.re.abs(), side * z.im.abs() * thin)
        };
        let thin = [1.0, 1e-3, 1e-12][i % 3];
        let (mut x, y, z) = (left(thin), left(thin), left(1.0));
        if i % 4 == 3 {
            x = 0.0.into();
        }
        check_c(Fun::Rf, &[x, y, z], rf_c(x, y, z));
        check_c(Fun::Rc, &[x, y], rc_c(x, y));
        check_c(Fun::Rd, &[x, y, z], rd_c(x, y, z));
        check_c(Fun::Rg, &[x, y, z], rg_c(x, y, z));
        let (c, q) = (C64::new(y.re, -y.im), C64::from(z.im.abs()));
        check_if(Fun::Rf, &[q, y, c], rf_c(q, y, c));
        check_if(Fun::Rd, &[y, c, q], rd_c(y, c, q));
        check_if(Fun::Rg, &[y, q, c], rg_c(y, q, c));
        for w in [z, C64::new(-z.re * 1e9, thin), C64::new(z.re * 1e9, 1.0), C64::new(0.5, z.im * 1e20)] {
            check_if(Fun::Rj, &[y, c, q, w], rj_c(y, c, q, w));
            check_if(Fun::Rj, &[0.0.into(), q, 1.5.into(), w], rj_c(0.0.into(), q, 1.5.into(), w));
        }
    }
    assert!(done >= 5 * count, "{done} {left_out}");
}

/// A part far smaller than the other keeps its relative accuracy.
#[test]
fn small_parts() {
    for e in [1e-20, 1e-60, 1e-150, 1e-300] {
        let (x, y) = (C64::new(1.5, e), C64::new(2.0, 0.0));
        let v = rf_c(x, y, 3.0.into()).unwrap();
        // d RF/dx = -RD(y, z, x)/6 (DLMF 19.18.1)
        let d = -rd(2.0, 3.0, 1.5).unwrap().value / 6.0 * e;
        assert!((v.value.im / d - 1.0).abs() < 1e-15 && v.err_im < 1.2e-16 * d.abs(), "{e}: {v:?} {d}");
        // nearly conjugate: the imaginary part comes from cancellation
        let v = rf_c(C64::new(1.0, 1.0), C64::new(1.0, -1.0), C64::new(2.0, e)).unwrap();
        let d = -rd_c(C64::new(1.0, 1.0), C64::new(1.0, -1.0), 2.0.into()).unwrap().value.re / 6.0 * e;
        assert!((v.value.im / d - 1.0).abs() < 1e-15 && v.err_im < 1.2e-16 * d.abs(), "{e}: {v:?} {d}");
    }
}

fn legendre_forms(count: usize) {
    let mut r = Rng(4);
    for i in 0..count {
        let phi = r.sign() * if i % 2 == 0 { 1.5 * r.u() } else { 30.0 * r.u() };
        let m = if i % 3 == 0 { -r.lg(-2.0, 2.0) } else { r.u() };
        let n = if i % 4 == 0 { -r.lg(-2.0, 2.0) } else if i % 4 == 1 { -r.lg(1.0, 8.0) } else { r.u() };
        for (k, v) in [(Leg::F, ellip_f(phi, m)), (Leg::E, ellip_e(phi, m)), (Leg::Pi(n), ellip_pi(n, phi, m)), (Leg::Pi(n), ellip_pi_plus(-n, phi, m))] {
            let v = v.unwrap();
            assert_eq!(verify_legendre(k, phi, m, v.value, v.err), Ok(()), "{k:?} {phi} {m}");
            assert!(v.err <= 1.12e-16 * v.value.abs());
        }
        // m > 1 up to the branch point
        let m = 1.0 + r.lg(-2.0, 2.0);
        let phi = m.sqrt().recip().asin() * (1.0 - r.lg(-6.0, 0.0));
        let (f, e) = (ellip_f(phi, m).unwrap(), ellip_e(phi, m).unwrap());
        assert_eq!(verify_legendre(Leg::F, phi, m, f.value, f.err), Ok(()), "F {phi} {m}");
        assert_eq!(verify_legendre(Leg::E, phi, m, e.value, e.err), Ok(()), "E {phi} {m}");
    }
}

fn num(b: &Ball) -> (Num, Num) {
    let (m, e) = b.mid();
    let (s, d) = m.to_u64_digits();
    let (r, re) = b.rad().to_dyadic().unwrap();
    (Num::new(s == Sign::Minus, &d, e), Num::new(false, &r.to_u64_digits().1, re))
}

fn balls_of_high_precision(sizes: &[(u64, usize)]) {
    let mut r = Rng(5);
    for &(prec, count) in sizes {
        for _ in 0..count {
            let v: Vec<C64> = (0..4).map(|_| r.right()).collect();
            let c: Vec<CBall> = v.iter().map(|z| CBall::new(Ball::from_f64_exact(z.re).unwrap(), Ball::from_f64_exact(z.im).unwrap())).collect();
            let a: Vec<_> = v.iter().map(|z| (z.re, z.im)).collect();
            for (f, n, w) in [
                (Fun::Rf, 3, ball::rf_c(&c[0], &c[1], &c[2], prec)),
                (Fun::Rc, 2, ball::rc_c(&c[0], &c[1], prec)),
                (Fun::Rd, 3, ball::rd_c(&c[0], &c[1], &c[2], prec)),
                (Fun::Rg, 3, ball::rg_c(&c[0], &c[1], &c[2], prec)),
                (Fun::Rj, 4, ball::rj_c(&c[0], &c[1], &c[2], &c[3], prec)),
            ] {
                let w = w.unwrap();
                assert!(w.re.rel_accuracy_bits() >= prec as i64 && w.im.rel_accuracy_bits() >= prec as i64);
                let ((re, err_re), (im, err_im)) = (num(&w.re), num(&w.im));
                assert_eq!(verify(f, &a[..n], &Claim { re, im, err_re, err_im }), Ok(()), "{f:?} {a:?} {prec}");
            }
        }
    }
}

#[test]
fn some_real_arguments() {
    real_arguments(3);
}
#[test]
fn some_principal_values() {
    principal_values(2);
}
#[test]
fn some_complex_arguments() {
    complex_arguments(1);
}
#[test]
fn some_of_the_left_half_plane() {
    left_half_plane(1);
}
#[test]
fn some_legendre_forms() {
    legendre_forms(6);
}
#[test]
fn some_balls() {
    balls_of_high_precision(&[(30, 1)]);
}
/// All arguments, as the reviews ran them.
#[test]
#[ignore = "minutes"]
fn everything() {
    std::thread::scope(|s| {
        s.spawn(|| balls_of_high_precision(&[(30, 3), (200, 2), (600, 1)]));
        s.spawn(|| principal_values(60));
        s.spawn(|| complex_arguments(25));
        s.spawn(|| {
            real_arguments(12);
            left_half_plane(16);
            legendre_forms(30);
        });
    });
}
