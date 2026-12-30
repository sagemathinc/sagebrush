//! Delaunay triangulations in the plane, with constraints or of a polygon with holes (engine/algo-triangles-cdt), for
//! lib/_packs/triangles_cdt.py.

use algohost::*;
use sb_cdt::{triangulate, triangulate_polygon, Constraints, Error, Outcome, Triangulation, NONE};

// What a call became: the first number of its first result.  From NOT_FINITE on it is the only result, and the numbers
// after it say where.
const EVEN_ODD: f64 = 0.0;
const REACHABLE: f64 = 1.0;
const COLLINEAR: f64 = 2.0;
const NOT_FINITE: f64 = 3.0;
const BAD_INDEX: f64 = 4.0;
const CROSSING: f64 = 5.0;
const SHORT_RING: f64 = 6.0;
const TOUCH: f64 = 7.0;
const HOLE_OUTSIDE: f64 = 8.0;
const HOLE_IN_HOLE: f64 = 9.0;

/// What `triangulate` takes at most, for n points and k constraints, in bytes; usize has 4 bytes, a Vec 12, and a list that
/// doubles holds twice its numbers, and while it grows its old half too.
///
/// Without constraints: the sorted points, their first indices and ranks are 24 n and stay (sorting them takes twice that,
/// before).  Then the largest is the divide and conquer: edge records 72 n (never more than 3 n edges), their free list
/// 36 n, the half-edges of each 24 n, the triangles' corners and neighbours 48 n, the hull 12 n: 192 n.  The mesh made from
/// it has 58 n (two u32s and a flag for each of 6 n half-edges, a u32 for each point).  The output stage, beside the mesh:
/// regions 8 n, flags 5 n, the list to sort 32 n, places 8 n, the results 62 n: less, so the results need no room of their own.
///
/// The constraints' own lists: spans 12 k, ends 24 k while they grow, numbers 12 k, duplicates 24 k, and to join them, orders 16 k,
/// segments 24 k, runs 16 k.  Inserting them: a copy of the mesh, 58 n (in the search for a crossing the copies are two, too);
/// remap 24 n; and one cavity may have all 2 n triangles: its list 16 n + 8 n, two sides of together 2 n pairs 32 n + 16 n, their edges
/// 32 n, chain 16 n + 8 n, triangles 96 n + 24 n, five lists of positions 80 n, a stack 24 n: 376 n.  The runs' vertices, at most two for each
/// of 3 n edges and one more a run: 8 (3 n + k), with 48 k for the lists.  Gift-wrapping's jobs are few (24) unless a check fails that
/// never has.
fn triangulating(n: f64, k: f64) -> f64 {
    let plain = 24.0 * n + 192.0 * n;
    if k == 0.0 {
        return plain + 4096.0;
    }
    let inserting = 24.0 * n + 116.0 * n + 24.0 * n + 376.0 * n + 24.0 * n;
    inserting.max(plain) + 200.0 * k + 4096.0
}

/// The results of n points: at most 2 n triangles with two times three u32s and four flags, a u32 a point, a status.
fn results(n: f64) -> f64 {
    56.0 * n + 4.0 * n + 24.0
}

/// The largest array: a list of six u32s a point that doubled, the edge records, or a list of the constraints.
fn largest(n: f64, k: f64) -> f64 {
    72.0 * n + 16.0 * k + 64.0
}

fn pairs(v: &[f64]) -> Result<&[[f64; 2]], i32> {
    match v.as_chunks() {
        (p, []) => Ok(p),
        _ => Err(HOST),
    }
}

fn flags(v: Vec<bool>) -> Array {
    Array::U8(v.into_iter().map(u8::from).collect())
}

