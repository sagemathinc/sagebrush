//! Printing as Sage prints symbolic expressions, and Sage-style LaTeX.
//!
//! The operands of sums and products are stored in a canonical order
//! (expr.rs); here they are written in the order of order.rs. A product
//! prints its negative powers as a denominator (1/2*x^2/y, 1/2/x,
//! (x + 1)/(x - 1)). One OrderCache serves a whole print, so each distinct
//! subexpression is worked on once.

use crate::expr::*;
use crate::func::{own_latex, shown_name};
use crate::num::Num;
use crate::order::OrderCache;

// ------------------------------------------------------------------ Sage strings

const P_ADD: u8 = 1;
const P_MUL: u8 = 2;
const P_NEG: u8 = 3;
const P_POW: u8 = 4;
const P_ATOM: u8 = 5;

pub fn to_string(e: &Expr) -> String {
    sage(e, &mut OrderCache::new()).0
}

/// A term or argument: a lone negative power prints as a fraction (1/x^2),
/// which Sage writes as x^(-2) only for a whole expression.
fn sage_inner(e: &Expr, o: &mut OrderCache) -> (String, u8) {
    if let Kind::Pow(b, x) = &e.kind {
        if x.as_num().map_or(false, |n| n.is_negative()) && !b.is_const(Const::E) {
            return print_mul(&[e.clone()], o);
        }
    }
    sage(e, o)
}

fn paren(s: (String, u8), need: u8) -> String {
    if s.1 < need {
        format!("({})", s.0)
    } else {
        s.0
    }
}

fn num_str(n: &Num) -> (String, u8) {
    let s = n.sage_str();
    let prec = match n {
        Num::Exact(a, b) => {
            if !b.is_zero_q() && !a.is_zero_q() {
                P_ADD
            } else if s.starts_with('-') {
                P_NEG
            } else if s.contains('/') || s.contains('*') {
                P_MUL
            } else {
                P_ATOM
            }
        }
        Num::Float(a, b, _) => {
            // (+infinity is grouped as a factor, as Sage: (+infinity)*x)
            // (and an exponent with a sign, as Sage: (1e+20)*x, (1.00000000000000e-20)*x, but
            // 1.00000000000000e20*x)
            if *a == 0.0 && *b != 0.0 && !s.starts_with('-') && !s[1..].contains(['+', '-']) {
                // a pure imaginary one is a product, as an exact one (Sage: 2.0*I*x)
                P_MUL
            } else if *b != 0.0 || *a == f64::INFINITY || s[1..].contains(['+', '-']) {
                P_ADD
            } else if s.starts_with('-') {
                P_NEG
            } else {
                P_ATOM
            }
        }
        // (as a float of RR: (+infinity)*x, (1.0000000000000000000000000000e-20)*x)
        Num::Mp(x) => {
            if x.sp == crate::mpnum::Sp::PosInf || s[1..].contains(['+', '-']) {
                P_ADD
            } else if s.starts_with('-') {
                P_NEG
            } else {
                P_ATOM
            }
        }
        // (as an element of CC: a pure imaginary one a product, 2.0000*I*x;
        // a sum, a negative imaginary one or a signed exponent grouped)
        Num::Mpc(z) => {
            if z.re.is_zero() && !z.im.is_zero() && !s.starts_with('-') && !s[1..].contains(['+', '-']) {
                P_MUL
            } else if !z.im.is_zero() || z.re.sp == crate::mpnum::Sp::PosInf || s[1..].contains(['+', '-']) {
                P_ADD
            } else if s.starts_with('-') {
                P_NEG
            } else {
                P_ATOM
            }
        }
    };
    (s, prec)
}

trait ZeroQ {
    fn is_zero_q(&self) -> bool;
}
impl ZeroQ for crate::num::Q {
    fn is_zero_q(&self) -> bool {
        use num_traits::Zero;
        self.is_zero()
    }
}

