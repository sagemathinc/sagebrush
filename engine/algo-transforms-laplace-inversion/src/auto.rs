//! Two methods against each other, and the limit theorems.

use crate::contour::sees_all;
use crate::fourier::{long_series, rises_above, LONG_REACH};
use crate::{c64, euler, stehfest, talbot, unreached, Acceleration, Error, Inversion, Options, Status, C64};

type One = (C64, f64, Status);

const LOST: One = (c64(f64::NAN, 0.0), f64::INFINITY, Status::OutOfRange);

/// The better of two results at one time. `Converged` here means that both agree.
fn combine(a: One, b: One, opts: &Options) -> One {
    let wrong = |x: &One| matches!(x.2, Status::SingularityOutside { .. });
    let usable = |x: &One| !wrong(x) && x.0.is_finite() && x.1.is_finite();
    let (x, y) = match (usable(&a), usable(&b)) {
        (true, true) if b.1 < a.1 => (b, a),
        (true, _) => (a, b),
        (false, true) => (b, a),
        // the listed singularity is the better explanation
        (false, false) => return if wrong(&a) || !wrong(&b) { a } else { b },
    };
    let target = opts.target(x.0);
    if usable(&y) {
        let d = (x.0 - y.0).abs();
        if d > 10.0 * (x.1 + y.1) + 2.0 * target {
            return (x.0, d, Status::MethodsDisagree);
        }
        if x.1 <= target && d <= 2.0 * target {
            return (x.0, x.1, Status::Converged);
        }
    }
    (x.0, x.1, if x.1 <= target { Status::SingleMethod } else { Status::ToleranceNotMet })
}

/// One method at one time. F may overflow on the nodes of one method only: such an error is kept in `lost`.
fn one(r: Result<Inversion, Error>, i: usize, count: &mut usize, lost: &mut Option<Error>) -> Result<One, Error> {
    match r {
        Ok(r) => {
            *count += r.evaluations;
            Ok((r.values[0], r.errors[0], r.status[0]))
        }
        Err(Error::NonFiniteTransform { node, .. }) => {
            *lost = Some(Error::NonFiniteTransform { node, time_index: i });
            Ok(LOST)
        }
        Err(Error::BadTime { .. }) => Err(Error::BadTime { index: i }),
        Err(e) => Err(e),
    }
}

fn store(out: &mut Inversion, i: usize, mut r: One, confirmed: bool) {
    if r.2 == Status::Converged && !confirmed {
        r.2 = Status::Unverified;
    }
    (out.values[i], out.errors[i], out.status[i]) = r;
}

