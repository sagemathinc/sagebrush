//! The optimum for points on a line with d(i, j) = |x_i - x_j|, by dynamic programming over sorted points.
use crate::num::{limbs, Entry, Span, Sum, Wide};
use crate::{filled_polling, room, sort_polling, Cancel, Clock, Clustering, Error, Status, Values};

/// An optimal k-subset for |x_i - x_j|, computed without rounding the differences. Status `Optimal`.
pub fn line(x: Values, weights: Option<Values>, k: usize, cancel: Cancel) -> Result<Clustering, Error> {
    let mut clock = Clock::new(cancel);
    let n = x.len();
    if n == 0 || weights.is_some_and(|w| w.len() != n) {
        return Err(Error::BadShape);
    }
    if k == 0 || k > n {
        return Err(Error::BadK);
    }
    if u32::try_from(n).is_err() {
        return Err(Error::TooLarge);
    }
    let (w, wspan) = crate::matrix::weights(weights, n, &mut clock)?;
    match x {
        Values::Float(x) => typed(x, &w, wspan, k, false, |a, b| (a + 0.0).total_cmp(&(b + 0.0)), &mut clock),
        Values::Int(x) => typed(x, &w, wspan, k, !matches!(weights, Some(Values::Float(_))), |a, b| a.cmp(b), &mut clock),
    }
}

fn typed<T: Entry>(x: &[T], w: &[(u64, i32)], wspan: Span, k: usize, int: bool, order: impl Fn(&T, &T) -> std::cmp::Ordering, clock: &mut Clock) -> Result<Clustering, Error> {
    let mut span = Span::EMPTY;
    for part in x.chunks(4096) {
        clock.tick(part.len())?;
        for &v in part {
            if !v.finite() {
                return Err(Error::NotFinite);
            }
            span.add(v.magnitude());
        }
    }
    let mut by = room(x.len())?;
    while by.len() < x.len() {
        let more = 4096.min(x.len() - by.len());
        clock.tick(more)?;
        by.extend(by.len()..by.len() + more);
    }
    sort_polling(&mut by, |&a, &b| order(&x[a], &x[b]).then(a.cmp(&b)).is_lt(), clock)?;
    let bits = span.get().1 + 1 + wspan.get().1;
    match limbs(bits, x.len()) {
        2 => solve::<T, i128>(x, w, span, wspan, k, int, &by, clock),
        6 => solve::<T, Wide<6>>(x, w, span, wspan, k, int, &by, clock),
        _ => solve::<T, Wide<68>>(x, w, span, wspan, k, int, &by, clock),
    }
}

fn unit<S: Sum>((m, e): (u64, i32), low: i32) -> S {
    if m == 0 {
        return S::ZERO;
    }
    let z = m.trailing_zeros();
    S::put((m >> z) as u128, (e + z as i32 - low) as u32)
}

/// Sorted points: positions x >= 0 from the first, prefix sums of w and of w x.
struct Sorted<S> {
    x: Vec<S>,
    w: Vec<S>,
    wx: Vec<S>,
}

impl<S: Sum> Sorted<S> {
    /// A weighted median of the points a..b: the first one with at least half of the weight up to it.
    fn median(&self, a: usize, b: usize) -> usize {
        let (from, to) = (self.w[a], self.w[b]);
        let (mut lo, mut hi) = (a, b - 1);
        while lo < hi {
            let mid = (lo + hi) / 2;
            let left = self.w[mid + 1].minus(from);
            if left >= to.minus(from).minus(left) {
                hi = mid;
            } else {
                lo = mid + 1;
            }
        }
        lo
    }
    /// Least cost of serving a..b from one of these points.
    fn cost(&self, a: usize, b: usize) -> S {
        let m = self.median(a, b);
        let left = self.x[m].times(self.w[m].minus(self.w[a])).minus(self.wx[m].minus(self.wx[a]));
        let right = self.wx[b].minus(self.wx[m]).minus(self.x[m].times(self.w[b].minus(self.w[m])));
        left.plus(right)
    }
}

