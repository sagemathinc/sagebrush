//! The modified (radial) functions by series of products of Bessel functions, DLMF 28.24.2-13
use crate::bessel::{ik, jy, Seq};
use crate::dd::Dw;
use crate::eigen::{solve, Solved};
use crate::elem::{dw, exp, f, pow2, X};
use crate::ode::Ode;
use crate::tables::TWO_PI;
use crate::{ask, Cancel, Error};
use std::sync::OnceLock;

/// first kind (w, w'), second kind (w, w')
pub type Four = [X; 4];

/// The largest h e^|z|
pub const MAX_ARG: f64 = 1e13;

pub struct Radial {
    sol: Solved,
    /// q < 0: the functions Ie, Io, Ke, Ko
    modified: bool,
    /// even in z (Mc, Ie) or odd (Ms, Io)
    even: bool,
    h: Dw,
    /// the values at z = 0, when they are needed
    zero: OnceLock<Four>,
    /// the two kinds from `JOIN` down to 0, where q < 0 and the products cancel
    nodes: [Vec<Node>; 2],
}
/// One kind for q < 0 at one place below [`JOIN`]
struct Node {
    z: f64,
    w: X,
    d: X,
}
/// One kind by the product series: value, derivative, and log2 of (sizes of the terms/|sum|), the less of the two
struct Sum {
    w: X,
    d: X,
    loss: f64,
    enough: bool,
}
/// The Bessel functions of both arguments of the products, as far as they were needed
struct Bessel {
    u1: X,
    u2: X,
    a: Seq,
    /// first and second kind at u2
    b: [Seq; 2],
}
impl Bessel {
    fn new((u1, u2): (X, X)) -> Bessel {
        Bessel { u1, u2, a: Seq::default(), b: [Seq::default(), Seq::default()] }
    }
    /// J or I at u1, and that kind or Y, K at u2, up to the order n (or some more, if n grows again, but not beyond `most`)
    fn fill(&mut self, modified: bool, second: bool, n: usize, most: usize, cancel: Cancel) -> Result<(), Error> {
        let seq = |x: X, second: bool, n: usize| if modified { ik(n, x, second, cancel) } else { jy(n, x, second, cancel) };
        if self.a.d.len() < n + 1 {
            let n = if self.a.f.is_empty() { n } else { n.max((n + n / 2).min(most)) };
            self.a = seq(self.u1, false, n)?.0;
        }
        if self.b[second as usize].d.len() < n + 1 {
            let n = if self.b[second as usize].f.is_empty() { n } else { n.max((n + n / 2).min(most)) };
            let (p, q) = seq(self.u2, second, n)?;
            if p.d.len() > self.b[0].d.len() {
                self.b[0] = p;
            }
            if let Some(q) = q {
                self.b[1] = q;
            }
        }
        Ok(())
    }
}
/// Digits (in bits) that a sum may lose before another divisor row is tried
const LOSS: f64 = 30.0;
/// More than this and the value is refused
pub const LOSS_MAX: f64 = 42.0;
/// For q < 0 and large |q|: below this both kinds come from Taylor steps, and from here on the second from single series
const JOIN: f64 = 1.0;

