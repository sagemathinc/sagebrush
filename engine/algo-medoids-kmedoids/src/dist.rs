//! The matrix of distances of points.
use crate::{room, Cancel, Clock, Error};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Metric {
    Euclidean,
    /// The square of the Euclidean distance: TD is then a sum of squares.
    SquaredEuclidean,
    Manhattan,
    Chebyshev,
}

fn squares(a: &[f64], b: &[f64], scale: f64) -> f64 {
    a.iter().zip(b).fold(0.0, |s, (x, y)| {
        let t = (x - y) * scale;
        s + t * t
    })
}

fn one(a: &[f64], b: &[f64], metric: Metric) -> f64 {
    let pairs = || a.iter().zip(b).map(|(x, y)| (x - y).abs());
    match metric {
        Metric::Manhattan => pairs().sum::<f64>() + 0.0,
        Metric::Chebyshev => pairs().fold(0.0, f64::max),
        Metric::SquaredEuclidean => squares(a, b, 1.0),
        Metric::Euclidean => {
            let s = squares(a, b, 1.0);
            if (1e-280..=1e300).contains(&s) {
                return s.sqrt();
            }
            // squares left the range: divide out a power of two near the largest difference
            let top = pairs().fold(0.0, f64::max);
            if top == 0.0 || top == f64::INFINITY {
                return top;
            }
            let (up, down) = if top > 1.0 { (2f64.powi(-600), 2f64.powi(600)) } else { (2f64.powi(600), 2f64.powi(-600)) };
            squares(a, b, up).sqrt() * down
        }
    }
}

/// The coordinates between two polls inside one distance.
const PART: usize = 1 << 20;

/// `one` for many coordinates, with polls: the same operations in the same order, so the same number.
fn long(a: &[f64], b: &[f64], metric: Metric, clock: &mut Clock) -> Result<f64, Error> {
    let mut walk = |first: f64, step: &dyn Fn(f64, f64) -> f64| -> Result<f64, Error> {
        let mut s = first;
        for (a, b) in a.chunks(PART).zip(b.chunks(PART)) {
            clock.tick(a.len())?;
            s = a.iter().zip(b).fold(s, |s, (x, y)| step(s, x - y));
        }
        Ok(s)
    };
    let squares = |scale: f64| move |s: f64, t: f64| s + (t * scale) * (t * scale);
    Ok(match metric {
        Metric::Manhattan => walk(0.0, &|s, t| s + t.abs())?,
        Metric::Chebyshev => walk(0.0, &|s, t| s.max(t.abs()))?,
        Metric::SquaredEuclidean => walk(0.0, &squares(1.0))?,
        Metric::Euclidean => {
            let s = walk(0.0, &squares(1.0))?;
            if (1e-280..=1e300).contains(&s) {
                return Ok(s.sqrt());
            }
            let top = walk(0.0, &|s, t| s.max(t.abs()))?;
            if top == 0.0 || top == f64::INFINITY {
                return Ok(top);
            }
            let (up, down) = if top > 1.0 { (2f64.powi(-600), 2f64.powi(600)) } else { (2f64.powi(600), 2f64.powi(-600)) };
            walk(0.0, &squares(up))?.sqrt() * down
        }
    })
}

/// Row-major n x n matrix of the distances of n points with d coordinates each (`points`, row-major).
pub fn distances(points: &[f64], d: usize, metric: Metric, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let mut clock = Clock::new(cancel);
    if d == 0 || points.is_empty() || points.len() % d != 0 {
        return Err(Error::BadShape);
    }
    let n = points.len() / d;
    for part in points.chunks(4096) {
        clock.tick(part.len())?;
        if part.iter().any(|x| !x.is_finite()) {
            return Err(Error::NotFinite);
        }
    }
    let mut out = room(n.checked_mul(n).ok_or(Error::OutOfMemory)?)?;
    for a in points.chunks_exact(d) {
        for b in points.chunks_exact(d) {
            clock.tick(d.saturating_add(4))?;
            let v = if d > PART { long(a, b, metric, &mut clock)? } else { one(a, b, metric) };
            if !v.is_finite() {
                return Err(Error::Overflow);
            }
            out.push(v);
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn long_rows() {
        let mut s = 3u64;
        for scale in [1.0, 1e200, 1e-200, 0.0] {
            for d in [1, 7, PART + 5, 2 * PART] {
                let mut row = || -> Vec<f64> {
                    (0..d)
                        .map(|_| {
                            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                            (s >> 11) as f64 / (1u64 << 53) as f64 * scale
                        })
                        .collect()
                };
                let (a, b) = (row(), row());
                for m in [Metric::Euclidean, Metric::SquaredEuclidean, Metric::Manhattan, Metric::Chebyshev] {
                    let mut polls = 0;
                    let v = long(&a, &b, m, &mut Clock::new(&mut || { polls += 1; false })).unwrap();
                    assert_eq!(v.to_bits(), one(&a, &b, m).to_bits(), "{m:?} {d} {scale}");
                    assert!(polls >= d / PART);
                }
            }
        }
    }
}
