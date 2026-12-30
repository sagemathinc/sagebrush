//! The changes of variable (Shampine 2008, sections 4.2 and 5) as legs: a leg starts at an end of the interval, a waypoint, the
//! middle of a segment or the origin, and its parameter u >= 0 is the distance from there in the paper's variable t
use crate::value::Point;
use crate::{Error, C64, VALUES_MAX};

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Map {
    /// u^2 (3 - u)/2, 0 <= u <= 1: half of a finite interval, from its end
    Cubic,
    /// the same map from the middle: u (3 - u^2)/2, 0 <= u <= 1/2
    CubicMid,
    /// (u/(1 - u))^2, u <= 1/2: a half line near its end
    Square,
    /// the same map near infinity: u = 1 - t
    SquareTail,
    /// u/(1 - u^2), u <= 0.6: the line near 0
    Line,
    /// .. near infinity: u = 1 - |t|
    LineTail,
}
impl Map {
    fn phi(self, u: f64) -> f64 {
        match self {
            Map::Cubic => u * u * (3.0 - u) * 0.5,
            Map::CubicMid => u * (3.0 - u * u) * 0.5,
            Map::Square => (u / (1.0 - u)).powi(2),
            Map::SquareTail => ((1.0 - u) / u).powi(2),
            Map::Line => u / (1.0 - u * u),
            Map::LineTail => (1.0 - u) / (u * (2.0 - u)),
        }
    }
    /// |d phi/du|
    fn slope(self, u: f64) -> f64 {
        match self {
            Map::Cubic => 1.5 * u * (2.0 - u),
            Map::CubicMid => 1.5 * (1.0 - u * u),
            Map::Square => 2.0 * u / (1.0 - u).powi(3),
            Map::SquareTail => 2.0 * (1.0 - u) / u / u / u,
            Map::Line => (1.0 + u * u) / (1.0 - u * u).powi(2),
            Map::LineTail => {
                let (t, d) = (1.0 - u, 2.0 - u);
                (1.0 + t * t) / (d * d) / u / u
            }
        }
    }
}

/// x = o + d phi(u); the integral over the leg is `fac` times that of f(x(u)) slope(u)
#[derive(Clone, Copy, Debug)]
pub struct Leg<P> {
    o: P,
    d: P,
    pub fac: P,
    map: Map,
    /// a point that x does not reach
    far: P,
    /// its segment is shorter than the precision asks for
    pub short: bool,
}
impl<P: Point> Leg<P> {
    pub fn at(&self, u: f64) -> (P, f64) {
        (P::along(self.o, self.d, self.map.phi(u), self.far), self.map.slope(u))
    }
    /// whether the ends of [lo, hi] are within 100 eps relatively
    pub fn too_short(&self, lo: f64, hi: f64) -> bool {
        let mid = lo + (hi - lo) * 0.5;
        if !(lo < mid && mid < hi) {
            return true;
        }
        // (a tail that reaches infinity is long, unless even its near end is beyond the doubles)
        if !self.map.phi(lo).is_finite() {
            return !self.map.phi(hi).is_finite();
        }
        let (p, q) = (P::along(self.o, self.d, self.map.phi(lo), self.far), P::along(self.o, self.d, self.map.phi(hi), self.far));
        let width = self.d.size() * self.map.slope(mid) * (hi - lo);
        width <= 100.0 * f64::EPSILON * p.size().max(q.size())
    }
}
#[doc(hidden)]
#[derive(Debug)]
pub struct Path<P> {
    pub(crate) legs: Vec<Leg<P>>,
    /// the starting subintervals: leg, lower and upper u
    pub(crate) start: Vec<(u32, f64, f64)>,
    /// the length of the range of t
    pub(crate) total: f64,
    /// b < a
    pub(crate) reversed: bool,
}
impl<P: Point> Path<P> {
    fn new() -> Path<P> {
        Path { legs: Vec::new(), start: Vec::new(), total: 0.0, reversed: false }
    }
    fn leg(&mut self, leg: Leg<P>, end: f64, n: usize, cuts: &[f64]) -> Result<(), Error> {
        self.legs.push(leg);
        self.pieces(self.legs.len() as u32 - 1, end, n, cuts)
    }
    /// n equal subintervals of 0 <= u <= end on leg k, cut also at `cuts`
    fn pieces(&mut self, k: u32, end: f64, n: usize, cuts: &[f64]) -> Result<(), Error> {
        self.total += end;
        let mut t: Vec<f64> = (0..=n).map(|i| end * (i as f64 / n as f64)).collect();
        t.extend(cuts.iter().filter(|c| **c > 0.0 && **c < end));
        t.sort_by(f64::total_cmp);
        t.dedup();
        for w in t.windows(2) {
            let piece = self.home((k, w[0], w[1]));
            self.start.push(piece);
        }
        if self.start.len() > VALUES_MAX {
            return Err(Error::TooLarge);
        }
        Ok(())
    }
    /// A piece in the half of its leg that is nearer the middle of the segment is reckoned from there, so that points near the
    /// middle have full relative accuracy too. (1 - u is exact for 1/2 <= u <= 1)
    pub(crate) fn home(&self, (k, lo, hi): (u32, f64, f64)) -> (u32, f64, f64) {
        if self.legs[k as usize].map == Map::Cubic && lo >= 0.5 {
            (k + 2, 1.0 - hi, 1.0 - lo)
        } else {
            (k, lo, hi)
        }
    }
    /// The segment from p to q with the middle m, h = (q - p)/2, minus h, and cuts beside p and q. The legs: from p, from q,
    /// from m to p, from m to q; `home` relies on this order
    fn segment(&mut self, [p, m, q]: [P; 3], h: P, mh: P, n: usize, cuts: [&[f64]; 2]) -> Result<(), Error> {
        let short = 2.0 * h.size() <= 100.0 * f64::EPSILON * p.size().max(q.size());
        let leg = |o: P, d: P, map: Map, far: P| Leg { o, d, fac: h, map, far, short };
        let k = self.legs.len() as u32;
        self.legs.extend([leg(p, h, Map::Cubic, q), leg(q, mh, Map::Cubic, p), leg(m, mh, Map::CubicMid, p), leg(m, h, Map::CubicMid, q)]);
        self.pieces(k, 1.0, n, cuts[0])?;
        self.pieces(k + 1, 1.0, n, cuts[1])
    }
}

