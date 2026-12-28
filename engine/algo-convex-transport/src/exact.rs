//! Exact plans: the primal network simplex on the transportation graph, in integers (SPEC.md, section 2).

use crate::grid::{self, decode, ldexp, log2_floor, Masses, Unit};
use crate::num::{Num, Wide};
use crate::{all_finite, exact_cells, dist_pow, exponent, fin, points, power, root, sum, Cancel, Error, Sum};
use std::borrow::Cow;
use std::cmp::Reverse;
use std::collections::BinaryHeap;
use std::marker::PhantomData;

/// Mass `mass` goes from point `i` to point `j`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Entry {
    pub i: usize,
    pub j: usize,
    pub mass: f64,
}

/// An optimal plan with its certificate.
#[derive(Debug, Clone)]
pub struct Plan {
    /// The positive entries, by (i, j); at most n + m - 1.
    pub entries: Vec<Entry>,
    /// Dual variables: u_i + v_j <= C_ij, with equality on the entries.
    pub u: Vec<f64>,
    pub v: Vec<f64>,
    /// <P, C>
    pub value: f64,
    /// <a, u> + <b, v>
    pub dual_value: f64,
    /// max(0, max(u_i + v_j - C_ij)), recomputed in f64
    pub dual_violation: f64,
    /// max |u_i + v_j - C_ij| over the entries, recomputed in f64
    pub slack_violation: f64,
    /// Total mass.
    pub mass: f64,
    pub pivots: u64,
    /// The weights were neither rounded nor rescaled: the plan is optimal for the f64 input as it stands.
    pub exact_data: bool,
    /// i -> j, when all weights are equal and n = m.
    pub permutation: Option<Vec<usize>>,
}

/// [`transport_points`]: the plan and W_p.
#[derive(Debug, Clone)]
pub struct PointPlan {
    pub plan: Plan,
    /// (value / mass)^(1/p)
    pub distance: f64,
}

/// [`transport_int`]: everything in integers.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IntPlan {
    /// (i, j, mass > 0), by (i, j)
    pub entries: Vec<(usize, usize, u64)>,
    pub u: Vec<i128>,
    pub v: Vec<i128>,
    pub value: i128,
    pub pivots: u64,
}

/// [`assignment`]: the best permutation with its certificate.
#[derive(Debug, Clone)]
pub struct Assignment {
    /// Row i goes to column `perm[i]`.
    pub perm: Vec<usize>,
    /// sum of C[i, perm[i]]
    pub value: f64,
    pub u: Vec<f64>,
    pub v: Vec<f64>,
}

/// [`certify`]: what a plan and duals prove.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Certificate {
    /// sum_i |row sum - a_i|
    pub row_error: f64,
    /// sum_j |column sum - b_j|
    pub col_error: f64,
    /// Smallest entry (0 for no entries).
    pub min_mass: f64,
    /// max(0, max(u_i + v_j - C_ij))
    pub dual_violation: f64,
    /// max |u_i + v_j - C_ij| over the entries with mass > 0
    pub slack_violation: f64,
    pub value: f64,
    pub dual_value: f64,
}

// ---- the simplex

/// Costs: f64 approximations (up to a common factor) for the search, integers for the decisions.
trait Costs {
    type T: Num;
    fn row(&self, i: usize) -> &[f64];
    fn int(&self, i: usize, j: usize) -> Self::T;
    /// The k with approximation = integer 2^k.
    fn unit(&self) -> i32;
}

/// The costs times 2^shift, which are integers.
struct FloatCosts<'a, T> {
    c: &'a [f64],
    /// For the search: `c` itself, or `c` 2^lift.
    near: Cow<'a, [f64]>,
    m: usize,
    shift: i32,
    lift: i32,
    kind: PhantomData<T>,
}

impl<'a, T> FloatCosts<'a, T> {
    fn new(c: &'a [f64], m: usize, shift: i32, lift: i32, cancel: Cancel) -> Result<Self, Error> {
        let near = if lift == 0 {
            Cow::Borrowed(c)
        } else {
            cancel.room()?;
            Cow::Owned(mapped(c, |x| ldexp(x, lift), cancel)?)
        };
        Ok(FloatCosts { c, near, m, shift, lift, kind: PhantomData })
    }
}

impl<T: Num> Costs for FloatCosts<'_, T> {
    type T = T;
    fn row(&self, i: usize) -> &[f64] {
        &self.near[i * self.m..(i + 1) * self.m]
    }
    #[inline]
    fn int(&self, i: usize, j: usize) -> T {
        T::cost(self.c[i * self.m + j], self.shift)
    }
    fn unit(&self) -> i32 {
        self.lift - self.shift
    }
}

/// f of every entry.
fn mapped(c: &[f64], f: impl Fn(f64) -> f64, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let mut out = Vec::with_capacity(c.len());
    for c in c.chunks(PIECE) {
        cancel.check()?;
        out.extend(c.iter().map(|&x| f(x)));
    }
    Ok(out)
}

