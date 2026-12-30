//! The search itself: preorder over the tree of SPEC.md section 3, with an
//! explicit path, so that it can stop before any node and start there again.

use crate::links::Links;
use crate::replay::Fewest;
use crate::{room, touched, Count, Error, Gate, Problem};

/// Which of the two searches a cursor belongs to (their trees differ).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Solutions,
    Count,
}

/// A place in a search: the options chosen on the way from the root to the
/// next node to visit. The fields are open so that a caller can store them;
/// they are checked, not trusted, when a cursor comes back.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Cursor {
    pub kind: Kind,
    /// a hash of the problem
    pub problem: u64,
    pub path: Vec<u32>,
}

/// Where a page of solutions ends at the latest.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PageLimits {
    pub solutions: u64,
    /// nodes of the search tree visited in this call
    pub nodes: u64,
    /// 32-bit words of solutions: the length plus one for each
    pub words: u64,
}

impl Default for PageLimits {
    /// 1000 solutions, 2^24 nodes, 2^22 words.
    fn default() -> Self {
        PageLimits { solutions: 1000, nodes: 1 << 24, words: 1 << 22 }
    }
}

impl PageLimits {
    /// The ends of the solutions in a page are 32-bit numbers.
    pub(crate) fn max_words(&self) -> u64 {
        self.words.min(u64::from(u32::MAX))
    }
}

/// Why a page ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stop {
    /// the search is complete: there is no next cursor
    Done,
    Solutions,
    Nodes,
    /// the next solution does not fit into the words left
    Words,
}

/// Solutions, each an ascending list of option numbers.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Solutions {
    data: Vec<u32>,
    end: Vec<u32>,
}

impl Solutions {
    pub fn len(&self) -> usize {
        self.end.len()
    }

    pub fn is_empty(&self) -> bool {
        self.end.is_empty()
    }

    pub fn get(&self, i: usize) -> Option<&[u32]> {
        let end = *self.end.get(i)? as usize;
        let start = if i == 0 { 0 } else { self.end[i - 1] as usize };
        Some(&self.data[start..end])
    }

    pub fn iter(&self) -> impl Iterator<Item = &[u32]> {
        (0..self.len()).filter_map(|i| self.get(i))
    }

