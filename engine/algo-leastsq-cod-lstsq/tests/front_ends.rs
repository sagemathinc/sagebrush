//! The conventions of MATLAB, NumPy, SciPy and R: published examples, and what the programs print (PROVENANCE.md).
mod common;
use common::*;
use cod_lstsq::front::*;
use cod_lstsq::*;
use lstsq_check as ck;

fn near(x: &[f64], y: &[f64], t: f64) -> bool {
    x.len() == y.len() && x.iter().zip(y).all(|(x, y)| (x - y).abs() <= t * y.abs().max(1.0) || (x.is_nan() && y.is_nan()))
}
fn rows(m: usize, n: usize, d: &[f64]) -> Mat<f64> {
    Mat::from_row_major(m, n, d).unwrap()
}
fn col(d: &[f64]) -> Mat<f64> {
    Mat::new(d.len(), 1, d.to_vec()).unwrap()
}

#[test]
fn matlab_published() {
    // lsqminnorm's page: [2 3] x = 8
    let (a, b) = (rows(1, 2, &[2.0, 3.0]), col(&[8.0]));
    let (x, w) = matlab_mldivide(&a, &b, &never).unwrap();
    assert!(near(x.data(), &[0.0, 8.0 / 3.0], 1e-15) && x.data()[0] == 0.0 && w.is_none());
    let (x, w) = matlab_lsqminnorm(&a, &b, None, &never).unwrap();
    assert!(near(x.data(), &[16.0 / 13.0, 24.0 / 13.0], 1e-15) && w.is_none());
    // the same page's warning: rank 2, tol = 1.072041e-14
    let a = rows(3, 3, &[1.0, 2.0, 3.0, 4.0, 5.0, 9.0, 6.0, 7.0, 13.0]);
    let (x, w) = matlab_lsqminnorm(&a, &col(&[2.0, 5.0, 7.0]), None, &never).unwrap();
    assert!(near(x.data(), &[-1.0 / 3.0, 2.0 / 3.0, 1.0 / 3.0], 1e-14));
    assert_eq!(w.unwrap().to_string(), "Rank deficient, rank = 2, tol =  1.072041e-14.");
    // decomposition's page: ones(3) by QR gives [1; 0; 0] and tol = 1.153778e-15
    let a = real(3, 3, |_, _| 1.0);
    let d = matlab_decomposition(&a, MatlabKind::Qr, None, &never).unwrap();
    assert!(near(d.solve(&col(&[1.0, 1.0, 1.0]), &never).unwrap().data(), &[1.0, 0.0, 0.0], 1e-15));
    assert_eq!((d.rank(), d.warning().unwrap().to_string()), (1, "Rank deficient, rank = 1, tol =  1.153778e-15.".into()));
    assert!(d.solve_adjoint(&col(&[1.0, 1.0, 1.0]), &never).is_none());
    let d = matlab_decomposition(&a, MatlabKind::Cod, None, &never).unwrap();
    let third = [1.0 / 3.0; 3];
    assert!(near(d.solve(&col(&[1.0, 1.0, 1.0]), &never).unwrap().data(), &third, 1e-15));
    assert!(near(d.solve_adjoint(&col(&[1.0, 1.0, 1.0]), &never).unwrap().unwrap().data(), &third, 1e-15));
}
#[test]
fn matlab_magic() {
    // magic(8)(:, 1:6) \ (260 ones): rank 3, the published basic solution [3 4 0 0 1 0]; columns 5 and 6 tie after two steps
    let magic = |i: usize, j: usize| {
        let v = (i * 8 + j + 1) as f64;
        if (i % 4 == j % 4) || (i % 4 + j % 4 == 3) { 65.0 - v } else { v }
    };
    let a = real(8, 6, magic);
    let (x, w) = matlab_mldivide(&a, &real(8, 1, |_, _| 260.0), &never).unwrap();
    // (the warning as printed on pinv's page, for the same matrix: 8 * 2^-52 * 106)
    assert_eq!(w.unwrap().to_string(), "Rank deficient, rank = 3, tol =  1.882938e-13.");
    assert!(near(x.data(), &[3.0, 4.0, 0.0, 0.0, 1.0, 0.0], 1e-13), "{:?}", x.data());
    let (x, _) = matlab_lsqminnorm(&a, &real(8, 1, |_, _| 260.0), None, &never).unwrap();
    // (pinv(A) b, published: 1.1538 1.4615 1.3846 1.3846 1.4615 1.1538)
    assert!(near(x.data(), &[15.0 / 13.0, 19.0 / 13.0, 18.0 / 13.0, 18.0 / 13.0, 19.0 / 13.0, 15.0 / 13.0], 1e-13), "{:?}", x.data());
}
#[test]
fn matlab_tolerance_and_shapes() {
    let mut g = Rng(1);
    let a = scale_cols(&random::<f64>(&mut g, 9, 6), |j| 10f64.powi(-2 * j as i32));
    let f = matlab_qr(&a, true, &never).unwrap();
    assert_eq!((f.q.cols(), f.r.rows()), (6, 6));
    assert_eq!((matlab_qr(&a, false, &never).unwrap().q.cols(), matlab_qr(&a, false, &never).unwrap().r.rows()), (9, 9));
    let b = random::<f64>(&mut g, 9, 2);
    for tol in [0.0, 1e-9, 1e-5, 1e-3, 1e3] {
        let want = (0..6).filter(|i| f.r.get(*i, *i).unwrap().abs() > tol).count();
        let d = matlab_decomposition(&a, MatlabKind::Cod, Some(tol), &never).unwrap();
        assert_eq!(d.rank(), want);
        assert_eq!(matlab_lsqminnorm(&a, &b, Some(tol), &never).unwrap().1.map(|w| w.rank), (want < 6).then_some(want));
    }
    assert_eq!(matlab_lsqminnorm(&a, &b, Some(-1.0), &never).unwrap_err(), LsError::Tolerance);
    // the default at every scale of A: the same rank, though |R_11| is out of range at one end and the tolerance at the other
    let r = int_rank::<f64>(&mut g, 7, 5, 3);
    for e in [-1060, 0, 1012] {
        let a = map(&r, |x| x * 2f64.powi(e / 2) * 2f64.powi(e - e / 2));
        assert_eq!(matlab_mldivide(&a, &real(7, 1, |_, _| 0.0), &never).unwrap().1.unwrap().rank, 3, "2^{e}");
    }
    let (x, w) = matlab_mldivide(&Mat::new(0, 3, vec![]).unwrap(), &Mat::<f64>::new(0, 2, vec![]).unwrap(), &never).unwrap();
    assert!(x.data() == [0.0; 6] && w.is_none());
}

