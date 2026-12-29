//! Printed examples and cases with answers known by hand.
mod common;
use reorder_check::reordered;
use schur_reorder::*;

fn rows<const N: usize>(a: [[f64; N]; N]) -> Vec<f64> {
    (0..N * N).map(|i| a[i % N][i / N]).collect()
}
fn close(a: f64, b: f64, tol: f64) {
    assert!((a - b).abs() <= tol, "{a} is not {b}");
}

/// Bai and Demmel's four test matrices (LAWN 54, Table 1) with their printed eigenvalues, and the matrix A(tau) of
/// Table 2, swapped.
#[test]
fn bai_and_demmel() {
    let a = |tau: f64| rows([[7.001, -87.0, 39.4 * tau, 22.2 * tau], [5.0, 7.001, -12.2 * tau, 36.0 * tau], [0.0, 0.0, 7.01, -11.7567], [0.0, 0.0, 37.0, 7.01]]);
    let cases = [
        (rows([[2.0, -87.0, -20000.0, 10000.0], [5.0, 2.0, -20000.0, -10000.0], [0.0, 0.0, 1.0, -11.0], [0.0, 0.0, 37.0, 1.0]]), (1.0, 20.17424), (2.0, 20.85665), 1e-5),
        (rows([[1.0, -3.0, 3576.0, 4888.0], [1.0, 1.0, -88.0, -1440.0], [0.0, 0.0, 1.001, -3.0], [0.0, 0.0, 1.001, 1.001]]), (1.001, 1.732916), (1.0, 1.732051), 1e-6),
        (rows([[1.0, -100.0, 400.0, -1000.0], [0.01, 1.0, 1200.0, -10.0], [0.0, 0.0, 1.001, -0.01], [0.0, 0.0, 100.0, 1.001]]), (1.001, 1.0), (1.0, 1.0), 1e-6),
        (rows([[1.0, -3.0, 3.0, 2.0], [1.0, 1.0, 9.0, 0.0], [0.0, 0.0, 1.0, -3.0], [0.0, 0.0, 1.0, 1.0]]), (1.0, 1.732051), (1.0, 1.732051), 1e-6),
        (a(1.0), (7.01, 20.85660), (7.001, 20.85666), 1e-5),
        (a(10.0), (7.01, 20.85660), (7.001, 20.85666), 1e-5),
        (a(100.0), (7.01, 20.85660), (7.001, 20.85666), 1e-5),
    ];
    for (t, first, second, tol) in cases {
        for select in [[false, false, true, true], [false, false, true, false], [false, false, false, true]] {
            let x = ordschur(&t, None, 4, &select, &never).unwrap();
            assert_eq!(x.m, 2);
            assert_eq!(x.from, [2, 3, 0, 1]);
            for (w, (re, im)) in x.w.chunks(2).zip([first, second]) {
                close(w[0].re, re, tol);
                close(w[0].im, im, tol);
                assert_eq!(w[1], w[0].conj());
            }
            let keys = select.map(|s| s as u8 as f64);
            reordered(4, &t, None, &keys, &x.t, &x.q, 40.0 * 1.2e-16).unwrap();
        }
    }
}

/// The matrix at the end of LAWN 54: sep = 2.2e-6, computed sizes near their bounds, and still a small backward error.
#[test]
fn bai_and_demmel_last() {
    let t = rows([[1.0, -100.0, 19900.0, 102.01], [0.01, 1.0, 100.0, -1.98], [0.0, 0.0, 1.01, -0.01], [0.0, 0.0, 100.0, 1.01]]);
    let x = ordschur(&t, None, 4, &[false, false, true, true], &never).unwrap();
    reordered(4, &t, None, &[0.0, 0.0, 1.0, 1.0], &x.t, &x.q, 40.0 * 1.2e-16).unwrap();
}

