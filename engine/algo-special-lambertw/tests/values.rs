//! Fixed numbers for every public function: from mpmath at 120 digits, each confirmed by w e^w = z and by its branch
//! (tools/values.py writes the table), or published ones, as said at each. Nothing here uses `check/`.
mod common;
use common::table::{Dec, ENDS, POINTS, REAL};
use common::{never, questions, with_radius, z};
use lambertw::*;
use sagebrush_ball::{Ball, CBall, Mag};
use sagebrush_bigint::BigInt;

/// The numbers that round to the 60 digits.
fn dec(d: Dec) -> Ball {
    let m: BigInt = d.0.parse().unwrap();
    if d.1 == 0 {
        return Ball::exact(m, 0);
    }
    let ten = Ball::from_i64(10).pow_i64(d.1.abs(), 400).unwrap();
    let m = Ball::exact(m, 0).add_error(Mag::pow2(-1));
    if d.1 < 0 { m.div(&ten, 400).unwrap() } else { m.mul(&ten, 400) }
}

/// (A ball can be narrower than the 60 digits: W_0(z) = z - z^2 + ... for a tiny z.)
fn holds(w: &CBall, v: (Dec, Dec)) -> bool {
    w.re.overlaps(&dec(v.0)) && w.im.overlaps(&dec(v.1))
}

/// Both radii are at most 2^-prec |w| (with 2^-20 for the rounding of |w| here).
fn promised(w: &CBall, prec: u64) -> bool {
    let square = |b: &Ball| b.sqr(64);
    let size = square(&w.re).add(&square(&w.im), 64).sqrt(64).unwrap().upper_abs();
    let most = size.add(size.mul_2exp(-20)).mul_2exp(-(prec as i64));
    w.re.rad() <= most && w.im.rad() <= most
}

#[test]
fn balls_derivatives_and_coefficients() {
    for (k, x, y, _, c) in POINTS {
        let at = z(*x, *y);
        for prec in [MIN_PREC, 100, 150] {
            let what = format!("k = {k}, z = {x:e} + {y:e} i, {prec} bits");
            let w = lambertw(*k, &at, prec, &mut never).unwrap();
            assert!(holds(&w, c[0]) && promised(&w, prec), "{what}: {w}");
            let d = derivative(*k, &at, prec, &mut never).unwrap();
            assert!(holds(&d, c[1]) && promised(&d, prec), "{what}: {d}");
            for n in [1, 2, 5] {
                let t = taylor(*k, &at, n, prec, &mut never).unwrap();
                assert_eq!(t.len(), n);
                for (j, (t, c)) in t.iter().zip(c).enumerate() {
                    assert!(holds(t, *c) && promised(t, prec), "c_{j}, {what}: {t}");
                }
            }
        }
    }
}

/// More digits than the table has: Omega = W_0(1), the 100 digits of mpmath, confirmed by Omega e^Omega = 1; the first
/// 30 are published in the entry's list of known values.
#[test]
fn a_hundred_digits() {
    let omega = dec(("5671432904097838729999686622103555497538157871865125081351310792230457930866845666932194469617522946", -100));
    for prec in [330, 1000] {
        let w = lambertw(0, &z(1.0, 0.0), prec, &mut never).unwrap();
        assert!(w.im.is_exact() && w.re.rad().le_pow2(-(prec as i64)) && w.re.overlaps(&omega), "{w}");
    }
}

#[test]
fn doubles() {
    for (k, x, y, w, _) in POINTS {
        let got = lambertw_f64(*k, *x, *y, &mut never).unwrap();
        assert_eq!((got.0.to_bits(), got.1.to_bits()), (w.0.to_bits(), w.1.to_bits()), "{k} {x:e} {y:e}: {got:?} for {w:?}");
    }
    for (k, x, w) in REAL {
        assert_eq!(real_f64(*k, *x, &mut never), Ok(*w), "{k} {x:e}");
        assert_eq!(lambertw_f64(*k, *x, -0.0, &mut never), Ok((*w, 0.0)), "{k} {x:e}");
    }
    // below -1/e nothing is real, and above 0 only W_0
    for (k, x) in [(0, -0.36787944117144233), (-1, -0.36787944117144233), (0, -1.0), (-1, 0.5), (-1, 5e-324), (1, 1.0), (1, -0.1)] {
        assert_eq!(real_f64(k, x, &mut never), Err(Error::NotReal), "{k} {x:e}");
    }
    assert_eq!(real_f64(0, 0.0, &mut never), Ok(0.0));
}

fn lower_upper(b: &Ball) -> [f64; 2] {
    let f = |(m, e)| Ball::exact(m, e).to_f64_approx();
    [f(b.lower()), f(b.upper())]
}

