//! Periodic problems u_t = L u + G N(t, u) in one and two dimensions by Fourier series: L and G are multipliers,
//! N is evaluated at the grid points.

use crate::cx::{all_finite, c64, check_size, poll, C64, Cancel, Error};
use crate::fft::{Fft, RealFft};
use crate::fixed::{integrate_projected, Method, Options, Solution};
use crate::linear::Diagonal;

/// The grid points x0 + i lx/nx, y0 + j ly/ny; one dimension is ny = 1. A value at (i, j) has index i + j nx.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Grid {
    pub nx: usize,
    pub ny: usize,
    pub lx: f64,
    pub ly: f64,
    pub x0: f64,
    pub y0: f64,
}

impl Grid {
    pub fn line(nx: usize, x0: f64, lx: f64) -> Grid {
        Grid { nx, ny: 1, lx, ly: 1.0, x0, y0: 0.0 }
    }
    pub fn plane(nx: usize, ny: usize, lx: f64, ly: f64) -> Grid {
        Grid { nx, ny, lx, ly, x0: 0.0, y0: 0.0 }
    }
    pub fn points(&self) -> usize {
        self.nx.saturating_mul(self.ny)
    }
    /// The values f(x, y) at the grid points.
    pub fn sample(&self, f: impl Fn(f64, f64) -> f64) -> Vec<f64> {
        let mut v = Vec::new();
        if check_size(&[self.nx, self.ny]).is_ok() {
            for j in 0..self.ny {
                for i in 0..self.nx {
                    v.push(f(self.x0 + self.lx * i as f64 / self.nx as f64, self.y0 + self.ly * j as f64 / self.ny as f64));
                }
            }
        }
        v
    }
}

/// A real unknown (one array of values), or a complex one (two arrays: real parts, imaginary parts).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Field {
    Real,
    Complex,
}

/// Which modes |m| <= K of a direction with n points are kept.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Dealias {
    /// all; the products of N are aliased, and the result carries a note
    Off,
    /// the 2/3 rule, 3 K < n: exact for quadratic N, a note for others
    TwoThirds,
    /// (d + 1) K < n for a polynomial N of degree d: exact
    Full,
}

/// What a caller should know about a result.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Note {
    /// products are aliased: no modes were removed, or fewer than the degree of N needs, or N isn't polynomial
    Aliasing,
    /// the initial values had modes that were removed (more than 1e-12 of their norm)
    InitialModesRemoved,
}

/// `(t, values, out)`: the values of N at the grid points, array by array
type PointNonlinearity = Box<dyn Fn(f64, &[Vec<f64>], &mut [Vec<f64>])>;

/// A periodic problem.
pub struct Spectral {
    grid: Grid,
    fields: Vec<Field>,
    /// L per kept mode, field after field, and G with the removed modes set to 0
    linear: Vec<C64>,
    prefactor: Vec<C64>,
    mask: Vec<bool>,
    aliased: bool,
    nonlinearity: PointNonlinearity,
    real_x: Option<RealFft>,
    fx: Option<Fft>,
    fy: Fft,
}

/// What [`Spectral::solve`] returns.
#[derive(Clone, Debug)]
pub struct SpectralSolution {
    /// values at the grid points: \[time\]\[array\]\[point\]
    pub values: Vec<Vec<Vec<f64>>>,
    /// the integrator's record; its states are the Fourier coefficients
    pub run: Solution<C64>,
    pub notes: Vec<Note>,
}

/// Signed mode number of index i, and whether it is the unpaired one n/2.
fn mode(i: usize, n: usize) -> (i64, bool) {
    if 2 * i <= n {
        (i as i64, 2 * i == n)
    } else {
        (i as i64 - n as i64, false)
    }
}

