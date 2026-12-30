//! Splines (engine/algo-interpolate-scipy-splines), for lib/_packs/interpolate_scipy_splines.py.
//!
//! In the `need`s below a "row" is 8 bytes times the numbers it names; `usize` has 4 bytes here. A `Vec` that grows by pushing
//! can hold twice what it needs, and the old one while it moves.

use algohost::*;
use splines::{Boundary, FitOptions, GridOptions, Lambda, PPoly, SurfaceOptions};

fn code(e: splines::Error) -> i32 {
    use splines::Error::*;
    match e {
        Cancelled => STOPPED,
        // (an array that the heap's bound refused)
        TooLarge => MEMORY,
        Basis(_) => own(0),
        Degree => own(1),
        Length => own(2),
        TooFew => own(3),
        NotFinite(_) => own(4),
        NotIncreasing(_) => own(5),
        Weight(_) => own(6),
        Smoothing => own(7),
        Bounds => own(8),
        InteriorKnots => own(9),
        SchoenbergWhitney(_) => own(10),
        Singular(_) => own(11),
        KnotLimit => own(12),
        NotPeriodic => own(13),
        NoLength => own(14),
        NotDifferentiable => own(15),
        Outside(_) => own(16),
        Option => own(17),
        Overflow => own(18),
        Cancellation => own(19),
    }
}

fn copy(call: &mut Call, v: &[f64], shape: &[usize]) -> Result<(), i32> {
    call.give(Array::F64(v.to_vec()), shape)
}

/// A curve through or near data: SciPy's splrep and splprep.  Arrays: the sites (None: chord lengths), the ordinates, a row a
/// site, the weights or None, the interior knots or None.  Numbers: sites, components, degree, s, the interval's ends (NaN: the
/// data's), 1 for periodic, 1 for splprep, the most knots.  Results: knots, coefficients, a row each, [fp, ier], and for
/// splprep the sites.
pub const FIT: Kernel = Kernel {
    name: "scipy-splines-fit",
    what: "A spline fit",
    // m sites, d components, n knots at most (as many as were given, or the bound, or what interpolation needs).  By site: the
    // basis (k+1), its place, two lists of residuals, the sites as they grow (3) and are given back (2), a periodic copy (d).
    // By knot: the factor (k+1, k more if periodic, d and 1), twice more, one wider, for the smoothing parameter; the jumps
    // (k+2); six sets of coefficients (d); knots and intervals (three lists, one growing, and their sums): 20.
    need: |x, len| {
        let (&[m, d, k, _, _, _, periodic, _, most], &[_, _, _, inner]) = (x, len) else { return Need::default() };
        let n = if inner > 0.0 { inner + 2.0 * k + 2.0 } else { most.min(m + 2.0 * k + 1.0).max(2.0 * k + 3.0) };
        let (tail, factor) = (periodic * k, k + 2.0 + d);
        Need {
            work: 8.0 * (m * (k + 9.0 + d) + n * (3.0 * (factor + tail + 1.0) + k + 22.0 + 6.0 * d) + 64.0 * (d + k)),
            largest: 8.0 * (m * (k + 1.0)).max(n * (k + 2.0)).max(m * d).max(n * d).max(2.0 * m),
            results: 8.0 * (n * (1.0 + d) + m + 2.0),
        }
    },
    run: |call| {
        let [_, dim, k, s, a, b, periodic, curve, most] = call.numbers()?;
        let (x, y) = (call.f64s_or_none(0)?, call.f64s(1)?);
        let (w, knots) = (call.f64s_or_none(2)?, call.f64s_or_none(3)?);
        let options = FitOptions {
            weights: w.as_deref(),
            bounds: (!a.is_nan()).then_some((a, b)),
            degree: Some(k as usize),
            smoothing: Some(s),
            knots: knots.as_deref(),
            max_knots: Some(most as usize),
            periodic: periodic != 0.0,
        };
        let dim = dim as usize;
        let fit = if curve != 0.0 {
            splines::splprep(&y, dim, x.as_deref(), &options, &mut stop)
        } else {
            splines::splrep(x.as_deref().ok_or(HOST)?, &y, &options, &mut stop)
        }
        .map_err(code)?;
        let spline = &fit.spline;
        copy(call, spline.knots(), &[spline.knots().len()])?;
        copy(call, spline.coefficients(), &[spline.count(), dim])?;
        call.give_f64s(vec![fit.fp, fit.status.code() as f64])?;
        if curve != 0.0 { call.give_f64s(fit.sites) } else { Ok(()) }
    },
};

