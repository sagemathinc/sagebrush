//! Symbolic expressions: immutable, shared trees in a canonical form that
//! the constructors maintain (automatic simplification, as in J. S. Cohen,
//! Computer Algebra and Symbolic Computation: Mathematical Methods, ch. 3,
//! tuned to what Sage's symbolic ring does):
//!
//! - sums flatten, numbers add up, like terms combine (2*x + 3*x = 5*x);
//! - products flatten, numbers multiply, powers of the same base combine
//!   (x*x^2 = x^3, e^x*e^y = e^(x + y), sqrt(2)*sqrt(2) = 2, but 2^x*2^y
//!   stays as Sage leaves it); a number times a single sum distributes
//!   (2*(x + 1) = 2*x + 2);
//! - powers: x^0 = 1, x^1 = x, (x^a)^n = x^(a n) and (x y)^n = x^n y^n for
//!   integers n, exact powers of numbers, roots of rationals with perfect
//!   powers extracted (sqrt(12) = 2*sqrt(3)), sqrt(-4) = 2*I, e^log(x) = x;
//! - functions evaluate at floats and at special exact values (func.rs).

use crate::err::{throw, value_error, SymError};
use crate::num::{Num, Q};
use num_integer::Integer;
use num_traits::{One, Signed, ToPrimitive, Zero};
use sagebrush_bigint::BigInt;
use std::cmp::Ordering;
use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::sync::Arc;

pub type Expr = Arc<Node>;

