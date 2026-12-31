//! A parser for expressions in Sage syntax: numbers (exact integers,
//! decimals as floats), names (pi, e, I, oo are constants), function calls,
//! + - * / ^ ** (right associative), unary minus, parentheses, and the
//! relations == != < <= > >=.

use crate::err::{throw, SymError, R};
use crate::expr::*;
use crate::num::Num;

struct P<'a> {
    s: &'a [u8],
    i: usize,
}

/// [`try_parse`], an error thrown.
pub fn parse(src: &str) -> Expr {
    try_parse(src).unwrap_or_else(|e| throw(e))
}

/// The expression src says; text that isn't one, and a division by zero it asks for, is an Err rather than a
/// thrown error (which, in WebAssembly, costs the engine's instance).
pub fn try_parse(src: &str) -> R<Expr> {
    let mut p = P { s: src.as_bytes(), i: 0 };
    let e = p.relation()?;
    p.ws();
    if p.i != p.s.len() {
        return wrong(format!("cannot parse '{}' (at position {})", src, p.i));
    }
    Ok(e)
}

fn wrong<T>(msg: impl Into<String>) -> R<T> {
    Err(SymError::Value(msg.into()))
}

impl<'a> P<'a> {
    fn ws(&mut self) {
        while self.i < self.s.len() && (self.s[self.i] as char).is_whitespace() {
            self.i += 1;
        }
    }
    fn peek(&mut self) -> Option<u8> {
        self.ws();
        self.s.get(self.i).copied()
    }
    fn eat(&mut self, t: &str) -> bool {
        self.ws();
        if self.s[self.i..].starts_with(t.as_bytes()) {
            self.i += t.len();
            true
        } else {
            false
        }
    }

    fn relation(&mut self) -> R<Expr> {
        let a = self.sum()?;
        for (t, r) in [("==", Rel::Eq), ("!=", Rel::Ne), ("<=", Rel::Le), (">=", Rel::Ge), ("<", Rel::Lt), (">", Rel::Gt)] {
            if self.eat(t) {
                let b = self.sum()?;
                return Ok(relation(r, &a, &b));
            }
        }
        Ok(a)
    }

    fn sum(&mut self) -> R<Expr> {
        let mut terms = vec![self.product()?];
        loop {
            if self.eat("+") {
                terms.push(self.product()?);
            } else if self.peek() == Some(b'-') {
                self.i += 1;
                terms.push(neg(&self.product()?));
            } else {
                break;
            }
        }
        Ok(add(terms))
    }

    fn product(&mut self) -> R<Expr> {
        let mut acc = self.unary()?;
        loop {
            self.ws();
            if self.s[self.i..].starts_with(b"**") {
                break; // handled in power
            }
            if self.eat("*") {
                let b = self.unary()?;
                acc = mul2(&acc, &b);
            } else if self.eat("/") {
                let b = self.unary()?;
                acc = try_div(&acc, &b)?;
            } else {
                break;
            }
        }
        Ok(acc)
    }

    fn unary(&mut self) -> R<Expr> {
        if self.eat("-") {
            return Ok(neg(&self.unary()?));
        }
        if self.eat("+") {
            return self.unary();
        }
        self.power()
    }

    fn power(&mut self) -> R<Expr> {
        let b = self.atom()?;
        if self.eat("^") || self.eat("**") {
            let x = self.unary()?; // right associative, allows x^-2
            return try_pow(&b, &x);
        }
        Ok(b)
    }

    fn atom(&mut self) -> R<Expr> {
        let c = match self.peek() {
            Some(c) => c,
            None => return wrong("unexpected end of expression"),
        };
        if c == b'(' {
            self.i += 1;
            let e = self.relation()?;
            if !self.eat(")") {
                return wrong("missing )");
            }
            return Ok(e);
        }
        if c.is_ascii_digit() || c == b'.' {
            let st = self.i;
            while self.i < self.s.len() && (self.s[self.i].is_ascii_digit() || self.s[self.i] == b'.') {
                self.i += 1;
            }
            if self.i < self.s.len() && (self.s[self.i] == b'e' || self.s[self.i] == b'E') && self.s.get(self.i + 1).map_or(false, |c| c.is_ascii_digit() || *c == b'-' || *c == b'+') {
                self.i += 2;
                while self.i < self.s.len() && self.s[self.i].is_ascii_digit() {
                    self.i += 1;
                }
            }
            let t = std::str::from_utf8(&self.s[st..self.i]).unwrap();
            if t.contains('.') || t.contains('e') || t.contains('E') {
                return match t.parse::<f64>() {
                    Ok(v) => Ok(float(v)),
                    Err(_) => wrong(format!("bad number {}", t)),
                };
            }
            return Ok(num(Num::big(crate::api::parse_int(t).unwrap())));
        }
        if c.is_ascii_alphabetic() || c == b'_' {
            let st = self.i;
            while self.i < self.s.len() && (self.s[self.i].is_ascii_alphanumeric() || self.s[self.i] == b'_') {
                self.i += 1;
            }
            let name = std::str::from_utf8(&self.s[st..self.i]).unwrap().to_string();
            if self.peek() == Some(b'(') {
                self.i += 1;
                let mut args = vec![];
                if !self.eat(")") {
                    loop {
                        args.push(self.relation()?);
                        if self.eat(")") {
                            break;
                        }
                        if !self.eat(",") {
                            return wrong("expected , or )");
                        }
                    }
                }
                return try_call(&name, args);
            }
            return Ok(match name.as_str() {
                "pi" => pi(),
                "e" => e(),
                "I" => i(),
                "oo" | "Infinity" | "infinity" => infinity(),
                "euler_gamma" => constant(Const::EulerGamma),
                "log2" => constant(Const::Log2),
                _ => sym(&name),
            });
        }
        wrong(format!("unexpected '{}'", c as char))
    }
}

/// A function call by name: exp and sqrt are powers; unknown names are
/// symbolic functions.
pub fn call(name: &str, args: Vec<Expr>) -> Expr {
    try_call(name, args).unwrap_or_else(|e| throw(e))
}

/// [`call`], the refusal of a derivative's variables and counts an Err.
pub fn try_call(name: &str, args: Vec<Expr>) -> R<Expr> {
    Ok(match name {
        "exp" if args.len() == 1 => exp(&args[0]),
        "sqrt" if args.len() == 1 => sqrt(&args[0]),
        "diff" | "derivative" if args.len() >= 2 && args[1].as_sym().is_some() => {
            // (every variable and count after f, each count checked as Sage's)
            crate::diff::try_diff_spec(&args[0], &args[1..])?
        }
        _ => match Fun::from_name(name) {
            Some(f) => fun(f, args),
            None => fun(Fun::User(name.into()), args),
        },
    })
}
