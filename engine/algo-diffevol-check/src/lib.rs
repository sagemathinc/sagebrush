//! Checks a run of differential evolution by doing it again from its random numbers, member by member and from the
//! definitions in SPEC.md, and comparing everything. Shares no code with the pack.

/// A random number of the run, in the order of drawing.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Draw {
    Uniform(f64),
    /// n and the number below n, for the coordinate always mutated.
    Coordinate(usize, usize),
    /// The same for an exchange of a shuffle.
    Exchange(usize, usize),
}

#[derive(Clone, Debug, PartialEq)]
pub enum First {
    Hypercube,
    Uniform,
    /// Members in the coordinates of the problem.
    Points(Vec<Vec<f64>>),
    /// Members in coordinates from 0 to 1.
    Unit(Vec<Vec<f64>>),
}

/// One run: names as in SciPy ("best1", ..., "randtobest1").
#[derive(Clone, Debug)]
pub struct Setup {
    pub lo: Vec<f64>,
    pub hi: Vec<f64>,
    pub integer: Vec<bool>,
    pub mutant: &'static str,
    pub exponential: bool,
    pub popsize: usize,
    /// One number, or two to draw between.
    pub factor: Vec<f64>,
    pub recombination: f64,
    pub tol: f64,
    pub atol: f64,
    pub maxiter: usize,
    /// The generation after which the caller asks to stop.
    pub stop: Option<usize>,
    pub maxfun: Option<u64>,
    pub first: First,
    pub x0: Option<Vec<f64>>,
    pub deferred: bool,
    pub constraints: usize,
}

/// What a run claims.
#[derive(Clone, Debug)]
pub struct Claim {
    pub x: Vec<f64>,
    pub fun: f64,
    pub nit: usize,
    pub nfev: u64,
    /// "converged", "iterations", "evaluations" or "stopped" (by the caller).
    pub status: &'static str,
    pub feasible: bool,
    pub violations: Vec<f64>,
    pub population: Vec<Vec<f64>>,
    pub energies: Vec<f64>,
    /// The points at which f was evaluated, in order.
    pub evaluated: Vec<Vec<f64>>,
    /// Best energy and measure of convergence after every generation.
    pub history: Vec<(f64, f64)>,
}

#[derive(Clone, Debug)]
struct Member {
    t: Vec<f64>,
    e: f64,
    v: Vec<f64>,
}

impl Member {
    fn ok(&self) -> bool {
        !self.v.iter().any(|&v| v > 0.0)
    }

    /// Lampinen's rule: whether self may replace `old`.
    fn beats(&self, old: &Member) -> bool {
        match (self.ok(), old.ok()) {
            (true, true) => self.e <= old.e,
            (true, false) => true,
            (false, _) => (0..self.v.len()).all(|i| self.v[i] <= old.v[i]),
        }
    }
}

type Value<'a> = &'a dyn Fn(&[f64]) -> f64;
type Violations<'a> = &'a dyn Fn(&[f64]) -> Vec<f64>;

struct Replay<'a> {
    s: &'a Setup,
    f: Value<'a>,
    g: Violations<'a>,
    draws: std::slice::Iter<'a, Draw>,
    evaluated: Vec<Vec<f64>>,
    /// Whether f has been NaN.
    nan: bool,
    pop: Vec<Member>,
    order: Vec<usize>,
}

/// The sum in NumPy's order: eight running sums for each block of at most 128, longer lists halved at a multiple of 8.
fn numpy_sum(v: &[f64]) -> f64 {
    match v.len() {
        0..8 => v.iter().sum(),
        8..=128 => {
            let whole = v.len() / 8 * 8;
            let lane: Vec<f64> = (0..8).map(|k| v[..whole].iter().skip(k).step_by(8).copied().reduce(|a, b| a + b).unwrap_or(0.0)).collect();
            let pairs: Vec<f64> = lane.chunks(2).map(|p| p[0] + p[1]).collect();
            v[whole..].iter().fold((pairs[0] + pairs[1]) + (pairs[2] + pairs[3]), |s, x| s + x)
        }
        n => {
            let (a, b) = v.split_at(n / 16 * 8);
            numpy_sum(a) + numpy_sum(b)
        }
    }
}

