//! The hull in 3-space: randomised insertion into a triangulated boundary, every waiting point kept with the
//! triangle that the ray from an interior point O through it leaves by.  SPEC.md has the proofs.

use crate::frame::{Frame, Plane, O};
use crate::hull2::{At, Raw};
use crate::{sort, HullError, Stop};

const NONE: u32 = u32::MAX;

fn bad<T>(what: &'static str) -> Result<T, HullError> {
    Err(HullError::Internal(what))
}

/// What the points span.
pub enum Span {
    /// All on the line through these two points (or fewer than three points).
    Line,
    /// All in the plane of these three points.
    Plane([u32; 3]),
    /// Four points that are not in a plane.
    Space([u32; 4]),
}

fn dist2(a: &[f64; 3], b: &[f64; 3]) -> f64 {
    (0..3).map(|k| (a[k] - b[k]) * (a[k] - b[k])).sum()
}

/// Find the dimension of the span, with a large simplex if it is easy to find one.
pub fn span(fr: &Frame, stop: &mut Stop) -> Result<Span, HullError> {
    let n = fr.len() as u32;
    if n < 3 {
        return Ok(Span::Line);
    }
    let mut best = |g: &dyn Fn(u32) -> f64| -> Result<u32, HullError> {
        let (mut m, mut at) = (-1.0, 0);
        for q in 0..n {
            stop.step()?;
            let x = g(q);
            if x > m {
                (m, at) = (x, q);
            }
        }
        Ok(at)
    };
    let f = &fr.f;
    let a = 0;
    let b = best(&|q| dist2(&f[q as usize], &f[a as usize]))?;
    let b = if b == a { n - 1 } else { b };
    let (pa, pb) = (f[a as usize], f[b as usize]);
    let area = |q: u32| {
        let r = &f[q as usize];
        let u = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
        let v = [r[0] - pa[0], r[1] - pa[1], r[2] - pa[2]];
        let c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        c[0] * c[0] + c[1] * c[1] + c[2] * c[2]
    };
    let mut c = best(&area)?;
    if fr.collinear(a, b, c) {
        c = NONE;
        for q in 0..n {
            stop.step()?;
            if !fr.collinear(a, b, q) {
                c = q;
                break;
            }
        }
        if c == NONE {
            return Ok(Span::Line);
        }
    }
    let mut pl = fr.plane(a, b, c);
    let mut d = NONE;
    let mut m = -1.0;
    for q in 0..n {
        stop.step()?;
        let x = pl.rough(&f[q as usize]).abs();
        if x > m {
            (m, d) = (x, q);
        }
    }
    let mut s = fr.side(&mut pl, d);
    if s == 0 {
        for q in 0..n {
            stop.step()?;
            s = fr.side(&mut pl, q);
            if s != 0 {
                d = q;
                break;
            }
        }
        if s == 0 {
            return Ok(Span::Plane([a, b, c]));
        }
    }
    // d below the triangle a, b, c
    Ok(Span::Space(if s > 0 { [a, c, b, d] } else { [a, b, c, d] }))
}

struct Tri {
    v: [u32; 3],
    /// Half-edge 3t+i goes from v[i] to v[i+1]; its twin runs back.
    tw: [u32; 3],
    /// The first point kept here.
    head: u32,
    pl: Plane,
    live: bool,
}

/// The triangles around p, counterclockwise from outside: sector i lies between w[i] and w[i+1].
struct Fan {
    /// The planes through O, p, w[i]; positive counterclockwise of w[i].
    pl: Vec<Plane>,
    /// Whether the angle from w[0] to w[i] is at least pi.
    late: Vec<bool>,
}

impl Fan {
    fn new(fr: &Frame, p: u32, w: &[u32], stop: &mut Stop) -> Result<Fan, HullError> {
        let mut pl: Vec<Plane> = Vec::with_capacity(w.len());
        for &x in w {
            stop.step()?;
            pl.push(fr.plane(p, x, O));
        }
        let mut late = vec![false; w.len()];
        if let Some(first) = pl.first_mut() {
            // the angles increase: find the first late one
            let (mut lo, mut hi) = (1, w.len());
            while lo < hi {
                let mid = (lo + hi) / 2;
                if fr.side(first, w[mid]) > 0 {
                    lo = mid + 1;
                } else {
                    hi = mid;
                }
            }
            late[lo..].fill(true);
        }
        Ok(Fan { pl, late })
    }

