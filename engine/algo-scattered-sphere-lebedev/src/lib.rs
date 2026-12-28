//! Quadrature on the unit sphere of R^3: Lebedev's rules (degrees 3 to 131), spherical t-designs and
//! products of Gauss-Legendre and trapezoid rules.  Definitions, errors and proofs: SPEC.md.

mod gauss;
#[allow(dead_code)]
#[path = "shared/dd.rs"]
mod dd;
mod orbit;
mod tables;

/// Polled between orbits, nodes and pieces of long loops; true stops the call with [`Error::Cancelled`].
pub type Cancel<'a> = &'a mut dyn FnMut() -> bool;

/// Largest number of Gauss-Legendre nodes: a bound of the arithmetic.  The node nearest to 1 is 2.9/n^2 away from it, here still
/// 90 spacings of doubles, so that Newton's method in doubles can find it (SPEC.md, "Errors and limits").
pub const POLAR_MAX: usize = 1 << 24;
/// Largest number of longitudes: four times half of it, an index of `gauss::unit`, fits 32 bits.
pub const AZIMUTHAL_MAX: usize = (1 << 31) - 1;
/// Largest strength of [`design`]: the last one in the table.
pub const DESIGN_MAX: u32 = 40;

/// Nodes (x, y, z) and weights; the weights sum to the area 4 pi, up to rounding.
#[derive(Clone, Debug, PartialEq)]
pub struct Rule {
    /// Every polynomial in x, y, z of at most this degree is integrated exactly by the exact rule next to this one.
    pub degree: u32,
    pub x: Vec<f64>,
    pub y: Vec<f64>,
    pub z: Vec<f64>,
    pub w: Vec<f64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// There is no Lebedev rule of this degree here; [`lebedev_degrees`] lists them.
    Degree(i64),
    /// A size or strength that is zero (they are unsigned; a negative Lebedev degree gives [`Error::Degree`]).
    Empty,
    /// More than [`POLAR_MAX`] polar nodes or [`AZIMUTHAL_MAX`] longitudes, more points than a usize counts, or a strength above
    /// [`DESIGN_MAX`].
    TooLarge,
    /// The memory for the result was refused.
    Memory,
    /// `cancel` returned true.
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Degree(n) => write!(f, "no Lebedev rule of degree {n}; the degrees are 3, 5, ..., 31, 35, 41, ..., 131 (every sixth from 35)"),
            Error::Empty => f.write_str("the size of a rule must be positive"),
            Error::TooLarge => f.write_str("the rule is too large"),
            Error::Memory => f.write_str("out of memory"),
            Error::Cancelled => f.write_str("cancelled"),
        }
    }
}

impl std::error::Error for Error {}

pub type Result<T> = std::result::Result<T, Error>;

impl Rule {
    pub(crate) fn with_capacity(degree: u32, n: usize) -> Result<Rule> {
        Ok(Rule { degree, x: reserve(n)?, y: reserve(n)?, z: reserve(n)?, w: reserve(n)? })
    }

    #[inline]
    pub(crate) fn push(&mut self, p: [f64; 3], w: f64) {
        self.x.push(p[0]);
        self.y.push(p[1]);
        self.z.push(p[2]);
        self.w.push(w);
    }

    /// Number of points.
    pub fn len(&self) -> usize {
        self.w.len()
    }

    pub fn is_empty(&self) -> bool {
        self.w.is_empty()
    }
}

/// Err(Cancelled) if `cancel` says so.
pub(crate) fn poll(cancel: Cancel) -> Result<()> {
    if cancel() {
        Err(Error::Cancelled)
    } else {
        Ok(())
    }
}

pub(crate) fn reserve(n: usize) -> Result<Vec<f64>> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| Error::Memory)?;
    Ok(v)
}

/// The degrees for which [`lebedev_rule`] has a rule, ascending.
pub fn lebedev_degrees() -> impl Iterator<Item = u32> {
    tables::LEBEDEV.iter().map(|r| r.0)
}

