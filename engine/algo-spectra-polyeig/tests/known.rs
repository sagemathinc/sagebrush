//! Polynomials whose eigenvalues are known.
mod common;
use common::*;
use polyeig::*;

fn rows(n: usize, a: &[f64]) -> Vec<f64> {
    (0..n * n).map(|i| a[(i % n) * n + i / n]).collect()
}
const ALL: Options = Options { left: true, refine: true, rank_tol: None, scale: None };
fn near(z: C64, re: f64, im: f64, tol: f64) -> bool {
    (z - C64::new(re, im)).abs() <= tol
}

/// The example of MathWorks' page on polyeig: eigenvalues and condition numbers to the digits printed there.
#[test]
fn matlab() {
    let k = rows(4, &[-7., 2., 4., 0., 2., -4., 2., 0., 4., 2., -9., 3., 0., 0., 3., -3.]);
    let c = rows(4, &[0.4, 0., -0.3, 0., 0., 0., 0., 0., -0.3, 0., 0.5, -0.2, 0., 0., -0.2, 0.2]);
    let m = rows(4, &[3., 0., 0., 0., 0., 1., 0., 0., 0., 0., 3., 0., 0., 0., 0., 1.]);
    let r = polyeig(&[&k, &c, &m], 4, ALL, &never).unwrap();
    let want = [(0.3353, 10.1097), (-0.3466, 10.0519), (1.4752, 1.2922), (-1.6248, 1.2232), (2.0364, 0.7012), (-2.1536, 0.8609), (2.2279, 0.7855), (-2.4498, 0.5813)];
    for (j, (z, s)) in want.iter().enumerate() {
        assert!(near(r.z[j], *z, 0.0, 0.6e-4) && (r.chordal[j] - s).abs() < 0.6e-4, "{j} {:?} {}", r.z[j], r.chordal[j]);
    }
    assert!(r.worst < 2e-15 && r.scalings == 1 && r.refined == 0);
}

/// det P(z) = (2z - 1)(3z - 1)(z - 1)... : 1/3, 1/2, -i, i, 1 and infinity (Tisseur and Meerbergen, Section 3).
#[test]
fn exact_quadratic() {
    let m = rows(3, &[0., 6., 0., 0., 6., 0., 0., 0., 1.]);
    let c = rows(3, &[1., -6., 0., 2., -7., 0., 0., 0., 0.]);
    let k = rows(3, &[1., 0., 0., 0., 1., 0., 0., 0., 1.]);
    let r = polyeig(&[&k, &c, &m], 3, ALL, &never).unwrap();
    for (j, (x, y)) in [(1.0 / 3.0, 0.0), (0.5, 0.0), (0.0, -1.0), (0.0, 1.0), (1.0, 0.0)].into_iter().enumerate() {
        assert!(near(r.z[j], x, y, 1e-14), "{j} {:?}", r.z[j]);
    }
    assert!(r.z[5].re == f64::INFINITY && r.z[5].im == 0.0 && r.beta[5] == 0.0 && r.alpha[5] == C64::ONE);
    assert_eq!((r.zeros, r.infinite), (0, 1));
    assert!(r.kappa[5].is_nan() && r.chordal[5].is_finite() && r.kappa[0].is_finite());
    // its vector spans the null space of M: e_1
    assert!((r.x[15].re - 1.0).abs() < 1e-14 && r.x[16].abs() < 1e-14 && r.x[17].abs() < 1e-14, "{:?}", &r.x[15..]);
}

