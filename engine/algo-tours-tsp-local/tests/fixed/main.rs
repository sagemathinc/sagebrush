//! Fixed numbers for every public function, every option and every output field.
//! `data.rs` is an independent calculation (check/reference.py). Numbers marked "recorded" are this crate's own
//! output, there to notice a change of the search.

mod data;

use data::*;
use tsp_local::*;

/// The instances of `BUILT`.
#[derive(Clone, Copy, Debug)]
pub enum Input {
    Plane,
    PlaneRounded,
    Space,
    SpaceRounded,
    Sym,
    Asym,
}

const FREE: Shape = Shape::Path { start: None, end: None };
const SEARCHES: [Improve; 4] = [Improve::TwoOpt, Improve::OrOpt, Improve::TwoOptOrOpt, Improve::LinKernighan];

fn go(inst: &Instance, opt: &Options) -> Solution {
    solve(inst, opt, &mut || false).unwrap()
}

fn digest(order: &[usize]) -> u64 {
    order.iter().fold(0xcbf2_9ce4_8422_2325, |h, &c| (h ^ c as u64).wrapping_mul(0x100_0000_01b3))
}

/// Integers exactly; f64 within the bound of SPEC.md, 6 * 2^-53, and the rounding of the printed number.
fn same(got: Length, want: Length) -> bool {
    match (got, want) {
        (Length::Real(x), Length::Real(y)) => (x - y).abs() <= y * 7.0 * f64::EPSILON / 2.0,
        _ => got == want,
    }
}

fn certified(improve: Improve) -> Class {
    match improve {
        Improve::None => Class::Unimproved,
        Improve::TwoOpt => Class::TwoOpt,
        Improve::OrOpt => Class::OrOpt,
        Improve::TwoOptOrOpt | Improve::LinKernighan => Class::TwoOptOrOpt,
    }
}

fn random(s: &mut u64, n: u64) -> usize {
    *s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
    ((*s >> 33) % n) as usize
}

fn matrix<T: Copy>(n: usize, symmetric: bool, zero: T, mut f: impl FnMut(usize, usize) -> T) -> Vec<T> {
    let mut a = vec![zero; n * n];
    for i in 0..n {
        for j in 0..n {
            a[i * n + j] = if symmetric && j < i { a[j * n + i] } else { f(i, j) };
        }
    }
    a
}

/// Every construction with every option, in the five shapes, on six kinds of instances.
#[test]
fn constructions() {
    for (input, shape, start, order, length) in &BUILT {
        let inst = match input {
            Input::Plane => Instance::points(2, &PLANE, Rounding::None),
            Input::PlaneRounded => Instance::points(2, &PLANE, Rounding::Nearest),
            Input::Space => Instance::points(3, &SPACE, Rounding::None),
            Input::SpaceRounded => Instance::points(3, &SPACE, Rounding::Nearest),
            Input::Sym => Instance::matrix_i64(12, &SYM),
            Input::Asym => Instance::matrix_i64(12, &ASYM),
        }
        .unwrap();
        let opt = Options { shape: *shape, start: *start, improve: Improve::None, kicks: 9, ..Options::default() };
        let s = go(&inst, &opt);
        let what = format!("{input:?} {shape:?} {start:?}");
        assert_eq!(s.order, order, "{what}");
        assert!(same(s.length, *length), "{what}: {:?} {length:?}", s.length);
        assert_eq!((s.start_length, s.class, s.moves, s.kicks, s.stopped), (s.length, Class::Unimproved, 0, 0, false));
        assert_eq!(tour_length(&inst, *shape, order), Ok(s.length));
        // the same integers as f64
        let real: Vec<f64> = if matches!(input, Input::Sym) { &SYM } else { &ASYM }.iter().map(|&x| x as f64).collect();
        if matches!(input, Input::Sym | Input::Asym) {
            let t = go(&Instance::matrix_f64(12, &real).unwrap(), &opt);
            assert_eq!((t.order, t.length), (s.order, Length::Real(length.to_f64())), "{what}");
        }
    }
}

