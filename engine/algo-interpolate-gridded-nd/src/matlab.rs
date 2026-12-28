//! MATLAB's conventions: column-major data, `interp2`, `interp3`, `interpn`, `griddedInterpolant`.
use crate::{equally_spaced, Cancel, Error, Grid, Interpolant, NanV, Order, Outside, Points, Step, MAX_LEN};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Method {
    Linear,
    Nearest,
    /// 1-D only.
    Next,
    /// 1-D only.
    Previous,
    /// 1-D only.
    Pchip,
    /// Cubic convolution, or `Spline` if an axis isn't equally spaced.
    Cubic,
    Makima,
    Spline,
}

#[derive(Clone, Copy, Debug)]
pub enum Queries<'a> {
    /// One slice for each argument Xq1, Xq2, ...: points.
    Points(&'a [&'a [f64]]),
    /// Grid vectors (vectors of mixed orientation, or a cell array).
    Grid(&'a [&'a [f64]]),
}

/// griddedInterpolant's ExtrapolationMethod.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Extrapolation {
    None,
    By(Method),
}

/// The values, and whether 'cubic' became 'spline' (MATLAB warns).
#[derive(Clone, Debug, PartialEq)]
pub struct Values {
    pub v: Vec<f64>,
    pub switched: bool,
}

fn choose(axes: &[&[f64]], method: Method) -> Result<(crate::Method, bool), Error> {
    let (m, least, line) = match method {
        Method::Linear => (crate::Method::Linear, 2, false),
        Method::Nearest => (crate::Method::Step(Step::Nearest), 2, false),
        Method::Next => (crate::Method::Step(Step::Next), 2, true),
        Method::Previous => (crate::Method::Step(Step::Previous), 2, true),
        Method::Pchip => (crate::Method::Pchip, 4, true),
        Method::Cubic => (crate::Method::Convolution, 3, false),
        Method::Makima => (crate::Method::Makima, 2, false),
        Method::Spline => (crate::Method::Spline, 2, false),
    };
    if line && axes.len() > 1 {
        return Err(Error::Method);
    }
    if let Some(a) = axes.iter().position(|x| x.len() < least) {
        return Err(Error::TooFew(a));
    }
    let switched = method == Method::Cubic && !axes.iter().all(|x| equally_spaced(x));
    Ok((if switched { crate::Method::Spline } else { m }, switched))
}

fn build(axes: &[&[f64]], v: &[f64], sets: usize, method: Method, cancel: Cancel) -> Result<(Interpolant, bool), Error> {
    if v.len() > MAX_LEN || axes.iter().any(|x| x.len() > MAX_LEN) {
        return Err(Error::TooLarge);
    }
    let (m, switched) = choose(axes, method)?;
    Ok((Interpolant::new(Grid::new(axes, v, sets, Order::F, cancel)?, m, NanV::Propagate, cancel)?, switched))
}

fn ask(f: &Interpolant, q: Queries, o: Outside, cancel: Cancel) -> Result<Vec<f64>, Error> {
    match q {
        Queries::Points(c) => f.eval(Points::Columns(c), &[], &[o], cancel),
        Queries::Grid(x) => f.eval_grid(x, &[], &[o], cancel),
    }
}

/// interpn(X1, ..., Xn, V, Xq1, ..., Xqn, method, extrapval): grid vectors, V column-major with `sets` data sets.
pub fn interpn(axes: &[&[f64]], v: &[f64], sets: usize, q: Queries, method: Method, extrapval: Option<f64>, cancel: Cancel) -> Result<Values, Error> {
    let (f, switched) = build(axes, v, sets, method, cancel)?;
    let o = match (extrapval, method) {
        (Some(v), _) => Outside::Constant(v),
        (None, Method::Spline | Method::Makima) => Outside::Extrapolate,
        _ => Outside::Nan,
    };
    Ok(Values { v: ask(&f, q, o, cancel)?, switched })
}

