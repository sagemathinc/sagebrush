//! Errors and their order, size limits from both sides, polling.
mod common;
use common::*;
use kmeans_variants::*;

fn mini() -> Mini {
    Mini { x: vec![0.0, 1.0, 2.0, 3.0], n: 4, d: 1, k: 2, w: None, start: vec![0.0, 3.0], counts: None, rows: vec![0, 1, 2, 3], ends: vec![2, 4], picks: vec![0, 1], o: Default::default() }
}
fn bi() -> Bi {
    Bi { x: vec![0.0, 1.0, 2.0, 3.0], n: 4, d: 1, k: 3, w: None, draws: vec![0.5; 4], o: Default::default() }
}
fn ball() -> Ball {
    Ball { x: vec![1.0, 1.0, 2.0, 3.0], n: 2, d: 2, k: 1, w: None, start: vec![0.0, 3.0], o: Default::default() }
}

#[test]
fn errors_of_mini_batch() {
    assert_eq!(mini().run_with(&mut { GO }).map(|m| m.steps), Ok(2));
    let e = |change: &dyn Fn(&mut Mini)| {
        let mut m = mini();
        change(&mut m);
        m.run_with(&mut { GO }).unwrap_err()
    };
    assert_eq!(e(&|m| m.k = 0), Error::NoClusters);
    assert_eq!(e(&|m| m.k = 5), Error::TooFewPoints);
    assert_eq!(e(&|m| (m.d, m.x) = (0, vec![])), Error::Shape);
    assert_eq!(e(&|m| m.n = 3), Error::Shape);
    assert_eq!(e(&|m| (m.n, m.d) = (1 << 63, 2)), Error::Shape);
    assert_eq!(e(&|m| m.start.push(0.0)), Error::Shape);
    assert_eq!(e(&|m| m.w = Some(vec![1.0; 3])), Error::Shape);
    assert_eq!(e(&|m| m.counts = Some(vec![1.0; 3])), Error::Shape);
    for bad in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        assert_eq!(e(&|m| m.x[3] = bad), Error::NotFinite);
        assert_eq!(e(&|m| m.start[1] = bad), Error::NotFinite);
    }
    for bad in [f64::NAN, f64::INFINITY, -1.0] {
        assert_eq!(e(&|m| m.w = Some(vec![1.0, 1.0, 1.0, bad])), Error::BadWeight);
        assert_eq!(e(&|m| m.counts = Some(vec![1.0, bad])), Error::BadWeight);
        assert_eq!(e(&|m| (m.counts, m.o.weighted_steps) = (Some(vec![1.0, bad]), false)), Error::BadWeight);
        assert_eq!(e(&|m| m.o.tol = bad), Error::BadOption);
        assert_eq!(e(&|m| m.o.reassignment_ratio = bad), Error::BadOption);
    }
    assert_eq!(e(&|m| m.o.reassignment_ratio = 1.0 + f64::EPSILON), Error::BadOption);
    assert_eq!(e(&|m| m.w = Some(vec![0.0; 4])), Error::ZeroWeight);
    assert_eq!(e(&|m| (m.w, m.counts) = (Some(vec![0.0; 4]), Some(vec![1.0; 2]))), Error::ZeroWeight);
    // 500 powers of two are admitted, 501 are not, also between weights and counts
    let two = |e: i32| 2f64.powi(e);
    for (g, fails) in [(500, false), (501, true)] {
        let run = |w: Vec<f64>, counts, weighted_steps| Mini { w: Some(w), counts, o: MiniBatchOptions { weighted_steps, ..Default::default() }, ..mini() }.run_with(&mut { GO }).err();
        let want = fails.then_some(Error::WeightRange);
        assert_eq!(run(vec![1.0, two(g), 1.0, 0.0], None, true), want);
        assert_eq!(run(vec![1.0; 4], Some(vec![two(g), 0.0]), true), want);
        assert_eq!(run(vec![1.0; 4], Some(vec![two(-g), 0.0]), false), want);
        assert_eq!(run(vec![two(-g); 4], Some(vec![1.0, 0.0]), false), None); // the steps don't use these weights
    }
    // the same with subnormal weights, whose exponents are not those of their bits
    for (most, want) in [(-560, None), (-559, Some(Error::WeightRange))] {
        assert_eq!(Mini { w: Some(vec![two(-1060), two(most), two(most), 0.0]), ..mini() }.run_with(&mut { GO }).err(), want);
    }
    // `counts` in the unit of the weights go through each test with them; otherwise they come after them
    for (weighted_steps, first, second) in [(true, Error::BadWeight, Error::BadWeight), (false, Error::ZeroWeight, Error::WeightRange)] {
        let run = |w: Vec<f64>| Mini { w: Some(w), counts: Some(vec![f64::NAN, 1.0]), o: MiniBatchOptions { weighted_steps, ..Default::default() }, ..mini() }.run_with(&mut { GO }).err();
        assert_eq!((run(vec![0.0; 4]), run(vec![1.0, 1.0, 1e300, 1e-300]), run(vec![1.0; 4])), (Some(first), Some(second), Some(Error::BadWeight)));
    }
    assert_eq!(e(&|m| m.ends = vec![2, 5]), Error::Shape);
    assert_eq!(e(&|m| m.ends = vec![2, 3]), Error::Shape);
    assert_eq!(e(&|m| m.ends = vec![3, 2]), Error::Shape);
    assert_eq!(e(&|m| m.ends = vec![2, 2, 4]), Error::EmptyBatch);
    assert_eq!(e(&|m| m.ends = vec![0, 4]), Error::EmptyBatch);
    assert_eq!(e(&|m| m.rows[2] = 4), Error::BadIndex);
    assert_eq!(e(&|m| m.picks[1] = 2), Error::BadPick);
    assert_eq!(e(&|m| m.picks.push(0)), Error::BadPick);
    assert_eq!(e(&|m| m.picks.truncate(1)), Error::BadPick);
    assert_eq!(e(&|m| (m.ends, m.picks) = (vec![4], vec![1, 1])), Error::BadPick);
    assert_eq!(e(&|m| m.o.reassignment_ratio = 0.0), Error::BadPick);
    // no batches at all: only the labels
    let none = Mini { rows: vec![], ends: vec![], picks: vec![], ..mini() }.run();
    assert_eq!((none.steps, none.labels, none.inertia, none.smoothed, none.stop), (0, vec![0, 0, 1, 1], 2.0, None, MiniBatchStop::Batches));
}