#[allow(clippy::too_many_arguments)]
fn solve<T: Entry, S: Sum>(x: &[T], w: &[(u64, i32)], span: Span, wspan: Span, k: usize, int: bool, by: &[usize], clock: &mut Clock) -> Result<Clustering, Error> {
    let n = x.len();
    let (xlow, wlow) = (span.get().0, wspan.get().0);
    let signed = |v: T| {
        let u: S = unit(v.magnitude(), xlow);
        if v.negative() { S::ZERO.minus(u) } else { u }
    };
    let first = signed(x[by[0]]);
    let mut s = Sorted { x: room::<S>(n)?, w: room::<S>(n + 1)?, wx: room::<S>(n + 1)? };
    let (mut tw, mut twx) = (S::ZERO, S::ZERO);
    s.w.push(tw);
    s.wx.push(twx);
    for &i in by {
        clock.tick(S::COST * S::COST + 8)?;
        let (p, u) = (signed(x[i]).minus(first), unit::<S>(w[i], wlow));
        tw = tw.plus(u);
        twx = twx.plus(u.times(p));
        s.x.push(p);
        s.w.push(tw);
        s.wx.push(twx);
    }
    // best[i]: the cost of the first i points with c medoids; cut[c n + i - 1]: where the last segment starts
    let step = (n.ilog2() as usize + 8) * S::COST + 2 * S::COST * S::COST;
    let mut best = filled_polling(n + 1, S::ZERO, clock)?;
    let mut next = filled_polling(n + 1, S::ZERO, clock)?;
    let mut cut: Vec<u32> = filled_polling(k.checked_mul(n).ok_or(Error::OutOfMemory)?, 0, clock)?;
    for i in 1..=n {
        clock.tick(step)?;
        best[i] = s.cost(0, i);
    }
    let mut todo = room(2 * (usize::BITS as usize) + 2)?;
    for c in 1..k {
        // The first best cut does not decrease with i (SPEC.md), so the middle one halves the search. The larger half waits on the stack.
        todo.push((c + 1, n, c, n - 1));
        while let Some((l, r, lo, hi)) = todo.pop() {
            let i = l + (r - l) / 2;
            let mut top: Option<(S, usize)> = None;
            for j in lo..=hi.min(i - 1) {
                clock.tick(step)?;
                let v = best[j].plus(s.cost(j, i));
                if top.is_none_or(|t| v < t.0) {
                    top = Some((v, j));
                }
            }
            let Some((v, j)) = top else { continue };
            next[i] = v;
            cut[c * n + i - 1] = j as u32;
            if i < r {
                todo.push((i + 1, r, j, hi));
            }
            if i > l {
                todo.push((l, i - 1, lo, j));
            }
        }
        std::mem::swap(&mut best, &mut next);
    }
    let td = best[n];
    // (position, index) of the medoids, by position
    let mut chosen = room(k)?;
    let mut end = n;
    for c in (0..k).rev() {
        let from = if c == 0 { 0 } else { cut[c * n + end - 1] as usize };
        let m = s.median(from, end);
        chosen.push((s.x[m], by[m]));
        end = from;
    }
    chosen.reverse();
    let mut medoids = room(k)?;
    medoids.extend(chosen.iter().map(|c| c.1));
    medoids.sort_unstable();
    // of medoids at the same place the smallest index serves
    let mut places: Vec<(S, usize)> = room(k)?;
    for &(p, i) in &chosen {
        match places.last_mut() {
            Some(l) if l.0 == p => l.1 = l.1.min(i),
            _ => places.push((p, i)),
        }
    }
    let mut labels = filled_polling(n, 0u32, clock)?;
    let mut at = 0;
    for (&p, &i) in s.x.iter().zip(by) {
        clock.tick(8 * S::COST + k.ilog2() as usize)?;
        // places[at] is the last one at or before p, or the first
        while places.get(at + 1).is_some_and(|q| q.0 <= p) {
            at += 1;
        }
        let mut m = places[at];
        if let Some(&q) = places.get(at + 1) {
            if p >= m.0 {
                let (a, b) = (p.minus(m.0), q.0.minus(p));
                if b < a || (a == b && q.1 < m.1) {
                    m = q;
                }
            }
        }
        labels[i] = medoids.binary_search(&m.1).unwrap_or(0) as u32;
    }
    let base = xlow + wlow;
    Ok(Clustering { medoids, labels, td: td.round(base), td_int: if int { td.int(base) } else { None }, status: Status::Optimal, swaps: Vec::new(), swapped: 0, passes: 0 })
}
