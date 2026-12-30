//! Cases worked out by hand, cases from the papers, special data. The bulk of the answers is checked by certificate in check/.
use tv::*;
mod common;
use common::{Rng, GO};

const ALL: usize = usize::MAX;

fn both(y: &[f64], p: Penalty) -> Line {
    let a = line(y, p, Method::String, Step::Exact, ALL, GO).unwrap();
    assert_eq!(a, line(y, p, Method::Condat, Step::Exact, ALL, GO).unwrap());
    a
}
fn same(y: &[f64], l: f64) -> Vec<f64> {
    both(y, Penalty::Same(l)).values(ALL, GO).unwrap()
}
fn picture(y: &[f64], r: usize, c: usize, l: f64) -> Vec<f64> {
    grid(y, [1, r, c], Near::Faces, GridPenalty::Same(l), Step::Exact, ALL, GO).unwrap().values(ALL, GO).unwrap()
}

#[test]
fn by_hand() {
    // two samples: each moves by l towards the other, until they meet
    assert_eq!(same(&[0.0, 10.0], 3.0), [3.0, 7.0]);
    assert_eq!(same(&[0.0, 10.0], 5.0), [5.0, 5.0]);
    assert_eq!(same(&[0.0, 10.0], 50.0), [5.0, 5.0]);
    // a peak loses 2 l, its neighbours at the ends gain l
    assert_eq!(same(&[0.0, 10.0, 0.0], 1.0), [1.0, 8.0, 1.0]);
    // the inside of a staircase stays
    assert_eq!(same(&[0.0, 1.0, 2.0, 3.0], 0.25), [0.25, 1.0, 2.0, 2.75]);
    assert_eq!(same(&[1.0, 2.0, 6.0], 1.0), [2.0, 2.0, 5.0]);
    assert_eq!(both(&[0.0, 4.0, 1.0], Penalty::Each(&[1.0, 0.5])).values(ALL, GO).unwrap(), [1.0, 2.5, 1.5]);
    // a pair without a penalty separates
    assert_eq!(both(&[1.0, 3.0, 5.0, 9.0], Penalty::Each(&[100.0, 0.0, 100.0])).values(ALL, GO).unwrap(), [2.0, 2.0, 7.0, 7.0]);
    // a third as value, rounded
    assert_eq!(same(&[0.0, 0.0, 1.0], 9.0), [1.0 / 3.0; 3]);
    let l = both(&[0.0, 0.0, 1.0], Penalty::Same(9.0));
    assert_eq!((l.pieces.len(), l.pieces[0], l.exponent), (1, Piece { end: 3, num: 1 }, 0));
    // one pixel in the middle of 3 x 3 loses 4 l, and each neighbour gains l
    assert_eq!(picture(&[0.0, 0.0, 0.0, 0.0, 9.0, 0.0, 0.0, 0.0, 0.0], 3, 3, 0.75), [0.375, 0.375, 0.375, 0.375, 6.0, 0.375, 0.375, 0.375, 0.375]);
    // a corner of 2 x 2: 4 loses 2 l; the others share it
    assert_eq!(picture(&[4.0, 0.0, 0.0, 0.0], 2, 2, 0.75), [2.5, 0.5, 0.5, 0.5]);
    let x = grid(&[4.0, 0.0, 0.0, 0.0], [1, 2, 2], Near::Corners, GridPenalty::Directions(&[0.75, 0.75, 0.0, 0.75]), Step::Exact, ALL, GO).unwrap();
    assert_eq!(x.values(ALL, GO).unwrap(), [2.5, 0.5, 0.5, 0.5]);
    let x = grid(&[4.0, 0.0, 0.0, 0.0], [1, 2, 2], Near::Corners, GridPenalty::Same(0.5), Step::Exact, ALL, GO).unwrap();
    assert_eq!(x.values(ALL, GO).unwrap(), [2.5, 0.5, 0.5, 0.5]);
}

