//! The interface to the front ends: expressions travel as a compact,
//! lossless serialization (canonical, so equal expressions have equal
//! strings), and every operation is one call with string arguments.  The
//! engine keeps no state between calls, so it survives a WebAssembly
//! trap, and the Python objects are just strings (hashable, picklable).
//!
//! Serialization (prefix):
//!   n<p>/<q>        exact rational        z<re>;<im>;   exact complex
//!   f<bits hex>     float                 g<hex>,<hex>   complex float
//!   s<len>:<name>   symbol                c<x>           constant (p e g + - u ?)
//!   A<k>{...}       sum of k terms        M<k>{...}      product
//!   P{b}{x}         power                 F<len>:<name><k>{...}  function
//!   D<len>:<name><m>,<i,...><k>{...}     derivative D[i...](f)(args)
//!   R<op>{a}{b}     relation (= ! < l > g)
//!
//! Calls: "op\x1farg\x1farg..." -> "ok\x1fresult\x1f..." or "err\x1fKind\x1fmessage".

use crate::err::{catch, SymError, R};
use crate::expr::*;
use crate::num::{Num, Q};
use crate::print::{to_latex, to_string};
use sagebrush_bigint::BigInt;
use std::fmt::Write;

// ------------------------------------------------------------------ encoding

pub fn encode(e: &Expr) -> String {
    let mut s = String::new();
    enc(e, &mut s);
    s
}

fn enc_q(q: &Q, s: &mut String) {
    crate::num::check_q_bits(q);
    let _ = write!(s, "{}/{}", q.numer(), q.denom());
}

/// A decimal integer, refused by its length before parsing when it is
/// past the symbolic ring's size limit.
pub fn parse_int(t: &str) -> Option<BigInt> {
    let digits = t.trim_start_matches(['-', '+']).trim_start_matches('0').len() as u64;
    // 10^(d-1) >= 2^((d-1) log2 10)
    crate::num::check_int_bits_at_least((digits.saturating_sub(1) as f64 * std::f64::consts::LOG2_10) as u64);
    let n = t.parse::<BigInt>().ok()?;
    crate::num::check_int_bits(n.bits());
    Some(n)
}

/// A RealField(p) or ComplexField(p) number's wire form, out of line: enc and
/// Dec::expr recurse once per level of the expression, and their frames stay
/// as small as before these numbers (a 2000-deep sqrt chain fits the wasm stack).
#[inline(never)]
fn enc_mp(n: &Num, s: &mut String) {
    match n {
        Num::Mp(x) => {
            let _ = write!(s, "m{};", x.wire());
        }
        Num::Mpc(x) => {
            let _ = write!(s, "w{};", x.wire());
        }
        _ => unreachable!(),
    }
}

/// The number of an 'm' or 'w' wire form, out of line (as enc_mp).
#[inline(never)]
fn dec_mp(c: u8, h: &str) -> Num {
    if c == b'm' {
        Num::mp(crate::mpnum::Mp::from_wire(h).unwrap_or_else(|| bad()))
    } else {
        Num::mpc(crate::mpc::Mpc::from_wire(h).unwrap_or_else(|| bad()))
    }
}

fn enc(e: &Expr, s: &mut String) {
    match &e.kind {
        Kind::Num(Num::Exact(a, b)) => {
            if num_traits::Zero::is_zero(b) {
                s.push('n');
                enc_q(a, s);
                s.push(';');
            } else {
                s.push('z');
                enc_q(a, s);
                s.push(';');
                enc_q(b, s);
                s.push(';');
            }
        }
        // f: RR, g: CC, d: RDF, h: CDF (a complex parent's number stays complex with im 0)
        Kind::Num(Num::Float(a, b, k)) => match k {
            crate::num::Fk::RR => {
                let _ = write!(s, "f{:x};", a.to_bits());
            }
            crate::num::Fk::RDF => {
                let _ = write!(s, "d{:x};", a.to_bits());
            }
            crate::num::Fk::CC => {
                let _ = write!(s, "g{:x},{:x};", a.to_bits(), b.to_bits());
            }
            crate::num::Fk::CDF => {
                let _ = write!(s, "h{:x},{:x};", a.to_bits(), b.to_bits());
            }
        },
        // m: a real of RealField(p), p != 53 (mpnum's wire form); w: a number
        // of ComplexField(p), p != 53 (its parts' wire forms)
        Kind::Num(n @ (Num::Mp(_) | Num::Mpc(_))) => enc_mp(n, s),
        Kind::Sym(n) => {
            let _ = write!(s, "s{}:{}", n.len(), n);
        }
        Kind::Const(c) => {
            s.push('c');
            s.push(match c {
                Const::Pi => 'p',
                Const::E => 'e',
                Const::EulerGamma => 'g',
                Const::Log2 => 'l',
                Const::Infinity => '+',
                Const::MinusInfinity => '-',
                Const::UnsignedInfinity => 'u',
                Const::Undefined => '?',
            });
        }
        Kind::Add(v) | Kind::Mul(v) => {
            let _ = write!(s, "{}{}", if matches!(e.kind, Kind::Add(_)) { 'A' } else { 'M' }, v.len());
            for c in v {
                s.push('{');
                enc(c, s);
                s.push('}');
            }
        }
        Kind::Pow(b, x) => {
            s.push_str("P{");
            enc(b, s);
            s.push_str("}{");
            enc(x, s);
            s.push('}');
        }
        Kind::Fun(f, a) => {
            match f {
                Fun::Deriv(name, idx) => {
                    let ix: Vec<String> = idx.iter().map(|i| i.to_string()).collect();
                    let _ = write!(s, "D{}:{}{},{}", name.len(), name, idx.len(), ix.join(","));
                    if !ix.is_empty() {
                        s.push(',');
                    }
                }
                _ => {
                    let n = match f {
                        Fun::User(n) => format!("@{}", n),
                        _ => f.name(),
                    };
                    let _ = write!(s, "F{}:{}", n.len(), n);
                }
            }
            let _ = write!(s, "{}", a.len());
            for c in a {
                s.push('{');
                enc(c, s);
                s.push('}');
            }
        }
        Kind::Rel(r, a, b) => {
            s.push('R');
            s.push(match r {
                Rel::Eq => '=',
                Rel::Ne => '!',
                Rel::Lt => '<',
                Rel::Le => 'l',
                Rel::Gt => '>',
                Rel::Ge => 'g',
            });
            s.push('{');
            enc(a, s);
            s.push_str("}{");
            enc(b, s);
            s.push('}');
        }
    }
}

