//! Checks clustering results from the input and the definitions. No code is shared with the pack.
//!
//! Trees are rows [a, b, height, size], distances are looked up in a full square matrix, and inter-cluster
//! distances come from sums over pairs of points, not from the update formulas of the pack.

pub type Row = [f64; 4];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum How {
    Single,
    Complete,
    Average,
    Weighted,
    Centroid,
    Median,
    Ward,
}

type Check = Result<(), String>;

fn fail(s: String) -> Check {
    Err(s)
}

/// Full matrix from the condensed one.
pub fn square(n: usize, d: &[f64]) -> Vec<f64> {
    let mut out = vec![0.0; n * n];
    let mut next = d.iter();
    for i in 0..n {
        for j in i + 1..n {
            let x = *next.next().unwrap();
            out[i * n + j] = x;
            out[j * n + i] = x;
        }
    }
    out
}

/// The two children of a cluster.
fn kids(z: &[Row], c: usize) -> Option<(usize, usize)> {
    let n = z.len() + 1;
    (c >= n).then(|| (z[c - n][0] as usize, z[c - n][1] as usize))
}

/// The points of every cluster, as sorted lists (small trees only).
fn members(z: &[Row]) -> Vec<Vec<usize>> {
    let n = z.len() + 1;
    let mut out: Vec<Vec<usize>> = (0..n).map(|i| vec![i]).collect();
    for r in z {
        let mut v = out[r[0] as usize].clone();
        v.extend(&out[r[1] as usize]);
        v.sort_unstable();
        out.push(v);
    }
    out
}

/// Is z a tree on n points with right sizes?
pub fn verify_form(n: usize, z: &[Row]) -> Check {
    if z.len() + 1 != n {
        return fail("wrong number of merges".into());
    }
    let mut parent = vec![0; 2 * n - 1];
    let mut size = vec![1.0; n];
    for (t, r) in z.iter().enumerate() {
        let mut s = 0.0;
        for x in [r[0], r[1]] {
            if x < 0.0 || x.floor() != x || x >= (n + t) as f64 {
                return fail(format!("row {t}: id {x}"));
            }
            parent[x as usize] += 1;
            s += size[x as usize];
        }
        if s != r[3] {
            return fail(format!("row {t}: size {} is {s}", r[3]));
        }
        size.push(s);
        if !(r[2] >= 0.0 && r[2] < f64::INFINITY) {
            return fail(format!("row {t}: height"));
        }
    }
    if parent[..2 * n - 2].iter().any(|&p| p != 1) {
        return fail("an id is used twice or never".into());
    }
    Ok(())
}

/// Every merge must have the height given by the definition of the method and be of minimum distance among
/// the live clusters. Any valid choice between ties is accepted. O(n^2) time and memory.
///
/// For each pair of clusters a number S is kept that is additive: the extreme or the sum of d over the pairs of
/// points, or for centroid, median and ward the weighted sum of d^2, and W, the same within a cluster.
/// |c_x - c_y|^2 = S_xy - W_x/2 - W_y/2 for weights that sum to 1 in each cluster (all d Euclidean or not:
/// the update formulas are the same identity).
///
/// The allowance is relative to the numbers added up, plus the rounding to subnormal numbers, so small heights
/// beside large ones count too: where f64 can't hold the squares, numbers with a wider exponent are used.
pub fn verify_merges(n: usize, d: &[f64], how: How, z: &[Row]) -> Check {
    verify_form(n, z)?;
    if d.len() != n * (n - 1) / 2 || d.iter().any(|x| !(*x >= 0.0 && *x < f64::INFINITY)) {
        return fail("the distances are not valid".into());
    }
    if matches!(how, How::Single | How::Complete) {
        return merges_in::<f64>(n, d, how, z, 1.0);
    }
    let top = d.iter().fold(0.0f64, |m, &x| m.max(x));
    let low = d.iter().filter(|x| **x > 0.0).fold(f64::INFINITY, |m, &x| m.min(x));
    if top == 0.0 || (top > 1e-150 && low > top * 1e-100) {
        merges_in::<f64>(n, d, how, z, top.max(f64::MIN_POSITIVE))
    } else {
        merges_in::<Wide>(n, d, how, z, 1.0)
    }
}

