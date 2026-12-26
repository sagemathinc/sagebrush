//! Bisecting k-means: the worst leaf is split in two until there are k.
use crate::data::{distance, largest, mean_variance, restore, shape, shift_for, size, times, Finder, Weights};
use crate::num::{add_row, by_piece, copy, filled, scaled, Meter, Sum, PIECE};
use crate::{Error, Points, Stop, MAX_LEAVES};
use std::borrow::Cow;

/// Which leaf is split next.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Largest {
    Inertia,
    /// The number of points, whatever their weights.
    Size,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BisectingOptions {
    pub split: Largest,
    /// 2-means runs for each split, each with its own start.
    pub trials: usize,
    pub max_iter: u32,
    /// The 2-means runs stop when the squared moves of both centres add up to no more than this times the mean variance of the columns of all points.
    pub tol: f64,
    /// `tol` is that bound itself, as in scikit-learn's BisectingKMeans.
    pub absolute_tol: bool,
}

impl Default for BisectingOptions {
    fn default() -> Self {
        BisectingOptions { split: Largest::Inertia, trials: 1, max_iter: 300, tol: 0.0, absolute_tol: false }
    }
}

/// How a leaf was split.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Split {
    /// Its number among the leaves of that moment, from the left.
    pub leaf: usize,
    /// The trial that was kept.
    pub trial: usize,
    /// The rows that trial started from.
    pub start: [u32; 2],
    pub iterations: u32,
    pub stop: Stop,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Bisecting {
    /// The leaf of each point, numbered from the left.
    pub labels: Vec<u32>,
    /// One row for each leaf: fewer than k when no leaf with two different points of positive weight was left.
    pub centers: Vec<f64>,
    /// Of each leaf.
    pub inertias: Vec<f64>,
    pub sizes: Vec<usize>,
    pub inertia: f64,
    pub splits: Vec<Split>,
    pub tree: Tree,
}

