//! The fresh factorisation: singletons first, then Markowitz pivoting on the nucleus.

use crate::lines::Lines;
use crate::second::Second;
use crate::solve::Work;
use crate::{next_stamp, BasisLu, Error, FactorInfo, Options, Ticker, NONE};
use std::collections::HashMap;

/// Lines searched before the search may end.
const SEARCH: usize = 4;
/// A cancelled entry at most this multiple of its operands becomes zero (2^-50).
const DROP: f64 = 8.881784197001252e-16;
/// A row singleton with larger multipliers is left to the nucleus.
const PEEL_MAX: f64 = 1e100;
/// A relative residual above this raises tau.
const UNSTABLE: f64 = 1e-10;
/// A missing pivot raises tau only if some column of the nucleus has grown by more than this factor.
const GROWTH: f64 = 1e6;

/// The pivots and factors in the making. L by columns (named by pivot row), U by rows (entries by slot).
pub(crate) struct Build {
    pub pivots: Vec<(u32, u32, f64)>,
    pub l: Lines,
    pub u: Lines,
}

impl Build {
    fn entries(&self) -> usize {
        self.l.live() + self.u.live() + self.pivots.len()
    }
}

/// What peeling leaves: the active rows and columns.
struct Peeled {
    build: Build,
    rows: Vec<u32>,
    cols: Vec<u32>,
    row_on: Vec<bool>,
    col_singletons: usize,
    row_singletons: usize,
}

/// Takes singletons until there are none. A pivot in a column singleton removes one entry from each active
/// column of its row and none from other rows; a row singleton the other way round. So the counts stay exact.
/// Each row and each column is scanned at most a fixed number of times, also when row singletons are refused.
fn peel(m: usize, bcol: &Lines, brow: &Lines, t: &mut Ticker) -> Result<Peeled, Error> {
    let mut row_on = vec![true; m];
    let mut col_on = vec![true; m];
    let mut rc: Vec<usize> = (0..m).map(|i| brow.len(i)).collect();
    let mut cc: Vec<usize> = (0..m).map(|j| bcol.len(j)).collect();
    let mut b = Build {
        pivots: Vec::with_capacity(m),
        l: Lines::with_capacity(m, 0),
        u: Lines::with_capacity(m, brow.live()),
    };
    let mut cq: Vec<u32> = (0..m as u32).rev().filter(|&j| cc[j as usize] == 1).collect();
    let mut rq: Vec<u32> = (0..m as u32).rev().filter(|&i| rc[i as usize] == 1).collect();
    let (mut ncol, mut nrow) = (0, 0);
    // the largest entry of each column in which a row singleton was refused, as it was then
    let mut refused: HashMap<u32, f64> = HashMap::new();
    loop {
        if let Some(c) = cq.pop() {
            let j = c as usize;
            if !col_on[j] || cc[j] != 1 {
                continue;
            }
            let Some((r, p)) = bcol.iter(j).find(|e| row_on[e.0 as usize]) else { continue };
            let i = r as usize;
            b.u.add_line(brow.iter(i).filter(|e| e.0 != c && col_on[e.0 as usize]));
            b.l.add_line(std::iter::empty());
            for &q in brow.idx(i) {
                let q = q as usize;
                if col_on[q] {
                    cc[q] -= 1;
                    if cc[q] == 1 {
                        cq.push(q as u32);
                    }
                }
            }
            b.pivots.push((r, c, p));
            row_on[i] = false;
            col_on[j] = false;
            ncol += 1;
            t.tick(bcol.len(j) + 2 * brow.len(i) + 1)?;
        } else if let Some(r) = rq.pop() {
            let i = r as usize;
            if !row_on[i] || rc[i] != 1 {
                continue;
            }
            let Some((c, p)) = brow.iter(i).find(|e| col_on[e.0 as usize]) else { continue };
            let j = c as usize;
            t.tick(brow.len(i) + 1)?;
            // The column stays after a refusal, and its other rows may become singletons too: it is not scanned again for
            // them. Entries only leave it, so the number kept is still a bound.
            let top = match refused.get(&c) {
                Some(&top) => top,
                None => {
                    t.tick(2 * bcol.len(j))?;
                    bcol.iter(j).filter(|e| row_on[e.0 as usize]).fold(0.0, |a: f64, e| a.max(e.1.abs()))
                }
            };
            let ratio = top / p.abs();
            if ratio.is_nan() || ratio > PEEL_MAX {
                refused.insert(c, top);
                continue;
            }
            b.u.add_line(std::iter::empty());
            b.l.add_line(bcol.iter(j).filter(|e| e.0 != r && row_on[e.0 as usize]).map(|(k, v)| (k, v / p)));
            row_on[i] = false;
            col_on[j] = false;
            for &q in bcol.idx(j) {
                let q = q as usize;
                if row_on[q] {
                    rc[q] -= 1;
                    if rc[q] == 1 {
                        rq.push(q as u32);
                    }
                }
            }
            b.pivots.push((r, c, p));
            nrow += 1;
        } else {
            break;
        }
    }
    let left = |on: &[bool]| (0..m as u32).filter(|&i| on[i as usize]).collect::<Vec<_>>();
    Ok(Peeled { build: b, rows: left(&row_on), cols: left(&col_on), row_on, col_singletons: ncol, row_singletons: nrow })
}

