//! Balls: proved by the independent check at the point, or at points of the ball given.
mod common;
use common::*;
use lambertw::{derivative, lambertw, real_f64, taylor, Error, MAX_EXPONENT, MAX_TERMS};
use lambertw_check::{compare, Verdict};
use sagebrush_ball::{Ball, CBall, Mag};
use sagebrush_bigint::BigInt;

fn w(k: i64, x: &CBall, prec: u64) -> CBall {
    lambertw(k, x, prec, &mut never).unwrap_or_else(|e| panic!("{e:?} for W_{k}({x}) at {prec} bits"))
}

fn tight(w: &CBall, prec: u64) -> bool {
    let r = w.re.rad().max(w.im.rad());
    // the modulus is at most twice the larger part
    let part = |b: &Ball| if b.is_exact() && b.contains_zero() { Mag::ZERO } else { b.lower_abs() };
    r <= part(&w.re).max(part(&w.im)).mul_2exp(1 - prec as i64)
}

fn verify(k: i64, x: &CBall, prec: u64) -> CBall {
    let v = w(k, x, prec);
    assert!(tight(&v, prec), "loose: W_{k}({x}) at {prec}: {v}");
    // (a hint from the pack's own result at more bits: at 53 bits and k near 2^63 the ball is wider than 2 pi, and
    // next to -1/e the hint must tell W from -1)
    let mut last = None;
    for more in [100, 1200, 3000] {
        let hint = w(k, x, prec + more);
        match lambertw_check::root(k, &point(x), &point(&hint), prec + more).map(|r| r.is_in(&boxed(&v))) {
            Ok(Verdict::Contained) => return v,
            Ok(Verdict::Outside) => panic!("W_{k}({x}) at {prec} bits is not in {v}"),
            // (a hint that is too short for a z next to -1/e can lead to the other value there)
            r => last = Some(r),
        }
    }
    // W_0(z) = z - z^2 + ... next to 0: the ball is much smaller than asked for, too small for the check, which
    // then proves that the value is at most 2^-1000 |W| outside
    if k == 0 && x.upper_abs().le_pow2(-700) {
        let hint = w(k, x, prec + 1200);
        let wide = v.add_error(v.upper_abs().mul_2exp(-1000));
        let wide = CBall::new(wide.re, if v.im.is_exact() { v.im.clone() } else { wide.im });
        assert_eq!(lambertw_check::root(k, &point(x), &point(&hint), prec + 1200).map(|r| r.is_in(&boxed(&wide))).ok(), Some(Verdict::Contained));
        return v;
    }
    panic!("{last:?}: W_{k}({x}) at {prec} bits, {v}");
}

/// Questions to `cancel` for W, W' and four coefficients over one ball; for ten coefficients far out.
const WORK_OVER_A_BALL: u64 = 6000;
const WORK_FAR_OUT: u64 = 700;

#[test]
fn random_points() {
    let mut r = Rng(2);
    for i in 0..times(30) {
        let (k, (x, y)) = (r.branch(), r.z());
        if x != 0.0 || y != 0.0 {
            verify(k, &z(x, y), [53, 54, 64, 100, 113, 200, 333, 1000][i % 8]);
        }
    }
    for (i, prec) in either(&[3000], &[3000, 5000, 10_000]).into_iter().enumerate() {
        verify(i as i64 - 1, &z(-0.3, 1e-3 * i as f64), prec);
    }
}

#[test]
fn next_to_the_branch_point() {
    let all: Vec<u64> = (1..=1000).step_by(61).chain([2, 5, 1000]).collect();
    for m in either(&[2, 5, 62, 245], &all) {
        let c = minus_inverse_e(m + 80);
        let d = exact(1, -(m as i64));
        for x in [c.add(&d, 5000), c.sub(&d, 5000)] {
            assert!(x.is_exact());
            for y in [Ball::zero(), d.clone(), d.neg()] {
                for k in [-1, 0, 1, 2] {
                    let v = verify(k, &CBall::new(x.clone(), y.clone()), if m % 2 == 0 { 53 } else { 150 });
                    // |1 + W| is about sqrt(2 e 2^-m) on the sheets that meet there
                    let near = v.re.add(&Ball::one(), 60).abs().add(&v.im.abs(), 60).to_f64_approx() < 0.1;
                    let up = !y.is_negative();
                    assert!(m < 20 || near == (k == 0 || (k == -1 && up) || (k == 1 && !up)), "{m} {k} {y} {v}");
                }
            }
        }
    }
}

#[test]
fn balls_next_to_the_branch_point() {
    // |W'| is about 2^(m/2) there, on the three sheets that meet; on the others it is about 1
    for m in either(&[30i64], &[10, 30, 60]) {
        let c = minus_inverse_e(200);
        for (s, t) in [(1, 1), (-1, 1), (1, -1), (-1, -1)] {
            let b = CBall::new(c.add(&exact(s, -m), 300).add_error(Mag::pow2(-m - 1)), exact(t, -m).add_error(Mag::pow2(-m - 1)));
            for k in either(&[-1, 0, 1], &[-2, -1, 0, 1, 2]) {
                let v = w(k, &b, 100);
                for (f, g) in [(1, 1), (3, 1), (1, 3), (3, 3)] {
                    let p = CBall::new(c.add(&exact(f * s, -m - 1), 300), exact(g * t, -m - 1));
                    assert_eq!(root(k, &p, &w(k, &p, 200), 400).is_in(&boxed(&v)), Verdict::Contained, "{k} {m} {s} {t}");
                }
            }
        }
    }
}

