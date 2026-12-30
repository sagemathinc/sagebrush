//! One alpha shape: simplices, boundary, regions, holes, measures.
use crate::cloud::{big, common_exponent, small, Cloud, Scalar, SMALL};
use crate::delaunay::{filled, reserve, room, sort_asking, Ticker, NONE, PIECE};
use crate::num::{ldexp, Frac, Round};
use crate::ring::{AreaTriangle, Exact, RadiusEdge, RadiusFormula, Ring, Wide};
use crate::{Error, Filtration, ShapeOptions};
use sagebrush_bigint::BigInt;
use std::cmp::Ordering;

/// An alpha shape in dimension D. Point numbers are input indices (representatives).
#[derive(Clone, Debug, Default)]
pub struct Shape {
    pub dim: usize,
    /// D+1 vertices per simplex, positively oriented.
    pub simplices: Vec<u32>,
    /// The number of each simplex in the triangulation (`Filtration::simplex`).
    pub simplex_ids: Vec<u32>,
    pub simplex_region: Vec<u32>,
    /// D vertices per facet, oriented outward.
    pub facets: Vec<u32>,
    pub facet_region: Vec<u32>,
    /// Area or volume of each region, not increasing.
    pub region_measure: Vec<f64>,
    /// Perimeter or surface area of each region, as exact as that of the whole.
    pub region_boundary: Vec<f64>,
    /// Area or volume.
    pub measure: f64,
    /// Perimeter or surface area.
    pub boundary_measure: f64,
    pub holes_filled: usize,
    pub regions_dropped: usize,
    /// The points do not span the space.
    pub degenerate: bool,
    exact: Option<Frac>,
}

impl Shape {
    pub fn num_simplices(&self) -> usize {
        self.simplex_ids.len()
    }
    pub fn num_facets(&self) -> usize {
        self.facet_region.len()
    }
    pub fn num_regions(&self) -> usize {
        self.region_measure.len()
    }
    /// Area or volume as an exact fraction.
    pub fn measure_exact(&self) -> Frac {
        self.exact.clone().unwrap_or_else(Frac::zero)
    }
}

/// Facet i of a positively oriented simplex, oriented outward.
#[inline(always)]
pub fn outward<const D: usize>(v: &[u32; 4], i: usize) -> [u32; 3] {
    if D == 2 {
        [v[(i + 1) % 3], v[(i + 2) % 3], NONE]
    } else {
        match i {
            0 => [v[1], v[2], v[3]],
            1 => [v[0], v[3], v[2]],
            2 => [v[0], v[1], v[3]],
            _ => [v[0], v[2], v[1]],
        }
    }
}

/// Exact sums of D! times the signed measure of cones over facets.
enum Sums {
    Fixed(Vec<Wide<6>>),
    Big(Vec<BigInt>),
}
impl Sums {
    fn get(&self, i: u32) -> BigInt {
        match self {
            Sums::Fixed(v) => v[i as usize].to_big(),
            Sums::Big(v) => v[i as usize].clone(),
        }
    }
    fn compare(&self, i: u32, j: u32) -> Ordering {
        match self {
            // both are below 2^382 in size, so the difference fits
            Sums::Fixed(v) => Exact::sign(&Ring::sub(&v[i as usize], &v[j as usize])),
            Sums::Big(v) => v[i as usize].cmp(&v[j as usize]),
        }
    }
}
/// Coordinates as integers times 2^low, made when they are needed: big integers for all points would take much memory.
pub struct Meter<const D: usize> {
    low: i32,
    bits: u32,
    exp: i64,
}
impl<const D: usize> Meter<D> {
    pub fn new<S: Scalar>(c: &Cloud<S>) -> Self {
        let (low, bits) = common_exponent(&c.pts);
        Meter { low, bits, exp: D as i64 * (low as i64 + c.k as i64) }
    }
    fn sums(&self, n: usize) -> Result<Sums, Error> {
        // a determinant is below 6 * 2^(D bits); at most 2^33 of them
        Ok(if self.bits <= SMALL && D as u32 * self.bits + 38 <= 382 {
            Sums::Fixed(filled(Wide::ZERO, n)?)
        } else {
            room(n.saturating_mul((D * self.bits as usize + 38) / 8 + 32))?;
            Sums::Big(filled(BigInt::from(0), n)?)
        })
    }
    fn add<S: Scalar>(&self, c: &Cloud<S>, s: &mut Sums, at: usize, f: &[u32; 3]) {
        fn det<R: Ring, const D: usize>(q: impl Fn(usize) -> [R; 3]) -> R {
            let (a, b) = (q(0), q(1));
            if D == 3 {
                crate::ring::dot(&a, &crate::ring::cross(&b, &q(2)))
            } else {
                a[0].mul(&b[1]).sub(&a[1].mul(&b[0]))
            }
        }
        let p = |i: usize| c.pts[f[i] as usize];
        match s {
            Sums::Fixed(s) => s[at] = s[at].add(&det::<_, D>(|i| p(i).map(|x| Wide::from_i128(small(x, self.low))))),
            Sums::Big(s) => s[at] = &s[at] + &det::<_, D>(|i| p(i).map(|x| big(x, self.low))),
        }
    }
    fn frac(&self, num: BigInt) -> Frac {
        Frac { num, den: BigInt::from(if D == 2 { 2 } else { 6 }), exp: self.exp }
    }
    /// Is the measure at most t (>= 0, may be infinite)?
    fn at_most(&self, x: BigInt, t: f64) -> bool {
        t == f64::INFINITY || {
            let (m, e) = crate::num::decode(t);
            self.frac(x).compare(&Frac { num: BigInt::from(m), den: BigInt::from(1), exp: e as i64 }) != Ordering::Greater
        }
    }
}

