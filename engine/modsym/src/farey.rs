//! Weight two for Gamma0(N), trivial coefficients. Pollack and Stevens,
//! Section 2: glue triangles along a tree, then read paths on its boundary.
//! We store the dual tree by its internal sides, never a matrix of relations.
//!
//! A dart i is an oriented side g{0,infinity}. The positive circuit is
//! i, tau^2 i, tau i (right actions). Crossing a side applies sigma.
//! A tau singleton contributes just the third of a triangle at that side.
//! Its symbol and the sigma singletons vanish over Q.
use crate::{
    exact, general, linalg,
    p1::{gcd, P1List},
};
use crate::hecke_q::Admit;
mod sage;
use sagebrush_interrupt::check;
use std::collections::VecDeque;

#[derive(Debug)]
pub enum Error {
    Invalid(String),
    /// The caller's admission refused the bytes (the bindings reserve them
    /// in the ledger; a refusal is their typed memory error).
    Refused(String),
    Arithmetic,
    Invariant(&'static str),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Invalid(s) => f.write_str(s),
            Self::Refused(s) => f.write_str(s),
            Self::Arithmetic => f.write_str("Farey integer or address range exceeded"),
            Self::Invariant(s) => write!(f, "Farey presentation failed: {s}"),
        }
    }
}
impl std::error::Error for Error {}

#[derive(Debug, Copy, Clone)]
pub struct Space {
    pub dim: usize,
    /// Pairs before taking a sign, including infinity when present.
    pub gens: usize,
    /// gens - 1 (at level one even the infinity symbol vanishes).
    pub t: i64,
    pub s: usize,
    pub r: usize,
}

/// Coordinates in P1List order. Row i is m times the sum of the
/// (basis index, coefficient) terms in [start,end), paths[i]=(start,end,m).
/// Repeated indices add. Each basis entry is itself a P1List index.
pub struct Coordinates {
    pub space: Space,
    pub basis: Vec<usize>,
    pub paths: Vec<(usize, usize, i64)>,
    pub terms: Vec<(usize, i64)>,
    p1: P1List,
}

impl Coordinates {
    pub fn symbol(&self, i: usize) -> (u64, u64) {
        self.p1.get(i)
    }

