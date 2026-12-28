//! The iteration on the homogeneous self-dual embedding.
//!
//! Outline, starting point, sigma and step: Vandenberghe, "The CVXOPT linear and quadratic cone program solvers",
//! Section 7 (7.1 to 7.4); the KKT matrix with sparse form of large cones, regularisation and refinement: Domahidi,
//! Chu, Boyd, "ECOS", Section IV. Signs are those of SPEC.md, Section 3.

use crate::assess::{assess, Point};
use crate::cone::{add_e, degree, jordan, rank_two, shift, Block, Scaling};
use crate::dd::{each, fdot, norm, worst};
use crate::ldl::{order, Factor, PivotRule, Shape, Symbolic};
use crate::scale::{build, Scaled};
use crate::{room, Cancel, Cone, Csc, Error, Options, Plan, Problem, Size, Solution, Stop, Watch};

/// out += f * M v
fn mul_add(m: &Csc, f: f64, v: &[f64], out: &mut [f64]) {
    for j in 0..m.ncols {
        let x = f * v[j];
        if x != 0.0 {
            for (i, a) in m.col(j) {
                out[i] += a * x;
            }
        }
    }
}

/// out += f * M' v
fn tmul_add(m: &Csc, f: f64, v: &[f64], out: &mut [f64]) {
    for (j, o) in out.iter_mut().enumerate() {
        *o += f * m.col(j).map(|(i, a)| a * v[i]).sum::<f64>();
    }
}

/// K = [0 A' G'; A 0 0; G 0 -W^2], factored as K + diag(REG, -REG, -REG, auxiliary) with K's large cones expanded.
struct Kkt<'a> {
    p: &'a Scaled,
    cancel: Cancel<'a>,
    n: usize,
    np: usize,
    dim: usize,
    vals: Vec<f64>,
    diag: Vec<f64>,
    sign: Vec<i8>,
    /// first entry of `vals` that depends on W
    tail: usize,
    sym: Symbolic,
    fac: Factor,
    tmp: Vec<f64>,
    replaced: usize,
}

/// Refinement converges with the factor REG / (sigma^2 + REG), so singular values far below sqrt(REG) are lost. 1e-9
/// was tried: it repairs that, but redundant rows and large chains of cones then end `Stalled` (RESULTS.md).
const REG: f64 = 1e-7;
/// SPEC.md, Section 3, item 5
pub(crate) const PIVOT: PivotRule = PivotRule { tiny: 1e-13, repl: 1e-7 };

/// The dimension of the expanded K and its entries off the diagonal: those of A and G, with their values, and from `tail` on
/// those of the cones.
struct Pattern {
    dim: usize,
    ent: Vec<(u32, u32)>,
    vals: Vec<f64>,
    tail: usize,
}

impl Pattern {
    fn new(p: &Scaled, cancel: Cancel) -> Result<Pattern, Error> {
        let mut watch = Watch::new(cancel);
        let (n, m) = (p.c.len(), p.h.len());
        let np = n + p.b.len();
        let cones: usize = p.blocks.iter().filter(|b| b.soc).map(|b| b.len).sum();
        let mut ent: Vec<(u32, u32)> = Vec::with_capacity(p.a.values.len() + p.g.values.len() + 2 * cones);
        let mut vals = Vec::with_capacity(ent.capacity());
        for j in 0..n {
            watch.tick(8 * (p.g.colptr[j + 1] - p.g.colptr[j] + p.a.colptr[j + 1] - p.a.colptr[j]) + 1)?;
            for (i, v) in p.a.col(j).filter(|e| e.1 != 0.0) {
                ent.push((j as u32, (n + i) as u32));
                vals.push(v);
            }
            for (i, v) in p.g.col(j).filter(|e| e.1 != 0.0) {
                ent.push((j as u32, (np + i) as u32));
                vals.push(v);
            }
        }
        let tail = ent.len();
        let mut dim = np + m;
        for b in p.blocks.iter().filter(|b| b.soc) {
            let o = np + b.off;
            for i in 0..b.len {
                ent.push(((o + i) as u32, dim as u32));
                ent.push(((o + i) as u32, (dim + 1) as u32));
            }
            dim += 2;
        }
        vals.resize(ent.len(), 0.0);
        Ok(Pattern { dim, ent, vals, tail })
    }
}

