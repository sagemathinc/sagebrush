//! Runge-Kutta tableaux over Q(sqrt 2), exactly: order conditions of all rooted trees, stage order,
//! stability function. Definitions: Hairer, Norsett, Wanner, Solving ODEs I, II.2 (trees); R = 1 + z b (1 - z A)^-1 e.

use sagebrush_bigint::{BigInt, BigRational};
use std::cmp::Ordering;

type Q = BigRational;

/// a + b sqrt 2
#[derive(Clone, Debug, PartialEq)]
pub struct Num(pub Q, pub Q);

pub fn int(a: i64) -> Q {
    Q::from_integer(BigInt::from(a))
}
pub fn frac(a: i64, b: i64) -> Num {
    Num(Q::new(BigInt::from(a), BigInt::from(b)), int(0))
}
/// (a + b sqrt 2) / d
pub fn surd(a: i64, b: i64, d: i64) -> Num {
    Num(Q::new(BigInt::from(a), BigInt::from(d)), Q::new(BigInt::from(b), BigInt::from(d)))
}

impl Num {
    pub fn zero() -> Num {
        frac(0, 1)
    }
    pub fn plus(&self, o: &Num) -> Num {
        Num(&self.0 + &o.0, &self.1 + &o.1)
    }
    pub fn minus(&self, o: &Num) -> Num {
        Num(&self.0 - &o.0, &self.1 - &o.1)
    }
    pub fn times(&self, o: &Num) -> Num {
        Num(&self.0 * &o.0 + int(2) * &self.1 * &o.1, &self.0 * &o.1 + &self.1 * &o.0)
    }
    /// sign, exactly: of a + b sqrt 2, by comparing a^2 with 2 b^2 when the signs differ
    pub fn sign(&self) -> Ordering {
        let o = int(0);
        let (sa, sb) = (self.0.cmp(&o), self.1.cmp(&o));
        if sb == Ordering::Equal || sa == sb {
            return sa;
        }
        if sa == Ordering::Equal {
            return sb;
        }
        match (&self.0 * &self.0).cmp(&(int(2) * &self.1 * &self.1)) {
            Ordering::Greater => sa,
            Ordering::Less => sb,
            Ordering::Equal => Ordering::Equal,
        }
    }
    /// |x| <= 10^-digits
    pub fn below(&self, digits: u32) -> bool {
        let mut e = int(1);
        for _ in 0..digits {
            e /= int(10);
        }
        let e = Num(e, int(0));
        e.minus(self).sign() != Ordering::Less && e.plus(self).sign() != Ordering::Less
    }
    /// The double x, exactly. None: not finite.
    pub fn from_double(x: f64) -> Option<Num> {
        if !x.is_finite() {
            return None;
        }
        let bits = x.to_bits();
        let e = ((bits >> 52) & 0x7ff) as i32;
        let m = (bits & ((1 << 52) - 1)) as i64 + if e > 0 { 1 << 52 } else { 0 };
        let mut v = int(if x < 0.0 { -m } else { m });
        let e = e.max(1) - 1075;
        let mut p = int(1);
        for _ in 0..e.abs() {
            p *= int(2);
        }
        if e < 0 {
            v /= p;
        } else {
            v *= p;
        }
        Some(Num(v, int(0)))
    }
}

/// c, A (rows with the diagonal), sets of b - b^, dense output rows (powers 1, 2, ..; may be empty)
#[derive(Clone, Debug)]
pub struct Exact {
    pub order: usize,
    pub estimate_order: usize,
    pub c: Vec<Num>,
    pub a: Vec<Vec<Num>>,
    pub d: Vec<Vec<Num>>,
    pub dense: Vec<Vec<Num>>,
}

/// A rooted tree is the list of its branches.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub struct Tree(pub Vec<Tree>);

/// All rooted trees with p nodes.
pub fn trees(p: usize) -> Vec<Tree> {
    if p == 1 {
        return vec![Tree(vec![])];
    }
    // forests of p - 1 nodes, branches in order
    fn forests(n: usize, most: Option<&Tree>, all: &[Vec<Tree>]) -> Vec<Vec<Tree>> {
        if n == 0 {
            return vec![vec![]];
        }
        let mut out = vec![];
        for (k, ts) in all.iter().enumerate().take(n) {
            for t in ts {
                if most.is_some_and(|m| (size(m), m) < (k + 1, t)) {
                    continue;
                }
                for mut rest in forests(n - k - 1, Some(t), all) {
                    rest.push(t.clone());
                    out.push(rest);
                }
            }
        }
        out
    }
    let all: Vec<Vec<Tree>> = (1..p).map(trees).collect();
    forests(p - 1, None, &all).into_iter().map(Tree).collect()
}
fn size(t: &Tree) -> usize {
    1 + t.0.iter().map(size).sum::<usize>()
}
fn density(t: &Tree) -> i64 {
    size(t) as i64 * t.0.iter().map(density).product::<i64>()
}

