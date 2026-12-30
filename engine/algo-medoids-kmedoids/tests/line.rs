//! The line and the distances, judged by check/.
#[path = "util/judge.rs"]
mod judge;
mod util;
use judge::*;
use kmedoids::*;
use kmedoids_check as ck;
use util::*;

fn one(x: &Data, w: Option<&Data>, k: usize) {
    let c = line(x.v(), w.map(|w| w.v()), k, &mut never()).unwrap();
    assert_eq!(ck::line(&x.c(), w.map(|w| w.c()).as_deref(), k, &claim(&c)), Ok(()), "k = {k}, {x:?} {w:?}");
}

#[test]
fn small_lines() {
    let mut r = Rng(11);
    for t in 0..2500 {
        let n = 1 + r.below(12);
        let kind = r.below(6);
        let f = |r: &mut Rng| match kind {
            0 => r.unit() - 0.5,
            1 => r.below(9) as f64 / 10.0 - 0.4,
            2 => f64::from_bits(r.next() << 11 >> 2) * if r.below(2) == 0 { -1.0 } else { 1.0 },
            3 => 1.7e12 + r.below(5) as f64,
            4 => [0.0, -0.0, 5e-324, -5e-324, f64::MAX, -f64::MAX][r.below(6)],
            _ => r.below(4) as f64 - 1.0,
        };
        let x = if t % 4 == 0 { Data::I((0..n).map(|_| if t % 8 == 0 { r.below(7) as i64 - 3 } else { [i64::MIN, i64::MAX, 0, -1][r.below(4)] }).collect()) } else { Data::F((0..n).map(|_| f(&mut r)).collect()) };
        let w = if t % 3 == 0 { Data::I((0..n).map(|_| r.below(4) as i64).collect()) } else { Data::F((0..n).map(|_| if kind == 2 { f64::from_bits(r.next() << 11 >> 2) } else { r.unit() }).collect()) };
        one(&x, (t % 2 == 0).then_some(&w), 1 + r.below(n));
    }
}

#[test]
fn longer_lines() {
    let mut r = Rng(12);
    for t in 0..60 {
        let n = 30 + r.below(30);
        let x = Data::F((0..n).map(|_| if t % 2 == 0 { (r.unit() * 60.0).floor() } else { r.unit() * r.unit() }).collect());
        let w = Data::F((0..n).map(|_| r.unit()).collect());
        one(&x, (t % 3 == 0).then_some(&w), 1 + r.below(12));
    }
}

/// The same TD as the exact search on the matrix, where the differences are exact.
#[test]
fn line_and_matrix() {
    let mut r = Rng(13);
    for _ in 0..200 {
        let n = 1 + r.below(12);
        let x: Vec<i64> = (0..n).map(|_| r.below(30) as i64).collect();
        let d: Vec<i64> = x.iter().flat_map(|a| x.iter().map(move |b| (a - b).abs())).collect();
        let k = 1 + r.below(n);
        let a = line(Values::Int(&x), None, k, &mut never()).unwrap();
        let b = Problem::new(Values::Int(&d), n, None, &mut never()).unwrap().exact(k, u64::MAX, &mut never()).unwrap();
        assert_eq!((a.td_int, a.td), (b.td_int, b.td));
    }
}

#[test]
fn all_metrics() {
    let mut r = Rng(14);
    for t in 0..1200 {
        let (n, d) = (1 + r.below(6), 1 + r.below(if t % 50 == 0 { 300 } else { 5 }));
        let size = [1.0, 1e-3, 1e150, 1e-150, 1e-165, 1e-310, 1e155, 1e300, 5e-324][r.below(9)];
        let shift = if size > 1e100 { 0.0 } else { [0.0, 1.0, 1.7e12][r.below(3)] };
        let x: Vec<f64> = (0..n * d).map(|_| (r.unit() - 0.5 + shift) * size * if t % 7 == 0 { (r.unit() * -40.0).exp() } else { 1.0 }).collect();
        for (m, c) in [(Metric::Euclidean, ck::Metric::Euclidean), (Metric::SquaredEuclidean, ck::Metric::SquaredEuclidean), (Metric::Manhattan, ck::Metric::Manhattan), (Metric::Chebyshev, ck::Metric::Chebyshev)] {
            match distances(&x, d, m, &mut never()) {
                Ok(o) => assert_eq!(ck::distances(&x, d, c, &o), Ok(()), "{m:?} {x:?}"),
                Err(e) => assert!(e == Error::Overflow && size > 1e100, "{e:?}"),
            }
        }
    }
    // whole numbers: no rounding, and equal distances are equal
    let x: Vec<f64> = (0..600).map(|_| r.below(1 << 24) as f64 - (1 << 23) as f64).collect();
    for m in [Metric::Euclidean, Metric::SquaredEuclidean, Metric::Manhattan, Metric::Chebyshev] {
        let o = distances(&x, 3, m, &mut never()).unwrap();
        for (p, v) in o.iter().enumerate() {
            let e = (0..3).map(|c| (x[p / 200 * 3 + c] as i64 - x[p % 200 * 3 + c] as i64).abs());
            let want = match m {
                Metric::Manhattan => e.sum::<i64>() as f64,
                Metric::Chebyshev => e.max().unwrap() as f64,
                Metric::SquaredEuclidean => e.map(|e| e * e).sum::<i64>() as f64,
                Metric::Euclidean => (e.map(|e| e * e).sum::<i64>() as f64).sqrt(),
            };
            assert_eq!(*v, want);
        }
    }
}
