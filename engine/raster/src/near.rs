//! A path that reaches far outside the picture, cut to the picture's
//! neighbourhood before tiny-skia draws it.
//!
//! tiny-skia clips an edge in f32.  An edge that ends 10^7 pixels away is
//! then a pixel off inside the picture, a shape 10^9 pixels wide is not
//! drawn, and an edge 10^10 pixels long can leave the picture's rows and
//! panic.  So such a contour (a long line or a polygon in a plot of a small
//! part of it) is cut in f64, in pixels, to a box around the picture:
//! - a filled one with Sutherland and Hodgman's method.  What it adds runs
//!   along the box, outside the picture, so the winding number of each
//!   point of the picture stays;
//! - a stroked one as the pieces of its line, cut so far outside that no
//!   cap or join there is seen.
//!
//! Curves are not made into lines: one is halved by its control points
//! until each piece is in the box or out of the picture, and a piece in the
//! box is drawn as the curve it is.  A contour within FAR pixels is left as
//! it is, and so is a path of such contours.

use crate::dash::{contours, dash, dash_contour, Contour, Pattern, Seg, MIN_SPAN, P};
use crate::Fail;
use std::borrow::Cow;
use tiny_skia::{LineJoin, Path, PathBuilder, PathSegment, PathStroker, Stroke, Transform};

/// Where tiny-skia's drawing is still right to a small part of a pixel.
pub const FAR: f64 = 1e5;
/// From the picture to the box, in pixels.
const MARGIN: f64 = 4096.0;
/// How often a curve is halved.  f32 coordinates differ by less than 2^278
/// times each other, and a curve that is not in the box by then is a point
/// or passes through its side.
const HALVINGS: u32 = 300;

/// The map from a path's coordinates to pixels, in f64.
#[derive(Clone, Copy)]
struct Map {
    a: f64,
    b: f64,
    c: f64,
    d: f64,
    e: f64,
    f: f64,
}

impl Map {
    /// None without an inverse: SVG draws nothing then.
    fn of(t: &Transform) -> Option<Map> {
        let m = Map { a: t.sx as f64, b: t.ky as f64, c: t.kx as f64, d: t.sy as f64, e: t.tx as f64, f: t.ty as f64 };
        let det = m.det();
        (det != 0.0 && det.is_finite()).then_some(m)
    }

    fn det(&self) -> f64 {
        self.a * self.d - self.b * self.c
    }

    fn to(&self, p: P) -> P {
        P(self.a * p.0 + self.c * p.1 + self.e, self.b * p.0 + self.d * p.1 + self.f)
    }

    /// The vector that becomes (x, y) pixels.
    fn back(&self, x: f64, y: f64) -> P {
        P((self.d * x - self.c * y) / self.det(), (self.a * y - self.b * x) / self.det())
    }
}

/// The picture and its margin, in pixels.
struct Window {
    lo: P,
    hi: P,
}

type Side = (bool, f64, f64);

impl Window {
    fn of((w, h): (u32, u32), reach: P) -> Window {
        Window { lo: P(-MARGIN - reach.0, -MARGIN - reach.1), hi: P(w as f64 + MARGIN + reach.0, h as f64 + MARGIN + reach.1) }
    }

    /// The four sides: (across x or y, the side's place, which way is in).
    fn sides(&self) -> [Side; 4] {
        [(true, self.lo.0, 1.0), (true, self.hi.0, -1.0), (false, self.lo.1, 1.0), (false, self.hi.1, -1.0)]
    }

    /// The segment's pieces in order, each a line, or a curve that is all in the window.
    fn pieces(&self, s: &Seg, each: &mut impl FnMut(&Seg)) {
        let mut stack = vec![(*s, 0)];
        while let Some((s, n)) = stack.pop() {
            let ps = s.points();
            let out = self.sides().iter().any(|&side| ps.iter().all(|&p| !inside(side, p)));
            if out || n == HALVINGS {
                // (all beyond one side: there a line is as good)
                each(&Seg::Line([ps[0], ps[ps.len() - 1]]));
            } else if matches!(s, Seg::Line(_)) || ps.iter().all(|&p| self.sides().iter().all(|&side| inside(side, p))) {
                each(&s);
            } else {
                let (a, b) = s.halves();
                stack.push((b, n + 1));
                stack.push((a, n + 1));
            }
        }
    }