/// The status of a refused input, or the code of an error that has none.
fn refusal(e: Error) -> Result<[f64; 3], i32> {
    let at = |what: f64, i: usize| Ok([what, i as f64, 0.0]);
    match e {
        Error::Cancelled => Err(STOPPED),
        Error::TooManyPoints | Error::TooManyConstraints => Err(own(0)),
        Error::Internal(_) => Err(own(1)),
        Error::NoRings => Err(HOST),
        Error::NonFinite { index } => at(NOT_FINITE, index),
        Error::IndexOutOfRange { constraint } => at(BAD_INDEX, constraint),
        Error::Crossing { first, second, .. } => Ok([CROSSING, first as f64, second as f64]),
        Error::RingTooShort { ring } => at(SHORT_RING, ring),
        Error::RingsTouch { edge, point } => Ok([TOUCH, edge as f64, point as f64]),
        Error::HoleOutside { ring } => at(HOLE_OUTSIDE, ring),
        Error::HoleInHole { ring } => at(HOLE_IN_HOLE, ring),
    }
}

fn status(call: &mut Call, s: [f64; 3]) -> Result<(), i32> {
    call.give(Array::F64(s.to_vec()), &[3])
}

fn triangles(call: &mut Call, triangles: Vec<[u32; 3]>, neighbours: Vec<[u32; 3]>) -> Result<(), i32> {
    let t = triangles.len();
    call.give(Array::U32(triangles.into_flattened()), &[t, 3])?;
    call.give(Array::U32(neighbours.into_flattened()), &[t, 3])
}

/// The constrained Delaunay triangulation of n points in the plane.  Arrays: the points, 2 n; the constraints, 2 k indices
/// (uint32), or None.  No numbers.  Results: the status; then the triangles (t, 3), their neighbours (t, 3), 2^32 - 1 for none,
/// which sides are on a constraint (t, 3), which triangles are inside (t), and each point's vertex (n).  Points on a line: the
/// status, the vertices in order, and each point's vertex.
pub const CDT: Kernel = Kernel {
    name: "cdt",
    what: "A Delaunay triangulation",
    need: |_, len| {
        let &[points, ends] = len else { return Need::default() };
        let (n, k) = (points / 2.0, ends / 2.0);
        Need { work: triangulating(n, k), largest: largest(n, k), results: results(n) }
    },
    run: |call| {
        let points = call.f64s(0)?;
        let ends = call.u32s_or_none(1)?.unwrap_or_default();
        if ends.len() % 2 != 0 {
            return Err(HOST);
        }
        let constraints: Vec<[usize; 2]> = ends.chunks_exact(2).map(|c| [c[0] as usize, c[1] as usize]).collect();
        drop(ends);
        let found = triangulate(pairs(&points)?, &constraints, &stop);
        drop((points, constraints));
        match found {
            Err(e) => status(call, refusal(e)?),
            Ok(Outcome::Collinear(line)) => {
                status(call, [COLLINEAR, 0.0, 0.0])?;
                let (m, n) = (line.chain.len(), line.vertex_of.len());
                call.give(Array::U32(line.chain), &[m])?;
                call.give(Array::U32(line.vertex_of), &[n])
            }
            Ok(Outcome::Triangulation(Triangulation { triangles: t, neighbours, constrained, inside, inside_rule, vertex_of, constraints, .. })) => {
                drop::<Constraints>(constraints);
                let rule = if inside_rule == sb_cdt::InsideRule::EvenOdd { EVEN_ODD } else { REACHABLE };
                status(call, [rule, 0.0, 0.0])?;
                let (m, n) = (t.len(), vertex_of.len());
                triangles(call, t, neighbours)?;
                call.give(flags(constrained.into_flattened()), &[m, 3])?;
                call.give(flags(inside), &[m])?;
                call.give(Array::U32(vertex_of), &[n])
            }
        }
    },
};

