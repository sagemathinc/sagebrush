//! The four ratios, the test of an infeasibility certificate, and the answer in the caller's units.
//!
//! Units here: the scaled problem's columns and rows have norms between 1/2 and 2; dividing by the norms themselves
//! gives the unit columns and rows of the definitions in SPEC.md.

use crate::la::{ilogb, ldexp, norm};
use crate::prep::{weighted, Scaled};
use crate::primal::{Found, Mult, Outcome, Work};
use crate::{every, Active, Cancel, Error, Multipliers, Problem, Ratios, Reason, Solution, Status, TOL};

/// Multipliers (m, v, lower, upper) with E'm + G'v + lower - upper = 0 and f'm + h'v + l'lower - u'upper > 0.
#[derive(Clone, Debug)]
pub struct Certificate {
    pub multipliers: Multipliers,
    /// f'm + h'v + l'lower - u'upper
    pub gap: f64,
    /// No x satisfies the constraints and has |(c_j x_j)|_2 < radius, c_j the norm of column j of W^(1/2) A
    /// (infinite when the combination vanishes exactly).
    pub radius: f64,
}

/// x / y with 0 / 0 = 0.
fn over(x: f64, y: f64) -> f64 {
    if x == 0.0 {
        0.0
    } else {
        x / y
    }
}

/// The norm of a constraint row in the variables c_j z_j.
fn row_norm(s: &Scaled, row: &[f64]) -> f64 {
    norm(&row.iter().zip(&s.cn).map(|(g, c)| g / c).collect::<Vec<_>>())
}

/// The size of a point, by which the slack of a row is measured besides its side: SPEC.md, "The four ratios".
struct Size {
    /// |(c_j z_j)|
    zn: f64,
    /// 2^(k - dj), k the largest dj: what takes a row's entries to the caller's units; and |x| there, times 2^-k.
    unit: Vec<f64>,
    xn: f64,
}

impl Size {
    fn new(s: &Scaled, z: &[f64]) -> Size {
        let k = s.dj.iter().max().copied().unwrap_or(0);
        let xn = norm(&z.iter().zip(&s.dj).map(|(z, d)| ldexp(*z, d - k)).collect::<Vec<_>>());
        Size { zn: zsize(s, z), unit: s.dj.iter().map(|d| ldexp(1.0, (k - d).min(1000))).collect(), xn }
    }
    /// For a row with entries (j, g_j), length `len` in the variables c_j z_j, terms of size `act`, side h: 1e-4 of its
    /// terms, and a trace of the whole solution, which is cut where it would be large beside the row in the caller's units.
    fn own(&self, row: impl Iterator<Item = (usize, f64)>, len: f64, act: f64, h: f64) -> f64 {
        let plain = norm(&row.filter(|t| t.1 != 0.0).map(|(j, g)| g * self.unit[j]).collect::<Vec<_>>()) * self.xn;
        1e-4 * act + (1e-8 * self.zn * len).min(CUT * (act + h.abs() + plain))
    }
    fn of_row(&self, row: &[f64], len: f64, act: f64, h: f64) -> f64 {
        self.own(row.iter().copied().enumerate(), len, act, h)
    }
}

/// No row may be broken by more than 1e-10 times this of its side, its terms and |row| |x| in the caller's units.
const CUT: f64 = 1e2;

fn zsize(s: &Scaled, z: &[f64]) -> f64 {
    norm(&z.iter().zip(&s.cn).map(|(z, c)| z * c).collect::<Vec<_>>())
}

/// What is known of a point.
pub struct Judged {
    pub ratios: Ratios,
    /// The bound of (2 (objective - minimum))^(1/2) over what is allowed (SPEC.md, "The excess"): at most 1 in an optimal
    /// answer. The ratios alone say little about it when A is badly conditioned.
    pub excess: f64,
    /// The multipliers corrected by the rest of the stationarity condition, and their working set where it is smaller.
    pub better: Option<Mult>,
    pub set: Option<Work>,
}