/// Least squares on given knots: SciPy's make_lsq_spline.  Arrays: sites, ordinates, a row a site, knots, weights.  Numbers:
/// components, degree.  Result: the coefficients, a row each.
pub const LSQ: Kernel = Kernel {
    name: "scipy-splines-lsq",
    what: "A least-squares spline",
    // by site the basis (k+1) and its place; by knot the factor (k+1, d, 1), three sets of coefficients, three of knots
    need: |x, len| {
        let (&[d, k], &[m, y, t, _]) = (x, len) else { return Need::default() };
        Need {
            work: 8.0 * (m * (k + 2.0) + t * (k + 6.0 + 5.0 * d) + 16.0 * (d + k)),
            largest: 8.0 * (m * (k + 1.0)).max(t * (k + 1.0)).max(t * d).max(y),
            results: 8.0 * t * d,
        }
    },
    run: |call| {
        let [dim, k] = call.numbers()?;
        let (x, y, t, w) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?, call.f64s(3)?);
        let dim = dim as usize;
        let s = splines::make_lsq_spline(&x, &y, dim, &t, k as usize, Some(&w), &mut stop).map_err(code)?;
        copy(call, s.coefficients(), &[s.count(), dim])
    },
};

/// Interpolation: SciPy's make_interp_spline.  Arrays: sites, ordinates, a row a site, the knots, and for each end the orders
/// (uint32) and the values, a row each, of the derivatives; without knots a periodic spline.  Numbers: components, degree.
/// Results: knots, coefficients, a row each.
pub const INTERPOLATE: Kernel = Kernel {
    name: "scipy-splines-interpolate",
    what: "An interpolating spline",
    // by knot: the band matrix (3k+1) and its pivots and scales (2), or the periodic factor (2k+2+d); the basis at the sites
    // (k+1) and its place; right-hand sides, solutions and corrections (6d); knots (4)
    need: |x, len| {
        let (&[d, k], &[m, _, t, ..]) = (x, len) else { return Need::default() };
        let n = t.max(m + 2.0 * k + 1.0);
        Need {
            work: 8.0 * (n * (4.0 * k + 12.0 + 7.0 * d) + 64.0 * (d + 1.0) * (k + 1.0)),
            largest: 8.0 * n * (3.0 * k + 1.0).max(d),
            results: 8.0 * n * (d + 1.0),
        }
    },
    run: |call| {
        let [dim, k] = call.numbers()?;
        let (x, y, t) = (call.f64s(0)?, call.f64s(1)?, call.f64s_or_none(2)?);
        let dim = dim as usize;
        let mut end = |i: usize| -> Result<Vec<(usize, Vec<f64>)>, i32> {
            let (orders, values) = (call.u32s_or_none(i)?.unwrap_or_default(), call.f64s_or_none(i + 1)?.unwrap_or_default());
            if values.len() != orders.len() * dim {
                return Err(HOST);
            }
            Ok(orders.iter().map(|&o| o as usize).zip(values.chunks_exact(dim).map(|v| v.to_vec())).collect())
        };
        let boundary = if t.is_none() { Boundary::Periodic } else { Boundary::Derivatives(end(3)?, end(5)?) };
        let s = splines::make_interp_spline(&x, &y, dim, k as usize, t.as_deref(), &boundary, &mut stop).map_err(code)?;
        copy(call, s.knots(), &[s.knots().len()])?;
        copy(call, s.coefficients(), &[s.count(), dim])
    },
};