    /// The part of the line from a to b in the window.
    fn cut(&self, mut a: P, mut b: P) -> Option<(P, P)> {
        for s in self.sides() {
            match (inside(s, a), inside(s, b)) {
                (true, true) => {}
                (true, false) => b = crossing(s, a, b),
                (false, true) => a = crossing(s, a, b),
                (false, false) => return None,
            }
        }
        Some((a, b))
    }
}

fn inside((x, at, sign): Side, p: P) -> bool {
    ((if x { p.0 } else { p.1 }) - at) * sign >= 0.0
}

/// Where the line from a to b crosses a side, to twice f64's precision: the ends may be far away and the place near.
fn crossing((x, at, _): Side, a: P, b: P) -> P {
    let ((a0, a1), (b0, b1)) = if x { ((a.0, a.1), (b.0, b.1)) } else { ((a.1, a.0), (b.1, b.0)) };
    let along = Two::sum(at, -a0).by(Two::sum(b1, -a1)).over(Two::sum(b0, -a0)).add(Two(a1, 0.0));
    let other = along.0 + along.1;
    if x { P(at, other) } else { P(other, at) }
}

/// Whether all the path's points, a lone one's too, are within FAR of the picture.
fn near(path: &Path, m: &Map) -> bool {
    path.points().iter().all(|p| {
        let p = m.to(P(p.x as f64, p.y as f64));
        p.0.abs().max(p.1.abs()) <= FAR
    })
}

/// The path's contours of some length, in pixels.
fn in_pixels(path: &Path, m: &Map) -> Vec<(Vec<Seg>, bool)> {
    contours(path).into_iter().map(|(s, closed)| (s.iter().map(|s| s.map(&|p| m.to(p))).collect(), closed)).collect()
}

/// The path's contours, each as a path; one of no length, a dot with round caps, too.
fn split(path: &Path) -> Vec<Path> {
    let (mut out, mut pb) = (vec![], PathBuilder::new());
    for s in path.segments() {
        if let PathSegment::MoveTo(_) = s {
            out.extend(std::mem::take(&mut pb).finish());
        }
        put(&mut pb, s);
    }
    out.extend(pb.finish());
    out
}

fn put(pb: &mut PathBuilder, s: PathSegment) {
    match s {
        PathSegment::MoveTo(p) => pb.move_to(p.x, p.y),
        PathSegment::LineTo(p) => pb.line_to(p.x, p.y),
        PathSegment::QuadTo(p, q) => pb.quad_to(p.x, p.y, q.x, q.y),
        PathSegment::CubicTo(p, q, r) => pb.cubic_to(p.x, p.y, q.x, q.y, r.x, r.y),
        PathSegment::Close => pb.close(),
    }
}

/// The path with each of its points moved, a contour as it was: its curves and its close.
fn moved(path: &Path, f: impl Fn(P) -> P, pb: &mut PathBuilder) {
    let f = |p: tiny_skia::Point| {
        let q = f(P(p.x as f64, p.y as f64));
        tiny_skia::Point { x: q.0 as f32, y: q.1 as f32 }
    };
    for s in path.segments() {
        put(pb, match s {
            PathSegment::MoveTo(p) => PathSegment::MoveTo(f(p)),
            PathSegment::LineTo(p) => PathSegment::LineTo(f(p)),
            PathSegment::QuadTo(p, q) => PathSegment::QuadTo(f(p), f(q)),
            PathSegment::CubicTo(p, q, r) => PathSegment::CubicTo(f(p), f(q), f(r)),
            PathSegment::Close => PathSegment::Close,
        });
    }
}

fn emit(pb: &mut PathBuilder, segs: &[Seg], closed: bool, f: impl Fn(P) -> P) {
    let Some(first) = segs.first() else { return };
    let start = f(first.points()[0]);
    pb.move_to(start.0 as f32, start.1 as f32);
    for s in segs {
        s.map(&f).add_to(pb);
    }
    if closed {
        pb.close();
    }
}

