//! rewritten from public sources: Holt, Eick and O'Brien, Handbook of
//! Computational Group Theory, chapters 4 and 7; Seress, Permutation Group
//! Algorithms, chapter 4; Sage 10.10 printed answers.
use crate::{Group, Perm, Rng};
use num_traits::{One, ToPrimitive, Zero};
use sagebrush_bigint::BigInt;
use sagebrush_interrupt::check;
use sagebrush_ledger::Reservation;
use std::collections::{BTreeMap, HashSet};

fn reserve(what: &str, bytes: u64) -> Result<Reservation, String> {
    sagebrush_ledger::reserve(what, bytes).map_err(|e| e.to_string())
}

// Move the base along cycles, without building another stabilizer chain.
// At each level choose an image which follows a point already placed.
fn align(g: &Group, x: &Perm) -> Perm {
    let mut t = Perm::identity(g.n);
    let mut assigned = vec![false; g.n];
    let inv = x.inv();
    for l in &g.chain.levels {
        check();
        let p = *l
            .orbit
            .iter()
            .min_by_key(|&&i| {
                let a = t.image(i);
                (x.image(a) == a, !assigned[inv.image(a) as usize], i)
            })
            .unwrap();
        assigned[t.image(p) as usize] = true;
        t = l.trans[p as usize].as_ref().unwrap().0.mul(&t);
    }
    t
}

struct Cycles {
    id: Vec<usize>,
    pos: Vec<usize>,
    sizes: Vec<usize>,
}

impl Cycles {
    fn new(x: &Perm) -> Self {
        let mut id = vec![usize::MAX; x.degree()];
        let mut pos = vec![0; x.degree()];
        let mut sizes = vec![];
        for a in 0..x.degree() {
            if id[a] != usize::MAX {
                continue;
            }
            let mut b = a;
            let mut len = 0;
            loop {
                id[b] = sizes.len();
                pos[b] = len;
                len += 1;
                b = x.0[b] as usize;
                if b == a {
                    break;
                }
            }
            sizes.push(len);
        }
        Self { id, pos, sizes }
    }
    fn length(&self, a: u32) -> usize {
        self.sizes[self.id[a as usize]]
    }
    fn distance(&self, a: u32, b: u32) -> Option<usize> {
        let m = self.length(a);
        (self.id[a as usize] == self.id[b as usize])
            .then(|| (self.pos[b as usize] + m - self.pos[a as usize]) % m)
    }
}

enum Constraint<'a> {
    Edges(&'a Perm, &'a Perm, Cycles, Cycles),
    Subgroup(&'a Group, bool, Vec<(usize, usize)>),
}

impl Constraint<'_> {
    fn partial(&self, base: &[u32], t: &Perm, u: &Perm, last: bool) -> bool {
        let map = |i| t.image(u.image(i));
        let (&a, earlier) = base.split_last().unwrap();
        let b = map(a);
        match self {
            Self::Edges(x, y, c, d) => {
                if c.length(a) != d.length(b) {
                    return false;
                }
                if last && base.iter().any(|&i| map(x.image(i)) != y.image(map(i))) {
                    return false;
                }
                earlier
                    .iter()
                    .all(|&i| c.distance(i, a) == d.distance(map(i), b))
            }
            Self::Subgroup(h, normal, orbits) => {
                if orbits[a as usize].1 != orbits[b as usize].1 {
                    return false;
                }
                if *normal {
                    earlier.iter().all(|&i| {
                        (orbits[a as usize].0 == orbits[i as usize].0)
                            == (orbits[b as usize].0 == orbits[map(i) as usize].0)
                    })
                } else {
                    h.gens.iter().all(|s| {
                        let p = s.image(a);
                        let q = s.image(b);
                        ((p == a) == (q == b))
                            && (!(last || base.contains(&p)) || map(p) == q)
                            && earlier
                                .iter()
                                .all(|&i| (s.image(i) == a) == (s.image(map(i)) == b))
                    })
                }
            }
        }
    }

    fn accepts(&self, t: &Perm) -> bool {
        match self {
            Self::Edges(x, y, ..) => x.mul(t) == t.mul(y),
            Self::Subgroup(h, true, _) => h.gens.iter().all(|x| h.contains(&x.conj(t))),
            Self::Subgroup(h, false, _) => h.gens.iter().all(|x| x.mul(t) == t.mul(x)),
        }
    }
}

// Postcomposition by a solution fixing the previous images
// permutes the branches at this node. Recompute those orbits on growth.
//
// The first branch at every level keeps the base point, so the search first
// goes down the identity's path, and on its way back up from level i + 1 has
// found all solutions that fix b_0, ..., b_i.  Those that fix b_0, ..., b_(i-1)
// and take b_i to c are one coset of that subgroup: off the path the first
// solution ends the search of its branch.
struct Search<'a> {
    g: &'a Group,
    base: Vec<u32>,
    test: Constraint<'a>,
    known: Group,
    first: bool,
}

impl Search<'_> {
    /// On the identity's path a solution joins the subgroup known and the
    /// search goes on; elsewhere it is handed up.
    fn keep(&mut self, found: Option<Perm>, on_path: bool) -> Result<Option<Perm>, String> {
        let Some(t) = found.as_ref().filter(|_| on_path) else { return Ok(found) };
        if !self.known.contains(t) {
            let mut gens = self.known.gens.clone();
            gens.push(t.clone());
            self.known = Group::with_base(self.g.n, gens, &self.base)?;
        }
        Ok(None)
    }

    fn visit(&mut self, depth: usize, t: &Perm) -> Result<Option<Perm>, String> {
        check();
        let Some(l) = self.g.chain.levels.get(depth) else {
            return Ok((self.test.accepts(t) && (self.first || !t.is_identity())).then(|| t.clone()));
        };
        let on_path = !self.first && t.is_identity();
        // A previously mapped point in this cycle forces the next
        // image. Solve for the transversal before walking its orbit.
        if let Constraint::Edges(_, y, c, _) = &self.test {
            for &a in &self.base[..depth] {
                if let Some(j) = c.distance(a, l.base) {
                    let mut b = t.image(a);
                    for _ in 0..j {
                        b = y.image(b)
                    }
                    let p = t.0.iter().position(|&i| i == b).unwrap();
                    if let Some((u, _)) = &l.trans[p] {
                        if self.test.partial(
                            &self.base[..=depth],
                            t,
                            u,
                            depth + 1 == self.base.len(),
                        ) {
                            let found = self.visit(depth + 1, &u.mul(t))?;
                            return self.keep(found, on_path);
                        }
                    }
                    return Ok(None);
                }
            }
        }
        let mut done = vec![false; self.g.n];
        let mut visited = vec![];
        let mut version = self.known.gens.len();
        for &p in &l.orbit {
            check();
            let image = t.image(p);
            if done[image as usize] {
                continue;
            }
            let u = &l.trans[p as usize].as_ref().unwrap().0;
            if self
                .test
                .partial(&self.base[..=depth], t, u, depth + 1 == self.base.len())
            {
                let found = self.visit(depth + 1, &u.mul(t))?;
                if let Some(z) = self.keep(found, on_path)? {
                    return Ok(Some(z));
                }
            }
            visited.push(image);
            if let Some(k) = self.known.chain.levels.get(depth) {
                let mut todo = if version != self.known.gens.len() {
                    version = self.known.gens.len();
                    done.fill(false);
                    visited.clone()
                } else {
                    vec![image]
                };
                while let Some(a) = todo.pop() {
                    if std::mem::replace(&mut done[a as usize], true) {
                        continue;
                    }
                    todo.extend(
                        k.gens
                            .iter()
                            .filter(|s| {
                                self.base[..depth]
                                    .iter()
                                    .all(|&b| s.image(t.image(b)) == t.image(b))
                            })
                            .map(|s| s.image(a)),
                    );
                }
            }
        }
        Ok(None)
    }
}