/// MATLAB's documentation: magic(6), 'lhp'; ordeig of a diagonal matrix; the clusters [1 1 2 3 3] come out as 3, 2, 1.
#[test]
fn matlab() {
    let a = rows([
        [35.0, 1.0, 6.0, 26.0, 19.0, 24.0],
        [3.0, 32.0, 7.0, 21.0, 23.0, 25.0],
        [31.0, 9.0, 2.0, 22.0, 27.0, 20.0],
        [8.0, 28.0, 33.0, 17.0, 10.0, 15.0],
        [30.0, 5.0, 34.0, 12.0, 14.0, 16.0],
        [4.0, 36.0, 29.0, 13.0, 18.0, 11.0],
    ]);
    let x = schur_sorted(&a, 6, &|z| z.re < -1.0, &never).unwrap();
    assert_eq!(x.m, 2);
    let mut w: Vec<f64> = x.w.iter().map(|w| w.re).collect();
    close(w[..2].iter().sum::<f64>(), -36.7979589711327, 1e-10);
    w.sort_by(f64::total_cmp);
    for (w, v) in w.iter().zip([-27.0, -9.797958971132712, 0.0, 9.797958971132712, 27.0, 111.0]) {
        close(*w, v, 1e-10);
    }
    let mut t = vec![0.0; 25];
    for (i, d) in [1.0, -1.0, 3.0, -5.0, 2.0].into_iter().enumerate() {
        t[i * 6] = d;
    }
    assert_eq!(ordeig(&t, 5).unwrap().iter().map(|w| w.re).collect::<Vec<_>>(), [1.0, -1.0, 3.0, -5.0, 2.0]);
    let x = ordschur_clusters(&t, None, 5, &[1.0, 1.0, 2.0, 3.0, 3.0], &never).unwrap();
    assert_eq!(x.from, [3, 4, 2, 0, 1]);
    assert_eq!(x.w.iter().map(|w| w.re).collect::<Vec<_>>(), [-5.0, 2.0, 3.0, 1.0, -1.0]);
    assert_eq!((x.m, x.backward_error, x.moved), (2, 0.0, 0.0));
    let x = ordschur_clusters(&t, None, 5, &[f64::NEG_INFINITY, -0.0, 0.0, 1e300, f64::INFINITY], &never).unwrap();
    assert_eq!(x.from, [4, 3, 1, 2, 0]);
}

/// SciPy's documentation: Im > 1e-15 selects one eigenvalue of the complex form and the whole pair of the real one.
#[test]
fn scipy() {
    let a = rows([[0.0, 2.0, 2.0], [0.0, 1.0, 2.0], [1.0, 0.0, 1.0]]);
    let x = schur_sorted(&a, 3, &|z| z.im > 1e-15, &never).unwrap();
    assert_eq!(x.m, 2);
    close(x.w[0].re, -0.32948354, 1e-8);
    close(x.w[0].im, 0.80225456, 1e-8);
    close(x.w[2].re, 2.65896708, 1e-8);
    let y = schur_sorted(&a, 3, &|z| z.im < -1e-15, &never).unwrap();
    assert_eq!(y, x);
    let a: Vec<C64> = a.iter().map(|x| C64::new(*x, 0.0)).collect();
    let x = schur_sorted(&a, 3, &|z| z.im > 1e-15, &never).unwrap();
    assert_eq!(x.m, 1);
    // the real form made complex is reordered too
    let r = schur_sorted(&a.iter().map(|z| z.re).collect::<Vec<f64>>(), 3, &|z| z.re > 0.0, &never).unwrap();
    let (t, q) = rsf2csf(&r.t, &r.q, 3).unwrap();
    let x = ordschur(&t, Some(&q), 3, &[false, false, true], &never).unwrap();
    assert_eq!(x.w[0], t[8]);
    sorted3(&a, &x);
}
fn sorted3(a: &[C64], x: &Reordered<C64>) {
    let c = common::complex;
    let m = x.w[0].im < 0.0;
    reorder_check::sorted(3, &c(a), &c(&x.t), &c(&x.q), 1, &|_, y| (y < 0.0) == m && y.abs() > 0.1, 1e-14).unwrap();
}

