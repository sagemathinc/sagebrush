//! Input checks, the two conversions, canonical forms and the redundancy reports.

use std::cmp::Ordering;
use std::collections::HashMap;

use num_traits::{One, Zero};
use sagebrush_bigint::BigInt;

use crate::bits::{count, full, ones, BitMat};
use crate::dd;
use crate::meter::Meter;
use crate::num::Row;
use crate::{Error, HInput, HReport, Limits, Polyhedron, RowStatus, VInput, VReport, Q};

/// Reduced echelon rows with known pivots, as coprime integers with a positive pivot; column 0 (the constant) is the
/// last choice of a pivot.
struct Echelon {
    n: usize,
    rows: Vec<(usize, Row)>,
}

fn is_zero(r: &Row, n: usize) -> bool {
    (0..n).all(|c| r.sign(c) == 0)
}

impl Echelon {
    fn new(n: usize) -> Self {
        Echelon { n, rows: vec![] }
    }
    /// A positive multiple of r, zero in the pivot columns.
    fn reduce(&self, r: &Row, m: &Meter) -> Result<Row, Error> {
        let mut r = r.copy(m)?;
        for (c, p) in &self.rows {
            if r.sign(*c) != 0 {
                r = Row::combine(&p.entry(*c, m)?, &r, &r.entry(*c, m)?.neg(m)?, p, self.n, m)?;
            }
        }
        Ok(r)
    }
    /// False if the row depends on those already here.
    fn insert(&mut self, r: &Row, m: &Meter) -> Result<bool, Error> {
        m.tick(self.n)?;
        let mut r = self.reduce(r, m)?;
        let Some(c) = (1..self.n).chain([0]).find(|&c| r.sign(c) != 0) else { return Ok(false) };
        if r.sign(c) < 0 {
            r = r.neg(m)?;
        }
        for (_, o) in &mut self.rows {
            if o.sign(c) != 0 {
                *o = Row::combine(&r.entry(c, m)?, o, &o.entry(c, m)?.neg(m)?, &r, self.n, m)?;
            }
        }
        self.rows.push((c, r));
        self.rows.sort_by_key(|(c, _)| if *c == 0 { usize::MAX } else { *c });
        Ok(true)
    }
    fn copy(&self, m: &Meter) -> Result<Echelon, Error> {
        let rows = self.rows.iter().map(|(c, r)| Ok((*c, r.copy(m)?))).collect::<Result<_, Error>>()?;
        Ok(Echelon { n: self.n, rows })
    }
    fn inconsistent(&self) -> bool {
        self.rows.iter().any(|(c, _)| *c == 0)
    }
    fn int_rows(&self, m: &Meter) -> Result<Vec<Row>, Error> {
        self.rows.iter().map(|(_, r)| r.copy(m)).collect()
    }
    /// The rows with pivots 1, from column `from` on.
    fn into_rows(self, from: usize, m: &Meter) -> Result<Vec<Vec<Q>>, Error> {
        let row = |(c, r): &(usize, Row)| {
            let r = r.big(self.n, m)?;
            quotients(&r[from..], &r[*c], m)
        };
        self.rows.iter().map(row).collect()
    }
}

fn quotients(r: &[BigInt], d: &BigInt, m: &Meter) -> Result<Vec<Q>, Error> {
    r.iter().map(|x| m.ratio(x, d)).collect()
}

/// Is the input row one that can be worked with?
fn check(list: &'static str, rows: &[Vec<Q>], len: usize, m: &Meter) -> Result<(), Error> {
    for (row, r) in rows.iter().enumerate() {
        m.tick(4 * len)?;
        if r.len() != len {
            return Err(Error::BadLength { list, row, found: r.len(), expected: len });
        }
        for x in r {
            if x.denom().is_zero() {
                return Err(Error::ZeroDenominator { list, row });
            }
        }
    }
    Ok(())
}

/// The estimated size of a list of rows, tested against the limit as the list grows.
struct Store<'a> {
    bytes: usize,
    lim: &'a Limits,
}

impl Store<'_> {
    fn add(&mut self, r: &Row) -> Result<(), Error> {
        self.bytes = self.bytes.saturating_add(std::mem::size_of::<Row>() + r.heap());
        if self.bytes > self.lim.max_bytes {
            return Err(Error::TooMuchMemory { bytes: self.bytes });
        }
        Ok(())
    }
}