/// Passes over all cells ask the hook once for this many.
const PIECE: usize = 1 << 14;

struct IntCosts<'a> {
    c: &'a [i64],
    near: Vec<f64>,
    m: usize,
}

impl Costs for IntCosts<'_> {
    type T = i128;
    fn row(&self, i: usize) -> &[f64] {
        &self.near[i * self.m..(i + 1) * self.m]
    }
    fn int(&self, i: usize, j: usize) -> i128 {
        self.c[i * self.m + j] as i128
    }
    fn unit(&self) -> i32 {
        0
    }
}

const NONE: u32 = u32::MAX;

/// A spanning tree of the rows 0..n and the columns n..n+m, rooted at row 0.
struct Tree<T> {
    n: usize,
    parent: Vec<u32>,
    first: Vec<u32>,
    next: Vec<u32>,
    prev: Vec<u32>,
    depth: Vec<u32>,
    /// Flow on the arc to the parent.
    flow: Vec<i128>,
    /// u for rows, v for columns.
    pot: Vec<T>,
    near: Vec<f64>,
    unit: i32,
    /// Largest |near| seen.
    top: f64,
    stack: Vec<u32>,
}

impl<T: Num> Tree<T> {
    fn attach(&mut self, x: usize, p: usize) {
        let f = self.first[p];
        self.parent[x] = p as u32;
        self.prev[x] = NONE;
        self.next[x] = f;
        if f != NONE {
            self.prev[f as usize] = x as u32;
        }
        self.first[p] = x as u32;
    }

    fn detach(&mut self, x: usize) {
        let (p, a, b) = (self.parent[x], self.prev[x], self.next[x]);
        if a == NONE {
            self.first[p as usize] = b;
        } else {
            self.next[a as usize] = b;
        }
        if b != NONE {
            self.prev[b as usize] = a;
        }
    }

    fn set_pot(&mut self, x: usize, q: T) {
        self.pot[x] = q;
        let f = q.float(self.unit);
        self.near[x] = f;
        self.top = self.top.max(f.abs());
    }

    /// The tree of the given cells (they must form one).
    fn new<C: Costs<T = T>>(n: usize, m: usize, start: &[(u32, u32, i128)], cost: &C, cancel: Cancel) -> Result<Tree<T>, Error> {
        let s = n + m;
        let mut deg = vec![0u32; s + 1];
        for &(i, j, _) in start {
            deg[i as usize] += 1;
            deg[n + j as usize] += 1;
        }
        let mut at = vec![0usize; s + 1];
        for k in 0..s {
            at[k + 1] = at[k] + deg[k] as usize;
        }
        let mut fill = at.clone();
        let mut adj = vec![(0u32, 0i128); 2 * start.len()];
        for &(i, j, f) in start {
            let (i, j) = (i as usize, n + j as usize);
            adj[fill[i]] = (j as u32, f);
            fill[i] += 1;
            adj[fill[j]] = (i as u32, f);
            fill[j] += 1;
        }
        let mut t = Tree {
            n,
            parent: vec![NONE; s],
            first: vec![NONE; s],
            next: vec![NONE; s],
            prev: vec![NONE; s],
            depth: vec![0; s],
            flow: vec![0; s],
            pot: vec![T::ZERO; s],
            near: vec![0.0; s],
            unit: cost.unit(),
            top: 0.0,
            stack: vec![0],
        };
        let mut seen = 0;
        while let Some(x) = t.stack.pop() {
            cancel.row(seen, 1)?;
            seen += 1;
            let x = x as usize;
            for &(y, f) in &adj[at[x]..at[x + 1]] {
                if y == t.parent[x] {
                    continue;
                }
                let y = y as usize;
                t.attach(y, x);
                t.depth[y] = t.depth[x] + 1;
                t.flow[y] = f;
                let c = if x < n { cost.int(x, y - n) } else { cost.int(y, x - n) };
                t.set_pot(y, c.sub(t.pot[x]));
                t.stack.push(y as u32);
            }
        }
        Ok(t)
    }

