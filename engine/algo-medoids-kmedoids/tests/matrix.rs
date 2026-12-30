//! Every function on matrices, judged by check/ (exact arithmetic, sums from the definition).
#[path = "util/judge.rs"]
mod judge;
mod util;
use judge::*;
use kmedoids::*;
use util::*;

fn zero_diagonal<T: Default + Copy>(n: usize, mut f: impl FnMut(usize, usize) -> T, symmetric: bool) -> Vec<T> {
    let mut d = vec![T::default(); n * n];
    for i in 0..n {
        for j in 0..n {
            if i != j {
                d[i * n + j] = if symmetric && j < i { d[j * n + i] } else { f(i, j) };
            }
        }
    }
    d
}

#[test]
fn integers_full_of_ties() {
    let mut r = Rng(1);
    for t in 0..700 {
        let n = 1 + r.below(12);
        let top = [1, 2, 3, 9, 1000][r.below(5)];
        let d = Data::I(zero_diagonal(n, |_, _| r.below(top + 1) as i64, t % 3 != 0));
        let w = Data::I((0..n).map(|_| r.below(4) as i64).collect());
        everything(n, &d, (t % 2 == 0).then_some(&w), &mut r, "integers");
    }
}

#[test]
fn doubles() {
    let mut r = Rng(2);
    for t in 0..700 {
        let n = 1 + r.below(12);
        let sizes = [1.0, 1e300, 1e-320, 1e-160, 1.7e12];
        let size = sizes[r.below(5)];
        let kind = r.below(4);
        let f = |r: &mut Rng| match kind {
            0 => r.unit() * size,
            // decimals: 0.1 + 0.2 and 0.3 are different numbers here
            1 => r.below(7) as f64 / 10.0,
            // the whole range of doubles in one matrix
            2 => f64::from_bits(r.next() << 11 >> 2),
            _ => size + r.below(3) as f64 * (size * f64::EPSILON),
        };
        let d = Data::F(zero_diagonal(n, |_, _| f(&mut r), t % 3 != 0));
        let kind = r.below(4);
        let w = Data::F(
            (0..n)
                .map(|_| match kind {
                    0 => r.unit(),
                    1 => r.below(4) as f64 / 10.0,
                    2 => f64::from_bits(r.next() << 11 >> 2),
                    _ => 0.0,
                })
                .collect(),
        );
        everything(n, &d, (t % 2 == 0).then_some(&w), &mut r, "doubles");
    }
}

#[test]
fn large_integers() {
    let mut r = Rng(3);
    for t in 0..150 {
        let n = 1 + r.below(9);
        let d = Data::I(zero_diagonal(n, |_, _| i64::MAX - r.below(3) as i64 * (t % 5), t % 2 == 0));
        let w = Data::I((0..n).map(|_| i64::MAX - r.below(2) as i64).collect());
        everything(n, &d, [None, Some(&w)][r.below(2)], &mut r, "large integers");
    }
}

/// Bigger matrices, points with offsets of dates in ms, and the four metrics. In four tests, which run side by side.
#[test]
fn points_0() {
    points(4, 0.0);
}
#[test]
fn points_1e7() {
    points(8, 1e7);
}
#[test]
fn points_dates() {
    points(9, 1.7e12);
}
#[test]
fn points_0_again() {
    points(10, 0.0);
}
fn points(seed: u64, offset: f64) {
    let mut r = Rng(seed);
    for _ in 0..6 {
        let (n, dim) = (20 + r.below(25), 1 + r.below(3));
        let scale = [1.0, 1e-3, 100.0, 1e9][r.below(4)];
        let x: Vec<f64> = (0..n * dim).map(|q| offset + (r.unit() + r.below(3) as f64 * 4.0) * if q % dim == 1 { scale } else { 1.0 }).collect();
        for m in [Metric::Euclidean, Metric::SquaredEuclidean, Metric::Manhattan, Metric::Chebyshev] {
            let d = Data::F(distances(&x, dim, m, &mut never()).unwrap());
            everything(n, &d, None, &mut r, "points");
            // not symmetric: columns are read in blocks of 16
            if let (Data::F(mut d), Metric::Euclidean) = (d, m) {
                for (p, v) in d.iter_mut().enumerate() {
                    *v += if p / n < p % n { r.below(3) as f64 } else { 0.0 };
                }
                everything(n, &Data::F(d), None, &mut r, "one-way points");
            }
        }
    }
}

#[test]
fn exact_beyond_the_checker() {
    let mut r = Rng(5);
    for _ in 0..60 {
        let n = 10 + r.below(5);
        let k = 1 + r.below(n);
        let d = Data::I(zero_diagonal(n, |_, _| r.below(6) as i64, false));
        let p = Problem::new(d.v(), n, None, &mut never()).unwrap();
        let g = kmedoids_check::Input::matrix(n, &d.c(), None);
        let e = p.exact(k, u64::MAX, &mut never()).unwrap();
        assert_eq!(kmedoids_check::exact(&g, k, u64::MAX, &claim(&e)), Ok(()));
        let best = e.td_int.unwrap();
        for c in [p.pam(Start::Build(k), 99, &mut never()), p.faster_pam(Start::Build(k), 99, &mut never()), p.alternate(Start::Build(k), 99, &mut never())] {
            assert!(c.unwrap().td_int.unwrap() >= best);
        }
        // the limit: exactly as many nodes as it takes, no result with one less
        assert_eq!(p.exact(k, e.passes, &mut never()), Ok(e.clone()));
        assert_eq!(p.exact(k, e.passes - 1, &mut never()), Err(Error::NodeLimit));
    }
}

#[test]
fn weights_are_copies() {
    let mut r = Rng(6);
    for _ in 0..200 {
        let n = 2 + r.below(8);
        let d = zero_diagonal(n, |_, _| 1 + r.below(1000) as i64, true);
        let w: Vec<i64> = (0..n).map(|_| 1 + r.below(3) as i64).collect();
        let copy: Vec<usize> = (0..n).flat_map(|i| vec![i; w[i] as usize]).collect();
        let big: Vec<i64> = copy.iter().flat_map(|&i| copy.iter().map(move |&j| (i, j))).map(|(i, j)| d[i * n + j]).collect();
        let a = Problem::new(Values::Int(&d), n, Some(Values::Int(&w)), &mut never()).unwrap();
        let b = Problem::new(Values::Int(&big), copy.len(), None, &mut never()).unwrap();
        let k = 1 + r.below(n);
        let (a, b) = (a.exact(k, u64::MAX, &mut never()).unwrap(), b.exact(k, u64::MAX, &mut never()).unwrap());
        assert_eq!(a.td_int, b.td_int);
    }
}

#[test]
fn renamed_points() {
    let mut r = Rng(7);
    for _ in 0..200 {
        let n = 2 + r.below(20);
        // 50-bit random numbers: no ties in this run
        let d = zero_diagonal(n, |_, _| 1 + (r.next() >> 3) as i64, false);
        let q = r.subset(n, n);
        let e: Vec<i64> = (0..n * n).map(|p| d[q[p / n] * n + q[p % n]]).collect();
        let k = 1 + r.below(n);
        let run = |d: &[i64]| Problem::new(Values::Int(d), n, None, &mut never()).unwrap().fast_pam1(Start::Build(k), 999, &mut never()).unwrap();
        let (a, b) = (run(&d), run(&e));
        let mut m: Vec<usize> = b.medoids.iter().map(|&i| q[i]).collect();
        m.sort();
        assert_eq!((a.medoids, a.td_int, a.swaps.len()), (m, b.td_int, b.swaps.len()));
    }
}
