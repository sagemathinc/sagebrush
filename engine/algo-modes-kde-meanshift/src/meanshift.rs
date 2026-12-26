//! Mean shift clustering: flat window as in scikit-learn's MeanShift, and a Gaussian window.
use crate::exact::excess;
use crate::fmath::{exp_neg, ln, pow2, Dd, Scaled, U};
use crate::kde::{constant, Kernel};
use crate::tree::{check_points, check_values, push, room, sort, zeros, Tree, Unit, Work, BIG_EXP, LEAF};
use crate::{Cancel, Error, MAX_POINTS};
use std::cmp::Ordering;

/// Where the paths start.
#[derive(Clone, Copy, Debug)]
pub enum Seeds<'a> {
    /// Every point.
    All,
    /// These, row by row.
    Given(&'a [f64]),
    /// The bins round(x/h) h holding at least this many points.
    Bins(usize),
}

#[derive(Clone, Copy, Debug)]
pub struct FlatOptions<'a> {
    pub seeds: Seeds<'a>,
    /// Rounds after the first before a path is cut off.
    pub max_iter: usize,
    /// false: a point farther than h from every mode gets the label -1.
    pub cluster_all: bool,
}

impl Default for FlatOptions<'_> {
    fn default() -> Self {
        FlatOptions { seeds: Seeds::All, max_iter: 300, cluster_all: true }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct MeanShift {
    /// Row by row, by decreasing count.
    pub modes: Vec<f64>,
    /// Size of the last window averaged, per mode.
    pub counts: Vec<usize>,
    pub labels: Vec<i64>,
    /// Largest number of rounds of any path (as n_iter_ in scikit-learn).
    pub iterations: usize,
    /// Paths ended by max_iter without a short last step.
    pub unconverged: usize,
}

/// Mean over the points of the distance to the k-th nearest, itself included,
/// k = max(1, floor(quantile n)), the product rounded to a double first.
pub fn estimate_bandwidth(
    data: &[f64],
    d: usize,
    quantile: f64,
    cancel: Cancel,
) -> Result<f64, Error> {
    let n = check_points(data, d)?;
    if !(0.0..=1.0).contains(&quantile) {
        return Err(Error::BadParameter);
    }
    let k = ((n as f64 * quantile) as usize).clamp(1, n);
    let work = Work::new(cancel, d);
    let big = data.iter().fold(0.0f64, |a, x| a.max(x.abs()));
    if big == 0.0 || k == 1 {
        return Ok(0.0);
    }
    // 2^-e must be a double, also where all coordinates are subnormal
    let e = Scaled::new(big).e.max(-1023);
    let s = pow2(-e);
    let tree = Tree::all(data, d, &work)?;
    let mut q = zeros(d)?;
    let mut last = zeros(d)?;
    let mut near: Vec<f64> = room(n)?;
    let mut radius = f64::NAN;
    let mut total = Dd::default();
    for p in 0..n {
        let mut step = 0.0;
        for (j, x) in tree.point(p).enumerate() {
            q[j] = x;
            let t = (x - last[j]) * s;
            step += t * t;
        }
        last.copy_from_slice(&q);
        let step = f64::sqrt(step);
        // |r_k(x) - r_k(y)| <= |x - y|, with room for rounding; verified by counting
        let (lo, hi) = (((radius - step) * (1.0 - 1e-9)).max(0.0), (radius + step) * (1.0 + 1e-9));
        let mut found = None;
        if hi.is_finite() {
            found = kth(&tree, &q, s, k, (lo * lo, hi * hi), &mut near, &work)?;
        }
        if found.is_none() {
            found = kth(&tree, &q, s, k, (0.0, f64::INFINITY), &mut near, &work)?;
        }
        radius = found.unwrap_or(0.0).sqrt();
        total = total.add_f(radius);
    }
    let mean = Scaled::new(total.div_count(n).max(f64::MIN_POSITIVE));
    if total.hi == 0.0 {
        return Ok(0.0);
    }
    Ok(Scaled { m: mean.m, e: mean.e + e }.value())
}

/// The k-th smallest computed squared distance, if it lies in [lo, hi].
fn kth(
    tree: &Tree,
    q: &[f64],
    s: f64,
    k: usize,
    (lo, hi): (f64, f64),
    near: &mut Vec<f64>,
    work: &Work,
) -> Result<Option<f64>, Error> {
    near.clear();
    let mut below = 0usize;
    let mut stack = vec![0u32];
    while let Some(c) = stack.pop() {
        let node = tree.node(c);
        work.tick(1)?;
        let (a, b) = tree.box_range(c, q, s);
        if a > hi {
            continue;
        }
        if b < lo {
            below += node.len();
        } else if node.is_leaf() {
            work.tick(LEAF)?;
            let mut r2 = [0.0; LEAF];
            let len = tree.leaf_dist(node, q, s, &mut r2);
            for &r in &r2[..len] {
                if r < lo {
                    below += 1;
                } else if r <= hi {
                    near.push(r);
                }
            }
        } else {
            stack.push(node.right);
            stack.push(node.left);
        }
    }
    if below >= k || below + near.len() < k {
        return Ok(None);
    }
    work.tick(near.len())?;
    let (_, x, _) = near.select_nth_unstable_by(k - below - 1, |a, b| a.total_cmp(b));
    Ok(Some(*x))
}

/// The bins round(x/h), halves to even, with at least `min_count` points, times h, in the order of
/// their first points; the points themselves if there are as many such bins as points.
pub fn bin_seeds(
    data: &[f64],
    d: usize,
    h: f64,
    min_count: usize,
    cancel: Cancel,
) -> Result<Vec<f64>, Error> {
    let n = check_points(data, d)?;
    Unit::new(h)?;
    if min_count == 0 {
        return Err(Error::BadParameter);
    }
    let work = Work::new(cancel, d);
    let mut bins = room(data.len())?;
    for (i, &x) in data.iter().enumerate() {
        if i % d == 0 {
            work.tick(1)?;
        }
        let b = (x / h).round_ties_even() + 0.0;
        if (b * h).abs() > pow2(BIG_EXP) || !b.is_finite() {
            return Err(Error::Range);
        }
        bins.push(b);
    }
    let row = |i: u32| &bins[i as usize * d..][..d];
    let mut order: Vec<u32> = room(n)?;
    order.extend(0..n as u32);
    sort(&mut order, &work, |a, b| compare(row(a), row(b)).then(a.cmp(&b)))?;
    work.tick(n)?;
    let mut first: Vec<u32> = Vec::new();
    for c in order.chunk_by(|&a, &b| row(a) == row(b)) {
        work.tick(c.len())?;
        if c.len() >= min_count {
            push(&mut first, c[0])?;
        }
    }
    if first.len() == n {
        let mut v = room(data.len())?;
        v.extend_from_slice(data);
        return Ok(v);
    }
    sort(&mut first, &work, |a, b| a.cmp(&b))?;
    let mut out = room(first.len() * d)?;
    for i in first {
        work.tick(1)?;
        out.extend(row(i).iter().map(|b| b * h));
    }
    Ok(out)
}

/// Lexicographic order of rows without NaN.
fn compare(a: &[f64], b: &[f64]) -> Ordering {
    a.partial_cmp(b).unwrap_or(Ordering::Equal)
}

/// The rows from which the paths start.
fn seed_rows(
    data: &[f64],
    d: usize,
    h: f64,
    seeds: Seeds,
    cancel: Cancel,
) -> Result<Option<Vec<f64>>, Error> {
    Ok(match seeds {
        Seeds::All => None,
        Seeds::Bins(c) => Some(bin_seeds(data, d, h, c, cancel)?),
        Seeds::Given(s) => {
            if s.len() % d != 0 {
                return Err(Error::Shape);
            }
            if s.len() / d > MAX_POINTS {
                return Err(Error::TooLarge);
            }
            check_values(s)?;
            let mut v = room(s.len())?;
            v.extend_from_slice(s);
            Some(v)
        }
    })
}

/// Windows |x - m| <= h and their sums.
struct Windows<'a> {
    tree: &'a Tree,
    unit: Unit,
    /// d sums per node, by the recursion of `rec`.
    sums: Vec<Dd>,
}

