//! Total-variation denoising (engine/algo-denoise-tv), for lib/_packs/denoise_tv.py.
//!
//! The pack counts its memory itself, in 64-bit words with the answer included (`.._words`; its tests/limits.rs holds each count), and
//! `need` is that count.  What a call takes after the pack has answered, the answer as doubles, is less than what the
//! pack has given back by then; each row says why.

use algohost::*;
use tv::{Error, GridPenalty, Method, Near, Penalty, Step};

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        // (`Limit`: more words than an address can count)
        Error::Memory | Error::Limit { .. } => MEMORY,
        Error::Shape => HOST,
        Error::NotFinite => own(0),
        Error::Negative => own(1),
        Error::Range => own(2),
        Error::Size => own(3),
    }
}

/// Memory is `need`'s business, so the pack gets no bound of its own.
const ALL: usize = usize::MAX;

/// The exact minimiser in one dimension.  Arrays: the samples; a penalty for each pair, or None.  Number: the penalty for
/// all pairs.  Results: the minimiser, [how far rounding the data can have moved it].
pub const LINE: Kernel = Kernel {
    name: "tv-line",
    what: "Total-variation denoising",
    // (afterwards 4n words of pieces and n of values, where the run took 7n)
    need: |_, len| {
        let &[n, _] = len else { return Need::default() };
        Need { work: 8.0 * tv::line_words(n as u64, Method::String) as f64, largest: 32.0 * n, results: 8.0 * n + 8.0 }
    },
    run: |call| {
        let [same] = call.numbers()?;
        let (y, each) = (call.f64s(0)?, call.f64s_or_none(1)?);
        let penalty = each.as_deref().map_or(Penalty::Same(same), Penalty::Each);
        let line = tv::line(&y, penalty, Method::String, Step::Fit, ALL, &stop).map_err(code)?;
        call.give_f64s(line.values(ALL, &stop).map_err(code)?)?;
        call.give_f64s(vec![line.moved])
    },
};

/// Every penalty at which pieces of the minimiser in one dimension join.  Array: the samples.  Results: the penalties; the
/// number of pieces from each on; for each pair the number, from 1, of the penalty from which on both are equal, 0 for equal
/// samples; [the number of pieces for the penalty 0, how far samples were rounded].
pub const PATH: Kernel = Kernel {
    name: "tv-path",
    what: "The path of total-variation denoising",
    // (the largest: 3n meetings of 48 bytes.  Afterwards 4.5n words of joins and 1.5n of results, where the run took 25n)
    need: |_, len| {
        let &[n] = len else { return Need::default() };
        Need { work: 8.0 * tv::path_words(n as u64) as f64, largest: 144.0 * n, results: 16.0 * n + 16.0 }
    },
    run: |call| {
        let y = call.f64s(0)?;
        let path = tv::path(&y, Step::Fit, ALL, &stop).map_err(code)?;
        let count = path.joins.len();
        let (mut penalties, mut pieces) = (Vec::with_capacity(count), Vec::with_capacity(count));
        for (i, j) in path.joins.iter().enumerate() {
            if i % 4096 == 0 && stop() {
                return Err(STOPPED);
            }
            penalties.push(path.penalty(i).ok_or(HOST)?);
            pieces.push(j.pieces as u32);
        }
        call.give_f64s(penalties)?;
        call.give(Array::U32(pieces), &[count])?;
        let pairs = path.joined.len();
        call.give(Array::U32(path.joined), &[pairs])?;
        call.give_f64s(vec![path.start as f64, path.rounded])
    },
};

/// The exact minimiser for a picture or a volume, with the sum of absolute differences.  Arrays: the samples; the penalties,
/// one for each direction or one for each edge.  Numbers: planes, rows, columns, 1 for the diagonal neighbours too, 1 for a
/// penalty for each edge.  Results: as LINE.
pub const GRID: Kernel = Kernel {
    name: "tv-grid",
    what: "Total-variation denoising",
    // (the largest: the flows, 16 bytes for each sample and direction.  Afterwards, without them, at most 3n words of regions and
    // 2n of values, where the run took 16n)
    need: |x, len| {
        let (&[planes, _, _, corners, each], &[n, _]) = (x, len) else { return Need::default() };
        let directions = if corners == 1.0 { 4 } else if planes > 1.0 { 3 } else { 2 };
        Need {
            work: 8.0 * tv::grid_words(n as u64, directions, each == 1.0) as f64,
            largest: 16.0 * n * directions as f64,
            results: 8.0 * n + 8.0,
        }
    },
    run: |call| {
        let [planes, rows, columns, corners, each] = call.numbers()?;
        let (y, l) = (call.f64s(0)?, call.f64s(1)?);
        let penalty = if each == 1.0 { GridPenalty::Each(&l) } else { GridPenalty::Directions(&l) };
        let near = if corners == 1.0 { Near::Corners } else { Near::Faces };
        let dims = [planes as usize, rows as usize, columns as usize];
        let mut regions = tv::grid(&y, dims, near, penalty, Step::Fit, ALL, &stop).map_err(code)?;
        regions.flow = Vec::new();
        call.give_f64s(regions.values(ALL, &stop).map_err(code)?)?;
        call.give_f64s(vec![regions.moved])
    },
};

/// A picture, with the length of the difference vector: an approximation with proved bounds.  Array: the samples.  Numbers:
/// rows, columns, the penalty, the tolerance for the gap, the most rounds.  Results: the approximation, [gap, distance, 1 if
/// the gap is within the tolerance, rounds].
pub const PLANE: Kernel = Kernel {
    name: "tv-plane",
    what: "Total-variation denoising",
    // (the largest: a dual point, or the two rows of a picture that is one row.  Afterwards nothing is made)
    need: |x, len| {
        let (&[rows, columns, ..], &[n]) = (x, len) else { return Need::default() };
        Need { work: 8.0 * tv::isotropic_words(rows as u64, columns as u64) as f64, largest: 16.0 * n, results: 8.0 * n + 32.0 }
    },
    run: |call| {
        let [rows, columns, l, tolerance, rounds] = call.numbers()?;
        let y = call.f64s(0)?;
        let a = tv::isotropic(&y, rows as usize, columns as usize, l, tolerance, rounds as u32, ALL, &stop).map_err(code)?;
        call.give_f64s(a.x)?;
        call.give_f64s(vec![a.gap, a.distance, f64::from(a.reached), a.rounds.into()])
    },
};