fn transport(g: &Group, x: &Perm, y: &Perm, first: bool) -> Result<Vec<Perm>, String> {
    if first && x == y {
        return Ok(vec![Perm::identity(g.n)]);
    }
    let change = align(g, x);
    let a = x.conj(&change.inv());
    let b = y.conj(&change.inv());
    let test = Constraint::Edges(&a, &b, Cycles::new(&a), Cycles::new(&b));
    let mut s = Search {
        g,
        base: g.chain.base(),
        test,
        known: Group::trivial(g.n),
        first,
    };
    let found = s.visit(0, &Perm::identity(g.n))?;
    let gens = if first {
        found.into_iter().collect()
    } else {
        s.known.gens
    };
    Ok(gens.iter().map(|p| p.conj(&change)).collect())
}

pub(crate) fn central(g: &Group, x: &Perm) -> Result<Vec<Perm>, String> {
    if g.gens.iter().all(|p| p.mul(x) == x.mul(p)) {
        return Ok(g.gens.clone());
    }
    transport(g, x, x, false)
}

pub(crate) fn natural_action(g: &Group, order: &BigInt) -> Option<(bool, BigInt)> {
    let twice = order + order;
    let mut factorial = BigInt::one();
    for i in 2..=g.n {
        check();
        factorial *= BigInt::from(i as u64);
        if factorial > twice {
            return None;
        }
    }
    let alt = factorial == twice && g.gens.iter().all(|s| s.sign() == 1);
    (alt || factorial == *order).then_some((alt, factorial))
}

// rewritten from public sources: Sage 10.10 printed answers, Holt, Eick and O'Brien, §§4.6–4.7.
// The moving orbit rotates independently. The fixed points carry a full
// symmetric or alternating action, subject to the sign of inversion.
fn cycle_stabilizer(x: &Perm, c: &[u32], alt: bool, normalize: bool) -> Result<Vec<Perm>, String> {
    let n = x.degree();
    let fixed: Vec<_> = (0..n as u32).filter(|&i| x.image(i) == i).collect();
    let m = fixed.len();
    let cycle = |v: &[u32]| Perm::from_cycles(n, &[v.to_vec()]);
    let mut out = vec![];
    if !normalize {
        out.push(x.clone());
        for i in usize::from(alt)..m.saturating_sub(1) {
            check();
            out.push(if alt {
                cycle(&[fixed[0], fixed[i], fixed[m - 1]])?
            } else {
                cycle(&[fixed[i], fixed[m - 1]])?
            });
        }
        out.sort_by_key(Perm::first_moved);
        return Ok(out);
    }
    let mut reverse = cycle(&c[1..])?;
    if m >= 2 {
        let full = cycle(&fixed)?;
        let swap = cycle(&fixed[..2])?;
        if alt && m % 2 == 0 {
            if m > 2 {
                out.push(full.mul(&full));
                out.push(cycle(&fixed[1..])?);
            }
            reverse = reverse.mul(&full);
        } else {
            out.push(full);
            if alt {
                reverse = reverse.mul(&swap);
            } else if m > 2 {
                out.push(swap);
            }
        }
    }
    out.push(x.clone());
    if c.len() == 3 && (!alt || m >= 2) {
        out.push(reverse);
    }
    Ok(out)
}

pub fn stabilizing(g: &Group, h: &Group, normalize: bool) -> Result<Vec<Perm>, String> {
    if g.n != h.n {
        return Err("different permutation degrees".into());
    }
    let _mem = reserve(
        "centralizer or normalizer search",
        (g.n as u64 + 1) * (g.chain.levels.len() as u64 + 1) * 64,
    )?;
    let [x] = h.gens.as_slice() else {
        return stabilizer_gens(g, h, normalize);
    };
    if g.gens.iter().all(|s| s.mul(x) == x.mul(s)) {
        return Ok(g.gens.clone());
    }
    if !g.contains(x) {
        return stabilizer_gens(g, h, normalize);
    }
    let cycles = x.cycles();
    let order = g.order();
    if let Some((alt, _)) = natural_action(g, &order) {
        match cycles.as_slice() {
            [c] if !normalize || c.len() <= 3 => return cycle_stabilizer(x, c, alt, normalize),
            [a, b] if alt && !normalize && a.len() == 2 && b.len() == 2 && g.n - 4 <= 1 => {
                let swap = Perm::from_cycles(g.n, &[vec![a[0], b[0]], vec![a[1], b[1]]])?;
                return Ok(vec![swap, x.clone()]);
            }
            _ => (),
        }
    }
    let mut out = vec![x.clone()];
    let mut m = cycles[0].len();
    if cycles.iter().all(|c| c.len() == m)
        && (normalize
            || order == BigInt::from(2 * m as u64)
            || g.chain
                .levels
                .iter()
                .all(|l| l.orbit.len().is_power_of_two()))
    {
        let mut p = 2;
        while p <= m / p {
            check();
            if m % p == 0 {
                out.push(out.last().unwrap().pow(p as i64));
                m /= p;
            } else {
                p += 1;
            }
        }
    }
    let gens = stabilizer_gens(g, h, normalize)?;
    if gens.iter().all(|t| h.contains(t)) {
        return Ok(out);
    }
    // Once the deeper stabilizer has been generated, only the least
    // representative for each possible next image can enlarge it.
    let target = Group::new(g.n, gens)?;
    let mut known = h.clone();
    for (_, row) in canonical_transversals(&target)?.into_iter().rev() {
        for t in row {
            check();
            if !known.contains(&t) {
                out.push(t);
                known = Group::new(g.n, out.clone())?;
            }
        }
    }
    Ok(out)
}

pub(crate) fn stabilizer_gens(g: &Group, h: &Group, normalize: bool) -> Result<Vec<Perm>, String> {
    if normalize && g.is_normal(h) {
        return Ok(g.gens.clone());
    }
    if let Some(x) = h.gens.iter().find(|x| x.order() == h.order()) {
        let mut gens = central(g, x)?;
        if !normalize {
            return Ok(gens);
        }
        if let Some(m) = x.order().to_u64() {
            use num_integer::Integer;
            let mut powers = HashSet::from([1u64]);
            let mut y = x.clone();
            for k in 2..m {
                check();
                y = y.mul(x);
                if k.gcd(&m) != 1 || powers.contains(&k) {
                    continue;
                }
                if let Some(t) = transport(g, x, &y, true)?.pop() {
                    gens.push(t);
                    let old: Vec<_> = powers.iter().copied().collect();
                    let mut a = k;
                    while !powers.contains(&a) {
                        check();
                        let _growth = reserve(
                            "normalizer power orbit",
                            (powers.len() as u64 + old.len() as u64) * 64,
                        )?;
                        powers.extend(
                            old.iter()
                                .map(|&i| (i as u128 * a as u128 % m as u128) as u64),
                        );
                        a = (a as u128 * k as u128 % m as u128) as u64;
                    }
                }
            }
            return Ok(gens);
        }
    }
    let mut orbits = vec![(0, 0); g.n];
    for (id, points) in h.orbits().iter().enumerate() {
        for &p in points {
            orbits[p as usize] = (id, points.len())
        }
    }
    let test = Constraint::Subgroup(h, normalize, orbits);
    if g.gens.iter().all(|p| test.accepts(p)) {
        return Ok(g.gens.clone());
    }
    let mut s = Search {
        g,
        base: g.chain.base(),
        test,
        known: if normalize && g.contains_group(h) {
            Group::with_base(g.n, h.gens.clone(), &g.chain.base())?
        } else {
            Group::trivial(g.n)
        },
        first: false,
    };
    s.visit(0, &Perm::identity(g.n))?;
    Ok(s.known.gens)
}

