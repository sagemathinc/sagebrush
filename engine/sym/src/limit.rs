//! Limits: direct substitution where the expression is continuous, the
//! leading term of a series expansion at finite points and (through
//! x = 1/t) at infinity, f^g as exp(g log f), and L'Hopital's rule for the
//! quotient forms 0/0 and oo/oo (with 0*oo rewritten as a quotient).

use crate::diff::{depends, diff};
use crate::err::{soft, SymError, R};
use crate::expr::*;
use crate::series::series;
use crate::simplify::{simplify_rational, together};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Dir {
    Both,
    Plus,
    Minus,
}

/// Sage's limit(e, x=a [, dir='+'/'-']).
pub fn limit(e: &Expr, x: &str, a: &Expr, dir: Dir) -> Expr {
    match try_limit(e, x, a, dir) {
        Ok(r) => r,
        Err(err) => crate::err::throw(err),
    }
}

/// [`limit`], with a limit that cannot be found an Err rather than a
/// thrown error (which, in WebAssembly, cannot be caught).
pub fn try_limit(e: &Expr, x: &str, a: &Expr, dir: Dir) -> R<Expr> {
    // one budget for the whole recursion (limits of abs arguments, of their
    // derivatives, ...): an expression that cycled crashed the process (the
    // fourth review's U1)
    thread_local! {
        static DEPTH: std::cell::Cell<u32> = const { std::cell::Cell::new(0) };
    }
    struct Guard;
    impl Drop for Guard {
        fn drop(&mut self) {
            DEPTH.with(|d| d.set(d.get() - 1));
        }
    }
    if DEPTH.with(|d| d.get()) > 60 {
        return fail("limit: too deep");
    }
    DEPTH.with(|d| d.set(d.get() + 1));
    let _guard = Guard;
    // abs(u) and sign(u) of u in x differ on the two sides: one-sided limits,
    // with abs(u) = +-u by the sign of u beside a
    if has_abs(e, x) && !a.is_infinite() && dir == Dir::Both {
        let (l, r) = (try_limit(e, x, a, Dir::Minus)?, try_limit(e, x, a, Dir::Plus)?);
        // (infinite from both sides is an infinity, whatever its directions, as
        // for 1/x)
        let inf = l.is_infinite() && r.is_infinite();
        return Ok(if l == r { r } else { constant(if inf { Const::UnsignedInfinity } else { Const::Undefined }) });
    }
    if has_abs(e, x) {
        let e2 = resolve_abs(e, x, a, dir)?;
        if e2 != *e {
            return try_limit(&e2, x, a, dir);
        }
    }
    // division by zero is an infinity here, never an error to recover from
    soft(|| {
        lim(e, x, a, dir, 0).or_else(|err| if slow_series(e, x, a) { series_limit(e, x, a, dir).ok().flatten().ok_or(err) } else { Err(err) })
    })
    .map(|r| tidy(&r))
}

/// Whether a power series of e at a has many terms to go through, those of a
/// high power at infinity: it is the last thing tried.
fn slow_series(e: &Expr, x: &str, a: &Expr) -> bool {
    a.is_infinite() && has_power(e, x, HIGH_POWER)
}

/// The powers a power series is not tried first with.
const HIGH_POWER: f64 = 16.0;

/// abs or sign of something that depends on x (abs(y) is a constant here).
fn has_abs(e: &Expr, x: &str) -> bool {
    matches!(&e.kind, Kind::Fun(Fun::Abs | Fun::Sign, a) if depends(&a[0], x)) || e.children().iter().any(|c| has_abs(c, x))
}

/// u is real near a (on the side dir; eventually, at +-oo): by its form,
/// with logarithms and fractional powers of positive arguments only.
fn real_near(u: &Expr, x: &str, a: &Expr, dir: Dir) -> bool {
    crate::domain::real_with(u, x, &|w| eventual_sign(w, x, a, dir, 0) == Some(1))
}

/// u = P + I Q with P, Q real near a, for |u| = sqrt(P^2 + Q^2).
fn re_im(u: &Expr, x: &str, a: &Expr, dir: Dir) -> Option<(Expr, Expr)> {
    let ex = crate::expand::expand(u);
    let terms = match &ex.kind {
        Kind::Add(v) => v.clone(),
        _ => vec![ex.clone()],
    };
    let (mut p, mut q) = (vec![], vec![]);
    for t in terms {
        let (c, r) = split_coeff(&t);
        if !real_near(&r, x, a, dir) {
            return None;
        }
        let (re, im) = match c {
            crate::num::Num::Exact(re, im) => (qnum(re), qnum(im)),
            crate::num::Num::Float(re, im, _) => (float(re), float(im)),
            m @ crate::num::Num::Mp(_) => (num(m), zero()),
            crate::num::Num::Mpc(z) => (num(crate::num::Num::mp(z.re.clone())), num(crate::num::Num::mp(z.im.clone()))),
        };
        p.push(mul(vec![re, r.clone()]));
        q.push(mul(vec![im, r]));
    }
    Some((add(p), add(q)))
}

/// abs(u) -> u or -u, sign(u) -> +-1, by the sign u has near a (on the side
/// dir; eventually, at +-oo), established by eventual_sign: not sampled (the
/// third review's T5: a sample at a +- 10^-9 or at +-10^9 need not be on the
/// right side of u's zeros, and |x - 10^20| had limit -oo at +oo).
fn resolve_abs(e: &Expr, x: &str, a: &Expr, dir: Dir) -> R<Expr> {
    if e.children().is_empty() {
        return Ok(e.clone());
    }
    let e = rebuild(e, e.children().iter().map(|c| resolve_abs(c, x, a, dir)).collect::<R<Vec<_>>>()?);
    if let Kind::Fun(g @ (Fun::Abs | Fun::Sign), args) = &e.kind {
        if !depends(&args[0], x) {
            return Ok(e.clone());
        }
        // a complex argument (1 + I x: its limit's sign says nothing): the
        // modulus of its real and imaginary parts, or no rewrite
        if !real_near(&args[0], x, a, dir) {
            if let (Fun::Abs, Some((p, q))) = (g, re_im(&args[0], x, a, dir)) {
                return Ok(sqrt(&add(vec![pow(&p, &int(2)), pow(&q, &int(2))])));
            }
            return fail(format!("limit: {} is not established to be real near the point", crate::to_string(&args[0])));
        }
        let Some(sg) = eventual_sign(&args[0], x, a, dir, 0) else {
            return fail(format!("limit: the sign of {} near the point is not established", crate::to_string(&args[0])));
        };
        return Ok(match (g, sg) {
            (Fun::Abs, s) => if s < 0 { neg(&args[0]) } else { args[0].clone() },
            (_, s) => int(s as i64),
        });
    }
    Ok(e)
}