#[derive(Debug)]
pub struct Node {
    pub kind: Kind,
    hash: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Const {
    Pi,
    E,
    EulerGamma,
    Log2,
    /// +Infinity
    Infinity,
    /// -Infinity
    MinusInfinity,
    /// Infinity (unsigned, e.g. 1/0 in a limit)
    UnsignedInfinity,
    /// an undefined value (oo - oo)
    Undefined,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Rel {
    Eq,
    Ne,
    Lt,
    Le,
    Gt,
    Ge,
}

#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Fun {
    Sin,
    Cos,
    Tan,
    Cot,
    Sec,
    Csc,
    Asin,
    Acos,
    Atan,
    Acot,
    Asec,
    Acsc,
    Atan2,
    Sinh,
    Cosh,
    Tanh,
    Coth,
    Sech,
    Csch,
    Asinh,
    Acosh,
    Atanh,
    Acoth,
    Asech,
    Acsch,
    Log,
    Abs,
    Sign,
    Floor,
    Ceil,
    Gamma,
    Factorial,
    Binomial,
    Erf,
    Conjugate,
    RealPart,
    ImagPart,
    /// the principal argument, in (-pi, pi]
    Arg,
    Heaviside,
    /// Dirac's delta: 0 away from 0; the derivative of heaviside, half that of sign
    DiracDelta,
    // special functions (special.rs: exact values, canonical forms and
    // derivatives; their numerical values come from the front end)
    /// psi(x) or psi(n, x), the digamma and polygamma functions
    Psi,
    LogGamma,
    Zeta,
    /// zetaderiv(n, s), the n-th derivative of zeta
    ZetaDeriv,
    HurwitzZeta,
    Beta,
    Erfc,
    Erfi,
    Erfinv,
    ExpIntegralE1,
    Ei,
    Dilog,
    Polylog,
    /// lambert_w(z) or lambert_w(k, z), the branch k
    LambertW,
    EllipticKc,
    EllipticEc,
    /// a symbolic function f(x, ...)
    User(Arc<str>),
    /// the derivative D[i, j, ...](f) of a symbolic function, applied
    Deriv(Arc<str>, Vec<u32>),
    /// an unevaluated integral: integrate(f, x) or integrate(f, x, a, b)
    Integral,
    /// an unevaluated limit(f, x, a)
    Limit,
}

#[derive(Debug, Clone)]
pub enum Kind {
    Num(Num),
    Sym(Arc<str>),
    Const(Const),
    Add(Vec<Expr>),
    Mul(Vec<Expr>),
    Pow(Expr, Expr),
    Fun(Fun, Vec<Expr>),
    Rel(Rel, Expr, Expr),
}

impl PartialEq for Node {
    fn eq(&self, o: &Node) -> bool {
        if self.hash != o.hash {
            return false;
        }
        match (&self.kind, &o.kind) {
            (Kind::Num(a), Kind::Num(b)) => a == b,
            (Kind::Sym(a), Kind::Sym(b)) => a == b,
            (Kind::Const(a), Kind::Const(b)) => a == b,
            (Kind::Add(a), Kind::Add(b)) | (Kind::Mul(a), Kind::Mul(b)) => a == b,
            (Kind::Pow(a, b), Kind::Pow(c, d)) => a == c && b == d,
            (Kind::Fun(f, a), Kind::Fun(g, b)) => f == g && a == b,
            (Kind::Rel(r, a, b), Kind::Rel(s, c, d)) => r == s && a == c && b == d,
            _ => false,
        }
    }
}
impl Eq for Node {}
impl Hash for Node {
    fn hash<H: Hasher>(&self, h: &mut H) {
        self.hash.hash(h);
    }
}

fn hash_kind(k: &Kind) -> u64 {
    let mut h = DefaultHasher::new();
    match k {
        Kind::Num(n) => (0u8, n).hash(&mut h),
        Kind::Sym(s) => (1u8, s).hash(&mut h),
        Kind::Const(c) => (2u8, c).hash(&mut h),
        Kind::Add(v) => {
            3u8.hash(&mut h);
            for e in v {
                e.hash.hash(&mut h);
            }
        }
        Kind::Mul(v) => {
            4u8.hash(&mut h);
            for e in v {
                e.hash.hash(&mut h);
            }
        }
        Kind::Pow(a, b) => (5u8, a.hash, b.hash).hash(&mut h),
        Kind::Fun(f, v) => {
            (6u8, f).hash(&mut h);
            for e in v {
                e.hash.hash(&mut h);
            }
        }
        Kind::Rel(r, a, b) => (7u8, r, a.hash, b.hash).hash(&mut h),
    }
    h.finish()
}

/// A node exactly as given (no simplification).
pub fn raw(kind: Kind) -> Expr {
    let hash = hash_kind(&kind);
    Arc::new(Node { kind, hash })
}

// ------------------------------------------------------------------ atoms

pub fn num(n: Num) -> Expr {
    raw(Kind::Num(n))
}
pub fn int(n: i64) -> Expr {
    num(Num::int(n))
}
pub fn rat(n: i64, d: i64) -> Expr {
    num(Num::rat(crate::num::qr(n, d)))
}
pub fn big(n: BigInt) -> Expr {
    num(Num::big(n))
}
pub fn qnum(x: Q) -> Expr {
    num(Num::rat(x))
}
pub fn float(x: f64) -> Expr {
    num(Num::float(x))
}
pub fn sym(name: &str) -> Expr {
    raw(Kind::Sym(name.into()))
}
pub fn constant(c: Const) -> Expr {
    raw(Kind::Const(c))
}
pub fn pi() -> Expr {
    constant(Const::Pi)
}
pub fn e() -> Expr {
    constant(Const::E)
}
pub fn i() -> Expr {
    num(Num::i())
}
pub fn zero() -> Expr {
    int(0)
}
pub fn one() -> Expr {
    int(1)
}
pub fn half() -> Expr {
    rat(1, 2)
}
pub fn infinity() -> Expr {
    constant(Const::Infinity)
}

// ------------------------------------------------------------------ inspection

impl Node {
    pub fn as_num(&self) -> Option<&Num> {
        match &self.kind {
            Kind::Num(n) => Some(n),
            _ => None,
        }
    }
    pub fn is_num(&self) -> bool {
        matches!(self.kind, Kind::Num(_))
    }
    pub fn is_zero(&self) -> bool {
        matches!(&self.kind, Kind::Num(n) if n.is_zero())
    }
    pub fn is_one(&self) -> bool {
        matches!(&self.kind, Kind::Num(n) if n.is_one())
    }
    pub fn is_minus_one(&self) -> bool {
        matches!(&self.kind, Kind::Num(n) if n.is_minus_one())
    }
    pub fn as_sym(&self) -> Option<&str> {
        match &self.kind {
            Kind::Sym(s) => Some(s),
            _ => None,
        }
    }
    pub fn is_const(&self, c: Const) -> bool {
        matches!(&self.kind, Kind::Const(d) if *d == c)
    }
    pub fn as_int(&self) -> Option<BigInt> {
        self.as_num().and_then(|n| n.as_int())
    }
    pub fn as_i64(&self) -> Option<i64> {
        self.as_num().and_then(|n| n.as_i64())
    }
    pub fn as_rat(&self) -> Option<&Q> {
        self.as_num().and_then(|n| n.as_rat())
    }
    pub fn is_float(&self) -> bool {
        matches!(&self.kind, Kind::Num(Num::Float(..)))
    }
    /// A number of RealField(p) or ComplexField(p), p != 53.
    pub fn is_mp(&self) -> bool {
        matches!(&self.kind, Kind::Num(Num::Mp(_) | Num::Mpc(_)))
    }
    pub fn is_infinite(&self) -> bool {
        matches!(&self.kind, Kind::Const(Const::Infinity | Const::MinusInfinity | Const::UnsignedInfinity))
    }
    pub fn children(&self) -> Vec<Expr> {
        match &self.kind {
            Kind::Add(v) | Kind::Mul(v) | Kind::Fun(_, v) => v.clone(),
            Kind::Pow(a, b) | Kind::Rel(_, a, b) => vec![a.clone(), b.clone()],
            _ => vec![],
        }
    }
}

/// Rebuild e with new children, simplifying.
pub fn rebuild(e: &Expr, ch: Vec<Expr>) -> Expr {
    if matches!(e.kind, Kind::Add(_) | Kind::Mul(_) | Kind::Pow(..)) && ch.iter().any(|c| crate::infarith::directed(c).is_some()) {
        return crate::infarith::refold(e, &ch);
    }
    match &e.kind {
        Kind::Add(_) => add(ch),
        Kind::Mul(_) => mul(ch),
        Kind::Pow(..) => pow(&ch[0], &ch[1]),
        Kind::Fun(f, _) => fun(f.clone(), ch),
        Kind::Rel(r, ..) => relation(*r, &ch[0], &ch[1]),
        _ => e.clone(),
    }
}

/// Apply f to every child and rebuild.
pub fn map(e: &Expr, f: &mut dyn FnMut(&Expr) -> Expr) -> Expr {
    let ch = e.children();
    // (an infinity off the real line has no operands)
    if ch.is_empty() || crate::infarith::directed(e).is_some() {
        return e.clone();
    }
    let new: Vec<Expr> = ch.iter().map(|c| f(c)).collect();
    if new.iter().zip(&ch).all(|(a, b)| Arc::ptr_eq(a, b)) {
        return e.clone();
    }
    rebuild(e, new)
}

// ------------------------------------------------------------------ canonical order

fn rank(e: &Expr) -> u8 {
    match &e.kind {
        Kind::Num(_) => 0,
        Kind::Const(_) => 1,
        Kind::Sym(_) => 2,
        Kind::Pow(..) => 3,
        Kind::Mul(_) => 4,
        Kind::Add(_) => 5,
        Kind::Fun(..) => 6,
        Kind::Rel(..) => 7,
    }
}

/// A total order on expressions, for canonical sorting of operands.
pub fn canon_cmp(a: &Expr, b: &Expr) -> Ordering {
    if Arc::ptr_eq(a, b) {
        return Ordering::Equal;
    }
    let (ra, rb) = (rank(a), rank(b));
    if ra != rb {
        return ra.cmp(&rb);
    }
    match (&a.kind, &b.kind) {
        (Kind::Num(x), Kind::Num(y)) => x.cmp(y).then((x.is_exact() as u8).cmp(&(y.is_exact() as u8))),
        (Kind::Const(x), Kind::Const(y)) => x.cmp(y),
        (Kind::Sym(x), Kind::Sym(y)) => x.cmp(y),
        (Kind::Pow(x, y), Kind::Pow(u, v)) => canon_cmp(x, u).then_with(|| canon_cmp(y, v)),
        (Kind::Add(x), Kind::Add(y)) | (Kind::Mul(x), Kind::Mul(y)) => cmp_vec(x, y),
        (Kind::Fun(f, x), Kind::Fun(g, y)) => f.cmp(g).then_with(|| cmp_vec(x, y)),
        (Kind::Rel(r, x, y), Kind::Rel(s, u, v)) => r.cmp(s).then_with(|| canon_cmp(x, u)).then_with(|| canon_cmp(y, v)),
        _ => Ordering::Equal,
    }
}

fn cmp_vec(x: &[Expr], y: &[Expr]) -> Ordering {
    for (a, b) in x.iter().zip(y) {
        let c = canon_cmp(a, b);
        if c != Ordering::Equal {
            return c;
        }
    }
    x.len().cmp(&y.len())
}

// ------------------------------------------------------------------ sums

/// (coefficient, rest): 3*x*y -> (3, x*y), x -> (1, x), 5 -> (5, 1).
pub fn split_coeff(e: &Expr) -> (Num, Expr) {
    match &e.kind {
        Kind::Num(n) => (n.clone(), one()),
        Kind::Mul(v) => {
            if let Kind::Num(n) = &v[0].kind {
                let rest = if v.len() == 2 { v[1].clone() } else { raw(Kind::Mul(v[1..].to_vec())) };
                (n.clone(), rest)
            } else {
                (Num::one(), e.clone())
            }
        }
        _ => (Num::one(), e.clone()),
    }
}

/// c * rest without redistributing (rest is a term from split_coeff).
fn scale_term(c: &Num, rest: &Expr) -> Expr {
    if c.is_one() {
        return rest.clone();
    }
    if rest.is_one() {
        return num(c.clone());
    }
    let mut v = vec![num(c.clone())];
    match &rest.kind {
        Kind::Mul(f) => v.extend(f.iter().cloned()),
        _ => v.push(rest.clone()),
    }
    raw(Kind::Mul(v))
}

pub fn add(terms: Vec<Expr>) -> Expr {
    let mut flat: Vec<Expr> = Vec::with_capacity(terms.len());
    for t in terms {
        match &t.kind {
            Kind::Add(v) => flat.extend(v.iter().cloned()),
            _ => flat.push(t),
        }
    }
    // the numbers as Sage adds them, left to right: a zero (exact or float) leaves the other
    // number as it is (SR(0) + RR(0) is 0, RR(0) + SR(0) is 0.000000000000000, RR(0)*x + 1 is 1)
    let mut numsum: Option<Num> = None;
    let mut infinities: Vec<Const> = vec![];
    let mut order: Vec<Expr> = vec![];
    let mut coeffs: HashMap<Expr, Num> = HashMap::new();
    let mut last: HashMap<Expr, Expr> = HashMap::new();
    for t in flat {
        sagebrush_interrupt::check();
        if let Kind::Num(n) = &t.kind {
            numsum = Some(match numsum {
                None => n.clone(),
                Some(s) if n.is_zero() => s,
                Some(s) if s.is_zero() => n.clone(),
                Some(s) => s.add(n),
            });
            continue;
        }
        if let Kind::Const(c @ (Const::Infinity | Const::MinusInfinity | Const::UnsignedInfinity | Const::Undefined)) = t.kind {
            infinities.push(c);
            continue;
        }
        let (c, rest) = split_coeff(&t);
        match coeffs.get_mut(&rest) {
            Some(s) => {
                *s = s.add(&c);
                // equal terms of different float parents print as the last one (Sage:
                // sin(x + RR(1)) + sin(x + RDF(1)) is 2*sin(x + 1.0))
                last.insert(rest.clone(), rest);
            }
            None => {
                order.push(rest.clone());
                coeffs.insert(rest, c);
            }
        }
    }
    if !infinities.is_empty() {
        let pos = infinities.contains(&Const::Infinity);
        let neg = infinities.contains(&Const::MinusInfinity);
        if infinities.contains(&Const::Undefined) || (pos && neg) || (infinities.contains(&Const::UnsignedInfinity) && infinities.len() > 1) {
            return constant(Const::Undefined);
        }
        return constant(infinities[0]);
    }
    let mut out: Vec<Expr> = vec![];
    for r in order {
        let c = coeffs.remove(&r).unwrap();
        let r = last.remove(&r).unwrap_or(r);
        // a term whose coefficient became zero, exact or float, drops out (Sage: RR(2)*x - RR(2)*x
        // is 0)
        if c.is_zero() {
            continue;
        }
        out.push(scale_term(&c, &r));
    }
    let numsum = numsum.unwrap_or_else(Num::zero);
    let keep_num = !numsum.is_zero() || (!numsum.is_exact() && out.is_empty());
    if out.is_empty() {
        return num(numsum);
    }
    if keep_num {
        out.push(num(numsum));
    }
    if out.len() == 1 {
        return out.pop().unwrap();
    }
    out.sort_by(canon_cmp);
    raw(Kind::Add(out))
}

pub fn add2(a: &Expr, b: &Expr) -> Expr {
    add(vec![a.clone(), b.clone()])
}
pub fn sub(a: &Expr, b: &Expr) -> Expr {
    add(vec![a.clone(), neg(b)])
}
pub fn neg(a: &Expr) -> Expr {
    mul(vec![int(-1), a.clone()])
}

// ------------------------------------------------------------------ products

/// (base, exponent): x^3 -> (x, 3), x -> (x, 1).
pub fn base_exp(e: &Expr) -> (Expr, Expr) {
    match &e.kind {
        Kind::Pow(b, x) => (b.clone(), x.clone()),
        _ => (e.clone(), one()),
    }
}

pub fn mul(factors: Vec<Expr>) -> Expr {
    let mut flat: Vec<Expr> = Vec::with_capacity(factors.len());
    for f in factors {
        match &f.kind {
            Kind::Mul(v) => flat.extend(v.iter().cloned()),
            _ => flat.push(f),
        }
    }
    let mut coeff = Num::one();
    let mut infinity: Option<Const> = None;
    let mut order: Vec<Expr> = vec![];
    let mut exps: HashMap<Expr, Vec<Expr>> = HashMap::new();
    let mut first: HashMap<Expr, Expr> = HashMap::new();
    let mut lastb: HashMap<Expr, Expr> = HashMap::new();
    let mut zero_factor = false;
    for f in flat {
        match &f.kind {
            Kind::Num(n) => {
                if n.is_zero() {
                    zero_factor = true;
                }
                coeff = coeff.mul(n);
                continue;
            }
            Kind::Const(c @ (Const::Infinity | Const::MinusInfinity | Const::UnsignedInfinity | Const::Undefined)) => {
                infinity = Some(match (infinity, *c) {
                    (Some(Const::Undefined), _) | (_, Const::Undefined) => Const::Undefined,
                    (None, c) => c,
                    (Some(Const::MinusInfinity), Const::MinusInfinity) => Const::Infinity,
                    (Some(Const::Infinity), c) => c,
                    (Some(c), Const::Infinity) => c,
                    _ => Const::UnsignedInfinity,
                });
                continue;
            }
            _ => {}
        }
        let (b, x) = base_exp(&f);
        // a numeric base with a symbolic exponent (2^x) does not combine
        let key = if b.is_num() && !x.is_num() { f.clone() } else { b.clone() };
        let x = if b.is_num() && !x.is_num() { one() } else { x };
        match exps.get_mut(&key) {
            Some(v) => {
                v.push(x);
                // equal bases of different float parents: the last one's (Sage: (x + RDF(1))*(x +
                // RR(1)) is (x + 1.00000000000000)^2)
                lastb.insert(key.clone(), key.clone());
            }
            None => {
                order.push(key.clone());
                first.insert(key.clone(), f.clone());
                exps.insert(key, vec![x]);
            }
        }
    }
    if let Some(c) = infinity {
        if zero_factor || c == Const::Undefined {
            return constant(Const::Undefined);
        }
        if !order.is_empty() {
            // c * x * oo: keep symbolic
            let mut v: Vec<Expr> = order.iter().map(|b| raw_pow_sum(b, &exps[b])).collect();
            v.push(constant(c));
            if !coeff.is_one() {
                v.insert(0, num(coeff));
            }
            return raw(Kind::Mul(v));
        }
        // a non-real coefficient: no sign (I*oo was +oo, so the limit of
        // sin(I x)/e^x went wrong: the fourth review's U5)
        let complex = match &coeff {
            Num::Exact(_, im) => !num_traits::Zero::is_zero(im),
            Num::Float(_, im, _) => *im != 0.0,
            Num::Mp(_) => false,
            Num::Mpc(x) => !x.im.is_zero(),
        };
        if complex && c != Const::UnsignedInfinity {
            return constant(Const::UnsignedInfinity);
        }
        return match (c, coeff.is_negative()) {
            (Const::Infinity, true) => constant(Const::MinusInfinity),
            (Const::MinusInfinity, true) => constant(Const::Infinity),
            (c, _) => constant(c),
        };
    }
    // a zero coefficient is the product: exact 0, or the float zero itself (Sage: RR(0)*x is
    // 0.000000000000000, -RR(0)*x is -0.000000000000000)
    if coeff.is_zero() {
        return if coeff.is_exact() { zero() } else { num(coeff) };
    }
    let mut out: Vec<Expr> = vec![];
    for b in order {
        let xs = exps.remove(&b).unwrap();
        let p = if xs.len() == 1 {
            // a single factor is already simplified
            first.remove(&b).unwrap()
        } else {
            pow(lastb.get(&b).unwrap_or(&b), &add(xs))
        };
        // the power may have become a number, or a product with a number
        match &p.kind {
            Kind::Num(n) => coeff = coeff.mul(n),
            Kind::Mul(v) => {
                for f in v {
                    match &f.kind {
                        Kind::Num(n) => coeff = coeff.mul(n),
                        _ => out.push(f.clone()),
                    }
                }
            }
            _ => out.push(p),
        }
    }
    if coeff.is_zero() {
        return if coeff.is_exact() { zero() } else { num(coeff) };
    }
    // merge factors that became equal bases again (sqrt(2)*sqrt(2) from 8^(1/2)*sqrt(2))
    if out.len() > 1 {
        let mut seen: HashMap<Expr, usize> = HashMap::new();
        let mut again = false;
        for f in &out {
            let (b, x) = base_exp(f);
            if !(b.is_num() && !x.is_num()) {
                let c = seen.entry(b).or_insert(0);
                *c += 1;
                if *c > 1 {
                    again = true;
                }
            }
        }
        if again {
            let mut v = out;
            v.push(num(coeff));
            return mul(v);
        }
    }
    if out.is_empty() {
        return num(coeff);
    }
    // a number times a single sum distributes: 2*(x + 1) = 2*x + 2
    if out.len() == 1 && !coeff.is_one() {
        if let Kind::Add(terms) = &out[0].kind {
            return add(terms.iter().map(|t| mul(vec![num(coeff.clone()), t.clone()])).collect());
        }
    }
    out.sort_by(canon_cmp);
    if !coeff.is_one() {
        out.insert(0, num(coeff));
    }
    if out.len() == 1 {
        return out.pop().unwrap();
    }
    raw(Kind::Mul(out))
}

fn raw_pow_sum(b: &Expr, xs: &[Expr]) -> Expr {
    let x = if xs.len() == 1 { xs[0].clone() } else { add(xs.to_vec()) };
    if x.is_one() {
        b.clone()
    } else {
        raw(Kind::Pow(b.clone(), x))
    }
}

pub fn mul2(a: &Expr, b: &Expr) -> Expr {
    mul(vec![a.clone(), b.clone()])
}
pub fn div(a: &Expr, b: &Expr) -> Expr {
    if b.is_zero() {
        if crate::err::soft_division() {
            return constant(Const::UnsignedInfinity);
        }
        throw(SymError::DivisionByZero);
    }
    // (an RR or CC number and a number: Sage's quotient, a times 1/b, checked
    // past the doubles as a whole, Num::div; one of ComplexField(p): the
    // quotient, each part rounded once)
    if let (Some(x), Some(y)) = (a.as_num(), b.as_num()) {
        if matches!(x, Num::Mpc(_)) || matches!(y, Num::Mpc(_)) {
            return num(x.div(y));
        }
        if (x.fk().is_some() || y.fk().is_some()) && !x.fk_with(y).double() && !x.is_mp_kind() && !y.is_mp_kind() {
            return num(x.div(y));
        }
    }
    mul(vec![a.clone(), pow(b, &int(-1))])
}
/// [`div`], a division by zero an Err rather than a thrown error (which, in WebAssembly, costs the engine's instance).
pub fn try_div(a: &Expr, b: &Expr) -> crate::err::R<Expr> {
    if b.is_zero() && !crate::err::soft_division() {
        return Err(SymError::DivisionByZero);
    }
    Ok(div(a, b))
}
/// [`pow`], 0 to a negative power an Err, as [`try_div`].
pub fn try_pow(b: &Expr, x: &Expr) -> crate::err::R<Expr> {
    if b.is_zero() && x.as_num().is_some_and(|n| n.is_negative()) && !crate::err::soft_division() {
        return Err(SymError::Value(ZERO_POWER.into()));
    }
    Ok(pow(b, x))
}
pub fn recip(a: &Expr) -> Expr {
    pow(a, &int(-1))
}
pub fn sqrt(a: &Expr) -> Expr {
    pow(a, &half())
}

// ------------------------------------------------------------------ powers

/// (Sage's error for 0 to a negative power: SR(0)^-1)
const ZERO_POWER: &str = "power::eval(): division by zero";

fn has_trig(e: &Expr) -> bool {
    match &e.kind {
        Kind::Fun(Fun::Sin | Fun::Cos, _) => true,
        Kind::Fun(_, a) => a.iter().any(has_trig),
        Kind::Add(v) | Kind::Mul(v) => v.iter().any(has_trig),
        Kind::Pow(b, x) => has_trig(b) || has_trig(x),
        Kind::Rel(_, a, b) => has_trig(a) || has_trig(b),
        _ => false,
    }
}

pub fn pow(b: &Expr, x: &Expr) -> Expr {
    if let Kind::Num(n) = &x.kind {
        if n.is_zero() && n.is_exact() {
            return one();
        }
        if n.is_one() {
            return b.clone();
        }
    }
    if b.is_one() {
        return one();
    }
    if b.is_zero() {
        if let Some(n) = x.as_num() {
            if n.is_negative() {
                if crate::err::soft_division() {
                    return constant(Const::UnsignedInfinity);
                }
                crate::err::value_error(ZERO_POWER);
            }
            if n.is_positive() {
                return zero();
            }
        }
    }
    // e^(q*I*pi) = cos(q*pi) + I*sin(q*pi) where both are exact (Sage:
    // e^(I*pi) = -1, e^(1/3*I*pi) = 1/2*I*sqrt(3) + 1/2; e^(1/7*I*pi) stays)
    if b.is_const(Const::E) {
        if let Some(q) = crate::func::ipi_multiple(x) {
            let t = mul2(&qnum(q), &pi());
            let (c, s) = (fun1(Fun::Cos, &t), fun1(Fun::Sin, &t));
            if !has_trig(&c) && !has_trig(&s) {
                return add2(&c, &mul2(&i(), &s));
            }
        }
    }
    match (&b.kind, &x.kind) {
        (Kind::Num(nb), Kind::Num(nx)) => return num_pow(nb, nx),
        (Kind::Const(Const::E), Kind::Fun(Fun::Log, a)) if a.len() == 1 => return a[0].clone(),
        (Kind::Const(Const::E), Kind::Add(v)) if v.iter().any(is_two_pi_i_multiple) => {
            // e^(u + 2 k pi i) = e^u for integers k (a family's value
            // e^(log(pi) + 2 pi i) is pi)
            let rest: Vec<Expr> = v.iter().filter(|t| !is_two_pi_i_multiple(t)).cloned().collect();
            return pow(b, &add(rest));
        }
        (Kind::Const(Const::E), Kind::Mul(v)) => {
            // e^(c log u) = u^c for rational c; e^(x log 2) = 2^x (as Sage)
            let logs: Vec<usize> = (0..v.len()).filter(|&i| matches!(&v[i].kind, Kind::Fun(Fun::Log, a) if a.len() == 1)).collect();
            if logs.len() == 1 {
                let Kind::Fun(_, a) = &v[logs[0]].kind else { unreachable!() };
                let rest: Vec<Expr> = v.iter().enumerate().filter(|(i, _)| *i != logs[0]).map(|(_, t)| t.clone()).collect();
                let c = mul(rest);
                let positive_number = a[0].as_rat().map_or(false, |q| q > &Q::zero());
                if c.as_rat().is_some() || positive_number {
                    return pow(&a[0], &c);
                }
            }
        }
        // (e^x for x of RealField(p) is the front end's, mp_calls: its exp)
        (Kind::Const(Const::E), Kind::Num(n)) if !n.is_exact() && !n.is_mp_kind() => {
            let (re, im) = n.to_c64();
            let m = re.exp();
            let k = n.fk().unwrap_or(crate::num::Fk::RR);
            let r = if im == 0.0 { Num::Float(m, 0.0, k) } else { Num::fl(m * im.cos(), m * im.sin(), k) };
            // (an RR or CC value past the doubles refused: e^x is never 0)
            crate::num::check_float_value("exp", &[(re, im)], &r, false, |i| i == 1 && im == 0.0);
            return num(r);
        }
        // an infinity to a real power, as Sage: 0 to a negative one; (-oo)^n is +oo or -oo by the parity of an
        // integer n (2.0 too); (-oo)^(1/2) has the direction of (-1)^(1/2)
        (Kind::Const(Const::Infinity | Const::MinusInfinity | Const::UnsignedInfinity), Kind::Num(n)) if n.is_negative() => return zero(),
        (Kind::Const(c @ (Const::Infinity | Const::UnsignedInfinity)), Kind::Num(n)) if n.is_positive() => return constant(*c),
        (Kind::Const(Const::MinusInfinity), Kind::Num(n)) if n.is_positive() => {
            if let Some(odd) = n.odd() {
                return if odd { constant(Const::MinusInfinity) } else { infinity() };
            }
            return crate::infarith::infinite(crate::infarith::Dir::To(pow(&int(-1), x)));
        }
        // (and to a real constant of a certified sign: oo^pi, oo^(-sqrt(2)))
        (Kind::Const(c @ (Const::Infinity | Const::MinusInfinity | Const::UnsignedInfinity)), _) if crate::domain::real_const(x) => match crate::domain::const_sign(x) {
            Some(-1) => return zero(),
            Some(1) if *c != Const::MinusInfinity => return constant(*c),
            _ => {}
        },
        // e^oo, e^-oo, and those of a real number: 2^oo = +oo, (1/2)^oo = 0, 0.5^oo = 0, (-1/2)^oo = 0; (-2)^oo stays
        (_, Kind::Const(c @ (Const::Infinity | Const::MinusInfinity))) => {
            let up = *c == Const::Infinity;
            let size = |n: &Num| -> Option<(bool, bool)> {
                // (|b| > 1, b > 0), None for 0, 1, -1 and what is not real
                let v = match n {
                    Num::Exact(q, im) if im.is_zero() => return (!q.is_zero() && !q.abs().is_one()).then(|| (q.abs() > Q::one(), q.is_positive())),
                    Num::Float(v, im, _) if *im == 0.0 => *v,
                    _ => return None,
                };
                (v.is_finite() && v != 0.0 && v.abs() != 1.0).then_some((v.abs() > 1.0, v > 0.0))
            };
            let s = if b.is_const(Const::E) { Some((true, true)) } else { b.as_num().and_then(size) };
            match s {
                Some((above, _)) if above != up => return zero(),
                Some((_, true)) => return infinity(),
                _ => {}
            }
        }
        _ => {}
    }
    if let Some(n) = x.as_num() {
        let integer = n.is_integer();
        match &b.kind {
            // (y^a)^n = y^(a n) for integers n (and sqrt(x)^2 = x)
            Kind::Pow(y, a) if integer => return pow(y, &mul2(a, x)),
            // (x*y)^n = x^n*y^n for integers n
            Kind::Mul(fs) if integer => return mul(fs.iter().map(|f| pow(f, x)).collect()),
            // (c*x)^r with a positive number c: c^r*x^r (Sage: sqrt(4*x) = 2*sqrt(x))
            Kind::Mul(fs) if fs[0].as_num().map_or(false, |c| c.is_positive() && c.is_exact()) && n.as_rat().is_some() => {
                let c = pow(&fs[0], x);
                let rest = if fs.len() == 2 { fs[1].clone() } else { raw(Kind::Mul(fs[1..].to_vec())) };
                return mul2(&c, &raw(Kind::Pow(rest, x.clone())));
            }
            _ => {}
        }
    }
    raw(Kind::Pow(b.clone(), x.clone()))
}

fn num_pow(b: &Num, x: &Num) -> Expr {
    // a real of RealField(p) to an integer: its correctly rounded power (Sage's
    // mpfr_pow_si); a number of ComplexField(p) to an integer: Sage's
    // generic_power; any other power with one is the front end's (mp_calls)
    if b.is_mp_kind() || x.is_mp_kind() {
        // (a power of NaN stays as it is, as Sage's NaN^2)
        if b.mp_nan() {
            return raw(Kind::Pow(num(b.clone()), num(x.clone())));
        }
        // (to an integer of any size, its parity and sign its own, never a
        // rounded one's: SR(RealField(24)(-1))^(2^31 + 1) is -1)
        if b.as_mp().is_some() || b.as_mpc().is_some() {
            if let Some(n) = x.as_int().filter(|_| x.is_exact()) {
                return num(crate::num::mp_pow(b, &n));
            }
        }
        return raw(Kind::Pow(num(b.clone()), num(x.clone())));
    }
    // an element of RDF or CDF to an exact integer: binary powering, as Sage's RDF (9.0 for
    // SR(RDF(3))^2, but 9.000000000000002 for SR(RDF(3))^RDF(2))
    // (CDF's power is always GSL's formula: SR(CDF(1, 2))^2 is -2.9999999999999987 + 4.0*I)
    if !b.is_exact() && b.fk_with(x) == crate::num::Fk::RDF {
        if let Some(n) = x.as_i64() {
            return num(b.pow_int(n));
        }
    }
    // an element of CC to an exact integer: Sage's generic_power (the inverse
    // first for a negative one; SR(CC(1, 1))^2 is 2.00000000000000*I, and
    // 1/SR(CC(1, 1)) its __invert__'s), checked past the doubles (Num::pow_int)
    if !b.is_exact() && b.fk_with(x) == crate::num::Fk::CC {
        if let Some(n) = x.as_i64().filter(|_| x.is_exact()) {
            return num(b.pow_int(n));
        }
        // (past i64 too, by the bits of n: SR(CC(0, 1))^(2^100) is 1)
        if let Some(n) = x.as_int().filter(|_| x.is_exact()) {
            return num(crate::num::pow_big_mp53(b, &n, &crate::print::to_string(&num(x.clone())), crate::num::Fk::CC));
        }
    }
    if !b.is_exact() || !x.is_exact() {
        return num(float_pow(b, x));
    }
    if let Some(n) = x.as_i64() {
        return num(b.pow_int(n));
    }
    // 1, -1, I, -I to an integer past i64: by the exponent mod 4
    // (I^(10^20 + 3) = -I)
    if let (Some(n), Num::Exact(re, im)) = (x.as_int(), b) {
        let unit = (re.is_zero() && (im.is_one() || (-im).is_one())) || (im.is_zero() && (re.is_one() || (-re).is_one()));
        if unit {
            return num(b.pow_int(n.mod_floor(&BigInt::from(4)).to_i64().unwrap()));
        }
    }
    let r = match x.as_rat() {
        Some(r) => r.clone(),
        None => return raw(Kind::Pow(num(b.clone()), num(x.clone()))), // complex exponent
    };
    let Some(br) = b.as_rat().cloned() else {
        return raw(Kind::Pow(num(b.clone()), num(x.clone())));
    };
    // b real rational, x = p/k not an integer
    if br.is_one() {
        return one();
    }
    let (p, k) = (r.numer().clone(), r.denom().clone());
    let k32 = match k.to_u32() {
        Some(k) => k,
        None => return raw(Kind::Pow(num(b.clone()), num(x.clone()))),
    };
    if br.is_negative() {
        let pos = num_pow(&Num::rat(-br), x);
        if k32 == 2 {
            // (-n)^(p/2) = I^p n^(p/2)
            let ip = Num::i().pow_int(p.mod_floor(&BigInt::from(4)).to_i64().unwrap());
            return mul2(&num(ip), &pos);
        }
        return mul2(&raw(Kind::Pow(int(-1), num(x.clone()))), &pos);
    }
    // positive rational: integer part of the exponent, then perfect powers
    let fl = r.floor().to_integer();
    let frac = &r - Q::from_integer(fl.clone());
    // (an integer part past i64 stays in the power as written: taken as 0, 4^(18446744073709551617/2)
    // was 2, Codex audit A07-F2)
    let Some(fl) = fl.to_i64() else {
        return raw(Kind::Pow(num(b.clone()), num(x.clone())));
    };
    let int_part = Num::rat(br.clone()).pow_int(fl);
    let fp = frac.numer().to_u32().unwrap(); // 0 < fp < k
    let (an, bn) = power_parts(br.numer(), fp, k32);
    let (ad, bd) = power_parts(br.denom(), fp, k32);
    // n^(fp/k) = an * leftover_n; similarly for the denominator
    let mut factors = vec![num(int_part), qnum(Q::new(an, ad))];
    for (base, e) in bn {
        factors.push(raw(Kind::Pow(big(base), qnum(e))));
    }
    for (base, e) in bd {
        factors.push(raw(Kind::Pow(big(base), qnum(-e))));
    }
    // nothing extracted: the power stays as written (sqrt(1/2), 2^(5/6), 12^(1/3))
    if factors[0].is_one() && factors[1].is_one() {
        return raw(Kind::Pow(num(b.clone()), num(x.clone())));
    }
    mul(factors)
}

/// n^(f/k) = a * prod base_i^(e_i): a an integer, the leftover grouped by
/// reduced exponent (2^(5/6) stays 2^(5/6); 12^(1/2) = 2 * 3^(1/2)).
fn power_parts(n: &BigInt, f: u32, k: u32) -> (BigInt, Vec<(BigInt, Q)>) {
    if n.is_one() {
        return (BigInt::one(), vec![]);
    }
    let fac = small_factor(n);
    let mut a = BigInt::one();
    let mut groups: Vec<(Q, BigInt)> = vec![];
    for (p, e) in fac {
        let t = e as u64 * f as u64;
        let whole = t / k as u64;
        let rest = t % k as u64;
        a *= crate::num::pow_big(&p, whole as u32);
        if rest > 0 {
            let ex = Q::new(BigInt::from(rest), BigInt::from(k));
            match groups.iter_mut().find(|g| g.0 == ex) {
                Some(g) => g.1 *= &p,
                None => groups.push((ex, p)),
            }
        }
    }
    (a, groups.into_iter().map(|(e, b)| (b, e)).collect())
}

/// Factor by trial division to 10^4; the cofactor counts as one prime
/// (or a perfect power of one).
fn small_factor(n: &BigInt) -> Vec<(BigInt, u32)> {
    let mut out = vec![];
    let mut m = n.clone();
    for p in crate::num::small_prime_divisors(n) {
        let e = crate::num::strip_factor(&mut m, p);
        out.push((BigInt::from(p), e));
    }
    if m > BigInt::one() {
        for k in (2..=8u32).rev() {
            if let Some(r) = crate::num::exact_root(&m, k) {
                out.push((r, k));
                return out;
            }
        }
        out.push((m, 1));
    }
    out
}

pub fn float_pow(b: &Num, x: &Num) -> Num {
    let (br, bi) = b.to_c64();
    let (xr, xi) = x.to_c64();
    // a float zero base is exact, as Sage: SR(RDF(0))^SR(RDF(0)) is 1, to a
    // positive (or NaN) exponent 0, to a negative real part division by zero
    if br == 0.0 && bi == 0.0 {
        if xr == 0.0 && xi == 0.0 {
            return Num::rat(Q::one());
        }
        if xr < 0.0 {
            value_error(ZERO_POWER);
        }
        if xr == 0.0 {
            value_error("power::eval(): pow(0,I) is undefined");
        }
        return Num::rat(Q::zero());
    }
    // (the operands' parent: SR(RDF(2))^3 is RDF's 8.0)
    let k = b.fk_with(x);
    if k.double() {
        return double_pow(br, bi, xr, xi, k);
    }
    // (an RR or CC value past the doubles refused: a nonzero base's power is
    // never 0, its imaginary part 0 on the real branch)
    // An integer power as Sage computes it (a real base to an exact or RR
    // integer, mpfr_pow_si's correctly rounded value, as mpfr_pow's; a
    // complex one to an exact integer, generic_power): its value or Sage's
    let int_power = if bi == 0.0 && xi == 0.0 && !k.complex() && xr.fract() == 0.0 && xr.abs() < 9.0e15 {
        Some(xr as i64)
    } else {
        x.as_i64().filter(|_| x.is_exact())
    };
    let checked = |r: Num| {
        let v = [(br, bi), (xr, xi)];
        if crate::num::float_value_off(&v, &r, false, |i| i == 1 && r.to_c64().1 == 0.0 && bi == 0.0 && xi == 0.0) {
            match int_power {
                Some(n) => return crate::num::pow_int_mp53(b, n, k),
                None => crate::num::refuse_float_value("pow", &v, k),
            }
        }
        r
    };
    // (a real base's integer power past x and 1/x is mpfr_pow_si's always:
    // powf, wasm's libm, is not correctly rounded, SR(RR(-1.0001))^40000)
    if let Some(n) = int_power.filter(|n| bi == 0.0 && !k.complex() && br.is_finite() && !(-1..=1).contains(n)) {
        return crate::num::pow_int_mp53(b, n, k);
    }
    // (and to an integer past those: Sage's infinity or 0 past MPFR's
    // exponents, SR(RR(2))^(10^20) is +infinity, refused short of them)
    if int_power.is_none() && bi == 0.0 && xi == 0.0 && !k.complex() && br.is_finite() {
        // (an RR exponent's parity is its double's: odd ones reach 2^53,
        // past int_power's 9.0e15)
        let n = if x.is_exact() {
            x.as_int().filter(|n| !n.is_zero()).map(|n| ((crate::num::log2_big(&n), n.is_negative()), n.to_i128(), n.is_odd()))
        } else {
            Some(((xr.abs().log2(), xr < 0.0), Some(xr as i128).filter(|_| xr.abs() < 1.7e38), xr.abs() < 9007199254740992.0 && xr % 2.0 != 0.0)).filter(|_| xr.is_finite() && xr.fract() == 0.0 && xr != 0.0)
        };
        if let Some((nf, ne, odd)) = n {
            // (-1 by the exponent's parity, which its double may have lost:
            // SR(RR(-1))^(10^20 + 1) is -1)
            if br.abs() == 1.0 {
                return Num::Float(if br < 0.0 && odd { -1.0 } else { 1.0 }, 0.0, k);
            }
            if let Some(r) = crate::num::pow_past_doubles(br, 0.0, nf, ne, odd, &crate::print::to_string(&num(x.clone())), k) {
                return r;
            }
        }
    }
    if bi == 0.0 && xi == 0.0 && (br >= 0.0 || xr.fract() == 0.0) {
        return checked(Num::Float(br.powf(xr), 0.0, k));
    }
    if br == 0.0 && bi == 0.0 {
        return Num::Float(0.0, 0.0, k);
    }
    // exp(x log b)
    let lr = (br * br + bi * bi).sqrt().ln();
    let li = bi.atan2(br);
    let (er, ei) = (xr * lr - xi * li, xr * li + xi * lr);
    let m = er.exp();
    checked(Num::fl(m * ei.cos(), m * ei.sin(), k))
}

/// A power in RDF or CDF as Sage computes it: a real one exp(y log x) (2.0^0.5 is
/// 1.414213562373095), a negative base only to an integral power; a complex one by GSL's
/// formula, with its log |z| (a zero base is float_pow's)
fn double_pow(br: f64, bi: f64, xr: f64, xi: f64, k: crate::num::Fk) -> Num {
    if !k.complex() && bi == 0.0 && xi == 0.0 {
        let (x, y) = (br, xr);
        if !(x > 0.0) {
            if !y.is_finite() || y != y.floor() {
                value_error("negative number cannot be raised to a fractional power".to_string());
            }
            let r = (y * (-x).ln()).exp();
            return Num::Float(if y % 2.0 != 0.0 { -r } else { r }, 0.0, k);
        }
        if y == 0.0 || x == 1.0 {
            return Num::Float(1.0, 0.0, k);
        }
        return Num::Float((y * x.ln()).exp(), 0.0, k);
    }
    let (xa, ya) = (br.abs(), bi.abs());
    let (mx, u) = if xa >= ya { (xa, if xa != 0.0 { ya / xa } else { 0.0 }) } else { (ya, xa / ya) };
    let lr = mx.ln() + 0.5 * (u * u).ln_1p();
    let th = bi.atan2(br);
    let rho = (lr * xr - xi * th).exp();
    let beta = th * xr + xi * lr;
    Num::fl(rho * beta.cos(), rho * beta.sin(), k.to_complex())
}

// ------------------------------------------------------------------ functions and relations

pub fn fun(f: Fun, args: Vec<Expr>) -> Expr {
    crate::func::eval(f, args)
}

pub fn fun1(f: Fun, a: &Expr) -> Expr {
    fun(f, vec![a.clone()])
}

pub fn exp(a: &Expr) -> Expr {
    pow(&e(), a)
}
pub fn log(a: &Expr) -> Expr {
    fun1(Fun::Log, a)
}
pub fn sin(a: &Expr) -> Expr {
    fun1(Fun::Sin, a)
}
pub fn cos(a: &Expr) -> Expr {
    fun1(Fun::Cos, a)
}

pub fn relation(r: Rel, a: &Expr, b: &Expr) -> Expr {
    raw(Kind::Rel(r, a.clone(), b.clone()))
}

// ------------------------------------------------------------------ traversal helpers

/// The symbols in e, sorted by name.
/// t = 2 k pi i for a nonzero integer k (exactly: c pi with c = 2 k i).
fn is_two_pi_i_multiple(t: &Expr) -> bool {
    let Kind::Mul(f) = &t.kind else { return false };
    if f.len() != 2 || !f[1].is_const(Const::Pi) {
        return false;
    }
    match f[0].as_num() {
        Some(Num::Exact(re, im)) => re.is_zero() && im.is_integer() && !im.is_zero() && im.to_integer().is_even(),
        _ => false,
    }
}

pub fn free_symbols(e: &Expr) -> Vec<String> {
    let mut out = std::collections::BTreeSet::new();
    fn walk(e: &Expr, out: &mut std::collections::BTreeSet<String>) {
        match &e.kind {
            Kind::Sym(s) => {
                out.insert(s.to_string());
            }
            // integrate(f, t, a, b) binds t in f
            Kind::Fun(Fun::Integral, a) if a.len() == 4 && a[1].as_sym().is_some() => {
                let t = a[1].as_sym().unwrap();
                let mut inner = std::collections::BTreeSet::new();
                walk(&a[0], &mut inner);
                inner.remove(t);
                out.extend(inner);
                walk(&a[2], out);
                walk(&a[3], out);
            }
            _ => {
                for c in e.children() {
                    walk(&c, out);
                }
            }
        }
    }
    walk(e, &mut out);
    out.into_iter().collect()
}

/// Does e contain x (structurally)?
pub fn has(e: &Expr, x: &Expr) -> bool {
    if e == x {
        return true;
    }
    e.children().iter().any(|c| has(c, x))
}

/// Substitute: every occurrence of a key (structurally) by its value, all
/// at once, then simplify.
pub fn subs(e: &Expr, rules: &[(Expr, Expr)]) -> Expr {
    for (k, v) in rules {
        if e == k {
            return v.clone();
        }
    }
    // integrate(f, t, a, b): t is bound in f; rename it when a replacement
    // mentions it (no capture), and never substitute for it
    if let Kind::Fun(Fun::Integral, a) = &e.kind {
        if a.len() == 4 {
            if let Some(t) = a[1].as_sym() {
                let inner: Vec<(Expr, Expr)> = rules.iter().filter(|(k, _)| k.as_sym() != Some(t)).cloned().collect();
                let (f, tv) = if inner.iter().any(|(_, v)| free_symbols(v).iter().any(|s| s == t)) {
                    let mut avoid = free_symbols(&a[0]);
                    for (k, v) in &inner {
                        avoid.extend(free_symbols(k));
                        avoid.extend(free_symbols(v));
                    }
                    let u = sym(&fresh(t, &avoid));
                    (subs(&a[0], &[(a[1].clone(), u.clone())]), u)
                } else {
                    (a[0].clone(), a[1].clone())
                };
                return fun(Fun::Integral, vec![subs(&f, &inner), tv, subs(&a[2], rules), subs(&a[3], rules)]);
            }
        }
    }
    // e^(c log(u)) is u^c, as Sage writes it: at u = -2 - 0.0*I the power has the argument -pi, where log(u) alone has
    // +pi (float_eval)
    if let Kind::Pow(b, x) = &e.kind {
        if let (Kind::Const(Const::E), Kind::Mul(v)) = (&b.kind, &x.kind) {
            let logs: Vec<usize> = (0..v.len()).filter(|&i| matches!(&v[i].kind, Kind::Fun(Fun::Log, a) if a.len() == 1)).collect();
            if logs.len() == 1 && !rules.iter().any(|(k, _)| k == x || *k == v[logs[0]]) {
                let Kind::Fun(_, a) = &v[logs[0]].kind else { unreachable!() };
                let u = subs(&a[0], rules);
                if matches!(&u.kind, Kind::Num(Num::Float(re, im, _)) if *re < 0.0 && *im == 0.0 && im.is_sign_negative()) {
                    let rest = v.iter().enumerate().filter(|(i, _)| *i != logs[0]).map(|(_, t)| subs(t, rules)).collect();
                    return pow(&u, &mul(rest));
                }
            }
        }
    }
    map(e, &mut |c| subs(c, rules))
}

/// A symbol name based on `base` that is not in `avoid` (for temporaries
/// and renamed bound variables: never capture a user's symbol).
pub fn fresh(base: &str, avoid: &[String]) -> String {
    if !avoid.iter().any(|s| s == base) {
        return base.to_string();
    }
    (1..).map(|i| format!("{}{}", base, i)).find(|n| !avoid.iter().any(|s| s == n)).unwrap()
}

/// The numerator and denominator (negative powers), as Sage's
/// numerator()/denominator() of a product.
pub fn numer_denom(e: &Expr) -> (Expr, Expr) {
    match &e.kind {
        Kind::Mul(v) => {
            let mut n = vec![];
            let mut d = vec![];
            for f in v {
                match &f.kind {
                    Kind::Num(c) => {
                        if let Some(r) = c.as_rat() {
                            n.push(big(r.numer().clone()));
                            d.push(big(r.denom().clone()));
                        } else {
                            n.push(f.clone());
                        }
                    }
                    _ => {
                        let (b, x) = base_exp(f);
                        if x.as_num().map_or(false, |c| c.is_negative()) {
                            d.push(pow(&b, &neg(&x)));
                        } else {
                            n.push(f.clone());
                        }
                    }
                }
            }
            (mul(n), mul(d))
        }
        Kind::Pow(b, x) if x.as_num().map_or(false, |c| c.is_negative()) => (one(), pow(b, &neg(x))),
        Kind::Num(c) => match c.as_rat() {
            Some(r) => (big(r.numer().clone()), big(r.denom().clone())),
            None => (e.clone(), one()),
        },
        _ => (e.clone(), one()),
    }
}

/// e as a number (exact), if it is one.
pub fn to_num(e: &Expr) -> Option<Num> {
    e.as_num().cloned()
}

/// A positive integer exponent of a power, if any.
pub fn int_exponent(x: &Expr) -> Option<i64> {
    x.as_i64()
}

pub fn value_check(cond: bool, msg: &str) {
    if !cond {
        value_error(msg.to_string());
    }
}

#[cfg(test)]
mod float_zero_tests {
    use super::*;