pub struct Classes<'a> {
    g: &'a Group,
    reps: Vec<Perm>,
    sizes: Vec<BigInt>,
    by_type: BTreeMap<Vec<usize>, Vec<usize>>,
    natural: bool,
    abelian: bool,
    order: BigInt,
    remaining: BigInt,
    charges: Vec<Reservation>,
    lookups: std::cell::Cell<u64>,
}

// Fix the least moved point at each level, then minimize each transversal
// element over its left coset of the next stabilizer.
fn canonical_transversals(g: &Group) -> Result<Vec<(u32, Vec<Perm>)>, String> {
    let mut prefix = vec![];
    let mut rebuilt = None;
    loop {
        let chain = &rebuilt.as_ref().unwrap_or(g).chain;
        let mut changed = false;
        for l in &chain.levels[prefix.len()..] {
            check();
            let b = l
                .gens
                .iter()
                .filter_map(Perm::first_moved)
                .min()
                .ok_or("empty chain level")?;
            prefix.push(b);
            if b != l.base {
                changed = true;
                break;
            }
        }
        if changed {
            rebuilt = Some(Group::with_base(g.n, g.gens.clone(), &prefix)?);
            continue;
        }
        let mut out = vec![];
        for (i, l) in chain.levels.iter().enumerate() {
            let mut row = vec![];
            for (t, _) in l.trans.iter().flatten() {
                check();
                let mut u = t.clone();
                for k in &chain.levels[i + 1..] {
                    let p = *k.orbit.iter().min_by_key(|&&p| u.image(p)).unwrap();
                    u = k.trans[p as usize].as_ref().unwrap().0.mul(&u);
                }
                row.push(u);
            }
            out.push((l.base, row));
        }
        return Ok(out);
    }
}

// rewritten from public sources: Holt, Eick and O'Brien, §§4.6–4.7.
// Write the inverse conjugator as a product of transversal elements.
// The remaining subgroup fixes every point before b. An image outside
// this prefix is at least b, giving a lower bound on every completion.
fn least_conjugate(x: &Perm, chain: &[(u32, Vec<Perm>)], best: &mut Perm) {
    check();
    let Some(((b, row), rest)) = chain.split_first() else {
        if x < best {
            best.clone_from(x);
        }
        return;
    };
    let prefix = &x.0[..*b as usize];
    let bound = prefix.iter().map(|&j| j.min(*b));
    if bound.cmp(best.0[..prefix.len()].iter().copied()).is_gt() {
        return;
    }
    if let Some(&j) = prefix.iter().find(|&&j| j >= *b) {
        // Attaining b at the first unresolved image beats every other branch.
        if let Ok(k) = row.binary_search_by_key(&j, |u| u.image(*b)) {
            least_conjugate(&x.conj(&row[k].inv()), rest, best);
            return;
        }
    }
    for u in row {
        least_conjugate(&x.conj(&u.inv()), rest, best);
    }
}

impl<'a> Classes<'a> {
    pub fn new(g: &'a Group, named: bool) -> Result<Self, String> {
        let order = g.order();
        let _scratch = reserve(
            "class search",
            64u64
                .saturating_mul(g.n as u64 + 1)
                .saturating_mul(g.chain.levels.len() as u64 + 1),
        )?;
        let mut c = Self {
            g,
            reps: vec![],
            sizes: vec![],
            by_type: BTreeMap::new(),
            natural: false,
            abelian: g.is_abelian(),
            order: order.clone(),
            remaining: order.clone(),
            charges: vec![],
            lookups: Default::default(),
        };
        if let Some((alt, factorial)) = natural_action(g, &order) {
            c.natural = true;
            c.partitions(g.n, g.n, &mut vec![], alt, &factorial, named)?;
            if !named {
                c.sort_classes();
            }
        } else if !c.polygon()? {
            c.discover()?;
        }
        if !c.remaining.is_zero() {
            return Err("class sizes do not sum to the group order".into());
        }
        Ok(c)
    }

    fn push(&mut self, x: Perm, size: impl Into<BigInt>) -> Result<(), String> {
        let size = size.into();
        if size <= BigInt::zero() || !(&self.order % &size).is_zero() {
            return Err("invalid class size".into());
        }
        if self.remaining < size {
            return Err("class sizes exceed the group order".into());
        }
        self.remaining -= &size;
        let k = self.reps.len();
        if k == 0 || k.is_power_of_two() {
            self.charges.push(reserve(
                "conjugacy classes",
                k.max(1) as u64 * (256 + 32 * self.g.n as u64),
            )?);
        }
        self.by_type.entry(x.cycle_type()).or_default().push(k);
        self.reps.push(x);
        self.sizes.push(size);
        Ok(())
    }

    fn sort_classes(&mut self) {
        let mut pairs: Vec<_> = self.reps.drain(..).zip(self.sizes.drain(..)).collect();
        pairs.sort_unstable_by(|a, b| a.0.cmp(&b.0));
        self.by_type.clear();
        for (x, size) in pairs {
            check();
            self.by_type
                .entry(x.cycle_type())
                .or_default()
                .push(self.reps.len());
            self.reps.push(x);
            self.sizes.push(size);
        }
    }

    fn partitions(
        &mut self,
        left: usize,
        max: usize,
        parts: &mut Vec<usize>,
        alt: bool,
        fact: &BigInt,
        named: bool,
    ) -> Result<(), String> {
        check();
        if left > 0 {
            for r in 1..=max.min(left) {
                parts.push(r);
                self.partitions(left - r, r, parts, alt, fact, named)?;
                parts.pop();
            }
            return Ok(());
        }
        let n = self.g.n;
        if alt && (n - parts.len()) % 2 != 0 {
            return Ok(());
        }
        let mut x = Perm::identity(n);
        let (mut offset, mut last, mut count) = (0, 0, 0);
        let mut size = fact.clone();
        let mut split = alt;
        // Shortest cycles first minimize images. Named actions instead
        // use the partition itself, in decreasing order.
        for i in 0..parts.len() {
            let r = parts[if named { i } else { parts.len() - 1 - i }];
            count = if last == r { count + 1 } else { 1 };
            last = r;
            split &= r % 2 == 1 && count == 1;
            size /= BigInt::from((r * count) as u64);
            x.0[offset..offset + r].rotate_left(1);
            offset += r;
        }
        if split {
            let mut swap = Perm::identity(n);
            swap.0.swap(n - 2, n - 1);
            size /= BigInt::from(2);
            self.push(x.clone(), size.clone())?;
            self.push(x.conj(&swap), size)
        } else {
            self.push(x, size)
        }
    }

