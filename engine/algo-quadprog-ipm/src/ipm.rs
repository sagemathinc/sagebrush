//! The interior point iteration, and what to do when it gives no answer.

use crate::certs::{complete, farkas, ray, snap, solution, Measure, Units};
use crate::ldl::{size, Fail, Numeric, Symbolic};
use crate::poll::Poll;
use crate::scale::{above, ruiz, Scaling};
use crate::sparse::Csc;
use crate::{Certificate, Error, Options, Problem, Solution, Status};

/// Weight of the proximal term for x: added to the size of every pivot that belongs to a variable
/// (Zanetti, Gondzio 2025, section 4.5: 1e-10 to 1e-12). Measured choice, see RESULTS.md.
const REG_X: f64 = 1e-10;
/// The same for the rows. Smaller, because the multipliers can be large: a step leaves REG_Y dy in the rows.
const REG_Y: f64 = 1e-13;
/// Both are raised together after a failed step, up to this factor.
const REG_MAX: f64 = 1e4;
/// The first one is lowered while it slows down the dual residual, down to this factor.
const EASE: f64 = 1e-4;
/// Vectors in one GMRES cycle.
const KRYLOV: usize = 5;

/// How exactly the linear systems are solved.
#[derive(Clone, Copy)]
struct Care {
    /// A backward error that needs no more refinement.
    exact: f64,
    /// GMRES cycles at most.
    cycles: usize,
    /// Factor for REG_X.
    reg: f64,
    /// Iterations with inequalities, after the tolerance is met, while the terms of the gap are not small against the objective's own terms.
    finish: usize,
}
const FAST: Care = Care { exact: 1e-10, cycles: 2, reg: 1.0, finish: 20 };
/// For the auxiliary programs: only their certificates count.
const AUX: Care = Care { finish: 0, ..FAST };
/// The second attempt, after the first one has ended without an answer.
const CAREFUL: Care = Care { exact: 1e-13, cycles: 6, reg: 0.1, finish: 20 };
/// Iterations for equations only, after the tolerance is met.
const POLISH: usize = 10;
/// Iterations without progress before giving up.
const PATIENCE: usize = 30;
/// An error below NEAR times the tolerance is worth a second look with other bound multipliers.
const NEAR: f64 = 1e4;
/// Largest factor by which the right-hand sides are scaled down.
const RHS_MAX: f64 = 1e4;
/// Fraction of the way to the boundary (Vandenberghe 2010, section 5.1, step 5).
const BACK: f64 = 0.99;
/// Products outside [GAMMA t, t / GAMMA], t the target, get a centrality correction.
const GAMMA: f64 = 0.1;

/// The scaled problem without fixed columns and without rows that say nothing.
struct Reduced {
    n: usize,
    m: usize,
    p: Csc,
    q: Vec<f64>,
    a: Csc,
    /// Right-hand side for equations; the bounds of the other rows are in `items`.
    b: Vec<f64>,
    eq: Vec<bool>,
    /// (variable, side, bound): x_j is variable j, the value of row i is variable n + i; side * (v - bound) >= 0.
    items: Vec<(usize, f64, f64)>,
    sc: Scaling,
    cols: Vec<usize>,
    rows: Vec<usize>,
    /// The origin of the variables.
    x0: Vec<f64>,
    /// Values of the columns that were taken out.
    held: Vec<Option<f64>>,
}

impl Reduced {
    /// `centre`: the origin for the variables that are not fixed. `None`: cancelled.
    fn new(pr: &Problem, un: &Units, centre: &[f64], stop: &Poll) -> Option<Reduced> {
        let n0 = pr.q.len();
        let m0 = pr.rl.len();
        let work = pr.p.rowind.len() + pr.a.rowind.len() + n0 + m0;
        // columns with one possible value, or in which only the cost counts
        let mut alone: Vec<bool> = (0..n0).map(|j| pr.a.colptr[j] == pr.a.colptr[j + 1]).collect();
        for j in 0..n0 {
            for (i, _) in pr.p.col(j) {
                (alone[i], alone[j]) = (false, false);
            }
        }
        let known = |j: usize| {
            let best = if un.col[j] == 0.0 || pr.q[j] == 0.0 { un.c[j] } else if pr.q[j] > 0.0 { pr.l[j] } else { pr.u[j] };
            if pr.l[j] == pr.u[j] {
                Some(pr.l[j])
            } else {
                (alone[j] && best.is_finite()).then_some(best)
            }
        };
        let held: Vec<Option<f64>> = (0..n0).map(known).collect();
        let cols: Vec<usize> = (0..n0).filter(|&j| held[j].is_none()).collect();
        let mut at = vec![usize::MAX; n0];
        for (k, &j) in cols.iter().enumerate() {
            at[j] = k;
        }
        let x0: Vec<f64> = (0..n0).map(|j| held[j].unwrap_or(centre[j])).collect();
        if stop.pass(work) {
            return None;
        }
        let shift = pr.a.mul_acc(&x0);
        let away = |v: f64, i: usize| {
            let mut t = shift[i];
            t.add(-v);
            -t.value()
        };
        let mut cost = pr.p.sym_mul_acc(&x0);
        cost.iter_mut().zip(&pr.q).for_each(|(t, &q)| t.add(q));
        if stop.pass(work) {
            return None;
        }
        let mut seen = vec![false; m0];
        for &j in &cols {
            for (i, _) in pr.a.col(j) {
                seen[i] = true;
            }
        }
        let rows: Vec<usize> = (0..m0).filter(|&i| seen[i] && (pr.rl[i].is_finite() || pr.ru[i].is_finite())).collect();
        let mut rat = vec![usize::MAX; m0];
        for (k, &i) in rows.iter().enumerate() {
            rat[i] = k;
        }
        let pick = |c: &Csc, map: &[usize], nr: usize| {
            Csc::from_cols(nr, cols.iter().map(|&j| c.col(j).filter(|e| map[e.0] != usize::MAX).map(|(i, v)| (map[i], v)).collect()))
        };
        let mut p = pick(&pr.p, &at, cols.len());
        if stop.pass(4 * work) {
            return None;
        }
        let mut a = pick(&pr.a, &rat, rows.len());
        let mut q: Vec<f64> = cols.iter().map(|&j| cost[j].value()).collect();
        if stop.pass(4 * work) {
            return None;
        }
        let mut sc = ruiz(&p, &q, &a, stop);
        if stop.hit() {
            return None;
        }
        // x and the row values in units of the largest side, so that the proximal terms are small against them
        let mut big = 1f64;
        for (k, &j) in cols.iter().enumerate() {
            for v in [pr.l[j], pr.u[j]] {
                if v.is_finite() {
                    big = big.max(((v - x0[j]) / sc.d[k]).abs());
                }
            }
        }
        for (k, &i) in rows.iter().enumerate() {
            for v in [pr.rl[i], pr.ru[i]] {
                if v.is_finite() {
                    big = big.max((away(v, i) * sc.e[k]).abs());
                }
            }
        }
        let unit = big.min(RHS_MAX).log2().ceil().exp2();
        sc.d.iter_mut().for_each(|t| *t *= unit);
        sc.e.iter_mut().for_each(|t| *t /= unit);
        if stop.pass(work) {
            return None;
        }
        // the cost again, for the new units
        let mut top = 0f64;
        for j in 0..cols.len() {
            top = p.col(j).fold(top.max((q[j] * sc.d[j]).abs()), |t, (i, v)| t.max((v * sc.d[i] * sc.d[j]).abs()));
        }
        if top == 0.0 {
            // costs only in the columns that were taken out: their units are those of the multipliers
            top = un.col.iter().fold(0.0, |a, &b| a.max(b));
        }
        if top > 0.0 && top.is_finite() {
            sc.c = 1.0 / above(top);
        }
        for j in 0..cols.len() {
            for k in p.colptr[j]..p.colptr[j + 1] {
                p.values[k] *= sc.c * sc.d[p.rowind[k]] * sc.d[j];
            }
            for k in a.colptr[j]..a.colptr[j + 1] {
                a.values[k] *= sc.e[a.rowind[k]] * sc.d[j];
            }
            q[j] *= sc.c * sc.d[j];
        }
        if stop.pass(work) {
            return None;
        }
        let mut items = Vec::new();
        for (k, &j) in cols.iter().enumerate() {
            for (side, v) in [(1.0, pr.l[j]), (-1.0, pr.u[j])] {
                if v.is_finite() {
                    items.push((k, side, (v - x0[j]) / sc.d[k]));
                }
            }
        }
        let mut b = Vec::new();
        let mut eq = Vec::new();
        for (k, &i) in rows.iter().enumerate() {
            let is = pr.rl[i] == pr.ru[i];
            eq.push(is);
            b.push(if is { away(pr.rl[i], i) * sc.e[k] } else { 0.0 });
            if !is {
                for (side, v) in [(1.0, pr.rl[i]), (-1.0, pr.ru[i])] {
                    if v.is_finite() {
                        items.push((cols.len() + k, side, away(v, i) * sc.e[k]));
                    }
                }
            }
        }
        Some(Reduced { n: cols.len(), m: rows.len(), p, q, a, b, eq, items, sc, cols, rows, x0, held })
    }

