//! Newton's method, the residual, the mesh, and the driver.

use crate::guess::{hermite, Counters, Guess, Solution, Status};
use crate::linalg::{ask, Stop};
use crate::problem::{Bvp, Error, IntervalNorm, Options, Weight};
use crate::system::{store, typical, Bad, Failed, Mesh, Model, Singular, State};

const EPS: f64 = f64::EPSILON;
/// Weights of the 5-point Lobatto rule for a mean over the interval: midpoint, and m +- (h/2) sqrt(3/7).
const MID: f64 = 16.0 / 45.0;
const SIDE: f64 = 49.0 / 180.0;
const MAX_JACOBIANS: usize = 12;
const BOLD_JACOBIANS: usize = 4;
const MAX_NEWTON: usize = 40;

struct Tol {
    rtol: f64,
    bc: f64,
    /// atol/rtol by component (Weight::Max).
    floor: Vec<f64>,
    opts: Options,
}

impl Tol {
    /// Sum over the components of (r/weight)^2.
    fn sum(&self, r: &[f64], f: &[f64]) -> f64 {
        let size = |j: usize| {
            if self.opts.complex_pairs {
                f[j & !1].hypot(f[j | 1])
            } else {
                f[j].abs()
            }
        };
        let mut s = 0.0;
        for (j, r) in r.iter().enumerate() {
            let w = match self.opts.weight {
                Weight::Max => size(j).max(typical(&self.floor, j)),
                Weight::OnePlus => 1.0 + size(j),
            };
            s += (r / w) * (r / w);
        }
        // a NaN counts as infinitely bad
        if s.is_nan() {
            f64::INFINITY
        } else {
            s
        }
    }
    /// The largest boundary residual, of complex conditions the largest modulus.
    fn boundary(&self, g: &[f64]) -> f64 {
        if !self.opts.complex_pairs {
            return max_abs(g);
        }
        max_abs(&g.chunks(2).map(|c| c.iter().fold(0.0, |a: f64, b| a.hypot(*b))).collect::<Vec<_>>())
    }
    fn norm(&self, mean: f64, h: f64) -> f64 {
        match self.opts.norm {
            IntervalNorm::L2 => mean.sqrt() * h.abs().sqrt(),
            IntervalNorm::Rms => mean.sqrt(),
        }
    }
    /// Order of the norm in h, for predictions.
    fn order(&self) -> f64 {
        match self.opts.norm {
            IntervalNorm::L2 => 3.5,
            IntervalNorm::Rms => 3.0,
        }
    }
    /// The midpoint's part of every interval's sum: the defect of Newton's method.
    fn middle(&self, mesh: &Mesh, s: &State, q: usize) -> f64 {
        let n = s.fm.len() / mesh.iv.len();
        let h = mesh.h(mesh.iv[q].0);
        let r: Vec<f64> = s.phi[q * n..(q + 1) * n].iter().map(|t| 1.5 * t / h).collect();
        MID * self.sum(&r, &s.fm[q * n..(q + 1) * n])
    }
    /// Largest defect of the discrete equations relative to the weights, over the intervals. A mean, never multiplied
    /// by sqrt(h), whatever the norm of the residual: SPEC.md, "Newton's stopping test".
    fn defect(&self, mesh: &Mesh, s: &State) -> f64 {
        (0..mesh.iv.len()).fold(0.0f64, |a, q| a.max(self.middle(mesh, s, q).sqrt()))
    }
}

/// Sizes of the unknowns at an iterate: the largest |y_j| over the nodes, and |p_j|.
struct Sizes {
    y: Vec<f64>,
    p: Vec<f64>,
    ty: Vec<f64>,
    tp: Vec<f64>,
}

