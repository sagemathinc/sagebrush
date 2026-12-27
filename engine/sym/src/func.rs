//! Elementary and special functions: names, evaluation at floats (complex
//! where needed), and exact special values (trigonometric functions at
//! rational multiples of pi with denominators 1, 2, 3, 4, 5, 6, 8, 10, 12,
//! their inverses at those values, log(1), log(e^r), factorials, ...).

use crate::err::value_error;
use crate::expr::*;
use crate::num::{Num, Q};
use num_traits::{One, Signed, ToPrimitive, Zero};
use sagebrush_bigint::BigInt;

/// Between a formal function's name, its number of arguments and its own LaTeX
/// in the name a `Fun::User` or `Fun::Deriv` carries: "f", "f<mark>2" for
/// function('f', nargs=2), "f<mark>0<mark>F" for function('f', latex_name='F').
/// Functions that differ in any of them are different, as in Sage.
pub const MARK: char = '\u{1d}';

/// The name a formal function carries: its own, or with an @ in front where
/// the plain name would mean a built-in (function('sin') is a function of
/// its own, printed sin, and never evaluated), or start with one.
pub fn formal_name(n: &str) -> String {
    let builtin = matches!(n, "exp" | "sqrt" | "diff" | "derivative" | "integrate" | "limit") || Fun::from_name(n).is_some();
    if builtin || n.starts_with('@') { format!("@{n}") } else { n.to_string() }
}

/// The printed name of a formal function.
pub fn shown_name(n: &str) -> &str {
    let n = n.split(MARK).next().unwrap_or(n);
    n.strip_prefix('@').unwrap_or(n)
}

/// A formal function's own LaTeX (an empty one makes it another function, but is not used).
pub fn own_latex(n: &str) -> Option<&str> {
    n.splitn(3, MARK).nth(2).filter(|l| !l.is_empty())
}

impl Fun {
    /// Sage's name (as printed).
    pub fn name(&self) -> String {
        match self {
            Fun::Sin => "sin",
            Fun::Cos => "cos",
            Fun::Tan => "tan",
            Fun::Cot => "cot",
            Fun::Sec => "sec",
            Fun::Csc => "csc",
            Fun::Asin => "arcsin",
            Fun::Acos => "arccos",
            Fun::Atan => "arctan",
            Fun::Acot => "arccot",
            Fun::Asec => "arcsec",
            Fun::Acsc => "arccsc",
            Fun::Atan2 => "arctan2",
            Fun::Sinh => "sinh",
            Fun::Cosh => "cosh",
            Fun::Tanh => "tanh",
            Fun::Coth => "coth",
            Fun::Sech => "sech",
            Fun::Csch => "csch",
            Fun::Asinh => "arcsinh",
            Fun::Acosh => "arccosh",
            Fun::Atanh => "arctanh",
            Fun::Acoth => "arccoth",
            Fun::Asech => "arcsech",
            Fun::Acsch => "arccsch",
            Fun::Log => "log",
            Fun::Abs => "abs",
            Fun::Sign => "sgn",
            Fun::Floor => "floor",
            Fun::Ceil => "ceil",
            Fun::Gamma => "gamma",
            Fun::Factorial => "factorial",
            Fun::Binomial => "binomial",
            Fun::Erf => "erf",
            Fun::Conjugate => "conjugate",
            Fun::RealPart => "real_part",
            Fun::ImagPart => "imag_part",
            Fun::Arg => "arg",
            Fun::Heaviside => "heaviside",
            Fun::DiracDelta => "dirac_delta",
            Fun::Psi => "psi",
            Fun::LogGamma => "log_gamma",
            Fun::Zeta => "zeta",
            Fun::ZetaDeriv => "zetaderiv",
            Fun::HurwitzZeta => "hurwitz_zeta",
            Fun::Beta => "beta",
            Fun::Erfc => "erfc",
            Fun::Erfi => "erfi",
            Fun::Erfinv => "erfinv",
            Fun::ExpIntegralE1 => "exp_integral_e1",
            Fun::Ei => "Ei",
            Fun::Dilog => "dilog",
            Fun::Polylog => "polylog",
            Fun::LambertW => "lambert_w",
            Fun::EllipticKc => "elliptic_kc",
            Fun::EllipticEc => "elliptic_ec",
            Fun::User(n) | Fun::Deriv(n, _) => return shown_name(n).to_string(),
            Fun::Integral => "integrate",
            Fun::Limit => "limit",
        }
        .to_string()
    }

    /// The function with this name (Sage's names and common aliases).
    pub fn from_name(s: &str) -> Option<Fun> {
        Some(match s {
            "sin" => Fun::Sin,
            "cos" => Fun::Cos,
            "tan" => Fun::Tan,
            "cot" => Fun::Cot,
            "sec" => Fun::Sec,
            "csc" => Fun::Csc,
            "asin" | "arcsin" => Fun::Asin,
            "acos" | "arccos" => Fun::Acos,
            "atan" | "arctan" => Fun::Atan,
            "acot" | "arccot" => Fun::Acot,
            "asec" | "arcsec" => Fun::Asec,
            "acsc" | "arccsc" => Fun::Acsc,
            "atan2" | "arctan2" => Fun::Atan2,
            "sinh" => Fun::Sinh,
            "cosh" => Fun::Cosh,
            "tanh" => Fun::Tanh,
            "coth" => Fun::Coth,
            "sech" => Fun::Sech,
            "csch" => Fun::Csch,
            "asinh" | "arcsinh" => Fun::Asinh,
            "acosh" | "arccosh" => Fun::Acosh,
            "atanh" | "arctanh" => Fun::Atanh,
            "acoth" | "arccoth" => Fun::Acoth,
            "asech" | "arcsech" => Fun::Asech,
            "acsch" | "arccsch" => Fun::Acsch,
            "log" | "ln" => Fun::Log,
            "abs" => Fun::Abs,
            "sgn" | "sign" => Fun::Sign,
            "floor" => Fun::Floor,
            "ceil" => Fun::Ceil,
            "gamma" => Fun::Gamma,
            "factorial" => Fun::Factorial,
            "binomial" => Fun::Binomial,
            "erf" => Fun::Erf,
            "conjugate" => Fun::Conjugate,
            "real_part" | "real" => Fun::RealPart,
            "imag_part" | "imag" => Fun::ImagPart,
            "arg" => Fun::Arg,
            "heaviside" | "unit_step" => Fun::Heaviside,
            "dirac_delta" => Fun::DiracDelta,
            "psi" => Fun::Psi,
            "log_gamma" => Fun::LogGamma,
            "zeta" => Fun::Zeta,
            "zetaderiv" => Fun::ZetaDeriv,
            "hurwitz_zeta" => Fun::HurwitzZeta,
            "beta" => Fun::Beta,
            "erfc" => Fun::Erfc,
            "erfi" => Fun::Erfi,
            "erfinv" => Fun::Erfinv,
            "exp_integral_e1" => Fun::ExpIntegralE1,
            "Ei" | "exp_integral_ei" => Fun::Ei,
            "dilog" => Fun::Dilog,
            "polylog" => Fun::Polylog,
            "lambert_w" => Fun::LambertW,
            "elliptic_kc" => Fun::EllipticKc,
            "elliptic_ec" => Fun::EllipticEc,
            _ => return None,
        })
    }

    pub fn arity(&self) -> Option<usize> {
        match self {
            Fun::Atan2 | Fun::Binomial | Fun::ZetaDeriv | Fun::HurwitzZeta | Fun::Beta | Fun::Polylog => Some(2),
            Fun::User(_) | Fun::Deriv(..) | Fun::Integral | Fun::Limit | Fun::Psi | Fun::LambertW => None,
            _ => Some(1),
        }
    }
}

// ------------------------------------------------------------------ evaluation

