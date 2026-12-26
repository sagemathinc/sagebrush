//! Adaptive cubature on boxes and simplices (engine/algo-cubature-cubature), for lib/_packs/cubature_cubature.py.

use algohost::*;
use sagebrush_cubature::{integrate_box, integrate_simplices, largest_s, simplex_points, BoxOptions, BoxRule, Control, CubatureError, Norm, Outcome, SimplexOptions, Status, MAX_BATCH};

fn code(e: CubatureError<()>) -> i32 {
    use CubatureError::*;
    match e {
        Cancelled | Integrand(()) => STOPPED,
        OutOfMemory => MEMORY,
        Overflow => own(1),
        // (the Python file checks the arguments, and gives the kernel finite values only)
        Invalid(_) | BudgetTooSmall { .. } | NotFinite { .. } => HOST,
    }
}

/// The caller's function at the rows of x, m numbers for each.
fn values(n: usize) -> impl FnMut(&[f64], &mut [f64]) -> Result<(), ()> {
    move |x, y| callback(0, x, x.len() / n, y).ok_or(())
}

fn control(complex: f64, atol: f64, rtol: f64, splits: f64, bytes: f64, guard: f64) -> Control {
    Control {
        abs_tol: atol,
        rel_tol: rtol,
        norm: if complex != 0.0 { Norm::Complex } else { Norm::Individual },
        max_evals: u64::MAX,
        max_splits: splits as u64,
        max_bytes: bytes as usize,
        keep_regions: true,
        guard: (guard > 0.0).then_some(guard),
    }
}

/// How many regions `bytes` has room for (engine.rs's max_regions): a region is `geometry` words, 3 m values, 20 bytes.
fn room(bytes: f64, geometry: f64, m: f64) -> f64 {
    (bytes / (8.0 * geometry + 24.0 * m + 20.0)).floor().max(1.0)
}

/// The result, or own(0) when it is the room for regions that ended the call and not the machine's memory.
fn finish(call: &mut Call, r: Result<Outcome, CubatureError<()>>, start: f64, room: f64, geometry: usize, m: usize) -> Result<(), i32> {
    let r = match r {
        Err(CubatureError::OutOfMemory) if start > room => return Err(own(0)),
        r => r.map_err(code)?,
    };
    let regions = r.regions.ok_or(HOST)?;
    if r.status == Status::MaxRegions {
        return Err(if regions.count as f64 >= room { own(0) } else { MEMORY });
    }
    call.give_f64s(r.estimate)?;
    call.give_f64s(r.error)?;
    call.give_f64s(vec![r.evals as f64, r.splits as f64])?;
    call.give(Array::F64(regions.geometry), &[regions.count, geometry])?;
    call.give(Array::F64(regions.estimate), &[regions.count, m])?;
    call.give(Array::F64(regions.error), &[regions.count, m])
}

/// What both kernels hold while they refine, for at most `regions` regions of `geometry` words in n variables, with a rule of
/// `points` points.
///
/// A region is its geometry, 3 m values, a number of 4 bytes and an entry of 16 in the heap, each in a vector that doubles:
/// at most twice the size, and the old one of half that beside it while it moves, so 3 times.  The pieces they leave
/// behind have sizes that add up to less than the next one and are no room for it: once more.  The copy that is given back is
/// made when the vectors no longer grow, of 16 m bytes and the geometry: less than the two that are then free again.
/// Beside them: the block of points and values (`block`, and the points' t on infinite sides) and, for each component,
/// 12 sums and 19 numbers in `adapt`, and the result.
fn refining(n: f64, m: f64, regions: f64, geometry: f64, points: f64) -> Need {
    let block = points.min(MAX_BATCH as f64).min((1048576.0 / m).floor().max(1.0));
    let (geometry, values) = (8.0 * geometry, 24.0 * m);
    Need {
        work: 4.0 * regions * (geometry + values + 20.0) + 8.0 * block * (2.0 * n + m) + 256.0 * m + 40.0 * geometry,
        largest: (2.0 * regions * geometry.max(values)).max(8.0 * block * n.max(m)),
        results: regions * (geometry + 16.0 * m) + 16.0 * m + 8.0 * block * (n + m),
    }
}

/// The points of a rule, by its number: 0 the default, 1 Genz-Malik, 2 Gauss-Kronrod 15, 3 Gauss-Kronrod 21.
fn rule_points(rule: f64, n: f64) -> f64 {
    match rule as u32 {
        3 => 21f64.powf(n),
        2 => 15f64.powf(n),
        _ if n < 2.0 => 15.0,
        _ => 1.0 + 2.0 * n * (n + 1.0) + n.exp2(),
    }
}

/// The most regions that k points cut a box of n variables into: one makes at most 2^n - 1 cuts.
fn cut_into(n: f64, k: f64) -> f64 {
    1.0 + k * (n.exp2() - 1.0)
}

