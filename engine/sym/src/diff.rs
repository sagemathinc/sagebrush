//! Differentiation, with the derivatives written the way Sage writes them
//! (tan' = tan^2 + 1, arcsin' = 1/sqrt(-x^2 + 1), (x^x)' = x^x (log x + 1)).

use crate::err::{throw, SymError, R};
use crate::expr::*;

/// d e / d x.
pub fn diff(e: &Expr, x: &str) -> Expr {
    sagebrush_interrupt::check();
    match &e.kind {
        Kind::Num(_) | Kind::Const(_) => zero(),
        Kind::Sym(s) => int((&**s == x) as i64),
        Kind::Add(v) => add(v.iter().map(|t| diff(t, x)).collect()),
        Kind::Mul(v) => {
            let mut terms = vec![];
            for i in 0..v.len() {
                let d = diff(&v[i], x);
                if d.is_zero() {
                    continue;
                }
                let mut f: Vec<Expr> = v.iter().enumerate().filter(|(j, _)| *j != i).map(|(_, f)| f.clone()).collect();
                f.push(d);
                terms.push(mul(f));
            }
            add(terms)
        }
        Kind::Pow(b, p) => {
            let bx = depends(b, x);
            let px = depends(p, x);
            match (bx, px) {
                (false, false) => zero(),
                // p b^(p-1) b'
                (true, false) => mul(vec![p.clone(), pow(b, &sub(p, &one())), diff(b, x)]),
                // b^p log(b) p'
                (false, true) => {
                    if b.is_const(Const::E) {
                        mul2(e, &diff(p, x))
                    } else {
                        mul(vec![e.clone(), log(b), diff(p, x)])
                    }
                }
                // b^p (p' log b + p b'/b)
                (true, true) => mul2(e, &add2(&mul2(&diff(p, x), &log(b)), &div(&mul2(p, &diff(b, x)), b))),
            }
        }
        Kind::Fun(f, args) => diff_fun(e, f, args, x),
        Kind::Rel(r, a, b) => relation(*r, &diff(a, x), &diff(b, x)),
    }
}

pub fn depends(e: &Expr, x: &str) -> bool {
    match &e.kind {
        Kind::Sym(s) => &**s == x,
        _ => e.children().iter().any(|c| depends(c, x)),
    }
}

