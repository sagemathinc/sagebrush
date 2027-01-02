//! Special values, refusals, identities, balls.
use sagebrush_ball::{pi, Ball, CBall, Mag};
use sf_carlson::*;
use std::f64::consts::PI;

fn b(x: f64) -> Ball {
    Ball::from_f64_exact(x).unwrap()
}
fn wide(x: f64, r: f64) -> Ball {
    let (m, e) = b(x).mid();
    Ball::with_radius(m, e, b(r).upper_abs())
}
fn cb(x: f64, y: f64) -> CBall {
    CBall::new(b(x), b(y))
}
fn v(r: Result<Val, Error>) -> f64 {
    r.unwrap().value
}
const INF: f64 = f64::INFINITY;

#[test]
fn known_values() {
    assert_eq!(v(rc(0.0, 0.0625)), 2.0 * PI);
    // 4/3 ln 2, ln(3)/4 and 3/4 pi (artanh 3/5 = ln 2, artanh 1/2 = ln(3)/2)
    assert_eq!(v(rc(1.5625, 1.0)), 0.924196240746593745890);
    assert_eq!(v(rc(1.0, -3.0)), 0.274653072167027422849);
    assert_eq!(v(rf(0.0, 1.0, 3.0)), 1.171420084146769858926); // (mpmath)
    assert_eq!(v(rg(0.0, 9.0, 9.0)), 0.75 * PI);
    for x in [4.0, 1e-300, 1e300, 5e-324, f64::MAX] {
        // f(x, x, x) = x^(-1/2), x^(-1/2), x^(1/2)
        assert!((v(rf(x, x, x)) * x.sqrt() - 1.0).abs() < 3e-16);
        assert!((v(rc(x, x)) * x.sqrt() - 1.0).abs() < 3e-16);
        assert!((v(rg(x, x, x)) / x.sqrt() - 1.0).abs() < 3e-16);
        // (sqrt of the largest double is within 2^-55 ulp of a tie: nearest is not promised there)
        if x < f64::MAX {
            assert_eq!(v(rg(0.0, x, 0.0)), x.sqrt() / 2.0);
        }
    }
    assert_eq!(v(rj(4.0, 4.0, 4.0, 4.0)), 0.125);
    assert_eq!(v(rd(4.0, 4.0, 4.0)), 0.125);
}

#[test]
fn refusals() {
    use Error::*;
    let n = f64::NAN;
    for z in [0.0, -0.0] {
        assert_eq!(rf(z, 1.0, -z), Err(TwoZeros));
        assert_eq!(rd(z, z, 1.0), Err(TwoZeros));
        assert_eq!(rj(1.0, z, z, 1.0), Err(TwoZeros));
        assert_eq!(rf(z, INF, z), Err(TwoZeros));
        assert_eq!(rc(1.0, z), Err(Pole));
        assert_eq!(rd(1.0, 2.0, z), Err(Pole));
        assert_eq!(rj(1.0, 2.0, 3.0, z), Err(Pole));
        assert_eq!(rf(z, 1.0, 2.0), rf(0.0, 1.0, 2.0));
        assert_eq!(rg(z, z, z), Ok(Val { value: 0.0, err: 0.0 }));
        // on the cut, whatever the sign of the imaginary zero
        let c = C64::new(-1.0, z);
        let i = C64::new(0.0, 1.0);
        assert_eq!(rf_c(c, i, i), Err(OnCut));
        assert_eq!(rd_c(i, i, c), Err(OnCut));
        assert_eq!(rg_c(i, c, i), Err(OnCut));
        assert_eq!(rc_c(c, i), Err(OnCut));
        assert_eq!(rj_c(c, i, i, i), Err(OnCut));
        assert_eq!(rj_c(i, i, 1.0.into(), c), Err(OnCut));
        assert_eq!(rc_c(i, C64::new(z, z)), Err(Pole));
        assert_eq!(rj_c(i, i, i, C64::new(z, z)), Err(Pole));
        assert_eq!(rf_c(C64::new(z, z), C64::new(-z, z), i), Err(TwoZeros));
        assert_eq!(rj_c(1.0.into(), 2.0.into(), 3.0.into(), c).unwrap().value.re, v(rj(1.0, 2.0, 3.0, -1.0)));
    }
    assert_eq!(rf(-1.0, 1.0, 1.0), Err(OnCut));
    assert_eq!(rf(-5e-324, 1.0, 1.0), Err(OnCut));
    assert_eq!(rc(-1.0, 1.0), Err(OnCut));
    assert_eq!(rd(1.0, 1.0, -1.0), Err(OnCut));
    assert_eq!(rg(1.0, 1.0, -1.0), Err(OnCut));
    for r in [rf(n, 1.0, 1.0), rc(1.0, n), rd(1.0, n, 1.0), rj(1.0, 1.0, 1.0, n), rg(n, 0.0, 0.0), ellip_f(n, 0.5), ellip_e(1.0, n), ellip_pi(INF, 1.0, 0.5)] {
        assert_eq!(r, Err(NotFinite));
    }
    assert_eq!(rf_c(C64::new(INF, 1.0), 1.0.into(), 1.0.into()), Err(NotFinite));
    // RJ outside Carlson's conditions
    assert_eq!(rj_c(C64::new(-1.0, 1.0), C64::new(-2.0, 1.0), 1.0.into(), C64::new(-1.0, -0.5)), Err(Undetermined));
    // Legendre
    assert_eq!(ellip_f(1.0, 2.0), Err(Domain));
    assert_eq!(ellip_e(2.0, 1.5), Err(Domain));
    assert_eq!(ellip_f(2.0, 1.0), Err(Divergent));
    assert_eq!(ellip_pi(1.0, 2.0, 0.5), Err(Divergent));
    assert_eq!(ellip_pi(0.5, -2.0, 1.0), Err(Divergent));
}

#[test]
fn infinite_arguments() {
    for r in [rf(INF, 1.0, 0.0), rc(INF, 1.0), rc(1.0, INF), rc(1.0, -INF), rd(1.0, INF, 1.0), rj(1.0, 2.0, 3.0, INF), rj(1.0, 2.0, 3.0, -INF), rc(0.0, -3.0)] {
        assert_eq!(r, Ok(Val { value: 0.0, err: 0.0 }));
    }
    assert_eq!(v(rg(1.0, INF, 0.0)), INF);
}

#[test]
fn extreme_sizes() {
    // far outside the fast path: RF(tiny, 1, 1) -> pi/2, RC and RF of 1e-300 and 1e300 against the ball result
    assert_eq!(v(rf(5e-324, 1.0, 1.0)), PI / 2.0);
    let r = rf(1e-300, 1e300, 1e300).unwrap();
    assert!((r.value / (PI / 2.0 * 1e-150) - 1.0).abs() < 3e-16);
    // overflow and underflow of the result
    let r = rj(1e-210, 1e-210, 1e-210, 1e-210).unwrap();
    assert_eq!((r.value, r.err), (INF, INF));
    let r = rj(1.0, 1.0, 2.0, 5e-324).unwrap();
    // (grows like log(1/p), and like p^(-1/2) at x = 0)
    assert!(r.value > 500.0 && r.value < 1500.0);
    let r = rj(0.0, 1.0, 2.0, 5e-324).unwrap();
    assert!(r.value > 1e161 && r.value < 1e163);
    let r = rd(1e250, 1e250, 1e250).unwrap();
    assert!(r.value == 0.0 && r.err == 5e-324, "{r:?}");
    let r = rj(1e214, 2e214, 1e214, 3e214).unwrap();
    assert!(r.value > 0.0 && r.value < 1e-308 && r.err <= 5e-324, "{r:?}");
    // the principal value overflows with its sign
    let r = rj(1e-220, 2e-220, 3e-220, -1e-219).unwrap();
    assert_eq!(r.value, -INF);
}