impl Spectral {
    /// `linear(field, kx, ky)` and `prefactor(field, kx, ky)` are the multipliers at the wave numbers
    /// kx = 2 pi m/lx, ky = 2 pi m'/ly. At the unpaired mode n/2 the mean over both signs is used, so odd
    /// derivatives vanish there. For a real field f(-k) must be the conjugate of f(k). `degree` is that of N as a
    /// polynomial in the unknowns, `None` if it isn't one.
    pub fn new(
        grid: Grid,
        fields: &[Field],
        linear: &dyn Fn(usize, f64, f64) -> C64,
        prefactor: &dyn Fn(usize, f64, f64) -> C64,
        degree: Option<usize>,
        dealias: Dealias,
        nonlinearity: PointNonlinearity,
    ) -> Result<Spectral, Error> {
        if grid.nx == 0 || grid.ny == 0 || fields.is_empty() {
            return Err(Error::BadInput("a grid has points and a problem has fields"));
        }
        if !(grid.lx > 0.0 && grid.lx.is_finite() && grid.ly > 0.0 && grid.ly.is_finite() && grid.x0.is_finite() && grid.y0.is_finite()) {
            return Err(Error::BadInput("lengths are positive and finite"));
        }
        check_size(&[grid.nx, grid.ny, fields.len(), 2])?;
        let need = match (dealias, degree) {
            (Dealias::Off, _) => 1,
            (Dealias::TwoThirds, _) => 3,
            (Dealias::Full, Some(d)) => d.max(1).checked_add(1).ok_or(Error::TooLarge)?,
            (Dealias::Full, None) => return Err(Error::BadInput("full dealiasing needs the degree of N")),
        };
        let aliased = match degree {
            Some(0 | 1) => false,
            Some(2) => dealias == Dealias::Off,
            Some(_) => dealias != Dealias::Full,
            None => true,
        };
        let keep = |m: i64, n: usize| need == 1 || (m.unsigned_abs() as u128) * (need as u128) < n as u128;
        let mut s = Spectral {
            grid,
            fields: fields.to_vec(),
            linear: Vec::new(),
            prefactor: Vec::new(),
            mask: Vec::new(),
            aliased,
            nonlinearity,
            real_x: if fields.contains(&Field::Real) { Some(RealFft::new(grid.nx)?) } else { None },
            fx: if fields.contains(&Field::Complex) { Some(Fft::new(grid.nx)?) } else { None },
            fy: Fft::new(grid.ny)?,
        };
        let tau = 2.0 * std::f64::consts::PI;
        for (f, &kind) in fields.iter().enumerate() {
            for j in 0..grid.ny {
                for i in 0..s.columns(kind) {
                    let ((mx, ux), (my, uy)) = (mode(i, grid.nx), mode(j, grid.ny));
                    let at = |g: &dyn Fn(usize, f64, f64) -> C64, sign: f64| {
                        let (kx, ky) = (sign * tau * mx as f64 / grid.lx, sign * tau * my as f64 / grid.ly);
                        let mut v = g(f, kx, ky);
                        if ux {
                            v = v + g(f, -kx, ky);
                        }
                        if uy {
                            v = v + g(f, kx, -ky);
                        }
                        if ux && uy {
                            v = v + g(f, -kx, -ky);
                        }
                        let c = if ux { 0.5 } else { 1.0 } * if uy { 0.5 } else { 1.0 };
                        c64(v.re * c, v.im * c)
                    };
                    let (l, p) = (at(linear, 1.0), at(prefactor, 1.0));
                    if !l.is_finite() || !p.is_finite() {
                        return Err(Error::BadInput("a multiplier is not finite"));
                    }
                    if kind == Field::Real {
                        for (g, v) in [(linear, l), (prefactor, p)] {
                            if (at(g, -1.0) - v.conj()).abs() > 1e-12 * v.abs() {
                                return Err(Error::BadInput("a real field needs multipliers with f(-k) = conj f(k)"));
                            }
                        }
                    }
                    let k = keep(mx, grid.nx) && keep(my, grid.ny);
                    s.mask.push(k);
                    // a removed mode stays 0, whatever its symbol: it can't overflow either
                    s.linear.push(if k { l } else { C64::default() });
                    s.prefactor.push(if k { p } else { C64::default() });
                }
            }
        }
        Ok(s)
    }

    pub fn grid(&self) -> Grid {
        self.grid
    }

