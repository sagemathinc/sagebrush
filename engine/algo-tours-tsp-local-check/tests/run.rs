//! The pack's answers on many seeded instances, judged by the checker; and broken answers that
//! the checker must refuse.

use tsp_local::{solve, Class, Improve, Instance, Length, Options, Rounding, Shape, Solution, Start};
use tsp_local_check::*;

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        // xorshift64*
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545_f491_4f6c_dd1d)
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() >> 33) as usize % n
    }
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
}

enum Data {
    Points(usize, Vec<f64>, Rounding),
    Int(usize, Vec<i64>),
    Real(usize, Vec<f64>),
}
impl Data {
    fn instance(&self) -> Instance<'_> {
        match self {
            Data::Points(dim, xs, r) => Instance::points(*dim, xs, *r).unwrap(),
            Data::Int(n, a) => Instance::matrix_i64(*n, a).unwrap(),
            Data::Real(n, a) => Instance::matrix_f64(*n, a).unwrap(),
        }
    }
    fn costs(&self) -> Costs {
        match self {
            Data::Points(dim, xs, Rounding::None) => Costs::euclid(*dim, xs),
            Data::Points(dim, xs, Rounding::Nearest) => {
                Costs::euc_2d(*dim, &xs.iter().map(|&x| x as i64).collect::<Vec<_>>())
            }
            Data::Int(n, a) => Costs::int_matrix(*n, a),
            Data::Real(n, a) => Costs::real_matrix(*n, a),
        }
    }
}

const FAMILIES: usize = 12;
fn data(r: &mut Rng, family: usize, n: usize) -> Data {
    let mut points = |dim: usize, rounding, f: &mut dyn FnMut(&mut Rng) -> f64| {
        Data::Points(dim, (0..dim * n).map(|_| f(r)).collect(), rounding)
    };
    let matrix = |r: &mut Rng, sym: bool, f: &mut dyn FnMut(&mut Rng) -> f64| {
        let mut a = vec![0.0; n * n];
        for i in 0..n {
            for j in 0..n {
                a[i * n + j] = if sym && j < i { a[j * n + i] } else { f(r) };
            }
        }
        a
    };
    let ints = |a: Vec<f64>| Data::Int(n, a.into_iter().map(|x| x as i64).collect());
    match family {
        0 => points(2, Rounding::None, &mut |r| r.unit()),
        1 => points(3, Rounding::None, &mut |r| r.unit() * 1e6 - 3e5),
        // a small grid: many ties, repeated points
        2 => points(2, Rounding::None, &mut |r| r.below(6) as f64),
        3 => points(2, Rounding::Nearest, &mut |r| r.below(10_000) as f64),
        4 => points(3, Rounding::Nearest, &mut |r| r.below(5) as f64),
        // clusters of very different scales
        5 => points(2, Rounding::None, &mut |r| {
            let s = 10f64.powi(-(r.below(9) as i32));
            r.below(3) as f64 + s * r.unit()
        }),
        // on a line
        6 => {
            let xs: Vec<f64> = (0..n).flat_map(|_| [r.unit(), 0.0]).collect();
            Data::Points(2, xs, Rounding::None)
        }
        7 => ints(matrix(r, true, &mut |r| r.below(8) as f64)),
        8 => ints(matrix(r, true, &mut |r| r.below(1 << 40) as f64)),
        9 => Data::Real(n, matrix(r, true, &mut |r| r.unit())),
        10 => ints(matrix(r, false, &mut |r| r.below(50) as f64)),
        _ => Data::Real(n, matrix(r, false, &mut |r| r.unit() * r.unit())),
    }
}

fn shape(r: &mut Rng, n: usize) -> (Shape, Option<PathEnds>) {
    let pick = r.below(6);
    let (a, b) = (r.below(n), r.below(n));
    let (start, end) = match pick {
        0 | 1 => return (Shape::Closed, None),
        2 => (None, None),
        3 => (Some(a), None),
        4 => (None, Some(b)),
        _ if a != b || n == 1 => (Some(a), Some(b)),
        _ => (None, None),
    };
    (Shape::Path { start, end }, Some(PathEnds { start, end }))
}

fn claim(c: Class) -> Claim {
    Claim {
        two_opt: matches!(c, Class::TwoOpt | Class::TwoOptOrOpt),
        or_opt: matches!(c, Class::OrOpt | Class::TwoOptOrOpt),
    }
}