#[test]
fn errors_of_the_others() {
    let e = |change: &dyn Fn(&mut Bi)| {
        let mut b = bi();
        change(&mut b);
        b.run_with(&mut { GO }).err()
    };
    assert_eq!(e(&|_| ()), None);
    assert_eq!(e(&|b| b.k = 0), Some(Error::NoClusters));
    assert_eq!(e(&|b| b.k = 5), Some(Error::TooFewPoints));
    assert_eq!(e(&|b| b.n = 3), Some(Error::Shape));
    assert_eq!(e(&|b| b.w = Some(vec![1.0])), Some(Error::Shape));
    assert_eq!(e(&|b| b.w = Some(vec![0.0; 4])), Some(Error::ZeroWeight));
    assert_eq!(e(&|b| b.w = Some(vec![1.0, 1e-200, 1.0, 1.0])), Some(Error::WeightRange));
    assert_eq!(e(&|b| b.w = Some(vec![1.0, -1.0, 1.0, 1.0])), Some(Error::BadWeight));
    assert_eq!(e(&|b| b.x[0] = f64::NAN), Some(Error::NotFinite));
    assert_eq!(e(&|b| b.o.max_iter = 0), Some(Error::BadOption));
    assert_eq!(e(&|b| b.o.trials = 0), Some(Error::BadOption));
    for tol in [f64::NAN, f64::INFINITY, -1.0] {
        assert_eq!(e(&|b| b.o.tol = tol), Some(Error::BadOption));
    }
    assert_eq!(e(&|b| b.o.trials = 2), Some(Error::BadDraw));
    assert_eq!(e(&|b| b.o.trials = usize::MAX), Some(Error::BadDraw));
    for u in [1.0, -1e-9, f64::NAN] {
        assert_eq!(e(&|b| b.draws[3] = u), Some(Error::BadDraw));
    }
    let tree = bi().run().tree;
    assert_eq!((tree.leaves(), tree.columns(), tree.nodes().len(), tree.center(5)), (3, 1, 5, None));
    let p = |y: &[f64], n| tree.predict(y, n, &mut { GO });
    assert_eq!(p(&[], 0), Ok((vec![], vec![])));
    assert_eq!((p(&[1.0], 2), p(&[f64::NAN], 1), p(&[f64::INFINITY], 1)), (Err(Error::Shape), Err(Error::NotFinite), Err(Error::NotFinite)));

    let e = |change: &dyn Fn(&mut Ball)| {
        let mut b = ball();
        change(&mut b);
        b.run_with(&mut { GO }).err()
    };
    assert_eq!(e(&|_| ()), None);
    assert_eq!(e(&|b| b.k = 0), Some(Error::NoClusters));
    assert_eq!(e(&|b| b.k = 3), Some(Error::TooFewPoints));
    assert_eq!(e(&|b| b.n = 3), Some(Error::Shape));
    assert_eq!(e(&|b| b.start.push(1.0)), Some(Error::Shape));
    assert_eq!(e(&|b| b.w = Some(vec![1.0])), Some(Error::Shape));
    assert_eq!(e(&|b| b.w = Some(vec![0.0; 2])), Some(Error::ZeroWeight));
    assert_eq!(e(&|b| b.w = Some(vec![1.0, 1e-200])), Some(Error::WeightRange));
    assert_eq!(e(&|b| b.w = Some(vec![1.0, f64::NAN])), Some(Error::BadWeight));
    assert_eq!(e(&|b| b.x[0] = f64::NAN), Some(Error::NotFinite));
    assert_eq!(e(&|b| b.start[0] = f64::INFINITY), Some(Error::NotFinite));
    assert_eq!(e(&|b| (b.x[2], b.x[3]) = (0.0, -0.0)), Some(Error::ZeroRow(1)));
    assert_eq!(e(&|b| b.start[1] = 0.0), Some(Error::ZeroCenter(0)));
    assert_eq!(e(&|b| b.o.max_iter = 0), Some(Error::BadOption));
    for tol in [f64::NAN, f64::INFINITY, -1.0] {
        assert_eq!(e(&|b| b.o.tol = tol), Some(Error::BadOption));
    }
}

