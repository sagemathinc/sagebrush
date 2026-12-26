//! Tensor-product splines: evaluation and calculus, fits to data on a grid and to scattered data.
//!
//! Adapted from SciPy 1.18.1 (BSD 3-clause, LICENSE-SCIPY.txt), scipy/interpolate/src/dfitpack.c, a translation of P. Dierckx's
//! FITPACK: `Bivariate::derivative` from pardtc, `Grid` from regrid, fpregr and fpgrre, `Scattered` from surfit, fpsurf and
//! fporde, `count_rank` from the first part of fprank. The default knot limits of `bisplrep` are those of _fitpack_impl.py.

use crate::curve::split_worst;
use crate::interp::{agree, join};
use crate::qr::{find_p, jumps, more_knots, unit, BandQr};
use crate::spline::{integrals, Extent};
use crate::{cells, finite_input, finite_result, increasing, zeros, Cancel, Error, Meter, Status};
use bspline::{Design, Knots, Outside};

/// sum_{i,j} c[i * ny + j] B_i(x) B_j(y), with ny the number of basis functions in y.
#[derive(Clone, Debug)]
pub struct Bivariate {
    x: Knots,
    y: Knots,
    c: Vec<f64>,
}

fn clamped(knots: &Knots, xs: &[f64], nu: usize, meter: &mut Meter) -> Result<Design, Error> {
    let (a, b) = (knots.knots()[knots.degree()], knots.knots()[knots.count()]);
    let mut moved = zeros(xs.len())?;
    for (m, &x) in moved.iter_mut().zip(xs) {
        *m = if x.is_nan() { x } else { x.clamp(a, b) };
    }
    Ok(crate::spline::design(knots, &moved, nu, Outside::Nan, meter)?)
}

fn transpose(a: &[f64], cols: usize) -> Result<Vec<f64>, Error> {
    let rows = a.len() / cols;
    let mut out = zeros(a.len())?;
    for (i, row) in a.chunks_exact(cols).enumerate() {
        for (j, v) in row.iter().enumerate() {
            out[j * rows + i] = *v;
        }
    }
    Ok(out)
}

/// The values on a grid from the coefficients (rows of `ny`) and the basis rows in x and y.
fn on_grid(c: &[f64], ny: usize, x: &Design, y: &Design, meter: &mut Meter) -> Result<Vec<f64>, Error> {
    let (mx, my) = (x.offset.len(), y.offset.len());
    let mut out = zeros(cells(mx, my)?)?;
    if my == 0 {
        return Ok(out);
    }
    let from = y.offset.iter().min().copied().unwrap_or(0);
    let to = y.offset.iter().max().map_or(0, |v| v + y.width);
    let mut line = zeros(ny)?;
    for (i, out) in out.chunks_exact_mut(my).enumerate() {
        meter.tick((to - from) * x.width + my * y.width)?;
        line[from..to].fill(0.0);
        for (l, h) in x.data[i * x.width..(i + 1) * x.width].iter().enumerate() {
            let row = &c[(x.offset[i] + l) * ny..][from..to];
            for (s, c) in line[from..to].iter_mut().zip(row) {
                *s += h * c;
            }
        }
        for ((o, row), &at) in out.iter_mut().zip(y.data.chunks_exact(y.width)).zip(&y.offset) {
            *o = row.iter().zip(&line[at..]).map(|(h, c)| h * c).sum();
        }
    }
    crate::no_infinities(&mut out);
    Ok(out)
}

impl Bivariate {
    pub fn new(tx: &[f64], ty: &[f64], c: &[f64], kx: usize, ky: usize) -> Result<Bivariate, Error> {
        let (x, y) = (Knots::new(tx, kx)?, Knots::new(ty, ky)?);
        if c.len() != cells(x.count(), y.count())? {
            return Err(Error::Length);
        }
        finite_input(c)?;
        Ok(Bivariate { x, y, c: c.to_vec() })
    }

    fn computed(tx: &[f64], ty: &[f64], c: Vec<f64>, kx: usize, ky: usize) -> Result<Bivariate, Error> {
        finite_result(&c)?;
        let (x, y) = (Knots::new(tx, kx)?, Knots::new(ty, ky)?);
        if c.len() != cells(x.count(), y.count())? {
            return Err(Error::Length);
        }
        Ok(Bivariate { x, y, c })
    }

    /// The knots in x and in y.
    pub fn knots(&self) -> (&[f64], &[f64]) {
        (self.x.knots(), self.y.knots())
    }

    pub fn coefficients(&self) -> &[f64] {
        &self.c
    }

    pub fn degrees(&self) -> (usize, usize) {
        (self.x.degree(), self.y.degree())
    }

    /// The derivative of orders (nx, ny) at all points (x_i, y_j), one row per x. A coordinate outside the interval counts as
    /// the nearer end; one that is NaN gives NaN, and so does a value too large for a double.
    pub fn eval_grid(&self, x: &[f64], y: &[f64], nx: usize, ny: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
        cells(x.len(), y.len())?;
        let mut meter = Meter::new(cancel)?;
        let dx = clamped(&self.x, x, nx, &mut meter)?;
        let dy = clamped(&self.y, y, ny, &mut meter)?;
        on_grid(&self.c, self.y.count(), &dx, &dy, &mut meter)
    }

    /// The derivative of orders (nx, ny) at the points (x_i, y_i).
    pub fn eval_points(&self, x: &[f64], y: &[f64], nx: usize, ny: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
        if x.len() != y.len() {
            return Err(Error::Length);
        }
        let mut meter = Meter::new(cancel)?;
        let dx = clamped(&self.x, x, nx, &mut meter)?;
        let dy = clamped(&self.y, y, ny, &mut meter)?;
        at_points(&self.c, self.y.count(), &dx, &dy, &mut meter)
    }

