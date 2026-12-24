//! The front end's +, -, *, / and powers where an operand is an infinity, as
//! Sage's symbolic ring has them: an infinity has a direction, of absolute
//! value 1 ((I)*Infinity), a constant factor turns it, and an expression
//! without a value (oo - oo, 0*oo, oo*x) is a RuntimeError. The engine's own
//! sums and products (limits, integrals) don't come here.

use crate::err::{throw, SymError};
use crate::expr::*;
use crate::func::pi_multiple;
use crate::num::Num;

#[derive(Clone, PartialEq)]
enum Dir {
    /// a number of absolute value 1: 1 is +oo, -1 is -oo
    To(Expr),
    Unsigned,
}

/// The direction of an infinity, None for anything else. A direction other
/// than 1 and -1 is written [direction, Infinity], a product of two factors.
fn direction(e: &Expr) -> Option<Dir> {
    match &e.kind {
        Kind::Const(Const::Infinity) => Some(Dir::To(one())),
        Kind::Const(Const::MinusInfinity) => Some(Dir::To(int(-1))),
        Kind::Const(Const::UnsignedInfinity) => Some(Dir::Unsigned),
        _ => directed(e).map(|d| Dir::To(d.clone())),
    }
}

/// The direction of an infinity off the real line.
pub fn directed(e: &Expr) -> Option<&Expr> {
    match &e.kind {
        Kind::Mul(v) if v.len() == 2 && v[1].is_const(Const::UnsignedInfinity) && free_symbols(&v[0]).is_empty() => Some(&v[0]),
        _ => None,
    }
}

fn infinite(d: Dir) -> Expr {
    match d {
        Dir::Unsigned => constant(Const::UnsignedInfinity),
        Dir::To(d) if d.is_one() => infinity(),
        Dir::To(d) if d.is_minus_one() => constant(Const::MinusInfinity),
        Dir::To(d) => raw(Kind::Mul(vec![d, constant(Const::UnsignedInfinity)])),
    }
}

fn indeterminate(what: &str) -> ! {
    throw(SymError::Internal(format!("indeterminate expression: {what} encountered.")))
}

/// The sign of a real constant, None where that is not certain.
fn sign(e: &Expr) -> Option<i32> {
    if let Some(n) = e.as_num() {
        return if !n.is_real() || n.is_zero() { None } else { Some(if n.is_negative() { -1 } else { 1 }) };
    }
    if let Kind::Pow(b, x) = &e.kind {
        // (|z|^r)
        if matches!(&b.kind, Kind::Fun(Fun::Abs, _)) && x.as_num().is_some_and(|n| n.is_real()) {
            return Some(1);
        }
    }
    let i = crate::interval::encl(e)?;
    if i.0 > 0.0 { Some(1) } else if i.1 < 0.0 { Some(-1) } else { None }
}

/// e without its factors of known sign, and the product of their signs.
fn turn(e: &Expr) -> (i32, Expr) {
    if let Some(s) = sign(e) {
        return (s, one());
    }
    let Kind::Mul(v) = &e.kind else { return (1, e.clone()) };
    let (mut s, mut rest) = (1, vec![]);
    for f in v {
        match sign(f) {
            Some(t) => s *= t,
            None => rest.push(f.clone()),
        }
    }
    (s, mul(rest))
}

/// The direction of the constant e: e/|e|.
fn unit(e: &Expr) -> Expr {
    let (s, rest) = turn(e);
    let d = match rest.as_num() {
        _ if rest.is_one() => rest,
        Some(Num::Exact(re, im)) => {
            if num_traits::Zero::is_zero(re) {
                let up = num_traits::Signed::is_positive(im);
                if up { i() } else { neg(&i()) }
            } else {
                mul2(&rest, &pow(&qnum(re * re + im * im), &qnum(crate::num::Q::new((-1).into(), 2.into()))))
            }
        }
        Some(Num::Float(re, im, k)) => {
            let h = re.hypot(*im);
            num(Num::fl(re / h, im / h, *k))
        }
        _ => {
            // (a power of I and the like has absolute value 1 already)
            mul2(&rest, &pow(&fun1(Fun::Abs, &rest), &int(-1)))
        }
    };
    if s < 0 { neg(&d) } else { d }
}

/// a finite operand that a sum or product with an infinity is about: not an
/// undefined value, a relation, or a term with an infinity inside
fn plain(e: &Expr) -> bool {
    !(e.is_infinite() || e.is_const(Const::Undefined) || matches!(e.kind, Kind::Rel(..)) || e.children().iter().any(|c| !plain(c)))
}

fn is_nan(e: &Expr) -> bool {
    e.as_num().is_some_and(|n| {
        let (x, y) = n.to_c64();
        x.is_nan() || y.is_nan()
    })
}

