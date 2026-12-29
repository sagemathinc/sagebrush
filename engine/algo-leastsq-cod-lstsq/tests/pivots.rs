//! Is each pivot the longest remaining column? On ordinary matrices above all: many small ones, whose columns shrink by steps of any size.
mod common;
use common::*;
use cod_lstsq::front::*;
use cod_lstsq::*;
use lstsq_check as ck;

fn right<T: Scalar>(a: &Mat<T>, what: &str) -> PivotedQr<T> {
    let f = qr_pivoted(a, &never).unwrap();
    let r = m(&f.r(a.rows()).unwrap());
    ck::pivots(&r, 1e-6, last_rounding(a)).unwrap_or_else(|e| panic!("{what}: {e}"));
    f
}
/// Layers of rank 1 (or 2), each 10^-step times the one before.
fn layers<T: Scalar>(g: &mut Rng, mm: usize, n: usize, count: usize, lo: f64, hi: f64) -> Mat<T> {
    let mut a = vec![T::default(); mm * n];
    let mut s = 1.0;
    for _ in 0..count {
        let (l, r): (Mat<T>, Mat<T>) = (random(g, mm, 1), random(g, 1, n));
        for j in 0..n {
            for i in 0..mm {
                a[i + j * mm] = a[i + j * mm] + (l.get(i, 0).unwrap() * r.get(0, j).unwrap()).scale(s);
            }
        }
        s *= 10f64.powf(-(lo + (hi - lo) * 0.5 * (g.f() + 1.0)));
    }
    Mat::new(mm, n, a).unwrap()
}
#[test]
fn the_reviewers_matrix() {
    // (at the third step column 0's remaining norm is 2.2e-12 and column 2's 3.8e-12, in 80 digits)
    let a = Mat::from_row_major(4, 6, &[
        -0.3316159888022125, -0.34862592653181607, -0.22556325384643622, -0.12517675548786455, 0.0690418332714161, 0.15302538642239705,
        -0.765845417757322, -0.805128817573245, -0.5209230992026292, -0.2890870672410971, 0.15944705583880667, 0.3534015150864061,
        0.4141705163084135, 0.4354150154450184, 0.2817163396276684, 0.15633900846484733, -0.08622950920977908, -0.19112044297665154,
        -0.3452034635451031, -0.36291040360719584, -0.23480503234455632, -0.13030535620356615, 0.07187032787851541, 0.1592949399365285,
    ]).unwrap();
    assert_eq!(right(&a, "4 x 6").perm()[..3], [1, 5, 2]);
}
#[test]
fn layered_matrices() {
    let mut g = Rng(20261222);
    for (lo, hi) in [(0.5, 3.0), (3.0, 5.0), (5.0, 6.0), (6.0, 7.0), (7.0, 8.5), (1.0, 12.0)] {
        for (mm, n, times) in [(3, 5, 4000), (4, 6, 8000), (9, 5, 3000), (8, 12, 6000), (40, 60, 150), (90, 70, 40)] {
            for t in 0..if full() { times } else { times / 8 } {
                let count = 2 + g.below(4);
                let what = format!("{mm} x {n}, steps 1e-{lo} to 1e-{hi}, {t}");
                if t % 3 == 0 {
                    right(&layers::<Z>(&mut g, mm, n, count, lo, hi), &what);
                } else {
                    right(&layers::<f64>(&mut g, mm, n, count, lo, hi), &what);
                }
            }
        }
    }
}
/// The families in which ordinary matrices come: random, integer of any rank, nearly dependent, graded, repeated, with zeros.
pub fn ordinary<T: Scalar>(g: &mut Rng, mm: usize, n: usize) -> Mat<T> {
    let k = 1 + g.below(mm.min(n));
    let x: Mat<T> = random(g, mm, n);
    match g.below(8) {
        0 => x,
        1 => int_rank(g, mm, n, k),
        2 => {
            // columns that are nearly multiples of a few
            let (d, w) = (10f64.powi(-(g.below(17) as i32)), 1 + g.below(n));
            let c: Vec<usize> = (0..n).map(|_| g.below(w)).collect();
            mat(mm, n, |i, j| x.get(i, c[j]).unwrap() + T::from_parts(g.f(), g.f()).scale(d))
        }
        3 => {
            let s = 3.0 * g.f().abs();
            scale_cols(&x, |j| 10f64.powf(-s * j as f64))
        }
        4 => mat(mm, n, |i, j| x.get(i, j).unwrap().scale(10f64.powf(-2.0 * i as f64))),
        5 => mat(mm, n, |_, _| T::from_parts(g.int(2), g.int(2))),
        6 => {
            let v = T::from_parts(g.f(), g.f());
            mat(mm, n, |_, _| v)
        }
        _ => {
            let c = 1 + g.below(5);
            layers(g, mm, n, c, 0.0, 9.0)
        }
    }
}
/// (a given rank only down to pivots of 1e-60: those of a constant matrix go on to 2^-1074, and no x is in range there)
fn rule<T: Scalar>(a: &Mat<T>, which: usize, fixed: usize) -> RankRule {
    match which {
        0 => RankRule::default_for(a.rows(), a.cols()),
        1 => RankRule::Condition(1e-8),
        2 => RankRule::Diagonal(1e-11),
        _ => RankRule::Fixed(fixed.min(qr_pivoted(a, &never).unwrap().rank(RankRule::Diagonal(1e-60)).unwrap().rank)),
    }
}
#[test]
fn ordinary_matrices() {
    // every output that `everything` names, by the checker, on many small matrices with nothing extreme in them. (ORDINARY=seed,count for more.)
    let v = std::env::var("ORDINARY").unwrap_or_default();
    let mut o = v.split(',').filter_map(|x| x.parse::<u64>().ok());
    let (seed, times) = (o.next().unwrap_or(41), o.next().unwrap_or(if full() { 3000 } else { 1200 }));
    let mut g = Rng(seed);
    for t in 0..times {
        let (mm, n) = if t % 50 == 0 { (1 + g.below(45), 1 + g.below(45)) } else { (1 + g.below(9), 1 + g.below(9)) };
        let (which, fixed) = (g.below(4), g.below(mm.min(n) + 1));
        if t % 3 == 0 {
            let a = ordinary::<Z>(&mut g, mm, n);
            everything(&a, rule(&a, which, fixed), t);
        } else {
            let a = ordinary::<f64>(&mut g, mm, n);
            everything(&a, rule(&a, which, fixed), t);
        }
    }
}
#[test]
fn constant_matrices_at_any_scale() {
    // after the first column all is rounding error, and its rounding errors, down to 2^-1074 of the scaled column
    for (mm, n) in [(300, 150), (400, 300), (129, 65), (65, 129), (17, 9)] {
        for (re, im) in [(1.0, 1.0), (1e-3, 1.0), (0.7, -0.3), (0.1, 0.0)] {
            for e in [0, 900, 999, 1001, 1010, 1019, -690, -720, -1000] {
                if mm == 400 && ![900, 1001].contains(&e) || !full() && mm.min(n) > 17 && (mm.max(n) > 129 || ![0, 1001, -720].contains(&e) || re == 1.0) {
                    continue;
                }
                let z = Z::new(two(re, e), two(im, e));
                let f = right(&mat(mm, n, |_, _| z), &format!("{mm} x {n}, ({re}, {im}) 2^{e}"));
                assert!(ck::orthogonality(&m(&f.q(mm.min(n), &never).unwrap())) < tol(mm, n));
                assert_eq!(f.rank(RankRule::default_for(mm, n)).unwrap().rank, 1);
            }
        }
    }
    // and low rank, with rounding errors in what remains
    let mut g = Rng(8);
    for t in 0..if full() { 60 } else { 20 } {
        let (mm, n, k) = (20 + g.below(100), 20 + g.below(100), 1 + g.below(4));
        let (l, u): (Mat<Z>, Mat<Z>) = (random(&mut g, mm, k), random(&mut g, k, n));
        let s = two(1.0, [0, 1005, -650, 700][t % 4]);
        right(&mat(mm, n, |i, j| (0..k).fold(Z::default(), |x, p| x + l.get(i, p).unwrap() * u.get(p, j).unwrap()).scale(s)), &format!("{t}"));
    }
    // R's entries that are exact and tiny stay
    for x in [1e-200, 1e-300, 1e-310, 5e-324, two(1.0, -601), two(1.0, -1022)] {
        for y in [3.0, 0.0] {
            let a = Mat::from_row_major(3, 3, &[1.0, 1.0, 1.0, 0.0, x, y * x, 0.0, 0.0, x]).unwrap();
            let f = qr_pivoted(&a, &never).unwrap();
            let d = f.r(3).unwrap().get(2, 2).unwrap().abs();
            let want = if y == 0.0 { x } else { x / 10f64.sqrt() };
            // (5e-324 / sqrt(10) is no double but 0)
            assert_eq!(f.rank(RankRule::Diagonal(0.0)).unwrap().rank, if want == 0.0 { 2 } else { 3 }, "{x:e}");
            assert!((d - want).abs() <= 1e-15 * want + 5e-324, "{x:e}: {d:e}, right {want:e}");
        }
    }
}
#[test]
fn ties_need_better_norms() {
    // MATLAB's rule: the first of the columns whose norms agree to 1e-12. Layers again, by the rule with that slack.
    let mut g = Rng(3);
    for t in 0..if full() { 6000 } else { 2000 } {
        let (mm, n, c) = (4 + g.below(6), 4 + g.below(9), 2 + g.below(3));
        let a = layers::<f64>(&mut g, mm, n, c, 0.5, 6.0);
        let f = matlab_qr(&a, true, &never).unwrap();
        ck::pivots(&m(&f.r), 1e-6, 0.0).unwrap_or_else(|e| panic!("{t}: {e}"));
    }
}
