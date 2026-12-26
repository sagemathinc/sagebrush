//! Greedy k-means++ from given uniform draws.
use crate::data::{check_size, shape, weights, Centers, Data};
use crate::num::{copy, filled, Meter, Sum, PIECE};
use crate::{Error, Points};

/// 2 + floor(ln k), the number of candidates for each further centre (2 for k = 0).
pub fn default_trials(k: usize) -> usize {
    2 + (k.max(1) as f64).ln() as usize
}

/// The rows chosen as centres. `first` and the (k - 1) * trials `draws` are uniform numbers in [0, 1).
pub fn plus_plus(
    points: &Points,
    sample_weights: Option<&[f64]>,
    k: usize,
    trials: usize,
    first: f64,
    draws: &[f64],
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Vec<usize>, Error> {
    let s = shape(points, k)?;
    if trials == 0 || (k - 1).checked_mul(trials) != Some(draws.len()) {
        return Err(Error::BadDraw);
    }
    if sample_weights.is_some_and(|w| w.len() != s.n) {
        return Err(Error::Shape);
    }
    check_size(&s)?;
    let meter = &mut Meter::new(cancel)?;
    for part in draws.chunks(1 << 16) {
        if part.iter().any(|u| !(0.0..1.0).contains(u)) {
            return Err(Error::BadDraw);
        }
        meter.add(part.len())?;
    }
    if !(0.0..1.0).contains(&first) {
        return Err(Error::BadDraw);
    }
    let data = Data::new(points, None, false, meter)?;
    let w = weights(sample_weights, s.n, meter)?;

    let mut out = filled(0usize, k, meter)?;
    let mut total = Sum::default();
    for i in 0..s.n {
        total.add(w.given(i));
        meter.add(1)?;
    }
    let target = first * total.value();
    let mut run = Sum::default();
    out[0] = s.n - 1;
    for i in 0..s.n {
        run.add(w.given(i));
        if run.value() > target {
            out[0] = i;
            break;
        }
        meter.add(1)?;
    }

    let mut near = filled(f64::INFINITY, s.n, meter)?; // least D to the rows chosen
    let mut potential = closer(&data, &w, out[0], &mut near, meter)?;
    let mut best = filled(0f64, s.n, meter)?;
    let mut trial = filled(0f64, s.n, meter)?;
    let mut picks: Vec<(f64, usize, usize)> = Vec::new(); // target, trial, row
    picks.try_reserve_exact(trials).map_err(|_| Error::OutOfMemory)?;
    let mut spare = filled((0f64, 0usize, 0usize), trials, meter)?;
    for (c, draws) in draws.chunks_exact(trials).enumerate() {
        picks.clear();
        picks.extend(draws.iter().enumerate().map(|(q, u)| (u * potential, q, s.n - 1)));
        sort(&mut picks, &mut spare, |a, b| a.0.total_cmp(&b.0).is_lt(), meter)?;
        let (mut run, mut next) = (Sum::default(), 0);
        for (i, d) in near.iter().enumerate() {
            run.add(w.given(i) * d);
            while next < trials && run.value() >= picks[next].0 {
                picks[next].2 = i;
                next += 1;
            }
            if next == trials {
                break;
            }
            meter.add(1)?;
        }
        // each candidate once, at its first draw: equal rows are neighbours, since the rows increase with the targets
        picks.dedup_by(|p, kept| p.2 == kept.2 && { kept.1 = kept.1.min(p.1); true });
        sort(&mut picks, &mut spare, |a, b| a.1 < b.1, meter)?;
        meter.add(8 * trials)?;
        let mut least: Option<f64> = None;
        for &(_, _, row) in &picks {
            copy(&mut trial, &near, meter)?;
            let p = closer(&data, &w, row, &mut trial, meter)?;
            if least.is_none_or(|l| p < l) {
                least = Some(p);
                out[c + 1] = row;
                std::mem::swap(&mut best, &mut trial);
            }
        }
        potential = least.unwrap_or(0.0);
        std::mem::swap(&mut near, &mut best);
    }
    Ok(out)
}

/// A merge sort, stable, that polls as it goes; `spare` is as long as `v` and is left in any order.
fn sort<T: Copy>(v: &mut [T], spare: &mut [T], less: impl Fn(&T, &T) -> bool, meter: &mut Meter) -> Result<(), Error> {
    let n = v.len();
    let mut width = 1;
    while width < n {
        for start in (0..n).step_by(2 * width) {
            let (middle, end) = ((start + width).min(n), (start + 2 * width).min(n));
            let (mut a, mut b) = (start, middle);
            for (k, to) in spare[start..end].iter_mut().enumerate() {
                if a < middle && (b == end || !less(&v[b], &v[a])) {
                    *to = v[a];
                    a += 1;
                } else {
                    *to = v[b];
                    b += 1;
                }
                if k % PIECE == PIECE - 1 {
                    meter.add(PIECE)?;
                }
            }
            meter.add(end - start)?;
        }
        v.copy_from_slice(&spare[..n]);
        width *= 2;
    }
    Ok(())
}

/// Lowers `near` to the distances to `row` where those are smaller; returns the potential.
fn closer(data: &Data, w: &crate::data::Weights, row: usize, near: &mut [f64], meter: &mut Meter) -> Result<f64, Error> {
    let mut x = filled(0f64, data.d, meter)?;
    match data.sparse {
        None => copy(&mut x, data.dense(row), meter)?,
        Some(at) => {
            let (f, v) = data.entries(row, at);
            f.iter().zip(v).for_each(|(f, v)| x[*f as usize] = *v);
        }
    }
    let c = Centers::new(x, data.d, data.sparse.is_some(), meter)?;
    let mut sum = Sum::default();
    for (i, d) in near.iter_mut().enumerate() {
        let (low, high) = data.between(i, &c, 0);
        if low < *d {
            *d = d.min(if low == high { low } else { data.distance(i, &c, 0) });
        }
        sum.add(w.given(i) * *d);
        meter.add(data.stored(i) + 1)?;
    }
    Ok(sum.value())
}

#[test]
fn sorts_as_the_library() {
    let special = [f64::NAN, -f64::NAN, f64::INFINITY, f64::NEG_INFINITY, 0.0, -0.0];
    let mut x = 1u64;
    for n in [0, 1, 2, 3, 7, 8, 9, 1000, 70_001, 140_000] {
        let mut v: Vec<(f64, usize)> = Vec::new();
        for i in 0..n {
            x = x.wrapping_mul(6364136223846793005).wrapping_add(1);
            let r = (x >> 40) as usize;
            v.push((if r % 5 == 0 { special[r % 6] } else { (r % (n / 2 + 1)) as f64 }, i));
        }
        let (mut want, mut spare) = (v.clone(), v.clone());
        want.sort_by(|a, b| a.0.total_cmp(&b.0));
        sort(&mut v, &mut spare, |a, b| a.0.total_cmp(&b.0).is_lt(), &mut Meter::new(&mut || false).unwrap()).unwrap();
        let bits = |v: &[(f64, usize)]| v.iter().map(|p| (p.0.to_bits(), p.1)).collect::<Vec<_>>();
        assert_eq!(bits(&v), bits(&want));
    }
}

/// Squares of these values overflow; they are scaled first, so a draw of 0 has a finite target.
#[test]
fn chooses_the_same_rows_of_huge_points() {
    let x: Vec<f64> = (0..40).map(|i| ((i * i * 7 + 3 * i) % 41) as f64 - 20.0).collect();
    let draws = [0.0, 0.3, 0.9, 0.5, 0.0, 0.99, 0.7, 0.2, 0.0];
    let rows = |scale: f64| {
        let x: Vec<f64> = x.iter().map(|x| x * scale).collect();
        plus_plus(&Points::Dense { values: crate::Values::F64(&x), rows: 20, columns: 2 }, None, 4, 3, 0.4, &draws, &mut || false).unwrap()
    };
    let want = rows(1.0);
    assert_eq!([rows(2f64.powi(515)), rows(2f64.powi(1019))], [want.clone(), want]);
}
