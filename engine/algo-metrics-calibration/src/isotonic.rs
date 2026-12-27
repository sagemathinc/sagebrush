//! Isotonic regression: pooling of adjacent violators with sums in double-double, and linear interpolation between the kept points.
use crate::util::{all_finite, check_rows, check_weights, exponent, mapped, scaled, sort, two_product, with_room, Clock, Two, PIECE};
use crate::{Cancel, Error};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Direction {
    #[default]
    Increasing,
    Decreasing,
    /// The answer of [`increases`] for the data.
    Auto,
}

/// What a prediction does with a point outside the range of the fitted ones.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Outside {
    #[default]
    Nan,
    /// Takes the value at the nearer end.
    Clip,
    /// Returns [`Error::Outside`].
    Refuse,
}

#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub struct IsotonicParams {
    pub direction: Direction,
    /// Bounds for the fitted values.
    pub low: Option<f64>,
    pub high: Option<f64>,
    pub outside: Outside,
}

/// A monotone piecewise linear function through thresholds.
#[derive(Clone, Debug, PartialEq)]
pub struct Isotonic {
    x: Vec<f64>,
    y: Vec<f64>,
    increasing: bool,
    outside: Outside,
}

/// The largest |y| is brought to about 2^this. A weight is at most 1e100 < 2^333 and there are fewer than 2^40 rows, so no sum overflows; and
/// what is far smaller than the largest y still keeps its digits beside a weight of 1e-100.
const HEAD: i32 = 640;

/// Neighbours with one fitted value.
#[derive(Clone, Copy)]
struct Block {
    sum: Two,
    weight: Two,
    mean: f64,
    /// One past the last point.
    end: usize,
}

impl Block {
    fn new(y: f64, w: f64, end: usize) -> Block {
        Block { sum: two_product(w, y), weight: Two(w, 0.0), mean: y, end }
    }
    /// Takes in the block after this one.
    fn join(&mut self, b: &Block) {
        *self = Block { sum: self.sum.add(b.sum), weight: self.weight.add(b.weight), mean: 0.0, end: b.end };
        self.mean = self.sum.over(self.weight);
    }
}

/// Puts a block at the end of blocks with increasing means.
fn push(blocks: &mut Vec<Block>, mut b: Block, clock: &mut Clock) -> Result<(), Error> {
    while let Some(last) = blocks.last_mut().filter(|a| a.mean >= b.mean) {
        clock.tick(8)?;
        last.join(&b);
        b = *last;
        blocks.pop();
    }
    blocks.push(b); // There is room: at most one block per point.
    Ok(())
}

/// The monotone values with the least weighted sum of squared differences from `y`, in the given order. Weights must be positive here.
pub fn isotonic_regression(y: &[f64], weights: Option<&[f64]>, increasing: bool, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let mut clock = Clock::new(cancel);
    check_rows(y.len() as u64)?;
    all_finite(y, &mut clock)?;
    check_weights(y.len(), weights, &mut clock)?;
    let mut top = 0.0;
    for piece in y.chunks(PIECE) {
        clock.tick(piece.len())?;
        top = piece.iter().fold(top, |a: f64, y| a.max(y.abs()));
    }
    let shift = exponent(top) - HEAD;
    let sign = if increasing { 1.0 } else { -1.0 };
    let mut blocks = with_room(y.len())?;
    for from in (0..y.len()).step_by(PIECE) {
        clock.tick(8 * PIECE)?;
        for i in from..y.len().min(from + PIECE) {
            let w = weights.map_or(1.0, |w| w[i]);
            if w == 0.0 {
                return Err(Error::BadWeight);
            }
            push(&mut blocks, Block::new(sign * scaled(y[i], -shift), w, i + 1), &mut clock)?;
        }
    }
    let mut out = with_room(y.len())?;
    for b in &blocks {
        let value = if b.end - out.len() == 1 { y[out.len()] } else { 0.0 + sign * scaled(b.mean, shift) };
        while out.len() < b.end {
            let to = b.end.min(out.len() + PIECE);
            clock.tick(to - out.len())?;
            out.resize(to, value);
        }
    }
    Ok(out)
}

/// Whether y tends to increase with x: Spearman's rank correlation, with mean ranks for ties, is not negative or not defined. Its sign is computed in integers.
pub fn increases(x: &[f64], y: &[f64], cancel: Cancel) -> Result<bool, Error> {
    let mut clock = Clock::new(cancel);
    if x.len() != y.len() {
        return Err(Error::BadShape);
    }
    check_rows(x.len() as u64)?;
    all_finite(x, &mut clock)?;
    all_finite(y, &mut clock)?;
    increases_with(x, y, &mut clock)
}

