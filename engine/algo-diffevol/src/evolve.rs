//! The evolution. Adapted from SciPy 1.18.1, scipy/optimize/_differentialevolution.py; see PROVENANCE.md.

use crate::stats::{converged, convergence, sum};
use crate::{Crossover, Error, Factor, Init, Minimum, Mutation, Options, Problem, Progress, Source, Status, Updating, MAX_CELLS};

fn filled<T: Clone>(n: usize, x: T) -> Result<Vec<T>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| Error::Memory)?;
    v.resize(n, x);
    Ok(v)
}

/// The box: coordinates t in [0, 1] stand for middle + (t - 1/2) width, rounded for an integer variable.
struct Scale {
    middle: Vec<f64>,
    width: Vec<f64>,
    integer: Vec<bool>,
    /// The bounds as given.
    ends: Vec<(f64, f64)>,
    /// The ends of what `x` may give: integers for an integer variable.
    lo: Vec<f64>,
    hi: Vec<f64>,
}

impl Scale {
    fn new(lo: &[f64], hi: &[f64], integrality: &[bool]) -> Result<Scale, Error> {
        let n = lo.len();
        let mut s = Scale {
            middle: filled(n, 0.0)?,
            width: filled(n, 0.0)?,
            integer: filled(n, false)?,
            ends: filled(n, (0.0, 0.0))?,
            lo: filled(n, 0.0)?,
            hi: filled(n, 0.0)?,
        };
        for i in 0..n {
            let (a, b) = (lo[i], hi[i]);
            if !(a.is_finite() && b.is_finite() && a <= b && (b - a).is_finite()) {
                return Err(Error::Bounds);
            }
            s.ends[i] = (a, b);
            (s.lo[i], s.hi[i]) = (a, b);
            if integrality.get(i) == Some(&true) {
                (s.lo[i], s.hi[i]) = (a.ceil(), b.floor());
                if s.lo[i] > s.hi[i] {
                    return Err(Error::NoInteger);
                }
                s.integer[i] = true;
            }
            // the sum of bounds near the largest f64 may overflow where the difference doesn't
            let twice = a + b;
            s.middle[i] = if twice.is_finite() { 0.5 * twice } else { 0.5 * a + 0.5 * b };
            s.width[i] = (a - b).abs();
        }
        Ok(s)
    }

    fn x(&self, t: &[f64], out: &mut [f64]) {
        for (i, (x, t)) in out.iter_mut().zip(t).enumerate() {
            let mut y = self.middle[i] + (t - 0.5) * self.width[i];
            if self.integer[i] {
                y = y.round_ties_even();
            }
            // rounding may lead past an end: an integer variable from 0.3 on, to 0
            *x = y.clamp(self.lo[i], self.hi[i]);
        }
    }

    fn holds(&self, i: usize, x: f64) -> bool {
        self.ends[i].0 <= x && x <= self.ends[i].1
    }

    /// The coordinate of a value, within [0, 1].
    fn t(&self, i: usize, x: f64) -> f64 {
        if self.width[i] == 0.0 {
            return 0.5;
        }
        let recip = 1.0 / self.width[i];
        let past = x - self.middle[i];
        // the reciprocal of a tiny width overflows
        let t = if recip.is_finite() { past * recip } else { past / self.width[i] };
        (t + 0.5).clamp(0.0, 1.0)
    }
}

/// The caller's source with its range checked.
struct Draw<'a>(&'a mut dyn Source);

impl Draw<'_> {
    fn uniform(&mut self) -> Result<f64, Error> {
        Some(self.0.uniform()).filter(|u| (0.0..1.0).contains(u)).ok_or(Error::Source)
    }

    fn below(&mut self, n: usize) -> Result<usize, Error> {
        Some(self.0.below(n)).filter(|&i| i < n).ok_or(Error::Source)
    }

    /// Shuffles the numbers, with a poll of `problem` after every 2^20.
    fn shuffle(&mut self, a: &mut [usize], problem: &mut dyn Problem) -> Result<(), Error> {
        for i in (1..a.len()).rev() {
            if i % (1 << 20) == 0 && problem.cancelled() {
                return Err(Error::Cancelled);
            }
            let j = Some(self.0.below_in_shuffle(i + 1)).filter(|&j| j <= i).ok_or(Error::Source)?;
            a.swap(i, j);
        }
        Ok(())
    }
}

