//! The strong rank-revealing QR factorization, every output by check/.
mod common;
use common::*;
use rrqr_check as ck;
use strong_rrqr::*;

fn shapes<T: Scalar>(seed: u64) {
    let mut r = Rng(seed);
    let shapes = [(1, 1), (1, 5), (5, 1), (2, 3), (3, 2), (6, 6), (12, 5), (5, 12), (20, 20), (33, 14), (14, 33), (40, 36)];
    for (mm, n) in shapes.into_iter().take(full(12, 8)) {
        for kind in 0..KINDS {
            let (a, name) = family::<T>(&mut r, kind, mm, n);
            for f in [1.0, 1.05, 2.0, 8.0] {
                for k in [0, 1, mm.min(n) / 2, mm.min(n)] {
                    let x = rrqr(&a, Pick::Rank(k), Options::with_f(f), true);
                    // (fewer only when nothing at all is left)
                    assert!(x.k() == k || x.k() < k && x.quality().rest_fro == 0.0 && [1, 2, 8, 11].contains(&kind), "{name}");
                }
                for eps in [1e-3, 1e-13] {
                    rrqr(&a, Pick::Tol(eps), Options::with_f(f), true);
                }
            }
        }
    }
}
#[test]
fn shapes_and_kinds_real() {
    shapes::<f64>(1);
}
#[test]
fn shapes_and_kinds_complex() {
    shapes::<Z>(2);
}

/// Past the blocks of 32, 48 and 64.
#[test]
fn larger() {
    let mut r = Rng(3);
    for (mm, n, k) in full([(150, 130, 70), (90, 200, 90), (200, 97, 49)], [(60, 55, 50), (52, 70, 52), (70, 50, 49)]) {
        for kind in [0, 1, 5, 9, 10] {
            rrqr(&family::<f64>(&mut r, kind, mm, n).0, Pick::Rank(k), Options::with_f(1.5), false);
        }
        rrqr(&family::<Z>(&mut r, 0, mm, n).0, Pick::Rank(k), Options::default(), false);
    }
    let a: Mat<f64> = random(&mut r, 560, 530);
    let x = strong_rrqr(&a, Pick::Rank(520), Options::default(), &never).unwrap();
    assert!(x.quality().strong && x.k() == 520);
}

/// Kahan's matrix, k = n - 1: column pivoting makes no interchange, and R11 has a singular value far under A's.
#[test]
fn kahans_matrix() {
    let (n, c) = full((100, 0.285), (50, 0.4));
    let a = kahan_kept(n, c);
    let weak = rrqr(&a, Pick::Rank(n - 1), Options::with_f(f64::INFINITY), false);
    assert_eq!(weak.perm(), (0..n).collect::<Vec<_>>());
    let s = ck::singular_values(&m(&a)).unwrap();
    let last = |r: &Mat<f64>| ck::singular_values(&m(r)).unwrap()[n - 2];
    let lost = s[n - 2].over(last(&weak.r11().unwrap()));
    println!("column pivoting: sigma_99(A) / sigma_99(R11) = {lost:e}, rho = {:e}", weak.quality().rho);
    assert!(lost > 1e6);
    for f in [2.0, 1.0, 1.1, 10.0].into_iter().take(full(4, 2)) {
        let x = rrqr(&a, Pick::Rank(n - 1), Options::with_f(f), true);
        let lost = s[n - 2].over(last(&x.r11().unwrap()));
        println!("f = {f}: {lost}, {:?}", x.quality());
        assert!(x.quality().swaps >= 1 && lost < x.quality().g && lost < 3.0);
    }
    for k in full([10, 50, 90], [5, 25, 45]) {
        rrqr(&a, Pick::Rank(k), Options::default(), true);
    }
    // the matrix itself, whose columns all tie
    rrqr(&kahan(n, c), Pick::Rank(n - 1), Options::default(), true);
}

/// Gu and Eisenstat's example 2: an RRQR factorization whose R11^-1 R12 is large.
#[test]
fn gu_and_eisenstats_second_example() {
    let (n, phi) = (40usize, 0.6f64);
    let (k, s) = (n - 2, (1.0 - phi * phi).sqrt());
    // S_{k-1} K_{k-1}, then the columns 0, 0 and -phi S c, and mu times the 3 x 3 identity
    let mu = 1e-3 * s.powi(k as i32);
    let a = mat(n, n, |i, j| {
        if i < k - 1 {
            s.powi(i as i32) * (1.0 - 1e-10 * j as f64) * if j == i { 1.0 } else if j > i && j < k - 1 || j == n - 1 { -phi } else { 0.0 }
        } else if i == j {
            mu
        } else {
            0.0
        }
    });
    let w = strong_rrqr(&a, Pick::Rank(k), Options::with_f(f64::INFINITY), &never).unwrap();
    println!("column pivoting: {:?}", w.quality());
    assert!(w.quality().rho > 1e4 && w.t().data().iter().any(|x| x.abs() > 1e4));
    for f in [1.0, 2.0] {
        assert!(rrqr(&a, Pick::Rank(k), Options::with_f(f), true).quality().swaps > 0);
    }
}