impl<'a> Kkt<'a> {
    fn new(p: &'a Scaled, opt: &Options, plan: Option<&Plan>, cancel: Cancel<'a>) -> Result<Kkt<'a>, Error> {
        let (n, np, m) = (p.c.len(), p.c.len() + p.b.len(), p.h.len());
        let Pattern { dim, ent, vals, tail } = Pattern::new(p, cancel)?;
        let shape = match plan {
            Some(plan) => {
                // (a permutation: each index once)
                let mut seen = vec![false; dim];
                let all = plan.order.len() == dim && plan.order.iter().all(|&i| (i as usize) < dim && !std::mem::replace(&mut seen[i as usize], true));
                let shape = all.then(|| Shape::new(dim, &ent, &plan.order, opt.max_factor_entries, cancel)).transpose()?;
                shape.filter(|s| s.size() == plan.size).ok_or(Error::Dimension("the plan of another problem"))?
            }
            None => {
                let shape = Shape::new(dim, &ent, &order(dim, &ent, cancel)?, opt.max_factor_entries, cancel)?;
                room(shape.size().solve_bytes(dim, ent.len()))?;
                shape
            }
        };
        let mut sign = vec![1i8; dim];
        sign[n..np + m].iter_mut().for_each(|s| *s = -1);
        sign[np + m..].iter_mut().step_by(2).for_each(|s| *s = -1);
        let sym = Symbolic::of(shape, &ent, cancel)?;
        drop(ent);
        let fac = Factor::new(&sym, cancel)?;
        Ok(Kkt { p, cancel, n, np, dim, vals, diag: vec![0.0; dim], sign, tail, sym, fac, tmp: Vec::with_capacity(dim), replaced: 0 })
    }

    fn factor(&mut self, sc: &Scaling) -> Result<(), Error> {
        let (n, np) = (self.n, self.np);
        self.diag[..n].iter_mut().for_each(|d| *d = REG);
        self.diag[n..np].iter_mut().for_each(|d| *d = -REG);
        let mut q = self.tail;
        let mut aux = np + self.p.h.len();
        for (k, b) in self.p.blocks.iter().enumerate() {
            let o = np + b.off;
            let w = &sc.w[b.off..b.off + b.len];
            if !b.soc {
                for i in 0..b.len {
                    self.diag[o + i] = -(w[i] * w[i]) - REG;
                }
            } else {
                // -W^2 = -eta^2 (I - v v') - (eta u)(eta u)', one extra pivot -1 for v and one +1 for u
                let e = sc.eta[k];
                self.diag[o..o + b.len].iter_mut().for_each(|d| *d = -e * e - REG);
                let r = rank_two(w);
                for (i, wi) in w.iter().enumerate() {
                    let (v, u) = if i == 0 { (-r.v, r.u) } else { (r.v * (wi * r.inv), r.u * (wi * r.inv)) };
                    self.vals[q] = e * v;
                    self.vals[q + 1] = e * u;
                    q += 2;
                }
                self.diag[aux] = -1.0;
                self.diag[aux + 1] = 1.0;
                aux += 2;
            }
        }
        self.fac.factor(&self.sym, &self.vals, &self.diag, &self.sign, PIVOT, self.cancel)?;
        self.replaced += self.fac.replaced;
        Ok(())
    }

    /// r := rhs - K (x, y, W^-1 t) for v = (x, y, t); `z` receives W^-1 t
    fn residual(&self, sc: &Scaling, rhs: &[f64], v: &[f64], r: &mut [f64], z: &mut Vec<f64>) {
        let (n, np) = (self.n, self.np);
        r.copy_from_slice(rhs);
        let (rx, rest) = r.split_at_mut(n);
        let (ry, rz) = rest.split_at_mut(np - n);
        z.clear();
        z.extend_from_slice(&v[np..]);
        sc.mul(&self.p.blocks, z);
        rz.iter_mut().zip(z.iter()).for_each(|(r, w)| *r += w);
        z.copy_from_slice(&v[np..]);
        sc.div(&self.p.blocks, z);
        tmul_add(&self.p.a, -1.0, &v[n..np], rx);
        tmul_add(&self.p.g, -1.0, z, rx);
        mul_add(&self.p.a, -1.0, &v[..n], ry);
        mul_add(&self.p.g, -1.0, &v[..n], rz);
    }

    /// Solves K (x, y, z) = rhs by the factor and iterative refinement; returns (x, y, W z). A rounding error of W z is
    /// multiplied by W and W^-1 in the residual, one of z by W^2.
    fn solve(&mut self, sc: &Scaling, rhs: &[f64]) -> Result<Vec<f64>, Error> {
        let len = rhs.len();
        let mut v = vec![0.0; len];
        let bn = norm(rhs);
        if bn == 0.0 {
            return Ok(v);
        }
        let mut r = rhs.to_vec();
        let mut z = Vec::with_capacity(len - self.np);
        let mut last = f64::INFINITY;
        let mut full = vec![0.0; self.dim];
        let mut keep = v.clone();
        for _ in 0..40 {
            if (self.cancel)() {
                return Err(Error::Cancelled);
            }
            full.iter_mut().for_each(|x| *x = 0.0);
            full[..len].copy_from_slice(&r);
            self.fac.solve(&self.sym, &mut full, &mut self.tmp, self.cancel)?;
            if (self.cancel)() {
                return Err(Error::Cancelled);
            }
            sc.mul(&self.p.blocks, &mut full[self.np..len]);
            keep.copy_from_slice(&v);
            v.iter_mut().zip(&full).for_each(|(v, d)| *v += d);
            self.residual(sc, rhs, &v, &mut r, &mut z);
            let rn = norm(&r);
            // a correction that does not lower the residual by 5 per cent is dropped: where K is singular, the residual
            // stays and the corrections would pile up along the null space. Asking for a half, with 12 steps, lost
            // the small rows beside an entry of 1e8 in h (tests/large_entry.rs)
            if !(rn <= 0.95 * last) {
                v.copy_from_slice(&keep);
                break;
            }
            if rn <= 1e-15 * bn {
                break;
            }
            last = rn;
        }
        Ok(v)
    }
}

