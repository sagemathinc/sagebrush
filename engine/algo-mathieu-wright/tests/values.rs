//! The doubles against check/ and against the pack's own balls, special cases, errors.
//! Four tests come in two sizes: a small one that always runs, and the full one, which is ignored as it takes a minute or
//! more: `cargo test --test values -- --ignored`.
use wright::*;
use wright_check::{check_log_phi, check_omega, check_phi, Verdict};

const EPS: f64 = f64::EPSILON;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15); // SplitMix64
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        ((z ^ (z >> 31)) >> 11) as f64 / (1u64 << 53) as f64
    }
    fn uni(&mut self, a: f64, b: f64) -> f64 {
        a + (b - a) * self.next()
    }
    fn log(&mut self, a: f64, b: f64) -> f64 {
        self.uni(a.ln(), b.ln()).exp()
    }
    fn sign(&mut self) -> f64 {
        if self.next() < 0.5 { -1.0 } else { 1.0 }
    }
}

fn phi(a: f64, b: f64, x: f64) -> f64 {
    wright_bessel(a, b, x, &mut || false).unwrap()
}

fn log_phi(a: f64, b: f64, x: f64) -> f64 {
    log_wright_bessel(a, b, x, &mut || false).unwrap()
}

fn omega_against_the_check(n: usize) {
    let mut r = Rng(11);
    let pi = std::f64::consts::PI;
    for i in 0..n {
        let (x, y) = match i % 5 {
            0 => (r.uni(-5.0, 5.0), r.uni(-7.0, 7.0)),
            1 => (r.uni(-690.0, 900.0), r.uni(-1000.0, 1000.0)),
            2 => {
                let (d, t) = (r.log(1e-16, 2.0), r.uni(0.0, 6.3));
                (-1.0 + d * t.cos(), r.sign() * (pi + d * t.sin()))
            }
            3 => (-r.log(1.0, 690.0), r.sign() * (pi + r.sign() * r.log(1e-16, 0.1))),
            _ => (r.sign() * r.log(1e-300, 600.0), r.sign() * r.log(1e-300, 1e300)),
        };
        let w = wright_omega(x, y).unwrap();
        assert_eq!(check_omega(x, y, w, 0.75 * EPS), Verdict::Right, "{x:e} {y:e} {w:?}");
    }
}

#[test]
fn omega_against_the_check_small() {
    omega_against_the_check(150);
}

#[test]
#[ignore = "full size"]
fn omega_against_the_check_full() {
    omega_against_the_check(1500);
}

#[test]
fn omega_special_values() {
    assert_eq!(wright_omega(1.0, 0.0), Ok((1.0, 0.0)));
    // beside the branch point: |1 + omega| is about sqrt(2 |z + 1 - i pi|)
    let (u, v) = wright_omega(-1.0, std::f64::consts::PI).unwrap();
    assert!((u + 1.0).hypot(v) < 2e-8 && v > 0.0, "{u} {v}");
    // the jump across the cut, between two neighbouring doubles
    let up = f64::from_bits(std::f64::consts::PI.to_bits() + 1);
    assert!((wright_omega(-2.0, std::f64::consts::PI).unwrap().0 + 0.15859433956303937).abs() < 1e-15);
    assert!((wright_omega(-2.0, up).unwrap().0 + 3.1461932206205825).abs() < 1e-14);
    // conjugates, bit for bit, and the sign of a zero
    let mut r = Rng(5);
    for _ in 0..500 {
        let (x, y) = (r.uni(-30.0, 30.0), r.uni(0.0, 30.0));
        let (u, v) = wright_omega(x, y).unwrap();
        assert_eq!(wright_omega(x, -y), Ok((u, -v)));
    }
    assert!(wright_omega(2.0, -0.0).unwrap().1.is_sign_negative());
    // far ends
    assert_eq!(wright_omega(-1e300, 0.0), Ok((0.0, 0.0)));
    assert_eq!(wright_omega(-1e300, 1.0), Ok((0.0, 0.0)));
    assert_eq!(wright_omega(-1e300, 4.0).unwrap().0, -1e300);
    assert_eq!(wright_omega(f64::MAX, f64::MAX), Ok((f64::MAX, f64::MAX)));
    assert_eq!(wright_omega(-f64::MAX, -f64::MAX), Ok((-f64::MAX, -f64::MAX)));
    assert_eq!(wright_omega(f64::NAN, 0.0), Err(Error::NotFinite));
    assert_eq!(wright_omega(0.0, f64::INFINITY), Err(Error::NotFinite));
}