struct Dec<'a> {
    s: &'a [u8],
    i: usize,
}

fn bad() -> ! {
    crate::err::value_error("malformed expression")
}

impl<'a> Dec<'a> {
    fn next(&mut self) -> u8 {
        let c = *self.s.get(self.i).unwrap_or_else(|| bad());
        self.i += 1;
        c
    }
    fn until(&mut self, stop: u8) -> &'a str {
        let st = self.i;
        while self.i < self.s.len() && self.s[self.i] != stop {
            self.i += 1;
        }
        if self.i == self.s.len() {
            bad();
        }
        let r = std::str::from_utf8(&self.s[st..self.i]).unwrap_or_else(|_| bad());
        self.i += 1;
        r
    }
    fn number(&mut self) -> usize {
        let st = self.i;
        while self.i < self.s.len() && self.s[self.i].is_ascii_digit() {
            self.i += 1;
        }
        std::str::from_utf8(&self.s[st..self.i]).unwrap().parse().unwrap_or_else(|_| bad())
    }
    fn q(&mut self) -> Q {
        let t = self.until(b';');
        let (n, d) = t.split_once('/').unwrap_or_else(|| bad());
        let (n, d) = (parse_int(n).unwrap_or_else(|| bad()), parse_int(d).unwrap_or_else(|| bad()));
        if num_traits::Zero::is_zero(&d) {
            bad();
        }
        Q::new(n, d)
    }
    /// A count of `k` items of at least `min` bytes each, read from what is
    /// left: a count the remaining bytes can't hold is malformed (before any
    /// item is read or reserved).
    fn count(&mut self, min: usize) -> usize {
        let k = self.number();
        if k.checked_mul(min).is_none_or(|b| b > self.s.len() - self.i) {
            bad();
        }
        k
    }
    fn braced(&mut self) -> Expr {
        if self.next() != b'{' {
            bad();
        }
        let e = self.expr();
        if self.next() != b'}' {
            bad();
        }
        e
    }
    fn name(&mut self) -> String {
        let n = self.number();
        if self.next() != b':' {
            bad();
        }
        let st = self.i;
        if n > self.s.len() - st {
            bad();
        }
        self.i += n;
        std::str::from_utf8(&self.s[st..self.i]).unwrap_or_else(|_| bad()).to_string()
    }
    fn expr(&mut self) -> Expr {
        match self.next() {
            b'n' => raw(Kind::Num(Num::Exact(self.q(), num_traits::Zero::zero()))),
            b'z' => {
                let a = self.q();
                let b = self.q();
                raw(Kind::Num(Num::Exact(a, b)))
            }
            c @ (b'f' | b'd') => {
                let h = self.until(b';');
                let k = if c == b'f' { crate::num::Fk::RR } else { crate::num::Fk::RDF };
                raw(Kind::Num(Num::Float(f64::from_bits(u64::from_str_radix(h, 16).unwrap_or_else(|_| bad())), 0.0, k)))
            }
            c @ (b'g' | b'h') => {
                let h = self.until(b';');
                let (a, b) = h.split_once(',').unwrap_or_else(|| bad());
                let p = |t: &str| f64::from_bits(u64::from_str_radix(t, 16).unwrap_or_else(|_| bad()));
                let k = if c == b'g' { crate::num::Fk::CC } else { crate::num::Fk::CDF };
                raw(Kind::Num(Num::Float(p(a), p(b), k)))
            }
            c @ (b'm' | b'w') => {
                let h = self.until(b';');
                raw(Kind::Num(dec_mp(c, h)))
            }
            b's' => raw(Kind::Sym(self.name().into())),
            b'c' => raw(Kind::Const(match self.next() {
                b'p' => Const::Pi,
                b'e' => Const::E,
                b'g' => Const::EulerGamma,
                b'l' => Const::Log2,
                b'+' => Const::Infinity,
                b'-' => Const::MinusInfinity,
                b'u' => Const::UnsignedInfinity,
                b'?' => Const::Undefined,
                _ => bad(),
            })),
            c @ (b'A' | b'M') => {
                let k = self.count(3);
                let v: Vec<Expr> = (0..k).map(|_| self.braced()).collect();
                raw(if c == b'A' { Kind::Add(v) } else { Kind::Mul(v) })
            }
            b'P' => {
                let b = self.braced();
                let x = self.braced();
                raw(Kind::Pow(b, x))
            }
            b'F' => {
                let n = self.name();
                let f = match n.strip_prefix('@') {
                    Some(u) => Fun::User(u.into()),
                    None => Fun::from_name(&n).unwrap_or_else(|| match n.as_str() {
                        "integrate" => Fun::Integral,
                        "limit" => Fun::Limit,
                        _ => bad(),
                    }),
                };
                let k = self.count(3);
                let v: Vec<Expr> = (0..k).map(|_| self.braced()).collect();
                raw(Kind::Fun(f, v))
            }
            b'D' => {
                let n = self.name();
                let m = self.count(2);
                if self.next() != b',' {
                    bad();
                }
                let mut idx = vec![];
                for _ in 0..m {
                    idx.push(u32::try_from(self.number()).unwrap_or_else(|_| bad()));
                    if self.next() != b',' {
                        bad();
                    }
                }
                let k = self.count(3);
                let v: Vec<Expr> = (0..k).map(|_| self.braced()).collect();
                raw(Kind::Fun(Fun::Deriv(n.into(), idx), v))
            }
            b'R' => {
                let r = match self.next() {
                    b'=' => Rel::Eq,
                    b'!' => Rel::Ne,
                    b'<' => Rel::Lt,
                    b'l' => Rel::Le,
                    b'>' => Rel::Gt,
                    b'g' => Rel::Ge,
                    _ => bad(),
                };
                let a = self.braced();
                let b = self.braced();
                raw(Kind::Rel(r, a, b))
            }
            _ => bad(),
        }
    }
}