/// What to fill for `path`, and the transform to fill it with: itself where
/// it is near, else in pixels its part around the picture; None if nothing
/// of it is there.
pub fn fill<'a>(path: &'a Path, t: &Transform, size: (u32, u32)) -> Option<(Cow<'a, Path>, Transform)> {
    let m = Map::of(t)?;
    if near(path, &m) {
        return Some((Cow::Borrowed(path), *t));
    }
    let win = Window::of(size, P(0.0, 0.0));
    let mut pb = PathBuilder::new();
    for part in split(path) {
        if near(&part, &m) {
            moved(&part, |p| m.to(p), &mut pb);
            continue;
        }
        // (the edges, each from its first point to its last; a fill closes what is open)
        let (mut edges, mut next): (Vec<Seg>, Vec<Seg>) = (vec![], vec![]);
        for s in in_pixels(&part, &m).iter().flat_map(|(segs, _)| segs) {
            win.pieces(s, &mut |s| edges.push(*s));
        }
        if let (Some(a), Some(b)) = (edges.first(), edges.last()) {
            let (a, b) = (a.points()[0], b.end());
            if a != b {
                edges.push(Seg::Line([b, a]));
            }
        }
        for side in win.sides() {
            next.clear();
            // (where the kept edges have come to, and where they began)
            let (mut at, mut start): (Option<P>, Option<P>) = (None, None);
            for s in &edges {
                let (mut a, mut b) = (s.points()[0], s.end());
                let kept = match (inside(side, a), inside(side, b)) {
                    (false, false) => continue,
                    (true, true) => *s,
                    (ina, _) => {
                        // (a line: a curve is all in the window)
                        let c = crossing(side, a, b);
                        if ina { b = c } else { a = c }
                        Seg::Line([a, b])
                    }
                };
                if let Some(p) = at.filter(|p| *p != a) {
                    next.push(Seg::Line([p, a]));
                }
                start = start.or(Some(a));
                next.push(kept);
                at = Some(kept.end());
            }
            if let (Some(p), Some(q)) = (at, start) {
                if p != q {
                    next.push(Seg::Line([p, q]));
                }
            }
            std::mem::swap(&mut edges, &mut next);
        }
        emit(&mut pb, &edges, true, |p| p);
    }
    Some((Cow::Owned(pb.finish()?), Transform::identity()))
}

/// Two numbers whose sum is a value to twice f64's precision.  A line of 2^60
/// units so has its place in the picture, and its dashes theirs.
#[derive(Clone, Copy)]
struct Two(f64, f64);

impl Two {
    fn sum(a: f64, b: f64) -> Two {
        let s = a + b;
        let v = s - a;
        Two(s, (a - (s - v)) + (b - v))
    }
    fn add(self, o: Two) -> Two {
        let s = Two::sum(self.0, o.0);
        Two::sum(s.0, s.1 + self.1 + o.1)
    }
    fn by(self, o: Two) -> Two {
        let p = self.0 * o.0;
        Two::sum(p, self.0.mul_add(o.0, -p) + self.0 * o.1 + self.1 * o.0)
    }
    fn over(self, o: Two) -> Two {
        let q = self.0 / o.0;
        let r = self.add(o.by(Two(-q, 0.0)));
        Two::sum(q, (r.0 + r.1) / o.0)
    }
    fn sqrt(self) -> Two {
        let r = self.0.sqrt();
        if r == 0.0 || !r.is_finite() {
            return Two(r, 0.0);
        }
        Two::sum(r, (r.mul_add(-r, self.0) + self.1) / (2.0 * r))
    }
    /// The remainder by m, exact but for the last sum.
    fn modulo(self, m: f64) -> f64 {
        ((self.0 % m) + (self.1 % m)).rem_euclid(m)
    }
}

/// How long the line from a to b (pixels) is on the path, by whole periods.
fn line_length(m: &Map, a: P, b: P, period: f64) -> f64 {
    let (x, y) = (Two::sum(b.0, -a.0), Two::sum(b.1, -a.1));
    let det = m.det();
    let k = |v: f64| Two(v, 0.0).over(Two(det, 0.0));
    let u = x.by(k(m.d)).add(y.by(k(-m.c)));
    let v = y.by(k(m.a)).add(x.by(k(-m.b)));
    u.by(u).add(v.by(v)).sqrt().modulo(period)
}

