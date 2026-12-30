//! The Clough-Tocher interpolant of SciPy's CloughTocher2DInterpolator: C1, piecewise cubic, with gradients that minimize the sum over the
//! edges of the integral of the squared second derivative along the edge (Nielson 1983, section 2).
//! The element and the iteration follow SciPy's _interpnd.pyx (BSD: LICENSE-SCIPY.txt); the arithmetic is different: SPEC.md,
//! section 6, has the reasons and the proofs.

use crate::dd::Dw;
use crate::exp::apart;
use crate::space::scale2;
use crate::{Error, Interp, Meter, Outside, Place, Stop};

/// Gradients at the data points, for one `Interp`.
#[derive(Clone, Debug)]
pub struct Gradients {
    /// per vertex and column: d/dx, d/dy in the coordinates of `place2`
    pub(crate) g: Vec<[Dw; 2]>,
    /// sweeps made for the slowest column
    pub sweeps: usize,
    /// In every column the last sweep met the tolerance, and so does the residual of these gradients, computed anew with its error bound.
    /// A long edge among very short ones can have a wrong slope relative to its own data while this is true.
    /// False can mean "can't tell" and not "wrong": it always is when the longest edge is over 1e26 times the shortest (SPEC.md, section 6).
    pub converged: bool,
}

/// What a sweep needs of the edge from vertex i to vertex `to`: E.d, E.n in the frame (d, n) of `to`, and what its term is multiplied by.
struct Arm {
    to: u32,
    e: [f64; 2],
    c: [f64; 2],
}

/// The frame of a vertex: g = x0 d + x1 n.
#[derive(Clone, Copy)]
struct Frame {
    d: [Dw; 2],
    n: [Dw; 2],
}

struct System {
    arms: Vec<Arm>,
    /// for each arm: E.d / |E|, E.n / |E| in the frame of its own vertex, and |E|
    own: Vec<([f64; 2], f64)>,
    /// for each arm: a bound for the error of its c
    vague: Vec<[f64; 2]>,
    frame: Vec<Frame>,
    /// every local problem could be resolved
    sound: bool,
}

fn dot(a: &[Dw; 2], b: &[Dw; 2]) -> Dw {
    a[0].mul(b[0]).add(a[1].mul(b[1]))
}

fn cross(a: &[Dw; 2], b: &[Dw; 2]) -> Dw {
    a[0].mul(b[1]).add(a[1].mul(b[0]).neg())
}

fn dd(x: f64) -> Dw {
    Dw::from_f64(x)
}

/// x times a power of two. The sum restores a pair as `dd.rs` wants it, if a part has become subnormal.
fn scaled(x: Dw, up: f64) -> Dw {
    Dw::from_sum(x.hi * up, x.lo * up)
}

fn edge(a: &[f64; 2], b: &[f64; 2]) -> [Dw; 2] {
    [apart(b[0], a[0]), apart(b[1], a[1])]
}

fn length(x: f64, y: f64) -> f64 {
    let s = x * x + y * y;
    if s > 1e-200 && s < 1e200 { s.sqrt() } else { x.hypot(y) }
}

/// Edges shorter than this (in the coordinates of `place2`) can't be resolved.
const SHORT: f64 = 1.0e-270;
/// By how much more than along an edge a gradient may change in another direction.
const COMPONENT: f64 = 2.5;
/// Smaller tolerances count as this one.
const LEAST: f64 = 1e-14;
/// Longest over shortest edge. In the whole triangulation: beyond this no tolerance bounds the slopes along the long edges, and nothing counts as
/// converged (PROVENANCE.md, "Spread"). At one vertex: beyond FAT its frame is computed in double-double.
const SPREAD: f64 = 1e26;
const FAT: f64 = 1e24;
/// The work for a vertex and its edges, in a pass (`Meter`).
const EACH: usize = 8;
/// Edges between two questions, for a vertex that has many.
const PIECE: usize = 4096;