pub fn decode(s: &str) -> Expr {
    let mut d = Dec { s: s.as_bytes(), i: 0 };
    let e = d.expr();
    if d.i != d.s.len() {
        bad();
    }
    e
}

// ------------------------------------------------------------------ calls

const SEP: char = '\x1f';

fn kind_name(e: &SymError) -> &'static str {
    match e {
        SymError::DivisionByZero => "ZeroDivisionError",
        SymError::Value(_) => "ValueError",
        SymError::NotImplemented(_) => "NotImplementedError",
        SymError::Internal(_) => "RuntimeError",
        SymError::Type(_) => "TypeError",
        SymError::Overflow(_) => "OverflowError",
        SymError::Memory(_) => "MemoryError",
    }
}

/// One call: "op\x1fargs..." -> "ok\x1fresults..." or "err\x1fKind\x1fmessage".
/// An error dispatch returns is a plain reply; one thrown under it unwinds to
/// here natively, and in WebAssembly traps, which costs the host its instance.
pub fn call(req: &str) -> String {
    crate::err::install_quiet_hook();
    // (an earlier call's error, caught here, isn't the one the host reads after a Stop of this call)
    crate::err::take_last_error();
    let parts: Vec<&str> = req.split(SEP).collect();
    match catch(|| dispatch(parts[0], &parts[1..])).and_then(|r| r) {
        Ok(out) => {
            let mut s = String::from("ok");
            for o in out {
                s.push(SEP);
                s.push_str(&o);
            }
            s
        }
        Err(e) => {
            // (the reply says it: a Stop that comes as this call ends must not be answered by this error)
            crate::err::take_last_error();
            format!("err{}{}{}{}", SEP, kind_name(&e), SEP, e)
        }
    }
}

fn d(s: &str) -> Expr {
    decode(s)
}

fn int_arg(s: &str) -> R<i64> {
    s.parse().map_err(|_| SymError::Value(format!("expected an integer, got {}", s)))
}