    /// The spline that is the derivative of orders (nx, ny), of degrees (kx-nx, ky-ny).
    pub fn derivative(&self, nx: usize, ny: usize) -> Result<Bivariate, Error> {
        let (kx, ky) = self.degrees();
        if nx > kx || ny > ky {
            return Err(Error::Degree);
        }
        let (mut tx, mut ty) = self.knots();
        let (mut rows, cols) = (self.x.count(), self.y.count());
        let mut c = self.c.clone();
        for step in 0..nx {
            let k = kx - step;
            rows = difference(&mut c, cols, rows, tx, k)?;
            tx = &tx[1..tx.len() - 1];
        }
        let mut width = cols;
        let mut c = transpose(&c, cols)?;
        for step in 0..ny {
            let k = ky - step;
            width = difference(&mut c, rows, width, ty, k)?;
            ty = &ty[1..ty.len() - 1];
        }
        Bivariate::computed(tx, ty, transpose(&c, rows)?, kx - nx, ky - ny)
    }

    /// The integral over [xa, xb] x [ya, yb]; the spline counts as 0 outside its rectangle.
    pub fn integrate(&self, xa: f64, xb: f64, ya: f64, yb: f64, cancel: Cancel) -> Result<f64, Error> {
        let mut meter = Meter::new(cancel)?;
        let wx = integrals(&self.x, xa, xb, Extent::Zero, &mut meter)?;
        let wy = integrals(&self.y, ya, yb, Extent::Zero, &mut meter)?;
        let mut total = 0.0;
        for (u, a) in &wx {
            for (v, b) in &wy {
                meter.tick(self.c.len())?;
                for (p, row) in u.iter().zip(self.c.chunks_exact(v.len())) {
                    if *p != 0.0 {
                        total += a * b * p * row.iter().zip(v).map(|(c, q)| c * q).sum::<f64>();
                    }
                }
            }
        }
        finite_result(&[total])?;
        Ok(total)
    }
}

fn at_points(c: &[f64], ny: usize, x: &Design, y: &Design, meter: &mut Meter) -> Result<Vec<f64>, Error> {
    let mut out = zeros(x.offset.len())?;
    for (i, o) in out.iter_mut().enumerate() {
        meter.tick(x.width * y.width)?;
        let row = &y.data[i * y.width..(i + 1) * y.width];
        for (l, h) in x.data[i * x.width..(i + 1) * x.width].iter().enumerate() {
            let c = &c[(x.offset[i] + l) * ny + y.offset[i]..];
            *o += h * row.iter().zip(c).map(|(h, c)| h * c).sum::<f64>();
        }
    }
    crate::no_infinities(&mut out);
    Ok(out)
}

/// One derivative along the rows of c; returns the new number of rows.
fn difference(c: &mut Vec<f64>, cols: usize, rows: usize, t: &[f64], k: usize) -> Result<usize, Error> {
    for i in 0..rows - 1 {
        let d = t[i + k + 1] - t[i + 1];
        if d == 0.0 {
            return Err(Error::NotDifferentiable);
        }
        for j in 0..cols {
            c[i * cols + j] = (c[(i + 1) * cols + j] - c[i * cols + j]) * k as f64 / d;
        }
    }
    c.truncate((rows - 1) * cols);
    Ok(rows - 1)
}

/// The full knots of an axis from its interior ones.
fn full_knots(a: f64, interior: &[f64], b: f64, k: usize) -> Vec<f64> {
    let mut t = vec![a; k + 1];
    t.extend_from_slice(interior);
    t.resize(t.len() + k + 1, b);
    t
}

#[derive(Clone, Copy, Debug)]
pub struct GridOptions {
    /// (x begin, x end, y begin, y end); the data's if not given.
    pub bounds: Option<(f64, f64, f64, f64)>,
    pub degrees: (usize, usize),
    pub smoothing: f64,
    pub maxit: usize,
}

impl Default for GridOptions {
    fn default() -> Self {
        GridOptions { bounds: None, degrees: (3, 3), smoothing: 0.0, maxit: 20 }
    }
}

#[derive(Clone, Debug)]
pub struct GridFit {
    pub spline: Bivariate,
    /// The sum of the squared residuals. For an interpolating surface that is what rounding leaves, not exactly 0.
    pub fp: f64,
    pub status: Status,
}

/// One direction of a grid.
struct Axis<'a> {
    x: &'a [f64],
    a: f64,
    b: f64,
    k: usize,
    interior: Vec<f64>,
    counts: Vec<usize>,
    /// Number of knots added last, and by how much they reduced fp.
    added: usize,
    gain: f64,
}

impl Axis<'_> {
    fn full(&self) -> usize {
        self.x.len() - self.k - 1
    }

    fn interpolation(&mut self) {
        let (x, k) = (self.x, self.k);
        self.interior = (0..self.full()).map(|l| l + k / 2 + 1).map(|i| if k % 2 == 0 { (x[i] + x[i - 1]) * 0.5 } else { x[i] }).collect();
    }

    fn wanted(&self, excess: f64, acc: f64) -> usize {
        if self.interior.is_empty() {
            1
        } else {
            more_knots(self.added, self.gain, excess, acc)
        }
    }

    fn grow(&mut self, number: usize, sums: &mut Vec<f64>, meter: &mut Meter) -> Result<bool, Error> {
        self.added = number;
        for step in 0..number {
            meter.tick(sums.len())?;
            if !split_worst(self.x, &mut self.interior, &mut self.counts, sums) {
                return Ok(step > 0);
            }
            if self.interior.len() == self.full() {
                self.interpolation();
                break;
            }
        }
        Ok(true)
    }

    /// Sums of squares by knot interval, from those by datum.
    fn sums(&self, by_site: &[f64], d: &Design) -> Vec<f64> {
        let mut out = vec![0.0; self.interior.len() + 1];
        let mut at = 0;
        for (&e, &j) in by_site.iter().zip(&d.offset) {
            if j != at {
                out[j - 1] += 0.5 * e;
                out[j] += 0.5 * e;
                at = j;
            } else {
                out[j] += e;
            }
        }
        out
    }
}

/// The factors of the least-squares problem on a grid.
struct GridStage {
    dx: Design,
    dy: Design,
    rx: BandQr,
    ry: BandQr,
    /// The data in the coordinates of both factors, one row per function in x.
    core: Vec<f64>,
}

