//! Checks runs of dual annealing and basin hopping from their logs: the random numbers, and each call with its answer, in
//! order. Every call must be the one that SPEC.md asks for. Shares no code with the pack; the points of the log are taken
//! over when they are right up to rounding, so errors don't add up.

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Draw {
    Uniform(f64),
    Normal(f64),
}

#[derive(Clone, Debug, PartialEq)]
pub enum Call {
    /// f at a point.
    Value(Vec<f64>, f64),
    /// A local search: from where, the value there, to where, the new value, evaluations, success.
    Search { from: Vec<f64>, fun: f64, to: Vec<f64>, new: f64, evaluations: u64, success: bool },
    /// A new best point is reported: its origin (0 annealing, 1 local search, 2 chain search, 3 restart), the caller's answer.
    Best(Vec<f64>, f64, u8, bool),
    /// The caller's test of a step: new point and value, old ones, 0 pass, 1 reject, 2 force.
    Test(Vec<f64>, f64, Vec<f64>, f64, u8),
    /// A step is reported: whether it was accepted, the caller's answer.
    Hopped(Vec<f64>, f64, bool, bool),
}

#[derive(Clone, Debug)]
pub struct Claim {
    pub x: Vec<f64>,
    pub fun: f64,
    pub nit: usize,
    pub nfev: u64,
    /// "completed", "evaluations", "progress" or "stopped".
    pub status: &'static str,
    pub success: bool,
    pub failures: usize,
}

#[derive(Clone, Debug)]
pub struct Anneal {
    pub lo: Vec<f64>,
    pub hi: Vec<f64>,
    pub maxiter: usize,
    pub initial_temp: f64,
    pub restart_temp_ratio: f64,
    pub visit: f64,
    pub accept: f64,
    pub maxfun: u64,
    pub no_local_search: bool,
    pub x0: Option<Vec<f64>>,
}

#[derive(Clone, Debug)]
pub struct Hop {
    pub x0: Vec<f64>,
    pub niter: usize,
    pub temperature: f64,
    pub stepsize: f64,
    pub interval: usize,
    pub niter_success: Option<usize>,
    pub target_accept_rate: f64,
    pub stepwise_factor: f64,
}

struct Log<'a> {
    draws: std::slice::Iter<'a, Draw>,
    calls: std::slice::Iter<'a, Call>,
}

type Outcome<T> = Result<T, String>;

impl<'a> Log<'a> {
    fn u(&mut self) -> Outcome<f64> {
        match self.draws.next() {
            Some(&Draw::Uniform(u)) if (0.0..1.0).contains(&u) => Ok(u),
            d => Err(format!("a uniform number was due, not {d:?}")),
        }
    }

    fn g(&mut self) -> Outcome<f64> {
        match self.draws.next() {
            Some(&Draw::Normal(g)) => Ok(g),
            d => Err(format!("a normal number was due, not {d:?}")),
        }
    }

    fn call(&mut self) -> Outcome<&'a Call> {
        self.calls.next().ok_or_else(|| "a call is missing".to_string())
    }

    fn end(&mut self) -> Outcome<()> {
        match (self.draws.next(), self.calls.next()) {
            (None, None) => Ok(()),
            (d, c) => Err(format!("left over: {d:?}, {c:?}")),
        }
    }
}

fn need(right: bool, what: &str) -> Outcome<()> {
    if right { Ok(()) } else { Err(what.to_string()) }
}

fn finite(y: f64) -> f64 {
    if y.is_finite() { y } else { f64::INFINITY }
}

/// ln Gamma(z) for z > 0: z is moved above 100, where three terms of the series are enough.
fn ln_gamma(z: f64) -> f64 {
    let k = if z < 100.0 { (100.0 - z).ceil() as usize } else { 0 };
    let down: f64 = (0..k).map(|i| (z + i as f64).ln()).sum();
    let y = z + k as f64;
    (y - 0.5) * y.ln() - y + 0.5 * std::f64::consts::TAU.ln() + 1.0 / (12.0 * y) - 1.0 / (360.0 * y.powi(3)) + 1.0 / (1260.0 * y.powi(5)) - down
}

