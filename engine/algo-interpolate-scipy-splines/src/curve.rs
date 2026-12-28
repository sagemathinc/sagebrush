//! Fits with a smoothing factor to points on a line or on a curve, open or periodic, with knots chosen automatically.
//!
//! Adapted from SciPy 1.18.1 (BSD 3-clause, LICENSE-SCIPY.txt), scipy/interpolate/src/dfitpack.c, a translation of P. Dierckx's
//! FITPACK: `Problem::fit` from curfit, percur, parcur and clocur with fpcurf, fpperi, fppara and fpclos; `Problem::add_knots`
//! from fpknot; `periodic_support` from fpchep. `chord_lengths` from parcur. The default smoothing factors and knot limits are
//! those of _fitpack_impl.py and _fitpack2.py.

use crate::interp::{agree, cancels, extend, join, unsupported};
use crate::qr::{find_p, jumps, more_knots, BandQr};
use crate::{cells, finite_input, increasing, zeros, BSpline, Cancel, Error, Meter, Status};
use bspline::{Knots, Outside};

/// The options of `splrep` and `splprep`.
#[derive(Clone, Copy, Debug, Default)]
pub struct FitOptions<'a> {
    /// One weight per point; 1 if not given.
    pub weights: Option<&'a [f64]>,
    /// The interval of the spline; first and last site if not given. Not for periodic fits.
    pub bounds: Option<(f64, f64)>,
    /// 1..=5; 3 if not given.
    pub degree: Option<usize>,
    /// The smoothing factor s. If not given: m - sqrt(2m), but 0 in `splrep` without weights.
    pub smoothing: Option<f64>,
    /// Interior knots: the least-squares spline on them, whatever s is.
    pub knots: Option<&'a [f64]>,
    /// The largest number of knots; if not given, as many as interpolation needs.
    pub max_knots: Option<usize>,
    pub periodic: bool,
}

/// A fitted spline.
#[derive(Clone, Debug)]
pub struct Fit {
    pub spline: BSpline,
    /// The weighted sum of the squared residuals. For an interpolating spline that is what rounding leaves, not exactly 0.
    pub fp: f64,
    pub status: Status,
    /// The sites: x, or the parameter values of the points.
    pub sites: Vec<f64>,
    state: State,
}

/// What a later fit to the same data with a smaller s starts from.
#[derive(Clone, Debug, Default)]
struct State {
    interior: Vec<f64>,
    /// Data strictly inside each knot interval.
    counts: Vec<usize>,
    fp0: f64,
    old: f64,
    added: usize,
}

struct Problem<'a> {
    x: &'a [f64],
    /// One row of `dim` numbers per site.
    y: &'a [f64],
    w: Option<&'a [f64]>,
    dim: usize,
    k: usize,
    a: f64,
    b: f64,
    periodic: bool,
}

/// A least-squares spline with what is needed to go on from it.
struct Stage {
    t: Vec<f64>,
    c: Vec<f64>,
    fp: f64,
    qr: BandQr,
    offset: Vec<usize>,
    basis: Vec<f64>,
    /// The weighted squared residual at each datum.
    residuals: Vec<f64>,
    /// Why c can't be returned: it isn't the only solution, or rounding errors decide it.
    many: Option<Error>,
}