/// What `merges_in` computes with.
trait Number: Copy {
    /// Bound for the rounding of one number of the pack to a subnormal one; 0 if none is near.
    const TINY: f64;
    fn of(x: f64) -> Self;
    fn plus(self, y: Self) -> Self;
    fn minus(self, y: Self) -> Self;
    fn times(self, y: Self) -> Self;
    fn root(self) -> Self;
    /// False if they can't be compared.
    fn at_most(self, y: Self) -> bool;
}

impl Number for f64 {
    const TINY: f64 = 0.0;
    fn of(x: f64) -> f64 {
        x
    }
    fn plus(self, y: f64) -> f64 {
        self + y
    }
    fn minus(self, y: f64) -> f64 {
        self - y
    }
    fn times(self, y: f64) -> f64 {
        self * y
    }
    fn root(self) -> f64 {
        self.sqrt()
    }
    fn at_most(self, y: f64) -> bool {
        self <= y
    }
}

/// m 2^e with 1 <= |m| < 2, or m = 0.
#[derive(Clone, Copy, Debug)]
struct Wide {
    m: f64,
    e: i64,
}

impl Wide {
    fn new(m: f64, e: i64) -> Wide {
        if m == 0.0 {
            return Wide { m, e: 0 };
        }
        // subnormal numbers first become normal
        let (m, e) = if m.abs() < f64::MIN_POSITIVE { (m * 2f64.powi(100), e - 100) } else { (m, e) };
        let k = (m.to_bits() >> 52 & 0x7ff) as i64 - 1023;
        Wide { m: f64::from_bits(m.to_bits() & !(0x7ff << 52) | 1023 << 52), e: e + k }
    }
}

impl Number for Wide {
    const TINY: f64 = 5e-324;
    fn of(x: f64) -> Wide {
        Wide::new(x, 0)
    }
    fn plus(self, y: Wide) -> Wide {
        let (a, b) = if self.m == 0.0 || (y.m != 0.0 && y.e > self.e) { (y, self) } else { (self, y) };
        if b.m == 0.0 || a.e - b.e > 100 {
            return a;
        }
        Wide::new(a.m + b.m * 2f64.powi((b.e - a.e) as i32), a.e)
    }
    fn minus(self, y: Wide) -> Wide {
        self.plus(Wide { m: -y.m, e: y.e })
    }
    fn times(self, y: Wide) -> Wide {
        Wide::new(self.m * y.m, self.e + y.e)
    }
    fn root(self) -> Wide {
        let odd = self.e.rem_euclid(2);
        Wide::new((self.m * (1 + odd) as f64).sqrt(), (self.e - odd) / 2)
    }
    fn at_most(self, y: Wide) -> bool {
        self.minus(y).m <= 0.0
    }
}

