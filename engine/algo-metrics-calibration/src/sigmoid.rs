//! Platt's sigmoid: Newton's method with backtracking on two parameters, and a bound for the distance from the minimum.
use crate::util::{all_finite, check_rows, check_weights, exponent, mapped, scaled, two_product, Clock, Two, PIECE, U};
use crate::{Cancel, Error};

/// Passes over the data after which a fit stops without a certificate.
const PASSES: usize = 400;

/// Second derivatives above this are so large that underflow in the sums does not matter (SPEC.md).
const TINY: f64 = 1e-270;
/// A bound for the error that is larger than this is not given.
const USEFUL: f64 = 1e-5;

/// P(positive | f) = 1 / (1 + exp(m(f))) with m(f) = slope (f 2^-shift - center) + offset. The center has two parts: between scores that are neighbouring doubles
/// there is no double.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Sigmoid {
    shift: i32,
    center: Two,
    slope: f64,
    offset: f64,
    error: Option<f64>,
}

/// Sums over the data at one pair (slope, offset).
#[derive(Default)]
struct Pass {
    loss: f64,
    ga: f64,
    gb: f64,
    /// Second derivatives, over the rows with |m| up to the limit, and the range of their scores.
    aa: f64,
    ab: f64,
    bb: f64,
    low: f64,
    high: f64,
    /// Whether there are rows beyond the limit.
    beyond: bool,
    /// Bounds for the rounding errors of `ga` and `gb`.
    ea: f64,
    eb: f64,
}

impl Pass {
    /// Whether a Newton step can be made from here.
    fn curved(&self) -> bool {
        self.bb > 0.0 && self.low < self.high
    }
}

struct Data<'a> {
    x: Vec<f64>,
    positive: &'a [bool],
    w: Option<&'a [f64]>,
    /// Target 1/(N + 2) of the other class, for the positive rows and for the negative ones.
    rest: [f64; 2],
}

impl Sigmoid {
    /// Fits (A, B) to scores, classes and weights; the targets are Platt's. Look at [`Sigmoid::error`]: with weights over very many powers of ten the fit can be
    /// far from the minimum, and then `error()` is None, though the result is `Ok`.
    pub fn fit(scores: &[f64], positive: &[bool], weights: Option<&[f64]>, cancel: Cancel) -> Result<Sigmoid, Error> {
        let mut clock = Clock::new(cancel);
        all_finite(scores, &mut clock)?;
        Self::fit_with(scores, positive, weights, &mut clock)
    }

    pub(crate) fn fit_with(scores: &[f64], positive: &[bool], weights: Option<&[f64]>, clock: &mut Clock) -> Result<Sigmoid, Error> {
        let n = scores.len();
        if positive.len() != n {
            return Err(Error::BadShape);
        }
        check_rows(n as u64)?;
        check_weights(n, weights, clock)?;
        let weight = |i: usize| weights.map_or(1.0, |w| w[i]);
        let (mut low, mut high, mut sums) = (f64::INFINITY, f64::NEG_INFINITY, [Two::default(); 2]);
        for from in (0..n).step_by(PIECE) {
            let to = n.min(from + PIECE);
            clock.tick(8 * (to - from))?;
            for i in (from..to).filter(|&i| weight(i) > 0.0) {
                (low, high) = (low.min(scores[i]), high.max(scores[i]));
                let s = &mut sums[positive[i] as usize];
                *s = s.plus(weight(i));
            }
        }
        let [n0, n1] = sums.map(Two::value);
        let rest = [1.0 / (n1 + 2.0), 1.0 / (n0 + 2.0)];
        if low == high || n0 == 0.0 || n1 == 0.0 {
            // One score, or one target: the mean target for all.
            let positives = n1 * ((n1 + 1.0) / (n1 + 2.0)) + n0 / (n0 + 2.0);
            let negatives = n0 * ((n0 + 1.0) / (n0 + 2.0)) + n1 / (n1 + 2.0);
            return Ok(Sigmoid { shift: 0, center: Two::default(), slope: 0.0, offset: (negatives / positives).ln(), error: Some(32.0 * U) });
        }
        let shift = exponent(low.abs().max(high.abs()));
        let x = mapped(n, 4, clock, |i| Ok(scaled(scores[i], -shift)))?;
        let data = Data { x, positive, w: weights, rest };
        let start = Sigmoid { shift, center: Two::default().plus(scaled(low, -shift) / 2.0).plus(scaled(high, -shift) / 2.0), slope: 0.0, offset: ((n0 + 1.0) / (n1 + 1.0)).ln(), error: None };
        data.minimum(start, clock)
    }