/// 2100 points, where greedy and savings use the k-d tree.
#[test]
fn constructions_of_many_points() {
    for (span, rounded, start, order, length) in &LARGE {
        let mut s = 5;
        let xs: Vec<f64> = (0..4200).map(|_| random(&mut s, *span) as f64).collect();
        let rounding = if *rounded { Rounding::Nearest } else { Rounding::None };
        let inst = Instance::points(2, &xs, rounding).unwrap();
        let s = go(&inst, &Options { start: *start, improve: Improve::None, ..Options::default() });
        assert!(same(s.length, *length), "{span} {rounded} {start:?}: {:?} {length:?}", s.length);
        assert_eq!(digest(&s.order), *order, "{span} {rounded} {start:?}");
    }
}

/// Instances where one tour only has no improving move: every certified search must end there.
#[test]
fn single_stable_tours() {
    for (symmetric, shape, a, order, length) in &SINGLE {
        let n = order.len();
        let inst = Instance::matrix_i64(n, a).unwrap();
        assert_eq!((inst.len(), inst.is_symmetric()), (n, *symmetric));
        let real: Vec<f64> = a.iter().map(|&x| x as f64).collect();
        let real = Instance::matrix_f64(n, &real).unwrap();
        let improves = if *symmetric { &SEARCHES[..] } else { &[Improve::OrOpt] };
        for &improve in improves {
            for start in [Start::Greedy, Start::NearestNeighbor { from: None }, Start::CheapestInsertion { from: None }] {
                for (neighbors, kicks, max_depth, seed) in [(1, 0, 50, 0), (3, 0, 3, 0), (2, 25, 100, 7), (10, 25, 50, 8)] {
                    let opt = Options { shape: *shape, start, improve, neighbors, kicks, max_depth, seed, ..Options::default() };
                    let built = go(&inst, &Options { improve: Improve::None, ..opt });
                    let s = go(&inst, &opt);
                    let what = format!("{improve:?} {opt:?}");
                    assert_eq!((&s.order[..], s.length), (*order, Length::Int(*length)), "{what}");
                    assert_eq!((s.start_length, s.class), (built.length, certified(improve)), "{what}");
                    assert_eq!((s.kicks, s.stopped), (kicks, false), "{what}");
                    assert!(s.moves > 0 || kicks > 0 || s.length == s.start_length, "{what}");
                    let t = go(&real, &opt);
                    assert_eq!((t.order, t.length, t.class), (s.order, Length::Real(*length as f64), s.class), "{what}");
                }
            }
        }
    }
}

/// All tours are equally long, so an integer kick is kept and nothing follows it: the answer is one double bridge at the
/// place that SplitMix64 gives.
#[test]
fn one_double_bridge() {
    let mut twenty = false;
    for &(n, seed, symmetric, directed) in &BRIDGES {
        let order: Vec<usize> = (0..n).collect();
        let opt = Options { start: Start::Given(&order), improve: Improve::OrOpt, kicks: 1, seed, ..Options::default() };
        let a = vec![3i64; n * n];
        for improve in SEARCHES {
            let s = go(&Instance::matrix_i64(n, &a).unwrap(), &Options { improve, ..opt });
            assert_eq!((digest(&s.order), s.moves, s.kicks), (symmetric, 0, 1), "{n} {seed} {improve:?}");
            if (n, seed) == (20, 0) {
                assert_eq!(s.order, BRIDGE_20);
                twenty = true;
            }
        }
        // D(i,j) = 9 + h(i) - h(j)
        let a = matrix(n, false, 0i64, |i, j| 9 + (i % 5) as i64 - (j % 5) as i64);
        let s = go(&Instance::matrix_i64(n, &a).unwrap(), &opt);
        assert_eq!((digest(&s.order), s.length, s.moves, s.kicks), (directed, Length::Int(9 * n as i64), 0, 1), "{n} {seed}");
        // f64: only a shorter tour replaces the old one
        let s = go(&Instance::matrix_f64(n, &vec![3.0; n * n]).unwrap(), &opt);
        assert_eq!((s.order, s.kicks), (order.clone(), 1));
    }
    assert!(twenty);
    // below 8 nodes (J counted) there are no kicks
    for (n, shape, kicks) in [(7, Shape::Closed, 0), (8, Shape::Closed, 5), (6, FREE, 0), (7, FREE, 5)] {
        let a = vec![3i64; n * n];
        let s = go(&Instance::matrix_i64(n, &a).unwrap(), &Options { shape, kicks: 5, ..Options::default() });
        assert_eq!(s.kicks, kicks, "{n} {shape:?}");
    }
}

