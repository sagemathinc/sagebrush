//! Nesterov-Todd scaling of the half-lines and second-order cones: W is symmetric, W z = W^-1 s = lambda.
//!
//! Formulas: Vandenberghe, "The CVXOPT linear and quadratic cone program solvers", Sections 4.1, 4.2, 8.1, 8.2;
//! Domahidi, Chu, Boyd, "ECOS", equations (14) to (16).

use crate::dd::{det, fdot, norm};

/// Consecutive rows: half-lines (`soc` false) or one second-order cone of dimension >= 2.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Block {
    pub off: usize,
    pub len: usize,
    pub soc: bool,
}

pub(crate) struct Scaling {
    /// half-lines: sqrt(s/z). Cones: the point wbar with wbar_0^2 - ||wbar_1||^2 = 1.
    pub w: Vec<f64>,
    /// per block: eta (W = eta * Wbar)
    pub eta: Vec<f64>,
    pub lambda: Vec<f64>,
    /// per block: lambda_0^2 - ||lambda_1||^2
    ldet: Vec<f64>,
}

impl Scaling {
    pub fn identity(blocks: &[Block], m: usize) -> Scaling {
        let mut w = vec![1.0; m];
        for b in blocks.iter().filter(|b| b.soc) {
            w[b.off + 1..b.off + b.len].iter_mut().for_each(|x| *x = 0.0);
        }
        Scaling { lambda: w.clone(), w, eta: vec![1.0; blocks.len()], ldet: vec![1.0; blocks.len()] }
    }

    /// False if s or z is not strictly inside the cone, or something is not finite.
    pub fn update(&mut self, blocks: &[Block], s: &[f64], z: &[f64]) -> bool {
        for (k, b) in blocks.iter().enumerate() {
            let r = b.off..b.off + b.len;
            let (s, z) = (&s[r.clone()], &z[r.clone()]);
            let (w, l) = (&mut self.w[r.clone()], &mut self.lambda[r]);
            if !b.soc {
                for i in 0..b.len {
                    if !(s[i] > 0.0 && z[i] > 0.0) {
                        return false;
                    }
                    w[i] = (s[i] / z[i]).sqrt();
                    l[i] = s[i].sqrt() * z[i].sqrt();
                    if !(w[i].is_finite() && w[i] > 0.0 && l[i].is_finite()) {
                        return false;
                    }
                }
                continue;
            }
            let (ds, dz) = (det(s), det(z));
            if !(ds > 0.0 && dz > 0.0 && s[0] > 0.0 && z[0] > 0.0) {
                return false;
            }
            let (ns, nz) = (ds.sqrt(), dz.sqrt());
            let gamma = (0.5 * (1.0 + fdot(s, z) / ns / nz)).max(1.0).sqrt();
            let mut q = 0.0;
            for i in 1..b.len {
                w[i] = (s[i] / ns - z[i] / nz) / (2.0 * gamma);
                q += w[i] * w[i];
            }
            w[0] = (1.0 + q).sqrt();
            self.eta[k] = (ns / nz).sqrt();
            let sc = (ns * nz).sqrt();
            let (s0, z0) = (s[0] / ns, z[0] / nz);
            let t = 1.0 / (s0 + z0 + 2.0 * gamma);
            l[0] = sc * gamma;
            for i in 1..b.len {
                l[i] = sc * t * ((gamma + z0) * (s[i] / ns) + (gamma + s0) * (z[i] / nz));
            }
            self.ldet[k] = ns * nz;
            if !(w[0].is_finite() && l[0].is_finite() && self.eta[k].is_finite() && self.eta[k] > 0.0 && self.ldet[k] > 0.0) {
                return false;
            }
        }
        true
    }

    /// v := W v
    pub fn mul(&self, blocks: &[Block], v: &mut [f64]) {
        for (k, b) in blocks.iter().enumerate() {
            let (w, v) = (&self.w[b.off..b.off + b.len], &mut v[b.off..b.off + b.len]);
            if !b.soc {
                v.iter_mut().zip(w).for_each(|(v, w)| *v *= w);
                continue;
            }
            let zeta = fdot(&w[1..], &v[1..]);
            let e = self.eta[k];
            let c = v[0] + zeta / (1.0 + w[0]);
            v[0] = e * (w[0] * v[0] + zeta);
            v[1..].iter_mut().zip(&w[1..]).for_each(|(v, w)| *v = e * (*v + c * w));
        }
    }

    /// v := W^-1 v
    pub fn div(&self, blocks: &[Block], v: &mut [f64]) {
        for (k, b) in blocks.iter().enumerate() {
            let (w, v) = (&self.w[b.off..b.off + b.len], &mut v[b.off..b.off + b.len]);
            if !b.soc {
                v.iter_mut().zip(w).for_each(|(v, w)| *v /= w);
                continue;
            }
            let zeta = fdot(&w[1..], &v[1..]);
            let e = 1.0 / self.eta[k];
            let c = zeta / (1.0 + w[0]) - v[0];
            v[0] = e * (w[0] * v[0] - zeta);
            v[1..].iter_mut().zip(&w[1..]).for_each(|(v, w)| *v = e * (*v + c * w));
        }
    }

