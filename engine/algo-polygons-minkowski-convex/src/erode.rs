//! The erosion {x : x + B in A} of a convex polygon A with area (SPEC.md, P6).

use crate::kernel::{note, big_diff, big_w, sgn, BigP, Kernel, UNKNOWN};
use crate::sum::{by_angle, hull2, sides};
use crate::{Ctl, Error};
use sagebrush_bigint::BigInt;
use std::cmp::Ordering;

/// a x + b y <= c
struct Line {
    a: BigInt,
    b: BigInt,
    c: BigInt,
}

/// x / d with d > 0
#[derive(Clone)]
struct Frac {
    x: BigInt,
    d: BigInt,
}

impl Frac {
    fn new(x: BigInt, d: BigInt) -> Frac {
        if sgn(&d) == Ordering::Less { Frac { x: -x, d: -d } } else { Frac { x, d } }
    }
    fn cmp(&self, o: &Frac) -> Ordering {
        note(&self.x, &o.d);
        note(&o.x, &self.d);
        (&self.x * &o.d).cmp(&(&o.x * &self.d))
    }
}

/// The x of the crossing of two lines that are not parallel.
fn cross_x(l: &Line, m: &Line) -> Frac {
    note(&l.c, &m.b);
    note(&m.c, &l.b);
    Frac::new(&l.c * &m.b - &m.c * &l.b, &l.a * &m.b - &m.a * &l.b)
}

/// Is the constraint m satisfied where l and n cross?
fn redundant(l: &Line, m: &Line, n: &Line) -> bool {
    let d = &l.a * &n.b - &n.a * &l.b;
    let x = &l.c * &n.b - &n.c * &l.b;
    let y = &l.a * &n.c - &n.a * &l.c;
    note(&m.a, &x);
    note(&m.b, &y);
    note(&m.c, &d);
    let s = (&m.a * &x + &m.b * &y).cmp(&(&m.c * &d));
    if sgn(&d) == Ordering::Less { s != Ordering::Less } else { s != Ordering::Greater }
}

/// The lines (sorted by angle, all below or all above) without the redundant ones.
fn envelope(lines: Vec<Line>, w: u32, ctl: &Ctl) -> Result<Vec<Line>, Error> {
    let mut e: Vec<Line> = Vec::new();
    for l in lines {
        ctl.tick(8 * w)?;
        while let [.., p, q] = &e[..] {
            ctl.tick(8 * w)?;
            if !redundant(p, q, &l) {
                break;
            }
            e.pop();
        }
        e.push(l);
    }
    Ok(e)
}

/// The point of the line l above x.
fn point(l: &Line, x: &Frac) -> BigP {
    // y = (c - a x) / b
    note(&l.c, &x.d);
    note(&l.a, &x.x);
    note(&l.b, &x.d);
    let y = Frac::new(&l.c * &x.d - &l.a * &x.x, &l.b * &x.d);
    // y has the denominator b d; so has x = x.x b / (b d)
    let xb = if sgn(&l.b) == Ordering::Less { -(&x.x * &l.b) } else { &x.x * &l.b };
    BigP { x: [xb, y.x, BigInt::from(0)], w: Some(y.d), near: UNKNOWN }
}

fn same(p: &BigP, q: &BigP) -> bool {
    big_diff(p, q).iter().all(|d| sgn(d) == Ordering::Equal)
}

