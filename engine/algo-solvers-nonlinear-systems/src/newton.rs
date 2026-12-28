//! Newton's method with a line search or a dogleg, with bounds, with deflation.

use crate::ctx::{singular, Ctx, Halt, Point};
use crate::la::{all_finite, dot, eigen, norm2, Factor, Jac};
use crate::sparse::Pattern;
use crate::{Status, StepKind};
use std::borrow::Cow;

/// Armijo's constant.
pub(crate) const ALPHA: f64 = 1e-4;
/// A step that leaves |F| above this part of its old value is poor progress.
pub(crate) const POOR: f64 = 0.999;
/// mu of the first Levenberg step is this times sqrt(n eps); the columns of J have length 1 in its norm.
const MU_FIRST: f64 = 1.0;
/// mu of the next Levenberg steps, tried at full length when Newton's step fails or made poor progress before.
const MU_RETRY: [f64; 5] = [1e-6, 1e-4, 1e-2, 1.0, 100.0];
/// Newton's step is given up below this factor of the line search.
const LAMBDA_MIN: f64 = 1e-3;

/// J^T F / |F| in scaled variables, and the size used by the local-minimum test.
pub(crate) struct Gradient {
    pub g: Vec<f64>,
    pub test: f64,
    /// Variables along which J does not show |F| to be stationary: the cosine is not small, or the column is 0. With the
    /// downhill side, or 0 for both.
    doubt: Vec<(usize, f64)>,
    /// Variables that a bound holds.
    held: Vec<usize>,
}

/// J^T (F / |F|).
pub(crate) fn gradient(c: &Ctx, j: &Jac) -> Gradient {
    let at = &c.cur;
    let u: Vec<f64> = at.fs.iter().map(|v| v / at.norm).collect();
    let g = j.tmul(&u);
    let (mut test, mut cosine) = (0.0f64, 0.0f64);
    let len = j.col_norms();
    let (mut doubt, mut still) = (Vec::new(), Vec::new());
    for i in 0..c.n {
        let x = at.x[i];
        let part = g[i].abs() * (x / c.typx[i]).abs().max(1.0);
        // the sign of a g_i that is nearly 0 can be an error of the differences: such a variable is not held, it is looked at
        let pushed = held(c, x, g[i], i);
        if pushed && part / at.norm > c.o.tol_g {
            still.push(i);
            continue;
        }
        test = test.max(part);
        if g[i] != 0.0 {
            let b = g[i].abs() / len[i];
            cosine = cosine.max(b);
            // the linear model reduces |F|^2 by the part b^2 along this variable alone
            if b * b > c.o.tol_g {
                doubt.push((i, if pushed { 0.0 } else { -g[i].signum() }));
            }
        } else if len[i] == 0.0 {
            doubt.push((i, 0.0));
        }
    }
    Gradient { g, test: (test / at.norm).min(cosine), doubt, held: still }
}

/// Lengths, relative to max(|x_i|, typx_i), of the moves of one variable that `look` tries.
const PROBES: [f64; 4] = [1e-3, 1e-2, 0.1, 1.0];
/// The same for moves of several variables. They start shorter: along a curved valley a long straight move can rise although the valley falls.
const JOINT_PROBES: [f64; 7] = [1e-4, 1e-2, 0.1, 0.25, 0.5, 0.75, 1.0];
/// A relative change of |F| up to this may be rounding.
const SAME: f64 = 1e-14;
/// A residual up to this multiple of eps times the terms of F (`terms`, `cancelled`) is taken for rounding.
const ROUNDING: f64 = 10.0;
/// A step shorter than the first joint move that reduces |F|^2 by this part in the linear model leads on: x is no minimum yet.
const LARGE: f64 = 0.1;

/// What the moves of `look` showed.
#[derive(Clone, Copy, PartialEq)]
enum Look {
    Rises,
    Falls,
    /// |F| stayed the same.
    Same,
    /// No move was possible: bounds, or F not finite.
    Blocked,
}

