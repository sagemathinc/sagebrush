//! Optimal transport (engine/algo-convex-transport), for lib/_packs/convex_transport.py.

use algohost::*;
use sagebrush_opt_transport as ot;
use sagebrush_opt_transport::Cancel;

fn code(e: ot::Error) -> i32 {
    use ot::Error::*;
    match e {
        Cancelled => STOPPED,
        // (the Python file asks again, with `full`)
        Room => own(0),
        Shape => own(1),
        Empty => own(2),
        NotFinite => own(3),
        Negative => own(4),
        ZeroMass => own(5),
        Unbalanced => own(6),
        TooLarge => own(7),
        Overflow => own(8),
        NotPsd | BadParameter(_) => HOST,
    }
}

/// Stop, and whether the call has the memory of the rare cases.
fn hook(full: f64) -> Cancel<'static> {
    let c = Cancel::new(&stop);
    if full != 0.0 { c } else { c.lean() }
}

/// What the exact solver takes for n rows and m columns beside the costs, in bytes.
///
/// By line (n + m = s of them): the masses 16 and their perturbed copies 16, the numbers of the lines in use 12 (a list
/// that doubles), the start's four arrays 60, its cells 32; the tree 60, its sorted cells 12 + 64, its stack 12, the
/// potentials 16 more when they are split; then the flows 32, the duals 16 and the entries 48 (a list that doubles).  Not
/// all at the same time, but 480 is more than all together.  In a full call the integers may have 272 bytes in place of 16:
/// the potentials, the split and those of the lines without weight, 3 * 256 more, and a first solution of 48 is kept.
///
/// By cell, in a full call only: the costs capped twice (claims 4 and 5 of SPEC.md), those of the lines in use, and a
/// scaled copy of each of the last two: 5 numbers.
fn exact(n: f64, m: f64, full: f64) -> f64 {
    let s = n + m + 2.0;
    480.0 * s + if full != 0.0 { 816.0 * s + 40.0 * n * m } else { 0.0 }
}

/// The largest array of that.
fn exact_largest(n: f64, m: f64, full: f64) -> f64 {
    let s = n + m + 2.0;
    if full != 0.0 { (8.0 * n * m).max(272.0 * s) } else { 64.0 * s }
}

/// What sorting `s` numbers takes beside the list and its copy: the library's own buffer for one run of 2^15 (`sorted` in
/// the crate), at most 32 bytes a number.
fn run(s: f64) -> f64 {
    32.0 * s.min(32768.0) + 4096.0
}

/// Two measures on the line.  Arrays: points, weights or None, points, weights or None.  Number: 0 for W_1, 1 for the energy
/// distance.  The weights of the two may have different sums.  Result: [the distance].
pub const LINE: Kernel = Kernel {
    name: "transport_line",
    what: "a distance of two samples",
    // a point: its mass 16, sorting 32, its place 4
    need: |_, len| {
        let &[n, _, m, _] = len else { return Need::default() };
        let s = n + m + 2.0;
        Need { work: 64.0 * s + run(s), largest: 16.0 * s, results: 8.0 }
    },
    run: |call| {
        let [energy] = call.numbers()?;
        let (x, a, y, b) = (call.f64s(0)?, call.f64s_or_none(1)?, call.f64s(2)?, call.f64s_or_none(3)?);
        let (a, b, stop) = (a.as_deref(), b.as_deref(), Cancel::new(&stop));
        let distance = if a.is_some() || b.is_some() {
            ot::distance_by_shares(&x, a, &y, b, energy != 0.0, stop)
        } else if energy != 0.0 {
            ot::energy_distance(&x, a, &y, b, stop).map(|r| r.distance)
        } else {
            ot::wasserstein_1d(&x, a, &y, b, 1.0, stop).map(|r| r.distance)
        };
        call.give_f64s(vec![distance.map_err(code)?])
    },
};