/// The step for two normal numbers, from the law as written in SPEC.md, and the relative error that rounding may cause.
fn step(q: f64, t: f64, gamma: f64, g1: f64, g2: f64) -> (f64, f64) {
    let e = 1.0 / (q - 1.0);
    let parts = [
        gamma,
        -0.5 * std::f64::consts::PI.ln(),
        -(4.0 - q) * (q - 1.0).ln(),
        (2.0 - q) * e * 2f64.ln(),
        (3.0 - q).ln(),
        -e * t.ln(),
        g2.abs().ln(),
    ];
    let p = (q - 1.0) / (3.0 - q);
    let sum: f64 = parts.iter().sum();
    // ln_gamma is a difference of numbers near 360
    let size: f64 = 100.0 + parts.iter().map(|p| p.abs()).sum::<f64>();
    (g1 * (-p * sum).exp(), 1e-14 * (1.0 + p * size))
}

struct Chain<'a> {
    s: &'a Anneal,
    log: Log<'a>,
    /// Current, best and chain points with their values.
    now: (Vec<f64>, f64),
    best: (Vec<f64>, f64),
    chain: (Vec<f64>, f64),
    count: u64,
    /// The least finite value of any call.
    least: f64,
    gamma: f64,
}

impl Chain<'_> {
    fn inside(&self, x: &[f64]) -> bool {
        x.len() == self.s.lo.len() && (0..x.len()).all(|i| self.s.lo[i] <= x[i] && x[i] <= self.s.hi[i])
    }

    fn value(&mut self) -> Outcome<(Vec<f64>, f64)> {
        match self.log.call()? {
            Call::Value(x, y) => {
                need(self.inside(x), "f was evaluated outside")?;
                self.count += 1;
                self.least = self.least.min(finite(*y));
                Ok((x.clone(), finite(*y)))
            }
            c => Err(format!("an evaluation was due, not {c:?}")),
        }
    }

    /// A point with a finite value to start from.
    fn start(&mut self, given: Option<&Vec<f64>>) -> Outcome<()> {
        for k in 0..1001 {
            let due: Vec<f64> = match given {
                Some(x) if k == 0 => x.clone(),
                _ => {
                    let mut x = vec![];
                    for i in 0..self.s.lo.len() {
                        x.push((self.s.lo[i] + (self.s.hi[i] - self.s.lo[i]) * self.log.u()?).min(self.s.hi[i]));
                    }
                    x
                }
            };
            let found = self.value()?;
            need(found.0 == due, "another start")?;
            if found.1.is_finite() {
                if found.1 < self.best.1 {
                    self.best = found.clone();
                }
                self.now = found;
                return Ok(());
            }
            if self.count >= self.s.maxfun {
                break;
            }
        }
        need(self.best.1.is_finite(), "no finite value: the run must fail")?;
        self.now = self.best.clone();
        Ok(())
    }

    /// Whether x_i is the current coordinate after this step, up to rounding, in the box with its ends joined.
    fn moved(&self, x: f64, i: usize, (step, error): (f64, f64)) -> bool {
        let (lo, hi) = (self.s.lo[i], self.s.hi[i]);
        let w = hi - lo;
        let from_lo = (self.now.0[i] - lo + step).rem_euclid(w);
        let mut far = (x - lo - from_lo).abs();
        far = far.min((w - far).abs());
        // a distance is added near the lower end: 1e-10, or a thousandth of a narrow box
        let least = if w < 1e-7 { w / 1000.0 } else { 1e-10 };
        let rounding = 4e-16 * (lo.abs() + hi.abs() + w);
        if x - lo < least - rounding {
            return false;
        }
        let near = if x - lo < 2.0 * least + rounding { least } else { 0.0 };
        far <= near + error * step.abs() + 4e-16 * step.abs() + rounding
    }

    /// The next step, cut at 1e8.
    fn draw(&mut self, t: f64) -> Outcome<(f64, f64)> {
        let (g1, g2) = (self.log.g()?, self.log.g()?);
        Ok(step(self.s.visit, t, self.gamma, g1, g2))
    }

    fn search(&mut self, from_best: bool) -> Outcome<(Vec<f64>, f64)> {
        let start = if from_best { self.best.clone() } else { self.chain.clone() };
        match self.log.call()? {
            Call::Search { from, fun, to, new, evaluations, .. } => {
                need(*from == start.0 && *fun == start.1, "a search from another point")?;
                self.count = self.count.saturating_add(*evaluations);
                if *new < start.1 && new.is_finite() && self.inside(to) {
                    self.least = self.least.min(*new);
                    Ok((to.clone(), *new))
                } else {
                    Ok(start)
                }
            }
            c => Err(format!("a local search was due, not {c:?}")),
        }
    }

    /// A new best point; whether the caller stops.
    fn improve(&mut self, new: &(Vec<f64>, f64), by: u8) -> Outcome<bool> {
        self.best = new.clone();
        match self.log.call()? {
            Call::Best(x, y, b, stop) if (x, *y, *b) == (&new.0, new.1, by) => Ok(*stop),
            c => Err(format!("a new best point was to be reported, not {c:?}")),
        }
    }
}