fn times(v: &[f64], d: &[f64]) -> Vec<f64> {
    v.iter().zip(d).map(|(a, b)| a * b).collect()
}

/// An iterate of the embedding, and one direction.
#[derive(Clone)]
struct Iterate {
    x: Vec<f64>,
    y: Vec<f64>,
    z: Vec<f64>,
    s: Vec<f64>,
    tau: f64,
    kappa: f64,
}

struct Data<'a> {
    p: &'a Problem,
    q: &'a Scaled,
    /// 1 + norm of (h, b) and of c, original and scaled
    nh: [f64; 2],
    nc: [f64; 2],
}

/// Errors of one iterate relative to their limits: optimal, primal infeasible, dual infeasible.
type Merits = [f64; 3];

impl Data<'_> {
    fn unscaled(&self, r: &[f64], f: &[f64]) -> f64 {
        norm(&times(r, f))
    }

    /// The largest residual relative to 1 + |own entry of h, b or c|, in the caller's rows and columns.
    fn own(&self, rx: &[f64], ry: &[f64], rz: &[f64], tau: f64) -> f64 {
        let back = |r: &[f64], f: &[f64]| -> Vec<f64> { r.iter().zip(f).map(|(a, b)| a * b / tau).collect() };
        let mut g = back(rz, &self.q.ds);
        crate::scale::rotate_vec(&self.p.cones, &mut g);
        let (a, d) = (back(ry, &self.q.rpb), back(rx, &self.q.rd));
        worst(&[each(&g, self.p.h.iter()), each(&a, self.p.b.iter()), each(&d, self.p.c.iter())])
    }

    #[allow(clippy::too_many_arguments)]
    fn merits(&self, it: &Iterate, rx: &[f64], ry: &[f64], rz: &[f64], cx: f64, by: f64, hz: f64) -> Merits {
        let q = self.q;
        let hyp = |a: f64, b: f64| norm(&[a, b]);
        let mut m = [f64::INFINITY; 3];
        if it.tau > 0.0 {
            let t = it.tau;
            let p = [hyp(self.unscaled(rz, &q.ds), self.unscaled(ry, &q.rpb)) / t / self.nh[0], hyp(norm(rz), norm(ry)) / t / self.nh[1]];
            let d = [self.unscaled(rx, &q.rd) / t / self.nc[0], norm(rx) / t / self.nc[1]];
            // the larger of s'z and |c'x + h'z + b'y|
            let g = worst(&[fdot(&it.s, &it.z) / t / t, (cx + by + hz).abs() / t]);
            let rel = g / (cx.abs() / t).max((by + hz).abs() / t);
            let g = g.max(g * q.obj).min(if rel.is_nan() { f64::INFINITY } else { rel });
            m[0] = worst(&[p[0], p[1], d[0], d[1], self.own(rx, ry, rz, t), g]);
        }
        // rx = -(A'y + G'z + c tau), ry = Ax - b tau, rz = s + Gx - h tau
        if by + hz < 0.0 {
            let t = -(by + hz);
            let r: Vec<f64> = rx.iter().zip(&q.c).map(|(r, c)| r + c * it.tau).collect();
            m[1] = worst(&[norm(&r) / t, self.unscaled(&r, &q.rd) / t / q.obj]);
        }
        if cx < 0.0 {
            let t = -cx;
            let r: Vec<f64> = rz.iter().zip(&q.h).map(|(r, h)| r + h * it.tau).collect();
            let e: Vec<f64> = ry.iter().zip(&q.b).map(|(r, b)| r + b * it.tau).collect();
            m[2] = worst(&[hyp(norm(&r), norm(&e)) / t, hyp(self.unscaled(&r, &q.ds), self.unscaled(&e, &q.rpb)) / t / q.obj]);
        }
        m
    }
}