/// An SVD good enough for the join's tests: A = U diag(s) V^H is made from its parts, by reflections.
fn made_svd(g: &mut Rng, mm: usize, n: usize, s: &[f64]) -> (Mat<Z>, Mat<Z>, Mat<Z>) {
    let k = mm.min(n);
    let q = |g: &mut Rng, m: usize| qr_pivoted(&random::<Z>(g, m, k), &never).unwrap().q(k, &never).unwrap();
    let (u, v) = (q(g, mm), q(g, n));
    let a = mat(mm, n, |i, j| (0..k).fold(Z::default(), |t, l| t + (u.get(i, l).unwrap() * v.get(j, l).unwrap().conj()).scale(s[l])));
    (a, u, v)
}
#[test]
fn svd_joins_the_decomposition() {
    let mut g = Rng(4);
    for (mm, n, s) in [(8, 5, vec![5.0, 3.0, 1.0, 0.5, 0.2]), (8, 5, vec![5.0, 3.0, 1.0, 0.0, 0.0]), (4, 9, vec![2.0, 1.0, 1.0, 0.1]), (6, 6, vec![1.0; 6]), (5, 3, vec![0.0; 3])] {
        for f in [1.0, 1e-290, 1e290] {
            let s: Vec<f64> = s.iter().map(|x| x * f).collect();
            let (a, u, v) = made_svd(&mut g, mm, n, &s);
            let d = SvdInput { u: &u, s: &s, v: &v };
            let b = map(&random::<Z>(&mut g, mm, 3), |x| x.scale(f));
            let x = lstsq_from_svd(&d, &b, SvdRule::Gelsd(1e-12), &never).unwrap();
            let (y, r) = lstsq_min_norm(&a, &b, RankRule::Condition(1e-12), &never).unwrap();
            assert_eq!(x.rank, r.rank);
            assert!(x.x.data().iter().zip(y.x.data()).all(|(x, y)| (*x - *y).re.hypot((*x - *y).im) < 1e-12), "{mm} x {n}, {f:e}");
            assert!(x.residual_norms.iter().zip(&y.residual_norms).all(|(x, y)| (x / f - y / f).abs() < 1e-12));
        }
    }
}
#[test]
fn numpy_and_scipy_rules() {
    let id = |n: usize| real(n, n, |i, j| if i == j { 1.0 } else { 0.0 });
    let s = [3.0, 1.0, 1e-17];
    let i3 = id(3);
    let d = SvdInput { u: &i3, s: &s, v: &i3 };
    let b = col(&[1.0, 1.0, 1.0]);
    // (rcond, numpy's rank, gelsd's, gelss's): seen in NumPy 2.5.1 and SciPy 1.18.1
    for (c, np, sd, ss) in [(0.0, 2, 2, 3), (1.0, 2, 2, 0), (2.0, 2, 2, 0)] {
        assert_eq!(numpy_lstsq(&d, &b, Some(c), &never).unwrap().rank, np);
        assert_eq!(scipy_lstsq_svd(&d, &b, Some(c), SvdDriver::Gelsd, &never).unwrap().rank, sd);
        assert_eq!(scipy_lstsq_svd(&d, &b, Some(c), SvdDriver::Gelss, &never).unwrap().rank, ss);
    }
    assert_eq!(numpy_lstsq(&d, &b, Some(-1.0), &never).unwrap().rank, 2);
    let a = real(3, 3, |i, j| if i == j { s[i] } else { 0.0 });
    for (c, r) in [(None, 2), (Some(0.0), 3), (Some(1.0), 1), (Some(2.0), 1)] {
        let x = scipy_lstsq_gelsy(&a, &b, c, &never).unwrap();
        assert!(x.rank == r && x.residuals.is_empty() && x.s.is_none());
    }
    for bad in [-1.0, f64::NAN] {
        assert_eq!(scipy_lstsq_gelsy(&a, &b, Some(bad), &never), Err(LsError::Tolerance));
        assert_eq!(scipy_lstsq_svd(&d, &b, Some(bad), SvdDriver::Gelsd, &never), Err(LsError::Tolerance));
    }
    // residuals: m > n and full rank; m > n and not; m <= n
    let u = real(3, 2, |i, j| if i == j { 1.0 } else { 0.0 });
    let b = rows(3, 2, &[2.0, 0.0, 1.0, 1.0, 3.0, 0.5]);
    let v = id(2);
    let full = SvdInput { u: &u, s: &[2.0, 1.0], v: &v };
    let low = SvdInput { u: &u, s: &[2.0, 0.0], v: &v };
    assert_eq!(numpy_lstsq(&full, &b, None, &never).unwrap().residuals, [9.0, 0.25]);
    assert!(numpy_lstsq(&low, &b, None, &never).unwrap().residuals.is_empty());
    assert_eq!(scipy_lstsq_svd(&full, &b, None, SvdDriver::Gelsd, &never).unwrap().residuals, [9.0, 0.25]);
    let r = scipy_lstsq_svd(&low, &b, None, SvdDriver::Gelss, &never).unwrap().residuals;
    assert!(r.len() == 2 && r.iter().all(|x| x.is_nan()));
    let wide = SvdInput { u: &v, s: &[2.0, 1.0], v: &u };
    assert!(numpy_lstsq(&wide, &rows(2, 1, &[1.0, 1.0]), None, &never).unwrap().residuals.is_empty());
    // a NaN in one column of b
    let b = rows(3, 2, &[2.0, 0.0, f64::NAN, 1.0, 3.0, 0.5]);
    let r = numpy_lstsq(&full, &b, None, &never).unwrap();
    assert!(r.x.data()[..2].iter().all(|x| x.is_nan()) && near(&r.x.data()[2..], &[0.0, 1.0], 1e-15));
    assert!(r.residuals[0].is_nan() && r.residuals[1] == 0.25);
    assert_eq!(scipy_lstsq_svd(&full, &b, None, SvdDriver::Gelsd, &never), Err(LsError::NotFinite));
    // empty shapes: (m, n), numpy's residuals for ones, scipy's
    for (mm, n, np, sp) in [(0, 3, vec![], vec![]), (3, 0, vec![3.0, 3.0], vec![3.0, 3.0]), (0, 0, vec![], vec![0.0, 0.0])] {
        let (u, v) = (Mat::new(mm, 0, vec![]).unwrap(), Mat::<f64>::new(n, 0, vec![]).unwrap());
        let d = SvdInput { u: &u, s: &[], v: &v };
        let b = real(mm, 2, |_, _| 1.0);
        let r = numpy_lstsq(&d, &b, None, &never).unwrap();
        assert!(near(&r.residuals, &np, 1e-15) && r.x.data().len() == 2 * n && r.x.data().iter().all(|x| *x == 0.0));
        assert!(near(&scipy_lstsq_svd(&d, &b, None, SvdDriver::Gelsd, &never).unwrap().residuals, &sp, 1e-15));
        let r = scipy_lstsq_gelsy(&Mat::new(mm, n, vec![]).unwrap(), &b, None, &never).unwrap();
        assert!(near(&r.residuals, &sp, 1e-15) && r.rank == 0 && r.s == Some(vec![]));
    }
    // not an SVD
    for s in [[1.0, 2.0], [1.0, -1.0], [f64::NAN, 0.0], [f64::INFINITY, 0.0]] {
        assert_eq!(numpy_lstsq(&SvdInput { u: &u, s: &s, v: &v }, &real(3, 1, |_, _| 1.0), None, &never), Err(LsError::BadSvd));
    }
    assert_eq!(lstsq_from_svd(&full, &real(2, 1, |_, _| 1.0), SvdRule::Gelsd(0.1), &never), Err(LsError::Shape));
}
#[test]
fn scipy_qr_shapes() {
    for (mm, n) in [(0, 3), (3, 0), (0, 0), (2, 3), (3, 2)] {
        let a = real(mm, n, |_, _| 1.0);
        let f = scipy_qr(&a, false, &never).unwrap();
        assert_eq!((f.q.rows(), f.q.cols(), f.r.rows(), f.r.cols(), f.p.len()), (mm, mm, mm, n, n));
        let f = scipy_qr(&a, true, &never).unwrap();
        assert_eq!((f.q.rows(), f.q.cols(), f.r.rows(), f.r.cols()), (mm, mm.min(n), mm.min(n), n));
    }
    // [[1j, 1], [1, 1]] as SciPy prints it
    let a = mat(2, 2, |i, j| if (i, j) == (0, 0) { C64::new(0.0, 1.0) } else { C64::new(1.0, 0.0) });
    let f = scipy_qr(&a, false, &never).unwrap();
    let h = 0.5f64.sqrt();
    let want = [C64::new(-2.0 * h, 0.0), C64::default(), C64::new(-h, h), C64::new(-1.0, 0.0)];
    assert!(f.r.data().iter().zip(want).all(|(x, y)| (x.re - y.re).abs() + (x.im - y.im).abs() < 1e-15));
}

