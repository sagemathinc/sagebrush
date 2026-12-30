//! The iteration, in plain f64. Nothing that is claimed depends on it: see measure.rs.

use crate::matrix::Matrix;
use crate::measure::{self, norm, projected, Halt, Measured};
use crate::poll::Poll;
use crate::{Convexity, Error, Options, Problem, Ray, Solution, Status};

const INF: f64 = f64::INFINITY;
/// Sufficient decrease, and the fractions of the best decrease so far under which gradient projection and conjugate gradients stop.
const MU: f64 = 0.01;
const SLOW_GRADIENT: f64 = 0.25;
const SLOW_CG: f64 = 0.1;
/// Curvature below this times the largest one seen (in the metric of D) counts as none.
const FLAT: f64 = 1e-13;
/// Gradient steps in one phase at most: with a variable that has no curvature the active set can go on changing with even progress.
const GRADIENT_STEPS: usize = 10;
/// Steps of the search for negative curvature.
const PROBE: usize = 20;
/// Rounds without progress before the end.
const PATIENCE: usize = 4;

enum End {
    Cancelled,
    /// `max_products` used up.
    Limit,
    Ray(Ray),
}

impl From<Halt> for End {
    fn from(_: Halt) -> End {
        End::Cancelled
    }
}

struct Run<'a, 'b> {
    pr: &'a Problem<'b>,
    h: &'a Matrix<'b>,
    stop: &'a Poll<'a>,
    n: usize,
    limit: usize,
    /// The metric: 1 / h_jj where that is known.
    d: Vec<f64>,
    x: Vec<f64>,
    /// Hx + g, kept up to date by the steps and computed afresh at the start of a round.
    r: Vec<f64>,
    y: Vec<f64>,
    s: Vec<f64>,
    hs: Vec<f64>,
    /// The largest curvature seen, relative to the metric, and the largest |Hv| / |v| (largest entries).
    top: f64,
    ratio: f64,
    gradient_steps: usize,
    cg_steps: usize,
    /// No ray is tried before this many products.
    next_ray: usize,
    /// A product gave a value that isn't finite.
    broken: bool,
    /// The decrease of q since the projected gradient was last halved, as computed.
    fallen: f64,
    seed: u64,
}

/// The sum of f over the pairs, in eight parts side by side.
#[inline]
fn sum2(a: &[f64], b: &[f64], f: impl Fn(f64, f64) -> f64) -> f64 {
    let mut s = [0.0; 8];
    let (p, q) = (a.chunks_exact(8), b.chunks_exact(8));
    let rest: f64 = p.remainder().iter().zip(q.remainder()).map(|(a, b)| f(*a, *b)).sum();
    for (p, q) in p.zip(q) {
        for (s, (a, b)) in s.iter_mut().zip(p.iter().zip(q)) {
            *s += f(*a, *b);
        }
    }
    s.iter().sum::<f64>() + rest
}

fn dot(a: &[f64], b: &[f64]) -> f64 {
    sum2(a, b, |a, b| a * b)
}

impl Run<'_, '_> {
    fn largest(v: &[f64]) -> f64 {
        v.iter().fold(0.0, |a: f64, t| a.max(t.abs()))
    }

    /// out = H v, counted.
    fn mul(&mut self, v: &[f64], out: &mut [f64]) -> Result<(), End> {
        if self.stop.products() >= self.limit {
            return Err(End::Limit);
        }
        if self.h.mul(v, out, self.stop) {
            return Err(End::Cancelled);
        }
        // a sum with a term that isn't finite isn't finite
        if !sum2(out, out, |a, _| 0.0 * a).is_finite() {
            self.broken = true;
        } else if matches!(self.h, Matrix::Product(_)) {
            let (a, b) = (Self::largest(v), Self::largest(out));
            if a > 0.0 {
                self.ratio = self.ratio.max(b / a);
            }
        }
        Ok(())
    }

    /// r = Hx + g
    fn refresh(&mut self) -> Result<(), End> {
        let (x, mut r) = (std::mem::take(&mut self.x), std::mem::take(&mut self.r));
        let done = self.mul(&x, &mut r);
        (self.x, self.r) = (x, r);
        done?;
        for (r, g) in self.r.iter_mut().zip(self.pr.g) {
            *r += g;
        }
        Ok(())
    }

