//! Words, sizes on machines with 32-bit places, and stopping.
use std::cell::Cell;
use tv::*;
mod common;
use common::{Rng, GO};

fn data(n: usize) -> Vec<f64> {
    let mut r = Rng(5);
    (0..n).map(|_| (r.unit() * 256.0).floor()).collect()
}

#[test]
fn words() {
    let y = data(120);
    let l = vec![2.0; 119];
    for (m, w) in [(Method::String, line_words(120, Method::String)), (Method::Condat, line_words(120, Method::Condat))] {
        let w = w as usize;
        assert!(line(&y, Penalty::Same(2.0), m, Step::Exact, w, GO).is_ok());
        assert!(line(&y, Penalty::Each(&l), m, Step::Exact, w, GO).is_ok());
        assert_eq!(line(&y, Penalty::Same(2.0), m, Step::Exact, w - 1, GO), Err(Error::Limit { words: w as u128 }));
    }
    let a = line(&y, Penalty::Same(2.0), Method::String, Step::Exact, usize::MAX, GO).unwrap();
    assert!(a.values(120, GO).is_ok());
    assert_eq!(a.values(119, GO), Err(Error::Limit { words: 120 }));
    assert_eq!(a.values(120, &|| true), Err(Error::Cancelled));
    let g = grid(&y, [1, 10, 12], Near::Faces, GridPenalty::Same(2.0), Step::Exact, usize::MAX, GO).unwrap();
    let w = 120 + g.num.len();
    assert!(g.values(w, GO).is_ok());
    assert_eq!(g.values(w - 1, GO), Err(Error::Limit { words: w as u128 }));
    assert_eq!(g.values(w, &|| true), Err(Error::Cancelled));
    // answers put together by hand: no panic
    let odd = |ends: &[usize]| Line { pieces: ends.iter().map(|e| Piece { end: *e, num: 3 }).collect(), exponent: 0, moved: 0.0 };
    assert_eq!(odd(&[2, 0, 9, 1, 3]).values(9, GO), Ok(vec![1.5, 1.5, 3.0]));
    assert_eq!(odd(&[usize::MAX]).values(usize::MAX, GO), Err(Error::Size));
    let odd = Regions { region: vec![0, 7], num: vec![1], size: vec![0], exponent: 0, moved: 0.0, flow: vec![] };
    assert!(odd.values(9, GO).unwrap().iter().all(|v| v.is_nan()));
    let w = path_words(120) as usize;
    assert!(path(&y, Step::Exact, w, GO).is_ok());
    assert_eq!(path(&y, Step::Exact, w - 1, GO), Err(Error::Limit { words: w as u128 }));
    let w = isotropic_words(10, 12) as usize;
    assert!(isotropic(&y, 10, 12, 2.0, 1e-3, 50, w, GO).is_ok());
    assert_eq!(isotropic(&y, 10, 12, 2.0, 1e-3, 50, w - 1, GO), Err(Error::Limit { words: w as u128 }));
    for (dims, near, d) in [([1, 10, 12], Near::Faces, 2), ([1, 10, 12], Near::Corners, 4), ([3, 4, 10], Near::Faces, 3)] {
        let each = vec![1.0; d * 120];
        for (p, flag) in [(GridPenalty::Same(1.0), false), (GridPenalty::Each(&each), true)] {
            let w = grid_words(120, d as u32, flag) as usize;
            assert!(grid(&y, dims, near, p, Step::Exact, w, GO).is_ok());
            assert_eq!(grid(&y, dims, near, p, Step::Exact, w - 1, GO), Err(Error::Limit { words: w as u128 }));
        }
    }
}