pub fn eval(f: Fun, args: Vec<Expr>) -> Expr {
    if let Some(n) = f.arity() {
        if args.len() != n {
            value_error(format!("{}() takes exactly {} argument{} ({} given)", f.name(), n, if n == 1 { "" } else { "s" }, args.len()));
        }
    }
    // a real of RealField(p) among numbers: the value in its field is the
    // front end's (mp_calls), as Sage's RealNumber methods compute it; only
    // the identities of a real (abs, conjugate, real and imaginary parts)
    // are the engine's
    if args.iter().any(|a| a.is_mp()) && args.iter().all(|a| a.is_num()) {
        let nan = args.iter().any(|a| a.as_num().is_some_and(|n| n.mp_nan()));
        if !nan && matches!(f, Fun::Abs | Fun::Conjugate | Fun::RealPart | Fun::ImagPart) {
            if let Some(v) = exact(&f, &args) {
                return v;
            }
        }
        return raw(Kind::Fun(f, args));
    }
    if crate::special::is_special(&f) {
        return crate::special::eval(f, args);
    }
    // floats in, a float out (gamma's and erf's from the front end, as
    // the other special functions')
    let numeric = args.iter().all(|a| a.is_num());
    if numeric && args.iter().any(|a| a.is_float()) && !matches!(f, Fun::Gamma | Fun::Erf) {
        let v: Vec<(f64, f64)> = args.iter().map(|a| a.as_num().unwrap().to_c64()).collect();
        // the arguments' parent (Sage: sin(SR(RDF(0.5))) is over RDF)
        let kinds = args.iter().filter_map(|a| a.as_num().and_then(|n| n.fk()));
        // (atan2(y, x) takes x's parent in one domain: atan2(SR(RDF(1)), SR(RR(2)))
        // is over RR, as Sage; across domains the complex one)
        let k = if f == Fun::Atan2 { kinds.rev().reduce(|a, b| a.meet(b)) } else { kinds.reduce(|a, b| a.meet(b)) }.unwrap_or(crate::num::Fk::RR);
        if f == Fun::Atan2 {
            if let Some(e) = atan2_float_angle(&v, k) {
                return e;
            }
        }
        // Sage's symbolic arg of a number: the exact 0 on the positive real axis
        // (SR('arg(x)').subs(x=2.0) is 0 in ZZ, also for +oo and CDF(1, 0));
        // zeros below; negatives keep atan2's value (pi in the field)
        if f == Fun::Arg {
            let (x, y) = v[0];
            if y == 0.0 && x > 0.0 {
                return zero();
            }
            // (a zero, as Sage: an RDF or CDF zero is itself, its parent and signs kept; a CC zero with a +0 real
            // part is itself, one with a -0 real part atan2's (+-pi); RR's zeros atan2's)
            if x == 0.0 && y == 0.0 {
                match k {
                    crate::num::Fk::RDF | crate::num::Fk::CDF => return args[0].clone(),
                    crate::num::Fk::CC if !x.is_sign_negative() => return args[0].clone(),
                    _ => {}
                }
            }
        }
        // (a real float's conjugate is itself, its zero imaginary part kept +0: Sage's arg(conjugate(x)) at
        // x = RR(-2) is pi, not atan2(-0.0, -2)'s -pi)
        // (not a NaN: its conjugate keeps the float path, whose NaN never cancels against another NaN term)
        if f == Fun::Conjugate && matches!(k, crate::num::Fk::RR | crate::num::Fk::RDF) && !v[0].0.is_nan() {
            return args[0].clone();
        }
        // (a real-valued function is over the real parent: abs(SR(CDF(3, 4))) is RDF's 5.0)
        let k = if matches!(f, Fun::Abs | Fun::RealPart | Fun::ImagPart | Fun::Arg) { k.to_real() } else { k };
        // (Sage's symbolic values at a numeric zero are the exact ones, and at an infinity or a pole undefined)
        if let (Fun::Asinh | Fun::Acosh | Fun::Atanh, (x, y)) = (&f, v[0]) {
            if x == 0.0 && y == 0.0 {
                return if f == Fun::Acosh { mul2(&i(), &pi_times(qq(1, 2))) } else { zero() };
            }
            let far = !(x.is_finite() && y.is_finite());
            if f != Fun::Asinh && far && !(f == Fun::Atanh && x == 0.0 && y.is_infinite()) || f == Fun::Atanh && y == 0.0 && x.abs() == 1.0 {
                return num(Num::fl(f64::NAN, f64::NAN, k.to_complex()));
            }
        }
        // (factorial's poles, by the argument's parent as Sage: the unsigned infinity over CC and CDF, NaN over RDF;
        // over RR gamma_plus's +infinity at -1 and NaN below)
        if let (Fun::Factorial, (x, y)) = (&f, v[0]) {
            if y == 0.0 && x < 0.0 && x.floor() == x && x.is_finite() {
                match k {
                    crate::num::Fk::CC | crate::num::Fk::CDF => return constant(Const::UnsignedInfinity),
                    crate::num::Fk::RDF => return num(Num::fl(f64::NAN, 0.0, k)),
                    crate::num::Fk::RR => {}
                }
            }
        }
        if let Some((re, im)) = field_eval(&f, &v) {
            let r = Num::fl(re, im, k);
            // (a real part below the normal doubles that is one of them all the same: arctanh(2^1023))
            if !(f == Fun::Atanh && re != 0.0 && re.abs() < f64::MIN_POSITIVE && re / FAR == atanh_far(v[0])) {
                check_float_value(&f, &v, &r);
            }
            return num(r);
        }
    }
    if let Some(v) = exact(&f, &args) {
        return v;
    }
    // a negative rational argument: odd functions change sign, even ones
    // do not (as Sage: sin(-6) = -sin(6), cos(-6) = cos(6))
    if args.len() == 1 {
        if let Some(r) = args[0].as_rat() {
            if r.is_negative() {
                let pos = qnum(-r.clone());
                match f {
                    Fun::Sin | Fun::Tan | Fun::Csc | Fun::Cot | Fun::Asin | Fun::Atan | Fun::Acsc | Fun::Acot | Fun::Sinh | Fun::Tanh
                    | Fun::Csch | Fun::Coth | Fun::Asinh | Fun::Atanh | Fun::Acsch | Fun::Acoth | Fun::Erf => return neg(&eval(f, vec![pos])),
                    Fun::Cos | Fun::Sec | Fun::Cosh | Fun::Sech => return eval(f, vec![pos]),
                    _ => {}
                }
            }
        }
    }
    raw(Kind::Fun(f, args))
}

/// e as k*pi for a rational k, if it is one.
pub fn pi_multiple(e: &Expr) -> Option<Q> {
    if e.is_zero() {
        return Some(Q::zero());
    }
    if e.is_const(Const::Pi) {
        return Some(Q::one());
    }
    if let Kind::Mul(v) = &e.kind {
        if v.len() == 2 && v[1].is_const(Const::Pi) {
            return v[0].as_rat().cloned();
        }
    }
    None
}

/// e as k*pi*I for a rational k, if it is one (sinh(I pi/2) = I).
pub fn ipi_multiple(e: &Expr) -> Option<Q> {
    if let Kind::Mul(v) = &e.kind {
        if v.len() == 2 && v[1].is_const(Const::Pi) {
            if let Some(Num::Exact(re, im)) = v[0].as_num() {
                if re.is_zero() && !im.is_zero() {
                    return Some(im.clone());
                }
            }
        }
    }
    None
}

/// (n - a) (n - a - 1) ... (n - b + 1), as a product tree (balanced
/// products keep a million-bit result quick, where multiplying in one
/// factor at a time is quadratic).
fn falling(n: &BigInt, a: u64, b: u64) -> BigInt {
    if b - a <= 16 {
        let mut r = BigInt::one();
        for i in a..b {
            r *= n - BigInt::from(i);
        }
        return r;
    }
    let m = a + (b - a) / 2;
    falling(n, a, m) * falling(n, m, b)
}

fn qq(n: i64, d: i64) -> Q {
    crate::num::qr(n, d)
}

/// sin(t*pi) for 0 <= t <= 1/2 in the table.
fn sin_first_quadrant(t: &Q) -> Option<Expr> {
    let s2 = sqrt(&int(2));
    let s3 = sqrt(&int(3));
    let s5 = sqrt(&int(5));
    let s6 = sqrt(&int(6));
    let quarter = rat(1, 4);
    let halfe = half();
    let table: Vec<(Q, Box<dyn Fn() -> Expr>)> = vec![
        (qq(0, 1), Box::new(zero)),
        (qq(1, 12), Box::new({ let (s2, s6, q) = (s2.clone(), s6.clone(), quarter.clone()); move || mul2(&q, &sub(&s6, &s2)) })),
        (qq(1, 10), Box::new({ let (s5, q) = (s5.clone(), quarter.clone()); move || mul2(&q, &sub(&s5, &one())) })),
        (qq(1, 8), Box::new({ let (s2, h) = (s2.clone(), halfe.clone()); move || mul2(&h, &sqrt(&sub(&int(2), &s2))) })),
        (qq(1, 6), Box::new(half)),
        (qq(1, 5), Box::new({ let (s5, q) = (s5.clone(), quarter.clone()); move || mul2(&q, &sqrt(&sub(&int(10), &mul2(&int(2), &s5)))) })),
        (qq(1, 4), Box::new({ let (s2, h) = (s2.clone(), halfe.clone()); move || mul2(&h, &s2) })),
        (qq(3, 10), Box::new({ let (s5, q) = (s5.clone(), quarter.clone()); move || mul2(&q, &add2(&s5, &one())) })),
        (qq(1, 3), Box::new({ let (s3, h) = (s3.clone(), halfe.clone()); move || mul2(&h, &s3) })),
        (qq(3, 8), Box::new({ let (s2, h) = (s2.clone(), halfe.clone()); move || mul2(&h, &sqrt(&add2(&int(2), &s2))) })),
        (qq(2, 5), Box::new({ let (s5, q) = (s5.clone(), quarter.clone()); move || mul2(&q, &sqrt(&add2(&int(10), &mul2(&int(2), &s5)))) })),
        (qq(5, 12), Box::new({ let (s2, s6, q) = (s2.clone(), s6.clone(), quarter.clone()); move || mul2(&q, &add2(&s6, &s2)) })),
        (qq(1, 2), Box::new(one)),
    ];
    table.into_iter().find(|(k, _)| k == t).map(|(_, f)| f())
}

/// sin(k*pi) exactly, if k reduces to a table entry.
fn sin_pi(k: &Q) -> Option<Expr> {
    let two = Q::from_integer(BigInt::from(2));
    let mut t = k - (k / &two).floor() * &two; // [0, 2)
    let mut sign = false;
    if t > Q::one() {
        t -= Q::one();
        sign = true;
    }
    if t > qq(1, 2) {
        t = Q::one() - t;
    }
    let v = sin_first_quadrant(&t)?;
    Some(if sign { neg(&v) } else { v })
}

fn cos_pi(k: &Q) -> Option<Expr> {
    sin_pi(&(qq(1, 2) - k))
}

/// The inverse of sin on the table: t with sin(t pi) = v, -1/2 <= t <= 1/2.
fn asin_table(v: &Expr) -> Option<Q> {
    for (n, d) in [(0, 1), (1, 12), (1, 10), (1, 8), (1, 6), (1, 5), (1, 4), (3, 10), (1, 3), (3, 8), (2, 5), (5, 12), (1, 2)] {
        let t = qq(n, d);
        let s = sin_first_quadrant(&t).unwrap();
        if &s == v {
            return Some(t);
        }
        if &neg(&s) == v {
            return Some(-t);
        }
    }
    None
}

fn atan_table(v: &Expr) -> Option<Q> {
    let s3 = sqrt(&int(3));
    let cands: Vec<(Expr, Q)> = vec![
        (zero(), qq(0, 1)),
        (one(), qq(1, 4)),
        (s3.clone(), qq(1, 3)),
        (mul2(&rat(1, 3), &s3), qq(1, 6)),
        (sub(&int(2), &s3), qq(1, 12)),
        (add2(&int(2), &s3), qq(5, 12)),
        (sub(&sqrt(&int(2)), &one()), qq(1, 8)),
        (add2(&sqrt(&int(2)), &one()), qq(3, 8)),
    ];
    for (e, t) in cands {
        if &e == v {
            return Some(t);
        }
        if &neg(&e) == v {
            return Some(-t);
        }
    }
    None
}

fn pi_times(t: Q) -> Expr {
    mul2(&qnum(t), &pi())
}