    fn polygon(&mut self) -> Result<bool, String> {
        let n = self.g.n;
        let d = self.order == BigInt::from(2 * n as u64);
        if n < 3 || (!d && self.order != BigInt::from(n as u64)) {
            return Ok(false);
        }
        let mut r = Perm::identity(n);
        r.0.rotate_left(1);
        let f = Perm((0..n).map(|i| ((n - i) % n) as u32).collect());
        if !self.g.contains(&r) || (d && !self.g.contains(&f)) {
            return Ok(false);
        }
        self.push(Perm::identity(n), 1)?;
        if d {
            self.push(f.clone(), (n / if n % 2 == 0 { 2 } else { 1 }) as u64)?;
            if n % 2 == 0 {
                self.push(f.mul(&r), (n / 2) as u64)?
            }
        }
        let mut x = r.clone();
        for i in 1..=if d { n / 2 } else { n - 1 } {
            check();
            self.push(x.clone(), if d && 2 * i != n { 2 } else { 1 })?;
            x = x.mul(&r);
        }
        Ok(true)
    }

    fn discover(&mut self) -> Result<(), String> {
        self.push(Perm::identity(self.g.n), 1)?;
        let slots: u64 = self
            .g
            .chain
            .levels
            .iter()
            .map(|l| l.orbit.len() as u64)
            .sum();
        let _mem = reserve(
            "class search transversals",
            slots.saturating_mul(64 + 8 * self.g.n as u64),
        )?;
        let chain = canonical_transversals(self.g)?;
        self.sample(&chain)?;
        for (x, size) in self.reps.iter_mut().zip(&self.sizes) {
            if !size.is_one() {
                least_conjugate(&x.clone(), &chain, x);
            }
        }
        self.sort_classes();
        Ok(())
    }

    fn sample(&mut self, chain: &[(u32, Vec<Perm>)]) -> Result<(), String> {
        let mut rng = Rng::new(1);
        let mut digits = vec![0; chain.len()];
        loop {
            let mut carry = true;
            for (digit, (_, row)) in digits.iter_mut().zip(chain).rev() {
                *digit += 1;
                if *digit < row.len() {
                    carry = false;
                    break;
                }
                *digit = 0;
            }
            if carry {
                break;
            }
            check();
            for sample in [true, false] {
                if self.remaining.is_zero() {
                    return Ok(());
                }
                if self.abelian && sample {
                    continue;
                }
                let mut x = Perm::identity(self.g.n);
                for (&digit, (_, row)) in digits.iter().zip(chain).rev() {
                    let i = if sample { rng.below(row.len()) } else { digit };
                    x = x.mul(&row[i]);
                }
                if self.abelian {
                    self.push(x, 1)?;
                    continue;
                }
                if !self.insert(&x)? {
                    continue;
                }
                // Powers reach classes of elements with large centralizers.
                let mut power = x.mul(&x);
                while !power.is_identity() && !self.remaining.is_zero() {
                    check();
                    self.insert(&power)?;
                    power = power.mul(&x);
                }
            }
        }
        Ok(())
    }

    fn insert(&mut self, x: &Perm) -> Result<bool, String> {
        if self.find(x)?.is_some() {
            return Ok(false);
        }
        let gens = central(self.g, x)?;
        let z = Group::new(self.g.n, gens)?.order();
        if !(&self.order % &z).is_zero() {
            return Err("centralizer order does not divide the group order".into());
        }
        self.push(x.clone(), &self.order / z)?;
        Ok(true)
    }

    pub fn summary(&self) -> Vec<(&Vec<u32>, &BigInt)> {
        self.reps
            .iter()
            .zip(&self.sizes)
            .map(|(x, s)| (&x.0, s))
            .collect()
    }

    fn find(&self, x: &Perm) -> Result<Option<usize>, String> {
        let Some(indices) = self.by_type.get(&x.cycle_type()) else {
            return Ok(None);
        };
        for (place, &i) in indices.iter().enumerate() {
            check();
            // With all classes known, x is in the last one if in no other.
            if self.remaining.is_zero() && place + 1 == indices.len() {
                return Ok(Some(i));
            }
            let r = &self.reps[i];
            if r == x {
                return Ok(Some(i));
            }
            if self.sizes[i].is_one() {
                continue;
            }
            if self.natural {
                // A repeated type is split. Align cycles by their distinct
                // lengths. All remaining choices are even rotations.
                let mut t = Perm::identity(self.g.n);
                let mut a = x.cycles();
                let mut b = r.cycles();
                a.sort_by_key(Vec::len);
                b.sort_by_key(Vec::len);
                if x.0.iter().enumerate().any(|(i, &v)| i == v as usize) {
                    let fixed = |p: &Perm| {
                        p.0.iter()
                            .enumerate()
                            .position(|(i, &v)| i == v as usize)
                            .unwrap()
                    };
                    t.0[fixed(x)] = fixed(r) as u32;
                }
                for (u, v) in a.iter().flatten().zip(b.iter().flatten()) {
                    t.0[*u as usize] = *v
                }
                if t.sign() == 1 {
                    return Ok(Some(i));
                }
            } else if !transport(self.g, x, r, true)?.is_empty() {
                return Ok(Some(i));
            }
        }
        Ok(None)
    }

    fn index(&self, x: &Perm) -> Result<usize, String> {
        self.lookups.set(self.lookups.get() + 1);
        self.find(x)?
            .ok_or_else(|| "permutation has no conjugacy class in this group".into())
    }

    pub fn locate(&self, x: &Perm) -> Result<usize, String> {
        if !self.g.contains(x) {
            return Err("permutation is outside the group".into());
        }
        self.index(x)
    }

    pub fn orbit(&self, x: &Perm) -> Result<Vec<Perm>, String> {
        let size = self.sizes[self.locate(x)?].to_u64().unwrap_or(u64::MAX);
        let _mem = reserve(
            "conjugacy class orbit",
            size.saturating_mul(128 + 12 * self.g.n as u64),
        )?;
        let mut members = vec![x.clone()];
        let mut seen = HashSet::from([x.clone()]);
        let mut i = 0;
        while i < members.len() {
            check();
            for s in &self.g.gens {
                let y = members[i].conj(s);
                if seen.insert(y.clone()) {
                    members.push(y)
                }
            }
            i += 1;
        }
        if members.len() as u64 != size {
            return Err("class orbit disagrees with the centralizer index".into());
        }
        Ok(members)
    }
}

/// The irreducible characters, by their restrictions to cyclic subgroups.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Characters {
    /// Classes whose powers cover the group: (class of g, classes of 1, g, g^2, ...).
    pub cyclic: Vec<(usize, Vec<usize>)>,
    /// For each character and each entry of `cyclic`, the multiplicity of
    /// each eigenvalue 1, z, z^2, ... of g, for z of the order of g.
    pub rows: Vec<Vec<Vec<u64>>>,
}

// The method is known as Dixon's (1967), with Schneider's (1990) choice of
// class matrices: split the class functions modulo a prime p by class
// matrices, then lift the values from their residues. The papers were not
// at hand for this code. It follows from what is derived here and below.
//
// For a character x let v(c) = x(g_c)/x(1). The sum of a class i acts on
// the class algebra, and averaging x over products gives
//     sum over y in class i of v(y^-1 r) = |i| v(i^-1) v(r)   for each r.
// So v is an eigenvector of M_i(r, c) = #{y in i : y^-1 r in c}, with value
// |i| v(i^-1), and the vectors v are the common eigenvectors with v(1) = 1.
mod dixon {
    use super::*;
    use num_integer::Integer;
    use sagebrush_bigint::nmod::{is_prime, Modulus};

