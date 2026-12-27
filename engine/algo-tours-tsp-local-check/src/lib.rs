//! Checks a travelling salesman answer from the input alone. No code is shared with the pack.
//!
//! Paths are treated as lists here (the pack uses an extra city), moves are enumerated by position,
//! and the constructions are written straight from their definitions, without any search structure.

/// The cost function: exact integers or doubles, from a matrix or from points.
pub enum Costs {
    Int { n: usize, a: Vec<i128>, symmetric: bool },
    Real { n: usize, a: Vec<f64>, symmetric: bool },
    RealPoints { dim: usize, xs: Vec<f64> },
    IntPoints { dim: usize, xs: Vec<i64> },
}

/// Runs the body with `d`, the cost of a pair as i128 or f64.
macro_rules! with_costs {
    ($c:expr, $d:ident => $body:expr) => {
        match $c {
            Costs::Int { n, a, .. } => {
                let $d = &|i: usize, j: usize| a[i * n + j];
                $body
            }
            Costs::Real { n, a, .. } => {
                let $d = &|i: usize, j: usize| a[i * n + j];
                $body
            }
            Costs::RealPoints { dim, xs } => {
                let $d = &|i: usize, j: usize| distance(*dim, xs, i, j);
                $body
            }
            Costs::IntPoints { dim, xs } => {
                let $d = &|i: usize, j: usize| nearest_integer(*dim, xs, i, j);
                $body
            }
        }
    };
}

/// The plain formula if its squares are ordinary numbers, otherwise after division by the largest difference.
fn distance(dim: usize, xs: &[f64], i: usize, j: usize) -> f64 {
    let t = |k: usize| if k < dim { xs[i * dim + k] - xs[j * dim + k] } else { 0.0 };
    let big = t(0).abs().max(t(1).abs()).max(t(2).abs());
    if big > 1e-140 && big < 1e140 {
        (t(0) * t(0) + t(1) * t(1) + t(2) * t(2)).sqrt()
    } else if big == 0.0 {
        0.0
    } else {
        ((t(0) / big).powi(2) + (t(1) / big).powi(2) + (t(2) / big).powi(2)).sqrt() * big
    }
}

/// The nearest integer of the distance between integer points, by integer arithmetic. SPEC.md promises this value for
/// distances below 2^24; above, the rounded binary64 distance can be the next integer, and this program can't judge it.
fn nearest_integer(dim: usize, xs: &[i64], i: usize, j: usize) -> i128 {
    let s: i128 = (0..dim).map(|k| ((xs[i * dim + k] - xs[j * dim + k]) as i128).pow(2)).sum();
    // r = floor(sqrt s), then up if s > (r + 1/2)^2 = r^2 + r + 1/4
    let mut r = (s as f64).sqrt() as i128;
    while r * r > s {
        r -= 1;
    }
    while (r + 1) * (r + 1) <= s {
        r += 1;
    }
    if s > r * r + r {
        r + 1
    } else {
        r
    }
}

#[derive(Clone, Copy, Debug)]
pub struct PathEnds {
    pub start: Option<usize>,
    pub end: Option<usize>,
}

/// What the answer claims about the moves that are left.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Claim {
    pub two_opt: bool,
    pub or_opt: bool,
}

fn symmetric<T: PartialEq>(n: usize, a: &[T]) -> bool {
    (0..n).all(|i| (0..i).all(|j| a[i * n + j] == a[j * n + i]))
}

