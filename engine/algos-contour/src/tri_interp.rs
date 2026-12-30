//! Interpolation on given triangles and tetrahedra (engine/algo-contour-tri-interp), for lib/_packs/contour_tri_interp.py.

use algohost::*;
use tri_interp::{orient2d_sign, CubicInterp, Error, Gradients, LinearInterp, Outside, TetLinear, TetMesh, TetOutside, Triangulation, DEFAULT_TOL};

fn code(e: Error) -> i32 {
    use Error::*;
    match e {
        Cancelled => STOPPED,
        Memory => MEMORY,
        Empty => own(0),
        NotFinite { .. } => own(1),
        CoordinateTooLarge { .. } => own(2),
        Index { .. } => own(3),
        Degenerate { .. } | Clockwise { .. } => own(4),
        EdgeOverlap { .. } => own(5),
        EdgeTooShort { .. } => own(6),
        NotConverged { .. } => own(7),
        GradientTooLarge { .. } => own(8),
        TooLarge(_) => own(9),
        Shape { .. } | NeighbourMismatch { .. } | Tolerance => HOST,
    }
}

fn filled<T: Clone>(n: usize, v: T) -> Result<Vec<T>, i32> {
    let mut a = Vec::new();
    a.try_reserve_exact(n).map_err(|_| MEMORY)?;
    a.resize(n, v);
    Ok(a)
}

/// Asked at every 2^14th step of this file's own loops.
fn poll(i: usize) -> Result<(), i32> {
    if i & 0x3fff == 0 && stop() { Err(STOPPED) } else { Ok(()) }
}

/// The part of all area that triangles turned over by rounding may have together.
const SLIVERS: f64 = 1e-10;

/// The triangles turned counterclockwise, without those of area 0.  With `strict`, those that are not
/// counterclockwise are left out: Qhull's rounding can turn a sliver over, which then lies on its neighbour.  If these are
/// no slivers, the triangles overlap.
fn turned(points: &[[f64; 2]], cells: &[[u32; 3]], strict: bool) -> Result<Vec<[u32; 3]>, i32> {
    let mut kept = Vec::new();
    kept.try_reserve_exact(cells.len()).map_err(|_| MEMORY)?;
    let (mut left_out, mut whole) = (0.0, 0.0);
    for (i, &[a, b, c]) in cells.iter().enumerate() {
        poll(i)?;
        let [Some(&p), Some(&q), Some(&r)] = [a, b, c].map(|v| points.get(v as usize)) else { return Err(own(3)) };
        let area = ((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])).abs();
        whole += area;
        match orient2d_sign(p, q, r) {
            None => return Err(own(1)),
            Some(s) if s > 0 => kept.push([a, b, c]),
            Some(s) if s < 0 && !strict => kept.push([a, c, b]),
            Some(s) if s < 0 => left_out += area,
            _ => {}
        }
    }
    // (true also if an area is beyond the range)
    if strict && !(left_out <= SLIVERS * whole && whole.is_finite()) {
        return Err(own(5));
    }
    Ok(kept)
}

fn mesh(points: &[[f64; 2]], cells: &[[u32; 3]]) -> Result<Triangulation, i32> {
    match Triangulation::new(points, &turned(points, cells, false)?, None, &stop) {
        Err(Error::EdgeOverlap { .. }) => {}
        other => return other.map_err(code),
    }
    Triangulation::new(points, &turned(points, cells, true)?, None, &stop).map_err(code)
}