/// Lengths where the squares underflow, lose digits or overflow.
#[test]
fn lengths_at_all_scales() {
    for (whole, e, want) in SCALED {
        let f = 2f64.powi(e / 2) * 2f64.powi(e - e / 2);
        let xs = if whole { [0.0, 0.0, 0.0, 1.0, 2.0, 3.0, 5.0, 1.0, 7.0] } else { [0.0, 0.0, 0.0, 0.1, 0.7, 1.3, 2.9, 0.3, 1.7] };
        let xs = xs.map(|x| x * f);
        let inst = Instance::points(3, &xs, Rounding::None).unwrap();
        let got = tour_length(&inst, Shape::Closed, &[0, 1, 2]).unwrap();
        if e == -1074 {
            // whole multiples of 2^-1074: three roundings
            assert!((got.to_f64() - want).abs() <= 2.0 * f, "{got:?}");
        } else {
            assert!(same(got, Length::Real(want)), "2^{e}: {got:?} {want:e}");
        }
    }
}

/// The corners of a rectangle 4 x 3 have the tours 14, 16 and 18; each search makes one move from 16.
#[test]
fn one_move() {
    let xs = [0.0, 0.0, 4.0, 0.0, 4.0, 3.0, 0.0, 3.0];
    let real = Instance::points(2, &xs, Rounding::None).unwrap();
    let int = Instance::points(2, &xs, Rounding::Nearest).unwrap();
    for improve in SEARCHES {
        let opt = Options { start: Start::Given(&[0, 2, 1, 3]), improve, ..Options::default() };
        let class = certified(improve);
        let want = Solution {
            order: vec![0, 1, 2, 3],
            length: Length::Real(14.0),
            start_length: Length::Real(16.0),
            class,
            moves: 1,
            kicks: 0,
            stopped: false,
        };
        assert_eq!(go(&real, &opt), want);
        let want = Solution { length: Length::Int(14), start_length: Length::Int(16), ..want };
        assert_eq!(go(&int, &opt), want);
    }
    // directed: 0 -> 1 -> .. -> 7 costs 8, every other arc 9; the city 7 stands wrong
    let a = matrix(8, false, 0i64, |i, j| if j == (i + 1) % 8 { 1 } else { 9 });
    let opt = Options { start: Start::Given(&[0, 1, 2, 7, 3, 4, 5, 6]), improve: Improve::OrOpt, ..Options::default() };
    let s = go(&Instance::matrix_i64(8, &a).unwrap(), &opt);
    assert_eq!((s.order, s.length, s.start_length, s.moves), ((0..8).collect(), Length::Int(8), Length::Int(32), 1));
}

