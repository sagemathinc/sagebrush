//! Interpolative decompositions (by columns, rows, both, from a sketch) and CUR, every output by check/.
mod common;
use common::*;
use rrqr_check as ck;
use strong_rrqr::*;

fn all<T: Scalar>(seed: u64) {
    let mut r = Rng(seed);
    let shapes = [(1, 1), (1, 4), (4, 1), (3, 5), (5, 3), (8, 8), (20, 9), (9, 20), (26, 26)];
    for (mm, n) in shapes.into_iter().take(full(9, 6)) {
        for kind in 0..KINDS {
            let (a, name) = family::<T>(&mut r, kind, mm, n);
            for f in [1.0, 2.0] {
                for pick in [Pick::Rank(mm.min(n) / 2), Pick::Rank(mm.min(n)), Pick::Rank(1), Pick::Tol(1e-2), Pick::Tol(1e-10), Pick::Diagonal(1e-3)] {
                    decompositions(&a, pick, Options::with_f(f), name);
                }
            }
        }
    }
}
#[test]
fn every_kind_real() {
    all::<f64>(21);
}
#[test]
fn every_kind_complex() {
    all::<Z>(22);
}

/// Integer matrices of a known rank: k is that rank, the error is rounding error, and the columns and rows chosen are independent over Q.
#[test]
fn integers_of_exact_rank() {
    let mut r = Rng(31);
    let mut seen = 0;
    for t in 0..400 {
        let (mm, n) = (2 + r.below(9), 2 + r.below(9));
        let k = 1 + r.below(mm.min(n));
        let (x, y): (Mat<f64>, Mat<f64>) = (mat(mm, k, |_, _| r.int(3)), mat(k, n, |_, _| r.int(3)));
        let mut a = times(&x, &y);
        if t % 3 == 0 {
            // repeated columns
            let b = a.clone();
            a = mat(mm, n, |i, j| b.get(i, j / 2).unwrap());
        }
        let ints = |a: &Mat<f64>, cols: &[usize]| -> Vec<Vec<i64>> { (0..a.rows()).map(|i| cols.iter().map(|j| a.get(i, *j).unwrap() as i64).collect()).collect() };
        let every: Vec<usize> = (0..n).collect();
        let rank = ck::integer_rank(&ints(&a, &every)).unwrap();
        for f in [1.0, 2.0] {
            let d = interp(&a, Pick::Tol(1e-11), Options::with_f(f), &never).unwrap();
            assert_eq!(d.k, rank, "{a:?}");
            assert!(d.error.rel < 1e-14);
            assert_eq!(ck::integer_rank(&ints(&a, &d.idx[..d.k])).unwrap(), rank);
            let s = skeleton(&a, Pick::Tol(1e-11), Options::with_f(f), &never).unwrap();
            let core: Vec<Vec<i64>> = (0..s.k).map(|i| (0..s.k).map(|j| s.core.get(i, j).unwrap() as i64).collect()).collect();
            assert_eq!(ck::integer_rank(&core).unwrap(), rank);
            assert!(s.error.rel < 1e-14);
            let c = cur(&a, Pick::Tol(1e-11), Options::with_f(f), &never).unwrap();
            assert!(c.cols.len() == rank && c.rows.len() == rank && c.error.rel < 1e-13, "{:?}", c.error);
            seen += 1;
        }
    }
    println!("{seen} matrices");
}

