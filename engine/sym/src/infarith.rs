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
                // (one form for a direction: 1/sqrt(p/q) is sqrt(p*q)/p)
                let n = re * re + im * im;
                let (p, q) = (n.numer().clone(), n.denom().clone());
                let root = pow(&qnum(crate::num::Q::from_integer(&p * &q)), &qnum(crate::num::Q::new(1.into(), 2.into())));
                mul2(&mul2(&rest, &qnum(crate::num::Q::new(1.into(), p))), &root)
            }
        }
        Some(Num::Float(re, im, k)) => {
            let h = re.hypot(*im);
            num(Num::fl(re / h, im / h, *k))
        }
        _ => {
            // (a sum up to a positive number: the first term's coefficient is 1 or -1, or has the part 1 or -1)
            let rest = match &rest.kind {
                Kind::Add(v) => match split_coeff(&v[0]).0 {
                    Num::Exact(re, im) => {
                        let c = if num_traits::Zero::is_zero(&re) { im } else { re };
                        let c = qnum(num_traits::Signed::abs(&c).recip());
                        add(v.iter().map(|t| mul2(t, &c)).collect())
                    }
                    _ => rest,
                },
                _ => rest,
            };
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
    // (the part of a product with positive factors is the part of the rest)
    let (s, rest) = turn(d);
    if *f == Fun::Conjugate {
        let c = unit(&constant_part(f, &rest).unwrap_or_else(|| fun1(Fun::Conjugate, &rest)));
        return Some(infinite(Dir::To(if s < 0 { neg(&c) } else { c })));
    }
    let p = match rest.as_num() {
        Some(_) => fun1(f.clone(), &rest),
        // I*x + y with real constants x and y: the sum's own parts
        None => match constant_part(f, &rest) {
            Some(p) => p,
            None => {
                // (a part far from 0 has the sign of its approximation; sqrt(I))
                let (x, y) = crate::eval::to_c64(&rest)?;
                let (p, size) = (if *f == Fun::ImagPart { y } else { x }, x.hypot(y));
                if !(p.abs() > 1e-6 * size && size.is_finite()) {
                    return None;
                }
                int(if p > 0.0 { 1 } else { -1 })
            }
        },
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

/// Whether e has an infinity off the real line in it.
fn has_directed(e: &Expr) -> bool {
    directed(e).is_some() || e.children().iter().any(has_directed)
}

/// f(e) with every infinity off the real line in e kept as it is: a rewriting
/// rule would take [direction, Infinity] for a product.
pub fn kept(e: &Expr, f: impl Fn(&Expr) -> Expr) -> Expr {
    if directed(e).is_some() {
        return e.clone();
    }
    if !has_directed(e) {
        return f(e);
    }
    let (mut avoid, mut found) = (free_symbols(e), vec![]);
    let hidden = hide(e, &mut avoid, &mut found);
    let back: Vec<(Expr, Expr)> = found.into_iter().map(|(d, s)| (s, d)).collect();
    subs(&f(&hidden), &back)
}

/// e with a new symbol for each infinity off the real line.
fn hide(e: &Expr, avoid: &mut Vec<String>, found: &mut Vec<(Expr, Expr)>) -> Expr {
    if directed(e).is_some() {
        if let Some((_, s)) = found.iter().find(|(d, _)| d == e) {
            return s.clone();
        }
        let name = fresh("inf", avoid);
        avoid.push(name.clone());
        found.push((e.clone(), sym(&name)));
        return sym(&name);
    }
    map(e, &mut |c| hide(c, avoid, found))
}

/// The sum, product or power e with new operands ch, some of them infinities
/// off the real line.
pub fn refold(e: &Expr, ch: &[Expr]) -> Expr {
    let two = |op: &str, a: &Expr, b: &Expr| {
        arith(op, a, b).unwrap_or_else(|| match op {
            "add" => add2(a, b),
            "mul" => mul2(a, b),
            _ => pow(a, b),
        })
    };
    let op = match &e.kind {
        Kind::Add(_) => "add",
        Kind::Mul(_) => "mul",
        _ => return two("pow", &ch[0], &ch[1]),
    };
    ch[1..].iter().fold(ch[0].clone(), |a, b| two(op, &a, b))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_direction_has_one_form_and_rewriting_keeps_it() {
        let turned = |d: &Expr| arith("mul", d, &infinity()).unwrap();
        let w = turned(&add2(&one(), &i()));
        for c in [int(2), pi(), pow(&int(2), &qnum(crate::num::Q::new(1.into(), 2.into())))] {
            assert_eq!(arith("mul", &c, &w), Some(w.clone()));
        }
        let e = add2(&one(), &mul2(&i(), &pi()));
        assert_eq!(turned(&e), turned(&add2(&int(3), &mul2(&mul2(&int(3), &i()), &pi()))));
        for z in [w.clone(), turned(&i()), turned(&e)] {
            assert_eq!(kept(&z, crate::expand::expand), z);
            let f = fun1(Fun::User("f".into()), &z);
            assert_eq!(kept(&add2(&f, &one()), crate::expand::expand), add2(&f, &one()));
            assert_eq!(subs(&add2(&sym("x"), &one()), &[(sym("x"), z.clone())]), z);
            assert_eq!(part(&Fun::Conjugate, &part(&Fun::Conjugate, &z).unwrap()), Some(z));
        }
    }
}