    /// Bring in the arc (i, j) of reduced cost r < 0.
    fn pivot(&mut self, i: usize, j: usize, r: T) {
        let n = self.n;
        // the cycle: i -> j, then up from j to the apex and down to i.  Below i the flow falls on arcs whose lower end
        // is a row, below j on arcs whose lower end is a column.
        let (mut x, mut y) = (i, n + j);
        let mut best: Option<(i128, usize, bool)> = None;
        while x != y {
            let from_i = self.depth[x] >= self.depth[y];
            let z = if from_i { &mut x } else { &mut y };
            if (*z < n) == from_i && best.map_or(true, |b| self.flow[*z] < b.0) {
                best = Some((self.flow[*z], *z, from_i));
            }
            *z = self.parent[*z] as usize;
        }
        // (the cycle has at least one falling arc: the first arc above i, or the first above j)
        let Some((theta, out, from_i)) = best else { return };
        let (mut x, mut y) = (i, n + j);
        while x != y {
            let from_i = self.depth[x] >= self.depth[y];
            let z = if from_i { &mut x } else { &mut y };
            self.flow[*z] += if (*z < n) == from_i { -theta } else { theta };
            *z = self.parent[*z] as usize;
        }
        // turn the path from the entering end up to `out` around, and hang it below the other end
        let (end, other) = if from_i { (i, n + j) } else { (n + j, i) };
        let (mut x, mut up, mut f) = (end, other, theta);
        loop {
            let p = self.parent[x] as usize;
            self.detach(x);
            let old = self.flow[x];
            self.attach(x, up);
            self.flow[x] = f;
            if x == out {
                break;
            }
            (up, x, f) = (x, p, old);
        }
        // potentials and depths below `end`
        let rows_up = from_i;
        self.stack.push(end as u32);
        while let Some(x) = self.stack.pop() {
            let x = x as usize;
            self.depth[x] = self.depth[self.parent[x] as usize] + 1;
            let q = if (x < n) == rows_up { self.pot[x].add(r) } else { self.pot[x].sub(r) };
            self.set_pot(x, q);
            let mut c = self.first[x];
            while c != NONE {
                self.stack.push(c);
                c = self.next[c as usize];
            }
        }
    }
}

/// The smallest c[j] - pu - pv[j] below `best`: updates `best` and returns its place.
fn price(c: &[f64], pv: &[f64], pu: f64, best: &mut f64) -> Option<usize> {
    const W: usize = 32;
    let mut at = None;
    for (k, (c, v)) in c.chunks(W).zip(pv.chunks(W)).enumerate() {
        let low = if let (Ok(c), Ok(v)) = (<&[f64; W]>::try_from(c), <&[f64; W]>::try_from(v)) {
            let mut l = [0.0f64; 8];
            for q in 0..W / 8 {
                for z in 0..8 {
                    let r = c[8 * q + z] - pu - v[8 * q + z];
                    l[z] = if r < l[z] { r } else { l[z] };
                }
            }
            l.iter().fold(0.0, |a: f64, &b| if b < a { b } else { a })
        } else {
            c.iter().zip(v).fold(0.0, |a: f64, (c, v)| a.min(c - pu - v))
        };
        if low < *best {
            for (z, (c, v)) in c.iter().zip(v).enumerate() {
                let r = c - pu - v;
                if r < *best {
                    *best = r;
                    at = Some(k * W + z);
                }
            }
        }
    }
    at
}

struct Basis<T> {
    /// (i, j, mass > 0)
    flows: Vec<(usize, usize, i128)>,
    u: Vec<T>,
    v: Vec<T>,
    pivots: u64,
}

/// A basis to start from: every row in turn to its cheapest open columns, after taking off the column minima.
/// Each step closes one line, so the n + m - 1 cells form a tree.  O(nm + (n + m) log m): a heap for every row.
fn start<C: Costs>(a: &[i128], b: &[i128], cost: &C, cancel: Cancel) -> Result<Vec<(u32, u32, i128)>, Error> {
    let (n, m) = (a.len(), b.len());
    let mut low = vec![f64::INFINITY; m];
    for i in 0..n {
        cancel.row(i, m)?;
        for (l, &c) in low.iter_mut().zip(cost.row(i)) {
            *l = if c < *l { c } else { *l };
        }
    }
    let mut left = b.to_vec();
    let mut open: Vec<u32> = (0..m as u32).collect();
    let mut out = Vec::with_capacity(n + m - 1);
    for (i, &a) in a.iter().enumerate() {
        cancel.row(i, open.len())?;
        let row = cost.row(i);
        // (the bits of numbers >= 0 are in the order of the numbers)
        let key = |j: u32| Reverse(((row[j as usize] - low[j as usize]).to_bits(), j));
        let mut heap: BinaryHeap<_> = open.iter().map(|&j| key(j)).collect();
        let mut a = a;
        while a > 0 {
            if out.len() & 4095 == 0 {
                cancel.check()?;
            }
            let Some(Reverse((_, j))) = heap.pop() else { return Ok(out) };
            let f = a.min(left[j as usize]);
            out.push((i as u32, j, f));
            a -= f;
            left[j as usize] -= f;
        }
        open.retain(|&j| left[j as usize] > 0);
    }
    Ok(out)
}