/// The four ratios. The products are summed in twice the working precision: with large multipliers or badly scaled rows
/// a plain sum can come out as 0 where the exact value isn't small. A row is measured by the size of its own terms,
/// never by the size of the whole solution alone: one large coefficient must not switch off the constraints on others.
///
/// `set` is the working set the point comes from: from it the bound of the excess is made.
pub fn ratios(s: &Scaled, z: &[f64], y: &Mult, set: Option<(&Work, &[usize])>, cancel: Cancel) -> Result<Judged, Error> {
    let (mut r, sizes) = residual(s, z, cancel)?;
    let rn = weighted(&r.iter().map(|r| r.0).collect::<Vec<_>>(), &s.mant);
    // from here on W (A z - b), the weights being exact
    r.iter_mut().zip(&s.wt).for_each(|(r, &w)| {
        let mut t = Sum2::new();
        t.add(w, r.0);
        t.add(w, r.1);
        *r = t.parts();
    });
    let mut g: Vec<Sum2> = Vec::with_capacity(s.p);
    let mut work = 0;
    for j in 0..s.p {
        every(&mut work, r.len(), cancel)?;
        let mut t = Sum2::new();
        s.a.col(j).iter().zip(&r).for_each(|(&a, r)| {
            t.add(a, r.0);
            t.add(a, r.1);
        });
        g.push(t);
    }
    let grad: Vec<(f64, f64)> = g.iter().map(Sum2::parts).collect();
    // the sizes of the multipliers' terms in each component of the gradient
    let mut terms = vec![0.0f64; s.p];
    let sz = Size::new(s, z);
    let zn = sz.zn;
    let beta = s.bnorm.max(rn).max(1e-4 * zn);
    // for every row and bound: |slack|, and the size of the row's terms and side
    let mut gaps = [vec![(0.0, 0.0); s.f.len()], vec![(0.0, 0.0); s.h.len()], vec![(0.0, 0.0); s.p], vec![(0.0, 0.0); s.p]];
    // the size of the sides met with equality, in the variables c_j z_j
    let mut sides = 0.0f64;
    let mut o = Ratios { stationarity: 0.0, violation: 0.0, negativity: 0.0, complementarity: 0.0 };
    let up = |slot: &mut f64, v: f64| *slot = if v.is_nan() { f64::INFINITY } else { slot.max(v) };
    let mut minus = |g: &mut [Sum2], m: f64, row: &[f64]| {
        if m != 0.0 {
            for ((g, t), &x) in g.iter_mut().zip(&mut terms).zip(row) {
                g.add(-m, x);
                *t += (m * x).abs();
            }
        }
    };
    for (i, &m) in y.m.iter().enumerate() {
        every(&mut work, s.p, cancel)?;
        let row = s.et.col(i);
        minus(&mut g, m, row);
        let len = row_norm(s, row);
        let d = slack(row, z, s.f[i]).abs();
        gaps[0][i] = (d, activity(row, z) + s.f[i].abs());
        if len > 0.0 {
            sides = sides.max(s.f[i].abs() / len);
            up(&mut o.violation, over(d, s.f[i].abs() + sz.of_row(row, len, activity(row, z), s.f[i])));
        } else if d != 0.0 {
            o.violation = f64::INFINITY;
        }
    }
    let mut ineq = |sl: f64, v: f64, len: f64, h: f64, own: f64, o: &mut Ratios| {
        if sl.abs() <= TOL * (h.abs() + own) {
            sides = sides.max(h.abs() / len);
        }
        up(&mut o.violation, over((-sl).max(0.0), h.abs() + own));
        up(&mut o.negativity, over((-v).max(0.0) * len, beta));
        // |v slack| / (beta (|y| + |h| / len) + |v| own), without products that leave the range
        let t = over((v * len).abs(), beta);
        up(&mut o.complementarity, over(t * (sl / len).abs(), zn + h.abs() / len + t * (own / len)));
    };
    for (i, &v) in y.v.iter().enumerate() {
        every(&mut work, s.p, cancel)?;
        let row = s.gt.col(i);
        minus(&mut g, v, row);
        let len = row_norm(s, row);
        if len > 0.0 && s.h[i].is_finite() {
            let (sl, act) = (slack(row, z, s.h[i]), activity(row, z));
            ineq(sl, v, len, s.h[i], sz.of_row(row, len, act, s.h[i]), &mut o);
            gaps[1][i] = (sl.abs(), act + s.h[i].abs());
        }
    }
    for j in 0..s.p {
        // the bound's normal has length 1 / c_j in the variables c_j z_j
        let len = 1.0 / s.cn[j];
        let own = |h: f64| sz.own(std::iter::once((j, 1.0)), len, z[j].abs(), h);
        if s.lo[j].is_finite() {
            ineq(z[j] - s.lo[j], y.lower[j], len, s.lo[j], own(s.lo[j]), &mut o);
            gaps[2][j].0 = (z[j] - s.lo[j]).abs();
        }
        if s.hi[j].is_finite() {
            ineq(s.hi[j] - z[j], y.upper[j], len, s.hi[j], own(s.hi[j]), &mut o);
            gaps[3][j].0 = (s.hi[j] - z[j]).abs();
        }
        g[j].add(-1.0, y.lower[j]);
        g[j].add(1.0, y.upper[j]);
        terms[j] += y.lower[j].abs() + y.upper[j].abs();
    }
    for ((g, t), c) in g.iter().zip(&terms).zip(&s.cn) {
        up(&mut o.stationarity, over((g.value() / c).abs(), beta + 1e-5 * (t / c)));
    }
    let Some((set, indep)) = set else { return Ok(Judged { ratios: o, excess: f64::INFINITY, better: None, set: None }) };
    let (short, better, smaller) = set.dual_point(s, indep, y, &grad, EXCESS * rn + LOST * (s.bnorm + sides), cancel)?;
    // sum of |multiplier x slack|, and of |multiplier| x (terms of the row and its side)
    let (mut comp, mut load) = (0.0f64, 0.0f64);
    for (gaps, y) in gaps.iter().zip([&better.m, &better.v, &better.lower, &better.upper]) {
        for (&(gap, terms), y) in gaps.iter().zip(y).filter(|(_, y)| **y != 0.0) {
            comp += y.abs() * gap;
            load += y.abs() * terms;
        }
    }
    let root = short.hypot((2.0 * comp).sqrt());
    const ROUND: f64 = 8.0 * f64::EPSILON;
    let allowed = EXCESS * rn + (ROUND * sizes + (2.0 * ROUND * load).sqrt()).min(LOST * (s.bnorm + sides));
    let e = over(root, allowed);
    Ok(Judged { ratios: o, excess: if e.is_nan() { f64::INFINITY } else { e }, better: Some(better), set: smaller })
}