impl Costs {
    pub fn int_matrix(n: usize, a: &[i64]) -> Costs {
        let a: Vec<i128> = a.iter().map(|&x| x as i128).collect();
        Costs::Int { n, symmetric: symmetric(n, &a), a }
    }
    pub fn real_matrix(n: usize, a: &[f64]) -> Costs {
        Costs::Real { n, symmetric: symmetric(n, a), a: a.to_vec() }
    }
    /// Euclidean distances of points given row by row.
    pub fn euclid(dim: usize, xs: &[f64]) -> Costs {
        Costs::RealPoints { dim, xs: xs.to_vec() }
    }
    /// EUC_2D or EUC_3D of integer points.
    pub fn euc_2d(dim: usize, xs: &[i64]) -> Costs {
        Costs::IntPoints { dim, xs: xs.to_vec() }
    }
    /// All costs as doubles, row by row.
    pub fn table(&self) -> Vec<f64> {
        trait F {
            fn f(self) -> f64;
        }
        impl F for f64 {
            fn f(self) -> f64 {
                self
            }
        }
        impl F for i128 {
            fn f(self) -> f64 {
                self as f64
            }
        }
        let n = self.n();
        with_costs!(self, d => (0..n * n).map(|x| d(x / n, x % n).f()).collect())
    }
    pub fn n(&self) -> usize {
        match self {
            Costs::Int { n, .. } | Costs::Real { n, .. } => *n,
            Costs::RealPoints { dim, xs } => xs.len() / dim,
            Costs::IntPoints { dim, xs } => xs.len() / dim,
        }
    }
    pub fn is_symmetric(&self) -> bool {
        match self {
            Costs::Int { symmetric, .. } | Costs::Real { symmetric, .. } => *symmetric,
            _ => true,
        }
    }
}

/// Arithmetic needed below.
trait Number: Copy + PartialOrd + std::fmt::Display + std::ops::Add<Output = Self> + std::ops::Sub<Output = Self> + Default {
    /// The largest gain that a certified tour of this length may leave.
    fn allowed(length: Self) -> Self;
    /// Is this the stated length, up to the rounding of a plain sum of n terms?
    fn is_length(self, n: usize, stated: Stated) -> bool;
}
impl Number for i128 {
    fn allowed(_: i128) -> i128 {
        0
    }
    fn is_length(self, _: usize, stated: Stated) -> bool {
        matches!(stated, Stated::Int(x) if x as i128 == self)
    }
}
impl Number for f64 {
    fn allowed(length: f64) -> f64 {
        // eps of SPEC.md, and the rounding of this program's own sums
        length * 1.01e-12
    }
    fn is_length(self, n: usize, stated: Stated) -> bool {
        let tolerance = self * (n as f64 + 8.0) * 1.2e-16 + n as f64 * 5e-324;
        matches!(stated, Stated::Real(x) if (x - self).abs() <= tolerance)
    }
}

fn is_permutation(n: usize, order: &[usize]) -> bool {
    let mut v = order.to_vec();
    v.sort_unstable();
    v.into_iter().eq(0..n)
}

fn total<T: Number>(d: &impl Fn(usize, usize) -> T, order: &[usize], closed: bool) -> T {
    let n = order.len();
    let mut s = T::default();
    for w in order.windows(2) {
        s = s + d(w[0], w[1]);
    }
    if closed && n > 1 {
        s = s + d(order[n - 1], order[0]);
    }
    s
}

/// A stated length.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Stated {
    Int(i64),
    Real(f64),
}

/// Everything else that an answer says about how it was found.
#[derive(Clone, Copy, Debug)]
pub struct Report<'a> {
    /// The order the search started from (from `build`, or the caller's own), if known.
    pub start: Option<&'a [usize]>,
    pub start_length: Stated,
    pub moves: u64,
    pub kicks: u64,
    pub kicks_asked: u64,
    /// The neighbourhoods asked for, none without a search. Must the class be a certificate?
    pub asked: Claim,
    pub certify: bool,
    pub claim: Claim,
    pub stopped: bool,
}