fn exact(f: &Fun, a: &[Expr]) -> Option<Expr> {
    let x = a.first()?;
    match f {
        Fun::Sin => sin_pi(&pi_multiple(x)?),
        Fun::Cos => cos_pi(&pi_multiple(x)?),
        Fun::Tan | Fun::Cot | Fun::Sec | Fun::Csc => {
            let k = pi_multiple(x)?;
            let (s, c) = (sin_pi(&k)?, cos_pi(&k)?);
            let (n, d) = match f {
                Fun::Tan => (s, c),
                Fun::Cot => (c, s),
                Fun::Sec => (one(), c),
                _ => (one(), s),
            };
            if d.is_zero() {
                return Some(constant(Const::UnsignedInfinity));
            }
            Some(div(&n, &d))
        }
        Fun::Asin => Some(pi_times(asin_table(x)?)),
        Fun::Acos => Some(pi_times(qq(1, 2) - asin_table(x)?)),
        Fun::Atan => {
            if x.is_const(Const::Infinity) {
                return Some(pi_times(qq(1, 2)));
            }
            if x.is_const(Const::MinusInfinity) {
                return Some(pi_times(qq(-1, 2)));
            }
            Some(pi_times(atan_table(x)?))
        }
        Fun::Acot if x.is_zero() => Some(pi_times(qq(1, 2))),
        // the inverse hyperbolic functions at the infinities and at arctanh's
        // poles, as Sage: arctanh(+-oo) is -+I pi/2, the value of
        // (log(1 + x) - log(1 - x))/2 on the cuts, and arccosh is +oo at
        // every infinity
        Fun::Acot if x.is_infinite() => Some(zero()),
        Fun::Asinh if x.is_infinite() => Some(x.clone()),
        Fun::Acosh if x.is_infinite() => Some(infinity()),
        Fun::Atanh if x.is_one() => Some(infinity()),
        Fun::Atanh if x.is_minus_one() => Some(constant(Const::MinusInfinity)),
        Fun::Atanh if x.is_const(Const::Infinity) => Some(mul2(&i(), &pi_times(qq(-1, 2)))),
        Fun::Atanh if x.is_const(Const::MinusInfinity) => Some(mul2(&i(), &pi_times(qq(1, 2)))),
        Fun::Acot => {
            // arccot(x) = arctan(1/x): pi/2 - arctan(x) for x > 0, -pi/2 - arctan(x) for x < 0
            let t = atan_table(x)?;
            Some(pi_times(if t > qq(0, 1) { qq(1, 2) - t } else { qq(-1, 2) - t }))
        }
        // at k pi I: cosh(k pi I) = cos(k pi), sinh(k pi I) = I sin(k pi), ...
        // (cosh(pi I/2) was not 0: the systematic review's R2-SYMCALC-F8)
        Fun::Sinh | Fun::Cosh | Fun::Tanh | Fun::Coth | Fun::Sech | Fun::Csch if ipi_multiple(x).is_some() => {
            let kpi = mul2(&qnum(ipi_multiple(x)?), &pi());
            let (g, c) = match f {
                Fun::Cosh => (Fun::Cos, one()),
                Fun::Sech => (Fun::Sec, one()),
                Fun::Sinh => (Fun::Sin, i()),
                Fun::Tanh => (Fun::Tan, i()),
                Fun::Coth => (Fun::Cot, neg(&i())),
                _ => (Fun::Csc, neg(&i())),
            };
            let v = exact(&g, &[kpi])?;
            Some(if v.is_const(Const::UnsignedInfinity) { v } else { mul2(&c, &v) })
        }
        Fun::Sinh | Fun::Tanh | Fun::Asinh | Fun::Atanh | Fun::Erf if x.is_zero() => Some(zero()),
        Fun::Erf if x.is_const(Const::Infinity) => Some(one()),
        Fun::Erf if x.is_const(Const::MinusInfinity) => Some(int(-1)),
        Fun::Cosh | Fun::Sech if x.is_zero() => Some(one()),
        Fun::Acosh if x.is_one() => Some(zero()),
        Fun::Log => {
            if x.is_one() {
                return Some(zero());
            }
            if x.is_zero() {
                return Some(constant(Const::MinusInfinity));
            }
            if x.is_const(Const::E) {
                return Some(one());
            }
            // (as Sage, at -oo and unsigned infinity too)
            if x.is_infinite() || crate::infarith::directed(x).is_some() {
                return Some(infinity());
            }
            if x.is_minus_one() {
                return Some(mul2(&i(), &pi()));
            }
            // log(I) = I*pi/2, log(-I) = -I*pi/2
            if let Some(Num::Exact(re, im)) = x.as_num() {
                if re.is_zero() && (im.is_one() || (-im).is_one()) {
                    return Some(mul(vec![qnum(im.clone() / Q::from_integer(BigInt::from(2))), i(), pi()]));
                }
            }
            if let Kind::Pow(b, e) = &x.kind {
                if b.is_const(Const::E) && e.is_num() && e.as_num().unwrap().is_real() {
                    return Some(e.clone());
                }
            }
            None
        }
        Fun::Abs => {
            if let Some(n) = x.as_num() {
                return Some(match n {
                    Num::Exact(a, b) if b.is_zero() => qnum(a.abs()),
                    Num::Exact(a, b) => sqrt(&qnum(a * a + b * b)),
                    // (a float is float_eval's, which eval runs first)
                    Num::Float(..) => return None,
                    Num::Mp(m) => num(Num::mp(if m.signbit() { m.neg() } else { (**m).clone() })),
                    // (Sage's abs_c, the front end's: mp_calls)
                    Num::Mpc(_) => return None,
                });
            }
            if let Kind::Fun(Fun::Abs, _) = &x.kind {
                return Some(x.clone());
            }
            if x.is_const(Const::Pi) || x.is_const(Const::E) {
                return Some(x.clone());
            }
            // abs(y^n) = abs(y)^n for integers n (Sage: abs(t^2) = abs(t)^2)
            if let Kind::Pow(b, k) = &x.kind {
                if k.as_i64().is_some() {
                    return Some(pow(&fun1(Fun::Abs, b), k));
                }
            }
            // abs(c*y) = |c| abs(y) for real numbers c
            if let Kind::Mul(v) = &x.kind {
                if let Some(c) = v[0].as_num() {
                    if c.is_real() && !c.is_one() {
                        let rest = mul(v[1..].to_vec());
                        let ac = if c.is_negative() { num(c.neg()) } else { v[0].clone() };
                        return Some(mul2(&ac, &fun1(Fun::Abs, &rest)));
                    }
                }
            }
            None
        }
        Fun::Sign => {
            let n = x.as_num()?;
            if matches!(n, Num::Exact(..)) && !n.is_real() {
                // (an exact non-real number stays sgn(I), as in Sage)
                return None;
            }
            Some(int(if n.is_zero() { 0 } else if n.is_negative() { -1 } else { 1 }))
        }
        Fun::Floor | Fun::Ceil => {
            if let Some(r) = x.as_rat() {
                return Some(big(if *f == Fun::Floor { r.floor().to_integer() } else { r.ceil().to_integer() }));
            }
            // a real constant (pi, sqrt(2)): from a certified enclosure
            // whose ends have the same floor (ceiling)
            if crate::expr::free_symbols(x).is_empty() && crate::domain::real_const(x) {
                let i = crate::interval::encl(x)?;
                if !(i.0.is_finite() && i.1.is_finite() && i.0.abs() < 4.0e15 && i.1.abs() < 4.0e15) {
                    return None;
                }
                let (a, b) = if *f == Fun::Floor { (i.0.floor(), i.1.floor()) } else { (i.0.ceil(), i.1.ceil()) };
                if a == b {
                    return Some(big(BigInt::from(a as i64)));
                }
            }
            None
        }
        Fun::Factorial => {
            let n = x.as_int()?;
            if n.is_negative() {
                return None;
            }
            // n! >= sqrt(2 pi n) (n/e)^n: refuse before the product (past
            // 2^64, n! >= 2^n has at least 2^64 bits)
            match n.to_u64() {
                Some(m) if m >= 1 => {
                    let nf = m as f64;
                    let lb = (nf * (nf.ln() - 1.0) + 0.5 * (2.0 * std::f64::consts::PI * nf).ln()) / std::f64::consts::LN_2;
                    crate::num::check_int_bits_at_least((lb - 1.0).max(0.0) as u64);
                }
                Some(_) => {}
                None => crate::num::check_int_bits_at_least(u64::MAX),
            }
            // (n below about 160000 now)
            let n = n.to_u64()?;
            Some(big(falling(&BigInt::from(n), 0, n)))
        }
        Fun::Gamma => {
            let r = x.as_rat()?;
            if r.is_integer() {
                if !r.is_positive() {
                    return Some(constant(Const::UnsignedInfinity));
                }
                return exact(&Fun::Factorial, &[big(r.to_integer() - 1)]);
            }
            if *r.denom() == BigInt::from(2) {
                // gamma(n + 1/2) = (2n)! / (4^n n!) sqrt(pi)
                let n = (r - qq(1, 2)).to_integer().to_i64()?;
                if !(-30..=60).contains(&n) {
                    return None;
                }
                let mut c = Q::one();
                if n >= 0 {
                    for k in 0..n {
                        c *= Q::new(BigInt::from(2 * k + 1), BigInt::from(2));
                    }
                } else {
                    for k in n..0 {
                        c /= Q::new(BigInt::from(2 * k + 1), BigInt::from(2));
                    }
                }
                return Some(mul2(&qnum(c), &sqrt(&pi())));
            }
            None
        }
        Fun::Binomial => {
            // binomial(x, 0) = 1 and binomial(x, 1) = x for any x, as Sage
            if let Some(k) = a[1].as_int() {
                if k.is_zero() {
                    return Some(one());
                }
                if k.is_one() {
                    return Some(a[0].clone());
                }
                // binomial(a, k) = a (a-1) ... (a-k+1) / k! for an integer
                // k >= 0 when a is not an integer (Sage: binomial(x, 2) =
                // 1/2*(x - 1)*x), and 0 for k < 0
                if a[0].as_int().is_none() {
                    if k.is_negative() {
                        return Some(zero());
                    }
                    let k = k.to_u64().filter(|&k| k <= 1000)?;
                    let mut fs: Vec<Expr> = (0..k).map(|j| sub(&a[0], &int(j as i64))).collect();
                    fs.push(qnum(Q::new(BigInt::one(), falling(&BigInt::from(k), 0, k))));
                    return Some(mul(fs));
                }
            }
            let (n, k) = (a[0].as_int()?, a[1].as_int()?);
            if k.is_negative() || n.is_negative() || k > n {
                return if !n.is_negative() { Some(zero()) } else { None };
            }
            // binomial(n, k) = binomial(n, n - k): the shorter product
            let k = std::cmp::min(k.clone(), &n - &k);
            // binomial(n, 0) = 1, binomial(n, 1) = n, exactly (n may be past
            // the doubles)
            if k.is_zero() {
                return Some(int(1));
            }
            if k.is_one() {
                return Some(big(n));
            }
            // binomial(n, k) >= (n/k)^k, with log2 n from n's bits (finite
            // for every n), and >= 2^(n H(k/n)) / (n + 1), H the binary
            // entropy, where n is a double: refuse before the product.
            // k <= n/2, so n/k >= 2 and the first bound is at least k.
            let kf = k.to_f64().unwrap_or(f64::INFINITY);
            let mut lb = kf * (crate::num::log2_big(&n) - crate::num::log2_big(&k));
            if n.bits() <= 1000 {
                let nf = n.to_f64().unwrap();
                let p = kf / nf;
                let h = -p * p.log2() - (1.0 - p) * (1.0 - p).log2();
                lb = lb.max(nf * h - (nf + 1.0).log2());
            }
            crate::num::check_int_bits_at_least((lb - 1.0).max(0.0) as u64);
            // n (n-1) ... (n-k+1) / k!, each a product tree
            let k = k.to_u64()?;
            let r = falling(&n, 0, k) / falling(&BigInt::from(k), 0, k);
            Some(big(r))
        }
        Fun::Conjugate => {
            let Some(n) = x.as_num() else { return crate::infarith::part(f, x) };
            Some(num(match n {
                Num::Exact(a, b) => Num::Exact(a.clone(), -b.clone()),
                // (a float is float_eval's, which eval runs first)
                Num::Float(..) => return None,
                Num::Mp(_) => n.clone(),
                // (a zero imaginary part: the number itself, as Sage's real
                // numeric)
                Num::Mpc(z) if z.im.is_zero() => n.clone(),
                Num::Mpc(z) => Num::mpc(z.conjugate()),
            }))
        }
        Fun::RealPart => {
            let Some(n) = x.as_num() else { return crate::infarith::part(f, x) };
            Some(num(match n {
                Num::Exact(a, _) => Num::rat(a.clone()),
                Num::Float(a, _, k) => Num::Float(*a, 0.0, k.to_real()),
                Num::Mp(_) => n.clone(),
                // (an element of RealField(p), as Sage's real(); with a zero
                // imaginary part the number itself, as Sage's real numeric)
                Num::Mpc(z) if z.im.is_zero() => n.clone(),
                Num::Mpc(z) => Num::mp(z.re.clone()),
            }))
        }
        Fun::ImagPart => {
            let Some(n) = x.as_num() else { return crate::infarith::part(f, x) };
            Some(num(match n {
                Num::Exact(_, b) => Num::rat(b.clone()),
                Num::Float(_, b, k) => Num::Float(*b, 0.0, k.to_real()),
                // (an exact 0, as Sage: imag_part(SR(RealField(100)(2))) is 0)
                Num::Mp(_) => Num::zero(),
                // (the exact 0 for a zero one, as Sage's real numeric)
                Num::Mpc(z) if z.im.is_zero() => Num::zero(),
                Num::Mpc(z) => Num::mp(z.im.clone()),
            }))
        }
        Fun::Arg => {
            // exact for Gaussian rationals a + b i: 0 or pi on the real
            // axis, +-pi/2 on the imaginary one, else atan(b/a) (+- pi)
            let n = x.as_num()?;
            let Num::Exact(a, b) = n else { return None };
            use num_traits::Signed;
            let q = |r: &crate::num::Q| num(Num::rat(r.clone()));
            Some(if b.is_zero() {
                if a.is_negative() { pi() } else { int(0) }
            } else if a.is_zero() {
                let h = div(&pi(), &int(2));
                if b.is_negative() { neg(&h) } else { h }
            } else {
                let t = fun1(Fun::Atan, &q(&(b / a)));
                if a.is_positive() {
                    t
                } else if b.is_positive() {
                    add2(&t, &pi())
                } else {
                    sub(&t, &pi())
                }
            })
        }
        Fun::Heaviside => {
            let n = x.as_num()?;
            if !n.is_real() || n.is_zero() {
                return None;
            }
            Some(int(if n.is_negative() { 0 } else { 1 }))
        }
        // (0 at a nonzero real number or constant, as Sage: dirac_delta(pi) is 0; dirac_delta(0) stays)
        Fun::DiracDelta => {
            if let Some(n) = x.as_num() {
                return (n.is_real() && !n.is_zero()).then(zero);
            }
            if free_symbols(x).is_empty() && matches!(crate::domain::const_sign(x), Some(1) | Some(-1)) {
                return Some(zero());
            }
            None
        }
        Fun::Atan2 => {
            let (y, xx) = (&a[0], &a[1]);
            if y.is_zero() && xx.as_num().map_or(false, |n| n.is_positive()) {
                return Some(zero());
            }
            // on an axis, with a real constant (sqrt(2), pi) as the other argument
            let konst = |e: &Expr| free_symbols(e).is_empty() && !e.is_num();
            if xx.is_zero() && konst(y) {
                if let Some(v) = crate::eval::to_f64(y).filter(|v| *v != 0.0) {
                    return Some(pi_times(if v < 0.0 { qq(-1, 2) } else { qq(1, 2) }));
                }
            }
            if y.is_zero() && konst(xx) {
                if let Some(v) = crate::eval::to_f64(xx).filter(|v| *v != 0.0) {
                    return Some(if v > 0.0 { zero() } else { pi_times(qq(1, 1)) });
                }
            }
            // exact real numbers at the table's angles: arctan(y/x), moved to the quadrant
            let (ny, nx) = (y.as_num()?, xx.as_num()?);
            if !ny.is_real() || !nx.is_real() {
                return None;
            }
            if nx.is_zero() {
                return if ny.is_zero() { None } else { Some(pi_times(if ny.is_negative() { qq(-1, 2) } else { qq(1, 2) })) };
            }
            let t = atan_table(&div(y, xx))?;
            Some(pi_times(if nx.is_positive() { t } else if ny.is_negative() { t - qq(1, 1) } else { t + qq(1, 1) }))
        }
        _ => None,
    }
}