    fn f(v: f64) -> Expr {
        num(Num::float(v))
    }
    fn bits(e: &Expr) -> Option<u64> {
        match &e.kind {
            Kind::Num(Num::Float(a, b, _)) if *b == 0.0 => Some(a.to_bits()),
            _ => None,
        }
    }

    /// float zeros as Sage 10.9 has them (sage-tests/test_float_zero): a zero coefficient is the
    /// product, a term whose coefficient became zero drops out, and numbers add left to right with
    /// a zero leaving the other as it is
    #[test]
    fn float_zeros_as_sage() {
        let (x, y) = (sym("x"), sym("y"));
        // RR(0)*x is 0.0, x*RR(0) too, -RR(0)*x is -0.0
        assert_eq!(bits(&mul2(&f(0.0), &x)), Some(0.0f64.to_bits()));
        assert_eq!(bits(&mul2(&x, &f(0.0))), Some(0.0f64.to_bits()));
        assert_eq!(bits(&neg(&mul2(&f(0.0), &x))), Some((-0.0f64).to_bits()));
        assert_eq!(bits(&mul(vec![f(-0.0), x.clone(), f(-1.0)])), Some(0.0f64.to_bits()));
        // RR(2)*x - RR(2)*x is the exact 0; RR(0)*x + 1 is the exact 1
        assert!(sub(&mul2(&f(2.0), &x), &mul2(&f(2.0), &x)).is_zero() && sub(&mul2(&f(2.0), &x), &mul2(&f(2.0), &x)).as_num().map_or(false, |n| n.is_exact()));
        assert_eq!(add2(&mul2(&f(0.0), &x), &int(1)), int(1));
        // SR(0) + RR(0) is 0, RR(0) + SR(0) is 0.0, SR(RR(-0.0)) + 0 is -0.0
        assert_eq!(add2(&int(0), &f(0.0)), int(0));
        assert_eq!(bits(&add2(&f(0.0), &int(0))), Some(0.0f64.to_bits()));
        assert_eq!(bits(&add2(&f(-0.0), &int(0))), Some((-0.0f64).to_bits()));
        // x + RR(1.5) - RR(1.5) is x; RR(0)*x + y is y
        assert_eq!(sub(&add2(&x, &f(1.5)), &f(1.5)), x);
        assert_eq!(add2(&mul2(&f(0.0), &x), &y), y);
        // an exact zero still absorbs (SR(RR(1.5))*0 is 0)
        assert_eq!(mul2(&f(1.5), &int(0)), int(0));
    }