/// SPEC.md, Section 7: of several faults the first in this order is reported. Each step mends the first fault.
#[test]
fn order_of_errors() {
    let nan = f64::NAN;
    let mut m = Mini { x: vec![nan; 4], n: 3, d: 1, k: 0, w: Some(vec![-1.0]), start: vec![nan], counts: None, rows: vec![9; 4], ends: vec![2, 3], picks: vec![9], o: MiniBatchOptions { tol: nan, ..Default::default() } };
    let mut next = |want: Error, mend: &dyn Fn(&mut Mini)| {
        assert_eq!(m.run_with(&mut { GO }), Err(want));
        mend(&mut m);
    };
    next(Error::NoClusters, &|m| m.k = 5);
    next(Error::Shape, &|m| m.n = 4);
    next(Error::TooFewPoints, &|m| m.k = 2);
    next(Error::BadOption, &|m| m.o.tol = 0.0);
    next(Error::Shape, &|m| (m.start, m.w) = (vec![nan; 2], Some(vec![-1.0; 4])));
    next(Error::Shape, &|m| m.ends = vec![2, 4]);
    next(Error::BadIndex, &|m| m.rows = vec![0; 4]);
    next(Error::BadPick, &|m| m.picks = vec![0, 0]);
    next(Error::NotFinite, &|m| m.x = vec![0.0; 4]);
    next(Error::NotFinite, &|m| m.start = vec![0.0; 2]);
    next(Error::BadWeight, &|m| m.w = Some(vec![0.0; 4]));
    next(Error::ZeroWeight, &|m| m.w = None);
    assert!(m.run_with(&mut { GO }).is_ok());

    let mut b = Bi { x: vec![nan; 4], n: 3, d: 1, k: 0, w: Some(vec![-1.0]), draws: vec![2.0], o: BisectingOptions { trials: 0, ..Default::default() } };
    let mut next = |want: Error, mend: &dyn Fn(&mut Bi)| {
        assert_eq!(b.run_with(&mut { GO }), Err(want));
        mend(&mut b);
    };
    next(Error::NoClusters, &|b| b.k = 5);
    next(Error::Shape, &|b| b.n = 4);
    next(Error::TooFewPoints, &|b| b.k = 2);
    next(Error::BadOption, &|b| b.o.trials = 1);
    next(Error::Shape, &|b| b.w = Some(vec![-1.0; 4]));
    next(Error::BadDraw, &|b| b.draws = vec![2.0; 2]);
    next(Error::BadDraw, &|b| b.draws = vec![0.5; 2]);
    next(Error::NotFinite, &|b| b.x = vec![0.0; 4]);
    next(Error::BadWeight, &|b| b.w = None);
    assert!(b.run_with(&mut { GO }).is_ok());

    let mut b = Ball { x: vec![nan; 4], n: 3, d: 1, k: 0, w: Some(vec![-1.0]), start: vec![nan], o: SphericalOptions { max_iter: 0, tol: 0.0 } };
    let mut next = |want: Error, mend: &dyn Fn(&mut Ball)| {
        assert_eq!(b.run_with(&mut { GO }), Err(want));
        mend(&mut b);
    };
    next(Error::NoClusters, &|b| b.k = 5);
    next(Error::Shape, &|b| b.n = 4);
    next(Error::TooFewPoints, &|b| b.k = 2);
    next(Error::BadOption, &|b| b.o.max_iter = 9);
    next(Error::Shape, &|b| (b.start, b.w) = (vec![nan; 2], Some(vec![-1.0; 4])));
    next(Error::NotFinite, &|b| b.x = vec![0.0; 4]);
    next(Error::NotFinite, &|b| b.start = vec![0.0; 2]);
    next(Error::BadWeight, &|b| b.w = None);
    next(Error::ZeroRow(0), &|b| b.x = vec![1.0; 4]);
    next(Error::ZeroCenter(0), &|b| b.start = vec![1.0; 2]);
    assert!(b.run_with(&mut { GO }).is_ok());
}

