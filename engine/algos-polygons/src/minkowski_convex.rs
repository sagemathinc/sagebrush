//! Exact Minkowski sums of polytopes in the plane and in space (engine/algo-polygons-minkowski-convex), for
//! lib/_packs/polygons_minkowski_convex.py.

use algohost::*;
use minkowski_convex::{sum2, sum3_within, BigInt, BigRational, Error, Points, Shape, Sign};

const NUMBER: f64 = std::mem::size_of::<BigInt>() as f64;

/// The points of an array, D numbers each: a whole number of `n` bytes, and its denominator of `d` bytes unless d is 0, both
/// little-endian in two's complement.
enum List<const D: usize> {
    Whole(Vec<[i64; D]>),
    Exact(Vec<[BigRational; D]>),
}

fn small(bytes: &[u8]) -> i64 {
    let fill = if bytes.last().is_some_and(|b| b & 128 != 0) { 255 } else { 0 };
    let mut b = [fill; 8];
    b[..bytes.len()].copy_from_slice(bytes);
    i64::from_le_bytes(b)
}

fn long(bytes: &[u8]) -> BigInt {
    if bytes.last().is_some_and(|b| b & 128 != 0) {
        // (-x - 1 is x with every bit turned)
        let turned: Vec<u8> = bytes.iter().map(|b| !b).collect();
        return -BigInt::from_bytes_le(Sign::Plus, &turned) - BigInt::from(1);
    }
    BigInt::from_bytes_le(Sign::Plus, bytes)
}

fn read<const D: usize, T>(bytes: &[u8], size: usize, f: impl Fn(&[u8]) -> T) -> Result<Vec<[T; D]>, i32> {
    if size == 0 || bytes.is_empty() || bytes.len() % (D * size) != 0 {
        return Err(HOST);
    }
    let mut out = Vec::with_capacity(bytes.len() / (D * size));
    for (i, p) in bytes.chunks_exact(D * size).enumerate() {
        if i % 1024 == 0 && stop() {
            return Err(STOPPED);
        }
        out.push(std::array::from_fn(|k| f(&p[k * size..(k + 1) * size])));
    }
    Ok(out)
}

impl<const D: usize> List<D> {
    fn read(bytes: Vec<u8>, n: usize, d: usize) -> Result<List<D>, i32> {
        if d == 0 && n <= 8 {
            return Ok(List::Whole(read(&bytes, n, small)?));
        }
        let one = || BigInt::from(1);
        Ok(List::Exact(read(&bytes, n + d, |b| BigRational::new_raw(long(&b[..n]), if d == 0 { one() } else { long(&b[n..]) }))?))
    }

    fn points(&self) -> Points<'_, D> {
        match self {
            List::Whole(p) => Points::I64(p),
            List::Exact(p) => Points::Rat(p),
        }
    }
}

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::TooManyVertices => own(0),
        Error::TooManyPoints | Error::TooManyPairs => own(1),
        Error::Empty(_) | Error::NotFinite { .. } | Error::ZeroDenominator { .. } | Error::NoArea | Error::Internal(_) => HOST,
    }
}

/// Rows of (place in A, place in B), one for each vertex of the sum.
fn pairs(call: &mut Call, all: impl ExactSizeIterator<Item = (usize, usize)>) -> Result<(), i32> {
    let n = all.len();
    let mut rows = Vec::with_capacity(2 * n);
    all.for_each(|(i, j)| rows.extend([i as u32, j as u32]));
    call.give(Array::U32(rows), &[n, 2])
}

