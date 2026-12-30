//! One step of a method in the common form of SPEC.md, and the first step size.
use crate::diff::{eval, trial, Differences, Fail};
use crate::eig::{self, SMALL};
use crate::lu::{Lu, Meter};
use crate::{Error, Method, Plan, Stats, Step, System, Tableau, Weight};

/// Products in each run of Arnoldi's method.
const ARNOLDI: usize = 12;
/// Increments tried along a slow mode.
const PARTS: usize = 9;
/// (sqrt(5) - 1)/2: the fractional parts of its multiples are far apart
const GOLDEN: f64 = 0.618_033_988_749_894_9;

pub(crate) enum Attempt {
    /// the weighted error estimate
    Done(f64),
    NotFinite,
    Singular,
    /// the step passes over a growing mode: the largest size that does not
    Growth(f64),
}

/// What the end of a step shows.
pub(crate) enum Look {
    Fine,
    NotFinite,
    /// a growing mode has appeared that a step of this size passes over; a size to try
    Growth(f64),
}

pub(crate) struct Stepper<'a, S: System> {
    s: &'a mut S,
    pub tab: &'static Tableau,
    pub p: Plan,
    pub t: f64,
    pub y: Vec<f64>,
    pub y1: Vec<f64>,
    f0: Vec<f64>,
    f1: Vec<f64>,
    jac: Vec<f64>,
    /// room for the next f_y
    spare: Vec<f64>,
    ft: Vec<f64>,
    /// the step size f_t was made for, if by differences
    ft_step: Option<f64>,
    exact: bool,
    k: Vec<Vec<f64>>,
    /// size of the last change of y
    moved: Vec<f64>,
    w: Vec<f64>,
    lu: Lu,
    mass_lu: Option<Lu>,
    /// what is known about growing modes at (t, y)
    modes: Modes,
    /// a run of modes found at an earlier Jacobian, which is valid while f_y stays the same
    last: Option<Known>,
    /// M^-1 for a small n
    mass_inverse: Option<Vec<f64>>,
    /// M is symmetric and positive definite
    definite: bool,
    /// proofs by elimination: failures in a row, and how many times not to try again
    fails: u32,
    skip: u32,
    /// they have held with a factor 6 to spare
    ample: bool,
    /// for n above `eig::SMALL`: units of the components in which f_y is balanced
    units: Vec<f64>,
    diff: Differences,
    /// the step tried is longer than the possible growth allows
    unsure: bool,
    /// operations since the caller was last asked whether to stop
    done: usize,
    pub stats: Stats,
}

/// Modes that were computed, and for what.
struct Known {
    jac: Vec<f64>,
    idle: u64,
    /// the size that was wanted (signed)
    wanted: f64,
    modes: Modes,
}

/// Growing modes of M y' = f_y y in the direction of integration.
#[derive(Clone, Copy)]
enum Modes {
    Unknown,
    /// no real part is above this (proved: `eig::bound`, `below`, `below_with_mass`)
    Bounded(f64),
    /// the largest real part found, and the larger one that is possible but was not counted in full
    Rate(f64, f64),
    /// the eigenvalues were not found: only the sign of the determinant is left
    Failed,
}

/// v += M x
fn add_mass(mass: Option<&[f64]>, x: &[f64], v: &mut [f64]) {
    match mass {
        None => v.iter_mut().zip(x).for_each(|(v, x)| *v += x),
        Some(m) => v.iter_mut().zip(m.chunks_exact(x.len())).for_each(|(v, r)| *v += r.iter().zip(x).map(|(a, b)| a * b).sum::<f64>()),
    }
}

/// sum_j c_j K_j
fn combine(c: &[f64], k: &[Vec<f64>], out: &mut [f64]) {
    out.fill(0.0);
    for (c, k) in c.iter().zip(k) {
        if *c != 0.0 {
            out.iter_mut().zip(k).for_each(|(o, k)| *o += c * k);
        }
    }
}

fn finite(v: &[f64]) -> bool {
    v.iter().all(|x| x.is_finite())
}

impl<'a, S: System> Stepper<'a, S> {
    pub fn new(s: &'a mut S, method: Method, p: Plan, y0: &[f64]) -> Result<Self, Error<S::Error>> {
        let n = y0.len();
        let tab = method.tableau();
        let mut mass_inverse = None;
        let mut done = 0;
        let mass_lu = match &p.mass {
            None => None,
            Some(m) => {
                let mut lu = Lu::new(n);
                if !lu.factor(m, &mut Meter { poll: &mut || s.poll(), done: &mut done }).map_err(Error::User)?.is_some_and(|r| r > n as f64 * f64::EPSILON) {
                    return Err(Error::MassSingular);
                }
                if n <= SMALL {
                    let mut inverse = vec![0.0; n * n];
                    for j in 0..n {
                        let mut col = vec![0.0; n];
                        col[j] = 1.0;
                        lu.solve(&mut col);
                        (0..n).for_each(|i| inverse[i * n + j] = col[i]);
                    }
                    mass_inverse = Some(inverse);
                }
                Some(lu)
            }
        };
        let z = || vec![0.0; n];
        let definite = match &p.mass {
            Some(m) if (0..n * n).all(|k| m[k] == m[k % n * n + k / n]) => eig::below_with_mass(n, 1.0, &vec![0.0; n * n], m, 1.0, 0.0, &mut vec![], &mut Meter { poll: &mut || s.poll(), done: &mut done }).map_err(Error::User)?,
            _ => false,
        };
        Ok(Stepper {
            s,
            tab,
            t: p.t0,
            y: y0.to_vec(),
            y1: z(),
            f0: z(),
            f1: z(),
            jac: vec![0.0; n * n],
            spare: vec![0.0; n * n],
            ft: z(),
            ft_step: None,
            exact: true,
            k: vec![z(); tab.stages],
            moved: z(),
            w: vec![0.0; n * n],
            lu: Lu::new(n),
            mass_lu,
            modes: Modes::Unknown,
            last: None,
            mass_inverse,
            definite,
            fails: 0,
            skip: 0,
            ample: true,
            units: vec![],
            diff: Differences::new(n, p.central),
            unsure: false,
            done,
            stats: Stats::default(),
            p,
        })
    }

    /// f and its derivatives at t0
    pub fn start(&mut self) -> Result<(), Error<S::Error>> {
        if !eval(self.s, self.t, &self.y, &mut self.f0, &mut self.stats.rhs).map_err(Error::User)? {
            return Err(Error::StartNotFinite);
        }
        let h = 1e-2 * (self.p.tf - self.t);
        // for the increments of the differences: how far y goes in a short time
        self.moved.copy_from_slice(&self.f0);
        self.slope_of(true);
        let largest = self.y.iter().fold(0.0f64, |a, b| a.max(b.abs()));
        for m in &mut self.moved {
            *m = (*m * 1e-4 * h).abs().min(if largest > 0.0 { largest } else { 1.0 });
        }
        loop {
            if !self.linearise(h).map_err(Error::User)? || !finite(&self.ft) {
                return Err(Error::StartNotFinite);
            }
            if !self.p.check {
                return Ok(());
            }
            let Some((row, given, found)) = self.contradiction().map_err(Error::User)? else {
                return Ok(());
            };
            // differences: noise in f may need longer increments
            if self.exact || !self.diff.longer() {
                return Err(Error::Jacobian { row, given, found });
            }
        }
    }

    /// moved (or ft-like vector in f1) = M^-1 of itself
    fn slope_of(&mut self, moved: bool) {
        if let Some(lu) = &mut self.mass_lu {
            lu.solve(if moved { &mut self.moved } else { &mut self.f1 });
        }
    }

    /// the size on which each y_j matters, > 0
    fn scales(&self) -> Vec<f64> {
        let largest = self.y.iter().fold(0.0f64, |a, b| a.max(b.abs()));
        (0..self.y.len())
            .map(|j| {
                let a = self.p.atol[j];
                let x = self.y[j].abs().max(self.moved[j]).max(a.min(largest));
                let x = if x > 0.0 && x.is_finite() {
                    x
                } else if a > 0.0 {
                    a.min(1.0)
                } else if largest > 0.0 {
                    1e-3 * largest
                } else {
                    1.0
                };
                x.max(1e-290)
            })
            .collect()
    }