/// The checked rows with `front` put before each, as coprime integers. (The fractions may be unreduced and have negative
/// denominators: a caller can build such ones with new_raw.)
fn integers(rows: &[Vec<Q>], front: Option<u32>, store: &mut Store, m: &Meter) -> Result<Vec<Row>, Error> {
    let mut out = Vec::with_capacity(rows.len());
    for r in rows {
        let r = Row::primitive(m.integral(front, r)?, m)?;
        store.add(&r)?;
        out.push(r);
    }
    Ok(out)
}

fn check_dim(dim: usize) -> Result<(), Error> {
    // (a basis of the whole space, dim + 1 rows of dim + 1 numbers, must have an address)
    let whole = dim.checked_add(1).and_then(|n| n.checked_mul(n)).and_then(|k| k.checked_mul(64));
    if dim == 0 || whole.is_none_or(|b| b > isize::MAX as usize) {
        return Err(Error::BadDimension(dim));
    }
    Ok(())
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Full,
    Maximal,
    Other,
}

/// For each row of `s`: is the set everything, maximal among those that are not everything, or neither?
fn select(s: &BitMat, meter: &Meter) -> Result<Vec<Kind>, Error> {
    let n = s.rows();
    let mut sizes = Vec::with_capacity(n);
    for i in 0..n {
        meter.tick(s.stride() + 1)?;
        sizes.push(count(s.row(i)));
    }
    let mut mask = full(n);
    for i in 0..n {
        if sizes[i] == s.cols() {
            mask[i / 64] &= !(1 << (i % 64));
        }
    }
    let col = s.transpose(meter)?;
    let mut out = Vec::with_capacity(n);
    let mut members = vec![];
    for i in 0..n {
        meter.tick(s.stride() + 1)?;
        if sizes[i] == s.cols() {
            out.push(Kind::Full);
            continue;
        }
        members.clear();
        members.extend(ones(s.row(i)));
        meter.tick(members.len())?;
        let mut kind = Kind::Maximal;
        'scan: for (b, &m) in mask.iter().enumerate() {
            let mut x = m;
            let mut work = 1;
            for &j in &members {
                x &= col.row(j)[b];
                work += 1;
                if x == 0 {
                    break;
                }
            }
            meter.tick(work)?;
            for j in ones(&[x]) {
                if sizes[64 * b + j] > sizes[i] {
                    kind = Kind::Other;
                    break 'scan;
                }
            }
        }
        out.push(kind);
    }
    Ok(out)
}

/// The distinct rows in increasing order (the first of equal ones), and for each row its place among them.
fn distinct(
    rows: &[Row],
    cmp: &dyn Fn(&Row, &Row) -> Result<Ordering, Error>,
    n: usize,
    m: &Meter,
) -> Result<(Vec<usize>, Vec<usize>), Error> {
    let mut first: Vec<usize> = vec![];
    let mut place = vec![0; rows.len()];
    for i in m.sorted(rows.len(), &|a, b| cmp(&rows[a], &rows[b]))? {
        m.tick(n)?;
        let same = match first.last() {
            Some(&l) => rows[l].lex(&rows[i], n, m)? == Ordering::Equal,
            None => false,
        };
        if !same {
            first.push(i);
        }
        place[i] = first.len() - 1;
    }
    Ok((first, place))
}

/// Directions (first entry 0) as integer vectors, then points by value.
fn by_kind(a: &Row, b: &Row, n: usize, m: &Meter) -> Result<Ordering, Error> {
    match (a.sign(0), b.sign(0)) {
        (0, 0) => a.lex(b, n, m),
        (0, _) => Ok(Ordering::Less),
        (_, 0) => Ok(Ordering::Greater),
        _ => a.lex_value(b, n, m),
    }
}

fn empty(dim: usize) -> Polyhedron {
    let mut r = vec![BigInt::zero(); dim + 1];
    r[0] = -BigInt::one();
    Polyhedron {
        ambient: dim,
        equations: vec![],
        inequalities: vec![r],
        points: vec![],
        rays: vec![],
        lines: vec![],
        inc: BitMat::new(0, 1),
    }
}