/// n = 1: roots of polynomials with known roots, also at both ends.
#[test]
fn scalars() {
    // (z - 1)(z - 2)(z - 3)(z + 4)
    let r = polyeig(&[&[-24.0], &[38.0], &[-13.0], &[-2.0], &[1.0]], 1, ALL, &never).unwrap();
    for (z, w) in r.z.iter().zip([1.0, 2.0, 3.0, -4.0]) {
        assert!(near(*z, w, 0.0, 1e-13), "{z:?}");
    }
    // 0 z^4 + z^3 + 2 z^2: 0, 0, -2, infinity
    let r = polyeig(&[&[0.0], &[0.0], &[2.0], &[1.0], &[0.0]], 1, ALL, &never).unwrap();
    assert_eq!(r.z[..3], [C64::ZERO, C64::ZERO, C64::new(-2.0, 0.0)]);
    assert_eq!((r.z[3].re, r.beta[3], r.zeros, r.infinite), (f64::INFINITY, 0.0, 2, 1));
    // a single power: z^2 with 1 below and above
    let r = polyeig(&[&[0.0], &[0.0], &[5.0], &[0.0]], 1, ALL, &never).unwrap();
    assert_eq!((r.zeros, r.infinite, r.z[1], r.beta[2], r.worst), (2, 1, C64::ZERO, 0.0, 0.0));
    // complex: (z - i)(z - 2i) = z^2 - 3i z - 2
    let r = polyeig(&[&[C64::new(-2.0, 0.0)], &[C64::new(0.0, -3.0)], &[C64::ONE]], 1, ALL, &never).unwrap();
    assert!(near(r.z[0], 0.0, 1.0, 1e-15) && near(r.z[1], 0.0, 2.0, 1e-15));
    // roots far apart, one group each
    let r = polyeig(&[&[1.0], &[1e60], &[1e10]], 1, ALL, &never).unwrap();
    assert!(near(r.z[0].scale(1e60), -1.0, 0.0, 1e-15) && near(r.z[1].scale(1e-50), -1.0, 0.0, 1e-15), "{:?}", r.z);
    assert_eq!(r.scalings, 2);
}

/// Degree 1 is the generalized problem A x = -z B x.
#[test]
fn degree_one() {
    let r = polyeig(&[&[2.0, 0.0, 0.0, -3.0], &[1.0, 0.0, 0.0, 1.0]], 2, ALL, &never).unwrap();
    assert!(r.z == [C64::new(-2.0, 0.0), C64::new(3.0, 0.0)] && r.worst == 0.0);
    let r = polyeig(&[&[1.0, 0.0, 0.0, 1.0], &[0.0, 0.0, 1.0, 0.0]], 2, ALL, &never).unwrap();
    // a Jordan block at infinity
    assert!(r.beta == [0.0, 0.0] && r.worst < 1e-15);
}

/// A chain of 60 masses, M = I, K = tridiag(-1, 2, -1) k, C = c I: z^2 + c z + k mu_j = 0, mu_j = 2 - 2 cos(j pi / 61).
#[test]
fn chain() {
    let n: usize = 60;
    let eye: Vec<f64> = (0..n * n).map(|i| (i % (n + 1) == 0) as u8 as f64).collect();
    for (c, k) in [(0.01, 1.0), (30.0, 1.0), (1e6, 1.0), (3.0, 1e8)] {
        let stiff: Vec<f64> = (0..n * n)
            .map(|i| match (i % n).abs_diff(i / n) {
                0 => 2.0 * k,
                1 => -k,
                _ => 0.0,
            })
            .collect();
        let damp: Vec<f64> = eye.iter().map(|x| c * x).collect();
        let r = polyeig(&[&stiff, &damp, &eye], n, ALL, &never).unwrap();
        assert!(r.worst < 1e-14, "{c} {}", r.worst);
        for j in 1..=n {
            let mu = k * (2.0 - 2.0 * (j as f64 * std::f64::consts::PI / (n + 1) as f64).cos());
            let s = c * c / 4.0 - mu;
            let want = if s >= 0.0 {
                let far = -c / 2.0 - s.sqrt();
                [C64::new(far, 0.0), C64::new(mu / far, 0.0)]
            } else {
                [C64::new(-c / 2.0, (-s).sqrt()), C64::new(-c / 2.0, -(-s).sqrt())]
            };
            for w in want {
                let (off, cond) = r.z.iter().zip(&r.kappa).map(|(z, k)| ((*z - w).abs() / w.abs(), *k)).fold((f64::INFINITY, 0.0), |m, x| if x.0 < m.0 { x } else { m });
                assert!(off <= 1e-14 * (cond + 10.0), "c {c} j {j}: {off} {cond}");
            }
        }
    }
}

