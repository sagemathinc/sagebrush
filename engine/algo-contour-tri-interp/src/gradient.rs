//! Gradients at the vertices: the minimiser of the sum over all edges of the
//! integral of the squared second derivative of the cubic Hermite
//! interpolant.  System, scaling and proof of the bound: SPEC.md, section 5.

use crate::exact::{area_rel, exponent, ldexp, pow2, split_exponent, times, two_prod, two_sum, U};
use crate::tri::{Triangulation, NONE};
use crate::{filled, table_len, tick, Cancel, Error};

/// Default relative residual.
pub const DEFAULT_TOL: f64 = 1e-14;
const MAX_STEPS: usize = 800;
/// From here on the iteration is changed if the residual does not fall:
/// 2 (2 - sqrt 3)^30 < U / 4.
const FAST_STEPS: usize = 30;
/// Then a vertex is left alone if its residual is at most this times U |y|
/// (SPEC.md, Proposition 8).
const SETTLED: f64 = 16.0;
/// Largest `cancellation` that is accepted.
const MAX_LOST: f64 = 1.0 / (1u64 << 20) as f64;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GradientReport {
    /// Steps of the Chebyshev iteration.
    pub steps: usize,
    /// The largest residual at a vertex relative to the terms at that vertex
    /// (SPEC.md, section 5), computed from the result.
    pub residual: f64,
}

type V = [f64; 2];

/// One edge: ends, its two scaled rows, and 3 / (sqrt 2 L^1.5).
#[derive(Clone, Copy)]
struct Edge {
    i: u32,
    j: u32,
    qi: V,
    qj: V,
    c: f64,
}

/// At each vertex: the unit vector u along its shortest edge and
/// R = [r11 r12; 0 r22]; r12 and r22 are kept multiplied by 2^-across, so
/// that they do not underflow in thin triangles.
#[derive(Clone, Copy)]
struct Frame {
    near: u32,
    len: f64,
    /// The shortest edge, not scaled.
    v: V,
    u: V,
    r: [f64; 3],
    across: i32,
    /// Allowance for rounding in the sum over the edges, (number + 8) u.
    rounding: f64,
    /// A change of y below value * x changes g.e by less than x on every edge.
    value: f64,
}

impl Frame {
    /// The gradient times 2^e that belongs to y.
    fn gradient(&self, y: V, shift: i32, e: i32) -> V {
        let g2 = y[1] / self.r[2];
        let g1 = (y[0] - self.r[1] * g2) / self.r[0];
        // dividing by the length itself could overflow: it may be 2^-600
        let (l, el) = split_exponent(self.len);
        let (a, b) = (g1 / l, g2 / l);
        let (ea, eb) = (e + shift - el, e + shift - el - self.across);
        let [x, y] = self.v;
        let at = |k: i32| [times(a, x, ea + k) - times(b, y, eb + k), times(a, y, ea + k) + times(b, x, eb + k)];
        let g = at(0);
        if g[0].is_finite() && g[1].is_finite() {
            return g;
        }
        // one product may be beyond the range although the difference is not
        at(-2).map(|x| x * 4.0)
    }
}

/// Points are numbered anew, breadth first over the triangles, so that the
/// loops run through memory in order.
struct System {
    /// New number of each point, or `NONE`.
    new: Vec<u32>,
    /// The points in the new order, not scaled.
    pts: Vec<V>,
    edges: Vec<Edge>,
    frames: Vec<Frame>,
    /// The connected piece of each vertex, named by one of its vertices.
    piece: Vec<u32>,
    /// Coordinates are multiplied by 2^shift.
    shift: i32,
}

/// The triangles, each component breadth first from its least triangle.
fn breadth_first(t: &Triangulation, cancel: Cancel) -> Result<Vec<u32>, Error> {
    let mut seen = filled(t.tri.len(), false)?;
    let mut order: Vec<u32> = Vec::new();
    order.try_reserve_exact(t.tri.len()).map_err(|_| Error::Memory)?;
    let mut done = 0;
    for start in 0..t.tri.len() {
        tick(start, cancel)?;
        if seen[start] {
            continue;
        }
        seen[start] = true;
        order.push(start as u32);
        while let Some(&c) = order.get(done) {
            done += 1;
            tick(done, cancel)?;
            for x in t.nbr[c as usize] {
                if x != NONE && !seen[x as usize] {
                    seen[x as usize] = true;
                    order.push(x);
                }
            }
        }
    }
    Ok(order)
}