/// Integer matrices of a known rank, small (2 x 2 to 5 x 5) and tall (up to 405 x 5), at the tolerance max(m, n) 2^-52 that NumPy and MATLAB take for a rank: k is the
/// rank each time, for `Tol` and `Diagonal`. With columns times 2^-40 to 2^40 a small column can be under the tolerance, so k is never over the rank, but can be
/// under it; `Rank` finds as many columns as there are.
#[test]
fn ranks_at_rounding_level() {
    let mut r = Rng(32);
    let mut under = 0;
    for t in 0..full(24000, 6000) {
        let n = 2 + r.below(4);
        let mm = if t % 2 == 0 { 2 + r.below(4) } else { n + 1 + r.below(if t % 10 == 1 { 400 } else { 40 }) };
        let (k, g) = (1 + r.below(mm.min(n)), [1, 3, 9, 100][r.below(4)]);
        let (x, y): (Mat<f64>, Mat<f64>) = (mat(mm, k, |_, _| r.int(g)), mat(k, n, |_, _| r.int(g)));
        let a = times(&x, &y);
        let rows: Vec<Vec<i64>> = (0..mm).map(|i| (0..n).map(|j| a.get(i, j).unwrap() as i64).collect()).collect();
        let rank = ck::integer_rank(&rows).unwrap();
        let eps = mm.max(n) as f64 * f64::EPSILON;
        let e: Vec<i32> = (0..n).map(|_| r.below(81) as i32 - 40).collect();
        let b = mat(mm, n, |i, j| two(a.get(i, j).unwrap(), e[j]));
        for pick in [Pick::Tol(eps), Pick::Diagonal(eps)] {
            assert_eq!(strong_rrqr(&a, pick, Options::default(), &never).unwrap().k(), rank, "{pick:?} {a:?}");
            let k = strong_rrqr(&b, pick, Options::default(), &never).unwrap().k();
            assert!(k <= rank, "{pick:?} {b:?}");
            under += (k < rank) as usize;
        }
        assert_eq!(strong_rrqr(&b, Pick::Rank(rank), Options::default(), &never).unwrap().k(), rank);
    }
    println!("scaled: under the rank {under} times");
    assert!(under > 0);
}
/// More columns than the rank asked for: noise is chosen, and it is said.
#[test]
fn past_the_rank() {
    let mut r = Rng(33);
    let a: Mat<f64> = family(&mut r, 1, 30, 30).0;
    let x = rrqr(&a, Pick::Rank(20), Options::default(), true);
    assert_eq!(x.k(), 20);
    assert!(x.quality().sigma_low < 1e-13 * m(&a).norm().over(ck::Ext::new(1.0, 0)));
    // the zero matrix, and columns that vanish exactly
    for (mm, n) in [(3, 4), (1, 1), (5, 2)] {
        let z: Mat<f64> = mat(mm, n, |_, _| 0.0);
        for pick in [Pick::Rank(1), Pick::Tol(0.0), Pick::Tol(0.5), Pick::Diagonal(0.0)] {
            let d = interp(&z, pick, Options::default(), &never).unwrap();
            assert!(d.k == 0 && d.error == Error { fro: 0.0, rel: 0.0, norm_estimate: 0.0 } && d.t.cols() == n && d.idx == (0..n).collect::<Vec<_>>());
            let c = cur(&z, pick, Options::default(), &never).unwrap();
            assert!(c.cols.is_empty() && c.rows.is_empty() && c.error.fro == 0.0);
            assert_eq!(skeleton(&z, pick, Options::default(), &never).unwrap().k, 0);
            assert_eq!(interp_random(&z, pick, 1, Options::default(), &never).unwrap().k, 0);
        }
    }
    let d = interp(&Mat::from_row_major(2, 3, &[1.0, 1.0, 2.0, 0.0, 0.0, 0.0]).unwrap(), Pick::Rank(2), Options::default(), &never).unwrap();
    assert!(d.k == 1 && d.idx[0] == 2 && d.t.data() == [0.5, 0.5] && d.error.fro == 0.0);
}

