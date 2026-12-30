//! Constrained Delaunay triangulation of points and segments in the plane, and triangulation of polygons with
//! holes. All decisions are exact for the given f64 or i64 coordinates; the output is a function of the
//! input alone. Definitions, proofs and limits: SPEC.md. Sources: PROVENANCE.md.

mod big;
mod cavity;
mod dt;
mod lines;
mod mesh;
mod polygon;
mod pred;

pub use big::{Big, Rational};
pub use polygon::{triangulate_polygon, triangulate_polygon_i64, PolygonTriangulation};
pub use pred::Coord;

use mesh::{Halt, Mesh};
use pred::{crossing_point, orient, Pt};
use std::cmp::Ordering;

/// The most points: a triangulation of n points has fewer than 6 n half-edges, ghosts included, and these are
/// numbered below 2^31 (`cavity::EDGE`).
pub const MAX_POINTS: usize = (1 << 31) / 6;
/// The most constraints (or ring edges): they are numbered in u32, whose last value is `NONE`.
pub const MAX_CONSTRAINTS: usize = u32::MAX as usize;
/// "No neighbour": the side is on the hull, or on the boundary of the polygon.
pub const NONE: u32 = u32::MAX;

/// The cancel callback that never cancels.
pub fn never() -> bool {
    false
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    TooManyPoints,
    TooManyConstraints,
    /// A coordinate of this point is NaN or infinite.
    NonFinite { index: usize },
    IndexOutOfRange { constraint: usize },
    /// Constraints `first` < `second` cross at (x, y), which is not a vertex. For polygons, a constraint is the
    /// ring edge that starts at the point with that number.
    Crossing { first: usize, second: usize, x: Rational, y: Rational },
    Cancelled,
    /// Polygon: no outer ring.
    NoRings,
    /// Polygon: the ring has fewer than three distinct vertices.
    RingTooShort { ring: usize },
    /// Polygon: point `point` lies on the ring edge that starts at point `edge` (or is equal to point `edge`).
    RingsTouch { edge: usize, point: usize },
    /// Polygon: this hole is not inside the outer ring.
    HoleOutside { ring: usize },
    /// Polygon: this hole is inside another hole.
    HoleInHole { ring: usize },
    /// An internal invariant failed. No input is known that gives this.
    Internal(&'static str),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::TooManyPoints => write!(f, "more than {MAX_POINTS} points"),
            Error::TooManyConstraints => write!(f, "more than {MAX_CONSTRAINTS} constraints"),
            Error::NonFinite { index } => write!(f, "point {index} has a coordinate that is not finite"),
            Error::IndexOutOfRange { constraint } => write!(f, "constraint {constraint} names a point that does not exist"),
            Error::Crossing { first, second, x, y } => {
                write!(f, "constraints {first} and {second} cross at ({x}, {y}), which is not a vertex")
            }
            Error::Cancelled => f.write_str("cancelled"),
            Error::NoRings => f.write_str("a polygon needs an outer ring"),
            Error::RingTooShort { ring } => write!(f, "ring {ring} has fewer than three distinct vertices"),
            Error::RingsTouch { edge, point } => write!(f, "point {point} touches the ring at edge {edge}"),
            Error::HoleOutside { ring } => write!(f, "hole {ring} is not inside the outer ring"),
            Error::HoleInHole { ring } => write!(f, "hole {ring} is inside another hole"),
            Error::Internal(s) => write!(f, "internal error: {s}"),
        }
    }
}

impl std::error::Error for Error {}

/// Internal early return.
pub(crate) enum Stop {
    Cancelled,
    Internal(&'static str),
}

impl From<Stop> for Error {
    fn from(s: Stop) -> Error {
        match s {
            Stop::Cancelled => Error::Cancelled,
            Stop::Internal(m) => Error::Internal(m),
        }
    }
}

/// Polls the callback on every 2048th tick.
pub(crate) struct Ticker<'a> {
    cancel: &'a dyn Fn() -> bool,
    left: u32,
}