impl Sizes {
    fn new(s: &State, n: usize, o: &Options) -> Sizes {
        Sizes {
            y: by_component(&s.y, n),
            p: s.p.iter().map(|t| t.abs()).collect(),
            ty: (0..n).map(|j| typical(&o.typical_y, j)).collect(),
            tp: (0..s.p.len()).map(|j| typical(&o.typical_p, j)).collect(),
        }
    }
    /// (step, size, typical size) of every component of y and of p.
    fn with<'a>(&'a self, step: &Step) -> impl Iterator<Item = (f64, f64, f64)> + 'a {
        let all: Vec<f64> = by_component(&step.0, self.y.len()).into_iter().chain(step.1.iter().map(|t| t.abs())).collect();
        all.into_iter().zip(self.y.iter().chain(&self.p)).zip(self.ty.iter().chain(&self.tp)).map(|((d, v), t)| (d, *v, *t))
    }
    /// Whether the step is below rtol/20 in every component, or below the rounding errors of the largest.
    fn small(&self, step: &Step, rtol: f64) -> bool {
        let top = max_abs(&self.y).max(max_abs(&self.p));
        self.with(step).all(|(d, v, t)| d <= (0.05 * rtol * v).max(1e3 * EPS * top.max(t)))
    }
    /// Whether every component of the step is below c eps times the component's own size.
    fn tiny(&self, step: &Step, c: f64) -> bool {
        self.with(step).all(|(d, v, t)| d <= c * EPS * v.max(t))
    }
    /// Euclidean norm of the step in units of the sizes, without needless overflow.
    fn norm(&self, step: &Step) -> f64 {
        let w: Vec<f64> = self.y.iter().zip(&self.ty).chain(self.p.iter().zip(&self.tp)).map(|(v, t)| v.max(*t)).collect();
        let (wy, wp) = w.split_at(self.y.len());
        let r: Vec<f64> = step.0.chunks_exact(wy.len()).flat_map(|c| c.iter().zip(wy)).chain(step.1.iter().zip(wp)).map(|(d, w)| d / w).collect();
        let top = max_abs(&r);
        if top == 0.0 || !top.is_finite() {
            return top;
        }
        top * r.iter().map(|t| (t / top) * (t / top)).sum::<f64>().sqrt()
    }
}

type Step = (Vec<f64>, Vec<f64>);

fn by_component(v: &[f64], n: usize) -> Vec<f64> {
    (0..n).map(|j| v.iter().skip(j).step_by(n).fold(0.0f64, |a, b| if b.is_nan() { f64::INFINITY } else { a.max(b.abs()) })).collect()
}

fn max_abs(v: &[f64]) -> f64 {
    v.iter().fold(0.0, |a, b| if b.is_nan() { f64::INFINITY } else { a.max(b.abs()) })
}

#[derive(Clone, Copy, PartialEq)]
enum End {
    /// The discrete equations are solved: small defect, small boundary residual, small next step.
    Solved,
    /// The step is at rounding level. This says nothing about the equations if the Jacobian is wrong.
    Tiny,
    /// No further decrease, or too many steps.
    Stuck,
    Singular,
    NonFinite,
}

