//! The pack's results on seeded inputs, judged by the checker, and broken results that it must refuse.

use linkage::{correlation as correlation_of, *};
use linkage_check::*;

const ALL: [(Method, How); 7] = [
    (Method::Single, How::Single),
    (Method::Complete, How::Complete),
    (Method::Average, How::Average),
    (Method::Weighted, How::Weighted),
    (Method::Centroid, How::Centroid),
    (Method::Median, How::Median),
    (Method::Ward, How::Ward),
];

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545_f491_4f6c_dd1d)
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() >> 33) as usize % n
    }
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
}

fn euclid(dim: usize, x: &[f64]) -> Vec<f64> {
    let n = x.len() / dim;
    let mut d = vec![];
    for i in 0..n {
        for j in i + 1..n {
            d.push((0..dim).map(|k| (x[i * dim + k] - x[j * dim + k]).powi(2)).sum::<f64>().sqrt());
        }
    }
    d
}

const KINDS: usize = 8;
fn distances(r: &mut Rng, kind: usize, n: usize) -> Vec<f64> {
    let m = n * (n - 1) / 2;
    let dim = 1 + r.below(4);
    match kind {
        0 => (0..m).map(|_| r.unit()).collect(),
        1 => (0..m).map(|_| (1 + r.below(5)) as f64).collect(),
        2 => (0..m).map(|_| r.below(3) as f64).collect(),
        3 => vec![[0.0, 0.1, 7.0][r.below(3)]; m],
        4 => euclid(dim, &(0..n * dim).map(|_| r.below(4) as f64).collect::<Vec<_>>()),
        5 => euclid(dim, &(0..n * dim).map(|_| r.unit()).collect::<Vec<_>>()),
        // clusters far apart
        6 => {
            let x: Vec<f64> = (0..n).flat_map(|i| [1e4 * (i % 3) as f64 + r.unit(), r.unit()]).collect();
            euclid(2, &x)
        }
        _ => {
            let f = 10f64.powi(r.below(590) as i32 - 295);
            (0..m).map(|_| r.unit() * f).collect()
        }
    }
}

fn go() -> impl FnMut() -> bool {
    || false
}

fn correlation(x: &[f64], y: &[f64]) -> Option<f64> {
    correlation_of(x, y, &mut go()).unwrap()
}

fn stats_column(s: &[Row]) -> Vec<f64> {
    s.iter().map(|r| r[3]).collect()
}

/// All results that belong to one tree.
fn judge_tree(r: &mut Rng, t: &Tree, d: &[f64]) {
    let n = t.points();
    let z = t.rows();
    verify_leaves(&z, &t.leaves()).unwrap();
    let c = t.cophenetic(&mut go()).unwrap();
    verify_cophenetic(&z, &c).unwrap();
    verify_correlation(&c, d, correlation(&c, d)).unwrap();
    let h = z[r.below(n - 1)][2];
    for cut in [h, h * 0.999, -1.0, f64::INFINITY] {
        verify_cut(&z, Cut::Distance(cut), &t.cut_distance(cut).unwrap()).unwrap();
    }
    for k in [1, 1 + r.below(n), 1 + r.below(n), n, n + 1] {
        verify_cut(&z, Cut::Count(k), &t.cut_count(k).unwrap()).unwrap();
        if k <= n {
            verify_cut(&z, Cut::LastMerges(k), &t.cut_last_merges(k).unwrap()).unwrap();
        }
    }
    for (formula, scipy) in [(Formula::Centered, false), (Formula::SciPy, true)] {
        let depth = [0, 1, 2, 3, 1 + r.below(6), n][r.below(6)];
        let s = t.inconsistent(depth, formula, &mut go()).unwrap();
        // the raw formula needs squares in the range of f64
        if !scipy || (1e-140..1e150).contains(&z[n - 2][2]) || z[n - 2][2] == 0.0 {
            verify_stats(&z, depth, scipy, &s).unwrap_or_else(|e| panic!("{formula:?} {depth}: {e}\n{z:?}"));
            let v = stats_column(&s);
            for cut in [v[r.below(n - 1)], 0.0, 0.5] {
                verify_cut(&z, Cut::Inconsistent(&v, cut), &t.cut_inconsistent(&s, cut).unwrap()).unwrap();
            }
        }
    }
}