fn merges_in<T: Number>(n: usize, d: &[f64], how: How, z: &[Row], unit: f64) -> Check {
    use How::*;
    let squared = matches!(how, Centroid | Median | Ward);
    let exact = matches!(how, Single | Complete);
    // a distance or height as it is used: squared or not
    let enter = |x: f64| -> T {
        let x = T::of(x / unit);
        if squared {
            x.times(x)
        } else {
            x
        }
    };
    let zero = T::of(0.0);
    let half = T::of(0.5);
    let mut s = vec![zero; n * n];
    let mut next = d.iter();
    for i in 0..n {
        for j in i + 1..n {
            let x = enter(*next.next().unwrap());
            s[i * n + j] = x;
            s[j * n + i] = x;
        }
    }
    let mut within = vec![zero; n];
    let mut size = vec![1.0f64; n];
    // the row of s that a cluster uses, the clusters by row, birth of the cluster in that row
    let mut place: Vec<usize> = (0..n).collect();
    let mut live: Vec<usize> = (0..n).collect();
    let mut birth = vec![0usize; n];
    let ordered = !matches!(how, Centroid | Median);
    // largest height in rows from .. to: a sparse table
    let mut table = vec![z.iter().map(|r| r[2]).collect::<Vec<f64>>()];
    while 1 << table.len() <= z.len() {
        let half = 1 << (table.len() - 1);
        let last = &table[table.len() - 1];
        table.push((0..last.len() - half).map(|i| last[i].max(last[i + half])).collect());
    }
    let largest = |from: usize, to: usize| {
        let k = (to - from).ilog2() as usize;
        table[k][from].max(table[k][to - (1 << k)])
    };
    // distance of two rows of s and the size of the terms it was computed from
    let dist = |s: &[T], w: &[T], size: &[f64], x: usize, y: usize| -> (T, T) {
        let v = s[x * n + y];
        match how {
            Single | Complete | Weighted => (v, v),
            Average => {
                let v = v.times(T::of(1.0 / (size[x] * size[y])));
                (v, v)
            }
            _ => {
                let f = T::of(if how == Ward { 2.0 * size[x] * size[y] / (size[x] + size[y]) } else { 1.0 });
                let w = w[x].plus(w[y]).times(half);
                (f.times(v.minus(w)), f.times(v.plus(w)))
            }
        }
    };
    // sums of n numbers, plus the pack's own rounding, also of up to n heights to subnormal numbers
    let slack = |terms: T| {
        let relative = terms.times(T::of((n as f64 + 100.0) * 4e-16));
        if T::TINY == 0.0 {
            return relative;
        }
        let tiny = T::of(T::TINY).times(T::of(4.0 * n as f64));
        // (x + tiny)^2 - x^2 for the squares
        let more = if squared { tiny.times(terms.root().times(T::of(2.0)).plus(tiny)) } else { tiny };
        relative.plus(more)
    };
    for (t, r) in z.iter().enumerate() {
        if ordered && t > 0 && r[2] < z[t - 1][2] {
            return fail(format!("row {t}: heights descend"));
        }
        let h = enter(r[2]);
        let (x, y) = (place[r[0] as usize], place[r[1] as usize]);
        let (v, terms) = dist(&s, &within, &size, x, y);
        let allowed = if exact { zero } else { slack(terms) };
        if !(v.minus(h).at_most(allowed) && h.minus(v).at_most(allowed)) {
            return fail(format!("row {t}: height {} is not the distance of the two clusters", r[2]));
        }
        // x and y die now: while a pair with one of them lived, no merge may have been higher than it
        for &i in &live {
            for c in [x, y] {
                if i == c || (c == y && i == x) {
                    continue;
                }
                let since = birth[i].max(birth[c]);
                if since <= t {
                    let (v, terms) = dist(&s, &within, &size, i, c);
                    let top = enter(largest(since, t + 1));
                    if !top.minus(v).at_most(if exact { zero } else { slack(terms.plus(top)) }) {
                        return fail(format!("rows {since}..={t}: a merge is not of minimum distance"));
                    }
                }
            }
        }
        // the union goes to row y
        let (p, q) = match how {
            Weighted | Median => (0.5, 0.5),
            Centroid | Ward => (size[x] / (size[x] + size[y]), size[y] / (size[x] + size[y])),
            _ => (1.0, 1.0),
        };
        let between = s[x * n + y].times(T::of(2.0 * p * q));
        within[y] = within[x].times(T::of(p * p)).plus(within[y].times(T::of(q * q))).plus(between);
        live.retain(|&i| i != x);
        let (p, q) = (T::of(p), T::of(q));
        for &i in &live {
            if i != y {
                let (a, b) = (s[x * n + i], s[y * n + i]);
                let v = match how {
                    Single => {
                        if a.at_most(b) {
                            a
                        } else {
                            b
                        }
                    }
                    Complete => {
                        if a.at_most(b) {
                            b
                        } else {
                            a
                        }
                    }
                    _ => a.times(p).plus(b.times(q)),
                };
                s[y * n + i] = v;
                s[i * n + y] = v;
            }
        }
        size[y] += size[x];
        birth[y] = t + 1;
        place.push(y);
    }
    Ok(())
}

