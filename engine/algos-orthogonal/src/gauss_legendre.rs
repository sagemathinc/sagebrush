//! Gauss-Legendre rules (engine/algo-orthogonal-gauss-legendre), for lib/_packs/orthogonal_gauss_legendre.py.

use algohost::*;
use quad_gauss_legendre::{Error, Rule};

/// Nodes and weights of a stretch of a rule on [-1, 1].  No arrays.  Numbers: the rule's nodes n, the stretch's first node,
/// counted from 1, and how many.  Results: the nodes, increasing, and their weights.  The caller takes a long rule in
/// stretches, so that the module never holds more than one of them.
pub const RULE: Kernel = Kernel {
    name: "gauss_legendre",
    what: "a Gauss-Legendre rule",
    // the two results of `count` float64 each, made once and given as they are; a node itself needs no heap
    need: |x, _| {
        let &[_, _, count] = x else { return Need::default() };
        Need { work: 16.0 * count, largest: 8.0 * count, results: 16.0 * count }
    },
    run: |call| {
        let [n, first, count] = call.numbers()?;
        let zeros = || -> Result<Vec<f64>, i32> {
            let mut v = Vec::new();
            v.try_reserve_exact(count as usize).map_err(|_| MEMORY)?;
            v.resize(count as usize, 0.0);
            Ok(v)
        };
        let (mut nodes, mut weights) = (zeros()?, zeros()?);
        Rule::new(n as u64).and_then(|rule| rule.fill(first as u64, &mut nodes, &mut weights, &mut stop)).map_err(|e| match e {
            Error::Cancelled => STOPPED,
            Error::Memory(_) => MEMORY,
            // (the Python side asks only for nodes that are there)
            Error::Zero | Error::TooMany | Error::Range | Error::Length => HOST,
        })?;
        call.give_f64s(nodes)?;
        call.give_f64s(weights)
    },
};