impl<'a> Windows<'a> {
    fn new(tree: &'a Tree, unit: Unit, work: &Work) -> Result<Self, Error> {
        let d = tree.d;
        let mut sums = room(tree.nodes.len() * d)?;
        sums.resize(tree.nodes.len() * d, Dd::default());
        for k in (0..tree.nodes.len()).rev() {
            let node = tree.nodes[k];
            work.tick(LEAF)?;
            for j in 0..d {
                sums[k * d + j] = if node.is_leaf() {
                    let col = &tree.cols[j * tree.n + node.start as usize..][..node.len()];
                    col[1..].iter().fold(Dd::from(col[0]), |s, &x| s.add_f(x))
                } else {
                    sums[node.left as usize * d + j].add(sums[node.right as usize * d + j])
                };
            }
        }
        Ok(Windows { tree, unit, sums })
    }

    /// Number of points in the window at q; their sum goes to the first d places of `out`
    /// (nothing is written if there are none). `out` has d places for each level below.
    fn rec(&self, k: u32, q: &[f64], out: &mut [Dd], work: &Work) -> Result<usize, Error> {
        let d = self.tree.d;
        let hh = self.unit.m * self.unit.m;
        let slack = self.tree.slack();
        work.tick(1)?;
        let (near, far) = self.tree.box_range(k, q, self.unit.s);
        if near >= hh * (1.0 + slack) {
            return Ok(0);
        }
        let node = self.tree.node(k);
        if far <= hh * (1.0 - slack) {
            out[..d].copy_from_slice(&self.sums[k as usize * d..][..d]);
            return Ok(node.len());
        }
        if node.is_leaf() {
            work.tick(LEAF)?;
            let mut r2 = [0.0; LEAF];
            let len = self.tree.leaf_dist(node, q, self.unit.s, &mut r2);
            let start = node.start as usize;
            let mut take = [0usize; LEAF];
            let mut c = 0;
            for (i, &r) in r2[..len].iter().enumerate() {
                if self.tree.within(start + i, r, q, &self.unit) {
                    take[c] = i;
                    c += 1;
                }
            }
            if c > 0 {
                for (j, o) in out[..d].iter_mut().enumerate() {
                    let col = &self.tree.cols[j * self.tree.n + start..][..len];
                    *o = take[1..c].iter().fold(Dd::from(col[take[0]]), |s, &i| s.add_f(col[i]));
                }
            }
            return Ok(c);
        }
        let a = self.rec(node.left, q, out, work)?;
        let (mine, below) = out.split_at_mut(d);
        if a == 0 {
            return self.rec(node.right, q, out, work);
        }
        let b = self.rec(node.right, q, below, work)?;
        if b > 0 {
            for (x, y) in mine.iter_mut().zip(&below[..d]) {
                *x = x.add(*y);
            }
        }
        Ok(a + b)
    }
}