/// rho is the largest factor an interchange gains, found by distances for every pair; no pair gains more than f.
#[test]
fn no_interchange_gains_more_than_f() {
    let mut r = Rng(5);
    for n in 2..=10usize {
        for mm in [n - 1, n, n + 3] {
            for kind in [0, 3, 4, 8, 9, 10] {
                let (a, name) = family::<f64>(&mut r, kind, mm, n);
                for f in [1.0, 1.3, 2.0] {
                    for k in 1..mm.min(n) {
                        let x = strong_rrqr(&a, Pick::Rank(k), Options::with_f(f), &never).unwrap();
                        // (only where the chosen columns are independent beyond doubt)
                        let q = x.quality();
                        if x.k() == k && q.sigma_low > 1e-7 * m(&a).norm().over(ck::Ext::new(1.0, 0)) {
                            let g = ck::best_interchange(&m(&a), x.perm(), k).unwrap();
                            assert!((g - q.rho).abs() < 1e-6, "{name}: {g} {}", q.rho);
                            assert!(g <= f * (1.0 + 1e-6), "{name} {mm} x {n}, k = {k}: {g} > {f}");
                        }
                    }
                }
            }
        }
    }
}

/// All 3 x 3 matrices with entries -1, 0, 1.
#[test]
fn all_small_integer_matrices() {
    for code in (0..19683usize).step_by(full(1, 5)) {
        let d = |i: usize| (code / 3usize.pow(i as u32) % 3) as f64 - 1.0;
        let a = mat(3, 3, |i, j| d(i + 3 * j));
        let rank = ck::integer_rank(&(0..3).map(|i| (0..3).map(|j| d(i + 3 * j) as i64).collect()).collect::<Vec<_>>()).unwrap();
        let x = rrqr(&a, Pick::Tol(1e-12), Options::with_f(1.0), code % 9 == 0);
        assert_eq!(x.k(), rank, "{a:?}");
        if code % 25 == 0 {
            for k in 1..3 {
                rrqr(&a, Pick::Rank(k), Options::default(), true);
            }
        }
    }
}

/// Matrices made to need many interchanges: k at f near 1 and the counts against log_f k!.
#[test]
fn many_interchanges() {
    let mut r = Rng(9);
    let mut most = (0, 0.0);
    for t in 0..full(60, 8) {
        let n = 30 + r.below(60);
        let (a, _) = family::<f64>(&mut r, [0, 9, 4, 10][t % 4], n, 2 * n);
        for f in [1.0, 1.0 + 1e-9, 1.01] {
            let x = rrqr(&a, Pick::Rank(n / 2), Options::with_f(f), false);
            most.0 = most.0.max(x.quality().swaps);
            // the volume can't have grown by more than k!
            most.1 = f64::max(most.1, x.quality().swaps as f64 / x.k() as f64);
        }
    }
    println!("most interchanges {}, for each column of k {}", most.0, most.1);
    assert!(most.0 > full(15, 5));
}

