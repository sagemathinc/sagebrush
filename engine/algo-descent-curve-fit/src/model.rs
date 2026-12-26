//! Models, given by callbacks, and their derivatives by differences where the caller has none.

use crate::linalg::{norm_of_products, Matrix};
use crate::Error;

/// The rows x_1, ..., x_n at which a model is wanted, each with `k` regressors.
#[derive(Clone, Copy, Debug)]
pub struct Rows<'a> {
    data: &'a [f64],
    n: usize,
    k: usize,
}

pub(crate) const NO_ROWS: Rows<'static> = Rows { data: &[], n: 0, k: 0 };

impl<'a> Rows<'a> {
    /// `data` holds the rows one after the other. `None` if its length is not n * k.
    pub fn new(data: &'a [f64], n: usize, k: usize) -> Option<Rows<'a>> {
        (n.checked_mul(k)? == data.len()).then_some(Rows { data, n, k })
    }
    pub fn len(&self) -> usize {
        self.n
    }
    pub fn is_empty(&self) -> bool {
        self.n == 0
    }
    pub fn width(&self) -> usize {
        self.k
    }
    /// Row i (the empty slice if there is no such row).
    pub fn row(&self, i: usize) -> &'a [f64] {
        if i < self.n {
            &self.data[i * self.k..(i + 1) * self.k]
        } else {
            &[]
        }
    }
}

/// A model f(x, b).
pub trait Model {
    /// Write f(x_i, b) to `out[i]`. Values that are not finite are allowed: the fit steps back from them.
    fn eval(&self, x: Rows, b: &[f64], out: &mut [f64]) -> Result<(), String>;
    /// Write df/db_j (x_i, b) to `out[j * n + i]` and return true; or return false: then differences are used.
    fn jac_b(&self, _x: Rows, _b: &[f64], _out: &mut [f64]) -> Result<bool, String> {
        Ok(false)
    }
    /// Write df/dx_c (x_i, b) to `out[c * n + i]` and return true; or return false.
    fn jac_x(&self, _x: Rows, _b: &[f64], _out: &mut [f64]) -> Result<bool, String> {
        Ok(false)
    }
}

type Value<'a> = Box<dyn Fn(&[f64], &[f64]) -> f64 + 'a>;
type Grad<'a> = Box<dyn Fn(&[f64], &[f64], &mut [f64]) + 'a>;

/// A model given by a function of one row x and b, with optional gradients.
pub struct PointModel<'a> {
    f: Value<'a>,
    db: Option<Grad<'a>>,
    dx: Option<Grad<'a>>,
}

impl<'a> PointModel<'a> {
    pub fn new(f: impl Fn(&[f64], &[f64]) -> f64 + 'a) -> Self {
        PointModel { f: Box::new(f), db: None, dx: None }
    }
    /// `g(x, b, out)` writes the gradient in b.
    pub fn with_grad_b(mut self, g: impl Fn(&[f64], &[f64], &mut [f64]) + 'a) -> Self {
        self.db = Some(Box::new(g));
        self
    }
    /// `g(x, b, out)` writes the gradient in x.
    pub fn with_grad_x(mut self, g: impl Fn(&[f64], &[f64], &mut [f64]) + 'a) -> Self {
        self.dx = Some(Box::new(g));
        self
    }
}

fn point_grad(g: &Option<Grad>, width: usize, x: Rows, b: &[f64], out: &mut [f64]) -> Result<bool, String> {
    let Some(g) = g else { return Ok(false) };
    let mut buf = vec![0.0; width];
    if out.len() < width.saturating_mul(x.len()) {
        return Err("the array for the derivative is too short".into());
    }
    for i in 0..x.len() {
        buf.fill(0.0);
        g(x.row(i), b, &mut buf);
        for (j, v) in buf.iter().enumerate() {
            out[j * x.len() + i] = *v;
        }
    }
    Ok(true)
}

impl Model for PointModel<'_> {
    fn eval(&self, x: Rows, b: &[f64], out: &mut [f64]) -> Result<(), String> {
        for (i, o) in out.iter_mut().enumerate() {
            *o = (self.f)(x.row(i), b);
        }
        Ok(())
    }
    fn jac_b(&self, x: Rows, b: &[f64], out: &mut [f64]) -> Result<bool, String> {
        point_grad(&self.db, b.len(), x, b, out)
    }
    fn jac_x(&self, x: Rows, b: &[f64], out: &mut [f64]) -> Result<bool, String> {
        point_grad(&self.dx, x.width(), x, b, out)
    }
}

/// eps^(1/3): the first step tried for a central difference, relative to the size of the variable.
const STEP: f64 = 6.055_454_452_393_343e-6;