fn dot(a: V, b: V) -> f64 {
    a[0] * b[0] + a[1] * b[1]
}

fn abs1(a: V) -> f64 {
    a[0].abs() + a[1].abs()
}

fn sizes(a: V, b: V) -> f64 {
    (a[0] * b[0]).abs() + (a[1] * b[1]).abs()
}

/// The name of the piece of v; shortens the way to it.
fn root(piece: &mut [u32], mut v: u32) -> u32 {
    while piece[v as usize] != v {
        let up = piece[piece[v as usize] as usize];
        piece[v as usize] = up;
        v = up;
    }
    v
}

impl System {
    /// The edges of all triangles, or only of those with `good`.  All point
    /// numbers inside are the new ones.
    fn new(t: &Triangulation, good: Option<&[bool]>, cancel: Cancel) -> Result<System, Error> {
        let extent = (t.hi[0] - t.lo[0]).max(t.hi[1] - t.lo[1]);
        let shift = (-exponent(extent)).clamp(-1022, 1023);
        let s = pow2(shift);
        let shortest = pow2(-600) * (extent * s);
        let ok = |c: usize| good.is_none_or(|g| g[c]);
        let order = breadth_first(t, cancel)?;
        let mut new = filled(t.pts.len(), NONE)?;
        let mut pts: Vec<V> = Vec::new();
        pts.try_reserve_exact(t.pts.len()).map_err(|_| Error::Memory)?;
        for (n, &c) in order.iter().enumerate() {
            tick(n, cancel)?;
            for v in t.tri[c as usize] {
                if new[v as usize] == NONE {
                    new[v as usize] = pts.len() as u32;
                    pts.push(t.pts[v as usize]);
                }
            }
        }
        let vec = |a: u32, b: u32| {
            let (p, q) = (pts[a as usize], pts[b as usize]);
            [(q[0] - p[0]) * s, (q[1] - p[1]) * s]
        };
        let mut edges: Vec<Edge> = Vec::new();
        let mut frames = filled(pts.len(), Frame {
            near: NONE,
            len: f64::INFINITY,
            v: [0.0; 2],
            u: [1.0, 0.0],
            r: [0.0; 3],
            across: i32::MIN / 4,
            rounding: 8.0 * U,
            value: f64::INFINITY,
        })?;
        let mut piece = filled(pts.len(), 0u32)?;
        for (v, x) in piece.iter_mut().enumerate() {
            tick(v, cancel)?;
            *x = v as u32;
        }
        let wanted = |c: usize, other: u32| if other == NONE { ok(c) } else { (c as u32) < other && (ok(c) || ok(other as usize)) };
        // (counted first: a table that grows takes up to three times its size)
        let mut count = 0;
        for (c, nb) in t.nbr.iter().enumerate() {
            tick(c, cancel)?;
            count += nb.iter().filter(|&&other| wanted(c, other)).count();
        }
        edges.try_reserve_exact(count).map_err(|_| Error::Memory)?;
        for (n, &c) in order.iter().enumerate() {
            tick(n, cancel)?;
            let c = c as usize;
            for k in 0..3 {
                if !wanted(c, t.nbr[c][k]) {
                    continue;
                }
                let old = t.tri[c][(k + 1) % 3];
                let (i, j) = (new[old as usize], new[t.tri[c][(k + 2) % 3] as usize]);
                let e = vec(i, j);
                let len = e[0].hypot(e[1]);
                if len < shortest {
                    return Err(Error::EdgeTooShort { point: old as usize });
                }
                for (a, b) in [(i, j), (j, i)] {
                    let f = &mut frames[a as usize];
                    if (len, b) < (f.len, f.near) {
                        f.len = len;
                        f.near = b;
                        let (v, p, q) = (vec(a, b), pts[a as usize], pts[b as usize]);
                        f.u = [v[0] / len, v[1] / len];
                        f.v = [q[0] - p[0], q[1] - p[1]];
                    }
                }
                let (a, b) = (root(&mut piece, i), root(&mut piece, j));
                piece[a.max(b) as usize] = a.min(b);
                edges.push(Edge { i, j, qi: [0.0; 2], qj: [0.0; 2], c: len });
            }
        }
        for v in 0..piece.len() {
            tick(v, cancel)?;
            piece[v] = root(&mut piece, v as u32);
        }
        // w = sqrt 2 L^-1.5; w * (component along u), and the component across u
        // as a number and an exponent
        let row = |f: &Frame, a: u32, b: u32, len: f64| {
            let w = std::f64::consts::SQRT_2 / (len * len.sqrt());
            let x = area_rel(pts[f.near as usize], pts[b as usize], pts[a as usize]);
            let ((m, em), (l, el)) = (split_exponent(x.m), split_exponent(f.len));
            (w, w * dot(f.u, vec(a, b)), m / l, em + x.e + 2 * shift - el)
        };
        for (n, e) in edges.iter().enumerate() {
            tick(n, cancel)?;
            for (a, b) in [(e.i, e.j), (e.j, e.i)] {
                let f = &mut frames[a as usize];
                let (w, x, m, em) = row(f, a, b, e.c);
                if m != 0.0 && em > f.across {
                    let down = pow2(f.across - em);
                    f.r[1] *= down;
                    f.r[2] *= down;
                    f.across = em;
                }
                let y = w * ldexp(m, em - f.across);
                let h = f.r[0].hypot(x);
                // an edge across the frame may come first, when the column is still 0
                let (cs, sn) = if h > 0.0 { (f.r[0] / h, x / h) } else { (1.0, 0.0) };
                let rest = cs * y - sn * f.r[1];
                f.r = [h, cs * f.r[1] + sn * y, f.r[2].hypot(rest)];
                f.rounding += U;
            }
        }
        for (n, e) in edges.iter_mut().enumerate() {
            tick(n, cancel)?;
            let q = |a: u32, b: u32| {
                let f = &frames[a as usize];
                let (w, x, m, em) = row(f, a, b, e.c);
                let q0 = x / f.r[0];
                [q0, (w * ldexp(m, em - f.across) - q0 * f.r[1]) / f.r[2]]
            };
            (e.qi, e.qj) = (q(e.i, e.j), q(e.j, e.i));
            e.c = 3.0 / (std::f64::consts::SQRT_2 * e.c * e.c.sqrt());
            for (v, q) in [(e.i, e.qi), (e.j, e.qj)] {
                let x = &mut frames[v as usize].value;
                *x = x.min(e.c / (1.5 * abs1(q)));
            }
        }
        Ok(System { new, pts, edges, frames, piece, shift })
    }

