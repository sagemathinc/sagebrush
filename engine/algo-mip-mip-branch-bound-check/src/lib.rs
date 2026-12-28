//! Checks an answer of a mixed-integer solver against the given data, in exact arithmetic. Shares no code with the
//! solver. All sums of products of up to three doubles are held exactly in a fixed-point number.

/// A fixed-point number from 2^-3232 to 2^3200 in signed digits of 32 bits.
#[derive(Clone)]
struct Fixed {
    d: Vec<i64>,
    adds: u32,
}

const DIGITS: usize = 206;
/// Exponent of the lowest digit; 3 * -1074 = -3222 is the lowest bit of a product of three doubles.
const LOW: i32 = -3232;

/// Mantissa and exponent: |v| = m 2^e.
fn parts(v: f64) -> (u64, i32) {
    let b = v.to_bits();
    let e = ((b >> 52) & 0x7ff) as i32;
    let m = b & ((1 << 52) - 1);
    if e == 0 { (m, -1074) } else { (m | (1 << 52), e - 1075) }
}

impl Fixed {
    fn new() -> Fixed {
        Fixed { d: vec![0; DIGITS], adds: 0 }
    }

    fn clear(&mut self) {
        self.d.fill(0);
        self.adds = 0;
    }

    /// Adds a b c, all finite.
    fn add3(&mut self, a: f64, b: f64, c: f64) {
        let ((ma, ea), (mb, eb), (mc, ec)) = (parts(a), parts(b), parts(c));
        if ma == 0 || mb == 0 || mc == 0 {
            return;
        }
        let negative = a.is_sign_negative() ^ b.is_sign_negative() ^ c.is_sign_negative();
        let ab = ma as u128 * mb as u128;
        let low = (ab & u64::MAX as u128) * mc as u128;
        let high = (ab >> 64) * mc as u128 + (low >> 64);
        // the product as five digits of 32 bits
        let w = [low as u32, (low >> 32) as u32, high as u32, (high >> 32) as u32, (high >> 64) as u32];
        let shift = (ea + eb + ec - LOW) as usize;
        let (at, bit) = (shift / 32, shift % 32);
        let mut carry = 0u64;
        for k in 0..6 {
            let t = ((*w.get(k).unwrap_or(&0) as u64) << bit) | carry;
            carry = t >> 32;
            let t = (t & 0xffff_ffff) as i64;
            self.d[at + k] += if negative { -t } else { t };
        }
        self.adds += 1;
        if self.adds > 1 << 29 {
            self.normalise();
        }
    }

    fn add(&mut self, a: f64) {
        self.add3(a, 1.0, 1.0);
    }

    /// Digits into 0 .. 2^32 but for the top one, which carries the sign.
    fn normalise(&mut self) {
        let mut carry = 0;
        for d in &mut self.d[..DIGITS - 1] {
            let t = *d + carry;
            *d = t & 0xffff_ffff;
            carry = t >> 32;
        }
        self.d[DIGITS - 1] += carry;
        self.adds = 1;
    }

    fn sign(&mut self) -> i32 {
        self.normalise();
        match self.d[DIGITS - 1] {
            t if t < 0 => -1,
            _ => self.d.iter().any(|&d| d != 0) as i32,
        }
    }
}

/// The problem: minimise c'x, rl <= Ax <= ru, l <= x <= u, x_j integer where `integer[j]`. A by columns.
#[derive(Clone, Copy)]
pub struct Model<'a> {
    pub m: usize,
    pub n: usize,
    pub colptr: &'a [usize],
    pub rowind: &'a [usize],
    pub values: &'a [f64],
    pub c: &'a [f64],
    pub rl: &'a [f64],
    pub ru: &'a [f64],
    pub l: &'a [f64],
    pub u: &'a [f64],
    pub integer: &'a [bool],
}

