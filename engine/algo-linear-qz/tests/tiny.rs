//! Blocks of B (or A) that are tiny beside the rest, the bottom of the range, and pairs far apart in size.
mod common;
use common::*;
use qz::*;

/// the distance of (alpha, beta) and (p, q) on the sphere, each first divided by its size
fn chordal(a: C64, b: f64, p: C64, q: f64) -> f64 {
    let unit = |a: C64, b: f64| {
        let m = a.re.abs().max(a.im.abs()).max(b);
        // (in two steps: 1/m overflows for a subnormal m)
        let (a, b) = (C64::new(a.re / m, a.im / m), b / m);
        let d = a.abs().hypot(b);
        (C64::new(a.re / d, a.im / d), b / d)
    };
    let ((a, b), (p, q)) = (unit(a, b), unit(p, q));
    C64::new(a.re * q - p.re * b, a.im * q - p.im * b).abs()
}
/// the largest distance in the best matching found greedily
fn apart(x: &[(C64, f64)], y: &[(C64, f64)]) -> f64 {
    assert_eq!(x.len(), y.len());
    let mut free = vec![true; y.len()];
    let mut worst = 0.0f64;
    for &(a, b) in x {
        let (j, d) = (0..y.len()).filter(|&j| free[j]).map(|j| (j, chordal(a, b, y[j].0, y[j].1))).min_by(|u, v| u.1.total_cmp(&v.1)).unwrap();
        free[j] = false;
        worst = worst.max(d);
    }
    worst
}
fn cplx(a: &[f64]) -> Vec<C64> {
    a.iter().map(|&x| C64::new(x, 0.0)).collect()
}
fn pairs(al: &[C64], be: &[f64]) -> Vec<(C64, f64)> {
    al.iter().copied().zip(be.iter().copied()).collect()
}
fn no_nan(e: &Eigvals) -> bool {
    e.alpha.iter().zip(&e.beta).zip(&e.w).all(|((a, b), w)| {
        let none = *a == C64::ZERO && *b == 0.0;
        a.is_finite() && b.is_finite() && (none || !(w.re.is_nan() || w.im.is_nan()))
    })
}

/// A k x k block with B's part times `u`, beside a 1 x 1 block that keeps B's norm near 1. Its eigenvalues are those
/// of the block alone, divided by u.
fn beside(k: usize, a: &[f64], b: &[f64], u: f64) -> (Vec<f64>, Vec<f64>) {
    let n = k + 1;
    let (mut x, mut y) = (vec![0.0; n * n], vec![0.0; n * n]);
    for j in 0..k {
        for i in 0..k {
            (x[i + j * n], y[i + j * n]) = (a[i + j * k], b[i + j * k] * u);
        }
    }
    (x[n * n - 1], y[n * n - 1]) = (1.0, 1.0);
    (x, y)
}

/// The three inputs of the review (by columns), on which `eigvals` once returned NaN as a success.
#[test]
fn nan_is_never_a_result() {
    let cases = [
        ([3.0, 1.0, 0.0, -7.0, -9.0, 0.0, 0.0, 0.0, 1.0], [-2e-300, 4e-300, 0.0, 3e-300, -6e-300, 0.0, 0.0, 0.0, 1.0]),
        ([1.0, 0.0, 0.0, -8.0, -4.0, 0.0, 0.0, 0.0, 1.0], [-2e-305, -4e-305, 0.0, 3e-305, 6e-305, 0.0, 0.0, 0.0, 1.0]),
        ([2e-200, 4e-200, 0.0, 5e-200, -4e-200, 0.0, 0.0, 0.0, 1e-200], [-2e-160, 3e-160, 0.0, -4e-160, 5e-160, 0.0, 0.0, 0.0, 1e150]),
    ];
    for (a, b) in cases {
        let e = eigvals(&a, &b, 3, &never).unwrap();
        assert!(no_nan(&e), "{e:?}");
        let s = qz::qz(&a, &b, 3, &never).unwrap();
        check_real(&a, &b, &s).unwrap();
        assert!(apart(&pairs(&e.alpha, &e.beta), &pairs(&s.alpha, &s.beta)) < 1e-13);
        let e = eig(&a, &b, 3, EigOpts::default(), &never).unwrap();
        check_eig(&qz_check::Mat::real(3, &a), &qz_check::Mat::real(3, &b), &e, EigOpts::default()).unwrap();
        assert!(no_nan(&zeigvals(&cplx(&a), &cplx(&b), 3, &never).unwrap()));
    }
    // the first one by hand: det(A - w B) = -20 - (0) w^2 - ..., B's block has rank 1: one infinite eigenvalue, and
    // (3 + 2v)(-9 + 6v) - (-7 - 3v)(1 - 4v) = -20 - 25 v, v = 1e-300 w: w = -0.8e300
    let e = eigvals(&cases[0].0, &cases[0].1, 3, &never).unwrap();
    assert!(e.w.iter().any(|w| (w.re / -0.8e300 - 1.0).abs() < 1e-13), "{:?}", e.w);
}

