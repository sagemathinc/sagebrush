//! A three-valued zero test: proved zero, proved not identically zero, or
//! unknown. Unknown is never reported as zero.
//!
//! Zero is proved by exact normal forms only: an exponential normal form for
//! trigonometric and hyperbolic expressions, and `simplify_full` where the
//! expression is proved to be defined.
//! Every sin, cos, ... of u is written with e^(i*u) (e^u for the hyperbolic
//! ones and for e^u itself). The terms of all the arguments are rational
//! multiples of a few atoms t, so each exponential is a product of integer
//! powers of the variables z = e^(t/D). sin(n*x) is two terms whatever n is,
//! and the multiple-angle and addition formulas, sin^2 + cos^2 = 1 and
//! cosh^2 - sinh^2 = 1 become identities of rational functions of the z.
//!
//! Only exact numbers are taken: a rounded coefficient can absorb a term. An
//! expression that is defined nowhere (0/0 in disguise) is not zero: every
//! denominator, and every argument of a function that is not entered, must be
//! proved harmless where it stands. A denominator is not the zero function
//! when its normal form is a nonzero polynomial in independent variables, or
//! when it is analytic on a connected domain and a certified enclosure of its
//! value at one point excludes 0.
//!
//! Nonzero means not the zero function: the normal form is a nonzero
//! polynomial in independent variables or, for a constant, a certified
//! enclosure excludes 0. sin(x) is "nonzero" here.

use crate::definite::q_from_f64;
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

/// The work of one test, all its parts together: products of terms formed (an
/// estimate made before each expansion) and nodes and atoms looked at; past
/// it the test answers unknown. A count, not a time: the same input always
/// gives the same answer.
const MAX_WORK: u64 = 200_000;

/// The largest power of a sum of exponentials entered: (z + 1/z)^n takes at
/// least 2 n (n + 1) products, past MAX_WORK for any larger n.
const MAX_POWER: u64 = 315;

/// What is left of MAX_WORK.
struct Work(std::cell::Cell<u64>);

impl Work {
    fn new() -> Work {
        Work(std::cell::Cell::new(MAX_WORK))
    }

    fn spend(&self, n: u64) -> Option<()> {
        let left = self.0.get().checked_sub(n);
        self.0.set(left.unwrap_or(0));
        left.map(|_| ())
    }

    /// e expanded, its cost paid first.
    fn expand(&self, e: &Expr) -> Option<Expr> {
        self.spend(cost(e)?.1)?;
        Some(crate::expand::expand(e))
    }
}

/// Nested radicals of a constant enclosed: the enclosure's cost doubles with
/// each level.
const MAX_DEPTH: usize = 12;

pub fn zero_test(e: &Expr) -> Zero {
    if e.is_zero() {
        return Zero::Proved;
    }
    if !exact(e) {
        return Zero::Unknown;
    }
    if free_symbols(e).is_empty() && nonzero_constant(e) {
        return Zero::Nonzero;
    }
    let w = Work::new();
    // (simplify_full takes 0/0 in disguise for 0, or raises an error on it: only for what is proved to be defined)
    let Some(r) = by_normal_form(e, &w) else { return Zero::Unknown };
    if r == Zero::Unknown && crate::simplify::simplify_full(e).is_zero() {
        return Zero::Proved;
    }
    r
}

/// Whether e is taken for identically zero: proved zero, or made 0 by
/// `simplify_full` and not proved to be defined nowhere. A 0 made of doubles
/// is confirmed with the decimals they were written as, so that no term is
/// absorbed (1e20 + 1); there is nothing to confirm it with when one of them
/// is the rounded result of a computation (3.3^2). That check only takes a 0
/// away. What proves a zero is the binary value of each double: 0.3*x is not
/// 3*(0.1*x).
pub fn is_zero(e: &Expr) -> bool {
    if e.is_zero() || exact(e) {
        return is_zero_as_it_is(e);
    }
    if crate::simplify::simplify_full(e).is_zero() {
        return exactly(e, decimal).is_none_or(|d| is_zero_as_it_is(&d));
    }
    // (not simplify_full: it can take a thousand times longer with exact numbers)
    let proved = |x: Expr| x.is_zero() || has_kernel(&x) && by_normal_form(&x, &Work::new()) == Some(Zero::Proved);
    exactly(e, |x| Some(q_from_f64(x))).is_some_and(proved)
}

