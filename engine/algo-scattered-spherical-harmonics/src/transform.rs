//! Analysis and synthesis: Fourier sums in longitude, Legendre sums in colatitude.
use crate::conv::{check_degree, scaled, tri, ComplexCoeffs, Convention, Pair, RealCoeffs, CANON};
use crate::fft::{Plan, C};
use crate::grid::{lanes, Grid, Ring};
use crate::legendre::{alpha, ring, sectoral, Column, Lane, W};
use crate::scaled::{exponent, ldexp, Sc};
use crate::{poll, wrap, zeros, Cancel, Error, Pace};
use std::f64::consts::{PI, SQRT_2};

/// The unit of the angles given to `Points`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AngleUnit {
    Radians,
    Degrees,
}

/// Points on the sphere, checked.
#[derive(Debug, Clone)]
pub struct Points {
    theta: Vec<f64>,
    phi: Vec<f64>,
}

impl Points {
    /// From colatitudes in [0, pi] (or [0, 180] degrees) and longitudes (any finite angle).
    pub fn new(colatitude: &[f64], longitude: &[f64], unit: AngleUnit) -> Result<Points, Error> {
        if colatitude.len() != longitude.len() {
            return Err(Error::Length { expected: colatitude.len(), got: longitude.len() });
        }
        let n = colatitude.len();
        let (mut theta, mut phi) = (zeros(n)?, zeros(n)?);
        for i in 0..n {
            let (a, b) = (colatitude[i], longitude[i]);
            if !a.is_finite() || !b.is_finite() {
                return Err(Error::NonFinite { index: i });
            }
            (theta[i], phi[i]) = match unit {
                AngleUnit::Radians => (a, b),
                AngleUnit::Degrees => (a / 180.0 * PI, (b % 360.0) / 180.0 * PI),
            };
            if !(0.0..=PI).contains(&theta[i]) {
                return Err(Error::Colatitude { index: i });
            }
        }
        Ok(Points { theta, phi })
    }

    /// From latitudes in [-90, 90] degrees (or [-pi/2, pi/2]) and longitudes.
    pub fn from_latitude(latitude: &[f64], longitude: &[f64], unit: AngleUnit) -> Result<Points, Error> {
        let quarter = if unit == AngleUnit::Degrees { 90.0 } else { 0.5 * PI };
        let mut colat = zeros(latitude.len())?;
        for (i, (c, &x)) in colat.iter_mut().zip(latitude).enumerate() {
            if x.is_finite() && x.abs() > quarter {
                return Err(Error::Colatitude { index: i });
            }
            *c = quarter - x;
        }
        Points::new(&colat, longitude, unit)
    }

    pub fn len(&self) -> usize {
        self.theta.len()
    }
    pub fn is_empty(&self) -> bool {
        self.theta.is_empty()
    }
    /// The colatitudes in radians.
    pub fn colatitudes(&self) -> &[f64] {
        &self.theta
    }
    /// The longitudes in radians.
    pub fn longitudes(&self) -> &[f64] {
        &self.phi
    }
    /// The longitudes in [-2 pi, 2 pi].
    pub(crate) fn turns(&self) -> Result<Vec<f64>, Error> {
        let mut v = zeros(self.len())?;
        v.iter_mut().zip(&self.phi).for_each(|(v, x)| *v = wrap(*x));
        Ok(v)
    }

    pub(crate) fn rings(&self) -> Result<Vec<Ring>, Error> {
        let mut v = Vec::new();
        v.try_reserve_exact(self.len()).map_err(|_| Error::Memory)?;
        for (i, &q) in self.theta.iter().enumerate() {
            let (south, s, t) = ring(q);
            v.push(Ring { north: (!south).then_some(i), south: south.then_some(i), s, t });
        }
        Ok(v)
    }
}

/// The two components of a tangential vector field, along increasing colatitude and increasing longitude.
/// At a pole they are the limits along the meridian of the given longitude.
#[derive(Debug, Clone, PartialEq)]
pub struct VectorField {
    pub theta: Vec<f64>,
    pub phi: Vec<f64>,
}