    /// The sector that contains the half-plane from the axis O p through q.
    fn sector(&mut self, fr: &Frame, q: u32) -> usize {
        let late = match fr.side(&mut self.pl[0], q) {
            1 => false,
            0 => match fr.side(&mut self.pl[1], q) {
                1 => true,       // opposite to w[0]
                0 => return 0,   // on the axis
                _ => return 0,   // the angle 0
            },
            _ => true,
        };
        // the last i whose angle is at most that of q
        let (mut lo, mut hi) = (0, self.pl.len());
        while hi - lo > 1 {
            let mid = (lo + hi) / 2;
            let before = if self.late[mid] == late { fr.side(&mut self.pl[mid], q) >= 0 } else { late };
            if before {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        lo
    }
}

/// Counts of the work done (for the tests).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Work {
    pub inserted: u64,
    pub triangles: u64,
    pub relocations: u64,
}

pub fn solid(fr: &mut Frame, s: [u32; 4], seed: u64, boundary: bool, stop: &mut Stop) -> Result<(Raw, Work), HullError> {
    let n = fr.len();
    fr.set_center(s);
    let fr = &*fr;
    let mut work = Work { triangles: 4, inserted: 4, ..Work::default() };
    let [a, b, c, d] = s;
    let mut tris: Vec<Tri> = Vec::new();
    // (a,b,c) (a,c,d) (a,d,b) (b,d,c), seen from outside
    for (v, tw) in [
        ([a, b, c], [8, 11, 3]),
        ([a, c, d], [2, 10, 6]),
        ([a, d, b], [5, 9, 0]),
        ([b, d, c], [7, 4, 1]),
    ] {
        tris.push(Tri { v, tw, head: NONE, pl: fr.plane(v[0], v[1], v[2]), live: true });
    }
    // the first location
    let mut at = vec![NONE; n]; // the triangle a waiting point sees
    let mut next = vec![NONE; n];
    {
        let w = [b, c, d];
        let mut fan = Fan::new(fr, a, &w, stop)?;
        let mut cut: Vec<Plane> = (0..3).map(|i| fr.plane(w[i], w[(i + 1) % 3], O)).collect();
        for q in 0..n as u32 {
            stop.step()?;
            if s.contains(&q) {
                continue;
            }
            let i = fan.sector(fr, q);
            let t = if fr.side(&mut cut[i], q) >= 0 { i } else { 3 };
            settle(fr, &mut tris, &mut at, &mut next, q, t as u32, boundary);
        }
    }
    // a random order (xorshift64, triple (13, 7, 17))
    let mut order: Vec<u32> = Vec::new();
    for q in 0..n as u32 {
        stop.step()?;
        if at[q as usize] != NONE {
            order.push(q);
        }
    }
    let mut x = seed ^ 0x5555_5555_5555_5555;
    if x == 0 {
        x = 1;
    }
    for i in (1..order.len()).rev() {
        stop.step()?;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        let j = ((x as u128 * (i as u128 + 1)) >> 64) as usize;
        order.swap(i, j);
    }

    let mut free: Vec<u32> = Vec::new();
    let mut seen: Vec<u32> = Vec::new(); // the visible triangles
    let mut from = vec![NONE; n]; // the horizon half-edge (of the hidden side) that starts the edge at a vertex
    let mut hor: Vec<(u32, u32, u32)> = Vec::new(); // (u, v, the hidden half-edge v -> u)
    let mut w: Vec<u32> = Vec::new();
    let mut fresh: Vec<u32> = Vec::new();
    let mut mark: Vec<bool> = vec![false; tris.len()];
    for &p in &order {
        stop.step()?;
        let g = at[p as usize];
        if g == NONE {
            continue; // inside by now
        }
        // the triangles that p sees, a connected region
        seen.clear();
        hor.clear();
        seen.push(g);
        mark[g as usize] = true;
        let mut k = 0;
        while k < seen.len() {
            stop.step()?;
            let t = seen[k];
            k += 1;
            for i in 0..3 {
                let tw = tris[t as usize].tw[i];
                let o = (tw / 3) as usize;
                if mark[o] {
                    continue;
                }
                if fr.side(&mut tris[o].pl, p) > 0 {
                    mark[o] = true;
                    seen.push(o as u32);
                } else {
                    let v = &tris[t as usize].v;
                    hor.push((v[i], v[(i + 1) % 3], tw));
                }
            }
        }
        // the horizon as a cycle
        for (i, h) in hor.iter().enumerate() {
            stop.step()?;
            from[h.0 as usize] = i as u32;
        }
        w.clear();
        fresh.clear();
        let mut i = 0usize;
        for _ in 0..hor.len() {
            stop.step()?;
            let (u, v, tw) = hor[i];
            w.push(u);
            let t = Tri { v: [u, v, p], tw: [tw, NONE, NONE], head: NONE, pl: fr.plane(u, v, p), live: true };
            let id = match free.pop() {
                Some(id) => {
                    tris[id as usize] = t;
                    id
                }
                None => {
                    if tris.len() == tris.capacity() {
                        // (by an eighth, not by doubling: they are most of the memory)
                        tris.reserve_exact(tris.len() / 8 + 64);
                    }
                    tris.push(t);
                    mark.push(false);
                    tris.len() as u32 - 1
                }
            };
            tris[(tw / 3) as usize].tw[(tw % 3) as usize] = 3 * id;
            fresh.push(id);
            i = from[v as usize] as usize;
            if i >= hor.len() {
                return bad("horizon");
            }
        }
        let k = fresh.len();
        if i != 0 || k < 3 {
            return bad("horizon");
        }
        for h in &hor {
            stop.step()?;
            from[h.0 as usize] = NONE;
        }
        for i in 0..k {
            stop.step()?;
            let (t, u) = (fresh[i], fresh[(i + 1) % k]);
            tris[t as usize].tw[1] = 3 * u + 2;
            tris[u as usize].tw[2] = 3 * t + 1;
        }
        work.inserted += 1;
        work.triangles += k as u64;
        // the points of the triangles that go
        let mut fan: Option<Fan> = None;
        at[p as usize] = NONE;
        for &t in &seen {
            stop.step()?;
            let mut q = std::mem::replace(&mut tris[t as usize].head, NONE);
            while q != NONE {
                work.relocations += 1;
                stop.step()?;
                let nx = next[q as usize];
                if q != p {
                    if fan.is_none() {
                        fan = Some(Fan::new(fr, p, &w, stop)?);
                    }
                    let Some(fan) = &mut fan else { return bad("fan") };
                    let i = fan.sector(fr, q);
                    settle(fr, &mut tris, &mut at, &mut next, q, fresh[i], boundary);
                }
                q = nx;
            }
            let old = &mut tris[t as usize];
            old.live = false;
            mark[t as usize] = false;
            free.push(t);
        }
    }
    drop((at, order, from, mark, free));
    merge(fr, tris, &next, boundary, stop).map(|r| (r, work))
}

/// Keep q with triangle t if it sees it, or lies on it and is wanted; otherwise q is inside and forgotten.
fn settle(fr: &Frame, tris: &mut [Tri], at: &mut [u32], next: &mut [u32], q: u32, t: u32, boundary: bool) {
    let tri = &mut tris[t as usize];
    let s = fr.side(&mut tri.pl, q);
    at[q as usize] = if s > 0 { t } else { NONE };
    if s > 0 || (s == 0 && boundary) {
        next[q as usize] = tri.head;
        tri.head = q;
    }
}

/// Join coplanar triangles; read off the true facets, edges and vertices.
fn merge(fr: &Frame, mut tris: Vec<Tri>, next: &[u32], boundary: bool, stop: &mut Stop) -> Result<Raw, HullError> {
    let m = tris.len();
    // flat: bit i set if the neighbour at edge i is in the same plane
    let mut flat = vec![0u8; m];
    for t in 0..m {
        stop.step()?;
        if !tris[t].live {
            continue;
        }
        for i in 0..3 {
            let tw = tris[t].tw[i];
            let (o, j) = ((tw / 3) as usize, (tw % 3) as usize);
            if o < t {
                continue;
            }
            let far = tris[o].v[(j + 2) % 3];
            if fr.side(&mut tris[t].pl, far) == 0 {
                flat[t] |= 1 << i;
                flat[o] |= 1 << j;
            }
        }
    }
    let is_flat = |h: u32| flat[(h / 3) as usize] >> (h % 3) & 1 == 1;
    // the number of true edges at a vertex of the triangulation: 0 in a facet, 2 in an edge, else a vertex
    let mut deg = vec![0u32; fr.len()];
    for (t, tri) in tris.iter().enumerate() {
        stop.step()?;
        if tri.live {
            for i in 0..3 {
                if !is_flat((3 * t + i) as u32) {
                    deg[tri.v[i] as usize] += 1;
                }
            }
        }
    }
    let mut pos = vec![NONE; fr.len()];
    let mut vertices = Vec::new();
    for (p, &g) in deg.iter().enumerate() {
        stop.step()?;
        if g >= 3 {
            pos[p] = vertices.len() as u32;
            vertices.push(p as u32);
        }
    }
    // the boundary cycles: one per facet
    let mut done = vec![false; 3 * m];
    let mut edge_of: Vec<(u32, u32)> = if boundary { vec![(NONE, NONE); 3 * m] } else { vec![] };
    let mut comp = if boundary { vec![NONE; m] } else { vec![] };
    let mut cycles: Vec<Vec<u32>> = Vec::new();
    let mut tri_of: Vec<u32> = Vec::new();
    let mut walk: Vec<u32> = Vec::new();
    for h0 in 0..3 * m as u32 {
        stop.step()?;
        if !tris[(h0 / 3) as usize].live || done[h0 as usize] || is_flat(h0) {
            continue;
        }
        walk.clear();
        let mut h = h0;
        loop {
            stop.step()?;
            walk.push(h);
            done[h as usize] = true;
            // the next boundary half-edge: turn about the end point inside the facet
            let mut g = h / 3 * 3 + (h % 3 + 1) % 3;
            let mut turn = 0usize;
            while is_flat(g) {
                g = tris[(g / 3) as usize].tw[(g % 3) as usize];
                g = g / 3 * 3 + (g % 3 + 1) % 3;
                turn += 1;
                stop.step()?;
                if turn > 3 * m {
                    return bad("facet");
                }
            }
            h = g;
            if h == h0 {
                break;
            }
            if done[h as usize] {
                return bad("facet");
            }
        }
        let start = |h: u32| pos[tris[(h / 3) as usize].v[(h % 3) as usize] as usize];
        let mut cyc: Vec<u32> = Vec::new();
        let (mut first, mut s) = (0, 0); // the first vertex in the walk; the smallest one in the cycle
        for (i, &h) in walk.iter().enumerate() {
            stop.step()?;
            let x = start(h);
            if x != NONE {
                if cyc.is_empty() {
                    first = i;
                } else if x < cyc[s] {
                    s = cyc.len();
                }
                cyc.push(x);
            }
        }
        if cyc.len() < 3 {
            return bad("facet");
        }
        if boundary {
            // every piece of an edge knows its edge
            walk.rotate_left(first);
            let mut k = 0usize;
            for (i, &h) in walk.iter().enumerate() {
                stop.step()?;
                if i > 0 && start(h) != NONE {
                    k += 1;
                }
                let (u, v) = (cyc[k % cyc.len()], cyc[(k + 1) % cyc.len()]);
                edge_of[h as usize] = (u.min(v), u.max(v));
            }
        }
        cyc.rotate_left(s);
        cycles.push(cyc);
        tri_of.push(h0 / 3);
    }
    // two facets share at most two vertices, so the first three entries decide
    let mut ord: Vec<([u32; 3], u32)> = Vec::with_capacity(cycles.len());
    for (i, c) in cycles.iter().enumerate() {
        stop.step()?;
        ord.push(([c[0], c[1], c[2]], i as u32));
    }
    sort(&mut ord, stop, |a, b| a.cmp(b))?;
    let mut rest = Vec::new();
    if boundary {
        // the triangles of every facet, from the one its walk began at
        let mut stack = Vec::new();
        for (k, (_, i)) in ord.iter().enumerate() {
            stop.step()?;
            stack.push(tri_of[*i as usize]);
            comp[tri_of[*i as usize] as usize] = k as u32;
            while let Some(t) = stack.pop() {
                stop.step()?;
                for i in 0..3 {
                    if is_flat(3 * t + i) {
                        let o = tris[t as usize].tw[i as usize] / 3;
                        if comp[o as usize] == NONE {
                            comp[o as usize] = k as u32;
                            stack.push(o);
                        }
                    }
                }
            }
        }
        for t in 0..m {
            stop.step()?;
            if !tris[t].live {
                continue;
            }
            // vertices of the triangulation that are not vertices of the hull (each once)
            for i in 0..3 {
                let v = tris[t].v[i];
                let g = deg[v as usize];
                if g == 2 && !is_flat((3 * t + i) as u32) {
                    let (a, b) = edge_of[3 * t + i];
                    deg[v as usize] = NONE;
                    rest.push((v, At::Edge(a, b)));
                } else if g == 0 {
                    deg[v as usize] = NONE;
                    rest.push((v, At::Facet(comp[t])));
                }
            }
            // points that were never inserted
            let mut q = tris[t].head;
            while q != NONE {
                stop.step()?;
                let mut face = At::Facet(comp[t]);
                for i in 0..3 {
                    // on this side of the triangle: also in the plane of the next facet
                    if !is_flat((3 * t + i) as u32) {
                        let o = (tris[t].tw[i] / 3) as usize;
                        if fr.side(&mut tris[o].pl, q) == 0 {
                            let (a, b) = edge_of[3 * t + i];
                            face = At::Edge(a, b);
                            break;
                        }
                    }
                }
                rest.push((q, face));
                q = next[q as usize];
            }
        }
    }
    let mut sorted = Vec::with_capacity(ord.len());
    for (_, i) in &ord {
        stop.step()?;
        sorted.push(std::mem::take(&mut cycles[*i as usize]));
    }
    Ok(Raw { vertices, cycles: sorted, rest })
}