impl Problem<'_> {
    fn weight(&self, i: usize) -> f64 {
        self.w.map_or(1.0, |w| w[i])
    }

    /// Number of data that count: the last point of a periodic set is the first one again.
    fn used(&self) -> usize {
        self.x.len() - self.periodic as usize
    }

    fn knots(&self, interior: &[f64]) -> Result<Vec<f64>, Error> {
        let k = self.k;
        let mut t = zeros(cells(interior.len() + 2 * k + 2, 1)?)?;
        t[..=k].fill(self.a);
        t[k + 1..k + 1 + interior.len()].copy_from_slice(interior);
        t[k + 1 + interior.len()..].fill(self.b);
        if self.periodic {
            extend(&mut t, k);
        }
        crate::finite_result(&t)?;
        Ok(t)
    }

    fn interpolation_knots(&self) -> Vec<f64> {
        let (x, k, m) = (self.x, self.k, self.x.len());
        let mid = |i: usize| if k % 2 == 0 { (x[i] + x[i - 1]) * 0.5 } else { x[i] };
        if self.periodic {
            (1..m - 1).map(mid).collect()
        } else {
            (0..m - k - 1).map(|l| mid(l + k / 2 + 1)).collect()
        }
    }

    /// All coefficients from the free ones.
    fn close(&self, mut c: Vec<f64>) -> Result<Vec<f64>, Error> {
        if self.periodic {
            cells(self.used() + self.k, self.dim)?;
            c.try_reserve_exact(self.k * self.dim).map_err(|_| Error::TooLarge)?;
            for i in 0..self.k * self.dim {
                c.push(c[i]);
            }
        }
        Ok(c)
    }

    fn least_squares(&self, interior: &[f64], meter: &mut Meter) -> Result<Stage, Error> {
        let (k, dim) = (self.k, self.dim);
        let t = self.knots(interior)?;
        let used = self.used();
        let knots = Knots::new(&t, k)?;
        let d = knots.design(&self.x[..used], 0, Outside::Error, meter.raw())?;
        // Without the functions that get no site of their own the solution is unique, with the same fitted values. Decided from
        // the knots: rounding turns a zero pivot into a small one, and that takes part of the residual away.
        let without = if self.periodic { Vec::new() } else { unsupported(self.x, |i| self.weight(i) != 0.0, &knots) };
        let free = interior.len() + if self.periodic { 1 } else { k + 1 };
        let mut qr = BandQr::new(free, k + 1, self.periodic, dim)?;
        let mut reduced = if without.is_empty() { None } else { Some(qr.clone()) };
        let mut left_out = vec![false; if without.is_empty() { 0 } else { free }];
        without.iter().for_each(|&j| left_out[j] = true);
        let mut row = vec![0.0; k + 1];
        let mut right = vec![0.0; dim];
        let (mut fp, mut size) = (0.0, 0.0);
        let mut i = 0;
        while i < used {
            let (next, w, scatter, part) = join(&self.x[..used], self.y, dim, |i| self.weight(i), i, &mut right);
            meter.tick((next - i) * dim)?;
            for (r, v) in row.iter_mut().zip(&d.data[i * (k + 1)..]) {
                *r = v * w;
            }
            size += part;
            let rest = qr.add(d.offset[i], &row, &right, 0, meter)?;
            fp += scatter
                + match &mut reduced {
                None => rest,
                Some(q) => {
                    for (r, out) in row.iter_mut().zip(&left_out[d.offset[i]..]) {
                        if *out {
                            *r = 0.0;
                        }
                    }
                    q.add(d.offset[i], &row, &right, 0, meter)?
                }
            };
            i = next;
        }
        if let Some(q) = &mut reduced {
            without.iter().for_each(|&j| q.leave_out(j));
        }
        let solver = reduced.as_ref().unwrap_or(&qr);
        let c = self.close(solver.solve(meter)?)?;
        if !fp.is_finite() {
            return Err(Error::Overflow);
        }
        let mut stage = Stage { t, c, fp, qr, offset: d.offset, basis: d.data, residuals: Vec::new(), many: without.first().map(|&j| Error::SchoenbergWhitney(j)) };
        stage.residuals = self.residuals(&stage.c, &stage, meter)?;
        if size.is_finite() && !agree(fp, stage.residuals.iter().sum(), size) {
            // rounding errors decide c; the smoothing spline on these knots can be fine
            stage.many = stage.many.or(Some(Error::Singular(reduced.as_ref().unwrap_or(&stage.qr).smallest())));
        }
        Ok(stage)
    }

    /// An error if rounding errors decide the values at the data, and with them fp.
    fn certain(&self, stage: &Stage, c: &[f64], meter: &mut Meter) -> Result<(), Error> {
        cancels(&stage.basis, &stage.offset, c, self.y, self.dim, |i| self.weight(i) != 0.0, meter)
    }

    /// The weighted squared residual at each datum.
    fn residuals(&self, c: &[f64], stage: &Stage, meter: &mut Meter) -> Result<Vec<f64>, Error> {
        let (w, dim) = (self.k + 1, self.dim);
        let mut out = zeros(self.used())?;
        for (i, o) in out.iter_mut().enumerate() {
            meter.tick(w * dim)?;
            let row = &stage.basis[i * w..(i + 1) * w];
            let c = &c[stage.offset[i] * dim..];
            for j in 0..dim {
                let s: f64 = row.iter().enumerate().map(|(l, h)| h * c[l * dim + j]).sum();
                let e = self.weight(i) * (s - self.y[i * dim + j]);
                *o += e * e;
            }
        }
        Ok(out)
    }

    /// The squared residuals summed over each knot interval, half of the one at a knot to either side.
    fn by_interval(&self, stage: &Stage, intervals: usize) -> Vec<f64> {
        let mut sums = vec![0.0; intervals];
        let (mut part, mut at) = (0.0, 0);
        for (i, &e) in stage.residuals.iter().enumerate() {
            let j = stage.offset[i];
            part += e;
            if j > at {
                sums[at] = part - 0.5 * e;
                part = 0.5 * e;
                at = j;
            } else if self.periodic && i == 0 {
                sums[intervals - 1] = e;
            }
        }
        if at < intervals {
            if self.periodic && at == intervals - 1 {
                sums[at] += part;
            } else {
                sums[at] = part;
            }
        }
        sums
    }

    /// Adds up to `number` knots, each at a datum in the middle of the interval with the largest sum. False if no interval
    /// can take one.
    fn add_knots(&self, state: &mut State, sums: &mut Vec<f64>, number: usize, most: usize, full: usize, meter: &mut Meter) -> Result<bool, Error> {
        for _ in 0..number {
            meter.tick(state.counts.len())?;
            if !split_worst(self.x, &mut state.interior, &mut state.counts, sums) {
                return Ok(false);
            }
            if state.interior.len() == full {
                // with repeated sites these would be repeated knots
                if self.x.windows(2).all(|p| p[0] < p[1]) {
                    state.interior = self.interpolation_knots();
                }
                return Ok(true);
            }
            if state.interior.len() == most {
                return Ok(true);
            }
        }
        Ok(true)
    }

    fn fit(&self, s: f64, max_knots: usize, start: Option<&State>, meter: &mut Meter) -> Result<(BSpline, f64, Status, State), Error> {
        let (m, k) = (self.x.len(), self.k);
        let acc = 0.001 * s;
        // numbers of interior knots
        let full = if self.periodic { m - 2 } else { m - k - 1 };
        let most = max_knots.checked_sub(2 * k + 2).ok_or(Error::KnotLimit)?;
        let mut state = State::default();
        let warm = start.filter(|v| s > 0.0 && !v.interior.is_empty() && v.fp0 > s);
        if s == 0.0 && full > 0 {
            if most < full {
                return Err(Error::KnotLimit);
            }
            state.interior = self.interpolation_knots();
        } else if let Some(v) = warm {
            state = v.clone();
        } else if self.periodic {
            let (c, fp0) = self.constant()?;
            if fp0 - s < acc || full == 0 || most == 0 {
                let t = self.knots(&[])?;
                let c = (0..=k).flat_map(|_| c.iter().copied()).collect();
                let status = if fp0 - s < acc || full == 0 { Status::Polynomial } else { Status::KnotLimit };
                state.fp0 = fp0;
                return Ok((BSpline::computed(&t, c, k, self.dim)?, fp0, status, state));
            }
            let mid = m.div_ceil(2);
            state = State { interior: vec![self.x[mid - 1]], counts: vec![mid.saturating_sub(2), m - 1 - mid], fp0, old: fp0, added: 1 };
        } else {
            state.counts = vec![m - 2];
        }
        loop {
            let stage = self.least_squares(&state.interior, meter)?;
            let polynomial = state.interior.is_empty() && !self.periodic;
            if polynomial {
                state.fp0 = stage.fp;
            }
            // a least-squares spline is an answer only if it is the only one; the smoothing spline is, if the polynomial is
            let done = |status, c: Vec<f64>, fp, meter: &mut Meter| {
                self.certain(&stage, &c, meter)?;
                Ok((BSpline::computed(&stage.t, c, k, self.dim)?, fp, status, state.clone()))
            };
            let excess = stage.fp - s;
            if let (Some(e), true) = (stage.many, polynomial) {
                return Err(e);
            }
            if s > 0.0 && ((excess.abs() < acc && stage.many.is_none()) || (polynomial && excess < 0.0)) {
                return done(if polynomial { Status::Polynomial } else { Status::Fitted }, stage.c.clone(), stage.fp, meter);
            }
            if excess < 0.0 {
                let (c, fp, status) = self.smooth(&stage, s, state.fp0, meter)?;
                return done(status, c, fp, meter);
            }
            let last = state.interior.len() == full || state.interior.len() >= most;
            if let (Some(e), true) = (stage.many, last) {
                return Err(e);
            }
            if state.interior.len() == full {
                // the rotations leave nothing; what rounding leaves is in the residuals
                let fp = stage.residuals.iter().sum();
                crate::finite_result(&[fp])?;
                return done(Status::Interpolating, stage.c.clone(), fp, meter);
            }
            if state.interior.len() >= most {
                return done(Status::KnotLimit, stage.c.clone(), stage.fp, meter);
            }
            state.added = if polynomial { 1 } else { more_knots(state.added, state.old - stage.fp, excess, acc) };
            state.old = stage.fp;
            let mut sums = self.by_interval(&stage, state.counts.len());
            let before = state.clone();
            let added = state.added;
            if !self.add_knots(&mut state, &mut sums, added, most, full, meter)? && state.interior.len() == before.interior.len() {
                return match stage.many {
                    Some(e) => Err(e),
                    None => self.certain(&stage, &stage.c, meter).and(Ok((BSpline::computed(&stage.t, stage.c, k, self.dim)?, stage.fp, Status::NoKnot, before))),
                };
            }
        }
    }

    /// The weighted mean and its sum of squares: the periodic spline without interior knots.
    fn constant(&self) -> Result<(Vec<f64>, f64), Error> {
        let mut mean = vec![0.0; self.dim];
        let (mut total, mut fp) = (0.0, 0.0);
        for i in 0..self.used() {
            let w2 = self.weight(i) * self.weight(i);
            total += w2;
            for (c, y) in mean.iter_mut().zip(&self.y[i * self.dim..]) {
                *c += (y - *c) * (w2 / total);
            }
        }
        for i in 0..self.used() {
            for (c, y) in mean.iter().zip(&self.y[i * self.dim..]) {
                let e = self.weight(i) * (y - c);
                fp += e * e;
            }
        }
        crate::finite_result(&mean)?;
        crate::finite_result(&[fp])?;
        Ok((mean, fp))
    }

    /// The smoothing spline on the knots of `stage` with fp = s.
    fn smooth(&self, stage: &Stage, s: f64, fp0: f64, meter: &mut Meter) -> Result<(Vec<f64>, f64, Status), Error> {
        let b = jumps(&stage.t, self.k, meter)?;
        let wide = stage.qr.widened(self.k + 2)?;
        let zero = vec![0.0; self.dim];
        let mut row = vec![0.0; self.k + 2];
        let mut best = (stage.c.clone(), stage.fp);
        let start = stage.qr.n as f64 / stage.qr.trace();
        let status = find_p(start, fp0 - s, stage.fp - s, s, 0.001 * s, 20, |p| {
            let mut g = wide.clone();
            for (i, jump) in b.chunks_exact(self.k + 2).enumerate() {
                for (r, v) in row.iter_mut().zip(jump) {
                    *r = v * (1.0 / p);
                }
                g.add(i, &row, &zero, self.k + 2, meter)?;
            }
            let c = self.close(g.solve(meter)?)?;
            let fp = self.residuals(&c, stage, meter)?.iter().sum();
            best = (c, fp);
            Ok(fp)
        })?;
        crate::finite_result(&[best.1])?;
        Ok((best.0, best.1, status))
    }
}

