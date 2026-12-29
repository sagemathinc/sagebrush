//! The documented examples of MATLAB and SciPy, SciPy's edge cases as observed (tools/compare.py runs the large comparison).
mod common;
use common::*;
use ldl_bk::front::*;
use ldl_bk::*;

fn rows(n: usize, x: &[f64]) -> Mat<f64> {
    Mat::from_row_major(n, x.len().checked_div(n).unwrap_or(0), x).unwrap()
}
fn close(a: &Mat<f64>, n: usize, b: &[f64], t: f64) {
    let b = rows(n, b);
    assert!(a.data().len() == b.data().len() && a.data().iter().zip(b.data()).all(|(x, y)| (x - y).abs() <= t), "{a:?} {b:?}");
}
/// The example of MATLAB's page on a matrix that isn't symmetric: which triangle is read, and what 'upper' means.
#[test]
fn matlab_documentation() {
    let a = rows(3, &[2., -1., 0., -3., 2., -1., 0., -3., 1.]);
    for p in [Pivoting::Rook, Pivoting::BunchKaufman] {
        // the page's 'upper' example, and its first one, have no interchanges under either rule
        let f = matlab_ldl(&a, Triangle::Upper, p, &go).unwrap();
        close(&f.l, 3, &[1., -0.5, 0., 0., 1., -0.6667, 0., 0., 1.], 5e-5);
        close(&f.d, 3, &[2., 0., 0., 0., 1.5, 0., 0., 0., 0.3333], 5e-5);
        assert_eq!(f.p, [1, 2, 3]);
        let f = matlab_ldl(&rows(3, &[2., -1., 0., -1., 2., -1., 0., -1., 1.]), Triangle::Lower, p, &go).unwrap();
        close(&f.d, 3, &[2., 0., 0., 0., 1.5, 0., 0., 0., 0.3333], 5e-5);
        close(&f.p_matrix().unwrap(), 3, &[1., 0., 0., 0., 1., 0., 0., 0., 1.], 0.0);
        // x = P*(L'\(D\(L\(P'*b)))) of the second example
        let a = rows(3, &[2., -3., 4., -3., 2., -3., 4., -3., 1.]);
        let x = ldl(&a, &Options { pivoting: p, ..Options::default() }, &go).unwrap().solve(&rows(3, &[1., 0., 0.]), &go).unwrap();
        close(&x, 3, &[-0.4118, -0.5294, 0.0588], 5e-5);
    }
}
/// The page's `[L, D] = ldl(A)` for the same matrix: no interchange, D = diag(2, -2.5, 4.6), where both rules here would
/// have to accept 2 against 3 in the first column (2 >= 0.64 * 3) and -2.5 against 3 in the second.
#[test]
fn matlab_documentation_lower() {
    let a = rows(3, &[2., -1., 0., -3., 2., -1., 0., -3., 1.]);
    for p in [Pivoting::Rook, Pivoting::BunchKaufman] {
        let f = matlab_ldl(&a, Triangle::Lower, p, &go).unwrap();
        close(&f.l, 3, &[1., 0., 0., -1.5, 1., 0., 0., 1.2, 1.], 1e-15);
        close(&f.d, 3, &[2., 0., 0., 0., -2.5, 0., 0., 0., 4.6], 1e-15);
        assert_eq!(f.l_two_outputs().unwrap(), f.l);
    }
}
/// The identities of the page, with interchanges: P'AP = L D L' and A = L D L' (upper: P'AP = L'DL, A = L'DL).
#[test]
fn matlab_identities() {
    let mut r = Rng(31);
    for n in [1, 2, 9, 70] {
        let a = random::<C64>(&mut r, n, Symmetry::Hermitian);
        for t in [Triangle::Lower, Triangle::Upper] {
            let f = matlab_ldl(&a, t, Pivoting::Rook, &go).unwrap();
            let two = f.l_two_outputs().unwrap();
            let p = f.p_matrix().unwrap();
            let get = |m: &Mat<C64>, i, j| if t == Triangle::Lower { m.get(i, j).unwrap() } else { m.get(j, i).unwrap().conj() };
            for (l, permuted) in [(&f.l, true), (&two, false)] {
                for i in 0..n {
                    for j in 0..n {
                        let mut s = C64::default();
                        for k in 0..n {
                            for m in k.saturating_sub(1)..(k + 2).min(n) {
                                s = s + get(l, i, k) * f.d.get(k, m).unwrap() * get(l, j, m).conj();
                            }
                        }
                        let e = s - if permuted { a.get(f.p[i] - 1, f.p[j] - 1).unwrap() } else { a.get(i, j).unwrap() };
                        assert!(e.re.hypot(e.im) < 1e-13 * n as f64);
                    }
                    assert_eq!(p.get(f.p[i] - 1, i), Some(1.0));
                }
            }
            for i in 0..n {
                for j in 0..n {
                    assert!(if t == Triangle::Lower { i >= j } else { i <= j } || f.l.get(i, j) == Some(C64::default()));
                }
            }
            assert_eq!(p.data().iter().sum::<f64>(), n as f64);
        }
    }
}
/// The example in the docstring of scipy.linalg.ldl, lower=0.
#[test]
fn scipy_documentation() {
    let f = scipy_ldl(&rows(3, &[2., -1., 3., 0., 2., 0., 0., 0., 1.]), false, true, &go).unwrap();
    close(&f.lu, 3, &[0., 0., 1., 0., 1., -0.5, 1., 1., 1.5], 1e-15);
    close(&f.d, 3, &[-5., 0., 0., 0., 1.5, 0., 0., 0., 2.], 1e-15);
    assert_eq!(f.perm, [2, 1, 0]);
}
/// What SciPy 1.18.1 answered (see PROVENANCE.md).
#[test]
fn scipy_edges() {
    let i = |re, im| C64::new(re, im);
    let a = Mat::from_row_major(2, 2, &[i(1., 1.), i(1., 0.), i(1., 0.), i(3., 0.)]).unwrap();
    let f = scipy_ldl(&a, true, true, &go).unwrap();
    assert!(f.complex_warning && f.d.get(1, 1) == Some(i(2., 0.)) && f.perm == [0, 1]);
    assert!(!scipy_ldl(&a, true, false, &go).unwrap().complex_warning);
    let x = scipy_solve(&a, &Mat::new(2, 1, vec![i(1., 0.); 2]).unwrap(), false, true, &go).unwrap();
    assert_eq!(x.x.data(), [i(1., 0.), i(0., 0.)]);
    // NaN in either triangle
    for x in [[1., f64::NAN, 1., 3.], [1., 1., f64::NAN, 3.]] {
        assert_eq!(scipy_ldl(&rows(2, &x), true, true, &go).err(), Some(LdlError::NotFinite));
    }
    let z = scipy_ldl(&rows(2, &[0.; 4]), true, true, &go).unwrap();
    assert_eq!((z.lu.data(), z.d.data(), &z.perm[..]), (&[1., 0., 0., 1.][..], &[0.; 4][..], &[0, 1][..]));
    let b = rows(2, &[1., 1.]);
    for a in [[0., 0., 0., 1.], [1.; 4]] {
        assert!(matches!(scipy_solve(&rows(2, &a), &b, false, true, &go), Err(LdlError::Singular { .. })));
    }
    let s = scipy_solve(&rows(2, &[1., 1., 1., 1.0 + 3e-16]), &b, false, true, &go).unwrap();
    assert!(s.ill_conditioned && (s.rcond / 5.551115123125784e-17 - 1.0).abs() < 1e-12 && s.x.data() == [1., 0.]);
    // SciPy returns infinities and NaNs here without a warning
    assert_eq!(scipy_ldl(&rows(3, &[0., 1e-310, 0., 1e-310, 0., 1., 0., 1., 1.]), true, true, &go).err(), Some(LdlError::Overflow));
}
/// R: BunchKaufman of [[0, 1, 2], [1, 0, 3], [2, 3, 0]] has uplo "U" and perm 1 -2 -2 (Matrix 1.6-5).
#[test]
fn r_matrix() {
    let f = ldl(&rows(3, &[0., 1., 2., 1., 0., 3., 2., 3., 0.]), &Options { triangle: Triangle::Upper, order: Order::Backward, pivoting: Pivoting::BunchKaufman, ..Options::default() }, &go).unwrap();
    let l = f.lapack().unwrap();
    assert_eq!((l.ipiv, l.info), (vec![1, -2, -2], 0));
    close(&l.factors, 3, &[-4. / 3., 2. / 3., 1. / 3., 0., 0., 3., 0., 0., 0.], 1e-15);
}

