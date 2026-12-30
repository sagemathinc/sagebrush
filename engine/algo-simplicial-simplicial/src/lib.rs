//! Finite simplicial complexes and their homology over Z and Z/p.
//! Definitions, conventions, limits and proofs: SPEC.md.

mod collapse;
mod complex;
mod homology;
mod modp;
mod nat;
mod ops;
mod reduce;
mod smith;

pub use collapse::Collapse;
pub use complex::{Complex, SparseMatrix};
pub use homology::{Coeff, Group, Homology};
pub use modp::is_prime;
pub use nat::Nat;

use std::cmp::Ordering;

/// Why an operation gave no answer.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    /// This vertex occurs twice in one simplex.
    RepeatedVertex(u32),
    /// Z/p was asked for with a p that is not prime.
    NotPrime(u64),
    /// A vertex that had to be new, or on one side only, is not.
    VertexClash(u32),
    /// `relabel` got no label, or two, for this vertex.
    MissingLabel(u32),
    /// `relabel` got this label for two vertices.
    NotInjective(u32),
    TooManyFaces { limit: u64 },
    MemoryLimit { limit: u64 },
    /// A count does not fit the 32-bit indices used here.
    TooLarge,
    /// The allocator refused.
    OutOfMemory,
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::RepeatedVertex(v) => write!(f, "vertex {v} occurs twice in one simplex"),
            Error::NotPrime(p) => write!(f, "{p} is not prime"),
            Error::VertexClash(v) => write!(f, "vertex {v} is already used"),
            Error::MissingLabel(v) => write!(f, "vertex {v} needs exactly one new label"),
            Error::NotInjective(v) => write!(f, "the label {v} is given to two vertices"),
            Error::TooManyFaces { limit } => write!(f, "more than {limit} faces"),
            Error::MemoryLimit { limit } => write!(f, "more than {limit} words of memory needed"),
            Error::TooLarge => write!(f, "a count exceeds 2^32 - 1"),
            Error::OutOfMemory => write!(f, "out of memory"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}

impl std::error::Error for Error {}

pub type Result<T> = std::result::Result<T, Error>;

/// Bounds the caller sets.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Limits {
    /// Nonempty faces of a complex whose faces are listed; facets of a result.
    pub max_faces: u64,
    /// Working memory and result, in 8-byte words.
    pub max_words: u64,
}

impl Default for Limits {
    fn default() -> Self {
        Limits { max_faces: 5_000_000, max_words: 1 << 27 }
    }
}

/// Elementary steps between two calls of the cancel callback.
const POLL: u64 = 1 << 16;

/// The limits, the memory account and the cancel callback of a call.
/// It can be used for several calls: each starts its account from zero.
pub struct Ctx<'a> {
    limits: Limits,
    used: u64,
    peak: u64,
    work: u64,
    longest: u64,
    cancel: &'a mut dyn FnMut() -> bool,
}

impl<'a> Ctx<'a> {
    /// `cancel` returns true to stop the computation.
    pub fn new(limits: Limits, cancel: &'a mut dyn FnMut() -> bool) -> Self {
        Ctx { limits, used: 0, peak: 0, work: 0, longest: 0, cancel }
    }

    /// The largest number of words charged at one time since `new`.
    pub fn peak_words(&self) -> u64 {
        self.peak
    }

    /// The most elementary steps counted between two calls of the cancel
    /// callback since `new`.
    pub fn longest_gap(&self) -> u64 {
        self.longest.max(self.work)
    }

    /// Start of a public call.
    fn start(&mut self) -> Result<()> {
        self.used = 0;
        self.poll()
    }

    fn poll(&mut self) -> Result<()> {
        self.longest = self.longest.max(self.work);
        self.work = 0;
        if (self.cancel)() {
            Err(Error::Cancelled)
        } else {
            Ok(())
        }
    }

    /// Counts `n` elementary steps.
    #[inline]
    fn tick(&mut self, n: usize) -> Result<()> {
        self.work = self.work.saturating_add(n as u64);
        if self.work >= POLL {
            self.poll()
        } else {
            Ok(())
        }
    }

    fn charge(&mut self, words: u64) -> Result<()> {
        let limit = self.limits.max_words;
        let new = self.used.checked_add(words).filter(|&n| n <= limit);
        self.used = new.ok_or(Error::MemoryLimit { limit })?;
        self.peak = self.peak.max(self.used);
        Ok(())
    }

    fn release(&mut self, words: u64) {
        self.used = self.used.saturating_sub(words);
    }

    /// Releases everything charged since `mark = self.used`.
    fn reset(&mut self, mark: u64) {
        self.used = self.used.min(mark);
    }

    fn check_faces(&self, n: u64) -> Result<()> {
        let limit = self.limits.max_faces;
        if n > limit {
            Err(Error::TooManyFaces { limit })
        } else {
            Ok(())
        }
    }

    /// An empty vector with room for exactly n elements, charged.
    fn vec<T>(&mut self, n: usize) -> Result<Vec<T>> {
        self.charge(words_of::<T>(n))?;
        bare_vec(n)
    }

