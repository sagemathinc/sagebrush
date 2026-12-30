//! MATLAB's outliers, moving deviations, weighted least squares and trends (engine/algo-resistant-base-stats), for
//! lib/_packs/resistant_base_stats.py.
//!
//! Matrices go column by column, and each column is a vector of its own.  A window is three numbers: 0 and a length (the third is not
//! looked at), or 1 and the two distances before and after.  Where a list of sample points may be None, the rows are 1 apart.

use algohost::*;
use sagebrush_stats_small::*;

/// The errors of the Python side, in its order; the others are its own mistakes.
fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::TooLarge(_) => MEMORY,
        Error::NotSemidefinite => own(0),
        Error::Inconsistent => own(1),
        Error::NotFinite(_) => own(2),
        Error::Shape(_) | Error::Argument(_) => HOST,
    }
}

fn window(kind: f64, a: f64, b: f64) -> Window {
    if kind == 0.0 { Window::Length(a) } else { Window::Around(a, b) }
}

fn flag(omit: f64) -> NanFlag {
    if omit == 0.0 { NanFlag::Include } else { NanFlag::Omit }
}

/// The columns of a matrix; the Python side sends none that is empty.
fn columns(x: &[f64], rows: usize) -> Result<std::slice::ChunksExact<'_, f64>, i32> {
    if rows == 0 || x.len() % rows != 0 { Err(HOST) } else { Ok(x.chunks_exact(rows)) }
}

/// An empty list with room for n items.
fn list<T>(n: usize) -> Result<Vec<T>, i32> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| MEMORY)?;
    Ok(v)
}

/// Which elements are outliers in their column.  Arrays: the matrix, the sample points or None.  Numbers: rows, method (0 median, 1 mean,
/// 2 quartiles, 3 percentiles, 4 grubbs, 5 gesd, 6 movmedian, 7 movmean), two numbers of the method (the percentiles; the most outliers of
/// gesd or NaN; the window's two), the window's kind, the threshold factor or NaN.  Results: columns x rows flags (uint8); the lower and
/// upper thresholds and the centers (NaN where the method has none), columns x 1, or columns x rows for the moving methods.
pub const OUTLIERS: Kernel = Kernel {
    name: "outliers",
    what: "finding outliers",
    // For one column: a moving method's windows, ranks, tree and queues, or a test's sorted values and up to three trees of moments
    // (40 bytes for each of up to 4 nodes an element), and its steps; then flags and thresholds of all.
    need: |x, len| {
        let (&[rows, method, ..], &[cells, _]) = (x, len) else { return Need::default() };
        let results = cells + 24.0 * if method >= 6.0 { cells } else { cells / rows.max(1.0) };
        Need { work: if method == 4.0 || method == 5.0 { 640.0 } else { 320.0 } * rows + 8.0 * cells + results + 65536.0, largest: (160.0 * rows).max(8.0 * cells), results }
    },
    run: |call| {
        let [rows, method, p, q, kind, factor] = call.numbers()?;
        let (x, points) = (call.f64s(0)?, call.f64s_or_none(1)?);
        let rows = rows as usize;
        let method = match method as u32 {
            0 => Method::Median,
            1 => Method::Mean,
            2 => Method::Quartiles,
            3 => Method::Percentiles(p, q),
            4 => Method::Grubbs,
            5 => Method::Gesd((!p.is_nan()).then_some(p as usize)),
            6 => Method::MovMedian(window(kind, p, q)),
            _ => Method::MovMean(window(kind, p, q)),
        };
        let columns = columns(&x, rows)?;
        let (n, each) = (columns.len(), if matches!(method, Method::MovMedian(_) | Method::MovMean(_)) { rows } else { 1 });
        let mut flags = list(x.len())?;
        let (mut lower, mut upper, mut center) = (list(n * each)?, list(n * each)?, list(n * each)?);
        for c in columns {
            let o = is_outlier(c, method, (!factor.is_nan()).then_some(factor), points.as_deref(), Cancel::new(&stop)).map_err(code)?;
            flags.extend(o.flags.iter().map(|&f| u8::from(f)));
            lower.extend(o.lower);
            upper.extend(o.upper);
            match o.center {
                Some(m) => center.extend(m),
                None => center.resize(center.len() + each, f64::NAN),
            }
        }
        call.give(Array::U8(flags), &[n, rows])?;
        call.give(Array::F64(lower), &[n, each])?;
        call.give(Array::F64(upper), &[n, each])?;
        call.give(Array::F64(center), &[n, each])
    },
};

/// The marked elements replaced from their column.  Arrays: the matrix, the marks (uint8), the sample points or None.  Numbers: rows, how (0
/// previous, 1 next, 2 nearest, 3 linear, 4 spline, 5 pchip, 6 makima).  Result: columns x rows values.
pub const FILL: Kernel = Kernel {
    name: "fill-outliers",
    what: "replacing outliers",
    // For one column its copy, the marks, the known places and at most a dozen lists of a curve.
    need: |x, len| {
        let (&[rows, _], &[cells, ..]) = (x, len) else { return Need::default() };
        Need { work: 160.0 * rows + 17.0 * cells, largest: 8.0 * cells, results: 8.0 * cells }
    },
    run: |call| {
        let [rows, how] = call.numbers()?;
        let (x, marks, points) = (call.f64s(0)?, call.u8s(1)?, call.f64s_or_none(2)?);
        let rows = rows as usize;
        let how = *[Fill::Previous, Fill::Next, Fill::Nearest, Fill::Linear, Fill::Spline, Fill::Pchip, Fill::Makima].get(how as usize).ok_or(HOST)?;
        let columns = columns(&x, rows)?;
        if marks.len() != x.len() {
            return Err(HOST);
        }
        let n = columns.len();
        let mut out = list(x.len())?;
        for (c, m) in columns.zip(marks.chunks_exact(rows)) {
            if stop() {
                return Err(STOPPED);
            }
            let mut marked = list(rows)?;
            marked.extend(m.iter().map(|&v| v != 0));
            out.extend(fill_outliers(c, &marked, None, how, points.as_deref()).map_err(code)?);
        }
        call.give(Array::F64(out), &[n, rows])
    },
};