fn grid_stage(x: &Axis, y: &Axis, z: &[f64], meter: &mut Meter) -> Result<GridStage, Error> {
    let factor = |axis: &Axis, rhs: &[f64], dim: usize, meter: &mut Meter| -> Result<(Design, BandQr), Error> {
        let knots = Knots::new(&full_knots(axis.a, &axis.interior, axis.b, axis.k), axis.k)?;
        let d = knots.design(axis.x, 0, Outside::Error, meter.raw())?;
        let mut qr = BandQr::new(knots.count(), axis.k + 1, false, dim)?;
        for ((row, &at), rhs) in d.data.chunks_exact(axis.k + 1).zip(&d.offset).zip(rhs.chunks_exact(dim)) {
            qr.add(at, row, rhs, 0, meter)?;
        }
        Ok((d, qr))
    };
    let (dx, rx) = factor(x, z, y.x.len(), meter)?;
    let turned = transpose(&rx.rhs, y.x.len())?;
    let (dy, ry) = factor(y, &turned, rx.n, meter)?;
    let core = transpose(&ry.rhs, rx.n)?;
    let (nx, ny) = (rx.n, ry.n);
    Ok(GridStage { dx, dy, rx: rx.with_rhs(zeros(nx)?, 1)?, ry: ry.with_rhs(zeros(ny)?, 1)?, core })
}

/// The coefficients for the smoothing parameter p; `bx` and `by` are the jump rows. Without p, least squares.
fn grid_solve(g: &GridStage, p: Option<(f64, &[f64], &[f64])>, meter: &mut Meter) -> Result<Vec<f64>, Error> {
    let side = |r: &BandQr, rhs: Vec<f64>, dim: usize, b: Option<(f64, &[f64])>, meter: &mut Meter| -> Result<Vec<f64>, Error> {
        let mut r = r.with_rhs(rhs, dim)?;
        if let Some((p, b)) = b {
            let w = r.plain().1 + 1;
            r = r.widened(w)?;
            let zero = vec![0.0; dim];
            for (i, row) in b.chunks_exact(w).enumerate() {
                let row: Vec<f64> = row.iter().map(|v| v * (1.0 / p)).collect();
                r.add(i, &row, &zero, w, meter)?;
            }
        }
        r.solve(meter)
    };
    let half = side(&g.rx, g.core.clone(), g.ry.n, p.map(|(p, bx, _)| (p, bx)), meter)?;
    let c = side(&g.ry, transpose(&half, g.ry.n)?, g.rx.n, p.map(|(p, _, by)| (p, by)), meter)?;
    transpose(&c, g.rx.n)
}

/// fp and its parts by row and by column of the grid.
fn grid_residual(g: &GridStage, c: &[f64], z: &[f64], meter: &mut Meter) -> Result<(f64, Vec<f64>, Vec<f64>), Error> {
    let my = g.dy.offset.len();
    let f = on_grid(c, g.ry.n, &g.dx, &g.dy, meter)?;
    let (mut fp, mut rows, mut cols) = (0.0, Vec::new(), vec![0.0; my]);
    for (f, z) in f.chunks_exact(my).zip(z.chunks_exact(my)) {
        let mut sum = 0.0;
        for ((f, z), col) in f.iter().zip(z).zip(&mut cols) {
            let e = (z - f) * (z - f);
            sum += e;
            *col += e;
        }
        fp += sum;
        rows.push(sum);
    }
    finite_result(&[fp])?;
    Ok((fp, rows, cols))
}

/// Singular if rounding errors decide the values of the surface at the sites: large coefficients cancel there. With `through` the
/// surface must also go through the data. Both up to 1e-6 of the largest datum.
fn grid_test(g: &GridStage, c: &[f64], z: &[f64], through: bool, meter: &mut Meter) -> Result<(), Error> {
    let my = g.dy.offset.len();
    let largest = |v: &[f64]| v.iter().fold(0.0, |m: f64, v| m.max(v.abs()));
    let bound = (1e-6 * largest(z)).max(1e-300);
    let mut d = zeros(c.len())?;
    d.iter_mut().zip(c).for_each(|(d, c)| *d = c.abs() * (0.5 * f64::EPSILON));
    let mut off = on_grid(&d, g.ry.n, &g.dx, &g.dy, meter)?;
    if through {
        let f = on_grid(c, g.ry.n, &g.dx, &g.dy, meter)?;
        off.iter_mut().zip(f.iter().zip(z)).for_each(|(o, (f, z))| *o = o.max((f - z).abs()));
    }
    match off.iter().position(|v| v.is_nan() || *v > bound) {
        Some(i) => Err(Error::Singular(i / my)),
        None => Ok(()),
    }
}