/// The ball with the ends a and b, whose distance is a power of 2.
fn between(a: &Ball, b: &Ball) -> Ball {
    let half = b.sub(a, 5000).mul_2exp(-1);
    let c = a.add(&half, 5000).add_error(half.upper_abs());
    assert!(half.is_exact() && c.contains(a) && c.contains(b));
    c
}

/// Balls with an edge or a corner so near -1/e that the 32 bits of a radius don't show the gap.
#[test]
fn balls_with_an_edge_next_to_the_branch_point() {
    let double = |x: f64| z(x, 0.0).re;
    // the doubles beside -1/e = -0.367879441171442321...
    let lo = -0.36787944117144233f64;
    let up = double(lo.next_up());
    let c = minus_inverse_e(400);
    let mut left = vec![double(lo), c.sub(&exact(1, -300), 5000)];
    left.extend([1e-15, 1e-14, 1e-13, 1e-12, 1e-11, 1e-10].map(|d| double(lo - d)));
    let right = [up, c.add(&exact(1, -300), 5000)];
    let mut rng = Rng(31);
    let mut none = 0;
    for j in either(&[23i64], &[2, 3, 10, 19, 23, 29]) {
        let d = exact(1, -j);
        let (high, both) = (between(&Ball::zero(), &d), Ball::zero().add_error(Mag::pow2(-j)));
        let mut balls = vec![];
        for x in &left[..if j == 3 { left.len() } else { 2 }] {
            let b = between(&x.sub(&d, 5000), x);
            // one point of the cut, nothing below it
            balls.extend([(0, b.clone(), Ball::zero()), (-1, b.clone(), Ball::zero()), (0, b.clone(), high.clone()), (-1, b, high.clone())]);
        }
        for x in &right {
            let b = between(x, &x.add(&d, 5000));
            balls.extend([(0, b.clone(), Ball::zero()), (-1, b.clone(), Ball::zero()), (0, b.clone(), high.clone()), (-1, b.clone(), high.clone()), (0, b, both.clone())]);
        }
        // the same from below for branch 1, whose cut is closed from above: strictly below the axis
        balls.push((1, between(&left[0].sub(&d, 5000), &left[0]), high.neg().sub(&exact(1, -90), 5000)));
        for (k, re, im) in balls {
            let b = CBall::new(re, im);
            let real = b.im.is_exact() && right.iter().any(|x| b.re.contains(x));
            let v = w(k, &b, 60);
            let d = derivative(k, &b, 60, &mut never).unwrap_or_else(|e| panic!("{e:?} for W_{k}' over {b}"));
            let c = taylor(k, &b, 4, 60, &mut never);
            let work = questions(|q| { (lambertw(k, &b, 60, q).is_ok(), derivative(k, &b, 60, q).is_ok(), taylor(k, &b, 4, 60, q).is_ok()); });
            assert!(work < WORK_OVER_A_BALL, "{work} questions for {k} {b}");
            // SPEC.md, section 5: the change along a segment that passes -1/e
            let (r, low) = (b.re.rad_f64_approx().hypot(b.im.rad_f64_approx()), b.re.abs().to_f64_approx() - b.re.rad_f64_approx());
            assert!(v.re.rad_f64_approx().max(v.im.rad_f64_approx()) <= 1.01 * (2.0 * r + 1.716 * r.sqrt()) / low, "wide: W_{k} over {b}: {v}");
            assert!(d.re.is_finite() && d.im.is_finite() && (!real || v.im.is_exact() && d.im.is_exact()), "{k} {b}: {v} {d}");
            assert!(matches!(c, Ok(_) | Err(Error::Undetermined)));
            none += usize::from(c.is_err());
            let end = |(m, e): (BigInt, i64)| Ball::exact(m, e);
            let mut at = vec![];
            for x in [end(b.re.lower()), end(b.re.upper())] {
                for y in [end(b.im.lower()), end(b.im.upper())] {
                    at.push(CBall::new(x.clone(), y));
                }
            }
            if times(1) == 1 {
                at.drain(1..3);
            }
            at.push(CBall::new(sample(&mut rng, &b.re), sample(&mut rng, &b.im)));
            for p in at {
                assert!([700, 2500].iter().any(|&bits| {
                    let q = root(k, &p, &w(k, &p, 500), bits);
                    let e = q.coefficients(1).unwrap();
                    let all = [q.is_in(&boxed(&v)), compare(&e[0], &boxed(&d))];
                    assert!(!all.contains(&Verdict::Outside), "{all:?}: W_{k} at {p}, {v}, {d}");
                    all == [Verdict::Contained; 2]
                }), "undecided: W_{k} at {p}");
            }
        }
    }
    assert!(none > 0);
}

