mod common;
use common::*;
use roll_order::*;

fn windows(g: &mut Rng, n: usize) -> Windows {
    let c = CLOSED[g.below(4)];
    match g.below(5) {
        0 | 1 => { let w = g.upto(&[4, 40, 300]); Windows::fixed(n, w, g.below(2) == 0, c, 1 + g.upto(&[1, 1, 9, 200])).unwrap() }
        2 => Windows::expanding(n),
        3 => {
            let mut t = 0i64;
            let times: Vec<i64> = (0..n).map(|_| { t += g.below([1, 2, 5, 90][(t as usize / 50) % 4]) as i64; t }).collect();
            Windows::time(&times, 1 + g.below(120) as i64, g.below(2) == 0, c, &mut || false).unwrap()
        }
        _ => {
            let m = g.below(2 * n + 2);
            let mut l = || { let mut v: Vec<usize> = (0..m).map(|_| g.below(n + 1)).collect(); v.sort(); v };
            let (a, b) = (l(), l());
            if m % 2 == 0 { Windows::listed(n, a.iter().zip(&b).map(|(a, b)| *a.min(b)).collect(), b, &mut || false).unwrap() }
            else { Windows::listed(n, a, b, &mut || false).unwrap() }
        }
    }
}

#[test]
fn against_direct() {
    let mut g = Rng(1);
    let ops = all_ops();
    let mut results = 0;
    for round in 0..300 {
        let n = g.below([3, 70, 400][round % 3]);
        let kind = g.below(6);
        // integers and quarters: every interpolation used here is exact in plain arithmetic
        let x: Vec<f64> = (0..n).map(|i| match kind {
            0 => g.below(5) as f64 - 2.0,
            1 => g.below(1 << 20) as f64 / 4.0,
            2 => i as f64,
            3 => -(i as f64),
            4 => [0.0, -0.0, 1.0, f64::NAN, f64::INFINITY, f64::NEG_INFINITY][g.below(6)],
            _ => if g.below(4) == 0 { f64::NAN } else { g.below(50) as f64 },
        }).collect();
        let w = windows(&mut g, n);
        let o = Options { min_periods: g.below(5), missing: if g.below(3) == 0 { Missing::Propagate } else { Missing::Omit }, infinite_is_missing: g.below(2) == 0 };
        for (&op, b) in ops.iter().zip(direct_all(&x, &w, &ops, &o)) {
            let a = run(&x, &w, op, &o).unwrap();
            assert!(same(&a, &b), "{op:?} {o:?} {w:?}\n{x:?}\n{a:?}\n{b:?}");
            results += a.len();
        }
    }
    println!("{results} results");
    assert!(results > 500_000);
}

/// Sizes around the words of the bitmap, the smallest chunk and the sorted runs of 65536.
#[test]
fn sizes_at_the_bounds() {
    let mut g = Rng(2);
    for w in [1, 2, 31, 32, 33, 63, 64, 65, 127, 128, 129, 1023, 1024, 1025] {
        for n in [w, 2 * w - 1, 2 * w, 2 * w + 1, 4 * w + 3] {
            let x: Vec<f64> = (0..n).map(|_| g.below(3 * n) as f64).collect();
            // every window up to 129 rows; of the longer ones every 17th, though all rows still enter and leave one by one
            let win = Windows::fixed(n, w, false, Closed::Right, if w > 129 { 17 } else { 1 }).unwrap();
            let ops = [Op::Median, Op::Quantile(0.25, Interpolation::Linear), Op::Rank(RankOptions::default())];
            for (&op, want) in ops.iter().zip(direct_all(&x, &win, &ops, &Options::default())) {
                assert!(same(&run(&x, &win, op, &Options::default()).unwrap(), &want), "{w} {n}");
            }
        }
    }
    for w in [32767, 32768, 32769, 65536] {
        let n = 5 * w / 2;
        let x: Vec<f64> = (0..n).map(|_| g.below(n / 2) as f64).collect();
        let win = Windows::fixed(n, w, false, Closed::Right, w / 2 + 1).unwrap();
        let ops = [Op::Median, Op::Max, Op::Rank(RankOptions::default())];
        for (&op, want) in ops.iter().zip(direct_all(&x, &win, &ops, &Options::default())) {
            assert!(same(&run(&x, &win, op, &Options::default()).unwrap(), &want), "{w}");
        }
    }
}

