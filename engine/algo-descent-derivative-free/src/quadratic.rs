//! Quadratic interpolation models with least Frobenius norm updating, bounds, two radii.
//! Written from M. J. D. Powell, "The BOBYQA algorithm for bound constrained optimization without
//! derivatives", DAMTP 2009/NA06; the numbers in brackets are its equations.

use crate::eval::{positive, sticky, Common, Error, Ev, Kind, Outcome, Problem, Progress, Status, Stop, Watch};
use std::cell::Cell;
use crate::la::{dot, exponent, norm, shifted};
use crate::trsbox::{linear_ball_box, next_delta, next_rho, trsbox};

/// Options of [`minimize_quadratic`].
#[derive(Debug, Clone, PartialEq)]
pub struct QuadraticOptions {
    pub common: Common,
    /// Number of interpolation points, n + 2 to (n + 1)(n + 2)/2, n the number of free variables.
    /// 0 means 2n + 1 (3 if n = 1).
    pub points: usize,
    /// First trust-region radius (scaled variables); lowered to half the narrowest bound gap.
    pub rho_begin: f64,
    /// Final lower bound of the radius.
    pub rho_end: f64,
}

impl Default for QuadraticOptions {
    fn default() -> Self {
        QuadraticOptions { common: Common::default(), points: 0, rho_begin: 1.0, rho_end: 1e-6 }
    }
}

/// Minimise with quadratic models inside bounds (or without).
pub fn minimize_quadratic(
    f: &mut dyn FnMut(&[f64]) -> f64,
    problem: &Problem<'_>,
    options: &QuadraticOptions,
    cancel: &dyn Fn() -> bool,
) -> Result<Outcome, Error> {
    minimize_quadratic_watched(f, problem, options, cancel, None)
}