impl<'a> Ticker<'a> {
    pub(crate) fn new(cancel: &'a dyn Fn() -> bool) -> Self {
        Ticker { cancel, left: 1 }
    }
    #[inline(always)]
    pub(crate) fn tick(&mut self) -> Result<(), Stop> {
        self.left -= 1;
        if self.left == 0 {
            return self.poll();
        }
        Ok(())
    }
    #[cold]
    fn poll(&mut self) -> Result<(), Stop> {
        self.left = 2048;
        if (self.cancel)() {
            Err(Stop::Cancelled)
        } else {
            Ok(())
        }
    }
}

/// Sorts in the order `cmp`. Stretches of `part` elements (a power of two) are sorted by the standard library, after as
/// many ticks as a merge sort of them has steps; then they are merged with a tick for each step. Between two polls there
/// is at most one stretch more than the ticks account for, so `part` must be small if `cmp` is slow.
pub(crate) fn sort_by<T: Copy>(
    v: &mut Vec<T>,
    part: usize,
    tick: &mut Ticker,
    cmp: impl Fn(&T, &T) -> Ordering,
) -> Result<(), Stop> {
    for p in v.chunks_mut(part) {
        for _ in 0..p.len() * (part.ilog2() as usize + 1) {
            tick.tick()?;
        }
        p.sort_unstable_by(&cmp);
    }
    let mut to: Vec<T> = Vec::with_capacity(if v.len() > part { v.len() } else { 0 });
    let mut width = part;
    while width < v.len() {
        to.clear();
        for pair in v.chunks(2 * width) {
            tick.tick()?;
            let (mut a, mut b) = pair.split_at(width.min(pair.len()));
            if let (Some(x), Some(y)) = (a.last(), b.first()) {
                if cmp(x, y) != Ordering::Greater {
                    to.extend_from_slice(pair);
                    continue;
                }
            }
            while let (Some(x), Some(y)) = (a.first(), b.first()) {
                tick.tick()?;
                if cmp(x, y) != Ordering::Greater {
                    to.push(*x);
                    a = &a[1..];
                } else {
                    to.push(*y);
                    b = &b[1..];
                }
            }
            to.extend_from_slice(a);
            to.extend_from_slice(b);
        }
        std::mem::swap(v, &mut to);
        width *= 2;
    }
    Ok(())
}

/// `part` for comparisons of a few machine words.
pub(crate) const FAST: usize = 1 << 15;
/// `part` for comparisons that may need long integers.
pub(crate) const SLOW: usize = 128;

/// xorshift64 (Marsaglia 2003, section 3, `xor64`); the state is never zero. Only the speed depends on these numbers.
pub(crate) fn random(s: &mut u64) -> u64 {
    *s ^= *s << 13;
    *s ^= *s >> 7;
    *s ^= *s << 17;
    *s >> 11
}

/// What became of the constraints.
#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct Constraints {
    /// Constraints with equal ends (after merging equal points). They were dropped.
    pub zero_length: Vec<usize>,
    /// (c, d): constraint c has the same ends as the earlier constraint d.
    pub duplicates: Vec<(usize, usize)>,
    /// Vertex lists of the runs, concatenated. Consecutive vertices of a run are the pieces.
    pub run_vertices: Vec<u32>,
    /// Run r is `run_vertices[run_starts[r]..run_starts[r + 1]]`.
    pub run_starts: Vec<usize>,
    /// For each constraint, the positions in `run_vertices` of its lexicographically smaller and larger end;
    /// `None` if it was dropped as zero-length.
    pub span: Vec<Option<(usize, usize)>>,
}

impl Constraints {
    pub fn runs(&self) -> impl Iterator<Item = &[u32]> + '_ {
        self.run_starts.windows(2).map(|w| &self.run_vertices[w[0]..w[1]])
    }
    /// All vertices on constraint c in lexicographic order, the ends included (empty if it was dropped).
    pub fn vertices(&self, c: usize) -> &[u32] {
        match self.span.get(c) {
            Some(&Some((a, b))) => &self.run_vertices[a..=b],
            _ => &[],
        }
    }
    /// The vertices strictly inside constraint c, at which it was split.
    pub fn split_vertices(&self, c: usize) -> &[u32] {
        let v = self.vertices(c);
        if v.len() < 2 {
            return &[];
        }
        &v[1..v.len() - 1]
    }
    /// Number of distinct pieces.
    pub fn piece_count(&self) -> usize {
        self.runs().map(|r| r.len() - 1).sum()
    }
}