    /// r = b - M y.  With `size`, also the sum of the sizes of the terms at each
    /// vertex, those of b being in `own`.  The two rows of an edge belong to
    /// opposite directions.
    fn residual(&self, b: &[V], own: &[f64], y: &[V], r: &mut [V], mut size: Option<&mut [f64]>, cancel: Cancel) -> Result<(), Error> {
        for (n, ((r, b), y)) in r.iter_mut().zip(b).zip(y).enumerate() {
            tick(n, cancel)?;
            *r = [b[0] - y[0], b[1] - y[1]];
        }
        if let Some(s) = size.as_deref_mut() {
            for (n, ((s, own), y)) in s.iter_mut().zip(own).zip(y).enumerate() {
                tick(n, cancel)?;
                *s = own + abs1(*y);
            }
        }
        for (n, e) in self.edges.iter().enumerate() {
            tick(n, cancel)?;
            let (i, j) = (e.i as usize, e.j as usize);
            let (a, b) = (0.5 * dot(e.qi, y[i]), 0.5 * dot(e.qj, y[j]));
            r[i][0] += e.qi[0] * b;
            r[i][1] += e.qi[1] * b;
            r[j][0] += e.qj[0] * a;
            r[j][1] += e.qj[1] * a;
            if let Some(s) = size.as_deref_mut() {
                s[i] += abs1(e.qi) * 0.5 * sizes(e.qj, y[j]);
                s[j] += abs1(e.qj) * 0.5 * sizes(e.qi, y[i]);
            }
        }
        Ok(())
    }

    /// y determines the slope g.e on an edge as a sum of two products.  If they
    /// cancel, digits are lost: the largest rounding error of a slope, relative
    /// to that slope and the range of the values.
    fn cancellation(&self, y: &[V], range: &[f64], cancel: Cancel) -> Result<f64, Error> {
        let mut lost = 0.0f64;
        for (n, e) in self.edges.iter().enumerate() {
            tick(n, cancel)?;
            for (v, q) in [(e.i as usize, e.qi), (e.j as usize, e.qj)] {
                let whole = dot(q, y[v]).abs() + range[self.piece[v] as usize] * (e.c / 1.5);
                let error = U * sizes(q, y[v]);
                if error > 0.0 {
                    lost = lost.max(error / whole);
                }
            }
        }
        Ok(lost)
    }

