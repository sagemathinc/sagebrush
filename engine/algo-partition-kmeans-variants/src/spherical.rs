//! Spherical k-means: directions, compared by the cosine.
use crate::data::{distance, distance_short, largest, product, product_short, shape, size, Weights};
use crate::num::{add_row, by_piece, copy, exponent, filled, scaled, Meter, Sum, PIECE};
use crate::{Error, Points, Stop};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SphericalOptions {
    pub max_iter: u32,
    /// Stop when the squared moves of the centres add up to no more.
    pub tol: f64,
}

impl Default for SphericalOptions {
    fn default() -> Self {
        SphericalOptions { max_iter: 300, tol: 0.0 }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Spherical {
    pub labels: Vec<u32>,
    /// k rows of length 1.
    pub centers: Vec<f64>,
    /// The weighted sum of the cosines of the points with their centres.
    pub objective: f64,
    pub iterations: u32,
    pub stop: Stop,
}

/// Divides by the length; false for zero, and for a length of at most `bar` (the row is then of no more use). Each entry is right to about 3u, whatever the number of columns.
fn normalize(row: &mut [f64], bar: f64, meter: &mut Meter) -> Result<bool, Error> {
    let top = largest(row, meter)?;
    if top == 0.0 {
        return Ok(false);
    }
    let e = exponent(top);
    let mut s = Sum::default();
    for part in row.chunks_mut(1 << 16) {
        for x in part.iter_mut() {
            *x = scaled(*x, -e);
            s.add_product(*x, *x);
        }
        meter.add(4 * part.len())?;
    }
    // compared on the scale of the row: the square of a small length could underflow on the caller's
    let length = s.value().sqrt();
    if length <= scaled(bar, -e) {
        return Ok(false);
    }
    for part in row.chunks_mut(1 << 16) {
        part.iter_mut().for_each(|x| *x /= length);
        meter.add(part.len())?;
    }
    Ok(true)
}

/// Rows and start centres are divided by their lengths first. `cancel` returning true stops the work.
pub fn spherical(
    points: &Points,
    sample_weights: Option<&[f64]>,
    start: &[f64],
    k: usize,
    options: &SphericalOptions,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Spherical, Error> {
    shape(points, k)?;
    let (n, d) = (points.rows, points.columns);
    if options.max_iter == 0 || !(options.tol >= 0.0 && options.tol.is_finite()) {
        return Err(Error::BadOption);
    }
    if k.checked_mul(d) != Some(start.len()) || sample_weights.is_some_and(|w| w.len() != n) {
        return Err(Error::Shape);
    }
    size(points)?;
    let meter = &mut Meter::new(cancel)?;
    largest(points.values, meter)?;
    largest(start, meter)?;
    let w = Weights::new(sample_weights, None, 1.0, meter)?;
    let mut x = filled(0f64, points.values.len(), meter)?;
    copy(&mut x, points.values, meter)?;
    for (i, row) in x.chunks_exact_mut(d).enumerate() {
        if !normalize(row, 0.0, meter)? {
            return Err(Error::ZeroRow(i));
        }
    }
    let mut centers = filled(0f64, start.len(), meter)?;
    copy(&mut centers, start, meter)?;
    for (j, row) in centers.chunks_exact_mut(d).enumerate() {
        if !normalize(row, 0.0, meter)? {
            return Err(Error::ZeroCenter(j));
        }
    }

    let mut labels = filled(0u32, n, meter)?;
    let mut now = assign(&x, d, &w, &centers, &mut labels, meter)?;
    let mut iterations = 0;
    let stop = loop {
        iterations += 1;
        let mut fixed = true;
        let mut moved = Sum::default();
        let mut c = filled(0f64, d, meter)?;
        for j in 0..k {
            let old = &mut centers[j * d..(j + 1) * d];
            let sums = &now.sums[j * d..(j + 1) * d];
            by_piece(d, meter, |r| c[r.clone()].iter_mut().zip(&sums[r]).for_each(|(c, s)| *c = s.value()))?;
            meter.add(d)?;
            // Below this the sum may be nothing but the rounding of the rows, and the old centre stays.
            let bar = 2f64.powi(-46) * now.weights[j].value();
            if !normalize(&mut c, bar, meter)? {
                continue;
            }
            moved.add(distance(&c, old, meter)?);
            by_piece(d, meter, |r| {
                fixed &= old[r.clone()] == c[r.clone()];
                old[r.clone()].copy_from_slice(&c[r]);
            })?;
            meter.add(2 * d)?;
        }
        if fixed {
            break Stop::Fixed;
        }
        now = assign(&x, d, &w, &centers, &mut labels, meter)?;
        if moved.value() <= options.tol {
            break Stop::Tolerance;
        }
        if iterations == options.max_iter {
            break Stop::MaxIter;
        }
    };
    Ok(Spherical { labels, centers, objective: scaled(now.objective, w.shift), iterations, stop })
}

struct State {
    objective: f64,
    sums: Vec<Sum>,
    weights: Vec<Sum>,
}

/// For each point the smallest index with the least key, and the sums of the points of each centre. The key is 2 - 2 P, so that a row has an exact tie
/// between centres orthogonal to it; but D, the same number for unit vectors, where P is near 1: there P could not tell small angles apart.
fn assign(x: &[f64], d: usize, w: &Weights, centers: &[f64], labels: &mut [u32], meter: &mut Meter) -> Result<State, Error> {
    // (two loops, since the polls inside long rows would cost the short ones up to half as much time again)
    if d > PIECE { assign_rows::<true>(x, d, w, centers, labels, meter) } else { assign_rows::<false>(x, d, w, centers, labels, meter) }
}

fn assign_rows<const LONG: bool>(x: &[f64], d: usize, w: &Weights, centers: &[f64], labels: &mut [u32], meter: &mut Meter) -> Result<State, Error> {
    let k = centers.len() / d;
    let mut sums = filled(Sum::default(), k * d, meter)?;
    let mut weights = filled(Sum::default(), k, meter)?;
    let mut objective = Sum::default();
    for (i, (x, label)) in x.chunks_exact(d).zip(labels).enumerate() {
        let (mut best, mut least, mut most) = (0, f64::INFINITY, 0.0);
        for (j, c) in centers.chunks_exact(d).enumerate() {
            let t = if LONG { product(x, c, meter)? } else { product_short(x, c) };
            let key = if t <= 1.0 - 2f64.powi(-20) {
                2.0 - 2.0 * t
            } else if LONG {
                distance(x, c, meter)?
            } else {
                distance_short(x, c)
            };
            if key < least {
                (best, least, most) = (j, key, t);
            }
            meter.add(d)?;
        }
        *label = best as u32;
        let w = w.at(i);
        objective.add_product(w, most);
        weights[best].add(w);
        let to = &mut sums[best * d..(best + 1) * d];
        if LONG {
            add_row(to, x, w, meter)?;
        } else {
            to.iter_mut().zip(x).for_each(|(s, x)| s.add_product(*x, w));
        }
        meter.add(2 * d)?;
    }
    Ok(State { objective: objective.value(), sums, weights })
}