/// The potentials of a tangential field V = grad s + r x grad t: div V = Laplacian s, curl V = Laplacian t.
/// The coefficients of degree 0 are 0.
#[derive(Debug, Clone, PartialEq)]
pub struct VectorCoeffs {
    pub divergence_part: RealCoeffs,
    pub curl_part: RealCoeffs,
}

// ---------------------------------------------------------------------------------------------------------
// scaling: grid data are brought to a largest value in [1, 2) by a power of 2, coefficients to [2^HEAD, 2^(HEAD+1))

/// The sums over degrees and orders and the Fourier step make numbers less than 2^60 times larger, so 2^HEAD leaves room above; below
/// it leaves room for functions that are very small at one point and large at others.
const HEAD: i64 = 900;

fn top(v: &[&[f64]]) -> f64 {
    v.iter().flat_map(|v| v.iter()).fold(0.0f64, |m, x| m.max(x.abs()))
}

fn unscale(v: &mut [f64], e: i64, cancel: Cancel) -> Result<(), Error> {
    let mut pace = Pace::new(cancel);
    for v in v.chunks_mut(4096) {
        pace.step(4 * v.len())?;
        for x in v {
            *x = ldexp(*x, e);
            if !x.is_finite() {
                return Err(Error::Range);
            }
        }
    }
    Ok(())
}

/// Changes to the coefficients (cos, sin) of sum_m (A_m cos m phi + B_m sin m phi) with respect to p_lm: a factor sqrt 2 for m > 0.
fn to_sums(mut a: RealCoeffs) -> RealCoeffs {
    for l in 0..=a.lmax {
        for m in 1..=l {
            a.c[tri(l, m)] *= SQRT_2;
            a.s[tri(l, m)] *= SQRT_2;
        }
    }
    a
}

/// f times 2^-e as input of a synthesis, and e.
fn canonical(f: &RealCoeffs, cancel: Cancel) -> Result<(RealCoeffs, i64), Error> {
    let (a, e) = scaled(f.lmax, HEAD, &mut |l, p| f.wide(l, CANON, p), cancel)?;
    Ok((to_sums(a), e))
}

/// The same for the real (`part` = 0) or the imaginary part (1) of a complex function.
fn canonical_part(f: &ComplexCoeffs, part: usize, cancel: Cancel) -> Result<(RealCoeffs, i64), Error> {
    let mut z = zeros::<Pair>(2 * f.lmax + 1)?;
    let (a, e) = scaled(f.lmax, HEAD, &mut |l, p| f.wide_real(l, CANON.cs_phase, part, &mut z, p), cancel)?;
    Ok((to_sums(a), e))
}

/// The end of an analysis: `a` 2^e are the integrals of f p_lm cos m phi and f p_lm sin m phi.
fn finish(a: RealCoeffs, e: i64, conv: Convention, cancel: Cancel) -> Result<RealCoeffs, Error> {
    let a = to_sums(a);
    let mut r = RealCoeffs::zeros(a.lmax, conv)?;
    let mut p = zeros::<Pair>(a.lmax + 1)?;
    for l in 0..=a.lmax {
        poll(cancel)?;
        a.wide(l, CANON, &mut p);
        p.iter_mut().flatten().for_each(|x| *x = x.shift(e));
        r.store(l, CANON, &p)?;
    }
    Ok(r)
}

// ---------------------------------------------------------------------------------------------------------
// the Legendre step of the synthesis

/// For every order m and every block of eight rings: `sink(m, first ring, north, south)` gets the sums over l; for each target
/// function j the entries 2j and 2j+1 are the factors of cos m phi and sin m phi. North is q, south pi - q.
type Sink<'a, const K: usize> = &'a mut dyn FnMut(usize, usize, &[Lane; K], &[Lane; K]);

fn emit<const K: usize, const N: usize>(acc: &[[Lane; N]; 2], from: usize) -> ([Lane; K], [Lane; K]) {
    let mut n = [[0.0; W]; K];
    let mut s = n;
    for j in 0..K {
        for w in 0..W {
            let (a, b) = (acc[0][from + j][w], acc[1][from + j][w]);
            n[j][w] = a + b;
            s[j][w] = a - b;
        }
    }
    (n, s)
}

