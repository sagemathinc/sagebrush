//! Scores of a model from ranks and probabilities (engine/algo-metrics-rank-metrics), for lib/_packs/metrics_rank_metrics.py.
//! (the crate and this module have one name, so the crate's is written ::rank_metrics)

use ::rank_metrics::*;
use algohost::*;

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::Memory => MEMORY,
        Error::Length => HOST,
        Error::TooMany => own(0),
        Error::Nan(_) => own(1),
        Error::Weight(_) => own(2),
        Error::Relevance(_) => own(3),
        Error::Probability(_) => own(4),
        Error::Class(_) => own(5),
        Error::Classes => own(6),
        Error::MaxFpr => own(7),
        Error::K => own(8),
        Error::Empty => own(9),
        Error::OneClass => own(10),
    }
}

/// Labels, given as bytes.
fn labels(call: &mut Call, i: usize) -> Result<Vec<bool>, i32> {
    Ok(call.u8s(i)?.into_iter().map(|b| b != 0).collect())
}

/// Class numbers, given as uint32.
fn classes(call: &mut Call, i: usize) -> Result<Vec<usize>, i32> {
    Ok(call.u32s(i)?.into_iter().map(|c| c as usize).collect())
}

/// Bytes for the ranking of n points, at most: the keys of the two classes (8 a point, 16 with a weight) and the sort's second
/// copy of them; for each distinct score the score, two sums and a flag (25), with weights also the sums' low parts (41).
fn ranking(n: f64, weighted: bool) -> f64 {
    n * if weighted { 32.0 + 41.0 } else { 16.0 + 25.0 }
}

/// One ranking's curve.  Arrays: labels (uint8), scores, weights or None.  Numbers: 0 for the cumulated weights (false
/// positives, true positives, scores falling), 1 for the ROC curve, 2 for precision-recall (recall first), 3 for the
/// detection error curve; 1 to leave out points in between.  Results: x, y, the thresholds, and [0], or [1] without
/// negatives, or [2] without positives.
pub const CURVE: Kernel = Kernel {
    name: "rank-curve",
    what: "Ranking the scores",
    // (the labels again, the ranking, and the curve: three numbers a point, and one point more)
    need: |_, len| {
        let &[n, _, w] = len else { return Need::default() };
        let curve = 24.0 * (n + 1.0);
        Need { work: n + ranking(n, w > 0.0) + curve, largest: (if w > 0.0 { 16.0 } else { 8.0 }) * (n + 1.0), results: curve }
    },
    run: |call| {
        let [kind, drop_some] = call.numbers()?;
        let (y, scores, weights) = (labels(call, 0)?, call.f64s(1)?, call.f64s_or_none(2)?);
        let r = Ranking::new(&y, &scores, weights.as_deref(), &mut stop).map_err(code)?;
        drop((y, scores, weights));
        let some = drop_some != 0.0;
        let status = r.status();
        let (x, y, t) = match kind as u32 {
            0 => (r.fp().to_vec(), r.tp().to_vec(), r.thresholds().to_vec()),
            k => {
                let c = match k {
                    1 => r.roc(some, &mut stop),
                    2 => r.precision_recall(some, &mut stop),
                    3 => r.det(some, &mut stop),
                    _ => return Err(HOST),
                }
                .map_err(code)?;
                (c.x, c.y, c.thresholds)
            }
        };
        for v in [x, y, t] {
            call.give_f64s(v)?;
        }
        call.give_f64s(vec![match status {
            Status::Defined => 0.0,
            Status::OnlyPositives => 1.0,
            Status::OnlyNegatives => 2.0,
        }])
    },
};

/// An area for each column or row of a matrix, and their mean.  Arrays: labels (uint8) and scores, row by row, the rows'
/// weights or None.  Numbers: columns; 0 for the area under the ROC curve, 1 for the average precision, 2 for the
/// standardized partial area; 0 for columns alike, 1 for columns by their positives, 2 for all cells at once, 3 for rows;
/// the partial area's largest false positive rate.  Results: the parts, their weights, [the mean].
pub const AVERAGE: Kernel = Kernel {
    name: "rank-average",
    what: "Ranking the scores",
    // (the labels again, one ranking at a time of a column, a row or all cells, and two numbers a part)
    need: |x, len| {
        let (&[cols, _, how, _], &[cells, _, w]) = (x, len) else { return Need::default() };
        let rows = cells / cols.max(1.0);
        let (points, parts) = if how == 2.0 { (cells, 1.0) } else if how == 3.0 { (cols, rows) } else { (rows, cols) };
        let weighted = w > 0.0 && how != 3.0;
        Need {
            work: cells + ranking(points, weighted) + 16.0 * parts,
            largest: cells.max((if weighted { 16.0 } else { 8.0 }) * points).max(8.0 * parts),
            results: 16.0 * parts + 8.0,
        }
    },
    run: |call| {
        let [cols, measure, how, limit] = call.numbers()?;
        let (y, scores, weights) = (labels(call, 0)?, call.f64s(1)?, call.f64s_or_none(2)?);
        let measure = match measure as u32 {
            0 => Measure::RocAuc,
            1 => Measure::AveragePrecision,
            2 => Measure::PartialAuc(limit),
            _ => return Err(HOST),
        };
        let how = match how as u32 {
            0 => Average::Macro,
            1 => Average::Weighted,
            2 => Average::Micro,
            3 => Average::Samples,
            _ => return Err(HOST),
        };
        let a = average(&y, &scores, cols as usize, weights.as_deref(), measure, how, &mut stop).map_err(code)?;
        call.give_f64s(a.parts)?;
        call.give_f64s(a.weights)?;
        call.give_f64s(vec![a.mean])
    },
};