    fn free(&self, j: usize) -> bool {
        self.pr.l[j] < self.x[j] && self.x[j] < self.pr.u[j]
    }

    /// The step along t at which x_j meets its bound.
    #[inline]
    fn reach(&self, j: usize, t: f64) -> f64 {
        if t > 0.0 {
            (self.pr.u[j] - self.x[j]) / t
        } else if t < 0.0 {
            (self.pr.l[j] - self.x[j]) / t
        } else {
            INF
        }
    }

    /// The first and the last finite step at which a variable meets a bound.
    fn breaks(&self, dir: &[f64]) -> (f64, f64) {
        let (mut first, mut last) = (INF, 0.0f64);
        for (j, &t) in dir.iter().enumerate() {
            let b = self.reach(j, t);
            if b < INF {
                first = first.min(b);
                last = last.max(b);
            }
        }
        (first, last)
    }

    /// (Not capped: where it overflows no step is made, and the run ends as Stalled.)
    fn metric_size(&self, dir: &[f64]) -> f64 {
        sum2(dir, &self.d, |t, d| t * t / d)
    }

    /// Is the curvature k along a direction of metric size p nothing but rounding, or negative? Keeps the largest one seen.
    fn flat(&mut self, k: f64, p: f64) -> bool {
        if k > self.top * p {
            self.top = k / p;
        }
        k <= FLAT * self.top * p
    }

    fn try_ray(&mut self, dir: &[f64]) -> Result<(), End> {
        if self.stop.products() < self.next_ray {
            return Ok(());
        }
        // from the start first: far out the slope is lost in the rounding of x'Hd
        let start = self.start();
        if let Some(r) = measure::ray(self.h, self.pr, &start, dir, self.ratio, self.stop)? {
            self.x = start;
            return Err(End::Ray(r));
        }
        match measure::ray(self.h, self.pr, &self.x, dir, self.ratio, self.stop)? {
            Some(r) => Err(End::Ray(r)),
            None => {
                self.next_ray = self.stop.products() + self.stop.products() / 4;
                Ok(())
            }
        }
    }

    /// The projected start.
    fn start(&self) -> Vec<f64> {
        (0..self.n).map(|j| self.pr.x0.map_or(0.0, |x| x[j]).max(self.pr.l[j]).min(self.pr.u[j])).collect()
    }

    /// Tries the way from the start to x as a ray.
    fn try_displacement(&mut self) -> Result<(), End> {
        let way: Vec<f64> = self.x.iter().zip(self.start()).map(|(x, s)| x - s).collect();
        self.try_ray(&way)
    }

    /// The projected search: x moves to P(x + a dir) for the first a = alpha, ... that decreases q enough. `first` is the first break
    /// point: at a = `first` nothing is bent yet, and the last trial is made there. `hdir`: H dir, if known. False: rounding allows no step.
    fn search(&mut self, dir: &[f64], hdir: Option<&[f64]>, alpha: f64, first: f64) -> Result<bool, End> {
        let slope = dot(&self.r, dir);
        let mut a = alpha;
        loop {
            let (mut bent, mut moved) = (false, false);
            for j in 0..self.n {
                let (x, t) = (self.x[j], dir[j]);
                let b = self.reach(j, t);
                let y = if t == 0.0 {
                    x
                } else if a >= b {
                    bent |= a > b;
                    if t > 0.0 { self.pr.u[j] } else { self.pr.l[j] }
                } else {
                    (x + a * t).max(self.pr.l[j]).min(self.pr.u[j])
                };
                moved |= y != x;
                self.y[j] = y;
                self.s[j] = y - x;
            }
            if !moved {
                return Ok(false);
            }
            match hdir {
                Some(h) if !bent => self.hs.iter_mut().zip(h).for_each(|(o, h)| *o = a * h),
                _ => {
                    let (s, mut hs) = (std::mem::take(&mut self.s), std::mem::take(&mut self.hs));
                    let done = self.mul(&s, &mut hs);
                    (self.s, self.hs) = (s, hs);
                    done?;
                }
            }
            let lin = dot(&self.r, &self.s);
            let change = lin + 0.5 * dot(&self.s, &self.hs);
            if change <= 0.0 && change <= MU * lin {
                std::mem::swap(&mut self.x, &mut self.y);
                self.r.iter_mut().zip(&self.hs).for_each(|(r, h)| *r += h);
                self.fallen -= change;
                return Ok(true);
            }
            if !(a > first) {
                return Ok(false);
            }
            // the least point of the parabola through the slope and this value, between a tenth and a half of a
            let guess = -slope * a * a / (2.0 * (change - slope * a));
            a = if guess >= 0.1 * a { guess.min(0.5 * a) } else { 0.1 * a };
            if a < first {
                a = first;
            }
        }
    }