/// The counts are in 128 bits, so they are right where 32-bit (and 64-bit) places would wrap.
#[test]
fn words_do_not_wrap() {
    let n = 1u64 << 30;
    assert_eq!(line_words(n, Method::Condat), 1 << 32);
    assert_eq!(line_words(n, Method::String), 7 * (1 << 30) + 2);
    assert_eq!(path_words(n), 25 * (1 << 30) + (1 << 29) + (1 << 27) + 2);
    assert_eq!(isotropic_words(1 << 15, 1 << 15), 5 * (1 << 30) + 3 * (1 << 15));
    assert_eq!(isotropic_words(1 << 40, 1 << 40), 5 * (1 << 80) + 3 * (1 << 40));
    assert_eq!(isotropic_words(u64::MAX, u64::MAX), u128::MAX);
    assert_eq!(grid_words(n, 2, false), 8 + 14 * (1 << 30) + (1 << 29) + 2 * (1 << 30) + (1 << 27));
    assert!(grid_words(u64::MAX, 4, true) > 1 << 68);
    for w in [line_words(n, Method::Condat), path_words(n), grid_words(n, 2, true)] {
        assert!(w > u32::MAX as u128);
    }
}

/// `cancel` is asked again and again, and every time it can stop the run. `every`: tries one of so many places.
fn stops<T: std::fmt::Debug>(every: usize, least: usize, run: impl Fn(Cancel) -> Result<T, Error>) {
    let asked = Cell::new(0usize);
    run(&|| {
        asked.set(asked.get() + 1);
        asked.get() > 100_000 // it would never end
    }).unwrap();
    let total = asked.get();
    assert!(total >= least, "asked {total} times");
    for stop in (1..=total).step_by(every).chain([total]) {
        asked.set(0);
        let r = run(&|| {
            asked.set(asked.get() + 1);
            asked.get() == stop
        });
        assert!(matches!(r, Err(Error::Cancelled)), "{stop} of {total}");
        assert_eq!(asked.get(), stop);
    }
}

#[test]
fn cancel() {
    let y = data(60_000);
    for m in [Method::String, Method::Condat] {
        stops(3, 60, |c| line(&y, Penalty::Same(9.0), m, Step::Exact, usize::MAX, c));
    }
    stops(5, 60, |c| path(&y, Step::Exact, usize::MAX, c));
    stops(97, 300, |c| grid(&y, [1, 200, 300], Near::Faces, GridPenalty::Same(9.0), Step::Exact, usize::MAX, c));
    stops(7, 60, |c| isotropic(&y, 200, 300, 9.0, 0.0, 20, usize::MAX, c));
    // the mean at once
    stops(1, 30, |c| isotropic(&y, 200, 300, 1e9, 0.0, 20, usize::MAX, c));
    // one long row
    stops(1, 30, |c| isotropic(&vec![1.0; 200_000], 1, 200_000, 1.0, 0.0, 20, usize::MAX, c));
}

/// `isotropic` asks by the pixels it goes over, not by rows: a column as often as a row.
#[test]
fn asked_by_pixels() {
    let y = data(1 << 20);
    let asked = |rows: usize, cols: usize, l: f64, rounds: u32| {
        let k = Cell::new(0usize);
        let a = isotropic(&y, rows, cols, l, 0.0, rounds, usize::MAX, &|| {
            k.set(k.get() + 1);
            false
        }).unwrap();
        assert_eq!(a.rounds, if l > 1e6 { 0 } else { rounds });
        k.get()
    };
    for (rows, cols) in [(1 << 20, 1), (1 << 10, 1 << 10), (1, 1 << 20), (1 << 18, 4)] {
        // 16 blocks for each loop over all pixels: two in a round, two in a look at the bounds (rounds 0, 8, 16, 24, 32)
        let (few, more) = (asked(rows, cols, 9.0, 8), asked(rows, cols, 9.0, 32));
        assert_eq!(more - few, 16 * (2 * 24 + 2 * 3), "{rows} x {cols}");
    }
    // the mean at once: 48 for samples, flow and bound; the list of the means of the rows and its sum take 4 + 16 for a column, 1 + 1
    // for the others
    let flat = |rows, cols| asked(rows, cols, 1e12, 9) - asked(rows, cols, 0.0, 0);
    assert_eq!([flat(1 << 20, 1), flat(1 << 10, 1 << 10), flat(1, 1 << 20)], [68, 50, 50]);
}