/// The sign of a real constant, certified (domain::const_sign: exact, or an
/// enclosure excluding 0; a float with a large margin is not enough:
/// sin(10^20 + 1) evaluated as sin(1e20) has the wrong sign, the fourth
/// review's U4).
fn const_sign(c: &Expr) -> Option<i32> {
    crate::domain::const_sign(c)
}

/// The sign u keeps near a on the side dir (eventually, at +-oo), or None:
/// that of its limit when the limit is not 0; when it is 0, by the mean
/// value theorem from u' (u(a + h) = h u'(xi), u(a - h) = -h u'(xi); at +oo,
/// u = -(integral of u' to oo); at -oo, the integral from -oo).
fn eventual_sign(u: &Expr, x: &str, a: &Expr, dir: Dir, depth: u32) -> Option<i32> {
    if !depends(u, x) {
        return const_sign(u).filter(|&s| s != 0);
    }
    if depth > 6 || !real_near(u, x, a, dir) {
        return None; // (the mean value theorem below is about real functions)
    }
    let l = try_limit(u, x, a, dir).ok()?;
    if l.is_const(Const::Infinity) {
        return Some(1);
    }
    if l.is_const(Const::MinusInfinity) {
        return Some(-1);
    }
    if l.is_infinite() || l.is_const(Const::Undefined) || has_infinity(&l) {
        return None;
    }
    match const_sign(&l) {
        Some(0) => {}
        Some(s) => return Some(s),
        None => {
            if !crate::simplify::simplify_full(&l).is_zero() {
                return None;
            }
        }
    }
    let factor = if a.is_const(Const::Infinity) { -1 } else if a.is_const(Const::MinusInfinity) { 1 } else if dir == Dir::Minus { -1 } else { 1 };
    eventual_sign(&diff(u, x), x, a, dir, depth + 1).map(|s| factor * s)
}

/// Whether e is bounded whatever x does (sin, cos, arctan, tanh, ... of
/// real arguments: sin(I x) = I sinh(x) is not, the fourth review's U5).
fn bounded(e: &Expr, x: &str) -> bool {
    if !depends(e, x) {
        return !has_infinity(e);
    }
    match &e.kind {
        Kind::Fun(Fun::Sin | Fun::Cos | Fun::Atan | Fun::Tanh | Fun::Erf, a) => crate::domain::real_everywhere(&a[0], x),
        Kind::Add(v) | Kind::Mul(v) => v.iter().all(|t| bounded(t, x)),
        Kind::Pow(b, n) => n.as_i64().map_or(false, |k| k > 0) && bounded(b, x),
        _ => false,
    }
}

/// The sum e without its terms that are bounded and vary, when it has some and
/// others that vary beside them.
fn unbounded_part(e: &Expr, x: &str) -> Option<Expr> {
    let Kind::Add(v) = &e.kind else { return None };
    let rest: Vec<Expr> = v.iter().filter(|t| !(depends(t, x) && bounded(t, x))).cloned().collect();
    (rest.len() < v.len() && rest.iter().any(|t| depends(t, x))).then(|| add(rest))
}

/// The limit of what is left of a real function near a real point (or +-oo)
/// without its bounded terms, by the fastest varying part alone: L'Hopital's
/// rule on it need not end.
fn rest_limit(e: &Expr, x: &str, a: &Expr, dir: Dir) -> Option<Expr> {
    if !a.is_infinite() && !crate::domain::real_const(a) {
        return None;
    }
    crate::gruntz::gruntz(e, x, a, dir)
}

/// The infinity a sum tends to, by the fastest varying part or as the sum of
/// its terms' limits.
fn rest_infinite(e: &Expr, x: &str, a: &Expr, dir: Dir, depth: u32) -> Option<Expr> {
    let l = rest_limit(e, x, a, dir).or_else(|| {
        let terms = if let Kind::Add(v) = &e.kind { v.clone() } else { vec![e.clone()] };
        let ls = terms.iter().map(|t| lim(t, x, a, dir, depth + 1).ok().map(settle)).collect::<Option<Vec<_>>>()?;
        sum_of_limits(ls)
    })?;
    (l.is_const(Const::Infinity) || l.is_const(Const::MinusInfinity)).then_some(l)
}

/// The sum of limits, None for an infinity of unknown sign (b*oo) beside
/// another one, which would take its place.
fn sum_of_limits(ls: Vec<Expr>) -> Option<Expr> {
    let inf = ls.iter().filter(|l| has_infinity(l)).count();
    let open = ls.iter().any(|l| has_infinity(l) && !l.is_infinite());
    (inf < 2 || !open).then(|| add(ls))
}

/// Whether gamma or factorial of something in x is in e.
fn has_gamma(e: &Expr, x: &str) -> bool {
    matches!(&e.kind, Kind::Fun(Fun::Gamma | Fun::Factorial, a) if depends(&a[0], x)) || e.children().iter().any(|c| has_gamma(c, x))
}

/// Whether a power past the given one of something in x is in e.
fn has_power(e: &Expr, x: &str, most: f64) -> bool {
    matches!(&e.kind, Kind::Pow(b, p) if depends(b, x) && p.as_rat().is_some() && crate::eval::to_f64(p).is_none_or(|v| v.abs() > most)) || e.children().iter().any(|c| has_power(c, x, most))
}

/// Whether e has gamma or factorial at one of its poles at a, or where that
/// is not certain: there neither substitution nor an expansion has a value.
fn gamma_pole(e: &Expr, x: &str, a: &Expr) -> bool {
    if let Kind::Fun(g @ (Fun::Gamma | Fun::Factorial), u) = &e.kind {
        if depends(&u[0], x) && is_finite_value(a) {
            let at = crate::eval::to_f64(&crate::simplify::simplify_full(&subs(&u[0], &[(sym(x), a.clone())])));
            let at = at.map(|v| if *g == Fun::Factorial { v + 1.0 } else { v });
            if at.is_none_or(|v| v < 0.5 && (v - v.round()).abs() < 1e-6) {
                return true;
            }
        }
    }
    e.children().iter().any(|c| gamma_pole(c, x, a))
}

/// The nodes of a quotient L'Hopital's rule goes on with.
const MAX_QUOTIENT: usize = 1500;

/// Continuity at a by substitution: no part of e becomes infinite there
/// (1^(1/x) is not 1 at 0).
fn continuous_value(e: &Expr, x: &str, a: &Expr) -> Option<Expr> {
    fn walk(e: &Expr, x: &str, rules: &[(Expr, Expr)]) -> bool {
        if !depends(e, x) {
            return true;
        }
        let v = subs(e, rules);
        if has_infinity(&v) {
            return false;
        }
        // on a branch cut or a jump substitution gives one side's value (the
        // fourth review's U6, log(-1 + I x) from below; the fifth's V5,
        // atan(2 I + x)): the argument's value must be certified off it
        // (domain::off_cut), or move along it as a real argument
        if !cut_ok(e, x, rules) {
            return false;
        }
        // not at a pole: tan, sec, tanh, ... need their denominator (cos, sin,
        // cosh, sinh) certified nonzero at the point (tanh(x + I pi/2) at 0
        // gave tanh(I pi/2), finite in doubles: the systematic review's
        // R2-SYMCALC-F8)
        if let Kind::Fun(f, args) = &e.kind {
            if let Some((_, g)) = crate::domain::pole_parts(f) {
                let v = subs(&args[0], rules);
                let dv = crate::simplify::simplify_full(&fun1(g, &v));
                if !crate::domain::certified_nonzero(&dv) {
                    return false;
                }
            }
        }
        e.children().iter().all(|c| walk(c, x, rules))
    }
    let rules = [(sym(x), a.clone())];
    if !walk(e, x, &rules) {
        return None;
    }
    let v = subs(e, &rules);
    let ok = crate::eval::to_c64(&v).map_or(true, |(r, i)| r.is_finite() && i.is_finite());
    if is_finite_value(&v) && ok { Some(v) } else { None }
}

