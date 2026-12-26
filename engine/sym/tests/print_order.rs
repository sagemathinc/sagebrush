//! The written order of sums and products. tests/data/print_order.jsonl holds random expressions as
//! trees, each with the text that Sage 10.10 prints for it.
use sagebrush_sym::expr::{raw, Const, Expr, Fun, Kind, Rel};
use sagebrush_sym::mpc::Mpc;
use sagebrush_sym::mpnum::Mp;
use sagebrush_sym::num::{Fk, Num, Q};
use sagebrush_sym::order::{cmp_factors, cmp_terms, sort_factors, sort_terms, OrderCache};
use sagebrush_sym::print::{to_latex, to_string};
use serde_json::Value;
use std::cmp::Ordering;
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Instant;

struct Rng(u64);
impl Rng {
    fn below(&mut self, n: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 11) as usize % n
    }
    fn shuffle<T>(&mut self, v: &mut [T]) {
        for i in (1..v.len()).rev() {
            v.swap(i, self.below(i + 1));
        }
    }
}

fn q(p: i64, d: i64) -> Q {
    Q::new(p.into(), d.into())
}
fn cnum(a: Q, b: Q) -> Expr {
    raw(Kind::Num(Num::Exact(a, b)))
}
fn num(p: i64, d: i64) -> Expr {
    cnum(q(p, d), q(0, 1))
}
fn float(a: f64) -> Expr {
    raw(Kind::Num(Num::Float(a, 0.0, Fk::RR)))
}
fn sym(s: &str) -> Expr {
    raw(Kind::Sym(Arc::from(s)))
}
fn con(c: Const) -> Expr {
    raw(Kind::Const(c))
}
fn add(v: Vec<Expr>) -> Expr {
    raw(Kind::Add(v))
}
fn mul(v: Vec<Expr>) -> Expr {
    raw(Kind::Mul(v))
}
fn pow(a: Expr, b: Expr) -> Expr {
    raw(Kind::Pow(a, b))
}
fn fun(f: Fun, v: Vec<Expr>) -> Expr {
    raw(Kind::Fun(f, v))
}
fn user(s: &str, v: Vec<Expr>) -> Expr {
    fun(Fun::User(Arc::from(s)), v)
}

fn list(v: &Value) -> Vec<Expr> {
    v.as_array().unwrap().iter().map(expr).collect()
}
fn expr(v: &Value) -> Expr {
    let s = |i: usize| v[i].as_str().unwrap();
    let rational = |t: &str| t.parse::<Q>().unwrap();
    match s(0) {
        "num" => num(v[1].as_i64().unwrap(), v[2].as_i64().unwrap()),
        "cnum" => cnum(rational(s(1)), rational(s(2))),
        "sym" => sym(s(1)),
        "const" => match s(1) {
            "pi" => con(Const::Pi),
            "e" => con(Const::E),
            "euler_gamma" => con(Const::EulerGamma),
            other => sym(other),
        },
        "add" => add(list(&v[1])),
        "mul" => mul(list(&v[1])),
        "pow" => pow(expr(&v[1]), expr(&v[2])),
        "diff" => {
            let at = v[2]
                .as_array()
                .unwrap()
                .iter()
                .map(|x| x.as_u64().unwrap() as u32)
                .collect();
            fun(Fun::Deriv(Arc::from(s(1)), at), list(&v[3]))
        }
        "fun" => {
            let a = list(&v[2]);
            let f = match s(1) {
                "exp" if a[0] == num(1, 1) => return con(Const::E),
                "exp" => return pow(con(Const::E), a[0].clone()),
                "sin" => Fun::Sin,
                "cos" => Fun::Cos,
                "log" => Fun::Log,
                "arctan" => Fun::Atan,
                "sinh" => Fun::Sinh,
                "cosh" => Fun::Cosh,
                n if n.len() == 1 => Fun::User(Arc::from(n)),
                n => panic!("function {n}"),
            };
            fun(f, a)
        }
        k => panic!("kind {k}"),
    }
}

/// The same expression with the operands of every sum and product changed by `arrange`.
fn rebuild(e: &Expr, arrange: &mut dyn FnMut(bool, Vec<Expr>) -> Vec<Expr>) -> Expr {
    let l = |v: &Vec<Expr>, a: &mut dyn FnMut(bool, Vec<Expr>) -> Vec<Expr>| -> Vec<Expr> {
        v.iter().map(|x| rebuild(x, a)).collect()
    };
    match &e.kind {
        Kind::Add(v) => {
            let v = l(v, arrange);
            add(arrange(true, v))
        }
        Kind::Mul(v) => {
            let v = l(v, arrange);
            mul(arrange(false, v))
        }
        Kind::Pow(a, b) => pow(rebuild(a, arrange), rebuild(b, arrange)),
        Kind::Fun(f, v) => fun(f.clone(), l(v, arrange)),
        _ => e.clone(),
    }
}

