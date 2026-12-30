//! The expanding core: a primal-dual dynamic program over (weight, profit) states around the break group.
use crate::arena::Arena;
use crate::greedy::Greedy;
use crate::reduce::{pass, sort, split, Reduced};
use crate::{Change, Found, Meter, Stop, Used};

/// Signed numbers for states: i64 when all differences are below 2^61, so that sums of three fit, else i128 (below 2^127, see SPEC.md).
trait Num: Copy + Ord {
    fn from(v: i128) -> Self;
    fn wide(self) -> i128;
    fn plus(self, o: Self) -> Option<Self>;
    /// `a * b >= c * d` for `a = self >= 0` below 2^64 and `c >= 0`.
    fn beats(self, b: u64, c: Self, d: u64) -> bool;
    fn minus(self, o: Self) -> Self;
    fn next(self) -> Self;
    const ZERO: Self;
}

impl Num for i64 {
    const ZERO: i64 = 0;
    fn from(v: i128) -> i64 {
        v as i64
    }
    fn wide(self) -> i128 {
        self as i128
    }
    #[inline]
    fn plus(self, o: i64) -> Option<i64> {
        Some(self + o)
    }
    #[inline]
    fn beats(self, b: u64, c: i64, d: u64) -> bool {
        self as u64 as u128 * b as u128 >= c as u64 as u128 * d as u128
    }
    #[inline]
    fn minus(self, o: i64) -> i64 {
        self - o
    }
    #[inline]
    fn next(self) -> i64 {
        self + 1
    }
}

impl Num for i128 {
    const ZERO: i128 = 0;
    fn from(v: i128) -> i128 {
        v
    }
    fn wide(self) -> i128 {
        self
    }
    fn plus(self, o: i128) -> Option<i128> {
        self.checked_add(o)
    }
    fn beats(self, b: u64, c: i128, d: u64) -> bool {
        // An overflowing side is larger than any product that fits.
        match (self.unsigned_abs().checked_mul(b as u128), c.unsigned_abs().checked_mul(d as u128)) {
            (Some(l), Some(r)) => l >= r,
            (None, _) => true,
            (_, None) => false,
        }
    }
    fn minus(self, o: i128) -> i128 {
        self.saturating_sub(o)
    }
    fn next(self) -> i128 {
        self.saturating_add(1)
    }
}

#[derive(Clone, Copy)]
struct State<T> {
    dw: T,
    dp: T,
    node: u32,
}

/// What can still be done after the current step, for the bounds.
#[derive(Clone, Copy)]
struct Ahead<T> {
    /// Best ratio still to add; (0, 1) when nothing is left.
    right: (u64, u64),
    /// Worst ratio still to remove; unused when nothing is left.
    left: (u64, u64),
    /// Weight that can still be removed.
    removable: T,
}

struct Best<T> {
    dp: T,
    dw: T,
    /// `None` while the heuristic solution is the best one.
    node: Option<u32>,
}

struct Test<T> {
    rem: T,
    canonical: bool,
    ahead: Ahead<T>,
}

impl<T: Num> Test<T> {
    /// Can this state still reach profit `goal` with weight at most `rem`, by the linear bound?
    #[inline]
    fn reaches(&self, dw: T, dp: T, rem: T, goal: T) -> bool {
        if dw <= rem {
            dp >= goal || rem.minus(dw).beats(self.ahead.right.0, goal.minus(dp), self.ahead.right.1)
        } else {
            let over = dw.minus(rem);
            over <= self.ahead.removable
                && dp >= goal
                // slack * w >= over * p, that is, not (over * p > slack * w)
                && !strictly(over, self.ahead.left.0, dp.minus(goal), self.ahead.left.1)
        }
    }
    #[inline]
    fn keep(&self, dw: T, dp: T, best: &Best<T>) -> bool {
        self.reaches(dw, dp, self.rem, best.dp.next())
            || (self.canonical && self.reaches(dw, dp, best.dw.minus(T::from(1)), best.dp))
    }
}

/// `a * b > c * d` for a below 2^64.
#[inline]
fn strictly<T: Num>(a: T, b: u64, c: T, d: u64) -> bool {
    !c.beats(d, a, b)
}

/// The groups on one side of the break group, in the order in which the core takes them.
struct Side {
    /// Next group, or `None`.
    at: Option<usize>,
    left: bool,
}

struct Prob<'a> {
    red: &'a Reduced,
    gr: &'a Greedy,
    brk: usize,
    canonical: bool,
}