/// Exactly at the ends of the range of z, many coefficients and long goals: right, and with little work.
#[test]
fn work_at_the_ends_of_the_range_and_next_to_the_branch_point() {
    for (k, e) in [(1, -MAX_EXPONENT), (0, MAX_EXPONENT - 1), (-3, MAX_EXPONENT - 1), (1, -61083979400)] {
        let x = CBall::real(exact(1, e));
        let c = taylor(k, &x, 10, 53, &mut never).unwrap_or_else(|e| panic!("{e:?}"));
        let work = questions(|q| { taylor(k, &x, 10, 53, q).unwrap(); });
        assert!(work < WORK_FAR_OUT, "{work} questions for {k} {e}");
        assert!(c.iter().all(|c| tight(c, 53)));
        // W is nearly log z: c_(j+1) z / c_j is nearly -j / (j + 1)
        for j in 1..9 {
            // (scaled first: a quotient of numbers beyond 2^(2^39) leaves the engine's exponents)
            let q = c[j + 1].mul_2exp((j as i64 + 1) * e).div(&c[j].mul_2exp(j as i64 * e), 60).unwrap();
            assert!((q.re.to_f64_approx() + j as f64 / (j + 1) as f64).abs() < 1e-8 && q.im.to_f64_approx().abs() < 1e-8, "{k} {j} {q}");
        }
    }
    // W' and coefficients next to -1/e: about the work of W itself
    let m = either(&[8_000i64], &[60_000])[0];
    let x = CBall::real(minus_inverse_e(m as u64 + 100).add(&exact(1, -m), 100_000));
    let v = w(0, &x, 53);
    let d = derivative(0, &x, 53, &mut never).unwrap();
    let c = taylor(0, &x, 6, 53, &mut never).unwrap();
    let one = questions(|q| { lambertw(0, &x, 53, q).unwrap(); });
    let both = questions(|q| { (derivative(0, &x, 53, q).unwrap(), taylor(0, &x, 6, 53, q).unwrap()); });
    assert!(both < 3 * one, "{both} {one}");
    assert!(tight(&d, 53) && c.iter().all(|c| tight(c, 53)) && c[0].overlaps(&v) && c[1].overlaps(&d));
    // W' = sqrt(2 e) / 2 2^(m/2) (1 + ...)
    let lead = d.re.mul_2exp(-m / 2).to_f64_approx();
    assert!((lead - (std::f64::consts::E / 2.0).sqrt()).abs() < 1e-9, "{lead}");
}

/// The radii of W_0' and W_-1' over real balls beside the exact half range, near 0 and near W = -2, and of W_k' over
/// complex balls beside its Taylor series: at several precisions, since a goal that is too low is the same at all.
#[test]
fn radii_of_derivatives_over_small_balls() {
    let radius = |b: &Ball| { let (m, e) = Ball::zero().add_error(b.rad()).upper(); Ball::exact(m, e) };
    let slope = |k, x: &CBall| derivative(k, x, 2500, &mut never).unwrap();
    let end = |(m, e): (BigInt, i64)| CBall::real(Ball::exact(m, e));
    let at_most = |got: &Ball, needed: &Ball, size: &Ball, by: f64, prec: u64, what: &str| {
        let q = got.div(&needed.add(&size.mul_2exp(-(prec as i64)), 60), 60).unwrap().to_f64_approx();
        assert!(q <= by, "{q} times what is needed: {what} at {prec} bits");
    };
    let (m, e) = Ball::from_i64(-2).exp(3000).unwrap().mul_2exp(1).neg().rounded(2500).mid();
    let turn = Ball::exact(m, e);
    let mut balls = vec![];
    for e in [4i64, 10, 33, 50, 100, 400, 1000] {
        balls.push((0, Ball::zero(), exact(1, -e)));
        for f in [1, 3, 10, 30] {
            balls.push((0, exact(1, -e), exact(1, -e - f)));
            balls.push((0, exact(-1, -e), exact(1, -e - f)));
            balls.push((-1, exact(-1, -e), exact(1, -e - f)));
        }
        for shift in [-5, -2, -1, 0, 1, 2, 5] {
            // (not so wide that the ball reaches -1/e)
            let e = e.clamp(7, 300);
            balls.push((-1, turn.add(&exact(shift, -e - 1), 5000), exact(1, -e)));
        }
    }
    let half = |x: &Ball, y: &Ball| x.sub(y, 5000).abs().mul_2exp(-1);
    for (k, c, r) in balls {
        let b = CBall::real(c.add_error(r.upper_abs()));
        let (low, high) = (slope(k, &end(b.re.lower())).re, slope(k, &end(b.re.upper())).re);
        let mut needed = half(&low, &high);
        if k == -1 && b.re.contains(&turn) {
            let top = Ball::from_i64(2).exp(2500).unwrap().neg();
            let (x, y) = (half(&low, &top), half(&high, &top));
            needed = if x.sub(&y, 60).is_positive() { x } else { y };
        }
        for prec in [53, 200, 1000] {
            let d = derivative(k, &b, prec, &mut never).unwrap();
            assert!(d.im.is_exact());
            at_most(&radius(&d.re), &needed, &low.abs().add(&high.abs(), 60), 1.01, prec, &format!("W_{k}' over {b}"));
        }
    }
    for e in [4i64, 33, 100, 400, 1000] {
        let x = exact(1, -e);
        for (k, x, y, by) in [(0, x.clone(), x.clone(), 1.1), (0, x.neg(), exact(1, -e - 1), 1.1), (-2, x.clone(), x.clone(), 1.1), (-1, turn.clone(), exact(1, -e.min(300) - 10), 1.8)] {
            let r = y.mul_2exp(-10);
            let c = CBall::new(x.clone(), y.clone());
            let b = CBall::new(x.add_error(r.upper_abs()), y.add_error(r.upper_abs()));
            // the coefficients c_2 and c_3 at the centre give the change of W' to second order
            let t = taylor(k, &c, 4, 400, &mut never).unwrap();
            let abs = |i: usize| t[i].re.sqr(60).add(&t[i].im.sqr(60), 60).sqrt(60).unwrap();
            let h = r.mul(&Ball::from_i64(2).sqrt(60).unwrap(), 60);
            let needed = abs(2).mul(&h, 60).mul_2exp(1).add(&abs(3).mul(&h.sqr(60), 60).mul_i64(3, 60), 60);
            for prec in [53, 200, 1000] {
                let d = derivative(k, &b, prec, &mut never).unwrap();
                let got = if d.re.rad() > d.im.rad() { radius(&d.re) } else { radius(&d.im) };
                at_most(&got, &needed, &abs(1), by, prec, &format!("W_{k}' over {b}"));
            }
        }
    }
}