/// The local-minimum test (SPEC.md): t <= tol_g, and |F| itself rises where J^T F small does not say that it does. That is along single
/// variables in doubt, along the steps to which the linear model gives a reduction, and on both sides along a direction that J maps to nearly 0.
/// Then `bends_up` looks at the second-order part of |F|^2, which J alone does not show.
pub(crate) fn minimum(c: &mut Ctx, j: &Jac, g: &Gradient) -> Result<bool, Halt> {
    if !(g.test <= c.o.tol_g) || c.cur.res <= ROUNDING * terms(c, j) {
        return Ok(false);
    }
    let n = c.n;
    // variables that cannot move or that a bound holds take no part
    let fixed: Vec<bool> = (0..n).map(|i| c.lower[i] == c.upper[i] || g.held.contains(&i)).collect();
    for &(i, side) in g.doubt.iter().filter(|d| !fixed[d.0]) {
        let mut d = vec![0.0; n];
        d[i] = if side == 0.0 { 1.0 } else { side };
        let ok = if side == 0.0 { valley(c, &d, &PROBES)? } else { look(c, &d, &PROBES)? == Look::Rises };
        if !ok {
            return Ok(false);
        }
    }
    let mut free = Cow::Borrowed(j);
    if fixed.contains(&true) {
        let a = free.to_mut();
        (0..n).filter(|&i| fixed[i]).for_each(|i| a.column_mut(i).fill(0.0));
    }
    let mu = MU_FIRST * (n as f64 * f64::EPSILON).sqrt();
    let weight = weights(&free.col_norms());
    let u: Vec<f64> = c.cur.fs.iter().map(|v| v / c.cur.norm).collect();
    let root: Vec<f64> = weight.iter().map(|v| v * mu.sqrt()).collect();
    let plain = free.factor(None, c.cancel)?.solve(&u);
    let stacked = free.factor(Some(&root), c.cancel)?;
    for s in [plain, stacked.solve(&u)].into_iter().flatten() {
        // a variable at a bound does not move outwards
        let out = |i: usize, d: f64| (c.cur.x[i] <= c.lower[i] && d < 0.0) || (c.cur.x[i] >= c.upper[i] && d > 0.0);
        let d: Vec<f64> = s.iter().enumerate().map(|(i, v)| if out(i, -v) { 0.0 } else { -v }).collect();
        if d.iter().all(|v| *v == 0.0) {
            continue;
        }
        let v = free.mul(&d);
        let l = norm2(&v);
        let b = v.iter().zip(&u).map(|(a, u)| a / l * u).sum::<f64>();
        // beside a zero with a singular J the first move is already past the zero
        let long = d.iter().zip(&c.cur.x).zip(&c.typx).fold(0.0f64, |m, ((d, x), t)| m.max(d.abs() * c.cur.norm / (x / t).abs().max(1.0)));
        if long < JOINT_PROBES[0] && b * b > LARGE {
            return Ok(false);
        }
        // as for one variable: the model reduces |F|^2 by the part b^2 along d
        if b * b > c.o.tol_g && look(c, &d, &JOINT_PROBES)? != Look::Rises {
            return Ok(false);
        }
    }
    // w minus its regularised projection on the row space of J is what J maps to nearly 0; w has no special direction
    let mut d: Vec<f64> = (0..n).map(|i| if fixed[i] { 0.0 } else { (0.5 + (i as f64 * GOLDEN).fract()) / weight[i] }).collect();
    // each time a part with the singular value s (relative to the column norms) is multiplied by mu / (s^2 + mu)
    for _ in 0..3 {
        let Some(p) = stacked.solve(&free.mul(&d)) else { return Ok(false) };
        d.iter_mut().zip(&p).for_each(|(d, p)| *d -= p);
    }
    let size = norm2(&d.iter().zip(&weight).map(|(a, b)| a * b).collect::<Vec<_>>());
    if size > 0.0 && norm2(&free.mul(&d)) <= c.o.tol_g.max(mu).sqrt() * size && !valley(c, &d, &JOINT_PROBES)? {
        return Ok(false);
    }
    Ok(bends_up(c, g, &fixed)? && !cancelled(c)?)
}

/// eps max_i sum_j |Js_ij| |x_j| / typx_j: the change of F by the last digits of x.
fn terms(c: &Ctx, j: &Jac) -> f64 {
    let x: Vec<f64> = c.cur.x.iter().zip(&c.typx).map(|(x, t)| f64::EPSILON * (x / t).abs()).collect();
    let mut size = j.clone();
    (0..c.n).for_each(|k| size.column_mut(k).iter_mut().for_each(|v| *v = v.abs()));
    size.mul(&x).iter().fold(0.0, |m, v| m.max(*v))
}

/// |F(x)| is at the level of the rounding of its terms, whose size is that of F one length max(|x_j|, typx_j) away, the smaller one of
/// both sides. J does not show them where it is nearly 0 itself, as at a zero of higher order.
fn cancelled(c: &mut Ctx) -> Result<bool, Halt> {
    let mut size = f64::INFINITY;
    for side in [1.0, -1.0] {
        let mut x: Vec<f64> = c.cur.x.iter().zip(&c.typx).map(|(x, t)| x + side * x.abs().max(*t)).collect();
        c.project(&mut x);
        size = size.min(c.eval(x)?.map_or(f64::INFINITY, |q| q.res));
    }
    Ok(size.is_finite() && c.cur.res <= ROUNDING * f64::EPSILON * size)
}

/// Up to this number of free variables the whole second-order part of |F|^2 is formed (at most n (n + 1) evaluations).
const WHOLE_MAX: usize = 20;
/// Its eigenvalues up to this part of the largest one are taken for 0 or less.
const FLAT: f64 = 1e-6;

