//! Errors, size limits from both sides, polling.
mod common;
use common::*;
use kmeans::*;

fn fit(p: &Points, w: Option<&[f64]>, init: &[f64], k: usize, o: &Options) -> Result<Fit, Error> {
    kmeans(p, w, init, k, o, &mut { GO })
}

#[test]
fn errors() {
    let x = [0.0, 1.0, 2.0, 3.0];
    let p = dense(&x, 4, 1);
    let o = Options::default();
    let f = |p: &Points, w: Option<&[f64]>, init: &[f64], k: usize, o: &Options| fit(p, w, init, k, o).unwrap_err();
    assert_eq!(f(&p, None, &[], 0, &o), Error::NoClusters);
    assert_eq!(f(&p, None, &[0.0; 5], 5, &o), Error::TooFewPoints);
    assert_eq!(f(&dense(&[], 0, 1), None, &[0.0], 1, &o), Error::TooFewPoints);
    assert_eq!(f(&dense(&[], 4, 0), None, &[], 1, &o), Error::Shape);
    assert_eq!(f(&dense(&x, 3, 1), None, &[0.0], 1, &o), Error::Shape);
    assert_eq!(f(&dense(&x, 1 << 63, 2), None, &[0.0], 1, &o), Error::Shape);
    assert_eq!(f(&p, None, &[0.0], 2, &o), Error::Shape);
    assert_eq!(f(&p, Some(&[1.0; 3]), &[0.0], 1, &o), Error::Shape);
    assert_eq!(f(&p, Some(&[0.0; 4]), &[0.0], 1, &o), Error::ZeroWeight);
    for bad in [-1.0, f64::NAN, f64::INFINITY] {
        assert_eq!(f(&p, Some(&[1.0, bad, 1.0, 1.0]), &[0.0], 1, &o), Error::BadWeight);
    }
    assert_eq!(f(&p, Some(&[1.0, 2f64.powi(-501), 1.0, 1.0]), &[0.0], 1, &o), Error::WeightRange);
    assert!(fit(&p, Some(&[1.0, 2f64.powi(-500), 1.0, 1.0]), &[0.0], 1, &o).is_ok());
    for bad in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        assert_eq!(f(&dense(&[0.0, bad], 2, 1), None, &[0.0], 1, &o), Error::NotFinite);
        assert_eq!(f(&p, None, &[bad], 1, &o), Error::NotFinite);
        assert_eq!(f(&Points::Dense { values: Values::F32(&[0.0, bad as f32]), rows: 2, columns: 1 }, None, &[0.0], 1, &o), Error::NotFinite);
    }
    for tol in [-1.0, f64::NAN, f64::INFINITY] {
        assert_eq!(f(&p, None, &[0.0], 1, &Options { tol, ..o }), Error::BadOption);
    }
    assert_eq!(f(&p, None, &[0.0], 1, &Options { max_iter: 0, ..o }), Error::BadOption);
}

/// SPEC.md, Section 5: of several faults the first in this order is reported.
#[test]
fn order_of_errors() {
    let nan = f64::NAN;
    let (starts, bad) = ([0, 1, 2], [0, 7]);
    let run = |k, columns, x: &[f64], o: &Options, init: &[f64], w: &[f64]| fit(&Points::Csr { starts: &starts, indices: &bad[..x.len()], values: Values::F64(x), columns }, Some(w), init, k, o).unwrap_err();
    let (o, no) = (Options::default(), Options { max_iter: 0, ..Options::default() });
    let x = [nan, 1.0];
    assert_eq!(run(0, 0, &x[..1], &no, &[], &[]), Error::NoClusters);
    assert_eq!(run(3, 0, &x, &no, &[], &[]), Error::Shape);
    assert_eq!(run(3, 1, &x, &no, &[], &[]), Error::TooFewPoints);
    assert_eq!(run(1, 1, &x, &no, &[], &[]), Error::BadOption);
    assert_eq!(run(1, 1, &x, &o, &[nan], &[-1.0]), Error::Shape);
    assert_eq!(run(1, 1, &x, &o, &[nan], &[-1.0, 1.0]), Error::Shape); // the column 7
    assert_eq!(run(1, 8, &x, &o, &[0.0; 8], &[-1.0, 1.0]), Error::NotFinite);
    assert_eq!(run(1, 8, &[1.0, 1.0], &o, &[nan; 8], &[-1.0, 1.0]), Error::NotFinite);
    assert_eq!(run(1, 8, &[1.0, 1.0], &o, &[0.0; 8], &[-1.0, 1.0]), Error::BadWeight);
    let seed = |m, draws: &[f64], x: &[f64], w: &[f64]| plus_plus(&dense(x, 2, 1), Some(w), 2, m, 0.5, draws, &mut { GO }).unwrap_err();
    assert_eq!(seed(2, &[2.0], &x, &[]), Error::BadDraw);
    assert_eq!(seed(1, &[2.0], &x, &[]), Error::Shape);
    assert_eq!(seed(1, &[2.0], &x, &[-1.0, 1.0]), Error::BadDraw);
    assert_eq!(seed(1, &[0.5], &x, &[-1.0, 1.0]), Error::NotFinite);
    assert_eq!(seed(1, &[0.5], &[0.0, 1.0], &[-1.0, 1.0]), Error::BadWeight);
}