    /// Back to the original variables; x is moved into its bounds, the multipliers have admissible signs.
    fn restore(&self, pr: &Problem, un: &Units, st: &State) -> (Vec<f64>, Vec<f64>, Vec<f64>) {
        let mut x: Vec<f64> = self.held.iter().zip(&self.x0).map(|(h, x)| h.unwrap_or(*x)).collect();
        for (k, &j) in self.cols.iter().enumerate() {
            x[j] = (self.x0[j] + st.v[k] * self.sc.d[k]).max(pr.l[j]).min(pr.u[j]);
        }
        let mut mult = vec![0.0; self.n + self.m];
        for (&(k, side, _), &z) in self.items.iter().zip(&st.z) {
            mult[k] += side * z;
        }
        // where no cost reaches, the multipliers are 0
        let mut z = vec![0.0; x.len()];
        for (k, &j) in self.cols.iter().enumerate() {
            z[j] = if un.col[j] > 0.0 { mult[k] / (self.sc.d[k] * self.sc.c) } else { 0.0 };
        }
        let mut y = vec![0.0; pr.rl.len()];
        for (k, &i) in self.rows.iter().enumerate() {
            let t = if self.eq[k] { st.y[k] } else { mult[self.n + k] };
            y[i] = if un.mult[i] > 0.0 { t * self.sc.e[k] / self.sc.c } else { 0.0 };
        }
        if self.cols.len() < x.len() {
            // at a bound where any sign will do, or the right one is known
            let px = pr.p.sym_mul_acc(&x);
            for (j, mut t) in px.into_iter().enumerate() {
                if self.held[j].is_some() {
                    t.add(pr.q[j]);
                    pr.a.col(j).for_each(|(i, v)| t.add_prod(-v, y[i]));
                    z[j] = t.value();
                }
            }
        }
        (x, y, z)
    }
}

/// Px + q - A'y instead of z wherever the bounds allow its sign: this moves the residual of stationarity into the gap.
fn reduced_costs(pr: &Problem, x: &[f64], y: &[f64], z: &[f64]) -> Vec<f64> {
    let px = pr.p.sym_mul_acc(x);
    let new = px.into_iter().enumerate().map(|(j, mut t)| {
        t.add(pr.q[j]);
        pr.a.col(j).for_each(|(i, v)| t.add_prod(-v, y[i]));
        let t = t.value();
        if t.is_finite() && (if t >= 0.0 { pr.l[j] } else { pr.u[j] }).is_finite() {
            t
        } else {
            z[j]
        }
    });
    new.collect()
}

struct State {
    /// x, then the values of the inequality rows (0 for equations).
    v: Vec<f64>,
    y: Vec<f64>,
    t: Vec<f64>,
    z: Vec<f64>,
}

struct Dir {
    v: Vec<f64>,
    y: Vec<f64>,
    t: Vec<f64>,
    z: Vec<f64>,
}

/// Residuals of the scaled Newton system.
struct Res {
    d: Vec<f64>,
    /// stationarity in the values of the inequality rows
    s: Vec<f64>,
    p: Vec<f64>,
    t: Vec<f64>,
}

struct Kkt<'a> {
    r: &'a Reduced,
    sy: &'a Symbolic,
    num: Numeric,
    values: Vec<f64>,
    /// Barrier weights of x and of the inequality rows.
    theta: Vec<f64>,
    sign: Vec<f64>,
    work: Vec<f64>,
    reg: [f64; 2],
    care: Care,
    stop: &'a Poll<'a>,
}

fn kkt_entries(r: &Reduced) -> Vec<(u32, u32)> {
    let mut e = Vec::with_capacity(r.p.rowind.len() + r.a.rowind.len() + r.n + r.m);
    let id = |i: usize| i as u32; // the sizes were checked in `validate`
    e.extend((0..r.n + r.m).map(|i| (id(i), id(i))));
    for j in 0..r.n {
        e.extend(r.p.col(j).filter(|t| t.0 != j).map(|t| (id(t.0), id(j))));
        e.extend(r.a.col(j).map(|t| (id(r.n + t.0), id(j))));
    }
    e
}