#[derive(Clone, Debug)]
pub enum Body {
    /// `down`: x_var <= at; `up`: x_var >= at + 1.
    Split { var: usize, at: f64, down: usize, up: usize },
    /// The vector proves the bound, or infeasibility.
    Leaf { y: Option<usize>, infeasible: bool, bound: f64 },
}

#[derive(Clone, Debug)]
pub struct Node {
    /// Vector, and bounds (variable, upper, value) that it proves for the points below the global bound.
    pub fixing: Option<(usize, Vec<(usize, bool, f64)>)>,
    pub body: Body,
}

#[derive(Clone, Debug, Default)]
pub struct Tree {
    pub nodes: Vec<Node>,
    pub vectors: Vec<Vec<f64>>,
}

type Outcome = Result<(), String>;

fn fail<T>(s: impl Into<String>) -> Result<T, String> {
    Err(s.into())
}

/// Shapes and finiteness, so that nothing below can panic.
fn shape(p: &Model) -> Outcome {
    let nz = p.rowind.len();
    let ok = p.colptr.len() == p.n + 1
        && p.values.len() == nz
        && [p.c.len(), p.l.len(), p.u.len(), p.integer.len()] == [p.n; 4]
        && [p.rl.len(), p.ru.len()] == [p.m; 2]
        && p.colptr[0] == 0
        && p.colptr[p.n] == nz
        && p.colptr.windows(2).all(|w| w[0] <= w[1])
        && p.rowind.iter().all(|&i| i < p.m)
        && p.values.iter().chain(p.c).all(|v| v.is_finite())
        && p.l.iter().chain(p.u).chain(p.rl).chain(p.ru).all(|v| !v.is_nan());
    if ok { Ok(()) } else { fail("the problem is malformed") }
}

fn whole(v: f64) -> bool {
    v.is_finite() && v.fract() == 0.0
}

/// The incumbent: exact integers on I, every bound and row violated by at most `tol` in exact arithmetic, and
/// `objective` within one unit in the last place (or 2^-1022) of c'x.
pub fn point(p: &Model, x: &[f64], objective: f64, tol: f64) -> Outcome {
    shape(p)?;
    if x.len() != p.n || x.iter().any(|v| !v.is_finite()) || !objective.is_finite() || !(tol >= 0.0 && tol.is_finite()) {
        return fail("a number is not finite or the length is wrong");
    }
    let mut s = Fixed::new();
    let mut rows = vec![Vec::new(); p.m];
    for j in 0..p.n {
        if p.integer[j] && !whole(x[j]) {
            return fail(format!("x[{j}] = {} is not an integer", x[j]));
        }
        for (b, sign) in [(p.l[j], 1.0), (p.u[j], -1.0)] {
            if b.is_finite() {
                s.clear();
                s.add(sign * b);
                s.add(-sign * x[j]);
                s.add(-tol);
                if s.sign() > 0 {
                    return fail(format!("x[{j}] is outside its bounds"));
                }
            } else if b == sign * f64::INFINITY {
                return fail("an infinite bound on the wrong side");
            }
        }
        for k in p.colptr[j]..p.colptr[j + 1] {
            rows[p.rowind[k]].push((p.values[k], x[j]));
        }
    }
    for i in 0..p.m {
        for (b, sign) in [(p.rl[i], 1.0), (p.ru[i], -1.0)] {
            if b.is_finite() {
                s.clear();
                s.add(sign * b);
                rows[i].iter().for_each(|&(a, x)| s.add3(-sign, a, x));
                s.add(-tol);
                if s.sign() > 0 {
                    return fail(format!("row {i} is violated"));
                }
            } else if b == sign * f64::INFINITY {
                return fail("an infinite bound on the wrong side");
            }
        }
    }
    let size = objective.abs();
    // the largest double has no finite neighbour above
    let ulp = if size == f64::MAX { size - size.next_down() } else { size.next_up() - size }.max(f64::MIN_POSITIVE);
    for sign in [1.0, -1.0] {
        s.clear();
        p.c.iter().zip(x).for_each(|(&c, &x)| s.add3(sign, c, x));
        s.add(-sign * objective);
        s.add(-ulp);
        if s.sign() > 0 {
            return fail("the objective is not c'x");
        }
    }
    Ok(())
}