/// (p + q)/2
pub(crate) fn middle(p: f64, q: f64) -> f64 {
    let s = p + q;
    if s.is_finite() {
        s * 0.5
    } else {
        p * 0.5 + q * 0.5
    }
}
/// Segments prepared between two questions whether to stop
const SEGMENTS: usize = 4096;

/// u with u^2 (3 - u)/2 = g, 0 <= g <= 1, by Newton's method
fn cubic_inverse(g: f64) -> f64 {
    let mut u = (g * (2.0 / 3.0)).sqrt();
    for _ in 0..50 {
        if !(u > 0.0 && u < 2.0) {
            break;
        }
        let next = u - (u * u * (3.0 - u) * 0.5 - g) / (1.5 * u * (2.0 - u));
        if (next - u).abs() <= 2.0 * f64::EPSILON * u {
            return next;
        }
        u = next;
    }
    u
}
/// Distances size, 8 size, 64 size, .. below `last`: at most 700, as many powers of 8 as the doubles have
fn graded(size: f64, last: f64) -> Vec<f64> {
    let mut out = Vec::new();
    let mut d = size;
    while d > 0.0 && d < last {
        out.push(d);
        d *= 8.0;
    }
    out
}

pub fn real_path(a: f64, b: f64, ways: &[f64], cancel: &dyn Fn() -> bool) -> Result<Path<f64>, Error> {
    if a.is_nan() || b.is_nan() || ways.iter().any(|w| !w.is_finite()) {
        return Err(Error::Domain);
    }
    let mut path = Path::new();
    if a == b {
        return if ways.iter().all(|w| *w == a) { Ok(path) } else { Err(Error::Domain) };
    }
    path.reversed = b < a;
    let (a, b) = (a.min(b), a.max(b));
    if ways.iter().any(|w| *w < a || *w > b) {
        return Err(Error::Domain);
    }
    let mut p: Vec<f64> = ways.iter().copied().filter(|w| *w != a && *w != b).collect();
    p.sort_by(f64::total_cmp);
    p.dedup_by(|x, y| x == y);
    let infinite = a.is_infinite() || b.is_infinite();
    if a.is_infinite() && b.is_infinite() && !p.is_empty() && !p.contains(&0.0) {
        // the origin of the map of the whole line stays a point where samples are dense
        p.push(0.0);
        p.sort_by(f64::total_cmp);
    }
    p.insert(0, a);
    p.push(b);
    let tail = |o: f64, d: f64, map: Map| Leg { o, d, fac: 1.0, map, far: d * f64::INFINITY, short: false };
    if p.len() == 2 && a.is_infinite() && b.is_infinite() {
        for d in [-1.0, 1.0] {
            path.leg(tail(0.0, d, Map::Line), 0.6, 3, &[])?;
            path.leg(tail(0.0, d, Map::LineTail), 0.4, 2, &[])?;
        }
        return Ok(path);
    }
    let n = 10usize.div_ceil(p.len() - 1).div_ceil(2);
    for i in 0..p.len() - 1 {
        if (i + 1) % SEGMENTS == 0 && cancel() {
            return Err(Error::Cancelled);
        }
        let (l, r) = (p[i], p[i + 1]);
        let len = r - l;
        // cuts beside the left (0) and right (1) end, as distances from it
        let mut cuts = [Vec::new(), Vec::new()];
        for (side, cut) in cuts.iter_mut().enumerate() {
            let w = [l, r][side];
            // the length of the segment on the other side
            let other = if side == 0 && i > 0 {
                l - p[i - 1]
            } else if side == 1 && i + 2 < p.len() {
                p[i + 2] - r
            } else {
                f64::INFINITY
            };
            // (1 is the length that belongs to the maps of an infinite interval)
            let size = if infinite { other.min(1.0) } else { other };
            if !w.is_finite() {
                continue;
            }
            if len.is_finite() {
                if len > 10.0 * size {
                    *cut = graded(size, len / 2.0);
                }
            } else {
                *cut = graded(size, w.abs().max(1.0).max(if other.is_finite() { 8.0 * other } else { 0.0 }));
            }
        }
        if l.is_finite() && r.is_finite() {
            let h = if len.is_finite() { len * 0.5 } else { r * 0.5 - l * 0.5 };
            let inv = |c: &Vec<f64>| c.iter().map(|d| cubic_inverse(d / h)).collect::<Vec<f64>>();
            path.segment([l, middle(l, r), r], h, -h, n, [&inv(&cuts[0]), &inv(&cuts[1])])?;
        } else {
            let (o, d, cut) = if l.is_finite() { (l, 1.0, &cuts[0]) } else { (r, -1.0, &cuts[1]) };
            let near: Vec<f64> = cut.iter().map(|c| c.sqrt() / (1.0 + c.sqrt())).collect();
            let far: Vec<f64> = cut.iter().map(|c| 1.0 / (1.0 + c.sqrt())).collect();
            path.leg(tail(o, d, Map::Square), 0.5, n, &near)?;
            path.leg(tail(o, d, Map::SquareTail), 0.5, n, &far)?;
        }
    }
    Ok(path)
}