/// The gradient `grad` = A'W(A z - b), each entry a sum of two doubles, less A'tau (`tau` empty: 0) and the
/// combination of the rows with y.
pub fn left_over(s: &Scaled, grad: &[(f64, f64)], tau: &[f64], y: &Mult, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let mut g: Vec<Sum2> = grad.iter().map(|&(hi, lo)| Sum2 { hi, lo, ..Sum2::new() }).collect();
    let mut work = 0;
    if !tau.is_empty() {
        for (j, g) in g.iter_mut().enumerate() {
            every(&mut work, tau.len(), cancel)?;
            s.a.col(j).iter().zip(tau).for_each(|(&a, &t)| g.add(-a, t));
        }
    }
    for (t, ys) in [(&s.et, &y.m), (&s.gt, &y.v)] {
        for (i, &m) in ys.iter().enumerate().filter(|(_, m)| **m != 0.0) {
            every(&mut work, s.p, cancel)?;
            g.iter_mut().zip(t.col(i)).for_each(|(g, &x)| g.add(-m, x));
        }
    }
    for (j, g) in g.iter_mut().enumerate() {
        g.add(-1.0, y.lower[j]);
        g.add(1.0, y.upper[j]);
    }
    Ok(g.iter().map(Sum2::value).collect())
}

/// Allowed: |A (x - best x)| <= this times |A x - b|, in the norm with the weights.
const EXCESS: f64 = 1e-3;
/// And what rounding x can cost, but no more than this times the size of the data.
const LOST: f64 = 1e-5;

