//! Interval operations against exact ranges (tests/fixtures.rs, from mpmath)
//! and the kernels against the engine's ball arithmetic.
mod fixtures;
use fixtures::*;
use nu_opt_global_direct::*;
use sagebrush_ball::{cmp_dyadic, Ball};
use std::cmp::Ordering;

#[test]
fn exact_ranges_are_contained_tightly() {
    assert_eq!(IV.len(), 288);
    for &(op, a, b, n, p, want) in IV {
        let got = match op {
            "add" => Some(a.add(b)),
            "sub" => Some(a.sub(b)),
            "mul" => Some(a.mul(b)),
            "div" => a.div(b),
            "powi" => a.powi(n),
            "powf" => a.powf(p),
            "sqrt" => a.sqrt(),
            "exp" => Some(a.exp()),
            "log" => a.log(),
            "sin" => Some(a.sin()),
            "cos" => Some(a.cos()),
            _ => Some(a.abs()),
        };
        let ctx = format!("{op} {a:?} {b:?} {n} {p}: {got:?} {want:?}");
        let (Some(g), Some(w)) = (got, want) else {
            assert!(got.is_none() && want.is_none(), "{ctx}");
            continue;
        };
        assert!(g.lo <= w.lo && w.hi <= g.hi, "{ctx}");
        let slack = |x: f64| if x.is_infinite() || x.abs() > 1.7e308 { f64::INFINITY } else { 1e-300 + 2e-27 + 1e-12 * x.abs() };
        assert!(w.lo - g.lo <= slack(w.lo) || w.lo == g.lo, "loose {ctx}");
        assert!(g.hi - w.hi <= slack(w.hi) || w.hi == g.hi, "loose {ctx}");
    }
}

/// lo <= v <= hi for the ball's exact ends.
fn holds(r: Iv, v: &Ball, ctx: &str) {
    let (lm, le) = v.lower();
    let (um, ue) = v.upper();
    let side = |x: f64, m, e| {
        let (a, ae) = Ball::from_f64_exact(x).unwrap().mid();
        cmp_dyadic(&a, ae, m, e)
    };
    if r.lo.is_finite() {
        assert_ne!(side(r.lo, &lm, le), Ordering::Greater, "{ctx} {r:?}");
    }
    if r.hi.is_finite() {
        assert_ne!(side(r.hi, &um, ue), Ordering::Less, "{ctx} {r:?}");
    }
}

#[test]
fn kernels_hold_their_proved_error() {
    let mut u = 0.5f64;
    let mut next = || {
        u = (u + 0.6180339887498949).fract();
        u
    };
    for k in 0..1500 {
        let t = next();
        let scale = [1.0, 700.0, 1e-3, 40.0][k % 4];
        let x = (2.0 * t - 1.0) * scale;
        let b = |x| Ball::from_f64_exact(x).unwrap();
        let e = Iv::point(x).exp();
        holds(e, &b(x).exp(110).unwrap(), &format!("exp {x}"));
        assert!(e.width() <= 2.7e-15 * e.hi);
        let y = if k % 2 == 0 { 0.25 + 4.0 * t } else { (1400.0 * t - 700.0).exp() };
        let l = Iv::point(y).log().unwrap();
        holds(l, &b(y).log(110).unwrap(), &format!("log {y}"));
        assert!(l.width() <= 2.7e-15 * l.mag() + 1e-300);
        // near multiples of pi/2, small, and large up to the switch at 2^20
        let z = match k % 3 {
            0 => (k / 3) as f64 * std::f64::consts::FRAC_PI_2,
            1 => x,
            _ => 1048576.0 * (2.0 * t - 1.0),
        };
        for (r, v, n) in [(Iv::point(z).sin(), b(z).sin(160), "sin"), (Iv::point(z).cos(), b(z).cos(160), "cos")] {
            holds(r, &v.unwrap(), &format!("{n} {z}"));
            assert!(r.width() <= 2.7e-15 * r.mag() + 2e-27, "{n} {z}");
        }
    }
    // beyond 2^20 by the ball arithmetic, beyond 2^45 only [-1, 1]
    for z in [1048577.0, 1e9 + 0.5, -3.3e13] {
        let (s, c) = (Iv::point(z).sin(), Iv::point(z).cos());
        holds(s, &Ball::from_f64_exact(z).unwrap().sin(160).unwrap(), "sin");
        holds(c, &Ball::from_f64_exact(z).unwrap().cos(160).unwrap(), "cos");
        assert!(s.width() < 3e-12 && c.width() < 3e-12);
        assert!(s.width() > 1.8e-12 && c.width() > 1.8e-12); // the margin of 2^-40 to each side
    }
    let one = Iv { lo: -1.0, hi: 1.0 };
    assert_eq!((Iv::point(1e300).sin(), Iv::point(4e13).cos()), (one, one));
}