/// All masses > 0 and of equal sum below 2^102; the integers of `cost` leave 23 bits free for the potentials.
fn simplex<C: Costs>(a: &[i128], b: &[i128], cost: &C, cancel: Cancel) -> Result<Basis<C::T>, Error> {
    let (n, m) = (a.len(), b.len());
    // the perturbation of SPEC.md, claims 1 to 3
    let k = 2 * n as i128 + 1;
    let pa: Vec<i128> = a.iter().map(|&x| k * x + 1).collect();
    let mut pb: Vec<i128> = b.iter().map(|&x| k * x).collect();
    pb[m - 1] += n as i128;
    let cells = start(&pa, &pb, cost, cancel)?;
    let mut t = Tree::new(n, m, &cells, cost, cancel)?;
    drop(cells);
    let mut pivots = 0u64;

    // first in f64: blocks of about sqrt(nm) arcs, the best arc of a block enters
    let block = ((n as f64 * m as f64).sqrt() as usize).max(32);
    let (mut i, mut j, mut clean) = (0, 0, 0usize);
    'search: loop {
        let mut best = -1e-15 * t.top;
        let mut arc = None;
        let mut seen = 0;
        while seen < block && clean < n * m {
            let end = m.min(j + block - seen);
            let row = &cost.row(i)[j..end];
            if let Some(q) = price(row, &t.near[n + j..n + end], t.near[i], &mut best) {
                arc = Some((i, j + q));
            }
            seen += end - j;
            clean += end - j;
            j = end;
            if j == m {
                j = 0;
                i = if i + 1 == n { 0 } else { i + 1 };
            }
        }
        if let Some((p, q)) = arc {
            let r = cost.int(p, q).sub(t.pot[p]).sub(t.pot[n + q]);
            if r.less(C::T::ZERO) {
                t.pivot(p, q, r);
                pivots += 1;
                clean = 0;
            }
        }
        if pivots & 31 == 0 {
            cancel.check()?;
        }
        if clean >= n * m {
            // (huge potentials of the start may be gone by now: then look again, more closely)
            let top = t.near.iter().fold(0.0, |s: f64, x| s.max(x.abs()));
            if top >= 0.5 * t.top {
                break 'search;
            }
            (t.top, clean) = (top, 0);
        }
    }
    // then in integers, until a full pass finds nothing
    let mut clean = 0;
    let mut i = 0;
    let mut looked = 0;
    while clean < n {
        cancel.row(looked, m)?;
        looked += 1;
        let pu = t.pot[i];
        let mut best = C::T::ZERO;
        let mut at = 0;
        // `most` >= best.  Costs and potentials carry one rounding in f64, at most two with the scaling, and the two
        // subtractions one each: 1e-15 (|c| + |u| + |v|) is more than all of it, 1e-300 more than any underflow.
        let mut most = 0.0;
        let fu = t.near[i];
        for (j, (&c, &fv)) in cost.row(i).iter().zip(&t.near[n..]).enumerate() {
            let (f, off) = (c - fu - fv, 1e-15 * (c.abs() + fu.abs() + fv.abs()) + 1e-300);
            if f - off > most {
                continue;
            }
            let r = cost.int(i, j).sub(pu).sub(t.pot[n + j]);
            if r.less(best) {
                (best, at, most) = (r, j, (f + off).min(0.0));
            }
        }
        if best.less(C::T::ZERO) {
            t.pivot(i, at, best);
            pivots += 1;
            clean = 0;
        } else {
            clean += 1;
            i = if i + 1 == n { 0 } else { i + 1 };
        }
    }

    let mut flows = Vec::with_capacity(n + m - 1);
    for x in 1..n + m {
        let f = (t.flow[x] + n as i128).div_euclid(k);
        if f > 0 {
            let p = t.parent[x] as usize;
            flows.push(if x < n { (x, p - n, f) } else { (p, x - n, f) });
        }
    }
    let v = t.pot.split_off(n);
    Ok(Basis { flows, u: t.pot, v, pivots })
}

/// min of the integers, 0 for none
fn least<T: Num>(it: impl Iterator<Item = T>) -> T {
    it.reduce(|x, y| if y.less(x) { y } else { x }).unwrap_or(T::ZERO)
}

/// The simplex with lines of mass 0 taken out; their duals are added at the end.
/// `full` holds all costs, `part(rows, cols)` those of the lines that are left.
fn solve<C: Costs, D: Costs<T = C::T>>(
    a: &[i128],
    b: &[i128],
    full: &C,
    part: impl FnOnce(&[usize], &[usize]) -> Result<D, Error>,
    cancel: Cancel,
) -> Result<Basis<C::T>, Error> {
    let rows: Vec<usize> = (0..a.len()).filter(|&i| a[i] > 0).collect();
    let cols: Vec<usize> = (0..b.len()).filter(|&j| b[j] > 0).collect();
    if rows.is_empty() || cols.is_empty() {
        return Err(Error::ZeroMass);
    }
    let mut s = if rows.len() == a.len() && cols.len() == b.len() {
        simplex(a, b, full, cancel)?
    } else {
        let pa: Vec<i128> = rows.iter().map(|&i| a[i]).collect();
        let pb: Vec<i128> = cols.iter().map(|&j| b[j]).collect();
        let s = simplex(&pa, &pb, &part(&rows, &cols)?, cancel)?;
        let mut u = vec![C::T::ZERO; a.len()];
        let mut v = vec![C::T::ZERO; b.len()];
        for (&i, &x) in rows.iter().zip(&s.u) {
            u[i] = x;
        }
        for (&j, &x) in cols.iter().zip(&s.v) {
            v[j] = x;
        }
        for j in (0..b.len()).filter(|&j| b[j] == 0) {
            cancel.row(j, rows.len())?;
            v[j] = least(rows.iter().map(|&i| full.int(i, j).sub(u[i])));
        }
        for i in (0..a.len()).filter(|&i| a[i] == 0) {
            cancel.row(i, b.len())?;
            u[i] = least((0..b.len()).map(|j| full.int(i, j).sub(v[j])));
        }
        let flows = s.flows.iter().map(|&(i, j, f)| (rows[i], cols[j], f)).collect();
        Basis { flows, u, v, pivots: s.pivots }
    };
    s.flows.sort_unstable();
    Ok(s)
}

