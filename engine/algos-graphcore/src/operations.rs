//! Operations on finite graphs (engine/algo-graphcore-graph-core), for lib/sagebrush/graphcore.py.
//!
//! A graph is the number n of its vertices 0..n, whether it is directed (0 or 1), and the ends of its edges as one uint32
//! array u0, v0, u1, v1, ...  A result is given the same way, an edge a row.  Weights stay on the Python side: the edges of a
//! result come in an order that says whose they are.

use algohost::*;
use graph_core::{build_bytes, complement, induced_subgraph, join, line_graph, product, Ctx, Error, Graph, Product};

const VERTEX: i32 = own(0);
const REPEATED: i32 = own(1);
const VERTICES: i32 = own(2);
const EDGES: i32 = own(3);

fn code(e: Error) -> i32 {
    match e {
        Error::Vertex { .. } => VERTEX,
        Error::Duplicate { .. } => REPEATED,
        Error::TooManyVertices { .. } => VERTICES,
        Error::TooManyEdges { .. } => EDGES,
        Error::Cancelled => STOPPED,
        Error::Limit { .. } | Error::Alloc => MEMORY,
        // (weights, colours, neighbour lists, bytes: not used here; both operands have one direction)
        _ => HOST,
    }
}

/// What the call holds so far, in bytes, and how much more the heap has been given: what is given back lies in pieces, and the
/// next vector may fit into none of them.
struct Held {
    bytes: f64,
    pieces: f64,
}

impl Held {
    fn new(bytes: f64) -> Held {
        Held { bytes, pieces: 0.0 }
    }

    fn ask(&self, bytes: f64) -> Result<(), i32> {
        // (no room: `room` has told the host, which explains it)
        let need = Need { work: self.bytes + self.pieces + bytes, largest: bytes, results: 0.0 };
        if room(&need) { Ok(()) } else { Err(STOPPED) }
    }

    /// The heap had no place for a vector though the host has granted `bytes` more: a quarter of all on top of it, then twice
    /// that, and so on.  It ends when there is a place or the host has no more.
    fn more(&mut self, bytes: f64) -> Result<(), i32> {
        self.pieces = (2.0 * self.pieces).max((self.bytes + bytes) / 4.0).max(1048576.0);
        self.ask(bytes)
    }

    /// An operation of the crate, with the memory it says it needs, once the host has that much.
    fn run<T>(&mut self, f: impl Fn(&Ctx) -> Result<T, Error>) -> Result<T, i32> {
        let mut most = 0;
        loop {
            match f(&Ctx::new(most, &stop)) {
                Err(Error::Limit { needed, .. }) if needed > most => {
                    self.ask(needed as f64)?;
                    most = needed;
                }
                Err(Error::Alloc) => self.more(most as f64)?,
                done => {
                    self.bytes += most as f64;
                    return done.map_err(code);
                }
            }
        }
    }

    /// An empty vector with room for n, of the `bytes` asked for.
    fn vector<T>(&mut self, n: usize, bytes: f64) -> Result<Vec<T>, i32> {
        let mut v = Vec::new();
        while v.try_reserve_exact(n).is_err() {
            self.more(bytes)?;
        }
        Ok(v)
    }

    fn graph(&mut self, call: &mut Call, i: usize, n: f64, directed: bool) -> Result<Graph, i32> {
        let flat = call.u32s(i)?;
        if flat.len() % 2 != 0 {
            return Err(HOST);
        }
        if n > graph_core::MAX_VERTICES as f64 {
            return Err(VERTICES);
        }
        let mut edges = self.vector(flat.len() / 2, 0.0)?;
        edges.extend(flat.chunks_exact(2).map(|e| (e[0], e[1])));
        drop(flat);
        self.run(|ctx| Graph::from_edges(n as u32, directed, &edges, None, None, ctx))
    }

    /// Hands the edges over; `ids`: how many edge numbers follow, whose copy lives beside that of the edges.
    fn give(&mut self, call: &mut Call, g: &Graph, ids: usize) -> Result<(), i32> {
        let m = g.edges().len();
        let bytes = 16.0 * m as f64 + 4.0 * ids as f64;
        self.ask(bytes)?;
        let mut flat = self.vector(2 * m, bytes)?;
        for part in g.edges().chunks(1 << 16) {
            if stop() {
                return Err(STOPPED);
            }
            flat.extend(part.iter().flat_map(|&(u, v)| [u, v]));
        }
        call.give(Array::U32(flat), &[m, 2])
    }
}

