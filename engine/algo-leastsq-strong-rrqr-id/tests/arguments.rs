//! Arguments out of their range, empty matrices, sizes, cancelling.
mod common;
use common::*;
use std::cell::Cell;
use strong_rrqr::*;

/// The error of each function that takes a `Pick`, which must be the same for all.
fn error_of(a: &Mat<f64>, p: Pick, o: Options) -> Option<RqError> {
    let e = [
        strong_rrqr(a, p, o, &never).err(),
        interp(a, p, o, &never).err(),
        interp_rows(a, p, o, &never).err(),
        interp_random(a, p, 5, o, &never).err(),
        skeleton(a, p, o, &never).err(),
        cur(a, p, o, &never).err(),
    ];
    assert!(e.iter().all(|x| *x == e[0]), "{p:?} {o:?} {e:?}");
    e[0]
}
#[test]
fn tolerances_ranks_and_f() {
    let a = Mat::from_row_major(3, 4, &[3.0, 0.0, 0.0, 1.0, 0.0, 2.0, 0.0, 1.0, 0.0, 0.0, 1.0, 1.0]).unwrap();
    let zero = mat(3, 4, |_, _| 0.0);
    let empty = Mat::new(0, 4, vec![]).unwrap();
    let (o, inf, nan) = (Options::default(), f64::INFINITY, f64::NAN);
    for a in [&a, &zero, &empty] {
        for x in [nan, -nan, -1.0, -1e-300, -inf] {
            assert_eq!(error_of(a, Pick::Tol(x), o), Some(RqError::Tolerance));
            assert_eq!(error_of(a, Pick::Diagonal(x), o), Some(RqError::Tolerance));
        }
        for x in [0.0, -0.0, 1e-300, 1.0, 2.0, 1e308, inf] {
            assert_eq!(error_of(a, Pick::Tol(x), o), None);
            assert_eq!(error_of(a, Pick::Diagonal(x), o), None);
        }
        for f in [nan, 0.999, 0.0, -2.0, -inf] {
            assert_eq!(error_of(a, Pick::Rank(0), Options::with_f(f)), Some(RqError::Factor));
        }
        for f in [1.0, 1e200, inf] {
            assert_eq!(error_of(a, Pick::Rank(0), Options::with_f(f)), None);
        }
        let k = a.rows().min(a.cols());
        assert_eq!(error_of(a, Pick::Rank(k), o), None);
        for k in [k + 1, usize::MAX] {
            assert_eq!(error_of(a, Pick::Rank(k), o), Some(RqError::Rank));
        }
    }
    // what they mean
    let k = |p| interp(&a, p, o, &never).unwrap().k;
    assert_eq!((k(Pick::Tol(0.0)), k(Pick::Tol(1.0)), k(Pick::Tol(inf)), k(Pick::Diagonal(1.0)), k(Pick::Diagonal(0.999)), k(Pick::Diagonal(0.0))), (3, 0, 0, 0, 1, 3));
    for x in [nan, inf, -inf] {
        for i in 0..12 {
            let mut d = a.data().to_vec();
            d[i] = x;
            assert_eq!(error_of(&Mat::new(3, 4, d).unwrap(), Pick::Rank(1), o), Some(RqError::NotFinite));
            let z: Mat<Z> = mat(3, 4, |r, c| C64::new(1.0, if r + 3 * c == i { x } else { 0.0 }));
            assert_eq!(interp(&z, Pick::Rank(1), o, &never).err(), Some(RqError::NotFinite));
        }
    }
    let e = RqError::Tolerance.to_string();
    assert!(e.contains("tolerance") && e.contains("NaN"));
}
#[test]
fn empty_matrices() {
    for (mm, n) in [(0, 0), (0, 5), (5, 0)] {
        let a: Mat<f64> = Mat::new(mm, n, vec![]).unwrap();
        for p in [Pick::Rank(0), Pick::Tol(0.1), Pick::Diagonal(0.0)] {
            let x = strong_rrqr(&a, p, Options::default(), &never).unwrap();
            assert!(x.k() == 0 && x.perm() == (0..n).collect::<Vec<_>>() && x.quality().strong && x.quality().g == 1.0);
            let q = x.q(mm, &never).unwrap();
            assert!((0..mm).all(|i| (0..mm).all(|j| q.get(i, j) == Some(if i == j { 1.0 } else { 0.0 }))));
            assert_eq!((x.r22().unwrap().rows(), x.r22().unwrap().cols(), x.r12().unwrap().cols()), (mm, n, n));
            let d = interp(&a, p, Options::default(), &never).unwrap();
            assert!((d.k, d.t.rows(), d.t.cols(), d.error.fro) == (0, 0, n, 0.0));
            let d = interp_rows(&a, p, Options::default(), &never).unwrap();
            assert!((d.k, d.s.rows(), d.s.cols()) == (0, mm, 0));
            let d = skeleton(&a, p, Options::default(), &never).unwrap();
            assert!((d.k, d.rows.len(), d.cols.len()) == (0, mm, n));
            assert!(cur(&a, p, Options::default(), &never).unwrap().u.data().is_empty());
        }
    }
    // no entries, but more rows than an index list can have: refused at once, not after 2^40 empty steps
    let a: Mat<f64> = Mat::new(1 << 40, 0, vec![]).unwrap();
    assert_eq!(interp_rows(&a, Pick::Rank(0), Options::default(), &never).err(), Some(RqError::TooLarge));
    assert_eq!(skeleton(&a, Pick::Rank(0), Options::default(), &never).err(), Some(RqError::TooLarge));
    assert_eq!(cur(&a, Pick::Rank(0), Options::default(), &never).err(), Some(RqError::TooLarge));
    // k = 0 of a matrix with entries
    let a: Mat<f64> = mat(3, 2, |i, j| (i + j) as f64);
    let d = interp(&a, Pick::Rank(0), Options::default(), &never).unwrap();
    assert!(d.k == 0 && d.error.rel == 1.0);
}
#[test]
fn shapes() {
    assert_eq!(Mat::new(2, 2, vec![0.0; 3]).err(), Some(RqError::Shape));
    assert_eq!(Mat::<f64>::new(usize::MAX, 2, vec![]).err(), Some(RqError::Shape));
    let a: Mat<f64> = mat(3, 2, |i, j| (i * j) as f64);
    let x = strong_rrqr(&a, Pick::Rank(1), Options::default(), &never).unwrap();
    assert_eq!(x.q(4, &never).err(), Some(RqError::Shape));
    assert_eq!(x.apply_q(true, &mat(2, 2, |_, _| 1.0), &never).err(), Some(RqError::Shape));
}
/// An array over 2^31 - 2 numbers is refused by every function that would need one, before any of it is there.
#[test]
fn too_large() {
    let e = Some(RqError::TooLarge);
    let o = Options::default();
    // no entries, but a list of 2^31 columns
    let wide: Mat<f64> = Mat::new(0, 1 << 31, vec![]).unwrap();
    assert_eq!(strong_rrqr(&wide, Pick::Rank(0), o, &never).err(), e);
    assert_eq!(interp(&wide, Pick::Rank(0), o, &never).err(), e);
    assert_eq!(interp_random(&wide, Pick::Rank(0), 1, o, &never).err(), e);
    assert_eq!(front::scipy_interp_decomp(&wide, 0.5, None, &never).err(), e);
    assert_eq!(front::scipy_estimate_rank(&wide, 0.5, &never).err(), e);
    // 46341^2 is over 2^31
    let n = 46341;
    let x = strong_rrqr(&mat(n, 1, |_, _| 1.0), Pick::Rank(1), o, &never).unwrap();
    assert_eq!(x.q(n, &never).err(), e);
    let idx: Vec<usize> = (0..n).collect();
    assert_eq!(front::scipy_reconstruct_interp_matrix(&idx, &Mat::<f64>::new(n, 0, vec![]).unwrap()).err(), e);
    let tall: Mat<f64> = Mat::new(1 << 40, 0, vec![]).unwrap();
    assert_eq!(front::scipy_reconstruct_matrix_from_id(&tall, &[0], &Mat::new(0, 1, vec![]).unwrap(), &never).err(), e);
    // the estimate of a norm has no vectors to make without entries
    assert_eq!(front::scipy_estimate_spectral_norm(&wide, 3, 1, &never), Ok(0.0));
    assert_eq!(front::scipy_estimate_spectral_norm(&mat(2, 2, |i, _| [1.0, f64::NAN][i]), 3, 1, &never), Err(RqError::NotFinite));
}
/// Every question answered with "stop" ends the call, whichever it is; without an answer they are many.
#[test]
fn cancelled_at_each_question() {
    let mut r = Rng(71);
    let a = kahan_kept(40, 0.4);
    let b: Mat<Z> = random(&mut r, 30, 35);
    type Run<'a> = Box<dyn Fn(&dyn Fn() -> bool) -> Option<RqError> + 'a>;
    let o = Options::with_f(1.0);
    let x = strong_rrqr(&a, Pick::Rank(39), o, &never).unwrap();
    let (idx, tall): (Vec<usize>, Mat<Z>) = ((0..100_035).collect(), mat(35, 100_000, |_, j| C64::new(j as f64, 1.0)));
    let runs: Vec<Run> = vec![
        Box::new(|c| strong_rrqr(&a, Pick::Rank(39), o, c).err()),
        Box::new(|c| interp(&a, Pick::Tol(1e-3), o, c).err()),
        Box::new(|c| interp_rows(&b, Pick::Rank(9), o, c).err()),
        Box::new(|c| interp_random(&b, Pick::Rank(9), 1, o, c).err()),
        Box::new(|c| skeleton(&b, Pick::Rank(9), o, c).err()),
        Box::new(|c| cur(&b, Pick::Rank(9), o, c).err()),
        Box::new(|c| front::scipy_estimate_rank(&a, 0.1, c).err()),
        Box::new(|c| front::scipy_interp_decomp(&a, 0.1, None, c).err()),
        Box::new(|c| x.apply_q(true, &a, c).err()),
        Box::new(|c| front::scipy_reconstruct_matrix_from_id(&b, &idx, &tall, c).err()),
        Box::new(|c| front::scipy_estimate_spectral_norm(&a, 20, 1, c).err()),
    ];
    for (i, f) in runs.iter().enumerate() {
        let n = Cell::new(0usize);
        assert_eq!(f(&|| { n.set(n.get() + 1); false }), None);
        let all = n.get();
        assert!(all > if i == 8 || i == 9 { 2 } else { 15 }, "{i}: {all}");
        for stop in 1..=all {
            n.set(0);
            assert_eq!(f(&|| { n.set(n.get() + 1); n.get() >= stop }), Some(RqError::Cancelled), "{i}: question {stop} of {all}");
            assert_eq!(n.get(), stop, "{i}: asked again");
        }
    }
}
/// While interchanges go on, `cancel` is asked at least once for each.
#[test]
fn cancel_is_asked_at_every_interchange() {
    let a = kahan_kept(60, 0.4);
    let asked = |max| {
        let n = Cell::new(0usize);
        let x = strong_rrqr(&a, Pick::Rank(30), Options { f: 1.0, max_swaps: Some(max) }, &|| { n.set(n.get() + 1); false }).unwrap();
        (x.quality().swaps, n.get())
    };
    let (none, all) = (asked(0), asked(usize::MAX));
    assert!(none.0 == 0 && all.1 - none.1 >= all.0, "{none:?} {all:?}");
}
/// One long row: each vector of length n is as large as the matrix, so there is a question between them (round 1 asked 16 times), and more while a long row is transposed.
#[test]
fn one_long_row_is_asked_about() {
    let asked = |n: usize| {
        let (x, y) = (Cell::new(0usize), Cell::new(0usize));
        let a = Mat::new(1, n, (0..n).map(|i| 1.0 + i as f64).collect()).unwrap();
        interp(&a, Pick::Rank(1), Options::default(), &|| { x.set(x.get() + 1); false }).unwrap();
        cur(&a, Pick::Rank(1), Options::default(), &|| { y.set(y.get() + 1); false }).unwrap();
        (x.get(), y.get())
    };
    let (short, long) = (asked(64), if full(true, false) { asked(1 << 22) } else { (usize::MAX, usize::MAX) });
    assert!(short.0 >= 20 && long.0 > short.0 && long.1 >= short.1 + 20, "{short:?} {long:?}");
    // a zero matrix of two pieces of 2^22: 32 questions more than for 1 x 1: one more in the first look, two in the norm, the others while arrays are zeroed and in passes
    let x = Cell::new(0usize);
    let a = Mat::new(1, 1 << 23, vec![0.0; 1 << 23]).unwrap();
    assert_eq!(strong_rrqr(&a, Pick::Rank(1), Options::default(), &|| { x.set(x.get() + 1); false }).unwrap().k(), 0);
    let y = Cell::new(0usize);
    strong_rrqr(&Mat::new(1, 1, vec![0.0]).unwrap(), Pick::Rank(1), Options::default(), &|| { y.set(y.get() + 1); false }).unwrap();
    assert_eq!(x.get() - y.get(), 32);
}
/// Q of one long column: asked while the arrays are zeroed, while the reflectors are copied and while V^H V is formed, not once for all of it.
#[test]
fn q_of_one_long_column_is_asked_about() {
    let m = 1 << 23;
    let x = strong_rrqr(&Mat::new(m, 1, vec![1.0; m]).unwrap(), Pick::Rank(1), Options::default(), &never).unwrap();
    let n = Cell::new(0usize);
    let q = x.q(1, &|| { n.set(n.get() + 1); false }).unwrap();
    println!("{} questions", n.get());
    assert!(n.get() >= 14 && (q.data()[m - 1].abs() * (m as f64).sqrt() - 1.0).abs() < 1e-13);
    // cancelled at any of them
    for stop in 1..=n.get() {
        let c = Cell::new(0usize);
        assert_eq!(x.q(1, &|| { c.set(c.get() + 1); c.get() >= stop }).err(), Some(RqError::Cancelled));
    }
}