fn fail<T>(msg: impl Into<String>) -> R<T> {
    Err(SymError::Value(msg.into()))
}

fn tidy(e: &Expr) -> Expr {
    let e = &settle(at_infinity(e));
    if e.is_infinite() || e.is_const(Const::Undefined) {
        return e.clone();
    }
    simplify_rational(e)
}

/// Monotone functions at +-oo, applied where a limit was passed through
/// them: log(+oo) = +oo, log(oo) = oo, e^(+-oo) = +oo, 0, atan(+-oo) = +-pi/2, ...
fn at_infinity(e: &Expr) -> Expr {
    let e = map(e, &mut |c| at_infinity(c));
    let (plus, minus) = (|x: &Expr| x.is_const(Const::Infinity), |x: &Expr| x.is_const(Const::MinusInfinity));
    match &e.kind {
        Kind::Fun(Fun::Log, a) if plus(&a[0]) => infinity(),
        // |log z| >= log |z|
        Kind::Fun(Fun::Log, a) if a[0].is_const(Const::UnsignedInfinity) => constant(Const::UnsignedInfinity),
        Kind::Fun(Fun::Atan, a) if plus(&a[0]) => div(&pi(), &int(2)),
        Kind::Fun(Fun::Atan, a) if minus(&a[0]) => neg(&div(&pi(), &int(2))),
        Kind::Fun(Fun::Sinh, a) if plus(&a[0]) || minus(&a[0]) => a[0].clone(),
        Kind::Fun(Fun::Cosh, a) if plus(&a[0]) || minus(&a[0]) => infinity(),
        Kind::Fun(Fun::Tanh, a) if plus(&a[0]) => int(1),
        Kind::Fun(Fun::Tanh, a) if minus(&a[0]) => int(-1),
        Kind::Pow(b, n) if b.is_const(Const::E) && plus(n) => infinity(),
        Kind::Pow(b, n) if b.is_const(Const::E) && minus(n) => int(0),
        _ => e,
    }
}

fn is_finite_value(e: &Expr) -> bool {
    !e.is_infinite() && !e.is_const(Const::Undefined) && !has_infinity(e)
}

fn has_infinity(e: &Expr) -> bool {
    e.is_infinite() || e.is_const(Const::Undefined) || e.children().iter().any(has_infinity)
}

fn has_undefined(e: &Expr) -> bool {
    e.is_const(Const::Undefined) || e.children().iter().any(has_undefined)
}

/// A term c*f(u)^2, f sin or cos, as each (c, f, u) it can be read as.
fn trig_squares(t: &Expr) -> Vec<(Expr, Fun, Expr)> {
    let factors = match &t.kind {
        Kind::Mul(m) => m.clone(),
        _ => vec![t.clone()],
    };
    let mut out = vec![];
    for (i, p) in factors.iter().enumerate() {
        if let Kind::Pow(b, k) = &p.kind {
            if let (Kind::Fun(f @ (Fun::Sin | Fun::Cos), a), Some(2)) = (&b.kind, k.as_i64()) {
                if a.len() == 1 {
                    let rest: Vec<Expr> = factors.iter().enumerate().filter(|(j, _)| *j != i).map(|(_, q)| q.clone()).collect();
                    out.push((mul(rest), f.clone(), a[0].clone()));
                }
            }
        }
    }
    out
}

/// An argument defined everywhere: numbers, symbols, finite constants, sums, products, positive integer powers,
/// sin, cos and exp of such (no division, no log or other function undefined somewhere). The identity is only
/// applied to a pair whose argument is plain: an argument undefined everywhere, such as 1/0 or log(0) in disguise,
/// leaves the sum undefined.
fn plain(u: &Expr) -> bool {
    match &u.kind {
        Kind::Num(_) | Kind::Sym(_) => true,
        Kind::Const(c) => matches!(c, Const::Pi | Const::E | Const::EulerGamma | Const::Log2),
        Kind::Add(v) | Kind::Mul(v) => v.iter().all(plain),
        // (exp(a) is e^a)
        Kind::Pow(b, p) if b.is_const(Const::E) => plain(p),
        Kind::Pow(b, p) => p.as_int().is_some_and(|n| num_traits::Signed::is_positive(&n)) && plain(b),
        Kind::Fun(Fun::Sin | Fun::Cos, a) => a.iter().all(plain),
        _ => false,
    }
}

/// The terms i, j of a sum that are c*sin(u)^2 and c*cos(u)^2 (the same c and u), and their c, the first such pair
/// (with u plain and, if x is given, depending on x).
fn pythagorean_pair(v: &[Expr], x: Option<&str>) -> Option<(usize, usize, Expr)> {
    let sq: Vec<Vec<(Expr, Fun, Expr)>> = v.iter().map(trig_squares).collect();
    for (i, si) in sq.iter().enumerate() {
        for (c, f, u) in si {
            if *f != Fun::Sin || x.is_some_and(|x| !depends(u, x)) || !plain(u) || divides_by_zero(u) {
                continue;
            }
            for (j, sj) in sq.iter().enumerate() {
                if j != i && sj.iter().any(|(d, g, w)| *g == Fun::Cos && d == c && w == u) {
                    return Some((i, j, c.clone()));
                }
            }
        }
    }
    None
}

/// e with c*sin(u)^2 + c*cos(u)^2 replaced by c in every sum, nothing else rewritten or expanded.
fn pythagoras_pairs(e: &Expr) -> Expr {
    let e = map(e, &mut |c| pythagoras_pairs(c));
    let Kind::Add(v) = &e.kind else { return e };
    let mut v = v.clone();
    while let Some((i, j, c)) = pythagorean_pair(&v, None) {
        let (hi, lo) = if i > j { (i, j) } else { (j, i) };
        v.remove(hi);
        v.remove(lo);
        v.push(c);
    }
    add(v)
}

