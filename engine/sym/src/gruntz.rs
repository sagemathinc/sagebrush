//! Limits of real functions built from exponentials, logarithms, powers and
//! functions analytic at the points met, by D. Gruntz's algorithm ("On
//! Computing Limits in a Symbolic Manipulation System", ETH 1996): with the
//! variable tending to +oo, the most rapidly varying subexpressions are
//! written as powers of one w = e^g, w -> 0+, the function is expanded in
//! powers of w, and its limit is read off the leading term, whose coefficient
//! varies more slowly and is treated in the same way.
//!
//! Nothing is guessed. The sign of a constant, a coefficient's being nonzero
//! and the order of two exponents are certified (domain::const_sign), and a
//! logarithm's argument or a fractional power's base must be positive near
//! the point. Where one of these is not established the answer is None. The
//! caller then keeps its own rules or refuses.

use crate::diff::{depends, diff};
use crate::domain::const_sign;
use crate::expand::expand;
use crate::expr::*;
use crate::limit::Dir;
use crate::simplify::{simplify_full, simplify_rational, size};
use std::cmp::Ordering;
use std::collections::HashMap;

/// Steps of one limit, and the size of an expression handled: a count, not a
/// time, so that the same limit always has the same answer.
const MAX_STEPS: u32 = 20_000;
const MAX_SIZE: usize = 400;
/// The terms kept of an expansion, more where the leading ones cancel.
const TERMS: [usize; 4] = [2, 4, 7, 11];
/// The highest power of a sum handled.
const MAX_POWER: i64 = 1000;
/// The highest power of a sum a coefficient is simplified with: as one fraction with other functions, (1 - 1/x)^30
/// took seconds.
const MAX_SIMPLIFIED: f64 = 16.0;
/// The nesting of limits inside limits.
const MAX_DEPTH: u32 = 40;

/// Why an expansion has no answer.
enum Miss {
    /// a sign, a zero or a function out of reach
    Stop,
    /// the terms kept cancelled: more of them can decide
    More,
}
type M<T> = Result<T, Miss>;

fn stop<T>() -> M<T> {
    Err(Miss::Stop)
}

/// The terms c w^k in increasing order of k, and k0 of the O(w^k0) left out
/// (None: nothing is).
#[derive(Clone)]
struct Ser {
    t: Vec<(Expr, Expr)>,
    o: Option<Expr>,
}

/// What an expression does as x -> +oo.
#[derive(Clone)]
struct Lead {
    /// the limit: a finite expression without x, or +-oo
    lim: Expr,
    /// the sign it keeps: 0 when it is the zero function, None when not
    /// established (a parameter)
    sign: Option<i32>,
}

struct G {
    x: String,
    steps: u32,
    depth: u32,
    memo: HashMap<Expr, Option<Lead>>,
}

fn is_inf(e: &Expr) -> bool {
    e.is_const(Const::Infinity) || e.is_const(Const::MinusInfinity)
}

fn has_const(e: &Expr, bad: &dyn Fn(&Expr) -> bool) -> bool {
    bad(e) || e.children().iter().any(|c| has_const(c, bad))
}

/// Exact real numbers, no infinities, nothing undefined.
fn admissible(e: &Expr) -> bool {
    !has_const(e, &|n| match &n.kind {
        Kind::Num(crate::num::Num::Exact(_, im)) => !num_traits::Zero::is_zero(im),
        Kind::Num(_) => true,
        Kind::Const(c) => matches!(c, Const::Infinity | Const::MinusInfinity | Const::UnsignedInfinity | Const::Undefined),
        Kind::Rel(..) => true,
        _ => false,
    })
}

/// Whether every constant in e is certainly real (log(-2) - log(2) is I pi), a parameter apart, and no sum has a
/// power so high that expanding it is out of the question.
fn real_constants(e: &Expr) -> bool {
    if free_symbols(e).is_empty() {
        return crate::domain::real_const(e);
    }
    !high_power(e, MAX_POWER as f64) && e.children().iter().all(real_constants)
}

/// Whether e is a power of a sum past the given one.
fn high_power(e: &Expr, most: f64) -> bool {
    matches!(&e.kind, Kind::Pow(b, p) if matches!(b.kind, Kind::Add(_)) && p.as_rat().is_some() && crate::eval::to_f64(p).is_none_or(|v| v.abs() > most))
}

