//! The written order of the terms of a sum and of the factors of a product.
//!
//! Rewritten from public sources: printed answers of Sage 10.10, and the graded reverse
//! lexicographic order of monomials (general mathematics).
//!
//! Every expression gets keys: lists of numbers, names and other keys. Two keys are compared by their
//! first difference. Keys are stored once per cache ("interned"), so equal keys have equal
//! ids. Hence a comparison never looks into two equal parts and walks down one path only, and an
//! expression that is shared many times is worked on once. Neither the construction of the keys nor the
//! comparison is recursive.
use crate::expr::{Const, Expr, Fun, Kind, Node};
use crate::func::MARK;
use crate::num::{Num, Q};
use num_traits::{One, Signed, ToPrimitive, Zero};
use std::cmp::Ordering;
use std::collections::HashMap;
use std::hash::{BuildHasherDefault, Hasher};
use std::sync::Arc;

/// Order of two terms of a sum; `Less` means that `a` is written first.
/// `Equal` only if `a == b`.
pub fn cmp_terms(a: &Expr, b: &Expr) -> Ordering {
    OrderCache::new().cmp_terms(a, b)
}

/// Order of two factors of a product; `Less` means that `a` is written first.
/// `Equal` only if `a == b`.
pub fn cmp_factors(a: &Expr, b: &Expr) -> Ordering {
    OrderCache::new().cmp_factors(a, b)
}

/// The terms of a sum in written order.
pub fn sort_terms(v: &[Expr]) -> Vec<Expr> {
    OrderCache::new().sort_terms(v)
}

/// The factors of a product in written order; a plain number comes last.
pub fn sort_factors(v: &[Expr]) -> Vec<Expr> {
    OrderCache::new().sort_factors(v)
}

/// Constants without a name in `Const`: symbols with these names are ordered as constants.
const NAMED: [(&str, i64); 6] = [
    ("glaisher", 0),
    ("mertens", 1),
    ("twinprime", 2),
    ("khinchin", 3),
    ("golden_ratio", 5),
    ("catalan", 6),
];

fn const_rank(c: Const) -> Option<i64> {
    match c {
        Const::E => None, // the function value exp(1)
        Const::Log2 => Some(4),
        Const::EulerGamma => Some(7),
        Const::Pi => Some(8),
        Const::Infinity => Some(9),
        Const::MinusInfinity => Some(10),
        Const::UnsignedInfinity => Some(11),
        Const::Undefined => Some(12),
    }
}

fn is_pow_e(b: &Expr) -> bool {
    matches!(b.kind, Kind::Const(Const::E))
}

