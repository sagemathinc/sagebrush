//! Adaptive quadrature of a caller's function (engine/algo-quadrature-quadgk), for lib/_packs/quadrature_quadgk.py.
//!
//! All values are complex: whether a function's are is known only when it has been called, and a real one has the same sums
//! and the same steps with imaginary parts of 0.

use algohost::*;
use quad_quadgk::{integral, integral2, integral3, quad2d, Error, Integral, Limit, Method, Nested, Options, Options2, Point, Status, Stop, Value, C64};

/// How a computation ended: 0 the tolerance is met; 1 too few subintervals; 2 too few calls, with an error estimate within
/// the tolerance, 3 without; 4 pieces too short for the arithmetic; 5 a value that isn't finite after the first step; 6 the
/// inner integrals' errors are too large; 7 a value that isn't finite in the first step, or
/// a divergent inner integral, and no result.  And how many
/// subintervals the next step needs
fn ending(s: Status) -> [f64; 2] {
    match s {
        Status::Converged => [0.0, 0.0],
        Status::IntervalLimit { needed } => [1.0, needed as f64],
        Status::EvalLimit { passes: true } => [2.0, 0.0],
        Status::EvalLimit { passes: false } => [3.0, 0.0],
        Status::Short => [4.0, 0.0],
        Status::NonFinite => [5.0, 0.0],
        Status::Inner => [6.0, 0.0],
    }
}

/// Gives the results, or the point where the first step had a value that isn't finite.
fn give(call: &mut Call, r: Result<(Vec<f64>, [f64; 5]), Error>) -> Result<(), i32> {
    let (q, numbers) = match r {
        Ok(r) => r,
        Err(Error::NonFinite { at }) => (Vec::new(), [f64::INFINITY, 7.0, at[0], at[1], 0.0]),
        Err(Error::Hopeless) => (Vec::new(), [f64::INFINITY, 7.0, 0.0, 0.0, 0.0]),
        Err(Error::Stopped | Error::Cancelled) => return Err(STOPPED),
        Err(Error::Domain) => return Err(own(0)),
        Err(Error::TooLarge) => return Err(own(1)),
    };
    call.give_f64s(q)?;
    call.give_f64s(numbers.to_vec())
}

/// The caller's function `i` at points whose coordinates are the rows of `x`.
fn values(i: u32, x: &[f64], rows: usize, flat: &mut Vec<f64>, y: &mut [C64]) -> Result<(), Stop> {
    flat.clear();
    flat.reserve_exact(2 * y.len());
    flat.resize(2 * y.len(), 0.0);
    callback(i, x, rows, flat).ok_or(Stop)?;
    for (y, v) in y.iter_mut().zip(flat.chunks_exact(2)) {
        *y = C64::new(v[0], v[1]);
    }
    Ok(())
}

const PIECE: f64 = 24.0;
/// The most values in one call of the function, if it has more than one subinterval (adapt.rs)
const CALL_VALUES: f64 = 262144.0;

/// What an integral over a line needs with at most `n` subintervals, `dim` values and `rows` coordinates a point.  A list that grows by doubling counts four times: twice its length, and the pieces it left behind.
fn line_need(n: f64, dim: f64, rows: f64) -> Need {
    let points = 15.0 * n.min((CALL_VALUES / (15.0 * dim)).floor().max(1.0));
    // the points, dx/dt and the shares; the coordinates as they are handed over; the values, as numbers too.  What is made
    // anew for a step of twice the size counts twice: the smaller ones before it, given back, may lie where it doesn't fit
    let step = points * (4.0 * 32.0 + 8.0 * rows * 4.0 + 2.0 * 32.0 * dim);
    // the lists of subintervals (the open, those to be halved, the closed) and their sums and errors
    let lists = n * (12.0 * PIECE + 2.0 * 24.0 * dim);
    Need {
        work: step + lists + 256.0 * dim,
        largest: (16.0 * dim * points).max(32.0 * points).max(8.0 * rows * points * 2.0).max(n * (2.0 * PIECE).max(16.0 * dim)).max(16.0 * dim),
        results: points * (8.0 * rows + 16.0 * dim),
    }
}

fn along<P: Point>(o: &Options<P>, a: P, b: P, rows: usize, coordinates: fn(&[P], &mut Vec<f64>)) -> Result<(Vec<f64>, [f64; 5]), Error>
where
    C64: Value<P>,
{
    let (mut x, mut flat) = (Vec::new(), Vec::new());
    let mut f = |at: &[P], y: &mut [C64]| {
        x.clear();
        coordinates(at, &mut x);
        values(0, &x, rows, &mut flat, y)
    };
    let r: Integral<C64> = integral(&mut f, a, b, o, &stop)?;
    let [status, needed] = ending(r.status);
    let q = r.q.iter().flat_map(|q| [q.re, q.im]).collect();
    Ok((q, [r.err, status, needed, r.calls as f64, r.evals as f64]))
}