/// The shape the identity sin(u)^2 + cos(u)^2 = 1 is tried on, kept to Sage's: a sum with terms c*sin(u)^2 and
/// c*cos(u)^2 (u depending on x), of bounded size, no tan, cot, sec or csc depending on x, and an integer power past
/// a square only of a trigonometric function or a bare symbol, of at most the 16th degree.
fn identity_rewrite_shape(e: &Expr, v: &[Expr], x: &str) -> bool {
    const MAX_SIZE: usize = 200;
    fn trig(b: &Expr) -> bool {
        matches!(&b.kind, Kind::Fun(Fun::Sin | Fun::Cos | Fun::Tan | Fun::Cot | Fun::Sec | Fun::Csc, _))
    }
    fn powers_ok(e: &Expr, x: &str) -> bool {
        match &e.kind {
            Kind::Pow(b, p) => {
                // (the degree as an unsigned magnitude: no overflow at i64::MIN)
                if let Some(k) = p.as_int().map(|n| num_traits::ToPrimitive::to_u64(&n.magnitude()).unwrap_or(u64::MAX)) {
                    if k > 2 && !(k <= 16 && (trig(b) || b.as_sym().is_some())) {
                        return false;
                    }
                }
            }
            Kind::Fun(Fun::Tan | Fun::Cot | Fun::Sec | Fun::Csc, _) if depends(e, x) => return false,
            _ => {}
        }
        e.children().iter().all(|c| powers_ok(c, x))
    }
    crate::simplify::size(e) <= MAX_SIZE && pythagorean_pair(v, Some(x)).is_some() && powers_ok(e, x)
}

/// A power of something zero, or that the identity makes zero, whose exponent is not known to be a positive number
/// (so possibly negative: a division by zero).
fn divides_by_zero(e: &Expr) -> bool {
    if let Kind::Pow(b, p) = &e.kind {
        if !p.as_num().is_some_and(|n| n.is_positive()) && (b.is_zero() || pythagoras_pairs(b).is_zero()) {
            return true;
        }
    }
    e.children().iter().any(divides_by_zero)
}