/// A constant's sign, 0 when it simplifies to 0.
fn csign(c: &Expr) -> Option<i32> {
    const_sign(c).or_else(|| if simplify_full(c).is_zero() { Some(0) } else { const_sign(&simplify_full(c)) })
}

fn cmp(a: &Expr, b: &Expr) -> M<Ordering> {
    if a == b {
        return Ok(Ordering::Equal);
    }
    csign(&expand(&sub(a, b))).map(|s| s.cmp(&0)).ok_or(Miss::Stop)
}

impl G {
    fn tick(&mut self, e: &Expr) -> M<()> {
        sagebrush_interrupt::check();
        self.steps += 1;
        if self.steps > MAX_STEPS || size(e) > MAX_SIZE {
            return stop();
        }
        Ok(())
    }

    fn dep(&self, e: &Expr) -> bool {
        depends(e, &self.x)
    }

    /// h with e = e^h, for a power whose exponent varies (its base is
    /// positive: `normal` has checked it).
    fn exponent(&self, e: &Expr) -> Option<Expr> {
        match &e.kind {
            Kind::Pow(b, p) if b.is_const(Const::E) && self.dep(p) => Some(p.clone()),
            Kind::Pow(b, p) if self.dep(p) => Some(mul2(p, &log(b))),
            _ => None,
        }
    }

    // ------------------------------------------------------------ the shape

    /// e with every function in it one of exp, log, sin, cos, arctan, ... at a
    /// point where it is analytic, and real near +oo.
    fn normal(&mut self, e: &Expr) -> M<Expr> {
        self.tick(e)?;
        if !self.dep(e) {
            return Ok(e.clone());
        }
        let r = self.normal_new(e)?;
        // (1/floor(x) and log(floor(x)) have no value from 0 to 1: refused here, as a sum or a quotient around them
        // may fold the infinity away, 1/(1 + 1/0) = 0)
        if !self.dep(&r) && !admissible(&r) { stop() } else { Ok(r) }
    }

    fn normal_new(&mut self, e: &Expr) -> M<Expr> {
        let ch = e.children().iter().map(|c| self.normal(c)).collect::<M<Vec<_>>>()?;
        match &e.kind {
            Kind::Sym(_) => Ok(e.clone()),
            Kind::Add(_) | Kind::Mul(_) => Ok(rebuild(e, ch)),
            Kind::Pow(..) => {
                let (b, p) = (&ch[0], &ch[1]);
                if !p.as_rat().is_some_and(|q| q.is_integer()) && !b.is_const(Const::E) {
                    self.off_cut(b)?;
                }
                Ok(pow(b, p))
            }
            Kind::Fun(f, _) if ch.len() == 1 => self.function(f, &ch[0]),
            _ => stop(),
        }
    }

