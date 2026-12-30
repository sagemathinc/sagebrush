//! The graph type, its accessors and its builders.

use crate::ctx::{copied, filled, room, Ctx, Error, Work};
use std::fmt;
use std::ops::Range;

/// The most vertices: 2^31 - 1, so ids fit in an i32 and `NONE` is no id.
pub const MAX_VERTICES: u32 = i32::MAX as u32;
/// The most edges: 2^31 - 1, so the 2m entries of the rows are counted by a u32.
pub const MAX_EDGES: u32 = i32::MAX as u32;
/// Never a vertex or an edge id: free for callers as "none".
pub const NONE: u32 = u32::MAX;

/// Compressed rows: entry i of `start[v]..start[v + 1]` is a neighbour of v
/// and the edge that leads there; sorted by (neighbour, edge).
#[derive(PartialEq)]
struct Rows {
    start: Vec<u32>,
    node: Vec<u32>,
    edge: Vec<u32>,
}

impl Rows {
    fn range(&self, v: u32) -> Range<usize> {
        // No v + 1: it would overflow a 32-bit usize for v = NONE.
        match self.start.get(v as usize..) {
            Some(&[a, b, ..]) => a as usize..b as usize,
            _ => 0..0,
        }
    }
    fn nodes(&self, v: u32) -> &[u32] {
        &self.node[self.range(v)]
    }
    fn edges(&self, v: u32) -> &[u32] {
        &self.edge[self.range(v)]
    }
}

/// A finite graph on the vertices `0..n`, directed or undirected, with loops
/// and parallel edges, optional f64 edge weights and optional u32 vertex
/// colours. Immutable; not `Clone` (a copy is a large allocation: share it).
///
/// `==` compares labelled graphs: direction, n, the edges by id, weights and
/// colours. An unweighted graph is not equal to one with all weights 1.
#[derive(PartialEq)]
pub struct Graph {
    n: u32,
    directed: bool,
    loops: u32,
    pairs: u32,
    parallel: u32,
    ends: Vec<(u32, u32)>,
    weights: Option<Vec<f64>>,
    colors: Option<Vec<u32>>,
    out: Rows,
    /// Rows of the arcs into a vertex; directed graphs only.
    into: Option<Rows>,
}

/// Weights are never NaN, so `==` is reflexive.
impl Eq for Graph {}

impl fmt::Debug for Graph {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let kind = if self.directed { "directed" } else { "undirected" };
        write!(f, "Graph({kind}, n = {}, m = {})", self.n, self.edge_count())
    }
}

impl Graph {
    /// The graph with edge `i` joining `edges[i]` (from the first entry to
    /// the second if `directed`).
    pub fn from_edges(n: u32, directed: bool, edges: &[(u32, u32)], weights: Option<&[f64]>, colors: Option<&[u32]>, ctx: &Ctx) -> Result<Graph, Error> {
        check_size(n.into(), edges.len() as u128)?;
        let check_len = |what, expected: u64, got: usize| if got as u64 == expected { Ok(()) } else { Err(Error::Length { what, expected, got: got as u64 }) };
        if let Some(w) = weights {
            check_len("weights", edges.len() as u64, w.len())?;
        }
        if let Some(c) = colors {
            check_len("colors", n.into(), c.len())?;
        }
        let mut work = ctx.work()?;
        ctx.admit(build_bytes(directed, n, edges.len() as u32, weights.is_some(), colors.is_some()))?;
        let mut ends = room(edges.len())?;
        for (i, &(u, v)) in edges.iter().enumerate() {
            work.tick()?;
            if u >= n || v >= n {
                return Err(Error::Vertex { index: i as u64, vertex: if u >= n { u } else { v }, n });
            }
            ends.push(oriented(directed, u, v));
        }
        let weights = match weights {
            None => None,
            Some(w) => {
                let mut kept = room(w.len())?;
                for (e, &x) in w.iter().enumerate() {
                    work.tick()?;
                    if x.is_nan() {
                        return Err(Error::NanWeight { edge: e as u32 });
                    }
                    kept.push(x + 0.0); // -0.0 becomes 0.0
                }
                Some(kept)
            }
        };
        let colors = colors.map(|c| copied(c, &mut work)).transpose()?;
        assemble(n, directed, ends, weights, colors, &mut work)
    }