/// The values at the queries by `eval`, and which of the queries are outside.
///
/// A query on the hull is seldom exactly on it once its coordinates are rounded, and SciPy counts one as inside that is
/// outside by a rounding error.  Here such a query is moved by at most `shift` times its way to `centre`, a point well
/// inside; what is inside then gets the value there.
fn around<const D: usize>(
    queries: &[[f64; D]],
    k: usize,
    shift: f64,
    centre: [f64; D],
    locate: impl Fn(&[[f64; D]]) -> Result<Vec<i32>, Error>,
    eval: impl Fn(&[[f64; D]]) -> Result<Vec<f64>, Error>,
) -> Result<(Vec<f64>, Vec<u32>), i32> {
    let mut values = eval(queries).map_err(code)?;
    // (what is outside is NaN; a NaN may also be a value's)
    let mut asked: Vec<u32> = filled(queries.len(), 0)?;
    let mut count = 0;
    for i in 0..queries.len() {
        poll(i)?;
        if k == 0 || values[i * k].is_nan() {
            asked[count] = i as u32;
            count += 1;
        }
    }
    asked.truncate(count);
    let mut moved = filled(count, [0.0; D])?;
    // First those that are outside; then each round moves those still outside further, so that none goes much further
    // than it must: across a thin triangle the values may change much on a short way.
    for step in [0.0, shift / 256.0, shift / 16.0, shift] {
        for (i, (to, &from)) in moved.iter_mut().zip(&asked).enumerate() {
            poll(i)?;
            let q = queries[from as usize];
            *to = std::array::from_fn(|d| q[d] + step * (centre[d] - q[d]));
        }
        let place = locate(&moved).map_err(code)?;
        let mut inside = 0;
        for (i, &at) in place.iter().enumerate() {
            poll(i)?;
            if at >= 0 && step > 0.0 {
                // (one by one: there are few)
                let row = eval(&moved[i..=i]).map_err(code)?;
                values[asked[i] as usize * k..][..k].copy_from_slice(&row);
            }
            if at < 0 {
                asked[i - inside] = asked[i];
            } else {
                inside += 1;
            }
        }
        asked.truncate(place.len() - inside);
        moved.truncate(asked.len());
    }
    Ok((values, asked))
}

/// The mean of the cells' centres, each weighted with its size (relative to the box, so that nothing overflows).
fn centre<const D: usize, const C: usize>(points: &[[f64; D]], cells: &[[u32; C]], size: impl Fn(&[[f64; D]; C]) -> f64) -> Result<[f64; D], i32> {
    let (mut lo, mut hi) = ([f64::INFINITY; D], [f64::NEG_INFINITY; D]);
    for (i, cell) in cells.iter().enumerate() {
        poll(i)?;
        for &v in cell {
            for d in 0..D {
                lo[d] = lo[d].min(points[v as usize][d]);
                hi[d] = hi[d].max(points[v as usize][d]);
            }
        }
    }
    let (mut sum, mut whole) = ([0.0; D], 0.0);
    for (i, cell) in cells.iter().enumerate() {
        poll(i)?;
        let p = cell.map(|v| std::array::from_fn(|d| if hi[d] > lo[d] { (points[v as usize][d] - lo[d]) / (hi[d] - lo[d]) } else { 0.0 }));
        let w = size(&p).abs();
        whole += w;
        for d in 0..D {
            sum[d] += w * p.iter().map(|p| p[d]).sum::<f64>() / C as f64;
        }
    }
    Ok(std::array::from_fn(|d| lo[d] + if whole > 0.0 { sum[d] / whole } else { 0.5 } * (hi[d] - lo[d])))
}

fn rows<T, const D: usize>(flat: &[T]) -> Result<&[[T; D]], i32> {
    match flat.as_chunks() {
        (rows, []) => Ok(rows),
        _ => Err(HOST),
    }
}

/// The surface at the queries: linear, or the C1 cubic if there are gradients.  Arrays: the points (n x 2), the
/// triangles (uint32, T x 3), the values (n x k), the gradients (n x k x 2) or None, the queries (m x 2).  Numbers: k,
/// the shift of `around`.  Results: the values (m x k), and which queries are outside (uint32).
pub const SURFACE: Kernel = Kernel {
    name: "tri_interp",
    what: "Interpolation on triangles",
    // For n points, T triangles, m queries (bytes).
    // Triangulation::new: points copied 16 n, least 4 n, adjacency 8 n + 48 T, triangles 12 T, boundary 4 n, hints
    // 2 T; the tree (if it is needed) 4 T + 16 T, and its nodes of 40, at most T, in a table that grows once from T / 2
    // to T: 60 T.  `turned` 12 T.  The interpolant's values, gradients and 24 T; `around`: 8 m k + 8 m k, 4 m, 16 m, 4 m.
    need: |x, len| {
        let (&[k, _], &[p, t, f, g, q]) = (x, len) else { return Need::default() };
        let (n, t, m) = (p / 2.0, t / 3.0, q / 2.0);
        Need {
            work: 32.0 * n + 178.0 * t + 8.0 * (f + g) + m * (16.0 * k + 28.0) + 4096.0,
            largest: (40.0 * t + 400.0).max(8.0 * f).max(8.0 * g).max(8.0 * m * k).max(16.0 * n).max(16.0 * m),
            results: 8.0 * m * k + 4.0 * m,
        }
    },
    run: |call| {
        let [k, shift] = call.numbers()?;
        let k = k as usize;
        let (points, cells) = (call.f64s(0)?, call.u32s(1)?);
        let t = mesh(rows(&points)?, rows(&cells)?)?;
        drop((points, cells));
        let (values, gradients, queries) = (call.f64s(2)?, call.f64s_or_none(3)?, call.f64s(4)?);
        let q = rows(&queries)?;
        let mid = centre(t.points(), t.triangles(), |[a, b, c]| (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))?;
        let locate = |q: &[[f64; 2]]| t.locate(q, &stop);
        let outside = Outside::Fill(f64::NAN);
        let (values, out) = match gradients {
            None => {
                let s = LinearInterp::new(&t, &values, k).map_err(code)?;
                drop(values);
                around(q, k, shift, mid, locate, |q| s.eval(q, outside, &stop))?
            }
            Some(g) => {
                let s = CubicInterp::new(&t, &values, k, Gradients::Given(&g), &stop).map_err(code)?;
                drop((values, g));
                around(q, k, shift, mid, locate, |q| s.eval(q, outside, &stop))?
            }
        };
        call.give(Array::F64(values), &[q.len(), k])?;
        let n = out.len();
        call.give(Array::U32(out), &[n])
    },
};

