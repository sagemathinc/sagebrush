//! Barycentric Lagrange and Hermite interpolation (engine/algo-chebyshev-barycentric), for lib/_packs/chebyshev_barycentric.py.

use algohost::*;
use int_barycentric::{Error, Form, Hermite, Lagrange, Nodes, Scalar, C64};

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::Allocation | Error::MemoryLimit { .. } => MEMORY,
        Error::EqualNodes { .. } => own(0),
        Error::NotFinite { .. } => own(1),
        Error::TooLarge => own(2),
        _ => HOST,
    }
}

/// Memory is what `need` said, which the heap is held to: no second limit.
const ALL: u64 = u64::MAX;
const UNIT: f64 = f64::EPSILON / 2.0;

/// Real numbers, or complex ones as pairs of them.
trait Number: Scalar {
    const WIDTH: usize;
    fn read(from: Vec<f64>) -> Vec<Self>;
    fn write(self, out: &mut Vec<f64>);
}

impl Number for f64 {
    const WIDTH: usize = 1;
    fn read(from: Vec<f64>) -> Vec<f64> {
        from
    }
    fn write(self, out: &mut Vec<f64>) {
        out.push(self);
    }
}

impl Number for C64 {
    const WIDTH: usize = 2;
    fn read(from: Vec<f64>) -> Vec<C64> {
        from.chunks_exact(2).map(|z| C64::new(z[0], z[1])).collect()
    }
    fn write(self, out: &mut Vec<f64>) {
        out.extend([self.re, self.im]);
    }
}

/// The bytes of a number and of one with its exponent apart (`Big`: two binary64 numbers for each part, and an i64).
fn sizes(complex: f64) -> (f64, f64) {
    (8.0 * (1.0 + complex), 16.0 * (1.0 + complex) + 8.0)
}

fn whole(m: Vec<u32>) -> Vec<usize> {
    m.into_iter().map(|s| s as usize).collect()
}

/// What of the interpolant doesn't depend on the data, to be kept for the next kernel.  Arrays: the nodes; their
/// multiplicities (uint32), or None if all are 1; None, or, if all are 1, what this kernel gave for the first of the nodes, to which
/// the others are added.  Numbers: 1 for complex nodes (pairs of numbers), their number, that of the data rows, the largest multiplicity.
/// Result: for each node prod_k (x_j - x_k) as two numbers (complex: four) and an exponent of 2; with multiplicities also the
/// weights in the same form and their magnitudes.
pub const WEIGHTS: Kernel = Kernel {
    name: "barycentric-weights",
    what: "Polynomial interpolation",
    // t and b as in `sizes`.  Of a node: itself (t), in Nodes x, m and flat (3 t), e (8) and prod (b), the result (b), its
    // multiplicity and first row (16).  Of a row, with multiplicities: a value 0, twice (2 t), and it over i! (b), its weight (b) and magnitude (16),
    // both in the result (b + 16).  Of a row of the node with most: a series (b + 16)
    need: |x, _| {
        let &[complex, n, rows, most] = x else { return Need::default() };
        let (t, b) = sizes(complex);
        let result = b * n + if most > 1.0 { (b + 16.0) * rows } else { 0.0 };
        let hermite = if most > 1.0 { (2.0 * t + 3.0 * b + 32.0) * rows + (b + 16.0) * most } else { 0.0 };
        Need { work: (4.0 * t + 2.0 * b + 24.0) * n + hermite + 1024.0, largest: result, results: result }
    },
    run: |call| {
        let [complex, ..] = call.numbers::<4>()?;
        if complex != 0.0 { weights::<C64>(call) } else { weights::<f64>(call) }
    },
};

fn weights<T: Number>(call: &mut Call) -> Result<(), i32> {
    let x = T::read(call.f64s(0)?);
    let (multiplicities, first) = (call.u32s_or_none(1)?, call.f64s_or_none(2)?);
    let saved = match multiplicities {
        Some(m) => {
            let m = whole(m);
            let zeros = vec![T::default(); m.iter().sum()];
            Hermite::new(&x, &m, &zeros, 1, ALL, &mut stop).and_then(|p| p.save(ALL, &mut stop))
        }
        None => Nodes::restore(&x, &first.unwrap_or_default(), ALL, &mut stop).and_then(|p| p.save(ALL, &mut stop)),
    };
    call.give_f64s(saved.map_err(code)?)
}