// ------------------------------------------------------------------ complex floats

type C = (f64, f64);

fn cmul(a: C, b: C) -> C {
    (a.0 * b.0 - a.1 * b.1, a.0 * b.1 + a.1 * b.0)
}
fn cdiv(a: C, b: C) -> C {
    let d = b.0 * b.0 + b.1 * b.1;
    ((a.0 * b.0 + a.1 * b.1) / d, (a.1 * b.0 - a.0 * b.1) / d)
}
/// |a|: sqrt(x^2 + y^2), or hypot where the squares leave the doubles
/// (|CC(2^600, 1)| is not infinite, nor |CC(1e-300, 1e-300)| 0)
fn cabs(a: C) -> f64 {
    let n = (a.0 * a.0 + a.1 * a.1).sqrt();
    if n.is_normal() || (a.0 == 0.0 && a.1 == 0.0) || !n.is_finite() && !(a.0.is_finite() && a.1.is_finite()) {
        n
    } else {
        a.0.hypot(a.1)
    }
}
// (|a| by hypot: the squared magnitude of a representable a can overflow or
// underflow; on the real axis hypot is exact, so real results are unchanged)
// (ln |a| from the larger part m and the smaller s: ln m + log1p((s/m)^2)/2,
// or log1p((m - 1)(m + 1) + s^2)/2 for m near 1, where ln |a| is small; on
// the real axis ln |re a| itself)
fn clog(a: C) -> C {
    let (m, s) = if a.0.abs() >= a.1.abs() { (a.0.abs(), a.1.abs()) } else { (a.1.abs(), a.0.abs()) };
    let re = if s == 0.0 || m == 0.0 {
        m.ln()
    } else if (0.5..=2.0).contains(&m) {
        ((m - 1.0) * (m + 1.0) + s * s).ln_1p() / 2.0
    } else {
        m.ln() + ((s / m) * (s / m)).ln_1p() / 2.0
    };
    (re, a.1.atan2(a.0))
}
// sqrt by the half-sum of |a| and |re a|, the other part divided from it (no
// cancellation; the same values on the real axis, and the same sign rule:
// a negative imaginary part, not -0, takes the lower root)
fn csqrt(a: C) -> C {
    let t = (a.0.abs() / 2.0 + (a.0 / 2.0).hypot(a.1 / 2.0)).sqrt();
    if t == 0.0 {
        return (0.0, 0.0);
    }
    let (re, im) = if a.0 >= 0.0 { (t, a.1.abs() / (2.0 * t)) } else { (a.1.abs() / (2.0 * t), t) };
    (re, if a.1 < 0.0 { -im } else { im })
}
fn csin(a: C) -> C {
    (a.0.sin() * a.1.cosh(), a.0.cos() * a.1.sinh())
}
fn ccos(a: C) -> C {
    (a.0.cos() * a.1.cosh(), -a.0.sin() * a.1.sinh())
}
fn csinh(a: C) -> C {
    (a.0.sinh() * a.1.cos(), a.0.cosh() * a.1.sin())
}
fn ccosh(a: C) -> C {
    (a.0.cosh() * a.1.cos(), a.0.sinh() * a.1.sin())
}
const I: C = (0.0, 1.0);
const ONE: C = (1.0, 0.0);
fn cadd(a: C, b: C) -> C {
    (a.0 + b.0, a.1 + b.1)
}
fn csub(a: C, b: C) -> C {
    (a.0 - b.0, a.1 - b.1)
}
// 1/z without overflow or underflow of |z|^2
fn crecip(z: C) -> C {
    if z.0.abs() >= z.1.abs() {
        let r = z.1 / z.0;
        let d = 1.0 + r * r;
        ((1.0 / z.0) / d, -(r / z.0) / d)
    } else {
        let r = z.0 / z.1;
        let d = 1.0 + r * r;
        ((r / z.1) / d, -(1.0 / z.1) / d)
    }
}
// |z| past which the inverse functions take their leading asymptotic terms:
// asinh z = ln(2z) + O(z^-2) (for re z >= 0), acosh z = ln(2z) + O(z^-2),
// atanh z = 1/z + sign(im z) i pi/2 + O(z^-3); the next terms are below a
// double's precision there, and the general forms overflow near the top of
// the double range
const HUGE: f64 = 1e100;
fn huge(z: C) -> bool {
    z.0.abs() > HUGE || z.1.abs() > HUGE
}
// ln(2z), its parts kept apart so that 2z can't overflow
fn cln2z(z: C) -> C {
    let l = clog(z);
    (l.0 + std::f64::consts::LN_2, l.1)
}

