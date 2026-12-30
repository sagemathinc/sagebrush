//! A triangulated sphere: cells of k corners each, a neighbour across every facet; and the one change it knows, a ball of cells
//! replaced by the cone over the ball's boundary (Bowyer and Watson; for hulls "beneath-beyond").

use crate::{grow, Error, Poll};

/// No cell, or the corner at infinity.
pub(crate) const NONE: u32 = u32::MAX;
const NEW: u32 = 1 << 31;

pub(crate) struct Sphere {
    /// corners of a cell
    pub k: usize,
    /// k corners a cell; the cells that `free` lists have no meaning
    pub corners: Vec<u32>,
    /// the cell across the facet opposite to each corner
    pub across: Vec<u32>,
    /// what the last search said: 2 t (in the ball) or 2 t + 1 (not), t its number; 0 for a free cell
    mark: Vec<u32>,
    round: u32,
    free: Vec<u32>,
    /// the ball that is being replaced
    pub ball: Vec<u32>,
    /// the cells that replace it
    pub new: Vec<u32>,
    border: Vec<(u32, u32)>,
    pub most: usize,
}

impl Sphere {
    /// The boundary of the simplex with the corners 0, ..., k, called `names`: k + 1 cells, of which cell i lacks corner i.
    /// All get the orientation of (0, ..., k - 1): two cells with a common facet differ by one corner replaced, and one exchange.
    pub fn new(k: usize, names: &[u32], most: usize) -> Result<Sphere, Error> {
        let mut s = Sphere {
            k,
            corners: Vec::new(),
            across: Vec::new(),
            mark: Vec::new(),
            round: 1,
            free: Vec::new(),
            ball: Vec::new(),
            new: Vec::new(),
            border: Vec::new(),
            most: most.min(NEW as usize - 1),
        };
        // cell k has the corners 0, ..., k - 1 in order; cell i has corner k in the place of i
        for i in 0..=k {
            let c = s.slot()? as usize;
            s.mark[c] = 1;
            for j in 0..k {
                let (corner, other) = if i < k && j == i { (k, k) } else { (j, j) };
                s.corners[c * k + j] = names[corner];
                // the cell across lacks that corner
                s.across[c * k + j] = other as u32;
            }
            if i < k {
                s.corners.swap(c * k, c * k + 1);
                s.across.swap(c * k, c * k + 1);
            }
        }
        Ok(s)
    }
    /// These cells, none of them free.
    pub fn again(k: usize, corners: Vec<u32>, across: Vec<u32>) -> Result<Sphere, Error> {
        let mark = crate::filled(corners.len() / k, 1)?;
        Ok(Sphere { k, corners, across, mark, round: 1, free: Vec::new(), ball: Vec::new(), new: Vec::new(), border: Vec::new(), most: NEW as usize - 1 })
    }
    fn slot(&mut self) -> Result<u32, Error> {
        if let Some(c) = self.free.pop() {
            return Ok(c);
        }
        let c = self.mark.len();
        if c >= self.most {
            return Err(Error::TooManyCells);
        }
        grow(&mut self.corners, self.k, 0)?;
        grow(&mut self.across, self.k, NONE)?;
        grow(&mut self.mark, 1, 0)?;
        Ok(c as u32)
    }
    /// How many places for cells there are.
    pub fn slots(&self) -> usize {
        self.mark.len()
    }
    pub fn alive(&self, c: usize) -> bool {
        self.mark[c] != 0
    }
    #[inline(always)]
    pub fn cell(&self, c: u32) -> &[u32] {
        &self.corners[c as usize * self.k..][..self.k]
    }
    #[inline(always)]
    pub fn around(&self, c: u32) -> &[u32] {
        &self.across[c as usize * self.k..][..self.k]
    }