impl Exact {
    fn times(&self, v: &[Num]) -> Vec<Num> {
        self.a.iter().map(|row| dot(row, v)).collect()
    }
    fn weight(&self, t: &Tree) -> Vec<Num> {
        let mut v = vec![frac(1, 1); self.c.len()];
        for b in &t.0 {
            let u = self.times(&self.weight(b));
            v = v.iter().zip(&u).map(|(x, y)| x.times(y)).collect();
        }
        v
    }

    /// Every condition holds up to 10^-digits: row sums, stage order 2, order of b = last row,
    /// of each b^, of the dense output (all orders at every power of x). The first that fails is named.
    pub fn conditions(&self, digits: u32) -> Result<(), String> {
        let s = self.c.len();
        let bad = |what: String| Err(what);
        for i in 0..s {
            let row = &self.a[i];
            if row.len() != i + 1 {
                return bad(format!("row {i} has the wrong length"));
            }
            let sum = row.iter().fold(Num::zero(), |x, y| x.plus(y));
            if !sum.minus(&self.c[i]).below(digits) {
                return bad(format!("row sum {i}"));
            }
            if !dot(row, &self.c).minus(&self.c[i].times(&self.c[i]).times(&frac(1, 2))).below(digits) {
                return bad(format!("stage order 2 in row {i}"));
            }
            if i > 0 && !row[i].minus(&self.a[1][1]).below(digits) {
                return bad(format!("diagonal in row {i}"));
            }
        }
        if !self.c[s - 1].minus(&frac(1, 1)).below(digits) {
            return bad("the last stage isn't at 1".into());
        }
        let b = &self.a[s - 1];
        for p in 1..=self.order {
            for t in trees(p) {
                let phi = self.weight(&t);
                if !dot(b, &phi).minus(&frac(1, density(&t))).below(digits) {
                    return bad(format!("order {p}: {t:?}"));
                }
            }
        }
        // both b and b^ satisfy the conditions below this order, so their difference gives 0
        for (k, d) in self.d.iter().enumerate() {
            for p in 1..self.estimate_order {
                for t in trees(p) {
                    let want = if p > self.order { dot(b, &self.weight(&t)).minus(&frac(1, density(&t))) } else { Num::zero() };
                    if !dot(d, &self.weight(&t)).minus(&want).below(digits) {
                        return bad(format!("estimate {k}, order {p}: {t:?}"));
                    }
                }
            }
        }
        if !self.dense.is_empty() {
            for p in 1..=4 {
                for t in trees(p) {
                    let phi = self.weight(&t);
                    for (k, row) in self.dense.iter().enumerate() {
                        let want = if k + 1 == p { frac(1, density(&t)) } else { Num::zero() };
                        if !dot(row, &phi).minus(&want).below(digits) {
                            return bad(format!("dense output, x^{}, order {p}: {t:?}", k + 1));
                        }
                    }
                }
            }
            for i in 0..s {
                let sum = self.dense.iter().fold(Num::zero(), |x, r| x.plus(&r[i]));
                if !sum.minus(&b[i]).below(digits) {
                    return bad(format!("dense output at 1, weight {i}"));
                }
            }
        }
        Ok(())
    }