/// Lines (rows or columns) in linked lists by their number of entries.
struct Buckets {
    head: Vec<u32>,
    next: Vec<u32>,
    prev: Vec<u32>,
    at: Vec<u32>,
}

impl Buckets {
    fn new(n: usize, max: usize) -> Self {
        Buckets { head: vec![NONE; max + 1], next: vec![NONE; n], prev: vec![NONE; n], at: vec![NONE; n] }
    }
    fn unlink(&mut self, k: u32) {
        let i = k as usize;
        let c = self.at[i];
        if c == NONE {
            return;
        }
        let (p, n) = (self.prev[i], self.next[i]);
        if p == NONE {
            self.head[c as usize] = n;
        } else {
            self.next[p as usize] = n;
        }
        if n != NONE {
            self.prev[n as usize] = p;
        }
        self.at[i] = NONE;
    }
    fn link(&mut self, k: u32, count: usize) {
        self.unlink(k);
        let i = k as usize;
        let h = self.head[count];
        self.next[i] = h;
        self.prev[i] = NONE;
        if h != NONE {
            self.prev[h as usize] = k;
        }
        self.head[count] = k;
        self.at[i] = count as u32;
    }
}

#[derive(Clone, Copy)]
struct Ent {
    row: u32,
    val: f64,
    /// How large the numbers behind `val` were: |a_ij| at first, then the maximum with those behind each l u subtracted.
    mag: f64,
}

/// The nucleus with its own numbering; `rows` and `cols` give the names outside.
struct Nucleus<'a> {
    rows: &'a [u32],
    cols: &'a [u32],
    col: Vec<Vec<Ent>>,
    /// The columns that have an entry in each row.
    row: Vec<Vec<u32>>,
    /// The largest eligible magnitude of each column.
    top: Vec<f64>,
    /// The next column for the second look; those before it have a pivot or none for good.
    looked: usize,
    /// The largest magnitude of each column before elimination, and the largest growth over it met so far.
    first: Vec<f64>,
    growth: f64,
    rb: Buckets,
    cb: Buckets,
    tol: f64,
    tau: f64,
    live: usize,
}

/// Gives back the room that a shrinking line no longer needs, so that memory follows the entries.
fn trim<T>(v: &mut Vec<T>) {
    if v.capacity() > 4 * v.len() + 16 {
        v.shrink_to(2 * v.len());
    }
}

/// How large the numbers behind l u were: an error of u counts |l| times, one of l |u| times. Finite, so that a
/// `rank_tol` of 0 still means 0.
fn behind(l: f64, u: f64, umag: f64, lmag: f64) -> f64 {
    (l * umag).abs().max((lmag * u).abs()).min(f64::MAX)
}

struct Candidate {
    merit: usize,
    abs: f64,
    row: u32,
    col: u32,
}

