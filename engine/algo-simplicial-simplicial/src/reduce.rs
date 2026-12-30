//! Sparse elimination of a boundary matrix by unit pivots (SPEC.md 3.2).

use crate::modp::Dense;
use crate::{index, words_of, Ctx, Error, Result};
use std::cmp::Reverse;
use std::collections::BinaryHeap;

/// (row, value), rows increasing, values nonzero.
pub(crate) type Column = Vec<(u32, i64)>;

/// No entry grows beyond this; a pivot that would make one waits.
const MAX_ENTRY: i64 = 1 << 62;

pub(crate) struct Reduced {
    /// The rows used as pivots: basis elements of C_(k-1) that the next map
    /// down can do without.
    pub pivots: Vec<u32>,
    /// What is left, without its zero rows and columns: the blocks of
    /// columns connected by common rows, in the order of their first rows.
    pub rest: Vec<Dense<i64>>,
}

fn entry(col: &Column, row: u32) -> Option<i64> {
    col.binary_search_by_key(&row, |e| e.0).ok().map(|i| col[i].1)
}

/// x - q y, or None if it is too large.
fn sub_mul(x: i64, q: i64, y: i64) -> Option<i64> {
    q.checked_mul(y).and_then(|t| x.checked_sub(t)).filter(|r| r.unsigned_abs() <= MAX_ENTRY as u64)
}

/// col - q * b into out; false if an entry would be too large.
fn combine(ctx: &mut Ctx, col: &Column, q: i64, b: &Column, out: &mut Column) -> Result<bool> {
    out.clear();
    let (mut i, mut j) = (0, 0);
    while i < col.len() || j < b.len() {
        let ri = col.get(i).map_or(u32::MAX, |e| e.0);
        let rj = b.get(j).map_or(u32::MAX, |e| e.0);
        let x = if ri <= rj { col[i].1 } else { 0 };
        let y = if rj <= ri { b[j].1 } else { 0 };
        i += (ri <= rj) as usize;
        j += (rj <= ri) as usize;
        ctx.tick(4)?;
        let Some(v) = sub_mul(x, q, y) else { return Ok(false) };
        if v != 0 {
            ctx.push(out, (ri.min(rj), v))?;
        }
    }
    Ok(true)
}