    /// the powers of an infinity and to one, as Sage 10.10
    #[test]
    fn powers_of_infinities() {
        let (inf, minf, un) = (infinity(), constant(Const::MinusInfinity), constant(Const::UnsignedInfinity));
        let half = rat(1, 2);
        for b in [&inf, &minf, &un] {
            for e in [int(-1), int(-2), neg(&half), f(-1.5)] {
                assert!(pow(b, &e).is_zero(), "{:?} ^ {:?}", b, e);
            }
        }
        for (e, r) in [(int(2), &inf), (int(3), &minf), (f(2.0), &inf), (f(3.0), &minf), (int(1), &minf)] {
            assert_eq!(&pow(&minf, &e), r);
        }
        assert_eq!(pow(&inf, &half), inf);
        assert_eq!(pow(&un, &int(3)), un);
        // (-oo)^(1/2) is an infinity in the direction of I
        assert_eq!(pow(&minf, &half), crate::infarith::infinite(crate::infarith::Dir::To(pow(&int(-1), &half))));
        let e = constant(Const::E);
        assert_eq!((pow(&e, &inf), pow(&int(2), &inf), pow(&half, &minf)), (inf.clone(), inf.clone(), inf.clone()));
        assert!(pow(&e, &minf).is_zero() && pow(&int(2), &minf).is_zero() && pow(&half, &inf).is_zero());
        assert!(matches!(pow(&int(-2), &inf).kind, Kind::Pow(..)));
        // real constants as exponents, by their certified sign; (-oo)^pi has a direction
        let (p, r2) = (constant(Const::Pi), pow(&int(2), &half));
        assert_eq!((pow(&inf, &p), pow(&inf, &r2)), (inf.clone(), inf.clone()));
        for b in [&inf, &minf, &un] {
            assert!(pow(b, &neg(&p)).is_zero() && pow(b, &neg(&r2)).is_zero());
        }
        assert!(pow(&inf, &sub(&int(1), &r2)).is_zero());
        assert!(matches!(pow(&minf, &p).kind, Kind::Pow(..)));
        // real numbers as bases, by their size
        for b in [f(0.5), f(-0.5), rat(-1, 2)] {
            assert!(pow(&b, &inf).is_zero(), "{:?}", b);
        }
        assert_eq!((pow(&f(2.0), &inf), pow(&f(0.5), &minf)), (inf.clone(), inf.clone()));
        for b in [f(1.0), f(-1.0), f(-2.0), f(0.0)] {
            assert!(matches!(pow(&b, &inf).kind, Kind::Pow(..)), "{:?}", b);
        }
    }
}
