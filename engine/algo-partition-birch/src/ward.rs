//! Ward agglomeration of weighted means by the nearest-neighbour chain.

use crate::cf::{merge_mean, sqdist_low};
use crate::error::BirchError;
use crate::input::{MAX_ABS, MIN_WEIGHT};

/// Largest accepted size of an initial cluster (a leaf entry can weigh more than one point).
pub const MAX_SIZE: f64 = 1e120;

fn find(p: &mut [usize], mut x: usize) -> usize {
    while p[x] != x {
        p[x] = p[p[x]];
        x = p[x];
    }
    x
}

/// Labels (numbered by first appearance) of the k-cluster Ward partition of the `m` points
/// `means` (row-major, dimension `d`) with initial sizes `sizes`. k >= m: identity.
/// Means must be finite with |x| <= 1e145, sizes in [1e-100, 1e120].
pub fn ward_labels(means: &[f64], sizes: &[f64], d: usize, k: usize, cancel: &dyn Fn() -> bool) -> Result<Vec<usize>, BirchError> {
    ward_labels_low(means.to_vec(), vec![0.0; means.len()], sizes, d, k, cancel)
}

/// `ward_labels` for the means `means + low`, as the tree has them.
pub fn ward_labels_low(means: Vec<f64>, low: Vec<f64>, sizes: &[f64], d: usize, k: usize, cancel: &dyn Fn() -> bool) -> Result<Vec<usize>, BirchError> {
    if low.len() != means.len() {
        return Err(BirchError::BadShape("means".into()));
    }
    if d > 0 {
        for (i, v) in means.iter().enumerate() {
            if !v.is_finite() {
                return Err(BirchError::NonFinite { row: i / d, col: i % d });
            }
            if v.abs() > MAX_ABS {
                return Err(BirchError::OutOfRange { row: i / d, col: i % d });
            }
        }
    }
    if let Some(row) = sizes.iter().position(|v| !(MIN_WEIGHT..=MAX_SIZE).contains(v)) {
        return Err(BirchError::BadWeight { row });
    }
    ward_core(means, low, sizes, d, k, cancel)
}

/// `ward_labels_low` without the test of the values.
pub(crate) fn ward_core(mut cent: Vec<f64>, mut low: Vec<f64>, sizes: &[f64], d: usize, k: usize, cancel: &dyn Fn() -> bool) -> Result<Vec<usize>, BirchError> {
    let m = sizes.len();
    if k == 0 {
        return Err(BirchError::BadK);
    }
    if d == 0 || cent.len() != m.checked_mul(d).ok_or(BirchError::TooLarge("m * d".into()))? {
        return Err(BirchError::BadShape("means".into()));
    }
    if k >= m {
        return Ok((0..m).collect());
    }
    let mut size = sizes.to_vec();
    let mut active = vec![true; m];
    let mut in_chain = vec![false; m];
    let mut merges: Vec<(f64, usize, usize)> = Vec::with_capacity(m.saturating_sub(1));
    let mut chain: Vec<usize> = Vec::with_capacity(m);
    let mut left = m;
    let mut steps = 0usize;
    let dist = |cent: &[f64], low: &[f64], size: &[f64], a: usize, b: usize| -> f64 {
        let (na, nb) = (size[a], size[b]);
        let (ra, rb) = (a * d..(a + 1) * d, b * d..(b + 1) * d);
        (na / (na + nb) * nb) * sqdist_low(&cent[ra.clone()], &low[ra], &cent[rb.clone()], &low[rb])
    };
    while left > 1 {
        if chain.is_empty() {
            let first = active.iter().position(|&x| x).ok_or(BirchError::Internal("no active cluster"))?;
            chain.push(first);
            in_chain[first] = true;
        }
        loop {
            steps += 1;
            if cancel() {
                return Err(BirchError::Cancelled { inserted: 0 });
            }
            if steps > 4 * m + 16 {
                return Err(BirchError::Internal("nearest-neighbour chain did not close"));
            }
            let a = *chain.last().ok_or(BirchError::Internal("empty chain"))?;
            let prev = if chain.len() >= 2 { Some(chain[chain.len() - 2]) } else { None };
            let mut best: Option<(usize, f64)> = None;
            for c in 0..m {
                if c == a || !active[c] {
                    continue;
                }
                let dc = dist(&cent, &low, &size, a, c);
                match best {
                    Some((_, bd)) if !(dc < bd) => {}
                    _ => best = Some((c, dc)),
                }
            }
            let (mut b, bd) = best.ok_or(BirchError::Internal("no neighbour"))?;
            if bd == f64::INFINITY {
                return Err(BirchError::Overflow);
            }
            if let Some(p) = prev {
                // In exact arithmetic the nearest neighbour is never an older chain element
                // (reducibility); if rounding says so, the distances agree to rounding and
                // the pair (prev, a) is merged. So the chain never holds a cluster twice.
                if in_chain[b] || dist(&cent, &low, &size, a, p) <= bd {
                    b = p;
                }
            }
            if Some(b) == prev {
                chain.pop();
                chain.pop();
                in_chain[a] = false;
                in_chain[b] = false;
                let h = dist(&cent, &low, &size, a, b);
                let (lo, hi) = if a < b { (a, b) } else { (b, a) };
                let (nl, nh) = (size[lo], size[hi]);
                let (c1, c2) = cent.split_at_mut(hi * d);
                let (l1, l2) = low.split_at_mut(hi * d);
                merge_mean(&mut c1[lo * d..(lo + 1) * d], &mut l1[lo * d..(lo + 1) * d], nl, &c2[..d], &l2[..d], nh);
                size[lo] = nl + nh;
                active[hi] = false;
                merges.push((h, lo, hi));
                left -= 1;
                break;
            } else {
                chain.push(b);
                in_chain[b] = true;
            }
        }
    }
    merges.sort_by(|x, y| x.0.total_cmp(&y.0));
    let mut parent: Vec<usize> = (0..m).collect();
    for &(_, a, b) in merges.iter().take(m - k) {
        let (ra, rb) = (find(&mut parent, a), find(&mut parent, b));
        if ra != rb {
            parent[rb] = ra;
        }
    }
    let mut label = vec![usize::MAX; m];
    let mut out = Vec::with_capacity(m);
    let mut next = 0usize;
    for i in 0..m {
        let r = find(&mut parent, i);
        if label[r] == usize::MAX {
            label[r] = next;
            next += 1;
        }
        out.push(label[r]);
    }
    Ok(out)
}
