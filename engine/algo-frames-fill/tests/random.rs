//! Random cases against check/, with fixed seeds, and identities.
mod common;
use common::*;
use fill::*;
use fill_check as chk;

/// A span over unsorted rows is refused; drop it then.
fn settle<T>(c: &mut Case, f: impl Fn(&Case) -> Result<T, FillError>) -> T {
    match f(c) {
        Err(FillError::NotSorted(_)) => {
            assert!(matches!(c.rules.max_gap, Some(MaxGap::Span(_) | MaxGap::SpanFloat(_))));
            c.rules.max_gap = None;
            f(c).unwrap()
        }
        x => x.unwrap(),
    }
}

#[test]
fn sources() {
    let mut r = Rng(1);
    for i in 0..150_000 {
        let mut c = case(&mut r, true);
        for e in [&mut c.rules.below, &mut c.rules.above] {
            if *e == End::Extrapolate {
                *e = End::Hold;
            }
        }
        for (copy, k) in [
            (Copying::Previous, chk::Copy::Previous),
            (Copying::Next, chk::Copy::Next),
            (Copying::Nearest(Tie::Lower), chk::Copy::NearestLower),
            (Copying::Nearest(Tie::Upper), chk::Copy::NearestUpper),
        ] {
            let out = settle(&mut c, |c| fill_source(&c.missing, c.index(), c.groups(), copy, &c.rules, &mut || false));
            chk::check_source(&c.task(), k, &out).unwrap_or_else(|e| panic!("{i} {copy:?} {c:?} {out:?}: {e}"));
        }
    }
}

#[test]
fn lines_from_doubles() {
    let mut r = Rng(2);
    let mut filled = 0;
    for i in 0..300_000 {
        let mut c = case(&mut r, true);
        let kind = r.below(4);
        let mut v: Vec<f64> = c
            .missing
            .iter()
            .map(|_| match kind {
                0 => r.below(12) as f64 - 6.0,
                1 => r.pick(&[f64::INFINITY, f64::NEG_INFINITY, 1.0, -0.0, 0.0]),
                _ => wild(&mut r),
            })
            .collect();
        // Half the cases: missing means NaN. The others: a mask, and a NaN may be known.
        let mask = r.below(2) == 0;
        for (y, m) in v.iter_mut().zip(&c.missing) {
            if *m != mask && (*m || r.below(30) == 0) && (*m || mask) {
                *y = f64::NAN;
            }
        }
        let out = settle(&mut c, |c| fill_linear(Values::Float(&v), mask.then_some(&c.missing[..]), c.index(), c.groups(), &c.rules, &mut || false));
        chk::check_linear(&c.task(), &chk::Column::Float(v.clone()), &out.values, &states(&out.state)).unwrap_or_else(|e| panic!("{i} {v:?} {c:?} {out:?}: {e}"));
        filled += out.state.iter().filter(|s| **s == State::Filled).count();
    }
    assert!(filled > 100_000, "{filled}");
}

fn ints(r: &mut Rng, n: usize) -> Vec<i64> {
    let kind = r.below(3);
    (0..n)
        .map(|_| match kind {
            0 => r.below(20) as i64 - 10,
            1 => r.next() as i64,
            _ => r.pick(&[i64::MAX, i64::MIN, 0, 1 << 60]) ^ r.below(9) as i64,
        })
        .collect()
}

#[test]
fn lines_from_integers() {
    let mut r = Rng(3);
    for i in 0..150_000 {
        let mut c = case(&mut r, true);
        let v = ints(&mut r, c.missing.len());
        let out = settle(&mut c, |c| fill_linear(Values::Int(&v), Some(&c.missing), c.index(), c.groups(), &c.rules, &mut || false));
        chk::check_linear(&c.task(), &chk::Column::Int(v.clone()), &out.values, &states(&out.state)).unwrap_or_else(|e| panic!("{i} {v:?} {c:?} {out:?}: {e}"));
        let mut c = case(&mut r, false);
        let v = ints(&mut r, c.missing.len());
        for (k, round) in [Round::Down, Round::TowardZero, Round::NearestEven].into_iter().enumerate() {
            let out = settle(&mut c, |c| fill_linear_int(&v, &c.missing, c.index(), c.groups(), &c.rules, round, &mut || false));
            chk::check_int(&c.task(), &v, k as u8, &out.values, &states(&out.state)).unwrap_or_else(|e| panic!("{i} {round:?} {v:?} {c:?} {out:?}: {e}"));
        }
    }
}