    fn add(&self, i: usize, row: &mut [i64]) {
        let (a, b, m) = self.paths[i];
        for (k, &(j, x)) in self.terms[a..b].iter().enumerate() {
            if k & 4095 == 0 {
                check();
            }
            row[j] += m * x;
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
struct Lift(i64, i64, i64, i64);
const ID: Lift = Lift(1, 0, 0, 1);

impl Lift {
    fn sigma(self) -> Self {
        let Self(a, b, c, d) = self;
        Self(b, -a, d, -c)
    }

    fn tau(self) -> Result<Self, Error> {
        let Self(a, b, c, d) = self;
        // Keep both signs representable, even at the boundary of i64.
        let neg_sum = |x: i64, y: i64| {
            let s = x.checked_add(y).ok_or(Error::Arithmetic)?;
            s.checked_neg().ok_or(Error::Arithmetic)
        };
        Ok(Self(b, neg_sum(a, b)?, d, neg_sum(c, d)?))
    }

    // gamma = opposite * sigma * self^{-1}; verify both oriented
    // endpoints, since membership alone misses translations.
    fn pairing(self, opposite: Self, n: u64) -> Result<[i128; 4], Error> {
        let Self(a, b, c, d) = self;
        let [a, b, c, d] = [a, b, c, d].map(i128::from);
        let Self(e, f, g, h) = opposite.sigma();
        let [e, f, g, h] = [e, f, g, h].map(i128::from);
        let gamma = [e * d - f * c, f * a - e * b, g * d - h * c, h * a - g * b];
        let [x, y, z, w] = gamma;
        let dot = |x: i128, y: i128, a: i128, b: i128| x.checked_mul(a)?.checked_add(y.checked_mul(b)?);
        if z % n as i128 != 0
            || dot(x, y, a, c) != Some(e)
            || dot(x, y, b, d) != Some(f)
            || dot(z, w, a, c) != Some(g)
            || dot(z, w, b, d) != Some(h)
        {
            return Err(Error::Invariant("side pairing"));
        }
        Ok(gamma)
    }

    fn follows(self, prev: Self) -> bool {
        (self.1, self.3) == (prev.0, prev.2) || (self.1, self.3) == (-prev.0, -prev.2)
    }
}

struct Graph {
    sigma: Vec<usize>,
    tau: Vec<usize>,
    // Reflection preserving R: J = eta sigma, swapping the bottom row.
    mirror: Vec<usize>,
}

impl Graph {
    fn new(p1: &P1List) -> Self {
        let mut g = Self {
            sigma: vec![],
            tau: vec![],
            mirror: vec![],
        };
        for i in 0..p1.len() {
            check();
            let (c, d) = p1.get(i);
            let (c, d) = (c as i64, d as i64);
            g.sigma.push(p1.index(d, -c));
            g.tau.push(p1.index(d, -c - d));
            g.mirror.push(p1.index(d, c));
        }
        g
    }

    fn circuit(&self, i: usize) -> [usize; 3] {
        [i, self.tau[self.tau[i]], self.tau[i]]
    }
    fn fixed(&self, i: usize) -> bool {
        self.circuit(i).contains(&self.mirror[i])
    }

    // Folding the full graph implements the sign quotient directly:
    // identify J-related darts with factor -sign. The two triangle
    // equations in a reflected pair then agree up to the same factor.
    // Taking cuts in this smaller graph avoids even a dense sign solve.
    // Breadth first keeps the lifts small. In a signed quotient choose one
    // of each pair of reflected triangles. At a fixed triangle the swapped
    // sides cancel for +, so all such triangles are roots of a forest.
    // For - the equation is 2x + y = 0, y the fixed side. Include every
    // such y in the tree first (they form a matching), so no division by
    // two is needed. A sigma singleton is already zero.
    fn tree(&self, sign: i32) -> Result<Tree, Error> {
        let len = self.tau.len();
        let mut tree = Tree {
            roots: vec![],
            internal: vec![false; len],
            lift: vec![ID; len],
        };
        let mut seen = vec![false; len];
        let mut queue = VecDeque::from([(0, true)]);
        if sign == 1 {
            for i in 1..len {
                check();
                if self.mirror[i] == i {
                    queue.push_back((i, true));
                }
            }
        }
        while let Some((i, root)) = queue.pop_front() {
            check();
            if seen[i] || self.tau[i] == i {
                continue;
            }
            let mut m = ID;
            if root {
                tree.roots.push(i);
            } else {
                let j = self.sigma[i];
                tree.internal[i] = true;
                tree.internal[j] = true;
                if sign == 0 {
                    m = tree.lift[j].sigma();
                }
            }
            for k in [i, self.tau[i], self.tau[self.tau[i]]] {
                seen[k] = true;
                if sign != 0 {
                    seen[self.mirror[k]] = true;
                }
                tree.lift[k] = m;
                m = m.tau()?;
            }
            for k in self.circuit(i) {
                if !self.selected(k, sign) {
                    continue;
                }
                let j = self.sigma[k];
                if !seen[j] {
                    if sign == -1 && self.mirror[k] == k {
                        queue.push_front((j, false));
                    } else {
                        queue.push_back((j, false));
                    }
                }
            }
        }
        Ok(tree)
    }

    fn selected(&self, i: usize, sign: i32) -> bool {
        sign == 0 || !self.fixed(i) || i <= self.mirror[i]
    }

    fn zero(&self, i: usize, sign: i32) -> bool {
        let j = self.sigma[i];
        i == j
            || self.tau[i] == i
            || self.tau[j] == j
            || (sign == 1 && self.mirror[i] == i)
            || (sign == -1 && self.mirror[i] == j)
    }

    // Return the path for this dart and its translates. Reversal under
    // sigma contributes -1, so J acts by -sign, not sign.
    fn translates(&self, i: usize, sign: i32) -> [(usize, i64); 4] {
        let j = self.sigma[i];
        [
            (i, 1),
            (j, -1),
            (self.mirror[i], -i64::from(sign)),
            (self.mirror[j], i64::from(sign)),
        ]
    }

    fn read(&self, n: u64, sign: i32) -> Result<Paths, Error> {
        let tree = self.tree(sign)?;
        let len = self.tau.len();
        let mut out = Paths {
            basis: vec![],
            terms: vec![],
            paths: vec![(0, 0, 0); len],
            s: 0,
            r: 0,
        };
        let mut generator = vec![None; len];
        // A dart is either on the boundary, on one side of an
        // internal edge, or the unique dart of an exceptional third.
        let mut visited = vec![false; len];
        let mut boundary = vec![];
        // An exit event remembers the first boundary term below the cut.
        let mut stack = vec![];
        for &root in &tree.roots {
            for k in self.circuit(root).into_iter().rev() {
                if self.selected(k, sign) {
                    stack.push((k, None));
                }
            }
            while let Some((i, start)) = stack.pop() {
                check();
                let j = self.sigma[i];
                if let Some(a) = start {
                    // Sum the child circuits. Opposite internal sides
                    // telescope. At a fixed vertex in the minus space
                    // we used half its circuit (one swapped side), so a
                    // fixed cut must be doubled when read back.
                    let scale = if sign == -1 && self.mirror[i] == i { 2 } else { 1 };
                    for (k, m) in self.translates(i, sign) {
                        if m != 0 {
                            out.paths[k] = (a, out.terms.len(), m * scale);
                        }
                    }
                    continue;
                }
                if sign == 0 {
                    debug_assert!(!visited[i]);
                    visited[i] = true;
                }
                if tree.internal[i] {
                    if sign == 0 {
                        debug_assert!(!visited[j]);
                        visited[j] = true;
                    }
                    stack.push((i, Some(out.terms.len())));
                    for k in [self.tau[j], self.tau[self.tau[j]]] {
                        if sign != 0 && self.mirror[j] == k {
                            continue;
                        }
                        if self.selected(k, sign) {
                            stack.push((k, None));
                        }
                    }
                    continue;
                }
                if sign == 0 {
                    boundary.push(i);
                    if i == j {
                        out.s += 1;
                    }
                    if self.tau[j] == j {
                        debug_assert!(!visited[j]);
                        visited[j] = true;
                        out.r += 1;
                    }
                }
                if self.zero(i, sign) {
                    continue;
                }
                if generator[i].is_none() {
                    let col = out.basis.len();
                    if sign == 0 {
                        tree.lift[i].pairing(tree.lift[j], n)?;
                    }
                    out.basis.push(i);
                    let a = out.terms.len();
                    for (k, m) in self.translates(i, sign) {
                        if m != 0 {
                            generator[k] = Some((col, m));
                            out.paths[k] = (a, a + 1, m);
                        }
                    }
                }
                out.terms
                    .push(generator[i].ok_or(Error::Invariant("missing generator"))?);
            }
        }
        if sign == 0 {
            if n == 1 {
                // Both stabilizers occur on the unique dart.
                out.s = 1;
                out.r = 1;
                visited[0] = true;
            }
            debug_assert!(visited.iter().all(|&x| x));
            let mut sum = vec![0i64; out.basis.len()];
            for (&i, &j) in boundary.iter().zip(boundary.iter().cycle().skip(1)) {
                check();
                if !tree.lift[j].follows(tree.lift[i]) {
                    return Err(Error::Invariant("boundary orientation"));
                }
                let (a, b, m) = out.paths[i];
                for &(col, x) in &out.terms[a..b] {
                    sum[col] += m * x;
                }
            }
            if sum.iter().any(|&x| x != 0) {
                return Err(Error::Invariant("boundary sum"));
            }
        }
        Ok(out)
    }
}

struct Tree {
    roots: Vec<usize>,
    internal: Vec<bool>,
    lift: Vec<Lift>,
}
struct Paths {
    basis: Vec<usize>,
    terms: Vec<(usize, i64)>,
    paths: Vec<(usize, usize, i64)>,
    s: usize,
    r: usize,
}

/// Each function takes the caller's admission (hecke_q::Admit): it admits
/// the op's peak bytes so far before allocating them, and a later
/// admission replaces an earlier one.
pub fn farey_space(n: u64, sign: i32, admit: &mut dyn Admit) -> Result<Space, Error> {
    Ok(farey_coordinates(n, sign, admit)?.space)
}

pub fn farey_coordinates(n: u64, sign: i32, admit: &mut dyn Admit) -> Result<Coordinates, Error> {
    check();
    crate::check_level(n).map_err(Error::Invalid)?;
    if !(-1..=1).contains(&sign) {
        return Err(Error::Invalid("sign must be -1, 0 or 1".into()));
    }
    // P1List stores u32 indices. Reserve before even scanning the level.
    if n > u32::MAX as u64 {
        return Err(Error::Arithmetic);
    }
    admit.admit(n, n * 384).map_err(Error::Refused)?;
    let (index, g, c, _, plus) = exact::level_data(n);
    if index >= u32::MAX as u64 || index * 384 > usize::MAX as u64 {
        return Err(Error::Arithmetic);
    }
    // Per dart: compact P1, three permutations, tree, lifts, queue,
    // DFS stack, generator map, paths and terms including Vec slack.
    admit.admit(index, index * 384).map_err(Error::Refused)?;
    let p1 = P1List::new(n);
    let graph = Graph::new(&p1);
    for i in 0..p1.len() {
        check();
        let j = graph.sigma[i];
        if graph.sigma[j] != i
            || graph.tau[graph.tau[graph.tau[i]]] != i
            || graph.mirror[graph.mirror[i]] != i
            || graph.mirror[j] != graph.sigma[graph.mirror[i]]
        {
            return Err(Error::Invariant("coset permutations"));
        }
    }
    let full = graph.read(n, 0)?;
    let gens = full.basis.len();
    let (s, r) = (full.s, full.r);
    let (nu2, nu3) = exact::elliptic(n, &exact::factor(n));
    let total = 2 * g + c - 1;
    if gens as u64 != total || p1.len() as u64 != index || (s as i64, r as i64) != (nu2, nu3) {
        return Err(Error::Invariant("genus, cusps or elliptic points"));
    }
    let paths = if sign == 0 {
        full
    } else {
        drop(full);
        graph.read(n, sign)?
    };
    let dim = paths.basis.len();
    if dim as u64
        != match sign {
            1 => plus,
            -1 => total - plus,
            _ => total,
        }
    {
        return Err(Error::Invariant("sign quotient dimension"));
    }
    let space = Space {
        dim,
        gens,
        t: gens as i64 - 1,
        s,
        r,
    };
    Ok(Coordinates {
        space,
        basis: paths.basis,
        paths: paths.paths,
        terms: paths.terms,
        p1,
    })
}

/// Integral rows: the images of the generators in farey_coordinates order.
/// Stream Merel matrices, including at bad primes, so their number never
/// enters the allocation. Each coefficient per term has magnitude <= 4.
/// With c>0, p=a(d-c)+(a-b)c, so there are at most sum_{k<p} d(k)^2
/// terms by Cauchy-Schwarz (d counts divisors). This is bounded by
/// p(1+log p)^3 since d(k)^2 <= d_4(k). The other p+1 terms have c=0.
/// For p<2^30 even the partial sums fit exactly in 53 bits.
pub fn farey_hecke(n: u64, sign: i32, p: u64, admit: &mut dyn Admit) -> Result<Vec<Vec<i64>>, Error> {
    linalg::check_hecke_prime(p).map_err(Error::Invalid)?;
    let coords = farey_coordinates(n, sign, admit)?;
    let dim = coords.space.dim;
    let bytes = (dim as u64).saturating_mul(32 + 8 * dim as u64);
    // The coordinates stay live: admit them and the matrix together.
    let index = coords.p1.len() as u64;
    admit.admit(index, index.saturating_mul(384).saturating_add(bytes)).map_err(Error::Refused)?;
    if bytes > usize::MAX as u64 {
        return Err(Error::Arithmetic);
    }
    let mut matrix = Vec::with_capacity(dim);
    for _ in 0..dim {
        check();
        matrix.push(vec![0i64; dim]);
    }
    if dim == 0 {
        return Ok(matrix);
    }
    general::visit_merel(p as i64, |[a, b, c, d]| {
        for (row, &i) in matrix.iter_mut().zip(&coords.basis) {
            check();
            let (u, v) = coords.symbol(i);
            let (u, v) = (u as i64, v as i64);
            let (x, y) = (u * a + v * c, u * b + v * d);
            if n % p == 0 && gcd(gcd(x as u64, y as u64), n) != 1 {
                continue;
            }
            coords.add(coords.p1.index(x, y), row);
        }
    });
    Ok(matrix)
}
