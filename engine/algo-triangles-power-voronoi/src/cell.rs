//! One cell: the intersection of half-planes in angular order, and its measures.

use crate::geo::{Geo, Row};
use crate::num::{abs_big, ldexp, round_ratio, sgn_big, Ball};
use crate::poll::{units, Poll};
use crate::Error;
use sagebrush_bigint::{BigInt, BigRational};

/// The window: point numbers counterclockwise and strictly convex; label[p - first] is the input's side starting at p.
pub(crate) struct Win {
    pub pts: Vec<u32>,
    pub label: Vec<usize>,
    pub first: usize,
}

#[derive(Default)]
pub(crate) struct Work {
    site_rows: Vec<Row>,
    win_rows: Vec<Row>,
    first: Vec<bool>,
    lines: Vec<Row>,
    chain: Vec<Row>,
    /// the lines of the cell; vertex k lies on lines k - 1 and k
    pub poly: Vec<Row>,
}

impl Work {
    /// Intersect the half-planes in `self.lines`: directions strictly increasing over less than one turn, each less than
    /// half a turn after the one before.  Leaves the irredundant lines in `poly`; false when there is no interior.
    /// (Proof in SPEC.md, section 5.)
    fn intersect(&mut self, g: &Geo, i: usize, poll: &mut Poll) -> Result<bool, Error> {
        let d = &mut self.chain;
        d.clear();
        self.poly.clear();
        let mut h = 0; // the chain is d[h..]
        let mut bounded = false;
        for l in &self.lines {
            poll.tick(g)?;
            if d.len() == h {
                d.push(*l);
                continue;
            }
            let back = d.len() - 1;
            if bounded && g.det(i, &d[back], &d[h], l) >= 0 {
                continue; // the last vertex is inside: l is redundant
            }
            let wide = g.cross(i, &d[h], l) <= 0;
            while d.len() - h >= 2 && g.det(i, &d[d.len() - 2], &d[d.len() - 1], l) <= 0 {
                d.pop();
                poll.tick(g)?;
            }
            if wide {
                if d.len() - h < 2 {
                    return Ok(false);
                }
                while d.len() - h >= 2 && g.det(i, &d[h], &d[h + 1], l) <= 0 {
                    h += 1;
                    poll.tick(g)?;
                }
            }
            d.push(*l);
            if !bounded && d.len() - h >= 3 {
                bounded = g.cross(i, l, &d[h]) > 0;
            }
        }
        self.poly.extend_from_slice(&d[h..]);
        Ok(true)
    }

    fn load_sites(&mut self, g: &Geo, i: usize, nb: &[u32]) {
        self.site_rows.clear();
        self.site_rows.extend(nb.iter().map(|&j| g.row(i, j as usize)));
    }

    /// Has the cell of i in the whole plane interior points?  `nb` counterclockwise, starting after infinity if there.
    pub(crate) fn plane_cell(&mut self, g: &Geo, i: usize, nb: &[u32], poll: &mut Poll) -> Result<bool, Error> {
        self.load_sites(g, i, nb);
        self.lines.clear();
        self.lines.extend_from_slice(&self.site_rows);
        self.intersect(g, i, poll)
    }