/// The graph of n vertices with len / 2 edges, as given and as built.
fn built(n: f64, len: f64) -> f64 {
    let (n, m) = (n.min(u32::MAX as f64) as u32, (len / 2.0).min(u32::MAX as f64) as u32);
    8.0 * len + build_bytes(true, n, m, false, false).max(build_bytes(false, n, m, false, false)) as f64 + 65536.0
}

/// What the call needs before its result is counted: that is asked for when it is known.
fn given(n: f64, len: f64) -> Need {
    Need { work: built(n, len), largest: built(n, len), results: 0.0 }
}

/// The graph whose vertices are the edges of the given one, two joined if they share an end (directed: from a to b if the
/// head of a is the tail of b).  Array: the edges.  Numbers: n, directed.
pub const LINE: Kernel = Kernel {
    name: "line-graph",
    what: "the line graph",
    need: |numbers, len| given(numbers[0], len[0]),
    run: |call| {
        let [n, directed] = call.numbers()?;
        let mut held = Held::new(built(n, 0.0));
        let g = held.graph(call, 0, n, directed != 0.0)?;
        let l = held.run(|ctx| line_graph(&g, ctx))?;
        held.give(call, &l, 0)
    },
};

/// The graph that joins what the given one doesn't; loops and parallel edges are left aside.  Array: the edges.  Numbers:
/// n, directed.
pub const COMPLEMENT: Kernel = Kernel {
    name: "complement",
    what: "the complement of a graph",
    need: |numbers, len| given(numbers[0], len[0]),
    run: |call| {
        let [n, directed] = call.numbers()?;
        let mut held = Held::new(built(n, 0.0));
        let g = held.graph(call, 0, n, directed != 0.0)?;
        let c = held.run(|ctx| complement(&g, ctx))?;
        held.give(call, &c, 0)
    },
};

/// The graph on some of the vertices, renumbered in the order in which they are given, and which edges it keeps.  Arrays:
/// the edges, the vertices.  Numbers: n, directed.
pub const SUBGRAPH: Kernel = Kernel {
    name: "subgraph",
    what: "the graph on some of the vertices",
    need: |numbers, len| given(numbers[0], len[0] + len[1]),
    run: |call| {
        let [n, directed] = call.numbers()?;
        let mut held = Held::new(built(n, 0.0));
        let g = held.graph(call, 0, n, directed != 0.0)?;
        let vertices = call.u32s(1)?;
        let s = held.run(|ctx| induced_subgraph(&g, &vertices, ctx))?;
        let m = s.edges.len();
        held.give(call, &s.graph, m)?;
        call.give(Array::U32(s.edges), &[m])
    },
};

fn two(call: &mut Call, n: f64, k: f64, directed: bool) -> Result<(Held, Graph, Graph), i32> {
    let mut held = Held::new(built(n, 0.0) + built(k, 0.0));
    let g = held.graph(call, 0, n, directed)?;
    let h = held.graph(call, 1, k, directed)?;
    Ok((held, g, h))
}

fn both(numbers: &[f64], len: &[f64]) -> Need {
    given(numbers[0] + numbers[1], len[0] + len[1])
}

/// Two graphs side by side and every vertex of the first joined to every one of the second (directed: both ways): the
/// edges of the first, those of the second, the new ones.  Arrays: the edges of both.  Numbers: n of both, directed.
pub const JOIN: Kernel = Kernel {
    name: "join",
    what: "the join of two graphs",
    need: |numbers, len| both(numbers, len),
    run: |call| {
        let [n, k, directed] = call.numbers()?;
        let (mut held, g, h) = two(call, n, k, directed != 0.0)?;
        let j = held.run(|ctx| join(&g, &h, ctx))?;
        held.give(call, &j, 0)
    },
};

/// A product of two graphs: the vertex (x, y) is x n(h) + y.  Arrays: the edges of both.  Numbers: n of both, directed,
/// and 0 for the Cartesian, 1 the tensor, 2 the strong, 3 the lexicographic product.
pub const PRODUCT: Kernel = Kernel {
    name: "product",
    what: "the product of two graphs",
    need: |numbers, len| both(numbers, len),
    run: |call| {
        let [n, k, directed, kind] = call.numbers()?;
        let kind = match kind as u32 {
            0 => Product::Cartesian,
            1 => Product::Tensor,
            2 => Product::Strong,
            3 => Product::Lexicographic,
            _ => return Err(HOST),
        };
        let (mut held, g, h) = two(call, n, k, directed != 0.0)?;
        let p = held.run(|ctx| product(&g, &h, kind, ctx))?;
        held.give(call, &p, 0)
    },
};