/// The moving median absolute deviation of each column.  Arrays: the matrix, the sample points or None.  Numbers: rows, the window, whether
/// NaN is left out, the ends (0 shrink, 1 discard, 2 a value), that value.  Result: columns x (rows, or fewer with discard) values.
pub const MOVMAD: Kernel = Kernel {
    name: "movmad",
    what: "a moving deviation",
    need: |x, len| {
        let (&[rows, ..], &[cells, _]) = (x, len) else { return Need::default() };
        Need { work: 200.0 * rows + 16.0 * cells + 65536.0, largest: (24.0 * rows).max(8.0 * cells), results: 8.0 * cells }
    },
    run: |call| {
        let [rows, kind, a, b, omit, ends, value] = call.numbers()?;
        let (x, points) = (call.f64s(0)?, call.f64s_or_none(1)?);
        let ends = match ends as u32 {
            0 => Endpoints::Shrink,
            1 => Endpoints::Discard,
            _ => Endpoints::Value(value),
        };
        let columns = columns(&x, rows as usize)?;
        let n = columns.len();
        let mut out = list(x.len())?;
        for c in columns {
            out.extend(movmad(c, window(kind, a, b), flag(omit), ends, points.as_deref(), Cancel::new(&stop)).map_err(code)?);
        }
        let left = out.len() / n.max(1);
        call.give(Array::F64(out), &[n, left])
    },
};

/// Least squares with weights or a covariance.  Arrays: A (m by n), b (m by p), the weights or None, the covariance matrix (m by m) or
/// None.  Numbers: m, n, p, whether to use the orthogonal form.  Results: x and its standard errors (p x n), the mean squared errors, the
/// covariance of x (n x n; empty unless p = 1), the rank.
pub const LSCOV: Kernel = Kernel {
    name: "lscov",
    what: "weighted least squares",
    // A dozen matrices of A's size beside b, the same of C's when there is one, and of n by n.
    need: |x, len| {
        let (&[m, n, p, _], &[a, b, w, c]) = (x, len) else { return Need::default() };
        let square = if p == 1.0 { n * n } else { 0.0 };
        let results = 8.0 * (2.0 * n * p + p + square + 1.0);
        Need { work: 8.0 * (12.0 * (a + b + c) + 6.0 * n * n + 6.0 * n * p + 40.0 * (m + n + p) + w) + results, largest: 8.0 * a.max(b).max(c).max(n * n).max(n * p).max(2.0 * m), results }
    },
    run: |call| {
        let [m, n, p, orthogonal] = call.numbers()?;
        let (m, n, p) = (m as usize, n as usize, p as usize);
        let (a, b, w, c) = (call.f64s(0)?, call.f64s(1)?, call.f64s_or_none(2)?, call.f64s_or_none(3)?);
        let how = match (&w, &c) {
            (Some(w), _) => Weighting::Weights(w),
            (_, Some(c)) => Weighting::Covariance { c, orthogonal: orthogonal != 0.0 },
            _ => Weighting::None,
        };
        let s = lscov(&a, m, n, &b, p, how, Cancel::new(&stop)).map_err(code)?;
        call.give(Array::F64(s.x), &[p, n])?;
        call.give(Array::F64(s.std_err), &[p, n])?;
        call.give_f64s(s.mse)?;
        let c = s.covariance.unwrap_or_default();
        let k = if c.is_empty() { 0 } else { n };
        call.give(Array::F64(c), &[k, k])?;
        call.give_f64s(vec![s.rank as f64])
    },
};

/// Each column less its piecewise polynomial trend.  Arrays: the matrix, the breakpoints, the sample points or None.  Numbers: rows, the
/// degree, whether the pieces meet, whether NaN is left out.  Result: columns x rows values.
pub const DETREND: Kernel = Kernel {
    name: "detrend",
    what: "removing a trend",
    // Two matrices of a coefficient for each column and an element for each row, and a dozen lists.
    need: |x, len| {
        let (&[rows, degree, meet, _], &[cells, breaks, _]) = (x, len) else { return Need::default() };
        let terms = if meet != 0.0 && breaks > 0.0 {
            // (a piece has at most as many polynomials beside the hats as it has elements)
            breaks + 2.0 + ((breaks + 1.0) * degree).min(rows + breaks + 1.0)
        } else {
            (degree + 1.0).min(rows)
        };
        Need { work: 8.0 * (2.0 * rows * terms + 16.0 * (rows + terms + breaks) + 2.0 * cells), largest: 8.0 * (rows * terms).max(cells), results: 8.0 * cells }
    },
    run: |call| {
        let [rows, degree, continuous, omit] = call.numbers()?;
        let (x, breaks, points) = (call.f64s(0)?, call.f64s(1)?, call.f64s_or_none(2)?);
        let trend = Trend { degree: degree as usize, breaks: &breaks, continuous: continuous != 0.0 };
        let rows = rows as usize;
        let columns = columns(&x, rows)?;
        let n = columns.len();
        let mut out = list(x.len())?;
        for c in columns {
            out.extend(detrend(c, trend, points.as_deref(), flag(omit), Cancel::new(&stop)).map_err(code)?);
        }
        call.give(Array::F64(out), &[n, rows])
    },
};