impl Prob<'_> {
    fn room(&self, g: usize, left: bool) -> u64 {
        if left {
            self.gr.count[g]
        } else {
            self.red.groups[g].u - self.gr.count[g]
        }
    }
    /// Copies of `g` that a better solution can change, by the weak bound.
    fn most(&self, g: usize, left: bool, dp: i128, dw: i128) -> u64 {
        let room = self.room(g, left);
        if room == 0 {
            return 0;
        }
        let (a, b) = (&self.red.groups[g], &self.red.groups[self.brk]);
        let (pb, wb) = (b.p as u128, b.w as u128);
        let rem = (self.red.cap - self.gr.weight) as u128;
        let cost = (a.p as u128 * wb).abs_diff(a.w as u128 * pb);
        let margin = |cap: u128, goal: i128| (cap * pb).checked_sub((goal as u128).checked_mul(wb)?);
        let mut slack = margin(rem, dp + 1);
        if self.canonical && dw > 0 {
            slack = slack.max(margin(dw as u128 - 1, dp));
        }
        match slack {
            None => 0,
            Some(_) if cost == 0 => room,
            Some(s) => (s / cost).min(room as u128) as u64,
        }
    }
    /// Move past the groups that no better solution changes.
    fn skip(&self, side: &mut Side, removable: &mut i128, dp: i128, dw: i128) {
        while let Some(g) = side.at {
            if self.most(g, side.left, dp, dw) > 0 {
                return;
            }
            self.pass(side, removable, g);
        }
    }
    fn pass(&self, side: &mut Side, removable: &mut i128, g: usize) {
        if side.left {
            *removable -= self.gr.count[g] as i128 * self.red.groups[g].w as i128;
            side.at = g.checked_sub(1);
        } else {
            side.at = Some(g + 1).filter(|&i| i < self.red.groups.len());
        }
    }
    fn ratio(&self, side: &Side) -> (u64, u64) {
        match side.at {
            Some(g) => (self.red.groups[g].p, self.red.groups[g].w),
            None => (0, 1),
        }
    }
}

pub(crate) fn core(red: &Reduced, gr: &Greedy, brk: usize, start: Change, canonical: bool, meter: &mut Meter) -> Result<Found, Stop> {
    let b = &red.groups[brk];
    let prob = Prob { red, gr, brk, canonical };
    // |dw| <= cap and |dp| <= cap * p_b / w_b + p_b for every kept state and every piece.
    let reach = red.cap as u128 * b.p as u128 / b.w as u128 + b.p as u128;
    if red.cap < 1 << 61 && reach < 1 << 61 {
        run::<i64>(&prob, start, meter)
    } else {
        run::<i128>(&prob, start, meter)
    }
}

