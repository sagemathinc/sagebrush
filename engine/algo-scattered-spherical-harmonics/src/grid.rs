//! Grids on the sphere with quadrature weights.
use crate::legendre::{ring, Lane, W};
use crate::scaled::Sc;
use crate::{zeros, Cancel, Error, Pace, MAX_LATITUDES, MAX_LONGITUDES, MAX_VALUES};
use std::f64::consts::PI;

/// The colatitudes of a grid with n latitudes (SPEC.md, section 3).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GridKind {
    /// The zeros of P_n(cos q).
    GaussLegendre,
    /// q_j = pi j/n, j = 0..n-1: the points of Driscoll and Healy, north pole included (weight 0), south pole not.
    DriscollHealy,
    /// q_j = pi (j + 1/2)/n, j = 0..n-1: the shifted equiangular points of Kostelec and Rockmore.
    Equiangular,
    /// q_j = pi j/(n-1), j = 0..n-1: both poles included.
    ClenshawCurtis,
}

/// A pair of latitudes q and pi - q, or a single one.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Ring {
    pub north: Option<usize>,
    pub south: Option<usize>,
    pub s: f64,
    pub t: f64,
}

/// sin and 1 - cos of up to eight rings, filled up with the pole.
pub(crate) fn lanes(r: &[Ring]) -> (Lane, Lane) {
    let (mut s, mut t) = ([0.0; W], [0.0; W]);
    for (i, r) in r.iter().take(W).enumerate() {
        (s[i], t[i]) = (r.s, r.t);
    }
    (s, t)
}

/// A product grid: `nlat` colatitudes (from north to south) times `nlon` equidistant longitudes lon0 + 2 pi k/nlon.
/// Values on a grid are stored row by row, a row for each colatitude.
#[derive(Debug, Clone)]
pub struct Grid {
    kind: GridKind,
    nlon: usize,
    lon0: f64,
    theta: Vec<f64>,
    weight: Vec<f64>,
    pub(crate) rings: Vec<Ring>,
}

impl Grid {
    /// `lon0`: the first longitude, in radians.
    pub fn new(kind: GridKind, nlat: usize, nlon: usize, lon0: f64, cancel: Cancel) -> Result<Grid, Error> {
        let least = if matches!(kind, GridKind::DriscollHealy | GridKind::ClenshawCurtis) { 2 } else { 1 };
        if nlat < least || nlon == 0 || nlat > MAX_LATITUDES || nlon > MAX_LONGITUDES {
            return Err(Error::GridShape);
        }
        if nlat > MAX_VALUES / nlon {
            return Err(Error::TooLarge);
        }
        if !lon0.is_finite() {
            return Err(Error::Parameter("lon0 must be finite"));
        }
        let n = nlat;
        let mut theta = zeros::<f64>(n)?;
        let mut weight = zeros::<f64>(n)?;
        let mut rings = Vec::new();
        rings.try_reserve_exact(n / 2 + 1).map_err(|_| Error::Memory)?;
        // the colatitude pi num/den of the northern half; the equator exactly
        let angle = |num: usize, den: usize| if 2 * num == den { 0.5 * PI } else { PI * (num as f64 / den as f64) };
        let mut pace = Pace::new(cancel);
        for j in 0..n {
            pace.step(if kind == GridKind::GaussLegendre { 20 * n } else { 1 })?;
            let mirror = if kind == GridKind::DriscollHealy { (n - j) % n } else { n - 1 - j };
            if mirror < j && !(kind == GridKind::DriscollHealy && j == 0) {
                break;
            }
            let (q, w) = match kind {
                GridKind::GaussLegendre => gauss_node(n, j)?,
                GridKind::DriscollHealy => (angle(j, n), 0.0),
                GridKind::Equiangular => (angle(2 * j + 1, 2 * n), 0.0),
                GridKind::ClenshawCurtis => (angle(j, n - 1), 0.0),
            };
            let (_, mut s, mut t) = ring(q);
            if q == 0.5 * PI {
                (s, t) = (1.0, 1.0);
            }
            let single = mirror == j || (kind == GridKind::DriscollHealy && j == 0);
            (theta[j], weight[j]) = (q, w);
            if !single {
                (theta[mirror], weight[mirror]) = (PI - q, w);
            }
            rings.push(Ring { north: Some(j), south: (!single).then_some(mirror), s, t });
        }
        if kind != GridKind::GaussLegendre {
            equiangular_weights(kind, &mut weight, &mut pace)?;
        } else if theta.windows(2).any(|v| v[0] >= v[1]) {
            return Err(Error::Convergence);
        }
        Ok(Grid { kind, nlon, lon0, theta, weight, rings })
    }