/// The triangles of a polygon with holes.  Arrays: the points of all rings, 2 n; where each ring starts (uint32), and n at the
/// end; the first ring is the outer one.  Results: the status; the triangles and their neighbours, as `CDT` gives them; and
/// each point's vertex.
pub const POLYGON: Kernel = Kernel {
    name: "cdt-polygon",
    what: "The triangulation of a polygon",
    // (each point starts an edge, a constraint; the points are copied, 48 n while that list grows; edges 8 n, two numbers a
    // vertex 8 n, a ring's points 12 n; three numbers a ring)
    need: |_, len| {
        let &[points, starts] = len else { return Need::default() };
        let n = points / 2.0;
        Need { work: triangulating(n, n) + 76.0 * n + 24.0 * starts, largest: largest(n, n) + 12.0 * starts, results: results(n) }
    },
    run: |call| {
        let (points, starts) = (call.f64s(0)?, call.u32s(1)?);
        let p = pairs(&points)?;
        let rings: Option<Vec<&[[f64; 2]]>> = starts.windows(2).map(|w| p.get(w[0] as usize..w[1] as usize)).collect();
        let rings = rings.ok_or(HOST)?;
        match triangulate_polygon(&rings, &stop) {
            Err(e) => status(call, refusal(e)?),
            Ok(t) => {
                status(call, [EVEN_ODD, 0.0, 0.0])?;
                let n = t.vertex_of.len();
                triangles(call, t.triangles, t.neighbours)?;
                call.give(Array::U32(t.vertex_of), &[n])
            }
        }
    },
};

/// Triangles to look a point up in.
struct Search<'a> {
    points: &'a [[f64; 2]],
    triangles: &'a [[u32; 3]],
    neighbours: &'a [[u32; 3]],
    /// brings the coordinates near 1
    scale: f64,
    /// how far below 0 a barycentric coordinate of a point inside may be
    tol: f64,
}

impl Search<'_> {
    /// The barycentric coordinates of q in triangle t, for each corner.
    fn weights(&self, t: usize, q: [f64; 2]) -> [f64; 3] {
        let s = self.scale;
        let [a, b, c] = self.triangles[t].map(|v| self.points[v as usize]);
        let d = |p: [f64; 2], o: [f64; 2]| [(p[0] - o[0]) * s, (p[1] - o[1]) * s];
        let cross = |u: [f64; 2], v: [f64; 2]| u[0] * v[1] - u[1] * v[0];
        let (ab, ac) = (d(b, a), d(c, a));
        let area = cross(ab, ac);
        // (each from the side opposite to it, so that it is small there without cancellation)
        [cross(d(c, b), d(q, b)) / area, cross(d(a, c), d(q, c)) / area, cross(ab, d(q, a)) / area]
    }

    fn holds(&self, w: [f64; 3]) -> bool {
        w.iter().all(|&x| x >= -self.tol)
    }

    /// The first triangle that holds q, of all.
    fn scan(&self, q: [f64; 2], steps: &mut Steps) -> Result<u32, i32> {
        for t in 0..self.triangles.len() {
            steps.one()?;
            if self.holds(self.weights(t, q)) {
                return Ok(t as u32);
            }
        }
        Ok(NONE)
    }

    /// A triangle that holds q, by a walk from triangle t over sides that q is beyond (in a Delaunay triangulation it ends;
    /// where rounding, or constraints, let it go round, all triangles are looked at).  Also the last one of the walk.
    fn walk(&self, mut t: usize, q: [f64; 2], steps: &mut Steps) -> Result<(u32, usize), i32> {
        for i in 0..self.triangles.len() {
            steps.one()?;
            let w = self.weights(t, q);
            if self.holds(w) {
                return Ok((t as u32, t));
            }
            // (from another side each time, against going round)
            let beyond = (0..3).map(|k| (i + k) % 3).filter(|&k| w[k] < -self.tol);
            let mut next = None;
            for k in beyond {
                next = Some(self.neighbours[t][k]);
                if next != Some(NONE) {
                    break;
                }
            }
            match next {
                // (beyond a side of the hull, which is convex)
                Some(NONE) => return Ok((NONE, t)),
                Some(n) => t = n as usize,
                // (a triangle so thin that its area is rounded to 0)
                None => break,
            }
        }
        Ok((self.scan(q, steps)?, t))
    }
}

/// Polls on every 4096th step.
struct Steps(u32);

impl Steps {
    fn one(&mut self) -> Result<(), i32> {
        self.0 = self.0.wrapping_add(1);
        if self.0 % 4096 == 1 && stop() {
            return Err(STOPPED);
        }
        Ok(())
    }
}