/// Each switch of the fast path: ratio 2^-300 to the largest, close to equal, results near 2^-960.
#[test]
fn both_sides_of_the_switch() {
    let small = 2f64.powi(-300);
    for s in [1.0, 1.9, 3.999, 4.0] {
        for t in [small * (1.0 - 1e-15), small, small * (1.0 + 1e-15), small * 4.0, small / 4.0] {
            for (r, w) in [
                (rf(s, t, 1.0), ball::rf(&b(s), &b(t), &b(1.0), 120)),
                (rd(s, 1.0, t), ball::rd(&b(s), &b(1.0), &b(t), 120)),
                (rj(s, 1.0, 1.0, t), ball::rj(&b(s), &b(1.0), &b(1.0), &b(t), 120)),
                (rj(s, 1.0, 1.0, -t), ball::rj(&b(s), &b(1.0), &b(1.0), &b(-t), 120)),
                (rc(t, s), ball::rc(&b(t), &b(s), 120)),
                (rg(t, s, t), ball::rg(&b(t), &b(s), &b(t), 120)),
            ] {
                let (r, w) = (r.unwrap(), w.unwrap());
                let d = b(r.value).sub(&w, 200).upper_abs();
                assert!(d <= b(r.err).upper_abs().add(w.rad().mul_2exp(1)), "{s} {t} {r:?}");
                assert!(r.err <= r.value.abs() * 1.12e-16);
            }
        }
    }
}

fn near(x: &Ball, y: &Ball, prec: i64) {
    assert!(x.overlaps(y), "{x} {y}");
    assert!(x.rel_accuracy_bits() >= prec && y.rel_accuracy_bits() >= prec);
}

/// Carlson 1995, eq. 49 to 54, and DLMF 19.21.1 (Legendre's relation).
#[test]
fn identities() {
    for prec in [60u64, 500, 10_000] {
        let p = prec + 40;
        let few = prec as i64 - 12;
        let add = |a: &Ball, c: &Ball| a.add(c, p);
        // lambda mu = x y exactly: x = 3, y = 5/2, lambda = 5/4, mu = 6
        let (x, y, l, m, q) = (b(3.0), b(2.5), b(1.25), b(6.0), b(0.75));
        let rf = |x: &Ball, y: &Ball, z: &Ball| ball::rf(x, y, z, prec).unwrap();
        let rc = |x: &Ball, y: &Ball| ball::rc(x, y, prec).unwrap();
        let rd = |x: &Ball, y: &Ball, z: &Ball| ball::rd(x, y, z, prec).unwrap();
        let rj = |x: &Ball, y: &Ball, z: &Ball, q: &Ball| ball::rj(x, y, z, q, prec).unwrap();
        let o = Ball::zero();
        near(&add(&rf(&add(&x, &l), &add(&y, &l), &l), &rf(&add(&x, &m), &add(&y, &m), &m)), &rf(&x, &y, &o), few);
        // (eq. 50: lambda mu = x^2, here 9/8 and 8)
        near(&add(&rc(&b(1.125), &b(4.125)), &rc(&b(8.0), &b(11.0))), &rc(&o, &x), few);
        let a = q.sqr(p).mul(&add(&add(&l, &m), &add(&x, &y)), p);
        let c = q.mul(&add(&q, &l), p).mul(&add(&q, &m), p);
        near(
            &add(&rj(&add(&x, &l), &add(&y, &l), &l, &add(&q, &l)), &rj(&add(&x, &m), &add(&y, &m), &m, &add(&q, &m))),
            &rj(&x, &y, &o, &q).sub(&rc(&a, &c).mul_i64(3, p), p),
            few,
        );
        let s = add(&add(&rd(&x, &y, &l), &rd(&y, &l, &x)), &rd(&l, &x, &y));
        near(&s, &b(3.0).div(&x.mul(&y, p).mul(&l, p).sqrt(p).unwrap(), p).unwrap(), few);
        let (z, z1, one) = (b(0.3125), b(1.3125), Ball::one());
        let leg = add(&rf(&o, &z1, &z).mul(&rd(&o, &z1, &one), p), &rd(&o, &z1, &z).mul(&rf(&o, &z1, &one), p));
        near(&leg, &pi(p).mul_i64(3, p).div(&z.mul_i64(2, p), p).unwrap(), few);
    }
}

#[test]
fn homogeneous_and_symmetric() {
    let v4 = [1.7, 0.3, 11.0, 2.9];
    let [x, y, z, p] = v4;
    let k = 2f64.powi(40);
    assert_eq!(v(rf(k * k * x, k * k * y, k * k * z)) * k, v(rf(z, x, y)));
    assert_eq!(v(rj(k * k * x, k * k * y, k * k * z, k * k * p)) * k * k * k, v(rj(y, z, x, p)));
    assert_eq!(v(rj(x, y, z, -p)), v(rj(z, x, y, -p)));
    assert_eq!(v(rg(x, y, z)), v(rg(z, y, x)));
    assert_eq!(v(rj(x, y, z, z)), v(rd(x, y, z)));
    let (a, c) = (C64::new(-3.0, 1.0), C64::new(0.5, -2.0));
    let conj = |z: C64| C64::new(z.re, -z.im);
    let (f, g) = (rf_c(a, c, 1.0.into()).unwrap().value, rf_c(conj(a), conj(c), 1.0.into()).unwrap().value);
    assert_eq!(f, conj(g));
    // closed under conjugation: exactly real, +0
    let f = rj_c(a, 1.0.into(), conj(a), 2.0.into()).unwrap();
    assert!(f.value.im.to_bits() == 0 && f.err_im == 0.0);
}

/// Every point of the box has its value in the result.
#[test]
fn balls_contain_their_points() {
    let h = [-1.0, -0.4, 0.0, 1.0];
    let r = 0.01;
    for (x, y, z, q) in [(0.0101, 2.0, 3.0, 0.5), (1.0, 1.0, 1.0, 1.0), (5.0, 0.2, 0.7, 40.0)] {
        let (bx, by, bz, bq) = (wide(x, r), wide(y, r), wide(z, r), wide(q, r));
        let f = ball::rf(&bx, &by, &bz, 80).unwrap();
        let d = ball::rd(&bx, &by, &bz, 80).unwrap();
        let g = ball::rg(&bx, &by, &bz, 80).unwrap();
        let j = ball::rj(&bx, &by, &bz, &bq, 80).unwrap();
        let k = ball::rj(&bx, &by, &bz, &bq.neg(), 80);
        let c = |x: &Ball, t: f64| CBall::new(x.clone(), wide(t, r));
        let cf = ball::rf_c(&c(&by, 1.0), &c(&by, -2.0), &c(&bz, 0.5), 80).unwrap();
        let cj = ball::rj_c(&c(&by, 1.0), &c(&by, 0.0), &c(&bz, 0.5), &c(&by, -1.0), 80).unwrap();
        for i in h {
            for l in h {
                // (0.0099 r: inside after rounding)
                let (x, y, z, q) = (b(x + i * 0.0099), b(y + l * 0.0099), b(z - i * 0.0099), b(q + l * 0.0099));
                assert!(f.contains(&ball::rf(&x, &y, &z, 60).unwrap()));
                assert!(d.contains(&ball::rd(&x, &y, &z, 60).unwrap()));
                assert!(g.contains(&ball::rg(&x, &y, &z, 60).unwrap()));
                assert!(j.contains(&ball::rj(&x, &y, &z, &q, 60).unwrap()));
                if let Ok(k) = &k {
                    assert!(k.contains(&ball::rj(&x, &y, &z, &q.neg(), 60).unwrap()));
                }
                let c = |x: &Ball, t: f64| CBall::new(x.clone(), b(t + l * 0.0099));
                assert!(cf.contains(&ball::rf_c(&c(&y, 1.0), &c(&y, -2.0), &c(&z, 0.5), 60).unwrap()));
                assert!(cj.contains(&ball::rj_c(&c(&y, 1.0), &c(&y, 0.0), &c(&z, 0.5), &c(&y, -1.0), 60).unwrap()));
            }
        }
        // the hull of the values at the ends: not wider than the ends ask
        let lo = ball::rf(&b(x + r), &b(y + r), &b(z + r), 80).unwrap();
        let hi = ball::rf(&b(x - r), &b(y - r), &b(z - r), 80).unwrap_or(lo.clone());
        assert!(Ball::hull(&lo, &hi).add_error(Mag::pow2(-30)).contains(&f) || x < 0.1);
    }
    let (f, e) = (ball::ellip_f(&wide(-4.0, r), &wide(0.5, r), 60).unwrap(), ball::ellip_e(&wide(0.0, r), &wide(0.5, r), 60).unwrap());
    let p = ball::ellip_pi(&wide(0.3, r), &wide(2.0, r), &wide(0.5, r), 60).unwrap();
    for i in h {
        for l in h {
            let (s, t) = (i * 0.0099, l * 0.0099);
            assert!(f.contains(&ball::ellip_f(&b(-4.0 + s), &b(0.5 + t), 60).unwrap()));
            assert!(e.contains(&ball::ellip_e(&b(s), &b(0.5 + t), 60).unwrap()));
            assert!(p.contains(&ball::ellip_pi(&b(0.3 - s), &b(2.0 + s), &b(0.5 + t), 60).unwrap()));
        }
    }
}