const TOL: f64 = 1e-7;
#[test]
fn r_limited_pivoting() {
    let (a, b) = ([1.0, 2.0, 3.0, 4.0], [1.0, -1.0, 1.0, 1.0]);
    let bind = |c: &[&dyn Fn(usize) -> f64]| mat(4, c.len(), |i, j| c[j](i));
    let q = |x: &Mat<f64>, tol: f64| {
        let f = r_qr(x, tol, &never).unwrap();
        let d: Vec<f64> = (0..x.rows().min(x.cols())).map(|i| f.factorization().r(x.rows()).unwrap().get(i, i).unwrap()).collect();
        (f.rank(), f.pivot().iter().map(|j| j + 1).collect::<Vec<_>>(), d)
    };
    let (fa, f2a, fb, e, z) = (|i: usize| a[i], |i: usize| 2.0 * a[i], |i: usize| b[i], |i: usize| if i == 0 { 1.0 } else { 0.0 }, |_: usize| 0.0);
    let ab = |i: usize| a[i] + b[i];
    // rank and pivot as R 4.3.3 prints them
    let (r, p, d) = q(&bind(&[&fa, &fa, &fb, &fb]), TOL);
    assert_eq!((r, p), (2, vec![1, 3, 2, 4]));
    assert!(near(&d[..2], &[-5.4772255750516612, 1.6733200530681511], 1e-15));
    let (r, p, d) = q(&bind(&[&fa, &f2a, &fb, &ab, &e]), TOL);
    assert_eq!((r, p), (3, vec![1, 3, 5, 2, 4]));
    assert!(near(&d[..3], &[-5.4772255750516612, 1.6733200530681511, 0.85912469298422445], 1e-14));
    assert_eq!(q(&bind(&[&z, &fa, &z, &fb]), TOL).1, [2, 4, 1, 3]);
    assert_eq!(q(&bind(&[&fa, &fb, &fa, &fb, &e]), TOL).1, [1, 2, 5, 3, 4]);
    assert_eq!(q(&real(3, 2, |_, _| 0.0), TOL), (0, vec![1, 2], vec![0.0, 0.0]));
    // the threshold is relative to the column's own norm, not to the matrix's
    for (d, r) in [(0.99e-7, 1), (1.01e-7, 2)] {
        let y = move |i: usize| [1.0, d, 0.0, 0.0][i];
        let (k, _, g) = q(&bind(&[&e, &y]), TOL);
        assert_eq!(k, r);
        // (R's sign: -1, where LAPACK leaves the finished column alone)
        assert_eq!(g[0], -1.0);
    }
    assert_eq!(q(&scale_cols(&bind(&[&fa, &fb]), |j| [1e10, 1e-10][j]), TOL).0, 2);
    // the tolerance 0 keeps everything, 2 nothing
    assert_eq!(q(&bind(&[&fa, &fa, &fb]), 0.0).0, 3);
    assert_eq!(q(&bind(&[&fa, &fa, &fb]), -1.0).0, 3);
    assert_eq!(q(&bind(&[&fa, &fb]), 2.0).0, 0);
    assert_eq!(r_qr(&bind(&[&fa]), f64::NAN, &never).unwrap_err(), LsError::Tolerance);
    // wide
    assert_eq!(q(&rows(2, 4, &[1.0, 2.0, 5.0, 1.0, 2.0, 4.0, 7.0, 1.0]), TOL).1, [1, 3, 4, 2]);
    assert_eq!(q(&rows(1, 1, &[3.0]), TOL), (1, vec![1], vec![3.0]));
}
/// tools/r_rule.R's calls, as R 4.3.3 answered them: each settles a part of the rule for dependent columns (SPEC.md).
#[test]
fn r_rule_as_observed() {
    let (mut calls, mut rounding) = (0, 0);
    for line in include_str!("r_rule.txt").lines().filter(|l| !l.starts_with('#')) {
        let (name, v) = line.split_once(' ').unwrap();
        let v: Vec<f64> = v.split_whitespace().map(|x| x.parse().unwrap()).collect();
        let (n, p, t) = (v[0] as usize, v[1] as usize, v[2]);
        let x = Mat::new(n, p, v[3..3 + n * p].to_vec()).unwrap();
        let (rank, v) = (v[3 + n * p] as usize, &v[4 + n * p..]);
        let f = r_qr(&x, t, &never).unwrap();
        if name.starts_with("rounding_") {
            // the rule, with the product tol ||x|| rounded once: (what remains, the norm) of the last column
            let want = match name {
                "rounding_years" => 3,
                _ => {
                    let c = &x.data()[(p - 1) * n..];
                    let norm = c.iter().map(|x| x * x).sum::<f64>().sqrt();
                    p - usize::from(c[n - 1] < t * norm)
                }
            };
            assert_eq!(f.rank(), want, "{line}");
            rounding += 1;
            continue;
        }
        calls += 1;
        assert_eq!(f.rank(), rank, "{line}");
        assert!(f.pivot().iter().zip(v).all(|(a, b)| *a + 1 == *b as usize), "{line}: {:?}", f.pivot());
        let r = f.factorization().r(n.min(p)).unwrap();
        let mut least = 1.0f64;
        for i in 0..n.min(p) {
            let j = f.pivot()[i];
            let size = x.data()[j * n..(j + 1) * n].iter().fold(0.0f64, |s, x| s.hypot(*x));
            // (a kept column of which little is left passes on its rounding errors; past the rank a sign can be that of one)
            let (a, b, t) = (r.get(i, i).unwrap(), v[p + i], 1e-14 / least * size);
            if i < rank && b != 0.0 {
                least = least.min(b.abs() / size);
            }
            assert!((a - b).abs() <= t || (i >= rank && (a + b).abs() <= t), "{line}: {i}, {a:e}");
        }
    }
    assert_eq!((calls, rounding), (81, 9));
}

/// tools/r_random.R's designs, with R 4.3.3's rank and pivots, exactly, and its R and coefficients, to rounding. R_RANDOM=FILE: another file it wrote.
#[test]
fn r_random_designs() {
    let text = std::env::var("R_RANDOM").map_or(include_str!("r_random.txt").to_string(), |f| std::fs::read_to_string(f).unwrap());
    let (mut all, mut deficient, mut turned, mut worst) = (0, 0, 0, [0.0f64; 3]);
    for (t, line) in text.lines().enumerate() {
        let v: Vec<f64> = line.split_whitespace().map(|x| x.parse().unwrap()).collect();
        let (n, p) = (v[0] as usize, v[1] as usize);
        let k = n.min(p);
        let mut at = 2;
        let mut take = |l: usize| {
            at += l;
            &v[at - l..at]
        };
        let (x, g, y, r, pivot) = (take(n * p), take(p), take(n), take(1)[0] as usize, take(p));
        let (rr, coef) = (take((0..p).map(|j| k.min(j + 1)).sum()), take(p));
        assert_eq!(at, v.len());
        let l = r_lm_fit(&real(n, p, |i, j| x[i + j * n] * 2f64.powi(g[j] as i32)), &col(y), TOL, true, &never).unwrap();
        let ours: Vec<usize> = l.qr.pivot().iter().map(|j| j + 1).collect();
        assert!(l.rank == r && ours.iter().zip(pivot).all(|(a, b)| *a == *b as usize), "{t}: R {r} {pivot:?}, ours {} {ours:?}", l.rank);
        all += 1;
        deficient += usize::from(r < k);
        let norm = |x: &[f64]| x.iter().fold(0.0f64, |s, x| s.hypot(*x));
        let size: Vec<f64> = ours.iter().map(|j| norm(&x[(j - 1) * n..j * n])).collect();
        let a = l.qr.factorization().r(k).unwrap();
        let a = |i: usize, j: usize| a.get(i, j).unwrap() * 2f64.powi(-(g[ours[j] - 1] as i32));
        let b = |i: usize, j: usize| rr[(0..j).map(|j| k.min(j + 1)).sum::<usize>() + i];
        // the rows of the rank, each up to its sign (a pivot entry that is a rounding error decides it), by the least part of a column that was kept
        let least = (0..r).fold(1.0f64, |s, i| s.min(b(i, i).abs() / size[i]));
        for i in 0..r {
            let s = if a(i, i) * b(i, i) < 0.0 { -1.0 } else { 1.0 };
            turned += usize::from(s < 0.0);
            for j in i..p {
                worst[0] = worst[0].max((s * a(i, j) - b(i, j)).abs() / size[j].max(1.0) * least);
            }
        }
        // below them the norm of each column
        for j in r..p {
            let below = |f: &dyn Fn(usize, usize) -> f64| (r..k.min(j + 1)).fold(0.0f64, |s, i| s.hypot(f(i, j)));
            worst[1] = worst[1].max((below(&a) - below(&b)).abs() / size[j].max(1.0) * least);
        }
        for j in 0..p {
            let (c, d, s) = (l.coefficients.coef.data()[j] * 2f64.powi(g[j] as i32), coef[j], norm(&x[j * n..(j + 1) * n]));
            assert_eq!(c.is_nan(), d.is_nan(), "{t}");
            if !d.is_nan() {
                worst[2] = worst[2].max((c - d).abs() * s / norm(y).max(1.0) * least * least);
            }
        }
    }
    println!("{all} designs, {deficient} of rank under min(n, p), {turned} rows of the other sign; largest differences {worst:?}");
    // (R's 13 digits are most of the first; the last grows with the size: 70 in the large files)
    assert!(worst[0] < 1e-12 && worst[1] < 1e-14 && worst[2] < 1e-11, "{worst:?}");
    assert!(all >= 2500 && deficient >= 600);
}