/// How many points are done at once: the bounds and lower derivatives of so many are held.  At least one, so that what is made anew
/// for each piece is less than its points' own work.
fn piece(order: f64, columns: f64) -> f64 {
    (65536.0 / ((order + 1.0) * columns)).floor().clamp(1.0, 256.0)
}

/// The derivatives from order `first` to `last` of the interpolants.  Arrays: the nodes and multiplicities as above; what the other
/// kernel gave for them; the data, a row of `columns` numbers for each data row; the points.  Numbers: 1 for complex numbers in all
/// arrays; 1 if the weights are nevertheless those of real nodes; the nodes, the data rows, the largest multiplicity, the columns, the
/// points, first, last.  Results: a block for each point, in it a row for each order; and, if
/// digits are lost somewhere (a bound above 2^-40 of its value), the error bound of each value in the same order, else nothing.
///
/// Values (first = last = 0) of plain data are taken from the second barycentric form where its error bound is at most 64 units of 2^-53
/// of the value (its error is far less as a rule, and most points stay with the quick form), else from double-double arithmetic,
/// which everything else is computed in.  For these no bounds are given.
pub const VALUES: Kernel = Kernel {
    name: "barycentric",
    what: "Polynomial interpolation",
    // t and b as in `sizes`, g = b + 16 for a number with its magnitude.
    // Of a node: itself (t), Nodes (3 t + 8 + b), multiplicity and first row (16), in derivatives its weight and magnitude (g) and
    // difference (g), in evaluate a quotient (t + 8), and prod made complex (b).
    // Of a row: weight and magnitude (g), and these made complex (g).
    // Of a value: given (t), in the interpolant (t), over i! (b), the products with the weights in both ways (2 g).
    // Of a point: itself (t) and its number if it is done again (8); its results, and a bound (8) for each.
    // Of a piece's point: itself (t) and a lower bound of the Lebesgue function (8), and for each order and column a value and
    // bound (t + 8), twice, since the second form's are there first.
    // Of an order: four series (4 g), and for each column two values and bounds (2 t + 16).
    // Of a row of the node with most: two series (2 g)
    need: |x, _| {
        let &[complex, _, n, rows, most, columns, points, first, last] = x else { return Need::default() };
        let (t, b) = sizes(complex);
        let (g, orders, at_once) = (b + 16.0, last + 1.0, piece(last, columns).min(points));
        let results = (t + 8.0) * points * columns * (last - first + 1.0);
        Need {
            work: (5.0 * t + 4.0 * b + 64.0) * n
                + 2.0 * g * rows
                + (2.0 * t + b + 2.0 * g) * rows * columns
                + (t + 8.0) * points
                + results
                + at_once * (t + 8.0) * (1.0 + 2.0 * orders * columns)
                + orders * (4.0 * g + (2.0 * t + 16.0) * columns)
                + 2.0 * g * most
                + 1024.0,
            largest: results.max(g * rows * columns).max((b + g) * n.max(rows)).max(g * orders).max((t + 8.0) * at_once * orders * columns),
            results,
        }
    },
    run: |call| {
        let [complex, ..] = call.numbers::<9>()?;
        if complex != 0.0 { values::<C64>(call) } else { values::<f64>(call) }
    },
};

/// Numbers with exponents apart, and then magnitudes, of real numbers as those of complex ones.
fn widened(saved: Vec<f64>, bigs: usize) -> Vec<f64> {
    let (big, sizes) = saved.split_at((3 * bigs).min(saved.len()));
    let mut out = Vec::with_capacity(5 * bigs + sizes.len());
    big.chunks_exact(3).for_each(|w| out.extend([w[0], w[1], 0.0, 0.0, w[2]]));
    out.extend_from_slice(sizes);
    out
}