/// Certified paths of 4 to 15 cities with many cheap edges: no insertion of a segment, also one that holds the joint J, gives a
/// shorter cycle. All cycles are built as lists and measured here.
#[test]
fn segments_over_the_joint() {
    let rounds = 8_000;
    let mut s = 61;
    let sizes = [0, 0, 0, 1, 2, 3, 5, 8, 13, 40, 100];
    for round in 0..rounds {
        let n = 4 + random(&mut s, if round % 4 > 1 { 12 } else { 5 });
        let symmetric = round % 2 == 0;
        let mut a = matrix(n, symmetric, 0i64, |_, _| sizes[random(&mut s, 11)]);
        // half of them: points, whose scan goes through the k-d tree
        let xs: Vec<f64> = (0..2 * n).map(|_| random(&mut s, 30) as f64).collect();
        if round % 4 > 1 {
            a = matrix(n, true, 0, |i, j| ((xs[2 * i] - xs[2 * j]).hypot(xs[2 * i + 1] - xs[2 * j + 1]) + 0.5).floor() as i64);
        }
        let inst =
            if round % 4 > 1 { Instance::points(2, &xs, Rounding::Nearest) } else { Instance::matrix_i64(n, &a) }.unwrap();
        let symmetric = inst.is_symmetric();
        let (start, end) = [(None, None), (None, None), (Some(0), None), (None, Some(n - 1))][random(&mut s, 4)];
        let given: Vec<usize> = (0..n).collect();
        let opt = Options {
            shape: Shape::Path { start, end },
            start: Start::Given(&given),
            improve: Improve::OrOpt,
            neighbors: 1,
            ..Options::default()
        };
        let mut cycle = go(&inst, &opt).order;
        cycle.push(n);
        let length = |w: &[usize]| -> i64 {
            (0..=n).map(|i| (w[i], w[(i + 1) % (n + 1)])).filter(|e| e.0 != n && e.1 != n).map(|e| a[e.0 * n + e.1]).sum()
        };
        let fixed = |x: usize, y: usize| {
            let arc = |x, y| (x == n && Some(y) == start) || (y == n && Some(x) == end);
            arc(x, y) || symmetric && arc(y, x)
        };
        let base = length(&cycle);
        for at in 0..=n {
            cycle.rotate_left(1);
            for len in 1..=3.min(n - 1) {
                let (piece, rest) = cycle.split_at(len);
                if fixed(rest[rest.len() - 1], piece[0]) || fixed(piece[len - 1], rest[0]) {
                    continue;
                }
                let back: Vec<usize> = piece.iter().rev().copied().collect();
                for gap in (1..rest.len()).filter(|&g| !fixed(rest[g - 1], rest[g])) {
                    for piece in [piece, &back].into_iter().take(1 + symmetric as usize) {
                        let new = [&rest[..gap], piece, &rest[gap..]].concat();
                        assert!(length(&new) >= base, "{round} {at} {cycle:?} {new:?} {a:?}");
                    }
                }
            }
        }
    }
}

/// SPEC.md, guarantee 4: a gain counts from 0.5e-12 * length on. The tour has length 4, the exchange gains 1.5e-12 or 2.5e-12.
#[test]
fn threshold() {
    for (gain, moves) in [(1.5e-12, 0), (2.5e-12, 1)] {
        let a = matrix(4, true, 0.0, |i, j| if (i, j) == (0, 2) { 1.0 - gain } else { 1.0 });
        for improve in SEARCHES {
            let opt = Options { start: Start::Given(&[0, 1, 2, 3]), improve, ..Options::default() };
            assert_eq!(go(&Instance::matrix_f64(4, &a).unwrap(), &opt).moves, moves, "{improve:?} {gain}");
        }
        // directed: 0 1 2 3 becomes 0 2 1 3 and loses `gain`
        let a = matrix(4, false, 9.0, |i, j| match (i, j) {
            (0, 2) => 1.0 - gain,
            (0, 1) | (1, 2) | (2, 3) | (3, 0) | (2, 1) | (1, 3) => 1.0,
            _ => 9.0,
        });
        let opt = Options { start: Start::Given(&[0, 1, 2, 3]), improve: Improve::OrOpt, ..Options::default() };
        assert_eq!(go(&Instance::matrix_f64(4, &a).unwrap(), &opt).moves, moves, "directed {gain}");
    }
}

/// The search from the lists is done again when the tour became less than half as long, and only then: the second
/// exchange gains less than the first threshold and more than the second.
#[test]
fn search_again_at_half_the_length() {
    // the tour 0 .. 11: the edge (0,1) costs `long`, the others 1; after the first exchange the length is 12
    for (long, gain, moves) in [(19.0, 1.05e-11, 2), (9.0, 8e-12, 1)] {
        let a = matrix(12, true, 0.0, |i, j| match (i, j) {
            (0, 1) => long,
            (0, 2) | (1, 3) | (7, 9) => 1.0,
            (6, 8) => 1.0 - gain,
            _ if j == i + 1 || (i, j) == (0, 11) => 1.0,
            _ => 10.0,
        });
        let order: Vec<usize> = (0..12).collect();
        let opt = Options { start: Start::Given(&order), improve: Improve::TwoOpt, certify: false, ..Options::default() };
        let s = go(&Instance::matrix_f64(12, &a).unwrap(), &opt);
        assert_eq!((s.moves, s.class, s.start_length), (moves, Class::NeighborLists, Length::Real(11.0 + long)));
    }
}