#[test]
fn special_ends() {
    let i = |lo, hi| Iv { lo, hi };
    let inf = f64::INFINITY;
    assert_eq!(Iv::ZERO.exp(), Iv::ONE);
    assert_eq!(Iv::ONE.log(), Some(Iv::ZERO));
    assert_eq!(Iv::ZERO.sin(), Iv::ZERO);
    assert_eq!(Iv::ZERO.cos(), Iv::ONE);
    assert_eq!(i(-inf, -800.0).exp(), i(0.0, f64::from_bits(1)));
    assert_eq!(i(800.0, inf).exp(), i(f64::MAX, inf));
    let tiny = Iv::point(-745.0).exp(); // e^-745 = 4.99...e-324
    assert!(tiny.lo <= 4.9e-324 && tiny.hi >= 4.9e-324 && tiny.hi < 2e-323);
    assert_eq!(i(0.0, 1.0).log(), Some(i(-inf, 0.0)));
    assert_eq!(i(-1.0, 0.0).log(), None);
    assert_eq!(i(0.0, inf).log().unwrap().hi, inf);
    // subnormal: log 2^-1074 = -744.4400719213812
    let l = Iv::point(f64::from_bits(1)).log().unwrap();
    assert!(l.contains(-744.4400719213812) && l.width() < 1e-11);
    assert_eq!(i(-1.0, 2.0).div(i(-1.0, 1.0)), Some(Iv::ALL));
    assert_eq!(i(1.0, 2.0).div(Iv::ZERO), None);
    assert_eq!(i(1.0, 2.0).div(i(0.0, 1.0)).unwrap().hi, inf);
    assert_eq!(i(-inf, inf).mul(Iv::ZERO), Iv::ZERO);
    assert_eq!(Iv::point(1e300).mul(Iv::point(1e300)), i(f64::MAX, inf));
    assert_eq!(i(0.0, 4.0).powf(0.5), i(0.0, 4.0).sqrt());
    assert_eq!(i(0.0, 0.0).powf(2.5), Some(Iv::ZERO));
    assert_eq!(i(0.0, 0.0).powf(-2.5), None);
    assert_eq!(i(-2.0, -1.0).powf(2.0), None);
    assert_eq!(i(1.0, 2.0).powf(f64::NAN), None);
    assert_eq!(Iv::ALL.powi(0), Some(Iv::ONE));
    assert_eq!(i(0.0, 0.0).powi(-1), None);
    assert_eq!(i(-3.0, 1.0).abs(), i(0.0, 3.0));
    assert_eq!(i(-3.0, 1.0).neg(), i(-1.0, 3.0));
    assert_eq!((i(-3.0, 1.0).mag(), i(-3.0, 1.0).mid(), i(-3.0, 1.0).width()), (3.0, -1.0, 4.0));
    assert!(i(-3.0, 1.0).contains(1.0) && !i(-3.0, 1.0).contains(1.1));
    assert_eq!(Iv::new(2.0, 1.0), Iv::ALL);
    assert_eq!(Iv::point(f64::NAN), Iv::ALL);
    assert_eq!(Iv::pi(), i(3.141592653589793, 3.1415926535897936));
    assert_eq!(Iv::decimal("12"), Some(Iv::point(12.0)));
    assert_eq!(Iv::decimal("0.1"), Some(i(0.09999999999999999, 0.10000000000000002)));
    assert_eq!(Iv::decimal("-2.5e1"), Some(i((-25.0f64).next_down(), (-25.0f64).next_up())));
    // 2^53 + 1 is no double: its neighbours 2^53 and 2^53 + 2 must both be inside
    let d = Iv::decimal("9007199254740993").unwrap();
    assert!(d.lo <= 9007199254740992.0 && d.hi >= 9007199254740994.0 && Iv::decimal("9007199254740991") == Some(Iv::point(9007199254740991.0)));
    for bad in ["", "x", "nan", "inf", "1e999", "1 2"] {
        assert_eq!(Iv::decimal(bad), None);
    }
    // malformed intervals do not panic
    for b in [i(1.0, 0.0), i(f64::NAN, 1.0), i(inf, inf)] {
        let _ = (b.mid(), b.width(), b.sin(), b.cos(), b.exp(), b.log(), b.sqrt(), b.powi(-3), b.powi(i32::MIN), b.powf(0.3), b.div(b), b.mul(b), b.abs());
    }
}