impl Interp<2, 3> {
    /// Gauss-Seidel iteration from 0, over the points in the order given, until no gradient changes by more than tol max(u, its size) in a
    /// sweep, or maxiter sweeps. SciPy: tol = 1e-6, maxiter = 400, and always u = 1; here u is the range of the values over the diameter of
    /// the points if that is less.
    /// A point with a NaN or infinite value gets a NaN gradient and is left out for the others.
    pub fn gradients(&self, tol: f64, maxiter: usize, stop: Stop) -> Result<Gradients, Error> {
        if tol.is_nan() || tol < 0.0 {
            return Err(Error::Option("the tolerance must be positive"));
        }
        let stop = &Meter::new(stop);
        let tol = tol.max(LEAST);
        let (n, nv) = (self.d.first.len(), self.d.nv);
        // everything here is numbered in the order of the sweep, by first data point: neighbours in memory are used together
        let mut ord: Vec<u32> = (0..n as u32).collect();
        crate::sort(&mut ord, |&a, &b| self.d.first[a as usize].cmp(&self.d.first[b as usize]), stop)?;
        let mut pos = vec![0u32; n];
        for (k, &v) in ord.iter().enumerate() {
            stop.spend(1)?;
            pos[v as usize] = k as u32;
        }
        let xy: Vec<[f64; 2]> = ord.iter().map(|&v| self.place2(v)).collect();
        // directed edges, by origin
        let mut at = vec![0usize; n + 1];
        let mut edges: Vec<(u32, u32)> = Vec::with_capacity(3 * n * 2);
        for (v, nb) in self.m.v[..self.m.finite].iter().zip(&self.m.nbr) {
            stop.spend(1)?;
            for i in 0..3 {
                let (a, b) = (pos[v[(i + 1) % 3] as usize], pos[v[(i + 2) % 3] as usize]);
                edges.push((a, b));
                if (nb[i] >> 2) as usize >= self.m.finite {
                    edges.push((b, a));
                }
            }
        }
        stop.ask()?;
        for &(a, _) in &edges {
            stop.spend(1)?;
            at[a as usize + 1] += 1;
        }
        for i in 0..n {
            at[i + 1] += at[i];
        }
        stop.ask()?;
        let mut fill = at.clone();
        let mut to = vec![0u32; edges.len()];
        for &(a, b) in &edges {
            stop.spend(1)?;
            to[fill[a as usize]] = b;
            fill[a as usize] += 1;
        }
        drop(edges);
        stop.ask()?;
        let unit = scale2(1.0, -self.shift2());
        let diam = scale2(self.diam, self.shift2() - self.m.space.shift);
        let mut r = Gradients { g: Vec::with_capacity(n * nv), sweeps: 0, converged: true };
        // the matrices depend on a column only through its finite values
        let mut same = true;
        for row in self.d.val.chunks(nv) {
            stop.spend(2 * nv)?;
            r.g.extend(row.iter().map(|_| [Dw::ZERO; 2]));
            same &= row.iter().all(|x| x.is_finite() == row[0].is_finite());
        }
        stop.ask()?;
        let mut sys: Option<System> = None;
        let lift = self.lift();
        for c in 0..nv {
            let f: Vec<f64> = ord.iter().map(|&v| scale2(self.d.val[v as usize * nv + c], lift[c])).collect();
            let (lo, hi) = f.iter().filter(|x| x.is_finite()).fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), &x| (a.min(x), b.max(x)));
            let unit = scale2(unit, lift[c]);
            let floor = if hi > lo { unit.min((hi / diam - lo / diam).abs()) } else { unit };
            let s = match sys.take() {
                Some(s) if same => s,
                _ => self.system(&xy, &ord, &at, &to, &|v| f[v as usize].is_finite(), stop)?,
            };
            let (g, sweeps, done) = solve(&s, &xy, &at, &f, tol, floor, maxiter, stop)?;
            r.sweeps = r.sweeps.max(sweeps);
            // (values so much smaller than the largest that they were lost in the scaling, see `lift`)
            stop.ask()?;
            let lost = lift[c] != 0 && f.iter().zip(&ord).any(|(x, &v)| x.abs() < 1e-290 && self.d.val[v as usize * nv + c] != 0.0);
            r.converged &= done && !lost;
            for (k, &v) in ord.iter().enumerate() {
                stop.spend(1)?;
                r.g[v as usize * nv + c] = if f[k].is_finite() { g[k] } else { [dd(f64::NAN); 2] };
            }
            sys = Some(s);
        }
        Ok(r)
    }

    /// The frames and matrices of the local problems (SPEC.md, section 6). `ok`: which vertices take part.
    fn system(&self, xy: &[[f64; 2]], ord: &[u32], at: &[usize], to: &[u32], ok: &dyn Fn(u32) -> bool, stop: &Meter) -> Result<System, Error> {
        let n = at.len() - 1;
        let mut s = System { arms: Vec::with_capacity(to.len()), own: Vec::with_capacity(to.len()), vague: Vec::with_capacity(to.len()), frame: Vec::with_capacity(n), sound: true };
        let mut es: Vec<([Dw; 2], f64)> = Vec::new(); // the edges, and their lengths (0: not used)
        let (mut least, mut most) = (f64::INFINITY, 0.0f64);
        for v in 0..n {
            stop.spend(EACH)?;
            let ends = &to[at[v]..at[v + 1]];
            es.clear();
            let mut short = (f64::INFINITY, 0);
            let mut long = 0.0f64;
            let mut left = false;
            // (a vertex can have n edges: the passes over them ask, too)
            for (k, &b) in ends.iter().enumerate() {
                stop.spend(2)?;
                let e = edge(&xy[v], &xy[b as usize]);
                let mut l = length(e[0].hi, e[1].hi);
                if !(ok(v as u32) && ok(b)) {
                    left = true;
                    l = 0.0;
                } else if l < SHORT {
                    s.sound = false;
                    l = 0.0;
                } else if l < short.0 {
                    short = (l, k);
                }
                long = long.max(l);
                es.push((e, l));
            }
            (least, most) = (least.min(short.0), most.max(long));
            let mut fr = Frame { d: [dd(1.0), dd(0.0)], n: [dd(0.0), dd(1.0)] };
            let base = s.arms.len();
            let (mut q0, mut q1, mut q01) = (0.0, 0.0, 0.0);
            let easy = short.0.is_finite() && !left && long / short.0 <= FAT && fat(&es, short, &mut fr, &mut s.own);
            if easy {
                for (o, l) in &s.own[base..] {
                    if *l > 0.0 {
                        q0 += 4.0 * o[0] * o[0] / l;
                        q1 += 4.0 * o[1] * o[1] / l;
                        q01 += 4.0 * o[0] * o[1] / l;
                    }
                }
            } else if short.0.is_finite() {
                // d: along the shortest edge, exactly, of length 1 to 2. n: across it, less a multiple of d that makes the columns E.d and
                // E.n orthogonal in the weights of the problem
                let up = scale2(1.0, -(short.0.log2().floor() as i32));
                fr.d = es[short.1].0.map(|x| scaled(x, up));
                let turn = [fr.d[1].neg(), fr.d[0]];
                let (mut a, mut b) = (Dw::ZERO, Dw::ZERO);
                for &(e, l) in es.iter().filter(|e| e.1 > 0.0) {
                    stop.spend(2)?;
                    let (p, t, w) = (dot(&e, &fr.d).div_f64(l), cross(&fr.d, &e).div_f64(l), dd(1.0 / l));
                    a = a.add(p.mul(t).mul(w));
                    b = b.add(p.mul(p).mul(w));
                }
                let k = a.div(b).neg();
                let n: [Dw; 2] = std::array::from_fn(|x| turn[x].add(k.mul(fr.d[x])));
                // the largest E.n / |E|, and the size of the products it was computed from
                let (mut wide, mut from) = (0.0f64, 0.0f64);
                for &(e, l) in es.iter().filter(|e| e.1 > 0.0) {
                    stop.spend(2)?;
                    wide = wide.max((dot(&e, &n).hi / l).abs());
                    let p = (0..2).map(|x| (e[x].hi * n[x].hi).abs() + (e[x].hi * k.hi * fr.d[x].hi).abs()).fold(0.0, f64::max);
                    from = from.max(p / l);
                }
                let thin = wide < 1e-22 * from || wide < 1e-250;
                // (n is scaled so that it is about 1)
                let up = if thin { 1.0 } else { scale2(1.0, -(wide.log2().floor() as i32)) };
                fr.n = n.map(|x| scaled(x, up));
                let mut doubt = 0.0; // what rounding in the E.n can do to q1
                for &(e, l) in &es {
                    stop.spend(2)?;
                    let o = if l > 0.0 { [dot(&e, &fr.d).div_f64(l).hi, dot(&e, &fr.n).div_f64(l).hi] } else { [0.0; 2] };
                    s.own.push((o, l));
                    if l > 0.0 {
                        let dp = 1e-29 * (e[0].hi * fr.n[0].hi).abs().max((e[1].hi * fr.n[1].hi).abs()) / l;
                        doubt += 4.0 * (2.0 * o[1].abs() + dp) * dp / l;
                        q0 += 4.0 * o[0] * o[0] / l;
                        q1 += 4.0 * o[1] * o[1] / l;
                        q01 += 4.0 * o[0] * o[1] / l;
                    }
                }
                s.sound &= thin || doubt <= 0.01 * q1;
                let flat = |b: u32| self.m.space.orient(&[ord[v], ord[ends[short.1] as usize], ord[b as usize]], 3, &self.m.space.point(ord[v])) == 0;
                if left && ends.iter().zip(&es).all(|(&b, e)| e.1 == 0.0 || flat(b)) || thin {
                    // all usable edges in one line (the others lead to values that aren't finite): no slope across it
                    s.sound &= left;
                    q1 = 0.0;
                    fr.n = turn;
                }
            } else {
                s.own.extend(es.iter().map(|_| ([0.0; 2], 0.0)));
            }
            let (r0, r1) = (if q0 > 0.0 { q01 / q0 } else { 0.0 }, if q1 > 0.0 { q01 / q1 } else { 0.0 });
            let det = 1.0 - r0 * r1;
            // The errors of E.d / |E| and E.n / |E|: in `fat` those of a product, else relative ones (from rounding to f64) and that of the
            // cancellation in double-double. From them those of the matrix: w[0] of q0, w[1] of q1, w[2] of q01 (PROVENANCE.md, "Spread")
            let norm = |x: &[Dw; 2]| x[0].hi.abs() + x[1].hi.abs();
            let ends_at = |o: &[f64; 2]| {
                let by = |o: f64, x| if easy { 1e-15 * norm(x) } else { 1e-15 * o.abs() + 1e-29 * norm(x) };
                [by(o[0], &fr.d), by(o[1], &fr.n)]
            };
            let mut w = [0.0f64; 3];
            for (o, l) in s.own[base..].iter().filter(|o| o.1 > 0.0) {
                stop.spend(1)?;
                let u = ends_at(o);
                w[0] += 4.0 * (2.0 * o[0].abs() + u[0]) * u[0] / l;
                w[1] += 4.0 * (2.0 * o[1].abs() + u[1]) * u[1] / l;
                w[2] += 4.0 * (o[0].abs() * u[1] + (o[1].abs() + u[1]) * u[0]) / l;
            }
            let many = 1e-16 * ends.len() as f64;
            let w = [w[0] / q0 + many, if q1 > 0.0 { w[1] / q1 + many } else { 0.0 }, w[2] * (1.0 + 1e-1 * ends.len() as f64)];
            let clear = w[0] < 0.01 && w[1] < 0.01 && det > 0.5;
            for (k, &b) in ends.iter().enumerate() {
                stop.spend(1)?;
                let (o, l) = s.own[base + k];
                let (mut c, mut far) = ([0.0; 2], [0.0; 2]);
                if l > 0.0 {
                    let a = o[0] / l / q0;
                    let b = if q1 > 0.0 { o[1] / l / q1 } else { 0.0 };
                    c = [(a - r0 * b) / det / l, (b - r1 * a) / det / l];
                    let u = ends_at(&o);
                    let (da, db) = (u[0] / l / q0 + a.abs() * w[0], if q1 > 0.0 { u[1] / l / q1 + b.abs() * w[1] } else { 0.0 });
                    let (d0, d1) = (w[2] / q0 + r0.abs() * w[0], if q1 > 0.0 { w[2] / q1 + r1.abs() * w[1] } else { 0.0 });
                    let by = |x: f64| if clear { 3.0 * x / l } else { f64::INFINITY };
                    far = [by(da + d0 * (b.abs() + db) + r0.abs() * db), by(db + d1 * (a.abs() + da) + r1.abs() * da)];
                }
                s.vague.push(far);
                s.arms.push(Arm { to: b, e: [0.0; 2], c });
            }
            s.frame.push(fr);
        }
        s.sound &= most <= SPREAD * least;
        for v in 0..n {
            stop.spend(EACH)?;
            for a in &mut s.arms[at[v]..at[v + 1]] {
                stop.spend(1)?;
                if a.c != [0.0; 2] {
                    let e = edge(&xy[v], &xy[a.to as usize]);
                    let t = &s.frame[a.to as usize];
                    a.e = [dot(&e, &t.d).hi, dot(&e, &t.n).hi];
                }
            }
        }
        Ok(s)
    }

    /// Gradients known beforehand: for each data point and column, d/dx and d/dy. For coincident points, those of the first are used.
    pub fn with_gradients(&self, g: &[f64]) -> Result<Gradients, Error> {
        let nv = self.d.nv;
        if g.len() / 2 / nv != self.d.vertex.len() || g.len() % (2 * nv) != 0 {
            return Err(Error::Length);
        }
        let (u, k, lift) = (self.d.frame.map_or([1.0; 2], |f| f.1), self.shift2(), self.lift());
        let mut r = Vec::with_capacity(self.d.first.len() * nv);
        for &i in &self.d.first {
            for c in 0..nv {
                let j = 2 * (i as usize * nv + c);
                r.push(std::array::from_fn(|x| dd(scale2(g[j + x] * u[x], lift[c] - k))));
            }
        }
        Ok(Gradients { g: r, sweeps: 0, converged: true })
    }

    /// d/dx and d/dy for each data point and column.
    pub fn gradient_values(&self, g: &Gradients) -> Vec<f64> {
        let (nv, u, k, lift) = (self.d.nv, self.d.frame.map_or([1.0; 2], |f| f.1), self.shift2(), self.lift());
        let mut r = Vec::with_capacity(2 * nv * self.d.vertex.len());
        for &v in &self.d.vertex {
            for c in 0..nv {
                let t = g.g.get(v as usize * nv + c).copied().unwrap_or([dd(f64::NAN); 2]);
                r.extend((0..2).map(|x| scale2(t[x].hi, k - lift[c]) / u[x]));
            }
        }
        r
    }

    /// The power of two for the coordinates in this file: that of the triangulation, or, when the exponents are too far apart for that to
    /// keep the small ones, one that puts the largest near 2^480.
    fn shift2(&self) -> i32 {
        let sp = &self.m.space;
        if sp.wide { sp.shift + 480 } else { sp.shift }
    }

    /// The power of two for the values of each column: 0, unless the values are extreme, or the coordinates are so far apart that a slope
    /// times a distance could overflow.
    fn lift(&self) -> Vec<i32> {
        let wide = self.m.space.wide;
        self.d.top.iter().map(|&big| {
            if big == 0.0 || !wide && (1e-180..=1e180).contains(&big) {
                return 0;
            }
            let e = if big < 1e-290 { (big * 2f64.powi(200)).log2() - 200.0 } else { big.log2() };
            (if wide { -400 } else { 0 }) - e as i32
        }).collect()
    }

    fn place2(&self, v: u32) -> [f64; 2] {
        let sp = &self.m.space;
        if sp.wide { sp.o[v as usize].map(|x| scale2(x, self.shift2())) } else { sp.s[v as usize] }
    }

    /// The Clough-Tocher interpolant at the queries, nv values each; NaN at a query with a NaN coordinate.
    pub fn cubic(&self, g: &Gradients, queries: &[[f64; 2]], outside: &Outside, stop: Stop) -> Result<Vec<f64>, Error> {
        let nv = self.d.nv;
        if g.g.len() != self.d.val.len() {
            return Err(Error::Length);
        }
        let lift = self.lift();
        let at = |v: u32, c: usize| (scale2(self.d.val[v as usize * nv + c], lift[c]), g.g[v as usize * nv + c]);
        let edge = |a: u32, b: u32| edge(&self.place2(a), &self.place2(b));
        self.each(queries, outside, &Meter::new(stop), |p, _, out| {
            match p {
                Place::Edge(_, a, b, t) => {
                    // the cubic of the edge: the same from both sides
                    let (e, s) = (edge(a, b), 1.0 - t);
                    for c in 0..nv {
                        let ((f, df), (h, dh)) = (at(a, c), at(b, c));
                        let (d, d1, d2) = (h - f, dot(&e, &df).hi, dot(&e, &dh).hi);
                        out.push(scale2(f + t * (t * (3.0 - 2.0 * t) * d + s * (s * d1 - t * d2)), -lift[c]));
                    }
                }
                Place::Cell(t, w) | Place::Rim(t, w) => {
                    let v = self.m.v[t];
                    let k = self.directions(t)?;
                    let e = [edge(v[0], v[1]), edge(v[1], v[2]), edge(v[2], v[0])];
                    for c in 0..nv {
                        let ([(f1, g1), (f2, g2), (f3, g3)], base) = (v.map(|x| at(x, c)), at(v[0], c).0);
                        let s = |i: usize, g: &[Dw; 2]| dot(&e[i], g).hi;
                        let d = [s(0, &g1), -s(2, &g1), s(1, &g2), -s(0, &g2), s(2, &g3), -s(1, &g3)];
                        out.push(scale2(base + element([f1 - base, f2 - base, f3 - base], [f2 - f3, f3 - f1, f1 - f2], d, k, w), -lift[c]));
                    }
                }
                _ => self.flat(&p, out),
            }
            Ok(())
        })
    }

    /// For each side of the cell, SciPy's g: the direction across it, towards the centroid of the cell on the other side, along which
    /// the derivative is linear on the side. SciPy computes the neighbour's centroid and then
    /// g = (2 c_b + c_a - 1) / (2 - 3 c_b - 3 c_a) from its barycentric coordinates c. With p those of the neighbour's far vertex,
    /// c = (1 + p)/3 at the two shared vertices, so g = (2 p_b + p_a) / (3 (p_k - 1)), where p_k < 0: no cancellation in the denominator.
    fn directions(&self, c: usize) -> Result<[f64; 3], Error> {
        let mut g = [-0.5; 3];
        for (k, g) in g.iter_mut().enumerate() {
            let p = self.m.nbr[c][k];
            let n = (p >> 2) as usize;
            if n < self.m.finite {
                let far = self.m.space.point(self.m.v[n][(p & 3) as usize]);
                let w = self.m.space.weights(&self.m.v[c], &far);
                *g = (2.0 * w[(k + 2) % 3] + w[(k + 1) % 3]) / (3.0 * (w[k] - 1.0));
                if !g.is_finite() {
                    *g = self.m.space.lean(&self.m.v[c], &far, k);
                }
            }
        }
        Ok(g)
    }
}