/// [`minimize_quadratic`], and `watch` is called after each iteration.
pub fn minimize_quadratic_watched(
    f: &mut dyn FnMut(&[f64]) -> f64,
    problem: &Problem<'_>,
    options: &QuadraticOptions,
    cancel: &dyn Fn() -> bool,
    watch: Option<Watch<'_>>,
) -> Result<Outcome, Error> {
    let o = options;
    if !positive(o.rho_begin) {
        return Err(Error::BadOption("rho_begin"));
    }
    if !(positive(o.rho_end) && o.rho_end <= o.rho_begin) {
        return Err(Error::BadOption("rho_end"));
    }
    // (as a function of this one's: the borrows of `ev` are shorter than the caller's)
    let mut tell = watch.map(|w| move |now: &Progress<'_>| w(now));
    let hit = Cell::new(false);
    let cancel = &sticky(cancel, &hit);
    let mut raw = |x: &[f64], out: &mut [f64]| out[0] = f(x);
    let mut ev = Ev::new(&mut raw, cancel, Kind::Scalar, 1, problem, &o.common)?;
    ev.watch = tell.as_mut().map(|t| t as Watch<'_>);
    let n = ev.n();
    let full = (n + 1).checked_mul(n + 2).ok_or(Error::TooLarge)? / 2;
    let m = if o.points == 0 { (2 * n + 1).max(n + 2).min(full) } else { o.points };
    if n > 0 && (m < n + 2 || m > full) {
        return Err(Error::BadOption("points"));
    }
    if n > 0 && entries(m, n).is_none() {
        return Err(Error::TooLarge);
    }
    let rho = begin_radius(&ev, o.rho_begin);
    if !(rho > 0.0) {
        return Err(Error::BadBounds);
    }
    // The model has second differences of f divided by squares of radii, and the inverse matrix fourth powers of them: with
    // the first radius near 1 they are in the range of a double whenever f is.
    let k = ev.set_unit(exponent(&[rho]));
    let (rho, end) = (shifted(rho, -k), shifted(o.rho_end, -k).max(f64::MIN_POSITIVE));
    let mut x = ev.start.clone();
    let status = match ev.begin(&mut x)? {
        Err(s) => s,
        Ok(_) if n == 0 => Status::Converged,
        Ok(f0) => Model::run(&mut ev, x, f0, m, rho, end.min(rho)).and_then(|s| ev.watched().map(|_| s)).unwrap_or_else(|s| s),
    };
    Ok(ev.finish(status))
}

/// Half the narrowest gap between bounds, or `r` if that is smaller.
pub(crate) fn begin_radius(ev: &Ev<'_>, r: f64) -> f64 {
    ev.lo.iter().zip(&ev.hi).fold(r, |m, (a, b)| m.min(0.5 * b - 0.5 * a))
}

/// Bytes of the two largest matrices, B and Z, if an address can count them (32 bits on wasm32).
fn entries(m: usize, n: usize) -> Option<usize> {
    m.checked_add(n)?.checked_mul(n)?.checked_add(m.checked_mul(m - n - 1)?)?.checked_mul(8).filter(|v| *v <= isize::MAX as usize)
}

struct Model {
    n: usize,
    m: usize,
    /// Origin; all other points are relative to it.
    x0: Vec<f64>,
    sl: Vec<f64>,
    su: Vec<f64>,
    y: Vec<Vec<f64>>,
    f: Vec<f64>,
    /// Was f finite at the point (or is f[j] a replacement)?
    known: Vec<bool>,
    k: usize,
    /// Columns 2.. of the first m and the last n rows of H (BMAT in the report).
    b: Vec<Vec<f64>>,
    /// Omega = Z Z^T; rows of Z.
    z: Vec<Vec<f64>>,
    /// Gradient at y[k].
    g: Vec<f64>,
    hq: Vec<Vec<f64>>,
    pq: Vec<f64>,
}

/// H w - e_k for the point y[k] + d (first m, then last n components), beta, and the point.
struct Trial {
    v: Vec<f64>,
    beta: f64,
    x: Vec<f64>,
}

fn axpy(a: f64, x: &[f64], y: &mut [f64]) {
    for (p, q) in y.iter_mut().zip(x) {
        *p += a * q;
    }
}

/// p and q of equation (2.4) for the extra point number j (0-based, j >= 2n + 1), 0-based.
fn pair(j: usize, n: usize) -> (usize, usize) {
    let e = j - 2 * n - 1;
    let (p, l) = (e % n, e / n + 1);
    (p, (p + l) % n)
}

impl Model {
    /// The offsets alpha_i and beta_i of section 5, which keep every point in the box wherever x is.
    fn offsets(x: &[f64], sl: &[f64], su: &[f64], delta: f64) -> (Vec<f64>, Vec<f64>) {
        let mut a = Vec::with_capacity(x.len());
        let mut b = Vec::with_capacity(x.len());
        for i in 0..x.len() {
            let r = delta.min(0.5 * su[i] - 0.5 * sl[i]);
            let (up, down) = (su[i] - x[i], x[i] - sl[i]);
            if up >= r && down >= r {
                a.push(r);
                b.push(-r);
            } else if up >= down {
                a.push(r);
                b.push(if down >= 0.5 * r { -down } else { 0.5 * r });
            } else {
                a.push(-r);
                b.push(if up >= 0.5 * r { up } else { -0.5 * r });
            }
        }
        (a, b)
    }

    /// The points (2.10), (2.3) relative to their centre.
    fn stencil(n: usize, m: usize, a: &[f64], b: &[f64]) -> Vec<Vec<f64>> {
        let mut y = vec![vec![0.0; n]; m];
        for (j, r) in y.iter_mut().enumerate().skip(1) {
            if j <= n {
                r[j - 1] = a[j - 1];
            } else if j <= 2 * n {
                r[j - n - 1] = b[j - n - 1];
            } else {
                let (p, q) = pair(j, n);
                r[p] = a[p];
                r[q] = a[q];
            }
        }
        y
    }

    /// The inverse matrix for the stencil: (2.11) to (2.15).
    fn fresh_inverse(&mut self, a: &[f64], b: &[f64]) {
        let (n, m) = (self.n, self.m);
        self.b = vec![vec![0.0; n]; m + n];
        self.z = vec![vec![0.0; m - n - 1]; m];
        let r2 = 2.0f64.sqrt();
        for i in 0..n {
            if n + i + 1 < m {
                self.b[0][i] = -1.0 / a[i] - 1.0 / b[i];
                self.b[i + 1][i] = b[i] / a[i] / (b[i] - a[i]);
                self.b[n + i + 1][i] = a[i] / b[i] / (a[i] - b[i]);
                self.z[0][i] = r2 / a[i] / b[i];
                self.z[i + 1][i] = r2 / a[i] / (b[i] - a[i]);
                self.z[n + i + 1][i] = r2 / b[i] / (a[i] - b[i]);
            } else {
                self.b[0][i] = -1.0 / a[i];
                self.b[i + 1][i] = 1.0 / a[i];
                self.b[m + i][i] = -0.5 * a[i] * a[i];
            }
        }
        for j in 2 * n + 1..m {
            let (p, q) = pair(j, n);
            let l = j - n - 1;
            let v = 1.0 / a[p] / a[q];
            self.z[0][l] = v;
            self.z[j][l] = v;
            self.z[p + 1][l] = -v;
            self.z[q + 1][l] = -v;
        }
    }

    fn absolute(&self, ev: &Ev<'_>, x: &[f64]) -> Vec<f64> {
        (0..self.n)
            .map(|i| {
                if x[i] <= self.sl[i] {
                    ev.lo[i]
                } else if x[i] >= self.su[i] {
                    ev.hi[i]
                } else {
                    self.x0[i] + x[i]
                }
            })
            .collect()
    }

    /// Replaces an infinite value so that the model rises towards the point.
    fn tame(&self, f: f64, extra: f64) -> f64 {
        if f.is_finite() {
            return f;
        }
        let best = self.f[self.k];
        let top = self.f.iter().filter(|v| v.is_finite()).fold(best, |a, b| a.max(*b));
        let rise = (top - best).max(extra.abs());
        let v = best + if rise > 0.0 && rise.is_finite() { 8.0 * rise } else { best.abs().max(1.0) };
        if v.is_finite() {
            v
        } else {
            f64::MAX
        }
    }

    fn hess(&self, v: &[f64]) -> Vec<f64> {
        let mut r: Vec<f64> = self.hq.iter().map(|h| dot(h, v)).collect();
        for (p, y) in self.pq.iter().zip(&self.y) {
            if *p != 0.0 {
                axpy(p * dot(y, v), y, &mut r);
            }
        }
        r
    }

    /// Column t of Omega.
    fn omega(&self, t: usize) -> Vec<f64> {
        self.z.iter().map(|r| dot(r, &self.z[t])).collect()
    }

    fn farthest(&self) -> (usize, f64) {
        let mut best = (0, -1.0);
        for j in 0..self.m {
            let d = crate::la::dist(&self.y[j], &self.y[self.k]);
            if d > best.1 {
                best = (j, d);
            }
        }
        best
    }

    /// (4.10) to (4.13) for the point y[k] + d.
    fn trial(&self, d: &[f64]) -> Trial {
        let (n, m) = (self.n, self.m);
        let xo = &self.y[self.k];
        let mut w = Vec::with_capacity(m);
        for y in &self.y {
            let (a, b) = (dot(y, xo), dot(y, d));
            w.push(b * (a + 0.5 * b));
        }
        let mut zw = vec![0.0; m - n - 1];
        let mut bw = vec![0.0; n];
        for j in 0..m {
            axpy(w[j], &self.z[j], &mut zw);
            axpy(w[j], &self.b[j], &mut bw);
        }
        let mut v = Vec::with_capacity(m + n);
        let mut quad = dot(&zw, &zw);
        for j in 0..m {
            v.push(dot(&self.z[j], &zw) + dot(&self.b[j], d));
        }
        for i in 0..n {
            // Upsilon is symmetric; its rows are the last n rows of b.
            let u = dot(&self.b[m + i], d);
            quad += d[i] * (2.0 * bw[i] + u);
            v.push(bw[i] + u);
        }
        let (dx, dd, xx) = (dot(d, xo), dot(d, d), dot(xo, xo));
        let beta = dx * dx + dd * (xx + 2.0 * dx + 0.5 * dd) - quad;
        // A step that reaches a bound lands exactly on it.
        let x = (0..n)
            .map(|i| {
                if d[i] >= self.su[i] - xo[i] {
                    self.su[i]
                } else if d[i] <= self.sl[i] - xo[i] {
                    self.sl[i]
                } else {
                    xo[i] + d[i]
                }
            })
            .collect();
        Trial { v, beta, x }
    }

    /// e_t^T H w.
    fn tau(&self, tr: &Trial, t: usize) -> f64 {
        tr.v[t] + if t == self.k { 1.0 } else { 0.0 }
    }

    /// The t that maximises the weighted denominator (6.1), distances taken from `to`.
    fn choose(&self, tr: &Trial, to: &[f64], delta: f64, keep: bool) -> Option<(usize, f64, f64)> {
        let mut best: Option<(usize, f64, f64)> = None;
        let mut top = 0.0;
        for t in 0..self.m {
            if keep && t == self.k {
                continue;
            }
            let alpha = dot(&self.z[t], &self.z[t]);
            let tau = self.tau(tr, t);
            let den = alpha * tr.beta + tau * tau;
            let far = crate::la::dist(&self.y[t], to) / delta;
            let score = (far * far).max(1.0) * den;
            if score > top {
                top = score;
                best = Some((t, den, tau));
            }
        }
        best
    }

    /// Replace y[t] by the trial point in the inverse matrix: (4.9), (4.14).
    fn update_inverse(&mut self, t: usize, tr: &Trial, den: f64) {
        let (n, m) = (self.n, self.m);
        let tau = self.tau(tr, t);
        let mut h = self.omega(t);
        h.extend_from_slice(&self.b[t]);
        let alpha = h[t];
        // e_t - H w
        let mut e: Vec<f64> = tr.v.iter().map(|v| -v).collect();
        e[self.k] -= 1.0;
        e[t] += 1.0;
        for j in 0..m + n {
            let (p, q) = ((alpha * e[j] + tau * h[j]) / den, (tau * e[j] - tr.beta * h[j]) / den);
            for i in 0..n {
                self.b[j][i] += p * e[m + i] + q * h[m + i];
            }
        }
        // Rotate the t-th row of Z into its first column.
        for c in 1..m - n - 1 {
            let (a, b) = (self.z[t][0], self.z[t][c]);
            if b == 0.0 {
                continue;
            }
            let r = a.hypot(b);
            let (co, si) = (a / r, b / r);
            for row in self.z.iter_mut() {
                let (u, v) = (row[0], row[c]);
                row[0] = co * u + si * v;
                row[c] = co * v - si * u;
            }
            self.z[t][c] = 0.0;
        }
        let zt = self.z[t][0];
        let s = den.sqrt();
        for j in 0..m {
            self.z[j][0] = (tau * self.z[j][0] + e[j] * zt) / s;
        }
    }

    /// The model part of the replacement, after `update_inverse`: (4.1) to (4.8).
    fn replace(&mut self, t: usize, tr: &Trial, f: f64, model: f64, d: &[f64]) {
        let n = self.n;
        let p = self.pq[t];
        for i in 0..n {
            let c = p * self.y[t][i];
            if c != 0.0 {
                let row = self.y[t].clone();
                axpy(c, &row, &mut self.hq[i]);
            }
        }
        self.pq[t] = 0.0;
        let xo = self.y[self.k].clone();
        let fo = self.f[self.k];
        self.y[t].copy_from_slice(&tr.x);
        self.f[t] = f;
        let diff = (f - fo) - model;
        let lam = self.omega(t);
        let bt = self.b[t].clone();
        axpy(diff, &bt, &mut self.g);
        for j in 0..self.m {
            let l = diff * lam[j];
            self.pq[j] += l;
            axpy(l * dot(&self.y[j], &xo), &self.y[j], &mut self.g);
        }
        if f < fo {
            let hd = self.hess(d);
            axpy(1.0, &hd, &mut self.g);
            self.k = t;
        } else if t == self.k {
            // Only possible for f < fo by the choice of t.
            self.k = (0..self.m).fold(0, |a, b| if self.f[b] < self.f[a] { b } else { a });
        }
    }

    /// Move the origin to y[k] in the second derivatives and the points: (5.3).
    fn shift_points(&mut self, ev: &Ev<'_>) -> Vec<f64> {
        let s = self.y[self.k].clone();
        let mut w = vec![0.0; self.n];
        for (p, y) in self.pq.iter().zip(&self.y) {
            axpy(*p, y, &mut w);
        }
        axpy(-0.5 * self.pq.iter().sum::<f64>(), &s, &mut w);
        for i in 0..self.n {
            for j in 0..self.n {
                self.hq[i][j] += w[i] * s[j] + s[i] * w[j];
            }
        }
        self.x0 = self.absolute(ev, &s);
        for i in 0..self.n {
            self.sl[i] = ev.lo[i] - self.x0[i];
            self.su[i] = ev.hi[i] - self.x0[i];
        }
        for y in self.y.iter_mut() {
            axpy(-1.0, &s, y);
        }
        s
    }

    /// Shift of origin with the inverse matrix: (6.14) to (6.16).
    fn shift(&mut self, ev: &Ev<'_>) {
        let (n, m) = (self.n, self.m);
        let s = self.y[self.k].clone();
        let ss = dot(&s, &s);
        // Rows of Gamma^T.
        let gam: Vec<Vec<f64>> = self
            .y
            .iter()
            .map(|y| {
                let c: Vec<f64> = y.iter().zip(&s).map(|(a, b)| a - 0.5 * b).collect();
                let q = dot(&s, &c);
                c.iter().zip(&s).map(|(a, b)| q * a + 0.25 * ss * b).collect()
            })
            .collect();
        let mut zg = vec![vec![0.0; n]; m - n - 1];
        for j in 0..m {
            if (ev.cancel)() {
                return;
            }
            for (c, r) in zg.iter_mut().enumerate() {
                axpy(self.z[j][c], &gam[j], r);
            }
        }
        // Upsilon += Gamma Xi^T + (Xi + Gamma Omega) Gamma^T
        let mut add = vec![vec![0.0; n]; n];
        for j in 0..m {
            if (ev.cancel)() {
                return;
            }
            let old = self.b[j].clone();
            for (c, r) in zg.iter().enumerate() {
                axpy(self.z[j][c], r, &mut self.b[j]);
            }
            for i in 0..n {
                axpy(gam[j][i], &old, &mut add[i]);
                axpy(self.b[j][i], &gam[j], &mut add[i]);
            }
        }
        for i in 0..n {
            axpy(1.0, &add[i], &mut self.b[m + i]);
        }
        self.shift_points(ev);
    }

    fn start(ev: &mut Ev<'_>, x: Vec<f64>, f0: f64, m: usize, rho: f64) -> Result<Model, Stop> {
        let n = x.len();
        let sl: Vec<f64> = ev.lo.iter().zip(&x).map(|(a, b)| a - b).collect();
        let su: Vec<f64> = ev.hi.iter().zip(&x).map(|(a, b)| a - b).collect();
        let (mut a, mut b) = Model::offsets(&vec![0.0; n], &sl, &su, rho);
        let mut s = Model {
            n,
            m,
            x0: x,
            sl,
            su,
            y: Model::stencil(n, m, &a, &b),
            f: vec![f0; m],
            known: vec![true; m],
            k: 0,
            b: Vec::new(),
            z: Vec::new(),
            g: vec![0.0; n],
            hq: vec![vec![0.0; n]; n],
            pq: vec![0.0; m],
        };
        for j in 1..m.min(2 * n + 1) {
            let mut u = s.absolute(ev, &s.y[j]);
            s.f[j] = ev.at(&mut u)?;
        }
        if m > 2 * n + 1 {
            for i in 0..n {
                if a[i] * b[i] < 0.0 && s.f[n + i + 1] < s.f[i + 1] {
                    s.f.swap(i + 1, n + i + 1);
                    std::mem::swap(&mut a[i], &mut b[i]);
                }
            }
            s.y = Model::stencil(n, m, &a, &b);
            for j in 2 * n + 1..m {
                let mut u = s.absolute(ev, &s.y[j]);
                s.f[j] = ev.at(&mut u)?;
            }
        }
        // Infinite values: tame them relative to the finite ones.
        let raw = s.f.clone();
        s.k = (0..m).fold(0, |p, q| if raw[q] < raw[p] { q } else { p });
        for j in 0..m {
            s.f[j] = s.tame(raw[j], 0.0);
            s.known[j] = raw[j].is_finite();
        }
        for i in 0..n {
            let da = (s.f[i + 1] - s.f[0]) / a[i];
            if n + i + 1 < m {
                let db = (s.f[n + i + 1] - s.f[0]) / b[i];
                let h = 2.0 * (da - db) / (a[i] - b[i]);
                s.hq[i][i] = h;
                s.g[i] = da - 0.5 * h * a[i];
            } else {
                s.g[i] = da;
            }
        }
        for j in 2 * n + 1..m {
            let (p, q) = pair(j, n);
            let h = ((s.f[j] - s.f[p + 1]) - (s.f[q + 1] - s.f[0])) / a[p] / a[q];
            s.hq[p][q] = h;
            s.hq[q][p] = h;
        }
        let xk = s.y[s.k].clone();
        let hd = s.hess(&xk);
        axpy(1.0, &hd, &mut s.g);
        s.fresh_inverse(&a, &b);
        Ok(s)
    }

    /// Section 5: rebuild the inverse matrix, keeping as many points as is safe.  Returns the number of
    /// new points.
    fn rescue(&mut self, ev: &mut Ev<'_>, delta: f64) -> Result<usize, Stop> {
        let (n, m) = (self.n, self.m);
        self.shift_points(ev);
        let (a, b) = Model::offsets(&vec![0.0; n], &self.sl, &self.su, delta);
        let old_y = std::mem::replace(&mut self.y, Model::stencil(n, m, &a, &b));
        let old_f = self.f.clone();
        let old_known = self.known.clone();
        let old_pq = self.pq.clone();
        let old_k = self.k;
        self.k = 0;
        self.fresh_inverse(&a, &b);
        let mut src: Vec<Option<usize>> = vec![None; m];
        src[0] = Some(old_k);
        let mut score: Vec<f64> = old_y.iter().map(|y| norm(y)).collect();
        let top = score.iter().fold(0.0f64, |p, q| p.max(*q));
        score[old_k] = 0.0;
        let mut tried = vec![false; m];
        loop {
            if (ev.cancel)() {
                return Err(Status::Cancelled);
            }
            let mut l = m;
            for j in 0..m {
                if score[j] > 0.0 && (l == m || score[j] < score[l]) {
                    l = j;
                }
            }
            if l == m || tried[l] {
                break;
            }
            let tr = self.trial(&old_y[l]);
            let mut best = (m, 0.0);
            let mut need = 0.0f64;
            for t in 1..m {
                let tau = self.tau(&tr, t);
                need = need.max(tau * tau);
                if src[t].is_none() {
                    let den = dot(&self.z[t], &self.z[t]) * tr.beta + tau * tau;
                    if den > best.1 {
                        best = (t, den);
                    }
                }
            }
            if best.0 < m && best.1 > 0.01 * need {
                self.update_inverse(best.0, &tr, best.1);
                self.y[best.0].copy_from_slice(&old_y[l]);
                src[best.0] = Some(l);
                score[l] = 0.0;
                tried.iter_mut().for_each(|t| *t = false);
            } else {
                tried[l] = true;
                score[l] += top;
            }
        }
        let mut kept = vec![false; m];
        for t in 0..m {
            match src[t] {
                Some(l) => {
                    self.f[t] = old_f[l];
                    self.known[t] = old_known[l];
                    self.pq[t] = old_pq[l];
                    kept[l] = true;
                }
                None => self.pq[t] = 0.0,
            }
        }
        for l in 0..m {
            if !kept[l] && old_pq[l] != 0.0 {
                for i in 0..n {
                    axpy(old_pq[l] * old_y[l][i], &old_y[l], &mut self.hq[i]);
                }
            }
        }
        let mut fresh = 0;
        for t in 0..m {
            if src[t].is_some() {
                continue;
            }
            fresh += 1;
            let mut u = self.absolute(ev, &self.y[t]);
            let raw = ev.at(&mut u)?;
            self.known[t] = raw.is_finite();
            let d: Vec<f64> = self.y[t].iter().zip(&self.y[self.k]).map(|(p, q)| p - q).collect();
            let model = dot(&self.g, &d) + 0.5 * dot(&d, &self.hess(&d));
            self.f[t] = self.f[self.k];
            let f = self.tame(raw, model);
            // (5.12): add a multiple of the t-th Lagrange function; its gradient at y[k] is needed.
            let diff = (f - self.f[self.k]) - model;
            let lam = self.omega(t);
            let xo = self.y[self.k].clone();
            let bt = self.b[t].clone();
            axpy(diff, &bt, &mut self.g);
            for j in 0..m {
                self.pq[j] += diff * lam[j];
                axpy(diff * lam[j] * dot(&self.y[j], &xo), &self.y[j], &mut self.g);
            }
            self.f[t] = f;
            if f < self.f[self.k] {
                let hd = self.hess(&d);
                axpy(1.0, &hd, &mut self.g);
                self.k = t;
            }
        }
        Ok(fresh)
    }

    /// The step of an "alternative" iteration for the point t: (3.11) to (3.15).
    fn altmov(&self, t: usize, delta: f64) -> (Vec<f64>, Vec<f64>, f64) {
        let n = self.n;
        let xo = &self.y[self.k];
        let lam = self.omega(t);
        let alpha = lam[t];
        let hess = |v: &[f64]| {
            let mut r = vec![0.0; n];
            for j in 0..self.m {
                axpy(lam[j] * dot(&self.y[j], v), &self.y[j], &mut r);
            }
            r
        };
        let mut g = hess(xo);
        axpy(1.0, &self.b[t], &mut g);
        let sl: Vec<f64> = self.sl.iter().zip(xo).map(|(a, b)| (a - b).min(0.0)).collect();
        let su: Vec<f64> = self.su.iter().zip(xo).map(|(a, b)| (a - b).max(0.0)).collect();
        let mut best = (vec![0.0; n], -1.0);
        for j in 0..self.m {
            if j == self.k {
                continue;
            }
            let e: Vec<f64> = self.y[j].iter().zip(xo).map(|(a, b)| a - b).collect();
            let len = norm(&e);
            if !(len > 0.0) {
                continue;
            }
            let (mut lo, mut hi) = (-delta / len, delta / len);
            for i in 0..n {
                if e[i] > 0.0 {
                    lo = lo.max(sl[i] / e[i]);
                    hi = hi.min(su[i] / e[i]);
                } else if e[i] < 0.0 {
                    lo = lo.max(su[i] / e[i]);
                    hi = hi.min(sl[i] / e[i]);
                }
            }
            let slope = dot(&g, &e);
            let curve = if j == t { 1.0 } else { 0.0 } - slope;
            let phi = |a: f64| a * (slope + a * curve);
            let mut c = if phi(lo).abs() > phi(hi).abs() { lo } else { hi };
            let peak = -0.5 * slope / curve;
            if peak > lo && peak < hi && phi(peak).abs() > phi(c).abs() {
                c = peak;
            }
            let v = phi(c) * phi(c);
            let q = c * (1.0 - c) * len * len;
            let score = v * (0.5 * alpha * q * q + v);
            if score > best.1 {
                best = (e.iter().map(|a| c * a).collect(), score);
            }
        }
        // Two Cauchy steps.
        let mut cauchy = (vec![0.0; n], 0.0);
        for sign in [1.0, -1.0] {
            let gs: Vec<f64> = g.iter().map(|v| sign * v).collect();
            let s = linear_ball_box(&gs, &sl, &su, delta);
            let (p, q) = (dot(&g, &s), dot(&s, &hess(&s)));
            let phi = |a: f64| a * (p + 0.5 * a * q);
            let mut c = 1.0;
            let peak = -p / q;
            if peak > 0.0 && peak < 1.0 && phi(peak).abs() > phi(1.0).abs() {
                c = peak;
            }
            let v = phi(c).abs();
            if v > cauchy.1 {
                cauchy = (s.iter().map(|a| c * a).collect(), v);
            }
        }
        (best.0, cauchy.0, cauchy.1)
    }

    /// The model Q^alt of section 6: gradient at y[k] and multipliers.
    fn plain_model(&self) -> (Vec<f64>, Vec<f64>) {
        let r: Vec<f64> = self.f.iter().map(|f| f - self.f[self.k]).collect();
        let mut zr = vec![0.0; self.m - self.n - 1];
        let mut g = vec![0.0; self.n];
        for j in 0..self.m {
            axpy(r[j], &self.z[j], &mut zr);
            axpy(r[j], &self.b[j], &mut g);
        }
        let p: Vec<f64> = self.z.iter().map(|z| dot(z, &zr)).collect();
        for j in 0..self.m {
            axpy(p[j] * dot(&self.y[j], &self.y[self.k]), &self.y[j], &mut g);
        }
        (g, p)
    }

    /// The gradient without the parts that point out of the box.
    fn projected(&self, g: &[f64]) -> Vec<f64> {
        let x = &self.y[self.k];
        (0..self.n)
            .map(|i| {
                if x[i] <= self.sl[i] {
                    g[i].min(0.0)
                } else if x[i] >= self.su[i] {
                    g[i].max(0.0)
                } else {
                    g[i]
                }
            })
            .collect()
    }

    /// Conditions (6.10) and (6.11) for keeping the short step d as a sign of convergence.
    fn accurate(&self, err: f64, rho: f64, d: &[f64], curvature: f64) -> bool {
        if curvature.is_finite() && err > 0.125 * rho * rho * curvature {
            return false;
        }
        let hd = self.hess(d);
        let x = &self.y[self.k];
        for i in 0..self.n {
            let p = x[i] + d[i];
            let dir = if p <= self.sl[i] {
                rho
            } else if p >= self.su[i] {
                -rho
            } else {
                continue;
            };
            let first = dir * (self.g[i] + hd[i]);
            let diag = self.hq[i][i] + self.pq.iter().zip(&self.y).map(|(p, y)| p * y[i] * y[i]).sum::<f64>();
            if err > first.max(first + 0.5 * rho * rho * diag) {
                return false;
            }
        }
        true
    }

    fn healthy(&self) -> bool {
        self.g.iter().all(|v| v.is_finite()) && self.pq.iter().all(|v| v.is_finite())
    }

    fn run(ev: &mut Ev<'_>, x: Vec<f64>, f0: f64, m: usize, rho0: f64, end: f64) -> Result<Status, Stop> {
        ev.radius = rho0;
        let mut s = Model::start(ev, x, f0, m, rho0)?;
        let (mut rho, mut delta) = (rho0, rho0);
        let mut errors: Vec<(f64, f64)> = Vec::new();
        let mut plain_count = 0;
        // A repair that changed no point would be repeated for ever.
        let mut last_fresh = 1usize;
        loop {
            if ev.iters > 0 {
                ev.watched()?;
            }
            ev.next_iter()?;
            ev.radius = rho;
            if !s.healthy() {
                return Ok(Status::Stalled);
            }
            if ev.is_noise(&s.f) {
                return Ok(Status::NoiseLevel);
            }
            let step = s.trust_step(delta, ev.cancel)?;
            // Not above delta, which could only be rounding: see `run` in linear.rs.
            let len = norm(&step.d).min(delta);
            if !len.is_finite() {
                return Ok(Status::Stalled);
            }
            let mut finished = false;
            let mut geometry = false;
            if len < 0.5 * rho || !(step.change < 0.0) {
                let far = s.farthest().1;
                delta = (0.1 * delta).min(0.5 * far);
                if delta <= 1.5 * rho {
                    delta = rho;
                }
                finished = far <= 10.0 * rho
                    || (errors.len() == 3
                        && errors.iter().all(|e| e.1 <= rho)
                        && s.accurate(errors.iter().fold(0.0f64, |a, e| a.max(e.0)), rho, &step.d, step.curvature));
                geometry = !finished;
            } else {
                let xo = s.y[s.k].clone();
                if len * len <= 1e-3 * dot(&xo, &xo) {
                    s.shift(ev);
                }
                let tr = s.trial(&step.d);
                let pick = s.choose(&tr, &s.y[s.k], delta, true);
                let good = pick.filter(|p| p.1 > 0.5 * p.2 * p.2);
                let Some(mut pick) = good else {
                    if last_fresh == 0 {
                        return Ok(Status::Stalled);
                    }
                    last_fresh = s.rescue(ev, delta)?;
                    ev.restarts += 1;
                    errors.clear();
                    continue;
                };
                last_fresh = 1;
                let mut u = s.absolute(ev, &tr.x);
                let raw = ev.at(&mut u)?;
                let f = s.tame(raw, step.change);
                let gain = s.f[s.k] - f;
                let ratio = gain / -step.change;
                remember(&mut errors, (-gain - step.change).abs(), len);
                delta = next_delta(ratio, delta, len, rho);
                if gain > 0.0 {
                    if let Some(p) = s.choose(&tr, &tr.x, delta, false) {
                        if p.1 > 0.5 * p.2 * p.2 {
                            pick = p;
                        }
                    }
                }
                s.update_inverse(pick.0, &tr, pick.1);
                s.replace(pick.0, &tr, f, step.change, &step.d);
                s.known[pick.0] = raw.is_finite();
                let (pg, pp) = s.plain_model();
                if much_shorter(&s.projected(&pg), &s.projected(&s.g)) {
                    plain_count += 1;
                } else {
                    plain_count = 0;
                }
                if plain_count >= 3 {
                    s.g = pg;
                    s.pq = pp;
                    s.hq.iter_mut().flatten().for_each(|v| *v = 0.0);
                    plain_count = 0;
                }
                if ratio < 0.1 {
                    if s.farthest().1 > (2.0 * delta).max(10.0 * rho) {
                        geometry = true;
                    } else if !(gain > 0.0) && len.max(delta) <= rho {
                        finished = true;
                    }
                }
            }
            if geometry && !s.geometry_step(ev, delta, rho, &mut errors)? {
                if last_fresh == 0 {
                    return Ok(Status::Stalled);
                }
                last_fresh = s.rescue(ev, delta)?;
                ev.restarts += 1;
                errors.clear();
                continue;
            }
            if finished {
                if rho <= end {
                    if len < 0.5 * rho && len > 0.0 && step.change < 0.0 {
                        let x: Vec<f64> = s.y[s.k].iter().zip(&step.d).map(|(a, b)| a + b).collect();
                        let mut u = s.absolute(ev, &x);
                        ev.at(&mut u)?;
                    }
                    let u = s.absolute(ev, &s.y[s.k]);
                    let around = (0..m).any(|j| j != s.k && s.known[j]);
                    return Ok(if around && ev.resolved(&u, rho) { Status::Converged } else { Status::Stalled });
                }
                let next = next_rho(rho, end);
                delta = (0.5 * rho).max(next);
                rho = next;
            }
        }
    }

    fn trust_step(&self, delta: f64, cancel: &dyn Fn() -> bool) -> Result<crate::trsbox::Step, Stop> {
        let x = &self.y[self.k];
        let sl: Vec<f64> = self.sl.iter().zip(x).map(|(a, b)| (a - b).min(0.0)).collect();
        let su: Vec<f64> = self.su.iter().zip(x).map(|(a, b)| (a - b).max(0.0)).collect();
        trsbox(&self.g, &sl, &su, delta, &|v| self.hess(v), cancel)
    }

    /// One "alternative" iteration.  False: the inverse matrix needs a repair.
    fn geometry_step(&mut self, ev: &mut Ev<'_>, delta: f64, rho: f64, errors: &mut Vec<(f64, f64)>) -> Result<bool, Stop> {
        let (t, far) = self.farthest();
        if t == self.k {
            return Ok(false);
        }
        let radius = if far < 10.0 * delta { (0.1 * far).max(rho) } else { delta };
        let (line, cauchy, value) = self.altmov(t, radius);
        let mut d = line;
        let mut tr = self.trial(&d);
        let den = |s: &Model, tr: &Trial| {
            let tau = s.tau(tr, t);
            (dot(&s.z[t], &s.z[t]) * tr.beta + tau * tau, tau)
        };
        let (mut sigma, mut tau) = den(self, &tr);
        if value * value > sigma || !sigma.is_finite() {
            d = cauchy;
            tr = self.trial(&d);
            (sigma, tau) = den(self, &tr);
        }
        if !(sigma > 0.5 * tau * tau && sigma > 0.0 && sigma.is_finite()) {
            return Ok(false);
        }
        let model = dot(&self.g, &d) + 0.5 * dot(&d, &self.hess(&d));
        let mut u = self.absolute(ev, &tr.x);
        let raw = ev.at(&mut u)?;
        let f = self.tame(raw, model);
        remember(errors, (f - self.f[self.k] - model).abs(), norm(&d));
        self.update_inverse(t, &tr, sigma);
        self.replace(t, &tr, f, model, &d);
        self.known[t] = raw.is_finite();
        Ok(true)
    }
}

/// |a|^2 <= |b|^2 / 10, in units in which the squares stay in range.
fn much_shorter(a: &[f64], b: &[f64]) -> bool {
    let big = |v: &[f64]| v.iter().fold(0.0f64, |m, x| m.max(x.abs()));
    let k = -exponent(&[big(a), big(b)]);
    let square = |v: &[f64]| v.iter().map(|x| shifted(*x, k) * shifted(*x, k)).sum::<f64>();
    square(a) <= 0.1 * square(b)
}

fn remember(errors: &mut Vec<(f64, f64)>, err: f64, len: f64) {
    if errors.len() == 3 {
        errors.remove(0);
    }
    errors.push((err, len));
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The product of the sizes must not wrap: it would pass for a small one.
    #[test]
    fn size_guard() {
        assert_eq!(entries(usize::MAX / 2, 500), None);
        assert_eq!(entries(1001, 500), Some(8 * (1501 * 500 + 500_500)));
    }

    /// The line step of a geometry iteration against a fine grid on all the lines.  The values of the Lagrange
    /// function come from `tau`, which is first checked by its definition: 1 at y[t], 0 at the others.
    #[test]
    fn geometry_step_is_best_on_the_lines() {
        let mut raw = |x: &[f64], o: &mut [f64]| o[0] = x[0] * x[0] + 2.0 * x[1];
        let no = || false;
        let p = Problem { x0: &[0.0, 0.0], lower: Some(&[0.0, 0.0]), upper: Some(&[3.0, 3.0]), scale: None };
        let mut ev = Ev::new(&mut raw, &no, Kind::Scalar, 1, &p, &Common::default()).unwrap();
        let s = Model::start(&mut ev, vec![0.0, 0.0], 0.0, 5, 1.0).unwrap_or_else(|_| panic!());
        assert_eq!(s.k, 0);
        for t in 1..5 {
            let value = |d: &[f64]| s.tau(&s.trial(d), t);
            for j in 1..5 {
                assert!((value(&s.y[j]) - if j == t { 1.0 } else { 0.0 }).abs() < 1e-12);
            }
            let alpha = dot(&s.z[t], &s.z[t]);
            for delta in [0.25, 0.5, 0.75, 1.0] {
                let (line, _, _) = s.altmov(t, delta);
                assert!(norm(&line) <= delta * (1.0 + 1e-12) && line.iter().all(|v| *v >= 0.0));
                // Lines through y[k] = 0: the score of (3.11) at the largest |value| of each line.
                let score = |e: &[f64], c: f64| {
                    let d: Vec<f64> = e.iter().map(|v| c * v).collect();
                    let (v, q) = (value(&d).powi(2), c * (1.0 - c) * dot(e, e));
                    (v, v * (0.5 * alpha * q * q + v))
                };
                let mut best = 0.0f64;
                for j in 1..5 {
                    let top = delta / norm(&s.y[j]);
                    let on = (0..=1000).map(|i| score(&s.y[j], top * i as f64 / 1000.0)).fold((0.0, 0.0), |a, b| if b.0 > a.0 { b } else { a });
                    best = best.max(on.1);
                }
                // The step lies on one of the axes; its line parameter is taken for each point there.
                let got = (1..5).filter(|&j| dot(&s.y[j], &line) > 0.999999 * norm(&s.y[j]) * norm(&line))
                    .map(|j| score(&s.y[j], norm(&line) / norm(&s.y[j])).1)
                    .fold(0.0f64, f64::max);
                assert!(got >= best * (1.0 - 1e-5), "t {t}, delta {delta}: {got} {best}");
            }
        }
    }

    /// The same where the best point is not a corner, so that oblique lines compete and the first term of the score decides, with n = 3 and seven
    /// points: definition (3.11) on a grid of each line inside the box and the ball.
    #[test]
    fn geometry_step_chooses_the_line_by_its_score() {
        for (g, x0) in [([-0.2, -1.6, -2.1], [0.3, 0.0, 1.0]), ([-3.5, -0.9, -2.3], [0.0, 0.3, 0.3])] {
            let mut raw = |x: &[f64], o: &mut [f64]| o[0] = (0..3).map(|i| x[i] * x[i] + g[i] * x[i]).sum();
            let no = || false;
            let p = Problem { x0: &x0, lower: Some(&[0.0; 3]), upper: Some(&[3.0; 3]), scale: None };
            let mut ev = Ev::new(&mut raw, &no, Kind::Scalar, 1, &p, &Common::default()).unwrap();
            let mut start = x0.to_vec();
            let f0 = ev.at(&mut start).unwrap();
            let s = Model::start(&mut ev, start, f0, 7, 1.0).unwrap_or_else(|_| panic!());
            let k = s.k;
            for t in (0..7).filter(|t| *t != k) {
                let value = |d: &[f64]| s.tau(&s.trial(d), t);
                let alpha = dot(&s.z[t], &s.z[t]);
                for delta in [0.5, 1.0, 2.0] {
                    let (line, _, _) = s.altmov(t, delta);
                    let (mut best, mut got) = (0.0f64, 0.0f64);
                    for j in (0..7).filter(|j| *j != k) {
                        let e: Vec<f64> = s.y[j].iter().zip(&s.y[k]).map(|(a, b)| a - b).collect();
                        let score = |c: f64| {
                            let d: Vec<f64> = e.iter().map(|v| c * v).collect();
                            let inside = (0..3).all(|i| d[i] + s.y[k][i] >= s.sl[i] - 1e-12 && d[i] + s.y[k][i] <= s.su[i] + 1e-12);
                            let (v, q) = (value(&d).powi(2), c * (1.0 - c) * dot(&e, &e));
                            if inside { (v, v * (0.5 * alpha * q * q + v)) } else { (0.0, 0.0) }
                        };
                        let top = delta / norm(&e);
                        let grid: Vec<(f64, f64)> = (-200..=200).map(|i| score(top * i as f64 / 200.0)).collect();
                        let most = grid.iter().fold(0.0f64, |m, a| m.max(a.0));
                        // Two ends with the same |value| can have different scores: either will do.
                        best = best.max(grid.iter().filter(|a| a.0 >= most * (1.0 - 1e-9)).fold(f64::INFINITY, |m, a| m.min(a.1)));
                        let c = dot(&e, &line) / dot(&e, &e);
                        if e.iter().zip(&line).all(|(a, b)| (c * a - b).abs() < 1e-9) {
                            got = got.max(score(c).1);
                        }
                    }
                    // At an inner maximum |value| is flat but the score is not, and the bounds cut between grid points.
                    assert!(got >= best * 0.97, "{g:?} t {t}, delta {delta}: {got} {best}");
                }
            }
        }
    }
}