/// Tests the start length, the counts and the kind of claim against what was asked for. `length` is the
/// final one, already tested by `verify`.
pub fn verify_report(
    c: &Costs,
    path: Option<PathEnds>,
    order: &[usize],
    length: Stated,
    r: &Report,
) -> Result<(), String> {
    let n = c.n();
    let closed = path.is_none();
    if let Some(start) = r.start {
        if !is_permutation(n, start) {
            return Err("the start is not a permutation".into());
        }
        if !with_costs!(c, d => total(d, start, closed).is_length(n, r.start_length)) {
            return Err("wrong start length".into());
        }
    }
    let grew = match (r.start_length, length) {
        (Stated::Int(a), Stated::Int(b)) => b > a,
        (Stated::Real(a), Stated::Real(b)) => b > a,
        _ => return Err("start length of the wrong kind".into()),
    };
    if grew {
        return Err("longer than the start".into());
    }
    if r.moves == 0 && r.kicks == 0 {
        let same = r.start.map_or(true, |s| cycle_edges(s, closed, c.is_symmetric()) == cycle_edges(order, closed, c.is_symmetric()));
        if !same || r.start_length != length {
            return Err("no moves, but the tour changed".into());
        }
    }
    if r.stopped {
        return if r.claim.two_opt || r.claim.or_opt { Err("a claim although stopped".into()) } else { Ok(()) };
    }
    let improve = r.asked != Claim::default();
    let kicks = if improve && n + usize::from(!closed) >= 8 { r.kicks_asked } else { 0 };
    if r.kicks != kicks || (!improve && r.moves > 0) {
        return Err("wrong counts".into());
    }
    if r.claim != r.asked && (r.certify || r.claim != Claim::default()) {
        return Err("the claim is not the one asked for".into());
    }
    Ok(())
}

fn cycle_edges(order: &[usize], closed: bool, symmetric: bool) -> Vec<(usize, usize)> {
    let n = order.len();
    let mut e: Vec<_> = (0..if closed { n } else { n.saturating_sub(1) })
        .map(|i| (order[i], order[(i + 1) % n]))
        .map(|(a, b)| if symmetric { (a.min(b), a.max(b)) } else { (a, b) })
        .collect();
    e.sort_unstable();
    e
}

/// Tests the form of the order, the stated length and the stated local optimality.
pub fn verify(c: &Costs, path: Option<PathEnds>, order: &[usize], length: Stated, claim: Claim) -> Result<(), String> {
    let n = c.n();
    if !is_permutation(n, order) {
        return Err("not a permutation".into());
    }
    if n > 0 {
        let (first, last) = (order[0], order[n - 1]);
        let form = match path {
            None => first == 0 && (n < 3 || !c.is_symmetric() || order[1] < last),
            Some(PathEnds { start: None, end: None }) => !c.is_symmetric() || first <= last,
            Some(p) => p.start.map_or(true, |s| s == first) && p.end.map_or(true, |e| e == last),
        };
        if !form {
            return Err("wrong form of the order".into());
        }
    }
    let symmetric = c.is_symmetric();
    if claim.two_opt && !symmetric {
        return Err("a claim about 2-opt for an asymmetric matrix".into());
    }
    with_costs!(c, d => {
        let l = total(d, order, path.is_none());
        if !l.is_length(n, length) {
            return Err(format!("length {length:?} but it is {l}"));
        }
        left_gain(n, d, symmetric, path, order, claim, l)
            .map_or(Ok(()), |m| Err(format!("improving move left: {m}")))
    })
}