fn lim(e: &Expr, x: &str, a: &Expr, dir: Dir, depth: u32) -> R<Expr> {
    sagebrush_interrupt::check();

    if depth > 40 {
        return fail("limit: too deep");
    }
    if !depends(e, x) {
        return Ok(e.clone());
    }
    // (gamma at a pole, before anything substitutes there)
    if depth == 0 && gamma_pole(e, x, a) {
        if let Some(v) = crate::gruntz::gruntz(e, x, a, dir) {
            return Ok(v);
        }
    }
    // 1. continuity: plug in (finite points)
    if is_finite_value(a) {
        if let Some(v) = continuous_value(e, x, a) {
            return Ok(v);
        }
    }
    // (gamma off its poles, before a power series, whose gamma terms grow fast;
    // and high powers, whose series has as many terms to go through)
    if depth == 0 && has_gamma(e, x) || has_power(e, x, HIGH_POWER) {
        if let Some(v) = crate::gruntz::gruntz(e, x, a, dir) {
            return Ok(v);
        }
    }
    // at +oo: products of powers, logs and exponentials by their growth,
    // and sums by their dominant term
    if a.is_const(Const::Infinity) {
        if let Some(v) = growth_limit(e, x) {
            return Ok(v);
        }
    }
    // 2. series at the point (not across a branch cut: the expansion is
    // that of one side)
    if !(is_finite_value(a) && crosses_cut(e, x, a)) && !slow_series(e, x, a) {
        if let Ok(Some(v)) = series_limit(e, x, a, dir) {
            return Ok(v);
        }
    }
    // 3. real functions of exponentials, logarithms and powers, and jumps, by
    // their fastest varying part (before L'Hopital's rule below, whose
    // quotients can grow without end)
    if depth == 0 {
        if let Some(v) = crate::gruntz::gruntz(e, x, a, dir) {
            return Ok(v);
        }
    }
    // 4. structure
    match &e.kind {
        Kind::Pow(b, p) if !depends(p, x) => {
            let l = lim(b, x, a, dir, depth + 1)?;
            // the exponent's certified sign (a double's decides nothing)
            let pv = const_sign(p);
            if l.is_const(Const::Infinity) {
                match pv {
                    Some(1) => return Ok(infinity()),
                    Some(-1) => return Ok(zero()),
                    _ => {}
                }
            }
            if l.is_zero() && pv == Some(-1) {
                // +oo only for a base certified positive beside the point; an
                // integer power of a negative base by its parity; else complex
                // infinity (1/sqrt(x) from the left was +oo, the systematic
                // review's R2-SYMCALC-F2)
                let sb = eventual_sign(b, x, a, dir, 0);
                return Ok(match (sb, p.as_i64()) {
                    (Some(1), _) => infinity(),
                    (Some(-1), Some(k)) => if k % 2 == 0 { infinity() } else { constant(Const::MinusInfinity) },
                    _ => constant(Const::UnsignedInfinity),
                });
            }
            if is_finite_value(&l) {
                // a fractional power at its branch cut: only along it
                if !p.as_rat().map_or(false, |q| q.is_integer()) && !l.is_zero() && !crate::domain::off_cut(crate::domain::Cut::NonPositive, &l) && !real_near(b, x, a, dir) {
                    // b^p = |l|^p e^(+-i pi p) from one side of the axis
                    if let Some(s) = side_of_cut(b, x, a, dir, &l) {
                        // e^(i pi p) as cos + i sin (exact at rational multiples of pi)
                        let t = mul(vec![int(s as i64), pi(), p.clone()]);
                        let phase = add2(&fun1(Fun::Cos, &t), &mul2(&num(crate::num::Num::i()), &fun1(Fun::Sin, &t)));
                        return Ok(mul2(&pow(&neg(&l), p), &phase));
                    }
                    return fail("limit: a fractional power's base tends to its branch cut");
                }
                return Ok(pow(&l, p));
            }
        }
        Kind::Pow(b, p) if depends(p, x) => {
            // b^p = exp(p log b)
            let l = lim(&mul2(p, &log(b)), x, a, dir, depth + 1)?;
            return exp_limit_checked(&l);
        }
        Kind::Add(v) => {
            let mut ls = vec![];
            for t in v {
                match lim(t, x, a, dir, depth + 1) {
                    Ok(l) => ls.push(settle(l)),
                    Err(err) => {
                        // x + sin(x): what is left of bounded terms decides,
                        // when it is infinite
                        if let Some(l) = unbounded_part(e, x).filter(|_| a.is_infinite() || crate::domain::real_const(a)).and_then(|u| rest_infinite(&u, x, a, dir, depth)) {
                            if l.is_const(Const::Infinity) || l.is_const(Const::MinusInfinity) {
                                return Ok(l);
                            }
                        }
                        // (terms that have no limit apart can have one together: sin(x)^2 + cos(x)^2 is 1, as Sage
                        // finds; tried once, the pairs c*sin(u)^2 + c*cos(u)^2 replaced by c and nothing expanded,
                        // before the term's refusal stands; only in Sage's shape, and never when a denominator is, or
                        // the identity makes it, identically zero: the sum is then undefined)
                        if !identity_rewrite_shape(e, v, x) || divides_by_zero(e) {
                            return Err(err);
                        }
                        let s = pythagoras_pairs(e);
                        if s != *e && (has_infinity(e) || !has_infinity(&s)) {
                            return lim(&s, x, a, dir, depth + 1).map_err(|_| err);
                        }
                        return Err(err);
                    }
                }
            }
            // the varying bounded terms, which have limits here, apart from the rest
            let apart = |ls: &[Expr]| -> Option<Expr> {
                let l = rest_limit(&unbounded_part(e, x)?, x, a, dir)?;
                if !is_finite_value(&l) {
                    return Some(l);
                }
                let of_bounded = v.iter().zip(ls).filter(|(t, _)| depends(t, x) && bounded(t, x)).map(|(_, l)| l.clone());
                Some(add(std::iter::once(l).chain(of_bounded).collect()))
            };
            match sum_of_limits(ls.clone()) {
                Some(s) if !s.is_const(Const::Undefined) => return Ok(s),
                s => match apart(&ls) {
                    Some(l) => return Ok(l),
                    None if s.is_none() => return fail("limit: the signs of infinite terms are not established"),
                    None => {}
                },
            }
            // oo - oo: one fraction, then L'Hopital
            let (n, d) = together(e);
            return quotient_limit(&n, &d, x, a, dir, depth + 1);
        }
        Kind::Mul(v) => {
            // a bounded factor times something that goes to 0
            let (bd, rest): (Vec<Expr>, Vec<Expr>) = v.iter().cloned().partition(|f| bounded(f, x) && depends(f, x));
            if !bd.is_empty() && !rest.is_empty() {
                if let Ok(l) = lim(&mul(rest), x, a, dir, depth + 1) {
                    if l.is_zero() {
                        return Ok(zero());
                    }
                }
            }
            let (n, d) = together(e);
            if !d.is_one() && depends(&d, x) {
                return quotient_limit(&n, &d, x, a, dir, depth + 1);
            }
            // a product: limits of the factors; 0*oo becomes f/(1/g)
            let mut ls = vec![];
            for f in v {
                ls.push(lim(f, x, a, dir, depth + 1)?);
            }
            let zero_i = ls.iter().position(|l| l.is_zero());
            let inf_i = ls.iter().position(|l| l.is_infinite());
            if let (Some(i), Some(j)) = (zero_i, inf_i) {
                let rest: Vec<Expr> = v.iter().enumerate().filter(|(k, _)| *k != i && *k != j).map(|(_, f)| f.clone()).collect();
                // which goes on top: try putting the infinite factor's
                // reciprocal in the denominator, and the other way
                let f = &v[i];
                let g = &v[j];
                let is_exp = |e: &Expr| matches!(&e.kind, Kind::Pow(b, _) if b.is_const(Const::E));
                // the exponential goes in the denominator: x e^(-x) = x/e^x
                let (first, second) = if is_exp(f) { ((g, f), (f, g)) } else { ((f, g), (g, f)) };
                let q = match quotient_limit(first.0, &recip(first.1), x, a, dir, depth + 1) {
                    Ok(q) => q,
                    Err(_) => quotient_limit(second.0, &recip(second.1), x, a, dir, depth + 1)?,
                };
                return Ok(mul2(&q, &lim(&mul(rest), x, a, dir, depth + 1)?));
            }
            return Ok(mul(ls));
        }
        Kind::Fun(f, args) if args.len() == 1 => {
            let l = lim(&args[0], x, a, dir, depth + 1)?;
            // log(0+) = -oo only from the positive side (the fourth review's
            // U6): |log u| >= -log |u|, complex infinity otherwise
            if *f == Fun::Log && l.is_zero() {
                return Ok(if eventual_sign(&args[0], x, a, dir, 0) == Some(1) { constant(Const::MinusInfinity) } else { constant(Const::UnsignedInfinity) });
            }
            // at a point of a branch cut or jump the function is continuous
            // only along the cut, for a real argument (and never at a jump):
            // the limit is certified off it or not given (the fifth
            // review's V4, V5)
            if let Some((cut, _)) = crate::domain::cut_of(e) {
                if is_finite_value(&l) && !crate::domain::off_cut(cut, &l) && !(crate::domain::along_cut_ok(e, cut, &l) && real_near(&args[0], x, a, dir)) {
                    // log from one side of the negative axis
                    if *f == Fun::Log {
                        if let Some(s) = side_of_cut(&args[0], x, a, dir, &l) {
                            return Ok(add2(&log(&neg(&l)), &mul(vec![int(s as i64), num(crate::num::Num::i()), pi()])));
                        }
                    }
                    return fail(format!("limit: the argument of {} tends to its branch cut or jump", crate::to_string(e)));
                }
            }
            // at a pole (tan, sec, tanh, ... with their denominator not
            // certified nonzero there): as a quotient, signed by the side
            // (tanh(x + I pi/2) at 0 was tanh(I pi/2), R2-SYMCALC-F8)
            if is_finite_value(&l) {
                if let Some((num_f, den_f)) = crate::domain::pole_parts(f) {
                    let dv = crate::simplify::simplify_full(&fun1(den_f.clone(), &l));
                    if !crate::domain::certified_nonzero(&dv) {
                        let u = &args[0];
                        let n = num_f.map_or_else(one, |g| fun1(g, u));
                        return quotient_limit(&n, &fun1(den_f, u), x, a, dir, depth + 1);
                    }
                }
            }
            return fun_at(f, &l);
        }
        _ => {}
    }
    fail(format!("limit of {} not found", crate::to_string(e)))
}

/// An infinity times constants of certain sign (-2*oo/pi) as the signed
/// infinity it is: beside another one, a sum would lose its sign.
fn settle(l: Expr) -> Expr {
    let Kind::Mul(v) = &l.kind else { return l };
    let (inf, rest): (Vec<&Expr>, Vec<&Expr>) = v.iter().partition(|f| f.is_const(Const::Infinity) || f.is_const(Const::MinusInfinity));
    if inf.is_empty() {
        return l;
    }
    let mut s = if inf.iter().filter(|f| f.is_const(Const::MinusInfinity)).count() % 2 == 0 { 1 } else { -1 };
    for f in rest {
        match crate::domain::const_sign(f) {
            Some(t) if t != 0 => s *= t,
            _ => return l,
        }
    }
    if s > 0 { infinity() } else { constant(Const::MinusInfinity) }
}

/// e = C x^p log(x)^q e^(r(x)) (r a polynomial without constant term):
/// (C, (deg r, the coefficients of r from x^deg down to x, p, q)) as a
/// growth key at +oo, exactly.  (All of r: e^(x^2 + x) beats e^(x^2).)
type Key = (i64, Vec<Expr>, Expr, Expr);