/// Every loop of the SciPy front ends asks whether to stop: the count of calls grows with the columns, and stopping at any of them is an answer at once.
#[test]
fn scipy_front_ends_can_be_cancelled() {
    fn run<T: Scalar>(herm: bool) {
        use std::cell::Cell;
        let mut r = Rng(32);
        let s = if herm { Symmetry::Hermitian } else { Symmetry::Symmetric };
        let a = random::<T>(&mut r, 90, s);
        let count = |f: &dyn Fn(&dyn Fn() -> bool) -> Option<LdlError>| {
            let calls = Cell::new(0);
            assert_eq!(f(&|| { calls.set(calls.get() + 1); false }), None);
            let total = calls.get();
            for stop in (0..total).filter(|s| wide() || *s < 20 || s % 29 == 0 || *s + 5 > total) {
                let calls = Cell::new(0);
                assert_eq!(f(&|| { calls.set(calls.get() + 1); calls.get() > stop }), Some(LdlError::Cancelled), "{stop} of {total}");
                assert!(calls.get() == stop + 1);
            }
            total
        };
        let f = ldl(&a, &Options { symmetry: s, ..Options::default() }, &go).unwrap();
        for k in [1, 40, some(700, 270)] {
            let b = Mat::new(90, k, (0..90 * k).map(|_| T::from_parts(r.unit(), r.unit())).collect()).unwrap();
            let rest = count(&|c| f.solve(&b, c).err());
            let all = count(&|c| scipy_solve(&a, &b, true, herm, c).err());
            assert!(all >= rest + k, "{all} {rest} {k}");
        }
        assert!(count(&|c| scipy_ldl(&a, true, herm, c).err()) > 2);
        assert!(count(&|c| matlab_ldl(&a, Triangle::Upper, Pivoting::Rook, c).err()) > 1);
    }
    run::<f64>(true);
    run::<C64>(true);
    run::<C64>(false);
}
/// The fields of `MatlabLdl` are public: a p that is no permutation is an error, not a panic or a matrix.
#[test]
fn a_changed_matlab_result() {
    fn run<T: Scalar>() {
        let mut r = Rng(33);
        let f = matlab_ldl(&random::<T>(&mut r, 5, Symmetry::Hermitian), Triangle::Lower, Pivoting::Rook, &go).unwrap();
        for p in [vec![0; 5], vec![1, 2, 3, 4, 6], vec![1, 1, 2, 3, 4], vec![usize::MAX; 5], vec![1, 2, 3, 4, 0]] {
            let g = MatlabLdl { p, ..f.clone() };
            assert_eq!((g.p_matrix().err(), g.l_two_outputs().err()), (Some(LdlError::Shape), Some(LdlError::Shape)));
        }
        for p in [vec![], vec![1], vec![1, 2, 3, 4, 5, 6]] {
            assert_eq!(MatlabLdl { p, ..f.clone() }.l_two_outputs().err(), Some(LdlError::Shape));
        }
        let g = MatlabLdl { l: Mat::new(2, 1, vec![T::ONE; 2]).unwrap(), ..f };
        assert_eq!(g.l_two_outputs().err(), Some(LdlError::Shape));
    }
    run::<f64>();
    run::<C64>();
}
/// SciPy's solve doesn't ignore the imaginary part of the diagonal for n = 1 and assume_a='her' (it answers -0.5j here): a deviation, SPEC.md.
#[test]
fn scipy_solve_imaginary_diagonal_of_one() {
    let one = |re, im| Mat::new(1, 1, vec![C64::new(re, im)]).unwrap();
    assert_eq!(scipy_solve(&one(0., 2.), &one(1., 0.), false, true, &go).err(), Some(LdlError::Singular { pivot: 0 }));
    assert_eq!(scipy_solve(&one(4., 2.), &one(1., 0.), false, true, &go).unwrap().x, one(0.25, 0.));
    assert_eq!(scipy_solve(&one(0., 2.), &one(1., 0.), false, false, &go).unwrap().x, one(0., -0.5));
}

