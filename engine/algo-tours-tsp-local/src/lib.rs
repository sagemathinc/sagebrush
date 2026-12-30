//! Travelling salesman heuristics: nearest neighbour, greedy, savings and cheapest insertion tours,
//! improved by 2-opt, Or-opt, Lin-Kernighan chains and seeded double-bridge kicks. See SPEC.md.

mod asym;
mod construct;
mod metric;
mod search;
mod tour;
mod tree;

use metric::{Closed, MatrixOf, Metric, Num, Plain, Rounded, Ticker, NONE};
use search::Moves;
use std::fmt;

/// The edges of a growing tour are numbered in 32 bits, two for each city and three more.
pub const MAX_POINTS: usize = (1 << 31) - 2;
/// A city of a matrix is 16 bits in the sorted rows of `greedy_edges`.
pub const MAX_MATRIX: usize = 1 << 16;
/// The longest chain for f64: 2 * 2000 + 4 terms of a gain, each with an error of at most 2^-53 B, stay below the
/// threshold 0.5e-12 B (SPEC.md, guarantee 5). Integers have no such bound.
const MAX_DEPTH: usize = 2000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Rounding {
    /// The computed Euclidean distance.
    None,
    /// floor(distance + 0.5), an integer (EUC_2D of TSPLIB).
    Nearest,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    /// More cities than the kind of instance allows.
    TooManyCities,
    /// The dimension is not 2 or 3.
    BadDimension,
    /// The array does not have dim * n or n * n entries.
    BadShape,
    /// NaN, infinite or negative entry, or NaN or infinite coordinate, at this array index.
    BadEntry(usize),
    /// An entry or coordinate so large that sums could overflow, at this array index.
    TooLarge(usize),
    /// A fixed end out of range, or equal fixed ends of a path with several cities.
    BadEnds,
    /// `from` or `hub` out of range or in conflict with the shape.
    BadStart,
    /// The given order is not a permutation, or does not have the fixed ends.
    BadOrder,
    /// The construction or the improvement needs a symmetric instance.
    NeedsSymmetric,
    /// `neighbors` = 0 or lists longer than an array can be, or `max_depth` below 3, or above 2000 for f64 costs.
    BadOption,
    Cancelled,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::TooManyCities => write!(f, "too many cities (points: {MAX_POINTS}, matrix: {MAX_MATRIX})"),
            Error::BadDimension => write!(f, "the dimension must be 2 or 3"),
            Error::BadShape => write!(f, "the array has the wrong length"),
            Error::BadEntry(i) => write!(f, "entry {i} is NaN, infinite or negative"),
            Error::TooLarge(i) => write!(f, "entry {i} is too large"),
            Error::BadEnds => write!(f, "the fixed ends of the path are not two different cities"),
            Error::BadStart => write!(f, "the first city or hub is out of range or conflicts with the path"),
            Error::BadOrder => write!(f, "the given order is not a permutation with the fixed ends"),
            Error::NeedsSymmetric => write!(f, "this method needs a symmetric instance"),
            Error::BadOption => write!(f, "neighbors or max_depth is out of range"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}
impl std::error::Error for Error {}

enum Kind<'a> {
    Points(Vec<[f64; 3]>, Rounding),
    Int(&'a [i64]),
    Real(&'a [f64]),
}

/// A checked instance.
pub struct Instance<'a> {
    n: usize,
    symmetric: bool,
    kind: Kind<'a>,
}

impl<'a> Instance<'a> {
    /// `coords` holds dim numbers per city.
    pub fn points(dim: usize, coords: &[f64], rounding: Rounding) -> Result<Instance<'static>, Error> {
        if dim != 2 && dim != 3 {
            return Err(Error::BadDimension);
        }
        if coords.len() % dim != 0 {
            return Err(Error::BadShape);
        }
        let n = coords.len() / dim;
        if n > MAX_POINTS {
            return Err(Error::TooManyCities);
        }
        // a distance is below 4 times the largest coordinate; from about 2^19 (rounded) and 2^20 cities on, the
        // second bound is the smaller one: 4 (n + 64) distances must not overflow
        let many = 16.0 * (n as f64 + 64.0);
        let limit = match rounding {
            Rounding::None => f64::from_bits((1023 + 1000) << 52).min(f64::MAX / many), // 2^1000
            Rounding::Nearest => ((1u64 << 40) as f64).min((1u64 << 63) as f64 / many),
        };
        for (i, c) in coords.iter().enumerate() {
            if !c.is_finite() {
                return Err(Error::BadEntry(i));
            }
            if c.abs() > limit {
                return Err(Error::TooLarge(i));
            }
        }
        let p = coords.chunks_exact(dim).map(|c| [c[0], c[1], if dim == 3 { c[2] } else { 0.0 }]);
        Ok(Instance { n, symmetric: true, kind: Kind::Points(p.collect(), rounding) })
    }

    pub fn matrix_i64(n: usize, a: &'a [i64]) -> Result<Self, Error> {
        check_size(n, a.len())?;
        if let Some(i) = a.iter().position(|&x| x < 0) {
            return Err(Error::BadEntry(i));
        }
        let limit = i64::MAX / (4 * (n as i64 + 64));
        if let Some(i) = a.iter().position(|&x| x > limit) {
            return Err(Error::TooLarge(i));
        }
        Ok(Instance { n, symmetric: is_symmetric(n, a), kind: Kind::Int(a) })
    }

    pub fn matrix_f64(n: usize, a: &'a [f64]) -> Result<Self, Error> {
        check_size(n, a.len())?;
        if let Some(i) = a.iter().position(|&x| !(x >= 0.0 && x.is_finite())) {
            return Err(Error::BadEntry(i));
        }
        let limit = f64::MAX / (4 * (n + 64)) as f64;
        if let Some(i) = a.iter().position(|&x| x > limit) {
            return Err(Error::TooLarge(i));
        }
        Ok(Instance { n, symmetric: is_symmetric(n, a), kind: Kind::Real(a) })
    }

    pub fn len(&self) -> usize {
        self.n
    }
    pub fn is_empty(&self) -> bool {
        self.n == 0
    }
    pub fn is_symmetric(&self) -> bool {
        self.symmetric
    }
}

