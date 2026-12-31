//! Fixed numbers for every public function and every field of its answer. tests/numbers/mod.rs holds them; tools/fixed.py made them without
//! src/: exact fractions by another method, and 40 digits for `isotropic`. What is worked out by hand says so here.
use std::cell::Cell;
use tv::*;
mod common;
use common::GO;
mod numbers;
use numbers::{Grid, GRIDS, ISOTROPIC, LINES, PATHS, QUOTIENTS};

const ALL: usize = usize::MAX;
const U: f64 = f64::EPSILON / 2.0;

/// At least v, and more by no more than two roundings.
fn just_above(got: f64, v: f64) -> bool {
    got >= v && got <= v.next_up().next_up()
}

#[test]
fn lines() {
    for c in LINES {
        for m in [Method::String, Method::Condat] {
            let a = line(c.y, c.penalty, m, c.step, ALL, GO).unwrap();
            let pieces: Vec<_> = a.pieces.iter().map(|p| (p.end, p.num)).collect();
            assert_eq!((&pieces[..], a.exponent), (c.pieces, c.exponent), "{}, {m:?}", c.name);
            assert!(just_above(a.moved, c.moved) && (c.moved > 0.0 || a.moved == 0.0), "{}: {}", c.name, a.moved);
            assert_eq!(a.values(ALL, GO).unwrap(), c.values, "{}", c.name);
        }
    }
}

#[test]
fn paths() {
    for c in PATHS {
        let a = path(c.y, c.step, ALL, GO).unwrap();
        assert_eq!((a.start, a.exponent, a.rounded, &a.joined[..]), (c.start, c.exponent, c.rounded, c.joined), "{}", c.name);
        assert_eq!(a.joins.len(), c.joins.len(), "{}", c.name);
        for (j, (num, den, pieces)) in a.joins.iter().zip(c.joins) {
            // the pack's fraction need not be in lowest terms
            assert_eq!((j.num * *den as u128, j.pieces), (num * j.den as u128, *pieces), "{}", c.name);
        }
        let penalties: Vec<f64> = (0..a.joins.len()).map(|i| a.penalty(i).unwrap()).collect();
        assert_eq!(penalties, c.penalties, "{}", c.name);
        assert_eq!(a.penalty(a.joins.len()), None);
    }
}

/// The flow proves the answer (SPEC.md, "The certificate"), in integers: it is within the penalties, full wherever the value changes, and
/// adds up to y - x at each sample.
fn proved(c: &Grid, a: &Regions) {
    let n = c.y.len();
    let [_, rows, cols] = c.dims;
    // integers in units of 2^exponent; a tie goes up
    let int = |v: f64| (v / 2f64.powi(a.exponent) + 0.5).floor() as i128;
    let steps: &[[isize; 3]] = if c.near == Near::Corners { &[[0, 0, 1], [0, 1, 0], [0, 1, 1], [0, 1, -1]] } else { &[[0, 0, 1], [0, 1, 0], [1, 0, 0]] };
    let count = if c.near == Near::Corners { 4 } else if c.dims[0] > 1 { 3 } else { 2 };
    assert_eq!(a.flow.len(), count * n, "{}", c.name);
    let of = |i: usize| (a.num[a.region[i] as usize], a.size[a.region[i] as usize] as i128);
    // size times (y - x - flow out)
    let mut rest: Vec<i128> = (0..n).map(|i| int(c.y[i]) * of(i).1 - of(i).0).collect();
    for (d, s) in steps.iter().enumerate().take(count) {
        for i in 0..n {
            let at = [i / cols / rows, i / cols % rows, i % cols];
            let to: Vec<isize> = (0..3).map(|k| at[k] as isize + s[k]).collect();
            let z = a.flow[d * n + i];
            if (0..3).any(|k| to[k] < 0 || to[k] >= c.dims[k] as isize) {
                assert_eq!(z, 0, "{}: no edge", c.name);
                continue;
            }
            let j = (to[0] as usize * rows + to[1] as usize) * cols + to[2] as usize;
            let cap = int(match c.penalty {
                GridPenalty::Same(l) => l,
                GridPenalty::Directions(l) => l[d],
                GridPenalty::Each(l) => l[d * n + i],
            });
            let ((p, v), (q, w)) = (of(i), of(j));
            if a.region[i] == a.region[j] {
                assert!(z.abs() <= cap * v, "{}: over the penalty", c.name);
                (rest[i], rest[j]) = (rest[i] - z, rest[j] + z);
            } else {
                let down = (p * w - q * v).signum();
                assert!(if down == 0 { z.abs() <= cap } else { z == down * cap }, "{}: not full", c.name);
                (rest[i], rest[j]) = (rest[i] - z * v, rest[j] + z * w);
            }
        }
    }
    assert!(rest.iter().all(|r| *r == 0), "{}: {rest:?}", c.name);
}

