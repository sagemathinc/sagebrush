//! Expressions as a tape of operations: values, interval enclosures,
//! gradients by reverse differentiation, second derivatives along the axes.

use crate::iv::Iv;
use crate::Error;

/// A value on a [`Tape`].
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Node(usize);

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Op {
    Var(usize),
    /// A constant known to lie in the interval.
    Const(Iv),
    Neg(usize),
    Add(usize, usize),
    Sub(usize, usize),
    Mul(usize, usize),
    Div(usize, usize),
    Powi(usize, i32),
    Powf(usize, f64),
    Sqrt(usize),
    Exp(usize),
    Log(usize),
    Sin(usize),
    Cos(usize),
    Abs(usize),
}

/// Every value f takes on the points of a box where it is defined, and what is known there.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Enclosure {
    pub range: Iv,
    /// f is certainly defined on the whole box.
    pub defined: bool,
    /// and no root or real power reaches 0: f is locally Lipschitz.
    pub lipschitz: bool,
    /// and no absolute value reaches 0: f is twice continuously differentiable.
    pub smooth: bool,
}

#[derive(Clone, Debug)]
pub struct Tape {
    nvars: usize,
    ops: Vec<Op>,
    root: usize,
    bad: Option<&'static str>,
}

impl Tape {
    /// An empty tape for expressions in x_0, ..., x_(nvars-1).
    pub fn new(nvars: usize) -> Tape {
        Tape { nvars, ops: Vec::new(), root: usize::MAX, bad: None }
    }
    pub fn nvars(&self) -> usize {
        self.nvars
    }
    pub fn len(&self) -> usize {
        self.ops.len()
    }
    pub fn is_empty(&self) -> bool {
        self.ops.is_empty()
    }
    pub fn ops(&self) -> &[Op] {
        &self.ops
    }
    /// The first mistake made while building, if any (each routine reports it too).
    pub fn check(&self) -> Result<(), Error> {
        match self.bad {
            Some(w) => Err(Error::BadTape(w)),
            None if self.root >= self.ops.len() => Err(Error::BadTape("no result set")),
            None => Ok(()),
        }
    }
    fn fail(&mut self, w: &'static str) {
        self.bad.get_or_insert(w);
    }
    fn push(&mut self, op: Op) -> Node {
        let n = self.ops.len();
        let (a, b) = match op {
            Op::Var(_) | Op::Const(_) => (0, 0),
            Op::Add(a, b) | Op::Sub(a, b) | Op::Mul(a, b) | Op::Div(a, b) => (a, b),
            Op::Neg(a) | Op::Powi(a, _) | Op::Powf(a, _) | Op::Sqrt(a) | Op::Exp(a) | Op::Log(a) => (a, a),
            Op::Sin(a) | Op::Cos(a) | Op::Abs(a) => (a, a),
        };
        if !matches!(op, Op::Var(_) | Op::Const(_)) && (a >= n || b >= n) {
            self.fail("an operand is not a node of this tape");
            return Node(usize::MAX);
        }
        self.ops.push(op);
        Node(n)
    }
    /// Makes `n` the value of the expression.
    pub fn finish(&mut self, n: Node) {
        if n.0 >= self.ops.len() {
            self.fail("the result is not a node of this tape");
        }
        self.root = n.0;
    }
    pub fn var(&mut self, i: usize) -> Node {
        if i >= self.nvars {
            self.fail("variable out of range");
        }
        self.push(Op::Var(i))
    }
    pub fn constant(&mut self, c: f64) -> Node {
        if !c.is_finite() {
            self.fail("a constant is not finite");
        }
        self.push(Op::Const(Iv::point(c)))
    }
    /// A constant known only to lie in [c.lo, c.hi] (pi, a decimal literal).
    pub fn enclosed(&mut self, c: Iv) -> Node {
        if !(c.lo <= c.hi && c.lo.is_finite() && c.hi.is_finite()) {
            self.fail("a constant is not finite");
        }
        self.push(Op::Const(c))
    }
    pub fn decimal(&mut self, s: &str) -> Node {
        match Iv::decimal(s) {
            Some(c) => self.push(Op::Const(c)),
            None => {
                self.fail("not a decimal number");
                Node(usize::MAX)
            }
        }
    }
    pub fn neg(&mut self, a: Node) -> Node {
        self.push(Op::Neg(a.0))
    }
    pub fn add(&mut self, a: Node, b: Node) -> Node {
        self.push(Op::Add(a.0, b.0))
    }
    pub fn sub(&mut self, a: Node, b: Node) -> Node {
        self.push(Op::Sub(a.0, b.0))
    }
    /// a b (a^2 when both are the same node, which has the tighter range).
    pub fn mul(&mut self, a: Node, b: Node) -> Node {
        if a == b {
            self.push(Op::Powi(a.0, 2))
        } else {
            self.push(Op::Mul(a.0, b.0))
        }
    }
    pub fn div(&mut self, a: Node, b: Node) -> Node {
        self.push(Op::Div(a.0, b.0))
    }
    pub fn powi(&mut self, a: Node, n: i32) -> Node {
        self.push(Op::Powi(a.0, n))
    }
    /// a^p for a > 0 (and 0^p = 0 for p > 0).
    pub fn powf(&mut self, a: Node, p: f64) -> Node {
        if !p.is_finite() {
            self.fail("an exponent is not finite");
        }
        self.push(Op::Powf(a.0, p))
    }
    pub fn sqrt(&mut self, a: Node) -> Node {
        self.push(Op::Sqrt(a.0))
    }
    pub fn exp(&mut self, a: Node) -> Node {
        self.push(Op::Exp(a.0))
    }
    pub fn log(&mut self, a: Node) -> Node {
        self.push(Op::Log(a.0))
    }
    pub fn sin(&mut self, a: Node) -> Node {
        self.push(Op::Sin(a.0))
    }
    pub fn cos(&mut self, a: Node) -> Node {
        self.push(Op::Cos(a.0))
    }
    pub fn abs(&mut self, a: Node) -> Node {
        self.push(Op::Abs(a.0))
    }