/// Both operands are elements of Sage's infinity ring (oo, -oo or a real
/// rational), whose own error the front end raises for an undefined value.
fn ring(a: &Expr, b: &Expr) -> bool {
    [a, b].iter().all(|e| e.is_const(Const::Infinity) || e.is_const(Const::MinusInfinity) || e.as_rat().is_some())
}

fn times(a: &Expr, b: &Expr) -> Option<Expr> {
    let (x, y) = (direction(a), direction(b));
    let (d, f) = match (x, y) {
        (None, None) => return None,
        (Some(Dir::To(x)), Some(Dir::To(y))) => return Some(infinite(Dir::To(unit(&mul2(&x, &y))))),
        (Some(_), Some(_)) => return Some(infinite(Dir::Unsigned)),
        (Some(d), None) => (d, b),
        (None, Some(d)) => (d, a),
    };
    if !plain(f) || is_nan(f) {
        return None;
    }
    if f.as_num().is_some_and(|n| n.is_zero()) {
        if ring(a, b) {
            return None;
        }
        indeterminate("0 * infinity");
    }
    if !free_symbols(f).is_empty() {
        indeterminate("infinity * f(x)");
    }
    Some(infinite(match d {
        Dir::Unsigned => Dir::Unsigned,
        Dir::To(d) => Dir::To(unit(&mul2(&d, &unit(f)))),
    }))
}

fn plus(a: &Expr, b: &Expr) -> Option<Expr> {
    match (direction(a), direction(b)) {
        (None, None) => None,
        (Some(x), Some(y)) => {
            if x == y && x != Dir::Unsigned {
                return Some(a.clone());
            }
            if ring(a, b) {
                return None;
            }
            indeterminate("infinity - infinity")
        }
        (Some(_), None) => (plain(b) && !is_nan(b)).then(|| a.clone()),
        (None, Some(_)) => (plain(a) && !is_nan(a)).then(|| b.clone()),
    }
}

/// a op b where a or b is an infinity; None where the engine's own
/// arithmetic answers.
pub fn arith(op: &str, a: &Expr, b: &Expr) -> Option<Expr> {
    match op {
        "add" => plus(a, b),
        "sub" => {
            direction(a).or_else(|| direction(b))?;
            plus(a, &minus(b))
        }
        "mul" => times(a, b),
        "div" => {
            let y = direction(b);
            if y.is_none() {
                direction(a)?;
                return if b.as_num().is_some_and(|n| n.is_zero()) || !plain(b) { None } else { times(a, &pow(b, &int(-1))) };
            }
            if direction(a).is_some() {
                if ring(a, b) {
                    return Some(constant(Const::Undefined));
                }
                indeterminate("0 * infinity");
            }
            (directed(b).is_some() && plain(a)).then(zero)
        }
        "pow" => {
            let d = directed(a)?;
            let r = b.as_rat()?;
            if num_traits::Zero::is_zero(r) {
                return None;
            }
            if num_traits::Signed::is_negative(r) {
                return Some(zero());
            }
            let p = pow(d, b);
            // (a root of a direction is one, as it stands)
            Some(infinite(Dir::To(if r.is_integer() { unit(&p) } else { p })))
        }
        _ => None,
    }
}

/// -e, an infinity turned around.
pub fn minus(e: &Expr) -> Expr {
    match direction(e) {
        Some(Dir::To(d)) => infinite(Dir::To(neg(&d))),
        _ => neg(e),
    }
}

/// real_part, imag_part and conjugate of an infinity off the real line.
pub fn part(f: &Fun, e: &Expr) -> Option<Expr> {
    let d = directed(e)?;
    if *f == Fun::Conjugate {
        return Some(infinite(Dir::To(fun1(Fun::Conjugate, d))));
    }
    // (the part of a product with positive factors is the part of the rest)
    let (s, rest) = turn(d);
    let p = match rest.as_num() {
        Some(_) => fun1(f.clone(), &rest),
        // I*x + y with real constants x and y: the sum's own parts
        None => constant_part(f, &rest)?,
    };
    if p.is_zero() {
        return Some(zero());
    }
    let t = sign(&p)? * s;
    Some(infinite(Dir::To(int(t as i64))))
}

fn constant_part(f: &Fun, e: &Expr) -> Option<Expr> {
    let terms = match &e.kind {
        Kind::Add(v) => v.clone(),
        _ => vec![e.clone()],
    };
    let mut out = vec![];
    for t in terms {
        let (c, rest) = split_coeff(&t);
        if !rest.is_one() && sign(&rest).is_none() && pi_multiple(&rest).is_none() {
            return None;
        }
        out.push(mul2(&fun1(f.clone(), &num(c)), &rest));
    }
    Some(add(out))
}
