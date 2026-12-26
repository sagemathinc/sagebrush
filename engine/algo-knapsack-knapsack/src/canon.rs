//! The lexicographically largest solution among those of optimal value and least weight.
use crate::arena::Arena;
use crate::greedy::Greedy;
use crate::reduce::{pass, sort, split, Reduced};
use crate::{Meter, Stop};

#[derive(Clone, Copy)]
struct State {
    dw: i128,
    cost: u128,
    /// Change of the current item, to break ties.
    copies: i128,
    node: u32,
}

/// An item that some optimal solution may change against the greedy solution.
struct Free {
    item: u32,
    w: u64,
    cost: u128,
    down: u64,
    up: u64,
}

/// `dp`, `dw`: optimal profit and least weight, as differences to the greedy solution.
/// `None` would mean that these are not the values of any solution.
pub(crate) fn canonical(red: &Reduced, gr: &Greedy, brk: usize, dp: i128, dw: i128, meter: &mut Meter) -> Result<Option<Vec<u64>>, Stop> {
    let b = &red.groups[brk];
    let (pb, wb) = (b.p as u128, b.w as u128);
    let (Ok(up), Ok(uw)) = (u128::try_from(dp), u128::try_from(dw)) else { return Ok(None) };
    let Some(total) = up.checked_mul(wb).and_then(|v| (uw * pb).checked_sub(v)) else { return Ok(None) };

    let mut x = red.spread(&gr.count);
    let mut free = Vec::new();
    for (k, grp) in red.groups.iter().enumerate() {
        pass(k, meter)?;
        let cost = (grp.p as u128 * wb).abs_diff(grp.w as u128 * pb);
        let most = total.checked_div(cost).map_or(u64::MAX, |q| q.min(u64::MAX as u128) as u64);
        if most == 0 {
            continue;
        }
        // Equal items fill in index order, so members past the first `u` copies are never used.
        let mut left = grp.u;
        for &j in &red.members[grp.from..grp.to] {
            let cap = red.bound[j as usize].min(left);
            left -= cap;
            let have = x[j as usize];
            let (down, up) = (have.min(most), (cap - have).min(most));
            if down > 0 || up > 0 {
                free.push(Free { item: j, w: grp.w, cost, down, up });
            }
        }
    }
    sort(&mut free, &|a, b| b.item.cmp(&a.item), meter)?;

    // Weight that the items still to come can add or remove.
    let mut more: u128 = free.iter().fold(0, |s, f| s.saturating_add(f.up as u128 * f.w as u128));
    let mut less: u128 = free.iter().fold(0, |s, f| s.saturating_add(f.down as u128 * f.w as u128));
    if more == u128::MAX || less == u128::MAX {
        return Err(Stop::Limit);
    }
    let mut arena = Arena::new();
    let mut list = vec![State { dw: 0, cost: 0, copies: 0, node: 0 }];
    let mut next: Vec<State> = Vec::new();
    let cell = std::mem::size_of::<State>() as u128;
    for f in &free {
        let (own_more, own_less) = (f.up as u128 * f.w as u128, f.down as u128 * f.w as u128);
        more -= own_more;
        less -= own_less;
        for s in &mut list {
            s.copies = 0;
        }
        let (mut downs, mut ups) = (f.down, f.up);
        let moves = split(f.down).map(|m| -(m as i128)).chain(split(f.up).map(|m| m as i128));
        for m in moves {
            if m < 0 {
                downs -= m.unsigned_abs() as u64;
            } else {
                ups -= m as u64;
            }
            // What is left of this item, plus the items to come.
            let can_add = more + ups as u128 * f.w as u128;
            let can_drop = less + downs as u128 * f.w as u128;
            let len = list.len();
            if arena.stale() {
                arena.compact(list.iter_mut().map(|s| &mut s.node), meter)?;
            }
            let lists = (list.capacity().max(len) + next.capacity().max(2 * len)) as u128 * cell;
            meter.memory(lists)?;
            if arena.admit(len, lists, meter).is_err() {
                arena.compact(list.iter_mut().map(|s| &mut s.node), meter)?;
                arena.admit(len, lists, meter)?;
            }
            next.try_reserve_exact(2 * len).map_err(|_| Stop::Limit)?;
            meter.admit(2 * len as u128)?;
            arena.pieces.push((f.item, m));
            let piece = (arena.pieces.len() - 1) as u32;
            let step = m * f.w as i128;
            let price = m.unsigned_abs() * f.cost; // at most `total`
            let fits = |s: &State| {
                s.cost <= total
                    && if s.dw >= dw { (s.dw - dw) as u128 <= can_drop } else { (dw - s.dw) as u128 <= can_add }
            };
            let (mut i, mut j) = (0, 0);
            while i < len || j < len {
                meter.tick(1)?;
                let moved = list.get(j).map(|s| State {
                    dw: s.dw + step,
                    cost: s.cost.saturating_add(price),
                    copies: s.copies + m,
                    node: s.node,
                });
                let old = list.get(i).copied();
                let (mut s, new) = match (old, moved) {
                    (Some(a), Some(c)) => {
                        let first = a.dw < c.dw || (a.dw == c.dw && (a.cost < c.cost || (a.cost == c.cost && a.copies > c.copies)));
                        if first { (a, false) } else { (c, true) }
                    }
                    (Some(a), None) => (a, false),
                    (None, Some(c)) => (c, true),
                    (None, None) => break,
                };
                if new {
                    j += 1;
                } else {
                    i += 1;
                }
                if !fits(&s) {
                    continue;
                }
                // Dominated when an earlier state has at least this profit: cost(t) + (dw - dw(t)) p_b <= cost.
                let beaten = next.last().is_some_and(|t| {
                    ((s.dw - t.dw) as u128).checked_mul(pb).and_then(|v| v.checked_add(t.cost)).is_some_and(|v| v <= s.cost)
                });
                if beaten {
                    continue;
                }
                if new {
                    s.node = arena.push(s.node, piece);
                }
                next.push(s);
            }
            std::mem::swap(&mut list, &mut next);
            next.clear();
        }
    }
    let Some(end) = list.iter().find(|s| s.dw == dw && s.cost == total) else { return Ok(None) };
    for (j, m) in arena.trace(end.node) {
        let c = &mut x[j as usize];
        *c = (*c as i128 + m) as u64;
    }
    Ok(Some(x))
}