impl Candidate {
    fn beats(&self, o: &Option<Candidate>) -> bool {
        match o {
            None => true,
            Some(o) => {
                self.merit < o.merit
                    || self.merit == o.merit
                        && (self.abs > o.abs || self.abs == o.abs && (self.row, self.col) < (o.row, o.col))
            }
        }
    }
}

impl<'a> Nucleus<'a> {
    fn new(p: &'a Peeled, bcol: &Lines, m: usize, opts: &Options, tau: f64, t: &mut Ticker) -> Result<Self, Error> {
        let (nr, nc) = (p.rows.len(), p.cols.len());
        let mut local = vec![NONE; m];
        for (k, &i) in p.rows.iter().enumerate() {
            local[i as usize] = k as u32;
        }
        let mut row = vec![Vec::new(); nr];
        let mut live = 0;
        let mut col = Vec::with_capacity(nc);
        for (k, &j) in p.cols.iter().enumerate() {
            let c: Vec<Ent> = bcol
                .iter(j as usize)
                .filter(|e| p.row_on[e.0 as usize])
                .map(|(i, val)| Ent { row: local[i as usize], val, mag: val.abs() })
                .collect();
            for e in &c {
                row[e.row as usize].push(k as u32);
            }
            live += c.len();
            col.push(c);
            t.tick(bcol.len(j as usize) + 1)?;
        }
        let first = col.iter().map(|c| c.iter().fold(0.0, |a: f64, e| a.max(e.mag))).collect();
        let mut n = Nucleus {
            rows: &p.rows,
            cols: &p.cols,
            col,
            row,
            top: vec![0.0; nc],
            looked: 0,
            first,
            growth: 1.0,
            rb: Buckets::new(nr, nc),
            cb: Buckets::new(nc, nr),
            tol: opts.rank_tol,
            tau,
            live,
        };
        for i in (0..nr as u32).rev() {
            n.relink_row(i);
            t.tick(1)?;
        }
        for j in (0..nc as u32).rev() {
            n.relink_col(j);
            t.tick(n.col[j as usize].len() + 1)?;
        }
        Ok(n)
    }

    fn eligible(&self, e: &Ent) -> bool {
        e.val.abs() > self.tol * e.mag
    }

    fn relink_row(&mut self, i: u32) {
        match self.row[i as usize].len() {
            0 => self.rb.unlink(i),
            c => self.rb.link(i, c),
        }
    }

    /// Puts column j in its list, or in none if it has no eligible entry.
    fn relink_col(&mut self, j: u32) {
        let c = &self.col[j as usize];
        let top = c.iter().filter(|e| self.eligible(e)).fold(0.0, |a: f64, e| a.max(e.val.abs()));
        let most = c.iter().fold(0.0, |a: f64, e| a.max(e.mag));
        let count = c.len();
        self.growth = self.growth.max(most / self.first[j as usize]);
        self.top[j as usize] = top;
        if top > 0.0 {
            self.cb.link(j, count);
        } else {
            self.cb.unlink(j);
        }
    }

    fn passes(&self, e: &Ent, j: u32) -> bool {
        self.eligible(e) && e.val.abs() >= self.tau * self.top[j as usize]
    }

