//! The iteration around the E-step: M-step, empty clusters, stopping.
use crate::data::{check_size, distance, shape, weights, Centers, Data, Weights};
use crate::elkan::Bounds;
use crate::num::{copy, equal, filled, scaled, Meter, Sum, PIECE};
use crate::{lloyd, Algorithm, Error, Fit, Options, Points, Stop, MAX_TABLE};

/// Runs k-means from the k centres in `init` (row by row). `cancel` returning true stops the work.
pub fn kmeans(
    points: &Points,
    sample_weights: Option<&[f64]>,
    init: &[f64],
    k: usize,
    options: &Options,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Fit, Error> {
    let s = shape(points, k)?;
    if options.max_iter == 0 || !(options.tol >= 0.0 && options.tol.is_finite()) {
        return Err(Error::BadOption);
    }
    if k.checked_mul(s.d) != Some(init.len()) || sample_weights.is_some_and(|w| w.len() != s.n) {
        return Err(Error::Shape);
    }
    check_size(&s)?;
    let elkan = options.algorithm == Algorithm::Elkan;
    if init.len() > MAX_TABLE || elkan && k as u128 * s.n as u128 > MAX_TABLE as u128 {
        return Err(Error::TooLarge);
    }
    let meter = &mut Meter::new(cancel)?;
    let mut start = filled(0f64, init.len(), meter)?;
    copy(&mut start, init, meter)?;
    let data = Data::new(points, Some(&mut start), options.center_columns, meter)?;
    let w = weights(sample_weights, s.n, meter)?;
    let limit = if options.tol == 0.0 { 0.0 } else { options.tol * data.mean_variance(meter)? };

    let sparse = data.sparse.is_some();
    let mut centers = Centers::new(start, s.d, sparse, meter)?;
    let mut bounds = if elkan { Some(Bounds::new(&data, k, meter)?) } else { None };
    let mut labels = filled(0u32, s.n, meter)?;
    let mut before = filled(0u32, s.n, meter)?;
    let mut iterations = 0;
    let mut stop = Stop::MaxIter;
    while iterations < options.max_iter {
        iterations += 1;
        assign(&data, &centers, bounds.as_mut(), &mut labels, meter)?;
        let new = means(&data, &w, &centers, &labels, meter)?;
        let same = iterations > 1 && equal(&labels, &before, meter)?;
        let mut moved = filled(0f64, k, meter)?;
        let mut fixed = true;
        for ((m, a), b) in moved.iter_mut().zip(new.chunks_exact(s.d)).zip(centers.v.chunks_exact(s.d)) {
            *m = distance(a, b);
            fixed &= a == b;
            meter.add(s.d)?;
        }
        centers = Centers::new(new, s.d, sparse, meter)?;
        if same && (fixed || options.stop_on_equal_labels) {
            stop = Stop::Labels;
            break;
        }
        if let Some(b) = bounds.as_mut() {
            b.moved(&moved, &labels, meter)?;
        }
        if moved.iter().sum::<f64>() <= limit {
            stop = Stop::Tolerance;
            break;
        }
        copy(&mut before, &labels, meter)?;
    }
    if stop != Stop::Labels {
        assign(&data, &centers, bounds.as_mut(), &mut labels, meter)?;
    }
    let mut sum = Sum::default();
    for (i, a) in labels.iter().enumerate() {
        sum.add(w.at(i) * data.distance(i, &centers, *a as usize));
        meter.add(data.distance_work(i))?;
    }
    let mut out = centers.v;
    for row in out.chunks_exact_mut(s.d) {
        for (f, x) in row.iter_mut().enumerate() {
            let m = data.offset.as_ref().map_or(0.0, |m| m[f]);
            // a mean is never beyond the largest value, though rounding may take it to 2^1024
            *x = scaled(*x + m, data.shift).clamp(-f64::MAX, f64::MAX);
        }
        meter.add(s.d)?;
    }
    Ok(Fit { labels, inertia: scaled(sum.value() * w.unit, 2 * data.shift + w.shift), centers: out, iterations, stop })
}

fn assign(data: &Data, c: &Centers, bounds: Option<&mut Bounds>, labels: &mut [u32], meter: &mut Meter) -> Result<(), Error> {
    match bounds {
        Some(b) => b.assign(data, c, labels, meter),
        None => lloyd::assign(data, c, labels, meter),
    }
}

struct Sums {
    /// k rows of sums of w x
    x: Vec<Sum>,
    w: Vec<Sum>,
}

fn sums(data: &Data, w: &Weights, k: usize, labels: &[u32], meter: &mut Meter) -> Result<Sums, Error> {
    let d = data.d;
    let mut x = filled(Sum::default(), k * d, meter)?;
    let mut total = filled(Sum::default(), k, meter)?;
    for (i, a) in labels.iter().enumerate() {
        let a = *a as usize;
        let row = &mut x[a * d..(a + 1) * d];
        let wi = w.at(i);
        total[a].add(wi);
        match (data.sparse, w.w.is_some()) {
            (None, false) => row.iter_mut().zip(data.dense(i)).for_each(|(s, x)| s.add(*x)),
            (None, true) => row.iter_mut().zip(data.dense(i)).for_each(|(s, x)| s.add_product(*x, wi)),
            (Some(at), weighted) => {
                let (f, v) = data.entries(i, at);
                for (f, x) in f.iter().zip(v) {
                    if weighted {
                        row[*f as usize].add_product(*x, wi);
                    } else {
                        row[*f as usize].add(*x);
                    }
                }
            }
        }
        meter.add(data.stored(i) + 1)?;
    }
    Ok(Sums { x, w: total })
}

/// The new centres; `old` are those the labels were made with.
fn means(data: &Data, w: &Weights, old: &Centers, labels: &[u32], meter: &mut Meter) -> Result<Vec<f64>, Error> {
    let (k, d) = (old.k, old.d);
    let mut s = sums(data, w, k, labels, meter)?;
    if s.w.iter().any(|w| w.value() == 0.0) {
        let mut empty = Vec::new();
        empty.try_reserve_exact(k).map_err(|_| Error::OutOfMemory)?;
        empty.extend((0..k).filter(|j| s.w[*j].value() == 0.0));
        let far = farthest(data, old, labels, empty.len(), meter)?;
        if !far.is_empty() {
            let mut moved = filled(0u32, labels.len(), meter)?;
            copy(&mut moved, labels, meter)?;
            for (j, i) in empty.iter().zip(far) {
                moved[i as usize] = *j as u32;
            }
            (s.x, s.w) = (Vec::new(), Vec::new()); // not both sets of sums at a time
            s = sums(data, w, k, &moved, meter)?;
        }
    }
    let heaviest = (0..k).fold(0, |m, j| if s.w[j].value() > s.w[m].value() { j } else { m });
    let mut out = filled(0f64, k * d, meter)?;
    for (j, row) in out.chunks_exact_mut(d).enumerate() {
        let from = if s.w[j].value() > 0.0 { j } else { heaviest };
        for (o, x) in row.iter_mut().zip(&s.x[from * d..]) {
            *o = x.over(s.w[from]);
        }
        meter.add(d)?;
    }
    Ok(out)
}

/// The `count` points farthest from their centres, farthest first, equal ones by index; none if all are at distance 0.
fn farthest(data: &Data, c: &Centers, labels: &[u32], count: usize, meter: &mut Meter) -> Result<Vec<u32>, Error> {
    let mut span = filled((0f64, 0f64), data.n, meter)?;
    for (i, s) in span.iter_mut().enumerate() {
        *s = data.between(i, c, labels[i] as usize);
        meter.add(data.stored(i) + 1)?;
    }
    // `count` points are at least this far, so nearer ones are not needed
    let mut low = filled(0f64, data.n, meter)?;
    for (l, s) in low.chunks_mut(PIECE).zip(span.chunks(PIECE)) {
        l.iter_mut().zip(s).for_each(|(l, s)| *l = s.0);
        meter.add(l.len())?;
    }
    let (_, bar, _) = low.select_nth_unstable_by(count - 1, |a, b| b.total_cmp(a));
    let bar = *bar;
    drop(low);
    meter.add(data.n)?;
    let order = |a: &(f64, u32), b: &(f64, u32)| b.0.total_cmp(&a.0).then(a.1.cmp(&b.1));
    // Any number of points can be equally far, so whenever 2 `count` have come together only the first `count` are kept.
    let room = count.saturating_mul(2).min(data.n);
    let mut far: Vec<(f64, u32)> = Vec::new();
    far.try_reserve_exact(room).map_err(|_| Error::OutOfMemory)?;
    for (i, s) in span.iter().enumerate().filter(|(_, s)| s.1 >= bar) {
        if far.len() == room {
            far.select_nth_unstable_by(count - 1, order);
            far.truncate(count);
            meter.add(room)?;
        }
        let exact = if s.0 == s.1 { s.0 } else { data.distance(i, c, labels[i] as usize) };
        far.push((exact, i as u32));
        meter.add(data.stored(i) + 64)?;
    }
    if far.len() > count {
        far.select_nth_unstable_by(count - 1, order);
        far.truncate(count);
    }
    far.sort_unstable_by(order);
    if far.first().is_none_or(|f| f.0 == 0.0) {
        return Ok(Vec::new());
    }
    let mut out = filled(0u32, far.len(), meter)?;
    out.iter_mut().zip(&far).for_each(|(o, f)| *o = f.1);
    Ok(out)
}