/// Kahan's matrix, k over 1000, and one more column, so that R22 = 0 and R11^-1 is over the range or near it: the rows of W beside a norm that overflowed
/// count, and interchanges that rounding errors undo come to an end.
#[test]
fn rows_whose_norm_overflows() {
    let make = |n: usize, c: f64, at: usize, gap: f64| {
        let s = (1.0 - c * c).sqrt();
        mat(n, n + 1, |i, j| s.powi(i as i32) * if j == n { if i == at { 0.9 } else { 0.0 } } else { (1.0 - gap * j as f64) * if i == j { 1.0 } else if i < j { -c } else { 0.0 } })
    };
    let cases = [(1150, 0.8, 5, 1e-6, true), (1300, 0.8, 12, 1e-6, false), (1400, 0.7, 5, 1e-10, false)];
    // (k must be over 1000 for a norm to overflow: each takes seconds. The unit test `the_next_pair` has the rule for an infinite norm)
    for (n, c, at, gap, strong) in cases.into_iter().take(full(3, 0)) {
        let a = make(n, c, at, gap);
        let x = strong_rrqr(&a, Pick::Rank(n), Options::default(), &never).unwrap();
        let q = x.quality();
        let top = x.t().data().iter().fold(0.0f64, |a, x| a.max(x.abs()));
        println!("{n}: largest |T| {top}, {q:?}");
        assert!(q.strong == (top <= 2.0) && q.strong == strong && q.swaps <= 20 && (q.rho / top - 1.0).abs() < 1e-14, "{n}: {top} {q:?}");
        assert!((q.g_measured / 1f64.hypot(m(x.t()).norm().over(ck::Ext::new(1.0, 0))) - 1.0).abs() < 1e-9);
    }
}
/// rho is the largest |T_ij| at least, for every f and for a T of any size.
#[test]
fn rho_for_huge_f_and_tiny_t() {
    let a = Mat::from_row_major(2, 3, &[1.0, 1.0, 0.5, 0.0, 0.0, 0.3]).unwrap();
    for f in [2.0, 1e149, 1e150, 1e300, f64::INFINITY] {
        let x = strong_rrqr(&a, Pick::Rank(1), Options::with_f(f), &never).unwrap();
        assert!((x.quality().rho - 1.0).abs() < 1e-15, "{f}");
    }
    for t in [1e-150, 1e-170, 1e-300] {
        let x = strong_rrqr(&Mat::new(1, 2, vec![1.0, t]).unwrap(), Pick::Rank(1), Options::default(), &never).unwrap();
        assert!((x.quality().rho / t - 1.0).abs() < 1e-14, "{t}");
    }
}
/// Integer matrices of rank 2 with k = 4: R11 is singular but for rounding errors, and one interchange is enough.
#[test]
fn small_matrices_that_did_not_settle() {
    let a = [[0, 0, 0, 0, 0, 0, 0], [-2, -2, 4, 6, -2, 4, 4], [-5, -2, -2, 3, -2, -2, 4], [-5, -2, -2, 3, -2, -2, 4]];
    let b = [[0, 1, 2, -5, 5, 3, 0], [4, 2, 4, 2, -3, -6, 0], [3, -1, -2, 3, -1, -1, 0], [-1, -2, -4, 4, -3, 0, 0]];
    for a in [a, b] {
        for f in [1.0, 1.01, 1.1] {
            let x = rrqr(&mat(4, 7, |i, j| a[i][j] as f64), Pick::Rank(4), Options::with_f(f), true);
            assert!(x.k() == 4 && x.quality().strong && x.quality().swaps <= 3, "{f} {:?}", x.quality());
        }
    }
    // many of them: an answer each time, and where it isn't strong the factorization is right
    let mut r = Rng(17);
    for t in 0..full(60000, 20000) {
        let (mm, n) = (2 + r.below(9), 2 + r.below(9));
        let (k, g) = (1 + r.below(mm.min(n)), 1 + r.below(3) as i64);
        let (x, y): (Mat<f64>, Mat<f64>) = (mat(mm, k, |_, _| r.int(g)), mat(k, n, |_, _| r.int(g)));
        let a = times(&x, &y);
        let x = strong_rrqr(&a, Pick::Rank(mm.min(n)), Options::with_f([1.0, 1.01, 1.1][t % 3]), &never).unwrap();
        assert!(x.quality().swaps < 30, "{a:?} {:?}", x.quality());
    }
}
/// An interchange that the limit still allowed is kept, also where the pivot that comes is a rounding error.
#[test]
fn the_limit_keeps_what_was_done() {
    let a = [[2, -2, -2, 2, -2, -4, 2, -4, 0, 4], [2, -6, -2, 6, 2, 0, -6, 0, -4, -4], [0, -2, 0, 2, 2, 2, -4, 2, -2, -4], [0, 2, 0, -2, -2, -2, 4, -2, 2, 4]];
    let a = mat(4, 10, |i, j| a[i][j] as f64);
    let go = |l| rrqr(&a, Pick::Rank(4), Options { f: 1.0, max_swaps: Some(l) }, false);
    let (x, y) = (go(0), go(1));
    assert!(!x.quality().strong && y.quality().swaps == 1 && x.perm() != y.perm());
}
/// The limit on interchanges: reached, it is said, and the factorization is right all the same.
#[test]
fn the_limit() {
    let a = kahan_kept(60, 0.4);
    let full = strong_rrqr(&a, Pick::Rank(59), Options::with_f(1.0), &never).unwrap();
    let need = full.quality().swaps;
    assert!(need > 0);
    for l in 0..need {
        let x = rrqr(&a, Pick::Rank(59), Options { f: 1.0, max_swaps: Some(l) }, false);
        assert!(!x.quality().strong && x.quality().swaps == l && x.quality().rho > 1.0);
        // g is computed with the rho that is there: the inequalities hold with it
        ck::bounds(&m(&a), &m(&x.r11().unwrap()), &m(&x.r22().unwrap()), x.quality().rho, tol(60, 60)).unwrap();
    }
    assert!(rrqr(&a, Pick::Rank(59), Options { f: 1.0, max_swaps: Some(need) }, true).quality().strong);
}

