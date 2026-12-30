//! Fixed numbers for every public function and every output field. tests/fixed/table.rs holds pairs hi + lo, calculated apart from src/
//! with 400 bits and more by scripts/gen_fixed.py (mpmath). A value must be hi, and its bound must be at least |lo| and at most 2^-60 of
//! the value above it.
mod table;
use sagebrush_ball::{Ball, CBall, Mag};
use sf_faddeeva::*;
use table::*;

fn is(v: Real, (hi, lo): (f64, f64), what: &str) {
    assert!(v.value == hi, "{what}: {v:?} instead of {hi:e}");
    // (2^-1074 for what underflows)
    let small = if hi.abs() < 1e-290 { 5e-324 } else { 0.0 };
    assert!(v.err >= lo.abs() && v.err <= lo.abs() + hi.abs() * 2f64.powi(-60) + small, "{what}: bound {:e}, error {lo:e}", v.err);
    assert_eq!(v.status, Status::Ok, "{what}");
}
fn neg((a, b): (f64, f64)) -> (f64, f64) {
    (-a, -b)
}

#[test]
fn complex_functions() {
    use users::{matlab, scipy};
    for &(f, x, y, re, im) in EVAL {
        let z = C64::new(x, y);
        let v = eval(f, z);
        let what = format!("{f:?} at {x:e} {y:e}");
        is(Real { value: v.value.re, err: v.err.re, status: v.status }, re, &what);
        is(Real { value: v.value.im, err: v.err.im, status: v.status }, im, &what);
        // a part that is 0 by symmetry is exact
        for (v, e, zero) in [(v.value.re, v.err.re, x == 0.0), (v.value.im, v.err.im, y == 0.0)] {
            assert!(!(zero && v == 0.0) || e == 0.0, "{what}");
        }
        if y == 0.0 {
            is(eval_real(f, x), re, &what);
        }
        let plain: &[fn(C64) -> C64] = match f {
            Func::W => &[w, scipy::wofz],
            Func::WPrime => &[w_prime],
            Func::Erf => &[erf, scipy::erf_c],
            Func::Erfc => &[erfc, scipy::erfc_c],
            Func::Erfcx => &[erfcx, scipy::erfcx_c],
            Func::Erfi => &[erfi, scipy::erfi_c],
            Func::Dawson => &[dawson, scipy::dawsn_c, matlab::dawson],
        };
        for g in plain {
            assert_eq!(g(z), C64::new(re.0, im.0), "{what}");
        }
        let real: &[fn(f64) -> f64] = match f {
            Func::W | Func::WPrime => &[],
            Func::Erf => &[scipy::erf, matlab::erf],
            Func::Erfc => &[scipy::erfc, matlab::erfc],
            Func::Erfcx => &[scipy::erfcx, matlab::erfcx],
            Func::Erfi => &[scipy::erfi, matlab::erfi],
            Func::Dawson => &[scipy::dawsn],
        };
        for g in real.iter().filter(|_| y == 0.0) {
            assert_eq!(g(x), re.0, "{what}");
        }
    }
}

#[test]
fn voigt_and_fresnel() {
    use users::{matlab, scipy};
    for &(x, s, g, [v, dx, ds, dg]) in VOIGT {
        let what = format!("V at {x:e} {s:e} {g:e}");
        is(voigt(x, s, g).unwrap(), v, &what);
        assert_eq!(scipy::voigt_profile(x, s, g), v.0);
        for (x, dx) in [(x, dx), (-x, neg(dx))] {
            let d = voigt_partials(x, s, g).unwrap();
            is(d.dx, dx, &what);
            is(d.ds, ds, &what);
            assert!(d.ds.err == 0.0 || ds.0 != 0.0, "{what}"); // (exact at s = 0 and at g = 0, x = +-s)
            is(d.dg, dg, &what);
        }
    }
    for &(x, [c, s]) in FRESNEL {
        for (x, c, s) in [(x, c, s), (-x, neg(c), neg(s))] {
            let (a, b) = fresnel(x);
            is(a, c, &format!("C at {x:e}"));
            is(b, s, &format!("S at {x:e}"));
            assert_eq!(scipy::fresnel(x), (s.0, c.0));
            assert_eq!((matlab::fresnelc(x), matlab::fresnels(x)), (c.0, s.0));
        }
    }
}