fn sage(e: &Expr, o: &mut OrderCache) -> (String, u8) {
    match &e.kind {
        Kind::Num(n) => num_str(n),
        Kind::Sym(s) => (s.to_string(), P_ATOM),
        Kind::Const(c) => (
            match c {
                Const::Pi => "pi",
                Const::E => "e",
                Const::EulerGamma => "euler_gamma",
                Const::Log2 => "log2",
                Const::Infinity => "+Infinity",
                Const::MinusInfinity => "-Infinity",
                Const::UnsignedInfinity => "Infinity",
                Const::Undefined => "NaN",
            }
            .to_string(),
            if matches!(c, Const::MinusInfinity) { P_NEG } else { P_ATOM },
        ),
        Kind::Add(v) => {
            let terms = o.sort_terms(v);
            let mut s = String::new();
            for (k, t) in terms.iter().enumerate() {
                sagebrush_interrupt::check();
                if k == 0 {
                    s.push_str(&paren(sage_inner(t, o), P_ADD));
                } else if let Kind::Num(n) = &t.kind {
                    // a number's own sign (x - 2*I + 1), as Sage prints it
                    let ns = num_str(n).0;
                    match ns.strip_prefix('-') {
                        Some(rest) => {
                            s.push_str(" - ");
                            s.push_str(rest);
                        }
                        None => {
                            s.push_str(" + ");
                            s.push_str(&ns);
                        }
                    }
                } else {
                    // the sign as the term prints it (a negated sum factor carries it: x - (y - 1)*z)
                    let ts = sage_inner(t, o);
                    match ts.0.strip_prefix('-') {
                        Some(rest) => {
                            s.push_str(" - ");
                            s.push_str(rest);
                        }
                        None => {
                            s.push_str(" + ");
                            s.push_str(&paren(ts, P_MUL));
                        }
                    }
                }
            }
            (s, P_ADD)
        }
        // ((I)*Infinity, an infinity in a direction, as Sage)
        Kind::Mul(v) if crate::infarith::directed(e).is_some() => (format!("({})*Infinity", sage(&v[0], o).0), P_ATOM),
        Kind::Mul(v) => print_mul(v, o),
        Kind::Pow(b, x) => print_pow(b, x, true, o),
        Kind::Fun(f, a) => (print_fun(f, a, o), P_ATOM),
        Kind::Rel(r, a, b) => {
            let op = match r {
                Rel::Eq => "==",
                Rel::Ne => "!=",
                Rel::Lt => "<",
                Rel::Le => "<=",
                Rel::Gt => ">",
                Rel::Ge => ">=",
            };
            (format!("{} {} {}", rel_side(a, o), op, rel_side(b, o)), 0)
        }
    }
}

/// A side of a relation as Sage prints it: in parentheses when it is a
/// non-integer rational, a non-real number other than I and -I, a float with
/// a signed exponent, or a single reciprocal 1/u (x == (1/2), x == (3*I),
/// x == (I + 1), (1/x) == 2, x == (1e+20); but x == 2/x, x == -1/x,
/// x == 1/(x*y), x == e^(-1) and x == 1.50000000000000 bare).
fn rel_side(e: &Expr, o: &mut OrderCache) -> String {
    use num_traits::{One, Zero};
    let s = sage(e, o).0;
    let wrap = match &e.kind {
        Kind::Num(Num::Exact(re, im)) => {
            if im.is_zero() {
                !re.is_integer()
            } else {
                !(re.is_zero() && (im.is_one() || *im == -crate::num::Q::one()))
            }
        }
        // a float in scientific notation with a signed exponent (Sage:
        // x == (1.00000000000000e-20), x == (1e+20); x == 1.00000000000000e20 bare)
        Kind::Num(Num::Float(_, im, _)) => *im != 0.0 || s.contains("e-") || s.contains("e+"),
        Kind::Num(Num::Mp(_)) => s.contains("e-") || s.contains("e+"),
        Kind::Num(Num::Mpc(x)) => !x.im.is_zero(),
        // a single reciprocal, but not e^(-1), which Sage prints e^(-1)
        Kind::Pow(b, x) => x.is_minus_one() && !b.is_const(Const::E) && s.starts_with("1/"),
        // -1/(1 - y), printed 1/(y - 1): Sage's form of it is the reciprocal
        // (y - 1)^(-1), in parentheses
        Kind::Mul(v) => {
            v.len() == 2
                && v[0].is_minus_one()
                && matches!(&v[1].kind, Kind::Pow(b, x) if x.is_minus_one() && !b.is_const(Const::E))
                && s.starts_with("1/(")
        }
        _ => false,
    };
    if wrap {
        format!("({})", s)
    } else {
        s
    }
}