#[test]
fn balls_at_the_cut() {
    use Error::*;
    let (one, two) = (b(1.0), b(2.0));
    // [0, 2 r]: allowed; below 0: refused
    let touch = wide(0.25, 0.25);
    let across = wide(0.25, 0.26);
    assert!(ball::rf(&touch, &one, &two, 60).unwrap().contains(&ball::rf(&Ball::zero(), &one, &two, 60).unwrap()));
    assert_eq!(ball::rf(&across, &one, &two, 60).unwrap_err(), ReachesCut);
    assert_eq!(ball::rf(&touch, &touch, &two, 60).unwrap_err(), TwoZeros);
    assert_eq!(ball::rc(&one, &across, 60).unwrap_err(), ReachesCut);
    assert_eq!(ball::rc(&one, &touch, 60).unwrap_err(), ReachesCut);
    assert_eq!(ball::rj(&one, &one, &two, &across, 60).unwrap_err(), ReachesCut);
    assert_eq!(ball::rj(&touch, &one, &two, &b(-1.0), 60).unwrap_err(), ReachesCut);
    assert_eq!(ball::rf(&b(-1.0), &one, &two, 60).unwrap_err(), OnCut);
    let c = |re: Ball, im: Ball| CBall::new(re, im);
    let i = cb(0.0, 1.0);
    assert_eq!(ball::rf_c(&c(b(-1.0), wide(0.5, 0.5)), &i, &i, 60).unwrap_err(), ReachesCut);
    assert_eq!(ball::rf_c(&c(b(-1.0), wide(0.0, 0.5)), &i, &i, 60).unwrap_err(), ReachesCut);
    assert_eq!(ball::rc_c(&i, &c(b(-1.0), wide(0.0, 0.5)), 60).unwrap_err(), ReachesCut);
    assert!(ball::rf_c(&c(b(-1.0), wide(0.5, 0.25)), &i, &i, 60).is_ok());
    for prec in [0, 1, ball::PREC_MAX + 1, u64::MAX] {
        assert_eq!(ball::rf(&one, &one, &two, prec).unwrap_err(), Range);
    }
    assert_eq!(ball::rf(&one, &one, &one.mul_2exp(1 << 31), 60).unwrap_err(), Range);
    assert_eq!(ball::rf(&one, &one, &Ball::indeterminate(), 60).unwrap_err(), NotFinite);
    // hopelessly wide balls come back with an answer, at the largest precision too
    let w = CBall::new(wide(1.0, 0.999), wide(5.0, 4.999));
    for prec in [60, 10_000] {
        let _ = ball::rf_c(&w, &w, &i, prec);
        let _ = ball::rj_c(&w, &w, &i, &w, prec);
        let _ = ball::rg_c(&w, &w, &i, prec);
    }
    // Re p <= 0 on the whole ball, imaginary x: not in class A
    let c0 = CBall::new(wide(-0.25, 0.25), b(1.0));
    assert_eq!(ball::rj_c(&cb(0.0, -1.0), &cb(0.0, -2.0), &cb(0.0, -3.0), &c0, 60).unwrap_err(), Undetermined);
    // exponents near the limit
    let f = ball::rf(&one.mul_2exp(-(1 << 29)), &one, &one.mul_2exp(1 << 29), 60).unwrap();
    assert!(f.rel_accuracy_bits() >= 60);
}

/// dF/dphi = 1/sqrt(1 - m sin^2 phi), dE/dphi its inverse, by central differences at 600 bits.
#[test]
fn derivatives_of_legendre_forms() {
    let p = 600;
    let h = Ball::one().mul_2exp(-100);
    for (phi, m) in [(0.7, 0.9), (4.0, 0.3), (-20.0, -3.0), (0.3, 7.0)] {
        let (x, m) = (b(phi), b(m));
        let slope = |f: &dyn Fn(&Ball) -> Ball| f(&x.add(&h, p)).sub(&f(&x.sub(&h, p)), p).mul_2exp(99);
        let want = Ball::one().sub(&m.mul(&x.sin(p).unwrap().sqr(p), p), p).sqrt(p).unwrap();
        let e = slope(&|t| ball::ellip_e(t, &m, p).unwrap()).sub(&want, p);
        let f = slope(&|t| ball::ellip_f(t, &m, p).unwrap()).sub(&want.recip(p).unwrap(), p);
        assert!(e.upper_abs().le_pow2(-180) && f.upper_abs().le_pow2(-180), "{phi}: {e} {f}");
    }
}

#[test]
fn legendre_special() {
    assert_eq!(v(ellip_f(0.0, 5.0)), 0.0);
    assert_eq!(v(ellip_f(3.0, 0.0)), 3.0);
    assert_eq!(v(ellip_e(-3.0, 0.0)), -3.0);
    assert_eq!(v(ellip_f(1e-300, 0.5)), 1e-300);
    assert_eq!(v(ellip_f(5e-324, -1e300)), 5e-324);
    // E(phi|1) = 2k + sin r
    assert!((v(ellip_e(10.0, 1.0)) - 6.0 - (10.0 - 3.0 * PI).sin()).abs() < 2e-15);
    // huge phi: F(phi|m) = 2 K phi/pi to first order
    let (f, k) = (v(ellip_f(1e300, 0.5)), v(rf(0.0, 0.5, 1.0)));
    assert!((f / (2.0 * k / PI * 1e300) - 1.0).abs() < 1e-14);
    // the odd one: Pi past its pole is a principal value: Pi(n; phi|0) = atanh(sqrt(n-1) tan phi)/sqrt(n-1), past it acoth
    let t = 1.2f64.tan();
    let want = ((1.0 / t).atanh() * 1e15).round() / 1e15;
    assert!((v(ellip_pi(2.0, 1.2, 0.0)) - want).abs() < 1e-14);
    assert_eq!(ball::ellip_pi(&wide(2.0, 0.01), &b(1.2), &b(0.0), 60).unwrap_err(), Error::Undetermined);
}

#[test]
fn plain_double_doubles() {
    let (x, y) = (Dw::from_sum(1.0, 1e-20), Dw::from_f64(2.0));
    // DLMF 19.18.1: d RF/dx = -RD(y, z, x)/6: the low part of an argument counts
    let d = dw::rf(x, y, Dw::from_f64(3.0)).unwrap() - dw::rf(Dw::ONE, y, Dw::from_f64(3.0)).unwrap();
    assert!((d.to_f64() / (-v(rd(2.0, 3.0, 1.0)) / 6.0 * 1e-20) - 1.0).abs() < 1e-10);
    assert!(dw::rf(Dw::new(1.0, 1.0), y, y).is_none());
    assert!(dw::rf(Dw::from_f64(-1.0), y, y).is_none());
    assert!(dw::rf(Dw::from_f64(f64::NAN), y, y).is_none());
}