/// Heights again, straight from lists of points: for small n.
pub fn verify_heights_by_pairs(n: usize, d: &[f64], how: How, z: &[Row]) -> Check {
    verify_form(n, z)?;
    let s = square(n, d);
    let m = members(z);
    // weight of each point in each cluster, for the methods defined by recursion
    let mut weight: Vec<Vec<f64>> = (0..n).map(|i| (0..n).map(|j| f64::from(u8::from(i == j))).collect()).collect();
    for r in z {
        let (a, b) = (&weight[r[0] as usize], &weight[r[1] as usize]);
        weight.push(a.iter().zip(b).map(|(x, y)| (x + y) / 2.0).collect());
    }
    for (t, r) in z.iter().enumerate() {
        let (a, b) = (r[0] as usize, r[1] as usize);
        let pairs = || m[a].iter().flat_map(|&i| m[b].iter().map(move |&j| (i, j)));
        let v = |(i, j): (usize, usize)| s[i * n + j];
        let bilinear = |p: &[f64], q: &[f64], power: i32| -> f64 {
            (0..n * n).map(|k| p[k / n] * q[k % n] * s[k].powi(power)).sum()
        };
        let even = |c: usize| -> Vec<f64> {
            (0..n).map(|i| if m[c].contains(&i) { 1.0 / m[c].len() as f64 } else { 0.0 }).collect()
        };
        let centers = |p: &[f64], q: &[f64]| {
            (bilinear(p, q, 2) - bilinear(p, p, 2) / 2.0 - bilinear(q, q, 2) / 2.0).max(0.0).sqrt()
        };
        let (x, y) = (m[a].len() as f64, m[b].len() as f64);
        let want = match how {
            How::Single => pairs().map(v).fold(f64::INFINITY, f64::min),
            How::Complete => pairs().map(v).fold(0.0, f64::max),
            How::Average => pairs().map(v).sum::<f64>() / (x * y),
            How::Weighted => bilinear(&weight[a], &weight[b], 1),
            How::Median => centers(&weight[a], &weight[b]),
            How::Centroid => centers(&even(a), &even(b)),
            How::Ward => (2.0 * x * y / (x + y)).sqrt() * centers(&even(a), &even(b)),
        };
        let scale = d.iter().fold(0.0f64, |m, &x| m.max(x));
        let error = (want - r[2]).abs();
        if !(error <= 1e-11 * scale || (error <= 1e-7 * scale && want <= 1e-3 * scale)) {
            return fail(format!("row {t}: height {} but {want} by pairs", r[2]));
        }
    }
    Ok(())
}

/// The tie rules of SPEC.md, literally, on the full matrix: the rows that single linkage or the
/// chain must give when all inter-cluster distances are computed exactly (integers, no rounding).
pub fn by_rules(n: usize, d: &[f64], how: How) -> Vec<Row> {
    let mut s = square(n, d);
    // (height, one point of each side)
    let mut found: Vec<(f64, usize, usize)> = vec![];
    if how == How::Single {
        let mut tree = vec![0];
        while tree.len() < n {
            let near = |i: usize| tree.iter().map(|&j| s[i * n + j]).fold(f64::INFINITY, f64::min);
            let next = (0..n).filter(|i| !tree.contains(i)).min_by(|&i, &j| near(i).total_cmp(&near(j))).unwrap();
            found.push((near(next), tree[tree.len() - 1], next));
            tree.push(next);
        }
    } else {
        let mut size = vec![1.0; n];
        let mut chain: Vec<usize> = vec![];
        while found.len() < n - 1 {
            let live: Vec<usize> = (0..n).filter(|&i| size[i] > 0.0).collect();
            let x = *chain.last().unwrap_or(&live[0]);
            if chain.is_empty() {
                chain.push(x);
            }
            let least = live.iter().filter(|&&i| i != x).map(|&i| s[x * n + i]).fold(f64::INFINITY, f64::min);
            let before = chain.len().checked_sub(2).map(|k| chain[k]).filter(|&p| s[x * n + p] == least);
            let Some(p) = before else {
                chain.push(*live.iter().find(|&&i| i != x && s[x * n + i] == least).unwrap());
                continue;
            };
            chain.truncate(chain.len() - 2);
            let (x, y) = (x.min(p), x.max(p));
            found.push((least, x, y));
            for &i in live.iter().filter(|&&i| i != x && i != y) {
                let (a, b) = (s[x * n + i], s[y * n + i]);
                let v = match how {
                    How::Complete => a.max(b),
                    How::Weighted => (a + b) / 2.0,
                    How::Average => (size[x] * a + size[y] * b) / (size[x] + size[y]),
                    _ => panic!("no rules here for {how:?}"),
                };
                s[y * n + i] = v;
                s[i * n + y] = v;
            }
            size[y] += size[x];
            size[x] = 0.0;
        }
    }
    found.sort_by(|p, q| p.0.partial_cmp(&q.0).unwrap());
    let mut group: Vec<usize> = (0..n).collect();
    let mut out = vec![];
    for (t, &(h, x, y)) in found.iter().enumerate() {
        let (a, b) = (group[x].min(group[y]), group[x].max(group[y]));
        group.iter_mut().filter(|g| **g == a || **g == b).for_each(|g| *g = n + t);
        out.push([a as f64, b as f64, h, group.iter().filter(|&&g| g == n + t).count() as f64]);
    }
    out
}