fn distinct_symbols(a: &[Expr]) -> bool {
    a.iter().all(|x| matches!(x.kind, Kind::Sym(_))) && (0..a.len()).all(|i| (0..i).all(|j| a[i] != a[j]))
}

fn print_fun(f: &Fun, a: &[Expr], o: &mut OrderCache) -> String {
    let args: Vec<String> = a.iter().map(|x| sage_inner(x, o).0).collect();
    match f {
        Fun::Deriv(name, idx) => {
            let name = shown_name(name);
            // diff(f(x, y), x) when the arguments are distinct symbols, else
            // D[0](f)(r*cos(ph), r*sin(ph)), as Sage prints them
            if distinct_symbols(a) {
                format!("diff({}({}), {})", name, args.join(", "), idx.iter().map(|i| a.get(*i as usize).map(to_string).unwrap_or_default()).collect::<Vec<_>>().join(", "))
            } else {
                let ix: Vec<String> = idx.iter().map(|i| i.to_string()).collect();
                format!("D[{}]({})({})", ix.join(", "), name, args.join(", "))
            }
        }
        _ => format!("{}({})", f.name(), args.join(", ")),
    }
}

fn print_pow(b: &Expr, x: &Expr, alone: bool, o: &mut OrderCache) -> (String, u8) {
    if let Some(n) = x.as_num() {
        if let Some(r) = n.as_rat() {
            let half = crate::num::qr(1, 2);
            if *r == half {
                return (format!("sqrt({})", sage(b, o).0), P_ATOM);
            }
            if alone && *r == -half {
                return (format!("1/sqrt({})", sage(b, o).0), P_MUL);
            }
            if alone && *r == crate::num::q(-1) {
                return (format!("1/{}", paren(sage(b, o), P_POW)), P_MUL);
            }
        }
    }
    let base = if b.is_const(Const::E) { "e".to_string() } else { paren(sage(b, o), P_POW + 1) };
    let ex = sage(x, o);
    let ex = if ex.1 >= P_ATOM && !ex.0.starts_with('-') { ex.0 } else { format!("({})", ex.0) };
    (format!("{}^{}", base, ex), P_POW)
}

/// Whether a sum is written with a minus sign at its beginning.
fn leads_negative(e: &Expr, o: &mut OrderCache) -> bool {
    match &e.kind {
        Kind::Add(v) => o.sort_terms(v).first().is_some_and(|t| split_coeff(t).0.looks_negative()),
        _ => false,
    }
}