/// SciPy 1.18.1 as asked on Dec 24, 2026; the differences are in SPEC.md, "SciPy".
#[test]
fn scipy_special_values() {
    use sf_carlson::scipy::*;
    let n = f64::NAN;
    let same = |a: f64, b: f64| assert!(a.to_bits() == b.to_bits() || (a.is_nan() && b.is_nan()), "{a} {b}");
    for (a, w) in [
        (elliprf(0.0, 0.0, 1.0), INF), (elliprf(0.0, 0.0, 0.0), INF), (elliprf(INF, 1.0, 1.0), 0.0), (elliprf(0.0, 0.0, INF), 0.0),
        (elliprf(-1.0, 1.0, 1.0), n), (elliprf(-1.0, 1.0, INF), n), (elliprf(n, 0.0, 0.0), n), (elliprf(-0.0, 1.0, 3.0), 1.17142008414677),
        (elliprc(1.0, 0.0), n), (elliprc(0.0, 0.0), n), (elliprc(0.0, -1.0), 0.0), (elliprc(INF, 1.0), 0.0), (elliprc(1.0, -INF), 0.0),
        (elliprc(-1.0, 1.0), n), (elliprc(INF, 0.0), n),
        (elliprd(0.0, 0.0, 1.0), INF), (elliprd(1.0, 1.0, 0.0), INF), (elliprd(0.0, 1.0, 0.0), INF), (elliprd(1.0, 1.0, INF), 0.0),
        (elliprd(1.0, 1.0, -1.0), n), (elliprj(0.0, 0.0, 1.0, 1.0), INF), (elliprj(1.0, 1.0, 1.0, 0.0), n), (elliprj(0.0, 0.0, 1.0, 0.0), n), (elliprj(1.0, 2.0, INF, 0.0), 0.0), (elliprd(0.0, 0.0, INF), 0.0), (elliprj(1.0, 2.0, 3.0, -INF), 0.0),
        (elliprj(1.0, -1.0, 1.0, 1.0), n), (elliprg(0.0, 0.0, 0.0), 0.0), (elliprg(0.0, 0.0, 4.0), 1.0), (elliprg(INF, 0.0, 0.0), INF),
        (elliprg(-1.0, 1.0, 1.0), n), (ellipkinc(-0.0, 0.5), 0.0), (ellipkinc(2.0, 1.0), INF), (ellipkinc(1.0, 2.0), n), (ellipkinc(2.0, 1.5), n),
        (ellipkinc(-INF, 0.5), -INF), (ellipkinc(INF, 1.0), INF), (ellipkinc(1.0, -INF), 0.0), (ellipkinc(1.0, INF), n), (ellipkinc(INF, 2.0), n),
        (ellipeinc(INF, 0.5), INF), (ellipeinc(INF, -INF), INF), (ellipeinc(-INF, -INF), -INF), (ellipeinc(1.0, -INF), INF), (ellipeinc(1.0, INF), n), (ellipeinc(INF, 2.0), n),
        // where SPEC.md differs on purpose
        (elliprc(INF, -1.0), 0.0), (ellipkinc(-2.0, 1.0), -INF), (ellipeinc(-1.0, -INF), -INF),
    ] {
        same(a, w);
    }
    let z = |x: f64, y: f64| C64::new(x, y);
    let nan = |w: C64| assert!(w.re.is_nan() && w.im.is_nan());
    nan(elliprf_c(z(-1.0, -0.0), z(1.0, 0.0), z(0.0, 1.0)));
    nan(elliprc_c(z(0.0, 1.0), z(0.0, 0.0)));
    nan(elliprj_c(z(0.0, 0.0), z(0.0, 0.0), z(1.0, 0.0), z(0.0, 0.0)));
    nan(elliprj_c(z(-1.0, 1.0), z(-2.0, 1.0), z(1.0, 0.0), z(-1.0, -0.5)));
    assert_eq!(elliprd_c(z(0.0, 1.0), z(1.0, 0.0), z(0.0, 0.0)), z(INF, 0.0));
    assert_eq!(elliprf_c(z(0.0, 0.0), z(0.0, 0.0), z(1.0, 0.0)), z(INF, 0.0));
}

/// p far above x, y, z, where the duplication alone would need log4(p/x) steps.
#[test]
fn large_last_argument() {
    let t = std::time::Instant::now();
    for e in [7, 8, 9, 20, 60, 80, 100, 250, 299, 301, 1000] {
        let p = 2f64.powi(e);
        for (x, y, z) in [(1.0, 1.0, 1.0), (0.0, 0.3, 1.5), (0.5, 0.7, 1.9), (1e-60, 1.0, 1.0)] {
            // p RJ(x, y, z, p) + q RJ(x, y, z, q) with x = 0, p q = y z (DLMF 19.21.15); otherwise 200 bits against the double
            let w = ball::rj(&b(x), &b(y), &b(z), &b(p), 200).unwrap();
            let r = rj(x, y, z, p).unwrap();
            assert!(w.rel_accuracy_bits() >= 200);
            assert!(b(r.value).sub(&w, 300).upper_abs() <= b(r.err).upper_abs().add(w.rad().mul_2exp(1)), "{x} {y} {z} {p}");
            if x == 0.0 {
                let q = b(y).mul(&b(z), 300).mul_2exp(-e as i64);
                let s = w.mul_2exp(e as i64).add(&q.mul(&ball::rj(&b(x), &b(y), &b(z), &q, 200).unwrap(), 300), 300);
                near(&s, &ball::rf(&b(x), &b(y), &b(z), 200).unwrap().mul_i64(3, 300), 190);
            }
            // class B on both sides of the axis, and C
            for c in [cb(-p, 1.0), cb(0.5 * p, -p)] {
                let a = ball::rj_c(&cb(x, 0.0), &cb(y, 0.0), &cb(z, 0.0), &c, 100).unwrap();
                assert!(a.re.rel_accuracy_bits() >= 100 && a.im.rel_accuracy_bits() >= 100);
            }
        }
    }
    // the largest exponents, and Pi with an enormous n
    let big = Ball::one().mul_2exp(1 << 29);
    assert!(ball::rj(&b(1.0), &b(2.0), &b(3.0), &big, 2000).is_ok());
    assert!(ball::rj_c(&cb(-1.0, 1.0), &cb(-1.0, -1.0), &cb(3.0, 0.0), &CBall::new(big.neg(), big.clone()), 1000).is_ok());
    let v = ellip_pi_plus(f64::MAX, 84.0, -0.13537633683890182).unwrap();
    assert!(v.value > 0.0 && v.value < 1e-150);
    assert!(t.elapsed().as_secs() < 30);
}

/// The form for large n meets the plain one at the switch, on both sides of the pole; at m = 0 Pi is elementary.
#[test]
fn large_characteristic() {
    let p = 200;
    for (phi, m) in [(1.2, 0.0), (0.4, 0.9), (1.5, -1.9), (-0.8, 1.7), (4.0, 0.5), (40.0, -1.0)] {
        for n in [4.0, -4.0] {
            // just inside and just outside |n| >= 4: they differ by 2^-160 times a derivative of moderate size
            let d = Ball::one().mul_2exp(-160);
            let (a, c) = (b(n).add(&d, p), b(n).sub(&d, p));
            let (u, w) = (ball::ellip_pi(&a, &b(phi), &b(m), p).unwrap(), ball::ellip_pi(&c, &b(phi), &b(m), p).unwrap());
            assert!(u.sub(&w, p).upper_abs().le_pow2(-145), "{phi} {m} {n}: {u} {w}");
        }
    }
    // m = 0, n = -N: atan(sqrt(1+N) tan phi)/sqrt(1+N)
    for n in [8.0, 1e10, 1e300] {
        let r = b(n).add(&Ball::one(), 1100).sqrt(400).unwrap();
        let t = b(1.0).tan(400).unwrap();
        near(&ball::ellip_pi(&b(-n), &b(1.0), &b(0.0), p).unwrap(), &t.mul(&r, 400).atan(400).div(&r, 400).unwrap(), 200);
        // n = N past the pole: atanh(1/(sqrt(N-1) tan phi))/sqrt(N-1)
        let r = b(n).sub(&Ball::one(), 1100).sqrt(1400).unwrap();
        let q = t.mul(&r, 1400).recip(1400).unwrap();
        let one = Ball::one();
        let want = one.add(&q, 1400).div(&one.sub(&q, 1400), 1400).unwrap().log(1400).unwrap().div(&r, 1400).unwrap().mul_2exp(-1);
        let got = ball::ellip_pi(&b(n), &b(1.0), &b(0.0), p).unwrap();
        assert!(got.rel_accuracy_bits() >= 200 && got.overlaps(&want), "{n} {got} {want}");
    }
}

