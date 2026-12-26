//! Jacobian and Hessian (SPEC.md, section 2).

use crate::float::{exponent, pow2, ulp};
use crate::line::{lost, one, Apart, Direction, Estimate, Line, Options, Status};
use crate::Error;
use std::cell::Cell;
use std::rc::Rc;

/// Row-major results with an error estimate and a status each.
#[derive(Clone, Debug, PartialEq)]
pub struct Matrix {
    pub rows: usize,
    pub cols: usize,
    pub value: Vec<f64>,
    pub error: Vec<f64>,
    pub status: Vec<Status>,
    /// evaluations of f
    pub nfev: usize,
}
impl Matrix {
    fn new(rows: usize, cols: usize) -> Matrix {
        let n = rows * cols;
        Matrix { rows, cols, value: vec![f64::NAN; n], error: vec![f64::INFINITY; n], status: vec![Status::NonFinite; n], nfev: 0 }
    }
    fn set(&mut self, i: usize, j: usize, e: &Estimate) {
        let at = i * self.cols + j;
        (self.value[at], self.error[at], self.status[at]) = (e.value, e.error, e.status);
    }
}

fn check<E>(x: &[f64], bounds: Option<&[(f64, f64)]>, o: &Options) -> Result<Vec<(f64, f64)>, Error<E>> {
    o.check()?;
    if x.iter().any(|v| !v.is_finite()) {
        return Err(Error::NotFinite);
    }
    let b: Vec<(f64, f64)> = match bounds {
        Some(b) if b.len() == x.len() => b.to_vec(),
        Some(_) => return Err(Error::Bounds),
        None => vec![(o.lower, o.upper); x.len()],
    };
    if b.iter().zip(x).any(|(b, x)| !(b.0 < b.1 && b.0 <= *x && *x <= b.1)) {
        return Err(Error::Bounds);
    }
    Ok(b)
}

/// The n x m matrix of df_i/dx_j. `f(x, out)` fills `out[0..n]`. `bounds`: (lower, upper) per variable; None: those of `opts` for all.
pub fn jacobian<E>(f: &mut dyn FnMut(&[f64], &mut [f64]) -> Result<(), E>, x: &[f64], n: usize, bounds: Option<&[(f64, f64)]>, opts: &Options, cancel: &dyn Fn() -> bool) -> Result<Matrix, Error<E>> {
    let m = x.len();
    if !crate::fits(n, m, 8) {
        return Err(Error::Size);
    }
    let bounds = check(x, bounds, opts)?;
    let mut out = Matrix::new(n, m);
    if n == 0 || m == 0 {
        return Ok(out);
    }
    if cancel() {
        return Err(Error::Cancelled);
    }
    let mut at = x.to_vec();
    let mut f0 = vec![f64::NAN; n];
    f(&at, &mut f0).map_err(Error::Callback)?;
    let mut nfev = 1usize;
    for j in 0..m {
        let o = Options { lower: bounds[j].0, upper: bounds[j].1, ..*opts };
        let mut eval = |t: f64, v: &mut [f64], g: &mut [f64]| -> Result<bool, Error<E>> {
            if t == 0.0 {
                v.copy_from_slice(&f0);
            } else {
                let y = x[j] + t;
                if !y.is_finite() || y < o.lower || y > o.upper {
                    return Ok(false);
                }
                at[j] = y;
                v.fill(f64::NAN);
                let r = f(&at, v);
                at[j] = x[j];
                r.map_err(Error::Callback)?;
                nfev += 1;
            }
            g.fill(0.0);
            g.iter_mut().zip(v.iter()).for_each(|(g, v)| *g = v.abs());
            Ok(true)
        };
        for (i, e) in Line::at(x[j], n, 1, &o).run(&mut eval, &o, cancel)?.iter().enumerate() {
            out.set(i, j, e);
        }
    }
    out.nfev = nfev;
    Ok(out)
}