/// The tree of the splits. Node 0 is the root.
#[derive(Clone, Debug, PartialEq)]
pub struct Tree {
    d: usize,
    /// For each node its two children, or its leaf number.
    nodes: Vec<Node>,
    /// The centres of the nodes, divided by 2^shift.
    centers: Vec<f64>,
    shift: i32,
    /// The largest |value| of the points of the fit.
    top: f64,
    leaves: usize,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Node {
    Split([u32; 2]),
    Leaf(u32),
}

impl Tree {
    pub fn nodes(&self) -> &[Node] {
        &self.nodes
    }
    pub fn leaves(&self) -> usize {
        self.leaves
    }
    pub fn columns(&self) -> usize {
        self.d
    }
    /// The centre of a node, which decides at its parent.
    pub fn center(&self, node: usize) -> Option<Vec<f64>> {
        let row = self.centers.chunks_exact(self.d).nth(node)?;
        let mut out = Vec::new();
        out.try_reserve_exact(self.d).ok()?;
        out.extend(row.iter().map(|x| scaled(*x, self.shift).clamp(-f64::MAX, f64::MAX)));
        Some(out)
    }
    /// All there is of the tree, for a caller who keeps it as arrays: the nodes, their centres divided by 2^shift, `shift`, and the largest |value| of the fit.
    pub fn into_parts(self) -> (Vec<Node>, Vec<f64>, i32, f64) {
        (self.nodes, self.centers, self.shift, self.top)
    }
    /// The tree of these parts, or `Shape` if they aren't those of one: children come after their parent, each node but the first is one node's child,
    /// and the leaves have the numbers from 0 on.
    pub fn from_parts(columns: usize, nodes: Vec<Node>, centers: Vec<f64>, shift: i32, top: f64, cancel: &mut dyn FnMut() -> bool) -> Result<Tree, Error> {
        let meter = &mut Meter::new(cancel)?;
        let count = nodes.len();
        let leaves = count.div_ceil(2);
        if columns == 0 || count % 2 == 0 || count.checked_mul(columns) != Some(centers.len()) || !(top >= 0.0 && top.is_finite()) || shift != shift_for(top) {
            return Err(Error::Shape);
        }
        largest(&centers, meter)?;
        let (mut child, mut leaf) = (filled(false, count, meter)?, filled(false, leaves, meter)?);
        for (i, node) in nodes.iter().enumerate() {
            let fresh = match *node {
                Node::Split(both) => both.iter().all(|&c| c as usize > i && child.get_mut(c as usize).is_some_and(|seen| !std::mem::replace(seen, true))),
                Node::Leaf(j) => leaf.get_mut(j as usize).is_some_and(|seen| !std::mem::replace(seen, true)),
            };
            if !fresh {
                return Err(Error::Shape);
            }
            meter.add(1)?;
        }
        // (count = 2 leaves - 1, and each split has two children of its own: so every node but the first is reached)
        if !leaf.iter().all(|seen| *seen) {
            return Err(Error::Shape);
        }
        Ok(Tree { d: columns, nodes, centers, shift, top, leaves })
    }
    /// The centres of the nodes divided by 2^shift, and those of the leaves ready for the search.
    fn at(&self, shift: i32, meter: &mut Meter) -> Result<(Cow<'_, [f64]>, Finder<'static>), Error> {
        let d = self.d;
        let centers = times(&self.centers, self.shift - shift, meter)?;
        let mut leaf = filled(0f64, self.leaves * d, meter)?;
        for (node, c) in self.nodes.iter().zip(centers.chunks_exact(d)) {
            if let Node::Leaf(j) = node {
                let to = &mut leaf[*j as usize * d..(*j as usize + 1) * d];
                by_piece(d, meter, |r| to[r.clone()].copy_from_slice(&c[r]))?;
            }
            meter.add(d)?;
        }
        Ok((centers, Finder::new(leaf, d, meter)?))
    }
    /// For each point the leaf reached by going to the nearer child each time (the left one if equal), and the leaf whose centre is nearest (the smallest number if equal).
    /// The answer for a point does not depend on the other points of the call.
    pub fn predict(&self, values: &[f64], rows: usize, cancel: &mut dyn FnMut() -> bool) -> Result<(Vec<u32>, Vec<u32>), Error> {
        let d = self.d;
        if rows.checked_mul(d) != Some(values.len()) {
            return Err(Error::Shape);
        }
        let meter = &mut Meter::new(cancel)?;
        largest(values, meter)?;
        // Each row has its own scale: on one scale for all of them a huge row would let the distances of the others underflow. For the points of the
        // fit it is that of the fit; the centres on the last other scale are kept.
        let fit = self.at(self.shift, meter)?;
        let mut other = None;
        let mut own = filled(0f64, d, meter)?;
        let (mut down, mut near) = (filled(0u32, rows, meter)?, filled(0u32, rows, meter)?);
        for ((x, a), b) in values.chunks_exact(d).zip(&mut down).zip(&mut near) {
            let mut top = self.top;
            by_piece(d, meter, |r| top = x[r].iter().fold(top, |m, x| m.max(x.abs())))?;
            let shift = shift_for(top);
            let (centers, find) = if shift == self.shift {
                &fit
            } else {
                match other.take() {
                    Some((s, c)) if s == shift => &other.insert((s, c)).1,
                    _ => &other.insert((shift, self.at(shift, meter)?)).1,
                }
            };
            let x = if shift == 0 {
                x
            } else {
                by_piece(d, meter, |r| own[r.clone()].iter_mut().zip(&x[r]).for_each(|(o, x)| *o = scaled(*x, -shift)))?;
                meter.add(4 * d)?;
                &own[..]
            };
            *b = find.nearest(x, meter)?.0;
            let mut at = 0;
            while let Node::Split(children) = self.nodes[at] {
                let [l, r] = children.map(|c| &centers[c as usize * d..(c as usize + 1) * d]);
                at = children[usize::from(distance(x, r, meter)? < distance(x, l, meter)?)] as usize;
                meter.add(2 * d)?;
            }
            if let Node::Leaf(j) = self.nodes[at] {
                *a = j;
            }
            meter.add(d)?;
        }
        Ok((down, near))
    }
}

/// The points order[from..to].
#[derive(Clone, Copy)]
struct Leaf {
    node: u32,
    from: usize,
    to: usize,
    inertia: f64,
    /// Two different points of positive weight, if it has them.
    splits: Option<[u32; 2]>,
}

struct Work<'a> {
    x: &'a [f64],
    d: usize,
    w: &'a Weights,
    limit: f64,
    max_iter: u32,
}

/// One state of 2-means: the sides are the nearer centre of each point, and both have weight.
struct Pair {
    centers: Vec<f64>,
    right: Vec<bool>,
    inertia: [Sum; 2],
    sums: Vec<Sum>,
    weights: [Sum; 2],
}

impl Pair {
    fn total(&self) -> f64 {
        let mut s = self.inertia[0];
        s.add_sum(self.inertia[1]);
        s.value()
    }
}