/// A product: coefficient, numerator factors, then "/" and the denominator.
fn print_mul(v: &[Expr], o: &mut OrderCache) -> (String, u8) {
    let mut coeff = Num::one();
    let mut numer: Vec<Expr> = vec![];
    let mut denom: Vec<Expr> = vec![];
    for f in v {
        if let Kind::Num(n) = &f.kind {
            coeff = coeff.mul(n);
            continue;
        }
        let (b, x) = base_exp(f);
        if x.as_num().map_or(false, |n| n.is_negative()) {
            denom.push(pow(&b, &neg(&x)));
        } else {
            numer.push(f.clone());
        }
    }

    // a sum factor led by a negative term prints negated, its sign pulled out
    // (Sage: -(x - 1)/y, -(2/x - 3)/(y - 1/x); render only, the expression is unchanged)
    for f in numer.iter_mut().chain(denom.iter_mut()) {
        if matches!(f.kind, Kind::Add(_)) {
            if leads_negative(f, o) {
                *f = neg(f);
                coeff = coeff.neg();
            }
        }
    }
    let (numer, denom) = (o.sort_factors(&numer), o.sort_factors(&denom));
    let fac = |f: &Expr, o: &mut OrderCache| -> String {
        match &f.kind {
            Kind::Pow(b, x) => paren(print_pow(b, x, false, o), P_MUL),
            _ => paren(sage(f, o), P_MUL),
        }
    };
    let nstr: Vec<String> = numer.iter().map(|f| fac(f, o)).collect();
    let mut s = String::new();
    let neg_sign = coeff.looks_negative();
    let c = if neg_sign { coeff.neg() } else { coeff.clone() };
    if neg_sign {
        s.push('-');
    }
    let mut cstr = num_str(&c);
    if neg_sign && (matches!(c, Num::Float(a, b, _) if a == f64::INFINITY && b == 0.0) || matches!(&c, Num::Mp(m) if m.sp == crate::mpnum::Sp::PosInf)) {
        // the sign pulled out of -infinity leaves no "+": Sage's -infinity*x
        cstr = ("infinity".to_string(), P_ATOM);
    }
    if !c.is_one() {
        if numer.is_empty() && denom.is_empty() {
            s.push_str(&cstr.0);
        } else if numer.is_empty() {
            // the whole numerator: grouped when it is a sum (-(I + 1)/x)
            s.push_str(&paren(cstr, P_MUL));
        } else {
            s.push_str(&paren(cstr, P_MUL));
            s.push('*');
        }
    }
    if numer.is_empty() && c.is_one() {
        s.push('1');
    }
    s.push_str(&nstr.join("*"));
    if !denom.is_empty() {
        s.push('/');
        if denom.len() == 1 {
            let d = &denom[0];
            s.push_str(&match &d.kind {
                Kind::Pow(b, x) => paren(print_pow(b, x, false, o), P_POW),
                _ => paren(sage(d, o), P_POW),
            });
        } else {
            let d: Vec<String> = denom.iter().map(|f| fac(f, o)).collect();
            s.push_str(&format!("({})", d.join("*")));
        }
    }
    (s, if neg_sign { P_NEG } else { P_MUL })
}

// ------------------------------------------------------------------ LaTeX

pub fn to_latex(e: &Expr) -> String {
    latex(e, &mut OrderCache::new()).0
}

fn lparen(s: (String, u8), need: u8) -> String {
    if s.1 < need {
        format!("\\left({}\\right)", s.0)
    } else {
        s.0
    }
}

fn latex_fun_name(f: &Fun) -> String {
    match f {
        Fun::Sin | Fun::Cos | Fun::Tan | Fun::Cot | Fun::Sec | Fun::Csc | Fun::Sinh | Fun::Cosh | Fun::Tanh | Fun::Coth | Fun::Log => format!("\\{}", f.name()),
        Fun::Asin | Fun::Acos | Fun::Atan => format!("\\{}", f.name()),
        Fun::Abs => "{\\left|".into(),
        Fun::User(n) => own_latex(n).map_or_else(|| latex_formal_name(shown_name(n)), str::to_string),
        Fun::Deriv(n, _) => latex_fun_name(&Fun::from_name(n).unwrap_or_else(|| Fun::User(n.clone()))),
        _ => format!("{{\\rm {}}}", f.name()),
    }
}

/// A formal function's name as Sage writes it: \alpha, f, {\rm foo}, and
/// f_{1} for f1 and f_1, {\rm foo}_{{\rm bar}} for foo_bar.
fn latex_formal_name(s: &str) -> String {
    let word = |s: &str| {
        if GREEK.contains(&s) || GREEK_FUNCTIONS.contains(&s) {
            format!("\\{s}")
        } else if s.chars().count() > 1 && !s.chars().all(|c| c.is_ascii_digit()) {
            format!("{{\\rm {s}}}")
        } else {
            s.to_string()
        }
    };
    // (in one pass: a name may have a million underscores; one at its end is left out)
    let t = s.strip_suffix('_').unwrap_or(s);
    let mut parts: Vec<String> = t.split('_').map(word).collect();
    let last = t.rsplit('_').next().unwrap_or(t);
    let stem = last.trim_end_matches(|c: char| c.is_ascii_digit());
    if t.len() == s.len() && !stem.is_empty() && stem.len() < last.len() {
        parts.pop();
        parts.extend([word(stem), last[stem.len()..].to_string()]);
    }
    parts.join("_{") + &"}".repeat(parts.len() - 1)
}