fn diff_fun(e: &Expr, f: &Fun, a: &[Expr], x: &str) -> Expr {
    if crate::special::is_special(f) {
        return crate::special::diff(f, a, x);
    }
    match f {
        Fun::User(name) => {
            // chain rule through the arguments: sum D[i](f)(args) * args[i]'
            let mut terms = vec![];
            for (i, ai) in a.iter().enumerate() {
                let d = diff(ai, x);
                if d.is_zero() {
                    continue;
                }
                terms.push(mul2(&fun(Fun::Deriv(name.clone(), vec![i as u32]), a.to_vec()), &d));
            }
            return add(terms);
        }
        Fun::Deriv(name, idx) => {
            let mut terms = vec![];
            for (i, ai) in a.iter().enumerate() {
                let d = diff(ai, x);
                if d.is_zero() {
                    continue;
                }
                let mut j = idx.clone();
                j.push(i as u32);
                j.sort();
                terms.push(mul2(&fun(Fun::Deriv(name.clone(), j), a.to_vec()), &d));
            }
            return add(terms);
        }
        Fun::Integral if a.len() == 2 && a[1].as_sym() == Some(x) => return a[0].clone(),
        Fun::Atan2 => {
            // d atan2(y, u) = (u y' - y u') / (u^2 + y^2)
            let (y, u) = (&a[0], &a[1]);
            let num = sub(&mul2(u, &diff(y, x)), &mul2(y, &diff(u, x)));
            return div(&num, &add2(&pow(u, &int(2)), &pow(y, &int(2))));
        }
        // d/dx integrate(f, t, a, b) (t bound): Leibniz's rule
        Fun::Integral if a.len() == 4 && a[1].as_sym().is_some() => {
            let t = a[1].as_sym().unwrap();
            let inner = if t == x { zero() } else { diff(&a[0], x) };
            let at = |v: &Expr| subs(&a[0], &[(a[1].clone(), v.clone())]);
            let (da, db) = (diff(&a[2], x), diff(&a[3], x));
            let mut terms = vec![];
            if !inner.is_zero() {
                terms.push(fun(Fun::Integral, vec![inner, a[1].clone(), a[2].clone(), a[3].clone()]));
            }
            if !db.is_zero() {
                terms.push(mul2(&at(&a[3]), &db));
            }
            if !da.is_zero() {
                terms.push(neg(&mul2(&at(&a[2]), &da)));
            }
            return add(terms);
        }
        // d/dx integrate(f, t), t another variable: under the integral sign
        Fun::Integral if a.len() == 2 && a[1].as_sym().is_some() => {
            let inner = diff(&a[0], x);
            if inner.is_zero() {
                return zero();
            }
            // (a constant factor in front, as Sage writes it)
            let (c, g) = crate::integrate::split_const(&inner, a[1].as_sym().unwrap());
            return mul2(&c, &fun(Fun::Integral, vec![g, a[1].clone()]));
        }
        // no rule: the chain rule with formal derivatives, D[0](binomial)(x, t) in the first argument
        Fun::Binomial | Fun::Integral | Fun::Limit => {
            let terms = a.iter().enumerate().map(|(i, t)| mul2(&fun(Fun::Deriv(f.name().into(), vec![i as u32]), a.to_vec()), &diff(t, x)));
            return add(terms.collect());
        }
        _ => {}
    }
    let u = &a[0];
    let du = diff(u, x);
    if du.is_zero() {
        return zero();
    }
    let two = int(2);
    let u2 = pow(u, &two);
    let d = match f {
        Fun::Sin => cos(u),
        Fun::Cos => neg(&sin(u)),
        Fun::Tan => add2(&pow(e, &two), &one()),
        Fun::Cot => sub(&neg(&pow(e, &two)), &one()),
        Fun::Sec => mul2(e, &fun1(Fun::Tan, u)),
        Fun::Csc => neg(&mul2(&fun1(Fun::Cot, u), e)),
        Fun::Asin => pow(&sub(&one(), &u2), &rat(-1, 2)),
        Fun::Acos => neg(&pow(&sub(&one(), &u2), &rat(-1, 2))),
        Fun::Atan => recip(&add2(&u2, &one())),
        Fun::Acot => neg(&recip(&add2(&u2, &one()))),
        // asec(u) = acos(1/u), acsc(u) = asin(1/u): 1/(u^2 sqrt(1 - 1/u^2)),
        // which is 1/(|u| sqrt(u^2 - 1)) for real |u| > 1 (Sage's
        // 1/(sqrt(u^2 - 1) u) has the wrong sign for u < -1)
        Fun::Asec => recip(&mul2(&sqrt(&sub(&one(), &recip(&u2))), &u2)),
        Fun::Acsc => neg(&recip(&mul2(&sqrt(&sub(&one(), &recip(&u2))), &u2))),
        Fun::Sinh => fun1(Fun::Cosh, u),
        Fun::Cosh => fun1(Fun::Sinh, u),
        Fun::Tanh => sub(&one(), &pow(e, &two)),
        Fun::Coth => neg(&recip(&pow(&fun1(Fun::Sinh, u), &two))),
        Fun::Sech => neg(&mul2(e, &fun1(Fun::Tanh, u))),
        Fun::Csch => neg(&mul2(&fun1(Fun::Coth, u), e)),
        Fun::Asinh => pow(&add2(&u2, &one()), &rat(-1, 2)),
        Fun::Acosh => recip(&mul2(&sqrt(&add2(u, &one())), &sqrt(&sub(u, &one())))),
        Fun::Atanh | Fun::Acoth => neg(&recip(&sub(&u2, &one()))),
        // asech(u) = acosh(1/u): -1/(u^2 sqrt(1/u + 1) sqrt(1/u - 1)); the
        // usual -1/(u sqrt(1 - u^2)) has the wrong sign for u < -1 (the
        // systematic review's R2-SYMCALC-F4)
        Fun::Asech => neg(&recip(&mul(vec![u2.clone(), sqrt(&add2(&recip(u), &one())), sqrt(&sub(&recip(u), &one()))]))),
        Fun::Acsch => neg(&recip(&mul2(&u2, &sqrt(&add2(&one(), &recip(&u2)))))),
        Fun::Log => recip(u),
        // along real x: Re(conj(u) u') / |u|; when u' is real for real x
        // that is Re(u) u' / |u| (only x is real: a parameter may not be,
        // abs(1 + a x)' at a = I was I, the systematic review's R2-SYMCALC-F3)
        Fun::Abs => {
            if real_for_real(&du, x) {
                mul(vec![half(), add2(u, &fun1(Fun::Conjugate, u)), recip(e)])
            } else {
                let cj = |t: &Expr| fun1(Fun::Conjugate, t);
                return mul(vec![half(), add2(&mul2(&cj(u), &du), &mul2(u, &cj(&du))), recip(e)]);
            }
        }
        Fun::Erf => mul(vec![int(2), exp(&neg(&u2)), pow(&pi(), &rat(-1, 2))]),
        // (as Sage: the jumps are deltas, 2 delta for sign's jump of 2; floor and ceil keep a formal derivative,
        // D[0](floor), not 0: integrate(diff(sign(x), x), x, -1, 1) is 2)
        Fun::Sign => mul2(&int(2), &fun1(Fun::DiracDelta, u)),
        Fun::Heaviside => fun1(Fun::DiracDelta, u),
        Fun::Gamma => mul2(e, &fun1(Fun::Psi, u)),
        Fun::Factorial => return mul2(&fun(Fun::Deriv(f.name().into(), vec![0]), vec![u.clone()]), &du),
        Fun::Conjugate | Fun::RealPart | Fun::ImagPart | Fun::Arg => return mul2(&fun(Fun::Deriv(f.name().into(), vec![0]), vec![u.clone()]), &du),
        _ => return mul2(&fun(Fun::Deriv(f.name().into(), vec![0]), vec![u.clone()]), &du),
    };
    mul2(&d, &du)
}