/// At the limit of the working precision: the goal isn't doubled past it, and a ball whose edge is near -1/e has a
/// derivative though its bits and those of the precision together are too many.
#[test]
fn near_the_largest_working_precision() {
    let (m, e) = exp_int(-2, 70_100).mul_2exp(1).neg().rounded(70_000).mid();
    let c = taylor(-1, &CBall::real(Ball::exact(m, e)), 3, 1000, &mut never).unwrap();
    assert!(c.iter().all(|c| tight(c, 1000)) && c[2].re.upper_abs().le_pow2(8 - 70_000));
    let x = minus_inverse_e(57_200).add(&exact(1, -57_000), 200_000);
    let b = CBall::real(x.add_error(Mag::pow2(-57_001)));
    for k in either(&[0], &[0, -1]) {
        let d = derivative(k, &b, 57_000, &mut never).unwrap();
        assert!(d.re.is_finite() && !d.re.contains_zero() && d.im.is_exact());
    }
}

/// c_2 is 0 where W = -2, at z = -2 e^-2: next to it the first precision isn't enough for c_2, though it is for c_1.
#[test]
fn a_coefficient_next_to_its_zero() {
    let c = Ball::from_i64(-2).exp(400).unwrap().mul_2exp(1).neg();
    for bits in [54, 200] {
        let (m, e) = c.rounded(bits).mid();
        let x = CBall::real(Ball::exact(m, e));
        let c = taylor(-1, &x, 5, 80, &mut never).unwrap();
        assert!(c.iter().all(|c| tight(c, 80)), "{c:?}");
        assert!(c[2].re.upper_abs().le_pow2(8 - bits as i64));
        let e = root(-1, &x, &w(-1, &x, 300), 1500).coefficients(4).unwrap();
        assert!(c[1..].iter().zip(&e).all(|(c, e)| compare(e, &boxed(c)) == Verdict::Contained));
    }
    // a c_2 that lacks 6000 bits at first: the goal is doubled, not raised a little hundreds of times
    let (m, e) = exp_int(-2, 6100).mul_2exp(1).neg().rounded(6000).mid();
    let x = CBall::real(Ball::exact(m, e));
    let work = |prec| {
        let mut n = 0u64;
        taylor(-1, &x, 3, prec, &mut || { n += 1; false }).unwrap();
        n
    };
    work(7000);
    let (low, high) = (work(53), work(7000));
    assert!(low <= 8 * high, "{low} {high}");
}

/// The change of W' over a small ball is |W''| r to first order; real balls are bounded by the values at their ends.
#[test]
fn derivatives_over_balls_are_narrow() {
    let mut r = Rng(17);
    for _ in 0..200 {
        let (k, x, y) = (r.branch(), r.wide(6.0), r.wide(6.0));
        let c = z(x, y);
        let rad = x.abs().min(y.abs()) * 2f64.powi(-30);
        let b = CBall::new(with_radius(&c.re, rad), with_radius(&c.im, rad));
        let (d, e) = (derivative(k, &b, 100, &mut never).unwrap(), taylor(k, &c, 3, 60, &mut never).unwrap());
        let second = 2.0 * e[2].re.to_f64_approx().hypot(e[2].im.to_f64_approx());
        let got = d.re.rad_f64_approx().max(d.im.rad_f64_approx());
        assert!(got <= 1.1 * second * rad * 2f64.sqrt(), "{k} {x} {y}: {got} {}", second * rad);
    }
    let real = |c: f64, r: f64| CBall::real(with_radius(&z(c, 0.0).re, r));
    let f = |k, c, r| derivative(k, &real(c, r), 60, &mut never).unwrap().re;
    let is = |b: &Ball, l: f64, u: f64| {
        let (a, r) = (b.to_f64_approx(), b.rad_f64_approx());
        assert!((a - r - l).abs() < 1e-3 * l.abs() && (a + r - u).abs() < 1e-3 * u.abs(), "{b} for {l} .. {u}");
    };
    // W' at the ends: e^-W / (1 + W)
    let at = |k, x| { let w = real_f64(k, x, &mut never).unwrap(); (-w).exp() / (1.0 + w) };
    for (c, r) in [(1.0, 0.5), (1.0, 0.3), (1.0, 0.01), (0.0, 0.25), (0.0, 1e-30), (100.0, 99.0)] {
        is(&f(0, c, r), at(0, c + r), at(0, c - r));
    }
    // W_-1' has its largest value -e^2 at -2 e^-2 = -0.2707
    let top = -std::f64::consts::E.powi(2);
    is(&f(-1, -0.27, 0.0625), at(-1, -0.27 - 0.0625).min(at(-1, -0.27 + 0.0625)), top);
    is(&f(-1, -0.33, 0.03125), at(-1, -0.33 - 0.03125), at(-1, -0.33 + 0.03125));
    is(&f(-1, -0.1, 0.0625), at(-1, -0.1 + 0.0625), at(-1, -0.1 - 0.0625));
    // a complex ball around 0
    let tiny = Ball::zero().add_error(Mag::pow2(-100));
    let d = derivative(0, &CBall::new(tiny.clone(), tiny), 200, &mut never).unwrap();
    assert!(d.re.contains(&Ball::one()) && d.im.contains_zero() && d.re.rad().max(d.im.rad()).le_pow2(-97), "{d}");
}

#[test]
fn far_out() {
    for e in either(&[1i64 << 35], &[900, 5000, 1 << 20, 1 << 35]) {
        for k in either(&[0, -1, 1, i64::MIN], &[0, -1, 1, 7, i64::MIN, i64::MAX]) {
            for s in [e, -e] {
                for (a, b) in [(1, 0), (-1, 0), (-3, 1), (1, -1), (0, 1)] {
                    verify(k, &CBall::new(exact(a, s), exact(b, s)), 80);
                }
            }
        }
    }
}

