//! Condition numbers against perturbations that attain them; scaling.
mod common;
use common::*;
use polyeig::*;

const ALL: Options = Options { left: true, refine: true, rank_tol: None, scale: None };
fn two_norm(a: &M, n: usize) -> f64 {
    let mut x = vec![C64::ONE; n];
    let mut s = 0.0;
    for _ in 0..500 {
        let mut y = vec![C64::ZERO; n];
        (0..n * n).for_each(|i| y[i % n] += a[i] * x[i / n]);
        s = y.iter().map(|z| z.norm_sqr()).sum::<f64>().sqrt() / x.iter().map(|z| z.norm_sqr()).sum::<f64>().sqrt();
        x = vec![C64::ZERO; n];
        (0..n * n).for_each(|i| x[i / n] += a[i].conj() * y[i % n]);
        let l = x.iter().map(|z| z.norm_sqr()).sum::<f64>().sqrt();
        x.iter_mut().for_each(|z| *z = z.unscale(l));
    }
    s
}
fn power(z: C64, i: usize) -> C64 {
    (0..i).fold(C64::ONE, |p, _| p * z)
}

/// E_i = -delta ||A_i|| conj(z^i / |z^i|) y x^H moves z by delta kappa |z| to first order, and with E_i proportional to
/// ||A_i||_F^2 conj(z^i) y x^H the point (alpha : beta) moves by delta times the chordal condition number.
#[test]
fn conditions_are_attained() {
    let mut r = Rng(11);
    let mut seen = 0;
    for case in 0..120 {
        let (n, d) = (2 + r.below(4), 1 + r.below(3));
        let mut p = polynomial(&mut r, n, d, if case % 3 == 2 { 4 } else { 0 }, false);
        // (coefficients of different sizes; the numbers must be those of the polynomial given, not of the scaled one)
        let f = 10f64.powf(3.0 * r.unit() - 1.5);
        p[0].iter_mut().for_each(|x| *x = x.scale(f));
        let x = polyeig(&refs(&p), n, ALL, &never).unwrap();
        let two: Vec<f64> = p.iter().map(|a| two_norm(a, n)).collect();
        let fro: Vec<f64> = p.iter().map(|a| a.iter().map(|z| z.norm_sqr()).sum::<f64>().sqrt()).collect();
        for j in 0..n * d {
            let z = x.z[j];
            if x.kappa[j] > 1e3 || x.chordal[j] > 1e3 {
                continue;
            }
            seen += 1;
            for chordal in [false, true] {
                let delta = 1e-8;
                let all = (0..=d).map(|i| (fro[i] * z.abs().powi(i as i32)).powi(2)).sum::<f64>().sqrt();
                let q: Vec<M> = (0..=d)
                    .map(|i| {
                        let w = power(z, i);
                        let f = if chordal { w.conj().scale(-delta * fro[i] * fro[i] / all) } else { w.conj().scale(-delta * two[i] / w.abs()) };
                        (0..n * n).map(|k| p[i][k] + f * x.y[k % n + j * n] * x.x[k / n + j * n].conj()).collect()
                    })
                    .collect();
                let y = polyeig(&refs(&q), n, Options::default(), &never).unwrap();
                let new = y.z.iter().copied().min_by(|a, b| (*a - z).abs().total_cmp(&(*b - z).abs())).unwrap();
                let (off, want) = if chordal {
                    ((new - z).abs() / (1.0f64.hypot(z.abs()) * 1.0f64.hypot(new.abs())), x.chordal[j])
                } else {
                    ((new - z).abs() / z.abs(), x.kappa[j])
                };
                assert!((off / delta / want - 1.0).abs() < 1e-2, "{case} {j} {chordal}: {} {want}", off / delta);
            }
        }
    }
    assert!(seen > 300, "{seen}");
}

/// Powers of 2: P(2^k z) 2^l has the same vectors and backward errors, and eigenvalues divided by 2^k, bit for bit.
#[test]
fn powers_of_two() {
    let mut r = Rng(12);
    for case in 0..200 {
        let (n, d, real) = (1 + r.below(5), 1 + r.below(3), case % 2 == 0);
        let p = polynomial(&mut r, n, d, case % 6, real);
        if p.iter().flatten().all(|z| *z == C64::ZERO) {
            continue;
        }
        // (g is rounded from norms: with e and e + d k it is the same up to the shift)
        let (k, l) = (r.below(200) as i32 - 100, r.below(400) as i32 - 200);
        let q: Vec<M> = p.iter().enumerate().map(|(i, a)| a.iter().map(|x| x.scale(2f64.powi(k * i as i32 + l))).collect()).collect();
        let (x, y) = (polyeig(&refs(&p), n, ALL, &never).unwrap(), polyeig(&refs(&q), n, ALL, &never).unwrap());
        // (nothing to scale if only one coefficient isn't 0)
        assert!(x.scale - k == y.scale || x.zeros + x.infinite == n * d);
        assert_eq!((&x.x, &x.y, &x.eta, &x.eta_left), (&y.x, &y.y, &y.eta, &y.eta_left), "{case}");
        for j in 0..n * d {
            assert!(x.z[j].scale(2f64.powi(-k)) == y.z[j], "{case} {:?} {:?}", x.z[j], y.z[j]);
            assert!(x.kappa[j] == y.kappa[j] || x.kappa[j].is_nan() && y.kappa[j].is_nan());
        }
    }
}

