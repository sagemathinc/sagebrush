//! The conventions of NumPy, SciPy, MATLAB and R, and the error values. The NumPy and SciPy answers here were read off
//! NumPy 2.5.1 and SciPy 1.18.1.
mod common;
use common::*;
use svd_dense::front::*;
use svd_dense::{bidiagonal_svd, svd, Mat, Method, Scalar, Side, SvdError, Vectors, C64};

fn rows(m: usize, n: usize, x: &[f64]) -> Mat<f64> {
    Mat::from_row_major(m, n, x).unwrap()
}
fn shape<T: Copy + Default>(a: &Mat<T>) -> (usize, usize) {
    (a.rows(), a.cols())
}
fn close(a: &Mat<f64>, x: &[f64]) {
    let b = rows(a.rows(), a.cols(), x);
    for (x, y) in a.data().iter().zip(b.data()) {
        assert!((x - y).abs() < 4e-15, "{x} {y} {a:?} {b:?}");
    }
}

#[test]
fn numpy_answers_with_numpys_signs() {
    let r = numpy_svd(&rows(2, 2, &[1.0, 2.0, 3.0, 4.0]), true, &never).unwrap();
    close(&r.u, &[-0.40455358483375703, -0.9145142956773042, -0.9145142956773045, 0.4045535848337568]);
    close(&r.vh, &[-0.5760484367663209, -0.8174155604703631, 0.8174155604703631, -0.5760484367663209]);
    assert!((r.s[0] - 5.464985704219043).abs() < 2e-15 && (r.s[1] - 0.3659661906262574).abs() < 1e-15);
    let r = numpy_svd(&rows(2, 3, &[1.0, 2.0, 3.0, 4.0, 5.0, 6.0]), true, &never).unwrap();
    close(&r.u, &[-0.38631770311861147, -0.9223657800770585, -0.9223657800770585, 0.38631770311861147]);
    close(&r.vh, &[-0.4286671335486261, -0.5663069188480352, -0.7039467041474442, 0.8059639085892976, 0.11238241409659372, -0.58119908039611, 0.40824829046386285, -0.816496580927726, 0.40824829046386313]);
    let r = numpy_svd(&rows(1, 1, &[-2.0]), true, &never).unwrap();
    assert_eq!((r.u.data(), &r.s[..], r.vh.data()), (&[-1.0][..], &[2.0][..], &[1.0][..]));
    let r = numpy_svd(&Mat::new(1, 1, vec![C64::new(3.0, -4.0)]).unwrap(), true, &never).unwrap();
    let u = r.u.get(0, 0).unwrap();
    assert!((u.re - 0.6).abs() < 1e-15 && (u.im + 0.8).abs() < 1e-15 && r.vh.data() == [C64::new(1.0, 0.0)], "{r:?}");
}

#[test]
fn numpy_huge_and_tiny() {
    let r = numpy_svd(&rows(2, 2, &[1e308, 1e308, 1e308, -1e308]), true, &never).unwrap();
    assert!(r.s.iter().all(|s| (s / 1e308 - 2f64.sqrt()).abs() < 1e-15));
    // the largest singular value is 5.1e308: over the largest double, so infinite, as in NumPy
    assert_eq!(numpy_svdvals(&rows(3, 3, &[1.7e308; 9]), &never).unwrap()[0], f64::INFINITY);
    assert_eq!(numpy_svdvals(&rows(2, 2, &[5e-324, 0.0, 0.0, 1e-320]), &never).unwrap(), [1e-320, 5e-324]);
}

#[test]
fn empty_shapes() {
    for (m, n) in [(0, 0), (0, 3), (3, 0)] {
        let a = Mat::<f64>::new(m, n, vec![]).unwrap();
        for (full, u, v) in [(true, (m, m), (n, n)), (false, (m, 0), (0, n))] {
            let r = numpy_svd(&a, full, &never).unwrap();
            assert_eq!((shape(&r.u), r.s.len(), shape(&r.vh)), (u, 0, v));
            if full {
                assert!((0..n).all(|i| (0..n).all(|j| r.vh.get(i, j) == Some((i == j) as u8 as f64))));
                assert!((0..m).all(|i| (0..m).all(|j| r.u.get(i, j) == Some((i == j) as u8 as f64))));
            }
        }
        assert_eq!(numpy_cond(&a, false, &never), Err(SvdError::Empty));
        for (e, u, v) in [(Economy::No, (m, m), (n, n)), (Economy::Econ, (m, 0), (n, 0))] {
            let r = matlab_svd(&a, e, &never).unwrap();
            assert_eq!((shape(&r.u.unwrap()), shape(&r.v.unwrap())), (u, v));
        }
        assert_eq!(matlab_cond(&a, &never), Ok(0.0));
        assert_eq!(r_svd(&a, None, None, &never), Err(SvdError::Empty));
    }
}