impl Radial {
    /// `sol` belongs to |q|; for q < 0 and odd orders its class is the other parity's (DLMF 28.4.19-20)
    pub fn new(sol: Solved, modified: bool, even: bool, cancel: Cancel) -> Result<Radial, Error> {
        let mut s = Radial::bare(sol, modified, even);
        if modified {
            // where the products cancel at 0 the kind is integrated from there to `JOIN`
            let mut b = Bessel::new(s.arguments(0.0));
            for i in [1, 0] {
                if s.kind(i, &mut b, false, cancel)?.loss > LOSS {
                    s.nodes[i] = if i == 0 { s.outward(cancel)? } else { s.inward(cancel)? };
                }
            }
        }
        Ok(s)
    }
    /// The values at z = 0
    fn zero(&self, cancel: Cancel) -> Result<Four, Error> {
        if let Some(v) = self.zero.get() {
            return Ok(*v);
        }
        let mut b = Bessel::new(self.arguments(0.0));
        let mut at0 = [(X::ZERO, X::ZERO); 2];
        for i in [1, 0] {
            at0[i] = match self.nodes[i].last() {
                Some(n) => (n.w, n.d),
                None => self.product(i, &mut b, cancel)?,
            };
        }
        let [first, second] = at0;
        // one of w, w' of the first kind is 0 at 0 by symmetry; the second kind's other value is the Wronskian's
        let w = self.wronskian();
        let v = if self.even {
            [first.0, X::ZERO, second.0, w.div(first.0)]
        } else {
            [X::ZERO, first.1, w.div(first.1).neg(), second.1]
        };
        Ok(*self.zero.get_or_init(|| v))
    }
    fn product(&self, which: usize, b: &mut Bessel, cancel: Cancel) -> Result<(X, X), Error> {
        let r = self.kind(which, b, true, cancel)?;
        if r.loss > LOSS_MAX { Err(Error::NoConvergence) } else { Ok((r.w, r.d)) }
    }
    pub fn bare(sol: Solved, modified: bool, even: bool) -> Radial {
        let h = f(sol.t).sqrt();
        Radial { sol, modified, even, h, zero: OnceLock::new(), nodes: [Vec::new(), Vec::new()] }
    }
    /// h e^-z, h e^z
    fn arguments(&self, z: f64) -> (X, X) {
        let e = exp(f(z));
        let h = X::new(self.h);
        (h.div(e), h.mul(e))
    }
    pub fn solved(&self) -> &Solved {
        &self.sol
    }
    /// w1 w2' - w1' w2: 2/pi (DLMF 28.20.21), or -1 (from it and 28.20.17-20)
    fn wronskian(&self) -> X {
        if self.modified { X::ONE.neg() } else { X::new(dw(TWO_PI)) }
    }
    pub fn at(&self, z: f64, cancel: Cancel) -> Result<Four, Error> {
        let y = z.abs();
        // h e^y
        if y > 700.0 || self.h.mul(exp(f(y)).to_dw()).hi > MAX_ARG {
            return Err(Error::Argument);
        }
        let l = self.sol.lambda.hi.abs() + 2.0 * self.sol.t;
        let mut v = if y * l.sqrt().max(1.0) < 0.01 { self.near_zero(y, cancel)? } else { self.series(y, cancel)? };
        if z < 0.0 {
            // w1(-z) = +-w1(z). Even: w2 = alpha w1 + (odd), alpha = w2(0)/w1(0), so w2(-z) = 2 alpha w1(z) - w2(z).
            // Odd: w2 = alpha w1 + (even), alpha = w2'(0)/w1'(0), so w2(-z) = w2(z) - 2 alpha w1(z)
            let i = if self.even { 0 } else { 1 };
            let o = self.zero(cancel)?;
            let k = o[i + 2].div(o[i]).mulf(2.0);
            let (a, b) = (k.mul(v[0]).sub(v[2]), k.mul(v[1]).sub(v[3]));
            v = if self.even { [v[0], v[1].neg(), a, b.neg()] } else { [v[0].neg(), v[1], a.neg(), b] };
        }
        Ok(v)
    }
    fn near_zero(&self, y: f64, cancel: Cancel) -> Result<Four, Error> {
        let ode = self.ode();
        let z = self.zero(cancel)?;
        let (a, b) = ode.step(Dw::ONE, Dw::ZERO, z[0], z[1], f(y));
        let (c, d) = ode.step(Dw::ONE, Dw::ZERO, z[2], z[3], f(y));
        Ok([a, b, c, d])
    }
    fn ode(&self) -> Ode {
        // w'' = (lambda -+ 2t cosh 2z) w
        let t2 = f(2.0 * self.sol.t);
        Ode { p: if self.modified { t2 } else { t2.neg() }, m: self.sol.lambda.neg(), hyperbolic: true }
    }
    /// Both kinds for z >= 0, checked by the Wronskian
    fn series(&self, z: f64, cancel: Cancel) -> Result<Four, Error> {
        let mut bes = Bessel::new(self.arguments(z));
        let step = |v: &[Node], up: bool| {
            // the nodes fall from JOIN to 0; the first kind grows upwards, the second downwards
            let i = v.partition_point(|n| n.z >= z);
            let n = &v[if up { i.min(v.len() - 1) } else { i.max(1) - 1 }];
            let (sh, ch) = cosh2(n.z);
            self.ode().step(ch, sh, n.w, n.d, f(z).sub_f64(n.z))
        };
        // (the second kind first: its sequences contain the first kind's)
        let b = if self.nodes[1].is_empty() {
            self.product(1, &mut bes, cancel)?
        } else if z >= JOIN {
            self.single(z, cancel)?
        } else {
            step(&self.nodes[1], false)
        };
        let a = if self.nodes[0].is_empty() || z >= JOIN { self.product(0, &mut bes, cancel)? } else { step(&self.nodes[0], true) };
        let w = self.wronskian();
        let (p, q) = (a.0.mul(b.1), a.1.mul(b.0));
        let size = p.abs().add(q.abs()).add(w.abs());
        if p.sub(q).sub(w).abs().sub(size.mulf(pow2(-60))).m.hi > 0.0 {
            return Err(Error::NoConvergence);
        }
        Ok([a.0, a.1, b.0, b.1])
    }
    /// Taylor steps between 0 and `JOIN`, in order; the length of each fits the larger coefficient, at its upper end
    fn steps(&self, up: bool, mut w: X, mut d: X, cancel: Cancel) -> Result<Vec<Node>, Error> {
        let ode = self.ode();
        let mut grid = vec![JOIN];
        let mut z = JOIN;
        while z > 0.0 {
            let g = ode.p.mul(cosh2(z).1).sub(ode.m).hi.abs();
            z = (z - (2.0 / g.sqrt()).min(0.25)).max(0.0);
            grid.push(z);
        }
        if up {
            grid.reverse();
        }
        let mut nodes = vec![Node { z: grid[0], w, d }];
        for p in grid.windows(2) {
            if cancel() {
                return Err(Error::Cancelled);
            }
            let (sh, ch) = cosh2(p[0]);
            (w, d) = ode.step(ch, sh, w, d, f(p[1]).sub_f64(p[0]));
            nodes.push(Node { z: p[1], w, d });
        }
        Ok(nodes)
    }
    /// The second kind for q < 0: from its series at `JOIN` down to 0
    fn inward(&self, cancel: Cancel) -> Result<Vec<Node>, Error> {
        let (w, d) = self.single(JOIN, cancel)?;
        self.steps(false, w, d, cancel)
    }
    /// The first kind for q < 0: from 0 up to `JOIN`, scaled to its series there; in falling order of z
    fn outward(&self, cancel: Cancel) -> Result<Vec<Node>, Error> {
        let (w, d) = if self.even { (X::ONE, X::ZERO) } else { (X::ZERO, X::ONE) };
        let mut v = self.steps(true, w, d, cancel)?;
        let r = self.product(0, &mut Bessel::new(self.arguments(JOIN)), cancel)?;
        v.reverse();
        let g = r.0.div(v[0].w); // (positive and growing: not near a zero)
        for n in v.iter_mut() {
            (n.w, n.d) = (n.w.mul(g), n.d.mul(g));
        }
        Ok(v)
    }
    /// Ke, Ko for z >= JOIN by K_k(2h cosh z): DLMF 28.23.6, 8, 10, 12 with 28.20.19-20 and 28.4.17-20 (SPEC.md)
    fn single(&self, z: f64, cancel: Cancel) -> Result<(X, X), Error> {
        let e = exp(f(z));
        let (ch, sh) = (e.add(X::ONE.div(e)), e.sub(X::ONE.div(e))); // 2 cosh z, 2 sinh z
        let x = X::new(self.h).mul(ch);
        let th = sh.div(ch);
        let off = self.sol.class.off();
        let mut more: Vec<X>;
        let mut c = &self.sol.c[..self.sol.good];
        for _ in 0..12 {
            if cancel() {
                return Err(Error::Cancelled);
            }
            let Some(k) = ik(2 * c.len() + off, x, true, cancel)?.1 else { break };
            let (mut v, mut u, mut last) = (X::ZERO, X::ZERO, X::ZERO);
            for (l, &cl) in c.iter().enumerate() {
                ask(l << 3 | 7, cancel)?;
                let o = 2 * l + off;
                let g = if (l + self.sol.m) % 2 == 1 { cl.neg() } else { cl };
                let g = if self.even { g } else { g.mulf(o as f64) };
                last = g.mul(k.d[o]);
                v = v.add(g.mul(k.f[o]));
                u = u.add(last);
            }
            if last.abs().sub(u.abs().mulf(pow2(-112))).m.hi <= 0.0 {
                let s = X::new(self.sol.s.abs());
                let (w, d) = (v.div(s), u.mul(th).div(s)); // (dx/dz = x tanh z, and k.d = x K')
                if self.even {
                    return Ok((w, d));
                }
                // (tanh z S)' = S/cosh^2 z + tanh z S'
                let sech2 = X::ONE.sub(th.mul(th));
                return Ok((w.mul(th), w.mul(sech2).add(d.mul(th))));
            }
            more = self.more(c.len() + c.len() / 8 + 40, cancel)?;
            c = &more;
        }
        Err(Error::NoConvergence)
    }
    /// The first (0) or second (1) kind by products, with the divisor row s that loses few digits: the row of the largest
    /// coefficient or, where the terms cancel, one further out (first kind) or further in (second kind)
    fn kind(&self, which: usize, b: &mut Bessel, thorough: bool, cancel: Cancel) -> Result<Sum, Error> {
        let top = self.sol.top;
        let mut best = self.row(which, top, b, cancel)?;
        // (the good rows lie the further out the more is lost at `top`, and their range is about as wide as it is far;
        // a finer second pass for the rare narrow ones)
        let mut last = top;
        for ratio in [1.6, 1.12].into_iter().take(1 + thorough as usize) {
            let mut d = (self.sol.c.len() as f64 / 64.0).max(1.0);
            while best.loss > LOSS && d < 4.0 * self.sol.c.len() as f64 + 16.0 {
                let s = if which == 0 { top + d as usize } else { top.saturating_sub(d as usize) };
                d *= ratio;
                if !self.modified && s > 2 * self.sol.c.len() + 16 {
                    break; // (as far out as `sum` has memory for)
                }
                if s == last {
                    if s == 0 { break } else { continue }
                }
                last = s;
                let r = self.row(which, s, b, cancel)?;
                if r.loss < best.loss {
                    best = r;
                }
            }
        }
        Ok(best)
    }
    /// The first `rows` coefficients or some more, each with full relative accuracy
    fn more(&self, rows: usize, cancel: Cancel) -> Result<Vec<X>, Error> {
        let mut s = solve(self.sol.class, self.sol.m, self.sol.t, rows, cancel)?;
        if s.good < rows {
            return Err(Error::NoConvergence); // (not reached: `solve` takes enough rows)
        }
        s.c.truncate(s.good);
        Ok(s.c)
    }
    fn row(&self, which: usize, s: usize, bes: &mut Bessel, cancel: Cancel) -> Result<Sum, Error> {
        let mut more: Vec<X>;
        let mut c = &self.sol.c[..self.sol.good];
        if s >= c.len() {
            more = self.more(s + 8, cancel)?;
            c = &more;
        }
        for _ in 0..12 {
            if cancel() {
                return Err(Error::Cancelled);
            }
            let r = self.sum(which, c, s, bes, cancel)?;
            if r.enough {
                return Ok(r);
            }
            more = self.more(c.len() + c.len() / 4 + 16, cancel)?;
            c = &more;
        }
        Err(Error::NoConvergence)
    }
    /// DLMF 28.24.2-5 (q > 0), 28.24.6-13 (q < 0) with the coefficients c and the divisor c_s
    fn sum(&self, which: usize, c: &[X], s: usize, bes: &mut Bessel, cancel: Cancel) -> Result<Sum, Error> {
        let off = self.sol.class.off();
        // q > 0: a bound on the memory of a call. (The most seen there was 2.6 times the rows, SPEC.md; q < 0 needs more)
        let (n, most) = (c.len() - 1 + s + off, if self.modified { usize::MAX } else { 4 * self.sol.c.len() + 128 });
        if n > most {
            return Err(Error::NoConvergence);
        }
        bes.fill(self.modified, which == 1, n, most, cancel)?;
        let (a, b) = (&bes.a, &bes.b[which]);
        // the sign between the two products: + for w1 even in z (z -> -z exchanges them). For Ke and Ko times (-1)^off
        // (28.24.10-13), and these have no (-1)^l
        let k_type = self.modified && which == 1;
        let sg = if self.even != (k_type && off == 1) { 1.0 } else { -1.0 };
        let ds = X::ONE.div(c[s]);
        let mut v = [X::ZERO; 2];
        let mut size = [X::ZERO; 2];
        let mut last = [X::ZERO; 2];
        for (l, &cl) in c.iter().enumerate() {
            ask(l << 3 | 7, cancel)?;
            let (i, j) = (l.abs_diff(s), l + s + off);
            // J_(l-s), Y_(l-s) for l < s have the sign (-1)^(l-s); I and K none
            let neg = (!self.modified && l < s && i % 2 == 1) != (!k_type && l % 2 == 1);
            let g = cl.mul(ds);
            let g = if neg { g.neg() } else { g };
            let (p, q) = (a.f[i].mul(b.f[j]), a.f[j].mul(b.f[i]).mulf(sg));
            // d/dz: u1' = -u1, u2' = u2
            let (p1, p2) = (a.f[i].mul(b.d[j]), a.d[i].mul(b.f[j]));
            let (q1, q2) = (a.f[j].mul(b.d[i]).mulf(sg), a.d[j].mul(b.f[i]).mulf(sg));
            let ag = g.abs();
            last = [p.abs().add(q.abs()).mul(ag), p1.abs().add(p2.abs()).add(q1.abs()).add(q2.abs()).mul(ag)];
            for (n, t) in [p.add(q), p1.sub(p2).add(q1.sub(q2))].into_iter().enumerate() {
                v[n] = v[n].add(t.mul(g));
                size[n] = size[n].add(last[n]);
            }
        }
        // signs (-1)^m (28.24.2-5), (-1)^s (28.24.6-9), none (28.24.10-13); eps_0 = 2
        let flip = if self.modified { !k_type && s % 2 == 1 } else { self.sol.m % 2 == 1 };
        let g = if off == 0 && s == 0 { 0.5 } else { 1.0 } * if flip { -1.0 } else { 1.0 };
        let loss = |n: usize| if v[n].is_zero() { f64::INFINITY } else { size[n].log2() - v[n].log2() };
        let enough = (0..2).all(|n| last[n].sub(size[n].mulf(pow2(-112))).m.hi <= 0.0);
        Ok(Sum { w: v[0].mulf(g), d: v[1].mulf(g), loss: loss(0).min(loss(1)), enough })
    }
    #[cfg(test)]
    pub fn losses(&self, z: f64) -> [f64; 2] {
        [0, 1].map(|k| self.kind(k, &mut Bessel::new(self.arguments(z)), true, &|| false).map_or(f64::NAN, |s| s.loss))
    }
}
/// (sinh 2z, cosh 2z)
fn cosh2(z: f64) -> (Dw, Dw) {
    let e = exp(f(2.0 * z));
    let r = X::ONE.div(e);
    (e.sub(r).mulf(0.5).to_dw(), e.add(r).mulf(0.5).to_dw())
}