    /// R = P / (1 - g z)^(s - 1): the coefficients of P for the weights b - (k-th d, if any).
    pub fn numerator(&self, k: Option<usize>) -> Vec<Num> {
        let s = self.c.len();
        let b: Vec<Num> = match k {
            None => self.a[s - 1].clone(),
            Some(k) => self.a[s - 1].iter().zip(&self.d[k]).map(|(x, y)| x.minus(y)).collect(),
        };
        // the series of R, times the denominator, stops at z^s
        let mut series = vec![frac(1, 1)];
        let mut v = vec![frac(1, 1); s];
        for _ in 0..s {
            series.push(dot(&b, &v));
            v = self.times(&v);
        }
        let q = self.denominator();
        (0..=s).map(|n| (0..=n.min(s - 1)).fold(Num::zero(), |x, j| x.plus(&q[j].times(&series[n - j])))).collect()
    }
    pub fn denominator(&self) -> Vec<Num> {
        let g = Num::zero().minus(&self.a[1][1]);
        let mut q = vec![frac(1, 1)];
        for _ in 1..self.c.len() {
            let mut next = q.clone();
            next.push(Num::zero());
            for (j, x) in q.iter().enumerate() {
                next[j + 1] = next[j + 1].plus(&g.times(x));
            }
            q = next;
        }
        q
    }
    /// Coefficients of |Q(iy)|^2 - |P(iy)|^2 in x^0, x^1, .. of x = y^2; if it is >= 0 for x >= 0
    /// and g > 0, then |R| <= 1 on the left half-plane (maximum principle).
    pub fn margin(&self, p: &[Num]) -> Vec<Num> {
        let square = |p: &[Num]| -> Vec<Num> {
            (0..p.len())
                .map(|m| {
                    // coefficient of y^(2m) in P(iy) P(-iy) = sum_j (-1)^(m - j) p_j p_(2m-j)
                    (0..=2 * m).filter(|j| *j < p.len() && 2 * m - j < p.len()).fold(Num::zero(), |x, j| {
                        let t = p[j].times(&p[2 * m - j]);
                        if (m + j) % 2 == 0 {
                            x.plus(&t)
                        } else {
                            x.minus(&t)
                        }
                    })
                })
                .collect()
        };
        let mut q = self.denominator();
        q.resize(p.len().max(q.len()), Num::zero());
        let (a, b) = (square(&q), square(p));
        a.iter().zip(&b).map(|(x, y)| x.minus(y)).collect()
    }
}

/// Is the polynomial > 0 for all x > 0? Proof by Descartes' rule: the coefficients of
/// (1 + u)^n p((l + r u) / (1 + u)) all > 0 on every part (l, r) of a subdivision, and those of p(64 + u).
/// False also if 12 halvings don't settle it.
pub fn positive(p: &[Num]) -> bool {
    fn shifted(p: &[Num], a: &Num) -> Vec<Num> {
        // Horner's scheme for p(x + a)
        let mut q = p.to_vec();
        for i in 0..q.len() {
            for j in (i..q.len() - 1).rev() {
                q[j] = q[j].plus(&a.times(&q[j + 1]));
            }
        }
        q
    }
    fn all(q: &[Num]) -> bool {
        q.iter().all(|x| x.sign() == Ordering::Greater)
    }
    fn part(p: &[Num], l: i64, w: i64, scale: i64, depth: usize) -> bool {
        // p(l + w v), 0 < v < 1, l and w in units of 1 / scale; v = 1 / (1 + u) reverses the coefficients
        let mut q = shifted(p, &frac(l, scale));
        let (w1, mut power) = (frac(w, scale), frac(1, 1));
        for x in &mut q {
            *x = x.times(&power);
            power = power.times(&w1);
        }
        q.reverse();
        if all(&shifted(&q, &frac(1, 1))) {
            return true;
        }
        depth > 0 && part(p, 2 * l, w, 2 * scale, depth - 1) && part(p, 2 * l + w, w, 2 * scale, depth - 1)
    }
    all(&shifted(p, &frac(64, 1))) && part(p, 0, 64, 1, 12)
}

fn dot(a: &[Num], b: &[Num]) -> Num {
    a.iter().zip(b).fold(Num::zero(), |x, (a, b)| x.plus(&a.times(b)))
}

/// Rows from c, the entries between the first and the diagonal, and the diagonal; the first from the row sum.
fn rows(c: &[Num], low: &[Vec<Num>], g: &Num) -> Vec<Vec<Num>> {
    let mut a = vec![vec![Num::zero()]];
    for (i, l) in low.iter().enumerate() {
        let mut r = vec![Num::zero()];
        r.extend(l.iter().cloned());
        r.push(g.clone());
        r[0] = r.iter().fold(c[i + 1].clone(), |x, y| x.minus(y));
        a.push(r);
    }
    a
}
fn less(b: &[Num], tail: Vec<Num>) -> Vec<Num> {
    let mut d: Vec<Num> = b[1..].iter().zip(&tail).map(|(x, y)| x.minus(y)).collect();
    d.insert(0, d.iter().fold(Num::zero(), |x, y| x.minus(y)));
    d
}

