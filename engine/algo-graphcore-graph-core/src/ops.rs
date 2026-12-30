//! New graphs from old ones. Every result is numbered as SPEC.md says.

use crate::ctx::{copied, fill_up, filled, room, Ctx, Error};
use crate::graph::{assemble, build_bytes, check_size, incidence, oriented, Graph, Side, NONE};

/// An induced subgraph, with the edge of the original behind each of its
/// edges.
#[derive(Debug, PartialEq, Eq)]
pub struct Subgraph {
    pub graph: Graph,
    pub edges: Vec<u32>,
}

/// The four standard products.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Product {
    Cartesian,
    /// Also called direct, categorical or Kronecker product.
    Tensor,
    Strong,
    Lexicographic,
}

/// Renames vertex v to `new[v]`; `new` is a permutation of `0..n`. Edge ids
/// and weights stay; a colour moves with its vertex.
pub fn permute(g: &Graph, new: &[u32], ctx: &Ctx) -> Result<Graph, Error> {
    let n = g.vertex_count();
    if new.len() as u64 != u64::from(n) {
        return Err(Error::Length { what: "permutation", expected: n.into(), got: new.len() as u64 });
    }
    let mut work = ctx.work()?;
    let (weighted, colored) = (g.weights().is_some(), g.colors().is_some());
    ctx.admit(build_bytes(g.is_directed(), n, g.edge_count(), weighted, colored) + u64::from(n))?;
    let mut seen = filled(n as usize, false, &mut work)?;
    for (i, &x) in new.iter().enumerate() {
        work.tick()?;
        match seen.get_mut(x as usize) {
            None => return Err(Error::Vertex { index: i as u64, vertex: x, n }),
            Some(true) => return Err(Error::Duplicate { index: i as u64, vertex: x }),
            Some(s) => *s = true,
        }
    }
    drop(seen);
    let mut ends = room(g.edges().len())?;
    for &(u, v) in g.edges() {
        work.tick()?;
        ends.push(oriented(g.is_directed(), new[u as usize], new[v as usize]));
    }
    let weights = g.weights().map(|x| copied(x, &mut work)).transpose()?;
    let mut colors = None;
    if let Some(old) = g.colors() {
        let mut c = filled(n as usize, 0, &mut work)?;
        for (&x, &color) in new.iter().zip(old) {
            work.tick()?;
            c[x as usize] = color;
        }
        colors = Some(c);
    }
    assemble(n, g.is_directed(), ends, weights, colors, &mut work)
}

/// The subgraph on the given different vertices, with all edges, loops and
/// parallel edges among them. Its vertex i is `vertices[i]`; its edges keep
/// their order; weights and colours are kept.
pub fn induced_subgraph(g: &Graph, vertices: &[u32], ctx: &Ctx) -> Result<Subgraph, Error> {
    let n = g.vertex_count();
    let mut work = ctx.work()?;
    let map_bytes = 4 * u64::from(n);
    ctx.admit(map_bytes)?;
    let mut new = filled(n as usize, NONE, &mut work)?;
    for (i, &v) in vertices.iter().enumerate() {
        work.tick()?;
        match new.get_mut(v as usize) {
            None => return Err(Error::Vertex { index: i as u64, vertex: v, n }),
            Some(x) if *x != NONE => return Err(Error::Duplicate { index: i as u64, vertex: v }),
            Some(x) => *x = i as u32, // i < n: the entries so far differ
        }
    }
    let inside = |&(u, v): &(u32, u32)| new[u as usize] != NONE && new[v as usize] != NONE;
    let mut m = 0u32;
    for e in g.edges() {
        work.tick()?;
        m += u32::from(inside(e));
    }
    let k = vertices.len() as u32;
    let build = build_bytes(g.is_directed(), k, m, g.weights().is_some(), g.colors().is_some());
    ctx.admit(map_bytes + 4 * u64::from(m) + build)?;
    let mut edges = room(m as usize)?;
    let mut ends = room(m as usize)?;
    for (e, uv) in g.edges().iter().enumerate() {
        work.tick()?;
        if inside(uv) {
            edges.push(e as u32);
            ends.push(oriented(g.is_directed(), new[uv.0 as usize], new[uv.1 as usize]));
        }
    }
    drop(new);
    let mut weights = None;
    if let Some(old) = g.weights() {
        let mut w = room(m as usize)?;
        for &e in &edges {
            work.tick()?;
            w.push(old[e as usize]);
        }
        weights = Some(w);
    }
    let mut colors = None;
    if let Some(old) = g.colors() {
        let mut c = room(vertices.len())?;
        for &v in vertices {
            work.tick()?;
            c.push(old[v as usize]);
        }
        colors = Some(c);
    }
    let graph = assemble(k, g.is_directed(), ends, weights, colors, &mut work)?;
    Ok(Subgraph { graph, edges })
}

