//! Travelling salesman heuristics (engine/algo-tours-tsp-local), for lib/_packs/tours_tsp_local.py.

use algohost::*;
use tsp_local::{solve, Class, Improve, Instance, Length, Options, Rounding, Shape, Start};

fn code(e: tsp_local::Error) -> i32 {
    use tsp_local::Error::*;
    match e {
        Cancelled => STOPPED,
        TooManyCities => own(0),
        BadDimension => own(1),
        BadShape => own(2),
        BadEntry(_) => own(3),
        TooLarge(_) => own(4),
        BadEnds => own(5),
        BadStart => own(6),
        BadOrder => own(7),
        NeedsSymmetric => own(8),
        BadOption => own(9),
    }
}

/// A 64-bit integer in two halves, the lower one first: a double would round it.
fn halves(x: u64) -> [u32; 2] {
    [x as u32, (x >> 32) as u32]
}

/// A tour or path through all cities.  Arrays: the costs, and the order to begin with or None.  The costs are points
/// (a row for each) or a matrix, float64.
/// Numbers: the cities; the dimension of the points, 0 for a matrix; 1 to round the points' distances to integers, or
/// if the matrix has integers, which are then added as such;
/// 1 for a path; its first and its last city (negative: free); the construction (0 nearest neighbour, 1 greedy,
/// 2 savings, 3 cheapest insertion, 4 the given order) and the city it begins at or its hub (negative: the default); the
/// improvement (0 none, 1 2-opt, 2 Or-opt, 3 both, 4 Lin-Kernighan, 5 that, or Or-opt if the matrix is asymmetric);
/// neighbours, 1 to certify, kicks, the two halves of the seed, the longest chain.
/// Results: the order (uint32); [class (0 none, 1 neighbour lists, 2 2-opt, 3 Or-opt, 4 both), moves, kicks,
/// symmetric, integral]; the length and that of the first tour, as float64, or as halves if they are integers.
pub const TOUR: Kernel = Kernel {
    name: "tsp",
    what: "The travelling salesman search",
    // Bytes, with n cities, chains of d <= n + 2 edges, lists of k; an array that grows by doubling counts three times (it
    // is copied from one of half its size), and nothing is taken to be used again.
    //   the cities: points 24 n; k-d tree 8 n and up to n / 2 + 1 nodes of 72 (doubling): 140 n.  A matrix of integers: 8 n^2
    //   a construction, at most: rows of 2 bytes a pair (one direction n^2, both 2 n^2) with their heads and the allocator's (36 + 16) n,
    //     one row while it is sorted 48 n, heap 48 n (insertion: 72 n), fragments, pool and places 19 n, savings 8 n, tour 12 n: 211 n
    //   the lists 4 n k, a row of them 48 n
    //   the search: tour 8 n, queue 12 n, marks n, candidates of a scan 12 n, log 48 (n + 1000 + 3 (d + 6)), the tour before a kick 8 n and
    //     its cities 24 n and marks n, edges of a chain 24 d: 114 n + 168 d; asymmetric: the same places and 72 n for the touched cities
    //   the given order twice 8 n, its check n, the answer 16 n and 4 n: 29 n
    // 614 n + 168 d in all; each count of n has the path's joint too.
    need: |x, len| {
        let (&[n, dim, rounded, .., construct, _, improve, neighbors, _, _, _, _, depth], &[numbers, _]) = (x, len) else { return Need::default() };
        let (cities, integers) = (n + 1.0, dim == 0.0 && rounded == 1.0);
        let pairs = if construct == 1.0 || construct == 2.0 { if dim == 0.0 { 2.0 * n * n } else { n.min(2000.0) * n.min(2000.0) } } else { 0.0 };
        let lists = if improve == 0.0 { 0.0 } else { 4.0 * n * neighbors.min(n) };
        let costs = if integers { 8.0 * numbers } else { 0.0 };
        Need {
            work: costs + pairs + lists + 614.0 * cities + 168.0 * depth.min(n + 2.0) + 65536.0,
            largest: costs.max(lists).max(72.0 * cities).max(48.0 * (cities + 1000.0)),
            results: 4.0 * n + 128.0,
        }
    },
    run: |call| {
        let [n, dim, rounded, path, first, last, construct, begin, improve, neighbors, certify, kicks, low, high, depth] = call.numbers()?;
        let n = n as usize;
        let city = |x: f64| (x >= 0.0).then_some(x as usize);
        let (reals, order) = (call.f64s(0)?, call.u32s_or_none(1)?);
        let order: Option<Vec<usize>> = order.map(|o| o.into_iter().map(|c| c as usize).collect());
        // (a number out of range becomes the largest integer, which is refused)
        let (reals, integers): (Vec<f64>, Vec<i64>) =
            if dim == 0.0 && rounded != 0.0 { (vec![], reals.into_iter().map(|x| x as i64).collect()) } else { (reals, vec![]) };
        if stop() {
            return Err(STOPPED);
        }
        let instance = match (dim as usize, rounded != 0.0) {
            (0, false) => Instance::matrix_f64(n, &reals),
            (0, true) => Instance::matrix_i64(n, &integers),
            (d, false) => Instance::points(d, &reals, Rounding::None),
            (d, true) => Instance::points(d, &reals, Rounding::Nearest),
        }
        .map_err(code)?;
        let options = Options {
            shape: if path != 0.0 { Shape::Path { start: city(first), end: city(last) } } else { Shape::Closed },
            start: match (construct as u32, &order) {
                (0, _) => Start::NearestNeighbor { from: city(begin) },
                (1, _) => Start::Greedy,
                (2, _) => Start::Savings { hub: city(begin) },
                (3, _) => Start::CheapestInsertion { from: city(begin) },
                (4, Some(o)) => Start::Given(o),
                _ => return Err(HOST),
            },
            improve: match improve as u32 {
                0 => Improve::None,
                1 => Improve::TwoOpt,
                2 => Improve::OrOpt,
                3 => Improve::TwoOptOrOpt,
                4 => Improve::LinKernighan,
                _ if instance.is_symmetric() => Improve::LinKernighan,
                _ => Improve::OrOpt,
            },
            neighbors: neighbors as usize,
            certify: certify != 0.0,
            kicks: kicks as u64,
            seed: low as u64 | (high as u64) << 32,
            max_depth: depth as usize,
        };
        let s = solve(&instance, &options, &mut stop).map_err(code)?;
        if s.stopped {
            return Err(STOPPED);
        }
        let class = match s.class {
            Class::Unimproved => 0.0,
            Class::NeighborLists => 1.0,
            Class::TwoOpt => 2.0,
            Class::OrOpt => 3.0,
            Class::TwoOptOrOpt => 4.0,
        };
        let integral = matches!(s.length, Length::Int(_));
        call.give_u32s(s.order)?;
        call.give_f64s(vec![class, s.moves as f64, s.kicks as f64, instance.is_symmetric() as u32 as f64, integral as u32 as f64])?;
        match (s.length, s.start_length) {
            (Length::Int(a), Length::Int(b)) => call.give(Array::U32([halves(a as u64), halves(b as u64)].concat()), &[4]),
            (a, b) => call.give_f64s(vec![a.to_f64(), b.to_f64()]),
        }
    },
};
