//! The discrete equations on one mesh: values, derivatives, and the structured orthogonal factorization.

use crate::guess::Counters;
use crate::linalg::{ask, back, mul, mul_vec, pinv, poll, qr, qt, Dense, Stop, Stopped};
use crate::problem::{Bvp, Error, Options, Points};

/// S, the projection I - S^+ S on its kernel, and (I - S)^+.
pub struct Singular {
    s: Vec<f64>,
    pub kernel: Vec<f64>,
    limit: Vec<f64>,
}

impl Singular {
    pub fn new(s: &[f64], n: usize, stop: Stop) -> Result<Singular, Stopped> {
        let g = pinv(s, n, stop)?;
        let mut kernel = vec![0.0; n * n];
        mul(&g, s, n, &mut kernel, stop)?;
        let mut d = vec![0.0; n * n];
        for j in 0..n {
            for i in 0..n {
                let one = if i == j { 1.0 } else { 0.0 };
                kernel[j * n + i] = one - kernel[j * n + i];
                d[j * n + i] = one - s[j * n + i];
            }
        }
        Ok(Singular { s: s.to_vec(), kernel, limit: pinv(&d, n, stop)? })
    }
}

/// The user's problem with the singular term, counters and difference quotients.
pub struct Model<'a, B: Bvp> {
    pub user: &'a mut B,
    pub opts: &'a Options,
    pub singular: Option<Singular>,
    pub n: usize,
    pub k: usize,
    /// Number of regions.
    pub r: usize,
    /// The first mesh point, where the singular term is replaced by its limit.
    pub a: f64,
    pub count: Counters,
    pub stop: Stop<'a>,
}

pub fn typical(v: &[f64], j: usize) -> f64 {
    if v.len() == 1 {
        v[0]
    } else {
        v[j]
    }
}

/// Values of the discrete equations at one iterate.
#[derive(Clone)]
pub struct State {
    pub y: Vec<f64>,
    pub p: Vec<f64>,
    /// f at the nodes.
    pub f: Vec<f64>,
    /// s and f at the midpoints, intervals in order.
    pub ym: Vec<f64>,
    pub fm: Vec<f64>,
    /// y_{i+1} - y_i - h (f_i + 4 fm + f_{i+1})/6.
    pub phi: Vec<f64>,
    pub g: Vec<f64>,
}

/// Where a value was not finite.
pub struct Bad(pub Option<f64>);

/// One mesh, with the list of intervals (first node, region).
pub struct Mesh {
    pub x: Vec<f64>,
    pub cuts: Vec<usize>,
    pub iv: Vec<(usize, usize)>,
    /// Intervals made by a division that later removals must respect.
    pub kept: Vec<bool>,
}

impl Mesh {
    pub fn new(x: Vec<f64>, cuts: Vec<usize>) -> Mesh {
        let iv: Vec<_> = cuts.windows(2).enumerate().flat_map(|(r, w)| (w[0]..w[1] - 1).map(move |i| (i, r))).collect();
        let kept = vec![false; iv.len()];
        Mesh { x, cuts, iv, kept }
    }
    pub fn h(&self, i: usize) -> f64 {
        self.x[i + 1] - self.x[i]
    }
    /// Range of the intervals of region r in `iv`.
    pub fn span(&self, r: usize) -> std::ops::Range<usize> {
        self.cuts[r] - r..self.cuts[r + 1] - r - 1
    }
    fn mids(&self, r: usize) -> Vec<f64> {
        self.span(r).map(|q| self.x[self.iv[q].0] + 0.5 * self.h(self.iv[q].0)).collect()
    }
}

/// Numbers stored for the factorization of a mesh with `nodes` nodes; None if their bytes can't be counted in an isize, the
/// bound of any allocation. Whether there is so much memory is the caller's question.
pub fn store(nodes: usize, n: usize, k: usize, r: usize) -> Option<usize> {
    let per = n.checked_mul(n.checked_mul(8)?.checked_add(k.checked_mul(4)?)?)?;
    let end = n.checked_mul(r)?.checked_mul(2)?.checked_add(k)?;
    let t = nodes.checked_mul(per)?.checked_add(end.checked_mul(end)?.checked_mul(3)?)?;
    (t <= isize::MAX as usize / 8).then_some(t)
}