/// The formal derivative D[idx](f)(a): \frac{\partial^{2}}{\partial x\partial y}f(x, y)
/// at distinct symbols, \mathrm{D}_{0, 1}(f)(...) elsewhere, as Sage.
fn latex_deriv(f: &Fun, idx: &[u32], a: &[Expr], args: &[String], o: &mut OrderCache) -> String {
    let (name, args) = (latex_fun_name(f), args.join(", "));
    if !distinct_symbols(a) || idx.iter().any(|&i| i as usize >= a.len()) {
        let ix: Vec<String> = idx.iter().map(|i| i.to_string()).collect();
        return format!("\\mathrm{{D}}_{{{}}}\\left({name}\\right)\\left({args}\\right)", ix.join(", "));
    }
    // (the indices are sorted)
    let below: String = idx
        .chunk_by(|i, j| i == j)
        .map(|c| {
            let x = latex(&a[c[0] as usize], o).0;
            if c.len() == 1 { format!("\\partial {x}") } else { format!("(\\partial {x})^{{{}}}", c.len()) }
        })
        .collect();
    let order = if idx.len() == 1 { String::new() } else { format!("^{{{}}}", idx.len()) };
    format!("\\frac{{\\partial{order}}}{{{below}}}{name}\\left({args}\\right)")
}

fn latex(e: &Expr, o: &mut OrderCache) -> (String, u8) {
    match &e.kind {
        Kind::Num(n) => {
            let s = n.latex();
            let p = if s.starts_with('-') { P_NEG } else if s.contains(' ') { P_ADD } else { P_ATOM };
            (s, p)
        }
        Kind::Sym(s) => (latex_symbol(s), P_ATOM),
        Kind::Const(c) => (
            match c {
                Const::Pi => "\\pi".into(),
                Const::E => "e".into(),
                Const::EulerGamma => "\\gamma_E".into(),
                Const::Log2 => "\\log(2)".into(),
                Const::Infinity => "+\\infty".into(),
                Const::MinusInfinity => "-\\infty".into(),
                Const::UnsignedInfinity => "\\infty".into(),
                Const::Undefined => "\\text{NaN}".into(),
            },
            P_ATOM,
        ),
        Kind::Add(v) => {
            let terms = o.sort_terms(v);
            let mut s = String::new();
            for (k, t) in terms.iter().enumerate() {
                if k == 0 {
                    s.push_str(&latex(t, o).0);
                } else if matches!(t.kind, Kind::Num(_)) {
                    let ns = latex(t, o).0;
                    match ns.strip_prefix('-') {
                        Some(rest) => {
                            s.push_str(" - ");
                            s.push_str(rest);
                        }
                        None => {
                            s.push_str(" + ");
                            s.push_str(&ns);
                        }
                    }
                } else {
                    // the sign as the term prints it (a negated sum factor carries it: x - (y - 1)*z)
                    let ts = latex(t, o).0;
                    match ts.strip_prefix('-') {
                        Some(rest) => {
                            s.push_str(" - ");
                            s.push_str(rest);
                        }
                        None => {
                            s.push_str(" + ");
                            s.push_str(&ts);
                        }
                    }
                }
            }
            (s, P_ADD)
        }
        Kind::Mul(v) if crate::infarith::directed(e).is_some() => (format!("({}) \\infty", latex(&v[0], o).0), P_ATOM),
        Kind::Mul(v) => latex_mul(v, o),
        // (a negative exponent: over 1, as Sage writes it)
        Kind::Pow(b, x) if over_one(b, x).is_some() => latex_mul(std::slice::from_ref(e), o),
        Kind::Pow(b, x) => latex_pow(b, x, true, o),
        Kind::Fun(Fun::Abs, a) => (format!("{{\\left| {} \\right|}}", latex(&a[0], o).0), P_ATOM),
        Kind::Fun(f, a) => {
            let args: Vec<String> = a.iter().map(|x| latex(x, o).0).collect();
            if let Some(s) = crate::special::latex(f, &args) {
                return (s, P_ATOM);
            }
            if let Fun::Deriv(_, idx) = f {
                return (latex_deriv(f, idx, a, &args, o), P_ATOM);
            }
            (format!("{}\\left({}\\right)", latex_fun_name(f), args.join(", ")), P_ATOM)
        }
        Kind::Rel(r, a, b) => {
            let op = match r {
                Rel::Eq => "=",
                Rel::Ne => "\\neq",
                Rel::Lt => "<",
                Rel::Le => "\\leq",
                Rel::Gt => ">",
                Rel::Ge => "\\geq",
            };
            (format!("{} {} {}", latex(a, o).0, op, latex(b, o).0), 0)
        }
    }
}