/// Which definition the `inside` flags follow.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum InsideRule {
    /// Parity of the number of pieces crossed on the way from outside. Every vertex has an even number of pieces.
    EvenOdd,
    /// Not reachable from outside the hull without crossing a piece. Some vertex has an odd number of pieces.
    Reachable,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Triangulation {
    /// Counterclockwise, smallest index first, sorted.
    pub triangles: Vec<[u32; 3]>,
    /// `neighbours[t][k]`: the triangle over the side opposite to corner k, or `NONE`.
    pub neighbours: Vec<[u32; 3]>,
    /// `constrained[t][k]`: the side opposite to corner k lies on a constraint.
    pub constrained: Vec<[bool; 3]>,
    pub inside: Vec<bool>,
    pub inside_rule: InsideRule,
    /// For each point, the smallest index of a point with the same coordinates.
    pub vertex_of: Vec<u32>,
    pub constraints: Constraints,
    pub stats: Stats,
}

/// All points on one line (0, 1 or 2 distinct points included): there is no triangle.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Collinear {
    /// The distinct points in lexicographic order.
    pub chain: Vec<u32>,
    pub vertex_of: Vec<u32>,
    pub constraints: Constraints,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Outcome {
    Triangulation(Triangulation),
    Collinear(Collinear),
}

/// Counters for tests and benchmarks.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub struct Stats {
    /// Cavities retriangulated by the expected linear-time method.
    pub large_cavities: u64,
    /// Those redone by gift-wrapping because the result failed its check.
    pub redone: u64,
}

/// Triangulates f64 points with constraints given as index pairs.
pub fn triangulate(points: &[[f64; 2]], constraints: &[[usize; 2]], cancel: &dyn Fn() -> bool) -> Result<Outcome, Error> {
    general(points, constraints, cancel)
}

/// The same for integer points; exact over the whole range of i64.
pub fn triangulate_i64(points: &[[i64; 2]], constraints: &[[usize; 2]], cancel: &dyn Fn() -> bool) -> Result<Outcome, Error> {
    general(points, constraints, cancel)
}

/// Distinct points in lexicographic order.
pub(crate) struct Sorted<C> {
    pub pts: Vec<Pt<C>>,
    /// Smallest input index of each.
    pub index: Vec<u32>,
    /// Rank of each input point.
    pub rank: Vec<u32>,
}

/// Whether so many points and constraints can be numbered.
pub(crate) fn countable(points: usize, constraints: usize) -> Result<(), Error> {
    if constraints > MAX_CONSTRAINTS {
        return Err(Error::TooManyConstraints);
    }
    if points > MAX_POINTS {
        return Err(Error::TooManyPoints);
    }
    Ok(())
}

pub(crate) fn sort_points<C: Coord>(points: &[Pt<C>], tick: &mut Ticker) -> Result<Sorted<C>, Error> {
    if let Some(index) = points.iter().position(|p| !(p[0].finite() && p[1].finite())) {
        return Err(Error::NonFinite { index });
    }
    let mut all: Vec<(Pt<C>, u32)> = points.iter().zip(0u32..).map(|(&p, i)| (p, i)).collect();
    // finite numbers are always comparable
    sort_by(&mut all, FAST, tick, |a, b| a.partial_cmp(b).unwrap_or(Ordering::Equal))?;
    let mut s = Sorted { pts: Vec::with_capacity(all.len()), index: Vec::with_capacity(all.len()), rank: vec![0; all.len()] };
    for &(p, i) in &all {
        tick.tick()?;
        if s.pts.last() != Some(&p) {
            s.pts.push(p);
            s.index.push(i);
        }
        s.rank[i as usize] = s.pts.len() as u32 - 1;
    }
    C::rescale(&mut s.pts);
    Ok(s)
}