#[test]
fn small_trees() {
    let mut r = Rng(1);
    for round in 0..6000 {
        let n = 2 + r.below(if round % 20 == 0 { 50 } else { 14 });
        let kind = round % KINDS;
        let d = distances(&mut r, kind, n);
        for (m, how) in ALL {
            let t = linkage(n, d.clone(), m, &mut go()).unwrap();
            let z = t.rows();
            let context = |e: String| -> () { panic!("round {round} {how:?}: {e}\n{d:?}\n{z:?}") };
            verify_merges(n, &d, how, &z).unwrap_or_else(context);
            verify_heights_by_pairs(n, &d, how, &z).unwrap_or_else(|e| {
                // squares of the raw numbers must exist
                if kind != 7 {
                    context(e)
                }
            });
            // the tie rules, where no distance is rounded
            if [1, 2].contains(&kind) && n <= 14 && matches!(how, How::Single | How::Complete) {
                assert_eq!(z, by_rules(n, &d, how), "{how:?}");
            }
            if kind == 1 && n <= 14 && how == How::Weighted {
                assert_eq!(z, by_rules(n, &d, how), "{how:?}");
            }
            judge_tree(&mut r, &t, &d);
            if n <= 24 {
                let (o, sum) = t.optimal_order(&d, &mut go()).unwrap();
                verify_order(&z, &d, &o.rows(), sum, true).unwrap_or_else(context);
                judge_tree(&mut r, &o, &d);
                if n <= 9 {
                    let least = least_by_trying(&z, &d);
                    assert!((sum - least).abs() <= least * 1e-14, "{sum} {least}");
                }
            }
        }
    }
}

/// Trees that no linkage gives: children in any order, heights that go up and down.
#[test]
fn arbitrary_trees() {
    let mut r = Rng(2);
    for _ in 0..20_000 {
        let n = 2 + r.below(20);
        let mut open: Vec<(usize, f64)> = (0..n).map(|i| (i, 1.0)).collect();
        let mut z: Vec<Row> = vec![];
        for t in 0..n - 1 {
            let at = r.below(open.len());
            let a = open.swap_remove(at);
            let at = r.below(open.len());
            let b = open.swap_remove(at);
            z.push([a.0 as f64, b.0 as f64, [r.below(5) as f64, r.unit()][r.below(2)], a.1 + b.1]);
            open.push((n + t, a.1 + b.1));
        }
        verify_form(n, &z).unwrap();
        let t = Tree::from_rows(&z).unwrap();
        assert_eq!(t.rows(), z);
        let d = distances(&mut r, 0, n);
        judge_tree(&mut r, &t, &d);
        let (o, sum) = t.optimal_order(&d, &mut go()).unwrap();
        verify_order(&z, &d, &o.rows(), sum, true).unwrap();
    }
}

/// Points and matrices give the same clustering.
#[test]
fn points() {
    let mut r = Rng(3);
    for round in 0..3000 {
        let (n, dim) = (2 + r.below(30), 1 + r.below(6));
        let x: Vec<f64> = (0..n * dim).map(|_| if round % 2 == 0 { r.unit() } else { r.below(5) as f64 }).collect();
        for (m, how) in ALL {
            let t = linkage_points(dim, &x, m, &mut go()).unwrap();
            verify_merges(n, &euclid(dim, &x), how, &t.rows()).unwrap();
            let d = euclid(dim, &x);
            assert_eq!(t, linkage(n, d, m, &mut go()).unwrap());
        }
        // ward: the squares of the heights are twice the total sum of squares
        let z = linkage_points(dim, &x, Method::Ward, &mut go()).unwrap().rows();
        let total: f64 = (0..dim)
            .map(|k| {
                let mean = (0..n).map(|i| x[i * dim + k]).sum::<f64>() / n as f64;
                (0..n).map(|i| (x[i * dim + k] - mean).powi(2)).sum::<f64>()
            })
            .sum();
        let half: f64 = z.iter().map(|r| r[2] * r[2] / 2.0).sum();
        assert!((half - total).abs() <= 1e-12 * total);
    }
}