#[test]
fn between_the_neighbours_and_monotone() {
    let mut r = Rng(4);
    for _ in 0..30_000 {
        let n = 3 + r.below(30) as usize;
        let mut x: Vec<f64> = (0..n).map(|_| wild(&mut r)).collect();
        x.sort_by(f64::total_cmp);
        let (y0, y1) = (wild(&mut r), wild(&mut r));
        let mut v = vec![f64::NAN; n];
        (v[0], v[n - 1]) = (y0, y1);
        for index in [Index::Position, Index::Float(&x)] {
            let o = fill_linear(Values::Float(&v), None, index, None, &Rules::interpolate(), &mut || false).unwrap().values;
            let (lo, hi) = (y0.min(y1), y0.max(y1));
            assert!(o.iter().all(|y| lo <= *y && *y <= hi), "{o:?}");
            assert!(o.windows(2).all(|w| if y0 <= y1 { w[0] <= w[1] } else { w[0] >= w[1] }), "{o:?}");
        }
        // Known rows inside as well, in ascending order, on an index without repeats: the column stays monotone, held and extrapolated ends included.
        x.dedup_by(|a, b| a == b);
        let mut v: Vec<f64> = x.iter().map(|_| wild(&mut r)).collect();
        v.sort_by(f64::total_cmp);
        v.iter_mut().for_each(|y| if r.below(2) == 0 { *y = f64::NAN });
        for end in [End::Hold, End::Extrapolate] {
            let rules = Rules { direction: Direction::Both, below: end, above: end, ..Rules::interpolate() };
            let o = fill_linear(Values::Float(&v), None, Index::Float(&x), None, &rules, &mut || false).unwrap().values;
            assert!(o.windows(2).all(|w| w[0] <= w[1] || w[0].is_nan() || w[1].is_nan()), "{v:?} {o:?}");
        }
    }
}

#[test]
fn reversal_and_large_sizes() {
    let mut r = Rng(5);
    for n in [1000usize, 70_001, 200_003] {
        for gap in [2, 50, 100_000] {
            let mut m: Vec<bool> = (0..n).map(|_| r.below(gap) != 0).collect();
            let mut x: Vec<i64> = (0..n).map(|_| r.next() as i64 >> 40).collect();
            x.sort();
            x.dedup();
            m.truncate(x.len());
            let n = x.len();
            let k = 1 + r.below(100) as usize;
            let g: Vec<i64> = (0..n).map(|_| r.below(k as u64) as i64).collect();
            let f = Rules { limit: Some(7), ..Rules::ffill() };
            let b = Rules { limit: Some(7), ..Rules::bfill() };
            let rev = |v: &[i64]| v.iter().rev().copied().collect::<Vec<_>>();
            let mr: Vec<bool> = m.iter().rev().copied().collect();
            let (xr, gr) = (rev(&x).iter().map(|v| -v).collect::<Vec<_>>(), rev(&g));
            let a = fill_source(&m, Index::Int(&x), Some(Groups { codes: &g, count: k }), Copying::Previous, &f, &mut || false).unwrap();
            let c = fill_source(&mr, Index::Int(&xr), Some(Groups { codes: &gr, count: k }), Copying::Next, &b, &mut || false).unwrap();
            assert!(a.iter().zip(c.iter().rev()).all(|(p, q)| *p == if *q < 0 { -1 } else { n as i64 - 1 - q }));
            // Shuffled rows: with no limit in play the values depend on the index alone.
            let all = Rules { direction: Direction::Both, below: End::Hold, ..Rules::ffill() };
            let mut p: Vec<usize> = (0..n).collect();
            for i in (1..n).rev() {
                p.swap(i, r.below(i as u64 + 1) as usize);
            }
            let (ms, xs): (Vec<bool>, Vec<i64>) = p.iter().map(|i| (m[*i], x[*i])).unzip();
            let s = fill_source(&m, Index::Int(&x), None, Copying::Nearest(Tie::Lower), &all, &mut || false).unwrap();
            let t = fill_source(&ms, Index::Int(&xs), None, Copying::Nearest(Tie::Lower), &all, &mut || false).unwrap();
            assert!(p.iter().zip(&t).all(|(i, q)| if *q < 0 { s[*i] < 0 } else { s[*i] == p[*q as usize] as i64 }));
        }
    }
}

/// ffill and bfill take a path of their own; the same question with a gap bound that never binds takes the general one.
#[test]
fn short_path() {
    let mut r = Rng(6);
    for i in 0..100_000 {
        let mut c = case(&mut r, false);
        c.axis = chk::Axis::Position;
        let limit = r.pick(&[None, Some(0), Some(1), Some(2), Some(5)]);
        for (copy, k, rules) in [(Copying::Previous, chk::Copy::Previous, Rules::ffill()), (Copying::Next, chk::Copy::Next, Rules::bfill())] {
            c.rules = Rules { limit, ..rules };
            let a = fill_source(&c.missing, Index::Position, c.groups(), copy, &c.rules, &mut || false).unwrap();
            chk::check_source(&c.task(), k, &a).unwrap_or_else(|e| panic!("{i} {copy:?} {c:?} {a:?}: {e}"));
            c.rules.max_gap = Some(MaxGap::Rows(u64::MAX));
            assert_eq!(a, fill_source(&c.missing, Index::Position, c.groups(), copy, &c.rules, &mut || false).unwrap());
        }
    }
}