/// Condat, Section II.A: slow for his method, and the answer is known.
#[test]
fn condats_ramp() {
    for n in [6usize, 50, 1000] {
        let q = ((n - 2) * (n - 3)) as f64; // all samples times q, to have integers
        let mut y: Vec<f64> = (1..=n).map(|k| 4.0 * (k as f64 - 2.0)).collect();
        y[0] = -2.0 * q;
        y[n - 1] = 4.0 * (n as f64 - 3.0) + 2.0 * q;
        let x = same(&y, q);
        assert_eq!((x[0], x[n - 1]), (y[0] + q, y[n - 1] - q));
        assert_eq!(x[1..n - 1], y[1..n - 1]);
    }
}

#[test]
fn joins_by_hand() {
    // 0 10 0: the peak meets both ends at l = 10/3
    let p = path(&[0.0, 10.0, 0.0], Step::Exact, ALL, GO).unwrap();
    assert_eq!((p.start, p.joins.len(), p.joined.clone()), (3, 1, vec![1, 1]));
    assert_eq!((p.penalty(0), p.joins[0].pieces), (Some(10.0 / 3.0), 1));
    // 0 1 2 3: the ends reach the inner ones at 1, then 1 1 2 2 meet at 1/2 * 2 + 1 = 2
    let p = path(&[0.0, 1.0, 2.0, 3.0], Step::Exact, ALL, GO).unwrap();
    assert_eq!(p.joins.iter().map(|j| j.pieces).collect::<Vec<_>>(), [2, 1]);
    assert_eq!((p.penalty(0), p.penalty(1), p.penalty(2)), (Some(1.0), Some(2.0), None));
    assert_eq!(p.joined, [1, 2, 1]);
    let p = path(&[5.0, 5.0, 5.0], Step::Exact, ALL, GO).unwrap();
    assert_eq!((p.start, p.joins.len(), p.joined), (1, 0, vec![0, 0]));
}