    fn words(&self) -> u64 {
        self.data.len() as u64 + self.end.len() as u64
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SolutionPage {
    pub solutions: Solutions,
    /// nodes visited in this call
    pub nodes: u64,
    pub stop: Stop,
    /// where to go on; None exactly when `stop` is `Done`
    pub next: Option<Cursor>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CountPage {
    /// solutions at the nodes visited in this call
    pub count: Count,
    pub nodes: u64,
    /// where to go on; None when the search is complete
    pub next: Option<Cursor>,
}

struct Search<'p> {
    problem: &'p Problem,
    kind: Kind,
    links: Links<'p>,
    /// the node of the chosen option in the item branched on, for each level
    path: Vec<usize>,
}

impl<'p> Search<'p> {
    /// At the root, or at the node a cursor names, after checking each step.
    fn new(problem: &'p Problem, kind: Kind, from: Option<&Cursor>, gate: &mut Gate) -> Result<Self, Error> {
        if let Some(c) = from {
            if c.kind != kind {
                return Err(Error::CursorKind);
            }
            if c.problem != problem.mark {
                return Err(Error::CursorProblem);
            }
        }
        let links = Links::new(problem, kind == Kind::Count, gate)?;
        let mut s = Search { problem, kind, links, path: room(problem.primary.min(problem.options()))? };
        let steps = from.map_or(&[][..], |c| &c.path);
        if steps.is_empty() {
            return Ok(s);
        }
        let mut fewest = Fewest::new(&s.links, problem.primary, gate)?;
        for (level, &o) in steps.iter().enumerate() {
            let bad = Error::CursorStep { level };
            let Some(h) = fewest.choose() else {
                return Err(bad);
            };
            let mut x = s.links.down(h);
            while x != h && s.links.option(x) != o {
                touched();
                x = s.links.down(x);
                gate.spend(1)?;
            }
            if x == h {
                return Err(bad);
            }
            s.links.cover(h, gate)?;
            s.links.take(x, gate)?;
            fewest.follow(&s.links, x, gate)?;
            s.path.push(x);
        }
        Ok(s)
    }

    /// Goes to the first child of the current node, which branches on h.
    /// False, with nothing changed, if there is none.
    fn descend(&mut self, h: usize, gate: &mut Gate) -> Result<bool, Error> {
        let x = self.links.down(h);
        if x == h {
            return Ok(false);
        }
        self.links.cover(h, gate)?;
        self.links.take(x, gate)?;
        self.path.push(x);
        Ok(true)
    }

    /// Goes to the next node in preorder that is not below the current one.
    /// False if there is none.
    fn advance(&mut self, gate: &mut Gate) -> Result<bool, Error> {
        while let Some(x) = self.path.pop() {
            self.links.untake(x, gate)?;
            let (h, y) = (self.links.header(x), self.links.down(x));
            if y != h {
                self.links.take(y, gate)?;
                self.path.push(y);
                return Ok(true);
            }
            self.links.uncover(h, gate)?;
        }
        Ok(false)
    }

    fn cursor(&self) -> Result<Cursor, Error> {
        let mut path = room(self.path.len())?;
        path.extend(self.path.iter().map(|&x| self.links.option(x)));
        Ok(Cursor { kind: self.kind, problem: self.problem.mark, path })
    }
}

impl Problem {
    /// The next page of solutions, from the start (`None`) or from the
    /// cursor of an earlier page.
    pub fn solutions(&self, from: Option<&Cursor>, limits: &PageLimits, cancel: &mut dyn FnMut() -> bool) -> Result<SolutionPage, Error> {
        self.list(from, limits, true, cancel)
    }

    /// As `solutions`, but each solution has its options in the order in which the search chose them (the path of
    /// SPEC.md section 3) instead of ascending.
    pub fn solutions_as_found(&self, from: Option<&Cursor>, limits: &PageLimits, cancel: &mut dyn FnMut() -> bool) -> Result<SolutionPage, Error> {
        self.list(from, limits, false, cancel)
    }

    fn list(&self, from: Option<&Cursor>, limits: &PageLimits, ascending: bool, cancel: &mut dyn FnMut() -> bool) -> Result<SolutionPage, Error> {
        let gate = &mut Gate::new(cancel)?;
        let mut search = Search::new(self, Kind::Solutions, from, gate)?;
        let max_words = limits.max_words();
        let (mut found, mut nodes) = (Solutions::default(), 0u64);
        let stop = loop {
            if found.len() as u64 >= limits.solutions {
                break Stop::Solutions;
            }
            if nodes >= limits.nodes {
                break Stop::Nodes;
            }
            let more = match search.links.choose(gate)? {
                Some(h) => {
                    nodes += 1;
                    search.descend(h, gate)? || search.advance(gate)?
                }
                None => {
                    let len = search.path.len();
                    if found.words() + len as u64 + 1 > max_words {
                        break Stop::Words;
                    }
                    nodes += 1;
                    gate.spend(len as u64)?;
                    found.data.try_reserve(len).map_err(|_| Error::Allocation)?;
                    found.end.try_reserve(1).map_err(|_| Error::Allocation)?;
                    let start = found.data.len();
                    found.data.extend(search.path.iter().map(|&x| search.links.option(x)));
                    if ascending {
                        found.data[start..].sort_unstable();
                    }
                    found.end.push(found.data.len() as u32);
                    search.advance(gate)?
                }
            };
            if !more {
                return Ok(SolutionPage { solutions: found, nodes, stop: Stop::Done, next: None });
            }
        };
        Ok(SolutionPage { solutions: found, nodes, stop, next: Some(search.cursor()?) })
    }

    /// Counts solutions without listing them, visiting at most `max_nodes`
    /// nodes. The total is the sum of the pages' counts. Equal options are
    /// searched once and counted by multiplication.
    pub fn count(&self, from: Option<&Cursor>, max_nodes: u64, cancel: &mut dyn FnMut() -> bool) -> Result<CountPage, Error> {
        let gate = &mut Gate::new(cancel)?;
        let mut search = Search::new(self, Kind::Count, from, gate)?;
        // a count is at most 2^(32 primary)
        let limbs = self.primary / 2 + 3;
        let (mut total, mut product) = (Count::with_room(limbs)?, Count::with_room(limbs)?);
        let (mut small, mut nodes) = (0u128, 0u64);
        let mut more = true;
        while more && nodes < max_nodes {
            nodes += 1;
            more = match search.links.choose(gate)? {
                Some(h) => search.descend(h, gate)? || search.advance(gate)?,
                None => {
                    let ways = if self.distinct { Some(1) } else { self.ways(&search, &mut product, gate)? };
                    match ways.and_then(|w| small.checked_add(u128::from(w))) {
                        Some(s) => small = s,
                        None => {
                            // `small` is full, or `product` holds a large number
                            total.add_u128(small);
                            small = 0;
                            match ways {
                                Some(w) => small = u128::from(w),
                                None => total.add_limbs(product.limbs()),
                            }
                        }
                    }
                    search.advance(gate)?
                }
            };
        }
        total.add_u128(small);
        let next = if more { Some(search.cursor()?) } else { None };
        Ok(CountPage { count: total, nodes, next })
    }

    /// The number of solutions that the current one stands for: the product
    /// of the sizes of its options' classes. None if it is 2^64 or more; then
    /// `product` holds it.
    fn ways(&self, search: &Search, product: &mut Count, gate: &mut Gate) -> Result<Option<u64>, Error> {
        let (mut part, mut large) = (1u64, false);
        for &x in &search.path {
            gate.spend(1)?;
            touched();
            let c = u64::from(self.copies[search.links.option(x) as usize]);
            part = match part.checked_mul(c) {
                Some(p) => p,
                None => {
                    if !large {
                        product.set_one();
                        large = true;
                    }
                    gate.spend(product.limbs().len() as u64)?;
                    product.mul_small(part);
                    c
                }
            };
        }
        if large {
            product.mul_small(part);
            return Ok(None);
        }
        Ok(Some(part))
    }
}
