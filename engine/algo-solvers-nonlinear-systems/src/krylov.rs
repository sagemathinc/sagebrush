//! Jacobian-free Newton-GMRES with the forcing terms of Eisenstat and Walker (choice 2).

use crate::ctx::{callback, Ctx, Halt, Point};
use crate::la::{all_finite, axpy, condition2, dot, givens, norm2};
use crate::newton::{Seen, ALPHA};
use crate::{Error, Status, StepKind};

impl Ctx<'_> {
    /// Js v (scaled), by the callback or by a forward difference.
    pub(crate) fn jv(&mut self, at: &Point, v: &[f64]) -> Result<Option<Vec<f64>>, Halt> {
        self.counts.jv += 1;
        let mut d = self.unscale(v);
        if self.o.user_jv {
            if (self.cancel)() {
                return Err(Error::Cancelled.into());
            }
            let mut out = vec![f64::NAN; self.n];
            let ok = callback(self.p.jv(&at.x, &d, &mut out), "jv")?;
            out.iter_mut().zip(&self.typf).for_each(|(a, t)| *a /= t);
            return Ok((ok && all_finite(&out)).then_some(out));
        }
        let size = norm2(v);
        if size == 0.0 {
            return Ok(Some(vec![0.0; self.n]));
        }
        let xs: Vec<f64> = at.x.iter().zip(&self.typx).map(|(x, t)| x / t).collect();
        let h = f64::EPSILON.sqrt() * norm2(&xs).max((self.n as f64).sqrt()) / size;
        for h in [h, -h] {
            d.iter_mut().zip(v).zip(&self.typx).for_each(|((d, v), t)| *d = h * v * t);
            let x = at.x.iter().zip(&d).map(|(a, b)| a + b).collect();
            if let Some(q) = self.eval(x)? {
                return Ok(Some(q.fs.iter().zip(&at.fs).map(|(a, b)| (a - b) / h).collect()));
            }
        }
        Ok(None)
    }

    /// P v at the current point, P the preconditioner or the identity (scaled variables).
    pub(crate) fn precondition(&mut self, v: &[f64]) -> Result<Option<Vec<f64>>, Halt> {
        if !self.o.use_preconditioner {
            return Ok(Some(v.to_vec()));
        }
        let raw: Vec<f64> = v.iter().zip(&self.typf).map(|(a, t)| a * t).collect();
        let mut out = vec![f64::NAN; self.n];
        let ok = callback(self.p.precondition(&self.cur.x, &raw, &mut out), "precondition")?;
        out.iter_mut().zip(&self.typx).for_each(|(a, t)| *a /= t);
        Ok((ok && all_finite(&out)).then_some(out))
    }
}

struct Linear {
    s: Vec<f64>,
    /// |F + J s| / |F| and s.J^T F / |F|^2
    eta: f64,
    slope: f64,
    condition: f64,
}

/// GMRES(m) for J s = -F with right preconditioning, until |F + J s| <= eta |F|.
fn gmres(c: &mut Ctx, at: &Point, eta: f64) -> Result<Option<Linear>, Halt> {
    let (n, m) = (c.n, c.o.gmres_m.min(c.n));
    let mut s = vec![0.0; n];
    let mut r: Vec<f64> = at.fs.iter().map(|v| -v / at.norm).collect();
    let mut rn = 1.0f64;
    let mut condition = 1.0;
    let mut js = vec![0.0; n];
    for _ in 0..c.o.gmres_cycles {
        let mut v: Vec<Vec<f64>> = vec![r.iter().map(|a| a / rn).collect()];
        // columns of R, the rotations, the right side
        let mut h: Vec<Vec<f64>> = Vec::new();
        let mut rot: Vec<(f64, f64)> = Vec::new();
        let mut g = vec![rn];
        for k in 0..m {
            if (c.cancel)() {
                return Err(Error::Cancelled.into());
            }
            let Some(z) = c.precondition(&v[k])? else { return Ok(None) };
            let Some(mut w) = c.jv(at, &z)? else { return Ok(None) };
            let before = norm2(&w);
            let mut col = vec![0.0; k + 1];
            for _ in 0..2 {
                for (hi, vi) in col.iter_mut().zip(&v) {
                    c.worked(4 * n)?;
                    let t = dot(vi, &w);
                    *hi += t;
                    axpy(-t, vi, &mut w);
                }
            }
            let next = norm2(&w);
            for (i, &(cs, sn)) in rot.iter().enumerate() {
                (col[i], col[i + 1]) = (cs * col[i] + sn * col[i + 1], cs * col[i + 1] - sn * col[i]);
            }
            let (cs, sn, d) = givens(col[k], next);
            if !(d.abs() > 1e-14 * before) {
                // J P v_k is in the span of the earlier columns: nothing to gain
                break;
            }
            col[k] = d;
            h.push(col);
            rot.push((cs, sn));
            let t = g[k];
            g[k] = cs * t;
            g.push(-sn * t);
            if (sn * t).abs() <= eta || next <= 1e-14 * before {
                break;
            }
            w.iter_mut().for_each(|a| *a /= next);
            v.push(w);
        }
        let k = h.len();
        if k == 0 {
            break;
        }
        let mut full = vec![0.0; k * k];
        for (j, col) in h.iter().enumerate() {
            full[j * k..j * k + j + 1].copy_from_slice(col);
        }
        condition = condition2(full, k, &mut |w| c.worked(w))?;
        let mut y = g[..k].to_vec();
        for j in (0..k).rev() {
            y[j] /= h[j][j];
            let yj = y[j];
            axpy(-yj, &h[j][..j], &mut y[..j]);
        }
        let mut u = vec![0.0; n];
        for (t, v) in y.iter().zip(&v) {
            c.worked(2 * n)?;
            axpy(*t, v, &mut u);
        }
        let Some(z) = c.precondition(&u)? else { return Ok(None) };
        axpy(1.0, &z, &mut s);
        // the true residual, by one more product
        let Some(t) = c.jv(at, &s)? else { return Ok(None) };
        js = t;
        let old = rn;
        r = js.iter().zip(&at.fs).map(|(a, f)| -(f / at.norm) - a).collect();
        rn = norm2(&r);
        if rn <= eta || !(rn < 0.999 * old) {
            break;
        }
    }
    let slope = js.iter().zip(&at.fs).map(|(a, f)| a * (f / at.norm)).sum();
    s.iter_mut().for_each(|a| *a *= at.norm);
    Ok(all_finite(&s).then_some(Linear { s, eta: rn, slope, condition }))
}