/// Small integer blocks at 1e-290 to 1e-312, compared with the same block at the ordinary scale.
#[test]
fn small_blocks_of_b() {
    let mut r = Rng(3);
    let mut singular = 0;
    for t in 0..60_000 {
        let (a, b): (Vec<f64>, Vec<f64>) = ((0..4).map(|_| r.int(9)).collect(), (0..4).map(|_| r.int(9)).collect());
        let u = [1e-290, 1e-295, 1e-298, 1e-300, 1e-303, 1e-305, 1e-310, 1e-312][t % 8];
        let (x, y) = beside(2, &a, &b, u);
        let e = eigvals(&x, &y, 3, &never).unwrap();
        assert!(no_nan(&e), "u {u:e}, {a:?} {b:?}: {e:?}");
        let f = eigvals(&a, &b, 2, &never).unwrap();
        if f.regularity.singular {
            singular += 1;
            continue;
        }
        // back to the block's own scale, the 1 x 1 block's eigenvalue 1 left out
        let mut p = pairs(&e.alpha, &e.beta);
        let i = p.iter().position(|(a, b)| *b > 0.0 && (a.re / b - 1.0).abs() < 1e-14 && a.im == 0.0).unwrap();
        p.remove(i);
        let p: Vec<_> = p.iter().map(|(a, b)| { let m = a.abs().max(b / u); (C64::new(a.re / m, a.im / m), b / u / m) }).collect();
        let d = apart(&p, &pairs(&f.alpha, &f.beta));
        // (double eigenvalues lose half of the digits; u b has 1e-324/u relative rounding errors)
        let lost = (5e-324 / u).max(1e-16);
        assert!(d < 100.0 * lost.sqrt(), "u {u:e}, {a:?} {b:?}: off by {d:e}, {e:?} {f:?}");
    }
    assert!(singular < 3000);
}

/// The same with blocks of order 3 to 8, through all routines.
#[test]
fn blocks_of_b_that_need_sweeps() {
    for t in 0..1500u64 {
        let mut r = Rng(1000 + t);
        let k = 3 + r.below(6);
        let (a, b) = family([0, 2, 3, 4, 6, 9][t as usize % 6], k, &mut r);
        let u = [1e-290, 1e-300, 1e-305, 1e-308][t as usize / 6 % 4];
        let (x, y) = beside(k, &a, &b, u);
        let (n, ctx) = (k + 1, format!("{t}, k {k}, u {u:e}"));
        let e = eigvals(&x, &y, n, &never).unwrap_or_else(|e| panic!("{ctx}: {e:?}"));
        assert!(no_nan(&e), "{ctx}: {e:?}");
        let s = qz::qz(&x, &y, n, &never).unwrap_or_else(|e| panic!("{ctx}: {e:?}"));
        check_real(&x, &y, &s).unwrap_or_else(|e| panic!("{ctx}: {e}"));
        let f = eig(&x, &y, n, EigOpts::default(), &never).unwrap_or_else(|e| panic!("{ctx}: {e:?}"));
        check_eig(&qz_check::Mat::real(n, &x), &qz_check::Mat::real(n, &y), &f, EigOpts::default()).unwrap_or_else(|e| panic!("{ctx}: {e}"));
        let (zx, zy) = (complexify(n, &x, &mut r), complexify(n, &y, &mut r));
        let e = zeigvals(&zx, &zy, n, &never).unwrap_or_else(|e| panic!("complex {ctx}: {e:?}"));
        assert!(no_nan(&e), "complex {ctx}: {e:?}");
        let s = zqz(&zx, &zy, n, &never).unwrap_or_else(|e| panic!("complex {ctx}: {e:?}"));
        check_complex(&zx, &zy, &s).unwrap_or_else(|e| panic!("complex {ctx}: {e}"));
    }
}

