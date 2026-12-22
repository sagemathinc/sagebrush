//! A three-valued zero test: proved zero, proved not identically zero, or
//! unknown. Unknown is never reported as zero.
//!
//! Zero is proved by exact normal forms only: `simplify_full`, then, for
//! trigonometric and hyperbolic expressions, an exponential normal form.
//! Every sin, cos, ... of u is written with e^(i*u) (e^u for the hyperbolic
//! ones and for e^u itself). The terms of all the arguments are rational
//! multiples of a few atoms t, so each exponential is a product of integer
//! powers of the variables z = e^(t/D). sin(n*x) is two terms whatever n is,
//! and the multiple-angle and addition formulas, sin^2 + cos^2 = 1 and
//! cosh^2 - sinh^2 = 1 become identities of rational functions of the z.
//!
//! Nonzero is proved by a certified enclosure that excludes 0 at one point,
//! which shows that the expression is not the zero function. It says nothing
//! of its other values: sin(x) is "nonzero" here.

use crate::expr::*;
use crate::num::{Num, Q};
use num_integer::Integer;
use num_traits::{One, Signed, ToPrimitive, Zero as _};
use sagebrush_bigint::BigInt;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Zero {
    Proved,
    Nonzero,
    Unknown,
}

/// The most products of terms one expansion of the normal form may take (an
/// estimate made before it starts); past it the test answers unknown. A count
/// of work, not of time: the same input always gives the same answer.
const MAX_WORK: u64 = 100_000;

pub fn zero_test(e: &Expr) -> Zero {
    if e.is_zero() || crate::simplify::simplify_full(e).is_zero() {
        return Zero::Proved;
    }
    if nonzero_somewhere(e) {
        return Zero::Nonzero;
    }
    let m = merge_kernels(e);
    if m.is_zero() {
        return Zero::Proved;
    }
    exponential_form(&m)
}

pub fn is_zero(e: &Expr) -> bool {
    zero_test(e) == Zero::Proved
}

// ------------------------------------------------------------------ not the zero function

/// Whether a certified enclosure excludes 0 at one of a few fixed rational
/// points. The enclosure fails, and the point is skipped, where e is not
/// defined.
fn nonzero_somewhere(e: &Expr) -> bool {
    let vars = free_symbols(e);
    if vars.is_empty() {
        return crate::domain::certified_nonzero(e);
    }
    // small positive values, all different, away from 0, 1 and each other's
    // simple multiples, where identities special to one point are rare
    [(7i64, 11i64), (13, 9)].iter().any(|&(n, d)| {
        let at: Vec<(Expr, Expr)> =
            vars.iter().zip(0i64..).map(|(v, k)| (sym(v), rat(n + 4 * k, d + 6 * k))).collect();
        // (a pole at the point gives infinity, which has no enclosure: never
        // an unwinding error, which WebAssembly can't recover from)
        let v = crate::err::soft(|| subs(e, &at));
        finite(&v) && crate::domain::certified_nonzero(&v)
    })
}

fn finite(e: &Expr) -> bool {
    !e.is_infinite() && !e.is_const(Const::Undefined) && e.children().iter().all(finite)
}

// ------------------------------------------------------------------ exponential normal form

/// The functions rewritten: (hyperbolic, numerator, denominator), each part
/// 's', 'c' or '1'.
fn parts(f: &Fun) -> Option<(bool, char, char)> {
    Some(match f {
        Fun::Sin => (false, 's', '1'),
        Fun::Cos => (false, 'c', '1'),
        Fun::Tan => (false, 's', 'c'),
        Fun::Cot => (false, 'c', 's'),
        Fun::Sec => (false, '1', 'c'),
        Fun::Csc => (false, '1', 's'),
        Fun::Sinh => (true, 's', '1'),
        Fun::Cosh => (true, 'c', '1'),
        Fun::Tanh => (true, 's', 'c'),
        Fun::Coth => (true, 'c', 's'),
        Fun::Sech => (true, '1', 'c'),
        Fun::Csch => (true, '1', 's'),
        _ => return None,
    })
}

/// The exponent of an exponential: the sum of c*t over `terms`, for atoms t,
/// plus `turn`*pi*i.
struct Exponent {
    terms: Vec<(Expr, Q)>,
    turn: Q,
}

