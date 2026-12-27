//! Full tables: best profit per capacity, or least weight per profit, with one decision bit per cell.
use crate::greedy::Greedy;
use crate::reduce::{split, Reduced};
use crate::{Change, Found, Meter, Stop, Used};

const CHUNK: usize = 1 << 16;

struct Bits {
    words: Vec<u64>,
    row: usize,
}

fn zeros<T: Copy>(v: T, n: usize) -> Result<Vec<T>, Stop> {
    let mut out = Vec::new();
    out.try_reserve_exact(n).map_err(|_| Stop::Limit)?;
    out.resize(n, v);
    Ok(out)
}

/// Words of the decision table with `count` rows of `size` cells, if it fits in the memory limit and its words can be
/// counted on a target with sizes up to `max`. `cell` is the number of bytes per cell of the two working rows.
///
/// Nothing overflows. `count` is below 2^33. By weight `size` is at most 2^64. By profit it can pass 2^120, but a profit near 2^122
/// needs about 2^58 copies of one item, so at least 58 pieces, and `size * count < 2^128` (tested before) keeps `size` below 2^122.2;
/// then the 32 bytes per cell and the bits stay below 2^128.
fn entries(size: u128, count: u128, cell: u128, max: u128, meter: &Meter) -> Result<usize, Stop> {
    let words = size.div_ceil(64) * count;
    meter.memory(words * 8 + 2 * size * cell + count * 32)?;
    usize::try_from(words).ok().filter(|_| words <= max).ok_or(Stop::Limit)
}

/// One row: `new[c] = pick(old[c], old[c - shift])` for c >= shift, where `pick` returns the new cell and whether the piece is used.
fn row<T: Copy>(
    old: &[T],
    new: &mut [T],
    bits: &mut [u64],
    shift: usize,
    pick: impl Fn(T, T) -> (T, bool),
    meter: &mut Meter,
) -> Result<(), Stop> {
    let n = old.len();
    let s = shift.min(n);
    new[..s].copy_from_slice(&old[..s]);
    let mut c = s;
    while c < n {
        let end = n.min((c / CHUNK + 1) * CHUNK);
        while c < end {
            let stop = end.min((c / 64 + 1) * 64);
            let base = c % 64;
            let mut word = 0u64;
            let cells = new[c..stop].iter_mut().zip(&old[c..stop]).zip(&old[c - s..stop - s]);
            for (k, ((o, &a), &b)) in cells.enumerate() {
                let (v, used) = pick(a, b);
                *o = v;
                word |= (used as u64) << (base + k);
            }
            bits[c / 64] = word;
            c = stop;
        }
        meter.tick(CHUNK as u64)?;
    }
    meter.tick(s as u64)
}

pub(crate) fn table(red: &Reduced, gr: &Greedy, start: Change, gap: i128, by_weight: bool, meter: &mut Meter) -> Result<Found, Stop> {
    let used = if by_weight { Used::WeightTable } else { Used::ProfitTable };
    match fill(red, gr, gap, by_weight, meter) {
        Ok(best) => Ok(Found { best, open: None, least: true, used }),
        Err(Stop::Cancel) => Err(Stop::Cancel),
        Err(Stop::Limit) => {
            let open = Some(gap).filter(|&u| u > start.dp);
            Ok(Found { best: start, open, least: false, used })
        }
    }
}

fn fill(red: &Reduced, gr: &Greedy, gap: i128, by_weight: bool, meter: &mut Meter) -> Result<Change, Stop> {
    let bound = gr.profit + gap as u128;
    let size = if by_weight { red.cap as u128 } else { bound }.checked_add(1).ok_or(Stop::Limit)?;
    let count = red.piece_count() as u128;
    let small = bound < u64::MAX as u128;
    // By profit, the mark for "no such profit" must differ from every weight up to the capacity.
    let cell: u128 = if (by_weight && !small) || (!by_weight && red.cap == u64::MAX) { 16 } else { 8 };
    let cells = size.checked_mul(count).ok_or(Stop::Limit)?;
    let words = size.div_ceil(64);
    // A table refused here is not counted as work.
    let total = entries(size, count, cell, usize::MAX as u128, meter)?;
    meter.admit(cells)?;
    let size = usize::try_from(size).map_err(|_| Stop::Limit)?;
    let words = words as usize;
    let mut pieces = Vec::new();
    pieces.try_reserve_exact(count as usize).map_err(|_| Stop::Limit)?;
    for (g, grp) in red.groups.iter().enumerate() {
        pieces.extend(split(grp.u).map(|m| (g as u32, m)));
    }
    let mut bits = Bits { words: zeros(0u64, total)?, row: words };

    let at = if by_weight {
        if small {
            weights(red, &pieces, &mut bits, size, 0u64, |m, p| m * p, meter)?
        } else {
            weights(red, &pieces, &mut bits, size, 0u128, |m, p| m as u128 * p as u128, meter)?
        }
    } else if red.cap < u64::MAX {
        let cap = red.cap;
        let pick = |a: u64, b: u64, add: u64| {
            let t = b.saturating_add(add);
            let used = t < a && t <= cap;
            (if used { t } else { a }, used)
        };
        profits(red, &pieces, &mut bits, size, (0, u64::MAX), pick, meter)?
    } else {
        let pick = |a: u128, b: u128, add: u64| {
            let t = b.saturating_add(add as u128);
            let used = t < a && t <= u64::MAX as u128;
            (if used { t } else { a }, used)
        };
        profits(red, &pieces, &mut bits, size, (0, u128::MAX), pick, meter)?
    };

    // Walk back from the best cell.
    let mut have = vec![0u64; red.groups.len()];
    let mut c = at;
    for (r, &(g, m)) in pieces.iter().enumerate().rev() {
        if bits.words[r * bits.row + c / 64] >> (c % 64) & 1 == 1 {
            let grp = &red.groups[g as usize];
            have[g as usize] += m;
            c -= (m as u128 * if by_weight { grp.w } else { grp.p } as u128) as usize;
        }
    }
    let mut out = Change { dp: 0, dw: 0, delta: Vec::new() };
    for (i, (&a, &b)) in have.iter().zip(&gr.count).enumerate() {
        if a != b {
            let d = a as i128 - b as i128;
            out.delta.push((i as u32, d));
        }
    }
    let total: u128 = have.iter().zip(&red.groups).map(|(&c, g)| c as u128 * g.p as u128).sum();
    let weight: u64 = have.iter().zip(&red.groups).map(|(&c, g)| c * g.w).sum();
    // Both lie between P and the Dantzig bound, so the difference is below 2^64.
    out.dp = total.wrapping_sub(gr.profit) as i128;
    out.dw = weight as i128 - gr.weight as i128;
    Ok(out)
}

