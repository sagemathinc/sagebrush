//! Time limits where one argument is far above the others or one part of the result is far below the other (SPEC.md,
//! "Cost"). The limits are some ten times what the calls take in a release build.
use carlson_check::{verify, Claim, Fun};
use sagebrush_ball::{Ball, CBall};
use sf_carlson::*;
use std::time::{Duration, Instant};

fn b(x: f64) -> Ball {
    Ball::from_f64_exact(x).unwrap()
}
fn r(x: f64) -> CBall {
    CBall::real(b(x))
}
/// 2^k
fn e2(k: i64) -> Ball {
    Ball::one().mul_2exp(k)
}
fn within<T>(secs: u64, what: &str, f: impl FnOnce() -> T) -> T {
    let t = Instant::now();
    let v = f();
    assert!(t.elapsed() < Duration::from_secs(secs), "{what}: {:?}", t.elapsed());
    v
}
fn good(z: &CBall, bits: i64) {
    assert!(z.re.rel_accuracy_bits() >= bits && z.im.rel_accuracy_bits() >= bits, "{} {}", z.re, z.im);
}

#[test]
fn doubles_with_far_p() {
    let (big, tiny) = (1.7e308, 5e-324);
    let c = |x: f64, y: f64| C64::new(x, y);
    for (x, p) in [
        ([tiny, 1e-323, 1.5e-323], c(big, tiny)),
        ([1.0, 2.0, 3.0], c(big, tiny)),
        ([1.0, 2.0, 3.0], c(-big, tiny)),
        ([1.0, 2.0, 3.0], c(1e300, 1.0)),
        ([1.0, 2.0, 3.0], c(1.0, 1e300)),
    ] {
        let v = within(1, "double", || rj_c(x[0].into(), x[1].into(), x[2].into(), p).unwrap());
        // the imaginary part: -Im p times 3/2 int dt/(s |t+p|^2), so of the sign of -Im p
        assert!(v.value.im.is_sign_negative() && v.err_im <= 5e-324f64.max(1.2e-16 * v.value.im.abs()), "{x:?} {p:?} {v:?}");
        let a: Vec<_> = x.iter().map(|x| (*x, 0.0)).chain([(p.re, p.im)]).collect();
        let claim = Claim::complex((v.value.re, v.value.im), (v.err_re, v.err_im)).unwrap();
        if p.im > 1e-10 && p.re < 1e301 {
            assert_eq!(verify(Fun::Rj, &a, &claim), Ok(()), "{x:?} {p:?} {v:?}");
        }
    }
}

#[test]
fn balls_with_far_p() {
    let j = |p: CBall, prec: u64| ball::rj_c(&r(1.0), &r(2.0), &r(3.0), &p, prec).unwrap();
    for (k, prec, secs) in [(10_000, 53, 1), (1 << 29, 2, 1), (1 << 29, 1000, 2), (1000, 10_000, 20), (1 << 29, 10_000, 20)] {
        good(&within(secs, &format!("2^{k} + i, {prec}"), || j(CBall::new(e2(k), Ball::one()), prec)), prec as i64);
        // the other axis: the real part is the small one
        good(&within(secs, &format!("1 + 2^{k} i, {prec}"), || j(CBall::new(Ball::one(), e2(k)), prec)), prec as i64);
    }
    for k in [16, 1000, 100_000, 1 << 29] {
        let v = within(15, "real", || ball::rj(&b(1.0), &b(2.0), &b(3.0), &e2(k), 10_000).unwrap());
        assert!(v.rel_accuracy_bits() >= 10_000);
    }
}