/// The simple graph joining the pairs of different vertices (ordered pairs
/// if directed) that no edge of g joins. Loops and multiplicities of g are
/// ignored. Colours are kept, weights are not. Edges in lexicographic order.
pub fn complement(g: &Graph, ctx: &Ctx) -> Result<Graph, Error> {
    let (n, directed) = (g.vertex_count(), g.is_directed());
    let all = u128::from(n) * u128::from(n.saturating_sub(1)) / if directed { 1 } else { 2 };
    let m = all - u128::from(g.adjacent_pair_count());
    check_size(n.into(), m)?;
    let mut work = ctx.work()?;
    ctx.admit(build_bytes(directed, n, m as u32, false, g.colors().is_some()))?;
    let mut ends = room(m as usize)?;
    for u in 0..n {
        work.tick()?;
        let mut row = g.neighbors(u).iter().copied().peekable();
        for v in if directed { 0 } else { u }..n {
            work.tick()?;
            let mut joined = u == v;
            while let Some(x) = row.next_if(|&x| x <= v) {
                work.tick()?;
                joined |= x == v;
            }
            if !joined {
                ends.push((u, v));
            }
        }
    }
    let colors = g.colors().map(|x| copied(x, &mut work)).transpose()?;
    assemble(n, directed, ends, None, colors, &mut work)
}

/// The line graph: its vertices are the edge ids of g. Undirected: different
/// edges are joined, once, if they share at least one end. Directed: an arc
/// a -> b if the head of a is the tail of b, so a loop of g gives a loop.
/// No weights or colours. Edges in lexicographic order.
pub fn line_graph(g: &Graph, ctx: &Ctx) -> Result<Graph, Error> {
    let (n, directed, k) = (g.vertex_count(), g.is_directed(), g.edge_count());
    let mut work = ctx.work()?;
    let (mut m, mut entries) = (0u128, 0u64);
    for v in 0..n {
        work.tick()?;
        let row = g.neighbors(v);
        let d = row.len() as u128;
        entries += row.len() as u64;
        if directed {
            m += d * g.in_neighbors(v).len() as u128;
            continue;
        }
        m += d * d.saturating_sub(1) / 2;
        // Two parallel edges meet at both ends and were counted at both.
        let mut run = 0u128;
        for (i, &x) in row.iter().enumerate() {
            work.tick()?;
            run = if i > 0 && row[i - 1] == x { run + 1 } else { 0 };
            if x > v {
                m -= run;
            }
        }
    }
    check_size(k.into(), m)?;
    let extra = 4 * (u64::from(n) + 1) + 4 * entries + 4 * u64::from(n);
    ctx.admit(extra + build_bytes(directed, k, m as u32, false, false))?;
    let (start, at) = incidence(n, g.edges(), if directed { Side::Tail } else { Side::Both }, &mut work)?;
    // The edges are used in ascending order: next[v] is where the ids above
    // the current one start in the list of v (undirected only).
    let mut next = copied(&start[..n as usize], &mut work)?;
    let mut ends = room(m as usize)?;
    for (a, &(u, v)) in (0..k).zip(g.edges()) {
        work.tick()?;
        if directed {
            for &b in &at[start[v as usize] as usize..start[v as usize + 1] as usize] {
                work.tick()?;
                ends.push((a, b));
            }
            continue;
        }
        next[u as usize] += 1;
        if u != v {
            next[v as usize] += 1;
        }
        let rest = |w: u32| &at[next[w as usize] as usize..start[w as usize + 1] as usize];
        let (mut p, mut q) = (rest(u), if u != v { rest(v) } else { &[] });
        while let Some(&b) = [p.first(), q.first()].into_iter().flatten().min() {
            work.tick()?;
            ends.push((a, b));
            p = if p.first() == Some(&b) { &p[1..] } else { p };
            q = if q.first() == Some(&b) { &q[1..] } else { q };
        }
    }
    drop((start, at, next));
    assemble(k, directed, ends, None, None, &mut work)
}

/// g and h side by side: vertex v and edge e of h become v + n(g) and
/// e + m(g). If one of them is weighted (coloured), the other counts as
/// having weights 1 (colours 0).
pub fn disjoint_union(g: &Graph, h: &Graph, ctx: &Ctx) -> Result<Graph, Error> {
    side_by_side(g, h, false, ctx)
}

/// The disjoint union and an edge from every vertex g of the first graph to
/// every vertex h of the second, in lexicographic order of (g, h); if
/// directed, followed by all arcs h -> g in the same order of (g, h). New
/// edges have weight 1 if there are weights.
pub fn join(g: &Graph, h: &Graph, ctx: &Ctx) -> Result<Graph, Error> {
    side_by_side(g, h, true, ctx)
}