/// Which pivots have no diagonal entry of their own: free variables without P_jj, and equations.
fn bare(r: &Reduced) -> Vec<bool> {
    let mut wait = vec![true; r.n + r.m];
    for &(v, _, _) in &r.items {
        wait[v] = false;
    }
    for j in 0..r.n {
        wait[j] &= r.p.col(j).all(|t| t.0 != j);
    }
    wait
}

/// What the factorisations of `run` hold, as `ldl::size` says it.
fn measure(pr: &Problem, tol: f64, strict: bool, cap: usize, stop: &Poll) -> Option<(usize, usize)> {
    let un = Units::within(pr, tol, strict, stop)?;
    let r = Reduced::new(pr, &un, &un.c, stop)?;
    drop(un);
    size(r.n + r.m, &kkt_entries(&r), &bare(&r), cap, stop)
}

/// The same for the problem itself, and for the larger of its two auxiliary programs.
pub fn needs(pr: &Problem, tol: f64, cap: usize, stop: &Poll) -> Option<[(usize, usize); 2]> {
    let main = measure(pr, tol, true, cap, stop)?;
    let el = measure(&elastic(pr), AUX_TOL, false, cap, stop)?;
    let st = measure(&steepest(pr), AUX_TOL, false, cap, stop)?;
    Some([main, (el.0.max(st.0), el.1.max(st.1))])
}

impl Kkt<'_> {
    fn factor(&mut self) -> Result<(), Fail> {
        let r = self.r;
        self.values.clear();
        self.values.extend(self.theta[..r.n].iter().map(|t| -t));
        self.values.extend((0..r.m).map(|i| if r.eq[i] { 0.0 } else { 1.0 / self.theta[r.n + i] }));
        for j in 0..r.n {
            for (i, v) in r.p.col(j) {
                if i == j {
                    self.values[j] -= v;
                } else {
                    self.values.push(-v);
                }
            }
            self.values.extend(r.a.col(j).map(|t| t.1));
        }
        self.sy.factor(&self.values, &self.sign, self.reg, false, &mut self.num, self.stop)
    }

    /// res = f - (K + the proximal terms) w, and the size of the terms in each row.
    fn residual(&self, f: &[f64], w: &[f64], res: &mut [f64], size: &mut [f64]) {
        let r = self.r;
        let (x, y) = w.split_at(r.n);
        for i in 0..r.n + r.m {
            res[i] = f[i];
            size[i] = f[i].abs();
        }
        for i in 0..r.n + r.m {
            let t = (self.values[i] + if i < r.n { -self.reg[0] } else { self.reg[1] }) * w[i];
            res[i] -= t;
            size[i] += t.abs();
        }
        for j in 0..r.n {
            let (mut s, mut g) = (0.0, 0.0);
            for (i, v) in r.p.col(j) {
                if i != j {
                    let t = v * x[i];
                    s += t;
                    g += t.abs();
                    let t = v * x[j];
                    res[i] += t;
                    size[i] += t.abs();
                }
            }
            for (i, v) in r.a.col(j) {
                let t = v * y[i];
                s -= t;
                g += t.abs();
                let t = v * x[j];
                res[r.n + i] -= t;
                size[r.n + i] += t.abs();
            }
            res[j] += s;
            size[j] += g;
        }
    }

    /// The residual, and the scale by which each of its entries is judged; returns the componentwise backward error.
    fn measure(&self, f: &[f64], w: &[f64], res: &mut [f64], scale: &mut [f64]) -> f64 {
        self.residual(f, w, res, scale);
        let top = scale.iter().fold(0f64, |a, &b| a.max(b));
        // a row whose terms are all tiny is judged by the size of the whole
        scale.iter_mut().for_each(|s| *s += 1e-6 * top + 1e-300);
        // `max` would hide a NaN
        res.iter().zip(scale.iter()).fold(0f64, |a, (r, s)| match r.abs() / s {
            t if t > a || t.is_nan() => t,
            _ => a,
        })
    }

    /// Solves (K + proximal terms) w = f: iterative refinement, and GMRES where that is slow. NaN if the factorisation is useless.
    fn solve(&mut self, f: &[f64], refine: usize) -> Vec<f64> {
        let k = f.len();
        let mut w = f.to_vec();
        self.sy.solve(&self.num, &mut w, &mut self.work);
        let (mut res, mut scale) = (vec![0.0; k], vec![0.0; k]);
        let mut err = self.measure(f, &w, &mut res, &mut scale);
        let mut slow = false;
        let mut cycles = 0;
        for _ in 0..refine {
            if !(err > self.care.exact) || self.stop.ask() {
                break;
            }
            if slow {
                if cycles == self.care.cycles {
                    break;
                }
                cycles += 1;
                self.gmres(&res, &scale, &mut w);
            } else {
                let mut d = res.clone();
                self.sy.solve(&self.num, &mut d, &mut self.work);
                w.iter_mut().zip(&d).for_each(|(a, b)| *a += b);
            }
            let last = err;
            err = self.measure(f, &w, &mut res, &mut scale);
            slow = !(err <= 0.5 * last);
        }
        w
    }

    /// Adds to w the correction d from the Krylov space, preconditioned from the right by the factorisation,
    /// for which the 2-norm of (res - (K + proximal terms) d) / scale is smallest. Modified Gram-Schmidt, Givens rotations.
    fn gmres(&mut self, res: &[f64], scale: &[f64], w: &mut [f64]) {
        let n = res.len();
        let norm = |a: &[f64]| a.iter().map(|x| x * x).sum::<f64>().sqrt();
        let mut u: Vec<f64> = res.iter().zip(scale).map(|(r, s)| r / s).collect();
        let beta = norm(&u);
        let mut nu = beta;
        let (mut v, mut z, mut h) = (Vec::<Vec<f64>>::new(), Vec::<Vec<f64>>::new(), Vec::<Vec<f64>>::new());
        let mut rot: Vec<(f64, f64)> = Vec::new();
        let mut g = vec![beta];
        let zero = vec![0.0; n];
        let (mut r, mut junk) = (vec![0.0; n], vec![0.0; n]);
        for k in 0..KRYLOV {
            if !(nu > 0.0 && nu.is_finite()) || self.stop.ask() {
                break;
            }
            u.iter_mut().for_each(|t| *t /= nu);
            let mut t: Vec<f64> = u.iter().zip(scale).map(|(a, s)| a * s).collect();
            v.push(u);
            self.sy.solve(&self.num, &mut t, &mut self.work);
            self.residual(&zero, &t, &mut r, &mut junk);
            u = r.iter().zip(scale).map(|(a, s)| -a / s).collect();
            let mut c = vec![0.0; k + 1];
            // twice, for the orthogonality
            for _ in 0..2 {
                for (ci, vi) in c.iter_mut().zip(&v) {
                    let d: f64 = u.iter().zip(vi).map(|(a, b)| a * b).sum();
                    *ci += d;
                    u.iter_mut().zip(vi).for_each(|(a, b)| *a -= d * b);
                }
            }
            nu = norm(&u);
            for (i, &(cs, sn)) in rot.iter().enumerate() {
                let (a, b) = (c[i], c[i + 1]);
                c[i] = cs * a + sn * b;
                c[i + 1] = cs * b - sn * a;
            }
            let l = c[k].hypot(nu);
            if !(l > 0.0 && l.is_finite()) {
                break;
            }
            let (cs, sn) = (c[k] / l, nu / l);
            c[k] = l;
            z.push(t);
            h.push(c);
            rot.push((cs, sn));
            let last = g[k];
            g[k] = cs * last;
            g.push(-sn * last);
            if (sn * last).abs() <= 1e-3 * beta {
                break;
            }
        }
        let k = h.len();
        let mut y = vec![0.0; k];
        for i in (0..k).rev() {
            let s: f64 = (i + 1..k).map(|j| h[j][i] * y[j]).sum();
            y[i] = (g[i] - s) / h[i][i];
        }
        for (c, zj) in y.iter().zip(&z) {
            w.iter_mut().zip(zj).for_each(|(a, b)| *a += c * b);
        }
    }

    /// Newton direction for the residuals and the complementarity targets c: z dt + t dz = c.
    fn direction(&mut self, st: &State, rs: &Res, c: &[f64]) -> Dir {
        let r = self.r;
        let mut g: Vec<f64> = rs.d.iter().chain(&rs.s).copied().collect();
        for (k, &(v, side, _)) in r.items.iter().enumerate() {
            g[v] += side * (c[k] - st.z[k] * rs.t[k]) / st.t[k];
        }
        let mut f = vec![0.0; r.n + r.m];
        for (a, b) in f[..r.n].iter_mut().zip(&g) {
            *a = -b;
        }
        for i in 0..r.m {
            f[r.n + i] = rs.p[i] + if r.eq[i] { 0.0 } else { g[r.n + i] / self.theta[r.n + i] };
        }
        let w = self.solve(&f, 8);
        let mut dv = w.clone();
        let dy = w[r.n..].to_vec();
        let mut ax = vec![0.0; r.m];
        r.a.mul_add(&w[..r.n], &mut ax);
        for i in 0..r.m {
            let th = self.theta[r.n + i];
            dv[r.n + i] = if r.eq[i] {
                0.0
            } else if th > 1.0 {
                (g[r.n + i] - dy[i]) / th
            } else {
                ax[i] - rs.p[i]
            };
        }
        let mut dt = Vec::with_capacity(c.len());
        let mut dz = Vec::with_capacity(c.len());
        for (k, &(v, side, _)) in r.items.iter().enumerate() {
            let t = side * dv[v] + rs.t[k];
            dt.push(t);
            dz.push((c[k] - st.z[k] * t) / st.t[k]);
        }
        Dir { v: dv, y: dy, t: dt, z: dz }
    }
}