/// The area under the ROC curve over pairs of classes.  Arrays: class numbers (uint32), scores with a column for each
/// class.  Numbers: classes, 1 to weigh a pair by its rows.  Result: [the mean].
pub const PAIRS: Kernel = Kernel {
    name: "rank-pairs",
    what: "Comparing the classes in pairs",
    // (the class numbers again: 4 a row; the rows of each class, in lists that double: 8 a row, and as much again for
    // those they grew from; a list, its smallest buffer and a sum for each class: 60; 16 for a pair; one ranking, of all
    // rows at most)
    need: |x, len| {
        let (&[k, _], &[n, _]) = (x, len) else { return Need::default() };
        let pairs = k * (k - 1.0) / 2.0;
        Need { work: 20.0 * n + 60.0 * k + 16.0 * pairs + ranking(n, false), largest: (8.0 * n).max(8.0 * pairs).max(16.0 * k), results: 8.0 }
    },
    run: |call| {
        let [k, prevalence] = call.numbers()?;
        let (y, scores) = (classes(call, 0)?, call.f64s(1)?);
        let scheme = if prevalence != 0.0 { Scheme::OvoPrevalence } else { Scheme::Ovo };
        let a = multiclass_auc(&y, &scores, k as usize, None, scheme, &mut stop).map_err(code)?;
        call.give_f64s(vec![a.mean])
    },
};

/// Log loss and Brier score.  Arrays: class numbers (uint32), or for one column labels (0 or 1, uint32); probabilities;
/// weights or None.  Numbers: columns (1: the probability of 1); 1 for the Brier score; 1 for probabilities that came as
/// float32.  Result: [weighted mean, weighted sum, rows whose probabilities don't add up to 1 (0 for one column)].  Nothing is halved.
pub const LOSS: Kernel = Kernel {
    name: "rank-loss",
    what: "Comparing probabilities",
    // (the class numbers again)
    need: |_, len| {
        let &[n, ..] = len else { return Need::default() };
        Need { work: 4.0 * n, largest: 4.0 * n, results: 24.0 }
    },
    run: |call| {
        let [cols, is_brier, single] = call.numbers()?;
        let precision = if single != 0.0 { Precision::Single } else { Precision::Double };
        let (p, weights) = (call.f64s(1)?, call.f64s_or_none(2)?);
        let w = weights.as_deref();
        let (mean, sum, off) = if cols == 1.0 {
            let y: Vec<bool> = call.u32s(0)?.into_iter().map(|c| c != 0).collect();
            let l = if is_brier != 0.0 { binary_brier(&y, &p, w, &mut stop) } else { binary_log_loss(&y, &p, w, precision, &mut stop) }.map_err(code)?;
            (l.mean, l.sum, 0)
        } else {
            let y = classes(call, 0)?;
            if is_brier != 0.0 {
                let l = brier(&y, &p, cols as usize, w, Halve::No, &mut stop).map_err(code)?;
                (l.mean, l.sum, rows_off(&p, cols as usize, w, precision, &mut stop).map_err(code)?)
            } else {
                let l = log_loss(&y, &p, cols as usize, w, precision, &mut stop).map_err(code)?;
                (l.mean, l.sum, l.off)
            }
        };
        call.give_f64s(vec![mean, sum, off as f64])
    },
};

fn ties(x: f64) -> Ties {
    if x == 0.0 {
        Ties::Average
    } else {
        Ties::Last
    }
}

/// One number a row.  Arrays: what is right: relevances (float64) for 0 and 1, class numbers (uint32) for 2, labels (uint8)
/// for 3 to 5; scores, row by row; weights or None.  Numbers: 0 DCG, 1 NDCG, 2 top-k accuracy, 3 coverage, 4 ranking loss,
/// 5 ranking average precision; columns; k, or 0 for all; 0 to average over tied scores, 1 to put the last column first.
/// Results: the rows' numbers, [their weighted mean].
pub const ROWS: Kernel = Kernel {
    name: "rank-rows",
    what: "Ranking the rows",
    // (the class numbers or labels again; the discounts; a row's columns in order: 16 each, and the sort's copy of them;
    // the rows' numbers)
    need: |x, len| {
        let (&[kind, cols, ..], &[right, scores, _]) = (x, len) else { return Need::default() };
        let rows = scores / cols.max(1.0);
        let again = if kind == 2.0 { 4.0 * right } else if kind > 2.0 { right } else { 0.0 };
        Need { work: again + 40.0 * cols + 8.0 * rows, largest: again.max(16.0 * cols).max(8.0 * rows), results: 8.0 * rows + 8.0 }
    },
    run: |call| {
        let [kind, cols, k, order] = call.numbers()?;
        let (cols, first) = (cols as usize, if k == 0.0 { None } else { Some(k as usize) });
        let (scores, weights) = (call.f64s(1)?, call.f64s_or_none(2)?);
        let (s, w, by) = (&scores[..], weights.as_deref(), ties(order));
        let r = match kind as u32 {
            0 => dcg(&call.f64s(0)?, s, cols, first, by, w, &mut stop),
            1 => ndcg(&call.f64s(0)?, s, cols, first, by, w, &mut stop),
            2 => top_k(&classes(call, 0)?, s, cols, first.unwrap_or(cols), by, w, &mut stop),
            3 => coverage(&labels(call, 0)?, s, cols, w, &mut stop),
            4 => ranking_loss(&labels(call, 0)?, s, cols, w, &mut stop),
            5 => ranking_average_precision(&labels(call, 0)?, s, cols, w, &mut stop),
            _ => return Err(HOST),
        }
        .map_err(code)?;
        call.give_f64s(r.rows)?;
        call.give_f64s(vec![r.mean])
    },
};