/// The digits 29971 to 30000 of W_0(1) after the point, from mpmath at 30050 digits (tools/omega.py), confirmed there
/// by w e^w = 1; complex values, and one next to -1/e, by the overlap of two precisions.
#[test]
fn a_hundred_thousand_bits() {
    let real = w(0, &z(1.0, 0.0), 100_000);
    assert!(tight(&real, 100_000) && real.im.is_exact());
    let (m, e) = real.re.mid();
    let ten = |n: u64| (0..n).fold(BigInt::from(1), |p, _| p * BigInt::from(10));
    let block = ten(300);
    let digits: BigInt = ((0..100).fold(m, |p, _| p * &block) >> (-e) as u64) % ten(30);
    assert_eq!(digits.to_string().trim_start_matches('0'), OMEGA_DIGITS.trim_start_matches('0'));
    if times(1) > 1 {
        let x = z(-0.75, 0.5);
        let v = w(-1, &x, 100_000);
        assert!(tight(&v, 100_000) && w(-1, &x, 50_000).overlaps(&v));
        // next to the branch point more bits are needed than are given back
        let near = w(-1, &CBall::real(minus_inverse_e(700).add(&exact(1, -600), 5000)), 100_000);
        assert!(tight(&near, 100_000));
    }
}
const OMEGA_DIGITS: &str = "756961632295432393692276256566";

/// An end of the ball, or a point between.
fn sample(r: &mut Rng, b: &Ball) -> Ball {
    let end = |(m, e): (BigInt, i64)| Ball::exact(m, e);
    let (l, u) = (end(b.lower()), end(b.upper()));
    match r.next() % 4 {
        0 => l,
        1 => u,
        _ => end(l.add(&u.sub(&l, 4000).mul(&exact((r.next() >> 40) as i64, -24), 4000), 4000).mid()),
    }
}

/// Whether the value, the derivative and the coefficients at p are proved to lie in the balls; false: undecided.
fn holds(k: i64, p: &CBall, v: &CBall, d: &CBall, c: Option<&Vec<CBall>>, bits: u64) -> bool {
    let q = root(k, p, &w(k, p, 150), bits);
    let e = q.coefficients(3).unwrap();
    let mut all = vec![q.is_in(&boxed(v)), compare(&e[0], &boxed(d))];
    all.extend(c.iter().flat_map(|c| c[1..].iter()).zip(&e).map(|(c, e)| compare(e, &boxed(c))));
    assert!(!all.contains(&Verdict::Outside), "{all:?}: W_{k} at {p}, {v}, {d}");
    all.iter().all(|v| *v == Verdict::Contained)
}

#[test]
fn wide_balls_hold_the_values_at_their_points() {
    let mut r = Rng(3);
    let (mut good, mut refused) = (0, 0);
    let n = times(25);
    for _ in 0..n {
        let (k, (x, y)) = (r.branch(), r.z());
        if x.abs().max(y.abs()) < 1e-250 {
            continue;
        }
        let size = x.abs().max(y.abs()) * (-r.unit() * r.unit() * 60.0).exp2();
        let real = y == 0.0 && r.next() % 4 != 0;
        let (c, s, t) = (z(x, y), size * r.unit(), size * r.unit());
        let b = CBall::new(with_radius(&c.re, s), if real { Ball::zero() } else { with_radius(&c.im, t) });
        match lambertw(k, &b, 60, &mut never) {
            Ok(v) => {
                good += 1;
                assert!(v.re.is_finite() && v.im.is_finite());
                let d = derivative(k, &b, 60, &mut never).unwrap();
                let c = taylor(k, &b, 4, 60, &mut never);
                for _ in 0..4 {
                    let p = CBall::new(sample(&mut r, &b.re), sample(&mut r, &b.im));
                    if !holds(k, &p, &v, &d, c.as_ref().ok(), 300) {
                        assert!(holds(k, &p, &v, &d, c.as_ref().ok(), 3000), "undecided: W_{k} at {p} in {b}");
                    }
                }
            }
            Err(Error::Undetermined) => {
                refused += 1;
                // only a ball that meets the closed cut
                assert!(b.im.contains_zero() && !b.re.is_positive(), "{k} {b}");
            }
            Err(e) => panic!("{e:?} for {k} {b}"),
        }
    }
    assert!(good > n / 2 && refused >= n / 40, "{good} {refused}");
}

#[test]
fn known_values() {
    // balls of radius 2^-300 around numbers that are no dyadic ones
    let real = |b: Ball| CBall::real(b.add_error(Mag::pow2(-300)));
    let half_ln2 = sagebrush_ball::ln2(400).mul_2exp(-1).neg();
    let half_pi = sagebrush_ball::pi(400).mul_2exp(-1);
    let e = Ball::one().exp(400).unwrap();
    let narrow = |b: &Ball| b.rad().le_pow2(-290);
    for (k, x, v) in [(0, e, Ball::one()), (0, half_ln2.clone(), half_ln2.mul_2exp(1)), (-1, half_ln2.clone(), half_ln2.mul_2exp(2))] {
        let y = w(k, &real(x), 400);
        assert!(y.im.is_exact() && y.im.contains_zero() && narrow(&y.re) && y.re.contains(&v), "{k} {y}");
    }
    // on the cut, the limit from above: W_0(-pi/2) = i pi/2, W_-1(-pi/2) = -i pi/2
    for (k, v) in [(0, half_pi.clone()), (-1, half_pi.neg())] {
        let y = w(k, &real(half_pi.neg()), 400);
        assert!(narrow(&y.re) && narrow(&y.im) && y.re.contains_zero() && y.im.contains(&v), "{k} {y}");
    }
}

