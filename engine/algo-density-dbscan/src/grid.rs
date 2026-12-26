//! A grid for 1 to 3 dimensions: the points sorted by cell, and for each cell the runs of cells near it.
use crate::metric::{Coord, Space};
use crate::scan::Index;
use crate::util::{filled, sort_asking, with_room, Ticker};
use crate::Error;

/// Points handled between two ticks in the set-up.
const BLOCK: usize = 4096;

/// Bits of a cell number in one dimension.
const BITS: u32 = 21;

pub struct Plan {
    /// Not less than |x_k - y_k| for any two neighbours.
    reach: f64,
    min: [f64; 3],
    side: [f64; 3],
    /// The largest cell number of a point.
    top: [u64; 3],
    /// Some side had to be much longer than the reach.
    pub coarse: bool,
}

impl Plan {
    /// None if a coordinate range or the reach overflows. `1 <= d <= 3`.
    pub fn new<C: Coord>(points: &[C], d: usize, eps: f64, t: &mut Ticker) -> Result<Option<Plan>, Error> {
        let reach = (eps * (1.0 + 1e-6)).next_up();
        let mut p = Plan { reach, min: [0.0; 3], side: [1.0; 3], top: [(1 << BITS) - 1; 3], coarse: false };
        for k in 0..d {
            let (lo, hi) = ends(points, d, k, t)?;
            let least = (hi - lo) / (1u64 << (BITS - 1)) as f64;
            p.min[k] = lo;
            p.side[k] = reach.max(least);
            p.coarse |= least > 2.0 * reach;
            if !p.side[k].is_finite() {
                return Ok(None);
            }
            // Without this, a query range that overflows to infinity would run over all numbers.
            p.top[k] = p.cell(k, hi);
        }
        Ok(Some(p))
    }
    /// Monotone in `x`: subtraction, division and floor are, also after rounding.
    fn cell(&self, k: usize, x: f64) -> u64 {
        (((x - self.min[k]) / self.side[k]) as u64).min(self.top[k])
    }
}

/// The least and the largest k-th coordinate.
fn ends<C: Coord>(points: &[C], d: usize, k: usize, t: &mut Ticker) -> Result<(f64, f64), Error> {
    let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
    for block in points.chunks(BLOCK * d) {
        t.tick(block.len() / d)?;
        for x in block.iter().skip(k).step_by(d) {
            lo = lo.min(x.real());
            hi = hi.max(x.real());
        }
    }
    Ok((lo, hi))
}

struct Cell {
    start: u32,
    /// Its unclaimed points are the first `free` ones from `start` on.
    free: u32,
    runs: u32,
}

pub struct Grid<'a, C, S> {
    d: usize,
    points: &'a [C],
    space: &'a S,
    order: Vec<u32>,
    coords: Vec<C>,
    cell_of: Vec<u32>,
    /// With one more at the end.
    cells: Vec<Cell>,
    /// Runs [a, b) of cells; those near cell c are `runs[cells[c].runs..cells[c+1].runs]`.
    runs: Vec<(u32, u32)>,
}

