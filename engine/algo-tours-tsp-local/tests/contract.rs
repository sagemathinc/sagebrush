//! The rules of SPEC.md: form of the answers, error cases, conventions, extreme inputs.

use tsp_local::*;

/// The number of rounds: small, so that `cargo test` stays short; with TSP_LOCAL_FULL=1 in the environment the large one.
fn rounds(small: usize, full: usize) -> usize {
    if std::env::var_os("TSP_LOCAL_FULL").is_some() { full } else { small }
}

fn go(inst: &Instance, opt: &Options) -> Result<Solution, Error> {
    solve(inst, opt, &mut || false)
}
fn plain(start: Start<'_>) -> Options<'_> {
    Options { start, improve: Improve::None, ..Options::default() }
}
fn path(start: Option<usize>, end: Option<usize>) -> Shape {
    Shape::Path { start, end }
}

const ALL_IMPROVE: [Improve; 5] =
    [Improve::None, Improve::TwoOpt, Improve::OrOpt, Improve::TwoOptOrOpt, Improve::LinKernighan];
const ALL_START: [Start; 4] = [
    Start::NearestNeighbor { from: None },
    Start::Greedy,
    Start::Savings { hub: None },
    Start::CheapestInsertion { from: None },
];

#[test]
fn tiny() {
    for improve in ALL_IMPROVE {
        for start in ALL_START {
            for shape in [Shape::Closed, path(None, None)] {
                let opt = Options { shape, start, improve, kicks: 5, ..Options::default() };
                let e = go(&Instance::points(2, &[], Rounding::None).unwrap(), &opt).unwrap();
                assert_eq!((e.order.len(), e.length), (0, Length::Real(0.0)));
                let one = go(&Instance::matrix_i64(1, &[7]).unwrap(), &opt).unwrap();
                assert_eq!((one.order, one.length), (vec![0], Length::Int(0)));
                let two = go(&Instance::matrix_i64(2, &[9, 5, 5, 9]).unwrap(), &opt).unwrap();
                let want = if shape == Shape::Closed { 10 } else { 5 };
                assert_eq!((two.order, two.length), (vec![0, 1], Length::Int(want)));
                let three = go(&Instance::matrix_i64(3, &[0, 1, 9, 1, 0, 2, 9, 2, 0]).unwrap(), &opt).unwrap();
                if shape == Shape::Closed {
                    assert_eq!((three.order, three.length), (vec![0, 1, 2], Length::Int(12)));
                } else if improve != Improve::None {
                    assert_eq!((three.order, three.length), (vec![0, 1, 2], Length::Int(3)));
                }
            }
        }
    }
    // one city that is both ends
    let one = Instance::matrix_f64(1, &[0.0]).unwrap();
    let opt = Options { shape: path(Some(0), Some(0)), ..Options::default() };
    assert_eq!(go(&one, &opt).unwrap().order, [0]);
    // two directed cities
    let two = Instance::matrix_i64(2, &[0, 3, 4, 0]).unwrap();
    let opt = Options { shape: path(None, None), improve: Improve::OrOpt, ..Options::default() };
    let s = go(&two, &opt).unwrap();
    assert_eq!((s.order, s.length), (vec![0, 1], Length::Int(3)));
}

#[test]
fn errors() {
    use Error::*;
    let nan = f64::NAN;
    let bad = |r: Result<Instance, Error>| r.err().unwrap();
    assert_eq!(bad(Instance::points(4, &[0.0; 4], Rounding::None)), BadDimension);
    assert_eq!(bad(Instance::points(0, &[], Rounding::None)), BadDimension);
    assert_eq!(bad(Instance::points(2, &[0.0; 3], Rounding::None)), BadShape);
    assert_eq!(bad(Instance::points(2, &[0.0, nan], Rounding::None)), BadEntry(1));
    assert_eq!(bad(Instance::points(2, &[f64::INFINITY, 0.0], Rounding::None)), BadEntry(0));
    assert_eq!(bad(Instance::points(2, &[0.0, 1e302], Rounding::None)), TooLarge(1));
    assert_eq!(bad(Instance::points(2, &[0.0, 2e12], Rounding::Nearest)), TooLarge(1));
    assert_eq!(bad(Instance::matrix_f64(2, &[0.0; 3])), BadShape);
    assert_eq!(bad(Instance::matrix_f64(usize::MAX, &[])), TooManyCities);
    assert_eq!(bad(Instance::matrix_f64(2, &[0.0, 1.0, -1.0, 0.0])), BadEntry(2));
    assert_eq!(bad(Instance::matrix_f64(2, &[nan, 1.0, 1.0, 0.0])), BadEntry(0));
    assert_eq!(bad(Instance::matrix_f64(2, &[0.0, f64::MAX, 1.0, 0.0])), TooLarge(1));
    assert_eq!(bad(Instance::matrix_i64(2, &[0, -1, 1, 0])), BadEntry(1));
    assert_eq!(bad(Instance::matrix_i64(2, &[0, 1, i64::MAX, 0])), TooLarge(2));

    let sym = Instance::matrix_i64(4, &[0, 1, 2, 3, 1, 0, 4, 5, 2, 4, 0, 6, 3, 5, 6, 0]).unwrap();
    let asym = Instance::matrix_i64(3, &[0, 1, 2, 3, 0, 4, 5, 6, 0]).unwrap();
    assert!(sym.is_symmetric() && !asym.is_symmetric());
    let d = Options::default();
    let fails = |inst: &Instance, opt: Options| go(inst, &opt).err().unwrap();
    assert_eq!(fails(&asym, d), NeedsSymmetric);
    assert_eq!(fails(&asym, plain(Start::Savings { hub: None })), NeedsSymmetric);
    assert_eq!(fails(&sym, Options { shape: path(Some(4), None), ..d }), BadEnds);
    assert_eq!(fails(&sym, Options { shape: path(None, Some(4)), ..d }), BadEnds);
    assert_eq!(fails(&sym, Options { shape: path(Some(1), Some(1)), ..d }), BadEnds);
    assert_eq!(fails(&sym, plain(Start::NearestNeighbor { from: Some(4) })), BadStart);
    assert_eq!(fails(&sym, plain(Start::Savings { hub: Some(4) })), BadStart);
    assert_eq!(fails(&sym, plain(Start::CheapestInsertion { from: Some(4) })), BadStart);
    let p = path(None, Some(2));
    assert_eq!(fails(&sym, Options { shape: p, ..plain(Start::NearestNeighbor { from: Some(2) }) }), BadStart);
    assert_eq!(fails(&sym, Options { shape: p, ..plain(Start::CheapestInsertion { from: Some(0) }) }), BadStart);
    assert_eq!(fails(&sym, Options { shape: p, ..plain(Start::Savings { hub: Some(0) }) }), BadStart);
    let q = path(Some(1), None);
    assert_eq!(fails(&sym, Options { shape: q, ..plain(Start::NearestNeighbor { from: Some(1) }) }), BadStart);
    for order in [&[0usize, 1, 2][..], &[0, 1, 2, 2], &[0, 1, 2, 4], &[0, 1, 2, 3, 3]] {
        assert_eq!(fails(&sym, plain(Start::Given(order))), BadOrder);
        assert_eq!(tour_length(&sym, Shape::Closed, order), Err(BadOrder));
    }
    assert_eq!(fails(&sym, Options { shape: q, ..plain(Start::Given(&[0, 1, 2, 3])) }), BadOrder);
    assert_eq!(fails(&sym, Options { neighbors: 0, ..d }), BadOption);
    assert_eq!(fails(&sym, Options { max_depth: 2, ..d }), BadOption);
    // f64 costs end the search only up to this length (SPEC.md, guarantee 5); integers with any
    assert!(go(&sym, &Options { max_depth: usize::MAX, ..d }).is_ok());
    for (rounding, most) in [(Rounding::None, 2000), (Rounding::Nearest, usize::MAX)] {
        let points = Instance::points(2, &[0.0, 0.0, 3.0, 0.0, 3.0, 4.0], rounding).unwrap();
        assert!(go(&points, &Options { max_depth: most, ..d }).is_ok());
        if most < usize::MAX {
            assert_eq!(fails(&points, Options { max_depth: most + 1, ..d }), BadOption);
        }
    }
}

/// Hand-made ties and small examples of each construction.
#[test]
fn conventions() {
    // cities on a line at 0, 1, 2, 3: from 1 the two neighbours are equally near
    let line = Instance::points(2, &[0.0, 0.0, 1.0, 0.0, 2.0, 0.0, 3.0, 0.0], Rounding::None).unwrap();
    let s = go(&line, &plain(Start::NearestNeighbor { from: Some(1) })).unwrap();
    assert_eq!((s.order, s.length), (vec![0, 1, 3, 2], Length::Real(6.0)));
    let s = go(&line, &Options { shape: path(None, None), ..plain(Start::NearestNeighbor { from: Some(1) }) }).unwrap();
    assert_eq!((s.order, s.length), (vec![1, 0, 2, 3], Length::Real(4.0)));
    let s = go(&line, &Options { shape: path(Some(1), Some(2)), ..plain(Start::Greedy) }).unwrap();
    assert_eq!((s.order, s.length), (vec![1, 0, 3, 2], Length::Real(5.0)));
    // EUC_2D: distances 0.5 and 1.5 round up, 1.4142 down
    let s = |xs: &[f64]| {
        let i = Instance::points(2, xs, Rounding::Nearest).unwrap();
        tour_length(&i, path(None, None), &[0, 1]).unwrap()
    };
    assert_eq!(s(&[0.0, 0.0, 0.5, 0.0]), Length::Int(1));
    assert_eq!(s(&[0.0, 0.0, 1.0, 1.0]), Length::Int(1));
    assert_eq!(s(&[0.0, 0.0, 0.0, 1.5]), Length::Int(2));
    // directed: 0 -> 1 -> 2 -> 0 costs 3, the other way 30
    let a = Instance::matrix_i64(3, &[0, 1, 10, 10, 0, 1, 1, 10, 0]).unwrap();
    let opt = Options { improve: Improve::OrOpt, start: Start::Given(&[0, 2, 1]), ..Options::default() };
    let s = go(&a, &opt).unwrap();
    assert_eq!((s.order, s.length, s.start_length), (vec![0, 1, 2], Length::Int(3), Length::Int(30)));
}

#[test]
fn extreme_scales() {
    let shape = [0.0, 0.0, 3.0, 0.0, 3.0, 4.0, 0.0, 4.0, 1.0, 1.0, 2.0, 3.0, 1.0, 3.0, 2.0, 1.0, 0.0, 2.0];
    let base = go(&Instance::points(2, &shape, Rounding::None).unwrap(), &Options::default()).unwrap();
    for e in [-1020i32, -700, -300, 300, 700, 995] {
        let f = if e < -1000 { 2f64.powi(e / 2) * 2f64.powi(e - e / 2) } else { 2f64.powi(e) };
        let xs: Vec<f64> = shape.iter().map(|x| x * f).collect();
        let s = go(&Instance::points(2, &xs, Rounding::None).unwrap(), &Options::default()).unwrap();
        let (Length::Real(l), Length::Real(b)) = (s.length, base.length) else { panic!() };
        // the same search, scaled; below 2^-1022 the lengths keep fewer digits
        let tolerance = if e < -1000 { 1e-9 } else { 0.0 };
        assert!((l / f - b).abs() <= tolerance, "{e} {l} {b}");
        assert_eq!(s.class, Class::TwoOptOrOpt);
    }
    // the largest entries allowed
    let n = 9;
    let big = i64::MAX / (4 * (n as i64 + 64));
    let a: Vec<i64> = (0..n * n).map(|x| if x / n == x % n { 0 } else { big - ((x / n) * (x % n)) as i64 }).collect();
    let s = go(&Instance::matrix_i64(n, &a).unwrap(), &Options { kicks: 100, ..Options::default() }).unwrap();
    assert_eq!(Ok(s.length), tour_length(&Instance::matrix_i64(n, &a).unwrap(), Shape::Closed, &s.order));
    let big = f64::MAX / (4.0 * (n as f64 + 64.0));
    let a: Vec<f64> = (0..n * n).map(|x| big / (1.0 + ((x / n) * (x % n) % 5) as f64)).collect();
    let s = go(&Instance::matrix_f64(n, &a).unwrap(), &Options { kicks: 100, ..Options::default() }).unwrap();
    assert!(s.length.to_f64().is_finite());
}

#[test]
fn length_is_accurate() {
    // 60000 cities, every step a 3-4-5 triangle
    let xs: Vec<f64> = (0..60_000).flat_map(|i| [3.0 * i as f64, (i % 2) as f64 * 4.0]).collect();
    let exact = 5.0 * 60_000.0;
    let inst = Instance::points(2, &xs, Rounding::None).unwrap();
    let order: Vec<usize> = (0..60_000).collect();
    let l = tour_length(&inst, path(None, None), &order).unwrap();
    assert_eq!(l, Length::Real(exact - 5.0));
    // equal steps of 0.1: the plain sum is off by many units, the compensated one is not
    let m = 5000;
    let a = vec![0.1f64; m * m];
    let l = tour_length(&Instance::matrix_f64(m, &a).unwrap(), Shape::Closed, &(0..m).collect::<Vec<_>>()).unwrap();
    assert!((l.to_f64() - 500.0).abs() <= 500.0 * 2.3e-16);
}

#[test]
fn cancel_everywhere() {
    let mut s = 1u64;
    let mut unit = || {
        s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (s >> 11) as f64 / (1u64 << 53) as f64
    };
    let xs: Vec<f64> = (0..1200).map(|_| unit()).collect();
    let pts = Instance::points(2, &xs, Rounding::None).unwrap();
    let m: Vec<f64> = (0..90_000).map(|_| unit()).collect();
    let asym = Instance::matrix_f64(300, &m).unwrap();
    for (inst, improve) in [(&pts, Improve::LinKernighan), (&pts, Improve::TwoOpt), (&asym, Improve::OrOpt)] {
        for start in ALL_START {
            if !inst.is_symmetric() && matches!(start, Start::Savings { .. }) {
                continue;
            }
            let opt = Options { start, improve, kicks: rounds(40, 200) as u64, ..Options::default() };
            let mut calls = 0u64;
            let full = solve(inst, &opt, &mut || { calls += 1; false }).unwrap();
            assert!(!full.stopped && full.kicks == opt.kicks);
            let mut stopped = 0;
            for stop in (0..calls).step_by((calls / rounds(5, 40) as u64).max(1) as usize) {
                let mut left = stop;
                let r = solve(inst, &opt, &mut || { let hit = left == 0; left = left.saturating_sub(1); hit });
                match r {
                    Err(e) => assert_eq!(e, Error::Cancelled),
                    Ok(s) => {
                        assert!(s.stopped && s.class == Class::Unimproved);
                        assert!(s.length.to_f64() <= s.start_length.to_f64());
                        assert_eq!(Ok(s.length), tour_length(inst, Shape::Closed, &s.order));
                        stopped += 1;
                    }
                }
            }
            assert!(stopped > 0);
        }
    }
    // the start is already optimal for the search: a stop during a kick must give it back, or something shorter
    let few = Instance::points(2, &xs[..800], Rounding::None).unwrap();
    let small = Instance::matrix_f64(100, &m[..10_000]).unwrap();
    for (inst, improve) in [(&few, Improve::LinKernighan), (&few, Improve::TwoOptOrOpt), (&small, Improve::OrOpt)] {
        let best = go(inst, &Options { improve, ..Options::default() }).unwrap();
        let opt = Options { improve, start: Start::Given(&best.order), kicks: 5000, ..Options::default() };
        let mut stopped = 0;
        for stop in (3..200).step_by(rounds(25, 5)) {
            let mut left = stop;
            let s = solve(inst, &opt, &mut || { left -= 1; left == 0 }).unwrap();
            assert!(s.length.to_f64() <= best.length.to_f64(), "{improve:?} {stop}");
            stopped += u32::from(s.stopped && s.kicks > 0);
        }
        assert!(stopped > rounds(3, 20) as u32, "{stopped}");
    }
}

/// Once a poll has said true, the answer says so, wherever the poll was: also in the work on the last city, without a certificate.
#[test]
fn a_poll_that_said_true_is_reported() {
    let points = |n: usize, seed: u64| -> Vec<f64> {
        let mut s = seed;
        (0..2 * n).map(|_| random(&mut s, 1000) as f64).collect()
    };
    let mut seed = 5;
    let m: Vec<f64> = (0..1600).map(|_| random(&mut seed, 1000) as f64).collect();
    let directed = Instance::matrix_f64(40, &m).unwrap();
    let (mut runs, mut answers) = (0, 0);
    let mut all = |inst: &Instance, opt: &Options| {
        let mut polls = 0u64;
        assert!(!solve(inst, opt, &mut || { polls += 1; false }).unwrap().stopped);
        for stop in 1..=polls {
            let mut count = 0;
            match solve(inst, opt, &mut || { count += 1; count >= stop }) {
                Err(e) => assert_eq!(e, Error::Cancelled),
                Ok(s) => {
                    assert!(s.stopped && s.class == Class::Unimproved, "poll {stop} of {polls}, {opt:?}");
                    answers += 1;
                }
            }
            runs += 1;
        }
    };
    for n in [40, 60, 80] {
        for seed in 185..185 + rounds(30, 40) as u64 {
            let c = points(n, seed);
            let inst = Instance::points(2, &c, Rounding::None).unwrap();
            for improve in [Improve::LinKernighan, Improve::TwoOptOrOpt] {
                for (certify, kicks) in [(false, 0), (true, 0), (false, 3)] {
                    all(&inst, &Options { improve, certify, kicks, neighbors: n - 2, ..Options::default() });
                }
            }
        }
    }
    for start in [Start::Greedy, Start::NearestNeighbor { from: None }, Start::CheapestInsertion { from: None }] {
        for improve in [Improve::None, Improve::OrOpt] {
            all(&directed, &Options { start, improve, ..Options::default() });
        }
    }
    println!("{runs} runs, {answers} with an answer");
    assert!(answers > rounds(150, 200));
}

/// A search cut short on its last city gives a longer tour than the whole search: 36 points on two rings.
#[test]
fn a_shorter_search_is_not_called_finished() {
    let c = [
        533, 422, 441, 442, 356, 313, 213, 404, 178, 443, 90, 337, 101, 232, 87, 167, 311, 146, 600, 167, 648, 163, 650, 58,
        732, 171, 641, 251, 680, 247, 691, 251, 788, 313, 719, 387, 776, 409, 848, 476, 910, 532, 759, 574, 876, 713, 836, 759,
        661, 766, 666, 898, 745, 940, 899, 998, 668, 997, 548, 954, 460, 882, 268, 869, 70, 896, 284, 810, 305, 767, 601, 615,
    ]
    .map(f64::from);
    let inst = Instance::points(2, &c, Rounding::None).unwrap();
    let order: Vec<usize> = (0..36).collect();
    let opt = Options { start: Start::Given(&order), neighbors: 33, max_depth: 100, certify: false, ..Options::default() };
    let mut polls = 0;
    let full = solve(&inst, &opt, &mut || { polls += 1; false }).unwrap();
    assert!(!full.stopped && full.class == Class::NeighborLists && polls == 2);
    let mut count = 0;
    let cut = solve(&inst, &opt, &mut || { count += 1; count >= 2 }).unwrap();
    assert!(cut.stopped && cut.class == Class::Unimproved);
    assert!(cut.length.to_f64() > full.length.to_f64());
}

/// One entry that differs from its mirror image makes a matrix asymmetric, wherever it is.
#[test]
fn one_entry_makes_it_asymmetric() {
    for n in [2, 3, 64, 65, 66, 128, 129, 200] {
        // the whole matrix, or the entries near the borders of the blocks of 64
        let near = |x: usize| rounds(0, 1) == 1 || x % 64 < 2 || x % 64 > 61 || x + 1 == n;
        let mut a = vec![5i64; n * n];
        assert!(Instance::matrix_i64(n, &a).unwrap().is_symmetric());
        for i in (0..n).filter(|&i| near(i)) {
            for j in (0..n).filter(|&j| j != i && near(j)) {
                a[i * n + j] = 4;
                assert!(!Instance::matrix_i64(n, &a).unwrap().is_symmetric(), "{n} {i} {j}");
                a[i * n + j] = 5;
            }
        }
    }
    let mut a = vec![5i64; 65 * 65];
    a[64] = 4;
    let r = solve(&Instance::matrix_i64(65, &a).unwrap(), &Options::default(), &mut || false);
    assert_eq!(r.unwrap_err(), Error::NeedsSymmetric);
}

fn random(s: &mut u64, n: u64) -> usize {
    *s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
    ((*s >> 33) % n) as usize
}

/// A square matrix from a cost of (i, j), i < j if symmetric.
fn matrix<T: Copy>(n: usize, symmetric: bool, zero: T, mut f: impl FnMut(usize, usize) -> T) -> Vec<T> {
    let mut a = vec![zero; n * n];
    for i in 0..n {
        for j in 0..n {
            a[i * n + j] = if symmetric && j < i { a[j * n + i] } else { f(i, j) };
        }
    }
    a
}

/// One edge of 1e15 in the start tour: the threshold has to follow the length.
#[test]
fn threshold_follows_the_length() {
    let mut s = 11u64;
    let n = 60;
    let order: Vec<usize> = (0..n).collect();
    for round in 0..rounds(8, 30) {
        for symmetric in [true, false] {
            let mut unit = |_, _| (1 + random(&mut s, 1 << 30)) as f64 / (1u64 << 30) as f64;
            let short = matrix(n, symmetric, 0.0, &mut unit);
            let mut long = short.clone();
            long[1] = 1e15;
            if symmetric {
                long[n] = 1e15;
            }
            let inst = Instance::matrix_f64(n, &long).unwrap();
            let improves: &[Improve] = if symmetric { &ALL_IMPROVE[1..] } else { &[Improve::OrOpt] };
            for &improve in improves {
                for (neighbors, certify, kicks) in [(10, false, 0), (10, false, 50), (1, true, 0), (1, true, 50), (1, false, 300)] {
                    let opt = Options { start: Start::Given(&order), improve, neighbors, certify, kicks, ..Options::default() };
                    let r = go(&inst, &opt).unwrap();
                    let len = r.length.to_f64();
                    if len > 1e14 {
                        // one neighbour need not be enough to get rid of the long edge
                        assert!(neighbors == 1 && !certify, "{improve:?} {neighbors} {certify} {kicks}");
                        continue;
                    }
                    // nothing much is left for the same search with a threshold of its own
                    let again = Options { start: Start::Given(&r.order), kicks: 0, ..opt };
                    let t = go(&inst, &again).unwrap();
                    if certify && improve != Improve::LinKernighan {
                        assert_eq!(t.moves, 0, "{round} {improve:?} {neighbors} {certify} {kicks}");
                    }
                    assert!(t.length.to_f64() > 0.9 * len, "{round} {improve:?} {neighbors} {certify} {kicks}");
                }
            }
        }
    }
}

/// The threshold of a kick is large when it adds long edges. It must not stay for the certificate, nor for
/// the cities away from a kick that takes a long edge out of the tour.
#[test]
fn threshold_after_kicks() {
    let mut s = 23u64;
    let n = 40;
    for round in 0..60 {
        for symmetric in [true, false] {
            // a third of the pairs is forbidden by 1e15, but a cheap tour is there
            let forbidden = matrix(n, symmetric, 0.0, |i, j| {
                if i.abs_diff(j) % (n - 2) != 1 && random(&mut s, 3) == 0 { 1e15 } else { (1 + random(&mut s, 1 << 20)) as f64 / (1u64 << 20) as f64 }
            });
            let inst = Instance::matrix_f64(n, &forbidden).unwrap();
            let improves: &[Improve] = if symmetric { &ALL_IMPROVE[1..4] } else { &[Improve::OrOpt] };
            for &improve in improves {
                for kicks in [1, 5] {
                    let opt = Options { improve, neighbors: 1, kicks, seed: round, ..Options::default() };
                    let r = go(&inst, &opt).unwrap();
                    let t = go(&inst, &Options { start: Start::Given(&r.order), kicks: 0, ..opt }).unwrap();
                    assert_eq!(t.moves, 0, "{round} {symmetric} {improve:?} {kicks}");
                }
            }
        }
    }
}

/// Two rings, joined by edges that are forbidden (1e15) or cost 5 and that no neighbour list offers. Only a kick takes the
/// forbidden edges out, and then the defects far away from it have to be found, too.
#[test]
fn descent_after_a_long_edge_is_gone() {
    let mut s = 23u64;
    let (n, half) = (80, 40);
    for improve in [Improve::TwoOpt, Improve::OrOpt, Improve::TwoOptOrOpt, Improve::LinKernighan] {
        let mut by_kick = 0;
        for seed in 0..12 {
            let a = matrix(n, true, 0.0, |i, j| match i < half && j >= half {
                true if random(&mut s, 40) != 0 => 1e15,
                true => 5.0,
                false => { let d = (i % half).abs_diff(j % half); d.min(half - d) as f64 }
            });
            let inst = Instance::matrix_f64(n, &a).unwrap();
            let mut order: Vec<usize> = (0..n).collect();
            (4..n - 4).step_by(6).for_each(|x| order.swap(x, x + 1));
            let opt = |kicks| Options { start: Start::Given(&order), improve, neighbors: 4, certify: false, kicks, seed, ..Options::default() };
            // the first kick after which the tour is short
            let done = (0..200).map(|k| (k, go(&inst, &opt(k)).unwrap())).find(|r| r.1.length.to_f64() < 1e14);
            if let Some((1.., r)) = done {
                by_kick += 1;
                let t = go(&inst, &Options { start: Start::Given(&r.order), ..opt(0) }).unwrap();
                assert_eq!(t.moves, 0, "{improve:?} {seed}");
            }
        }
        assert!(by_kick >= 5, "{improve:?} {by_kick}");
    }
}

/// Exchanges of three edges that no two feasible steps make: Lin-Kernighan has to find each at its first level.
#[test]
fn three_exchanges() {
    let n = 15;
    // the tour 0..14 is cut after 4, 9 and 14; the new edges cost 1, the old ones 10, all others 100
    let joins = [
        [(4, 10), (14, 5), (9, 0)],  // both segments moved, none turned
        [(4, 9), (5, 14), (10, 0)],  // both turned
        [(4, 10), (14, 9), (5, 0)],  // one turned
        [(4, 14), (10, 5), (9, 0)],  // the other turned
    ];
    let order: Vec<usize> = (0..n).collect();
    for new in joins {
        let a = matrix(n, true, 0i64, |i, j| {
            if new.contains(&(i, j)) || new.contains(&(j, i)) {
                1
            } else if j == i + 1 || (i, j) == (0, n - 1) {
                10
            } else {
                100
            }
        });
        let inst = Instance::matrix_i64(n, &a).unwrap();
        let opt = Options { start: Start::Given(&order), ..Options::default() };
        assert_eq!(go(&inst, &opt).unwrap().length, Length::Int(123), "{new:?}");
    }
}

/// A free path that is certified for Or-opt has no edge longer than the distance of its ends: moving the joint
/// would join the ends and cut that edge.
#[test]
fn no_edge_longer_than_the_gap() {
    let mut s = 3u64;
    for round in 0..rounds(2_000, 20_000) {
        let n = 5 + random(&mut s, 20);
        let xs: Vec<f64> = (0..2 * n).map(|_| random(&mut s, 1000) as f64).collect();
        let inst = Instance::points(2, &xs, Rounding::None).unwrap();
        let d = |i: usize, j: usize| (xs[2 * i] - xs[2 * j]).hypot(xs[2 * i + 1] - xs[2 * j + 1]);
        let order: Vec<usize> = (0..n).collect();
        for improve in [Improve::OrOpt, Improve::TwoOptOrOpt] {
            let opt = Options { shape: path(None, None), start: Start::Given(&order), improve, neighbors: 1 + round % 4, ..Options::default() };
            let r = go(&inst, &opt).unwrap().order;
            let gap = d(r[0], r[n - 1]) + 1e-6;
            assert!(r.windows(2).all(|w| d(w[0], w[1]) <= gap), "{round} {improve:?}");
        }
    }
}

/// Recorded lengths: a change of the search shows here even if its answers stay correct (e.g. which edges a chain may
/// remove again, or which cities are searched after a kick).
#[test]
fn recorded_lengths() {
    let mut s = 7u64;
    let mut got = vec![];
    for n in [20, 40, 80, 200] {
        let a = matrix(n, true, 0i64, |_, _| 1 + random(&mut s, 1000) as i64);
        let inst = Instance::matrix_i64(n, &a).unwrap();
        for (improve, kicks) in [(Improve::LinKernighan, 0), (Improve::LinKernighan, 100), (Improve::TwoOptOrOpt, 100)] {
            let Length::Int(x) = go(&inst, &Options { improve, kicks, ..Options::default() }).unwrap().length else { panic!() };
            got.push(x);
        }
    }
    assert_eq!(got, [2504, 2504, 2504, 2223, 2206, 2238, 2232, 2198, 2532, 2100, 2044, 2678]);
    // f64 with a third of the pairs forbidden: after a kick that adds such an edge the search goes on with small gains
    let mut sums = vec![];
    for symmetric in [true, false] {
        let mut sum = 0.0;
        for seed in 0..20 {
            let a = matrix(40, symmetric, 0.0, |i, j| {
                if i.abs_diff(j) % 38 != 1 && random(&mut s, 3) == 0 { 2f64.powi(70) } else { (1 + random(&mut s, 1000)) as f64 }
            });
            let inst = Instance::matrix_f64(40, &a).unwrap();
            sum += go(&inst, &Options { improve: Improve::OrOpt, kicks: 300, seed, ..Options::default() }).unwrap().length.to_f64();
        }
        sums.push(sum);
    }
    assert_eq!(sums, [64990.0, 55915.0]);
}

/// Tours far shorter than the entries, so that a kick adds edges longer than the whole tour: rounding errors of these
/// must not look like gains, or the search goes in circles.
#[test]
fn kicks_end() {
    let limit = |n: usize, a: &[f64], opt: &Options| {
        let inst = Instance::matrix_f64(n, a).unwrap();
        let mut polls = 0;
        let s = solve(&inst, opt, &mut || { polls += 1; polls > 3000 }).unwrap();
        assert!(!s.stopped && s.kicks == opt.kicks, "{opt:?} {a:?}");
    };
    let digits = "0322120331033222130322033331100303230323021031331222230013310201203312200331033132310\
                  2031301002030333303033102210001120332310202130122333311002203322020013003211301222030\
                  0132300331033132031101300223002021303130012230023032032231202122010223103312203031030\
                  2023132303220030013230303000132000";
    let digits: Vec<usize> = digits.bytes().filter(|b| b.is_ascii_digit()).map(|b| (b - b'0') as usize).collect();
    let a: Vec<f64> = digits.iter().map(|&x| [1e-9, 0.1, 0.2, 0.3][x]).collect();
    limit(17, &a, &Options { kicks: 100, ..Options::default() });
    // costs in tenths, 9 pairs forbidden by 1e6
    let digits = "0222919220199992210292932920292199920312192930229992120322312230";
    let a: Vec<f64> = digits.bytes().map(|b| b - b'0').map(|x| if x == 9 { 1e6 } else { x as f64 / 10.0 }).collect();
    limit(8, &a, &Options { kicks: 100, ..Options::default() });
    let mut s = 5u64;
    let mut below = |n: u64| {
        s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (s >> 33) % n
    };
    for round in 0..rounds(700, 12_000) as u64 {
        let n = 15 + below(12) as usize;
        let symmetric = round % 3 == 0;
        // the size of the entries that differ: tiny ones, or huge ones that forbid a pair
        let low = [0.0, 1e-9, 1e-6, 1e6, 1e9, 1e12, 1e15][below(7) as usize];
        let mut a = vec![0.0; n * n];
        for i in 0..n {
            for j in 0..n {
                a[i * n + j] = if symmetric && j < i { a[j * n + i] } else { [low, 0.1, 0.2, 0.3][below(4) as usize] };
            }
        }
        let all: &[Improve] =
            if symmetric { &[Improve::TwoOpt, Improve::OrOpt, Improve::TwoOptOrOpt, Improve::LinKernighan] } else { &[Improve::OrOpt] };
        for &improve in all {
            limit(n, &a, &Options { improve, kicks: 100, seed: round, ..Options::default() });
        }
    }
}

/// Raw bit patterns as input: an error or a proper answer, never a panic.
#[test]
fn random_bits() {
    let mut s = 99u64;
    let mut next = || {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        s
    };
    let mut good = 0;
    for round in 0..rounds(3_000, 40_000) {
        let n = (next() % 14) as usize;
        let mode = next() % 4;
        let mut real = || {
            let b = next();
            match mode {
                0 => f64::from_bits(b),
                1 => f64::from_bits(b & !(1 << 63)),
                // exponents near each other, or tiny
                2 => f64::from_bits(b >> 12 | (1000 + b % 40) << 52),
                _ => f64::from_bits(b % 9),
            }
        };
        let a: Vec<f64> = (0..n * n).map(|_| real()).collect();
        let mut m = a.clone();
        if round % 3 > 0 {
            for i in 0..n {
                for j in 0..i {
                    m[i * n + j] = m[j * n + i];
                }
            }
        }
        let ints: Vec<i64> = m.iter().map(|x| (x.to_bits() >> (next() % 64)) as i64).collect();
        let dim = 2 + (next() % 2) as usize;
        let insts = [
            Instance::matrix_f64(n, &m),
            Instance::matrix_i64(n, &ints),
            Instance::points(dim, &a[..a.len() / dim * dim], Rounding::None),
            Instance::points(dim, &a[..a.len() / dim * dim], Rounding::Nearest),
        ];
        for inst in insts.iter().flatten() {
            let mut end = || Some((next() % 16) as usize).filter(|&x| x < 12);
            let shape = if round % 2 == 0 { Shape::Closed } else { path(end(), end()) };
            let opt = Options {
                shape,
                start: ALL_START[(next() % 4) as usize],
                improve: ALL_IMPROVE[(next() % 5) as usize],
                neighbors: (next() % 20) as usize,
                certify: next() % 2 == 0,
                kicks: next() % 5,
                seed: next(),
                max_depth: (next() % 110) as usize,
            };
            if let Ok(s) = go(inst, &opt) {
                assert_eq!(Ok(s.length), tour_length(inst, shape, &s.order));
                assert!(s.length.to_f64() <= s.start_length.to_f64());
                good += 1;
            }
        }
    }
    assert!(good > rounds(750, 10_000), "{good}");
}

/// The limits are accepted, one more is refused.
#[test]
fn limits() {
    let at = |x: f64, r| Instance::points(2, &[0.0, x], r);
    let (a, b) = (2f64.powi(1000), 2f64.powi(40));
    assert!(at(a, Rounding::None).is_ok() && at(-a * 1.0000001, Rounding::None).is_err());
    assert!(at(-b, Rounding::Nearest).is_ok() && at(b * 1.0000001, Rounding::Nearest).is_err());
    assert_eq!(Instance::matrix_i64(65_536, &[]).err(), Some(Error::BadShape));
    assert_eq!(Instance::matrix_i64(65_537, &[]).err(), Some(Error::TooManyCities));
    // with many cities the sum of the distances is what bounds the coordinates
    let mut xs = vec![0.0; 2 << 21];
    for (rounding, limit) in [(Rounding::None, a), (Rounding::Nearest, b)] {
        xs[1] = limit;
        assert_eq!(Instance::points(2, &xs, rounding).err(), Some(Error::TooLarge(1)));
        assert!(Instance::points(2, &xs[..1 << 19], rounding).is_ok());
        xs[1] = limit / 8.0;
        assert!(Instance::points(2, &xs, rounding).is_ok());
    }
    let i = i64::MAX / (4 * 66);
    assert!(Instance::matrix_i64(2, &[0, i, i, 0]).is_ok());
    assert_eq!(Instance::matrix_i64(2, &[0, i, i + 1, 0]).err(), Some(Error::TooLarge(2)));
    let f = f64::MAX / 264.0;
    assert!(Instance::matrix_f64(2, &[0.0, f, f, 0.0]).is_ok());
    assert_eq!(Instance::matrix_f64(2, &[0.0, f, f * 1.0000001, 0.0]).err(), Some(Error::TooLarge(2)));
    let many = Instance::points(2, &vec![0.0; 200_000], Rounding::None).unwrap();
    let with = |neighbors| {
        let mut first = true;
        // stopped at the second poll: only the admission is tested
        solve(&many, &Options { neighbors, ..Options::default() }, &mut || !std::mem::replace(&mut first, false))
    };
    // (lists of 2^32 + 32704 entries: only a 32-bit target has no array for them)
    let long = if cfg!(target_pointer_width = "32") { Error::BadOption } else { Error::Cancelled };
    assert_eq!(with(42_950).err(), Some(long));
}

/// Every long loop polls: the counts, with each construction and each search on its own.
#[test]
fn polls() {
    let mut s = 5u64;
    let mut unit = || {
        s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (s >> 11) as f64 / (1u64 << 53) as f64
    };
    let xs: Vec<f64> = (0..40_000).map(|_| unit()).collect();
    let points = Instance::points(2, &xs, Rounding::None).unwrap();
    let n = 1500;
    let a: Vec<f64> = (0..n * n).map(|_| unit()).collect();
    let directed = Instance::matrix_f64(n, &a).unwrap();
    let b: Vec<f64> = (0..n * n).map(|x| a[(x / n).min(x % n) * n + (x / n).max(x % n)]).collect();
    let matrix = Instance::matrix_f64(n, &b).unwrap();
    let count = |inst: &Instance, opt: &Options| {
        let mut calls = 0;
        solve(inst, opt, &mut || { calls += 1; false }).unwrap();
        calls
    };
    for (inst, least) in [(&points, [10, 20, 100, 30]), (&matrix, [10, 100, 100, 20]), (&directed, [10, 100, 0, 20])] {
        for (start, least) in ALL_START.into_iter().zip(least) {
            if least > 0 {
                let c = count(inst, &plain(start));
                assert!(c >= least, "{start:?}: {c}");
            }
        }
    }
    // from a tour that is already optimal for the search: lists and scan only, then the scan, then kicks
    for (inst, improve) in [(&points, Improve::TwoOptOrOpt), (&matrix, Improve::TwoOptOrOpt), (&directed, Improve::OrOpt)] {
        let base = Options { improve, neighbors: 20, start: Start::Greedy, ..Options::default() };
        let best = go(inst, &base).unwrap().order;
        let again = Options { start: Start::Given(&best), ..base };
        let (lists, scan) = (count(inst, &Options { certify: false, ..again }), count(inst, &again));
        let kicks = count(inst, &Options { kicks: rounds(100, 300) as u64, ..again });
        assert!(lists > 20, "{lists}");
        assert!(!inst.is_symmetric() || scan > lists + 10, "{lists} {scan}");
        assert!(kicks > scan, "{scan} {kicks}");
    }
    // two far groups and full lists: long loops over pairs of neighbours
    let two: Vec<f64> = xs[..2400].iter().enumerate().map(|(i, x)| x + if i % 4 < 2 { 0.0 } else { 1000.0 }).collect();
    let two = Instance::points(2, &two, Rounding::None).unwrap();
    let start = Start::NearestNeighbor { from: None };
    let c = count(&two, &Options { start, neighbors: 1199, certify: false, ..Options::default() });
    assert!(c > 1300, "{c}"); // 1277 without the poll in the loop over pairs, 382 without that in the chain
}