/// A difference derivative is accepted at once when its estimated error is below this fraction of it.
const ACCEPT: f64 = 1e-8;

/// Which finite difference is possible at `v` with the step h inside [lo, hi]: the two other points.
fn points(v: f64, h: f64, lo: f64, hi: f64) -> [(f64, f64); 3] {
    let central = (v - h, v + h);
    let right = (v + h, v + 2.0 * h);
    let left = (v - h, v - 2.0 * h);
    if v - h >= lo && v + h <= hi {
        [central, right, left]
    } else if v - h < lo {
        [right, central, left]
    } else {
        [left, central, right]
    }
}

/// d/dv at v of the parabola through (v, z), (v + s, a), (v + t, b).
fn slope(s: f64, t: f64, z: f64, a: f64, b: f64) -> f64 {
    if s == -t { (b - a) / (t - s) } else { ((a - z) * (t / s) - (b - z) * (s / t)) / (t - s) }
}

/// h^2 times the second derivative of the same parabola.
fn bend(s: f64, t: f64, z: f64, a: f64, b: f64, h: f64) -> f64 {
    2.0 * ((b - z) * (h / t) - (a - z) * (h / s)) * (h / (t - s))
}

/// What one difference step shows, in norms weighted like the residuals (or for one row alone).
#[derive(Clone, Copy)]
pub(crate) struct Look {
    pub h: f64,
    /// The size of the derivative by this step.
    d: f64,
    /// How much the curvature changes the values over h.
    bend: f64,
    /// Size of the rounding errors of the values, if they are computed to full precision.
    noise: f64,
}

impl Look {
    /// How much the values change over 2 h by the slope.
    fn change(&self) -> f64 {
        2.0 * self.h * self.d
    }
    /// What this step alone says on the relative error of its derivative: rounding errors, and a truncation error h^2 f'''/(6 f') as
    /// large as the curvature f'' suggests, by f''' = f''^2/f'.
    fn single(&self) -> f64 {
        if self.d == 0.0 {
            return 0.0;
        }
        self.noise / (self.h * self.d) + (2.0 * self.bend / self.change()).powi(2) / 6.0
    }
    /// Nothing but rounding errors is seen: the step is too short, or the parameter has no effect.
    fn flat(&self) -> bool {
        self.change() <= 4.0 * self.noise && self.bend <= 4.0 * self.noise
    }
}

/// One difference step with the derivative it gives.
struct Probe {
    look: Look,
    d: Vec<f64>,
    /// For every row, when they are to be judged one by one: `bend` and `noise`.
    rows: Vec<(f64, f64)>,
}

/// The step chosen among several.
#[derive(Clone, Copy)]
struct Choice {
    at: usize,
    /// Estimated error of its derivative, in the units of `Look::d`.
    error: f64,
    /// The curvature is small, or shrank with h^2 from this step to the next shorter one.
    regular: bool,
    /// The curvature is small, and the two derivatives nearly agree.
    straight: bool,
    /// Size of the errors of the values that the shorter steps show.
    grain: f64,
    /// Difference of the two derivatives.
    gap: f64,
}

/// Judge every step by the longest one that is at least about ten times shorter (SPEC.md, section 1). `p` is sorted by falling
/// h, `gap(i, j)` is the size of the difference of the derivatives i and j. The shortest steps, which have no partner, get no entry.
fn judge(p: &[Look], gap: &dyn Fn(usize, usize) -> f64) -> Vec<Choice> {
    let mut out: Vec<Choice> = Vec::with_capacity(p.len());
    for i in 0..p.len() {
        let Some(z) = (i + 1..p.len()).find(|&j| p[j].h <= 0.11 * p[i].h) else { break };
        let g = gap(i, z);
        // errors of the values of size e change a derivative by e/h: shorter steps show them enlarged. Where a still shorter one shows
        // nothing at all, the values come in jumps, which are not larger than the least change that was seen
        let mut grain = (i + 1..p.len()).map(|j| gap(i, j) * p[j].h).fold(p[i].noise, f64::max);
        if let Some(f) = (i + 1..p.len()).find(|&j| p[j].flat()) {
            if !p[f - 1].flat() {
                grain = grain.max(0.5 * p[f - 1].change());
            }
        }
        let mut error = g + grain / p[i].h;
        // a step that shows nothing confirms nothing
        let seen = p[i].flat() || !p[z].flat();
        let shrinks = p[z].bend <= 0.03 * p[i].bend + 10.0 * p[i].noise.max(p[z].noise);
        let straight = p[i].bend <= 0.1 * p[i].change() && g <= 0.1 * p[i].d;
        // a longer step that agrees with its partner and sees no curvature, but does not agree with this one: the difference is an error of this one
        for (j, c) in out.iter().enumerate() {
            let far = gap(j, i);
            if c.regular && c.straight && far > 3.0 * c.gap {
                error = error.max(far);
            }
        }
        out.push(Choice { at: i, error, regular: seen && (shrinks || straight), straight, grain, gap: g });
    }
    out
}