/// A z - b without the weights, each entry as a sum of two doubles; and the norm (with the weights) of |A| |z| + |b|.
/// In blocks of rows, so that the sums take no memory to speak of.
pub fn residual(s: &Scaled, z: &[f64], cancel: Cancel) -> Result<(Vec<(f64, f64)>, f64), Error> {
    const ROWS: usize = 4096;
    let n = s.b.len();
    let mut out = Vec::with_capacity(n);
    let mut sizes = Vec::with_capacity(n / ROWS + 1);
    let mut work = 0;
    for i0 in (0..n).step_by(ROWS) {
        let i1 = (i0 + ROWS).min(n);
        let mut rs: Vec<Sum2> = (i0..i1).map(|_| Sum2::new()).collect();
        for (j, &t) in z.iter().enumerate() {
            every(&mut work, i1 - i0, cancel)?;
            rs.iter_mut().zip(&s.a.col(j)[i0..i1]).for_each(|(r, &a)| r.add(a, t));
        }
        rs.iter_mut().zip(&s.b[i0..i1]).for_each(|(r, &b)| r.add(-1.0, b));
        sizes.push(weighted(&rs.iter().map(|r| r.abs).collect::<Vec<_>>(), s.mant.get(i0..i1).unwrap_or(&[])));
        out.extend(rs.iter().map(Sum2::parts));
    }
    Ok((out, norm(&sizes)))
}

/// |W^(1/2) (A x - b)| for x in the caller's units, over 2^bs. From the data themselves: the rounded square roots of the
/// weights multiply a residual, never the terms that cancel in it.
pub fn distance(s: &Scaled, x: &[f64], cancel: Cancel) -> Result<f64, Error> {
    let z: Vec<f64> = x.iter().zip(&s.dj).map(|(x, d)| ldexp(*x, -d - s.bs)).collect();
    Ok(weighted(&residual(s, &z, cancel)?.0.iter().map(|r| r.0).collect::<Vec<_>>(), &s.mant))
}

/// A (d + e) without the weights, summed in doubled precision.
pub fn image_of(s: &Scaled, d: &[f64], e: &[f64], cancel: Cancel) -> Result<Vec<f64>, Error> {
    const ROWS: usize = 4096;
    let n = s.b.len();
    let mut out = Vec::with_capacity(n);
    let mut work = 0;
    for i0 in (0..n).step_by(ROWS) {
        let i1 = (i0 + ROWS).min(n);
        let mut rs: Vec<Sum2> = (i0..i1).map(|_| Sum2::new()).collect();
        for (j, (&d, &e)) in d.iter().zip(e).enumerate() {
            every(&mut work, 2 * (i1 - i0), cancel)?;
            rs.iter_mut().zip(&s.a.col(j)[i0..i1]).for_each(|(r, &a)| {
                r.add(a, d);
                r.add(a, e);
            });
        }
        out.extend(rs.iter().map(Sum2::value));
    }
    Ok(out)
}

/// row'(d + e)
pub fn pair(row: &[f64], d: &[f64], e: &[f64]) -> f64 {
    let mut t = Sum2::new();
    for ((&a, &d), &e) in row.iter().zip(d).zip(e) {
        t.add(a, d);
        t.add(a, e);
    }
    t.value()
}

/// (sum of the pairs)'(d + e)
pub fn along(pairs: &[(f64, f64)], d: &[f64], e: &[f64]) -> f64 {
    let mut t = Sum2::new();
    for ((&(hi, lo), &d), &e) in pairs.iter().zip(d).zip(e) {
        t.add(hi, d);
        t.add(hi, e);
        t.add(lo, d);
    }
    t.value()
}

/// row'z - side
pub fn slack(row: &[f64], z: &[f64], side: f64) -> f64 {
    let mut t = Sum2::new();
    row.iter().zip(z).for_each(|(&a, &z)| t.add(a, z));
    t.add(-1.0, side);
    t.value()
}

/// The sum of the sizes of the terms of row'z.
pub fn activity(row: &[f64], z: &[f64]) -> f64 {
    row.iter().zip(z).map(|(a, z)| (a * z).abs()).sum()
}