#[test]
fn grids() {
    for c in GRIDS {
        let a = grid(c.y, c.dims, c.near, c.penalty, c.step, ALL, GO).unwrap();
        assert_eq!(a.exponent, c.exponent, "{}", c.name);
        assert_eq!(a.values(ALL, GO).unwrap(), c.values, "{}", c.name);
        assert!(just_above(a.moved, c.moved) && (c.moved > 0.0 || a.moved == 0.0), "{}: {}", c.name, a.moved);
        assert_eq!((a.region.len(), a.num.len()), (c.y.len(), a.size.len()));
        for (r, size) in a.size.iter().enumerate() {
            assert_eq!(a.region.iter().filter(|k| **k as usize == r).count(), *size as usize, "{}", c.name);
        }
        // numbers beyond 2^100 don't fit times a size; that case is held by its values
        if c.y.iter().all(|v| v.abs() < 1e9) {
            proved(c, &a);
        }
        if let Some(flow) = c.flow {
            assert_eq!(a.flow, flow, "{}", c.name);
        }
    }
}

/// The 40-digit rounds and ours stay together to 1e-12. The bounds are the true gap and its root, but for 1e-9 of it and 1e-12: the
/// allowance for rounding, some 10 u times a penalty term below 100, is less.
#[test]
fn isotropic_rounds() {
    let near = |p: f64, q: f64, tol: f64| (p - q).abs() <= tol;
    for c in ISOTROPIC {
        let a = isotropic(c.y, c.rows, c.cols, c.penalty, c.tolerance, c.most, ALL, GO).unwrap();
        assert_eq!((a.rounds, a.reached), (c.rounds, c.reached), "{}", c.name);
        assert!(a.x.len() == c.x.len() && a.x.iter().zip(c.x).all(|(p, q)| near(*p, *q, 1e-12)), "{}: {:?}", c.name, a.x);
        assert!(a.dual.len() == c.dual.len() && a.dual.iter().flatten().zip(c.dual.iter().flatten()).all(|(p, q)| near(*p, *q, 1e-12)), "{}", c.name);
        assert!(near(a.gap, c.gap, 1e-9 * c.gap + 1e-12) && near(a.distance.powi(2), c.distance.powi(2), 1e-9 * c.gap + 1e-12), "{}: {} {}", c.name, a.gap, a.distance);
    }
}

/// By hand, from the constants in SPEC.md ("Rounding"), u = 2^-53.
#[test]
fn isotropic_rounding() {
    // 0 10 with l = 3: x = 3 7, |g| = 4, and p is l (1 - 16 u) long: l |g| - g p = 192 u, and (c) adds 10 u (12 + 12). The computed
    // difference of two numbers near 12 is off by at most 16 u or so
    let a = isotropic(&[0.0, 10.0], 1, 2, 3.0, 0.0, 200, ALL, GO).unwrap();
    assert!((a.x[0] - 3.0).abs() < 1e-14 && (a.x[1] - 7.0).abs() < 1e-14, "{a:?}");
    assert!(a.gap > (432.0 - 24.0) * U && a.gap < (432.0 + 24.0) * U, "{} u", a.gap / U);
    // one pixel: the mean is exact, and the one result on the way that isn't 0 is x itself, so the distance is u |x|
    let a = isotropic(&[0.75], 1, 1, 1.0, 0.0, 0, ALL, GO).unwrap();
    assert_eq!((a.x[0], a.dual[0], a.rounds, a.reached), (0.75, [0.0; 2], 0, false));
    assert!(a.distance >= 0.75 * U && a.distance < 0.75 * U * (1.0 + 1e-9), "{} u", a.distance / U);
    // half the square of it, and the 2^-1060 of (e)
    assert!(a.gap >= 0.28125 * U * U && a.gap < 0.28125 * U * U * (1.0 + 1e-9));
}

/// By hand: the samples let in, and the penalty below which y is returned, as SPEC.md says.
#[test]
fn isotropic_ends() {
    let p = |e: i32| 2f64.powi(e);
    let run = |y: f64| isotropic(&[y], 1, 1, 1.0, 0.0, 0, ALL, GO).map(|a| a.x[0]);
    for y in [p(400), -p(400), p(-400), 0.0] {
        assert_eq!(run(y), Ok(y));
    }
    for y in [p(400).next_up(), -p(400).next_up(), p(-400).next_down()] {
        assert_eq!(run(y), Err(Error::Range));
    }
    let run = |l: f64| isotropic(&[1.0, 2.0], 1, 2, l, 0.0, 5, ALL, GO).unwrap();
    let (below, at) = (run(p(-480).next_down()), run(p(-480)));
    assert_eq!((below.rounds, below.dual[0]), (0, [0.0; 2]));
    assert_eq!(at.rounds, 5);
    assert!(at.dual[0][1] > 0.99 * p(-480) && at.dual[0][1] <= p(-480), "{:?}", at.dual);
}