fn length(a: &[f64], b: &[f64], s: f64) -> f64 {
    a.iter().zip(b).map(|(x, y)| ((x - y) * s) * ((x - y) * s)).sum::<f64>().sqrt()
}

/// Flat window mean shift. See SPEC.md, section 2.
pub fn mean_shift(
    data: &[f64],
    d: usize,
    h: f64,
    opt: &FlatOptions,
    cancel: Cancel,
) -> Result<MeanShift, Error> {
    check_points(data, d)?;
    let unit = Unit::new(h)?;
    let rows = seed_rows(data, d, h, opt.seeds, cancel)?;
    let seeds = rows.as_deref().unwrap_or(data);
    let work = Work::new(cancel, d);
    let tree = Tree::all(data, d, &work)?;
    let win = Windows::new(&tree, unit, &work)?;
    let mut out = zeros::<Dd>((tree.depth + 1) * d)?;
    let mut ends: Vec<f64> = room(seeds.len())?;
    let mut counts: Vec<usize> = room(seeds.len() / d)?;
    let (mut iterations, mut unconverged) = (0, 0);
    let mut m = zeros(d)?;
    let mut old = zeros(d)?;
    for seed in seeds.chunks_exact(d) {
        m.copy_from_slice(seed);
        let mut rounds = 0;
        let count = loop {
            let c = win.rec(0, &m, &mut out, &work)?;
            if c == 0 {
                break 0;
            }
            old.copy_from_slice(&m);
            for (x, s) in m.iter_mut().zip(&out) {
                *x = s.div_count(c) + 0.0;
            }
            if length(&m, &old, unit.s) <= 1e-3 * unit.m {
                break c;
            }
            if rounds == opt.max_iter {
                unconverged += 1;
                break c;
            }
            rounds += 1;
        };
        iterations = iterations.max(rounds);
        if count > 0 {
            ends.extend_from_slice(&m);
            counts.push(count);
        }
    }
    if counts.is_empty() {
        return Err(Error::NoSeedReached);
    }
    let kept = thin(&ends, d, &unit, &work, |a, b| counts[a].cmp(&counts[b]))?;
    let mut modes = room(kept.len() * d)?;
    for &i in &kept {
        work.tick(1)?;
        modes.extend_from_slice(&ends[i * d..][..d]);
    }
    let labels = label(data, d, &modes, &unit, opt.cluster_all, &work)?;
    let mut kept_counts = room(kept.len())?;
    for piece in kept.chunks(LEAF * LEAF) {
        work.tick(piece.len())?;
        kept_counts.extend(piece.iter().map(|&i| counts[i]));
    }
    Ok(MeanShift { modes, counts: kept_counts, labels, iterations, unconverged })
}

