//! The check accepts right answers worked out by hand and refuses broken ones.
use ldl_check::{eigenvalues, exact, Claim, Refusal, C};

fn m(n: usize, rows: &[f64]) -> Vec<C> {
    let mut v = vec![(0.0, 0.0); n * n];
    for i in 0..n {
        for j in 0..n {
            v[i + j * n] = (rows[i * n + j], 0.0);
        }
    }
    v
}
/// A = [[4, 2, 0], [2, 1, 3], [0, 3, 0]] = L D L^T with p = id, d_1 = 4 and the block [[0, 3], [3, 0]]
fn good() -> Claim {
    Claim {
        n: 3,
        a: m(3, &[4., 2., 0., 2., 1., 3., 0., 3., 0.]),
        f: m(3, &[1., 0., 0., 0.5, 1., 0., 0., 0., 1.]),
        d: m(3, &[4., 0., 0., 0., 0., 3., 0., 3., 0.]),
        p: vec![0, 1, 2],
        blocks: vec![1, 2, 0],
        hermitian: true,
        upper: false,
        rook: true,
    }
}
#[test]
fn accepts_the_right_answer() {
    assert_eq!(good().verify(1e-15), Ok(0.0));
    assert_eq!(good().verify_inertia((2, 1, 0), (2, 1, 0)), Ok(()));
}
#[test]
fn refuses_swapped_permutation_entries() {
    let mut c = good();
    c.p.swap(0, 2);
    assert!(matches!(c.verify(1e-10), Err(Refusal::Residual(_))));
    c.p = vec![0, 0, 2];
    assert_eq!(c.verify(1e-10), Err(Refusal::NotAPermutation));
    c.p = vec![0, 1, 3];
    assert_eq!(c.verify(1e-10), Err(Refusal::NotAPermutation));
}
#[test]
fn refuses_a_split_block() {
    let mut c = good();
    c.blocks = vec![1, 1, 1];
    assert_eq!(c.verify(1e-10), Err(Refusal::Blocks(1)));
    // and with its off-diagonal dropped as well
    c.d[2 + 3] = (0.0, 0.0);
    c.d[1 + 6] = (0.0, 0.0);
    assert!(matches!(c.verify(1e-10), Err(Refusal::Residual(_))));
    // a 2x2 marker on two 1x1 blocks
    c.blocks = vec![2, 0, 1];
    assert_eq!(c.verify(1e-10), Err(Refusal::Blocks(0)));
}
#[test]
fn refuses_wrong_factors() {
    let mut c = good();
    c.f[1] = (0.5000001, 0.0);
    assert!(matches!(c.verify(1e-10), Err(Refusal::Residual(_))));
    let mut c = good();
    c.f[4] = (2.0, 0.0);
    assert_eq!(c.verify(1e-10), Err(Refusal::Factor(1, 1)));
    let mut c = good();
    c.f[3] = (1e-300, 0.0);
    assert_eq!(c.verify(1e-10), Err(Refusal::Factor(0, 1)));
    let mut c = good();
    c.f[1] = (f64::NAN, 0.0);
    assert_eq!(c.verify(1e-10), Err(Refusal::NotFinite));
    let mut c = good();
    c.f[1] = (2.8, 0.0);
    assert_eq!(c.verify(1e-10), Err(Refusal::RookBound(1, 0)));
    // A = [[1, i], [-i, 5]]: L^T in the place of L^H
    let a = vec![(1.0, 0.0), (0.0, -1.0), (0.0, 1.0), (5.0, 0.0)];
    let f = vec![(1.0, 0.0), (0.0, -1.0), (0.0, 0.0), (1.0, 0.0)];
    let mut c = Claim { n: 2, a, f, d: m(2, &[1., 0., 0., 4.]), p: vec![0, 1], blocks: vec![1, 1], hermitian: true, upper: false, rook: true };
    assert_eq!(c.verify(1e-15), Ok(0.0));
    c.hermitian = false;
    assert!(matches!(c.verify(1e-10), Err(Refusal::Residual(_))));
}
#[test]
fn refuses_wrong_d() {
    let mut c = good();
    c.d[2 + 3] = (-3.0, 0.0);
    assert_eq!(c.verify(1e-10), Err(Refusal::D(2, 1)));
    let mut c = good();
    c.d[4] = (4.0, 0.0);
    c.d[8] = (4.0, 0.0);
    assert_eq!(c.verify(1e-10), Err(Refusal::Definite(1)));
    let mut c = good();
    c.d[2] = (1.0, 0.0);
    c.d[6] = (1.0, 0.0);
    assert_eq!(c.verify(1e-10), Err(Refusal::D(2, 0)));
}
#[test]
fn refuses_wrong_inertia() {
    assert_eq!(good().verify_inertia((3, 0, 0), (3, 0, 0)), Err(Refusal::Inertia((2, 1, 0))));
    assert_eq!(good().verify_inertia((2, 1, 0), (1, 2, 0)), Err(Refusal::Inertia((1, 2, 0))));
}
#[test]
fn eigenvalues_known() {
    // second difference matrix: 2 - 2 cos(k pi / (n + 1))
    let n = 9;
    let mut a = vec![(0.0, 0.0); n * n];
    for i in 0..n {
        a[i * (n + 1)] = (2.0, 0.0);
        if i > 0 {
            // (a unitary diagonal similarity makes it complex)
            a[i + (i - 1) * n] = (0.0, -1.0);
            a[i - 1 + i * n] = (0.0, 1.0);
        }
    }
    for (k, w) in eigenvalues(n, &a).iter().enumerate() {
        let e = 2.0 - 2.0 * ((k + 1) as f64 * std::f64::consts::PI / 10.0).cos();
        assert!((w - e).abs() < 1e-14, "{w} {e}");
    }
}
#[test]
fn exact_inertia_known() {
    assert_eq!(exact(2, &[0, 1, 1, 0]), Some(((1, 1, 0), -1)));
    assert_eq!(exact(3, &[1, 0, 0, 0, -2, 0, 0, 0, 0]), Some(((1, 1, 1), 0)));
    assert_eq!(exact(3, &[4, 2, 0, 2, 1, 3, 0, 3, 0]), Some(((2, 1, 0), -36)));
    assert_eq!(exact(0, &[]), Some(((0, 0, 0), 1)));
    assert_eq!(exact(4, &[0; 16]), Some(((0, 0, 4), 0)));
}
/// The verdicts are the same at every scale, and NaN is refused wherever it is.
#[test]
fn every_scale() {
    for e in [-1070, -1000, -530, -1, 530, 1000, 1020] {
        let s = |v: &mut Vec<C>| v.iter_mut().for_each(|x| x.0 = x.0 * 2f64.powi(e / 2) * 2f64.powi(e - e / 2));
        let mut c = good();
        s(&mut c.a);
        s(&mut c.d);
        assert_eq!(c.verify(1e-15), Ok(0.0), "{e}");
        assert_eq!(c.verify_inertia((2, 1, 0), (2, 1, 0)), Ok(()));
        let w = eigenvalues(3, &c.a);
        assert_eq!(w.iter().map(|x| *x > 0.0).collect::<Vec<_>>(), [false, true, true]);
        let mut b = c.clone();
        b.p.swap(0, 2);
        assert!(matches!(b.verify(1e-10), Err(Refusal::Residual(r)) if r > 0.1 && r < 10.0), "{e}");
        let mut b = c.clone();
        b.f[1].0 = 0.5000001;
        assert!(matches!(b.verify(1e-10), Err(Refusal::Residual(_))));
        // D of another scale
        let mut b = c.clone();
        b.d = good().d;
        assert!(b.verify(1e-10).is_err());
    }
    for x in [f64::NAN, f64::INFINITY] {
        for which in 0..3 {
            let mut c = good();
            [&mut c.a, &mut c.f, &mut c.d][which][4].0 = x;
            assert_eq!(c.verify(f64::INFINITY), Err(Refusal::NotFinite));
        }
    }
    // F D F^H out of range: no finite residual, refused whatever the tolerance short of infinity
    let mut c = good();
    c.rook = false;
    c.f[1].0 = 1e200;
    assert!(c.verify(1e300).is_err());
}