/// A number with a total order: nearest doubles of the real and of the imaginary part, then
/// exact below inexact, then the exact values. For real numbers this is the exact order.
/// (Larger numbers are written first, so 0.5 stands before 1/2, as in f(0.5) + f(1/2).)
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
struct NumKey {
    value: Value,
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
enum Value {
    Inexact(Num),
    Rational(Q),
    Complex(Num),
}

impl NumKey {
    fn new(n: &Num) -> NumKey {
        if let Some(q) = n.as_rat() {
            return NumKey::rational(q.clone());
        }
        let value = if n.is_exact() {
            Value::Complex(n.clone())
        } else {
            Value::Inexact(n.clone())
        };
        NumKey { value }
    }
    fn rational(q: Q) -> NumKey {
        NumKey {
            value: Value::Rational(q),
        }
    }
    /// nearest doubles of the real and the imaginary part
    fn doubles(&self) -> (f64, f64) {
        match &self.value {
            Value::Inexact(n) | Value::Complex(n) => n.to_c64(),
            Value::Rational(q) => {
                let limit = if q.is_negative() {
                    f64::NEG_INFINITY
                } else {
                    f64::INFINITY
                };
                (q.to_f64().filter(|x| !x.is_nan()).unwrap_or(limit), 0.0)
            }
        }
    }
    fn is_one(&self) -> bool {
        matches!(&self.value, Value::Rational(q) if q.is_one())
    }
    /// The real part, for the degree.
    fn degree(&self) -> Q {
        match &self.value {
            Value::Rational(q) | Value::Complex(Num::Exact(q, _)) => q.clone(),
            _ => match self.doubles().0 {
                x if x.is_finite() => crate::definite::q_from_f64(x),
                _ => Q::zero(),
            },
        }
    }
    /// The exact number with the nearest doubles of an inexact one: 1/2 for 0.5. Others as they are.
    fn value(&self) -> NumKey {
        match (&self.value, self.doubles()) {
            (Value::Inexact(_), (a, b)) if a.is_finite() && b.is_finite() => {
                let q = crate::definite::q_from_f64;
                NumKey::new(&Num::Exact(q(a), q(b)))
            }
            _ => self.clone(),
        }
    }
    fn cmp(&self, o: &NumKey) -> Ordering {
        if let (Value::Rational(a), Value::Rational(b)) = (&self.value, &o.value) {
            return a.cmp(b);
        }
        let class = |v: &Value| match v {
            Value::Rational(_) => 0,
            Value::Complex(_) => 1,
            Value::Inexact(_) => 2,
        };
        let ((a, b), (c, d)) = (self.doubles(), o.doubles());
        a.total_cmp(&c)
            .then(b.total_cmp(&d))
            .then(class(&self.value).cmp(&class(&o.value)))
            .then_with(|| match (&self.value, &o.value) {
                (Value::Inexact(a), Value::Inexact(b)) | (Value::Complex(a), Value::Complex(b)) => a.cmp(b),
                _ => Ordering::Equal,
            })
    }
}

/// An entry of a key: a small number itself, or the place of a stored key.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
enum Id {
    Int(i64),
    Key(usize),
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
enum Key {
    /// smaller first
    Rat(Q),
    /// larger first
    Num(NumKey),
    Str(Arc<str>),
    Fun(Fun),
    /// first difference; if one list is the beginning of the other, the longer one first
    List(Vec<Id>),
}

/// What is known about the first term of an expression, without its number in front.
#[derive(Clone)]
struct Lead {
    /// class and degree if the monomial stands alone
    class: i64,
    degree: Q,
    /// the factors, last one first
    factors: Id,
    /// place among the symbols
    head: Id,
}

#[derive(Clone)]
struct Info {
    /// as a whole expression
    whole: Id,
    /// the same for |E| if E is a product with a negative number in front, else as `whole`
    positive: Id,
    /// true if E is a product with a negative number in front
    negative: bool,
    /// as a term, as a factor, as a factor inside a monomial
    term: Id,
    factor: Id,
    inside: Id,
    /// degree as a factor
    degree: Q,
    lead: Lead,
    /// for functions, e and powers of e
    function: Option<Id>,
    constant: Option<i64>,
    /// a symbol that is not one of the named constants
    symbol: bool,
    number: Option<NumKey>,
    /// a sum whose first term has a number below 1 in front
    below_one: bool,
    /// (n, r) for the power n^r of a number with a rational exponent
    root: Option<(Id, Q)>,
    /// the tree exactly as given
    tree: Id,
}

/// A quick hash for keys (multiply and rotate). The tables never decide an order, so their inner arrangement
/// does not matter for the result.
#[derive(Default)]
struct Quick(u64);
impl Hasher for Quick {
    fn finish(&self) -> u64 {
        self.0 ^ (self.0 >> 32)
    }
    fn write(&mut self, bytes: &[u8]) {
        for b in bytes {
            self.write_u64(u64::from(*b));
        }
    }
    fn write_u32(&mut self, n: u32) {
        self.write_u64(u64::from(n));
    }
    fn write_u64(&mut self, n: u64) {
        self.0 = (self.0.rotate_left(23) ^ n).wrapping_mul(0x9e37_79b9_7f4a_7c15);
    }
    fn write_i64(&mut self, n: i64) {
        self.write_u64(n as u64);
    }
    fn write_usize(&mut self, n: usize) {
        self.write_u64(n as u64);
    }
    fn write_isize(&mut self, n: isize) {
        self.write_u64(n as u64);
    }
}
type Table<K, V> = HashMap<K, V, BuildHasherDefault<Quick>>;

/// Keys that are used again and again.
#[derive(Clone)]
struct Common {
    /// the number 1, the degree -1 (negated: larger degrees come first), the coefficient 1
    one: Id,
    minus_one: Id,
    coefficient: Id,
    lead: Lead,
}

/// Keys that were already computed. It holds on to the expressions it has seen, so
/// an address in it stays valid. For many comparisons of parts of the same expressions, pass one cache along.
pub struct OrderCache {
    nodes: Table<*const Node, (Expr, Arc<Info>)>,
    /// by `Info::tree`: equal expressions that are stored separately are worked on once
    trees: Table<Id, Arc<Info>>,
    ids: Table<Arc<Key>, Id>,
    keys: Vec<Arc<Key>>,
    common: Common,
}

impl Default for OrderCache {
    fn default() -> OrderCache {
        OrderCache::new()
    }
}

impl OrderCache {
    pub fn new() -> OrderCache {
        let zero = Id::Int(0);
        let lead = Lead {
            class: 1,
            degree: Q::zero(),
            factors: zero,
            head: zero,
        };
        let common = Common {
            one: zero,
            minus_one: zero,
            coefficient: zero,
            lead,
        };
        let (nodes, trees, ids) = (Table::default(), Table::default(), Table::default());
        let mut c = OrderCache {
            nodes,
            trees,
            ids,
            keys: vec![],
            common,
        };
        c.common.one = c.num(&NumKey::rational(Q::one()));
        c.common.minus_one = c.rat(-Q::one());
        c.common.coefficient = c.list(vec![c.common.one]);
        c.common.lead.factors = c.list(vec![]);
        c.common.lead.head = c.tagged(&[4], &[]);
        c
    }

