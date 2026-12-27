//! Distances in f64. The formulas, their errors and the box bounds are stated in SPEC.md.
use crate::Metric;

#[derive(Clone, Copy)]
pub struct Space {
    pub metric: Metric,
    pub d: usize,
}

pub fn two_pow(k: i32) -> f64 {
    f64::from_bits(((k + 1023) as u64) << 52)
}

/// Sums of powers strictly between these need no scaling.
fn plain(s: f64) -> bool {
    s > two_pow(-960) && s < two_pow(1000)
}

fn power(a: f64, p: f64) -> f64 {
    if p <= 64.0 && p.fract() == 0.0 {
        (1..p as u32).fold(a, |r, _| r * a)
    } else {
        a.powf(p)
    }
}

/// The coordinate distance to an interval.
fn gap(x: f64, lo: f64, hi: f64) -> f64 {
    if x < lo {
        lo - x
    } else if x > hi {
        x - hi
    } else {
        0.0
    }
}

impl Space {
    pub fn dist(&self, x: &[f64], y: &[f64]) -> f64 {
        let gaps = || x.iter().zip(y).map(|(a, b)| (a - b).abs());
        match self.metric {
            Metric::Manhattan => gaps().fold(0.0, |s, g| s + g),
            Metric::Chebyshev => gaps().fold(0.0, f64::max),
            Metric::Euclidean => {
                let s = gaps().fold(0.0, |s, g| s + g * g);
                if plain(s) {
                    s.sqrt()
                } else {
                    self.scaled(x, y)
                }
            }
            Metric::Minkowski(p) => {
                let s = gaps().fold(0.0, |s, g| s + power(g, p));
                if plain(s) {
                    s.powf(1.0 / p)
                } else {
                    self.scaled(x, y)
                }
            }
        }
    }

    /// The same with the differences divided by a power of two that brings the largest into [1, 2).
    #[cold]
    pub fn scaled(&self, x: &[f64], y: &[f64]) -> f64 {
        // If a difference overflows, half of it does not.
        let max = x.iter().zip(y).fold(0.0, |m: f64, (a, b)| m.max((a - b).abs()));
        let half = if max.is_infinite() { 0.5 } else { 1.0 };
        let gaps = || x.iter().zip(y).map(move |(a, b)| (a * half - b * half).abs());
        let max = gaps().fold(0.0, f64::max);
        if max == 0.0 {
            return 0.0;
        }
        let unit = if max < f64::MIN_POSITIVE {
            // The highest bit of a subnormal number.
            f64::from_bits(1 << (63 - max.to_bits().leading_zeros()))
        } else {
            f64::from_bits(max.to_bits() >> 52 << 52)
        };
        let r = match self.metric {
            Metric::Minkowski(p) => {
                // Relative to the largest one: these powers are at most 1.
                let s = gaps().fold(0.0, |s, g| s + power(g / max, p));
                return s.powf(1.0 / p) * max / half;
            }
            _ => gaps().fold(0.0, |s, g| s + (g / unit) * (g / unit)).sqrt(),
        };
        r * unit / half
    }

    /// Not larger than the computed distance from x to any point of the box.
    pub fn lower(&self, x: &[f64], lo: &[f64], hi: &[f64]) -> f64 {
        let gaps = || x.iter().zip(lo).zip(hi).map(|((&a, &l), &h)| gap(a, l, h));
        match self.metric {
            Metric::Manhattan => gaps().fold(0.0, |s, g| s + g),
            Metric::Chebyshev => gaps().fold(0.0, f64::max),
            Metric::Euclidean => {
                let s = gaps().fold(0.0, |s, g| s + g * g);
                if plain(s) {
                    s.sqrt()
                } else {
                    // The largest gap alone, lowered for the rounding of the square and the root.
                    gaps().fold(0.0, f64::max) * (1.0 - two_pow(-40))
                }
            }
            Metric::Minkowski(_) => gaps().fold(0.0, f64::max) * (1.0 - two_pow(-40)),
        }
    }