    const INVALID: &str = "the character table could not be certified";
    type Vector = Vec<u64>;

    fn prime_divisors(mut n: u64) -> Vec<u64> {
        let mut primes = Vec::new();
        let mut d = 2;
        while d <= n / d {
            check();
            if n % d == 0 {
                primes.push(d);
                while n % d == 0 {
                    n /= d;
                }
            }
            d += 1;
        }
        if n > 1 {
            primes.push(n);
        }
        primes
    }

    #[derive(Clone, Copy)]
    struct Field {
        m: Modulus,
        small: bool,
    }

    impl Field {
        fn new(p: u64) -> Self {
            Self {
                m: Modulus::new(p),
                small: p < 1 << 31,
            }
        }
        fn mul(&self, a: u64, b: u64) -> u64 {
            if self.small {
                a * b % self.m.n
            } else {
                self.m.mul(a, b)
            }
        }
        fn inverse(&self, a: u64) -> Result<u64, String> {
            self.m.inv(a).ok_or_else(|| INVALID.into())
        }
        fn dot<'a>(&self, a: &[u64], b: impl Iterator<Item = &'a u64>) -> u64 {
            if self.small {
                // Each product is below square < 2^62, so the sum stays below 2^63.
                let square = self.m.n * self.m.n;
                let mut s = 0;
                for (x, y) in a.iter().zip(b) {
                    s += x * y;
                    if s >= square {
                        s -= square;
                    }
                }
                s % self.m.n
            } else {
                a.iter()
                    .zip(b)
                    .fold(0, |s, (x, y)| self.m.add(s, self.m.mul(*x, *y)))
            }
        }
        /// a += k b
        fn add_multiple(&self, a: &mut [u64], k: u64, b: &[u64]) {
            if k == 0 {
                return;
            }
            for (x, y) in a.iter_mut().zip(b) {
                *x = if self.small {
                    (*x + k * y) % self.m.n
                } else {
                    self.m.add(*x, self.m.mul(k, *y))
                };
            }
        }
        fn scale(&self, a: &mut [u64], k: u64) {
            for x in a {
                *x = self.mul(*x, k);
            }
        }
        fn random(&self, rng: &mut Rng) -> u64 {
            rng.next() % self.m.n
        }
    }

    // The least usable prime p = 1 mod e and an element of order e. With
    // p > 2 sqrt(n) a degree is known from its square and a multiplicity
    // from its residue. Such a p does not divide n: a prime divisor of n
    // divides e. A larger start makes chance equalities of eigenvalues rare.
    fn splitting_field(n: &BigInt, e: &BigInt) -> Result<(Field, u64), String> {
        let bound = (n.sqrt() + BigInt::one()) * BigInt::from(2);
        let (Some(low), Some(e)) = (
            bound.to_u64().filter(|&b| b < 1 << 62),
            e.to_u64().filter(|&e| e < 1 << 56),
        ) else {
            return Err("the group's order is beyond the character calculation".into());
        };
        let mut p = low.max(1 << 24) / e * e + 1;
        loop {
            check();
            p = p.checked_add(e).ok_or(INVALID)?;
            if is_prime(p) {
                break;
            }
        }
        let f = Field::new(p);
        let primes = prime_divisors(e);
        for a in 2..p {
            check();
            let z = f.m.pow(a, (p - 1) / e);
            if primes.iter().all(|q| f.m.pow(z, e / q) != 1) {
                return Ok((f, z));
            }
        }
        Err(INVALID.into())
    }

    // Reduced row echelon form of independent rows; the pivot columns.
    fn reduce(f: &Field, a: &mut [Vector]) -> Result<Vec<usize>, String> {
        let mut pivots = vec![];
        for j in 0..a.first().map_or(0, Vec::len) {
            let r = pivots.len();
            if r == a.len() {
                break;
            }
            let Some(i) = (r..a.len()).find(|&i| a[i][j] != 0) else {
                continue;
            };
            check();
            a.swap(r, i);
            let k = f.inverse(a[r][j])?;
            f.scale(&mut a[r][j..], k);
            let pivot = std::mem::take(&mut a[r]);
            for row in a.iter_mut().filter(|row| !row.is_empty()) {
                let k = f.m.neg(row[j]);
                f.add_multiple(&mut row[j..], k, &pivot[j..]);
            }
            a[r] = pivot;
            pivots.push(j);
        }
        if pivots.len() != a.len() {
            return Err(INVALID.into());
        }
        Ok(pivots)
    }

    // Independent vectors, each kept with the combination that made it.
    #[derive(Default)]
    struct Echelon(Vec<(usize, Vector, Vector)>);

    impl Echelon {
        /// Adds v, or gives the combination that is zero. `tag` follows every step.
        fn add(&mut self, f: &Field, mut v: Vector, mut tag: Vector) -> Result<Option<Vector>, String> {
            for (j, row, t) in &self.0 {
                let k = f.m.neg(v[*j]);
                f.add_multiple(&mut v, k, row);
                f.add_multiple(&mut tag, k, t);
            }
            let Some(j) = v.iter().position(|&x| x != 0) else {
                return Ok(Some(tag));
            };
            let k = f.inverse(v[j])?;
            f.scale(&mut v, k);
            f.scale(&mut tag, k);
            self.0.push((j, v, tag));
            Ok(None)
        }
    }

    // Polynomials: coefficients from the constant one, no zero at the end.
    fn trim(a: &mut Vector) {
        while a.last() == Some(&0) {
            a.pop();
        }
    }

    /// The remainder in place; the quotient by a monic d.
    fn divide(f: &Field, a: &mut Vector, d: &[u64]) -> Vector {
        let n = d.len() - 1;
        let mut q = vec![0; a.len().saturating_sub(n)];
        while a.len() > n {
            let k = *a.last().unwrap();
            let i = a.len() - 1 - n;
            q[i] = k;
            f.add_multiple(&mut a[i..], f.m.neg(k), d);
            a.pop();
        }
        trim(a);
        q
    }

    fn gcd(f: &Field, mut a: Vector, mut b: Vector) -> Result<Vector, String> {
        while !b.is_empty() {
            let k = f.inverse(*b.last().unwrap())?;
            f.scale(&mut b, k);
            divide(f, &mut a, &b);
            std::mem::swap(&mut a, &mut b);
        }
        Ok(a)
    }

    // The roots of a monic product of different linear factors: x + t is a
    // square for about half of them, and those divide (x+t)^((p-1)/2) - 1.
    fn roots(f: &Field, g: Vector, rng: &mut Rng) -> Result<Vector, String> {
        let mut todo = vec![g];
        let mut out = vec![];
        while let Some(g) = todo.pop() {
            check();
            match g.len() {
                0 => return Err(INVALID.into()),
                1 => continue,
                2 => {
                    out.push(f.m.neg(g[0]));
                    continue;
                }
                _ => (),
            }
            let half = (f.m.n - 1) / 2;
            let t = f.random(rng);
            let mut y = vec![1];
            for i in (0..64 - half.leading_zeros()).rev() {
                check();
                let mut z = vec![0; 2 * y.len()];
                for (j, &a) in y.iter().enumerate() {
                    f.add_multiple(&mut z[j..], a, &y);
                }
                trim(&mut z);
                if half >> i & 1 == 1 {
                    z.insert(0, 0);
                    let (low, high) = (z[1..].to_vec(), &mut z);
                    f.add_multiple(high, t, &low);
                }
                divide(f, &mut z, &g);
                y = z;
            }
            if y.is_empty() {
                y.push(0);
            }
            y[0] = f.m.sub(y[0], 1);
            trim(&mut y);
            let h = gcd(f, g.clone(), y)?;
            let mut rest = g.clone();
            let mut other = divide(f, &mut rest, &h);
            if !rest.is_empty() {
                return Err(INVALID.into());
            }
            trim(&mut other);
            todo.push(h);
            todo.push(other);
        }
        Ok(out)
    }

    // The eigenspaces of a matrix that is diagonal in some basis. A random
    // w is a sum of eigenvectors. Its annihilator h is the product of x - a
    // over their eigenvalues, and h/(x - a) applied to w is a multiple
    // (not 0) of the part for a. Parts are collected until they span.
    fn eigenspaces(f: &Field, a: &[Vector], rng: &mut Rng) -> Result<Vec<Vec<Vector>>, String> {
        let d = a.len();
        let mut parts: BTreeMap<u64, (Echelon, Vec<Vector>)> = BTreeMap::new();
        let mut found = 0;
        // (each round fails with probability about 1/p)
        let mut rounds = 2 * d + 64;
        while found < d {
            rounds -= 1;
            if rounds == 0 {
                return Err(INVALID.into());
            }
            let mut w: Vector = (0..d).map(|_| f.random(rng)).collect();
            let mut powers = vec![];
            let mut seen = Echelon::default();
            let mut h = loop {
                check();
                let mut tag = vec![0; d + 1];
                tag[powers.len()] = 1;
                if let Some(h) = seen.add(f, w.clone(), tag)? {
                    break h;
                }
                let next = a.iter().map(|row| f.dot(row, w.iter())).collect();
                powers.push(std::mem::replace(&mut w, next));
            };
            trim(&mut h);
            for r in roots(f, h.clone(), rng)? {
                check();
                let mut part = vec![0; d];
                let mut k = 0;
                for (i, v) in powers.iter().enumerate().rev() {
                    k = f.m.add(h[i + 1], f.mul(k, r));
                    f.add_multiple(&mut part, k, v);
                }
                let (span, basis) = parts.entry(r).or_default();
                if span.add(f, part.clone(), vec![])?.is_none() {
                    basis.push(part);
                    found += 1;
                }
            }
        }
        Ok(parts.into_values().map(|(_, basis)| basis).collect())
    }

    // The discrete Fourier transform sum over t of x[t] z^(jt), for z of
    // order x.len(), by the least prime factor of the length.
    fn transform(f: &Field, x: &[u64], z: u64) -> Vector {
        let m = x.len();
        if m == 1 {
            return x.to_vec();
        }
        check();
        let p = (2..).find(|&p| m % p == 0 || p * p > m).unwrap();
        let p = if m % p == 0 { p } else { m };
        let zp = f.m.pow(z, p as u64);
        let parts: Vec<_> = (0..p)
            .map(|i| {
                let part: Vector = x[i..].iter().step_by(p).copied().collect();
                transform(f, &part, zp)
            })
            .collect();
        let mut step = 1;
        (0..m)
            .map(|j| {
                let y = parts
                    .iter()
                    .rev()
                    .fold(0, |s, part| f.m.add(part[j % part.len()], f.mul(s, step)));
                step = f.mul(step, z);
                y
            })
            .collect()
    }

    // The classes of all powers. A class that is a power g^t of an earlier
    // representative g needs no search: (g^t)^s = g^(ts).
    struct Powers {
        cyclic: Vec<(usize, Vec<usize>)>,
        /// for each class: the entry of `cyclic`, the exponent t, the order
        place: Vec<(usize, usize, usize)>,
    }

    impl Powers {
        fn class(&self, i: usize, s: u64) -> usize {
            let (c, t, m) = self.place[i];
            let map = &self.cyclic[c].1;
            // (64 bits: usize has 32 in WebAssembly)
            map[(t as u64 * (s % m as u64) % map.len() as u64) as usize]
        }

        // The permutations of the classes by g -> g^a, for the a prime to
        // the exponent e that are 1 modulo e/q for a prime power q exactly
        // dividing e. These a generate all.
        fn conjugations(&self) -> Vec<Vec<usize>> {
            let e = self.cyclic.iter().fold(1, |e, c| (c.1.len() as u64).lcm(&e));
            let mut maps = std::collections::BTreeSet::new();
            for p in prime_divisors(e) {
                let mut q = p;
                while (e / q).is_multiple_of(p) {
                    q *= p;
                }
                for a in (0..q).map(|i| 1 + e / q * i).filter(|a| a % p != 0) {
                    check();
                    maps.insert((0..self.place.len()).map(|i| self.class(i, a)).collect::<Vec<_>>());
                }
            }
            maps.into_iter()
                .filter(|map| map.iter().enumerate().any(|(i, &j)| i != j))
                .collect()
        }

        // The eigenvalue z^a of g is z^(ta) for g^t.
        fn spectrum(&self, row: &[Vector], i: usize) -> Vector {
            let (c, t, m) = self.place[i];
            let t = t / (self.cyclic[c].1.len() / m);
            let mut out = vec![0; m];
            let mut a = 0;
            for &count in &row[c] {
                out[a] += count;
                a = (a + t) % m;
            }
            out
        }

        // Weights w with (sum of a function over the group) = sum over the
        // classes i of w(i) (sum over <g_i>)/|g_i|: inclusion-exclusion on
        // the primes dividing |g_i| isolates the generators of <g_i>.
        fn weights(&self, sizes: &[BigInt]) -> Result<Vec<(usize, i128)>, String> {
            let k = self.place.len();
            let mut w = vec![0i128; k];
            let mut marked = vec![false; k];
            for i in 0..k {
                if marked[i] {
                    continue;
                }
                let m = self.place[i].2;
                let (mut generators, mut phi) = (0i128, 0);
                for t in (0..m).filter(|t| m.gcd(t) == 1) {
                    check();
                    phi += 1;
                    let j = self.class(i, t as u64);
                    if !std::mem::replace(&mut marked[j], true) {
                        generators += sizes[j].to_i128().ok_or(INVALID)?;
                    }
                }
                if generators == 0 || generators % phi != 0 {
                    return Err(INVALID.into());
                }
                let mut divisors = vec![(1, generators / phi)];
                for p in prime_divisors(m as u64) {
                    for k in 0..divisors.len() {
                        let (q, a) = divisors[k];
                        divisors.push((q * p, -a));
                    }
                }
                for (q, a) in divisors {
                    w[self.class(i, q)] += a * (m as u64 / q) as i128;
                }
            }
            Ok(w.into_iter().enumerate().filter(|x| x.1 != 0).collect())
        }
    }

    // Degree squares and the inner products of all rows, from the spectra.
    // A sum over the group is at most n^2 < 2^126 for n < 2^63, whatever its
    // parts do, so wrapping sums are exact there; beyond, they are a check
    // modulo 2^128.
    fn verify(n: &BigInt, sizes: &[BigInt], powers: &Powers, rows: &[Vec<Vector>]) -> Result<(), String> {
        let weights = powers.weights(sizes)?;
        let n = n.to_i128().ok_or(INVALID)?;
        let degrees: Vec<u64> = rows.iter().map(|row| row[0].iter().sum()).collect();
        if degrees.iter().map(|&d| (d as i128).pow(2)).sum::<i128>() != n {
            return Err(INVALID.into());
        }
        // One flat row of spectra for each character, with their weights.
        let flat: Vec<Vector> = rows
            .iter()
            .map(|row| weights.iter().flat_map(|&(i, _)| powers.spectrum(row, i)).collect())
            .collect();
        for (i, a) in flat.iter().enumerate() {
            for (j, b) in flat[..=i].iter().enumerate() {
                check();
                // The dot product on a cyclic subgroup is at most the product of the degrees.
                let small = degrees[i].checked_mul(degrees[j]).is_some();
                let mut sum = 0i128;
                let mut start = 0;
                for &(c, w) in &weights {
                    let end = start + powers.place[c].2;
                    let pairs = a[start..end].iter().zip(&b[start..end]);
                    let dot = if small {
                        pairs.map(|(x, y)| x * y).sum::<u64>() as i128
                    } else {
                        pairs.map(|(x, y)| *x as i128 * *y as i128).sum()
                    };
                    if dot != 0 {
                        sum = sum.wrapping_add(w.wrapping_mul(dot));
                    }
                    start = end;
                }
                if sum != if i == j { n } else { 0 } {
                    return Err(INVALID.into());
                }
            }
        }
        Ok(())
    }

    struct Space {
        basis: Vec<Vector>,
        pivots: Vec<usize>,
    }

    impl Space {
        // The other basis vectors are 0 at the class of 1, so v(j) is the
        // same for all characters in this space just if they are 0 at j.
        fn split_at(&self, j: usize) -> bool {
            self.basis[1..].iter().any(|v| v[j] != 0)
        }

        // Two conjugate characters found without a class matrix. Raising all
        // elements to a power prime to the group's exponent permutes the
        // irreducible characters. If it keeps a space with two of them and
        // moves something there, then it exchanges them, and they have one
        // degree d. With v, w = u + t, u - t it fixes u and negates t, and
        // from <v,v> = <w,w> = n/d^2 and <v,w> = 0, for the sum
        // <a,b> = sum |i| a(i) b(i^-1), follows <t,t> = <u,u>. As u is 1
        // at the class of 1 and t is 0 there, this gives them up to order.
        fn conjugate_pair(
            &self,
            f: &Field,
            galois: &[Vec<usize>],
            inverse: &[usize],
            weight: &[u64],
        ) -> Result<Option<Vec<Vector>>, String> {
            let [b, t] = self.basis.as_slice() else {
                return Ok(None);
            };
            let q = self.pivots[1];
            let form = |v: &[u64]| {
                (0..v.len()).fold(0, |s, i| {
                    f.m.add(s, f.mul(weight[i], f.mul(v[i], v[inverse[i]])))
                })
            };
            for map in galois {
                // The images are b + y t and -t, or this is no exchange.
                let y = b[map[q]];
                if !map
                    .iter()
                    .enumerate()
                    .all(|(i, &j)| t[j] == f.m.neg(t[i]) && b[j] == f.m.add(b[i], f.mul(y, t[i])))
                {
                    continue;
                }
                let mut u = b.clone();
                f.add_multiple(&mut u, f.mul(y, f.inverse(2)?), t);
                let square = f.mul(form(&u), f.inverse(form(t))?);
                let found = roots(f, vec![f.m.neg(square), 0, 1], &mut Rng::new(3))?;
                return Ok(Some(
                    found
                        .into_iter()
                        .map(|x| {
                            let mut v = u.clone();
                            f.add_multiple(&mut v, x, t);
                            v
                        })
                        .collect(),
                ));
            }
            Ok(None)
        }
    }

    impl Classes<'_> {
        /// How many elements have been looked up among the classes.
        pub fn lookups(&self) -> u64 {
            self.lookups.get()
        }

        fn powers(&self, orders: &[usize]) -> Result<Powers, String> {
            let k = orders.len();
            let mut place = vec![(0, 0, 0); k];
            let mut cyclic = vec![];
            let mut by_order: Vec<_> = (0..k).collect();
            by_order.sort_by_key(|&i| std::cmp::Reverse(orders[i]));
            for i in by_order {
                if place[i].2 != 0 {
                    continue;
                }
                let m = orders[i];
                let mut map = Vec::with_capacity(m);
                let mut x = Perm::identity(self.g.n);
                for t in 0..m {
                    check();
                    let j = self.index(&x)?;
                    if place[j].2 == 0 {
                        place[j] = (cyclic.len(), t, m / t.gcd(&m));
                    }
                    if place[j].2 != orders[j] {
                        return Err(INVALID.into());
                    }
                    map.push(j);
                    x = x.mul(&self.reps[i]);
                }
                cyclic.push((i, map));
            }
            Ok(Powers { cyclic, place })
        }

        // The rows r of the class matrix M_i. For s commuting with r,
        // (s^-1 y s)^-1 r is conjugate to y^-1 r, so one y from each orbit
        // of the centralizer of r on the class will do. Over all r these are
        // about |i| (sum over r of 1/|C(r)|) = |i| lookups, instead of k |i|.
        fn class_matrix(&self, f: &Field, i: usize, rows: &[usize]) -> Result<Vec<Vector>, String> {
            let mut members = self.orbit(&self.reps[i])?;
            let _members = reserve(
                "conjugacy class of a class matrix",
                members.len() as u64 * (33 + 4 * self.g.n as u64),
            )?;
            members.sort_unstable();
            let mut out = vec![];
            for &r in rows {
                let rep = &self.reps[r];
                let gens: Vec<_> = central(self.g, rep)?
                    .into_iter()
                    .filter(|s| !s.is_identity())
                    .collect();
                let mut row = vec![0; self.reps.len()];
                let mut seen = vec![false; members.len()];
                let mut todo = vec![];
                let mut y = Perm::identity(self.g.n);
                for a in 0..members.len() {
                    if std::mem::replace(&mut seen[a], true) {
                        continue;
                    }
                    let mut size = 0;
                    todo.push(a);
                    while let Some(b) = todo.pop() {
                        check();
                        size += 1;
                        for s in &gens {
                            for (from, &to) in members[b].0.iter().enumerate() {
                                y.0[s.0[from] as usize] = s.image(to);
                            }
                            let c = members.binary_search(&y).map_err(|_| INVALID)?;
                            if !std::mem::replace(&mut seen[c], true) {
                                todo.push(c);
                            }
                        }
                    }
                    let j = self.index(&members[a].inv().mul(rep))?;
                    row[j] = (row[j] + size) % f.m.n;
                }
                out.push(row);
            }
            Ok(out)
        }

        // Splits the class functions until each space holds one character.
        // `weight` holds the class sizes in the field.
        fn common_eigenvectors(
            &self,
            f: &Field,
            powers: &Powers,
            inverse: &[usize],
            weight: &[u64],
        ) -> Result<Vec<Vector>, String> {
            let k = self.reps.len();
            let galois = powers.conjugations();
            let mut rng = Rng::new(1);
            let mut done = vec![];
            let mut todo = vec![Space {
                basis: (0..k)
                    .map(|i| (0..k).map(|j| u64::from(i == j)).collect())
                    .collect(),
                pivots: (0..k).collect(),
            }];
            if k == 1 {
                done.extend(todo.pop().map(|s| s.basis));
            }
            loop {
                let mut left = vec![];
                for s in todo {
                    check();
                    match s.conjugate_pair(f, &galois, inverse, weight)? {
                        Some(pair) => done.push(pair),
                        None => left.push(s),
                    }
                }
                todo = left;
                if todo.is_empty() {
                    break;
                }
                // The smallest class that splits a space, and of these the
                // one that acts on the most.
                let i = (1..k)
                    .filter_map(|i| {
                        let gain: usize = todo
                            .iter()
                            .filter(|s| s.split_at(inverse[i]))
                            .map(|s| s.basis.len())
                            .sum();
                        (gain > 0).then_some((&self.sizes[i], k - gain, i))
                    })
                    .min()
                    .ok_or(INVALID)?
                    .2;
                let (split, keep): (Vec<_>, Vec<_>) =
                    todo.into_iter().partition(|s| s.split_at(inverse[i]));
                todo = keep;
                let mut rows: Vec<_> = split.iter().flat_map(|s| s.pivots.clone()).collect();
                rows.sort_unstable();
                rows.dedup();
                let matrix = self.class_matrix(f, i, &rows)?;
                for s in split {
                    // In echelon form the pivot entries are the coordinates.
                    let mut a = vec![];
                    for r in &s.pivots {
                        check();
                        let row = &matrix[rows.binary_search(r).map_err(|_| INVALID)?];
                        a.push(s.basis.iter().map(|v| f.dot(row, v.iter())).collect::<Vector>());
                    }
                    let parts = eigenspaces(f, &a, &mut rng)?;
                    if parts.len() < 2 {
                        return Err(INVALID.into());
                    }
                    for part in parts {
                        let mut basis = vec![];
                        for v in part {
                            let mut w = vec![0; k];
                            for (&x, b) in v.iter().zip(&s.basis) {
                                f.add_multiple(&mut w, x, b);
                            }
                            basis.push(w);
                        }
                        let pivots = reduce(f, &mut basis)?;
                        if pivots[0] != 0 {
                            return Err(INVALID.into());
                        }
                        if basis.len() == 1 {
                            done.push(basis);
                        } else {
                            todo.push(Space { basis, pivots });
                        }
                    }
                }
            }
            Ok(done.into_iter().flatten().collect())
        }

        pub fn characters(&self) -> Result<Characters, String> {
            let n = &self.order;
            let sizes = &self.sizes;
            let k = self.reps.len();
            if k == 0
                || sizes.len() != k
                || !self.reps[0].is_identity()
                || sizes.iter().fold(BigInt::zero(), |a, b| a + b) != *n
            {
                return Err(INVALID.into());
            }
            let count = k as u64;
            let _scratch = reserve(
                "character eigenspaces",
                count.saturating_mul(count.saturating_mul(64).saturating_add(512)),
            )?;
            let mut e = BigInt::one();
            let mut orders = Vec::with_capacity(k);
            for r in &self.reps {
                check();
                let m = r.order();
                if !(n % &m).is_zero() {
                    return Err(INVALID.into());
                }
                e = m.lcm(&e);
                orders.push(m.to_usize().ok_or(INVALID)?);
            }
            let powers = self.powers(&orders)?;
            let weighted = powers.weights(sizes)?;
            let entries = powers.cyclic.iter().map(|c| c.1.len() as u64).sum::<u64>()
                + weighted.iter().map(|&(i, _)| orders[i] as u64).sum::<u64>();
            let _data = reserve("character spectra and power maps", count.saturating_mul(entries * 8 + 64))?;
            let (f, root) = splitting_field(n, &e)?;
            let e = e.to_u64().ok_or(INVALID)?;
            let residue = |x: &BigInt| (x % &BigInt::from(f.m.n)).to_u64().ok_or(INVALID);
            let inverse: Vec<_> = (0..k).map(|i| powers.class(i, orders[i] as u64 - 1)).collect();
            let weight = sizes.iter().map(residue).collect::<Result<Vector, _>>()?;
            let order = residue(n)?;
            let mut rng = Rng::new(2);
            let mut rows = Vec::with_capacity(k);
            for v in self.common_eigenvectors(&f, &powers, &inverse, &weight)? {
                check();
                // The norm of the character is 1, so n/d^2 = sum |i| v(i) v(i^-1).
                let mut norm = 0;
                for i in 0..k {
                    norm = f.m.add(norm, f.mul(weight[i], f.mul(v[i], v[inverse[i]])));
                }
                let square = f.mul(order, f.inverse(norm)?);
                let d = roots(&f, vec![f.m.neg(square), 0, 1], &mut rng)?
                    .into_iter()
                    .min()
                    .ok_or(INVALID)?;
                if d == 0 || !(n % &BigInt::from(d)).is_zero() {
                    return Err(INVALID.into());
                }
                let mut row = Vec::with_capacity(powers.cyclic.len());
                for (_, map) in &powers.cyclic {
                    // Fourier inversion on the cyclic subgroup.
                    let m = map.len() as u64;
                    let scale = f.mul(d, f.inverse(m % f.m.n)?);
                    let values: Vector = map.iter().map(|&i| f.mul(v[i], scale)).collect();
                    let spectrum = transform(&f, &values, f.m.pow(root, e - e / m));
                    if spectrum.iter().map(|&x| x as u128).sum::<u128>() != d as u128 {
                        return Err(INVALID.into());
                    }
                    row.push(spectrum);
                }
                rows.push(row);
            }
            verify(n, sizes, &powers, &rows)?;
            Ok(Characters {
                cyclic: powers.cyclic,
                rows,
            })
        }
    }

    #[test]
    fn large_prime() {
        // A field beyond 31 bits, and the same roots and transforms in it.
        let order = (1..=21u64).fold(BigInt::one(), |a, i| a * BigInt::from(i));
        let e = BigInt::from(232792560u64);
        let (f, z) = splitting_field(&order, &e).unwrap();
        assert!(!f.small && BigInt::from(f.m.n) * BigInt::from(f.m.n) > order * BigInt::from(4));
        assert_eq!(f.m.pow(z, 232792560), 1);
        for (f, z, m) in [(f, z, 232792560), {
            let (f, z) = splitting_field(&BigInt::from(60), &BigInt::from(60)).unwrap();
            (f, z, 60)
        }] {
            let mut want: Vector = (1..40).map(|i| i * i * 1000 % f.m.n).collect();
            let mut g = vec![1];
            for r in &want {
                let mut h = vec![0; g.len() + 1];
                h[1..].copy_from_slice(&g);
                f.add_multiple(&mut h, f.m.neg(*r), &g);
                g = h;
            }
            let mut got = roots(&f, g, &mut Rng::new(5)).unwrap();
            got.sort();
            want.sort();
            assert_eq!(got, want);
            for n in [1, 2, 6, 7, 12, 60u64].into_iter().filter(|n| m % n == 0) {
                let z = f.m.pow(z, m / n);
                let x: Vector = (0..n).map(|i| i * i + 1).collect();
                for (j, y) in transform(&f, &x, z).into_iter().enumerate() {
                    let direct = (0..n).fold(0, |s, t| {
                        f.m.add(s, f.mul(x[t as usize], f.m.pow(z, t * j as u64)))
                    });
                    assert_eq!(y, direct);
                }
            }
        }
    }
}