/// The second-order part of |F|^2 / |F(x)|^2 at x (J^T J and the second derivatives of F together) shows no fall: along the single
/// variables, and with at most WHOLE_MAX free ones along all directions. Only a lower |F| that was seen gives false.
fn bends_up(c: &mut Ctx, g: &Gradient, fixed: &[bool]) -> Result<bool, Halt> {
    // the second derivatives of F matter for moves of the size sqrt(|F|)
    let mut probes = PROBES;
    probes[0] *= c.cur.norm.min(1.0).sqrt();
    let mut own = vec![None; c.n];
    let groups = c.column_groups()?;
    for k in 0..groups.as_ref().map_or(c.n, |g| g.1.len()) {
        let set: Vec<usize> = match &groups {
            Some(g) => g.1[k].iter().copied().filter(|&j| !fixed[j]).collect(),
            None => (k..k + 1).filter(|&j| !fixed[j]).collect(),
        };
        if !singles(c, g, set, groups.as_ref().map(|g| &g.0 .0), &probes, &mut own)? {
            return Ok(false);
        }
    }
    if fixed.iter().filter(|f| !**f).count() > WHOLE_MAX {
        return Ok(true);
    }
    // e(d), the mean relative change of |F|^2 at x + d and x - d, is d^T H d. H is formed for moves of the size probes[0], from
    // e(d_j + d_k) = H_jj + 2 H_jk + H_kk
    let size: Vec<f64> = c.cur.x.iter().zip(&c.typx).map(|(x, t)| probes[0] * x.abs().max(*t)).collect();
    // the variables in H, and its rows up to the diagonal
    let (mut vars, mut rows): (Vec<(usize, f64)>, Vec<Vec<f64>>) = (vec![], vec![]);
    'next: for j in 0..c.n {
        let Some((ej, way)) = own[j] else { continue };
        let mut row = Vec::new();
        for (i, &(k, side)) in vars.iter().enumerate() {
            // to the sides that are possible, when a bound leaves only one
            let mut d = vec![0.0; c.n];
            (d[j], d[k]) = (way * size[j], side * size[k]);
            let Some((e, _)) = second_order(c, g, &d, 1.0)? else { continue 'next };
            row.push(0.5 * way * side * (e - ej - rows[i][i]));
        }
        row.push(ej);
        vars.push((j, way));
        rows.push(row);
    }
    // the variables are scaled to the diagonal 1, or by the largest entry where theirs is nearly 0
    let k = vars.len();
    let top = (0..k).fold(0.0f64, |m, i| m.max(rows[i][i]));
    let scale: Vec<f64> = (0..k).map(|i| if rows[i][i] > FLAT * top { rows[i][i] } else { top }.sqrt()).collect();
    let scale: Vec<f64> = scale.iter().map(|v| if *v > 0.0 { *v } else { 1.0 }).collect();
    let h: Vec<f64> = (0..k * k).map(|t| rows[(t / k).max(t % k)][(t / k).min(t % k)] / scale[t / k] / scale[t % k]).collect();
    if !all_finite(&h) {
        return Ok(true);
    }
    let (values, vectors) = eigen(h, k, &mut |w| c.worked(w))?;
    let most = values.iter().fold(0.0f64, |m, v| m.max(*v));
    for (_, v) in values.iter().zip(vectors.chunks_exact(k.max(1))).filter(|(l, _)| **l <= FLAT * most) {
        let v: Vec<f64> = v.iter().zip(&scale).map(|(v, s)| v / s).collect();
        let long = v.iter().fold(0.0f64, |m, v| m.max(v.abs()));
        let mut d = vec![0.0; c.n];
        vars.iter().zip(&v).for_each(|(&(j, _), v)| d[j] = v / long * size[j]);
        for t in probes {
            match second_order(c, g, &d, t / probes[0])? {
                Some((e, least)) if e < -SAME && least < -SAME => return Ok(false),
                Some((e, _)) if e.abs() <= SAME => {}
                _ => break,
            }
        }
    }
    Ok(true)
}

/// The second-order part e of |F|^2 / |F(x)|^2 - 1 for the move t d, and the least change that was seen. It is the mean of the changes at
/// x + t d and x - t d, or the change at the only one that is possible without the part that J shows. `None`: both are impossible.
fn second_order(c: &mut Ctx, g: &Gradient, d: &[f64], t: f64) -> Result<Option<(f64, f64)>, Halt> {
    let linear = (0..c.n).map(|i| 2.0 * g.g[i] * (t * d[i] / c.typx[i])).sum::<f64>() / c.cur.norm;
    let up = moved(c, d, t)?.map(|q| q.iter().sum::<f64>());
    let down = moved(c, d, -t)?.map(|q| q.iter().sum::<f64>());
    Ok(match (up, down) {
        (Some(a), Some(b)) => Some((0.5 * (a + b), a.min(b))),
        (Some(a), None) => Some((a - linear, a)),
        (None, Some(b)) => Some((b + linear, b)),
        (None, None) => None,
    })
}

/// (F_i(x + t d)^2 - F_i(x)^2) / |F(x)|^2 for every i; `None` outside the bounds or where F is not finite.
fn moved(c: &mut Ctx, d: &[f64], t: f64) -> Result<Option<Vec<f64>>, Halt> {
    let x: Vec<f64> = c.cur.x.iter().zip(d).map(|(x, d)| x + t * d).collect();
    if x.iter().zip(&c.lower).zip(&c.upper).any(|((x, l), u)| x < l || x > u) {
        return Ok(None);
    }
    let Some(q) = c.eval(x)? else { return Ok(None) };
    let norm = c.cur.norm;
    let part = |(a, b): (&f64, &f64)| (a / norm - b / norm) * (a / norm + b / norm);
    Ok(Some(q.fs.iter().zip(&c.cur.fs).map(part).collect()))
}