/// The frame of a vertex whose edges are far from being in one line, in f64: then E.n has no cancellation worth mentioning (less than one
/// digit), and its rounding is that of any product. False: not such a vertex, nothing done.
fn fat(es: &[([Dw; 2], f64)], short: (f64, usize), fr: &mut Frame, own: &mut Vec<([f64; 2], f64)>) -> bool {
    if !(1e-100..1e100).contains(&short.0) {
        return false;
    }
    let e = &es[short.1].0;
    let d = [e[0].hi / short.0, e[1].hi / short.0];
    let (mut a, mut b) = (0.0, 0.0);
    for (e, l) in es.iter().filter(|e| e.1 > 0.0) {
        let (p, t) = (e[0].hi * d[0] + e[1].hi * d[1], d[0] * e[1].hi - d[1] * e[0].hi);
        a += p * t / (l * l * l);
        b += p * p / (l * l * l);
    }
    let k = -a / b;
    let n = [k * d[0] - d[1], k * d[1] + d[0]];
    let base = own.len();
    let mut wide = 0.0f64;
    for (e, l) in es {
        let o = if *l > 0.0 { [(e[0].hi * d[0] + e[1].hi * d[1]) / l, (e[0].hi * n[0] + e[1].hi * n[1]) / l] } else { [0.0; 2] };
        wide = wide.max(o[1].abs());
        own.push((o, *l));
    }
    if wide > 0.1 * (1.0 + k.abs()) {
        *fr = Frame { d: d.map(dd), n: n.map(dd) };
        return true;
    }
    own.truncate(base);
    false
}

