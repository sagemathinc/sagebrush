//! Fixed values for every public function and every output field. The numbers in `fixed/data.rs` come from
//! `check/fixed_numbers.py`: exact integers, by brute force from the definitions, independent of src/.
use sagebrush_delaunay2::{delaunay, Centre, Coord, Error, Path, Shape, Triangulation, MAX_POINTS};

#[path = "fixed/data.rs"]
mod data;

pub struct Case<C: 'static, S> {
    points: &'static [[C; 2]],
    queries: &'static [[C; 2]],
    kept: &'static [u32],
    nearest: &'static [u32],
    shape: S,
}
pub struct Full {
    triangles: &'static [[u32; 3]],
    neighbours: &'static [[i32; 3]],
    hull: &'static [u32],
    cells: &'static [u32],
    locate: &'static [i32],
    centres: &'static [[f64; 3]],
    voronoi: &'static [[f64; 3]],
}
pub struct Flat {
    path: &'static [u32],
}

fn bits(c: &[Centre]) -> Vec<[u64; 3]> {
    c.iter().map(|c| [c.x, c.y, c.err].map(f64::to_bits)).collect()
}

fn full<C: Coord>(c: &Case<C, Full>) {
    let no = &mut || false;
    let d = delaunay(c.points, no).unwrap();
    assert_eq!(d.kept, c.kept);
    let Shape::Triangulation(t) = d.shape else { panic!("not a triangulation") };
    let s = &c.shape;
    assert_eq!(t.triangles(), s.triangles);
    assert_eq!(t.neighbours(), s.neighbours);
    assert_eq!(t.hull(), s.hull);
    assert_eq!(t.cells(), s.cells);
    for (i, &q) in c.queries.iter().enumerate() {
        assert_eq!(t.locate(q), Ok(s.locate[i]), "{q:?}");
        assert_eq!(t.nearest(q), Ok(c.nearest[i]), "{q:?}");
    }
    assert_eq!(t.locate_many(c.queries, no).unwrap(), s.locate);
    assert_eq!(t.nearest_many(c.queries, no).unwrap(), c.nearest);
    // bit by bit, so that -0.0 is not 0.0
    let want = |v: &[[f64; 3]]| v.iter().map(|c| c.map(f64::to_bits)).collect::<Vec<_>>();
    assert_eq!(bits(&t.circumcentres(no).unwrap()), want(s.centres));
    assert_eq!(bits(&t.voronoi_vertices(no).unwrap()), want(s.voronoi));
}

fn flat<C: Coord>(c: &Case<C, Flat>) {
    let d = delaunay(c.points, &mut || false).unwrap();
    assert_eq!(d.kept, c.kept);
    let Shape::Path(p) = d.shape else { panic!("not a path") };
    assert_eq!(p.sites(), c.shape.path);
    for (&q, &n) in c.queries.iter().zip(c.nearest) {
        assert_eq!(p.nearest(q), Ok(Some(n)), "{q:?}");
    }
}

fn triangulation<C: Coord>(p: &[[C; 2]]) -> Triangulation<C> {
    match delaunay(p, &mut || false).unwrap().shape {
        Shape::Triangulation(t) => t,
        Shape::Path(_) => panic!("path"),
    }
}

#[test]
fn ties() {
    full(&data::GRID);
    full(&data::GRID_FLOAT);
    full(&data::GRID_SUBNORMAL);
    full(&data::RING);
    full(&data::RING_AND_CENTRE);
}

#[test]
fn large_integers() {
    full(&data::RING_2E33);
    full(&data::RING_2E60);
    full(&data::CORNERS);
}

#[test]
fn near_ties_of_rounded_points() {
    full(&data::CIRCLE_ROUNDED);
    full(&data::LINE_ROUNDED);
    full(&data::CIRCLE_1E200);
}

#[test]
fn wide_exponents() {
    full(&data::RECTANGLE_WIDE);
    full(&data::RECTANGLE_WIDE_MOVED);
    full(&data::EXPONENTS);
}

#[test]
fn rounding_of_centres() {
    full(&data::CENTRE_OVERFLOW);
    full(&data::CENTRE_SUBNORMAL);
    full(&data::CENTRE_TIE);
}

#[test]
fn more_points() {
    full(&data::GRID_75);
    full(&data::UNIFORM_45);
}

#[test]
fn paths() {
    flat(&data::PATH);
    flat(&data::PATH_UPRIGHT);
    flat(&data::PATH_WIDE);
}

/// Published values: the example in the documentation of `scipy.spatial.Delaunay` (SciPy 1.18.1), which prints the triangles
/// (2, 3, 0) and (3, 1, 0), triangle 0 as the only neighbour of triangle 1, and [1, -1, 1] for the three queries.
#[test]
fn example_of_scipy() {
    let t = triangulation(&[[0.0, 0.0], [0.0, 1.1], [1.0, 0.0], [1.0, 1.0]]);
    assert_eq!(t.triangles(), [[0, 2, 3], [0, 3, 1]]);
    assert_eq!(t.neighbours(), [[-1, 1, -1], [-1, -1, 0]]);
    assert_eq!(t.locate_many(&[[0.1, 0.2], [1.5, 0.5], [0.5, 1.05]], &mut || false), Ok(vec![1, -1, 1]));
}