/// The regular step with the least error, or else the one with the least error.
fn choose(p: &[Look], gap: &dyn Fn(usize, usize) -> f64) -> Option<Choice> {
    judge(p, gap).into_iter().reduce(|a, b| if (b.regular, -b.error) > (a.regular, -a.error) { b } else { a })
}

/// A choice that needs no further steps. `least` is the number of steps that must have been tried.
fn settled(p: &[Look], c: &Choice, least: usize) -> bool {
    p.len() >= least && c.regular && !p[c.at].flat() && c.error <= ACCEPT * p[c.at].d
}

/// Values rounded to a few digits can agree by chance in one row, though hardly in many: fewer rows than this get
/// at least `CAREFUL` steps.
const FEW: usize = 8;
const CAREFUL: usize = 4;

/// Never more steps than this are compared, so that the work and the memory stay bounded.
const MOST: usize = 24;

/// A difference step that was found good, and what it showed then.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Step {
    /// 0: not known yet.
    pub h: f64,
    /// change/noise and bend/change.
    signal: f64,
    curved: f64,
    /// Estimated relative error of the derivative.
    error: f64,
    /// Size of the errors of the values, if they are clearly larger than rounding errors, else 0.
    grain: f64,
}

/// How `Evaluator::jac_b` finds its difference steps.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Steps {
    /// Use the steps as they are.
    Given,
    /// Use them while they look as good as when they were found, else search again.
    Learn,
    /// Search for every one.
    Search,
}

/// Everything needed to evaluate a model and its derivatives, with the evaluations counted.
pub(crate) struct Evaluator<'a> {
    pub model: &'a dyn Model,
    pub stop: &'a dyn Fn() -> bool,
    pub evals: usize,
    pub jacs: usize,
    /// The largest estimated relative error of a column of the last `jac_b` by differences.
    pub rough: f64,
    /// The size of the errors in the values that the difference steps of the last `jac_b` showed, in the norm
    /// weighted like the residuals; 0 if they are not clearly larger than rounding errors.
    pub grain: f64,
    /// The estimated relative errors of the columns of the last `jac_b`, in the order of `which`; 0 for a given derivative.
    pub errors: Vec<f64>,
    /// Difference steps in x found last time, and the estimated errors of the last derivatives.
    hx: Vec<f64>,
    pub ex: Vec<f64>,
}

/// One parameter of a model at a point: what the search for its difference step needs.
struct Column<'c> {
    x: Rows<'c>,
    b: &'c [f64],
    f0: &'c [f64],
    /// Weights of the rows.
    w: &'c [f64],
    k: usize,
    lo: f64,
    hi: f64,
    /// The rows will be judged one by one.
    apart: bool,
}

impl Column<'_> {
    /// The longest step for which three points fit between the bounds.
    fn room(&self) -> f64 {
        let v = self.b[self.k];
        let (l, r) = (v - self.lo, self.hi - v);
        l.min(r).max(0.5 * l.max(r))
    }
    /// The shortest step that makes sense for the spacing of doubles at the parameter.
    fn least(&self) -> f64 {
        (4.0 * f64::EPSILON * self.b[self.k].abs()).max(1e-306)
    }
}

impl<'a> Evaluator<'a> {
    pub fn new(model: &'a dyn Model, stop: &'a dyn Fn() -> bool) -> Self {
        Evaluator { model, stop, evals: 0, jacs: 0, rough: 0.0, grain: 0.0, errors: vec![], hx: vec![], ex: vec![] }
    }

    /// False if a value is not finite.
    pub fn eval(&mut self, x: Rows, b: &[f64], out: &mut [f64]) -> Result<bool, Error> {
        if (self.stop)() {
            return Err(Error::Cancelled);
        }
        self.evals += 1;
        self.model.eval(x, b, out).map_err(Error::Model)?;
        Ok(out.iter().all(|v| v.is_finite()))
    }

