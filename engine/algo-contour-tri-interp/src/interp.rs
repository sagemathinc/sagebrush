//! The two interpolants on a triangulation.

use crate::exact::{add_positive, area_rel, exponent, pow2, ratio, weights, weights_anywhere, Approx};
use crate::gradient::{estimate_gradients, GradientReport};
use crate::tri::{Triangulation, Walker, NONE};
use crate::{copied, filled, pause, table_len, tick, Cancel, Error};

/// What to return outside all triangles (SPEC.md, section 6).
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Outside {
    Fill(f64),
    /// The value at the nearest vertex.
    Nearest,
    /// Value and gradient at the nearest boundary point, continued linearly.
    Linear,
}

/// Where a query is, or how it is continued.
enum Place {
    In(usize),
    Constant(f64),
    Vertex(usize),
    /// Triangle, corner opposite to the edge, parameter along the edge.
    Edge(usize, usize, f64),
}

fn place(t: &Triangulation, q: [f64; 2], out: Outside, w: &mut Walker, cancel: Cancel) -> Result<Place, Error> {
    if let Some(c) = t.find(q, w, cancel)? {
        return Ok(Place::In(c));
    }
    if !(q[0].is_finite() && q[1].is_finite()) {
        return Ok(Place::Constant(f64::NAN));
    }
    let top = [q, t.lo, t.hi].iter().flatten().fold(0.0f64, |m, x| m.max(x.abs()));
    let s = pow2((-exponent(top) - 1).clamp(-1022, 1023));
    let diff = |a: [f64; 2], b: [f64; 2]| [a[0] * s - b[0] * s, a[1] * s - b[1] * s];
    let sq = |a: [f64; 2]| a[0] * a[0] + a[1] * a[1];
    Ok(match out {
        Outside::Fill(v) => Place::Constant(v),
        Outside::Nearest => {
            let tree = t.vertex_tree(cancel)?;
            match tree.nearest(q, s, 1.0, &mut w.work, cancel, &|v| sq(diff(q, t.pts[v as usize])))? {
                Some(v) => Place::Vertex(v as usize),
                None => Place::Constant(f64::NAN),
            }
        }
        Outside::Linear => {
            let along = |e: u32| {
                let [a, b] = t.edge(e);
                let (d, r) = (diff(b, a), diff(q, a));
                let m = d[0].abs().max(d[1].abs());
                if m == 0.0 {
                    return 0.0;
                }
                let u = [d[0] / m, d[1] / m];
                (((r[0] * u[0] + r[1] * u[1]) / sq(u)) / m).clamp(0.0, 1.0)
            };
            let dist = |e: u32| {
                let [a, b] = t.edge(e);
                let x = along(e);
                if x == 0.0 {
                    return sq(diff(q, a));
                }
                if x == 1.0 {
                    return sq(diff(q, b));
                }
                let (d, r) = (diff(b, a), diff(q, a));
                sq([r[0] - x * d[0], r[1] - x * d[1]])
            };
            let tree = t.edge_tree(cancel)?;
            match tree.nearest(q, s, 1.0 - 1e-9, &mut w.work, cancel, &dist)? {
                Some(e) => Place::Edge(e as usize / 3, e as usize % 3, along(e)),
                None => Place::Constant(f64::NAN),
            }
        }
    })
}

fn check_values(t: &Triangulation, len: usize, k: usize, width: usize, what: &'static str) -> Result<(), Error> {
    let expected = table_len(table_len(t.pts.len(), k, what)?, width, what)?;
    if len != expected {
        return Err(Error::Shape { what, expected, got: len });
    }
    Ok(())
}

/// Continuous, linear on each triangle.
pub struct LinearInterp<'a> {
    t: &'a Triangulation,
    f: Vec<f64>,
    k: usize,
}

impl<'a> LinearInterp<'a> {
    /// `values`: n x k, row by row.
    pub fn new(t: &'a Triangulation, values: &[f64], k: usize) -> Result<Self, Error> {
        check_values(t, values.len(), k, 1, "values")?;
        Ok(LinearInterp { t, f: copied(values)?, k })
    }

    /// Values at the queries, m x k, row by row.
    pub fn eval(&self, queries: &[[f64; 2]], outside: Outside, cancel: Cancel) -> Result<Vec<f64>, Error> {
        let k = self.k;
        let mut out = filled(table_len(queries.len(), k, "results")?, f64::NAN)?;
        if k == 0 {
            return Ok(out);
        }
        let mut w = self.t.walker();
        for (n, (&q, row)) in queries.iter().zip(out.chunks_exact_mut(k)).enumerate() {
            tick(n, cancel)?;
            w.work += k;
            pause(&mut w.work, cancel)?;
            let (c, b, inside) = match place(self.t, q, outside, &mut w, cancel)? {
                Place::Constant(v) => {
                    row.fill(v);
                    continue;
                }
                Place::Vertex(v) => {
                    row.copy_from_slice(&self.f[v * k..(v + 1) * k]);
                    continue;
                }
                Place::In(c) => (c, weights(&self.t.corners(c), q), true),
                Place::Edge(c, _, _) => (c, weights_anywhere(&self.t.corners(c), q), false),
            };
            let v = self.t.tri[c].map(|v| v as usize * k);
            for (j, r) in row.iter_mut().enumerate() {
                tick(j + 1, cancel)?;
                let f = v.map(|v| self.f[v + j]);
                *r = combine(&b, &f, inside);
            }
        }
        Ok(out)
    }
}