/// n + m + p + 2 for each cone with a sparse form, and the most entries that K has off the diagonal.
pub(crate) fn dimensions(p: &Problem) -> (usize, usize) {
    let (mut cone_rows, mut aux) = (0, 0);
    for k in p.cones.iter().filter(|k| !matches!(k, Cone::NonNeg(_)) && k.dim() > 1) {
        cone_rows += k.dim();
        aux += 2;
    }
    let rotated = p.cones.iter().any(|k| matches!(k, Cone::Rotated(_)));
    let entries = p.a.values.len() + p.g.values.len() * if rotated { 2 } else { 1 } + 2 * cone_rows;
    (p.c.len() + p.b.len() + p.h.len() + aux, entries)
}

/// Refuses, before anything is allocated, what cannot fit: every pivot and the two extra columns of every cone have
/// their own places in the factor.
fn admit(p: &Problem, opt: &Options, plan: Option<&Plan>) -> Result<(), Error> {
    let (dim, entries) = dimensions(p);
    let cone_rows: usize = p.cones.iter().filter(|k| !matches!(k, Cone::NonNeg(_)) && k.dim() > 1).map(|k| k.dim()).sum();
    if dim + 2 * cone_rows > opt.max_factor_entries {
        return Err(Error::TooLarge("the factor would exceed max_factor_entries"));
    }
    room(match plan {
        Some(plan) => plan.size.solve_bytes(dim, entries),
        None => Size::plan_bytes(dim, entries),
    })
}