    /// SPEC.md, "The test of the Jacobian": the row, J v and the difference quotient, if they contradict each other.
    fn contradiction(&mut self) -> Result<Option<(usize, f64, f64)>, S::Error> {
        let n = self.y.len();
        let mut rng = 0x9E37_79B9_7F4A_7C15u64;
        let mut v: Vec<f64> = self
            .scales()
            .into_iter()
            .map(|s| {
                if eig::next(&mut rng) >> 63 == 0 { s } else { -s }
            })
            .collect();
        let found = self.against(&v, (0..n).collect())?;
        if found.is_some() || !self.exact {
            return Ok(found);
        }
        // Rows of a given f_y whose terms cancel along v, as equal ones do, say nothing there: once more along lengths that
        // are all different. (Differences agree with the function where the lengths are their own.)
        let open: Vec<usize> = (0..n)
            .filter(|&i| {
                let (sum, size) = self.product(i, &v);
                sum.abs() < 0.1 * size
            })
            .collect();
        if open.is_empty() {
            return Ok(None);
        }
        v.iter_mut().enumerate().for_each(|(j, v)| *v *= 1.0 - 0.5 * (j as f64 * GOLDEN).fract());
        self.against(&v, open)
    }

    /// row i of f_y times v, and the sum of the terms' moduli
    fn product(&self, i: usize, v: &[f64]) -> (f64, f64) {
        let n = v.len();
        self.jac[i * n..(i + 1) * n].iter().zip(v).fold((0.0, 0.0), |(s, m), (r, v)| (s + r * v, m + (r * v).abs()))
    }

    /// the first of the rows `open` in which f_y v and the difference quotients of f along v contradict each other
    fn against(&mut self, v: &[f64], mut open: Vec<usize>) -> Result<Option<(usize, f64, f64)>, S::Error> {
        let n = v.len();
        // a rate of f_i that moves y by less than its tolerance over the whole interval is of no account
        let span = (self.p.tf - self.t).abs();
        let w: Vec<f64> = (0..n).map(|j| (self.p.atol[j] + self.p.rtol * self.y[j].abs()) / span).collect();
        let small: Vec<f64> = match &self.p.mass {
            None => w,
            Some(m) => m.chunks_exact(n).map(|r| r.iter().zip(&w).map(|(m, w)| (m * w).abs()).sum()).collect(),
        };
        let mut found = None;
        let (mut x, mut a, mut b) = (vec![0.0; n], vec![0.0; n], vec![0.0; n]);
        for part in [1e-5, 1e-7, 1e-3] {
            for i in 0..n {
                x[i] = self.y[i] + part * v[i];
            }
            let ahead = trial(self.s, self.t, &x, &mut a, &mut self.stats.rhs)?;
            for i in 0..n {
                x[i] = self.y[i] - part * v[i];
            }
            let back = trial(self.s, self.t, &x, &mut b, &mut self.stats.rhs)?;
            if !ahead && !back {
                return Ok(None);
            }
            found = None;
            open.retain(|&i| {
                let (given, size) = self.product(i, v);
                let f = self.f0[i];
                let one = ahead.then(|| (a[i] - f) / part);
                let two = back.then(|| (f - b[i]) / part);
                let mean = one.zip(two).map(|(p, q)| 0.5 * p + 0.5 * q);
                let noise = small[i] + 1e-6 * size + 1e3 * f64::EPSILON * f.abs() / part;
                let agrees = |d: f64| !((d - given).abs() > 0.1 * given.abs().max(d.abs()) + noise);
                let fits = [one, two, mean].into_iter().flatten().any(agrees);
                if !fits && found.is_none() {
                    found = Some((i, given, mean.or(one).or(two).unwrap_or(f64::NAN)));
                }
                !fits
            });
            if open.is_empty() {
                return Ok(None);
            }
        }
        Ok(found)
    }

    /// f_y and f_t at (t, y), f0 being f there; h: the size of the next step, about. False: not finite.
    pub fn linearise(&mut self, h: f64) -> Result<bool, S::Error> {
        self.stats.jacobians += 1;
        self.modes = Modes::Unknown;
        self.jac.fill(0.0);
        self.exact = self.s.jacobian(self.t, &self.y, &mut self.jac)?;
        if !self.exact {
            self.jac.fill(0.0);
            let scale = self.scales();
            match self.diff.jacobian(self.s, self.t, &self.y, &self.f0, &scale, &mut self.jac, &mut self.stats.rhs) {
                Ok(()) => {}
                Err(Fail::User(e)) => return Err(e),
                Err(Fail::NotFinite) => return Ok(false),
            }
        }
        self.ft.fill(0.0);
        self.ft_step = None;
        if !self.p.autonomous && !self.s.time_derivative(self.t, &self.y, &mut self.ft)? {
            self.ft.fill(0.0);
            self.time(h)?;
        }
        Ok(finite(&self.jac))
    }

    fn time(&mut self, h: f64) -> Result<(), S::Error> {
        // not beyond the end
        let left = self.p.tf - self.t;
        let h = if h.abs() > left.abs() { left } else { h };
        self.ft_step = Some(h.abs());
        self.diff.time(self.s, self.t, h, &self.y, &self.f0, &mut self.ft, &mut self.stats.rhs)
    }

    /// A size for the first step (SPEC.md, "The first step"). `span`: signed length of the interval.
    pub fn first_step(&mut self, span: f64) -> Result<f64, Error<S::Error>> {
        let n = self.y.len();
        let w: Vec<f64> = (0..n).map(|i| self.p.atol[i] + self.p.rtol * self.y[i].abs()).collect();
        let bend = |v: &[f64]| v.iter().zip(&w).fold(f64::INFINITY, |h, (v, w)| if *w > 0.0 && *v != 0.0 { h.min((2.0 * (w / v.abs())).sqrt()) } else { h });
        // y' and y'' = M^-1 (f_t + f_y y')
        let mut v = self.f0.clone();
        if let Some(lu) = &mut self.mass_lu {
            lu.solve(&mut v);
        }
        let mut u = self.ft.clone();
        for (u, r) in u.iter_mut().zip(self.jac.chunks_exact(n)) {
            *u += r.iter().zip(&v).map(|(a, b)| a * b).sum::<f64>();
        }
        if let Some(lu) = &mut self.mass_lu {
            lu.solve(&mut u);
        }
        let mut h = (1e-2 * span.abs()).min(bend(&u));
        for i in 0..n {
            if w[i] > 0.0 && v[i] != 0.0 {
                h = h.min((0.1 * self.y[i].abs()).max(w[i]) / v[i].abs());
            }
        }
        // the same bound with y'' from the values of f at the end of an Euler step
        for _ in 0..20 {
            let floor = crate::smallest(self.t);
            if !(h > floor) {
                return Ok(floor);
            }
            let to = self.t + h.copysign(span);
            let d = to - self.t;
            for i in 0..n {
                self.y1[i] = self.y[i] + d * v[i];
            }
            if !trial(self.s, to, &self.y1, &mut self.f1, &mut self.stats.rhs).map_err(Error::User)? {
                h *= 0.1;
                continue;
            }
            for (f, g) in self.f1.iter_mut().zip(&self.f0) {
                *f = (*f - g) / d;
            }
            self.slope_of(false);
            let g = bend(&self.f1);
            if g >= 0.5 * h {
                return Ok(h.min(g));
            }
            h = g;
        }
        Ok(h)
    }

