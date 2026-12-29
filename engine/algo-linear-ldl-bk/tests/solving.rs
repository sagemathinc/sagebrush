//! Solves, inverse, determinant, condition estimate, errors, cancellation, shapes.
mod common;
use common::*;
use ldl_bk::*;
use std::cell::Cell;
use Symmetry::*;

fn abs<T: Scalar>(x: T) -> f64 {
    x.re().hypot(x.im())
}
fn mul<T: Scalar>(a: &Mat<T>, b: &Mat<T>) -> Vec<T> {
    let (m, k, n) = (a.rows(), a.cols(), b.cols());
    let mut c = vec![T::default(); m * n];
    for j in 0..n {
        for l in 0..k {
            for i in 0..m {
                c[i + j * m] = c[i + j * m] + a.data()[i + l * m] * b.data()[l + j * k];
            }
        }
    }
    c
}
fn norm1<T: Scalar>(n: usize, x: &[T]) -> f64 {
    x.chunks(n).map(|c| c.iter().map(|x| abs(*x)).sum()).fold(0.0, f64::max)
}
fn solving<T: Scalar>(s: Symmetry) {
    let mut r = Rng(21);
    for n in if wide() { vec![1, 2, 3, 20, 48, 49, 100, 150] } else { vec![1, 2, 20, 48, 70] } {
        let a = random::<T>(&mut r, n, s);
        for o in every(s).into_iter().step_by(2) {
            let f = ldl(&a, &o, &go).unwrap();
            for k in [1, 3, 4, 30] {
                let b = Mat::new(n, k, (0..n * k).map(|_| T::from_parts(r.unit(), r.unit())).collect()).unwrap();
                let x = f.solve(&b, &go).unwrap();
                let ax = mul(&a, &x);
                for j in 0..k {
                    let (mut res, mut xn) = (0.0f64, 0.0);
                    for i in 0..n {
                        res = res.max(abs(ax[i + j * n] - b.data()[i + j * n]));
                        xn += abs(x.data()[i + j * n]);
                    }
                    // backward error: |A x - b| <= c n u |A|_1 |x|_1
                    assert!(res <= tol(n) * (norm1(n, a.data()) * xn), "{n} {k} {o:?}");
                }
            }
            let inv = f.inverse(&go).unwrap();
            let id = mul(&a, &inv);
            let (na, ni) = (norm1(n, a.data()), norm1(n, inv.data()));
            for j in 0..n {
                for i in 0..n {
                    let e = if i == j { T::ONE } else { T::default() };
                    assert!(abs(id[i + j * n] - e) <= tol(n) * na * ni);
                    let y = inv.data()[j + i * n];
                    assert_eq!(inv.data()[i + j * n], if s == Hermitian { y.conj() } else { y });
                }
            }
            let (rc, exact) = (f.rcond(&go).unwrap(), 1.0 / na / ni);
            assert!(rc >= exact * (1.0 - 1e-6) && rc <= 5.0 * exact, "{rc} {exact}");
            assert!((f.norm1() - na).abs() <= 1e-13 * na);
        }
    }
}
#[test]
fn solving_real() {
    solving::<f64>(Hermitian);
}
#[test]
fn solving_hermitian() {
    solving::<C64>(Hermitian);
}
#[test]
fn solving_complex_symmetric() {
    solving::<C64>(Symmetric);
}
#[test]
fn determinants() {
    // [[1, i], [i, 1]]: complex symmetric 2, Hermitian [[1, -i], [i, 1]]: 0
    let i = C64::new(0.0, 1.0);
    let o = C64::new(1.0, 0.0);
    let a = Mat::new(2, 2, vec![o, i, i, o]).unwrap();
    let f = ldl(&a, &Options { symmetry: Symmetric, ..Options::default() }, &go).unwrap();
    assert_eq!(f.det().value(), C64::new(2.0, 0.0));
    let f = ldl(&a, &Options::default(), &go).unwrap();
    assert_eq!((f.det().value(), f.zero_pivot()), (C64::new(0.0, 0.0), Some(1)));
    // 2^2000: as a number infinite, as a mantissa and an exponent exact; and so is its logarithm
    let a = build(1000, Hermitian, |i, j| if i == j { if i == 0 { -4.0 } else { 4.0 } } else { 0.0 });
    let d = ldl(&a, &Options::default(), &go).unwrap().det();
    assert_eq!(d, Det { mantissa: -1.0, exponent: 2000 });
    assert_eq!(d.value(), f64::NEG_INFINITY);
    let (s, l) = d.sign_log();
    assert!(s == -1.0 && (l - 2000.0 * std::f64::consts::LN_2).abs() < 1e-12);
    assert_eq!(ldl(&Mat::<f64>::new(1, 1, vec![0.0]).unwrap(), &Options::default(), &go).unwrap().det().sign_log(), (0.0, f64::NEG_INFINITY));
}
#[test]
fn empty_and_one() {
    let e = Mat::<f64>::new(0, 0, vec![]).unwrap();
    for o in every(Hermitian) {
        let f = ldl(&e, &o, &go).unwrap();
        assert_eq!((f.n(), f.perm().unwrap().len(), f.det().value(), f.rcond(&go).unwrap()), (0, 0, 1.0, f64::INFINITY));
        assert_eq!(f.inertia().unwrap(), Inertia { positive: 0, negative: 0, zero: 0 });
        assert_eq!(f.solve(&Mat::new(0, 3, vec![]).unwrap(), &go).unwrap().cols(), 3);
        assert!(certify_inertia(&e, &f, &go).unwrap().certified);
        f.inverse(&go).unwrap();
        f.lapack().unwrap();
        let g = ldl(&Mat::new(1, 1, vec![-3.0]).unwrap(), &o, &go).unwrap();
        assert_eq!((g.d().unwrap().data(), g.factor().unwrap().data(), g.perm().unwrap()), (&[-3.0][..], &[1.0][..], vec![0]));
        assert_eq!(g.inverse(&go).unwrap().data(), [-1.0 / 3.0]);
        assert_eq!(g.rcond(&go).unwrap(), 1.0);
    }
}
#[test]
fn errors() {
    let o = Options::default();
    let e = |r: Result<Ldl<f64>, LdlError>| r.err().unwrap();
    assert_eq!(e(ldl(&Mat::new(2, 3, vec![0.0; 6]).unwrap(), &o, &go)), LdlError::NotSquare);
    assert_eq!(e(ldl(&Mat::new(0, 3, vec![]).unwrap(), &o, &go)), LdlError::NotSquare);
    assert_eq!(Mat::new(2, 2, vec![0.0; 3]).err(), Some(LdlError::Shape));
    assert_eq!(Mat::<f64>::new(usize::MAX, 2, vec![]).err(), Some(LdlError::Shape));
    for x in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        assert_eq!(e(ldl(&Mat::new(2, 2, vec![1.0, x, 1.0, 1.0]).unwrap(), &o, &go)), LdlError::NotFinite);
        ldl(&Mat::new(2, 2, vec![1.0, 1.0, x, 1.0]).unwrap(), &o, &go).unwrap();
        let f = ldl(&Mat::new(1, 1, vec![1.0]).unwrap(), &o, &go).unwrap();
        assert_eq!(f.solve(&Mat::new(1, 1, vec![x]).unwrap(), &go).err(), Some(LdlError::NotFinite));
        assert_eq!(f.solve(&Mat::new(2, 1, vec![1.0; 2]).unwrap(), &go).err(), Some(LdlError::Shape));
    }
    // a Hermitian diagonal with an imaginary part
    let z = |x, y| C64::new(x, y);
    let a = Mat::new(2, 2, vec![z(1., 0.), z(1., 2.), z(1., -2.), z(3., 1.)]).unwrap();
    for order in [Order::Forward, Order::Backward] {
        assert_eq!(ldl(&a, &Options { order, ..o }, &go).err(), Some(LdlError::ComplexDiagonal { index: 1 }));
        let f = ldl(&a, &Options { order, ignore_imaginary_diagonal: true, ..o }, &go).unwrap();
        let b = Mat::new(2, 2, vec![z(1., 0.), z(1., 2.), z(1., -2.), z(3., 0.)]).unwrap();
        claim(&b, &f).verify(1e-15).unwrap();
        // and for a complex symmetric matrix it is an entry like any other
        ldl(&a, &Options { order, symmetry: Symmetric, ..o }, &go).unwrap();
    }
    // a solution out of range
    let f = ldl(&Mat::new(1, 1, vec![1e-300]).unwrap(), &o, &go).unwrap();
    assert_eq!(f.solve(&Mat::new(1, 1, vec![1e300]).unwrap(), &go).err(), Some(LdlError::Overflow));
    assert_eq!(f.solve(&Mat::new(1, 1, vec![1e-300]).unwrap(), &go).unwrap().data(), [1.0]);
}
#[test]
fn cancel_everywhere() {
    let mut r = Rng(22);
    let a = random::<f64>(&mut r, 150, Hermitian);
    let f = ldl(&a, &Options::default(), &go).unwrap();
    let b = random::<f64>(&mut r, 150, Hermitian);
    let runs: Vec<Box<dyn Fn(&dyn Fn() -> bool) -> Option<LdlError>>> = vec![
        Box::new(|c| ldl(&a, &Options::default(), c).err()),
        Box::new(|c| ldl(&a, &Options { block: 1, pivoting: Pivoting::BunchKaufman, ..Options::default() }, c).err()),
        Box::new(|c| f.solve(&b, c).err()),
        Box::new(|c| f.inverse(c).err()),
        Box::new(|c| f.rcond(c).err()),
        Box::new(|c| certify_inertia(&a, &f, c).err()),
        Box::new(|c| backward_error_bound(&a, &f, c).err()),
    ];
    for run in &runs {
        let calls = Cell::new(0);
        assert_eq!(run(&|| {
            calls.set(calls.get() + 1);
            false
        }), None);
        let total = calls.get();
        assert!(total >= 2);
        for stop in 0..total {
            let calls = Cell::new(0);
            assert_eq!(run(&|| {
                calls.set(calls.get() + 1);
                calls.get() > stop
            }), Some(LdlError::Cancelled));
        }
    }
}