impl<C: Coord> Sorted<C> {
    fn collinear(&self, tick: &mut Ticker) -> Result<bool, Stop> {
        if let (Some(&a), Some(&b)) = (self.pts.first(), self.pts.last()) {
            for &p in &self.pts {
                tick.tick()?;
                if orient(a, b, p) != 0 {
                    return Ok(false);
                }
            }
        }
        Ok(true)
    }
    fn vertex_of(&self, tick: &mut Ticker) -> Result<Vec<u32>, Stop> {
        let mut v = Vec::with_capacity(self.rank.len());
        for &r in &self.rank {
            tick.tick()?;
            v.push(self.index[r as usize]);
        }
        Ok(v)
    }
}

/// Constraints as rank pairs; the ones to be inserted, and what was dropped.
struct Segments {
    /// (smaller rank, larger rank) of every constraint that is not zero-length.
    segs: Vec<(u32, u32)>,
    /// Their constraint indices, ascending.
    of: Vec<u32>,
    report: Constraints,
}

fn read_constraints(rank: &[u32], constraints: &[[usize; 2]], tick: &mut Ticker) -> Result<Segments, Error> {
    let mut s = Segments { segs: Vec::new(), of: Vec::new(), report: Constraints::default() };
    s.report.span = vec![None; constraints.len()];
    for (i, c) in constraints.iter().enumerate() {
        tick.tick()?;
        let (Some(&a), Some(&b)) = (rank.get(c[0]), rank.get(c[1])) else {
            return Err(Error::IndexOutOfRange { constraint: i });
        };
        if a == b {
            s.report.zero_length.push(i);
        } else {
            s.segs.push((a.min(b), a.max(b)));
            s.of.push(i as u32);
        }
    }
    let mut order: Vec<u32> = (0..s.segs.len() as u32).collect();
    sort_by(&mut order, FAST, tick, |&j, &k| (s.segs[j as usize], j).cmp(&(s.segs[k as usize], k)))?;
    let mut first = 0;
    for (k, &j) in order.iter().enumerate() {
        tick.tick()?;
        if k == 0 || s.segs[j as usize] != s.segs[first as usize] {
            first = j;
        } else {
            s.report.duplicates.push((s.of[j as usize] as usize, s.of[first as usize] as usize));
        }
    }
    sort_by(&mut s.report.duplicates, FAST, tick, |a, b| a.cmp(b))?;
    Ok(s)
}

/// Fills in the runs and spans from the vertex list (ranks) of each run.
fn write_runs(
    s: &mut Segments,
    joined: &lines::Joined,
    lists: &[Vec<u32>],
    index: &[u32],
    tick: &mut Ticker,
) -> Result<(), Stop> {
    let r = &mut s.report;
    r.run_starts = vec![0];
    for l in lists {
        for &v in l {
            tick.tick()?;
            r.run_vertices.push(index[v as usize]);
        }
        r.run_starts.push(r.run_vertices.len());
    }
    for (k, &(a, b)) in s.segs.iter().enumerate() {
        tick.tick()?;
        let run = joined.run_of[k] as usize;
        let at = |v: u32| lists[run].partition_point(|&x| x < v) + r.run_starts[run];
        r.span[s.of[k] as usize] = Some((at(a), at(b)));
    }
    Ok(())
}

