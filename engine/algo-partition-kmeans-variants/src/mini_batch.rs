//! Mini-batch k-means with given batches and replacements.
use crate::data::{distance, label_all, largest, mean_variance, restore, shape, shift_for, size, times, Finder, Weights};
use crate::num::{add_row, by_piece, copy, filled, scaled, Meter, Sum, PIECE};
use crate::{Error, Points, MAX_SQUARES};

/// Batch t has the rows `rows[ends[t - 1]..ends[t]]` (from 0 for the first); a row may come more than once.
#[derive(Clone, Copy, Debug)]
pub struct Batches<'a> {
    pub rows: &'a [u32],
    pub ends: &'a [usize],
    /// For each batch min(k, half its length) different positions in the batch, one batch after the other: the rows there replace light centres.
    /// Empty if `reassignment_ratio` is 0.
    pub picks: &'a [u32],
}

/// How many `picks` a batch of this length needs.
pub fn picks_needed(k: usize, length: usize) -> usize {
    k.min(length / 2)
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MiniBatchOptions {
    /// Relative to the mean variance of the columns; 0: this rule is off.
    pub tol: f64,
    /// Stop after so many steps in a row without a new least smoothed inertia.
    pub max_no_improvement: Option<u32>,
    /// Centres lighter than this part of the heaviest are replaced; 0: never.
    pub reassignment_ratio: f64,
    /// Otherwise the steps take every row of a batch with weight 1, as for batches that were drawn by weight.
    pub weighted_steps: bool,
}

impl Default for MiniBatchOptions {
    fn default() -> Self {
        MiniBatchOptions { tol: 0.0, max_no_improvement: Some(10), reassignment_ratio: 0.01, weighted_steps: true }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MiniBatchStop {
    /// All batches were used.
    Batches,
    Tolerance,
    NoImprovement,
}

#[derive(Clone, Debug, PartialEq)]
pub struct MiniBatch {
    /// k rows.
    pub centers: Vec<f64>,
    /// The running weight of each centre.
    pub counts: Vec<f64>,
    /// The nearest centre of every point.
    pub labels: Vec<u32>,
    pub inertia: f64,
    pub steps: usize,
    pub stop: MiniBatchStop,
    /// The smoothed mean inertia of the batches; none before the second step.
    pub smoothed: Option<f64>,
    /// How many times a centre was replaced.
    pub replaced: u64,
    /// The rows gone by since the last test for light centres, for `mini_batch_from`; below 10 k.
    pub since: usize,
}

fn check_batches(b: &Batches, n: usize, k: usize, replace: bool, meter: &mut Meter) -> Result<(), Error> {
    let (mut from, mut needed, mut longest) = (0, 0usize, 0);
    for part in b.ends.chunks(1 << 16) {
        for &to in part {
            if to > b.rows.len() || to < from {
                return Err(Error::Shape);
            }
            if to == from {
                return Err(Error::EmptyBatch);
            }
            longest = longest.max(to - from);
            needed = needed.saturating_add(if replace { picks_needed(k, to - from) } else { 0 });
            from = to;
        }
        meter.add(part.len())?;
    }
    if from != b.rows.len() {
        return Err(Error::Shape);
    }
    for part in b.rows.chunks(1 << 16) {
        if part.iter().any(|i| *i as usize >= n) {
            return Err(Error::BadIndex);
        }
        meter.add(part.len())?;
    }
    if b.picks.len() != needed {
        return Err(Error::BadPick);
    }
    if replace {
        // the last batch that picked this position
        let mut seen = filled(0usize, longest, meter)?;
        let (mut from, mut at) = (0, 0);
        for (t, &to) in b.ends.iter().enumerate() {
            let count = picks_needed(k, to - from);
            for part in b.picks[at..at + count].chunks(1 << 16) {
                for &p in part {
                    if p as usize >= to - from || std::mem::replace(&mut seen[p as usize], t + 1) == t + 1 {
                        return Err(Error::BadPick);
                    }
                }
                meter.add(part.len() + 1)?;
            }
            meter.add(1)?;
            (from, at) = (to, at + count);
        }
    }
    Ok(())
}

/// Up to so many light centres are sorted out by one call of the standard library, which doesn't poll.
const AT_ONCE: usize = 1 << 18;

/// Leaves the `room` lightest of the centres, which come in the order of their index; of equal ones the first.
fn lightest(light: &mut Vec<(f64, u32)>, room: usize, at_once: usize, meter: &mut Meter) -> Result<(), Error> {
    if light.len() <= room {
        return Ok(());
    }
    if room > 0 && light.len() <= at_once {
        light.select_nth_unstable_by(room - 1, |a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
    } else if room > 0 {
        // The weight of the last one to stay, by halving the range of its bits, which are in the order of the weights since none is negative.
        let mut below = |bar: u64| -> Result<usize, Error> {
            let mut count = 0;
            for part in light.chunks(PIECE) {
                count += part.iter().filter(|l| l.0.to_bits() < bar).count();
                meter.add(part.len())?;
            }
            Ok(count)
        };
        let (mut lo, mut hi) = (0, f64::INFINITY.to_bits());
        while hi - lo > 1 {
            let mid = lo + (hi - lo) / 2;
            if below(mid)? < room { lo = mid } else { hi = mid }
        }
        let mut equal = room - below(lo)?;
        let mut at = 0;
        for i in 0..light.len() {
            let bits = light[i].0.to_bits();
            if bits < lo || bits == lo && equal > 0 {
                equal -= usize::from(bits == lo);
                light[at] = light[i];
                at += 1;
            }
            meter.add(1)?;
        }
    }
    light.truncate(room);
    Ok(())
}

/// The sums behind the centres.
struct State {
    d: usize,
    centers: Vec<f64>,
    /// sum of w x since the start of each centre, its start included with the weight it had
    sums: Vec<Sum>,
    weights: Vec<Sum>,
}

/// From the k centres in `start`, with the weights `counts` (none: 0). `cancel` returning true stops the work.
#[allow(clippy::too_many_arguments)]
pub fn mini_batch(
    points: &Points,
    sample_weights: Option<&[f64]>,
    start: &[f64],
    counts: Option<&[f64]>,
    k: usize,
    batches: &Batches,
    options: &MiniBatchOptions,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<MiniBatch, Error> {
    mini_batch_from(points, sample_weights, start, counts, 0, k, batches, options, cancel)
}

/// The same, going on from an earlier result with its centres, `counts` and `since`: the light centres are tested for, and
/// replaced, as without the break. The stop rules begin anew.
#[allow(clippy::too_many_arguments)]
pub fn mini_batch_from(
    points: &Points,
    sample_weights: Option<&[f64]>,
    start: &[f64],
    counts: Option<&[f64]>,
    since: usize,
    k: usize,
    batches: &Batches,
    options: &MiniBatchOptions,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<MiniBatch, Error> {
    shape(points, k)?;
    let (n, d) = (points.rows, points.columns);
    let o = options;
    if !(o.tol >= 0.0 && o.tol.is_finite() && (0.0..=1.0).contains(&o.reassignment_ratio)) {
        return Err(Error::BadOption);
    }
    if k.checked_mul(d) != Some(start.len()) || sample_weights.is_some_and(|w| w.len() != n) || counts.is_some_and(|c| c.len() != k) {
        return Err(Error::Shape);
    }
    size(points)?;
    if batches.rows.len() as u128 * d as u128 > MAX_SQUARES {
        return Err(Error::TooLarge);
    }
    let meter = &mut Meter::new(cancel)?;
    let replace = o.reassignment_ratio > 0.0;
    check_batches(batches, n, k, replace, meter)?;
    let top = largest(points.values, meter)?.max(largest(start, meter)?);
    let shift = shift_for(top);
    let top = scaled(top, -shift);
    let x = times(points.values, -shift, meter)?;
    let mut centers = filled(0f64, start.len(), meter)?;
    for (a, b) in centers.chunks_mut(1 << 16).zip(start.chunks(1 << 16)) {
        a.iter_mut().zip(b).for_each(|(a, b)| *a = scaled(*b, -shift));
        meter.add(4 * a.len())?;
    }
    let mut before = filled(0f64, k, meter)?;
    if let Some(c) = counts {
        copy(&mut before, c, meter)?;
    }
    let all = Weights::new(sample_weights, if o.weighted_steps { Some(&mut before) } else { None }, top, meter)?;
    let ones = if o.weighted_steps { None } else { Some(Weights::new(None, Some(&mut before), top, meter)?) };
    let w = ones.as_ref().unwrap_or(&all);
    let limit = if o.tol > 0.0 { o.tol * mean_variance(&x, d, meter)? } else { 0.0 };

    let mut s = State { d, sums: filled(Sum::default(), k * d, meter)?, weights: filled(Sum::default(), k, meter)?, centers };
    for (j, &c) in before.iter().enumerate() {
        s.weights[j].add(c);
        let (sums, row) = (&mut s.sums[j * d..(j + 1) * d], &s.centers[j * d..(j + 1) * d]);
        by_piece(d, meter, |r| sums[r.clone()].iter_mut().zip(&row[r]).for_each(|(s, x)| *s = Sum::product(*x, c)))?;
        meter.add(d)?;
    }
    let mut touched = filled(false, k, meter)?;
    let mut old = filled(0f64, if o.tol > 0.0 { k * d } else { 0 }, meter)?;
    let (mut from, mut pick) = (0, 0);
    let (mut since, mut replaced) = (since, 0u64);
    let (mut smoothed, mut least, mut idle) = (None::<f64>, None::<f64>, 0u32);
    let (mut steps, mut stop) = (0, MiniBatchStop::Batches);
    for &to in batches.ends {
        let rows = &batches.rows[from..to];
        let picks = if replace { &batches.picks[pick..pick + picks_needed(k, rows.len())] } else { &[] };
        (from, pick) = (to, pick + picks.len());
        steps += 1;
        since = since.saturating_add(rows.len());
        let mut test = since >= k.saturating_mul(10);
        if !test {
            for part in s.weights.chunks(1 << 16) {
                test |= part.iter().any(|w| w.value() == 0.0);
                meter.add(part.len())?;
            }
        }
        if test {
            since = 0;
        }
        let inertia = s.absorb(&x, w, rows, &mut touched, meter)? / rows.len() as f64;
        if o.tol > 0.0 {
            copy(&mut old, &s.centers, meter)?;
        }
        s.update(&mut touched, meter)?;
        if test && replace {
            replaced += s.replace(&x, rows, picks, o.reassignment_ratio, meter)?;
        }
        if steps == 1 {
            continue;
        }
        let part = (2.0 * rows.len() as f64 / (n as f64 + 1.0)).min(1.0);
        let e = smoothed.map_or(inertia, |e| e * (1.0 - part) + inertia * part);
        smoothed = Some(e);
        if o.tol > 0.0 {
            let mut moved = Sum::default();
            for (a, b) in s.centers.chunks_exact(d).zip(old.chunks_exact(d)) {
                moved.add(distance(a, b, meter)?);
                meter.add(d)?;
            }
            if moved.value() <= limit {
                stop = MiniBatchStop::Tolerance;
                break;
            }
        }
        if least.is_none_or(|l| e < l) {
            (least, idle) = (Some(e), 0);
        } else {
            idle = idle.saturating_add(1);
        }
        if o.max_no_improvement.is_some_and(|m| idle >= m) {
            stop = MiniBatchStop::NoImprovement;
            break;
        }
    }
    let (labels, inertia) = label_all(&x, d, &all, &s.centers, meter)?;
    let mut out = s.centers;
    restore(&mut out, shift, meter)?;
    for (b, c) in before.iter_mut().zip(&s.weights) {
        *b = scaled(c.value(), w.shift);
        meter.add(1)?;
    }
    let smoothed = smoothed.map(|e| w.inertia(e, shift));
    Ok(MiniBatch { centers: out, counts: before, labels, inertia: all.inertia(inertia, shift), steps, stop, smoothed, replaced, since })
}

impl State {
    /// Labels the rows by the present centres and adds them to the sums; returns the sum of w D.
    fn absorb(&mut self, x: &[f64], w: &Weights, rows: &[u32], touched: &mut [bool], meter: &mut Meter) -> Result<f64, Error> {
        let d = self.d;
        let find = Finder::new(&self.centers, d, meter)?;
        let mut inertia = Sum::default();
        for &i in rows {
            let i = i as usize;
            let row = &x[i * d..(i + 1) * d];
            let (j, t) = find.nearest(row, meter)?;
            let (j, wi) = (j as usize, w.at(i));
            inertia.add(w.for_square(i) * t);
            if wi > 0.0 {
                touched[j] = true;
                self.weights[j].add(wi);
                add_row(&mut self.sums[j * d..(j + 1) * d], row, wi, meter)?;
            }
            meter.add(d)?;
        }
        Ok(inertia.value())
    }
    /// New centres where something was added.
    fn update(&mut self, touched: &mut [bool], meter: &mut Meter) -> Result<(), Error> {
        let d = self.d;
        for (j, t) in touched.iter_mut().enumerate() {
            if std::mem::take(t) {
                let w = self.weights[j];
                let (row, sums) = (&mut self.centers[j * d..(j + 1) * d], &self.sums[j * d..(j + 1) * d]);
                by_piece(d, meter, |r| row[r.clone()].iter_mut().zip(&sums[r]).for_each(|(c, s)| *c = s.over(w)))?;
                meter.add(2 * d)?;
            }
            meter.add(1)?;
        }
        Ok(())
    }
    /// Replaces the centres whose weight is below `ratio` times the largest; the picks give the rows, in the order of the centres.
    fn replace(&mut self, x: &[f64], rows: &[u32], picks: &[u32], ratio: f64, meter: &mut Meter) -> Result<u64, Error> {
        let k = self.weights.len();
        let mut heaviest = 0f64;
        for part in self.weights.chunks(1 << 16) {
            heaviest = part.iter().fold(heaviest, |m, w| m.max(w.value()));
            meter.add(part.len())?;
        }
        let bar = ratio * heaviest;
        let mut light: Vec<(f64, u32)> = Vec::new();
        light.try_reserve_exact(k).map_err(|_| Error::OutOfMemory)?;
        for (j, w) in self.weights.iter().enumerate() {
            if w.value() < bar {
                light.push((w.value(), j as u32));
            }
            meter.add(1)?;
        }
        let room = rows.len() / 2;
        lightest(&mut light, room, AT_ONCE, meter)?;
        if light.is_empty() {
            return Ok(0);
        }
        let mut taken = filled(false, k, meter)?;
        for part in light.chunks(PIECE) {
            part.iter().for_each(|l| taken[l.1 as usize] = true);
            meter.add(part.len())?;
        }
        let mut kept = f64::INFINITY;
        for (w, t) in self.weights.chunks(PIECE).zip(taken.chunks(PIECE)) {
            kept = w.iter().zip(t).filter(|(_, t)| !**t).fold(kept, |m, (w, _)| m.min(w.value()));
            meter.add(t.len())?;
        }
        let d = self.d;
        let mut picks = picks.iter();
        for (j, _) in taken.iter().enumerate().filter(|(_, t)| **t) {
            let Some(p) = picks.next() else { break };
            let i = rows[*p as usize] as usize;
            let row = &x[i * d..(i + 1) * d];
            let (center, sums) = (&mut self.centers[j * d..(j + 1) * d], &mut self.sums[j * d..(j + 1) * d]);
            by_piece(d, meter, |r| {
                center[r.clone()].copy_from_slice(&row[r.clone()]);
                sums[r.clone()].iter_mut().zip(&row[r]).for_each(|(s, x)| *s = Sum::product(*x, kept));
            })?;
            self.weights[j] = Sum::default();
            self.weights[j].add(kept);
            meter.add(3 * d)?;
        }
        Ok(light.len() as u64)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The way for many centres leaves the same ones as the way for few.
    #[test]
    fn lightest_both_ways() {
        let mut z = 7u64;
        let mut next = |n: u64| {
            z = z.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (z >> 33) % n
        };
        for _ in 0..2000 {
            let n = 1 + next(40) as u32;
            let kinds = 1 + next(50);
            let light: Vec<(f64, u32)> = (0..n).map(|j| (next(kinds) as f64 * [1.0, 1e-310, 1e300][next(3) as usize], j)).collect();
            let room = next(n as u64 + 3) as usize;
            let run = |at_once| {
                let mut l = light.clone();
                lightest(&mut l, room, at_once, &mut Meter::new(&mut || false).unwrap()).unwrap();
                l.sort_by_key(|l| l.1);
                l
            };
            assert_eq!(run(usize::MAX), run(0), "{light:?} {room}");
            assert_eq!(run(0).len(), room.min(n as usize));
        }
    }
}