    /// The cell of i in the window.  `inside`: all its vertices in the plane are known to lie inside the window.
    pub(crate) fn window_cell(&mut self, g: &Geo, i: usize, nb: &[u32], win: &Win, inside: bool, poll: &mut Poll) -> Result<bool, Error> {
        if inside {
            if !self.plane_cell(g, i, nb, poll)? {
                return Ok(false);
            }
        } else {
            self.load_sites(g, i, nb);
            let m = win.pts.len();
            self.win_rows.clear();
            for k in 0..m {
                poll.tick(g)?;
                self.win_rows.push(g.side(i, win.pts[k] as usize, win.pts[(k + 1) % m] as usize));
            }
            self.merge(g, i, poll)?;
            if !self.intersect(g, i, poll)? {
                return Ok(false);
            }
        }
        if self.poly.len() < 3 {
            return Err(Error::Internal("an unbounded cell"));
        }
        // start at the lexicographically smallest vertex: where the outward normal passes the direction (-1, 0)
        let up = |r: &Row| {
            let (a, b) = g.normal_signs(i, r);
            b > 0 || (b == 0 && a < 0)
        };
        let k = self.poly.len();
        let mut prev = up(&self.poly[k - 1]);
        for j in 0..k {
            let cur = up(&self.poly[j]);
            if prev && !cur {
                self.poly.rotate_left(j);
                return Ok(true);
            }
            prev = cur;
        }
        Err(Error::Internal("a cell without a leftmost vertex"))
    }

    /// Merge the window's lines and the sites' lines by direction, starting at the window's first line.
    fn merge(&mut self, g: &Geo, i: usize, poll: &mut Poll) -> Result<(), Error> {
        let (s, w) = (&mut self.site_rows, &self.win_rows);
        let base = w[0];
        // direction in [0, pi) after the base?
        let half = |r: &Row| {
            let c = g.cross(i, &base, r);
            c > 0 || (c == 0 && g.normal_signs(i, &base) == g.normal_signs(i, r))
        };
        let k = s.len();
        self.first.clear();
        for r in s.iter() {
            poll.tick(g)?;
            self.first.push(half(r));
        }
        for j in 0..k {
            poll.tick(g)?;
            let p = (j + k - 1) % k;
            let down = match (self.first[p], self.first[j]) {
                (false, true) => true,
                (true, false) => false,
                _ => k > 1 && g.cross(i, &s[p], &s[j]) < 0,
            };
            if down {
                s.rotate_left(j);
                self.first.rotate_left(j);
                break;
            }
        }
        self.lines.clear();
        let (mut a, mut b) = (0, 0);
        while a < w.len() || b < k {
            poll.tick(g)?;
            if b == k {
                self.lines.push(w[a]);
                a += 1;
                continue;
            }
            if a == w.len() {
                self.lines.push(s[b]);
                b += 1;
                continue;
            }
            let c = match (half(&w[a]), self.first[b]) {
                (true, false) => 1,
                (false, true) => -1,
                _ => g.cross(i, &w[a], &s[b]),
            };
            if c > 0 {
                self.lines.push(w[a]);
                a += 1;
            } else if c < 0 {
                self.lines.push(s[b]);
                b += 1;
            } else {
                // one direction: keep the tighter line, the window's when they are equal
                let (sa, sb) = g.normal_signs(i, &w[a]);
                let t = if sa != 0 { g.minor_c(i, &s[b], &w[a], true) * sa } else { g.minor_c(i, &s[b], &w[a], false) * sb };
                self.lines.push(if t > 0 { s[b] } else { w[a] });
                a += 1;
                b += 1;
            }
        }
        Ok(())
    }
}

/// Numbers of one cell in f64 mode.
pub(crate) struct Measure {
    pub area: f64,
    pub centroid: [f64; 2],
    pub moment: f64,
}

pub(crate) struct Scale {
    /// the real number is integer 2^e
    pub e: i64,
    /// the approximations in Geo are integer 2^(e + k)
    pub k: i64,
    /// the largest |coordinate| of the window in Geo, and the bits of the largest one as an integer (for f64 results only)
    pub max: f64,
    pub bits: i64,
}

const R60: f64 = 8.673617379884035e-19; // 2^-60
const R99: f64 = 1.5777218104420236e-30; // 2^-99

