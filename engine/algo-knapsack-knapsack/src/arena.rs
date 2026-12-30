//! History of the state lists: every node is one piece added to a parent.
use crate::{Meter, Stop};

#[derive(Clone, Copy)]
struct Node {
    parent: u32,
    piece: u32,
}

/// Node 0 is the empty history.
pub(crate) struct Arena {
    nodes: Vec<Node>,
    /// Group or item, and the signed number of copies.  `admit` makes room for two more: a step's and one of `core::pair`.
    pub pieces: Vec<(u32, i128)>,
    /// Size after the last compaction.
    live: usize,
}

const NODE: u128 = std::mem::size_of::<Node>() as u128;
const PIECE: u128 = std::mem::size_of::<(u32, i128)>() as u128;
/// Nodes between two polls of a compaction.
const PART: usize = 1 << 20;

impl Arena {
    pub fn new() -> Self {
        Arena { nodes: vec![Node { parent: 0, piece: 0 }], pieces: Vec::new(), live: 1 }
    }
    /// A compaction is worth its time.
    pub fn stale(&self) -> bool {
        self.nodes.len() > 4 * self.live + (1 << 20)
    }
    /// Make room for `extra` nodes and two pieces, with `other` bytes in use elsewhere.
    pub fn admit(&mut self, extra: usize, other: u128, meter: &Meter) -> Result<(), Stop> {
        let pieces = self.pieces.len() + 2;
        if pieces > self.pieces.capacity() {
            let size = pieces + pieces / 2;
            meter.memory(size as u128 * PIECE + self.nodes.capacity() as u128 * NODE + other)?;
            self.pieces.try_reserve_exact(size - self.pieces.len()).map_err(|_| Stop::Limit)?;
        }
        let other = other + self.pieces.capacity() as u128 * PIECE;
        let want = self.nodes.len() + extra;
        if want >= u32::MAX as usize {
            return Err(Stop::Limit);
        }
        if want > self.nodes.capacity() {
            // Grow by half, or only as far as the limit allows.
            let spare = (meter.memory_limit as u128).saturating_sub(other) / NODE;
            let size = ((want + want / 2) as u128).min(spare);
            if size < want as u128 {
                return Err(Stop::Limit);
            }
            self.nodes.try_reserve_exact(size as usize - self.nodes.len()).map_err(|_| Stop::Limit)?;
        }
        meter.memory(self.nodes.capacity() as u128 * NODE + other)
    }
    #[inline]
    pub fn push(&mut self, parent: u32, piece: u32) -> u32 {
        let id = self.nodes.len() as u32;
        self.nodes.push(Node { parent, piece });
        id
    }
    /// Drop all nodes that no root reaches, and rename the roots.
    pub fn compact<'r>(&mut self, roots: impl Iterator<Item = &'r mut u32>, meter: &mut Meter) -> Result<(), Stop> {
        let mut name: Vec<u32> = Vec::new();
        if name.try_reserve_exact(self.nodes.len()).is_err() {
            return Ok(()); // not needed for correctness
        }
        name.resize(self.nodes.len(), 0);
        let roots: Vec<&mut u32> = roots.collect();
        for r in &roots {
            name[**r as usize] = 1;
        }
        for i in (1..self.nodes.len()).rev() {
            if i % PART == 0 {
                meter.poll()?;
            }
            if name[i] != 0 {
                name[self.nodes[i].parent as usize] = 1;
            }
        }
        meter.poll()?;
        let mut next = 1u32;
        name[0] = 0;
        for i in 1..self.nodes.len() {
            if i % PART == 0 {
                meter.poll()?;
            }
            if name[i] != 0 {
                let nd = self.nodes[i];
                self.nodes[next as usize] = Node { parent: name[nd.parent as usize], piece: nd.piece };
                name[i] = next;
                next += 1;
            }
        }
        self.nodes.truncate(next as usize);
        self.live = next as usize;
        for r in roots {
            *r = name[*r as usize];
        }
        meter.poll()
    }
    /// The pieces of a history.
    pub fn trace(&self, mut at: u32) -> Vec<(u32, i128)> {
        let (mut count, mut i) = (0, at);
        while i != 0 {
            count += 1;
            i = self.nodes[i as usize].parent;
        }
        let mut out = Vec::with_capacity(count);
        while at != 0 {
            let nd = self.nodes[at as usize];
            out.push(self.pieces[nd.piece as usize]);
            at = nd.parent;
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Options;

    /// Room for three pieces (32 bytes each), one node (8) and 100 bytes elsewhere: the limit covers them all.
    #[test]
    fn pieces_count_towards_the_memory_limit() {
        for (limit, fits) in [(204, true), (203, false), (100, false)] {
            let mut no = || false;
            let meter = Meter::new(&Options { memory_limit: limit, ..Options::default() }, &mut no);
            assert_eq!(Arena::new().admit(0, 100, &meter).is_ok(), fits, "{limit}");
        }
    }

    #[test]
    fn a_history_is_traced_without_spare_room() {
        let mut arena = Arena::new();
        let mut at = 0;
        for m in 0..100 {
            arena.pieces.push((m, 1));
            at = arena.push(at, m);
        }
        let out = arena.trace(at);
        assert_eq!((out.len(), out.capacity(), out[0], out[99]), (100, 100, (99, 1), (0, 1)));
    }
}