pub(crate) fn plan(p: &Problem, opt: &Options, cancel: Cancel) -> Result<Plan, Error> {
    if cancel() {
        return Err(Error::Cancelled);
    }
    admit(p, opt, None)?;
    let Pattern { dim, ent, .. } = Pattern::new(&build(p, cancel)?, cancel)?;
    let order = order(dim, &ent, cancel)?;
    let size = Shape::new(dim, &ent, &order, opt.max_factor_entries, cancel)?.size();
    Ok(Plan { order, size })
}

pub(crate) fn run(p: &Problem, opt: &Options, plan: Option<&Plan>, cancel: Cancel) -> Result<Solution, Error> {
    if cancel() {
        return Err(Error::Cancelled);
    }
    admit(p, opt, plan)?;
    let q = build(p, cancel)?;
    let (n, np, m) = (q.c.len(), q.c.len() + q.b.len(), q.h.len());
    let bl: &[Block] = &q.blocks;
    let mut kkt = Kkt::new(&q, opt, plan, cancel)?;
    let hyp = |a: f64, b: f64| norm(&[a, b]);
    let data = Data {
        p,
        q: &q,
        nh: [1.0 + hyp(norm(&p.h), norm(&p.b)), 1.0 + hyp(norm(&q.h), norm(&q.b))],
        nc: [1.0 + norm(&p.c), 1.0 + norm(&q.c)],
    };
    let mut sc = Scaling::identity(bl, m);
    kkt.factor(&sc)?;

    // K xi1 = (-c, b, h)
    let mut rhs1 = vec![0.0; np + m];
    for (r, c) in rhs1.iter_mut().zip(&q.c) {
        *r = -c;
    }
    rhs1[n..np].copy_from_slice(&q.b);
    rhs1[np..].copy_from_slice(&q.h);

    // starting point
    let mut r = vec![0.0; np + m];
    r[n..].copy_from_slice(&rhs1[n..]);
    let v = kkt.solve(&sc, &r)?;
    let x = v[..n].to_vec();
    let mut s: Vec<f64> = v[np..].iter().map(|z| -z).collect();
    r.iter_mut().for_each(|x| *x = 0.0);
    r[..n].copy_from_slice(&rhs1[..n]);
    let v = kkt.solve(&sc, &r)?;
    let y = v[n..np].to_vec();
    let mut z = v[np..].to_vec();
    for v in [&mut s, &mut z] {
        let a = shift(bl, v);
        if a >= -1e-8 * norm(v).max(1.0) {
            add_e(bl, v, 1.0 + a);
        }
    }
    let mut it = Iterate { x, y, z, s, tau: 1.0, kappa: 1.0 };
    let big = [&it.x, &it.y, &it.z, &it.s].iter().any(|v| !(norm(v) < 1e8));
    if big || !sc.update(bl, &it.s, &it.z) {
        let mut e = vec![0.0; m];
        add_e(bl, &mut e, 1.0);
        it = Iterate { x: vec![0.0; n], y: vec![0.0; np - n], z: e.clone(), s: e, tau: 1.0, kappa: 1.0 };
        sc.update(bl, &it.s, &it.z);
    }

    let deg = degree(bl) as f64 + 1.0;
    let mut best: [Option<(f64, Iterate)>; 3] = [None, None, None];
    let mut stop = Stop::IterationLimit;
    let mut iters = 0;
    let mut short = 0;
    let mut since_best = 0;
    loop {
        // residuals
        let (cx, by, hz) = (fdot(&q.c, &it.x), fdot(&q.b, &it.y), fdot(&q.h, &it.z));
        let mut rx: Vec<f64> = q.c.iter().map(|c| -c * it.tau).collect();
        tmul_add(&q.a, -1.0, &it.y, &mut rx);
        tmul_add(&q.g, -1.0, &it.z, &mut rx);
        let mut ry: Vec<f64> = q.b.iter().map(|b| -b * it.tau).collect();
        mul_add(&q.a, 1.0, &it.x, &mut ry);
        let mut rz: Vec<f64> = q.h.iter().zip(&it.s).map(|(h, s)| s - h * it.tau).collect();
        mul_add(&q.g, 1.0, &it.x, &mut rz);
        let rt = it.kappa + cx + by + hz;
        if cancel() {
            return Err(Error::Cancelled);
        }
        let mu = (fdot(&it.s, &it.z) + it.tau * it.kappa) / deg;
        let me = data.merits(&it, &rx, &ry, &rz, cx, by, hz);
        since_best += 1;
        for (b, &v) in best.iter_mut().zip(&me) {
            if v.is_finite() && b.as_ref().is_none_or(|b| v < b.0) {
                if b.as_ref().is_none_or(|b| v < 0.9 * b.0) {
                    since_best = 0;
                }
                *b = Some((v, it.clone()));
            }
        }
        if me.iter().any(|&v| v <= 0.9 * opt.tol) {
            stop = Stop::Converged;
            break;
        }
        let reached = best.iter().flatten().fold(f64::INFINITY, |m, b| m.min(b.0));
        let now = me.iter().fold(f64::INFINITY, |m, v| m.min(*v));
        // far from a solution the errors may rise for a while, for example when tau falls on an infeasible problem
        let lost = reached <= opt.nearly_tol && (since_best >= 8 || (since_best >= 3 && now > 100.0 * reached));
        if short >= 4 || since_best >= 30 || lost {
            stop = Stop::NoProgress;
            break;
        }
        if iters >= opt.max_iter {
            break;
        }
        if cancel() {
            return Err(Error::Cancelled);
        }
        iters += 1;
        kkt.factor(&sc)?;
        let xi1 = kkt.solve(&sc, &rhs1)?;
        let mut z1 = xi1[np..].to_vec();
        sc.div(bl, &mut z1);
        // c'x + b'y + h'z of (x, y, W z) and z
        let form = |v: &[f64], z: &[f64]| fdot(&q.c, &v[..n]) + fdot(&q.b, &v[n..np]) + fdot(&q.h, z);
        let mut den = form(&xi1, &z1) - it.kappa / it.tau;
        if !(den < 0.0) {
            den = -fdot(&xi1[np..], &xi1[np..]) - it.kappa / it.tau;
        }
        // one Newton direction; `ld` = lambda \ ds, `dk` = the complementarity term of (tau, kappa)
        let mut direction = |keep: f64, ld: &[f64], dk: f64| {
            let mut wl = ld.to_vec();
            sc.mul(bl, &mut wl);
            let mut r = Vec::with_capacity(np + m);
            r.extend(rx.iter().map(|v| keep * v));
            r.extend(ry.iter().map(|v| -keep * v));
            r.extend(rz.iter().zip(&wl).map(|(v, w)| w - keep * v));
            let mut v = kkt.solve(&sc, &r)?;
            let mut z = v[np..].to_vec();
            sc.div(bl, &mut z);
            let dt = (dk / it.tau - keep * rt - form(&v, &z)) / den;
            v.iter_mut().zip(&xi1).for_each(|(v, a)| *v += dt * a);
            let dz = v[np..].to_vec(); // W dz
            sc.div(bl, &mut v[np..]);
            let ds: Vec<f64> = dz.iter().zip(ld).map(|(a, b)| -a - b).collect(); // W^-1 ds
            let dkap = -(dk + it.kappa * dt) / it.tau;
            Ok::<_, Error>((v, ds, dz, dt, dkap))
        };
        let step = |ds: &[f64], dz: &[f64], dt: f64, dk: f64| {
            let a = sc.max_step(bl, ds).min(sc.max_step(bl, dz));
            let b = (-dt / it.tau).max(-dk / it.kappa).max(0.0);
            a.min(1.0 / b)
        };
        let tk = it.tau * it.kappa;
        let (_, dsa, dza, dta, dka) = direction(1.0, &sc.lambda, tk)?;
        let aa = step(&dsa, &dza, dta, dka).min(1.0);
        let sigma = (1.0 - aa).powi(3).clamp(1e-10, 1.0);
        let mut ds = vec![0.0; m];
        let mut cor = vec![0.0; m];
        jordan(bl, &sc.lambda, &sc.lambda, &mut ds);
        jordan(bl, &dsa, &dza, &mut cor);
        ds.iter_mut().zip(&cor).for_each(|(d, c)| *d += c);
        add_e(bl, &mut ds, -sigma * mu);
        sc.ldiv(bl, &mut ds);
        let (v, mut dst, dzt, dt, dk) = direction(1.0 - sigma, &ds, tk + dta * dka - sigma * mu)?;
        if cancel() {
            return Err(Error::Cancelled);
        }
        let mut dsu = dst.clone();
        sc.mul(bl, &mut dsu); // W W^-1 ds
        // W (W dz) carries a rounding error that would build up in the primal residual. Where it is small in the scaled
        // metric, move it into ds: SPEC.md, Section 4.
        let mut e: Vec<f64> = (0..m).map(|i| dsu[i] - q.h[i] * dt + (1.0 - sigma) * rz[i]).collect();
        mul_add(&q.g, 1.0, &v[..n], &mut e);
        sc.absorb(bl, &e, &mut dst, &mut dsu);
        if cancel() {
            return Err(Error::Cancelled);
        }
        let mut a = (0.99 * step(&dst, &dzt, dt, dk)).min(1.0);
        let mut moved = false;
        for _ in 0..30 {
            let ax = |u: &[f64], d: &[f64]| -> Vec<f64> { u.iter().zip(d).map(|(u, d)| u + a * d).collect() };
            let mut nx = Iterate {
                x: ax(&it.x, &v[..n]),
                y: ax(&it.y, &v[n..np]),
                z: ax(&it.z, &v[np..]),
                s: ax(&it.s, &dsu),
                tau: it.tau + a * dt,
                kappa: it.kappa + a * dk,
            };
            // the embedding is homogeneous: keep max(tau, kappa) near 1
            let top = nx.tau.max(nx.kappa);
            if nx.tau > 0.0 && nx.kappa > 0.0 && top.is_finite() && nx.x.iter().chain(&nx.y).all(|v| v.is_finite()) {
                if !(0.01..=100.0).contains(&top) {
                    let f = crate::dd::pow2(-crate::dd::exponent(top));
                    for v in [&mut nx.x, &mut nx.y, &mut nx.z, &mut nx.s] {
                        v.iter_mut().for_each(|v| *v *= f);
                    }
                    nx.tau *= f;
                    nx.kappa *= f;
                }
                if sc.update(bl, &nx.s, &nx.z) {
                    it = nx;
                    moved = true;
                    break;
                }
            }
            a *= 0.7;
        }
        if !moved {
            stop = Stop::NoProgress;
            break;
        }
        short = if a < 1e-3 { short + 1 } else { 0 };
    }

    // back to the caller's variables, largest claim first
    let mut cand: Vec<(f64, Point)> = Vec::new();
    for (kind, b) in best.into_iter().enumerate() {
        if let Some((merit, it)) = b {
            let mut z = times(&it.z, &q.dz);
            let mut s = times(&it.s, &q.ds);
            crate::scale::rotate_vec(&data.p.cones, &mut z);
            crate::scale::rotate_vec(&data.p.cones, &mut s);
            cand.push((merit, Point { kind, x: times(&it.x, &q.dx), s, y: times(&it.y, &q.dy), z, tau: it.tau }));
        }
    }
    let mut sol = assess(p, opt, cand, cancel)?;
    sol.stop = stop;
    sol.iterations = iters;
    sol.factor_entries = kkt.sym.lnz();
    sol.replaced_pivots = kkt.replaced;
    Ok(sol)
}
