//! Independent check of the answers to
//!
//!   minimise (1/2) x'Px + q'x   subject to   rl <= Ax <= ru,  l <= x <= u.
//!
//! Shares no code with the solver and no arithmetic either: every sum of products that decides something is formed exactly in
//! integers (`fixed::Fixed`) and rounded once, triple products x_i P_ij x_j included. The duality gap is evaluated from its
//! definition, not from the products that the solver adds. The allowances are plain sums of positive terms. The only inexact step
//! left is the test of convexity (`convex`). What is accepted, and why it proves something: SPEC.md.

pub mod convex;
pub mod fixed;
use fixed::Fixed;

/// Compressed columns: (colptr, rowind, values).
#[derive(Clone, Copy)]
pub struct Cols<'a> {
    pub ptr: &'a [usize],
    pub ind: &'a [usize],
    pub val: &'a [f64],
}

/// P by its upper triangle, or in full.
#[derive(Clone, Copy)]
pub struct Data<'a> {
    pub p: Cols<'a>,
    pub q: &'a [f64],
    pub a: Cols<'a>,
    pub rl: &'a [f64],
    pub ru: &'a [f64],
    pub l: &'a [f64],
    pub u: &'a [f64],
}

#[derive(Clone, Debug, PartialEq)]
pub enum Refused {
    /// Data or vectors of the wrong shape, crossed sides, or a number that is not finite.
    Malformed(&'static str),
    /// x_j outside its bounds.
    Bound(usize),
    /// Violation of a row, and what is allowed.
    Row(usize, f64, f64),
    /// Entry of Px + q - A'y - z, and what is allowed.
    Stationarity(usize, f64, f64),
    /// A multiplier for a side that is infinite.
    SignY(usize),
    SignZ(usize),
    /// Multiplier times distance from its side, for a row or a column, and what is allowed.
    PairRow(usize, f64, f64),
    PairColumn(usize, f64, f64),
    /// Gap, and what is allowed.
    Gap(f64, f64),
    /// The largest entry of a proof is not in (1/2, 1].
    Size(f64),
    /// The vector proves nothing: the number that should have been positive (or negative).
    NoProof(f64),
    /// The direction leaves the recession cone at this column.
    Cone(usize, f64),
    /// P has a negative eigenvalue.
    NotConvex(f64),
    /// A number that the answer states, and what it is.
    Stated(&'static str, f64, f64),
}

/// The numbers that belong to (x, y, z), and by how much each may be wrong when it is formed in twice the working precision.
#[derive(Clone, Debug)]
pub struct Numbers {
    pub objective: f64,
    pub gap: f64,
    pub primal: f64,
    pub dual: f64,
    /// Did the test of convexity run? If not, an optimum is one only if P is positive semidefinite.
    pub convex: bool,
    slack: [f64; 4],
}

/// Four units in the last place: what the rounding of the numbers in an answer may cost, relative to the terms of a sum.
const ROUND: f64 = 1.0 / (1u64 << 50) as f64;
/// It is excused up to this part of the unit.
const EXCUSED: f64 = 1e-3;
/// The slope along a direction must be at least this, relative to its terms.
const SMALL: f64 = 1e-8;

fn sum(f: impl FnOnce(&mut Fixed)) -> f64 {
    let mut s = Fixed::default();
    f(&mut s);
    s.value()
}

fn largest(v: impl Iterator<Item = f64>) -> f64 {
    v.fold(0.0, |a, b| if b.abs() > a || b.is_nan() { b.abs() } else { a })
}

fn near_zero(l: f64, u: f64) -> f64 {
    if l > 0.0 {
        l
    } else if u < 0.0 {
        u
    } else {
        0.0
    }
}

type Rows = Vec<Vec<(usize, f64)>>;

/// The sizes of SPEC.md, "Units".
struct Units {
    c: Vec<f64>,
    row: Vec<[f64; 2]>,
    bound: Vec<[f64; 2]>,
    col: Vec<f64>,
    mult: Vec<f64>,
    cost: Vec<f64>,
}

impl<'a> Data<'a> {
    fn n(&self) -> usize {
        self.q.len()
    }
    fn m(&self) -> usize {
        self.rl.len()
    }

    fn well_formed(&self) -> Result<(), Refused> {
        let (n, m) = (self.n(), self.m());
        for (c, rows, name) in [(self.p, n, "P"), (self.a, m, "A")] {
            let nnz = c.ind.len();
            let ok = c.ptr.len() == n + 1
                && c.ptr[0] == 0
                && c.ptr[n] == nnz
                && c.ptr.windows(2).all(|w| w[0] <= w[1])
                && c.val.len() == nnz
                && c.ind.iter().all(|&i| i < rows)
                && c.val.iter().all(|v| v.is_finite());
            if !ok {
                return Err(Refused::Malformed(name));
            }
            let mut last = vec![usize::MAX; rows];
            for j in 0..n {
                for k in c.ptr[j]..c.ptr[j + 1] {
                    if last[c.ind[k]] == j {
                        return Err(Refused::Malformed("an entry twice"));
                    }
                    last[c.ind[k]] = j;
                }
            }
        }
        // all of P or its upper triangle
        let mut full: Vec<(usize, usize, u64)> = Vec::new();
        let mut below = false;
        for j in 0..n {
            for k in self.p.ptr[j]..self.p.ptr[j + 1] {
                let (i, v) = (self.p.ind[k], self.p.val[k]);
                if v != 0.0 && i != j {
                    below |= i > j;
                    full.push((i, j, v.to_bits()));
                }
            }
        }
        if below {
            let mut turned: Vec<_> = full.iter().map(|t| (t.1, t.0, t.2)).collect();
            full.sort_unstable();
            turned.sort_unstable();
            if full != turned {
                return Err(Refused::Malformed("P is not symmetric"));
            }
        }
        if self.ru.len() != m || self.l.len() != n || self.u.len() != n || self.q.iter().any(|v| !v.is_finite()) {
            return Err(Refused::Malformed("vectors"));
        }
        let ok = |a: f64, b: f64| a <= b && a < f64::INFINITY && b > f64::NEG_INFINITY;
        if !(self.rl.iter().zip(self.ru).all(|(&a, &b)| ok(a, b)) && self.l.iter().zip(self.u).all(|(&a, &b)| ok(a, b))) {
            return Err(Refused::Malformed("sides"));
        }
        Ok(())
    }

    fn vector(&self, v: &[f64], len: usize, name: &'static str) -> Result<(), Refused> {
        if v.len() == len && v.iter().all(|t| t.is_finite()) {
            Ok(())
        } else {
            Err(Refused::Malformed(name))
        }
    }

    /// The entries (i, j, v) of P with i <= j; a full matrix has each other one twice.
    fn upper(&self) -> impl Iterator<Item = (usize, usize, f64)> + 'a {
        let p = self.p;
        (0..self.n()).flat_map(move |j| (p.ptr[j]..p.ptr[j + 1]).map(move |k| (p.ind[k], j, p.val[k]))).filter(|t| t.0 <= t.1)
    }

    /// The rows of P, both triangles.
    fn p_rows(&self) -> Rows {
        let mut r = vec![Vec::new(); self.n()];
        for (i, j, v) in self.upper().filter(|t| t.2 != 0.0) {
            r[i].push((j, v));
            if i != j {
                r[j].push((i, v));
            }
        }
        r
    }

    fn a_rows(&self) -> Rows {
        let mut r = vec![Vec::new(); self.m()];
        for j in 0..self.n() {
            for k in self.a.ptr[j]..self.a.ptr[j + 1] {
                r[self.a.ind[k]].push((j, self.a.val[k]));
            }
        }
        r
    }

    /// Column j of A.
    fn a_col(&self, j: usize) -> impl Iterator<Item = (usize, f64)> + 'a {
        let a = self.a;
        (a.ptr[j]..a.ptr[j + 1]).map(move |k| (a.ind[k], a.val[k]))
    }