const GREEK: [&str; 24] = [
    "alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta", "iota", "kappa", "lambda", "mu", "nu", "xi", "pi", "rho", "sigma", "tau",
    "upsilon", "phi", "chi", "psi", "omega", "Gamma",
];
/// (also Greek as a function's name)
const GREEK_FUNCTIONS: [&str; 10] = ["Delta", "Theta", "Lambda", "Xi", "Pi", "Sigma", "Phi", "Psi", "Omega", "varphi"];

fn latex_symbol(s: &str) -> String {
    if GREEK.contains(&s) {
        return format!("\\{}", s);
    }
    if let Some((a, b)) = s.split_once('_') {
        return format!("{}_{{{}}}", latex_symbol(a), b);
    }
    if s.len() > 1 {
        return format!("\\mathit{{{}}}", s);
    }
    s.to_string()
}

fn latex_pow(b: &Expr, x: &Expr, alone: bool, o: &mut OrderCache) -> (String, u8) {
    if let Some(r) = x.as_rat() {
        if *r == crate::num::qr(1, 2) {
            return (format!("\\sqrt{{{}}}", latex(b, o).0), P_ATOM);
        }
        if alone && (*r == crate::num::qr(-1, 2) || *r == crate::num::q(-1)) {
            let d = if *r == crate::num::q(-1) { latex(b, o).0 } else { format!("\\sqrt{{{}}}", latex(b, o).0) };
            return (format!("\\frac{{1}}{{{}}}", d), P_ATOM);
        }
    }
    let base = if b.is_const(Const::E) {
        "e".to_string()
    } else {
        let l = latex(b, o);
        if l.1 < P_POW + 1 {
            format!("{{\\left({}\\right)}}", l.0)
        } else {
            l.0
        }
    };
    let ex = latex(x, o);
    let ex = if b.is_const(Const::E) && ex.1 < P_ATOM { format!("\\left({}\\right)", ex.0) } else { ex.0 };
    (format!("{}^{{{}}}", base, ex), P_POW)
}

/// The positive exponent of a power Sage's LaTeX writes over 1: one whose
/// exponent prints with a leading minus, a negative real number or a product
/// with a negative real coefficient (x^(-2), x^(-3/2), a x^(-b), 2^(-x));
/// never a sum's (x^(-a - 1)), a complex one's (x^(-I)) or e's (e^(-x),
/// 3 e^(-2): Sage keeps e^{\\left(-2\\right)}).
fn over_one(b: &Expr, x: &Expr) -> Option<Expr> {
    if b.is_const(Const::E) {
        return None;
    }
    let negative = match &x.kind {
        Kind::Num(n) => n.is_negative(),
        Kind::Mul(_) => split_coeff(x).0.is_negative(),
        _ => false,
    };
    negative.then(|| neg(x))
}

