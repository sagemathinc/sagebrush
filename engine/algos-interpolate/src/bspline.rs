//! B-splines (engine/algo-interpolate-bspline), for lib/_packs/interpolate_bspline.py.

use algohost::*;
use bspline::{Design, Error, Knots, Outside};

// The errors, in the order of _ERRORS in the Python file.
const KNOTS: i32 = own(0);
const POINTS: i32 = own(1);
const RANGE: i32 = own(2);
const SINGULAR: i32 = own(3);

fn code(e: Error) -> i32 {
    use Error::*;
    match e {
        Cancelled => STOPPED,
        TooLarge => MEMORY,
        KnotCount | KnotNotFinite(_) | KnotDecreasing(_) | KnotSpan => KNOTS,
        PointNaN(_) | PointOutside(_) | Unsorted(_) | NotFinite(_) => POINTS,
        Overflow(_) => RANGE,
        SchoenbergWhitney(_) | Singular(_) | NotPositiveDefinite(_) => SINGULAR,
        Degree | Order(_) | Length => HOST,
    }
}

/// The k+1 functions that can be non-zero at each point, or their derivatives.  Arrays: knots, points.  Numbers: the
/// degree, the derivative's order, 1 to extrapolate.  Results: for each point the first function's number and the k+1 values.
pub const DESIGN: Kernel = Kernel {
    name: "bspline_design",
    what: "a B-spline design matrix",
    // (the knots' copy; the values; the first functions' numbers, as usize and then as u32; a row of scratch)
    need: |x, len| {
        let (&[k, ..], &[t, points]) = (x, len) else { return Need::default() };
        let w = k + 1.0;
        Need {
            work: 8.0 * t + 8.0 * w * points + 8.0 * points + 8.0 * w,
            largest: (8.0 * w * points).max(8.0 * t),
            results: 8.0 * w * points + 4.0 * points,
        }
    },
    run: |call| {
        let [k, order, extrapolate] = call.numbers()?;
        let knots = Knots::new(&call.f64s(0)?, k as usize).map_err(code)?;
        let points = call.f64s(1)?;
        let outside = if extrapolate == 1.0 { Outside::Extrapolate } else { Outside::Error };
        let d = knots.design(&points, order as usize, outside, &mut stop).map_err(code)?;
        call.give_u32s(d.offset)?;
        call.give(Array::F64(d.data), &[points.len(), d.width])
    },
};

/// The spline through given values, with derivatives given at its ends.  Arrays: knots, sites, the orders of the
/// derivatives at the first site and at the last (or None), and the right-hand sides one after the other, each with the
/// derivatives on the left, the values and the derivatives on the right.  Numbers: the degree, how many right-hand
/// sides.  Result: the coefficients, a row for each right-hand side.
pub const INTERPOLATE: Kernel = Kernel {
    name: "bspline_interpolate",
    what: "an interpolating B-spline",
    // (n coefficients.  The knots' copy; the matrix, 3k+1 a column; the sites' intervals; two rows of scratch and a
    // byte for each order; the orders as usize; the rows' scales and exchanges; the solution)
    need: |x, len| {
        let (&[k, columns], &[t, sites, left, right, _]) = (x, len) else { return Need::default() };
        let (n, w) = (t - k - 1.0, k + 1.0);
        Need {
            work: 8.0 * t + 8.0 * n * (3.0 * k + 1.0) + 4.0 * sites + 17.0 * w + 4.0 * (left + right) + 12.0 * n + 8.0 * n * columns,
            largest: (8.0 * n * (3.0 * k + 1.0)).max(8.0 * n * columns).max(8.0 * t),
            results: 8.0 * n * columns,
        }
    },
    run: |call| {
        let [k, columns] = call.numbers()?;
        let knots = Knots::new(&call.f64s(0)?, k as usize).map_err(code)?;
        let sites = call.f64s(1)?;
        let mut orders = |i| call.u32s_or_none(i).map(|o| o.unwrap_or_default().into_iter().map(|m| m as usize).collect::<Vec<_>>());
        let (left, right) = (orders(2)?, orders(3)?);
        let rhs = call.f64s(4)?;
        let matrix = knots.collocation(&sites, &left, &right, &mut stop).map_err(code)?;
        let c = matrix.factor(&mut stop).map_err(code)?.solve(&rhs, columns as usize, &mut stop).map_err(code)?;
        call.give(Array::F64(c), &[columns as usize, knots.count()])
    },
};