/// interp2(X, Y, V, Xq, Yq, ...): V is length(y) by length(x). A grid of queries gives length(yq) by length(xq).
#[allow(clippy::too_many_arguments)]
pub fn interp2(x: &[f64], y: &[f64], v: &[f64], xq: &[f64], yq: &[f64], grid: bool, method: Method, extrapval: Option<f64>, cancel: Cancel) -> Result<Values, Error> {
    let q = [yq, xq];
    interpn(&[y, x], v, 1, if grid { Queries::Grid(&q) } else { Queries::Points(&q) }, method, extrapval, cancel)
}

/// interp3(X, Y, Z, V, Xq, Yq, Zq, ...): V is length(y) by length(x) by length(z); p = [x, y, z], q = [xq, yq, zq].
pub fn interp3(p: [&[f64]; 3], v: &[f64], q: [&[f64]; 3], grid: bool, method: Method, extrapval: Option<f64>, cancel: Cancel) -> Result<Values, Error> {
    let q = [q[1], q[0], q[2]];
    interpn(&[p[1], p[0], p[2]], v, 1, if grid { Queries::Grid(&q) } else { Queries::Points(&q) }, method, extrapval, cancel)
}

/// The query axis of interpn(V, k) for n points: 1 + j/2^k.
pub fn refine(n: usize, k: u32) -> Result<Vec<f64>, Error> {
    if n == 0 {
        return Ok(Vec::new());
    }
    if n == 1 {
        return Ok(vec![1.0]);
    }
    let m = 1usize.checked_shl(k).filter(|&m| m <= MAX_LEN).ok_or(Error::TooLarge)?;
    let len = (n - 1).checked_mul(m).filter(|&l| l < MAX_LEN).ok_or(Error::TooLarge)?;
    Ok((0..=len).map(|j| 1.0 + j as f64 / m as f64).collect())
}

#[derive(Clone, Debug)]
pub struct GriddedInterpolant {
    f: Interpolant,
    /// Answers outside, if it isn't f itself or NaN.
    other: Option<Interpolant>,
    outside: Outside,
    switched: bool,
}

impl GriddedInterpolant {
    /// `extrap` None: by the method itself.
    pub fn new(axes: &[&[f64]], v: &[f64], sets: usize, method: Method, extrap: Option<Extrapolation>, cancel: Cancel) -> Result<GriddedInterpolant, Error> {
        let (f, mut switched) = build(axes, v, sets, method, cancel)?;
        let (outside, other) = match extrap {
            Some(Extrapolation::None) => (Outside::Nan, None),
            Some(Extrapolation::By(m)) if m != method => {
                let (g, s) = build(axes, v, sets, m, cancel)?;
                switched |= s;
                (Outside::Nan, Some(g))
            }
            _ => (Outside::Extrapolate, None),
        };
        Ok(GriddedInterpolant { f, other, outside, switched })
    }

    /// 'cubic' became 'spline', in either method.
    pub fn switched(&self) -> bool {
        self.switched
    }

    pub fn call(&self, q: Queries, cancel: Cancel) -> Result<Vec<f64>, Error> {
        let mut v = ask(&self.f, q, self.outside, cancel)?;
        let Some(g) = &self.other else { return Ok(v) };
        let (Queries::Points(c) | Queries::Grid(c)) = q;
        let ax = self.f.grid();
        let out: Vec<Vec<bool>> = c.iter().enumerate().map(|(a, c)| {
            let x = ax.axis(a).unwrap_or(&[0.0]);
            c.iter().map(|&q| q < x[0] || q > x[x.len() - 1]).collect()
        }).collect();
        if !out.iter().any(|o| o.contains(&true)) || v.is_empty() {
            return Ok(v);
        }
        let w = ask(g, q, Outside::Extrapolate, cancel)?;
        let nq = v.len() / ax.trailing();
        let grid = matches!(q, Queries::Grid(_));
        for (i, (v, w)) in v.iter_mut().zip(&w).enumerate() {
            if i % crate::CHUNK == 0 {
                crate::poll(cancel)?;
            }
            // (the first index runs fastest)
            let mut j = i % nq;
            let hit = out.iter().any(|o| {
                let k = if grid { j % o.len() } else { j };
                if grid {
                    j /= o.len();
                }
                o[k]
            });
            if hit {
                *v = *w;
            }
        }
        Ok(v)
    }
}