    /// The unweighted graph whose vertex v has the neighbours `lists[v]`.
    /// Directed: one arc v -> x per entry x. Undirected: an edge is listed at
    /// both ends and a loop once. Edges are numbered by v, then by position
    /// in the list, an undirected edge at its smaller end.
    pub fn from_adjacency(directed: bool, lists: &[Vec<u32>], ctx: &Ctx) -> Result<Graph, Error> {
        check_size(lists.len() as u128, 0)?;
        let n = lists.len() as u32;
        let mut work = ctx.work()?;
        let (mut entries, mut m, mut index) = (0u128, 0u128, 0u64);
        for (v, list) in (0..n).zip(lists) {
            work.tick()?;
            entries += list.len() as u128;
            for &x in list {
                work.tick()?;
                if x >= n {
                    return Err(Error::Vertex { index, vertex: x, n });
                }
                index += 1;
                m += u128::from(directed || x >= v);
            }
        }
        check_size(n.into(), m)?;
        if !directed {
            // Symmetric lists have at most 2m entries; longer ones are not
            // symmetric, but finding out where would need rows past the cap.
            if entries > 2 * u128::from(MAX_EDGES) {
                return Err(Error::TooManyEdges { m: entries - m });
            }
            ctx.admit(build_bytes(false, n, m as u32, false, false).max(28 * entries as u64 + 16 * u64::from(n) + 12))?;
            check_symmetric(n, lists, entries as usize, &mut work)?;
        } else {
            ctx.admit(build_bytes(true, n, m as u32, false, false))?;
        }
        let mut ends = room(m as usize)?;
        for (v, list) in (0..n).zip(lists) {
            work.tick()?;
            for &x in list {
                work.tick()?;
                if directed || x >= v {
                    ends.push((v, x));
                }
            }
        }
        assemble(n, directed, ends, None, None, &mut work)
    }

    /// The number of vertices.
    pub fn vertex_count(&self) -> u32 {
        self.n
    }
    /// The number of edges, loops and parallel edges included.
    pub fn edge_count(&self) -> u32 {
        self.ends.len() as u32
    }
    pub fn is_directed(&self) -> bool {
        self.directed
    }
    /// The number of edges that are loops.
    pub fn loop_count(&self) -> u32 {
        self.loops
    }
    /// The number of pairs of different vertices joined by an edge; ordered
    /// pairs if directed.
    pub fn adjacent_pair_count(&self) -> u32 {
        self.pairs
    }
    /// The number of edges parallel to an edge with a smaller id. Opposite
    /// arcs are not parallel.
    pub fn parallel_count(&self) -> u32 {
        self.parallel
    }
    /// No loops and no parallel edges.
    pub fn is_simple(&self) -> bool {
        self.loops == 0 && self.parallel == 0
    }

    /// The ends of every edge, by id: (tail, head), or (smaller, larger) if
    /// undirected.
    pub fn edges(&self) -> &[(u32, u32)] {
        &self.ends
    }
    pub fn edge(&self, e: u32) -> Option<(u32, u32)> {
        self.ends.get(e as usize).copied()
    }
    /// The stored weights, by edge id. Never NaN or -0.0; may be infinite.
    pub fn weights(&self) -> Option<&[f64]> {
        self.weights.as_deref()
    }
    /// The weight of edge e: 1 if the graph is unweighted; None if there is
    /// no such edge.
    pub fn weight(&self, e: u32) -> Option<f64> {
        self.edge(e)?;
        self.weights.as_ref().map_or(Some(1.0), |w| w.get(e as usize).copied())
    }
    /// The stored colours, by vertex.
    pub fn colors(&self) -> Option<&[u32]> {
        self.colors.as_deref()
    }
    /// The colour of v: 0 if the graph is uncoloured; None if there is no
    /// such vertex.
    pub fn color(&self, v: u32) -> Option<u32> {
        if v >= self.n {
            return None;
        }
        self.colors.as_ref().map_or(Some(0), |c| c.get(v as usize).copied())
    }