    /// The same for the slopes that the surface takes from the finished
    /// gradients: g.e is there a sum of two products in x and y, not in the
    /// frame, and these can cancel when those in the frame do not.  The
    /// values and `range` of each piece are multiplied by 2^down(vertex).
    fn cancellation_xy(&self, g: &[V], range: &[f64], down: &dyn Fn(u32) -> i32, cancel: Cancel) -> Result<f64, Error> {
        let mut lost = 0.0f64;
        for (n, e) in self.edges.iter().enumerate() {
            tick(n, cancel)?;
            let (p, q) = (self.pts[e.i as usize], self.pts[e.j as usize]);
            let d = [q[0] - p[0], q[1] - p[1]];
            for v in [e.i, e.j] {
                let g = g[v as usize];
                let loss = |shift: i32| {
                    let [a, b] = [0, 1].map(|k| times(g[k], d[k], down(v) + shift));
                    (a.abs() + b.abs(), (a + b).abs() + range[self.piece[v as usize] as usize] * pow2(shift))
                };
                let (mut shift, (mut size, mut whole)) = (0, loss(0));
                while !size.is_finite() && shift > -4000 {
                    shift -= 1000;
                    (size, whole) = loss(shift);
                }
                if size > 0.0 {
                    lost = lost.max(U * (size / whole));
                }
            }
        }
        Ok(lost)
    }

    /// r = b - M y as `residual`, but with the sums and products in
    /// double-double and rounded once at the end; `low` is work space.
    fn residual_twice(&self, b: &[V], y: &[V], r: &mut [V], low: &mut [V], cancel: Cancel) -> Result<(), Error> {
        for (n, ((r, low), (b, y))) in r.iter_mut().zip(low.iter_mut()).zip(b.iter().zip(y)).enumerate() {
            tick(n, cancel)?;
            for d in 0..2 {
                (r[d], low[d]) = two_sum(b[d], -y[d]);
            }
        }
        // q . y / 2
        let slope = |q: V, y: V| {
            let ((p, a), (s, b)) = (two_prod(0.5 * q[0], y[0]), two_prod(0.5 * q[1], y[1]));
            let (h, c) = two_sum(p, s);
            (h, a + b + c)
        };
        for (n, e) in self.edges.iter().enumerate() {
            tick(n, cancel)?;
            let (i, j) = (e.i as usize, e.j as usize);
            for (v, q, (h, l)) in [(i, e.qi, slope(e.qj, y[j])), (j, e.qj, slope(e.qi, y[i]))] {
                for d in 0..2 {
                    let (p, a) = two_prod(q[d], h);
                    let (s, c) = two_sum(r[v][d], p);
                    r[v][d] = s;
                    low[v][d] += c + (a + q[d] * l);
                }
            }
        }
        for (n, (r, low)) in r.iter_mut().zip(low.iter()).enumerate() {
            tick(n, cancel)?;
            *r = [r[0] + low[0], r[1] + low[1]];
        }
        Ok(())
    }