    /// c x'Px for c = 1/2, 1 or -1/2
    fn xpx(&self, c: f64, x: &[f64], s: &mut Fixed) {
        for (i, j, v) in self.upper() {
            // terms (1/2) x_i P_ij x_j; half of an entry of P is exact unless it is subnormal
            let times = if i == j { (c.abs() * 2.0) as usize } else { (c.abs() * 4.0) as usize };
            for _ in 0..times {
                s.product(&[x[i] * c.signum(), v * 0.5, x[j]]);
            }
        }
    }

    fn units(&self, pr: &Rows, ar: &Rows) -> Units {
        let c: Vec<f64> = self.l.iter().zip(self.u).map(|(&l, &u)| near_zero(l, u)).collect();
        let dot = |r: &[(usize, f64)], less: f64| {
            sum(|s| {
                r.iter().for_each(|&(j, v)| s.product(&[v, c[j]]));
                s.add(-less);
            })
        };
        let pair = |lo: f64, hi: f64, f: &dyn Fn(f64) -> f64| [lo, hi].map(|s| if s.is_finite() { f(s) } else { 0.0 });
        let row = ar.iter().enumerate().map(|(i, r)| pair(self.rl[i], self.ru[i], &|s| dot(r, s).abs()));
        let row = row.collect();
        let bound = (0..self.n()).map(|j| pair(self.l[j], self.u[j], &|s| 1.0 + (s - c[j]).abs())).collect();
        let cost: Vec<f64> = pr.iter().zip(self.q).map(|(r, &q)| dot(r, -q)).collect();
        let mut col: Vec<f64> = Vec::new();
        for (j, r) in pr.iter().enumerate() {
            let terms = self.q[j].abs() + r.iter().map(|&(i, v)| (v * c[i]).abs()).sum::<f64>();
            // the cost where the variable starts, but no more than the one that is given: an offset must not make it large
            col.push(largest(r.iter().map(|t| t.1)) + if cost[j].abs() > ROUND * terms { cost[j].abs().min(self.q[j].abs()) } else { 0.0 });
        }
        // costs spread through the rows, each round from the columns and rows that the round before has reached
        let held = |t: f64| t.clamp(f64::MIN_POSITIVE, f64::MAX);
        let mut mult = vec![0.0; self.m()];
        loop {
            let old = mult.clone();
            let mut more = false;
            for (i, r) in ar.iter().enumerate() {
                if old[i] == 0.0 {
                    let t = r.iter().filter(|t| t.1 != 0.0 && col[t.0] > 0.0).map(|&(j, v)| held(col[j] / v.abs())).fold(f64::INFINITY, f64::min);
                    if t < f64::INFINITY {
                        mult[i] = t;
                        more = true;
                    }
                }
            }
            if !more {
                return Units { c, row, bound, col, mult, cost };
            }
            for (j, t) in col.iter_mut().enumerate().filter(|t| *t.1 == 0.0) {
                let s = self.a_col(j).filter(|e| e.1 != 0.0 && mult[e.0] > 0.0).map(|(i, v)| held(mult[i] * v.abs())).fold(f64::INFINITY, f64::min);
                if s < f64::INFINITY {
                    *t = s;
                }
            }
        }
    }