/// Swaps by hand. [1 1; 0 2]: the eigenvector for 2 is (1, 1) / sqrt 2, t12 stays.
#[test]
fn by_hand() {
    let h = 0.5f64.sqrt();
    let x = ordschur(&[1.0, 0.0, 1.0, 2.0], None, 2, &[false, true], &never).unwrap();
    assert_eq!(x.t, [2.0, 0.0, 1.0, 1.0]);
    for (q, w) in x.q.iter().zip([h, h, -h, h]) {
        close(*q, w, 2e-16);
    }
    // negative coupling: the first component of the new first vector stays >= 0
    let x = ordschur(&[1.0, 0.0, -1.0, 2.0], None, 2, &[false, true], &never).unwrap();
    assert_eq!(x.t, [2.0, 0.0, -1.0, 1.0]);
    for (q, w) in x.q.iter().zip([h, -h, h, h]) {
        close(*q, w, 2e-16);
    }
    // no coupling: the unit vectors change places, with LAPACK's sign
    let x = ordschur(&[3.0, 0.0, 0.0, 2.0], None, 2, &[false, true], &never).unwrap();
    assert_eq!((x.t, x.q), (vec![2.0, 0.0, 0.0, 3.0], vec![0.0, -1.0, 1.0, 0.0]));
    // equal eigenvalues: nothing moves, and that is the exact answer
    let x = ordschur(&[1.0, 0.0, 5.0, 1.0], None, 2, &[false, true], &never).unwrap();
    assert_eq!((x.t, x.q, x.from), (vec![1.0, 0.0, 5.0, 1.0], vec![1.0, 0.0, 0.0, 1.0], vec![1, 0]));
    let i = |x, y| C64::new(x, y);
    // complex: [i, 3+4i; 0, i+12i']: t12 stays, the vector is (|t12|, (t22 - t11) conj(t12) / |t12|) / 13
    let x = ordschur(&[i(0.0, 1.0), C64::ZERO, i(3.0, 4.0), i(12.0, 1.0)], None, 2, &[false, true], &never).unwrap();
    assert_eq!(x.t, [i(12.0, 1.0), C64::ZERO, i(3.0, 4.0), i(0.0, 1.0)]);
    close((x.q[0] - i(5.0 / 13.0, 0.0)).abs(), 0.0, 1e-15);
    close((x.q[1] - i(12.0 * 3.0 / 65.0, -12.0 * 4.0 / 65.0)).abs(), 0.0, 1e-15);
}

/// Blocks that aren't in standard form are brought there, with the eigenvalues in the order of `ordeig`.
#[test]
fn blocks_not_in_standard_form() {
    // [1 2; 3 4] has the real eigenvalues (5 -+ sqrt 33) / 2, the one nearer to the first entry first
    let (lo, hi) = ((5.0 - 33f64.sqrt()) / 2.0, (5.0 + 33f64.sqrt()) / 2.0);
    let t = rows([[1.0, 2.0], [3.0, 4.0]]);
    let w = ordeig(&t, 2).unwrap();
    close(w[0].re, lo, 1e-15);
    close(w[1].re, hi, 2e-15);
    for (select, first) in [([true, false], lo), ([false, true], hi)] {
        let x = ordschur(&t, None, 2, &select, &never).unwrap();
        assert_eq!(x.m, 1);
        assert_eq!(x.t[1], 0.0);
        close(x.w[0].re, first, 3e-15);
        assert!(x.backward_error < 1e-15);
    }
    // [4 -5; 1 2] = 3 +- 2i
    let t = rows([[4.0, -5.0, 1.0], [1.0, 2.0, 1.0], [0.0, 0.0, 7.0]]);
    let w = ordeig(&t, 3).unwrap();
    assert_eq!(w[2], C64::new(7.0, 0.0));
    close(w[0].re, 3.0, 1e-15);
    close(w[0].im, 2.0, 1e-15);
    let x = ordschur(&t, None, 3, &[true, false, false], &never).unwrap();
    assert_eq!(x.t[0], x.t[4]);
    assert!(x.t[1] * x.t[3] < 0.0 && x.m == 2 && x.backward_error < 1e-15);
    // zeros above the subdiagonal entry: a permutation
    let x = ordschur(&rows([[1.0, 0.0], [5.0, 2.0]]), None, 2, &[false, false], &never).unwrap();
    assert_eq!(x.t, [2.0, 0.0, -5.0, 1.0]);
    // close together: 1 +- 1e-9
    let w = ordeig(&rows([[1.0, 1e-9], [1e-9, 1.0]]), 2).unwrap();
    close((w[0].re - w[1].re).abs(), 2e-9, 1e-15);
}