    /// The heads of the arcs out of v; all neighbours if undirected.
    /// Ascending; a neighbour appears once per parallel edge, and v itself
    /// once per loop. Empty if there is no vertex v.
    pub fn neighbors(&self, v: u32) -> &[u32] {
        self.out.nodes(v)
    }
    /// The edges behind `neighbors(v)`, entry by entry; ascending ids within
    /// one neighbour.
    pub fn neighbor_edges(&self, v: u32) -> &[u32] {
        self.out.edges(v)
    }
    /// The tails of the arcs into v, in the order of `neighbors`; equal to
    /// `neighbors(v)` if undirected.
    pub fn in_neighbors(&self, v: u32) -> &[u32] {
        self.into.as_ref().unwrap_or(&self.out).nodes(v)
    }
    /// The edges behind `in_neighbors(v)`.
    pub fn in_neighbor_edges(&self, v: u32) -> &[u32] {
        self.into.as_ref().unwrap_or(&self.out).edges(v)
    }
    /// The ids, ascending, of the edges from u to v (between them if
    /// undirected).
    pub fn edges_between(&self, u: u32, v: u32) -> &[u32] {
        let row = self.neighbors(u);
        let a = row.partition_point(|&x| x < v);
        let b = row.partition_point(|&x| x <= v);
        &self.neighbor_edges(u)[a..b]
    }
    pub fn has_edge(&self, u: u32, v: u32) -> bool {
        self.neighbors(u).binary_search(&v).is_ok()
    }

    /// The number of edge ends at v: a loop counts twice. 0 if there is no
    /// vertex v.
    pub fn degree(&self, v: u32) -> u32 {
        let other = if self.directed { self.in_neighbors(v).len() } else { self.edges_between(v, v).len() };
        (self.neighbors(v).len() + other) as u32
    }
    /// The arcs out of v, a loop once; `degree(v)` if undirected.
    pub fn out_degree(&self, v: u32) -> u32 {
        if self.directed { self.neighbors(v).len() as u32 } else { self.degree(v) }
    }
    /// The arcs into v, a loop once; `degree(v)` if undirected.
    pub fn in_degree(&self, v: u32) -> u32 {
        if self.directed { self.in_neighbors(v).len() as u32 } else { self.degree(v) }
    }
}

/// An upper bound, in bytes, for the peak memory of building a graph of this
/// size, the graph included. Exact for the arrays except that every
/// undirected edge is counted as if it were no loop.
pub fn build_bytes(directed: bool, n: u32, m: u32, weighted: bool, colored: bool) -> u64 {
    let (n, m) = (u64::from(n), u64::from(m));
    let plain = if directed { 28 * m + 16 * n + 12 } else { 32 * m + 12 * n + 8 };
    plain + if weighted { 8 * m } else { 0 } + if colored { 4 * n } else { 0 }
}

pub(crate) fn check_size(n: u128, m: u128) -> Result<(), Error> {
    if n > MAX_VERTICES.into() {
        return Err(Error::TooManyVertices { n });
    }
    if m > MAX_EDGES.into() {
        return Err(Error::TooManyEdges { m });
    }
    Ok(())
}

pub(crate) fn oriented(directed: bool, u: u32, v: u32) -> (u32, u32) {
    if directed || u <= v { (u, v) } else { (v, u) }
}

/// Which ends of an edge put it into a vertex's list.
#[derive(Clone, Copy)]
pub(crate) enum Side {
    Tail,
    Head,
    /// Both ends; a loop is listed once.
    Both,
}

impl Side {
    fn opposite(self) -> Side {
        match self {
            Side::Tail => Side::Head,
            Side::Head => Side::Tail,
            Side::Both => Side::Both,
        }
    }
    /// The one or two vertices in whose lists the edge (u, v) belongs.
    fn at(self, (u, v): (u32, u32)) -> (u32, Option<u32>) {
        match self {
            Side::Tail => (u, None),
            Side::Head => (v, None),
            Side::Both => (u, if u == v { None } else { Some(v) }),
        }
    }
}

/// Counting pass: where each vertex's list starts. Every end is below n, and
/// there are at most 2 * MAX_EDGES < 2^32 entries.
fn starts(n: u32, ends: &[(u32, u32)], side: Side, work: &mut Work) -> Result<Vec<u32>, Error> {
    let mut start = filled(n as usize + 1, 0u32, work)?;
    for &e in ends {
        work.tick()?;
        let (a, b) = side.at(e);
        start[a as usize + 1] += 1;
        if let Some(b) = b {
            start[b as usize + 1] += 1;
        }
    }
    let mut sum = 0;
    for s in &mut start {
        work.tick()?;
        sum += *s;
        *s = sum;
    }
    Ok(start)
}