/// The spline z(x, y) for values on a grid, z one row per x: SciPy's RectBivariateSpline.
pub fn rect_bivariate(x: &[f64], y: &[f64], z: &[f64], options: &GridOptions, cancel: Cancel) -> Result<GridFit, Error> {
    let ((kx, ky), s) = (options.degrees, options.smoothing);
    if !(1..=5).contains(&kx) || !(1..=5).contains(&ky) {
        return Err(Error::Degree);
    }
    if z.len() != cells(x.len(), y.len())? {
        return Err(Error::Length);
    }
    if x.len() <= kx || y.len() <= ky {
        return Err(Error::TooFew);
    }
    increasing(x, true)?;
    increasing(y, true)?;
    finite_input(z)?;
    if !(s >= 0.0 && s.is_finite()) {
        return Err(Error::Smoothing);
    }
    if options.maxit == 0 {
        return Err(Error::Option);
    }
    let (xa, xb, ya, yb) = options.bounds.unwrap_or((x[0], x[x.len() - 1], y[0], y[y.len() - 1]));
    let fits = |a: f64, x: &[f64], b: f64| a <= x[0] && x[x.len() - 1] <= b && (b - a).is_finite();
    if !fits(xa, x, xb) || !fits(ya, y, yb) {
        return Err(Error::Bounds);
    }
    let axis = |x, a, b, k| Axis { x, a, b, k, interior: vec![], counts: vec![], added: 0, gain: 0.0 };
    let (mut ax, mut ay) = (axis(x, xa, xb, kx), axis(y, ya, yb, ky));
    let mut meter = Meter::new(cancel)?;
    let meter = &mut meter;
    let acc = 0.001 * s;
    ax.counts = vec![x.len() - 2];
    ay.counts = vec![y.len() - 2];
    if s == 0.0 {
        ax.interpolation();
        ay.interpolation();
    }
    let (mut fp0, mut old) = (0.0, 0.0);
    // -1: the last knots went to x, 1: to y
    let mut last = 0;
    loop {
        let g = grid_stage(&ax, &ay, z, meter)?;
        let c = grid_solve(&g, None, meter)?;
        let (fp, rows, cols) = grid_residual(&g, &c, z, meter)?;
        let polynomial = ax.interior.is_empty() && ay.interior.is_empty();
        if polynomial {
            fp0 = fp;
        }
        let (tx, ty) = (full_knots(xa, &ax.interior, xb, kx), full_knots(ya, &ay.interior, yb, ky));
        let done = |c: Vec<f64>, fp, status, meter: &mut Meter| {
            grid_test(&g, &c, z, status == Status::Interpolating, meter)?;
            Ok(GridFit { spline: Bivariate::computed(&tx, &ty, c, kx, ky)?, fp, status })
        };
        let excess = fp - s;
        if s > 0.0 && (excess.abs() < acc || (polynomial && excess < 0.0)) {
            return done(c, fp, if polynomial { Status::Polynomial } else { Status::Fitted }, meter);
        }
        if excess < 0.0 {
            let (bx, by) = (jumps(&tx, kx, meter)?, jumps(&ty, ky, meter)?);
            let mut best = (c, fp);
            let status = find_p(1.0, fp0 - s, excess, s, acc, options.maxit, |p| {
                let c = grid_solve(&g, Some((p, &bx, &by)), meter)?;
                let fp = grid_residual(&g, &c, z, meter)?.0;
                best = (c, fp);
                Ok(fp)
            })?;
            return done(best.0, best.1, status, meter);
        }
        let (x_full, y_full) = (ax.interior.len() == ax.full(), ay.interior.len() == ay.full());
        if x_full && y_full {
            return done(c, fp, Status::Interpolating, meter);
        }
        match last {
            -1 => ax.gain = old - fp,
            1 => ay.gain = old - fp,
            _ => {}
        }
        old = fp;
        let (nx, ny) = (ax.wanted(excess, acc), ay.wanted(excess, acc));
        let mut first_x = nx < ny || (nx == ny && last >= 0);
        if first_x && x_full {
            first_x = false;
        } else if !first_x && y_full {
            first_x = true;
        }
        let mut grown = false;
        for to_x in [first_x, !first_x] {
            let (a, d, by_site, number) = if to_x { (&mut ax, &g.dx, &rows, nx) } else { (&mut ay, &g.dy, &cols, ny) };
            if a.interior.len() == a.full() {
                continue;
            }
            let mut sums = a.sums(by_site, d);
            if a.grow(number, &mut sums, meter)? {
                last = if to_x { -1 } else { 1 };
                grown = true;
                break;
            }
        }
        if !grown {
            return done(c, fp, Status::NoKnot, meter);
        }
    }
}

/// The options of `bisplrep`.
#[derive(Clone, Copy, Debug)]
pub struct SurfaceOptions<'a> {
    /// One positive weight per point; 1 if not given.
    pub weights: Option<&'a [f64]>,
    /// (x begin, x end, y begin, y end); the data's if not given.
    pub bounds: Option<(f64, f64, f64, f64)>,
    pub degrees: (usize, usize),
    /// m - sqrt(2m) if not given.
    pub smoothing: Option<f64>,
    /// Interior knots in x and y: the least-squares spline on them, whatever s is.
    pub knots: Option<(&'a [f64], &'a [f64])>,
    /// The largest numbers of knots in x and y; kx + sqrt(m/2) and ky + sqrt(m/2) if not given, and sqrt(3m) for sqrt(m/2) if s = 0.
    pub max_knots: Option<(usize, usize)>,
    /// A diagonal entry of the triangular factor counts as 0 if it is at most sqrt(eps) times the largest; 0 < eps < 1.
    pub eps: f64,
}

impl Default for SurfaceOptions<'_> {
    fn default() -> Self {
        SurfaceOptions { weights: None, bounds: None, degrees: (3, 3), smoothing: None, knots: None, max_knots: None, eps: 1e-16 }
    }
}

#[derive(Clone, Debug)]
pub struct Surface {
    pub spline: Bivariate,
    /// The weighted sum of the squared residuals.
    pub fp: f64,
    pub status: Status,
    /// The rank of the last system. If it is less than the number of coefficients, these are a damped solution (SPEC.md, section 7).
    pub rank: usize,
    /// fp of the polynomial, where a refit starts to compare; 0 for given knots.
    fp0: f64,
    /// Does FITPACK report the rank instead of the status?
    by_rank: bool,
}

impl Surface {
    /// FITPACK's `ier`. If the rank is deficient: -rank for given knots and where |fp - s| <= 0.001 s, else the number of the status.
    pub fn code(&self) -> i32 {
        if self.by_rank && self.rank < self.spline.coefficients().len() {
            -(self.rank as i32)
        } else {
            self.status.code()
        }
    }

    /// The fit to the same data and options with another smoothing factor, starting from the knots of this one if s is smaller
    /// than the sum of squares of the polynomial: task = 1 of bisplrep.
    pub fn refit(&self, x: &[f64], y: &[f64], z: &[f64], options: &SurfaceOptions, cancel: Cancel) -> Result<Surface, Error> {
        if self.spline.degrees() != options.degrees {
            return Err(Error::Option);
        }
        surface(x, y, z, options, Some(self), cancel)
    }
}

/// One direction of scattered data.
#[derive(Clone)]
struct Side {
    x: Vec<f64>,
    a: f64,
    b: f64,
    k: usize,
    interior: Vec<f64>,
    /// Largest number of interior knots.
    most: usize,
}