fn scalar_synthesis(rings: &[Ring], f: &RealCoeffs, cancel: Cancel, sink: Sink<2>) -> Result<(), Error> {
    let lmax = f.lmax;
    let seeds = sectoral(lmax)?;
    let mut coef = zeros::<[f64; 2]>(lmax + 1)?;
    let mut pace = Pace::new(cancel);
    for m in 0..=lmax {
        poll(cancel)?;
        let col = Column::new(lmax, seeds[m], m)?;
        for l in m..=lmax {
            coef[l - m] = [f.c[tri(l, m)], f.s[tri(l, m)]];
        }
        for (b, block) in rings.chunks(W).enumerate() {
            pace.step(8 * (lmax - m) + 512)?;
            let (s, t) = lanes(block);
            let acc = col.synth::<2>(&s, &t, &coef[..=lmax - m]);
            let (n, so) = emit::<2, 2>(&acc, 0);
            sink(m, b * W, &n, &so);
        }
    }
    Ok(())
}

/// The factors that turn sums over orders m into sums over the neighbouring orders (SPEC.md, section 4):
///   dp_lm/dq   = up(l, m) p_(l,m-1) + down(l, m) p_(l,m+1)
///   m p_lm/sin q = side(l, m) p_(l-1,m-1) + side2(l, m) p_(l-1,m+1)
fn d_up(l: usize, m: usize) -> f64 {
    0.5 * alpha(l, m)
}
fn d_down(l: usize, m: usize) -> f64 {
    if m >= l {
        0.0
    } else {
        (if m == 0 { -1.0 } else { -0.5 }) * alpha(l, m + 1)
    }
}
fn q_up(l: usize, m: usize) -> f64 {
    let (l1, m1) = (l as f64, m as f64);
    0.5 * ((2.0 * l1 + 1.0) / (2.0 * l1 - 1.0) * (l1 + m1) * (l1 + m1 - 1.0)).sqrt()
}
fn q_down(l: usize, m: usize) -> f64 {
    let (l1, m1) = (l as f64, m as f64);
    if m == 0 || l < m + 2 {
        0.0
    } else {
        0.5 * ((2.0 * l1 + 1.0) / (2.0 * l1 - 1.0) * (l1 - m1) * (l1 - m1 - 1.0)).sqrt()
    }
}

/// V = grad s + r x grad t. The sink gets the partial sums for each order m, up to two calls that must be added:
/// entries 0, 1: the q component (cos, sin); 2, 3: the phi component.
fn vector_synthesis(rings: &[Ring], f: &RealCoeffs, g: &RealCoeffs, cancel: Cancel, sink: Sink<4>) -> Result<(), Error> {
    let lmax = f.lmax;
    let seeds = sectoral(lmax)?;
    let mut coef = zeros::<[f64; 8]>(lmax + 1)?;
    let mut pace = Pace::new(cancel);
    // the sums run over the orders k of p; entries 0..4 belong to m = k + 1, 4..8 to m = k - 1
    for k in 0..=lmax {
        poll(cancel)?;
        let col = Column::new(lmax, seeds[k], k)?;
        coef.iter_mut().for_each(|c| *c = [0.0; 8]);
        let mut put = |l: usize, m: usize, from: usize, d: f64, q: f64| {
            let i = tri(l, m);
            let (cs, ss, ct, st) = (f.c[i], f.s[i], g.c[i], g.s[i]);
            if l >= k && d != 0.0 {
                let c = &mut coef[l - k][from..];
                (c[0], c[1], c[2], c[3]) = (c[0] + d * cs, c[1] + d * ss, c[2] + d * ct, c[3] + d * st);
            }
            if l > k && q != 0.0 {
                let c = &mut coef[l - 1 - k][from..];
                (c[0], c[1], c[2], c[3]) = (c[0] - q * st, c[1] + q * ct, c[2] + q * ss, c[3] - q * cs);
            }
        };
        for l in k + 1..=lmax {
            put(l, k + 1, 0, d_up(l, k + 1), q_up(l, k + 1));
        }
        if k > 0 {
            for l in k..=lmax {
                put(l, k - 1, 4, d_down(l, k - 1), q_down(l, k - 1));
            }
        }
        for (b, block) in rings.chunks(W).enumerate() {
            pace.step(16 * (lmax - k) + 1024)?;
            let (s, t) = lanes(block);
            let acc = col.synth::<8>(&s, &t, &coef[..=lmax - k]);
            if k < lmax {
                let (n, so) = emit::<4, 8>(&acc, 0);
                sink(k + 1, b * W, &n, &so);
            }
            if k > 0 {
                let (n, so) = emit::<4, 8>(&acc, 4);
                sink(k - 1, b * W, &n, &so);
            }
        }
    }
    Ok(())
}