    fn function(&mut self, f: &Fun, u: &Expr) -> M<Expr> {
        if !self.dep(u) {
            return Ok(fun1(f.clone(), u));
        }
        let e_to = |k: i64, v: &Expr| exp(&mul2(&int(k), v));
        let half_of = |a: Expr| mul2(&half(), &a);
        // the functions with a quotient or a sum of simpler ones for them
        let by = match f {
            Fun::Sinh => Some(half_of(sub(&e_to(1, u), &e_to(-1, u)))),
            Fun::Cosh => Some(half_of(add2(&e_to(1, u), &e_to(-1, u)))),
            Fun::Asec => Some(fun1(Fun::Acos, &recip(u))),
            Fun::Acsc => Some(fun1(Fun::Asin, &recip(u))),
            Fun::Acot => Some(fun1(Fun::Atan, &recip(u))),
            Fun::Asech => Some(fun1(Fun::Acosh, &recip(u))),
            Fun::Acsch => Some(fun1(Fun::Asinh, &recip(u))),
            Fun::Acoth => Some(fun1(Fun::Atanh, &recip(u))),
            Fun::Acos => Some(sub(&div(&pi(), &int(2)), &fun1(Fun::Asin, u))),
            Fun::Erfc => Some(sub(&one(), &fun1(Fun::Erf, u))),
            Fun::Factorial => Some(fun1(Fun::Gamma, &add2(u, &one()))),
            _ => crate::domain::pole_parts(f).map(|(n, d)| div(&n.map_or_else(one, |g| fun1(g, u)), &fun1(d, u))),
        };
        if let Some(v) = by {
            return self.normal(&v);
        }
        let l = self.lead(u)?;
        // u against a constant k: the sign u - k keeps
        let mut beside = |k: &Expr| self.sign(&sub(u, k));
        let half_pi = div(&pi(), &int(2));
        match f {
            Fun::Log => self.off_cut(u).map(|_| log(u)),
            Fun::Abs => match l.sign {
                Some(s) => Ok(mul2(&int(s as i64), u)),
                None => stop(),
            },
            Fun::Sign => l.sign.map(|s| int(s as i64)).ok_or(Miss::Stop),
            Fun::Heaviside => match l.sign {
                Some(1) => Ok(one()),
                Some(-1) => Ok(zero()),
                _ => stop(),
            },
            Fun::Floor | Fun::Ceil => {
                let Some(m) = crate::eval::to_f64(&l.lim).filter(|m| m.abs() < 1e15) else { return stop() };
                // the integer nearest the limit, and u's side of it
                let m = m.round() as i64;
                let s = beside(&int(m))?.ok_or(Miss::Stop)?;
                for (k, want) in [(m - 1, 1), (m + 1, -1)] {
                    if beside(&int(k))? != Some(want) {
                        return stop();
                    }
                }
                Ok(int(match (f, s) {
                    (Fun::Floor, -1) => m - 1,
                    (Fun::Ceil, 1) => m + 1,
                    _ => m,
                }))
            }
            Fun::Sin | Fun::Cos | Fun::Erf => if is_inf(&l.lim) { stop() } else { Ok(fun1(f.clone(), u)) },
            Fun::Atan => {
                if !is_inf(&l.lim) {
                    return Ok(fun1(Fun::Atan, u));
                }
                let q = if l.sign == Some(1) { half_pi } else { neg(&half_pi) };
                Ok(sub(&q, &fun1(Fun::Atan, &recip(u))))
            }
            Fun::Asin => {
                let (above, below) = (beside(&int(-1))?, beside(&one())?);
                if above != Some(1) || below != Some(-1) {
                    return stop();
                }
                // at the ends, where it has a square root: 
                // arcsin(u) = pi/2 - 2 arcsin(sqrt((1 - u)/2))
                for s in [1, -1] {
                    if csign(&sub(&l.lim, &int(s))) == Some(0) {
                        let r = pow(&half_of(sub(&one(), &mul2(&int(s), u))), &half());
                        let r = self.normal(&r)?;
                        return Ok(mul2(&int(s), &sub(&half_pi, &mul2(&int(2), &fun1(Fun::Asin, &r)))));
                    }
                }
                self.inside(&l.lim, -1, Some(1))?;
                Ok(fun1(Fun::Asin, u))
            }
            Fun::Asinh => {
                if !is_inf(&l.lim) {
                    return Ok(fun1(Fun::Asinh, u));
                }
                // odd: the logarithm's argument has no cancellation
                let s = int(if l.sign == Some(1) { 1 } else { -1 });
                let v = mul2(&s, u);
                self.normal(&mul2(&s, &log(&add2(&v, &sqrt(&add2(&pow(&v, &int(2)), &one()))))))
            }
            Fun::Acosh => {
                if beside(&one())? != Some(1) {
                    return stop();
                }
                self.normal(&log(&add2(u, &mul2(&sqrt(&sub(u, &one())), &sqrt(&add2(u, &one()))))))
            }
            Fun::Atanh => {
                if beside(&int(-1))? != Some(1) || beside(&one())? != Some(-1) {
                    return stop();
                }
                if self.inside(&l.lim, -1, Some(1)).is_ok() {
                    return Ok(fun1(Fun::Atanh, u));
                }
                self.normal(&half_of(sub(&log(&add2(&one(), u)), &log(&sub(&one(), u)))))
            }
            Fun::Gamma => {
                if self.inside(&l.lim, 0, None).is_ok() {
                    return Ok(fun1(Fun::Gamma, u));
                }
                // at a pole: gamma(u) = gamma(u + n + 1)/(u (u + 1) ... (u + n))
                let Some(n) = simplify_full(&l.lim).as_i64().filter(|n| (-8..=0).contains(n)) else { return stop() };
                let d: Vec<Expr> = (0..=-n).map(|k| add2(u, &int(k))).collect();
                Ok(div(&fun1(Fun::Gamma, &add2(u, &int(1 - n))), &mul(d)))
            }
            _ => stop(),
        }
    }