impl Side {
    fn count(&self) -> usize {
        self.interior.len() + self.k + 1
    }

    fn knots(&self) -> Vec<f64> {
        full_knots(self.a, &self.interior, self.b, self.k)
    }
}

struct Scattered<'a> {
    x: Side,
    y: Side,
    /// x and y have been exchanged, for a smaller bandwidth.
    swapped: bool,
    z: &'a [f64],
    w: Option<&'a [f64]>,
    eps: f64,
    /// One entry for each different point, the last ones first: the index of a datum there, the weight and the weighted ordinate of
    /// all data there joined into one.
    points: Vec<(usize, f64, f64)>,
    /// What the joined data leave of fp.
    scatter: f64,
}

/// `Scattered::points` and `Scattered::scatter`.
fn join_points(x: &[f64], y: &[f64], z: &[f64], w: Option<&[f64]>) -> (Vec<(usize, f64, f64)>, f64) {
    let mut order: Vec<usize> = (0..z.len()).rev().collect();
    // + 0.0: -0 and 0 are the same place
    order.sort_by(|&i, &j| (x[i] + 0.0).total_cmp(&(x[j] + 0.0)).then((y[i] + 0.0).total_cmp(&(y[j] + 0.0))));
    let (mut points, mut scatter) = (Vec::with_capacity(z.len()), 0.0);
    for group in order.chunk_by(|&i, &j| x[i] == x[j] && y[i] == y[j]) {
        let values: Vec<f64> = group.iter().map(|&i| z[i]).collect();
        let mut right = [0.0];
        let (_, weight, rest, _) = join(&vec![0.0; values.len()], &values, 1, |i| w.map_or(1.0, |w| w[group[i]]), 0, &mut right);
        points.push((group[0], weight, right[0]));
        scatter += rest;
    }
    points.sort_by_key(|p| std::cmp::Reverse(p.0));
    (points, scatter)
}

struct ScatteredStage {
    dx: Design,
    dy: Design,
    qr: BandQr,
    c: Vec<f64>,
    fp: f64,
    /// The weighted sum of the squared ordinates: fp of the surface 0.
    size: f64,
    /// The rotations left no residual at all.
    exact: bool,
    rank: usize,
}

/// c and the rank.
fn solve_or_reduce(qr: &BandQr, eps: f64, meter: &mut Meter) -> Result<(Vec<f64>, usize), Error> {
    let top = (0..qr.n).map(|r| qr.diagonal(r)).fold(0.0, f64::max);
    let bound = eps * top;
    if top == 0.0 {
        return Err(Error::Singular(0));
    }
    if (0..qr.n).all(|r| qr.diagonal(r) > bound) {
        return Ok((qr.solve(meter)?, qr.n));
    }
    Ok((damped(qr, bound, meter)?, count_rank(qr, bound, meter)?))
}