#[test]
fn few_samples() {
    for m in [Method::String, Method::Condat] {
        let run = |y: &[f64], p| line(y, p, m, Step::Exact, ALL, GO);
        assert_eq!(run(&[], Penalty::Same(1.0)).unwrap().values(ALL, GO).unwrap(), []);
        assert_eq!(run(&[], Penalty::Each(&[])).unwrap().values(ALL, GO).unwrap(), []);
        assert_eq!(run(&[0.1], Penalty::Same(1.0)).unwrap().values(ALL, GO).unwrap(), [0.1]);
        assert_eq!(run(&[0.1], Penalty::Each(&[])).unwrap().values(ALL, GO).unwrap(), [0.1]);
        assert_eq!(run(&[0.1], Penalty::Same(1e300)).unwrap().values(ALL, GO).unwrap(), [0.1]); // no pair, so no use for l
        assert_eq!(run(&[0.0, -0.0], Penalty::Same(1.0)).unwrap().values(ALL, GO).unwrap(), [0.0, 0.0]);
        assert_eq!(run(&[f64::MAX; 2], Penalty::Same(1.0e300)).unwrap().values(ALL, GO).unwrap(), [f64::MAX; 2]);
        assert_eq!(run(&[5e-324, 0.0, 0.0], Penalty::Same(0.0)).unwrap().values(ALL, GO).unwrap(), [5e-324, 0.0, 0.0]);
        assert_eq!(run(&[1.0], Penalty::Each(&[1.0])), Err(Error::Shape));
        assert_eq!(run(&[1.0, 2.0], Penalty::Each(&[])), Err(Error::Shape));
        assert_eq!(run(&[1.0, f64::NAN], Penalty::Same(1.0)), Err(Error::NotFinite));
        assert_eq!(run(&[1.0, f64::INFINITY], Penalty::Same(1.0)), Err(Error::NotFinite));
        assert_eq!(run(&[1.0, 2.0], Penalty::Same(f64::INFINITY)), Err(Error::NotFinite));
        assert_eq!(run(&[1.0, 2.0], Penalty::Same(-1e-300)), Err(Error::Negative));
        assert_eq!(run(&[1.0, 2.0], Penalty::Each(&[f64::NAN])), Err(Error::NotFinite));
        assert_eq!(run(&[1.0, 1e-300], Penalty::Same(1.0)), Err(Error::Range));
        for e in [-1075, 972, i32::MIN, i32::MAX] {
            assert_eq!(line(&[1.0, 2.0], Penalty::Same(1.0), m, Step::Power(e), ALL, GO), Err(Error::Range));
        }
    }
    let p = path(&[], Step::Exact, ALL, GO).unwrap();
    assert_eq!((p.start, p.joins.len(), p.joined.len()), (0, 0, 0));
    let p = path(&[3.0], Step::Exact, ALL, GO).unwrap();
    assert_eq!((p.start, p.joins.len(), p.joined.len()), (1, 0, 0));
    assert_eq!(path(&[f64::NAN], Step::Exact, ALL, GO), Err(Error::NotFinite));

    let big = usize::MAX;
    for dims in [[0, 5, 5], [1, 0, big], [1, big, 0], [0, big, big]] {
        for near in [Near::Faces, Near::Corners] {
            let g = grid(&[], dims, near, GridPenalty::Same(1.0), Step::Exact, ALL, GO).unwrap();
            assert_eq!(g.values(ALL, GO).unwrap(), []);
        }
    }
    // no samples: the other arguments are looked at all the same, by every function alike
    for (l, step, want) in [
        (1.0, Step::Power(972), Some(Error::Range)),
        (1.0, Step::Power(-1075), Some(Error::Range)),
        (1.0, Step::Power(i32::MAX), Some(Error::Range)),
        (f64::NAN, Step::Exact, Some(Error::NotFinite)),
        (f64::INFINITY, Step::Power(972), Some(Error::NotFinite)),
        (-1.0, Step::Power(972), Some(Error::Negative)),
        (1.0, Step::Power(971), None),
        (1.0, Step::Power(-1074), None),
        (1.0, Step::Fit, None),
    ] {
        for m in [Method::String, Method::Condat] {
            assert_eq!(line(&[], Penalty::Same(l), m, step, ALL, GO).err(), want);
        }
        for near in [Near::Faces, Near::Corners] {
            assert_eq!(grid(&[], [1, 0, 5], near, GridPenalty::Same(l), step, ALL, GO).err(), want);
        }
        if l == 1.0 {
            assert_eq!(path(&[], step, ALL, GO).err(), want);
        }
    }
    let run = |y: &[f64], dims, near, p| grid(y, dims, near, p, Step::Exact, ALL, GO).map(|g| g.values(ALL, GO).unwrap());
    let (f, c) = (Near::Faces, Near::Corners);
    assert_eq!(run(&[2.5], [1, 1, 1], f, GridPenalty::Same(1e300)).unwrap(), [2.5]);
    assert_eq!(run(&[2.5], [1, 1, 1], c, GridPenalty::Same(1.0)).unwrap(), [2.5]);
    assert_eq!(run(&[2.5, 1.5], [1, 2, 1], f, GridPenalty::Directions(&[1e300, 1.0])).unwrap(), [2.0, 2.0]);
    assert_eq!(run(&[2.5, 1.5], [1, 2, 1], c, GridPenalty::Same(0.25)).unwrap(), [2.25, 1.75]);
    assert_eq!(run(&[2.5, 1.5], [2, 1, 1], f, GridPenalty::Same(0.25)).unwrap(), [2.25, 1.75]);
    assert_eq!(run(&[2.5, 1.5], [2, 1, 1], c, GridPenalty::Same(1.0)), Err(Error::Shape));
    assert_eq!(run(&[2.5, 1.5], [1, 1, 3], f, GridPenalty::Same(1.0)), Err(Error::Shape));
    assert_eq!(run(&[2.5, 1.5], [big, big, big], f, GridPenalty::Same(1.0)), Err(Error::Shape));
    assert_eq!(run(&[2.5, 1.5], [1, 1, 2], f, GridPenalty::Directions(&[1.0])), Err(Error::Shape));
    assert_eq!(run(&[2.5, 1.5], [1, 1, 2], f, GridPenalty::Each(&[1.0; 2])), Err(Error::Shape));
    assert_eq!(run(&[2.5, 1.5], [1, 1, 2], f, GridPenalty::Each(&[1.0, f64::NAN, -1.0, f64::NAN])).unwrap(), [2.0; 2]);
    assert_eq!(run(&[2.5, 1.5], [1, 1, 2], f, GridPenalty::Each(&[-1.0; 4])), Err(Error::Negative));
    assert_eq!(run(&[2.5, 1.5], [1, 1, 2], f, GridPenalty::Same(-1.0)), Err(Error::Negative));
    assert_eq!(run(&[2.5, f64::NAN], [1, 1, 2], f, GridPenalty::Same(1.0)), Err(Error::NotFinite));
    assert_eq!(run(&[1e300, 1.0], [1, 1, 2], f, GridPenalty::Same(1.0)), Err(Error::Range));

    let run = |y: &[f64], r, c, l, t| isotropic(y, r, c, l, t, 100, ALL, GO);
    for (r, c) in [(0, 0), (0, big), (big, 0)] {
        let a = isotropic(&[], r, c, 1.0, 0.0, 9, ALL, GO);
        assert!(matches!(a, Ok(ref a) if a.x.is_empty() && a.reached) || a == Err(Error::Size), "{a:?}");
    }
    assert_eq!(run(&[1.0], 1, 1, 5.0, 0.0).unwrap().x, [1.0]);
    assert_eq!(run(&[0.0; 6], 2, 3, 5.0, 0.0).unwrap().gap, 0.0);
    assert_eq!(run(&[1.0], 1, 2, 1.0, 0.0), Err(Error::Shape));
    assert_eq!(run(&[1.0], 1, 1, f64::NAN, 0.0), Err(Error::NotFinite));
    assert_eq!(run(&[1.0], 1, 1, 1.0, f64::NAN), Err(Error::NotFinite));
    assert_eq!(run(&[1.0], 1, 1, -1.0, 0.0), Err(Error::Negative));
    assert_eq!(run(&[1.0], 1, 1, 1.0, -1.0), Err(Error::Negative));
    assert_eq!(run(&[f64::INFINITY], 1, 1, 1.0, 0.0), Err(Error::NotFinite));
    assert_eq!(run(&[1e130], 1, 1, 1.0, 0.0), Err(Error::Range));
    assert_eq!(run(&[1e-130], 1, 1, 1.0, 0.0), Err(Error::Range));
}