/// Eliminates with entries 1 and -1 as pivots until none is left (or usable).
/// The columns were charged by the caller as `words_of` their length.
pub(crate) fn reduce(ctx: &mut Ctx, rows: usize, mut cols: Vec<Column>) -> Result<Reduced> {
    // (row numbers stay below u32::MAX, which marks an ended column above)
    index(rows.saturating_add(1))?;
    index(cols.len())?;
    let mut pivots: Vec<u32> = ctx.vec(rows.min(cols.len()))?;
    let mark = ctx.used;
    // count[r]: entries in row r.  at[r]: the columns that have one, and
    // perhaps repeats and columns that no longer do.
    let mut count: Vec<u32> = ctx.filled(rows, 0)?;
    for col in &cols {
        ctx.tick(1)?;
        for e in col {
            count[e.0 as usize] += 1; // (still at most 63 of them)
            ctx.tick(1)?;
        }
    }
    let mut at: Vec<Vec<u32>> = ctx.vec(rows)?;
    for &c in &count {
        let v = ctx.vec(c as usize)?;
        at.push(v);
        ctx.tick(4)?;
    }
    for (c, col) in cols.iter().enumerate() {
        for e in col {
            at[e.0 as usize].push(c as u32);
        }
        ctx.tick(col.len() + 1)?;
    }
    // Shortest rows first.  An entry with an old count is skipped: a row is
    // queued again whenever it changes.
    let heap_max = rows.saturating_mul(4).saturating_add(64);
    ctx.charge(words_of::<(u32, u32)>(heap_max))?;
    let mut queue: Vec<Reverse<(u32, u32)>> = crate::bare_vec(heap_max)?;
    enqueue(ctx, &mut queue, &count)?;
    let mut heap = BinaryHeap::from(queue);
    let mut scratch: Column = ctx.vec(0)?;
    while let Some(Reverse((n, r))) = heap.pop() {
        ctx.tick(8)?;
        if n == 0 || count[r as usize] != n {
            continue;
        }
        // the row's columns, exactly
        let mut here = std::mem::take(&mut at[r as usize]);
        ctx.sort_by(&mut here, 1, u32::cmp)?;
        ctx.dedup(&mut here, 1, u32::eq)?;
        // and of those with a unit there the shortest
        let mut best: Option<(usize, u32)> = None;
        let mut kept = 0;
        for i in 0..here.len() {
            let c = here[i];
            ctx.tick(16)?;
            let Some(v) = entry(&cols[c as usize], r) else { continue };
            here[kept] = c;
            kept += 1;
            let key = (cols[c as usize].len(), c);
            if matches!(v, 1 | -1) && best.is_none_or(|b| key < b) {
                best = Some(key);
            }
        }
        here.truncate(kept);
        let Some((_, b)) = best else {
            at[r as usize] = here;
            continue;
        };
        let pivot = std::mem::take(&mut cols[b as usize]);
        let u = entry(&pivot, r).unwrap_or(1);
        // the new columns, all of them before any is stored
        let here_len = here.len();
        let mut fresh: Vec<Column> = ctx.vec(here_len)?;
        let mut fits = true;
        for &c in here.iter().filter(|&&c| c != b) {
            let col = &cols[c as usize];
            let q = entry(col, r).unwrap_or(0) * u;
            fits = combine(ctx, col, q, &pivot, &mut scratch)?;
            if !fits {
                break;
            }
            let mut copy: Column = ctx.vec(scratch.len())?;
            ctx.fill(&mut copy, 1, scratch.iter().copied())?;
            fresh.push(copy);
        }
        if !fits {
            cols[b as usize] = pivot;
            at[r as usize] = here;
            for new in &fresh {
                ctx.release(words_of::<(u32, i64)>(new.len()));
            }
            ctx.release(words_of::<Column>(here_len));
            continue;
        }
        for (&c, new) in here.iter().filter(|&&c| c != b).zip(fresh) {
            let old = std::mem::replace(&mut cols[c as usize], new);
            // (only rows of the pivot column can appear or disappear)
            for &(row, _) in &pivot {
                ctx.tick(16)?;
                let was = entry(&old, row).is_some();
                let is = entry(&cols[c as usize], row).is_some();
                if is && !was {
                    count[row as usize] += 1;
                    ctx.push(&mut at[row as usize], c)?;
                } else if was && !is {
                    count[row as usize] -= 1;
                }
            }
            ctx.release(words_of::<(u32, i64)>(old.len()));
        }
        ctx.release(words_of::<Column>(here_len));
        for &(row, _) in &pivot {
            count[row as usize] -= 1;
            if heap.len() == heap_max {
                // drop the outdated entries
                let mut queue = heap.into_vec();
                queue.clear();
                enqueue(ctx, &mut queue, &count)?;
                heap = BinaryHeap::from(queue);
            }
            ctx.tick(8)?;
            heap.push(Reverse((count[row as usize], row)));
        }
        ctx.release(words_of::<(u32, i64)>(pivot.len()));
        ctx.release(words_of::<u32>(here.capacity()));
        pivots.push(r);
    }
    drop((at, heap, scratch));
    let rest = blocks(ctx, &count, &cols)?;
    drop((cols, count));
    ctx.reset(mark);
    ctx.charge(words_of::<Dense<i64>>(rest.len()))?;
    for m in &rest {
        ctx.charge(words_of::<i64>(m.a.len()))?;
    }
    Ok(Reduced { pivots, rest })
}

/// The rows that are not empty, for the heap.
fn enqueue(ctx: &mut Ctx, queue: &mut Vec<Reverse<(u32, u32)>>, count: &[u32]) -> Result<()> {
    for (r, &n) in count.iter().enumerate() {
        if n > 0 {
            queue.push(Reverse((n, r as u32)));
        }
        ctx.tick(1)?;
    }
    Ok(())
}

/// The root of r, shortening the way to it.
fn root(ctx: &mut Ctx, up: &mut [u32], mut r: u32) -> Result<u32> {
    while up[r as usize] != r {
        up[r as usize] = up[up[r as usize] as usize];
        r = up[r as usize];
        ctx.tick(1)?;
    }
    Ok(r)
}

