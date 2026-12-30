//! How large the factor is, and from that how much memory the work takes at most.
//!
//! With N the dimension of the expanded K (n + m + p, and two for each cone), E its entries off the diagonal, U the bytes of a
//! `usize` and 3 U + 16 those of a short `Vec` (its fields and what the allocator adds). A list that grows by pushing holds up to
//! twice its numbers, and three times while it is copied.

use crate::{bytes, Problem};

const U: u64 = std::mem::size_of::<usize>() as u64;

/// The factor for one order of elimination, by its dense blocks.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Size {
    /// numbers stored, those of all blocks
    pub numbers: usize,
    /// rows of all blocks together
    pub rows: usize,
    /// numbers of the largest block
    pub block: usize,
    /// most columns of a block
    pub width: usize,
    /// most rows of a block
    pub height: usize,
}

impl Size {
    /// N and E of a problem, E at most.
    pub fn dimensions(p: &Problem) -> (usize, usize) {
        crate::ipm::dimensions(p)
    }

    /// The most bytes [`crate::plan`] holds at once, with its result and without the problem.
    ///
    /// That is during the ordering. Per entry: the pair (8), its two places among the neighbours (8), in the lists of elements (at most
    /// one element for a neighbour eliminated: 4 numbers) and in those of the elements' variables (as many together). Per row:
    /// four lists and two `usize` (14 U), the short lists' least sizes (96), the arrays (77), and lists that grow to N (117).
    /// The scaled problem before it is smaller: (U + 24) E + (5 U + 69) N.
    pub fn plan_bytes(dim: usize, entries: usize) -> u64 {
        (48 * entries as u64).saturating_add((14 * U + 290) * dim as u64).saturating_add(4096)
    }

    /// The most bytes [`crate::solve_planned`] holds at once, with its result and without the problem and the plan.
    ///
    /// All the time: the scaled problem, (U + 8) E + (5 U + 24) N; the values of K and where they go in the factor, (U + 8) E
    /// + (3 U + 21) N, and the blocks' rows. Before the factor, the tree: 16 E + (10 U + 80) N. After it: the factor; the product of two blocks, which
    /// grows, and its packed parts; (U + 20) N for the factorisation, and 34 vectors of N numbers in the iteration.
    pub fn solve_bytes(&self, dim: usize, entries: usize) -> u64 {
        let (n, e) = (dim as u64, entries as u64);
        let numbers = bytes::<f64>;
        let packed = (self.width + self.height.min(128) + 6).saturating_mul(self.width.min(192));
        let factor = numbers(self.numbers) + 3 * numbers(self.block) + 3 * numbers(packed) + numbers(self.width) + 3 * numbers(self.height) + (U + 292) * n;
        let tree = 16 * e + (10 * U + 80) * n;
        (2 * U + 16) * e + (8 * U + 45) * n + bytes::<u32>(self.rows) + factor.max(tree) + 4096
    }
}