pub(crate) fn newton_krylov(c: &mut Ctx) -> Result<Status, Halt> {
    if !c.started() {
        return Ok(Status::NonFinite);
    }
    let mut eta = c.o.eta0.min(c.o.eta_max);
    loop {
        if c.converged() {
            if c.o.final_jacobian && c.cur.norm > 0.0 {
                // one more linear system, to 1e-3, for the error estimate
                let at = c.cur.clone();
                match gmres(c, &at, 1e-3) {
                    Ok(Some(l)) => {
                        c.condition = Some(l.condition);
                        let e = c.unscale(&l.s).iter().fold(0.0f64, |m, v| m.max(v.abs()));
                        c.error_estimate = (l.eta <= 1e-2).then_some(e);
                    }
                    Err(Halt::Error(e)) => return Err(e.into()),
                    _ => {}
                }
            }
            return Ok(Status::Converged);
        }
        if c.iterations >= c.o.max_iter {
            return Ok(Status::IterationLimit);
        }
        let at = c.cur.clone();
        let Some(l) = gmres(c, &at, eta)? else { return Ok(Status::NonFinite) };
        c.condition = Some(l.condition);
        if !(l.eta < 1.0 - 1e-6) {
            let minimum = c.diagnose()?;
            return Ok(if minimum { Status::LocalMinimum } else { Status::LinearSolveFailed });
        }
        // Algorithm INB: |F(x + t s)| <= (1 - 1e-4 t (1 - eta)) |F|
        let d = c.unscale(&l.s);
        let mut seen = Seen::default();
        let mut t = 1.0f64;
        let mut taken = None;
        for _ in 0..40 {
            let x: Vec<f64> = at.x.iter().zip(&d).map(|(a, b)| a + t * b).collect();
            if c.rel_step(&at.x, &x) == 0.0 {
                break;
            }
            let q = c.eval(x)?;
            seen.note(&q);
            let Some(q) = q else {
                t *= 0.5;
                continue;
            };
            let r = q.norm / at.norm;
            // the bound can round to 1
            if r < 1.0 && r <= 1.0 - ALPHA * t * (1.0 - l.eta) {
                taken = Some((q, t, r));
                break;
            }
            // the parabola through phi(0) = 1, phi'(0) and phi(t), phi = |F|^2 / |F_k|^2
            let slope = 2.0 * l.slope * t;
            let th = -slope / (2.0 * (r * r - 1.0 - slope));
            t *= if th.is_finite() { th.clamp(0.1, 0.5) } else { 0.1 };
        }
        let Some((q, t, r)) = taken else {
            let minimum = c.diagnose()?;
            return Ok(seen.status(minimum));
        };
        let (g, a) = (c.o.ew_gamma, c.o.ew_alpha);
        let keep = g * eta.powf(a);
        eta = g * r.powf(a);
        if keep > 0.1 {
            eta = eta.max(keep);
        }
        // no more accuracy than the stopping test needs
        let need = 0.5 * c.o.tol_f / q.norm;
        eta = eta.max(need).min(c.o.eta_max);
        if c.accept(q, StepKind::Krylov, t) && !c.converged() {
            return Ok(Status::StepTooSmall);
        }
    }
}