/// A sum of products in twice the working precision.
pub struct Sum2 {
    hi: f64,
    lo: f64,
    /// sum of the terms' absolute values, and their number
    pub abs: f64,
    n: f64,
    /// no operation so far has rounded
    exact: bool,
}

impl Sum2 {
    fn new() -> Sum2 {
        Sum2 { hi: 0.0, lo: 0.0, abs: 0.0, n: 0.0, exact: true }
    }
    fn add(&mut self, a: f64, b: f64) {
        if a == 0.0 || b == 0.0 {
            return;
        }
        let p = a * b;
        // the product's rounding error, by Dekker's splitting; the splitting itself overflows for factors near the end
        // of the range, where the (slower) fused operation takes its place
        let e = if a.abs().max(b.abs()) > 1e290 {
            a.mul_add(b, -p)
        } else {
            let (ta, tb) = (134217729.0 * a, 134217729.0 * b);
            let (ah, bh) = (ta - (ta - a), tb - (tb - b));
            let (al, bl) = (a - ah, b - bh);
            ((ah * bh - p) + ah * bl + al * bh) + al * bl
        };
        let t = self.hi + p;
        let bb = t - self.hi;
        let more = ((self.hi - (t - bb)) + (p - bb)) + e;
        self.exact &= more == 0.0 && (a.abs() == 1.0 || p.abs() > 1e-270);
        self.lo += more;
        self.hi = t;
        self.abs += p.abs();
        self.n += 1.0;
    }
    pub fn value(&self) -> f64 {
        self.hi + self.lo
    }
    /// The value as a sum of two doubles.
    fn parts(&self) -> (f64, f64) {
        let v = self.hi + self.lo;
        (v, self.lo - (v - self.hi))
    }
    /// A bound of the error of `value`.
    fn slop(&self) -> f64 {
        let u = f64::EPSILON;
        if self.exact {
            return 0.0;
        }
        u * self.value().abs() + 4.0 * self.n * self.n * u * u * self.abs + self.n * f64::MIN_POSITIVE
    }
}

/// The combination of the rows with multipliers y: for each variable the sum, with the size of its terms in `abs`.
pub fn combination(s: &Scaled, y: &Mult) -> Vec<Sum2> {
    let mut comb: Vec<Sum2> = (0..s.p).map(|_| Sum2::new()).collect();
    for (t, ys) in [(&s.et, &y.m), (&s.gt, &y.v)] {
        for (i, &m) in ys.iter().enumerate().filter(|(_, m)| **m != 0.0) {
            comb.iter_mut().zip(t.col(i)).for_each(|(c, &x)| c.add(m, x));
        }
    }
    for (j, c) in comb.iter_mut().enumerate() {
        c.add(1.0, y.lower[j]);
        c.add(-1.0, y.upper[j]);
    }
    comb
}

/// f'm + h'v + l'lower - u'upper times 2^-down, the sum of the lengths of the rows with their multipliers, and down.
fn gap_of(s: &Scaled, y: &Mult) -> (Sum2, f64, i32) {
    let mut total = 0.0;
    let mut parts: Vec<(f64, f64)> = Vec::new();
    for (t, sides, ys) in [(&s.et, &s.f, &y.m), (&s.gt, &s.h, &y.v)] {
        for (i, &m) in ys.iter().enumerate().filter(|(_, m)| **m != 0.0) {
            // (a row of zeros counts with its multiplier)
            let len = row_norm(s, t.col(i));
            total += m.abs() * if len > 0.0 { len } else { 1.0 };
            parts.push((m, sides[i]));
        }
    }
    for j in 0..s.p {
        for (b, v, sign) in [(s.lo[j], y.lower[j], 1.0), (s.hi[j], y.upper[j], -1.0)] {
            if v != 0.0 {
                total += v / s.cn[j];
                parts.push((sign * v, b));
            }
        }
    }
    // sides near the ends of the range are taken smaller or larger, so that their sum stays within it
    let most = parts.iter().fold(0.0f64, |m, p| m.max(p.1.abs()));
    let down = if most > 1e290 { 64 } else if most < 1e-200 { -512 } else { 0 };
    let mut gap = Sum2::new();
    parts.iter().for_each(|&(m, side)| gap.add(m, ldexp(side, -down)));
    (gap, total, down)
}