/// The norm of what remains is computed from its entries: a column whose ratio is 1e-6 or more (relatively) from the tolerance is kept or not as the rule says, however many
/// steps led there, if the columns kept before are far from dependent (here they are orthogonal). (tools/r_norms.R: R errs in up to half of the "steps" within 1e-3 of the tolerance.)
#[test]
fn r_rule_near_the_tolerance() {
    let mut g = Rng(5656);
    for t in 0..20_000 {
        let k = 1 + g.below(12);
        let delta = 10f64.powf(-1.0 - 5.0 * g.f().abs()) * if t % 2 == 0 { 1.0 } else { -1.0 };
        let c: Vec<f64> = (0..k).map(|i| (1.0 + 0.3 * g.f()) * 10f64.powf(if t % 3 == 0 { 0.0 } else { -7.0 * i as f64 / k as f64 })).collect();
        let ratio = TOL * (1.0 + delta);
        let last = ratio * c.iter().fold(0.0f64, |s, x| s.hypot(*x)) / (1.0 - ratio * ratio).sqrt();
        // unit vectors and (c, last, 0, 0), all turned by one reflector
        let mm = k + 3;
        let u: Vec<f64> = (0..mm).map(|_| g.f()).collect();
        let uu: f64 = u.iter().map(|x| x * x).sum();
        let x = real(mm, k + 1, |i, j| {
            let e = |i: usize| if j < k { f64::from(i == j) } else if i < k { c[i] } else if i == k { last } else { 0.0 };
            e(i) - 2.0 * u[i] * (0..mm).map(|l| u[l] * e(l)).sum::<f64>() / uu
        });
        assert_eq!(r_qr(&x, TOL, &never).unwrap().rank(), if delta > 0.0 { k + 1 } else { k }, "{t}: {k} columns, {delta:e}");
    }
}
#[test]
fn r_blocks_agree_with_one_column_at_a_time() {
    // dependent columns among many: the pivots by the definition, computed with projections
    let mut g = Rng(12);
    for (mm, n, k) in [(80, 100, 45), (120, 70, 50), (50, 90, 50)] {
        let b = random::<f64>(&mut g, mm, k);
        // each column is new, or a combination of two earlier ones
        let mut cols: Vec<Vec<f64>> = Vec::new();
        let (mut kept, mut sent, mut next) = (vec![], vec![], 0);
        for j in 0..n {
            if next < k && (j < 2 || g.below(3) > 0) {
                cols.push(b.data()[next * mm..(next + 1) * mm].to_vec());
                next += 1;
                kept.push(j);
            } else {
                let (p, q, s) = (g.below(j), g.below(j), g.f());
                cols.push((0..mm).map(|i| cols[p][i] + s * cols[q][i]).collect());
                sent.push(j);
            }
        }
        let a = Mat::new(mm, n, cols.concat()).unwrap();
        let f = r_qr(&a, TOL, &never).unwrap();
        assert_eq!(f.rank(), kept.len());
        if kept.len() < mm {
            kept.extend(&sent);
            assert_eq!(f.pivot(), kept);
        }
        let q = m(&f.factorization().q(mm, &never).unwrap());
        lstsq_check::qr(&m(&a), &q, &m(&f.factorization().r(mm).unwrap()), f.pivot(), tol(mm, n)).unwrap();
    }
}
#[test]
fn r_solutions() {
    let x = rows(4, 3, &[1.0, 2.0, 1.0, 2.0, 4.0, -1.0, 3.0, 6.0, 1.0, 4.0, 8.0, 1.0]);
    let y = col(&[1.0, 2.0, 3.0, 5.0]);
    let l = r_lm_fit(&x, &y, TOL, true, &never).unwrap();
    // (as printed by R 4.3.3)
    assert!(near(l.coefficients.coef.data(), &[1.119047619047619, f64::NAN, 0.071428571428571216], 1e-14));
    assert_eq!(l.coefficients.aliased, [false, true, false]);
    assert!(near(l.residuals.data(), &[-0.19047619047619083, -0.16666666666666682, -0.4285714285714286, 0.45238095238095261], 1e-14));
    assert!(near(l.fitted.data(), &[1.1904761904761907, 2.166666666666667, 3.4285714285714284, 4.5476190476190474], 1e-14));
    assert!(near(&l.effects.data()[..2], &[-6.208, 0.12], 1e-3));
    assert_eq!((l.rank, l.df_residual), (2, 2));
    assert_eq!(r_lm_fit(&x, &y, TOL, false, &never).unwrap_err(), LsError::Singular);
    assert_eq!(l.qr.solve(&y, &never), Err(LsError::Singular));
    assert!(near(l.qr.resid(&y, &never).unwrap().data(), l.residuals.data(), 0.0));
    assert!(near(l.qr.fitted(&y, &never).unwrap().data(), l.fitted.data(), 0.0));
    // wide: qr.coef has an NA where qr.solve has 0
    let f = r_qr(&rows(2, 3, &[1.0, 3.0, 5.0, 2.0, 4.0, 7.0]), TOL, &never).unwrap();
    let one = col(&[1.0, 1.0]);
    assert!(near(f.coef(&one, &never).unwrap().coef.data(), &[-0.5, 0.5, f64::NAN], 1e-14));
    assert!(near(f.solve(&one, &never).unwrap().data(), &[-0.5, 0.5, 0.0], 1e-14));
    // no columns, no rows
    let l = r_lm_fit(&Mat::new(4, 0, vec![]).unwrap(), &y, TOL, true, &never).unwrap();
    assert!(l.rank == 0 && l.df_residual == 4 && l.residuals == y && l.coefficients.coef.data().is_empty());
    assert_eq!(r_lm_fit(&Mat::new(0, 2, vec![]).unwrap(), &Mat::new(0, 1, vec![]).unwrap(), TOL, true, &never).unwrap_err(), LsError::Empty);
    assert_eq!(r_lm_fit(&x, &col(&[1.0, f64::NAN, 1.0, 1.0]), TOL, true, &never).unwrap_err(), LsError::NotFinite);
}
#[test]
fn no_rows_and_very_many_columns() {
    // (such a matrix takes no memory, so nothing may be sized by its columns, or go through them, unchecked)
    let big = Mat::<f64>::new(0, 1 << 60, vec![]).unwrap();
    let none = Mat::<f64>::new(0, 0, vec![]).unwrap();
    let d = SvdInput { u: &none, s: &[], v: &none };
    assert_eq!(numpy_lstsq(&d, &big, None, &never), Err(LsError::TooLarge));
    assert_eq!(scipy_lstsq_gelsy(&none, &big, None, &never), Err(LsError::TooLarge));
    assert_eq!(scipy_lstsq_gelsy(&big, &none, None, &never), Err(LsError::TooLarge));
    assert_eq!(r_qr(&big, TOL, &never).unwrap_err(), LsError::TooLarge);
    let f = r_qr(&none, TOL, &never).unwrap();
    assert_eq!(f.resid(&big, &never).unwrap().cols(), 1 << 60);
    assert_eq!(f.solve(&big, &never), Err(LsError::TooLarge));
}

