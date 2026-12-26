//! Values against check/, which has its own method in ball arithmetic, and identities between
//! values. The points are pseudo-random with a fixed seed. The check is slow, so five tests take the first points only; the
//! tests `..._all` take all of them (cargo test --release -- --ignored, some minutes).
use zeta_check::*;
use zeta_polylog::*;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> f64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 11) as f64 / 9007199254740992.0
    }
    fn within(&mut self, a: f64, b: f64) -> f64 {
        a + (b - a) * self.next()
    }
    /// anywhere, an integer, just beside one, or half an odd number
    fn order(&mut self, a: f64, b: f64) -> f64 {
        let x = self.within(a, b);
        match (self.next() * 4.0) as u32 {
            0 => x,
            1 => x.round(),
            2 => x.round() + (self.next() - 0.5) * 1e-10,
            _ => x.floor() + 0.5,
        }
    }
}
fn c(re: f64, im: f64) -> C64 {
    C64 { re, im }
}
/// The check must refuse the value when it is off by 200 ulps.
const OFF: f64 = 1.0 + 200.0 * f64::EPSILON;

#[test]
fn riemann() {
    riemann_points(6);
}
#[test]
#[ignore = "slow"]
fn riemann_all() {
    riemann_points(150);
}
fn riemann_points(n: usize) {
    let mut r = Rng(0x9e3779b97f4a7c15);
    for i in 0..n {
        let s = match i % 3 {
            0 => r.within(-55.0, 78.0),
            1 => r.order(-55.0, 78.0),
            _ => 1.0 + (r.next() - 0.5) * 10f64.powf(-15.0 * r.next()),
        };
        if s == 1.0 || (s < 0.0 && (s * 0.5).fract() == 0.0) {
            continue;
        }
        assert_eq!(check_zetac(s, zetac(s)), Ok(()), "{s}");
        assert_eq!(check_zetac(s, zetac(s) * OFF), Err(Refusal::Wrong), "{s}");
        // (next to a trivial zero the check can't resolve the value)
        match check_zeta(s, zeta(s)) {
            Ok(()) => assert_eq!(check_zeta(s, zeta(s) * OFF), Err(Refusal::Wrong), "{s}"),
            e => assert!(e == Err(Refusal::Undecided) && s < 0.0 && (s * 0.5 - (s * 0.5).round()).abs() < 1e-9, "{s} {e:?}"),
        }
    }
}

#[test]
fn hurwitz() {
    hurwitz_points(3);
}
#[test]
#[ignore = "slow"]
fn hurwitz_all() {
    hurwitz_points(45);
}
fn hurwitz_points(n: usize) {
    let mut r = Rng(0xdeadbeefcafef00d);
    for i in 0..n {
        let s = match i % 3 {
            0 => r.order(1.0, 40.0),
            1 => r.within(0.05, 3.0),
            _ => r.within(10.0, 200.0),
        };
        let q = 10f64.powf(r.within(-3.0, 4.0));
        if s == 1.0 {
            continue;
        }
        let v = hurwitz_zeta(s, q);
        assert_eq!(check_hurwitz(s, q, v), Ok(()), "{s} {q}");
        if v.is_normal() {
            assert_eq!(check_hurwitz(s, q, v * OFF), Err(Refusal::Wrong), "{s} {q}");
        }
    }
    // s < 0: three values at a time, and the steps q -> q + 1
    for _ in 0..3000 {
        let s = r.order(-160.0, 1.0);
        let q = (r.within(0.0, 60.0) * 1024.0).ceil() / 1024.0;
        let (u, v, w) = (hurwitz_zeta(s, q), hurwitz_zeta(s, q + 0.5), hurwitz_zeta(s, 2.0 * q));
        if s != 1.0 && u.is_finite() && v.is_finite() && w.is_finite() {
            assert_eq!(check_relation(s, q, u, v, w), Ok(()), "{s} {q}");
            assert_eq!(check_relation(s, q, u, v, w * (1.0 + 1e-13) + 1e-3 * (u.abs() + v.abs()) * 2f64.powf(-s)), Err(Refusal::Wrong), "{s} {q}");
        }
    }
}

/// q < 0: against the terms themselves.
#[test]
fn negative_q() {
    let mut r = Rng(77);
    for _ in 0..5000 {
        let s = (r.within(-20.0, 20.0)).round();
        let q = -r.within(0.0, 30.0);
        if s == 1.0 || q == q.floor() {
            continue;
        }
        let n = (-q).ceil();
        let mut v = hurwitz_zeta(s, q + n);
        let mut m = v.abs();
        let mut k = 0.0;
        while k < n {
            let t = (q + k).powi(-s as i32);
            v += t;
            m += t.abs() * (1.0 + s.abs() / (q + k).abs());
            k += 1.0;
        }
        assert!((v - hurwitz_zeta(s, q)).abs() <= 1e-14 * (m + s.abs() * m), "{s} {q} {v}");
    }
}