    /// Solves for one column f (at most 2 in size); `range` is greatest minus
    /// least value of each piece.
    fn solve(&self, f: &[f64], range: &[f64], tol: f64, cancel: Cancel) -> Result<(Vec<V>, GradientReport), Error> {
        let n = self.frames.len();
        let mut b = filled(n, [0.0; 2])?;
        let mut own = filled(n, 0.0)?;
        for (m, e) in self.edges.iter().enumerate() {
            tick(m, cancel)?;
            let d = e.c * (f[e.j as usize] - f[e.i as usize]);
            for (v, q, d) in [(e.i as usize, e.qi, d), (e.j as usize, e.qj, -d)] {
                b[v][0] += d * q[0];
                b[v][1] += d * q[1];
                own[v] += d.abs() * abs1(q);
            }
        }
        let mut y = filled(n, [0.0; 2])?;
        let mut old = filled(n, [0.0; 2])?;
        let mut r = filled(n, [0.0; 2])?;
        let mut size = filled(n, 0.0)?;
        // for `residual_twice`; empty until the plain steps begin
        let mut low: Vec<V> = Vec::new();
        let mut before = f64::INFINITY;
        let mut omega = 1.0;
        let mut steps = 0;
        loop {
            let test = steps % 2 == 0;
            if low.is_empty() || test {
                self.residual(&b, &own, &y, &mut r, test.then_some(&mut size[..]), cancel)?;
            }
            if !low.is_empty() {
                self.residual_twice(&b, &y, &mut r, &mut low, cancel)?;
            }
            if test {
                let (mut good, mut worst) = (true, 0.0f64);
                for (v, (r, s)) in r.iter().zip(&size).enumerate() {
                    tick(v, cancel)?;
                    let (r, fr) = (abs1(*r), &self.frames[v]);
                    let s = s + tol * fr.value * range[self.piece[v] as usize];
                    if r != 0.0 {
                        good &= r <= (tol + fr.rounding) * s;
                        worst = if r.is_finite() { worst.max(r / s) } else { f64::INFINITY };
                    }
                }
                if good {
                    let lost = self.cancellation(&y, range, cancel)?;
                    if lost > MAX_LOST {
                        return Err(Error::NotConverged { residual: lost });
                    }
                    return Ok((y, GradientReport { steps, residual: worst }));
                }
                if steps >= MAX_STEPS || worst == f64::INFINITY {
                    return Err(Error::NotConverged { residual: worst });
                }
                // Rounding errors of the large y go round between the vertices and
                // cover the small ones: go on with plain steps that come to rest.
                if steps >= FAST_STEPS && low.is_empty() && worst > 0.5 * before {
                    low = filled(n, [0.0; 2])?;
                }
                before = worst;
            }
            let settle = !low.is_empty();
            for (v, ((y, old), r)) in y.iter_mut().zip(&mut old).zip(&r).enumerate() {
                tick(v, cancel)?;
                if settle && abs1(*r) <= SETTLED * U * abs1(*y) {
                    continue;
                }
                for d in 0..2 {
                    let new = if settle { y[d] + r[d] } else { old[d] + omega * ((y[d] - old[d]) + r[d]) };
                    old[d] = y[d];
                    y[d] = new;
                }
            }
            steps += 1;
            omega = if steps == 1 { 8.0 / 7.0 } else { 1.0 / (1.0 - omega / 16.0) };
        }
    }
}