/// W_1 between two sets of points.  Arrays: the points, in rows, and their weights: x, y, a, b.  Numbers: 1 for a full call
/// (error 0 asks for one), the dimension.  Result: [the distance].
pub const POINTS: Kernel = Kernel {
    name: "transport_points",
    what: "optimal transport between points",
    // the solver's, and the costs; in a full call those at the largest distance's size too, made from the distances; the plan 24 a
    // line, and 8 for the places as they are made
    need: |x, len| {
        let (&[full, _], &[_, _, n, m]) = (x, len) else { return Need::default() };
        let (s, costs) = (n + m + 2.0, 8.0 * n * m);
        Need {
            work: exact(n, m, full) + if full != 0.0 { 3.0 } else { 1.0 } * costs + 56.0 * s + 1024.0,
            largest: exact_largest(n, m, full).max(costs),
            results: 8.0,
        }
    },
    run: |call| {
        let [full, d] = call.numbers()?;
        let (x, y, a, b) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?, call.f64s(3)?);
        let r = ot::transport_points(&x, &y, d as usize, 1.0, &a, &b, hook(full)).map_err(code)?;
        call.give_f64s(vec![r.distance])
    },
};

/// Is the plan the only best one?  `owner[j]` is column j's row.  Another best plan differs from it by cycles row, column of
/// another row, that row ..., through cells without slack; so there is none if the graph of these cells has no cycle.
/// The duals are rounded: whatever is near 0 counts as 0, so `true` is certain and `false` may be too careful.
fn only_one(c: &[f64], owner: &[usize], u: &[f64], v: &[f64]) -> Result<bool, i32> {
    let (n, m) = (u.len(), v.len());
    let near = 1e-12 * c.iter().fold(0.0, |t: f64, x| t.max(x.abs()));
    // a walk in depth: the next column to look at, or m for a row that is done, and the rows of the walk
    let (mut at, mut seen, mut walk) = (vec![0; n], vec![false; n], Vec::with_capacity(n));
    let mut steps = 0;
    for root in 0..n {
        if !seen[root] {
            seen[root] = true;
            walk.push(root);
        }
        while let Some(&i) = walk.last() {
            steps += 1;
            if steps % 64 == 0 && stop() {
                return Err(STOPPED);
            }
            let row = &c[i * m..(i + 1) * m];
            let next = (at[i]..m).find(|&j| row[j] - u[i] - v[j] <= near && owner[j] != i && at[owner[j]] < m);
            match next {
                None => {
                    at[i] = m;
                    walk.pop();
                }
                Some(j) => {
                    let k = owner[j];
                    // (seen and not done: it is on the walk)
                    if seen[k] {
                        return Ok(false);
                    }
                    at[i] = j;
                    seen[k] = true;
                    walk.push(k);
                }
            }
        }
    }
    Ok(true)
}

/// The best assignment.  Array: the costs, n rows and m >= n columns, and if m > n one more row of zeros.  Numbers: 1 for a full
/// call, n, m.  Results: each column's row (n for none), [1 if no other assignment is as good].
pub const ASSIGNMENT: Kernel = Kernel {
    name: "transport_assignment",
    what: "an assignment",
    // the solver's; the plan 32 a line; the weights 8, each column's row 8, the walk 9 a row
    need: |x, len| {
        let (&[full, n, m], [_]) = (x, len) else { return Need::default() };
        let s = n + m + 2.0;
        Need { work: exact(n + 1.0, m, full) + 40.0 * s + 1024.0, largest: exact_largest(n + 1.0, m, full), results: 4.0 * m + 8.0 }
    },
    run: |call| {
        let [full, n, m] = call.numbers()?;
        let (c, n, m) = (call.f64s(0)?, n as usize, m as usize);
        let mut a = vec![1.0; n];
        if m > n {
            a.push((m - n) as f64);
        }
        let p = ot::transport(&a, &vec![1.0; m], &c, hook(full)).map_err(code)?;
        let mut owner = vec![usize::MAX; m];
        for e in &p.entries {
            owner[e.j] = e.i;
        }
        if owner.contains(&usize::MAX) {
            return Err(HOST);
        }
        let one = only_one(&c, &owner, &p.u, &p.v)?;
        call.give_u32s(owner)?;
        call.give_f64s(vec![f64::from(u8::from(one))])
    },
};