#[test]
fn nan_and_infinity() {
    for bad in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        for (m, n) in [(1, 1), (2, 2), (3, 2), (2, 3), (9, 9)] {
            for at in [0, m * n - 1] {
                let mut x = vec![1.0; m * n];
                x[at] = bad;
                let a = rows(m, n, &x);
                let e = SvdError::NotFinite;
                assert_eq!(numpy_svd(&a, true, &never), Err(e));
                assert_eq!(numpy_svdvals(&a, &never), Err(e));
                assert_eq!(numpy_cond(&a, false, &never), Err(e));
                assert_eq!(r_svd(&a, None, None, &never), Err(e));
                let r = matlab_svd(&a, Economy::No, &never).unwrap();
                let (u, v) = (r.u.unwrap(), r.v.unwrap());
                assert_eq!((shape(&u), shape(&v), r.s.len()), ((m, m), (n, n), m.min(n)));
                assert!(u.data().iter().chain(v.data()).chain(&r.s).all(|x| x.is_nan()));
                assert!(matlab_cond(&a, &never).unwrap().is_nan() && matlab_svdvals(&a, &never).unwrap()[0].is_nan());
            }
        }
    }
    // the imaginary part alone
    let a = Mat::new(1, 2, vec![C64::new(1.0, 0.0), C64::new(1.0, f64::NAN)]).unwrap();
    assert_eq!(numpy_svdvals(&a, &never), Err(SvdError::NotFinite));
}

#[test]
fn condition_numbers() {
    let z = Mat::new(3, 2, vec![0.0; 6]).unwrap();
    assert_eq!((numpy_cond(&z, false, &never), numpy_cond(&z, true, &never)), (Ok(f64::INFINITY), Ok(f64::INFINITY)));
    let s = rows(2, 2, &[1.0, 0.0, 0.0, 0.0]);
    assert_eq!((numpy_cond(&s, false, &never), numpy_cond(&s, true, &never)), (Ok(f64::INFINITY), Ok(0.0)));
    assert_eq!(numpy_cond(&rows(3, 1, &[1.0, 1.0, 1.0]), false, &never), Ok(1.0));
    assert_eq!((matlab_cond(&s, &never), matlab_cond(&rows(2, 2, &[2.0, 0.0, 0.0, 0.5]), &never)), (Ok(f64::INFINITY), Ok(4.0)));
}

#[test]
fn economy_and_counts() {
    let mut r = Rng(9);
    for (m, n) in [(5, 3), (3, 5), (4, 4)] {
        let a = random::<C64>(&mut r, m, n);
        let k = m.min(n);
        let f = |e| {
            let r = matlab_svd(&a, e, &never).unwrap();
            (shape(&r.u.unwrap()), shape(&r.v.unwrap()))
        };
        assert_eq!(f(Economy::No), ((m, m), (n, n)));
        assert_eq!(f(Economy::Econ), ((m, k), (n, k)));
        assert_eq!(f(Economy::Zero), if m > n { ((m, k), (n, k)) } else { ((m, m), (n, n)) });
        let g = |nu, nv| r_svd(&a, nu, nv, &never).map(|r| (r.u.map(|u| u.cols()), r.v.map(|v| v.cols())));
        assert_eq!(g(None, None), Ok((Some(k), Some(k))));
        assert_eq!(g(Some(0), Some(0)), Ok((None, None)));
        assert_eq!(g(Some(m), Some(1)), Ok((Some(m), Some(1))));
        assert_eq!(g(Some(2), Some(n)), Ok((Some(2), Some(n))));
        assert_eq!((g(Some(m + 1), None), g(None, Some(n + 1))), (Err(SvdError::Shape), Err(SvdError::Shape)));
    }
}