/// The iteration for one column: gradients, sweeps, converged.
///
/// Sweeps run in f64. Then the residual of the sum is computed in double-double from the data; if it isn't small enough, or if rounding
/// keeps the sweeps from ending, they go on with the correction as the unknown, which is the same iteration, with the rounding undone.
#[allow(clippy::too_many_arguments)]
fn solve(s: &System, xy: &[[f64; 2]], at: &[usize], f: &[f64], tol: f64, floor: f64, maxiter: usize, stop: &Meter) -> Result<(Vec<[Dw; 2]>, usize, bool), Error> {
    let n = f.len();
    let mut g = vec![[Dw::ZERO; 2]; n];
    // the right-hand sides, multiplied by the inverses of the local matrices
    let mut b = vec![[0.0f64; 2]; n];
    for v in 0..n {
        for arms in s.arms[at[v]..at[v + 1]].chunks(PIECE) {
            stop.spend(EACH + arms.len())?;
            for a in arms.iter().filter(|a| a.c != [0.0; 2]) {
                let t = 6.0 * (f[a.to as usize] - f[v]);
                b[v] = [b[v][0] + t * a.c[0], b[v][1] + t * a.c[1]];
            }
        }
    }
    stop.ask()?;
    let plain: Vec<[f64; 4]> = s.frame.iter().map(|t| [t.d[0].hi, t.d[1].hi, t.n[0].hi, t.n[1].hi]).collect();
    let mut x = vec![[0.0f64; 2]; n];
    let mut sweeps = 0;
    while sweeps < maxiter {
        let mut met = false;
        let mut last = [f64::INFINITY; 3];
        while !met && sweeps < maxiter {
            sweeps += 1;
            let mut err = 0.0f64;
            for v in 0..n {
                let mut t = b[v];
                for arms in s.arms[at[v]..at[v + 1]].chunks(PIECE) {
                    stop.spend(EACH + arms.len())?;
                    for a in arms {
                        let y = &x[a.to as usize];
                        let z = 2.0 * (a.e[0] * y[0] + a.e[1] * y[1]);
                        t = [t[0] - z * a.c[0], t[1] - z * a.c[1]];
                    }
                }
                let old = std::mem::replace(&mut x[v], t);
                let p = &plain[v];
                let to = |x: [f64; 2]| [x[0] * p[0] + x[1] * p[2], x[0] * p[1] + x[1] * p[3]];
                let (new, step) = (to(t), to([t[0] - old[0], t[1] - old[1]]));
                let size = (new[0] + g[v][0].hi).abs().max((new[1] + g[v][1].hi).abs()).max(floor);
                let step = step[0].abs().max(step[1].abs());
                let change = if step == 0.0 { 0.0 } else { step / size };
                // (a NaN, from an overflow, must not pass for convergence)
                err = if change <= err { err } else if change.is_nan() { f64::INFINITY } else { change };
            }
            met = err < tol || err == 0.0;
            // no progress in three sweeps: rounding, or slow convergence; a new residual tells
            if err.is_infinite() || err > 0.5 * last[0] {
                break;
            }
            last = [last[1], last[2], err];
        }
        for v in 0..n {
            stop.spend(1)?;
            let (t, y) = (&s.frame[v], x[v].map(dd));
            g[v] = std::array::from_fn(|k| g[v][k].add(t.d[k].mul(y[0])).add(t.n[k].mul(y[1])));
            x[v] = [0.0; 2];
        }
        let small = residual(s, xy, at, f, &g, 4.0 * tol, floor, &mut b, met, stop)?;
        if met && small {
            return Ok((g, sweeps, s.sound));
        }
        if b.iter().any(|b| !(b[0].is_finite() && b[1].is_finite())) {
            break;
        }
    }
    Ok((g, sweeps, false))
}