/// The sketch: the same bits for the same seed; an honest error; Tol met on A itself.
#[test]
fn sketches() {
    fn one<T: Scalar>(seed: u64) {
        let mut r = Rng(seed);
        for (mm, n) in full([(60, 80), (80, 50), (120, 120)], [(24, 30), (30, 22), (25, 25)]) {
            for kind in [1, 2, 5, 6, 10] {
                let (a, name) = family::<T>(&mut r, kind, mm, n);
                for pick in [Pick::Rank(5), Pick::Rank(full(30, 9)), Pick::Tol(1e-1), Pick::Tol(1e-4), Pick::Tol(1e-9), Pick::Diagonal(1e-3)] {
                    let d = interp_random(&a, pick, 7, Options::default(), &never).unwrap();
                    assert_eq!(d, interp_random(&a, pick, 7, Options::default(), &never).unwrap());
                    let (am, tm) = (m(&a), m(&d.t));
                    let t = tol(mm, n);
                    ck::interp_error(&am, &d.idx, d.k, &tm, claim(&d.error), t).unwrap_or_else(|e| panic!("{name}, {pick:?}: {e}"));
                    assert!(d.t.data().iter().all(|x| x.re().hypot(x.im()) <= 2.0 * (1.0 + 1e-10)));
                    let e = interp(&a, pick, Options::default(), &never).unwrap();
                    match pick {
                        Pick::Tol(eps) => assert!(d.error.rel <= eps, "{name}, {pick:?}"),
                        // measured, not proved: near the deterministic one
                        Pick::Rank(k) => assert!(d.sketch == Some(k + 10) && d.error.rel <= 10.0 * e.error.rel + 1e-13, "{name}, {pick:?}: {:?} {:?}", d.error, e.error),
                        _ => assert!(d.sketch.is_none() && d == e),
                    }
                }
            }
        }
    }
    one::<f64>(41);
    one::<Z>(42);
}

/// CUR of integer matrices with k past the rank: U is made of rounding errors, and C U R can be 1e30 times A or, evaluated in doubles, A itself while it isn't. The
/// error said is never under the true one, which check/ forms in integers: every 2 x 2 matrix of rank 1 with entries -5..5, 2 x 3 products of vectors with entries
/// 1..5, 4 x 4 of rank 2 or less, and others up to 7 x 7.
#[test]
fn cur_past_the_rank() {
    let judge = |a: &Mat<f64>, k: usize| {
        let c = cur(a, Pick::Rank(k), Options::default(), &never).unwrap_or_else(|e| panic!("{a:?}: {e}"));
        assert!(c.projection_error.rel < 1e-14, "{k}: {:?}", c.projection_error);
        ck::cur(&m(a), &c.cols, &c.rows, &m(&c.u), claim(&c.error), 1e-13).unwrap_or_else(|e| panic!("{a:?}, k = {k}: {e}"));
        c.error.rel
    };
    assert!((judge(&mat(2, 2, |_, j| [1.0, 3.0][j]), 2) - 0.125).abs() < 0.5);
    let mut large = 0;
    for code in 0..14641i32 {
        let d = |l: u32| (code / 11i32.pow(l) % 11 - 5) as f64;
        if code != 7320 && d(0) * d(3) == d(1) * d(2) {
            large += (judge(&mat(2, 2, |i, j| d((2 * i + j) as u32)), 2) > 1e-3) as usize;
        }
    }
    assert!(large >= 16, "{large}");
    for code in (0..3125usize).step_by(full(1, 4)) {
        let d = |l: usize| (code / 5usize.pow(l as u32) % 5 + 1) as f64;
        judge(&mat(2, 3, |i, j| d(i) * d(2 + j)), 2);
    }
    let (x, y) = ([1.0, -1.0, 1.0, 1.0, -2.0], [-2.0, 1.0, 1.0, 1.0, 2.0]);
    (1..=5).for_each(|k| { judge(&mat(5, 5, |i, j| x[i] * y[j]), k); });
    let mut r = Rng(52);
    for t in 0..full(26000, 2000) {
        let four = t % 13 < 3;
        let (mm, n) = if four { (4, 4) } else { (4 + r.below(4), 4 + r.below(4)) };
        let (k, g) = if four { (2, 4) } else { (1 + r.below(2), 2) };
        let (x, y): (Mat<f64>, Mat<f64>) = (mat(mm, k, |_, _| r.int(g)), mat(k, n, |_, _| r.int(g)));
        judge(&times(&x, &y), if four { 3 + t % 2 } else { mm.min(n) });
    }
}
/// With f = infinity T can be so large that A[:, J] T, formed in doubles, says nothing. The error said is still that of the numbers returned, computed here in integers.
#[test]
fn errors_beside_a_large_t() {
    let e = |x: f64| ck::Ext::new(x, 0);
    for (n, c) in [(20usize, 0.8), (60, 0.8), (90, 0.8), (90, 0.9)] {
        let b = kahan(n, c);
        // (one more row, of noise too small to keep T from growing; of zeros for n = 90, where reflectors with rounding errors in them would change the order of the pivots)
        let mut r = Rng(n as u64);
        let a = mat(n + 1, n, |i, j| if i < n { b.get(i, j).unwrap() * (1.0 - 1e-6 * j as f64) } else if n <= 60 { 1e-25 * r.f() } else { 0.0 });
        let am = m(&a);
        let near = |said: f64, true_one: f64, top: f64, what: &str| {
            let pairs = 192.0 * (n as f64).powi(3) * top * 2f64.powi(-106);
            println!("{n} {c} {what}: said {said:e}, true {true_one:e}");
            assert!(said >= true_one * (1.0 - 1e-14) - 2f64.powi(-24) && said <= true_one * (1.0 + 1e-14) + 2f64.powi(-24) + pairs, "{n} {c} {what}: {said:e} {true_one:e}");
        };
        let o = Options::with_f(f64::INFINITY);
        let d = interp(&a, Pick::Rank(n - 1), o, &never).unwrap();
        let one = m(&mat(n - 1, n - 1, |i, j| if i == j { 1.0 } else { 0.0 }));
        let x = ck::exact_difference(&am.cols_at(&d.idx[n - 1..]), &am.cols_at(&d.idx[..n - 1]), &one, &m(&d.t));
        let top = d.t.data().iter().fold(0.0f64, |a, t| a.max(t.abs()));
        near(d.error.rel, x.norm().over(am.norm()), top, "ID");
        println!("largest entry of T {top:e}");
        assert!(n < 60 || top > 1e11);
        let d = skeleton(&a, Pick::Rank(n - 1), o, &never).unwrap();
        let left = mat(n + 1, d.k, |i, j| if i < d.k { (i == j) as u8 as f64 } else { d.s.get(i - d.k, j).unwrap() });
        let right = mat(d.k, n, |i, j| if j < d.k { (i == j) as u8 as f64 } else { d.t.get(i, j - d.k).unwrap() });
        let x = ck::exact_difference(&am.rows_at(&d.rows).cols_at(&d.cols), &m(&left), &m(&d.core), &m(&right));
        near(d.error.rel, x.norm().over(am.norm()), top, "skeleton");
        assert!(d.error.rel < 1e300 && x.norm().over(e(1.0)) < 1e300);
    }
}
/// CUR's rows come from a strong factorization of their own: Kahan's matrix turned over needs an interchange there.
#[test]
fn cur_with_interchanges_in_the_rows() {
    let b = kahan_kept(40, 0.4);
    let a = mat(40, 40, |i, j| b.get(j, i).unwrap());
    let c = cur(&a, Pick::Rank(39), Options::default(), &never).unwrap();
    assert!(c.row_quality.swaps > 0 && c.row_quality.rho <= 2.0 && c.row_quality.g.is_finite());
}