/// Which answers are certified: on request, with full lists, below 8 cities, and all directed ones.
#[test]
fn classes() {
    let mut s = 3;
    for (n, neighbors, certify, class) in [
        (7, 1, false, Class::TwoOpt),
        (8, 1, false, Class::NeighborLists),
        (8, 1, true, Class::TwoOpt),
        (10, 8, false, Class::NeighborLists),
        (10, 9, false, Class::TwoOpt),
        (10, 500, false, Class::TwoOpt),
    ] {
        let a = matrix(n, true, 0i64, |_, _| random(&mut s, 100) as i64);
        let opt = Options { improve: Improve::TwoOpt, neighbors, certify, ..Options::default() };
        assert_eq!(go(&Instance::matrix_i64(n, &a).unwrap(), &opt).class, class, "{n} {neighbors} {certify}");
    }
    let a = matrix(10, false, 0i64, |_, _| random(&mut s, 100) as i64);
    let opt = Options { improve: Improve::OrOpt, certify: false, neighbors: 1, ..Options::default() };
    assert_eq!(go(&Instance::matrix_i64(10, &a).unwrap(), &opt).class, Class::OrOpt);
}

/// From the shortest tour no f64 kick can be kept, so the moves made after the kicks do not count. The tour
/// 0 .. n-1 is the shortest: its edges cost 1, all others more.
#[test]
fn moves_of_rejected_kicks_do_not_count() {
    let n = 40;
    let order: Vec<usize> = (0..n).collect();
    let mut s = 17;
    for symmetric in [true, false] {
        let a = matrix(n, symmetric, 0.0, |i, j| {
            let next = j == (i + 1) % n || symmetric && i == (j + 1) % n;
            if next { 1.0 } else { 2.0 + random(&mut s, 50) as f64 }
        });
        let inst = Instance::matrix_f64(n, &a).unwrap();
        for &improve in if symmetric { &SEARCHES[..] } else { &[Improve::OrOpt] } {
            let s = go(&inst, &Options { start: Start::Given(&order), improve, kicks: 60, ..Options::default() });
            assert_eq!((s.order, s.length), (order.clone(), Length::Real(n as f64)));
            assert_eq!((s.moves, s.kicks), (0, 60), "{improve:?}");
        }
    }
}

/// All tours are equally long and every integer kick is kept, so each kick changes the answer: a run stopped in a kick must
/// give the tour of exactly the kicks it reports.
#[test]
fn kicks_after_a_stop() {
    let n = 100;
    let kicks = 20_000;
    let order: Vec<usize> = (0..n).collect();
    let flat = matrix(n, true, 0i64, |_, _| 3);
    let directed = matrix(n, false, 0i64, |i, j| 9 + (i % 5) as i64 - (j % 5) as i64);
    for (a, improve) in [(&flat, Improve::TwoOptOrOpt), (&flat, Improve::LinKernighan), (&directed, Improve::OrOpt)] {
        let inst = Instance::matrix_i64(n, a).unwrap();
        let opt = Options { start: Start::Given(&order), improve, kicks, ..Options::default() };
        let mut stops = 0;
        for stop in (2..18).step_by(2) {
            let mut polls = 0;
            let s = solve(&inst, &opt, &mut || { polls += 1; polls >= stop }).unwrap();
            if s.kicks == 0 || s.kicks == kicks {
                continue;
            }
            assert!(s.stopped && s.class == Class::Unimproved);
            let whole = |kicks| go(&inst, &Options { kicks, ..opt }).order;
            assert_eq!(s.order, whole(s.kicks), "{improve:?} {stop}");
            assert_ne!(s.order, whole(s.kicks + 1), "{improve:?} {stop}");
            stops += 1;
        }
        assert!(stops >= 6, "{improve:?} {stops}");
    }
}

