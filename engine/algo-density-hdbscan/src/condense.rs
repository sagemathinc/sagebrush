//! The condensed tree: the hierarchy with every part of fewer than m points falling out of its cluster.
use crate::util::{with_room, Ticker};
use crate::{Error, Hierarchy};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Row {
    /// A cluster: the number of points for the root, then one more for each.
    pub parent: usize,
    /// A point, or a cluster.
    pub child: usize,
    pub height: f64,
    /// `1/height`.
    pub lambda: f64,
    pub size: usize,
}

pub fn condense(h: &Hierarchy, m: usize, t: &mut Ticker) -> Result<Vec<Row>, Error> {
    let n = h.n;
    let mut rows: Vec<Row> = with_room(2 * n)?;
    let mut next = n + 1;
    // (node, its cluster), breadth first.
    let mut queue: Vec<(u32, u32)> = with_room(n)?;
    let mut fall: Vec<u32> = with_room(2 * n)?;
    queue.push(((n + h.heights.len() - 1) as u32, n as u32));
    let mut head = 0;
    while head < queue.len() {
        let (node, parent) = (queue[head].0 as usize, queue[head].1 as usize);
        head += 1;
        let height = h.heights[node - n];
        let lambda = 1.0 / height;
        let children = h.below(node);
        t.tick(children.len())?;
        let big = children.iter().filter(|&&c| h.count(c) >= m).count();
        for &c in children {
            let size = h.count(c);
            if size >= m {
                // m >= 2, so this is a node and not a point.
                if big >= 2 {
                    rows.push(Row { parent, child: next, height, lambda, size });
                    queue.push((c as u32, next as u32));
                    next += 1;
                } else {
                    queue.push((c as u32, parent as u32));
                }
                continue;
            }
            t.tick(2 * size)?;
            fall.clear();
            fall.push(c as u32);
            let mut at = 0;
            while at < fall.len() {
                let c = fall[at] as usize;
                at += 1;
                if c < n {
                    rows.push(Row { parent, child: c, height, lambda, size: 1 });
                }
                fall.extend(h.below(c).iter().map(|&x| x as u32));
            }
        }
    }
    Ok(rows)
}