fn is_zero_as_it_is(e: &Expr) -> bool {
    if e.is_zero() {
        return true;
    }
    let w = Work::new();
    let kernels = has_kernel(e);
    let undefined = || exact(e) && divides_by_zero(e, &w);
    if kernels && undefined() {
        return false;
    }
    if crate::simplify::simplify_full(e).is_zero() {
        return kernels || !undefined();
    }
    kernels && exact(e) && by_normal_form(e, &Work::new()) == Some(Zero::Proved)
}

/// Whether something inverted in e, or the argument of a logarithm in it, is
/// proved to be zero: e is defined nowhere.
fn divides_by_zero(e: &Expr, w: &Work) -> bool {
    let zero = |b: &Expr| b.is_zero() || !matches!(b.kind, Kind::Num(_) | Kind::Const(_) | Kind::Sym(_)) && by_normal_form(b, w) == Some(Zero::Proved);
    e.children().iter().any(|c| divides_by_zero(c, w))
        || match &e.kind {
            Kind::Pow(b, x) => x.as_rat().is_some_and(|x| x.is_negative()) && zero(b),
            Kind::Fun(Fun::Log, a) => zero(&a[0]),
            _ => false,
        }
}

/// The number of digits every decimal keeps when it is read as a double.
const DIGITS: usize = 15;

/// The decimal x was written as: the shortest that rounds to x. None when it
/// takes more than DIGITS digits, as most results of a computation do.
fn decimal(x: f64) -> Option<Q> {
    let s = format!("{x:e}");
    let (m, e) = s.split_once('e')?;
    let (whole, part) = m.split_once('.').unwrap_or((m, ""));
    if whole.trim_start_matches('-').len() + part.len() > DIGITS {
        return None;
    }
    let digits: i64 = format!("{whole}{part}").parse().ok()?;
    let e = e.parse::<i64>().ok()? - part.len() as i64;
    let ten = num_traits::pow(BigInt::from(10), e.unsigned_abs() as usize);
    Some(if e < 0 { Q::new(digits.into(), ten) } else { Q::from_integer(BigInt::from(digits) * ten) })
}

/// e with each double replaced by the exact number `read` makes of it, but
/// for a large exponent, which would be a power to expand; None when e has no
/// doubles, or a number that is neither one nor exact.
fn exactly(e: &Expr, read: fn(f64) -> Option<Q>) -> Option<Expr> {
    fn build(e: &Expr, read: fn(f64) -> Option<Q>, found: &mut bool) -> Option<Expr> {
        let mut each = |v: &[Expr]| v.iter().map(|t| build(t, read, found)).collect::<Option<Vec<_>>>();
        Some(match &e.kind {
            Kind::Num(Num::Exact(..)) => e.clone(),
            Kind::Num(Num::Float(re, im, _)) if re.is_finite() && im.is_finite() => {
                *found = true;
                num(Num::Exact(read(*re)?, read(*im)?))
            }
            Kind::Num(_) => return None,
            Kind::Add(v) => add(each(v)?),
            Kind::Mul(v) => mul(each(v)?),
            Kind::Pow(b, x) => {
                let large = matches!(&x.kind, Kind::Num(Num::Float(re, im, _)) if re.abs().max(im.abs()) > MAX_POWER as f64);
                pow(&build(b, read, found)?, &if large { x.clone() } else { build(x, read, found)? })
            }
            Kind::Fun(f, a) => fun(f.clone(), each(a)?),
            _ => e.clone(),
        })
    }
    if exact(e) {
        return None;
    }
    let mut found = false;
    let x = crate::err::soft(|| build(e, read, &mut found))?;
    found.then_some(x)
}