/// Values below 2^-1022: e^z to within one unit of 2^-1074.
#[test]
fn omega_subnormal() {
    for x in [-708.5, -720.25, -740.0, -745.0, -745.2, -746.0, -800.0] {
        let t = wright_omega_ball(x, 0.0, 60, &mut || false).unwrap().re.to_f64_approx();
        let w = wright_omega(x, 0.0).unwrap().0;
        assert!((w.to_bits() as i64 - t.to_bits() as i64).abs() <= 1, "{x} {w:e} {t:e}");
    }
}

/// Every parts-th of n points, so that the parts can run side by side.
fn phi_against_the_check(n: usize, part: usize, parts: usize) {
    let mut r = Rng(12);
    let (mut right, mut undecided) = (0, 0);
    for i in 0..n {
        let (a, b, x) = match i % 7 {
            0 => (r.uni(0.0, 5.0), r.uni(0.0, 5.0), r.uni(0.0, 100.0)),
            1 => (r.uni(0.0, 1.0), r.uni(0.0, 1.0), r.log(1e-6, 300.0)),
            2 => (r.uni(4.0, 6.0), r.uni(0.0, 3.0), r.log(1e-3, 1e4)),
            3 => (r.uni(5.0, 60.0), r.uni(0.0, 100.0), r.log(1e-3, 1e60)),
            4 => (r.log(1e-300, 1.0), r.log(1e-300, 1.0), r.log(1e-300, 100.0)),
            5 => (r.uni(0.0, 0.2), 1.0, r.log(1e-20, 1.0)),
            _ => (r.uni(0.0, 1.0), 1.0 + r.uni(-1.0, 1.0) * 1e-6, r.log(1e-12, 1e-3)),
        };
        if i % parts != part {
            continue;
        }
        for log in [false, true] {
            let v = if log { log_phi(a, b, x) } else { phi(a, b, x) };
            if !log && v < 1e-290 {
                continue;
            }
            let c = if log { check_log_phi(a, b, x, v, 4.0 * EPS) } else { check_phi(a, b, x, v, 4.0 * EPS) };
            match c {
                Verdict::Right => right += 1,
                Verdict::Undecided => undecided += 1,
                Verdict::Wrong => panic!("{a:e} {b:e} {x:e} log {log}: {v:e}"),
            }
        }
    }
    println!("{right} right, {undecided} undecided");
    assert!(right * parts > n + n / 2 && undecided * 12 < right, "{right} {undecided}");
}

#[test]
fn phi_against_the_check_small() {
    phi_against_the_check(42, 0, 1);
}

#[test]
#[ignore = "full size"]
fn phi_against_the_check_full_0() {
    phi_against_the_check(700, 0, 4);
}

#[test]
#[ignore = "full size"]
fn phi_against_the_check_full_1() {
    phi_against_the_check(700, 1, 4);
}

#[test]
#[ignore = "full size"]
fn phi_against_the_check_full_2() {
    phi_against_the_check(700, 2, 4);
}

#[test]
#[ignore = "full size"]
fn phi_against_the_check_full_3() {
    phi_against_the_check(700, 3, 4);
}

#[test]
fn phi_special_values() {
    assert_eq!(phi(0.0, 0.0, 1.0), 0.0);
    assert_eq!(phi(3.0, 0.0, 0.0), 0.0);
    assert_eq!(phi(-0.0, 1.0, -0.0), 1.0);
    assert_eq!(phi(2.0, 1.0, 0.0), 1.0);
    assert_eq!(phi(0.0, 1.0, 710.0), f64::INFINITY);
    assert_eq!(phi(1.0, 1e300, 1e10), 0.0);
    assert_eq!(phi(1e-300, 1.0, 1e300), f64::INFINITY);
    assert_eq!(log_phi(1.0, 0.0, 0.0), f64::NEG_INFINITY);
    assert_eq!(log_phi(1.0, 1.0, 0.0), 0.0);
    assert_eq!(log_phi(1.0, 2.0, 0.0), 0.0);
    assert_eq!(log_phi(0.0, 1.0, 0.0), 0.0);
    assert_eq!(log_phi(0.0, 1.0, 1e300), 1e300);
    assert_eq!(log_phi(1.0, 1.0, 1e-200), 1e-200);
    // the smallest arguments: Phi(a, b; x) is about b + a x
    let t = f64::from_bits(1);
    assert_eq!(phi(t, t, 0.0), t);
    assert!((phi(1.0, 0.0, 1e-300) - 1e-300).abs() <= 1e-315);
    let never = &mut || false;
    assert_eq!(wright_bessel(-1.0, 1.0, 1.0, never), Err(Error::Negative));
    assert_eq!(wright_bessel(1.0, f64::NAN, 1.0, never), Err(Error::NotFinite));
    assert_eq!(log_wright_bessel(1.0, 1.0, f64::INFINITY, never), Err(Error::NotFinite));
}