// ---------------------------------------------------------------------------------------------------------
// the Fourier step on grids

/// Fourier factors of J real functions on the grid: entry (m * rings + ring) is [north, south][2J: cos, sin of each function].
struct Fourier<const K: usize> {
    rings: usize,
    v: Vec<[[f64; K]; 2]>,
}

impl<const K: usize> Fourier<K> {
    fn new(lmax: usize, rings: usize) -> Result<Self, Error> {
        Ok(Fourier { rings, v: zeros_pair((lmax + 1) * rings)? })
    }
    fn add(&mut self, m: usize, first: usize, n: &[Lane; K], s: &[Lane; K]) {
        let row = m * self.rings;
        for (w, e) in self.v[row + first..row + self.rings].iter_mut().take(W).enumerate() {
            for j in 0..K {
                e[0][j] += n[j][w];
                e[1][j] += s[j][w];
            }
        }
    }
}

fn zeros_pair<const K: usize>(n: usize) -> Result<Vec<[[f64; K]; 2]>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| Error::Memory)?;
    v.resize(n, [[0.0; K]; 2]);
    Ok(v)
}

/// Sums the Fourier series of function j on the grid; any number of longitudes is allowed (orders are folded).
fn to_grid<const K: usize>(grid: &Grid, lmax: usize, f: &Fourier<K>, j: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let n = grid.nlon();
    let mut out = zeros::<f64>(grid.nlat() * n)?;
    let pace = &mut Pace::new(cancel);
    let mut plan = Plan::new(n, pace)?;
    let mut z = zeros::<C>(n)?;
    let shift: Vec<C> = (0..=lmax).map(|m| C::cis(m as f64 * wrap(grid.lon0()))).collect();
    for (r, ring) in grid.rings.iter().enumerate() {
        if r % 16 == 0 {
            poll(cancel)?;
        }
        z.iter_mut().for_each(|x| *x = C::default());
        // the northern row is the real part, the southern row the imaginary part
        for (side, unit) in [(0, C::new(1.0, 0.0)), (1, C::new(0.0, 1.0))] {
            if side == 1 && ring.south.is_none() {
                continue;
            }
            for m in 0..=lmax {
                let e = &f.v[m * f.rings + r][side];
                if m == 0 {
                    z[0] = z[0] + unit.scale(e[2 * j]);
                    continue;
                }
                let h = C::new(0.5 * e[2 * j], -0.5 * e[2 * j + 1]) * shift[m];
                let i = m % n;
                z[i] = z[i] + h * unit;
                let i = (n - i) % n;
                z[i] = z[i] + h.conj() * unit;
            }
        }
        plan.backward(&mut z, pace)?;
        if let Some(a) = ring.north {
            out[a * n..(a + 1) * n].iter_mut().zip(&z).for_each(|(o, z)| *o = z.re);
        }
        if let Some(a) = ring.south {
            out[a * n..(a + 1) * n].iter_mut().zip(&z).for_each(|(o, z)| *o = z.im);
        }
    }
    Ok(out)
}