    /// The next pivot, or none if no column has an eligible entry.
    fn search(&self, t: &mut Ticker) -> Result<Option<Candidate>, Error> {
        let mut best: Option<Candidate> = None;
        let mut searched = 0;
        let most = self.rows.len().max(self.cols.len());
        for nz in 1..=most {
            if best.as_ref().is_some_and(|b| b.merit <= (nz - 1).saturating_mul(nz - 1)) {
                break;
            }
            let mut j = self.cb.head.get(nz).copied().unwrap_or(NONE);
            while j != NONE {
                for e in &self.col[j as usize] {
                    if self.passes(e, j) {
                        let merit = (self.row[e.row as usize].len() - 1).saturating_mul(nz - 1);
                        let c = Candidate { merit, abs: e.val.abs(), row: e.row, col: j };
                        if c.beats(&best) {
                            best = Some(c);
                        }
                    }
                }
                t.tick(nz)?;
                searched += 1;
                if searched >= SEARCH && best.is_some() {
                    return Ok(best);
                }
                j = self.cb.next[j as usize];
            }
            if best.as_ref().is_some_and(|b| b.merit <= (nz - 1).saturating_mul(nz)) {
                break;
            }
            // Rows may hold no candidate. After SEARCH lines without one only columns are searched: each listed
            // column has one.
            let mut i = self.rb.head.get(nz).copied().unwrap_or(NONE);
            while i != NONE && (searched < SEARCH || best.is_some()) {
                for &j in &self.row[i as usize] {
                    let c = &self.col[j as usize];
                    let merit = (nz - 1).saturating_mul(c.len() - 1);
                    if best.as_ref().is_some_and(|b| merit > b.merit) {
                        continue;
                    }
                    t.tick(c.len())?;
                    if let Some(e) = c.iter().find(|e| e.row == i) {
                        let c = Candidate { merit, abs: e.val.abs(), row: i, col: j };
                        if self.passes(e, j) && c.beats(&best) {
                            best = Some(c);
                        }
                    }
                }
                searched += 1;
                if searched >= SEARCH && best.is_some() {
                    return Ok(best);
                }
                i = self.rb.next[i as usize];
            }
        }
        Ok(best)
    }

