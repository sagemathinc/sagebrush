//! Calibration of classifier scores (engine/algo-metrics-calibration), for lib/_packs/metrics_calibration.py: isotonic regression, Platt's
//! sigmoid, temperature scaling and calibration curves.

use algohost::*;
use calibration::{Bins, Convention, Direction, Isotonic, IsotonicParams, Kind, Minimum, Outside, Sigmoid, Temperature};

fn code(e: calibration::Error) -> i32 {
    use calibration::Error::*;
    match e {
        Cancelled => STOPPED,
        OutOfMemory => MEMORY,
        BadShape => own(0),
        NotFinite => own(1),
        BadWeight => own(2),
        BadLabel { .. } => own(3),
        OutOfRange => own(4),
        BadParameter(_) => own(5),
        Outside { .. } => own(6),
        TooLarge => own(7),
    }
}

/// Each number of `v` turned into another kind.
fn converted<T: Copy, U>(v: Vec<T>, f: impl Fn(T) -> U) -> Result<Vec<U>, i32> {
    let mut out = Vec::new();
    out.try_reserve_exact(v.len()).map_err(|_| MEMORY)?;
    for piece in v.chunks(1 << 20) {
        if stop() {
            return Err(STOPPED);
        }
        out.extend(piece.iter().map(|&x| f(x)));
    }
    Ok(out)
}

/// Where the runs of equal numbers in `v` start, and its length; and the sum of the weights in each run.
fn runs(v: &[f64], w: Option<&[f64]>) -> Result<(Vec<u32>, Vec<f64>), i32> {
    let new = |i: usize| i == 0 || v[i] != v[i - 1];
    let mut count = 0;
    for from in (0..v.len()).step_by(1 << 20) {
        if stop() {
            return Err(STOPPED);
        }
        count += (from..v.len().min(from + (1 << 20))).filter(|&i| new(i)).count();
    }
    let (mut starts, mut sums) = (Vec::new(), Vec::new());
    starts.try_reserve_exact(count + 1).map_err(|_| MEMORY)?;
    sums.try_reserve_exact(count).map_err(|_| MEMORY)?;
    let mut sum = 0.0;
    for i in 0..v.len() {
        if i % (1 << 20) == 0 && stop() {
            return Err(STOPPED);
        }
        if new(i) {
            if i > 0 {
                sums.push(sum);
            }
            starts.push(i as u32);
            sum = 0.0;
        }
        sum += w.map_or(1.0, |w| w[i]);
    }
    sums.push(sum);
    starts.push(v.len() as u32);
    Ok((starts, sums))
}

fn kind(n: f64) -> Result<Kind, i32> {
    [Kind::Scores, Kind::Logits, Kind::Probabilities].get(n as usize).copied().ok_or(HOST)
}

/// The monotone values nearest to y in the order given.  Arrays: y, its weights or None.  Numbers: 1 for rising values.
/// Results: the values; where each run of equal values starts, and the number of rows last (uint32); and each run's sum of weights.
pub const REGRESSION: Kernel = Kernel {
    name: "calibration-regression",
    what: "Isotonic regression",
    // (a block of 48 bytes for each row at most, and beside them the values; when the blocks are gone, a start of 4 bytes and a sum
    // of 8 for each run)
    need: |_, len| {
        let &[n, _] = len else { return Need::default() };
        Need { work: 56.0 * n + 16.0, largest: 48.0 * n + 16.0, results: 20.0 * n + 16.0 }
    },
    run: |call| {
        let [increasing] = call.numbers()?;
        let (y, w) = (call.f64s(0)?, call.f64s_or_none(1)?);
        let fit = calibration::isotonic_regression(&y, w.as_deref(), increasing != 0.0, &mut stop).map_err(code)?;
        let (starts, sums) = runs(&fit, w.as_deref())?;
        call.give_f64s(fit)?;
        let n = starts.len();
        call.give(Array::U32(starts), &[n])?;
        call.give_f64s(sums)
    },
};