// asin z = -i log(i z + sqrt(1 - z^2)) on the real axis (its cut values are
// Sage's there); off it, Kahan's form (Branch cuts for complex elementary
// functions, 1987) of the same principal branch, which neither squares z nor
// subtracts nearly equal terms
fn casin(z: C) -> C {
    if z.1 == 0.0 {
        // (past +-1 on the real axis Sage's values, which the log form gave
        // there too, without its cancellation: sign(x) pi/2 - i sign(x) acosh |x|)
        let x = z.0;
        if x.abs() > 1.0 {
            return (std::f64::consts::FRAC_PI_2.copysign(x), -x.abs().acosh().copysign(x));
        }
        let w = clog(cadd(cmul(I, z), csqrt(csub(ONE, cmul(z, z)))));
        return cmul((0.0, -1.0), w);
    }
    if huge(z) {
        let w = casinh((-z.1, z.0));
        return (w.1, -w.0);
    }
    let (a, b) = (csqrt(csub(ONE, z)), csqrt(cadd(ONE, z)));
    (z.0.atan2(a.0 * b.0 - a.1 * b.1), (a.0 * b.1 - a.1 * b.0).asinh())
}
fn cacos(z: C) -> C {
    if z.1 == 0.0 {
        // (past +-1: i acosh x for x > 1, pi - i acosh(-x) for x < -1, Sage's)
        let x = z.0;
        if x > 1.0 {
            return (0.0, x.acosh());
        }
        if x < -1.0 {
            return (std::f64::consts::PI, -(-x).acosh());
        }
        return csub((std::f64::consts::FRAC_PI_2, 0.0), casin(z));
    }
    if huge(z) {
        // (acos z = -i ln(2z) for im z >= 0, its conjugate's conjugate below:
        // the real part is arg z itself, which pi/2 - asin z would cancel)
        if z.1 >= 0.0 {
            let l = cln2z(z);
            return (l.1, -l.0);
        }
        let l = cln2z((z.0, -z.1));
        return (l.1, l.0);
    }
    let (a, b) = (csqrt(csub(ONE, z)), csqrt(cadd(ONE, z)));
    (2.0 * a.0.atan2(b.0), (b.0 * a.1 - b.1 * a.0).asinh())
}
// acosh z = log(z + sqrt(z + 1) sqrt(z - 1)), Kahan's form (off the real axis)
fn cacosh(z: C) -> C {
    if huge(z) {
        return cln2z(z);
    }
    let (a, b) = (csqrt(csub(z, ONE)), csqrt(cadd(z, ONE)));
    ((a.0 * b.0 + a.1 * b.1).asinh(), 2.0 * a.1.atan2(b.0))
}
// asinh z = -i asin(i z); on the imaginary axis (where i z is real, and
// asin's real-axis form would cancel) Sage's values: i asin(y) for |y| <= 1,
// sign(y) (acosh |y| + i pi/2) past the branch points
fn casinh(z: C) -> C {
    if z.0 == 0.0 {
        let y = z.1;
        if y.abs() <= 1.0 {
            return (0.0, y.asin());
        }
        return ((y.abs()).acosh().copysign(y), std::f64::consts::FRAC_PI_2.copysign(y));
    }
    if huge(z) {
        // (asinh is odd: ln(2z) on the right half-plane)
        if z.0 > 0.0 {
            return cln2z(z);
        }
        let w = cln2z((-z.0, -z.1));
        return (-w.0, -w.1);
    }
    let w = casin((-z.1, z.0));
    (w.1, -w.0)
}
// atanh z = (log(1 + z) - log(1 - z)) / 2, as Kahan (off the real axis): the
// imaginary part by one atan2; the real part, log(|1 + z| / |1 - z|) / 2, by
// log1p of 4x/|1 - z|^2 where that quotient is small (far from +-1, where the
// two logs would cancel), else as the difference of the two logs by hypot
// (near +-1, where the quotient rounds to -1 or blows up)
const FAR: f64 = 1.0 / ((1u64 << 60) as f64 * (1u64 << 60) as f64 * (1u64 << 60) as f64 * (1u64 << 60) as f64 * (1u64 << 60) as f64);
// the real part x/|z|^2 of arctanh z for a huge z, over FAR = 2^-300: a normal
// number where the part itself is below them
fn atanh_far((x, y): C) -> f64 {
    let (a, b) = (x * FAR, y * FAR);
    let m = a.abs().max(b.abs());
    let (a, b) = (a / m, b / m);
    a / (a * a + b * b) / m
}
// atanh of a real number by that of |x|: std's is ln_1p(2x/(1 - x))/2, which
// cancels near -1 (atanh(-1 + 2^-53) came out as -18.37, not -18.71)
fn atanh_real(x: f64) -> f64 {
    x.abs().atanh().copysign(x)
}
fn catanh(z: C) -> C {
    let (x, y) = z;
    if x.abs() > 1e10 || y.abs() > 1e10 {
        // (1/z + sign(y) i pi/2: the O(z^-3) rest is below precision here, and
        // 2y and |1 - z|^2 below would overflow near the top of the range)
        let r = crecip(z);
        let re = if x.abs().max(y.abs()) > 1e150 { atanh_far(z) * FAR } else { r.0 };
        return (re, std::f64::consts::FRAC_PI_2.copysign(y) + r.1);
    }
    let d = (1.0 - x) * (1.0 - x) + y * y;
    let q = 4.0 * x / d;
    let re = if q.abs() <= 0.5 { q.ln_1p() / 4.0 } else { ((1.0 + x).hypot(y).ln() - (1.0 - x).hypot(y).ln()) / 2.0 };
    (re, (2.0 * y).atan2((1.0 - x) * (1.0 + x) - y * y) / 2.0)
}
// atan z = -i atanh(i z); on the imaginary axis Sage's values: i atanh(y)
// for |y| < 1, sign(y) pi/2 + i atanh(1/y) past the branch points (+-i
// themselves are poles, as before)
fn catan(z: C) -> C {
    if z.0 == 0.0 {
        let y = z.1;
        if y.abs() < 1.0 {
            return (0.0, atanh_real(y));
        }
        if y.abs() > 1.0 {
            return (std::f64::consts::FRAC_PI_2.copysign(y), atanh_real(1.0 / y));
        }
        let iz = cmul(I, z);
        return cmul((0.0, 0.5), csub(clog(csub(ONE, iz)), clog(cadd(ONE, iz))));
    }
    let w = catanh((-z.1, z.0));
    (w.1, -w.0)
}
// tanh z: sinh z / cosh z, except where both overflow (|re z| > 20, where
// tanh z is sign(re z) to double precision, with an exponentially small
// imaginary part sin(2y) / cosh(2x))
fn ctanh(z: C) -> C {
    if z.0.abs() > 20.0 {
        return (1.0f64.copysign(z.0), 4.0 * z.1.sin() * z.1.cos() * (-2.0 * z.0.abs()).exp());
    }
    cdiv(csinh(z), ccosh(z))
}
// tan z = -i tanh(i z) where its imaginary part passes 20 (else sin z / cos z)
fn ctan(z: C) -> C {
    if z.1.abs() > 20.0 {
        let w = ctanh((-z.1, z.0));
        return (w.1, -w.0);
    }
    cdiv(csin(z), ccos(z))
}

/// Refuses f's RR or CC value r at v where its doubles may have left the
/// normal ones (Sage's has MPFR's exponents): a 0 part is kept where Sage's
/// value has an exact 0 there, infinities at a pole (a real argument 0, 1
/// or -1: log(0), atanh(1), cot(0); (-2.0)! is NaN); the functions whose values are exact
/// (floor, sign, the parts, ...) and binomial's exact 0s keep theirs.
fn check_float_value(f: &Fun, v: &[C], r: &Num) {
    let (x, y) = v[0];
    let real = v.iter().all(|z| z.1 == 0.0);
    let special = real && v.len() == 1 && (x == 0.0 || x == 1.0 || x == -1.0 || *f == Fun::Factorial && x < 0.0 && x.floor() == x);
    let zero_ok = |i: usize| match f {
        Fun::Sign | Fun::Floor | Fun::Ceil | Fun::Conjugate | Fun::RealPart | Fun::ImagPart | Fun::Heaviside | Fun::Binomial => true,
        // (real-valued; arg and atan2 are 0 on the positive real axis only)
        Fun::Arg => i == 1 || y == 0.0,
        Fun::Atan2 => i == 1 || x == 0.0,
        Fun::Abs => i == 1 || (x == 0.0 && y == 0.0),
        // (the exact 0s of Sage's values, as the front end's tables for an
        // element of CC, lib/_sage_expr.py's _CC_REAL_ON_REALS and the
        // others: real on the real line; the real part of the odd functions
        // and the imaginary part of the even ones on the imaginary axis;
        // arccos(2) and arccosh(1/2) imaginary; and at 0, 1 or -1, as
        // log(1) and log(-1)'s real part)
        _ => {
            let n = f.name();
            let n = n.as_str();
            if v.len() != 1 {
                false
            } else if i == 1 {
                real || (x == 0.0 && matches!(n, "cos" | "cosh" | "sec" | "sech")) || special
            } else {
                special
                    || (x == 0.0 && matches!(n, "sin" | "tan" | "sinh" | "tanh" | "cot" | "csc" | "coth" | "csch" | "arcsin" | "arctanh"))
                    || (x == 0.0 && n == "arctan" && y.abs() < 1.0)
                    || (x == 0.0 && n == "arcsinh" && y.abs() <= 1.0)
                    || (real && n == "arccos" && x >= 1.0)
                    || (real && n == "arccosh" && x.abs() <= 1.0)
                    || (n == "log" && x == 0.0 && y.abs() == 1.0)
            }
        }
    };
    let copies = matches!(f, Fun::Conjugate | Fun::RealPart | Fun::ImagPart);
    if copies {
        return;
    }
    crate::num::check_float_value(&f.name(), v, r, special, zero_ok);
}