/// Certainly real wherever defined, for real x: real numbers and x (other
/// symbols may be complex) under +, *, integer powers and real-valued
/// functions of such arguments.
fn real_for_real(t: &Expr, x: &str) -> bool {
    match &t.kind {
        Kind::Num(n) => n.is_real(),
        Kind::Sym(s) => &**s == x,
        Kind::Const(c) => matches!(c, Const::Pi | Const::E),
        Kind::Add(v) | Kind::Mul(v) => v.iter().all(|t| real_for_real(t, x)),
        Kind::Pow(b, k) => k.as_int().is_some() && real_for_real(b, x) || b.is_const(Const::E) && real_for_real(k, x),
        Kind::Fun(f, a) => {
            matches!(f, Fun::Sin | Fun::Cos | Fun::Tan | Fun::Cot | Fun::Sec | Fun::Csc | Fun::Sinh | Fun::Cosh | Fun::Tanh | Fun::Coth | Fun::Sech | Fun::Csch
                | Fun::Atan | Fun::Acot | Fun::Asinh | Fun::Abs | Fun::Sign | Fun::Floor | Fun::Ceil | Fun::Heaviside | Fun::Erf)
                && a.iter().all(|t| real_for_real(t, x))
        }
        _ => false,
    }
}

/// The n-th derivative.
pub fn diff_n(e: &Expr, x: &str, n: u64) -> Expr {
    let mut r = e.clone();
    for _ in 0..n {
        sagebrush_interrupt::check();
        r = diff(&r, x);
        if r.is_zero() {
            break; // (every further derivative is 0 too; checked after a step, so a float 0.0 still becomes 0)
        }
    }
    r
}

/// A derivative count as Sage takes one: a nonnegative integer below 2^31
/// (Sage's TypeError for anything else, its OverflowError past a C int and
/// past a C long, its ValueError for a negative count).  Never truncated
/// or defaulted.
pub fn derivative_count(k: &Expr) -> R<u64> {
    use num_traits::{Signed, ToPrimitive};
    let Some(n) = k.as_int() else {
        return Err(SymError::Type("argument symb must be a symbol".into()));
    };
    if n.is_negative() {
        return Err(SymError::Value("derivative counts must be nonnegative".into()));
    }
    match n.to_i64() {
        None => Err(SymError::Overflow("Python int too large to convert to C long".into())),
        Some(c) if c > i32::MAX as i64 => Err(SymError::Overflow("value too large to convert to int".into())),
        Some(c) => Ok(c as u64),
    }
}

/// Sage's diff(f, *spec): variables, each optionally followed by its count
/// (diff(f, x, 2, y) is the second derivative in x, then the first in y).
pub fn diff_spec(f: &Expr, spec: &[Expr]) -> Expr {
    try_diff_spec(f, spec).unwrap_or_else(|e| throw(e))
}

/// [`diff_spec`], a spec that isn't one an Err rather than a thrown error.
pub fn try_diff_spec(f: &Expr, spec: &[Expr]) -> R<Expr> {
    let mut r = f.clone();
    let mut i = 0;
    while i < spec.len() {
        let Some(x) = spec[i].as_sym() else {
            return Err(SymError::Type("argument symb must be a symbol".into()));
        };
        let n = match spec.get(i + 1) {
            Some(k) if k.as_sym().is_none() => {
                i += 1;
                derivative_count(k)?
            }
            _ => 1,
        };
        r = diff_n(&r, x, n);
        i += 1;
    }
    Ok(r)
}