/// Largest value among the merges below and at each merge, by walking (quadratic at worst).
fn tops(z: &[Row], value: &[f64]) -> Vec<f64> {
    let n = z.len() + 1;
    let mut out = value.to_vec();
    for t in 0..z.len() {
        let mut stack = vec![n + t];
        while let Some(c) = stack.pop() {
            if let Some((a, b)) = kids(z, c) {
                out[t] = out[t].max(value[c - n]);
                stack.extend([a, b]);
            }
        }
    }
    out
}

/// The labels from the rule for clusters = largest subtrees with `value` <= t throughout.
fn labels(z: &[Row], value: &[f64], t: f64) -> Vec<usize> {
    let n = z.len() + 1;
    let top = tops(z, value);
    // clusters in the order of the walk, by recursion turned into a list of tasks
    enum Task {
        Merge(usize),
        Point(usize),
    }
    let mut out = vec![0; n];
    let mut count = 0;
    let mut tasks = vec![Task::Merge(2 * n - 2)];
    while let Some(task) = tasks.pop() {
        match task {
            Task::Point(i) => {
                count += 1;
                out[i] = count;
            }
            Task::Merge(c) if top[c - n] <= t => {
                count += 1;
                let mut stack = vec![c];
                while let Some(c) = stack.pop() {
                    match kids(z, c) {
                        Some((a, b)) => stack.extend([a, b]),
                        None => out[c] = count,
                    }
                }
            }
            Task::Merge(c) => {
                let (a, b) = kids(z, c).unwrap();
                // reversed, because the last one is done first
                tasks.extend([b, a].into_iter().filter(|&c| c < n).map(Task::Point));
                tasks.extend([b, a].into_iter().filter(|&c| c >= n).map(Task::Merge));
            }
        }
    }
    out
}

/// What a cut was asked for.
#[derive(Clone, Copy, Debug)]
pub enum Cut<'a> {
    Distance(f64),
    Count(usize),
    /// Coefficients per merge and the threshold.
    Inconsistent(&'a [f64], f64),
    LastMerges(usize),
}

pub fn verify_cut(z: &[Row], cut: Cut, got: &[usize]) -> Check {
    let n = z.len() + 1;
    let heights: Vec<f64> = z.iter().map(|r| r[2]).collect();
    let want = match cut {
        Cut::Distance(t) => labels(z, &heights, t),
        Cut::Inconsistent(v, t) => labels(z, v, t),
        Cut::Count(k) if k >= n => (1..=n).collect(),
        Cut::Count(k) => {
            // try every height, smallest first
            let mut all = heights.clone();
            all.sort_by(f64::total_cmp);
            let top = tops(z, &heights);
            let clusters = |t: f64| n - top.iter().filter(|&&x| x <= t).count();
            labels(z, &heights, all.into_iter().find(|&t| clusters(t) <= k).unwrap())
        }
        Cut::LastMerges(k) => {
            // Python's heapq on negated ids, from its documented invariant and the order of pushes and pops
            let mut h = vec![-(2 * n as i64 - 2)];
            fn sift_up(h: &mut [i64], mut p: usize) {
                while p > 0 && h[p] < h[(p - 1) >> 1] {
                    h.swap(p, (p - 1) >> 1);
                    p = (p - 1) >> 1;
                }
            }
            for _ in 1..k {
                let (a, b) = kids(z, -h[0] as usize).unwrap();
                h.push(-(a as i64));
                let last = h.len() - 1;
                sift_up(&mut h, last);
                // the old front leaves; the hole sinks to the bottom, then the new entry rises from it
                let mut hole = 0;
                while 2 * hole + 1 < h.len() {
                    let (l, r) = (2 * hole + 1, 2 * hole + 2);
                    let c = if r < h.len() && h[r] <= h[l] { r } else { l };
                    h[hole] = h[c];
                    hole = c;
                }
                h[hole] = -(b as i64);
                sift_up(&mut h, hole);
            }
            let mut out = vec![0; n];
            for (label, c) in h.into_iter().enumerate() {
                let mut stack = vec![-c as usize];
                while let Some(c) = stack.pop() {
                    match kids(z, c) {
                        Some((a, b)) => stack.extend([a, b]),
                        None => out[c] = label,
                    }
                }
            }
            out
        }
    };
    if got == want {
        Ok(())
    } else {
        fail(format!("{cut:?}: labels {got:?} instead of {want:?}"))
    }
}

