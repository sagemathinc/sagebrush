//! Gauss-Legendre quadrature: nodes x_1 < ... < x_n (the zeros of the Legendre polynomial P_n) and weights
//! w_k = 2/((1 - x_k^2) P_n'(x_k)^2), each in constant time, for 1 <= n < 2^52. See SPEC.md.

mod angle;
// (dd.rs, a shared file, asks for a feature "std", which this crate doesn't have)
#[allow(dead_code, unexpected_cfgs, clippy::all)]
mod dd;
#[allow(clippy::excessive_precision, clippy::unreadable_literal)]
mod tables;

use angle::{Fixed, Half, SWITCH};

/// The largest n: up to here n + 1/2 and 4k - 1 are exact in f64.
pub const MAX_N: u64 = (1 << 52) - 1;
/// For n > 100 `stop` is asked before the first node and then every so many nodes; for n <= 100 before each node.
pub const BLOCK: u64 = 4096;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// n = 0
    Zero,
    /// n > MAX_N
    TooMany,
    /// not 1 <= first <= last <= n
    Range,
    /// the slices given to `fill` have different lengths
    Length,
    /// the answer needs this many bytes, more than the limit or more than the machine gives
    Memory(u64),
    /// `stop` said so
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Zero => write!(f, "a rule needs at least one node"),
            Error::TooMany => write!(f, "more than {MAX_N} nodes"),
            Error::Range => write!(f, "bad range of nodes"),
            Error::Length => write!(f, "slices of different lengths"),
            Error::Memory(b) => write!(f, "{b} bytes needed"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}
impl std::error::Error for Error {}

/// One node.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Node {
    pub x: f64,
    pub weight: f64,
    /// t in (0, pi) with x = -cos t
    pub angle: f64,
    /// 1 - |x|, with its own small relative error
    pub gap: f64,
}

/// Nodes first, first + 1, ... of a rule; `angles` and `gaps` are empty if they weren't asked for.
#[derive(Clone, Debug, PartialEq)]
pub struct Table {
    pub first: u64,
    pub nodes: Vec<f64>,
    pub weights: Vec<f64>,
    pub angles: Vec<f64>,
    pub gaps: Vec<f64>,
}

/// The rule with n nodes; nothing is stored but a few numbers.
#[derive(Clone, Copy, Debug)]
pub struct Rule {
    n: u64,
    fixed: Fixed,
}

impl Rule {
    pub fn new(n: u64) -> Result<Rule, Error> {
        match n {
            0 => Err(Error::Zero),
            1..=MAX_N => Ok(Rule { n, fixed: Fixed::new(n) }),
            _ => Err(Error::TooMany),
        }
    }

    pub fn n(&self) -> u64 {
        self.n
    }

    /// Node k, 1 <= k <= n.
    pub fn node(&self, k: u64) -> Result<Node, Error> {
        self.count(k, k)?;
        Ok(self.at(k))
    }

    /// The number of nodes from first to last.
    fn count(&self, first: u64, last: u64) -> Result<u64, Error> {
        if first == 0 || first > last || last > self.n {
            return Err(Error::Range);
        }
        Ok(last - first + 1)
    }

    /// 1 <= k <= n.
    fn at(&self, k: u64) -> Node {
        let other = self.n + 1 - k;
        let Half { t, cos, gap, w } = self.fixed.half(k.min(other));
        match k.cmp(&other) {
            std::cmp::Ordering::Less => Node { x: -cos, weight: w, angle: t.hi, gap },
            std::cmp::Ordering::Equal => Node { x: 0.0, weight: w, angle: t.hi, gap: 1.0 },
            std::cmp::Ordering::Greater => Node { x: cos, weight: w, angle: angle::opposite(t), gap },
        }
    }

    /// Whether `stop` is to be asked before node number i (from 0) of a range.
    fn asks(&self, i: u64) -> bool {
        self.n < SWITCH || i % BLOCK == 0
    }

    /// Calls f(k, node) for k = first, ..., last. No memory is allocated.
    pub fn for_each(&self, first: u64, last: u64, stop: &mut dyn FnMut() -> bool, f: &mut dyn FnMut(u64, Node)) -> Result<(), Error> {
        for i in 0..self.count(first, last)? {
            if self.asks(i) && stop() {
                return Err(Error::Cancelled);
            }
            f(first + i, self.at(first + i));
        }
        Ok(())
    }

    /// Nodes first, first + 1, ... into `nodes` and their weights into `weights`, two slices of the same length.
    /// After `Cancelled` the slices are partly filled. Empty slices are fine, for first = n + 1 too.
    pub fn fill(&self, first: u64, nodes: &mut [f64], weights: &mut [f64], stop: &mut dyn FnMut() -> bool) -> Result<(), Error> {
        if nodes.len() != weights.len() {
            return Err(Error::Length);
        }
        let len = u64::try_from(nodes.len()).unwrap_or(u64::MAX);
        if first == 0 || first > self.n + 1 || len > self.n + 1 - first {
            return Err(Error::Range);
        }
        for ((k, x), w) in (first..).zip(nodes).zip(weights) {
            if self.asks(k - first) && stop() {
                return Err(Error::Cancelled);
            }
            let node = self.at(k);
            (*x, *w) = (node.x, node.weight);
        }
        Ok(())
    }

    /// Nodes first to last as vectors: 16 bytes per node, or 32 with `ends` (angles and gaps too). `limit` is the largest
    /// number of bytes allowed for them. Without `ends`, a node whose mirror image is in the range already is copied, not computed.
    pub fn table(&self, first: u64, last: u64, ends: bool, limit: u64, stop: &mut dyn FnMut() -> bool) -> Result<Table, Error> {
        let count = self.count(first, last)?;
        let bytes = count * if ends { 32 } else { 16 };
        let too_much = Error::Memory(bytes);
        if bytes > limit {
            return Err(too_much);
        }
        let len = usize::try_from(count).map_err(|_| too_much)?;
        let room = |len: usize| {
            let mut v = Vec::new();
            v.try_reserve_exact(len).map_err(|_| too_much).map(|()| v)
        };
        let more = if ends { len } else { 0 };
        let mut t = Table { first, nodes: room(len)?, weights: room(len)?, angles: room(more)?, gaps: room(more)? };
        for i in 0..count {
            if self.asks(i) && stop() {
                return Err(Error::Cancelled);
            }
            let k = first + i;
            // the mirror image, if it is there already (with `ends` not: the angle isn't kept with all its digits)
            let seen = if ends { None } else { (self.n + 1 - k).checked_sub(first) };
            let seen = seen.and_then(|i| usize::try_from(i).ok()).and_then(|i| t.nodes.get(i).zip(t.weights.get(i)));
            if let Some((&x, &w)) = seen {
                t.nodes.push(-x);
                t.weights.push(w);
                continue;
            }
            let node = self.at(k);
            t.nodes.push(node.x);
            t.weights.push(node.weight);
            if ends {
                t.angles.push(node.angle);
                t.gaps.push(node.gap);
            }
        }
        Ok(t)
    }
}

/// The whole rule: n nodes in increasing order and their weights.
pub fn rule(n: u64, limit: u64, stop: &mut dyn FnMut() -> bool) -> Result<Table, Error> {
    Rule::new(n)?.table(1, n, false, limit, stop)
}