    /// Subtracts the rows `e` of a block from ds, and W^-1 e from W^-1 ds, where ||W^-1 e|| is at most 1/1000 of
    /// sqrt(det lambda), the size of lambda at the centre.
    pub fn absorb(&self, blocks: &[Block], e: &[f64], dst: &mut [f64], ds: &mut [f64]) {
        let mut t = e.to_vec();
        self.div(blocks, &mut t);
        for (k, b) in blocks.iter().enumerate() {
            // half-lines one by one, cones as a whole
            let step = if b.soc { b.len } else { 1 };
            for o in (b.off..b.off + b.len).step_by(step) {
                let r = o..o + step;
                let size = if b.soc { self.ldet[k].sqrt() } else { self.lambda[o] };
                if norm(&t[r.clone()]) <= 1e-3 * size {
                    dst[r.clone()].iter_mut().zip(&t[r.clone()]).for_each(|(d, t)| *d -= t);
                    ds[r.clone()].iter_mut().zip(&e[r]).for_each(|(d, e)| *d -= e);
                }
            }
        }
    }

    /// u := lambda \ u, the solution v of lambda o v = u
    pub fn ldiv(&self, blocks: &[Block], u: &mut [f64]) {
        for (k, b) in blocks.iter().enumerate() {
            let (l, u) = (&self.lambda[b.off..b.off + b.len], &mut u[b.off..b.off + b.len]);
            if !b.soc {
                u.iter_mut().zip(l).for_each(|(u, l)| *u /= l);
                continue;
            }
            let rho = self.ldet[k];
            let nu = fdot(&l[1..], &u[1..]);
            let u0 = u[0];
            u[0] = (l[0] * u0 - nu) / rho;
            let f = (nu / l[0] - u0) / rho;
            for i in 1..b.len {
                u[i] = f * l[i] + u[i] / l[0];
            }
        }
    }

    /// The largest a with lambda + a d in K (infinite if there is none).
    pub fn max_step(&self, blocks: &[Block], d: &[f64]) -> f64 {
        let mut worst = 0.0f64;
        for (k, b) in blocks.iter().enumerate() {
            let (l, d) = (&self.lambda[b.off..b.off + b.len], &d[b.off..b.off + b.len]);
            if !b.soc {
                for (l, d) in l.iter().zip(d) {
                    worst = worst.max(-d / l);
                }
                continue;
            }
            let r = self.ldet[k].sqrt();
            let a = (l[0] * d[0] - fdot(&l[1..], &d[1..])) / r;
            let f = (a + d[0]) / (l[0] / r + 1.0) / r;
            let q: f64 = l[1..].iter().zip(&d[1..]).map(|(l, d)| (d - f * l).powi(2)).sum();
            worst = worst.max((q.sqrt() - a) / r);
        }
        if worst > 0.0 {
            1.0 / worst
        } else {
            f64::INFINITY
        }
    }
}

/// out := u o v
pub(crate) fn jordan(blocks: &[Block], u: &[f64], v: &[f64], out: &mut [f64]) {
    for b in blocks {
        let r = b.off..b.off + b.len;
        let (u, v, o) = (&u[r.clone()], &v[r.clone()], &mut out[r]);
        if !b.soc {
            for i in 0..b.len {
                o[i] = u[i] * v[i];
            }
            continue;
        }
        o[0] = fdot(u, v);
        for i in 1..b.len {
            o[i] = u[0] * v[i] + v[0] * u[i];
        }
    }
}

/// The number of half-lines plus the number of cones: e'e.
pub(crate) fn degree(blocks: &[Block]) -> usize {
    blocks.iter().map(|b| if b.soc { 1 } else { b.len }).sum()
}

/// v += a e
pub(crate) fn add_e(blocks: &[Block], v: &mut [f64], a: f64) {
    for b in blocks {
        let n = if b.soc { 1 } else { b.len };
        v[b.off..b.off + n].iter_mut().for_each(|x| *x += a);
    }
}

/// inf { a : v + a e in K }; -infinity without cones
pub(crate) fn shift(blocks: &[Block], v: &[f64]) -> f64 {
    let mut a = f64::NEG_INFINITY;
    for b in blocks {
        let v = &v[b.off..b.off + b.len];
        if b.soc {
            a = a.max(norm(&v[1..]) - v[0]);
        } else {
            a = v.iter().fold(a, |a, x| a.max(-x));
        }
    }
    a
}

/// 2 w w' - J = I + u u' - v v' with u = r.u (1, e), v = r.v (-1, e), e = w_1 / ||w_1|| = r.inv w_1.
///
/// u and v are eigenvectors of 2 w w' - J, so they are orthogonal, and I - v v' is positive definite: SPEC.md, Section 4.
pub(crate) struct RankTwo {
    pub u: f64,
    pub v: f64,
    pub inv: f64,
}