/// 2^-1074 M under Bunch-Kaufman, M of small integers: the MATLAB, SciPy and R factors are the same ones, D is what a double can hold, and P L D L' P' is A but for
/// one unit in each part at D's entries, which are checked in the integers' own scale. Solving is not touched by that.
#[test]
fn returned_factors_near_the_smallest_number() {
    fn run<T: Scalar>(seed: u64) {
        let mut r = Rng(seed);
        let mut unlike = 0;
        let cases = some(3000, 1000);
        for _ in 0..cases {
            let n = 2 + r.below(6);
            let k = [5, 9, 40][r.below(3)];
            let m = build::<T>(n, Symmetry::Hermitian, |_, _| T::from_parts(r.below(2 * k + 1) as f64 - k as f64, r.below(2 * k + 1) as f64 - k as f64));
            let a = build(n, Symmetry::Hermitian, |i, j| m.get(i, j).unwrap().scale(5e-324));
            let s = scipy_ldl(&a, true, true, &go).unwrap();
            let f = matlab_ldl(&a, Triangle::Lower, Pivoting::BunchKaufman, &go).unwrap();
            assert!(f.d == s.d && (0..n).all(|i| f.p[i] == s.perm[i] + 1));
            assert_eq!(f.l_two_outputs().unwrap(), s.lu);
            let big = |x: T| T::from_parts(x.re() * 2f64.powi(600) * 2f64.powi(474), x.im() * 2f64.powi(600) * 2f64.powi(474));
            let near = |i: usize, j: usize| f.d.get(i, j) != Some(T::default()) || i == j;
            for i in 0..n {
                for j in 0..n {
                    let (mut t, mut g) = (T::default(), 1.0);
                    for k in 0..n {
                        for l in k.saturating_sub(1)..(k + 2).min(n) {
                            let y = f.l.get(i, k).unwrap() * big(f.d.get(k, l).unwrap()) * f.l.get(j, l).unwrap().conj();
                            t = t + y;
                            g += y.re().abs() + y.im().abs();
                        }
                    }
                    let e = t - m.get(s.perm[i], s.perm[j]).unwrap();
                    let unit = if near(i, j) { 1.0 } else { 0.0 };
                    assert!(e.re().abs().max(e.im().abs()) <= unit + 1e-14 * g, "{i} {j} {e:?} {m:?}");
                }
            }
            if !T::COMPLEX {
                let q = r_bunch_kaufman(&Mat::new(n, n, a.data().iter().map(|x| x.re()).collect()).unwrap(), Triangle::Upper, &go).unwrap();
                let u = scipy_ldl(&a, false, true, &go).unwrap();
                assert!((0..n).all(|i| q.factors.get(i, i).unwrap() == u.d.get(i, i).unwrap().re()));
            }
            let g = ldl(&a, &Options { pivoting: Pivoting::BunchKaufman, ..Options::default() }, &go).unwrap();
            assert_eq!(g.inertia(), ldl(&m, g.options(), &go).unwrap().inertia());
            unlike += !g.d_is_exact() as usize;
        }
        assert!(unlike > cases / 6, "{unlike}");
    }
    run::<f64>(35);
    run::<C64>(36);
}
#[test]
fn r_front_end_is_the_lapack_format() {
    let mut r = Rng(37);
    for n in [1, 2, 7, 70] {
        let a = random::<f64>(&mut r, n, Symmetry::Hermitian);
        for (t, order) in [(Triangle::Upper, Order::Backward), (Triangle::Lower, Order::Forward)] {
            let o = Options { triangle: t, order, pivoting: Pivoting::BunchKaufman, ..Options::default() };
            assert_eq!(r_bunch_kaufman(&a, t, &go).unwrap(), ldl(&a, &o, &go).unwrap().lapack().unwrap());
        }
    }
}