fn dispatch(op: &str, a: &[&str]) -> R<Vec<String>> {
    let one_ = |e: Expr| vec![encode(&e)];
    let arg = |i: usize| -> &str { a.get(i).copied().unwrap_or_else(|| crate::err::value_error(format!("{}: missing argument", op))) };
    Ok(match op {
        // constructors
        "sym" => one_(sym(arg(0))),
        "int" => one_(big(parse_int(arg(0)).ok_or_else(|| SymError::Value("bad integer".into()))?)),
        "rat" => {
            let (n, q) = arg(0).split_once('/').unwrap_or((arg(0), "1"));
            let (n, q) = (parse_int(n).unwrap_or_else(|| bad()), parse_int(q).unwrap_or_else(|| bad()));
            if num_traits::Zero::is_zero(&q) {
                return Err(SymError::DivisionByZero);
            }
            one_(qnum(Q::new(n, q)))
        }
        "float" => one_(float(arg(0).parse::<f64>().unwrap_or_else(|_| bad()))),
        "complex" => one_(num(Num::fl(arg(0).parse().unwrap_or_else(|_| bad()), arg(1).parse().unwrap_or_else(|_| bad()), crate::num::Fk::CC))),
        "const" => one_(match arg(0) {
            "pi" => pi(),
            "e" => e(),
            "I" => i(),
            "oo" | "+oo" | "Infinity" => infinity(),
            "-oo" | "-Infinity" => constant(Const::MinusInfinity),
            "uinf" => constant(Const::UnsignedInfinity),
            "euler_gamma" => constant(Const::EulerGamma),
            "log2" => constant(Const::Log2),
            c => return Err(SymError::Value(format!("unknown constant {}", c))),
        }),
        "parse" => one_(crate::parse::try_parse(arg(0))?),
        // arithmetic
        "add" | "sub" | "mul" | "div" | "pow" => {
            let (x, y) = (d(arg(0)), d(arg(1)));
            one_(match crate::infarith::arith(op, &x, &y) {
                Some(r) => r,
                None => match op {
                    "add" => add2(&x, &y),
                    "sub" => sub(&x, &y),
                    "mul" => mul2(&x, &y),
                    "div" => try_div(&x, &y)?,
                    _ => try_pow(&x, &y)?,
                },
            })
        }
        "neg" => one_(crate::infarith::minus(&d(arg(0)))),
        "fun" => one_(crate::parse::try_call(arg(0), a[1..].iter().map(|s| d(s)).collect())?),
        // the name function(name) gives its calls: never a built-in's
        "formal_name" => vec![crate::func::formal_name(arg(0))],
        "rel" => {
            let r = match arg(0) {
                "==" => Rel::Eq,
                "!=" => Rel::Ne,
                "<" => Rel::Lt,
                "<=" => Rel::Le,
                ">" => Rel::Gt,
                ">=" => Rel::Ge,
                _ => bad(),
            };
            one_(relation(r, &d(arg(1)), &d(arg(2))))
        }
        // printing and inspection
        "str" => vec![to_string(&d(arg(0)))],
        "latex" => vec![to_latex(&d(arg(0)))],
        "variables" => free_symbols(&d(arg(0))),
        "operator" => {
            let e = d(arg(0));
            let (tag, ch): (String, Vec<Expr>) = match &e.kind {
                // (an infinity in a direction has no operands, as in Sage)
                _ if crate::infarith::directed(&e).is_some() => ("constant".into(), vec![]),
                Kind::Num(Num::Mp(_)) => ("mp".into(), vec![]),
                Kind::Num(Num::Mpc(_)) => ("mpc".into(), vec![]),
                Kind::Num(n) => (if n.is_exact() { if n.is_real() { "rational" } else { "complex" } } else { "float" }.into(), vec![]),
                Kind::Sym(_) => ("symbol".into(), vec![]),
                Kind::Const(_) => ("constant".into(), vec![]),
                Kind::Add(v) => ("add".into(), v.clone()),
                Kind::Mul(v) => ("mul".into(), v.clone()),
                Kind::Pow(b, x) => ("pow".into(), vec![b.clone(), x.clone()]),
                // (a formal function by the name it carries, fun:@sin for
                // function('sin'): never taken for the built-in)
                Kind::Fun(Fun::User(n) | Fun::Deriv(n, _), v) => (format!("fun:{}", n), v.clone()),
                Kind::Fun(f, v) => (format!("fun:{}", f.name()), v.clone()),
                Kind::Rel(r, x, y) => (format!("rel:{:?}", r), vec![x.clone(), y.clone()]),
            };
            let mut out = vec![tag];
            out.extend(ch.iter().map(encode));
            out
        }
        "number" => {
            // an exact rational or a float, as text
            let e = d(arg(0));
            match e.as_num() {
                Some(Num::Exact(a, b)) if num_traits::Zero::is_zero(b) => vec!["q".into(), format!("{}/{}", a.numer(), a.denom())],
                Some(Num::Exact(a, b)) => vec!["z".into(), format!("{}/{}", a.numer(), a.denom()), format!("{}/{}", b.numer(), b.denom())],
                // (the parent as a fourth field: RR, CC, RDF or CDF)
                Some(Num::Float(x, y, k)) => vec!["f".into(), format!("{:e}", x), format!("{:e}", y), format!("{:?}", k)],
                // (its wire form: the precision, then the value)
                Some(Num::Mp(x)) => vec!["m".into(), x.wire()],
                Some(Num::Mpc(x)) => vec!["w".into(), x.wire()],
                None => vec!["".into()],
            }
        }
        "n" => {
            let v = crate::eval::try_n(&d(arg(0)))?;
            let (x, y) = v.as_num().unwrap().to_c64();
            vec![format!("{:e}", x), format!("{:e}", y)]
        }
        "pysrc" => vec![pysrc(&d(arg(0)))],
        // the calls of special functions whose values the front end
        // computes: mode "float", those with numeric arguments, a float among
        // them, that Sage evaluates at once (gamma(2.5), not psi(1, 2.5));
        // mode "const", the outermost ones without symbols (for n())
        // the calls and powers of numbers with a real of RealField(p),
        // p != 53, among them that Sage evaluates at once in that field
        // (sin(a), a^(1/2), 2^a, e^a), innermost first, for the front end
        "mp_calls" => {
            let mut out = vec![];
            mp_calls(&d(arg(0)), &mut out);
            out.iter().map(encode).collect()
        }
        "special_calls" => {
            let mut out = vec![];
            special_calls(&d(arg(0)), arg(1) == "const", &mut out);
            out.dedup();
            out.iter().map(encode).collect()
        }
        // Exact dyadic bounds for Sage-mode numerical approximation.
        "enclose_ball" => crate::certified::bounds(&d(arg(0)), int_arg(arg(1))?, a.get(2) == Some(&"proof")),
        // a certified enclosure of a real constant (interval.rs: outward
        // rounding, LIBM's allowance), ends as round-tripping doubles; empty
        // when there is none
        "enclose" => match crate::interval::encl(&d(arg(0))) {
            Some(i) if i.0.is_finite() && i.1.is_finite() => vec![format!("{:e}", i.0), format!("{:e}", i.1)],
            _ => vec![],
        },
        "eval_many" => {
            let e = d(arg(0));
            let xs: Vec<f64> = arg(2).split(',').filter(|t| !t.is_empty()).map(|t| t.parse().unwrap_or(f64::NAN)).collect();
            vec![crate::eval::eval_many(&e, arg(1), &xs).iter().map(|v| format!("{:e}", v)).collect::<Vec<_>>().join(",")]
        }
        // calculus
        "diff" => {
            let e = d(arg(0));
            let n = match a.get(2) {
                Some(s) => crate::diff::derivative_count(&crate::parse::try_parse(s)?)?,
                None => 1,
            };
            one_(crate::diff::diff_n(&e, arg(1), n))
        }
        "expand" => one_(crate::infarith::kept(&d(arg(0)), crate::expand::expand)),
        "factor" => one_(crate::infarith::kept(&d(arg(0)), crate::simplify::factor)),
        "simplify_rational" => one_(crate::infarith::kept(&d(arg(0)), crate::simplify::simplify_rational)),
        "simplify_trig" => one_(crate::infarith::kept(&d(arg(0)), crate::simplify::simplify_trig)),
        "expand_trig" => one_(crate::infarith::kept(&d(arg(0)), crate::rewrite::expand_trig)),
        "reduce_trig" => one_(crate::infarith::kept(&d(arg(0)), crate::rewrite::reduce_trig)),
        "expand_log" => one_(crate::rewrite::expand_log(&d(arg(0)), a.get(1).copied() != Some("powers"))),
        "simplify_log" => one_(crate::infarith::kept(&d(arg(0)), crate::rewrite::simplify_log)),
        // the expression, then pairs of a base and what the assumptions give of it ("+", "-", "*" real, "?" nothing);
        // the result, then the bases met that no pair names
        "canonicalize_radical" => {
            use crate::rewrite::Known;
            let told = a[1..]
                .chunks(2)
                .map(|p| {
                    let known = match p.get(1).copied().unwrap_or("?") {
                        "+" => Known::Positive,
                        "-" => Known::Negative,
                        "*" => Known::Real,
                        _ => Known::Nothing,
                    };
                    (d(p[0]), known)
                })
                .collect();
            let signs = crate::rewrite::Signs { told, ..Default::default() };
            let r = crate::infarith::kept(&d(arg(0)), |e| crate::rewrite::canonicalize_radical_with(e, &signs));
            let mut out = one_(r);
            out.extend(signs.asked.borrow().iter().map(encode));
            out
        }
        "simplify_factorial" => one_(crate::infarith::kept(&d(arg(0)), crate::rewrite::simplify_factorial)),
        "partial_fraction" => match crate::rewrite::partial_fraction(&d(arg(0)), arg(1)) {
            Some(r) => one_(r),
            None => return Err(SymError::NotImplemented("partial_fraction: only rational functions with rational coefficients are implemented in sagebrush yet".into())),
        },
        "simplify_full" => one_(crate::infarith::kept(&d(arg(0)), crate::simplify::simplify_full)),
        "together" => {
            let (n, q) = crate::simplify::together(&d(arg(0)));
            one_(div(&crate::expand::expand(&n), &crate::expand::expand(&q)))
        }
        "taylor" => one_(crate::series::try_taylor(&d(arg(0)), arg(1), &d(arg(2)), int_arg(arg(3))?)?),
        "limit" => {
            let dir = match a.get(3).copied().unwrap_or("") {
                "+" => crate::limit::Dir::Plus,
                "-" => crate::limit::Dir::Minus,
                _ => crate::limit::Dir::Both,
            };
            one_(crate::limit::try_limit(&d(arg(0)), arg(1), &d(arg(2)), dir)?)
        }
        "solve" => {
            // solve neq eq... nvars var...: solutions as k-lists
            let ne = int_arg(arg(0))? as usize;
            let eqs: Vec<Expr> = a[1..1 + ne].iter().map(|s| d(s)).collect();
            let vars: Vec<String> = a[1 + ne..].iter().map(|s| s.to_string()).collect();
            if ne == 1 && vars.len() == 1 {
                // one equation: each solution x == v, its conditions, and
                // "@int:n" for each integer parameter (crate::solve::Sol)
                crate::solve::only_equation(&eqs[0])?;
                let sols = crate::solve::solve1_full(&eqs[0], &vars[0]);
                let mut out = vec![sols.len().to_string()];
                for (rel, cond, params) in sols {
                    out.push((1 + cond.len() + params.len()).to_string());
                    out.push(encode(&rel));
                    out.extend(cond.iter().map(encode));
                    out.extend(params.iter().map(|p| format!("@int:{}", p)));
                }
                return Ok(out);
            }
            let sols = crate::solve::solve(&eqs, &vars)?;
            let mut out = vec![sols.len().to_string()];
            for s in sols {
                out.push(s.len().to_string());
                out.extend(s.iter().map(encode));
            }
            out
        }
        "integrate" => {
            // integrate f x [a b]: the antiderivative (or definite integral),
            // unevaluated when none is found
            let f = d(arg(0));
            let x = arg(1);
            if a.len() >= 4 {
                let (lo, hi) = (d(arg(2)), d(arg(3)));
                one_(crate::integrate::try_definite(&f, x, &lo, &hi)?.unwrap_or_else(|| fun(Fun::Integral, vec![f.clone(), sym(x), lo, hi])))
            } else {
                one_(crate::integrate::integrate(&f, x).unwrap_or_else(|| fun(Fun::Integral, vec![f.clone(), sym(x)])))
            }
        }
        "desolve" => {
            // desolve de y x [ics...]
            let ics: Vec<Expr> = a[3..].iter().map(|s| d(s)).collect();
            one_(crate::ode::try_desolve(&d(arg(0)), arg(1), arg(2), &ics)?)
        }
        "integrate_steps" => {
            // the steps, depth first: depth \x1e rule \x1e var \x1e integrand \x1e result
            let f = d(arg(0));
            match crate::integrate::integrate_steps(&f, arg(1)) {
                Some((_, st)) => {
                    let mut out = vec![];
                    flatten_steps(&st, 0, &mut out);
                    out
                }
                None => vec![],
            }
        }
        "subs" => {
            let e = d(arg(0));
            let rules: Vec<(Expr, Expr)> = a[1..].chunks(2).map(|p| (d(p[0]), d(p[1]))).collect();
            one_(subs(&e, &rules))
        }
        "degree" => vec![crate::poly::degree(&d(arg(0)), arg(1))?.to_string()],
        "coefficient" => one_(crate::poly::coefficient(&d(arg(0)), arg(1), int_arg(arg(2))?)?),
        "coefficients" => match crate::poly::coeffs(&d(arg(0)), arg(1)) {
            Some(c) => c.iter().map(encode).collect(),
            None => return Err(SymError::Value("not a polynomial".into())),
        },
        "numerator" => one_(crate::infarith::kept(&d(arg(0)), |e| numer_denom(e).0)),
        "denominator" => {
            let e = d(arg(0));
            one_(if crate::infarith::directed(&e).is_some() { one() } else { numer_denom(&e).1 })
        }
        // the certified sign of a real constant: "1", "-1", "0", or "" if not established
        "const_sign" => {
            let e = d(arg(0));
            let s = crate::domain::const_sign(&e).or_else(|| crate::domain::const_sign(&crate::simplify::simplify_full(&e)));
            vec![s.map_or(String::new(), |s| s.to_string())]
        }
        "decide" => {
            // a relation between constants: "1" proved true, "0" proved
            // false, "" not decided
            let e = d(arg(0));
            vec![match crate::solve::decide(&e) {
                Some(true) => "1".to_string(),
                Some(false) => "0".to_string(),
                None => String::new(),
            }]
        }
        "is_zero" => {
            let e = d(arg(0));
            vec![(crate::zero::is_zero(&e) as u8).to_string()]
        }
        "zero_status" => {
            // "1" proved identically zero, "0" proved not identically zero,
            // "" not decided
            vec![match crate::zero::zero_test(&d(arg(0))) {
                crate::zero::Zero::Proved => "1".to_string(),
                crate::zero::Zero::Nonzero => "0".to_string(),
                crate::zero::Zero::Unknown => String::new(),
            }]
        }
        _ => return Err(SymError::Value(format!("unknown operation {}", op))),
    })
}