fn stated(l: Length) -> Stated {
    match l {
        Length::Int(x) => Stated::Int(x),
        Length::Real(x) => Stated::Real(x),
    }
}

fn judge(c: &Costs, ends: Option<PathEnds>, s: &Solution) -> Result<(), String> {
    verify(c, ends, &s.order, stated(s.length), claim(s.class))
}

/// The counts and the start as well.
fn judge_all(c: &Costs, ends: Option<PathEnds>, opt: &Options, start: Option<&[usize]>, s: &Solution) -> Result<(), String> {
    judge(c, ends, s)?;
    let n = c.n();
    let report = Report {
        start,
        start_length: stated(s.start_length),
        moves: s.moves,
        kicks: s.kicks,
        kicks_asked: opt.kicks,
        asked: Claim {
            two_opt: matches!(opt.improve, Improve::TwoOpt | Improve::TwoOptOrOpt | Improve::LinKernighan),
            or_opt: matches!(opt.improve, Improve::OrOpt | Improve::TwoOptOrOpt | Improve::LinKernighan),
        },
        certify: opt.certify || opt.neighbors + 1 >= n || n < 8 || !c.is_symmetric(),
        claim: claim(s.class),
        stopped: s.stopped,
    };
    verify_report(c, ends, &s.order, stated(s.length), &report)
}

fn improves(sym: bool) -> &'static [Improve] {
    if sym {
        &[Improve::TwoOpt, Improve::OrOpt, Improve::TwoOptOrOpt, Improve::LinKernighan]
    } else {
        &[Improve::OrOpt]
    }
}

#[test]
fn certified_answers() {
    let mut r = Rng(20261222);
    let mut runs = 0;
    for round in 0..(if cfg!(debug_assertions) { 6000 } else { 60000 }) {
        let n = if round % 10 == 0 { 40 + r.below(160) } else { 1 + r.below(30) };
        let d = data(&mut r, round % FAMILIES, n);
        let (inst, costs) = (d.instance(), d.costs());
        let (shape, ends) = shape(&mut r, n);
        let mut perm: Vec<usize> = (0..n).collect();
        for i in (1..n).rev() {
            perm.swap(i, r.below(i + 1));
        }
        if let Some(e) = ends {
            if let Some(s) = e.start {
                let at = perm.iter().position(|&c| c == s).unwrap();
                perm.swap(0, at);
            }
            if let Some(t) = e.end {
                let at = perm.iter().position(|&c| c == t).unwrap();
                perm.swap(n - 1, at);
            }
        }
        for &improve in improves(inst.is_symmetric()) {
            let start = match r.below(3) {
                0 => Start::Greedy,
                1 => Start::NearestNeighbor { from: None },
                _ => Start::Given(&perm),
            };
            let opt = Options {
                shape,
                start,
                improve,
                neighbors: 1 + r.below(12),
                certify: r.below(4) != 0,
                kicks: r.below(3) as u64 * 10,
                seed: r.next(),
                max_depth: 3 + r.below(60),
            };
            let s = solve(&inst, &opt, &mut || false).unwrap();
            let built = match start {
                Start::Given(p) => p.to_vec(),
                Start::Greedy => build(&costs, ends, Build::Greedy),
                _ => {
                    let first = ends.is_some_and(|e| e.end == Some(0) && n > 1) as usize;
                    build(&costs, ends, Build::Nearest(first))
                }
            };
            judge_all(&costs, ends, &opt, Some(&built), &s)
                .unwrap_or_else(|e| panic!("round {round} {opt:?}: {e}\n{s:?}"));
            assert!(s.length.to_f64() <= s.start_length.to_f64());
            assert!(!s.stopped && s.class != Class::Unimproved);
            if opt.certify {
                assert_ne!(s.class, Class::NeighborLists);
            }
            if n <= 9 {
                let best = optimum(&costs, ends);
                assert!(s.length.to_f64() >= best * (1.0 - 1e-14), "{s:?} {best}");
            }
            assert_eq!(s, solve(&inst, &opt, &mut || false).unwrap());
            runs += 1;
        }
    }
    println!("{runs} runs");
}