struct Evolution<'a> {
    problem: &'a mut dyn Problem,
    draw: Draw<'a>,
    options: &'a Options<'a>,
    scale: Scale,
    n: usize,
    /// Members.
    size: usize,
    /// Constraints.
    m: usize,
    /// Members in coordinates from 0 to 1.
    unit: Vec<f64>,
    energies: Vec<f64>,
    violations: Vec<f64>,
    nfev: u64,
    /// Whether f has been NaN.
    nan: bool,
    /// The indices shuffled to choose members: every shuffle starts from the order the last one left.
    order: Vec<usize>,
    mutant: Vec<f64>,
    chosen: Vec<bool>,
    /// The factor F of this generation.
    factor: f64,
    /// Numbers treated since the last poll.
    passed: usize,
}

pub fn minimize(
    problem: &mut dyn Problem,
    lo: &[f64],
    hi: &[f64],
    options: &Options,
    source: &mut dyn Source,
) -> Result<Minimum, Error> {
    let n = lo.len();
    let whole = |v: &[f64]| v.len() % n == 0;
    if n == 0
        || hi.len() != n
        || options.x0.is_some_and(|x| x.len() != n)
        || !(options.integrality.is_empty() || options.integrality.len() == n)
        || matches!(options.init, Init::Points(p) | Init::Unit(p) if !whole(p))
    {
        return Err(Error::Shape);
    }
    let (f0, f1) = match options.factor {
        Factor::Constant(f) => (f, f),
        Factor::Dither(a, b) => (a, b),
    };
    let is_factor = |f: f64| (0.0..2.0).contains(&f);
    if !(is_factor(f0)
        && is_factor(f1)
        && (0.0..=1.0).contains(&options.recombination)
        && options.tol.is_finite()
        && options.atol.is_finite())
    {
        return Err(Error::Option);
    }
    let scale = Scale::new(lo, hi, options.integrality)?;
    // SciPy counts every integer variable
    let varying = (0..n).filter(|&i| lo[i] < hi[i] || scale.integer[i]).count().max(1);
    let size = match options.init {
        Init::Points(p) | Init::Unit(p) => p.len() / n,
        _ => options.popsize.checked_mul(varying).ok_or(Error::TooLarge)?.max(5),
    };
    if size < 5 || (size < 6 && options.mutation == Mutation::Rand2) {
        return Err(Error::TooFew);
    }
    let m = problem.constraints();
    let cells = |k: usize| size.checked_mul(k).filter(|&c| c <= MAX_CELLS).ok_or(Error::TooLarge);
    let (points, limits) = (cells(n)?, cells(m)?);
    let mut order = filled(size, 0)?;
    order.iter_mut().enumerate().for_each(|(i, o)| *o = i);
    let mut e = Evolution {
        problem,
        draw: Draw(source),
        options,
        scale,
        n,
        size,
        m,
        unit: filled(points, 0.0)?,
        energies: filled(size, f64::INFINITY)?,
        violations: filled(limits, 0.0)?,
        nfev: 0,
        nan: false,
        order,
        mutant: filled(n, 0.0)?,
        chosen: filled(n, false)?,
        factor: f0,
        passed: 0,
    };
    e.start()?;
    e.run()
}

