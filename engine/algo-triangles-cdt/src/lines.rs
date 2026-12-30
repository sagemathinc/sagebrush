//! Joins collinear constraints that overlap or touch into runs.

use crate::pred::{cross, orient, Coord, Pt};
use crate::{sort_by, Stop, Ticker, FAST, SLOW};
use std::cmp::Ordering;

/// A maximal segment (a < b, vertex ranks) with the list of its constraints is given by `run_of`.
pub(crate) struct Joined {
    pub runs: Vec<(u32, u32)>,
    /// For each input segment, its run.
    pub run_of: Vec<u32>,
}

/// `segs`: pairs (a, b) of ranks in lexicographic order, a < b.
pub(crate) fn join<C: Coord>(pts: &[Pt<C>], segs: &[(u32, u32)], tick: &mut Ticker) -> Result<Joined, Stop> {
    let p = |i: u32| pts[i as usize];
    // All directions a -> b lie in a half-open half-plane, so the sign of the cross product orders them; for
    // equal directions the side of the first line orders the parallel lines. Exact, hence a total order.
    let line = |s: &(u32, u32), t: &(u32, u32)| -> Ordering {
        if s == t {
            return Ordering::Equal;
        }
        cross(p(t.0), p(t.1), p(s.0), p(s.1)).cmp(&0).then_with(|| orient(p(t.0), p(t.1), p(s.0)).cmp(&0))
    };
    let mut order: Vec<u32> = (0..segs.len() as u32).collect();
    sort_by(&mut order, SLOW, tick, |&i, &j| {
        let (s, t) = (&segs[i as usize], &segs[j as usize]);
        line(s, t).then_with(|| s.cmp(t))
    })?;
    let mut found: Vec<(u32, u32)> = Vec::new();
    let mut run_of = vec![0u32; segs.len()];
    let mut prev: Option<(u32, u32)> = None;
    for &i in &order {
        tick.tick()?;
        let s = segs[i as usize];
        let same = matches!(prev, Some(q) if line(&q, &s) == Ordering::Equal);
        match found.last_mut() {
            Some(r) if same && s.0 <= r.1 => r.1 = r.1.max(s.1),
            _ => found.push(s),
        }
        run_of[i as usize] = found.len() as u32 - 1;
        prev = Some(s);
    }
    // number the runs by their ends
    let mut by_end: Vec<u32> = (0..found.len() as u32).collect();
    sort_by(&mut by_end, FAST, tick, |&q, &r| found[q as usize].cmp(&found[r as usize]))?;
    let mut rename = vec![0u32; found.len()];
    for (new, &old) in by_end.iter().enumerate() {
        tick.tick()?;
        rename[old as usize] = new as u32;
    }
    for r in run_of.iter_mut() {
        tick.tick()?;
        *r = rename[*r as usize];
    }
    Ok(Joined { runs: by_end.iter().map(|&r| found[r as usize]).collect(), run_of })
}