/// SPEC.md, `isotropic`: a constant picture comes back changed by the rounding of its mean, and the bounds cover that; a large offset makes
/// the bounds large, and they are small again without it.
#[test]
fn constants_and_offsets() {
    let mut changed = 0;
    for (r, c) in [(1, 1), (3, 3), (10, 10), (64, 64), (200, 300)] {
        for v in [0.1, 1e9 + 0.1] {
            let a = isotropic(&vec![v; r * c], r, c, 1.0, 1e-9, 0, ALL, GO).unwrap();
            let far = a.x.iter().map(|x| (x - v).powi(2)).sum::<f64>().sqrt();
            assert!(a.rounds == 0 && far <= a.distance && 0.5 * far * far <= a.gap, "{r} x {c}, {v}: {far} {}", a.distance);
            changed += (a.x[0] != v) as u32;
        }
    }
    assert!(changed > 0);
    let run = |offset: f64| {
        let y: Vec<f64> = (0..90 * 120).map(|k| offset + 256.0 * ((k * k % 9) as f64 - 4.0)).collect();
        isotropic(&y, 90, 120, 1.28e7, 1e-9, 0, ALL, GO).unwrap()
    };
    let (with, without) = (run(1.7665e18), run(0.0));
    assert!(!with.reached && with.gap > 1e12 && without.reached && without.gap < 1e-15, "{} {}", with.gap, without.gap);
}

/// SPEC.md, "Errors": which of two errors is reported, and `exponent` without samples.
#[test]
fn order_of_errors() {
    let nan = f64::NAN;
    // samples first, then the penalties one after the other
    for m in [Method::String, Method::Condat] {
        assert_eq!(line(&[nan, 1.0], Penalty::Same(-1.0), m, Step::Exact, ALL, GO), Err(Error::NotFinite));
        assert_eq!(line(&[0.0; 3], Penalty::Each(&[-1.0, nan]), m, Step::Exact, ALL, GO), Err(Error::Negative));
        assert_eq!(line(&[0.0; 3], Penalty::Each(&[nan, -1.0]), m, Step::Exact, ALL, GO), Err(Error::NotFinite));
        assert_eq!(line(&[], Penalty::Same(1.0), m, Step::Power(7), ALL, GO).map(|a| (a.exponent, a.moved)), Ok((7, 0.0)));
    }
    assert_eq!(grid(&[nan, 1.0], [1, 1, 2], Near::Faces, GridPenalty::Same(-1.0), Step::Exact, ALL, GO), Err(Error::NotFinite));
    assert_eq!(grid(&[0.0; 2], [1, 1, 2], Near::Faces, GridPenalty::Directions(&[-1.0, nan]), Step::Exact, ALL, GO), Err(Error::Negative));
    // `isotropic`: tolerance and penalty before the samples
    assert_eq!(isotropic(&[nan], 1, 1, -1.0, 0.0, 0, ALL, GO), Err(Error::Negative));
    assert_eq!(isotropic(&[nan], 1, 1, 1.0, -1.0, 0, ALL, GO), Err(Error::Negative));
    assert_eq!(isotropic(&[1.0], 1, 1, -1.0, nan, 0, ALL, GO), Err(Error::NotFinite));
    assert_eq!(path(&[], Step::Power(7), ALL, GO).map(|a| (a.exponent, a.rounded)), Ok((7, 0.0)));
    assert_eq!(grid(&[], [1, 0, 5], Near::Faces, GridPenalty::Same(1.0), Step::Power(7), ALL, GO).map(|a| (a.exponent, a.moved)), Ok((0, 0.0)));
}

#[test]
fn quotients() {
    for (num, den, e, v) in QUOTIENTS {
        assert_eq!(quotient(*num, *den, *e).to_bits(), v.to_bits(), "{num} / {den} 2^{e}");
    }
}

/// By hand: 2^31 samples are refused and one fewer is not (no samples here, only a long side, so nothing is taken); `cancel` is asked at
/// the first of each 4096 steps.
#[test]
fn sizes_and_questions() {
    let side = |r: usize, c: usize| isotropic(&[], r, c, 1.0, 0.0, 0, ALL, GO).err();
    assert_eq!([side((1 << 31) - 1, 0), side(0, (1 << 31) - 1), side(1 << 31, 0), side(0, 1 << 31)], [None, None, Some(Error::Size), Some(Error::Size)]);
    let asked = Cell::new(0);
    let ask = || {
        asked.set(asked.get() + 1);
        false
    };
    let a = Line { pieces: vec![Piece { end: 10_000, num: 30_000 }], exponent: 1, moved: 0.0 };
    assert_eq!(a.values(10_000, &ask), Ok(vec![6.0; 10_000]));
    assert_eq!(asked.get(), 3);
    // two regions and 8191 samples: 8193 steps
    let a = Regions { region: vec![1; 8191], num: vec![5, 7], size: vec![1, 2], exponent: -1, moved: 0.0, flow: vec![] };
    assert_eq!(a.values(8193, &ask), Ok(vec![1.75; 8191]));
    assert_eq!(asked.get(), 3 + 3);
}

#[test]
fn errors_as_text() {
    let all = [Error::Shape, Error::NotFinite, Error::Negative, Error::Range, Error::Size, Error::Limit { words: 7 }, Error::Memory, Error::Cancelled];
    let text: Vec<String> = all.iter().map(|e| e.to_string()).collect();
    assert_eq!(text, ["Shape", "NotFinite", "Negative", "Range", "Size", "Limit { words: 7 }", "Memory", "Cancelled"]);
}