    /// Is every active variable held by the sign of its multiplier?
    fn binding(&self) -> bool {
        (0..self.n).all(|j| self.free(j) || projected(self.r[j], self.x[j], self.pr.l[j], self.pr.u[j]) == 0.0)
    }

    /// Gradient projection until the active set stays the same or the progress becomes slow.
    fn gradient_phase(&mut self) -> Result<bool, End> {
        let (mut dir, mut hdir) = (vec![0.0; self.n], vec![0.0; self.n]);
        let (mut best, mut any) = (0.0f64, false);
        for _ in 0..GRADIENT_STEPS {
            for (j, t) in dir.iter_mut().enumerate() {
                *t = -self.d[j] * projected(self.r[j], self.x[j], self.pr.l[j], self.pr.u[j]);
            }
            let slope = dot(&self.r, &dir);
            if !(slope < 0.0) {
                return Ok(any);
            }
            self.mul(&dir, &mut hdir)?;
            let (k, size) = (dot(&dir, &hdir), self.metric_size(&dir));
            let flat = self.flat(k, size);
            let (first, last) = self.breaks(&dir);
            if flat {
                self.try_ray(&dir)?;
            }
            let alpha = self.length(k, -slope, size, last);
            let was: Vec<bool> = (0..self.n).map(|j| self.free(j)).collect();
            let before = self.fallen;
            if !(alpha > 0.0) || !self.search(&dir, Some(&hdir), alpha, first)? {
                return Ok(any);
            }
            self.gradient_steps += 1;
            any = true;
            let gain = self.fallen - before;
            if (0..self.n).all(|j| self.free(j) == was[j]) || gain <= SLOW_GRADIENT * best {
                return Ok(true);
            }
            best = best.max(gain);
        }
        Ok(any)
    }

    /// The step to the least point along a direction with curvature k and slope -fall; without curvature to `last`, the last bound on the
    /// way, or far out if there is none.
    fn length(&self, k: f64, fall: f64, size: f64, last: f64) -> f64 {
        if k > 0.0 {
            fall / k
        } else if last > 0.0 && last < INF {
            last
        } else if self.top > 0.0 {
            1e8 * fall / (self.top * size)
        } else {
            0.0
        }
    }

