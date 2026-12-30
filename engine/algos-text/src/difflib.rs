//! Longest-block sequence matching (engine/algo-text-difflib), for lib/_packs/text_difflib.py.

use algohost::*;
use difflib::{Error, SequenceMatcher};

/// The matching blocks of two sequences of symbols.  Arrays (uint32): a, b, the junk symbols.  Number: 1 for autojunk.
/// Result: a row (place in a, place in b, length) for each block, without the empty one at the end.
pub const BLOCKS: Kernel = Kernel {
    name: "difflib",
    what: "Comparing two sequences",
    // (sorting: 8 bytes a symbol; b's tables and the row buffer: 25; the suffix array of a and b: 45 each, of which its
    // recursion takes half again; the blocks, at most one a symbol of the shorter, in lists that double)
    need: |_, len| {
        let &[a, b, _] = len else { return Need::default() };
        let blocks = a.min(b);
        Need { work: 96.0 * a + 121.0 * b + 200.0 * blocks, largest: 48.0 * blocks.max(1.0) + 8.0 * a.max(b), results: 12.0 * blocks }
    },
    run: |call| {
        let [autojunk] = call.numbers()?;
        let (a, b, junk) = (call.u32s(0)?, call.u32s(1)?, call.u32s(2)?);
        let code = |e| match e {
            Error::Cancelled => STOPPED,
            Error::TooLong => own(0),
            Error::BadRange | Error::BadCount | Error::BadCutoff => HOST,
        };
        let m = SequenceMatcher::new(&a, &b, &junk, autojunk != 0.0).map_err(code)?;
        drop((a, b));
        let mut found = m.matching_blocks(&mut stop).map_err(code)?;
        found.pop();
        let rows: Vec<u32> = found.iter().flat_map(|m| [m.a as u32, m.b as u32, m.size as u32]).collect();
        call.give(Array::U32(rows), &[found.len(), 3])
    },
};