/// The m x m matrix of second derivatives, exactly symmetric.
pub fn hessian<E>(f: &mut dyn FnMut(&[f64]) -> Result<f64, E>, x: &[f64], bounds: Option<&[(f64, f64)]>, opts: &Options, cancel: &dyn Fn() -> bool) -> Result<Matrix, Error<E>> {
    let m = x.len();
    if !crate::fits(m, m, 8) {
        return Err(Error::Size);
    }
    let bounds = check(x, bounds, opts)?;
    let mut out = Matrix::new(m, m);
    if m == 0 {
        return Ok(out);
    }
    if cancel() {
        return Err(Error::Cancelled);
    }
    let f0 = f(x).map_err(Error::Callback)?;
    let mut nfev = 1usize;
    if !f0.is_finite() {
        out.nfev = nfev;
        return Ok(out);
    }
    let mut at = x.to_vec();
    for j in 0..m {
        let o = Options { lower: bounds[j].0, upper: bounds[j].1, ..*opts };
        let mut g = |y: f64| -> Result<f64, E> {
            if y == x[j] {
                return Ok(f0);
            }
            at[j] = y;
            let r = f(&at);
            at[j] = x[j];
            nfev += 1;
            r
        };
        let r = one(&mut g, x[j], 2, &o, cancel)?;
        out.set(j, j, &r);
    }
    // the unit of each variable, as an exponent of 2
    let unit: Vec<i32> = x.iter().map(|v| exponent(opts.scale.unwrap_or(v.abs().max(1.0)))).collect();
    for i in 0..m {
        for j in 0..i {
            let pair = [i, j];
            let s = pair.map(|a| pow2(unit[a]));
            // room on the narrower side, and on the wider one, in these units
            let near = pair.map(|a| (x[a] - bounds[a].0).min(bounds[a].1 - x[a]) / pow2(unit[a]));
            let far = pair.map(|a| (x[a] - bounds[a].0).max(bounds[a].1 - x[a]) / pow2(unit[a]));
            let inward = pair.map(|a| if bounds[a].1 - x[a] >= x[a] - bounds[a].0 { 1.0 } else { -1.0 });
            let room = near[0].min(near[1]);
            let corner = room < 1.0 / 16.0;
            let room = if corner { far[0].min(far[1]) } else { room };
            let low = pair.iter().map(|a| exponent(ulp(x[*a])) - unit[*a]).max().unwrap_or(0);
            let small = pair.iter().filter(|a| x[**a] != 0.0).map(|a| exponent(x[*a]) - unit[*a]).min().unwrap_or(0);
            // (jumps are looked for up to the first step that no `scale` would give, in these units)
            let reach = pair.map(|a| exponent(x[a].abs().max(1.0)) - unit[a]).into_iter().min().unwrap_or(0).clamp(0, 1023);
            let mut line = Line { n: 1, k: 2, left: if corner { 0.0 } else { room }, right: room, apart: None, top: 0, usual: 0, reach, bottom: (low + 10).max(-1000), delta: pow2((small.min(0) - 40).max(low + 2).max(-1070)), size: pair.iter().fold(0.0f64, |a, b| a.max(x[*b].abs() / pow2(unit[*b]))), small: (small < 0).then_some(small) };
            // Jumps are looked for on the wider side by itself, and on the narrower one: for that the differences at two corners of a square, which are linear in t too, won't do; those at four are used on either side.
            let wide = [near[0].min(near[1]), far[0].min(far[1])];
            let alone = Rc::new(Cell::new(false));
            if corner || wide[1] > 1.01 * room {
                line.apart = Some(Apart { room: wide, form: (!corner).then(|| alone.clone()) });
            }
            let by: f64 = if corner { 2.0 * inward[0] * inward[1] } else { 4.0 };
            let o = Options { direction: if corner { Direction::Forward } else { Direction::Auto }, atol: opts.atol * by.abs() * s[0] * s[1], ..*opts };
            let mut value = |p: f64, q: f64| -> Result<Option<f64>, Error<E>> {
                let y = [x[i] + p * s[0], x[j] + q * s[1]];
                if (0..2).any(|c| !y[c].is_finite() || y[c] < bounds[pair[c]].0 || y[c] > bounds[pair[c]].1) {
                    return Ok(None);
                }
                (at[i], at[j]) = (y[0], y[1]);
                let r = f(&at);
                (at[i], at[j]) = (x[i], x[j]);
                nfev += 1;
                r.map(Some).map_err(Error::Callback)
            };
            let mut eval = |t: f64, v: &mut [f64], g: &mut [f64]| -> Result<bool, Error<E>> {
                if t == 0.0 {
                    (v[0], g[0], g[1]) = (0.0, 2.0 * f0.abs(), 0.0);
                    return Ok(true);
                }
                let (four, twice) = (corner || alone.get(), if corner { 1.0 } else { 2.0 * inward[0] * inward[1] });
                let parts = if four {
                    let (p, q) = (t * inward[0], t * inward[1]);
                    [value(p, q)?, value(p, 0.0)?, value(0.0, q)?]
                } else {
                    [value(t, t)?, value(t, -t)?, Some(0.0)]
                };
                let [Some(a), Some(b), Some(c)] = parts else { return Ok(false) };
                v[0] = if four { twice * ((a - b) - (c - f0)) } else { a - b };
                g[0] = if four { twice.abs() * (a.abs() + b.abs() + c.abs() + f0.abs()) } else { a.abs() + b.abs() };
                // The slope of f, of which psi has nothing: with p, q the changes of f with either variable, |p| + |q| is the larger of |p + q| and |p - q|.
                // (Two values that may be off, or four)
                g[1] = if four { ((a - f0).abs().max((b - f0).abs()) + (c - f0).abs()) / t.abs() * 2.0 } else { (a - f0).abs().max((b - f0).abs()) / t.abs() * 2.0 };
                Ok(true)
            };
            let mut r = line.run(&mut eval, &o, cancel)?[0];
            // (in two steps: the product of the units may overflow)
            r.value = r.value / by / s[0] / s[1];
            r.error = r.error / by.abs() / s[0] / s[1] + lost(r.value);
            if r.status == Status::Converged && r.error > opts.atol + opts.rtol * r.value.abs() {
                r.status = Status::NoiseLimit;
            }
            out.set(i, j, &r);
            out.set(j, i, &r);
        }
    }
    out.nfev = nfev;
    Ok(out)
}