/// If all costs are on integer variables and multiples of a number g 2^-e (g an integer, e <= 20): that number.
fn spacing(p: &Model) -> Option<f64> {
    let mut e = 0;
    for j in 0..p.n {
        if p.c[j] != 0.0 {
            let k = (0..=20).find(|&k| (p.c[j] * f64::powi(2.0, k)).fract() == 0.0)?;
            if !p.integer[j] || (p.c[j] * f64::powi(2.0, k)).abs() >= 9007199254740992.0 {
                return None;
            }
            e = e.max(k);
        }
    }
    let f = f64::powi(2.0, e);
    if p.c.iter().any(|c| (c * f).abs() >= 9007199254740992.0) {
        return None;
    }
    // the remainder of two doubles is exact
    let g = p.c.iter().fold(0.0f64, |a, c| {
        let (mut a, mut b) = (a, (c * f).abs());
        while b != 0.0 {
            (a, b) = (b, a % b);
        }
        a
    });
    (g > 0.0).then_some(g / f)
}

struct Work<'a> {
    p: Model<'a>,
    step: Option<f64>,
    z: Fixed,
    total: Fixed,
}

impl Work<'_> {
    /// Does y prove c'x >= claim on the box (cost), or that the box has no feasible point (not cost)? In exact numbers
    /// S = sum(y+ rl - y- ru) + sum(z+ l - z- u) with z = c - A'y, resp. z = -A'y; a y_i on an infinite side counts as 0.
    fn proves(&mut self, l: &[f64], u: &[f64], y: &[f64], cost: bool, claim: f64) -> bool {
        let p = self.p;
        self.total.clear();
        let mut v = vec![0.0; p.m];
        for i in 0..p.m {
            let b = if y[i] > 0.0 { p.rl[i] } else { p.ru[i] };
            if b.is_finite() {
                v[i] = y[i];
                self.total.add3(y[i], b, 1.0);
            }
        }
        for j in 0..p.n {
            let column = p.colptr[j]..p.colptr[j + 1];
            self.z.clear();
            if cost {
                self.z.add(p.c[j]);
            }
            for k in column.clone() {
                self.z.add3(-p.values[k], v[p.rowind[k]], 1.0);
            }
            let sign = self.z.sign();
            if sign == 0 {
                continue;
            }
            let b = if sign > 0 { l[j] } else { u[j] };
            if !b.is_finite() {
                return false;
            }
            if cost {
                self.total.add3(p.c[j], b, 1.0);
            }
            for k in column {
                self.total.add3(-p.values[k], v[p.rowind[k]], b);
            }
        }
        if !cost {
            return self.total.sign() > 0;
        }
        // no finite sum reaches infinity, and `Fixed` would take it for 2^1024
        if !claim.is_finite() {
            return claim == f64::NEG_INFINITY;
        }
        // S >= claim, or S > the largest multiple of the spacing below the claim
        self.total.add(-claim);
        if self.total.sign() >= 0 {
            return true;
        }
        let Some(g) = self.step else { return false };
        let r = claim % g;
        if r != 0.0 {
            self.total.add(r);
        }
        if r <= 0.0 {
            self.total.add(g);
        }
        // now S - claim + r (+ g): r > 0 gives the multiple just below the claim, r <= 0 the one below that
        self.total.sign() > 0
    }
}