/// The integral along a line, or along straight segments in the complex plane.  Array: the waypoints or None (complex: real
/// and imaginary parts by turns).  Numbers: 1 for complex limits, both limits' two parts, AbsTol, RelTol, the most
/// subintervals, the integrand's components, 1 for class single, and how many subintervals the first step has at most, for
/// `need`.  Function: the integrand, a row of points (complex: a row of each part) to two numbers a component, point after
/// point.  Results: the integral, two numbers a component, or nothing; the error, the ending, what it needs (or two numbers
/// for the point), calls, points.
pub const LINE: Kernel = Kernel {
    name: "quadgk",
    what: "Integration",
    need: |x, len| {
        let (&[.., max, dim, _, pieces], &[ways]) = (x, len) else { return Need::default() };
        let mut n = line_need(max.max(pieces), dim, 2.0);
        // the waypoints, twice, and in a sorted list; four legs of 72 bytes a segment; the first subintervals
        n.work += 48.0 * (ways + 3.0) + 4.0 * 288.0 * (ways + 3.0) + 4.0 * PIECE * pieces;
        n.largest = n.largest.max(2.0 * 288.0 * (ways + 3.0));
        n
    },
    run: |call| {
        let [complex, ar, ai, br, bi, abs_tol, rel_tol, max, dim, single, _] = call.numbers()?;
        let ways = call.f64s_or_none(0)?.unwrap_or_default();
        let (max_intervals, dim, single) = (max as usize, dim as usize, single != 0.0);
        let r = if complex != 0.0 {
            let waypoints = ways.chunks_exact(2).map(|w| C64::new(w[0], w[1])).collect();
            drop(ways);
            let o = Options { abs_tol, rel_tol, waypoints, max_intervals, dim, single };
            along(&o, C64::new(ar, ai), C64::new(br, bi), 2, |z, x| {
                x.extend(z.iter().map(|z| z.re));
                x.extend(z.iter().map(|z| z.im));
            })
        } else {
            let o = Options { abs_tol, rel_tol, waypoints: ways, max_intervals, dim, single };
            along(&o, ar, br, 1, |t, x| x.extend_from_slice(t))
        };
        give(call, r)
    },
};

/// Double and triple integrals.  Numbers: the variables (2, 3), the method (0 auto, 1 tiled, 2 iterated, 3 quad2d's), AbsTol,
/// RelTol, the most calls of the tiled method, singular, single, the first variable's limits, and for each limit of the
/// others whether it is a function, and its value.  Functions: the integrand, with a row of points for each variable, and
/// the limits that are functions, of the variables before.  Results: the integral, or nothing; the error, the ending, how
/// many inner integrals failed, calls, points.
pub const NESTED: Kernel = Kernel {
    name: "quadgk_nested",
    what: "Integration",
    // (engine/algo-quadrature-quadgk/SPEC.md: 650 subintervals a level, of two values in the outer ones; the tiled method has
    // a list of at most 3 squares of 56 bytes a call, and 196 points)
    need: |x, _| {
        let &[variables, _, _, _, evals, ..] = x else { return Need::default() };
        let mut n = line_need(650.0, 2.0, 3.0);
        n.work = variables * n.work + 4.0 * 3.0 * 56.0 * (evals + 2.0) + 65536.0;
        n.largest = n.largest.max(2.0 * 3.0 * 56.0 * (evals + 2.0));
        n
    },
    run: |call| {
        let numbers = std::mem::take(&mut call.numbers);
        let Some((&[variables, method, abs_tol, rel_tol, evals, singular, single, a, b], rest)) = numbers.split_first_chunk::<9>() else { return Err(HOST) };
        if rest.len() != 4 * (variables as usize - 1) {
            return Err(HOST);
        }
        let o = Options2 { abs_tol, rel_tol, max_evals: evals as usize, singular: singular != 0.0, sector: false, single: single != 0.0 };
        let (mut x, mut flat) = (Vec::new(), Vec::new());
        let mut f = |at: &[&[f64]], y: &mut [C64]| {
            x.clear();
            at.iter().for_each(|row| x.extend_from_slice(row));
            values(0, &x, at.len(), &mut flat, y)
        };
        let limits: [_; 4] = std::array::from_fn(|i| move |at: &[&[f64]], out: &mut [f64]| callback(1 + i as u32, &at.concat(), at.len(), out).ok_or(Stop));
        let mut limits = limits;
        let mut each = limits.iter_mut().zip(rest.chunks_exact(2)).map(|(f, v)| if v[0] != 0.0 { Limit::Fn(f) } else { Limit::Const(v[1]) });
        let mut pair = || Some((each.next()?, each.next()?));
        let y = pair().ok_or(HOST)?;
        let way = match method as u32 {
            0 => Method::Auto,
            1 => Method::Tiled,
            _ => Method::Iterated,
        };
        let r = match (pair(), method as u32) {
            (None, 3) => quad2d(&mut f, a, b, y.0, y.1, &o, &stop),
            (None, _) => integral2(&mut f, a, b, y, way, &o, &stop),
            (Some(z), _) => integral3(&mut f, a, b, y, z, way, &o, &stop),
        };
        let r = r.map(|r: Nested<C64>| (vec![r.q.re, r.q.im], [r.err, ending(r.status)[0], r.inner_failures as f64, r.calls as f64, r.evals as f64]));
        give(call, r)
    },
};