/// False when |F|^2 falls to second order along one of the variables `set`, which share no row of the pattern and are moved together.
/// `own` gets the second-order parts for the first move, and a side to which it is possible.
fn singles(c: &mut Ctx, g: &Gradient, mut set: Vec<usize>, pat: Option<&Pattern>, probes: &[f64], own: &mut [Option<(f64, f64)>]) -> Result<bool, Halt> {
    for (k, &t) in probes.iter().enumerate() {
        if set.is_empty() {
            break;
        }
        let mut sides = Vec::new();
        for side in [1.0, -1.0] {
            let mut d = vec![0.0; c.n];
            for &j in &set {
                let v = side * t * c.cur.x[j].abs().max(c.typx[j]);
                let y = c.cur.x[j] + v;
                d[j] = if y >= c.lower[j] && y <= c.upper[j] { v } else { 0.0 };
            }
            let q = if d.iter().any(|v| *v != 0.0) { moved(c, &d, 1.0)? } else { None };
            sides.push((d, q));
        }
        if set.len() > 1 && sides.iter().any(|(_, q)| q.is_none()) {
            // some variable of the group has no value there: one at a time
            for j in set {
                if !singles(c, g, vec![j], pat, probes, own)? {
                    return Ok(false);
                }
            }
            return Ok(true);
        }
        let mut left = Vec::new();
        for &j in &set {
            // the change of |F|^2 to each side that is possible, and the part that J shows
            let seen: Vec<(f64, f64)> = sides
                .iter()
                .filter(|(d, _)| d[j] != 0.0)
                .filter_map(|(d, q)| {
                    let q = q.as_ref()?;
                    let sum = pat.map_or_else(|| q.iter().sum(), |p| p.rows()[p.range(j)].iter().map(|&i| q[i]).sum());
                    Some((sum, 2.0 * g.g[j] * (d[j] / c.typx[j]) / c.cur.norm))
                })
                .collect();
            let least = seen.iter().fold(f64::INFINITY, |m, s| m.min(s.0));
            let e = match seen[..] {
                [a, b] => 0.5 * (a.0 + b.0),
                [a] => a.0 - a.1,
                _ => continue,
            };
            if k == 0 {
                let up = sides[0].0[j] != 0.0 && sides[0].1.is_some();
                own[j] = Some((e, if up { 1.0 } else { -1.0 }));
            }
            if e < -SAME && least < -SAME {
                return Ok(false);
            }
            if e.abs() <= SAME {
                left.push(j);
            }
        }
        set = left;
    }
    Ok(true)
}

/// |F| rises along d and along -d; one of them may be impossible.
fn valley(c: &mut Ctx, d: &[f64], probes: &[f64]) -> Result<bool, Halt> {
    let mut rises = false;
    for side in [1.0, -1.0] {
        let d: Vec<f64> = d.iter().map(|v| side * v).collect();
        match look(c, &d, probes)? {
            Look::Rises => rises = true,
            Look::Blocked => {}
            Look::Falls | Look::Same => return Ok(false),
        }
    }
    Ok(rises)
}

/// (sqrt(5) - 1) / 2: its multiples modulo 1 are spread evenly.
const GOLDEN: f64 = 0.618033988749895;

/// The first move along d (scaled) that changes |F|. A move by t changes the variable that moves most by t max(|x_i|, typx_i).
fn look(c: &mut Ctx, d: &[f64], probes: &[f64]) -> Result<Look, Halt> {
    let (at, fs, norm) = (c.cur.x.clone(), c.cur.fs.clone(), c.cur.norm);
    let d = c.unscale(d);
    let most = d.iter().zip(&at).zip(&c.typx).fold(0.0f64, |m, ((d, x), t)| m.max(d.abs() / x.abs().max(*t)));
    let mut out = Look::Blocked;
    for &t in probes {
        let mut x: Vec<f64> = at.iter().zip(&d).map(|(x, d)| x + d / most * t).collect();
        c.project(&mut x);
        if x == at {
            continue;
        }
        let Some(q) = c.eval(x)? else { continue };
        // F.F(x+) / |F|^2; the numbers are divided first because of overflow
        let r = q.fs.iter().zip(&fs).map(|(a, b)| (a / norm) * (b / norm)).sum::<f64>();
        if (r - 1.0).abs() > SAME {
            return Ok(if r > 1.0 { Look::Rises } else { Look::Falls });
        }
        out = Look::Same;
    }
    Ok(out)
}

/// Variable i is at a bound and the gradient pushes it outwards.
fn held(c: &Ctx, x: f64, g: f64, i: usize) -> bool {
    (x <= c.lower[i] && g > 0.0) || (x >= c.upper[i] && g < 0.0)
}

/// The known solutions: ln M(x) with M = prod (|x - r|^-p + shift), and its gradient (scaled variables).
fn deflation(c: &Ctx, x: &[f64]) -> (f64, Vec<f64>) {
    let (p, shift) = (c.o.deflation_power, c.o.deflation_shift);
    let (mut lm, mut m) = (0.0, vec![0.0; c.n]);
    for r in &c.o.deflate {
        let d: Vec<f64> = x.iter().zip(r).zip(&c.typx).map(|((a, b), t)| (a - b) / t).collect();
        let e = norm2(&d);
        let q = shift * e.powf(p);
        // ln(e^-p + shift) = ln(1 + shift e^p) - p ln e
        lm += if q.is_finite() { q.ln_1p() - p * e.ln() } else { shift.ln() };
        let w = -p / (1.0 + q) / e;
        m.iter_mut().zip(&d).for_each(|(a, b)| *a += w * (b / e));
    }
    (lm, m)
}

/// |M(x+) F(x+)| / |M(x) F(x)|, never NaN.
fn ratio(c: &Ctx, lm: f64, q: &Point) -> f64 {
    let r = q.norm / c.cur.norm;
    let r = if c.o.deflate.is_empty() { r } else { r * (deflation(c, &q.x).0 - lm).exp() };
    if r.is_nan() {
        f64::INFINITY
    } else {
        r
    }
}

pub(crate) enum Search {
    Taken(Point, f64, f64),
    /// No acceptable step.
    Failed,
}

/// What the trial points of one iteration gave.
#[derive(Clone, Copy, Default)]
pub(crate) struct Seen {
    pub finite: bool,
    pub not_finite: bool,
}