/// Large precision for arguments with radii costs little.
#[test]
fn ladder_stops() {
    let t = std::time::Instant::now();
    let w = wide(1.0, 0.01);
    let c = CBall::new(w.clone(), w.clone());
    let one = cb(1.0, 1.0);
    assert!(ball::rc_c(&cb(33.0, 0.0), &c, 8191).unwrap().re.rel_accuracy_bits() >= 5);
    // (the value at the middle is inside)
    let j = ball::rj_c(&c, &one, &one, &c, 10_000).unwrap();
    assert!(j.contains(&ball::rj_c(&one, &one, &one, &one, 60).unwrap()));
    assert!(ball::ellip_pi(&w.mul_2exp(1 << 20).neg(), &w, &wide(0.5, 0.01), 251).unwrap().rel_accuracy_bits() >= 4);
    let _ = ball::rj(&w, &w, &w, &w.neg(), 10_000);
    assert!(t.elapsed().as_secs() < 20);
}

fn dist(x: &Ball, w: &Ball) -> Mag {
    x.sub(w, 1200).upper_abs()
}
/// |value - w| <= err, and err as SPEC.md promises.
fn honest(v: &Val, w: &Ball) {
    assert!(dist(&b(v.value), w) <= b(v.err).upper_abs().add(w.rad().mul_2exp(1)), "{v:?} {w}");
    let a = v.value.abs();
    assert!(v.err <= 5e-324f64.max(0.50002 * (f64::from_bits(a.to_bits() + 1) - a)), "{v:?}");
}

/// Results below the normal range: rounded once, and never by the fast path.
#[test]
fn subnormal_results() {
    let mut x = 1.0e207;
    for i in 0..60 {
        x *= 1.0 + 0.01 * i as f64;
        let a = [x, x * 1.25, x * (1.0 + 1e-15), x * 1.7];
        let w = a.map(b);
        honest(&rj(a[0], a[1], a[2], a[3]).unwrap(), &ball::rj(&w[0], &w[1], &w[2], &w[3], 120).unwrap());
        honest(&rj(a[0], a[1], a[2], -a[3]).unwrap(), &ball::rj(&w[0], &w[1], &w[2], &w[3].neg(), 120).unwrap());
        honest(&rd(a[0], a[1], a[2]).unwrap(), &ball::rd(&w[0], &w[1], &w[2], 120).unwrap());
        if i > 20 {
            let d = a.map(Dw::from_f64);
            assert!(dw::rj(d[0], d[1], d[2], d[3]).is_none() && dw::rd(d[0], d[1], d[2]).is_none());
        }
    }
    let p = 2.7975977097050046e207;
    let up = |x: f64, k: u64| f64::from_bits(x.to_bits() + k);
    let a = [p, up(p, 1), up(p, 2), up(p, 3)];
    honest(&rj(a[0], a[1], a[2], a[3]).unwrap(), &ball::rj(&b(a[0]), &b(a[1]), &b(a[2]), &b(a[3]), 120).unwrap());
}

/// Next to the zero of p -> RJ(2, 3, 4, -p): the fast path gives up, and the rest still has its bits.
#[test]
fn cancelling_principal_value() {
    let f = |p: f64| rj(2.0, 3.0, 4.0, p).unwrap().value;
    let (mut lo, mut hi) = (-1.3, -1.2);
    assert!(f(lo) < 0.0 && f(hi) > 0.0 || f(lo) > 0.0 && f(hi) < 0.0);
    while hi > lo {
        let m = lo + (hi - lo) / 2.0;
        if m <= lo || m >= hi {
            break;
        }
        if (f(m) > 0.0) == (f(lo) > 0.0) { lo = m } else { hi = m }
    }
    for d in [0.0, 1e-15, 1e-13, 1e-11, 1e-9, 1e-7, 1e-5, 1e-4, 1e-3] {
        for p in [lo - d, hi + d] {
            let w = ball::rj(&b(2.0), &b(3.0), &b(4.0), &b(p), 160).unwrap();
            let v = rj(2.0, 3.0, 4.0, p).unwrap();
            honest(&v, &w);
            let ulp = v.value.abs().next_up() - v.value.abs();
            assert!(v.err <= (0.5 + 2f64.powi(-16)) * ulp, "{p}: {v:?}");
            let w2 = Dw::from_f64;
            assert!(dw::rj(w2(2.0), w2(3.0), w2(4.0), w2(p)).is_none(), "{p}");
        }
    }
}

/// Beside such zeros, where the first precision leaves little more than 58 good bits: not enough for the bound
/// (1/2 + 2^-16) ulp. (Found by a search with 58 good bits asked for instead of 75; each line fails then.)
#[test]
fn bits_beside_a_zero() {
    let mut wide = vec![];
    for a in [
        [2.0, 3.0, 4.0, -1.2521959341502191],
        [2.0, 3.0, 4.0, -1.2521959352402046],
        [1.5577578543145012, 2.570113291482158, 6.451926780131971, -1.2311455162308527],
        [0.021999170893006723, 0.036293461642629435, 15.140857668128175, -0.027904086952223593],
        [0.032063058306458954, 0.04531206750099746, 32.821076407664094, -0.03780033812352938],
        [0.025056123349603332, 1.5007172616780364, 11.629116000071388, -0.16822352276776525],
        [0.028222541067910008, 20.612479714137656, 67.68910997646873, -0.6069319085788357],
        [0.3111299975797088, 29.16909896373178, 78.9079048705528, -2.2809404962368873],
    ] {
        let v = rj(a[0], a[1], a[2], a[3]).unwrap();
        let ulp = v.value.abs().next_up() - v.value.abs();
        if v.err > (0.5 + 2f64.powi(-16)) * ulp {
            wide.push((a, v.err / ulp));
        } else {
            honest(&v, &ball::rj(&b(a[0]), &b(a[1]), &b(a[2]), &b(a[3]), 160).unwrap());
        }
    }
    assert!(wide.is_empty(), "{} of 8: {wide:?}", wide.len());
}

/// The double-double path where its series stops: errors of degree 8, not 7. In f(Z) - f(-Z) the terms of even degree
/// go, so that an error in a coefficient of degree 7 stands out against the ninth.
#[test]
fn double_double_at_its_limit() {
    let t = |k: i64| 1.0 + k as f64 / 1048576.0;
    let diff = |v: Dw, w: Ball| b(v.hi).add(&b(v.lo), 400).sub(&w, 300);
    let d = |k: i64| Dw::from_f64(t(k));
    let top = |x: &Ball| x.upper_abs().top();
    // (1446/2^20 = 0.001379)
    for (x, y) in [(723, 723), (1446, -723), (1000, 446), (1400, -200)] {
        let f = |s: i64| {
            let k = [s * x, s * y, -s * (x + y)];
            diff(dw::rf(d(k[0]), d(k[1]), d(k[2])).unwrap(), ball::rf(&b(t(k[0])), &b(t(k[1])), &b(t(k[2])), 200).unwrap())
        };
        let (p, m) = (f(1), f(-1));
        assert!(top(&p) <= -80 && top(&m) <= -80 && top(&p.sub(&m, 300)) <= -86, "rf {x} {y}: {} {}", top(&p), top(&p.sub(&m, 300)));
    }
    for (x, y, z) in [(1440, 1440, 0), (1440, -720, 720), (1400, 1000, 400), (-1446, -1446, 1446), (1446, 1446, -1446)] {
        let f = |s: i64| {
            let k = [s * x, s * y, s * z, -s * (x + y + z) / 2];
            diff(dw::rj(d(k[0]), d(k[1]), d(k[2]), d(k[3])).unwrap(), ball::rj(&b(t(k[0])), &b(t(k[1])), &b(t(k[2])), &b(t(k[3])), 200).unwrap())
        };
        let (p, m) = (f(1), f(-1));
        assert!(top(&p) <= -77 && top(&m) <= -77 && top(&p.sub(&m, 300)) <= -82, "rj {x} {y} {z}: {} {}", top(&p), top(&p.sub(&m, 300)));
    }
}