/// Damped Newton on one mesh; the last accepted iterate is left in `s`. Adapted from `solve_newton` in SciPy 1.18.1,
/// scipy/integrate/_bvp.py (BSD, LICENSE-SCIPY.txt); PROVENANCE.md lists what differs.
/// `bold`: when no trial step passes the test, take the shortest one instead of stopping (SciPy's choice).
fn newton<B: Bvp>(m: &mut Model<'_, B>, mesh: &Mesh, tol: &Tol, s: &mut State, bold: bool) -> Result<End, Error<B::Error>> {
    let solved = |s: &State, sizes: &Sizes, step: &Step| tol.boundary(&s.g) <= tol.bc && sizes.small(step, tol.rtol) && tol.defect(mesh, s) <= 0.05 * tol.rtol;
    let (most, shortest) = if bold { (BOLD_JACOBIANS, 1.0 / 16.0) } else { (MAX_JACOBIANS, 1.0 / 64.0) };
    let mut jacobians = 0;
    let mut factor = None;
    let mut step: Step = (Vec::new(), Vec::new());
    for _ in 0..MAX_NEWTON {
        ask(m.stop)?;
        let fresh = factor.is_none();
        if fresh {
            if jacobians == most {
                return Ok(End::Stuck);
            }
            jacobians += 1;
            factor = match m.factor(mesh, s)? {
                Ok(f) => Some(f),
                Err(Failed::Singular) => return Ok(End::Singular),
                Err(Failed::NonFinite) => return Ok(End::NonFinite),
            };
        }
        let Some(fac) = &factor else { return Ok(End::Stuck) };
        if fresh {
            step = fac.solve(mesh, &s.phi, &s.g, m.stop)?;
            m.count.solves += 1;
        }
        let sizes = Sizes::new(s, m.n, m.opts);
        let cost = sizes.norm(&step);
        if !cost.is_finite() {
            return Ok(End::Singular);
        }
        if solved(s, &sizes, &step) {
            return Ok(End::Solved);
        }
        if sizes.tiny(&step, 4.0) {
            return Ok(End::Tiny);
        }
        let mut lambda = 1.0;
        let mut taken = None;
        let mut last = None;
        while lambda >= shortest {
            let mut y: Vec<f64> = s.y.iter().zip(&step.0).map(|(y, d)| y - lambda * d).collect();
            m.project(&mut y);
            let p = s.p.iter().zip(&step.1).map(|(p, d)| p - lambda * d).collect();
            if let Ok(t) = m.state(mesh, y, p)? {
                let next = fac.solve(mesh, &t.phi, &t.g, m.stop)?;
                m.count.solves += 1;
                let c = sizes.norm(&next);
                if c < (1.0f64 - 0.4 * lambda).sqrt() * cost || (lambda == 1.0 && c <= cost && solved(&t, &sizes, &next)) {
                    taken = Some((t, next, c));
                    break;
                }
                if bold && c.is_finite() {
                    last = Some((t, next, c));
                }
            }
            lambda *= 0.5;
        }
        if taken.is_none() {
            // at rounding level no step decreases the test function
            if fresh && sizes.tiny(&step, 1e3) {
                return Ok(End::Tiny);
            }
            if !fresh {
                factor = None;
                continue;
            }
        }
        let Some((t, next, c)) = taken.or(last) else { return Ok(End::Stuck) };
        *s = t;
        step = next;
        if solved(s, &Sizes::new(s, m.n, m.opts), &step) {
            return Ok(End::Solved);
        }
        if !(lambda == 1.0 && c <= 0.5 * cost) {
            factor = None;
        }
    }
    Ok(End::Stuck)
}

/// The scaled residual of every interval.
fn residuals<B: Bvp>(m: &mut Model<'_, B>, mesh: &Mesh, tol: &Tol, s: &State) -> Result<Vec<f64>, Error<B::Error>> {
    let n = m.n;
    let d = 0.5 * (3.0f64 / 7.0).sqrt();
    let mut out = Vec::with_capacity(mesh.iv.len());
    for r in 0..m.r {
        let span = mesh.span(r);
        let len = span.len();
        let (mut x, mut y, mut yp) = (Vec::with_capacity(2 * len), Vec::with_capacity(2 * len * n), Vec::with_capacity(2 * len * n));
        for q in span.clone() {
            if q % 1024 == 0 {
                ask(m.stop)?;
            }
            let i = mesh.iv[q].0;
            let h = mesh.h(i);
            for t in [0.5 - d, 0.5 + d] {
                x.push(mesh.x[i] + t * h);
                // s and s' at the rounded point, where f is evaluated
                let t = (x[x.len() - 1] - mesh.x[i]) / h;
                for c in 0..n {
                    let (u, v) = (i * n + c, (i + 1) * n + c);
                    let (a, b) = hermite(t, h, s.y[u], s.f[u], s.y[v], s.f[v]);
                    y.push(a);
                    yp.push(b);
                }
            }
        }
        let mut f = vec![0.0; y.len()];
        m.rhs(&x, &y, &s.p, r, &mut f)?;
        for (a, b) in yp.iter_mut().zip(&f) {
            *a -= b;
        }
        for (e, q) in span.enumerate() {
            let side: f64 = (2 * e..2 * e + 2).map(|z| tol.sum(&yp[z * n..(z + 1) * n], &f[z * n..(z + 1) * n])).sum();
            out.push(tol.norm(tol.middle(mesh, s, q) + SIDE * side, mesh.h(mesh.iv[q].0)));
        }
    }
    Ok(out)
}

