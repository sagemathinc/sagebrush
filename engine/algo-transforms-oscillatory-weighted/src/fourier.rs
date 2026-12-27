//! QAWF: one cycle after another with `qawo`, and Wynn's epsilon algorithm. Adapted from QUADPACK's dqawfe and SciPy
//! 1.18.1's scipy/integrate/__quadpack.c (dqawfe). Our own: `Cycles`, `scan`, the sum of cycles, the shifted table, and what an
//! extrapolated value must pass (`alternate`, `spread`, and fade.rs).
use crate::adapt::{push, qawo, settle};
use crate::fade::faded;
use crate::rules::Oscillatory;
use crate::{Error, Fourier, FourierOptions, Integral, Options, Status, FOURIER_PHASE_MAX};
use quad_adaptive_gk::{qagi, Epsilon, Range};

/// A sum of cycles below this part (2^-10) of its last cycle has cancelled.
const CANCELLED: f64 = 1.0 / 1024.0;
/// So many subintervals of the pieces of a first cycle are remembered beyond `limit` of them.
const CUTS: usize = 1100;
/// `scan` looks at so many places, over so many cycles, or this length if that is longer.
const PLACES: u32 = 256;
const AHEAD: f64 = 10.0;
const FAR: f64 = 64.0;
/// Cycles that are sure to be over (QUADPACK's 50 times the last one is within the tolerance) one after another, for a sum whose
/// cycles don't alternate.
const CALM: u32 = 3;
/// The least number of cycles for `faded`.
const LEAST: usize = 8;

/// f, for everything in this file and in fade.rs: one type, so that the rules are compiled once and not for every closure.
pub(crate) type F<'a, E> = &'a mut dyn FnMut(f64) -> Result<f64, E>;

fn one<E>(f: F<E>, rule: &mut Oscillatory, a: f64, b: f64, o: &Options, cancel: &dyn Fn() -> bool) -> Result<Integral, Error<E>> {
    qawo(&mut |x| f(x), rule, a, b, o, cancel)
}

/// What is the same for all cycles. `cuts`: places, ascending, where a cycle is to be cut.
pub(crate) struct Cycles<'a> {
    pub omega: f64,
    pub sine: bool,
    pub a: f64,
    pub cycle: f64,
    pub limit: usize,
    pub cuts: &'a [f64],
    pub cancel: &'a dyn Fn() -> bool,
}

/// The integral over one cycle, without the lists.
pub(crate) struct Part {
    pub value: f64,
    pub abserr: f64,
    pub neval: u64,
    pub status: Status,
    pub nonfinite: u64,
}