/// Inversion by Talbot's method (`opts.contour`) and by Euler summation, compared; where they do not agree, where no
/// singularities are listed, or where Talbot's contours do not enclose all that are, also by a long Fourier series, which sees singularities with |Im p| t up to about 600.
/// `Converged` only if Talbot's value is one of those that agree and its contours enclose all listed singularities: the two Fourier sums miss the same things.
/// `opts.n` must not be given.
pub fn invert(f: &mut dyn FnMut(C64) -> C64, times: &[f64], opts: &Options) -> Result<Inversion, Error> {
    if opts.n.is_some() {
        return Err(Error::BadParameter("invert chooses n itself"));
    }
    let s0 = opts.validate(times)?;
    let mut out = Inversion::blank(times.len());
    let mut count = 0;
    for (i, &time) in times.iter().enumerate() {
        opts.check_cancel()?;
        let mut lost = None;
        let a = one(talbot(f, &[time], opts), i, &mut count, &mut lost)?;
        let t = time - opts.delay;
        if t <= 0.0 {
            store(&mut out, i, a, true);
            continue;
        }
        let b = one(euler(f, &[time], opts), i, &mut count, &mut lost)?;
        let mut r = combine(a, b, opts);
        // without a list, or with listed singularities outside Talbot's contours, nothing says that both see all of f
        let all = sees_all(t, s0, opts)?;
        if r.2 != Status::Converged || !all {
            // the usual size of f; how much the long sum still moves, without aliases
            let (mut size, mut moves, mut rises) = (0.0, 0.0, false);
            let c = match unreached(opts, s0, t, LONG_REACH) {
                // then both short sums have said `SingularityOutside` already
                Some(_) => LOST,
                None => match long_series(f, t, i, s0, 11.5, opts.real, &mut count) {
                    Ok((v, mut e, usual)) if v.is_finite() && e.is_finite() => {
                        (size, moves) = (usual, e);
                        let agrees = r.2 == Status::Converged && (r.0 - v).abs() <= 2.0 * opts.target(v) + 10.0 * e;
                        if !agrees && e <= opts.target(v) {
                            // it is about to be preferred: a second damping shows the aliases f(3t), ... of an f that grows
                            opts.check_cancel()?;
                            e = match long_series(f, t, i, s0, 14.0, opts.real, &mut count) {
                                Ok((u, _, _)) if u.is_finite() => e.max((u - v).abs()),
                                Ok(_) | Err(Error::NonFiniteTransform { .. }) => f64::INFINITY,
                                Err(e) => return Err(e),
                            };
                        }
                        (v, e, Status::Converged)
                    }
                    Ok((v, ..)) => {
                        rises = v.is_finite();
                        LOST
                    }
                    Err(e @ Error::NonFiniteTransform { .. }) => {
                        lost = Some(e);
                        LOST
                    }
                    Err(e) => return Err(e),
                },
            };
            let target = opts.target(c.0);
            // the long sum has about ten digits: enough to confirm, not always enough for the target
            let sharp = c.1.is_finite() && moves <= target.max(1e-6 * size);
            r = if rises && r.0.is_finite() {
                // |F| still rises beyond all that is listed: something oscillates there that no sum here resolves
                (r.0, f64::INFINITY, Status::ToleranceNotMet)
            } else if r.2 == Status::Converged && sharp && (r.0 - c.0).abs() <= 2.0 * target + 10.0 * c.1 {
                r
            } else if matches!(r.2, Status::Converged | Status::SingleMethod) && c.1.is_finite() && !sharp {
                // the long sum still moves: something oscillates (or jumps) that the short ones may not see. Talbot's nodes
                // hardly feel the poles outside the contour, so its own estimate says nothing about them
                (r.0, c.1.max(r.1), Status::ToleranceNotMet)
            } else if r.2 == Status::Converged && c.1 <= target {
                // the two short sums agree on something that the long one refutes
                (c.0, c.1, Status::SingleMethod)
            } else if r.2 == Status::MethodsDisagree {
                // one of them may agree with the long sum
                let (x, y) = (combine(a, c, opts), combine(b, c, opts));
                match (x.2, y.2) {
                    (Status::Converged, _) => x,
                    (_, Status::Converged) => y,
                    _ if c.1 <= target => (c.0, c.1, Status::SingleMethod),
                    _ => r,
                }
            } else {
                match combine(r, c, opts) {
                    (_, _, Status::MethodsDisagree) if c.1 <= target => (c.0, c.1, Status::SingleMethod),
                    x => x,
                }
            };
            // only a contour goes round the singularities; the Fourier sums lie on one side and share what they cannot see
            let talbot = a.1.is_finite() && !matches!(a.2, Status::SingularityOutside { .. }) && (r.0 - a.0).abs() <= 2.0 * opts.target(r.0);
            if r.2 == Status::Converged && !talbot {
                r.2 = Status::SingleMethod;
            }
            if (!all || !talbot) && matches!(r.2, Status::Converged | Status::SingleMethod) {
                opts.check_cancel()?;
                if rises_above(f, t, s0, opts.real, &mut count) {
                    r = (r.0, f64::INFINITY, Status::ToleranceNotMet);
                }
            }
        }
        if !r.0.is_finite() && r.2 == Status::OutOfRange {
            if let Some(e) = lost {
                return Err(e);
            }
        }
        store(&mut out, i, r, all);
    }
    out.evaluations = count;
    Ok(out)
}