/// Which of the `count` data after x[begin] becomes the next knot: the middle one. If its site is a knot already (x[begin] and
/// x[begin+count+1] are), the nearest one that isn't. None if there is no other site between.
fn middle(x: &[f64], begin: usize, count: usize) -> Option<usize> {
    let (left, right) = (x[begin], x[begin + count + 1]);
    let half = count / 2 + 1;
    let inside = &x[begin + 1..=begin + count];
    let place = if x[begin + half] == left {
        inside.partition_point(|&v| v <= left) + 1
    } else if x[begin + half] == right {
        inside.partition_point(|&v| v < right)
    } else {
        half
    };
    (1..=count).contains(&place).then_some(place).filter(|&p| left < x[begin + p] && x[begin + p] < right)
}

/// Splits the interval with the largest sum among those with data inside, at the middle datum. False if there is none.
pub(crate) fn split_worst(x: &[f64], interior: &mut Vec<f64>, counts: &mut Vec<usize>, sums: &mut Vec<f64>) -> bool {
    let (mut most, mut found, mut begin) = (0.0, None, 0);
    for (j, &count) in counts.iter().enumerate() {
        if count > 0 && sums[j] > most {
            if let Some(half) = middle(x, begin, count) {
                most = sums[j];
                found = Some((j, begin, half));
            }
        }
        begin += count + 1;
    }
    let Some((j, begin, half)) = found else { return false };
    let count = counts[j];
    counts[j] = half - 1;
    counts.insert(j + 1, count - half);
    sums[j] = most * (half - 1) as f64 / count as f64;
    sums.insert(j + 1, most * (count - half) as f64 / count as f64);
    interior.insert(j, x[begin + half]);
    true
}