    /// Conjugate gradients on the free variables, preconditioned by the metric; goes on in smaller faces as long as all active variables are
    /// binding. `targets`: for the two norms of the free part of r, or `alone` for the first.
    fn face_phase(&mut self, targets: [f64; 2], alone: f64) -> Result<bool, End> {
        let n = self.n;
        let (mut p, mut hp, mut w, mut rc) = (vec![0.0; n], vec![0.0; n], vec![0.0; n], vec![0.0; n]);
        let mut any = false;
        'face: loop {
            rc.copy_from_slice(&self.r);
            w.fill(0.0);
            let mut rho = 0.0;
            for j in 0..n {
                p[j] = if self.free(j) { -self.d[j] * rc[j] } else { 0.0 };
                rho -= p[j] * rc[j];
            }
            loop {
                // one stretch: until the progress is slow
                let (mut best, mut gained) = (0.0f64, 0.0);
                let small = loop {
                    if !(rho > 0.0) {
                        break true;
                    }
                    self.mul(&p, &mut hp)?;
                    let (k, size) = (dot(&p, &hp), self.metric_size(&p));
                    if !k.is_finite() {
                        return Ok(self.end_of_stretch(&w, gained)? || any);
                    }
                    if self.flat(k, size) {
                        let (first, _) = self.breaks(&p);
                        self.try_ray(&p)?;
                        let t = self.length(k, rho, size, first).min(first);
                        // p is a direction of descent at x as well as at x + w: the better one of the two
                        let gain = t * rho - 0.5 * t * t * k;
                        if !(gained >= gain) {
                            let hdir = std::mem::take(&mut hp);
                            let moved = self.search(&p, Some(&hdir), t, first)?;
                            hp = hdir;
                            any |= moved;
                            if moved && self.binding() {
                                continue 'face;
                            }
                            return Ok(any);
                        }
                        return Ok(self.end_of_stretch(&w, gained)? || any);
                    }
                    let a = rho / k;
                    let gain = 0.5 * a * rho;
                    let mut next = 0.0;
                    let mut sum = 0.0;
                    for j in 0..n {
                        rc[j] += a * hp[j];
                        if self.free(j) {
                            w[j] += a * p[j];
                            next += self.d[j] * rc[j] * rc[j];
                            sum += rc[j] * rc[j];
                        }
                    }
                    self.cg_steps += 1;
                    gained += gain;
                    let beta = next / rho;
                    for j in 0..n {
                        if self.free(j) {
                            p[j] = beta * p[j] - self.d[j] * rc[j];
                        }
                    }
                    rho = next;
                    // d_j = 1 / unit_j, so the scaled norm needs no sum of its own
                    let size = [sum.sqrt(), next.sqrt()];
                    let small = size[0] <= alone || (size[0] <= targets[0] && (size[1] <= targets[1] || targets[1] == 0.0));
                    if small || gain <= SLOW_CG * best {
                        break small;
                    }
                    best = best.max(gain);
                };
                if gained == 0.0 {
                    return Ok(any);
                }
                let inside = (0..n).all(|j| {
                    let y = self.x[j] + w[j];
                    !self.free(j) || (self.pr.l[j] < y && y < self.pr.u[j])
                });
                if !inside {
                    let moved = self.end_of_stretch(&w, gained)?;
                    any |= moved;
                    if moved && self.binding() {
                        continue 'face;
                    }
                    return Ok(any);
                }
                // the whole step: r is already known
                self.x.iter_mut().zip(&w).for_each(|(x, w)| *x += w);
                self.r.copy_from_slice(&rc);
                w.fill(0.0);
                self.fallen += gained;
                any = true;
                if small || !self.binding() {
                    return Ok(true);
                }
            }
        }
    }

    /// The projected search along the step of conjugate gradients.
    fn end_of_stretch(&mut self, w: &[f64], gained: f64) -> Result<bool, End> {
        if !(gained > 0.0) {
            return Ok(false);
        }
        let (first, _) = self.breaks(w);
        self.search(w, None, 1.0, first)
    }

    fn random(&mut self) -> f64 {
        self.seed = self.seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (self.seed >> 11) as f64 / (1u64 << 52) as f64 - 1.0
    }

    /// Looks for negative curvature on the free variables by conjugate gradients from a random direction. If some is found, x moves along
    /// it to the first bound (true), or it is a ray.
    fn probe(&mut self, convexity: &mut Convexity) -> Result<bool, End> {
        let n = self.n;
        let free: Vec<bool> = (0..n).map(|j| self.free(j)).collect();
        let mut z: Vec<f64> = (0..n).map(|j| if free[j] { self.random() / self.d[j].sqrt() } else { 0.0 }).collect();
        let mut p: Vec<f64> = z.iter().zip(&self.d).map(|(z, d)| z * d).collect();
        let mut hp = vec![0.0; n];
        let mut rho = dot(&z, &p);
        let start = rho;
        for _ in 0..PROBE {
            if !(rho > 1e-24 * start) {
                break;
            }
            self.mul(&p, &mut hp)?;
            let (k, size) = (dot(&p, &hp), self.metric_size(&p));
            if !k.is_finite() {
                break;
            }
            self.flat(k, size);
            if k < 0.0 {
                let big = Self::largest(&p);
                let v: Vec<f64> = p.iter().map(|t| t / big).collect();
                let Some(value) = measure::negative(self.h, &v, self.ratio, self.stop)? else { break };
                if !matches!(convexity, Convexity::Negative { .. }) {
                    *convexity = Convexity::Negative { v: v.clone(), value };
                }
                self.next_ray = 0;
                self.try_ray(&v)?;
                let back: Vec<f64> = v.iter().map(|t| -t).collect();
                self.next_ray = 0;
                self.try_ray(&back)?;
                let dir = if dot(&self.r, &v) <= 0.0 { &v } else { &back };
                let first = self.breaks(dir).0;
                return if first < INF { self.search(dir, None, first, first) } else { Ok(false) };
            }
            if !(k > 0.0) {
                break;
            }
            let a = rho / k;
            let mut next = 0.0;
            for j in 0..n {
                if free[j] {
                    z[j] -= a * hp[j];
                    next += self.d[j] * z[j] * z[j];
                }
            }
            for j in 0..n {
                if free[j] {
                    p[j] = self.d[j] * z[j] + next / rho * p[j];
                }
            }
            rho = next;
        }
        Ok(false)
    }

    /// The metric from the units of the variables; without an entry to go by, as the largest of the others.
    fn set_metric(&mut self, units: &[f64]) {
        let most = units.iter().fold(0.0, |a: f64, v| a.max(*v));
        for (d, &unit) in self.d.iter_mut().zip(units) {
            *d = 1.0 / if unit > 0.0 { unit } else if most > 0.0 { most } else { 1.0 };
        }
    }
}