/// Integrate over a box.  Arrays: its corners a and b (infinite allowed), points to cut it at (k n numbers) or None.
/// Numbers: n, m, the rule (`rule_points`), 1 if the components are the parts of complex numbers, atol, rtol, the most
/// bisections, the bytes for the regions, the guard (SPEC.md; 0: the rule's own).  Function: m values at each row of X, all finite.
/// Results: the estimates, their errors, [evaluations, bisections], and for each region 2 n limits, m estimates, m errors.
/// Its errors: 0 the regions need more bytes, 1 a sum or a point is beyond the range of a double.
pub const BOXES: Kernel = Kernel {
    name: "cubature",
    what: "Cubature",
    // (the regions, `refining`.  The direction's sums: 16 n m.  The pairs of the Genz-Malik rule: n^2.  For k points: their t,
    // 8 n k; numbers of points of 4 bytes, in vectors that double, for the regions waiting to be cut, on a path of at most
    // n (log2 k + 1) cuts, each point in at most 2^n of them; the coordinates of a cut's median, 8 k)
    need: |x, len| {
        let (&[n, m, rule, _, _, _, splits, bytes, _], &[_, _, coordinates]) = (x, len) else { return Need::default() };
        let k = coordinates / n;
        let path = n * (k.max(1.0).log2() + 1.0) + 2.0;
        let regions = room(bytes, 2.0 * n, m).min(cut_into(n, k) + splits);
        let mut need = refining(n, m, regions, 2.0 * n, rule_points(rule, n));
        need.work += 16.0 * n * m + 4.0 * n * n + k * (8.0 * n + 16.0 + 16.0 * path.min(n.exp2())) + 2.0 * path * (16.0 * n + 32.0);
        need
    },
    run: |call| {
        let [n, m, rule, complex, atol, rtol, splits, bytes, guard] = call.numbers()?;
        let (a, b, points) = (call.f64s(0)?, call.f64s(1)?, call.f64s_or_none(2)?.unwrap_or_default());
        if n < 1.0 || a.len() != n as usize {
            return Err(HOST);
        }
        let start = cut_into(n, points.len() as f64 / n);
        let options = BoxOptions {
            control: control(complex, atol, rtol, splits, bytes, guard),
            rule: *[BoxRule::Auto, BoxRule::GenzMalik, BoxRule::Gk15, BoxRule::Gk21].get(rule as usize).ok_or(HOST)?,
            points,
        };
        let r = integrate_box(values(a.len()), m as usize, &a, &b, &options, &stop);
        finish(call, r, start, room(bytes, 2.0 * n, m), 2 * a.len(), m as usize)
    },
};

/// Integrate over simplices.  Array: n + 1 vertices of n coordinates for each.  Numbers: n, m, s (the rule has degree
/// 2 s + 1), 1 if the components are the parts of complex numbers, atol, rtol, the most bisections, the bytes for the
/// regions, the difference of the largest and the least binary exponent of the coordinates.
/// Function, results and errors as above; a region's geometry: engine/algo-cubature-cubature/src/lib.rs, `Regions`.
pub const SIMPLICES: Kernel = Kernel {
    name: "cubature-simplices",
    what: "Cubature on simplices",
    // (the regions.  Of the rule: n + 1 bytes for each point, 24 (s + 1) m of sums, m values at the points with |beta| = 2 and
    // two tables of (n + 1)^2 numbers.  A volume: 16 bytes for each simplex, and for the determinant 2^n integers of
    // `words` words: a difference of coordinates has all its bits within the spread of the exponents + 56, and num.rs adds
    // those of n!; the second time for a simplex that needs longer ones)
    need: |x, len| {
        let (&[n, m, s, _, _, _, splits, bytes, spread], &[coordinates]) = (x, len) else { return Need::default() };
        let (q, points) = (n + 1.0, simplex_points(n as usize, s as usize) as f64);
        let count = coordinates / (n * q);
        let regions = room(bytes, q * q + 2.0, m).min(count + splits);
        let words = (n * (spread + 56.0 + n.log2()) / 64.0).ceil() + 2.0;
        let mut need = refining(n, m, regions, q * q + 2.0, points);
        need.work += points * q + 24.0 * (s + 1.0) * m + 4.0 * q * (q + 1.0) * m + 48.0 * q * q + 16.0 * count + 16.0 * n.exp2() * words;
        need.largest = need.largest.max(8.0 * n.exp2() * words).max(points * q);
        need
    },
    run: |call| {
        let [n, m, s, complex, atol, rtol, splits, bytes, _] = call.numbers()?;
        let vertices = call.f64s(0)?;
        let (d, geometry) = (n as usize, (n as usize + 1).pow(2) + 2);
        if d < 1 || s as usize > largest_s(d) {
            return Err(HOST);
        }
        let options = SimplexOptions { control: control(complex, atol, rtol, splits, bytes, 0.0), s: s as usize };
        let r = integrate_simplices(values(d), m as usize, d, &vertices, &options, &stop);
        finish(call, r, (vertices.len() / (d * (d + 1))) as f64, room(bytes, geometry as f64, m), geometry, m as usize)
    },
};