fn values<T: Number>(call: &mut Call) -> Result<(), i32> {
    let [complex, real_nodes, _, rows, _, columns, count, first, last] = call.numbers()?;
    let x = T::read(call.f64s(0)?);
    let multiplicities = call.u32s_or_none(1)?.map(whole);
    let mut saved = call.f64s(2)?;
    if complex != 0.0 && real_nodes != 0.0 {
        saved = widened(saved, x.len() + if multiplicities.is_some() { rows as usize } else { 0 });
    }
    let (data, points) = (T::read(call.f64s(3)?), T::read(call.f64s(4)?));
    let (columns, first, last) = (columns as usize, first as usize, last as usize);
    if columns == 0 || first > last || points.len() != count as usize {
        return Err(HOST);
    }
    let mut lost = false;
    let at_once = piece(last as f64, columns as f64) as usize;
    let each = (last - first + 1) * columns;
    let mut out: Vec<f64> = Vec::new();
    out.try_reserve_exact(points.len() * each * T::WIDTH).map_err(|_| MEMORY)?;
    let mut bounds: Vec<f64> = Vec::new();
    // (what derivatives give, from the first order on)
    let mut keep = |d: int_barycentric::Derivatives<T>, out: &mut Vec<f64>, bounds: &mut Vec<f64>| {
        let block = (last + 1) * columns;
        for (v, b) in d.values.chunks_exact(block).zip(d.bounds.chunks_exact(block)) {
            let (v, b) = (&v[first * columns..], &b[first * columns..]);
            v.iter().for_each(|v| v.write(out));
            bounds.extend_from_slice(b);
            lost |= !v.iter().zip(b).all(|(v, b)| *b <= 8192.0 * UNIT * v.big());
        }
    };
    if let Some(m) = multiplicities {
        let p = Hermite::restore(&x, &m, &data, columns, &saved, ALL, &mut stop).map_err(code)?;
        drop((x, saved, data));
        bounds.try_reserve_exact(points.len() * each).map_err(|_| MEMORY)?;
        for some in points.chunks(at_once) {
            keep(p.derivatives(some, last, ALL, &mut stop).map_err(code)?, &mut out, &mut bounds);
        }
    } else {
        let nodes = Nodes::restore(&x, &saved, ALL, &mut stop).map_err(code)?;
        let p = Lagrange::new(nodes, &data, columns, ALL, &mut stop).map_err(code)?;
        drop((x, saved, data));
        if last > 0 {
            bounds.try_reserve_exact(points.len() * each).map_err(|_| MEMORY)?;
            for some in points.chunks(at_once) {
                keep(p.derivatives(some, last, ALL, &mut stop).map_err(code)?, &mut out, &mut bounds);
            }
        } else {
            let mut again = Vec::new();
            again.try_reserve_exact(points.len()).map_err(|_| MEMORY)?;
            for (k, some) in points.chunks(at_once).enumerate() {
                let r = p.evaluate(some, Form::Second, ALL, &mut stop).map_err(code)?;
                r.values.iter().for_each(|v| v.write(&mut out));
                for (i, (v, b)) in r.values.chunks_exact(columns).zip(r.bounds.chunks_exact(columns)).enumerate() {
                    // (written so that a bound or value that isn't a number counts as bad)
                    if !v.iter().zip(b).all(|(v, b)| *b <= 64.0 * UNIT * v.big()) {
                        again.push(k * at_once + i);
                    }
                }
            }
            for some in again.chunks(at_once) {
                let at: Vec<T> = some.iter().map(|i| points[*i]).collect();
                let r = p.derivatives(&at, 0, ALL, &mut stop).map_err(code)?;
                for (i, (v, b)) in some.iter().zip(r.values.chunks_exact(columns).zip(r.bounds.chunks_exact(columns))) {
                    for (c, (v, b)) in v.iter().zip(b).enumerate() {
                        let place = &mut out[(i * columns + c) * T::WIDTH..][..T::WIDTH];
                        if b.is_finite() || !place.iter().all(|v| v.is_finite()) {
                            let mut now = Vec::with_capacity(T::WIDTH);
                            v.write(&mut now);
                            place.copy_from_slice(&now);
                        }
                    }
                }
            }
        }
    }
    call.give(Array::F64(out), &[points.len(), last - first + 1, columns * T::WIDTH])?;
    if !lost {
        return call.give_f64s(Vec::new());
    }
    call.give(Array::F64(bounds), &[points.len(), last - first + 1, columns])
}
