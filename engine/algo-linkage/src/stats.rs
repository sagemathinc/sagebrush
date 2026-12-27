//! Inconsistency statistics, cophenetic distances and their correlation.

use crate::{pair, pow2, Error, Ticker, Tree, STEPS};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Formula {
    /// From differences to the height of the merge: accurate, exactly 0 for equal heights.
    Centered,
    /// The operations of SciPy 1.18.1, with their cancellation.
    SciPy,
}

impl Tree {
    /// For each merge [mean, standard deviation, count, coefficient] of the heights down to `depth` levels.
    pub fn inconsistent(
        &self,
        depth: usize,
        formula: Formula,
        cancel: &mut dyn FnMut() -> bool,
    ) -> Result<Vec<[f64; 4]>, Error> {
        let n = self.points();
        let mut ticker = Ticker::new(cancel);
        let mut out = Vec::with_capacity(n - 1);
        let mut heights = vec![];
        for i in 0..n - 1 {
            // children first, a before b: the order of SciPy's sums
            heights.clear();
            let mut stack = vec![(i, 1, false)];
            while let Some((at, level, open)) = stack.pop() {
                ticker.tick(1)?;
                let m = &self.merges[at];
                if open || level >= depth {
                    heights.push(m.height);
                    continue;
                }
                stack.push((at, level, true));
                for c in [m.b, m.a] {
                    if c >= n {
                        stack.push((c - n, level + 1, false));
                    }
                }
            }
            let top = self.merges[i].height;
            out.push(match formula {
                Formula::Centered => centered(&heights, top),
                Formula::SciPy => as_scipy(&heights, top),
            });
        }
        Ok(out)
    }

    /// Condensed cophenetic distances.
    pub fn cophenetic(&self, cancel: &mut dyn FnMut() -> bool) -> Result<Vec<f64>, Error> {
        let n = self.points();
        if n > crate::MAX_POINTS {
            return Err(Error::TooMany);
        }
        let mut ticker = Ticker::new(cancel);
        let (start, leaves) = (self.starts(), self.leaves());
        let mut out = vec![0.0; n * (n - 1) / 2];
        for m in &self.merges {
            let part = |c: usize| &leaves[start[c]..start[c] + self.size(c)];
            for &i in part(m.a) {
                for &j in part(m.b) {
                    out[pair(n, i, j)] = m.height;
                }
                ticker.tick(self.size(m.b))?;
            }
        }
        Ok(out)
    }
}

fn as_scipy(heights: &[f64], top: f64) -> [f64; 4] {
    let (mut s, mut q) = (0.0, 0.0);
    for h in heights {
        s += h;
        q += h * h;
    }
    let c = heights.len() as f64;
    let var = if heights.len() < 2 { (q - s * s) / c } else { (q - s * s / c) / (c - 1.0) };
    let mean = s / c;
    if var > 0.0 {
        let sd = var.sqrt();
        [mean, sd, c, (top - mean) / sd]
    } else {
        [mean, 0.0, c, 0.0]
    }
}

/// A sum with the rounding error of each addition carried along (PROVENANCE.md).
#[derive(Default)]
struct Sum {
    s: f64,
    err: f64,
}

impl Sum {
    fn add(&mut self, x: f64) {
        let t = self.s + x;
        self.err += if self.s.abs() >= x.abs() { (self.s - t) + x } else { (x - t) + self.s };
        self.s = t;
    }
    fn value(&self) -> f64 {
        self.s + self.err
    }
}

fn sum(terms: impl Iterator<Item = f64>) -> f64 {
    let mut s = Sum::default();
    terms.for_each(|x| s.add(x));
    s.value()
}

/// A power of two that brings the largest absolute value near 1, for squaring. 1 if all are 0.
fn scale(largest: f64) -> f64 {
    if largest == 0.0 {
        return 1.0;
    }
    let e = ((largest.to_bits() >> 52) & 0x7ff) as i32 - 1023;
    pow2((-e).clamp(-1000, 1000))
}

fn centered(heights: &[f64], top: f64) -> [f64; 4] {
    let c = heights.len() as f64;
    let largest = heights.iter().fold(0.0f64, |m, h| m.max((h - top).abs()));
    if largest == 0.0 {
        return [top, 0.0, c, 0.0];
    }
    let f = scale(largest);
    let e = |h: &f64| (h - top) * f;
    let mean = sum(heights.iter().map(e)) / c;
    let sd = (sum(heights.iter().map(|h| (e(h) - mean) * (e(h) - mean))) / (c - 1.0)).sqrt();
    [top + mean / f, sd / f, c, -mean / sd]
}

/// Pearson's correlation; None if a vector is constant, too short or not finite, or the lengths differ.
pub fn correlation(x: &[f64], y: &[f64], cancel: &mut dyn FnMut() -> bool) -> Result<Option<f64>, Error> {
    if x.len() != y.len() || x.len() < 2 {
        return Ok(None);
    }
    let mut ticker = Ticker::new(cancel);
    let Some(a) = Center::of(x, &mut ticker)? else { return Ok(None) };
    let Some(b) = Center::of(y, &mut ticker)? else { return Ok(None) };
    let (mut ab, mut aa, mut bb) = (Sum::default(), Sum::default(), Sum::default());
    for (p, q) in x.chunks(STEPS).zip(y.chunks(STEPS)) {
        for (&p, &q) in p.iter().zip(q) {
            let (p, q) = (a.apply(p) - a.mean, b.apply(q) - b.mean);
            ab.add(p * q);
            aa.add(p * p);
            bb.add(q * q);
        }
        ticker.tick(p.len())?;
    }
    Ok(Some((ab.value() / (aa.value().sqrt() * bb.value().sqrt())).clamp(-1.0, 1.0)))
}

/// Moves a vector near 0 and scales it near 1.
struct Center {
    part: f64,
    shift: f64,
    factor: f64,
    mean: f64,
}

impl Center {
    fn apply(&self, a: f64) -> f64 {
        (a * self.part - self.shift) * self.factor
    }
    /// None if the vector is constant or has a NaN or infinite entry.
    fn of(v: &[f64], ticker: &mut Ticker) -> Result<Option<Center>, Error> {
        let mut top = 0.0f64;
        for part in v.chunks(STEPS) {
            if part.iter().any(|a| !a.is_finite()) {
                return Ok(None);
            }
            top = part.iter().fold(top, |m, a| m.max(a.abs()));
            ticker.tick(part.len())?;
        }
        // halves of large numbers, so that the differences cannot overflow
        let part = if top > pow2(1000) { 0.5 } else { 1.0 };
        let mut c = Center { part, shift: v[0] * part, factor: 1.0, mean: 0.0 };
        let mut largest = 0.0f64;
        for part in v.chunks(STEPS) {
            largest = part.iter().fold(largest, |m, &a| m.max(c.apply(a).abs()));
            ticker.tick(part.len())?;
        }
        if largest == 0.0 {
            return Ok(None);
        }
        c.factor = scale(largest);
        let mut total = Sum::default();
        for part in v.chunks(STEPS) {
            part.iter().for_each(|&a| total.add(c.apply(a)));
            ticker.tick(part.len())?;
        }
        c.mean = total.value() / v.len() as f64;
        Ok(Some(c))
    }
}