/// Fill the table by profit; returns the largest profit that is reached. `ends` are the cells for weight 0 and for "none".
fn profits<T: Copy + PartialEq>(
    red: &Reduced,
    pieces: &[(u32, u64)],
    bits: &mut Bits,
    size: usize,
    ends: (T, T),
    pick: impl Fn(T, T, u64) -> (T, bool),
    meter: &mut Meter,
) -> Result<usize, Stop> {
    let mut old = zeros(ends.1, size)?;
    let mut new = zeros(ends.1, size)?;
    old[0] = ends.0;
    let w = bits.row;
    for (r, &(g, m)) in pieces.iter().enumerate() {
        let grp = &red.groups[g as usize];
        // A piece of more profit than the bound can't be used at all.
        let shift = usize::try_from(m as u128 * grp.p as u128).unwrap_or(usize::MAX);
        let add = m * grp.w;
        row(&old, &mut new, &mut bits.words[r * w..(r + 1) * w], shift, |a, b| pick(a, b, add), meter)?;
        std::mem::swap(&mut old, &mut new);
    }
    Ok(old.iter().rposition(|&v| v != ends.1).unwrap_or(0))
}

/// Fill the table by weight; returns the least weight with the best profit.
fn weights<T: Copy + Ord + std::ops::Add<Output = T>>(
    red: &Reduced,
    pieces: &[(u32, u64)],
    bits: &mut Bits,
    size: usize,
    zero: T,
    times: impl Fn(u64, u64) -> T,
    meter: &mut Meter,
) -> Result<usize, Stop> {
    let mut old = zeros(zero, size)?;
    let mut new = zeros(zero, size)?;
    let w = bits.row;
    for (r, &(g, m)) in pieces.iter().enumerate() {
        let grp = &red.groups[g as usize];
        let gain = times(m, grp.p);
        let pick = |a: T, b: T| {
            let t = b + gain;
            let used = t > a;
            (if used { t } else { a }, used)
        };
        row(&old, &mut new, &mut bits.words[r * w..(r + 1) * w], (m * grp.w) as usize, pick, meter)?;
        std::mem::swap(&mut old, &mut new);
    }
    let top = old[size - 1];
    Ok(old.partition_point(|&v| v < top))
}

#[cfg(test)]
mod tests {
    use super::entries;
    use crate::{Meter, Options};

    /// 2^20 words in each of 4096 rows: 2^32 entries, which a 32-bit size can't count.
    #[test]
    fn a_table_past_the_address_range_is_a_limit() {
        let mut no = || false;
        let free = Meter::new(&Options { memory_limit: u64::MAX, ..Options::default() }, &mut no);
        let max = u32::MAX as u128;
        assert!(entries(1 << 26, 4096, 8, max, &free).is_err());
        assert!(entries(1 << 25, 8192, 8, max, &free).is_err());
        assert_eq!(entries(1 << 26, 4095, 8, max, &free).ok(), Some(4095 << 20));
        assert_eq!(entries((1 << 26) - 63, 4095, 8, max, &free).ok(), Some(4095 << 20));
    }

    /// 65 cells and 3 pieces: 2 words a row, 48 bytes of bits, 96 for the pieces, and two rows of 65 cells.
    #[test]
    fn a_table_is_refused_one_byte_below_its_size() {
        for (cell, bytes) in [(8, 1184), (16, 2224)] {
            let mut no = || false;
            let mut meter = Meter::new(&Options { memory_limit: bytes, ..Options::default() }, &mut no);
            assert_eq!(entries(65, 3, cell, u64::MAX as u128, &meter).ok(), Some(6));
            meter.memory_limit -= 1;
            assert!(entries(65, 3, cell, u64::MAX as u128, &meter).is_err());
        }
    }
}
