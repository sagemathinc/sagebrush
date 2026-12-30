//! The double-double functions against the engine's balls, and the Bernoulli numbers against their recurrence.
use sagebrush_ball::{lgamma, pi, Ball};
use crate::quad::{atan_rest_dd, exp_rest_dd, sin_rest_dd};
use crate::dd::{dd, ldexp, ln_gamma, Dd, BERNOULLI, LN2, PI};

fn ball(x: Dd) -> Ball {
    let f = |x| Ball::from_f64_exact(x).unwrap();
    f(x.hi).add(&f(x.lo), 400)
}

/// log2 |x/t - 1| or log2 |x - t|
fn bits(x: Dd, t: &Ball, relative: bool) -> f64 {
    let d = ball(x).sub(t, 300);
    let d = if relative { d.div(t, 100).unwrap() } else { d };
    d.to_f64_approx().abs().log2()
}

fn points(lo: f64, hi: f64) -> impl Iterator<Item = Dd> {
    // a golden-ratio sequence in the logarithm
    (0..3000).map(move |i| {
        let t = (i as f64 * 0.6180339887498949).fract();
        let x = (lo.ln() + t * (hi.ln() - lo.ln())).exp();
        dd(x, x * 2f64.powi(-54) * (t - 0.5))
    })
}

#[test]
fn functions() {
    let mut worst = [f64::NEG_INFINITY; 7];
    let mut note = |i: usize, b: f64| worst[i] = worst[i].max(b);
    for x in points(1e-300, 1e300) {
        note(0, bits(x.ln(), &ball(x).log(300).unwrap(), true));
    }
    for x in points(1e-10, 700.0) {
        for x in [x, -x] {
            let (m, k) = x.exp_split();
            note(1, bits(m, &ball(x).exp(300).unwrap().mul_2exp(-k), true));
        }
    }
    for x in points(1e-20, 3.2) {
        let (s, c) = x.sin_cos();
        note(2, bits(s, &ball(x).sin(300).unwrap(), false));
        note(2, bits(c, &ball(x).cos(300).unwrap(), false));
    }
    for x in points(1e-30, 1e3) {
        note(3, bits(x.ln_1p(), &ball(x).add(&Ball::one(), 1000).log(400).unwrap(), true));
    }
    for x in points(1e-20, 1e15) {
        let t = lgamma(&ball(x), 200).unwrap();
        // absolute error against z + |log Gamma|
        let size = x.hi + t.to_f64_approx().abs() + 1.0;
        note(4, bits(ln_gamma(x), &t, false) - size.log2());
    }
    for x in points(1e-3, 1e3) {
        let q = x / dd(3.0, 1e-17);
        note(5, bits(q, &ball(x).div(&ball(dd(3.0, 1e-17)), 300).unwrap(), true));
        note(6, bits(x.sqrt(), &ball(x).sqrt(300).unwrap(), true));
    }
    println!("log2 of the largest errors: ln {:.1}, exp {:.1}, sin and cos {:.1} (absolute), ln_1p {:.1}, ln_gamma {:.1} (of z + |value| + 1), / {:.1}, sqrt {:.1}",
        worst[0], worst[1], worst[2], worst[3], worst[4], worst[5], worst[6]);
    assert!(worst.iter().all(|b| *b < -97.0), "{worst:?}");
}

/// e^-y - 1 + y, t - sin t and u - atan u keep their relative accuracy however small they are.
#[test]
fn rests() {
    let mut worst = [f64::NEG_INFINITY; 3];
    let one = Ball::one();
    for x in points(1e-25, 30.0) {
        let t = ball(x);
        let e = t.neg().exp(500).unwrap().sub(&one, 500).add(&t, 500);
        worst[0] = worst[0].max(bits(exp_rest_dd(x), &e, true));
        worst[1] = worst[1].max(bits(sin_rest_dd(x), &t.sub(&t.sin(500).unwrap(), 500), true));
        worst[2] = worst[2].max(bits(atan_rest_dd(x), &t.sub(&t.atan(500), 500), true));
    }
    println!("log2 of the largest relative errors: e^-y - 1 + y {:.1}, t - sin t {:.1}, u - atan u {:.1}", worst[0], worst[1], worst[2]);
    assert!(worst.iter().all(|b| *b < -98.0), "{worst:?}");
}

#[test]
fn constants() {
    let f = |x| Ball::from_f64_exact(x).unwrap();
    for (c, t) in [(PI, pi(300)), (LN2, sagebrush_ball::ln2(300))] {
        let d = f(c[0]).add(&f(c[1]), 400).add(&f(c[2]), 400).sub(&t, 300);
        assert!(d.to_f64_approx().abs() < 2f64.powi(-158));
    }
    // sum_(j<=n) C(n + 1, j) B_j = 0, in the engine's exact numbers
    let b = sagebrush_ball::bernoulli(32);
    for (i, (n, d)) in BERNOULLI.iter().enumerate() {
        let k = 2 * (i + 1);
        assert_eq!(b[k].numer().to_string(), format!("{}", *n as i64));
        assert_eq!(b[k].denom().to_string(), format!("{}", *d as i64));
    }
}

#[test]
fn scaling_rounds_once() {
    for k in -1100..1100i64 {
        for x in [1.0, 1.5, 0.75 + f64::EPSILON, 3.0e-310, 1.7e308, -2.5] {
            let t = Ball::from_f64_exact(x).unwrap().mul_2exp(k);
            let v = ldexp(x, k);
            let e = t.to_f64_approx(); // (rounds twice below 2^-1022)
            if t.upper_abs().le_pow2(1023) && !t.upper_abs().le_pow2(-1020) {
                assert_eq!(v, e, "{x:e} {k}");
            } else if t.upper_abs().le_pow2(-1020) {
                assert!((v - e).abs() <= f64::from_bits(1), "{x:e} {k}");
            }
        }
    }
    assert_eq!(ldexp(1.0, 5000), f64::INFINITY);
    assert_eq!(ldexp(1.0, -5000), 0.0);
    assert_eq!(ldexp(1.5, -1074), f64::from_bits(2));
    assert_eq!(ldexp(1.0, i64::MIN), 0.0);
}

/// Not z > 0: NaN, where the shift z + 1 would never end.
#[test]
fn ln_gamma_outside_its_range() {
    for z in [0.0, -0.5, -1e6, -1e300, f64::NEG_INFINITY, f64::NAN] {
        assert!(ln_gamma(Dd::from(z)).hi.is_nan(), "{z}");
    }
    assert_eq!(ln_gamma(Dd::from(1e308)).hi, f64::INFINITY);
}