/// sum b f; NaN if some f is not finite; clamped to the range of f if `inside`.
#[inline]
pub(crate) fn combine<const K: usize>(b: &[f64; K], f: &[f64; K], inside: bool) -> f64 {
    let (mut lo, mut hi, mut sum, mut ok) = (f64::INFINITY, f64::NEG_INFINITY, 0.0, true);
    for (b, f) in b.iter().zip(f) {
        lo = lo.min(*f);
        hi = hi.max(*f);
        ok &= f.is_finite();
        sum += b * f;
    }
    if !ok {
        f64::NAN
    } else if inside {
        sum.max(lo).min(hi)
    } else {
        sum
    }
}

/// Where the gradients of the cubic come from.
pub enum Gradients<'b> {
    /// n x k x 2, row by row: d/dx, d/dy.
    Given(&'b [f64]),
    /// Least edge energy (SPEC.md, section 5), to this relative residual.
    Estimate { tol: f64 },
}

/// The 19 Bezier ordinates on one triangle; i = 0, 1, 2 is a corner.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Ordinates {
    /// At the corners.
    pub f: [f64; 3],
    /// `edge[i][j]` at (2 Vi + Vj)/3; the diagonal is not used (0).
    pub edge: [[f64; 3]; 3],
    /// At (2 Vi + S)/3.
    pub near: [f64; 3],
    /// Centre of the part opposite to corner k.
    pub mid: [f64; 3],
    /// At (Vi + 2 S)/3.
    pub inner: [f64; 3],
    /// At S.
    pub centre: f64,
}

/// C1, cubic on each third of each triangle.
pub struct CubicInterp<'a> {
    t: &'a Triangulation,
    f: Vec<f64>,
    g: Vec<f64>,
    /// r for the edge opposite to corner k: the part of corner k + 1.
    r: Vec<[f64; 3]>,
    k: usize,
    reports: Vec<GradientReport>,
}

impl<'a> CubicInterp<'a> {
    /// `values`: n x k, row by row.
    pub fn new(t: &'a Triangulation, values: &[f64], k: usize, gradients: Gradients, cancel: Cancel) -> Result<Self, Error> {
        check_values(t, values.len(), k, 1, "values")?;
        let (g, reports) = match gradients {
            Gradients::Given(g) => {
                check_values(t, g.len(), k, 2, "gradients")?;
                (copied(g)?, Vec::new())
            }
            Gradients::Estimate { tol } => estimate_gradients(t, values, k, tol, cancel)?,
        };
        let mut r = filled(t.tri.len(), [0.5; 3])?;
        for (c, r) in r.iter_mut().enumerate() {
            tick(c, cancel)?;
            let p = t.corners(c);
            for k in 0..3 {
                let o = t.nbr[c][k];
                if o == NONE {
                    continue;
                }
                let (i, j) = ((k + 1) % 3, (k + 2) % 3);
                // the corner of the other triangle that is not on the edge
                let far = t.tri[o as usize].iter().find(|&&v| v != t.tri[c][i] && v != t.tri[c][j]);
                if let Some(&l) = far {
                    let l = t.pts[l as usize];
                    let whole: Approx = add_positive(area_rel(p[i], p[j], p[k]), area_rel(p[j], p[i], l));
                    r[k] = (1.0 + ratio(area_rel(p[j], p[k], l), whole)) / 3.0;
                }
            }
        }
        Ok(CubicInterp { t, f: copied(values)?, g, r, k, reports })
    }

    /// The gradients in use, n x k x 2.
    pub fn gradients(&self) -> &[f64] {
        &self.g
    }

    /// One report for each column, if the gradients were estimated.
    pub fn reports(&self) -> &[GradientReport] {
        &self.reports
    }

    /// The Bezier ordinates on triangle `cell` for column `col`.
    pub fn ordinates(&self, cell: usize, col: usize) -> Option<Ordinates> {
        (cell < self.t.tri.len() && col < self.k).then(|| self.net(cell, col))
    }