/// Is there a way to give each of the periodic functions a datum of its own, in cyclic order?
fn periodic_support(x: &[f64], t: &[f64], k: usize, meter: &mut Meter) -> Result<bool, Error> {
    let n = t.len() - k - 1;
    let m = x.len() - 1;
    let period = t[n] - t[k];
    let site = |i: usize| if i < m { x[i] } else { x[i - m] + period };
    // The function k can only take a datum in its support.
    for first in 0..m {
        if x[first] >= t[2 * k + 1] {
            break;
        }
        let mut i = first;
        let mut good = true;
        for j in k..n {
            meter.tick(1)?;
            while i < first + m && site(i) <= t[j] {
                meter.tick(1)?;
                i += 1;
            }
            if i >= first + m || site(i) >= t[j + k + 1] {
                good = false;
                break;
            }
            i += 1;
        }
        if good {
            return Ok(true);
        }
    }
    Ok(false)
}

struct Settings<'a> {
    k: usize,
    s: f64,
    /// Repeated sites and weights that are not positive are allowed.
    loose: bool,
    options: &'a FitOptions<'a>,
}

fn run(x: &[f64], y: &[f64], dim: usize, set: &Settings, start: Option<&State>, meter: &mut Meter) -> Result<Fit, Error> {
    let (k, s, o) = (set.k, set.s, set.options);
    let m = x.len();
    if !(1..=5).contains(&k) {
        return Err(Error::Degree);
    }
    if o.weights.is_some_and(|w| w.len() != m) {
        return Err(Error::Length);
    }
    if m < 2 || (!o.periodic && m <= k) {
        return Err(Error::TooFew);
    }
    increasing(x, !set.loose || o.periodic)?;
    finite_input(y)?;
    if let Some(w) = o.weights {
        finite_input(w)?;
        let count = m - o.periodic as usize;
        if let Some(i) = w[..count].iter().position(|&w| w < 0.0 || (w == 0.0 && !(set.loose && !o.periodic))) {
            return Err(Error::Weight(i));
        }
    }
    if !(s >= 0.0 && s.is_finite()) {
        return Err(Error::Smoothing);
    }
    let (a, b) = o.bounds.unwrap_or((x[0], x[m - 1]));
    if o.periodic && o.bounds.is_some_and(|v| v != (x[0], x[m - 1])) {
        return Err(Error::Bounds);
    }
    if !(a <= x[0] && x[m - 1] <= b && a < b && (b - a).is_finite()) {
        return Err(Error::Bounds);
    }
    let problem = Problem { x, y, w: o.weights, dim, k, a, b, periodic: o.periodic };
    let sites = x.to_vec();
    if let Some(interior) = o.knots {
        finite_input(interior)?;
        let inside = interior.iter().all(|&v| v > a && v < b);
        if !inside || interior.windows(2).any(|p| p[0] >= p[1]) {
            return Err(Error::InteriorKnots);
        }
        let t = problem.knots(interior)?;
        if o.periodic && !interior.is_empty() && !periodic_support(x, &t, k, meter)? {
            return Err(Error::SchoenbergWhitney(0));
        }
        let stage = problem.least_squares(interior, meter)?;
        if let Some(e) = stage.many {
            return Err(e);
        }
        problem.certain(&stage, &stage.c, meter)?;
        let status = if interior.is_empty() { Status::Polynomial } else { Status::Fitted };
        let spline = BSpline::computed(&stage.t, stage.c, k, dim)?;
        return Ok(Fit { spline, fp: stage.fp, status, sites, state: State::default() });
    }
    let needed = if o.periodic { m + 2 * k } else { m + k + 1 };
    let max_knots = o.max_knots.unwrap_or(needed.max(2 * k + 3));
    let (spline, fp, status, state) = problem.fit(s, max_knots, start, meter)?;
    Ok(Fit { spline, fp, status, sites, state })
}