fn latex_mul(v: &[Expr], o: &mut OrderCache) -> (String, u8) {
    let mut coeff = Num::one();
    let mut numer: Vec<Expr> = vec![];
    let mut denom: Vec<Expr> = vec![];
    for f in v {
        if let Kind::Num(n) = &f.kind {
            coeff = coeff.mul(n);
            continue;
        }
        let (b, x) = base_exp(f);
        if let Some(px) = over_one(&b, &x) {
            denom.push(pow(&b, &px));
        } else {
            numer.push(f.clone());
        }
    }

    // a sum factor led by a negative term prints negated, its sign pulled out
    // (Sage: -(x - 1)/y, -(2/x - 3)/(y - 1/x); render only, the expression is unchanged)
    for f in numer.iter_mut().chain(denom.iter_mut()) {
        if matches!(f.kind, Kind::Add(_)) {
            if leads_negative(f, o) {
                *f = neg(f);
                coeff = coeff.neg();
            }
        }
    }
    let (numer, denom) = (o.sort_factors(&numer), o.sort_factors(&denom));
    let neg_sign = coeff.looks_negative();
    let c = if neg_sign { coeff.neg() } else { coeff.clone() };
    let fac = |f: &Expr, o: &mut OrderCache| -> String {
        match &f.kind {
            Kind::Pow(b, x) => latex_pow(b, x, false, o).0,
            Kind::Add(_) => format!("{{\\left({}\\right)}}", latex(f, o).0),
            _ => lparen(latex(f, o), P_MUL),
        }
    };
    let n: Vec<String> = numer.iter().map(|f| fac(f, o)).collect();
    let mut body = n.join(" ");
    if !denom.is_empty() {
        let d: Vec<String> = denom.iter().map(|f| match &f.kind {
            Kind::Add(_) if denom.len() == 1 => latex(f, o).0,
            _ => fac(f, o),
        }).collect();
        let top = if body.is_empty() { "1".to_string() } else { body };
        // the rational coefficient's denominator joins the fraction
        let (cn, cd) = match (&c, c.as_rat()) {
            (_, Some(r)) => (crate::num::Num::big(r.numer().clone()), crate::num::Num::big(r.denom().clone())),
            // an exact complex coefficient: its common denominator too
            // (-\frac{i - 3}{2 \, x}, as Sage)
            (Num::Exact(re, im), None) => {
                use num_integer::Integer;
                let l = re.denom().lcm(im.denom());
                let lq = crate::num::Q::from_integer(l.clone());
                (Num::Exact(re * &lq, im * &lq), crate::num::Num::big(l))
            }
            _ => (c.clone(), Num::one()),
        };
        let cn_one_term = cn.is_real() || matches!(&cn, Num::Exact(a, _) if num_traits::Zero::is_zero(a)) || matches!(&cn, Num::Float(a, _, _) if *a == 0.0);
        // a lone sum numerator prints bare (\frac{x + 1}{x - 1}, as Sage)
        let top = if cn.is_one() && numer.len() == 1 && matches!(numer[0].kind, Kind::Add(_)) { latex(&numer[0], o).0 } else { top };
        let top = if cn.is_one() { top } else if top == "1" { cn.latex() } else { format!("{} \\, {}", lparen((cn.latex(), if cn_one_term { P_ATOM } else { P_ADD }), P_MUL), top) };
        // a factor in front of the denominator groups a sum
        // (\frac{1}{2 \, {\left(x + 1\right)}}, as Sage)
        let bottom = if cd.is_one() { d.join(" ") } else { format!("{} \\, {}", cd.latex(), denom.iter().map(|f| fac(f, o)).collect::<Vec<_>>().join(" ")) };
        let s = format!("\\frac{{{}}}{{{}}}", top, bottom);
        return (if neg_sign { format!("-{}", s) } else { s }, if neg_sign { P_NEG } else { P_MUL });
    }
    if !c.is_one() {
        // (a pure imaginary coefficient is one term: 10 i \, x, as Sage)
        // (and a float whose exponent has a sign groups: \left(1 \times 10^{-20}\right) \, x, as Sage)
        let one_term = (c.is_real() && !(!c.is_exact() && c.latex()[1..].contains(['+', '-']))) || matches!(&c, Num::Exact(a, _) if num_traits::Zero::is_zero(a)) || matches!(&c, Num::Float(a, _, _) if *a == 0.0);
        body = if body.is_empty() { c.latex() } else { format!("{} \\, {}", lparen((c.latex(), if one_term { P_ATOM } else { P_ADD }), P_MUL), body) };
    }
    (if neg_sign { format!("-{}", body) } else { body }, if neg_sign { P_NEG } else { P_MUL })
}