/// What was refused before as too large goes on to the first poll, which stops it; so nothing here is computed, and the pages of the zeros are never touched.
/// Refused is only what the arithmetic can't take.
#[test]
fn sizes() {
    let z = vec![0f64; 100_000_001];
    let none = Batches { rows: &[], ends: &[], picks: &[] };
    let o = MiniBatchOptions { reassignment_ratio: 0.0, ..Default::default() };
    let first = |n: usize, d: usize, k: usize, b: &Batches| mini_batch(&dense(&z[..n * d], n, d), None, &z[..k * d], None, k, b, &o, &mut || true).unwrap_err();
    let second = |n: usize, d: usize, k: usize| bisecting(&dense(&z[..n * d], n, d), None, k, &z[..2 * (k - 1)], &Default::default(), &mut || true).unwrap_err();
    let third = |n: usize, d: usize, k: usize| spherical(&dense(&z[..n * d], n, d), None, &z[..k * d], k, &Default::default(), &mut || true).unwrap_err();
    for (n, d, k) in [(100_000_001, 1, 1), (3, (1 << 20) + 1, 3), (100_000, 100, 10_001), ((1 << 18) + 1, 1, (1 << 18) + 1), (1, 100_000_001, 1)] {
        assert_eq!((first(n, d, k, &none), second(n, d, k), third(n, d, k)), (Error::Cancelled, Error::Cancelled, Error::Cancelled), "{n} {d} {k}");
    }
    let tree = Bi { k: 2, draws: vec![0.5; 2], ..bi() }.run().tree;
    assert_eq!(tree.predict(&z, z.len(), &mut || true), Err(Error::Cancelled));
    // 2^48 squares in a sum are admitted, one row of a batch more is not
    assert_eq!((MAX_ROWS, MAX_LEAVES, MAX_SQUARES), (1 << 32, 1 << 31, 1 << 48));
    let rows = vec![0u32; (1 << 24) + 1];
    let batch = |r: usize| first(1, 1 << 24, 1, &Batches { rows: &rows[..r], ends: &[r], picks: &[] });
    assert_eq!((batch(1 << 24), batch((1 << 24) + 1)), (Error::Cancelled, Error::TooLarge));
}