/// Gradients for k columns of values (n x k, row by row).  The result is
/// n x k x 2; NaN where a point has no triangle with three finite values.
pub fn estimate_gradients(t: &Triangulation, values: &[f64], k: usize, tol: f64, cancel: Cancel) -> Result<(Vec<f64>, Vec<GradientReport>), Error> {
    if !(1e-15..=0.1).contains(&tol) {
        return Err(Error::Tolerance);
    }
    let n = t.pts.len();
    let expected = table_len(n, k, "values")?;
    if values.len() != expected {
        return Err(Error::Shape { what: "values", expected, got: values.len() });
    }
    let mut out = filled(table_len(expected, 2, "gradients")?, f64::NAN)?;
    let mut reports = filled(k, GradientReport { steps: 0, residual: 0.0 })?;
    let mut whole: Option<System> = None;
    for col in 0..k {
        let at = |v: u32| values[v as usize * k + col];
        let mut clean = true;
        for (v, &l) in t.least.iter().enumerate() {
            tick(v, cancel)?;
            clean &= l == NONE || at(v as u32).is_finite();
        }
        let part;
        let sys = if clean {
            if whole.is_none() {
                whole = Some(System::new(t, None, cancel)?);
            }
            match &whole {
                Some(s) => s,
                None => continue,
            }
        } else {
            let mut good = filled(t.tri.len(), false)?;
            for (c, g) in good.iter_mut().enumerate() {
                tick(c, cancel)?;
                *g = t.tri[c].iter().all(|&v| at(v).is_finite());
            }
            part = System::new(t, Some(&good), cancel)?;
            &part
        };
        // every piece has its own scale: greatest size, least and greatest value
        let m = sys.frames.len();
        let mut fs = filled(m, 0.0f64)?;
        let mut top = filled(m, 0.0f64)?;
        let used = |m: u32| m != NONE && sys.frames[m as usize].near != NONE;
        for (v, &m) in sys.new.iter().enumerate() {
            tick(v, cancel)?;
            if used(m) {
                let x = &mut top[sys.piece[m as usize] as usize];
                *x = x.max(at(v as u32).abs());
            }
        }
        let down = |m: u32| (-exponent(top[sys.piece[m as usize] as usize])).clamp(-1022, 1023);
        let mut ends = filled(m, [f64::INFINITY, f64::NEG_INFINITY])?;
        for (v, &m) in sys.new.iter().enumerate() {
            tick(v, cancel)?;
            if used(m) {
                let x = at(v as u32) * pow2(down(m));
                fs[m as usize] = x;
                let e = &mut ends[sys.piece[m as usize] as usize];
                *e = [e[0].min(x), e[1].max(x)];
            }
        }
        let mut range = filled(m, 0.0f64)?;
        for (n, (r, e)) in range.iter_mut().zip(&ends).enumerate() {
            tick(n, cancel)?;
            *r = (e[1] - e[0]).max(0.0);
        }
        let (y, rep) = sys.solve(&fs, &range, tol, cancel)?;
        reports[col] = rep;
        let mut gs = filled(m, [0.0; 2])?;
        for (point, &m) in sys.new.iter().enumerate() {
            tick(point, cancel)?;
            if !used(m) {
                continue;
            }
            let g = sys.frames[m as usize].gradient(y[m as usize], sys.shift, sys.shift - down(m));
            if !(g[0].is_finite() && g[1].is_finite()) {
                return Err(Error::GradientTooLarge { point });
            }
            gs[m as usize] = g;
            out[2 * (point * k + col)..][..2].copy_from_slice(&g);
        }
        let lost = sys.cancellation_xy(&gs, &range, &down, cancel)?;
        if lost > MAX_LOST {
            return Err(Error::NotConverged { residual: lost });
        }
    }
    Ok((out, reports))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Integers times powers of two, b chosen so that nearly everything cancels: i128 gives the truth.
    #[test]
    fn residual_twice_agrees_with_integers() {
        let mut s = 3u64;
        let mut rnd = || {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (s >> 34) as i64 - (1 << 29)
        };
        // multiples of 2^-30 below 1/2; b and r are multiples of 2^-91 (q q y / 2)
        let num = |k: i64| k as f64 * pow2(-30);
        for _ in 0..2_000 {
            let n = 5;
            let mut int = || [rnd(), rnd()];
            let y: Vec<[i64; 2]> = (0..n).map(|_| int()).collect();
            let rows: Vec<([i64; 2], [i64; 2])> = (1..n).map(|_| (int(), int())).collect();
            // edges from vertex 0 to all others
            let mut sum = vec![[0i128; 2]; n];
            for (v, sum) in sum.iter_mut().enumerate() {
                for d in 0..2 {
                    sum[d] = -((y[v][d] as i128) << 61);
                }
            }
            let slope = |q: [i64; 2], y: [i64; 2]| q[0] as i128 * y[0] as i128 + q[1] as i128 * y[1] as i128;
            for (e, (qi, qj)) in rows.iter().enumerate() {
                for d in 0..2 {
                    sum[0][d] += qi[d] as i128 * slope(*qj, y[e + 1]);
                    sum[e + 1][d] += qj[d] as i128 * slope(*qi, y[0]);
                }
            }
            let b: Vec<V> = sum.iter().map(|s| s.map(|x| -(x as f64) * pow2(-91))).collect();
            let edges = rows.iter().enumerate().map(|(e, (qi, qj))| Edge { i: 0, j: e as u32 + 1, qi: qi.map(num), qj: qj.map(num), c: 1.0 });
            let sys = System { new: Vec::new(), pts: Vec::new(), edges: edges.collect(), frames: Vec::new(), piece: Vec::new(), shift: 0 };
            let y: Vec<V> = y.iter().map(|y| y.map(num)).collect();
            let (mut r, mut low) = (vec![[0.0; 2]; n], vec![[0.0; 2]; n]);
            sys.residual_twice(&b, &y, &mut r, &mut low, &|| false).unwrap();
            for v in 0..n {
                for d in 0..2 {
                    let truth = sum[v][d] - (-b[v][d] * pow2(91)) as i128;
                    assert!((r[v][d] - truth as f64 * pow2(-91)).abs() <= 64.0 * U * U, "{v} {d}: {:e}, should be {:e}", r[v][d], truth as f64 * pow2(-91));
                }
            }
        }
    }
}