fn blank(x: Vec<f64>, status: Status, convexity: Convexity) -> Solution {
    Solution {
        status,
        convexity,
        x,
        projected_gradient: Vec::new(),
        objective: f64::NAN,
        start_objective: f64::NAN,
        pg_norm: f64::NAN,
        start_pg_norm: f64::NAN,
        reference: f64::NAN,
        scaled_pg_norm: f64::NAN,
        scaled_reference: f64::NAN,
        gap: f64::NAN,
        gap_promised: false,
        ray: None,
        products: 0,
        gradient_steps: 0,
        cg_steps: 0,
        rounds: 0,
    }
}

/// How a run ended, before the last point is judged.
enum Last {
    Point,
    NoProgress,
    Limit,
    Ray(Ray),
}

/// Two vectors a, b and a'(Hb) = b'(Ha) up to 1e-10 of the terms and the error that is given.
fn symmetric(run: &mut Run) -> Result<bool, End> {
    let a: Vec<f64> = (0..run.n).map(|_| run.random()).collect();
    let b: Vec<f64> = (0..run.n).map(|_| run.random()).collect();
    let (mut ha, mut hb) = (vec![0.0; run.n], vec![0.0; run.n]);
    run.mul(&a, &mut ha)?;
    run.mul(&b, &mut hb)?;
    let (mut off, mut size) = (0.0, 0.0);
    for j in 0..run.n {
        let (s, t) = (a[j] * hb[j], b[j] * ha[j]);
        off += s - t;
        size += s.abs() + t.abs();
    }
    // written so that values that aren't finite pass here: they have a status of their own
    let sum = |v: &[f64]| v.iter().map(|t| t.abs()).sum::<f64>();
    let given = if let Matrix::Product(p) = run.h { p.error.unwrap_or(0.0) } else { 0.0 };
    let lost = given * measure::capped(Run::largest(&b) * sum(&a) + Run::largest(&a) * sum(&b));
    Ok(!(off.abs() > measure::ASSUMED * measure::capped(size) + 1.01 * lost))
}

