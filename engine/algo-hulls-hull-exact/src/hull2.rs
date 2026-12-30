//! The hull of points in a plane: Andrew's monotone chain on a projection.

use crate::frame::Frame;
use crate::{sort, HullError, Stop};
use std::cmp::Ordering;

/// What the 2- and 3-dimensional algorithms hand to `assemble`: points are numbered as in the frame, vertices by
/// their position in `vertices`.
pub struct Raw {
    /// The extreme points, increasing (so lexicographic).
    pub vertices: Vec<u32>,
    /// Rank 2: the one cycle.  Rank 3: the facets, sorted.
    pub cycles: Vec<Vec<u32>>,
    /// Points on the boundary that are not vertices.
    pub rest: Vec<(u32, At)>,
}

/// The smallest face containing a point.
#[derive(Clone, Copy)]
pub enum At {
    Edge(u32, u32),
    Facet(u32),
}

/// The hull of all points, projected to the axes (i, j) (one to one on the points).  Two vertices: they are
/// collinear.
pub fn planar(fr: &Frame, i: usize, j: usize, boundary: bool, stop: &mut Stop) -> Result<Raw, HullError> {
    let n = fr.len();
    let mut ord: Vec<u32> = (0..n as u32).collect();
    if (i, j) != (0, 1) {
        sort(&mut ord, stop, |&a, &b| match fr.cmp_axis(a, b, i) {
            Ordering::Equal => fr.cmp_axis(a, b, j),
            c => c,
        })?;
    }
    if n < 3 {
        return Ok(Raw { vertices: ord, cycles: vec![], rest: vec![] });
    }
    let mut low = chain(fr, ord.iter().copied(), i, j, stop)?;
    let mut up = chain(fr, ord.iter().rev().copied(), i, j, stop)?;
    let mut rest = Vec::new();
    if low.len() == 2 && up.len() == 2 {
        low.sort_unstable();
        return Ok(Raw { vertices: low, cycles: vec![], rest });
    }
    let mut cyc: Vec<u32> = Vec::with_capacity(low.len() + up.len());
    if boundary {
        on_chain(fr, ord.iter().copied(), &low, i, j, &mut rest, stop)?;
        on_chain(fr, ord.iter().rev().copied(), &up, i, j, &mut rest, stop)?;
    }
    low.pop();
    up.pop();
    cyc.extend(low);
    cyc.extend(up);
    // from the smallest vertex, in positions
    let mut vertices = cyc.clone();
    sort(&mut vertices, stop, u32::cmp)?;
    let pos = |p: u32| vertices.binary_search(&p).map(|x| x as u32).map_err(|_| HullError::Internal("vertex"));
    let mut c = Vec::with_capacity(cyc.len());
    let mut s = 0;
    for (i, &p) in cyc.iter().enumerate() {
        stop.step()?;
        let x = pos(p)?;
        if x == 0 {
            s = i;
        }
        c.push(x);
    }
    c.rotate_left(s);
    for (_, at) in rest.iter_mut() {
        stop.step()?;
        if let At::Edge(u, v) = at {
            let (a, b) = (pos(*u)?, pos(*v)?);
            *at = At::Edge(a.min(b), a.max(b));
        }
    }
    Ok(Raw { vertices, cycles: vec![c], rest })
}

/// The strictly convex chain below the points in the given order (left turns only).
fn chain(fr: &Frame, pts: impl Iterator<Item = u32>, i: usize, j: usize, stop: &mut Stop) -> Result<Vec<u32>, HullError> {
    let mut h: Vec<u32> = Vec::new();
    for p in pts {
        stop.step()?;
        while let [.., a, b] = h[..] {
            if fr.orient2(a, b, p, i, j) > 0 {
                break;
            }
            h.pop();
            stop.step()?;
        }
        h.push(p);
    }
    Ok(h)
}

/// The other points on the edges of a chain: such a point lies between the ends of its edge in the order.
fn on_chain(
    fr: &Frame,
    pts: impl Iterator<Item = u32>,
    h: &[u32],
    i: usize,
    j: usize,
    rest: &mut Vec<(u32, At)>,
    stop: &mut Stop,
) -> Result<(), HullError> {
    let mut k = 0;
    for p in pts {
        stop.step()?;
        if h.get(k + 1) == Some(&p) {
            k += 1;
            continue;
        }
        if let (Some(&a), Some(&b)) = (h.get(k), h.get(k + 1)) {
            if p != a && fr.orient2(a, b, p, i, j) == 0 {
                rest.push((p, At::Edge(a, b)));
            }
        }
    }
    Ok(())
}