/// Inversion from real s by Stehfest's method and by Wynn's rho algorithm, compared; about 5 digits. At best `Unverified`:
/// both use the same nodes and miss a fast oscillation of f in the same way, whatever is listed.
pub fn invert_real_axis(f: &mut dyn FnMut(f64) -> f64, times: &[f64], opts: &Options) -> Result<Inversion, Error> {
    opts.validate(times)?;
    let mut out = Inversion::blank(times.len());
    let mut count = 0;
    for (i, &time) in times.iter().enumerate() {
        opts.check_cancel()?;
        let mut lost = None;
        let mut run = |acc| one(stehfest(f, &[time], acc, opts).map(|r| r.inversion), i, &mut count, &mut lost);
        let (a, b) = (run(Acceleration::Salzer)?, run(Acceleration::WynnRho)?);
        if let Some(e) = lost {
            return Err(e); // both use the same nodes
        }
        let r = if time <= opts.delay { a } else { combine(a, b, opts) };
        store(&mut out, i, r, time < opts.delay);
    }
    out.evaluations = count;
    Ok(out)
}

/// The limit of s F(s) at 0+ or infinity.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Limit {
    pub value: C64,
    /// Estimate of the absolute error; not a bound.
    pub error: f64,
    pub status: Status,
    pub evaluations: usize,
}

/// The first s: s F(s) looks constant as long as s has not passed all time constants of f. So it starts at half the
/// smallest listed |p| > 0 (`up`: at twice the largest one) where `start` does not go that far.
fn beyond(start: f64, up: bool, opts: &Options) -> f64 {
    let all = opts.singularities.iter().map(|p| p.abs()).filter(|&a| a > 0.0);
    if up {
        all.fold(start, |s, a| s.max(2.0 * a))
    } else {
        all.fold(start, |s, a| s.min(0.5 * a))
    }
}

/// The slowest fall of the changes from one halving of s to the next that is accepted: s^0.42 falls by 0.747.
const SLOWEST: f64 = 0.75;
/// The limit counts as reached when two changes in a row are below this part of the target, or at the last s if they fall
/// steadily.
const BELOW: f64 = 1e-3;
/// Most halvings of s.
const LAST: i32 = 39;

/// The larger of the ratios c_1/c_0 and c_2/c_1 of the last three changes c_0, c_1, c_2 of a sequence (one alone can be small by
/// accident). 0 if the newest change is rounding only, infinity without three changes.
fn ratio(c: [f64; 3], noise: f64) -> f64 {
    if c[2] <= noise {
        0.0
    } else if c[0].is_finite() && c[1] > 0.0 && c[0] > 0.0 {
        (c[1] / c[0]).max(c[2] / c[1])
    } else {
        f64::INFINITY
    }
}

/// Whether the two ratios of the last three changes agree within a tenth, as for a power of s. Where s F(s) turns round, the
/// changes fall evenly to 0 (3, 2, 1) and their ratios do not agree.
fn steady(c: [f64; 3]) -> bool {
    c[2] * c[0] >= 0.9 * c[1] * c[1]
}