impl<B: Bvp> Model<'_, B> {
    /// The full right-hand side at points of one region.
    pub fn rhs(&mut self, x: &[f64], y: &[f64], p: &[f64], region: usize, f: &mut [f64]) -> Result<(), Error<B::Error>> {
        f.fill(f64::NAN);
        self.count.rhs_calls += 1;
        self.count.rhs_points += x.len();
        self.user.rhs(&Points { x, y, p, region }, f).map_err(Error::User)?;
        if let Some(s) = &self.singular {
            let n = self.n;
            let mut t = vec![0.0; n];
            for (q, ((x, y), f)) in x.iter().zip(y.chunks_exact(n)).zip(f.chunks_exact_mut(n)).enumerate() {
                if q % 1024 == 1023 || n >= 32 {
                    ask(self.stop)?;
                }
                if *x == self.a {
                    mul_vec(&s.limit, n, f, &mut t);
                    f.copy_from_slice(&t);
                } else {
                    mul_vec(&s.s, n, y, &mut t);
                    for (f, t) in f.iter_mut().zip(&t) {
                        *f += t / (x - self.a);
                    }
                }
            }
        }
        Ok(())
    }

    pub fn bc(&mut self, mesh: &Mesh, y: &[f64], p: &[f64]) -> Result<Vec<f64>, Error<B::Error>> {
        let (ya, yb) = self.ends(mesh, y);
        self.bc_at(&ya, &yb, p)
    }

    fn bc_at(&mut self, ya: &[f64], yb: &[f64], p: &[f64]) -> Result<Vec<f64>, Error<B::Error>> {
        let mut g = vec![f64::NAN; self.n * self.r + self.k];
        self.count.bc_calls += 1;
        self.user.bc(ya, yb, p, &mut g).map_err(Error::User)?;
        Ok(g)
    }

    fn ends(&self, mesh: &Mesh, y: &[f64]) -> (Vec<f64>, Vec<f64>) {
        let n = self.n;
        let ya = mesh.cuts[..self.r].iter().flat_map(|c| y[c * n..(c + 1) * n].iter().copied()).collect();
        let yb = mesh.cuts[1..].iter().flat_map(|c| y[(c - 1) * n..c * n].iter().copied()).collect();
        (ya, yb)
    }

    /// Projects y(a) on the kernel of S.
    pub fn project(&self, y: &mut [f64]) {
        if let Some(s) = &self.singular {
            let mut t = vec![0.0; self.n];
            mul_vec(&s.kernel, self.n, &y[..self.n], &mut t);
            y[..self.n].copy_from_slice(&t);
        }
    }

    /// The discrete equations at (y, p); the inner error says where a value is not finite.
    pub fn state(&mut self, mesh: &Mesh, y: Vec<f64>, p: Vec<f64>) -> Result<Result<State, Bad>, Error<B::Error>> {
        let n = self.n;
        let len = mesh.iv.len() * n;
        let mut s = State { f: vec![0.0; y.len()], ym: vec![0.0; len], fm: vec![0.0; len], phi: vec![0.0; len], g: Vec::new(), y, p };
        if s.y.iter().chain(&s.p).any(|t| !t.is_finite()) {
            return Ok(Err(Bad(None)));
        }
        for r in 0..self.r {
            let (lo, hi) = (mesh.cuts[r], mesh.cuts[r + 1]);
            self.rhs(&mesh.x[lo..hi], &s.y[lo * n..hi * n], &s.p, r, &mut s.f[lo * n..hi * n])?;
        }
        if let Some(i) = s.f.iter().position(|t| !t.is_finite()) {
            return Ok(Err(Bad(Some(mesh.x[i / n]))));
        }
        for (q, &(i, _)) in mesh.iv.iter().enumerate() {
            let h = mesh.h(i);
            for c in 0..n {
                let (u, v) = (i * n + c, (i + 1) * n + c);
                s.ym[q * n + c] = 0.5 * (s.y[u] + s.y[v]) - 0.125 * h * (s.f[v] - s.f[u]);
            }
        }
        for r in 0..self.r {
            let span = mesh.span(r);
            let at = span.start * n..span.end * n;
            self.rhs(&mesh.mids(r), &s.ym[at.clone()], &s.p, r, &mut s.fm[at])?;
        }
        if let Some(i) = s.fm.iter().position(|t| !t.is_finite()) {
            let i = mesh.iv[i / n].0;
            return Ok(Err(Bad(Some(mesh.x[i] + 0.5 * mesh.h(i)))));
        }
        for (q, &(i, _)) in mesh.iv.iter().enumerate() {
            let h = mesh.h(i);
            for c in 0..n {
                let (u, v, m) = (i * n + c, (i + 1) * n + c, q * n + c);
                s.phi[m] = s.y[v] - s.y[u] - h / 6.0 * (s.f[u] + 4.0 * s.fm[m] + s.f[v]);
            }
        }
        s.g = self.bc(mesh, &s.y, &s.p)?;
        if let Some(q) = s.phi.iter().position(|t| !t.is_finite()) {
            return Ok(Err(Bad(Some(mesh.x[mesh.iv[q / n].0]))));
        }
        if s.g.iter().any(|t| !t.is_finite()) {
            return Ok(Err(Bad(None)));
        }
        Ok(Ok(s))
    }

    /// df/dy and df/dp of the full right-hand side at points of one region, f0 = f there.
    fn jac(&mut self, x: &[f64], y: &[f64], p: &[f64], region: usize, f0: &[f64], fy: &mut [f64], fp: &mut [f64]) -> Result<(), Error<B::Error>> {
        let (n, k) = (self.n, self.k);
        fy.fill(f64::NAN);
        fp.fill(f64::NAN);
        if self.user.rhs_jac(&Points { x, y, p, region }, fy, fp).map_err(Error::User)? {
            self.count.jac_points += x.len();
            if let Some(s) = &self.singular {
                let (mut ty, mut tp) = (vec![0.0; n * n], vec![0.0; n * k]);
                for (q, x) in x.iter().enumerate() {
                    if q % 1024 == 1023 || n >= 32 {
                        ask(self.stop)?;
                    }
                    let fy = &mut fy[q * n * n..(q + 1) * n * n];
                    if *x == self.a {
                        let fp = &mut fp[q * n * k..(q + 1) * n * k];
                        mul(&s.limit, fy, n, &mut ty, self.stop)?;
                        mul(&s.limit, fp, n, &mut tp, self.stop)?;
                        fy.copy_from_slice(&ty);
                        fp.copy_from_slice(&tp);
                    } else {
                        for (f, s) in fy.iter_mut().zip(&s.s) {
                            *f += s / (x - self.a);
                        }
                    }
                }
            }
            return Ok(());
        }
        let m = x.len();
        let root = f64::EPSILON.sqrt();
        let mut f1 = vec![0.0; f0.len()];
        for j in 0..n + k {
            ask(self.stop)?;
            // forward, then backward where the forward value is not finite
            for back in [false, true] {
                let sign = if back { -root } else { root };
                let mut step = vec![0.0; m];
                if j < n {
                    let mut z = y.to_vec();
                    let typ = typical(&self.opts.typical_y, j);
                    for (q, d) in step.iter_mut().enumerate() {
                        let v = z[q * n + j];
                        z[q * n + j] = v + sign * v.abs().max(typ);
                        *d = z[q * n + j] - v;
                    }
                    self.rhs(x, &z, p, region, &mut f1)?;
                } else {
                    let mut z = p.to_vec();
                    let v = z[j - n];
                    z[j - n] = v + sign * v.abs().max(typical(&self.opts.typical_p, j - n));
                    step.fill(z[j - n] - v);
                    self.rhs(x, y, &z, region, &mut f1)?;
                }
                let mut finite = true;
                for q in 0..m {
                    let out = if j < n { &mut fy[(q * n + j) * n..(q * n + j + 1) * n] } else { &mut fp[(q * k + j - n) * n..(q * k + j - n + 1) * n] };
                    if back && out.iter().all(|t| t.is_finite()) {
                        continue;
                    }
                    for (c, o) in out.iter_mut().enumerate() {
                        *o = (f1[q * n + c] - f0[q * n + c]) / step[q];
                        finite &= o.is_finite();
                    }
                }
                if finite {
                    break;
                }
            }
        }
        Ok(())
    }

    /// Derivatives of g by the 2nK end values and p: a matrix of nK + k rows by columns (ya, yb, p).
    fn bc_jac(&mut self, mesh: &Mesh, s: &State) -> Result<Vec<f64>, Error<B::Error>> {
        let (nr, k) = (self.n * self.r, self.k);
        let rows = nr + k;
        let (ya, yb) = self.ends(mesh, &s.y);
        let mut all = vec![f64::NAN; rows * (2 * nr + k)];
        {
            let (da, rest) = all.split_at_mut(rows * nr);
            let (db, dp) = rest.split_at_mut(rows * nr);
            if self.user.bc_jac(&ya, &yb, &s.p, da, db, dp).map_err(Error::User)? {
                return Ok(all);
            }
        }
        let root = f64::EPSILON.sqrt();
        for j in 0..2 * nr + k {
            for sign in [root, -root] {
                let (mut a, mut b, mut p) = (ya.clone(), yb.clone(), s.p.clone());
                let (v, typ) = if j < nr {
                    (&mut a[j], typical(&self.opts.typical_y, j % self.n))
                } else if j < 2 * nr {
                    (&mut b[j - nr], typical(&self.opts.typical_y, j % self.n))
                } else {
                    (&mut p[j - 2 * nr], typical(&self.opts.typical_p, j - 2 * nr))
                };
                let old = *v;
                *v += sign * old.abs().max(typ);
                let d = *v - old;
                let g = self.bc_at(&a, &b, &p)?;
                let out = &mut all[j * rows..(j + 1) * rows];
                for ((o, g), g0) in out.iter_mut().zip(&g).zip(&s.g) {
                    *o = (g - g0) / d;
                }
                if out.iter().all(|t| t.is_finite()) {
                    break;
                }
            }
        }
        Ok(all)
    }

    /// Builds and factors the Jacobian at `s`.
    pub fn factor(&mut self, mesh: &Mesh, s: &State) -> Result<Result<Factor, Failed>, Error<B::Error>> {
        let (n, k, nr) = (self.n, self.k, self.n * self.r);
        let (nn, nk) = (n * n, n * k);
        let end = 2 * nr + k;
        let stop = self.stop;
        let g = self.bc_jac(mesh, s)?;
        if g.iter().any(|t| !t.is_finite()) {
            return Ok(Err(Failed::NonFinite));
        }
        let mut last = vec![0.0; end * end];
        for (j, c) in g.chunks_exact(nr + k).enumerate() {
            last[j * end + nr..(j + 1) * end].copy_from_slice(c);
        }
        self.count.factorizations += 1;
        let mut parts = Vec::with_capacity(self.r);
        for r in 0..self.r {
            let (lo, hi) = (mesh.cuts[r], mesh.cuts[r + 1]);
            let span = mesh.span(r);
            let nodes = hi - lo;
            let (mut j0, mut k0) = (vec![0.0; nodes * nn], vec![0.0; nodes * nk]);
            self.jac(&mesh.x[lo..hi], &s.y[lo * n..hi * n], &s.p, r, &s.f[lo * n..hi * n], &mut j0, &mut k0)?;
            let (mut jm, mut km) = (vec![0.0; span.len() * nn], vec![0.0; span.len() * nk]);
            let at = span.start * n..span.end * n;
            self.jac(&mesh.mids(r), &s.ym[at.clone()], &s.p, r, &s.fm[at], &mut jm, &mut km)?;
            if [&j0, &k0, &jm, &km].iter().any(|v| v.iter().any(|t| !t.is_finite())) {
                return Ok(Err(Failed::NonFinite));
            }
            // Blocks of interval q: A y_q + B y_{q+1} + E p
            let block = |q: usize, a: &mut [f64], b: &mut [f64], e: &mut [f64]| -> Result<(), Stopped> {
                let h = mesh.h(lo + q);
                let (jm, km) = (&jm[q * nn..(q + 1) * nn], &km[q * nk..(q + 1) * nk]);
                let (jl, jr) = (&j0[q * nn..(q + 1) * nn], &j0[(q + 1) * nn..(q + 2) * nn]);
                let (kl, kr) = (&k0[q * nk..(q + 1) * nk], &k0[(q + 1) * nk..(q + 2) * nk]);
                mul(jm, jl, n, a, stop)?;
                mul(jm, jr, n, b, stop)?;
                for i in 0..nn {
                    let one = if i % (n + 1) == 0 { 1.0 } else { 0.0 };
                    a[i] = -one - h / 6.0 * (jl[i] + 2.0 * jm[i] + 0.5 * h * a[i]);
                    b[i] = one - h / 6.0 * (jr[i] + 2.0 * jm[i] - 0.5 * h * b[i]);
                }
                let diff: Vec<f64> = kl.iter().zip(kr).map(|(l, r)| l - r).collect();
                mul(jm, &diff, n, e, stop)?;
                for i in 0..nk {
                    e[i] = -h / 6.0 * (kl[i] + kr[i] + 4.0 * km[i] + 0.5 * h * e[i]);
                }
                Ok(())
            };
            let (mut a, mut b, mut e) = (vec![0.0; nn], vec![0.0; nn], vec![0.0; nk]);
            block(0, &mut a, &mut b, &mut e)?;
            let inner = nodes - 2;
            let mut part = Part { inner, q: vec![0.0; inner * 2 * nn], tau: vec![0.0; inner * n], u: vec![0.0; inner * nn], v: vec![0.0; inner * nn], w: vec![0.0; inner * nk] };
            let (mut a1, mut b1, mut e1) = (vec![0.0; nn], vec![0.0; nn], vec![0.0; nk]);
            let mut col = vec![0.0; 2 * n];
            for q in 0..inner {
                if q % 32 == 0 || k >= 32 {
                    ask(stop)?;
                }
                block(q + 1, &mut a1, &mut b1, &mut e1)?;
                let m = &mut part.q[q * 2 * nn..(q + 1) * 2 * nn];
                for j in 0..n {
                    m[j * 2 * n..j * 2 * n + n].copy_from_slice(&b[j * n..(j + 1) * n]);
                    m[j * 2 * n + n..(j + 1) * 2 * n].copy_from_slice(&a1[j * n..(j + 1) * n]);
                }
                let tau = &mut part.tau[q * n..(q + 1) * n];
                if !qr(m, 2 * n, n, tau, stop)? {
                    return Ok(Err(Failed::Singular));
                }
                for j in 0..n {
                    poll(n, stop)?;
                    let c = j * n..(j + 1) * n;
                    col[..n].copy_from_slice(&a[c.clone()]);
                    col[n..].fill(0.0);
                    qt(m, 2 * n, tau, &mut col);
                    part.u[q * nn..][c.clone()].copy_from_slice(&col[..n]);
                    a[c.clone()].copy_from_slice(&col[n..]);
                    col[..n].fill(0.0);
                    col[n..].copy_from_slice(&b1[c.clone()]);
                    qt(m, 2 * n, tau, &mut col);
                    part.v[q * nn..][c.clone()].copy_from_slice(&col[..n]);
                    b[c].copy_from_slice(&col[n..]);
                }
                for j in 0..k {
                    let c = j * n..(j + 1) * n;
                    col[..n].copy_from_slice(&e[c.clone()]);
                    col[n..].copy_from_slice(&e1[c.clone()]);
                    qt(m, 2 * n, tau, &mut col);
                    part.w[q * nk..][c.clone()].copy_from_slice(&col[..n]);
                    e[c].copy_from_slice(&col[n..]);
                }
            }
            for j in 0..n {
                last[(r * n + j) * end + r * n..][..n].copy_from_slice(&a[j * n..(j + 1) * n]);
                last[(nr + r * n + j) * end + r * n..][..n].copy_from_slice(&b[j * n..(j + 1) * n]);
            }
            for j in 0..k {
                last[(2 * nr + j) * end + r * n..][..n].copy_from_slice(&e[j * n..(j + 1) * n]);
            }
            parts.push(part);
        }
        Ok(Dense::new(last, end, stop)?.map(|last| Factor { n, k, parts, last }).ok_or(Failed::Singular))
    }
}