/// Vertices and measures in f64, everything rounded from double-word numbers whose radius decides, else from big integers.
pub(crate) fn measure(
    g: &Geo,
    i: usize,
    poly: &[Row],
    sc: &Scale,
    out: &mut Vec<[f64; 2]>,
    balls: &mut Vec<[Ball; 2]>,
    slow: &mut u64,
    poll: &mut Poll,
) -> Result<Measure, Error> {
    balls.clear();
    let start = out.len();
    let m = poly.len();
    if g.exact {
        let mut prev = g.row_ball(i, &poly[m - 1]);
        for r in poly {
            poll.spend(1)?;
            let cur = g.row_ball(i, r);
            balls.push(meet_ball(prev, cur));
            prev = cur;
        }
        let p = site_ball(g, i);
        for (j, b) in balls.iter().enumerate() {
            let xy = match round_ball(p, *b, sc) {
                Some(xy) => xy,
                None => {
                    *slow += 1;
                    poll.spend(8 * g.sign_units)?;
                    vertex_big(g, i, &poly[(j + m - 1) % m], &poly[j], sc)
                }
            };
            out.push(xy);
        }
        if let Some(r) = measure_ball(p, balls, sc) {
            return Ok(r);
        }
    } else {
        for j in 0..m {
            *slow += 1;
            poll.spend(8 * g.sign_units)?;
            out.push(vertex_big(g, i, &poly[(j + m - 1) % m], &poly[j], sc));
        }
    }
    debug_assert_eq!(out.len(), start + m);
    *slow += 1;
    measure_big(g, i, poly, sc, poll)
}

/// The common point of two lines relative to the site.
fn meet_ball([a1, b1, c1]: [Ball; 3], [a2, b2, c2]: [Ball; 3]) -> [Ball; 2] {
    let d = a1.mul(b2).sub(a2.mul(b1)).scale(2.0);
    [c1.mul(b2).sub(c2.mul(b1)).div(d), a1.mul(c2).sub(a2.mul(c1)).div(d)]
}

fn site_ball(g: &Geo, i: usize) -> [Ball; 2] {
    [Ball { h: g.x[i], l: 0.0, e: 0.0 }, Ball { h: g.y[i], l: 0.0, e: 0.0 }]
}

/// The nearest f64s of site p plus b, if the radii decide them.
fn round_ball(p: [Ball; 2], b: [Ball; 2], sc: &Scale) -> Option<[f64; 2]> {
    match (p[0].add(b[0]).round(), p[1].add(b[1]).round()) {
        // (a second rounding, of a subnormal result, is left to the exact path)
        (Some(x), Some(y)) if sc.k <= 0 || ldexp(x.abs().min(y.abs()), -sc.k) > 1e-300 => Some([x, y].map(|t| ldexp(t, -sc.k))),
        _ => None,
    }
}

/// The common point of two lines, each coordinate the nearest f64.
pub(crate) fn vertex(g: &Geo, i: usize, r: &Row, s: &Row, sc: &Scale, poll: &mut Poll) -> Result<[f64; 2], Error> {
    if g.exact {
        if let Some(xy) = round_ball(site_ball(g, i), meet_ball(g.row_ball(i, r), g.row_ball(i, s)), sc) {
            return Ok(xy);
        }
    }
    poll.spend(8 * g.sign_units)?;
    Ok(vertex_big(g, i, r, s, sc))
}