    /// The difference with the step h (shortened to fit the bounds); `None` if the model is not finite there.
    fn probe(&mut self, c: &Column, h: f64) -> Result<Option<Probe>, Error> {
        let (n, v, h) = (c.x.len(), c.b[c.k], h.min(c.room()));
        let (mut fp, mut fq) = (vec![0.0; n], vec![0.0; n]);
        let mut b = c.b.to_vec();
        for (p, q) in points(v, h, c.lo, c.hi) {
            let inside = |p: f64| p >= c.lo && p <= c.hi && p != v && p.is_finite();
            if !inside(p) || !inside(q) || p == q {
                continue;
            }
            b[c.k] = p;
            let ok = self.eval(c.x, &b, &mut fp)?;
            b[c.k] = q;
            if !(ok && self.eval(c.x, &b, &mut fq)?) {
                continue;
            }
            // the steps that were really made
            let (s, t) = (p - v, q - v);
            let h = (t - s).abs() * if s < 0.0 && t > 0.0 { 0.5 } else { 1.0 };
            let (mut curve, mut size) = (vec![0.0; n], vec![0.0; n]);
            let most = (0..n).map(|i| (fp[i] - c.f0[i]).abs().max((fq[i] - c.f0[i]).abs())).fold(0.0, f64::max);
            for i in 0..n {
                // a row that does not change at all may still hide a change below its rounding error. If that is far below the
                // changes of other rows, the row is taken not to depend on the parameter
                let still = fp[i] == c.f0[i] && fq[i] == c.f0[i];
                if !(still && f64::EPSILON * c.f0[i].abs() < 1e-6 * most) {
                    size[i] = c.f0[i].abs().max(fp[i].abs()).max(fq[i].abs());
                }
                curve[i] = bend(s, t, c.f0[i], fp[i], fq[i], h);
                fp[i] = slope(s, t, c.f0[i], fp[i], fq[i]);
            }
            if fp.iter().all(|d| d.is_finite()) {
                let d = norm_of_products(&fp, c.w);
                // the values may be small by cancellation: the parameter's own rounding error counts too
                let noise = f64::EPSILON * norm_of_products(&size, c.w).max(v.abs() * d);
                let rows = if c.apart {
                    (0..n).map(|i| (curve[i].abs(), f64::EPSILON * size[i].max((v * fp[i]).abs()))).collect()
                } else {
                    vec![]
                };
                return Ok(Some(Probe { look: Look { h, d, bend: norm_of_products(&curve, c.w), noise }, d: fp, rows }));
            }
        }
        Ok(None)
    }

    /// Try steps for one parameter: h, h/10, h/100, ... until shorter ones only show more of the errors of the values, then longer
    /// ones, until two agree to `ACCEPT`. Returns all of them, by falling h, and the best.
    fn search_step(&mut self, c: &Column, h: f64) -> Result<(Vec<Probe>, Option<Choice>), Error> {
        let least = if c.x.len() < FEW || c.apart { CAREFUL } else { 2 };
        let distance = |p: &[Probe], i: usize, j: usize| {
            norm_of_products(&p[i].d.iter().zip(&p[j].d).map(|(a, z)| a - z).collect::<Vec<_>>(), c.w)
        };
        let marks = |p: &[Probe]| -> (Vec<Look>, Vec<Choice>, Option<Choice>) {
            let looks: Vec<Look> = p.iter().map(|p| p.look).collect();
            let all = judge(&looks, &|i, j| distance(p, i, j));
            let best = choose(&looks, &|i, j| distance(p, i, j));
            (looks, all, best)
        };
        let mut p: Vec<Probe> = vec![];
        let mut best: Option<Choice> = None;
        let start = h.min(c.room()).max(10.0 * c.least());
        let mut h = start;
        for _ in 0..330 {
            if let Some(a) = self.probe(c, h)? {
                p.push(a);
                if p.len() > MOST {
                    // far too long steps so far: forget the longest that is not the best
                    p.remove(usize::from(best.is_some_and(|b| b.at == 0)));
                }
                let (looks, all, b) = marks(&p);
                best = b;
                if let (Some(b), Some(last)) = (&best, all.last()) {
                    if settled(&looks, b, least) {
                        return Ok((p, best));
                    }
                    let z = &looks[looks.len() - 1];
                    let seen = !looks[b.at].flat() && b.error < 0.5 * looks[b.at].d;
                    // rounding errors alone, or the errors that the steps show, make every shorter step worse
                    if b.regular && looks.len() >= least && (z.noise / z.h >= b.error || seen && (z.flat() || last.gap >= 10.0 * b.error)) {
                        break;
                    }
                }
            }
            h *= 0.1;
            if h < c.least() {
                break;
            }
        }
        // longer steps: tenfold, but in growing leaps while nothing at all is seen
        let mut low = start;
        let mut leap = if best.is_some_and(|b| p[b.at].look.flat()) { 100.0 } else { 10.0 };
        // how many steps that show something, though not reliably, may follow
        let mut more = 12;
        for _ in 0..60 {
            let h = (low * leap).min(c.room()).min(1e300);
            if h <= 1.5 * low {
                break;
            }
            let mut again = true;
            let mut flat = false;
            if let Some(a) = self.probe(c, h)? {
                // its partner, unless that is the step tried before
                let z = if h < 9.9 * low || h > 10.1 * low { self.probe(c, 0.1 * h)? } else { None };
                flat = a.look.flat();
                let h = a.look.h;
                for q in [Some(a), z].into_iter().flatten() {
                    let at = p.iter().position(|o| o.look.h <= q.look.h).unwrap_or(p.len());
                    p.insert(at, q);
                }
                if p.len() > MOST {
                    p.truncate(MOST);
                }
                let (looks, all, b) = marks(&p);
                best = b;
                if let Some(b) = &best {
                    if settled(&looks, b, least) {
                        return Ok((p, best));
                    }
                    let this = all.iter().find(|m| looks[m.at].h == h);
                    again = !this.is_some_and(|m| m.regular && m.gap <= b.error);
                }
            }
            if !again {
                low = h;
                leap = if flat { (leap * leap).min(1e64) } else { 10.0 };
            } else if leap > 10.0 {
                leap = leap.sqrt();
            } else if best.is_some_and(|b| p[b.at].look.flat()) && p.iter().any(|q| !q.look.flat()) && more > 0 {
                // something is seen by longer steps only: values with few digits, or an effect that starts far away
                more -= 1;
                low = h;
            } else {
                break;
            }
        }
        Ok((p, best))
    }