/// TR-BDF2 with d = 1 - sqrt 2 / 2, w = sqrt 2 / 4 and the weights b^ of order 3.
pub fn tr_bdf2() -> Exact {
    let (g, w) = (surd(2, -1, 2), surd(0, 1, 4));
    let c = vec![Num::zero(), surd(2, -1, 1), frac(1, 1)];
    let a = rows(&c, &[vec![], vec![w]], &g);
    let d = vec![less(&a[2], vec![surd(4, 3, 12), surd(2, -1, 6)])];
    Exact { order: 2, estimate_order: 3, c, a, d, dense: vec![] }
}

/// Kennedy and Carpenter, Table 16.
pub fn esdirk43() -> Exact {
    let c = vec![Num::zero(), frac(1, 2), surd(2, -1, 4), frac(5, 8), frac(26, 25), frac(1, 1)];
    let low = [
        vec![],
        vec![surd(1, -1, 8)],
        vec![surd(5, -7, 64), surd(7, 7, 32)],
        vec![surd(-13796, -54539, 125000), surd(506605, 132109, 437500), surd(-97 * 166, 376 * 166, 109375)],
        vec![
            surd(1181, -987, 13782),
            surd(-267 * 47, 1783 * 47, 273343),
            surd(22922 * 16, -3525 * 16, 571953),
            surd(-97 * 15625, -376 * 15625, 90749876),
        ],
    ];
    let a = rows(&c, &low, &frac(1, 4));
    let d = vec![less(
        &a[5],
        vec![
            frac(-480923228411, 4982971448372),
            frac(6709447293961, 12833189095359),
            frac(3513175791894, 6748737351361),
            frac(-498863281070, 6042575550617),
            frac(2077005547802, 8945017530137),
        ],
    )];
    Exact { order: 4, estimate_order: 4, c, a, d, dense: vec![] }
}

/// Kennedy and Carpenter, Table 25.
pub fn esdirk54() -> Exact {
    let f = frac;
    let c = vec![f(0, 1), f(46, 125), f(1518047795759, 14084074382095), f(13, 25), f(5906118540659, 9042400211275), f(26, 25), f(1, 1)];
    let low = [
        vec![],
        vec![f(-121529886477, 3189120653983)],
        vec![f(186345625210, 8596203768457), f(3681435451073, 12579882114497)],
        vec![f(-9898129553915, 11630542248213), f(19565727496993, 11159348038501), f(2073446517052, 4961027473423)],
        vec![
            f(-39752543191591, 7894275939720),
            f(52228808998390, 5821762529307),
            f(2756378382725, 8748785577174),
            f(17322065038796, 10556643942083),
        ],
        vec![
            f(-1319096626979, 17356965168099),
            f(4356877330928, 10268933656267),
            f(922991294344, 3350617878647),
            f(4729382008034, 14755765856909),
            f(-308199069217, 5897303561678),
        ],
    ];
    let a = rows(&c, &low, &f(23, 125));
    let d = vec![less(
        &a[6],
        vec![
            f(-12068858301481, 111697653055985),
            f(30204157393951, 62440428688139),
            f(26156819792768, 110856972047457),
            f(33531609809941, 89326307438822),
            f(-18686091006953, 578397443530870),
            f(10582397456777, 69011126173064),
        ],
    )];
    Exact { order: 5, estimate_order: 5, c, a, d, dense: vec![] }
}

/// The doubles of a program, exactly. None: one is not finite.
pub fn of_doubles(order: usize, estimate_order: usize, c: &[f64], a: &[Vec<f64>], d: &[Vec<f64>], dense: &[Vec<f64>]) -> Option<Exact> {
    let v = |x: &[f64]| x.iter().map(|x| Num::from_double(*x)).collect::<Option<Vec<Num>>>();
    let m = |x: &[Vec<f64>]| x.iter().map(|r| v(r)).collect::<Option<Vec<Vec<Num>>>>();
    Some(Exact { order, estimate_order, c: v(c)?, a: m(a)?, d: m(d)?, dense: m(dense)? })
}

/// Largest |x - y| over c, A and the first sets d of both is at most 10^-digits.
pub fn close(x: &Exact, y: &Exact, digits: u32) -> bool {
    let near = |a: &[Num], b: &[Num]| a.len() == b.len() && a.iter().zip(b).all(|(a, b)| a.minus(b).below(digits));
    near(&x.c, &y.c) && x.a.len() == y.a.len() && x.a.iter().zip(&y.a).all(|(a, b)| near(a, b)) && near(&x.d[0], &y.d[0])
}