    pub fn cmp_terms(&mut self, a: &Expr, b: &Expr) -> Ordering {
        let (x, y) = (self.info(a), self.info(b));
        self.compare(x.term, y.term)
            .then_with(|| self.compare(x.tree, y.tree))
    }

    pub fn cmp_factors(&mut self, a: &Expr, b: &Expr) -> Ordering {
        let (x, y) = (self.info(a), self.info(b));
        self.compare(x.factor, y.factor)
            .then_with(|| self.compare(x.tree, y.tree))
    }

    pub fn sort_terms(&mut self, v: &[Expr]) -> Vec<Expr> {
        self.sort_by_key(v, |i| i.term)
    }

    pub fn sort_factors(&mut self, v: &[Expr]) -> Vec<Expr> {
        self.sort_by_key(v, |i| i.factor)
    }

    fn sort_by_key(&mut self, v: &[Expr], key: fn(&Info) -> Id) -> Vec<Expr> {
        let mut l: Vec<(Id, Id, &Expr)> = Vec::with_capacity(v.len());
        for e in v {
            let i = self.info(e);
            l.push((key(&i), i.tree, e));
        }
        l.sort_by(|a, b| self.compare(a.0, b.0).then_with(|| self.compare(a.1, b.1)));
        l.into_iter().map(|x| x.2.clone()).collect()
    }

    /// First difference of two keys. Different ids mean different keys, so the first pair of
    /// different entries decides and the loop goes down one path.
    fn compare(&self, mut a: Id, mut b: Id) -> Ordering {
        loop {
            if a == b {
                return Ordering::Equal;
            }
            let (i, j) = match (a, b) {
                (Id::Int(i), Id::Int(j)) => return i.cmp(&j),
                (Id::Int(_), Id::Key(_)) => return Ordering::Less,
                (Id::Key(_), Id::Int(_)) => return Ordering::Greater,
                (Id::Key(i), Id::Key(j)) => (i, j),
            };
            let (x, y) = match (self.keys.get(i), self.keys.get(j)) {
                (Some(x), Some(y)) => (x.as_ref(), y.as_ref()),
                _ => return i.cmp(&j), // not reached: ids come from this cache
            };
            match (x, y) {
                (Key::List(p), Key::List(q)) => match p.iter().zip(q).find(|(i, j)| i != j) {
                    Some((i, j)) => (a, b) = (*i, *j),
                    None => return q.len().cmp(&p.len()),
                },
                (Key::Rat(p), Key::Rat(q)) => return p.cmp(q),
                (Key::Num(p), Key::Num(q)) => return q.cmp(p),
                (Key::Str(p), Key::Str(q)) => return p.cmp(q),
                (Key::Fun(p), Key::Fun(q)) => return p.cmp(q),
                _ => return rank(x).cmp(&rank(y)),
            }
        }
    }