/// Rows of many columns are gone through in pieces, with a poll after each. The points differ in their first columns only, so the
/// results are those of these columns alone.
#[test]
fn long_rows() {
    let (n, d, k) = (6, 3 * (1 << 16) + 5, 2);
    let mut r = Rng(41);
    let narrow = r.matrix(2, n, 3);
    let mut wide = vec![0.0; n * d];
    // the three columns lie at the start, over the edge of a piece, and at the end
    for (x, y) in narrow.chunks(3).zip(wide.chunks_mut(d)) {
        (y[0], y[1 << 16], y[d - 1]) = (x[0], x[1], x[2]);
    }
    let few = |c: &[f64], shift: f64| -> Vec<f64> { c.chunks(d).flat_map(|c| [c[0], c[1 << 16], c[d - 1]]).map(|x| x * shift).collect() };
    let same = |a: &[f64], b: &[f64]| assert!(a.len() == b.len() && a.iter().zip(b).all(|(a, b)| (a - b).abs() <= 1e-12 * b.abs().max(1.0)), "{a:?} {b:?}");
    let w = Some(vec![1.0, 2.0, 3.0, 1.0, 0.5, 1.0]);
    let polls = |f: &dyn Fn(&mut dyn FnMut() -> bool) -> Option<Error>| {
        let mut total = 0;
        assert_eq!(f(&mut || { total += 1; false }), None);
        for stop in [1, total / 2, total - 1, total] {
            let mut calls = 0;
            assert_eq!((f(&mut || { calls += 1; calls >= stop }), calls), (Some(Error::Cancelled), stop));
        }
        total
    };
    let rows = vec![0, 1, 2, 3, 4, 5, 5, 0];
    let mut counts = Vec::new();
    // (the second time all numbers are scaled)
    for scale in [1.0, 2f64.powi(-300)] {
        let at = |x: &[f64]| -> Vec<f64> { x.iter().map(|x| x * scale).collect() };
        let o = MiniBatchOptions { tol: 1e-9, reassignment_ratio: 1.0, ..Default::default() };
        let mini = |x: &[f64], d: usize| Mini { x: at(x), n, d, k, w: w.clone(), start: at(&x[..k * d]), counts: Some(vec![0.0, 9.0]), rows: rows.clone(), ends: vec![4, 8], picks: vec![0, 1, 2, 3], o };
        let (a, b) = (mini(&wide, d), mini(&narrow, 3));
        counts.push(polls(&|f| a.run_with(f).err()));
        let (a, b) = (a.run(), b.run());
        assert_eq!((&a.labels, a.steps, a.replaced, &a.counts), (&b.labels, b.steps, b.replaced, &b.counts));
        assert!(a.replaced > 0);
        same(&few(&a.centers, 1.0 / scale), &b.centers.iter().map(|x| x / scale).collect::<Vec<_>>());

        let bi = |x: &[f64], d: usize| Bi { x: at(x), n, d, k: 3, w: w.clone(), draws: vec![0.2, 0.7, 0.4, 0.5], o: BisectingOptions { tol: 1e-9, ..Default::default() } };
        let (a, b) = (bi(&wide, d), bi(&narrow, 3));
        counts.push(polls(&|f| a.run_with(f).err()));
        let (y, z) = (a.x.clone(), b.x.clone());
        let (a, b) = (a.run(), b.run());
        assert_eq!((&a.labels, &a.sizes, &a.splits), (&b.labels, &b.sizes, &b.splits));
        same(&few(&a.centers, 1.0 / scale), &b.centers.iter().map(|x| x / scale).collect::<Vec<_>>());
        counts.push(polls(&|f| a.tree.predict(&y, n, f).err()));
        assert_eq!(a.tree.predict(&y, n, &mut { GO }), b.tree.predict(&z, n, &mut { GO }));

        let ball = |x: &[f64], d: usize| Ball { x: at(x), n, d, k, w: w.clone(), start: at(&x[..k * d]), o: SphericalOptions { max_iter: 3, tol: 0.0 } };
        let (a, b) = (ball(&wide, d), ball(&narrow, 3));
        counts.push(polls(&|f| a.run_with(f).err()));
        let (a, b) = (a.run(), b.run());
        assert_eq!(a.labels, b.labels);
        same(&few(&a.centers, 1.0), &b.centers);
        same(&[a.objective], &[b.objective]);
    }
    // (a poll or two for each piece read: a loop that goes through a row without one shows)
    assert_eq!(counts, [280, 565, 186, 358, 306, 594, 210, 358]);
}

