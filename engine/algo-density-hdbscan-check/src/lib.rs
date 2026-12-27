//! Checks every part of an HDBSCAN result against the definitions in SPEC.md, naively, on sets of points. Shares no code with the crate it checks.
//! Quadratic memory and about cubic time in the worst case: meant for up to a thousand points.

/// What was asked; `d` is the full matrix of distances (from `distance_matrix`, or as given).
#[derive(Clone, Debug)]
pub struct Question<'a> {
    pub n: usize,
    pub d: &'a [f64],
    pub m: usize,
    pub k: usize,
    pub alpha: f64,
    pub epsilon: f64,
    pub leaf: bool,
    pub single: bool,
    pub max_size: Option<usize>,
    pub scale_core: bool,
    /// The binary tree and rules of scikit-learn; `brute` its brute-force path.
    pub sklearn: bool,
    pub brute: bool,
}

/// The result: the usable points only.
#[derive(Clone, Debug)]
pub struct Answer {
    pub labels: Vec<i64>,
    pub probabilities: Vec<f64>,
    pub core: Vec<f64>,
    pub mst: Vec<(usize, usize, f64)>,
    /// Height, children, size of the nodes n, n+1, ...
    pub nodes: Vec<(f64, Vec<usize>, usize)>,
    /// Parent, child, height, lambda, size.
    pub rows: Vec<(usize, usize, f64, f64, usize)>,
    pub stabilities: Vec<f64>,
    pub selected: Vec<usize>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Fault {
    Core,
    Tree,
    Hierarchy,
    Condensed,
    Stability,
    Selection,
    Labels,
    Membership,
}

/// Flood fill on `r <= h`: the smallest point of each point's component.
fn components(n: usize, r: &dyn Fn(usize, usize) -> f64, h: f64) -> Vec<usize> {
    let mut of = vec![usize::MAX; n];
    for s in 0..n {
        if of[s] != usize::MAX {
            continue;
        }
        of[s] = s;
        let mut stack = vec![s];
        while let Some(i) = stack.pop() {
            for j in 0..n {
                if of[j] == usize::MAX && r(i, j) <= h {
                    of[j] = s;
                    stack.push(j);
                }
            }
        }
    }
    of
}

/// A cluster on the way down: its number and the points and node it has now.
struct Part {
    cluster: usize,
    node: usize,
}

pub fn verify(q: &Question, a: &Answer) -> Result<(), Fault> {
    let n = q.n;
    let need = |ok: bool, f: Fault| if ok { Ok(()) } else { Err(f) };
    let (dist, div) = (|i: usize, j: usize| q.d[i * n + j], if q.scale_core { q.alpha } else { 1.0 });

    // Core distances: exactly k-1 or fewer distances are smaller, and k or more are not larger.
    need(a.core.len() == n, Fault::Core)?;
    for i in 0..n {
        let below = (0..n).filter(|&j| dist(i, j) < a.core[i]).count();
        let upto = (0..n).filter(|&j| dist(i, j) <= a.core[i]).count();
        need(below < q.k && q.k <= upto && (0..n).any(|j| dist(i, j) == a.core[i]), Fault::Core)?;
    }
    let r = |i: usize, j: usize| (dist(i, j) / q.alpha).max(a.core[i] / div).max(a.core[j] / div);

    // The tree: its weights are r of its edges, and their sorted list is Kruskal's.
    need(a.mst.len() == n - 1, Fault::Tree)?;
    let mut all: Vec<(f64, usize, usize)> = (0..n).flat_map(|i| (0..i).map(move |j| (i, j))).map(|(i, j)| (r(i, j), i, j)).collect();
    all.sort_by(|x, y| x.partial_cmp(y).unwrap());
    let mut of: Vec<usize> = (0..n).collect();
    let mut kruskal = vec![];
    for &(w, i, j) in &all {
        if of[i] != of[j] {
            let (old, new) = (of[i], of[j]);
            of.iter_mut().filter(|c| **c == old).for_each(|c| *c = new);
            kruskal.push(w);
        }
    }
    let mut of: Vec<usize> = (0..n).collect();
    let mut weights = vec![];
    for &(i, j, w) in &a.mst {
        need(i < n && j < n && i != j && of[i] != of[j] && w == r(i, j), Fault::Tree)?;
        let (old, new) = (of[i], of[j]);
        of.iter_mut().filter(|c| **c == old).for_each(|c| *c = new);
        weights.push(w);
    }
    weights.sort_by(f64::total_cmp);
    need(weights == kruskal, Fault::Tree)?;
    // In Prim's order, for scikit-learn's convention: each step takes the lightest edge out of the tree, to the lowest point.
    if q.sklearn {
        let mut inside = vec![false; n];
        inside[0] = true;
        for &(i, j, w) in &a.mst {
            need(inside[i] && !inside[j], Fault::Tree)?;
            let mut lightest = (f64::INFINITY, usize::MAX);
            for y in (0..n).filter(|&y| !inside[y]) {
                for x in (0..n).filter(|&x| inside[x]) {
                    let v = r(x, y);
                    if v < lightest.0 || (v == lightest.0 && y < lightest.1) {
                        lightest = (v, y);
                    }
                }
            }
            need(lightest == (w, j), Fault::Tree)?;
            inside[j] = true;
        }
    }

    // The hierarchy: nodes in order, every one the union of its children, and its cut at every height the components of r <= h.
    let count = a.nodes.len();
    let mut sets: Vec<Vec<usize>> = (0..n).map(|i| vec![i]).collect();
    let mut up = vec![usize::MAX; n + count];
    for (v, (h, children, size)) in a.nodes.iter().enumerate() {
        need(children.len() >= 2 && (v == 0 || a.nodes[v - 1].0 <= *h), Fault::Hierarchy)?;
        let mut set = vec![];
        for &c in children {
            need(c < n + v && up[c] == usize::MAX, Fault::Hierarchy)?;
            up[c] = n + v;
            set.extend_from_slice(&sets[c]);
        }
        set.sort();
        need(set.len() == *size, Fault::Hierarchy)?;
        sets.push(set);
    }
    need(count > 0 && sets[n + count - 1].len() == n, Fault::Hierarchy)?;
    let mut heights: Vec<f64> = weights.clone();
    heights.dedup();
    for &h in &heights {
        let of = components(n, &r, h);
        let last = n + a.nodes.iter().filter(|x| x.0 <= h).count();
        for v in (0..last).filter(|&v| up[v] >= last) {
            let first = sets[v][0];
            need(of.iter().filter(|c| **c == first).count() == sets[v].len() && sets[v].iter().all(|&i| of[i] == first), Fault::Hierarchy)?;
        }
    }
    need(a.nodes.iter().all(|x| heights.contains(&x.0)), Fault::Hierarchy)?;
    if q.sklearn {
        // One node for each edge, equal weights in the order of the tree; children: the component of the first end, then of the second.
        need(count == n - 1, Fault::Hierarchy)?;
        let mut order: Vec<usize> = (0..n - 1).collect();
        order.sort_by(|&x, &y| a.mst[x].2.partial_cmp(&a.mst[y].2).unwrap());
        for (v, &e) in order.iter().enumerate() {
            let first = if !q.brute { a.mst[e].0 } else if e == 0 { 0 } else { a.mst[e - 1].1 };
            let (h, children, _) = &a.nodes[v];
            need(*h == a.mst[e].2 && children.len() == 2 && sets[children[0]].contains(&first) && sets[children[1]].contains(&a.mst[e].1), Fault::Hierarchy)?;
        }
    } else {
        // A child is lower than its node; children, and nodes of equal height, by smallest point.
        for (v, (h, children, _)) in a.nodes.iter().enumerate() {
            need(children.iter().all(|&c| c < n || a.nodes[c - n].0 < *h), Fault::Hierarchy)?;
            need(children.windows(2).all(|c| sets[c[0]][0] < sets[c[1]][0]), Fault::Hierarchy)?;
            need(v == 0 || a.nodes[v - 1].0 < *h || sets[n + v - 1][0] < sets[n + v][0], Fault::Hierarchy)?;
        }
    }

    // The condensed tree, level by level on the sets.
    let mut rows = vec![];
    let mut members: Vec<Vec<usize>> = vec![(0..n).collect()];
    let mut parent = vec![usize::MAX];
    let mut born = vec![f64::INFINITY];
    let mut level = vec![Part { cluster: 0, node: n + count - 1 }];
    while !level.is_empty() {
        let mut below = vec![];
        for part in &level {
            let (h, children, _) = &a.nodes[part.node - n];
            let lambda = if *h == 0.0 { f64::INFINITY } else { 1.0 / h };
            let big = children.iter().filter(|&&c| sets[c].len() >= q.m).count();
            for &c in children {
                if sets[c].len() < q.m {
                    // Level order inside the falling part.
                    let mut layer = vec![c];
                    while !layer.is_empty() {
                        rows.extend(layer.iter().filter(|&&x| x < n).map(|&x| (n + part.cluster, x, *h, lambda, 1)));
                        layer = layer.iter().filter(|&&x| x >= n).flat_map(|&x| a.nodes[x - n].1.clone()).collect();
                    }
                } else if big == 1 {
                    below.push(Part { cluster: part.cluster, node: c });
                } else {
                    let new = members.len();
                    members.push(sets[c].clone());
                    parent.push(part.cluster);
                    born.push(*h);
                    rows.push((n + part.cluster, n + new, *h, lambda, sets[c].len()));
                    below.push(Part { cluster: new, node: c });
                }
            }
        }
        level = below;
    }
    need(rows == a.rows, Fault::Condensed)?;

    let clusters = members.len();
    let inverse = |h: f64| if h == 0.0 { f64::INFINITY } else { 1.0 / h };
    let of_cluster = |c: usize| rows.iter().filter(move |x| x.0 == n + c);
    let mut stability = vec![];
    for c in 0..clusters {
        let birth = inverse(born[c]);
        let minus = |l: f64| if l == birth { 0.0 } else { l - birth };
        let mut s = 0.0;
        if q.sklearn {
            of_cluster(c).for_each(|x| s += minus(x.3) * x.4 as f64);
        } else {
            let mut lambdas: Vec<f64> = of_cluster(c).map(|x| x.3).collect();
            lambdas.sort_by(f64::total_cmp);
            lambdas.dedup();
            for l in lambdas {
                s += minus(l) * of_cluster(c).filter(|x| x.3 == l).map(|x| x.4).sum::<usize>() as f64;
            }
        }
        stability.push(s);
    }
    need(stability == a.stabilities, Fault::Stability)?;

    // The selection, top down: `gain` is the best total inside a cluster.
    let children = |c: usize| (0..clusters).filter(|&x| parent[x] == c).collect::<Vec<_>>();
    let mut gain = vec![0.0; clusters];
    let mut takes = vec![false; clusters];
    for c in (0..clusters).rev() {
        let mut inner: Vec<f64> = children(c).iter().map(|&x| gain[x]).collect();
        if !q.sklearn {
            inner.sort_by(f64::total_cmp);
        }
        let inner = inner.iter().fold(0.0, |s, v| s + v);
        let size = if c == 0 && q.sklearn { children(0).iter().map(|&x| members[x].len()).sum() } else { members[c].len() };
        let allowed = (c > 0 || q.single) && q.max_size.map_or(true, |m| size <= m);
        takes[c] = allowed && stability[c] >= inner;
        gain[c] = if takes[c] { stability[c] } else { inner };
    }
    let mut chosen = vec![];
    let mut stack = vec![0];
    while let Some(c) = stack.pop() {
        let take = if q.leaf { children(c).is_empty() && (c > 0 || (q.single && !q.sklearn)) } else { takes[c] };
        if take {
            chosen.push(c);
        } else {
            stack.extend(children(c));
        }
    }
    if q.epsilon > 0.0 && clusters > 1 && chosen != [0] {
        let mut new = vec![];
        for &c in &chosen {
            // scikit-learn compares 1/lambda, and stops climbing only strictly above epsilon.
            let size = |x: usize| if q.sklearn { 1.0 / inverse(born[x]) } else { born[x] };
            let mut at = c;
            if size(c) < q.epsilon {
                loop {
                    if parent[at] == 0 && !q.single {
                        break;
                    }
                    at = parent[at];
                    if at == 0 || size(at) > q.epsilon || (!q.sklearn && size(at) == q.epsilon) {
                        break;
                    }
                }
            }
            new.push(at);
        }
        chosen = new;
    }
    chosen.sort();
    chosen.dedup();
    need(chosen.iter().map(|c| c + n).eq(a.selected.iter().copied()), Fault::Selection)?;
    if !q.sklearn {
        for (x, &c) in chosen.iter().enumerate() {
            need(chosen[..x].iter().all(|&b| members[b].iter().all(|i| !members[c].contains(i))), Fault::Selection)?;
        }
    }

    need(a.labels.len() == n && a.probabilities.len() == n, Fault::Labels)?;
    for i in 0..n {
        let row = rows.iter().find(|x| x.1 == i).unwrap();
        // The smallest chosen cluster around the cluster it falls out of.
        let mut c = Some(row.0 - n);
        while let Some(x) = c.filter(|x| !chosen.contains(x)) {
            c = (x > 0).then(|| parent[x]);
        }
        let limit = |x: usize| of_cluster(x).map(|r| r.3).fold(0.0, f64::max);
        if c == Some(0) {
            let inside = match (q.epsilon > 0.0, q.sklearn) {
                (false, _) => row.3 == limit(0) || row.3 > limit(0),
                (true, false) => row.2 <= q.epsilon,
                (true, true) => row.3 >= 1.0 / q.epsilon,
            };
            if chosen.len() > 1 || !inside {
                c = None;
            }
        }
        let label = c.map_or(-1, |c| chosen.iter().position(|&x| x == c).unwrap() as i64);
        need(a.labels[i] == label, Fault::Labels)?;
        let p = match c {
            None => 0.0,
            Some(_) if row.3 == f64::INFINITY => 1.0,
            Some(x) if limit(x) == 0.0 => 1.0,
            Some(x) => row.3.min(limit(x)) / limit(x),
        };
        need(a.probabilities[i] == p, Fault::Membership)?;
    }
    Ok(())
}

/// The rows of the input: which are usable, and the marks of the others. `rows`, `labels` and `probabilities` as the crate gives them, for `points` with `d` coordinates each.
pub fn verify_rows(points: &[f64], d: usize, rows: &[usize], labels: &[i64], probabilities: &[f64]) -> Result<(), Fault> {
    let n = points.len() / d;
    if labels.len() != n || probabilities.len() != n {
        return Err(Fault::Labels);
    }
    let mut usable = vec![];
    for i in 0..n {
        let (mut nan, mut inf) = (false, false);
        for x in &points[i * d..(i + 1) * d] {
            nan |= x.is_nan();
            inf |= *x == f64::INFINITY || *x == f64::NEG_INFINITY;
        }
        let (label, p) = (labels[i], probabilities[i]);
        if nan {
            if label != -3 { return Err(Fault::Labels) }
            if !p.is_nan() { return Err(Fault::Membership) }
        } else if inf {
            if label != -2 { return Err(Fault::Labels) }
            if p != 0.0 { return Err(Fault::Membership) }
        } else {
            if label < -1 { return Err(Fault::Labels) }
            usable.push(i);
        }
    }
    if usable == rows { Ok(()) } else { Err(Fault::Labels) }
}

/// The largest total stability of disjoint clusters by trying all sets of clusters; `parent[0]` is ignored, cluster 0 is the root.
pub fn best_by_brute_force(parent: &[usize], stability: &[f64], allowed: &[bool]) -> f64 {
    let n = parent.len();
    let above = |mut x: usize, y: usize| {
        while x > 0 {
            x = parent[x];
            if x == y {
                return true;
            }
        }
        false
    };
    let mut best = 0.0f64;
    for set in 0u32..1 << n {
        let s: Vec<usize> = (0..n).filter(|&x| set >> x & 1 == 1).collect();
        if s.iter().all(|&x| allowed[x] && s.iter().all(|&y| !above(x, y))) {
            best = best.max(s.iter().map(|&x| stability[x]).sum());
        }
    }
    best
}

/// The distances by the formulas of SPEC.md, "Arithmetic", for sums that need no scaling; p = 0 is the maximum norm. `distance_within` judges their accuracy.
///
/// For p = 0, 1, 2, coordinates that are all huge or all tiny are brought near 1 by a power of two and the distances back again.
pub fn distance_matrix(points: &[f64], d: usize, p: f64) -> Vec<f64> {
    let top = points.iter().fold(0.0, |m: f64, x| m.max(x.abs()));
    if p <= 2.0 && p.fract() == 0.0 && top > 0.0 && !(1e-100..1e100).contains(&top) {
        let k = -(top.log2() as i32);
        // In two steps, since 2^k itself may not exist.
        let by = |x: f64, k: i32| x * 2f64.powi(k / 2) * 2f64.powi(k - k / 2);
        let near: Vec<f64> = points.iter().map(|&x| by(x, k)).collect();
        return distance_matrix(&near, d, p).into_iter().map(|x| by(x, -k)).collect();
    }
    let n = points.len() / d;
    let row = |i: usize| &points[i * d..(i + 1) * d];
    let mut out = vec![0.0; n * n];
    for i in 0..n {
        for j in 0..n {
            let gaps: Vec<f64> = row(i).iter().zip(row(j)).map(|(a, b)| if a > b { a - b } else { b - a }).collect();
            out[i * n + j] = if p == 0.0 {
                gaps.iter().copied().fold(0.0, f64::max)
            } else if p == 1.0 {
                gaps.iter().sum()
            } else if p == 2.0 {
                gaps.iter().map(|g| g * g).sum::<f64>().sqrt()
            } else if p.fract() == 0.0 {
                gaps.iter().map(|g| (1..p as usize).fold(*g, |r, _| r * g)).sum::<f64>().powf(1.0 / p)
            } else {
                gaps.iter().map(|g| g.powf(p)).sum::<f64>().powf(1.0 / p)
            };
        }
    }
    out
}

/// Whether a computed Euclidean (p = 2) or Manhattan (p = 1) distance of points with whole coordinates below 2^50 is within `ulps` units of its last place, decided in integers.
pub fn distance_within(x: &[i64], y: &[i64], p: u32, computed: f64, ulps: u32) -> bool {
    // computed = m * 2^e; sum must lie between ((m - ulps) 2^e)^p and ((m + ulps) 2^e)^p.
    let sum: u128 = x.iter().zip(y).map(|(a, b)| (a - b).unsigned_abs() as u128).map(|g| if p == 2 { g * g } else { g }).sum();
    if sum == 0 {
        return computed == 0.0;
    }
    let bits = computed.to_bits();
    let (m, e) = ((bits & ((1 << 52) - 1)) | 1 << 52, (bits >> 52) as i32 - 1075);
    let (lo, hi) = (m - ulps as u64, m + ulps as u64);
    // v^p * 2^(e p) against sum.
    let compare = |v: u64| {
        let left = if p == 2 { v as u128 * v as u128 } else { v as u128 };
        let shift = e * p as i32;
        if shift >= 0 {
            if shift >= left.leading_zeros() as i32 { std::cmp::Ordering::Greater } else { (left << shift).cmp(&sum) }
        } else if -shift >= 128 {
            std::cmp::Ordering::Less
        } else {
            let whole = left >> -shift;
            let rest = left & ((1u128 << -shift) - 1);
            whole.cmp(&sum).then(if rest > 0 { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal })
        }
    };
    compare(lo).is_le() && compare(hi).is_ge()
}