/// tools/gen_r_cases.R's cases, as R 4.3.3 printed them: among others effects, qr.qy, qr.Q and qr.R past the rank.
#[test]
fn r_past_the_rank() {
    let mut deficient = 0;
    for (t, line) in include_str!("r_cases.txt").lines().enumerate() {
        let v: Vec<f64> = line.split_whitespace().map(|x| x.parse().unwrap()).collect();
        let (n, p, r, tl) = (v[0] as usize, v[1] as usize, v[2] as usize, v[3]);
        let k = n.min(p);
        let mut at = 4;
        let mut take = |l: usize| {
            at += l;
            v[at - l..at].to_vec()
        };
        let (x, y, pivot) = (Mat::new(n, p, take(n * p)).unwrap(), col(&take(n)), take(p));
        let (effects, qy, q, rr, resid, fitted, coef) = (take(n), take(n), take(n * k), take(k * p), take(n), take(n), take(p));
        assert_eq!(at, v.len());
        let l = r_lm_fit(&x, &y, tl, true, &never).unwrap();
        assert_eq!(l.rank, r, "case {t}");
        assert!(l.qr.pivot().iter().zip(&pivot).all(|(a, b)| *a + 1 == *b as usize), "case {t}");
        let f = l.qr.factorization();
        for (what, ours, theirs) in [
            ("effects", l.effects.data(), &effects),
            ("qr.qty", f.apply(true, &y, &never).unwrap().data(), &effects),
            ("qr.qy", f.apply(false, &y, &never).unwrap().data(), &qy),
            ("qr.Q", f.q(k, &never).unwrap().data(), &q),
            ("residuals", l.residuals.data(), &resid),
            ("fitted", l.fitted.data(), &fitted),
        ] {
            assert!(near(ours, theirs, 1e-11), "case {t}, {what}: {ours:?}, R has {theirs:?}");
        }
        let a = f.r(k).unwrap();
        for j in 0..p {
            let c = pivot[j] as usize - 1;
            let nm = x.data()[c * n..(c + 1) * n].iter().fold(0.0f64, |s, x| s.hypot(*x));
            // (coefficients in the column's units)
            let (g, h) = (l.coefficients.coef.data()[c] * nm, coef[c] * nm);
            assert!((g - h).abs() <= 1e-10 || (g.is_nan() && h.is_nan()), "case {t}: {g} {h}");
            for i in 0..k {
                assert!((a.data()[i + j * k] - rr[i + j * k]).abs() <= 1e-13 * nm, "case {t}: R[{i}, {j}]");
            }
        }
        deficient += usize::from(r < k);
    }
    assert!(deficient >= 40);
}
#[test]
fn scipy_negative_cond_and_empty_shapes() {
    // SciPy looks at cond only when there is something to decompose (a NaN is refused here all the same: `odd_tolerances`)
    for (mm, n) in [(0, 3), (3, 0), (0, 0), (0, 1), (5, 0)] {
        for c in [-1.0, -1e-300, f64::NEG_INFINITY, f64::INFINITY] {
            let (u, v) = (Mat::<f64>::new(mm, 0, vec![]).unwrap(), Mat::<f64>::new(n, 0, vec![]).unwrap());
            let (a, b, d) = (Mat::<f64>::new(mm, n, vec![]).unwrap(), real(mm, 2, |i, j| (i + j) as f64), SvdInput { u: &u, s: &[], v: &v });
            let same = |x: &Lstsq<f64>, y: &Lstsq<f64>| x == y && x.x == Mat::new(n, 2, vec![0.0; 2 * n]).unwrap() && x.rank == 0;
            assert!(same(&scipy_lstsq_gelsy(&a, &b, Some(c), &never).unwrap(), &scipy_lstsq_gelsy(&a, &b, None, &never).unwrap()));
            for w in [SvdDriver::Gelsd, SvdDriver::Gelss] {
                assert!(same(&scipy_lstsq_svd(&d, &b, Some(c), w, &never).unwrap(), &scipy_lstsq_svd(&d, &b, None, w, &never).unwrap()));
            }
        }
    }
    let (a, b) = (real(2, 2, |i, j| (i * j + 1) as f64), real(2, 1, |_, _| 1.0));
    assert_eq!(scipy_lstsq_gelsy(&a, &b, Some(-1.0), &never), Err(LsError::Tolerance));
}
#[test]
fn r_tolerance_at_every_scale() {
    // the rule is about a column and its own norm: scaling a column changes nothing, down to the smallest numbers (R itself keeps the second column
    // when its norm is under 2.4e-317, and for some columns under 1.4e-316)
    for t in [1.0, 1e-300, 1e-310, 1e-316, 1e-318, 1e-320, 5e-324, 1e300, 5e307] {
        for c in [[1.0, 1.0, 1.0], [2.0, 1.0, 3.0], [0.0, 1.0, 3.0]] {
            let x = real(3, 2, |i, j| if j == 0 { c[i] } else { c[i] * t });
            let l = r_lm_fit(&x, &col(&[1.0, 2.0, 4.0]), TOL, true, &never).unwrap();
            assert_eq!((l.rank, &l.coefficients.aliased[..]), (1, &[false, true][..]), "{t:e}");
            // and independent ones are kept
            let y = real(3, 2, |i, j| if j == 0 { c[i] } else { [1.0, 0.0, 1.0][i] * t });
            assert_eq!(r_qr(&y, TOL, &never).unwrap().rank(), 2, "{t:e}");
        }
    }
    // tolerance 0 or less keeps a column of which nothing remains: R divides by it, here it is an error
    for t in [0.0, -1.0] {
        for x in [rows(2, 2, &[1.0, 0.0, 2.0, 0.0]), rows(3, 3, &[1.0, 0.0, 2.0, 2.0, 0.0, 1.0, 5.0, 0.0, 1.0])] {
            let y = real(x.rows(), 1, |i, _| i as f64);
            assert_eq!(r_qr(&x, t, &never).unwrap().rank(), x.cols());
            assert_eq!(r_lm_fit(&x, &y, t, true, &never).unwrap_err(), LsError::Singular);
        }
    }
}
#[test]
fn r_cancelled_at_each_question() {
    let mut g = Rng(3);
    // more columns than rows, 40 of rank 30 first; then few columns
    for (mm, n) in [(50, 110), (90, 40)] {
        let (l, r, b) = (random::<f64>(&mut g, mm, 30), random::<f64>(&mut g, 30, 40), random::<f64>(&mut g, mm, n));
        let a = real(mm, n, |i, j| if j < 40 { (0..30).map(|k| l.get(i, k).unwrap() * r.get(k, j).unwrap()).sum() } else { b.get(i, j).unwrap() });
        let asked = std::cell::Cell::new(0);
        let run = |k: usize| {
            asked.set(0);
            r_qr(&a, TOL, &|| {
                asked.set(asked.get() + 1);
                asked.get() > k
            })
            .map(|q| q.rank())
        };
        assert_eq!(run(usize::MAX - 1), Ok(if n > 40 { 50 } else { 30 }));
        let all = asked.get();
        // (once for each column looked at, at least)
        assert!(all >= if n > 40 { 60 } else { 40 }, "{all}");
        for k in 0..all {
            assert_eq!(run(k), Err(LsError::Cancelled), "{k} of {all}");
        }
    }
}
/// The columns are put in their final order in a pass that asks too, about every 2^22 entries, as the two passes over the whole matrix before it do (scaling, norms).
#[test]
fn r_final_order_is_cancelled() {
    // one row: the first column is kept and fills it, so all others are only put in their order
    let asked = std::cell::Cell::new(0);
    let run = |n: usize, k: usize| {
        asked.set(0);
        r_qr(&Mat::new(1, n, vec![1.0; n]).unwrap(), TOL, &|| {
            asked.set(asked.get() + 1);
            asked.get() > k
        })
        .map(|q| q.rank())
    };
    let n = 1 << 22;
    assert_eq!(run(n, usize::MAX - 1), Ok(1));
    let short = asked.get();
    // (two columns more: each of the five passes comes to entry 2^22, and asks once more)
    assert_eq!(run(n + 2, usize::MAX - 1), Ok(1));
    let all = asked.get();
    assert_eq!(all, short + 5);
    for k in 0..all {
        assert_eq!((run(n + 2, k), asked.get()), (Err(LsError::Cancelled), k + 1));
    }
}
#[test]
fn r_many_dependent_columns() {
    // work in proportion to the columns: this took a minute when every dependent column moved all that follow
    let time = std::time::Instant::now();
    for (mm, k) in [(2, 1), (3, 2), (6, 3)] {
        let n = 80_000;
        // the first k columns are independent, the rest multiples of them, and a last one is new if there is room
        let a = real(mm, n, |i, j| if j + 1 == n { f64::from(i + 1 == mm) } else if i == j % k { (1 + j / k % 7) as f64 } else { 0.0 });
        let f = r_qr(&a, TOL, &never).unwrap();
        assert_eq!(f.rank(), k + 1);
        let want: Vec<usize> = (0..k).chain([n - 1]).chain(k..n - 1).collect();
        assert_eq!(f.pivot(), want);
    }
    assert!(time.elapsed().as_secs() < 10, "{:?}", time.elapsed());
}
#[test]
fn cancel_inside_the_svd_path() {
    use std::cell::Cell;
    // the three products are asked about again and again, not once before them
    let n = 1200;
    let id = real(n, n, |i, j| if i == j { 1.0 } else { 0.0 });
    let b = real(n, n, |i, j| ((i * 7 + j * 11) % 13) as f64);
    let s: Vec<f64> = vec![1.0; n];
    let d = SvdInput { u: &id, s: &s, v: &id };
    let run = |k: usize| {
        let c = Cell::new(0);
        let stop = || {
            c.set(c.get() + 1);
            c.get() > k
        };
        (numpy_lstsq(&d, &b, None, &stop).map(|r| r.x == b), c.get())
    };
    let (r, total) = run(usize::MAX - 1);
    assert!(r == Ok(true) && total >= 24, "{total}");
    for k in if full() { vec![0, 1, 2, 5, total / 3, total / 2, 2 * total / 3, total - 1] } else { vec![0, total / 2] } {
        assert_eq!(run(k), (Err(LsError::Cancelled), k + 1));
    }
}

