//! Interpolation on rectilinear grids (engine/algo-interpolate-gridded-nd), for lib/_packs/interpolate_gridded_nd.py.

use algohost::*;
use gridded::{Coefficients, Grid, Interpolant, Method, NanV, Order, Outside, Points, Step};

/// By the numbers of the Python file.
const METHODS: [Method; 6] = [Method::Linear, Method::Step(Step::NearestDown), Method::Pchip, Method::Spline, Method::Quintic, Method::Convolution];
/// Numbers that the pack reads or writes between two polls, and the blocks its columns come in.
const CHUNK: f64 = 65536.0;

fn method(x: f64) -> Result<Method, i32> {
    METHODS.get(x as usize).copied().ok_or(HOST)
}

fn code(e: gridded::Error) -> i32 {
    use gridded::Error::*;
    match e {
        Cancelled => STOPPED,
        BadValue(_) => own(0),
        Overflow => own(1),
        TooLarge => own(2),
        // (the axis in the code)
        Span(a) => own(100 + a as u32),
        Spacing(a) => own(200 + a as u32),
        Unequal(a) => own(300 + a as u32),
        // (the Python file has checked these)
        Length | TooFew(_) | NotFinite(..) | Unsorted(..) | Outside(..) | Method => HOST,
    }
}

/// The axes, which lie one after the other in `all`, by their lengths.
fn split<'a>(all: &'a [f64], lengths: &[f64]) -> Result<Vec<&'a [f64]>, i32> {
    let mut rest = all;
    let mut axes = Vec::with_capacity(lengths.len());
    for &n in lengths {
        let (x, more) = rest.split_at_checked(n as usize).ok_or(HOST)?;
        axes.push(x);
        rest = more;
    }
    if rest.is_empty() { Ok(axes) } else { Err(HOST) }
}

/// The coefficients of a cubic or quintic spline.  Arrays: the axes (increasing) one after the other, and the values,
/// row-major, the data sets last.  Numbers: the method, the data sets, each axis's length.  Results: the coefficients
/// (`Interpolant::entries` of them on an axis), and the exponent `gain`.
pub const FIT: Kernel = Kernel {
    name: "gridded_fit",
    what: "Interpolation on a grid",
    // N values, C coefficients, S points on all axes, R data sets.  Both: a copy of the axes, that scaled, and the
    // values' copy in the grid.  Spline: the arrays that one axis after the other leaves, each at least twice as
    // large as the one before, so 2 C in all (the free ones are too small to be used again); columns in blocks of T numbers: they, their copy, slopes (pairs of doubles on the way) and
    // results.  Quintic: the values, the coefficients and the values computed back beside the array being written, a
    // block's columns, and for each axis its band matrix, the basis at its points and its knots.
    need: |x, len| {
        let (&[m, r, ref lengths @ ..], &[s, n]) = (x, len) else { return Need::default() };
        let quintic = m == 4.0;
        let c = if quintic { n } else { r * lengths.iter().map(|&n| Interpolant::entries(Method::Spline, n as usize) as f64).product::<f64>() };
        let long = lengths.iter().fold(0.0, |a: f64, &b| a.max(b));
        let t = n.max(c / 2.0).min(CHUNK.max(long)) + long;
        Need {
            work: 32.0 * s + 8.0 * n + if quintic { 24.0 * n + 280.0 * s + 40.0 * t + 20.0 * r } else { 8.0 * n + 16.0 * c + 170.0 * t } + 2000.0 * lengths.len() as f64 + 65536.0,
            largest: 8.0 * c.max(n).max(if quintic { 16.0 * long } else { 0.0 }).max(4.0 * t),
            results: 8.0 * c + 8.0,
        }
    },
    run: |call| {
        let (xs, v) = (call.f64s(0)?, call.f64s(1)?);
        let &[m, r, ref lengths @ ..] = &call.numbers[..] else { return Err(HOST) };
        let grid = Grid::new(&split(&xs, lengths)?, &v, r as usize, Order::C, &stop).map_err(code)?;
        drop((xs, v));
        let c = Interpolant::new(grid, method(m)?, NanV::Error, &stop).map_err(code)?.into_coefficients();
        let gain = c.gain as f64;
        call.give_f64s(c.values)?;
        call.give_f64s(vec![gain])
    },
};

