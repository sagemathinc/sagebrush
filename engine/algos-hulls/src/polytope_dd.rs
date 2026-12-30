//! Exact intersections of half-spaces (engine/algo-hulls-polytope-dd), for lib/_packs/hulls_polytope_dd.py.
//!
//! How large the cones on the way become can't be told from the input, so the caller names a budget in bytes, the first of
//! a call's numbers, and `need` admits that.  A call that doesn't fit into it ends in order, with what it had to have as
//! its one result, and the caller asks again with more, until the host has no room for it.

use algohost::*;
use polytope_dd::{from_h, rational_from_f64, BigInt, Error, HInput, Limits, Polyhedron, RowStatus, Sign, Q};
use std::cell::Cell;
use std::collections::HashMap;

/// Why a call ends early: a code for the host, or the bytes it had to have.
enum End {
    Code(i32),
    Short(f64),
}
type Res<T> = Result<T, End>;

impl From<i32> for End {
    fn from(code: i32) -> End {
        End::Code(code)
    }
}

fn end(e: Error) -> End {
    match e {
        Error::Cancelled => End::Code(STOPPED),
        Error::TooMuchMemory { bytes } => End::Short(bytes as f64),
        // (these two limits are made from the budget)
        Error::TooManyRays { count } | Error::TooManyFaces { count } | Error::TooManySimplices { count } => End::Short(count as f64),
        Error::NotFinite => End::Code(own(0)),
        _ => End::Code(HOST),
    }
}

/// `limits` of the pack counts its main arrays one at a time.  At once there are at most, in units of that limit: while a
/// row goes in, the cone before (1), the new rays (1, and 1 for a list that grows), the finished list (1), the sets of both,
/// one of them turned, the negative ones apart, each list grown by doubling (3); afterwards the cone (1), its sets twice
/// (1), the facets, the generators, both again as the output's fractions (5); numbers a third longer than the estimate.
const AT_ONCE: f64 = 12.0;

struct Budget {
    left: f64,
    work: Cell<usize>,
}

impl Budget {
    fn limits(&self) -> Limits {
        Limits { max_bytes: (self.left / AT_ONCE) as usize, ..Limits::default() }
    }
    /// Take `bytes` for something that stays.
    fn take(&mut self, bytes: f64) -> Res<()> {
        if bytes > self.left {
            return Err(End::Short(bytes));
        }
        self.left -= bytes;
        Ok(())
    }
    /// Count work that comes now, and ask for Stop when there was enough of it.
    fn tick(&self, units: usize) -> Res<()> {
        self.work.set(self.work.get() + units);
        if self.work.get() > 1 << 20 {
            self.work.set(0);
            if stop() {
                return Err(End::Code(STOPPED));
            }
        }
        Ok(())
    }
}

/// Run a call; one that ran out of its budget gives [1, the bytes it had to have] alone.
fn answer(call: &mut Call, f: impl FnOnce(&mut Call, &mut Budget) -> Res<()>) -> Result<(), i32> {
    let budget = *call.numbers.first().ok_or(HOST)?;
    match f(call, &mut Budget { left: budget, work: Cell::new(0) }) {
        Ok(()) => Ok(()),
        Err(End::Code(c)) => Err(c),
        Err(End::Short(b)) => call.give_f64s(vec![1.0, b]),
    }
}

/// Beside the budget: `count` input numbers of `wide` bytes at most as fractions (two integers of 12 bytes, each with a block
/// of its own if it is long, a third too large), 200 bytes a row for its places, statuses and lists (`candidates` too), and the vector that is
/// being computed, with numbers of up to d (d + 1) times the input's length.
fn need(x: &[f64], count: f64, given: f64) -> Need {
    let &[budget, d, wide, ..] = x else { return Need::default() };
    let rows = (count / d).ceil() + 1.0;
    let work = budget + given + count * (64.0 + 3.0 * wide) + 200.0 * rows + 16.0 * wide * (d + 1.0).powi(3) + 65536.0;
    Need { work, largest: work / 2.0, results: budget / 4.0 }
}

/// The results are a quarter of the budget at most, as `need` says.
fn results(b: &Budget, call: &Call, bytes: f64) -> Res<()> {
    if bytes > call.numbers[0] / 4.0 || bytes > b.left {
        return Err(End::Short(4.0 * bytes));
    }
    Ok(())
}

fn give_whole(call: &mut Call, v: Vec<u32>) -> Result<(), i32> {
    let n = v.len();
    call.give(Array::U32(v), &[n])
}