/// Every polynomial with small integer entries: det P(z), expanded exactly, is a constant times prod (beta z - alpha).
#[test]
fn integer_determinants() {
    type P = Vec<i128>;
    fn mul(a: &P, b: &P) -> P {
        let mut c = vec![0; a.len() + b.len() - 1];
        a.iter().enumerate().for_each(|(i, x)| b.iter().enumerate().for_each(|(j, y)| c[i + j] += x * y));
        c
    }
    fn det(m: &[P], n: usize) -> P {
        if n == 1 {
            return m[0].clone();
        }
        let mut s: P = Vec::new();
        for c in 0..n {
            let minor: Vec<P> = (0..n * n).filter(|i| i % n != c && i / n != 0).map(|i| m[i].clone()).collect();
            let t = mul(&m[c], &det(&minor, n - 1));
            s.resize(s.len().max(t.len()), 0);
            t.iter().enumerate().for_each(|(i, x)| s[i] += if c % 2 == 0 { *x } else { -x });
        }
        s
    }
    let mut r = Rng(77);
    let (mut zeros, mut infinite, mut singular) = (0, 0, 0);
    for case in 0..6000 {
        let (n, d) = (1 + r.below(4), 1 + r.below(3));
        let sparse = 1 + r.below(3);
        let m: Vec<P> = (0..n * n).map(|_| (0..=d).map(|_| if r.below(sparse + 1) < sparse { r.below(7) as i128 - 3 } else { 0 }).collect()).collect();
        // (row by row there: the transposed polynomial has the same determinant)
        let a: Vec<Vec<f64>> = (0..=d).map(|i| m.iter().map(|p| p[i] as f64).collect()).collect();
        let exact = det(&m, n);
        let out = polyeig(&refs(&a), n, ALL, &never);
        if a.iter().flatten().all(|x| *x == 0.0) {
            assert_eq!(out, Err(Error::Zero));
            continue;
        }
        let out = out.unwrap();
        if exact.iter().all(|x| *x == 0) {
            assert!(out.regularity.singular, "case {case}");
            singular += 1;
            continue;
        }
        assert!(!out.regularity.singular, "case {case}");
        assert!(out.worst < 1e-13);
        // multiplicities of 0 and infinity: at least what the ranks show is exact
        let low = exact.iter().position(|x| *x != 0).unwrap();
        let high = n * d - exact.iter().rposition(|x| *x != 0).unwrap();
        assert!(out.zeros <= low && out.infinite <= high, "case {case}");
        (zeros, infinite) = (zeros + out.zeros, infinite + out.infinite);
        // prod (beta z - alpha), all factors of size 1
        let mut p = vec![C64::ONE];
        for (al, be) in out.alpha.iter().zip(&out.beta) {
            let mut q = vec![C64::ZERO; p.len() + 1];
            for (i, c) in p.iter().enumerate() {
                q[i] = q[i] - *c * *al;
                q[i + 1] = q[i + 1] + c.scale(*be);
            }
            p = q;
        }
        let top = (0..exact.len()).max_by_key(|i| exact[*i].abs()).unwrap();
        let f = p[top].unscale(exact[top] as f64);
        let size = p.iter().fold(0.0f64, |m, c| m.max(c.abs()));
        // how far the determinant is from vanishing altogether decides how well its coefficients are determined
        let bound: f64 = a.iter().map(|a| a.iter().map(|x| x * x).sum::<f64>().sqrt()).sum::<f64>().powi(n as i32) / exact[top].abs() as f64;
        for (i, c) in p.iter().enumerate() {
            let want = f.scale(*exact.get(i).unwrap_or(&0) as f64);
            assert!((*c - want).abs() <= 1e-13 * bound * size, "case {case} n {n} d {d}: coefficient {i} {c:?} {want:?} {bound}");
        }
    }
    assert!(zeros > 500 && infinite > 500 && singular > 100, "{zeros} {infinite} {singular}");
}