    /// log(u) and u^p are analytic near u: u is positive, or its limit is a
    /// parameter's expression (sqrt(x + h) as h -> 0), the answer then being
    /// the one for its general value, as everywhere in this engine.
    fn off_cut(&mut self, u: &Expr) -> M<()> {
        let l = self.lead(u)?;
        if l.sign == Some(1) || !is_inf(&l.lim) && self.generic(&l.lim) {
            return Ok(());
        }
        stop()
    }

    /// A parameter's expression that is not the zero function.
    fn generic(&self, c: &Expr) -> bool {
        let v = free_symbols(c);
        // (some values, as far from special as any)
        !self.dep(c) && !v.is_empty() && {
            let at: Vec<(Expr, Expr)> = v.iter().enumerate().map(|(i, s)| (sym(s), rat(37 + 24 * i as i64, 13 + 6 * i as i64))).collect();
            crate::domain::certified_nonzero(&subs(c, &at))
        }
    }

    /// lo < c (< hi), certified.
    fn inside(&self, c: &Expr, lo: i64, hi: Option<i64>) -> M<()> {
        if is_inf(c) || csign(&sub(c, &int(lo))) != Some(1) || hi.is_some_and(|h| csign(&sub(&int(h), c)) != Some(1)) {
            return stop();
        }
        Ok(())
    }

    // ------------------------------------------------- limits at +oo

    /// The sign e keeps near +oo.
    fn sign(&mut self, e: &Expr) -> M<Option<i32>> {
        Ok(self.lead(e)?.sign)
    }

    fn lead(&mut self, e: &Expr) -> M<Lead> {
        if !self.dep(e) {
            return Ok(Lead { lim: e.clone(), sign: csign(e) });
        }
        if e.as_sym().is_some() {
            return Ok(Lead { lim: infinity(), sign: Some(1) });
        }
        if let Some(r) = self.memo.get(e) {
            return r.clone().ok_or(Miss::Stop);
        }
        if self.depth >= MAX_DEPTH {
            return stop();
        }
        self.depth += 1;
        let r = self.lead_new(e);
        self.depth -= 1;
        self.memo.insert(e.clone(), r.as_ref().ok().cloned());
        r.map_err(|_| Miss::Stop)
    }

    fn lead_new(&mut self, e: &Expr) -> M<Lead> {
        self.tick(e)?;
        let mut e = self.normal(e)?;
        if !self.dep(&e) {
            return self.lead(&e);
        }
        // the fastest part, e^h; when that is x itself, x = e^x' makes it one
        let top = self.fastest(&e)?;
        let h = match self.exponent(&top) {
            Some(h) => h,
            None => {
                e = self.up(&e)?;
                sym(&self.x)
            }
        };
        let g = if self.sign(&h)? == Some(1) { neg(&h) } else { h };
        for n in TERMS {
            let s = match self.series(&e, &g, n) {
                Err(Miss::More) => continue,
                r => r?,
            };
            let Some((k, c)) = s.t.first() else {
                if s.o.is_none() {
                    return Ok(Lead { lim: zero(), sign: Some(0) });
                }
                continue;
            };
            return match csign(k) {
                Some(0) => self.lead(c),
                Some(1) => Ok(Lead { lim: zero(), sign: self.sign(c).unwrap_or(None).filter(|&s| s != 0) }),
                Some(_) => match self.sign(c)? {
                    Some(1) => Ok(Lead { lim: infinity(), sign: Some(1) }),
                    Some(-1) => Ok(Lead { lim: constant(Const::MinusInfinity), sign: Some(-1) }),
                    _ => stop(),
                },
                None => stop(),
            };
        }
        stop()
    }

