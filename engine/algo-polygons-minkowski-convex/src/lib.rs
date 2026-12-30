//! Exact Minkowski sums A + B, obstacles A + (-B), difference bodies A + (-A) and the erosion A - B of convex
//! polygons and polyhedra given by points.  SPEC.md has the definitions, limits and proofs.

mod erode;
mod hull;
mod input;
mod kernel;
mod sum;

pub use input::{nearest, Points};
pub use sagebrush_bigint::{BigInt, BigRational, Sign};

use input::{ratio, read, Grid, Unit};
use kernel::{cost, note, Big, BigP, Kernel, Small};
use std::cell::Cell;
use std::fmt;

/// Most points in both lists together: positions and Quickhull's triangles (at most four a point) are numbered in 32 bits.
pub const MAX_POINTS: u64 = 1 << 30;
/// Largest product of the numbers of hull vertices in space: the pairs are numbered in 32 bits.
pub const MAX_PAIRS: u64 = u32::MAX as u64;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Which {
    A,
    B,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    Empty(Which),
    NotFinite { which: Which, index: usize },
    ZeroDenominator { which: Which, index: usize },
    TooManyPoints,
    TooManyPairs,
    /// More than the caller of `sum3_within` allows.
    TooManyVertices,
    /// The erosion of a point or a segment.
    NoArea,
    Cancelled,
    Internal(&'static str),
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Empty(w) => write!(f, "{w:?} has no points"),
            Error::NotFinite { which, index } => write!(f, "point {index} of {which:?} is not finite"),
            Error::ZeroDenominator { which, index } => write!(f, "point {index} of {which:?} has denominator 0"),
            Error::TooManyPoints => write!(f, "more than {MAX_POINTS} points"),
            Error::TooManyPairs => write!(f, "more than {MAX_PAIRS} pairs of hull vertices"),
            Error::TooManyVertices => write!(f, "more vertices than allowed"),
            Error::NoArea => write!(f, "A has no area"),
            Error::Cancelled => write!(f, "cancelled"),
            Error::Internal(s) => write!(f, "internal error: {s}"),
        }
    }
}

impl std::error::Error for Error {}

/// Counts steps and asks the callback now and then.
pub(crate) struct Ctl<'a> {
    stop: &'a dyn Fn() -> bool,
    left: Cell<u32>,
}

const PERIOD: u32 = 1 << 16;

impl Ctl<'_> {
    #[inline]
    pub(crate) fn tick(&self, steps: u32) -> Result<(), Error> {
        let l = self.left.get();
        if l > steps {
            self.left.set(l - steps);
            return Ok(());
        }
        self.left.set(PERIOD);
        #[cfg(test)]
        kernel::work::asked();
        if (self.stop)() { Err(Error::Cancelled) } else { Ok(()) }
    }
}

/// A vertex A[pair.0] + B[pair.1] (minus for an obstacle or a difference body).
#[derive(Clone, Debug, PartialEq)]
pub struct Vertex<const D: usize> {
    pub exact: [BigRational; D],
    pub approx: [f64; D],
    pub pair: (usize, usize),
}

/// Counterclockwise from the lexicographically smallest vertex; 2 vertices: a segment; 1: a point.
#[derive(Clone, Debug, PartialEq)]
pub struct Polygon {
    pub vertices: Vec<Vertex<2>>,
}

/// normal . x = offset; `cycle` numbers vertices; the facet is the sum of the faces with the vertices
/// `face_a` and `face_b` (positions in the input).
#[derive(Clone, Debug, PartialEq)]
pub struct Facet {
    pub cycle: Vec<usize>,
    pub normal: [BigInt; 3],
    pub offset: BigRational,
    pub face_a: Vec<usize>,
    pub face_b: Vec<usize>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Shape {
    Point,
    Segment,
    Flat(Facet),
    Solid(Vec<Facet>),
}

/// The vertices are in lexicographic order.
#[derive(Clone, Debug, PartialEq)]
pub struct Polyhedron {
    pub vertices: Vec<Vertex<3>>,
    pub shape: Shape,
}

/// Where 0 lies: the interior (in the whole space), the rest of the set, outside.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Side {
    In,
    On,
    Out,
}

/// The vertices of an erosion, counterclockwise from the lexicographically smallest; none: empty.
#[derive(Clone, Debug, PartialEq)]
pub struct Erosion {
    pub vertices: Vec<[BigRational; 2]>,
    pub approx: Vec<[f64; 2]>,
}

/// A callback that never cancels.
pub fn never() -> bool {
    false
}