/// The next double up (1) or down (-1) from a positive x.
fn step(x: f64, by: i64) -> f64 {
    f64::from_bits((x.to_bits() as i64 + by) as u64)
}
#[test]
fn tolerances_the_caller_gives() {
    // diag(x, y) anywhere in the range: an absolute tolerance is compared with y itself, a relative one with y / x, never with scaled values
    for (x, y) in [(1e200, 1e-200), (1.7e308, 5e-324), (1e300, 1e-10), (1.0, 1e-320), (1e-200, 1e-300), (1e-290, 1e-320), (1e-310, 1e-320), (1e150, 1e-150), (1e303, 1e299), (1e-250, 1e-251), (3.0, 2.0), (2e307, 2e306)] {
        for swap in [false, true] {
            let (d, at) = (if swap { [y, x] } else { [x, y] }, usize::from(swap));
            let a = real(3, 2, |i, j| if i == j { d[i] } else { 0.0 });
            // b = A (2, 2), where that is in range
            let b = real(3, 1, |i, _| if i < 2 { d[i] / 2.0 } else { 0.0 });
            // (when the reflector exchanges the rows, b's small entry is lost in the large one's rounding: only the ranks and the large part are looked at)
            let half = |r: usize, sol: &[f64]| {
                assert!((sol[at] - 0.5).abs() < 1e-3 && if r == 2 { swap || (sol[1 - at] - 0.5).abs() <= 0.5 && (y < 1e-321 || (sol[1 - at] - 0.5).abs() < 1e-3) } else { sol[1 - at] == 0.0 }, "{x:e} {y:e} rank {r}: {sol:?}");
            };
            for tol in [0.0, y / 2.0, step(y, -1), y, step(y, 1), 2.0 * y, step(x, -1), x, f64::INFINITY] {
                let r = usize::from(x > tol) + usize::from(y > tol);
                // (exchanged rows cost R_22 an ulp)
                if swap && [step(y, -1), y, x, step(x, -1)].contains(&tol) {
                    continue;
                }
                for kind in [MatlabKind::Qr, MatlabKind::Cod] {
                    let m = matlab_decomposition(&a, kind, Some(tol), &never).unwrap();
                    assert_eq!(m.rank(), r, "{x:e} {y:e} tol {tol:e}");
                    assert_eq!(m.warning().map(|w| w.tol), (r < 2).then_some(tol));
                    if r > 0 {
                        half(r, m.solve(&b, &never).unwrap().data());
                    }
                }
                let (z, w) = matlab_lsqminnorm(&a, &b, Some(tol), &never).unwrap();
                assert_eq!(w.map_or(2, |w| w.rank), r);
                if r > 0 {
                    half(r, z.data());
                }
            }
            // relative: y / x may be under the range, and then every tolerance but 0 is over it
            let q = y / x;
            let (one, zero) = (1.0, 0.0);
            let u = real(3, 2, |i, j| if i == if swap { 1 - j } else { j } { one } else { zero });
            let v = real(2, 2, |i, j| if i == if swap { 1 - j } else { j } { one } else { zero });
            let s = [x, y];
            let svd = SvdInput { u: &u, s: &s, v: &v };
            for tol in [0.0, 5e-324, 1e-310, q * 0.999, q * 1.001, q / 2.0, q * 2.0, 1e-100, 2f64.powi(-52), 0.9] {
                // (q itself is rounded: not at the edge)
                if tol >= 1.0 || (tol > 0.0 && q > 0.0 && (tol / q - 1.0).abs() < if q < 1e-300 { 0.01 } else { 1e-6 }) {
                    continue;
                }
                let r = if tol == 0.0 || q > tol { 2 } else { 1 };
                assert_eq!(qr_pivoted(&a, &never).unwrap().rank(RankRule::Condition(tol)).unwrap().rank, r, "{x:e} {y:e} tau {tol:e}");
                assert_eq!(qr_pivoted(&a, &never).unwrap().rank(RankRule::Diagonal(tol)).unwrap().rank, r, "{x:e} {y:e} tau {tol:e}");
                let g = scipy_lstsq_gelsy(&a, &b, Some(tol), &never).unwrap();
                assert_eq!(g.rank, r, "{x:e} {y:e} cond {tol:e}");
                half(r, g.x.data());
                let g = scipy_lstsq_svd(&svd, &b, Some(tol), SvdDriver::Gelss, &never).unwrap();
                assert_eq!(g.rank, r, "{x:e} {y:e} cond {tol:e}");
                half(r, g.x.data());
                // (0 means 2^-53 to gelsd)
                let r = if (if tol == 0.0 { 2f64.powi(-53) } else { tol }) < q { 2 } else { 1 };
                for g in [scipy_lstsq_svd(&svd, &b, Some(tol), SvdDriver::Gelsd, &never).unwrap(), numpy_lstsq(&svd, &b, Some(tol), &never).unwrap()] {
                    assert_eq!(g.rank, r, "{x:e} {y:e} rcond {tol:e}");
                    half(r, g.x.data());
                }
            }
            // R's tolerance is within a column
            for tol in [0.0, 5e-324, 1e-7, 0.99] {
                assert_eq!(r_qr(&a, tol, &never).unwrap().rank(), 2);
            }
            // the pseudoinverse, where 1 / y is in range
            if y > 1e-307 {
                let p = cod(&a, RankRule::Condition(0.0), &never).unwrap().pinv(&never).unwrap();
                assert!((p.get(at, at).unwrap() * x - 1.0).abs() < 1e-1 && (p.get(1 - at, 1 - at).unwrap() * y - 1.0).abs() < 1e-14);
            }
        }
    }
}