fn growth(e: &Expr, x: &str) -> Option<(Expr, Key)> {
    let fs = match &e.kind {
        Kind::Mul(v) => v.clone(),
        _ => vec![e.clone()],
    };
    let (mut c, mut r, mut p, mut q) = (vec![], zero(), zero(), zero());
    for f in fs {
        if !depends(&f, x) {
            c.push(f);
            continue;
        }
        let (b, k) = base_exp(&f);
        if b.is_const(Const::E) {
            r = add2(&r, &k);
            continue;
        }
        // b^k = e^(k log b) for a constant b certified positive (2^x: its
        // limits went through the expansion of 2^(1/t) at t = 0, seconds
        // per step of L'Hopital's rule)
        if !depends(&b, x) && depends(&k, x) && crate::domain::real_const(&b) && const_sign(&b) == Some(1) {
            r = add2(&r, &mul2(&k, &log(&b)));
            continue;
        }
        if depends(&k, x) || !crate::domain::real_const(&k) {
            return None;
        }
        match &b.kind {
            Kind::Sym(s) if &**s == x => p = add2(&p, &k),
            Kind::Fun(Fun::Log, a) if a[0].as_sym() == Some(x) => q = add2(&q, &k),
            _ => return None,
        }
    }
    let rc = crate::poly::coeffs(&r, x)?;
    if rc.iter().any(|t| depends(t, x)) {
        return None;
    }
    let deg = rc.len() as i64 - 1;
    let (deg, lead) = if deg >= 1 { (deg, (1..=deg as usize).rev().map(|i| rc[i].clone()).collect()) } else { (0, vec![]) };
    // the constant part of r is a constant factor
    c.push(exp(&rc[0]));
    Some((mul(c), (deg, lead, p, q)))
}

/// The certified order of real constants a, b; None if not established.
fn cmp_const(a: &Expr, b: &Expr) -> Option<std::cmp::Ordering> {
    Some(const_sign(&sub(a, b))?.cmp(&0))
}

fn key_cmp(a: &Key, b: &Key) -> Option<std::cmp::Ordering> {
    use std::cmp::Ordering::Equal;
    // e^(c x^k) beats x^p beats log(x)^q
    let ea = if a.0 > 0 { a.0 * const_sign(&a.1[0])? as i64 } else { 0 };
    let eb = if b.0 > 0 { b.0 * const_sign(&b.1[0])? as i64 } else { 0 };
    let o = ea.cmp(&eb);
    if o != Equal {
        return Some(o);
    }
    if a.0 == b.0 && a.0 > 0 {
        // the exponents' difference: its first nonzero coefficient decides
        for (x, y) in a.1.iter().zip(&b.1) {
            let o = cmp_const(x, y)?;
            if o != Equal {
                return Some(o);
            }
        }
    }
    let o = cmp_const(&a.2, &b.2)?;
    if o != Equal {
        return Some(o);
    }
    cmp_const(&a.3, &b.3)
}

fn growth_limit(e: &Expr, x: &str) -> Option<Expr> {
    let (n, d) = together(e);
    let terms = |t: &Expr| -> Option<Vec<(Expr, Key)>> {
        let ex = crate::expand::expand(t);
        let v = match &ex.kind {
            Kind::Add(v) => v.clone(),
            _ => vec![ex.clone()],
        };
        v.iter().map(|u| growth(u, x)).collect()
    };
    // the dominant term of a sum (unique and certified), else None
    let dominant = |ts: Vec<(Expr, Key)>| -> Option<(Expr, Key)> {
        let mut best: Option<(Expr, Key)> = None;
        let mut tie = false;
        for t in ts {
            match &best {
                None => best = Some(t),
                Some(b) => match key_cmp(&t.1, &b.1)? {
                    std::cmp::Ordering::Greater => {
                        best = Some(t);
                        tie = false;
                    }
                    std::cmp::Ordering::Equal => tie = true,
                    _ => {}
                },
            }
        }
        if tie { None } else { best }
    };
    let (cn, kn) = dominant(terms(&n)?)?;
    let (cd, kd) = dominant(terms(&d)?)?;
    // only when exponentials or logs are involved (polynomials: as before)
    if kn.0 == 0 && kd.0 == 0 && kn.3.is_zero() && kd.3.is_zero() {
        return None;
    }
    let ratio = div(&cn, &cd);
    Some(match key_cmp(&kn, &kd)? {
        std::cmp::Ordering::Less => zero(),
        std::cmp::Ordering::Greater => match const_sign(&ratio)? {
            1 => infinity(),
            -1 => constant(Const::MinusInfinity),
            _ => return None,
        },
        std::cmp::Ordering::Equal => ratio,
    })
}

fn exp_limit(l: &Expr) -> Expr {
    if l.is_const(Const::Infinity) {
        infinity()
    } else if l.is_const(Const::MinusInfinity) {
        zero()
    } else {
        exp(l)
    }
}

/// exp_limit, refusing an infinity of unknown direction (e^(c oo) with the
/// sign of c not established is not a value).
fn exp_limit_checked(l: &Expr) -> R<Expr> {
    if has_infinity(l) && !l.is_const(Const::Infinity) && !l.is_const(Const::MinusInfinity) {
        return fail(format!("limit: the exponent tends to {}", crate::to_string(l)));
    }
    Ok(exp_limit(l))
}

/// u -> l, a certified negative real, from the side of the negative real
/// axis given by the established sign of Im u near a (the same on both sides
/// for a two-sided limit): +-1, or None.
fn side_of_cut(u: &Expr, x: &str, a: &Expr, dir: Dir, l: &Expr) -> Option<i32> {
    let (re, im) = crate::domain::complex_encl(l)?;
    if !(im.0 == 0.0 && im.1 == 0.0 && re.1 < 0.0) {
        return None;
    }
    let side = |d: Dir| -> Option<i32> {
        let (_, q) = re_im(u, x, a, d)?;
        eventual_sign(&q, x, a, d, 0)
    };
    match dir {
        Dir::Both => {
            let (m, p) = (side(Dir::Minus)?, side(Dir::Plus)?);
            (m == p).then_some(p)
        }
        d => side(d),
    }
}

/// Whether e's own cut or jump (domain::cut_of) is no obstacle at the
/// point: its argument free of x, real for real x with a cut met only along
/// the real axis, or its value there certified off the cut.
fn cut_ok(e: &Expr, x: &str, rules: &[(Expr, Expr)]) -> bool {
    let Some((cut, u)) = crate::domain::cut_of(e) else { return true };
    if !depends(u, x) {
        return true;
    }
    let v = subs(u, rules);
    crate::domain::off_cut(cut, &v) || crate::domain::real_everywhere(u, x) && crate::domain::along_cut_ok(e, cut, &v)
}

/// Whether some part of e meets its branch cut or jump at a (cut_ok fails):
/// a series there is one side's.
fn crosses_cut(e: &Expr, x: &str, a: &Expr) -> bool {
    if !depends(e, x) {
        return false;
    }
    !cut_ok(e, x, &[(sym(x), a.clone())]) || e.children().iter().any(|c| crosses_cut(c, x, a))
}

