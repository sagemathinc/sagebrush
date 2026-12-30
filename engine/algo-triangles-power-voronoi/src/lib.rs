//! Voronoi and power diagrams of sites in the plane, clipped to a convex window: cells, areas, centroids, second
//! moments and neighbours.  All decisions are exact.  See SPEC.md.

mod cell;
mod geo;
mod input;
mod num;
mod plane;
mod poll;
mod round;
mod tri;

use cell::{measure, measure_exact, Work};
use geo::NONE;
use input::Problem;
pub use plane::{voronoi, Plane, INFINITY};
use poll::Poll;
pub use sagebrush_bigint::{BigInt, BigRational};
use tri::{Built, Tri};

/// The convex window.
#[derive(Clone, Debug, PartialEq)]
pub enum Window<T> {
    /// Sides: 0 bottom, 1 right, 2 top, 3 left.
    Box { min: [T; 2], max: [T; 2] },
    /// Vertices in order, in either orientation; side e joins vertex e to the next one.
    Polygon(Vec<[T; 2]>),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// A NaN or an infinity (or a rational with denominator zero).
    NotFinite,
    /// Not one weight per site.
    LengthMismatch,
    /// The window is not convex or has no area.
    BadWindow,
    /// The sites lie on one line, to the rounding of their coordinates (`voronoi`).
    Flat,
    TooLarge(&'static str),
    Cancelled,
    /// A state that the proof excludes.
    Internal(&'static str),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::NotFinite => f.write_str("the input has a NaN or an infinity"),
            Error::LengthMismatch => f.write_str("there must be one weight per site"),
            Error::BadWindow => f.write_str("the window is not a convex polygon with nonzero area"),
            Error::Flat => f.write_str("the sites lie on one line"),
            Error::TooLarge(s) => write!(f, "too large: {s}"),
            Error::Cancelled => f.write_str("cancelled"),
            Error::Internal(s) => write!(f, "internal error: {s}"),
        }
    }
}

impl std::error::Error for Error {}

/// What bounds a cell along one side.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Side {
    /// The cell of this site is on the other side.
    Site(usize),
    /// This side of the window (an index into the input's sides).
    Window(usize),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    Cell,
    /// At the position of this site, which has a larger weight, or an equal one and a smaller index.
    Duplicate(usize),
    /// No interior in the whole plane (only with weights).
    Hidden,
    /// No interior in the window.
    Outside,
}

/// The measures of one cell with interior.
#[derive(Clone, Debug, PartialEq)]
pub struct Measures<T> {
    pub area: T,
    pub centroid: [T; 2],
    /// The integral of the squared distance from the site.
    pub second_moment: T,
}

/// The diagram.  The vertices and sides of cell i are numbers `starts[i]..starts[i + 1]` of `vertices` and `sides`.
#[derive(Clone, Debug, PartialEq)]
pub struct Diagram<T> {
    pub starts: Vec<usize>,
    pub vertices: Vec<[T; 2]>,
    /// Side k joins vertex k to the next vertex of the same cell.
    pub sides: Vec<Side>,
    pub status: Vec<Status>,
    /// None for an empty cell.
    pub measures: Vec<Option<Measures<T>>>,
    /// Pairs i < j of sites with a common side, sorted.
    pub neighbours: Vec<(usize, usize)>,
    pub stats: Stats,
}

/// Counts of work, for tests and tuning.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Stats {
    /// Signs that needed integers.
    pub exact_signs: u64,
    /// Vertices and cells whose numbers needed big integers (f64 mode).
    pub exact_values: u64,
}

impl<T> Diagram<T> {
    /// The vertices of cell i, counterclockwise from the lexicographically smallest; empty for no such site.
    pub fn cell(&self, i: usize) -> &[[T; 2]] {
        self.range(i).and_then(|r| self.vertices.get(r)).unwrap_or(&[])
    }

    /// The labels of the sides of cell i.
    pub fn cell_sides(&self, i: usize) -> &[Side] {
        self.range(i).and_then(|r| self.sides.get(r)).unwrap_or(&[])
    }

    fn range(&self, i: usize) -> Option<std::ops::Range<usize>> {
        Some(*self.starts.get(i)?..*self.starts.get(i.checked_add(1)?)?)
    }
}