    /// Tries the step from t to `to`; the result is y1. `end`: f(to, y1) will not be needed;
    /// `inside`: values between t and `to` will.
    pub fn attempt(&mut self, to: f64, end: bool, inside: bool) -> Result<Attempt, S::Error> {
        let (n, tab) = (self.y.len(), self.tab);
        let h = to - self.t;
        if self.ft_step.is_some_and(|s| h.abs() < 0.1 * s) {
            self.time(h)?;
        }
        let hg = h * tab.gamma;
        self.unsure = matches!(self.modes, Modes::Rate(_, d) if d * hg.abs() > 1.01 * tab.growth_limit);
        self.matrix(hg, 1.0);
        self.stats.lu += 1;
        if self.lu.factor(&self.w, &mut Meter { poll: &mut || self.s.poll(), done: &mut self.done })?.is_none() {
            return Ok(if finite(&self.w) { Attempt::Singular } else { Attempt::NotFinite });
        }
        if self.p.growth {
            if let Some(longest) = self.passes_growth(h)? {
                return Ok(Attempt::Growth(longest));
            }
        }
        let (mut x, mut v, mut f) = (vec![0.0; n], vec![0.0; n], self.f0.clone());
        for i in 0..tab.stages {
            if i > 0 && (tab.alpha[i] != tab.alpha[i - 1] || tab.a[i] != tab.a[i - 1]) {
                combine(&tab.a[i], &self.k[..i], &mut v);
                for j in 0..n {
                    x[j] = self.y[j] + h * v[j];
                }
                let t = if tab.alpha[i] == 1.0 { to } else { self.t + tab.alpha[i] * h };
                if !finite(&x) || !eval(self.s, t, &x, &mut f, &mut self.stats.rhs)? {
                    return Ok(Attempt::NotFinite);
                }
                if tab.last == Some(i) {
                    self.f1.copy_from_slice(&f);
                }
            }
            let mut b = f.clone();
            if i > 0 {
                combine(&tab.c[i], &self.k[..i], &mut v);
                add_mass(self.p.mass.as_deref(), &v, &mut b);
            }
            if tab.d[i] != 0.0 {
                b.iter_mut().zip(&self.ft).for_each(|(b, t)| *b += h * tab.d[i] * t);
            }
            self.stats.solves += 1;
            self.lu.solve(&mut b);
            if !finite(&b) {
                return Ok(Attempt::NotFinite);
            }
            self.k[i] = b;
        }
        combine(&tab.m, &self.k, &mut v);
        for j in 0..n {
            self.y1[j] = self.y[j] + h * v[j];
        }
        if !finite(&self.y1) {
            return Ok(Attempt::NotFinite);
        }
        let mut worst = 0.0f64;
        for e in tab.e {
            combine(e, &self.k, &mut v);
            worst = worst.max(self.weigh(&v, h));
        }
        if inside && worst <= 1.0 {
            let poly = self.poly(h);
            // sum_i D_pi K_i can overflow although y1 doesn't; then no value inside would be finite
            if !(0..n).all(|j| poly.iter().skip(j).step_by(n).map(|x| x.abs()).sum::<f64>().is_finite()) {
                return Ok(Attempt::NotFinite);
            }
            // the defect h (f(t, u) - M u') of the interpolant u, passed through gamma W^-1
            for &s in tab.probes {
                x.fill(0.0);
                v.fill(0.0);
                for (p, c) in poly.chunks_exact(n).enumerate().rev() {
                    for j in 0..n {
                        x[j] = x[j] * s + c[j];
                        if p > 0 {
                            v[j] = v[j] * s - p as f64 * c[j] / h;
                        }
                    }
                }
                if !eval(self.s, self.t + s * h, &x, &mut f, &mut self.stats.rhs)? {
                    return Ok(Attempt::NotFinite);
                }
                add_mass(self.p.mass.as_deref(), &v, &mut f);
                self.stats.solves += 1;
                self.lu.solve(&mut f);
                worst = worst.max(self.weigh(&f, tab.gamma * h));
            }
        }
        if tab.last.is_none() && !end && (worst <= 1.0 || self.p.fixed) && !eval(self.s, to, &self.y1, &mut self.f1, &mut self.stats.rhs)? {
            return Ok(Attempt::NotFinite);
        }
        Ok(Attempt::Done(worst))
    }

    /// max |s v_j| / (atol_j + rtol max(|y_j|, |y1_j|)), or over the larger one of the two
    fn weigh(&self, v: &[f64], s: f64) -> f64 {
        let mut worst = 0.0f64;
        for j in 0..v.len() {
            let e = (s * v[j]).abs();
            let (a, r) = (self.p.atol[j], self.p.rtol * self.y[j].abs().max(self.y1[j].abs()));
            let w = if self.p.weight == Weight::Sum { a + r } else { a.max(r) };
            // e / 0 is infinite; 0 / 0 is no error; a NaN must not pass
            let q = if e == 0.0 { 0.0 } else { e / w };
            worst = if q.is_nan() { f64::INFINITY } else { worst.max(q) };
        }
        worst
    }

    /// w = s M - hg f_y
    fn matrix(&mut self, hg: f64, s: f64) {
        let n = self.y.len();
        for (i, (w, j)) in self.w.chunks_exact_mut(n).zip(self.jac.chunks_exact(n)).enumerate() {
            w.iter_mut().zip(j).for_each(|(w, j)| *w = -hg * j);
            match &self.p.mass {
                None => w[i] += s,
                Some(m) => w.iter_mut().zip(&m[i * n..]).for_each(|(w, m)| *w += s * m),
            }
        }
    }

    /// The largest |h| with h gamma Re(lambda) <= `growth_limit` for the growing modes known before
    /// the step is tried; `h`: the size wanted (signed), below which nothing needs to be known exactly.
    pub fn growth_cap(&mut self, h: f64) -> Result<f64, S::Error> {
        if !self.p.growth {
            return Ok(f64::INFINITY);
        }
        let limit = self.tab.growth_limit / self.tab.gamma;
        let dir = 1f64.copysign(h);
        if let Modes::Unknown = self.modes {
            self.modes = Modes::Bounded(self.bound(dir));
        }
        if let Modes::Bounded(b) = self.modes {
            if b * h.abs() <= limit {
                return Ok(f64::INFINITY);
            }
            let s = limit / h.abs();
            self.modes = match self.proves(dir, s)? {
                Some(s) => Modes::Bounded(s),
                None => self.rate(dir, h.abs())?,
            };
        }
        Ok(match self.modes {
            Modes::Rate(r, _) if r > 0.0 => limit / r,
            _ => f64::INFINITY,
        })
    }

    /// Tries to prove that no real part is above s; returns the bound proved, which is s or, while that works, s/6
    /// (the next step can be up to 5 times longer).
    /// After three failures in a row the next 8 tries are left out.
    fn proves(&mut self, dir: f64, s: f64) -> Result<Option<f64>, S::Error> {
        let n = self.y.len();
        if self.p.mass.is_some() != self.definite || self.p.mass.is_none() && n > SMALL {
            return Ok(None);
        }
        if self.skip > 0 {
            self.skip -= 1;
            return Ok(None);
        }
        let e = self.error();
        let (jac, w, mass) = (&self.jac, &mut self.w, &self.p.mass);
        let mut meter = Meter { poll: &mut || self.s.poll(), done: &mut self.done };
        let mut holds = |s: f64| match mass {
            None => Ok(eig::below(n, dir, jac, s, e, w)),
            Some(m) => eig::below_with_mass(n, dir, jac, m, s, e, w, &mut meter),
        };
        if self.ample {
            if holds(s / 6.0)? {
                self.fails = 0;
                return Ok(Some(s / 6.0));
            }
            self.ample = false;
        }
        let ok = holds(s)?;
        self.fails = if ok { 0 } else { self.fails + 1 };
        self.skip = if self.fails > 2 { 8 } else { 0 };
        Ok(ok.then_some(s))
    }

    /// No eigenvalue of dir f_y has a larger real part; infinite with a mass matrix.
    fn bound(&self, dir: f64) -> f64 {
        let n = self.y.len();
        if self.p.mass.is_some() { f64::INFINITY } else { eig::bound(n, dir, &self.jac, if n <= SMALL { self.error() } else { 0.0 }) }
    }