pub fn verify_annealing(s: &Anneal, draws: &[Draw], calls: &[Call], claim: &Claim) -> Outcome<()> {
    let n = s.lo.len();
    let nothing = (vec![], f64::INFINITY);
    let mut c = Chain {
        s,
        log: Log { draws: draws.iter(), calls: calls.iter() },
        now: nothing.clone(),
        best: nothing.clone(),
        chain: nothing,
        count: 0,
        least: f64::INFINITY,
        gamma: ln_gamma((3.0 - s.visit) / (2.0 * (s.visit - 1.0))),
    };
    c.start(s.x0.as_ref())?;
    c.chain = c.now.clone();
    // iterations since an improvement, and how many make the search from the chain due
    let (mut idle, mut patience) = (0, 1000);
    let (mut nit, mut k) = (0, 0);
    let mut status = "completed";
    'run: while nit < s.maxiter {
        if c.count >= s.maxfun {
            status = "evaluations";
            break;
        }
        let power = |x: f64| ((s.visit - 1.0) * x.ln()).exp_m1();
        let t = s.initial_temp * (power(2.0) / power(k as f64 + 2.0));
        if t < s.initial_temp * s.restart_temp_ratio {
            let before = c.best.1;
            c.start(None)?;
            if c.best.1 < before {
                idle = 0;
                let point = c.best.clone();
                if c.improve(&point, 3)? {
                    status = "stopped";
                    break;
                }
            }
            k = 0;
            continue;
        }
        idle += 1;
        let mut improved = k == 0;
        for j in 0..2 * n {
            // which coordinates move, by which steps
            let mut steps = vec![None; n];
            if j < n {
                for s in &mut steps {
                    *s = Some(c.draw(t)?);
                }
                let (up, down) = (c.log.u()?, c.log.u()?);
                for s in steps.iter_mut().flatten() {
                    if s.0.abs() > 1e8 {
                        *s = (if s.0 > 0.0 { 1e8 * up } else { -1e8 * down }, 0.0);
                    }
                }
            } else {
                let mut s = c.draw(t)?;
                if s.0.abs() > 1e8 {
                    s = (1e8 * s.0.signum() * c.log.u()?, 0.0);
                }
                steps[j - n] = Some(s);
            }
            let new = c.value()?;
            for i in 0..n {
                let right = steps[i].map_or(new.0[i] == c.now.0[i], |s| c.moved(new.0[i], i, s));
                if !right {
                    return Err(format!("a wrong step: {} to {} by {:?}", c.now.0[i], new.0[i], steps[i]));
                }
            }
            if new.1 < c.now.1 {
                c.now = new.clone();
                if new.1 < c.best.1 {
                    improved = true;
                    idle = 0;
                    if c.improve(&new, 0)? {
                        status = "stopped";
                        break 'run;
                    }
                }
            } else {
                let bracket = 1.0 - (1.0 - s.accept) * (new.1 - c.now.1) / (t / (k + 1) as f64);
                let chance = if bracket > 0.0 { bracket.powf(1.0 / (1.0 - s.accept)) } else { 0.0 };
                let u = c.log.u()?;
                need(u == chance || (u - chance).abs() > 1e-13 * (1.0 + chance / bracket.abs()), "undecided acceptance")?;
                if u <= chance && chance > 0.0 {
                    c.now = new;
                    c.chain.0 = c.now.0.clone();
                }
                if idle >= patience && (j == 0 || c.now.1 < c.chain.1) {
                    c.chain = c.now.clone();
                }
            }
            if c.count >= s.maxfun {
                status = "evaluations";
                break 'run;
            }
        }
        if !s.no_local_search {
            for by in 1..=2u8 {
                if !(if by == 1 { improved } else { idle >= patience }) {
                    continue;
                }
                let new = c.search(by == 1)?;
                if by == 2 {
                    c.chain = new.clone();
                    idle = 0;
                    patience = n;
                }
                if new.1 < c.best.1 {
                    idle = 0;
                    if c.improve(&new, by)? {
                        status = "stopped";
                        break 'run;
                    }
                    c.now = new;
                }
                if c.count >= s.maxfun {
                    status = "evaluations";
                    break 'run;
                }
            }
        }
        nit += 1;
        k += 1;
    }
    c.log.end()?;
    need(c.best.0 == claim.x && c.best.1.to_bits() == claim.fun.to_bits(), "another minimum")?;
    need(claim.fun == c.least, "a better point was seen")?;
    need((claim.nit, claim.nfev, claim.status) == (nit, c.count, status), "another nit, nfev or status")?;
    need(claim.success == (status == "completed") && claim.failures == 0, "another success")
}