    /// Goes on through the columns left without an eligible entry, until one has an entry that is no noise.
    fn second_look<'b>(
        &mut self,
        second: &mut Option<Second<'b>>,
        bcol: &'b Lines,
        brow: &'b Lines,
        b: &Build,
        t: &mut Ticker,
    ) -> Result<Option<Candidate>, Error> {
        while self.looked < self.cols.len() {
            let j = self.looked;
            self.looked += 1;
            t.tick(self.col[j].len() + 1)?;
            if self.tol == 0.0 || self.col[j].is_empty() {
                continue;
            }
            if second.is_none() {
                *second = Some(Second::new(bcol.lines(), bcol, brow, b, t)?);
            }
            let Some(s) = second.as_mut() else { continue };
            s.update(b);
            let rows = self.rows;
            let names = self.col[j].iter().map(|e| rows[e.row as usize]).collect();
            let Some((r, new)) = s.look(b, self.cols[j], names, self.tol, t)? else { continue };
            // these have lost fewer digits than the entries of the elimination
            self.col[j].iter_mut().zip(new).for_each(|(e, v)| e.val = v);
            if let Some(e) = self.col[j].iter().find(|e| rows[e.row as usize] == r) {
                return Ok(Some(Candidate { merit: 0, abs: e.val.abs(), row: e.row, col: j as u32 }));
            }
        }
        Ok(None)
    }

    fn drop_from_row(&mut self, i: u32, j: u32) {
        let r = &mut self.row[i as usize];
        if let Some(q) = r.iter().position(|&x| x == j) {
            r.swap_remove(q);
            trim(r);
        }
    }

    /// Eliminates with pivots until none is left. `mult` and `mark` are work arrays over the rows.
    fn run(&mut self, b: &mut Build, bcol: &Lines, brow: &Lines, max_entries: usize, t: &mut Ticker) -> Result<(), Error> {
        let mut mult = vec![0.0f64; self.rows.len()];
        let mut mult_mag = vec![0.0f64; self.rows.len()];
        let mut mark = vec![false; self.rows.len()];
        let (mut second, mut stalled) = (None, false);
        loop {
            // once no entry is eligible, B itself decides about each column that is left
            let found = if stalled { None } else { self.search(t)? };
            stalled |= found.is_none();
            let found = if stalled { self.second_look(&mut second, bcol, brow, b, t)? } else { found };
            let Some(c) = found else { break };
            let (r, j) = (c.row, c.col);
            let pcol = std::mem::take(&mut self.col[j as usize]);
            let prow = std::mem::take(&mut self.row[r as usize]);
            self.cb.unlink(j);
            self.rb.unlink(r);
            self.live -= pcol.len();
            let Some((p, pmag)) = pcol.iter().find(|e| e.row == r).map(|e| (e.val, e.mag)) else { break };
            // (row, multiplier l, the numbers behind l): l = a / p is as uncertain as a and as l p, also when l = 0
            let mut below: Vec<(u32, f64, f64)> = Vec::with_capacity(pcol.len() - 1);
            let mut work = pcol.len() + prow.len();
            for e in pcol.iter().filter(|e| e.row != r) {
                work += self.row[e.row as usize].len();
                self.drop_from_row(e.row, j);
                let l = e.val / p;
                if !l.is_finite() {
                    return Err(Error::Overflow);
                }
                mult[e.row as usize] = l;
                // at least |l|, so that it is 0 only if l is: below, 0 means that the row is not in the pivot column
                let behind = (e.mag / p).abs().max((l * (pmag / p)).abs()).max(l.abs());
                mult_mag[e.row as usize] = behind;
                below.push((e.row, l, behind));
            }
            t.tick(work)?;
            // what is stored for this pivot; the entries of its row count in `live` until they are taken out
            let multipliers = below.iter().filter(|x| x.1 != 0.0).count();
            let done = b.entries().saturating_add(1 + multipliers);
            let mut urow: Vec<(u32, f64)> = Vec::with_capacity(prow.len());
            for &q in prow.iter().filter(|&&q| q != j) {
                let mut col = std::mem::take(&mut self.col[q as usize]);
                self.live -= col.len();
                let Some(at) = col.iter().position(|e| e.row == r) else { continue };
                let Ent { val: u, mag: umag, .. } = col.swap_remove(at);
                if u != 0.0 {
                    urow.push((self.cols[q as usize], u));
                }
                let work = col.len() + below.len();
                let mut met = 0;
                for e in &mut col {
                    let l = mult[e.row as usize];
                    if mult_mag[e.row as usize] != 0.0 {
                        mark[e.row as usize] = true;
                        met += 1;
                        let s = l * u;
                        let local = e.val.abs().max(s.abs());
                        e.val -= s;
                        e.mag = e.mag.max(behind(l, u, umag, mult_mag[e.row as usize]));
                        if !e.val.is_finite() || !s.is_finite() {
                            return Err(Error::Overflow);
                        }
                        if e.val.abs() <= DROP * local {
                            // it stays with its `mag`: what is added here later is as uncertain
                            e.val = 0.0;
                        }
                    }
                }
                trim(&mut col);
                // the fill of this column, counted before any of it is stored
                let size = done.saturating_add(urow.len() + self.live + col.len() + below.len() - met);
                if size > max_entries {
                    return Err(Error::TooLarge { size, limit: max_entries });
                }
                for &(i, l, lmag) in &below {
                    if !std::mem::take(&mut mark[i as usize]) {
                        let s = l * u;
                        if !s.is_finite() {
                            return Err(Error::Overflow);
                        }
                        // also when l or u has cancelled to 0: the place is 0 only up to the numbers behind it
                        let mag = behind(l, u, umag, lmag);
                        if mag != 0.0 {
                            col.push(Ent { row: i, val: -s, mag });
                            self.row[i as usize].push(q);
                        }
                    }
                }
                self.live += col.len();
                self.col[q as usize] = col;
                self.relink_col(q);
                t.tick(work)?;
            }
            for e in pcol.iter().filter(|e| e.row != r) {
                mult_mag[e.row as usize] = 0.0;
                self.relink_row(e.row);
            }
            b.pivots.push((self.rows[r as usize], self.cols[j as usize], p));
            b.l.add_line(below.iter().filter(|x| x.1 != 0.0).map(|&(i, l, _)| (self.rows[i as usize], l)));
            b.u.add_line(urow.into_iter());
        }
        Ok(())
    }
}

