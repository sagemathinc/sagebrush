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
struct Search<'a> {
    g: &'a Group,
    base: Vec<u32>,
    test: Constraint<'a>,
    known: Group,
    first: bool,
}

impl Search<'_> {
    fn visit(&mut self, depth: usize, t: &Perm) -> Result<Option<Perm>, String> {
        check();
        let Some(l) = self.g.chain.levels.get(depth) else {
            if self.test.accepts(t) {
                if self.first {
                    return Ok(Some(t.clone()));
                }
                if !self.known.contains(t) {
                    let mut gens = self.known.gens.clone();
                    gens.push(t.clone());
                    self.known = Group::with_base(self.g.n, gens, &self.base)?;
                }
            }
            return Ok(None);
        };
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
                            return self.visit(depth + 1, &u.mul(t));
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
                if let Some(z) = self.visit(depth + 1, &u.mul(t))? {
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

fn central(g: &Group, x: &Perm) -> Result<Vec<Perm>, String> {
    if g.gens.iter().all(|p| p.mul(x) == x.mul(p)) {
        return Ok(g.gens.clone());
    }
    transport(g, x, x, false)
}

fn natural_action(g: &Group, order: &BigInt) -> Option<(bool, BigInt)> {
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

fn stabilizer_gens(g: &Group, h: &Group, normalize: bool) -> Result<Vec<Perm>, String> {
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
        if self.remaining.is_zero() && indices.len() == 1 {
            return Ok(Some(indices[0]));
        }
        for &i in indices {
            check();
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
// rewritten from public sources: Dixon (1967), pp. 446–450, Schneider (1990),
// pp. 601–606, Holt, Eick and O'Brien (2005), chapter 7.
mod dixon {
    use super::*;
    use num_integer::Integer;
    use sagebrush_bigint::BigInt;

    type Matrix = Vec<Vec<BigInt>>;
    const INVALID: &str = "the character table could not be certified";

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

    struct Field(BigInt);

    // An element of order p-1 certifies primality. Factor p-1=k|G|
    // using the chain indices so the only new factorization is k.
    fn splitting_field(g: &Group, exponent: &BigInt) -> (Field, BigInt) {
        let n = g.order();
        let mut primes = std::collections::BTreeSet::new();
        for level in &g.chain.levels {
            primes.extend(
                prime_divisors(level.orbit.len() as u64)
                    .into_iter()
                    .map(BigInt::from),
            );
        }
        let mut k = BigInt::zero();
        loop {
            check();
            k += 1u32;
            let m = &k * &n;
            if m.is_one() || m.is_odd() {
                continue;
            }
            let p = &m + 1u32;
            let mut factors = primes.clone();
            let mut rest = k.clone();
            let mut d = BigInt::from(2);
            while &d * &d <= rest {
                check();
                while (&rest % &d).is_zero() {
                    factors.insert(d.clone());
                    rest /= &d;
                }
                d += 1u32;
            }
            if !rest.is_one() {
                factors.insert(rest);
            }
            let mut a = BigInt::from(2);
            while a < p {
                check();
                if !a.modpow(&m, &p).is_one() {
                    break;
                }
                if factors.iter().all(|q| !a.modpow(&(&m / q), &p).is_one()) {
                    let root = a.modpow(&(&m / exponent), &p);
                    return (Field(p), root);
                }
                a += 1u32;
            }
        }
    }

    #[test]
    fn splitting_beyond_machine_words() {
        let g = crate::named::alternating(21).unwrap();
        let order = g.order();
        let (f, z) = splitting_field(&g, &order);
        assert!(f.0 > order && order.to_u64().is_none());
        assert!(z.modpow(&order, &f.0).is_one());
        for q in (2..=21).filter(|&q| crate::named::is_prime(q)) {
            assert!(!z.modpow(&(&order / BigInt::from(q)), &f.0).is_one());
        }
    }

    fn identity(n: usize) -> Matrix {
        let mut a = vec![vec![BigInt::zero(); n]; n];
        for (i, row) in a.iter_mut().enumerate() {
            row[i] = BigInt::one();
        }
        a
    }

    fn scalar(a: &Matrix) -> bool {
        a.iter().enumerate().all(|(i, row)| {
            row.iter()
                .enumerate()
                .all(|(j, x)| if i == j { *x == a[0][0] } else { x.is_zero() })
        })
    }

    impl Field {
        fn inverse(&self, x: &BigInt) -> BigInt {
            x.modpow(&(&self.0 - 2u32), &self.0)
        }
        fn product(&self, a: &Matrix, b: &Matrix) -> Matrix {
            let mut c = vec![vec![BigInt::zero(); b[0].len()]; a.len()];
            for (row, out) in a.iter().zip(&mut c) {
                check();
                for (x, src) in row.iter().zip(b) {
                    if !x.is_zero() {
                        for (y, z) in out.iter_mut().zip(src) {
                            sagebrush_bigint::add_mul_assign(y, x, z);
                        }
                    }
                }
                for y in out {
                    *y %= &self.0;
                }
            }
            c
        }
        fn reduce(&self, a: &mut Matrix) -> Vec<usize> {
            let mut pivots = vec![];
            for j in 0..a[0].len() {
                check();
                let r = pivots.len();
                let Some(i) = (r..a.len()).find(|&i| !a[i][j].is_zero()) else {
                    continue;
                };
                a.swap(r, i);
                let inv = self.inverse(&a[r][j]);
                for x in &mut a[r][j..] {
                    *x = (&*x * &inv) % &self.0;
                }
                let pivot = a[r].clone();
                for (s, row) in a.iter_mut().enumerate() {
                    if s != r && !row[j].is_zero() {
                        let k = &self.0 - &row[j];
                        for (x, y) in row[j..].iter_mut().zip(&pivot[j..]) {
                            *x = (&*x + &k * y) % &self.0;
                        }
                    }
                }
                pivots.push(j);
            }
            pivots
        }

        fn kernel(&self, mut a: Matrix) -> Matrix {
            let pivots = self.reduce(&mut a);
            let mut basis = vec![];
            for j in 0..a.len() {
                if pivots.binary_search(&j).is_ok() {
                    continue;
                }
                let mut v = vec![BigInt::zero(); a.len()];
                v[j] = BigInt::one();
                for (&i, row) in pivots.iter().zip(&a) {
                    if !row[j].is_zero() {
                        v[i] = &self.0 - &row[j];
                    }
                }
                basis.push(v);
            }
            basis
        }

        fn shifted(&self, a: &Matrix, t: &BigInt) -> Matrix {
            let mut b = a.clone();
            for (i, row) in b.iter_mut().enumerate() {
                row[i] = (&row[i] + t) % &self.0;
            }
            b
        }

        // A class operator is split semisimple here. Its restriction to
        // a common eigenspace of earlier operators is split semisimple too.
        fn separate(&self, a: &Matrix) -> Result<Vec<Matrix>, String> {
            let mut t = BigInt::zero();
            while t < self.0 {
                check();
                let mut b = self.shifted(a, &t);
                t += 1u32;
                let mut n = (&self.0 - 1u32) / 2u32;
                let mut y = identity(a.len());
                while !n.is_zero() {
                    if n.is_odd() {
                        y = self.product(&y, &b);
                    }
                    n >>= 1usize;
                    if !n.is_zero() {
                        b = self.product(&b, &b);
                    }
                }
                if scalar(&y) {
                    continue;
                }
                let pieces: Vec<_> = [BigInt::zero(), BigInt::one(), &self.0 - 1u32]
                    .iter()
                    .map(|shift| self.kernel(self.shifted(&y, shift)))
                    .filter(|k| !k.is_empty())
                    .collect();
                if pieces.len() < 2 || pieces.iter().map(Vec::len).sum::<usize>() != a.len() {
                    return Err(INVALID.into());
                }
                return Ok(pieces);
            }
            Err(INVALID.into())
        }

        // Each basis is in reduced row echelon form, so pivot entries
        // in the ambient coordinates are the coordinates in that basis.
        fn refine(&self, operator: &Matrix, mut todo: Vec<Matrix>) -> Result<Vec<Matrix>, String> {
            let mut done = Vec::new();
            while let Some(basis) = todo.pop() {
                check();
                if basis.len() == 1 {
                    done.push(basis);
                    continue;
                }
                let mut a = vec![];
                for row in &basis {
                    check();
                    let i = row.iter().position(|x| !x.is_zero()).ok_or(INVALID)?;
                    a.push(
                        basis
                            .iter()
                            .map(|v| {
                                operator[i]
                                    .iter()
                                    .zip(v)
                                    .fold(BigInt::zero(), |s, (x, y)| s + x * y)
                                    % &self.0
                            })
                            .collect(),
                    );
                }
                if scalar(&a) {
                    done.push(basis);
                } else {
                    for part in self.separate(&a)? {
                        let mut next = self.product(&part, &basis);
                        if self.reduce(&mut next).len() != next.len() {
                            return Err(INVALID.into());
                        }
                        todo.push(next);
                    }
                }
            }
            Ok(done)
        }

        fn lift(
            &self,
            v: &[BigInt],
            n: &BigInt,
            sizes: &[BigInt],
            powers: &[Vec<usize>],
            root: &BigInt,
            e: &BigInt,
        ) -> Result<Matrix, String> {
            if !v[0].is_one() {
                return Err(INVALID.into());
            }
            let mut norm = BigInt::zero();
            for (i, map) in powers.iter().enumerate() {
                let inverse = *map.last().ok_or(INVALID)?;
                norm += &sizes[i] * &v[i] * &v[inverse];
            }
            let d2 = n * self.inverse(&norm) % &self.0;
            let d = d2.sqrt();
            if d.is_zero() || &d * &d != d2 {
                return Err(INVALID.into());
            }
            let mut row = Vec::with_capacity(v.len());
            for map in powers {
                let m = BigInt::from(map.len() as u64);
                let z = root.modpow(&(e - e / &m), &self.0);
                let scale = &d * self.inverse(&m) % &self.0;
                let mut spectrum = Vec::with_capacity(map.len());
                let mut step = BigInt::one();
                let mut remaining = d.clone();
                for _ in 0..map.len() {
                    check();
                    let sum = map
                        .iter()
                        .rev()
                        .fold(BigInt::zero(), |s, &i| (&v[i] + &step * s) % &self.0);
                    let multiplicity = sum * &scale % &self.0;
                    remaining -= &multiplicity;
                    spectrum.push(multiplicity);
                    step = step * &z % &self.0;
                }
                if !remaining.is_zero() {
                    return Err(INVALID.into());
                }
                row.push(spectrum);
            }
            // Check restriction to every subgroup and change of generator.
            for (i, map) in powers.iter().enumerate() {
                let m = map.len();
                for (t, &j) in map.iter().enumerate() {
                    check();
                    let g = t.gcd(&m);
                    let mut image = vec![BigInt::zero(); m / g];
                    let mut k = 0;
                    for count in &row[i] {
                        image[k] += count;
                        k = (k + t / g) % image.len();
                    }
                    if image != row[j] {
                        return Err(INVALID.into());
                    }
                }
            }
            Ok(row)
        }
    }

    // Inclusion-exclusion on the distinct primes dividing the order of
    // a cyclic subgroup isolates the generators of that subgroup.
    fn weights(sizes: &[BigInt], powers: &[Vec<usize>]) -> Result<Vec<BigInt>, String> {
        let mut w = vec![BigInt::from(0); sizes.len()];
        let mut marked = vec![false; sizes.len()];
        for (i, map) in powers.iter().enumerate() {
            if marked[i] {
                continue;
            }
            let m = map.len();
            let (mut generators, mut phi) = (BigInt::zero(), 0u64);
            for (t, &j) in map.iter().enumerate() {
                check();
                if m.gcd(&t) == 1 {
                    phi += 1;
                    if !marked[j] {
                        generators += &sizes[j];
                        marked[j] = true;
                    }
                }
            }
            if generators.is_zero() || !(&generators % BigInt::from(phi)).is_zero() {
                return Err(INVALID.into());
            }
            let count = generators / BigInt::from(phi);
            let mut divisors = vec![(1usize, true)];
            for p in prime_divisors(m as u64) {
                for k in 0..divisors.len() {
                    let (q, plus) = divisors[k];
                    divisors.push((q * p as usize, !plus));
                }
            }
            for (q, plus) in divisors {
                let j = map[q % m];
                let a = &count * BigInt::from((m / q) as u64);
                w[j] += if plus { a } else { -a };
            }
        }
        Ok(w)
    }

    fn verify(
        n: &BigInt,
        sizes: &[BigInt],
        powers: &[Vec<usize>],
        rows: &[Matrix],
    ) -> Result<(), String> {
        let mut left = n.clone();
        for row in rows {
            let d = &row[0][0];
            left -= d * d;
        }
        if !left.is_zero() {
            return Err(INVALID.into());
        }
        let w = weights(sizes, powers)?;
        for (i, a) in rows.iter().enumerate() {
            for (j, b) in rows[..=i].iter().enumerate() {
                check();
                let mut sum = BigInt::from(0);
                for ((x, y), factor) in a.iter().zip(b).zip(&w) {
                    // The dot product on a cyclic subgroup is at most
                    // the product of the two degrees, hence at most n.
                    let dot = x.iter().zip(y).fold(BigInt::zero(), |a, (s, t)| a + s * t);
                    if !dot.is_zero() {
                        sum += factor * dot;
                    }
                }
                if (i == j && &sum != n) || (i != j && !sum.is_zero()) {
                    return Err(INVALID.into());
                }
            }
        }
        Ok(())
    }

    impl Classes<'_> {
        fn class_operator(&self, i: usize) -> Result<Matrix, String> {
            let k = self.reps.len();
            let mut a = vec![vec![BigInt::zero(); k]; k];
            let members = self.orbit(&self.reps[i])?;
            if BigInt::from(members.len() as u64) != self.sizes[i] {
                return Err(INVALID.into());
            }
            for x in members {
                check();
                let inverse = x.inv();
                for (r, row) in self.reps.iter().zip(&mut a) {
                    row[self.index(&inverse.mul(r))?] += 1u32;
                }
            }
            Ok(a)
        }

        pub fn characters(&self) -> Result<Vec<Matrix>, String> {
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
            let entry = 48 + n.bits().div_ceil(8);
            let _scratch = reserve(
                "character eigenspaces",
                count.saturating_mul((entry * 16).saturating_mul(count).saturating_add(512)),
            )?;
            let mut e = BigInt::one();
            let mut total = 0u64;
            let mut orders = Vec::with_capacity(k);
            for r in &self.reps {
                check();
                let m = r.order();
                if !(n % &m).is_zero() {
                    return Err(INVALID.into());
                }
                e = m.lcm(&e);
                total = total.saturating_add(m.to_u64().unwrap_or(u64::MAX));
                orders.push(m);
            }
            let _data = reserve(
                "character spectra and power maps",
                total.saturating_mul(24u64.saturating_add(entry.saturating_mul(count))),
            )?;
            let (f, root) = splitting_field(self.g, &e);
            let mut choices: Vec<_> = (1..k).collect();
            choices.sort_by_key(|&i| &sizes[i]);
            let mut spaces = vec![identity(k)];
            for i in choices {
                if spaces.len() == k {
                    break;
                }
                spaces = f.refine(&self.class_operator(i)?, spaces)?;
            }
            if spaces.len() != k {
                return Err(INVALID.into());
            }
            let mut powers = Vec::with_capacity(k);
            for (r, m) in self.reps.iter().zip(orders) {
                let m = m.to_usize().ok_or(INVALID)?;
                let mut map = Vec::with_capacity(m);
                let mut x = Perm::identity(self.g.n);
                for _ in 0..m {
                    check();
                    map.push(self.index(&x)?);
                    x = x.mul(r);
                }
                powers.push(map);
            }
            let mut rows = Vec::with_capacity(k);
            for line in spaces {
                rows.push(f.lift(&line[0], n, sizes, &powers, &root, &e)?);
            }
            verify(n, sizes, &powers, &rows)?;
            Ok(rows)
        }
    }
}