/// Longest step in [0, 1/back] with t, z >= 0, times `back`, at most 1.
fn step(st: &State, d: &Dir, back: f64) -> f64 {
    let mut a = 1.0 / back;
    for (v, dv) in st.t.iter().zip(&d.t).chain(st.z.iter().zip(&d.z)) {
        if *dv < 0.0 {
            a = f64::min(a, -v / dv);
        }
    }
    (a * back).min(1.0)
}

fn mean_product(st: &State, d: &Dir, a: f64) -> f64 {
    let s: f64 = (0..st.t.len()).map(|k| (st.t[k] + a * d.t[k]) * (st.z[k] + a * d.z[k])).sum();
    s / st.t.len().max(1) as f64
}

fn residuals(r: &Reduced, st: &State) -> Res {
    let (x, s) = st.v.split_at(r.n);
    // stationarity in x and in the row values, before the multipliers of the sides; in twice the precision
    let mut d = r.p.sym_mul_acc(x);
    let ax = r.a.mul_acc(x);
    for (j, t) in d.iter_mut().enumerate() {
        t.add(r.q[j]);
        for (i, v) in r.a.col(j) {
            t.add_prod(-v, st.y[i]);
        }
    }
    let mut p = Vec::with_capacity(r.m);
    let mut rs: Vec<f64> = Vec::with_capacity(r.m);
    for (i, mut v) in ax.into_iter().enumerate() {
        v.add(if r.eq[i] { -r.b[i] } else { -s[i] });
        p.push(-v.value());
        rs.push(if r.eq[i] { 0.0 } else { -st.y[i] });
    }
    let mut t = Vec::with_capacity(st.t.len());
    for (k, &(v, side, b)) in r.items.iter().enumerate() {
        t.push(side * (st.v[v] - b) - st.t[k]);
        if v < r.n {
            d[v].add(-side * st.z[k]);
        } else {
            rs[v - r.n] += side * st.z[k];
        }
    }
    Res { d: d.iter().map(|v| -v.value()).collect(), s: rs, p, t }
}

fn weights(r: &Reduced, st: &State, theta: &mut [f64]) {
    theta.fill(0.0);
    for (k, &(v, _, _)) in r.items.iter().enumerate() {
        theta[v] += st.z[k] / st.t[k];
    }
    for (i, t) in theta[r.n..].iter_mut().enumerate() {
        if !r.eq[i] {
            *t = t.clamp(1e-100, 1e100); // the z / t of `direction`; only to keep 1 / t finite
        }
    }
}

struct Run {
    status: Status,
    x: Vec<f64>,
    y: Vec<f64>,
    z: Vec<f64>,
    ms: Measure,
    iterations: usize,
    nnz: usize,
    /// Set by the watcher.
    found: Option<Certificate>,
}

type Watch<'a> = &'a mut dyn FnMut(&[f64], &[f64]) -> Option<Certificate>;