/// The constructions against the literal ones of the checker, equal orders included the ties.
#[test]
fn constructions_by_definition() {
    let mut r = Rng(77);
    for round in 0..4800 {
        // above 8 cities the k-d tree has several leaves
        let n = 1 + r.below(if round % 20 == 0 { 60 } else { 20 });
        let d = data(&mut r, round % FAMILIES, n);
        let (inst, costs) = (d.instance(), d.costs());
        let (shape, ends) = shape(&mut r, n);
        let (s0, e0) = ends.map_or((None, None), |e| (e.start, e.end));
        let mut from = r.below(n);
        if n > 1 && e0 == Some(from) {
            from = (from + 1) % n;
        }
        let mut list = vec![(Start::Greedy, Build::Greedy)];
        if s0.is_none() {
            list.push((Start::NearestNeighbor { from: Some(from) }, Build::Nearest(from)));
            let first = (e0 == Some(0) && n > 1) as usize;
            list.push((Start::NearestNeighbor { from: None }, Build::Nearest(first)));
        } else {
            list.push((Start::NearestNeighbor { from: None }, Build::Nearest(0)));
        }
        if s0.is_none() && e0.is_none() {
            list.push((Start::CheapestInsertion { from: Some(from) }, Build::Insertion(from)));
        } else {
            list.push((Start::CheapestInsertion { from: None }, Build::Insertion(0)));
        }
        if inst.is_symmetric() {
            if ends.is_none() {
                list.push((Start::Savings { hub: Some(from) }, Build::Savings(from)));
            } else {
                list.push((Start::Savings { hub: None }, Build::Greedy));
            }
        }
        for (start, how) in list {
            let opt = Options { shape, start, improve: Improve::None, ..Options::default() };
            let s = solve(&inst, &opt, &mut || false).unwrap();
            let want = build(&costs, ends, how);
            // compare as cycles or paths, up to direction
            let want = Options { start: Start::Given(&want), ..opt };
            let want = solve(&inst, &want, &mut || false).unwrap();
            assert_eq!(s.order, want.order, "round {round} n {n} {how:?} {shape:?}");
            judge_all(&costs, ends, &opt, Some(&build(&costs, ends, how)), &s).unwrap();
        }
    }
}

/// The k-d tree versions of greedy and savings start above 2000 cities.
#[test]
fn constructions_large() {
    let mut r = Rng(5);
    for (family, n) in [(0, 2100), (2, 2050), (3, 2300), (4, 2010), (5, 2200), (1, 2100), (6, 2020)] {
        let d = data(&mut r, family, n);
        let inst = d.instance();
        let Data::Points(dim, xs, _) = &d else { unreachable!() };
        // the same distances as a matrix, which takes the other route
        let table = d.costs().table();
        let same = match d.costs() {
            Costs::IntPoints { .. } => Data::Int(n, table.into_iter().map(|x| x as i64).collect()),
            _ => Data::Real(n, table),
        };
        assert_eq!(xs.len(), dim * n);
        let other = same.instance();
        let paths = [Shape::Closed, Shape::Path { start: Some(3), end: Some(1) }];
        for shape in paths {
            for start in [
                Start::Greedy,
                Start::Savings { hub: None },
                Start::NearestNeighbor { from: None },
                Start::CheapestInsertion { from: None },
            ] {
                let opt = Options { shape, start, improve: Improve::None, ..Options::default() };
                let a = solve(&inst, &opt, &mut || false).unwrap();
                let b = solve(&other, &opt, &mut || false).unwrap();
                assert_eq!(a.order, b.order, "family {family} {start:?} {shape:?}");
            }
        }
    }
}

/// Certified tours at sizes where the tree search does real work, and no crossings.
#[test]
fn certified_large() {
    let mut r = Rng(9);
    for (family, n) in [(0, 3000), (2, 1500), (3, 2500), (5, 2000), (1, 2000), (9, 700), (8, 700)] {
        let d = data(&mut r, family, n);
        let costs = d.costs();
        for improve in improves(true) {
            for (shape, ends) in
                [(Shape::Closed, None), (Shape::Path { start: None, end: None }, Some(PathEnds { start: None, end: None }))]
            {
                let opt = Options { shape, improve: *improve, neighbors: 5, ..Options::default() };
                let s = solve(&d.instance(), &opt, &mut || false).unwrap();
                judge(&costs, ends, &s).unwrap_or_else(|e| panic!("family {family} {improve:?}: {e}"));
                if let (Data::Points(2, xs, Rounding::None), None, true) = (&d, ends, *improve != Improve::OrOpt) {
                    assert_eq!(crossing(xs, &s.order), None);
                }
            }
        }
    }
}

