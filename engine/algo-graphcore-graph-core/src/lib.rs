//! Finite graphs on the vertices `0..n`: one small immutable type, its
//! builders, the standard operations and a versioned byte encoding.
//! The contract (numbering, loops, parallel edges, limits) is SPEC.md.

mod ctx;
mod graph;
mod ops;
#[cfg(test)]
mod step_tests;
mod wire;

pub use ctx::{Ctx, Error, WireFault};
pub use graph::{build_bytes, Graph, MAX_EDGES, MAX_VERTICES, NONE};
pub use ops::{complement, disjoint_union, induced_subgraph, join, line_graph, permute, product, Product, Subgraph};
pub use wire::{decode, encode, encoded_len, WIRE_VERSION};