impl Scattered<'_> {
    fn weight(&self, i: usize) -> f64 {
        self.w.map_or(1.0, |w| w[i])
    }

    fn stage(&mut self, meter: &mut Meter) -> Result<ScatteredStage, Error> {
        let band = |a: &Side, b: &Side| a.k * b.count() + b.k;
        if band(&self.x, &self.y) > band(&self.y, &self.x) {
            std::mem::swap(&mut self.x, &mut self.y);
            self.swapped = !self.swapped;
        }
        let (nx, ny) = (self.x.count(), self.y.count());
        let width = band(&self.x, &self.y) + 1;
        let n = cells(nx, ny)?;
        // room for the widest system, so that a fit does not fail after most of its work
        cells(n, (self.x.k + 1) * ny + 1)?;
        let dx = Knots::new(&self.x.knots(), self.x.k)?.design(&self.x.x, 0, Outside::Error, meter.raw())?;
        let dy = Knots::new(&self.y.knots(), self.y.k)?.design(&self.y.x, 0, Outside::Error, meter.raw())?;
        // Rows with much larger weights first: a small row that came earlier would leave its traces in them, and what remains of
        // a large row that depends on others is then neither 0 nor known well. Weights within a factor of 1024 count as equal.
        let top = self.points.iter().map(|p| p.1).fold(0.0, f64::max);
        let class = |w: f64| if top <= 1024.0 * w { 0 } else { ((top / w).log2() / 10.0) as usize };
        let mut order = self.points.clone();
        order.sort_by_key(|&(i, w, _)| (class(w), dx.offset[i] * ny + dy.offset[i]));
        let mut qr = BandQr::new(n, width, false, 1)?.skip_noise()?;
        let mut row = vec![0.0; width];
        let mut fp = self.scatter;
        let mut furthest = 0;
        for (i, w, right) in order {
            row.fill(0.0);
            for (l, hx) in dx.data[i * dx.width..(i + 1) * dx.width].iter().enumerate() {
                for (j, hy) in dy.data[i * dy.width..(i + 1) * dy.width].iter().enumerate() {
                    row[l * ny + j] = hx * hy * w;
                }
            }
            let start = dx.offset[i] * ny + dy.offset[i];
            fp += qr.add(start, &row, &[right], if start < furthest { width } else { 0 }, meter)?;
            furthest = furthest.max(start);
        }
        let (c, rank) = solve_or_reduce(&qr, self.eps, meter)?;
        let size = (0..self.z.len()).map(|i| self.weight(i) * self.z[i]).map(|v| v * v).sum();
        let mut g = ScatteredStage { dx, dy, qr, c, fp, size, exact: rank == n && fp == 0.0, rank };
        // What the rows of R left out add; FITPACK updates fp by a formula that can be far off. The same if rounding errors decide c,
        // which needs an eps far below the default.
        let again = self.residuals(&g, &g.c, meter)?.iter().sum();
        if rank < n || g.fp == 0.0 || !agree(fp, again, size) {
            g.fp = again;
        }
        finite_result(&[g.fp])?;
        Ok(g)
    }

    fn residuals(&self, g: &ScatteredStage, c: &[f64], meter: &mut Meter) -> Result<Vec<f64>, Error> {
        let mut f = at_points(c, self.y.count(), &g.dx, &g.dy, meter)?;
        for (i, f) in f.iter_mut().enumerate() {
            let e = self.weight(i) * (self.z[i] - *f);
            *f = e * e;
        }
        Ok(f)
    }

    /// Adds one knot at the center of the squared residuals of the strip with the largest sum, if that is not close to a knot.
    fn add_knot(&mut self, g: &ScatteredStage, meter: &mut Meter) -> Result<Option<Status>, Error> {
        let e = self.residuals(g, &g.c, meter)?;
        let nx = self.x.interior.len() + 1;
        let ny = self.y.interior.len() + 1;
        // the places in a unit near their size, so that the products with e don't leave the doubles
        let units = [&self.x, &self.y].map(|v| unit(v.a.abs().max(v.b.abs())));
        let mut sums = vec![(0.0, 0.0); nx + ny];
        for (i, e) in e.iter().enumerate() {
            for (at, x) in [(g.dx.offset[i], self.x.x[i] * units[0]), (nx + g.dy.offset[i], self.y.x[i] * units[1])] {
                sums[at].0 += e;
                sums[at].1 += e * x;
            }
        }
        let from = if self.x.interior.len() >= self.x.most { nx } else { 0 };
        let to = if self.y.interior.len() >= self.y.most { nx } else { nx + ny };
        if from >= to {
            return Ok(Some(Status::KnotLimit));
        }
        loop {
            meter.tick(nx + ny)?;
            let mut found = None;
            let mut top = 0.0;
            for (l, s) in sums.iter().enumerate().take(to).skip(from) {
                if s.0 > top {
                    top = s.0;
                    found = Some(l);
                }
            }
            let Some(l) = found else { return Ok(Some(Status::NoKnot)) };
            finite_result(&[sums[l].1])?;
            let at = sums[l].1 / sums[l].0 / units[(l >= nx) as usize];
            sums[l].0 = 0.0;
            let (side, j) = if l < nx { (&mut self.x, l) } else { (&mut self.y, l - nx) };
            let left = if j == 0 { side.a } else { side.interior[j - 1] };
            let right = side.interior.get(j).copied().unwrap_or(side.b);
            let (up, down) = (right - at, at - left);
            if at > left && at < right && up <= 10.0 * down && down <= 10.0 * up {
                side.interior.insert(j, at);
                return Ok(None);
            }
        }
    }

    fn smooth(&self, g: &ScatteredStage, s: f64, fp0: f64, meter: &mut Meter) -> Result<(Vec<f64>, f64, usize, Status), Error> {
        let bx = jumps(&self.x.knots(), self.x.k, meter)?;
        let by = jumps(&self.y.knots(), self.y.k, meter)?;
        let (nx, ny) = (self.x.count(), self.y.count());
        let narrow = g.qr.plain().1;
        let wide = (self.x.k + 1) * ny + 1;
        let start = g.qr.widened(wide)?;
        let mut row = vec![0.0; wide];
        let mut best = (g.c.clone(), g.fp, g.rank);
        let p0 = g.qr.n as f64 / g.qr.trace();
        let status = find_p(p0, fp0 - s, g.fp - s, s, 0.001 * s, 20, |p| {
            let mut q = start.clone();
            let w = self.y.k + 2;
            let mut short = vec![0.0; w];
            for (i, b) in by.chunks_exact(w).enumerate() {
                for (r, b) in short.iter_mut().zip(b) {
                    *r = b * (1.0 / p);
                }
                for j in 0..nx {
                    q.add(j * ny + i, &short, &[0.0], narrow, meter)?;
                }
            }
            for (i, b) in bx.chunks_exact(self.x.k + 2).enumerate() {
                row.fill(0.0);
                for (l, b) in b.iter().enumerate() {
                    row[l * ny] = b * (1.0 / p);
                }
                for j in 0..ny {
                    q.add(i * ny + j, &row, &[0.0], wide, meter)?;
                }
            }
            let (c, rank) = solve_or_reduce(&q, self.eps, meter)?;
            let fp = self.residuals(g, &c, meter)?.iter().sum();
            best = (c, fp, rank);
            Ok(fp)
        })?;
        finite_result(&[best.1])?;
        Ok((best.0, best.1, best.2, status))
    }

    /// Singular(i) for a surface that rounding errors decide: large coefficients cancel at point i, where one rounding unit of the sum
    /// of their absolute values is more than 1e-6 of the largest ordinate. Or, if the polynomial on no knots is known, with the sum of
    /// squares `fp0`, for one that is worse, which a large eps can bring; i is the point that is furthest off.
    fn sound(&self, g: &ScatteredStage, c: &[f64], fp: f64, fp0: Option<f64>, meter: &mut Meter) -> Result<(), Error> {
        let mut size = zeros(c.len())?;
        for (s, c) in size.iter_mut().zip(c) {
            *s = c.abs() * (0.5 * f64::EPSILON);
        }
        let bound = 1e-6 * self.z.iter().fold(1e-294, |m: f64, v| m.max(v.abs()));
        if let Some(i) = at_points(&size, self.y.count(), &g.dx, &g.dy, meter)?.iter().position(|v| v.is_nan() || *v > bound) {
            return Err(Error::Singular(i));
        }
        if fp0.is_none_or(|fp0| fp <= fp0 || agree(fp, fp0, g.size)) {
            return Ok(());
        }
        let e = self.residuals(g, c, meter)?;
        Err(Error::Singular((0..e.len()).fold(0, |a, i| if e[i] > e[a] { i } else { a })))
    }

    fn finish(mut self, c: Vec<f64>, fp: f64, status: Status, rank: usize, fp0: f64, by_rank: bool) -> Result<Surface, Error> {
        let c = if self.swapped { transpose(&c, self.y.count())? } else { c };
        if self.swapped {
            std::mem::swap(&mut self.x, &mut self.y);
        }
        let spline = Bivariate::computed(&self.x.knots(), &self.y.knots(), c, self.x.k, self.y.k)?;
        Ok(Surface { spline, fp, status, rank, fp0, by_rank })
    }
}