/// f at float arguments, the value Sage's fields and symbolic ring give
/// (arctanh(CC(2)), arctanh(SR(2.0))): float_eval's, but on the cuts of
/// arctanh and arccosh the principal logarithms' values, whatever the sign
/// of the zero imaginary part: (log(1 + x) - log(1 - x))/2, of imaginary part
/// -sign(x) pi/2, and log(x + sqrt(x + 1) sqrt(x - 1)) = arccosh(-x) + I pi.
/// (The n() of an exact constant, arctanh(2).n(), has float_eval's branch,
/// also as in Sage.)
pub fn field_eval(f: &Fun, v: &[C]) -> Option<C> {
    let (x, y) = v[0];
    match f {
        // (arctanh(1/x) by the exact |x| - 1: 1/x next to 1 has lost its digits)
        Fun::Atanh if y == 0.0 && x.abs() > 1.0 && !huge(v[0]) => Some(((2.0 / (x.abs() - 1.0)).ln_1p().copysign(x) / 2.0, -std::f64::consts::FRAC_PI_2.copysign(x))),
        Fun::Atanh if x == 0.0 && y.is_infinite() => Some((0.0, std::f64::consts::FRAC_PI_2.copysign(y))),
        Fun::Atanh if y == 0.0 && x.abs() > 1.0 => Some((1.0 / x, -std::f64::consts::FRAC_PI_2.copysign(x))),
        Fun::Acosh if y == 0.0 && x < -1.0 => Some(((-x).acosh(), std::f64::consts::PI)),
        _ => float_eval(f, v),
    }
}

/// f at complex floats (real arguments in the real domain stay real), on the
/// cuts of arctanh and arccosh the branch of Sage's n() of an exact constant.
pub fn float_eval(f: &Fun, v: &[C]) -> Option<C> {
    let z = v[0];
    let real = z.1 == 0.0;
    let x = z.0;
    let r = |y: f64| Some((y, 0.0));
    match f {
        Fun::Sin => if real { r(x.sin()) } else { Some(csin(z)) },
        Fun::Cos => if real { r(x.cos()) } else { Some(ccos(z)) },
        Fun::Tan => if real { r(x.tan()) } else { Some(ctan(z)) },
        Fun::Cot => if real { r(1.0 / x.tan()) } else { Some(cdiv(ONE, ctan(z))) },
        Fun::Sec => if real { r(1.0 / x.cos()) } else { Some(cdiv(ONE, ccos(z))) },
        Fun::Csc => if real { r(1.0 / x.sin()) } else { Some(cdiv(ONE, csin(z))) },
        Fun::Asin => if real && x.abs() <= 1.0 { r(x.asin()) } else { Some(casin(z)) },
        Fun::Acos => if real && x.abs() <= 1.0 { r(x.acos()) } else { Some(cacos(z)) },
        Fun::Atan => if real { r(x.atan()) } else { Some(catan(z)) },
        Fun::Acot => if real { r((1.0 / x).atan()) } else { Some(catan(cdiv(ONE, z))) },
        Fun::Asec => if real && x.abs() >= 1.0 { r((1.0 / x).acos()) } else { Some(cacos(cdiv(ONE, z))) },
        Fun::Acsc => if real && x.abs() >= 1.0 { r((1.0 / x).asin()) } else { Some(casin(cdiv(ONE, z))) },
        Fun::Atan2 => {
            if real && v[1].1 == 0.0 {
                r(x.atan2(v[1].0))
            } else {
                None
            }
        }
        Fun::Sinh => if real { r(x.sinh()) } else { Some(csinh(z)) },
        Fun::Cosh => if real { r(x.cosh()) } else { Some(ccosh(z)) },
        Fun::Tanh => if real { r(x.tanh()) } else { Some(ctanh(z)) },
        Fun::Coth => if real { r(1.0 / x.tanh()) } else { Some(cdiv(ONE, ctanh(z))) },
        Fun::Sech => if real { r(1.0 / x.cosh()) } else { Some(cdiv(ONE, ccosh(z))) },
        Fun::Csch => if real { r(1.0 / x.sinh()) } else { Some(cdiv(ONE, csinh(z))) },
        Fun::Asinh => if real { r(x.asinh()) } else { Some(casinh(z)) },
        // (on the real axis below 1, Sage's branch: arccosh(x) = i arccos(x) for
        // |x| <= 1, and I*pi - arccosh(-x) for x < -1)
        Fun::Acosh => if !real { Some(cacosh(z)) } else if x >= 1.0 { r(x.acosh()) } else if x < -1.0 { Some((-(-x).acosh(), std::f64::consts::PI)) } else { Some((0.0, x.acos())) },
        // (on the real axis past +-1, Sage's branch: arctanh(1/x) + sign(x) I*pi/2)
        Fun::Atanh => if !real { Some(catanh(z)) } else if x.abs() < 1.0 { r(atanh_real(x)) } else if x.abs() > 1.0 { Some((atanh_real(1.0 / x), std::f64::consts::FRAC_PI_2.copysign(x))) } else { Some(cmul((0.5, 0.0), csub(clog(cadd(ONE, z)), clog(csub(ONE, z))))) },
        Fun::Acoth => if real && x.abs() > 1.0 { r(atanh_real(1.0 / x)) } else { None },
        Fun::Asech => if real && x > 0.0 && x <= 1.0 { r((1.0 / x).acosh()) } else { None },
        Fun::Acsch => if real { r((1.0 / x).asinh()) } else { None },
        // (a negative real number has +I*pi whatever the sign of its zero imaginary part, as in Sage's symbolic ring)
        Fun::Log => if real && x > 0.0 { r(x.ln()) } else if real && x < 0.0 { Some(((-x).ln(), std::f64::consts::PI)) } else { Some(clog(z)) },
        // (|x| itself on the real line: x^2 leaves the doubles first)
        Fun::Abs => r(if real { x.abs() } else { cabs(z) }),
        Fun::Sign => if real { r(if x > 0.0 { 1.0 } else if x < 0.0 { -1.0 } else { 0.0 }) } else { None },
        Fun::Floor => if real { r(x.floor()) } else { None },
        Fun::Ceil => if real { r(x.ceil()) } else { None },
        Fun::Gamma => if real { r(gamma_plus(x, 0)?) } else { None },
        Fun::Factorial => if real { r(gamma_plus(x, 1)?) } else { None },
        Fun::Erf => if real { r(erf(x)) } else { None },
        Fun::Conjugate => Some((z.0, -z.1)),
        Fun::RealPart => r(z.0),
        Fun::ImagPart => r(z.1),
        Fun::Arg => r(z.1.atan2(z.0)),
        Fun::Heaviside => if real && x != 0.0 { r(if x > 0.0 { 1.0 } else { 0.0 }) } else { None },
        Fun::DiracDelta => if real && x != 0.0 { r(0.0) } else { None },
        Fun::Binomial => {
            if real && v[1].1 == 0.0 {
                let (n, k) = (x, v[1].0);
                r(gamma(n + 1.0) / (gamma(k + 1.0) * gamma(n - k + 1.0)))
            } else {
                None
            }
        }
        _ => None,
    }
}

/// Gamma(x + s) for s = 0 or 1, the double nearest to it: x + s is taken exactly (1 + 1e-17 is not 1) and the value
/// found with about 90 bits, so 3! is 6 and 170! has all its digits.  Gamma(0.0) and (-1.0)! are +infinity,
/// Gamma(-0.0) is -infinity, and the poles after them have no value (NaN), as for Sage's real numbers.
fn gamma_plus(x: f64, s: i64) -> Option<f64> {
    use sagebrush_ball::Ball;
    const WP: u64 = 90;
    let t = s as f64;
    if x + t > 172.0 {
        return Some(f64::INFINITY);
    }
    if x == -t {
        return Some(if s == 0 { f64::INFINITY.copysign(x) } else { f64::INFINITY });
    }
    if x.is_nan() || x < 0.0 && x + t < 0.0 && x.floor() == x {
        return Some(f64::NAN);
    }
    if x < -200.0 {
        // (below the doubles, even next to a pole)
        return Some(if (x + t).floor() % 2.0 == 0.0 { 0.0 } else { -0.0 });
    }
    // Gamma(z) = Gamma(z + n)/(z (z + 1) ... (z + n - 1)), z + n >= 1
    let z = Ball::from_f64_exact(x)?.add(&Ball::from_i64(s), u64::MAX);
    let n = (1.0 - t - x.floor()).max(0.0) as i64;
    let at = |j: i64| z.add(&Ball::from_i64(j), u64::MAX);
    let g = sagebrush_ball::lgamma(&at(n), WP)?.exp(WP)?;
    let below = (0..n).fold(Ball::from_i64(1), |p, j| p.mul(&at(j), WP));
    Some(nearest_double(&g.mul(&below.recip(WP)?, WP)))
}

/// The midpoint of b as a double, rounded once: to the nearest one, half to even, with fewer bits below 2^-1022.
/// (to_f64_approx cuts to 60 bits first, so 1 value in 250 was the neighbour of the nearest double.)
fn nearest_double(b: &sagebrush_ball::Ball) -> f64 {
    let (m, e) = b.mid();
    let (a, bits) = (m.abs(), m.bits() as i64);
    let keep = (bits + e + 1074).min(53);
    if m.is_zero() || keep < 0 {
        return if m.is_negative() { -0.0 } else { 0.0 };
    }
    let cut = (bits - keep).max(0);
    let mut q = &a >> cut as u64;
    if cut > 0 {
        let (rest, half) = (&a - (&q << cut as u64), BigInt::one() << (cut - 1) as u64);
        if rest > half || rest == half && (&q & BigInt::one()).is_one() {
            q += BigInt::one();
        }
    }
    // q <= 2^53 and 2^k are doubles, and so is their product, or it is past the largest one
    let k = e + cut;
    let two_k = match k {
        1024.. => f64::INFINITY,
        -1022.. => f64::from_bits(((k + 1023) as u64) << 52),
        _ => f64::from_bits(1 << (k + 1074)),
    };
    let r = q.to_f64().unwrap_or(f64::INFINITY) * two_k;
    if m.is_negative() { -r } else { r }
}