    fn id(&mut self, k: Key) -> Id {
        if let Some(i) = self.ids.get(&k) {
            return *i;
        }
        let k = Arc::new(k);
        let i = Id::Key(self.keys.len());
        self.keys.push(k.clone());
        self.ids.insert(k, i);
        i
    }
    fn rat(&mut self, q: Q) -> Id {
        self.id(Key::Rat(q))
    }
    fn num(&mut self, n: &NumKey) -> Id {
        self.id(Key::Num(n.clone()))
    }
    fn text(&mut self, s: &str) -> Id {
        self.id(Key::Str(Arc::from(s)))
    }
    fn list(&mut self, v: Vec<Id>) -> Id {
        self.id(Key::List(v))
    }
    /// a list of small numbers followed by keys
    fn tagged(&mut self, tags: &[i64], rest: &[Id]) -> Id {
        let mut v: Vec<Id> = tags.iter().map(|t| Id::Int(*t)).collect();
        v.extend_from_slice(rest);
        self.list(v)
    }

    fn known(&self, e: &Expr) -> Option<&Arc<Info>> {
        self.nodes.get(&Arc::as_ptr(e)).map(|x| &x.1)
    }

    /// The keys of `e`; the parts are worked on before the whole, with a stack of our own.
    fn info(&mut self, e: &Expr) -> Arc<Info> {
        let mut stack: Vec<(Expr, bool)> = vec![(e.clone(), false)];
        while let Some((x, parts_done)) = stack.pop() {
            if self.known(&x).is_some() {
                continue;
            }
            if parts_done {
                let i = self.build(&x);
                self.nodes.insert(Arc::as_ptr(&x), (x, i));
                continue;
            }
            stack.push((x.clone(), true));
            for p in parts(&x) {
                if self.known(p).is_none() {
                    stack.push((p.clone(), false));
                }
            }
        }
        match self.known(e) {
            Some(i) => i.clone(),
            None => self.build(e), // not reached: the loop ends with e itself
        }
    }

    /// Info of a part. All parts are in the cache when a node is built.
    fn part(&mut self, e: &Expr) -> Arc<Info> {
        match self.known(e) {
            Some(i) => i.clone(),
            None => {
                // Not reached. An empty product is a harmless answer.
                let lead = self.empty_lead();
                let k = self.list(vec![]);
                let number = None;
                Arc::new(Info {
                    whole: k,
                    positive: k,
                    negative: false,
                    term: k,
                    factor: k,
                    inside: k,
                    degree: Q::zero(),
                    lead,
                    function: None,
                    constant: None,
                    symbol: false,
                    number,
                    below_one: false,
                    root: None,
                    tree: k,
                })
            }
        }
    }

    fn empty_lead(&self) -> Lead {
        self.common.lead.clone()
    }

    fn build(&mut self, e: &Expr) -> Arc<Info> {
        let tree = self.tree(e);
        if let Some(i) = self.trees.get(&tree) {
            return i.clone();
        }
        let i = Arc::new(self.build_new(e, tree));
        self.trees.insert(tree, i.clone());
        i
    }

    fn build_new(&mut self, e: &Expr, tree: Id) -> Info {
        match &e.kind {
            Kind::Num(n) => {
                let number = NumKey::new(n);
                let k = self.num(&number);
                let whole = self.tagged(&[-1], &[k]);
                let term = self.tagged(&[3], &[k]);
                let factor = self.tagged(&[5], &[k]);
                let mut lead = self.empty_lead();
                lead.head = self.tagged(&[0], &[k]);
                Info {
                    whole,
                    positive: whole,
                    negative: false,
                    term,
                    factor,
                    inside: factor,
                    degree: Q::one(),
                    lead,
                    function: None,
                    constant: None,
                    symbol: false,
                    number: Some(number),
                    below_one: false,
                    root: None,
                    tree,
                }
            }
            Kind::Add(v) => self.sum(v, tree),
            Kind::Mul(v) => self.product(v, tree),
            _ => self.single(e, tree),
        }
    }

