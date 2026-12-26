//! Each part of a double result is the double nearest the exact value: proved by the independent check.
mod common;
use common::*;
use lambertw::{lambertw, lambertw_f64, real_f64, Error};
use lambertw_check::{Box2, Verdict};

fn verify(k: i64, re: f64, im: f64) {
    let (a, b) = match lambertw_f64(k, re, im, &mut never) {
        Ok(w) => w,
        Err(e) => panic!("{e:?} for {k} {re:e} {im:e}"),
    };
    // (the doubles are no hint for a large k: beside 2^64 their spacing is more than 2 pi)
    let x = z(re, im);
    let w = lambertw(k, &x, 100, &mut never).unwrap();
    let claimed = Box2 { re: cell(a), im: cell(b) };
    for p in [180, 700, 2600, 6000] {
        match lambertw_check::root(k, &point(&x), &point(&w), p).map(|r| r.is_in(&claimed)) {
            Ok(Verdict::Contained) => return,
            Err(Verdict::Undecided) | Ok(Verdict::Undecided) => {}
            v => panic!("{v:?} for W_{k}({re:e}, {im:e}) = ({a:e}, {b:e})"),
        }
    }
    panic!("undecided: W_{k}({re:e}, {im:e}) = ({a:e}, {b:e})");
}

#[test]
fn random_points() {
    let mut r = Rng(1);
    for _ in 0..times(150) {
        let k = r.branch();
        let (x, y) = r.z();
        if x != 0.0 || y != 0.0 {
            verify(k, x, y);
        }
    }
}

#[test]
fn conjugates() {
    let mut r = Rng(6);
    for _ in 0..times(300) {
        let (k, (x, y)) = (r.branch(), r.z());
        if y != 0.0 && k != i64::MIN {
            let (a, b) = lambertw_f64(k, x, y, &mut never).unwrap();
            assert_eq!(lambertw_f64(-k, x, -y, &mut never), Ok((a, -b)), "{k} {x:e} {y:e}");
        }
    }
}

#[test]
fn next_to_the_branch_point() {
    // the doubles around -1/e = -0.36787944117144232...
    let mut up = -0.36787944117144233f64;
    let mut down = up;
    for _ in 0..times(1).min(12) {
        for k in [-2, -1, 0, 1, 2] {
            for y in [0.0, 5e-324, -5e-324, 1e-100, -1e-100, 1e-17, -1e-17] {
                verify(k, up, y);
                verify(k, down, y);
            }
        }
        up = up.next_up();
        down = down.next_down();
    }
}

#[test]
fn both_sides_of_the_cuts() {
    let mut r = Rng(5);
    for x in either(&[-5.0, -0.36, -5e-324], &[-1e300, -1e10, -5.0, -1.0, -0.5, -0.37, -0.36, -0.1, -1e-10, -1e-300, -5e-324]) {
        for k in either(&[i64::MIN, -1, 0, 1, 2], &[i64::MIN, -1_000_000_000, -3, -2, -1, 0, 1, 2, 3, 1_000_000_000, i64::MAX]) {
            for y in [0.0, 5e-324, -5e-324, 1e-20, -1e-20, 1e-3 * r.unit(), -1e-3 * r.unit()] {
                verify(k, x, y);
            }
            // the limit from above on the cut
            let on = lambertw_f64(k, x, 0.0, &mut never).unwrap();
            assert_eq!(on, lambertw_f64(k, x, -0.0, &mut never).unwrap());
            if x < -1e-5 {
                let above = lambertw_f64(k, x, 1e-300, &mut never).unwrap();
                assert!((on.0 - above.0).abs() <= 1e-15 * on.0.abs().max(1.0) && (on.1 - above.1).abs() <= 1e-15 * on.1.abs().max(1.0), "{k} {x}");
            }
        }
    }
}