    /// The gradient in the parameters `which` for every row on its own, with the estimated errors of its entries, both
    /// stored by columns. The steps are first tried for all rows together; `fine(i, c, error)` tells whether an error
    /// is small enough in row i and column c, and rows where it is not get steps of their own. `None` if a derivative is not finite.
    pub fn gradients(
        &mut self,
        x: Rows,
        b: &[f64],
        f0: &[f64],
        which: &[usize],
        bounds: Option<&[(f64, f64)]>,
        fine: &dyn Fn(&Matrix, usize, usize, f64) -> bool,
    ) -> Result<Option<(Matrix, Matrix)>, Error> {
        let n = x.len();
        let (mut g, mut e) = (Matrix::zeros(n, which.len())?, Matrix::zeros(n, which.len())?);
        let mut full = Matrix::zeros(n, b.len())?;
        if self.model.jac_b(x, b, &mut full.data).map_err(Error::Model)? {
            for (c, &k) in which.iter().enumerate() {
                g.col_mut(c).copy_from_slice(full.col(k));
            }
            return Ok(g.data.iter().all(|v| v.is_finite()).then_some((g, e)));
        }
        drop(full);
        let ones = vec![1.0; n];
        let column = |k: usize| -> Result<(f64, f64), Error> {
            let (lo, hi) = bounds.map_or((f64::NEG_INFINITY, f64::INFINITY), |w| w[k]);
            let c = Column { x, b, f0, w: &ones, k, lo, hi, apart: true };
            if c.room() < 20.0 * c.least() { Err(Error::NarrowBounds { parameter: k }) } else { Ok((lo, hi)) }
        };
        for (col, &k) in which.iter().enumerate() {
            let (lo, hi) = column(k)?;
            let (p, _) = self.search_step(&Column { x, b, f0, w: &ones, k, lo, hi, apart: true }, first_step(b[k]))?;
            for i in 0..n {
                let looks: Vec<Look> = p.iter().map(|p| Look { h: p.look.h, d: p.d[i].abs(), bend: p.rows[i].0, noise: p.rows[i].1 }).collect();
                let best = choose(&looks, &|a, z| (p[a].d[i] - p[z].d[i]).abs());
                let (d, error) = match best {
                    Some(b) if settled(&looks, &b, CAREFUL) => (p[b.at].d[i], b.error),
                    // a flat row may show something by other steps
                    Some(b) => (p[b.at].d[i], if b.regular && !looks[b.at].flat() { b.error } else { f64::INFINITY }),
                    None => (0.0, f64::INFINITY),
                };
                g.set(i, col, d);
                e.set(i, col, error);
            }
        }
        for (col, &k) in which.iter().enumerate() {
            let (lo, hi) = column(k)?;
            for i in 0..n {
                if fine(&g, i, col, e.get(i, col)) {
                    continue;
                }
                let one = Rows { data: x.row(i), n: 1, k: x.width() };
                let (p, best) = self.search_step(&Column { x: one, b, f0: &f0[i..=i], w: &ones[..1], k, lo, hi, apart: true }, first_step(b[k]))?;
                let Some(best) = best else { return Ok(None) };
                let flat = p[best.at].look.flat();
                g.set(i, col, if flat { 0.0 } else { p[best.at].d[0] });
                // a curvature that does not shrink with the step: a kink, where there is no derivative, or errors of the values
                e.set(i, col, if flat { 0.0 } else if best.regular { best.error } else { f64::INFINITY });
            }
        }
        Ok(Some((g, e)))
    }