/// A + B for the hulls of two lists of points.  Arrays (uint8): the points of A and of B, coded as `List` says.  Numbers: the
/// dimension (2 or 3), the bytes of a number and of a denominator (0: whole numbers), and in space the most vertices the sum
/// may have (own error 0 if it has more: it can have |A| |B|, and mostly has a few times |A| + |B|, so the caller begins low).
/// Results: a row (place in A, place in B) for each vertex, in the plane counterclockwise.  In space also the facets' cycles
/// of vertices one after the other, counterclockwise from outside, and where each begins, with the end: none for a point or a
/// segment, one for a flat sum.  Own error 1: more points or pairs than 32 bits number.
///
/// What it needs, in bytes on wasm32.  z(k): a big integer of k times the longest number, l bytes (over a common denominator:
/// at most 320 bits, or the numerator and its point's denominators): itself, 1.25 k l, and 48 for its rounding up and the
/// allocator.  A list that grows holds up to three times its length while it moves.  m: the points of both lists.
/// - The points: 2 z(1) a number as given, and on the grid 4 z(1) + 24.
/// - In the plane, a point: 48 of places in the sorts and the scan; an edge vector 3 z(2) + 48; and as many vertices as
///   points, 4 z(2) + 32 on the grid, 4 z(2) + 48 as a result, 40 of pairs.
/// - Quickhull has at most 4 m triangles (2 m that live and as many new ones): 160 each in a list that grows, two edge
///   vectors 6 z(2) and a normal 3 z(4), 100 of its points and the allocator.  Then a point has 1800 bytes of queue, places,
///   facets (2 m of 144), their corners (6 m) and edges (3 m of 24), and its copy, 4 z(1) + 24.
/// - The sum in space: 4 a b of the table of pairs; an edge's three vectors, 9 z(2) + 180, 3 m of them; for a vertex of the
///   result two points on the grid 4 z(2) + 24, a result 6 z(2) + 40, 60 of places, and two facets and six corners: a facet
///   700 on the grid and its normal 3 z(4), as a result 530 with 3 z(4) + 2 z(6), a corner 24, and 80 of the arrays given back.
pub const SUM: Kernel = Kernel {
    name: "minkowski_sum",
    what: "The Minkowski sum",
    need: |x, len| {
        let (&[dim, n, d, most], &[a, b]) = (x, len) else { return Need::default() };
        let (a, b) = (a / (dim * (n + d)), b / (dim * (n + d)));
        let (m, ab) = (a + b, a * b);
        let l = if d == 0.0 && n <= 7.0 { 8.0 } else { 8.0 + (n + dim * d).max(40.0) };
        let z = |k: f64| NUMBER + 48.0 + 1.25 * k * l;
        let points = m * (2.0 * dim * z(1.0) + 4.0 * z(1.0) + 24.0);
        if dim == 2.0 {
            return Need { work: points + m * (11.0 * z(2.0) + 216.0) + 60.0 * z(8.0), largest: m * (8.0 * NUMBER + 64.0), results: 8.0 * m };
        }
        let v = most.min(ab);
        let hulls = 4.0 * m * (580.0 + 6.0 * z(2.0) + 3.0 * z(4.0)) + m * (1824.0 + 4.0 * z(1.0));
        let edges = 3.0 * m * (9.0 * z(2.0) + 180.0);
        let sum = v * (14.0 * z(2.0) + 148.0 + 2.0 * (1230.0 + 6.0 * z(4.0) + 2.0 * z(6.0)) + 6.0 * 24.0 + 80.0);
        Need {
            work: points + hulls + 4.0 * ab + edges + sum + 60.0 * z(8.0),
            largest: (4.0 * ab).max(1300.0 * m).max(1300.0 * v),
            results: 40.0 * v,
        }
    },
    run: |call| {
        let [dim, n, d, most] = call.numbers()?;
        let (n, d) = (n as usize, d as usize);
        if dim == 2.0 {
            let (a, b) = (List::<2>::read(call.u8s(0)?, n, d)?, List::<2>::read(call.u8s(1)?, n, d)?);
            let s = sum2(&a.points(), &b.points(), &stop).map_err(code)?;
            return pairs(call, s.vertices.iter().map(|v| v.pair));
        }
        let (a, b) = (List::<3>::read(call.u8s(0)?, n, d)?, List::<3>::read(call.u8s(1)?, n, d)?);
        let s = sum3_within(&a.points(), &b.points(), most as u64, &stop).map_err(code)?;
        pairs(call, s.vertices.iter().map(|v| v.pair))?;
        let facets = match &s.shape {
            Shape::Point | Shape::Segment => &[],
            Shape::Flat(f) => std::slice::from_ref(f),
            Shape::Solid(f) => &f[..],
        };
        let mut starts = vec![0];
        let mut corners = Vec::with_capacity(facets.iter().map(|f| f.cycle.len()).sum());
        for (i, f) in facets.iter().enumerate() {
            if i % 4096 == 0 && stop() {
                return Err(STOPPED);
            }
            corners.extend(&f.cycle);
            starts.push(corners.len());
        }
        call.give_u32s(corners)?;
        call.give_u32s(starts)
    },
};