#[test]
fn isotropic_by_hand() {
    // the corner pixel at the top left of 2 x 2 moves along the diagonal: sqrt(2) |a - b| with b the three others
    // 1/2 (4 - a)^2 + 3/2 b^2 + sqrt(2) l (a - b): a = 4 - sqrt(2) l, b = sqrt(2) l / 3
    let (l, r) = (0.5, 2f64.sqrt());
    let a = isotropic(&[4.0, 0.0, 0.0, 0.0], 2, 2, l, 1e-20, 5000, ALL, GO).unwrap();
    // here p = -l (1, 1) / sqrt(2) at the corner; b must not split: a flow inside the three
    let want = [4.0 - r * l, r * l / 3.0, r * l / 3.0, r * l / 3.0];
    assert!(a.x.iter().zip(want).all(|(p, q)| (p - q).abs() < 1e-9), "{a:?}");
    // a large penalty: the mean, at once, with a bound near the rounding
    let y: Vec<f64> = (0..600).map(|k| (k * k % 101) as f64).collect();
    let mean = y.iter().sum::<f64>() / 600.0;
    for l in [1e4, 1e40, 1e300] {
        let a = isotropic(&y, 20, 30, l, 1e-9, 0, ALL, GO).unwrap();
        assert!(a.reached && a.rounds == 0 && a.distance < 1e-10 && a.x.iter().all(|x| (x - mean).abs() < 1e-12), "{l} {} {}", a.gap, a.distance);
    }
    // penalty 0, and one far below the samples: y
    assert_eq!(isotropic(&y, 20, 30, 0.0, 0.0, 9, ALL, GO).map(|a| (a.x, a.gap, a.reached)), Ok((y.clone(), 0.0, true)));
    let a = isotropic(&y, 20, 30, 1e-200, 1e-20, 9, ALL, GO).unwrap();
    assert!(a.x == y && a.reached && a.gap > 0.0);
    let a = isotropic(&y, 20, 30, 1.0, f64::INFINITY, 9, ALL, GO).unwrap();
    assert!(a.reached && a.rounds == 0 && a.gap.is_finite());
    // no rounds allowed: y with an honest bound
    let a = isotropic(&y, 20, 30, 1.0, 1e-9, 0, ALL, GO).unwrap();
    assert!(!a.reached && a.gap > 100.0 && a.rounds == 0);
}