#[test]
fn the_check_refuses_broken_balls() {
    let mut r = Rng(12);
    let mut seen = 0;
    let n = times(8);
    for _ in 0..n {
        let (k, x, y) = (r.branch(), r.wide(10.0), r.wide(10.0));
        let c = z(x, y);
        let rad = x.abs().min(y.abs()) * 2f64.powi(-20);
        let b = CBall::new(with_radius(&c.re, rad), with_radius(&c.im, rad));
        let v = w(k, &b, 100);
        let q = |k, p: &CBall| root(k, p, &w(k, p, 150), 300);
        let end = |b: &Ball, up: bool| { let (m, e) = if up { b.upper() } else { b.lower() }; Ball::exact(m, e) };
        let corners = [(true, true), (true, false), (false, true), (false, false)].map(|(s, t)| CBall::new(end(&b.re, s), end(&b.im, t)));
        // the radius divided by 10: a corner of the ball is outside
        let cut = |b: &Ball| { let (m, e) = b.mid(); Ball::with_radius(m, e, b.rad().div_u64(10)) };
        let small = boxed(&CBall::new(cut(&v.re), cut(&v.im)));
        assert!(corners.iter().all(|p| q(k, p).is_in(&boxed(&v)) == Verdict::Contained));
        assert!(corners.iter().any(|p| q(k, p).is_in(&small) == Verdict::Outside), "{k} {b}");
        // the value of a neighbouring branch
        if let Some(j) = k.checked_add(1) {
            let other = w(j, &b, 100);
            assert_eq!(q(k, &c).is_in(&boxed(&other)), Verdict::Outside);
            assert_eq!(lambertw_check::root(k, &point(&c), &point(&w(j, &c, 150)), 300).err(), Some(Verdict::OtherBranch));
            seen += 1;
        }
    }
    assert!(seen > n * 7 / 8);
}

#[test]
fn narrow_balls_stay_narrow() {
    // the change of W over the ball is |W'| r to first order: at most 10% more is given
    let mut r = Rng(9);
    for _ in 0..400 {
        let (k, x, y) = (r.branch(), r.wide(10.0), r.wide(10.0));
        let c = z(x, y);
        let rad = x.abs().min(y.abs()) * 2f64.powi(-30);
        let b = CBall::new(with_radius(&c.re, rad), with_radius(&c.im, rad));
        let (v, d) = (w(k, &b, 200), derivative(k, &c, 60, &mut never).unwrap());
        let d = d.re.to_f64_approx().hypot(d.im.to_f64_approx());
        let got = v.re.rad_f64_approx().max(v.im.rad_f64_approx());
        assert!(got <= 1.1 * d * rad * 2f64.sqrt() && got >= 0.5 * d * rad, "{k} {x} {y}: {got} {}", d * rad);
    }
}

#[test]
fn where_a_ball_may_lie() {
    let b = |a: f64, r: f64, c: f64, s: f64| CBall::new(with_radius(&z(a, 0.0).re, r), with_radius(&z(c, 0.0).re, s));
    let f = |k, x: &CBall| lambertw(k, x, 60, &mut never).map(|_| ());
    let no = Err(Error::Undetermined);
    // straddles the cut (-oo, 0)
    let x = b(-2.0, 0.5, 0.0, 0.25);
    assert_eq!([-3, -1, 0, 1, 3].map(|k| f(k, &x)), [no; 5]);
    // between -1/e and 0 only branch 0 has no cut
    let x = b(-0.2, 0.1, 0.0, 0.25);
    assert_eq!([-3, -1, 0, 1, 3].map(|k| f(k, &x)), [no, no, Ok(()), no, no]);
    for k in [-3, -1, 0, 1, 3] {
        // touches the axis from above: the limit from above belongs to it
        assert_eq!(f(k, &b(-2.0, 0.5, 0.25, 0.25)), Ok(()));
        assert_eq!(f(k, &b(-0.2, 0.1, 0.25, 0.25)), Ok(()));
        // from below: the point on the cut belongs to the other side
        assert_eq!(f(k, &b(-2.0, 0.5, -0.25, 0.25)), no);
        assert_eq!(f(k, &b(-0.2, 0.1, -0.25, 0.25)), if k == 0 { Ok(()) } else { no });
        // strictly below
        assert_eq!(f(k, &b(-2.0, 0.5, -0.5, 0.25)), Ok(()));
    }
    // the branch point -1/e: singular from above for 0 and -1 alone
    for x in [b(-0.4, 0.1, 0.0, 0.0), b(-0.4, 0.1, 0.25, 0.25)] {
        assert_eq!([-3, -1, 0, 1, 3].map(|k| f(k, &x)), [Ok(()), no, no, Ok(()), Ok(())]);
    }
    // 0: singular for every branch but 0
    for x in [b(0.0, 0.1, 0.0, 0.0), b(0.1, 0.1, 0.5, 0.5), b(0.0, 0.1, 0.0, 0.1)] {
        assert_eq!([-3, -1, 0, 1, 3].map(|k| f(k, &x)), [no, no, Ok(()), no, no]);
    }
    // real balls that end at 0, or begin there
    for x in [b(-0.125, 0.125, 0.0, 0.0), b(0.125, 0.125, 0.0, 0.0)] {
        for k in [-3, -1, 1, 3] {
            assert_eq!(f(k, &x), no);
            assert_eq!(derivative(k, &x, 60, &mut never).err(), Some(Error::Undetermined));
            assert_eq!(taylor(k, &x, 3, 60, &mut never).err(), Some(Error::Undetermined));
        }
        assert_eq!(f(0, &x), Ok(()));
    }
    // flat balls around 0: the value changes fastest towards -1/e
    for r in [0.05, 0.2, 0.249] {
        let v = w(0, &b(0.0, r, 0.0, 1e-3), 60);
        for (x, y) in [(-r, 0.0), (-r, 1e-3), (r, -1e-3)] {
            let p = z(x, y);
            assert_eq!(root(0, &p, &w(0, &p, 100), 200).is_in(&boxed(&v)), Verdict::Contained, "{r}");
        }
    }
    let v = w(0, &b(0.0, 0.1, 0.0, 0.0), 60);
    assert!(v.im.is_exact() && v.re.contains(&w(0, &z(-0.1, 0.0), 60).re) && v.re.rad_f64_approx() < 0.112);
}