#[test]
fn bad_csr() {
    let v = [1.0, 2.0, 3.0];
    let run = |starts: &[usize], indices: &[u32], columns| fit(&Points::Csr { starts, indices, values: Values::F64(&v), columns }, None, &[0.0, 0.0], 1, &Options::default()).err();
    assert_eq!(run(&[0, 2, 3], &[0, 1, 0], 2), None);
    for (s, i) in [(&[0, 2, 3][..], &[1, 0, 0][..]), (&[0, 2, 3], &[0, 0, 0]), (&[0, 2, 3], &[0, 2, 0]), (&[1, 2, 3], &[0, 1, 0]), (&[0, 2, 2], &[0, 1, 0]), (&[0, 9, 3], &[0, 1, 0]), (&[0, 3, 1, 3], &[0, 1, 0]), (&[0, 2, 3], &[0, 1]), (&[], &[0, 1, 0])] {
        assert_eq!(run(s, i, 2), Some(Error::Shape), "{s:?} {i:?}");
    }
}

#[test]
fn seeding_errors() {
    let x = [0.0, 1.0, 2.0, 3.0];
    let p = dense(&x, 4, 1);
    let f = |k, trials, first, draws: &[f64]| plus_plus(&p, None, k, trials, first, draws, &mut { GO });
    assert!(f(3, 1, 0.5, &[0.5, 0.5]).is_ok());
    assert_eq!(f(0, 1, 0.5, &[]), Err(Error::NoClusters));
    assert_eq!(f(5, 1, 0.5, &[0.5; 4]), Err(Error::TooFewPoints));
    for (first, d) in [(1.0, 0.5), (-0.1, 0.5), (f64::NAN, 0.5), (0.5, 1.0), (0.5, f64::NAN), (0.5, -1e-9)] {
        assert_eq!(f(2, 1, first, &[d]), Err(Error::BadDraw));
    }
    assert_eq!(f(2, 0, 0.5, &[]), Err(Error::BadDraw));
    assert_eq!(f(2, 2, 0.5, &[0.5]), Err(Error::BadDraw));
    assert_eq!(f(2, usize::MAX, 0.5, &[0.5]), Err(Error::BadDraw));
    assert_eq!(plus_plus(&p, Some(&[1.0]), 1, 1, 0.5, &[], &mut { GO }), Err(Error::Shape));
    assert_eq!(plus_plus(&p, Some(&[0.0; 4]), 1, 1, 0.5, &[], &mut { GO }), Err(Error::ZeroWeight));
    assert_eq!((default_trials(1), default_trials(2), default_trials(3), default_trials(8), default_trials(21)), (2, 2, 3, 4, 5));
}