/// u (times i if `turned`) as an exponent. Real and imaginary multiples of an
/// atom t are kept apart, as multiples of t and of i*t. None for an inexact
/// coefficient.
fn exponent(u: &Expr, turned: bool) -> Option<Exponent> {
    let u = crate::expand::expand(u);
    let ts = match &u.kind {
        Kind::Add(v) => v.clone(),
        _ => vec![u.clone()],
    };
    let mut r = Exponent { terms: vec![], turn: Q::zero() };
    for t in ts {
        let (k, t) = split_coeff(&t);
        let Num::Exact(re, im) = k else { return None };
        let (re, im) = if turned { (-im, re) } else { (re, im) };
        if !re.is_zero() {
            r.terms.push((t.clone(), re));
        }
        if !im.is_zero() {
            if t.is_const(Const::Pi) {
                r.turn += im;
            } else {
                r.terms.push((mul2(&i(), &t), im));
            }
        }
    }
    Some(r)
}

/// A kernel to rewrite: its argument and whether its exponential is e^(i*u).
fn kernel(e: &Expr) -> Option<(&Expr, bool)> {
    match &e.kind {
        Kind::Fun(f, a) if a.len() == 1 => {
            let (hyper, _, _) = parts(f)?;
            // a constant such as sin(pi/7) stays as it is
            if !hyper && split_coeff(&a[0]).1.is_const(Const::Pi) {
                return None;
            }
            Some((&a[0], !hyper))
        }
        Kind::Pow(b, x) if b.is_const(Const::E) => Some((x, false)),
        _ => None,
    }
}

/// The most opaque kernels compared pairwise.
const MAX_KERNELS: usize = 12;

/// e with the kernels the normal form does not enter (a logarithm, a square
/// root, ...) made one where they are the same function of arguments proved
/// equal: log(sin(2*x)) and log(2*sin(x)*cos(x)). A replaced kernel equals
/// the other wherever both are defined, so a zero found this way is proved.
fn merge_kernels(e: &Expr) -> Expr {
    fn collect(e: &Expr, out: &mut Vec<Expr>) {
        let opaque = kernel(e).is_none()
            && match &e.kind {
                Kind::Fun(..) => true,
                Kind::Pow(_, x) => x.as_i64().is_none(),
                _ => false,
            };
        if opaque && has_trig(e) && !out.contains(e) {
            out.push(e.clone());
        }
        e.children().iter().for_each(|c| collect(c, out));
    }
    let mut ks = vec![];
    collect(e, &mut ks);
    if ks.len() < 2 || ks.len() > MAX_KERNELS {
        return e.clone();
    }
    let same = |a: &Expr, b: &Expr| a == b || exponential_form(&sub(a, b)) == Zero::Proved;
    let mut rules: Vec<(Expr, Expr)> = vec![];
    for (j, b) in ks.iter().enumerate() {
        let first = ks[..j].iter().find_map(|a| match (&a.kind, &b.kind) {
            (Kind::Fun(f, u), Kind::Fun(g, v)) => {
                (f == g && u.len() == v.len() && u.iter().zip(v).all(|(u, v)| same(u, v))).then(|| a.clone())
            }
            // v = c*u with c > 0: v^p = c^p u^p on every branch, as the
            // engine itself takes 2 out of sqrt(2*u)
            (Kind::Pow(u, p), Kind::Pow(v, q)) if p == q => positive_ratio(v, u).map(|c| {
                // (2^(-1/2), not sqrt(1/2), which stays apart from sqrt(2))
                mul(vec![pow(&big(c.numer().clone()), p), pow(&big(c.denom().clone()), &neg(p)), a.clone()])
            }),
            _ => None,
        });
        if let Some(a) = first {
            rules.push((b.clone(), a));
        }
    }
    if rules.is_empty() {
        return e.clone();
    }
    crate::err::soft(|| subs(e, &rules))
}

fn has_trig(e: &Expr) -> bool {
    matches!(&e.kind, Kind::Fun(f, _) if parts(f).is_some()) || e.children().iter().any(has_trig)
}

struct Form {
    /// atom, common denominator of its multiples, its variable
    atoms: Vec<(Expr, BigInt, Expr)>,
    trig: bool,
}