fn corpus() -> Vec<(Expr, String)> {
    include_str!("data/print_order.jsonl")
        .lines()
        .map(|l| {
            let v: Value = serde_json::from_str(l).unwrap();
            (expr(&v[0]), v[1].as_str().unwrap().to_string())
        })
        .collect()
}

#[test]
fn random_expressions_print_as_in_sage() {
    let mut rng = Rng(20261225);
    let c = corpus();
    assert_eq!(c.len(), 364);
    for (e, sage) in &c {
        // the order in which the operands are stored does not matter
        let mixed = rebuild(e, &mut |_, mut v| {
            rng.shuffle(&mut v);
            v
        });
        assert_eq!(to_string(&mixed), *sage);
    }
}

/// Numbers of every kind, kinds that Sage's order does not name, and trees that no simplifier would leave.
fn odd() -> Vec<Expr> {
    let (x, y) = (sym("x"), sym("y"));
    let tiny = Q::new(1.into(), sagebrush_bigint::BigInt::from(10).pow(30));
    let huge = Q::from_integer(sagebrush_bigint::BigInt::from(10).pow(400));
    let mut v = vec![
        num(0, 1),
        num(1, 1),
        num(-1, 1),
        num(1, 3),
        float(1.0),
        float(0.0),
        float(-0.0),
        float(1.5),
        num(3, 2),
        float(f64::NAN),
        float(f64::INFINITY),
        raw(Kind::Num(Num::Float(1.0, 2.0, Fk::CC))),
        cnum(q(1, 1), q(1, 1)),
        cnum(q(1, 1), q(-1, 1)),
        cnum(q(1, 1) + tiny.clone(), q(-1, 1)),
        cnum(q(1, 1) + tiny.clone(), q(0, 1)),
        cnum(q(1, 1) - tiny.clone(), q(0, 1)),
        cnum(q(1, 1), tiny),
        cnum(huge.clone(), q(0, 1)),
        cnum(huge.clone() + q(1, 1), q(0, 1)),
        cnum(-huge, q(0, 1)),
        x.clone(),
        y.clone(),
        sym("catalan"),
        sym("golden_ratio"),
        sym("pi"),
        sym("log2"),
        sym(""),
        add(vec![]),
        mul(vec![]),
        add(vec![x.clone()]),
        mul(vec![x.clone()]),
        add(vec![num(1, 1)]),
        mul(vec![num(2, 1)]),
        add(vec![x.clone(), y.clone()]),
        add(vec![y.clone(), x.clone()]),
        mul(vec![x.clone(), y.clone()]),
        mul(vec![y.clone(), x.clone()]),
        mul(vec![num(1, 1), x.clone()]),
        mul(vec![num(2, 1), num(3, 1), x.clone()]),
        mul(vec![num(3, 1), num(2, 1), x.clone()]),
        mul(vec![mul(vec![x.clone(), y.clone()]), y.clone()]),
        add(vec![add(vec![x.clone(), y.clone()]), y.clone()]),
        pow(x.clone(), mul(vec![num(-1, 1), y.clone()])),
        pow(pow(x.clone(), y.clone()), num(-1, 1)),
        pow(x.clone(), mul(vec![float(-1.0), y.clone()])),
        pow(x.clone(), mul(vec![num(-2, 1), y.clone()])),
        pow(x.clone(), num(1, 1)),
        pow(x.clone(), num(0, 1)),
        pow(num(2, 1), num(1, 2)),
        pow(num(2, 1), x.clone()),
        fun(Fun::Sin, vec![x.clone()]),
        user("sin", vec![x.clone()]),
        user("@sin", vec![x.clone()]),
        user("f", vec![]),
        fun(Fun::Deriv(Arc::from("f"), vec![0]), vec![x.clone()]),
        fun(Fun::Deriv(Arc::from("f"), vec![0, 0]), vec![x.clone()]),
        fun(Fun::Integral, vec![x.clone(), x.clone()]),
        pow(con(Const::E), num(1, 1)),
        fun(Fun::User(Arc::from("exp")), vec![num(1, 1)]),
    ];
    for c in [
        Const::Pi,
        Const::E,
        Const::EulerGamma,
        Const::Log2,
        Const::Infinity,
        Const::MinusInfinity,
        Const::UnsignedInfinity,
        Const::Undefined,
    ] {
        v.push(con(c));
        v.push(pow(con(c), num(2, 1)));
        v.push(pow(con(c), x.clone()));
        v.push(mul(vec![con(c), num(2, 1)]));
    }
    for r in [Rel::Eq, Rel::Ne, Rel::Lt, Rel::Le, Rel::Gt, Rel::Ge] {
        v.push(raw(Kind::Rel(r, x.clone(), y.clone())));
        v.push(raw(Kind::Rel(r, y.clone(), x.clone())));
    }
    // numbers of several precisions, closer to each other than doubles can tell
    let bits = |k: u32, prec| {
        let d = sagebrush_bigint::BigInt::from(1) << k as usize;
        Mp::from_q(&(&d + 1), &d, prec)
    };
    let zero = |prec| Mp::from_f64(0.0, prec);
    for prec in [30, 80, 100] {
        for m in [Mp::from_f64(1.0, prec), bits(60, prec), bits(70, prec), bits(70, prec).neg(), zero(prec)] {
            v.push(raw(Kind::Num(Num::Mp(Box::new(m.clone())))));
            v.push(raw(Kind::Num(Num::Mpc(Box::new(Mpc::new(m.clone(), zero(prec)))))));
            v.push(raw(Kind::Num(Num::Mpc(Box::new(Mpc::new(zero(prec), m))))));
        }
    }
    v.push(cnum(q((1 << 60) + 1, 1 << 60), q(0, 1)));
    // sums with a negative number in front, and complex exponents
    let minus = |e: &Expr| mul(vec![num(-1, 1), e.clone()]);
    for a in [add(vec![minus(&x), num(1, 1)]), add(vec![minus(&x), minus(&y)])] {
        v.push(a.clone());
        v.push(pow(a.clone(), num(-2, 1)));
        v.push(mul(vec![a.clone(), a.clone(), y.clone()]));
        v.push(mul(vec![pow(a, num(3, 1)), y.clone(), num(-2, 1)]));
    }
    for (a, b) in [(0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (3, 4), (3, -4), (0, 5)] {
        v.push(pow(x.clone(), cnum(q(a, 1), q(b, 1))));
    }
    v.push(pow(x.clone(), num(5, 1)));
    let n = v.len();
    for i in 0..n {
        v.push(user("f", vec![v[i].clone()]));
        v.push(pow(v[i].clone(), num(3, 1)));
        v.push(pow(y.clone(), v[i].clone()));
        v.push(mul(vec![v[i].clone(), x.clone()]));
        v.push(add(vec![v[i].clone(), x.clone(), num(1, 1)]));
    }
    v
}

fn operands(e: &Expr, terms: &mut Vec<Expr>, factors: &mut Vec<Expr>) {
    match &e.kind {
        Kind::Add(v) | Kind::Mul(v) => {
            if matches!(e.kind, Kind::Add(_)) {
                terms.extend(v.iter().cloned())
            } else {
                factors.extend(v.iter().cloned())
            }
            v.iter().for_each(|x| operands(x, terms, factors));
        }
        Kind::Fun(_, v) => v.iter().for_each(|x| operands(x, terms, factors)),
        Kind::Pow(a, b) => {
            operands(a, terms, factors);
            operands(b, terms, factors);
        }
        _ => {}
    }
}

fn check_total(name: &str, v: &[Expr], triples: usize, cmp: fn(&mut OrderCache, &Expr, &Expr) -> Ordering) {
    let mut c = OrderCache::new();
    let mut rng = Rng(77);
    for _ in 0..triples {
        let [x, y, z] = [0; 3].map(|_| &v[rng.below(v.len())]);
        let (a, b, d) = (cmp(&mut c, x, y), cmp(&mut c, y, z), cmp(&mut c, x, z));
        assert_eq!(a, cmp(&mut c, y, x).reverse(), "{name}: {x:?} {y:?}");
        assert_eq!(a == Ordering::Equal, x == y, "{name}: {x:?} {y:?}");
        if a != Ordering::Greater && b != Ordering::Greater {
            let want = if a == Ordering::Equal { b } else { a };
            assert_eq!(d, want, "{name}: {x:?} {y:?} {z:?}");
        }
    }
}

#[test]
fn total_order() {
    let (mut t, mut f) = (vec![], vec![]);
    for e in corpus() {
        operands(&e.0, &mut t, &mut f);
    }
    println!("{} terms, {} factors", t.len(), f.len());
    check_total("terms", &t, 50_000, OrderCache::cmp_terms);
    check_total("factors", &f, 50_000, OrderCache::cmp_factors);
    let o = odd();
    println!("{} odd expressions", o.len());
    check_total("odd terms", &o, 200_000, OrderCache::cmp_terms);
    check_total("odd factors", &o, 200_000, OrderCache::cmp_factors);
    // every pair: Equal exactly for equal expressions
    let mut c = OrderCache::new();
    for a in &o {
        for b in &o {
            assert_eq!(c.cmp_terms(a, b) == Ordering::Equal, a == b, "{a:?} {b:?}");
            assert_eq!(c.cmp_factors(a, b) == Ordering::Equal, a == b, "{a:?} {b:?}");
        }
    }
    // the functions without a cache give the same answers
    for i in 0..2000 {
        let (a, b) = (&o[i * 7 % o.len()], &o[i * 13 % o.len()]);
        assert_eq!(cmp_terms(a, b), c.cmp_terms(a, b));
        assert_eq!(cmp_factors(a, b), c.cmp_factors(a, b));
    }
}

fn text(v: Vec<Expr>) -> String {
    v.iter().map(to_string).collect::<Vec<_>>().join(", ")
}

#[test]
fn examples_from_the_specification() {
    let (x, y, z) = (sym("x"), sym("y"), sym("z"));
    let p = |b: &Expr, n: i64| pow(b.clone(), num(n, 1));
    let m = |a: &Expr, b: &Expr| mul(vec![a.clone(), b.clone()]);
    // Sage: x^2 + x*y + y^2 + x*z + y*z + z^2 + x + y + z
    let v = [
        z.clone(),
        y.clone(),
        x.clone(),
        p(&z, 2),
        m(&y, &z),
        m(&x, &z),
        p(&y, 2),
        m(&x, &y),
        p(&x, 2),
    ];
    assert_eq!(text(sort_terms(&v)), "x^2, x*y, y^2, x*z, y*z, z^2, x, y, z");
    // Sage: pi + x + e; e^2 + e + e^x; e^(-x) + e^x
    let e = con(Const::E);
    let ex = |t: &Expr| pow(e.clone(), t.clone());
    let v = [e.clone(), x.clone(), con(Const::Pi)];
    assert_eq!(text(sort_terms(&v)), "pi, x, e");
    let v = [
        ex(&x),
        fun(Fun::Cos, vec![x.clone()]),
        user("f", vec![x.clone()]),
        e.clone(),
        ex(&num(2, 1)),
        ex(&m(&num(-1, 1), &x)),
    ];
    assert_eq!(text(sort_terms(&v)), "cos(x), e^2, e, e^(-x), e^x, f(x)");
    // Sage: 3*(x^2 + 1)*(x + y + z)*(x + y)*(x - y)*(x + 1)*x*(y + 1)*y
    let s = |v: &[&Expr]| add(v.iter().map(|x| (*x).clone()).collect());
    let one = num(1, 1);
    let v = [
        num(3, 1),
        y.clone(),
        s(&[&y, &one]),
        x.clone(),
        s(&[&x, &one]),
        s(&[&x, &m(&num(-1, 1), &y)]),
        s(&[&x, &y]),
        s(&[&x, &y, &z]),
        s(&[&p(&x, 2), &one]),
    ];
    assert_eq!(
        text(sort_factors(&v)),
        "x^2 + 1, x + y + z, x + y, x - y, x + 1, x, y + 1, y, 3"
    );
    // both forms of 1/x^y have the place of 1/x^y
    let a = pow(x.clone(), m(&num(-1, 1), &y));
    let b = pow(pow(x.clone(), y.clone()), num(-1, 1));
    for f in [&a, &b] {
        assert_eq!(cmp_terms(f, &x), Ordering::Greater);
        assert_eq!(cmp_terms(f, &p(&x, -2)), Ordering::Less);
    }
}

/// Products of values of one function: Sage's order, for any order of the factors.
#[test]
fn values_of_one_function() {
    let p = |a: &Expr, b: &Expr| pow(a.clone(), b.clone());
    let (x, y, two) = (sym("x"), sym("y"), num(2, 1));
    let f = |a: Expr| user("f", vec![a]);
    let powers = [
        num(2, 1),
        con(Const::Pi),
        p(&num(3, 1), &x),
        p(&two, &num(1, 2)),
        p(&two, &x),
        p(&x, &two),
        x.clone(),
        p(&x, &num(1, 2)),
        p(&x, &num(-1, 1)),
        p(&x, &y),
        p(&y, &num(3, 1)),
        y.clone(),
    ];
    // Sage: f(2)*f(pi)*f(3^x)*f(sqrt(2))*f(2^x)*f(x^2)*f(x)*f(sqrt(x))*f(1/x)*f(x^y)*f(y^3)*f(y)
    let want: Vec<Expr> = powers.iter().map(|a| f(a.clone())).collect();
    let mut mixed = powers.map(f).to_vec();
    mixed.push(user("f", vec![add(vec![x.clone(), num(1, 1)])]));
    let all = sort_factors(&mixed);
    let mut rng = Rng(3);
    for _ in 0..200 {
        let mut v = want.clone();
        rng.shuffle(&mut v);
        assert_eq!(sort_factors(&v), want);
        rng.shuffle(&mut mixed);
        assert_eq!(sort_factors(&mixed), all);
    }
}

#[test]
fn five_thousand_terms() {
    let mut rng = Rng(5);
    let names = ["x", "y", "z", "u", "v", "w"].map(sym);
    let mut seen = HashMap::new();
    while seen.len() < 5000 {
        let k = [0; 6].map(|_| rng.below(10) as i64);
        if k.iter().all(|n| *n == 0) {
            continue;
        }
        let mut f: Vec<Expr> = names
            .iter()
            .zip(k)
            .filter(|(_, n)| *n > 0)
            .map(|(s, n)| pow(s.clone(), num(n, 1)))
            .collect();
        f.push(num(2 + rng.below(98) as i64, 1));
        seen.insert(k, mul(f));
    }
    let mut v: Vec<Expr> = seen.into_values().collect();
    rng.shuffle(&mut v);
    let t = Instant::now();
    let s = sort_terms(&v);
    println!("5000 terms: {:?}", t.elapsed());
    let mut c = OrderCache::new();
    assert!(s.windows(2).all(|w| c.cmp_terms(&w[0], &w[1]) == Ordering::Less));
}

/// Level n uses level n-1 twice, shared.
fn tower(levels: usize, bottom: &str) -> Expr {
    let mut e = sym(bottom);
    for i in 0..levels {
        e = match i % 3 {
            0 => add(vec![user("f", vec![e.clone()]), pow(e, num(2, 1))]),
            1 => mul(vec![user("g", vec![e.clone()]), pow(e, num(1, 2))]),
            _ => pow(add(vec![e.clone(), num(1, 1)]), e),
        };
    }
    e
}

#[test]
fn shared_tower() {
    let t = Instant::now();
    // two towers without a common node; their trees written out have about 2^60 leaves
    let (a, b, d) = (tower(60, "x"), tower(60, "x"), tower(60, "y"));
    let mut c = OrderCache::new();
    assert_eq!(c.cmp_terms(&a, &b), Ordering::Equal);
    assert_eq!(c.cmp_terms(&a, &d), Ordering::Less);
    assert_eq!(c.cmp_factors(&d, &b), Ordering::Greater);
    println!("tower of 60 levels: {:?}", t.elapsed());
    // sorting on every level, with one cache handed along
    let t = Instant::now();
    let mut c = OrderCache::new();
    let mut e = sym("x");
    for _ in 0..60 {
        let v = [
            pow(e.clone(), num(2, 1)),
            num(1, 1),
            e.clone(),
            user("f", vec![e.clone()]),
        ];
        e = add(c.sort_terms(&v));
    }
    println!("tower, sorted on 60 levels: {:?}", t.elapsed());
}

/// A nested sum under roots, powers and quotients: one print stays near linear in the length of its text.
#[test]
fn nested_print() {
    let mut e = sym("x");
    for i in 0..60 {
        let s = add(vec![num(1, 1), user("f", vec![e.clone()]), sym("y")]);
        e = match i % 3 {
            0 => pow(s, num(1, 2)),
            1 => mul(vec![pow(s, num(-1, 1)), sym("z")]),
            _ => pow(s, num(-1, 2)),
        };
    }
    let t = Instant::now();
    assert!(to_string(&e).starts_with("1/sqrt(y + f(z/(y + f(sqrt("));
    assert!(to_latex(&e).len() > 1000);
    println!("60 nested levels printed: {:?}", t.elapsed());
}

#[test]
fn deep_tree() {
    let t = Instant::now();
    let deep = |s: &str| (0..50_000).fold(sym(s), |e, _| user("f", vec![e]));
    let (a, b) = (deep("x"), deep("y"));
    let mut c = OrderCache::new();
    assert_eq!(c.cmp_terms(&a, &b), Ordering::Less);
    assert_eq!(c.cmp_factors(&b, &a), Ordering::Greater);
    println!("depth 50000: {:?}", t.elapsed());
    // Dropping such a tree is recursive in the given type Expr, so it is left alone here.
    std::mem::forget((a, b, c));
}