    /// The relative error allowed for in the entries of f_y.
    fn error(&self) -> f64 {
        match (self.exact, self.p.central) {
            (true, _) => 1e-15,
            (_, true) => 1e-9,
            _ => 1e-7,
        }
    }

    /// The part of the norm below which a real part may be an eigenvalue 0 spoiled by such errors.
    fn blur(&self) -> f64 {
        if self.exact { 1e-10 } else { 1e-6 }
    }

    /// The largest real part of the eigenvalues of dir M^-1 f_y: of all for a small n, else of
    /// those that Arnoldi's method finds.
    fn rate(&mut self, dir: f64, wanted: f64) -> Result<Modes, S::Error> {
        let n = self.y.len();
        let blur = self.blur();
        let mut rate = 0.0f64;
        let still = |j: usize| self.y[j] == 0.0 && self.f0[j] == 0.0 && self.ft[j] == 0.0;
        let idle = if self.p.mass.is_none() && n <= SMALL { (0..n).filter(|&j| still(j)).fold(0, |s, j| s | 1 << j) } else { 0 };
        // the same f_y as before, to the errors allowed for
        if let Some(k) = &self.last {
            let e = self.error();
            if k.idle == idle && dir * wanted <= 2.0 * k.wanted.abs() * dir && k.wanted * dir > 0.0 && k.jac.iter().zip(&self.jac).all(|(a, b)| (a - b).abs() <= e * a.abs()) {
                return Ok(k.modes);
            }
        }
        self.last = None;
        self.stats.spectra += 1;
        let before = self.jac.clone();
        if n <= SMALL {
            let mut a = self.jac.clone();
            if let Some(lu) = &mut self.mass_lu {
                let mut col = vec![0.0; n];
                for j in 0..n {
                    (0..n).for_each(|i| col[i] = a[i * n + j]);
                    lu.solve(&mut col);
                    (0..n).for_each(|i| a[i * n + j] = col[i]);
                }
            }
            a.iter_mut().for_each(|x| *x *= dir);
            // sizes up to 10 |h| will be asked for
            let above = 0.1 * self.tab.growth_limit / (self.tab.gamma * wanted);
            let Some((mut rate, slow)) = eig::rightmost(n, &a, idle, above, self.error()) else { return Ok(Modes::Failed) };
            let lasting = self.exact || slow.is_empty();
            let mut doubt = 0.0f64;
            for mut s in slow {
                // growth that is certain without a measurement counts whatever that says
                let (known, agree) = self.measure(&mut s, dir, above);
                let mut r = s.rate + s.off;
                if !r.is_finite() {
                    return Ok(Modes::Failed);
                }
                r = r.max(known);
                doubt = doubt.max(r);
                // perhaps nothing grows: no more than 1000 steps for that; but what grows for certain counts in full
                r = r.min(1e3 * self.tab.growth_limit / (self.tab.gamma * (self.p.tf - self.p.t0).abs()));
                // if f_y and the measurement contradict each other, f is noisy or not smooth, and nothing is certain
                if agree {
                    r = r.max(s.sure).max(known);
                }
                if r > above {
                    rate = rate.max(r);
                }
            }
            if lasting {
                self.last = Some(Known { jac: before, idle, wanted: dir * wanted, modes: Modes::Rate(rate, doubt) });
            }
            return Ok(Modes::Rate(rate, doubt));
        }
        // D^-1 f_y D, balanced; with M, its rows are divided by those of M first
        let mut a = self.jac.clone();
        if let Some(m) = &self.p.mass {
            for (r, m) in a.chunks_exact_mut(n).zip(m.chunks_exact(n)) {
                let big = m.iter().fold(0.0f64, |b, x| b.max(x.abs()));
                r.iter_mut().for_each(|x| *x /= big);
            }
        }
        if !finite(&a) {
            return Ok(Modes::Failed);
        }
        self.units = eig::balance(n, &mut a, &mut Meter { poll: &mut || self.s.poll(), done: &mut self.done })?.0;
        if self.p.mass.is_none() {
            let b = eig::bound(n, dir, &a, 0.0);
            if b * wanted <= self.tab.growth_limit / self.tab.gamma {
                return Ok(Modes::Bounded(b));
            }
        }
        let (u, start) = (&self.units, self.start_vector());
        let (jac, mass) = (&self.jac, &mut self.mass_lu);
        let mut meter = Meter { poll: &mut || self.s.poll(), done: &mut self.done };
        let mut size = 0.0f64;
        let mut values = vec![];
        let ok = eig::arnoldi(
            ARNOLDI,
            &start,
            |x| {
                meter.add(3 * n * n)?;
                let z: Vec<f64> = x.iter().zip(u).map(|(x, u)| x * u).collect();
                x.iter_mut().zip(jac.chunks_exact(n)).for_each(|(x, r)| *x = r.iter().zip(&z).map(|(a, b)| a * b).sum());
                if let Some(lu) = mass {
                    lu.solve(x);
                }
                x.iter_mut().zip(u).for_each(|(x, u)| *x /= u);
                Ok(())
            },
            |re, im, residual| {
                size = size.max(re.hypot(im));
                values.push((dir * re, residual));
            },
        )?;
        for (re, residual) in values {
            if re > blur * size && residual <= 0.1 * re {
                rate = rate.max(re);
            }
        }
        let modes = if ok { Modes::Rate(rate, 0.0) } else { Modes::Failed };
        self.last = Some(Known { jac: before, idle, wanted: dir * wanted, modes });
        Ok(modes)
    }