fn run<T: Num>(prob: &Prob, start: Change, meter: &mut Meter) -> Result<Found, Stop> {
    let (red, gr) = (prob.red, prob.gr);
    let rem = (red.cap - gr.weight) as i128;
    let mut arena = Arena::new();
    let mut list = vec![State { dw: T::ZERO, dp: T::ZERO, node: 0 }];
    let mut next: Vec<State<T>> = Vec::new();
    let mut best = Best { dp: T::from(start.dp), dw: T::from(start.dw), node: None };
    let mut left = Side { at: Some(prob.brk), left: true };
    let mut right = Side { at: Some(prob.brk), left: false };
    // Weight that groups not yet begun can give back.
    let mut removable = gr.weight as i128;
    let mut turn_left = false;
    let mut searched = false;
    let cell = std::mem::size_of::<State<T>>() as u128;
    let mut open = None;
    let mut by_weight: Vec<u32> = Vec::new();
    let mut paired = 0;

    'grow: loop {
        let (dp, dw) = (best.dp.wide(), best.dw.wide());
        prob.skip(&mut left, &mut removable, dp, dw);
        prob.skip(&mut right, &mut removable, dp, dw);
        if !searched {
            let test = Test { rem: T::from(rem), canonical: prob.canonical, ahead: ahead(prob, &left, &right, removable) };
            if !test.keep(T::ZERO, T::ZERO, &best) {
                break;
            }
        }
        turn_left = match (left.at, right.at) {
            (None, None) => break,
            (Some(_), None) => true,
            (None, Some(_)) => false,
            _ => !turn_left,
        };
        let side = if turn_left { &mut left } else { &mut right };
        let Some(g) = side.at else { break };
        let copies = prob.most(g, turn_left, dp, dw);
        prob.pass(side, &mut removable, g);
        let grp = &red.groups[g];
        let sign: i128 = if turn_left { -1 } else { 1 };
        let mut todo = copies;
        for m in split(copies) {
            todo -= m;
            // Bounds: the rest of this group if there is any, else the next groups that can still change.
            let (dp, dw) = (best.dp.wide(), best.dw.wide());
            prob.skip(&mut left, &mut removable, dp, dw);
            prob.skip(&mut right, &mut removable, dp, dw);
            let mut far = ahead(prob, &left, &right, removable);
            if todo > 0 {
                if turn_left {
                    far.left = (grp.p, grp.w);
                    far.removable = T::from(removable + todo as i128 * grp.w as i128);
                } else {
                    far.right = (grp.p, grp.w);
                }
            }
            if arena.stale() {
                let roots = list.iter_mut().map(|s| &mut s.node).chain(best.node.as_mut());
                arena.compact(roots, meter)?;
            }
            let len = list.len();
            let lists = (list.capacity().max(len) + next.capacity().max(2 * len)) as u128 * cell;
            let admitted = meter
                .memory(lists)
                .and_then(|_| {
                    if arena.admit(len + 2, lists, meter).is_ok() {
                        return Ok(());
                    }
                    let roots = list.iter_mut().map(|s| &mut s.node).chain(best.node.as_mut());
                    arena.compact(roots, meter)?;
                    arena.admit(len + 2, lists, meter)
                })
                .and_then(|_| next.try_reserve_exact((2 * len).saturating_sub(next.len())).map_err(|_| Stop::Limit))
                .and_then(|_| meter.admit(2 * len as u128));
            match admitted {
                Ok(()) => {}
                Err(Stop::Cancel) => return Err(Stop::Cancel),
                Err(Stop::Limit) => {
                    // The current piece is still undecided, so it belongs to what is ahead.
                    let mut far = far;
                    if turn_left {
                        far.left = (grp.p, grp.w);
                    } else {
                        far.right = (grp.p, grp.w);
                    }
                    let top = list.iter().map(|s| bound(s.dw.wide(), s.dp.wide(), rem, &far)).max().unwrap_or(0);
                    open = Some(top.max(best.dp.wide()).min(gr.gap(red, prob.brk)));
                    break 'grow;
                }
            }
            searched = true;
            arena.pieces.push((g as u32, sign * m as i128));
            let piece = (arena.pieces.len() - 1) as u32;
            let step = (T::from(sign * m as i128 * grp.w as i128), T::from(sign * m as i128 * grp.p as i128));
            let test = Test { rem: T::from(rem), canonical: prob.canonical, ahead: far };
            merge(&list, &mut next, step, piece, &test, &mut best, &mut arena, meter)?;
            std::mem::swap(&mut list, &mut next);
            next.clear();
            if list.is_empty() {
                break 'grow;
            }
        }
        // Now and then, look for a better solution: every state with one copy of one undecided group.
        if meter.work - paired >= (red.groups.len() + 4 * list.len()) as u64 {
            paired = meter.work;
            if by_weight.is_empty() {
                by_weight = (0..red.groups.len() as u32).collect();
                let key = |g: u32| (red.groups[g as usize].w, g);
                sort(&mut by_weight, &|&a, &b| key(a).cmp(&key(b)), meter)?;
            }
            if let Some(p) = pair(&list, &by_weight, prob, (left.at, right.at), rem, &best, meter)? {
                arena.pieces.push((p.group, p.copies));
                let piece = (arena.pieces.len() - 1) as u32;
                let node = arena.push(p.node, piece);
                best = Best { dp: T::from(p.dp), dw: T::from(p.dw), node: Some(node) };
            }
            meter.poll()?;
        }
    }
    if open.is_some_and(|u| u <= best.dp.wide()) && !prob.canonical {
        open = None;
    }
    let change = match best.node {
        None => start,
        Some(id) => Change { dp: best.dp.wide(), dw: best.dw.wide(), delta: arena.trace(id) },
    };
    let used = if searched { Used::Core } else { Used::Greedy };
    // At a limit with the value proved, the least weight is still open.
    let least = prob.canonical && open.is_none();
    let open = open.filter(|&u| u > change.dp);
    Ok(Found { best: change, open, least, used })
}

struct Pair {
    dp: i128,
    dw: i128,
    node: u32,
    group: u32,
    copies: i128,
}