#[test]
fn identities() {
    let mut g = Rng(3);
    let f = |g: &mut Rng| f64::from_bits(g.next()); // any bits: subnormal, huge, infinite, NaN
    for _ in 0..100 {
        let n = 1 + g.below(150);
        let x: Vec<f64> = (0..n).map(|_| f(&mut g)).collect();
        let neg: Vec<f64> = x.iter().map(|v| -v).collect();
        let (w, o) = (windows(&mut g, n), Options::default());
        let q = |x: &[f64], q: f64, how| run(x, &w, Op::Quantile(q, how), &o).unwrap();
        let minus = |v: Vec<f64>| v.iter().map(|v| -v).collect::<Vec<_>>();
        let (lo, hi, med) = (run(&x, &w, Op::Min, &o).unwrap(), run(&x, &w, Op::Max, &o).unwrap(), run(&x, &w, Op::Median, &o).unwrap());
        assert!(same(&lo, &minus(run(&neg, &w, Op::Max, &o).unwrap())));
        assert!(same(&med, &minus(run(&neg, &w, Op::Median, &o).unwrap())));
        for how in HOW {
            assert!(same(&q(&x, 0.0, how), &lo) && same(&q(&x, 1.0, how), &hi));
        }
        assert!(same(&q(&x, 0.5, Interpolation::Linear), &med) && same(&q(&x, 0.5, Interpolation::Midpoint), &med));
        // monotone in q; lower <= linear <= higher; NaN only with too few observations or between infinities
        let mut last = lo.clone();
        for k in 1..=20 {
            let p = k as f64 / 20.0;
            let (l, a, b) = (q(&x, p, Interpolation::Linear), q(&x, p, Interpolation::Lower), q(&x, p, Interpolation::Higher));
            for i in 0..l.len() {
                if l[i].is_nan() {
                    assert!(lo[i].is_nan() || (a[i] == f64::NEG_INFINITY && b[i] == f64::INFINITY));
                } else {
                    assert!(a[i] <= l[i] && l[i] <= b[i] && last[i] <= l[i]);
                    last[i] = l[i];
                }
            }
        }
        // ascending min rank + descending max rank = count + 1
        let rank = |ties, ascending, pct| run(&x, &w, Op::Rank(RankOptions { ties, ascending, pct, of: RankOf::Last }), &o).unwrap();
        let (a, b, c, p) = (rank(Ties::Min, true, false), rank(Ties::Max, false, false), rank(Ties::Average, true, false), rank(Ties::Average, true, true));
        for i in 0..a.len() {
            if a[i].is_nan() { continue }
            let (s, e) = w.bounds(i).unwrap();
            let m = x[s..e].iter().filter(|v| !v.is_nan()).count() as f64;
            assert_eq!(a[i] + b[i], m + 1.0);
            assert_eq!(p[i], c[i] / m);
        }
    }
}

#[test]
fn values_at_the_edges() {
    let two = |a: f64, b: f64, q: f64, how| run(&[a, b], &Windows::expanding(2), Op::Quantile(q, how), &Options::default()).unwrap()[1];
    let (inf, max) = (f64::INFINITY, f64::MAX);
    for how in [Interpolation::Linear, Interpolation::Midpoint] {
        for q in [0.5, 0.3, 1e-300] {
            assert_eq!(two(inf, inf, q, how), inf);
            assert_eq!(two(-inf, -inf, q, how), -inf);
            assert_eq!(two(-inf, 1.0, q, how), -inf);
            assert_eq!(two(1.0, inf, q, how), inf);
            assert!(two(inf, -inf, q, how).is_nan());
            assert_eq!(two(max, max, q, how), max);
        }
        assert_eq!(two(max, -max, 0.5, how).to_bits(), 0);
        assert_eq!(two(0.0, -0.0, 0.5, how).to_bits(), 0);
        assert_eq!(two(-0.0, -0.0, 0.5, how).to_bits(), 1 << 63);
    }
    assert_eq!(two(-max, max, 0.75, Interpolation::Linear), max / 2.0);
    let z = |op| run(&[-0.0, 0.0, -0.0], &Windows::expanding(3), op, &Options::default()).unwrap()[2];
    assert_eq!(z(Op::Min).to_bits(), 1 << 63);
    assert_eq!(z(Op::Max).to_bits(), 0);
    assert_eq!(z(Op::Rank(RankOptions::default())), 2.0);
}