impl Seen {
    pub(crate) fn note(&mut self, q: &Option<Point>) {
        self.finite |= q.is_some();
        self.not_finite |= q.is_none();
    }
    /// The status when no step was acceptable.
    pub(crate) fn status(self, minimum: bool) -> Status {
        if self.not_finite && !self.finite {
            Status::NonFinite
        } else if minimum {
            Status::LocalMinimum
        } else {
            Status::StepTooSmall
        }
    }
}

/// Backtracking along `d` for (|F+| / |F|)^2 / 2 with the slope `slope` (< 0) at 0. Returns the point, the factor and |F+| / |F|.
pub(crate) fn backtrack(c: &mut Ctx, d: &[f64], slope: f64, lm: f64, least: f64, seen: &mut Seen) -> Result<Search, Halt> {
    if !(slope < 0.0) {
        return Ok(Search::Failed);
    }
    let mut lam = 1.0f64;
    // the last finite trial: its factor and the curvature quotient below
    let mut prev: Option<(f64, f64)> = None;
    for _ in 0..60 {
        if lam < least {
            break;
        }
        let x: Vec<f64> = c.cur.x.iter().zip(d).map(|(a, b)| a + lam * b).collect();
        if c.rel_step(&c.cur.x, &x) == 0.0 {
            break;
        }
        let q = c.eval(x)?;
        seen.note(&q);
        let Some(q) = q else {
            lam *= 0.5;
            prev = None;
            continue;
        };
        let r = ratio(c, lm, &q);
        let phi = 0.5 * r * r;
        // the bound can round to 1/2: a step that leaves |F| as it is is none
        if r < 1.0 && phi <= 0.5 + ALPHA * lam * slope {
            return Ok(Search::Taken(q, lam, r));
        }
        // SPEC.md, "The step of the backtracking": the model 1/2 + slope l + c l^2 + e l^3, where c + e l is the line
        // through the curvature quotients of the last two trials (e = 0 after the first one)
        let quotient = (phi - 0.5 - slope * lam) / (lam * lam);
        let e = prev.filter(|_| quotient.is_finite()).map_or(0.0, |(l, k)| (quotient - k) / (lam - l));
        let least_at = model_minimum(-slope, quotient - e * lam, e);
        prev = quotient.is_finite().then_some((lam, quotient));
        lam *= (least_at / lam).max(0.1).min(0.5);
    }
    Ok(Search::Failed)
}

/// The l > 0 where 1/2 - fall l + c l^2 + e l^3 (fall > 0) has its minimum; infinity when it falls for all l > 0.
/// With w = 1/l the stationary points solve fall w^2 - 2 c w - 3 e = 0, and the larger root is the minimum.
fn model_minimum(fall: f64, c: f64, e: f64) -> f64 {
    let w = (c + (c * c + 3.0 * e * fall).sqrt()) / fall;
    if w > 0.0 {
        1.0 / w
    } else {
        f64::INFINITY
    }
}

/// The step that minimises |J s + F|^2 + mu |D s|^2 (scaled), D the column norms of J.
pub(crate) fn levenberg(c: &mut Ctx, j: &Jac, mu: f64) -> Result<Option<Vec<f64>>, Halt> {
    let d = weights(&j.col_norms());
    let d: Vec<f64> = d.iter().map(|v| v * mu.sqrt()).collect();
    let q = j.factor(Some(&d), c.cancel)?;
    let minus: Vec<f64> = c.cur.fs.iter().map(|v| -v).collect();
    Ok(q.solve(&minus))
}

/// Column norms with zeros replaced by the largest one (1 if all are zero).
fn weights(d: &[f64]) -> Vec<f64> {
    let top = d.iter().fold(0.0f64, |m, v| m.max(*v));
    let top = if top > 0.0 { top } else { 1.0 };
    d.iter().map(|v| if *v > 0.0 { *v } else { top }).collect()
}

pub(crate) struct Attempt {
    pub result: Result<(Point, StepKind, f64, f64), Status>,
    /// The factorisation of J, when it is not singular.
    pub factor: Option<Factor>,
}