fn fractions(x: &[f64], d: usize, b: &Budget) -> Res<Vec<Vec<Q>>> {
    let row = |r: &[f64]| {
        b.tick(64 * d)?;
        r.iter().map(|&v| rational_from_f64(v).map_err(end)).collect::<Res<Vec<Q>>>()
    };
    x.chunks_exact(d).map(row).collect()
}

/// n as m 2^e with 1 <= |m| < 2, rounded to nearest (ties to even; `sticky`: a bit more than n); (0, 0) for 0.
fn split(n: &BigInt, sticky: bool) -> (f64, i64) {
    let (sign, bytes) = n.to_bytes_le();
    let bytes = &bytes[..bytes.iter().rposition(|&b| b != 0).map_or(0, |i| i + 1)];
    if bytes.is_empty() {
        return (0.0, 0);
    }
    // (the leading bits, more than twice a double's, and the last of them set if there is anything below)
    let low = bytes.len().saturating_sub(15);
    let mut top = bytes[low..].iter().rev().fold(0u128, |t, &b| t << 8 | b as u128) << 1;
    if sticky || bytes[..low].iter().any(|&b| b != 0) {
        top |= 1;
    }
    let m = top as f64;
    let e = (m.to_bits() >> 52) as i64 - 1023;
    let m = f64::from_bits(m.to_bits() & ((1 << 52) - 1) | 1023 << 52);
    (if sign == Sign::Minus { -m } else { m }, e + 8 * low as i64 - 1)
}

/// m 2^e for 1 <= |m| < 2 or m = 0; below the normal numbers it is rounded, there alone twice.
fn scale(m: f64, e: i64) -> f64 {
    let two = |e: i64| f64::from_bits(((e + 1023) as u64) << 52);
    match e {
        1024.. => m * f64::INFINITY,
        -1022.. => m * two(e),
        -1100.. => m * two(-1022) * two(e + 1022),
        _ => 0.0 * m,
    }
}

/// The double nearest to n / d, d > 0.
fn quotient(x: &Q) -> f64 {
    let (n, d) = (x.numer(), x.denom());
    let up = 70 + d.bits() as i64 - n.bits() as i64;
    let (a, b) = if up >= 0 { (n << up as usize, d.clone()) } else { (n.clone(), d << up.unsigned_abs() as usize) };
    let q = &a / &b;
    let exact = &q * &b == a;
    let (m, e) = split(&q, !exact);
    scale(m, e - up)
}

/// Bytes of an integer outside its place in a list.
fn long(x: &BigInt) -> f64 {
    let b = x.bits() as f64 / 8.0;
    if b > 8.0 { 1.3 * b + 32.0 } else { 0.0 }
}

/// Bytes of a polyhedron, of its facets' two incidence tables too.
fn held(p: &Polyhedron, b: &Budget) -> Res<f64> {
    let mut bytes = 0.0;
    for r in p.points().iter().chain(p.equations()).chain(p.lines()) {
        b.tick(8 * r.len())?;
        bytes += 24.0 + r.iter().map(|x| 24.0 + long(x.numer()) + long(x.denom())).sum::<f64>();
    }
    for r in p.inequalities().iter().chain(p.rays()) {
        b.tick(8 * r.len())?;
        bytes += 24.0 + r.iter().map(|x| 12.0 + long(x)).sum::<f64>();
    }
    Ok(bytes + 2.0 * table(p))
}

/// Bytes of a table of bits, points and rays by facets, whichever way it is turned.
fn table(p: &Polyhedron) -> f64 {
    let (g, f) = ((p.points().len() + p.rays().len()) as f64, p.inequalities().len() as f64);
    g * f / 8.0 + 8.0 * (g + f)
}

/// A row over the size of its first number that isn't 0: equal for rows with a positive ratio alone.
fn direction(r: &[Q]) -> Vec<Q> {
    let zero = Q::from_integer(BigInt::from(0));
    match r.iter().find(|x| **x != zero) {
        Some(f) => {
            let f = if *f < zero { -f.clone() } else { f.clone() };
            r.iter().map(|x| x / &f).collect()
        }
        None => r.to_vec(),
    }
}