    /// Distances from `x` to the points whose k-th coordinates are `column(k)`, all of the length of `out`.
    pub fn batch<'a>(&self, x: &[f64], column: impl Fn(usize) -> &'a [f64], out: &mut [f64]) {
        out.fill(0.0);
        for (k, &a) in x.iter().enumerate() {
            let col = &column(k)[..out.len()];
            match self.metric {
                Metric::Euclidean => out.iter_mut().zip(col).for_each(|(s, &b)| *s += (a - b) * (a - b)),
                Metric::Manhattan => out.iter_mut().zip(col).for_each(|(s, &b)| *s += (a - b).abs()),
                Metric::Chebyshev => out.iter_mut().zip(col).for_each(|(s, &b)| *s = if (a - b).abs() > *s { (a - b).abs() } else { *s }),
                Metric::Minkowski(p) => out.iter_mut().zip(col).for_each(|(s, &b)| *s += power((a - b).abs(), p)),
            }
        }
        let root: &dyn Fn(f64) -> f64 = match self.metric {
            Metric::Euclidean => {
                if out.iter().fold(true, |ok, &s| ok & plain(s)) {
                    out.iter_mut().for_each(|s| *s = s.sqrt());
                    return;
                }
                &f64::sqrt
            }
            Metric::Minkowski(p) => &move |s: f64| s.powf(1.0 / p),
            _ => return,
        };
        let mut y = [0.0; 16];
        let mut long = Vec::new();
        for at in 0..out.len() {
            if plain(out[at]) {
                out[at] = root(out[at]);
                continue;
            }
            let y = if x.len() <= 16 {
                &mut y[..x.len()]
            } else {
                long.resize(x.len(), 0.0);
                &mut long[..]
            };
            y.iter_mut().enumerate().for_each(|(k, v)| *v = column(k)[at]);
            out[at] = self.scaled(x, y);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extreme_distances() {
        let e = |x: &[f64], y: &[f64]| Space { metric: Metric::Euclidean, d: x.len() }.dist(x, y);
        for unit in [f64::from_bits(1), 1e-310, 1e-200, 1.0, 1e200, 2f64.powi(1020)] {
            assert_eq!(e(&[3.0 * unit, 0.0], &[0.0, 4.0 * unit]), 5.0 * unit);
            let p = Space { metric: Metric::Minkowski(3.0), d: 3 }.dist(&[3.0 * unit, 4.0 * unit, 5.0 * unit], &[0.0; 3]);
            assert!((p / unit - 6.0).abs() < 1e-14 || unit < 1e-300, "{p}");
        }
        assert_eq!(e(&[f64::MAX], &[0.0]), f64::MAX);
        assert_eq!(e(&[f64::MAX], &[-f64::MAX]), f64::INFINITY);
        assert_eq!(e(&[1.0, 1e-320], &[1.0, 0.0]), 1e-320);
    }

    /// More dimensions than fit in the fixed buffer: each distance must be that of its own point.
    #[test]
    fn extreme_batches_in_many_dimensions() {
        for unit in [2f64.powi(-700), 2f64.powi(700)] {
            let d = 20;
            let ys: Vec<Vec<f64>> = (0..5).map(|i| (0..d).map(|k| (i * k + i) as f64 * unit).collect()).collect();
            let cols: Vec<Vec<f64>> = (0..d).map(|k| ys.iter().map(|y| y[k]).collect()).collect();
            for metric in [Metric::Euclidean, Metric::Minkowski(3.0)] {
                let s = Space { metric, d };
                let mut out = vec![0.0; 5];
                s.batch(&ys[0], |k| &cols[k], &mut out);
                assert!((1..5).all(|i| out[i] == s.dist(&ys[0], &ys[i]) && out[i] > out[i - 1]), "{out:?}");
            }
        }
    }

    #[test]
    fn batches_and_boxes() {
        let v = [0.0, 1.0, 5e-324, 1e-170, 1e-150, 3.0, 1e155, 1e300, 1.7e308, -1.7e308, -2.5, 1e151, 1e150];
        for metric in [Metric::Euclidean, Metric::Manhattan, Metric::Chebyshev, Metric::Minkowski(3.0), Metric::Minkowski(1.5), Metric::Minkowski(80.0)] {
            let s = Space { metric, d: 2 };
            for a in v {
                for b in v {
                    let ys: Vec<[f64; 2]> = v.iter().flat_map(|&c| v.iter().map(move |&e| [c, e])).collect();
                    let cols: Vec<Vec<f64>> = (0..2).map(|k| ys.iter().map(|y| y[k]).collect()).collect();
                    let mut out = vec![0.0; ys.len()];
                    s.batch(&[a, b], |k| &cols[k], &mut out);
                    for (y, r) in ys.iter().zip(&out) {
                        assert_eq!(s.dist(&[a, b], y), *r, "{metric:?}");
                        assert_eq!(s.dist(y, &[a, b]), *r);
                        for z in &ys {
                            let (lo, hi) = ([y[0].min(z[0]), y[1].min(z[1])], [y[0].max(z[0]), y[1].max(z[1])]);
                            assert!(s.lower(&[a, b], &lo, &hi) <= *r, "{metric:?} {a} {b} {y:?} {z:?}");
                        }
                    }
                }
            }
        }
    }
}