pub enum Failed {
    Singular,
    NonFinite,
}

/// The eliminated interior nodes of one region.
struct Part {
    inner: usize,
    /// Reflectors and triangle of [B; A] for every interior node.
    q: Vec<f64>,
    tau: Vec<f64>,
    /// Coefficients of the first node, the next node and p in the triangular rows.
    u: Vec<f64>,
    v: Vec<f64>,
    w: Vec<f64>,
}

pub struct Factor {
    n: usize,
    k: usize,
    parts: Vec<Part>,
    last: Dense,
}

impl Factor {
    /// J^-1 (phi, g) as (dy, dp).
    pub fn solve(&self, mesh: &Mesh, phi: &[f64], g: &[f64], stop: Stop) -> Result<(Vec<f64>, Vec<f64>), Stopped> {
        let (n, k, r) = (self.n, self.k, self.parts.len());
        let (nn, nk) = (n * n, n * k);
        let mut dy = vec![0.0; mesh.x.len() * n];
        let mut end = vec![0.0; 2 * n * r + k];
        let mut col = vec![0.0; 2 * n];
        for (r, part) in self.parts.iter().enumerate() {
            let (first, node) = (mesh.span(r).start, mesh.cuts[r]);
            let mut top = phi[first * n..(first + 1) * n].to_vec();
            for q in 0..part.inner {
                if q % 1024 == 0 || n + k >= 32 {
                    ask(stop)?;
                }
                col[..n].copy_from_slice(&top);
                col[n..].copy_from_slice(&phi[(first + q + 1) * n..(first + q + 2) * n]);
                qt(&part.q[q * 2 * nn..(q + 1) * 2 * nn], 2 * n, &part.tau[q * n..(q + 1) * n], &mut col);
                dy[(node + q + 1) * n..(node + q + 2) * n].copy_from_slice(&col[..n]);
                top.copy_from_slice(&col[n..]);
            }
            end[r * n..(r + 1) * n].copy_from_slice(&top);
        }
        end[n * r..].copy_from_slice(g);
        self.last.solve(&mut end);
        let dp = end[2 * n * r..].to_vec();
        let mut t = vec![0.0; n];
        for (r, part) in self.parts.iter().enumerate() {
            let (lo, hi) = (mesh.cuts[r], mesh.cuts[r + 1]);
            let ya = end[r * n..(r + 1) * n].to_vec();
            dy[lo * n..(lo + 1) * n].copy_from_slice(&ya);
            let yb = (self.parts.len() + r) * n;
            dy[(hi - 1) * n..hi * n].copy_from_slice(&end[yb..yb + n]);
            for q in (0..part.inner).rev() {
                if q % 1024 == 0 || n + k >= 32 {
                    ask(stop)?;
                }
                let (head, tail) = dy.split_at_mut((lo + q + 2) * n);
                let x = &mut head[(lo + q + 1) * n..];
                for (m, v) in [(&part.u[q * nn..(q + 1) * nn], &ya[..]), (&part.v[q * nn..(q + 1) * nn], &tail[..n]), (&part.w[q * nk..(q + 1) * nk], &dp[..])] {
                    mul_vec(m, n, v, &mut t);
                    for (x, t) in x.iter_mut().zip(&t) {
                        *x -= t;
                    }
                }
                back(&part.q[q * 2 * nn..(q + 1) * 2 * nn], 2 * n, n, x);
            }
        }
        Ok((dy, dp))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sizes_that_can_be_counted() {
        // SPEC.md, "Errors": N n (8 n + 4 k) + 3 (2 n K + k)^2, whatever its size
        assert_eq!(store(1000, 100, 0, 1), Some(80_120_000));
        assert_eq!(store(7, 5, 3, 2), Some(7 * 5 * (40 + 12) + 3 * 23 * 23));
        assert_eq!(store(usize::MAX / 64, 3, 0, 1), None);
        assert_eq!(store(usize::MAX / 8 / 2 / 8, 1, 0, 1), None);
        assert_eq!(store(2, usize::MAX / 2, 0, 1), None);
        assert_eq!(store(2, 1, usize::MAX, 1), None);
    }
}