/// Without coupling an exchange is a permutation, up to signs, with nothing rounded: 49 (1 / 49) isn't 1 in doubles, and in
/// a large form this error would come back in every exchange.
#[test]
fn uncoupled_forms_are_permuted_exactly() {
    fn go<T: Field>(n: usize, value: impl Fn(usize) -> T, group: usize) {
        let c = |i: usize| i * group / n;
        let mut t = vec![T::default(); n * n];
        (0..n).for_each(|i| t[i * (n + 1)] = value(c(i)));
        let keys: Vec<f64> = (0..n).map(|i| c(i) as f64).collect();
        let x = ordschur_clusters(&t, None, n, &keys, &never).unwrap();
        assert_eq!((x.backward_error, x.orthogonality, x.moved), (0.0, 0.0, 0.0));
        for j in 0..n {
            for i in 0..n {
                let (a, b) = x.q[i + j * n].parts();
                assert_eq!((a.abs(), b), ((i == x.from[j]) as u8 as f64, 0.0));
            }
        }
    }
    for n in [2, 7, 100] {
        for d in [3.0, 49.0, 98.0, 103.0, 1e-300, 1.7e308] {
            go(n, |c| d * c as f64, 2);
            go(n, |c| C64::new(d * c as f64, 0.0), 2);
            go(n, |c| C64::new(0.6 * d * c as f64, -0.7 * d * c as f64), 2);
        }
        go(n, |c| [0.0, 49.0, 98.0, 833.0, 2771.0][c], 5);
        go(n, |c| C64::new([0.0, 49.0, 98.0, 833.0, 2771.0][c], c as f64), 5);
    }
}

/// The same exchange n^2 / 4 times: its error must not add up. (With weak coupling, equal for all, the exchanges of two
/// groups of equal eigenvalues are nearly all alike.) What is left is the rounding of the rotation itself.
#[test]
fn repeated_exchanges_dont_drift() {
    let unit = |n: usize| n as f64 * f64::EPSILON / 2.0;
    let half = |n: usize| (0..n).map(|i| i >= n / 2).collect::<Vec<bool>>();
    let n = 200;
    let h = half(n);
    for (coupling, d) in [(1e-3, 49.0), (1e-9, 49.0), (1e-20, 98.0), (1e-9, 103.0)] {
        let at = |i: usize, j: usize| if i == j { if h[i] { d } else { 0.0 } } else if i < j && h[i] != h[j] { coupling } else { 0.0 };
        let t: Vec<f64> = (0..n * n).map(|k| at(k % n, k / n)).collect();
        let x = ordschur(&t, None, n, &h, &never).unwrap();
        assert!(x.orthogonality < 3.0 * unit(n), "{coupling} {d}: {}", x.orthogonality / unit(n));
        let z: Vec<C64> = t.iter().map(|x| C64::new(0.6 * x, 0.7 * x)).collect();
        let x = ordschur(&z, None, n, &h, &never).unwrap();
        assert!(x.orthogonality < 3.0 * unit(n), "{coupling} {d}: {}", x.orthogonality / unit(n));
    }
    // pairs, or single eigenvalues and pairs
    let n = 400;
    let h = half(n);
    for single in [false, true] {
        let mut t: Vec<f64> = (0..n * n).map(|k| if k % n < k / n && h[k % n] != h[k / n] { 1e-9 } else { 0.0 }).collect();
        for j in (0..n).step_by(2) {
            let (x, y, f): (f64, f64, f64) = if h[j] { (1.1, 0.7, 13.0) } else { (1.0, 0.3, 1.7) };
            (t[j * (n + 1)], t[(j + 1) * (n + 1)]) = (x, x);
            if h[j] || !single {
                (t[j + (j + 1) * n], t[j + 1 + j * n]) = (y * f, -y / f);
            }
        }
        let x = ordschur(&t, None, n, &h, &never).unwrap();
        assert!(x.orthogonality < 8.0 * unit(n), "{single}: {}", x.orthogonality / unit(n));
    }
}