    /// n copies of x, charged.
    fn filled<T: Clone>(&mut self, n: usize, x: T) -> Result<Vec<T>> {
        let mut v: Vec<T> = self.vec(n)?;
        while v.len() < n {
            let part = (n - v.len()).min(1 << 14);
            v.resize(v.len() + part, x.clone());
            self.tick(part)?;
        }
        Ok(v)
    }

    /// Appends x, charging any growth.
    fn push<T>(&mut self, v: &mut Vec<T>, x: T) -> Result<()> {
        if v.len() == v.capacity() {
            let extra = v.capacity().max(4);
            // (while it is moved, the old block and the new one both exist)
            let (old, new) = (words_of::<T>(v.capacity()), words_of::<T>(v.capacity().saturating_add(extra)));
            self.charge(new)?;
            v.try_reserve_exact(extra).map_err(|_| Error::OutOfMemory)?;
            self.release(old);
        }
        v.push(x);
        Ok(())
    }

    /// Appends the items, `cost` steps each; the room is there already.
    fn fill<T>(&mut self, v: &mut Vec<T>, cost: usize, items: impl IntoIterator<Item = T>) -> Result<()> {
        for x in items {
            v.push(x);
            self.tick(cost)?;
        }
        Ok(())
    }

    /// Drops an item that is the same as the one before; `cost` steps each.
    fn dedup<T: Copy>(&mut self, v: &mut Vec<T>, cost: usize, same: impl Fn(&T, &T) -> bool) -> Result<()> {
        let mut kept = 0;
        for i in 0..v.len() {
            if kept == 0 || !same(&v[kept - 1], &v[i]) {
                v[kept] = v[i];
                kept += 1;
            }
            self.tick(cost)?;
        }
        v.truncate(kept);
        Ok(())
    }

    /// Lexicographic order, a step for each vertex compared.
    fn compare(&mut self, a: &[u32], b: &[u32]) -> Result<Ordering> {
        let n = a.len().min(b.len());
        for (x, y) in a[..n].chunks(1 << 10).zip(b[..n].chunks(1 << 10)) {
            self.tick(x.len())?;
            if x != y {
                return Ok(x.cmp(y));
            }
        }
        Ok(a.len().cmp(&b.len()))
    }

    /// Whether a is a subset of b, both increasing.
    fn subset(&mut self, a: &[u32], b: &[u32]) -> Result<bool> {
        if a.len() > b.len() {
            return Ok(false);
        }
        let mut rest = b.iter();
        for x in a {
            loop {
                self.tick(1)?;
                match rest.next() {
                    Some(y) if y < x => {}
                    Some(y) if y == x => break,
                    _ => return Ok(false),
                }
            }
        }
        Ok(true)
    }

    /// Sorts by a comparison of `cost` steps.
    fn sort_by<T: Copy>(&mut self, v: &mut Vec<T>, cost: usize, cmp: impl Fn(&T, &T) -> Ordering) -> Result<()> {
        // (a run takes about 11 * 2^11 steps in one go)
        let run = ((1 << 11) / cost.max(1)).max(2);
        for part in v.chunks_mut(run) {
            part.sort_unstable_by(&cmp);
            self.tick(16 * part.len() * cost)?;
        }
        self.merge_sort(v, run, &mut |ctx, a, b| {
            ctx.tick(cost)?;
            Ok(cmp(a, b))
        })
    }

    /// Merges sorted runs of this length; the comparison does its own polling.
    fn merge_sort<T: Copy>(&mut self, v: &mut Vec<T>, run: usize, cmp: &mut dyn FnMut(&mut Ctx, &T, &T) -> Result<Ordering>) -> Result<()> {
        let n = v.len();
        if n <= run {
            return Ok(());
        }
        let mark = self.used;
        let mut buf: Vec<T> = self.vec(n)?;
        let mut width = run;
        while width < n {
            buf.clear();
            let mut lo = 0;
            while lo < n {
                let mid = lo.saturating_add(width).min(n);
                let hi = mid.saturating_add(width).min(n);
                let (mut i, mut j) = (lo, mid);
                while i < mid || j < hi {
                    let left = j == hi || (i < mid && cmp(self, &v[i], &v[j])? != Ordering::Greater);
                    let k = if left { &mut i } else { &mut j };
                    buf.push(v[*k]);
                    *k += 1;
                    self.tick(1)?;
                }
                lo = hi;
            }
            std::mem::swap(v, &mut buf);
            width = width.saturating_mul(2);
        }
        drop(buf);
        self.reset(mark);
        Ok(())
    }
}

/// The words charged for a vector of n elements: its content, and four for
/// its header and the allocator's.
fn words_of<T>(n: usize) -> u64 {
    (n as u64).saturating_mul(std::mem::size_of::<T>() as u64).div_ceil(8).saturating_add(4)
}

fn bare_vec<T>(n: usize) -> Result<Vec<T>> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| Error::OutOfMemory)?;
    Ok(v)
}

/// A count as a 32-bit index.
fn index(n: usize) -> Result<u32> {
    u32::try_from(n).map_err(|_| Error::TooLarge)
}