    /// e with x = e^x': log(x) is x', and x^k is e^(k x').
    fn up(&mut self, e: &Expr) -> M<Expr> {
        self.tick(e)?;
        let x = sym(&self.x);
        Ok(match &e.kind {
            Kind::Sym(_) if *e == x => exp(&x),
            Kind::Fun(Fun::Log, a) if a[0] == x => x,
            Kind::Pow(b, p) if *b == x => exp(&mul2(&self.up(p)?, &x)),
            _ if !self.dep(e) => e.clone(),
            _ => rebuild(e, e.children().iter().map(|c| self.up(c)).collect::<M<Vec<_>>>()?),
        })
    }

    /// lim log(a)/log(b), for a and b x or an exponential.
    fn rate(&mut self, a: &Expr, b: &Expr) -> M<Expr> {
        let l = |s: &Self, e: &Expr| s.exponent(e).unwrap_or_else(|| log(e));
        let q = div(&l(self, a), &l(self, b));
        Ok(self.lead(&simplify_rational(&q))?.lim)
    }

    /// One of the most rapidly varying of x and the exponentials e^h, h -> +-oo,
    /// in e (the smallest one of its class).
    fn fastest(&mut self, e: &Expr) -> M<Expr> {
        fn collect(g: &mut G, e: &Expr, out: &mut Vec<Expr>) -> M<()> {
            if !g.dep(e) {
                return Ok(());
            }
            if e.as_sym().is_some() || matches!(g.exponent(e), Some(h) if is_inf(&g.lead(&h)?.lim)) {
                if !out.contains(e) {
                    out.push(e.clone());
                }
            }
            e.children().iter().try_for_each(|c| collect(g, c, out))
        }
        let mut all = vec![];
        collect(self, e, &mut all)?;
        all.sort_by_key(size);
        let mut it = all.into_iter();
        let mut best = it.next().ok_or(Miss::Stop)?;
        for f in it {
            if is_inf(&self.rate(&f, &best)?) {
                best = f;
            }
        }
        Ok(best)
    }

    // ------------------------------------------------- expansions in w = e^g

    /// c as a coefficient: 0 when it is the zero function.
    fn coeff(&mut self, c: &Expr) -> M<Expr> {
        self.tick(c)?;
        if c.is_num() || c.as_sym().is_some() {
            return Ok(c.clone());
        }
        // (not simplified, it is not taken for 0; its sign is certified where it matters)
        if has_const(c, &|n| high_power(n, MAX_SIMPLIFIED)) {
            return Ok(c.clone());
        }
        let s = simplify_rational(c);
        if s.is_zero() || crate::zero::zero_test(&s) == crate::zero::Zero::Proved {
            return Ok(zero());
        }
        Ok(if size(&s) < size(c) { s } else { c.clone() })
    }

    /// Whether a coefficient, not simplified to 0, is certainly not the zero
    /// function near +oo: it keeps a sign there, or, for a function analytic
    /// for all x > 0, its value at one point of a few, enclosed, is not 0.
    /// (sqrt((x - 4)^2) - x + 4 is 0 for x > 4 alone.)
    fn nonzero(&mut self, c: &Expr) -> bool {
        if !self.dep(c) {
            return crate::domain::certified_nonzero(c) || self.generic(c);
        }
        if matches!(self.sign(c), Ok(Some(1 | -1))) {
            return true;
        }
        if !self.analytic(c) {
            return false;
        }
        let x = sym(&self.x);
        [rat(29, 2), rat(301, 7), int(3), int(1009)].iter().any(|v| crate::domain::certified_nonzero(&subs(c, &[(x.clone(), v.clone())])))
    }

    /// By its form, analytic (or with poles) for all x > 0: logarithms and
    /// fractional powers of x alone, and functions without cuts.
    fn analytic(&self, e: &Expr) -> bool {
        let x = |u: &Expr| u.as_sym() == Some(&self.x);
        let ok = match &e.kind {
            Kind::Num(_) | Kind::Const(_) | Kind::Sym(_) | Kind::Add(_) | Kind::Mul(_) => true,
            Kind::Pow(b, p) => b.is_const(Const::E) || x(b) || !self.dep(b) || p.as_i64().is_some(),
            Kind::Fun(Fun::Log, a) => x(&a[0]),
            Kind::Fun(Fun::Sin | Fun::Cos | Fun::Erf, _) => true,
            // (atan(1/(x - 4)) jumps by pi at 4)
            Kind::Fun(Fun::Atan, a) => self.no_poles(&a[0]),
            _ => false,
        };
        !self.dep(e) || ok && e.children().iter().all(|c| self.analytic(c))
    }