    fn columns(&self, f: Field) -> usize {
        match f {
            Field::Real => self.grid.nx / 2 + 1,
            Field::Complex => self.grid.nx,
        }
    }

    /// transforms every column of length ny
    fn columns_transform(&self, c: &mut [C64], width: usize, inverse: bool, cancel: Cancel) -> Result<(), Error> {
        if self.grid.ny > 1 {
            let mut col = vec![C64::default(); self.grid.ny];
            for i in 0..width {
                poll(cancel)?;
                for (v, r) in col.iter_mut().zip(c.chunks_exact(width)) {
                    *v = r[i];
                }
                self.fy.transform_polled(&mut col, inverse, cancel)?;
                for (v, r) in col.iter().zip(c.chunks_exact_mut(width)) {
                    r[i] = *v;
                }
            }
        }
        Ok(())
    }

    /// Of a real field the columns kx = 0 and kx = nx/2 hold both c(k) and c(-k) = conj c(k). The inverse transform
    /// drops what violates this, so N doesn't see it, and a growing mode of L would amplify it without limit: it is
    /// removed after every step.
    fn make_real(&self, c: &mut [C64]) {
        let ny = self.grid.ny;
        let mut first = 0;
        for &f in &self.fields {
            let w = self.columns(f);
            if f == Field::Real {
                for x in [0, w - 1] {
                    for y in 0..=ny / 2 {
                        let (a, b) = (first + x + w * y, first + x + w * ((ny - y) % ny));
                        if a == b {
                            c[a].im = 0.0;
                        } else {
                            let m = c64(0.5 * c[a].re + 0.5 * c[b].re, 0.5 * c[a].im - 0.5 * c[b].im);
                            c[a] = m;
                            c[b] = m.conj();
                        }
                    }
                }
            }
            first += w * ny;
        }
    }

    /// The Fourier coefficients (mean value = coefficient 0) of the values, field after field. For a real field only
    /// the modes 0..=nx/2 in x are stored; index = mode in x + (columns) * mode in y.
    pub fn coefficients(&self, values: &[Vec<f64>]) -> Result<Vec<C64>, Error> {
        if !values.iter().all(|v| all_finite(v)) {
            return Err(Error::BadInput("a value is not finite"));
        }
        let c = self.forward(values, None)?;
        if all_finite(&c) { Ok(c) } else { Err(Error::Overflow) }
    }

    fn forward(&self, values: &[Vec<f64>], cancel: Cancel) -> Result<Vec<C64>, Error> {
        let arrays: usize = self.fields.iter().map(|f| if *f == Field::Real { 1 } else { 2 }).sum();
        let (nx, pts) = (self.grid.nx, self.grid.points());
        if values.len() != arrays || values.iter().any(|v| v.len() != pts) {
            return Err(Error::BadInput("one array of nx*ny values per real field, two per complex field"));
        }
        let mut out = Vec::with_capacity(self.linear.len());
        let mut a = 0;
        for &f in &self.fields {
            let first = out.len();
            if let (Field::Real, Some(p)) = (f, &self.real_x) {
                for row in values[a].chunks_exact(nx) {
                    poll(cancel)?;
                    out.extend(p.forward(row, cancel)?);
                }
                a += 1;
            } else if let Some(p) = &self.fx {
                for (re, im) in values[a].chunks_exact(nx).zip(values[a + 1].chunks_exact(nx)) {
                    let mut z: Vec<C64> = re.iter().zip(im).map(|(&x, &y)| c64(x, y)).collect();
                    poll(cancel)?;
                    p.transform_polled(&mut z, false, cancel)?;
                    out.extend(z);
                }
                a += 2;
            }
            self.columns_transform(&mut out[first..], self.columns(f), false, cancel)?;
        }
        let s = 1.0 / pts as f64;
        out.iter_mut().for_each(|v| *v = c64(v.re * s, v.im * s));
        Ok(out)
    }