    /// All cells in conflict, from one that is: `ball`.  The conflict must be a connected set of cells.  `conflict` also says how much
    /// work it was.
    pub fn search(&mut self, first: u32, poll: &mut Poll, mut conflict: impl FnMut(&Sphere, u32) -> Result<(bool, u64), Error>) -> Result<(), Error> {
        if self.round >= NEW - 2 {
            // (once in 2^31 searches)
            self.mark.iter_mut().filter(|m| **m != 0).for_each(|m| *m = 1);
            self.round = 1;
        }
        self.round += 1;
        let (inside, outside) = (2 * self.round, 2 * self.round + 1);
        self.ball.clear();
        self.border.clear();
        self.ball.try_reserve(1)?;
        self.ball.push(first);
        self.mark[first as usize] = inside;
        let mut at = 0;
        while let Some(&c) = self.ball.get(at) {
            at += 1;
            poll.spend(1)?;
            for i in 0..self.k {
                let o = self.across[c as usize * self.k + i];
                let m = self.mark[o as usize];
                let hit = if m == inside {
                    continue;
                } else if m == outside {
                    false
                } else {
                    let (hit, work) = conflict(self, o)?;
                    poll.spend(work)?;
                    hit
                };
                self.mark[o as usize] = if hit { inside } else { outside };
                if hit {
                    self.ball.try_reserve(1)?;
                    self.ball.push(o);
                } else {
                    self.border.try_reserve(1)?;
                    self.border.push((c, i as u32));
                }
            }
        }
        Ok(())
    }

    /// Replace `ball` by the cells made of its border's facets and the corner q; they are in `new`.
    pub fn replace(&mut self, q: u32, poll: &mut Poll) -> Result<(), Error> {
        let k = self.k;
        self.new.clear();
        self.new.try_reserve(self.border.len())?;
        for b in 0..self.border.len() {
            let (c, i) = (self.border[b].0 as usize, self.border[b].1 as usize);
            let n = self.slot()?;
            self.mark[n as usize] = 1;
            self.new.push(n);
            let o = self.across[c * k + i];
            // (n takes c's side of the facet: the corner i replaced by q, all others in their places)
            self.corners.copy_within(c * k..(c + 1) * k, n as usize * k);
            self.corners[n as usize * k + i] = q;
            self.across[n as usize * k + i] = o;
            let back = self.around(o).iter().position(|&x| x as usize == c).ok_or(Error::Internal)?;
            self.across[o as usize * k + back] = n;
            self.across[c * k + i] = NEW | n;
        }
        // The new cell n of the facet i of c and the new cell across its facet j share the ridge without the corners i and j.
        // It is found by turning around that ridge through the ball.
        for b in 0..self.border.len() {
            let (c, i) = self.border[b];
            let n = self.new[b] as usize;
            poll.spend(1)?;
            for j in (0..k).filter(|&j| j != i as usize) {
                let (mut at, mut out, mut last) = (c as usize, j, self.corners[c as usize * k + i as usize]);
                // `out`: the facet of `at` to leave by; `last`: the corner of `at` that the ridge lacks and that facet has
                let mut turns = 0u32;
                let found = loop {
                    let o = self.across[at * k + out];
                    if o & NEW != 0 {
                        break o & !NEW;
                    }
                    let o = o as usize;
                    // in o: the corner that `at` lacks belongs to the facet to leave by, `last` is opposite to it
                    let next = self.cell(o as u32).iter().position(|&v| v == last).ok_or(Error::Internal)?;
                    let back = self.around(o as u32).iter().position(|&x| x as usize == at).ok_or(Error::Internal)?;
                    last = self.corners[o * k + back];
                    (at, out) = (o, next);
                    turns += 1;
                    if turns & 0xfff == 0 {
                        poll.spend(200)?;
                    }
                    if turns as usize > self.ball.len() {
                        return Err(Error::Internal);
                    }
                };
                self.across[n * k + j] = found;
            }
        }
        self.free.try_reserve(self.ball.len())?;
        for &c in &self.ball {
            self.mark[c as usize] = 0;
            self.free.push(c);
        }
        Ok(())
    }

    /// Close the gaps that free cells left; the cells keep their order.  Returns the new number of each place.
    pub fn compact(&mut self) -> Result<Vec<u32>, Error> {
        let k = self.k;
        let mut to = crate::room(self.mark.len())?;
        let mut n = 0u32;
        for c in 0..self.mark.len() {
            to.push(if self.mark[c] == 0 { NONE } else { n });
            if self.mark[c] != 0 {
                self.corners.copy_within(c * k..(c + 1) * k, n as usize * k);
                self.across.copy_within(c * k..(c + 1) * k, n as usize * k);
                n += 1;
            }
        }
        let n = n as usize;
        self.corners.truncate(n * k);
        self.across.truncate(n * k);
        self.across.iter_mut().for_each(|a| *a = to[*a as usize]);
        self.mark.truncate(n);
        self.mark.iter_mut().for_each(|m| *m = 1);
        self.free = Vec::new();
        Ok(to)
    }
}