/// CUR: at a gap its error is near the best; its bound; and how U's conditioning makes it much worse than the ID.
#[test]
fn cur_against_its_bound() {
    let mut r = Rng(51);
    let e = |x: f64| ck::Ext::new(x, 0);
    for t in 0..full(60, 10) {
        let (mm, n) = (10 + r.below(20), 10 + r.below(20));
        let (a, name) = family::<f64>(&mut r, [0, 4, 6, 10, 5][t % 5], mm, n);
        let am = m(&a);
        let s = ck::singular_values(&am).unwrap();
        for k in [1, 3, 5] {
            let c = cur(&a, Pick::Rank(k), Options::default(), &never).unwrap();
            let q = ck::cur(&am, &c.cols, &c.rows, &m(&c.u), claim(&c.error), 4.0 * tol(mm, n)).unwrap();
            let best = s[k..].iter().fold(0.0f64, |b, x| b.hypot(x.over(am.norm())));
            let g = c.col_quality.g.hypot(c.row_quality.g);
            let slack = tol(mm, n) * (1.0 + q.size.over(am.norm()));
            assert!(c.error.rel <= g * best + slack, "{name}: {} {best}", c.error.rel);
            assert!(c.projection_error.rel <= g * best + tol(mm, n));
            // the condition numbers: between the true one and k times it
            let sc = ck::singular_values(&am.cols_at(&c.cols)).unwrap();
            let true_cond = sc[0].over(sc[k - 1]);
            assert!(c.cond_c >= true_cond * (1.0 - 1e-6) && c.cond_c <= k as f64 * true_cond * (1.0 + 1e-6), "{} {true_cond}", c.cond_c);
        }
    }
    // Hilbert's matrix: the ID's error follows sigma_{k+1} down to rounding; CUR's stops at about u cond and rises again
    let a: Mat<f64> = family(&mut r, 5, 40, 40).0;
    let norm = m(&a).norm();
    let mut worst = 0.0f64;
    for k in [2, 4, 6, 8, 10, 12, 14] {
        let (d, c) = (interp(&a, Pick::Rank(k), Options::default(), &never).unwrap(), cur(&a, Pick::Rank(k), Options::default(), &never).unwrap());
        println!("k = {k}: ID {:.1e}, CUR {:.1e}, its projections {:.1e}, cond(C) {:.1e}", d.error.rel, c.error.rel, c.projection_error.rel, c.cond_c);
        worst = worst.max(c.error.rel / d.error.rel);
        assert!(c.projection_error.rel <= 3.0 * d.error.rel + 1e-14);
        assert!(norm > e(0.0));
    }
    assert!(worst > 100.0);
}

