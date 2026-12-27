//! Method names of pandas and MATLAB (SPEC.md, section 3).

use crate::{Copying, Direction, Duplicates, End, FillError, Rules, Tie};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Method {
    Copy(Copying),
    Linear,
}

/// What a method name stands for; the caller then sets limit, direction, area and max_gap in `rules`.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Plan {
    pub method: Method,
    /// use the caller's index; otherwise `Index::Position`
    pub by_index: bool,
    pub rules: Rules,
}

fn plan(method: Method, by_index: bool, below: End, above: End, duplicates: Duplicates) -> Plan {
    Plan { method, by_index, rules: Rules { below, above, duplicates, ..Rules::interpolate() } }
}

/// pandas `interpolate(method)`, and pad, ffill, bfill, backfill.
pub fn pandas_method(name: &str) -> Result<Plan, FillError> {
    use {Duplicates::*, End::*};
    Ok(match name {
        "linear" => plan(Method::Linear, false, Hold, Hold, Last),
        "index" | "values" | "time" => plan(Method::Linear, true, Hold, Hold, Last),
        "slinear" => plan(Method::Linear, true, Leave, Leave, RefuseIfMissing),
        "nearest" => plan(Method::Copy(Copying::Nearest(Tie::Lower)), true, Leave, Leave, First),
        "zero" => plan(Method::Copy(Copying::Previous), true, Leave, Leave, RefuseIfMissing),
        "pad" | "ffill" => Plan { method: Method::Copy(Copying::Previous), by_index: false, rules: Rules::ffill() },
        "bfill" | "backfill" => Plan { method: Method::Copy(Copying::Next), by_index: false, rules: Rules::bfill() },
        "quadratic" | "cubic" | "barycentric" | "polynomial" | "krogh" | "piecewise_polynomial" | "spline" | "pchip" | "akima" | "cubicspline" | "from_derivatives" => {
            return Err(FillError::OtherPack(name.to_string()))
        }
        _ => return Err(FillError::UnknownMethod),
    })
}

/// MATLAB `fillmissing(A, method)` with `EndValues` "extrap"; `tie` is for "nearest".
pub fn matlab_method(name: &str, tie: Tie) -> Result<Plan, FillError> {
    use End::*;
    let mut p = match name {
        "previous" => plan(Method::Copy(Copying::Previous), true, Leave, Hold, Duplicates::Refuse),
        "next" => plan(Method::Copy(Copying::Next), true, Hold, Leave, Duplicates::Refuse),
        "nearest" => plan(Method::Copy(Copying::Nearest(tie)), true, Hold, Hold, Duplicates::Refuse),
        "linear" => plan(Method::Linear, true, Extrapolate, Extrapolate, Duplicates::Refuse),
        "spline" | "pchip" | "makima" | "constant" | "movmean" | "movmedian" | "mean" | "median" | "mode" | "knn" => return Err(FillError::OtherPack(name.to_string())),
        _ => return Err(FillError::UnknownMethod),
    };
    p.rules.direction = Direction::Both;
    Ok(p)
}