    /// The tree as given: decides between expressions that have the same keys.
    fn tree(&mut self, e: &Expr) -> Id {
        let (tag, first) = match &e.kind {
            Kind::Num(n) => (0, self.num(&NumKey::new(n))),
            Kind::Sym(s) => (1, self.id(Key::Str(s.clone()))),
            Kind::Const(c) => (2, Id::Int(const_rank(*c).unwrap_or(-1))),
            Kind::Add(_) => (3, Id::Int(0)),
            Kind::Mul(_) => (4, Id::Int(0)),
            Kind::Pow(..) => (5, Id::Int(0)),
            Kind::Fun(f, _) => (6, self.id(Key::Fun(f.clone()))),
            Kind::Rel(r, ..) => (7, Id::Int(*r as i64)),
        };
        let mut v = vec![Id::Int(tag), first];
        for p in parts(e) {
            v.push(self.part(p).tree);
        }
        self.list(v)
    }

    /// Class, degree and factors of a monomial.
    fn monomial(&mut self, l: &Lead, class: i64) -> Vec<Id> {
        let class = Id::Int(class);
        let degree = self.rat(-l.degree.clone());
        vec![class, degree, l.factors]
    }

    /// `Info` of a sum or product; `factor` and `inside` follow from the other entries.
    fn composite(&mut self, whole: Id, positive: Id, negative: bool, term: Id, lead: Lead, tree: Id) -> Info {
        let mut i = Info {
            whole,
            positive,
            negative,
            term,
            factor: Id::Int(0),
            inside: Id::Int(0),
            degree: Q::one(),
            lead,
            function: None,
            constant: None,
            symbol: false,
            number: None,
            below_one: false,
            root: None,
            tree,
        };
        let one = self.exponent_one();
        (i.factor, i.inside) = self.power(&i, &one);
        i
    }

    fn sum(&mut self, v: &[Expr], tree: Id) -> Info {
        let mut terms: Vec<(Id, Id, usize)> = Vec::with_capacity(v.len());
        for (n, x) in v.iter().enumerate() {
            let i = self.part(x);
            terms.push((i.term, i.tree, n));
        }
        terms.sort_by(|a, b| self.compare(a.0, b.0).then_with(|| self.compare(a.1, b.1)));
        let first = terms.first().and_then(|t| v.get(t.2));
        let (lead, c) = match first {
            Some(x) => (self.part(x).lead.clone(), self.numbers(x)),
            None => (self.empty_lead(), vec![]),
        };
        let values: Vec<NumKey> = c.iter().map(NumKey::value).collect();
        let value = self.coefficient(&values);
        let c = self.coefficient(&c);
        let rest: Vec<Id> = terms.iter().skip(1).map(|t| t.0).collect();
        let rest = self.list(rest);
        let mut k = self.monomial(&lead, lead.class);
        k.extend([Id::Int(1), value, rest, c]);
        let whole = self.list(k);
        let below_one = self.compare(value, self.common.coefficient) == Ordering::Greater;
        // A sum as a term of a sum, or as the only thing in a product, is a factor.
        let mut own = self.composite(whole, whole, false, Id::Int(0), lead, tree);
        own.below_one = below_one;
        (own.factor, own.inside) = self.power(&own, &self.exponent_one());
        self.alone(own)
    }

    /// Completes a sum: as a monomial it has one factor, itself.
    fn alone(&mut self, mut i: Info) -> Info {
        let factors = self.list(vec![i.inside]);
        let as_factor = Lead {
            class: 1,
            degree: Q::one(),
            factors,
            head: i.lead.head,
        };
        let mut k = self.monomial(&as_factor, 1);
        k.push(self.coefficient(&[]));
        i.term = self.list(k);
        i
    }

    /// The numbers among the factors of a term.
    fn numbers(&self, e: &Expr) -> Vec<NumKey> {
        match &e.kind {
            Kind::Num(n) => vec![NumKey::new(n)],
            Kind::Mul(v) => v
                .iter()
                .filter_map(|f| self.known(f).and_then(|i| i.number.clone()))
                .collect(),
            _ => vec![],
        }
    }

    /// The number in front as key. A normal product has at most one; several are kept as a list, larger first.
    fn coefficient(&mut self, c: &[NumKey]) -> Id {
        if c.is_empty() {
            return self.common.coefficient;
        }
        let mut c = c.to_vec();
        c.sort_by(|a, b| b.cmp(a));
        let v = c.iter().map(|n| self.num(n)).collect();
        self.list(v)
    }