impl Form {
    /// Only sums, products and integer powers are entered: any other function
    /// or power (a square root, say) is one opaque kernel, so no branch is
    /// crossed.
    fn collect(&mut self, e: &Expr) -> Option<()> {
        sagebrush_interrupt::check();
        if let Some((u, turned)) = kernel(e) {
            self.trig |= matches!(e.kind, Kind::Fun(..));
            for (t, c) in exponent(u, turned)?.terms {
                match self.atoms.iter_mut().find(|(a, _, _)| *a == t) {
                    Some((_, d, _)) => *d = d.lcm(c.denom()),
                    None => self.atoms.push((t, c.denom().clone(), zero())),
                }
            }
            return Some(());
        }
        match &e.kind {
            Kind::Add(v) | Kind::Mul(v) => v.iter().try_for_each(|t| self.collect(t)),
            Kind::Pow(b, x) if x.as_i64().is_some() => self.collect(b),
            _ => Some(()),
        }
    }

    /// e^(sign * u) in the variables.
    fn exponential(&self, u: &Exponent, negative: bool) -> Option<Expr> {
        let mut fs = vec![];
        for (t, c) in &u.terms {
            let (_, d, z) = self.atoms.iter().find(|(a, _, _)| a == t)?;
            let n = (c * Q::from_integer(d.clone())).to_integer();
            fs.push(pow(z, &big(if negative { -n } else { n })));
        }
        if !u.turn.is_zero() {
            // (the constant of the positive angle: the engine leaves
            // cos(-pi/7) and cos(pi/7) as two constants)
            let a = mul2(&qnum(u.turn.abs()), &pi());
            let s = mul2(&i(), &sin(&a));
            fs.push(if negative != u.turn.is_negative() { sub(&cos(&a), &s) } else { add2(&cos(&a), &s) });
        }
        Some(mul(fs))
    }

    /// e in the variables.
    fn rewrite(&self, e: &Expr) -> Option<Expr> {
        if let Some((u, turned)) = kernel(e) {
            let x = exponent(u, turned)?;
            let p = self.exponential(&x, false)?;
            let Kind::Fun(f, _) = &e.kind else { return Some(p) };
            let q = self.exponential(&x, true)?;
            let (hyper, n, d) = parts(f)?;
            let part = |k: char| match k {
                's' => div(&sub(&p, &q), &if hyper { int(2) } else { mul2(&int(2), &i()) }),
                'c' => div(&add2(&p, &q), &int(2)),
                _ => one(),
            };
            return Some(div(&part(n), &part(d)));
        }
        Some(match &e.kind {
            Kind::Add(v) => add(v.iter().map(|t| self.rewrite(t)).collect::<Option<_>>()?),
            Kind::Mul(v) => mul(v.iter().map(|t| self.rewrite(t)).collect::<Option<_>>()?),
            Kind::Pow(b, x) if x.as_i64().is_some() => pow(&self.rewrite(b)?, x),
            _ => e.clone(),
        })
    }
}

/// Each expression as an expanded (numerator, denominator) in one set of
/// variables, the denominators proved not to vanish identically (0/0 is not
/// zero). None if there is nothing to rewrite, or past the budget.
fn normal_forms(es: &[&Expr]) -> Option<(Form, Vec<(Expr, Expr)>)> {
    let mut form = Form { atoms: vec![], trig: false };
    es.iter().try_for_each(|e| form.collect(e))?;
    if !form.trig {
        return None;
    }
    let mut taken: Vec<String> = es.iter().flat_map(|e| free_symbols(e)).collect();
    for a in &mut form.atoms {
        let z = fresh("z", &taken);
        a.2 = sym(&z);
        taken.push(z);
    }
    let mut out = vec![];
    for e in es {
        // (soft: a part that vanishes may stand under a negative power)
        let r = crate::err::soft(|| form.rewrite(e))?;
        if !finite(&r) {
            return None;
        }
        let (n, d) = crate::simplify::together(&r);
        if cost(&n)?.1.checked_add(cost(&d)?.1)? > MAX_WORK {
            return None;
        }
        let d = crate::expand::expand(&d);
        if !nonzero_polynomial(&d, &form) {
            return None;
        }
        out.push((crate::expand::expand(&n), d));
    }
    Some((form, out))
}

fn exponential_form(e: &Expr) -> Zero {
    match normal_forms(&[e]) {
        Some((_, v)) if v[0].0.is_zero() => Zero::Proved,
        Some((form, v)) if nonzero_polynomial(&v[0].0, &form) => Zero::Nonzero,
        _ => Zero::Unknown,
    }
}

