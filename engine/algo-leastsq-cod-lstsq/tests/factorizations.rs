//! P, Q, R, T, Z and the solutions of many families, by the independent checker.
mod common;
use common::*;
use cod_lstsq::*;
use lstsq_check as ck;

fn default(a: &Mat<impl Scalar>) -> RankRule {
    RankRule::default_for(a.rows(), a.cols())
}

#[test]
fn full_rank_shapes() {
    let mut g = Rng(1);
    // (31 to 33 and 63 to 65: around the block sizes)
    for (mm, n) in [(1, 1), (1, 7), (7, 1), (2, 2), (5, 3), (3, 5), (31, 31), (32, 32), (33, 33), (40, 32), (33, 60), (63, 65), (64, 64), (65, 63), (100, 20), (20, 100), (97, 97)] {
        if (mm.max(n) > 65 || mm + n == 128 && mm != n) && !full() {
            continue;
        }
        let a = random::<f64>(&mut g, mm, n);
        assert_eq!(everything(&a, default(&a), 7).rank().rank, mm.min(n));
        if mm.min(n) > 33 && !full() {
            continue;
        }
        let a = random::<Z>(&mut g, mm, n);
        assert_eq!(everything(&a, default(&a), 7).rank().rank, mm.min(n));
    }
}
#[test]
fn several_large_blocks() {
    // (over the size where the block grows)
    let mut g = Rng(9);
    let (mm, n) = (560, 520);
    let a = scale_cols(&random::<f64>(&mut g, mm, n), |j| 1.0 + (j % 7) as f64);
    let c = cod(&a, RankRule::Fixed(330), &never).unwrap();
    if !full() {
        return by_vectors(&mut g, &a, &c);
    }
    let r = m(&c.qr().r(n).unwrap());
    ck::qr(&m(&a), &m(&c.qr().q(n, &never).unwrap()), &r, c.qr().perm(), tol(mm, n)).unwrap();
    ck::pivots(&r, 1e-6, 0.0).unwrap();
    let b = random::<f64>(&mut g, mm, 2);
    let x = c.solve(&b, &never).unwrap().x;
    ck::min_norm(&m(&a), &m(&b), &m(&x), &m(&c.range(&never).unwrap()), &m(&c.null_space(&never).unwrap()), tol(mm, n)).unwrap();
}
/// A large decomposition by its effect on a few vectors, in plain doubles: A P v = Q (R v), Q^H Q v = v, and Q1^H (b - A x) = 0 and N^H x = 0 for a solution.
fn by_vectors(g: &mut Rng, a: &Mat<f64>, c: &Cod<f64>) {
    let (mm, n, z, f) = (a.rows(), a.cols(), c.rank().rank, c.qr());
    let times = |a: &Mat<f64>, v: &[f64]| {
        let mut y = vec![0.0; a.rows()];
        a.data().chunks(a.rows()).zip(v).for_each(|(c, v)| y.iter_mut().zip(c).for_each(|(y, c)| *y += c * v));
        y
    };
    let size = |v: &[f64]| v.iter().fold(0.0f64, |s, x| s.hypot(*x));
    let apart = |x: &[f64], y: &[f64]| size(&x.iter().zip(y).map(|(x, y)| x - y).collect::<Vec<_>>());
    let col = |v: &[f64]| Mat::new(v.len(), 1, v.to_vec()).unwrap();
    let t = 1e-11;
    let r = f.r(mm).unwrap();
    let v: Vec<f64> = (0..n).map(|_| g.f()).collect();
    let mut pv = vec![0.0; n];
    f.perm().iter().zip(&v).for_each(|(p, v)| pv[*p] = *v);
    let (av, qrv) = (times(a, &pv), f.apply(false, &col(&times(&r, &v)), &never).unwrap());
    assert!(apart(&av, qrv.data()) < t * size(&av));
    let q = f.q(mm, &never).unwrap();
    assert!(apart(&av, &times(&q, f.apply(true, &col(&av), &never).unwrap().data())) < t * size(&av));
    assert!((1..n).all(|i| r.get(i, i).unwrap().abs() <= r.get(i - 1, i - 1).unwrap().abs() * (1.0 + 1e-6)));
    let b: Vec<f64> = (0..mm).map(|_| g.f()).collect();
    let x = c.solve(&col(&b), &never).unwrap();
    let e: Vec<f64> = times(a, x.x.data()).iter().zip(&b).map(|(y, b)| b - y).collect();
    assert!(size(&f.apply(true, &col(&e), &never).unwrap().data()[..z]) < t * size(&b));
    let null = c.null_space(&never).unwrap();
    assert!(null.data().chunks(n).all(|c| c.iter().zip(x.x.data()).map(|(c, x)| c * x).sum::<f64>().abs() < t * size(x.x.data())));
}
#[test]
fn the_largest_blocks() {
    // (Q's reflectors go in blocks of 96 from 1001 on)
    let mut g = Rng(10);
    let a = random::<f64>(&mut g, 1015, 1005);
    let c = cod(&a, default(&a), &never).unwrap();
    assert_eq!(c.rank().rank, 1005);
    by_vectors(&mut g, &a, &c);
}
#[test]
fn integer_matrices_of_known_rank() {
    let mut g = Rng(2);
    for (mm, n) in [(1, 1), (6, 4), (4, 6), (9, 9), (40, 35), (35, 70)] {
        let k = mm.min(n);
        let few = |r: usize| full() || k < 10 || (r + n) % 4 == 0;
        for r in (0..=k).filter(|r| (k < 10 || r % 9 < 2 || *r == k) && few(*r)) {
            let a = int_rank::<f64>(&mut g, mm, n, r);
            assert_eq!(everything(&a, default(&a), 3).rank().rank, ck_rank(&a), "{mm} x {n} from rank {r}");
            let a = int_rank::<Z>(&mut g, mm, n, r);
            assert_eq!(everything(&a, default(&a), 3).rank().rank, ck_rank(&a), "{mm} x {n} from rank {r}");
        }
    }
}
/// the rank of an integer matrix whose singular values other than 0 are over 1e-6 of the largest
fn ck_rank<T: Scalar>(a: &Mat<T>) -> usize {
    let s = ck::singular_values(&m(a));
    let r = s.iter().filter(|x| x.over(s[0]) > 1e-11).count();
    assert!(s[..r].iter().all(|x| x.over(s[0]) > 1e-6), "not a gap");
    r
}
#[test]
fn empty_and_zero() {
    for (mm, n) in [(0, 0), (0, 3), (3, 0)] {
        let a = Mat::<f64>::new(mm, n, vec![]).unwrap();
        let c = everything(&a, default(&a), 1);
        assert_eq!(c.rank().rank, 0);
        assert_eq!((c.null_space(&never).unwrap().cols(), c.left_null_space(&never).unwrap().cols()), (n, mm));
        let x = c.solve(&real(mm, 2, |_, _| 3.0), &never).unwrap();
        assert_eq!((x.x.rows(), x.x.cols()), (n, 2));
        assert!(x.x.data().iter().all(|x| *x == 0.0));
        assert!(x.residual_norms.iter().all(|r| (r - 3.0 * (mm as f64).sqrt()).abs() < 1e-14));
    }
    for (mm, n) in [(1, 1), (3, 2), (2, 3), (50, 40)] {
        let a = Mat::<f64>::new(mm, n, vec![0.0; mm * n]).unwrap();
        let c = everything(&a, default(&a), 1);
        assert_eq!((c.rank().rank, c.dropped()), (0, 0.0));
        assert!(c.solve(&real(mm, 1, |_, _| 1.0), &never).unwrap().x.data().iter().all(|x| *x == 0.0));
        assert!(c.pinv(&never).unwrap().data().iter().all(|x| *x == 0.0));
    }
}
#[test]
fn ill_conditioned_families() {
    let mut g = Rng(5);
    // repeated columns, in two blocks' distance; a zero column
    let b = random::<f64>(&mut g, 60, 25);
    let a = mat(60, 80, |i, j| if j == 77 { 0.0 } else { b.get(i, j % 25).unwrap() });
    assert_eq!(everything(&a, default(&a), 1).rank().rank, 25);
    // nearly collinear: distance 1e-8 and 1e-14 from the span
    for (d, rank) in [(1e-8, 50), (1e-17, 49)] {
        let b = random::<f64>(&mut g, 90, 50);
        let a = mat(90, 50, |i, j| if j == 20 { b.get(i, 3).unwrap() + b.get(i, 4).unwrap() + d * b.get(i, 20).unwrap() } else { b.get(i, j).unwrap() });
        assert_eq!(everything(&a, default(&a), 1).rank().rank, rank, "{d}");
    }
    // Vandermonde, and graded rows and columns: whatever the rank, everything must hold
    for a in [vander(40, 12), vander(60, 45), vander(20, 50)] {
        everything(&a, default(&a), 1);
    }
    let (mm, n) = if full() { (70, 60) } else { (40, 34) };
    for (p, q) in [(0.5, 1.0), (1.0, 0.5), (0.7, 0.7), (0.1, 1.0), (1.0, 0.1)] {
        let b = random::<Z>(&mut g, mm, n);
        let a = mat(mm, n, |i, j| b.get(i, j).unwrap().scale(f64::powi(p, i as i32) * f64::powi(q, j as i32)));
        everything(&a, default(&a), 1);
    }
}
#[test]
fn norms_stay_right_on_kahan() {
    // Drmac and Bujanovic's example 2.1 is n = 300, c = 0.4665, where LAPACK 3.0's downdate lost the ordering of R
    for (n, c) in [(90, 0.2), (150, 0.4665), (300, 4.664999999999993e-1), (300, 4.664999999999994e-1), (120, 0.9)] {
        let a = kahan(n, c);
        let f = qr_pivoted(&a, &never).unwrap();
        ck::pivots(&m(&f.r(n).unwrap()), 1e-6, 0.0).unwrap();
        // the same with rows and columns mixed
        let mut g = Rng(n as u64);
        let mut p: Vec<usize> = (0..n).collect();
        for i in (1..n).rev() {
            p.swap(i, g.below(i + 1));
        }
        let b = mat(n, n, |i, j| a.get(p[i], p[j]).unwrap());
        let f = qr_pivoted(&b, &never).unwrap();
        ck::pivots(&m(&f.r(n).unwrap()), 1e-6, 0.0).unwrap();
    }
}
#[test]
fn kahan_shows_the_rank_is_a_heuristic() {
    // columns shrunk a little so that no rounding changes the order: R is Kahan's matrix itself
    let n = 90;
    let a = scale_cols(&kahan(n, 0.2), |j| 1.0 - 1e-10 * j as f64);
    let f = qr_pivoted(&a, &never).unwrap();
    assert_eq!(f.perm(), (0..n).collect::<Vec<_>>());
    let s = ck::singular_values(&m(&a));
    let least = s[n - 1].over(s[0]);
    let last = f.r(n).unwrap().get(n - 1, n - 1).unwrap().abs() / f.r(n).unwrap().get(0, 0).unwrap().abs();
    // |R_nn| is more than 1e5 times the least singular value: the rule on the diagonal is wrong at any tolerance between
    assert!(last > 1e5 * least, "{last:e} {least:e}");
    let tau = (last * least).sqrt();
    assert_eq!(f.rank(RankRule::Diagonal(tau)).unwrap().rank, n);
    assert!(s.iter().filter(|x| x.over(s[0]) > tau).count() < n);
    // and the estimate sees it here
    assert!(f.rank(RankRule::Condition(tau)).unwrap().rank < n);
    // Kahan's matrix as it is: every step is a tie, which MATLAB's rule settles in favour of the present order
    let d = front::matlab_decomposition(&kahan(n, 0.2), front::MatlabKind::Qr, Some(0.02), &never).unwrap();
    assert_eq!(d.rank(), n);
    assert!(ck::singular_values(&m(&kahan(n, 0.2)))[n - 1] < ck::Ext::new(0.02 * 1e-5, 0));
    // the scan over tolerances: the decomposition holds at each, and what is dropped is reported
    for e in (1..16).filter(|e| full() || *e == 9) {
        let tau = 10f64.powi(-e);
        let c = if full() { everything(&a, RankRule::Condition(tau), 1) } else { cod(&a, RankRule::Condition(tau), &never).unwrap() };
        ck::rank(&m(&c.qr().r(n).unwrap()), c.rank().rank, tau, 30.0).unwrap();
        // (E can't be under the next singular value)
        if c.rank().rank < n {
            assert!(ck::Ext::new(c.dropped() * (1.0 + 1e-10), 0) >= s[c.rank().rank], "{e}");
        }
    }
}
#[test]
fn rank_rules() {
    let mut g = Rng(8);
    for t in 0..60 {
        let (mm, n) = (1 + g.below(30), 1 + g.below(30));
        let b = random::<Z>(&mut g, mm, n);
        let p = 1.0 - 0.9 * g.f().abs();
        let a = scale_cols(&b, |j| p.powi(j as i32));
        let f = qr_pivoted(&a, &never).unwrap();
        let r = f.r(mm.min(n)).unwrap();
        for tau in [1e-1, 1e-3, 1e-6, 1e-10] {
            let k = f.rank(RankRule::Condition(tau)).unwrap();
            ck::rank(&m(&r), k.rank, tau, 10.0).unwrap_or_else(|e| panic!("{t}: {e}"));
            // too large or too small by one is refused, given a clear jump in the condition
            let d = f.rank(RankRule::Diagonal(tau)).unwrap().rank;
            let d0 = r.get(0, 0).unwrap().re().abs();
            assert_eq!(d, (0..mm.min(n)).take_while(|i| r.get(*i, *i).unwrap().re().abs() > tau * d0).count());
            assert_eq!(f.rank(RankRule::Absolute(tau * d0)).unwrap().rank, d);
        }
        assert_eq!(f.rank(RankRule::Fixed(mm.min(n))).unwrap().rank, mm.min(n));
    }
    let f = qr_pivoted(&int_rank::<f64>(&mut g, 6, 6, 3), &never).unwrap();
    assert_eq!(f.rank(RankRule::Condition(1e-12)).unwrap().rank, 3);
    for bad in [RankRule::Condition(1.0), RankRule::Condition(-1e-9), RankRule::Condition(f64::NAN), RankRule::Diagonal(2.0), RankRule::Absolute(-1.0), RankRule::Absolute(f64::NAN), RankRule::Fixed(7)] {
        assert_eq!(f.rank(bad), Err(LsError::Tolerance));
    }
}
#[test]
fn signs_and_ties() {
    // R's diagonal is minus the sign of the pivot entry, but the entry itself if the column is already done
    let f = qr_pivoted(&Mat::from_row_major(2, 2, &[3.0, 0.0, 4.0, 1.0]).unwrap(), &never).unwrap();
    assert!((f.r(2).unwrap().get(0, 0).unwrap() + 5.0).abs() < 1e-15);
    let f = qr_pivoted(&Mat::from_row_major(2, 2, &[3.0, 0.0, 0.0, -2.0]).unwrap(), &never).unwrap();
    assert_eq!(f.r(2).unwrap().data(), [3.0, 0.0, 0.0, -2.0]);
    // complex: real diagonal
    let a = mat(2, 2, |i, j| C64::new((i + j) as f64, 1.0 + i as f64 - j as f64));
    let r = qr_pivoted(&a, &never).unwrap().r(2).unwrap();
    assert!((0..2).all(|i| r.get(i, i).unwrap().im == 0.0));
    // equal columns: the first is taken
    let f = qr_pivoted(&real(3, 4, |i, _| i as f64), &never).unwrap();
    assert_eq!(f.perm()[0], 0);
}
#[test]
fn errors() {
    let a = real(3, 3, |i, j| 1.0 / (i + j + 1) as f64);
    let b = real(2, 1, |_, _| 1.0);
    let rule = RankRule::default_for(3, 3);
    assert_eq!(lstsq_min_norm(&a, &b, rule, &never).unwrap_err(), LsError::Shape);
    for bad in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        let mut d = a.data().to_vec();
        d[4] = bad;
        assert_eq!(cod(&Mat::new(3, 3, d).unwrap(), rule, &never).unwrap_err(), LsError::NotFinite);
        let b = real(3, 1, |i, _| if i == 1 { bad } else { 1.0 });
        assert_eq!(cod(&a, rule, &never).unwrap().solve(&b, &never).unwrap_err(), LsError::NotFinite);
    }
    assert_eq!(cod(&a, rule, &|| true).unwrap_err(), LsError::Cancelled);
    // (an unlimited rule on an exactly singular matrix: never a division by zero)
    let z = real(3, 3, |i, j| if i == j && i < 2 { 1.0 } else { 0.0 });
    for r in [RankRule::Condition(0.0), RankRule::Diagonal(0.0), RankRule::Absolute(0.0), RankRule::Fixed(3)] {
        assert_eq!(cod(&z, r, &never).unwrap().rank().rank, 2);
    }
    assert_eq!(qr_pivoted(&z, &never).unwrap().solve_basic(3, &real(3, 1, |_, _| 1.0), &never).unwrap_err(), LsError::Singular);
}
/// Whole passes over a large matrix ask too, and so do empty shapes, which have no column step to ask at.
#[test]
fn cancel_is_asked_inside_long_passes() {
    use std::cell::Cell;
    let asked = |f: &dyn Fn(&dyn Fn() -> bool) -> Result<(), LsError>| {
        let c = Cell::new(0);
        assert_eq!(f(&|| { c.set(c.get() + 1); false }), Ok(()));
        // (and stopping at the first question is an error value)
        assert_eq!(f(&|| true), Err(LsError::Cancelled));
        c.get()
    };
    let rule = RankRule::Condition(1e-10);
    let wide = Mat::new(1, 1 << 23, vec![1.0; 1 << 23]).unwrap();
    // (scaling, norms, rows of T: 2^23 entries each, asked about every 2^22)
    assert!(asked(&|c| cod(&wide, rule, c).map(|_| ())) >= 6);
    drop(wide);
    for (m, n) in [(0, 1000), (11585, 0), (0, 0)] {
        let a = Mat::<f64>::new(m, n, Vec::new()).unwrap();
        assert!(asked(&|c| cod(&a, rule, c).map(|_| ())) >= 1);
        let d = cod(&a, rule, &|| false).unwrap();
        let p = d.pinv(&|| false).unwrap();
        assert_eq!((p.rows(), p.cols()), (n, m));
        assert!(asked(&|c| d.pinv(c).map(|_| ())) >= 1);
        assert!(asked(&|c| d.qr().q(0, c).map(|_| ())) >= 1 && asked(&|c| d.null_space(c).map(|_| ())) >= 1);
    }
    // (residual norms computed from x, where columns are over 2^1900 apart: one more pass over R, 5 2^20 entries here: it asks twice)
    let (m, n) = (5, 1 << 20);
    let count = |first: i32| {
        let mut r = Rng(5);
        let d: Vec<f64> = (0..m * n).map(|i| two(r.f(), if i < m { first } else { -965 })).collect();
        let d = cod(&Mat::new(m, n, d).unwrap(), RankRule::Fixed(m), &|| false).unwrap();
        asked(&|c| d.solve(&Mat::new(m, 1, vec![0.0; m]).unwrap(), c).map(|_| ()))
    };
    assert!(count(1020) >= count(-960) + 4);
    // (a zero matrix has the rank 0 too)
    let z = cod(&Mat::<f64>::new(3, 2, vec![0.0; 6]).unwrap(), rule, &|| false).unwrap().pinv(&|| false).unwrap();
    assert_eq!(z, Mat::new(2, 3, vec![0.0; 6]).unwrap());
}
#[test]
fn cancel_is_seen_everywhere() {
    use std::cell::Cell;
    let a = random::<f64>(&mut Rng(3), 60, 50);
    let b = random::<f64>(&mut Rng(4), 60, 3);
    // stop at the k-th question, for every k there is: an error value each time, and the answer after the last
    let run = |k: usize| {
        let c = Cell::new(0);
        let stop = || {
            c.set(c.get() + 1);
            c.get() > k
        };
        (cod(&a, RankRule::Fixed(30), &stop).and_then(|c| c.solve(&b, &stop)), c.get())
    };
    let (r, total) = run(usize::MAX - 1);
    assert!(r.is_ok() && total > 50);
    for k in 0..total {
        assert_eq!(run(k).0, Err(LsError::Cancelled), "{k}");
    }
}
/// Tall matrices with constant columns and columns that are constant in groups: equal terms all round the same way, so a sum over the rows that runs from the first
/// to the last has an error that grows with their number. The bounds here are in units of 2^-53, whatever the number of rows.
#[test]
fn tall_constant_and_grouped_columns() {
    fn run<T: Scalar>(mm: usize, bad: &mut Vec<String>) {
        let u = f64::EPSILON / 2.0;
        let w = |j: usize| [T::from_parts(1.0, 1.0), T::from_parts(1.0, -2.0), T::from_parts(-2.0, 3.0)][j % 3];
        type Entry<'a> = &'a dyn Fn(usize, usize) -> f64;
        let families: [(&str, usize, usize, Entry); 4] = [
            ("constant", 3, 1, &|_, j| [0.1, 1.0, 255.0][j]),
            ("a constant and a half", 2, 2, &|i, j| if j == 0 || 2 * i < mm { 0.1 } else { 0.0 }),
            ("groups in order", 5, 4, &|i, j| if j == 0 || i * 4 / mm == j - 1 { 0.1 } else { 0.0 }),
            ("beside an ordinary one", 3, 2, &|i, j| [1.0, (i * 37 % 101) as f64 - 50.0, 0.1][j]),
        ];
        for (name, n, rank, f) in families {
            let a: Mat<T> = mat(mm, n, |i, j| w(j).scale(f(i, j)));
            let b: Mat<T> = mat(mm, 1, |i, _| T::from_parts(1.0 + (i % 3) as f64 * 0.1, 0.1));
            let (am, bm) = (m(&a), m(&b));
            let mut check = |f: &PivotedQr<T>, x: &Mat<T>, norm: f64| {
                let (q, r, xm) = (m(&f.q(n, &never).unwrap()), m(&f.r(n).unwrap()), m(x));
                let all = [
                    ck::true_residuals(&am, &bm, &xm, &[norm], 5.0 * u),
                    ck::solution_by_columns(&am, &bm, &xm, 60.0 * u),
                    ck::qr(&am, &q, &r, f.perm(), 500.0 * u).map(|_| ()),
                ];
                bad.extend(all.into_iter().filter_map(|e| e.err()).map(|e| format!("{name}, i = {}: {e}", w(0).im())));
            };
            let c = cod(&a, default(&a), &never).unwrap();
            assert_eq!(c.rank().rank, rank, "{name}");
            let x = c.solve(&b, &never).unwrap();
            check(c.qr(), &x.x, x.residual_norms[0]);
            if w(0).im() == 0.0 {
                // (R's order; NaN for the columns it leaves out)
                let part = |a: &Mat<T>| real(mm, a.cols(), |i, j| a.get(i, j).unwrap().re());
                let l = cod_lstsq::front::r_lm_fit(&part(&a), &part(&b), 1e-7, true, &never).unwrap();
                assert_eq!(l.rank, rank, "{name}");
                let x = map(&l.coefficients.coef, |x| if x.is_nan() { 0.0 } else { x });
                let f = l.qr.factorization();
                let (q, r) = (m(&f.q(n, &never).unwrap()), m(&f.r(n).unwrap()));
                let all = [ck::solution_by_columns(&am, &bm, &m(&x), 60.0 * u), ck::qr(&am, &q, &r, f.perm(), 500.0 * u).map(|_| ())];
                bad.extend(all.into_iter().filter_map(|e| e.err()).map(|e| format!("{name}, R's: {e}")));
            }
        }
    }
    let mut bad = Vec::new();
    let rows = if full() { 1_200_000 } else { 50_000 };
    run::<f64>(rows, &mut bad);
    run::<Z>(rows, &mut bad);
    assert!(bad.is_empty(), "{bad:#?}");
}
/// Fewer rows, where a product of Q^H and b, or of V^H and V, can be a small one that doesn't go to the engine: constant columns beside ones that differ from them in a part of
/// the rows. Until round 7 such sums ran over all rows, one term after the other: `residual_norms` was off by up to 11.8 u (sum ||a_j|| |x_j| + ||b||) in these
/// problems (at 1000 rows, 0.3 and 0.3 less every 50th 1, b = 0.1), and Q^T Q by 3250 u for the columns 0.1, 1, 255 at 4096 rows.
#[test]
fn short_constant_and_grouped_columns() {
    let u = f64::EPSILON / 2.0;
    let mut bad = Vec::new();
    for mm in [200usize, 255, 256, 500, 1000] {
        for v in [0.1, 0.3, 0.7, 1.0, 255.0, 19.99] {
            type Entry<'a> = &'a dyn Fn(usize) -> f64;
            let second: [(&str, Entry); 4] = [
                ("half", &|i| if 2 * i < mm { v } else { 0.0 }),
                ("levels", &|i| v * (i * 5 / mm) as f64),
                ("last", &|i| if i < mm - 1 { v } else { 0.0 }),
                ("every 50th", &|i| if i % 50 == 0 { v - 1.0 } else { v }),
            ];
            for (name, f) in second {
                let a = real(mm, 2, |i, j| if j == 0 { v } else { f(i) });
                let fit = |i: usize| v + 2.0 * f(i);
                let b = real(mm, 4, |i, j| [0.1, fit(i) + 0.1, 1.0, fit(i) + 0.01 * (i % 2) as f64][j]);
                let c = cod(&a, default(&a), &never).unwrap();
                assert_eq!(c.rank().rank, 2, "{mm} {v} {name}");
                let x = c.solve(&b, &never).unwrap();
                for j in 0..4 {
                    // (each right-hand side alone, so that its product is small)
                    let one = real(mm, 1, |i, _| b.get(i, j).unwrap());
                    let y = c.solve(&one, &never).unwrap();
                    bad.extend(ck::true_residuals(&m(&a), &m(&one), &m(&y.x), &y.residual_norms, 4.0 * u).err().map(|e| format!("{mm} {v} {name} {j}: {e}")));
                }
                // (four together go to the engine, which sums 256 terms one after the other: 8.3 u was seen here)
                bad.extend(ck::true_residuals(&m(&a), &m(&b), &m(&x.x), &x.residual_norms, 20.0 * u).err().map(|e| format!("{mm} {v} {name}, together: {e}")));
            }
        }
    }
    for mm in [1000usize, 4096, 4097] {
        let a = real(mm, 3, |_, j| [0.1, 1.0, 255.0][j]);
        let f = qr_pivoted(&a, &never).unwrap();
        bad.extend(ck::qr(&m(&a), &m(&f.q(3, &never).unwrap()), &m(&f.r(3).unwrap()), f.perm(), 300.0 * u).err().map(|e| format!("0.1, 1, 255, {mm} rows: {e}")));
    }
    assert!(bad.is_empty(), "{} {bad:#?}", bad.len());
}