/// Statistics by the definition. `scipy`: the raw formula, whose variance may be wrong by the rounding of its two
/// large terms and whose coefficient is made from its own mean and deviation. It needs heights with squares
/// in the range of f64; rows with more than one height outside 1e-140 to 1e150 are not judged but refused.
pub fn verify_stats(z: &[Row], depth: usize, scipy: bool, got: &[Row]) -> Check {
    let n = z.len() + 1;
    if got.len() != n - 1 {
        return fail("wrong number of rows".into());
    }
    let near = |a: f64, b: f64, t: f64| (a - b).abs() <= t;
    for (i, g) in got.iter().enumerate() {
        let mut level = vec![n + i];
        let mut h = vec![];
        for _ in 0..depth.max(1) {
            h.extend(level.iter().map(|&c| z[c - n][2]));
            level = level.iter().flat_map(|&c| <[usize; 2]>::from(kids(z, c).unwrap())).filter(|&c| c >= n).collect();
        }
        let c = h.len() as f64;
        // relative to the smallest height, in units of the range
        let low = h.iter().copied().fold(f64::INFINITY, f64::min);
        let range = h.iter().copied().fold(0.0, f64::max) - low;
        let big = low + range;
        let bad = |what: &str| fail(format!("row {i}: {g:?}: {what} for the heights {h:?}"));
        if g[2] != c {
            return bad("count");
        }
        if h.len() == 1 {
            // nothing is rounded, in either formula
            if g[0] != low || g[1] != 0.0 || g[3] != 0.0 {
                return bad("one height");
            }
            continue;
        }
        let units = if range > 0.0 { range } else { 1.0 };
        let e: Vec<f64> = h.iter().map(|x| (x - low) / units).collect();
        let mean = e.iter().sum::<f64>() / c;
        let var = e.iter().map(|x| (x - mean) * (x - mean)).sum::<f64>() / (c - 1.0);
        if !near(g[0], low + mean * units, big * (c + 2.0) * 3e-16 + 5e-324) {
            return bad("mean");
        }
        if !(g[1] >= 0.0 && g[1] < f64::INFINITY) {
            return bad("deviation");
        }
        if scipy {
            if big > 0.0 && !(1e-140..=1e150).contains(&big) {
                return bad("squares out of range, not judged");
            }
            if !near((g[1] / units).powi(2), var, (c + 2.0) * 7e-16 * (big / units).powi(2)) {
                return bad("deviation");
            }
            let coefficient = if g[1] == 0.0 { 0.0 } else { (z[i][2] - g[0]) / g[1] };
            if !near(g[3], coefficient, coefficient.abs() * 1e-15) {
                return bad("coefficient");
            }
        } else if range == 0.0 {
            if g[0] != low || g[1] != 0.0 || g[3] != 0.0 {
                return bad("equal heights");
            }
        } else {
            let (sd, loss) = (var.sqrt(), c * 1e-14);
            let coefficient = ((z[i][2] - low) / range - mean) / sd;
            if !near(g[1] / range, sd, sd * loss + 5e-324 / range) {
                return bad("deviation");
            }
            if !near(g[3], coefficient, (coefficient.abs() + 1.0) * loss * 4.0) {
                return bad("coefficient");
            }
        }
    }
    Ok(())
}