/// The integrals over longitude of values cos m phi and values sin m phi, times the latitude weight, into function j of `f`.
fn from_grid<const K: usize>(grid: &Grid, lmax: usize, values: &[f64], e: i64, f: &mut Fourier<K>, j: usize, cancel: Cancel) -> Result<(), Error> {
    let n = grid.nlon();
    let pace = &mut Pace::new(cancel);
    let mut plan = Plan::new(n, pace)?;
    let mut z = zeros::<C>(n)?;
    let shift: Vec<C> = (0..=lmax).map(|m| C::cis(-(m as f64 * wrap(grid.lon0())))).collect();
    for (r, ring) in grid.rings.iter().enumerate() {
        if r % 16 == 0 {
            poll(cancel)?;
        }
        // a row with weight 0 can hold numbers that are not in the scale of the others
        let row = |a: Option<usize>| a.filter(|&a| grid.weights()[a] != 0.0).map(|a| &values[a * n..(a + 1) * n]);
        let (north, south) = (row(ring.north), row(ring.south));
        for (k, x) in z.iter_mut().enumerate() {
            *x = C::new(north.map_or(0.0, |v| ldexp(v[k], -e)), south.map_or(0.0, |v| ldexp(v[k], -e)));
        }
        plan.forward(&mut z, pace)?;
        let w = ring.north.or(ring.south).map_or(0.0, |a| grid.weights()[a]) * 2.0 * PI / n as f64;
        for m in 0..=lmax {
            let (a, b) = (z[m], z[(n - m) % n].conj());
            let north = (a + b).scale(0.5 * w) * shift[m];
            let d = (a - b).scale(0.5 * w);
            let south = C::new(d.im, -d.re) * shift[m];
            let v = &mut f.v[m * f.rings + r];
            // integral f e^(-i m phi) = cos part - i sin part
            (v[0][2 * j], v[0][2 * j + 1]) = (north.re, -north.im);
            (v[1][2 * j], v[1][2 * j + 1]) = (south.re, -south.im);
        }
    }
    Ok(())
}

/// Eight rings of order m as input of `Column::anal`: sums and differences of north and south.
fn gather<const K: usize, const N: usize>(f: &Fourier<K>, m: usize, first: usize, count: usize, x: &mut [[Lane; N]; 2], at: usize) {
    for w in 0..count {
        let v = &f.v[m * f.rings + first + w];
        for j in 0..K {
            x[0][at + j][w] = v[0][j] + v[1][j];
            x[1][at + j][w] = v[0][j] - v[1][j];
        }
    }
}

fn check_grid(grid: &Grid, lmax: usize) -> Result<(), Error> {
    check_degree(lmax)?;
    if lmax > grid.max_degree() {
        return Err(Error::GridTooSmall { max: grid.max_degree(), got: lmax });
    }
    Ok(())
}

// ---------------------------------------------------------------------------------------------------------
// public functions

/// The exponent of the largest value in the rows whose weight is not 0.
fn top_exponent(grid: &Grid, values: &[&[f64]]) -> i64 {
    let used = |v: &[f64]| v.chunks(grid.nlon()).zip(grid.weights()).filter(|x| *x.1 != 0.0).fold(0.0, |m, x| top(&[x.0]).max(m));
    exponent(values.iter().fold(0.0, |m, v| used(v).max(m)))
}

/// The coefficients of degree <= lmax of a real function given on a grid (row by row). Exact up to rounding when the
/// function has degree <= lmax; an error if the grid can't resolve lmax.
pub fn analyze(grid: &Grid, values: &[f64], lmax: usize, conv: Convention, cancel: Cancel) -> Result<RealCoeffs, Error> {
    let (a, e) = integrals(grid, values, lmax, cancel)?;
    finish(a, e, conv, cancel)
}