/// The matrix as dense blocks: rows are connected when a column meets both.
/// count: the entries in each row.
fn blocks(ctx: &mut Ctx, count: &[u32], cols: &[Column]) -> Result<Vec<Dense<i64>>> {
    let mut up: Vec<u32> = ctx.vec(count.len())?;
    ctx.fill(&mut up, 1, 0..index(count.len())?)?;
    for col in cols {
        ctx.tick(1)?;
        for w in col.windows(2) {
            let (a, b) = (root(ctx, &mut up, w[0].0)?, root(ctx, &mut up, w[1].0)?);
            // (the smaller number becomes the root)
            up[a.max(b) as usize] = a.min(b);
            ctx.tick(4)?;
        }
    }
    // sizes[i]: rows and columns of block i.  of[r]: the block of the root r.
    // place[r]: the place of row r in its block.
    let mut sizes: Vec<(usize, usize)> = ctx.vec(0)?;
    let mut of: Vec<u32> = ctx.filled(count.len(), 0)?;
    let mut place: Vec<u32> = ctx.filled(count.len(), 0)?;
    for r in 0..count.len() {
        ctx.tick(4)?;
        if count[r] == 0 {
            continue;
        }
        let top = root(ctx, &mut up, r as u32)? as usize;
        if top == r {
            of[r] = index(sizes.len())?;
            ctx.push(&mut sizes, (0, 0))?;
        }
        let size = &mut sizes[of[top] as usize];
        place[r] = size.0 as u32;
        size.0 += 1;
    }
    for col in cols {
        ctx.tick(1)?;
        if let Some(e) = col.first() {
            let top = root(ctx, &mut up, e.0)?;
            sizes[of[top as usize] as usize].1 += 1;
        }
    }
    let mut out: Vec<Dense<i64>> = ctx.vec(sizes.len())?;
    for &(rows, width) in &sizes {
        let a = ctx.filled(rows.checked_mul(width).ok_or(Error::TooLarge)?, 0)?;
        // (cols counts the columns filled so far)
        out.push(Dense { rows, cols: 0, a });
    }
    for col in cols {
        ctx.tick(1)?;
        if let Some(e) = col.first() {
            let i = of[root(ctx, &mut up, e.0)? as usize] as usize;
            let (m, width) = (&mut out[i], sizes[i].1);
            for &(r, v) in col {
                m.a[place[r as usize] as usize * width + m.cols] = v;
                ctx.tick(1)?;
            }
            m.cols += 1;
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Limits;

    /// The bound on entries, exactly: 2^62 is allowed and 2^62 + 1 is not.
    #[test]
    fn entries_up_to_the_bound() {
        assert_eq!(sub_mul(MAX_ENTRY - 1, 1, -1), Some(1 << 62));
        assert_eq!(sub_mul(1 - MAX_ENTRY, 1, 1), Some(-1 << 62));
        assert_eq!(sub_mul(1 << 62, 1, -1), None);
        assert_eq!(sub_mul(-1 << 62, 1, 1), None);
        assert_eq!(sub_mul(0, 1 << 62, 2), None);
        // A pivot whose use would give 2^63 waits, and the matrix stays:
        // columns (1, 2) and (2^62, 0), then 2 * 2^62 in the second row.
        let mut no = || false;
        let mut ctx = Ctx::new(Limits::default(), &mut no);
        let cols = vec![vec![(0, 1), (1, 2)], vec![(0, 1 << 62)]];
        for c in &cols {
            ctx.charge(words_of::<(u32, i64)>(c.len())).unwrap();
        }
        let r = reduce(&mut ctx, 2, cols).unwrap();
        assert_eq!((r.pivots.len(), r.rest.len()), (0, 1));
        assert_eq!((r.rest[0].rows, r.rest[0].cols, &r.rest[0].a[..]), (2, 2, &[1, 1 << 62, 2, 0][..]));
    }

    /// Columns that are intervals of ones: every minor is 0, 1 or -1, so each
    /// entry stays a unit and nothing may be left.
    #[test]
    fn nothing_left_of_intervals() {
        let mut s = 3u64;
        let mut next = |n: u32| {
            s ^= s << 13;
            s ^= s >> 7;
            s ^= s << 17;
            (s >> 11) as u32 % n
        };
        let mut no = || false;
        let mut ctx = Ctx::new(Limits::default(), &mut no);
        for _ in 0..20 {
            let mut cols: Vec<Column> = vec![];
            for _ in 0..300 {
                let (a, b) = (next(60), next(60));
                cols.push((a.min(b)..=a.max(b)).map(|r| (r, 1)).collect());
            }
            ctx.start().unwrap();
            for c in &cols {
                ctx.charge(words_of::<(u32, i64)>(c.len())).unwrap();
            }
            let r = reduce(&mut ctx, 60, cols).unwrap();
            assert_eq!((r.pivots.len(), r.rest.len()), (60, 0));
        }
    }

    /// The heap is filled again and loses nothing.  60 columns, each with a row
    /// of its own and ones in the same 20 rows: every pivot queues those 20
    /// again, 1200 entries where 4 * 81 + 64 fit.  The last row is apart, in 70
    /// columns of its own: it comes last and no pivot queues it again.
    #[test]
    fn a_heap_filled_again() {
        let mut no = || false;
        let mut ctx = Ctx::new(Limits::default(), &mut no);
        let mut cols: Vec<Column> = (0..60).map(|i| std::iter::once(i).chain(60..80).map(|r| (r, 1)).collect()).collect();
        cols.extend(vec![vec![(80, 1)]; 70]);
        for c in &cols {
            ctx.charge(words_of::<(u32, i64)>(c.len())).unwrap();
        }
        let r = reduce(&mut ctx, 81, cols).unwrap();
        assert_eq!((r.pivots, r.rest.len()), ((0..60).chain([80]).collect(), 0));
    }
}