fn check_size(n: usize, len: usize) -> Result<(), Error> {
    if n > MAX_MATRIX {
        return Err(Error::TooManyCities);
    }
    if n.checked_mul(n) != Some(len) {
        return Err(Error::BadShape);
    }
    Ok(())
}

fn is_symmetric<C: PartialEq>(n: usize, a: &[C]) -> bool {
    const B: usize = 64;
    for i0 in (0..n).step_by(B) {
        for j0 in (0..=i0).step_by(B) {
            for i in i0..(i0 + B).min(n) {
                for j in j0..(j0 + B).min(i) {
                    if a[i * n + j] != a[j * n + i] {
                        return false;
                    }
                }
            }
        }
    }
    true
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shape {
    Closed,
    /// A Hamiltonian path; `None` is a free end.
    Path { start: Option<usize>, end: Option<usize> },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Start<'a> {
    NearestNeighbor { from: Option<usize> },
    Greedy,
    Savings { hub: Option<usize> },
    CheapestInsertion { from: Option<usize> },
    Given(&'a [usize]),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Improve {
    None,
    TwoOpt,
    OrOpt,
    TwoOptOrOpt,
    LinKernighan,
}

#[derive(Clone, Copy, Debug)]
pub struct Options<'a> {
    pub shape: Shape,
    pub start: Start<'a>,
    pub improve: Improve,
    /// Length of the neighbour lists.
    pub neighbors: usize,
    /// Finish with a scan of the whole 2-opt and Or-opt neighbourhood.
    pub certify: bool,
    /// Number of double-bridge kicks.
    pub kicks: u64,
    pub seed: u64,
    /// Longest Lin-Kernighan chain.
    pub max_depth: usize,
}

impl Default for Options<'_> {
    fn default() -> Self {
        Options {
            shape: Shape::Closed,
            start: Start::Greedy,
            improve: Improve::LinKernighan,
            neighbors: 10,
            certify: true,
            kicks: 0,
            seed: 0,
            max_depth: 50,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Length {
    Int(i64),
    Real(f64),
}
impl Length {
    pub fn to_f64(self) -> f64 {
        match self {
            Length::Int(x) => x as f64,
            Length::Real(x) => x,
        }
    }
}

/// What is known about the moves that are left.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Class {
    Unimproved,
    /// The search from the neighbour lists found nothing more; no certificate.
    NeighborLists,
    /// No 2-opt move gains more than eps.
    TwoOpt,
    /// No Or-opt move gains more than eps.
    OrOpt,
    /// Neither does.
    TwoOptOrOpt,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Solution {
    pub order: Vec<usize>,
    pub length: Length,
    pub start_length: Length,
    pub class: Class,
    pub moves: u64,
    pub kicks: u64,
    pub stopped: bool,
}

trait ToLength: Num {
    fn sum(terms: impl Iterator<Item = Self>) -> Self;
    fn wrap(self) -> Length;
}
impl ToLength for i64 {
    fn sum(terms: impl Iterator<Item = i64>) -> i64 {
        terms.sum()
    }
    fn wrap(self) -> Length {
        Length::Int(self)
    }
}
impl ToLength for f64 {
    /// Compensated sum; the terms are not negative.
    fn sum(terms: impl Iterator<Item = f64>) -> f64 {
        let (mut s, mut err) = (0.0f64, 0.0f64);
        for x in terms {
            let t = s + x;
            err += if s >= x { (s - t) + x } else { (x - t) + s };
            s = t;
        }
        s + err
    }
    fn wrap(self) -> Length {
        Length::Real(self)
    }
}

fn cycle_length<M: Metric>(t: &Closed<M>, order: &[u32]) -> M::C
where
    M::C: ToLength,
{
    if order.len() < 2 {
        return M::C::ZERO;
    }
    let next = order[1..].iter().chain(order.first());
    M::C::sum(order.iter().zip(next).map(|(&a, &b)| t.d(a, b)))
}

fn check_ends(n: usize, shape: Shape) -> Result<(u32, u32), Error> {
    let Shape::Path { start, end } = shape else { return Ok((NONE, NONE)) };
    if start.is_some_and(|s| s >= n) || end.is_some_and(|e| e >= n) || (n > 1 && start.is_some() && start == end) {
        return Err(Error::BadEnds);
    }
    Ok((start.map_or(NONE, |s| s as u32), end.map_or(NONE, |e| e as u32)))
}

fn check_order(n: usize, order: &[usize], start: u32, end: u32) -> Result<(), Error> {
    let mut seen = vec![false; n];
    let ok = order.len() == n
        && order.iter().all(|&c| c < n && !std::mem::replace(&mut seen[c], true))
        && (start == NONE || order.first() == Some(&(start as usize)))
        && (end == NONE || order.last() == Some(&(end as usize)));
    ok.then_some(()).ok_or(Error::BadOrder)
}

type Coords<'a> = Option<&'a [[f64; 3]]>;

/// Runs the body with the metric of the instance.
macro_rules! with_metric {
    ($inst:expr, $tick:expr, $m:ident, $points:ident => $body:expr) => {
        match &$inst.kind {
            Kind::Int(a) => {
                let ($m, $points) = (&MatrixOf { n: $inst.n, a }, None as Coords);
                $body
            }
            Kind::Real(a) => {
                let ($m, $points) = (&MatrixOf { n: $inst.n, a }, None as Coords);
                $body
            }
            Kind::Points(p, rounding) => {
                let tree = &tree::Tree::new(p, $tick).ok_or(Error::Cancelled)?;
                let $points: Coords = Some(&p[..]);
                match rounding {
                    Rounding::None => {
                        let $m = &Plain { p, tree };
                        $body
                    }
                    Rounding::Nearest => {
                        let $m = &Rounded { p, tree };
                        $body
                    }
                }
            }
        }
    };
}

/// The length of a given order, after the same checks as for `Start::Given`.
pub fn tour_length(inst: &Instance, shape: Shape, order: &[usize]) -> Result<Length, Error> {
    let (start, end) = check_ends(inst.n, shape)?;
    check_order(inst.n, order, start, end)?;
    with_metric!(inst, &mut |_| false, m, _p => {
        let t = closed(m, shape, start, end);
        Ok(cycle_length(&t, &with_joint(&t, order)).wrap())
    })
}

fn closed<M: Metric>(m: &M, shape: Shape, start: u32, end: u32) -> Closed<'_, M> {
    Closed { m, joint: if shape == Shape::Closed { NONE } else { m.n() as u32 }, start, end }
}

fn with_joint<M: Metric>(t: &Closed<M>, order: &[usize]) -> Vec<u32> {
    let joint = (t.joint != NONE).then_some(t.joint);
    joint.into_iter().chain(order.iter().map(|&c| c as u32)).collect()
}

/// Builds a tour and improves it. `cancel` is polled regularly; true stops the work.
pub fn solve(inst: &Instance, opt: &Options, cancel: &mut dyn FnMut() -> bool) -> Result<Solution, Error> {
    let n = inst.n;
    let (start, end) = check_ends(n, opt.shape)?;
    let path = opt.shape != Shape::Closed;
    if !inst.symmetric
        && (matches!(opt.start, Start::Savings { .. }) || !matches!(opt.improve, Improve::None | Improve::OrOpt))
    {
        return Err(Error::NeedsSymmetric);
    }
    let exact = matches!(inst.kind, Kind::Int(_) | Kind::Points(_, Rounding::Nearest));
    if opt.neighbors == 0 || opt.max_depth < 3 || (opt.max_depth > MAX_DEPTH && !exact) {
        return Err(Error::BadOption);
    }
    let k = opt.neighbors.min(n.saturating_sub(1));
    if inst.symmetric && opt.improve != Improve::None && n as u64 * k as u64 > isize::MAX as u64 / 4 {
        return Err(Error::BadOption);
    }
    let free = start == NONE && end == NONE;
    match opt.start {
        Start::NearestNeighbor { from: Some(f) } => {
            if f >= n || start != NONE || (n > 1 && f as u32 == end) {
                return Err(Error::BadStart);
            }
        }
        Start::CheapestInsertion { from: Some(f) } if f >= n || !free => return Err(Error::BadStart),
        Start::Savings { hub: Some(h) } if h >= n || path => return Err(Error::BadStart),
        Start::Given(order) => check_order(n, order, start, end)?,
        _ => {}
    }
    let mut ticker = Ticker::new(cancel);
    if ticker.tick(1) {
        return Err(Error::Cancelled);
    }
    with_metric!(inst, &mut |s| ticker.tick(s), m, points => {
        run(&closed(m, opt.shape, start, end), points, inst.symmetric, k, opt, &mut ticker)
    })
}

fn run<M: Metric>(
    t: &Closed<M>,
    points: Coords,
    symmetric: bool,
    k: usize,
    opt: &Options,
    ticker: &mut Ticker,
) -> Result<Solution, Error>
where
    M::C: ToLength,
{
    let n = t.m.n();
    let nodes = t.nodes();
    let mut order = if n == 0 {
        with_joint(t, &[])
    } else {
        let built = match opt.start {
            Start::Given(order) => Some(with_joint(t, order)),
            Start::NearestNeighbor { from } => {
                let first = if t.start != NONE { t.start } else { (t.end == 0 && n > 1) as u32 };
                construct::nearest_neighbor(t, points, from.map_or(first, |f| f as u32), ticker)
            }
            Start::Savings { hub } if t.joint == NONE => {
                construct::savings(t, points, hub.unwrap_or(0) as u32, ticker)
            }
            Start::Greedy | Start::Savings { .. } => construct::greedy(t, points, symmetric, ticker),
            Start::CheapestInsertion { from } => {
                construct::cheapest_insertion(t, points, from.unwrap_or(0) as u32, ticker)
            }
        };
        // (each construction ends at the first poll that says true)
        built.ok_or(Error::Cancelled)?
    };
    let length = |order: &[u32]| cycle_length(t, order);
    // measured in the final form, so that equal tours have equal lengths to the last bit
    normalize(t, symmetric, &mut order);
    let start_length = length(&order).wrap();
    let kicks = if nodes < 8 { 0 } else { opt.kicks };
    let (mut order, class, moves, kicks, stopped) = if opt.improve == Improve::None {
        (order, Class::Unimproved, 0, 0, false)
    } else if !symmetric && points.is_none() {
        let mut s = asym::Directed::new(*t, order, ticker);
        let mut kicked = 0;
        let mut done = s.certify(&length);
        if done && kicks > 0 {
            kicked = s.kick(kicks, opt.seed, &length);
            done = kicked == kicks && s.certify(&length);
        }
        let done = done && !s.ticker.hit;
        (s.order, if done { Class::OrOpt } else { Class::Unimproved }, s.count, kicked, !done)
    } else {
        let (moves, class) = match opt.improve {
            Improve::TwoOpt => (Moves { two: true, or: false, lk: false }, Class::TwoOpt),
            Improve::OrOpt => (Moves { two: false, or: true, lk: false }, Class::OrOpt),
            Improve::LinKernighan if nodes >= 8 => (Moves { two: true, or: true, lk: true }, Class::TwoOptOrOpt),
            _ => (Moves { two: true, or: true, lk: false }, Class::TwoOptOrOpt),
        };
        let certify = opt.certify || k + 1 >= n || n < 8;
        if nodes < 4 {
            // all tours are the same one
            (order, class, 0, 0, false)
        } else if let Some(lists) = tree::neighbor_lists(t.m, points, k, &mut |s| ticker.tick(s)) {
            let mut s = search::Search::new(*t, points, lists, k, moves, opt.max_depth, order, ticker);
            let mut kicked = 0;
            let mut done = s.descend(&length);
            if done && kicks > 0 {
                kicked = s.kick(kicks, opt.seed, &length);
                done = kicked == kicks;
            }
            // (the search can end because a poll said true, with an empty queue)
            let done = done && (!certify || s.certify(&length)) && !s.ticker.hit;
            let class = match (done, certify) {
                (false, _) => Class::Unimproved,
                (true, false) => Class::NeighborLists,
                (true, true) => class,
            };
            let count = s.count;
            (s.tour.into_order(), class, count, kicked, !done)
        } else {
            (order, Class::Unimproved, 0, 0, true)
        }
    };
    normalize(t, symmetric, &mut order);
    let final_length = length(&order).wrap();
    let order = order.into_iter().filter(|&c| c != t.joint).map(|c| c as usize).collect();
    Ok(Solution { order, length: final_length, start_length, class, moves, kicks, stopped })
}

/// Brings the cycle into the form of SPEC.md, the joint first if there is one.
fn normalize<M: Metric>(t: &Closed<M>, symmetric: bool, order: &mut [u32]) {
    let head = if t.joint != NONE { t.joint } else { 0 };
    if let Some(at) = order.iter().position(|&c| c == head) {
        order.rotate_left(at);
    }
    let n = order.len();
    if n < 3 || !symmetric {
        return;
    }
    // either direction is allowed for a symmetric instance
    let (first, last) = (order[1], order[n - 1]);
    let turn = if t.start != NONE {
        first != t.start
    } else if t.end != NONE {
        last != t.end
    } else {
        first > last
    };
    if turn {
        order[1..].reverse();
    }
}