/// b = what a step of Jacobi's method would add to g, from t = 6 df - 4 E.g - 2 E.g' for each edge. Is its slope along every edge, with the
/// error bound of the computation, at most tol times the largest slope at the vertex (or the floor), and is it small as a vector?
#[allow(clippy::too_many_arguments)]
fn residual(s: &System, xy: &[[f64; 2]], at: &[usize], f: &[f64], g: &[[Dw; 2]], tol: f64, floor: f64, b: &mut [[f64; 2]], quick: bool, stop: &Meter) -> Result<bool, Error> {
    // most vertices pass in f64 (`quick`); if one doesn't in double-double either, or if the sweeps go on anyway, all residuals are needed in
    // double-double: those in f64 are mostly rounding by then, and a correction computed from them never gets small
    for all in if quick { &[false, true][..] } else { &[true] } {
        let all = *all;
        let mut ok = true;
        for v in 0..f.len() {
            stop.spend(EACH)?;
            ok &= !all && step(s, xy, at, f, g, tol, floor, v, &mut b[v], false, stop)? || step(s, xy, at, f, g, tol, floor, v, &mut b[v], true, stop)?;
            if !(ok || all) {
                break;
            }
        }
        if ok {
            return Ok(true);
        }
    }
    Ok(false)
}

/// The part of `residual` for one vertex; t in f64 or in double-double.
#[allow(clippy::too_many_arguments)]
fn step(s: &System, xy: &[[f64; 2]], at: &[usize], f: &[f64], g: &[[Dw; 2]], tol: f64, floor: f64, v: usize, b: &mut [f64; 2], fine: bool, stop: &Meter) -> Result<bool, Error> {
    let (mut r, mut e, mut steep) = ([0.0f64; 2], [0.0f64; 2], floor);
    let arms = at[v]..at[v + 1];
    // `fine`: the local system in the frame d, n, matrix (q0 q01; q01 q1) in f64, right-hand side in double-double, both times the shortest
    // length. The terms of the right-hand side cancel; the errors of the matrix then count relative to the result only.
    let (mut unit, mut across) = (f64::INFINITY, false);
    let (mut q, mut sum, mut off) = ([0.0f64; 3], [Dw::ZERO; 2], [0.0f64; 2]);
    let mut dq = [0.0f64; 2];
    if fine {
        unit = s.own[arms.clone()].iter().filter(|o| o.1 > 0.0).fold(unit, |u, o| u.min(o.1));
    }
    for ((a, o), u) in s.arms[arms.clone()].iter().zip(&s.own[arms.clone()]).zip(&s.vague[arms.clone()]) {
        if a.c == [0.0; 2] {
            continue;
        }
        let w = a.to as usize;
        let slope;
        stop.spend(1)?;
        if fine {
            let d = edge(&xy[v], &xy[w]);
            let df = apart(f[w], f[v]);
            let (y, z) = (dot(&d, &g[v]), dot(&d, &g[w]));
            let t = dd(6.0).mul(df).add(dd(-4.0).mul(y)).add(dd(-2.0).mul(z));
            let size = 6.0 * df.hi.abs() + (0..2).map(|k| d[k].hi.abs() * (4.0 * g[v][k].hi.abs() + 2.0 * g[w][k].hi.abs())).sum::<f64>();
            // (E.x / |E|) (t / |E|) (unit / |E|) for x = d, n, and the rounding; E scaled to a length of about 1 first
            let up = scale2(1.0, -(o.1.log2().floor() as i32));
            let by = |x: Dw| scaled(x, up);
            let (d, size) = (d.map(by), size * up);
            let l = dot(&d, &d).sqrt();
            let mut ps = [0.0; 2];
            let (t, w) = (by(t).div(l), dd(unit * up).div(l));
            for (k, x) in [&s.frame[v].d, &s.frame[v].n].into_iter().enumerate() {
                let p = dot(&d, x).div(l);
                sum[k] = sum[k].add(p.mul(t).mul(w));
                // (the products in E.x can be much larger than E.x: thin cells)
                let dp = 1e-29 * (d[0].hi * x[0].hi).abs().max((d[1].hi * x[1].hi).abs()) / l.hi;
                off[k] += (1e-29 * (p.hi.abs() + dp) * (size / l.hi) + dp * t.hi.abs()) * w.hi;
                q[k] += 4.0 * p.hi * p.hi * w.hi;
                dq[k] += 4.0 * (2.0 * p.hi.abs() + dp) * dp * w.hi;
                ps[k] = p.hi;
            }
            across |= a.c[1] != 0.0;
            q[2] += 4.0 * ps[0] * ps[1] * w.hi;
            slope = df.hi.abs().max(y.hi.abs()).max(z.hi.abs());
        } else {
            let (d0, d1, df) = (xy[w][0] - xy[v][0], xy[w][1] - xy[v][1], f[w] - f[v]);
            let (y0, y1, z0, z1) = (d0 * g[v][0].hi, d1 * g[v][1].hi, d0 * g[w][0].hi, d1 * g[w][1].hi);
            let t = 6.0 * df - 4.0 * (y0 + y1) - 2.0 * (z0 + z1);
            // (of t; and of the products and the sums; `vague` has that of the factors c)
            let far = 1e-15 * (6.0 * df.abs() + 4.0 * (y0.abs() + y1.abs()) + 2.0 * (z0.abs() + z1.abs())) + 1e-14 * t.abs();
            for k in 0..2 {
                r[k] += t * a.c[k];
                e[k] += far * a.c[k].abs() + t.abs() * u[k];
            }
            slope = df.abs().max((y0 + y1).abs()).max((z0 + z1).abs());
        }
        // (the slopes of the data and of both gradients along the edge)
        steep = steep.max(slope / o.1);
    }
    if fine {
        // (`across`: whether the vertex has a component across its edges, see `system`)
        let one = |k: usize| if q[k] > 0.0 && (k == 0 || across) { [sum[k].hi / q[k], off[k] / q[k], q[2] / q[k]] } else { [0.0; 3] };
        let (x, y) = (one(0), one(1));
        let det = 1.0 - x[2] * y[2];
        // the relative error of the matrix: beyond 1/10 nothing is known
        let rel = 1e-14 + 8.0 * (dq[0] / q[0]).max(if across { dq[1] / q[1] } else { 0.0 });
        let rel = if rel < 0.1 && det > 0.5 { rel } else { f64::INFINITY };
        for (k, x, y) in [(0, x, y), (1, y, x)] {
            r[k] = (x[0] - x[2] * y[0]) / det;
            e[k] = (x[1] + x[2].abs() * y[1] + rel * (x[0].abs() + (x[2] * y[0]).abs() + f64::MIN_POSITIVE)) / det;
        }
    }
    *b = r;
    // the components of the change, with the error bound, against the size of the gradient (as in the sweeps' stopping rule)
    let t = &s.frame[v];
    let size = g[v][0].hi.abs().max(g[v][1].hi.abs()).max(floor);
    let whole = (0..2).all(|k| {
        let (d, n) = (t.d[k].hi, t.n[k].hi);
        (r[0] * d + r[1] * n).abs() + (e[0] * d).abs() + (e[1] * n).abs() <= COMPONENT * tol * size
    });
    Ok(whole && s.own[arms].iter().all(|(o, _)| {
        let slope = (o[0] * r[0] + o[1] * r[1]).abs() + (o[0] * e[0]).abs() + (o[1] * e[1]).abs();
        slope <= tol * steep
    }))
}