/// The cubic smoothing spline: SciPy's make_smoothing_spline.  Arrays: sites, ordinates, a row a site, weights or None.  Numbers:
/// components, lambda (NaN: the one SciPy looks for), 1 if a gap between sites may be more than 10^4 times another.
/// Results: the coefficients, a row each, and the lambda of each component.
pub const SMOOTH: Kernel = Kernel {
    name: "scipy-splines-smooth",
    what: "A smoothing spline",
    // by site: the problem (6), the ordinates in their unit (1), the system with its solution (13), knots, values and
    // coefficients to compare (8); numbers of twice the length for uneven sites (36); by component the ordinates and two sets of
    // coefficients
    need: |x, len| {
        let (&[d, _, uneven], &[n, ..]) = (x, len) else { return Need::default() };
        Need {
            work: 8.0 * ((n + 8.0) * (28.0 + 40.0 * uneven + 4.0 * d) + 8.0 * d),
            largest: 8.0 * (n + 2.0) * d.max(if uneven != 0.0 { 20.0 } else { 10.0 }),
            results: 8.0 * (n + 3.0) * d,
        }
    },
    run: |call| {
        let [dim, lambda, _] = call.numbers()?;
        let (x, y, w) = (call.f64s(0)?, call.f64s(1)?, call.f64s_or_none(2)?);
        let dim = dim as usize;
        let lambda = if lambda.is_nan() { Lambda::GcvBounded } else { Lambda::Value(lambda) };
        let fit = splines::make_smoothing_spline(&x, &y, dim, w.as_deref(), lambda, &mut stop).map_err(code)?;
        copy(call, fit.spline.coefficients(), &[x.len() + 2, dim])?;
        call.give_f64s(fit.lambda)
    },
};

/// A surface through or near data on a grid: SciPy's RectBivariateSpline.  Arrays: x, y, z, a row for each x.  Numbers: the
/// degrees, s, the rectangle (x, then y), the most steps.  Results: the knots in x and in y, the coefficients, [fp, ier].
pub const GRID: Kernel = Kernel {
    name: "scipy-splines-grid",
    what: "A spline surface on a grid",
    // At most as many coefficients as data.  Of their size: the data in the coordinates of both factors, two surfaces kept, and
    // what one solution has at a time (right-hand sides before and after widening, half and whole solutions, turned): 10.  By
    // line of the grid: the basis, the factors, plain, copied and wider, the jumps (5(k+2)), and lists.
    need: |x, len| {
        let (&[kx, ky, ..], &[mx, my, z]) = (x, len) else { return Need::default() };
        Need {
            work: 8.0 * (10.0 * z + mx * (6.0 * kx + 34.0) + my * (6.0 * ky + 34.0) + 256.0),
            largest: 8.0 * z.max(mx * (kx + 2.0)).max(my * (ky + 2.0)),
            results: 8.0 * (z + mx + my + kx + ky + 4.0),
        }
    },
    run: |call| {
        let [kx, ky, s, xa, xb, ya, yb, maxit] = call.numbers()?;
        let (x, y, z) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?);
        let options = GridOptions { bounds: Some((xa, xb, ya, yb)), degrees: (kx as usize, ky as usize), smoothing: s, maxit: maxit as usize };
        let fit = splines::rect_bivariate(&x, &y, &z, &options, &mut stop).map_err(code)?;
        let (tx, ty) = fit.spline.knots();
        copy(call, tx, &[tx.len()])?;
        copy(call, ty, &[ty.len()])?;
        copy(call, fit.spline.coefficients(), &[fit.spline.coefficients().len()])?;
        call.give_f64s(vec![fit.fp, fit.status.code() as f64])
    },
};

