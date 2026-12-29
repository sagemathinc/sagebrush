//! Very large and very small entries, and both at once.
mod common;
use common::*;
use cod_lstsq::*;
use lstsq_check as ck;

#[test]
fn scaling_by_powers_of_two_changes_nothing() {
    let mut g = Rng(1);
    for (mm, n, r) in [(12, 7, 7), (12, 7, 4), (40, 50, 33)] {
        let a = int_rank::<f64>(&mut g, mm, n, r);
        let b = random::<f64>(&mut g, mm, 2);
        let rule = RankRule::default_for(mm, n);
        let (x, k) = lstsq_min_norm(&a, &b, rule, &never).unwrap();
        for e in [-1000, -701, -600, 600, 899, 950, 1000] {
            let (y, l) = lstsq_min_norm(&map(&a, |x| two(x, e)), &b, rule, &never).unwrap();
            assert_eq!(k.rank, l.rank, "2^{e}");
            // (bit for bit: only exponents differ)
            for (x, y) in x.x.data().iter().zip(y.x.data()) {
                assert_eq!(two(*x, -e), *y, "2^{e}");
            }
            assert_eq!(x.residual_norms, y.residual_norms);
        }
    }
}
#[test]
fn whole_problem_at_extreme_scales() {
    let mut g = Rng(2);
    for f in [1e-307, 1e-300, 1e-160, 1e160, 1e300, 1e303] {
        for (mm, n, r) in [(9, 5, 5), (9, 5, 3), (5, 9, 5), (45, 40, 37)] {
            let a = map(&int_rank::<Z>(&mut g, mm, n, r), |x| x.scale(f));
            let (t, rule) = (tol(mm, n), RankRule::default_for(mm, n));
            let c = cod(&a, rule, &never).unwrap();
            assert_eq!(c.rank().rank, r, "{f:e}");
            let q = m(&c.qr().q(mm, &never).unwrap());
            let r = m(&c.qr().r(mm).unwrap());
            ck::qr(&m(&a), &q, &r, c.qr().perm(), t).unwrap();
            ck::pivots(&r, 1e-6, 0.0).unwrap();
            // b as large as A, so that x is of ordinary size
            let b = map(&random::<Z>(&mut g, mm, 2), |x| x.scale(f));
            let x = c.solve(&b, &never).unwrap().x;
            ck::min_norm(&m(&a), &m(&b), &m(&x), &m(&c.range(&never).unwrap()), &m(&c.null_space(&never).unwrap()), t).unwrap();
        }
    }
}
#[test]
fn columns_and_rows_of_mixed_scales() {
    let mut g = Rng(3);
    for t in 0..if full() { 40 } else { 8 } {
        let (mm, n) = (20 + g.below(30), 5 + g.below(40));
        let b = random::<f64>(&mut g, mm, n);
        // columns from 1e-150 to 1e150
        let s: Vec<f64> = (0..n).map(|_| 10f64.powf(150.0 * g.f())).collect();
        let a = scale_cols(&b, |j| s[j]);
        for a in [a.clone(), mat(mm, n, |i, j| b.get(i, j).unwrap() * s[(i + t) % n])] {
            let c = everything(&a, RankRule::default_for(mm, n), 1);
            // every direction kept, however small (tolerance 0): the factorization is right for each column by its own size
            let all = everything_qr(&a);
            assert!(c.rank().rank <= all);
        }
    }
}
fn everything_qr(a: &Mat<f64>) -> usize {
    let f = qr_pivoted(a, &never).unwrap();
    let k = a.rows().min(a.cols());
    ck::qr(&m(a), &m(&f.q(k, &never).unwrap()), &m(&f.r(k).unwrap()), f.perm(), tol(a.rows(), a.cols())).unwrap();
    f.rank(RankRule::Condition(0.0)).unwrap().rank
}
#[test]
fn diagonal_over_the_whole_range() {
    // with tolerance 0 even diag(1e300, 1, 1e-300) is solved: x = b / d
    let d = [1e300, 1.0, 1e-300];
    let a = real(3, 3, |i, j| if i == j { d[i] } else { 0.0 });
    let b = real(3, 1, |i, _| [2e300, 3.0, 4e-300][i]);
    for rule in [RankRule::Condition(0.0), RankRule::Diagonal(0.0), RankRule::Fixed(3)] {
        let (x, r) = lstsq_min_norm(&a, &b, rule, &never).unwrap();
        assert_eq!(r.rank, 3);
        for (x, y) in x.x.data().iter().zip([2.0, 3.0, 4.0]) {
            assert!((x / y - 1.0).abs() < 1e-14, "{x}");
        }
    }
    // a diagonal entry that underflows in A's own units still counts for the tolerance 0: R_22 is under 2^-1074
    let a = Mat::from_row_major(2, 2, &[1e-320, 1e-320, 1e-323, 0.0]).unwrap();
    assert_eq!(qr_pivoted(&a, &never).unwrap().rank(RankRule::Absolute(0.0)).unwrap().rank, 2);
    // an answer out of range is an error, not an infinity that looks like one
    let (a, b) = (real(1, 1, |_, _| 1e-200), real(1, 1, |_, _| 1e200));
    assert_eq!(lstsq_min_norm(&a, &b, RankRule::Condition(0.0), &never).unwrap_err(), LsError::Overflow);
    // and one that only passes through large numbers isn't
    let a = real(2, 2, |i, j| if i == j { [1.0, 1e-320][i] } else { 0.0 });
    let b = real(2, 1, |i, _| [1.0, 1e-20][i]);
    let (x, _) = lstsq_min_norm(&a, &b, RankRule::Condition(0.0), &never).unwrap();
    assert!((x.x.data()[1] / 1e300 - 1.0).abs() < 1e-3); // (1e-320 has three digits)
    // entries next to the largest double: the column's norm is over it
    let a = real(4, 2, |i, j| if (i + j) % 2 == 0 { 1.7e308 } else { -1.6e308 });
    let f = qr_pivoted(&a, &never).unwrap();
    assert_eq!(f.r(4).unwrap_err(), LsError::Overflow);
    let (x, r) = lstsq_min_norm(&a, &real(4, 1, |i, _| if i % 2 == 0 { 0.1e308 } else { 1.7e308 }), RankRule::default_for(4, 2), &never).unwrap();
    // [1.7 -1.6; -1.6 1.7] x = [0.1; 1.7]
    assert_eq!(r.rank, 2);
    let want = [(1.7 * 0.1 + 1.6 * 1.7) / 0.33, (1.6 * 0.1 + 1.7 * 1.7) / 0.33];
    assert!(x.x.data().iter().zip(want).all(|(x, y)| (x / y - 1.0).abs() < 1e-13), "{:?} {want:?}", x.x);
}