    /// Measures (x, y, z); with a tolerance, refuses what is not an optimum to it.
    fn look(&self, x: &[f64], y: &[f64], z: &[f64], tol: Option<f64>, only_x: bool) -> Result<Numbers, Refused> {
        self.well_formed()?;
        self.vector(x, self.n(), "x")?;
        self.vector(y, self.m(), "y")?;
        self.vector(z, self.n(), "z")?;
        if let Some(j) = (0..self.n()).find(|&j| !(self.l[j] <= x[j] && x[j] <= self.u[j])) {
            return Err(Refused::Bound(j));
        }
        let (pr, ar) = (self.p_rows(), self.a_rows());
        let un = self.units(&pr, &ar);
        let objective = sum(|s| {
            self.xpx(0.5, x, s);
            self.q.iter().zip(x).for_each(|(&a, &b)| s.product(&[a, b]));
        });
        // what the entry allows for the gap and for the stationarity: nothing is excused as rounding beyond these
        let (entry, still) = match tol {
            Some(t) if !only_x => (t * (1.0 + objective.abs()), t * (1.0 + largest(self.q.iter().copied()))),
            _ => (f64::INFINITY, f64::INFINITY),
        };
        // refuses v > tol * unit + what rounding may cost
        let judge = |v: f64, unit: f64, free: f64, e: &dyn Fn(f64, f64) -> Refused| {
            // a unit beyond the range of f64 is its end, and an amount that isn't known excuses nothing
            let unit = if unit > f64::MAX { f64::MAX } else { unit };
            let free = if free < f64::INFINITY { free.min(EXCUSED * unit) } else { 0.0 };
            match tol {
                Some(t) if !(v <= t * unit + free) => Err(e(v, t * unit + free)),
                _ => Ok(()),
            }
        };
        // how far the entries of a row reach: the largest entry, or the largest term in x - c and the smallest entry
        let near: Vec<f64> = x.iter().zip(&un.c).map(|(a, b)| a - b).collect();
        let reach = |r: &[(usize, f64)]| {
            let least = r.iter().filter(|t| t.1 != 0.0).fold(f64::INFINITY, |a, t| a.min(t.1.abs()));
            let far = largest(r.iter().map(|&(j, v)| v * near[j])) + least;
            largest(r.iter().map(|t| t.1)).min(far)
        };
        let mut primal = 0f64;
        let mut free_gap = 0.0;
        let mut size_row = 0f64;
        for (i, r) in ar.iter().enumerate() {
            let terms: f64 = r.iter().map(|&(j, v)| (v * x[j]).abs()).sum();
            let unit = un.row[i].map(|t| t + reach(r));
            for (k, side) in [self.rl[i], self.ru[i]].into_iter().enumerate() {
                let sign = [-1.0, 1.0][k];
                if side.is_infinite() {
                    if y[i] * sign < 0.0 {
                        return Err(Refused::SignY(i));
                    }
                    continue;
                }
                let v = sum(|s| {
                    r.iter().for_each(|&(j, v)| s.product(&[v, x[j]]));
                    s.add(-side);
                });
                let free = ROUND * (terms + side.abs());
                size_row = size_row.max(terms + side.abs());
                judge(sign * v, unit[k], free, &|a, b| Refused::Row(i, a, b))?;
                primal = largest([primal, (sign * v).max(0.0)].into_iter());
                if y[i] * sign < 0.0 && !only_x {
                    let t = y[i].abs();
                    judge(t * v.abs(), (un.mult[i] + t) * unit[k], (t * free).min(entry), &|a, b| Refused::PairRow(i, a, b))?;
                    free_gap += t * (terms + side.abs());
                }
            }
        }
        for j in 0..self.n() {
            for (k, side) in [self.l[j], self.u[j]].into_iter().enumerate() {
                if z[j] * [-1.0, 1.0][k] < 0.0 {
                    if side.is_infinite() {
                        return Err(Refused::SignZ(j));
                    }
                    let (t, terms) = (z[j].abs(), x[j].abs() + side.abs());
                    judge(t * (x[j] - side).abs(), (un.col[j] + t) * un.bound[j][k], (ROUND * t * terms).min(entry), &|a, b| Refused::PairColumn(j, a, b))?;
                    free_gap += t * terms;
                }
            }
        }
        let mut dual = 0f64;
        let mut size_col = 0f64;
        for (j, r) in pr.iter().enumerate() {
            let e = sum(|s| {
                r.iter().for_each(|&(i, v)| s.product(&[v, x[i]]));
                s.add(self.q[j]);
                s.add(-z[j]);
                self.a_col(j).for_each(|(i, v)| s.product(&[-v, y[i]]));
            });
            let terms = r.iter().map(|&(i, v)| (v * x[i]).abs()).sum::<f64>() + self.q[j].abs() + z[j].abs() + self.a_col(j).map(|(i, v)| (v * y[i]).abs()).sum::<f64>();
            if !only_x {
                let unit = if r.is_empty() { un.col[j] } else { un.col[j].min(reach(r) + un.cost[j].abs()) };
                judge(e.abs(), unit, (ROUND * terms).min(still), &|a, b| Refused::Stationarity(j, a, b))?;
            }
            free_gap += terms * x[j].abs();
            size_col = size_col.max(terms);
            dual = largest([dual, e].into_iter());
        }
        // f - g for the problem in x - c: x'Px + q'x - (the part of the sides) - c'(Px + q - A'y - z)
        let gap = sum(|s| {
            self.xpx(1.0, x, s);
            self.q.iter().zip(x).for_each(|(&a, &b)| s.product(&[a, b]));
            for (t, lo, hi) in y.iter().zip(self.rl).zip(self.ru).chain(z.iter().zip(self.l).zip(self.u)).map(|((t, a), b)| (*t, *a, *b)) {
                if t != 0.0 {
                    s.product(&[-t, if t > 0.0 { lo } else { hi }]);
                }
            }
            for (j, &c) in un.c.iter().enumerate() {
                if c != 0.0 {
                    pr[j].iter().for_each(|&(i, v)| s.product(&[-c, v, x[i]]));
                    s.product(&[-c, self.q[j]]);
                    s.product(&[c, z[j]]);
                    self.a_col(j).for_each(|(i, v)| s.product(&[c, v, y[i]]));
                }
            }
        });
        let curve = sum(|s| self.xpx(0.5, &near, s));
        let scale = curve.max(0.0) + un.cost.iter().zip(&near).map(|(a, b)| (a * b).abs()).sum::<f64>();
        if !only_x {
            let least = un.col.iter().filter(|t| **t > 0.0).fold(f64::INFINITY, |a, &b| a.min(b));
            judge(gap.abs(), scale + if least.is_finite() { least } else { 0.0 }, 0.0, &Refused::Gap)?;
            // (g): the test of the entry on the given data, with nothing for rounding, since this gap is exact
            if !(gap.abs() <= entry) {
                return Err(Refused::Gap(gap.abs(), entry));
            }
        }
        if tol.is_some() && !only_x && !objective.is_finite() {
            return Err(Refused::Malformed("objective"));
        }
        let count = (self.p.ind.len() * 4 + self.a.ind.len() * 2 + 4 * self.n() + 2 * self.m() + 8) as f64;
        let w = (4.0 * count * f64::EPSILON).powi(2);
        // a product below the normal range is wrong by up to 2^-1074, and is then multiplied by x, y or z
        let low = count * 5e-324 * x.iter().chain(y).chain(z).map(|v| v.abs()).sum::<f64>();
        Ok(Numbers { objective, gap, primal, dual, convex: false, slack: [w * free_gap + low, w * free_gap + low, w * size_row, w * size_col] })
    }