/// The best solution better than `best` that is a state plus one copy from the right, or minus one from the left, of an undecided group.
/// One pass over the states and over the groups by weight.
fn pair<T: Num>(
    list: &[State<T>],
    by_weight: &[u32],
    prob: &Prob,
    (left, right): (Option<usize>, Option<usize>),
    rem: i128,
    best: &Best<T>,
    meter: &mut Meter,
) -> Result<Option<Pair>, Stop> {
    let mut top = (best.dp.wide(), best.dw.wide());
    let mut found = None;
    let mut offer = |s: &State<T>, sign: i128, g: u32| {
        let grp = &prob.red.groups[g as usize];
        let (dp, dw) = (s.dp.wide() + sign * grp.p as i128, s.dw.wide() + sign * grp.w as i128);
        if dw <= rem && (dp > top.0 || (dp == top.0 && dw < top.1)) {
            top = (dp, dw);
            found = Some(Pair { dp, dw, node: s.node, group: g, copies: sign });
        }
    };
    let split = list.partition_point(|s| s.dw.wide() <= rem);
    if let Some(from) = right {
        // Falling weight of the state, so rising room.
        let mut items = by_weight.iter().filter(|&&g| g as usize >= from && prob.room(g as usize, false) > 0).peekable();
        let mut most: Option<u32> = None;
        for (k, s) in list[..split].iter().rev().enumerate() {
            pass(k, meter)?;
            let room = (rem - s.dw.wide()) as u128;
            while let Some(&g) = items.next_if(|&&g| prob.red.groups[g as usize].w as u128 <= room) {
                if most.is_none_or(|m| prob.red.groups[g as usize].p > prob.red.groups[m as usize].p) {
                    most = Some(g);
                }
            }
            if let Some(g) = most {
                offer(s, 1, g);
            }
        }
    }
    if let Some(to) = left {
        // Falling excess weight; the removed copy must cover it.
        let mut items = by_weight.iter().rev().filter(|&&g| g as usize <= to && prob.room(g as usize, true) > 0).peekable();
        let mut least: Option<u32> = None;
        for (k, s) in list[split..].iter().rev().enumerate() {
            pass(k, meter)?;
            let over = (s.dw.wide() - rem) as u128;
            while let Some(&g) = items.next_if(|&&g| prob.red.groups[g as usize].w as u128 >= over) {
                if least.is_none_or(|m| prob.red.groups[g as usize].p < prob.red.groups[m as usize].p) {
                    least = Some(g);
                }
            }
            if let Some(g) = least {
                offer(s, -1, g);
            }
        }
    }
    Ok(found)
}

fn ahead<T: Num>(prob: &Prob, left: &Side, right: &Side, removable: i128) -> Ahead<T> {
    let removable = if left.at.is_some() { removable } else { 0 };
    Ahead { right: prob.ratio(right), left: prob.ratio(left), removable: T::from(removable) }
}

/// Upper bound on the profit difference of any completion.
fn bound<T: Num>(dw: i128, dp: i128, rem: i128, far: &Ahead<T>) -> i128 {
    if dw <= rem {
        dp + ((rem - dw) as u128 * far.right.0 as u128 / far.right.1 as u128) as i128
    } else {
        dp - ((dw - rem) as u128 * far.left.0 as u128).div_ceil(far.left.1 as u128) as i128
    }
}

/// Merge the list with its copy shifted by one piece; keep undominated states that can still win.
#[allow(clippy::too_many_arguments)]
fn merge<T: Num>(
    old: &[State<T>],
    out: &mut Vec<State<T>>,
    step: (T, T),
    piece: u32,
    test: &Test<T>,
    best: &mut Best<T>,
    arena: &mut Arena,
    meter: &mut Meter,
) -> Result<(), Stop> {
    let shift = |s: &State<T>| Some((s.dw.plus(step.0)?, s.dp.plus(step.1)?));
    let (mut i, mut j) = (0, 0);
    let mut top: Option<T> = None;
    let mut done = 0u32;
    while i < old.len() || j < old.len() {
        done += 1;
        if done == 1 << 14 {
            meter.tick(done as u64)?;
            done = 0;
        }
        let mut moved = None;
        if let Some(s) = old.get(j) {
            match shift(s) {
                Some(v) => moved = Some(v),
                None => {
                    j += 1; // outside the range of states that can win
                    continue;
                }
            }
        }
        let stay = old.get(i);
        let take_old = match (stay, moved) {
            (Some(s), Some(v)) => s.dw < v.0 || (s.dw == v.0 && s.dp >= v.1),
            (Some(_), None) => true,
            _ => false,
        };
        if take_old {
            let s = old[i];
            i += 1;
            if top.is_some_and(|t| s.dp <= t) || !test.keep(s.dw, s.dp, best) {
                continue;
            }
            top = Some(s.dp);
            out.push(s);
        } else if let Some((dw, dp)) = moved {
            let from = old[j].node;
            j += 1;
            if top.is_some_and(|t| dp <= t) {
                continue;
            }
            let wins = dw <= test.rem && (dp > best.dp || (dp == best.dp && dw < best.dw));
            if wins {
                let node = arena.push(from, piece);
                *best = Best { dp, dw, node: Some(node) };
                if test.keep(dw, dp, best) {
                    top = Some(dp);
                    out.push(State { dw, dp, node });
                }
            } else if test.keep(dw, dp, best) {
                top = Some(dp);
                out.push(State { dw, dp, node: arena.push(from, piece) });
            }
        }
    }
    meter.tick(done as u64)
}