/// The next mesh with s evaluated on it; None if it needs more than `max` nodes or a new node would coincide
/// with an old one. `res` None halves every interval. The rule for `remove` is derived in SPEC.md, "Mesh".
/// `keep`: the parts of divided intervals are marked, and marked intervals never take part in a removal.
fn refine(mesh: &Mesh, s: &State, n: usize, res: Option<&[f64]>, tol: &Tol, remove: bool, keep: bool, max: usize) -> Option<(Mesh, Vec<f64>)> {
    let r = mesh.cuts.len() - 1;
    // nodes strictly inside the parts of every region, as (interval's first node, place); old nodes have place = x
    let mut cut: Vec<Vec<(usize, f64)>> = Vec::with_capacity(r);
    let mut kept = Vec::with_capacity(mesh.iv.len());
    for region in 0..r {
        let span = mesh.span(region);
        let mut inner: Vec<(usize, f64)> = Vec::new();
        let mut q = span.start;
        while q < span.end {
            let i = mesh.iv[q].0;
            let fits = |q: usize| res.is_some_and(|res| res[q] <= tol.rtol);
            let mut next = q + 1;
            if !fits(q) {
                let parts = match res {
                    Some(res) if !(res[q] < 100.0 * tol.rtol) => 3,
                    _ => 2,
                };
                kept.extend((0..parts).map(|_| keep || mesh.kept[q]));
                inner.extend((1..parts).map(|e| (i, mesh.x[i] + mesh.h(i) * (e as f64 / parts as f64))));
            } else if let (true, false, Some(res)) = (remove, mesh.kept[q], res) {
                while next < span.end && fits(next) && !mesh.kept[next] {
                    next += 1;
                }
                // a run of accepted intervals: its load, and the same load on fewer intervals
                let load = |q: usize| (2.0 * (res[q] / tol.rtol).powf(1.0 / tol.order())).clamp(0.5, 1.0);
                let total: f64 = (q..next).map(load).sum();
                let want = (total - 1e-9).ceil().max(1.0);
                if want < (next - q) as f64 {
                    kept.extend((0..want as usize).map(|_| false));
                    let (mut at, mut before) = (q, 0.0);
                    for e in 1..want as usize {
                        let goal = total * e as f64 / want;
                        while at + 1 < next && before + load(at) < goal {
                            before += load(at);
                            at += 1;
                        }
                        let j = mesh.iv[at].0;
                        inner.push((j, mesh.x[j] + mesh.h(j) * ((goal - before) / load(at)).clamp(0.0, 1.0)));
                    }
                } else {
                    kept.extend((q..next).map(|_| false));
                    inner.extend((q + 1..next).map(|q| (mesh.iv[q].0, mesh.x[mesh.iv[q].0])));
                }
            } else {
                kept.push(mesh.kept[q]);
            }
            if next < span.end {
                inner.push((mesh.iv[next].0, mesh.x[mesh.iv[next].0]));
            }
            q = next;
        }
        cut.push(inner);
    }
    let nodes = 2 * r + cut.iter().map(Vec::len).sum::<usize>();
    if nodes > max {
        return None;
    }
    let (mut x, mut y, mut cuts) = (Vec::with_capacity(nodes), Vec::with_capacity(nodes * n), vec![0]);
    for (region, inner) in cut.iter().enumerate() {
        let (lo, hi) = (mesh.cuts[region], mesh.cuts[region + 1] - 1);
        for &(i, at) in [(lo, mesh.x[lo])].iter().chain(inner).chain(&[(hi, mesh.x[hi])]) {
            x.push(at);
            if at == mesh.x[i] {
                y.extend_from_slice(&s.y[i * n..(i + 1) * n]);
                continue;
            }
            let h = mesh.h(i);
            for c in 0..n {
                let (u, v) = (i * n + c, (i + 1) * n + c);
                y.push(hermite((at - mesh.x[i]) / h, h, s.y[u], s.f[u], s.y[v], s.f[v]).0);
            }
        }
        let up = mesh.x[hi] > mesh.x[lo];
        if x[cuts[region]..].windows(2).any(|w| w[0] == w[1] || (w[1] > w[0]) != up) {
            return None;
        }
        cuts.push(x.len());
    }
    let mut out = Mesh::new(x, cuts);
    out.kept = kept;
    Some((out, y))
}