#[test]
fn applying_q() {
    let mut r = Rng(12);
    let a: Mat<Z> = family(&mut r, 9, 25, 25).0;
    let x = strong_rrqr(&a, Pick::Rank(24), Options::with_f(1.0), &never).unwrap();
    assert!(x.quality().swaps > 0);
    let b: Mat<Z> = random(&mut r, 25, 3);
    let y = x.apply_q(true, &x.apply_q(false, &b, &never).unwrap(), &never).unwrap();
    let q = x.q(25, &never).unwrap();
    let z = times(&q, &b);
    let w = x.apply_q(false, &b, &never).unwrap();
    for i in 0..75 {
        assert!((y.data()[i] - b.data()[i]).re().abs() < 1e-13 && (z.data()[i] - w.data()[i]).im().abs() < 1e-13);
    }
}

/// Interchanges can make ||R22||_F larger. With a tolerance just met by the pivoting, k then goes up until it is met again.
#[test]
fn a_tolerance_is_met_after_interchanges() {
    met::<f64>(13);
    met::<Z>(15);
}
fn met<T: Scalar>(seed: u64) {
    let mut r = Rng(seed);
    let (mut grown, mut swapped) = (0, 0);
    for t in 0..full(1500, 200) {
        let (mm, n) = (3 + r.below(12), 3 + r.below(12));
        let (a, _) = family::<T>(&mut r, [9, 0, 4, 10][t % 4], mm, n);
        let k = 1 + r.below(mm.min(n) - 1);
        let q = *strong_rrqr(&a, Pick::Rank(k), Options::with_f(f64::INFINITY), &never).unwrap().quality();
        if q.rest_rel < 1e-13 {
            continue;
        }
        let x = rrqr(&a, Pick::Tol(q.rest_rel * (1.0 + 1e-12)), Options::with_f(1.0), true);
        let y = x.quality();
        assert!(y.k_pivoted <= k && x.k() >= y.k_pivoted);
        // (one more column is never needed for nothing: at k - 1 the pivoted factorization was over the tolerance)
        swapped += (y.swaps > 0) as usize;
        grown += (x.k() > y.k_pivoted) as usize;
    }
    println!("{swapped} with interchanges, k went up in {grown}");
    assert!(grown > 0);
}
/// The smallest k of the pivoted factorization: at k - 1 its remainder is over the tolerance.
#[test]
fn the_smallest_k() {
    let mut r = Rng(14);
    for t in 0..full(600, 300) {
        let (mm, n) = (2 + r.below(70), 2 + r.below(70));
        // (not Kahan's, whose columns are so nearly equal that the calls compared here take them in another order)
        let (a, name) = family::<f64>(&mut r, (0..KINDS).filter(|k| *k != 9).nth(t % (KINDS - 1)).unwrap(), mm, n);
        let eps = 10f64.powf(-6.0 * (r.f() + 1.0));
        let o = Options::with_f(f64::INFINITY);
        let k = strong_rrqr(&a, Pick::Tol(eps), o, &never).unwrap().k();
        let d = strong_rrqr(&a, Pick::Diagonal(eps), o, &never).unwrap().k();
        let rest = |k| strong_rrqr(&a, Pick::Rank(k), o, &never).unwrap().quality().rest_rel;
        assert!(rest(k) <= eps * (1.0 + 1e-9), "{name}: {k} {eps:e} {:e}", rest(k));
        assert!(k == 0 || rest(k - 1) > eps * (1.0 - 1e-9), "{name}: {k} {eps:e} {:e} {:e}", rest(k - 1), rest(k));
        // the diagonal's rule, from the full factorization
        let x = strong_rrqr(&a, Pick::Rank(mm.min(n)), o, &never).unwrap();
        let r = x.r11().unwrap();
        let first = (0..x.k()).take_while(|i| r.get(*i, *i).unwrap().abs() > eps * r.get(0, 0).unwrap().abs()).count();
        assert_eq!(first, d, "{name} {mm} x {n} {eps}");
    }
}
/// Q and the factorization when interchanges come after a block or two; cancel and the memory for Q are bounded by the limit.
#[test]
fn many_interchanges_in_larger_matrices() {
    // ten blocks of Kahan's matrix along the diagonal: each needs interchanges of its own
    let (b, count) = (12usize, 10usize);
    let c = kahan_kept(b, 0.6);
    let n = b * count;
    let a = mat(n, n, |i, j| if i / b == j / b { c.get(i % b, j % b).unwrap() * (1.0 + (i / b) as f64 * 1e-3) } else { 0.0 });
    let x = rrqr(&a, Pick::Rank(n - count), Options::with_f(1.0), false);
    println!("{:?}", x.quality());
    assert!(x.quality().swaps >= count);
}
