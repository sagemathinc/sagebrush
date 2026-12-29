//! Every family of matrices under every option, checked by check/.
mod common;
use common::*;
use ldl_bk::*;
use Symmetry::*;

fn all<T: Scalar>(name: &str, a: &Mat<T>, s: Symmetry) {
    let truth = (a.rows() <= 40 && (s == Hermitian || !T::COMPLEX)).then(|| {
        let w = ldl_check::eigenvalues(a.rows(), &pairs(a));
        let big = w.iter().fold(0.0f64, |m, x| m.max(x.abs()));
        let gap = w.iter().fold(f64::INFINITY, |m: f64, x| m.min(x.abs())) / big;
        (w.iter().filter(|x| **x > 0.0).count(), w.iter().filter(|x| **x < 0.0).count(), 0, gap)
    });
    for o in every(s) {
        let f = ldl(a, &o, &go).unwrap_or_else(|e| panic!("{name} {o:?}: {e}"));
        let c = claim(a, &f);
        c.verify(tol(a.rows())).unwrap_or_else(|e| panic!("{name} n = {} {o:?}: {e:?}", a.rows()));
        if o.pivoting == Pivoting::Rook {
            assert!(f.factor_max() < 2.79);
        }
        match (f.inertia(), truth) {
            (Ok(i), Some((p, m, z, gap))) if gap > 1e-12 => c.verify_inertia((i.positive, i.negative, i.zero), (p, m, z)).unwrap(),
            (Ok(i), _) => assert_eq!((i.positive, i.negative, i.zero), c.d_inertia()),
            (Err(e), _) => assert!(e == LdlError::NotHermitian && T::COMPLEX && s == Symmetric),
        }
    }
}
const SIZES: [usize; 22] = [0, 1, 2, 3, 4, 5, 7, 8, 13, 24, 40, 47, 48, 49, 50, 63, 64, 65, 97, 112, 113, 161];

fn random_family<T: Scalar>(s: Symmetry) {
    let mut r = Rng(1);
    for n in SIZES.into_iter().filter(|n| wide() || [0, 1, 2, 3, 4, 5, 8, 13, 24, 49, 65].contains(n)) {
        all("random", &random::<T>(&mut r, n, s), s);
    }
}
#[test]
fn random_real() {
    random_family::<f64>(Hermitian);
    random_family::<f64>(Symmetric);
}
#[test]
fn random_hermitian() {
    random_family::<C64>(Hermitian);
}
#[test]
fn random_complex_symmetric() {
    random_family::<C64>(Symmetric);
}

fn structured<T: Scalar>(s: Symmetry) {
    let mut r = Rng(2);
    let z = |r: &mut Rng| T::from_parts(r.unit(), r.unit());
    for n in if wide() { vec![2, 3, 10, 40, 64, 65, 120] } else { vec![2, 5, 50] } {
        // zero diagonal
        all("hollow", &build(n, s, |i, j| if i == j { T::default() } else { z(&mut r) }), s);
        // [[0, 1], [1, 0]] blocks, plain and mixed by a small perturbation off the diagonal: a 2x2 pivot at every step
        all("swaps", &build(n, s, |i, j| if i == j + 1 && j % 2 == 0 { T::ONE } else { T::default() }), s);
        all("near swaps", &build(n, s, |i, j| if i == j { T::default() } else if i == j + 1 && j % 2 == 0 { T::ONE } else { z(&mut r).scale(1e-3) }), s);
        // saddle point: H = I + small, B random, zero block
        let k = n * 2 / 3;
        all("saddle", &build(n, s, |i, j| if j >= k { T::default() } else if i >= k { z(&mut r) } else if i == j { T::from_re(3.0) } else { z(&mut r).scale(1.0 / n as f64) }), s);
        // graded, both ways, over 1e-12 per 10 rows; the residual is relative to the whole matrix
        for up in [false, true] {
            let g = |i: usize| 10f64.powf(-1.2 * if up { n - 1 - i } else { i } as f64);
            all("graded", &build(n, s, |i, j| z(&mut r).scale(g(i) * g(j))), s);
        }
        // sparse
        all("sparse", &build(n, s, |_, _| if r.below(10) == 0 { z(&mut r) } else { T::default() }), s);
        all("tridiagonal", &build(n, s, |i, j| if i <= j + 1 { z(&mut r) } else { T::default() }), s);
        all("constant", &build(n, s, |_, _| T::ONE), s);
        all("zero", &build(n, s, |_, _| T::default()), s);
        // equal sizes everywhere: ties
        all("signs", &build(n, s, |_, _| if r.next() % 2 == 0 { T::ONE } else { -T::ONE }), s);
        // rank about n / 3: the later Schur complements are rounding noise
        let q = n / 3 + 1;
        let b: Vec<T> = (0..n * q).map(|_| z(&mut r)).collect();
        let low = build(n, s, |i, j| {
            (0..q).fold(T::default(), |t, l| {
                let x = b[j + l * n];
                let y = b[i + l * n] * if s == Hermitian { x.conj() } else { x };
                if l % 2 == 0 { t + y } else { t - y }
            })
        });
        all("low rank", &low, s);
    }
}
#[test]
fn structured_real() {
    structured::<f64>(Hermitian);
}
#[test]
fn structured_hermitian() {
    structured::<C64>(Hermitian);
}
#[test]
fn structured_complex_symmetric() {
    structured::<C64>(Symmetric);
}