    /// m(f), the logarithm of (1 - p)/p.
    pub fn log_odds_against(&self, score: f64) -> f64 {
        if self.slope == 0.0 { self.offset } else { self.slope.mul_add(self.from_center(scaled(score, -self.shift)), self.offset) }
    }

    /// x - center, with a relative error of at most 2 u (to first order): the first difference is exact, or much larger than the second part.
    fn from_center(&self, x: f64) -> f64 {
        (x - self.center.0) - self.center.1
    }

    /// The same function with the center moved by `by`.
    fn moved(&self, by: f64) -> Sigmoid {
        Sigmoid { center: self.center.plus(by), offset: self.slope.mul_add(by, self.offset), ..*self }
    }

    /// A of P = 1 / (1 + exp(A f + B)), rounded. It overflows, or vanishes, if the scores are very small, or large.
    pub fn a(&self) -> f64 {
        scaled(self.slope, -self.shift)
    }

    /// B, rounded. If the scores are far from 0 compared with their differences, A f + B loses digits; `predict` does not use it.
    pub fn b(&self) -> f64 {
        two_product(self.slope, -self.center.0).plus(self.offset).plus(-self.slope * self.center.1).value()
    }

    /// The function in the form it is computed from, for a caller who keeps it and builds it again with [`Sigmoid::from_parts`]: the shift, both parts of the
    /// centre, slope and offset. `a` and `b` are not enough for that, since they are rounded.
    pub fn parts(&self) -> [f64; 5] {
        [self.shift as f64, self.center.0, self.center.1, self.slope, self.offset]
    }

    /// The function that gave these parts, without its bound.
    pub fn from_parts(parts: [f64; 5]) -> Result<Sigmoid, Error> {
        let [shift, high, low, slope, offset] = parts;
        if !parts.iter().all(|v| v.is_finite()) || shift.abs() > 1100.0 || shift.fract() != 0.0 {
            return Err(Error::BadParameter("parts"));
        }
        Ok(Sigmoid { shift: shift as i32, center: Two(high, low), slope, offset, error: None })
    }

    /// If there is one: a number e < 0.00001 such that for every score between the least and the largest one of positive weight m(f) differs from that of the exact
    /// minimum by at most e max(1, |m(f)|). None: no bound was found, and the fit is not to be trusted.
    pub fn error(&self) -> Option<f64> {
        self.error
    }

    /// The probabilities (negative, positive) of a score.
    pub fn probabilities(&self, score: f64) -> [f64; 2] {
        let m = self.log_odds_against(score);
        let e = (-m.abs()).exp();
        let (large, small) = (1.0 / (1.0 + e), e / (1.0 + e));
        if m >= 0.0 { [large, small] } else { [small, large] }
    }

    /// The probability of the positive class for each score. If [`Sigmoid::error`] is None these numbers can be far from those of the minimum.
    pub fn predict(&self, scores: &[f64], cancel: Cancel) -> Result<Vec<f64>, Error> {
        let mut clock = Clock::new(cancel);
        all_finite(scores, &mut clock)?;
        mapped(scores.len(), 8, &mut clock, |i| Ok(self.probabilities(scores[i])[1]))
    }
}