/// b next to 1 and 2, where log Gamma(b) is tiny: no loss in the logarithm.
#[test]
fn log_phi_next_to_zero() {
    for (b, d) in [(1.0f64, 1), (1.0, -1), (2.0, 1), (2.0, -1), (1.0, 1000), (2.0, -1000)] {
        let b = f64::from_bits((b.to_bits() as i64 + d) as u64);
        for a in [0.0, 1e-8, 0.5, 2.0, 20.0, 1e10, 1.9e10, 3e10, 5e10, 1e11, 1e300] {
            for x in [0.0, 1e-300, 1e-20, 1e-16, 1e-5, 0.3] {
                let v = log_phi(a, b, x);
                let t = log_wright_bessel_ball(a, b, x, 60, &mut || false).unwrap().to_f64_approx();
                assert!((v / t - 1.0).abs() < 2.0 * EPS, "{a:e} {b:e} {x:e}: {v:e} {t:e}");
            }
        }
    }
    for x in [1e-300f64, 1e-200, 1e-90, 1e-20, 1e-5] {
        assert_eq!(check_log_phi(1.0, 2.0, x.max(1e-25), log_phi(1.0, 2.0, x.max(1e-25)), EPS), Verdict::Right);
        assert!((log_phi(1.0, 2.0, x) / (0.5 * x) - 1.0).abs() < 0.1 * x + 2.0 * EPS);
    }
}

/// Phi(1, b; x) = x^((1 - b)/2) I_(b-1)(2 sqrt x) for b = 3/2: sinh(2 sqrt x)/sqrt(pi x).
#[test]
fn phi_at_a_1_is_a_bessel_function() {
    let mut r = Rng(8);
    for _ in 0..2000 {
        let y = r.log(1e-2, 340.0);
        let x = y * y;
        let y = x.sqrt();
        let t = (2.0 * y).sinh() / (std::f64::consts::PI * x).sqrt();
        // (sinh of a rounded argument is off by up to 2 y eps)
        assert!((phi(1.0, 1.5, x) / t - 1.0).abs() < (5.0 + 2.0 * y) * EPS, "{x}");
        assert!((log_phi(1.0, 1.5, x) - t.ln()).abs() < (6.0 + 4.0 * y) * EPS, "{x}");
    }
    // far out, log Phi = 2 sqrt x - log(4 pi x)/2 up to e^(-4 sqrt x)
    for x in [1e10, 1e20f64, 1e60, 1e200, 1e300] {
        let t = 2.0 * x.sqrt() - 0.5 * (4.0 * std::f64::consts::PI * x).ln();
        assert!((log_phi(1.0, 1.5, x) / t - 1.0).abs() < 4.0 * EPS, "{x}");
    }
}

/// b Phi(a, b + 1; x) + a x Phi(a, a + b + 1; x) = Phi(a, b; x), across all the methods.
#[test]
fn recurrence_in_b() {
    let mut r = Rng(9);
    for _ in 0..2000 {
        // eighths, so that the sums a + b + 1 are exact
        let (a, b) = ((r.uni(0.0, 9.0) * 8.0).floor() / 8.0, (r.uni(0.0, 20.0) * 8.0).floor() / 8.0);
        let x = r.log(1e-6, 1e4);
        let v = phi(a, b, x);
        if v == 0.0 || v == f64::INFINITY {
            continue;
        }
        let w = b * phi(a, b + 1.0, x) + a * x * phi(a, a + b + 1.0, x);
        assert!((w / v - 1.0).abs() < 10.0 * EPS, "{a} {b} {x}: {v:e} {w:e}");
    }
}