/// The lower bound: every integer point of the problem lies in a leaf of the tree or in a part cut off by a fixing, and
/// each of these has no feasible point with c'x < bound. bound = infinity claims that the problem is infeasible.
pub fn tree(p: &Model, t: &Tree, bound: f64) -> Outcome {
    shape(p)?;
    if bound.is_nan() || t.nodes.is_empty() {
        return fail("no claim");
    }
    if t.vectors.iter().any(|y| y.len() != p.m || y.iter().any(|v| !v.is_finite())) {
        return fail("a vector has the wrong length or an entry that is not finite");
    }
    if bound == f64::NEG_INFINITY {
        return Ok(());
    }
    let mut w = Work { p: *p, step: spacing(p), z: Fixed::new(), total: Fixed::new() };
    let (mut l, mut u) = (p.l.to_vec(), p.u.to_vec());
    for j in 0..p.n {
        if p.integer[j] {
            (l[j], u[j]) = (l[j].ceil(), u[j].floor());
        }
    }
    let mut seen = vec![false; t.nodes.len()];
    // A walk in depth first order: enter a node, or put back a bound.
    enum Do {
        Enter(usize),
        Set(usize, bool, f64),
        Undo(usize, bool, f64),
    }
    let mut todo = vec![Do::Enter(0)];
    while let Some(d) = todo.pop() {
        let id = match d {
            Do::Set(j, upper, v) | Do::Undo(j, upper, v) => {
                let b = if upper { &mut u[j] } else { &mut l[j] };
                *b = if matches!(d, Do::Undo(..)) { v } else if upper { b.min(v) } else { b.max(v) };
                continue;
            }
            Do::Enter(id) => id,
        };
        let Some(node) = t.nodes.get(id) else { return fail("a child does not exist") };
        if std::mem::replace(&mut seen[id], true) {
            return fail(format!("node {id} has two parents"));
        }
        if let Some((y, cuts)) = &node.fixing {
            let Some(y) = t.vectors.get(*y) else { return fail("a vector does not exist") };
            // each cut against the box before the fixing; the parts cut off and the rest cover the box
            for &(j, upper, v) in cuts {
                // the part cut off starts at the next integer, which has to be a double: v + 1 may be rounded to v + 2
                let next = if upper { v + 1.0 } else { v - 1.0 };
                if j >= p.n || !p.integer[j] || !whole(v) || (next - v).abs() != 1.0 {
                    return fail("a fixing is not on an integer");
                }
                let old = if upper { l[j] } else { u[j] };
                let part = if upper { &mut l[j] } else { &mut u[j] };
                *part = if upper { old.max(next) } else { old.min(next) };
                let empty = l[j] > u[j];
                let good = empty || w.proves(&l, &u, y, true, bound);
                if upper { l[j] = old } else { u[j] = old }
                if !good {
                    return fail(format!("node {id}: the fixing of variable {j} is not proved"));
                }
            }
            for &(j, upper, _) in cuts {
                todo.push(Do::Undo(j, upper, if upper { u[j] } else { l[j] }));
            }
            // undone in reverse order, after the children
            for &(j, upper, v) in cuts {
                if upper { u[j] = u[j].min(v) } else { l[j] = l[j].max(v) }
            }
        }
        match node.body {
            Body::Split { var, at, down, up } => {
                if var >= p.n || !p.integer[var] || !whole(at) || at + 1.0 == at || (at + 1.0) - at != 1.0 {
                    return fail(format!("node {id} is not split at an integer of an integer variable"));
                }
                for (child, upper, v) in [(up, false, at + 1.0), (down, true, at)] {
                    todo.push(Do::Undo(var, upper, if upper { u[var] } else { l[var] }));
                    todo.push(Do::Enter(child));
                    todo.push(Do::Set(var, upper, v));
                }
            }
            Body::Leaf { y, infeasible, bound: b } => {
                if (0..p.n).any(|j| l[j] > u[j]) {
                    continue;
                }
                if !infeasible && !(b >= bound) {
                    return fail(format!("leaf {id} claims less than the global bound"));
                }
                let Some(y) = y.and_then(|y| t.vectors.get(y)) else { return fail(format!("leaf {id} has no proof")) };
                // the claim of the leaf itself, which is at least the global bound
                if !infeasible && !b.is_finite() || !w.proves(&l, &u, y, !infeasible, b) {
                    return fail(format!("leaf {id}: the vector does not prove the claim"));
                }
            }
        }
    }
    Ok(())
}