/// The gradients of least edge energy at the points.  Arrays: the points (n x 2), the triangles (uint32, T x 3), the
/// values (n x k).  Number: k.  Result: the gradients (n x k x 2).
pub const GRADIENTS: Kernel = Kernel {
    name: "tri_gradients",
    what: "The gradients of a surface",
    // The triangulation as above (32 n + 154 T).  A system: 5 T, 88 + 4 + 16 + 4 for a point, 48 for an edge, of
    // which there are at most 3 T; two of them at a time if a column has NaN and one before had none.  A column: 1 T,
    // 56 n, and in the solver 96 n.
    need: |x, len| {
        let (&[k], &[p, t, f]) = (x, len) else { return Need::default() };
        let (n, t) = (p / 2.0, t / 3.0);
        Need {
            work: 408.0 * n + 453.0 * t + 16.0 * f + 16.0 * k + 4096.0,
            largest: (144.0 * t + 400.0).max(16.0 * f).max(88.0 * n).max(16.0 * k),
            results: 16.0 * f,
        }
    },
    run: |call| {
        let [k] = call.numbers()?;
        let k = k as usize;
        let (points, cells) = (call.f64s(0)?, call.u32s(1)?);
        let t = mesh(rows(&points)?, rows(&cells)?)?;
        drop((points, cells));
        let values = call.f64s(2)?;
        let (g, _) = tri_interp::estimate_gradients(&t, &values, k, DEFAULT_TOL, &stop).map_err(code)?;
        call.give(Array::F64(g), &[t.points().len(), k, 2])
    },
};

/// The linear interpolant in space.  Arrays: the points (n x 3), the tetrahedra (uint32, T x 4), the values (n x k), the
/// queries (m x 3).  Numbers and results: as `tri_interp`.
pub const SPACE: Kernel = Kernel {
    name: "tet_interp",
    what: "Interpolation on tetrahedra",
    // TetMesh::new: points copied 24 n, 1 n; tetrahedra copied 16 T, signs 1 T, faces 8 n + 48 T; the tree 4 T + 16 T, its
    // nodes of 56, at most T: 84 T.  The rest as `tri_interp`, a query taking 24.
    need: |x, len| {
        let (&[k, _], &[p, t, f, q]) = (x, len) else { return Need::default() };
        let (n, t, m) = (p / 3.0, t / 4.0, q / 3.0);
        Need {
            work: 33.0 * n + 169.0 * t + 8.0 * f + m * (16.0 * k + 36.0) + 4096.0,
            largest: (56.0 * t + 400.0).max(8.0 * f).max(8.0 * m * k).max(24.0 * n).max(24.0 * m),
            results: 8.0 * m * k + 4.0 * m,
        }
    },
    run: |call| {
        let [k, shift] = call.numbers()?;
        let k = k as usize;
        let (points, cells, values, queries) = (call.f64s(0)?, call.u32s(1)?, call.f64s(2)?, call.f64s(3)?);
        let (p, c, q) = (rows(&points)?, rows::<_, 4>(&cells)?, rows(&queries)?);
        let t = TetMesh::new(p, c, &stop).map_err(code)?;
        let mid = centre(p, c, |p| {
            let [u, v, w]: [[f64; 3]; 3] = [1, 2, 3].map(|i| [0, 1, 2].map(|d| p[i][d] - p[0][d]));
            u[0] * (v[1] * w[2] - v[2] * w[1]) - u[1] * (v[0] * w[2] - v[2] * w[0]) + u[2] * (v[0] * w[1] - v[1] * w[0])
        })?;
        let s = TetLinear::new(&t, &values, k).map_err(code)?;
        let (values, out) = around(q, k, shift, mid, |q| t.locate(q, &stop), |q| s.eval(q, TetOutside::Fill(f64::NAN), &stop))?;
        call.give(Array::F64(values), &[q.len(), k])?;
        let n = out.len();
        call.give(Array::U32(out), &[n])
    },
};