pub(crate) fn rank_two(w: &[f64]) -> RankTwo {
    let n = norm(&w[1..]);
    // the eigenvalues are l and 1/l; l - 1 without a difference of nearly equal numbers
    let a = w[0] + n;
    let l = a * a;
    let lm1 = 2.0 * n * a;
    RankTwo { u: (0.5 * lm1).sqrt(), v: (0.5 * lm1 / l).sqrt(), inv: if n > 0.0 { 1.0 / n } else { 0.0 } }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dense(sc: &Scaling, b: &[Block], m: usize) -> Vec<Vec<f64>> {
        (0..m)
            .map(|j| {
                let mut e = vec![0.0; m];
                e[j] = 1.0;
                sc.mul(b, &mut e);
                e
            })
            .collect()
    }

    #[test]
    fn scaling_identities() {
        let b = [Block { off: 0, len: 2, soc: false }, Block { off: 2, len: 4, soc: true }, Block { off: 6, len: 2, soc: true }];
        let s = [1.0, 4.0, 3.0, 1.0, -2.0, 0.5, 1.0, 0.99];
        let z = [2.0, 0.25, 1.0, 0.3, 0.2, 0.6, 5.0, 4.0];
        let mut sc = Scaling::identity(&b, 8);
        assert!(sc.update(&b, &s, &z));
        let mut wz = z.to_vec();
        sc.mul(&b, &mut wz);
        let mut wl = wz.clone();
        sc.mul(&b, &mut wl);
        for i in 0..8 {
            assert!((wz[i] - sc.lambda[i]).abs() < 1e-13);
            assert!((wl[i] - s[i]).abs() < 1e-13, "W W z = s");
        }
        // the rank-two form of W^2
        let w = dense(&sc, &b, 8);
        for (k, bl) in b.iter().enumerate().filter(|x| x.1.soc) {
            let r = rank_two(&sc.w[bl.off..bl.off + bl.len]);
            let e = |i: usize| r.inv * sc.w[bl.off + i];
            let u: Vec<f64> = (0..bl.len).map(|i| r.u * if i == 0 { 1.0 } else { e(i) }).collect();
            let v: Vec<f64> = (0..bl.len).map(|i| r.v * if i == 0 { -1.0 } else { e(i) }).collect();
            assert!(fdot(&u, &v).abs() < 1e-13 && fdot(&v, &v) < 1.0);
            for i in 0..bl.len {
                for j in 0..bl.len {
                    let t: f64 = (0..8).map(|l| w[l][bl.off + i] * w[l][bl.off + j]).sum();
                    let q = sc.eta[k].powi(2) * (if i == j { 1.0 } else { 0.0 } + u[i] * u[j] - v[i] * v[j]);
                    assert!((q - t).abs() < 1e-11 * (1.0 + t.abs()));
                }
            }
        }
        // lambda o (lambda \ u) = u
        let u = [1.0, -2.0, 0.3, 4.0, 5.0, -6.0, 0.7, 8.0];
        let mut v = u.to_vec();
        sc.ldiv(&b, &mut v);
        let mut o = vec![0.0; 8];
        jordan(&b, &sc.lambda, &v, &mut o);
        for i in 0..8 {
            assert!((o[i] - u[i]).abs() < 1e-11);
        }
        // absorb: W times what it takes from the first is what it takes from the second
        let e: Vec<f64> = u.iter().map(|x| 1e-6 * x).collect();
        let (mut p, mut q) = (vec![0.0; 8], vec![0.0; 8]);
        sc.absorb(&b, &e, &mut p, &mut q);
        assert!(q.iter().zip(&e).all(|(q, e)| *q == -e));
        sc.mul(&b, &mut p);
        assert!(q.iter().zip(&p).all(|(q, p)| (q - p).abs() < 1e-18));
        let mut p = u.to_vec();
        sc.mul(&b, &mut p);
        sc.div(&b, &mut p);
        assert!(p.iter().zip(&u).all(|(p, u)| (p - u).abs() < 1e-12));
        // the step reaches the boundary
        let d = [1.0, -0.1, -1.0, 0.4, 0.3, -0.2, 0.1, -0.1];
        let a = sc.max_step(&b, &d);
        let p: Vec<f64> = sc.lambda.iter().zip(&d).map(|(l, d)| l + a * d).collect();
        assert!(shift(&b, &p).abs() < 1e-12);
    }

    /// With W = 1 and lambda = e the limit of SPEC.md, Section 4, is 1/1000: half-lines one by one, a cone by its norm.
    #[test]
    fn absorb_limit() {
        let b = [Block { off: 0, len: 2, soc: false }, Block { off: 2, len: 3, soc: true }];
        let sc = Scaling::identity(&b, 5);
        for (e, want) in [([9e-4, 1.1e-3, 0.0, 6e-4, 7e-4], [true, false, false, true, true]), ([2e-3, -9e-4, 0.0, 8e-4, 7e-4], [false, true, false, false, false])] {
            let (mut p, mut q) = ([0.0; 5], [0.0; 5]);
            sc.absorb(&b, &e, &mut p, &mut q);
            for i in 0..5 {
                let v = if want[i] { -e[i] } else { 0.0 };
                assert!(p[i] == v && q[i] == v, "{i} {p:?} {q:?}");
            }
        }
    }
}