fn increases_with(x: &[f64], y: &[f64], clock: &mut Clock) -> Result<bool, Error> {
    let (r, s) = (ranks(x, clock)?, ranks(y, clock)?);
    let mut sum = 0i128;
    for (r, s) in r.chunks(PIECE).zip(s.chunks(PIECE)) {
        clock.tick(2 * r.len())?;
        sum += r.iter().zip(s).map(|(&r, &s)| r as i128 * s as i128).sum::<i128>();
    }
    Ok(sum >= 0)
}

/// Twice the difference between the mean rank of each value and the mean of all ranks.
fn ranks(v: &[f64], clock: &mut Clock) -> Result<Vec<i64>, Error> {
    let n = v.len();
    let mut order = mapped(n, 2, clock, |i| Ok((v[i], i)))?;
    sort(&mut order, clock, |a, b| a.0.total_cmp(&b.0))?;
    let mut out = crate::util::filled(0i64, n, clock)?;
    let mut from = 0;
    while from < n {
        // -0 comes before 0 and equals it.
        let mut to = from;
        while to < n && order[to].0 == order[from].0 {
            to += 1;
            clock.tick(4)?;
        }
        for piece in order[from..to].chunks(PIECE) {
            clock.tick(4 * piece.len())?;
            for &(_, i) in piece {
                out[i] = (from + to) as i64 - n as i64;
            }
        }
        from = to;
    }
    Ok(out)
}

impl Isotonic {
    pub fn fit(x: &[f64], y: &[f64], weights: Option<&[f64]>, params: &IsotonicParams, cancel: Cancel) -> Result<Isotonic, Error> {
        let mut clock = Clock::new(cancel);
        if x.len() != y.len() {
            return Err(Error::BadShape);
        }
        check_rows(x.len() as u64)?;
        all_finite(x, &mut clock)?;
        all_finite(y, &mut clock)?;
        Self::fit_with(x, |i| y[i], weights, params, &mut clock, |clock| increases_with(x, y, clock))
    }

    /// The fit for checked `x` and `y`.
    pub(crate) fn fit_with(
        x: &[f64], y: impl Fn(usize) -> f64, weights: Option<&[f64]>, params: &IsotonicParams, clock: &mut Clock,
        auto: impl FnOnce(&mut Clock) -> Result<bool, Error>,
    ) -> Result<Isotonic, Error> {
        let n = x.len();
        check_weights(n, weights, clock)?;
        let (low, high) = (params.low.unwrap_or(f64::MIN), params.high.unwrap_or(f64::MAX));
        if !(low.is_finite() && high.is_finite() && low <= high) {
            return Err(Error::BadParameter("low and high"));
        }
        let increasing = match params.direction {
            Direction::Increasing => true,
            Direction::Decreasing => false,
            Direction::Auto => auto(clock)?,
        };
        let weight = |i: usize| weights.map_or(1.0, |w| w[i]);
        let mut points: Vec<[f64; 3]> = with_room(n)?;
        for from in (0..n).step_by(PIECE) {
            clock.tick(4 * PIECE)?;
            // Adding 0 turns -0 into 0.
            points.extend((from..n.min(from + PIECE)).filter(|&i| weight(i) > 0.0).map(|i| [x[i] + 0.0, y(i) + 0.0, weight(i)]));
        }
        sort(&mut points, clock, |a, b| a[0].total_cmp(&b[0]).then(a[1].total_cmp(&b[1])).then(a[2].total_cmp(&b[2])))?;
        let mut top = 0.0;
        for piece in points.chunks(PIECE) {
            clock.tick(piece.len())?;
            top = piece.iter().fold(top, |a: f64, p| a.max(p[1].abs()));
        }
        let shift = exponent(top) - HEAD;
        let sign = if increasing { 1.0 } else { -1.0 };
        let mut blocks: Vec<Block> = with_room(points.len())?;
        // The block of the rows at one x, before it goes to the others.
        let mut here: Option<Block> = None;
        for (i, p) in points.iter().enumerate() {
            clock.tick(8)?;
            let b = Block::new(sign * scaled(p[1], -shift), p[2], i + 1);
            match &mut here {
                Some(a) if points[i - 1][0] == p[0] => a.join(&b),
                _ => {
                    if let Some(a) = here.replace(b) {
                        push(&mut blocks, a, clock)?;
                    }
                }
            }
        }
        if let Some(a) = here {
            push(&mut blocks, a, clock)?;
        }
        // A block is constant between its first and its last x: other points of it are not needed. Blocks that a bound makes equal are one.
        let mut keep: Vec<[f64; 2]> = with_room(blocks.len().saturating_mul(2).min(points.len()))?;
        let mut from = 0;
        for b in &blocks {
            clock.tick(8)?;
            let value = if b.end - from == 1 { points[from][1] } else { 0.0 + sign * scaled(b.mean, shift) };
            let value = value.clamp(low, high);
            let ends = [points[from][0], points[b.end - 1][0]];
            for &x in if ends[0] == ends[1] { &ends[..1] } else { &ends[..] } {
                if let [.., [_, y0], last] = &mut keep[..] {
                    if *y0 == value && last[1] == value {
                        last[0] = x;
                        continue;
                    }
                }
                keep.push([x, value]);
            }
            from = b.end;
        }
        let x = mapped(keep.len(), 1, clock, |i| Ok(keep[i][0]))?;
        let y = mapped(keep.len(), 1, clock, |i| Ok(keep[i][1]))?;
        Ok(Isotonic { x, y, increasing, outside: params.outside })
    }