impl BasisLu {
    /// Factors the basis whose columns are the lines of `bcol` (row indices below m, no zeros, no repeats).
    pub(crate) fn from_columns(m: usize, bcol: Lines, opts: Options, t: &mut Ticker) -> Result<Self, Error> {
        let brow = bcol.transpose(m, t)?;
        let mut best: Option<(f64, BasisLu)> = None;
        let mut tau = opts.tau;
        loop {
            let mut p = peel(m, &bcol, &brow, t)?;
            let nucleus = p.rows.len();
            let mut b = std::mem::replace(
                &mut p.build,
                Build { pivots: Vec::new(), l: Lines::default(), u: Lines::default() },
            );
            let mut growth = 1.0;
            if nucleus > 0 {
                let mut n = Nucleus::new(&p, &bcol, m, &opts, tau, t)?;
                n.run(&mut b, &bcol, &brow, opts.max_entries, t)?;
                growth = n.growth;
            }
            if b.entries() > opts.max_entries {
                return Err(Error::TooLarge { size: b.entries(), limit: opts.max_entries });
            }
            let info = FactorInfo {
                column_singletons: p.col_singletons,
                row_singletons: p.row_singletons,
                nucleus,
                tau,
                basis_entries: bcol.live(),
                factor_entries: b.entries(),
            };
            drop(p);
            let mut f = Self::assemble(m, &bcol, &brow, b, opts, info, t)?;
            // A pivot that is missing without growth is taken as a sign of dependence, also when an earlier attempt found
            // more pivots: that one had a bad residual or growth, and its last pivots can be rounding noise.
            if nucleus == 0 || f.rank < m && growth <= GROWTH {
                return Ok(f);
            }
            // growth can swallow small entries, so with it a missing pivot is no proof of a dependent column
            let bad = if f.rank < m { f64::INFINITY } else { f.probe(t)? };
            if bad <= UNSTABLE {
                return Ok(f);
            }
            if best.as_ref().is_none_or(|b| f.rank > b.1.rank || f.rank == b.1.rank && bad < b.0) {
                best = Some((bad, f));
            }
            tau = match tau {
                x if x < 0.5 => 0.5,
                x if x < 0.9 => 0.9,
                _ => break,
            };
        }
        match best {
            Some((_, f)) => Ok(f),
            None => Err(Error::Overflow),
        }
    }

    fn assemble(
        m: usize,
        bcol: &Lines,
        brow: &Lines,
        b: Build,
        opts: Options,
        mut info: FactorInfo,
        t: &mut Ticker,
    ) -> Result<Self, Error> {
        let mut slot_of = vec![NONE; m];
        let mut row_of = vec![NONE; m];
        let mut diag = vec![0.0; m];
        let mut pos = vec![NONE; m];
        // line_of[r]: the line of `b` whose pivot is in row r
        let mut line_of = vec![NONE; m];
        let mut order = Vec::with_capacity(m);
        for (k, &(r, c, p)) in b.pivots.iter().enumerate() {
            slot_of[r as usize] = c;
            row_of[c as usize] = r;
            diag[r as usize] = p;
            pos[r as usize] = k as u32;
            line_of[r as usize] = k as u32;
            order.push(r);
        }
        let rank = order.len();
        // Without a pivot in every row there are no solves, and the entries that belong to dependent slots go.
        let full = rank == m;
        let mut lcol = Lines::with_capacity(m, b.l.live());
        let mut urow = Lines::with_capacity(m, b.u.live());
        for r in 0..m {
            let k = line_of[r] as usize;
            if line_of[r] == NONE {
                lcol.add_line(std::iter::empty());
                urow.add_line(std::iter::empty());
            } else {
                lcol.add_line(b.l.iter(k));
                let named = b.u.iter(k).map(|(s, v)| (row_of[s as usize], v)).filter(|e| e.0 != NONE);
                urow.add_line(named);
                t.tick(b.l.len(k) + b.u.len(k))?;
            }
            t.tick(1)?;
        }
        drop(b);
        info.factor_entries = lcol.live() + urow.live() + rank;
        let (lrow, ucol) = if full { (lcol.transpose(m, t)?, urow.transpose(m, t)?) } else { Default::default() };
        let filled = |l: &Lines| order.iter().copied().filter(|&r| l.lines() > 0 && l.len(r as usize) > 0).collect();
        Ok(BasisLu {
            m,
            opts,
            info,
            bcol: bcol.clone(),
            brow: brow.clone(),
            rank,
            lcol_seq: filled(&lcol),
            lrow_seq: filled(&lrow),
            slot_of,
            row_of,
            lcol,
            lrow,
            ucol,
            urow,
            diag,
            order,
            pos,
            eta_row: Vec::new(),
            etas: Lines::default(),
            stamp: next_stamp(),
            work: Work::default(),
        })
    }
}