/// Equal real parts alone don't make a conjugate pair.
#[test]
fn nearly_conjugate_pairs() {
    let z = |x: f64, y: f64| C64::new(x, y);
    for (x, y, w) in [(z(0.0, -1.3e-28), z(0.0, -3.4e-19), z(0.0, 0.0)), (z(1.0, 1.0), z(1.0, -2.0), z(2.0, 0.0)), (z(-1.0, 1.0), z(-1.0, -1.0 - f64::EPSILON), z(2.0, 0.0))] {
        for v in [rf_c(x, y, w).unwrap(), rf_c(w, y, x).unwrap(), rg_c(x, w, y).unwrap()] {
            assert!(v.value.im != 0.0 && v.err_im < 1.2e-16 * v.value.im.abs(), "{v:?}");
        }
        if w.re > 0.0 {
            for v in [rd_c(x, y, w).unwrap(), rc_c(x, y).unwrap()] {
                assert!(v.value.im != 0.0, "{v:?}");
            }
        }
    }
}

/// b/a near -1 is not the end of RC's iteration; close points on both sides of the cut are not close. All three have
/// elementary values: RF(x, y, y) = RC(x, y), and RC by its logarithm.
#[test]
fn both_sides_of_the_cut() {
    for t in [0.5, 0.1, 1e-3, 1e-9, 1e-100] {
        let (x, y) = (C64::new(-1.0, t), C64::new(-1.0, -t));
        // RC(x, y) = 1/2 int dt/(sqrt(t+x)(t+y)); its real part against RF at a pair of equal arguments
        let (v, w) = (rc_c(x, y).unwrap().value, rf_c(x, y, y).unwrap().value);
        assert!((v.re - w.re).abs() <= 1e-15 * v.re.abs() && (v.im - w.im).abs() <= 1e-15 * v.im.abs());
        if t < 1e-2 {
            // (the path runs between the two: 1/2 int dt/(t-1)^(3/2) round the point 1 grows like t^(-1/2))
            assert!(v.re.hypot(v.im) > 0.3 / f64::sqrt(t), "{t} {v:?}");
        }
    }
}

/// Wide balls that hold a pole of Pi inside (0, phi) are refused, and complex boxes hold their corners.
#[test]
fn wide_balls_at_poles() {
    use Error::Undetermined;
    let phi = wide(3.2, 0.01);
    assert_eq!(ball::ellip_pi(&b(2.0), &phi, &b(0.5), 60).unwrap_err(), Undetermined);
    assert_eq!(ball::ellip_pi(&wide(1.5, 0.4), &wide(-2.9, 0.1), &b(-0.1), 60).unwrap_err(), Undetermined);
    assert!(ball::ellip_pi(&b(0.5), &phi, &b(0.5), 60).is_ok());
    let c = |x: f64, y: f64, rx: f64, ry: f64| CBall::new(wide(x, rx), wide(y, ry));
    let at = |z: &(f64, f64, f64, f64), i: usize, k: usize| {
        let s = |b: usize| if i >> (2 * k + b) & 1 == 1 { 0.999 } else { -0.999 };
        cb(z.0 + s(0) * z.2, z.1 + s(1) * z.3)
    };
    for a in [
        [(2.36, 0.0, 1e-3, 0.0), (-1.75, 0.0011, 0.0, 1e-3), (1.6, 0.5, 0.0, 0.01)],
        [(0.0, 1.0, 0.0, 0.05), (0.0, -1.0, 0.0, 0.05), (0.01, 0.0, 0.001, 0.0)],
        [(-2.7, 1e-2, 1e-3, 5e-3), (2.3, 0.5, 1e-9, 1e-2), (0.0, 1.0, 0.1, 0.1)],
        [(1e-6, 1e-6, 1e-7, 1e-7), (1e-6, -1e-6, 1e-7, 1e-7), (3.0, 1.0, 0.3, 0.3)],
    ] {
        let w: Vec<CBall> = a.iter().map(|z| c(z.0, z.1, z.2, z.3)).collect();
        for prec in [5, 80] {
            let (f, d, g, r) = (ball::rf_c(&w[0], &w[1], &w[2], prec), ball::rd_c(&w[0], &w[1], &w[2], prec), ball::rg_c(&w[0], &w[1], &w[2], prec), ball::rc_c(&w[0], &w[2], prec));
            for i in 0..64 {
                let z = [at(&a[0], i, 0), at(&a[1], i, 1), at(&a[2], i, 2)];
                for (box_, v) in [(&f, ball::rf_c(&z[0], &z[1], &z[2], 60)), (&d, ball::rd_c(&z[0], &z[1], &z[2], 60)), (&g, ball::rg_c(&z[0], &z[1], &z[2], 60)), (&r, ball::rc_c(&z[0], &z[2], 60))] {
                    if let (Ok(w), Ok(v)) = (box_, v) {
                        assert!(w.contains(&v), "{a:?} {i} {prec}: {} {} {} {}", w.re, w.im, v.re, v.im);
                    }
                }
            }
        }
    }
}

/// n between 4 and 2 |m|: the form for large n is not used; Carlson's formula in doubles instead.
#[test]
fn large_parameter_and_characteristic() {
    for (n, phi, m) in [(5.0, 1.0, -1000.0), (30.0, 0.3, -900.0), (-6.0, 1.2, -1e5), (5.0, 1.4, -30.0)] {
        let (s, c) = f64::sin_cos(phi);
        let (y, q) = (1.0 - m * s * s, 1.0 - n * s * s);
        let (f, j) = (v(rf(c * c, y, 1.0)), v(rj(c * c, y, 1.0, q)));
        let (t1, t2) = (s * f, n * s * s * s * j / 3.0);
        let got = v(ellip_pi(n, phi, m));
        assert!((got - t1 - t2).abs() <= 1e-13 * (t1.abs() + t2.abs()), "{n} {phi} {m}: {got} {}", t1 + t2);
    }
}

/// Complex arguments with exponents over the whole range of doubles: each has an answer, soon.
#[test]
fn whole_range_of_complex_doubles() {
    let mut s = 0x9E3779B97F4A7C15u64;
    let mut u = move |n: u64| {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        (s >> 11) % n
    };
    for i in 0..600 {
        let range = [30, 300, 1000][i % 3];
        let mut part = || {
            let m = (1.0 + u(1 << 52) as f64 / 2f64.powi(52)) * 2f64.powi(u(2 * range + 1) as i32 - range as i32);
            if u(2) == 0 { -m } else { m }
        };
        let mut z: [C64; 4] = std::array::from_fn(|_| C64::new(part(), part()));
        if i % 4 == 0 {
            z[0] = z[0].re.abs().into();
        }
        if i % 5 < 2 {
            z[2] = z[2].re.abs().into();
        }
        let t = std::time::Instant::now();
        for v in [rf_c(z[0], z[1], z[2]), rc_c(z[0], z[1]), rd_c(z[0], z[1], z[2]), rg_c(z[0], z[1], z[2])] {
            assert!(v.is_ok(), "{z:?} {v:?}");
        }
        // classes B and C
        let (x, c) = (|k: usize| C64::from(z[k].re.abs()), C64::new(z[0].re, -z[0].im));
        assert!(rj_c(x(0), x(1), x(2), z[3]).is_ok(), "{z:?}");
        assert!(z[0].im == 0.0 || rj_c(z[0], c, x(2), z[3]).is_ok(), "{z:?}");
        assert!(t.elapsed().as_secs() < 8, "{z:?}");
    }
}