/// Asked after each piece of work of about 2^16 steps.
struct Polls(usize);

impl Polls {
    fn after(&mut self, steps: usize) -> Result<(), i32> {
        self.0 += steps;
        if self.0 >= 1 << 16 {
            self.0 = 0;
            if stop() {
                return Err(STOPPED);
            }
        }
        Ok(())
    }
}

/// The first function without a point of its own, if there is one: then the coefficients aren't determined (Schoenberg
/// and Whitney's condition for some of the points), although rounding can leave a positive pivot in the factorization.  The
/// points increase, and so do the ends of the functions' supports, so each function takes the first point left that it can.
fn unsupported(d: &Design, weights: &[f64], polls: &mut Polls) -> Result<Option<usize>, i32> {
    let mut j = 0;
    for i in 0..d.ncols {
        while j < weights.len() && !(weights[j] * weights[j] > 0.0 && i.checked_sub(d.offset[j]).is_some_and(|c| c < d.width && d.data[j * d.width + c] != 0.0)) {
            j += 1;
            polls.after(1)?;
        }
        if j == weights.len() {
            return Ok(Some(i));
        }
        j += 1;
    }
    Ok(None)
}

/// The least-squares spline by its normal equations.  Arrays: knots, points (they increase), weights, the values, a row
/// for each point.  Numbers: the degree, how many columns of values.  Result: the coefficients, a row for each column of
/// values; or one number, the function at which the equations turn out to be singular.
pub const LEAST_SQUARES: Kernel = Kernel {
    name: "bspline_least_squares",
    what: "a least-squares B-spline",
    // (n coefficients.  The knots' copy; the design matrix, the first functions' numbers and a row of scratch; the normal
    // matrix, factored in its place; the right-hand sides, and the solution)
    need: |x, len| {
        let (&[k, columns], &[t, points, _, _]) = (x, len) else { return Need::default() };
        let (n, w) = (t - k - 1.0, k + 1.0);
        Need {
            work: 8.0 * t + 8.0 * w * points + 4.0 * points + 8.0 * w + 8.0 * n * w + 16.0 * n * columns,
            largest: (8.0 * w * points).max(8.0 * n * w).max(8.0 * n * columns).max(8.0 * t),
            results: 8.0 * n * columns,
        }
    },
    run: |call| {
        let [k, columns] = call.numbers()?;
        let (knots, columns) = (Knots::new(&call.f64s(0)?, k as usize).map_err(code)?, columns as usize);
        let (points, weights, y) = (call.f64s(1)?, call.f64s(2)?, call.f64s(3)?);
        if weights.len() != points.len() || y.len() != points.len() * columns {
            return Err(HOST);
        }
        let (n, mut polls) = (knots.count(), Polls(0));
        let d = knots.design(&points, 0, Outside::Error, &mut stop).map_err(code)?;
        if let Some(i) = unsupported(&d, &weights, &mut polls)? {
            return call.give_f64s(vec![i as f64]);
        }
        let normal = d.normal(Some(&weights), &mut stop).map_err(code)?;
        let mut rhs = Vec::new();
        rhs.try_reserve_exact(n * columns).map_err(|_| MEMORY)?;
        rhs.resize(n * columns, 0.0);
        for (j, row) in d.data.chunks_exact(d.width).enumerate() {
            let square = weights[j] * weights[j];
            for (c, &v) in y[j * columns..(j + 1) * columns].iter().enumerate() {
                polls.after(d.width)?;
                let from = c * n + d.offset[j];
                for (r, b) in rhs[from..from + d.width].iter_mut().zip(row) {
                    *r += b * v * square;
                }
            }
        }
        drop((d, y));
        if rhs.iter().any(|v| !v.is_finite()) {
            return Err(RANGE);
        }
        match normal.cholesky(&mut stop) {
            Ok(l) => {
                let c = l.solve(&rhs, columns, &mut stop).map_err(code)?;
                call.give(Array::F64(c), &[columns, n])
            }
            Err(Error::NotPositiveDefinite(i)) => call.give_f64s(vec![i as f64]),
            Err(e) => Err(code(e)),
        }
    },
};