/// Heights at which each pair first meets: groups are merged one row after the other.
pub fn verify_cophenetic(z: &[Row], got: &[f64]) -> Check {
    let n = z.len() + 1;
    if got.len() != n * (n - 1) / 2 {
        return fail("wrong length".into());
    }
    let s = square(n, got);
    let mut groups: Vec<Vec<usize>> = (0..n).map(|i| vec![i]).collect();
    for r in z {
        let a = std::mem::take(&mut groups[r[0] as usize]);
        let b = std::mem::take(&mut groups[r[1] as usize]);
        for &i in &a {
            if let Some(&j) = b.iter().find(|&&j| s[i * n + j] != r[2]) {
                return fail(format!("points {i} and {j}: {} instead of {}", s[i * n + j], r[2]));
            }
        }
        groups.push([a, b].concat());
    }
    Ok(())
}

pub fn verify_correlation(x: &[f64], y: &[f64], got: Option<f64>) -> Check {
    let constant = |v: &[f64]| v.iter().all(|a| *a == v[0]);
    let finite = |v: &[f64]| v.iter().all(|a| a.is_finite());
    let none = x.len() != y.len() || x.len() < 2 || !finite(x) || !finite(y) || constant(x) || constant(y);
    let Some(g) = got else {
        return if none { Ok(()) } else { fail("no coefficient".into()) };
    };
    if none {
        return fail("a coefficient where there is none".into());
    }
    // map each vector to [0, 1] first
    let unit = |v: &[f64]| -> Vec<f64> {
        let (low, high) = v.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(l, h), &a| (l.min(a), h.max(a)));
        // halves where the difference would overflow
        let f = if (high - low).is_finite() { 1.0 } else { 0.5 };
        v.iter().map(|a| (a * f - low * f) / (high * f - low * f)).collect()
    };
    let (x, y) = (unit(x), unit(y));
    let c = x.len() as f64;
    let (mx, my) = (x.iter().sum::<f64>() / c, y.iter().sum::<f64>() / c);
    let dot = |a: &[f64], ma: f64, b: &[f64], mb: f64| a.iter().zip(b).map(|(p, q)| (p - ma) * (q - mb)).sum::<f64>();
    let want = dot(&x, mx, &y, my) / (dot(&x, mx, &x, mx) * dot(&y, my, &y, my)).sqrt();
    if !((g - want).abs() <= c * 1e-15 + 1e-12) {
        return fail(format!("correlation {g} but it is {want}"));
    }
    Ok(())
}

fn walk(z: &[Row]) -> Vec<usize> {
    let mut out = vec![];
    let mut stack = vec![2 * z.len()];
    while let Some(c) = stack.pop() {
        match kids(z, c) {
            Some((a, b)) => stack.extend([b, a]),
            None => out.push(c),
        }
    }
    out
}

pub fn verify_leaves(z: &[Row], got: &[usize]) -> Check {
    if got == walk(z) {
        Ok(())
    } else {
        fail("wrong leaf order".into())
    }
}

/// The new tree must be the old one up to exchanged children, its sum the one of its leaf order, and
/// the smallest possible: by the recursion over (end, end) with four loops, O(n^4), so for n up to about 60.
pub fn verify_order(z: &[Row], d: &[f64], new: &[Row], sum: f64, minimum: bool) -> Check {
    let n = z.len() + 1;
    if new.len() != z.len() {
        return fail("wrong number of merges".into());
    }
    for (t, (p, q)) in z.iter().zip(new).enumerate() {
        let same = (p[0], p[1]) == (q[0], q[1]) || (p[0], p[1]) == (q[1], q[0]);
        if !same || p[2] != q[2] || p[3] != q[3] {
            return fail(format!("row {t} is another merge"));
        }
    }
    let s = square(n, d);
    let w = walk(new);
    // where sums could overflow, everything is made smaller
    let f = if d.iter().any(|&x| x > 1e300) { 2f64.powi(-20) } else { 1.0 };
    let real: f64 = w.windows(2).map(|p| s[p[0] * n + p[1]] * f).sum();
    // n - 2 additions: two points have one distance and nothing to round
    let error = (n - 2) as f64 * 4e-16;
    // infinity is right for a sum above the largest number, and for n > 2 also for one below it by less than the rounding
    let over = sum == f64::INFINITY && real * (1.0 + error) > f64::MAX * f;
    if !(over || (sum * f - real).abs() <= real * error) {
        return fail(format!("sum {sum} but it is {}", real / f));
    }
    if !minimum {
        return Ok(());
    }
    let m = members(z);
    let mut best = vec![f64::INFINITY; n * n];
    (0..n).for_each(|i| best[i * n + i] = 0.0);
    for r in z {
        let (a, b) = (&m[r[0] as usize], &m[r[1] as usize]);
        let mut new = vec![];
        for &u in a {
            for &w in b {
                let mut x = f64::INFINITY;
                for &p in a {
                    for &q in b {
                        // infinite where p cannot stand opposite to u
                        x = x.min(best[u * n + p] + s[p * n + q] * f + best[q * n + w]);
                    }
                }
                new.push((u, w, x));
            }
        }
        // the ends of the union lie in different children: older sums cover only a part of it
        for side in [a, b] {
            for &i in side {
                side.iter().for_each(|&j| best[i * n + j] = f64::INFINITY);
            }
        }
        for (u, w, x) in new {
            best[u * n + w] = x;
            best[w * n + u] = x;
        }
    }
    let least = best.iter().copied().fold(f64::INFINITY, f64::min);
    if !(real <= least * (1.0 + error)) {
        return fail(format!("sum {sum}, but {} is possible", least / f));
    }
    Ok(())
}