/// The gap over the sum of the sizes of its terms.
pub fn gap_share(s: &Scaled, y: &Mult) -> f64 {
    let gap = gap_of(s, y).0;
    over(gap.value() - gap.slop(), gap.abs)
}

/// Test (m, v) as a certificate of infeasibility (SPEC.md, "Infeasible"): in every single variable the combination must
/// cancel to rounding, measured by its own terms there. That test doesn't change with the units of the variables, so a
/// column that is tiny in A can't hide a combination that doesn't vanish. The gap is measured by the sides and by the terms
/// at `at`, the point where the contradiction was met: the sides alone can all be 0, or have multipliers that are nothing
/// but rounding, and then any gap looks large beside them. What is left of the combination is no matter where it is known to
/// be the rounding of the multipliers (`Ground::Exact`). Else a feasible point can lie at a distance, and it must be a
/// ten million times larger than everything that says how large x may be: b, the sides, and 1.
pub fn certificate(s: &Scaled, y: &Mult, ground: &Ground) -> Option<Result<Certificate, Error>> {
    if y.v.iter().chain(&y.lower).chain(&y.upper).any(|&v| v < 0.0) {
        return None;
    }
    let (gap, total, down) = gap_of(s, y);
    let size = gap.abs;
    if !(total > 0.0 && total.is_finite() && size.is_finite()) {
        return None;
    }
    let comb = combination(s, y);
    let left = |c: &Sum2| c.value().abs() + c.slop();
    let worst = comb.iter().map(|c| over(left(c), c.abs)).fold(0.0, f64::max);
    let g = gap.value() - gap.slop();
    let shown = match ground {
        Ground::Alone => worst == 0.0 && g > 0.0,
        Ground::Exact(at) | Ground::Far(at) => {
            let terms: f64 = comb.iter().zip(at).map(|(c, &z)| if c.abs > 0.0 { c.abs * ldexp(z, -down).abs() } else { 0.0 }).sum();
            worst <= 1e-13
                && g > 1e-9 * size + 1e-13 * terms
                && g >= 1e6 * worst * (size + terms)
                && (worst == 0.0 || matches!(ground, Ground::Exact(_)) || {
                    let t = norm(&comb.iter().zip(&s.cn).map(|(c, n)| c.abs / n).collect::<Vec<_>>());
                    let one: f64 = comb.iter().zip(&s.dj).filter(|(c, _)| c.abs > 0.0).map(|(c, d)| ldexp(c.abs, -d - s.bs - down)).sum();
                    g >= FAR * worst * (size + terms + t * ldexp(s.bnorm + needed(s), -down) + one)
                })
        }
    };
    if !shown {
        return None;
    }
    let rho = norm(&comb.iter().zip(&s.cn).map(|(c, n)| left(c) / n).collect::<Vec<_>>());
    let radius = if rho == 0.0 { f64::INFINITY } else { g / rho * (1.0 - 1e-12) };
    // brought near 1 by a power of two: a division would round the multipliers and spoil the radius
    let k = ilogb(total);
    let build = || {
        Ok(Certificate {
            multipliers: Multipliers {
                m: unscale(&y.m, 0.0, &|i| s.er[i] - k)?,
                v: unscale(&y.v, 0.0, &|i| s.gr[i] - k)?,
                lower: unscale(&y.lower, 0.0, &|j| -s.dj[j] - k)?,
                upper: unscale(&y.upper, 0.0, &|j| -s.dj[j] - k)?,
            },
            gap: unscale(&[gap.value()], 1e-13 * gap.value(), &|_| s.bs + down - k)?[0],
            // rounded down where it is subnormal; infinite only where it is a proof, not where a number is too large
            radius: if rho == 0.0 { f64::INFINITY } else { (ldexp(radius, s.bs + down) * (1.0 - 1e-15)).min(f64::MAX) },
        })
    };
    Some(build())
}

