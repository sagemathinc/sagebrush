//! The single linkage hierarchy from the edges of a minimum spanning tree.
use crate::util::{filled, with_room, Ticker};
use crate::{Convention, Edge, Error, Path};

/// Node `v` (points are 0..n, nodes n, n+1, ..., by height; the last one is the top) has the children `children[start[v-n]..start[v-n+1]]`.
#[derive(Clone, Debug, PartialEq)]
pub struct Hierarchy {
    pub n: usize,
    pub heights: Vec<f64>,
    pub sizes: Vec<usize>,
    pub start: Vec<usize>,
    pub children: Vec<usize>,
}

impl Hierarchy {
    /// None if there is no such node. A point has no children.
    pub fn children(&self, node: usize) -> Option<&[usize]> {
        match node.checked_sub(self.n) {
            Some(v) => self.children.get(*self.start.get(v)?..*self.start.get(v.checked_add(1)?)?),
            None => Some(&[]),
        }
    }
    /// The number of points; None if there is no such node.
    pub fn size(&self, node: usize) -> Option<usize> {
        node.checked_sub(self.n).map_or(Some(1), |v| self.sizes.get(v).copied())
    }
    /// The same two for a node that exists.
    pub(crate) fn below(&self, node: usize) -> &[usize] {
        self.children(node).unwrap_or(&[])
    }
    pub(crate) fn count(&self, node: usize) -> usize {
        self.size(node).unwrap_or(0)
    }
}

pub struct Union {
    up: Vec<u32>,
    size: Vec<u32>,
}
impl Union {
    pub fn new(n: usize) -> Result<Self, Error> {
        let mut up = with_room(n)?;
        up.extend(0..n as u32);
        Ok(Union { up, size: filled(n, 1)? })
    }
    pub fn find(&mut self, mut i: usize) -> usize {
        while self.up[i] as usize != i {
            self.up[i] = self.up[self.up[i] as usize];
            i = self.up[i] as usize;
        }
        i
    }
    /// False if they were joined already.
    pub fn join(&mut self, a: usize, b: usize) -> bool {
        let (mut a, mut b) = (self.find(a), self.find(b));
        if a == b {
            return false;
        }
        if self.size[a] < self.size[b] {
            (a, b) = (b, a);
        }
        self.up[b] = a as u32;
        self.size[a] += self.size[b];
        true
    }
}

pub fn build(mst: &[Edge], convention: Convention, t: &mut Ticker) -> Result<Hierarchy, Error> {
    let n = mst.len() + 1;
    t.tick(n)?;
    let mut by_weight: Vec<u32> = with_room(n - 1)?;
    by_weight.extend(0..mst.len() as u32);
    // Ends that `sort_unstable` can't mix up: equal weights stay in the given order.
    by_weight.sort_unstable_by(|&x, &y| mst[x as usize].weight.total_cmp(&mst[y as usize].weight).then(x.cmp(&y)));
    let mut h = Hierarchy { n, heights: with_room(n - 1)?, sizes: with_room(n - 1)?, start: with_room(n)?, children: with_room(2 * n - 2)? };
    h.start.push(0);
    let mut union = Union::new(n)?;
    // By root of a component: its node and its smallest point.
    let mut node: Vec<u32> = with_room(n)?;
    node.extend(0..n as u32);
    if let Convention::ScikitLearn(path) = convention {
        for &e in &by_weight {
            t.tick(4)?;
            let Edge { a, b, weight } = mst[e as usize];
            // Prim's order: the point added before b is the new point of the edge before, or point 0.
            let a = match path {
                Path::Prims => a,
                Path::Brute => e.checked_sub(1).map_or(0, |before| mst[before as usize].b),
            };
            let (x, y) = (node[union.find(a)] as usize, node[union.find(b)] as usize);
            h.children.extend([x, y]);
            h.start.push(h.children.len());
            h.sizes.push(h.count(x) + h.count(y));
            h.heights.push(weight);
            union.join(a, b);
            node[union.find(b)] = (n + h.heights.len() - 1) as u32;
        }
        return Ok(h);
    }
    let mut low: Vec<u32> = with_room(n)?;
    low.extend(0..n as u32);
    // (smallest point of the new component, of the old one, its node, its root), for the components that a height joins.
    let mut parts: Vec<(u32, u32, u32, u32)> = with_room(2 * n - 2)?;
    let mut from = 0;
    while from < by_weight.len() {
        let height = mst[by_weight[from] as usize].weight;
        let len = by_weight[from..].iter().take_while(|&&e| mst[e as usize].weight == height).count();
        let group = &by_weight[from..from + len];
        from += len;
        parts.clear();
        for &e in group {
            t.tick(8)?;
            for end in [mst[e as usize].a, mst[e as usize].b] {
                let r = union.find(end);
                parts.push((0, low[r], node[r], r as u32));
            }
        }
        for &e in group {
            t.tick(4)?;
            union.join(mst[e as usize].a, mst[e as usize].b);
        }
        for p in &parts {
            t.tick(4)?;
            let r = union.find(p.3 as usize);
            low[r] = low[r].min(p.1);
        }
        for p in &mut parts {
            t.tick(4)?;
            p.0 = low[union.find(p.3 as usize)];
        }
        parts.sort_unstable();
        parts.dedup();
        for (i, p) in parts.iter().enumerate() {
            t.tick(4)?;
            h.children.push(p.2 as usize);
            if parts.get(i + 1).map_or(true, |q| q.0 != p.0) {
                let first = h.start[h.start.len() - 1];
                h.sizes.push(h.children[first..].iter().map(|&c| h.count(c)).sum());
                h.start.push(h.children.len());
                h.heights.push(height);
                node[union.find(p.3 as usize)] = (n + h.heights.len() - 1) as u32;
            }
        }
    }
    Ok(h)
}