/// The tie rule of the leaf order for small n and sums without rounding: among all arrangements of least sum the smallest
/// ends of the root, then from the root down the smallest inner ends of each merge, by the places in the old leaf order,
/// child a first.
pub fn verify_order_ties(z: &[Row], d: &[f64], new: &[Row]) -> Check {
    let n = z.len() + 1;
    let s = square(n, d);
    let mut old = vec![0; n];
    walk(z).into_iter().enumerate().for_each(|(p, i)| old[i] = p);
    let m = members(z);
    let mut all: Vec<(f64, Vec<usize>)> = (0..1u32 << (n - 1))
        .map(|turn| {
            let mut t = z.to_vec();
            (0..n - 1).filter(|k| turn >> k & 1 == 1).for_each(|k| t[k].swap(0, 1));
            let w = walk(&t);
            (w.windows(2).map(|p| s[p[0] * n + p[1]]).sum(), w)
        })
        .collect();
    let least = all.iter().map(|x| x.0).fold(f64::INFINITY, f64::min);
    // one of each pair of mirror images: child a of the root on the left
    let root = kids(z, 2 * n - 2).unwrap();
    all.retain(|x| x.0 == least && m[root.0].contains(&x.1[0]));
    let mut keep = |key: &dyn Fn(&[usize]) -> (usize, usize)| {
        let first = all.iter().map(|x| key(&x.1)).min().unwrap();
        all.retain(|x| key(&x.1) == first);
    };
    keep(&|w| (old[w[0]], old[w[n - 1]]));
    for c in (n..2 * n - 1).rev() {
        let (a, b) = kids(z, c).unwrap();
        // the neighbours where the two children meet
        keep(&|w| {
            let p = w.windows(2).find(|p| m[a].contains(&p[0]) && m[b].contains(&p[1]) || m[b].contains(&p[0]) && m[a].contains(&p[1]));
            let p = p.unwrap();
            if m[a].contains(&p[0]) {
                (old[p[0]], old[p[1]])
            } else {
                (old[p[1]], old[p[0]])
            }
        });
    }
    if all.len() == 1 && all[0].1 == walk(new) {
        Ok(())
    } else {
        fail(format!("leaves {:?}, by the tie rule {:?}", walk(new), all[0].1))
    }
}

/// The smallest sum over all 2^(n-1) arrangements, tried one by one (n <= 12).
pub fn least_by_trying(z: &[Row], d: &[f64]) -> f64 {
    let n = z.len() + 1;
    let s = square(n, d);
    (0..1u32 << (n - 1))
        .map(|turn| {
            let mut t = z.to_vec();
            (0..n - 1).filter(|k| turn >> k & 1 == 1).for_each(|k| t[k].swap(0, 1));
            walk(&t).windows(2).map(|p| s[p[0] * n + p[1]]).sum::<f64>()
        })
        .fold(f64::INFINITY, f64::min)
}