/// Half the sum of the bounds, also where the sum overflows.
fn middle(lo: f64, hi: f64) -> f64 {
    if (lo + hi).is_infinite() { lo / 2.0 + hi / 2.0 } else { 0.5 * (lo + hi) }
}

fn same(a: f64, b: f64) -> bool {
    a.to_bits() == b.to_bits() || a == b
}

impl Replay<'_> {
    fn uniform(&mut self) -> Result<f64, String> {
        match self.draws.next() {
            Some(&Draw::Uniform(u)) if (0.0..1.0).contains(&u) => Ok(u),
            d => Err(format!("a uniform number was due, not {d:?}")),
        }
    }

    fn coordinate(&mut self) -> Result<usize, String> {
        match self.draws.next() {
            Some(&Draw::Coordinate(n, i)) if n == self.s.lo.len() && i < n => Ok(i),
            d => Err(format!("a coordinate was due, not {d:?}")),
        }
    }

    fn shuffle(&mut self, a: &mut [usize]) -> Result<(), String> {
        for i in (2..=a.len()).rev() {
            match self.draws.next() {
                Some(&Draw::Exchange(n, j)) if n == i && j < n => a.swap(i - 1, j),
                d => return Err(format!("an exchange among {i} was due, not {d:?}")),
            }
        }
        Ok(())
    }

    fn point(&self, t: &[f64]) -> Vec<f64> {
        let s = self.s;
        (0..t.len())
            .map(|i| {
                let (lo, hi) = (s.lo[i], s.hi[i]);
                let x = middle(lo, hi) + (t[i] - 0.5) * (hi - lo);
                if s.integer.get(i) == Some(&true) {
                    // to the nearest integer, the even one of two
                    let (a, b) = (x.floor(), x.ceil());
                    let near = if x - a < b - x || (x - a == b - x && a % 2.0 == 0.0) { a } else { b };
                    near.max(lo.ceil()).min(hi.floor())
                } else {
                    x.max(lo).min(hi)
                }
            })
            .collect()
    }

    /// The coordinates from 0 to 1 of a given point.
    fn unit(&self, x: &[f64]) -> Vec<f64> {
        let s = self.s;
        (0..x.len())
            .map(|i| {
                let w = s.hi[i] - s.lo[i];
                let from = x[i] - middle(s.lo[i], s.hi[i]);
                if w == 0.0 {
                    0.5
                } else {
                    (if (1.0 / w).is_infinite() { from / w } else { from * (1.0 / w) } + 0.5).max(0.0).min(1.0)
                }
            })
            .collect()
    }

    /// Violations and energies of new members, one after the other.
    fn judge(&mut self, ts: Vec<Vec<f64>>) -> Vec<Member> {
        let mut out = vec![];
        for t in ts {
            let x = self.point(&t);
            let v: Vec<f64> = if self.s.constraints == 0 { vec![] } else { (self.g)(&x) };
            let v = v.iter().map(|&v| if v.is_nan() { f64::INFINITY } else if v > 0.0 { v } else { 0.0 }).collect();
            let mut m = Member { t, e: f64::INFINITY, v };
            if m.ok() && self.s.maxfun.is_none_or(|l| (self.evaluated.len() as u64) < l) {
                let e = (self.f)(&x);
                self.evaluated.push(x);
                if e.is_nan() {
                    self.nan = true;
                } else {
                    m.e = e;
                }
            }
            out.push(m);
        }
        out
    }

    /// The best member goes to the front, in exchange.
    fn front(&mut self) {
        let ok: Vec<usize> = (0..self.pop.len()).filter(|&i| self.pop[i].ok()).collect();
        let key = |i: usize| if ok.is_empty() { numpy_sum(&self.pop[i].v) } else { self.pop[i].e };
        let from: Vec<usize> = if ok.is_empty() { (0..self.pop.len()).collect() } else { ok.clone() };
        let least = from.iter().map(|&i| key(i)).fold(f64::INFINITY, f64::min);
        let i = from.into_iter().find(|&i| key(i) == least).unwrap_or(0);
        self.pop.swap(0, i);
    }

    /// The members r0, r1, ... for a target.
    fn others(&mut self, target: usize) -> Result<Vec<usize>, String> {
        let mut order = std::mem::take(&mut self.order);
        self.shuffle(&mut order)?;
        let mut r: Vec<usize> = order[..order.len().min(6)].to_vec();
        self.order = order;
        r.retain(|&i| i != target);
        r.truncate(5);
        Ok(r)
    }

    fn mutant(&self, target: usize, r: &[usize], f: f64) -> Vec<f64> {
        (0..self.s.lo.len())
            .map(|j| {
                let at = |i: usize| self.pop[i].t[j];
                match self.s.mutant {
                    "best1" => at(0) + f * (at(r[0]) - at(r[1])),
                    "best2" => at(0) + f * (at(r[0]) + at(r[1]) - at(r[2]) - at(r[3])),
                    "rand1" => at(r[0]) + f * (at(r[1]) - at(r[2])),
                    "rand2" => at(r[0]) + f * (at(r[1]) + at(r[2]) - at(r[3]) - at(r[4])),
                    "currenttobest1" => at(target) + f * (at(0) - at(target) + at(r[0]) - at(r[1])),
                    _ => (at(r[0]) + f * (at(0) - at(r[0]))) + f * (at(r[1]) - at(r[2])),
                }
            })
            .collect()
    }

    fn crossed(&mut self, target: usize, r: &[usize], f: f64, fill: usize) -> Result<Vec<f64>, String> {
        let n = self.s.lo.len();
        let new = self.mutant(target, r, f);
        let mut t = self.pop[target].t.clone();
        let mut below = vec![];
        for _ in 0..n {
            below.push(self.uniform()? < self.s.recombination);
        }
        if self.s.exponential {
            // the mutated run: `fill`, and further ones as long as the numbers after the first are below
            let length = 1 + below[1..].iter().take_while(|&&b| b).count();
            for k in fill..fill + length {
                t[k % n] = new[k % n];
            }
        } else {
            for j in (0..n).filter(|&j| j == fill || below[j]) {
                t[j] = new[j];
            }
        }
        Ok(t)
    }

    fn redraw(&mut self, t: &mut [f64]) -> Result<(), String> {
        for t in t {
            if *t < 0.0 || *t > 1.0 {
                *t = self.uniform()?;
            }
        }
        Ok(())
    }

    fn first(&mut self) -> Result<(), String> {
        let s = self.s;
        let n = s.lo.len();
        let varying = (0..n).filter(|&i| s.lo[i] != s.hi[i] || s.integer.get(i) == Some(&true)).count();
        let size = 5.max(s.popsize * varying.max(1));
        let mut ts: Vec<Vec<f64>> = match &s.first {
            First::Points(p) => p.iter().map(|x| self.unit(x)).collect(),
            First::Unit(p) => p.clone(),
            _ => {
                let mut ts = vec![];
                for _ in 0..size {
                    ts.push((0..n).map(|_| self.uniform()).collect::<Result<Vec<f64>, String>>()?);
                }
                ts
            }
        };
        if s.first == First::Hypercube {
            let part = 1.0 / size as f64;
            let old = ts.clone();
            for j in 0..n {
                let mut order: Vec<usize> = (0..size).collect();
                self.shuffle(&mut order)?;
                for i in 0..size {
                    ts[i][j] = part * old[order[i]][j] + part * order[i] as f64;
                }
            }
        }
        if let Some(x) = &s.x0 {
            ts[0] = self.unit(x);
        }
        self.order = (0..ts.len()).collect();
        self.pop = self.judge(ts);
        self.front();
        Ok(())
    }

    /// False if the limit on evaluations ends it.
    fn generation(&mut self) -> Result<bool, String> {
        let s = self.s;
        if self.pop.iter().all(|m| m.e.is_infinite()) {
            if !self.nan {
                let again = self.pop.iter().map(|m| m.t.clone()).collect();
                self.pop = self.judge(again);
            }
            self.front();
        }
        let f = if s.factor.len() == 1 {
            s.factor[0]
        } else {
            let (a, b) = (s.factor[0].min(s.factor[1]), s.factor[0].max(s.factor[1]));
            a + (b - a) * self.uniform()?
        };
        let full = |r: &Self| s.maxfun.is_some_and(|l| r.evaluated.len() as u64 >= l);
        if s.deferred {
            if full(self) {
                return Ok(false);
            }
            let size = self.pop.len();
            let rs = (0..size).map(|i| self.others(i)).collect::<Result<Vec<_>, _>>()?;
            let fills = (0..size).map(|_| self.coordinate()).collect::<Result<Vec<_>, _>>()?;
            let mut ts = (0..size).map(|i| self.crossed(i, &rs[i], f, fills[i])).collect::<Result<Vec<_>, _>>()?;
            for t in &mut ts {
                self.redraw(t)?;
            }
            for (i, m) in self.judge(ts).into_iter().enumerate() {
                if m.beats(&self.pop[i]) {
                    self.pop[i] = m;
                }
            }
            self.front();
        } else {
            for i in 0..self.pop.len() {
                if full(self) {
                    return Ok(false);
                }
                let fill = self.coordinate()?;
                let r = self.others(i)?;
                let mut t = self.crossed(i, &r, f, fill)?;
                self.redraw(&mut t)?;
                let m = self.judge(vec![t]).remove(0);
                if m.beats(&self.pop[i]) {
                    self.pop[i] = m.clone();
                    if m.beats(&self.pop[0]) {
                        self.front();
                    }
                }
            }
        }
        Ok(true)
    }

    /// Mean and standard deviation, divided by the largest energy, which comes third; None if one is infinite.
    fn spread(&self) -> Option<(f64, f64, f64)> {
        let top = self.pop.iter().fold(0.0f64, |m, p| m.max(p.e.abs()));
        if top.is_infinite() {
            return None;
        }
        if top == 0.0 {
            return Some((0.0, 0.0, 1.0));
        }
        let e: Vec<f64> = self.pop.iter().map(|m| m.e / top).collect();
        let n = e.len() as f64;
        // from the first energy: no rounding when all are equal
        let shift = e.iter().map(|x| x - e[0]).sum::<f64>() / n;
        let square = e.iter().map(|x| (x - e[0] - shift).powi(2)).sum::<f64>() / n;
        Some((e[0] + shift, square.sqrt(), top))
    }
}