/// Real balls: W_k and W_k' are given with their exact ranges, whose ends are in the table.
#[test]
fn ranges_over_real_balls() {
    for (k, c, r, w, d) in ENDS {
        let b = CBall::real(with_radius(&z(*c, 0.0).re, *r));
        let got = [lambertw(*k, &b, 60, &mut never).unwrap(), derivative(*k, &b, 60, &mut never).unwrap()];
        for (got, exact) in got.iter().zip([w, d]) {
            assert!(got.im.is_exact() && got.im.contains_zero());
            let g = lower_upper(&got.re);
            let slack = 1e-6 * (exact[1] - exact[0]);
            assert!(g[0] <= exact[0] + 1e-15 * exact[0].abs() && g[1] >= exact[1] - 1e-15 * exact[1].abs(), "W_{k} over {c} +- {r}: {g:?}");
            assert!(g[0] >= exact[0] - slack && g[1] <= exact[1] + slack, "W_{k} over {c} +- {r}: {g:?} for {exact:?}");
        }
    }
}

/// Complex balls: the values at the corners are in the ball, which is not much wider than they need. The corners come
/// from the table-tested exact case; the radii of W, W' and c_1 .. c_3 are held to what they were when this was written
/// (the numbers below), 1% more allowed.
#[test]
fn widths_over_complex_balls() {
    for (k, x, y, r, most) in WIDTHS {
        let part = |c: f64| with_radius(&z(c, 0.0).re, *r);
        let b = CBall::new(part(*x), part(*y));
        let mut got = vec![lambertw(*k, &b, 100, &mut never).unwrap(), derivative(*k, &b, 100, &mut never).unwrap()];
        got.extend(taylor(*k, &b, 4, 100, &mut never).unwrap().split_off(1));
        for (i, v) in got.iter().enumerate() {
            let g = v.re.rad_f64_approx().max(v.im.rad_f64_approx());
                        assert!(g <= 1.01 * most[i], "{i}: {g:e} for W_{k} over {x} + {y} i +- {r}");
        }
        for (s, t) in [(1.0, 1.0), (1.0, -1.0), (-1.0, 1.0), (-1.0, -1.0), (0.0, 0.0)] {
            let c = taylor(*k, &z(x + s * r, y + t * r), 4, 150, &mut never).unwrap();
            let of = [&c[0], &c[1], &c[1], &c[2], &c[3]];
            assert!(got.iter().zip(of).all(|(v, c)| v.contains(c)), "W_{k} over {x} + {y} i +- {r}");
        }
    }
}
const WIDTHS: &[(i64, f64, f64, f64, [f64; 5])] = &[
    (0, 1.0, 1.0, 0.015625, [7.0144e-3, 4.2264e-3, 4.5444e-2, 4.5286e-2, 5.0386e-2]),
    (0, 0.0, 0.0, 0.0009765625, [1.3866e-3, 2.8868e-3, 2.1239e-2, 5.7120e-2, 1.6371e-1]),
    (-1, -0.25, 0.25, 0.00390625, [2.3094e-2, 1.1010e-1, 3.7206, 78.358, 2738.5]),
    (1, -0.25, 0.25, 0.00390625, [1.6786e-2, 5.7512e-2, 1.1791, 8.0414, 63.589]),
    (3, 100.0, -50.0, 1.0, [1.2720e-2, 1.2554e-4, 2.2165e-3, 3.1214e-5, 4.7965e-7]),
];

/// A narrow ball needs no more bits than the precision asked for.
#[test]
fn the_work_for_a_narrow_ball() {
    let work = |r: i64, k: i64, im: bool| {
        let part = |c: f64| z(c, 0.0).re.add_error(Mag::pow2(-r));
        let b = CBall::new(part(-0.25), if im { part(0.5) } else { Ball::zero() });
        questions(|q| { derivative(k, &b, 53, q).unwrap(); })
    };
    for (k, im) in [(0, false), (-1, false), (0, true), (2, true)] {
        // (the constants are kept: a first call)
        work(20_000, k, im);
        let (wide, narrow) = (work(100, k, im), work(20_000, k, im));
        assert!(2 * narrow <= 3 * wide, "{narrow} {wide} for {k}");
    }
}

#[test]
fn limits_and_messages() {
    assert_eq!((MIN_PREC, MAX_PREC, MAX_EXPONENT, MAX_TERMS), (53, 100_000, 68_719_476_736, 1000));
    for (e, s) in [
        (Error::NotFinite, "the argument is not finite"),
        (Error::Precision, "the precision is not between 53 and 100000 bits"),
        (Error::Range, "the exponent of the argument is out of range"),
        (Error::Pole, "W_k(0) is infinite for k != 0"),
        (Error::Undetermined, "the argument meets a branch point or both sides of a cut"),
        (Error::NotReal, "the value is not real"),
        (Error::Terms, "the number of coefficients is not between 1 and 1000"),
        (Error::PrecisionLimit, "the largest working precision is not enough"),
        (Error::NoTrialValue, "no trial value could be proved"),
        (Error::Cancelled, "cancelled"),
    ] {
        assert_eq!(e.to_string(), s);
    }
    // the precision is looked at by each of the three functions
    let x = z(1.0, 0.0);
    for p in [MIN_PREC - 1, MAX_PREC + 1] {
        assert_eq!(lambertw(0, &x, p, &mut never).err(), Some(Error::Precision));
        assert_eq!(derivative(0, &x, p, &mut never).err(), Some(Error::Precision));
        assert_eq!(taylor(0, &x, 2, p, &mut never).err(), Some(Error::Precision));
    }
    assert_eq!(real_f64(0, 1.0, &mut || true), Err(Error::Cancelled));
}
