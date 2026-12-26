//! Knapsack (engine/algo-knapsack-knapsack), for lib/_packs/knapsack_knapsack.py.

use algohost::*;
use knapsack::{Bound, Error, Method, Options, Status, Used};

/// Numbers converted between two polls.
const PART: usize = 1 << 20;

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::Memory => MEMORY,
        Error::Length | Error::Epsilon => HOST,
        Error::TooManyItems => own(0),
        Error::Unbounded(_) => own(1),
        Error::Overflow => own(2),
    }
}

fn joined(low: f64, high: f64) -> u64 {
    low as u64 | (high as u64) << 32
}

/// Numbers below 2^64 from their halves, the lower one first.
fn whole(halves: Vec<u32>) -> Result<Vec<u64>, i32> {
    let mut out = Vec::with_capacity(halves.len() / 2);
    for part in halves.chunks(2 * PART) {
        out.extend(part.chunks_exact(2).map(|h| h[0] as u64 | (h[1] as u64) << 32));
        if stop() {
            return Err(STOPPED);
        }
    }
    Ok(out)
}

fn halves(v: &[u64]) -> Vec<u32> {
    v.iter().flat_map(|&x| [x as u32, (x >> 32) as u32]).collect()
}

fn wide(v: u128) -> [u64; 2] {
    [v as u64, (v >> 64) as u64]
}

/// The most valuable choice of items.  Arrays (uint32, two for each number below 2^64, the lower half first): profits,
/// weights, bounds or None (all 1); then uint8, 1 where an item has no bound, or None.  Numbers: the capacity (two halves), the
/// work limit (two halves), the memory limit in bytes, 1 for the canonical solution, eps as a fraction (two halves each; 0/0: exact).
/// Results (in halves again): x; [value (4 halves), upper bound (4), weight (2), work (2)]; then [status (0 optimal, 1 within eps, 2
/// a limit), canonical, 1 if a search was made] as float64.
pub const SOLVE: Kernel = Kernel {
    name: "knapsack",
    what: "Solving a knapsack problem",
    // Bytes for each item.  A list that doubles counts three times what it holds while it grows and twice afterwards.
    //   kept: profits, weights, bounds 32, bounds in use 8, members 4, groups (32) 64, greedy counts 8: 116.  (An item without
    //     weight has no group but its copies fixed, less than that)
    //   set-up: 32, bounds 8, the sorted keys 32, members 4, groups 96
    //   first solutions: kept, and two lists of changes (32) that grow, 96 each: 308
    //   core: kept, the first solution 64, the order by weight 4, counts and x 16; a small table instead: kept, 8, its changes 96
    //   canonical: kept, the first solution 64, x twice 16, the free items (48) 144: 340
    // The result in halves: 8.  An arena, the lists of states and tables hold no more than the memory limit, twice that while a
    // list moves; the changes traced in the core stay for the canonical pass; and there are the holes that moved lists leave: three
    // times.  With eps the scaled items, a piece each, are counted within one more (SCALED in the pack).
    need: |x, len| {
        let (&[_, _, _, _, memory, canonical, _, _, low, high], &[halves, ..]) = (x, len) else { return Need::default() };
        let (n, times) = (halves / 2.0, if low + high > 0.0 { 4.0 } else { 3.0 });
        Need { work: (if canonical != 0.0 { 348.0 } else { 316.0 }) * n + times * memory, largest: 64.0 * n, results: 8.0 * n }
    },
    run: |call| {
        let [c0, c1, w0, w1, memory, canonical, n0, n1, d0, d1] = call.numbers()?;
        let (profits, weights) = (whole(call.u32s(0)?)?, whole(call.u32s(1)?)?);
        let n = profits.len();
        let (most, free) = (call.u32s_or_none(2)?.map(whole).transpose()?, call.u8s_or_none(3)?);
        if most.as_ref().is_some_and(|b| b.len() != n) || free.as_ref().is_some_and(|f| f.len() != n) {
            return Err(HOST);
        }
        let bound = |j: usize| match (&free, &most) {
            (Some(f), _) if f[j] != 0 => Bound::Unbounded,
            (_, Some(b)) => Bound::Finite(b[j]),
            _ => Bound::Finite(1),
        };
        let bounds: Vec<Bound> = (0..n).map(bound).collect();
        drop((most, free));
        let options = Options { canonical: canonical != 0.0, method: Method::Auto, work_limit: joined(w0, w1), memory_limit: memory as u64 };
        let (capacity, eps) = (joined(c0, c1), (joined(n0, n1), joined(d0, d1)));
        let s = if eps.1 == 0 {
            knapsack::solve(&profits, &weights, &bounds, capacity, &options, &mut stop)
        } else {
            knapsack::fptas(&profits, &weights, &bounds, capacity, eps, &options, &mut stop)
        }
        .map_err(code)?;
        drop((profits, weights, bounds));
        let ([v0, v1], [u0, u1]) = (wide(s.value), wide(s.upper_bound));
        let status = match s.status {
            Status::Optimal => 0.0,
            Status::Approximate => 1.0,
            Status::Limit => 2.0,
        };
        call.give(Array::U32(halves(&s.x)), &[2 * n])?;
        call.give(Array::U32(halves(&[v0, v1, u0, u1, s.weight, s.work])), &[12])?;
        call.give_f64s(vec![status, s.canonical as u32 as f64, (s.method != Used::Greedy) as u32 as f64])
    },
};