/// Reduce, sort and put together. `facets` and `gens` come with their number in `get(gen, facet)`.
#[allow(clippy::too_many_arguments)]
fn assemble(
    dim: usize,
    eqs: Echelon,
    lines: Echelon,
    facets: &[(usize, &Row)],
    gens: &[(usize, &Row)],
    get: &dyn Fn(usize, usize) -> bool,
    lim: &Limits,
    m: &Meter,
) -> Result<Polyhedron, Error> {
    let n = dim + 1;
    // (reducing can make the numbers longer than those of the cone)
    let mut store = Store { bytes: 0, lim };
    let mut fs: Vec<(Row, usize)> = vec![];
    for (j, r) in facets {
        m.tick(n)?;
        let r = eqs.reduce(r, m)?;
        if (1..n).any(|c| r.sign(c) != 0) {
            store.add(&r)?;
            fs.push((r, *j));
        }
    }
    let order = m.sorted(fs.len(), &|a, b| fs[a].0.lex(&fs[b].0, n, m))?;
    let fs: Vec<&(Row, usize)> = order.iter().map(|&k| &fs[k]).collect();
    let mut gs: Vec<(Row, usize)> = vec![];
    for (i, r) in gens {
        m.tick(n)?;
        let r = lines.reduce(r, m)?;
        store.add(&r)?;
        gs.push((r, *i));
    }
    let order = m.sorted(gs.len(), &|a, b| by_kind(&gs[a].0, &gs[b].0, n, m))?;
    // points first
    let nr = order.iter().take_while(|&&k| gs[k].0.sign(0) == 0).count();
    let (ps, rs) = (&order[nr..], &order[..nr]);
    let mut inc = BitMat::new(gs.len(), fs.len());
    for (a, &k) in ps.iter().chain(rs).enumerate() {
        m.tick(4 * fs.len() + 1)?;
        for (b, f) in fs.iter().enumerate() {
            if get(gs[k].1, f.1) {
                inc.set(a, b);
            }
        }
    }
    let mut points = Vec::with_capacity(ps.len());
    for &k in ps {
        m.tick(8 * n)?;
        let r = gs[k].0.big(n, m)?;
        points.push(quotients(&r[1..], &r[0], m)?);
    }
    let whole = |r: &Row, from: usize| {
        m.tick(8 * n)?;
        let mut r = r.big(n, m)?;
        r.drain(..from);
        Ok(r)
    };
    Ok(Polyhedron {
        ambient: dim,
        inequalities: fs.iter().map(|f| whole(&f.0, 0)).collect::<Result<_, Error>>()?,
        points,
        rays: rs.iter().map(|&k| whole(&gs[k].0, 1)).collect::<Result<_, Error>>()?,
        equations: eqs.into_rows(0, m)?,
        lines: lines.into_rows(1, m)?,
        inc,
    })
}

fn independent(e: &mut Echelon, rows: &[Row], m: &Meter) -> Result<Vec<RowStatus>, Error> {
    rows.iter().map(|r| Ok(if e.insert(r, m)? { RowStatus::Needed } else { RowStatus::Redundant })).collect()
}

/// The polyhedron of a system of inequalities and equations, and what each input row is good for.
pub fn from_h(input: &HInput, lim: &Limits, cancel: &dyn Fn() -> bool) -> Result<(Polyhedron, HReport), Error> {
    let d = input.dim;
    let m = &Meter::new(cancel);
    check_dim(d)?;
    let n = d + 1;
    check("inequalities", &input.inequalities, n, m)?;
    check("equations", &input.equations, n, m)?;
    m.ask()?;
    let store = &mut Store { bytes: 0, lim };
    let ineqs = integers(&input.inequalities, None, store, m)?;
    let mut hull = Echelon::new(n);
    let eq_status = independent(&mut hull, &integers(&input.equations, None, store, m)?, m)?;
    let vacuous = |peak| {
        let r = HReport {
            inequalities: vec![RowStatus::Vacuous; input.inequalities.len()],
            equations: vec![RowStatus::Vacuous; input.equations.len()],
            peak_rays: peak,
        };
        Ok((empty(d), r))
    };
    if hull.inconsistent() {
        return vacuous(0);
    }
    let (first, place) = distinct(&ineqs, &|a, b| a.lex(b, n, m), n, m)?;
    // row 0 is x_0 >= 0
    let unit = Row::unit(0, n);
    let rows: Vec<&Row> = [&unit].into_iter().chain(first.iter().map(|&i| &ineqs[i])).collect();
    let cone = dd::cone(n, &hull.int_rows(m)?, &rows, lim, m)?;
    if cone.rays.iter().all(|g| g.sign(0) == 0) {
        return vacuous(cone.peak);
    }
    let tight = cone.zero.transpose(m)?;
    let kinds = select(&tight, m)?;
    let mut needed: HashMap<&[u64], usize> = HashMap::new();
    let mut facets = vec![];
    let mut status = Vec::with_capacity(ineqs.len());
    let mut full = hull.copy(m)?;
    for (i, r) in ineqs.iter().enumerate() {
        m.tick(4 * tight.stride() + n)?;
        let j = place[i] + 1;
        status.push(match kinds[j] {
            Kind::Full => {
                let x = hull.reduce(r, m)?;
                if is_zero(&x, n) {
                    RowStatus::Redundant
                } else {
                    full.insert(&x, m)?;
                    RowStatus::Implicit
                }
            }
            Kind::Other => RowStatus::Redundant,
            // the face at infinity
            Kind::Maximal if tight.row(j) == tight.row(0) => RowStatus::Redundant,
            Kind::Maximal => match needed.get(tight.row(j)) {
                Some(&k) => RowStatus::DuplicateOf(k),
                None => {
                    needed.insert(tight.row(j), i);
                    facets.push((j, r));
                    RowStatus::Needed
                }
            },
        });
    }
    let mut lines = Echelon::new(n);
    for l in &cone.lines {
        lines.insert(l, m)?;
    }
    let gens: Vec<_> = cone.rays.iter().enumerate().collect();
    let p = assemble(d, full, lines, &facets, &gens, &|g, f| cone.zero.get(g, f), lim, m)?;
    Ok((p, HReport { inequalities: status, equations: eq_status, peak_rays: cone.peak }))
}