/// The length of a curve on the path, as the dasher measures it; a long one's to 10^-7 of its size.
fn curve_length(m: &Map, s: &Seg, tol: f64) -> f64 {
    let s = s.map(&|p| m.back(p.0, p.1));
    let ps = s.points();
    let tol = (ps.iter().map(|p| p.dist(ps[0])).fold(0.0f64, |a, b| a.max(b)) * 1e-7).max(tol);
    let (mut d, mut stack) = (0.0, vec![(0.0, 1.0)]);
    while let Some((t0, t1)) = stack.pop() {
        if t1 - t0 > MIN_SPAN && !s.flat(t0, t1, tol) {
            let tm = (t0 + t1) / 2.0;
            stack.push((tm, t1));
            stack.push((t0, tm));
        } else {
            d += s.at(t0).dist(s.at(t1));
        }
    }
    d
}

/// A curve as lines.
fn chords(s: &Seg) -> Vec<Seg> {
    let at = |i: i32| if i == 0 { s.points()[0] } else if i == 64 { s.end() } else { s.at(i as f64 / 64.0) };
    (0..64).map(|i| Seg::Line([at(i), at(i + 1)])).collect()
}

/// What to stroke for `path`, dashed if there is a pattern, and the
/// transform to stroke it with: as `fill`, in the path's own units.
pub fn stroke<'a>(path: &'a Path, s: &Stroke, dashes: Option<&Pattern>, t: &Transform, size: (u32, u32)) -> Result<Option<(Cow<'a, Path>, Transform)>, Fail> {
    let Some(m) = Map::of(t) else { return Ok(None) };
    let scale = PathStroker::compute_resolution_scale(t);
    // (tiny-skia's stroker squares a curve's coordinates in f32, and panics where that overflows)
    let huge = |v: f64| v > 1e15;
    let r = path.bounds();
    let plain = huge(s.width as f64) || [r.left(), r.right(), r.top(), r.bottom()].iter().any(|v| huge(v.abs() as f64));
    if near(path, &m) && !(plain && path.segments().any(|s| matches!(s, PathSegment::QuadTo(..) | PathSegment::CubicTo(..)))) {
        return Ok(match dashes {
            Some(d) => dash(path, d, scale)?.map(Cow::Owned),
            None => Some(Cow::Borrowed(path)),
        }
        .map(|p| (p, *t)));
    }
    let corner = if matches!(s.line_join, LineJoin::Miter | LineJoin::MiterClip) { s.miter_limit.max(1.5) } else { 1.5 };
    let reach = s.width as f64 / 2.0 * corner as f64;
    let win = Window::of(size, P(reach * m.a.hypot(m.c), reach * m.b.hypot(m.d)));
    // The new path's origin: the path's own, unless the picture is so far from it that f32 loses parts of a pixel.
    let middle = P(size.0 as f64 / 2.0, size.1 as f64 / 2.0);
    let at = m.back(middle.0 - m.e, middle.1 - m.f);
    let shift = at.0.abs().max(at.1.abs()) * scale as f64 > FAR;
    let origin = if shift { middle } else { P(m.e, m.f) };
    let place = |p: P| m.back(p.0 - origin.0, p.1 - origin.1);
    let t = Transform { tx: origin.0 as f32, ty: origin.1 as f32, ..*t };

    let mut pb = PathBuilder::new();
    let tol = 0.5 / (scale as f64).max(f64::MIN_POSITIVE);
    for part in split(path) {
        if near(&part, &m) && !plain {
            // (as it is, or as it is but for the origin)
            let own = |p: P| if shift { place(m.to(p)) } else { p };
            match dashes {
                Some(d) => {
                    if let Some(p) = dash(&part, d, scale)? {
                        moved(&p, own, &mut pb);
                    }
                }
                None => moved(&part, own, &mut pb),
            }
            continue;
        }
        for (segs, closed) in in_pixels(&part, &m) {
            // the pieces of the line in the window, and how far along it each starts
            let period = dashes.map_or(1.0, Pattern::period);
            let mut found: Vec<(Vec<Seg>, f64)> = vec![];
            let Some(start) = segs.first().map(|s| s.points()[0]) else { continue };
            let (mut along, mut open, mut whole) = (0.0, false, true);
            for s in &segs {
                win.pieces(s, &mut |s| {
                    let (a, b) = (s.points()[0], s.end());
                    let kept = match s {
                        Seg::Line(_) => win.cut(a, b).map(|(p, q)| Seg::Line([p, q])),
                        s => Some(*s),
                    };
                    if let Some(k) = kept {
                        let p = k.points()[0];
                        if !open || p != a {
                            whole = whole && p == a && found.is_empty();
                            let from = if dashes.is_some() { along + line_length(&m, a, p, period) } else { 0.0 };
                            found.push((vec![], from));
                        }
                        if let Some(last) = found.last_mut() {
                            if plain && !matches!(k, Seg::Line(_)) {
                                last.0.extend(chords(&k));
                            } else {
                                last.0.push(k);
                            }
                        }
                        open = k.end() == b;
                    } else {
                        open = false;
                    }
                    whole = whole && open;
                    if dashes.is_some() {
                        let long = if let Seg::Line(_) = s { line_length(&m, a, b, period) } else { curve_length(&m, s, tol) };
                        along = (along + long) % period;
                    }
                });
            }
            if let Some(d) = dashes {
                // (a dash over a closed contour's start is two, which meet there)
                for (segs, from) in &found {
                    let segs = segs.iter().map(|s| s.map(&place)).collect();
                    if let Some(d) = d.later(*from) {
                        dash_contour(&Contour::measure(segs, false, tol), &d, 0.0, &mut pb)?;
                    }
                }
                continue;
            }
            if closed && open && !whole && found.len() > 1 && found[0].0[0].points()[0] == start {
                // (the contour's start is in the picture: a corner, not two ends)
                let (first, _) = found.swap_remove(0);
                // the last piece is where the first was, unless there were only two
                found[0].0.extend(first);
            }
            for (segs, _) in &found {
                // (the line back to a closed contour's start is its close)
                let back = closed && whole && matches!(segs.last(), Some(Seg::Line(_)));
                emit(&mut pb, &segs[..segs.len() - back as usize], closed && whole, place);
            }
        }
    }
    Ok(pb.finish().map(|p| (Cow::Owned(p), t)))
}