    /// By its form, without poles for x > 0: what it divides by is positive
    /// there.
    fn no_poles(&self, e: &Expr) -> bool {
        let ok = match &e.kind {
            Kind::Pow(b, p) => !self.dep(b) || p.as_i64().is_some_and(|p| p >= 0) || self.positive(b),
            _ => true,
        };
        !self.dep(e) || ok && e.children().iter().all(|c| self.no_poles(c))
    }

    /// By its form, positive for all x > 0.
    fn positive(&self, e: &Expr) -> bool {
        match &e.kind {
            Kind::Sym(_) => e.as_sym() == Some(&self.x),
            Kind::Add(v) | Kind::Mul(v) => v.iter().all(|c| self.positive(c)),
            Kind::Pow(b, _) => self.positive(b),
            _ => !self.dep(e) && matches!(const_sign(e), Some(1)),
        }
    }

    /// The leading term's exponent and coefficient, certified to be one.
    fn first(&mut self, s: &Ser) -> M<(Expr, Expr)> {
        match s.t.first() {
            Some((k, c)) if self.nonzero(c) => Ok((k.clone(), c.clone())),
            Some(_) => stop(),
            None if s.o.is_some() => Err(Miss::More),
            None => stop(),
        }
    }

    fn sum(&mut self, parts: Vec<Ser>, n: usize) -> M<Ser> {
        let mut o: Option<Expr> = None;
        for p in &parts {
            if let Some(k) = &p.o {
                if o.as_ref().map_or(Ok(true), |m| cmp(k, m).map(|c| c == Ordering::Less))? {
                    o = Some(k.clone());
                }
            }
        }
        let mut t: Vec<(Expr, Vec<Expr>)> = vec![];
        for (k, c) in parts.into_iter().flat_map(|p| p.t) {
            if let Some(m) = &o {
                if cmp(&k, m)? != Ordering::Less {
                    continue;
                }
            }
            // its place: with the terms of the same power, or before the next
            let mut at = t.len();
            let mut same = false;
            for (i, (j, _)) in t.iter().enumerate() {
                let o = cmp(&k, j)?;
                if o != Ordering::Greater {
                    (at, same) = (i, o == Ordering::Equal);
                    break;
                }
            }
            if same {
                t[at].1.push(c);
            } else {
                t.insert(at, (k, vec![c]));
            }
        }
        let mut out = vec![];
        for (k, cs) in t {
            let c = self.coeff(&add(cs))?;
            if c.is_zero() {
                continue;
            }
            if out.len() == n {
                o = Some(k);
                break;
            }
            out.push((k, c));
        }
        Ok(Ser { t: out, o })
    }

    /// a b, by the terms of a.
    fn product(&mut self, a: &Ser, b: &Ser, n: usize) -> M<Ser> {
        // the first exponent there is (the order of a series of no terms)
        let low = |s: &Ser| s.t.first().map(|t| t.0.clone()).or_else(|| s.o.clone());
        let (Some(la), Some(lb)) = (low(a), low(b)) else { return Ok(Ser { t: vec![], o: None }) };
        let mut parts = vec![];
        for (k, c) in &a.t {
            self.tick(c)?;
            parts.push(Ser { t: b.t.iter().map(|(j, d)| (add2(k, j), mul2(c, d))).collect(), o: None });
        }
        for (s, l) in [(a, &lb), (b, &la)] {
            if let Some(k) = &s.o {
                parts.push(Ser { t: vec![], o: Some(add2(k, l)) });
            }
        }
        self.sum(parts, n)
    }