    /// The smallest usual grid of this kind for degree `lmax`: 2 lmax + 1 longitudes and lmax + 1 (Gauss-Legendre),
    /// 2 lmax + 2 (Driscoll-Healy, equiangular) or 2 lmax + 1, at least 2 (Clenshaw-Curtis) latitudes.
    pub fn for_degree(kind: GridKind, lmax: usize, cancel: Cancel) -> Result<Grid, Error> {
        crate::conv::check_degree(lmax)?;
        let nlat = match kind {
            GridKind::GaussLegendre => lmax + 1,
            GridKind::DriscollHealy | GridKind::Equiangular => 2 * lmax + 2,
            GridKind::ClenshawCurtis => (2 * lmax + 1).max(2),
        };
        Grid::new(kind, nlat, 2 * lmax + 1, 0.0, cancel)
    }

    pub fn kind(&self) -> GridKind {
        self.kind
    }
    pub fn nlat(&self) -> usize {
        self.theta.len()
    }
    pub fn nlon(&self) -> usize {
        self.nlon
    }
    /// The colatitudes in radians, increasing.
    pub fn colatitudes(&self) -> &[f64] {
        &self.theta
    }
    /// The longitudes in radians, each sum rounded to f64: for a huge `lon0` they lose digits, the transforms don't.
    pub fn longitudes(&self) -> Vec<f64> {
        (0..self.nlon).map(|k| self.lon0 + 2.0 * PI * (k as f64 / self.nlon as f64)).collect()
    }
    /// The weights of the latitudes for the integral over x = cos q; their sum is 2.
    pub fn weights(&self) -> &[f64] {
        &self.weight
    }
    pub(crate) fn lon0(&self) -> f64 {
        self.lon0
    }

    /// The largest d such that the latitude weights integrate every polynomial in cos q of degree <= d exactly.
    pub fn exact_degree(&self) -> usize {
        let n = self.nlat();
        match self.kind {
            GridKind::GaussLegendre => 2 * n - 1,
            // an interpolation rule with k symmetric nodes: degree k - 1, and k if k is odd
            GridKind::DriscollHealy => (n - 1) - usize::from(n % 2 == 1),
            GridKind::Equiangular | GridKind::ClenshawCurtis => n - usize::from(n % 2 == 0),
        }
    }

    /// The largest L such that `analyze` is exact for functions of degree <= L.
    pub fn max_degree(&self) -> usize {
        (self.exact_degree() / 2).min((self.nlon - 1) / 2)
    }

    pub(crate) fn check(&self, v: &[f64]) -> Result<(), Error> {
        let n = self.nlat() * self.nlon;
        if v.len() != n {
            return Err(Error::Length { expected: n, got: v.len() });
        }
        match v.iter().position(|x| !x.is_finite()) {
            Some(index) => Err(Error::NonFinite { index }),
            None => Ok(()),
        }
    }

    /// The integral over the sphere by the grid weights; exact when the function has degree <= `exact_degree` and < `nlon`.
    pub fn integral(&self, values: &[f64]) -> Result<f64, Error> {
        self.check(values)?;
        self.sum(values.iter().map(|&x| (x, 1.0))).finite()
    }

    /// The integral divided by 4 pi.
    pub fn mean(&self, values: &[f64]) -> Result<f64, Error> {
        self.check(values)?;
        self.sum(values.iter().map(|&x| (x, 1.0))).times(1.0 / (4.0 * PI)).finite()
    }

    /// The integral of f g by the grid weights.
    pub fn inner_product(&self, f: &[f64], g: &[f64]) -> Result<f64, Error> {
        self.check(f)?;
        self.check(g)?;
        self.sum(f.iter().zip(g).map(|(&a, &b)| (a, b))).finite()
    }