/// Near the ends of the range, and quotients that leave it.
#[test]
fn ends_of_the_range() {
    let mut r = Rng(13);
    for case in 0..300 {
        let (n, real) = (1 + r.below(5), case % 2 == 0);
        let mut p = polynomial(&mut r, n, 2, 0, real);
        let f = [1e-300, 1e-160, 1e160, 1e300][case % 4];
        for (i, a) in p.iter_mut().enumerate() {
            if case / 4 % 4 == i || case / 4 % 4 == 3 {
                a.iter_mut().for_each(|x| *x = x.scale(f));
            }
        }
        let x = if real { polyeig(&refs(&reals(&p)), n, ALL, &never) } else { polyeig(&refs(&p), n, ALL, &never) }.unwrap();
        let c = judge(&p, n, &x, real, 1e-14).unwrap_or_else(|e| panic!("{case}: {e}"));
        assert!(c.points > 1);
    }
    // z = -1e-200 / 1e200: too small for a number, but not for a pair
    let x = polyeig(&[&[1e-200], &[1e200]], 1, ALL, &never).unwrap();
    assert!(x.z[0] == C64::ZERO && x.alpha[0].re < 0.0 && x.beta[0] > 1e150 && ((x.alpha[0].re * 1e200) / (x.beta[0] * 1e-200) + 1.0).abs() < 1e-14);
    let x = polyeig(&[&[1e200], &[1e-200]], 1, ALL, &never).unwrap();
    assert!(x.z[0].re == f64::INFINITY && x.beta[0] > 0.0 && x.alpha[0].re < 0.0);
    // a + b z: the chordal condition number is sqrt(2) |a / b| / (1 + |a / b|^2)
    for a in [1e200, 1.3e200, 1.6e200, 1e-200, 1.3e-200, 1.6e-200, 3.0] {
        let x = polyeig(&[&[a], &[1.0]], 1, ALL, &never).unwrap();
        let want = 2f64.sqrt() / (a + 1.0 / a);
        assert!((x.chordal[0] / want - 1.0).abs() < 1e-14 && (x.kappa[0] - 2.0).abs() < 1e-14, "{:?}", x.chordal);
    }
    // diag(a, b) + z I, z = -b: sqrt(a^2 + 3 b^2) / (1 + b^2), also where |z| / 2^g is below the root of the smallest number; and
    // the reversed polynomial, where z is -1/b
    for (a, b) in [(1e200, 1e20), (1e300, 1e100), (1e160, 1.0), (1e250, 1e-20)] {
        let (p, q): ([f64; 4], [f64; 4]) = ([a, 0.0, 0.0, b], [1.0, 0.0, 0.0, 1.0]);
        let want = a / (1.0 + b * b);
        let x = polyeig(&[&p, &q], 2, ALL, &never).unwrap();
        let y = polyeig(&[&q, &p], 2, ALL, &never).unwrap();
        assert!((x.z[0].re / b + 1.0).abs() < 1e-14 && (x.chordal[0] / want - 1.0).abs() < 1e-13, "{a} {b} {:?}", x.chordal);
        assert!((y.z[1].re * b + 1.0).abs() < 1e-14 && (y.chordal[1] / want - 1.0).abs() < 1e-13, "{a} {b} {:?}", y.chordal);
    }
    // subnormal coefficients
    let x = polyeig(&[&[6e-320], &[-5e-320], &[1e-320]], 1, ALL, &never).unwrap();
    assert!((x.z[0].re - 2.0).abs() < 1e-2 && (x.z[1].re - 3.0).abs() < 1e-2);
    // no negative zeros
    let x = polyeig(&[&[0.0, 0.0, 0.0, -1.0], &[-1.0, 0.0, 0.0, 0.0]], 2, ALL, &never).unwrap();
    assert!(x.z.iter().chain(&x.x).all(|z| !(z.re == 0.0 && z.re.is_sign_negative()) && !(z.im == 0.0 && z.im.is_sign_negative())));
}

/// No negative zeros in the results: the argument of a negative number is pi, not -pi.
#[test]
fn no_negative_zeros() {
    let r = polyeig(&[&[1.0, 0.0, 0.0, 1.0], &[1.0, 0.0, 0.0, 0.25]], 2, ALL, &never).unwrap();
    assert!(r.z == [-C64::ONE, C64::new(-4.0, 0.0)] && r.alpha == [-C64::ONE; 2] && r.beta == [1.0, 0.25]);
    assert!(r.z.iter().chain(&r.alpha).all(|z| z.im.atan2(z.re) == std::f64::consts::PI), "{:?} {:?}", r.z, r.alpha);
}
