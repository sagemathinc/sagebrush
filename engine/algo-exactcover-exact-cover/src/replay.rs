//! The choice of items while a cursor is walked again.
//!
//! The search looks at every open primary item to find the one with the fewest
//! options. A replay only ever covers, so each option leaves the lists once,
//! and a tree of winners can follow all changes for (entries x log primary)
//! in all. The search itself does not use it.

use crate::links::Links;
use crate::{filled, touched, Error, Gate};

const NONE: u32 = u32::MAX;

/// A tournament over the primary items. Places n..2n are the leaves, n + i for
/// item i; place k in 1..n is won by the better of 2k and 2k + 1. Every place
/// from 2 on has its parent in 1..n, so place 1 is the best of all leaves,
/// also when n is not a power of two.
pub(crate) struct Fewest {
    n: usize,
    /// the header of the winner; NONE for a covered item or no item
    best: Vec<u32>,
}

impl Fewest {
    pub(crate) fn new(links: &Links, primary: usize, gate: &mut Gate) -> Result<Self, Error> {
        let mut t = Fewest { n: primary, best: filled(2 * primary, NONE, gate)? };
        for k in (1..2 * primary).rev() {
            gate.spend(1)?;
            touched();
            t.best[k] = if k >= primary { (k - primary + 1) as u32 } else { t.play(links, k) };
        }
        Ok(t)
    }

    /// What `Links::choose` finds.
    pub(crate) fn choose(&self) -> Option<usize> {
        self.best.get(1).filter(|&&h| h != NONE).map(|&h| h as usize)
    }

    /// The winner of place k: fewer options, then the smaller item.
    fn play(&self, links: &Links, k: usize) -> u32 {
        let key = |h: u32| (if h == NONE { NONE } else { links.size(h as usize) }, h);
        key(self.best[2 * k]).min(key(self.best[2 * k + 1])).1
    }

    /// Plays all games above item h's leaf again.
    fn climb(&mut self, links: &Links, h: usize, gate: &mut Gate) -> Result<(), Error> {
        let mut k = (self.n + h - 1) / 2;
        while k > 0 {
            gate.spend(1)?;
            touched();
            self.best[k] = self.play(links, k);
            k /= 2;
        }
        Ok(())
    }

    /// Follows the cover steps for the option of node x, just after them.
    pub(crate) fn follow(&mut self, links: &Links, x: usize, gate: &mut Gate) -> Result<(), Error> {
        for y in links.row(x) {
            let h = links.header(y);
            gate.spend(1)?;
            touched();
            if h <= self.n {
                self.best[self.n + h - 1] = NONE;
                self.climb(links, h, gate)?;
            }
        }
        // a covered item's own list still holds the options that left the
        // other lists with it, each in one such list only
        for y in links.row(x) {
            gate.spend(1)?;
            touched();
            let h = links.header(y);
            let mut z = links.down(h);
            while z != h {
                for w in links.row(z) {
                    gate.spend(1)?;
                    touched();
                    let g = links.header(w);
                    if g <= self.n && self.best[self.n + g - 1] != NONE {
                        self.climb(links, g, gate)?;
                    }
                }
                z = links.down(z);
            }
        }
        Ok(())
    }
}