/// The smallest constraint that crosses an earlier one, the smallest it crosses, and where.
fn find_crossing<C: Coord>(
    points: &[Pt<C>],
    sorted: &Sorted<C>,
    plain: &Mesh<C>,
    s: &Segments,
    tick: &mut Ticker,
) -> Result<Error, Error> {
    let pts = &sorted.pts[..];
    let stop = |h: Halt| match h {
        Halt::Stop(s) => Error::from(s),
        Halt::Crossing => Error::Internal("a single constraint crosses itself"),
    };
    let mut counts = cavity::Counts::default();
    // the first `lo` segments do not cross each other, the first `hi` do
    let (mut lo, mut hi) = (1, s.segs.len());
    while hi - lo > 1 {
        let mid = lo + (hi - lo) / 2;
        let runs = lines::join(pts, &s.segs[..mid], tick)?.runs;
        match plain.clone().insert_runs(&runs, &mut counts, tick) {
            Ok(_) => lo = mid,
            Err(Halt::Crossing) => hi = mid,
            Err(h) => return Err(stop(h)),
        }
    }
    let i = hi - 1;
    let (a, b) = s.segs[i];
    let chain = plain.clone().insert_runs(&[(a, b)], &mut counts, tick).map_err(stop)?.pop().unwrap_or_default();
    let p = |v: u32| pts[v as usize];
    for (j, &(c, d)) in s.segs[..i].iter().enumerate() {
        tick.tick()?;
        let side = |v: u32| orient(p(c), p(d), p(v));
        let from = side(a);
        if from * side(b) >= 0 || orient(p(a), p(b), p(c)) * orient(p(a), p(b), p(d)) >= 0 {
            continue;
        }
        // the first vertex of the chain not strictly on the side of a; one tick for each determinant of the search
        for _ in 0..=chain.len().max(1).ilog2() {
            tick.tick()?;
        }
        let k = chain.partition_point(|&v| side(v) == from);
        if side(chain[k]) != 0 {
            let q = |v: u32| points[sorted.index[v as usize] as usize];
            let (x, y) = crossing_point(q(a), q(b), q(c), q(d));
            return Ok(Error::Crossing { first: s.of[j] as usize, second: s.of[i] as usize, x, y });
        }
    }
    Err(Error::Internal("a crossing was lost"))
}

/// The mesh with all constraints, before the tie rule.
struct Built<'a, C> {
    mesh: Mesh<'a, C>,
    report: Constraints,
    stats: Stats,
}

fn build<'a, C: Coord>(
    points: &[Pt<C>],
    sorted: &'a Sorted<C>,
    mut segs: Segments,
    tick: &mut Ticker,
) -> Result<Built<'a, C>, Error> {
    let plain = Mesh::new(&sorted.pts, dt::delaunay(&sorted.pts, tick)?, tick)?;
    let joined = lines::join(&sorted.pts, &segs.segs, tick)?;
    let mut counts = cavity::Counts::default();
    // the copy is needed only to describe a crossing
    let mut mesh = plain;
    let backup = if joined.runs.len() > 1 { Some(mesh.clone()) } else { None };
    let lists = match mesh.insert_runs(&joined.runs, &mut counts, tick) {
        Ok(l) => l,
        Err(Halt::Stop(s)) => return Err(s.into()),
        Err(Halt::Crossing) => {
            drop(mesh); // (the search below makes copies of its own)
            let plain = backup.ok_or(Error::Internal("a single run crosses itself"))?;
            return Err(find_crossing(points, sorted, &plain, &segs, tick)?);
        }
    };
    drop(backup);
    write_runs(&mut segs, &joined, &lists, &sorted.index, tick)?;
    let stats = Stats { large_cavities: counts.large, redone: counts.redone };
    Ok(Built { mesh, report: segs.report, stats })
}

/// The chain of a collinear input; every run is a stretch of it.
fn collinear<C: Coord>(sorted: &Sorted<C>, mut segs: Segments, tick: &mut Ticker) -> Result<Collinear, Stop> {
    let joined = lines::join(&sorted.pts, &segs.segs, tick)?;
    let lists: Vec<Vec<u32>> = joined.runs.iter().map(|&(a, b)| (a..=b).collect()).collect();
    write_runs(&mut segs, &joined, &lists, &sorted.index, tick)?;
    Ok(Collinear { chain: sorted.index.clone(), vertex_of: sorted.vertex_of(tick)?, constraints: segs.report })
}