fn measure_ball(p: [Ball; 2], y: &[[Ball; 2]], sc: &Scale) -> Option<Measure> {
    let y0 = y[0];
    let e: Vec<[Ball; 2]> = y[1..].iter().map(|v| [v[0].sub(y0[0]), v[1].sub(y0[1])]).collect();
    let (mut a2, mut sx, mut sy, mut m) = (Ball::ZERO, Ball::ZERO, Ball::ZERO, Ball::ZERO);
    let mut qu = e[0][0].mul(e[0][0]).add(e[0][1].mul(e[0][1]));
    for t in e.windows(2) {
        let ([ax, ay], [bx, by]) = (t[0], t[1]);
        let c = ax.mul(by).sub(ay.mul(bx));
        a2 = a2.add(c);
        sx = sx.add(c.mul(ax.add(bx)));
        sy = sy.add(c.mul(ay.add(by)));
        let qv = bx.mul(bx).add(by.mul(by));
        let q = qu.add(qv).add(ax.mul(bx).add(ay.mul(by)));
        m = m.add(c.mul(q));
        qu = qv;
    }
    if !(a2.h > 1e-200 && a2.h < 1e200 && a2.within(a2.h * R60)) {
        return None;
    }
    // twelve times the moment about the site: m + 4 y0.s + 6 a2 |y0|^2
    let y2 = y0[0].mul(y0[0]).add(y0[1].mul(y0[1]));
    let ys = y0[0].mul(sx).add(y0[1].mul(sy));
    let m12 = m.add(ys.scale(4.0)).add(a2.mul(y2).scale(4.0)).add(a2.mul(y2).scale(2.0));
    let mo = m12.div(Ball { h: 12.0, l: 0.0, e: 0.0 });
    if !(mo.h > 1e-200 && mo.h < 1e200 && mo.within(mo.h * R60)) {
        return None;
    }
    let a6 = a2.scale(2.0).add(a2);
    let mut centroid = [0.0; 2];
    for (t, s) in [sx, sy].into_iter().enumerate() {
        let c = p[t].add(y0[t]).add(s.div(a6));
        if !(c.within(c.h.abs() * R60) || c.within(sc.max * R99 * 0.5)) {
            return None;
        }
        centroid[t] = ldexp(c.h, -sc.k) + 0.0;
    }
    Some(Measure { area: ldexp(a2.h, -2 * sc.k - 1), centroid, moment: ldexp(mo.h, -4 * sc.k) })
}

/// The common point of two lines relative to the site: (N1, N2) / D, D > 0 (in x - p_i, not doubled).
fn meet_big(g: &Geo, i: usize, r: &Row, s: &Row) -> [BigInt; 3] {
    let (r, s) = (g.row_big(i, r), g.row_big(i, s));
    [&r.c * &s.b - &s.c * &r.b, &r.a * &s.c - &s.a * &r.c, (&r.a * &s.b - &s.a * &r.b) << 1usize]
}

fn vertex_big(g: &Geo, i: usize, r: &Row, s: &Row, sc: &Scale) -> [f64; 2] {
    let [n1, n2, d] = meet_big(g, i, r, s);
    let (x, y) = g.xy_big(i);
    [round_ratio(&(x * &d + n1), &d, sc.e), round_ratio(&(y * &d + n2), &d, sc.e)]
}

fn floor_div(n: &BigInt, d: &BigInt) -> BigInt {
    let q = n / d;
    if sgn_big(n) < 0 && sgn_big(&(n - &(&q * d))) != 0 {
        q - BigInt::from(1)
    } else {
        q
    }
}