pub fn verify_hopping(s: &Hop, draws: &[Draw], calls: &[Call], claim: &Claim) -> Outcome<()> {
    #[derive(Clone)]
    struct Basin {
        x: Vec<f64>,
        y: f64,
        good: bool,
    }
    let mut log = Log { draws: draws.iter(), calls: calls.iter() };
    let (mut count, mut failures) = (0, 0);
    let mut quench = |log: &mut Log, due: &dyn Fn(&[f64]) -> bool| -> Outcome<Basin> {
        match log.call()? {
            Call::Search { from, to, new, evaluations, success, .. } => {
                need(due(from), "a wrong step")?;
                count = u64::saturating_add(count, *evaluations);
                let point = to.iter().all(|x| x.is_finite());
                let good = *success && point && new.is_finite();
                failures += usize::from(!good);
                Ok(Basin { x: if point { to.clone() } else { from.clone() }, y: if point { finite(*new) } else { f64::INFINITY }, good })
            }
            c => Err(format!("a minimization was due, not {c:?}")),
        }
    };
    let report = |log: &mut Log, b: &Basin, accepted: bool| match log.call()? {
        Call::Hopped(x, y, a, stop) if (x, *y, *a) == (&b.x, b.y, accepted) => Ok(*stop),
        c => Err(format!("a step was to be reported, not {c:?}")),
    };
    let mut now = quench(&mut log, &|x| x == s.x0)?;
    report(&mut log, &now, true)?;
    let mut best = now.clone();
    let mut accepted = vec![];
    let mut last = 0;
    let mut status = "completed";
    for i in 1..=s.niter {
        // the step size from the whole history: it grows or shrinks at each multiple of the interval
        let mut size = s.stepsize;
        for k in (s.interval..=i).step_by(s.interval) {
            let rate = accepted[..k - 1].iter().filter(|&&a| a).count() as f64 / k as f64;
            let next = if rate > s.target_accept_rate { size / s.stepwise_factor } else { size * s.stepwise_factor };
            if next < f64::MAX / 2.0 {
                size = next;
            }
        }
        let mut moves = vec![];
        for _ in 0..now.x.len() {
            moves.push(size * (2.0 * log.u()? - 1.0));
        }
        let new = quench(&mut log, &|x| {
            x.iter().zip(now.x.iter().zip(&moves)).all(|(x, (a, m))| (x - a - m).abs() <= 1e-15 * (a.abs() + size) * 4.0)
        })?;
        let verdict = match log.call()? {
            Call::Test(x, y, a, b, v) if (x, *y, a, *b) == (&new.x, new.y, &now.x, now.y) => *v,
            c => return Err(format!("the caller's test was due, not {c:?}")),
        };
        let accept = verdict == 2 || {
            let u = log.u()?;
            // Metropolis: never a rise at temperature 0
            let rise = new.y - now.y;
            let chance = if new.y <= now.y { 1.0 } else if s.temperature == 0.0 { 0.0 } else { (-rise / s.temperature).exp() };
            need(chance == 0.0 || chance == 1.0 || (u - chance).abs() > 1e-13, "undecided acceptance")?;
            verdict == 0 && u <= chance && chance > 0.0 && (new.good || !now.good)
        };
        accepted.push(accept);
        if accept {
            if new.good && (!best.good || new.y < best.y) {
                best = new.clone();
                last = i;
            }
            now = new.clone();
        }
        if report(&mut log, &new, accept)? {
            status = "stopped";
            break;
        }
        if s.niter_success.is_some_and(|l| i - last > l) {
            status = "progress";
            break;
        }
    }
    log.end()?;
    need(claim.x == best.x && claim.fun.to_bits() == best.y.to_bits(), "another minimum")?;
    need((claim.nit, claim.nfev, claim.status) == (accepted.len(), count, status), "another nit, nfev or status")?;
    need((claim.success, claim.failures) == (best.good, failures), "another success")
}