/// The positive rational c with a = c*b, if that is proved.
fn positive_ratio(a: &Expr, b: &Expr) -> Option<Q> {
    if a == b {
        return Some(Q::one());
    }
    let (_, v) = normal_forms(&[a, b])?;
    let (l, r) = (mul2(&v[0].0, &v[1].1), mul2(&v[1].0, &v[0].1));
    if cost(&l)?.1.checked_add(cost(&r)?.1)? > MAX_WORK {
        return None;
    }
    let (l, r) = (crate::expand::expand(&l), crate::expand::expand(&r));
    let first = |e: &Expr| match &e.kind {
        Kind::Add(v) => split_coeff(&v[0]).0,
        _ => split_coeff(e).0,
    };
    let (Num::Exact(p, p1), Num::Exact(q, q1)) = (first(&l), first(&r)) else { return None };
    if q.is_zero() && q1.is_zero() {
        return None;
    }
    // (a common factor i in both is fine: the ratio must be real)
    let c = if q.is_zero() { p1 / q1 } else { p / q };
    (c.is_positive() && sub(&l, &crate::expand::expand(&mul2(&qnum(c.clone()), &r))).is_zero()).then_some(c)
}

/// Whether the expanded e (a numerator or denominator) is proved not to be
/// the zero function: one term, a
/// product of powers that vanish nowhere identically, or a polynomial with
/// exact coefficients in independent variables.
fn nonzero_polynomial(e: &Expr, form: &Form) -> bool {
    let ts = match &e.kind {
        Kind::Add(v) => v.clone(),
        _ => vec![e.clone()],
    };
    let factors = |t: &Expr| match &split_coeff(t).1.kind {
        Kind::Mul(v) => v.clone(),
        _ => vec![split_coeff(t).1],
    };
    let power = |f: &Expr| {
        let (b, x) = base_exp(f);
        f.is_one() || (b.as_sym().is_some() && x.as_int().is_some_and(|x| x.is_positive()))
    };
    if e.is_zero() || !ts.iter().all(|t| matches!(split_coeff(t).0, Num::Exact(..))) {
        return false;
    }
    if let [t] = ts.as_slice() {
        return factors(t).iter().all(|f| power(f) || crate::domain::certified_nonzero(f));
    }
    // z = e^(t/D) for different monomials t in the symbols (and i*t apart
    // from t): these t are linearly independent over Q modulo constants, so
    // the z and the symbols satisfy no polynomial relation. Atoms such as
    // sin(x)^2 and cos(x)^2, whose sum is 1, are not of this kind.
    let monomial = |t: &Expr| !free_symbols(t).is_empty() && factors(t).iter().all(|f| base_exp(f).0.as_sym().is_some() && int_exponent(&base_exp(f).1).is_some());
    form.atoms.iter().all(|(t, _, _)| monomial(t)) && ts.iter().all(|t| factors(t).iter().all(power))
}

/// (terms, products of terms formed) of expanding e, from above and before
/// like terms are collected across products; None past the machine range.
fn cost(e: &Expr) -> Option<(u64, u64)> {
    match &e.kind {
        Kind::Add(v) => v.iter().try_fold((0u64, 0u64), |(n, w), t| {
            let (tn, tw) = cost(t)?;
            Some((n.checked_add(tn)?, w.checked_add(tw)?))
        }),
        Kind::Mul(v) => v.iter().try_fold((1u64, 0u64), |(n, w), t| {
            let (tn, tw) = cost(t)?;
            let n = n.checked_mul(tn)?;
            Some((n, w.checked_add(tw)?.checked_add(n)?))
        }),
        Kind::Pow(b, x) => match x.as_int() {
            Some(n) if n.is_positive() => {
                let (k, w) = cost(b)?;
                if k <= 1 {
                    return Some((1, w));
                }
                // like terms are collected as the power is built, n times:
                // the compositions of n into k parts, C(n + k - 1, k - 1)
                let n = n.to_u64()?;
                let mut c = BigInt::one();
                for j in 1..k {
                    c = c * BigInt::from(n.checked_add(j)?) / BigInt::from(j);
                    if c > BigInt::from(MAX_WORK) {
                        return None;
                    }
                }
                let c = c.to_u64()?;
                Some((c, w.checked_add(n.checked_mul(k)?.checked_mul(c)?)?))
            }
            _ => Some((1, 1)),
        },
        _ => Some((1, 1)),
    }
}