/// Goes through the end points by decreasing `rank`, then coordinates, and keeps those that are not
/// within h of one kept before.
fn thin(
    ends: &[f64],
    d: usize,
    unit: &Unit,
    work: &Work,
    rank: impl Fn(usize, usize) -> Ordering,
) -> Result<Vec<usize>, Error> {
    let n = ends.len() / d;
    let row = |i: u32| &ends[i as usize * d..][..d];
    let mut order: Vec<u32> = room(n)?;
    order.extend(0..n as u32);
    sort(&mut order, work, |a, b| {
        rank(b as usize, a as usize).then_with(|| compare(row(b), row(a))).then(a.cmp(&b))
    })?;
    // equal neighbours in the order would be deleted anyway
    order.dedup_by(|b, a| row(*a) == row(*b));
    let tree = Tree::new(ends, d, room(order.len()).map(|mut v| { v.extend(&order); v })?, work)?;
    let mut gone = room(n)?;
    gone.resize(n, false);
    let mut kept = Vec::new();
    for i in order {
        if gone[i as usize] {
            continue;
        }
        push(&mut kept, i as usize)?;
        tree.for_each_within(row(i), unit, work, &mut |p| gone[tree.idx[p] as usize] = true)?;
    }
    Ok(kept)
}

/// Index of the nearest mode for each point.
fn label(
    data: &[f64],
    d: usize,
    modes: &[f64],
    unit: &Unit,
    all: bool,
    work: &Work,
) -> Result<Vec<i64>, Error> {
    let tree = Tree::all(modes, d, work)?;
    let mut labels = room(data.len() / d)?;
    for q in data.chunks_exact(d) {
        let p = tree.nearest_exact(q, unit.s, work)?;
        let near = all || {
            let r2: f64 = tree.point(p).zip(q).map(|(x, c)| ((x - c) * unit.s).powi(2)).sum();
            tree.within(p, r2, q, unit)
        };
        labels.push(if near { tree.idx[p] as i64 } else { -1 });
    }
    Ok(labels)
}

#[derive(Clone, Copy, Debug)]
pub struct GaussOptions<'a> {
    pub seeds: Seeds<'a>,
    /// A path ends where the next move is at most tol h.
    pub tol: f64,
    /// Largest number of moves of a path.
    pub max_iter: usize,
    pub cluster_all: bool,
}