/// The corners of an intersection of half-spaces a.x + c <= 0 with an inner point.  Array: [a, c], a row each.  Numbers: the
/// budget, d, the bytes of a number as above.  Results: [0, the number of vertices]; the vertices, and below them the
/// extreme rays, the largest entry of each 1 in size; where the list of each of them starts in the next array; the rows
/// that are equalities there, of those that are needed.
/// Or [1, bytes] alone, or [2, the dimension of the largest subspace inside] alone, or [3, 0] if there is no inner point.
pub const CORNERS: Kernel = Kernel {
    name: "polytope-dd-corners",
    what: "The intersection of half-spaces",
    need: |x, len| need(x, len.first().copied().unwrap_or(0.0), 0.0),
    run: |call| answer(call, corners),
};

fn corners(call: &mut Call, b: &mut Budget) -> Res<()> {
    let [_, d, _] = call.numbers()?;
    let (d, x) = (d as usize, call.f64s(0)?);
    if d < 1 || x.len() % (d + 1) != 0 {
        return Err(End::Code(HOST));
    }
    // [-c, -a]
    let mut turned = Vec::with_capacity(x.len());
    for r in x.chunks_exact(d + 1) {
        turned.push(-r[d]);
        turned.extend(r[..d].iter().map(|v| -v));
    }
    drop(x);
    let input = HInput { dim: d, inequalities: fractions(&turned, d + 1, b)?, equations: vec![] };
    drop(turned);
    let (p, report) = from_h(&input, &b.limits(), &stop).map_err(end)?;
    if p.dim() < d as isize {
        return Ok(call.give_f64s(vec![3.0, 0.0])?);
    }
    if !p.lines().is_empty() {
        return Ok(call.give_f64s(vec![2.0, p.lines().len() as f64])?);
    }
    let bytes = held(&p, b)?;
    // (the facets a second time, as fractions, in a table)
    b.take(3.0 * bytes)?;
    let mut facet = HashMap::new();
    for (j, r) in p.inequalities().iter().enumerate() {
        b.tick(512 * r.len() + r.iter().map(|x| x.bits() as usize).sum::<usize>())?;
        let r: Vec<Q> = r.iter().map(|x| Q::from_integer(x.clone())).collect();
        facet.insert(direction(&r), j);
    }
    let (np, nr, nf) = (p.points().len(), p.rays().len(), p.inequalities().len());
    let mut row = vec![u32::MAX; nf];
    for (i, r) in input.inequalities.iter().enumerate() {
        if report.inequalities[i] == RowStatus::Needed {
            b.tick(512 * r.len() + r.iter().map(|x| (x.numer().bits() + x.denom().bits()) as usize).sum::<usize>())?;
            row[*facet.get(&direction(r)).ok_or(HOST)?] = i as u32;
        }
    }
    drop(facet);
    if row.contains(&u32::MAX) {
        return Err(End::Code(HOST));
    }
    let mut places = Vec::with_capacity((np + nr) * d);
    for r in p.points() {
        b.tick(256 * d + r.iter().map(|x| (x.numer().bits() + x.denom().bits()) as usize).sum::<usize>())?;
        places.extend(r.iter().map(quotient));
    }
    for r in p.rays() {
        b.tick(64 * d)?;
        let parts: Vec<(f64, i64)> = r.iter().map(|a| split(a, false)).collect();
        let top = parts.iter().filter(|a| a.0 != 0.0).map(|a| a.1).max().ok_or(HOST)?;
        let r: Vec<f64> = parts.iter().map(|&(m, e)| scale(m, e - top)).collect();
        let most = r.iter().fold(0f64, |m, x| m.max(x.abs()));
        places.extend(r.iter().map(|x| x / most));
    }
    b.take((np + nr) as f64 * (nf as f64 + 32.0))?;
    let (at_points, at_rays) = (p.incidence_points(), p.incidence_rays());
    let mut total = 0usize;
    for r in at_points.iter().chain(&at_rays) {
        b.tick(nf)?;
        total += r.iter().filter(|&&t| t).count();
    }
    b.take((8 * (np + nr) * (d + 1) + 4 * total) as f64)?;
    results(b, call, (8 * (np + nr) * (d + 1) + 4 * total) as f64)?;
    let (mut starts, mut rows) = (vec![0u32], Vec::with_capacity(total));
    for r in at_points.iter().chain(&at_rays) {
        b.tick(nf)?;
        rows.extend((0..nf).filter(|&j| r[j]).map(|j| row[j]));
        starts.push(rows.len() as u32);
    }
    call.give_f64s(vec![0.0, np as f64])?;
    call.give(Array::F64(places), &[np + nr, d])?;
    give_whole(call, starts)?;
    Ok(give_whole(call, rows)?)
}