impl<'a, C: Coord, S: Space<C>> Grid<'a, C, S> {
    pub fn new(points: &'a [C], n: usize, d: usize, space: &'a S, plan: Plan, t: &mut Ticker) -> Result<Self, Error> {
        let mut keyed: Vec<(u64, u32)> = with_room(n)?;
        for block in points.chunks(BLOCK * d) {
            t.tick(block.len())?;
            let first = keyed.len() as u32;
            keyed.extend(block.chunks_exact(d).zip(first..).map(|(x, i)| (x.iter().enumerate().fold(0, |key, (k, &v)| key << BITS | plan.cell(k, v.real())), i)));
        }
        sort_asking(&mut keyed, t)?;
        t.tick(n)?;
        let mut order = with_room(n)?;
        let mut coords = with_room(points.len())?;
        let mut cell_of = filled(n, 0u32)?;
        let count = 1 + keyed.windows(2).filter(|w| w[0].0 != w[1].0).count();
        let mut keys: Vec<u64> = with_room(count)?;
        let mut cells: Vec<Cell> = with_room(count + 1)?;
        for (at, &(key, i)) in keyed.iter().enumerate() {
            t.tick(d)?;
            if keys.last() != Some(&key) {
                keys.push(key);
                cells.push(Cell { start: at as u32, free: 0, runs: 0 });
            }
            let c = cells.len() - 1;
            cells[c].free += 1;
            cell_of[i as usize] = c as u32;
            order.push(i);
            coords.extend_from_slice(&points[i as usize * d..(i as usize + 1) * d]);
        }
        drop(keyed);
        cells.push(Cell { start: n as u32, free: 0, runs: 0 });
        // Room for all of them at once, so that the table is never copied: a cell reaches 3 in each dimension but the last,
        // whose cells are in one run. (Rounding can add one, hence the `try_reserve` below.)
        let mut runs: Vec<(u32, u32)> = with_room(count.saturating_mul([1, 3, 9][d - 1]))?;
        for c in 0..count {
            let inside = &coords[cells[c].start as usize * d..cells[c + 1].start as usize * d];
            t.tick(64)?;
            // The cells that any point of this one can reach, per dimension; the missing ones come first, with the range 0..=0.
            let mut range = [(0u64, 0u64); 3];
            for k in 0..d {
                let (lo, hi) = ends(inside, d, k, t)?;
                range[3 - d + k] = (plan.cell(k, lo - plan.reach), plan.cell(k, hi + plan.reach));
            }
            cells[c].runs = runs.len() as u32;
            // Each side is at least the reach, so a range is a few cells long.
            for a in range[0].0..=range[0].1 {
                for b in range[1].0..=range[1].1 {
                    let row = (a << BITS | b) << BITS;
                    let from = keys.partition_point(|&key| key < row | range[2].0);
                    let to = from + keys[from..].iter().take_while(|&&key| key <= row | range[2].1).count();
                    if to > from {
                        runs.try_reserve(1).map_err(|_| Error::OutOfMemory)?;
                        runs.push((from as u32, to as u32));
                    }
                }
            }
            if runs.len() >= u32::MAX as usize {
                return Err(Error::TooLarge);
            }
        }
        cells[count].runs = runs.len() as u32;
        Ok(Grid { d, points, space, order, coords, cell_of, cells, runs })
    }
    /// The pair tests that the first pass can't do without: all candidates of a point, or as many as must be found.
    pub fn least_pairs(&self, enough: usize, t: &mut Ticker) -> Result<u64, Error> {
        let mut sum = 0u64;
        for w in self.cells.windows(2) {
            t.tick(1 + (w[1].runs - w[0].runs) as usize)?;
            let near = self.runs[w[0].runs as usize..w[1].runs as usize].iter().map(|&(a, b)| (self.cells[b as usize].start - self.cells[a as usize].start) as u64).sum::<u64>();
            sum = sum.saturating_add((w[1].start - w[0].start) as u64 * near.min(enough as u64));
        }
        Ok(sum)
    }
    #[inline(always)]
    fn runs_near(&self, i: usize) -> std::ops::Range<usize> {
        let c = self.cell_of[i] as usize;
        self.cells[c].runs as usize..self.cells[c + 1].runs as usize
    }
    #[inline(always)]
    fn near(&self, i: usize, at: usize) -> bool {
        let d = self.d;
        self.space.near(&self.points[i * d..(i + 1) * d], &self.coords[at * d..(at + 1) * d])
    }
    /// Calls `f` for the places of the points near `i`, in blocks; it answers whether to go on.
    #[inline(always)]
    fn scan(&self, i: usize, t: &mut Ticker, mut f: impl FnMut(usize) -> bool) -> Result<(), Error> {
        for r in self.runs_near(i) {
            let (a, b) = self.runs[r];
            let (a, b) = (self.cells[a as usize].start as usize, self.cells[b as usize].start as usize);
            for block in (a..b).step_by(256) {
                let end = b.min(block + 256);
                t.tick((end - block) * self.d)?;
                for at in block..end {
                    if self.near(i, at) && !f(at) {
                        return Ok(());
                    }
                }
            }
        }
        Ok(())
    }
}