    /// SPEC.md, "Growth": the slow modes of a block, one component at a time where that is possible; if f_y by differences leaves
    /// them in doubt, again from differences of f along their own directions, where the large terms of f nearly
    /// cancel. The better values of the slow modes go into f_y too.
    /// Returns the rate that was certain before, and whether the two agree to ten times their errors.
    fn measure(&mut self, s: &mut eig::Slow, dir: f64, above: f64) -> (f64, bool) {
        let n = self.y.len();
        let scale = self.scales();
        s.rebase(&scale);
        // f_y v, and its errors
        let e = self.error() + 5e-16;
        let (mut images, mut errors) = (vec![], vec![]);
        for d in &s.v {
            let (mut given, mut terms) = (vec![0.0; n], vec![0.0; n]);
            for (i, r) in self.jac.chunks_exact(n).enumerate() {
                for (d, &j) in d.iter().zip(&s.block) {
                    given[i] += dir * r[j] * d;
                    terms[i] += (e * r[j] * d).abs();
                }
            }
            images.push(self.inner(s, &given, false));
            errors.push(self.inner(s, &terms, true));
        }
        s.judge(&images, &errors);
        let known = s.sure;
        if self.exact || s.off <= 0.1 * s.rate.max(above) {
            return (known, true);
        }
        // rounding of f, the terms of which are about f_y y
        let round: Vec<f64> = self.jac.chunks_exact(n).zip(&self.f0).map(|(r, f)| f64::EPSILON * (f.abs() + r.iter().zip(&self.y).map(|(a, y)| (a * y).abs()).sum::<f64>())).collect();
        let before = images.clone();
        let mut agree = true;
        for (k, d) in s.v.iter().enumerate() {
            // d = 1 changes some y_j by its scale
            let unit = 1.0 / d.iter().zip(&s.block).fold(0.0f64, |b, (d, &j)| b.max(d.abs() / scale[j]));
            // the quotients for the last increment, free of 0, 1, 2, ... powers of its square
            let mut last: Vec<Vec<f64>> = vec![];
            let mut best: Option<(f64, Vec<f64>, Vec<f64>)> = None;
            let mut step = 0.9 * dir * unit;
            for _ in 0..PARTS {
                step /= 3.0;
                let mut at = |sign: f64, out: &mut [f64]| {
                    let mut x = self.y.clone();
                    d.iter().zip(&s.block).for_each(|(d, &j)| x[j] += sign * step * d);
                    // outside the domain of f there is nothing to measure, even if f says so by an error
                    finite(&x) && trial(self.s, self.t, &x, out, &mut self.stats.rhs).unwrap_or(false)
                };
                let (mut up, mut dn) = (vec![0.0; n], vec![0.0; n]);
                if !(at(1.0, &mut up) && at(-1.0, &mut dn)) {
                    last.clear();
                    continue;
                }
                let mut row = vec![up.iter().zip(&dn).map(|(a, b)| dir * (a - b) / (2.0 * step)).collect::<Vec<f64>>()];
                let mut consider = |p: &[f64], q: &[f64], step: f64| {
                    // p, wrong by about its distance from q
                    let error: Vec<f64> = p.iter().zip(q).zip(&round).map(|((p, q), r)| (p - q).abs() + r / step.abs()).collect();
                    let off = self.inner(s, &error, true);
                    let size = s.spread(std::slice::from_ref(&off));
                    if best.as_ref().is_none_or(|b| size < b.0) {
                        best = Some((size, self.inner(s, p, false), off));
                    }
                };
                let mut power = 1.0;
                for (m, old) in last.iter().enumerate() {
                    consider(old, &row[m], 3.0 * step);
                    power *= 9.0;
                    let next: Vec<f64> = row[m].iter().zip(old).map(|(q, p)| q + (q - p) / (power - 1.0)).collect();
                    consider(&next, old, step);
                    row.push(next);
                }
                last = row;
                // good enough, or shorter increments lose more by rounding
                let lost: Vec<f64> = round.iter().map(|r| 3.0 * r / step.abs()).collect();
                if best.as_ref().is_some_and(|b| b.0 * s.v.len() as f64 <= 0.03 * above || b.0 < s.spread(&[self.inner(s, &lost, true)])) {
                    break;
                }
            }
            // only what is known better than before
            if let Some((_, image, off)) = best {
                for i in 0..off.len() {
                    agree &= (image[i] - images[k][i]).abs() <= 10.0 * (off[i] + errors[k][i]);
                    if off[i] < errors[k][i] {
                        (images[k][i], errors[k][i]) = (image[i], off[i]);
                    }
                }
            }
        }
        s.judge(&images, &errors);
        // M^-1 f_y += v (left change) left: nothing else than the slow modes is touched, and only where the
        // measurement shows an error of f_y that is larger than its own
        for (((image, old), off), out) in images.iter().zip(&before).zip(&errors).zip(&s.left) {
            let mut z = vec![0.0; n];
            for (l, v) in s.left.iter().zip(&s.v) {
                let c: f64 = l.iter().zip(image).zip(old).map(|((l, a), b)| l * (dir * (a - b))).sum();
                if c.abs() <= l.iter().zip(off).map(|(l, e)| (l * e).abs()).sum() {
                    continue;
                }
                v.iter().zip(&s.block).for_each(|(v, &i)| z[i] += c * v);
            }
            if let Some(m) = &self.p.mass {
                z = m.chunks_exact(n).map(|r| r.iter().zip(&z).map(|(m, z)| m * z).sum()).collect();
            }
            for (r, z) in self.jac.chunks_exact_mut(n).zip(&z) {
                if *z != 0.0 {
                    out.iter().zip(&s.block).for_each(|(l, &j)| r[j] += z * l);
                }
            }
        }
        (known, agree)
    }

    /// The part in the block of M^-1 x; `size`: of its errors x, added up without signs.
    fn inner(&self, s: &eig::Slow, x: &[f64], size: bool) -> Vec<f64> {
        let mut z = x.to_vec();
        if let Some(m) = &self.mass_inverse {
            z = m.chunks_exact(x.len()).map(|r| r.iter().zip(x).map(|(m, x)| if size { (m * x).abs() } else { m * x }).sum()).collect();
        }
        s.block.iter().map(|&i| z[i]).collect()
    }

    /// A vector with random signs.
    fn start_vector(&self) -> Vec<f64> {
        let mut rng = 0x9E37_79B9_7F4A_7C15u64;
        let sign = |_| if eig::next(&mut rng) >> 63 == 0 { 1.0 } else { -1.0 };
        (0..self.y.len()).map(sign).collect()
    }

    /// For n above SMALL, or if the eigenvalues were not found: looks at the factored W for growing modes
    /// that the step passes over, and gives the largest size that would not. W stays factored if there is none.
    fn passes_growth(&mut self, h: f64) -> Result<Option<f64>, S::Error> {
        let n = self.y.len();
        let hg = h * self.tab.gamma;
        match self.modes {
            Modes::Bounded(b) if b * hg.abs() <= self.tab.growth_limit => return Ok(None),
            Modes::Rate(..) if n <= SMALL => return Ok(None),
            Modes::Failed if n <= SMALL => return Ok(self.grows(hg)?.then_some(0.25 * h.abs())),
            _ => {}
        }
        // W^-1 M has the eigenvalues mu = 1 / (1 - x), x = h gamma lambda: outside [0, 1] for real x > 0
        let blur = self.blur();
        let (u, start) = (&self.units, self.start_vector());
        let (lu, mass) = (&mut self.lu, self.p.mass.as_deref());
        let mut meter = Meter { poll: &mut || self.s.poll(), done: &mut self.done };
        let mut most = 0.0f64;
        let limit = self.tab.growth_limit;
        self.stats.solves += ARNOLDI.min(n);
        eig::arnoldi(
            ARNOLDI,
            &start,
            |x| {
                meter.add(3 * n * n)?;
                x.iter_mut().zip(u).for_each(|(x, u)| *x *= u);
                if mass.is_some() {
                    let z = x.to_vec();
                    x.fill(0.0);
                    add_mass(mass, &z, x);
                }
                lu.solve(x);
                x.iter_mut().zip(u).for_each(|(x, u)| *x /= u);
                Ok(())
            },
            |re, im, residual| {
                let q = re * re + im * im;
                let x = 1.0 - re / q;
                // a small |mu| is a large |x|, exact only to blur |x|
                if x > limit && residual <= 0.1 * q.sqrt() && x > blur / q.sqrt() {
                    most = most.max(x);
                }
            },
        )?;
        if most > limit {
            return Ok(Some(h.abs() * (0.9 * limit / most)));
        }
        Ok(self.grows(hg)?.then_some(0.25 * h.abs()))
    }

    /// SPEC.md, "Growth": an odd number of real eigenvalues of hg M^-1 f_y is above 1, also after
    /// all are lowered by the uncertainty of f_y. Leaves W factored if it says no.
    fn grows(&mut self, hg: f64) -> Result<bool, S::Error> {
        let base = self.mass_lu.as_ref().is_some_and(|l| l.negative());
        if self.lu.negative() == base {
            return Ok(false);
        }
        let n = self.y.len();
        // norms of M^-1 f_y: largest sums over rows and over columns
        let (mut rows, mut cols, mut col) = (vec![0.0; n], 0.0f64, vec![0.0; n]);
        for j in 0..n {
            Meter { poll: &mut || self.s.poll(), done: &mut self.done }.add(if self.mass_lu.is_some() { n * n } else { 8 * n })?;
            for i in 0..n {
                col[i] = self.jac[i * n + j];
            }
            if let Some(lu) = &mut self.mass_lu {
                lu.solve(&mut col);
            }
            cols = cols.max(col.iter().map(|x| x.abs()).sum());
            rows.iter_mut().zip(&col).for_each(|(r, x)| *r += x.abs());
        }
        let blur = hg.abs() * cols.min(rows.iter().fold(0.0f64, |a, b| a.max(*b))) * self.blur();
        self.matrix(hg, 1.0 + blur);
        self.stats.lu += 1;
        if self.lu.factor(&self.w, &mut Meter { poll: &mut || self.s.poll(), done: &mut self.done })?.is_none() || self.lu.negative() != base {
            return Ok(true);
        }
        self.matrix(hg, 1.0);
        self.stats.lu += 1;
        Ok(self.lu.factor(&self.w, &mut Meter { poll: &mut || self.s.poll(), done: &mut self.done })?.is_none())
    }

