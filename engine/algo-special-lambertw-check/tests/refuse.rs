//! The check alone, on values from its own Newton iteration: it accepts what is right and refuses what is broken.
use lambertw_check::interval::{Dy, Iv};
use lambertw_check::{check, root, Box2, Verdict};
use sagebrush_bigint::BigInt;

type P = (Dy, Dy);

fn at(x: f64, y: f64) -> P {
    (Dy::from_f64(x), Dy::from_f64(y))
}

/// A hint for W_j(z) from two terms of the asymptotic series, Newton's method in doubles behind it.
fn hint(j: i64, x: f64, y: f64) -> P {
    let ln = |(a, b): (f64, f64)| (a.hypot(b).ln(), b.atan2(a));
    let (l, a) = ln((x, y));
    let l = (l, a + std::f64::consts::TAU * j as f64);
    let (m, b) = ln(l);
    let mut w = (l.0 - m, l.1 - b);
    for _ in 0..50 {
        // w - (w + log w - l) w / (1 + w)
        let (m, b) = ln(w);
        let g = (w.0 + m - l.0, w.1 + b - l.1);
        let n = (1.0 + w.0).powi(2) + w.1 * w.1;
        let q = ((w.0 * (1.0 + w.0) + w.1 * w.1) / n, w.1 / n);
        w = (w.0 - g.0 * q.0 + g.1 * q.1, w.1 - g.0 * q.1 - g.1 * q.0);
    }
    at(w.0, w.1)
}

fn widened(b: &Box2, r: &Dy) -> Box2 {
    Box2 { re: b.re.widen(r, 400), im: b.im.widen(r, 400) }
}

const POINTS: [(f64, f64); 8] = [(3.0, 1.0), (-0.75, 0.5), (-2.0, -1.0), (1e10, 1e-3), (-1e5, 1e-9), (-1e5, -1e-9), (1e-9, 1e-12), (-5.0, 0.0)];

#[test]
fn the_branch_asked_for_and_no_other() {
    for (x, y) in POINTS {
        for j in [-1000i64, -3, -2, 2, 3, 4, 1000] {
            let h = hint(j, x, y);
            assert!(root(j, &at(x, y), &h, 200).is_ok(), "{j} {x} {y}");
            for k in [j - 1, j + 1, -j, 0, 1, -1] {
                assert_eq!(root(k, &at(x, y), &h, 200).err(), Some(Verdict::OtherBranch), "{k} for {j}, {x} {y}");
            }
        }
    }
}

#[test]
fn a_radius_that_is_too_small() {
    for (x, y) in POINTS {
        let v = root(2, &at(x, y), &hint(2, x, y), 300).unwrap().value().clone();
        let r = Dy::new(BigInt::from(1), -60);
        // the middle of the claim is r/2 away from the value
        let c = Box2 { re: v.re.add(&Iv::point(r.scale(-1)), 400), im: v.im.clone() };
        assert_eq!(check(2, &at(x, y), &widened(&c, &r), 300), Verdict::Contained);
        let tenth = Iv::point(r).div(&Iv::int(10), 400).unwrap().hi;
        assert_eq!(check(2, &at(x, y), &widened(&c, &tenth), 300), Verdict::Outside);
        // a claim of one point is never confirmed: the value is no dyadic number
        assert_ne!(check(2, &at(x, y), &Box2::point(&(v.re.mid(300), v.im.mid(300))), 300), Verdict::Contained);
    }
}

#[test]
fn known_digits() {
    // W_0(1) = 0.567143290409783872999968662210...
    let ten30 = Iv::point(Dy::new(BigInt::from(10u64).pow_u(30), 0));
    let digits = |s: &str| Iv::point(Dy::new(s.parse::<BigInt>().unwrap(), 0)).div(&ten30, 300).unwrap();
    let (a, b) = (digits("567143290409783872999968662210"), digits("567143290409783872999968662211"));
    let claim = |lo: &Iv, hi: &Iv| Box2 { re: Iv::new(lo.lo.clone(), hi.hi.clone()), im: Iv::int(0) };
    assert_eq!(check(0, &at(1.0, 0.0), &claim(&a, &b), 300), Verdict::Contained);
    let c = digits("567143290409783872999968662212");
    assert_eq!(check(0, &at(1.0, 0.0), &claim(&b, &c), 300), Verdict::Outside);
    // the two real values at -1/4, and 0
    for (k, h) in [(0, -0.357), (-1, -2.153)] {
        assert!(root(k, &at(-0.25, 0.0), &at(h, 0.0), 200).is_ok());
        assert_eq!(root(-1 - k, &at(-0.25, 0.0), &at(h, 0.0), 200).err(), Some(Verdict::OtherBranch));
    }
    assert!(root(0, &at(0.0, 0.0), &at(0.0, 0.0), 200).is_ok());
    assert!(root(1, &at(0.0, 0.0), &at(0.0, 0.0), 200).is_err());
    // thrown far out by a hint next to -1, where the slope is almost 0
    assert_eq!(root(0, &at(1.0, 0.0), &at(-1.0 + 1e-15, 0.0), 200).err(), Some(Verdict::Undecided));
    // no step from the hint -1, where the slope is 0
    assert!(root(0, &at(1.0, 0.0), &at(-1.0, 0.0), 200).is_err());
}

trait PowU {
    fn pow_u(&self, n: u32) -> BigInt;
}
impl PowU for BigInt {
    fn pow_u(&self, n: u32) -> BigInt {
        (0..n).fold(BigInt::from(1), |p, _| p * self.clone())
    }
}