/// `draws`: two numbers in [0, 1) for each trial of each of the k - 1 splits, split by split. `cancel` returning true stops the work.
pub fn bisecting(
    points: &Points,
    sample_weights: Option<&[f64]>,
    k: usize,
    draws: &[f64],
    options: &BisectingOptions,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Bisecting, Error> {
    shape(points, k)?;
    let (n, d) = (points.rows, points.columns);
    let o = options;
    if o.max_iter == 0 || o.trials == 0 || !(o.tol >= 0.0 && o.tol.is_finite()) {
        return Err(Error::BadOption);
    }
    if sample_weights.is_some_and(|w| w.len() != n) {
        return Err(Error::Shape);
    }
    if (k - 1).checked_mul(o.trials).and_then(|t| t.checked_mul(2)) != Some(draws.len()) {
        return Err(Error::BadDraw);
    }
    size(points)?;
    if k as u64 > MAX_LEAVES {
        return Err(Error::TooLarge);
    }
    let meter = &mut Meter::new(cancel)?;
    for part in draws.chunks(1 << 16) {
        if part.iter().any(|u| !(0.0..1.0).contains(u)) {
            return Err(Error::BadDraw);
        }
        meter.add(part.len())?;
    }
    let top = largest(points.values, meter)?;
    let shift = shift_for(top);
    let x = times(points.values, -shift, meter)?;
    let w = Weights::new(sample_weights, None, scaled(top, -shift), meter)?;
    let limit = match o.tol {
        0.0 => 0.0,
        tol if o.absolute_tol => scaled(tol, -2 * shift),
        tol => tol * mean_variance(&x, d, meter)?,
    };
    let work = Work { x: &x, d, w: &w, limit, max_iter: o.max_iter };

    let mut order = filled(0u32, n, meter)?;
    for (at, part) in order.chunks_mut(1 << 16).enumerate() {
        part.iter_mut().enumerate().for_each(|(i, r)| *r = ((at << 16) + i) as u32);
        meter.add(part.len())?;
    }
    let mut spare = filled(0u32, n, meter)?;
    let nodes_most = 2 * k - 1;
    let mut nodes = Vec::new();
    nodes.try_reserve_exact(nodes_most).map_err(|_| Error::OutOfMemory)?;
    let mut centers = Vec::new();
    centers.try_reserve_exact(nodes_most.checked_mul(d).ok_or(Error::TooLarge)?).map_err(|_| Error::OutOfMemory)?;
    let mut leaves: Vec<Leaf> = Vec::new();
    leaves.try_reserve_exact(k).map_err(|_| Error::OutOfMemory)?;
    let mut splits: Vec<Split> = Vec::new();
    splits.try_reserve_exact(k - 1).map_err(|_| Error::OutOfMemory)?;

    nodes.push(Node::Leaf(0));
    let mean = work.mean(&order, meter)?;
    let mut inertia = Sum::default();
    for (i, row) in x.chunks_exact(d).enumerate() {
        inertia.add(w.for_square(i) * distance(row, &mean, meter)?);
        meter.add(d)?;
    }
    append(&mut centers, &mean, meter)?;
    leaves.push(Leaf { node: 0, from: 0, to: n, inertia: inertia.value(), splits: work.two_points(&order, meter)? });

    while leaves.len() < k {
        let mut worst: Option<usize> = None;
        for (j, l) in leaves.iter().enumerate() {
            meter.add(1)?;
            let more = |m: usize| match o.split {
                Largest::Inertia => l.inertia > leaves[m].inertia,
                Largest::Size => l.to - l.from > leaves[m].to - leaves[m].from,
            };
            if l.splits.is_some() && worst.is_none_or(more) {
                worst = Some(j);
            }
        }
        let Some(at) = worst else { break };
        let leaf = leaves[at];
        let Some(other) = leaf.splits else { break };
        let rows = &mut order[leaf.from..leaf.to];
        let mut best: Option<(Pair, f64, Split)> = None;
        for trial in 0..o.trials {
            let u = &draws[(splits.len() * o.trials + trial) * 2..][..2];
            let start = work.start(rows, u, other, meter)?;
            let Some((pair, iterations, stop)) = work.two_means(rows, start, meter)? else { continue };
            let total = pair.total();
            if best.as_ref().is_none_or(|b| total < b.1 * (1.0 - 1e-6)) {
                best = Some((pair, total, Split { leaf: at, trial, start, iterations, stop }));
            }
        }
        let Some((pair, _, split)) = best else {
            leaves[at].splits = None; // not reached: see `two_means`
            continue;
        };
        splits.push(split);
        // the rows of each side in rising order, the left side first
        let (mut left, mut right) = (0, 0);
        for (q, (i, r)) in rows.iter().zip(&pair.right).enumerate() {
            if *r {
                spare[right] = *i;
                right += 1;
            } else {
                spare[n - 1 - left] = *i;
                left += 1;
            }
            if q & 0xffff == 0xffff {
                meter.add(1 << 16)?;
            }
        }
        for (from, part) in spare[n - left..].rchunks(PIECE).zip(rows[..left].chunks_mut(PIECE)) {
            part.iter_mut().zip(from.iter().rev()).for_each(|(r, i)| *r = *i);
            meter.add(part.len())?;
        }
        copy(&mut rows[left..], &spare[..right], meter)?;
        let child = nodes.len() as u32;
        nodes[leaf.node as usize] = Node::Split([child, child + 1]);
        nodes.extend([Node::Leaf(0), Node::Leaf(0)]);
        append(&mut centers, &pair.centers, meter)?;
        let middle = leaf.from + left;
        let make = |node, from, to, inertia, splits| Leaf { node, from, to, inertia, splits };
        let a = make(child, leaf.from, middle, pair.inertia[0].value(), work.two_points(&order[leaf.from..middle], meter)?);
        let b = make(child + 1, middle, leaf.to, pair.inertia[1].value(), work.two_points(&order[middle..leaf.to], meter)?);
        leaves[at] = a;
        leaves.insert(at + 1, b);
    }

    let count = leaves.len();
    let mut out = Bisecting {
        labels: filled(0u32, n, meter)?,
        centers: filled(0f64, count * d, meter)?,
        inertias: filled(0f64, count, meter)?,
        sizes: filled(0usize, count, meter)?,
        inertia: 0.0,
        splits,
        tree: Tree { d, nodes, centers, shift, top, leaves: count },
    };
    let mut total = Sum::default();
    for (j, l) in leaves.iter().enumerate() {
        out.tree.nodes[l.node as usize] = Node::Leaf(j as u32);
        for part in order[l.from..l.to].chunks(1 << 16) {
            part.iter().for_each(|i| out.labels[*i as usize] = j as u32);
            meter.add(part.len())?;
        }
        copy(&mut out.centers[j * d..(j + 1) * d], &out.tree.centers[l.node as usize * d..(l.node as usize + 1) * d], meter)?;
        total.add(l.inertia);
        out.inertias[j] = w.inertia(l.inertia, shift);
        out.sizes[j] = l.to - l.from;
        meter.add(1)?;
    }
    restore(&mut out.centers, shift, meter)?;
    out.inertia = w.inertia(total.value(), shift);
    Ok(out)
}

/// Within the room reserved.
fn append(to: &mut Vec<f64>, row: &[f64], meter: &mut Meter) -> Result<(), Error> {
    for part in row.chunks(1 << 16) {
        to.extend_from_slice(part);
        meter.add(part.len())?;
    }
    Ok(())
}

impl Work<'_> {
    fn row(&self, i: u32) -> &[f64] {
        &self.x[i as usize * self.d..(i as usize + 1) * self.d]
    }
    fn weight(&self, i: u32) -> f64 {
        self.w.at(i as usize)
    }
    fn mean(&self, rows: &[u32], meter: &mut Meter) -> Result<Vec<f64>, Error> {
        let mut sums = filled(Sum::default(), self.d, meter)?;
        let mut total = Sum::default();
        for &i in rows {
            let w = self.weight(i);
            total.add(w);
            add_row(&mut sums, self.row(i), w, meter)?;
            meter.add(2 * self.d)?;
        }
        let mut out = filled(0f64, self.d, meter)?;
        by_piece(self.d, meter, |r| out[r.clone()].iter_mut().zip(&sums[r]).for_each(|(o, s)| *o = s.over(total)))?;
        meter.add(self.d)?;
        Ok(out)
    }
    /// The first row of positive weight and the first one that differs from it.
    fn two_points(&self, rows: &[u32], meter: &mut Meter) -> Result<Option<[u32; 2]>, Error> {
        let mut first = None;
        for &i in rows {
            meter.add(1)?;
            if self.weight(i) > 0.0 {
                let f = *first.get_or_insert(i);
                if self.differ(f, i, meter)? {
                    return Ok(Some([f, i]));
                }
            }
        }
        Ok(None)
    }
    /// Is D(x_i, x_j) > 0?
    fn differ(&self, i: u32, j: u32, meter: &mut Meter) -> Result<bool, Error> {
        meter.add(self.d)?;
        Ok(i != j && distance(self.row(i), self.row(j), meter)? > 0.0)
    }
    /// Two different points of positive weight, each drawn by weight: the second among those that differ from the first.
    /// `other` where there is none (D can underflow between neighbours of points that differ).
    fn start(&self, rows: &[u32], u: &[f64], other: [u32; 2], meter: &mut Meter) -> Result<[u32; 2], Error> {
        let Some(first) = self.draw(rows, u[0], None, meter)? else { return Ok(other) };
        Ok(self.draw(rows, u[1], Some(first), meter)?.map_or(other, |second| [first, second]))
    }
    /// The first row whose running weight is above u times the whole, over the rows different from `not`.
    fn draw(&self, rows: &[u32], u: f64, not: Option<u32>, meter: &mut Meter) -> Result<Option<u32>, Error> {
        let mut total = Sum::default();
        let mut last = None;
        for &i in rows {
            if self.open(i, not, meter)? {
                total.add(self.weight(i));
                last = Some(i);
            }
        }
        let goal = u * total.value();
        let mut run = Sum::default();
        for &i in rows {
            if self.open(i, not, meter)? {
                run.add(self.weight(i));
                if run.value() > goal {
                    return Ok(Some(i));
                }
            }
        }
        Ok(last)
    }
    fn open(&self, i: u32, not: Option<u32>, meter: &mut Meter) -> Result<bool, Error> {
        meter.add(1)?;
        Ok(self.weight(i) > 0.0 && not.map_or(Ok(true), |f| self.differ(f, i, meter))?)
    }
    /// The sides for these two centres, and all their sums; none if one side has no weight.
    fn sides(&self, rows: &[u32], centers: Vec<f64>, meter: &mut Meter) -> Result<Option<Pair>, Error> {
        let d = self.d;
        let mut p = Pair { centers, right: filled(false, rows.len(), meter)?, inertia: Default::default(), sums: filled(Sum::default(), 2 * d, meter)?, weights: Default::default() };
        for (&i, right) in rows.iter().zip(&mut p.right) {
            let x = self.row(i);
            let (a, b) = (distance(x, &p.centers[..d], meter)?, distance(x, &p.centers[d..], meter)?);
            *right = b < a;
            let (s, t) = if *right { (1, b) } else { (0, a) };
            let w = self.weight(i);
            p.inertia[s].add(self.w.for_square(i as usize) * t);
            p.weights[s].add(w);
            add_row(&mut p.sums[s * d..(s + 1) * d], x, w, meter)?;
            meter.add(4 * d)?;
        }
        Ok(p.weights.iter().all(|w| w.value() > 0.0).then_some(p))
    }
    fn two_means(&self, rows: &[u32], start: [u32; 2], meter: &mut Meter) -> Result<Option<(Pair, u32, Stop)>, Error> {
        let d = self.d;
        let mut c = filled(0f64, 2 * d, meter)?;
        for (to, i) in c.chunks_exact_mut(d).zip(start) {
            let row = self.row(i);
            by_piece(d, meter, |r| to[r.clone()].copy_from_slice(&row[r]))?;
        }
        meter.add(2 * d)?;
        // Each start point has distance 0 to its own centre and more to the other one, so both sides have weight.
        let Some(mut now) = self.sides(rows, c, meter)? else { return Ok(None) };
        let mut t = 0;
        loop {
            t += 1;
            let mut c = filled(0f64, 2 * d, meter)?;
            for s in 0..2 {
                let (to, sums) = (&mut c[s * d..(s + 1) * d], &now.sums[s * d..(s + 1) * d]);
                by_piece(d, meter, |r| to[r.clone()].iter_mut().zip(&sums[r]).for_each(|(c, x)| *c = x.over(now.weights[s])))?;
            }
            meter.add(2 * d)?;
            if c == now.centers {
                return Ok(Some((now, t, Stop::Fixed)));
            }
            let moved = distance(&c[..d], &now.centers[..d], meter)? + distance(&c[d..], &now.centers[d..], meter)?;
            let Some(next) = self.sides(rows, c, meter)? else { return Ok(Some((now, t, Stop::Rounding))) };
            now = next;
            if moved <= self.limit {
                return Ok(Some((now, t, Stop::Tolerance)));
            }
            if t == self.max_iter {
                return Ok(Some((now, t, Stop::MaxIter)));
            }
        }
    }
}