#[test]
fn errors() {
    assert_eq!(MAX_POINTS, 536_870_911);
    for (e, text) in [
        (Error::NotFinite(7), "point or query 7 has a coordinate that is not finite"),
        (Error::TooManyPoints, "more than 536870911 points"),
        (Error::OutOfMemory, "out of memory"),
        (Error::Cancelled, "cancelled"),
        (Error::Internal, "internal error in the Delaunay triangulation"),
    ] {
        assert_eq!(e.to_string(), text);
    }
    // each coordinate, each kind, the first one counts
    let no = &mut || false;
    let t = triangulation(&[[0.0, 0.0], [1.0, 0.0], [0.0, 1.0]]);
    let Shape::Path(p) = delaunay(&[[0.0, 0.0], [1.0, 0.0]], no).unwrap().shape else { panic!() };
    for bad in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        for q in [[bad, 0.0], [0.0, bad]] {
            let list = [[0.0, 0.0], [1.0, 1.0], q, q];
            assert_eq!(delaunay(&list, no).unwrap_err(), Error::NotFinite(2));
            assert_eq!(t.locate_many(&list, no), Err(Error::NotFinite(2)));
            assert_eq!(t.nearest_many(&list, no), Err(Error::NotFinite(2)));
            assert_eq!(t.locate(q), Err(Error::NotFinite(0)));
            assert_eq!(t.nearest(q), Err(Error::NotFinite(0)));
            assert_eq!(p.nearest(q), Err(Error::NotFinite(0)));
        }
    }
    let none: Path<f64> = match delaunay(&[], no).unwrap().shape {
        Shape::Path(p) => p,
        _ => panic!(),
    };
    assert_eq!((none.sites().len(), none.nearest([0.0, 0.0])), (0, Ok(None)));
}

/// 3,000 points on a grid of 200 x 200: the queries against a full scan, the counts against Euler's formula.
#[test]
fn queries_by_scan() {
    let mut s = 11u64;
    let mut below = |n: i64| {
        s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (s >> 33) as i64 % n
    };
    let p: Vec<[i64; 2]> = (0..3000).map(|_| [below(200), below(200)]).collect();
    let q: Vec<[i64; 2]> = (0..400).map(|_| [below(220) - 10, below(220) - 10]).collect();
    let d = delaunay(&p, &mut || false).unwrap();
    let sites = d.kept.iter().enumerate().filter(|(i, k)| *i == **k as usize).count();
    let Shape::Triangulation(t) = d.shape else { panic!() };
    assert_eq!(t.triangles().len(), 2 * sites - 2 - t.hull().len());
    let area = |a: [i64; 2], b: [i64; 2], c: [i64; 2]| (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    let near: Vec<u32> = q.iter().map(|q| (0..p.len()).min_by_key(|&i| (p[i][0] - q[0]).pow(2) + (p[i][1] - q[1]).pow(2)).unwrap() as u32).collect();
    let place: Vec<i32> = q
        .iter()
        .map(|&q| {
            let inside = |t: &[u32; 3]| {
                let [a, b, c] = t.map(|i| p[i as usize]);
                area(a, b, q) >= 0 && area(b, c, q) >= 0 && area(c, a, q) >= 0
            };
            t.triangles().iter().position(inside).map_or(-1, |i| i as i32)
        })
        .collect();
    let no = &mut || false;
    assert_eq!(t.nearest_many(&q, no).unwrap(), near);
    assert_eq!(t.locate_many(&q, no).unwrap(), place);
}

/// Every function with `cancel` stops at each of its checks, and asks often enough.
#[test]
fn cancel_everywhere() {
    let p: Vec<[i64; 2]> = (0..6400).map(|i| [i % 80, i / 80]).collect();
    let t = triangulation(&p);
    type Call<'a> = &'a dyn Fn(&mut dyn FnMut() -> bool) -> Option<Error>;
    let calls: [(&str, usize, Call); 5] = [
        ("delaunay", 100, &|c| delaunay(&p, c).err()),
        // the steps in the median tree count too: at least 10 per query here
        ("locate_many", 60, &|c| t.locate_many(&p, c).err()),
        ("nearest_many", 60, &|c| t.nearest_many(&p, c).err()),
        ("circumcentres", 12, &|c| t.circumcentres(c).err()),
        ("voronoi_vertices", 12, &|c| t.voronoi_vertices(c).err()),
    ];
    for (name, least, call) in calls {
        let mut total = 0;
        assert_eq!(call(&mut || { total += 1; false }), None);
        assert!(total >= least, "{name}: {total}");
        for stop in (0..total).step_by(total / 12) {
            let mut k = 0;
            assert_eq!(call(&mut || { k += 1; k > stop }), Some(Error::Cancelled), "{name}");
            assert_eq!(k, stop + 1, "{name}");
        }
    }
}