/// Matrices of 0, 1, -1 (and i, -i) plus a tiny perturbation, often singular but for it: rcond against the 1-norm of the computed inverse.
/// The null vectors are small integers, which the usual starts of the estimator can miss altogether.
#[test]
fn rcond_of_nearly_singular_integer_matrices() {
    fn run<T: Scalar>(s: Symmetry, seed: u64) -> (usize, f64) {
        let mut r = Rng(seed);
        let (mut near, mut worst) = (0, 1.0f64);
        let cases = some(8000, 2500);
        for _ in 0..cases {
            let n = 2 + r.below(9);
            let eps = [1e-6, 1e-9, 1e-11][r.below(3)];
            let a = build(n, s, |_, _| {
                let k = if T::COMPLEX { r.below(6) } else { r.below(4) };
                let t = [T::default(), T::ONE, -T::ONE, T::default(), T::from_parts(0.0, 1.0), T::from_parts(0.0, -1.0)][k];
                t + T::from_parts(r.unit() * eps, r.unit() * eps)
            });
            let norm = |m: &Mat<T>| m.data().chunks(n).map(|c| c.iter().map(|x| x.re().hypot(x.im())).sum::<f64>()).fold(0.0, f64::max);
            for pivoting in [Pivoting::BunchKaufman, Pivoting::Rook] {
                let f = ldl(&a, &Options { symmetry: s, pivoting, ..Options::default() }, &go).unwrap();
                let truth = 1.0 / (norm(&a) * norm(&f.inverse(&go).unwrap()));
                let q = f.rcond(&go).unwrap();
                near += (truth < 1e-5) as usize;
                // a lower bound of the norm of the inverse; the inverse itself is good to about 1e-16 / rcond
                assert!(q >= truth * (1.0 - 1e-15 / truth - 1e-12), "{q} {truth}");
                worst = worst.max(q / truth);
            }
        }
        assert!(near > cases / 8);
        (near, worst)
    }
    for (near, worst) in [run::<f64>(Hermitian, 81), run::<C64>(Hermitian, 82), run::<C64>(Symmetric, 83)] {
        println!("{near} nearly singular, rcond at most {worst} times too large");
        assert!(worst < 10.0, "{near} {worst}");
    }
}