/// The iteration. `watch` sees every (x, y) and can end it with a certificate.
fn run(pr: &Problem, un: &Units, centre: &[f64], tol: f64, care: Care, opt: &Options, stop: &Poll, watch: Watch) -> Result<Run, Error> {
    let work = pr.a.rowind.len() + pr.p.rowind.len() + pr.q.len() + pr.rl.len();
    let mut out = Run { status: Status::Cancelled, ms: Measure::NONE, x: un.c.clone(), y: vec![0.0; pr.rl.len()], z: vec![0.0; pr.q.len()], iterations: 0, nnz: 0, found: None };
    out.ms = Measure::within(pr, un, &out.x, &out.y, &out.z, stop);
    let Some(r) = Reduced::new(pr, un, centre, stop) else { return Ok(out) };
    stop.pass(work);
    let entries = kkt_entries(&r);
    let sy = match Symbolic::new(r.n + r.m, &entries, &bare(&r), opt.max_factor_entries, stop) {
        Ok(s) => s,
        Err(Fail::Memory(k)) => return Err(Error::TooLarge(k)),
        Err(_) => return Ok(out),
    };
    drop(entries);
    out.nnz = sy.nnz_l;
    let mut kkt = Kkt {
        r: &r,
        sy: &sy,
        num: Numeric { l: Vec::new(), d: Vec::new(), lifted: 0 },
        values: Vec::new(),
        theta: vec![0.0; r.n + r.m],
        sign: (0..r.n + r.m).map(|i| if i < r.n { -1.0 } else { 1.0 }).collect(),
        work: vec![0.0; r.n + r.m],
        reg: [REG_X * care.reg, REG_Y],
        care,
        stop,
    };
    let ni = r.items.len();
    // starting point: Vandenberghe 2010, section 5.3
    for &(v, _, _) in &r.items {
        kkt.theta[v] += 1.0;
    }
    if kkt.factor().is_err() {
        return Ok(out);
    }
    let mut st = State { v: vec![0.0; r.n + r.m], y: vec![0.0; r.m], t: vec![0.0; ni], z: vec![0.0; ni] };
    {
        let mut f = vec![0.0; r.n + r.m];
        for (a, q) in f.iter_mut().zip(&r.q) {
            *a = *q;
        }
        let mut g = vec![0.0; r.n + r.m];
        for &(v, _, b) in &r.items {
            g[v] += b;
        }
        for i in 0..r.n {
            f[i] -= g[i];
        }
        for i in 0..r.m {
            f[r.n + i] = if r.eq[i] { r.b[i] } else { g[r.n + i] / kkt.theta[r.n + i] };
        }
        let w = kkt.solve(&f, 3);
        st.v[..r.n].copy_from_slice(&w[..r.n]);
        st.y.copy_from_slice(&w[r.n..]);
        for i in 0..r.m {
            if !r.eq[i] {
                st.v[r.n + i] = (g[r.n + i] - st.y[i]) / kkt.theta[r.n + i];
            }
        }
        for (k, &(v, side, b)) in r.items.iter().enumerate() {
            st.t[k] = side * (st.v[v] - b);
            st.z[k] = -st.t[k];
        }
        for w in [&mut st.t, &mut st.z] {
            let a = w.iter().fold(f64::NEG_INFINITY, |a, &t| a.max(-t));
            if a >= 0.0 {
                for t in w.iter_mut() {
                    *t += 1.0 + a;
                }
            }
        }
    }
    let correctors = match sy.flops / (4.0 * sy.nnz_l.max(1) as f64) {
        x if x < 5.0 => 1,
        x if x < 20.0 => 2,
        x if x < 50.0 => 3,
        x if x < 100.0 => 4,
        _ => 5,
    };
    let mut best = f64::INFINITY;
    // after the tolerance is met: iterations, the size of the objective's terms at the start, the smallest slack
    let (mut extra, mut size, mut slack) = (0, 0f64, f64::INFINITY);
    // the smallest residuals, complementarity and error so far, and the iterations since one of them fell
    let mut low = [f64::INFINITY; 4];
    let mut since = 0;
    let mut short = 0;
    let mut raised = 1.0;
    let (mut eased, mut full, mut last_dual) = (1.0, false, f64::INFINITY);
    out.status = Status::IterationLimit;
    loop {
        let (x, y, z) = r.restore(pr, un, &st);
        let mut z = z;
        stop.pass(work);
        let mut ms = Measure::within(pr, un, &x, &y, &z, stop);
        let coarse = |ms: &Measure, size: f64| ms.slack > tol * size.max(ms.scale).min(1.0 + ms.objective.abs());
        if ms.error < NEAR * tol && (ms.error > tol || ni > 0 && coarse(&ms, size)) {
            let other = reduced_costs(pr, &x, &y, &z);
            stop.pass(work);
            let m2 = Measure::within(pr, un, &x, &y, &other, stop);
            let nearer = if ms.error > tol { m2.error < ms.error } else { m2.error <= tol && m2.slack < ms.slack };
            if nearer {
                (z, ms) = (other, m2);
            }
        }
        let err = ms.error;
        // full steps and the same dual residual: the proximal term for x is what holds x back
        if full && ms.primal_error <= tol && ms.dual_error > tol && ms.dual_error > 0.9 * last_dual {
            eased = f64::max(eased * 0.1, EASE);
        }
        last_dual = ms.dual_error;
        let done = err <= tol;
        // without inequalities a step is one linear system: a few more while they still help, because a P that is nearly singular
        // turns a small residual into a large error of x
        let mut more = done && ni == 0 && out.iterations < POLISH.min(opt.max_iter) && err <= 0.5 * best && err > 0.0;
        let products: f64 = st.t.iter().zip(&st.z).map(|(a, b)| a * b).sum();
        let mut better = err < best;
        if ni > 0 && (done || best <= tol) {
            // the gap is small, but not yet what bounds it: the sum of its terms, each residual with the distance that it may still drive x
            if best > tol {
                size = ms.scale;
            }
            better = done && (ms.slack < slack || out.ms.loose && !ms.loose);
            more = done && coarse(&ms, size) && ms.slack <= 0.5 * slack && extra < care.finish && out.iterations < opt.max_iter;
            slack = if done { slack.min(ms.slack) } else { slack };
            extra += 1;
        }
        if !done && best > tol && !stop.hit() {
            out.found = watch(&x, &y);
        }
        if better || out.iterations == 0 {
            best = best.min(err);
            if x.iter().chain(&y).chain(&z).all(|v| v.is_finite()) {
                (out.x, out.y, out.z, out.ms) = (x, y, z, ms);
            }
        }
        // the tolerance is met by a point from which the objective can still fall: the steps to a better one need not meet it, nor halve anything
        more |= ni > 0 && best <= tol && out.ms.loose && extra < care.finish && out.iterations < opt.max_iter;
        since += 1;
        for (b, v) in low.iter_mut().zip([ms.primal_error, ms.dual_error, products, err]) {
            if v < 0.9 * *b {
                *b = v;
                since = 0;
            }
        }
        if best <= tol && !more {
            out.status = Status::Optimal;
            break;
        }
        if out.found.is_some() {
            break;
        }
        if out.iterations >= opt.max_iter {
            break;
        }
        if since > PATIENCE || short > 6 {
            out.status = Status::Numerical;
            break;
        }
        if stop.ask() {
            out.status = Status::Cancelled;
            break;
        }
        out.iterations += 1;
        let mut rs = residuals(&r, &st);
        stop.pass(work);
        kkt.reg = [REG_X * care.reg * raised * eased, REG_Y * raised];
        weights(&r, &st, &mut kkt.theta);
        if kkt.factor().is_err() {
            out.status = Status::Cancelled;
            break;
        }
        let mu = products / ni.max(1) as f64;
        let mut c: Vec<f64> = st.t.iter().zip(&st.z).map(|(a, b)| -a * b).collect();
        stop.pass(work);
        let mut dir = kkt.direction(&st, &rs, &c);
        let mut al = 1.0;
        if ni > 0 {
            let aff = step(&st, &dir, 1.0);
            let sigma = (mean_product(&st, &dir, aff) / mu).clamp(0.0, 1.0).powi(3);
            let target = sigma * mu;
            for k in 0..ni {
                c[k] += target - dir.t[k] * dir.z[k];
            }
            // the residuals shrink as fast as the products are meant to
            for t in rs.d.iter_mut().chain(&mut rs.s).chain(&mut rs.p).chain(&mut rs.t) {
                *t *= 1.0 - sigma;
            }
            dir = kkt.direction(&st, &rs, &c);
            al = step(&st, &dir, BACK);
            for _ in 0..correctors {
                if al >= 0.95 {
                    break;
                }
                // hoped-for step, products there, and what is missing to bring them into the box
                let hope = (al * 1.1 + 0.1).min(1.0);
                let mut c2 = c.clone();
                let mut any = false;
                for k in 0..ni {
                    let v = (st.t[k] + hope * dir.t[k]) * (st.z[k] + hope * dir.z[k]);
                    let w = v.clamp(GAMMA * target, target / GAMMA);
                    if w != v {
                        any = true;
                        c2[k] += (w - v).max(-target / GAMMA);
                    }
                }
                if !any {
                    break;
                }
                let d2 = kkt.direction(&st, &rs, &c2);
                let a2 = step(&st, &d2, BACK);
                if a2.is_nan() || a2 < al + 0.1 * (hope - al) {
                    break;
                }
                (c, dir, al) = (c2, d2, a2);
            }
        }
        if !al.is_finite() || dir.v.iter().chain(&dir.y).any(|v| !v.is_finite()) {
            if raised < 10.0 * REG_MAX {
                raised *= 100.0;
                continue;
            }
            out.status = Status::Numerical;
            break;
        }
        full = al >= 0.9;
        short = if al < 1e-3 { short + 1 } else { 0 };
        raised = if al < 1e-2 { f64::min(raised * 10.0, REG_MAX) } else { f64::max(raised * 0.3, 1.0) };
        if raised > 100.0 {
            eased = 1.0;
        }
        for (a, b) in st.v.iter_mut().zip(&dir.v).chain(st.y.iter_mut().zip(&dir.y)) {
            *a += al * b;
        }
        for (a, b) in st.t.iter_mut().zip(&dir.t).chain(st.z.iter_mut().zip(&dir.z)) {
            *a = (*a + al * b).max(1e-60);
        }
    }
    if out.status == Status::Numerical && best <= tol {
        out.status = Status::Optimal;
    }
    Ok(out)
}

