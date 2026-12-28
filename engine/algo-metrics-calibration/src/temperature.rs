//! Temperature scaling: one inverse temperature for all logits, found between two points at which the sign of the derivative is certain.
use crate::util::{all_finite, check_labels, check_rows, check_weights, exponent, mapped, scaled, with_room, Clock, Two, PIECE, U};
use crate::{Cancel, Error};

/// The largest |logit| is at most the second number; the largest difference in a row, among all rows, is 0 or at least the first.
pub(crate) const LOGITS: (f64, f64) = (1e-200, 1e200);
/// Both ends of a range for the inverse temperature are in this one.
const LIMITS: (f64, f64) = (1e-100, 1e100);

/// e^-10 and e^10.
pub fn default_range() -> (f64, f64) {
    ((-10f64).exp(), 10f64.exp())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    /// One column z, for two classes with the logits -z and z.
    Scores,
    /// One column per class.
    Logits,
    /// Probabilities, one column per class, or one column p for the second of two classes, meaning (1 - p, p). Their logits are ln(p + 1e-12) without any rounding
    /// (1e-12 is the double next to it): status and bracket of a fit hold for the numbers p as given.
    Probabilities,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Minimum {
    /// The exact minimum on the range is in `bracket`. It can be an end of the range, if the sign of the derivative there is lost in rounding.
    Inside,
    /// The loss increases on the whole range: the lower end is its exact minimum there.
    Lower,
    /// The loss decreases on the whole range: the upper end is its exact minimum there. So it is if every label has the largest logit.
    Upper,
    /// All logits of each row are equal, and so the loss does not depend on the temperature.
    Flat,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Temperature {
    /// The inverse temperature, the factor of the logits.
    pub beta: f64,
    pub minimum: Minimum,
    /// Numbers around `beta` between which the exact minimum on the range lies, for the numbers as they were given to the fit, probabilities too. They can be far
    /// apart: look at their distance.
    pub bracket: (f64, f64),
}

/// The logits as given, or converted: those of probabilities less the largest one of their row.
struct Table<'a> {
    own: Vec<f64>,
    given: &'a [f64],
    classes: usize,
    /// Whether they are from probabilities, and so have rounding errors of their own.
    converted: bool,
}

/// ln(p + e) - ln(p + d + e) for e = 1e-12, the double: a relative error of at most 6 units 2^-53 if d and p have at most 1, but for subnormal results.
fn below(d: f64, p: f64) -> f64 {
    0.0 - (d / (p + 1e-12)).ln_1p()
}

impl Table<'_> {
    fn new<'a>(z: &'a [f64], classes: usize, kind: Kind, clock: &mut Clock) -> Result<Table<'a>, Error> {
        all_finite(z, clock)?;
        let two = classes == 1;
        if (kind == Kind::Scores && !two) || (kind == Kind::Logits && two) {
            return Err(Error::BadParameter("the kind and the number of columns do not fit"));
        }
        let limits = if kind == Kind::Probabilities { 0.0..=1.0 } else { -LOGITS.1..=LOGITS.1 };
        for piece in z.chunks(PIECE) {
            clock.tick(piece.len())?;
            if !piece.iter().all(|z| limits.contains(z)) {
                return Err(Error::OutOfRange);
            }
        }
        let mut own = Vec::new();
        match kind {
            Kind::Logits => {}
            Kind::Scores => {
                let len = z.len().checked_mul(2).ok_or(Error::TooLarge)?;
                own = mapped(len, 1, clock, |i| Ok(if i % 2 == 0 { -z[i / 2] } else { z[i / 2] }))?;
            }
            Kind::Probabilities if two => {
                let len = z.len().checked_mul(2).ok_or(Error::TooLarge)?;
                own = mapped(len, 8, clock, |i| {
                    let p = z[i / 2];
                    // The difference between p and 1 - p is rounded once.
                    let d = 2.0 * p - 1.0;
                    let smaller = (d > 0.0) == (i % 2 == 0);
                    Ok(if smaller { below(d.abs(), p.min(1.0 - p)) } else { 0.0 })
                })?;
            }
            Kind::Probabilities => {
                own = with_room(z.len())?;
                for row in z.chunks(classes) {
                    let mut top = 0.0;
                    for piece in row.chunks(PIECE) {
                        clock.tick(piece.len())?;
                        top = largest(piece).max(top);
                    }
                    for piece in row.chunks(PIECE) {
                        clock.tick(8 * piece.len())?;
                        own.extend(piece.iter().map(|&p| below(top - p, p)));
                    }
                }
            }
        }
        Ok(Table { own, given: z, classes: classes.max(2), converted: kind == Kind::Probabilities })
    }
    fn all(&self) -> &[f64] {
        if self.own.is_empty() { self.given } else { &self.own }
    }
    fn row(&self, i: usize) -> &[f64] {
        &self.all()[i * self.classes..(i + 1) * self.classes]
    }
}