/// Next to the cut on both sides at high precision, where round 2 ran out of steps (found by the reviews). The values are
/// Arb's, through Sage, but for the doubles, which are round 1's, confirmed by Arb in both reviews.
#[test]
fn both_sides_of_the_cut_at_high_precision() {
    let e = |k: i64, s: f64| b(s).mul_2exp(-k);
    let close = |v: &CBall, w: (f64, f64)| {
        for (v, w) in [(&v.re, w.0), (&v.im, w.1)] {
            assert!(v.sub(&b(w), 100).upper_abs() <= b(w).upper_abs().mul_2exp(-50), "{v} {w}");
        }
    };
    let good = |v: &CBall, prec: u64| assert!(v.re.rel_accuracy_bits().min(v.im.rel_accuracy_bits()) >= prec as i64, "{prec} {} {}", v.re, v.im);
    for (k, prec) in [(800, 1000), (1000, 53), (1000, 10_000)] {
        let z = [CBall::new(b(-1.0), e(k, 1.0)), CBall::new(b(-1.0), e(k, 1.0)), CBall::new(b(-0.25), e(k, -1.0))];
        let v = ball::rf_c(&z[0], &z[1], &z[2], prec).unwrap();
        good(&v, prec);
        close(&v, (if k == 800 { 7.3353153610935672e-241 } else { 4.5647779560014786e-301 }, -2.4183991523122905));
        if prec < 10_000 {
            for (v, w) in [
                (ball::rd_c(&z[0], &z[1], &z[2], prec), if k == 800 { (7.602620982195776e-240, -17.67359660924916186) } else { (4.7311226523991993e-300, -17.67359660924916186) }),
                (ball::rg_c(&z[0], &z[1], &z[2], prec), if k == 800 { (-1.1043765218736497e-241, 0.95919957615614523) } else { (-6.8725519681308719e-302, 0.95919957615614523) }),
            ] {
                good(v.as_ref().unwrap(), prec);
                close(&v.unwrap(), w);
            }
        }
    }
    let v = ball::rf_c(
        &cb(-0.22022737732464473, 2.068599177683778e-288),
        &cb(-0.013209217805437863, 5.681182755490483e-227),
        &cb(-0.004033534121933242, -3.3837725934657067e-227),
        1000,
    );
    good(v.as_ref().unwrap(), 1000);
    close(&v.unwrap(), (2.1513702279375557e-224, -7.759083286709724));
    let v = ball::rg_c(
        &cb(-0.15709402800145542, -3.3170465588292526e-233),
        &cb(-0.5252382053731475, -1.2165747237871663e-285),
        &cb(-0.004081711050890292, 2.230812028274375e-294),
        1000,
    );
    good(v.as_ref().unwrap(), 1000);
    close(&v.unwrap(), (1.3469817302454301e-233, -0.4530090526241578));
    // doubles
    let z = |x: f64, y: f64| C64::new(x, y);
    let x = [z(-1e100, 1e-300), z(-1e100, 1e-300), z(-1.0, -1e-300)];
    let val = |v: Result<CVal, Error>| v.map(|v| (v.value.re, v.value.im));
    assert_eq!(val(rf_c(x[0], x[1], x[2])), Ok((0.0, -1.5707963267948966e-50)));
    assert_eq!(val(rd_c(x[0], x[1], x[2])), Ok((-0.0, -3e-100)));
    assert_eq!(val(rg_c(x[0], x[1], x[2])), Ok((-0.0, 7.853981633974483e49)));
    assert_eq!(val(rg_c(z(-1e160, 1e-160), z(-2e160, 1e-160), z(-1.0, -1e-160))), Ok((-3.538e-321, 9.55049447256928e79)));
    let g = rg_c(
        z(-93844366652.84583, 1.040591731176829e-270),
        z(-5.819808026066318e248, -2.144954825569707e-192),
        z(-3.985260612051949e231, -1.7571852267383267e-200),
    );
    assert_eq!(val(g), Ok((2.222818e-317, -1.2062139140785019e124)));
}

/// The ends of the exponents, RF, RD, RG, RC on one and on both sides of the cut: no step limit may stop them.
#[test]
fn farthest_exponents() {
    let k = (1i64 << 30) - 2;
    let p2 = |s: f64, k: i64| b(s).mul_2exp(k);
    for prec in [53, 10_000] {
        let z = [CBall::new(p2(-1.0, k), p2(1.0, -k)), CBall::new(p2(-1.0, -k), p2(1.0, -k)), CBall::new(p2(1.0, -k), p2(1.0, -k))];
        for v in [ball::rf_c(&z[0], &z[1], &z[2], prec), ball::rd_c(&z[0], &z[1], &z[2], prec), ball::rd_c(&z[2], &z[1], &z[0], prec), ball::rc_c(&z[0], &z[1], prec), ball::rc_c(&z[1], &z[0], prec)] {
            let v = v.unwrap();
            assert!(v.re.rel_accuracy_bits().max(v.im.rel_accuracy_bits()) >= prec as i64, "{prec} {} {}", v.re, v.im);
        }
        for v in [ball::rf(&p2(1.0, -k), &p2(1.0, -k), &p2(1.0, k), prec), ball::rc(&p2(1.0, k), &p2(1.0, -k), prec), ball::rj(&p2(1.0, -k), &p2(1.0, -k), &p2(1.0, k), &p2(1.0, -k), prec)] {
            assert!(v.unwrap().rel_accuracy_bits() >= prec as i64);
        }
    }
}

/// An imaginary part that cancels is linear in a small step 2^-k from a point where the function is real. Resolved at
/// k = 900, so known at k = 40000, where no allowed precision resolves it: the bound given instead must hold (after a
/// review's test), and is of the part's size.
#[test]
fn bounds_of_cancelled_parts() {
    let steps = [3.0, -7.0, 2.0, 5.0];
    let at = |k: i64, near_pair: bool, n: usize, i: usize| {
        // (RJ of nearly conjugate arguments has to be in Carlson's class A)
        let x = b(if n == 3 { 1.5 } else { -1.5 });
        let h = |j: usize| b(steps[j]).mul_2exp(-k);
        if near_pair {
            [CBall::new(x.clone(), b(2.0)), CBall::new(x.add(&h(0), 60_000), b(-2.0).add(&h(1), 60_000)), CBall::new(b(3.0), h(2)), CBall::new(b(7.0), h(3))][i].clone()
        } else {
            CBall::new(b([1.0, 2.0, 3.0, 7.0][i]), h(i))
        }
    };
    let f = |k: i64, near_pair: bool, n: usize| {
        let z: Vec<CBall> = (0..4).map(|i| at(k, near_pair, n, i)).collect();
        match n {
            0 => ball::rf_c(&z[0], &z[1], &z[2], 60),
            1 => ball::rd_c(&z[0], &z[1], &z[2], 60),
            2 => ball::rg_c(&z[0], &z[1], &z[2], 60),
            _ => ball::rj_c(&z[0], &z[1], &z[2], &z[3], 60),
        }
        .unwrap()
    };
    let mut bounded = 0;
    for near_pair in [false, true] {
        for n in 0..4 {
            let truth = f(900, near_pair, n).im.mul_2exp(900 - 40_000);
            assert!(truth.rel_accuracy_bits() >= 60);
            let v = f(40_000, near_pair, n).im;
            assert!(v.add_error(truth.upper_abs().mul_2exp(-40)).overlaps(&truth), "{near_pair} {n}: {v} {truth}");
            if v.rel_accuracy_bits() < 60 {
                bounded += 1;
                assert!(v.upper_abs().top() - truth.upper_abs().top() < 12, "{near_pair} {n}: {v} {truth}");
            }
        }
    }
    assert!(bounded >= 4, "{bounded}");
}

/// Cancellation of 5000 bits is resolved at 53 bits: the working precision goes up to 2 prec + 8192.
#[test]
fn cancellation_below_the_cap() {
    let h = b(1.0).mul_2exp(-5000);
    let v = ball::rj_c(&cb(1.0, 1.0), &CBall::new(b(1.0), h.sub(&b(1.0), 60_000)), &cb(3.0, 0.0), &cb(7.0, 0.0), 53).unwrap();
    assert!(v.re.rel_accuracy_bits() >= 53 && v.im.rel_accuracy_bits() >= 53, "{} {}", v.re, v.im);
}