/// The vertices, counterclockwise from the lexicographic minimum.
pub fn erode<K: Kernel>(a: &[K::P], b: &[K::P], ctl: &Ctl) -> Result<Vec<BigP>, Error> {
    let ((ha, wa), (hb, wb)) = (hull2::<K>(a, ctl)?, hull2::<K>(b, ctl)?);
    if ha.len() < 3 {
        return Err(Error::NoArea);
    }
    let w = wa.max(wb);
    let (ea, eb) = (sides::<K>(a, &ha, w, ctl)?, sides::<K>(b, &hb, w, ctl)?);
    let (mut below, mut above) = (Vec::new(), Vec::new());
    let (mut left, mut right): (Option<Frac>, Option<Frac>) = (None, None);
    let mut j = 0;
    for (i, e) in ea.iter().enumerate() {
        // the vertex of B extreme for the outward normal of e: after all edges of smaller angle
        while eb.get(j).is_some_and(|f| by_angle::<K>(f, e, 2) == Ordering::Less) {
            ctl.tick(w)?;
            j += 1;
        }
        ctl.tick(4 * w)?;
        let p = K::pbig(&a[ha[i] as usize]);
        let p1 = K::pbig(&a[ha[(i + 1) % ha.len()] as usize]);
        let q = K::pbig(&b[hb[j % hb.len()] as usize]);
        let [dx, dy, _] = big_diff(&p, &p1);
        // u = (dy, -dx); u.x <= u.(p - q)
        let [cx, cy, _] = big_diff(&q, &p);
        let c = &dy * &cx - &dx * &cy;
        let (mut la, mut lb) = (dy, -dx);
        if let Some(s) = big_w(&p, &q) {
            la = la * &s;
            lb = lb * &s;
        }
        let side = sgn(&lb);
        let l = Line { a: la, b: lb, c };
        match side {
            Ordering::Less => below.push(l),
            Ordering::Greater => above.push(l),
            Ordering::Equal => {
                let to = if sgn(&l.a) == Ordering::Greater { &mut right } else { &mut left };
                *to = Some(Frac::new(l.c, l.a));
            }
        }
    }
    // both envelopes from left to right
    let below = envelope(below, w, ctl)?;
    let mut above = envelope(above, w, ctl)?;
    above.reverse();
    let breaks = |e: &[Line]| -> Result<Vec<Frac>, Error> {
        let mut v = Vec::with_capacity(e.len());
        for p in e.windows(2) {
            ctl.tick(4 * w)?;
            v.push(cross_x(&p[0], &p[1]));
        }
        Ok(v)
    };
    let (xb, xa) = (breaks(&below)?, breaks(&above)?);
    // the pieces between breaks: on each, below <= above is one linear condition s x <= t
    let (mut i, mut j) = (0, 0);
    let mut from: Option<Frac> = left;
    let (mut first, mut last): (Option<(Frac, usize, usize)>, Option<(Frac, usize, usize)>) = (None, None);
    loop {
        ctl.tick(16 * w)?;
        let (Some(l), Some(m)) = (below.get(i), above.get(j)) else {
            return Err(Error::Internal("no line below or above"));
        };
        let (step_i, step_j) = match (xb.get(i), xa.get(j)) {
            (None, None) => (false, false),
            (Some(_), None) => (true, false),
            (None, Some(_)) => (false, true),
            (Some(x), Some(y)) => (x.cmp(y) != Ordering::Greater, x.cmp(y) != Ordering::Less),
        };
        let end = if step_i { xb.get(i) } else { xa.get(j) };
        let max = |x: Option<Frac>, y: Frac| Some(match x { Some(x) if x.cmp(&y) == Ordering::Greater => x, _ => y });
        let min = |x: Option<Frac>, y: Frac| Some(match x { Some(x) if x.cmp(&y) == Ordering::Less => x, _ => y });
        let (mut lo, mut hi) = (from.clone(), right.clone());
        if let Some(x) = end {
            hi = min(hi, x.clone());
        }
        let s = &l.a * &m.b - &m.a * &l.b;
        let t = &m.b * &l.c - &l.b * &m.c;
        let mut some = true;
        match sgn(&s) {
            Ordering::Greater => hi = min(hi, Frac { x: t, d: s }),
            Ordering::Less => lo = max(lo, Frac::new(t, s)),
            Ordering::Equal => some = sgn(&t) != Ordering::Less,
        }
        if some {
            let (Some(lo), Some(hi)) = (lo, hi) else {
                return Err(Error::Internal("unbounded erosion"));
            };
            if lo.cmp(&hi) != Ordering::Greater {
                if first.is_none() {
                    first = Some((lo, i, j));
                }
                last = Some((hi, i, j));
            }
        }
        let Some(x) = end else { break };
        from = max(from, x.clone());
        i += step_i as usize;
        j += step_j as usize;
    }
    let (Some((x0, i0, j0)), Some((x1, i1, j1))) = (first, last) else { return Ok(Vec::new()) };
    let one = x0.cmp(&x1) == Ordering::Equal;
    let inside = |x: &Frac| x.cmp(&x0) == Ordering::Greater && x.cmp(&x1) == Ordering::Less;
    let mut res = vec![point(&below[i0], &x0)];
    let mut push = |l: &Line, x: &Frac| -> Result<(), Error> {
        ctl.tick(8 * w)?;
        let p = point(l, x);
        if !res.last().is_some_and(|q| same(q, &p)) {
            res.push(p);
        }
        Ok(())
    };
    if !one {
        for (k, x) in xb.iter().enumerate().skip(i0).take(i1 - i0) {
            ctl.tick(8 * w)?;
            if inside(x) {
                push(&below[k], x)?;
            }
        }
        push(&below[i1], &x1)?;
        push(&above[j1], &x1)?;
        for (k, x) in xa.iter().enumerate().take(j1).skip(j0).rev() {
            ctl.tick(8 * w)?;
            if inside(x) {
                push(&above[k], x)?;
            }
        }
    }
    push(&above[j0], &x0)?;
    if res.len() > 1 && same(&res[0], &res[res.len() - 1]) {
        res.pop();
    }
    Ok(res)
}