/// Rotates h[0] into the diagonal entry d and carries the rotation on to h[1..] and `row`; h moves up by one place.
fn rotate_shift(h: &mut [f64], d: &mut f64, mut row: impl FnMut(usize, f64, f64, &mut f64)) -> Option<(f64, f64)> {
    let turn = (h[0] != 0.0).then(|| crate::qr::givens(h[0], *d));
    if let Some((c, s, r)) = turn {
        *d = r;
        for (j, v) in h.iter_mut().enumerate().skip(1) {
            row(j, c, s, v);
        }
    }
    h.copy_within(1.., 0);
    if let Some(v) = h.last_mut() {
        *v = 0.0;
    }
    turn.map(|t| (t.0, t.1))
}

/// Rotates one pair: (new, old) becomes (c new - s old, c old + s new).
fn pair(c: f64, s: f64, new: &mut f64, old: &mut f64) {
    let (u, v) = (*new, *old);
    *new = c * u - s * v;
    *old = c * v + s * u;
}

/// The rank of the band factor R when diagonal entries of at most `bound` count as 0: what is left of a row with such an entry goes
/// into the rows below.
fn count_rank(qr: &BandQr, bound: f64, meter: &mut Meter) -> Result<usize, Error> {
    let n = qr.n;
    let (plain, m) = qr.plain();
    let mut a = zeros(plain.len())?;
    a.copy_from_slice(plain);
    let mut h = vec![0.0; m];
    for i in 0..n {
        if a[i * m] > bound || i + 1 == n {
            continue;
        }
        h[..m - 1].copy_from_slice(&a[i * m + 1..(i + 1) * m]);
        h[m - 1] = 0.0;
        for r in i + 1..n {
            let len = m.min(n - r);
            meter.tick(len)?;
            let (d, rest) = a[r * m..(r + 1) * m].split_at_mut(1);
            rotate_shift(&mut h[..len], &mut d[0], |j, c, s, v| pair(c, s, v, &mut rest[j - 1]));
        }
    }
    Ok((0..n).filter(|&i| a[i * m] > bound).count())
}

/// Corrections of a damped solution.
const CORRECTIONS: usize = 4;

/// R c = g for a band factor R that is singular or nearly so: the c that minimizes |R c - g|^2 + mu^2 |c|^2, then `CORRECTIONS` times
/// the same for what is left of g. No step makes |R c - g| larger, so that |R c - g|^2 <= |R v - g|^2 + mu^2 |v|^2 for every v.
fn damped(qr: &BandQr, mu: f64, meter: &mut Meter) -> Result<Vec<f64>, Error> {
    let (n, (a, m)) = (qr.n, qr.plain());
    let row = |i: usize| &a[i * m..i * m + m.min(n - i)];
    let mut c = zeros(n)?;
    let mut left = qr.rhs.clone();
    // mu and the zeros that the rotations fill
    let mut damp = vec![0.0; m];
    damp[0] = mu;
    for _ in 0..=CORRECTIONS {
        let mut both = BandQr::new(n, m, false, 1)?;
        for (i, v) in left.iter().enumerate() {
            both.add(i, row(i), &[*v], 0, meter)?;
            both.add(i, &damp[..m.min(n - i)], &[0.0], 0, meter)?;
        }
        for (c, d) in c.iter_mut().zip(both.solve(meter)?) {
            *c += d;
        }
        for (i, v) in left.iter_mut().enumerate() {
            meter.tick(m)?;
            *v = row(i).iter().zip(&c[i..]).fold(qr.rhs[i], |s, (h, c)| s - h * c);
        }
    }
    finite_result(&c)?;
    Ok(c)
}

/// The spline z(x, y) for scattered points: SciPy's bisplrep.
pub fn bisplrep(x: &[f64], y: &[f64], z: &[f64], options: &SurfaceOptions, cancel: Cancel) -> Result<Surface, Error> {
    surface(x, y, z, options, None, cancel)
}