/// The edges at each vertex, ascending by id: (start, edge).
pub(crate) fn incidence(n: u32, ends: &[(u32, u32)], side: Side, work: &mut Work) -> Result<(Vec<u32>, Vec<u32>), Error> {
    let start = starts(n, ends, side, work)?;
    let mut next = copied(&start[..n as usize], work)?;
    let mut edge = filled(start[n as usize] as usize, 0u32, work)?;
    for (i, &e) in ends.iter().enumerate() {
        work.tick()?;
        let (a, b) = side.at(e);
        for v in std::iter::once(a).chain(b) {
            let slot = &mut next[v as usize];
            edge[*slot as usize] = i as u32;
            *slot += 1;
        }
    }
    Ok((start, edge))
}

/// The rows by `side`: two stable passes of a counting sort, first by the
/// far end, then by the near end.
fn rows(n: u32, ends: &[(u32, u32)], side: Side, work: &mut Work) -> Result<Rows, Error> {
    let (far_start, far_edge) = incidence(n, ends, side.opposite(), work)?;
    let start = starts(n, ends, side, work)?;
    let mut next = copied(&start[..n as usize], work)?;
    let mut node = filled(far_edge.len(), 0u32, work)?;
    let mut edge = filled(far_edge.len(), 0u32, work)?;
    for far in 0..n {
        work.tick()?;
        for &e in &far_edge[far_start[far as usize] as usize..far_start[far as usize + 1] as usize] {
            work.tick()?;
            let (u, v) = ends[e as usize];
            let near = match side {
                Side::Tail => u,
                Side::Head => v,
                Side::Both => if u == far { v } else { u },
            };
            let slot = &mut next[near as usize];
            node[*slot as usize] = far;
            edge[*slot as usize] = e;
            *slot += 1;
        }
    }
    Ok(Rows { start, node, edge })
}

/// Builds the rows and the counts. The caller has checked everything: sizes,
/// ends below n and (smaller, larger) if undirected, weights and lengths,
/// and has admitted `build_bytes`.
pub(crate) fn assemble(n: u32, directed: bool, ends: Vec<(u32, u32)>, weights: Option<Vec<f64>>, colors: Option<Vec<u32>>, work: &mut Work) -> Result<Graph, Error> {
    let out = rows(n, &ends, if directed { Side::Tail } else { Side::Both }, work)?;
    let into = if directed { Some(rows(n, &ends, Side::Head, work)?) } else { None };
    let (mut loops, mut pairs, mut parallel) = (0, 0, 0);
    for v in 0..n {
        work.tick()?;
        let mut last = NONE;
        for &x in out.nodes(v) {
            work.tick()?;
            if directed || x >= v {
                loops += u32::from(x == v);
                parallel += u32::from(x == last);
                pairs += u32::from(x != last && x != v);
            }
            last = x;
        }
    }
    Ok(Graph { n, directed, loops, pairs, parallel, ends, weights, colors, out, into })
}

/// Refuses lists that are not those of an undirected graph: the arcs v -> x
/// must be as many as the arcs x -> v. Peak: 28 * entries + 16 n + 12 bytes.
fn check_symmetric(n: u32, lists: &[Vec<u32>], entries: usize, work: &mut Work) -> Result<(), Error> {
    let mut arcs = room(entries)?;
    for (v, list) in (0..n).zip(lists) {
        work.tick()?;
        for &x in list {
            work.tick()?;
            arcs.push((v, x));
        }
    }
    let out = rows(n, &arcs, Side::Tail, work)?;
    let into = rows(n, &arcs, Side::Head, work)?;
    for v in 0..n {
        work.tick()?;
        let (a, b) = (out.nodes(v), into.nodes(v));
        for i in 0..a.len().max(b.len()) {
            work.tick()?;
            let (x, y) = (a.get(i).copied().unwrap_or(NONE), b.get(i).copied().unwrap_or(NONE));
            if x != y {
                return Err(Error::Asymmetric { u: v, v: x.min(y) });
            }
        }
    }
    Ok(())
}
