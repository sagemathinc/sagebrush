//! Average linkage on 1 - M with exact comparisons (the generic algorithm with stored nearest neighbours).

use crate::consensus::at;
use crate::data::compact;
use crate::{filled, poll, Cancel, ConsensusMatrix, Error};
use std::cmp::Ordering;

/// 1 - M is kept as a multiple of 1/unit, unit <= 2^38, or less for more than 16383 items: two clusters have at most
/// n^2/4 pairs between them, and the sum over these must fit in 64 bits.
fn max_unit(n: usize) -> u64 {
    let n = n as u64;
    (1 << 38).min(u64::MAX / (n / 2 * n.div_ceil(2)).max(1))
}

/// The least common multiple of the denominators of M in lowest terms, if it is at most `most`.
fn common_denominator(m: &ConsensusMatrix, most: u64, cancel: Cancel) -> Result<Option<u64>, Error> {
    let mut unit = 1u64;
    for (c, (t, s)) in m.pairs().enumerate() {
        if c % (1 << 20) == 0 {
            poll(cancel)?;
        }
        let (t, s) = (t as u64, s as u64);
        // unit is a multiple of the reduced denominator exactly when s divides unit * t.
        if s > 0 && unit % s * t % s != 0 {
            let den = s / gcd(s, t);
            match (unit / gcd(unit, den)).checked_mul(den) {
                Some(u) if u <= most => unit = u,
                _ => return Ok(None),
            }
        }
    }
    Ok(Some(unit))
}

fn gcd(mut a: u64, mut b: u64) -> u64 {
    while b > 0 {
        (a, b) = (b, a % b);
    }
    a
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Merge {
    /// Smallest items of the two clusters, a < b.
    pub a: usize,
    pub b: usize,
    /// Mean of 1 - M between them; `None` without a defined pair.
    pub height: Option<f64>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Partition {
    /// 0..k, numbered by first appearance.
    pub labels: Vec<u32>,
    pub merges: Vec<Merge>,
    pub undefined_merges: usize,
    /// Whether 1 - M was used without rounding (then ties are exact ties).
    pub exact: bool,
}

/// Sum and number of the defined dissimilarities between two clusters.
#[derive(Clone, Copy)]
struct Link {
    sum: u64,
    count: u32,
}

/// Order by mean; no defined pair is larger than everything.
fn order(a: Link, b: Link) -> Ordering {
    match (a.count, b.count) {
        (0, 0) => Ordering::Equal,
        (0, _) => Ordering::Greater,
        (_, 0) => Ordering::Less,
        _ => (a.sum as u128 * b.count as u128).cmp(&(b.sum as u128 * a.count as u128)),
    }
}

/// Merges until k clusters are left.
pub fn average_linkage(m: &ConsensusMatrix, k: usize, cancel: Cancel) -> Result<Partition, Error> {
    let n = m.items();
    if k == 0 || k > n {
        return Err(Error::BadParameter("k must be 1..=n"));
    }
    let pairs = n * (n - 1) / 2;
    let most = max_unit(n);
    let exact = common_denominator(m, most, cancel)?;
    let unit = exact.unwrap_or(most);
    let mut sum = Vec::new();
    let mut count = Vec::new();
    sum.try_reserve_exact(pairs).map_err(|_| Error::TooLarge("linkage"))?;
    count.try_reserve_exact(pairs).map_err(|_| Error::TooLarge("linkage"))?;
    for (c, (t, s)) in m.pairs().enumerate() {
        if c % (1 << 20) == 0 {
            poll(cancel)?;
        }
        let (d, s) = ((s - t) as u64, s as u64);
        // Rounded to nearest, halves up.
        sum.push(match s {
            0 => 0,
            1..=0xffff => (2 * d * unit + s) / (2 * s),
            _ => ((2 * d as u128 * unit as u128 + s as u128) / (2 * s as u128)) as u64,
        });
        count.push(u32::from(s > 0));
    }
    let link = |sum: &[u64], count: &[u32], i: usize, j: usize| {
        let c = at(n, i.min(j), i.max(j));
        Link { sum: sum[c], count: count[c] }
    };
    // Active clusters by smallest item, increasing; for each its best partner with a larger name.
    let mut active: Vec<usize> = (0..n).collect();
    let mut near = filled(n, (usize::MAX, Link { sum: 0, count: 0 }), "linkage")?;
    let search = |sum: &[u64], count: &[u32], i: usize, later: &[usize]| {
        let mut best = (usize::MAX, Link { sum: 0, count: 0 });
        for &j in later {
            let l = link(sum, count, i, j);
            if best.0 == usize::MAX || order(l, best.1) == Ordering::Less {
                best = (j, l);
            }
        }
        best
    };
    for (pos, &i) in active.iter().enumerate() {
        poll(cancel)?;
        near[i] = search(&sum, &count, i, &active[pos + 1..]);
    }
    let mut owner: Vec<usize> = (0..n).collect();
    let mut merges = Vec::new();
    let mut undefined_merges = 0;
    while active.len() > k {
        poll(cancel)?;
        // The last active cluster has no later partner.
        let mut i = active[0];
        for &r in &active[1..active.len() - 1] {
            if order(near[r].1, near[i].1) == Ordering::Less {
                i = r;
            }
        }
        let (j, l) = near[i];
        let height = (l.count > 0).then(|| l.sum as f64 / l.count as f64 / unit as f64);
        undefined_merges += usize::from(height.is_none());
        merges.push(Merge { a: i, b: j, height });
        owner[j] = i;
        active.retain(|&r| r != j);
        for (pos, &r) in active.iter().enumerate() {
            if r % 64 == 0 {
                poll(cancel)?;
            }
            if r != i {
                let (c, d) = (at(n, r.min(i), r.max(i)), at(n, r.min(j), r.max(j)));
                sum[c] += sum[d];
                count[c] += count[d];
            }
            if r < i {
                let new = link(&sum, &count, r, i);
                let (old, was) = near[r];
                let cmp = order(new, was);
                if cmp == Ordering::Less || (cmp == Ordering::Equal && i <= old) {
                    near[r] = (i, new);
                } else if old == i || old == j {
                    near[r] = search(&sum, &count, r, &active[pos + 1..]);
                }
            } else if r > i && r < j && near[r].0 == j {
                near[r] = search(&sum, &count, r, &active[pos + 1..]);
            }
        }
        if let Some(pos) = active.iter().position(|&r| r == i) {
            near[i] = search(&sum, &count, i, &active[pos + 1..]);
        }
    }
    let mut labels = filled(n, 0u32, "linkage")?;
    for i in 0..n {
        // Names only decrease, so the owner's label is final.
        labels[i] = if owner[i] == i { i as u32 } else { labels[owner[i]] };
    }
    Ok(Partition { labels: compact(&labels)?.0, merges, undefined_merges, exact: exact.is_some() })
}

#[cfg(test)]
mod tests {
    use super::max_unit;

    #[test]
    fn the_unit_leaves_room_for_every_sum() {
        for n in [1usize, 2, 3, 5000, 16383, 16384, 23170, 46340, 1 << 20] {
            let pairs = (n / 2 * n.div_ceil(2)).max(1) as u128;
            assert!(max_unit(n) as u128 * pairs <= u64::MAX as u128, "{n}");
        }
        assert_eq!((max_unit(5000), max_unit(16383)), (1 << 38, 1 << 38));
        assert!(max_unit(16384) < 1 << 38);
    }
}