fn surface(x: &[f64], y: &[f64], z: &[f64], o: &SurfaceOptions, start: Option<&Surface>, cancel: Cancel) -> Result<Surface, Error> {
    let ((kx, ky), m) = (o.degrees, x.len());
    if !(1..=5).contains(&kx) || !(1..=5).contains(&ky) {
        return Err(Error::Degree);
    }
    if y.len() != m || z.len() != m || o.weights.is_some_and(|w| w.len() != m) {
        return Err(Error::Length);
    }
    if m < (kx + 1) * (ky + 1) {
        return Err(Error::TooFew);
    }
    for v in [x, y, z] {
        finite_input(v)?;
    }
    if let Some(w) = o.weights {
        finite_input(w)?;
        if let Some(i) = w.iter().position(|&w| w <= 0.0) {
            return Err(Error::Weight(i));
        }
    }
    let s = o.smoothing.unwrap_or(m as f64 - (2.0 * m as f64).sqrt());
    if !(s >= 0.0 && s.is_finite()) {
        return Err(Error::Smoothing);
    }
    if !(o.eps > 0.0 && o.eps < 1.0) {
        return Err(Error::Option);
    }
    let range = |v: &[f64]| v.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), &v| (a.min(v), b.max(v)));
    let ((x0, x1), (y0, y1)) = (range(x), range(y));
    let (xa, xb, ya, yb) = o.bounds.unwrap_or((x0, x1, y0, y1));
    let fits = |a: f64, lo: f64, hi: f64, b: f64| a <= lo && hi <= b && a < b && (b - a).is_finite();
    if !fits(xa, x0, x1, xb) || !fits(ya, y0, y1, yb) {
        return Err(Error::Bounds);
    }
    let limit = |k: usize| {
        let more = |f: f64| (k as f64 + (f * m as f64).sqrt()) as usize;
        if s == 0.0 { more(3.0) } else { more(0.5).max(2 * k + 3) }
    };
    let (lx, ly) = o.max_knots.unwrap_or((limit(kx), limit(ky)));
    let most = |l: usize, k: usize| l.checked_sub(2 * k + 2).ok_or(Error::KnotLimit);
    let side = |x: &[f64], a, b, k, most| Side { x: x.to_vec(), a, b, k, interior: vec![], most };
    let (points, scatter) = join_points(x, y, z, o.weights);
    let mut p = Scattered {
        points,
        scatter,
        x: side(x, xa, xb, kx, most(lx, kx)?),
        y: side(y, ya, yb, ky, most(ly, ky)?),
        swapped: false,
        z,
        w: o.weights,
        eps: o.eps.sqrt(),
    };
    let mut meter = Meter::new(cancel)?;
    let meter = &mut meter;
    if let Some((ix, iy)) = o.knots {
        for (t, a, b) in [(ix, xa, xb), (iy, ya, yb)] {
            finite_input(t)?;
            if t.iter().any(|&v| v <= a || v >= b) || t.windows(2).any(|p| p[0] >= p[1]) {
                return Err(Error::InteriorKnots);
            }
        }
        p.x.interior = ix.to_vec();
        p.y.interior = iy.to_vec();
        let g = p.stage(meter)?;
        p.sound(&g, &g.c, g.fp, None, meter)?;
        return p.finish(g.c, g.fp, Status::Fitted, g.rank, 0.0, true);
    }
    let acc = 0.001 * s;
    let mut fp0 = 0.0;
    let mut polynomial = true;
    if let Some(v) = start.filter(|v| v.fp0 > s) {
        fp0 = v.fp0;
        polynomial = false;
        p.x.interior = v.spline.x.knots()[kx + 1..v.spline.x.count()].to_vec();
        p.y.interior = v.spline.y.knots()[ky + 1..v.spline.y.count()].to_vec();
    }
    loop {
        let g = p.stage(meter)?;
        if polynomial {
            fp0 = g.fp;
        }
        let excess = if g.exact { -s } else { g.fp - s };
        if excess.abs() <= acc {
            p.sound(&g, &g.c, g.fp, Some(fp0), meter)?;
            let status = if g.exact { Status::Interpolating } else if polynomial { Status::Polynomial } else { Status::Fitted };
            return p.finish(g.c, g.fp, status, g.rank, fp0, true);
        }
        if excess < 0.0 {
            if polynomial {
                p.sound(&g, &g.c, g.fp, Some(fp0), meter)?;
                return p.finish(g.c, g.fp, Status::Polynomial, g.rank, fp0, false);
            }
            let (c, fp, rank, status) = p.smooth(&g, s, fp0, meter)?;
            p.sound(&g, &c, fp, Some(fp0), meter)?;
            return p.finish(c, fp, status, rank, fp0, status == Status::Fitted);
        }
        if g.c.len() > m {
            p.sound(&g, &g.c, g.fp, Some(fp0), meter)?;
            return p.finish(g.c, g.fp, Status::TooManyCoefficients, g.rank, fp0, false);
        }
        polynomial = false;
        if let Some(status) = p.add_knot(&g, meter)? {
            p.sound(&g, &g.c, g.fp, Some(fp0), meter)?;
            return p.finish(g.c, g.fp, status, g.rank, fp0, false);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Two rows that are nearly parallel, condition number about 1e12: the unknowns can't be known better than to 1e-4 or so, but the
    /// equations must hold up to a few rounding units.
    #[test]
    fn the_smallest_solution_of_nearly_dependent_rows() {
        let d = 2f64.powi(-40);
        let mut never = || false;
        let mut meter = Meter::new(&mut never).unwrap();
        // d a + b + c + e = d + 6, b + c + e = 6, f = 5 with two unknowns too many: a = 1, and b = c = e = 2 is the smallest; damping of
        // 5e-14 next to d = 9e-13 changes nothing visible
        let mut qr = BandQr::new(5, 4, false, 1).unwrap();
        qr.add(0, &[d, 1.0, 1.0, 1.0], &[d + 6.0], 0, &mut meter).unwrap();
        qr.add(1, &[1.0, 1.0, 1.0], &[6.0], 0, &mut meter).unwrap();
        qr.add(4, &[1.0], &[5.0], 0, &mut meter).unwrap();
        let (c, rank) = solve_or_reduce(&qr, 1e-14, &mut meter).unwrap();
        assert!(rank == 3 && c.iter().zip([1.0, 2.0, 2.0, 2.0, 5.0]).all(|(v, w)| (v - w).abs() < 1e-2), "{c:?}");
        let sum = c[1] + c[2] + c[3];
        assert!((sum - 6.0).abs() < 1e-14 && (d * c[0] + sum - d - 6.0).abs() < 1e-14, "{c:?}");
    }

    #[test]
    fn rows_without_a_pivot_go_into_the_rows_below() {
        // three rows (.., 1, 3) that depend on each other; the first two have entries of 1e-16 in columns 0 and 1. Rank 1
        let mut never = || false;
        let mut meter = Meter::new(&mut never).unwrap();
        let mut qr = BandQr::new(4, 4, false, 1).unwrap();
        qr.add(0, &[1e-16, 0.0, 1.0, 3.0], &[0.0], 0, &mut meter).unwrap();
        qr.add(1, &[1e-16, 1.0, 3.0], &[0.0], 0, &mut meter).unwrap();
        qr.add(2, &[1.0, 3.0], &[0.0], 0, &mut meter).unwrap();
        assert_eq!(count_rank(&qr, 1e-14, &mut meter), Ok(1));
        assert_eq!(count_rank(&qr, 1e-17, &mut meter), Ok(3));
    }

    #[test]
    fn every_new_knot_is_counted_as_work() {
        let x: Vec<f64> = (0..8000).map(f64::from).collect();
        let mut axis = Axis { x: &x, a: 0.0, b: 7999.0, k: 3, interior: vec![], counts: vec![7998], added: 0, gain: 0.0 };
        let mut asked = 0;
        let mut ask = || {
            asked += 1;
            asked > 60
        };
        let mut meter = Meter::new(&mut ask).unwrap();
        assert_eq!(axis.grow(3000, &mut vec![1.0], &mut meter), Err(Error::Cancelled));
        assert!((2500..3000).contains(&axis.interior.len()), "{}", axis.interior.len());
    }
}