/// An optimal plan in units of mass, and duals rounded once (perhaps to infinity).
struct Solution {
    flows: Vec<(usize, usize, i128)>,
    u: Vec<f64>,
    v: Vec<f64>,
    pivots: u64,
}

/// The simplex for the costs c 2^shift, integers that fit T with 23 bits to spare.
fn solve_as<T: Num>(a: &[i128], b: &[i128], c: &[f64], shift: i32, cancel: Cancel) -> Result<Solution, Error> {
    let m = b.len();
    let mut top = 0.0;
    for c in c.chunks(PIECE) {
        cancel.check()?;
        top = c.iter().fold(top, |t: f64, &x| t.max(x.abs()));
    }
    let far = if top == 0.0 { 0 } else { log2_floor(top) };
    let full = FloatCosts::<T>::new(c, m, shift, if far.abs() < 900 { 0 } else { -far }, cancel)?;
    let mut small = Vec::new();
    let s = solve(
        a,
        b,
        &full,
        |rows, cols| {
            cancel.room()?;
            small.reserve_exact(rows.len() * cols.len());
            for (k, &i) in rows.iter().enumerate() {
                cancel.row(k, cols.len())?;
                small.extend(cols.iter().map(|&j| c[i * m + j]));
            }
            FloatCosts::<T>::new(&small, cols.len(), full.shift, full.lift, cancel)
        },
        cancel,
    )?;
    let float = |q: &[T]| q.iter().map(|q| q.float(-shift)).collect();
    Ok(Solution { flows: s.flows, u: float(&s.u), v: float(&s.v), pivots: s.pivots })
}

/// Lower all costs to at most `cap`.
fn capped(c: &[f64], cap: f64, cancel: Cancel) -> Result<Vec<f64>, Error> {
    mapped(c, |x| x.min(cap), cancel)
}

/// An optimal plan for the costs as they are, in integers that hold them all (SPEC.md, "Weights and costs as integers").
fn solve_exact(a: &[i128], b: &[i128], c: &[f64], cancel: Cancel) -> Result<Solution, Error> {
    // all costs are multiples of 2^low and below 2^high in size
    let (mut low, mut high, mut floor) = (i32::MAX, i32::MIN, 0.0f64);
    for c in c.chunks(PIECE) {
        cancel.check()?;
        for &x in c.iter().filter(|x| **x != 0.0) {
            let (m, e) = decode(x);
            low = low.min(e + m.trailing_zeros() as i32);
            high = high.max(log2_floor(x) + 1);
            floor = floor.min(x);
        }
    }
    if low == i32::MAX {
        (low, high) = (0, 0);
    }
    if high - low <= 100 {
        return solve_as::<i128>(a, b, c, -low, cancel);
    }
    cancel.room()?;
    // the largest cap that 128 bits hold beside the small costs: enough if the plan needs no entry above it (claim 4)
    let mut pivots = 0;
    let cap = ldexp(1.0, low + 99);
    if floor > -cap {
        let s = solve_as::<i128>(a, b, &capped(c, cap, cancel)?, -low, cancel)?;
        if s.flows.iter().all(|&(i, j, _)| c[i * b.len() + j] <= cap) {
            return Ok(s);
        }
        pivots = s.pivots;
    }
    let mut s = if high - low <= 256 - 24 {
        solve_as::<Wide<4>>(a, b, c, -low, cancel)?
    } else {
        // (all of f64: 1024 + 1074 bits, and 24 to spare)
        solve_as::<Wide<34>>(a, b, c, -low, cancel)?
    };
    s.pivots += pivots;
    Ok(s)
}