/// A compensated sum of positive terms.
#[derive(Clone, Default)]
struct Positive {
    sum: f64,
    low: f64,
}
impl Positive {
    #[inline(always)]
    fn add(&mut self, a: f64) {
        let s = self.sum + a;
        self.low += if self.sum >= a { (self.sum - s) + a } else { (a - s) + self.sum };
        self.sum = s;
    }
    fn value(&self) -> f64 {
        if self.sum.is_finite() { self.sum + self.low } else { f64::INFINITY }
    }
}

/// Length or area of a facet in the input's own units: relative error below 2^-39, or absolute error below 2^-1072
/// if it is subnormal. Never rounded in scaled units: a distant point makes those subnormal for ordinary facets.
fn facet_size<S: Scalar, const D: usize>(c: &Cloud<S>, f: &[u32; 3]) -> f64 {
    fn root<S: Scalar, F: RadiusFormula>(c: &Cloud<S>, f: &[u32]) -> f64 {
        if let Some((l, h)) = c.radius_interval::<F>(f) {
            if h - l <= l * (1.0 / (1u64 << 40) as f64) {
                // the interval exists only for scaled values far from underflow
                return ldexp((l + 0.5 * (h - l)).sqrt(), c.k * (F::DIFF / 2) as i32);
            }
        }
        c.radius_up::<F>(f)
    }
    if D == 2 {
        2.0 * root::<S, RadiusEdge>(c, &f[..2])
    } else {
        root::<S, AreaTriangle>(c, f)
    }
}

/// Classes of simplices with `inside[t] == want`, joined through facets; NONE for the others.
fn classes<const D: usize>(
    nb: &[[u32; 4]],
    inside: &[bool],
    want: bool,
    tick: &mut Ticker,
) -> Result<(Vec<u32>, usize), Error> {
    let mut of = filled(NONE, nb.len())?;
    let mut stack: Vec<u32> = Vec::new();
    let mut n = 0u32;
    for s in 0..nb.len() {
        tick.tick()?;
        if inside[s] != want || of[s] != NONE {
            continue;
        }
        of[s] = n;
        reserve(&mut stack, 1)?;
        stack.push(s as u32);
        while let Some(t) = stack.pop() {
            tick.tick()?;
            for &x in &nb[t as usize][..=D] {
                if x != NONE && inside[x as usize] == want && of[x as usize] == NONE {
                    of[x as usize] = n;
                    reserve(&mut stack, 1)?;
                    stack.push(x);
                }
            }
        }
        n += 1;
    }
    Ok((of, n as usize))
}