fn default_smoothing(m: usize) -> f64 {
    m as f64 - (2.0 * m as f64).sqrt()
}

/// The spline s(x) for points (x_i, y_i): SciPy's splrep.
pub fn splrep(x: &[f64], y: &[f64], options: &FitOptions, cancel: Cancel) -> Result<Fit, Error> {
    splrep_from(x, y, options, None, cancel)
}

fn splrep_from(x: &[f64], y: &[f64], o: &FitOptions, start: Option<&State>, cancel: Cancel) -> Result<Fit, Error> {
    if x.len() != y.len() {
        return Err(Error::Length);
    }
    let s = o.smoothing.unwrap_or(if o.weights.is_some() { default_smoothing(x.len()).max(0.0) } else { 0.0 });
    let set = Settings { k: o.degree.unwrap_or(3), s, loose: true, options: o };
    run(x, y, 1, &set, start, &mut Meter::new(cancel)?)
}

/// Parameter values in [0, 1] proportional to the length of the polygon through the points.
fn chord_lengths(points: &[f64], dim: usize) -> Result<Vec<f64>, Error> {
    let pairs = || points.chunks_exact(dim).zip(points.chunks_exact(dim).skip(1));
    // squares of very small or large differences lose digits; a power of 2 as the unit changes nothing else
    let top = pairs().flat_map(|(p, q)| p.iter().zip(q)).fold(0.0, |m: f64, (a, b)| m.max((b - a).abs()));
    let unit = if top == 0.0 || (1e-140..=1e140).contains(&top) { 1.0 } else { 2f64.powi(if top < 1.0 { 600 } else { -600 }) };
    let mut u = vec![0.0];
    let mut sum = 0.0;
    for (p, q) in pairs() {
        sum += p.iter().zip(q).map(|(a, b)| (b - a) * unit).map(|d| d * d).sum::<f64>().sqrt();
        u.push(sum);
    }
    if !sum.is_finite() {
        return Err(Error::Overflow);
    }
    if sum <= 0.0 {
        return Err(Error::NoLength);
    }
    for v in &mut u {
        *v /= sum;
    }
    if let Some(v) = u.last_mut() {
        *v = 1.0;
    }
    Ok(u)
}