    /// sum of weight * a * b with Neumaier's compensation, in units of the largest product a b (not of the largest a and the largest b:
    /// where one is large the other can be small). Rows with weight 0 (the pole of Driscoll and Healy's grid) don't count.
    fn sum(&self, v: impl Iterator<Item = (f64, f64)> + Clone) -> Sc {
        let v = v.enumerate().map(|(i, (a, b))| (self.weight[i / self.nlon], Sc::new(a).times(b))).filter(|x| x.0 != 0.0);
        let Some(e) = v.clone().filter_map(|x| x.1.exponent()).max() else { return Sc::default() };
        let (mut s, mut c) = (0.0f64, 0.0f64);
        for (w, p) in v {
            let x = w * p.at(e);
            let y = s + x;
            c += if s.abs() >= x.abs() { (s - y) + x } else { (x - y) + s };
            s = y;
        }
        Sc::new((s + c) * (2.0 * PI / self.nlon as f64)).shift(e)
    }
}

/// The j-th zero (from the north, j < (n+1)/2) of P_n(cos q) and its Gauss-Legendre weight 2/(dP_n/dq)^2, by Newton's method in q.
fn gauss_node(n: usize, j: usize) -> Result<(f64, f64), Error> {
    if 2 * j + 1 == n {
        let (_, d) = legendre_p(n, 1.0, 1.0);
        return Ok((0.5 * PI, 2.0 / (d * d)));
    }
    // the zero of the first term of the asymptotic expansion, DLMF 18.15.12
    let mut q = PI * ((4 * j + 3) as f64 / (4 * n + 2) as f64);
    for _ in 0..20 {
        let (_, s, t) = ring(q);
        let (p, d) = legendre_p(n, s, t);
        let step = p / d;
        q -= step;
        if !(q > 0.0 && q < 0.5 * PI) {
            return Err(Error::Convergence);
        }
        // the error after a step is about the square of the step
        if step.abs() <= 1e-9 * q {
            let (_, s, t) = ring(q);
            let (_, d) = legendre_p(n, s, t);
            return Ok((q, 2.0 / (d * d)));
        }
    }
    Err(Error::Convergence)
}

/// P_n(cos q) and its q-derivative from s = sin q > 0 and t = 1 - cos q.
fn legendre_p(n: usize, s: f64, t: f64) -> (f64, f64) {
    let (mut p, mut e) = (1.0, 0.0);
    for l in 0..n {
        let c = 1.0 / (l + 1) as f64;
        e = (l as f64 * e - (2 * l + 1) as f64 * t * p) * c;
        p += e;
    }
    // dP/dq = -n (P_(n-1) - cos q P_n)/sin q and P_(n-1) = P_n - e
    (p, -(n as f64) * (t * p - e) / s)
}

/// The weights of the interpolation rules on equidistant colatitudes (Waldvogel 2006, equations 2.3 and 2.4).
fn equiangular_weights(kind: GridKind, w: &mut [f64], pace: &mut Pace) -> Result<(), Error> {
    let len = w.len();
    let n = if kind == GridKind::ClenshawCurtis { len - 1 } else { len };
    if n == 1 {
        w.iter_mut().for_each(|x| *x = 2.0 / len as f64);
        return Ok(());
    }
    // cos(pi i/n) and sin(pi i/n) for i < 2n
    let mut table = zeros::<crate::fft::C>(2 * n)?;
    for (i, z) in table.iter_mut().enumerate() {
        *z = crate::fft::root(i, 2 * n).conj();
    }
    let nf = n as f64;
    for k in 0..len.div_ceil(2).max(n / 2 + 1).min(len) {
        pace.step(4 * n)?;
        let mut sum = 0.0;
        for j in (1..=n / 2).rev() {
            let d = (4 * j * j - 1) as f64;
            sum += match kind {
                GridKind::DriscollHealy => table[(2 * j - 1) * k % (2 * n)].im / (2 * j - 1) as f64,
                GridKind::ClenshawCurtis => {
                    let b = if 2 * j == n { 1.0 } else { 2.0 };
                    b / d * table[2 * j * k % (2 * n)].re
                }
                _ => 2.0 / d * table[j * (2 * k + 1) % (2 * n)].re,
            };
        }
        let x = match kind {
            GridKind::DriscollHealy => 4.0 / nf * table[k].im * sum,
            GridKind::ClenshawCurtis => (if k == 0 { 1.0 } else { 2.0 }) / nf * (1.0 - sum),
            _ => 2.0 / nf * (1.0 - sum),
        };
        w[k] = x;
        let mirror = if kind == GridKind::DriscollHealy { (n - k) % n } else { len - 1 - k };
        w[mirror] = x;
    }
    Ok(())
}
