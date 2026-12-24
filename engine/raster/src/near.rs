//! A path that reaches far outside the picture, cut to the picture's
//! neighbourhood before tiny-skia draws it.
//!
//! tiny-skia clips an edge in f32.  An edge that ends 10^7 pixels away is
//! then a pixel off inside the picture, a shape 10^9 pixels wide is not
//! drawn, and an edge 10^10 pixels long can leave the picture's rows and
//! panic.  So such a path (a long line or a polygon in a plot of a small
//! part of it) is cut in f64, to the picture and a margin:
//! - a filled one as polygons, with Sutherland and Hodgman's method.  What
//!   it adds runs along the cut, outside the picture, so the winding number
//!   of each point of the picture stays;
//! - a stroked one as the pieces of its line, cut so far outside that no
//!   cap or join there is seen.
//!
//! A path within FAR pixels is left as it is.

use crate::dash::{contours, dash_contour, Contour, Pattern, Seg, MIN_SPAN, P};
use crate::Fail;
use std::borrow::Cow;
use tiny_skia::{LineJoin, Path, PathBuilder, PathStroker, Stroke, Transform};

/// Where tiny-skia's drawing is still right to a small part of a pixel.
pub const FAR: f64 = 1e5;
/// The margin around the picture, in pixels.
const MARGIN: f64 = 16.0;
/// How far a line may be from the curve it stands for, in pixels.
const TOLERANCE: f64 = 0.02;

/// The picture and its margin in a path's own coordinates: x from lo.0 to
/// hi.0 and y from lo.1 to hi.1.
struct Window {
    lo: P,
    hi: P,
    tol: f64,
}

impl Window {
    /// None where the path is within FAR of the picture.  reach: how far a stroke goes from its line.
    fn of(path: &Path, t: &Transform, (w, h): (u32, u32), reach: f64) -> Option<Window> {
        let (a, b, c, d) = (t.sx as f64, t.ky as f64, t.kx as f64, t.sy as f64);
        let (e, f) = (t.tx as f64, t.ty as f64);
        let r = path.bounds();
        let corners = |l: f64, t: f64, r: f64, b: f64| [P(l, t), P(r, t), P(r, b), P(l, b)];
        let det = a * d - b * c;
        let near = corners(r.left() as f64, r.top() as f64, r.right() as f64, r.bottom() as f64)
            .iter()
            .all(|p| (a * p.0 + c * p.1 + e).abs().max((b * p.0 + d * p.1 + f).abs()) <= FAR);
        if near {
            return None;
        }
        let (mut lo, mut hi) = (P(f64::INFINITY, f64::INFINITY), P(f64::NEG_INFINITY, f64::NEG_INFINITY));
        for p in corners(-MARGIN, -MARGIN, w as f64 + MARGIN, h as f64 + MARGIN) {
            let (x, y) = (p.0 - e, p.1 - f);
            let q = P((d * x - c * y) / det, (a * y - b * x) / det);
            lo = P(lo.0.min(q.0), lo.1.min(q.1));
            hi = P(hi.0.max(q.0), hi.1.max(q.1));
        }
        let scale = (PathStroker::compute_resolution_scale(t) as f64).max(f64::MIN_POSITIVE);
        Some(Window { lo: P(lo.0 - reach, lo.1 - reach), hi: P(hi.0 + reach, hi.1 + reach), tol: TOLERANCE / scale })
    }

    /// The four sides: (across x or y, the side's place, which way is in).
    fn sides(&self) -> [(bool, f64, f64); 4] {
        [(true, self.lo.0, 1.0), (true, self.hi.0, -1.0), (false, self.lo.1, 1.0), (false, self.hi.1, -1.0)]
    }

    /// Whether the points are all outside one side, and so all between them.
    fn outside(&self, ps: &[P]) -> bool {
        self.sides().iter().any(|&s| ps.iter().all(|&p| !inside(s, p)))
    }

