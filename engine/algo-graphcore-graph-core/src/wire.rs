//! Version 1 of the byte encoding. All numbers little-endian:
//!
//! | offset | bytes | |
//! |---|---|---|
//! | 0 | 4 | `SBGR` |
//! | 4 | 2 | version, 1 |
//! | 6 | 2 | flags: 1 directed, 2 weighted, 4 coloured |
//! | 8 | 4 | n |
//! | 12 | 4 | m |
//! | 16 | 8 m | the ends of each edge, u32 and u32 |
//! | | 8 m | if weighted: the weights, f64 |
//! | | 4 n | if coloured: the colours, u32 |
//!
//! Every graph has exactly one encoding, and `decode` accepts nothing else.

use crate::ctx::{room, Ctx, Error, WireFault};
use crate::graph::{assemble, build_bytes, Graph, MAX_EDGES, MAX_VERTICES};

/// The version `encode` writes and the only one `decode` reads.
pub const WIRE_VERSION: u16 = 1;
const MAGIC: [u8; 4] = *b"SBGR";
const HEADER: u64 = 16;
const DIRECTED: u16 = 1;
const WEIGHTED: u16 = 2;
const COLORED: u16 = 4;

fn length(n: u32, m: u32, weighted: bool, colored: bool) -> u64 {
    let (n, m) = (u64::from(n), u64::from(m));
    HEADER + 8 * m + if weighted { 8 * m } else { 0 } + if colored { 4 * n } else { 0 }
}

/// The number of bytes `encode` gives, which is all the memory it needs.
pub fn encoded_len(g: &Graph) -> u64 {
    length(g.vertex_count(), g.edge_count(), g.weights().is_some(), g.colors().is_some())
}

pub fn encode(g: &Graph, ctx: &Ctx) -> Result<Vec<u8>, Error> {
    let mut work = ctx.work()?;
    let len = encoded_len(g);
    ctx.admit(len)?;
    let mut out = room(usize::try_from(len).map_err(|_| Error::Alloc)?)?;
    let flag = |on: bool, bit: u16| if on { bit } else { 0 };
    let flags = flag(g.is_directed(), DIRECTED) | flag(g.weights().is_some(), WEIGHTED) | flag(g.colors().is_some(), COLORED);
    out.extend_from_slice(&MAGIC);
    out.extend_from_slice(&WIRE_VERSION.to_le_bytes());
    out.extend_from_slice(&flags.to_le_bytes());
    out.extend_from_slice(&g.vertex_count().to_le_bytes());
    out.extend_from_slice(&g.edge_count().to_le_bytes());
    for &(u, v) in g.edges() {
        work.tick()?;
        out.extend_from_slice(&u.to_le_bytes());
        out.extend_from_slice(&v.to_le_bytes());
    }
    for w in g.weights().unwrap_or(&[]) {
        work.tick()?;
        out.extend_from_slice(&w.to_le_bytes());
    }
    for c in g.colors().unwrap_or(&[]) {
        work.tick()?;
        out.extend_from_slice(&c.to_le_bytes());
    }
    Ok(out)
}

/// Reads untrusted bytes. The header and the length are checked before
/// anything is allocated, and the memory for the graph is admitted first:
/// n vertices without colours take no bytes of input but 12 n of memory.
pub fn decode(bytes: &[u8], ctx: &Ctx) -> Result<Graph, Error> {
    let bad = |offset: u64, fault: WireFault| Error::Wire { offset, fault };
    let mut work = ctx.work()?;
    let Some((header, body)) = bytes.split_first_chunk::<16>() else {
        return Err(bad(bytes.len() as u64, WireFault::Length));
    };
    let [m0, m1, m2, m3, v0, v1, f0, f1, n0, n1, n2, n3, e0, e1, e2, e3] = *header;
    if [m0, m1, m2, m3] != MAGIC {
        return Err(bad(0, WireFault::Magic));
    }
    if u16::from_le_bytes([v0, v1]) != WIRE_VERSION {
        return Err(bad(4, WireFault::Version));
    }
    let flags = u16::from_le_bytes([f0, f1]);
    if flags & !(DIRECTED | WEIGHTED | COLORED) != 0 {
        return Err(bad(6, WireFault::Flags));
    }
    let (directed, weighted, colored) = (flags & DIRECTED != 0, flags & WEIGHTED != 0, flags & COLORED != 0);
    let (n, m) = (u32::from_le_bytes([n0, n1, n2, n3]), u32::from_le_bytes([e0, e1, e2, e3]));
    if n > MAX_VERTICES {
        return Err(bad(8, WireFault::VertexCount));
    }
    if m > MAX_EDGES {
        return Err(bad(12, WireFault::EdgeCount));
    }
    let (expected, got) = (length(n, m, weighted, colored), bytes.len() as u64);
    if got != expected {
        return Err(bad(got.min(expected), WireFault::Length));
    }
    ctx.admit(build_bytes(directed, n, m, weighted, colored))?;

    // The length is right, so 8 m (and 16 m) fit in a usize.
    let (edge_bytes, rest) = body.split_at(8 * m as usize);
    let (weight_bytes, color_bytes) = rest.split_at(if weighted { 8 * m as usize } else { 0 });
    let mut ends = room(m as usize)?;
    for (i, c) in (0u64..).zip(edge_bytes.as_chunks::<8>().0) {
        work.tick()?;
        let (u, v) = (u32::from_le_bytes([c[0], c[1], c[2], c[3]]), u32::from_le_bytes([c[4], c[5], c[6], c[7]]));
        let at = HEADER + 8 * i;
        if u >= n {
            return Err(bad(at, WireFault::Endpoint));
        }
        if v >= n {
            return Err(bad(at + 4, WireFault::Endpoint));
        }
        if !directed && u > v {
            return Err(bad(at, WireFault::Order));
        }
        ends.push((u, v));
    }
    let mut weights = None;
    if weighted {
        let mut w = room(m as usize)?;
        for (i, c) in (0u64..).zip(weight_bytes.as_chunks::<8>().0) {
            work.tick()?;
            let x = f64::from_le_bytes(*c);
            if x.is_nan() || (x == 0.0 && x.is_sign_negative()) {
                return Err(bad(HEADER + 8 * u64::from(m) + 8 * i, WireFault::Weight));
            }
            w.push(x);
        }
        weights = Some(w);
    }
    let mut colors = None;
    if colored {
        let mut k = room(n as usize)?;
        for c in color_bytes.as_chunks::<4>().0 {
            work.tick()?;
            k.push(u32::from_le_bytes(*c));
        }
        colors = Some(k);
    }
    assemble(n, directed, ends, weights, colors, &mut work)
}