/// The chains are used from 8 cities on (J counted): there are tours of 8 where 2-opt and Or-opt stay, longer than the
/// shortest of all 5040, and Lin-Kernighan finds it.
#[test]
fn chains_with_eight_cities() {
    fn shortest(a: &[i64], order: &mut [usize; 8], at: usize) -> i64 {
        if at == 8 {
            return (0..8).map(|i| a[order[i] * 8 + order[(i + 1) % 8]]).sum();
        }
        let mut best = i64::MAX;
        for i in at..8 {
            order.swap(at, i);
            best = best.min(shortest(a, order, at + 1));
            order.swap(at, i);
        }
        best
    }
    let (mut s, mut better) = (43, 0);
    for _ in 0..300 {
        let a = matrix(8, true, 0i64, |_, _| 1 + random(&mut s, 100) as i64);
        let inst = Instance::matrix_i64(8, &a).unwrap();
        let length = |improve| go(&inst, &Options { improve, ..Options::default() }).length;
        let (local, chains) = (length(Improve::TwoOptOrOpt), length(Improve::LinKernighan));
        if local != chains && chains == Length::Int(shortest(&a, &mut [0, 1, 2, 3, 4, 5, 6, 7], 1)) {
            better += 1;
        }
    }
    assert!(better >= 5, "{better}");
}

/// `max_depth` is the largest number of steps. Recorded.
#[test]
fn depth() {
    let mut s = 41;
    let mut got = vec![];
    for _ in 0..3 {
        let a = matrix(120, true, 0i64, |_, _| 1 + random(&mut s, 100_000) as i64);
        let inst = Instance::matrix_i64(120, &a).unwrap();
        for max_depth in [3, 4, 5, 6, 10, 49, 50, 100] {
            got.push(go(&inst, &Options { max_depth, ..Options::default() }).length.to_f64() as i64);
        }
    }
    let want = [
        [203455, 200798, 191856, 199761, 191243, 190909, 190909, 190909],
        [204196, 198971, 198891, 200560, 198120, 195852, 195852, 195852],
        [249402, 243793, 244438, 245522, 239191, 241316, 241316, 241316],
    ];
    assert_eq!(got, want.concat());
}

#[test]
fn small_functions() {
    let d = Options::default();
    assert_eq!((d.shape, d.start, d.improve), (Shape::Closed, Start::Greedy, Improve::LinKernighan));
    assert_eq!((d.neighbors, d.certify, d.kicks, d.seed, d.max_depth), (10, true, 0, 0, 50));
    assert_eq!((MAX_POINTS, MAX_MATRIX), (2_147_483_646, 65_536));
    assert_eq!((Length::Int(-7).to_f64(), Length::Real(0.5).to_f64()), (-7.0, 0.5));
    let none = Instance::points(3, &[], Rounding::None).unwrap();
    assert!(none.is_empty() && none.len() == 0 && none.is_symmetric());
    let three = Instance::points(3, &SPACE[..9], Rounding::None).unwrap();
    assert!(!three.is_empty() && three.len() == 3 && three.is_symmetric());
    let texts = [
        (Error::TooManyCities, "too many cities (points: 2147483646, matrix: 65536)"),
        (Error::BadDimension, "the dimension must be 2 or 3"),
        (Error::BadShape, "the array has the wrong length"),
        (Error::BadEntry(4), "entry 4 is NaN, infinite or negative"),
        (Error::TooLarge(5), "entry 5 is too large"),
        (Error::BadEnds, "the fixed ends of the path are not two different cities"),
        (Error::BadStart, "the first city or hub is out of range or conflicts with the path"),
        (Error::BadOrder, "the given order is not a permutation with the fixed ends"),
        (Error::NeedsSymmetric, "this method needs a symmetric instance"),
        (Error::BadOption, "neighbors or max_depth is out of range"),
        (Error::Cancelled, "cancelled"),
    ];
    for (e, text) in texts {
        assert_eq!(e.to_string(), text);
    }
}