/// Values that the definitions (NIST DLMF 7.2) give, w(0) = 1 and w'(0) = 2i/sqrt(pi), and the first zero of w, published to seven
/// digits (entry.json).
#[test]
fn known_values() {
    assert_eq!(w(C64::new(0.0, 0.0)), C64::new(1.0, 0.0));
    assert_eq!(w_prime(C64::new(0.0, 0.0)), C64::new(0.0, std::f64::consts::FRAC_2_SQRT_PI));
    let z = w(C64::new(1.991467, -1.354810));
    assert!(z.re.abs() + z.im.abs() < 1e-5);
}

fn long((e, m): Long) -> Ball {
    let sum = m.iter().enumerate().fold(Ball::zero(), |s, (k, &m)| s.add(&Ball::from_i64(m).mul_2exp(e - 60 * (k as i64 + 1)), 400));
    sum.add_error(Mag::pow2(e - 298))
}
fn exact(x: f64) -> Ball {
    Ball::from_f64_exact(x).unwrap()
}
fn point(x: f64, y: f64) -> CBall {
    CBall::new(exact(x), exact(y))
}

/// The ball functions against 300 bits, with radii of the size that is asked for.
#[test]
fn ball_functions() {
    for &(f, x, y, re, im) in BALL {
        for p in [40, 100, 250] {
            let v = ball::eval(f, &point(x, y), p).unwrap();
            let (re, im) = (long(re), long(im));
            assert!(v.re.overlaps(&re) && v.im.overlaps(&im), "{f:?} {x} {y} {p}");
            // (these points lose no more than about 12 bits to cancellation)
            let most = re.upper_abs().max(im.upper_abs()).mul_2exp(16 - p as i64);
            assert!(v.re.rad() <= most && v.im.rad() <= most, "{f:?} {x} {y} {p}: {:?} {:?}", v.re.rad(), v.im.rad());
            if f == Func::W {
                let u = ball::w(&point(x, y), p).unwrap();
                assert!(u.re.overlaps(&re) && u.im.overlaps(&im));
            }
        }
    }
}

/// SPEC.md on `ball::w`: below the real axis about 2 log2 |z| bits are lost, and that many more bring them back; midpoints of over 2^20 bits
/// are rounded, and the enclosure stays valid.
#[test]
fn radius_for_large_arguments() {
    let u = |m: i64, e: i64| Ball::from_i64(m).mul_2exp(e);
    let a = (CBall::new(u(6513172494113099, -113), u(-7698607032296792, -40)), 26, 48);
    let b = (CBall::new(u(8849678068917317, -23), u(-8849678068917317, -23)), 61, 20);
    for (z, more, most) in [a, b] {
        let good = |v: &CBall| v.re.rel_accuracy_bits().max(v.im.rel_accuracy_bits());
        let t = ball::w(&z, 400).unwrap();
        let (v, m) = (ball::w(&z, 53).unwrap(), ball::w(&z, 53 + more).unwrap());
        for v in [&v, &m] {
            assert!(v.re.contains(&t.re) && v.im.contains(&t.im));
        }
        assert!(good(&v) < most && good(&m) >= 53, "{} {}", good(&v), good(&m));
    }
    let long = CBall::new(u(1, 1048577).add(&u(1, 0), 3_000_000), u(1, 0));
    let v = ball::w(&long, 60).unwrap();
    assert!(v.upper_abs().le_pow2(1) && v.im.contains(&u(1, -1048579).add_error(Mag::pow2(-1048580))));
}