/// The integrals of f p_lm cos m phi and f p_lm sin m phi over the sphere, times 2^-e, and e.
fn integrals(grid: &Grid, values: &[f64], lmax: usize, cancel: Cancel) -> Result<(RealCoeffs, i64), Error> {
    check_grid(grid, lmax)?;
    grid.check(values)?;
    let rings = &grid.rings;
    let e = top_exponent(grid, &[values]);
    let mut f = Fourier::<2>::new(lmax, rings.len())?;
    from_grid(grid, lmax, values, e, &mut f, 0, cancel)?;
    let mut a = RealCoeffs::zeros(lmax, CANON)?;
    let seeds = sectoral(lmax)?;
    let mut out = zeros::<[f64; 2]>(lmax + 1)?;
    let mut pace = Pace::new(cancel);
    for m in 0..=lmax {
        poll(cancel)?;
        let col = Column::new(lmax, seeds[m], m)?;
        out.iter_mut().for_each(|x| *x = [0.0; 2]);
        for (b, block) in rings.chunks(W).enumerate() {
            pace.step(8 * (lmax - m) + 256)?;
            let (s, t) = lanes(block);
            let mut x = [[[0.0; W]; 2]; 2];
            gather(&f, m, b * W, block.len(), &mut x, 0);
            col.anal::<2>(&s, &t, &x, &mut out[..=lmax - m]);
        }
        for l in m..=lmax {
            a.c[tri(l, m)] = out[l - m][0];
            a.s[tri(l, m)] = if m == 0 { 0.0 } else { out[l - m][1] };
        }
    }
    Ok((a, e))
}

/// `analyze` for a complex function given by its real and imaginary parts.
pub fn analyze_complex(grid: &Grid, re: &[f64], im: &[f64], lmax: usize, conv: Convention, cancel: Cancel) -> Result<ComplexCoeffs, Error> {
    let (a, ea) = integrals(grid, re, lmax, cancel)?;
    let (b, eb) = integrals(grid, im, lmax, cancel)?;
    let mut r = ComplexCoeffs::zeros(lmax, conv)?;
    let mut z = zeros::<Pair>(2 * lmax + 1)?;
    for l in 0..=lmax {
        poll(cancel)?;
        for m in 0..=l {
            // c_m = integral of (g + i h) p e^(-i m phi); for -m the other sign of the sines, and the factor (-1)^m of Y_(l,-m)
            let i = tri(l, m);
            let (gc, gs) = (Sc::new(a.c[i]).shift(ea), Sc::new(a.s[i]).shift(ea));
            let (hc, hs) = (Sc::new(b.c[i]).shift(eb), Sc::new(b.s[i]).shift(eb));
            let sign = if m % 2 == 0 { 1.0 } else { -1.0 };
            z[l - m] = [gc.add(hs.times(-1.0)).times(sign), hc.add(gs).times(sign)];
            z[l + m] = [gc.add(hs), hc.add(gs.times(-1.0))];
        }
        r.store(l, CANON, &z)?;
    }
    Ok(r)
}

/// The values of an expansion on any grid, also one too small for an analysis.
pub fn synthesize(f: &RealCoeffs, grid: &Grid, cancel: Cancel) -> Result<Vec<f64>, Error> {
    on_grid(canonical(f, cancel)?, grid, cancel)
}

fn on_grid((a, e): (RealCoeffs, i64), grid: &Grid, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let mut four = Fourier::<2>::new(a.lmax, grid.rings.len())?;
    scalar_synthesis(&grid.rings, &a, cancel, &mut |m, first, n, s| four.add(m, first, n, s))?;
    let mut v = to_grid(grid, a.lmax, &four, 0, cancel)?;
    unscale(&mut v, e, cancel)?;
    Ok(v)
}

/// The real and the imaginary part of the values on a grid.
pub fn synthesize_complex(f: &ComplexCoeffs, grid: &Grid, cancel: Cancel) -> Result<(Vec<f64>, Vec<f64>), Error> {
    Ok((on_grid(canonical_part(f, 0, cancel)?, grid, cancel)?, on_grid(canonical_part(f, 1, cancel)?, grid, cancel)?))
}

/// The values at arbitrary points; O(degree^2) operations for each point. In the unnormalised convention at high degree a small value
/// can be lost, without an error, beside coefficients that are beyond f64 when made orthonormal (SPEC.md, section 8).
pub fn synthesize_at(f: &RealCoeffs, points: &Points, cancel: Cancel) -> Result<Vec<f64>, Error> {
    at_points(canonical(f, cancel)?, points, cancel)
}