/// Is the gap no more than the rounding of the rows' terms at a point as large as b? Then a point may well pass as optimal, and
/// is tried for first.
pub fn faint(s: &Scaled, y: &Mult) -> bool {
    let (gap, _, down) = gap_of(s, y);
    let t = norm(&combination(s, y).iter().zip(&s.cn).map(|(c, n)| c.abs / n).collect::<Vec<_>>());
    gap.value() <= 1e-13 * t * ldexp(s.bnorm, -down)
}

/// How much larger than everything known of x a point must be to be called out of reach.
const FAR: f64 = 1e7;

/// What a contradiction rests on.
pub enum Ground {
    /// A row or a variable contradicts itself (l > u, 0'x >= 1): that holds whatever the size of the gap.
    Alone,
    /// The point where the method found no way on; and a small change of the multipliers makes the combination vanish exactly.
    Exact(Vec<f64>),
    /// The same point; and nothing known of the combination but its size.
    Far(Vec<f64>),
}

/// Every feasible point has |(c_j z_j)| >= this: what the sides alone ask for.
fn needed(s: &Scaled) -> f64 {
    let row = |t: &[f64], h: f64| {
        let len = row_norm(s, t);
        if len > 0.0 { h / len } else { 0.0 }
    };
    let of_e = s.f.iter().enumerate().map(|(i, f)| row(s.et.col(i), f.abs()));
    let of_g = s.h.iter().enumerate().filter(|t| *t.1 > 0.0).map(|(i, &h)| row(s.gt.col(i), h));
    let of_x = (0..s.p).map(|j| s.lo[j].max(-s.hi[j]) * s.cn[j]);
    of_e.chain(of_g).chain(of_x).fold(0.0, f64::max)
}

/// `v_i` 2^e(i); refused where the result is infinite, or so small that digits worth `keep` are lost.
fn unscale(v: &[f64], keep: f64, e: &dyn Fn(usize) -> i32) -> Result<Vec<f64>, Error> {
    let mut out = Vec::with_capacity(v.len());
    for (i, &x) in v.iter().enumerate() {
        let y = if x == 0.0 { 0.0 } else { ldexp(x, e(i)) };
        if !y.is_finite() || (y.abs() < f64::MIN_POSITIVE && (ldexp(y, -e(i)) - x).abs() > keep) {
            return Err(Error::Range);
        }
        out.push(y);
    }
    Ok(out)
}

/// by (x 2^e)^2: x^2 alone may leave the range where the result is well inside it.
pub fn square(x: f64, e: i32, by: f64) -> f64 {
    if x == 0.0 || !x.is_finite() {
        return x;
    }
    let k = ilogb(x);
    let m = ldexp(x, -k);
    ldexp(by * m * m, 2 * (e + k))
}

/// The constraints that hold with equality to the tolerance.
fn active(s: &Scaled, z: &[f64], cancel: Cancel) -> Result<Vec<Active>, Error> {
    let (mut out, mut work) = (Vec::new(), 0);
    let sz = Size::new(s, z);
    let near = |sl: f64, own: f64, h: f64| sl.abs() <= TOL * (own + h.abs());
    for i in 0..s.h.len() {
        every(&mut work, 4 * s.p, cancel)?;
        let row = s.gt.col(i);
        if s.h[i].is_finite() && near(slack(row, z, s.h[i]), sz.of_row(row, row_norm(s, row), activity(row, z), s.h[i]), s.h[i]) {
            out.push(Active::Row(i));
        }
    }
    for j in 0..s.p {
        let own = |h: f64| sz.own(std::iter::once((j, 1.0)), 1.0 / s.cn[j], z[j].abs(), h);
        if s.lo[j].is_finite() && near(z[j] - s.lo[j], own(s.lo[j]), s.lo[j]) {
            out.push(Active::Lower(j));
        }
        if s.hi[j].is_finite() && near(s.hi[j] - z[j], own(s.hi[j]), s.hi[j]) {
            out.push(Active::Upper(j));
        }
    }
    Ok(out)
}