impl Data<'_> {
    fn pass(&self, z: &Sigmoid, clock: &mut Clock) -> Result<Pass, Error> {
        let (mut loss, mut ga, mut gb) = (Two::default(), Two::default(), Two::default());
        let mut s = Pass { low: f64::INFINITY, high: f64::NEG_INFINITY, ..Pass::default() };
        // Margins up to those of the targets, and 40 more: beyond them second derivatives are too small to matter.
        let limit = 40.0 - self.rest[0].min(self.rest[1]).ln();
        for from in (0..self.x.len()).step_by(PIECE) {
            let to = self.x.len().min(from + PIECE);
            clock.tick(32 * (to - from))?;
            for i in from..to {
                let w = self.w.map_or(1.0, |w| w[i]);
                if w == 0.0 {
                    continue;
                }
                let x = z.from_center(self.x[i]);
                let m = z.slope.mul_add(x, z.offset);
                // For a positive row the loss is log(1 + e^m) - r m, r = 1 - target, with the derivative 1/(1 + e^-m) - r. A negative row is a
                // positive one with -m for m.
                let (sign, rest) = if self.positive[i] { (1.0, self.rest[0]) } else { (-1.0, self.rest[1]) };
                let t = sign * m;
                let e = (-t.abs()).exp();
                let (large, small) = (1.0 / (1.0 + e), e / (1.0 + e));
                let (miss, value) = if t > 0.0 { (large, (1.0 - rest) * t + e.ln_1p()) } else { (small, e.ln_1p() - rest * t) };
                let g = sign * (w * (miss - rest));
                loss = loss.plus(w * value);
                ga = ga.plus(g * x);
                gb = gb.plus(g);
                let off = w * (rest + miss * (1.0 + m.abs() + z.offset.abs()));
                s.eb += off;
                s.ea += off * x.abs();
                if m.abs() <= limit {
                    let h = w * (large * small);
                    s.bb += h;
                    s.ab += h * x;
                    s.aa += h * x * x;
                    (s.low, s.high) = (s.low.min(x), s.high.max(x));
                } else {
                    s.beyond = true;
                }
            }
        }
        (s.loss, s.ga, s.gb) = (loss.value(), ga.value(), gb.value());
        (s.ea, s.eb) = (8.0 * U * s.ea, 8.0 * U * s.eb);
        Ok(s)
    }

    /// Algorithm 1 of Lin, Lin and Weng, without the term sigma, for equal scores have been set apart. Near the minimum, where function values no longer
    /// tell, full steps are taken unseen: `reach` <= 1/4 there, and SPEC.md shows that they converge.
    fn minimum(&self, mut z: Sigmoid, clock: &mut Clock) -> Result<Sigmoid, Error> {
        let mut at = self.pass(&z, clock)?;
        let (mut passes, mut moves) = (1, 0);
        let mut best = z;
        while passes < PASSES {
            // If the spread is a small difference of large numbers, first go to a better centre: the same function, written in another way.
            let mean = at.ab / at.bb;
            if at.aa - mean * at.ab <= 1e-3 * at.aa && moves < 3 && mean.is_finite() {
                z = z.moved(mean);
                at = self.pass(&z, clock)?;
                passes += 1;
                moves += 1;
                continue;
            }
            moves = 0;
            let Some(step) = Step::new(&at, &z) else { break };
            if let Some(e) = step.error {
                let before = best.error.unwrap_or(f64::INFINITY);
                if e < before {
                    best = Sigmoid { error: Some(e), ..z };
                }
                if e > before / 2.0 {
                    break;
                }
            }
            if step.reach <= 0.25 {
                z = step.take(&z, 1.0);
                at = self.pass(&z, clock)?;
                passes += 1;
                continue;
            }
            let mut size = 1.0;
            let mut found = None;
            while passes < PASSES && size > 1e-30 {
                let y = step.take(&z, size);
                let there = self.pass(&y, clock)?;
                passes += 1;
                if there.loss <= at.loss - 1e-4 * size * step.fall && there.curved() {
                    found = Some((y, there));
                    break;
                }
                size /= 2.0;
            }
            let Some(next) = found else { break };
            (z, at) = next;
        }
        Ok(if best.error.is_some_and(|e| e < USEFUL) { best } else { Sigmoid { error: None, ..z } })
    }
}

