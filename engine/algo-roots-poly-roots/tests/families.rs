//! Many polynomials, every method, refined or not: every claim goes to the exact check.
mod common;
use common::*;
use polyroots::*;

const ALL: [(Method, bool); 5] = [
    (Method::Dense, true),
    (Method::Structured, true),
    (Method::Polygon, true),
    (Method::Dense, false),
    (Method::Structured, false),
];
fn all(c: &[C64], what: &str, mut also: impl FnMut(&Roots, Method, bool)) {
    let real = c.iter().all(|c| c.im == 0.0);
    for (m, p) in ALL {
        let r = match roots_complex(c, opts(m, p), None) {
            Ok(r) => r,
            Err(Error::NoConvergence) if !p => continue,
            Err(e) => panic!("{what} {m:?} {p}: {e} {c:?}"),
        };
        if let Err(e) = verify(c, &r) {
            panic!("{what} {m:?} polish {p}: {e}\n{c:?}\n{r:?}");
        }
        assert!(!real || conjugate(&r), "{what} {m:?} {p}: not conjugate {:?}", r.roots);
        also(&r, m, p);
    }
}
fn rel(r: &Roots) -> f64 {
    r.roots.iter().zip(&r.radius).map(|(z, d)| if *d == 0.0 { 0.0 } else { d / z.abs() }).fold(0.0, f64::max)
}