    #[inline]
    fn net(&self, c: usize, col: usize) -> Ordinates {
        let v = self.t.tri[c].map(|v| v as usize);
        let p = self.t.corners(c);
        let f = v.map(|v| self.f[v * self.k + col]);
        let mut edge = [[0.0; 3]; 3];
        for i in 0..3 {
            let at = 2 * (v[i] * self.k + col);
            let g = [self.g[at], self.g[at + 1]];
            for j in [(i + 1) % 3, (i + 2) % 3] {
                edge[i][j] = f[i] + (g[0] * (p[j][0] - p[i][0]) + g[1] * (p[j][1] - p[i][1])) / 3.0;
            }
        }
        let near = [0, 1, 2].map(|i| (f[i] + edge[i][(i + 1) % 3] + edge[i][(i + 2) % 3]) / 3.0);
        let mid = [0, 1, 2].map(|k| {
            let (i, j, r) = ((k + 1) % 3, (k + 2) % 3, self.r[c][k]);
            let (x, y) = (edge[i][j], edge[j][i]);
            (near[i] + near[j]) / 2.0 - (r * ((f[i] - x) + (y - x)) + (1.0 - r) * ((f[j] - y) + (x - y))) / 2.0
        });
        let inner = [0, 1, 2].map(|i| (near[i] + mid[(i + 1) % 3] + mid[(i + 2) % 3]) / 3.0);
        Ordinates { f, edge, near, mid, inner, centre: (inner[0] + inner[1] + inner[2]) / 3.0 }
    }

    /// Values at the queries, m x k, row by row.
    pub fn eval(&self, queries: &[[f64; 2]], outside: Outside, cancel: Cancel) -> Result<Vec<f64>, Error> {
        let k = self.k;
        let mut out = filled(table_len(queries.len(), k, "results")?, f64::NAN)?;
        if k == 0 {
            return Ok(out);
        }
        let mut w = self.t.walker();
        for (n, (&q, row)) in queries.iter().zip(out.chunks_exact_mut(k)).enumerate() {
            tick(n, cancel)?;
            w.work += k;
            pause(&mut w.work, cancel)?;
            match place(self.t, q, outside, &mut w, cancel)? {
                Place::Constant(v) => row.fill(v),
                Place::Vertex(v) => row.copy_from_slice(&self.f[v * k..(v + 1) * k]),
                Place::In(c) => {
                    let b = weights(&self.t.corners(c), q);
                    for (j, r) in row.iter_mut().enumerate() {
                        tick(j + 1, cancel)?;
                        *r = finite_or_nan(self.net(c, j).value(&b));
                    }
                }
                Place::Edge(c, i, x) => {
                    let far = weights_anywhere(&self.t.corners(c), q);
                    let mut b = [0.0; 3];
                    b[(i + 1) % 3] = 1.0 - x;
                    b[(i + 2) % 3] = x;
                    for (j, r) in row.iter_mut().enumerate() {
                        tick(j + 1, cancel)?;
                        let net = self.net(c, j);
                        let s = net.slopes(&b);
                        let mut v = net.value(&b);
                        for a in [(i + 1) % 3, (i + 2) % 3] {
                            v += (s[a] - s[i]) * (far[a] - b[a]);
                        }
                        *r = finite_or_nan(v);
                    }
                }
            }
        }
        Ok(out)
    }
}

fn finite_or_nan(x: f64) -> f64 {
    if x.is_finite() { x } else { f64::NAN }
}

impl Ordinates {
    /// The part that contains the point with weights b: corners i, j, the
    /// corner k it is opposite to, and the weights of Vi, Vj, S.
    #[inline]
    fn part(b: &[f64; 3]) -> (usize, usize, usize, [f64; 3]) {
        let k = if b[0] <= b[1] && b[0] <= b[2] {
            0
        } else if b[1] <= b[2] {
            1
        } else {
            2
        };
        let (i, j) = ((k + 1) % 3, (k + 2) % 3);
        (i, j, k, [b[i] - b[k], b[j] - b[k], 3.0 * b[k]])
    }

    /// The surface at the point with (nonnegative) weights b of the corners.
    #[inline]
    pub fn value(&self, b: &[f64; 3]) -> f64 {
        let (i, j, k, [u, v, w]) = Self::part(b);
        let edge = u * u * (u * self.f[i] + 3.0 * v * self.edge[i][j]) + v * v * (v * self.f[j] + 3.0 * u * self.edge[j][i]);
        let next = 3.0 * w * (u * u * self.near[i] + 2.0 * u * v * self.mid[k] + v * v * self.near[j]);
        edge + next + w * w * (3.0 * (u * self.inner[i] + v * self.inner[j]) + w * self.centre)
    }

    /// s with: the derivative in a direction that changes the weights by d
    /// (sum 0) is s . d.
    fn slopes(&self, b: &[f64; 3]) -> [f64; 3] {
        let (i, j, k, [u, v, w]) = Self::part(b);
        let quad = |uu: f64, uv: f64, vv: f64, uw: f64, vw: f64, ww: f64| {
            3.0 * (u * u * uu + v * v * vv + w * w * ww + 2.0 * (u * v * uv + u * w * uw + v * w * vw))
        };
        let (x, y, m) = (self.edge[i][j], self.edge[j][i], self.mid[k]);
        let qi = quad(self.f[i], x, y, self.near[i], m, self.inner[i]);
        let qj = quad(x, y, self.f[j], m, self.near[j], self.inner[j]);
        let qs = quad(self.near[i], m, self.near[j], self.inner[i], self.inner[j], self.centre);
        let mut s = [0.0; 3];
        s[i] = qi;
        s[j] = qj;
        s[k] = 3.0 * qs - qi - qj;
        s
    }
}
