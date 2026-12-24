//! Complex enclosure checks. Pinned independent values, then higher
//! precision spot checks where the reference must itself be finite.

use sagebrush_ball::{pi, Ball, CBall, Mag};
use sagebrush_bigint::BigInt;

fn point(x: i64, y: i64) -> CBall {
    CBall::new(Ball::from_i64(x), Ball::from_i64(y))
}

fn eval(name: &str, z: &CBall, w: &CBall, p: u64) -> CBall {
    let result = match name {
        "exp" => z.exp(p),
        "log" => z.log(p),
        "sqrt" => z.sqrt(p),
        "pow" => z.pow(w, p),
        "pow_i64" => z.pow_i64(-3, p),
        "sin" => z.sin(p),
        "cos" => z.cos(p),
        "tan" => z.tan(p),
        "atan" => z.atan(p),
        _ => panic!("{name}"),
    };
    let v = result.unwrap_or_else(|| panic!("{name}({z}) at {p}"));
    assert!(v.re.is_finite() && v.im.is_finite(), "{name}({z}) at {p}");
    v
}

#[test]
fn mpmath_values() {
    // mpmath 1.2.1, mp.prec = 384, z = mpc(-3, 2), w = mpc(2, -1).
    // Rows are f, nint(2^176 Re f(z)), nint(2^176 Im f(z)), using
    // z**w and z**-3 for the powers. Include a unit for fixture rounding.
    let reference = |s: &str| {
        Ball::with_radius(BigInt::parse_bytes(s.as_bytes(), 10).unwrap(), -176, Mag::pow2(-176))
    };
    let mut count = 0;
    for row in include_str!("complex.txt").lines() {
        let mut fields = row.split_whitespace();
        let name = fields.next().unwrap();
        let expected = CBall::new(reference(fields.next().unwrap()), reference(fields.next().unwrap()));
        let got = eval(name, &point(-3, 2), &point(2, -1), 128);
        assert!(got.contains(&expected), "{row} vs {got}");
        assert!(got.re.rel_accuracy_bits() >= 122 && got.im.rel_accuracy_bits() >= 122, "{row} too wide");
        count += 1;
    }
    assert_eq!(count, 9);
}

fn check_point(name: &str, enclosure: &CBall, z: &CBall, w: &CBall, p: u64) {
    let mid = |b: &Ball| {
        let (m, e) = b.mid();
        Ball::exact(m, e)
    };
    let v = eval(name, z, w, 4 * p);
    let expected = CBall::new(mid(&v.re), mid(&v.im));
    assert!(enclosure.contains(&expected), "{name}({z}) at {p}: {expected} outside {enclosure}");
}

const FUNCS: [&str; 9] = ["exp", "log", "sqrt", "pow", "pow_i64", "sin", "cos", "tan", "atan"];

#[test]
fn quadrants_and_identities() {
    let mut seed = 12345u64;
    let mut sample = || {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        (seed % 192 + 1) as i64
    };
    for p in [53, 128] {
        for i in 0..16 {
            let x = if i & 1 == 0 { sample() } else { -sample() };
            let y = if i & 2 == 0 { sample() } else { -sample() };
            let z = point(x, y).mul_2exp(-6);
            let w = point(sample(), -sample()).mul_2exp(-6);
            for name in FUNCS {
                check_point(name, &eval(name, &z, &w, p), &z, &w, p);
            }
            assert!(z.log(p).unwrap().exp(p).unwrap().contains(&z));
            assert!(z.exp(p).unwrap().log(p).unwrap().contains(&z)); // |y| <= 3
            assert!(z.sqrt(p).unwrap().sqr(p).contains(&z));
        }
    }
}