/// A Newton step, in the coordinates in which the second derivatives are diagonal: around the mean score weighted by them.
struct Step {
    /// The new centre minus the old one.
    move_by: f64,
    slope: f64,
    offset: f64,
    /// Minus the derivative of the loss along the step.
    fall: f64,
    /// kappa lambda of SPEC.md: below 1 there is a bound for the distance from the minimum.
    reach: f64,
    error: Option<f64>,
}

impl Step {
    fn new(p: &Pass, z: &Sigmoid) -> Option<Step> {
        let mean = p.ab / p.bb;
        let spread = p.aa - mean * p.ab;
        if !(p.bb > 0.0 && spread > 0.0 && mean.is_finite()) {
            return None;
        }
        let ga = p.ga - mean * p.gb;
        let (slope, offset) = (-ga / spread, -p.gb / p.bb);
        let fall = ga * ga / spread + p.gb * p.gb / p.bb;
        if !(fall.is_finite() && slope.is_finite() && offset.is_finite()) {
            return None;
        }
        let noise = (p.ea + mean.abs() * p.eb) / spread.sqrt() + p.eb / p.bb.sqrt();
        let far = (p.low - mean).abs().max((p.high - mean).abs());
        let kappa = (1.0 / p.bb + far * (far / spread)).sqrt();
        // The root of `fall`, without the squares of tiny derivatives.
        let length = (ga / spread.sqrt()).hypot(p.gb / p.bb.sqrt());
        let reach = 1.01 * kappa * (length + noise);
        // A spread that is still a small difference has lost digits, and so have the sums if one of the two is `TINY`.
        let error = (reach < 0.5 && spread > 1e-3 * p.aa && spread.min(p.bb) > TINY).then(|| {
            let distance = -(-reach).ln_1p() / kappa;
            let middle = z.slope.mul_add(mean, z.offset);
            // |x - mean| is at most |m(x) - middle| / |slope|, and at most `far` if that takes in all rows.
            let width = ((1.0 + middle.abs()) / z.slope.abs()).min(if p.beyond { f64::INFINITY } else { far });
            1.01 * distance * (1.0 / p.bb.sqrt() + width / spread.sqrt())
        });
        Some(Step { move_by: mean, slope, offset, fall, reach, error })
    }