/// [`solve_exact`] with duals of the size of the costs that the plan uses (claim 5).
fn solve_small(a: &[i128], b: &[i128], c: &[f64], cancel: Cancel) -> Result<Solution, Error> {
    let m = b.len();
    let s = solve_exact(a, b, c, cancel)?;
    let used = s.flows.iter().fold(0.0, |t: f64, &(i, j, _)| t.max(c[i * m + j].abs()));
    let (mut top, mut floor, mut least) = (0.0f64, 0.0f64, f64::INFINITY);
    // (only of the lines of positive weight: what others cost must not make the duals of these larger)
    for (i, row) in c.chunks_exact(m).enumerate() {
        cancel.row(i, m)?;
        for (&x, _) in row.iter().zip(b).filter(|q| a[i] > 0 && *q.1 > 0) {
            (top, floor) = (top.max(x), floor.min(x));
            if x != 0.0 {
                least = least.min(x.abs());
            }
        }
    }
    let cap = (2.0 * a.len().min(m) as f64 * (used - floor)).max(least);
    if !(cap < top) {
        return Ok(s);
    }
    let cap = ldexp(1.0, log2_floor(cap) + 1);
    let size = s.u.iter().chain(&s.v).fold(0.0, |t: f64, x| t.max(x.abs()));
    if cap >= top || size <= 4.0 * cap {
        return Ok(s);
    }
    cancel.room()?;
    let mut t = solve_exact(a, b, &capped(c, cap, cancel)?, cancel)?;
    t.pivots += s.pivots;
    Ok(t)
}

/// The entries whose mass is not 0 in f64 (a total mass near the smallest numbers can leave some that are).
fn entries_of(flows: &[(usize, usize, i128)], unit: Unit) -> Vec<Entry> {
    flows.iter().map(|&(i, j, f)| Entry { i, j, mass: unit.mass(f) }).filter(|e| e.mass > 0.0).collect()
}

/// The plan of a solution, with what f64 makes of its certificate.
fn report(a: &[i128], b: &[i128], unit: Unit, exact: bool, c: &[f64], s: Solution, cancel: Cancel) -> Result<Plan, Error> {
    let (n, m) = (a.len(), b.len());
    let total: i128 = a.iter().sum();
    let (u, v) = (s.u, s.v);
    if u.iter().chain(&v).any(|x| !x.is_finite()) {
        return Err(Error::Overflow);
    }
    let entries = entries_of(&s.flows, unit);
    let value = fin(sum(entries.iter().map(|e| e.mass * c[e.i * m + e.j])))?;
    let dual_value = fin(sum(
        a.iter().zip(&u).chain(b.iter().zip(&v)).filter(|w| *w.0 > 0).map(|(&w, &x)| unit.mass(w) * x),
    ))?;
    let slack = |i: usize, j: usize| u[i] + v[j] - c[i * m + j];
    let mut dual_violation = 0.0f64;
    for i in 0..n {
        cancel.row(i, m)?;
        for j in 0..m {
            dual_violation = dual_violation.max(slack(i, j));
        }
    }
    let slack_violation = entries.iter().fold(0.0, |t: f64, e| t.max(slack(e.i, e.j).abs()));
    let equal = n == m && a.iter().chain(b).all(|&w| w == a[0]);
    Ok(Plan {
        permutation: equal.then(|| s.flows.iter().map(|e| e.1).collect()),
        entries,
        u,
        v,
        value,
        dual_value,
        dual_violation: fin(dual_violation)?,
        slack_violation: fin(slack_violation)?,
        mass: unit.mass(total),
        pivots: s.pivots,
        exact_data: exact,
    })
}

/// Weights already on a grid, costs in f64 (finite, n*m of them).
pub(crate) fn solve_float(
    a: &[i128],
    b: &[i128],
    unit: Unit,
    exact: bool,
    c: &[f64],
    cancel: Cancel,
) -> Result<Plan, Error> {
    let s = solve_small(a, b, c, cancel)?;
    report(a, b, unit, exact, c, s, cancel)
}

// ---- the public functions

/// min <P, C> over the plans from a to b; `c` is n x m, row by row.
pub fn transport(a: &[f64], b: &[f64], c: &[f64], cancel: Cancel) -> Result<Plan, Error> {
    if exact_cells(a.len(), b.len())? != c.len() {
        return Err(Error::Shape);
    }
    let w = grid::masses(&[(a.len(), Some(a)), (b.len(), Some(b))])?;
    all_finite(c)?;
    on_masses(&w, c, cancel)
}

pub(crate) fn on_masses(w: &Masses, c: &[f64], cancel: Cancel) -> Result<Plan, Error> {
    solve_float(&w.q[0], &w.q[1], w.unit, w.exact, c, cancel)
}

/// The matrix |x_i - y_j|^p of two point sets in dimension d.
pub fn cost_matrix(x: &[f64], y: &[f64], d: usize, p: f64, cancel: Cancel) -> Result<Vec<f64>, Error> {
    costs(x, y, d, p, cancel)
}