pub fn build<S: Scalar, const D: usize>(
    f: &Filtration<S, D>,
    ranks: u32,
    opt: &ShapeOptions,
    tick: &mut Ticker,
) -> Result<Shape, Error> {
    let mut out = Shape { dim: D, degenerate: f.is_degenerate(), ..Shape::default() };
    let (v, nb) = (&f.mesh.v, &f.mesh.nb);
    let m = v.len();
    let mut keep: Vec<bool> = Vec::new();
    reserve(&mut keep, m)?;
    keep.extend(f.rank.iter().map(|&r| r < ranks));

    if opt.hole_threshold > 0.0 {
        let (of, n) = classes::<D>(nb, &keep, false, tick)?;
        // first: is the class bounded? then: is it to be filled?
        let mut fill = filled(true, n)?;
        let mut sums = f.meter.sums(n)?;
        for t in 0..m {
            tick.tick()?;
            if of[t] == NONE {
                continue;
            }
            for i in 0..=D {
                let x = nb[t][i];
                if x == NONE {
                    fill[of[t] as usize] = false;
                } else if keep[x as usize] {
                    f.meter.add(&f.cloud, &mut sums, of[t] as usize, &outward::<D>(&v[t], i));
                }
            }
        }
        for (h, x) in fill.iter_mut().enumerate() {
            tick.tick()?;
            *x = *x && f.meter.at_most(sums.get(h as u32), opt.hole_threshold);
            out.holes_filled += *x as usize;
        }
        for t in 0..m {
            if of[t] != NONE && fill[of[t] as usize] {
                keep[t] = true;
            }
        }
    }

    let (mut of, n) = classes::<D>(nb, &keep, true, tick)?;
    let mut sums = f.meter.sums(n)?;
    let (mut kept, mut open) = (0, 0);
    for t in 0..m {
        tick.tick()?;
        if keep[t] {
            kept += 1;
            for i in 0..=D {
                let x = nb[t][i];
                if x == NONE || !keep[x as usize] {
                    open += 1;
                    f.meter.add(&f.cloud, &mut sums, of[t] as usize, &outward::<D>(&v[t], i));
                }
            }
        }
    }
    let mut order: Vec<u32> = Vec::new();
    reserve(&mut order, n)?;
    for r in 0..n as u32 {
        tick.tick()?;
        if !(opt.region_threshold > 0.0 && f.meter.at_most(sums.get(r), opt.region_threshold)) {
            order.push(r);
        }
    }
    out.regions_dropped = n - order.len();
    tick.tick()?;
    // not sort_by: it allocates
    sort_asking(&mut order, PIECE, tick, &|&a, &b| sums.compare(b, a).then(a.cmp(&b)))?;
    let mut name = filled(NONE, n)?;
    reserve(&mut out.region_measure, order.len())?;
    let mut total = BigInt::from(0);
    for (i, &r) in order.iter().enumerate() {
        tick.tick()?;
        name[r as usize] = i as u32;
        let x = sums.get(r);
        total = &total + &x;
        out.region_measure.push(f.meter.frac(x).round(Round::Nearest));
    }
    for (o, k) in of.iter_mut().zip(keep.iter_mut()) {
        if *k {
            *o = name[*o as usize];
            *k = *o != NONE;
        }
    }
    let total = f.meter.frac(total);
    out.measure = total.round(Round::Nearest);
    out.exact = Some(total);

    // room for all at once: lists that double would take three times as much
    let exactly = |v: &mut Vec<u32>, n: usize| v.try_reserve_exact(n).map_err(|_| Error::OutOfMemory);
    exactly(&mut out.simplices, kept * (D + 1))?;
    exactly(&mut out.simplex_ids, kept)?;
    exactly(&mut out.simplex_region, kept)?;
    exactly(&mut out.facets, open * D)?;
    exactly(&mut out.facet_region, open)?;
    let mut whole = Positive::default();
    let mut parts = filled(Positive::default(), order.len())?;
    for t in 0..m {
        tick.tick()?;
        if !keep[t] {
            continue;
        }
        out.simplices.extend(v[t][..=D].iter().map(|&x| f.name[x as usize]));
        out.simplex_ids.push(t as u32);
        out.simplex_region.push(of[t]);
        for i in 0..=D {
            let x = nb[t][i];
            if x == NONE || !keep[x as usize] {
                let g = outward::<D>(&v[t], i);
                out.facets.extend(g[..D].iter().map(|&x| f.name[x as usize]));
                out.facet_region.push(of[t]);
                let a = facet_size::<S, D>(&f.cloud, &g);
                whole.add(a);
                parts[of[t] as usize].add(a);
            }
        }
    }
    out.boundary_measure = whole.value();
    reserve(&mut out.region_boundary, parts.len())?;
    out.region_boundary.extend(parts.iter().map(Positive::value));
    Ok(out)
}