    /// The function through thresholds that a fit gave: x that increase strictly, and values that never fall, or never rise (else [`Error::BadParameter`]).
    pub fn from_thresholds(x: Vec<f64>, y: Vec<f64>, outside: Outside, cancel: Cancel) -> Result<Isotonic, Error> {
        let mut clock = Clock::new(cancel);
        if x.len() != y.len() {
            return Err(Error::BadShape);
        }
        check_rows(x.len() as u64)?;
        all_finite(&x, &mut clock)?;
        all_finite(&y, &mut clock)?;
        let increasing = y[0] <= y[y.len() - 1];
        for from in (1..x.len()).step_by(PIECE) {
            clock.tick(2 * PIECE)?;
            if !(from..x.len().min(from + PIECE)).all(|i| x[i - 1] < x[i] && if increasing { y[i - 1] <= y[i] } else { y[i - 1] >= y[i] }) {
                return Err(Error::BadParameter("thresholds"));
            }
        }
        Ok(Isotonic { x, y, increasing, outside })
    }

    /// The points between which the function is linear; the x increase strictly.
    pub fn thresholds(&self) -> (&[f64], &[f64]) {
        (&self.x, &self.y)
    }

    pub fn increasing(&self) -> bool {
        self.increasing
    }

    /// The value at a point; None if it is outside the fitted range, or not finite. With a single threshold the function is constant everywhere.
    pub fn value(&self, x: f64) -> Option<f64> {
        let (xs, ys) = (&self.x, &self.y);
        if !x.is_finite() {
            return None;
        }
        if ys.len() == 1 {
            return Some(ys[0]);
        }
        let i = xs.partition_point(|&v| v <= x);
        if i == 0 {
            return None;
        }
        let (x0, y0) = (xs[i - 1], ys[i - 1]);
        if x == x0 {
            return Some(y0);
        }
        let (&x1, &y1) = (xs.get(i)?, ys.get(i)?);
        let mut t = (x - x0) / (x1 - x0);
        if !(x1 - x0).is_finite() {
            t = (x / 2.0 - x0 / 2.0) / (x1 / 2.0 - x0 / 2.0);
        }
        let rise = y1 - y0;
        let y = if rise.is_finite() { y0 + t * rise } else { y0 * (1.0 - t) + y1 * t };
        Some(y.clamp(y0.min(y1), y0.max(y1)))
    }

    pub fn predict(&self, x: &[f64], cancel: Cancel) -> Result<Vec<f64>, Error> {
        let mut clock = Clock::new(cancel);
        all_finite(x, &mut clock)?;
        mapped(x.len(), 32, &mut clock, |i| match (self.value(x[i]), self.outside) {
            (Some(y), _) => Ok(y),
            (None, Outside::Nan) => Ok(f64::NAN),
            (None, Outside::Clip) => Ok(self.clipped(x[i])),
            (None, Outside::Refuse) => Err(Error::Outside { row: i }),
        })
    }

    pub(crate) fn clipped(&self, x: f64) -> f64 {
        let last = self.x.len() - 1;
        self.value(x).unwrap_or(if x < self.x[0] { self.y[0] } else { self.y[last] })
    }
}