/// Larger inputs, n = 1500, and the leaf order at n = 60 against the slow recursion.
#[test]
fn large() {
    let mut r = Rng(4);
    for kind in [0, 2, 5, 6] {
        let n = 1500;
        let d = distances(&mut r, kind, n);
        for (m, how) in ALL {
            let t = linkage(n, d.clone(), m, &mut go()).unwrap();
            verify_merges(n, &d, how, &t.rows()).unwrap_or_else(|e| panic!("{kind} {how:?}: {e}"));
            verify_cophenetic(&t.rows(), &t.cophenetic(&mut go()).unwrap()).unwrap();
            let k = 1 + r.below(n);
            verify_cut(&t.rows(), Cut::Count(k), &t.cut_count(k).unwrap()).unwrap();
            verify_cut(&t.rows(), Cut::LastMerges(k), &t.cut_last_merges(k).unwrap()).unwrap();
            let s = t.inconsistent(4, Formula::Centered, &mut go()).unwrap();
            verify_stats(&t.rows(), 4, false, &s).unwrap();
            let (o, sum) = t.optimal_order(&d, &mut go()).unwrap();
            verify_order(&t.rows(), &d, &o.rows(), sum, false).unwrap();
        }
    }
    let d = distances(&mut r, 5, 60);
    let t = linkage(60, d.clone(), Method::Average, &mut go()).unwrap();
    let (o, sum) = t.optimal_order(&d, &mut go()).unwrap();
    verify_order(&t.rows(), &d, &o.rows(), sum, true).unwrap();
}

/// 20000 points. Several GB of memory; run it with --release.
#[test]
#[ignore]
fn largest() {
    let mut r = Rng(5);
    let n = 20_000;
    let x: Vec<f64> = (0..3 * n).map(|_| r.unit()).collect();
    for (m, how) in ALL {
        let t = linkage_points(3, &x, m, &mut go()).unwrap();
        verify_merges(n, &euclid(3, &x), how, &t.rows()).unwrap_or_else(|e| panic!("{how:?}: {e}"));
    }
}