#[cfg(test)]
mod tests {
    use crate::svg::render;

    /// The picture of an SVG's body, 100 x 100, as the alpha of each pixel.
    fn alphas(body: &str) -> Vec<u8> {
        let svg = format!(r#"<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">{body}</svg>"#);
        render(&svg, 1.0, None, None).ok().unwrap().0.pixels().iter().map(|p| p.alpha()).collect()
    }
    fn same(far: &str, near: &str, by: u8) {
        let (a, b) = (alphas(far), alphas(near));
        assert!(b.iter().any(|&v| v > 0), "{near}");
        let worst = a.iter().zip(&b).map(|(x, y)| x.abs_diff(*y)).max().unwrap();
        assert!(worst <= by, "{worst} in {far}");
    }

    #[test]
    fn a_shape_of_any_size_is_drawn_as_its_part_in_the_picture() {
        for e in 2..=18 {
            let b = 3.0 * 10f64.powi(e);
            let far = |s: &str| s.replace('B', &b.to_string()).replace("2W", &(2.0 * b).to_string());
            for (shape, part) in [
                // fills: a triangle's two sides, a rect, a diagonal, a ring with a hole by either rule, a cubic
                ("M50 50LB 50L50 BZ", "M50 50L200 50L200 200L50 200Z"),
                ("M-B -BLB BL-B BZ", "M-200 -200L200 200L-200 200Z"),
                ("M-B -BLB -BLB BL-B BZM20 20L20 80L80 80L80 20Z", "M-9 -9H109V109H-9ZM20 20V80H80V20Z"),
                ("M-B 50C-B 50 B 50 B 50L0 BZ", "M-200 50H200V200H-200Z"),
            ] {
                for rule in ["evenodd", "nonzero"] {
                    let path = |d: &str| format!(r#"<path fill-rule="{rule}" d="{d}"/>"#);
                    same(&path(&far(shape)), &path(part), 1);
                    let clip = |d: &str| format!(r#"<clipPath id="a"><path clip-rule="{rule}" d="{d}"/></clipPath><rect width="100" height="100" clip-path="url(#a)"/>"#);
                    same(&clip(&far(shape)), &clip(part), 1);
                }
            }
            same(&far(r#"<rect x="-B" y="50" width="2W" height="B"/>"#), r#"<rect y="50" width="100" height="50"/>"#, 0);
            for (line, part) in [
                // strokes: a line, a diagonal, a corner in the picture, a closed shape with its start there
                ("M-B 50LB 50", "M-200 50H300"),
                ("M-B -BLB B", "M-200 -200L300 300"),
                ("M50 BL50 50LB 50", "M50 300V50H300"),
                ("M50 50LB 50LB BL50 BZ", "M50 300V50H300"),
                ("M20 20H40V40H20ZM-B 70HB", "M20 20H40V40H20ZM-200 70H300"),
            ] {
                for how in ["", r#"stroke-linejoin="round" stroke-linecap="square""#] {
                    let path = |d: &str| format!(r#"<path fill="none" stroke="black" stroke-width="7" {how} d="{d}"/>"#);
                    same(&path(&far(line)), &path(part), 1);
                }
            }
        }
    }

    #[test]
    fn a_dash_pattern_keeps_its_place_on_a_far_line() {
        let line = |d: &str, offset: f64| format!(r#"<path fill="none" stroke="black" stroke-width="5" stroke-dasharray="7 4" stroke-dashoffset="{offset}" d="{d}"/>"#);
        // (10^6 - 200 is 9 more than a whole number of periods of 11; so is 10^9 - 200)
        for b in [1_000_000i64, 1_000_000_000] {
            same(&line(&format!("M-{b} 50H{b}"), 0.0), &line("M-200 50H300", ((b - 200) % 11) as f64), 1);
        }
        assert!(alphas(&line("M-1e15 50H1e15", 0.0)).iter().any(|&a| a > 0));
    }

    #[test]
    fn a_wide_stroke_a_circle_and_a_turned_shape() {
        // a line 2 * 10^b wide ends at y = 50, and a circle of that radius is a half plane there
        for b in ["1e6", "1e7"] {
            let y: f64 = 50.0 + b.parse::<f64>().unwrap();
            same(&format!(r#"<path stroke="black" stroke-width="{}" d="M-9 {y}H109"/>"#, 2.0 * (y - 50.0)), r#"<rect y="50" width="100" height="50"/>"#, 1);
            same(&format!(r#"<circle cx="50" cy="{y}" r="{b}"/>"#), r#"<rect y="50" width="100" height="50"/>"#, 3);
        }
        for (far, near) in [("1e12", "300"), ("1e17", "300")] {
            let turned = |b: &str| format!(r#"<g transform="translate(50 50) rotate(30) scale(2 0.5)"><path stroke="black" stroke-width="3" d="M0 0L{b} 0L{b} {b}L0 {b}Z"/></g>"#);
            same(&turned(far), &turned(near), 16); // (one pixel, at the corner the near one starts from)
        }
        // nothing of it is in the picture; and a transform with no inverse draws nothing
        assert!(alphas(r#"<path stroke="black" d="M1e12 0L2e12 0L2e12 1e12Z"/>"#).iter().all(|&a| a == 0));
        for d in ["M-1e12 0L2e12 0L2e12 1e12Z", "M-9 0L90 0L90 90Z"] {
            assert!(alphas(&format!(r#"<path stroke="black" transform="scale(0 1)" d="{d}"/>"#)).iter().all(|&a| a == 0));
        }
    }

    #[test]
    fn a_wide_mark_over_letters() {
        for d in ["M-1 0L1e12 0L0 -1e12Z", "M-1e12 0L1e12 0L1e12 -1L-1e12 -1Z"] {
            alphas(&format!(r#"<text x="10" y="80" font-size="40"><tspan data-over="{d}" data-wide="1">x</tspan></text>"#));
        }
    }

    fn opaque(body: &str) -> usize {
        alphas(body).iter().filter(|&&a| a == 255).count()
    }

    #[test]
    fn a_transform_that_shears_moves_or_squeezes_a_far_shape() {
        assert_eq!(opaque(r#"<path d="M-1e12 -1e12H1e12V1e12H-1e12Z" transform="matrix(1 1 1 1.0000001 0 0)"/>"#), 10_000);
        assert_eq!(opaque(r#"<rect width="8589934592" height="100" transform="translate(-4294967296)"/>"#), 10_000);
        let clip = r#"<clipPath id="a"><rect width="8589934592" height="100" transform="translate(-4294967296)"/></clipPath><rect width="100" height="100" clip-path="url(#a)"/>"#;
        assert_eq!(opaque(clip), 10_000);
        same(r#"<path d="M0 0Q100 0 100 1e20H0Z" transform="scale(1 1e-14)"/>"#, r#"<path d="M0 0Q100 0 100 1e6H0Z"/>"#, 2);
        same(r#"<path d="M0 0Q50 16777216 100 0ZM200000 0h10v10Z" transform="scale(1 0.000003814697265625)"/>"#, r#"<path d="M0 0Q50 64 100 0Z"/>"#, 1);
        same(
            r#"<path stroke="black" stroke-width="10" d="M0 50H8589934592" transform="translate(-4294967296 0)"/>"#,
            r#"<rect y="45" width="100" height="10"/>"#,
            0,
        );
    }

    #[test]
    fn a_near_contour_is_drawn_as_it_is_beside_a_far_one() {
        let path = |how: &str, d: &str| format!(r#"<path fill="none" stroke="black" {how} d="{d}"/>"#);
        for (how, d) in [
            (r#"stroke-width="20" stroke-linecap="round""#, "M50 50h0"),
            (r#"stroke-width="12" stroke-dasharray="200 10""#, "M20 20H60V60H20Z"),
            (r#"stroke-width="10" stroke-dasharray="300 50""#, "M30 30H80V80H30Z"),
            (r#"stroke-width="50" stroke-linecap="square""#, "M50 50Q50 55 99 55"),
        ] {
            same(&path(how, &format!("{d}M200000 0h10")), &path(how, d), 0);
        }
        // the start of a curve that goes far keeps its direction, and so its cap
        let how = r#"stroke-width="50" stroke-linecap="square""#;
        let a = alphas(&path(how, "M50 50Q50 90 2e6 90"));
        assert!((26..50).all(|y| (26..74).all(|x| a[y * 100 + x] == 255)));
    }

    #[test]
    fn a_curve_from_very_far_ends_where_it_ends() {
        let b = 1u64 << 60;
        for d in [format!("M{b} 50Q{b} 50 50 50"), format!("M{b} 50C{b} 50 {b} 50 50 50")] {
            same(&format!(r#"<path fill="none" stroke="black" stroke-width="10" d="{d}"/>"#), r#"<rect x="50" y="45" width="50" height="10"/>"#, 0);
        }
    }

    #[test]
    fn a_dash_pattern_is_in_place_on_the_longest_lines() {
        let b = 1u64 << 60;
        let line = |dash: &str, d: &str| format!(r#"<path fill="none" stroke="black" stroke-width="6" stroke-dasharray="{dash}" d="{d}"/>"#);
        // (2^60 is a whole number of periods of 16, and one more than one of 11)
        same(&line("8 8", &format!("M-{b} 50H{b}")), &line("8 8", "M0 50H300"), 0);
        same(&line("7 4", &format!("M-{b} 50H{b}")), &line("7 4", "M-1 50H300"), 0);
        // a diagonal of sides 3 and 4: the reference starts 50 before the origin
        let c = 1u64 << 57;
        let offset = (5 * c as u128 - 50) % 11;
        let near = format!(r#"<path fill="none" stroke="black" stroke-width="6" stroke-dasharray="7 4" stroke-dashoffset="{offset}" d="M-30 -40L300 400"/>"#);
        same(&line("7 4", &format!("M-{} -{}L{} {}", 3 * c, 4 * c, 3 * c, 4 * c)), &near, 1);
    }

    #[test]
    fn a_far_dot_and_a_curve_past_f32s_squares_do_not_panic() {
        same("<path d=\"M-7e28 -5e27ZM5e26 -1e35L0 0L-1.4e-9 3e18L6e13 0\"/>", "<path d=\"M0 -9V109H109V-9Z\"/>", 0);
        for d in ["M0 -7e11Q-1e35 0 3e26 1e26", "M0 -7e11C0 -1e35 3e26 0 -1e26 9"] {
            alphas(&format!(r#"<path fill="none" stroke="black" stroke-width="7e32" d="{d}"/>"#));
        }
    }
}