    /// df/db for the parameters listed in `which`, into the columns of the result; `None` if it is not finite.
    /// `f0` holds the values at b, `w` the weights of the rows, `steps` the difference step of every parameter.
    #[allow(clippy::too_many_arguments)]
    pub fn jac_b(
        &mut self,
        x: Rows,
        b: &[f64],
        f0: &[f64],
        w: &[f64],
        which: &[usize],
        steps: &mut [Step],
        mode: Steps,
        bounds: Option<&[(f64, f64)]>,
    ) -> Result<Option<Matrix>, Error> {
        self.jacs += 1;
        (self.rough, self.grain) = (0.0, 0.0);
        self.errors.clear();
        self.errors.resize(which.len(), 0.0);
        let n = x.len();
        let mut j = Matrix::zeros(n, which.len())?;
        let mut full = Matrix::zeros(n, b.len())?;
        if self.model.jac_b(x, b, &mut full.data).map_err(Error::Model)? {
            for (c, &k) in which.iter().enumerate() {
                j.col_mut(c).copy_from_slice(full.col(k));
            }
            return Ok(j.data.iter().all(|v| v.is_finite()).then_some(j));
        }
        drop(full);
        for (col, &k) in which.iter().enumerate() {
            let (lo, hi) = bounds.map_or((f64::NEG_INFINITY, f64::INFINITY), |w| w[k]);
            let c = Column { x, b, f0, w, k, lo, hi, apart: false };
            if c.room() < 20.0 * c.least() {
                return Err(Error::NarrowBounds { parameter: k });
            }
            let old = steps[k];
            if mode == Steps::Given || (mode == Steps::Learn && old.h > 0.0) {
                if let Some(p) = self.probe(&c, old.h)? {
                    let q = &p.look;
                    let good = q.bend <= (10.0 * old.curved).max(1e-4) * q.change() + 10.0 * q.noise.max(old.grain) && q.change() >= (0.1 * old.signal).min(1e9) * q.noise;
                    if mode == Steps::Given || (good && old.signal > 0.0) {
                        j.col_mut(col).copy_from_slice(&p.d);
                        self.rough = self.rough.max(old.error);
                        self.errors[col] = old.error.max(q.single());
                        self.grain = self.grain.max(old.grain);
                        continue;
                    }
                } else if mode == Steps::Given {
                    return Ok(None);
                }
            }
            let first = if mode == Steps::Learn && old.h > 0.0 { old.h } else { first_step(b[k]) };
            let (p, Some(best)) = self.search_step(&c, first)? else { return Ok(None) };
            let q = &p[best.at].look;
            let error = if q.flat() { 0.0 } else { best.error / q.d };
            // values with fewer digits than doubles have: the factor keeps out what truncation errors look like
            let grain = if best.regular && !q.flat() && error < 0.1 && best.grain > 100.0 * q.noise { best.grain } else { 0.0 };
            self.rough = self.rough.max(error);
            self.errors[col] = error;
            self.grain = self.grain.max(grain);
            let change = q.change();
            steps[k] = Step { error, grain, h: q.h, signal: change / q.noise.max(f64::MIN_POSITIVE), curved: if change > 0.0 { q.bend / change } else { f64::INFINITY } };
            if !q.flat() {
                j.col_mut(col).copy_from_slice(&p[best.at].d);
            }
        }
        Ok(Some(j))
    }