pub(crate) fn costs(x: &[f64], y: &[f64], d: usize, p: f64, cancel: Cancel) -> Result<Vec<f64>, Error> {
    exponent(p)?;
    let (n, m) = (points(x, d)?, points(y, d)?);
    let mut c = Vec::with_capacity(exact_cells(n, m)?);
    for (i, x) in x.chunks_exact(d).enumerate() {
        cancel.row(i, m)?;
        for y in y.chunks_exact(d) {
            c.push(fin(dist_pow(x, y, p))?);
        }
    }
    Ok(c)
}

/// The mean cost of a plan.  (An average: rounding must not lift it above the largest term, perhaps out of the range.)
fn mean(s: &Solution, c: &[f64], m: usize, total: i128) -> f64 {
    let top = s.flows.iter().fold(0.0, |t: f64, &(i, j, _)| t.max(c[i * m + j]));
    sum(s.flows.iter().map(|&(i, j, f)| f as f64 / total as f64 * c[i * m + j])).min(top)
}

/// The best plan for the costs |x_i - y_j|^p when those that count are too small for f64, from any plan `s`: the plan,
/// a length r and the mean cost in units of r^p (r = 0: all distances in use are 0).
#[allow(clippy::too_many_arguments)]
fn refine(x: &[f64], y: &[f64], d: usize, p: f64, w: &Masses, mut s: Solution, cancel: Cancel) -> Result<(Solution, f64, f64), Error> {
    cancel.room()?;
    // Take the largest distance r in use out of the costs: the best plan costs at most r^p, so a cost of 1e300 r^p stands
    // for all above it.
    let mut unit = 1.0;
    let scaled = |mut s: Solution, unit: f64| {
        s.u.iter_mut().chain(s.v.iter_mut()).for_each(|t| *t *= unit);
        s
    };
    for _ in 0..64 {
        let far = |i: usize, j: usize| dist_pow(&x[i * d..(i + 1) * d], &y[j * d..(j + 1) * d], 1.0);
        let r = s.flows.iter().fold(0.0, |t: f64, &(i, j, _)| t.max(far(i, j)));
        if r == 0.0 {
            return Ok((scaled(s, unit), 0.0, 0.0));
        }
        let near = mapped(&costs(x, y, d, 1.0, cancel)?, |t| power(t / r, p).min(1e300), cancel)?;
        let pivots = s.pivots;
        s = solve_small(&w.q[0], &w.q[1], &near, cancel)?;
        s.pivots += pivots;
        unit = power(r, p);
        let z = mean(&s, &near, y.len() / d, w.total);
        if z >= 1e-280 {
            return Ok((scaled(s, unit), r, z));
        }
    }
    Err(Error::Overflow)
}

/// The best plan for the costs |x_i - y_j|^2 and W_2 (for mass 1), whatever the size of the points is.  All masses > 0.
pub(crate) fn plan_squares(x: &[f64], y: &[f64], d: usize, w: &Masses, cancel: Cancel) -> Result<(Vec<Entry>, f64), Error> {
    // the largest side of the box around all points
    let side = (0..d).fold(0.0, |s: f64, z| {
        let at = || x.iter().chain(y).skip(z).step_by(d);
        s.max(at().fold(f64::NEG_INFINITY, |t: f64, &x| t.max(x)) - at().fold(f64::INFINITY, |t: f64, &x| t.min(x)))
    });
    fin(side)?;
    let (c, unit) = if side == 0.0 || (1e-130..1e140).contains(&side) {
        (costs(x, y, d, 2.0, cancel)?, 1.0)
    } else {
        cancel.room()?;
        let e = log2_floor(side);
        (mapped(&costs(x, y, d, 1.0, cancel)?, |t| power(ldexp(t, -e), 2.0), cancel)?, ldexp(1.0, e))
    };
    let s = solve_small(&w.q[0], &w.q[1], &c, cancel)?;
    let z = mean(&s, &c, y.len() / d, w.total);
    if z >= 1e-280 {
        return Ok((entries_of(&s.flows, w.unit), fin(unit * z.sqrt())?));
    }
    let (s, r, z) = refine(x, y, d, 2.0, w, s, cancel)?;
    Ok((entries_of(&s.flows, w.unit), fin(r * z.sqrt())?))
}

/// [`transport`] with the costs |x_i - y_j|^p, and the distance W_p.
pub fn transport_points(
    x: &[f64],
    y: &[f64],
    d: usize,
    p: f64,
    a: &[f64],
    b: &[f64],
    cancel: Cancel,
) -> Result<PointPlan, Error> {
    let c = costs(x, y, d, p, cancel)?;
    let (n, m) = (c.len() / (y.len() / d), y.len() / d);
    if a.len() != n || b.len() != m {
        return Err(Error::Shape);
    }
    let w = grid::masses(&[(n, Some(a)), (m, Some(b))])?;
    let (qa, qb) = (&w.q[0], &w.q[1]);
    let mut s = solve_small(qa, qb, &c, cancel)?;
    let z = mean(&s, &c, m, w.total);
    let distance = if z >= 1e-280 {
        root(z, p)
    } else {
        let r;
        let z;
        (s, r, z) = refine(x, y, d, p, &w, s, cancel)?;
        r * root(z, p)
    };
    let plan = report(qa, qb, w.unit, w.exact, &c, s, cancel)?;
    Ok(PointPlan { plan, distance })
}