#[test]
fn r_factorization_past_the_rank() {
    // everything reachable from `factorization()` is right for x at any r, also over the rank R found
    let x = rows(3, 2, &[1.0, 1.0, 2.0, 2.0, 3.0, 3.0 + 2f64.powi(-30)]);
    let q = r_qr(&x, 1e-7, &never).unwrap();
    assert_eq!(q.rank(), 1);
    let s = q.factorization().solve_basic(2, &col(&[1.0, 2.0, 4.0]), &never).unwrap();
    // (exact: (1 - 2^30, 2^30), residual 0; ||A|| ||x|| u is about 1e-6)
    assert!((s.x.data()[0] / (1.0 - 2f64.powi(30)) - 1.0).abs() < 1e-5 && s.residual_norms[0] < 1e-5, "{s:?}");
    let s = r_qr(&rows(3, 2, &[1.0, 0.0, 1.0, 1.0, 1.0, 2.0]), 0.9, &never).unwrap().factorization().solve_basic(2, &col(&[1.0, 2.0, 4.0]), &never).unwrap();
    assert!(near(s.x.data(), &[5.0 / 6.0, 1.5], 1e-14) && near(&s.residual_norms, &[1.0 / 6f64.sqrt()], 1e-14));
    let mut g = Rng(66);
    let mut past = 0;
    for t in 0..1500 {
        let (mm, n) = (2 + g.below(9), 2 + g.below(7));
        let c = random::<f64>(&mut g, mm, n);
        let w = 1 + g.below(n);
        let from: Vec<(usize, usize)> = (0..n).map(|_| (g.below(w), g.below(w))).collect();
        let d = 10f64.powi(-(g.below(7) as i32) - 5);
        // columns that are nearly sums of the first ones
        let a = mat(mm, n, |i, j| if j < w { c.get(i, j).unwrap() } else { c.get(i, from[j].0).unwrap() + c.get(i, from[j].1).unwrap() + d * g.f() });
        let b = random::<f64>(&mut g, mm, 2);
        let q = r_qr(&a, [1e-7, 0.5, 1e-3][g.below(3)], &never).unwrap();
        let f = q.factorization();
        for r in 0..=mm.min(n) {
            past += usize::from(r > q.rank());
            let s = f.solve_basic(r, &b, &never).unwrap();
            // the first r columns, and a basis of their range from the other factorization
            let p = &f.perm()[..r];
            let sub = real(mm, r, |i, j| a.get(i, p[j]).unwrap());
            let y = real(r, 2, |i, j| s.x.get(p[i], j).unwrap());
            let q1 = m(&qr_pivoted(&sub, &never).unwrap().q(r, &never).unwrap());
            let e = tol(mm, n);
            ck::solution_by_columns(&m(&sub), &m(&b), &m(&y), e).unwrap_or_else(|e| panic!("{t}, {r} of rank {}: {e}", q.rank()));
            ck::true_residuals(&m(&sub), &m(&b), &m(&y), &s.residual_norms, e).unwrap_or_else(|e| panic!("{t}, {r} of rank {}: {e}", q.rank()));
            assert_eq!(s.x.data().iter().filter(|x| **x != 0.0).count(), 2 * r);
            // what is dropped: R's other columns from row r on, against the columns' distances from that range (at R's own diagonal)
            if r < n {
                let rest = real(mm, n - r, |i, j| a.get(i, f.perm()[r + j]).unwrap());
                let big = f.r(mm).unwrap();
                let norms: Vec<f64> = (r..n).map(|j| (r..mm).fold(0.0f64, |s, i| s.hypot(big.get(i, j).unwrap()))).collect();
                // (the range of nearly dependent columns moves by e / the last pivot)
                let last = (0..r).fold(1.0f64, |s, i| s.min(big.get(i, i).unwrap().abs()));
                ck::residual_norms(&m(&rest), &q1, &norms, (e / last).min(1.0)).unwrap_or_else(|e| panic!("{t}, {r}: {e}"));
                let all = norms.iter().fold(0.0f64, |s, x| s.hypot(*x));
                assert!((f.dropped(r) - all).abs() <= 1e-14 * all);
            }
        }
    }
    assert!(past > 500, "{past}");
}