/// One step from the current point with a new Jacobian: Newton, then Levenberg steps.
pub(crate) fn attempt(c: &mut Ctx, j: &Jac, poor: bool) -> Result<Attempt, Halt> {
    let g = gradient(c, j);
    let q = j.factor(None, c.cancel)?;
    let cond = q.condition(c.n, j.norm1());
    c.condition = Some(cond);
    let newton = if singular(cond, c.n) { None } else { q.solve(&c.cur.fs) };
    c.error_estimate = newton.as_ref().map(|s| c.unscale(s).iter().fold(0.0, |m, v| v.abs().max(m)));
    let factor = newton.is_some().then_some(q);
    let (lm, m) = if c.o.deflate.is_empty() { (0.0, Vec::new()) } else { deflation(c, &c.cur.x) };
    let ask = c.o.deflate.is_empty() && (g.test == 0.0 || poor);
    if ask && minimum(c, j, &g)? {
        return Ok(Attempt { result: Err(Status::LocalMinimum), factor });
    }
    let mut seen = Seen::default();
    // near points where J is singular the factors of the line search can tend to 0 without a minimum
    if let Some(mut s) = newton.filter(|_| !poor) {
        s.iter_mut().for_each(|v| *v = -*v);
        // Newton's direction for M F is a multiple of the one for F
        let t = if m.is_empty() { 1.0 } else { 1.0 / (1.0 - dot(&m, &s)) };
        let d: Vec<f64> = c.unscale(&s).iter().map(|v| v * t).collect();
        match backtrack(c, &d, -1.0, lm, LAMBDA_MIN, &mut seen)? {
            Search::Taken(p, lam, r) => return Ok(Attempt { result: Ok((p, StepKind::Newton, lam, r)), factor }),
            Search::Failed => {}
        }
    }
    let u: Vec<f64> = c.cur.fs.iter().map(|v| v / c.cur.norm).collect();
    let first = MU_FIRST * (c.n as f64 * f64::EPSILON).sqrt();
    let mut tried = Vec::new();
    for mu in std::iter::once(first).chain(MU_RETRY) {
        let Some(s) = levenberg(c, j, mu)? else { continue };
        let mut slope = dot(&g.g, &s) / c.cur.norm;
        let mut d = c.unscale(&s);
        if !m.is_empty() {
            slope += dot(&m, &s);
            if slope > 0.0 {
                slope = -slope;
                d.iter_mut().for_each(|v| *v = -*v);
            }
        }
        let x: Vec<f64> = c.cur.x.iter().zip(&d).map(|(a, b)| a + b).collect();
        if c.rel_step(&c.cur.x, &x) > 0.0 {
            let q = c.eval(x)?;
            seen.note(&q);
            if let Some(q) = q {
                // a tenth of the reduction the linear model promises
                let r = ratio(c, lm, &q);
                let fit: Vec<f64> = j.mul(&s).iter().zip(&u).map(|(a, b)| a / c.cur.norm + b).collect();
                let model = norm2(&fit);
                if model < 1.0 && slope < 0.0 && 1.0 - r * r >= 0.1 * (1.0 - model) * (1.0 + model) {
                    return Ok(Attempt { result: Ok((q, StepKind::Perturbed, 1.0, r)), factor });
                }
            }
        }
        tried.push((d, slope));
    }
    // before giving up: shorter steps along all of them, from the last one (the gradient, nearly) to the first (Newton's, nearly)
    for (d, slope) in tried.iter().rev() {
        if let Search::Taken(p, lam, r) = backtrack(c, d, *slope, lm, 0.0, &mut seen)? {
            return Ok(Attempt { result: Ok((p, StepKind::Perturbed, lam, r)), factor });
        }
    }
    let status = seen.status(c.o.deflate.is_empty() && !ask && minimum(c, j, &g)?);
    Ok(Attempt { result: Err(status), factor })
}

impl Ctx<'_> {
    /// Converged: a small residual. With deflation |F| min(M, 1000) must be small as well, and |F| M within 1e-5 of a known
    /// solution. A multiple zero can still pass this again (SPEC.md).
    pub(crate) fn converged(&self) -> bool {
        self.cur.res <= self.o.tol_f
            && (self.o.deflate.is_empty() || {
                let near = self.o.deflate.iter().any(|r| self.rel_step(r, &self.cur.x) <= 1e-5);
                let m = deflation(self, &self.cur.x).0;
                let m = if near { m } else { m.min(1e3f64.ln()) };
                self.cur.res.ln() + m.max(0.0) <= self.o.tol_f.ln()
            })
    }
}

pub(crate) fn line_search(c: &mut Ctx) -> Result<Status, Halt> {
    if !c.started() {
        return Ok(Status::NonFinite);
    }
    let mut poor = false;
    loop {
        if c.converged() {
            return Ok(Status::Converged);
        }
        if c.iterations >= c.o.max_iter {
            return Ok(Status::IterationLimit);
        }
        let at = c.cur.clone();
        let Some(j) = c.jac(&at)? else { return Ok(Status::NonFinite) };
        match attempt(c, &j, poor)?.result {
            Err(s) => return Ok(s),
            Ok((p, kind, lam, r)) => {
                poor = r > POOR;
                if c.accept(p, kind, lam) && !c.converged() {
                    return Ok(Status::StepTooSmall);
                }
            }
        }
    }
}