    /// df/dx, all columns; `None` if it is not finite. `size[c]` is the natural size of column c; the derivative in
    /// entry e of x (by rows) need not be known better than `slack[e]`. Every entry has its own difference step. The
    /// estimated errors are left in `ex`; `careful` guards against values with few digits that agree by chance.
    pub fn jac_x(&mut self, x: Rows, b: &[f64], f0: &[f64], size: &[f64], slack: &[f64], careful: bool) -> Result<Option<Matrix>, Error> {
        let (n, k) = (x.len(), x.width());
        let mut j = Matrix::zeros(n, k)?;
        self.ex.clear();
        self.ex.resize(n * k, 0.0);
        if self.model.jac_x(x, b, &mut j.data).map_err(Error::Model)? {
            return Ok(j.data.iter().all(|v| v.is_finite()).then_some(j));
        }
        let careful = careful || self.hx.len() != n * k;
        if self.hx.len() != n * k {
            self.hx = (0..n * k).map(|e| STEP * x.data[e].abs().max(1e-2 * size[e % k])).collect();
        }
        for c in 0..k {
            let start: Vec<f64> = (0..n).map(|i| self.hx[i * k + c]).collect();
            // the steps tried for all rows, by falling h, and the best one of every row
            let mut p: Vec<Vec<RowProbe>> = vec![];
            let mut best: Vec<Option<(Choice, RowProbe)>> = vec![None; n];
            let mut good = vec![false; n];
            let judge = |p: &[Vec<RowProbe>], best: &mut [Option<(Choice, RowProbe)>], good: &mut [bool]| {
                let mut looks: Vec<Look> = vec![];
                let mut q: Vec<&RowProbe> = vec![];
                for i in 0..n {
                    if good[i] {
                        continue;
                    }
                    q.clear();
                    q.extend(p.iter().map(|l| &l[i]).filter(|l| l.d.is_finite()));
                    looks.clear();
                    looks.extend(q.iter().map(|q| Look { h: q.h, d: q.d.abs(), bend: q.bend, noise: q.noise }));
                    if let Some(b) = choose(&looks, &|a, z| (q[a].d - q[z].d).abs()) {
                        best[i] = Some((b, *q[b.at]));
                        let slack = slack[i * k + c];
                        // a careful search tries longer steps before it takes a derivative for 0
                        let enough = if careful { q.len() >= CAREFUL && !looks[b.at].flat() } else { q.len() >= 2 };
                        good[i] = slack == f64::INFINITY || enough && b.regular && b.error <= (ACCEPT * looks[b.at].d).max(slack);
                    }
                }
            };
            for level in 0..=16 {
                let h: Vec<f64> = start.iter().map(|h| h * 0.1f64.powi(level)).collect();
                p.push(self.probe_x(x, b, f0, c, &h)?);
                judge(&p, &mut best, &mut good);
                let z = &p[p.len() - 1];
                // finished where a shorter step can only lose more to rounding
                if (0..n).all(|i| good[i] || best[i].is_some_and(|(b, _)| p.len() >= CAREFUL && b.regular && z[i].noise / h[i] >= b.error)) {
                    break;
                }
            }
            for level in 1..=8 {
                if good.iter().all(|g| *g) {
                    break;
                }
                let h: Vec<f64> = start.iter().map(|h| h * 10f64.powi(level)).collect();
                p.insert(0, self.probe_x(x, b, f0, c, &h)?);
                judge(&p, &mut best, &mut good);
            }
            for i in 0..n {
                let Some((b, q)) = &best[i] else { return Ok(None) };
                j.set(i, c, q.d);
                self.hx[i * k + c] = q.h;
                self.ex[i * k + c] = b.error;
            }
        }
        Ok(Some(j))
    }

    /// Differences in column c of x with a step for every row; a derivative that cannot be had is NaN.
    fn probe_x(&mut self, x: Rows, b: &[f64], f0: &[f64], c: usize, h: &[f64]) -> Result<Vec<RowProbe>, Error> {
        let (n, k) = (x.len(), x.width());
        let mut out = vec![RowProbe { h: 0.0, d: f64::NAN, bend: 0.0, noise: 0.0 }; n];
        let (mut xp, mut xq) = (x.data.to_vec(), x.data.to_vec());
        let (mut fp, mut fq) = (vec![0.0; n], vec![0.0; n]);
        for kind in 0..3 {
            for i in 0..n {
                let v = x.row(i)[c];
                let (p, q) = points(v, h[i].max(4.0 * f64::EPSILON * v.abs()), f64::NEG_INFINITY, f64::INFINITY)[kind];
                xp[i * k + c] = p;
                xq[i * k + c] = q;
            }
            self.eval(Rows { data: &xp, n, k }, b, &mut fp)?;
            self.eval(Rows { data: &xq, n, k }, b, &mut fq)?;
            for i in 0..n {
                let (v, z) = (x.row(i)[c], f0[i]);
                let (s, t) = (xp[i * k + c] - v, xq[i * k + c] - v);
                let d = slope(s, t, z, fp[i], fq[i]);
                if !out[i].d.is_finite() && fp[i].is_finite() && fq[i].is_finite() && d.is_finite() {
                    let h = s.abs();
                    let noise = f64::EPSILON * z.abs().max(fp[i].abs()).max(fq[i].abs()).max((v * d).abs());
                    out[i] = RowProbe { h, d, bend: bend(s, t, z, fp[i], fq[i], h).abs(), noise };
                }
            }
            if out.iter().all(|o| o.d.is_finite()) {
                break;
            }
        }
        Ok(out)
    }
}