    /// f(x) in ordinary double arithmetic; NaN where f is undefined, for a
    /// tape with a mistake, or for x of another length.
    pub fn eval(&self, x: &[f64]) -> f64 {
        if self.check().is_err() || x.len() != self.nvars {
            return f64::NAN;
        }
        let mut v: Vec<f64> = Vec::with_capacity(self.ops.len());
        for op in &self.ops {
            let r = match *op {
                Op::Var(i) => x[i],
                Op::Const(c) => c.mid(),
                Op::Neg(a) => -v[a],
                Op::Add(a, b) => v[a] + v[b],
                Op::Sub(a, b) => v[a] - v[b],
                Op::Mul(a, b) => v[a] * v[b],
                Op::Div(a, b) => {
                    if v[b] == 0.0 {
                        f64::NAN
                    } else {
                        v[a] / v[b]
                    }
                }
                Op::Powi(a, n) => {
                    if n < 0 && v[a] == 0.0 {
                        f64::NAN
                    } else {
                        v[a].powi(n)
                    }
                }
                Op::Powf(a, p) => {
                    if v[a] > 0.0 {
                        v[a].powf(p)
                    } else if v[a] == 0.0 && p > 0.0 {
                        0.0
                    } else {
                        f64::NAN
                    }
                }
                Op::Sqrt(a) => v[a].sqrt(),
                Op::Exp(a) => v[a].exp(),
                Op::Log(a) => {
                    if v[a] > 0.0 {
                        v[a].ln()
                    } else {
                        f64::NAN
                    }
                }
                Op::Sin(a) => v[a].sin(),
                Op::Cos(a) => v[a].cos(),
                Op::Abs(a) => v[a].abs(),
            };
            // a node of the expression that is undefined makes f undefined
            if r.is_nan() {
                return f64::NAN;
            }
            v.push(r);
        }
        v[self.root]
    }

    /// The natural interval extension over the box; None if f is defined
    /// nowhere in it (or the tape or the box is not usable).
    pub fn enclose(&self, x: &[Iv]) -> Option<Enclosure> {
        self.enclose_into(x, &mut Vec::new())
    }