/// A function at a limit point (continuous functions; values at infinity).
fn fun_at(f: &Fun, l: &Expr) -> R<Expr> {
    let pinf = l.is_const(Const::Infinity);
    let minf = l.is_const(Const::MinusInfinity);
    Ok(match f {
        Fun::Log if pinf => infinity(),
        Fun::Log if l.is_zero() => constant(Const::MinusInfinity),
        Fun::Atan if pinf => div(&pi(), &int(2)),
        Fun::Atan if minf => neg(&div(&pi(), &int(2))),
        Fun::Tanh if pinf => one(),
        Fun::Tanh if minf => int(-1),
        Fun::Sinh | Fun::Asinh if pinf || minf => l.clone(),
        Fun::Cosh if pinf || minf => infinity(),
        Fun::Erf if pinf => one(),
        Fun::Erf if minf => int(-1),
        Fun::Erfc if pinf => zero(),
        Fun::Erfc if minf => int(2),
        Fun::Erfi if pinf || minf => l.clone(),
        Fun::ExpIntegralE1 if pinf => zero(),
        Fun::LogGamma | Fun::Gamma | Fun::Psi | Fun::Ei if pinf => infinity(),
        Fun::Zeta if pinf => one(),
        Fun::Sin | Fun::Cos if pinf || minf => return fail("limit does not exist (the function oscillates)"),
        // a function at an infinity no rule above covers (sin of complex
        // infinity, ...): not a value to compute with (0 sin(oo) became 0)
        _ if has_infinity(l) => return fail(format!("limit of {} at {} not found", f.name(), crate::to_string(l))),
        _ => fun1(f.clone(), l),
    })
}

/// lim n/d by its form: substitution, then L'Hopital for 0/0 and oo/oo.
fn quotient_limit(n: &Expr, d: &Expr, x: &str, a: &Expr, dir: Dir, depth: u32) -> R<Expr> {
    if depth > 40 {
        return fail("limit: L'Hopital's rule did not converge");
    }
    let ld = settle(lim(d, x, a, dir, depth + 1)?);
    if ld.is_infinite() && bounded(n, x) {
        return Ok(zero());
    }
    let ln = settle(lim(n, x, a, dir, depth + 1)?);
    let zero_zero = ln.is_zero() && ld.is_zero();
    // (b*oo is infinite too)
    let infinite = |l: &Expr| has_infinity(l) && !has_undefined(l);
    if has_undefined(&ln) && infinite(&ld) {
        return fail("limit: the numerator has no limit");
    }
    let inf_inf = infinite(&ln) && infinite(&ld);
    // a limit that is 0 without being written 0 (sin(1)^2 + cos(1)^2 - 1) is
    // 0/0; c/0 is an infinity only for c certified nonzero (a/x for a
    // parameter a: the systematic review's R2-SYMCALC-F7)
    if ld.is_zero() && !ln.is_zero() && !ln.is_infinite() && !crate::domain::certified_nonzero(&ln) {
        if free_symbols(&ln).is_empty() && crate::simplify::simplify_full(&ln).is_zero() {
            return quotient_limit(&crate::expand::expand(&sub(n, &ln)), d, x, a, dir, depth + 1);
        }
        return fail(format!("limit: the numerator's limit {} is not established to be nonzero", crate::to_string(&ln)));
    }
    if !(zero_zero || inf_inf) {
        if ld.is_zero() {
            // c/0: an infinity, signed by the side
            return Ok(signed_infinity(n, d, x, a, dir, &ln));
        }
        if infinite(&ld) {
            return Ok(zero());
        }
        return Ok(settle(div(&ln, &ld)));
    }
    // (x + sin(x))/x: bounded terms beside an infinite denominator, or in it,
    // change nothing: n/d = (n0 + b)/(d0 + c) with b/d0 and c/d0 -> 0
    // (sin(x) has no limit for L'Hopital's rule to find)
    let (n0, d0) = if inf_inf && real_near(n, x, a, dir) && real_near(d, x, a, dir) { (unbounded_part(n, x), unbounded_part(d, x)) } else { (None, None) };
    // (and 2^x/e^sqrt(x), whose derivatives only grow)
    let less = n0.is_some() || d0.is_some();
    let rest = div(&n0.unwrap_or_else(|| n.clone()), &d0.unwrap_or_else(|| d.clone()));
    if let Some(l) = rest_limit(&rest, x, a, dir) {
        return Ok(l);
    }
    // (((1 + x)^100 + sin(x))/x^100: the other rules, still without the
    // bounded terms, whose derivatives have no limit)
    if less {
        return lim(&rest, x, a, dir, depth + 1);
    }
    let dn = simplify_rational(&diff(n, x));
    let dd = simplify_rational(&diff(d, x));
    let q = simplify_rational(&div(&dn, &dd));
    // (a quotient whose derivatives only grow: sinh(x)/e^x had no answer in
    // minutes)
    if crate::simplify::size(&q) > MAX_QUOTIENT {
        return fail("limit: L'Hopital's rule did not converge");
    }
    lim(&q, x, a, dir, depth + 1)
}

fn signed_infinity(n: &Expr, d: &Expr, x: &str, a: &Expr, dir: Dir, _ln: &Expr) -> Expr {
    // the sign of n/d just beside a, established (eventual_sign), not
    // sampled: otherwise complex infinity, which is still true
    let side = |s: Dir| -> Option<i32> { Some(eventual_sign(n, x, a, s, 0)? * eventual_sign(d, x, a, s, 0)?) };
    let signed = |s: Option<i32>| match s {
        Some(1) => infinity(),
        Some(-1) => constant(Const::MinusInfinity),
        _ => constant(Const::UnsignedInfinity),
    };
    match dir {
        Dir::Both => match (side(Dir::Minus), side(Dir::Plus)) {
            (Some(l), Some(r)) if l == r => signed(Some(r)),
            _ => constant(Const::UnsignedInfinity),
        },
        d => signed(side(d)),
    }
}