fn general<C: Coord>(points: &[Pt<C>], constraints: &[[usize; 2]], cancel: &dyn Fn() -> bool) -> Result<Outcome, Error> {
    countable(points.len(), constraints.len())?;
    let tick = &mut Ticker::new(cancel);
    tick.tick()?;
    let sorted = sort_points(points, tick)?;
    let segs = read_constraints(&sorted.rank, constraints, tick)?;
    if sorted.collinear(tick)? {
        return Ok(Outcome::Collinear(collinear(&sorted, segs, tick)?));
    }
    let Built { mut mesh, report, stats } = build(points, &sorted, segs, tick)?;
    mesh.fan_cells(tick)?;
    let (region, from) = mesh.regions(tick)?;
    let mut odd = vec![false; points.len()];
    for run in report.runs() {
        tick.tick()?;
        // inner vertices of a run have two pieces on it
        for &v in [&run[0], &run[run.len() - 1]] {
            odd[v as usize] ^= true;
        }
    }
    let inside_rule = if odd.contains(&true) { InsideRule::Reachable } else { InsideRule::EvenOdd };
    let mut flag = vec![false; from.len()];
    for r in 1..from.len() {
        tick.tick()?;
        flag[r] = inside_rule == InsideRule::Reachable || !flag[from[r].0 as usize];
    }
    let keep: Vec<bool> = (0..region.len() as u32).map(|t| !mesh.is_ghost(t)).collect();
    let out = export(&mesh, &sorted.index, &keep, tick)?;
    let mut inside = Vec::with_capacity(out.source.len());
    for &t in &out.source {
        tick.tick()?;
        inside.push(flag[region[t as usize] as usize]);
    }
    Ok(Outcome::Triangulation(Triangulation {
        inside,
        triangles: out.triangles,
        neighbours: out.neighbours,
        constrained: out.constrained,
        inside_rule,
        vertex_of: sorted.vertex_of(tick)?,
        constraints: report,
        stats,
    }))
}

pub(crate) struct Export {
    pub triangles: Vec<[u32; 3]>,
    pub neighbours: Vec<[u32; 3]>,
    pub constrained: Vec<[bool; 3]>,
    /// The mesh triangle behind each output triangle.
    pub source: Vec<u32>,
}