/// The tree as arrays and back; arrays that are not a tree are refused.
#[test]
fn trees_as_parts() {
    let mut r = Rng(42);
    for scale in [1.0, 1e-200, 1e300] {
        let (n, d, k) = (60, 3, 9);
        let x: Vec<f64> = r.matrix(2, n, d).iter().map(|x| x * scale).collect();
        let tree = Bi { x: x.clone(), n, d, k, w: None, draws: (0..2 * k - 2).map(|_| r.unit()).collect(), o: Default::default() }.run().tree;
        let (nodes, centers, shift, top) = tree.clone().into_parts();
        let make = |nodes: &[Node], centers: &[f64], shift, top| Tree::from_parts(d, nodes.to_vec(), centers.to_vec(), shift, top, &mut { GO });
        assert_eq!(make(&nodes, &centers, shift, top), Ok(tree));
        let broken = |change: &dyn Fn(&mut Vec<Node>)| {
            let mut nodes = nodes.clone();
            change(&mut nodes);
            make(&nodes, &centers, shift, top).err()
        };
        let leaf = nodes.iter().position(|v| *v == Node::Leaf(0)).unwrap();
        for change in [
            &|v: &mut Vec<Node>| v[0] = Node::Split([0, 1]),
            &|v| v[0] = Node::Split([1, 1]),
            &|v| v[0] = Node::Split([1, 99]),
            &|v| v[leaf] = Node::Leaf(1),
            &|v| v[leaf] = Node::Leaf(9),
            &|v| v[0] = Node::Leaf(0),
            &|v| v.truncate(16),
            &|v| v.clear(),
        ] as [&dyn Fn(&mut Vec<Node>); 8] {
            assert_eq!(broken(change), Some(Error::Shape));
        }
        assert_eq!(make(&nodes, &centers[1..], shift, top), Err(Error::Shape));
        assert_eq!(make(&nodes, &centers, shift + 1, top), Err(Error::Shape));
        assert_eq!(make(&nodes, &centers, shift, f64::NAN), Err(Error::Shape));
        assert_eq!(make(&nodes, &centers, shift, -top), Err(Error::Shape));
        let mut bad = centers.clone();
        bad[4] = f64::NAN;
        assert_eq!(make(&nodes, &bad, shift, top), Err(Error::NotFinite));
        assert_eq!(Tree::from_parts(d, nodes.clone(), centers.clone(), shift, top, &mut || true), Err(Error::Cancelled));
    }
}