#[test]
fn errors_are_values() {
    assert_eq!(Mat::new(2, 2, vec![1.0; 3]).unwrap_err(), SvdError::Shape);
    assert_eq!(Mat::<f64>::new(usize::MAX, 2, vec![]).unwrap_err(), SvdError::Shape);
    // no elements, but an identity of 2^80 entries asked for
    let a = Mat::<f64>::new(0, 1 << 40, vec![]).unwrap();
    for v in [Vectors::None, Vectors::Thin] {
        assert!(svd(&a, v, Method::DivideAndConquer, &never).is_ok());
    }
    assert_eq!(numpy_svd(&a, true, &never).unwrap_err(), SvdError::TooLarge);
    let a = Mat::new(1, 1 << 20, vec![1.0; 1 << 20]).unwrap();
    assert!((numpy_svd(&a, false, &never).unwrap().s[0] - 1024.0).abs() < 1e-12);
    assert_eq!(bidiagonal_svd(&[1.0, 2.0], &[], Side::Upper, true, Method::QrIteration, &never).unwrap_err(), SvdError::Shape);
    assert_eq!(bidiagonal_svd(&[1.0, 2.0], &[f64::NAN], Side::Upper, true, Method::QrIteration, &never).unwrap_err(), SvdError::NotFinite);
    assert_eq!(bidiagonal_svd(&[], &[], Side::Upper, true, Method::QrIteration, &never).unwrap().s, []);
    // cancelled at every call in turn, then done
    let a = random::<f64>(&mut Rng(3), 60, 60);
    for me in [Method::DivideAndConquer, Method::QrIteration, Method::Jacobi] {
        let mut stops = 0;
        for after in 0.. {
            let left = std::cell::Cell::new(after);
            let r = svd(&a, Vectors::Full, me, &|| {
                left.set(left.get() - 1);
                left.get() < 0
            });
            match r {
                Err(SvdError::Cancelled) => stops += 1,
                r => {
                    assert!(r.is_ok());
                    break;
                }
            }
        }
        assert!(stops >= 8, "{me:?} {stops}");
    }
}

#[test]
fn deterministic() {
    let a = random::<f64>(&mut Rng(4), 90, 70);
    let f = || svd(&a, Vectors::Full, Method::DivideAndConquer, &never).unwrap();
    assert_eq!(f(), f());
}

/// The signs numpy.linalg.svd (2.5.1) gives when one-row blocks split off in divide and conquer, over 25 columns: V has a negative entry's sign, but for the last
/// row, where U has it. (A reader's comparison with NumPy found all of them in U.)
#[test]
fn signs_of_one_row_blocks_as_numpy() {
    fn diagonal<T: Scalar>(d: &[f64]) {
        let n = d.len();
        let a = Mat::new(n, n, (0..n * n).map(|q| T::from_re(if q % (n + 1) == 0 { d[q / n] } else { 0.0 })).collect()).unwrap();
        let r = numpy_svd(&a, true, &never).unwrap();
        // the order: by size, the first of equal ones first
        let mut order: Vec<usize> = (0..n).collect();
        order.sort_by(|&i, &j| d[j].abs().total_cmp(&d[i].abs()));
        for (k, &i) in order.iter().enumerate() {
            let sign = if d[i].is_sign_negative() { -1.0 } else { 1.0 };
            let want = if i + 1 == n { (sign, 1.0) } else { (1.0, sign) };
            assert_eq!((r.u.get(i, k).unwrap().re(), r.vh.get(k, i).unwrap().re()), want, "n = {n}, row {i}, pair {k}");
            assert!((r.s[k] - d[i].abs()).abs() < 1e-15, "{k}");
        }
    }
    // -I, a graded diagonal with a -0, and n = 1
    diagonal::<f64>(&[-1.0; 26]);
    diagonal::<C64>(&[-1.0; 26]);
    let mut d: Vec<f64> = (0..30).map(|i| 10f64.powf(-0.25 * i as f64) * if i % 3 == 0 { -1.0 } else { 1.0 }).collect();
    d[7] = -0.0;
    d[29] = -d[29];
    diagonal::<f64>(&d);
    diagonal::<C64>(&d);
    d[29] = -d[29];
    diagonal::<f64>(&d);
    diagonal::<f64>(&[-2.0]);
    diagonal::<f64>(&[2.0]);
}