#[test]
fn derivatives_and_coefficients() {
    let mut r = Rng(4);
    for i in 0..times(20) {
        let (k, (x, y)) = (r.branch(), r.z());
        if x.abs().max(y.abs()) < 1e-300 {
            continue;
        }
        let prec = [53, 90, 300][i % 3];
        let x = z(x, y);
        let n = 1 + (r.next() % 12) as usize;
        let c = taylor(k, &x, n + 1, prec, &mut never).unwrap();
        let d = derivative(k, &x, prec, &mut never).unwrap();
        assert!(tight(&d, prec) && c.iter().all(|c| tight(c, prec)) && c.len() == n + 1);
        // (tiny parts beside large ones need many bits; most points don't)
        let done = [700, 6000].iter().any(|&bits| {
            let q = root(k, &x, &w(k, &x, 300), bits);
            let e = q.coefficients(n).unwrap();
            let mut all = vec![q.is_in(&boxed(&c[0])), compare(&e[0], &boxed(&d))];
            all.extend(e.iter().zip(&c[1..]).map(|(e, c)| compare(e, &boxed(c))));
            assert!(!all.contains(&Verdict::Outside), "{all:?}: W_{k} at {x}");
            all.iter().all(|v| *v == Verdict::Contained)
        });
        assert!(done, "undecided: W_{k} at {x}");
    }
    // at 0: (-n)^(n-1) / n!
    let c = taylor(0, &CBall::zero(), 30, 80, &mut never).unwrap();
    assert!(c[0].re.is_exact() && c[0].re.contains_zero());
    let mut factorial = Ball::one();
    for n in 1..30i64 {
        factorial = factorial.mul_i64(n, 500);
        let v = exact(-n, 0).pow_i64(n - 1, 500).unwrap().div(&factorial, 400).unwrap();
        let c = &c[n as usize];
        assert!(c.re.contains(&v) && c.im.is_exact() && tight(c, 80), "{n}");
    }
    let d = derivative(0, &CBall::zero(), 80, &mut never).unwrap();
    assert!(d.re.contains(&Ball::one()) && d.re.is_exact());
    // many terms: the series at 1 added up at 1.25 is W_0(1.25); the radius of convergence is 1 + 1/e
    let c = taylor(0, &z(1.0, 0.0), 300, 200, &mut never).unwrap();
    let s = c.iter().rev().fold(Ball::zero(), |s, c| s.mul_2exp(-2).add(&c.re, 260));
    assert!(s.add_error(Mag::pow2(-200)).contains(&w(0, &z(1.25, 0.0), 230).re));
    // next to the branch point
    let x = CBall::real(minus_inverse_e(300).add(&exact(1, -200), 1000));
    let d = derivative(-1, &x, 100, &mut never).unwrap();
    assert!(tight(&d, 100));
    let q = root(-1, &x, &w(-1, &x, 100), 1500);
    assert_eq!(compare(&q.coefficients(1).unwrap()[0], &boxed(&d)), Verdict::Contained);
}

#[test]
fn errors() {
    let one = z(1.0, 0.0);
    let f = |k, x: &CBall, p| lambertw(k, x, p, &mut never).map(|_| ());
    let bad = Err(Error::Precision);
    assert_eq!([0, 52, 53, 100_001, u64::MAX].map(|p| f(0, &one, p)), [bad, bad, Ok(()), bad, bad]);
    assert_eq!(f(0, &CBall::real(Ball::indeterminate()), 60), Err(Error::NotFinite));
    assert_eq!(f(0, &CBall::new(Ball::one(), Ball::indeterminate()), 60), Err(Error::NotFinite));
    for k in [i64::MIN, -1, 1] {
        assert_eq!(f(k, &CBall::zero(), 60), Err(Error::Pole));
        assert_eq!(derivative(k, &CBall::zero(), 60, &mut never).err(), Some(Error::Pole));
        assert_eq!(taylor(k, &CBall::zero(), 3, 60, &mut never).err(), Some(Error::Pole));
    }
    for (e, ok) in [(MAX_EXPONENT - 1, true), (MAX_EXPONENT, false), (-MAX_EXPONENT - 1, true), (-MAX_EXPONENT - 2, false)] {
        assert_eq!(f(0, &CBall::real(exact(1, e)), 60).is_ok(), ok, "{e}");
        assert_eq!(f(2, &CBall::new(Ball::one(), exact(1, e)), 60).is_ok(), ok, "{e}");
        let wide = CBall::real(Ball::one().add_error(Mag::pow2(e)));
        assert_eq!(f(0, &wide, 60) == Err(Error::Range), e == MAX_EXPONENT, "{e}");
    }
    // closer to -1/e than the working precision reaches; the same point is an ordinary one for the other branches
    let near = CBall::real(minus_inverse_e(111_990));
    for k in either(&[0, 1, 2], &[-1, 0, 1, 2, i64::MIN]) {
        assert_eq!(f(k, &near, 60), if k == 0 || k == -1 { Err(Error::PrecisionLimit) } else { Ok(()) }, "{k}");
    }
    // the last numbers inside the range, and the first outside: 64 ones, 2^e (1 - 2^-64)
    for (e, ok) in [(MAX_EXPONENT, true), (MAX_EXPONENT + 1, false), (-MAX_EXPONENT, true), (-MAX_EXPONENT - 1, false)] {
        let m = (BigInt::from(1) << 64u64) - BigInt::from(1);
        assert_eq!(f(0, &CBall::real(Ball::exact(m, e - 64)), 60).is_ok(), ok, "{e}");
    }
    // (a number of terms that is accepted gets as far as the first question)
    let count = |n| taylor(0, &one, n, 53, &mut || true).err();
    assert_eq!([0, 1, MAX_TERMS, MAX_TERMS + 1].map(count), [Some(Error::Terms), Some(Error::Cancelled), Some(Error::Cancelled), Some(Error::Terms)]);
    let n = either(&[60], &[MAX_TERMS])[0];
    assert_eq!(taylor(0, &one, n, 53, &mut never).map(|c| c.len()), Ok(n));
    // c_j is about 2^(j 2^36): beyond 2^(2^40) from j = 17 on
    assert_eq!(taylor(1, &CBall::real(exact(1, -MAX_EXPONENT)), 20, 53, &mut never).err(), Some(Error::Range));
}