/// The monotone function nearest to points.  Arrays: x, y, the weights or None.  Numbers: 1 for a rising function, the least
/// and the largest value allowed (NaN: any).  Results: the thresholds' x and their values.
pub const ISOTONIC: Kernel = Kernel {
    name: "calibration-isotonic",
    what: "Isotonic regression",
    // (a point has 24 bytes, twice while they are sorted; then beside them a block, 48, and at most one threshold, 16, for each
    // point; and the thresholds once more as two arrays, 16)
    need: |_, len| {
        let &[n, _, _] = len else { return Need::default() };
        Need { work: 104.0 * n, largest: 48.0 * n, results: 16.0 * n }
    },
    run: |call| {
        let [increasing, low, high] = call.numbers()?;
        let (x, y, w) = (call.f64s(0)?, call.f64s(1)?, call.f64s_or_none(2)?);
        let params = IsotonicParams {
            direction: if increasing != 0.0 { Direction::Increasing } else { Direction::Decreasing },
            low: (!low.is_nan()).then_some(low),
            high: (!high.is_nan()).then_some(high),
            outside: Outside::Nan,
        };
        let fit = Isotonic::fit(&x, &y, w.as_deref(), &params, &mut stop).map_err(code)?;
        drop((x, y, w));
        let (a, b) = fit.thresholds();
        call.give_f64s(a.to_vec())?;
        call.give_f64s(b.to_vec())
    },
};

/// The function through thresholds at points.  Arrays: the thresholds' x, their values, the points.  Numbers: 1 to take the value
/// at the nearer end outside the thresholds, 0 for NaN there.  Result: the values.
pub const VALUES: Kernel = Kernel {
    name: "calibration-values",
    what: "Isotonic regression's predict",
    need: |_, len| {
        let &[_, _, n] = len else { return Need::default() };
        Need { work: 8.0 * n, largest: 8.0 * n, results: 8.0 * n }
    },
    run: |call| {
        let [clip] = call.numbers()?;
        let outside = if clip != 0.0 { Outside::Clip } else { Outside::Nan };
        let f = Isotonic::from_thresholds(call.f64s(0)?, call.f64s(1)?, outside, &mut stop).map_err(code)?;
        let points = call.f64s(2)?;
        call.give_f64s(f.predict(&points, &mut stop).map_err(code)?)
    },
};

/// Whether y tends to rise with x: the sign of Spearman's correlation.  Arrays: x, y.  Result: [1] if it isn't negative, else [0].
pub const INCREASES: Kernel = Kernel {
    name: "calibration-increases",
    what: "Spearman's correlation",
    // (the second list of ranks beside the first: 8 bytes a row each, and 16 a row twice to sort; the first one may lie where the
    // second's sort would have found room, so 16 more)
    need: |_, len| {
        let &[n, _] = len else { return Need::default() };
        Need { work: 64.0 * n, largest: 16.0 * n, results: 8.0 }
    },
    run: |call| {
        let [] = call.numbers()?;
        let (x, y) = (call.f64s(0)?, call.f64s(1)?);
        let up = calibration::increases(&x, &y, &mut stop).map_err(code)?;
        call.give_f64s(vec![up as u8 as f64])
    },
};

/// Platt's sigmoid 1/(1 + exp(A f + B)).  Arrays: the scores f, 1 for each positive row (uint8), the weights or None.  Result: A, B, the
/// bound for the error of A f + B (NaN: none was found), and the five parts the function is computed from.
pub const SIGMOID: Kernel = Kernel {
    name: "calibration-sigmoid",
    what: "Platt's sigmoid",
    // (the scaled scores, and the classes as bool)
    need: |_, len| {
        let &[n, _, _] = len else { return Need::default() };
        Need { work: 9.0 * n + 64.0, largest: 8.0 * n + 64.0, results: 64.0 }
    },
    run: |call| {
        let [] = call.numbers()?;
        let (scores, positive, w) = (call.f64s(0)?, converted(call.u8s(1)?, |y| y != 0)?, call.f64s_or_none(2)?);
        let fit = Sigmoid::fit(&scores, &positive, w.as_deref(), &mut stop).map_err(code)?;
        let mut all = vec![fit.a(), fit.b(), fit.error().unwrap_or(f64::NAN)];
        all.extend(fit.parts());
        call.give_f64s(all)
    },
};

/// P(positive) by a sigmoid.  Arrays: its five parts, the scores.  Result: the probabilities.
pub const SIGMOID_VALUES: Kernel = Kernel {
    name: "calibration-sigmoid-values",
    what: "Platt's sigmoid",
    need: |_, len| {
        let &[_, n] = len else { return Need::default() };
        Need { work: 8.0 * n, largest: 8.0 * n, results: 8.0 * n }
    },
    run: |call| {
        let [] = call.numbers()?;
        let parts = call.f64s(0)?.try_into().map_err(|_| HOST)?;
        let scores = call.f64s(1)?;
        call.give_f64s(Sigmoid::from_parts(parts).map_err(code)?.predict(&scores, &mut stop).map_err(code)?)
    },
};

/// The bytes of the logits made from a table of a kind (0 one column of scores, 1 logits, 2 probabilities): two for each number of
/// a single column.
fn logits(kind: f64, columns: f64, numbers: f64) -> f64 {
    if kind == 1.0 { 0.0 } else if columns == 1.0 { 16.0 * numbers } else { 8.0 * numbers }
}