/// R's order can put a huge column after a tiny one. x = [p q; 0 q] has the solution ((y1 - y2) / p, y2 / q): an error where that is out of range, and right where
/// it is not, also when y2 / q is under the range (the first number is then lost without a trace if the second is taken as 0).
#[test]
fn r_huge_columns_after_tiny_ones() {
    let all = |x: &Mat<f64>, y: &Mat<f64>| {
        let q = r_qr(x, 1e-7, &never).unwrap();
        assert_eq!(q.rank(), 2);
        [
            r_lm_fit(x, y, 1e-7, true, &never).map(|f| f.coefficients.coef),
            q.coef(y, &never).map(|c| c.coef),
            q.solve(y, &never),
            q.factorization().solve_basic(2, y, &never).map(|s| s.x),
        ]
    };
    for (p, q, y) in [(1e-306, 1e265, 100.0), (1e-306, 1e240, 100.0), (1e-300, 1e265, 1e8), (1e-300, 1e285, 1e8), (1e-280, 1e300, 1e28)] {
        for r in all(&rows(2, 2, &[p, q, 0.0, q]), &col(&[y, -2.0 * y])) {
            assert_eq!(r, Err(LsError::Overflow), "{p:e} {q:e}");
        }
    }
    let mut lost = 0;
    for e in (-1000..=1000).step_by(100) {
        for f in (-1000..=1000).step_by(100) {
            for g in [-690, -300, 0, 300, 690] {
                let (p, q, y) = (2f64.powi(e), 2f64.powi(f), 2f64.powi(g));
                if (g - e).abs() > 1000 {
                    continue;
                }
                lost += (g - f < -1074) as usize;
                for r in all(&rows(2, 2, &[p, q, 0.0, q]), &col(&[y, -2.0 * y])) {
                    // (y2 / q may be over the range: an error; or under it: rounded there)
                    if g - f + 1 >= 1024 {
                        assert_eq!(r, Err(LsError::Overflow), "{e} {f} {g}");
                        continue;
                    }
                    let x = r.unwrap();
                    assert!((x.data()[0] / (3.0 * y / p) - 1.0).abs() < 1e-15, "{e} {f} {g}: {x:?}");
                    let x2 = two(-1.0, g - f + 1);
                    assert!((x.data()[1] - x2).abs() <= 1e-15 * x2.abs() + 5e-324, "{e} {f} {g}: {x:?}");
                }
            }
        }
    }
    assert!(lost > 20);
}
#[test]
fn odd_tolerances() {
    // NaN, negative, infinite, zero and large tolerances. NumPy, SciPy and R: what they print (NumPy 2.5.1, SciPy 1.18.1, R 4.3.3); a refusal is None. Where a NaN is
    // taken there it is refused here (SPEC.md, deviation 2).
    let (nan, inf) = (f64::NAN, f64::INFINITY);
    let one = real(2, 2, |i, j| if i == j { 1.0 } else { 0.0 });
    let b = col(&[1.0, 1.0]);
    let ranks = |d: [f64; 2], t: f64| -> [Option<usize>; 4] {
        let a = real(2, 2, |i, j| if i == j { d[i] } else { 0.0 });
        let s = SvdInput { u: &one, s: &d, v: &one };
        let ok = |r: Result<Lstsq<f64>, LsError>| match r {
            Ok(l) => {
                // x goes with the rank
                assert!((0..2).all(|i| l.x.data()[i] == if i < l.rank { 1.0 / d[i] } else { 0.0 }), "{d:?} {t}: {l:?}");
                Some(l.rank)
            }
            Err(e) => {
                assert_eq!(e, LsError::Tolerance);
                None
            }
        };
        [ok(numpy_lstsq(&s, &b, Some(t), &never)), ok(scipy_lstsq_svd(&s, &b, Some(t), SvdDriver::Gelsd, &never)), ok(scipy_lstsq_svd(&s, &b, Some(t), SvdDriver::Gelss, &never)), ok(scipy_lstsq_gelsy(&a, &b, Some(t), &never))]
    };
    let y = Some;
    for (d, t, want) in [
        ([2.0, 1.0], nan, [None; 4]),
        ([2.0, 1.0], -1.0, [y(2), None, None, None]),
        ([2.0, 1.0], -inf, [y(2), None, None, None]),
        ([2.0, 1.0], inf, [y(2), y(2), y(0), y(1)]),
        ([2.0, 1.0], 0.0, [y(2); 4]),
        ([2.0, 1.0], -0.0, [y(2); 4]),
        ([2.0, 1.0], 1.0, [y(2), y(2), y(0), y(1)]),
        ([2.0, 1.0], 2.0, [y(2), y(2), y(0), y(1)]),
        ([1.0, 1e-17], nan, [None; 4]),
        ([1.0, 1e-17], -1.0, [y(1), None, None, None]),
        ([1.0, 1e-17], inf, [y(1), y(1), y(0), y(1)]),
        ([1.0, 1e-17], 0.0, [y(1), y(1), y(2), y(2)]),
        ([1.0, 1e-17], -0.0, [y(1), y(1), y(2), y(2)]),
        ([1.0, 1e-17], 1.0, [y(1), y(1), y(0), y(1)]),
        ([1.0, 1e-17], 1e-20, [y(2); 4]),
        ([1.0, 0.0], inf, [y(1), y(1), y(0), y(1)]),
        // (gelsy divides by the zero there: deviation 1)
        ([1.0, 0.0], 0.0, [y(1); 4]),
        ([1.0, 0.0], 1e-20, [y(1); 4]),
    ] {
        assert_eq!(ranks(d, t), want, "{d:?}, {t}");
    }
    // a NaN is refused for an empty matrix too, and the message says what is wrong
    for (mm, n) in [(0, 0), (0, 2), (3, 0)] {
        let (a, b, k) = (real(mm, n, |_, _| 0.0), real(mm, 1, |_, _| 1.0), mm.min(n));
        let (u, v) = (real(mm, k, |_, _| 0.0), real(n, k, |_, _| 0.0));
        let s = SvdInput { u: &u, s: &[], v: &v };
        for e in [
            numpy_lstsq(&s, &b, Some(nan), &never).unwrap_err(),
            scipy_lstsq_svd(&s, &b, Some(nan), SvdDriver::Gelsd, &never).unwrap_err(),
            scipy_lstsq_svd(&s, &b, Some(nan), SvdDriver::Gelss, &never).unwrap_err(),
            scipy_lstsq_gelsy(&a, &b, Some(nan), &never).unwrap_err(),
            matlab_lsqminnorm(&a, &b, Some(nan), &never).unwrap_err(),
            r_qr(&a, nan, &never).unwrap_err(),
            cod(&a, RankRule::Absolute(nan), &never).unwrap_err(),
        ] {
            assert_eq!(e, LsError::Tolerance);
            assert!(e.to_string().contains("tolerance"), "{e}");
        }
    }
    // R
    for (x, all, at_one) in [(rows(2, 2, &[2.0, 0.0, 0.0, 1.0]), 2, 2), (rows(3, 2, &[1.0, 1.0, 2.0, 2.0, 3.0, 3.0]), 2, 1), (rows(2, 2, &[1.0, 0.0, 2.0, 0.0]), 2, 1), (rows(2, 2, &[0.0; 4]), 2, 0)] {
        for t in [nan, inf, -inf] {
            assert_eq!(r_qr(&x, t, &never).unwrap_err(), LsError::Tolerance);
            assert_eq!(r_lm_fit(&x, &real(x.rows(), 1, |_, _| 1.0), t, true, &never).unwrap_err(), LsError::Tolerance);
        }
        assert_eq!([-1.0, 0.0, -0.0, 1.0, 2.0].map(|t| r_qr(&x, t, &never).unwrap().rank()), [all, all, all, at_one, 0]);
    }
    // MATLAB (not run) and the core, by SPEC.md's rules
    for a in [rows(2, 2, &[2.0, 0.0, 0.0, 1.0]), real(4, 1, |_, _| 1.7e308)] {
        let (k, b) = (a.cols(), real(a.rows(), 1, |_, _| 1.0));
        let f = qr_pivoted(&a, &never).unwrap();
        for t in [nan, -1.0, -5e-324, -inf] {
            for kind in [MatlabKind::Qr, MatlabKind::Cod] {
                assert_eq!(matlab_decomposition(&a, kind, Some(t), &never).unwrap_err(), LsError::Tolerance);
            }
            assert_eq!(matlab_lsqminnorm(&a, &b, Some(t), &never).unwrap_err(), LsError::Tolerance);
            for r in [RankRule::Absolute(t), RankRule::Condition(t), RankRule::Diagonal(t)] {
                assert_eq!(f.rank(r).unwrap_err(), LsError::Tolerance);
                assert_eq!(cod(&a, r, &never).unwrap_err(), LsError::Tolerance);
                assert_eq!(lstsq_min_norm(&a, &b, r, &never).unwrap_err(), LsError::Tolerance);
            }
        }
        for t in [1.0, 2.0, inf] {
            for r in [RankRule::Condition(t), RankRule::Diagonal(t)] {
                assert_eq!(f.rank(r).unwrap_err(), LsError::Tolerance);
            }
        }
        // (|R_11| of the second is 3.4e308, over the largest double, but not over infinity)
        for (t, r) in [(0.0, k), (-0.0, k), (inf, 0)] {
            assert_eq!(f.rank(RankRule::Absolute(t)).unwrap().rank, r);
            for kind in [MatlabKind::Qr, MatlabKind::Cod] {
                assert_eq!(matlab_decomposition(&a, kind, Some(t), &never).unwrap().rank(), r);
            }
            let (x, w) = matlab_lsqminnorm(&a, &b, Some(t), &never).unwrap();
            assert_eq!((x.data().iter().all(|x| *x == 0.0), w.is_some()), (r == 0, r == 0));
        }
        for t in [0.0, -0.0] {
            assert_eq!(f.rank(RankRule::Condition(t)).unwrap().rank, k);
            assert_eq!(f.rank(RankRule::Diagonal(t)).unwrap().rank, k);
        }
    }
}