/// A square grid over the points' box: for each cell a triangle that has a vertex in it, or in the last cell before it that
/// has one, to start a walk from.
struct Grid {
    side: usize,
    low: [f64; 2],
    per: [f64; 2],
    near: Vec<u32>,
}

impl Grid {
    fn cell(&self, p: [f64; 2]) -> usize {
        // (`as` keeps it at 0 or above, and NaN is 0)
        let at = |k: usize| (((p[k] - self.low[k]) * self.per[k]) as usize).min(self.side - 1);
        at(1) * self.side + at(0)
    }
}

/// The triangle that holds each of m points, of a Delaunay triangulation of a convex set.  Arrays: the n vertices, 2 n; the
/// triangles, 3 t, and their neighbours, 3 t, as `CDT` gives them; the m points, 2 m.  Numbers: the tolerance; 1 to look at all
/// triangles for each point.  Result: m triangles, 2^32 - 1 for none.
pub const LOCATE: Kernel = Kernel {
    name: "cdt-locate",
    what: "Finding the triangles of points",
    // (the grid has at most a cell for each point asked for, and one for each eight triangles, some four vertices)
    need: |_, len| {
        let &[_, corners, _, asked] = len else { return Need::default() };
        let (t, m) = (corners / 3.0, asked / 2.0);
        Need { work: 4.0 * m + 4.0 * m.min(t / 8.0) + 64.0, largest: 4.0 * m + 8.0, results: 4.0 * m }
    },
    run: |call| {
        let [tol, all] = call.numbers()?;
        let (points, corners, sides, asked) = (call.f64s(0)?, call.u32s(1)?, call.u32s(2)?, call.f64s(3)?);
        let (points, asked) = (pairs(&points)?, pairs(&asked)?);
        let ((triangles, []), (neighbours, [])) = (corners.as_chunks::<3>(), sides.as_chunks::<3>()) else { return Err(HOST) };
        let t = triangles.len();
        if neighbours.len() != t
            || corners.iter().any(|&v| v as usize >= points.len())
            || sides.iter().any(|&s| s as usize >= t && s != NONE)
        {
            return Err(HOST);
        }
        let steps = &mut Steps(0);
        let (mut low, mut high) = ([f64::INFINITY; 2], [f64::NEG_INFINITY; 2]);
        for p in points {
            for k in 0..2 {
                low[k] = low[k].min(p[k]);
                high[k] = high[k].max(p[k]);
            }
        }
        let width = [0, 1].map(|k| high[k] * 0.5 - low[k] * 0.5); // (half of it: the whole may be too large)
        let most = width[0].max(width[1]);
        let scale = if (1e-100..1e100).contains(&most) || !(most > 0.0) { 1.0 } else { (1.0 / most).min(f64::MAX) };
        let s = Search { points, triangles, neighbours, scale, tol };
        let side = (asked.len().min(t / 8) as f64).sqrt() as usize;
        let mut grid = Grid { side: side.max(1), low, per: width.map(|w| if w > 0.0 { side as f64 * 0.5 / w } else { 0.0 }), near: vec![NONE; side * side] };
        if side > 0 && all == 0.0 {
            for (i, c) in triangles.iter().enumerate() {
                steps.one()?;
                for &v in c {
                    let cell = grid.cell(points[v as usize]);
                    grid.near[cell] = i as u32;
                }
            }
            let mut before = 0;
            for cell in &mut grid.near {
                before = if *cell == NONE { before } else { *cell };
                *cell = before;
            }
        }
        let slack = width.map(|w| 2.0 * w * tol.abs());
        let mut found = Vec::with_capacity(asked.len());
        let mut last = 0;
        for &q in asked {
            steps.one()?;
            let within = |k: usize| q[k] >= low[k] - slack[k] && q[k] <= high[k] + slack[k];
            found.push(if t == 0 || !(within(0) && within(1)) {
                NONE
            } else if all != 0.0 {
                s.scan(q, steps)?
            } else {
                let start = grid.near.get(grid.cell(q));
                let (hit, end) = s.walk(start.map_or(last, |&t| t as usize), q, steps)?;
                last = end;
                hit
            });
        }
        call.give(Array::U32(found), &[asked.len()])
    },
};
