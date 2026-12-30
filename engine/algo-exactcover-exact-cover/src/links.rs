//! The dancing links: Knuth's four-way linked matrix, with rows as ranges.
//!
//! Node 0 is the root of the list of active primary items, node 1 + i the
//! header of item i, and node 1 + items + e stands for entry e of the
//! problem. A row needs no horizontal links: its nodes are consecutive.

use crate::{filled, touched, Error, Gate, Problem};

#[derive(Clone, Copy, Default)]
struct Node {
    up: u32,
    down: u32,
    /// the header of the node's item
    head: u32,
    /// the node's option
    option: u32,
}

#[derive(Clone, Copy, Default)]
struct Head {
    left: u32,
    right: u32,
    /// the number of nodes in the item's list
    size: u32,
}

pub(crate) struct Links<'p> {
    problem: &'p Problem,
    node: Vec<Node>,
    head: Vec<Head>,
}

impl<'p> Links<'p> {
    /// All options with a primary item, or (`merged`) one of each class of
    /// equal ones.
    pub(crate) fn new(problem: &'p Problem, merged: bool, gate: &mut Gate) -> Result<Self, Error> {
        let base = problem.items + 1;
        let mut node = filled(base + problem.entry.len(), Node::default(), gate)?;
        let mut head = filled(base, Head::default(), gate)?;
        for h in 0..base {
            let me = h as u32;
            node[h] = Node { up: me, down: me, head: me, option: 0 };
            // a circular list of the root and the primary items; a secondary
            // item is a list of its own
            head[h] = if h <= problem.primary {
                Head { left: if h == 0 { problem.primary as u32 } else { me - 1 }, right: if h == problem.primary { 0 } else { me + 1 }, size: 0 }
            } else {
                Head { left: me, right: me, size: 0 }
            };
            touched();
            gate.spend(1)?;
        }
        for o in 0..problem.options() {
            touched();
            gate.spend(1)?;
            let listed = if merged { problem.copies[o] > 0 } else { problem.usable(o) };
            if !listed {
                continue;
            }
            let first = base + problem.start[o] as usize;
            for (k, &item) in problem.row(o).iter().enumerate() {
                let (x, h) = (first + k, item as usize + 1);
                touched();
                let last = node[h].up;
                node[x] = Node { up: last, down: h as u32, head: h as u32, option: o as u32 };
                node[last as usize].down = x as u32;
                node[h].up = x as u32;
                head[h].size += 1;
                gate.spend(1)?;
            }
        }
        Ok(Links { problem, node, head })
    }

    /// The active primary item with the fewest options, the first of them in
    /// a tie, as its header; None if no primary item is active.
    pub(crate) fn choose(&self, gate: &mut Gate) -> Result<Option<usize>, Error> {
        let (mut best, mut size) = (None, u32::MAX);
        let mut h = self.head[0].right as usize;
        while h != 0 && size > 0 {
            touched();
            let x = self.head[h];
            if x.size < size {
                (best, size) = (Some(h), x.size);
            }
            h = x.right as usize;
            gate.spend(1)?;
        }
        Ok(best)
    }

    pub(crate) fn down(&self, x: usize) -> usize {
        self.node[x].down as usize
    }

    pub(crate) fn option(&self, x: usize) -> u32 {
        self.node[x].option
    }

    /// The header of x's item.
    pub(crate) fn header(&self, x: usize) -> usize {
        self.node[x].head as usize
    }

    /// The number of options left in item h's list.
    pub(crate) fn size(&self, h: usize) -> u32 {
        self.head[h].size
    }

    /// The nodes of x's option.
    pub(crate) fn row(&self, x: usize) -> std::ops::Range<usize> {
        let (o, base) = (self.node[x].option as usize, self.problem.items + 1);
        base + self.problem.start[o] as usize..base + self.problem.start[o + 1] as usize
    }

    /// Takes item h out, and each of its options out of the other items' lists.
    pub(crate) fn cover(&mut self, h: usize, gate: &mut Gate) -> Result<(), Error> {
        let Head { left, right, .. } = self.head[h];
        self.head[left as usize].right = right;
        self.head[right as usize].left = left;
        let mut x = self.down(h);
        while x != h {
            let row = self.row(x);
            gate.spend(row.len() as u64)?;
            for y in row {
                touched();
                if y != x {
                    let Node { up, down, head, .. } = self.node[y];
                    self.node[up as usize].down = down;
                    self.node[down as usize].up = up;
                    self.head[head as usize].size -= 1;
                }
            }
            x = self.down(x);
        }
        Ok(())
    }

    /// Undoes `cover(h)`, when everything covered later is uncovered again.
    pub(crate) fn uncover(&mut self, h: usize, gate: &mut Gate) -> Result<(), Error> {
        let mut x = self.node[h].up as usize;
        while x != h {
            let row = self.row(x);
            gate.spend(row.len() as u64)?;
            for y in row {
                touched();
                if y != x {
                    let Node { up, down, head, .. } = self.node[y];
                    self.node[up as usize].down = y as u32;
                    self.node[down as usize].up = y as u32;
                    self.head[head as usize].size += 1;
                }
            }
            x = self.node[x].up as usize;
        }
        let Head { left, right, .. } = self.head[h];
        self.head[left as usize].right = h as u32;
        self.head[right as usize].left = h as u32;
        Ok(())
    }

    /// Covers the other items of x's option (x's own item is covered).
    pub(crate) fn take(&mut self, x: usize, gate: &mut Gate) -> Result<(), Error> {
        for y in self.row(x) {
            // one by one, not the row at once: `cover` below charges a whole
            // row, and two rows must not be waiting when the check is asked
            gate.spend(1)?;
            touched();
            if y != x {
                self.cover(self.header(y), gate)?;
            }
        }
        Ok(())
    }

    /// Undoes `take(x)`.
    pub(crate) fn untake(&mut self, x: usize, gate: &mut Gate) -> Result<(), Error> {
        for y in self.row(x).rev() {
            gate.spend(1)?;
            touched();
            if y != x {
                self.uncover(self.header(y), gate)?;
            }
        }
        Ok(())
    }
}