/// The step tried first for a parameter with this value.
pub(crate) fn first_step(v: f64) -> f64 {
    STEP * if v == 0.0 { 1.0 } else { v.abs() }
}

/// The step for a parameter whose natural size the caller gave.
pub(crate) fn typical_step(v: f64, typical: f64) -> Step {
    Step { h: STEP * v.abs().max(1e-2 * typical), ..Step::default() }
}

/// `Probe` for one row.
#[derive(Clone, Copy)]
struct RowProbe {
    h: f64,
    d: f64,
    bend: f64,
    noise: f64,
}

#[cfg(test)]
mod tests {
    use super::*;

    /// (h, d, bend, noise) by falling h.
    fn judged(v: &[(f64, f64, f64, f64)]) -> Vec<Choice> {
        let looks: Vec<Look> = v.iter().map(|&(h, d, bend, noise)| Look { h, d, bend, noise }).collect();
        judge(&looks, &|i, j| (v[i].1 - v[j].1).abs())
    }
    fn near(a: f64, b: f64) {
        assert!((a - b).abs() <= 1e-9 * b.abs(), "{a} is not {b}");
    }

    #[test]
    fn errors_of_a_step_by_hand() {
        // values with errors of about 5e-6: |2.05 - 2| * 1e-4 is more than |2.001 - 2| * 1e-3 and the rounding errors
        let c = judged(&[(1e-2, 2.0, 1e-5, 1e-9), (1e-3, 2.001, 1e-7, 1e-9), (1e-4, 2.05, 1e-9, 1e-9)]);
        assert_eq!(c.len(), 2);
        near(c[0].grain, 5e-6);
        near(c[0].error, 0.001 + 5e-6 / 1e-2);
        near(c[1].grain, 0.049 * 1e-4);
        near(c[1].error, 0.049 + 0.049 * 1e-4 / 1e-3);
        assert!(c[0].regular && c[0].straight);
        // where nothing else is seen, the rounding errors remain
        near(judged(&[(1e-2, 2.0, 0.0, 1e-9), (1e-3, 2.0, 0.0, 1e-9)])[0].error, 1e-7);
    }

    #[test]
    fn values_in_jumps_by_hand() {
        // the least change seen is 2 * 0.1 * 3: jumps of up to half of it; the step 0.01 shows nothing and confirms nothing
        let c = judged(&[(1.0, 2.9, 0.0, 0.0), (0.1, 3.0, 0.0, 0.0), (0.01, 0.0, 0.0, 0.0)]);
        near(c[0].grain, 0.3);
        near(c[0].error, 0.1 + 0.3);
        assert!(c[0].regular && !c[1].regular);
    }

    #[test]
    fn a_longer_step_that_disagrees() {
        let c = judged(&[(1.0, 2.0, 0.0, 0.0), (0.1, 2.0001, 0.0, 0.0), (0.01, 5.0, 0.0, 0.0), (0.001, 5.01, 0.0, 0.0)]);
        near(c[2].error, 3.0);
        // but not if it saw curvature
        near(judged(&[(1.0, 2.0, 1.0, 0.0), (0.1, 2.0001, 0.01, 0.0), (0.01, 5.0, 0.0, 0.0), (0.001, 5.01, 0.0, 0.0)])[2].error, 0.01 + 1e-5 / 0.01);
    }

    #[test]
    fn the_errors_of_the_values_are_measured() {
        // 40 rows of exp(-b x): nothing beyond rounding errors in full precision, about 1e-8 sqrt(40) when rounded to 1e-8
        let x: Vec<f64> = (0..40).map(|i| 0.1 * i as f64).collect();
        for d in [0.0, 1e-8] {
            let m = PointModel::new(move |x, b| {
                let v = (-b[0] * x[0]).exp();
                if d > 0.0 { (v / d).round() * d } else { v }
            });
            let rows = Rows::new(&x, 40, 1).unwrap();
            let mut ev = Evaluator::new(&m, &crate::never);
            let mut f = vec![0.0; 40];
            assert!(ev.eval(rows, &[0.7], &mut f).unwrap());
            let mut steps = [Step::default()];
            let j = ev.jac_b(rows, &[0.7], &f, &[1.0; 40], &[0], &mut steps, Steps::Search, None).unwrap().unwrap();
            for i in 0..40 {
                let want = -x[i] * (-0.7 * x[i]).exp();
                assert!((j.get(i, 0) - want).abs() < 3e-5);
            }
            if d == 0.0 {
                assert_eq!(steps[0].grain, 0.0);
            } else {
                assert!(steps[0].grain > 1e-9 && steps[0].grain < 1e-6, "{}", steps[0].grain);
            }
        }
    }
}