/// The kept triangles with input indices, in canonical order.
pub(crate) fn export<C: Coord>(mesh: &Mesh<C>, index: &[u32], keep: &[bool], tick: &mut Ticker) -> Result<Export, Error> {
    // (triangle, half-edge out of its first corner)
    let mut list: Vec<([u32; 3], u32)> = Vec::with_capacity(keep.len());
    for t in (0..keep.len() as u32).filter(|&t| keep[t as usize]) {
        tick.tick()?;
        let v = [0, 1, 2].map(|k| index[mesh.org[(3 * t + k) as usize] as usize]);
        let k = if v[0] < v[1] && v[0] < v[2] { 0 } else if v[1] < v[2] { 1 } else { 2 };
        list.push(([v[k], v[(k + 1) % 3], v[(k + 2) % 3]], 3 * t + k as u32));
    }
    sort_by(&mut list, FAST, tick, |a, b| a.cmp(b))?;
    let mut place = vec![NONE; keep.len()];
    for (i, e) in list.iter().enumerate() {
        tick.tick()?;
        place[e.1 as usize / 3] = i as u32;
    }
    let mut out = Export {
        triangles: Vec::with_capacity(list.len()),
        neighbours: Vec::with_capacity(list.len()),
        constrained: Vec::with_capacity(list.len()),
        source: Vec::with_capacity(list.len()),
    };
    for &(v, h) in &list {
        tick.tick()?;
        // the side opposite to corner k starts at corner k + 1
        let side = [mesh::nxt(h), mesh::prv(h), h];
        out.triangles.push(v);
        out.neighbours.push(side.map(|e| place[mesh.adj[e as usize] as usize / 3]));
        out.constrained.push(side.map(|e| mesh.mark[e as usize]));
        out.source.push(h / 3);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    fn numbers() -> impl FnMut() -> u64 {
        let mut s = 88172645463325252u64;
        move || random(&mut s)
    }

    /// Between two polls there may be a bounded number of determinants only, however large the input is: they are
    /// the slow steps. Counted, not timed.
    fn work_between_polls(name: &str, call: &dyn Fn(&dyn Fn() -> bool)) {
        let (last, most) = (Cell::new(pred::CALLS.get()), Cell::new(0));
        let look = || {
            let now = pred::CALLS.get();
            most.set(most.get().max(now - last.replace(now)));
            false
        };
        call(&look);
        look();
        println!("{name}: {}", most.get());
        assert!(most.get() <= 8 * 2048, "{name}: {} determinants without a poll", most.get());
    }

    #[test]
    fn polls_keep_up_with_the_determinants() {
        const N: usize = 1 << 16;
        let mut r = numbers();
        let check = |name: &str, p: &[[f64; 2]], c: &[[usize; 2]]| {
            work_between_polls(name, &|look| drop(triangulate(p, c, look)));
        };
        let line: Vec<[f64; 2]> = (0..N).map(|_| (r() % (1 << 40)) as f64).map(|x| [x, x]).collect();
        check("points on a line", &line, &[]);
        let any: Vec<[usize; 2]> = (0..N).map(|_| [r() as usize % 99, r() as usize % 99]).collect();
        check("many constraints on a line", &line[..99], &any);
        let square: Vec<[f64; 2]> = (0..N).map(|_| [(r() % (1 << 40)) as f64, (r() % (1 << 40)) as f64]).collect();
        check("points in a square", &square, &[]);
        let star: Vec<[usize; 2]> = (1..N).map(|i| [0, i]).collect();
        check("a star", &square, &star);
        check("two constraints that cross", &square, &[[0, 1], [2, 3], [4, 5], [6, 7], [8, 9], [10, 11], [12, 13]]);
        check("a grid", &(0..N).map(|i| [(i % 256) as f64, (i / 256) as f64]).collect::<Vec<_>>(), &[[0, N - 1]]);
        // A fan about its rightmost point, merged with a small cluster: one step deletes a quarter of the fan.
        let fan: Vec<[f64; 2]> = (0..N)
            .map(|i| {
                let a = std::f64::consts::PI * (0.5 + (i as f64 + 0.5) / (N / 2) as f64);
                match i {
                    0 => [0.0, 0.0],
                    i if i < N / 2 => [a.cos(), a.sin()],
                    _ => [0.01 + (r() % (1 << 40)) as f64 * 1e-15, 0.5 + (r() % (1 << 40)) as f64 * 1e-15],
                }
            })
            .collect();
        check("a fan beside a cluster", &fan, &[]);
        // Short constraints across a long chain, and then the one along the chain that crosses the last of them: the
        // search along the chain runs for each of the others.
        let m = 1usize << 14;
        let mut p: Vec<[f64; 2]> = (0..m).map(|i| [i as f64, 0.0]).collect();
        let mut c = Vec::new();
        for x in (1..m - 1).map(|i| i as f64).chain([1.5]) {
            c.push([p.len(), p.len() + 1]);
            p.extend([[x, -1.0], [x, 1.0]]);
        }
        c.push([0, m - 1]);
        check("a chain crossed at every vertex", &p, &c);
        work_between_polls("a ring on a line", &|look| drop(triangulate_polygon(&[&line], look)));
    }

    /// (arrays of these sizes would take gigabytes)
    #[test]
    fn sizes_that_cannot_be_numbered_are_refused() {
        assert_eq!(countable(MAX_POINTS, MAX_CONSTRAINTS), Ok(()));
        assert_eq!(countable(MAX_POINTS + 1, 0), Err(Error::TooManyPoints));
        assert_eq!(countable(0, MAX_CONSTRAINTS + 1), Err(Error::TooManyConstraints));
        assert!(6 * MAX_POINTS as u64 <= cavity::EDGE as u64 && 6 * (MAX_POINTS as u64 + 1) > cavity::EDGE as u64);
    }

    #[test]
    fn sort_agrees_with_the_standard_library() {
        let mut r = numbers();
        for n in (0..70).chain([1000, 4097]) {
            for part in [1, 2, 16, 1024] {
                for range in [3, 1 << 40] {
                    let mut v: Vec<u64> = (0..n).map(|_| r() % range).collect();
                    let mut w = v.clone();
                    w.sort_unstable();
                    let tick = &mut Ticker::new(&never);
                    assert!(sort_by(&mut v, part, tick, |a, b| a.cmp(b)).is_ok());
                    assert_eq!(v, w);
                    assert!(sort_by(&mut v, part, tick, |a, b| b.cmp(a)).is_ok());
                    w.reverse();
                    assert_eq!(v, w);
                }
            }
        }
    }
}