/// The gamma function for the binomial coefficients (Lanczos, g = 7, n = 9: about 15 digits, and huge numbers at the
/// poles; everything else takes gamma_plus).
pub fn gamma(z: f64) -> f64 {
    if z < 0.5 {
        return std::f64::consts::PI / ((std::f64::consts::PI * z).sin() * gamma(1.0 - z));
    }
    let z = z - 1.0;
    let c = [
        0.999_999_999_999_809_9,
        676.520_368_121_885_1,
        -1_259.139_216_722_402_8,
        771.323_428_777_653_1,
        -176.615_029_162_140_6,
        12.507_343_278_686_905,
        -0.138_571_095_265_720_12,
        9.984_369_578_019_572e-6,
        1.505_632_735_149_311_6e-7,
    ];
    let mut a = c[0];
    for (i, ci) in c.iter().enumerate().skip(1) {
        a += ci / (z + i as f64);
    }
    let t = z + 7.5;
    // (t^(z + 1/2) overflows from about z = 143 while gamma still fits up to
    // about 171.6: there the power is split in halves around exp(-t))
    if (z + 0.5) * t.ln() < 700.0 {
        return (2.0 * std::f64::consts::PI).sqrt() * t.powf(z + 0.5) * (-t).exp() * a;
    }
    let h = t.powf((z + 0.5) / 2.0);
    (2.0 * std::f64::consts::PI).sqrt() * a * h * (h * (-t).exp())
}

/// erf (Abramowitz-Stegun 7.1.26 is too coarse; use the series / continued
/// fraction pair for about 15 digits).
pub fn erf(x: f64) -> f64 {
    if x < 0.0 {
        return -erf(-x);
    }
    // (erf(0) is 0, of 0's sign: the series below never met its stopping test
    // there, 0 < 1e-17 * 0, and n(erf(arg(e))) ran forever, past Stop)
    if x == 0.0 {
        return x;
    }
    if x < 2.5 {
        // Taylor series: under 60 terms for x < 2.5; at most 200, each a poll
        // of Stop
        let mut sum = x;
        let mut term = x;
        let x2 = x * x;
        let mut n = 0.0;
        for _ in 0..200 {
            sagebrush_interrupt::check();
            n += 1.0;
            term *= -x2 / n;
            let t = term / (2.0 * n + 1.0);
            sum += t;
            if t.abs() <= 1e-17 * sum.abs() {
                break;
            }
        }
        sum * 2.0 / std::f64::consts::PI.sqrt()
    } else {
        // continued fraction for erfc
        let mut f = 0.0;
        for k in (1..60).rev() {
            f = (k as f64 / 2.0) / (x + f);
        }
        1.0 - (-x * x).exp() / std::f64::consts::PI.sqrt() / (x + f)
    }
}


/// atan2 of real floats on an axis or a diagonal, as Sage: an exact angle
/// (atan2(SR(RDF(1.5)), SR(RDF(1.5))) is 1/4*pi, atan2(1.0, 0.0) is 1/2*pi),
/// NaN at the origin; None elsewhere (the float is computed).
fn atan2_float_angle(v: &[(f64, f64)], k: crate::num::Fk) -> Option<Expr> {
    if v.len() != 2 || v[0].1 != 0.0 || v[1].1 != 0.0 {
        return None;
    }
    let (y, x) = (v[0].0, v[1].0);
    if !y.is_finite() || !x.is_finite() {
        return None;
    }
    if y == 0.0 && x == 0.0 {
        // (Sage's symbolic NaN, not a float)
        let _ = k;
        return Some(constant(Const::Undefined));
    }
    let q = if x == 0.0 {
        if y > 0.0 { qq(1, 2) } else { qq(-1, 2) }
    } else if y == 0.0 {
        if x > 0.0 { return Some(zero()) } else { qq(1, 1) }
    } else if y.abs() == x.abs() {
        match (y > 0.0, x > 0.0) {
            (true, true) => qq(1, 4),
            (true, false) => qq(3, 4),
            (false, false) => qq(-3, 4),
            (false, true) => qq(-1, 4),
        }
    } else {
        return None;
    };
    Some(pi_times(q))
}

#[cfg(test)]
mod tests {
    use super::*;

    const INF: f64 = f64::INFINITY;

    /// (log(1 + z) - log(1 - z))/2 and log(z + sqrt(z + 1) sqrt(z - 1)) with
    /// principal logarithms and roots (a zero imaginary part counts as +0),
    /// computed apart from field_eval's forms.
    fn by_logs(f: &Fun, z: C) -> C {
        let plus = |z: C| (z.0, if z.1 == 0.0 { 0.0 } else { z.1 });
        let log = |z: C| clog(plus(z));
        let root = |z: C| {
            let l = log(z);
            let m = (l.0 / 2.0).exp();
            (m * (l.1 / 2.0).cos(), m * (l.1 / 2.0).sin())
        };
        if *f == Fun::Atanh {
            return cmul((0.5, 0.0), csub(log(cadd(ONE, z)), log(csub(ONE, z))));
        }
        log(cadd(z, cmul(root(cadd(z, ONE)), root(csub(z, ONE)))))
    }

    #[test]
    fn field_values_are_the_principal_logarithms() {
        let xs = [-1e8, -3.0, -2.0, -1.0 - 1e-9, -0.5, 0.0, 0.5, 1.0 + 1e-9, 2.0, 3.0, 1e8];
        let ys = [0.0, -0.0, 1e-3, -1e-3, 0.5, -0.5, 1.0, -1.0, 7.0, -7.0];
        for f in [Fun::Atanh, Fun::Acosh] {
            for x in xs {
                for y in ys {
                    let (a, b) = (field_eval(&f, &[(x, y)]).unwrap(), by_logs(&f, (x, y)));
                    // (the logarithms cancel: absolute agreement only)
                    assert!((a.0 - b.0).abs() < 1e-6 && (a.1 - b.1).abs() < 1e-6, "{f:?} at {x} {y}: {a:?} {b:?}");
                }
            }
        }
    }

    #[test]
    fn factorial_and_gamma_at_doubles() {
        let f = |x: f64| float_eval(&Fun::Factorial, &[(x, 0.0)]).unwrap().0;
        let g = |x: f64| float_eval(&Fun::Gamma, &[(x, 0.0)]).unwrap().0;
        let mut p = 1.0;
        for n in 1..=22 {
            // (22! is the last one that is a double)
            p *= n as f64;
            assert_eq!((f(n as f64), g(n as f64 + 1.0)), (p, p));
        }
        for n in 2..400 {
            assert!(f(-n as f64).is_nan() && g(1.0 - n as f64).is_nan(), "{n}");
        }
        assert!(f(-1e20).is_nan() && f(f64::NAN).is_nan() && f(-INF).is_nan() && g(-INF).is_nan());
        assert_eq!((f(-1.0), g(0.0), g(-0.0), f(-0.0), f(0.0)), (INF, INF, -INF, 1.0, 1.0));
        assert_eq!((f(171.0), f(INF), f(1e20), g(172.0)), (INF, INF, INF, INF));
        // (x, x!, Gamma(x)): mpmath with 400 bits, rounded to the nearest double
        for (x, a, b) in [
            (170.0, 7.257415615307999e+306, 4.269068009004705e+304),
            (170.6, 1.5858969096672565e+308, 9.295995953500918e+305),
            (-0.5, 1.772453850905516, -3.544907701811032),
            (-2.5, 2.363271801207355, -0.9453087204829419),
            (-171.5, -3.3127395215386074e-308, 1.9316265431712e-310),
            (-0.999999999999999, 1000799917193443.0, -1000799917193444.0),
            (-1.000000000000001, -900719925474099.8, 900719925474098.8),
            (-1.99999999999999, -100079991719344.78, 50039995859672.64),
            (-179.9999999999999, -7.8811736e-315, 4.37843e-317),
            (0.1, 0.9513507698668732, 9.51350769866873),
            (1e-05, 0.9999942279422557, 99999.42279422555),
            (-1e-09, 1.0000000005772156, -1000000000.5772156),
            (1.4142135623730951, 1.2538154806428918, 0.8865814287192592),
            (-3.141592653589793, -3.190906687308356, 1.0156971444602194),
            (143.3, 1.7105879630782954e+248, 1.1937110698383078e+246),
            (0.4616321449683623, 0.8856031944108887, 1.918417519368334),
            (-1.9999999999999998, -4503599627370496.0, 2251799813685248.5),
            (-73.851, -2.9545015791186574e-105, 4.000625014039969e-107),
            (24.153, 1.0126508009988561e+24, 4.192650192517932e+22),
            (-31.614, -1.54141951450509e-33, 4.875749713750522e-35),
            (43.254, 1.576328721169401e+53, 3.644353634737599e+51),
            (50.23, 7.499989173732868e+64, 1.4931294393256757e+63),
            (-129.031, -7.207543958270693e-215, 5.585901030194832e-217),
            (-145.786, -1.8193250347567335e-251, 1.2479422130772047e-253),
            (117.99, 4.466101887567588e+194, 3.785152883776242e+192),
            (-67.007, -2.5486067897521946e-91, 3.8034933510710735e-93),
            (-75.014, -2.033530673273607e-106, 2.7108682023003803e-108),
            (168.606, 5.652479419271689e+303, 3.3524782150526603e+301),
            (0.484, 0.8858161523790002, 1.8301986619400832),
            (117.668, 9.602689561193318e+193, 8.160833498651561e+191),
            (2.433, 3.088881586197694, 1.269577306287585),
            (54.502, 1.721841219191563e+72, 3.159225751700053e+70),
            (-101.803, -1.4272079659223281e-159, 1.4019311473358626e-161),
            (53.155, 7.923507883166858e+69, 1.4906420624902375e+68),
            (127.774, 1.287164639882761e+215, 1.0073760231993683e+213),
            (17.418, 1182588135834255.2, 67894599600083.555),
            (87.201, 5.179226213869482e+132, 5.939411490544239e+130),
            (64.852, 4.442204905796857e+90, 6.849757765060225e+88),
            (-129.51, -6.842645259584648e-217, 5.283487961998802e-219),
            (92.634, 2.1990831877061805e+143, 2.3739482130817848e+141),
            (39.152, 3.5677666418043767e+46, 9.112603805180773e+44),
            (-53.594, -3.859116134810863e-69, 7.200649577958098e-71),
            (-140.076, 9.491654397445366e-239, -6.776074700480715e-241),
            (126.969, 2.5922740387333627e+213, 2.0416590181330583e+211),
            (1.28, 1.152919649935737, 0.9007184765122945),
            (80.024, 7.951854853606824e+118, 9.936837515753803e+116),
            (131.22, 2.4786101631562352e+222, 1.8888966340163353e+220),
            (78.521, 1.101510043801952e+116, 1.402822230743307e+114),
            (144.752, 2.3409146787475735e+251, 1.6171898687048007e+249),
            (-23.612, -4.39239534964067e-22, 1.860238586159864e-23),
            (106.291, 4.46090146085877e+170, 4.196875992190091e+168),
            (-7.721, -0.0014158732140600804, 0.00018337951224712867),
            (149.388, 2.6593881096991594e+261, 1.780188575855597e+259),
            (131.237, 2.6930399718139154e+222, 2.0520432285208557e+220),
            (-118.815, 2.9543995132833713e-194, -2.486554318295982e-196),
            (-106.49, 2.9613602011751825e-169, -2.780881022795739e-171),
            (-80.564, 3.03162048620281e-118, -3.762996482551525e-120),
            // (rounded twice, by way of 60 bits, these are the neighbours of the nearest double)
            (9.402645312669506, 906088.5508930938, 96365.28027619985),
            (156.06736220016666, 1.0500646869641516e+276, 6.728278559724579e+273),
            (72.44665331144049, 4.154510334516873e+104, 5.7345786790965665e+102),
            (-1.9052259016646023, -11.113844231486548, 5.8333472276312985),
            (115.0, 2.925093693493016e+188, 2.5435597334721877e+186),
        ] {
            assert_eq!((f(x), g(x)), (a, b), "{x}");
        }
        assert_eq!((f(1e-20), f(1e-310), g(1e-310)), (1.0, 1.0, INF));
        assert!(f(-200.5) == 0.0 && f(-200.5).is_sign_positive() && f(-201.5) == 0.0 && f(-201.5).is_sign_negative());
    }