/// minimise the total row violation subject to the bounds; its row multipliers are a Farkas vector if the optimum is positive.
fn elastic(pr: &Problem) -> Problem {
    let (n, m) = (pr.q.len(), pr.rl.len());
    let mut cols: Vec<Vec<(usize, f64)>> = (0..n).map(|j| pr.a.col(j).collect()).collect();
    // in units of the row, so that a row in other units counts as much
    let mut top = vec![0f64; m];
    for j in 0..n {
        for (i, v) in pr.a.col(j) {
            top[i] = top[i].max(v.abs());
        }
    }
    for i in 0..m {
        let s = if top[i] > 0.0 { top[i] } else { 1.0 };
        if pr.rl[i].is_finite() {
            cols.push(vec![(i, s)]);
        }
        if pr.ru[i].is_finite() {
            cols.push(vec![(i, -s)]);
        }
    }
    let k = cols.len();
    let mut q = vec![0.0; n];
    q.resize(k, 1.0);
    let mut l = pr.l.clone();
    l.resize(k, 0.0);
    let mut u = pr.u.clone();
    u.resize(k, f64::INFINITY);
    Problem { p: Csc::zeros(k, k), q, a: Csc::from_cols(m, cols.into_iter()), rl: pr.rl.clone(), ru: pr.ru.clone(), l, u }
}

/// minimise q'd for d in the recession cone, |d_j| <= 1.
fn steepest(pr: &Problem) -> Problem {
    let (n, m) = (pr.q.len(), pr.rl.len());
    let mut full: Vec<Vec<(usize, f64)>> = (0..n).map(|j| pr.a.col(j).collect()).collect();
    let mut row = vec![usize::MAX; n];
    let mut extra = 0;
    let mut id = |i: usize| {
        if row[i] == usize::MAX {
            row[i] = m + extra;
            extra += 1;
        }
        row[i]
    };
    for j in 0..n {
        for (i, v) in pr.p.col(j) {
            let (a, b) = (id(i), id(j));
            full[j].push((a, v));
            if i != j {
                full[i].push((b, v));
            }
        }
    }
    let cone = |v: f64, inf: f64| if v.is_finite() { 0.0 } else { inf };
    let mut rl: Vec<f64> = pr.rl.iter().map(|&v| cone(v, f64::NEG_INFINITY)).collect();
    let mut ru: Vec<f64> = pr.ru.iter().map(|&v| cone(v, f64::INFINITY)).collect();
    rl.resize(m + extra, 0.0);
    ru.resize(m + extra, 0.0);
    // the direction does not depend on the size of q
    let big = pr.q.iter().fold(0f64, |a, v| a.max(v.abs()));
    Problem {
        p: Csc::zeros(n, n),
        q: pr.q.iter().map(|v| if big > 0.0 { v / big } else { 0.0 }).collect(),
        a: Csc::from_cols(m + extra, full.into_iter()),
        rl,
        ru,
        l: pr.l.iter().map(|&v| cone(v, -1.0)).collect(),
        u: pr.u.iter().map(|&v| cone(v, 1.0)).collect(),
    }
}