/// The checker accepts right answers at the ends of the range: 5000 x 5000 matrices, 20000 points (100000 in
/// the next test), the largest
/// and smallest coordinates and entries.
#[test]
fn whole_range() {
    let mut r = Rng(8);
    let scaled = |r: &mut Rng, n: usize, f: f64| Data::Points(2, (0..2 * n).map(|_| (r.unit() - 0.5) * f).collect(), Rounding::None);
    let edge = i64::MAX / (4 * (300 + 64));
    let (big, small) = (2f64.powi(1000), 2f64.powi(-1000) * 2f64.powi(-40));
    let cases = [
        scaled(&mut r, 20_000, 1.0),
        data(&mut r, 9, 5000),
        scaled(&mut r, 300, 2.0 * big),
        scaled(&mut r, 300, small),
        Data::Points(2, (0..600).map(|_| ((r.unit() - 0.5) * 2f64.powi(41)).round()).collect(), Rounding::Nearest),
        Data::Int(300, (0..90_000).map(|x| edge - ((x / 300) ^ (x % 300))).collect()),
        Data::Real(300, (0..90_000).map(|x| f64::MAX / 1456.0 / (1 + ((x / 300) ^ (x % 300))) as f64).collect()),
    ];
    for (at, d) in cases.iter().enumerate() {
        let costs = d.costs();
        let opt = Options { improve: Improve::TwoOptOrOpt, kicks: 100, ..Options::default() };
        let s = solve(&d.instance(), &opt, &mut || false).unwrap();
        judge_all(&costs, None, &opt, None, &s).unwrap_or_else(|e| panic!("case {at}: {e}"));
    }
}

/// The largest number of points; the checker's scan is quadratic and takes minutes.
#[test]
#[ignore]
fn largest_points() {
    let mut r = Rng(80);
    let d = Data::Points(2, (0..200_000).map(|_| r.unit()).collect(), Rounding::None);
    let opt = Options { improve: Improve::TwoOptOrOpt, kicks: 100, ..Options::default() };
    let s = solve(&d.instance(), &opt, &mut || false).unwrap();
    judge_all(&d.costs(), None, &opt, None, &s).unwrap();
}

/// How often the kicked search finds the optimum for n = 10 (reported; a weak bound is asserted).
#[test]
fn finds_small_optima() {
    let mut r = Rng(31);
    let (mut hits, mut plain, mut runs) = (0, 0, 0);
    for round in 0..600 {
        let d = data(&mut r, [0, 3, 8, 9][round % 4], 10);
        let (inst, costs) = (d.instance(), d.costs());
        let best = optimum(&costs, None);
        let run = |kicks| {
            let opt = Options { kicks, seed: round as u64, ..Options::default() };
            solve(&inst, &opt, &mut || false).unwrap().length.to_f64() <= best * (1.0 + 1e-12)
        };
        runs += 1;
        plain += run(0) as u32;
        hits += run(50) as u32;
    }
    println!("optimal: {plain} of {runs} without kicks, {hits} with 50 kicks");
    assert!(hits > 500);
}

