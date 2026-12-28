//! The step methods as indices: no value is touched, so any data type can use them.
use crate::axis::{modes, place, Place};
use crate::eval::{refuse, Queries};
use crate::{poll, Cancel, Error, Grid, Order, Outside, Points, CHUNK, MAX_AXES};
use pwcubic::Step;

/// No value: NaN.
pub(crate) const NONE: usize = usize::MAX;
/// Outside, filled by axis a: FILL - a.
pub(crate) const FILL: usize = usize::MAX - 1;
/// No such point (Next past the end): NaN, unless another axis fills or is NaN. Smaller numbers are indices.
pub(crate) const GONE: usize = FILL - MAX_AXES;

/// For each coordinate the point of x (increasing) that it takes. Outside: as extrapolated.
pub(crate) fn on_axis(x: &[f64], q: &[f64], how: Step, cancel: Cancel) -> Result<Vec<Option<usize>>, Error> {
    if let [p] = x {
        return Ok(q.iter().map(|q| match how {
            Step::Next if q > p => None,
            Step::Previous if q < p => None,
            _ => Some(0),
        }).collect());
    }
    pwcubic::step_index(x, q, how, pwcubic::Outside::Extrapolate, cancel).map_err(|e| crate::interpolant::from_cubic(e, 0))
}

/// The row-major index of the grid point for each query, or NONE, GONE, or FILL - axis.
pub(crate) fn find(x: &[Vec<f64>], q: &Queries, nq: usize, how: Step, o: &[Outside], cancel: Cancel) -> Result<Vec<usize>, Error> {
    let mut at = vec![0usize; nq];
    let mut c = Vec::new();
    for (a, x) in x.iter().enumerate() {
        let (lo, hi) = (x[0], x[x.len() - 1]);
        // (step_index reads all of x at each call)
        let block = CHUNK.max(x.len());
        for (b, at) in at.chunks_mut(block).enumerate() {
            poll(cancel)?;
            c.clear();
            q.coordinate(a, b * block, b * block + at.len(), &mut c);
            for (c, at) in c.iter_mut().zip(at.iter_mut()) {
                match place(*c, lo, hi, o[a], true) {
                    Place::At(q, _) => *c = q,
                    Place::Nan | Place::Refused => (*c, *at) = (lo, NONE),
                    Place::Fill(_) => {
                        *c = lo;
                        if *at <= GONE {
                            *at = FILL - a;
                        }
                    }
                }
            }
            for (i, at) in on_axis(x, &c, how, cancel)?.into_iter().zip(at.iter_mut()) {
                if *at < GONE {
                    *at = i.map_or(GONE, |i| *at * x.len() + i);
                }
            }
        }
    }
    Ok(at)
}

/// For each query the index into the data (given in `order`, no trailing values) of the value that the step method takes.
/// None: a NaN coordinate, or outside, or no such point. The mode `Constant` gives None too.
pub fn step_indices(axes: &[&[f64]], points: Points, how: Step, outside: &[Outside], order: Order, cancel: Cancel) -> Result<Vec<Option<usize>>, Error> {
    // (no data are needed: the indices must fit, no more)
    let g = Grid::frame(axes, 1, order, isize::MAX as usize, cancel)?;
    let d = axes.len();
    let o = modes(outside, d)?;
    let nq = points.count(d)?;
    let q = Queries::Points(points, d);
    refuse(&g.x, &q, nq, &o, cancel)?;
    let at = find(&g.x, &q, nq, how, &o, cancel)?;
    let (step, start) = g.steps();
    let mut out = Vec::with_capacity(nq);
    for c in at.chunks((CHUNK / d).max(1)) {
        poll(cancel)?;
        out.extend(c.iter().map(|&i| {
            if i >= GONE {
                return None;
            }
            let mut i = i;
            let mut at = start as isize;
            for (x, s) in g.x.iter().zip(&step).rev() {
                at += (i % x.len()) as isize * s;
                i /= x.len();
            }
            Some(at as usize)
        }));
    }
    Ok(out)
}
