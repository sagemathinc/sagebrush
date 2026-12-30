//! Alpha shapes in the plane and in space (engine/algo-shapes-alpha-shape), for lib/_packs/shapes_alpha_shape.py.
//!
//! How many simplices a set of points has, and how much its nearly equal radii take as exact fractions, is known only
//! afterwards.  So the caller says how much of both a call may take, `need` counts with that, and a call that finds it
//! isn't enough returns one of the errors 0 and 1, for the caller to ask again with more.

use al_c_alpha_shape::{nearest, usual_simplices, Error, Filtration, Limits, Shape, ShapeOptions};
use algohost::*;

fn code(e: Error) -> i32 {
    use Error::*;
    match e {
        Cancelled => STOPPED,
        OutOfMemory => MEMORY,
        TooManySimplices => own(0),
        ExactBytes => own(1),
        TooManyPoints => own(2),
        NotFinite { .. } => own(3),
        BadAlpha => own(4),
        BadThreshold => own(5),
        BadDimension | BadIndex | Degenerate | Internal => HOST,
    }
}

// What the calls take, by engine/algo-shapes-alpha-shape/src: n points, s simplices at one time, e bytes of fractions,
// coordinates that are integers of b bits times one power of two, in dimension d.
//
// A filtration that is made keeps, for each point, its coordinates (24) and two numbers (8); for each simplex 32 of the mesh,
// its rank (4) and at most one critical value in a list that doubles (8).  The mesh and its marks (36) get their room at once
// if s is what `usual_simplices` says; else they grow, and the old and the new are there together.
fn mesh(n: f64, s: f64, d: f64) -> f64 {
    let grown = if s <= usual_simplices(n as usize, d as usize) as f64 { 1.0 } else { 2.0 };
    grown * s
}
fn held(n: f64, s: f64, d: f64) -> f64 {
    32.0 * n + 32.0 * mesh(n, s, d) + 12.0 * s
}
/// While it is made: first the order of insertion (36 a point), the mesh, and the lists of free, removed and new simplices, which
/// double (4, 4 and 12 a simplex, of which the last two are together at most s); then the ranks: 24 a simplex to sort, the
/// list that doubles, four lists of numbers, and the fractions, for which room is asked a second time.  And a gcd's own memory.
fn made(n: f64, s: f64, e: f64, b: f64, d: f64) -> f64 {
    let inserted = 68.0 * n + 36.0 * mesh(n, s, d) + 48.0 * s;
    let ranked = 32.0 * n + 32.0 * mesh(n, s, d) + 56.0 * s + 2.0 * e;
    inserted.max(ranked) + 200_000.0 + 400.0 * b
}
/// A region's exact measure: 384 bits, or a big integer with up to four times the room it needs.
fn sum(b: f64, d: f64) -> f64 {
    if b <= 125.0 && d * b + 38.0 <= 382.0 { 48.0 } else { 64.0 + (d * b + 38.0) / 2.0 }
}
/// A shape: d + 3 numbers a simplex, d + 1 for each of its facets (at most d + 1), each list in one piece.
fn shape_size(s: f64, d: f64) -> f64 {
    4.0 * (d + 3.0 + (d + 1.0) * (d + 1.0)) * s
}
/// While a shape is made: 1 + 4 + 12 a simplex for its regions, and, for each region, its sum and 40.
fn shaping(s: f64, b: f64, d: f64) -> f64 {
    (57.0 + sum(b, d)) * s + shape_size(s, d)
}
fn largest(n: f64, s: f64, e: f64, b: f64, d: f64) -> f64 {
    (32.0 * n).max(4.0 * d * (d + 1.0) * s).max(24.0 * s).max(sum(b, d) * s).max(e)
}

struct Given<const D: usize> {
    points: Vec<f64>,
    limits: Limits,
    options: ShapeOptions,
}

impl<const D: usize> Given<D> {
    fn new(call: &mut Call, slots: f64, exact: f64, hole: f64, region: f64) -> Result<Self, i32> {
        let limits = Limits { max_simplices: slots as usize, exact_bytes: exact as usize };
        Ok(Given { points: call.f64s(0)?, limits, options: ShapeOptions { hole_threshold: hole, region_threshold: region } })
    }

    /// The filtration; its shape with this radius, NaN for the smallest that covers all points; and the radius, infinite if
    /// no shape covers them.
    fn shape(self, alpha: f64) -> Result<(Filtration<f64, D>, Shape, f64), i32> {
        let f = self.filtration()?;
        let alpha = if alpha.is_nan() { landmark(&f, f.critical_all_points())? } else { alpha };
        let s = f.shape(alpha, &self.options, &stop).map_err(code)?;
        Ok((f, s, alpha))
    }

    fn filtration(&self) -> Result<Filtration<f64, D>, i32> {
        let (rows, rest) = self.points.as_chunks::<D>();
        if !rest.is_empty() {
            return Err(HOST);
        }
        Filtration::new(rows, &self.limits, &stop).map_err(code)
    }
}

fn landmark<const D: usize>(f: &Filtration<f64, D>, k: Option<usize>) -> Result<f64, i32> {
    k.map_or(Ok(f64::INFINITY), |k| f.critical_alpha(k).map_err(code))
}