/// Bunch-Kaufman's inertia of a singular matrix is decided by rounding: the reviewers' matrix, and the rate among small ones. The
/// certificate never vouches for a wrong one.
#[test]
fn inertia_of_singular_integer_matrices_is_uncertain() {
    let x = [13, -12, -2, -12, 13, 3, -2, 3, 1];
    assert_eq!(ldl_check::exact(3, &x), Some(((2, 0, 1), 0)));
    let a = Mat::new(3, 3, x.map(|x| x as f64).to_vec()).unwrap();
    let f = ldl(&a, &Options { pivoting: Pivoting::BunchKaufman, ..Options::default() }, &go).unwrap();
    assert_eq!(f.inertia().unwrap(), Inertia { positive: 3, negative: 0, zero: 0 });
    assert!(f.zero_pivot().is_none() && f.solve(&Mat::new(3, 1, vec![1.0, 0.0, 0.0]).unwrap(), &go).is_ok());
    assert!(f.rcond(&go).unwrap() < 1e-15);
    assert!(!certify_inertia(&a, &f, &go).unwrap().certified);
    let mut r = Rng(91);
    let (mut singular, mut wrong) = (0, 0);
    let cases = some(2000, 700);
    while singular < cases {
        let low: Vec<i64> = (0..9).map(|_| r.below(27) as i64 - 13).collect();
        let x: Vec<i64> = (0..9).map(|k| low[(k % 3).max(k / 3) + 3 * (k % 3).min(k / 3)]).collect();
        let (truth, det) = ldl_check::exact(3, &x).unwrap();
        if det != 0 {
            continue;
        }
        singular += 1;
        let a = Mat::new(3, 3, x.iter().map(|x| *x as f64).collect()).unwrap();
        for pivoting in [Pivoting::BunchKaufman, Pivoting::Rook] {
            let f = ldl(&a, &Options { pivoting, ..Options::default() }, &go).unwrap();
            let i = f.inertia().unwrap();
            wrong += ((i.positive, i.negative, i.zero) != truth) as usize;
            assert!(!certify_inertia(&a, &f, &go).unwrap().certified, "{x:?}");
        }
    }
    println!("{wrong} of {} inertias of singular 3 x 3 matrices wrong", 2 * singular);
    assert!(wrong > singular / 5);
}