/// A row without entries whose sides exclude 0.
fn empty_row(pr: &Problem) -> Option<Certificate> {
    let mut seen = vec![false; pr.rl.len()];
    for &i in &pr.a.rowind {
        seen[i] = true;
    }
    let i = (0..seen.len()).find(|&i| !seen[i] && (pr.rl[i] > 0.0 || pr.ru[i] < 0.0))?;
    let mut y = vec![0.0; seen.len()];
    y[i] = if pr.rl[i] > 0.0 { 1.0 } else { -1.0 };
    farkas(pr, &y)
}

const AUX_TOL: f64 = 1e-11;
/// An optimum that violates a row by more than this part of the tolerance: is there a proof that the rows contradict each other?
const DOUBT: f64 = 1e-2;
/// Up to this many entries every optimum with a doubtful direction is looked at.
const SMALL_WORK: usize = 10_000;
/// Rounded vectors tried in one run.
const TRIES: usize = 20;
/// A weak proof that ends the search: what is left open is no more than the rounding of the data.
const NOTHING: f64 = 1e-14;

/// The best weak proofs seen.
#[derive(Default)]
struct Found {
    farkas: Option<Certificate>,
    ray: Option<Certificate>,
    tries: usize,
}

/// v without its dust.
fn swept(v: &[f64]) -> Vec<f64> {
    let big = v.iter().fold(0f64, |a, t| a.max(t.abs()));
    v.iter().map(|&t| if t.abs() > 1e-9 * big { t } else { 0.0 }).collect()
}

/// What a weak proof leaves open: 1 / radius, or the defect.
fn open(c: &Certificate) -> f64 {
    match c {
        Certificate::Farkas { radius, .. } => 1.0 / radius,
        Certificate::Ray { defect, .. } => *defect,
        _ => f64::INFINITY,
    }
}

impl Found {
    /// Looks at one candidate; `Some` if the search can end.
    fn look(&mut self, v: &[f64], farkas: bool, test: impl Fn(&[f64]) -> Option<Certificate>) -> Option<Certificate> {
        let mut c = test(v);
        if !farkas && !c.as_ref().is_some_and(complete) {
            // small entries that belong to 0 hide a ray
            let other = test(&swept(v));
            if c.is_none() || other.as_ref().is_some_and(complete) {
                c = other.or(c);
            }
        }
        let c = c?;
        if complete(&c) {
            return Some(c);
        }
        if self.tries < TRIES {
            self.tries += 1;
            if let Some(c) = snap(v, &test) {
                return Some(c);
            }
        }
        let old = if farkas { &mut self.farkas } else { &mut self.ray };
        if old.as_ref().is_none_or(|o| open(&c) < open(o)) {
            *old = Some(c.clone());
        }
        (open(&c) <= NOTHING).then_some(c)
    }
}