    #[test]
    fn a_ball_is_rounded_once() {
        use sagebrush_ball::Ball;
        let r = |m: BigInt, e: i64| nearest_double(&Ball::exact(m, e));
        let two = |k: u64| BigInt::one() << k;
        let one = BigInt::one;
        // halves to even, and a bit far below a half decides it
        assert_eq!(r(two(53) + one(), -53), 1.0);
        assert_eq!(r(two(54) + BigInt::from(6), -54), 1.0 + 2.0 * f64::EPSILON);
        assert_eq!(r(two(153) + two(100) + one(), -153), 1.0 + f64::EPSILON);
        assert_eq!(r(-(two(153) + two(100) + one()), -153), -1.0 - f64::EPSILON);
        assert_eq!(r(two(153) + two(100) - one(), -153), 1.0);
        // the least doubles, and the largest
        let least = f64::from_bits(1);
        assert_eq!((r(one(), -1074), r(one(), -1075), r(BigInt::from(3), -1076), r(one(), -1076)), (least, 0.0, least, 0.0));
        assert_eq!(r(BigInt::from(3), -1075), 2.0 * least);
        assert!(r(-one(), -1080).is_sign_negative() && r(BigInt::zero(), 0) == 0.0);
        assert_eq!(r(two(54) - one(), 970), f64::INFINITY);
        assert_eq!((r(two(53) - one(), 971), r(one(), 1023), r(one(), 1024)), (f64::from_bits(0x7fef_ffff_ffff_ffff), 2f64.powi(1023), f64::INFINITY));
    }

    #[test]
    fn cut_values_and_their_two_sides() {
        let h = std::f64::consts::FRAC_PI_2;
        for x in [1.5, 2.0, 1e10, 1e200, INF] {
            // on the cut, for both zeros: arctanh continuous from below for
            // x > 1 and from above for x < -1, arccosh from above for x < -1
            for zero in [0.0, -0.0] {
                let w = field_eval(&Fun::Atanh, &[(x, zero)]).unwrap();
                assert!((w.0 - (1.0 / x).atanh()).abs() <= 1e-15 * w.0 && w.1 == -h, "{x}: {w:?}");
                assert_eq!(field_eval(&Fun::Atanh, &[(-x, zero)]).unwrap(), (-w.0, h));
                assert_eq!(field_eval(&Fun::Acosh, &[(-x, zero)]).unwrap(), (x.acosh(), 2.0 * h));
                // (the branch of an exact constant's n())
                assert_eq!(float_eval(&Fun::Atanh, &[(x, zero)]).unwrap().1, h);
            }
        }
        for y in [1e-12, -1e-12] {
            assert!((field_eval(&Fun::Atanh, &[(2.0, y)]).unwrap().1 - h.copysign(y)).abs() < 1e-11);
            assert!((field_eval(&Fun::Atanh, &[(-2.0, y)]).unwrap().1 - h.copysign(y)).abs() < 1e-11);
            let w = field_eval(&Fun::Acosh, &[(-2.0, y)]).unwrap();
            assert!((w.0 - 2f64.acosh()).abs() < 1e-11 && (w.1 - (2.0 * h).copysign(y)).abs() < 1e-11);
        }
        // odd to the last bit, near -1 as near 1
        for x in [0.5, 0.999, 1.0 - 1e-9, 1.0 - f64::EPSILON / 2.0] {
            assert_eq!(field_eval(&Fun::Atanh, &[(-x, 0.0)]).unwrap().0, -x.atanh());
        }
        assert!((field_eval(&Fun::Atanh, &[(-1.0 + f64::EPSILON / 2.0, 0.0)]).unwrap().0 + 18.714973875118524).abs() < 1e-14);
        // inside the domain nothing changes, and the branch points are finite for arccosh
        assert_eq!(field_eval(&Fun::Atanh, &[(0.5, 0.0)]).unwrap(), (0.5f64.atanh(), 0.0));
        assert_eq!(field_eval(&Fun::Acosh, &[(1.0, 0.0)]).unwrap(), (0.0, 0.0));
        assert_eq!(field_eval(&Fun::Acosh, &[(-1.0, 0.0)]).unwrap(), (0.0, 2.0 * h));
    }

    #[test]
    fn arctanh_is_imaginary_on_the_whole_imaginary_axis() {
        // (its exact 0 real part was refused for |y| > 1 as an underflow)
        for y in [0.5, 1.0, 2.0, -7.0, 1e200] {
            let v = eval(Fun::Atanh, vec![num(Num::fl(0.0, y, crate::num::Fk::CC))]);
            let (re, im) = v.as_num().unwrap().to_c64();
            assert!(re == 0.0 && (im - y.atan()).abs() < 1e-15, "{y}: {re} {im}");
        }
    }

    #[test]
    fn exact_values_at_infinities_and_poles() {
        let s = |t: &str| crate::to_string(&crate::parse::parse(t));
        for (t, v) in [
            ("arctanh(oo)", "-1/2*I*pi"), ("arctanh(-oo)", "1/2*I*pi"), ("arctanh(1)", "+Infinity"), ("arctanh(-1)", "-Infinity"),
            ("arccosh(oo)", "+Infinity"), ("arccosh(-oo)", "+Infinity"),
            ("arcsinh(oo)", "+Infinity"), ("arcsinh(-oo)", "-Infinity"), ("arccot(oo)", "0"), ("arccot(-oo)", "0"),
            ("log(-oo)", "+Infinity"), ("arctanh(2)", "arctanh(2)"), ("arccosh(-2)", "arccosh(-2)"),
        ] {
            assert_eq!(s(t), v, "{t}");
        }
    }

    #[test]
    fn formal_functions_named_as_built_ins() {
        assert_eq!((formal_name("sin"), formal_name("f"), formal_name("@f")), ("@sin".into(), "f".into(), "@@f".into()));
        let f = |n: &str, a: Expr| crate::parse::call(&formal_name(n), vec![a]);
        for n in ["sin", "exp", "sqrt", "log", "gamma", "floor", "integrate", "f"] {
            assert_eq!(crate::to_string(&f(n, zero())), format!("{n}(0)"));
        }
        let x = sym("x");
        assert_ne!(f("sin", x.clone()), fun1(Fun::Sin, &x));
        // (its derivative is formal, and floor's own formal one is another)
        let (d, e) = (crate::diff::diff(&f("floor", x.clone()), "x"), crate::diff::diff(&fun1(Fun::Floor, &x), "x"));
        assert_eq!(crate::to_string(&d), "diff(floor(x), x)");
        assert_eq!(crate::to_string(&e), "diff(floor(x), x)");
        assert!(!sub(&d, &e).is_zero());
        // LaTeX: function('f', latex_name='F'), a function other than f
        let g = crate::parse::call(&format!("f{MARK}0{MARK}F"), vec![x.clone(), sym("y")]);
        assert_ne!(g, crate::parse::call("f", vec![x.clone(), sym("y")]));
        let dg = crate::diff::diff(&crate::diff::diff_n(&g, "x", 2), "y");
        assert_eq!(crate::to_string(&dg), "diff(f(x, y), x, x, y)");
        assert_eq!(crate::to_latex(&dg), "\\frac{\\partial^{3}}{(\\partial x)^{2}\\partial y}F\\left(x, y\\right)");
        for (n, l) in [("f", "f"), ("alpha", "\\alpha"), ("foo", "{\\rm foo}"), ("f1", "f_{1}"), ("foo_bar3", "{\\rm foo}_{{\\rm bar}_{3}}"), ("sin", "{\\rm sin}")] {
            assert_eq!(crate::to_latex(&f(n, x.clone())), format!("{l}\\left(x\\right)"));
        }
        assert_eq!(crate::api::decode(&crate::api::encode(&d)), d);
    }
}