/// A surface near scattered points: SciPy's bisplrep.  Arrays: x, y, z, weights or None, the interior knots in x and y or None.
/// Numbers: the degrees, s, the rectangle (x, then y), the most knots in x and in y, eps.  Results: the knots in x and in y, the
/// coefficients, [fp, ier, rank].
pub const SURFACE: Kernel = Kernel {
    name: "scipy-splines-surface",
    what: "A spline surface",
    // a by b coefficients at most, and no knot is added when there are more than the m points: n.  The rows of the system have
    // min(kx b + ky, ky a + kx) + 1 neighbours, at most sqrt(kx ky n) + max(kx, ky) + 1: w; with the jumps v = w (1 + 1/min(kx, ky)).
    // There are one factor of width w and three of width v (kept, for one parameter, its damped solution).  By point: both
    // basis rows (kx+ky+2) and places, copies of x and y, lists of points, 24 bytes each, one sorted with a copy (9), residuals (3).
    need: |x, len| {
        let (&[kx, ky, _, _, _, _, _, nx, ny, _], &[m, _, _, _, tx, ty]) = (x, len) else { return Need::default() };
        let given = tx + ty > 0.0;
        let (a, b) = if given { (tx + kx + 1.0, ty + ky + 1.0) } else { ((nx - kx - 1.0).max(kx + 1.0), (ny - ky - 1.0).max(ky + 1.0)) };
        let n = if given { a * b } else { (a * b).min(m + a.max(b)) };
        let w = (kx * b + ky).min(ky * a + kx).min((kx * ky * n).sqrt() + kx.max(ky)) + 1.0;
        let v = w * (1.0 + 1.0 / kx.min(ky)) + 1.0;
        Need {
            work: 8.0 * (n * (w + 3.0 * v + 32.0) + m * (kx + ky + 20.0) + 64.0 * (a + b) + 16.0 * v + 512.0),
            largest: 8.0 * (n * v).max(m * (kx.max(ky) + 1.0)).max(3.0 * m),
            results: 8.0 * (n + a + b + 2.0 * (kx + ky) + 8.0),
        }
    },
    run: |call| {
        let [kx, ky, s, xa, xb, ya, yb, nx, ny, eps] = call.numbers()?;
        let (x, y, z, w) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?, call.f64s_or_none(3)?);
        let (tx, ty) = (call.f64s_or_none(4)?, call.f64s_or_none(5)?);
        let options = SurfaceOptions {
            weights: w.as_deref(),
            bounds: Some((xa, xb, ya, yb)),
            degrees: (kx as usize, ky as usize),
            smoothing: Some(s),
            knots: tx.as_deref().zip(ty.as_deref()),
            max_knots: Some((nx as usize, ny as usize)),
            eps,
        };
        let fit = splines::bisplrep(&x, &y, &z, &options, &mut stop).map_err(code)?;
        let (tx, ty) = fit.spline.knots();
        copy(call, tx, &[tx.len()])?;
        copy(call, ty, &[ty.len()])?;
        copy(call, fit.spline.coefficients(), &[fit.spline.coefficients().len()])?;
        call.give_f64s(vec![fit.fp, fit.code() as f64, fit.rank as f64])
    },
};

/// Where a piecewise polynomial takes a value: SciPy's PPoly.solve.  Arrays: its coefficients (degree, piece, component; highest
/// power first), its breakpoints.  Numbers: degree + 1, components, the value, 1 to count jumps over it, 1 to look outside too.
/// Results: the points of all components, one after the other, and how many each has.
pub const ROOTS: Kernel = Kernel {
    name: "scipy-splines-roots",
    what: "Finding the roots of a piecewise polynomial",
    // copies of coefficients and breakpoints; at most k+3 points a piece and component, in lists that grow, then in one; and the
    // derivatives of one piece, with their zeros: order^2 / 2 numbers of up to 32 words, where large coefficients cancel
    need: |x, len| {
        let (&[order, d, ..], &[c, x]) = (x, len) else { return Need::default() };
        let points = x * d * (order + 2.0);
        Need {
            work: 8.0 * (c + 2.0 * x + 4.0 * points + 17.0 * order * order + 200.0 * order + 4.0 * d),
            largest: 8.0 * c.max(2.0 * points),
            results: 8.0 * points + 4.0 * d,
        }
    },
    run: |call| {
        let [order, dim, y, jumps, extrapolate] = call.numbers()?;
        let (c, x) = (call.f64s(0)?, call.f64s(1)?);
        let p = PPoly::new(&c, &x, (order as usize).checked_sub(1).ok_or(HOST)?, dim as usize).map_err(code)?;
        let found = p.solve(y, jumps != 0.0, extrapolate != 0.0, &mut stop).map_err(code)?;
        call.give_f64s(found.concat())?;
        call.give_u32s(found.iter().map(|r| r.len()).collect())
    },
};

/// The zeros of a cubic spline: SciPy's sproot.  Arrays: knots, coefficients.  Result: the zeros, in order.
pub const SPROOT: Kernel = Kernel {
    name: "scipy-splines-sproot",
    what: "Finding the zeros of a spline",
    // by knot: copies of both arrays, the polynomials (4) and breakpoints, twice, and at most 6 zeros in lists that grow
    need: |_, len| {
        let &[t, _] = len else { return Need::default() };
        Need { work: 8.0 * (40.0 * t + 256.0), largest: 8.0 * 12.0 * t, results: 48.0 * t }
    },
    run: |call| {
        let (t, c) = (call.f64s(0)?, call.f64s(1)?);
        let s = splines::BSpline::new(&t, &c, 3, 1).map_err(code)?;
        call.give_f64s(s.sproot(&mut stop).map_err(code)?)
    },
};