pub fn drive(pr: &Problem, opt: &Options, stop: &Poll) -> Result<Solution, Error> {
    let (m, n) = (pr.rl.len(), pr.q.len());
    let Some(un) = Units::within(pr, opt.tol, true, stop) else {
        let x = (0..n).map(|j| 0f64.max(pr.l[j]).min(pr.u[j])).collect();
        return Ok(solution(Status::Cancelled, &Measure::NONE, x, vec![0.0; m], vec![0.0; n], 0, Certificate::None));
    };
    let work = pr.a.rowind.len() + pr.p.rowind.len() + n + m;
    if let Some(c) = empty_row(pr) {
        let (y, z) = (vec![0.0; m], vec![0.0; n]);
        let ms = Measure::new(pr, &un, &un.c, &y, &z);
        return Ok(solution(Status::PrimalInfeasible, &ms, un.c, y, z, 0, c));
    }
    let mut seen = Found::default();
    let mut watch = |x: &[f64], y: &[f64]| {
        let proof = seen.look(y, true, |y| farkas(pr, y));
        if proof.is_some() || stop.pass(3 * work) {
            return proof;
        }
        let proof = seen.look(x, false, |x| ray(pr, x));
        stop.pass(4 * work);
        proof
    };
    let mut main = run(pr, &un, &un.c, opt.tol, FAST, opt, stop, &mut watch)?;
    let nnz = main.nnz;
    if main.status == Status::Numerical && main.found.is_none() {
        // from where the first run ended: far from 0 the numbers near the solution are then small
        let centre: Vec<f64> = main.x.iter().zip(&un.c).map(|(x, c)| if x.is_finite() { *x } else { *c }).collect();
        let next = run(pr, &un, &centre, opt.tol, CAREFUL, opt, stop, &mut watch)?;
        let done = main.iterations + next.iterations;
        if next.status == Status::Optimal || next.found.is_some() || next.ms.error < main.ms.error {
            main = next;
        } else if next.status == Status::Cancelled {
            main.status = Status::Cancelled;
        }
        main.iterations = done;
    }
    if main.status == Status::Optimal {
        // very far out, at the end of a direction in which only the rounding of the entries stops the fall?
        main.found = seen.look(&main.x, false, |x| ray(pr, x));
        // rows that contradict each other by less than the tolerance leave a violation that does not go away
        if main.found.is_none() && main.ms.primal_error > DOUBT * opt.tol && !stop.hit() {
            let el = elastic(pr);
            let ue = Units::within(&el, AUX_TOL, false, stop);
            let mut look = |y: &[f64]| seen.look(y, true, |y| farkas(pr, y)).filter(complete);
            if let Some(Ok(aux)) = ue.map(|ue| run(&el, &ue, &ue.c, AUX_TOL, AUX, opt, stop, &mut |_, y| look(y))) {
                main.iterations += aux.iterations;
                main.found = aux.found.or_else(|| look(&aux.y));
            }
        }
        // a direction in which the objective falls by less than the tolerance: only a complete proof counts
        let small = pr.p.rowind.len() + pr.a.rowind.len() + n <= SMALL_WORK;
        if main.found.is_none() && main.ms.open && (small || main.ms.dual_error > DOUBT * opt.tol) && !stop.hit() {
            let st = steepest(pr);
            let us = Units::within(&st, AUX_TOL, false, stop);
            let mut look = |x: &[f64]| seen.look(x, false, |x| ray(pr, x)).filter(complete).or_else(|| snap(x, |x| ray(pr, x)));
            if let Some(Ok(aux)) = us.map(|us| run(&st, &us, &us.c, AUX_TOL, AUX, opt, stop, &mut |x, _| look(x))) {
                main.iterations += aux.iterations;
                main.found = aux.found.or_else(|| look(&aux.x));
            }
        }
    }
    let finish = |status, r: Run, cert| {
        let mut s = solution(status, &r.ms, r.x, r.y, r.z, r.iterations, cert);
        s.factor_nonzeros = nnz;
        Ok(s)
    };
    let name = |c: &Certificate| match (c, complete(c)) {
        (Certificate::Farkas { .. }, true) => Status::PrimalInfeasible,
        (Certificate::Farkas { .. }, false) => Status::InfeasibleWithin,
        (_, true) => Status::DualInfeasible,
        (_, false) => Status::NearUnbounded,
    };
    if main.found.is_some() && main.status == Status::IterationLimit {
        // the run ended because it had found something, not at the limit: more iterations would not help
        main.status = Status::Numerical;
    }
    let mut dir = None;
    match main.found.take() {
        Some(c @ Certificate::Farkas { .. }) => return finish(name(&c), main, c),
        Some(c) => dir = Some(c),
        None if matches!(main.status, Status::Optimal | Status::Cancelled) => return finish(main.status, main, Certificate::None),
        None => {}
    }
    // Auxiliary programs. They have no larger claim than their certificates, so running out of memory there only means "no answer".
    let (zero, none) = (vec![0.0; m], vec![0.0; n]);
    let mut point: Option<Vec<f64>> = None;
    let mut ok = |x: &[f64]| {
        if point.is_none() && Measure::new(pr, &un, &x[..n], &zero, &none).feasible(opt.tol) {
            point = Some(x[..n].to_vec());
        }
        point.is_some()
    };
    let near = ok(&main.x);
    if !near || main.ms.primal_error > DOUBT * opt.tol {
        let el = elastic(pr);
        let ue = Units::within(&el, AUX_TOL, false, stop);
        let aux = ue.map(|ue| {
            run(&el, &ue, &ue.c, AUX_TOL, AUX, opt, stop, &mut |x, y| {
                ok(x);
                // next to a point that passes only a complete proof counts
                seen.look(y, true, |y| farkas(pr, y)).filter(|c| !near || complete(c))
            })
        });
        if let Some(Ok(aux)) = aux {
            main.iterations += aux.iterations;
            if let Some(c) = aux.found {
                return finish(name(&c), main, c);
            }
            ok(&aux.x);
        }
    }
    if point.is_some() && dir.is_none() && !stop.hit() {
        let st = steepest(pr);
        let us = Units::within(&st, AUX_TOL, false, stop);
        if let Some(Ok(aux)) = us.map(|us| run(&st, &us, &us.c, AUX_TOL, AUX, opt, stop, &mut |x, _| seen.look(x, false, |x| ray(pr, x)))) {
            main.iterations += aux.iterations;
            dir = aux.found.or_else(|| seen.look(&aux.x, false, |x| ray(pr, x)));
        }
    }
    if stop.hit() && !(point.is_some() && dir.is_some()) {
        return finish(Status::Cancelled, main, Certificate::None);
    }
    match (point, seen.farkas) {
        (Some(x), _) => match dir.or(seen.ray) {
            Some(c) => {
                main.ms = Measure::new(pr, &un, &x, &zero, &none);
                (main.x, main.y, main.z) = (x, zero, none);
                finish(name(&c), main, c)
            }
            None => finish(main.status, main, Certificate::None),
        },
        (None, Some(c)) => finish(name(&c), main, c),
        (None, None) => finish(main.status, main, Certificate::None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    /// The program of the smallest violation: each finite side gets a column of cost 1 in the unit of its row, the largest |entry|; a row
    /// without entries has the unit 1.
    #[test]
    fn violations_count_in_units_of_the_row() {
        let inf = f64::INFINITY;
        let a = Csc::from_cols(3, vec![vec![(0, 3.0)], vec![(0, -8.0), (1, 0.5)]].into_iter());
        let e = elastic(&Problem { p: Csc::zeros(2, 2), q: vec![7.0; 2], a, rl: vec![1.0, -inf, 2.0], ru: vec![4.0, 5.0, inf], l: vec![-1.0; 2], u: vec![1.0; 2] });
        assert_eq!((e.q, e.l, e.u), (vec![0.0, 0.0, 1.0, 1.0, 1.0, 1.0], vec![-1.0, -1.0, 0.0, 0.0, 0.0, 0.0], vec![1.0, 1.0, inf, inf, inf, inf]));
        let added: Vec<Vec<(usize, f64)>> = (2..6).map(|j| e.a.col(j).collect()).collect();
        assert_eq!(added, [[(0, 8.0)], [(0, -8.0)], [(1, -0.5)], [(2, 1.0)]]);
    }
    /// The factorisation is that of another matrix, one diagonal entry apart: refinement alone diverges, a Krylov space of two vectors is enough.
    #[test]
    fn krylov_steps_repair_a_bad_factorisation() {
        let n = 6;
        let p = Csc::from_cols(n, (0..n).map(|j| (0..=j).map(|i| (i, if i == j { 4.0 } else { 0.5 })).collect()));
        let a = Csc::from_cols(1, (0..n).map(|_| vec![(0, 1.0)]));
        let inf = f64::INFINITY;
        let pr = Problem { p, q: vec![1.0; n], a, rl: vec![1.0], ru: vec![1.0], l: vec![-inf; n], u: vec![inf; n] };
        let never = || false;
        let stop = &Poll::new(&never);
        let un = Units::new(&pr, 1e-8, true);
        let r = Reduced::new(&pr, &un, &un.c, stop).unwrap();
        let k = r.n + r.m;
        let sy = Symbolic::new(k, &kkt_entries(&r), &vec![false; k], 1 << 20, stop).unwrap();
        let num = Numeric { l: Vec::new(), d: Vec::new(), lifted: 0 };
        let sign = (0..k).map(|i| if i < r.n { -1.0 } else { 1.0 }).collect();
        let mut kkt = Kkt { r: &r, sy: &sy, num, values: Vec::new(), theta: vec![0.0; k], sign, work: vec![0.0; k], reg: [REG_X, REG_Y], care: FAST, stop };
        kkt.factor().unwrap();
        kkt.values[0] *= 10.0;
        let f: Vec<f64> = (0..k).map(|i| 1.0 + i as f64).collect();
        let w = kkt.solve(&f, 8);
        let (mut res, mut scale) = (vec![0.0; k], vec![0.0; k]);
        let err = kkt.measure(&f, &w, &mut res, &mut scale);
        assert!(err <= 1e-10, "{err}");
    }
}