#[test]
fn broken_results_are_refused() {
    let mut r = Rng(6);
    let n = 12;
    let d = distances(&mut r, 5, n);
    for (m, how) in ALL {
        let z = linkage(n, d.clone(), m, &mut go()).unwrap().rows();
        let refuse = |what: &str, f: &dyn Fn(&mut Vec<Row>)| {
            let mut y = z.clone();
            f(&mut y);
            assert!(verify_merges(n, &d, how, &y).is_err(), "{how:?} {what}");
        };
        refuse("size", &|y| y[5][3] += 1.0);
        refuse("sizes exchanged", &|y| {
            let last = y[10][3];
            y[10][3] = y[0][3];
            y[0][3] = last;
        });
        refuse("height", &|y| y[4][2] *= 1.0 + 1e-9);
        refuse("last height", &|y| y[10][2] *= 1.0 + 1e-9);
        refuse("cycle", &|y| y[4][0] = (n + 4) as f64);
        refuse("id twice", &|y| y[4][0] = y[3][0]);
        refuse("missing row", &|y| {
            y.pop();
        });
        refuse("fraction", &|y| y[0][0] += 0.5);
        refuse("nan", &|y| y[0][2] = f64::NAN);
        // another method's tree, right in form
        for (other, _) in ALL {
            let y = linkage(n, d.clone(), other, &mut go()).unwrap().rows();
            assert_eq!(verify_merges(n, &d, how, &y).is_ok(), y == z, "{how:?} {other:?}");
        }
    }
    // a merge that is not of minimum distance, with the right height: 0-1 is closer than 2-3
    let d = [1.0, 9.0, 9.0, 9.0, 9.0, 2.0];
    let z = [[2.0, 3.0, 2.0, 2.0], [0.0, 1.0, 1.0, 2.0], [4.0, 5.0, 9.0, 4.0]];
    for (_, how) in ALL {
        assert!(verify_merges(4, &d, how, &z).is_err());
    }

    let d = distances(&mut r, 5, n);
    let t = linkage(n, d.clone(), Method::Average, &mut go()).unwrap();
    let z = t.rows();
    // cuts: another threshold, count or labelling
    for cut in [Cut::Distance(z[6][2]), Cut::Count(4), Cut::LastMerges(4)] {
        let good = match cut {
            Cut::Distance(h) => t.cut_distance(h),
            Cut::Count(k) => t.cut_count(k),
            _ => t.cut_last_merges(4),
        }
        .unwrap();
        verify_cut(&z, cut, &good).unwrap();
        let mut bad = good.clone();
        bad[3] = bad[3] % 4 + 1;
        assert!(verify_cut(&z, cut, &bad).is_err());
        let most = *good.iter().max().unwrap();
        let turned: Vec<usize> = good.iter().map(|l| most + good.iter().min().unwrap() - l).collect();
        assert!(verify_cut(&z, cut, &turned).is_err());
        assert!(verify_cut(&z, cut, &good[1..]).is_err());
    }
    assert!(verify_cut(&z, Cut::Distance(z[6][2]), &t.cut_distance(z[5][2]).unwrap()).is_err());
    assert!(verify_cut(&z, Cut::Count(4), &t.cut_count(5).unwrap()).is_err());
    // statistics: depth, divisor, sign, count, formula
    let s = t.inconsistent(3, Formula::Centered, &mut go()).unwrap();
    let v = stats_column(&s);
    let good = t.cut_inconsistent(&s, v[9]).unwrap();
    verify_cut(&z, Cut::Inconsistent(&v, v[9]), &good).unwrap();
    assert!(verify_cut(&z, Cut::Inconsistent(&v, -1.0), &good).is_err());
    assert!(verify_stats(&z, 2, false, &s).is_err());
    let wrong: [fn(&mut Row); 6] = [
        |x| x[0] *= 1.0 + 1e-9,
        |x| x[1] *= 0.99,
        |x| x[2] += 1.0,
        |x| x[3] = -x[3],
        |x| x[1] = 0.0,
        // the other root of the variance: consistent with itself
        |x| (x[1], x[3]) = (-x[1], -x[3]),
    ];
    for f in wrong {
        let mut b = s.clone();
        f(&mut b[10]);
        assert!(verify_stats(&z, 3, false, &b).is_err());
        assert!(verify_stats(&z, 3, true, &b).is_err());
    }
    // cophenetic distances and correlation
    let c = t.cophenetic(&mut go()).unwrap();
    let mut b = c.clone();
    b.swap(0, 40);
    assert!(c == b || verify_cophenetic(&z, &b).is_err());
    assert!(verify_cophenetic(&z, &d).is_err());
    let k = correlation(&c, &d).unwrap();
    assert!(verify_correlation(&c, &d, Some(k * k)).is_err());
    assert!(verify_correlation(&c, &d, None).is_err());
    // slightly wrong
    for f in [1.0 - 1e-9, 1.0 + 1e-9, 0.999, 1.001] {
        assert!(verify_correlation(&c, &d, Some(k * f)).is_err(), "{f}");
    }
    assert!(verify_correlation(&vec![1.0; 66], &d, Some(0.0)).is_err());
    // leaves and leaf order
    let mut b = t.leaves();
    b.swap(2, 3);
    assert!(verify_leaves(&z, &b).is_err());
    let (o, sum) = t.optimal_order(&d, &mut go()).unwrap();
    verify_order(&z, &d, &o.rows(), sum, true).unwrap();
    assert!(verify_order(&z, &d, &o.rows(), sum * 1.001, true).is_err());
    let s = square(n, &d);
    let length = |t: &Tree| t.leaves().windows(2).map(|p| s[p[0] * n + p[1]]).sum::<f64>();
    assert!(verify_order(&z, &d, &z, length(&t), true).is_err());
    let mut b = o.rows();
    let (p, q) = (b[0][0], b[1][0]);
    (b[0][0], b[1][0]) = (q, p);
    assert!(verify_order(&z, &d, &b, sum, true).is_err());
}