/// The power diagram of f64 data (the Voronoi diagram without weights).  `cancel` is asked between blocks of work (SPEC.md,
/// section 7); true stops.
pub fn power_diagram(
    sites: &[[f64; 2]],
    weights: Option<&[f64]>,
    window: &Window<f64>,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Diagram<f64>, Error> {
    let mut poll = Poll::new(cancel);
    let p = input::from_f64(sites, weights, window, &mut poll)?;
    let mut balls = Vec::new();
    let mut slow = 0;
    let mut d = diagram(&p, sites.len(), weights.is_some(), &mut poll, &mut |i, poly, out, poll| {
        let m = measure(&p.geo, i, poly, &p.scale, out, &mut balls, &mut slow, poll)?;
        Ok(Measures { area: m.area, centroid: m.centroid, second_moment: m.moment })
    })?;
    d.stats.exact_values = slow;
    Ok(d)
}

/// The power diagram of integer data, with rational results.
pub fn power_diagram_i64(
    sites: &[[i64; 2]],
    weights: Option<&[i64]>,
    window: &Window<i64>,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Diagram<BigRational>, Error> {
    let mut poll = Poll::new(cancel);
    let p = input::from_i64(sites, weights, window, &mut poll)?;
    exact(&p, sites.len(), weights.is_some(), &mut poll)
}

/// The power diagram of rational data, with rational results.
pub fn power_diagram_rational(
    sites: &[[BigRational; 2]],
    weights: Option<&[BigRational]>,
    window: &Window<BigRational>,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Diagram<BigRational>, Error> {
    let mut poll = Poll::new(cancel);
    let p = input::from_rational(sites, weights, window, &mut poll)?;
    exact(&p, sites.len(), weights.is_some(), &mut poll)
}

fn exact(p: &Problem, n: usize, weighted: bool, poll: &mut Poll) -> Result<Diagram<BigRational>, Error> {
    diagram(p, n, weighted, poll, &mut |i, poly, out, poll| {
        let m = measure_exact(&p.geo, i, poly, &p.den, poll)?;
        out.extend(m.vertices);
        Ok(Measures { area: m.area, centroid: m.centroid, second_moment: m.moment })
    })
}

/// One Lloyd step for uniform density: every site with a cell moves to the cell's centroid, the others stay.
/// Returns the new sites and the diagram of the old ones.
pub fn lloyd_step(
    sites: &[[f64; 2]],
    weights: Option<&[f64]>,
    window: &Window<f64>,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<(Vec<[f64; 2]>, Diagram<f64>), Error> {
    let d = power_diagram(sites, weights, window, cancel)?;
    let new = sites.iter().zip(&d.measures).map(|(s, m)| m.as_ref().map_or(*s, |m| m.centroid)).collect();
    Ok((new, d))
}

type Measurer<'a, T> = dyn FnMut(usize, &[geo::Row], &mut Vec<[T; 2]>, &mut Poll) -> Result<Measures<T>, Error> + 'a;

fn diagram<T>(p: &Problem, n: usize, weighted: bool, poll: &mut Poll, meas: &mut Measurer<T>) -> Result<Diagram<T>, Error> {
    let g = &p.geo;
    let win = &p.win;
    // inside, sites have the numbers of `p`; `outer` and `inner` translate to the caller's and back
    let outer = |i: u32| p.order[i as usize] as usize;
    let mut inner = vec![0u32; n];
    for (k, &i) in p.order.iter().enumerate() {
        inner[i as usize] = k as u32;
    }
    let mut status = vec![Status::Hidden; n];

    // one site per position: the largest weight, then the smallest index
    let mut ids: Vec<u32> = (0..n as u32).collect();
    poll.spend(n as u64)?;
    ids.sort_unstable_by(|&i, &j| {
        let (a, b) = (i as usize, j as usize);
        g.cmp_x(a, b).then_with(|| g.cmp_y(a, b)).then_with(|| g.cmp_w(b, a)).then(outer(i).cmp(&outer(j)))
    });
    poll.spend(n as u64)?;
    let mut last = NONE;
    ids.retain(|&i| {
        let (a, b) = (i as usize, last as usize);
        if last != NONE && g.cmp_x(a, b).is_eq() && g.cmp_y(a, b).is_eq() {
            status[outer(i)] = Status::Duplicate(outer(last));
            return false;
        }
        last = i;
        true
    });

    let mut work = Work::default();
    let (mut nb, mut ts) = (Vec::new(), Vec::new());
    let mut built = tri::build(g, &ids, poll)?;
    if weighted {
        // drop the sites whose lifted point is no strict vertex of the hull
        if let Built::Tri(t) = &built {
            let mut keep = Vec::with_capacity(ids.len());
            for &i in &ids {
                poll.tick(g)?;
                if t.at[i as usize] != NONE {
                    t.star(i as usize, &mut nb, &mut ts)?;
                    if work.plane_cell(g, i as usize, &nb, poll)? {
                        keep.push(i);
                    }
                }
            }
            let vertices = ids.iter().filter(|&&i| t.at[i as usize] != NONE).count();
            if keep.len() < vertices {
                built = tri::build(g, &keep, poll)?;
            }
        }
    }

    let mut inside = Vec::new();
    let mut at = vec![NONE; n]; // position on the line
    match &built {
        Built::Tri(t) => {
            inside.reserve_exact(t.v.len());
            for k in 0..t.v.len() {
                poll.tick(g)?;
                inside.push(t.alive(k) && surely_inside(g, t, k, &win.pts));
            }
        }
        Built::Line(l) => {
            for (k, &i) in l.iter().enumerate() {
                at[i as usize] = k as u32;
            }
        }
    }

    let mut d = Diagram {
        starts: Vec::with_capacity(n + 1),
        vertices: Vec::new(),
        sides: Vec::new(),
        status,
        measures: Vec::with_capacity(n),
        neighbours: Vec::new(),
        stats: Stats::default(),
    };
    d.starts.push(0);
    for site in 0..n {
        let i = inner[site] as usize;
        poll.tick(g)?;
        let mut measures = None;
        let mut safe = false;
        let present = match &built {
            Built::Tri(t) => {
                let there = t.at[i] != NONE;
                if there {
                    let open = t.star(i, &mut nb, &mut ts)?;
                    safe = !open && ts.iter().all(|&t| inside[t as usize]);
                }
                there
            }
            Built::Line(l) => {
                nb.clear();
                let k = at[i] as usize;
                if at[i] != NONE {
                    if k > 0 {
                        nb.push(l[k - 1]);
                    }
                    nb.extend(l.get(k + 1));
                }
                at[i] != NONE
            }
        };
        if present {
            if work.window_cell(g, i, &nb, win, safe, poll)? {
                d.status[site] = Status::Cell;
                measures = Some(meas(i, &work.poly, &mut d.vertices, poll)?);
                for r in &work.poly {
                    d.sides.push(if r.q == NONE {
                        let j = outer(r.p);
                        if j > site {
                            d.neighbours.push((site, j));
                        }
                        Side::Site(j)
                    } else {
                        Side::Window(win.label[r.p as usize - win.first])
                    });
                }
            } else {
                d.status[site] = Status::Outside;
            }
        }
        d.measures.push(measures);
        d.starts.push(d.sides.len());
    }
    d.neighbours.sort_unstable();
    d.stats.exact_signs = g.fallbacks.get();
    Ok(d)
}

/// Is the point of equal power of a triangle certainly inside the window?  Search a triangle of the window's fan that
/// contains it, roughly, then prove it with three signs.
fn surely_inside(g: &geo::Geo, t: &Tri, k: usize, w: &[u32]) -> bool {
    let [a, b, c] = t.v[k];
    if a == t.inf || b == t.inf || c == t.inf {
        return false;
    }
    let i = a as usize;
    let (r, s) = (g.row(i, b as usize), g.row(i, c as usize));
    let d = 2.0 * (r.a * s.b - s.a * r.b);
    let (x, y) = (g.x[i] + (r.c * s.b - s.c * r.b) / d, g.y[i] + (r.a * s.c - s.a * r.c) / d);
    let (x0, y0) = (g.x[w[0] as usize], g.y[w[0] as usize]);
    let (mut lo, mut hi) = (1, w.len() - 1);
    while hi - lo > 1 {
        let mid = (lo + hi) / 2;
        let p = w[mid] as usize;
        if (g.x[p] - x0) * (y - y0) - (g.y[p] - y0) * (x - x0) >= 0.0 {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    let f = [w[0], w[lo], w[hi]];
    (0..3).all(|e| g.det_surely_positive(&r, &s, &g.side(i, f[e] as usize, f[(e + 1) % 3] as usize)))
}