    /// The numbers of any (x, y, z) with x within its bounds and no multiplier at an infinite side.
    pub fn numbers(&self, x: &[f64], y: &[f64], z: &[f64]) -> Result<Numbers, Refused> {
        self.look(x, y, z, None, false)
    }

    /// Accepts (x, y, z) as optimal to the tolerance: the conditions (a) to (g) of SPEC.md, and the test of convexity if it isn't too much work.
    pub fn optimal(&self, x: &[f64], y: &[f64], z: &[f64], tol: f64) -> Result<Numbers, Refused> {
        let mut r = self.look(x, y, z, Some(tol), false)?;
        r.convex = match convex::test(&self.p_rows()) {
            convex::Test::Convex => true,
            convex::Test::Skipped => false,
            convex::Test::Refused(p) => return Err(Refused::NotConvex(p)),
        };
        Ok(r)
    }

    /// Accepts (y, z) as a proof that every feasible x has sum over J of |x_j - b_j| >= `radius` (SPEC.md, "Farkas"), and `margin` as
    /// part of what is left. An infinite radius is accepted only if J is empty: then there is no feasible point.
    pub fn infeasible(&self, y: &[f64], z: &[f64], margin: f64, radius: f64) -> Result<(), Refused> {
        self.well_formed()?;
        self.vector(y, self.m(), "y")?;
        self.vector(z, self.n(), "z")?;
        let big = largest(y.iter().copied());
        if !(big > 0.5 && big <= 1.0) {
            return Err(Refused::Size(big));
        }
        let mut left = Fixed::default();
        for (i, &t) in y.iter().enumerate().filter(|t| *t.1 != 0.0) {
            let side = if t > 0.0 { self.rl[i] } else { self.ru[i] };
            if side.is_infinite() {
                return Err(Refused::SignY(i));
            }
            left.product(&[t, side]);
        }
        let (mut dust, mut unsure) = (0f64, 0f64);
        for (j, &t) in z.iter().enumerate() {
            if t != 0.0 {
                let side = if t > 0.0 { self.l[j] } else { self.u[j] };
                if side.is_infinite() {
                    return Err(Refused::SignZ(j));
                }
                left.product(&[t, side]);
            }
            // a feasible x has (the sum of the sides) <= sum e_j x_j, e = A'y + z
            let e = sum(|s| {
                self.a_col(j).for_each(|(i, v)| s.product(&[v, y[i]]));
                s.add(t);
            });
            unsure = unsure.max(self.a_col(j).map(|(i, v)| (v * y[i]).abs()).sum::<f64>() + t.abs());
            if e == 0.0 {
                continue;
            }
            let (far, other) = if e > 0.0 { (self.u[j], self.l[j]) } else { (self.l[j], self.u[j]) };
            let base = if far.is_finite() {
                far
            } else {
                dust = dust.max(e.abs());
                if other.is_finite() { other } else { 0.0 }
            };
            self.a_col(j).for_each(|(i, v)| left.product(&[-v, y[i], base]));
            left.product(&[-t, base]);
        }
        let left = left.value();
        if !(left > 0.0) {
            return Err(Refused::NoProof(left));
        }
        if !(margin > 0.0 && margin <= left && margin >= 0.25 * left.min(f64::MAX)) {
            return Err(Refused::Stated("margin", margin, left));
        }
        let true_radius = if dust == 0.0 { f64::INFINITY } else { (left / dust).min(f64::MAX) };
        // twice the working precision can't tell a rest below this from 0
        let count = (self.a.ind.len() + 8) as f64;
        let least = left / (dust + (8.0 * count * f64::EPSILON).powi(2) * unsure + count * 1e-319);
        if !(radius <= true_radius && radius >= 0.125 * least.min(f64::MAX)) {
            return Err(Refused::Stated("radius", radius, true_radius));
        }
        Ok(())
    }