/// The least triangle that holds each query, its boundary with it, exactly.  Arrays: the points (n x 2), the triangles
/// (uint32, T x 3, either way round; those of area 0 hold nothing), the queries (m x 2).  Result: m numbers of triangles
/// (uint32), 2^32 - 1 for none.
pub const LOCATE: Kernel = Kernel {
    name: "tri_locate",
    what: "Finding points in triangles",
    // the triangulation as `tri_interp` has it, 4 T for the numbers, 4 m for the places
    need: |_, len| {
        let &[p, t, q] = len else { return Need::default() };
        let (n, t, m) = (p / 2.0, t / 3.0, q / 2.0);
        Need {
            work: 32.0 * n + 182.0 * t + 4.0 * m + 4096.0,
            largest: (40.0 * t + 400.0).max(16.0 * n).max(4.0 * m),
            results: 4.0 * m,
        }
    },
    run: |call| {
        let (points, cells) = (call.f64s(0)?, call.u32s(1)?);
        let (p, c) = (rows(&points)?, rows::<_, 3>(&cells)?);
        let t = Triangulation::new(p, &turned(p, c, false)?, None, &stop).map_err(code)?;
        // (which of the given triangles each of those with an area is)
        let mut number: Vec<u32> = filled(t.triangles().len(), 0)?;
        let mut k = 0;
        for (i, abc) in c.iter().enumerate() {
            poll(i)?;
            let [a, b, c] = abc.map(|v| p[v as usize]);
            if orient2d_sign(a, b, c) != Some(0) {
                number[k] = i as u32;
                k += 1;
            }
        }
        let queries = call.f64s(2)?;
        let at = t.locate(rows(&queries)?, &stop).map_err(code)?;
        let mut place: Vec<u32> = filled(at.len(), u32::MAX)?;
        for (i, (to, &j)) in place.iter_mut().zip(&at).enumerate() {
            poll(i)?;
            if j >= 0 {
                *to = number[j as usize];
            }
        }
        call.give(Array::U32(place), &[at.len()])
    },
};

/// The least tetrahedron that holds each query.  Arrays: the points (n x 3), the tetrahedra (uint32, T x 4), the queries
/// (m x 3).  Result: as `tri_locate`.
pub const LOCATE_SPACE: Kernel = Kernel {
    name: "tet_locate",
    what: "Finding points in tetrahedra",
    // the mesh as `tet_interp` has it
    need: |_, len| {
        let &[p, t, q] = len else { return Need::default() };
        let (n, t, m) = (p / 3.0, t / 4.0, q / 3.0);
        Need {
            work: 33.0 * n + 169.0 * t + 4.0 * m + 4096.0,
            largest: (56.0 * t + 400.0).max(24.0 * n).max(4.0 * m),
            results: 4.0 * m,
        }
    },
    run: |call| {
        let (points, cells, queries) = (call.f64s(0)?, call.u32s(1)?, call.f64s(2)?);
        let t = TetMesh::new(rows(&points)?, rows::<_, 4>(&cells)?, &stop).map_err(code)?;
        let at = t.locate(rows(&queries)?, &stop).map_err(code)?;
        let mut place: Vec<u32> = filled(at.len(), u32::MAX)?;
        for (i, (to, &j)) in place.iter_mut().zip(&at).enumerate() {
            poll(i)?;
            if j >= 0 {
                *to = j as u32;
            }
        }
        call.give(Array::U32(place), &[at.len()])
    },
};