    /// The sum of a_k r^k, k = 0, 1, ..., for r = O(w^d), d > 0.
    fn compose(&mut self, r: &Ser, n: usize, a: &mut dyn FnMut(&mut G, usize) -> M<Expr>) -> M<Ser> {
        let mut parts = vec![];
        let mut p = Ser { t: vec![(zero(), one())], o: None };
        for k in 0..=n {
            let c = a(self, k)?;
            let q = Ser { t: p.t.iter().map(|(j, d)| (j.clone(), mul2(&c, d))).collect(), o: p.o.clone() };
            parts.push(q);
            p = self.product(&p, r, n)?;
        }
        // what follows is O(r^(n + 1))
        if let Some(k) = p.t.first().map(|t| t.0.clone()).or(p.o) {
            parts.push(Ser { t: vec![], o: Some(k) });
        }
        self.sum(parts, n)
    }

    /// s = c w^k (1 + r): k, c and r.
    fn split(&mut self, s: &Ser, n: usize) -> M<(Expr, Expr, Ser)> {
        let (k, c) = self.first(s)?;
        let inv = Ser { t: vec![(neg(&k), recip(&c))], o: None };
        let rest = Ser { t: s.t[1..].to_vec(), o: s.o.clone() };
        Ok((k, c, self.product(&inv, &rest, n)?))
    }

    /// The constant term of s and the rest, for s without negative powers.
    fn at_zero(&mut self, s: &Ser) -> M<(Expr, Ser)> {
        let Some((k, c)) = s.t.first() else {
            return match &s.o {
                Some(o) if csign(o) != Some(1) => Err(Miss::More),
                _ => Ok((zero(), s.clone())),
            };
        };
        if s.o.as_ref().is_some_and(|o| csign(o) != Some(1)) {
            return Err(Miss::More);
        }
        match csign(k) {
            Some(1) => Ok((zero(), s.clone())),
            Some(0) => Ok((c.clone(), Ser { t: s.t[1..].to_vec(), o: s.o.clone() })),
            _ => stop(),
        }
    }

    /// Whether an exponential of w's class is in e.
    fn varies(&mut self, e: &Expr, g: &Expr) -> M<bool> {
        if !self.dep(e) {
            return Ok(false);
        }
        if let Some(h) = self.exponent(e) {
            if !self.power_of(&h, g)?.is_zero() {
                return Ok(true);
            }
        }
        for c in e.children() {
            if self.varies(&c, g)? {
                return Ok(true);
            }
        }
        Ok(false)
    }

    /// k = lim h/g, finite as g is of the fastest class: e^h is w^k by slower
    /// factors.
    fn power_of(&mut self, h: &Expr, g: &Expr) -> M<Expr> {
        let l = self.lead(&simplify_rational(&div(h, g)))?.lim;
        if is_inf(&l) || !free_symbols(&l).is_empty() {
            return stop();
        }
        if csign(&l) == Some(0) { Ok(zero()) } else { Ok(l) }
    }