fn flatten_steps(s: &crate::integrate::Step, depth: usize, out: &mut Vec<String>) {
    out.push(format!("{}\x1e{}\x1e{}\x1e{}\x1e{}", depth, s.rule, s.var, encode(&s.integrand), encode(&s.result)));
    for t in &s.sub {
        flatten_steps(t, depth + 1, out);
    }
}

/// Python source computing e with the math module as _m (variables as
/// _v_name), for fast numerical evaluation (plots).
pub fn pysrc(e: &Expr) -> String {
    match &e.kind {
        Kind::Num(n) => {
            let (a, b) = n.to_c64();
            if b == 0.0 {
                format!("({:?})", a)
            } else {
                format!("complex({:?}, {:?})", a, b)
            }
        }
        Kind::Sym(s) => format!("_v_{}", s),
        Kind::Const(c) => match c {
            Const::Pi => "_m.pi".into(),
            Const::E => "_m.e".into(),
            Const::EulerGamma => "0.5772156649015329".into(),
            Const::Log2 => "_m.log(2)".into(),
            Const::Infinity => "float('inf')".into(),
            Const::MinusInfinity => "float('-inf')".into(),
            _ => "float('nan')".into(),
        },
        Kind::Add(v) => format!("({})", v.iter().map(pysrc).collect::<Vec<_>>().join(" + ")),
        Kind::Mul(v) => format!("({})", v.iter().map(pysrc).collect::<Vec<_>>().join(" * ")),
        Kind::Pow(b, x) => {
            if b.is_const(Const::E) {
                return format!("_m.exp({})", pysrc(x));
            }
            if let Some(r) = x.as_rat() {
                if *r == crate::num::qr(1, 2) {
                    return format!("_m.sqrt({})", pysrc(b));
                }
            }
            format!("({} ** {})", pysrc(b), pysrc(x))
        }
        Kind::Fun(f, a) => {
            let args: Vec<String> = a.iter().map(pysrc).collect();
            let name = match f {
                Fun::Sin | Fun::Cos | Fun::Tan | Fun::Asin | Fun::Acos | Fun::Atan | Fun::Sinh | Fun::Cosh | Fun::Tanh | Fun::Asinh | Fun::Acosh | Fun::Atanh
                | Fun::Floor | Fun::Ceil => format!("_m.{}", match f {
                    Fun::Asin => "asin",
                    Fun::Acos => "acos",
                    Fun::Atan => "atan",
                    Fun::Asinh => "asinh",
                    Fun::Acosh => "acosh",
                    Fun::Atanh => "atanh",
                    _ => return format!("_m.{}({})", f.name(), args.join(", ")),
                }),
                Fun::Atan2 => "_m.atan2".into(),
                Fun::Log => "_m.log".into(),
                Fun::Abs => "abs".into(),
                Fun::Gamma => return format!("_sp(\"gamma\", {})", args.join(", ")),
                Fun::Factorial => return format!("_gamma({} + 1)", args[0]),
                Fun::Cot => return format!("(1 / _m.tan({}))", args[0]),
                Fun::Sec => return format!("(1 / _m.cos({}))", args[0]),
                Fun::Csc => return format!("(1 / _m.sin({}))", args[0]),
                Fun::Acot => return format!("_m.atan(1 / {})", args[0]),
                Fun::Coth => return format!("(1 / _m.tanh({}))", args[0]),
                Fun::Sech => return format!("(1 / _m.cosh({}))", args[0]),
                Fun::Csch => return format!("(1 / _m.sinh({}))", args[0]),
                Fun::Sign => return format!("_sgn({})", args[0]),
                Fun::Heaviside => return format!("(1.0 if {} > 0 else 0.0)", args[0]),
                f if f == &Fun::Erf || crate::special::is_special(f) => return format!("_sp({:?}, {})", f.name(), args.join(", ")),
                _ => return format!("_undefined({:?})", f.name()),
            };
            format!("{}({})", name, args.join(", "))
        }
        Kind::Rel(..) => "_undefined('relation')".into(),
    }
}