/// Powell's dogleg. Steps are measured by |D s| (scaled variables).
pub(crate) fn dogleg(c: &mut Ctx) -> Result<Status, Halt> {
    if !c.started() {
        return Ok(Status::NonFinite);
    }
    let mut big: Vec<f64> = vec![0.0; c.n];
    let mut radius: Option<f64> = None;
    let mut poor = false;
    loop {
        if c.converged() {
            return Ok(Status::Converged);
        }
        if c.iterations >= c.o.max_iter {
            return Ok(Status::IterationLimit);
        }
        let at = c.cur.clone();
        let Some(j) = c.jac(&at)? else { return Ok(Status::NonFinite) };
        let g = gradient(c, &j);
        let q = j.factor(None, c.cancel)?;
        let cond = q.condition(c.n, j.norm1());
        c.condition = Some(cond);
        let newton = if singular(cond, c.n) { None } else { q.solve(&at.fs) };
        c.error_estimate = newton.as_ref().map(|s| c.unscale(s).iter().fold(0.0, |m, v| v.abs().max(m)));
        let ask = g.test == 0.0 || poor;
        if ask && minimum(c, &j, &g)? {
            return Ok(Status::LocalMinimum);
        }
        big.iter_mut().zip(j.col_norms()).for_each(|(b, v)| *b = b.max(v));
        let d = if c.o.auto_scale { weights(&big) } else { vec![1.0; c.n] };
        let len = |s: &[f64]| norm2(&s.iter().zip(&d).map(|(a, b)| a * b).collect::<Vec<_>>());
        let mut delta = match radius {
            Some(r) => r,
            None => {
                let l = len(&at.x.iter().zip(&c.typx).map(|(a, t)| a / t).collect::<Vec<_>>());
                (c.o.trust_factor * if l > 0.0 && l.is_finite() { l } else { 1.0 }).min(f64::MAX)
            }
        };
        let far = match newton {
            Some(s) => s.iter().map(|v| -v).collect(),
            None => {
                let mu = MU_FIRST * (c.n as f64 * f64::EPSILON).sqrt();
                levenberg(c, &j, mu)?.unwrap_or_else(|| vec![0.0; c.n])
            }
        };
        // the gradient ray in the norm |D s| and the minimiser of the model on it; D may be so large that D^-2 g
        // underflows, so the ray is a multiple of it, with E = D / max D in the place of D, and |E ray| = 1
        let most = d.iter().fold(0.0f64, |m, v| m.max(*v));
        let e: Vec<f64> = d.iter().map(|v| v / most).collect();
        let mut ray: Vec<f64> = g.g.iter().zip(&e).map(|(g, e)| -(g / e) / e).collect();
        let er = norm2(&ray.iter().zip(&e).map(|(a, b)| a * b).collect::<Vec<_>>());
        ray.iter_mut().for_each(|v| *v /= er);
        let jr = norm2(&j.mul(&ray));
        let top = at.norm * (er / jr) / jr;
        let u: Vec<f64> = at.fs.iter().map(|v| v / at.norm).collect();
        let model = |s: &[f64]| {
            let v: Vec<f64> = j.mul(s).iter().zip(&u).map(|(a, b)| a / at.norm + b).collect();
            norm2(&v)
        };
        let mut seen = Seen::default();
        let taken = loop {
            let lf = len(&far);
            // also when `top` is NaN or infinite
            let t = top.min(delta / most);
            let gradient: Vec<f64> = ray.iter().map(|v| v * t).collect();
            let lg = len(&gradient);
            let mut s = if lf <= delta {
                far.clone()
            } else if lg >= delta * (1.0 - 1e-15) {
                gradient.clone()
            } else {
                // |D (gradient + b (far - gradient))| = delta
                let v: Vec<f64> = far.iter().zip(&gradient).map(|(a, b)| a - b).collect();
                let w = |a: &[f64], b: &[f64]| (0..c.n).map(|i| (d[i] * a[i] / delta) * (d[i] * b[i] / delta)).sum::<f64>();
                let (vv, gv, room) = (w(&v, &v), w(&gradient, &v), 1.0 - (lg / delta) * (lg / delta));
                let root = (gv * gv + vv * room).sqrt();
                // gv >= 0 up to rounding (SPEC.md)
                let b = room / (gv.max(0.0) + root);
                gradient.iter().zip(&v).map(|(a, v)| a + b * v).collect()
            };
            let mut m = model(&s);
            let mg = model(&gradient);
            if mg < m || m.is_nan() {
                (s, m) = (gradient, mg);
            }
            let x: Vec<f64> = at.x.iter().zip(c.unscale(&s)).map(|(a, b)| a + b).collect();
            // the length itself can overflow; the radius does not
            let (ls, rel) = (len(&s), c.rel_step(&at.x, &x));
            let ls = if ls == f64::INFINITY { delta } else { ls };
            if !(m < 1.0) {
                // the model sees no reduction any more: not a matter of the domain of F
                seen.not_finite = false;
                break None;
            }
            if rel == 0.0 {
                break None;
            }
            let pred = (1.0 - m) * (1.0 + m);
            let q = c.eval(x)?;
            seen.note(&q);
            let r = q.as_ref().map_or(f64::INFINITY, |q| q.norm / at.norm);
            let ared = (1.0 - r) * (1.0 + r);
            let rho = ared / pred;
            if rho > 0.75 {
                delta = delta.max(2.0 * ls).min(f64::MAX);
            } else if !(rho >= 0.25) {
                delta = if q.is_some() && rho > -10.0 { 0.5 * ls } else { 0.1 * ls };
            }
            if let (Some(q), true) = (q, rho >= ALPHA) {
                break Some((q, r));
            }
            if rel <= c.o.tol_x || !(delta > 0.0) {
                break None;
            }
        };
        radius = Some(delta);
        let Some((q, r)) = taken else {
            let minimum = !ask && minimum(c, &j, &g)?;
            return Ok(seen.status(minimum));
        };
        poor = r > POOR;
        if c.accept(q, StepKind::Dogleg, delta) && !c.converged() {
            return Ok(Status::StepTooSmall);
        }
    }
}