/// Parts that no allowed precision resolves: an enclosure of the size of the part, soon.
#[test]
fn unresolvable_parts() {
    let e = e2(-(1 << 29));
    let (x, y) = (CBall::new(b(1.0), b(1.0)), CBall::new(b(1.0), b(-1.0)));
    let z = CBall::new(b(2.0), e.clone());
    let size = |w: &CBall| w.im.upper_abs().top();
    for (prec, secs) in [(53, 1), (1000, 2), (10_000, 20)] {
        for (name, w) in [
            ("rf", within(secs, "rf", || ball::rf_c(&x, &y, &z, prec).unwrap())),
            ("rd", within(secs, "rd", || ball::rd_c(&x, &y, &z, prec).unwrap())),
            ("rg", within(secs, "rg", || ball::rg_c(&x, &y, &z, prec).unwrap())),
            ("rj", within(secs, "rj", || ball::rj_c(&x, &y, &z, &r(5.0), prec).unwrap())),
        ] {
            assert!(w.re.rel_accuracy_bits() >= prec as i64 && size(&w) < 8 - (1 << 29), "{name} {prec} {} {}", w.re, w.im);
        }
    }
    // an exactly conjugate pair next to the cut: a + b = 2 Re a stays real, however small
    let (x, y) = (CBall::new(b(-1.0), e.clone()), CBall::new(b(-1.0), e.neg()));
    for (name, w) in [("rf", ball::rf_c(&x, &y, &r(1.0), 53)), ("rd", ball::rd_c(&x, &y, &r(1.0), 53)), ("rj", ball::rj_c(&x, &y, &r(1.0), &r(3.0), 53))] {
        let w = w.unwrap();
        assert!(w.re.rel_accuracy_bits() >= 53 && w.im.is_exact(), "{name} {}", w.re);
    }
    // resolved: small, but without cancellation
    let near = |x: f64| CBall::new(b(x), e.clone());
    for s in [1.0, -1.0] {
        for (name, w) in [
            ("rf", within(1, "rf", || ball::rf_c(&near(s), &near(2.0 * s), &near(3.0 * s), 53).unwrap())),
            ("rc", within(1, "rc", || ball::rc_c(&near(s), &near(2.0 * s), 53).unwrap())),
            ("rd", within(1, "rd", || ball::rd_c(&near(s), &near(2.0 * s), &near(3.0 * s), 53).unwrap())),
            ("rg", within(1, "rg", || ball::rg_c(&near(s), &near(2.0 * s), &near(3.0 * s), 53).unwrap())),
        ] {
            assert!(w.re.rel_accuracy_bits().min(w.im.rel_accuracy_bits()) >= 53, "{name} {s} {} {}", w.re, w.im);
        }
    }
}

/// RC, RD, RF with arguments far apart, Pi with enormous n and m.
#[test]
fn far_apart() {
    let (one, k) = (Ball::one(), 1 << 29);
    for (x, y) in [(-k, k), (k, -k)] {
        let (x, y) = (e2(x), e2(y));
        for f in [
            within(10, "rc", || ball::rc(&x, &y, 10_000)),
            within(10, "rf", || ball::rf(&x, &y, &one, 10_000)),
            within(10, "rd", || ball::rd(&x, &one, &y, 10_000)),
            within(10, "rg", || ball::rg(&x, &one, &y, 10_000)),
            within(20, "rj", || ball::rj(&x, &one, &y, &e2(3), 10_000)),
            within(20, "rj", || ball::rj(&x, &one, &b(3.0), &y, 10_000)),
            within(20, "rj pv", || ball::rj(&x, &one, &b(3.0), &y.neg(), 10_000)),
        ] {
            assert!(f.unwrap().rel_accuracy_bits() >= 10_000);
        }
    }
    for s in [1, -1] {
        for m in [0.5, -1e300] {
            for prec in [53, 10_000] {
                let n = e2(k).mul_i64(s, 60);
                let v = within(20, "pi", || ball::ellip_pi(&n, &b(1.0), &b(m), prec).unwrap());
                assert!(v.rel_accuracy_bits() >= prec as i64);
            }
        }
    }
}

/// Hopelessly wide balls beside the cut, and Pi next to phi = pi/2, m = 1 with tiny radii: slow in round 2.
#[test]
fn wide_balls_and_quarter_periods() {
    let w = |s: f64, k: i64, r: i64| {
        let x = b(s).mul_2exp(k);
        x.add_error(x.upper_abs().mul_2exp(r))
    };
    for r in [-1, -10, -40, -900] {
        for up in [1.0, -1.0] {
            let z = [CBall::new(w(-1.0, 16834, r), w(-1.0, 8577, r)), CBall::new(w(-1.0, 12142, r), w(-1.0, -10101, r)), CBall::new(w(-1.0, 9717, r), w(up, 6222, r))];
            for f in [ball::rf_c, ball::rd_c, ball::rg_c] {
                let _ = within(4, "wide", || f(&z[0], &z[1], &z[2], 1000));
            }
        }
    }
    let (m, e) = sagebrush_ball::pi(4200).mul_2exp(-1).mid();
    let near_1 = b(1.0).sub(&e2(-4000), 9000);
    let v = within(12, "pi", || ball::ellip_pi(&w(0.3, 0, -7000), &Ball::exact(m, e).add_error(e2(-7000).upper_abs()), &near_1.add_error(e2(-7000).upper_abs()), 4000).unwrap());
    assert!(v.rel_accuracy_bits() >= 2900, "{v}");
}