impl Evolution<'_> {
    fn poll(&mut self) -> Result<(), Error> {
        if self.problem.cancelled() {
            return Err(Error::Cancelled);
        }
        Ok(())
    }

    /// Polls after every 2^20 numbers treated.
    fn treated(&mut self, numbers: usize) -> Result<(), Error> {
        self.passed += numbers;
        if self.passed >= 1 << 20 {
            self.passed = 0;
            self.poll()?;
        }
        Ok(())
    }

    /// The initial population.
    fn start(&mut self) -> Result<(), Error> {
        let (n, size) = (self.n, self.size);
        match self.options.init {
            Init::Random | Init::LatinHypercube => {
                for i in 0..size {
                    self.poll()?;
                    for t in &mut self.unit[i * n..(i + 1) * n] {
                        *t = self.draw.uniform()?;
                    }
                }
            }
            Init::Points(p) => {
                if p.iter().any(|x| !x.is_finite()) {
                    return Err(Error::Start);
                }
                for (i, (t, &x)) in self.unit.iter_mut().zip(p).enumerate() {
                    *t = self.scale.t(i % n, x);
                }
            }
            Init::Unit(p) => {
                if !p.iter().all(|t| (0.0..=1.0).contains(t)) {
                    return Err(Error::Start);
                }
                self.unit.copy_from_slice(p);
            }
        }
        if matches!(self.options.init, Init::LatinHypercube) {
            // one member in each of `size` equal parts of every variable
            let part = 1.0 / size as f64;
            for i in 0..size {
                self.treated(n)?;
                for t in &mut self.unit[i * n..(i + 1) * n] {
                    *t = part * *t + i as f64 * part;
                }
            }
            let mut order = filled(size, 0)?;
            let mut column = filled(size, 0.0)?;
            for j in 0..n {
                self.poll()?;
                order.iter_mut().enumerate().for_each(|(i, o)| *o = i);
                self.draw.shuffle(&mut order, self.problem)?;
                for (column, order) in column.chunks_mut(1 << 20).zip(order.chunks(1 << 20)) {
                    self.treated(order.len())?;
                    for (c, &i) in column.iter_mut().zip(order) {
                        *c = self.unit[i * n + j];
                    }
                }
                for (k, column) in column.chunks(1 << 20).enumerate() {
                    self.treated(column.len())?;
                    for (i, &c) in column.iter().enumerate() {
                        self.unit[((k << 20) + i) * n + j] = c;
                    }
                }
            }
        }
        if let Some(x0) = self.options.x0 {
            for (i, &x) in x0.iter().enumerate() {
                if !self.scale.holds(i, x) {
                    return Err(Error::Start);
                }
                self.unit[i] = self.scale.t(i, x);
            }
        }
        Ok(())
    }

    /// The violations of x, and whether there are none.
    fn violations_of(&mut self, x: &[f64], out: &mut [f64]) -> Result<bool, Error> {
        if out.is_empty() {
            return Ok(true);
        }
        out.fill(0.0);
        self.problem.violations(x, out).ok_or(Error::Cancelled)?;
        for v in out.iter_mut() {
            *v = if v.is_nan() { f64::INFINITY } else { v.max(0.0) };
        }
        Ok(out.iter().all(|&v| v == 0.0))
    }

    /// The energies of the points `unit`, with their violations: f is evaluated where there are none, as far as the limit
    /// on evaluations allows.
    fn energies_of(&mut self, unit: &[f64], violations: &mut [f64], energies: &mut [f64]) -> Result<(), Error> {
        let (n, m) = (self.n, self.m);
        let mut xs: Vec<f64> = filled(unit.len(), 0.0)?;
        let mut at = filled(energies.len(), 0usize)?;
        let mut x = filled(n, 0.0)?;
        let mut count = 0;
        for i in 0..energies.len() {
            energies[i] = f64::INFINITY;
            self.poll()?;
            self.scale.x(&unit[i * n..(i + 1) * n], &mut x);
            if self.violations_of(&x, &mut violations[i * m..(i + 1) * m])? {
                xs[count * n..(count + 1) * n].copy_from_slice(&x);
                at[count] = i;
                count += 1;
            }
        }
        if let Some(limit) = self.options.maxfun {
            count = usize::try_from(limit.saturating_sub(self.nfev)).unwrap_or(usize::MAX).min(count);
        }
        // (none too are asked for, as SciPy does: a vectorized function counts its calls)
        let mut found = filled(count, f64::NAN)?;
        self.problem.values(&xs[..count * n], &mut found).ok_or(Error::Cancelled)?;
        self.nfev += count as u64;
        for (&i, y) in at.iter().zip(found) {
            self.nan |= y.is_nan();
            energies[i] = if y.is_nan() { f64::INFINITY } else { y };
        }
        Ok(())
    }

    /// All members are evaluated, and the best becomes member 0.
    fn evaluate(&mut self) -> Result<(), Error> {
        let unit = std::mem::take(&mut self.unit);
        let mut violations = std::mem::take(&mut self.violations);
        let mut energies = std::mem::take(&mut self.energies);
        self.energies_of(&unit, &mut violations, &mut energies)?;
        (self.unit, self.violations, self.energies) = (unit, violations, energies);
        self.promote();
        Ok(())
    }

    fn feasible(&self, i: usize) -> bool {
        self.violations[i * self.m..(i + 1) * self.m].iter().all(|&v| v == 0.0)
    }

    /// The first member of least energy among those that violate nothing, or of the least total violation, becomes member 0.
    fn promote(&mut self) {
        let mut best: Option<usize> = None;
        for i in 0..self.size {
            if self.feasible(i) && best.is_none_or(|b| self.energies[i] < self.energies[b]) {
                best = Some(i);
            }
        }
        let best = best.unwrap_or_else(|| {
            let total = |i: usize| sum(&self.violations[i * self.m..(i + 1) * self.m], &|v| v);
            let (mut b, mut least) = (0, total(0));
            for i in 1..self.size {
                let t = total(i);
                if t < least {
                    (b, least) = (i, t);
                }
            }
            b
        });
        if best != 0 {
            self.energies.swap(0, best);
            for j in 0..self.n {
                self.unit.swap(j, best * self.n + j);
            }
            for j in 0..self.m {
                self.violations.swap(j, best * self.m + j);
            }
        }
    }

    /// Whether a trial with this energy and these violations takes the place of member i.
    fn accepts(&self, energy: f64, violations: &[f64], i: usize) -> bool {
        // violations are 0 where a constraint is met, and energies infinite where one isn't: this is Lampinen's rule
        energy <= self.energies[i] && violations.iter().zip(&self.violations[i * self.m..]).all(|(a, b)| a <= b)
    }

    /// Up to five members other than `target`, in random order.
    fn select(&mut self, target: usize) -> Result<[usize; 5], Error> {
        self.draw.shuffle(&mut self.order, self.problem)?;
        let mut r = [0; 5];
        let first = self.order.iter().take(6).filter(|&&i| i != target);
        for (r, &i) in r.iter_mut().zip(first) {
            *r = i;
        }
        Ok(r)
    }

    /// Writes the mutant for `target`.
    fn mutate(&mut self, target: usize, r: [usize; 5]) {
        let n = self.n;
        let p = |i: usize, j: usize| self.unit[i * n + j];
        let f = self.factor;
        for (j, y) in self.mutant.iter_mut().enumerate() {
            let x = |k: usize| p(r[k], j);
            *y = match self.options.mutation {
                Mutation::Best1 => p(0, j) + f * (x(0) - x(1)),
                Mutation::Best2 => p(0, j) + f * (x(0) + x(1) - x(2) - x(3)),
                Mutation::Rand1 => x(0) + f * (x(1) - x(2)),
                Mutation::Rand2 => x(0) + f * (x(1) + x(2) - x(3) - x(4)),
                Mutation::CurrentToBest1 => p(target, j) + f * (p(0, j) - p(target, j) + x(0) - x(1)),
                Mutation::RandToBest1 => {
                    let v = x(0) + f * (p(0, j) - x(0));
                    v + f * (x(1) - x(2))
                }
            };
        }
    }

    /// Which coordinates are taken from the mutant; `fill` always is.
    fn choose(&mut self, fill: usize) -> Result<(), Error> {
        let (n, cr) = (self.n, self.options.recombination);
        match self.options.crossover {
            Crossover::Binomial => {
                for c in &mut self.chosen {
                    *c = self.draw.uniform()? < cr;
                }
                self.chosen[fill] = true;
            }
            Crossover::Exponential => {
                self.chosen.fill(false);
                let mut going = true;
                for i in 0..n {
                    going &= self.draw.uniform()? < cr || i == 0;
                    let j = fill + i;
                    self.chosen[if j < n { j } else { j - n }] = going;
                }
            }
        }
        Ok(())
    }

    /// The chosen coordinates of the mutant, the others of `target`.
    fn cross(&self, target: usize, trial: &mut [f64]) {
        let old = &self.unit[target * self.n..(target + 1) * self.n];
        for (j, t) in trial.iter_mut().enumerate() {
            *t = if self.chosen[j] { self.mutant[j] } else { old[j] };
        }
    }

    /// Draws the coordinates out of [0, 1] again.
    fn redraw(&mut self, trial: &mut [f64]) -> Result<(), Error> {
        for t in trial {
            if !(0.0..=1.0).contains(t) {
                *t = self.draw.uniform()?;
            }
        }
        Ok(())
    }

    /// One generation; false if the limit on evaluations ends it.
    fn generation(&mut self, work: &mut Work) -> Result<bool, Error> {
        if self.energies.iter().all(|e| e.is_infinite()) {
            // SciPy takes the population for a new one, unless its energies are NaN; replacements may also have changed
            // which member that isn't feasible violates least
            if self.nan {
                self.promote();
            } else {
                self.evaluate()?;
            }
        }
        if let Factor::Dither(a, b) = self.options.factor {
            let (a, b) = (a.min(b), a.max(b));
            self.factor = a + (b - a) * self.draw.uniform()?;
        }
        match self.options.updating {
            Updating::Immediate => self.immediate(work),
            Updating::Deferred => self.deferred(work),
        }
    }

    fn immediate(&mut self, work: &mut Work) -> Result<bool, Error> {
        let (n, m) = (self.n, self.m);
        let Work { trials, violations, x, .. } = work;
        for i in 0..self.size {
            if self.options.maxfun.is_some_and(|limit| self.nfev >= limit) {
                return Ok(false);
            }
            self.poll()?;
            let fill = self.draw.below(n)?;
            let r = self.select(i)?;
            self.mutate(i, r);
            self.choose(fill)?;
            self.cross(i, trials);
            self.redraw(trials)?;
            self.scale.x(trials, x);
            let mut energy = f64::INFINITY;
            if self.violations_of(x, violations)? {
                energy = self.problem.value(x).ok_or(Error::Cancelled)?;
                if energy.is_nan() {
                    self.nan = true;
                    energy = f64::INFINITY;
                }
                self.nfev += 1;
            }
            if self.accepts(energy, violations, i) {
                self.unit[i * n..(i + 1) * n].copy_from_slice(trials);
                self.energies[i] = energy;
                self.violations[i * m..(i + 1) * m].copy_from_slice(violations);
                if self.accepts(energy, violations, 0) {
                    self.promote();
                }
            }
        }
        Ok(true)
    }

    fn deferred(&mut self, work: &mut Work) -> Result<bool, Error> {
        let (n, m, size) = (self.n, self.m, self.size);
        if self.options.maxfun.is_some_and(|limit| self.nfev >= limit) {
            return Ok(false);
        }
        let Work { trials, violations, energies, members, fills, .. } = work;
        for (i, r) in members.iter_mut().enumerate() {
            self.poll()?;
            *r = self.select(i)?;
        }
        for f in fills.iter_mut() {
            *f = self.draw.below(n)?;
        }
        for i in 0..size {
            self.poll()?;
            self.mutate(i, members[i]);
            self.choose(fills[i])?;
            self.cross(i, &mut trials[i * n..(i + 1) * n]);
        }
        self.redraw(trials)?;
        self.energies_of(trials, violations, energies)?;
        for i in 0..size {
            let v = &violations[i * m..(i + 1) * m];
            if self.accepts(energies[i], v, i) {
                self.unit[i * n..(i + 1) * n].copy_from_slice(&trials[i * n..(i + 1) * n]);
                self.energies[i] = energies[i];
                self.violations[i * m..(i + 1) * m].copy_from_slice(v);
            }
        }
        self.promote();
        Ok(true)
    }

    fn population(&mut self, out: &mut [f64]) -> Result<(), Error> {
        let n = self.n;
        for (i, x) in out.chunks_exact_mut(n).enumerate() {
            self.treated(n)?;
            self.scale.x(&self.unit[i * n..(i + 1) * n], x);
        }
        Ok(())
    }

    fn run(mut self) -> Result<Minimum, Error> {
        let (n, m, size) = (self.n, self.m, self.size);
        self.evaluate()?;

        let (together, drawn) = if self.options.updating == Updating::Deferred { (size, size) } else { (1, 0) };
        let mut work = Work {
            trials: filled(together * n, 0.0)?,
            violations: filled(together * m, 0.0)?,
            energies: filled(together, 0.0)?,
            members: filled(drawn, [0; 5])?,
            fills: filled(drawn, 0)?,
            x: filled(n, 0.0)?,
        };
        let mut population = filled(size * n, 0.0)?;
        let (mut nit, mut status) = (0, Status::MaxIterations);
        while nit < self.options.maxiter {
            nit += 1;
            if !self.generation(&mut work)? {
                status = Status::MaxEvaluations;
                break;
            }
            self.population(&mut population)?;
            let now = Progress {
                x: &population[..n],
                fun: self.energies[0],
                nit,
                nfev: self.nfev,
                convergence: convergence(&self.energies, self.options.tol),
                population: &population,
                energies: &self.energies,
            };
            if self.problem.generation(&now) {
                status = Status::Stopped;
                break;
            }
            if converged(&self.energies, self.options.tol, self.options.atol) {
                status = Status::Converged;
                break;
            }
        }
        if nit == 0 || status == Status::MaxEvaluations {
            self.population(&mut population)?;
        }
        let mut x = filled(n, 0.0)?;
        x.copy_from_slice(&population[..n]);
        let mut violations = self.violations;
        violations.truncate(m);
        Ok(Minimum {
            x,
            fun: self.energies[0],
            nit,
            nfev: self.nfev,
            status,
            feasible: violations.iter().all(|&v| v == 0.0),
            violations,
            population,
            energies: self.energies,
        })
    }
}

/// Room for the trials: all of a generation, or one.
struct Work {
    trials: Vec<f64>,
    violations: Vec<f64>,
    energies: Vec<f64>,
    members: Vec<[usize; 5]>,
    fills: Vec<usize>,
    x: Vec<f64>,
}
