//! w = ce_n or se_n for q = t > 0 on 0 <= z <= pi/2: the Fourier series, and Taylor steps from z = 0 where that series cancels
use crate::dd::Dw;
use crate::eigen::{Class, Solved};
use crate::elem::{dw, sincos, X};
use crate::ode::Ode;
use crate::tables::PI_2;
use crate::{ask, Cancel, Error};
use Class::*;

/// A place in [0, pi/2]: at distance r (0 <= r <= pi/4) from 0 or from pi/2
#[derive(Clone, Copy)]
pub struct Place {
    pub r: Dw,
    pub right: bool,
}
struct Node {
    z: f64,
    w: X,
    d: X,
}
pub struct Angular {
    sol: Solved,
    /// the coefficients as double-doubles, and times their frequencies
    c: Vec<Dw>,
    wc: Vec<Dw>,
    /// sum |c_k| (k + 1), sum of the same with frequencies: the sizes the cancellation is measured against
    size: (f64, f64),
    nodes: Vec<Node>,
}
/// the Fourier sum is taken if it keeps 2^-30 of the size of its terms
const LOSS: f64 = 9.3e-10;

/// sum b_k p_k by Clenshaw's recurrence, p_(k+1) = 2x p_k - p_(k-1), p_0 = 1, p_1 = 2x + shift (shift = -x: Chebyshev's T)
fn clenshaw(b: &[Dw], x: Dw, first: Dw, cancel: Cancel) -> Result<Dw, Error> {
    let x2 = x.mul_f64(2.0);
    let (mut u, mut v) = (Dw::ZERO, Dw::ZERO); // y_(k+1), y_(k+2)
    for (k, c) in b.iter().enumerate().skip(1).rev() {
        ask(k, cancel)?;
        (u, v) = (c.add(x2.mul(u)).sub(v), u);
    }
    Ok(match b.first() {
        Some(c) => c.add(first.mul(u)).sub(v),
        None => Dw::ZERO,
    })
}
impl Angular {
    pub fn new(sol: Solved, cancel: Cancel) -> Result<Angular, Error> {
        let mut c: Vec<Dw> = sol.c.iter().map(|x| x.to_dw()).collect();
        while c.len() > 1 && c.last().is_some_and(|x| x.hi == 0.0 || x.hi.abs() < 1e-40 && c.len() > sol.top + 2) {
            c.pop();
        }
        let wc: Vec<Dw> = c.iter().enumerate().map(|(k, x)| x.mul_f64((2 * k + sol.class.off()) as f64)).collect();
        // (cos (2k+2)z = T_(k+1): a leading 0 for T_0)
        let wc = if sol.class == SinEven { std::iter::once(Dw::ZERO).chain(wc).collect() } else { wc };
        let size = |v: &[Dw]| v.iter().enumerate().map(|(k, x)| x.hi.abs() * (k + 1) as f64).sum::<f64>();
        let mut s = Angular { size: (size(&c), size(&wc)), sol, c, wc, nodes: Vec::new() };
        // lambda < 2t: monotone from 0 to the turning point cos 2z = lambda/(2t), where the solution is not small
        let ratio = s.sol.lambda.hi / (2.0 * s.sol.t);
        let origin = Place { r: Dw::ZERO, right: false };
        if ratio < 1.0 {
            let (_, ok) = s.fourier(origin, cancel)?;
            if !ok {
                s.integrate(0.5 * ratio.clamp(-1.0, 1.0).acos(), cancel)?;
            }
        }
        Ok(s)
    }
    pub fn solved(&self) -> &Solved {
        &self.sol
    }
    fn ode(&self) -> Ode {
        Ode { p: Dw::from_f64(2.0 * self.sol.t), m: self.sol.lambda, hyperbolic: false }
    }
    fn integrate(&mut self, end: f64, cancel: Cancel) -> Result<(), Error> {
        let ode = self.ode();
        let (mut w, mut d) = if self.sol.class.is_cos() { (X::ONE, X::ZERO) } else { (X::ZERO, X::ONE) };
        let mut z = 0.0f64;
        let mut nodes = vec![Node { z, w, d }];
        while z < end {
            if cancel() {
                return Err(Error::Cancelled);
            }
            let (s, c) = sincos_double(place(Dw::from_f64(z)));
            // (2t cos 2z - lambda falls from here to the end, where it is 0)
            let g = (ode.p.mul(c).sub(ode.m)).hi.abs();
            let h = (2.0 / g.sqrt()).min(0.25);
            let next = if z + h >= end { end } else { z + h };
            (w, d) = ode.step(c, s, w, d, Dw::from_f64(next).sub_f64(z));
            z = next;
            nodes.push(Node { z, w, d });
        }
        let ((v, _), _) = self.fourier(place(Dw::from_f64(end)), cancel)?;
        let g = X::new(v).div(w);
        for n in nodes.iter_mut() {
            (n.w, n.d) = (n.w.mul(g), n.d.mul(g));
        }
        self.nodes = nodes;
        Ok(())
    }
    /// (w, w'), and whether the sums keep enough digits
    fn fourier(&self, p: Place, cancel: Cancel) -> Result<((Dw, Dw), bool), Error> {
        let (sr, cr) = sincos(p.r);
        let (s, c) = if p.right { (cr, sr) } else { (sr, cr) };
        let (s2, x) = sincos_double(p);
        let one = Dw::ONE;
        let t = x;
        let v = x.mul_f64(2.0).sub(one);
        let w = x.mul_f64(2.0).add(one);
        let u = x.mul_f64(2.0);
        let sum = |b: &[Dw], first: Dw| clenshaw(b, x, first, cancel);
        let ((a, fa), (b, fb)) = match self.sol.class {
            CosEven => ((sum(&self.c, t)?, one), (sum(self.wc.get(1..).unwrap_or(&[]), u)?, s2.neg())),
            CosOdd => ((sum(&self.c, v)?, c), (sum(&self.wc, w)?, s.neg())),
            SinOdd => ((sum(&self.c, w)?, s), (sum(&self.wc, v)?, c)),
            SinEven => ((sum(&self.c, u)?, s2), (sum(&self.wc, t)?, one)),
        };
        let ok = a.hi.abs() > LOSS * self.size.0 && b.hi.abs() > LOSS * self.size.1;
        Ok(((a.mul(fa), b.mul(fb)), ok))
    }
    pub fn at(&self, p: Place, cancel: Cancel) -> Result<(X, X), Error> {
        let ((w, d), ok) = self.fourier(p, cancel)?;
        if let (false, Some(last)) = (ok, self.nodes.last()) {
            let z = if p.right { dw(PI_2).sub(p.r) } else { p.r };
            if z.hi < last.z {
                let i = self.nodes.partition_point(|n| n.z <= z.hi).max(1) - 1;
                let n = &self.nodes[i];
                let (s, c) = sincos_double(place(Dw::from_f64(n.z)));
                return Ok(self.ode().step(c, s, n.w, n.d, z.sub_f64(n.z)));
            }
        }
        Ok((X::new(w), X::new(d)))
    }
}
/// z in [0, pi/2] as a place
fn place(z: Dw) -> Place {
    if z.hi > 0.7853981633974483 { Place { r: dw(PI_2).sub(z), right: true } } else { Place { r: z, right: false } }
}
/// (sin 2z, cos 2z)
fn sincos_double(p: Place) -> (Dw, Dw) {
    let (s, c) = sincos(p.r);
    let s2 = s.mul(c).mul_f64(2.0);
    // cos 2r = (c - s)(c + s): no cancellation at r = pi/4 beyond that of the angle itself
    let c2 = c.sub(s).mul(c.add(s));
    (s2, if p.right { c2.neg() } else { c2 })
}