/// The measures by fixed-point arithmetic with 2^-p steps, p doubled until the error bounds are small enough.
fn measure_big(g: &Geo, i: usize, poly: &[Row], sc: &Scale, poll: &mut Poll) -> Result<Measure, Error> {
    let m = poly.len();
    let big = |v: i64| BigInt::from(v);
    let mut vs = Vec::with_capacity(m);
    for j in 0..m {
        poll.spend(g.sign_units)?;
        vs.push(meet_big(g, i, &poly[(j + m - 1) % m], &poly[j]));
    }
    let bits = vs.iter().flatten().map(|t| t.bits()).max().unwrap_or(0);
    let (px, py) = g.xy_big(i);
    let mut p = 128usize;
    loop {
        // y: within 1 below the true value, in units of 2^-p
        let step = units(bits + p as u64);
        let mut y: Vec<[BigInt; 2]> = Vec::with_capacity(m);
        for [a, b, d] in &vs {
            poll.spend(step)?;
            y.push([floor_div(&(a << p), d), floor_div(&(b << p), d)]);
        }
        let e: Vec<[BigInt; 2]> = y[1..].iter().map(|v| [&v[0] - &y[0][0], &v[1] - &y[0][1]]).collect();
        let mut rad = BigInt::from(0);
        for t in e.iter().flatten() {
            let t = abs_big(t);
            if t > rad {
                rad = t;
            }
        }
        let rad = rad + big(2); // every |e|, true or computed, is at most rad; each is off by at most 1
        let (mut a2, mut m4) = (big(0), big(0));
        let mut s = [big(0), big(0)];
        for t in e.windows(2) {
            poll.spend(step)?;
            let ([ax, ay], [bx, by]) = (&t[0], &t[1]);
            let c = ax * by - ay * bx;
            let q = ax * ax + ay * ay + bx * bx + by * by + ax * bx + ay * by;
            s[0] = &s[0] + &(&c * &(ax + bx));
            s[1] = &s[1] + &(&c * &(ay + by));
            m4 = m4 + &c * &q;
            a2 = a2 + c;
        }
        // errors per term: a product of two e's 2 rad; c 4 rad; q 12 rad; |c| <= 2 rad^2, |q| <= 6 rad^2
        let k = big(m as i64);
        let r2 = &rad * &rad;
        let ea = &k * &rad * big(4);
        let es = &k * &r2 * big(4 * 2 + 2 * 2); // c' (e + e') - c (e + e'): 4 rad 2 rad + 2 rad^2 2
        let em = &k * &r2 * &rad * big(4 * 6 + 2 * 12);
        // twelve times the moment: m4 + 4 y0.s + 6 a2 |y0|^2
        let y0 = &y[0];
        let n0 = abs_big(&y0[0]) + abs_big(&y0[1]) + big(2); // bounds |y0|_1, true and computed; off by at most 2
        let q0 = &y0[0] * &y0[0] + &y0[1] * &y0[1];
        let ys = &y0[0] * &s[0] + &y0[1] * &s[1];
        let m12 = &m4 + &(&ys * big(4)) + &a2 * &q0 * big(6);
        let sabs = abs_big(&s[0]) + abs_big(&s[1]) + &es * big(2);
        // |y0.s| off by |y0|_1 es + 2 |s|; |y0|^2 off by 4 |y0|_1
        let e12 = &em + &((&n0 * &es + &sabs * big(2)) * big(4)) + (&ea * &n0 * &n0 + (&a2 + &ea) * &n0 * big(4)) * big(6);
        let ok = sgn_big(&a2) > 0 && (&ea << 60usize) <= a2 && (&e12 << 60usize) <= m12;
        if ok {
            let a3 = &a2 * big(3);
            let mut centroid = [0.0; 2];
            let mut good = true;
            for (t, pt) in [&px, &py].into_iter().enumerate() {
                let num = ((pt << p) + &y0[t]) * &a3 + &s[t];
                // error of y0 (1) and of s / (3 a2)
                let err = big(3) + (&es * &a2 + (abs_big(&s[t]) + &es) * &ea) / (&a3 * (&a2 - &ea));
                let c = abs_big(&num) / &a3;
                let sh = p as i64 + sc.bits - 1 - 100;
                if (&err << 60usize) <= c || (sh >= 0 && err <= big(1) << sh as usize) {
                    centroid[t] = round_ratio(&num, &(&a3 << p), sc.e) + 0.0;
                } else {
                    good = false;
                }
            }
            if good {
                let p = p as i64;
                return Ok(Measure {
                    area: round_ratio(&a2, &big(1), 2 * (sc.e - p) - 1),
                    centroid,
                    moment: round_ratio(&m12, &big(12), 4 * (sc.e - p)),
                });
            }
        }
        p *= 2;
    }
}

/// Numbers of one cell in the rational modes.
pub(crate) struct ExactMeasure {
    pub vertices: Vec<[BigRational; 2]>,
    pub area: BigRational,
    pub centroid: [BigRational; 2],
    pub moment: BigRational,
}

