//! tests/data/exact.txt (tools/gen_cases.py): exact inertias and determinants of integer matrices, smallest eigenvalues
//! from mpmath; and check/'s own exact elimination.
mod common;
use common::*;
use ldl_bk::*;

struct Case {
    name: String,
    n: usize,
    complex: bool,
    inertia: Inertia,
    det: f64,
    gap: f64,
    x: Vec<f64>,
}
fn cases() -> Vec<Case> {
    include_str!("data/exact.txt")
        .lines()
        .map(|l| {
            let w: Vec<&str> = l.split_whitespace().collect();
            let u = |i: usize| w[i].parse::<usize>().unwrap();
            let f = |i: usize| w[i].parse::<f64>().unwrap();
            Case { name: w[0].into(), n: u(1), complex: u(2) == 1, inertia: Inertia { positive: u(3), negative: u(4), zero: u(5) }, det: f(6), gap: f(7), x: (8..w.len()).map(f).collect() }
        })
        .collect()
}
fn one<T: Scalar>(c: &Case, a: &Mat<T>) -> (usize, usize) {
    let (mut certified, mut regular) = (0, 0);
    let norm: f64 = pairs(a).iter().map(|x| x.0 * x.0 + x.1 * x.1).sum::<f64>().sqrt();
    for o in every(Symmetry::Hermitian) {
        let f = ldl(a, &o, &go).unwrap();
        claim(a, &f).verify(tol(c.n)).unwrap();
        let cert = certify_inertia(a, &f, &go).unwrap();
        assert_eq!(cert.inertia, f.inertia().unwrap());
        let e = backward_error_bound(a, &f, &go).unwrap();
        assert_eq!(e, cert.error_bound);
        assert!(claim(a, &f).residual() * norm <= e * (1.0 + 1e-6) + 1e-14 * norm && e <= 1e-12 * norm.max(1.0), "{} {e}", c.name);
        assert!(cert.smallest_eigenvalue_bound <= c.gap * (1.0 + 1e-15) || c.n == 0, "{}", c.name);
        if c.inertia.zero == 0 {
            regular += 1;
            certified += cert.certified as usize;
            assert_eq!(f.inertia().unwrap(), c.inertia, "{}", c.name);
            // every eigenvalue is at least 1/|A|^(n-1) as |det| >= 1; the determinant to a relative error by conditioning
            let d = f.det().value();
            let t = 1e-14 * c.n as f64 * norm / c.gap.max(1e-300);
            assert!((d.re() - c.det).abs() <= (t * c.det.abs()).max(1e-300), "{}: det {} for {}", c.name, d.re(), c.det);
            assert!(d.im().abs() <= t * c.det.abs());
            // solve against a known solution
            let r = Mat::new(c.n, 1, (0..c.n).map(|i| T::from_re(i as f64 - 1.5)).collect()).unwrap();
            let b: Vec<T> = (0..c.n).map(|i| (0..c.n).fold(T::default(), |s, j| s + a.get(i, j).unwrap() * r.data()[j])).collect();
            let x = f.solve(&Mat::new(c.n, 1, b).unwrap(), &go).unwrap();
            let t = 1e-14 * c.n as f64 * norm / c.gap.max(1e-300) * c.n as f64;
            assert!(x.data().iter().zip(r.data()).all(|(x, y)| (x.re() - y.re()).abs() + (x.im() - y.im()).abs() <= t), "{}", c.name);
        } else {
            assert!(!cert.certified, "{}: a singular matrix certified", c.name);
        }
    }
    (certified, regular)
}
#[test]
fn exact_cases() {
    let (mut certified, mut regular) = (0, 0);
    let cs = cases();
    assert_eq!(cs.len(), 179);
    for c in &cs {
        let (x, y) = if c.complex {
            one(c, &Mat::new(c.n, c.n, c.x.chunks(2).map(|v| C64::new(v[0], v[1])).collect()).unwrap())
        } else {
            let e = ldl_check::exact(c.n, &c.x.iter().map(|x| *x as i64).collect::<Vec<_>>());
            assert_eq!(e.map(|e| (e.0, e.1 as f64)), Some(((c.inertia.positive, c.inertia.negative, c.inertia.zero), c.det)), "{}", c.name);
            one(c, &Mat::new(c.n, c.n, c.x.clone()).unwrap())
        };
        certified += x;
        regular += y;
    }
    println!("{certified} of {regular} factorizations of nonsingular matrices certified");
    assert_eq!(certified, regular);
}
/// The three cases of the specification, and exact zeros in integer elimination.
#[test]
fn by_hand() {
    let f = |n: usize, x: &[f64]| ldl(&Mat::new(n, n, x.to_vec()).unwrap(), &Options::default(), &go).unwrap();
    let a = f(2, &[0., 1., 1., 0.]);
    assert_eq!((a.block_sizes().unwrap(), a.inertia().unwrap()), (vec![2, 0], Inertia { positive: 1, negative: 1, zero: 0 }));
    let a = f(3, &[1., 0., 0., 0., -2., 0., 0., 0., 0.]);
    assert_eq!(a.inertia().unwrap(), Inertia { positive: 1, negative: 1, zero: 1 });
    assert_eq!((a.zero_pivot(), a.det().value(), a.rcond(&go).unwrap()), (Some(2), 0.0, 0.0));
    assert_eq!(a.solve(&Mat::new(3, 1, vec![1.0; 3]).unwrap(), &go).err(), Some(LdlError::Singular { pivot: 2 }));
    // the elimination goes on after a zero pivot
    let a = f(3, &[0., 0., 0., 0., 0., 1., 0., 1., 0.]);
    assert_eq!((a.zero_pivot(), a.inertia().unwrap()), (Some(0), Inertia { positive: 1, negative: 1, zero: 1 }));
    let a = f(4, &[1.0; 16]);
    assert_eq!(a.inertia().unwrap(), Inertia { positive: 1, negative: 0, zero: 3 });
}
/// KKT matrices [[H, B^T], [B, 0]], H positive definite of order n, B of full rank m: inertia (n, m, 0), certified.
#[test]
fn kkt() {
    let mut r = Rng(11);
    for (n, m) in [(1, 1), (6, 3), (40, 24), (70, 70), (150, 50)] {
        let a = build(n + m, Symmetry::Hermitian, |i, j| if j >= n { 0.0 } else if i >= n { r.unit() + if i - n == j { 6.0 } else { 0.0 } } else if i == j { 4.0 } else { r.unit() / n as f64 });
        for o in every(Symmetry::Hermitian) {
            let f = ldl(&a, &o, &go).unwrap();
            let c = certify_inertia(&a, &f, &go).unwrap();
            assert_eq!((c.inertia, c.certified), (Inertia { positive: n, negative: m, zero: 0 }, true));
        }
    }
}
/// The certificate must not be given to a singular matrix, nor to a nonsingular one for a wrong inertia.
#[test]
fn certificate_is_careful() {
    // rank n - 1, all of whose computed pivots are nonzero for many seeds
    let mut r = Rng(12);
    for n in [3, 8, 20] {
        for _ in 0..50 {
            let b: Vec<f64> = (0..n * n).map(|_| (r.below(19) as f64) - 9.0).collect();
            let a = build(n, Symmetry::Hermitian, |i, j| (0..n - 1).map(|l| b[i + l * n] * b[j + l * n] * if l % 2 == 0 { 1.0 } else { -1.0 }).sum::<f64>());
            for o in every(Symmetry::Hermitian).into_iter().step_by(3) {
                assert!(!certify_inertia(&a, &ldl(&a, &o, &go).unwrap(), &go).unwrap().certified);
            }
        }
    }
    // the factorization of one matrix offered for another
    let a = Mat::new(2, 2, vec![1.0, 0.0, 0.0, -1.0]).unwrap();
    let b = Mat::new(2, 2, vec![1.0, 0.0, 0.0, 1.0]).unwrap();
    let c = certify_inertia(&b, &ldl(&a, &Options::default(), &go).unwrap(), &go).unwrap();
    assert!(!c.certified && c.error_bound >= 2.0);
}
/// S A S with S diagonal, powers of 2 between 2^-k and 2^k: exact in doubles, and by Sylvester's law of A's inertia, however badly
/// scaled. A certificate, when given, must agree, and a singular matrix must not get one.
#[test]
fn badly_scaled_congruences() {
    let mut r = Rng(13);
    let (mut certified, mut right, mut all, mut wrong_uncertified, mut wrong_regular) = (0, 0, 0, 0, 0);
    for c in cases().iter().filter(|c| !c.complex && c.n > 0) {
        for k in [3, 12, 40, 200, 480] {
            let s: Vec<f64> = (0..c.n).map(|_| 2f64.powi(r.below(2 * k + 1) as i32 - k as i32)).collect();
            let a = build(c.n, Symmetry::Hermitian, |i, j| c.x[i + j * c.n] * s[i] * s[j]);
            for o in every(Symmetry::Hermitian).into_iter().step_by(3) {
                let f = ldl(&a, &o, &go).unwrap();
                let t = certify_inertia(&a, &f, &go).unwrap();
                all += 1;
                certified += t.certified as usize;
                let ok = t.inertia == c.inertia;
                right += ok as usize;
                wrong_uncertified += (!ok && !t.certified) as usize;
                wrong_regular += (!ok && c.inertia.zero == 0) as usize;
                assert!(!t.certified || (ok && c.inertia.zero == 0), "{} {k} {t:?}", c.name);
            }
        }
    }
    println!("{all} factorizations: {right} inertias right, {certified} certified, {wrong_uncertified} wrong ({wrong_regular} of nonsingular matrices) and none of them certified");
    assert!(certified > all / 10 && right + wrong_uncertified == all);
}
