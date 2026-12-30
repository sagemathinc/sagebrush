//! Exact signs of orient2d, orient3d, incircle and insphere (engine/algo-triangles-predicates), and the points in a
//! polygon by them, for lib/_packs/triangles_predicates.py.

use algohost::*;
use predicates::{incircle, incircle_i64, insphere, insphere_i64, orient2d, orient2d_i64, orient3d, orient3d_i64, NonFinite};

/// Rows between two polls: the slowest sign (insphere of doubles over the whole range
/// of exponents) took 0.7 ms on a busy machine.
const ROWS: usize = 64;
/// Edges looked at between two polls; nearly all cost a comparison, the worst a few hundred nanoseconds.
const EDGES: usize = 1 << 16;

/// A sign and 1 for each of `rows` rows of M points; an array of a single point stands for the same in every row.
fn signs<P: Copy, const M: usize>(
    rows: usize,
    points: [&[P]; M],
    sign: impl Fn([P; M]) -> Result<i8, NonFinite>,
) -> Result<Vec<u8>, i32> {
    if points.iter().any(|p| p.len() != 1 && p.len() != rows) {
        return Err(HOST);
    }
    let mut out = Vec::new();
    out.try_reserve_exact(rows).map_err(|_| MEMORY)?;
    for row in 0..rows {
        if row % ROWS == 0 && stop() {
            return Err(STOPPED);
        }
        let s = sign(points.map(|p| if p.len() == 1 { p[0] } else { p[row] })).map_err(|NonFinite| own(0))?;
        out.push((s + 1) as u8);
    }
    Ok(out)
}

/// An i64 of its two halves, the low one first.
fn whole<const D: usize>(halves: [[u32; 2]; D]) -> [i64; D] {
    halves.map(|[lo, hi]| (u64::from(hi) << 32 | u64::from(lo)) as i64)
}

fn floats<const D: usize, const M: usize>(call: &mut Call, rows: usize, sign: impl Fn([[f64; D]; M]) -> Result<i8, NonFinite>) -> Result<Vec<u8>, i32> {
    let mut held = [const { Vec::new() }; M];
    for (i, h) in held.iter_mut().enumerate() {
        *h = call.f64s(i)?;
    }
    signs(rows, held.each_ref().map(|v| v.as_chunks::<D>().0), sign)
}

fn ints<const D: usize, const M: usize>(call: &mut Call, rows: usize, sign: impl Fn([[i64; D]; M]) -> i8) -> Result<Vec<u8>, i32> {
    let mut held = [const { Vec::new() }; M];
    for (i, h) in held.iter_mut().enumerate() {
        *h = call.u32s(i)?;
    }
    signs(rows, held.each_ref().map(|v| v.as_chunks::<2>().0.as_chunks::<D>().0), |p| Ok(sign(p.map(whole))))
}

/// One sign for each row.  Arrays: the points a, b, c (d, e), each with `rows` points or one: float64, or int64 as pairs of
/// uint32.  Numbers: 0 orient2d, 1 orient3d, 2 incircle, 3 insphere; 1 for int64; rows.  Result: the signs plus 1 (uint8).
/// Error 0: a coordinate is NaN or infinite.
pub const SIGNS: Kernel = Kernel {
    name: "predicates",
    what: "The signs of these determinants",
    // (the result alone, made once in its full length: the arrays are read where they are, the predicates use the stack)
    need: |x, _| {
        let &[_, _, rows] = x else { return Need::default() };
        Need { work: rows, largest: rows, results: rows }
    },
    run: |call| {
        let [which, whole, rows] = call.numbers()?;
        let n = rows as usize;
        let out = match (which as u32, whole != 0.0) {
            (0, false) => floats(call, n, |[a, b, c]| orient2d(&a, &b, &c)),
            (1, false) => floats(call, n, |[a, b, c, d]| orient3d(&a, &b, &c, &d)),
            (2, false) => floats(call, n, |[a, b, c, d]| incircle(&a, &b, &c, &d)),
            (3, false) => floats(call, n, |[a, b, c, d, e]| insphere(&a, &b, &c, &d, &e)),
            (0, true) => ints(call, n, |[a, b, c]| orient2d_i64(&a, &b, &c)),
            (1, true) => ints(call, n, |[a, b, c, d]| orient3d_i64(&a, &b, &c, &d)),
            (2, true) => ints(call, n, |[a, b, c, d]| incircle_i64(&a, &b, &c, &d)),
            (3, true) => ints(call, n, |[a, b, c, d, e]| insphere_i64(&a, &b, &c, &d, &e)),
            _ => Err(HOST),
        }?;
        call.give(Array::U8(out), &[n])
    },
};

/// Where points are in a polygon.  Arrays: the points' x and y, and the edges, a row (ax, ay, bx, by) for each, all finite.
/// Result (uint8): 0 outside, 1 inside (the loops go around the point), 2 on an edge; a point that isn't finite is outside.
pub const INPOLYGON: Kernel = Kernel {
    name: "predicates-inpolygon",
    what: "Finding the points in this polygon",
    // (the result alone, as above)
    need: |_, len| {
        let &[points, ..] = len else { return Need::default() };
        Need { work: points, largest: points, results: points }
    },
    run: |call| {
        let (x, y, edges) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?);
        let edges = edges.as_chunks::<4>().0;
        if x.len() != y.len() {
            return Err(HOST);
        }
        let mut out = Vec::new();
        out.try_reserve_exact(x.len()).map_err(|_| MEMORY)?;
        let mut seen = EDGES;
        for (&x, &y) in x.iter().zip(&y) {
            let (mut wind, mut on) = (0i64, false);
            if x.is_finite() && y.is_finite() {
                for part in edges.chunks(EDGES) {
                    seen += part.len();
                    if seen >= EDGES {
                        seen = 0;
                        if stop() {
                            return Err(STOPPED);
                        }
                    }
                    let Some(turns) = around(part, x, y)? else {
                        on = true;
                        break;
                    };
                    wind += turns;
                }
            }
            out.push(if on { 2 } else { u8::from(wind != 0) });
        }
        let n = out.len();
        call.give(Array::U8(out), &[n])
    },
};

/// How often some edges pass the point's height on its right, upwards less downwards; None if one holds the point.
fn around(edges: &[[f64; 4]], x: f64, y: f64) -> Result<Option<i64>, i32> {
    let mut wind = 0;
    for &[ax, ay, bx, by] in edges {
        if (ay < y && by < y) || (ay > y && by > y) || (ax < x && bx < x) {
            continue; // below, above, or on the left
        }
        let turn = if ax > x && bx > x {
            // on the right: only its direction counts
            if ay < by { 1 } else { -1 }
        } else {
            orient2d(&[ax, ay], &[bx, by], &[x, y]).map_err(|NonFinite| HOST)?
        };
        if turn == 0 {
            // (on its line, and its ends are neither both above, below, on the left nor on the right)
            return Ok(None);
        }
        if ay <= y && y < by && turn > 0 {
            wind += 1;
        } else if by <= y && y < ay && turn < 0 {
            wind -= 1;
        }
    }
    Ok(Some(wind))
}