#[test]
fn broken_answers_are_refused() {
    let mut r = Rng(4);
    let d = data(&mut r, 3, 60);
    let (inst, costs) = (d.instance(), d.costs());
    let good = solve(&inst, &Options::default(), &mut || false).unwrap();
    assert!(judge(&costs, None, &good).is_ok());
    let refuse = |s: &Solution, what: &str| {
        let e = judge(&costs, None, s).expect_err(what);
        assert!(e.contains(what), "{e} instead of {what}");
    };
    // a repeated city
    let mut s = good.clone();
    s.order[5] = s.order[6];
    refuse(&s, "permutation");
    // a missing city
    let mut s = good.clone();
    s.order.pop();
    refuse(&s, "permutation");
    // the wrong direction, and the wrong beginning
    let mut s = good.clone();
    s.order[1..].reverse();
    refuse(&s, "form");
    let mut s = good.clone();
    s.order.rotate_left(1);
    refuse(&s, "form");
    // a reversal without a new length
    let mut s = good.clone();
    s.order[10..20].reverse();
    refuse(&s, "length");
    // an improving move left behind: undo one by reversing a stretch, with the right length
    let mut s = good.clone();
    s.order[10..20].reverse();
    s.length = tsp_local::tour_length(&inst, Shape::Closed, &s.order).unwrap();
    refuse(&s, "improving");
    // the same for a moved city, with a claim about Or-opt only
    let mut s = good.clone();
    let c = s.order.remove(20);
    s.order.insert(40, c);
    s.length = tsp_local::tour_length(&inst, Shape::Closed, &s.order).unwrap();
    s.class = Class::OrOpt;
    refuse(&s, "improving");
    // a length that is off by one
    let mut s = good.clone();
    if let Length::Int(x) = &mut s.length {
        *x -= 1;
    }
    refuse(&s, "length");
    // a construction claimed to be optimal
    let opt = Options { improve: Improve::None, start: Start::NearestNeighbor { from: None }, ..Options::default() };
    let mut s = solve(&inst, &opt, &mut || false).unwrap();
    s.class = Class::TwoOptOrOpt;
    refuse(&s, "improving");
    // a wrong report: start length, counts, claims
    let opt = Options { kicks: 7, ..Options::default() };
    let good = solve(&inst, &opt, &mut || false).unwrap();
    let start = build(&costs, None, Build::Greedy);
    let report = |s: &Solution| judge_all(&costs, None, &opt, Some(&start), s);
    assert_eq!(report(&good), Ok(()));
    let wrong: [(&str, fn(&mut Solution)); 9] = [
        ("start length", |s| s.start_length = Length::Int(s.start_length.to_f64() as i64 + 1)),
        ("wrong kind", |s| s.start_length = Length::Real(s.start_length.to_f64())),
        ("counts", |s| s.kicks = 6),
        ("asked", |s| s.class = Class::NeighborLists),
        // true, but less than what was asked for
        ("asked", |s| s.class = Class::TwoOpt),
        ("asked", |s| s.class = Class::OrOpt),
        ("stopped", |s| s.stopped = true),
        ("changed", |s| (s.moves, s.kicks) = (0, 0)),
        ("start length", |s| s.start_length = s.length),
    ];
    for (what, f) in wrong {
        let mut s = good.clone();
        f(&mut s);
        let e = report(&s).expect_err(what);
        assert!(e.contains(what) || what == "wrong kind", "{e} instead of {what}");
    }
    // a start from another rule: nearest neighbour called greedy, and the tie rule turned round
    let nn = Options { improve: Improve::None, start: Start::NearestNeighbor { from: None }, ..Options::default() };
    let s = solve(&inst, &nn, &mut || false).unwrap();
    assert!(judge_all(&costs, None, &nn, Some(&start), &s).is_err());
    // a free path that gets shorter only by joining its ends and cutting elsewhere, here with the city 4 at the joint
    let a = [0, 3, 3, 4, 6, 3, 0, 2, 7, 7, 3, 2, 0, 1, 3, 4, 7, 1, 0, 6, 6, 7, 3, 6, 0];
    let free = Some(PathEnds { start: None, end: None });
    for class in [Class::OrOpt, Class::TwoOptOrOpt] {
        let e = verify(&Costs::int_matrix(5, &a), free, &[0, 1, 2, 3, 4], Stated::Int(12), claim(class)).unwrap_err();
        assert!(e.contains("open the path"), "{e}");
    }
    verify(&Costs::int_matrix(5, &a), free, &[0, 1, 2, 3, 4], Stated::Int(12), claim(Class::TwoOpt)).unwrap();
    // the same over the joint alone, directed, where a free and a fixed end differ
    let a = [0, 1, 9, 1, 0, 1, 1, 9, 0];
    let mut a: Vec<i64> = a.to_vec();
    a[7] = 8;
    let path = |start, end| Some(PathEnds { start, end });
    let c = Costs::int_matrix(3, &a);
    assert!(!c.is_symmetric());
    // 0 -> 2 -> 1 costs 9 + 8; 2 -> 0 -> 1 and 1 -> 2 -> 0 cost 2
    for (ends, ok) in [(path(None, None), false), (path(Some(0), Some(1)), true)] {
        assert_eq!(verify(&c, ends, &[0, 2, 1], Stated::Int(17), claim(Class::OrOpt)).is_ok(), ok);
    }
    // a claim about 2-opt for an asymmetric matrix
    let c = Costs::int_matrix(4, &[0, 9, 1, 1, 1, 0, 9, 1, 1, 1, 0, 9, 9, 1, 1, 0]);
    let two = Claim { two_opt: true, or_opt: false };
    assert!(verify(&c, None, &[0, 1, 2, 3], Stated::Int(36), two).unwrap_err().contains("asymmetric"));
    // a path that misses its fixed end
    let ends = PathEnds { start: Some(3), end: Some(4) };
    let opt = Options { shape: Shape::Path { start: Some(3), end: Some(4) }, ..Options::default() };
    let mut s = solve(&inst, &opt, &mut || false).unwrap();
    assert!(judge(&costs, Some(ends), &s).is_ok());
    s.order.reverse();
    assert!(judge(&costs, Some(ends), &s).is_err());
}