struct Slope {
    /// The derivative of the loss by the inverse temperature, a bound for its rounding error, and the second derivative.
    value: f64,
    error: f64,
    second: f64,
}

struct Data<'a> {
    z: Table<'a>,
    labels: &'a [usize],
    w: Option<&'a [f64]>,
    shift: i32,
}

fn largest(row: &[f64]) -> f64 {
    row.iter().fold(f64::NEG_INFINITY, |a, &z| a.max(z))
}

impl Data<'_> {
    /// At the inverse temperature `beta` for logits divided by 2^shift.
    fn slope(&self, beta: f64, clock: &mut Clock) -> Result<Slope, Error> {
        let k = self.z.classes;
        // What the errors of the gaps themselves add, see SPEC.md; `least` is for gaps that are subnormal numbers.
        let (more, least) = if self.z.converted { (2.0, 4.0 * scaled(f64::from_bits(1), -self.shift)) } else { (1.0, 0.0) };
        let (mut value, mut error, mut second, mut lost) = (Two::default(), 0.0, 0.0, 0.0);
        let mut since = 0;
        for (i, &label) in self.labels.iter().enumerate() {
            since += 8 * k;
            if since >= PIECE {
                clock.tick(since)?;
                since = 0;
            }
            let w = self.w.map_or(1.0, |w| w[i]);
            if w == 0.0 {
                continue;
            }
            let row = self.z.row(i);
            let top = largest(row);
            // Gaps to the largest logit, and their mean and mean square under the probabilities; `off` is a mean of |gap| (1 + 2 beta |gap|).
            let (mut total, mut mean, mut square, mut off, mut wide) = (0.0, 0.0, 0.0, 0.0, 0.0);
            for piece in row.chunks(PIECE) {
                if k > PIECE {
                    clock.tick(8 * piece.len())?;
                }
                for &z in piece {
                    let gap = scaled(top - z, -self.shift);
                    let p = (-beta * gap).exp();
                    let g = p * gap;
                    total += p;
                    mean += g;
                    square += g * gap;
                    off += g * (beta * gap);
                    wide += p * (beta * gap);
                }
            }
            (mean, square, off, wide) = (mean / total, square / total, off / total, wide / total);
            let missed = scaled(top - row[label], -self.shift);
            value = value.plus(w * (missed - mean));
            error += w * ((2.0 * k as f64 + 16.0) * (mean + 0.25 * more * missed) + 4.0 * more * (off + mean * wide));
            lost += w * least;
            second += w * (square - mean * mean).max(0.0);
        }
        let value = value.value();
        // 1e-190: what was lost to underflow, for weights up to 1e100, is less.
        Ok(Slope { value, error: U * (error + 4.0 * value.abs()) * 1.01 + lost + 1e-190, second })
    }
}