/// The curve through or near points in space, one row of `dim` <= 10 numbers per point: SciPy's splprep. Without `u` the
/// parameter values are the chord lengths, divided by their sum, and `bounds` can't be given.
pub fn splprep(points: &[f64], dim: usize, u: Option<&[f64]>, options: &FitOptions, cancel: Cancel) -> Result<Fit, Error> {
    splprep_from(points, dim, u, options, None, cancel)
}

fn splprep_from(points: &[f64], dim: usize, u: Option<&[f64]>, o: &FitOptions, start: Option<&State>, cancel: Cancel) -> Result<Fit, Error> {
    if !(1..=10).contains(&dim) || points.len() % dim != 0 {
        return Err(Error::Length);
    }
    let m = points.len() / dim;
    if u.is_some_and(|u| u.len() != m) {
        return Err(Error::Length);
    }
    if m < 2 {
        return Err(Error::TooFew);
    }
    finite_input(points)?;
    let mut own;
    let points = if o.periodic {
        // the last point is the first one
        own = points.to_vec();
        own.copy_within(..dim, (m - 1) * dim);
        &own[..]
    } else {
        points
    };
    let chords;
    let (u, bounds) = match u {
        Some(u) => (u, o.bounds),
        None if o.bounds.is_some() => return Err(Error::Option),
        None => {
            chords = chord_lengths(points, dim)?;
            (&chords[..], None)
        }
    };
    let options = FitOptions { bounds, ..*o };
    let s = o.smoothing.unwrap_or(default_smoothing(m).max(0.0));
    let set = Settings { k: o.degree.unwrap_or(3), s, loose: false, options: &options };
    run(u, points, dim, &set, start, &mut Meter::new(cancel)?)
}

