//! Broyden's good update: with QR factors, and with limited memory.

use crate::ctx::{Ctx, Halt, Point};
use crate::la::{axpy, dot, givens, norm2, Factor};
use crate::newton::{attempt, backtrack, Search, Seen, ALPHA};
use crate::{Status, StepKind};
use std::collections::VecDeque;

/// B = Q R; Q by columns, R by rows.
struct Qr {
    n: usize,
    q: Vec<f64>,
    r: Vec<f64>,
}

impl Qr {
    /// -B^-1 f.
    fn step(&self, f: &[f64]) -> Option<Vec<f64>> {
        let n = self.n;
        let mut s: Vec<f64> = self.q.chunks_exact(n).map(|c| -dot(c, f)).collect();
        for i in (0..n).rev() {
            let r = &self.r[i * n..(i + 1) * n];
            s[i] = (s[i] - dot(&r[i + 1..], &s[i + 1..])) / r[i];
        }
        crate::la::all_finite(&s).then_some(s)
    }
    /// B + (y - B s) s^T / s^T s.
    fn update(&mut self, s: &[f64], y: &[f64]) {
        let n = self.n;
        let size = norm2(s);
        let v: Vec<f64> = s.iter().map(|a| a / size).collect();
        // Q^T (y - B s) / |s|
        let mut w: Vec<f64> = (0..n)
            .map(|i| {
                let (q, r) = (&self.q[i * n..(i + 1) * n], &self.r[i * n..(i + 1) * n]);
                (dot(q, y) - dot(&r[i..], &s[i..])) / size
            })
            .collect();
        for i in (0..n - 1).rev() {
            let (c, s, r) = givens(w[i], w[i + 1]);
            (w[i], w[i + 1]) = (r, 0.0);
            self.rotate(i, c, s);
        }
        axpy(w[0], &v, &mut self.r[..n]);
        for i in 0..n - 1 {
            let (c, s, _) = givens(self.r[i * n + i], self.r[(i + 1) * n + i]);
            self.rotate(i, c, s);
            self.r[(i + 1) * n + i] = 0.0;
        }
    }
    /// Rows i, i + 1 of R and columns i, i + 1 of Q.
    fn rotate(&mut self, i: usize, c: f64, s: f64) {
        let n = self.n;
        for (m, from) in [(&mut self.r, i), (&mut self.q, 0)] {
            let (a, b) = m[i * n..(i + 2) * n].split_at_mut(n);
            for (x, y) in a[from..].iter_mut().zip(&mut b[from..]) {
                (*x, *y) = (c * *x + s * *y, c * *y - s * *x);
            }
        }
    }
}

/// The scaled s and y between two points.
fn difference(c: &Ctx, a: &Point, b: &Point) -> (Vec<f64>, Vec<f64>) {
    let s = a.x.iter().zip(&b.x).zip(&c.typx).map(|((a, b), t)| (b - a) / t).collect();
    let y = a.fs.iter().zip(&b.fs).map(|(a, b)| b - a).collect();
    (s, y)
}

pub(crate) fn dense(c: &mut Ctx) -> Result<Status, Halt> {
    if !c.started() {
        return Ok(Status::NonFinite);
    }
    let restart = if c.o.broyden_restart == 0 { c.n.saturating_mul(2) } else { c.o.broyden_restart };
    let mut b: Option<Qr> = None;
    let mut age = 0;
    let mut poor = false;
    loop {
        if c.converged() {
            return Ok(Status::Converged);
        }
        if c.iterations >= c.o.max_iter {
            return Ok(Status::IterationLimit);
        }
        let at = c.cur.clone();
        if age >= restart {
            b = None;
        }
        let mut taken = None;
        if let Some(q) = &b {
            if let Some(s) = q.step(&at.fs) {
                let d = c.unscale(&s);
                // |F| need not fall along this direction: only three tries, then a new Jacobian
                for lam in [1.0, 0.5, 0.1] {
                    let x: Vec<f64> = at.x.iter().zip(&d).map(|(a, b)| a + lam * b).collect();
                    let Some(p) = c.eval(x)? else { continue };
                    let r = p.norm / at.norm;
                    if r * r <= 1.0 - 2.0 * ALPHA * lam {
                        taken = Some((p, StepKind::Broyden, lam, r));
                        break;
                    }
                }
            }
        }
        let (p, kind, lam, r) = match taken {
            Some(t) => t,
            None => {
                if c.counts.jacobians > 0 {
                    c.counts.restarts += 1;
                }
                let Some(j) = c.jac(&at)? else { return Ok(Status::NonFinite) };
                let a = attempt(c, &j, poor)?;
                age = 0;
                b = match a.factor {
                    Some(Factor::Dense(f)) => {
                        let (q, r) = f.unpack(c.cancel)?;
                        Some(Qr { n: c.n, q, r })
                    }
                    _ => None,
                };
                match a.result {
                    Ok(t) => t,
                    Err(s) => return Ok(s),
                }
            }
        };
        poor = r > crate::newton::POOR;
        let (s, y) = difference(c, &at, &p);
        let small = c.accept(p, kind, lam);
        if small && !c.converged() {
            // a tiny step of an old matrix says nothing: ask a new Jacobian
            if kind != StepKind::Broyden {
                return Ok(Status::StepTooSmall);
            }
            b = None;
        }
        age += 1;
        if poor {
            b = None;
        } else if let Some(q) = &mut b {
            if norm2(&s) > 0.0 {
                q.update(&s, &y);
            }
        }
    }
}