impl Temperature {
    /// The factor in `range` with the least weighted cross-entropy of softmax(beta z). `z` has one row per label.
    pub fn fit(z: &[f64], classes: usize, labels: &[usize], weights: Option<&[f64]>, kind: Kind, range: (f64, f64), cancel: Cancel) -> Result<Temperature, Error> {
        let mut clock = Clock::new(cancel);
        let clock = &mut clock;
        check_labels(z.len(), classes, labels, classes.max(2), clock)?;
        check_rows(labels.len() as u64)?;
        check_weights(labels.len(), weights, clock)?;
        if !(LIMITS.0 <= range.0 && range.0 <= range.1 && range.1 <= LIMITS.1) {
            return Err(Error::BadParameter("range"));
        }
        let z = Table::new(z, classes, kind, clock)?;
        // The largest gap in a row, and whether each label has the largest logit.
        let (mut gap, mut right) = (0f64, true);
        for (i, &label) in labels.iter().enumerate() {
            clock.tick(2 * z.classes.min(PIECE))?;
            if weights.is_some_and(|w| w[i] == 0.0) {
                continue;
            }
            let row = z.row(i);
            let (mut low, mut high) = (row[0], row[0]);
            for piece in row.chunks(PIECE) {
                clock.tick(2 * piece.len())?;
                (low, high) = piece.iter().fold((low, high), |(a, b), &z| (a.min(z), b.max(z)));
            }
            gap = gap.max(high - low);
            right &= row[label] == high;
        }
        let done = |beta: f64, minimum| Ok(Temperature { beta, minimum, bracket: if minimum == Minimum::Flat { range } else { (beta, beta) } });
        if gap == 0.0 {
            return done(1f64.clamp(range.0, range.1), Minimum::Flat);
        }
        if gap < LOGITS.0 {
            return Err(Error::OutOfRange);
        }
        if right {
            return done(range.1, Minimum::Upper);
        }
        let shift = exponent(gap);
        let data = Data { z, labels, w: weights, shift };
        // From here on the factor belongs to the scaled gaps.
        let (first, last) = (scaled(range.0, shift), scaled(range.1, shift));
        let (mut low, mut high) = (first, last);
        let at = data.slope(low, clock)?;
        if at.value > at.error {
            return done(range.0, Minimum::Lower);
        }
        let at = data.slope(high, clock)?;
        if at.value < -at.error {
            return done(range.1, Minimum::Upper);
        }
        let mut beta = scaled(1f64.clamp(range.0, range.1), shift);
        let (mut step, mut at) = (f64::INFINITY, data.slope(beta, clock)?);
        // Newton's method; if a step leaves the interval or is not half as long as the one before, the middle in the logarithm.
        for _ in 0..200 {
            if at.value.abs() <= at.error {
                break;
            }
            if at.value < 0.0 { low = low.max(beta) } else { high = high.min(beta) }
            let mut next = beta - at.value / at.second;
            if !(low < next && next < high && (next - beta).abs() < step / 2.0) {
                next = low.sqrt() * high.sqrt();
            }
            step = (next - beta).abs();
            beta = next.clamp(low, high);
            if step <= 4.0 * U * beta {
                break;
            }
            at = data.slope(beta, clock)?;
        }
        // Points on both sides, as close as the error allows, where the sign is certain.
        for side in [-1.0, 1.0] {
            let mut away = (2.0 * at.error / at.second).max(4.0 * U * beta);
            while away < f64::INFINITY {
                let y = beta + side * away;
                if y <= low || y >= high {
                    break;
                }
                let there = data.slope(y, clock)?;
                if side * there.value > there.error {
                    if side < 0.0 { low = y } else { high = y }
                    break;
                }
                away *= 4.0;
            }
        }
        let back = |b: f64| scaled(b, -shift).clamp(range.0, range.1);
        Ok(Temperature { beta: back(beta), minimum: Minimum::Inside, bracket: (back(low), back(high)) })
    }

