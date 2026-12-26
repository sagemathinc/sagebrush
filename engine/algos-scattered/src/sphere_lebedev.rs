//! Quadrature on the unit sphere (engine/algo-scattered-sphere-lebedev), for lib/_packs/scattered_sphere_lebedev.py.

use algohost::*;
use quad_sphere_lebedev::{lebedev_rule, Error, Rule};

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::Memory => MEMORY,
        Error::Degree(_) => own(0),
        Error::Empty => own(1),
        Error::TooLarge => own(2),
    }
}

/// What a rule of `points` needs: its four columns, and the first three again in one array.
fn columns(points: f64) -> Need {
    Need { work: 56.0 * points, largest: 24.0 * points, results: 32.0 * points }
}

/// Results: the points, a row for each coordinate, and the weights.
fn give(call: &mut Call, r: Rule) -> Result<(), i32> {
    let Rule { x, y, z, w, .. } = r;
    let n = w.len();
    let mut points = Vec::new();
    points.try_reserve_exact(3 * n).map_err(|_| MEMORY)?;
    for column in [x, y, z] {
        points.extend_from_slice(&column);
    }
    call.give(Array::F64(points), &[3, n])?;
    call.give_f64s(w)
}

/// Lebedev's rule.  Number: its degree.
pub const LEBEDEV: Kernel = Kernel {
    name: "sphere-lebedev",
    what: "Lebedev's rule",
    // (the largest has 5810 points)
    need: |_, _| columns(5810.0),
    run: |call| {
        let [degree] = call.numbers()?;
        let r = lebedev_rule(degree as i64, &mut stop).map_err(code)?;
        give(call, r)
    },
};