/// Whether e is zero, for e proved to be defined; None if that is not proved.
fn by_normal_form(e: &Expr, w: &Work) -> Option<Zero> {
    let (form, n, _) = normal_form(e, w)?;
    if n.is_zero() {
        return Some(Zero::Proved);
    }
    if form.nonzero(&n) {
        return Some(Zero::Nonzero);
    }
    // (e is defined, and a merged kernel equals the one it replaces)
    let m = if form.opaque.len() < 2 { return Some(Zero::Unknown) } else { merge_kernels(e, w) };
    let zero = m != *e && (m.is_zero() || normal_form(&m, w).is_some_and(|(_, n, _)| n.is_zero()));
    Some(if zero { Zero::Proved } else { Zero::Unknown })
}

/// Finite, with exact numbers only.
fn exact(e: &Expr) -> bool {
    match &e.kind {
        Kind::Num(n) => matches!(n, Num::Exact(..)),
        Kind::Const(Const::Undefined) => false,
        _ => !e.is_infinite() && e.children().iter().all(exact),
    }
}

fn depth(e: &Expr) -> usize {
    1 + e.children().iter().map(depth).max().unwrap_or(0)
}

fn nonzero_constant(e: &Expr) -> bool {
    match &e.kind {
        Kind::Num(n) => matches!(n, Num::Exact(..)) && !e.is_zero(),
        _ => depth(e) <= MAX_DEPTH && crate::domain::certified_nonzero(e),
    }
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
fn exponent(u: &Expr, turned: bool, w: &Work) -> Option<Exponent> {
    let u = w.expand(u)?;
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
fn merge_kernels(e: &Expr, w: &Work) -> Expr {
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
    let same = |a: &Expr, b: &Expr| a == b || normal_form(&sub(a, b), w).is_some_and(|(_, n, _)| n.is_zero());
    let mut rules: Vec<(Expr, Expr)> = vec![];
    for (j, b) in ks.iter().enumerate() {
        let first = ks[..j].iter().find_map(|a| match (&a.kind, &b.kind) {
            (Kind::Fun(f, u), Kind::Fun(g, v)) => {
                (f == g && u.len() == v.len() && u.iter().zip(v).all(|(u, v)| same(u, v))).then(|| a.clone())
            }
            // v = c*u with c > 0: v^p = c^p u^p on every branch, as the
            // engine itself takes 2 out of sqrt(2*u)
            (Kind::Pow(u, p), Kind::Pow(v, q)) if p == q => positive_ratio(v, u, w).and_then(|c| {
                // (c^p takes out the integer part of p: paid by its bits)
                w.spend((c.numer().bits() + c.denom().bits()).checked_mul(largest(p)?)?)?;
                // (2^(-1/2), not sqrt(1/2), which stays apart from sqrt(2))
                Some(mul(vec![pow(&big(c.numer().clone()), p), pow(&big(c.denom().clone()), &neg(p)), a.clone()]))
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

/// A bound for the numbers in p, or None when it is large.
fn largest(p: &Expr) -> Option<u64> {
    match &p.kind {
        Kind::Num(Num::Exact(a, b)) => a.abs().ceil().to_integer().max(b.abs().ceil().to_integer()).to_u64(),
        _ => p.children().iter().try_fold(1, |m: u64, c| Some(m.max(largest(c)?))),
    }
}

fn has_trig(e: &Expr) -> bool {
    matches!(&e.kind, Kind::Fun(f, _) if parts(f).is_some()) || e.children().iter().any(has_trig)
}

struct Form {
    /// atom, common denominator of its multiples, its variable
    atoms: Vec<(Expr, BigInt, Expr)>,
    /// the arguments of the kernels entered
    entered: Vec<Expr>,
    /// the kernels not entered
    opaque: Vec<Expr>,
}

impl Form {
    /// Only sums, products and integer powers are entered: any other function
    /// or power (a square root, say) is one opaque kernel, so no branch is
    /// crossed.
    fn collect(&mut self, e: &Expr, w: &Work) -> Option<()> {
        sagebrush_interrupt::check();
        w.spend(1)?;
        if let Some((u, turned)) = kernel(e) {
            for (t, c) in exponent(u, turned, w)?.terms {
                w.spend(self.atoms.len() as u64)?;
                match self.atoms.iter_mut().find(|(a, _, _)| *a == t) {
                    Some((_, d, _)) => *d = d.lcm(c.denom()),
                    None => self.atoms.push((t, c.denom().clone(), zero())),
                }
            }
            if !self.entered.contains(u) {
                self.entered.push(u.clone());
            }
            return Some(());
        }
        match &e.kind {
            Kind::Add(v) | Kind::Mul(v) => v.iter().try_for_each(|t| self.collect(t, w)),
            Kind::Pow(b, x) if x.as_int().is_some() => {
                if has_kernel(b) && x.as_int()?.abs() > BigInt::from(MAX_POWER) {
                    return None;
                }
                self.collect(b, w)
            }
            Kind::Fun(..) | Kind::Pow(..) => {
                if !self.opaque.contains(e) {
                    self.opaque.push(e.clone());
                }
                Some(())
            }
            Kind::Num(_) | Kind::Const(_) | Kind::Sym(_) => Some(()),
            _ => None,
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
    fn rewrite(&self, e: &Expr, w: &Work) -> Option<Expr> {
        if let Some((u, turned)) = kernel(e) {
            let x = exponent(u, turned, w)?;
            let p = self.exponential(&x, false)?;
            let Kind::Fun(f, _) = &e.kind else { return Some(p) };
            let q = self.exponential(&x, true)?;
            let (hyper, n, d) = parts(f)?;
            let part = |k: char| match k {
                's' => div(&sub(&p, &q), &if hyper { int(2) } else { mul2(&int(2), &i()) }),
                'c' => div(&add2(&p, &q), &int(2)),
                _ => one(),
            };
            let pole = match d {
                's' => Some(if hyper { Fun::Sinh } else { Fun::Sin }),
                'c' => Some(if hyper { Fun::Cosh } else { Fun::Cos }),
                _ => None,
            };
            let (n, d) = (part(n), part(d));
            if let Some(f) = pole {
                self.invertible(&d, || fun(f, vec![u.clone()]), w)?;
            }
            return Some(div(&n, &d));
        }
        Some(match &e.kind {
            Kind::Add(v) => add(v.iter().map(|t| self.rewrite(t, w)).collect::<Option<_>>()?),
            Kind::Mul(v) => mul(v.iter().map(|t| self.rewrite(t, w)).collect::<Option<_>>()?),
            Kind::Pow(b, x) if x.as_int().is_some() => {
                let r = self.rewrite(b, w)?;
                if x.as_int()?.is_negative() {
                    self.invertible(&r, || b.clone(), w)?;
                }
                pow(&r, x)
            }
            _ => e.clone(),
        })
    }

    /// Whether r, in the variables, is proved not to be the zero function;
    /// `plain` is the same as it was written. Asked before r is inverted, so
    /// what r itself divides by has been asked already.
    fn invertible(&self, r: &Expr, plain: impl FnOnce() -> Expr, w: &Work) -> Option<()> {
        if r.is_zero() || !exact(r) {
            return None;
        }
        let n = w.expand(&crate::simplify::together(r).0)?;
        (!n.is_zero() && (self.nonzero(&n) || nonzero_at_a_point(&plain(), w))).then_some(())
    }

    /// Whether the expression, rewritten, is proved to be defined, but for
    /// isolated points: the arguments of the kernels entered are defined, and
    /// the kernels not entered are away from their singularities. (What is
    /// inverted was proved not to be the zero function by `rewrite`.)
    fn defined(&self, w: &Work) -> Option<()> {
        for u in &self.entered {
            normal_form(u, w)?;
        }
        for k in &self.opaque {
            let nonzero = |u: &Expr| if free_symbols(u).is_empty() { nonzero_constant(u) } else { varies(u, w) };
            let ok = match &k.kind {
                // u^p is defined where u is not 0, and so is log(u)
                Kind::Pow(u, p) => nonzero(u) && normal_form(p, w).is_some(),
                Kind::Fun(Fun::Log, a) => nonzero(&a[0]),
                Kind::Fun(f, a) => match (f, a.as_slice()) {
                    _ if finite(f) => normal_form(&a[0], w).is_some(),
                    // an unknown function is defined where its argument is;
                    // with more arguments the name may stand for an operator
                    // with a variable of its own, such as a held sum
                    (Fun::User(_) | Fun::Deriv(..), [u]) => normal_form(u, w).is_some(),
                    (Fun::User(_) | Fun::Deriv(..), a) => a.iter().enumerate().all(|(i, u)| u.as_sym().is_some() && !a[..i].contains(u)),
                    _ if free_symbols(k).is_empty() => finite_constant(k),
                    (f, [u]) => isolated(f) && varies(u, w),
                    _ => false,
                },
                _ => false,
            };
            if !ok {
                return None;
            }
        }
        Some(())
    }

    /// Whether the atoms are independent: z = e^(t/D) for different monomials
    /// t in the symbols (and i*t apart from t), which are linearly independent
    /// over Q modulo constants, so that the z and the symbols satisfy no
    /// polynomial relation. Atoms such as sin(x)^2 and cos(x)^2, whose sum is
    /// 1, are not of this kind.
    fn independent(&self) -> bool {
        self.atoms.iter().all(|(t, _, _)| {
            !free_symbols(t).is_empty() && factors(t).iter().all(|f| base_exp(f).0.as_sym().is_some() && base_exp(f).1.as_int().is_some())
        })
    }

    /// Whether the expanded e is a nonzero polynomial with exact coefficients
    /// in independent variables, and nothing else.
    fn polynomial(&self, e: &Expr) -> bool {
        !e.is_zero()
            && terms(e).iter().all(|t| matches!(split_coeff(t).0, Num::Exact(..)) && factors(t).iter().all(variable_power))
            && (self.independent() || e.is_num())
    }

    /// Whether the expanded e, of an expression proved to be defined, is
    /// proved not to be the zero function.
    fn nonzero(&self, e: &Expr) -> bool {
        if self.polynomial(e) {
            return true;
        }
        // one term: a product of factors none of which is zero (the root of
        // something `defined` proved not zero, or the logarithm of a varying
        // argument)
        let ts = terms(e);
        let [t] = ts.as_slice() else { return false };
        !e.is_zero()
            && matches!(split_coeff(t).0, Num::Exact(..))
            && factors(t).iter().all(|f| {
                let (b, x) = base_exp(f);
                let root = x.as_rat().is_some_and(|x| !x.is_integer()) && self.opaque.iter().any(|k| base_exp(k).0 == b && base_exp(k).1.as_int().is_none());
                let log = matches!(b.kind, Kind::Fun(Fun::Log, _)) && self.opaque.contains(&b) && !free_symbols(&b).is_empty() && x.as_int().is_some();
                // (a root of unity, from a multiple of pi, for one)
                let number = b.is_num() && !b.is_zero() && x.as_rat().is_some();
                variable_power(f) || root || log || number || free_symbols(f).is_empty() && nonzero_constant(f)
            })
    }
}

/// The points tried for a denominator.
const POINTS: i64 = 3;

/// Whether e is proved not to be the zero function by its value at one point:
/// e is analytic, but for poles, on a connected domain (`analytic`), where a
/// function that is zero on any open set is zero everywhere, and a certified
/// enclosure of its value at a rational point excludes 0.
fn nonzero_at_a_point(e: &Expr, w: &Work) -> bool {
    let vars = free_symbols(e);
    let size = crate::simplify::size(e) as u64;
    if vars.is_empty() {
        return w.spend(size).is_some() && nonzero_constant(e);
    }
    if !analytic(e) || depth(e) > MAX_DEPTH {
        return false;
    }
    (0..POINTS).any(|k| {
        let at: Vec<(Expr, Expr)> = vars.iter().zip(0..).map(|(v, j): (_, i64)| (sym(v), rat(3 + 2 * k + 4 * j, 7 + 5 * k + 2 * j))).collect();
        w.spend(size).is_some() && exact(&crate::err::soft(|| subs(e, &at))) && nonzero_constant(&crate::err::soft(|| subs(e, &at)))
    })
}

/// Whether e is analytic, but for poles, where every symbol is off the
/// negative real axis and 0, a connected domain that holds the positive
/// numbers. Of the functions with branches only a rational power and the
/// logarithm of a symbol are taken: sqrt(x^2) - x is 0 on a half plane only.
fn analytic(e: &Expr) -> bool {
    match &e.kind {
        Kind::Num(Num::Exact(..)) | Kind::Const(Const::Pi | Const::E | Const::EulerGamma) | Kind::Sym(_) => true,
        Kind::Add(v) | Kind::Mul(v) => v.iter().all(analytic),
        _ if free_symbols(e).is_empty() => finite_constant(e),
        Kind::Pow(b, x) if b.is_const(Const::E) => analytic(x),
        Kind::Pow(b, x) => x.as_rat().is_some_and(|x| x.is_integer() || b.as_sym().is_some()) && analytic(b),
        Kind::Fun(Fun::Log, a) => a[0].as_sym().is_some(),
        Kind::Fun(f, a) => a.len() == 1 && parts(f).is_some() && analytic(&a[0]),
        _ => false,
    }
}

/// Functions of one argument with a value at every complex number.
fn finite(f: &Fun) -> bool {
    use Fun::*;
    matches!(f, Sin | Cos | Sinh | Cosh | Erf | Erfc | Erfi | Abs | Conjugate | RealPart | ImagPart)
}

/// Functions of one argument with a value but for isolated points, their
/// poles and branch points: defined where a varying argument moves on.
fn isolated(f: &Fun) -> bool {
    use Fun::*;
    matches!(
        f,
        Asin | Acos | Atan | Acot | Asec | Acsc | Asinh | Acosh | Atanh | Acoth | Asech | Acsch | Arg | Gamma | Factorial | LogGamma | Psi | Zeta | ExpIntegralE1 | Ei | Dilog | LambertW | EllipticKc | EllipticEc
    )
}

/// Whether a function of constants is proved to have a value: enclosed, or
/// of the gamma family at a positive number. (arctanh(1), Ei(0) and the like
/// are kept as they are, not refused, so being there proves nothing.)
fn finite_constant(k: &Expr) -> bool {
    if depth(k) > MAX_DEPTH {
        return false;
    }
    let bounds = |e: &Expr| if crate::domain::real_const(e) { crate::interval::encl(e).filter(|i| i.0.is_finite() && i.1.is_finite()) } else { None };
    match &k.kind {
        Kind::Fun(Fun::Gamma | Fun::Factorial | Fun::LogGamma | Fun::Psi, a) if a.len() == 1 => bounds(&a[0]).is_some_and(|i| i.0 > 0.0),
        _ => bounds(k).is_some(),
    }
}

fn terms(e: &Expr) -> Vec<Expr> {
    match &e.kind {
        Kind::Add(v) => v.clone(),
        _ => vec![e.clone()],
    }
}

/// The factors of a term, without its coefficient.
fn factors(t: &Expr) -> Vec<Expr> {
    let t = split_coeff(t).1;
    match &t.kind {
        Kind::Mul(v) => v.clone(),
        _ => vec![t],
    }
}

/// 1, or a positive integer power of a symbol.
fn variable_power(f: &Expr) -> bool {
    let (b, x) = base_exp(f);
    f.is_one() || b.as_sym().is_some() && x.as_int().is_some_and(|x| x.is_positive())
}

fn has_kernel(e: &Expr) -> bool {
    kernel(e).is_some() || e.children().iter().any(has_kernel)
}

/// Whether u is proved to be defined and not to be a constant function: a
/// symbol, a root or the logarithm of something that varies, or a quotient of
/// polynomials in independent variables. No sum or product with a root in it
/// is taken: sqrt(x)*sqrt(1/x) does not vary.
fn varies(u: &Expr, w: &Work) -> bool {
    match &u.kind {
        Kind::Sym(_) => return true,
        Kind::Fun(Fun::Log, a) => return varies(&a[0], w),
        Kind::Pow(b, x) if x.as_int().is_none() && x.as_rat().is_some() => return varies(b, w),
        _ => {}
    }
    let Some((form, n, d)) = normal_form(u, w) else { return false };
    if !form.opaque.is_empty() || !form.polynomial(&d) || !(n.is_zero() || form.polynomial(&n)) {
        return false;
    }
    // u = c would make n = c*d, term by term
    let c = div(&num(first_coefficient(&n)), &num(first_coefficient(&d)));
    w.expand(&sub(&n, &mul2(&c, &d))).is_some_and(|r| form.polynomial(&r))
}

fn first_coefficient(e: &Expr) -> Num {
    match &e.kind {
        Kind::Add(v) => split_coeff(&v[0]).0,
        _ => split_coeff(e).0,
    }
}

/// Each expression as an expanded (numerator, denominator) in one set of
/// variables, all proved to be defined and the denominators not to vanish
/// identically. None if that is not proved, or past the work.
fn normal_forms(es: &[&Expr], w: &Work) -> Option<(Form, Vec<(Expr, Expr)>)> {
    let mut form = Form { atoms: vec![], entered: vec![], opaque: vec![] };
    es.iter().try_for_each(|e| form.collect(e, w))?;
    // (over a common denominator each term may meet each atom)
    let size: u64 = es.iter().map(|e| crate::simplify::size(e) as u64).sum();
    w.spend(size.checked_mul(form.atoms.len() as u64)?)?;
    let mut taken: Vec<String> = es.iter().flat_map(|e| free_symbols(e)).collect();
    for a in &mut form.atoms {
        let z = fresh("z", &taken);
        a.2 = sym(&z);
        taken.push(z);
    }
    let mut out = vec![];
    for e in es {
        let r = crate::err::soft(|| form.rewrite(e, w))?;
        if !exact(&r) {
            return None;
        }
        // (the denominator is a product of powers of what was inverted, or of a numerator or a denominator of it, and
        // of roots `defined` proves not zero: not the zero function)
        let (n, d) = crate::simplify::together(&r);
        let d = w.expand(&d)?;
        if d.is_zero() {
            return None;
        }
        out.push((w.expand(&n)?, d));
    }
    form.defined(w)?;
    Some((form, out))
}

fn normal_form(e: &Expr, w: &Work) -> Option<(Form, Expr, Expr)> {
    let (form, mut v) = normal_forms(&[e], w)?;
    let (n, d) = v.pop()?;
    Some((form, n, d))
}

/// The positive rational c with a = c*b, if that is proved.
fn positive_ratio(a: &Expr, b: &Expr, w: &Work) -> Option<Q> {
    if a == b {
        return Some(Q::one());
    }
    let (_, v) = normal_forms(&[a, b], w)?;
    let (l, r) = (w.expand(&mul2(&v[0].0, &v[1].1))?, w.expand(&mul2(&v[1].0, &v[0].1))?);
    let (Num::Exact(p, p1), Num::Exact(q, q1)) = (first_coefficient(&l), first_coefficient(&r)) else { return None };
    if q.is_zero() && q1.is_zero() {
        return None;
    }
    // (a common factor i in both is fine: the ratio must be real)
    let c = if q.is_zero() { p1 / q1 } else { p / q };
    (c.is_positive() && sub(&l, &w.expand(&mul2(&qnum(c.clone()), &r))?).is_zero()).then_some(c)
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
        // (a negative power of a sum is expanded too, under the fraction)
        Kind::Pow(b, x) if x.as_int().is_some() => {
            let (k, w) = cost(b)?;
            if k <= 1 {
                return Some((1, w.checked_add(1)?));
            }
            // like terms are collected as the power is built, n times: the
            // compositions of n into k parts, C(n + k - 1, k - 1)
            let x = x.as_int()?;
            let n = x.abs().to_u64()?;
            let mut c = BigInt::one();
            for j in 1..k {
                c = c * BigInt::from(n.checked_add(j)?) / BigInt::from(j);
                if c > BigInt::from(MAX_WORK) {
                    return None;
                }
            }
            let c = c.to_u64()?;
            Some((if x.is_negative() { 1 } else { c }, w.checked_add(n.checked_mul(k)?.checked_mul(c)?)?))
        }
        // one term, but its arguments are expanded
        _ => e.children().iter().try_fold((1u64, 1u64), |(n, w), t| Some((n, w.checked_add(cost(t)?.1)?))),
    }
}