/// An improving move that is left, if there is one.
fn left_gain<T: Number>(
    n: usize,
    cost: &impl Fn(usize, usize) -> T,
    symmetric: bool,
    path: Option<PathEnds>,
    order: &[usize],
    claim: Claim,
    length: T,
) -> Option<String> {
    let allowed = T::allowed(length);
    let closed = path.is_none();
    let d = |x: Option<usize>, y: Option<usize>| match (x, y) {
        (Some(x), Some(y)) => cost(x, y),
        _ => T::default(),
    };
    let ends = path.unwrap_or(PathEnds { start: None, end: None });
    // the city before position i and the one at position i, None beyond a path's end
    let at = |i: isize| -> Option<usize> {
        if closed {
            Some(order[i.rem_euclid(n as isize) as usize])
        } else {
            usize::try_from(i).ok().and_then(|i| order.get(i).copied())
        }
    };
    let m = n as isize;
    if claim.two_opt {
        for i in 0..m {
            if i == 0 && ends.start.is_some() {
                continue;
            }
            for j in i + 1..m {
                if (j == m - 1 && ends.end.is_some()) || (closed && j - i + 1 >= m - 1) {
                    continue;
                }
                let old = d(at(i - 1), at(i)) + d(at(j), at(j + 1));
                let new = d(at(i - 1), at(j)) + d(at(i), at(j + 1));
                if old - new > allowed {
                    return Some(format!("reverse positions {i}..={j}"));
                }
            }
        }
    }
    if claim.or_opt && !closed {
        if let Some(m) = left_over_the_ends(cost, symmetric, ends, order, allowed) {
            return Some(m);
        }
    }
    if claim.or_opt {
        for len in 1..=3isize {
            if len > m - 1 {
                break;
            }
            for i in 0..m {
                if !closed && i + len > m {
                    continue;
                }
                if !closed && ((i == 0 && ends.start.is_some()) || (i + len == m && ends.end.is_some())) {
                    continue;
                }
                let (p, s, e, q) = (at(i - 1), at(i), at(i + len - 1), at(i + len));
                let out = d(p, s) + d(e, q) - d(p, q);
                // the gap before position g, g running over the rest of the tour
                let gaps = if closed { i + len + 1..=i + m - 1 } else { 0..=m };
                for g in gaps {
                    if !closed {
                        if g >= i && g <= i + len {
                            continue;
                        }
                        if (g == 0 && ends.start.is_some()) || (g == m && ends.end.is_some()) {
                            continue;
                        }
                    }
                    let (u, v) = (at(g - 1), at(g));
                    let gap = out + d(u, v);
                    let plain = gap - d(u, s) - d(e, v);
                    let turned = gap - d(u, e) - d(s, v);
                    if plain > allowed || (symmetric && turned > allowed) {
                        return Some(format!("move {len} cities from position {i} to the gap before {g}"));
                    }
                }
            }
        }
    }
    None
}

/// For paths: the segments of SPEC.md that contain the joint. In terms of the list: the last `t` cities and the first `h` ones,
/// t + h <= 2, are cut off; the ends of the rest are joined; the rest is cut open between two neighbours u, v;
/// and the pieces are put back at the new ends, h .. v .. u .. t, or with the pieces exchanged and reversed.
fn left_over_the_ends<T: Number>(
    cost: &impl Fn(usize, usize) -> T,
    symmetric: bool,
    ends: PathEnds,
    order: &[usize],
    allowed: T,
) -> Option<String> {
    let n = order.len();
    for h in 0..3 {
        for t in 0..3 - h {
            if n < h + t + 2 || (h == 0 && ends.start.is_some()) || (t == 0 && ends.end.is_some()) {
                continue;
            }
            let (head, rest, tail) = (&order[..h], &order[h..n - t], &order[n - t..]);
            // what it costs to have x before the head, x after the tail, and the other way round
            let joined = |x: Option<&usize>, y: Option<&usize>| match (x, y) {
                (Some(&x), Some(&y)) => cost(x, y),
                _ => T::default(),
            };
            let (p, q) = (rest.last(), rest.first());
            let out = joined(head.last(), q) + joined(p, tail.first()) - joined(p, q);
            for (i, w) in rest.windows(2).enumerate() {
                let (u, v) = (w.first(), w.last());
                let gap = out + joined(u, v);
                let plain = gap - joined(head.last(), v) - joined(u, tail.first());
                let turned = gap - joined(tail.first(), v) - joined(u, head.last());
                if plain > allowed || (symmetric && turned > allowed) {
                    return Some(format!("open the path at {}, with {h} cities of its beginning and {t} of its end", h + i + 1));
                }
            }
        }
    }
    None
}

