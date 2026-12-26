//! Calibration curves (reliability diagrams) and the expected and the maximum calibration error.
use crate::util::{check_rows, filled, mapped, sort, two_product, with_room, Clock, Two, PIECE};
use crate::{Cancel, Error};

/// The largest number of bins: up to here every number of a bin is a double. (Memory ends long before.)
const MOST: u64 = 1 << 53;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Bins {
    /// The edges i/m.
    Uniform(usize),
    /// The edges at the quantiles i/m of the scores, with linear interpolation between order statistics.
    Quantile(usize),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Convention {
    /// A score is compared with the exact edge.
    #[default]
    Exact,
    /// A score is compared with the edge that scikit-learn 1.9.1 computes with NumPy 2.5.1: 3 * (1/10) is more than 0.3, for example.
    ScikitLearn,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bin {
    /// Its number among all bins, empty ones included.
    pub index: usize,
    pub count: u64,
    pub positives: u64,
    pub mean_score: f64,
    /// positives / count.
    pub share: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Curve {
    /// The bins that are not empty.
    pub bins: Vec<Bin>,
    /// The sum over the bins of count/n |share - mean score|.
    pub expected_error: f64,
    /// The largest |share - mean score|.
    pub maximum_error: f64,
}

/// Bin 0 has the scores up to the first inner edge, and bin j those above the j-th inner edge and up to the next one.
pub fn calibration_curve(scores: &[f64], positive: &[bool], bins: Bins, convention: Convention, cancel: Cancel) -> Result<Curve, Error> {
    let mut clock = Clock::new(cancel);
    let clock = &mut clock;
    let n = scores.len();
    if positive.len() != n {
        return Err(Error::BadShape);
    }
    check_rows(n as u64)?;
    for piece in scores.chunks(PIECE) {
        clock.tick(piece.len())?;
        if !piece.iter().all(|p| p.is_finite()) {
            return Err(Error::NotFinite);
        }
        if !piece.iter().all(|p| (0.0..=1.0).contains(p)) {
            return Err(Error::OutOfRange);
        }
    }
    let (Bins::Uniform(m) | Bins::Quantile(m)) = bins;
    match m {
        0 => return Err(Error::BadParameter("no bins")),
        m if m as u64 > MOST => return Err(Error::TooLarge),
        _ => {}
    }
    // Inner edges, or for exact ones numbers that separate the scores in the same way; none for exact uniform bins.
    let edges = match (bins, convention) {
        (Bins::Uniform(_), Convention::Exact) => Vec::new(),
        (Bins::Uniform(_), Convention::ScikitLearn) => mapped(m - 1, 1, clock, |i| Ok((i + 1) as f64 * (1.0 / m as f64)))?,
        (Bins::Quantile(_), _) => {
            let mut sorted = mapped(n, 1, clock, |i| Ok(scores[i]))?;
            sort(&mut sorted, clock, |a, b| a.total_cmp(b))?;
            mapped(m - 1, 8, clock, |i| {
                Ok(match convention {
                    // The edge is s + t (s' - s) with 0 <= t < 1 for neighbours s <= s' among the sorted scores: the scores above it are those above s.
                    Convention::Exact => sorted[((n - 1) as u128 * (i + 1) as u128 / m as u128) as usize],
                    Convention::ScikitLearn => percentile(&sorted, (i + 1) as f64 * (1.0 / m as f64)),
                })
            })?
        }
    };
    let place = |p: f64| {
        if bins == Bins::Uniform(m) && convention == Convention::Exact {
            // The number of i >= 1 with i < m p. The product cannot be rounded across an integer, only to one.
            let Two(product, rest) = two_product(m as f64, p);
            let up = product.ceil();
            (up as usize + (up == product && rest > 0.0) as usize).saturating_sub(1)
        } else {
            edges.partition_point(|&e| e < p)
        }
    };
    let mut sums = filled((Two::default(), 0u64, 0u64), m, clock)?;
    for from in (0..n).step_by(PIECE) {
        clock.tick(if edges.is_empty() { 16 } else { 64 } * PIECE)?;
        for i in from..n.min(from + PIECE) {
            let s = &mut sums[place(scores[i])];
            s.0 = s.0.plus(scores[i]);
            s.1 += 1;
            s.2 += positive[i] as u64;
        }
    }
    let mut out = Curve { bins: with_room(m.min(n))?, expected_error: 0.0, maximum_error: 0.0 };
    let mut total = Two::default();
    for (index, &(sum, count, positives)) in sums.iter().enumerate() {
        clock.tick(8)?;
        if count == 0 {
            continue;
        }
        let size = Two(count as f64, 0.0);
        let off = sum.plus(-(positives as f64));
        let off = if off.0 < 0.0 { Two(-off.0, -off.1) } else { off };
        total = total.add(off);
        out.maximum_error = out.maximum_error.max(off.over(size));
        out.bins.push(Bin { index, count, positives, mean_score: sum.over(size), share: positives as f64 / count as f64 });
    }
    out.expected_error = total.over(Two(n as f64, 0.0));
    Ok(out)
}

/// numpy.percentile(sorted, 100 q), linear. Adapted from `_quantile` and `_lerp` in numpy/lib/_function_base_impl.py, NumPy 2.5.1.
fn percentile(sorted: &[f64], q: f64) -> f64 {
    let last = sorted.len() - 1;
    let at = last as f64 * (q * 100.0 / 100.0);
    let below = (at.floor() as usize).min(last);
    let (a, b) = (sorted[below], sorted[(below + 1).min(last)]);
    let t = at - at.floor();
    if t >= 0.5 { b - (b - a) * (1.0 - t) } else { a + (b - a) * t }
}