fn at_points((a, e): (RealCoeffs, i64), points: &Points, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let (rings, phi) = (points.rings()?, points.turns()?);
    let mut out = zeros::<f64>(points.len())?;
    scalar_synthesis(&rings, &a, cancel, &mut |m, first, n, s| {
        for (w, (r, o)) in rings[first..].iter().zip(&mut out[first..]).take(W).enumerate() {
            let x = if r.north.is_some() { n } else { s };
            let (sn, cs) = (m as f64 * phi[first + w]).sin_cos();
            *o += x[0][w] * cs + x[1][w] * sn;
        }
    })?;
    unscale(&mut out, e, cancel)?;
    Ok(out)
}

/// The real and the imaginary part of the values at arbitrary points.
pub fn synthesize_at_complex(f: &ComplexCoeffs, points: &Points, cancel: Cancel) -> Result<(Vec<f64>, Vec<f64>), Error> {
    Ok((at_points(canonical_part(f, 0, cancel)?, points, cancel)?, at_points(canonical_part(f, 1, cancel)?, points, cancel)?))
}

fn canonical_pair(v: &VectorCoeffs, cancel: Cancel) -> Result<(RealCoeffs, RealCoeffs, i64), Error> {
    crate::conv::same(&v.divergence_part, &v.curl_part)?;
    let (mut f, a) = canonical(&v.divergence_part, cancel)?;
    let (mut g, b) = canonical(&v.curl_part, cancel)?;
    let zero = |f: &RealCoeffs| top(&[&f.c, &f.s]) == 0.0;
    let e = if zero(&f) {
        b
    } else if zero(&g) {
        a
    } else {
        a.max(b)
    };
    for (f, d) in [(&mut f, a - e), (&mut g, b - e)] {
        f.c.iter_mut().chain(f.s.iter_mut()).for_each(|x| *x = ldexp(*x, d));
    }
    Ok((f, g, e))
}

/// The tangential field grad s + r x grad t on a grid.
pub fn vector_on_grid(v: &VectorCoeffs, grid: &Grid, cancel: Cancel) -> Result<VectorField, Error> {
    let (f, g, e) = canonical_pair(v, cancel)?;
    let mut four = Fourier::<4>::new(f.lmax, grid.rings.len())?;
    vector_synthesis(&grid.rings, &f, &g, cancel, &mut |m, first, n, s| four.add(m, first, n, s))?;
    let mut theta = to_grid(grid, f.lmax, &four, 0, cancel)?;
    let mut phi = to_grid(grid, f.lmax, &four, 1, cancel)?;
    unscale(&mut theta, e, cancel)?;
    unscale(&mut phi, e, cancel)?;
    Ok(VectorField { theta, phi })
}

/// The tangential field grad s + r x grad t at arbitrary points.
pub fn vector_at(v: &VectorCoeffs, points: &Points, cancel: Cancel) -> Result<VectorField, Error> {
    let (f, g, e) = canonical_pair(v, cancel)?;
    let (rings, turns) = (points.rings()?, points.turns()?);
    let (mut theta, mut phi) = (zeros::<f64>(points.len())?, zeros::<f64>(points.len())?);
    vector_synthesis(&rings, &f, &g, cancel, &mut |m, first, n, s| {
        for w in 0..W.min(rings.len() - first) {
            let i = first + w;
            let x = if rings[i].north.is_some() { n } else { s };
            let (sn, cs) = (m as f64 * turns[i]).sin_cos();
            theta[i] += x[0][w] * cs + x[1][w] * sn;
            phi[i] += x[2][w] * cs + x[3][w] * sn;
        }
    })?;
    unscale(&mut theta, e, cancel)?;
    unscale(&mut phi, e, cancel)?;
    Ok(VectorField { theta, phi })
}

fn gradient_coeffs(f: &RealCoeffs) -> Result<VectorCoeffs, Error> {
    Ok(VectorCoeffs { divergence_part: f.clone(), curl_part: RealCoeffs::zeros(f.lmax, f.conv)? })
}