/// Factors that have nothing to do with A, whose large columns cancel in the product: accepted once, as their growth was held only against
/// a limit exponential in n. F is the identity but for x (or x i) in two columns, D = diag(d, -d, ...); every size of x, so
/// growths from 1 to 1e19, real and complex, at three scales; and a right factorization with one entry of A changed.
#[test]
fn refuses_wrong_factors_with_cancelling_growth() {
    let mut s = 7u64;
    let mut r = || {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        (s >> 11) as f64 / (1u64 << 52) as f64 - 1.0
    };
    for n in [3, 10, 20, 25, 27, 30, 40, 60, 100, 200, 400, 800] {
        for complex in [false, true] {
            let scale = [1.0, 1e-300, 1e300][(n / 10 + complex as usize) % 3];
            let mut a = vec![(0.0, 0.0); n * n];
            for j in 0..n {
                for i in j..n {
                    let x = (r() * scale, if complex && i > j { r() * scale } else { 0.0 });
                    a[i + j * n] = x;
                    a[j + i * n] = (x.0, -x.1);
                }
            }
            let tol = (n as f64 + 4.0) * 2f64.powi(-52);
            for k in (0..34).step_by(if n > 100 { 6 } else { 1 }) {
                let x = 2f64.powi(2 * k);
                for d in [scale / x, scale / x / x, 0.01 * scale / x] {
                    let mut f = vec![(0.0, 0.0); n * n];
                    let mut dd = f.clone();
                    for i in 0..n {
                        f[i + i * n] = (1.0, 0.0);
                        dd[i + i * n] = (if i % 2 == 0 { d } else { -d }, 0.0);
                        if i > 1 {
                            f[i] = if complex { (0.0, x) } else { (x, 0.0) };
                            f[i + n] = f[i];
                        }
                    }
                    let mut c = Claim { n, a: a.clone(), f, d: dd, p: (0..n).collect(), blocks: vec![1; n], hermitian: true, upper: false, rook: false };
                    let v = c.verify_growth(tol);
                    assert!(matches!(v, Err(Refusal::Residual(_))), "{n} {x:e} {v:?}");
                    // the exact product of these factors, but for one entry: refused too
                    if k <= 3 && d == scale / x && scale == 1.0 {
                        for j in 0..n {
                            for i in 0..n {
                                c.a[i + j * n] = if i == j { c.d[i + i * n] } else { (0.0, 0.0) };
                                if (i.min(j) < 2) != (i.max(j) < 2) && i != j {
                                    let y = c.f[i.max(j)].0 * c.d[i.min(j) * (n + 1)].0;
                                    let z = c.f[i.max(j)].1 * c.d[i.min(j) * (n + 1)].0;
                                    c.a[i + j * n] = (y, if i > j { z } else { -z });
                                }
                            }
                        }
                        assert_eq!(c.verify_growth(tol), Ok(0.0), "{n} {x:e}");
                        c.a[n - 1 + n * (n - 1)].0 += 1e-6 * n as f64 * c.a.iter().map(|x| x.0.hypot(x.1)).fold(0.0, f64::max);
                        assert!(c.verify_growth(tol).is_err());
                    }
                }
            }
        }
    }
}