/// The shortest length, by dynamic programming over subsets (n <= 14).
pub fn optimum(c: &Costs, path: Option<PathEnds>) -> f64 {
    fn dp<T: Number>(n: usize, d: &impl Fn(usize, usize) -> T, path: Option<PathEnds>) -> T {
        if n <= 1 {
            return T::default();
        }
        assert!(n <= 14);
        let full = (1usize << n) - 1;
        let mut best: Vec<Option<T>> = vec![None; (full + 1) * n];
        for s in 0..n {
            let ok = path.map_or(s == 0, |p| p.start.map_or(true, |x| x == s));
            if ok {
                best[(1 << s) * n + s] = Some(T::default());
            }
        }
        for set in 1..=full {
            for u in 0..n {
                let Some(x) = best[set * n + u] else { continue };
                for v in 0..n {
                    if set >> v & 1 == 0 {
                        let y = x + d(u, v);
                        let slot = &mut best[(set | 1 << v) * n + v];
                        if slot.map_or(true, |z| y < z) {
                            *slot = Some(y);
                        }
                    }
                }
            }
        }
        let mut out: Option<T> = None;
        for u in 0..n {
            let ok = path.map_or(u != 0, |p| p.end.map_or(true, |x| x == u));
            let Some(x) = best[full * n + u].filter(|_| ok) else { continue };
            let y = if path.is_none() { x + d(u, 0) } else { x };
            if out.map_or(true, |z| y < z) {
                out = Some(y);
            }
        }
        out.unwrap_or_default()
    }
    let n = c.n();
    #[allow(clippy::unnecessary_cast)]
    {
        with_costs!(c, d => dp(n, d, path) as f64)
    }
}

/// Two edges of a closed tour of points in the plane that cross properly, by more than rounding.
pub fn crossing(xs: &[f64], order: &[usize]) -> Option<(usize, usize)> {
    let n = order.len();
    let p = |i: usize| (xs[2 * order[i % n]], xs[2 * order[i % n] + 1]);
    let side = |a: (f64, f64), b: (f64, f64), c: (f64, f64)| {
        let (l, r) = ((b.0 - a.0) * (c.1 - a.1), (b.1 - a.1) * (c.0 - a.0));
        let x = l - r;
        if x.abs() <= 1e-9 * (l.abs() + r.abs()) {
            0
        } else if x > 0.0 {
            1
        } else {
            -1
        }
    };
    for i in 0..n {
        for j in i + 1..n {
            let (a, b, c, d) = (p(i), p(i + 1), p(j), p(j + 1));
            if side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0 {
                return Some((i, j));
            }
        }
    }
    None
}

// ---- the constructions by their definitions; the result is the order as built ----

#[derive(Clone, Copy, Debug)]
pub enum Build {
    Nearest(usize),
    Greedy,
    Savings(usize),
    Insertion(usize),
}

pub fn build(c: &Costs, path: Option<PathEnds>, how: Build) -> Vec<usize> {
    let (n, symmetric) = (c.n(), c.is_symmetric());
    with_costs!(c, d => construct(n, d, symmetric, path, how))
}

