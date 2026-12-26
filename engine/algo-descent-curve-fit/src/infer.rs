//! Inference on a finished fit: profiles, bands, functions of the parameters, sandwich covariances, lack of
//! fit, information criteria, runs.

use crate::dist;
use crate::fit::{Fit, Problem, ROUGH};
use crate::linalg::{norm, Matrix};
use crate::lm::{factor, Loss};
use crate::model::{Evaluator, Rows};
use crate::Error;

/// Printed beside every R^2: see Spiess and Neumeyer 2010.
pub const R2_WARNING: &str = "R^2 compares the fit with a constant. For a nonlinear model it is not a share of explained variance, \
can be negative, and hardly tells good models from bad ones; compare models by AICc or BIC and look at the residuals.";

/// Also refused: a level so close to 0 that 1 - level is 1.
pub(crate) fn check_level(level: f64) -> Result<(), Error> {
    if level > 0.0 && 1.0 - level > 0.0 && 1.0 - level < 1.0 {
        Ok(())
    } else {
        Err(Error::Option("the confidence level must lie between 0 and 1"))
    }
}

/// A constrained minimum counts only if the errors of the values move its (S - S_min)/sigma^2 by less than this fraction of the
/// critical value.
const BLUR: f64 = 0.01;

/// How a profile limit ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LimitKind {
    /// The profile that was followed from the estimate passes the critical value here. Its points are local minima: with noisy data another
    /// branch may have a smaller sum here, and then the limits by the global minimum are wider (SPEC.md, 6).
    Crossing,
    /// The profile was followed outward, 60 times or until the parameter left the range of doubles, and stayed below the critical value: the
    /// limit is given as infinite.
    Open,
    /// The profile stays below the critical value up to the parameter's own bound: the limit is that bound.
    Bound,
    /// Beyond this point the constrained fits that were followed end: the model is not finite, no minimum could be
    /// certified, or the profile jumps. It is still below the critical value here, so the limit lies further out, or nowhere.
    /// For data without noise this is the estimate itself, or a point near it: the next double can already be beyond the limit, or the
    /// profile is lost in rounding errors.
    Edge,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Limit {
    pub value: f64,
    pub kind: LimitKind,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ProfilePoint {
    /// The value at which the parameter was held.
    pub value: f64,
    /// sign(value - estimate) sqrt((S(value) - S_min)/sigma^2). NaN if no constrained minimum could be certified here.
    pub tau: f64,
    /// (value - estimate) / standard error: tau of the linear approximation.
    pub delta: f64,
    /// All parameters at the constrained minimum (NaN, but for `value`, if there is none).
    pub params: Vec<f64>,
}

/// The profile of one parameter.
#[derive(Clone, Debug)]
pub struct Profile {
    pub parameter: usize,
    pub lower: Limit,
    pub upper: Limit,
    /// The critical value of |tau| at the level asked for.
    pub critical: f64,
    /// By increasing value, the estimate (tau = 0) included.
    pub points: Vec<ProfilePoint>,
    /// A point with a smaller sum of squares than the fit: the fit was not the global minimum, and the limits
    /// here must not be used. Fit again from this point.
    pub better: Option<Vec<f64>>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BandKind {
    /// Limits for the curve f(x, b), each x on its own.
    Curve,
    /// Limits for the curve, at all x at once (Scheffe).
    CurveSimultaneous,
    /// Limits for one new observation at x.
    Observation,
    /// Limits for new observations at all the given rows at once (the better of Bonferroni and Scheffe).
    ObservationsSimultaneous,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Band {
    pub value: f64,
    /// Standard error of the curve; infinite if it depends on an undetermined direction.
    pub se: f64,
    pub lower: f64,
    pub upper: f64,
}

/// The middle matrix of the sandwich.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Sandwich {
    /// sum r_i^2 J_i J_i' (White).
    Hc0,
    /// Hc0 times n/(n - p).
    Hc1,
    /// r_i^2/(1 - h_i).
    Hc2,
    /// r_i^2/(1 - h_i)^2.
    Hc3,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LackOfFit {
    /// Sum of squares of the group means about the curve, and its degrees of freedom.
    pub ss_lack: f64,
    pub df_lack: usize,
    /// Sum of squares within the groups, and its degrees of freedom.
    pub ss_pure: f64,
    pub df_pure: usize,
    pub f: f64,
    pub p_value: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Criteria {
    /// The maximised Gaussian log-likelihood of y.
    pub log_likelihood: f64,
    /// The number of parameters counted: the rank, and one more when sigma is estimated.
    pub k: usize,
    pub aic: f64,
    /// Infinite when n <= k + 1.
    pub aicc: f64,
    pub bic: f64,
    /// 1 - rss/tss with the weighted total sum of squares about the weighted mean; NaN if that is 0.
    pub r2: f64,
    /// 1 - (rss/(n - p))/(tss/(n - 1)).
    pub r2_adjusted: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Runs {
    pub runs: usize,
    pub positive: usize,
    pub negative: usize,
    /// (runs - mean)/standard deviation, without continuity correction.
    pub z: f64,
    /// P(|Z| > |z|) by the normal law.
    pub p_normal: f64,
    /// Exact P(R <= runs): small when neighbouring residuals have the same sign too often.
    pub p_few: f64,
    /// Exact P(R >= runs).
    pub p_many: f64,
}

/// ln C(n, k)
fn ln_choose(n: usize, k: usize) -> f64 {
    if k > n {
        return f64::NEG_INFINITY;
    }
    let g = |m: usize| dist::ln_gamma(m as f64 + 1.0);
    g(n) - g(k) - g(n - k)
}

/// The runs test on the signs of `r`, in this order; zeros are left out.
pub(crate) fn runs(r: impl Iterator<Item = f64>) -> Result<Runs, Error> {
    let (mut runs, mut n1, mut n2, mut last) = (0usize, 0usize, 0usize, 0.0f64);
    for v in r.filter(|v| *v != 0.0 && !v.is_nan()) {
        let s = v.signum();
        if s != last {
            runs += 1;
            last = s;
        }
        if s > 0.0 {
            n1 += 1;
        } else {
            n2 += 1;
        }
    }
    if n1 == 0 || n2 == 0 {
        return Err(Error::NotAvailable("the runs test needs residuals of both signs"));
    }
    let (a, b) = (n1 as f64, n2 as f64);
    let n = a + b;
    let mean = 2.0 * a * b / n + 1.0;
    let var = 2.0 * a * b / n * ((2.0 * a * b - n) / n) / (n - 1.0);
    let z = if var > 0.0 { (runs as f64 - mean) / var.sqrt() } else { 0.0 };
    // P(R = 2k) = 2 C(n1-1,k-1) C(n2-1,k-1) / C(n,n1); P(R = 2k+1) = [C(n1-1,k) C(n2-1,k-1) + C(n1-1,k-1) C(n2-1,k)] / C(n,n1)
    let all = ln_choose(n1 + n2, n1);
    let one = |r: usize| -> f64 {
        let k = r / 2;
        let t = |i: usize, j: usize| (ln_choose(n1 - 1, i) + ln_choose(n2 - 1, j) - all).exp();
        if r % 2 == 0 {
            2.0 * t(k - 1, k - 1)
        } else {
            t(k, k - 1) + t(k - 1, k)
        }
    };
    let top = 2 * n1.min(n2) + 1;
    let p_few = (2..=runs).map(one).sum::<f64>().min(1.0);
    let p_many = (runs..=top).map(one).sum::<f64>().min(1.0);
    Ok(Runs { runs, positive: n1, negative: n2, z, p_normal: (2.0 * dist::normal_sf(z.abs())).min(1.0), p_few, p_many })
}

/// Where a search with one parameter held ended.
struct End {
    /// (S - S_min)/sigma^2.
    gap: f64,
    b: Vec<f64>,
    certified: bool,
    /// Moves along the directions that lost their rank.
    open: Vec<Vec<f64>>,
}

impl Problem<'_> {
    /// The profile t function of parameter `k` and the limits it gives at `level`: the values of b_k at which
    /// (S(b_k) - S_min)/sigma^2 passes the square of the critical value (the profile t function of Bates and Watts, as de Franca and Kronberger
    /// give it).
    /// `points` values are tabulated on each side. Only for the squared loss.
    pub fn profile(&self, fit: &Fit, k: usize, level: f64, points: usize) -> Result<Profile, Error> {
        check_level(level)?;
        if self.options.loss != Loss::Squared {
            return Err(Error::NotAvailable("profiles are for the squared loss only"));
        }
        let (Some(se), Some(sigma)) = (&fit.std_errors, fit.sigma) else {
            return Err(Error::NotAvailable("this fit has no standard errors"));
        };
        if fit.loss_scale.is_some() {
            return Err(Error::NotAvailable("profiles are for the squared loss only"));
        }
        let &h = se.get(k).ok_or(Error::Empty("there is no parameter with this number"))?;
        if !(h > 0.0 && h.is_finite() && sigma > 0.0) {
            return Err(Error::NotAvailable("a parameter that is fixed, at a bound, undetermined or without error has no profile"));
        }
        let mut c = self.clean(fit.params.len())?;
        self.owns(fit, &c.rows)?;
        let mut ev = self.evaluator();
        self.settle(&mut ev, &mut c, &fit.params)?;
        let x = c.rows(self.data.k);
        let mut held = self.clone();
        held.options.fixed.push(k);
        let center = fit.params[k];
        let (lo, hi) = self.options.bounds.as_ref().map_or((f64::NEG_INFINITY, f64::INFINITY), |w| w[k]);
        let sum = |ev: &mut crate::model::Evaluator, b: &[f64]| -> Result<f64, Error> {
            let mut f = vec![0.0; c.y.len()];
            if !ev.eval(x, b, &mut f)? {
                return Ok(f64::INFINITY);
            }
            let r = norm(&f.iter().zip(&c.y).zip(&c.w).map(|((f, y), w)| (f - y) * w).collect::<Vec<_>>());
            Ok(r * r)
        };
        let best = sum(&mut ev, &fit.params)?;
        let fresh = || vec![crate::model::Step::default(); fit.params.len()];
        let unit2 = (sigma * c.unit) * (sigma * c.unit);
        let critical = dist::t_critical(1.0 - level, fit.nu);
        let mut better: Option<Vec<f64>> = None;
        // where the linear approximation puts the other parameters when b_k moves by 1
        let along: Vec<f64> = match &fit.covariance {
            Some(c) => (0..fit.params.len()).map(|m| c.get(m, k) / c.get(k, k)).map(|v| if v.is_finite() { v } else { 0.0 }).collect(),
            None => vec![0.0; fit.params.len()],
        };
        // a search with b_k = v: where it ends, unless it cannot start there; `bent` asks for the geodesic acceleration, which gets
        // through long curved valleys
        let mut run = |v: f64, from: &[f64], bent: bool| -> Result<Option<End>, Error> {
            held.options.geodesic = bent;
            let mut b = from.to_vec();
            b[k] = v;
            if let Some(w) = &self.options.bounds {
                b.iter_mut().zip(w).for_each(|(b, w)| *b = b.max(w.0).min(w.1));
            }
            if b.iter().any(|b| !b.is_finite()) || !sum(&mut ev, &b)?.is_finite() {
                return Ok(None);
            }
            let mut core = match held.search(&mut ev, &c, &b) {
                Ok(core) => core,
                Err(Error::NonFiniteStart) => return Ok(None),
                Err(e) => return Err(e),
            };
            let s = sum(&mut ev, &core.b)?;
            let gap = (s - best) / unit2;
            if gap < -1e-6 && s < best * (1.0 - 1e-9) && better.is_none() {
                // large terms that cancel make a sum small by their rounding errors: those of both sums must not explain it
                let mut blur = 0.0;
                for b in [&core.b, &fit.params] {
                    blur += match self.judge(&mut ev, &c, b, &mut fresh(), 1.0) {
                        Ok(j) => j.blur,
                        Err(Error::NonFiniteStart) => f64::INFINITY,
                        Err(e) => return Err(e),
                    };
                }
                if best - s > blur {
                    better = Some(core.b.clone());
                }
            }
            let end = match held.judge(&mut ev, &c, &core.b, &mut core.steps, core.scale) {
                Ok(end) => end,
                Err(Error::NonFiniteStart) => return Ok(None),
                Err(e) => return Err(e),
            };
            let certified = end.certificate.passes(self.options.offset_tol.min(1e-3)) && end.rough <= ROUGH && end.blur <= BLUR * critical * critical * unit2;
            // directions the fit determined, but the constrained one does not: the certificate says nothing on them
            let mut open = vec![];
            if certified && end.weighted_rank + 1 + end.at_bound.len() < fit.rank {
                let fac = factor(end.jac, &end.r, self.options.stop)?;
                for m in end.weighted_rank..end.free.len() {
                    let d: Vec<f64> = (0..end.free.len()).map(|a| fac.svd.v.get(a, m) / fac.size[a]).collect();
                    let top = d.iter().zip(&end.free).map(|(d, &j)| if core.b[j] == 0.0 { 0.0 } else { (d / core.b[j]).abs() }).fold(0.0, f64::max);
                    if top > 0.0 && top.is_finite() {
                        let mut whole = vec![0.0; core.b.len()];
                        end.free.iter().zip(&d).for_each(|(&j, d)| whole[j] = 0.5 * d / top);
                        open.push(whole);
                    }
                }
            }
            Ok(Some(End { gap, b: core.b, certified, open }))
        };
        // the certified constrained minimum at b_k = v, searched from `from`, or else (with the acceleration) from there, from the
        // estimate, and from the point of the linear approximation; |tau| is infinite where there is none
        let mut at = |v: f64, from: &[f64]| -> Result<(f64, Vec<f64>), Error> {
            let line: Vec<f64> = fit.params.iter().zip(&along).map(|(b, a)| b + a * (v - center)).collect();
            'starts: for (start, bent) in [(from, self.options.geodesic), (from, true), (&fit.params, true), (&line, true)] {
                let Some(mut end) = run(v, start, bent)?.filter(|e| e.certified) else { continue };
                // along open directions the parameters are moved by up to half their size, and searched again from there
                let mut rounds = 0;
                'again: while !end.open.is_empty() {
                    rounds += 1;
                    if rounds > 5 {
                        continue 'starts;
                    }
                    let open = std::mem::take(&mut end.open);
                    for (d, sign) in open.iter().flat_map(|d| [(d, 1.0), (d, -1.0)]) {
                        let from: Vec<f64> = end.b.iter().zip(d).map(|(b, d)| b + sign * d).collect();
                        if let Some(e) = run(v, &from, true)? {
                            if e.gap < end.gap - 1e-6 * end.gap.max(1e-6) {
                                if !e.certified {
                                    continue 'starts;
                                }
                                end = e;
                                continue 'again;
                            }
                        }
                    }
                    break;
                }
                return Ok((end.gap.max(0.0).sqrt(), end.b));
            }
            let mut none = vec![f64::NAN; fit.params.len()];
            none[k] = v;
            Ok((f64::INFINITY, none))
        };
        let mut table = vec![ProfilePoint { value: center, tau: 0.0, delta: 0.0, params: fit.params.clone() }];
        let mut limits = [Limit { value: center, kind: LimitKind::Open }; 2];
        for (side, sign) in [(0, -1.0), (1, 1.0)] {
            let wall = if side == 0 { lo } else { hi };
            let clip = |v: f64| if side == 0 { v.max(wall) } else { v.min(wall) };
            let (mut inner, mut inner_tau, mut inner_b) = (center, 0.0, fit.params.clone());
            let mut step = critical * h;
            let mut outer: Option<(f64, f64, Vec<f64>)> = None;
            let mut kind = LimitKind::Open;
            for _ in 0..60 {
                // at least to the next double: a step below their spacing would look at no point at all
                let next = if side == 0 { inner.next_down() } else { inner.next_up() };
                let v = clip(if side == 0 { next.min(inner - step) } else { next.max(inner + step) });
                if !v.is_finite() || v == inner {
                    kind = if v == wall { LimitKind::Bound } else { LimitKind::Open };
                    break;
                }
                let (tau, b) = at(v, &inner_b)?;
                if tau >= critical {
                    outer = Some((v, tau, b));
                    kind = LimitKind::Crossing;
                    break;
                }
                (inner, inner_tau, inner_b) = (v, tau, b);
                if v == wall {
                    kind = LimitKind::Bound;
                    break;
                }
                // aim at the crossing by the last slope, but at least half and at most three times the way so far
                let gone = (inner - center).abs();
                step = ((critical / tau.max(1e-3 * critical) - 1.0) * gone * 1.1).clamp(0.5 * gone, 3.0 * gone);
            }
            let limit = match outer {
                None => Limit { value: if kind == LimitKind::Bound { wall } else { sign * f64::INFINITY }, kind },
                Some((mut out, mut out_tau, mut out_b)) => {
                    // regula falsi in tau, with a bisection whenever it stops shrinking the bracket
                    let mut last = f64::INFINITY;
                    for _ in 0..200 {
                        let width = (out - inner).abs();
                        if width <= if out_tau.is_finite() { 1e-12 } else { 1e-9 } * out.abs().max(inner.abs()) || (out_tau - critical).abs() <= 1e-10 * critical {
                            break;
                        }
                        let mut v = inner + (out - inner) * ((critical - inner_tau) / (out_tau - inner_tau));
                        if !out_tau.is_finite() || !v.is_finite() || width > 0.5 * last || v == inner || v == out {
                            v = inner + 0.5 * (out - inner);
                        }
                        last = width;
                        if v == inner || v == out {
                            break;
                        }
                        let (tau, b) = at(v, &inner_b)?;
                        if tau >= critical {
                            (out, out_tau, out_b) = (v, tau, b);
                        } else {
                            (inner, inner_tau, inner_b) = (v, tau, b);
                            if (tau - critical).abs() <= 1e-10 * critical {
                                (out, out_tau, out_b) = (v, tau, inner_b.clone());
                            }
                        }
                    }
                    if (out_tau - critical).abs() <= 1e-6 * critical {
                        inner_b = out_b;
                        inner_tau = out_tau;
                        inner = out;
                        Limit { value: out, kind: LimitKind::Crossing }
                    } else {
                        Limit { value: inner, kind: LimitKind::Edge }
                    }
                }
            };
            limits[side] = limit;
            // the table: equal steps from the estimate to the limit (or to as far as the profile was followed)
            let mut b = fit.params.clone();
            for m in 1..=points {
                let v = center + (inner - center) * (m as f64 / points as f64);
                let (tau, found) = if m == points { (inner_tau, inner_b.clone()) } else { at(v, &b)? };
                let v = if m == points { inner } else { v };
                let tau = if tau.is_finite() { sign * tau } else { f64::NAN };
                if tau.is_finite() {
                    b.clone_from(&found);
                }
                table.push(ProfilePoint { value: v, tau, delta: (v - center) / h, params: found });
            }
        }
        table.sort_by(|a, b| a.value.total_cmp(&b.value));
        Ok(Profile { parameter: k, lower: limits[0], upper: limits[1], critical, points: table, better })
    }

    /// Limits for the curve or for new observations at the rows `x` (m rows of k regressors). `sy_new` are the
    /// standard deviations of the new observations, in the units of the data's `sy` (1 when absent).
    pub fn bands(&self, fit: &Fit, x: &[f64], kind: BandKind, level: f64, sy_new: Option<&[f64]>) -> Result<Vec<Band>, Error> {
        check_level(level)?;
        self.owns(fit, &self.clean(fit.params.len())?.rows)?;
        let k = self.data.k;
        let m = if k == 0 { usize::from(x.is_empty()) } else { x.len() / k };
        let rows = Rows::new(x, m, k).ok_or(Error::Shape("x must have as many columns as the data"))?;
        if sy_new.is_some_and(|s| s.len() != m) {
            return Err(Error::Shape("sy_new must have one entry for every row"));
        }
        if let Some(i) = sy_new.and_then(|s| s.iter().position(|v| !(*v >= 0.0 && v.is_finite()))) {
            return Err(Error::BadSigma { row: i });
        }
        if let Some(i) = x.iter().position(|v| !v.is_finite()) {
            return Err(Error::BadData { row: i / k.max(1) });
        }
        let sigma = fit.sigma.ok_or(Error::NotAvailable("this fit has no standard errors"))?;
        if m == 0 {
            return Ok(vec![]);
        }
        let mut ev = self.evaluator();
        let mut f = vec![0.0; m];
        if !ev.eval(rows, &fit.params, &mut f)? {
            return Err(Error::NotAvailable("the model is not finite at one of these rows"));
        }
        // errors far below those of the data do no harm, however small the curve's own are
        let least = 1e-6 * fit.rows.iter().map(|&i| self.data.sy.and_then(|s| s.get(i)).copied().unwrap_or(1.0)).fold(f64::INFINITY, f64::min);
        let j = self.gradients(&mut ev, fit, rows, &f, least)?;
        let alpha = 1.0 - level;
        let p = fit.rank as f64;
        let q = match kind {
            BandKind::Curve | BandKind::Observation => dist::t_critical(alpha, fit.nu),
            BandKind::CurveSimultaneous if fit.rank == 0 => 0.0,
            BandKind::CurveSimultaneous => (p * dist::f_critical(alpha, p, fit.nu)).sqrt(),
            BandKind::ObservationsSimultaneous => {
                dist::t_critical(alpha / m as f64, fit.nu).min((m as f64 * dist::f_critical(alpha, m as f64, fit.nu)).sqrt())
            }
        };
        let fresh = matches!(kind, BandKind::Observation | BandKind::ObservationsSimultaneous);
        let mut g = vec![0.0; fit.params.len()];
        Ok((0..m)
            .map(|i| {
                for (c, &k) in fit.factor.free.iter().enumerate() {
                    g[k] = j.get(i, c);
                }
                let se = fit.factor.error(sigma, &g);
                let noise = if fresh { sigma * sy_new.map_or(1.0, |s| s[i]) } else { 0.0 };
                let w = q * se.hypot(noise);
                Band { value: f[i], se, lower: f[i] - w, upper: f[i] + w }
            })
            .collect())
    }

    /// The fit has the parameters and the row numbers of this problem, as far as that can be seen.
    fn owns(&self, fit: &Fit, rows: &[usize]) -> Result<(), Error> {
        fit.check(rows.len())?;
        let p = fit.params.len();
        if fit.rows != rows || self.options.bounds.as_ref().is_some_and(|w| w.len() != p) || self.options.typical.as_ref().is_some_and(|t| t.len() != p) {
            return Err(Error::Shape("the fit does not belong to this problem"));
        }
        Ok(())
    }

    /// The gradients of the rows in the free parameters, each row with its own difference steps. An error if a standard
    /// error made from them may be wrong by more than 1 % of itself and by more than `least` (both without sigma).
    fn gradients(&self, ev: &mut Evaluator, fit: &Fit, x: Rows, f: &[f64], least: f64) -> Result<Matrix, Error> {
        let fa = &fit.factor;
        let reach: Vec<f64> = (0..fa.free.len()).map(|a| fa.reach(a)).collect();
        let length = |g: &Matrix, i: usize| norm(&fa.parts(&(0..g.cols).map(|c| g.get(i, c)).collect::<Vec<_>>())[..fa.rank]);
        let fine = |g: &Matrix, i: usize, c: usize, e: f64| e == 0.0 || e * reach[c] <= 1e-6 * length(g, i).max(least);
        let (g, e) = ev
            .gradients(x, &fit.params, f, &fa.free, self.options.bounds.as_deref(), &fine)?
            .ok_or(Error::NotAvailable("a derivative needed here is not finite"))?;
        for i in 0..x.len() {
            let wrong: f64 = (0..g.cols).map(|c| if e.get(i, c) == 0.0 { 0.0 } else { e.get(i, c) * reach[c] }).sum();
            if !(wrong <= (0.01 * length(&g, i)).max(least)) {
                return Err(Error::RoughDerivative { row: i });
            }
        }
        Ok(g)
    }

    /// The value of g at the estimate with its standard error sqrt(grad g' C grad g) and limits (the delta
    /// method). The gradient is taken by differences; if the values of g have too few digits for it, the answer is
    /// `RoughDerivative`.
    pub fn function(&self, fit: &Fit, g: &dyn Fn(&[f64]) -> f64, level: f64) -> Result<Band, Error> {
        check_level(level)?;
        self.owns(fit, &self.clean(fit.params.len())?.rows)?;
        let sigma = fit.sigma.ok_or(Error::NotAvailable("this fit has no standard errors"))?;
        let model = crate::PointModel::new(|_x, b| g(b));
        let mut ev = Evaluator::new(&model, self.options.stop);
        let row = Rows::new(&[], 1, 0).ok_or(Error::Shape("row"))?;
        let mut v = [0.0];
        if !ev.eval(row, &fit.params, &mut v)? {
            return Err(Error::NotAvailable("the function is not finite at the estimate"));
        }
        let j = self.gradients(&mut ev, fit, row, &v, 0.0)?;
        let mut grad = vec![0.0; fit.params.len()];
        for (c, &k) in fit.factor.free.iter().enumerate() {
            grad[k] = j.get(0, c);
        }
        let se = fit.factor.error(sigma, &grad);
        let q = dist::t_critical(1.0 - level, fit.nu);
        let w = if se == 0.0 { 0.0 } else { q * se };
        Ok(Band { value: v[0], se, lower: v[0] - w, upper: v[0] + w })
    }

    /// The lack-of-fit test: rows with exactly equal x are replicates.
    pub fn lack_of_fit(&self, fit: &Fit) -> Result<LackOfFit, Error> {
        if self.options.loss != Loss::Squared || fit.loss_scale.is_some() {
            return Err(Error::NotAvailable("the lack-of-fit test is for the squared loss only"));
        }
        let c = self.clean(fit.params.len())?;
        let (n, k) = (c.y.len(), self.data.k);
        self.owns(fit, &c.rows)?;
        // -0 and 0 are the same x
        let key = |i: usize| c.x[i * k..(i + 1) * k].iter().map(|v| (v + 0.0).to_bits()).collect::<Vec<_>>();
        let mut order: Vec<(Vec<u64>, usize)> = (0..n).map(|i| (key(i), i)).collect();
        order.sort();
        let (mut lack, mut pure, mut groups) = (vec![], vec![], 0usize);
        let mut at = 0;
        while at < n {
            let mut end = at + 1;
            while end < n && order[end].0 == order[at].0 {
                end += 1;
            }
            groups += 1;
            let rows = &order[at..end];
            let top = rows.iter().map(|(_, i)| c.w[*i]).fold(0.0, f64::max);
            let w = |i: usize| (c.w[i] / top) * (c.w[i] / top);
            let all: f64 = rows.iter().map(|(_, i)| w(*i)).sum();
            // the mean of the deviations from the curve, so that no digits are lost to its height
            let f = fit.fitted[order[at].1];
            let mean = rows.iter().map(|(_, i)| w(*i) * (c.y[*i] - f)).sum::<f64>() / all;
            lack.push(all.sqrt() * mean * top);
            pure.extend(rows.iter().map(|(_, i)| c.w[*i] * (c.y[*i] - f - mean)));
            at = end;
        }
        if groups == n {
            return Err(Error::NotAvailable("no two rows have the same x"));
        }
        if groups <= fit.rank {
            return Err(Error::NotAvailable("there are not more distinct x than parameters"));
        }
        let (a, b) = (norm(&lack), norm(&pure));
        let (df_lack, df_pure) = (groups - fit.rank, n - groups);
        let ratio = a / b;
        let f = ratio * ratio * (df_pure as f64 / df_lack as f64);
        let f = if a == 0.0 { 0.0 } else { f };
        let back = |v: f64| (v / c.unit) * (v / c.unit);
        Ok(LackOfFit { ss_lack: back(a), df_lack, ss_pure: back(b), df_pure, f, p_value: dist::f_sf(f, df_lack as f64, df_pure as f64) })
    }

    /// Log-likelihood, AIC, AICc, BIC and R^2. Only for the squared loss.
    pub fn criteria(&self, fit: &Fit) -> Result<Criteria, Error> {
        if self.options.loss != Loss::Squared || fit.loss_scale.is_some() {
            return Err(Error::NotAvailable("the information criteria are for the squared loss only"));
        }
        let c = self.clean(fit.params.len())?;
        self.owns(fit, &c.rows)?;
        let n = c.y.len() as f64;
        let ln2pi = (2.0 * std::f64::consts::PI).ln();
        let ln_w: f64 = c.w.iter().map(|w| (w / c.unit).ln()).sum();
        let res = norm(&fit.residuals);
        let (log_likelihood, k) = if fit.nu == f64::INFINITY {
            (-0.5 * (n * ln2pi + fit.rss) + ln_w, fit.rank)
        } else {
            (-0.5 * n * (ln2pi + 2.0 * res.ln() - n.ln() + 1.0) + ln_w, fit.rank + 1)
        };
        let kf = k as f64;
        let aic = 2.0 * kf - 2.0 * log_likelihood;
        let room = n - kf - 1.0;
        let aicc = if room > 0.0 { aic + 2.0 * kf * (kf + 1.0) / room } else { f64::INFINITY };
        let top = c.w.iter().copied().fold(0.0, f64::max);
        let w2: Vec<f64> = c.w.iter().map(|w| (w / top) * (w / top)).collect();
        let y0 = c.y[0];
        let mean = c.y.iter().zip(&w2).map(|(y, w)| (y - y0) * w).sum::<f64>() / w2.iter().sum::<f64>();
        let tot = norm(&c.y.iter().zip(&c.w).map(|(y, w)| (y - y0 - mean) * (w / c.unit)).collect::<Vec<_>>());
        let share = if tot > 0.0 { (res / tot) * (res / tot) } else { f64::NAN };
        let r2_adjusted = if fit.dof > 0 { 1.0 - share * (n - 1.0) / fit.dof as f64 } else { f64::NAN };
        Ok(Criteria { log_likelihood, k, aic, aicc, bic: kf * n.ln() - 2.0 * log_likelihood, r2: 1.0 - share, r2_adjusted })
    }
}

impl Fit {
    /// The sandwich covariance (J'J)^-1 (sum u_i^2 J_i J_i') (J'J)^-1 with the weighted rows J_i: valid when the
    /// errors are independent with unequal, unknown variances. NaN where a parameter is undetermined.
    pub fn sandwich(&self, kind: Sandwich) -> Result<Matrix, Error> {
        self.check(self.rows.len())?;
        let h = self.leverage.as_ref().ok_or(Error::NotAvailable("a fit that interpolates has no covariance"))?;
        if self.loss_scale.is_some() {
            return Err(Error::NotAvailable("the sandwich form is for the squared loss only"));
        }
        let (n, m, p) = (self.residuals.len(), self.factor.free.len(), self.params.len());
        let fa = &self.factor;
        // rows u_i J_i (J'J)^-1 = u_i (U S^-1 V' D^-1)_i, so that the result is a sum of squares
        let mut a = Matrix::zeros(n, m)?;
        for q in 0..fa.rank {
            let coef: Vec<f64> = (0..m).map(|k| fa.v.get(k, q) / fa.size[k] / fa.s[q] / fa.s[q]).collect();
            for i in 0..n {
                let t: f64 = (0..m).map(|k| fa.v.get(k, q) * (self.jac.get(i, k) / fa.size[k])).sum();
                for k in 0..m {
                    a.data[k * n + i] += t * coef[k];
                }
            }
        }
        for i in 0..n {
            let r = self.residuals[i];
            let gap = 1.0 - h[i];
            let u = match kind {
                Sandwich::Hc0 => r,
                Sandwich::Hc1 => r * (n as f64 / self.dof as f64).sqrt(),
                // leverage 1 forces the residual to 0: the row carries no information on its own variance
                Sandwich::Hc2 | Sandwich::Hc3 if gap <= 1e-12 => f64::NAN,
                Sandwich::Hc2 => r / gap.sqrt(),
                Sandwich::Hc3 => r / gap,
            };
            for k in 0..m {
                a.data[k * n + i] *= u;
            }
        }
        let mut out = Matrix::zeros(p, p)?;
        let mut e = vec![0.0; p];
        let open: Vec<bool> = fa
            .free
            .iter()
            .map(|&k| {
                e[k] = 1.0;
                let l = fa.length(&e);
                e[k] = 0.0;
                l.is_infinite()
            })
            .collect();
        for k in 0..m {
            for q in 0..m {
                let v = if open[k] || open[q] { f64::NAN } else { crate::linalg::dot(a.col(k), a.col(q)) };
                out.set(fa.free[k], fa.free[q], v);
            }
        }
        Ok(out)
    }

    /// The runs test on the signs of the residuals, in the order of the data.
    pub fn runs(&self) -> Result<Runs, Error> {
        runs(self.residuals.iter().copied())
    }
}
