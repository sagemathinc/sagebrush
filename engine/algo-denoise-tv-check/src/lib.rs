//! Checks for total-variation denoising, from the optimality conditions and in exact integers of any length.
//!
//! x is the minimiser exactly when there is a flow z on the edges with y - x = the flow out of each sample, |z| <= l, and z = l in the
//! direction from the larger to the smaller value wherever x differs across an edge (SPEC.md).
pub mod big;
use big::{parts, unit, Big};
use std::cmp::Ordering::{Equal, Greater, Less};

type Verdict = Result<(), String>;
fn no<T>(s: impl Into<String>) -> Result<T, String> {
    Err(s.into())
}

/// One dimension: pieces (end, num) stand for num / length * 2^e. l has one entry for each pair of neighbours.
pub fn line(y: &[f64], l: &[f64], pieces: &[(usize, i128)], e: i32) -> Verdict {
    let n = y.len();
    if l.len() + 1 != n && n > 0 || pieces.last().map_or(0, |p| p.0) != n {
        return no("sizes");
    }
    let base = unit(e, y.iter().chain(l));
    let up = (e - base) as usize;
    let num = |x: f64| Big::double(x, base).ok_or("not a multiple");
    let (mut z, mut start) = (Big::zero(), 0); // z: flow from k-1 to k
    for (i, (end, v)) in pieces.iter().enumerate() {
        if *end <= start {
            return no("an empty piece");
        }
        if *end > n || *end == n && i + 1 < pieces.len() {
            return no("a piece beyond the end");
        }
        let (m, v) = ((*end - start) as i128, Big::of(*v).shl(up));
        // m times the flow
        let mut w = z.times(m);
        for k in start..*end {
            // y_k - x_k = flow out - flow in
            w = w.add(&num(y[k])?.times(m)).sub(&v);
            if k + 1 < *end && w.abs().order(&num(l[k])?.times(m)) == Greater {
                return no(format!("flow over the penalty at {k}"));
            }
        }
        if i + 1 == pieces.len() {
            return if w.sign() == 0 { Ok(()) } else { no("the flow doesn't end at 0") };
        }
        let next = pieces[i + 1];
        if next.0 <= *end {
            return no("an empty piece");
        }
        let down = v.times((next.0 - end) as i128).order(&Big::of(next.1).shl(up).times(m));
        let cap = num(l[*end - 1])?;
        z = match down {
            Greater => cap,
            Less => cap.neg(),
            Equal => return no("neighbouring pieces with equal values"),
        };
        if w != z.times(m) {
            return no(format!("no full flow at the jump before {end}"));
        }
        start = *end;
    }
    Ok(())
}

/// Is x the double nearest to num / den * 2^e (ties to even)?
pub fn nearest(x: f64, num: i128, den: u64, e: i32) -> bool {
    if !x.is_finite() || den == 0 {
        return false;
    }
    let (_, k) = parts(x);
    let base = e.min(k).min(-1074 - 2);
    let value = Big::of(num).shl((e - base) as usize);
    let at = |v: f64| Big::double(v, base).unwrap_or_default().times(den as i128);
    let off = |v: f64| at(v).sub(&value).abs();
    let mine = off(x);
    [x.next_up(), x.next_down()].iter().filter(|v| v.is_finite()).all(|v| match mine.order(&off(*v)) {
        Less => true,
        Equal => x.to_bits() & 1 == 0,
        Greater => false,
    })
}