pub fn finish(q: &Problem, s: &Scaled, out: Outcome, cancel: Cancel) -> Result<Solution, Error> {
    let mut sol = Solution {
        status: Status::NotConverged(Reason::Tolerance),
        x: Vec::new(),
        multipliers: Multipliers::default(),
        active: Vec::new(),
        objective: f64::NAN,
        residuals: Vec::new(),
        iterations: out.changes,
        ratios: Ratios::NONE,
        unique: out.unique,
        dependent_equalities: out.dependent,
        certificate: None,
        stats: None,
    };
    match out.found {
        Found::Nothing(r) => sol.status = Status::NotConverged(r),
        Found::Infeasible(y, at) => {
            let c = certificate(s, &y, &at).ok_or(Error::Internal)??;
            sol.status = Status::Infeasible;
            sol.certificate = Some(c);
        }
        Found::Point { z, y, capped, ratios, excess, .. } => {
            sol.ratios = ratios;
            sol.status = if sol.ratios.max() <= TOL && excess <= 1.0 {
                Status::Optimal
            } else if capped {
                Status::NotConverged(Reason::Cap)
            } else {
                Status::NotConverged(Reason::Tolerance)
            };
            // a variable at a bound is that bound, digit for digit
            // (what underflow takes from x_j must be small in A x too, not only beside the other entries)
            let small = if s.bnorm > 0.0 { norm(&z).min(s.bnorm) } else { norm(&z) };
            sol.x = unscale(&z, 1e-13 * small, &|j| s.dj[j] + s.bs)?;
            for j in 0..s.p {
                if z[j] == s.lo[j] {
                    sol.x[j] = q.l[j];
                } else if z[j] == s.hi[j] {
                    sol.x[j] = q.u[j];
                }
                // (a side that is subnormal after scaling was rounded there)
                sol.x[j] = sol.x[j].max(q.l.get(j).copied().unwrap_or(f64::NEG_INFINITY)).min(q.u.get(j).copied().unwrap_or(f64::INFINITY));
            }
            let rn = distance(s, &sol.x, cancel)?;
            sol.objective = square(rn, s.bs, 0.5);
            let mut work = 0;
            sol.residuals.reserve_exact(s.b.len());
            for i in 0..s.b.len() {
                every(&mut work, s.p, cancel)?;
                sol.residuals.push(-slack(&q.a[i * s.p..(i + 1) * s.p], &sol.x, q.b[i]));
            }
            let keep = 1e-14 * s.bnorm.max(rn).max(1e-4 * zsize(s, &z));
            sol.multipliers = Multipliers {
                m: unscale(&y.m, keep, &|i| s.er[i] + s.bs)?,
                v: unscale(&y.v, keep, &|i| s.gr[i] + s.bs)?,
                lower: unscale(&y.lower, keep, &|j| s.bs - s.dj[j])?,
                upper: unscale(&y.upper, keep, &|j| s.bs - s.dj[j])?,
            };
            if sol.residuals.iter().any(|x| !x.is_finite()) {
                return Err(Error::Range);
            }
            // The answer as it is returned, in the scaled units again. It differs from z and y only where a number has lost
            // digits by underflow; then the ratios are taken anew, and an answer that misses a tolerance by this is refused.
            let again = |v: &[f64], e: &dyn Fn(usize) -> i32| v.iter().enumerate().map(|(i, &x)| ldexp(x, -e(i))).collect::<Vec<_>>();
            let to = &sol.multipliers;
            let (zr, yr) = (
                again(&sol.x, &|j| s.dj[j] + s.bs),
                Mult { m: again(&to.m, &|i| s.er[i] + s.bs), v: again(&to.v, &|i| s.gr[i] + s.bs), lower: again(&to.lower, &|j| s.bs - s.dj[j]), upper: again(&to.upper, &|j| s.bs - s.dj[j]) },
            );
            if zr != z || yr.m != y.m || yr.v != y.v || yr.lower != y.lower || yr.upper != y.upper {
                sol.ratios = self::ratios(s, &zr, &yr, None, cancel)?.ratios;
                if sol.status == Status::Optimal && sol.ratios.max() > TOL {
                    return Err(Error::Range);
                }
            }
            sol.active = active(s, &zr, cancel)?;
        }
    }
    Ok(sol)
}