/// The Clough-Tocher cubic at barycentric coordinates w, from values f and derivatives along the sides
/// d = [12, 13, 23, 21, 31, 32]. fall: f2 - f3, f3 - f1, f1 - f2, given apart because the g may be large (for a needle's short side
/// they are of the order of its length over its width) and the rounding of f must not be multiplied by them. In Bernstein-Bezier form on the three triangles around the centroid (vertex 4).
fn element(f: [f64; 3], fall: [f64; 3], d: [f64; 6], g: [f64; 3], w: [f64; 3]) -> f64 {
    let [c3000, c0300, c0030] = f;
    let (c2100, c2010) = (c3000 + d[0] / 3.0, c3000 + d[1] / 3.0);
    let (c0210, c1200) = (c0300 + d[2] / 3.0, c0300 + d[3] / 3.0);
    let (c1020, c0120) = (c0030 + d[4] / 3.0, c0030 + d[5] / 3.0);
    let c2001 = (c2100 + c2010 + c3000) / 3.0;
    let c0201 = (c1200 + c0300 + c0210) / 3.0;
    let c0021 = (c1020 + c0120 + c0030) / 3.0;
    let c0111 = (g[0] * (2.0 * fall[0] + (d[2] - d[5])) + (-c0300 + 2.0 * c0210 - c0120 + c0021 + c0201)) / 2.0;
    let c1011 = (g[1] * (2.0 * fall[1] + (d[4] - d[1])) + (-c0030 + 2.0 * c1020 - c2010 + c2001 + c0021)) / 2.0;
    let c1101 = (g[2] * (2.0 * fall[2] + (d[0] - d[3])) + (-c3000 + 2.0 * c2100 - c1200 + c2001 + c0201)) / 2.0;
    let c1002 = (c1101 + c1011 + c2001) / 3.0;
    let c0102 = (c1101 + c0111 + c0201) / 3.0;
    let c0012 = (c1011 + c0111 + c0021) / 3.0;
    let c0003 = (c1002 + c0102 + c0012) / 3.0;
    let least = w[0].min(w[1]).min(w[2]);
    let [b1, b2, b3] = w.map(|x| x - least);
    let b4 = 3.0 * least;
    b1 * b1 * (b1 * c3000 + 3.0 * (b2 * c2100 + b3 * c2010 + b4 * c2001))
        + b2 * b2 * (b2 * c0300 + 3.0 * (b1 * c1200 + b3 * c0210 + b4 * c0201))
        + b3 * b3 * (b3 * c0030 + 3.0 * (b1 * c1020 + b2 * c0120 + b4 * c0021))
        + b4 * b4 * (b4 * c0003 + 3.0 * (b1 * c1002 + b2 * c0102 + b3 * c0012))
        + 6.0 * b4 * (b1 * b2 * c1101 + b1 * b3 * c1011 + b2 * b3 * c0111)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::big::{integer, Big};
    use crate::Options;

    /// Numbers with P binary places, exact sums, products and quotients rounded down.
    const P: u32 = 3000;
    fn fx(x: f64) -> Big {
        integer(x, -(P as i32))
    }
    fn times(a: &Big, b: &Big) -> Big {
        a.mul(b).div(&Big::new(1, P))
    }
    fn over(a: &Big, b: &Big) -> Big {
        a.shl(P).div(b)
    }
    fn size(a: &Big) -> Big {
        if a.sign() < 0 { a.neg() } else { a.clone() }
    }
    fn larger(a: Big, b: Big) -> Big {
        if a.sub(&b).sign() < 0 { b } else { a }
    }
    /// Newton's iteration from above.
    fn root(a: &Big) -> Big {
        let mut x = Big::new(1, (a.bits() as u32 + P) / 2 + 1);
        loop {
            let y = x.add(&over(a, &x)).div(&Big::new(2, 0));
            if y.sub(&x).sign() >= 0 {
                return x;
            }
            x = y;
        }
    }

    /// The criterion of SPEC.md, section 6, on the exact step J of Jacobi's method from the gradients returned: the largest slope of J along an
    /// edge, over 4 tol times the largest slope at the vertex.
    fn judge(f: &Interp<2, 3>, g: &Gradients, tol: f64) -> f64 {
        let (n, lift) = (f.d.first.len(), f.lift()[0]);
        let val: Vec<f64> = f.d.val.iter().map(|&x| scale2(x, lift)).collect();
        let (lo, hi) = val.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), &x| (a.min(x), b.max(x)));
        let unit = scale2(1.0, lift - f.shift2());
        let floor = unit.min((hi - lo) / scale2(f.diam, f.shift2() - f.m.space.shift));
        let xy: Vec<[Big; 2]> = (0..n).map(|v| f.place2(v as u32).map(fx)).collect();
        let grad: Vec<[Big; 2]> = g.g.iter().map(|g| [0, 1].map(|x| fx(g[x].hi).add(&fx(g[x].lo)))).collect();
        let dot = |a: &[Big; 2], b: &[Big; 2]| times(&a[0], &b[0]).add(&times(&a[1], &b[1]));
        let mut worst = 0.0f64;
        for i in 0..n {
            let mut next: Vec<usize> = f.m.v[..f.m.finite].iter().filter(|c| c.contains(&(i as u32))).flatten().map(|&v| v as usize).filter(|&v| v != i).collect();
            next.sort_unstable();
            next.dedup();
            let (mut a, mut r, mut s, mut ways) = (vec![Big::zero(); 3], vec![Big::zero(); 2], fx(floor), Vec::new());
            for j in next {
                let e = [xy[j][0].sub(&xy[i][0]), xy[j][1].sub(&xy[i][1])];
                let l = root(&dot(&e, &e));
                let d = e.map(|x| over(&x, &l));
                let (df, y, z) = (over(&fx(val[j]).sub(&fx(val[i])), &l), dot(&d, &grad[i]), dot(&d, &grad[j]));
                let k = |k: i64, x: &Big| x.mul(&Big::new(k, 0));
                let t = k(6, &df).sub(&k(4, &y)).sub(&k(2, &z));
                for (a, (x, y)) in a.iter_mut().zip([(0, 0), (0, 1), (1, 1)]) {
                    *a = a.add(&over(&k(4, &times(&d[x], &d[y])), &l));
                }
                for (r, d) in r.iter_mut().zip(&d) {
                    *r = r.add(&over(&times(&t, d), &l));
                }
                s = larger(larger(s, size(&df)), larger(size(&y), size(&z)));
                ways.push(d);
            }
            let det = times(&a[0], &a[2]).sub(&times(&a[1], &a[1]));
            let step = [times(&a[2], &r[0]).sub(&times(&a[1], &r[1])), times(&a[0], &r[1]).sub(&times(&a[1], &r[0]))].map(|x| over(&x, &det));
            for d in &ways {
                worst = worst.max(crate::big::ratio(&size(&dot(d, &step)), &s) / (4.0 * tol));
            }
        }
        worst
    }

    #[test]
    fn converged_means_what_the_specification_says() {
        spread_sets(20);
    }

    #[test]
    #[ignore = "half a minute: the same with 300 sets of each kind"]
    fn converged_means_what_the_specification_says_300() {
        spread_sets(300);
    }

    fn spread_sets(sets: i32) {
        // small sets of whole numbers times powers of ten, spread over more and more decades (as in the outside check of round 4)
        let mut s = 5u64;
        let mut u = |n: i64| {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            ((s ^ (s >> 33)) >> 20) as i64 % n
        };
        let mut yes = Vec::new();
        for wide in [5, 10, 15, 25, 35, 45, 60, 80, 120] {
            let (mut converged, mut broken) = (0, 0);
            for _ in 0..sets {
                let (n, both) = (3 + u(4) as usize, u(2) == 0);
                let mut p = Vec::new();
                for _ in 0..n {
                    let k = [u(2 * wide + 1) - wide, u(2 * wide + 1) - wide];
                    p.push([0, 1].map(|x| (u(19) - 9) as f64 * 10f64.powi(k[if both { x } else { 0 }] as i32)));
                }
                let v: Vec<f64> = (0..n).map(|_| (u(19) - 9) as f64).collect();
                let Ok(f) = Interp::<2, 3>::new(&p, &v, 1, &Options::default(), &|| false) else { continue };
                let g = f.gradients(1e-6, 400, &|| false).unwrap();
                if g.converged {
                    converged += 1;
                    broken += (judge(&f, &g, 1e-6) > 1.01) as i32;
                }
            }
            yes.push((wide, converged, broken));
        }
        assert!(yes.iter().all(|y| y.2 == 0) && 6 * yes[0].1 > 5 * sets && 6 * yes[1].1 > 5 * sets, "decades each way, converged, criterion broken: {yes:?}");
    }

    #[test]
    fn converged_beside_short_edges_in_one_line() {
        long_and_short(4);
    }

    #[test]
    #[ignore = "a minute: the same with 60 sets of each kind"]
    fn converged_beside_short_edges_in_one_line_60() {
        long_and_short(60);
    }

    fn long_and_short(sets: i32) {
        // short edges nearly in one line that isn't an axis, and a few points far away: the short edges make the local system sensitive, and
        // the version of round 4 called hundreds of these converged with a step far too large
        let mut s = 991u64;
        let mut u = || {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            ((s ^ (s >> 33)) >> 11) as f64 / (1u64 << 53) as f64
        };
        let mut yes = Vec::new();
        for tol in [1e-6, 1e-9, 1e-12, 1e-14] {
            for far in [2, 6, 10, 12, 17, 24] {
                let (mut converged, mut broken, mut worst) = (0, 0, 0.0f64);
                for _ in 0..sets {
                    let (a, th) = (6.3 * u(), 10f64.powf(-18.0 * u()));
                    let mut p = Vec::new();
                    for _ in 0..3 + (u() * 4.0) as usize {
                        let (x, y) = (u() * 4.0, th * u());
                        p.push([x * a.cos() - y * a.sin(), x * a.sin() + y * a.cos()]);
                    }
                    let big = 10f64.powi(far);
                    for _ in 0..1 + (u() * 3.0) as usize {
                        p.push([big * (u() - 0.5), big * (u() - 0.5)]);
                    }
                    let v: Vec<f64> = p.iter().map(|_| u() - 0.5).collect();
                    let Ok(f) = Interp::<2, 3>::new(&p, &v, 1, &Options::default(), &|| false) else { continue };
                    let g = f.gradients(tol, 400, &|| false).unwrap();
                    if g.converged {
                        converged += 1;
                        let j = judge(&f, &g, tol);
                        worst = worst.max(j);
                        broken += (j > 1.01) as i32;
                    }
                }
                yes.push((tol, far, converged, broken, worst));
            }
        }
        assert!(yes.iter().all(|y| y.3 == 0 && (y.1 > 12 || 6 * y.2 > 5 * sets)), "tolerance, size, converged, criterion broken, by how much: {yes:?}");
    }
}
