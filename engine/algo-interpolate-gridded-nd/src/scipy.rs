//! SciPy's conventions: `RegularGridInterpolator` and `interpn`.
use crate::{Cancel, Error, Grid, Interpolant, NanV, Order, Outside, Points, Step};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Method {
    Linear,
    Nearest,
    Slinear,
    /// Also interpn's 'splinef2d'.
    Cubic,
    Quintic,
    Pchip,
}

#[derive(Clone, Debug)]
pub struct RegularGrid {
    f: Interpolant,
    method: Method,
}

impl RegularGrid {
    /// values has shape (len(points[0]), ..., trailing), row-major.
    pub fn new(points: &[&[f64]], values: &[f64], trailing: usize, method: Method, cancel: Cancel) -> Result<RegularGrid, Error> {
        let (m, least, nan) = match method {
            Method::Linear => (crate::Method::Linear, 1, NanV::Propagate),
            Method::Nearest => (crate::Method::Step(Step::NearestDown), 1, NanV::Propagate),
            Method::Slinear => (crate::Method::Linear, 2, NanV::Error),
            Method::Cubic => (crate::Method::Spline, 4, NanV::Error),
            Method::Quintic => (crate::Method::Quintic, 6, NanV::Error),
            Method::Pchip => (crate::Method::Pchip, 4, NanV::Error),
        };
        if let Some(a) = points.iter().position(|x| x.len() < least) {
            return Err(Error::TooFew(a));
        }
        if method == Method::Slinear {
            if let Some(i) = values.iter().position(|v| v.is_infinite()) {
                return Err(Error::BadValue(i));
            }
        }
        let g = Grid::new(points, values, trailing, Order::C, cancel)?;
        Ok(RegularGrid { f: Interpolant::new(g, m, nan, cancel)?, method })
    }

    /// xi: rows of coordinates. `fill`: None extrapolates; not used if `bounds_error`. nu: `[]`, or one order for each axis.
    pub fn call(&self, xi: &[f64], bounds_error: bool, fill: Option<f64>, nu: &[usize], cancel: Cancel) -> Result<Vec<f64>, Error> {
        if !nu.is_empty() && !matches!(self.method, Method::Slinear | Method::Cubic | Method::Quintic) {
            return Err(Error::Method);
        }
        let o = match fill {
            _ if bounds_error => Outside::Error,
            Some(v) => Outside::Constant(v),
            None => Outside::Extrapolate,
        };
        self.f.eval(Points::Rows(xi), nu, &[o], cancel)
    }

    pub fn interpolant(&self) -> &Interpolant {
        &self.f
    }
}