/// T's zeros are +0 and S is >= 0 there, so that diag(S)./diag(T) is +infinity.
#[test]
fn infinite_means_plus_infinity() {
    let s = qz::qz(&[-2.0], &[0.0], 1, &never).unwrap();
    assert!(s.s[0] / s.t[0] == f64::INFINITY && s.s[0] / s.beta[0] == f64::INFINITY, "{s:?}");
    let s = qz::qz(&[1.0, 3.0, 2.0, 4.0], &[0.0; 4], 2, &never).unwrap();
    assert!((0..2).all(|i| s.s[3 * i] / s.t[3 * i] == f64::INFINITY), "{s:?}");
    let mut infinite = 0;
    for t in 0..6000u64 {
        let mut r = Rng(t);
        let n = 1 + r.below(6);
        let (mut a, mut b) = (vec![0.0; n * n], vec![0.0; n * n]);
        a.iter_mut().chain(&mut b).for_each(|x| *x = r.int(2));
        for x in b.iter_mut() {
            if r.below(3) > 0 { *x = 0.0 }
        }
        let good = |q: f64, s: f64, t: f64| if t == 0.0 && s != 0.0 { q == f64::INFINITY } else { true };
        let o = ordqz(&a, &b, n, &|_, y| y == 0.0, &never).unwrap();
        for s in [qz::qz(&a, &b, n, &never).unwrap(), o.schur] {
            for i in 0..n {
                let (x, y) = (s.s[i * (n + 1)], s.t[i * (n + 1)]);
                assert!(good(x / y, x, y) && good(x / s.beta[i], x, y), "{a:?} {b:?}: {x} / {y}");
                infinite += usize::from(y == 0.0 && x != 0.0);
            }
        }
        let z = zqz(&complexify(n, &a, &mut r), &complexify(n, &b, &mut r), n, &never).unwrap();
        for i in 0..n {
            let (x, y) = (z.s[i * (n + 1)], z.t[i * (n + 1)]);
            assert!(x.im == 0.0 || y.re > 0.0);
            assert!(good(x.re / y.re, x.re, y.re), "{x:?} / {y:?}");
        }
    }
    assert!(infinite > 5000, "{infinite}");
}