/// An alpha shape.  Array: the points, a row each.  Numbers: the dimension, the most simplices at one time, the most bytes of
/// fractions, the bits of the coordinates, alpha or NaN, the thresholds of holes and regions.  Results: the simplices, the region of each,
/// the facets of the boundary, the region of each, each region's area or volume and perimeter or surface area,
/// [alpha, the critical radii for all points and for one region, area or volume, perimeter or surface area].
pub const SHAPE: Kernel = Kernel {
    name: "alpha-shape",
    what: "The alpha shape",
    need: |x, len| {
        let (&[d, s, e, b, ..], &[values]) = (x, len) else { return Need::default() };
        let n = values / d;
        Need { work: made(n, s, e, b, d).max(held(n, s, d) + shaping(s, b, d)), largest: largest(n, s, e, b, d), results: shape_size(s, d) + 16.0 * s }
    },
    run: |call| {
        fn run<const D: usize>(call: &mut Call) -> Result<(), i32> {
            let [_, slots, exact, _, alpha, hole, region] = call.numbers()?;
            let (f, s, alpha) = Given::<D>::new(call, slots, exact, hole, region)?.shape(alpha)?;
            let ends = [landmark(&f, f.critical_all_points())?, landmark(&f, f.critical_one_region())?];
            drop(f);
            let (k, m, r) = (s.num_simplices(), s.num_facets(), s.num_regions());
            let mut sizes: Vec<f64> = Vec::new();
            sizes.try_reserve_exact(2 * r).map_err(|_| MEMORY)?;
            sizes.extend(s.region_measure.iter().zip(&s.region_boundary).flat_map(|(&a, &b)| [a, b]));
            call.give(Array::U32(s.simplices), &[k, D + 1])?;
            call.give(Array::U32(s.simplex_region), &[k])?;
            call.give(Array::U32(s.facets), &[m, D])?;
            call.give(Array::U32(s.facet_region), &[m])?;
            call.give(Array::F64(sizes), &[r, 2])?;
            call.give_f64s(vec![alpha, ends[0], ends[1], s.measure, s.boundary_measure])
        }
        if call.numbers.first() == Some(&2.0) { run::<2>(call) } else { run::<3>(call) }
    },
};

/// The radii at which the shape changes, ascending.  Array and numbers: as above, up to the bits.
pub const SPECTRUM: Kernel = Kernel {
    name: "alpha-spectrum",
    what: "The alpha spectrum",
    need: |x, len| {
        let (&[d, s, e, b], &[values]) = (x, len) else { return Need::default() };
        let n = values / d;
        Need { work: made(n, s, e, b, d).max(held(n, s, d) + 8.0 * s), largest: largest(n, s, e, b, d), results: 8.0 * s }
    },
    run: |call| {
        fn run<const D: usize>(call: &mut Call) -> Result<(), i32> {
            let [_, slots, exact, _] = call.numbers()?;
            let f = Given::<D>::new(call, slots, exact, 0.0, 0.0)?.filtration()?;
            call.give_f64s(f.critical_alphas(&stop).map_err(code)?)
        }
        if call.numbers.first() == Some(&2.0) { run::<2>(call) } else { run::<3>(call) }
    },
};

/// Which region each query point is in, or on the boundary of.  Arrays: the points, the queries.  Numbers: those of the shape, and
/// the one region to look at, or -1.  Result: the regions' numbers, 2^32 - 1 for none.
pub const REGIONS: Kernel = Kernel {
    name: "alpha-regions",
    what: "Looking up points in an alpha shape",
    // (beside the shape: 20 a simplex, a copy of all points, and 44 a query for their order and the result)
    need: |x, len| {
        let (&[d, s, e, b, ..], &[values, queries]) = (x, len) else { return Need::default() };
        let (n, q) = (values / d, queries / d);
        let asked = shape_size(s, d) + 16.0 * s + 20.0 * s + 24.0 * (n + q) + 44.0 * q;
        Need { work: made(n, s, e, b, d).max(held(n, s, d) + shaping(s, b, d).max(asked)), largest: largest(n, s, e, b, d).max(24.0 * (n + q)), results: 4.0 * q }
    },
    run: |call| {
        fn run<const D: usize>(call: &mut Call) -> Result<(), i32> {
            let [_, slots, exact, _, alpha, hole, region, only] = call.numbers()?;
            let queries = call.f64s(1)?;
            let (f, s, _) = Given::<D>::new(call, slots, exact, hole, region)?.shape(alpha)?;
            let only = (only >= 0.0).then_some(only as u32);
            let found = f.regions_at(&s, only, queries.as_chunks::<D>().0, &stop).map_err(code)?;
            let n = found.len();
            call.give(Array::U32(found), &[n])
        }
        if call.numbers.first() == Some(&2.0) { run::<2>(call) } else { run::<3>(call) }
    },
};

/// The nearest point of each query point.  Arrays: the points, the queries.  Number: the dimension.  Result: the points' numbers,
/// 2^32 - 1 for a query that isn't finite.
pub const NEAREST: Kernel = Kernel {
    name: "nearest-points",
    what: "Looking for the nearest points",
    // (a copy of all, and a number for each; the integers of three points)
    need: |x, len| {
        let (&[d], &[values, queries]) = (x, len) else { return Need::default() };
        let all = (values + queries) / d;
        Need { work: 28.0 * all + 200_000.0, largest: 24.0 * all, results: 4.0 * queries / d }
    },
    run: |call| {
        let [d] = call.numbers()?;
        let (points, queries) = (call.f64s(0)?, call.f64s(1)?);
        let found = if d == 2.0 {
            nearest(points.as_chunks::<2>().0, queries.as_chunks::<2>().0, &stop)
        } else {
            nearest(points.as_chunks::<3>().0, queries.as_chunks::<3>().0, &stop)
        };
        let found = found.map_err(code)?;
        let n = found.len();
        call.give(Array::U32(found), &[n])
    },
};