impl Cycles<'_> {
    /// The integral over [c1, c2], the first cycle or another one. `rule` keeps the moments of the cycles.
    pub fn part<E>(&self, f: F<E>, rule: &mut Oscillatory, first: bool, c1: f64, c2: f64, epsabs: f64) -> Result<Part, Error<E>> {
        let inside = |x: &&f64| c1 < **x && **x < c2;
        // (from omega = 1 on no cycle is longer than 3 pi)
        let long = first && self.omega < 1.0;
        if !long && !self.cuts.iter().any(|x| inside(&x)) {
            let q = one(f, rule, c1, c2, &Options { epsabs, epsrel: 0.0, limit: self.limit }, self.cancel)?;
            return Ok(Part { value: q.value, abserr: q.abserr, neval: q.neval, status: q.status, nonfinite: q.nonfinite });
        }
        let mut cuts = Vec::new();
        push(&mut cuts, c1)?;
        let mut length = 1.0;
        while long && c1 + length < c2 {
            // (a + 1 can be a)
            if c1 + length > cuts[cuts.len() - 1] {
                push(&mut cuts, c1 + length)?;
            }
            length *= 2.0;
        }
        if self.cuts.is_empty() {
            push(&mut cuts, c2)?;
            return self.first_cycle(f, &cuts, epsabs);
        }
        for x in self.cuts.iter().filter(inside) {
            push(&mut cuts, *x)?;
        }
        self.pieces(f, &mut cuts, c2, epsabs, &mut Vec::new())
    }

    /// The first cycle, when it is long. The nodes of one rule for the whole cycle can all lie where f has already died out, so
    /// it is computed in the pieces between neighbours of `cuts` too: [a, a + 1], [a + 1, a + 2], [a + 2, a + 4], ... . Their nodes
    /// can miss what those of the whole cycle meet; where the two disagree the cycle is computed once more, cut at the ends of
    /// the subintervals of both. Not in QUADPACK.
    fn first_cycle<E>(&self, f: F<E>, cuts: &[f64], epsabs: f64) -> Result<Part, Error<E>> {
        let end = cuts[cuts.len() - 1];
        let mut ends = Vec::new();
        let whole = {
            let q = one(f, &mut Oscillatory::new(self.omega, self.sine), self.a, end, &Options { epsabs, epsrel: 0.0, limit: self.limit }, self.cancel)?;
            ends.try_reserve_exact(q.last().saturating_add(self.limit).saturating_add(CUTS)).map_err(|_| Error::Memory)?;
            ends.extend(&q.alist);
            Part { value: q.value, abserr: q.abserr, neval: q.neval, status: q.status, nonfinite: q.nonfinite }
        };
        let good = |q: &Part| q.status == Status::Converged;
        let mut r = Part { value: 0.0, abserr: 0.0, neval: 0, status: Status::Converged, nonfinite: 0 };
        self.add(f, cuts, epsabs, &mut ends, &mut r)?;
        let apart = (whole.value - r.value).abs();
        if apart > epsabs + r.abserr + if good(&whole) { whole.abserr } else { 0.0 } {
            r = Part { value: 0.0, abserr: 0.0, status: Status::Converged, ..r };
            let (neval, nonfinite) = (r.neval, r.nonfinite);
            r = self.pieces(f, &mut ends, end, epsabs, &mut Vec::new())?;
            r.neval += neval;
            r.nonfinite += nonfinite;
        } else if good(&whole) && !good(&r) {
            (r.value, r.abserr, r.status) = (whole.value, whole.abserr, whole.status);
        }
        r.neval += whole.neval;
        r.nonfinite += whole.nonfinite;
        Ok(r)
    }

    /// The sum of the integrals between neighbours of `cuts`, in any order and some of them twice, and `end`.
    fn pieces<E>(&self, f: F<E>, cuts: &mut Vec<f64>, end: f64, epsabs: f64, ends: &mut Vec<f64>) -> Result<Part, Error<E>> {
        cuts.sort_unstable_by(f64::total_cmp);
        cuts.dedup();
        cuts.retain(|x| *x < end);
        push(cuts, end)?;
        let mut r = Part { value: 0.0, abserr: 0.0, neval: 0, status: Status::Converged, nonfinite: 0 };
        self.add(f, cuts, epsabs, ends, &mut r)?;
        Ok(r)
    }

    /// Adds `qawo` on each piece between neighbours of `cuts` (ascending) to `r`, each with an equal share of the tolerance. The
    /// ends of the subintervals are put into `ends`, as far as it has room.
    fn add<E>(&self, f: F<E>, cuts: &[f64], epsabs: f64, ends: &mut Vec<f64>, r: &mut Part) -> Result<(), Error<E>> {
        let o = Options { epsabs: epsabs / (cuts.len() - 1) as f64, epsrel: 0.0, limit: self.limit };
        for w in cuts.windows(2) {
            // the moments belong to the length of the piece
            let q = one(f, &mut Oscillatory::new(self.omega, self.sine), w[0], w[1], &o, self.cancel)?;
            let room = ends.capacity() - ends.len();
            ends.extend(q.alist.iter().take(room));
            r.value += q.value;
            r.abserr += q.abserr;
            r.neval += q.neval;
            r.nonfinite += q.nonfinite;
            if r.status == Status::Converged {
                r.status = q.status;
            }
        }
        settle(r.value, &mut r.abserr, &mut r.status);
        Ok(())
    }
}

/// Do the cycles alternate in sign and fall as those of 1/(1 + x) or e^-x do: the ratio of neighbours never falls? Then the
/// epsilon algorithm can be relied on. `small`: what doesn't count.
fn alternate(v: &[f64], small: f64) -> bool {
    v.windows(2).all(|w| w[0] * w[1] <= 0.0 && w[1].abs() <= (1.0 + 1e-6) * w[0].abs() + small)
        && v.windows(3).all(|w| w[1] * w[1] <= (1.0 + 1e-6) * w[0] * w[2] + small * w[1].abs())
}

/// Does each of the last three cycles have more than twice the size of the one before? Then f comes up to a peak that lies ahead, and
/// the sums are like those of a geometric series with a ratio over 1: the epsilon algorithm gives such a series a "limit" too.
fn rising(v: &[f64]) -> bool {
    v.len() >= 4 && v[v.len() - 4..].windows(2).all(|w| w[1].abs() > 2.0 * w[0].abs())
}