/// A ray of the relaxation: c'd < 0 and A d, d in the recession cone of the bounds, exactly.
pub fn ray(p: &Model, d: &[f64]) -> Outcome {
    shape(p)?;
    if d.len() != p.n || d.iter().any(|v| !v.is_finite()) {
        return fail("a number is not finite or the length is wrong");
    }
    let mut s = Fixed::new();
    p.c.iter().zip(d).for_each(|(&c, &d)| s.add3(c, d, 1.0));
    if s.sign() >= 0 {
        return fail("c'd is not negative");
    }
    let mut rows = vec![Vec::new(); p.m];
    for j in 0..p.n {
        if (d[j] < 0.0 && p.l[j].is_finite()) || (d[j] > 0.0 && p.u[j].is_finite()) {
            return fail(format!("d[{j}] leaves the cone"));
        }
        (p.colptr[j]..p.colptr[j + 1]).for_each(|k| rows[p.rowind[k]].push((p.values[k], d[j])));
    }
    for i in 0..p.m {
        s.clear();
        rows[i].iter().for_each(|&(a, d)| s.add3(a, d, 1.0));
        let t = s.sign();
        if (t < 0 && p.rl[i].is_finite()) || (t > 0 && p.ru[i].is_finite()) {
            return fail(format!("row {i} leaves the cone"));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sum(t: &[(f64, f64, f64)]) -> i32 {
        let mut s = Fixed::new();
        t.iter().for_each(|t| s.add3(t.0, t.1, t.2));
        s.sign()
    }

    #[test]
    fn sums() {
        let (tiny, max) = (f64::from_bits(1), f64::MAX);
        assert_eq!(sum(&[]), 0);
        assert_eq!(sum(&[(tiny, tiny, tiny), (max, max, max), (-max, max, max)]), 1);
        assert_eq!(sum(&[(-tiny, tiny, tiny), (max, max, max), (-max, max, max)]), -1);
        assert_eq!(sum(&[(0.1, 3.0, 1.0), (-0.3, 1.0, 1.0)]), 1); // the double 0.1 is above 1/10
        assert_eq!(sum(&[(0.1, 0.7, 0.3), (-0.3, 0.1, 0.7)]), 0);
        assert_eq!(sum(&[(1e200, 1e-200, 1e10), (-1e10, 1.0, 1.0)]), sum(&[(1e200, 1e-200, 1.0), (-1.0, 1.0, 1.0)]));
        assert_eq!(sum(&vec![(max, max, -max); 1000]), -1);
        assert_eq!(sum(&[(3.0, 5.0, 7.0), (-105.0, 1.0, 1.0)]), 0);
        assert_eq!(sum(&[(3.0, 5.0, 7.0), (-105.0, 1.0, 1.0), (tiny, 1.0, 1.0)]), 1);
    }

    #[test]
    fn spacings() {
        let (cp, z) = ([0, 0, 0], [0.0; 2]);
        let of = |c: &[f64], integer: &[bool]| {
            spacing(&Model { m: 0, n: 2, colptr: &cp, rowind: &[], values: &[], c, rl: &[], ru: &[], l: &z, u: &z, integer })
        };
        assert_eq!(of(&[6.0, -4.0], &[true, true]), Some(2.0));
        assert_eq!(of(&[0.75, 0.5], &[true, true]), Some(0.25));
        assert_eq!(of(&[0.75, 0.0], &[true, false]), Some(0.75));
        assert_eq!(of(&[0.75, 0.5], &[true, false]), None);
        assert_eq!(of(&[0.1, 0.5], &[true, true]), None);
        assert_eq!(of(&[0.0, 0.0], &[true, true]), None);
    }
}