fn check<E>(guess: &Guess, o: &Options) -> Result<Tol, Error<E>> {
    let (n, k) = (guess.n, guess.p.len());
    let bad = |m| Err(Error::Invalid(m));
    if !(o.rtol > 0.0 && o.rtol.is_finite()) {
        return bad("rtol must be positive and finite");
    }
    if !((o.atol.len() == 1 || o.atol.len() == n) && o.atol.iter().all(|t| *t > 0.0 && t.is_finite())) {
        return bad("atol needs 1 or n positive finite values");
    }
    if o.bc_tol.is_some_and(|t| !(t > 0.0 && t.is_finite())) {
        return bad("bc_tol must be positive and finite");
    }
    if !((o.typical_y.len() == 1 || o.typical_y.len() == n) && (o.typical_p.len() == 1 || o.typical_p.len() == k)) {
        return bad("typical_y needs 1 or n values and typical_p 1 or k");
    }
    if o.typical_y.iter().chain(&o.typical_p).any(|t| !(*t > 0.0 && t.is_finite())) {
        return bad("typical values must be positive and finite");
    }
    if o.complex_pairs && n % 2 == 1 {
        return bad("complex_pairs needs an even number of equations");
    }
    if o.max_meshes == 0 {
        return bad("max_meshes must be at least 1");
    }
    if let Some(s) = &o.singular_term {
        if n.checked_mul(n) != Some(s.len()) || s.iter().any(|t| !(t.abs() < 1e100)) {
            return bad("singular_term needs n x n finite values");
        }
    }
    let rtol = o.rtol.max(100.0 * EPS);
    let floor = o.atol.iter().map(|a| (a / rtol).max(f64::MIN_POSITIVE)).collect();
    Ok(Tol { rtol, bc: o.bc_tol.unwrap_or(rtol), floor, opts: o.clone() })
}

/// The engine's own check: it unwinds when a stop is requested.
fn engine() -> bool {
    sagebrush_interrupt::check();
    false
}

/// What a run carries from one mesh to the next.
#[derive(Debug, Clone)]
pub struct Stage {
    /// The mesh with the values and parameters Newton's method starts from.
    pub guess: Guess,
    /// The intervals that later removals must respect, region after region (SPEC.md, "Mesh"); empty: none.
    pub kept: Vec<bool>,
    /// Meshes on which everything but the boundary conditions was satisfied.
    pub bad_bc: usize,
    /// The work so far; `counters.meshes` is 0 before the first mesh.
    pub counters: Counters,
}

impl Stage {
    /// The first one.
    pub fn new(guess: Guess) -> Stage {
        Stage { guess, kept: Vec::new(), bad_bc: 0, counters: Default::default() }
    }
}

/// Solves the problem from the guess. An `Err` means that there is nothing to return; otherwise look at the status.
pub fn solve<B: Bvp>(problem: &mut B, guess: &Guess, opts: &Options) -> Result<Solution, Error<B::Error>> {
    let mut stage = Stage::new(guess.clone());
    let mut last: Option<Solution> = None;
    loop {
        match advance(problem, stage, opts, &engine) {
            Ok((s, None)) => return Ok(s),
            Ok((s, Some(next))) => {
                last = Some(s);
                stage = next;
            }
            // (the refined mesh has a point where f is not finite: the last values stand)
            Err(Error::NonFinite { x }) => {
                return last.map(|s| Solution { status: Status::NonFinite, ..s }).ok_or(Error::NonFinite { x });
            }
            Err(e) => return Err(e),
        }
    }
}