/// Wrong outputs that earlier versions of the checker let pass: NaN, small heights beside large ones, infinite input.
#[test]
fn nan_and_small_numbers_are_refused() {
    let nan = f64::NAN;
    let z = [[0.0, 1.0, 1.0, 2.0], [2.0, 3.0, 1.5, 2.0], [4.0, 5.0, 3.0, 4.0]];
    let d = [1.0, 3.0, 4.0, 2.0, 4.0, 1.5];
    let t = Tree::from_rows(&z).unwrap();
    // the leaf order
    let (o, sum) = t.optimal_order(&d, &mut go()).unwrap();
    for minimum in [true, false] {
        verify_order(&z, &d, &o.rows(), sum, minimum).unwrap();
        for wrong in [nan, f64::INFINITY, -sum, 0.0] {
            assert!(verify_order(&z, &d, &o.rows(), wrong, minimum).is_err(), "{wrong}");
        }
    }
    // a sum beyond the largest number is infinite, a tiny one exact
    for f in [f64::MAX / 4.0, 5e-324] {
        let d = d.map(|x| x * f);
        let (o, sum) = t.optimal_order(&d, &mut go()).unwrap();
        assert_eq!(sum.is_infinite(), f > 1.0);
        verify_order(&z, &d, &o.rows(), sum, true).unwrap();
        for wrong in [nan, f64::MAX, 0.0] {
            assert!(verify_order(&z, &d, &o.rows(), wrong, true).is_err(), "{wrong}");
        }
    }
    // two points: nothing is rounded, so a distance of the largest number is not infinite
    let pair = [[0.0, 1.0, 1.0, 2.0]];
    verify_order(&pair, &[f64::MAX], &pair, f64::MAX, true).unwrap();
    assert!(verify_order(&pair, &[f64::MAX], &pair, f64::INFINITY, true).is_err());
    // the correlation
    let c = t.cophenetic(&mut go()).unwrap();
    let k = correlation(&c, &d);
    verify_correlation(&c, &d, k).unwrap();
    for wrong in [Some(nan), Some(f64::INFINITY), None] {
        assert!(verify_correlation(&c, &d, wrong).is_err(), "{wrong:?}");
    }
    for entry in [f64::INFINITY, nan] {
        let mut e = d;
        e[0] = entry;
        verify_correlation(&c, &e, correlation(&c, &e)).unwrap();
        verify_correlation(&e, &c, correlation(&e, &c)).unwrap();
        for wrong in [Some(0.3), Some(nan)] {
            assert!(verify_correlation(&c, &e, wrong).is_err());
            assert!(verify_correlation(&e, &c, wrong).is_err());
        }
    }
    // the statistics: every field of rows with one height, equal heights and different heights, in both formulas
    let equal = [[0.0, 1.0, 0.7, 2.0], [2.0, 3.0, 0.7, 2.0], [4.0, 5.0, 0.7, 4.0]];
    let close = [[0.0, 1.0, 1.0, 2.0], [2.0, 3.0, 1.0 + 1e-15, 2.0], [4.0, 5.0, 1.0 + 1e-14, 4.0]];
    for z in [z, equal, close] {
        let t = Tree::from_rows(&z).unwrap();
        for (formula, scipy) in [(Formula::Centered, false), (Formula::SciPy, true)] {
            let s = t.inconsistent(2, formula, &mut go()).unwrap();
            verify_stats(&z, 2, scipy, &s).unwrap();
            for row in 0..3 {
                for column in 0..4 {
                    for wrong in [nan, f64::INFINITY, 77.0, -1.0] {
                        let mut b = s.clone();
                        b[row][column] = wrong;
                        assert!(verify_stats(&z, 2, scipy, &b).is_err(), "{scipy} {row} {column} {wrong} {z:?}");
                    }
                }
            }
        }
    }
    // small heights beside large ones, over the whole range of distances
    for (small, large) in [(1e-160, 1.0), (1e-200, 1e100), (1e-300, 1e300), (1e-305, 1e-305), (1e-320, 1e-300)] {
        for (m, how) in ALL {
            let mut d = [large; 6];
            d[0] = small;
            let z = linkage(4, d.to_vec(), m, &mut go()).unwrap().rows();
            verify_merges(4, &d, how, &z).unwrap_or_else(|e| panic!("{how:?} {small} {large}: {e}"));
            for f in [0.0, 0.99, 1.01, 2.0] {
                let mut b = z.clone();
                b[0][2] *= f;
                assert!(verify_merges(4, &d, how, &b).is_err(), "{how:?} {small} {large} {f}");
            }
            for wrong in [nan, f64::INFINITY] {
                for row in 0..3 {
                    let mut b = z.clone();
                    b[row][2] = wrong;
                    assert!(verify_merges(4, &d, how, &b).is_err());
                    assert!(verify_heights_by_pairs(4, &d, how, &b).is_err());
                }
            }
        }
    }
}