pub fn run(pr: &Problem, o: &Options, h: &Matrix, stop: &Poll) -> Result<Solution, Error> {
    let n = pr.g.len();
    let mut run = Run {
        pr, h, stop, n,
        limit: o.max_products,
        d: vec![0.0; n],
        x: Vec::new(),
        r: vec![0.0; n],
        y: vec![0.0; n],
        s: vec![0.0; n],
        hs: vec![0.0; n],
        top: 0.0,
        ratio: 0.0,
        gradient_steps: 0,
        cg_steps: 0,
        next_ray: 0,
        broken: false,
        fallen: 0.0,
        seed: 0x9e37_79b9_7f4a_7c15,
    };
    run.x = run.start();
    if stop.ask() {
        return Ok(blank(run.x, Status::Cancelled, Convexity::Unknown));
    }
    let mut convexity = Convexity::Unknown;
    let mut rounds = 0;
    let ended = work(&mut run, o, &mut convexity, &mut rounds);
    let mut s = match ended {
        Ok(Ok(s)) => s,
        Ok(Err(e)) => return Err(e),
        Err(_) => blank(std::mem::take(&mut run.x), Status::Cancelled, convexity),
    };
    s.products = stop.products();
    s.gradient_steps = run.gradient_steps;
    s.cg_steps = run.cg_steps;
    s.rounds = rounds;
    Ok(s)
}