/// One mesh of [`solve`]: Newton's method on it, the residual, and the next mesh if one is needed; the status of a
/// solution that comes with a next mesh says nothing. If the next call returns `NonFinite`, the solution before stands,
/// with the status `NonFinite`. `stop` is asked in every long loop, and ends the call with `Error::Stopped`.
pub fn advance<B: Bvp>(problem: &mut B, stage: Stage, opts: &Options, stop: Stop) -> Result<(Solution, Option<Stage>), Error<B::Error>> {
    let Stage { guess, kept, mut bad_bc, counters } = stage;
    let tol = check(&guess, opts)?;
    let Guess { n, x, mut y, p, cuts } = guess;
    let (k, r) = (p.len(), cuts.len() - 1);
    store(x.len(), n, k, r).ok_or(Error::TooLarge)?;
    let singular = match &opts.singular_term {
        Some(s) => Some(Singular::new(s, n, stop)?),
        None => None,
    };
    let mut m = Model { user: problem, opts, singular, n, k, r, a: x[0], count: counters, stop };
    let mut mesh = Mesh::new(x, cuts);
    if !kept.is_empty() {
        if kept.len() != mesh.iv.len() {
            return Err(Error::Invalid("kept needs one value per interval"));
        }
        mesh.kept = kept;
    }
    if m.count.meshes == 0 {
        m.project(&mut y);
    }
    let mut s = match m.state(&mesh, y, p)? {
        Ok(s) => s,
        Err(Bad(x)) => return Err(Error::NonFinite { x }),
    };
    m.count.meshes += 1;
    let start = s.clone();
    let mut end = newton(&mut m, &mesh, &tol, &mut s, true)?;
    if matches!(end, End::Stuck | End::Singular | End::NonFinite) {
        // a second try from the same values, that never accepts a worse point
        let mut t = start;
        let again = newton(&mut m, &mesh, &tol, &mut t, false)?;
        if matches!(again, End::Solved | End::Tiny) {
            s = t;
            end = again;
        }
    }
    let res = residuals(&mut m, &mesh, &tol, &s)?;
    let fits = res.iter().all(|t| *t <= tol.rtol);
    let bc_fits = tol.boundary(&s.g) <= tol.bc;
    // a step at rounding level counts only if the equations themselves are satisfied
    let good = end == End::Solved || (end == End::Tiny && bc_fits && tol.defect(&mesh, &s) <= tol.rtol);
    let mut status = match end {
        End::Singular => Some(Status::SingularJacobian),
        End::NonFinite => Some(Status::NonFinite),
        _ if good && fits && bc_fits => Some(Status::Converged),
        _ if m.count.meshes >= opts.max_meshes => Some(Status::IterationLimit),
        _ => None,
    };
    if status.is_none() && fits && !bc_fits {
        bad_bc += 1;
        if end == End::Tiny || bad_bc == 3 {
            status = Some(Status::BoundaryTolerance);
        }
    }
    let mut next = None;
    if status.is_none() {
        let remove = opts.remove_nodes && good && m.count.meshes <= 10;
        match refine(&mesh, &s, n, (!fits).then_some(&res[..]), &tol, remove, good, opts.max_nodes) {
            None => status = Some(Status::MeshLimit),
            Some((t, y)) => {
                store(t.x.len(), n, k, r).ok_or(Error::TooLarge)?;
                let guess = Guess { n, x: t.x, y, p: s.p.clone(), cuts: t.cuts };
                next = Some(Stage { guess, kept: t.kept, bad_bc, counters: m.count });
            }
        }
    }
    let solution = Solution {
        n,
        x: mesh.x,
        y: s.y,
        yp: s.f,
        p: s.p,
        cuts: mesh.cuts,
        residuals: res,
        norm: opts.norm,
        status: status.unwrap_or(Status::IterationLimit),
        max_bc: tol.boundary(&s.g),
        newton_converged: good,
        rtol_used: tol.rtol,
        counters: m.count,
    };
    Ok((solution, next))
}

/// An asymptotic estimate of the error of a solution (not a bound).
#[derive(Debug, Clone)]
pub struct ErrorEstimate {
    /// Estimated y_computed - y_true, n values per node.
    pub y: Vec<f64>,
    pub p: Vec<f64>,
    /// Largest |error|/(1 + |value|) over nodes, components and parameters.
    pub max_relative: f64,
}