/// The list of joins for one penalty l on all pairs: joins (num, den, pieces) in units 2^e, joined[k] = 0 for equal samples, else one
/// more than the number of the join from which on k and k+1 are together. For every join, half way to the next one, and beyond the last
/// the minimiser is built from `joined` and checked: that is the whole path, as between two joins every value is linear in l.
pub fn path(y: &[f64], start: usize, joins: &[(u128, u64, usize)], joined: &[u32], e: i32) -> Verdict {
    let n = y.len();
    if n == 0 {
        return if start == 0 && joins.is_empty() && joined.is_empty() { Ok(()) } else { no("sizes") };
    }
    if joined.len() + 1 != n || joined.iter().any(|j| *j as usize > joins.len()) {
        return no("sizes");
    }
    let base = unit(e, y);
    let v: Vec<Big> = y.iter().map(|x| Big::double(*x, base).unwrap_or_default()).collect();
    let mut at = vec![(Big::zero(), Big::of(1), start)];
    for (p, q, count) in joins {
        if *q == 0 || *p > i128::MAX as u128 {
            return no("a penalty");
        }
        at.push((Big::of(*p as i128).shl((e - base) as usize), Big::of(*q as i128), *count));
    }
    for i in 0..at.len() {
        let (p, q, count) = &at[i];
        let mut tries = vec![(p.clone(), q.clone())];
        match at.get(i + 1) {
            Some((r, s, fewer)) => {
                if p.mul(s).order(&r.mul(q)) != Less || fewer >= count {
                    return no("joins out of order");
                }
                tries.push((p.mul(s).add(&r.mul(q)), q.mul(s).times(2)));
            }
            None if *count != 1 => return no("more than one piece at the end"),
            None => tries.push((p.times(2).add(q), q.clone())),
        }
        let mut first = true;
        for (p, q) in tries {
            let mut starts = vec![0];
            starts.extend((1..n).filter(|k| joined[k - 1] as usize > i));
            if starts.len() != *count {
                return no(format!("pieces after join {i}"));
            }
            starts.push(n);
            // at the join itself the pieces from before it have to meet, exactly where `joined` says
            if first && i > 0 {
                let mut old = vec![0];
                old.extend((1..n).filter(|k| joined[k - 1] as usize >= i));
                old.push(n);
                let sign = |k: usize| if k == 0 || k == n { 0 } else { v[k].sub(&v[k - 1]).sign() as i128 };
                let sum = |a: usize, b: usize| v[a..b].iter().fold(Big::zero(), |s, x| s.add(x)).mul(&q).add(&p.times(sign(b) - sign(a)));
                for w in old.windows(3) {
                    let meet = sum(w[0], w[1]).times((w[2] - w[1]) as i128) == sum(w[1], w[2]).times((w[1] - w[0]) as i128);
                    if meet != (joined[w[1] - 1] as usize == i) {
                        return no(format!("the pieces beside {} don't meet at join {i}", w[1]));
                    }
                }
            }
            first = false;
            // sign of each jump: that of the samples beside it
            let sign = |k: usize| if k == 0 || k == n { 0 } else { v[k].sub(&v[k - 1]).sign() as i128 };
            // q times the sum of the values of a piece
            let sum = |a: usize, b: usize| v[a..b].iter().fold(Big::zero(), |s, x| s.add(x)).mul(&q).add(&p.times(sign(b) - sign(a)));
            for w in starts.windows(2) {
                let (a, b) = (w[0], w[1]);
                let (m, s) = ((b - a) as i128, sum(a, b));
                // m q times the flow; into the piece comes -l sign(a)
                let mut z = p.times(-sign(a) * m);
                for x in &v[a..b - 1] {
                    z = z.add(&x.mul(&q).times(m)).sub(&s);
                    if z.abs().order(&p.times(m)) == Greater {
                        return no(format!("flow over the penalty after join {i}"));
                    }
                }
                if b < n {
                    let c = starts[starts.iter().position(|s| *s == b).unwrap_or(0) + 1];
                    let jump = sum(b, c).times(m).sub(&s.times((c - b) as i128));
                    if jump.sign() as i128 != sign(b) || jump.sign() == 0 {
                        return no(format!("a jump at {b} with the wrong sign after join {i}"));
                    }
                }
            }
        }
    }
    Ok(())
}