    fn take(&self, z: &Sigmoid, size: f64) -> Sigmoid {
        let y = z.moved(self.move_by);
        Sigmoid { slope: y.slope + size * self.slope, offset: y.offset + size * self.offset, error: None, ..y }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn near(a: f64, b: f64, e: f64) {
        assert!((a - b).abs() <= e * b.abs(), "{a:e} {b:e}");
    }

    /// Loss, derivatives and rounding at one line for four weighted rows, and the bound that SPEC.md gives for sums that are given; numbers by 60 digits, from
    /// `tools/fixed.py units`.
    #[test]
    fn fixed_pass_and_step() {
        let mut never = || false;
        let mut clock = Clock::new(&mut never);
        let data = Data { x: vec![-1.0, -0.5, 0.25, 1.5], positive: &[false, true, false, true], w: Some(&[1.0, 2.0, 0.5, 1.5]), rest: [1.0 / 5.5, 1.0 / 3.5] };
        let z = Sigmoid { shift: 0, center: Two::default(), slope: -1.25, offset: 0.5, error: None };
        let p = data.pass(&z, &mut clock).unwrap();
        for (a, b) in [(p.loss, 4.105230850309791), (p.ga, -0.686718497024737), (p.gb, 1.2300794772942345), (p.aa, 0.7700433145444603), (p.ab, 0.08226982104453978), (p.bb, 0.8617006650736332), (p.ea, 4.242146277838142e-15), (p.eb, 6.005996895245475e-15)] {
            near(a, b, 1e-14);
        }
        assert_eq!((p.low, p.high, p.beyond), (-1.0, 1.5, false));
        let p = Pass { ga: 1e-9, gb: -2e-9, aa: 5.0, ab: 1.0, bb: 2.0, low: -1.5, high: 2.0, ea: 1e-16, eb: 2e-16, ..Pass::default() };
        for (slope, error) in [(1.5, 2.315792492141219e-09), (40.0, 1.6602188822335947e-09)] {
            let s = Step::new(&p, &Sigmoid { slope, offset: 0.25, ..z }).unwrap();
            for (a, b) in [(s.move_by, 0.5), (s.slope, -4.444444444444445e-10), (s.offset, 1e-9), (s.fall, 2.888888888888889e-18), (s.reach, 2.0231151628992386e-09), (s.error.unwrap(), error)] {
                near(a, b, 1e-14);
            }
        }
    }

    /// A slope's derivative of 1e-165 with the second derivative 1e-260 is 1e-35 long, and with scores 1e130 such lengths from the centre too far for a
    /// bound; its square is 0. With 1e-300 it is near enough.
    #[test]
    fn tiny_derivatives_are_not_squared() {
        let step = |ga: f64| Step::new(&Pass { ga, bb: 1.0, aa: 1e-260, low: -1.0, high: 1.0, ..Pass::default() }, &Sigmoid { shift: 0, center: Two::default(), slope: 1.0, offset: 0.0, error: None }).unwrap();
        assert!(step(1e-165).error.is_none() && step(1e-165).reach > 1e90);
        assert!(step(1e-300).error.is_some());
    }

    /// Moves a fit away from the minimum by known amounts: the bound must be at least the distance at each score, and not more than 30 times the largest.
    #[test]
    fn bound_away_from_the_minimum() {
        let mut never = || false;
        let mut clock = Clock::new(&mut never);
        let mut s = 7u64;
        let mut unit = || {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (s >> 11) as f64 / (1u64 << 53) as f64
        };
        let (mut given, mut loose) = (0, 0f64);
        for t in 0..2000 {
            let n = 5 + (unit() * 60.0) as usize;
            let mut f: Vec<f64> = (0..n).map(|_| unit() * 2.0 - 1.0).collect();
            if t % 4 == 0 {
                f.iter_mut().for_each(|f| *f = *f * *f * *f);
            }
            let positive: Vec<bool> = f.iter().map(|f| unit() < 0.5 + f / 2.5).collect();
            let z = Sigmoid::fit_with(&f, &positive, None, &mut clock).unwrap();
            if z.slope == 0.0 {
                continue;
            }
            let n1 = positive.iter().filter(|&&y| y).count() as f64;
            let data = Data { x: f.iter().map(|&f| scaled(f, -z.shift)).collect(), positive: &positive, w: None, rest: [1.0 / (n1 + 2.0), 1.0 / (n as f64 - n1 + 2.0)] };
            let size = 10f64.powf(-8.0 * unit());
            let y = Sigmoid { slope: z.slope + size * (unit() - 0.5), offset: z.offset + if t % 2 == 0 { size * (unit() - 0.5) } else { 0.0 }, ..z };
            let Some(e) = Step::new(&data.pass(&y, &mut clock).unwrap(), &y).and_then(|s| s.error) else { continue };
            let far = f.iter().map(|&f| (y.log_odds_against(f) - z.log_odds_against(f)).abs() / y.log_odds_against(f).abs().max(1.0)).fold(0.0, f64::max);
            assert!(far <= e * (1.0 + 1e-6) + 1e-13, "{far:e} {e:e}");
            (given, loose) = (given + 1, loose.max(e / far));
        }
        assert!(given > 1500 && loose < 30.0, "{given} {loose}");
    }
}