/// Forms at the bottom of the range: SPEC.md, section 2, holds for the rounded entries.
#[test]
fn forms_at_the_bottom_of_the_range() {
    let a = [-6.998841922119876e-287, 3.896935878259493e-286, 4.961863982800615e-286, 5.6827817904284155e-286];
    let b = [1.83766264825944e-310, 6.32303624909316e-310, 3.7784411943534e-311, 1.3000874050301e-310];
    check_real(&a, &b, &qz::qz(&a, &b, 2, &never).unwrap()).unwrap();
    let mut r = Rng(77);
    let (mut good, mut withheld) = (0, 0);
    for t in 0..12_000 {
        let n = 1 + r.below(6);
        let (mut a, mut b) = family(t % FAMILIES, n, &mut r);
        let mut p = || format!("1e-{}", 285 + r.below(30)).parse::<f64>().unwrap();
        let (ea, eb) = (p(), p());
        if t / FAMILIES % 3 != 1 { a.iter_mut().for_each(|x| *x *= ea) }
        if t / FAMILIES % 3 != 0 { b.iter_mut().for_each(|x| *x *= eb) }
        // where a whole matrix is below 1e-310 its entries, and those of S or T, have too few digits for the bound
        let top = |m: &[f64]| m.iter().fold(0.0f64, |x, y| x.max(y.abs()));
        let lost = [top(&a), top(&b)].iter().any(|x| *x < 2e-310 && *x > 0.0);
        // (subnormal entries of T have few digits: here the bound of the pack itself)
        let most = 100.0 * n.max(10) as f64 * f64::EPSILON;
        match qz::qz(&a, &b, n, &never) {
            Ok(s) => { good += 1; check_real_to(&a, &b, &s, most).unwrap_or_else(|e| panic!("{t}, {a:?} {b:?}: {e}")) }
            Err(e) => { withheld += 1; assert!(e == QzError::Inaccurate && lost, "{t}: {e:?}") }
        }
        let (a, b) = (complexify(n, &a, &mut r), complexify(n, &b, &mut r));
        match zqz(&a, &b, n, &never) {
            Ok(s) => { good += 1; check_complex_to(&a, &b, &s, most).unwrap_or_else(|e| panic!("{t}, {a:?} {b:?}: {e}")) }
            Err(e) => { withheld += 1; assert!(e == QzError::Inaccurate && lost, "{t}: {e:?}") }
        }
    }
    println!("{good} forms, {withheld} withheld");
    assert!(withheld > 0 && withheld * 5 < good);
}

/// beta = 0 says "infinite": it must not come from the scaling of a pair.
#[test]
fn pairs_far_apart_in_size() {
    let (a, b) = ([8.38441936953e307], [-1e-323]);
    let (e, s) = (eigvals(&a, &b, 1, &never).unwrap(), qz::qz(&a, &b, 1, &never).unwrap());
    assert!((e.alpha[0].re, e.beta[0]) == (-a[0], 1e-323) && (s.alpha[0].re, s.beta[0]) == (-a[0], 1e-323), "{e:?} {s:?}");
    assert_eq!(e.w[0].re, f64::NEG_INFINITY);
    let mut r = Rng(5);
    for _ in 0..40_000 {
        let mut p = |lo: i32, hi: i32| (1.0 + r.unit()) * 2f64.powi((lo + r.below((hi - lo) as usize) as i32) / 2) * 2f64.powi((lo + r.below((hi - lo) as usize) as i32) / 2);
        let (x, y) = if p(0, 2) < 1.5 { (p(900, 1022), p(-1070, -900)) } else { (p(-1070, -900), p(900, 1022)) };
        if x == 0.0 || y == 0.0 {
            continue;
        }
        for b in [y, -y] {
            let e = eigvals(&[x], &[b], 1, &never).unwrap();
            assert!(e.alpha[0].re != 0.0 && e.beta[0] > 0.0 && (e.alpha[0].re > 0.0) == (b > 0.0), "{x:e} {b:e}: {e:?}");
            qz_check::quotients(&cz(&e.alpha), &e.beta, &cz(&e.w)).unwrap_or_else(|m| panic!("{x:e} {b:e}: {m}"));
        }
    }
    // three eigenvalues beyond the range on both sides, in one pencil
    let n = 3;
    let d = |x: [f64; 3]| vec![x[0], 0.0, 0.0, 0.0, x[1], 0.0, 0.0, 0.0, x[2]];
    let e = eigvals(&d([1.7e308, 1.0, 1e-10]), &d([1e-10, 1.0, 1.7e308]), n, &never).unwrap();
    assert!(e.w[0].re == f64::INFINITY && e.w[1].re == 1.0 && e.w[2].re == 1e-10 / 1.7e308 && e.beta.iter().all(|x| *x > 0.0), "{e:?}");
}