/// The checker's moves over the ends of a path against all tours built as lists: it refuses exactly when one is shorter.
#[test]
fn path_moves_by_lists() {
    let mut r = Rng(99);
    let mut refused = 0;
    for _ in 0..20_000 {
        let n = 3 + r.below(5);
        let symmetric = r.below(2) == 0;
        let mut a = vec![0i64; n * n];
        for i in 0..n {
            for j in 0..n {
                a[i * n + j] = if symmetric && j < i { a[j * n + i] } else { r.below(9) as i64 };
            }
        }
        let c = Costs::int_matrix(n, &a);
        // the cities 0, 1, .. in order; the joint is n
        let fixed = (r.below(2) == 0, r.below(2) == 0);
        let ends = PathEnds { start: fixed.0.then_some(0), end: fixed.1.then_some(n - 1) };
        let length = |w: &[usize]| {
            (0..=n).map(|i| (w[i], w[(i + 1) % (n + 1)])).map(|(x, y)| if x == n || y == n { 0 } else { a[x * n + y] }).sum::<i64>()
        };
        let cycle: Vec<usize> = (0..=n).collect();
        let base = length(&cycle);
        let bad = |x: usize, y: usize| (x == n && y == 0 && fixed.0) || (y == n && x == n - 1 && fixed.1);
        let mut shorter = false;
        for at in 0..=n {
            for len in 1..=3.min(n - 1) {
                let mut w = cycle.clone();
                w.rotate_left(at);
                let rest = w.split_off(len);
                if bad(rest[rest.len() - 1], w[0]) || bad(w[len - 1], rest[0]) {
                    continue;
                }
                for gap in 1..rest.len() {
                    if bad(rest[gap - 1], rest[gap]) {
                        continue;
                    }
                    let back: Vec<usize> = w.iter().rev().copied().collect();
                    let sides = if c.is_symmetric() { 2 } else { 1 };
                    for piece in [&w, &back].into_iter().take(sides) {
                        shorter |= length(&[&rest[..gap], piece, &rest[gap..]].concat()) < base;
                    }
                }
            }
        }
        let order: Vec<usize> = (0..n).collect();
        let got = verify(&c, Some(ends), &order, Stated::Int(base), Claim { two_opt: false, or_opt: true });
        assert_eq!(got.is_err(), shorter, "{a:?} {ends:?} {got:?}");
        refused += usize::from(shorter);
    }
    assert!(refused > 1000 && refused < 19_900, "{refused}");
}

/// Very many tiny matrices with entries of mixed size, where an improving move is often seen from one of its
/// ends only (zero entries and free paths, where the extra city J ends a segment): the certificate of the scan must hold for each.
#[test]
fn certified_tiny_matrices() {
    let mut r = Rng(1234567);
    let sizes = [0, 0, 0, 1, 2, 3, 5, 8, 13, 40, 100];
    for round in 0..150_000 {
        let n = 5 + r.below(6);
        let mut a = vec![0i64; n * n];
        for i in 0..n {
            for j in 0..i {
                a[i * n + j] = sizes[r.below(sizes.len())];
                a[j * n + i] = a[i * n + j];
            }
        }
        let (inst, costs) = (Instance::matrix_i64(n, &a).unwrap(), Costs::int_matrix(n, &a));
        let order: Vec<usize> = (0..n).collect();
        let free = PathEnds { start: None, end: None };
        let (shape, ends) = [(Shape::Closed, None), (Shape::Path { start: None, end: None }, Some(free))][round % 2];
        for improve in [Improve::OrOpt, Improve::TwoOptOrOpt] {
            let opt = Options { shape, improve, start: Start::Given(&order), neighbors: 1, ..Options::default() };
            let s = solve(&inst, &opt, &mut || false).unwrap();
            judge_all(&costs, ends, &opt, Some(&order), &s).unwrap_or_else(|e| panic!("{round}: {e} {a:?}"));
        }
    }
}