/// Edges of a grid with rows and columns (and planes): (d, i, j), i < j or not as the step says; written from the definition.
pub fn edges(dims: [usize; 3], corners: bool) -> Vec<(usize, usize, usize)> {
    let steps: &[[isize; 3]] = if corners { &[[0, 0, 1], [0, 1, 0], [0, 1, 1], [0, 1, -1]] } else { &[[0, 0, 1], [0, 1, 0], [1, 0, 0]] };
    let mut v = vec![];
    for z in 0..dims[0] {
        for r in 0..dims[1] {
            for c in 0..dims[2] {
                for (d, s) in steps.iter().enumerate() {
                    let to = [z as isize + s[0], r as isize + s[1], c as isize + s[2]];
                    if (0..3).all(|k| to[k] >= 0 && to[k] < dims[k] as isize) {
                        let place = |z: usize, r: usize, c: usize| (z * dims[1] + r) * dims[2] + c;
                        v.push((d, place(z, r, c), place(to[0] as usize, to[1] as usize, to[2] as usize)));
                    }
                }
            }
        }
    }
    v
}

/// Any graph: edges (e, i, j) with penalty l[e] and flow[e] from i to j. value of i: num[r] / size[r] * 2^e, r = region[i]; a flow
/// inside a region counts in units 2^e / size[r], others in 2^e. The numbers of `flow` that belong to no edge have to be 0.
#[allow(clippy::too_many_arguments)]
pub fn graph(y: &[f64], edges: &[(usize, usize, usize)], l: &[f64], region: &[u32], num: &[i128], size: &[u32], flow: &[i128], e: i32) -> Verdict {
    if region.len() != y.len() || num.len() != size.len() || l.len() != flow.len() || region.iter().any(|r| *r as usize >= num.len()) || size.contains(&0) {
        return no("sizes");
    }
    let mut free = vec![true; flow.len()];
    edges.iter().for_each(|(k, ..)| free[*k] = false);
    if let Some(k) = (0..flow.len()).find(|k| free[*k] && flow[*k] != 0) {
        return no(format!("a flow at {k}, where there is no edge"));
    }
    let base = unit(e, y.iter().chain(edges.iter().map(|(e, ..)| &l[*e])));
    let up = (e - base) as usize;
    let of = |i: usize| (Big::of(num[region[i] as usize]).shl(up), size[region[i] as usize] as i128);
    // size times (y - x - flow out)
    let mut rest: Vec<Big> = (0..y.len()).map(|i| Big::double(y[i], base).unwrap_or_default().times(of(i).1).sub(&of(i).0)).collect();
    for (k, i, j) in edges {
        let ((a, m), (b, w)) = (of(*i), of(*j));
        let (cap, z) = (Big::double(l[*k], base).unwrap_or_default(), Big::of(flow[*k]).shl(up));
        if region[*i] == region[*j] {
            if z.abs().order(&cap.times(m)) == Greater {
                return no(format!("flow over the penalty, edge {k}"));
            }
            rest[*i] = rest[*i].sub(&z);
            rest[*j] = rest[*j].add(&z);
        } else {
            let right = match a.times(w).order(&b.times(m)) {
                Greater => z == cap,
                Less => z == cap.neg(),
                Equal => z.abs().order(&cap) != Greater,
            };
            if !right {
                return no(format!("no full flow at a jump, edge {k}"));
            }
            rest[*i] = rest[*i].sub(&z.times(m));
            rest[*j] = rest[*j].add(&z.times(w));
        }
    }
    match rest.iter().position(|r| r.sign() != 0) {
        Some(i) => no(format!("the flow out of {i} isn't y - x")),
        None => Ok(()),
    }
}