#[test]
fn random_real_and_complex() {
    let mut g = Rng(1);
    for k in 0..60 {
        let n = 1 + k % 24;
        let a: Vec<f64> = (0..=n).map(|_| g.sym()).collect();
        all(&re(&a), "real", |r, _, p| assert!(!p || rel(r) < 1e-13, "{a:?} {r:?}"));
        let b: Vec<C64> = (0..=n).map(|_| C64::new(g.sym(), g.sym())).collect();
        all(&b, "complex", |r, _, p| assert!(!p || rel(r) < 1e-13, "{b:?}"));
    }
}
#[test]
fn wide_exponents() {
    let mut g = Rng(2);
    for k in 0..60 {
        let n = 2 + k % 12;
        let s = [5.0, 30.0, 120.0][k % 3];
        let a: Vec<f64> = (0..=n).map(|_| 10f64.powf(s * g.sym()) * if g.below(2) == 0 { 1.0 } else { -1.0 }).collect();
        all(&re(&a), "wide", |r, _, p| assert!(!p || rel(r) < 1e-13, "{a:?} {r:?}"));
    }
}
#[test]
fn clusters() {
    let mut g = Rng(3);
    for k in 0..40 {
        // real and complex clusters with other roots about
        let m = 2 + k % 3;
        let w = 10f64.powi(-(1 + (k % 5) as i32));
        let mut z: Vec<C64> = (0..m).map(|_| C64::new(1.0 + w * g.sym(), 0.0)).collect();
        z.extend((0..3).map(|_| C64::new(3.0 + g.sym(), 0.0)));
        let c = poly_from_roots(&z, None).unwrap();
        all(&c, "cluster", |r, _, p| assert!(!p || rel(r) < 1e-6, "{z:?} {:?} {:?}", r.roots, r.radius));
        for q in z.iter_mut() {
            q.im = w * g.sym();
        }
        let c = poly_from_roots(&z, None).unwrap();
        all(&c, "complex cluster", |r, _, p| assert!(!p || rel(r) < 1e-6));
    }
}
#[test]
fn exact_multiple_roots() {
    // products of powers of (x - integer), with integer coefficients below 2^53: found and proved
    for f in [vec![(1.0, 2)], vec![(1.0, 3)], vec![(-2.0, 3), (1.0, 2)], vec![(1.0, 12)], vec![(3.0, 4), (-1.0, 1), (5.0, 1)], vec![(1.0, 20)]] {
        let z: Vec<C64> = f.iter().flat_map(|&(r, m)| vec![C64::new(r, 0.0); m]).collect();
        let c = poly_from_roots(&z, None).unwrap();
        for m in [Method::Dense, Method::Structured, Method::Polygon] {
            let r = roots_complex(&c, opts(m, true), None).unwrap();
            verify(&c, &r).unwrap();
            for &(q, k) in &f {
                assert_eq!(r.roots.iter().filter(|w| **w == C64::new(q, 0.0)).count(), k, "{f:?} {m:?} {:?}", r.roots);
            }
            for i in 0..z.len() {
                assert!(r.multiplicity[i] == 1 || (r.radius[i] == 0.0 && r.condition[i] == f64::INFINITY), "{r:?}");
            }
        }
    }
    // (x^2 + 1)^3: complex, exact
    let r = roots_real(&[1.0, 0.0, 3.0, 0.0, 3.0, 0.0, 1.0], Options::default(), None).unwrap();
    assert_eq!(r.multiplicity, [3; 6]);
    assert!(r.roots.iter().all(|z| z.re == 0.0 && z.im.abs() == 1.0) && r.radius.iter().all(|x| *x == 0.0));
    // (x^2 - 2)^2: multiple but not at binary64 numbers; reported as clusters of two
    let r = roots_real(&[1.0, 0.0, -4.0, 0.0, 4.0], Options::default(), None).unwrap();
    assert_eq!(r.multiplicity, [2; 4]);
    assert!(r.roots.iter().zip(&r.radius).all(|(z, d)| (z.re.abs() - 2f64.sqrt()).abs() <= *d && *d < 1e-13 && *d > 0.0), "{r:?}");
}
#[test]
fn near_double_roots_are_told_apart() {
    let e = f64::EPSILON;
    // x^2 - 2x + 1 + d: 1 +- sqrt(-d)
    for (d, real) in [(4.0 * e, false), (-4.0 * e, true), (e, false), (-e / 2.0, true)] {
        let r = roots_real(&[1.0, -2.0, 1.0 + d], Options::default(), None).unwrap();
        assert_eq!(r.all_real(), real);
        let w = d.abs().sqrt();
        for z in &r.roots {
            let got = if real { (z.re - 1.0).abs() } else { z.im.abs() };
            assert!((got / w - 1.0).abs() < 1e-7, "{d:e} {z:?}");
        }
        assert_eq!(r.multiplicity, [1, 1]);
        assert!(r.condition[0] > 1e6 && r.backward_error[0] < 1e-16);
    }
}
#[test]
fn known_polynomials() {
    // Wilkinson 10 and 20: exact coefficients for 10; for 20 the rounded coefficients move the roots
    let z: Vec<C64> = (1..=10).map(|k| C64::new(k as f64, 0.0)).collect();
    let c = poly_from_roots(&z, None).unwrap();
    all(&c, "w10", |r, _, p| assert!(!p || rel(r) < 1e-17));
    let r = roots_complex(&c, Options::default(), None).unwrap();
    assert!((1..=10).all(|k| r.roots.contains(&C64::new(k as f64, 0.0))));
    let z: Vec<C64> = (1..=20).map(|k| C64::new(k as f64, 0.0)).collect();
    let c = poly_from_roots(&z, None).unwrap();
    all(&c, "w20", |r, _, p| {
        if p {
            assert!(rel(r) < 1e-14 && r.condition.iter().any(|k| *k > 1e12), "{r:?}")
        }
    });
    // Chebyshev T_n: cos((2k-1) pi/2n), coefficients from the recurrence (exact up to n = 30)
    let (mut a, mut b) = (vec![1.0], vec![0.0, 1.0]);
    for n in 2..=30usize {
        let mut c = vec![0.0; n + 1];
        for (k, v) in b.iter().enumerate() {
            c[k + 1] += 2.0 * v;
        }
        for (k, v) in a.iter().enumerate() {
            c[k] -= v;
        }
        (a, b) = (b, c);
        let h: Vec<f64> = b.iter().rev().copied().collect();
        let r = roots_real(&h, Options::default(), None).unwrap();
        assert!(r.all_real());
        let mut z: Vec<f64> = r.roots.iter().map(|z| z.re).collect();
        z.sort_by(f64::total_cmp);
        for (k, x) in z.iter().enumerate() {
            let t = -(core::f64::consts::PI * (2 * k + 1) as f64 / (2 * n) as f64).cos();
            assert!((x - t).abs() < 4e-16, "T_{n}: {x} {t}");
        }
    }
}
#[test]
fn roots_of_unity_do_not_stall() {
    // the companion matrix is orthogonal: plain shifts make no progress
    for n in [2usize, 3, 4, 5, 8, 16, 31, 64, 75, 76, 128, 257] {
        for s in [-1.0, 1.0] {
            let mut a = vec![0.0; n + 1];
            (a[0], a[n]) = (1.0, s);
            for m in [Method::Dense, Method::Structured, Method::Polygon] {
                let r = roots_real(&a, opts(m, true), None).unwrap();
                assert!(conjugate(&r));
                for z in &r.roots {
                    assert!((z.abs() - 1.0).abs() < 4e-16);
                    let t = z.im.atan2(z.re) * n as f64 / core::f64::consts::PI + if s > 0.0 { 1.0 } else { 0.0 };
                    assert!((t - 2.0 * (t / 2.0).round()).abs() < 1e-15 * 4.0 * n as f64, "{n} {z:?} {t}");
                }
                assert!(r.multiplicity.iter().all(|m| *m == 1));
            }
        }
    }
}
#[test]
fn high_degree() {
    let mut g = Rng(9);
    for n in [120usize, 400, 1000] {
        let a: Vec<f64> = (0..=n).map(|_| g.sym()).collect();
        let r = roots_real(&a, Options::default(), None).unwrap();
        assert_eq!(r.method, Method::Structured);
        assert!(rel(&r) < 3e-16 && conjugate(&r) && r.set_backward_error < 1e-13);
        let d = roots_real(&a, opts(Method::Polygon, true), None).unwrap();
        // the same set by other starting values
        for z in &d.roots {
            assert!(r.roots.iter().any(|w| (*w - *z).abs() <= 4e-16 * z.abs()));
        }
    }
}
/// Inputs where the rounding of the coefficients decides the roots (|p| falls below u S in a whole region). The first
/// version gave NoConvergence for most of these: a limit of 60 sweeps, and polygon points along one turn of a spiral.
#[test]
fn rounded_binomials_and_the_like() {
    let binomial = |n: usize| {
        let mut c = vec![1.0f64];
        for k in 0..n {
            c.push(c[k] * (n - k) as f64 / (k + 1) as f64);
        }
        c
    };
    let mut l: Vec<(String, Vec<f64>)> = [290, 355, 400, 500].map(|n| (format!("(x+1)^{n}"), binomial(n))).into();
    for n in [360usize, 420] {
        l.push((format!("pmf {n}"), binomial(n).iter().map(|c| c * 2f64.powi(-(n as i32))).collect()));
    }
    let z: Vec<C64> = (0..500).map(|k| C64::new(0.001 + 0.999 * k as f64 / 499.0, 0.0)).collect();
    l.push(("linspace".into(), poly_from_roots(&z, None).unwrap().iter().map(|c| c.re).collect()));
    let bell = |n: i32, s: f64| (0..=n).map(|j| (-((2 * j - n) as f64).powi(2) / (4.0 * s)).exp2()).collect::<Vec<_>>();
    l.push(("bell".into(), bell(600, 120.0)));
    // two of these a long way apart
    let b = binomial(150);
    let mut q = vec![0.0; 451];
    for (i, c) in b.iter().enumerate() {
        q[i] += c;
        q[i + 300] += c;
    }
    l.push(("two binomials".into(), q));
    for (name, c) in &l {
        let r = roots_real(c, Options::default(), None).unwrap();
        assert!(r.converged && r.roots.len() == c.len() - 1, "{name}");
        assert!(r.multiplicity.iter().all(|&m| m == 1) && rel(&r) < 1e-9, "{name} {:e}", rel(&r));
        assert!(conjugate(&r), "{name}");
        // Vieta: independent of the discs, to the accuracy the sum allows
        let (s, a) = r.roots.iter().fold((0.0, 0.0), |(s, a), z| (s + z.re, a + z.abs()));
        assert!((s + c[1] / c[0]).abs() < 1e-10 * a, "{name}: {s} {}", c[1] / c[0]);
    }
}
/// The first start (eigenvalues) leaves these with radii above the roots; another one resolves them.
#[test]
fn second_starts() {
    let mut c = vec![1.0f64];
    for k in 0..60 {
        c.push((c[k] * (60 - k) as f64 / (k + 1) as f64).round());
    }
    let r = roots_real(&c, Options::default(), None).unwrap();
    verify(&re(&c), &r).unwrap();
    assert!(r.converged && rel(&r) < 1e-9, "{:e}", rel(&r));
}
/// Points in all directions at every modulus: about 8 evaluations a root, where one turn of a spiral took over 60.
#[test]
fn polygon_starts_are_spread() {
    let mut c = vec![1.0f64];
    for k in 0..500 {
        c.push(c[k] * (500 - k) as f64 / (k + 1) as f64);
    }
    let k = std::cell::Cell::new(0usize);
    let f = || {
        k.set(k.get() + 1);
        false
    };
    roots_real(&c, Options::default(), Some(&f)).unwrap();
    assert!(k.get() < 25 * 500, "{}", k.get());
}
/// Balancing: small and large eigenvalues of a graded companion matrix come out accurate without refinement, as in NumPy.
#[test]
fn balanced_eigenvalues() {
    let mut g = Rng(21);
    for _ in 0..50 {
        let z: Vec<C64> = (0..12).map(|k| C64::new(10f64.powi(k - 6) * (1.0 + g.unit()), 0.0)).collect();
        let c = poly_from_roots(&z, None).unwrap();
        let r = roots_complex(&c, opts(Method::Dense, false), None).unwrap();
        assert!(r.converged && rel(&r) < 1e-10, "{:e}", rel(&r));
    }
}
/// Two real roots 6.5 ulps apart (found in a check review): too close to separate, so one component of 2, whatever the values
/// look like (here a complex pair). SPEC.md §7.6.
#[test]
fn closer_than_the_discs() {
    let c = [1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, -2e6, 4000.0, -2.0];
    let r = roots_real(&c, Options::default(), None).unwrap();
    verify(&re(&c), &r).unwrap();
    for (z, m) in r.roots.iter().zip(&r.multiplicity) {
        assert!((*m == 2) == ((*z - C64::new(1e-3, 0.0)).abs() < 1e-9), "{r:?}");
    }
}
/// An exact high-multiplicity product that double-word residuals don't separate comes back as one honest component.
#[test]
fn unresolved_cluster() {
    let z: Vec<C64> = [1.0, 2.0, 3.0].iter().flat_map(|&x| vec![C64::new(x, 0.0); 8]).collect();
    let c = poly_from_roots(&z, None).unwrap();
    let r = numpy_roots(&c, None).unwrap();
    verify(&c, &r).unwrap();
    assert!(r.roots.len() == 24 && r.radius.iter().all(|d| d.is_finite()));
    for w in &z {
        assert!(r.roots.iter().zip(&r.radius).any(|(v, d)| (*v - *w).abs() <= *d));
    }
}