/// Whether Newton's result is good enough to be compared: solved, or as well as rounding permits and below rtol/20.
fn usable(end: End, tol: &Tol, rtol: f64, mesh: &Mesh, s: &State) -> bool {
    end == End::Solved || (end == End::Tiny && tol.defect(mesh, s) <= 0.05 * rtol.max(tol.rtol))
}

/// Solves the discrete equations again with every interval halved and compares (Richardson, order 4).
/// Returns None if that solve fails. Uses up to twice the nodes of `sol`, whatever `max_nodes` says.
pub fn estimate_error<B: Bvp>(problem: &mut B, sol: &Solution, opts: &Options) -> Result<Option<ErrorEstimate>, Error<B::Error>> {
    let mut o = opts.clone();
    // the discrete equations are wanted well below the error that is estimated
    o.rtol = (opts.rtol * 1e-3).max(100.0 * EPS);
    o.bc_tol = Some(opts.bc_tol.unwrap_or(opts.rtol) * 1e-3);
    let guess = sol.to_guess();
    let tol = check(&guess, &o)?;
    let (n, k, r) = (sol.n, sol.p.len(), sol.regions());
    store(2 * sol.x.len(), n, k, r).ok_or(Error::TooLarge)?;
    let singular = match &o.singular_term {
        Some(s) => Some(Singular::new(s, n, &engine)?),
        None => None,
    };
    let mut m = Model { user: problem, opts: &o, singular, n, k, r, a: sol.x[0], count: Default::default(), stop: &engine };
    let mesh = Mesh::new(guess.x, guess.cuts);
    let Ok(mut s) = m.state(&mesh, guess.y, guess.p)? else { return Ok(None) };
    let end = newton(&mut m, &mesh, &tol, &mut s, false)?;
    if !usable(end, &tol, opts.rtol, &mesh, &s) {
        return Ok(None);
    }
    let Some((finer, y)) = refine(&mesh, &s, n, None, &tol, false, false, usize::MAX) else { return Ok(None) };
    let Ok(mut t) = m.state(&finer, y, s.p.clone())? else { return Ok(None) };
    let end = newton(&mut m, &finer, &tol, &mut t, false)?;
    if !usable(end, &tol, opts.rtol, &finer, &t) {
        return Ok(None);
    }
    let c = 16.0 / 15.0;
    let mut e = Vec::with_capacity(sol.y.len());
    for i in 0..mesh.x.len() {
        // node i of region r is node 2 i - (first node of r) + shift in the halved mesh
        let r = mesh.cuts.partition_point(|c| *c <= i) - 1;
        let j = finer.cuts[r] + 2 * (i - mesh.cuts[r]);
        for q in 0..n {
            // distance of the returned value from the coarse discrete solution counts as well
            e.push(sol.y[i * n + q] - s.y[i * n + q] + c * (s.y[i * n + q] - t.y[j * n + q]));
        }
    }
    let p: Vec<f64> = (0..k).map(|q| sol.p[q] - s.p[q] + c * (s.p[q] - t.p[q])).collect();
    let rel = |e: &[f64], v: &[f64]| e.iter().zip(v).fold(0.0f64, |a, (e, v)| a.max(e.abs() / (1.0 + v.abs())));
    let max_relative = rel(&e, &sol.y).max(rel(&p, &sol.p));
    Ok(Some(ErrorEstimate { y: e, p, max_relative }))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn lobatto_weights() {
        // moments 0, 2, 4, 6 on [-1, 1] of the 5-point rule, with weight 1/20 at both ends
        let z = 3.0f64 / 7.0;
        for (d, want) in [(0, 1.0), (1, 1.0 / 3.0), (2, 0.2), (3, 1.0 / 7.0)] {
            let mid = if d == 0 { MID } else { 0.0 };
            assert!((0.1 + 2.0 * SIDE * z.powi(d) + mid - want).abs() < 1e-15);
        }
    }
}