/// The inverse temperature with the least cross-entropy.  Arrays: the table, row by row, the classes' numbers (uint32), the weights
/// or None.  Numbers: the columns, the kind of table (above), the range allowed.  Result: the inverse temperature, both ends of a
/// bracket for it, and how it was found (0 inside, 1 lower end, 2 upper end, 3 any does).
pub const TEMPERATURE: Kernel = Kernel {
    name: "calibration-temperature",
    what: "Temperature scaling",
    // (the logits, and the labels as usize)
    need: |x, len| {
        let (&[columns, kind, _, _], &[z, n, _]) = (x, len) else { return Need::default() };
        let own = logits(kind, columns, z);
        Need { work: own + 4.0 * n + 32.0, largest: own.max(4.0 * n) + 32.0, results: 32.0 }
    },
    run: |call| {
        let [columns, k, low, high] = call.numbers()?;
        let (z, labels, w) = (call.f64s(0)?, converted(call.u32s(1)?, |y| y as usize)?, call.f64s_or_none(2)?);
        let t = Temperature::fit(&z, columns as usize, &labels, w.as_deref(), kind(k)?, (low, high), &mut stop).map_err(code)?;
        let how = match t.minimum {
            Minimum::Inside => 0.0,
            Minimum::Lower => 1.0,
            Minimum::Upper => 2.0,
            Minimum::Flat => 3.0,
        };
        call.give_f64s(vec![t.beta, t.bracket.0, t.bracket.1, how])
    },
};

/// The softmax of the scaled logits.  Array: the table.  Numbers: the columns, the kind of table, the inverse temperature.  Result: the
/// probabilities, a column for each class.
pub const SOFTMAX: Kernel = Kernel {
    name: "calibration-softmax",
    what: "Temperature scaling",
    need: |x, len| {
        let (&[columns, kind, _], &[z]) = (x, len) else { return Need::default() };
        let out = if columns == 1.0 { 16.0 * z } else { 8.0 * z };
        Need { work: logits(kind, columns, z) + out, largest: out, results: out }
    },
    run: |call| {
        let [columns, k, beta] = call.numbers()?;
        let z = call.f64s(0)?;
        let t = Temperature { beta, minimum: Minimum::Inside, bracket: (beta, beta) };
        let p = t.predict(&z, columns as usize, kind(k)?, &mut stop).map_err(code)?;
        let classes = (columns as usize).max(2);
        let rows = p.len() / classes;
        call.give(Array::F64(p), &[rows, classes])
    },
};

/// A calibration curve.  Arrays: the probabilities, 1 for each positive row (uint8).  Numbers: the bins, 1 for quantiles as edges, 1
/// for scikit-learn's edges (0: the exact ones).  Results, for the bins that aren't empty: the share of positives, the mean
/// probability, how many rows; and [expected, maximum] calibration error.
pub const CURVE: Kernel = Kernel {
    name: "calibration-curve",
    what: "The calibration curve",
    // (a bin has an edge, 8 bytes, and its sums, 32; one that isn't empty 40 in the curve and 24 in the three results; the rows
    // have a bool, and with quantiles they are sorted, 8 bytes twice)
    need: |x, len| {
        let (&[bins, quantile, _], &[n, _]) = (x, len) else { return Need::default() };
        let full = bins.min(n);
        Need {
            work: 40.0 * bins + 64.0 * full + n * (1.0 + 16.0 * quantile) + 16.0,
            largest: (32.0 * bins).max(40.0 * full).max(8.0 * n * quantile) + 16.0,
            results: 24.0 * full + 16.0,
        }
    },
    run: |call| {
        let [bins, quantile, theirs] = call.numbers()?;
        let (p, positive) = (call.f64s(0)?, converted(call.u8s(1)?, |y| y != 0)?);
        let m = bins as usize;
        let bins = if quantile != 0.0 { Bins::Quantile(m) } else { Bins::Uniform(m) };
        let convention = if theirs != 0.0 { Convention::ScikitLearn } else { Convention::Exact };
        let c = calibration::calibration_curve(&p, &positive, bins, convention, &mut stop).map_err(code)?;
        call.give_f64s(c.bins.iter().map(|b| b.share).collect())?;
        call.give_f64s(c.bins.iter().map(|b| b.mean_score).collect())?;
        call.give_f64s(c.bins.iter().map(|b| b.count as f64).collect())?;
        call.give_f64s(vec![c.expected_error, c.maximum_error])
    },
};