    pub(crate) fn enclose_into(&self, x: &[Iv], v: &mut Vec<Iv>) -> Option<Enclosure> {
        if self.check().is_err() || x.len() != self.nvars {
            return None;
        }
        v.clear();
        let (mut defined, mut lipschitz, mut smooth) = (true, true, true);
        for op in &self.ops {
            let r = match *op {
                Op::Var(i) => x[i],
                Op::Const(c) => c,
                Op::Neg(a) => v[a].neg(),
                Op::Add(a, b) => v[a].add(v[b]),
                Op::Sub(a, b) if a == b => Iv::ZERO,
                Op::Sub(a, b) => v[a].sub(v[b]),
                Op::Mul(a, b) => v[a].mul(v[b]),
                Op::Div(a, b) => {
                    defined &= !v[b].contains(0.0);
                    v[a].div(v[b])?
                }
                Op::Powi(a, n) => {
                    defined &= n >= 0 || !v[a].contains(0.0);
                    v[a].powi(n)?
                }
                Op::Powf(a, p) => {
                    defined &= v[a].lo > 0.0 || (v[a].lo == 0.0 && p > 0.0);
                    lipschitz &= v[a].lo > 0.0;
                    v[a].powf(p)?
                }
                Op::Sqrt(a) => {
                    defined &= v[a].lo >= 0.0;
                    lipschitz &= v[a].lo > 0.0;
                    v[a].sqrt()?
                }
                Op::Exp(a) => v[a].exp(),
                Op::Log(a) => {
                    defined &= v[a].lo > 0.0;
                    v[a].log()?
                }
                Op::Sin(a) => v[a].sin(),
                Op::Cos(a) => v[a].cos(),
                Op::Abs(a) => {
                    smooth &= !v[a].contains(0.0);
                    v[a].abs()
                }
            };
            v.push(r);
        }
        lipschitz &= defined;
        smooth &= lipschitz;
        Some(Enclosure { range: v[self.root], defined, lipschitz, smooth })
    }

    /// Enclosures of the partial derivatives over the box (at a kink of an
    /// absolute value: of all slopes between the one-sided ones).  None
    /// unless [`Enclosure::lipschitz`] holds.
    pub fn gradient(&self, x: &[Iv]) -> Option<Vec<Iv>> {
        let mut v = Vec::new();
        if !self.enclose_into(x, &mut v)?.lipschitz {
            return None;
        }
        let mut g = vec![Iv::ZERO; self.nvars];
        self.gradient_into(&v, &mut Vec::new(), &mut g);
        Some(g)
    }

    /// d op / d (single operand) over the operand's range.
    fn slope(op: Op, a: Iv, v: Iv) -> Iv {
        match op {
            Op::Powi(_, n) => {
                if n == 0 {
                    return Iv::ZERO;
                }
                let p = if n == i32::MIN { a.powi(n).and_then(|q| q.div(a)) } else { a.powi(n - 1) };
                p.map_or(Iv::ALL, |p| p.mul(Iv::point(n as f64)))
            }
            Op::Powf(_, p) => v.div(a).map_or(Iv::ALL, |q| q.mul(Iv::point(p))),
            Op::Sqrt(_) => Iv::point(0.5).div(v).unwrap_or(Iv::ALL),
            Op::Exp(_) => v,
            Op::Log(_) => Iv::ONE.div(a).unwrap_or(Iv::ALL),
            Op::Sin(_) => a.cos(),
            Op::Cos(_) => a.sin().neg(),
            Op::Abs(_) => {
                if a.lo > 0.0 {
                    Iv::ONE
                } else if a.hi < 0.0 {
                    Iv::ONE.neg()
                } else {
                    Iv { lo: -1.0, hi: 1.0 }
                }
            }
            _ => Iv::ALL,
        }
    }

    pub(crate) fn gradient_into(&self, v: &[Iv], adj: &mut Vec<Iv>, g: &mut [Iv]) {
        adj.clear();
        adj.resize(self.ops.len(), Iv::ZERO);
        g.fill(Iv::ZERO);
        adj[self.root] = Iv::ONE;
        for k in (0..=self.root).rev() {
            let w = adj[k];
            if w == Iv::ZERO {
                continue;
            }
            match self.ops[k] {
                Op::Var(i) => g[i] = g[i].add(w),
                Op::Const(_) => {}
                Op::Neg(a) => adj[a] = adj[a].sub(w),
                Op::Add(a, b) => {
                    adj[a] = adj[a].add(w);
                    adj[b] = adj[b].add(w);
                }
                Op::Sub(a, b) => {
                    if a != b {
                        adj[a] = adj[a].add(w);
                        adj[b] = adj[b].sub(w);
                    }
                }
                Op::Mul(a, b) => {
                    adj[a] = adj[a].add(w.mul(v[b]));
                    adj[b] = adj[b].add(w.mul(v[a]));
                }
                Op::Div(a, b) => {
                    let t = w.div(v[b]).unwrap_or(Iv::ALL);
                    adj[a] = adj[a].add(t);
                    adj[b] = adj[b].sub(t.mul(v[k]));
                }
                op @ (Op::Powi(a, _) | Op::Powf(a, _) | Op::Sqrt(a) | Op::Exp(a) | Op::Log(a)) => {
                    adj[a] = adj[a].add(w.mul(Tape::slope(op, v[a], v[k])));
                }
                op @ (Op::Sin(a) | Op::Cos(a) | Op::Abs(a)) => {
                    adj[a] = adj[a].add(w.mul(Tape::slope(op, v[a], v[k])));
                }
            }
        }
    }

