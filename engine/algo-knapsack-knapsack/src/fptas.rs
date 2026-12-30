//! Fully polynomial approximation by scaled profits.
use crate::greedy::{heuristics, Greedy};
use crate::reduce::{poll, reduce, split, stopped};
use crate::{add, finish, solve_reduced, Bound, Error, Meter, Options, Solution, Status, Used};

/// Bytes that the scaled problem takes for each piece, beside its tables and lists: its item, and all that the reduction, the
/// first solutions and the core keep of it.
const SCALED: u128 = 512;

/// `a * b` as (high 64 bits, low 128 bits).
fn wide(a: u128, b: u64) -> (u128, u128) {
    let low = (a & u64::MAX as u128) * b as u128;
    let high = (a >> 64) * b as u128 + (low >> 64);
    (high >> 64, (high << 64) | (low & u64::MAX as u128))
}

/// `value >= (1 - num/den) * upper`.
fn good(value: u128, upper: u128, num: u64, den: u64) -> bool {
    wide(value, den) >= wide(upper, den - num)
}

/// A solution of value at least `(1 - num/den)` times the optimum, for `0 < num < den`.
///
/// `options.canonical` is ignored; `options.method` is the method for the scaled problem.
pub fn fptas(
    profits: &[u64],
    weights: &[u64],
    bounds: &[Bound],
    capacity: u64,
    (num, den): (u64, u64),
    options: &Options,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Solution, Error> {
    if profits.len() != weights.len() || profits.len() != bounds.len() {
        return Err(Error::Length);
    }
    if profits.len() > crate::MAX_ITEMS {
        return Err(Error::TooManyItems);
    }
    if num == 0 || num >= den {
        return Err(Error::Epsilon);
    }
    let options = Options { canonical: false, ..*options };
    let mut meter = Meter::new(&options, cancel);
    let red = reduce(profits, weights, bounds, capacity, false, &mut meter)?;
    let gr = Greedy::new(&red, &mut meter).map_err(stopped)?;
    let Some(brk) = gr.brk else { return solve_reduced(red, &options, &mut meter) };
    poll(&mut meter)?;
    let start = heuristics(&red, &gr, brk, &mut meter).map_err(stopped)?;
    poll(&mut meter)?;
    let z = add(gr.profit, start.dp);
    let dantzig = add(gr.profit, gr.gap(&red, brk));
    let mut count = gr.count.clone();
    for &(g, d) in &start.delta {
        count[g as usize] = (count[g as usize] as i128 + d) as u64;
    }
    let start_weight = (gr.weight as i128 + start.dw) as u64;
    if good(z, dantzig, num, den) {
        let status = if z == dantzig { Status::Optimal } else { Status::Approximate };
        let x = red.spread(&count);
        return finish(&red, x, z, start_weight, status, dantzig, false, Used::Greedy, &meter);
    }

    // eps' = a / d <= eps with d <= 2^32, then K = floor(eps' z / N).
    let (a, d) = if den > 1 << 32 { (((num as u128) << 32) / den as u128, 1u128 << 32) } else { (num as u128, den as u128) };
    let pieces = red.piece_count() as u128;
    let k = (z / d * a + z % d * a / d) / pieces;
    if k <= 1 {
        return solve_reduced(red, &options, &mut meter);
    }
    let limited = |meter: &Meter| {
        finish(&red, red.spread(&count), z, start_weight, Status::Limit, dantzig, false, Used::Greedy, meter)
    };
    if meter.memory(pieces * SCALED).is_err() {
        return limited(&meter);
    }
    let mut from = Vec::new();
    let (mut p, mut w) = (Vec::new(), Vec::new());
    for (g, grp) in red.groups.iter().enumerate() {
        for m in split(grp.u) {
            // At most (2N/eps' + 1) and so below 2^64.
            let Ok(q) = u64::try_from(m as u128 * grp.p as u128 / k) else { return limited(&meter) };
            from.push((g, m));
            p.push(q);
            w.push(m * grp.w);
        }
    }
    let ones = vec![Bound::Finite(1); p.len()];
    let scaled = reduce(&p, &w, &ones, red.cap, false, &mut meter)?;
    let inner = solve_reduced(scaled, &options, &mut meter)?;
    let mut have = vec![0u64; red.groups.len()];
    for (&(g, m), &t) in from.iter().zip(&inner.x) {
        have[g] += m * t;
    }
    let mut value: u128 = have.iter().zip(&red.groups).map(|(&c, g)| c as u128 * g.p as u128).sum();
    let mut weight = inner.weight;
    // Every piece loses at most K - 1.
    let upper = inner.upper_bound.saturating_mul(k).saturating_add(pieces * (k - 1)).min(dantzig);
    if z > value {
        value = z;
        weight = start_weight;
        have = count;
    }
    let status = if value == upper {
        Status::Optimal
    } else if inner.status == Status::Optimal || good(value, upper, num, den) {
        Status::Approximate
    } else {
        Status::Limit
    };
    finish(&red, red.spread(&have), value, weight, status, upper, false, inner.method, &meter)
}