/// The answer grows with every sample, and adding a constant to y adds it to x.
#[test]
fn order_and_shift() {
    let mut r = Rng(11);
    for _ in 0..60 {
        let y: Vec<f64> = (0..48).map(|_| (r.draw() % 64) as f64).collect();
        let z: Vec<f64> = y.iter().map(|v| v + (r.draw() % 3) as f64 * 2.0).collect();
        let shifted: Vec<f64> = y.iter().map(|v| v + 1024.0).collect();
        for run in [same, |y: &[f64], l| picture(y, 6, 8, l)] {
            let (a, b, c) = (run(&y, 2.5), run(&z, 2.5), run(&shifted, 2.5));
            assert!(a.iter().zip(&b).all(|(p, q)| p <= q));
            assert!(a.iter().zip(&c).all(|(p, q)| (p + 1024.0 - q).abs() < 1e-12));
        }
    }
}

/// Data over a wide range of sizes: refused as it is, rounded with `Fit`, and close as said.
#[test]
fn wide_data() {
    let mut r = Rng(12);
    let y: Vec<f64> = (0..5000).map(|k| (r.unit() - 0.5) * 10f64.powi(-(k % 60))).collect();
    let l = Penalty::Same(0.3);
    for m in [Method::String, Method::Condat] {
        assert_eq!(line(&y, l, m, Step::Exact, ALL, GO), Err(Error::Range));
        let a = line(&y, l, m, Step::Fit, ALL, GO).unwrap();
        assert!(a.moved > 0.0 && a.moved < 1e-20, "{}", a.moved);
        let b = line(&y, l, m, Step::Power(-60), ALL, GO).unwrap();
        assert!(a.values(ALL, GO).unwrap().iter().zip(b.values(ALL, GO).unwrap()).all(|(p, q)| (p - q).abs() <= a.moved + b.moved + 1e-15));
    }
    assert_eq!(path(&y, Step::Exact, ALL, GO), Err(Error::Range));
    assert!(path(&y, Step::Fit, ALL, GO).unwrap().rounded > 0.0);
    let g = grid(&y, [1, 50, 100], Near::Faces, GridPenalty::Same(0.3), Step::Fit, ALL, GO).unwrap();
    assert!(g.moved > 0.0 && g.moved < 1e-20);
    assert_eq!(grid(&y, [1, 50, 100], Near::Faces, GridPenalty::Same(0.3), Step::Exact, ALL, GO), Err(Error::Range));
    let big: Vec<f64> = y.iter().map(|v| v * 1e308).collect();
    assert!(line(&big, Penalty::Same(1e308), Method::String, Step::Fit, ALL, GO).is_ok());
}