    fn series(&mut self, e: &Expr, g: &Expr, n: usize) -> M<Ser> {
        self.tick(e)?;
        if !self.varies(e, g)? {
            let c = self.coeff(e)?;
            return Ok(Ser { t: if c.is_zero() { vec![] } else { vec![(zero(), c)] }, o: None });
        }
        if let Some(h) = self.exponent(e) {
            // e^h = w^k e^(h - k g)
            let k = self.power_of(&h, g)?;
            let rest = expand(&sub(&h, &mul2(&k, g)));
            let s = self.series(&rest, g, n)?;
            let (c, r) = self.at_zero(&s)?;
            let mut f = one();
            let s = self.compose(&r, n, &mut |_, j| {
                if j > 0 {
                    f = div(&f, &int(j as i64));
                }
                Ok(f.clone())
            })?;
            let c = exp(&c);
            return self.product(&Ser { t: vec![(k, c)], o: None }, &s, n);
        }
        match &e.kind {
            Kind::Add(v) => {
                let parts = v.iter().map(|t| self.series(t, g, n)).collect::<M<Vec<_>>>()?;
                self.sum(parts, n)
            }
            Kind::Mul(v) => {
                let mut p = Ser { t: vec![(zero(), one())], o: None };
                for f in v {
                    let s = self.series(f, g, n)?;
                    p = self.product(&p, &s, n)?;
                }
                Ok(p)
            }
            Kind::Pow(b, p) => {
                let s = self.series(b, g, n)?;
                let (k, c, r) = self.split(&s, n)?;
                let mut f = one();
                let s = self.compose(&r, n, &mut |_, j| {
                    if j > 0 {
                        f = mul(vec![f.clone(), sub(p, &int(j as i64 - 1)), rat(1, j as i64)]);
                    }
                    Ok(f.clone())
                })?;
                let c = pow(&c, p);
                self.product(&Ser { t: vec![(mul2(&k, p), c)], o: None }, &s, n)
            }
            Kind::Fun(Fun::Log, a) => {
                let s = self.series(&a[0], g, n)?;
                let (k, c, r) = self.split(&s, n)?;
                let s = self.compose(&r, n, &mut |_, j| Ok(if j == 0 { zero() } else { rat(if j % 2 == 1 { 1 } else { -1 }, j as i64) }))?;
                let l = self.coeff(&add2(&log(&c), &mul2(&k, g)))?;
                self.sum(vec![Ser { t: if l.is_zero() { vec![] } else { vec![(zero(), l)] }, o: None }, s], n)
            }
            Kind::Fun(f, a) if a.len() == 1 => {
                // Taylor's formula at the constant term, near which f is
                // analytic (`function` has checked its limit)
                let s = self.series(&a[0], g, n)?;
                let (c, r) = self.at_zero(&s)?;
                let y = sym(&fresh("__limit_y", &free_symbols(e)));
                let ys = y.as_sym().unwrap().to_string();
                let mut d = fun1(f.clone(), &y);
                self.compose(&r, n, &mut |g, j| {
                    if j > 0 {
                        d = mul2(&rat(1, j as i64), &simplify_rational(&diff(&d, &ys)));
                    }
                    g.tick(&d)?;
                    let v = subs(&d, &[(y.clone(), c.clone())]);
                    if !admissible(&v) { stop() } else { Ok(v) }
                })
            }
            _ => stop(),
        }
    }
}

/// The limit from one side (at +-oo, dir says nothing).
fn one_sided(e: &Expr, x: &str, a: &Expr, dir: Dir) -> Option<Expr> {
    let mut avoid = free_symbols(e);
    avoid.extend(free_symbols(a));
    let t = fresh("__limit_u", &avoid);
    let u = sym(&t);
    let v = if a.is_const(Const::Infinity) {
        u
    } else if a.is_const(Const::MinusInfinity) {
        neg(&u)
    } else if dir == Dir::Minus {
        sub(a, &recip(&u))
    } else {
        add2(a, &recip(&u))
    };
    let e = subs(e, &[(sym(x), v)]);
    if !admissible(&e) {
        return None;
    }
    let mut g = G { x: t, steps: 0, depth: 0, memo: HashMap::new() };
    let l = g.lead(&e).ok()?.lim;
    (is_inf(&l) || admissible(&l)).then_some(l)
}

/// lim e as x -> a from the side dir, or None where the method does not
/// establish it. Different limits from the two sides: Undefined, or the
/// unsigned infinity when both are infinite.
pub fn gruntz(e: &Expr, x: &str, a: &Expr, dir: Dir) -> Option<Expr> {
    if !admissible(e) || !real_constants(e) || !is_inf(a) && !real_constants(a) || a.is_const(Const::UnsignedInfinity) || a.is_const(Const::Undefined) || !is_inf(a) && !admissible(a) {
        return None;
    }
    if is_inf(a) || dir != Dir::Both {
        return one_sided(e, x, a, dir);
    }
    let r = one_sided(e, x, a, Dir::Plus)?;
    let l = one_sided(e, x, a, Dir::Minus)?;
    if l == r {
        return Some(r);
    }
    match (is_inf(&l), is_inf(&r)) {
        (true, true) => Some(constant(Const::UnsignedInfinity)),
        (false, false) => {
            let d = simplify_full(&sub(&l, &r));
            if d.is_zero() {
                Some(r)
            } else if crate::domain::certified_nonzero(&d) {
                Some(constant(Const::Undefined))
            } else {
                None
            }
        }
        _ => Some(constant(Const::Undefined)),
    }
}