/// Extremes near the ends of an interval at large arguments, where a quotient
/// by pi/2 is known to a few hundredths only: k pi/2 with k = 1 (mod 4).
#[test]
fn extremes_near_the_ends() {
    let m = 20000000000001.0 * std::f64::consts::FRAC_PI_2;
    let i = |a: f64, b: f64| Iv { lo: m + a, hi: m + b };
    assert_eq!((i(-1.0, 0.05).sin().hi, i(-0.05, 1.0).sin().hi), (1.0, 1.0));
    let n = m + std::f64::consts::PI;
    let j = |a: f64, b: f64| Iv { lo: n + a, hi: n + b };
    assert_eq!((j(-1.0, 0.05).sin().lo, j(-0.05, 1.0).sin().lo), (-1.0, -1.0));
}

/// The absolute part 2^-90 of the allowed error shows at the double next to pi,
/// where sin is 1.2246467991473531772e-16 (mpmath, 50 digits).
#[test]
fn absolute_error_near_a_zero() {
    let s = Iv::point(std::f64::consts::PI).sin();
    assert!(s.contains(1.2246467991473532e-16) && s.width() >= 2.0 * 2f64.powi(-90) && s.width() < 2.1 * 2f64.powi(-90), "{s:?}");
}

/// Own value: every bit of 8000 enclosures, folded.  The kernels use only
/// + - * / and rounding, so the bits are the same on every machine; a changed
/// coefficient below the last place shows only here.  The enclosures
/// themselves are checked above and in check/check.py.
#[test]
fn kernels_bit_by_bit() {
    let mut u = 0.5f64;
    let mut fold = [0xcbf29ce484222325u64; 4];
    for k in 0..2000 {
        u = (u + 0.6180339887498949).fract();
        let x = (2.0 * u - 1.0) * [1.0, 700.0, 30.0, 1e6][k % 4];
        let e = if x.abs() < 740.0 { x } else { x * 1e-4 };
        let r = [Iv::point(e).exp(), Iv::point(u * 4.0 + 1e-3).log().unwrap(), Iv::point(x).sin(), Iv::point(x).cos()];
        for (h, v) in fold.iter_mut().zip(r) {
            for b in [v.lo.to_bits(), v.hi.to_bits()] {
                *h = (*h ^ b).wrapping_mul(0x100000001b3).rotate_left(23);
            }
        }
    }
    assert_eq!(fold, [15368002276840135126, 10084312194953234415, 1842763321338505135, 814382242865356079]);
}