/// The counts don't depend on the machine; so leaving out one loop shows, and so does needless work.
#[test]
fn every_loop_polls() {
    let mut r = Rng(40);
    let mut wrong = 0;
    let mut polls = |name: &str, least: usize, f: &dyn Fn(&mut dyn FnMut() -> bool) -> Option<Error>| {
        let mut total = 0;
        assert_eq!(f(&mut || { total += 1; false }), None, "{name}");
        println!("{name}: {total} polls, {least} wanted");
        wrong += usize::from(total != least);
        for stop in [1, total, total / 2, 2, total / 4, 3 * total / 4, total - 1].into_iter().take(if rounds(20) == 20 { 7 } else { 2 }) {
            let mut calls = 0;
            let e = f(&mut || { calls += 1; calls >= stop.max(1) });
            assert_eq!((e, calls), (Some(Error::Cancelled), stop.max(1)), "{name} at {stop} of {total}");
        }
    };
    let n = 300_000;
    let (x, narrow, wide) = (r.matrix(2, n, 9), r.matrix(2, n, 2), r.matrix(2, 30, 40_000));
    let w: Vec<f64> = (0..n).map(|_| r.unit() + 0.1).collect();
    let mut m = Mini { x: x.clone(), n, d: 9, k: 12, w: Some(w.clone()), start: x[..108].to_vec(), counts: None, rows: vec![], ends: vec![], picks: vec![], o: MiniBatchOptions { tol: 1e-9, max_no_improvement: None, ..Default::default() } };
    m.draw(&mut r, &[50_000; 5]);
    polls("mini-batch", 1120, &|f| m.run_with(f).err());
    let mut m = Mini { x: narrow[..n].to_vec(), d: 1, k: 1, start: vec![0.0], w: None, ..m };
    m.draw(&mut r, &[3_000_000]);
    polls("one long batch", 516, &|f| m.run_with(f).err());
    m.draw(&mut r, &[1; 200_000]);
    polls("many short batches", 65, &|f| m.run_with(f).err());
    // 20 000 centres, all but one light
    let k = 20_000;
    let o = MiniBatchOptions { tol: 0.0, max_no_improvement: None, ..Default::default() };
    let mut m = Mini { x: narrow[..k].to_vec(), n: k, k, start: (0..k).map(|j| if j == 0 { 0.0 } else { 100.0 + j as f64 }).collect(), o, ..m };
    m.draw(&mut r, &[50; 12]);
    polls("replacement", 5912, &|f| m.run_with(f).err());
    let mut m = Mini { x: wide.clone(), n: 30, d: 40_000, k: 9, start: wide[..360_000].iter().map(|x| x * 1e-200).collect(), counts: Some(vec![1.0; 9]), ..m };
    m.draw(&mut r, &[20; 3]);
    let m = Mini { x: wide.iter().map(|x| x * 1e-200).collect(), ..m };
    polls("few long rows, scaled", 518, &|f| m.run_with(f).err());

    let p = Bi { x: x.clone(), n, d: 9, k: 4, w: Some(w.clone()), draws: vec![0.3; 12], o: BisectingOptions { trials: 2, max_iter: 2, tol: 1e-9, ..Default::default() } };
    polls("bisecting", 2572, &|f| p.run_with(f).err());
    let tree = p.run().tree;
    polls("prediction", 414, &|f| tree.predict(&x, n, f).err());
    let p = Bi { x: vec![1.0; n], d: 1, k: 2, w: None, draws: vec![0.5; 2], o: Default::default(), ..p };
    polls("nothing to split", 38, &|f| p.run_with(f).err());
    let k = 1500;
    let p = Bi { x: (0..k).map(|i| i as f64).collect(), n: k, k, draws: vec![0.5; 2 * k - 2], ..p };
    polls("every point a leaf", 22, &|f| p.run_with(f).err());
    let p = Bi { x: wide.clone(), n: 30, d: 40_000, k: 3, draws: vec![0.5; 4], ..p };
    polls("few long rows split", 217, &|f| p.run_with(f).err());
    let p = Bi { x: vec![0.0, 1.0], n: 2, d: 1, k: 2, o: BisectingOptions { trials: 1_000_000, max_iter: 1, ..Default::default() }, draws: vec![0.5; 2_000_000], ..p };
    polls("many draws", 489, &|f| p.run_with(f).err());

    let b = Ball { x: x.clone(), n, d: 9, k: 12, w: Some(w), start: x[..108].to_vec(), o: SphericalOptions { max_iter: 2, tol: 0.0 } };
    polls("spherical", 2074, &|f| b.run_with(f).err());
    let b = Ball { x: narrow[..4000].to_vec(), n: 2000, d: 2, k: 1000, w: None, start: narrow[..2000].to_vec(), ..b };
    polls("many directions", 186, &|f| b.run_with(f).err());
    let b = Ball { start: wide[..360_000].to_vec(), x: wide, n: 30, d: 40_000, k: 9, ..b };
    polls("long directions", 483, &|f| b.run_with(f).err());
    assert_eq!(wrong, 0, "other poll counts");
}