/// The polyhedron conv(points) + cone(rays) + span(lines), and what each generator is good for.
pub fn from_v(input: &VInput, lim: &Limits, cancel: &dyn Fn() -> bool) -> Result<(Polyhedron, VReport), Error> {
    let d = input.dim;
    let m = &Meter::new(cancel);
    let total = input.points.len().saturating_add(input.rays.len()).saturating_add(input.lines.len());
    check_dim(d)?;
    let n = d + 1;
    check("rays", &input.rays, d, m)?;
    check("points", &input.points, d, m)?;
    check("lines", &input.lines, d, m)?;
    m.ask()?;
    if total == 0 {
        let r = VReport { points: vec![], rays: vec![], lines: vec![], origin_added: false, peak_rays: 0 };
        return Ok((empty(d), r));
    }
    let store = &mut Store { bytes: 0, lim };
    let mut gens = integers(&input.rays, Some(0), store, m)?;
    let nrays = gens.len();
    gens.extend(integers(&input.points, Some(1), store, m)?);
    let origin_added = input.points.is_empty();
    if origin_added {
        gens.push(Row::unit(0, n));
    }
    let mut space = Echelon::new(n);
    let line_status = independent(&mut space, &integers(&input.lines, Some(0), store, m)?, m)?;
    let (first, place) = distinct(&gens, &|a, b| by_kind(a, b, n, m), n, m)?;
    let rows: Vec<&Row> = first.iter().map(|&i| &gens[i]).collect();
    let cone = dd::cone(n, &space.int_rows(m)?, &rows, lim, m)?;
    let nf = cone.rays.len();
    // generators by facets; the last column is x_0 >= 0
    let mut tight = BitMat::new(rows.len(), nf + 1);
    for f in 0..nf {
        m.tick(8 * cone.zero.stride() + count(cone.zero.row(f)))?;
        for g in ones(cone.zero.row(f)) {
            tight.set(g, f);
        }
    }
    for (g, &i) in first.iter().enumerate() {
        if i < nrays {
            tight.set(g, nf);
        }
    }
    let kinds = select(&tight, m)?;
    let mut needed: HashMap<&[u64], usize> = HashMap::new();
    let mut chosen = vec![];
    let mut status = Vec::with_capacity(gens.len());
    let mut full = space.copy(m)?;
    for (i, r) in gens.iter().enumerate() {
        m.tick(4 * tight.stride() + n)?;
        let g = place[i];
        status.push(match kinds[g] {
            Kind::Full => {
                let x = space.reduce(r, m)?;
                if is_zero(&x, n) {
                    RowStatus::Redundant
                } else {
                    full.insert(&x, m)?;
                    RowStatus::Implicit
                }
            }
            Kind::Other => RowStatus::Redundant,
            Kind::Maximal => match needed.get(tight.row(g)) {
                Some(&k) => RowStatus::DuplicateOf(if k < nrays { k } else { k - nrays }),
                None => {
                    needed.insert(tight.row(g), i);
                    chosen.push((g, r));
                    RowStatus::Needed
                }
            },
        });
    }
    let mut hull = Echelon::new(n);
    for l in &cone.lines {
        hull.insert(l, m)?;
    }
    let facets: Vec<_> = cone.rays.iter().enumerate().collect();
    let p = assemble(d, hull, full, &facets, &chosen, &|g, f| tight.get(g, f), lim, m)?;
    let mut points = status.split_off(nrays);
    if origin_added {
        points.clear();
    }
    let r = VReport { points, rays: status, lines: line_status, origin_added, peak_rays: cone.peak };
    Ok((p, r))
}