/// Newton with bounds: the projected Newton step, the reduced Newton step, the projected gradient.
pub(crate) fn bounded(c: &mut Ctx) -> Result<Status, Halt> {
    if !c.started() {
        return Ok(Status::NonFinite);
    }
    let mut poor = false;
    loop {
        let at = c.cur.clone();
        if at.res <= c.o.tol_f {
            return Ok(Status::Converged);
        }
        if c.iterations >= c.o.max_iter {
            return Ok(Status::IterationLimit);
        }
        let Some(j) = c.jac(&at)? else { return Ok(Status::NonFinite) };
        let g = gradient(c, &j);
        let q = j.factor(None, c.cancel)?;
        let cond = q.condition(c.n, j.norm1());
        c.condition = Some(cond);
        let newton = if singular(cond, c.n) { None } else { q.solve(&at.fs) };
        c.error_estimate = newton.as_ref().map(|s| c.unscale(s).iter().fold(0.0, |m, v| v.abs().max(m)));
        let ask = g.test == 0.0 || poor;
        if ask && minimum(c, &j, &g)? {
            return Ok(Status::LocalMinimum);
        }
        let mut seen = Seen::default();
        let mut taken = None;
        if let Some(s) = newton {
            let mut x: Vec<f64> = at.x.iter().zip(c.unscale(&s)).map(|(a, b)| a - b).collect();
            c.project(&mut x);
            if c.rel_step(&at.x, &x) > 0.0 {
                let q = c.eval(x)?;
                seen.note(&q);
                if let Some(q) = q {
                    if q.norm <= 0.9 * at.norm {
                        taken = Some((q, StepKind::Projected, 1.0));
                    }
                }
            }
        }
        if taken.is_none() {
            // variables at a bound that the gradient pushes against stay there
            let mut free = j.clone();
            (0..c.n).filter(|&i| held(c, at.x[i], g.g[i], i)).for_each(|i| free.column_mut(i).fill(0.0));
            let mu = MU_FIRST * (c.n as f64 * f64::EPSILON).sqrt();
            if let Some(s) = levenberg(c, &free, mu)? {
                taken = path(c, &g.g, &s, 1.0, 12, &mut seen)?.map(|(q, t)| (q, StepKind::Reduced, t));
            }
        }
        if taken.is_none() {
            let s: Vec<f64> = g.g.iter().map(|v| -v * at.norm).collect();
            let (ls, lj) = (norm2(&s), norm2(&j.mul(&s)));
            let t = (ls / lj) * (ls / lj);
            let t = if t.is_finite() && t > 0.0 { t } else { 1.0 };
            taken = path(c, &g.g, &s, t, 80, &mut seen)?.map(|(q, t)| (q, StepKind::Gradient, t));
        }
        let Some((q, kind, t)) = taken else {
            let minimum = !ask && minimum(c, &j, &g)?;
            return Ok(seen.status(minimum));
        };
        poor = q.norm > POOR * at.norm;
        if c.accept(q, kind, t) && c.cur.res > c.o.tol_f {
            return Ok(Status::StepTooSmall);
        }
    }
}

/// Armijo's test on the projected path x(t) = P(x + t s): |F(x(t))|^2 / 2 <= |F|^2 / 2 + 1e-4 g.(x(t) - x), halving t.
fn path(
    c: &mut Ctx,
    g: &[f64],
    s: &[f64],
    first: f64,
    tries: usize,
    seen: &mut Seen,
) -> Result<Option<(Point, f64)>, Halt> {
    let d = c.unscale(s);
    let mut t = first;
    for _ in 0..tries {
        let mut x: Vec<f64> = c.cur.x.iter().zip(&d).map(|(a, b)| a + t * b).collect();
        c.project(&mut x);
        if c.rel_step(&c.cur.x, &x) == 0.0 {
            break;
        }
        // g is the gradient divided by |F|
        let slope: f64 = (0..c.n).map(|i| g[i] * ((x[i] - c.cur.x[i]) / c.typx[i])).sum::<f64>() / c.cur.norm;
        if slope < 0.0 {
            let q = c.eval(x)?;
            seen.note(&q);
            if let Some(q) = q {
                let r = q.norm / c.cur.norm;
                if r < 1.0 && 0.5 * r * r <= 0.5 + ALPHA * slope {
                    return Ok(Some((q, t)));
                }
            }
        }
        t *= 0.5;
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{from_fn, Options};

    #[test]
    fn second_order_parts() {
        // F = 1 + x / 5 - 3 x^2 with typx = 4 at x = 0: |F|^2 = 1 + 0.4 x - 5.96 x^2 - 1.2 x^3 + 9 x^4. A move t is x = 4 t.
        // At t = 1e-3: x = 0.004, |F|^2 - 1 = +-0.0016 - 9.536e-5 -+ 7.68e-8 + 2.304e-9
        let both = -9.536e-5 + 2.304e-9;
        // (bounds, second-order part, least change, its side)
        let cases = [
            ((-9.0, 9.0), both, both - 0.0016 + 7.68e-8, 1.0),
            ((0.0, 9.0), both - 7.68e-8, both + 0.0016 - 7.68e-8, 1.0),
            ((-9.0, 0.0), both + 7.68e-8, both - 0.0016 + 7.68e-8, -1.0),
        ];
        for ((low, high), e, least, way) in cases {
            let mut p = from_fn(|x: &[f64], f: &mut [f64]| f[0] = 1.0 + x[0] / 5.0 - 3.0 * x[0] * x[0]);
            let o = Options { typx: vec![4.0], lower: vec![low], upper: vec![high], ..Options::default() };
            let mut never = || false;
            let mut c = Ctx::new(&mut p, &[0.0], &o, &mut never).unwrap();
            c.start(&[0.0]).unwrap();
            // J = 1 / 5 in x, 4 / 5 in x / typx
            let g = gradient(&c, &Jac::Dense { n: 1, a: vec![0.8] });
            let near = |a: f64, b: f64| (a - b).abs() < 1e-14;
            let r = second_order(&mut c, &g, &[4.0], 1e-3).unwrap().unwrap();
            assert!(near(r.0, e) && near(r.1, least), "{low} {high} {r:?}");
            let mut own = vec![None];
            singles(&mut c, &g, vec![0], None, &[1e-3], &mut own).unwrap();
            let r = own[0].unwrap();
            assert!(near(r.0, e) && r.1 == way, "{low} {high} {r:?}");
        }
    }
}