type Stop<'a> = &'a dyn Fn() -> bool;

fn ctl(stop: Stop) -> Ctl {
    Ctl { stop, left: Cell::new(PERIOD) }
}

/// The denominator of a grid point.
fn den(p: &BigP, u: &Unit) -> BigInt {
    p.w.as_ref().map_or_else(|| u.l.clone(), |w| w * &u.l)
}

/// What the factor 2^e costs.
fn shift_cost(u: &Unit) -> u32 {
    (u.e.unsigned_abs() / 64) as u32
}

fn coords<const D: usize>(p: &BigP, u: &Unit, steps: u32, ctl: &Ctl) -> Result<[BigRational; D], Error> {
    let d = den(p, u);
    let mut res = std::array::from_fn(|_| BigRational::new_raw(BigInt::from(0), BigInt::from(1)));
    for (r, x) in res.iter_mut().zip(&p.x) {
        ctl.tick(steps + shift_cost(u))?;
        *r = ratio(x.clone(), &d, u.e);
    }
    Ok(res)
}

fn vertices<K: Kernel, const D: usize>(s: &sum::Core<K>, u: &Unit, ctl: &Ctl) -> Result<Vec<Vertex<D>>, Error> {
    let mut res = Vec::with_capacity(s.v.len());
    for (p, &(i, j)) in s.v.iter().zip(&s.pair) {
        let exact = coords(&K::pbig(p), u, 16 * K::weight(p), ctl)?;
        let approx = std::array::from_fn(|i| nearest(&exact[i]));
        res.push(Vertex { exact, approx, pair: (i as usize, j as usize) });
    }
    Ok(res)
}

fn facet<K: Kernel>(f: sum::Face<K>, s: &[K::P], u: &Unit, ctl: &Ctl) -> Result<Facet, Error> {
    let n = K::nbig(&f.n);
    // (the length of the normal decides: its other vertices may be longer than the first)
    let steps = 32 * cost(n.iter().map(BigInt::bits).max().unwrap_or(0));
    ctl.tick(steps)?;
    note(&n[0], &n[1]);
    let g = sagebrush_bigint::gcd(&n[0], &n[1]);
    ctl.tick(steps)?;
    note(&g, &n[2]);
    let g = sagebrush_bigint::gcd(&g, &n[2]);
    if g.bits() == 0 {
        return Err(Error::Internal("no normal"));
    }
    ctl.tick(steps)?;
    let normal = if g.bits() == 1 { n } else { n.map(|x| x / &g) };
    let p = K::pbig(&s[f.cycle.first().copied().unwrap_or(0) as usize]);
    ctl.tick(steps + 32 * Big::weight(&p) + shift_cost(u))?;
    (0..3).for_each(|k| note(&normal[k], &p.x[k]));
    let h = &normal[0] * &p.x[0] + &normal[1] * &p.x[1] + &normal[2] * &p.x[2];
    let ids = |v: Vec<u32>| v.into_iter().map(|i| i as usize).collect();
    Ok(Facet { cycle: ids(f.cycle), normal, offset: ratio(h, &den(&p, u), u.e), face_a: ids(f.a), face_b: ids(f.b) })
}

fn polygon<K: Kernel>(a: &[K::P], b: &[K::P], u: &Unit, ctl: &Ctl) -> Result<Polygon, Error> {
    Ok(Polygon { vertices: vertices(&sum::sum2::<K>(a, b, ctl)?, u, ctl)? })
}

fn polyhedron<K: Kernel>(a: &[K::P], b: &[K::P], u: &Unit, most: u64, ctl: &Ctl) -> Result<Polyhedron, Error> {
    let s = sum::sum3::<K>(a, b, most, ctl)?;
    let vertices = vertices(&s, u, ctl)?;
    let shape = match s.shape {
        sum::Shape::Point => Shape::Point,
        sum::Shape::Segment => Shape::Segment,
        sum::Shape::Flat(f) => Shape::Flat(facet(f, &s.v, u, ctl)?),
        sum::Shape::Solid(fs) => Shape::Solid(fs.into_iter().map(|f| facet(f, &s.v, u, ctl)).collect::<Result<_, _>>()?),
    };
    Ok(Polyhedron { vertices, shape })
}

fn plane(a: &Points<2>, b: &Points<2>, neg: bool, stop: Stop) -> Result<Polygon, Error> {
    let ctl = ctl(stop);
    match read(a, b, neg, &ctl)? {
        (Grid::Small(a, b), u) => polygon::<Small>(&a, &b, &u, &ctl),
        (Grid::Big(a, b), u) => polygon::<Big>(&a, &b, &u, &ctl),
    }
}