/// Pi with phi next to pi/2 and m next to 1: neither cos^2 nor 1 - m sin^2 may cost bits. F there is
/// log(4/sqrt(1-m)), but for terms of the order of 1-m and of cos(phi)/sqrt(1-m) (DLMF 19.12.1).
#[test]
fn next_to_the_pole_at_the_quarter() {
    let half = |bits: u64| {
        let (m, e) = pi(bits).mul_2exp(-1).mid();
        Ball::exact(m, e)
    };
    let k = 3000;
    let (phi, m) = (half(k as u64 + 200), b(1.0).sub(&b(1.0).mul_2exp(-k), 60_000));
    let t = std::time::Instant::now();
    let v = ball::ellip_f(&phi, &m, 1000).unwrap();
    // log 2 = RC(9/4, 2)
    let w = ball::rc(&b(2.25), &b(2.0), 1200).unwrap().mul(&b(2.0 + k as f64 / 2.0), 1200);
    assert!(v.rel_accuracy_bits() >= 1000 && v.sub(&w, 1200).upper_abs() < Mag::pow2(-980), "{v} {w}");
    let n = b(0.3);
    let x = ball::ellip_pi(&n, &phi, &m, 1000).unwrap();
    assert!(x.rel_accuracy_bits() >= 1000);
    // the lower precision's result contains the higher one's, also with radii
    let r = |x: &Ball| x.add_error(x.upper_abs().mul_2exp(-3500));
    let y = ball::ellip_pi(&r(&n), &r(&phi), &r(&m), 1000).unwrap();
    assert!(y.overlaps(&x) && y.rel_accuracy_bits() > 400, "{y} {x}");
    assert!(t.elapsed().as_secs() < 10, "{:?}", t.elapsed());
}

/// Next to the cut on both sides, where the duplication without turning needs hundreds of steps.
#[test]
fn slow_duplication_at_the_cut() {
    let z = |x: f64, y: f64| C64::new(x, y);
    let f = [z(-9.498194300419524, -2.389317482650639e-188), z(-2.5778542498987576, -2.884321776568674e-262), z(-0.2624884913630251, 6.392830521902986e-193)];
    let d = [z(-4.4212559947109105, -2.5663902515247145e-145), z(-0.12955804265648238, 4.645210307404243e-290), z(-0.973645965675789, -3.9156190037684435e-286)];
    let g = [z(-1.4226494837888926, 1.8203353088340574e-158), z(-3.3454055401239318, -1.761008374245774e-235), z(-3.8758199576167107, -1.2826437062297595e-192)];
    let h = [z(-1.6112626890892972e-283, -8.017110679837884e-198), z(-8.613313615951947e300, 7.889501582760101e-41), z(-9.37852079272614e221, 7.31256261583397e-274)];
    for x in [f, d, g, h] {
        for v in [rf_c(x[0], x[1], x[2]), rd_c(x[0], x[1], x[2]), rg_c(x[0], x[1], x[2]), rc_c(x[0], x[1]), rc_c(x[1], x[2])] {
            assert!(v.is_ok(), "{x:?} {v:?}");
        }
    }
    let v = rg_c(h[0], h[1], h[2]).unwrap().value;
    assert_eq!((v.re, v.im), (6.7205442675260226e-192, 1.467422367278074e150));
}

/// RG where the points are turned away from the cut after RF is found and before RD is: RF has to be turned along. The
/// moments differ with the precision, so each line belongs to one (0: the double version). Arb's values, through Sage;
/// without that turn each line is wrong. The first two are the reviews' (found there).
#[test]
fn turning_after_rf_is_found() {
    type P = (f64, f64);
    let rows: [(u64, [P; 3], P); 15] = [
        (0, [(0.001369590868571998, 0.9999990621099866), (-0.003287115218555116, 0.996647264890783), (0.001369590868571998, 0.9999990621099866)], (0.7066465549153036, 0.7067762677276672)),
        (0, [(-0.02866030089482077, 0.9682586524044619), (0.019786874938850542, 1.0491576500777695), (0.01030538934321675, 1.0534046932032421)], (0.7154785635029867, 0.7152553581401999)),
        // two equal, the third apart
        (0, [(0.19819212861823576, -0.98016319057276), (0.19819212861823576, -0.98016319057276), (-0.15694866061654716, -0.16715303636313253)], (0.6121973653994874, -0.5628838160438429)),
        (0, [(-0.23437733750688328, 0.9721457008407662), (4.257424785468376, 27.08047406179928), (-0.23437733750688328, 0.9721457008407662)], (2.1087021558879977, 1.895960702639554)),
        // three moduli
        (0, [(0.10403878702017755, -0.9972773927267308), (-0.15750856640575564, -0.7831206603608303), (0.06702478332665651, -0.7851942476763482)], (0.6552040569998643, -0.6529526802861819)),
        (0, [(-17673.583909779736, -81504.45834394319), (87964.58511316529, -683384.7519049994), (0.0006085146809339264, -0.0017575499089471551)], (339.55748263078004, -316.25446111538423)),
        (0, [(-1.8380309294427045e-46, -8.606102048883917e-45), (-8.979808319546264e+20, -6.378475661461744e+21), (2.099856230681871e+23, -5.685401334419941e+24)], (860468189050.7228, -829898525170.9271)),
        (0, [(-1.033797291817542e+199, -1.0365882796695924e+200), (-5.42737531078889e+199, -7.177786549295438e+200), (8.35873061204826e+199, -6.916862313191524e+200)], (1.5649427666303089e+100, -1.549397200022241e+100)),
        // one of them 0
        (0, [(-0.08737711365176111, -0.13351725734699207), (0.3604852433129843, -0.932764916446571), (0.0, 0.0)], (0.43088733951273483, -0.3569298999016511)),
        (0, [(-0.2817090152525908, 0.9594998857349675), (1.2535217391743758, 7.003562365788816), (0.0, 0.0)], (1.1132204086637463, 1.0146407016591825)),
        (53, [(8.497010222708446e-07, -0.999999999999639), (-0.003292468266730324, -1.0100906005465549), (8.497010222708446e-07, -0.999999999999639)], (0.7079077133816203, -0.7086810183995994)),
        (53, [(0.35725078698123885, -1.295300952739983), (0.05245537396988841, -0.9582397667498641), (-0.3461548942610412, -0.9244526496753093)], (0.7342167425000999, -0.7247912436793273)),
        (53, [(0.0, 0.0), (-0.01733362244991504, 0.02332875121634473), (0.27845521496796666, 0.9604492143039857)], (0.40309637817614563, 0.3197264118910476)),
        (300, [(-0.08490382487362434, -1.0254716795070664), (0.5842417751503128, -1.3813437697567987), (-0.4478928602566104, -1.2438711005441105)], (0.787491133071141, -0.7801787672084092)),
        (300, [(-0.03250261382820566, 0.9843073566401525), (0.09156872050510934, 1.5670634180045837), (-0.0280761671697385, 0.6397165123346763)], (0.7269793419349397, 0.7222944862857827)),
    ];
    let mut wrong = vec![];
    for (i, (prec, z, w)) in rows.iter().enumerate() {
        // every order, and the other side of the cut
        for (order, s) in [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]].into_iter().flat_map(|o| [(o, 1.0), (o, -1.0)]) {
            let [x, y, z] = order.map(|i| (z[i].0, s * z[i].1));
            let ok = if *prec == 0 {
                let v = rg_c(C64::new(x.0, x.1), C64::new(y.0, y.1), C64::new(z.0, z.1)).unwrap();
                (v.value.re, v.value.im) == (w.0, s * w.1)
            } else {
                let v = ball::rg_c(&cb(x.0, x.1), &cb(y.0, y.1), &cb(z.0, z.1), *prec).unwrap();
                assert!(v.re.rel_accuracy_bits().min(v.im.rel_accuracy_bits()) >= *prec as i64);
                [(&v.re, w.0), (&v.im, s * w.1)].iter().all(|(v, w)| v.sub(&b(*w), 100).upper_abs() <= b(*w).upper_abs().mul_2exp(-52))
            };
            if !ok {
                wrong.push((i, order, s));
            }
        }
    }
    let rows_wrong = (0..rows.len()).filter(|i| wrong.iter().any(|w| w.0 == *i)).count();
    assert!(wrong.is_empty(), "{rows_wrong} rows, {} calls of {}: {wrong:?}", wrong.len(), 12 * rows.len());
}