fn construct<T: Number>(
    n: usize,
    d: &impl Fn(usize, usize) -> T,
    symmetric: bool,
    path: Option<PathEnds>,
    how: Build,
) -> Vec<usize> {
    let ends = path.unwrap_or(PathEnds { start: None, end: None });
    if n <= 1 {
        return (0..n).collect();
    }
    match how {
        Build::Nearest(from) => {
            let mut order = vec![ends.start.unwrap_or(from)];
            loop {
                let cur = order[order.len() - 1];
                let mut next: Option<usize> = None;
                for j in 0..n {
                    if !order.contains(&j) && ends.end != Some(j) && next.map_or(true, |k| d(cur, j) < d(cur, k)) {
                        next = Some(j);
                    }
                }
                match next {
                    Some(j) => order.push(j),
                    None => break,
                }
            }
            order.extend(ends.end);
            order
        }
        Build::Greedy => fragments(n, symmetric, ends, None, |i, j| d(i, j)),
        Build::Savings(h) => {
            // smallest negative saving first
            let mut order = fragments(n, true, ends, Some(h), |i, j| d(i, j) - (d(i, h) + d(h, j)));
            order.insert(0, h);
            order
        }
        Build::Insertion(from) => {
            // here a path is a list, with its two outer gaps; age[g] tells when the edge before order[g] was
            // made, and the last entry belongs to the edge after the end
            let closed = path.is_none();
            let mut order: Vec<usize> = match (ends.start, ends.end) {
                (None, None) => vec![from],
                (s, e) => s.into_iter().chain(e).collect(),
            };
            let mut age: Vec<usize> = (0..=order.len()).collect();
            let mut now = order.len();
            while order.len() < n {
                // smallest cost, then newest edge, then smallest city
                let mut best: Option<(T, usize, usize, usize)> = None;
                for k in (0..n).filter(|k| !order.contains(k)) {
                    for g in 0..=order.len() {
                        if closed && g == 0
                            || !closed && (g == 0 && ends.start.is_some() || g == order.len() && ends.end.is_some())
                        {
                            continue;
                        }
                        let u = if g > 0 { order[g - 1] } else { n };
                        let v = if g < order.len() {
                            order[g]
                        } else if closed {
                            order[0]
                        } else {
                            n
                        };
                        let e = |x: usize, y: usize| if x == n || y == n || x == y { T::default() } else { d(x, y) };
                        let cost = e(u, k) + e(k, v) - e(u, v);
                        let better = best.as_ref().map_or(true, |b| {
                            cost < b.0 || (cost == b.0 && (age[g] > b.1 || (age[g] == b.1 && k < b.2)))
                        });
                        if better {
                            best = Some((cost, age[g], k, g));
                        }
                    }
                }
                let Some((_, _, k, g)) = best else { break };
                order.insert(g, k);
                age[g] = now + 1;
                age.insert(g + 1, now + 2);
                now += 2;
            }
            order
        }
    }
}

/// All pairs in order of (cost, i, j); fragments are kept as lists of cities.
fn fragments<T: Number>(
    n: usize,
    symmetric: bool,
    ends: PathEnds,
    skip: Option<usize>,
    cost: impl Fn(usize, usize) -> T,
) -> Vec<usize> {
    let cities: Vec<usize> = (0..n).filter(|&i| Some(i) != skip).collect();
    let mut pairs = vec![];
    for &i in &cities {
        for &j in &cities {
            if i < j || (i != j && !symmetric) {
                pairs.push((cost(i, j), i, j));
            }
        }
    }
    pairs.sort_by(|x, y| x.partial_cmp(y).unwrap());
    let mut parts: Vec<Vec<usize>> = cities.iter().map(|&i| vec![i]).collect();
    while parts.len() > 1 {
        let before = parts.len();
        for &(_, i, j) in &pairs {
            let x = parts.iter().position(|p| p.contains(&i)).unwrap();
            let y = parts.iter().position(|p| p.contains(&j)).unwrap();
            if x == y {
                continue;
            }
            let (mut p, mut q) = (parts[x].clone(), parts[y].clone());
            if symmetric {
                if p[p.len() - 1] != i {
                    p.reverse();
                }
                if q[0] != j {
                    q.reverse();
                }
            }
            if p[p.len() - 1] != i || q[0] != j {
                continue;
            }
            p.extend(q);
            // a fixed end inside the new fragment, or at its wrong side for arcs
            let last = p.len() - 1;
            let bad = |e: Option<usize>, side: usize| {
                e.is_some_and(|e| {
                    p.iter().position(|&c| c == e).is_some_and(|k| k != side && !(symmetric && (k == 0 || k == last)))
                })
            };
            let both = ends.start.is_some_and(|s| p.contains(&s)) && ends.end.is_some_and(|e| p.contains(&e));
            if bad(ends.start, 0) || bad(ends.end, last) || (both && parts.len() > 2) {
                continue;
            }
            parts[x] = p;
            parts.remove(y);
            if parts.len() == 1 {
                break;
            }
        }
        assert!(parts.len() < before);
    }
    let mut p = parts.pop().unwrap_or_default();
    let turn = ends.start.is_some_and(|s| p[0] != s) || ends.end.is_some_and(|e| p[p.len() - 1] != e);
    if turn {
        p.reverse();
    }
    p
}