    fn product(&mut self, v: &[Expr], tree: Id) -> Info {
        let mut c: Vec<NumKey> = vec![];
        let mut m: Vec<Arc<Info>> = Vec::with_capacity(v.len());
        for x in v {
            let i = self.part(x);
            match &i.number {
                Some(n) => c.push(n.clone()),
                None => m.push(i),
            }
        }
        m.sort_by(|a, b| {
            self.compare(a.factor, b.factor)
                .then_with(|| self.compare(a.tree, b.tree))
        });
        let mut lead = self.empty_lead();
        if let Some(l) = m.last() {
            lead.head = l.lead.head;
        }
        if let [x] = m.as_slice() {
            lead.class = class(x);
        }
        lead.degree = m.iter().fold(Q::zero(), |d, x| d + &x.degree);
        lead.factors = self.list(m.iter().rev().map(|x| x.inside).collect());
        let mut k = self.monomial(&lead, lead.class);
        k.push(self.coefficient(&c));
        let term = self.list(k);
        let whole = self.scaled(&lead, &c);
        let mut positive = whole;
        let mut negative = false;
        if let ([n], false) = (c.as_slice(), m.is_empty()) {
            negative = match &n.value {
                Value::Rational(q) => q.is_negative(),
                Value::Inexact(x) => x.is_negative(),
                Value::Complex(_) => false,
            };
            if let (true, Value::Rational(q)) = (negative, &n.value) {
                positive = self.scaled(&lead, &[NumKey::rational(-q.clone())]);
            }
        }
        self.composite(whole, positive, negative, term, lead, tree)
    }

    /// Whole expression c*m. Products with a number in front come first; m itself stands among the sums that begin
    /// with a multiple of m, as if it had the number 1 in front, and after those with the same number.
    fn scaled(&mut self, m: &Lead, c: &[NumKey]) -> Id {
        let mut k;
        if c.iter().all(NumKey::is_one) {
            k = self.monomial(m, m.class);
            k.extend([Id::Int(1), self.common.coefficient]);
        } else {
            k = self.monomial(m, 1);
            k.push(Id::Int(0));
            k.push(self.coefficient(c));
        }
        self.list(k)
    }