/// A sum of terms with the denominators d, d^2, d^2 and d^3.
struct Part {
    d: BigInt,
    a: BigInt,
    s: [BigInt; 2],
    m: BigInt,
}

fn join(l: Part, r: Part) -> Part {
    let (l2, r2) = (&l.d * &l.d, &r.d * &r.d);
    let (l3, r3) = (&l2 * &l.d, &r2 * &r.d);
    let [l0, l1] = l.s;
    let [r0, r1] = r.s;
    Part {
        a: l.a * &r.d + r.a * &l.d,
        s: [l0 * &r2 + r0 * &l2, l1 * &r2 + r1 * &l2],
        m: l.m * &r3 + r.m * &l3,
        d: l.d * r.d,
    }
}

/// n / d in lowest terms: a gcd, much dearer than a product of the same size.
fn reduced(n: BigInt, d: BigInt, poll: &mut Poll) -> Result<BigRational, Error> {
    poll.spend(units(n.bits().max(d.bits())).saturating_mul(8))?;
    Ok(BigRational::new(n, d))
}

/// `den`: the real number is integer / den.
pub(crate) fn measure_exact(g: &Geo, i: usize, poly: &[Row], den: &BigInt, poll: &mut Poll) -> Result<ExactMeasure, Error> {
    let m = poly.len();
    let mut vs = Vec::with_capacity(m);
    for j in 0..m {
        poll.spend(g.sign_units)?;
        vs.push(meet_big(g, i, &poly[(j + m - 1) % m], &poly[j]));
    }
    let (px, py) = g.xy_big(i);
    let mut vertices = Vec::with_capacity(m);
    for [a, b, d] in &vs {
        let q = d * den;
        vertices.push([reduced(&px * d + a, q.clone(), poll)?, reduced(&py * d + b, q, poll)?]);
    }
    let mut parts: Vec<Part> = Vec::with_capacity(m);
    for j in 0..m {
        let ([ax, ay, d], [bx, by, f]) = (&vs[j], &vs[(j + 1) % m]);
        poll.spend(units(2 * (d.bits() + f.bits())))?;
        let c = ax * by - ay * bx;
        let (d2, f2, df) = (d * d, f * f, d * f);
        let q = (ax * ax + ay * ay) * f2 + (ax * bx + ay * by) * &df + (bx * bx + by * by) * d2;
        parts.push(Part { s: [&c * &(ax * f + bx * d), &c * &(ay * f + by * d)], m: &c * &q, a: c, d: df });
    }
    while parts.len() > 1 {
        let mut next = Vec::with_capacity(parts.len() / 2 + 1);
        let mut it = parts.into_iter();
        while let Some(l) = it.next() {
            next.push(match it.next() {
                Some(r) => {
                    poll.spend(units(2 * (l.d.bits() + r.d.bits())))?;
                    join(l, r)
                }
                None => l,
            });
        }
        parts = next;
    }
    let Some(t) = parts.pop() else { return Err(Error::Internal("a cell without sides")) };
    if sgn_big(&t.a) <= 0 {
        return Err(Error::Internal("a cell without area"));
    }
    let den2 = den * den;
    let d2 = &t.d * &t.d;
    // centroid: p + s / d^2 / (3 a / d) = p + s / (3 a d)
    let q = &t.a * &t.d * BigInt::from(3);
    let qd = &q * den;
    let [s0, s1] = t.s;
    Ok(ExactMeasure {
        vertices,
        area: reduced(t.a, (&t.d * &den2) << 1usize, poll)?,
        centroid: [reduced(px * &q + s0, qd.clone(), poll)?, reduced(py * &q + s1, qd, poll)?],
        moment: reduced(t.m, d2 * t.d * (&den2 * &den2) * BigInt::from(12), poll)?,
    })
}