fn larger<T: Scalar>(s: Symmetry) {
    let mut r = Rng(7);
    for n in if wide() { vec![250, 400, 513] } else { vec![130] } {
        let a = random::<T>(&mut r, n, s);
        for o in every(s).into_iter().filter(|o| o.block == 0) {
            claim(&a, &ldl(&a, &o, &go).unwrap()).verify(tol(n)).unwrap();
        }
    }
}
#[test]
fn several_panels() {
    larger::<f64>(Hermitian);
    larger::<C64>(Hermitian);
    larger::<C64>(Symmetric);
}
/// Blocked and unblocked code choose the same pivots where rounding doesn't decide.
#[test]
fn blocks_agree() {
    let mut r = Rng(3);
    for n in [70, 150, 200] {
        for pivoting in [Pivoting::BunchKaufman, Pivoting::Rook] {
            let a = random::<f64>(&mut r, n, Hermitian);
            let o = Options { pivoting, block: 1, ..Options::default() };
            let f = ldl(&a, &o, &go).unwrap();
            for block in [0, 3, 32, 64, 100, 1000] {
                let g = ldl(&a, &Options { block, ..o }, &go).unwrap();
                assert_eq!((f.perm(), f.block_sizes()), (g.perm(), g.block_sizes()), "n = {n}, block {block}");
                let (x, y) = (f.factor().unwrap(), g.factor().unwrap());
                assert!(x.data().iter().zip(y.data()).all(|(x, y)| (x - y).abs() < 1e-8));
            }
        }
    }
}
/// The other triangle is never read, whatever is in it.
#[test]
fn other_triangle_is_ignored() {
    let mut r = Rng(4);
    let a = random::<C64>(&mut r, 90, Hermitian);
    for o in every(Hermitian) {
        let mut v = a.data().to_vec();
        for j in 0..90 {
            for i in 0..90 {
                if (o.triangle == Triangle::Lower && i < j) || (o.triangle == Triangle::Upper && i > j) {
                    v[i + 90 * j] = C64::new(f64::NAN, f64::INFINITY);
                }
            }
        }
        let b = Mat::new(90, 90, v).unwrap();
        let (f, g) = (ldl(&a, &o, &go).unwrap(), ldl(&b, &o, &go).unwrap());
        assert_eq!((f.factor(), f.d(), f.perm()), (g.factor(), g.d(), g.perm()));
    }
}
/// Reversing rows and columns turns one order into the other. (Ties: smallest index in each, so none here.)
#[test]
fn orders_mirror() {
    let mut r = Rng(5);
    let n = 80;
    let a = random::<f64>(&mut r, n, Hermitian);
    let b = build(n, Hermitian, |i, j| a.get(n - 1 - i, n - 1 - j).unwrap());
    for pivoting in [Pivoting::BunchKaufman, Pivoting::Rook] {
        let f = ldl(&a, &Options { pivoting, order: Order::Backward, ..Options::default() }, &go).unwrap();
        let g = ldl(&b, &Options { pivoting, ..Options::default() }, &go).unwrap();
        let p: Vec<usize> = g.perm().unwrap().iter().rev().map(|p| n - 1 - p).collect();
        assert_eq!(f.perm().unwrap(), p);
        for i in 0..n {
            for j in 0..n {
                assert_eq!(f.factor().unwrap().get(i, j), g.factor().unwrap().get(n - 1 - i, n - 1 - j));
            }
        }
    }
}
/// [[0, e, 0], [e, 0, 1], [0, 1, 1]] (Higham 1997): L has 1/e under Bunch-Kaufman, and stays small under rook pivoting.
#[test]
fn unbounded_l() {
    for k in [1, 4, 8, 12, 50, 100, 140, 150, 200, 307] {
        let e = 10f64.powi(-k);
        let a = Mat::new(3, 3, vec![0., e, 0., e, 0., 1., 0., 1., 1.]).unwrap();
        for block in [0, 1, 2] {
            let bk = ldl(&a, &Options { pivoting: Pivoting::BunchKaufman, block, ..Options::default() }, &go).unwrap();
            assert_eq!(bk.block_sizes().unwrap(), [2, 0, 1]);
            assert!((bk.factor_max() * e - 1.0).abs() < 1e-15);
            assert_eq!(bk.factor().unwrap().get(2, 0), Some(1.0 / e));
            let rook = ldl(&a, &Options { block, ..Options::default() }, &go).unwrap();
            claim(&a, &rook).verify(1e-15).unwrap();
            // the exact inertia is (2, 1, 0) for every e: det = -e^2 < 0 and the trace is positive
            // Rook pivoting computes the last pivot as e^2; once that underflows, even in A scaled up, the inertia is that of a matrix nearby.
            let last = if k <= 300 { (2, 0) } else { (1, 1) };
            assert_eq!(rook.inertia().unwrap(), Inertia { positive: last.0, negative: 1, zero: last.1 });
            assert_eq!(bk.inertia().unwrap(), Inertia { positive: 2, negative: 1, zero: 0 });
        }
    }
    // 1/e out of range: an error, not an infinity in L; rook pivoting has no trouble
    let a = Mat::new(3, 3, vec![0., 1e-310, 0., 1e-310, 0., 1., 0., 1., 1.]).unwrap();
    assert_eq!(ldl(&a, &Options { pivoting: Pivoting::BunchKaufman, ..Options::default() }, &go).err(), Some(LdlError::Overflow));
    let f = ldl(&a, &Options::default(), &go).unwrap();
    claim(&a, &f).verify(1e-15).unwrap();
}
/// alpha itself: a pivot just at and just under alpha times the column's largest entry
#[test]
fn alpha() {
    assert!((ALPHA - (1.0 + 17f64.sqrt()) / 8.0).abs() <= f64::EPSILON / 2.0);
    for (x, sizes) in [(ALPHA, [1, 1]), (ALPHA.next_down(), [2, 0])] {
        let a = Mat::new(2, 2, vec![x, 1.0, 1.0, 0.0]).unwrap();
        for pivoting in [Pivoting::BunchKaufman, Pivoting::Rook] {
            assert_eq!(ldl(&a, &Options { pivoting, ..Options::default() }, &go).unwrap().block_sizes().unwrap(), sizes);
        }
    }
}
/// A chain that makes the rook search visit every column: a(i+1, i) grows with i, so each column's largest entry lies in the
/// next row, until the last pair.
#[test]
fn long_rook_search() {
    let n = 100;
    let a = build(n, Hermitian, |i, j| if i == j + 1 { 1.0 + j as f64 } else { 0.0 });
    for block in [0, 1, 5] {
        let f = ldl(&a, &Options { block, ..Options::default() }, &go).unwrap();
        assert_eq!(&f.perm().unwrap()[..2], [98, 99]);
        claim(&a, &f).verify(tol(n)).unwrap();
        assert_eq!(f.inertia().unwrap(), Inertia { positive: 50, negative: 50, zero: 0 });
    }
}
#[test]
fn scaling() {
    let mut r = Rng(6);
    for n in [3, 30, 90] {
        let a = random::<C64>(&mut r, n, Hermitian);
        let f0 = ldl(&a, &Options::default(), &go).unwrap();
        for e in [-1000, -700, 700, 1015] {
            let s = 2f64.powi(e / 2);
            let b = build(n, Hermitian, |i, j| a.get(i, j).unwrap().scale(s).scale(2f64.powi(e - e / 2)));
            let f = ldl(&b, &Options::default(), &go).unwrap();
            assert_eq!((f.perm(), f.inertia()), (f0.perm(), f0.inertia()), "{n} {e}");
            // (the same but for entries that lost bits at the bottom of the range)
            let (x, y) = (f.factor().unwrap(), f0.factor().unwrap());
            assert!(x.data().iter().zip(y.data()).all(|(x, y)| (*x - *y).re.abs() + (*x - *y).im.abs() < 1e-9));
            let (x, y) = (f.det(), f0.det());
            assert_eq!(x.exponent, y.exponent + (e as i64) * n as i64);
        }
    }
    // D beyond the range: 1.5e308 [[1, 1], [1, -1]] has d_2 = -3e308
    let a = Mat::new(2, 2, vec![1.5e308, 1.5e308, 1.5e308, -1.5e308]).unwrap();
    let f = ldl(&a, &Options::default(), &go).unwrap();
    assert_eq!(f.d().err(), Some(LdlError::Overflow));
    assert_eq!(f.inertia().unwrap(), Inertia { positive: 1, negative: 1, zero: 0 });
    let x = f.solve(&Mat::new(2, 1, vec![1.5e308, 0.0]).unwrap(), &go).unwrap();
    assert!(x.data().iter().all(|x| (x - 0.5).abs() < 1e-15));
    // subnormal
    let a = Mat::new(2, 2, vec![0.0, 5e-324, 5e-324, 0.0]).unwrap();
    let f = ldl(&a, &Options::default(), &go).unwrap();
    assert_eq!(f.d().unwrap(), a);
}