/// The smallest degree of a Lebedev rule that is at least `degree`.
pub fn lebedev_degree_at_least(degree: u32) -> Option<u32> {
    lebedev_degrees().find(|&n| n >= degree)
}

/// Lebedev's rule of degree `n`, points in the order of SciPy's `lebedev_rule(n)`.
pub fn lebedev_rule(n: i64, cancel: Cancel) -> Result<Rule> {
    let (degree, orbits) = tables::LEBEDEV.iter().find(|r| i64::from(r.0) == n).ok_or(Error::Degree(n))?;
    let size = orbits.iter().map(|o| orbit::size(o.0)).sum();
    let mut rule = Rule::with_capacity(*degree, size)?;
    for &(kind, x, y, z, w) in *orbits {
        poll(cancel)?;
        orbit::octahedral(&mut rule, kind, [x, y, z], w);
    }
    Ok(rule)
}

/// A spherical design: equal weights 4 pi/N, exact to degree at least `t`, for 1 <= t <= [`DESIGN_MAX`].
/// `degree` of the result is the strength that is proved, which can be larger than `t`.
pub fn design(t: u32, cancel: Cancel) -> Result<Rule> {
    if t == 0 {
        return Err(Error::Empty);
    }
    if t > DESIGN_MAX {
        return Err(Error::TooLarge);
    }
    if t <= 7 {
        return orbit::small_design(t);
    }
    let (degree, orbits) = tables::DESIGN.iter().find(|r| r.0 >= t).ok_or(Error::TooLarge)?;
    let n = 12 * orbits.len();
    let mut rule = Rule::with_capacity(*degree, n)?;
    let w = dd::Dw::new(4.0 * std::f64::consts::PI, 4.0 * gauss::PI_LO).div_f64(n as f64).to_f64();
    for &p in *orbits {
        poll(cancel)?;
        orbit::tetrahedral(&mut rule, p, w);
    }
    Ok(rule)
}

/// The product of the `polar`-point Gauss-Legendre rule in z and the `azimuthal`-point trapezoid rule in the
/// longitude: degree min(2 polar - 1, azimuthal - 1).  Rings by ascending z, on each the longitudes 2 pi j/azimuthal.
pub fn product_rule(polar: usize, azimuthal: usize, cancel: Cancel) -> Result<Rule> {
    if polar == 0 || azimuthal == 0 {
        return Err(Error::Empty);
    }
    let n = polar.checked_mul(azimuthal).ok_or(Error::TooLarge)?;
    if polar > POLAR_MAX || azimuthal > AZIMUTHAL_MAX {
        return Err(Error::TooLarge);
    }
    gauss::product(polar, azimuthal, n, cancel)
}

/// The smallest [`product_rule`] of degree at least `degree`: (degree/2 + 1) (degree + 1) points.
pub fn product_rule_of_degree(degree: u32, cancel: Cancel) -> Result<Rule> {
    let d = usize::try_from(degree).map_err(|_| Error::TooLarge)?;
    product_rule(d / 2 + 1, d.checked_add(1).ok_or(Error::TooLarge)?, cancel)
}

/// Nodes (ascending) and weights of the n-point Gauss-Legendre rule on [-1, 1], 1 <= n <= [`POLAR_MAX`].
pub fn gauss_legendre(n: usize, cancel: Cancel) -> Result<(Vec<f64>, Vec<f64>)> {
    if n == 0 {
        return Err(Error::Empty);
    }
    if n > POLAR_MAX {
        return Err(Error::TooLarge);
    }
    let half = gauss::half_rule(n, cancel)?;
    let (mut x, mut w) = (reserve(n)?, reserve(n)?);
    for i in 0..n {
        let (r, sign) = gauss::ring(&half, n, i);
        x.push(sign * r.z.to_f64());
        w.push(r.w.to_f64());
    }
    Ok((x, w))
}