/// A quantile this close to 0 has a fraction near or below the smallest normal double, where the quick path's error terms
/// underflow: without its bound f >= 2^-100 some of these results are wrong. From 0 the value is b f, one rounding.
#[test]
fn tiny_fractions() {
    for b in [0.1, 0.3, 0.7, 1.1, 1.0 / 3.0, 3.3] {
        for q in [1e-310, 1e-312, 1e-315, 1.7e-311, 7e-309, 1.1e-308, 2.3e-308, 1e-40, 1e-30] {
            let r = run(&[b, 0.0], &Windows::expanding(2), Op::Quantile(q, Interpolation::Linear), &Options::default()).unwrap();
            assert_eq!(r[1].to_bits(), (b * q).to_bits(), "{b} {q:e}: {:e}", r[1]);
        }
    }
}

/// The limit itself is tested without memory in src/lib.rs, `row_limit`; this is the same through the public functions.
/// Row numbers are kept in 32 bits. The series are 32 GB of zero pages that are never touched: one window of one row.
#[test]
fn most_rows() {
    assert_eq!(MAX_ROWS, 4_294_967_294);
    #[cfg(target_pointer_width = "64")]
    {
        let n = MAX_ROWS + 1;
        if Vec::<f64>::new().try_reserve_exact(n).is_err() {
            println!("not run through the public functions: no address space for 2^32 - 1 rows");
            return;
        }
        let x = vec![0.0; n];
        for (n, want) in [(n, Err(Error::TooLong)), (n - 1, Ok(vec![0.0]))] {
            let w = Windows::fixed(n, 1, false, Closed::Right, usize::MAX).unwrap();
            for op in [Op::Min, Op::Median] {
                assert_eq!(run(&x[..n], &w, op, &Options::default()), want, "{n} {op:?}");
            }
        }
    }
}

#[test]
fn errors_and_cancel() {
    let no = &mut || false;
    let (o, w) = (Options::default(), Windows::expanding(2));
    assert_eq!(rolling_min(&[1.0], &w, &o, no), Err(Error::Length { expected: 2, found: 1 }));
    for q in [-0.1, 1.1, f64::NAN, f64::INFINITY] {
        assert_eq!(rolling_quantile(&[1.0, 2.0], &w, q, Interpolation::Linear, &o, no), Err(Error::Quantile));
    }
    assert_eq!(Windows::fixed(3, 1, false, Closed::Right, 0), Err(Error::ZeroStep));
    assert_eq!(Windows::time(&[1], 0, false, Closed::Right, no), Err(Error::Width));
    assert_eq!(Windows::time(&[1, 3, 2], 5, false, Closed::Right, no), Err(Error::TimesDecrease { row: 2 }));
    assert_eq!(Windows::listed(3, vec![0, 1], vec![1], no), Err(Error::Length { expected: 2, found: 1 }));
    assert_eq!(Windows::listed(3, vec![0, 1], vec![2, 1], no), Err(Error::BoundsDecrease { result: 1 }));
    assert_eq!(Windows::listed(3, vec![0], vec![4], no), Err(Error::BoundOutside { result: 0 }));
    // extreme parameters
    for c in CLOSED {
        for center in [false, true] {
            let w = Windows::fixed(5, usize::MAX, center, c, usize::MAX).unwrap();
            assert_eq!((w.len(), w.row(0), w.row(1)), (1, Some(0), None));
            let w = Windows::time(&[i64::MIN, 0, i64::MAX], i64::MAX, center, c, no).unwrap();
            assert_eq!(w.len(), 3);
        }
    }
    let w = Windows::around(3, usize::MAX, usize::MAX);
    assert_eq!(w.bounds(1), Some((0, 3)));
    for f in [rolling_min, rolling_median] {
        assert_eq!(f(&[], &Windows::expanding(0), &o, no), Ok(vec![]));
    }
    // a cancel at the k-th question stops there
    let n = 300_000;
    let x: Vec<f64> = (0..n).map(|i| (i * 7919 % n) as f64).collect();
    let w = Windows::expanding(n);
    for op in 0..3 {
        for stop in [1, 2, 9, 30] {
            let mut asked = 0;
            let mut c = || { asked += 1; asked == stop };
            let r = match op {
                0 => rolling_max(&x, &w, &o, &mut c),
                1 => rolling_median(&x, &w, &o, &mut c),
                _ => rolling_rank(&x, &w, &RankOptions::default(), &o, &mut c),
            };
            assert_eq!(r, Err(Error::Cancelled), "{op} {stop}");
            assert_eq!(asked, stop);
        }
    }
}