/// The tie rule of the leaf order, on small integers, for trees of any shape.
#[test]
fn ties_of_the_leaf_order() {
    let mut r = Rng(13);
    let mut other = 0;
    for _ in 0..4000 {
        let n = 2 + r.below(7);
        let d: Vec<f64> = (0..n * (n - 1) / 2).map(|_| r.below(4) as f64).collect();
        let z = linkage(n, d.clone(), ALL[r.below(4)].0, &mut go()).unwrap();
        let (o, sum) = z.optimal_order(&d, &mut go()).unwrap();
        verify_order_ties(&z.rows(), &d, &o.rows()).unwrap();
        // the best order of the exchanged tree has the same sum, but another place among the ties
        let mut turned = z.rows();
        turned.iter_mut().for_each(|r| r.swap(0, 1));
        let (p, same) = Tree::from_rows(&turned).unwrap().optimal_order(&d, &mut go()).unwrap();
        assert_eq!(sum, same);
        if p.leaves() != o.leaves() && p.leaves().into_iter().rev().ne(o.leaves()) {
            verify_order(&z.rows(), &d, &p.rows(), sum, true).unwrap();
            assert!(verify_order_ties(&z.rows(), &d, &p.rows()).is_err());
            other += 1;
        }
    }
    assert!(other > 200, "{other}");
}

/// Equal and nearly equal points far from the origin, and clusters with tiny and huge distances, against the exact distances.
#[test]
fn far_points() {
    let mut r = Rng(14);
    for round in 0..3000 {
        let n = 2 + r.below(7);
        // steps of 2^low beside coordinates of 0 or 2^high: every distance is one or the other, up to rounding
        let (low, high) = (-1060 + r.below(1000) as i32, 400 + r.below(599) as i32);
        let far: Vec<bool> = (0..n).map(|_| r.below(2) == 0).collect();
        let step: Vec<i64> = (0..n).map(|_| r.below(if round % 2 == 0 { 1 } else { 3 }) as i64).collect();
        let x: Vec<f64> = (0..n)
            .flat_map(|i| [if far[i] { 2f64.powi(high) } else { 0.0 }, step[i] as f64 * 2f64.powi(low)])
            .collect();
        let mut d = vec![];
        for i in 0..n {
            for j in i + 1..n {
                let near = (step[i] - step[j]).abs() as f64 * 2f64.powi(low);
                d.push(if far[i] != far[j] { 2f64.powi(high) } else { near });
            }
        }
        for (m, how) in ALL {
            let t = linkage_points(2, &x, m, &mut go()).unwrap_or_else(|e| panic!("{how:?} {e:?} {x:?}"));
            assert_eq!(t, linkage(n, d.clone(), m, &mut go()).unwrap(), "{how:?} {x:?}");
            verify_merges(n, &d, how, &t.rows()).unwrap();
        }
    }
}

/// Right trees of distances with exponents all over the range pass.
#[test]
fn mixed_exponents() {
    let mut r = Rng(12);
    for _ in 0..4000 {
        let n = 2 + r.below(12);
        let low = -1070 + r.below(1500) as i32;
        let d: Vec<f64> = (0..n * (n - 1) / 2)
            .map(|_| (1.0 + r.unit()) * 2f64.powi(low + r.below(500) as i32) * [0.0, 1.0][usize::from(r.below(9) > 0)])
            .collect();
        for (m, how) in ALL {
            let z = linkage(n, d.clone(), m, &mut go()).unwrap().rows();
            verify_merges(n, &d, how, &z).unwrap_or_else(|e| panic!("{how:?}: {e}\n{d:?}\n{z:?}"));
        }
    }
}

/// The checker's own two ways of computing an optimum agree, and ties by the rules differ from other rules.
#[test]
fn rules_are_specific() {
    let mut r = Rng(7);
    let mut other = 0;
    for _ in 0..500 {
        let n = 3 + r.below(8);
        let d = distances(&mut r, 1, n);
        let z = linkage(n, d.clone(), Method::Complete, &mut go()).unwrap().rows();
        // the same distances with the points in reverse order, mapped back, is a valid tree by another tie rule
        let s = square(n, &d);
        let mut e = vec![];
        for i in (0..n).rev() {
            for j in (0..i).rev() {
                e.push(s[i * n + j]);
            }
        }
        let y = linkage(n, e, Method::Complete, &mut go()).unwrap().rows();
        let y: Vec<Row> = y
            .iter()
            .map(|r| {
                let f = |x: f64| if x < n as f64 { n as f64 - 1.0 - x } else { x };
                [f(r[0]).min(f(r[1])), f(r[0]).max(f(r[1])), r[2], r[3]]
            })
            .collect();
        verify_merges(n, &d, How::Complete, &y).unwrap();
        other += usize::from(y != z);
    }
    assert!(other > 100, "{other}");
}