fn space(a: &Points<3>, b: &Points<3>, neg: bool, most: u64, stop: Stop) -> Result<Polyhedron, Error> {
    let ctl = ctl(stop);
    match read(a, b, neg, &ctl)? {
        (Grid::Small(a, b), u) => polyhedron::<Small>(&a, &b, &u, most, &ctl),
        (Grid::Big(a, b), u) => polyhedron::<Big>(&a, &b, &u, most, &ctl),
    }
}

/// A + B in the plane.
pub fn sum2(a: &Points<2>, b: &Points<2>, stop: Stop) -> Result<Polygon, Error> {
    plane(a, b, false, stop)
}

/// A + (-B) in the plane: the translations t for which B + t meets A.
pub fn obstacle2(a: &Points<2>, b: &Points<2>, stop: Stop) -> Result<Polygon, Error> {
    plane(a, b, true, stop)
}

/// A + (-A) in the plane.
pub fn difference_body2(a: &Points<2>, stop: Stop) -> Result<Polygon, Error> {
    plane(a, a, true, stop)
}

/// A + B in space.
pub fn sum3(a: &Points<3>, b: &Points<3>, stop: Stop) -> Result<Polyhedron, Error> {
    space(a, b, false, u64::MAX, stop)
}

/// A + B in space, or `TooManyVertices` as soon as it has more than `most`: what a caller with a bound on its memory asks,
/// since |A| |B| vertices are possible and a few times |A| + |B| are usual.
pub fn sum3_within(a: &Points<3>, b: &Points<3>, most: u64, stop: Stop) -> Result<Polyhedron, Error> {
    space(a, b, false, most, stop)
}

/// A + (-B) in space.
pub fn obstacle3(a: &Points<3>, b: &Points<3>, stop: Stop) -> Result<Polyhedron, Error> {
    space(a, b, true, u64::MAX, stop)
}

/// A + (-A) in space.
pub fn difference_body3(a: &Points<3>, stop: Stop) -> Result<Polyhedron, Error> {
    space(a, a, true, u64::MAX, stop)
}

/// Where 0 lies in A + (-B); `Out` means that A and B are disjoint.
pub fn meet2(a: &Points<2>, b: &Points<2>, stop: Stop) -> Result<Side, Error> {
    let ctl = ctl(stop);
    match read(a, b, true, &ctl)?.0 {
        Grid::Small(a, b) => sum::locate2(&sum::sum2::<Small>(&a, &b, &ctl)?, &ctl),
        Grid::Big(a, b) => sum::locate2(&sum::sum2::<Big>(&a, &b, &ctl)?, &ctl),
    }
}

/// As `meet2`, in space.
pub fn meet3(a: &Points<3>, b: &Points<3>, stop: Stop) -> Result<Side, Error> {
    let ctl = ctl(stop);
    match read(a, b, true, &ctl)?.0 {
        Grid::Small(a, b) => sum::locate3(&sum::sum3::<Small>(&a, &b, u64::MAX, &ctl)?, &ctl),
        Grid::Big(a, b) => sum::locate3(&sum::sum3::<Big>(&a, &b, u64::MAX, &ctl)?, &ctl),
    }
}

/// The erosion {x : x + B is contained in A} in the plane; A must have area.
pub fn erode2(a: &Points<2>, b: &Points<2>, stop: Stop) -> Result<Erosion, Error> {
    let ctl = ctl(stop);
    let (g, u) = read(a, b, false, &ctl)?;
    let v = match g {
        Grid::Small(a, b) => erode::erode::<Small>(&a, &b, &ctl)?,
        Grid::Big(a, b) => erode::erode::<Big>(&a, &b, &ctl)?,
    };
    let (mut vertices, mut approx) = (Vec::with_capacity(v.len()), Vec::with_capacity(v.len()));
    for p in &v {
        let q: [BigRational; 2] = coords(p, &u, 16 * Big::weight(p), &ctl)?;
        approx.push([nearest(&q[0]), nearest(&q[1])]);
        vertices.push(q);
    }
    Ok(Erosion { vertices, approx })
}

#[cfg(test)]
mod tests {
    use super::*;
    use kernel::work;