/// The limit from the leading term of the expansion at a.
fn series_limit(e: &Expr, x: &str, a: &Expr, dir: Dir) -> R<Option<Expr>> {
    let xs = sym(x);
    let mut avoid = free_symbols(e);
    avoid.extend(free_symbols(a));
    let tn = fresh("__limit_t", &avoid);
    let t = sym(&tn);
    let (shifted, dir) = if a.is_const(Const::Infinity) {
        (subs(e, &[(xs.clone(), recip(&t))]), Dir::Plus)
    } else if a.is_const(Const::MinusInfinity) {
        (subs(e, &[(xs.clone(), neg(&recip(&t)))]), Dir::Plus)
    } else {
        (subs(e, &[(xs.clone(), add2(a, &t))]), dir)
    };
    let s = if dir == Dir::Plus { crate::series::series_right(&shifted, &tn, 4)? } else { series(&shifted, &tn, 4)? };
    if s.c.is_empty() {
        return Ok(Some(zero()));
    }
    let c0 = s.c[0].clone();
    if depends(&c0, &tn) || has_infinity(&c0) {
        return Ok(None);
    }
    if s.v > 0 {
        return Ok(Some(zero()));
    }
    if s.v == 0 {
        return Ok(Some(c0));
    }
    // a pole of order -v: signed by the leading coefficient's certified
    // sign (a double's sign decides nothing), else complex infinity (|f|
    // grows without bound: still true)
    // (a coefficient that is 0 after all, unrecognized by the expansion,
    // means the order is wrong: no conclusion)
    // (a parameter's coefficient may be 0: a/x is no infinity at a = 0, the
    // systematic review's R2-SYMCALC-F7)
    let Some(c) = const_sign(&c0).filter(|&c| c != 0) else {
        if !crate::domain::certified_nonzero(&c0) {
            return Ok(None);
        }
        return Ok(Some(constant(Const::UnsignedInfinity)));
    };
    let c = c as f64;
    let odd = s.v % 2 != 0;
    Ok(Some(match dir {
        Dir::Plus => if c > 0.0 { infinity() } else { constant(Const::MinusInfinity) },
        Dir::Minus => if (c > 0.0) != odd { infinity() } else { constant(Const::MinusInfinity) },
        Dir::Both => {
            if odd {
                constant(Const::UnsignedInfinity)
            } else if c > 0.0 {
                infinity()
            } else {
                constant(Const::MinusInfinity)
            }
        }
    }))
}

#[cfg(test)]
mod sign_tests {
    use super::*;
    use crate::parse::parse;
    fn lim(e: &str, a: &str, dir: Dir) -> String {
        match try_limit(&parse(e), "x", &parse(a), dir) {
            Ok(v) => crate::to_string(&v),
            Err(_) => "not found".into(),
        }
    }
    #[test]
    fn signs_are_established_not_sampled() {
        // the third review's T5
        assert_eq!(lim("abs(x)", "1/10^20", Dir::Minus), "1/100000000000000000000");
        assert_eq!(lim("abs(x - 10^20)", "+Infinity", Dir::Both), "+Infinity");
        assert_eq!(lim("exp(-abs(x - 10^20))", "+Infinity", Dir::Both), "0");
        assert_eq!(lim("abs(x)/x", "0", Dir::Minus), "-1");
        assert_eq!(lim("abs(x)/x", "0", Dir::Plus), "1");
        assert_eq!(lim("abs(sin(x))/x", "0", Dir::Minus), "-1");
        assert_eq!(lim("abs(x^3 - x^2)/x^2", "0", Dir::Plus), "1");
        assert_eq!(lim("abs(1 - x)", "-Infinity", Dir::Both), "+Infinity");
    }

    #[test]
    fn fourth_review_cases() {
        // U1: abs of a constant terminates (and stays)
        assert_eq!(lim("abs(y)", "0", Dir::Both), "abs(y)");
        assert_eq!(lim("abs(y) + x", "0", Dir::Both), "abs(y)");
        assert_eq!(lim("abs(y)", "+Infinity", Dir::Both), "abs(y)");
        // U2: |1 + I x| is not 1 + I x
        for d in [Dir::Both, Dir::Plus, Dir::Minus] {
            let r = lim("(abs(1 + I*x) - 1)/x", "0", d);
            assert!(r == "0" || r == "not found", "{}", r);
        }
        // U4: the sign of sin(10^20 + 1) is not that of sin(1e20)
        let r = lim("abs(x + sin(10^20 + 1))", "0", Dir::Both);
        assert!(r == "abs(sin(100000000000000000001))" || r == "sin(100000000000000000001)" || r == "not found", "{}", r);
        // U5: sin(I x), cos(I x) are not bounded
        assert_ne!(lim("sin(I*x)/exp(x)", "+Infinity", Dir::Both), "0");
        assert_ne!(lim("cos(I*x)/exp(x)", "+Infinity", Dir::Both), "0");
        // U6: from below the branch cut
        assert_ne!(lim("log(-1 + I*x)", "0", Dir::Minus), "I*pi");
        assert_ne!(lim("sqrt(-1 + I*x)", "0", Dir::Minus), "I");
        assert_eq!(lim("I*x", "+Infinity", Dir::Both), "Infinity");
        let r = lim("log(-1 + I*x)", "0", Dir::Plus);
        assert!(r == "I*pi" || r == "not found", "{}", r);
    }

    /// The fifth review's V4 and V5: branch cuts and jumps by certified
    /// enclosures, for every function with one; the side's value or no
    /// limit, never the other side's.
    #[test]
    fn branch_cuts_by_enclosures() {
        let s = "sin(10^20 + 1)";
        for d in [Dir::Minus, Dir::Plus, Dir::Both] {
            for e in [format!("log(-{} + I*x)", s), format!("sqrt(-{} + I*x)", s), "atan(2*I + x)".into(), "asin(2 + I*x)".into(), "asinh(2*I + x)".into(), "atanh(2 + I*x)".into()] {
                assert_eq!(lim(&e, "0", d), "not found", "{} {:?}", e, d);
            }
        }
        assert_eq!(lim("log(-1 + I*x)", "0", Dir::Minus), "-I*pi");
        assert_eq!(lim("log(-2 + I*x)", "0", Dir::Plus), "I*pi + log(2)");
        assert_eq!(lim("log(-1 + I*x)", "0", Dir::Both), "not found");
        // a jump or a pole from one side, for a real argument: that side's value
        assert_eq!(lim("floor(x)", "0", Dir::Minus), "-1");
        assert_eq!(lim("floor(x)", "0", Dir::Plus), "0");
        assert_eq!(lim("floor(x)", "0", Dir::Both), "NaN");
        assert_eq!(lim("acot(x)", "0", Dir::Minus), "-1/2*pi");
        assert_eq!(lim("acot(x)", "0", Dir::Plus), "1/2*pi");
        assert_eq!(lim("acot(x)", "0", Dir::Both), "NaN");
        assert_eq!(lim("atanh(1 + x)", "0", Dir::Minus), "+Infinity");
        assert_eq!(lim("atanh(1 + x)", "0", Dir::Plus), "not found");
        assert_eq!(lim("atanh(1 + x)", "0", Dir::Both), "not found");
        // off the cuts, or along them for a real argument: values
        assert_eq!(lim("atan(x + 1)", "0", Dir::Both), "1/4*pi");
        assert_eq!(lim("asin(x + 1)", "0", Dir::Both), "1/2*pi");
        assert_eq!(lim("floor(x + 1/2)", "0", Dir::Both), "0");
        assert_eq!(lim("atan(x + I/2)", "0", Dir::Both), crate::to_string(&parse("atan(I/2)")));
        // a pole's sign from the certified sign of its coefficient
        let r = lim(&format!("{}/x^2", s), "0", Dir::Both);
        assert!(r == "Infinity" || r == "not found", "{}", r);
    }
}