    /// Symbols, constants, functions, relations and powers.
    fn single(&mut self, e: &Expr, tree: Id) -> Info {
        let mut function = None;
        let mut constant = None;
        let mut head = None;
        let mut base = None;
        let mut symbol = false;
        let mut exponent = self.exponent_one();
        let mut root = None;
        match &e.kind {
            Kind::Sym(s) => match NAMED.iter().find(|n| n.0 == s.as_ref()) {
                Some(n) => constant = Some(n.1),
                None => {
                    symbol = true;
                    let s = self.id(Key::Str(s.clone()));
                    head = Some(self.tagged(&[2], &[s]));
                }
            },
            Kind::Const(Const::E) => {
                let one = self.tagged(&[-1], &[self.common.one]);
                function = Some(self.function(0, "exp", &[2], vec![one], &[]));
            }
            Kind::Const(c) => constant = const_rank(*c),
            Kind::Pow(b, x) if is_pow_e(b) => {
                let arg = self.part(x).whole;
                function = Some(self.function(0, "exp", &[2], vec![arg], &[]));
            }
            Kind::Fun(f, v) => {
                let args = v.iter().map(|x| self.part(x).whole).collect();
                let name = f.name();
                function = Some(match f {
                    Fun::Deriv(_, at) => self.function(1, &name, &variant(f), args, at),
                    _ => self.function(0, &name, &variant(f), args, &[]),
                });
            }
            Kind::Rel(r, a, b) => {
                let args = vec![self.part(a).whole, self.part(b).whole];
                function = Some(self.function(2, "", &[], args, &[*r as u32]));
            }
            Kind::Pow(b, x) => {
                let (mut b, mut x, mut inverse) = (b, x, false);
                // (b^r)^(-1) with symbolic r is the same as b^(-r)
                if let (Kind::Num(n), Kind::Pow(b1, x1)) = (&x.kind, &b.kind) {
                    let minus_one = n.as_rat().is_some_and(|q| (-q.clone()).is_one());
                    if minus_one && !is_pow_e(b1) && !matches!(x1.kind, Kind::Num(_)) {
                        (b, x, inverse) = (b1, x1, true);
                    }
                }
                let i = self.part(x);
                let number = i.number.clone();
                exponent = match number {
                    Some(n) => Exponent {
                        symbolic: false,
                        degree: n.degree(),
                        key: self.num(&n),
                    },
                    None if inverse || i.negative => Exponent {
                        symbolic: true,
                        degree: -Q::one(),
                        key: if i.negative { i.positive } else { i.whole },
                    },
                    None => Exponent {
                        symbolic: true,
                        degree: Q::one(),
                        key: i.whole,
                    },
                };
                let b = self.part(b);
                if let (Some(n), Some(Value::Rational(r))) = (&b.number, i.number.as_ref().map(|n| &n.value)) {
                    root = Some((self.num(n), r.clone()));
                }
                head = Some(b.lead.head);
                base = Some(b);
            }
            Kind::Num(_) | Kind::Add(_) | Kind::Mul(_) => {} // handled by build
        }
        if let Some(f) = function {
            head = Some(self.tagged(&[3], &[f]));
        } else if let Some(c) = constant {
            head = Some(self.tagged(&[1, c], &[]));
        }
        let mut lead = self.empty_lead();
        if let Some(h) = head {
            lead.head = h;
        }
        let mut i = Info {
            whole: Id::Int(0),
            positive: Id::Int(0),
            negative: false,
            term: Id::Int(0),
            factor: Id::Int(0),
            inside: Id::Int(0),
            degree: exponent.degree.clone(),
            lead,
            function,
            constant,
            symbol,
            number: None,
            below_one: false,
            root,
            tree,
        };
        (i.factor, i.inside) = match &base {
            Some(b) => self.power(b, &exponent),
            None => self.power(&i, &exponent),
        };
        i.lead.class = class(&i);
        i.lead.degree = i.degree.clone();
        i.lead.factors = self.list(vec![i.inside]);
        let mut k = self.monomial(&i.lead, i.lead.class);
        k.push(self.coefficient(&[]));
        i.term = self.list(k);
        i.whole = self.scaled(&i.lead, &[]);
        i.positive = i.whole;
        i
    }

    /// Ordinary functions, then derivatives, then relations; name; arguments; positions, shorter list first.
    fn function(&mut self, kind: i64, name: &str, variant: &[i64], args: Vec<Id>, at: &[u32]) -> Id {
        let name = self.text(name);
        let variant = self.tagged(variant, &[]);
        let args = self.list(args);
        let mut places: Vec<i64> = at.iter().map(|x| i64::from(*x)).collect();
        places.push(-1);
        let places = self.tagged(&places, &[]);
        self.tagged(&[kind], &[name, variant, args, places])
    }

    /// The exponent of a factor (number before symbolic, then degree) and for the inside of a monomial (degree first).
    fn with_exponent(&mut self, tags: &[i64], base: &[Id], x: &Exponent) -> (Id, Id) {
        let mut v = base.to_vec();
        let (s, d) = (Id::Int(i64::from(x.symbolic)), self.rat(x.degree.clone()));
        v.extend([s, d, x.key]);
        let factor = self.tagged(tags, &v);
        let n = v.len();
        v.swap(n - 3, n - 2);
        (factor, self.tagged(tags, &v))
    }

    fn exponent_one(&self) -> Exponent {
        Exponent {
            symbolic: false,
            degree: Q::one(),
            key: self.common.one,
        }
    }

    fn symbol(&mut self, head: Id, x: &Exponent) -> (Id, Id) {
        let d = self.common.minus_one;
        let (two, last) = (Id::Int(2), Id::Int(1));
        self.with_exponent(&[2, 0], &[d, two, d, head, last], x)
    }