/// Nothing is refused for its size alone: large input goes on to the first poll, which stops it.
#[test]
fn sizes() {
    let try_fit = |p: &Points, init: &[f64], k: usize, a: Algorithm| kmeans(p, None, init, k, &Options { algorithm: a, ..Options::default() }, &mut || true).unwrap_err();
    let zeros = vec![0f64; 10_000_000];
    // 10^12 multiplications in one iteration
    assert_eq!(try_fit(&dense(&zeros, 100_000, 100), &zeros, 100_000, Algorithm::Lloyd), Error::Cancelled);
    assert_eq!(try_fit(&dense(&zeros, 100_000, 100), &zeros, 100_000, Algorithm::Elkan), Error::Cancelled);
    let starts = vec![0usize; 1_000_002];
    let rows = Points::Csr { starts: &starts, indices: &[], values: Values::F64(&[]), columns: 1 };
    assert_eq!(try_fit(&rows, &zeros[..1_000_000], 1_000_000, Algorithm::Lloyd), Error::Cancelled);
    assert_eq!(try_fit(&dense(&zeros, 1, zeros.len()), &zeros, 1, Algorithm::Lloyd), Error::Cancelled);
    // 2 * 10^14 distances in a seeding
    let draws = vec![0.5; 10_000_000];
    let seed = plus_plus(&dense(&zeros, 10_000_000, 1), None, 2, 10_000_000, 0.5, &draws, &mut || true);
    assert_eq!(seed, Err(Error::Cancelled));
}

/// The counts don't depend on the machine; the wanted ones are a little below those seen, so that leaving out one loop shows, and so does needless work.
#[test]
fn every_loop_polls() {
    let mut r = Rng(40);
    let polls = |name: &str, least: usize, f: &dyn Fn(&mut dyn FnMut() -> bool) -> Option<Error>| {
        let mut total = 0;
        assert_eq!(f(&mut || { total += 1; false }), None, "{name}");
        println!("{name}: {total} polls, at least {least} wanted");
        assert!(total >= least, "{name}: {total} polls, not {least}");
        assert!(total <= least + 15, "{name}: {total} polls, many more than {least}");
        let stops = [1, total / 2, total, 2, total / 4, 3 * total / 4, total - 1];
        for stop in &stops[..size(3, 7)] {
            let stop = *stop;
            let mut calls = 0;
            let e = f(&mut || { calls += 1; calls >= stop.max(1) });
            assert_eq!((e, calls), (Some(Error::Cancelled), stop.max(1)), "{name} at {stop} of {total}");
        }
    };
    let (n, d, k) = (200_000, 9, 12);
    let x = r.matrix(2, n, d);
    let init = x[..k * d].to_vec();
    let w: Vec<f64> = (0..n).map(|_| r.unit() + 0.1).collect();
    let once = Options { max_iter: 1, tol: 1e-9, ..Options::default() };
    let low = r.matrix(2, 400_000, 2);
    let sparse = Sparse::new(&r.matrix(4, n, d), d);
    polls("lloyd", 906, &|f| kmeans(&dense(&x, n, d), Some(&w), &init, k, &Options { center_columns: true, ..once }, f).err());
    polls("few columns", 1307, &|f| kmeans(&dense(&low, 400_000, 2), None, &low[..100], 50, &once, f).err());
    polls("elkan", 724, &|f| kmeans(&dense(&x, n, d), None, &init, k, &elkan(&once), f).err());
    polls("csr", 366, &|f| kmeans(&sparse.points(), Some(&w), &init, k, &once, f).err());
    // 3000 centres, all but one empty
    let far: Vec<f64> = (0..3000).map(|j| if j == 0 { 0.0 } else { 100.0 + j as f64 }).collect();
    polls("relocation", 5466, &|f| kmeans(&dense(&low[..60_000], 60_000, 1), None, &far, 3000, &Options { tol: 0.0, ..once }, f).err());
    let u: Vec<f64> = (0..27).map(|_| r.unit()).collect();
    polls("seeding", 985, &|f| plus_plus(&dense(&x, n, d), Some(&w), 10, 3, 0.5, &u, f).err());
    // one point, many weights: only the passes over the weights and the values
    let ones: Vec<f64> = (0..3_000_000).map(|i| 1.0 + (i % 2) as f64).collect();
    polls("first row", 372, &|f| plus_plus(&dense(&ones, ones.len(), 1), Some(&ones), 1, 1, 0.999, &[], f).err());
    polls("many draws", 1138, &|f| plus_plus(&dense(&[0.0, 1.0], 2, 1), None, 2, 3_000_000, 0.5, &vec![0.5; 3_000_000], f).err());
    polls("seeding, csr", 316, &|f| plus_plus(&sparse.points(), None, 10, 3, 0.5, &u, f).err());
}