    /// Accepts d as a direction of descent that leaves the recession cone by at most `defect` (SPEC.md, "Ray"), and x as feasible.
    pub fn unbounded(&self, x: &[f64], d: &[f64], defect: f64, tol: f64) -> Result<(), Refused> {
        self.look(x, &vec![0.0; self.m()], &vec![0.0; self.n()], Some(tol), true)?;
        self.vector(d, self.n(), "d")?;
        let big = largest(d.iter().copied());
        if !(big > 0.5 && big <= 1.0) {
            return Err(Refused::Size(big));
        }
        let slope = sum(|s| self.q.iter().zip(d).for_each(|(&a, &b)| s.product(&[a, b])));
        let terms: f64 = self.q.iter().zip(d).map(|(a, b)| (a * b).abs()).sum();
        // an exact ray proves it however slowly the objective falls
        if !(slope < 0.0 && (defect == 0.0 || -slope >= 0.999 * SMALL * terms)) {
            return Err(Refused::NoProof(slope));
        }
        for (j, &t) in d.iter().enumerate() {
            if (t < 0.0 && self.l[j].is_finite()) || (t > 0.0 && self.u[j].is_finite()) {
                return Err(Refused::Cone(j, t));
            }
        }
        let mut worst = 0f64;
        let mut check = |r: &[(usize, f64)], lo: bool, hi: bool| {
            let t = sum(|s| r.iter().for_each(|&(i, v)| s.product(&[v, d[i]])));
            if (t < 0.0 && lo) || (t > 0.0 && hi) || t.is_nan() {
                // t isn't 0, though its part of the terms can fall below the range of f64 and the terms can leave it
                let terms = r.iter().map(|&(i, v)| (v * d[i]).abs()).sum::<f64>();
                let part = t.abs() / terms;
                worst = largest([worst, if terms == f64::INFINITY { terms } else if part < f64::MIN_POSITIVE { f64::MIN_POSITIVE } else { part }].into_iter());
            }
        };
        self.p_rows().iter().for_each(|r| check(r, true, true));
        for (i, r) in self.a_rows().iter().enumerate() {
            check(r, self.rl[i].is_finite(), self.ru[i].is_finite());
        }
        // stated from above, with what twice the working precision leaves open
        let count = (self.p.ind.len() + self.a.ind.len() + 8) as f64;
        if !(defect <= 1.001 * SMALL * (-slope / terms)) {
            return Err(Refused::Stated("defect against the slope", defect, -slope / terms));
        }
        if !(worst <= defect && defect <= 1.001 * worst + (8.0 * count * f64::EPSILON).powi(2)) {
            return Err(Refused::Stated("defect", defect, worst));
        }
        Ok(())
    }