    /// The probabilities of the classes, row by row. A class with the largest logit has the largest probability.
    pub fn predict(&self, z: &[f64], classes: usize, kind: Kind, cancel: Cancel) -> Result<Vec<f64>, Error> {
        let mut clock = Clock::new(cancel);
        if classes == 0 || !z.len().is_multiple_of(classes) {
            return Err(Error::BadShape);
        }
        if !(LIMITS.0 <= self.beta && self.beta <= LIMITS.1) {
            return Err(Error::BadParameter("beta"));
        }
        let table = Table::new(z, classes, kind, &mut clock)?;
        let len = table.all().len();
        let mut out: Vec<f64> = with_room(len)?;
        for row in table.all().chunks(table.classes) {
            let start = out.len();
            let mut top = f64::NEG_INFINITY;
            for piece in row.chunks(PIECE) {
                clock.tick(piece.len())?;
                top = top.max(largest(piece));
            }
            let mut total = 0.0;
            for piece in row.chunks(PIECE) {
                clock.tick(8 * piece.len())?;
                for &z in piece {
                    let p = (-self.beta * (top - z)).exp();
                    total += p;
                    out.push(p);
                }
            }
            for piece in out[start..].chunks_mut(PIECE) {
                clock.tick(piece.len())?;
                piece.iter_mut().for_each(|p| *p /= total);
            }
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn random(s: &mut u64) -> u64 {
        *s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        *s >> 12
    }

    /// At beta = 1e-100 all probabilities are 1/k to all digits, and the derivative is a fraction: integers, for logits that are.
    #[test]
    fn bound_for_the_derivative() {
        let mut never = || false;
        let mut clock = Clock::new(&mut never);
        let (mut s, mut largest) = (1u64, 0f64);
        for t in 0..4000 {
            let (n, k) = (1 + t % 3, 2 + t % 40);
            let z: Vec<i64> = (0..n * k).map(|_| random(&mut s) as i64).collect();
            let labels: Vec<usize> = (0..n).map(|_| random(&mut s) as usize % k).collect();
            let real: Vec<f64> = z.iter().map(|&z| z as f64).collect();
            let data = Data { z: Table::new(&real, k, Kind::Logits, &mut clock).unwrap(), labels: &labels, w: None, shift: 52 };
            let at = data.slope(1e-100, &mut clock).unwrap();
            // k 2^52 times the derivative: the sum over the rows of the sum of z_j - z_label.
            let exact: i64 = (0..n).map(|i| z[i * k..(i + 1) * k].iter().map(|v| v - z[i * k + labels[i]]).sum::<i64>()).sum();
            let off = ((exact as i128 * (1 << 40)) as f64 / k as f64 / 2f64.powi(92) - at.value).abs();
            // The reference is rounded twice.
            assert!(off <= at.error + 2.0 * U * at.value.abs(), "{off:e} {:e}", at.error);
            largest = largest.max(off / at.error);
        }
        assert!(largest > 0.02, "{largest}");
    }

    /// Both derivatives for two weighted rows, and the bound of SPEC.md, by 60 digits: from `tools/fixed.py units`.
    #[test]
    fn fixed_slope() {
        let mut never = || false;
        let mut clock = Clock::new(&mut never);
        for (z, kind, value, second, bound) in [
            ([0.5, -1.0, 2.0, 1.5, 1.25, -0.5], Kind::Logits, 0.7672243923210539, 1.755569418763995, 5.577661611336861e-15),
            ([0.5, 0.125, 0.375, 0.25, 0.625, 0.125], Kind::Probabilities, -1.6414633716822653, 1.2108842478205721, 5.875309734924096e-15),
        ] {
            let data = Data { z: Table::new(&z, 3, kind, &mut clock).unwrap(), labels: &[0, 1], w: Some(&[1.0, 2.5]), shift: 0 };
            let at = data.slope(0.75, &mut clock).unwrap();
            assert!((at.value - value).abs() <= 1e-15 && (at.second - second).abs() <= 1e-14, "{} {}", at.value, at.second);
            // The code adds a little for rounding in the bound itself.
            assert!(bound <= at.error && at.error <= 1.2 * bound, "{:e} {bound:e}", at.error);
        }
    }

    /// Gaps of probabilities against the terms of the logarithm's series, for differences so small that three are enough, and against known logarithms.
    #[test]
    fn gaps_of_probabilities() {
        let mut s = 5u64;
        for _ in 0..20000 {
            let p = random(&mut s) as f64 / 2f64.powi(52);
            let q = p + 1e-7 * p * (random(&mut s) as f64 / 2f64.powi(52));
            let x = (q - p) / (p + 1e-12);
            let want = x - x * x / 2.0 + x * x * x / 3.0;
            assert!((-below(q - p, p) - want).abs() <= 12.0 * U * want, "{p} {q}");
        }
        assert!((below(1.0, 0.0) + 1e12f64.ln()).abs() < 1e-11);
        let mut never = || false;
        let mut clock = Clock::new(&mut never);
        let p = [0.75, 0.25, 0.5, 0.0, 1.0, 0.5 + 2f64.powi(-53) * 2.0];
        let t = Table::new(&p, 1, Kind::Probabilities, &mut clock).unwrap();
        let low = |i: usize, j: usize| t.row(i)[j];
        assert!((low(0, 0) + 3f64.ln()).abs() < 1e-11 && low(0, 1) == 0.0);
        assert!((low(1, 1) + 3f64.ln()).abs() < 1e-11 && low(1, 0) == 0.0);
        assert_eq!((low(2, 0), low(2, 1), low(3, 0), low(4, 1)), (0.0, 0.0, 0.0, 0.0));
        assert!(low(3, 1) < -27.0 && low(4, 0) < -27.0);
        assert!((low(5, 0) + 2f64.powi(-50)).abs() < 1e-26 && low(5, 1) == 0.0);
    }

    /// For probabilities the bound is at least the one derived in SPEC.md, with u ((2 K + 10) g + 7 (mean(g t) + g mean(t)) + 8 gap) for a row with a wrong label.
    #[test]
    fn bound_counts_the_logits() {
        let mut never = || false;
        let mut clock = Clock::new(&mut never);
        for (p, q) in [(0.4, 0.6), (0.49999, 0.50001), (1e-9, 1.0)] {
            let given = [p, q];
            let gap = (q + 1e-12f64).ln() - (p + 1e-12f64).ln();
            for beta in [1e-3, 1.0, 10.0, 100.0].map(|b| b / gap) {
                let data = Data { z: Table::new(&given, 2, Kind::Probabilities, &mut clock).unwrap(), labels: &[0], w: None, shift: 0 };
                let at = data.slope(beta, &mut clock).unwrap();
                let share = 1.0 / (1.0 + (beta * gap).exp());
                let (g, t) = (gap * share, beta * gap);
                let derived = U * (14.0 * g + 7.0 * (g * t + g * t * share) + 8.0 * gap);
                assert!(at.error >= derived, "{p} {q} {beta}: {:e} {derived:e}", at.error);
            }
        }
        // Gaps that are subnormal numbers.
        let data = Data { z: Table::new(&[1e-320, 0.0], 2, Kind::Probabilities, &mut clock).unwrap(), labels: &[0], w: None, shift: -1000 };
        assert!(data.slope(1.0, &mut clock).unwrap().error >= 4.0 * scaled(5e-324, 1000));
    }

    /// The sign of the derivative is certain at both ends of a bracket, if they are not those of the range.
    #[test]
    fn signs_at_the_bracket() {
        let mut never = || false;
        let mut s = 2u64;
        let mut inside = 0;
        for t in 0..500 {
            let (n, k) = (10 + t % 50, 2 + t % 4);
            let z: Vec<f64> = (0..n * k).map(|_| random(&mut s) as f64 / 2f64.powi(50)).collect();
            let labels: Vec<usize> = (0..n).map(|i| if random(&mut s) % 3 > 0 { (0..k).fold(0, |a, j| if z[i * k + j] > z[i * k + a] { j } else { a }) } else { random(&mut s) as usize % k }).collect();
            let fit = Temperature::fit(&z, k, &labels, None, Kind::Logits, default_range(), &mut never).unwrap();
            if fit.minimum != Minimum::Inside {
                continue;
            }
            inside += 1;
            let mut clock = Clock::new(&mut never);
            let data = Data { z: Table::new(&z, k, Kind::Logits, &mut clock).unwrap(), labels: &labels, w: None, shift: 0 };
            let (low, high) = (data.slope(fit.bracket.0, &mut clock).unwrap(), data.slope(fit.bracket.1, &mut clock).unwrap());
            // Scaling by powers of two changes no digit, but the absolute term.
            assert!(low.value < -low.error * 0.999 && high.value > high.error * 0.999, "{t}");
        }
        assert!(inside > 300);
    }
}