#[test]
fn long_centres() {
    // 300000 bits: more than are ever multiplied; cut to a ball first
    let m: BigInt = (BigInt::from(1) << 300_000u64) + BigInt::from(1);
    let x = Ball::exact(m, -300_000);
    let v = w(0, &CBall::real(x.clone()), 100);
    assert!(tight(&v, 100) && v.re.overlaps(&w(0, &z(1.0, 0.0), 200).re));
    assert!(lambertw(3, &CBall::new(x.clone(), x), 100, &mut never).is_ok());
}

#[test]
fn stop() {
    // the number of questions grows with the work, and a yes at any of them ends the call
    let x = z(-0.75, 0.5);
    // (the constants are kept: a first call, so that every later one asks the same questions)
    w(2, &x, 2000);
    let count = |prec| {
        let mut n = 0u64;
        lambertw(2, &x, prec, &mut || { n += 1; false }).unwrap();
        n
    };
    let (small, large) = (count(2000), count(60_000));
    assert!(small >= 100 && large >= 300, "{small} {large}");
    for at in (0..small).step_by(7) {
        let mut n = 0u64;
        let r = lambertw(2, &x, 2000, &mut || { n += 1; n > at });
        assert_eq!(r.err(), Some(Error::Cancelled));
        assert_eq!(n, at + 1, "asked again after a yes");
    }
    let mut n = 0u64;
    taylor(0, &x, 100, 60, &mut || { n += 1; false }).unwrap();
    // two sums of up to 98 products for each coefficient
    assert!(n >= 99 * 98);
    for at in [0, 3, 50, 5000, 9000] {
        let mut m = 0u64;
        assert_eq!(taylor(0, &x, 100, 60, &mut || { m += 1; m > at }).err(), Some(Error::Cancelled));
    }
    assert_eq!(derivative(0, &x, 60, &mut || true).err(), Some(Error::Cancelled));
    // next to -1/e, where 1 + e z is computed first: a yes at every question
    let near = CBall::real(minus_inverse_e(900).add(&exact(1, -800), 2000));
    w(-1, &near, 60);
    let mut n = 0u64;
    lambertw(-1, &near, 60, &mut || { n += 1; false }).unwrap();
    for at in 0..n {
        let mut m = 0u64;
        assert_eq!(lambertw(-1, &near, 60, &mut || { m += 1; m > at }).err(), Some(Error::Cancelled), "{at} of {n}");
    }
    // balls: each question of W and W' over one
    let wide = CBall::new(with_radius(&near.re, 0.0).sub(&exact(1, -4), 2000).add_error(Mag::pow2(-5)), exact(1, -4).add_error(Mag::pow2(-5)));
    for real in [false, true] {
        let b = if real { CBall::real(z(-0.25, 0.0).re.add_error(Mag::pow2(-5))) } else { wide.clone() };
        derivative(-1, &b, 60, &mut never).unwrap();
        let mut n = 0u64;
        derivative(-1, &b, 60, &mut || { n += 1; false }).unwrap();
        for at in 0..n {
            let mut m = 0u64;
            assert_eq!(derivative(-1, &b, 60, &mut || { m += 1; m > at }).err(), Some(Error::Cancelled), "{at} of {n}");
        }
    }
    // the longest wait between two questions, with the constants computed afresh
    std::thread::spawn(move || {
        let (mut last, mut longest) = (std::time::Instant::now(), std::time::Duration::ZERO);
        lambertw(2, &x, 60_000, &mut || {
            longest = longest.max(last.elapsed());
            last = std::time::Instant::now();
            false
        })
        .unwrap();
        // (8 ms were measured; a loaded machine can take the processor away for much longer)
        assert!(longest.as_secs() < 5, "{longest:?}");
    })
    .join()
    .unwrap();
}

/// Balls beside the real axis with -1/4 near their edge, where W_0 is steep: their radius lies along the axis, as the change of W does.
#[test]
fn balls_near_a_quarter_hold_the_values_at_their_ends() {
    let y = Ball::from_i64(1).mul_2exp(-60);
    let x = |v: f64| Ball::from_f64_exact(v).unwrap();
    for (a, b) in [(-0.249, -0.231), (-0.2499, -0.2301), (-0.249, -0.24)] {
        let v = w(0, &CBall::new(Ball::hull(&x(a), &x(b)), y.clone()), 60);
        for end in [a, b] {
            let p = verify(0, &CBall::new(x(end), y.clone()), 60);
            assert!(v.overlaps(&p), "{end}: {p} is not in {v}");
        }
    }
}