/// The same with b to 2^45, where parts of 10^15 cancel to a moderate Phi (a + b + 1 is exact).
#[test]
fn recurrence_for_large_b() {
    let mut n = 0;
    for a in [0.125f64, 0.5, 1.0, 2.0, 4.0] {
        for j in 10..=45 {
            let b = 2f64.powi(j);
            // P with s + P = b log s, s = b + a P
            let (mut l, mut h) = (0.0f64, 1e18f64);
            for _ in 0..100 {
                let p = 0.5 * (l + h);
                let s = b + a * p;
                if s + p > b * s.ln() { h = p } else { l = p }
            }
            let x = (h.ln() + a * (b + a * h).ln()).exp();
            let v = phi(a, b, x);
            if v < 1e-290 || v > 1e290 {
                continue;
            }
            let w = b * phi(a, b + 1.0, x) + a * x * phi(a, a + b + 1.0, x);
            assert!((w / v - 1.0).abs() < 8.0 * EPS, "{a} 2^{j} {x}: {v:e} {w:e}");
            n += 1;
        }
    }
    assert!(n > 150, "{n}");
}

/// Where log Phi crosses 0 while its parts are large: right, and no error until |log Phi| is below 10^-9.
#[test]
fn log_phi_through_zero_for_large_b() {
    for (a, b) in [(0.5, 1e5), (1.0, 1e3), (0.01, 1e6), (3.0, 1e7), (20.0, 1e4), (0.2, 1e9)] {
        let (mut l, mut h) = (1.0f64, 700f64); // log x
        let mut least = f64::INFINITY;
        for _ in 0..60 {
            let m = 0.5 * (l + h);
            let x = m.exp();
            let Ok(v) = log_wright_bessel(a, b, x, &mut || false) else {
                assert!(least < 1e-9, "{a} {b} {x}: {least:e}");
                break;
            };
            if v.abs() < 1.0 {
                // against Phi itself, which comes from other parts of the code
                assert!((v - phi(a, b, x).ln()).abs() < 4.0 * EPS * v.exp().max(1.0), "{a} {b} {x}: {v:e}");
                least = least.min(v.abs());
            }
            if v > 0.0 { h = m } else { l = m }
        }
        // (a step of x to the next double changes log Phi by about 1e-15 b)
        assert!(least < 1e-6 + 1e-13 * b, "{a} {b} {least:e}");
    }
}

fn balls(n: usize) {
    let never = &mut || false;
    // the balls at two precisions overlap, are as narrow as promised, and pass the check
    let mut r = Rng(4);
    for i in 0..n {
        let (a, b, x) = (r.uni(0.0, 6.0), if i % 4 == 0 { 0.0 } else { r.uni(0.0, 9.0) }, r.log(1e-9, 1e3));
        for f in [wright_bessel_ball, log_wright_bessel_ball] {
            let u = f(a, b, x, 60, never).unwrap();
            let v = f(a, b, x, 300, never).unwrap();
            assert!(u.overlaps(&v) && u.rel_accuracy_bits() >= 59 && v.rel_accuracy_bits() >= 299);
        }
        let u = wright_bessel_ball(a, b, x, 70, never).unwrap().to_f64_approx();
        assert_eq!(check_phi(a, b, x, u, EPS), Verdict::Right);
        let (x, y) = (r.uni(-20.0, 20.0), r.uni(-20.0, 20.0));
        let u = wright_omega_ball(x, y, 60, never).unwrap();
        let v = wright_omega_ball(x, y, 500, never).unwrap();
        assert!(u.overlaps(&v));
        assert_eq!(check_omega(x, y, (v.re.to_f64_approx(), v.im.to_f64_approx()), EPS), Verdict::Right);
    }
    assert!(wright_bessel_ball(0.0, 0.0, 1.0, 60, never).unwrap().is_exact());
    assert_eq!(log_wright_bessel_ball(1.0, 0.0, 0.0, 60, never).unwrap_err(), Error::Range);
    assert_eq!(wright_bessel_ball(1.0, 1.0, 1.0, MIN_PREC - 1, never).unwrap_err(), Error::Precision);
    assert_eq!(wright_omega_ball(1.0, 1.0, MAX_PREC_OMEGA + 1, never).unwrap_err(), Error::Precision);
    assert_eq!(wright_omega_ball(1e11, 1.0, 60, never).unwrap_err(), Error::Range);
    // P = 10^20 is beyond the index; P = 3 10^14 is only long, and ends when it is told to
    assert_eq!(wright_bessel_ball(1.0, 1.0, 1e40, 60, never).unwrap_err(), Error::Limit);
    let mut asked = 0;
    let e = log_wright_bessel_ball(1.0, 17991568461467.406, 9.000467654254903e28, 60, &mut || { asked += 1; asked == 500 }).unwrap_err();
    assert_eq!((e, asked), (Error::Cancelled, 500));
}