/// Whether `claim` is what the run with these random numbers gives.
pub fn verify(s: &Setup, f: Value, g: Violations, draws: &[Draw], claim: &Claim) -> Result<(), String> {
    let n = s.lo.len();
    // what can be seen without the run
    let inside = |x: &[f64]| {
        x.len() == n && (0..n).all(|i| s.lo[i] <= x[i] && x[i] <= s.hi[i] && (s.integer.get(i) != Some(&true) || x[i].fract() == 0.0))
    };
    if !inside(&claim.x) || !claim.population.iter().all(|x| inside(x)) || !claim.evaluated.iter().all(|x| inside(x)) {
        return Err("a point is out of the bounds, or not an integer".into());
    }
    if claim.population.first() != Some(&claim.x) || claim.energies.first().map(|e| e.to_bits()) != Some(claim.fun.to_bits()) {
        return Err("x isn't member 0".into());
    }
    if claim.fun.is_finite() && !same((f)(&claim.x), claim.fun) {
        return Err("fun isn't f(x)".into());
    }
    if claim.feasible != claim.violations.iter().all(|&v| v == 0.0) {
        return Err("feasible isn't what the violations say".into());
    }
    if s.maxfun.is_some_and(|l| claim.nfev > l) || claim.nit > s.maxiter {
        return Err("a limit is exceeded".into());
    }
    if s.constraints == 0 && claim.history.windows(2).any(|w| w[1].0 > w[0].0) {
        return Err("the best energy increases".into());
    }

    let mut r = Replay { s, f, g, draws: draws.iter(), evaluated: vec![], nan: false, pop: vec![], order: vec![] };
    r.first()?;
    let (mut nit, mut status) = (0, "iterations");
    let mut history: Vec<(f64, f64, f64)> = vec![];
    while nit < s.maxiter {
        nit += 1;
        if !r.generation()? {
            status = "evaluations";
            break;
        }
        let spread = r.spread();
        // the least and the largest measure for a mean with a rounding error of the size of the largest energy's
        let measure = |shift: f64| match spread {
            None => 0.0,
            Some((mean, std, top)) => s.tol / (std / ((mean.abs() + shift).max(0.0) + f64::EPSILON / top) + f64::EPSILON),
        };
        let (a, b) = (measure(-1e-15), measure(1e-15));
        history.push((r.pop[0].e, a.min(b), a.max(b)));
        if s.stop == Some(nit) {
            status = "stopped";
            break;
        }
        if let Some((mean, std, top)) = spread {
            let mut atol = s.atol / top;
            if s.atol < 0.0 && atol == 0.0 {
                atol = -1e-320;
            }
            let limit = atol + s.tol * mean.abs();
            let near = limit.is_finite() && (std - limit).abs() <= 1e-12 * (std + limit.abs()) + 1e-15 * mean.abs() && std != 0.0;
            let equal = r.pop.iter().all(|m| m.e == r.pop[0].e);
            // within rounding of the limit either decision is right; without tolerances the rule is exact: all energies are equal
            if if s.tol == 0.0 && s.atol == 0.0 { equal } else if near { (claim.nit, claim.status) == (nit, "converged") } else { std <= limit } {
                status = "converged";
                break;
            }
        }
    }
    if (nit, status) != (claim.nit, claim.status) {
        return Err(format!("ends after {nit} generations: {status}"));
    }
    if r.draws.next().is_some() {
        return Err("random numbers are left over".into());
    }
    if claim.nfev != r.evaluated.len() as u64 {
        return Err("nfev isn't the number of evaluations".into());
    }
    let equal = |a: &[f64], b: &[f64]| a.len() == b.len() && a.iter().zip(b).all(|(a, b)| same(*a, *b));
    if claim.evaluated.len() != r.evaluated.len() || !claim.evaluated.iter().zip(&r.evaluated).all(|(a, b)| equal(a, b)) {
        return Err("f was evaluated at other points".into());
    }
    if claim.population.len() != r.pop.len() || claim.energies.len() != r.pop.len() {
        return Err("another population size".into());
    }
    for (i, m) in r.pop.iter().enumerate() {
        if !equal(&claim.population[i], &r.point(&m.t)) || !same(claim.energies[i], m.e) {
            return Err(format!("member {i} is another"));
        }
    }
    if !equal(&claim.violations, &r.pop[0].v) {
        return Err("other violations".into());
    }
    // the deviation loses digits when the energies are close together
    let close = |a: f64, low: f64, high: f64| {
        (low - 1e-6 * low.abs() <= a && a <= high + 1e-6 * high.abs()) || low.abs().max(high.abs()) > 1e6 * s.tol.abs()
    };
    if claim.history.len() != history.len()
        || !claim.history.iter().zip(&history).all(|(a, b)| same(a.0, b.0) && close(a.1, b.1, b.2))
    {
        return Err("another history".into());
    }
    Ok(())
}