    /// The values at the grid points of given coefficients (the inverse of [`Spectral::coefficients`]).
    pub fn values(&self, coefficients: &[C64]) -> Result<Vec<Vec<f64>>, Error> {
        if !all_finite(coefficients) {
            return Err(Error::BadInput("a coefficient is not finite"));
        }
        let v = self.backward(coefficients, None)?;
        if v.iter().all(|a| all_finite(a)) { Ok(v) } else { Err(Error::Overflow) }
    }

    fn backward(&self, coefficients: &[C64], cancel: Cancel) -> Result<Vec<Vec<f64>>, Error> {
        if coefficients.len() != self.linear.len() {
            return Err(Error::BadInput("the coefficients have another length"));
        }
        let (nx, pts) = (self.grid.nx, self.grid.points());
        let mut out = Vec::new();
        let mut first = 0;
        for &f in &self.fields {
            let w = self.columns(f);
            let mut c = coefficients[first..first + w * self.grid.ny].to_vec();
            first += c.len();
            self.columns_transform(&mut c, w, true, cancel)?;
            if let (Field::Real, Some(p)) = (f, &self.real_x) {
                let mut v = vec![0.0; pts];
                for (row, o) in c.chunks_exact(w).zip(v.chunks_exact_mut(nx)) {
                    poll(cancel)?;
                    p.inverse(row, o, cancel)?;
                }
                out.push(v);
            } else if let Some(p) = &self.fx {
                let (mut re, mut im) = (Vec::with_capacity(pts), Vec::with_capacity(pts));
                for row in c.chunks_exact(w) {
                    let mut z = row.to_vec();
                    poll(cancel)?;
                    p.transform_polled(&mut z, true, cancel)?;
                    re.extend(z.iter().map(|v| v.re));
                    im.extend(z.iter().map(|v| v.im));
                }
                out.push(re);
                out.push(im);
            }
        }
        Ok(out)
    }

    /// Integrates from the values `u0` at t0 with step h; the outputs and their times are those of
    /// [`crate::integrate`].
    /// The computed system is the one for the kept modes: with dealiasing the other modes of u0 are removed first.
    pub fn solve(&self, method: Method, u0: &[Vec<f64>], t0: f64, outs: &[f64], h: f64, opt: &Options) -> Result<SpectralSolution, Error> {
        let mut c = self.coefficients(u0)?;
        let mut notes = Vec::new();
        if self.aliased {
            notes.push(Note::Aliasing);
        }
        let all = crate::cx::norm2(&c);
        let removed: Vec<C64> = c.iter().zip(&self.mask).filter(|(_, &k)| !k).map(|(&v, _)| v).collect();
        if crate::cx::norm2(&removed) > 1e-12 * all {
            notes.push(Note::InitialModesRemoved);
        }
        for (v, &k) in c.iter_mut().zip(&self.mask) {
            if !k {
                *v = C64::default();
            }
        }
        self.make_real(&mut c);
        let lin = Diagonal::new(self.linear.clone())?;
        // the integrator has no word for a stop inside N
        let stopped = std::cell::Cell::new(false);
        let mut n = |t: f64, c: &[C64], out: &mut [C64]| {
            // the lengths always agree; if they didn't, NaN would stop the integration
            let r = self.backward(c, opt.cancel).and_then(|v| {
                let mut w = vec![vec![0.0; self.grid.points()]; v.len()];
                (self.nonlinearity)(t, &v, &mut w);
                self.forward(&w, opt.cancel)
            });
            match r {
                Ok(w) => {
                    for ((o, &x), &p) in out.iter_mut().zip(&w).zip(&self.prefactor) {
                        // a zero multiplier gives exactly 0 (not NaN) also where N overflowed elsewhere
                        *o = if p == C64::default() { p } else { p * x };
                    }
                }
                Err(e) => {
                    stopped.set(stopped.get() || e == Error::Cancelled);
                    out.iter_mut().for_each(|o| *o = c64(f64::NAN, 0.0));
                }
            }
        };
        let run = integrate_projected(method, &lin, &mut n, &|c| self.make_real(c), t0, &c, outs, h, opt).map_err(|e| if stopped.get() { Error::Cancelled } else { e })?;
        let values = run.states.iter().map(|s| self.values(s)).collect::<Result<Vec<_>, _>>()?;
        Ok(SpectralSolution { values, run, notes })
    }
}