pub fn complex_path(a: C64, b: C64, ways: &[C64], cancel: &dyn Fn() -> bool) -> Result<Path<C64>, Error> {
    let p: Vec<C64> = std::iter::once(a).chain(ways.iter().copied()).chain(std::iter::once(b)).collect();
    if p.iter().any(|z| !(z.re.is_finite() && z.im.is_finite())) {
        return Err(Error::Domain);
    }
    let mut path = Path::new();
    let segments = p.windows(2).filter(|w| w[0] != w[1]).count();
    if segments == 0 {
        return Ok(path);
    }
    let n = 10usize.div_ceil(segments).div_ceil(2);
    for (i, w) in p.windows(2).filter(|w| w[0] != w[1]).enumerate() {
        if (i + 1) % SEGMENTS == 0 && cancel() {
            return Err(Error::Cancelled);
        }
        let half = |x: f64, y: f64| if (y - x).is_finite() { (y - x) * 0.5 } else { y * 0.5 - x * 0.5 };
        let h = C64::new(half(w[0].re, w[1].re), half(w[0].im, w[1].im));
        let m = C64::new(middle(w[0].re, w[1].re), middle(w[0].im, w[1].im));
        path.segment([w[0], m, w[1]], h, C64::new(-h.re, -h.im), n, [&[], &[]])?;
    }
    Ok(path)
}