/// Where f isn't small, for cycles which are all 0 (within the tolerance): a peak narrower than the distance of two nodes, or a bump
/// beyond the last cycle. Half of the places are spread evenly, half in proportion to the distance from a. Of a row of neighbours
/// where f isn't small the ends and the place of the largest value are given (what lies beyond the ends can be missed again: small
/// is a hundredth of the tolerance).
fn scan<E>(f: F<E>, a: f64, cycle: f64, epsabs: f64, cancel: &dyn Fn() -> bool) -> Result<(Vec<f64>, u64), Error<E>> {
    let length = f64::max(AHEAD * cycle, FAR);
    // (from about FAR e^-14 = 5e-5 on, whatever the length of a cycle)
    let depth = 14.0 + (length / FAR).ln();
    let mut found: Vec<(f64, f64)> = Vec::new();
    found.try_reserve_exact(PLACES as usize).map_err(|_| Error::Memory)?;
    let mut neval = 0;
    for k in 1..=PLACES {
        if k % 16 == 1 && cancel() {
            return Err(Error::Cancelled);
        }
        // the parts of k/golden ratio after the point: any number of them is spread evenly
        let t = (f64::from(k) * 0.618_033_988_749_894_9).fract();
        let (x, width) = if k % 2 == 0 { (length * t, 2.0 * length / f64::from(PLACES)) } else { let x = length * (-depth * t).exp(); (x, x) };
        if a + x > a && (a + x).is_finite() {
            neval += 1;
            let v = f(a + x).map_err(Error::Integrand)?.abs();
            found.push((a + x, if v * width > 0.01 * epsabs { v } else { 0.0 }));
        }
    }
    found.sort_unstable_by(|p, q| p.0.total_cmp(&q.0));
    let mut cuts = Vec::new();
    for part in found.split(|p| p.1 == 0.0) {
        if let (Some(p), Some(q)) = (part.first(), part.last()) {
            let top = part.iter().fold(*p, |t, x| if x.1 > t.1 { *x } else { t });
            for x in [p.0, top.0, q.0] {
                if cuts.last() != Some(&x) {
                    push(&mut cuts, x)?;
                }
            }
        }
    }
    Ok((cuts, neval))
}

fn empty() -> Fourier {
    Fourier { value: 0.0, abserr: 0.0, neval: 0, status: Status::Converged, extrapolated: false, nonfinite: 0, cycle: 0.0, rslst: vec![], erlst: vec![], ierlst: vec![] }
}

/// omega >= 0, from a to infinity.
pub(crate) fn qawf<E>(f: F<E>, a: f64, omega: f64, sine: bool, o: &FourierOptions, cancel: &dyn Fn() -> bool) -> Result<Fourier, Error<E>> {
    if omega == 0.0 {
        let mut r = empty();
        if !sine {
            let q = qagi(&mut |x| f(x), Range::Above(a), &Options { epsabs: o.epsabs, epsrel: 0.0, limit: o.limit }, cancel).map_err(|e| match e {
                quad_adaptive_gk::Error::Integrand(e) => Error::Integrand(e),
                quad_adaptive_gk::Error::Cancelled => Error::Cancelled,
                quad_adaptive_gk::Error::Memory => Error::Memory,
                quad_adaptive_gk::Error::Tolerance => Error::Tolerance,
                quad_adaptive_gk::Error::BadLimit => Error::BadLimit,
                _ => Error::Bound,
            })?;
            (r.value, r.abserr, r.neval, r.extrapolated, r.nonfinite) = (q.value, q.abserr, q.neval, q.extrapolated, q.nonfinite);
            r.status = match q.status {
                quad_adaptive_gk::Status::Converged => Status::Converged,
                quad_adaptive_gk::Status::Limit => Status::Limit,
                quad_adaptive_gk::Status::Roundoff => Status::Roundoff,
                quad_adaptive_gk::Status::BadIntegrand => Status::BadIntegrand,
                quad_adaptive_gk::Status::NoConvergence => Status::NoConvergence,
                quad_adaptive_gk::Status::Divergent => Status::Divergent,
            };
        }
        settle(r.value, &mut r.abserr, &mut r.status);
        push(&mut r.rslst, r.value)?;
        push(&mut r.erlst, r.abserr)?;
        push(&mut r.ierlst, r.status)?;
        return Ok(r);
    }
    // an odd number of half periods, so that the cycles of a monotonous f alternate
    let cycle = (2.0 * omega.floor() + 1.0) * std::f64::consts::PI / omega;
    if !(omega * f64::max(a.abs(), (a + cycle).abs()) <= FOURIER_PHASE_MAX) || !(a + cycle > a && (a + cycle).is_finite()) {
        return Err(Error::Omega);
    }
    let all = Cycles { omega, sine, a, cycle, limit: o.limit, cuts: &[], cancel };
    // how often f wasn't small
    let mut alive = 0;
    let mut r = sum_up(
        &mut |x| {
            let v = f(x)?;
            alive += u64::from(!(v.abs() * cycle <= 100.0 * o.epsabs));
            Ok(v)
        },
        &all,
        o,
    )?;
    if r.status == Status::Converged && 2 * alive < r.neval && r.rslst.iter().all(|v| v.abs() <= o.epsabs) {
        let (cuts, more) = scan(f, a, cycle, o.epsabs, cancel)?;
        let neval = r.neval + more;
        if cuts.is_empty() {
            r.neval = neval;
        } else {
            r = sum_up(f, &Cycles { cuts: &cuts, ..all }, o)?;
            r.neval += neval;
        }
    }
    Ok(r)
}