    /// After a step to `to` that passed the error test: f_y, f_t and the growing modes at its end, for the
    /// next step. Another size if a mode that grows there appeared unseen on the way: then nothing has changed.
    pub fn look_ahead(&mut self, to: f64, end: bool) -> Result<Look, S::Error> {
        let h = to - self.t;
        if end && (!self.p.growth || self.tab.last.is_none() && !eval(self.s, to, &self.y1, &mut self.f1, &mut self.stats.rhs)?) {
            return Ok(Look::Fine);
        }
        let n = self.y.len();
        let old = (self.modes, self.exact, self.ft_step, self.t);
        let moved: Vec<f64> = self.y.iter().zip(&self.y1).map(|(a, b)| (b - a).abs()).collect();
        let moved = std::mem::replace(&mut self.moved, moved);
        let jac = std::mem::replace(&mut self.jac, std::mem::take(&mut self.spare));
        let ft = std::mem::replace(&mut self.ft, vec![0.0; n]);
        self.turn();
        self.t = to;
        let fine = self.linearise(h)?;
        let cap = if fine { 2.0 * self.growth_cap(h)? } else { f64::INFINITY };
        self.turn();
        self.t = old.3;
        if h.abs() <= cap {
            self.spare = jac;
            return Ok(if fine || end { Look::Fine } else { Look::NotFinite });
        }
        self.spare = std::mem::replace(&mut self.jac, jac);
        (self.moved, self.ft) = (moved, ft);
        (self.modes, self.exact, self.ft_step) = (old.0, old.1, old.2);
        Ok(Look::Growth(h.abs() * (0.9 * (cap / h.abs()).sqrt()).max(0.1)))
    }

    /// Exchanges the two ends of the step.
    fn turn(&mut self) {
        std::mem::swap(&mut self.y, &mut self.y1);
        std::mem::swap(&mut self.f0, &mut self.f1);
    }

    /// f and f_t are exactly 0 at (t, y).
    pub fn rests(&self) -> bool {
        self.f0.iter().chain(&self.ft).all(|x| *x == 0.0)
    }

    /// Shows the caller the step to `to`, before `accept`. False: the run is to end there.
    pub fn tell(&mut self, to: f64) -> Result<bool, S::Error> {
        self.s.step(&Step { from: self.t, to, y: &self.y, y1: &self.y1, k: &self.k })
    }

    /// Goes to the end of the step, whose derivatives `look_ahead` has found.
    pub fn accept(&mut self, to: f64) {
        self.stats.steps += 1;
        self.stats.unsure += self.unsure as usize;
        self.t = to;
        self.turn();
    }