/// The largest numbers that are let in, and the first that are not.
#[test]
fn at_the_range() {
    let p = |e: i32| 2f64.powi(e);
    for m in [Method::String, Method::Condat] {
        let run = |y: &[f64], l| line(y, Penalty::Same(l), m, Step::Exact, ALL, GO).map(|x| x.values(ALL, GO).unwrap());
        // 2 (max |R| + l) n < 2^127
        assert_eq!(run(&[p(124), 1.0], 1.0).unwrap(), [p(124), 2.0]);
        assert_eq!(run(&[p(122), -p(122), 1.0, p(121)], p(118)).unwrap()[..2], [p(122) - p(118), -p(122) + 2.0 * p(118)]);
        assert_eq!(run(&[p(125), 1.0], 1.0), Err(Error::Range));
        assert_eq!(run(&[p(124), 1.0], p(124)), Err(Error::Range));
        assert_eq!(run(&[p(124), p(124), -p(124), 1.0], p(1)), Err(Error::Range));
    }
    assert_eq!(path(&[p(124), 1.0], Step::Exact, ALL, GO).unwrap().penalty(0), Some(p(123)));
    assert_eq!(path(&[p(125), 1.0], Step::Exact, ALL, GO), Err(Error::Range));
    let run = |y: &[f64], l| grid(y, [1, 1, y.len()], Near::Faces, GridPenalty::Same(l), Step::Exact, ALL, GO).map(|x| x.values(ALL, GO).unwrap());
    // through the end of 64-bit numbers and to the end of 128-bit ones: 2 (2 y + 20 l) < 2^126
    for e in 54..=123 {
        assert_eq!(run(&[p(e), 1.0], 1.0).unwrap(), [p(e) - 1.0, 2.0]);
        assert_eq!(run(&[p(e), 1.0], p(e - 5)).unwrap(), [p(e) - p(e - 5), p(e - 5) + 1.0]);
    }
    assert_eq!(run(&[p(124), 1.0], 1.0), Err(Error::Range));
    assert_eq!(run(&[p(122), 1.0], p(122)), Err(Error::Range));
}

/// Rows longer than a block of 65536 pixels: the distance to the exact answer is within the bound.
#[test]
fn one_long_row() {
    let mut r = Rng(13);
    // something happens only where blocks meet, so a few rounds suffice and an error there is far above the bound
    let y: Vec<f64> = (0..140_000).map(|k| if (k + 20) % 65536 < 40 && k > 100 { r.unit() } else { 0.0 }).collect();
    let x = same(&y, 0.125);
    let a = isotropic(&y, 1, y.len(), 0.125, 0.0, 1000, ALL, GO).unwrap();
    let far = a.x.iter().zip(&x).map(|(p, q)| (p - q).powi(2)).sum::<f64>().sqrt();
    assert!(far <= a.distance && a.distance < 0.03, "{far} {} {}", a.distance, a.rounds);
}

/// The same picture in 64-bit integers near their limit and, times 2^40, in 128-bit ones.
#[test]
fn short_and_long() {
    let mut r = Rng(14);
    let y: Vec<f64> = (0..64 * 64).map(|_| (r.unit() * 2f64.powi(44)).floor()).collect();
    let long: Vec<f64> = y.iter().chain(&[1.0]).map(|v| v * 2f64.powi(40)).collect();
    for l in [2f64.powi(39), 3.0 * 2f64.powi(41)] {
        let a = picture(&y, 64, 64, l);
        // one more row, without a penalty for its edges: a 1 there makes the numbers long
        let mut each = vec![l * 2f64.powi(40); 2 * 65 * 64];
        for j in 0..64 {
            each[64 * 64 + j] = 0.0;
            each[65 * 64 + 63 * 64 + j] = 0.0;
        }
        let mut z = long[..64 * 64].to_vec();
        z.resize(65 * 64, 1.0);
        let g = grid(&z, [1, 65, 64], Near::Faces, GridPenalty::Each(&each), Step::Exact, ALL, GO).unwrap();
        assert_eq!(g.exponent, 0);
        let b = g.values(ALL, GO).unwrap();
        assert!(a.iter().zip(&b).all(|(p, q)| p * 2f64.powi(40) == *q));
        assert!(b[64 * 64..].iter().all(|v| *v == 1.0));
    }
}

/// Regions that lose a few samples at a time, from either end: many cuts one inside the other.
#[test]
fn one_by_one() {
    for sign in [1.0, -1.0] {
        let y: Vec<f64> = (0..100).map(|k| sign * 2f64.powi(k)).collect();
        for l in [0.25, 1000.0] {
            assert_eq!(picture(&y, 1, 100, l), same(&y, l));
            assert_eq!(picture(&y, 100, 1, l), same(&y, l));
        }
    }
}