/// The cycles one after another, and the limit of their sums.
fn sum_up<E>(f: F<E>, all: &Cycles, o: &FourierOptions) -> Result<Fourier, Error<E>> {
    let &Cycles { omega, sine, a, cycle, cuts, .. } = all;
    let mut r = Fourier { cycle, ..empty() };
    let mut rule = Oscillatory::new(omega, sine);
    let p1 = 1.0 - 0.9;
    let least = if o.epsabs > f64::MIN_POSITIVE / p1 { o.epsabs * p1 } else { o.epsabs };
    let (mut eps, mut fact) = (least, 1.0);
    let (mut c1, mut c2) = (a, a + cycle);
    let mut table = Epsilon::new();
    // the sum of the cycles (QUADPACK takes it from the epsilon table, which can have f64::MAX there)
    let mut sum = 0.0;
    let (mut errsum, mut correc, mut ktmin) = (0.0, 0.0, 0);
    let (mut value, mut abserr) = (0.0, 0.0);
    // 50 times the last cycle; with errsum the error of the sum
    let mut more = 0.0;
    let mut direct = false;
    // what is added to the sums in the table. The epsilon algorithm's test for irregular behaviour takes a sum near 0, as
    // in 2, 0, 2, 0, for a breakdown; away from 0 there is none
    let mut shift = 0.0;
    // the extrapolated values, from the third cycle on
    let mut seen: Vec<f64> = Vec::new();
    // how many cycles `faded` had
    let mut tried = 0;
    let (mut calm, mut calm_enough) = (0, 0);
    // the first cycle that is in the table
    let mut from = 0;
    for i in 0..o.limlst {
        if !c2.is_finite() || !(omega * f64::max(c1.abs(), c2.abs()) <= crate::PHASE_MAX) {
            return Err(Error::Omega);
        }
        let q = all.part(f, &mut rule, i == 0, c1, c2, eps * fact)?;
        r.neval += q.neval;
        r.nonfinite += q.nonfinite;
        push(&mut r.rslst, q.value)?;
        push(&mut r.erlst, q.abserr)?;
        push(&mut r.ierlst, q.status)?;
        fact *= 0.9;
        errsum += q.abserr;
        more = 50.0 * q.value.abs();
        let tail = errsum + more;
        let alternate = alternate(&r.rslst[from..], 1e-3 * o.epsabs);
        // (after a bad cycle there is a warning in any case)
        let rising = r.status != Status::BadCycle && rising(&r.rslst);
        // (cycles that don't alternate can also pass through 0)
        calm = if tail <= o.epsabs && !rising { calm + 1 } else { 0 };
        // nothing is known before the last place where a cycle is to be cut
        let ahead = cuts.last().is_some_and(|x| *x >= c2);
        let sure = if alternate { 1 } else { CALM };
        if i >= 5 && calm >= sure && !ahead {
            direct = true;
            break;
        }
        correc = f64::max(correc, q.abserr);
        if q.status != Status::Converged {
            eps = f64::max(least, correc * p1);
            r.status = Status::BadCycle;
        }
        calm_enough = if r.status == Status::BadCycle && tail <= 10.0 * correc && !rising { calm_enough + 1 } else { 0 };
        if i >= 5 && calm_enough >= sure && !ahead {
            direct = true;
            break;
        }
        // f begins here, or is still coming up: sums which say nothing about the limit (0, 0, 0) would only mislead the epsilon
        // algorithm
        if i > from && (rising || r.rslst[from..i].iter().all(|v| v.abs() < CANCELLED * q.value.abs())) {
            (from, shift) = (i, 0.0);
            table = Epsilon::new();
            seen.clear();
        }
        let age = i - from;
        sum += q.value;
        let mut anew = false;
        if shift == 0.0 && age > 0 && sum.abs() < CANCELLED * q.value.abs() {
            shift = 4.0 * r.rslst.iter().fold(0.0, |m, v| f64::max(m, v.abs()));
            table = Epsilon::new();
            let mut s = 0.0;
            for (k, v) in r.rslst[..i].iter().enumerate() {
                s += v;
                if k >= from {
                    table.push(s + shift);
                }
            }
            anew = true;
        }
        let (reseps, abseps) = table.push(sum + shift);
        let reseps = reseps - shift;
        if age >= 2 {
            push(&mut seen, reseps)?;
            ktmin += 1;
            if !(abseps > abserr && age != 2 && !anew) {
                (value, abserr, ktmin) = (reseps, abseps, 0);
            }
            // The epsilon algorithm's own estimate (`abseps`) compares the last four values. That is enough for cycles that
            // alternate; others can come so slowly nearer to the limit that all four are wrong by far more than they differ
            // (when all cycles have the same sign, for one). There the values of a third of the cycles have to agree.
            // (after a bad cycle there is a warning in any case)
            let spread = if alternate || r.status == Status::BadCycle {
                0.0
            } else {
                match seen.len().checked_sub(1 + usize::max(2, (i + 1) / 3)) {
                    Some(at) => 3.0 * seen[at.saturating_sub(1)..=at].iter().chain(seen.last()).fold(0.0, |m, v| f64::max(m, (v - value).abs())),
                    None => f64::MAX,
                }
            };
            // (a NaN stays one)
            let apart = if spread > abserr { spread } else { abserr };
            let within = |e: f64| (e + 10.0 * correc <= o.epsabs || e <= o.epsabs && 10.0 * correc >= o.epsabs) && !ahead;
            if within(apart) {
                abserr = apart;
                break;
            }
            let (full, stuck) = (i + 1 == o.limlst, ktmin >= 15 && abserr <= 0.001 * tail && !ahead);
            // where QUADPACK would stop: is there another way to the value?
            if r.status != Status::BadCycle && !alternate && (within(abserr) && calm == 0 && tried == 0 || full || stuck) {
                let n = if full || stuck { o.limlst } else { usize::min(o.limlst, 2 * (i + 1)) };
                if n > tried && n >= LEAST {
                    tried = n;
                    let q = faded(f, all, n, r.rslst[0], o.epsabs)?;
                    r.neval += q.neval;
                    r.nonfinite += q.nonfinite;
                    if q.status == Status::Converged && !ahead {
                        (value, abserr, correc) = (q.value, q.abserr, 0.0);
                        break;
                    }
                }
            }
            if full {
                r.status = Status::Limit;
                abserr = if spread == f64::MAX { abserr } else { apart };
            } else if stuck {
                r.status = Status::NoConvergence;
            }
            if r.status != Status::Converged && r.status != Status::BadCycle {
                break;
            }
        }
        if age < 2 && i + 1 == o.limlst {
            (r.status, direct) = (Status::Limit, true);
            break;
        }
        (c1, c2) = (c2, c2 + cycle);
    }
    if !direct {
        abserr += 10.0 * correc;
        if r.status != Status::Converged {
            if value != 0.0 && sum != 0.0 || !(abserr > errsum) && sum != 0.0 {
                if abserr / value.abs() > (errsum + more) / sum.abs() {
                    direct = true;
                } else if r.status != Status::BadCycle {
                    abserr += more;
                }
            } else if abserr > errsum {
                direct = true;
            }
        }
    }
    if direct {
        (value, abserr) = (sum, errsum + more);
    }
    (r.value, r.abserr, r.extrapolated) = (value, abserr, !direct);
    settle(r.value, &mut r.abserr, &mut r.status);
    Ok(r)
}