/// `distance` proves what types.rs says also where `singular` is true.
#[test]
fn distance_of_singular_pencils() {
    // exactly singular (a zero row), a pivot of 4e-15
    let g = eigvals(&[2e-15, 0.0, 1.0, 0.0], &[4e-15, 0.0, 1.0, 0.0], 2, &never).unwrap().regularity;
    assert!(g.singular && g.distance == 0.0, "{g:?}");
    for t in 0..3000u64 {
        let mut r = Rng(t);
        let n = 2 + r.below(6);
        // a common null vector on one side: integers, so exactly singular
        let (mut a, mut b): (Vec<f64>, Vec<f64>) = ((0..n * n).map(|_| r.int(4)).collect(), (0..n * n).map(|_| r.int(4)).collect());
        for m in [&mut a, &mut b] {
            for i in 0..n {
                m[i] = (1..n).map(|j| m[i + j * n] * (j % 3) as f64).sum();
            }
        }
        let g = eigvals(&a, &b, n, &never).unwrap().regularity;
        // (a computed bound: rounding errors of a few ulp, never the tolerance itself)
        assert!(g.singular && g.distance <= 0.2 * g.tol, "{t}: {g:?}");
    }
}

/// Pairs of imaginary eigenvalues far below the largest entry: the first pivot of the scaled 2 x 2 system for the vectors has to be replaced.
/// In the first pencil (1e-200 beside 2e200) the system underflows to 0; in the second (1e-308 beside 3) it stays, as
/// subnormal numbers far below the threshold.
#[test]
fn vectors_of_a_block_that_underflows() {
    let two = EigOpts { left: true, right: true, normalize: Normalize::Two };
    // (by columns; B^-1 A has the eigenvalues +-i and 2)
    let e = eig(&[0.0, -1e-200, 0.0, 1e-200, 0.0, 0.0, 0.0, 0.0, 2e200], &[1e-200, 0.0, 0.0, 0.0, 1e-200, 0.0, 0.0, 0.0, 1e200], 3, two, &never).unwrap();
    let near = |z: C64, re: f64, im: f64| (z.re - re).abs() + (z.im - im).abs() < 1e-14;
    assert!(near(e.w[0], 0.0, 1.0) && near(e.w[1], 0.0, -1.0) && near(e.w[2], 2.0, 0.0), "{e:?}");
    let t = 1e-308;
    // by rows, turned below
    let a = [0.0, -t, 1.0, 0.0, 3.0, t, 0.0, 3.0, 1.0, 1.0, 0.0, 0.0, 0.0, -t, 1.0, 0.0, 0.0, t, 0.0, 3.0, 0.0, 0.0, 0.0, 0.0, 1.0];
    let b = [t, 0.0, 3.0, 0.0, 0.0, 0.0, t, 0.0, -1.0, 0.0, 0.0, 0.0, t, 0.0, 1.0, 0.0, 0.0, 0.0, t, 0.0, 0.0, 0.0, 0.0, 0.0, 0.5];
    let turn = |m: &[f64; 25]| (0..25).map(|k| m[(k % 5) * 5 + k / 5]).collect::<Vec<_>>();
    assert!(eig(&turn(&a), &turn(&b), 5, two, &never).is_ok());
}

/// The iteration has to change its test beside the window's norm after 20 steps: without that this pencil doesn't converge.
#[test]
fn a_window_that_converges_slowly() {
    let two = EigOpts { left: true, right: true, normalize: Normalize::Two };
    let c = |v: [f64; 9]| v.map(|x| C64::new(x, 0.0));
    let e = zeig(&c([0.0, 1e-200, 0.0, 1e72, 0.0, 0.0, 0.0, 0.0, -1e-263]), &c([-2.0, 0.0, 0.0, -1.0, 0.0, -1.0, -1.0, 0.0, 0.0]), 3, two, &never);
    assert!(e.is_ok(), "{e:?}");
}