/// `Err` only for a cancelled run.
fn work(run: &mut Run, o: &Options, convexity: &mut Convexity, rounds: &mut usize) -> Result<Result<Solution, Error>, Halt> {
    let (pr, h, stop, n) = (run.pr, run.h, run.stop, run.n);
    let diag = measure::diagonal(h, n, stop)?;
    let units = measure::units(h, &diag, stop)?;
    // first, because it also shows the size of a function
    if matches!(h, Matrix::Product(_)) {
        match symmetric(run) {
            Ok(false) => return Ok(Err(Error::ProductNotSymmetric)),
            Err(End::Cancelled) => return Err(Halt),
            _ => {}
        }
    }
    if measure::dominant(h, n, stop)? {
        *convexity = Convexity::Proved;
    } else if let Some(v) = measure::from_diagonal(h, &diag, stop)? {
        if let Some(value) = measure::negative(h, &v, run.ratio, stop)? {
            *convexity = Convexity::Negative { v, value };
        }
    }
    if *convexity == Convexity::Unknown && o.curvature.is_some() {
        *convexity = Convexity::Promised;
    }
    // H - c I can only be semidefinite for c <= every h_jj
    let least = if matches!(h, Matrix::Product(p) if p.diagonal.is_none()) { INF } else { diag.iter().fold(INF, |a: f64, d| a.min(*d)).max(0.0) };
    let promised = o.curvature.map(|c| c.min(least));
    drop(diag);
    let look = |run: &mut Run, convexity: &Convexity, floor: [f64; 2]| -> Result<Measured, Halt> {
        measure::measure(h, pr, &units, floor, &run.x, convexity, promised, o.tol, run.ratio, stop)
    };
    let mut first = look(run, convexity, [0.0; 2])?;
    first.pg = Vec::new();
    if !(first.pg_norm[0].is_finite() && first.objective.is_finite() && first.reference[0].is_finite()) {
        return Ok(Ok(blank(std::mem::take(&mut run.x), Status::NotFinite, convexity.clone())));
    }
    run.set_metric(&units);
    // where the linear term is 0 the best point can be 0, and Hx has no size of its own
    let floor = first.pg_norm.map(|v| 1e-16 * measure::capped(v));
    let good_gradient = |m: &Measured| {
        m.pg_norm[0] <= o.tol_abs || (0..2).all(|k| m.pg_norm[k] < INF && m.pg_norm[k] <= o.tol * m.reference[k])
    };
    // (the sums on the right are capped, see `measure::capped`; if the right side is infinite nevertheless, the true one is above every
    // f64. An infinite left side is never enough)
    let enough = |m: &Measured| m.gap < INF && m.gap <= o.gap_rel * m.size + o.gap_abs;

    // a point that passed the test of the projected gradient, but not yet that of the gap
    let mut kept: Option<Vec<f64>> = None;
    let (mut best, mut waited, mut tight) = (INF, 0, 1.0);
    let mut last_look: Option<Measured> = None;
    let mut last = loop {
        let step = (|| -> Result<Option<Last>, End> {
            if let Convexity::Negative { v, .. } = &*convexity {
                if *rounds == 0 {
                    run.try_ray(v)?;
                    run.next_ray = 0;
                    let back: Vec<f64> = v.iter().map(|t| -t).collect();
                    run.try_ray(&back)?;
                    run.next_ray = 0;
                }
            }
            if *rounds == 0 && !matches!(h, Matrix::Product(_)) {
                // a variable that is in no entry of H: only its cost counts
                for j in (0..n).filter(|&j| units[j] == 0.0 && pr.g[j] != 0.0) {
                    let (to, sign) = if pr.g[j] > 0.0 { (pr.l[j], -1.0) } else { (pr.u[j], 1.0) };
                    if to.is_infinite() {
                        let mut d = vec![0.0; n];
                        d[j] = sign;
                        run.next_ray = 0;
                        run.try_ray(&d)?;
                    } else {
                        run.x[j] = to;
                    }
                }
            }
            run.broken = false;
            run.refresh()?;
            if run.broken {
                return Ok(Some(Last::NoProgress));
            }
            let own = |j: usize| pr.l[j] < pr.u[j];
            let unit = |k: usize, j: usize, v: f64| if k == 0 { v } else { measure::scaled(v, units[j]) };
            let (mut pgs, mut targets) = ([0.0; 2], [0.0; 2]);
            let stays = |run: &Run, j: usize| measure::held(projected(run.r[j], run.x[j], pr.l[j], pr.u[j]), run.x[j], pr.l[j], pr.u[j]);
            {
                // the load of the variables that are held on the others. The rounding term is at most that of measure.rs
                let rest: Vec<f64> = (0..n).map(|j| if stays(run, j) { run.x[j] } else { 0.0 }).collect();
                let mut load = vec![0.0; n];
                if rest.iter().any(|t| *t != 0.0) {
                    run.mul(&rest, &mut load)?;
                    if run.broken {
                        return Ok(Some(Last::NoProgress));
                    }
                }
                for k in 0..2 {
                    pgs[k] = norm((0..n).map(|j| unit(k, j, projected(run.r[j], run.x[j], pr.l[j], pr.u[j]))));
                    let hn = norm((0..n).filter(|&j| own(j)).map(|j| unit(k, j, run.r[j] - pr.g[j])));
                    let face_b = norm((0..n).filter(|&j| !stays(run, j)).map(|j| unit(k, j, load[j] + pr.g[j])));
                    let face_h = norm((0..n).filter(|&j| !stays(run, j)).map(|j| unit(k, j, run.r[j] - pr.g[j] - load[j])));
                    let face_t = norm((0..n).filter(|&j| !stays(run, j)).map(|j| unit(k, j, pr.g[j].abs() + load[j].abs())));
                    let left = crate::acc::top(measure::reference(face_b, face_h, floor[k]), measure::rounding(face_t, o.tol));
                    targets[k] = o.tol * measure::least(measure::reference(first.linear[k], hn, floor[k]), left) * tight;
                }
            }
            let small = pgs[0] <= o.tol_abs * tight || (0..2).all(|k| pgs[k] <= targets[k]);
            // how far from both
            let pg = if targets[1] > 0.0 { tight * (pgs[0] / targets[0]).max(pgs[1] / targets[1]) } else { pgs[0] };
            let mut moved = false;
            if small {
                let m = look(run, convexity, floor)?;
                let passed = good_gradient(&m);
                let good = passed && enough(&m);
                let open = m.gap == INF;
                last_look = Some(m);
                if passed && (good || open) {
                    if matches!(convexity, Convexity::Proved | Convexity::Promised) {
                        return Ok(Some(Last::Point));
                    }
                    if !run.probe(convexity)? {
                        return Ok(Some(Last::Point));
                    }
                    last_look = None;
                    moved = true;
                    best = INF;
                    waited = 0;
                } else {
                    if passed {
                        kept = Some(run.x.clone());
                    }
                    last_look = None;
                    tight *= 0.1;
                    waited = 0;
                    if tight < 1e-9 {
                        return Ok(Some(Last::NoProgress));
                    }
                }
            }
            if pg <= 0.5 * best {
                best = pg;
                waited = 0;
                run.fallen = 0.0;
            } else {
                waited += 1;
            }
            // what the rounding of q itself amounts to (these sums aren't capped: where they overflow nothing more can be reached)
            let terms: f64 = (0..n).map(|j| ((run.r[j].abs() + pr.g[j].abs()) * run.x[j]).abs()).sum();
            // and what the rounding of x alone does to the gradient, in the metric, with the error of a function
            let error = if let Matrix::Product(p) = h { p.error.unwrap_or(0.0) * Run::largest(&run.x) } else { 0.0 };
            let noise = 4.0 * f64::EPSILON * run.top * norm(run.x.iter().zip(&run.d).map(|(x, d)| x / d.sqrt()))
                + error * norm((0..n).filter(|&j| projected(run.r[j], run.x[j], pr.l[j], pr.u[j]) != 0.0).map(|j| run.d[j].sqrt()));
            let lost = norm((0..n).map(|j| projected(run.r[j], run.x[j], pr.l[j], pr.u[j]) * run.d[j].sqrt())) <= noise;
            if waited >= PATIENCE && (lost || run.fallen <= 1e-14 * terms * waited as f64) {
                return Ok(Some(Last::NoProgress));
            }
            *rounds += 1;
            moved |= run.gradient_phase()?;
            moved |= run.face_phase(targets.map(|t| 0.5 * t), 0.5 * o.tol_abs * tight)?;
            Ok(if moved { None } else { Some(Last::NoProgress) })
        })();
        match step {
            Ok(None) => {}
            Ok(Some(Last::NoProgress)) if !run.broken => {
                run.next_ray = 0;
                match run.try_displacement() {
                    Err(End::Ray(r)) => break Last::Ray(r),
                    Err(End::Cancelled) => return Err(Halt),
                    _ => break Last::NoProgress,
                }
            }
            Ok(Some(l)) => break l,
            Err(End::Limit) => break Last::Limit,
            Err(End::Ray(r)) => break Last::Ray(r),
            Err(End::Cancelled) => return Err(Halt),
        }
    };
    let finite = |m: &Measured| m.pg_norm[0].is_finite() && m.objective.is_finite();
    let mut m = match last_look {
        Some(m) if matches!(last, Last::Point) => m,
        _ => look(run, convexity, floor)?,
    };
    if let Some(k) = kept.filter(|_| !matches!(last, Last::Ray(_))) {
        if !good_gradient(&m) || !finite(&m) {
            run.x = k;
            m = look(run, convexity, floor)?;
        }
    }
    // q was computed from differences on the way; the comparison of the two values settles it
    if !(m.objective <= first.objective) {
        run.x = run.start();
        m = look(run, convexity, floor)?;
        // the slope of a ray belongs to its point
        if let Last::Ray(r) = last {
            last = measure::prove(h, pr, &run.x, r.d, run.ratio, stop)?.map_or(Last::NoProgress, Last::Ray);
        }
    }
    let mut s = blank(std::mem::take(&mut run.x), Status::NotFinite, convexity.clone());
    if !finite(&m) {
        return Ok(Ok(s));
    }
    let passed = good_gradient(&m);
    s.status = match last {
        Last::Ray(r) => {
            let exact = r.defect == 0.0;
            s.ray = Some(r);
            if exact { Status::Unbounded } else { Status::NearlyUnbounded }
        }
        _ if passed && matches!(convexity, Convexity::Negative { .. }) => Status::KktPoint,
        _ if passed && enough(&m) => Status::Optimal,
        _ if passed => Status::Converged,
        Last::Limit => Status::IterationLimit,
        _ if run.broken => Status::NotFinite,
        _ => Status::Stalled,
    };
    s.objective = m.objective;
    s.start_objective = first.objective;
    s.pg_norm = m.pg_norm[0];
    s.start_pg_norm = first.pg_norm[0];
    s.reference = m.reference[0];
    s.scaled_pg_norm = m.pg_norm[1];
    s.scaled_reference = m.reference[1];
    s.gap = m.gap;
    s.gap_promised = m.gap_promised;
    s.projected_gradient = m.pg;
    Ok(Ok(s))
}