impl Fit {
    /// The fit to the same data and options with another smoothing factor, starting from the knots of this one if s is smaller
    /// than the sum of squares of the polynomial: task = 1 of splrep. `x`, `y` and `options` must be those of this fit.
    pub fn refit_splrep(&self, x: &[f64], y: &[f64], options: &FitOptions, cancel: Cancel) -> Result<Fit, Error> {
        if x != self.sites || self.spline.dim() != 1 || self.spline.degree() != options.degree.unwrap_or(3) {
            return Err(Error::Option);
        }
        splrep_from(x, y, options, Some(&self.state), cancel)
    }

    /// The same for splprep. The parameter values of this fit are kept.
    pub fn refit_splprep(&self, points: &[f64], options: &FitOptions, cancel: Cancel) -> Result<Fit, Error> {
        let dim = self.spline.dim();
        if points.len() != self.sites.len() * dim || self.spline.degree() != options.degree.unwrap_or(3) {
            return Err(Error::Option);
        }
        splprep_from(points, dim, Some(&self.sites), options, Some(&self.state), cancel)
    }
}

/// SciPy's UnivariateSpline: `splrep` with s = m if it is not given, and first with at most max(m/2, 2k+2) knots; only if they do
/// not suffice, from the start again with as many as interpolation needs. Not for periodic fits.
pub fn univariate(x: &[f64], y: &[f64], options: &FitOptions, cancel: Cancel) -> Result<Fit, Error> {
    if options.periodic || options.knots.is_some() || options.max_knots.is_some() {
        return Err(Error::Option);
    }
    let (m, k) = (x.len(), options.degree.unwrap_or(3));
    let s = options.smoothing.unwrap_or(m as f64);
    let mut o = FitOptions { smoothing: Some(s), ..*options };
    if s > 0.0 && k <= 5 {
        o.max_knots = Some((m / 2).max(2 * k + 2));
        match splrep(x, y, &o, &mut *cancel) {
            // the least-squares spline on that many knots isn't unique; with more knots fp may fall below s
            Ok(Fit { status: Status::KnotLimit, .. }) | Err(Error::SchoenbergWhitney(_) | Error::Singular(_)) => {}
            fit => return fit,
        }
        o.max_knots = None;
    } else {
        increasing(x, true)?;
    }
    splrep(x, y, &o, cancel)
}

/// SciPy's InterpolatedUnivariateSpline.
pub fn interpolated_univariate(x: &[f64], y: &[f64], options: &FitOptions, cancel: Cancel) -> Result<Fit, Error> {
    univariate(x, y, &FitOptions { smoothing: Some(0.0), ..*options }, cancel)
}

/// SciPy's LSQUnivariateSpline: the least-squares spline on given interior knots.
pub fn lsq_univariate(x: &[f64], y: &[f64], interior: &[f64], options: &FitOptions, cancel: Cancel) -> Result<Fit, Error> {
    if options.periodic || options.max_knots.is_some() {
        return Err(Error::Option);
    }
    splrep(x, y, &FitOptions { knots: Some(interior), smoothing: Some(0.0), ..*options }, cancel)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_new_knot_is_counted_as_work() {
        // 3000 knots at once, each found by a pass over all intervals: 4.5 million units, a question for every 2^16
        let x: Vec<f64> = (0..8000).map(f64::from).collect();
        let p = Problem { x: &x, y: &x, w: None, dim: 1, k: 3, a: 0.0, b: 7999.0, periodic: false };
        let mut state = State { counts: vec![7998], ..Default::default() };
        let mut asked = 0;
        let mut ask = || {
            asked += 1;
            asked > 60
        };
        let mut meter = Meter::new(&mut ask).unwrap();
        assert_eq!(p.add_knots(&mut state, &mut vec![1.0], 3000, 7000, 7000, &mut meter), Err(Error::Cancelled));
        assert!((2500..3000).contains(&state.interior.len()), "{}", state.interior.len());
    }

    #[test]
    fn the_middle_datum() {
        let x = [0.0, 0.0, 0.0, 1.0, 2.0, 2.0, 2.0, 2.0];
        // moved to the left of a site that equals the right knot, to the right of one that equals the left knot, none
        assert_eq!([middle(&x, 2, 2), middle(&x, 0, 3), middle(&x, 2, 4), middle(&x, 4, 2)], [Some(1), Some(3), Some(1), None]);
        let x = [0.0, 1.0, 2.0, 3.0, 4.0];
        assert_eq!([middle(&x, 0, 3), middle(&x, 0, 2), middle(&x, 1, 1)], [Some(2), Some(2), Some(1)]);
    }
}