/// [`transport`] for integer weights (equal sums, at most 2^63 - 1) and costs (at most 2^62 in size): no rounding.
pub fn transport_int(a: &[u64], b: &[u64], c: &[i64], cancel: Cancel) -> Result<IntPlan, Error> {
    let m = b.len();
    if exact_cells(a.len(), m)? != c.len() {
        return Err(Error::Shape);
    }
    let qa: Vec<i128> = a.iter().map(|&w| w as i128).collect();
    let qb: Vec<i128> = b.iter().map(|&w| w as i128).collect();
    let (sa, sb): (i128, i128) = (qa.iter().sum(), qb.iter().sum());
    if sa != sb {
        return Err(Error::Unbalanced);
    }
    if sa > i64::MAX as i128 || c.iter().any(|x| x.unsigned_abs() > 1 << 62) {
        return Err(Error::TooLarge);
    }
    let near = |c: &[i64]| c.iter().map(|&x| x as f64).collect::<Vec<f64>>();
    let full = IntCosts { c, near: near(c), m };
    let mut small = Vec::new();
    let s = solve(
        &qa,
        &qb,
        &full,
        |rows, cols| {
            for (k, &i) in rows.iter().enumerate() {
                cancel.row(k, cols.len())?;
                small.extend(cols.iter().map(|&j| c[i * m + j]));
            }
            Ok(IntCosts { near: near(&small), c: &small, m: cols.len() })
        },
        cancel,
    )?;
    Ok(IntPlan {
        value: s.flows.iter().map(|&(i, j, f)| f * full.int(i, j)).sum(),
        entries: s.flows.iter().map(|&(i, j, f)| (i, j, f as u64)).collect(),
        u: s.u,
        v: s.v,
        pivots: s.pivots,
    })
}

/// The permutation with the smallest sum of C[i, perm(i)]; `c` is n x n.
pub fn assignment(n: usize, c: &[f64], cancel: Cancel) -> Result<Assignment, Error> {
    if exact_cells(n, n)? != c.len() {
        return Err(Error::Shape);
    }
    all_finite(c)?;
    let one = vec![1i128; n];
    let p = solve_float(&one, &one, Unit::Pow(0), true, c, cancel)?;
    Ok(Assignment { perm: p.entries.iter().map(|e| e.j).collect(), value: p.value, u: p.u, v: p.v })
}

/// Recompute, from the data alone, what a plan and duals prove: P is feasible up to the two errors and `min_mass`,
/// and then `value` - `dual_value` bounds its distance from the optimum (up to `dual_violation` times the mass).
pub fn certify(a: &[f64], b: &[f64], c: &[f64], plan: &[Entry], u: &[f64], v: &[f64]) -> Result<Certificate, Error> {
    let (n, m) = (a.len(), b.len());
    if exact_cells(n, m)? != c.len() || u.len() != n || v.len() != m || plan.iter().any(|e| e.i >= n || e.j >= m) {
        return Err(Error::Shape);
    }
    for x in [a, b, c, u, v] {
        all_finite(x)?;
    }
    if plan.iter().any(|e| !e.mass.is_finite()) {
        return Err(Error::NotFinite);
    }
    let mut row = vec![Sum::default(); n];
    let mut col = vec![Sum::default(); m];
    for e in plan {
        row[e.i].add(e.mass);
        col[e.j].add(e.mass);
    }
    let off = |s: &[Sum], w: &[f64]| fin(s.iter().zip(w).map(|(s, w)| (s.get() - w).abs()).sum());
    let slack = |i: usize, j: usize| u[i] + v[j] - c[i * m + j];
    let mut dual_violation = 0.0f64;
    for i in 0..n {
        for j in 0..m {
            dual_violation = dual_violation.max(slack(i, j));
        }
    }
    Ok(Certificate {
        row_error: off(&row, a)?,
        col_error: off(&col, b)?,
        min_mass: if plan.is_empty() { 0.0 } else { plan.iter().fold(f64::INFINITY, |t, e| t.min(e.mass)) },
        dual_violation: fin(dual_violation)?,
        slack_violation: fin(
            plan.iter().filter(|e| e.mass > 0.0).fold(0.0, |t: f64, e| t.max(slack(e.i, e.j).abs())),
        )?,
        value: fin(sum(plan.iter().map(|e| e.mass * c[e.i * m + e.j])))?,
        dual_value: fin(sum(a.iter().zip(u).chain(b.iter().zip(v)).map(|(w, x)| w * x)))?,
    })
}