/// The gradient (df/dq, 1/sin q df/dphi) on a grid.
pub fn gradient_on_grid(f: &RealCoeffs, grid: &Grid, cancel: Cancel) -> Result<VectorField, Error> {
    vector_on_grid(&gradient_coeffs(f)?, grid, cancel)
}

/// The gradient (df/dq, 1/sin q df/dphi) at arbitrary points.
pub fn gradient_at(f: &RealCoeffs, points: &Points, cancel: Cancel) -> Result<VectorField, Error> {
    vector_at(&gradient_coeffs(f)?, points, cancel)
}

/// The potentials s, t of degree <= lmax of a tangential field on a grid. Exact up to rounding when the field is
/// grad s + r x grad t with s, t of degree <= lmax.
pub fn analyze_vector(grid: &Grid, field: &VectorField, lmax: usize, conv: Convention, cancel: Cancel) -> Result<VectorCoeffs, Error> {
    check_grid(grid, lmax)?;
    grid.check(&field.theta)?;
    grid.check(&field.phi)?;
    let rings = &grid.rings;
    let e = top_exponent(grid, &[&field.theta, &field.phi]);
    let mut four = Fourier::<4>::new(lmax, rings.len())?;
    from_grid(grid, lmax, &field.theta, e, &mut four, 0, cancel)?;
    from_grid(grid, lmax, &field.phi, e, &mut four, 1, cancel)?;
    let (mut f, mut g) = (RealCoeffs::zeros(lmax, CANON)?, RealCoeffs::zeros(lmax, CANON)?);
    let seeds = sectoral(lmax)?;
    let mut out = zeros::<[f64; 8]>(lmax + 1)?;
    let mut pace = Pace::new(cancel);
    // the transpose of `vector_synthesis`
    for k in 0..=lmax {
        poll(cancel)?;
        let col = Column::new(lmax, seeds[k], k)?;
        out.iter_mut().for_each(|x| *x = [0.0; 8]);
        for (b, block) in rings.chunks(W).enumerate() {
            pace.step(16 * (lmax - k) + 512)?;
            let (s, t) = lanes(block);
            let mut x = [[[0.0; W]; 8]; 2];
            if k < lmax {
                gather(&four, k + 1, b * W, block.len(), &mut x, 0);
            }
            if k > 0 {
                gather(&four, k - 1, b * W, block.len(), &mut x, 4);
            }
            col.anal::<8>(&s, &t, &x, &mut out[..=lmax - k]);
        }
        let mut take = |l: usize, m: usize, from: usize, d: f64, q: f64| {
            let i = tri(l, m);
            if l >= k && d != 0.0 {
                let c = &out[l - k][from..];
                f.c[i] += d * c[0];
                f.s[i] += d * c[1];
                g.c[i] += d * c[2];
                g.s[i] += d * c[3];
            }
            if l > k && q != 0.0 {
                let c = &out[l - 1 - k][from..];
                g.s[i] -= q * c[0];
                g.c[i] += q * c[1];
                f.s[i] += q * c[2];
                f.c[i] -= q * c[3];
            }
        };
        for l in k + 1..=lmax {
            take(l, k + 1, 0, d_up(l, k + 1), q_up(l, k + 1));
        }
        if k > 0 {
            for l in k..=lmax {
                take(l, k - 1, 4, d_down(l, k - 1), q_down(l, k - 1));
            }
        }
    }
    for h in [&mut f, &mut g] {
        for l in 0..=lmax {
            let y = if l == 0 { 0.0 } else { 1.0 / (l * (l + 1)) as f64 };
            h.c[tri(l, 0)..tri(l + 1, 0)].iter_mut().for_each(|x| *x *= y);
            h.s[tri(l, 0)..tri(l + 1, 0)].iter_mut().for_each(|x| *x *= y);
            h.s[tri(l, 0)] = 0.0;
        }
    }
    Ok(VectorCoeffs { divergence_part: finish(f, e, conv, cancel)?, curl_part: finish(g, e, conv, cancel)? })
}