#[test]
fn axes_cut_sides_and_scale() {
    let w = point(1, 1).mul_2exp(-1);
    let tiny = Ball::one().mul_2exp(-2000);
    for sign in [-1, 1] {
        let t = Ball::from_i64(sign).mul_2exp(-2000);
        let lip = CBall::new(Ball::from_i64(-2), t.clone());
        let root = lip.sqrt(96).unwrap();
        assert!(root.re.is_positive() && root.re.rel_accuracy_bits() >= 90);
        assert_eq!(root.im.is_positive(), sign > 0);
        assert_eq!(lip.log(96).unwrap().im.is_positive(), sign > 0);
        // The cut is very close but the whole rectangle is on one side.
        let band = CBall::new(lip.re.clone(), t.add_error(Mag::pow2(-2001)));
        for name in ["log", "sqrt"] {
            let enclosure = eval(name, &band, &w, 96);
            for k in [1, 3] {
                let edge = CBall::new(lip.re.clone(), Ball::from_i64(k * sign).mul_2exp(-2001));
                check_point(name, &enclosure, &edge, &w, 96);
            }
        }
        for z in [
            lip, point(0, sign), point(1, 0),
            CBall::new(t, Ball::one()), CBall::new(Ball::one(), tiny.clone()),
            point(2, sign).mul_2exp(-2000), point(2, sign).mul_2exp(2000),
        ] {
            for name in ["log", "sqrt", "pow", "pow_i64"] {
                check_point(name, &eval(name, &z, &w, 96), &z, &w, 96);
            }
            assert!(z.sqrt(96).unwrap().sqr(96).contains(&z));
            assert!(z.log(96).unwrap().exp(96).unwrap().contains(&z));
        }
    }
}

#[test]
fn wide_rectangles() {
    let interval = |m, e| Ball::from_i64(m).add_error(Mag::pow2(e));
    let w = point(1, -1).mul_2exp(-2);
    // The nearest point to zero lies inside an edge in both cases.
    // Include this point as well as corners and interior samples.
    for (z, xs, ys) in [
        (CBall::new(interval(3, 1), interval(0, 1)), [1, 3, 5], [-2, 0, 2]),
        (CBall::new(interval(0, 1), interval(-3, 1)), [-2, 0, 2], [-4, -3, -2]),
    ] {
        for name in ["exp", "log", "sqrt", "pow", "sin", "cos"] {
            let box_value = eval(name, &z, &w, 64);
            for x in xs {
                for y in ys {
                    check_point(name, &box_value, &point(x, y), &w, 64);
                }
            }
        }
        assert!(z.log(64).unwrap().exp(64).unwrap().contains(&z));
        assert!(z.sqrt(64).unwrap().sqr(64).contains(&z));
    }
    // Purely real uncertainty must survive the exponential even at y=0.
    let z = CBall::real(interval(0, -3));
    check_point("exp", &eval("exp", &z, &w, 64), &point(1, 0).mul_2exp(-3), &w, 64);

    let z = CBall::new(interval(-2, -5), interval(1, -5));
    assert!(z.exp(80).unwrap().log(80).unwrap().contains(&z));
    let w = CBall::new(interval(1, -3), interval(0, -2));
    for name in FUNCS {
        let box_value = eval(name, &z, &w, 80);
        for i in [-1, 1] {
            for j in [-1, 1] {
                let a = point(-64 + i, 32 + j).mul_2exp(-5);
                let b = point(8 + j, 2 * i).mul_2exp(-3);
                check_point(name, &box_value, &a, &b, 80);
            }
        }
    }
}

#[test]
fn cuts_poles_and_integers() {
    let unit = Ball::zero().add_error(Mag::pow2(0));
    for z in [
        CBall::zero(), point(-3, 0), CBall::new(unit.clone(), unit.clone()),
        CBall::new(Ball::from_i64(-3), Ball::one().add_error(Mag::pow2(0))),
        CBall::real(Ball::one().add_error(Mag::pow2(0))),
    ] {
        assert!(z.log(80).is_none() && z.sqrt(80).is_none() && z.pow(&point(2, 0), 80).is_none());
    }
    for sign in [-1, 1] {
        assert!(point(0, sign).atan(80).is_none());
        assert!(CBall::new(unit.clone(), Ball::from_i64(2 * sign)).atan(80).is_none());
    }
    assert!(CBall::real(pi(128).mul_2exp(-1)).tan(80).is_none());
    let zero = CBall::zero();
    for v in [zero.exp(80), zero.cos(80)] {
        assert!(v.unwrap().contains(&point(1, 0)));
    }
    for v in [zero.sin(80), zero.tan(80), zero.atan(80)] {
        assert!(v.unwrap().contains(&zero));
    }
    assert!(CBall::zero().pow_i64(-1, 80).is_none());
    assert!(CBall::zero().pow_i64(0, 80).unwrap().contains(&point(1, 0)));
    assert!(point(-2, 0).pow_i64(3, 80).unwrap().contains(&point(-8, 0)));
    assert!(point(0, 1).pow_i64(i64::MIN, 80).unwrap().contains(&point(1, 0)));
}