/// Every linear pass asks once in 2^13 steps: the questions are counted against the steps that each pass must take.
/// tools/mutants.py removes the counting from one loop at a time; this test then fails.
#[test]
fn questions_are_asked_in_every_pass() {
    let n = 1 << 18;
    let unit = n / (1 << 13); // questions of one pass over n rows
    let o = Options::default();
    let asked = |x: &[f64], start: Vec<usize>, end: Vec<usize>, op: usize| {
        let w = Windows::listed(n, start, end, &mut || false).unwrap();
        let mut k = 0;
        let mut c = || { k += 1; false };
        match op {
            0 => rolling_min(x, &w, &o, &mut c),
            1 => rolling_max(x, &w, &o, &mut c),
            2 => rolling_median(x, &w, &o, &mut c),
            _ => rolling_rank(x, &w, &RankOptions::default(), &o, &mut c),
        }.unwrap();
        k
    };
    let at_least = |got: usize, passes: usize| assert!(got + 3 >= passes * unit && got <= passes * unit + 24, "{got} for {passes} passes of {unit}");
    let up: Vec<f64> = (0..n).map(|i| i as f64).collect();
    let down: Vec<f64> = up.iter().map(|v| -v).collect();
    let (mut low, mut high) = (up.clone(), down.clone());
    (low[n - 1], high[n - 1]) = (-1.0, 1.0);
    for (op, x, low) in [(0, &up, &low), (1, &down, &high)] {
        at_least(asked(x, vec![0], vec![n], op), 2); // enter; move while the wedge grows
        at_least(asked(low, vec![0], vec![n], op), 3); // and one row pops all others at the back
        at_least(asked(x, vec![0, n - 1], vec![n, n], op), 4); // rows leave; the front pops them
    }
    // fill and collect places, two levels of merging, invert, insert; 4 sorted runs ask once each
    let same = vec![1.0; n];
    let runs = |got: usize, passes: usize| at_least(got - 4, passes);
    for x in [&same, &up, &down] {
        runs(asked(x, vec![0], vec![n], 2), 6);
        runs(asked(x, vec![0, n], vec![n, n], 2), 7); // rows leave
    }
    // the question after each sorted run shows only with more runs: 16, and four levels of merging
    {
        let (n, unit) = (1 << 20, (1 << 20) / (1 << 13));
        let (x, mut k) = (vec![1.0; n], 0);
        rolling_median(&x, &Windows::listed(n, vec![0], vec![n], &mut || false).unwrap(), &o, &mut || { k += 1; false }).unwrap();
        assert!(k + 3 >= 8 * unit + 16 && k <= 8 * unit + 40, "{k}");
    }
    // windows without rows
    for op in 0..4 {
        at_least(asked(&up, vec![0; n], vec![0; n], op), 1);
    }
    // making windows: check the bounds; check the times, one step a row, move the start, move the end
    let count = |f: &dyn Fn(&mut dyn FnMut() -> bool)| { let mut k = 0; f(&mut || { k += 1; false }); k };
    let t: Vec<i64> = (0..n as i64).collect();
    at_least(count(&|c| drop(Windows::listed(n, vec![0; n], vec![n; n], c).unwrap())), 1);
    at_least(count(&|c| drop(Windows::time(&t, 1, true, Closed::Neither, c).unwrap())), 4);
    at_least(count(&|c| drop(Windows::time(&t, 1, false, Closed::Right, c).unwrap())), 3);
    // the ties: fill, compare, write
    runs(asked(&same, vec![0], vec![n], 3), 9);
    runs(asked(&up, vec![0], vec![n], 3), 9);
}