/// The values, or derivatives, at points.  Arrays: the axes (increasing) one after the other; the values, row-major, the
/// data sets last, or for the splines the coefficients of `gridded_fit` or a part of them; the points, a row each.
/// Numbers: the method, the data sets, 1 to extrapolate (else NaN outside), `gain`, and then for each axis its
/// length, the first coefficient given and the one after the last (0 and the length, if the values are given), the
/// order of the derivative.  Result: a row for each point.
pub const EVAL: Kernel = Kernel {
    name: "gridded",
    what: "Interpolation on a grid",
    // N numbers of data, S points on all axes, Q queries of D coordinates, R data sets.  The axes' copy, that in the
    // interpolant and the scaled one, for a quintic spline its knots twice; the values' copy, which coefficients don't
    // need; the results.  Nearest: a place for each query, and coordinates and places in blocks.  Pchip: a window of
    // at most 4^D points, whose columns go through the 1-D pack in blocks.  Convolution: an axis's slopes at three
    // columns.  And the stencils of 256 queries.
    need: |x, len| {
        let (&[m, r, _, _, ref axes @ ..], &[s, n, qs]) = (x, len) else { return Need::default() };
        let d = axes.len() as f64 / 4.0;
        let q = if d > 0.0 { qs / d } else { 0.0 };
        let lengths = axes.chunks_exact(4).map(|a| a[0]);
        let long = lengths.clone().fold(0.0, f64::max);
        let more = match m as u32 {
            1 => 8.0 * n + 4.0 * q + 40.0 * q.min(CHUNK.max(long)),
            2 => {
                let w = r * lengths.map(|n| n.min(4.0)).product::<f64>();
                8.0 * n + 32.0 * w + 240.0 * w.min(CHUNK)
            }
            3 | 4 => 40.0 * s,
            5 => 8.0 * n + 400.0 * long,
            _ => 8.0 * n,
        };
        Need {
            work: 32.0 * s + 8.0 * q * r + more + 48_000.0 * (d + 1.0) + 65536.0,
            largest: 8.0 * n.max(q * r).max(4.0 * long).max(4096.0),
            results: 8.0 * q * r,
        }
    },
    run: |call| {
        let (xs, v, q) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?);
        let &[m, r, extrapolate, gain, ref axes @ ..] = &call.numbers[..] else { return Err(HOST) };
        let (m, r) = (method(m)?, r as usize);
        let column = |i: usize| axes.chunks_exact(4).map(|a| a[i]).collect::<Vec<f64>>();
        let points = split(&xs, &column(0))?;
        let nu: Vec<usize> = column(3).into_iter().map(|n| n as usize).collect();
        let f = if matches!(m, Method::Spline | Method::Quintic) {
            let held: Vec<(usize, usize)> = axes.chunks_exact(4).map(|a| (a[1] as usize, a[2] as usize)).collect();
            Interpolant::resume(&points, r, m, Coefficients { values: v, gain: gain as i32 }, &held, &stop)
        } else {
            let grid = Grid::new(&points, &v, r, Order::C, &stop).map_err(code)?;
            drop(v);
            // (which values may be NaN is the Python file's to say: here one is read as any number)
            Interpolant::new(grid, m, NanV::Propagate, &stop)
        }
        .map_err(code)?;
        drop(points);
        drop(xs);
        let outside = if extrapolate != 0.0 { Outside::Extrapolate } else { Outside::Nan };
        let nu = if nu.iter().all(|&n| n == 0) { &[][..] } else { &nu };
        let out = f.eval(Points::Rows(&q), nu, &[outside], &stop).map_err(code)?;
        let rows = out.len() / r.max(1);
        call.give(Array::F64(out), &[rows, r])
    },
};