/// 100,000 rows in groups of equal ones, where every rounding error of a running sum has one sign: the errors stay as small as for short columns, far under the bound of SPEC.md, which
/// grows with the rows.
#[test]
fn tall_grouped_columns() {
    fn one<T: Scalar>(im: f64) {
        let (mm, u) = (full(100_000usize, 20_000), f64::EPSILON / 2.0);
        for (c, v) in [0.1, 1.0, 255.0].into_iter().enumerate().take(full(3, 1)) {
            // constant; half; a third; every other row; groups of 1000; a group at the end
            let on = |i: usize, j: usize| match j { 0 => true, 1 => 2 * i >= mm, 2 => 3 * i < mm, 3 => i % 2 == 0, 4 => i / 1000 % 2 == 1, _ => i + 70 >= mm };
            let a: Mat<T> = mat(mm, 6, |i, j| if on(i, j) { T::from_parts(v * (1.0 + 0.3 * j as f64), im * v) } else { T::default() });
            let am = m(&a);
            let x = strong_rrqr(&a, Pick::Rank(6), Options::default(), &never).unwrap();
            assert_eq!(x.k(), 6);
            let (q, r) = (m(&x.q(6, &never).unwrap()), m(&x.r11().unwrap()));
            let one = m(&mat(6, 6, |i, j| if i == j { 1.0 } else { 0.0 }));
            let e = ck::exact_difference(&am.cols_at(x.perm()), &q, &one, &r);
            let worst = (0..6).map(|j| e.cols_at(&[j]).norm().over(am.cols_at(&[x.perm()[j]]).norm()) / u).fold(0.0, f64::max);
            let orth = ck::orthogonality(&q) / u;
            println!("{} {v}: A P - Q R {worst} u, Q {orth} u", T::COMPLEX);
            // (one column twice)
            let b: Mat<T> = mat(mm, 7, |i, j| if j < 6 { a.get(i, j).unwrap() } else { a.get(i, c).unwrap() });
            for (what, e) in [("ID", interp(&b, Pick::Rank(6), Options::default(), &never).unwrap().error), ("CUR", cur(&b, Pick::Rank(6), Options::default(), &never).unwrap().error)] {
                println!("{what}: {} u", e.rel / u);
                assert!(e.rel <= 200.0 * u, "{what} {}", e.rel / u);
            }
            assert!(worst <= 60.0 && orth <= 60.0, "{worst} {orth}");
            if full(true, false) {
                decompositions(&b, Pick::Tol(1e-9), Options::default(), "grouped");
            }
        }
    }
    one::<f64>(0.0);
    one::<Z>(0.5);
}