#[test]
fn balls_small() {
    balls(8);
}

#[test]
#[ignore = "full size"]
fn balls_full() {
    balls(60);
}

#[test]
fn cancelling() {
    for f in [wright_bessel_ball, log_wright_bessel_ball] {
        assert_eq!(f(1.0, 1.0, 1.0, 60, &mut || true).unwrap_err(), Error::Cancelled);
    }
    assert_eq!(wright_omega_ball(1.0, 1.0, 60, &mut || true).unwrap_err(), Error::Cancelled);
    // the longest sum in doubles: log Phi near 0 with P about 10^6; stopped at once when asked to
    let (a, b): (f64, f64) = (0.5, 1e5);
    let (mut l, mut h) = (0.0f64, 1e9);
    for _ in 0..60 {
        let p = 0.5 * (l + h);
        let s: f64 = b + a * p;
        if s + p - 0.5 * s.ln() > b * s.ln() { h = p } else { l = p }
    }
    let x = (h.ln() + a * (b + a * h).ln()).exp();
    let mut asked = 0;
    let v = log_wright_bessel(a, b, x, &mut || {
        asked += 1;
        false
    });
    assert!(v.is_ok());
    if asked > 1 {
        let mut n = 0;
        let e = log_wright_bessel(a, b, x, &mut || {
            n += 1;
            n > 1
        });
        assert_eq!(e, Err(Error::Cancelled));
        assert_eq!(n, 2);
    }
}

/// No panic, no NaN and no hang for any bits; errors only for bad arguments or `Limit`.
fn any_bits(n: usize) {
    let mut r = Rng(77);
    let mut limits = 0;
    for _ in 0..n {
        let mut any = || {
            let b = (r.next() * 2f64.powi(53)) as u64 ^ (((r.next() * 2f64.powi(53)) as u64) << 11);
            f64::from_bits(b)
        };
        let (x, y, z) = (any(), any(), any());
        match wright_omega(x, y) {
            Ok((u, v)) => assert!(u.is_finite() && v.is_finite()),
            Err(e) => assert!(e == Error::NotFinite, "{e:?} {x:e} {y:e}"),
        }
        for f in [wright_bessel, log_wright_bessel] {
            match f(x.abs(), y.abs(), z.abs(), &mut || false) {
                Ok(v) => assert!(!v.is_nan(), "{x:e} {y:e} {z:e}"),
                Err(Error::NotFinite) => {}
                Err(Error::Limit) => limits += 1,
                Err(e) => panic!("{e:?} at {x:e} {y:e} {z:e}"),
            }
        }
    }
    println!("Limit or Range returned: {limits} of {} calls", 2 * n);
    assert!(limits < 20, "{limits}");
}

#[test]
fn any_bits_small() {
    any_bits(1500);
}

#[test]
#[ignore = "full size"]
fn any_bits_full() {
    any_bits(20_000);
}

/// More bits than the first version allowed: up to the engine's end for Phi, and some for omega.
#[test]
fn many_bits() {
    let never = &mut || false;
    for f in [wright_bessel_ball, log_wright_bessel_ball] {
        let (u, v) = (f(0.5, 1.5, 3.0, MAX_PREC, never).unwrap(), f(0.5, 1.5, 3.0, 300, never).unwrap());
        assert!(u.overlaps(&v) && u.rel_accuracy_bits() >= MAX_PREC as i64 - 1);
    }
    let (u, v) = (wright_omega_ball(-2.0, 3.0, 9000, never).unwrap(), wright_omega_ball(-2.0, 3.0, 300, never).unwrap());
    assert!(u.overlaps(&v) && u.re.rel_accuracy_bits() >= 8999);
}