fn mp_calls(e: &Expr, out: &mut Vec<Expr>) {
    let ch = e.children();
    let hit = match &e.kind {
        // (a symbolic function, a derivative, an integral or a limit stays as it is,
        // as Sage keeps f(0.5); so does a call with NaN, Sage's sin(NaN) and e^NaN)
        Kind::Fun(f, _) if matches!(f, Fun::User(_) | Fun::Deriv(..) | Fun::Integral | Fun::Limit) => false,
        _ if ch.iter().any(|t| t.as_num().is_some_and(|n| n.mp_nan())) => false,
        Kind::Fun(..) => ch.iter().all(|t| t.is_num()) && ch.iter().any(|t| t.is_mp()),
        Kind::Pow(b, x) => (b.is_num() || b.is_const(Const::E)) && x.is_num() && (b.is_mp() || x.is_mp()),
        _ => false,
    };
    if hit {
        if !out.contains(e) {
            out.push(e.clone());
        }
        return;
    }
    for c in ch {
        mp_calls(&c, out);
    }
}

fn special_calls(e: &Expr, konst: bool, out: &mut Vec<Expr>) {
    if let Kind::Fun(f, a) = &e.kind {
        if crate::special::is_special(f) || matches!(f, Fun::Gamma | Fun::Erf) {
            let hit = if konst {
                free_symbols(e).is_empty()
            } else {
                a.iter().all(|t| t.is_num())
                    && a.iter().any(|t| t.is_float())
                    && !(matches!(f, Fun::Psi) && a.len() == 2)
                    && !matches!(f, Fun::ZetaDeriv)
                    && !a.iter().any(|t| t.is_mp())
            };
            if hit {
                if !out.contains(e) {
                    out.push(e.clone());
                }
                return;
            }
        }
    }
    for c in e.children() {
        special_calls(&c, konst, out);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip() {
        for s in ["x^2 + 1/3*x - 2.5", "sin(x)/(x + I)", "f(x, y) == 2", "e^(-x^2)*pi", "atan2(y, x) + abs(-x)", "1.5 + 2.5*I"] {
            let e = crate::parse::parse(s);
            assert_eq!(decode(&encode(&e)), e, "{}", s);
        }
        let d = crate::diff::diff(&crate::parse::parse("f(x^2)"), "x");
        assert_eq!(decode(&encode(&d)), d);
    }

    #[test]
    fn calls() {
        let x = call("sym\x1fx");
        let xs = x.split('\x1f').nth(1).unwrap().to_string();
        let r = call(&format!("pow\x1f{}\x1f{}", xs, encode(&int(2))));
        let p = r.split('\x1f').nth(1).unwrap().to_string();
        assert_eq!(call(&format!("str\x1f{}", p)), "ok\x1fx^2");
        assert_eq!(call(&format!("diff\x1f{}\x1fx", p)).split('\x1f').nth(1).map(|s| to_string(&decode(s))), Some("2*x".into()));
        assert!(call(&format!("div\x1f{}\x1f{}", xs, encode(&zero()))).starts_with("err\x1fZeroDivisionError"));
    }
    fn wire(s: &str) -> String {
        encode(&crate::parse::parse(s))
    }

    // the questions the library asks by their errors: dispatch returns the error (an unwinding one, a trap in
    // WebAssembly, would leave this test), in the words it always had, and what follows is answered as before it
    #[test]
    fn questions_answer_without_unwinding() {
        crate::err::install_quiet_hook();
        let (s, xy, sum, sq) = (wire("sin(x)"), wire("x*y == 1"), wire("x + y == 1"), wire("x^2 - 4"));
        let (lt, ab, ax, df, p) = (wire("x < 1"), wire("x + y == a"), wire("a*x + y == 1"), wire("x - y == 3"), wire("3*x^2 + y"));
        let [s, xy, sum, sq, lt, ab, ax, df, p] = [&s, &xy, &sum, &sq, &lt, &ab, &ax, &df, &p].map(|s| s.as_str());
        let not_linear = "solve: only linear systems are supported for several equations";
        let only = "solve: only equations (==) are supported";
        let after = [vec!["degree", p, "x"], vec!["coefficients", p, "x"], vec!["coefficient", p, "x", "2"], vec!["solve", "1", sq, "x"], vec!["solve", "2", sum, df, "x", "y"], vec!["str", s]];
        let answers = || after.iter().map(|r| dispatch(r[0], &r[1..])).collect::<Vec<_>>();
        let before = answers();
        assert!(before.iter().all(|r| r.is_ok()), "{:?}", before);
        assert_eq!(before[0], Ok(vec!["2".to_string()]));
        for (req, msg) in [
            (vec!["degree", s, "x"], "sin(x) is not a polynomial in x"),
            (vec!["coefficient", s, "x", "1"], "sin(x) is not a polynomial in x"),
            (vec!["coefficients", s, "x"], "not a polynomial"),
            (vec!["solve", "2", xy, sum, "x", "y"], not_linear),
            (vec!["solve", "1", xy, "x", "y"], not_linear),
            // (underdetermined, and one with a pivot that may be 0)
            (vec!["solve", "2", sum, ab, "x", "y"], not_linear),
            (vec!["solve", "2", ax, sum, "x", "y"], not_linear),
            (vec!["solve", "1", lt, "x"], only),
            (vec!["solve", "2", lt, sum, "x", "y"], only),
        ] {
            assert_eq!(dispatch(req[0], &req[1..]), Err(SymError::Value(msg.into())), "{:?}", req);
            assert_eq!(call(&req.join("\x1f")), format!("err\x1fValueError\x1f{}", msg), "{:?}", req);
            assert_eq!(answers(), before, "after {:?}", req);
        }
    }

    // the refusals of a call as a whole, in the words they always had: dispatch returns them (what the arithmetic
    // under a call throws is another matter), and what follows is answered as before
    #[test]
    fn refusals_return_without_unwinding() {
        crate::err::install_quiet_hook();
        let w = wire;
        let value = |m: &str| SymError::Value(m.into());
        let not_yet = |m: &str| SymError::NotImplemented(m.into());
        let r = |a: &[&str]| a.iter().map(|s| s.to_string()).collect::<Vec<String>>();
        let zero_power = "power::eval(): division by zero";
        let divergent = "Integral is divergent.";
        let numerically = "cannot evaluate symbolic expression numerically";
        let growth = w("diff(y(x), x) - y(x)");
        let rows = [
            (r(&["parse", "1/0"]), SymError::DivisionByZero),
            (r(&["parse", "x/(y - y) + 1"]), SymError::DivisionByZero),
            (r(&["parse", "sin(0^(-1))"]), value(zero_power)),
            (r(&["parse", "x^2 +"]), value("unexpected end of expression")),
            (r(&["parse", "(x"]), value("missing )")),
            (r(&["parse", "1.2.3"]), value("bad number 1.2.3")),
            (r(&["parse", "f(x"]), value("expected , or )")),
            (r(&["parse", "x y"]), value("cannot parse 'x y' (at position 2)")),
            (r(&["parse", "$"]), value("unexpected '$'")),
            (r(&["parse", "diff(x^2, x, -1)"]), value("derivative counts must be nonnegative")),
            (r(&["rat", "1/0"]), SymError::DivisionByZero),
            (r(&["int", "1x"]), value("bad integer")),
            (r(&["const", "tau"]), value("unknown constant tau")),
            (r(&["nothing"]), value("unknown operation nothing")),
            (r(&["div", &w("x"), &w("0")]), SymError::DivisionByZero),
            (r(&["div", &w("oo"), &w("0")]), SymError::DivisionByZero),
            (r(&["div", &w("1.5"), &w("0.0")]), SymError::DivisionByZero),
            (r(&["pow", &w("0"), &w("-1/2")]), value(zero_power)),
            (r(&["pow", &w("0.0"), &w("-2")]), value(zero_power)),
            (r(&["fun", "diff", &w("x^2"), &w("x"), &w("1/2")]), SymError::Type("argument symb must be a symbol".into())),
            (r(&["n", &w("x")]), value(numerically)),
            (r(&["n", &w("sin(1) == 1")]), value(numerically)),
            (r(&["diff", &w("x^3"), "x", "2^31"]), SymError::Overflow("value too large to convert to int".into())),
            (r(&["diff", &w("x^3"), "x", "2^70"]), SymError::Overflow("Python int too large to convert to C long".into())),
            (r(&["diff", &w("x^3"), "x", "2 +"]), value("unexpected end of expression")),
            (r(&["partial_fraction", &w("sin(x)/x"), "x"]), not_yet("partial_fraction: only rational functions with rational coefficients are implemented in sagebrush yet")),
            (r(&["taylor", &w("log(x)"), "x", &w("0"), "3"]), not_yet("the expansion has a logarithmic term (log of something that vanishes)")),
            (r(&["taylor", &w("x"), "x", &w("0"), "a"]), value("expected an integer, got a")),
            (r(&["limit", &w("sin(1/x)"), "x", &w("0"), ""]), value("limit of sin at Infinity not found")),
            (r(&["integrate", &w("1/x"), "x", &w("0"), &w("1")]), value(divergent)),
            // (the part without a delta, integrated on its own)
            (r(&["integrate", &w("dirac_delta(x - 1/2) + 1/x"), "x", &w("0"), &w("1")]), value(divergent)),
            (r(&["desolve", &w("diff(y(x), x) < 1"), "y", "x"]), value("desolve: an equation (==) is needed")),
            (r(&["desolve", &w("diff(y(x), x) + y(2*x)"), "y", "x"]), not_yet("desolve: the function appears with other arguments")),
            (r(&["desolve", &growth, "y", "x", &w("0")]), value("desolve: ics must be [x0, y0]")),
            (r(&["desolve", &w("diff(y(x), x, x) - y(x)"), "y", "x", &w("0"), &w("1")]), value("desolve: ics must be [x0, y0, y'(x0)]")),
            (r(&["desolve", &w("y(x) - x"), "y", "x"]), value("desolve: no derivative of the function in the equation")),
            (r(&["desolve", &w("diff(y(x), x, 3) - y(x)"), "y", "x"]), not_yet("desolve: equations of order above 2")),
            (r(&["desolve", &w("diff(y(x), x) - sin(x*y(x))"), "y", "x"]), not_yet("desolve: this type of equation is not supported yet")),
            (r(&["desolve", &w("x*diff(y(x), x) - y(x)"), "y", "x", &w("0"), &w("1")]), value("desolve: the initial condition cannot be met")),
            (r(&["desolve", &w("diff(y(x), x, x) + y(x)"), "y", "x", &w("a"), &w("1"), &w("2")]), value("solve: only linear systems are supported for several equations")),
        ];
        let ask = |q: &[String]| dispatch(&q[0], &q[1..].iter().map(|s| s.as_str()).collect::<Vec<_>>());
        let after = [
            r(&["parse", "x/2 + 0^2"]),
            r(&["div", &w("x"), &w("2")]),
            r(&["pow", &w("0"), &w("2")]),
            r(&["n", &w("sqrt(2)")]),
            r(&["diff", &w("x^3"), "x", "2"]),
            r(&["partial_fraction", &w("1/(x^2 - 1)"), "x"]),
            r(&["taylor", &w("sin(x)"), "x", &w("0"), "3"]),
            r(&["limit", &w("sin(x)/x"), "x", &w("0"), ""]),
            r(&["integrate", &w("x^2"), "x", &w("0"), &w("1")]),
            r(&["desolve", &growth, "y", "x", &w("0"), &w("3")]),
        ];
        let answers = || after.iter().map(|q| ask(q)).collect::<Vec<_>>();
        let before = answers();
        assert!(before.iter().all(|r| r.is_ok()), "{:?}", before);
        for (q, e) in &rows {
            assert_eq!(ask(q), Err(e.clone()), "{:?}", q);
            assert_eq!(call(&q.join("\x1f")), format!("err\x1f{}\x1f{}", kind_name(e), e), "{:?}", q);
            assert_eq!(answers(), before, "after {:?}", q);
        }
    }

    // an equation's initial conditions that solve can't settle are its error, not "no solution"
    #[test]
    fn ode_passes_solves_error_on() {
        let p = crate::parse::parse;
        let e = crate::err::catch(|| crate::ode::desolve(&p("diff(y(x), x, x) + y(x)"), "y", "x", &[p("a"), p("1"), p("2")]));
        assert!(matches!(&e, Err(SymError::Value(m)) if m.starts_with("solve: only linear systems")), "{:?}", e);
    }
}