#[test]
fn extremes() {
    let huge = f64::MAX;
    for k in either(&[i64::MIN, -1, 0, i64::MAX], &[i64::MIN, i64::MIN + 1, -1, 0, 1, i64::MAX]) {
        for (x, y) in [(huge, huge), (-huge, huge), (huge, -huge), (huge, 0.0), (-huge, -0.0), (0.0, 5e-324), (5e-324, 0.0), (5e-324, 5e-324), (-5e-324, 5e-324), (huge, 5e-324), (5e-324, huge), (-huge, -5e-324), (1e-200, 1e-200), (5e-324, 1e-162), (1.0, 5e-324)] {
            verify(k, x, y);
        }
    }
    // results that are 0 after rounding keep the sign of the part that is known
    let (a, b) = lambertw_f64(0, 1e300, -5e-324, &mut never).unwrap();
    assert!(a > 600.0 && b == 0.0 && b.is_sign_negative());
    assert!(lambertw_f64(0, 1e300, 5e-324, &mut never).unwrap().1.is_sign_positive());
    // Re W_0(x + iy) = x + y^2 - ...: here -1 + 0.70 and -1 + 1.30 units of the last place of 0
    for (s, negative) in [(0.8367, true), (1.1402, false)] {
        let y = s * 2f64.powi(-537);
        let (a, b) = lambertw_f64(0, -5e-324, y, &mut never).unwrap();
        assert!(a == 0.0 && a.is_sign_negative() == negative && b == y, "{a:e} {b:e}");
        verify(0, -5e-324, y);
    }
}

/// W_0(iy) = iy + y^2 - ...: with m^2 of 54 bits, y^2 = m^2 2^(2e) lies exactly between two doubles, and the next term,
/// -8/3 y^4, decides. It is 2^(3e) times smaller than |W|.
#[test]
fn next_to_a_tie() {
    for m in [100_000_001u64, 126_736_317, 134_217_727] {
        assert!((m * m) >> 53 == 1);
        for e in [-60, -200, -537] {
            let y = m as f64 * 2f64.powi(e);
            verify(0, 0.0, y);
            let below = (m * m - 1) as f64 * 2f64.powi(e) * 2f64.powi(e);
            assert_eq!(lambertw_f64(0, 0.0, y, &mut never).unwrap().0, below, "{m} {e}");
        }
    }
}

#[test]
fn known_values() {
    let w = |k, x, y| lambertw_f64(k, x, y, &mut never).unwrap();
    // W_0(1): the omega constant 0.567143290409783872999968662210...
    assert_eq!(w(0, 1.0, 0.0), (0.567143290409783872999968662210, 0.0));
    // the double nearest e is not e: its value is not 1, but rounds to it
    assert_eq!(w(0, std::f64::consts::E, 0.0), (1.0, 0.0));
    // near -pi/2 the value is near i pi/2; the double is 6.1e-17 off, and so is the real part
    let (a, b) = w(0, -std::f64::consts::FRAC_PI_2, 0.0);
    assert!(a.abs() < 1e-16 && a != 0.0 && b == std::f64::consts::FRAC_PI_2);
    assert_eq!(w(0, 0.0, 0.0), (0.0, 0.0));
    assert_eq!(real_f64(0, -0.0, &mut never), Ok(0.0));
    assert_eq!(w(0, 5e-324, 0.0), (5e-324, 0.0));
}

#[test]
fn errors() {
    let f = |k, x, y| lambertw_f64(k, x, y, &mut never);
    for bad in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        assert_eq!(f(0, bad, 0.0), Err(Error::NotFinite));
        assert_eq!(f(0, 0.0, bad), Err(Error::NotFinite));
        assert_eq!(real_f64(0, bad, &mut never), Err(Error::NotFinite));
    }
    assert_eq!(f(1, 0.0, -0.0), Err(Error::Pole));
    let g = |k, x| real_f64(k, x, &mut never);
    assert_eq!(g(-1, 0.0), Err(Error::Pole));
    assert_eq!(g(-1, 1.0), Err(Error::NotReal));
    assert_eq!(g(1, -0.1), Err(Error::NotReal));
    // the two doubles around -1/e
    let above = -0.36787944117144233f64;
    let (lo, hi) = if g(0, above).is_ok() { (above.next_down(), above) } else { (above, above.next_up()) };
    for k in [0, -1] {
        assert_eq!(g(k, lo), Err(Error::NotReal));
        assert!((g(k, hi).unwrap() + 1.0).abs() < 1e-7);
    }
    assert!(g(0, hi).unwrap() > g(-1, hi).unwrap());
    assert_eq!(lambertw_f64(0, 1.0, 0.0, &mut || true), Err(Error::Cancelled));
}