    /// The segment's points from its second on, to `each`, with the length up
    /// to each if `long`.  A piece outside one side is one line there.
    fn flatten(&self, s: &Seg, long: bool, each: &mut impl FnMut(P, f64)) {
        let mut stack = vec![(0.0f64, 1.0f64)];
        while let Some((t0, t1)) = stack.pop() {
            let (a, b) = (s.at(t0), s.at(t1));
            let (hull, n) = s.hull(t0, t1);
            let out = self.outside(&hull[..n]);
            // (in f64 a t has 52 bits)
            if out || s.flat(t0, t1, self.tol) || t1 - t0 <= 1e-15 {
                let len = if !long { 0.0 } else if out { length(s, t0, t1, self.tol) } else { a.dist(b) };
                each(b, len);
                continue;
            }
            let tm = (t0 + t1) / 2.0;
            stack.push((tm, t1));
            stack.push((t0, tm));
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

fn inside((x, at, sign): (bool, f64, f64), p: P) -> bool {
    ((if x { p.0 } else { p.1 }) - at) * sign >= 0.0
}

/// Where the line from a to b crosses a side.  (The products of two of the path's f32 coordinates are exact in f64, so
/// this is right however far a and b are, where a + (b - a) * u would lose what they have in common.)
fn crossing((x, at, _): (bool, f64, f64), a: P, b: P) -> P {
    let ((a0, a1), (b0, b1)) = if x { ((a.0, a.1), (b.0, b.1)) } else { ((a.1, a.0), (b.1, b.0)) };
    let other = (a1 * b0 - b1 * a0 + at * (b1 - a1)) / (b0 - a0);
    if x { P(at, other) } else { P(other, at) }
}

/// Whether `t` has an inverse: without one SVG draws nothing.
fn invertible(t: &Transform) -> bool {
    let det = t.sx as f64 * t.sy as f64 - t.kx as f64 * t.ky as f64;
    det != 0.0 && det.is_finite()
}

/// The length of a curve's piece, as the dasher measures it.
fn length(s: &Seg, t0: f64, t1: f64, tol: f64) -> f64 {
    let (mut d, mut stack) = (0.0, vec![(t0, t1)]);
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

fn polyline(pb: &mut PathBuilder, ps: &[P], closed: bool) {
    pb.move_to(ps[0].0 as f32, ps[0].1 as f32);
    for p in &ps[1..] {
        pb.line_to(p.0 as f32, p.1 as f32);
    }
    if closed {
        pb.close();
    }
}

/// What to fill for `path`: itself where it is near, else its part around the
/// picture; None if nothing of it is there.
pub fn fill<'a>(path: &'a Path, t: &Transform, size: (u32, u32)) -> Option<Cow<'a, Path>> {
    if !invertible(t) {
        return None;
    }
    let Some(win) = Window::of(path, t, size, 0.0) else { return Some(Cow::Borrowed(path)) };
    let mut pb = PathBuilder::new();
    let (mut ps, mut next): (Vec<P>, Vec<P>) = (vec![], vec![]);
    for (segs, _) in contours(path) {
        ps.clear();
        ps.extend(segs.first().map(|s| s.at(0.0)));
        for s in &segs {
            win.flatten(s, false, &mut |p, _| ps.push(p));
        }
        for side in win.sides() {
            next.clear();
            for (i, &b) in ps.iter().enumerate() {
                let a = ps[if i == 0 { ps.len() - 1 } else { i - 1 }];
                if inside(side, a) != inside(side, b) {
                    next.push(crossing(side, a, b));
                }
                if inside(side, b) {
                    next.push(b);
                }
            }
            std::mem::swap(&mut ps, &mut next);
        }
        if ps.len() > 2 {
            polyline(&mut pb, &ps, true);
        }
    }
    pb.finish().map(Cow::Owned)
}

/// What to stroke for `path`, dashed if there is a pattern: as `fill`.
pub fn stroke<'a>(path: &'a Path, s: &Stroke, dashes: Option<&Pattern>, t: &Transform, size: (u32, u32)) -> Result<Option<Cow<'a, Path>>, Fail> {
    if !invertible(t) {
        return Ok(None);
    }
    let corner = if matches!(s.line_join, LineJoin::Miter | LineJoin::MiterClip) { s.miter_limit.max(1.5) } else { 1.5 };
    let Some(win) = Window::of(path, t, size, s.width as f64 / 2.0 * corner as f64) else {
        return Ok(match dashes {
            Some(d) => crate::dash::dash(path, d, PathStroker::compute_resolution_scale(t))?.map(Cow::Owned),
            None => Some(Cow::Borrowed(path)),
        });
    };
    let mut pb = PathBuilder::new();
    for (segs, closed) in contours(path) {
        // the pieces of the line in the window, and how far along it each starts
        let mut pieces: Vec<(Vec<P>, f64)> = vec![];
        let (Some(start), mut whole) = (segs.first().map(|s| s.at(0.0)), true) else { continue };
        let (mut a, mut along, mut open) = (start, 0.0, false);
        for s in &segs {
            win.flatten(s, dashes.is_some(), &mut |b, len| {
                match win.cut(a, b) {
                    Some((p, q)) => {
                        if !open || p != a {
                            pieces.push((vec![p], along + a.dist(p)));
                            whole = whole && p == a && pieces.len() == 1;
                        }
                        pieces.last_mut().unwrap().0.push(q);
                        open = q == b;
                        whole = whole && open;
                    }
                    None => (open, whole) = (false, false),
                }
                along += len;
                a = b;
            });
        }
        if let Some(d) = dashes {
            // (a dash over a closed contour's start is two, which meet there)
            for (ps, from) in &pieces {
                let lines = ps.windows(2).map(|w| Seg::Line([w[0], w[1]])).collect();
                if let Some(d) = d.later(*from) {
                    dash_contour(&Contour::measure(lines, false, win.tol), &d, 0.0, &mut pb)?;
                }
            }
            continue;
        }
        if closed && whole {
            // (its last point is its first, which the close goes back to)
            let ps = &pieces[0].0;
            polyline(&mut pb, &ps[..ps.len() - 1], true);
            continue;
        }
        if closed && open && pieces.len() > 1 && pieces[0].0[0] == start {
            // (the contour's start is in the picture: a corner, not two ends)
            let (first, _) = pieces.swap_remove(0);
            // the last piece is where the first was, unless there were only two
            pieces[0].0.extend_from_slice(&first[1..]);
        }
        for (ps, _) in &pieces {
            polyline(&mut pb, ps, false);
        }
    }
    Ok(pb.finish().map(Cow::Owned))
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
}