fn side_by_side(g: &Graph, h: &Graph, joined: bool, ctx: &Ctx) -> Result<Graph, Error> {
    let directed = same_direction(g, h)?;
    let (ng, nh) = (g.vertex_count(), h.vertex_count());
    let n = u128::from(ng) + u128::from(nh);
    let between = if joined { u128::from(ng) * u128::from(nh) } else { 0 };
    let m = u128::from(g.edge_count()) + u128::from(h.edge_count()) + if directed { 2 * between } else { between };
    check_size(n, m)?;
    let n = n as u32;
    let weighted = g.weights().is_some() || h.weights().is_some();
    let colored = g.colors().is_some() || h.colors().is_some();
    let mut work = ctx.work()?;
    ctx.admit(build_bytes(directed, n, m as u32, weighted, colored))?;
    let mut ends = room(m as usize)?;
    for &e in g.edges() {
        work.tick()?;
        ends.push(e);
    }
    for &(u, v) in h.edges() {
        work.tick()?;
        ends.push((u + ng, v + ng));
    }
    if joined {
        for back in [false, true] {
            for u in (0..ng).take_while(|_| directed || !back) {
                work.tick()?;
                for v in ng..n {
                    work.tick()?;
                    ends.push(if back { (v, u) } else { (u, v) });
                }
            }
        }
    }
    let mut weights = None;
    if weighted {
        let mut w = room(m as usize)?;
        for x in [g, h] {
            for e in 0..x.edge_count() {
                work.tick()?;
                w.push(x.weight(e).unwrap_or(1.0));
            }
        }
        fill_up(&mut w, m as usize, 1.0, &mut work)?;
        weights = Some(w);
    }
    let mut colors = None;
    if colored {
        let mut c = room(n as usize)?;
        for x in [g, h] {
            for v in 0..x.vertex_count() {
                work.tick()?;
                c.push(x.color(v).unwrap_or(0));
            }
        }
        colors = Some(c);
    }
    assemble(n, directed, ends, weights, colors, &mut work)
}

fn same_direction(g: &Graph, h: &Graph) -> Result<bool, Error> {
    if g.is_directed() != h.is_directed() {
        return Err(Error::MixedDirection);
    }
    Ok(g.is_directed())
}

/// A product of g and h. Vertex (x, y) is x * n(h) + y. With A and B the
/// matrices of edge multiplicities (a loop counts once), I the identity and
/// J the all-ones matrix, the multiplicities of the product are
/// Cartesian A*I + I*B, tensor A*B, strong A*I + I*B + A*B, lexicographic
/// A*J + I*B (* is the Kronecker product). No weights or colours. The edges
/// come term by term in the order written here; see SPEC.md.
pub fn product(g: &Graph, h: &Graph, kind: Product, ctx: &Ctx) -> Result<Graph, Error> {
    let directed = same_direction(g, h)?;
    let nh = h.vertex_count();
    let (big_ng, big_nh) = (u128::from(g.vertex_count()), u128::from(nh));
    let (mg, mh) = (u128::from(g.edge_count()), u128::from(h.edge_count()));
    // The edges that also have a mirror image: undirected and no loop.
    let two_way = |x: &Graph| if directed { 0 } else { u128::from(x.edge_count() - x.loop_count()) };
    let (a_i, i_b) = (mg * big_nh, big_ng * mh);
    let a_b = mg * mh + two_way(g) * two_way(h);
    let a_j = if directed {
        mg * big_nh * big_nh
    } else {
        two_way(g) * big_nh * big_nh + u128::from(g.loop_count()) * (big_nh * (big_nh + 1) / 2)
    };
    let m = match kind {
        Product::Cartesian => a_i + i_b,
        Product::Tensor => a_b,
        Product::Strong => a_i + i_b + a_b,
        Product::Lexicographic => a_j + i_b,
    };
    check_size(big_ng * big_nh, m)?;
    let n = (big_ng * big_nh) as u32;
    let mut work = ctx.work()?;
    ctx.admit(build_bytes(directed, n, m as u32, false, false))?;
    let mut ends = room(m as usize)?;
    let mut add = |x: (u32, u32), y: (u32, u32)| ends.push(oriented(directed, x.0 * nh + x.1, y.0 * nh + y.1));

    if matches!(kind, Product::Cartesian | Product::Strong) {
        for &(u, v) in g.edges() {
            work.tick()?;
            for y in 0..nh {
                work.tick()?;
                add((u, y), (v, y));
            }
        }
    }
    if kind == Product::Lexicographic {
        for &(u, v) in g.edges() {
            work.tick()?;
            for y in 0..nh {
                work.tick()?;
                for z in if directed || u != v { 0 } else { y }..nh {
                    work.tick()?;
                    add((u, y), (v, z));
                }
            }
        }
    }
    if kind != Product::Tensor {
        for x in 0..g.vertex_count() {
            work.tick()?;
            for &(y, z) in h.edges() {
                work.tick()?;
                add((x, y), (x, z));
            }
        }
    }
    if matches!(kind, Product::Tensor | Product::Strong) {
        for &(u, v) in g.edges() {
            work.tick()?;
            for &(y, z) in h.edges() {
                work.tick()?;
                add((u, y), (v, z));
                if !directed && u != v && y != z {
                    add((u, z), (v, y));
                }
            }
        }
    }
    assemble(n, directed, ends, None, None, &mut work)
}