pub(crate) fn limited(c: &mut Ctx) -> Result<Status, Halt> {
    if !c.started() {
        return Ok(Status::NonFinite);
    }
    // H = (I + u_k s_k^T) ... (I + u_1 s_1^T) H0
    let mut pairs: VecDeque<(Vec<f64>, Vec<f64>)> = VecDeque::new();
    let mut scale = 0.0f64;
    loop {
        if c.converged() {
            return Ok(Status::Converged);
        }
        if c.iterations >= c.o.max_iter {
            return Ok(Status::IterationLimit);
        }
        let at = c.cur.clone();
        if pairs.len() >= c.o.memory {
            pairs.clear();
            scale = 0.0;
        }
        let mut seen = Seen::default();
        let mut taken = None;
        if scale != 0.0 {
            if let Some(d) = apply(c, &pairs, scale, &at.fs)? {
                let d: Vec<f64> = c.unscale(&d).iter().map(|v| -v).collect();
                for lam in [1.0, 0.5, 0.1] {
                    let x: Vec<f64> = at.x.iter().zip(&d).map(|(a, b)| a + lam * b).collect();
                    let q = c.eval(x)?;
                    seen.note(&q);
                    let Some(q) = q else { continue };
                    let r = q.norm / at.norm;
                    if r * r <= 1.0 - 2.0 * ALPHA * lam {
                        taken = Some((q, lam));
                        break;
                    }
                }
            }
        }
        if taken.is_none() {
            if c.iterations > 0 {
                c.counts.restarts += 1;
            }
            pairs.clear();
            // the multiple a of P F for which |F - a J P F| is least; the slope of |F|^2 / 2 along -a P F is then
            // -(F.JPF)^2 / |JPF|^2. F is divided by its length first: J P F may overflow
            let u: Vec<f64> = at.fs.iter().map(|v| v / at.norm).collect();
            let Some(d) = c.precondition(&u)? else { return Ok(Status::LinearSolveFailed) };
            let jd = c.jv(&at, &d)?;
            let Some(jd) = jd else { return Ok(Status::NonFinite) };
            let l = norm2(&jd);
            let co = dot(&jd.iter().map(|v| v / l).collect::<Vec<_>>(), &u);
            scale = co / l;
            if scale.is_finite() && scale != 0.0 {
                let d: Vec<f64> = c.unscale(&d).iter().map(|v| -v * scale * at.norm).collect();
                if let Search::Taken(q, lam, _) = backtrack(c, &d, -co * co, 0.0, 0.0, &mut seen)? {
                    taken = Some((q, lam));
                }
            }
        }
        let Some((q, lam)) = taken else {
            let minimum = c.diagnose()?;
            return Ok(seen.status(minimum));
        };
        let (s, y) = difference(c, &at, &q);
        let small = c.accept(q, StepKind::Broyden, lam);
        if small && !c.converged() {
            return Ok(Status::StepTooSmall);
        }
        // u = (s - H y) / (s.H y)
        let hy = apply(c, &pairs, scale, &y)?;
        let new = hy.and_then(|hy| {
            let (t, size) = (dot(&s, &hy), norm2(&s));
            let u: Vec<f64> = s.iter().zip(&hy).map(|(a, b)| (a - b) / t).collect();
            (t.abs() > 1e-8 * size * norm2(&hy) && crate::la::all_finite(&u)).then_some(u)
        });
        match new {
            Some(u) => pairs.push_back((u, s)),
            None => scale = 0.0,
        }
    }
}

fn apply(
    c: &mut Ctx,
    pairs: &VecDeque<(Vec<f64>, Vec<f64>)>,
    scale: f64,
    v: &[f64],
) -> Result<Option<Vec<f64>>, Halt> {
    let Some(mut h) = c.precondition(v)? else { return Ok(None) };
    h.iter_mut().for_each(|a| *a *= scale);
    for (u, s) in pairs {
        c.worked(4 * v.len())?;
        let t = dot(s, &h);
        axpy(t, u, &mut h);
    }
    Ok(crate::la::all_finite(&h).then_some(h))
}