#[test]
fn polylogarithm() {
    polylogarithm_points(40, 20);
}
#[test]
#[ignore = "slow"]
fn polylogarithm_all() {
    polylogarithm_points(400, 220);
}
fn polylogarithm_points(n: usize, least: usize) {
    let mut r = Rng(0x2545f4914f6cdd1d);
    let (mut done, mut skipped) = (0usize, 0usize);
    for i in 0..n {
        let s = r.order(-40.0, 60.0);
        let m = match i % 5 {
            0 => 10f64.powf(r.within(-6.0, 0.0)),
            1 => r.within(0.2, 4.5),
            2 => 1.0 + (r.next() - 0.5) * 1e-12,
            3 => 10f64.powf(r.within(0.5, 3.5)),
            _ => 10f64.powf(r.within(2.0, 12.0)),
        };
        let t = r.within(-3.2, 3.2);
        let z = if i % 11 == 0 { c(-m, 0.0) } else { c(m * t.cos(), m * t.sin()) };
        let v = polylog(s, z);
        match check_polylog(s, (z.re, z.im), (v.re, v.im)) {
            Ok(()) => {
                done += 1;
                let bad = if v.re.abs() > v.im.abs() { (v.re * OFF, v.im) } else { (v.re, v.im * OFF) };
                assert_eq!(check_polylog(s, (z.re, z.im), bad), Err(Refusal::Wrong), "{s} {z:?}");
            }
            // (close to the cut, where the check's series needs too many terms, or next to a zero)
            Err(Refusal::NotCovered) | Err(Refusal::Undecided) => skipped += 1,
            e => panic!("{s} {z:?} {v:?} {e:?}"),
        }
    }
    assert!(done > least, "{done} {skipped}");
}

#[test]
fn lerch() {
    lerch_points(15, 11);
}
#[test]
#[ignore = "slow"]
fn lerch_all() {
    lerch_points(150, 120);
}
fn lerch_points(n: usize, least: usize) {
    let mut r = Rng(0x1234567887654321);
    let mut done = 0usize;
    for i in 0..n {
        let s = r.order(0.0, 60.0);
        let a = if i % 3 == 0 { 1.0 } else { 10f64.powf(r.within(-3.0, 4.0)) };
        let m = if a == 1.0 { r.within(0.5, 4.0) } else { 0.499 * r.next() };
        let t = r.within(-3.2, 3.2);
        let z = if i % 3 == 1 { c(-1.0, 0.0) } else { c(m * t.cos(), m * t.sin()) };
        let v = lerch_phi(z, s, a).unwrap();
        match check_lerch((z.re, z.im), s, a, (v.re, v.im)) {
            Ok(()) => {
                done += 1;
                let bad = if v.re.abs() > v.im.abs() { (v.re * OFF, v.im) } else { (v.re, v.im * OFF) };
                assert!(!v.re.is_normal() || check_lerch((z.re, z.im), s, a, bad) == Err(Refusal::Wrong), "{s} {a} {z:?}");
            }
            Err(Refusal::NotCovered) | Err(Refusal::Undecided) => {}
            e => panic!("{s} {a} {z:?} {v:?} {e:?}"),
        }
    }
    assert!(done > least, "{done}");
}

/// s one ulp beside integers, where 1 - s needs more bits than a double has (a rounding of it cost 8 ulps).
#[test]
fn beside_integers() {
    beside_integers_points(6);
}
#[test]
#[ignore = "slow"]
fn beside_integers_all() {
    beside_integers_points(1);
}
/// Every `step`-th point.
fn beside_integers_points(step: usize) {
    let mut i = 0;
    for k in [-30, -23, -16, -15, -14, -8, -7, -3, -1, 1, 2, 3, 4, 8, 16, 31] {
        for (d, z) in [(4.9434e-11, (-1.6984957015557993, 0.0)), (-3.3e-13, (0.5, 1.25)), (1e-9, (-0.75, -0.5)), (0.0, (2.0, 3.0)), (-2e-16, (-5.0, 1.0))] {
            i += 1;
            if i % step != 0 {
                continue;
            }
            let s = k as f64 * (1.0 + d) - d;
            let v = polylog(s, c(z.0, z.1));
            match check_polylog(s, z, (v.re, v.im)) {
                Ok(()) => {}
                e => assert!(e == Err(Refusal::NotCovered) || e == Err(Refusal::Undecided), "{s} {z:?} {v:?} {e:?}"),
            }
        }
    }
}

/// Li_s(z) + Li_s(-z) = 2^(1-s) Li_s(z^2), also close to the cut; the conjugate; continuity across |z| = 1.
#[test]
fn identities() {
    let mut r = Rng(4242);
    for _ in 0..4000 {
        let s = r.order(-15.0, 30.0);
        let t = if r.next() < 0.5 { r.within(0.0, 3.14) } else { 10f64.powf(r.within(-9.0, 0.0)) };
        let m = 10f64.powf(r.within(-2.0, 2.0));
        // (short numbers: the products are exact, and only their difference is rounded)
        let cut = |x: f64| (x as f32) as f64;
        let z = c(cut(m * t.cos()), cut(m * t.sin()));
        if z.im == 0.0 {
            continue;
        }
        let q = c(z.re * z.re - z.im * z.im, 2.0 * z.re * z.im);
        let (a, b, d) = (polylog(s, z), polylog(s, c(-z.re, -z.im)), polylog(s, q));
        let f = 2f64.powf(1.0 - s);
        let size = a.re.hypot(a.im) + b.re.hypot(b.im) + f * d.re.hypot(d.im);
        // (the rounding of z^2 moves Li_s(z^2) by about z^2 Li_s'(z^2))
        let e = polylog(s - 1.0, q);
        let tol = 1e-15 * (8.0 * size + 2.0 * f * e.re.hypot(e.im) * (z.re * z.re + z.im * z.im) / q.re.hypot(q.im));
        assert!((a.re + b.re - f * d.re).abs() <= tol && (a.im + b.im - f * d.im).abs() <= tol, "{s} {z:?} {a:?} {b:?} {d:?}");
        let g = polylog(s, c(z.re, -z.im));
        assert!(g.re.to_bits() == a.re.to_bits() && g.im == -a.im);
    }
}