    /// Accepts v as a proof that P is not positive semidefinite: v'Pv < 0, exactly; `value` must be this number.
    pub fn indefinite(&self, v: &[f64], value: f64) -> Result<(), Refused> {
        self.well_formed()?;
        self.vector(v, self.n(), "v")?;
        let t = sum(|s| self.xpx(1.0, v, s));
        if !(t < 0.0) {
            return Err(Refused::NoProof(t));
        }
        let terms: f64 = self.upper().map(|(i, j, p)| 2.0 * (p * v[i] * v[j]).abs()).sum();
        // below the range of f64 the sign is still known, and only -inf is the right number
        if !(value < 0.0 && (value == t || t.is_finite() && (value - t).abs() <= 1e-15 * t.abs() + 1e-24 * terms)) {
            return Err(Refused::Stated("value", value, t));
        }
        Ok(())
    }
}

impl Numbers {
    /// Compares the numbers that an answer states. The residuals must be upper bounds; none may be off by more than rounding.
    /// Numbers above 1e290 are not compared: their products leave the range of f64.
    pub fn agree(&self, objective: f64, dual_objective: f64, gap: f64, primal: f64, dual: f64) -> Result<(), Refused> {
        let ulp = 1e-15;
        let own = [self.objective, self.gap, self.primal, self.dual];
        if self.slack.iter().chain(&own).any(|v| !(v.abs() <= 1e290)) {
            return Ok(());
        }
        let near = |name, stated: f64, t: f64, slack: f64| {
            if (stated - t).abs() <= ulp * t.abs() + slack + 1e-290 { Ok(()) } else { Err(Refused::Stated(name, stated, t)) }
        };
        near("objective", objective, self.objective, self.slack[0])?;
        near("gap", gap, self.gap, self.slack[1])?;
        near("dual objective", dual_objective, objective - gap, 0.0)?;
        for (name, stated, t, slack) in [("primal residual", primal, self.primal, self.slack[2]), ("dual residual", dual, self.dual, self.slack[3])] {
            if !(stated >= t * (1.0 - ulp) - 1e-290) {
                return Err(Refused::Stated(name, stated, t));
            }
            near(name, stated, t, slack)?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests;
