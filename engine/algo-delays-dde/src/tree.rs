//! The points where a low derivative of the solution may jump, and how the lags propagate them.

/// A point where the derivative of order `order` of y may jump (0: y itself).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Break {
    pub t: f64,
    pub order: u8,
}

/// Jumps of a higher order don't lower the order of the method.
pub(crate) const MAX_ORDER: u8 = 3;

#[derive(Debug, Clone, Copy)]
pub(crate) struct Point {
    pub t: f64,
    /// The largest magnitude met while t was computed: its rounding error is a few eps times this.
    pub scale: f64,
    pub order: u8,
    /// Which point's t survives a merge: 2 for t0 and tf, 1 for the user's, 0 for a computed one.
    pub rank: u8,
}

impl Point {
    pub fn new(t: f64, order: u8, rank: u8) -> Point {
        Point { t, scale: t.abs(), order, rank }
    }
}

/// Two times count as one if they differ by at most this many eps times the largest magnitude met on the way to them.
/// Rounding alone can put this much between two values of one time (SPEC.md, "Times that count as one"): 7 between two
/// sums of a start and three lags (6 if they have the same start), 5.5 between t - s and a declared lag, 5 between t0 and a zero of g there. And
/// breaks that are kept apart must leave room for the smallest step, 8.
const SAME: f64 = 8.0;

pub(crate) fn same(s: f64, t: f64, scale: f64) -> bool {
    (s - t).abs() <= SAME * f64::EPSILON * scale
}

pub(crate) fn close(p: &Point, q: &Point) -> bool {
    same(p.t, q.t, p.scale.max(q.scale))
}

/// Why there are no breaks.
#[derive(Debug, PartialEq)]
pub(crate) enum Failed {
    TooMany,
    Cancelled,
}

fn poll(stop: &mut dyn FnMut() -> bool) -> Result<(), Failed> {
    if stop() { Err(Failed::Cancelled) } else { Ok(()) }
}

/// So many points take a few milliseconds.
const RUN: usize = 1 << 15;

/// A stable sort that can be stopped: runs, merged two by two.
fn sort(v: &mut Vec<Point>, stop: &mut dyn FnMut() -> bool) -> Result<(), Failed> {
    let order = |p: &Point, q: &Point| p.t.total_cmp(&q.t).then(p.order.cmp(&q.order)).then(q.rank.cmp(&p.rank));
    for run in v.chunks_mut(RUN) {
        run.sort_by(order);
        poll(stop)?;
    }
    let mut width = RUN;
    while width < v.len() {
        let mut out = Vec::with_capacity(v.len());
        for two in v.chunks(2 * width) {
            let (mut a, mut b) = two.split_at(width.min(two.len()));
            while let (Some(p), Some(q)) = (a.first(), b.first()) {
                if order(q, p).is_lt() {
                    out.push(*q);
                    b = &b[1..];
                } else {
                    out.push(*p);
                    a = &a[1..];
                }
                if out.len() % RUN == 0 {
                    poll(stop)?;
                }
            }
            out.extend_from_slice(a);
            out.extend_from_slice(b);
        }
        *v = out;
        width *= 2;
    }
    Ok(())
}

fn merge(v: &mut Vec<Point>, limit: usize, stop: &mut dyn FnMut() -> bool) -> Result<(), Failed> {
    sort(v, stop)?;
    let mut out: Vec<Point> = Vec::with_capacity(v.len());
    let mut first = f64::NAN; // the smallest t of the group being merged: groups can't grow without end
    for p in v.iter() {
        if let Some(r) = out.last_mut() {
            if close(&Point { t: first, ..*r }, p) {
                if (p.rank, r.order) > (r.rank, p.order) {
                    r.t = p.t;
                }
                r.rank = r.rank.max(p.rank);
                r.order = r.order.min(p.order);
                r.scale = r.scale.max(p.scale);
                continue;
            }
        }
        first = p.t;
        out.push(*p);
        if out.len() % RUN == 0 {
            poll(stop)?;
        }
    }
    *v = out;
    if v.len() > limit { Err(Failed::TooMany) } else { Ok(()) }
}

/// All points up to tf, sorted. `seeds` are the points before t0, t0 itself and the user's points after it.
pub(crate) fn build(seeds: Vec<Point>, lags: &[f64], t0: f64, tf: f64, limit: usize, stop: &mut dyn FnMut() -> bool) -> Result<Vec<Break>, Failed> {
    let end = Point::new(tf, MAX_ORDER, 2);
    let mut all: Vec<Point> = seeds;
    if close(&Point::new(t0, 1, 2), &end) {
        // (the whole run is shorter than what merging can tell apart, and shorter than every lag)
        all.retain(|p| p.t <= t0);
        merge(&mut all, limit, stop)?;
        return Ok(all.iter().map(|p| Break { t: p.t, order: p.order }).collect());
    }
    for p in all.iter_mut() {
        if close(p, &end) {
            (p.t, p.rank) = (tf, 2);
        }
    }
    all.retain(|p| p.t <= tf);
    merge(&mut all, limit, stop)?;
    let mut lags = lags.to_vec();
    lags.sort_by(f64::total_cmp);
    lags.dedup();
    // Sums that coincide count once, so the new points are merged whenever this many have come together.
    let batch = limit.clamp(1 << 10, 1 << 20);
    for q in 0..MAX_ORDER {
        // Everything of order q is known now: only points of a lower order make new ones of order q.
        let from: Vec<Point> = all.iter().filter(|p| p.order == q).copied().collect();
        let mut fresh = Vec::new();
        for p in &from {
            poll(stop)?;
            for &l in &lags {
                let t = p.t + l;
                let mut c = Point { t, scale: p.scale.max(l).max(t.abs()), order: q + 1, rank: 0 };
                if close(&c, &end) {
                    (c.t, c.rank) = (tf, 2);
                }
                // (a point that falls before t0 lies in the history, which is given and not computed)
                if c.t > tf {
                    break;
                }
                if c.t > t0 {
                    fresh.push(c);
                }
            }
            if fresh.len() >= batch {
                all.append(&mut fresh);
                merge(&mut all, limit, stop)?;
            }
        }
        all.append(&mut fresh);
        merge(&mut all, limit, stop)?;
    }
    Ok(all.iter().map(|p| Break { t: p.t, order: p.order }).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_sort_in_runs_is_a_stable_sort() {
        for n in [0, 1, RUN - 1, RUN + 1, 3 * RUN + 7] {
            let mut seed = 1u64;
            let mut next = |k: u64| { seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (seed >> 33) % k };
            // (many equal points, told apart by `scale`)
            let v: Vec<Point> = (0..n).map(|i| Point { t: next(5000) as f64, scale: i as f64, order: next(3) as u8, rank: next(2) as u8 }).collect();
            let (mut a, mut b) = (v.clone(), v);
            sort(&mut a, &mut || false).unwrap();
            b.sort_by(|p, q| p.t.total_cmp(&q.t).then(p.order.cmp(&q.order)).then(q.rank.cmp(&p.rank)));
            assert!(a.iter().map(|p| p.scale).eq(b.iter().map(|p| p.scale)));
        }
    }
}