    /// Enclosures of the second derivatives d^2 f / dx_i^2 over the box.
    /// None unless [`Enclosure::smooth`] holds.
    pub fn curvatures(&self, x: &[Iv]) -> Option<Vec<Iv>> {
        let mut v = Vec::new();
        if !self.enclose_into(x, &mut v)?.smooth {
            return None;
        }
        Some((0..self.nvars).map(|i| self.curvature_from(&v, i, &mut Vec::new())).collect())
    }

    /// The second derivative along x_i by forward differentiation, given the node values.
    pub(crate) fn curvature_from(&self, v: &[Iv], i: usize, d: &mut Vec<(Iv, Iv)>) -> Iv {
        let z = Iv::ZERO;
        let two = Iv::point(2.0);
        d.clear();
        for (k, op) in self.ops.iter().enumerate().take(self.root + 1) {
            let r = match *op {
                Op::Var(j) => (if i == j { Iv::ONE } else { z }, z),
                Op::Const(_) => (z, z),
                Op::Neg(a) => (d[a].0.neg(), d[a].1.neg()),
                Op::Add(a, b) => (d[a].0.add(d[b].0), d[a].1.add(d[b].1)),
                Op::Sub(a, b) if a == b => (z, z),
                Op::Sub(a, b) => (d[a].0.sub(d[b].0), d[a].1.sub(d[b].1)),
                Op::Mul(a, b) => {
                    let (p, q) = (d[a], d[b]);
                    (
                        p.0.mul(v[b]).add(v[a].mul(q.0)),
                        p.1.mul(v[b]).add(two.mul(p.0.mul(q.0))).add(v[a].mul(q.1)),
                    )
                }
                Op::Div(a, b) => {
                    let (p, q) = (d[a], d[b]);
                    if p == (z, z) && q == (z, z) {
                        (z, z)
                    } else {
                        let r1 = p.0.sub(v[k].mul(q.0)).div(v[b]).unwrap_or(Iv::ALL);
                        let r2 = p.1.sub(two.mul(r1.mul(q.0))).sub(v[k].mul(q.1)).div(v[b]).unwrap_or(Iv::ALL);
                        (r1, r2)
                    }
                }
                Op::Powi(a, _) | Op::Powf(a, _) | Op::Sqrt(a) | Op::Exp(a) | Op::Log(a) | Op::Sin(a) | Op::Cos(a)
                | Op::Abs(a) => {
                    let p = d[a];
                    if p == (z, z) {
                        (z, z)
                    } else {
                        let s1 = Tape::slope(*op, v[a], v[k]);
                        let s2 = Tape::bend(*op, v[a], v[k], s1);
                        (s1.mul(p.0), s1.mul(p.1).add(s2.mul(p.0.powi(2).unwrap_or(Iv::ALL))))
                    }
                }
            };
            d.push(r);
        }
        d[self.root].1
    }

    /// The second derivative of an operation in its operand; s is the first.
    fn bend(op: Op, a: Iv, v: Iv, s: Iv) -> Iv {
        let over = |t: Iv| t.div(a).unwrap_or(Iv::ALL);
        match op {
            Op::Powi(_, 0) | Op::Powi(_, 1) | Op::Abs(_) => Iv::ZERO,
            Op::Powi(_, 2) => Iv::point(2.0),
            Op::Powi(_, n) => {
                let c = Iv::point(n as f64).mul(Iv::point(n as f64 - 1.0));
                match n.checked_sub(2) {
                    Some(m) => a.powi(m).map_or(Iv::ALL, |p| p.mul(c)),
                    None => over(over(v)).mul(c),
                }
            }
            Op::Powf(_, p) => over(s).mul(Iv::point(p).sub(Iv::ONE)),
            Op::Sqrt(_) => over(s).mul(Iv::point(-0.5)),
            Op::Exp(_) => v,
            Op::Log(_) => over(s).neg(),
            Op::Sin(_) | Op::Cos(_) => v.neg(),
            _ => Iv::ALL,
        }
    }
}