    /// About 2^k + 1 and 2^k + 3, without a common factor with much else.
    fn den(k: usize, i: i64) -> BigInt {
        (BigInt::from(1) << k) + BigInt::from(2 * i + 1)
    }
    fn int(x: i64) -> BigRational {
        BigRational::from_integer(BigInt::from(x))
    }
    /// x plus a tiny amount, with a long denominator
    fn near(x: i64, d: &BigInt) -> BigRational {
        BigRational::new_raw(d * BigInt::from(x) + BigInt::from(1), d.clone())
    }

    /// The work between two questions to `cancel` stays bounded for long numbers, wherever they are in the lists
    /// (SPEC.md, "Limits and errors").  The work is counted, not timed.
    #[test]
    fn work_between_questions() {
        const BITS: usize = 12_000;
        let (d1, d2) = (den(BITS, 0), den(BITS - 10, 1));
        // one product of numbers of the longest input length
        let one = cost(BITS as u64) as u64;
        let (o2, o3) = ([[0i64; 2]], [[0i64; 3]]);
        let mut worst: Vec<(String, u64)> = Vec::new();
        let mut see = |name: &str, f: &dyn Fn()| {
            work::most();
            f();
            worst.push((name.into(), work::most() / one));
        };
        // long points off any regular stride, short ones on it (every 3rd of 2000: a sample of 1000 misses them)
        let lean: Vec<_> = (0..2000).map(|i| if i % 3 == 0 { [int(i), int(1)] } else { [near(1, &d1), int(1)] }).collect();
        see("lean", &|| drop(sum2(&Points::Rat(&lean), &Points::I64(&o2), &never).unwrap()));
        let same = vec![[near(1, &d1), int(1)]; 1000];
        see("same", &|| drop(sum2(&Points::Rat(&same), &Points::I64(&o2), &never).unwrap()));
        let par: Vec<_> = (0..200).map(|i| [near(i, &d1), near(i * i, &d2)]).collect();
        see("sum2", &|| drop(sum2(&Points::Rat(&par), &Points::I64(&o2), &never).unwrap()));
        see("erode2", &|| drop(erode2(&Points::Rat(&par[..40]), &Points::I64(&[[0, 0], [0, 1]]), &never).unwrap()));
        see("meet2", &|| { meet2(&Points::Rat(&par), &Points::I64(&[[9, 90]]), &never).unwrap(); });
        let par: Vec<_> = (0..64i64).map(|i| (i % 8, i / 8)).map(|(x, y)| [near(x, &d1), near(y, &d1), near(x * x + y * y, &d1)]).collect();
        see("sum3", &|| drop(sum3(&Points::Rat(&par), &Points::I64(&o3), &never).unwrap()));
        see("meet3", &|| { meet3(&Points::Rat(&par), &Points::I64(&[[3, 3, 20]]), &never).unwrap(); });
        // a cone with a short apex, the first vertex of all its side facets
        let mut cone: Vec<_> = (0..80).map(|i| [near(5, &d1), near(i, &d1), near(i * i, &d1)]).collect();
        cone.push([int(0), int(0), int(0)]);
        see("cone", &|| drop(sum3(&Points::Rat(&cone), &Points::I64(&o3), &never).unwrap()));
        // contact at the apex: 0 is in the plane of every side facet, so no sign is decided in f64
        see("cone, meet3", &|| assert_eq!(meet3(&Points::Rat(&cone), &Points::I64(&o3), &never), Ok(Side::On)));
        // a polygon and a point on each side: the second one comes last and sees all of the polygon at once
        let mut two: Vec<_> = (0..80).map(|i| [near(i, &d1), near(i * i, &d1), int(0)]).collect();
        two.extend([-1, 1].map(|z| [int(3), int(20), int(z)]));
        see("two cones", &|| drop(sum3(&Points::Rat(&two), &Points::I64(&o3), &never).unwrap()));
        println!("work between two questions, in long products: {worst:?}");
        assert!(worst.iter().all(|w| w.1 <= 200), "{worst:?}");
    }

    /// Long fractions with small values land on a short grid; reading them must ask too.
    #[test]
    fn questions_while_reading() {
        let a: Vec<_> = (0..2000i64).map(|i| [i, i * i].map(|x| BigRational::new_raw(BigInt::from(x) << 40_000usize, BigInt::from(1) << 40_000usize))).collect();
        let asked = Cell::new(0);
        let r = sum2(&Points::Rat(&a), &Points::I64(&[[0, 0]]), &|| { asked.set(asked.get() + 1); false }).unwrap();
        assert_eq!(r.vertices.len(), 2000);
        assert!(asked.get() > 400, "{}", asked.get());
    }
}
