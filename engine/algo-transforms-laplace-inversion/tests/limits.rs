//! Sizes above what was once thought to be enough: only the arithmetic, memory and the caller's `cancel` end a call.

use quad_laplace_inversion::*;
use std::cell::Cell;

fn r(x: f64) -> C64 {
    c64(x, 0.0)
}

#[test]
fn many_times_and_samples() {
    let n = (1 << 20) + 1;
    // (before the delay f is 0, so that this takes no time)
    let o = Options { delay: 2.0, ..Options::default() };
    let mut f = |s: C64| (s + C64::ONE).recip();
    for m in [invert, talbot, talbot_interval, euler, dehoog] {
        assert!(m(&mut f, &vec![1.0; n], &o).unwrap().values.iter().all(|v| *v == C64::ZERO));
    }
    // f = 1 on [0, 1]
    let t: Vec<f64> = (0..n).map(|k| k as f64 / (n - 1) as f64).collect();
    let v = forward_samples(&t, &vec![C64::ONE; n], Tail::None, &[r(1.0)], &Options::default()).unwrap();
    assert!((v.values[0].re - (1.0 - (-1.0f64).exp())).abs() < 1e-13);
}

#[test]
fn rational_of_high_degree() {
    // (n-1)! prod_(k<=n) 1/(s + k): f = e^-t (1 - e^-t)^(n-1)
    let n = 150;
    let poles: Vec<(C64, usize)> = (1..=n).map(|k| (r(-(k as f64)), 1)).collect();
    let factorial = (1..n).map(|k| k as f64).product::<f64>();
    let a = Rational::from_poles(&[r(factorial)], C64::ONE, &poles).unwrap();
    // the residue at -k is (-1)^(k-1) binomial(n-1, k-1)
    let mut c = 1.0;
    for (k, p) in a.poles.iter().enumerate() {
        assert!((p.coefficients[0].re - c).abs() <= 1e-13 * f64::abs(c), "{k} {} {c}", p.coefficients[0].re);
        c *= -((n - 1 - k as i32) as f64) / (k + 1) as f64;
    }
    let t = 6.0f64;
    let want = (-t).exp() * (1.0 - (-t).exp()).powi(n - 1);
    let (v, e) = a.eval(t);
    assert!((v.re - want).abs() <= e.max(1e-15) && e < 1e-12, "{v:?} {e:e} {want:e}");
    // 1/(s^200 - 1) from its coefficients: the poles are the roots of 1, each with the residue p/200
    let mut den = vec![C64::ZERO; 201];
    (den[0], den[200]) = (r(-1.0), C64::ONE);
    let a = Rational::from_coefficients(&[C64::ONE], &den).unwrap();
    assert_eq!(a.poles.len(), 200);
    for p in &a.poles {
        assert!((p.location.abs() - 1.0).abs() < 1e-15 && (p.coefficients[0] - p.location.scale(1.0 / 200.0)).abs() < 1e-17);
    }
    // s^400/(s - 1) = 1 + s + ... + s^399 + 1/(s - 1)
    let mut num = vec![C64::ZERO; 401];
    num[400] = C64::ONE;
    let a = Rational::from_poles(&num, C64::ONE, &[(C64::ONE, 1)]).unwrap();
    assert!(a.impulses.len() == 400 && a.impulses.iter().all(|c| *c == C64::ONE) && a.poles[0].coefficients == [C64::ONE]);
    // the bound of the arithmetic
    assert!(Rational::from_poles(&[C64::ONE], C64::ONE, &[(C64::ONE, 960)]).is_ok());
    assert!(matches!(Rational::from_poles(&[C64::ONE], C64::ONE, &[(C64::ONE, 961)]), Err(Error::TooLarge(_))));
}

#[test]
fn rational_stops() {
    let den: Vec<C64> = (0..=300).map(|k| r(1.0 + (k * k % 7) as f64)).collect();
    let poles: Vec<(C64, usize)> = (1..=300).map(|k| (r(-(k as f64)), 3)).collect();
    for later in [0, 1, 5] {
        let left = Cell::new(later);
        let stop = || {
            left.set(left.get() - 1);
            left.get() < 0
        };
        assert_eq!(Rational::from_coefficients_until(&[C64::ONE], &den, Some(&stop)).err(), Some(Error::Cancelled));
        left.set(later);
        assert_eq!(Rational::from_poles_until(&[C64::ONE], C64::ONE, &poles, Some(&stop)).err(), Some(Error::Cancelled));
    }
}

#[test]
fn rho_of_many_terms() {
    // 1 + 1/n, rational in n: exact
    let s: Vec<Dd> = (1..=1500).map(|n| Dd::ONE + Dd::ONE / Dd::new(n as f64)).collect();
    let (v, _) = wynn_rho(&s).unwrap();
    assert!((v.hi - 1.0).abs() < 1e-12, "{v:?}");
}

#[test]
fn rough_roots_change_only_the_time() {
    // start values with errors as a companion matrix leaves them, and unusable ones: the same poles, multiplicities and coefficients
    let polynomial = |roots: &[f64]| {
        let mut p = vec![1.0];
        for &q in roots {
            p.push(0.0);
            for k in (0..p.len()).rev() {
                p[k] = if k > 0 { p[k - 1] } else { 0.0 } - q * p[k];
            }
        }
        p.into_iter().map(r).collect::<Vec<C64>>()
    };
    let cases: [Vec<f64>; 5] = [(1..=12).map(|k| -k as f64).collect(), vec![-1.0; 6], vec![0.0, 0.0, -1.0, -1.0, 2.0], (1..=9).map(|k| 1.0 / k as f64).collect(), vec![-3.0]];
    for roots in cases {
        let (num, den) = ([r(1.0), r(-2.0)], polynomial(&roots));
        let want = Rational::from_coefficients(&num, &den).unwrap();
        let n = roots.len() as f64;
        let scattered: Vec<C64> = roots.iter().enumerate().map(|(k, &q)| if q == 0.0 { C64::ZERO } else { c64(q, 0.0) + c64(0.3 * k as f64, 0.7).exp().scale(1e-3 * k as f64 / n) }).collect();
        for near in [scattered, vec![C64::ONE; roots.len()], vec![], vec![c64(f64::NAN, 0.0); roots.len()], (1..=roots.len()).map(|k| r(1e6 * k as f64)).collect()] {
            let a = Rational::from_coefficients_near(&num, &den, &near, None).unwrap();
            assert_eq!(a.poles.len(), want.poles.len());
            for p in &a.poles {
                let q = want.poles.iter().min_by(|x, y| (x.location - p.location).abs().total_cmp(&(y.location - p.location).abs())).unwrap();
                assert!(p.multiplicity == q.multiplicity && (p.location - q.location).abs() <= 1e-15 * q.location.abs(), "{p:?} {q:?}");
                let size = q.coefficients.iter().map(|c| c.abs()).fold(0.0, f64::max);
                assert!(p.coefficients.iter().zip(&q.coefficients).all(|(x, y)| (*x - *y).abs() <= 1e-14 * size), "{p:?} {q:?}");
            }
        }
    }
}