impl<C: Coord, S: Space<C>> Index for Grid<'_, C, S> {
    fn order(&self, k: usize) -> usize {
        self.order[k] as usize
    }
    fn count(&mut self, i: usize, stop: usize, t: &mut Ticker) -> Result<usize, Error> {
        let mut c = 0;
        self.scan(i, t, |_| {
            c += 1;
            c < stop
        })?;
        Ok(c)
    }
    fn total(&mut self, i: usize, w: &[f64], t: &mut Ticker) -> Result<f64, Error> {
        let mut s = 0.0;
        self.scan(i, t, |at| {
            s += w[self.order[at] as usize];
            true
        })?;
        Ok(s)
    }
    fn ball(&mut self, i: usize, out: &mut Vec<u32>, t: &mut Ticker) -> Result<(), Error> {
        self.scan(i, t, |at| {
            out.push(self.order[at]);
            true
        })
    }
    fn claim(&mut self, i: usize, out: &mut Vec<u32>, t: &mut Ticker) -> Result<(), Error> {
        let d = self.d;
        for r in self.runs_near(i) {
            let (a, b) = self.runs[r];
            for c in a as usize..b as usize {
                let start = self.cells[c].start as usize;
                let mut end = start + self.cells[c].free as usize;
                t.tick(1)?;
                let mut at = start;
                while at < end {
                    // Each step settles one point.
                    let steps = (end - at).min(256);
                    t.tick(steps * d)?;
                    for _ in 0..steps {
                        if self.near(i, at) {
                            // Swap with the last unclaimed point of the cell.
                            end -= 1;
                            out.push(self.order[at]);
                            self.order.swap(at, end);
                            for k in 0..d {
                                self.coords.swap(at * d + k, end * d + k);
                            }
                        } else {
                            at += 1;
                        }
                    }
                }
                self.cells[c].free = (end - start) as u32;
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::metric::Sum;

    /// One claim of all points of a big cell is interrupted on the way.
    #[test]
    fn claiming_a_full_cell_asks() {
        let n = 1 << 19;
        let points = vec![0.5; 2 * n];
        let space = Sum::<true, false>::exact(1.0, 2);
        let mut asked = 0;
        let mut count = || {
            asked += 1;
            false
        };
        let mut quiet = || false;
        let mut set_up = Ticker::new(&mut quiet);
        let plan = Plan::new(&points, 2, 1.0, &mut set_up).unwrap().unwrap();
        let mut grid = Grid::new(&points, n, 2, &space, plan, &mut set_up).unwrap();
        let mut out = vec![];
        grid.claim(0, &mut out, &mut Ticker::new(&mut count)).unwrap();
        assert_eq!(out.len(), n);
        // 2^20 units, one request for each 2^16
        assert!(asked >= 15, "{asked}");
    }

    /// The estimate for `Search::Auto` goes over all cells, and asks on the way. Each point is alone in its cell and has two neighbours.
    #[test]
    fn estimating_the_pairs_asks() {
        let n = 1 << 18;
        let points: Vec<f64> = (0..n).map(|k| 1.5 * k as f64).collect();
        let space = Sum::<true, false>::exact(1.0, 1);
        let mut quiet = || false;
        let mut set_up = Ticker::new(&mut quiet);
        let plan = Plan::new(&points, 1, 1.0, &mut set_up).unwrap().unwrap();
        let grid = Grid::new(&points, n, 1, &space, plan, &mut set_up).unwrap();
        let mut asked = 0;
        let mut count = || {
            asked += 1;
            false
        };
        assert_eq!(grid.least_pairs(1, &mut Ticker::new(&mut count)), Ok(n as u64));
        // At least 2 units for each cell, one request for each 2^16
        assert!(asked >= 8, "{asked}");
        assert_eq!(grid.least_pairs(1, &mut Ticker::new(&mut || true)), Err(Error::Cancelled));
    }
}