    /// y at t, then the vectors of s, s^2, ... of the interpolant
    pub fn poly(&self, h: f64) -> Vec<f64> {
        let n = self.y.len();
        let mut out = self.y.clone();
        let mut v = vec![0.0; n];
        for d in self.tab.dense {
            combine(d, &self.k, &mut v);
            out.extend(v.iter().map(|x| h * x));
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Fun;

    fn plan(tf: f64, atol: f64) -> Plan {
        Plan { t0: 0.0, tf, rtol: 1e-3, atol: vec![atol], weight: Weight::Sum, mass: None, autonomous: false, central: true, growth: true, check: true, mass_doubt: false, fixed: false }
    }

    #[test]
    fn a_nan_does_not_pass() {
        let mut f = Fun(|_: f64, y: &[f64], o: &mut [f64]| o[0] = -y[0]);
        let mut s = Stepper::new(&mut f, Method::Ros3p, plan(1.0, 1e-6), &[1.0]).unwrap_or_else(|_| panic!());
        assert_eq!(s.weigh(&[f64::NAN], 1.0), f64::INFINITY);
        assert_eq!(s.weigh(&[0.0], 1.0), 0.0);
        s.p.atol[0] = 0.0;
        s.y[0] = 0.0;
        assert_eq!(s.weigh(&[1e-300], 1.0), f64::INFINITY);
        assert_eq!(s.weigh(&[0.0], 1.0), 0.0);
    }

    #[test]
    fn slope_in_t() {
        // f = (1 + t)^2 at t = 0: 2, exact for the parabola; the difference alone is off by 6e-6 h
        let mut f = Fun(|t: f64, _: &[f64], o: &mut [f64]| o[0] = (1.0 + t) * (1.0 + t));
        let mut s = Stepper::new(&mut f, Method::Ros3p, plan(10.0, 1e-6), &[0.0]).unwrap_or_else(|_| panic!());
        assert!(s.start().is_ok());
        assert!(matches!(s.linearise(1.0), Ok(true)));
        assert!((s.ft[0] - 2.0).abs() < 1e-9, "{}", s.ft[0]);
        assert_eq!(s.ft_step, Some(1.0));
        // made again for a step that is much shorter, but not for one that is a little shorter
        assert!(matches!(s.attempt(0.5, false, false), Ok(Attempt::Done(_))));
        assert_eq!(s.ft_step, Some(1.0));
        assert!(matches!(s.attempt(1e-3, false, false), Ok(Attempt::Done(_))));
        assert_eq!(s.ft_step, Some(1e-3));
    }

    #[test]
    fn both_rules_of_the_first_step() {
        // y'' = 0 and y = 0: only the change of y in units of atol counts
        let mut f = Fun(|_: f64, _: &[f64], o: &mut [f64]| o[0] = 1e3);
        let mut s = Stepper::new(&mut f, Method::Ros3p, plan(1.0, 1e-6), &[0.0]).unwrap_or_else(|_| panic!());
        assert!(s.start().is_ok());
        let h = s.first_step(1.0).unwrap_or(0.0);
        assert!(h > 0.5e-9 && h <= 1.1e-9, "{h:e}");
        // f_y and f_t are 0 at the start, y'' is seen only at the end of an Euler step
        let mut f = Fun(|t: f64, _: &[f64], o: &mut [f64]| o[0] = 1.0 + if t > 1e-4 { 1e6 * (t - 1e-4) } else { 0.0 });
        let mut s = Stepper::new(&mut f, Method::Ros3p, plan(1.0, 1.0), &[0.0]).unwrap_or_else(|_| panic!());
        assert!(s.start().is_ok());
        let h = s.first_step(1.0).unwrap_or(0.0);
        assert!(h > 1e-4 && h < 4e-3, "{h:e}");
        // a jump of 1e3 near the start: every shorter Euler step shows a larger y''; h -> 2 atol / 1e3
        let mut f = Fun(|t: f64, _: &[f64], o: &mut [f64]| o[0] = 1.0 + if t > 1e-6 { 1e3 } else { 0.0 });
        let mut s = Stepper::new(&mut f, Method::Ros3p, plan(1.0, 1e-3), &[0.0]).unwrap_or_else(|_| panic!());
        assert!(s.start().is_ok());
        let h = s.first_step(1.0).unwrap_or(0.0);
        // each try gives sqrt(2e-6 h), from 1e-3 on, until that is at least h / 2
        assert!((h / (2e-6 * 500f64.powf(1.0 / 16.0)) - 1.0).abs() < 1e-6, "{h:e}");
    }

    fn wide(n: usize, m: Option<Vec<f64>>) -> Plan {
        Plan { atol: vec![1e-6; n], mass: m, ..plan(100.0, 1e-6) }
    }

    /// y = 0 does not limit the step if it stays 0, but does if f or f_t is not 0.
    #[test]
    fn idle_components() {
        let cap = |a: f64, b: f64| {
            let mut f = Fun(move |t: f64, y: &[f64], o: &mut [f64]| (o[0], o[1]) = (5.0 * y[0] + a + b * t, -y[1]));
            let mut s = Stepper::new(&mut f, Method::Ros3p, wide(2, None), &[0.0, 1.0]).unwrap_or_else(|_| panic!());
            assert!(s.start().is_ok());
            s.growth_cap(1.0).unwrap_or(f64::NAN)
        };
        assert_eq!(cap(0.0, 0.0), f64::INFINITY);
        for (a, b) in [(1e-9, 0.0), (0.0, 1e-9)] {
            let c = cap(a, b);
            assert!(c > 0.1 && c < 0.2, "{a} {b} {c}");
        }
    }

    /// What is known from an earlier step is used again only where it holds.
    #[test]
    fn modes_used_again() {
        // rate 1 beside a rotation, about which the proofs fail
        let j = |_: f64, _: &[f64], j: &mut [f64]| j.copy_from_slice(&[1.0, 0.0, 0.0, 0.0, -1.0, 50.0, 0.0, -50.0, -1.0]);
        let f = |_: f64, y: &[f64], o: &mut [f64]| o.copy_from_slice(&[y[0], 50.0 * y[2] - y[1], -50.0 * y[1] - y[2]]);
        let limit = Method::Ros3p.tableau().growth_limit / Method::Ros3p.tableau().gamma;
        let mut system = crate::FunJac(f, j);
        let mut s = Stepper::new(&mut system, Method::Ros3p, wide(3, None), &[1e-9, 1.0, 1.0]).unwrap_or_else(|_| panic!());
        assert!(s.start().is_ok());
        let ask = |s: &mut Stepper<_>, h: f64| {
            s.modes = Modes::Unknown;
            s.growth_cap(h).unwrap_or(f64::NAN)
        };
        // too slow to matter for h = 0.02, but not for h = 10
        assert_eq!(ask(&mut s, 0.02), f64::INFINITY);
        assert!((ask(&mut s, 10.0) / limit - 1.0).abs() < 1e-9);
        let count = s.stats.spectra;
        assert!((ask(&mut s, 5.0) / limit - 1.0).abs() < 1e-9 && s.stats.spectra == count);
        // absent, then present
        (s.y[0], s.f0[0], s.ft[0]) = (0.0, 0.0, 0.0);
        assert_eq!(ask(&mut s, 5.0), f64::INFINITY);
        s.y[0] = 1e-9;
        assert!((ask(&mut s, 5.0) / limit - 1.0).abs() < 1e-9);

        // the slope changes from 1 to -2, by less than the errors of f_y
        let mut f = Fun(|_: f64, y: &[f64], o: &mut [f64]| {
            let e = 1e10 * (y[1] - y[0]);
            (o[0], o[1]) = (y[0] - y[0].powi(3) + e, -e);
        });
        let mut s = Stepper::new(&mut f, Method::Ros3p, wide(2, None), &[1e-3, 1e-3]).unwrap_or_else(|_| panic!());
        assert!(s.start().is_ok());
        assert_eq!(s.error(), 1e-9); // central differences: SPEC.md, "Growth"
        let cap = s.growth_cap(20.0).unwrap_or(f64::NAN);
        assert!((cap / limit / 2.0 - 1.0).abs() < 0.01, "{cap}");
        s.y = vec![1.0, 1.0];
        s.f0 = vec![0.0, 0.0];
        assert!(matches!(s.linearise(1.0), Ok(true)));
        assert_eq!(s.growth_cap(10.0).unwrap_or(f64::NAN), f64::INFINITY);

        // another f_y: what was found for the old one doesn't hold
        let j = |t: f64, _: &[f64], j: &mut [f64]| j.copy_from_slice(&[1.0 + t, 0.0, 0.0, 0.0, -1.0, 50.0, 0.0, -50.0, -1.0]);
        let f = |t: f64, y: &[f64], o: &mut [f64]| o.copy_from_slice(&[(1.0 + t) * y[0], 50.0 * y[2] - y[1], -50.0 * y[1] - y[2]]);
        let mut system = crate::FunJac(f, j);
        let mut s = Stepper::new(&mut system, Method::Ros3p, wide(3, None), &[1e-9, 1.0, 1.0]).unwrap_or_else(|_| panic!());
        assert!(s.start().is_ok());
        for t in [0.0, 1.0] {
            s.t = t;
            assert!(matches!(s.linearise(1.0), Ok(true)));
            assert!((s.growth_cap(10.0).unwrap_or(f64::NAN) / limit * (1.0 + t) - 1.0).abs() < 1e-9, "{t}");
        }

        // a bound proved for a short step is not one for a long step: rate 1.0005 in units that hide it from the circles
        let j = |_: f64, _: &[f64], j: &mut [f64]| j.copy_from_slice(&[1.0, 1e3, 1e-6, -1.0]);
        let mut system = crate::FunJac(|_: f64, y: &[f64], o: &mut [f64]| (o[0], o[1]) = (y[0] + 1e3 * y[1], 1e-6 * y[0] - y[1]), j);
        let mut s = Stepper::new(&mut system, Method::Ros3p, wide(2, None), &[1.0, 1.0]).unwrap_or_else(|_| panic!());
        assert!(s.start().is_ok());
        assert_eq!(s.growth_cap(0.05).unwrap_or(f64::NAN), f64::INFINITY);
        assert!(s.stats.spectra == 0 && matches!(s.modes, Modes::Bounded(b) if b < 10.0));
        assert!((s.growth_cap(1.0).unwrap_or(f64::NAN) / limit - 1.0).abs() < 1e-3);
    }

    /// The slow rate beside an exchange at the rate k: from longer differences of f, with M too, and only if they are better than f_y.
    #[test]
    fn measured_rates() {
        let limit = Method::Ros3p.tableau().growth_limit / Method::Ros3p.tableau().gamma;
        let cap = |f: &dyn Fn(&[f64], &mut [f64]), y: &[f64], m: Option<Vec<f64>>| {
            let mut f = Fun(|_: f64, y: &[f64], o: &mut [f64]| f(y, o));
            let mut s = Stepper::new(&mut f, Method::Ros3p, Plan { tf: 1e6, ..wide(2, m) }, y).unwrap_or_else(|_| panic!());
            assert!(s.start().is_ok());
            s.growth_cap(1e3).unwrap_or(f64::NAN) / limit
        };
        for k in [1e9, 1e11, 1e13] {
            // the rate is 1 for x, so 1/2 for x = z
            let plain = move |y: &[f64], o: &mut [f64]| (o[0], o[1]) = (y[0] + k * (y[1] - y[0]), k * (y[0] - y[1]));
            let got = cap(&plain, &[1.0, 1.0], None);
            assert!((got / 2.0 - 1.0).abs() < 0.05, "{k:e} {got}");
            // M times the same
            let m = [2.0, 1.0, 0.5, -3.0];
            let mixed = move |y: &[f64], o: &mut [f64]| {
                let mut q = [0.0; 2];
                plain(y, &mut q);
                (o[0], o[1]) = (m[0] * q[0] + m[1] * q[1], m[2] * q[0] + m[3] * q[1]);
            };
            let got = cap(&mixed, &[1.0, 1.0], Some(m.to_vec()));
            assert!((got / 2.0 - 1.0).abs() < 0.05, "M {k:e} {got}");
            // x^3 <=> z: u = x + z has u' = x, dx/du = 1/4 at x = 1
            if k < 1e13 {
                let got = cap(&|y, o| (o[0], o[1]) = (y[0] - k * (y[0].powi(3) - y[1]), k * (y[0].powi(3) - y[1])), &[1.0, 1.0], None);
                assert!((got / 4.0 - 1.0).abs() < 0.02, "cubic {k:e} {got}");
            }
        }
        // backwards: y' = -f from 0 to -1e6 is the same
        let mut f = Fun(|_: f64, y: &[f64], o: &mut [f64]| (o[0], o[1]) = (-y[0] - 1e11 * (y[1] - y[0]), 1e11 * (y[1] - y[0])));
        let mut s = Stepper::new(&mut f, Method::Ros3p, Plan { tf: -1e6, ..wide(2, None) }, &[1.0, 1.0]).unwrap_or_else(|_| panic!());
        assert!(s.start().is_ok());
        let got = s.growth_cap(-1e3).unwrap_or(f64::NAN) / limit;
        assert!((got / 2.0 - 1.0).abs() < 0.05, "backwards {got}");
        // waves that the longer increments miss. If these disagree among themselves, f_y is better, and stays
        let waves = |w: f64, k: f64| cap(&|y, o| (o[0], o[1]) = ((w * (y[0] - 1.0)).sin() / w + k * (y[1] - y[0]), k * (y[0] - y[1])), &[1.0, 1.0], None);
        let got = waves(3e4, 1e7);
        assert!((got / 2.0 - 1.0).abs() < 0.05, "{got}");
        // if they agree on 0, against f_y, the growth is not forgotten, but only a doubt: a thousandth of tf = 1e6
        let got = waves(1e5, 3e7);
        assert!((got * limit / 1e3 - 1.0).abs() < 1e-9, "{got}");
    }

    /// What `measure` puts back into f_y, with M too: x^3 <=> z where z gains x^2 of what x loses. Left and right vectors of the slow
    /// mode are (x^2, 1) and (1, 3 x^2), and between them f_y is x^2; the differences alone are off by about 20 times that. And an `Err` of f is
    /// not taken for a measurement, whatever f left in its output.
    #[test]
    fn the_slow_rate_in_the_jacobian() {
        let (k, x) = (1.3e11, 0.7f64);
        let m = [2.0, 1.0, 0.5, -3.0];
        for mass in [None, Some(m.to_vec())] {
            let with = mass.is_some();
            let mut f = Fun(|_: f64, y: &[f64], o: &mut [f64]| {
                let v = k * (y[0].powi(3) - y[1]);
                let q = [y[0] - v, v * y[0] * y[0]];
                (o[0], o[1]) = if with { (m[0] * q[0] + m[1] * q[1], m[2] * q[0] + m[3] * q[1]) } else { (q[0], q[1]) };
            });
            let mut s = Stepper::new(&mut f, Method::Ros3p, Plan { tf: 1e6, ..wide(2, mass) }, &[x, x * x * x]).unwrap_or_else(|_| panic!());
            assert!(s.start().is_ok() && s.growth_cap(1e3).is_ok());
            let mut z = [s.jac[0] + 3.0 * x * x * s.jac[1], s.jac[2] + 3.0 * x * x * s.jac[3]];
            if let Some(w) = &s.mass_inverse {
                z = [w[0] * z[0] + w[1] * z[1], w[2] * z[0] + w[3] * z[1]];
            }
            assert!((z[0] + z[1] / (x * x) - 1.0).abs() < 0.05, "{with} {z:?}");
        }
        struct Narrow;
        impl System for Narrow {
            type Error = ();
            fn rhs(&mut self, _: f64, y: &[f64], o: &mut [f64]) -> Result<(), ()> {
                (o[0], o[1]) = (0.0, 0.0);
                if (y[0] - 1.0).abs() > 0.02 {
                    return Err(());
                }
                (o[0], o[1]) = (y[0] + 1e9 * (y[1] - y[0]), 1e9 * (y[0] - y[1]));
                Ok(())
            }
        }
        let mut f = Narrow;
        let mut s = Stepper::new(&mut f, Method::Ros3p, Plan { tf: 1e6, ..wide(2, None) }, &[1.0, 1.0]).unwrap_or_else(|_| panic!());
        assert!(s.start().is_ok());
        let got = s.growth_cap(1e3).unwrap_or(f64::NAN) * Method::Ros3p.tableau().gamma / Method::Ros3p.tableau().growth_limit;
        assert!((got / 2.0 - 1.0).abs() < 0.05, "{got}");
    }

    #[test]
    fn doubt_and_indefinite_mass() {
        let limit = Method::Ros3p.tableau().growth_limit / Method::Ros3p.tableau().gamma;
        // a conserved sum: 0 can't be told from 1e6 rounding units; a thousandth of the interval is allowed
        let j = |_: f64, _: &[f64], j: &mut [f64]| j.copy_from_slice(&[-1e6, 1.3e6, 1e6, -1.3e6]);
        let f = |_: f64, y: &[f64], o: &mut [f64]| (o[0], o[1]) = (1.3e6 * y[1] - 1e6 * y[0], 1e6 * y[0] - 1.3e6 * y[1]);
        let mut system = crate::FunJac(f, j);
        let mut s = Stepper::new(&mut system, Method::Ros3p, Plan { tf: 1e14, ..wide(2, None) }, &[1.0, 1.0]).unwrap_or_else(|_| panic!());
        assert!(s.start().is_ok());
        assert_eq!(s.growth_cap(1e6).unwrap_or(f64::NAN), f64::INFINITY);
        s.modes = Modes::Unknown;
        assert!((s.growth_cap(1e13).unwrap_or(f64::NAN) / 1e11 - 1.0).abs() < 1e-9);

        // M = diag(1, -1), f_y = -10: y_2 grows at the rate 10, and s M - f_y is positive definite up to s = 10
        let j = |_: f64, _: &[f64], j: &mut [f64]| j.copy_from_slice(&[-10.0, 0.0, 0.0, -10.0]);
        let mut system = crate::FunJac(|_: f64, y: &[f64], o: &mut [f64]| (o[0], o[1]) = (-10.0 * y[0], -10.0 * y[1]), j);
        let mut s = Stepper::new(&mut system, Method::Ros3p, wide(2, Some(vec![1.0, 0.0, 0.0, -1.0])), &[1.0, 1.0]).unwrap_or_else(|_| panic!());
        assert!(s.start().is_ok() && !s.definite);
        assert!((s.growth_cap(limit / 5.0).unwrap_or(f64::NAN) * 10.0 / limit - 1.0).abs() < 1e-9);
    }

    /// The sign of det W, the last resort: an odd number of real modes above the pole.
    #[test]
    fn sign_of_the_determinant() {
        for (rates, h, seen) in [([1.0, -1e3], 5.0, true), ([1.0, -1e3], 1.0, false), ([1.0, 2.0], 5.0, false), ([1e-9, -1e3], 5e9, false)] {
            for flip in [1.0, -1.0] {
                // with M = diag(1, flip) the determinant changes its sign, the modes don't
                let mass = (flip < 0.0).then(|| vec![1.0, 0.0, 0.0, -1.0]);
                let mut f = Fun(move |_: f64, y: &[f64], o: &mut [f64]| (o[0], o[1]) = (rates[0] * y[0], flip * rates[1] * y[1]));
                let mut s = Stepper::new(&mut f, Method::Ros3p, wide(2, mass), &[1e-9, 1e-9]).unwrap_or_else(|_| panic!());
                assert!(s.start().is_ok());
                s.p.tf = 1e10;
                // as if the eigenvalues had not been found
                s.modes = Modes::Failed;
                let got = matches!(s.attempt(h, false, false), Ok(Attempt::Growth(g)) if g == 0.25 * h);
                assert_eq!(got, seen, "{rates:?} {h} {flip}");
            }
        }
    }

    /// A step refused at its end leaves everything as it was.
    #[test]
    fn a_refused_look_changes_nothing() {
        let mut f = Fun(|t: f64, y: &[f64], o: &mut [f64]| (o[0], o[1]) = (if t < 1.0 { -y[0] } else { 50.0 * y[0] }, t - y[1]));
        let mut s = Stepper::new(&mut f, Method::Rodas5p, Plan { atol: vec![1.0; 2], ..wide(2, None) }, &[1e-9, 0.3]).unwrap_or_else(|_| panic!());
        assert!(s.start().is_ok());
        assert!(matches!(s.attempt(1.2, false, false), Ok(Attempt::Done(_))));
        let was = (s.t, s.y.clone(), s.f0.clone(), s.jac.clone(), s.ft.clone(), s.moved.clone(), s.ft_step, s.exact);
        // the rate is 50 at the end: cap = 2 * 0.5139 / (0.21193756 * 50), and the new size is 1.2 * 0.9 sqrt(cap / 1.2)
        let got = s.look_ahead(1.2, false);
        assert!(matches!(got, Ok(Look::Growth(h)) if (h / 0.307044 - 1.0).abs() < 1e-5), "{:?}", got.map(|l| if let Look::Growth(h) = l { h } else { 0.0 }));
        assert_eq!(was, (s.t, s.y.clone(), s.f0.clone(), s.jac.clone(), s.ft.clone(), s.moved.clone(), s.ft_step, s.exact));
    }
}
