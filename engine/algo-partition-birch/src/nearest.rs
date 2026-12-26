//! The nearest of many means for each point.

use crate::error::BirchError;
use crate::input::{filled, Points};

/// Blocks of LANES means, coordinate-major, so that the loop over the lanes vectorises; each distance is still summed
/// in coordinate order.
const LANES: usize = 8;
type Lanes = ([f64; LANES], [f64; LANES]);

/// The means and their low parts (empty: zero), packed for `label_points`.
pub(crate) fn pack<'a>(means: impl Iterator<Item = (&'a [f64], &'a [f64])>, m: usize, d: usize) -> Vec<Lanes> {
    let mut packed = vec![([0.0; LANES], [0.0; LANES]); m.div_ceil(LANES) * d];
    for (j, (mean, low)) in means.enumerate() {
        for (k, &v) in mean.iter().enumerate() {
            packed[(j / LANES) * d + k].0[j % LANES] = v;
        }
        for (k, &v) in low.iter().enumerate() {
            packed[(j / LANES) * d + k].1[j % LANES] = v;
        }
    }
    packed
}

/// The index of the nearest of the `m` packed means for each (checked) point, the first on ties.
pub(crate) fn label_points(points: Points, packed: &[Lanes], m: usize, d: usize, cancel: &dyn Fn() -> bool) -> Result<Vec<Option<usize>>, BirchError> {
    let n = points.rows();
    let mut out = Vec::new();
    out.try_reserve_exact(n).map_err(|_| BirchError::TooLarge("label buffer".into()))?;
    let mut buf = filled(0.0, d)?;
    for i in 0..n {
        if cancel() {
            return Err(BirchError::Cancelled { inserted: 0 });
        }
        points.row_into(i, &mut buf);
        let mut best: Option<(usize, f64)> = None;
        for (bi, block) in packed.chunks_exact(d).enumerate() {
            let mut acc = [0.0f64; LANES];
            for ((row, low), &x) in block.iter().zip(buf.iter()) {
                for ((a, &c), &l) in acc.iter_mut().zip(row.iter()).zip(low.iter()) {
                    let t = (x - c) - l;
                    *a += t * t;
                }
            }
            for (l, &dist) in acc.iter().enumerate().take(m - bi * LANES) {
                match best {
                    Some((_, bd)) if !(dist < bd) => {}
                    _ => best = Some((bi * LANES + l, dist)),
                }
            }
        }
        out.push(best.map(|b| b.0));
    }
    Ok(out)
}

/// `Tree::nearest_labels` without the tree: for each point the index of the nearest of the means `means + low`
/// (row-major, as many columns as the points), the first on ties; None if there are no means.
pub fn nearest_means(points: Points, means: &[f64], low: &[f64], cancel: &dyn Fn() -> bool) -> Result<Vec<Option<usize>>, BirchError> {
    points.validate(None, cancel)?;
    let d = points.cols();
    if means.len() != low.len() || means.len() % d != 0 {
        return Err(BirchError::BadShape("means".into()));
    }
    let m = means.len() / d;
    let packed = pack(means.chunks_exact(d).zip(low.chunks_exact(d)), m, d);
    label_points(points, &packed, m, d, cancel)
}