/// SPEC.md, "Determinant": of a Hermitian matrix the exact one is real, the computed one can have an imaginary part of rounding size. The first matrix, whose
/// determinant is 2516, has one; the exact values are the checker's, for its real form [[R, -M], [M, R]], whose determinant is the square.
#[test]
fn determinant_of_a_hermitian_matrix_is_real_but_for_rounding() {
    let z = |x: f64, y: f64| C64::new(x, y);
    let first = build(3, Hermitian, |i, j| [z(-8., 0.), z(-8., 8.), z(-4., 0.), z(-9., 0.), z(1., 9.), z(-1., 0.)][i * (i + 1) / 2 + j]);
    let mut all = vec![first];
    let mut r = Rng(95);
    for _ in 0..300 {
        let mut v = || r.below(19) as f64 - 9.0;
        all.push(build(3, Hermitian, |_, _| z(v(), v())));
    }
    let mut imaginary = 0;
    for (t, a) in all.iter().enumerate() {
        let x: Vec<i64> = (0..36).map(|k| { let (i, j) = (k % 6, k / 6); let y = a.get(i % 3, j % 3).unwrap(); (if i / 3 == j / 3 { y.re } else if i < 3 { -y.im } else { y.im }) as i64 }).collect();
        let square = ldl_check::exact(6, &x).unwrap().1 as f64;
        for o in every(Hermitian).into_iter().step_by(5) {
            let d = ldl(a, &o, &go).unwrap().det();
            let (v, (s, _)) = (d.value(), d.sign_log());
            assert!((v.re.abs() - square.sqrt()).abs() < 1e-12 * (1.0 + square.sqrt()) && v.im.abs() <= 1e-15 * v.re.abs() && s.im.abs() <= 1e-15, "{v:?} {square}");
            assert!(t > 0 || (v.re - 2516.0).abs() < 1e-11);
            imaginary += (v.im != 0.0) as usize;
        }
    }
    assert!(imaginary > 0);
}

/// A stated limit (SPEC.md, "Solve"): normwise accuracy, column by column; a tiny entry of B beside a huge one can lose its digits, not so in a column of its own.
#[test]
fn solves_are_normwise() {
    let f = ldl(&Mat::new(2, 2, vec![1.0, 0.0, 0.0, 1e-80]).unwrap(), &Options::default(), &go).unwrap();
    let x = f.solve(&Mat::new(2, 2, vec![1e305, 1e-18, 0.0, 1e-18]).unwrap(), &go).unwrap();
    let x = x.data();
    assert!(x[0] == 1e305 && (x[1] / 1e62 - 1.0).abs() < 0.2 && (x[3] / 1e62 - 1.0).abs() < 1e-15, "{x:?}");
}