/// Neville extrapolation of s F(s) in s (`up` false) or 1/s (`up` true) along start * 2^(-k) or 2^k.
fn limit(f: &mut dyn FnMut(C64) -> C64, start: f64, up: bool, opts: &Options) -> Result<Limit, Error> {
    if !(1e-200..=1e200).contains(&start) {
        return Err(Error::BadParameter("start must be positive, 1e-200 to 1e200"));
    }
    let mut out = Limit { value: c64(f64::NAN, 0.0), error: f64::INFINITY, status: Status::OutOfRange, evaluations: 0 };
    let mut row: Vec<C64> = Vec::new();
    let start = beyond(start, up, opts);
    if !(1e-250..=1e250).contains(&start) {
        return Err(Error::BadParameter("a singularity is too near to 0 or too far from it"));
    }
    let (mut last, mut before) = (None::<C64>, None::<C64>);
    // the last three changes of s F(s) itself and of the extrapolated values
    let (mut raw, mut changes) = ([f64::INFINITY; 3], [f64::INFINITY; 3]);
    let mut sure = false;
    for k in 0..=LAST {
        opts.check_cancel()?;
        let s = c64(start * 2f64.powi(if up { k } else { -k }), 0.0);
        let y = crate::eval(f, s, 0, &mut out.evaluations)? * s;
        // row[j] is the entry of column j that ends at the newest point
        let mut new = vec![y];
        for (j, &old) in row.iter().enumerate().take(12) {
            let step = (new[j] - old).scale(1.0 / (2f64.powi(j as i32 + 1) - 1.0));
            new.push(new[j] + step);
        }
        let v = new[new.len() - 1];
        if !v.is_finite() {
            break;
        }
        if let (Some(a), Some(&y0)) = (last, row.first()) {
            raw = [raw[1], raw[2], (y - y0).abs()];
            changes = [changes[1], changes[2], (v - a).abs()];
        }
        if let Some(b) = before {
            let target = opts.target(v);
            // rounding: the sum of |weights| of the extrapolation is below 8.3
            let noise = 35.0 * f64::EPSILON * y.abs().max(v.abs());
            // changes that go on to fall by the ratio r have the sum d r/(1 - r) after the newest one, d. Those of a limit that
            // is reached like 1/ln s fall ever more slowly: r -> 1, and all that is seen says little about the rest
            let r = ratio(raw, noise).max(ratio(changes, noise));
            let settled = k < LAST || (steady(raw) && steady(changes));
            let rest = if r <= SLOWEST && settled { changes[2] * r / (1.0 - r) } else { f64::INFINITY };
            let e = changes[2].max((v - b).abs()) + noise + rest;
            // a slow part can hide below a fast one until that has fallen: go on far below the target, or to the last s
            let deep = noise.max(BELOW * target);
            sure = e <= target && ((changes[1] <= deep && changes[2] <= deep) || k == LAST);
            if sure || e < out.error || out.error.is_infinite() {
                (out.value, out.error) = (v, e);
            }
            if sure {
                break;
            }
            if k == LAST && out.error <= opts.target(out.value) {
                (out.value, out.error) = (v, e); // an earlier estimate that the later values do not confirm
            }
        }
        row = new;
        (before, last) = (last, Some(v));
    }
    if out.value.is_finite() {
        out.status = if !sure || !out.error.is_finite() {
            Status::ToleranceNotMet
        } else {
            Status::Unverified // s F(s) can look constant long before s has passed all time constants, whatever is listed
        };
    }
    Ok(out)
}

/// lim s F(s) for s -> 0+: the limit of f(t) for t -> infinity, if f has one. `start` is the first s, or half the
/// smallest listed |p| > 0 if that is smaller. At best `Unverified`: s F(s) can look constant at a wrong value.
/// A limit that is reached more slowly than about s^0.42, as with 1/ln s, ends as `ToleranceNotMet`.
pub fn final_value(f: &mut dyn FnMut(C64) -> C64, start: f64, opts: &Options) -> Result<Limit, Error> {
    opts.validate(&[])?;
    if let Some(index) = opts.singularities.iter().position(|p| p.re >= 0.0 && *p != C64::ZERO) {
        let status = Status::SingularityOutside { index };
        return Ok(Limit { value: c64(f64::NAN, 0.0), error: f64::INFINITY, status, evaluations: 0 });
    }
    limit(f, start, false, opts)
}

/// lim s F(s) for s -> infinity: f(0+), if it exists. A delay gives 0. `start` is the first s, or twice the
/// largest listed |p| if that is larger. At best `Unverified`, except before a delay.
/// Slow limits: as for `final_value`.
pub fn initial_value(f: &mut dyn FnMut(C64) -> C64, start: f64, opts: &Options) -> Result<Limit, Error> {
    opts.validate(&[])?;
    if opts.delay > 0.0 {
        return Ok(Limit { value: C64::ZERO, error: 0.0, status: Status::Converged, evaluations: 0 });
    }
    limit(f, start, true, opts)
}