/// Isotropic: |p| <= l exactly; `gap` at least primal minus dual value, each taken from its own definition; and `distance` consistent
/// with that gap and with the difference between x and y + div p. The square root is bounded from both sides to 2^-200.
#[allow(clippy::too_many_arguments)]
pub fn isotropic(y: &[f64], rows: usize, cols: usize, l: f64, x: &[f64], p: &[[f64; 2]], gap: f64, distance: f64) -> Verdict {
    if [y.len(), x.len(), p.len()] != [rows * cols; 3] || !gap.is_finite() || !distance.is_finite() {
        return no("sizes");
    }
    let base = unit(-200, y.iter().chain(x).chain(p.iter().flatten()).chain([&l, &gap, &distance]));
    let num = |v: f64| Big::double(v, base).unwrap_or_default();
    let l = num(l);
    let square = |v: &Big| v.mul(v);
    let (mut twice, mut off) = (Big::zero(), Big::zero()); // 2 (primal - dual) and |x - y - div p|^2, in units 2^(2 base)
    for i in 0..rows {
        for j in 0..cols {
            let k = i * cols + j;
            let q = [num(p[k][0]), num(p[k][1])];
            if square(&q[0]).add(&square(&q[1])).order(&square(&l)) == Greater {
                return no(format!("|p| > l at {k}"));
            }
            if i + 1 == rows && q[0].sign() != 0 || j + 1 == cols && q[1].sign() != 0 {
                return no("flow across the border");
            }
            let (a, b) = (num(x[k]), num(y[k]));
            let down = if i + 1 < rows { num(x[k + cols]).sub(&a) } else { Big::zero() };
            let right = if j + 1 < cols { num(x[k + 1]).sub(&a) } else { Big::zero() };
            let inside = square(&l).mul(&square(&down).add(&square(&right)));
            let mut length = inside.root();
            if square(&length) != inside {
                length = length.add(&Big::of(1));
            }
            let mut div = q[0].add(&q[1]);
            if i > 0 {
                div = div.sub(&num(p[k - cols][0]));
            }
            if j > 0 {
                div = div.sub(&num(p[k - 1][1]));
            }
            let there = b.add(&div);
            // |x - y|^2 + 2 l |grad x| - |y|^2 + |y + div p|^2
            twice = twice.add(&square(&a.sub(&b))).add(&length.times(2)).sub(&square(&b)).add(&square(&there));
            off = off.add(&square(&a.sub(&there)));
        }
    }
    let unit = Big::of(1).shl(-base as usize);
    if num(gap).mul(&unit).times(2).order(&twice) == Less {
        return no("the gap is larger");
    }
    // e = distance to the minimiser: e^2 + (e - r)^2 <= 2 gap when e > r. So the bound must be r or more, and have at least that left side
    let (r, d) = (off.root(), num(distance));
    let rest = d.sub(&r);
    if rest.sign() < 0 || square(&d).add(&square(&rest)).order(&twice) == Less {
        return no("the distance isn't proved");
    }
    Ok(())
}

/// A second method for a few samples on any graph: for every way to put the samples in order, equal ones together, the best values
/// if x had that order; the best of all by the objective, compared exactly. Returns (num, den) for each sample. Integers only.
pub fn slow(y: &[i64], edges: &[(usize, usize, i64)]) -> Vec<(i64, i64)> {
    fn orders(n: usize) -> Vec<Vec<usize>> {
        // rank[i] for each sample, all ranks 0..=max used
        let mut all = vec![vec![]];
        for _ in 0..n {
            all = all.iter().flat_map(|v| (0..n).map(move |r| [v.as_slice(), &[r]].concat())).collect();
        }
        all.retain(|v| (0..v.iter().max().map_or(0, |m| m + 1)).all(|r| v.contains(&r)));
        all
    }
    let mut best: Option<(i128, Vec<(i64, i64)>)> = None;
    let common: i64 = (1..=y.len() as i64).product();
    for rank in orders(y.len()) {
        let mut sum = vec![(0i64, 0i64); y.len()];
        for (i, r) in rank.iter().enumerate() {
            sum[*r] = (sum[*r].0 + y[i], sum[*r].1 + 1);
        }
        for (i, j, l) in edges {
            let s = (rank[*i] as i64 - rank[*j] as i64).signum();
            sum[rank[*i]].0 -= s * l;
            sum[rank[*j]].0 += s * l;
        }
        let x: Vec<(i64, i64)> = rank.iter().map(|r| sum[*r]).collect();
        let v: Vec<i128> = x.iter().map(|(p, q)| (p * (common / q)) as i128).collect();
        let c = common as i128;
        // twice the objective, times common^2
        let cost = y.iter().zip(&v).map(|(y, v)| (*y as i128 * c - v).pow(2)).sum::<i128>()
            + edges.iter().map(|(i, j, l)| 2 * *l as i128 * c * (v[*i] - v[*j]).abs()).sum::<i128>();
        if best.as_ref().is_none_or(|b| cost < b.0) {
            best = Some((cost, x));
        }
    }
    best.map_or(vec![], |b| b.1)
}