const ONE: C64 = c64(1.0, 0.0);

/// Korteweg-de Vries, u_t = -u u_x - u_xxx (one dimension; the soliton 3 c sech^2(sqrt(c)/2 (x - c t)) has speed c).
pub fn kdv(grid: Grid, dealias: Dealias) -> Result<Spectral, Error> {
    Spectral::new(grid, &[Field::Real], &|_, k, _| c64(0.0, k * k * k), &|_, k, _| c64(0.0, -0.5 * k), Some(2), dealias, Box::new(square))
}

fn square(_: f64, u: &[Vec<f64>], o: &mut [Vec<f64>]) {
    for (o, &u) in o[0].iter_mut().zip(&u[0]) {
        *o = u * u;
    }
}

/// Kuramoto-Sivashinsky, u_t = -u u_x - u_xx - u_xxxx (one dimension).
pub fn kuramoto_sivashinsky(grid: Grid, dealias: Dealias) -> Result<Spectral, Error> {
    Spectral::new(grid, &[Field::Real], &|_, k, _| c64(k * k - k.powi(4), 0.0), &|_, k, _| c64(0.0, -0.5 * k), Some(2), dealias, Box::new(square))
}

/// Burgers, u_t = -(u^2/2)_x + eps u_xx (one dimension).
pub fn burgers(grid: Grid, eps: f64, dealias: Dealias) -> Result<Spectral, Error> {
    Spectral::new(grid, &[Field::Real], &|_, k, _| c64(-eps * k * k, 0.0), &|_, k, _| c64(0.0, -0.5 * k), Some(2), dealias, Box::new(square))
}

/// Allen-Cahn, u_t = eps (u_xx + u_yy) + u - u^3.
pub fn allen_cahn(grid: Grid, eps: f64, dealias: Dealias) -> Result<Spectral, Error> {
    let n = |_: f64, u: &[Vec<f64>], o: &mut [Vec<f64>]| {
        for (o, &u) in o[0].iter_mut().zip(&u[0]) {
            *o = u - u * u * u;
        }
    };
    Spectral::new(grid, &[Field::Real], &|_, k, l| c64(-eps * (k * k + l * l), 0.0), &|_, _, _| ONE, Some(3), dealias, Box::new(n))
}

/// The cubic Schroedinger equation i u_t + u_xx + u_yy + gamma |u|^2 u = 0.
pub fn schroedinger(grid: Grid, gamma: f64, dealias: Dealias) -> Result<Spectral, Error> {
    let n = |_: f64, u: &[Vec<f64>], o: &mut [Vec<f64>]| {
        for i in 0..u[0].len() {
            let (a, b) = (u[0][i], u[1][i]);
            let r = a * a + b * b;
            o[0][i] = r * a;
            o[1][i] = r * b;
        }
    };
    Spectral::new(grid, &[Field::Complex], &|_, k, l| c64(0.0, -(k * k + l * l)), &|_, _, _| c64(0.0, gamma), Some(3), dealias, Box::new(n))
}

/// Gray-Scott, u_t = du Lap u - u v^2 + f (1 - u), v_t = dv Lap v + u v^2 - (f + k) v.
pub fn gray_scott(grid: Grid, du: f64, dv: f64, f: f64, k: f64, dealias: Dealias) -> Result<Spectral, Error> {
    let n = move |_: f64, u: &[Vec<f64>], o: &mut [Vec<f64>]| {
        for i in 0..u[0].len() {
            let r = u[0][i] * u[1][i] * u[1][i];
            o[0][i] = f - r;
            o[1][i] = r;
        }
    };
    let l = move |c: usize, a: f64, b: f64| c64(if c == 0 { -du * (a * a + b * b) - f } else { -dv * (a * a + b * b) - (f + k) }, 0.0);
    Spectral::new(grid, &[Field::Real, Field::Real], &l, &|_, _, _| ONE, Some(3), dealias, Box::new(n))
}
