//! The greedy solution, the break group, and the first incumbents.
use crate::reduce::{pass, Reduced};
use crate::{Change, Meter, Stop};

pub(crate) struct Greedy {
    pub count: Vec<u64>,
    pub profit: u128,
    pub weight: u64,
    /// First group that does not fit entirely; `None` when all do.
    pub brk: Option<usize>,
}

impl Greedy {
    pub fn new(red: &Reduced, meter: &mut Meter) -> Result<Self, Stop> {
        let mut count = vec![0; red.groups.len()];
        let mut room = red.cap;
        let mut profit = 0u128;
        let mut brk = None;
        for (i, g) in red.groups.iter().enumerate() {
            pass(i, meter)?;
            let t = g.u.min(room / g.w);
            count[i] = t;
            room -= t * g.w;
            profit += t as u128 * g.p as u128;
            if t < g.u {
                brk = Some(i);
                break;
            }
        }
        Ok(Greedy { count, profit, weight: red.cap - room, brk })
    }
    /// The Dantzig bound as a difference to the greedy profit; below 2^64.
    pub fn gap(&self, red: &Reduced, brk: usize) -> i128 {
        let g = &red.groups[brk];
        ((red.cap - self.weight) as u128 * g.p as u128 / g.w as u128) as i128
    }
}

fn better(a: &Change, b: &Change) -> bool {
    a.dp > b.dp || (a.dp == b.dp && a.dw < b.dw)
}

/// The best of some solutions close to the greedy one, and of the break group alone. Its value is at least half the optimum.
pub(crate) fn heuristics(red: &Reduced, gr: &Greedy, brk: usize, meter: &mut Meter) -> Result<Change, Stop> {
    let gs = &red.groups;
    let rem = red.cap - gr.weight;
    let b = &gs[brk];
    let mut best = Change { dp: 0, dw: 0, delta: Vec::new() };
    let mut offer = |c: Change| {
        if better(&c, &best) {
            best = c;
        }
    };

    // Fill up in ratio order, and with one group only.
    let mut fill = Change { dp: 0, dw: 0, delta: Vec::new() };
    let mut room = rem;
    let mut one = (0i128, 0i128, 0u32, 0i128);
    for (i, g) in gs.iter().enumerate().skip(brk) {
        pass(i, meter)?;
        if g.w > rem {
            continue;
        }
        let free = g.u - gr.count[i];
        let t = free.min(room / g.w);
        if t > 0 {
            room -= t * g.w;
            fill.dp += t as i128 * g.p as i128;
            fill.dw += t as i128 * g.w as i128;
            fill.delta.push((i as u32, t as i128));
        }
        let t = free.min(rem / g.w) as i128;
        let (dp, dw) = (t * g.p as i128, t * g.w as i128);
        if dp > one.0 || (dp == one.0 && dw < one.1) {
            one = (dp, dw, i as u32, t);
        }
    }
    offer(fill);
    offer(Change { dp: one.0, dw: one.1, delta: vec![(one.2, one.3)] });

    // One more copy of the break group for some copies of one other group.
    let need = b.w - rem;
    let mut swap: Option<(i128, i128, u32, i128)> = None;
    for (i, g) in gs.iter().enumerate().take(brk) {
        pass(i, meter)?;
        let t = need.div_ceil(g.w);
        if t > gr.count[i] || t as u128 * g.p as u128 >= b.p as u128 {
            continue;
        }
        let dp = b.p as i128 - t as i128 * g.p as i128;
        let dw = b.w as i128 - t as i128 * g.w as i128;
        if swap.is_none_or(|s| dp > s.0 || (dp == s.0 && dw < s.1)) {
            swap = Some((dp, dw, i as u32, t as i128));
        }
    }
    if let Some((dp, dw, i, t)) = swap {
        offer(Change { dp, dw, delta: vec![(i, -t), (brk as u32, 1)] });
    }

    // The break group alone. Only of interest when one copy beats the greedy solution.
    if b.p as u128 > gr.profit {
        let all = b.u.min(red.cap / b.w);
        let mut delta: Vec<(u32, i128)> =
            (0..brk).filter(|&i| gr.count[i] > 0).map(|i| (i as u32, -(gr.count[i] as i128))).collect();
        delta.push((brk as u32, all as i128 - gr.count[brk] as i128));
        let dp = (all as u128 * b.p as u128 - gr.profit) as i128;
        offer(Change { dp, dw: all as i128 * b.w as i128 - gr.weight as i128, delta });
    }
    Ok(best)
}