    /// The factor b^x.
    fn power(&mut self, b: &Info, x: &Exponent) -> (Id, Id) {
        let minus_one = self.common.minus_one;
        if let Some(n) = &b.number {
            let n = self.num(n);
            if !x.symbolic {
                return self.with_exponent(&[0], &[n], x);
            }
            let zero = Id::Int(0);
            return self.with_exponent(&[2, 0], &[minus_one, zero, n], x);
        }
        // (n^r)^x stands where n^(r*x) does: sqrt(sqrt(2)) is a power of 2
        if let Some((n, r)) = b.root.clone() {
            if x.symbolic {
                return self.with_exponent(&[2, 0], &[minus_one, Id::Int(0), n], x);
            }
            let degree = r * &x.degree;
            let key = self.num(&NumKey::rational(degree.clone()));
            let x = Exponent {
                symbolic: false,
                degree,
                key,
            };
            return self.with_exponent(&[0], &[n], &x);
        }
        if let Some(c) = b.constant {
            let c = Id::Int(c);
            if !x.symbolic {
                return self.with_exponent(&[1], &[c], x);
            }
            let one = Id::Int(1);
            return self.with_exponent(&[2, 0], &[minus_one, one, c], x);
        }
        if let Some(f) = b.function {
            return self.with_exponent(&[if x.symbolic { 3 } else { 4 }], &[f], x);
        }
        if b.symbol {
            return self.symbol(b.lead.head, x);
        }
        let of_function = i64::from(b.lead.class == 2);
        let of_base = if b.lead.class == 0 {
            // a sum that begins with a bare constant (pi + 1) stands before all other sums
            Id::Int(0)
        } else {
            self.rat(-b.lead.degree.clone())
        };
        // (a symbolic exponent counts as degree 1; among those the degree of the base decides)
        let degree = if x.symbolic { minus_one } else { of_base };
        let two = Id::Int(2);
        let place = self.beside_symbol(b);
        self.with_exponent(&[2, of_function], &[degree, two, of_base, b.lead.head, place, b.whole], x)
    }

    /// Where the composite base b stands beside the symbol y that is its head (which has the entry 1): 0 before, 2 after.
    /// This is the order of the whole expressions b and y: x + y, x, 1/2*x + y.
    fn beside_symbol(&mut self, b: &Info) -> Id {
        let one = self.exponent_one();
        let y = self.symbol(b.lead.head, &one).1;
        let y = Lead {
            class: 1,
            degree: Q::one(),
            factors: self.list(vec![y]),
            head: b.lead.head,
        };
        let (b_key, y_key) = (self.monomial(&b.lead, b.lead.class), self.monomial(&y, 1));
        let (b_key, y_key) = (self.list(b_key), self.list(y_key));
        let after = match self.compare(b_key, y_key) {
            Ordering::Less => false,
            Ordering::Equal => b.below_one,
            Ordering::Greater => true,
        };
        Id::Int(if after { 2 } else { 0 })
    }
}

/// The exponent r of a factor b^r.
struct Exponent {
    symbolic: bool,
    degree: Q,
    /// the number, or r as a whole expression
    key: Id,
}

/// Different functions with the same printed name: a formal function, then one with its own options (LaTeX name,
/// number of arguments), then the built-in function. Sage orders these by the time they were made.
fn variant(f: &Fun) -> Vec<i64> {
    match f {
        Fun::User(n) | Fun::Deriv(n, _) => match n.split_once(MARK) {
            None => vec![0],
            Some((_, options)) => std::iter::once(1).chain(options.bytes().map(i64::from)).collect(),
        },
        _ => vec![2],
    }
}

/// 0 for a bare constant, 2 for a bare function, 1 for all others.
fn class(i: &Info) -> i64 {
    if i.constant.is_some() {
        0
    } else if i.function.is_some() {
        2
    } else {
        1
    }
}

/// Keys of different kinds do not meet in lists built here; the order is total all the same.
fn rank(k: &Key) -> u8 {
    match k {
        Key::Rat(_) => 1,
        Key::Num(_) => 2,
        Key::Str(_) => 3,
        Key::Fun(_) => 4,
        Key::List(_) => 5,
    }
}

fn parts(e: &Expr) -> Vec<&Expr> {
    match &e.kind {
        Kind::Num(_) | Kind::Sym(_) | Kind::Const(_) => vec![],
        Kind::Add(v) | Kind::Mul(v) | Kind::Fun(_, v) => v.iter().collect(),
        Kind::Pow(a, b) | Kind::Rel(_, a, b) => vec![a, b],
    }
}