impl Default for GaussOptions<'_> {
    fn default() -> Self {
        GaussOptions { seeds: Seeds::All, tol: 1e-6, max_iter: 1000, cluster_all: true }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct GaussResult {
    /// Row by row, by decreasing density.
    pub modes: Vec<f64>,
    /// ln f at the modes (no error bound).
    pub log_density: Vec<f64>,
    /// |M(m) - m| / h at each mode; the gradient of ln f there has this length divided by h.
    pub shift: Vec<f64>,
    pub labels: Vec<i64>,
    pub iterations: usize,
    pub unconverged: usize,
}

/// Above this smallest exponent the differences of the exponents are computed exactly: taken from the
/// rounded exponents they have an error of about (d+8)u times the exponent itself.
const FAR: f64 = 1000.0;

/// Mean shift with a Gaussian window: gradient ascent on the Gaussian density. SPEC.md, section 3.
pub fn mean_shift_gauss(
    data: &[f64],
    d: usize,
    h: f64,
    opt: &GaussOptions,
    cancel: Cancel,
) -> Result<GaussResult, Error> {
    let n = check_points(data, d)?;
    let unit = Unit::new(h)?;
    if !(opt.tol >= 0.0) {
        return Err(Error::BadTolerance);
    }
    let rows = seed_rows(data, d, h, opt.seeds, cancel)?;
    let seeds = rows.as_deref().unwrap_or(data);
    if seeds.is_empty() {
        return Err(Error::NoSeedReached);
    }
    let work = Work::new(cancel, d);
    let tree = Tree::all(data, d, &work)?;
    let cut = 60.0 + (n as f64).ln();
    let inv = 0.5 / (unit.m * unit.m);
    let mut ends: Vec<f64> = room(seeds.len())?;
    let mut info: Vec<(f64, f64)> = room(seeds.len() / d)?;
    let (mut iterations, mut unconverged) = (0, 0);
    let mut m = zeros(d)?;
    let mut shift = zeros(d)?;
    let mut from = zeros(d)?;
    let mut stack = Vec::new();

    for seed in seeds.chunks_exact(d) {
        m.copy_from_slice(seed);
        let mut rounds = 0;
        let end = loop {
            let near = tree.nearest_r2(&m, unit.s, usize::MAX, &work)?;
            let t0 = near * inv;
            if !(t0 < 1e150) {
                // too far from all points for the arithmetic
                break None;
            }
            // the sums are taken relative to `from`: the present m, or the nearest point if m is far off
            let far = if t0 > FAR { Some(tree.nearest_exact(&m, unit.s, &work)?) } else { None };
            match far {
                Some(p) => from.iter_mut().zip(tree.point(p)).for_each(|(c, x)| *c = x),
                None => from.copy_from_slice(&m),
            }
            let reach = cut + 8.0 * (d as f64 + 8.0) * U * t0;
            shift.fill(0.0);
            let mut sum = 0.0;
            stack.push(0u32);
            while let Some(k) = stack.pop() {
                let node = tree.node(k);
                work.tick(1)?;
                if tree.box_range(k, &m, unit.s).0 * inv - t0 > reach {
                    continue;
                }
                if !node.is_leaf() {
                    stack.push(node.right);
                    stack.push(node.left);
                    continue;
                }
                work.tick(LEAF)?;
                let mut r2 = [0.0; LEAF];
                let len = tree.leaf_dist(node, &m, unit.s, &mut r2);
                if let Some(p) = far {
                    work.tick(8 * LEAF)?;
                    for (i, r) in r2[..len].iter_mut().enumerate() {
                        let x = excess(tree.point(node.start as usize + i), tree.point(p), &m);
                        *r = x.map_or(0.0, |x| Scaled { m: x.m * inv, e: x.e - 2 * unit.e }.value());
                    }
                } else {
                    r2.iter_mut().for_each(|r| *r = *r * inv - t0);
                }
                let mut e = [0.0; LEAF];
                for i in 0..LEAF {
                    let x = r2[i];
                    e[i] = if i < len && x <= cut { exp_neg(x.clamp(0.0, cut)) } else { 0.0 };
                    sum += e[i];
                }
                for (j, z) in shift.iter_mut().enumerate() {
                    let col = &tree.cols[j * n + node.start as usize..][..len];
                    let c = from[j];
                    // a point of weight 0 may be so far away that its distance in units of h overflows
                    let term = |(x, e): (&f64, &f64)| if *e > 0.0 { (x - c) * unit.s * e } else { 0.0 };
                    *z += col.iter().zip(&e).map(term).sum::<f64>();
                }
            }
            // from now on `from` is the mean
            for (c, z) in from.iter_mut().zip(&shift) {
                *c += *z / sum * pow2(unit.e);
            }
            let len = if far.is_some() {
                length(&from, &m, unit.s)
            } else {
                shift.iter().map(|z| (z / sum) * (z / sum)).sum::<f64>().sqrt()
            } / unit.m;
            let stop = len <= opt.tol;
            if stop || rounds == opt.max_iter {
                unconverged += usize::from(!stop);
                break Some((ln(Scaled::new(sum)).0 - t0, len));
            }
            m.copy_from_slice(&from);
            rounds += 1;
        };
        iterations = iterations.max(rounds);
        if let Some(e) = end {
            ends.extend_from_slice(&m);
            info.push(e);
        }
    }
    if info.is_empty() {
        return Err(Error::NoSeedReached);
    }
    let kept = thin(&ends, d, &unit, &work, |a, b| info[a].0.total_cmp(&info[b].0))?;
    let mut modes = room(kept.len() * d)?;
    for &i in &kept {
        work.tick(1)?;
        modes.extend_from_slice(&ends[i * d..][..d]);
    }
    let labels = label(data, d, &modes, &unit, opt.cluster_all, &work)?;
    let c = ln(constant(Kernel::Gaussian, d)).0
        - d as f64 * ln(Scaled { m: unit.m, e: unit.e }).0
        - (n as f64).ln();
    let mut log_density = room(kept.len())?;
    log_density.extend(kept.iter().map(|&i| info[i].0 + c));
    let mut shift = room(kept.len())?;
    shift.extend(kept.iter().map(|&i| info[i].1));
    Ok(GaussResult {
        modes,
        log_density,
        shift,
        labels,
        iterations,
        unconverged,
    })
}
